import { afterEach, describe, expect, it, vi } from "vitest";
import { AcpClient } from "../src/acp";
import { CodexBackend } from "../src/codex-backend";
import { MuseBackend } from "../src/muse-backend";
import { Projection } from "../adapters/muse/projection.mts";
import { commandOutputFromLiveTerminal } from "../src/acp-dispatch";
import { bootWebview, dispatch, click } from "./webview-harness";
// @ts-expect-error The export helper is shared with the untyped webview.
import { exportSessionMarkdown } from "../media/webview-helpers.js";

const clients: AcpClient[] = [];
afterEach(async () => {
  for (const client of clients.splice(0)) await client.dispose();
  vi.useRealTimers();
});

function host(provider: "grok" | "codex" | "muse") {
  vi.useFakeTimers();
  const client = new AcpClient({ cliPath: "unused", cwd: process.cwd(), log() {},
    backend: provider === "codex" ? new CodexBackend() : provider === "muse" ? new MuseBackend() : undefined });
  clients.push(client);
  client.sessionId = "own";
  const frames = vi.fn();
  const tools = vi.fn();
  client.on("liveCommandOutput", frames).on("toolCallUpdate", tools);
  const update = (update: any, sessionId = "own") => (client as any).handleSessionUpdate(update, undefined, sessionId);
  const start = (id: string, command: string, extra = {}) => update({ sessionUpdate: "tool_call",
    toolCallId: id, kind: "execute", status: "in_progress", rawInput: { command }, ...extra });
  const tick = () => vi.advanceTimersByTime(500);
  return { client, frames, tools, update, start, tick };
}

describe("live output at the ACP boundary", () => {
  it("polls only unambiguously matched Grok terminals, including a background receipt", async () => {
    const h = host("grok");
    const terminalOutput = new Map<string, string>();
    let serial = 0;
    h.client.terminal = {
      create: () => ({ terminalId: `t-${++serial}` }),
      output: id => ({ output: terminalOutput.get(id) ?? "", truncated: false, exitStatus: null }),
      liveOutput: id => terminalOutput.get(id) ?? "",
      waitForExit: async () => ({ exitCode: 0 }), kill() {}, release() {},
    };
    const create = (command: string) => (h.client as any).handleServerRequest({ id: serial, method: "terminal/create",
      params: { sessionId: "own", command } });
    h.update({ sessionUpdate: "tool_call", toolCallId: "a", title: "run_terminal_command",
      rawInput: { command: "node a.cjs" }, _meta: { "x.ai/tool": { kind: "execute", name: "run_terminal_command" } } });
    h.update({ sessionUpdate: "tool_call_update", toolCallId: "a", kind: "execute", rawInput: { command: "node a.cjs" } });
    h.start("b", "node b.cjs");
    await create("node b.cjs");
    await create("/bin/bash -lc 'node a.cjs'");
    terminalOutput.set("t-1", "B\n"); terminalOutput.set("t-2", "A\n");
    h.tick();
    expect(h.frames.mock.calls.map(([frame]) => [frame.toolCallId, frame.output])).toEqual(expect.arrayContaining([["a", "A\n"], ["b", "B\n"]]));
    h.update({ sessionUpdate: "tool_call_update", toolCallId: "a", status: "completed", rawOutput: { type: "BackgroundTaskStarted", task_id: "a", status: "running" } });
    (h.client as any).endTurn("completed");
    terminalOutput.set("t-2", "A\nA2\n"); h.tick();
    expect(h.frames).toHaveBeenLastCalledWith(expect.objectContaining({ toolCallId: "a", output: "A\nA2\n" }));
    h.start("c", "node same.cjs"); h.start("d", "node same.cjs");
    await create("node same.cjs"); await create("node same.cjs");
    terminalOutput.set("t-3", "C"); terminalOutput.set("t-4", "D"); h.tick();
    expect(h.frames.mock.calls.map(([frame]) => frame.toolCallId)).not.toContain("c");
    expect(h.frames.mock.calls.map(([frame]) => frame.toolCallId)).not.toContain("d");
    const done = vi.fn(); h.client.on("commandDone", done);
    await (h.client as any).handleServerRequest({ id: 8, method: "terminal/release", params: { terminalId: "t-2" } });
    expect(done).toHaveBeenLastCalledWith(expect.objectContaining({ toolCallId: "a", output: "A\nA2\n" }));
    const final = commandOutputFromLiveTerminal(done.mock.lastCall![0]);
    expect(final.terminalToolCallId).toBe("a");
    expect(final.toolCallId).toBeUndefined();
    const count = h.frames.mock.calls.length;
    terminalOutput.set("t-2", "late"); h.tick();
    expect(h.frames).toHaveBeenCalledTimes(count);
  });

  it("accumulates Codex deltas after turn end, bounds snapshots and drops late or foreign chunks", () => {
    const h = host("codex");
    h.start("exec-1", "node ticker.cjs", { content: [{ type: "terminal", terminalId: "exec-1" }], _meta: { terminal_info: { terminal_id: "exec-1" } } });
    const delta = (data: string, terminal_id = "exec-1", session = "own") => h.update({ sessionUpdate: "tool_call_update", toolCallId: "exec-1", _meta: { terminal_output_delta: { terminal_id, data } } }, session);
    delta("one\n"); delta("two\n"); delta("wrong", "another"); delta("foreign", "exec-1", "other");
    expect(h.frames).not.toHaveBeenCalled(); h.tick();
    expect(h.frames).toHaveBeenCalledTimes(1);
    expect(h.frames).toHaveBeenLastCalledWith(expect.objectContaining({ output: "one\ntwo\n" }));
    (h.client as any).endTurn("completed");
    h.update({ sessionUpdate: "tool_call_update", toolCallId: "exec-1", _meta: { terminal_output: { terminal_id: "exec-1", data: "three\n" } } }); h.tick();
    expect(h.frames).toHaveBeenLastCalledWith(expect.objectContaining({ output: "one\ntwo\nthree\n" }));
    delta("x".repeat(50000) + "latest"); h.tick();
    expect(h.frames.mock.lastCall![0].output.length).toBeLessThanOrEqual(8192);
    expect(h.frames.mock.lastCall![0].output).toMatch(/latest$/);
    expect(h.tools).not.toHaveBeenCalled();
    h.update({ sessionUpdate: "tool_call_update", toolCallId: "exec-1", status: "completed", rawOutput: { formatted_output: "final", exit_code: 0 } });
    const count = h.frames.mock.calls.length; delta("late"); h.tick();
    expect(h.frames).toHaveBeenCalledTimes(count);
    expect(h.client.liveCommandOutputSnapshot()).toEqual([]);
    expect(h.tools).toHaveBeenLastCalledWith(expect.objectContaining({ rawOutput: expect.objectContaining({ output: "final" }) }));
  });

  it("uses Muse replacement revisions and strips the measured launch receipt and its appended output", () => {
    const h = host("muse");
    const projection = new Projection(h.update, () => {});
    const item = { kind: "toolCall", itemId: "native", callId: "call", tool: "powershell", args: JSON.stringify({ command: "node ticker.cjs" }), status: "inProgress" };
    const receipt = JSON.stringify({ chunk_id: "exec-2-1", execution_state: "background_running", session_id: 2, work_id: "work.v1.managed_bash.sha256.fixture", output: "" });
    const send = (revision: number, visibleOutput: string, status = "inProgress") => projection.accept(revision === 1 ? "item/started" : "item/updated", { item: { ...item, revision, visibleOutput, status } });
    send(1, receipt); h.tick(); expect(h.frames).not.toHaveBeenCalled();
    send(2, receipt + "one\n"); h.tick();
    expect(h.frames).toHaveBeenLastCalledWith(expect.objectContaining({ output: "one\n" }));
    send(3, "revised\n"); h.tick();
    expect(h.frames).toHaveBeenLastCalledWith(expect.objectContaining({ output: "revised\n" }));
    send(4, "final", "completed"); h.tick();
    expect(h.tools.mock.calls.some(([call]) => call.status === "completed" && call.rawOutput.output === "final")).toBe(true);
  });
});

describe("live command OUT in the renderer", () => {
  const call = { toolCallId: "cmd", kind: "execute", title: "Run tests", status: "in_progress", rawInput: { command: "npm test" } };
  it("never retargets a focused link when a new live tail replaces it", () => {
    const { window, doc, posted } = bootWebview();
    dispatch(window, { type: "toolCall", call });
    dispatch(window, { type: "setAllToolDetails", open: true });
    const live = (seq: number, output: string) => dispatch(window, { type: "liveCommandOutput", toolCallId: "cmd", seq, output });
    const first = "https://example.test/one";
    live(1, "old " + first + "\n");
    const original = doc.querySelector<HTMLAnchorElement>(".cmd-live-pre a")!;
    original.focus();
    live(2, "new " + first + "-more\n");
    expect(original.isConnected).toBe(false);
    expect(original.getAttribute("href")).toBe(first);
    click(window, original);
    expect(posted.some(m => m.type === "openUrl")).toBe(false);
    const replacement = doc.querySelector(".cmd-live-pre a")!;
    live(3, "new https://other.test/\n");
    expect(replacement.isConnected).toBe(false);
    expect(doc.querySelector(".cmd-live-pre a")?.getAttribute("href")).toBe("https://other.test/");
  });

  it("leaves out colour codes, one still arriving included", () => {
    const { window, doc } = bootWebview({ remote: true });
    const live = (seq: number, output: string) => dispatch(window, { type: "liveCommandOutput", toolCallId: "cmd", seq, output });
    dispatch(window, { type: "toolCall", call });
    click(window, doc.querySelector(".tool-group-header")!);
    live(1, "\x1b[32mok\x1b[");
    const pre = doc.querySelector<HTMLElement>(".cmd-live-pre")!;
    expect(pre.textContent).toBe("ok");
    live(2, "\x1b[32mok\x1b[39m a[1m] \x1b[2Kend");
    expect(pre.textContent).toBe("ok a[1m] \x1b[2Kend");
  });

  it("keeps live links and selected text in place as the output grows", () => {
    const { window, doc } = bootWebview({ remote: true });
    const live = (seq: number, output: string) => dispatch(window, { type: "liveCommandOutput", toolCallId: "cmd", seq, output });
    dispatch(window, { type: "toolCall", call });
    click(window, doc.querySelector(".tool-group-header")!);
    const url = "https://example.test/login";
    live(1, "Open https://example.test/log");
    const pre = doc.querySelector<HTMLElement>(".cmd-live-pre")!;
    const partial = pre.querySelector("a")!;
    live(2, `Open ${url}\n`);
    const link = pre.querySelector("a")!;
    expect(link).toBe(partial);
    expect(link.getAttribute("href")).toBe(url);
    const selection = window.getSelection()!;
    const range = doc.createRange();
    range.selectNodeContents(link);
    selection.addRange(range);
    Object.defineProperties(pre, { clientHeight: { value: 100 }, scrollHeight: { value: 500 } });
    pre.scrollTop = 42;
    pre.dispatchEvent(new window.Event("scroll"));
    const output = `Open ${url}\n<script>bad()</script> http://localhost:3000/\n`;
    live(3, output);
    live(2, "stale https://other.test");
    expect(doc.querySelector(".cmd-live-pre")).toBe(pre);
    expect(pre.textContent).toBe(output);
    expect(pre.querySelector("script")).toBeNull();
    expect(pre.querySelector("a")).toBe(link);
    expect(selection.toString()).toBe(url);
    expect(pre.scrollTop).toBe(42);
    expect([...pre.querySelectorAll("a")].map(a => a.getAttribute("href"))).toEqual([url, "http://localhost:3000/"]);
    selection.removeAllRanges();
    pre.scrollTop = 400;
    pre.dispatchEvent(new window.Event("scroll"));
    live(4, "tail replaced");
    expect(pre.scrollTop).toBe(500);
    expect(pre.querySelector("a")).toBeNull();
    expect(pre.textContent).toBe("tail replaced");
  });

  it.each([false, true])("fills and replaces only the OUT row (remote=%s)", remote => {
    const h = bootWebview({ remote });
    try {
      const post = (frame: any) => dispatch(h.window, frame);
      const live = (seq: number, output: string) => post({ type: "liveCommandOutput", toolCallId: "cmd", seq, output });
      post({ type: "toolCall", call });
      const group = h.doc.querySelector(".tool-group")!;
      const label = group.querySelector(".tool-group-label")!.textContent;
      click(h.window, group.querySelector(".tool-group-header")!);
      live(2, "one\ntwo"); live(1, "stale");
      const pre = () => h.doc.querySelector(".cmd-out pre");
      expect(pre()?.textContent).toBe("one\ntwo");
      expect(group.querySelector(".tool-group-label")!.textContent).toBe(label);
      const node = pre(); live(3, "one\ntwo\nthree");
      expect(pre()).toBe(node);
      live(4, "<script>output as text</script>");
      expect(pre()?.textContent).toBe("<script>output as text</script>");
      expect(pre()?.querySelector("script")).toBeNull();
      post({ type: "toolCallUpdate", call: { toolCallId: "cmd", status: "completed", rawOutput: { output: "final", exit_code: 1 } } });
      live(5, "late");
      expect(pre()?.textContent).toBe("final");
      expect(h.doc.querySelector(".cmd-out-marker")?.textContent).toBe("exit 1");
      expect(h.doc.querySelectorAll(".cmd-out")).toHaveLength(1);
      post({ type: "clearMessages" }); post({ type: "toolCall", call }); live(8, "catch-up snapshot");
      post({ type: "setAllToolDetails", open: true });
      expect(pre()?.textContent).toBe("catch-up snapshot");
      post({ type: "exit", code: 1 }); live(9, "late after exit");
      expect(h.doc.querySelector(".cmd-out-live")).toBeNull();
    } finally { h.window.close(); }
  });

  it("an old host shows only IN until completion", () => {
    const h = bootWebview();
    try {
      dispatch(h.window, { type: "toolCall", call });
      dispatch(h.window, { type: "setAllToolDetails", open: true });
      expect(h.doc.querySelector(".cmd-out")).toBeNull();
      dispatch(h.window, { type: "toolCallUpdate", call: { toolCallId: "cmd", status: "completed", rawOutput: "final" } });
      expect(h.doc.querySelector(".cmd-out pre")?.textContent).toBe("final");
    } finally { h.window.close(); }
  });

  it("keeps a closed step quiet, catches up under Expand tool details and replaces a Grok launch receipt after turn end", () => {
    const h = bootWebview({ remote: true });
    try {
      const post = (frame: any) => dispatch(h.window, frame);
      const live = (seq: number, output: string) => post({ type: "liveCommandOutput", toolCallId: "cmd", seq, output });
      post({ type: "appPurpose", value: "coding" });
      post({ type: "toolCall", call });
      live(1, "partial");
      expect(h.doc.querySelector(".cmd-out-live")).toBeNull();
      post({ type: "expandCommandOutputs", value: true });
      expect(h.doc.querySelector(".cmd-out-live pre")?.textContent).toBe("partial");
      post({ type: "toolCallUpdate", call: { toolCallId: "cmd", status: "completed", rawOutput: { type: "BackgroundTaskStarted" }, content: [{ type: "content", content: { type: "text", text: "launch receipt" } }] } });
      post({ type: "agentEnd" });
      live(2, "partial\nmore");
      expect(h.doc.querySelector(".cmd-out-live pre")?.textContent).toBe("partial\nmore");
      post({ type: "commandOutput", terminalToolCallId: "cmd", command: "npm test", output: "authoritative", exitCode: 0, truncated: false, agentSawCut: true });
      live(3, "late");
      expect(h.doc.querySelector(".cmd-out pre")?.textContent).toBe("authoritative");
      expect(h.doc.querySelector(".cmd-out-live")).toBeNull();
    } finally { h.window.close(); }
  });

  it("exports the same finished command after settlement without the live text", () => {
    const frames = [{ type: "userMessage", text: "Run tests" }, { type: "toolCall", call }, { type: "agentEnd" },
      { type: "commandOutput", command: "npm test", output: "final output", exitCode: 0, agentSawCut: true }];
    const live = { type: "liveCommandOutput", toolCallId: "cmd", seq: 1, output: "discard me" };
    const withId = [...frames.slice(0, -1), live, { ...frames.at(-1), terminalToolCallId: "cmd" }];
    expect(exportSessionMarkdown(withId)).toBe(exportSessionMarkdown(frames));
  });

  it("keeps a Grok final result visible if its launch was outside the retained history", () => {
    const h = bootWebview({ remote: true });
    try {
      dispatch(h.window, { type: "toolCall", call: { ...call, toolCallId: "other" } });
      // The visible step has the same command, but owns a different process.
      dispatch(h.window, { type: "commandOutput", terminalToolCallId: "missing", command: "npm test",
        output: "finished earlier command", exitCode: 0, truncated: false, agentSawCut: true });
      const rows = [...h.doc.querySelectorAll(".tool-item, .tool-flat")];
      const owner = rows.find(row => (row as any)._call?.toolCallId === "missing");
      expect(owner?.querySelector(".cmd-out pre")?.textContent).toBe("finished earlier command");
      expect(rows.find(row => (row as any)._call?.toolCallId === "other")?.querySelector(".cmd-out")).toBeNull();
    } finally { h.window.close(); }
  });

  it("rehydrates long final output with the original cap and no live snapshot", () => {
    const h = bootWebview({ remote: true });
    try {
      const post = (frame: any) => dispatch(h.window, frame);
      const output = "line\n".repeat(22000);
      const final = { type: "toolCallUpdate", call: { toolCallId: "cmd", status: "completed", rawOutput: { output, exit_code: 0 } } };
      post({ type: "appPurpose", value: "coding" });
      post({ type: "expandCommandOutputs", value: true });
      post({ type: "toolCall", call });
      post({ type: "liveCommandOutput", toolCallId: "cmd", seq: 1, output: "partial" });
      expect(h.doc.querySelector(".cmd-out-live pre")?.textContent).toBe("partial");
      post(final);
      expect(h.doc.querySelector(".cmd-out pre")?.textContent).toBe(output.slice(0, 100000));
      post({ type: "clearMessages" });
      post({ type: "historyReplay", active: true });
      post({ type: "toolCall", call }); post(final);
      post({ type: "historyReplay", active: false });
      expect(h.doc.querySelector(".cmd-out pre")?.textContent).toBe(output.slice(0, 100000));
      expect(h.doc.querySelector(".cmd-out-live")).toBeNull();
    } finally { h.window.close(); }
  });
});
