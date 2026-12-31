import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AcpClient } from "../src/acp";
import { childStreamFromRoute } from "../src/acp-dispatch";
import { ClaudeBackend } from "../src/claude-backend";
import type { HostMsg } from "../src/protocol";
import { RemoteClientState } from "../src/remote-client-state";
import { Session } from "../src/session";
import { GrokSidebar } from "../src/sidebar";
import { bootWebview, click, dispatch, type Harness } from "./webview-harness";
import background from "./fixtures/claude-background-subagent.json";

const sessionId = "11111111-2222-4333-8444-555555555555";
const agentId = "agent-tool";
const text = (value: string) => ({ type: "text", text: value });
const chunk = (sessionUpdate: string, value: string) => ({ sessionUpdate, content: text(value) });
const child = (update: object, parentToolUseId = agentId, toolName?: string) => ({
  ...update, _meta: { claudeCode: { parentToolUseId, toolName } },
});
const tool = (toolCallId: string, title: string) => ({ sessionUpdate: "tool_call", toolCallId, title, kind: "read", status: "pending" });
const update = (client: AcpClient, frame: unknown, _meta?: object) => (client as any).onLine(JSON.stringify({
  jsonrpc: "2.0", method: "session/update", params: { sessionId, update: frame, _meta },
}));

const windows: Harness["window"][] = [];
afterEach(() => {
  for (const window of windows.splice(0)) window.happyDOM.abort();
  vi.unstubAllEnvs();
});

function view(remote = false) {
  const webview = bootWebview({ remote });
  windows.push(webview.window);
  return webview;
}

function setup(cwd = process.cwd()) {
  const backend = new ClaudeBackend();
  const log = vi.fn();
  const client = new AcpClient({ cliPath: "unused", cwd, log, backend });
  const frames: HostMsg[] = [];
  client.on("childStream", ({ childSessionId, route }) => {
    const payload = childStreamFromRoute(childSessionId, route);
    if (payload) frames.push({ type: "childStream", ...payload });
  });
  for (const event of ["toolCall", "toolCallUpdate"] as const) client.on(event, call => frames.push({ type: event, call }));
  client.on("messageChunk", (text, _meta, messageId) => frames.push({ type: "messageChunk", text, messageId }));
  client.on("userMessageChunk", text => frames.push({ type: "userMessageChunk", text }));
  return { client, frames, backend, log };
}

describe("Claude child stream", () => {
  // Claude 2.1.357 splits the report, delivery acknowledgement and pointer.
  const pointer = "  This agent's report was delivered to you as a message from \"a123\" (its SubagentHandback call). Read it there; it is not repeated here.\n  \nagentId: a123 (use SendMessage with to: 'a123', summary: '<5-10 word recap>' to continue this agent)\n<usage>subagent_tokens: 41463\ntool_uses: 0\nduration_ms: 2387</usage>";
  const report = "Done. As instructed, I replied with the single word \"ok\" and did nothing else: no files read or changed, no commands run, no tools called beyond this handback.";
  it.each(["live", "replay", "response only"])("renders the report once (%s)", async source => {
    const { client, frames } = setup();
    client.sessionId = sessionId;
    update(client, background.launch[0]);
    if (source !== "response only") {
      update(client, child({ ...tool("send", "SubagentHandback"), rawInput: { message: report } }, agentId, "SubagentHandback"));
      update(client, child({ sessionUpdate: "tool_call_update", toolCallId: "send", status: "completed" }, agentId, "SubagentHandback"));
    }
    const finish = { sessionUpdate: "tool_call_update", toolCallId: agentId };
    if (source !== "replay") update(client, { ...finish, _meta: { claudeCode: { toolName: "Agent",
      toolResponse: { agentId: "a123", handbackReport: { text: report, toolUseId: "send" } } } } });
    update(client, { ...finish, status: "completed", rawOutput: [text(pointer)] });
    const { doc, window } = view();
    for (const frame of frames) dispatch(window, frame);
    expect(frames.filter(frame => frame.type === "childStream")).toHaveLength(0);
    const find = (window as any).__grokFind;
    find.open();
    find.setQuery("As instructed");
    find.next();
    expect(doc.querySelector(".find-count")?.textContent).toMatch(/1/);
    click(window, doc.querySelector(".subagent-result .msg-copy-btn")!);
    expect(await window.navigator.clipboard.readText()).toBe(report);
    expect(doc.querySelector(".subagent-card")?.textContent).not.toContain("SubagentHandback");
    expect(frames.at(-1)).toMatchObject({ call: { rawOutput: { output: report },
      _meta: { subagentUsage: { tokens: 41463, durationMs: 2387 } } } });
    const md = (window as any).GrokWebviewHelpers.exportSessionMarkdown(frames);
    expect(md).toContain(report);
    expect(md).not.toContain("SubagentHandback");
  });

  it("unwraps the direct report after Claude lists the tools used", () => {
    const { client, frames } = setup();
    update(client, background.launch[0]);
    const raw = "  <tools-used-before-summary>Read</tools-used-before-summary>\n  \n"
      + "[Subagent hand-back] The text below is the final report. The report follows:\n  alpha fruit"
      + pointer.slice(pointer.indexOf("\nagentId:"));
    update(client, { sessionUpdate: "tool_call_update", toolCallId: agentId, status: "completed", rawOutput: [text(raw)] });
    expect(frames.at(-1)).toMatchObject({ call: { rawOutput: { output: "alpha fruit" } } });
  });

  it("leaves a quotation of the pointer intact", () => {
    const { client, frames } = setup();
    update(client, background.launch[0]);
    update(client, child({ ...tool("send", "SubagentHandback"), rawInput: { message: report } }, agentId, "SubagentHandback"));
    update(client, { sessionUpdate: "tool_call_update", toolCallId: agentId, status: "completed", rawOutput: [text(pointer + " quoted")] });
    expect(frames.at(-1)).toMatchObject({ call: { rawOutput: { output: pointer + " quoted" } } });
  });

  it.each([false, true])("routes child activity before settlement (background=%s)", async (asyncAgent) => {
    const { client, frames } = setup();
    client.sessionId = sessionId;
    const occupancy = vi.fn();
    const titles = vi.fn();
    const usage = vi.fn();
    const plans = vi.fn();
    const parentThoughts = vi.fn();
    client.on("contextUsage", occupancy).on("sessionTitle", titles).on("adapterUsageUpdate", usage).on("plan", plans).on("thoughtChunk", parentThoughts);
    update(client, background.launch[0]);
    if (asyncAgent) for (const frame of background.launch.slice(1)) update(client, frame);
    update(client, child(chunk("agent_thought_chunk", "child thinking")));
    update(client, child({ ...chunk("agent_message_chunk", "child answer"), messageId: "child-reply" }), { totalTokens: 5000 });
    update(client, child(chunk("user_message_chunk", "private child prompt")));
    update(client, child({ sessionUpdate: "usage_update", used: 5000, size: 200000 }));
    update(client, child({ sessionUpdate: "plan", entries: [] }));
    update(client, child({ sessionUpdate: "session_info_update", title: "child title" }));
    update(client, child(tool("child-read", "Read child file"), agentId, "Read"));
    // Progress frames can omit the ancestry after the tool has been identified.
    update(client, { sessionUpdate: "tool_call_update", toolCallId: "child-read", status: "completed" });
    update(client, child(tool("nested", "Nested agent"), agentId, "Agent"));
    update(client, child(chunk("agent_message_chunk", "nested answer"), "nested"));
    update(client, { ...tool("parent-read", "Read parent file"), _meta: { claudeCode: { toolName: "Read" } } });
    update(client, { ...chunk("agent_message_chunk", "parent answer"), messageId: "parent-reply" });

    expect(frames[0]).toMatchObject({ type: "toolCall", call: { toolCallId: agentId, child_session_id: agentId } });
    expect(frames.filter(frame => frame.type === "childStream")).toMatchObject([
      { childSessionId: agentId, event: "thoughtChunk", text: "child thinking" },
      { childSessionId: agentId, event: "messageChunk", text: "child answer" },
      { childSessionId: agentId, event: "toolCall", call: { toolCallId: "child-read" } },
      { childSessionId: agentId, event: "toolCallUpdate", call: { toolCallId: "child-read", status: "completed" } },
      { childSessionId: agentId, event: "toolCall", call: { toolCallId: "nested" } },
      { childSessionId: agentId, event: "messageChunk", text: "nested answer" },
    ]);
    expect(frames.filter(frame => frame.type === "messageChunk" || frame.type === "userMessageChunk"))
      .toEqual([{ type: "messageChunk", text: "parent answer", messageId: "parent-reply" }]);
    expect(frames.filter(frame => frame.type === "toolCall").map(frame => frame.call.toolCallId)).toEqual([agentId, "parent-read"]);
    for (const listener of [occupancy, titles, usage, plans, parentThoughts]) expect(listener).not.toHaveBeenCalled();

    if (asyncAgent) {
      update(client, chunk("user_message_chunk", "<task-notification><task-id>agent-task</task-id><status>completed</status><result>hand-back</result></task-notification>"));
    } else {
      update(client, { sessionUpdate: "tool_call_update", toolCallId: agentId, status: "completed", rawOutput: [text("hand-back")] });
    }
    expect(frames.at(-1)).toMatchObject({ type: "toolCallUpdate", call: { child_session_id: agentId, status: "completed", rawOutput: { output: "hand-back" } } });
    const { doc, window } = view();
    for (const frame of frames) dispatch(window, frame);
    expect(doc.querySelectorAll(".subagent-card")).toHaveLength(1);
    expect(doc.querySelector(".subagent-stream")?.textContent).toContain("child answer");
    expect(doc.querySelector(".subagent-stream")?.textContent).toContain("nested answer");
    expect(doc.querySelector(".subagent-result")?.textContent).toContain("hand-back");

    if (asyncAgent) {
      const oldPhone = view(true);
      for (const frame of frames) if (frame.type !== "childStream") dispatch(oldPhone.window, frame);
      expect(oldPhone.doc.querySelectorAll(".subagent-card")).toHaveLength(1);
      expect(oldPhone.doc.querySelector(".subagent-result")?.textContent).toContain("hand-back");
      expect(oldPhone.doc.querySelector(".subagent-stream")?.textContent).toBe("");
    }
  });

  it("keeps a subagent's file edits and a forked skill's tools in the transcript", () => {
    const { client, frames } = setup();
    client.sessionId = sessionId;
    update(client, background.launch[0]);
    const diff = { type: "diff", path: "src/a.ts", oldText: "old line", newText: "new line" };
    update(client, child({ sessionUpdate: "tool_call", toolCallId: "child-edit", title: "Edit src/a.ts", kind: "edit", status: "pending", content: [diff] }, agentId, "Edit"));
    update(client, child(chunk("agent_message_chunk", "child answer")));
    // Progress frames can omit the ancestry after the tool has been identified.
    update(client, { sessionUpdate: "tool_call_update", toolCallId: "child-edit", status: "completed" });
    update(client, { ...tool("skill", "Skill"), _meta: { claudeCode: { toolName: "Skill" } } });
    update(client, child({ ...tool("skill-bash", "Run ls"), kind: "execute" }, "skill", "Bash"));
    update(client, { sessionUpdate: "tool_call_update", toolCallId: "skill-bash", status: "completed" });

    expect(frames.filter(frame => frame.type === "childStream")).toMatchObject([
      { childSessionId: agentId, event: "messageChunk", text: "child answer" },
    ]);
    expect(frames.filter(frame => frame.type === "toolCall").map(frame => frame.call.toolCallId))
      .toEqual([agentId, "child-edit", "skill", "skill-bash"]);
    expect(frames.filter(frame => frame.type === "toolCallUpdate").map(frame => frame.call.toolCallId))
      .toEqual(["child-edit", "skill-bash"]);

    const { doc, window } = view();
    for (const frame of frames.slice(0, 2)) dispatch(window, frame);
    dispatch(window, { type: "permissionRequest", req: { id: 7, toolCall: { toolCallId: "child-edit", title: "Edit src/a.ts", kind: "edit" },
      options: [{ optionId: "allow", name: "Allow once", kind: "allow_once" }] } });
    expect(doc.querySelector(".permission .card-subtitle")?.textContent).toContain("src/a.ts");
  });

  it("skips both imports when only another Claude chat has subagents", async () => {
    const cwd = mkdtempSync(join(process.cwd(), ".claude-no-children-"));
    vi.stubEnv("CLAUDE_CONFIG_DIR", cwd);
    try {
      const project = join(cwd, "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"));
      mkdirSync(join(project, "another", "subagents"), { recursive: true });
      mkdirSync(join(project, sessionId), { recursive: true });
      const backend = new ClaudeBackend();
      const resolve = vi.spyOn(backend as any, "adapterPath");
      expect([...(await backend.prepareChildReplay(sessionId, cwd))(agentId)]).toEqual([]);
      expect(resolve).not.toHaveBeenCalled();
    } finally { rmSync(cwd, { recursive: true, force: true }); }
  });

  it.each(["normal", "long", "named"])("loads the bundled SDK's child transcripts beside their cards before the next parent turn (%s project)", async layout => {
    const config = mkdtempSync(join(process.cwd(), ".claude-child-history-"));
    const cwd = layout === "long" ? join(config, "project".repeat(29)) : config;
    vi.stubEnv("CLAUDE_CONFIG_DIR", config);
    vi.stubEnv("CLAUDE_CODE_PROJECT_DIR_NAME", layout === "named" ? "example" : "");
    vi.stubEnv("GROK_TEST_CLAUDE_ACP_ADAPTER_PATH", "");
    const encoded = cwd.replace(/[^a-zA-Z0-9]/g, "-");
    const hash = cwd.split("").reduce((sum, ch) => (31 * sum + ch.charCodeAt(0)) | 0, 0);
    const project = join(config, "projects", layout === "named" ? "example"
      : layout === "long" ? encoded.slice(0, 200) + "-" + Math.abs(hash).toString(36) : encoded);
    const children = join(project, sessionId, "subagents");
    mkdirSync(children, { recursive: true });
    const writeTranscript = (file: string, turns: ["user" | "assistant", unknown][]) => {
      const uuid = (index: number) => `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`;
      const records = turns.map(([role, content], index) => ({
        type: role, uuid: uuid(index), parentUuid: index ? uuid(index - 1) : null, sessionId, cwd,
        timestamp: "2026-11-20T00:00:00.000Z", message: { role, content },
      }));
      writeFileSync(file, records.map(record => JSON.stringify(record)).join("\n") + "\n");
    };
    try {
      writeTranscript(join(project, `${sessionId}.jsonl`), [["user", "Parent prompt"]]);
      writeTranscript(join(children, "agent-root.jsonl"), [
        ["user", "hidden child prompt"],
        ["assistant", [{ type: "thinking", thinking: "child thinking" }, text("first child answer"),
          { type: "tool_use", id: "nested", name: "Agent", input: { description: "Delegate again", prompt: "Nested task" } }]],
        ["user", [{ type: "tool_result", tool_use_id: "nested", content: "nested hand-back" }]],
        ["assistant", [text("second child answer")]],
        ["assistant", [{ type: "tool_use", id: "send", name: "SubagentHandback", input: { message: report } }]],
        ["user", [{ type: "tool_result", tool_use_id: "send", content: "Report delivered to your caller." }]],
      ]);
      writeFileSync(join(children, "agent-root.meta.json"), JSON.stringify({ toolUseId: agentId }));
      writeTranscript(join(children, "agent-grandchild.jsonl"), [["assistant", [text("nested answer")]]]);
      writeFileSync(join(children, "agent-grandchild.meta.json"), JSON.stringify({ toolUseId: "nested", parentAgentId: "root" }));
      writeTranscript(join(children, "agent-workflow.jsonl"), [["assistant", [text("unmatched workflow sidechain")]]]);
      writeFileSync(join(children, "agent-workflow.meta.json"), JSON.stringify({ toolUseId: "workflow" }));

      const { client, frames, backend, log } = setup(cwd);
      const sdk: typeof import("@anthropic-ai/claude-agent-sdk") = await (backend as any).loadSdk();
      expect((await sdk.getSessionMessages(sessionId)).map(message => message.parent_tool_use_id)).toEqual([null]);
      expect(await sdk.listSubagents(sessionId)).toEqual(expect.arrayContaining(["root", "grandchild", "workflow"]));
      const list = vi.fn(sdk.listSubagents);
      const messages = vi.fn(sdk.getSubagentMessages);
      vi.spyOn(backend as any, "loadSdk").mockResolvedValue({ listSubagents: list, getSubagentMessages: messages });
      const prepareChildReplay = vi.spyOn(backend, "prepareChildReplay");
      const request = vi.fn(async (method: string) => {
        if (method === "session/load") {
          update(client, chunk("user_message_chunk", "Parent prompt"));
          update(client, background.launch[0]);
          update(client, { sessionUpdate: "tool_call_update", toolCallId: agentId, status: "completed", rawOutput: pointer });
          update(client, chunk("agent_message_chunk", "Parent answer"));
          update(client, chunk("user_message_chunk", "Next parent prompt"));
        }
        return {};
      });
      (client as any).request = request;
      await client.loadSession(sessionId);
      await prepareChildReplay.mock.results[0].value;
      expect(list).toHaveBeenCalledWith(sessionId, { dir: cwd });
      expect(messages).toHaveBeenCalledWith(sessionId, "root", { dir: cwd });
      expect(log.mock.calls.flat().join("\n")).not.toMatch(/handler error|Could not read child history/);
      expect(request.mock.calls[0][0]).toBe("session/load");
      expect(frames.map(frame => frame.type === "childStream" ? frame.event : frame.type)).toEqual([
        "userMessageChunk", "toolCall", "thoughtChunk", "messageChunk", "toolCall", "messageChunk",
        "toolCallUpdate", "messageChunk", "toolCallUpdate", "messageChunk", "userMessageChunk",
      ]);
      expect(frames.filter(frame => frame.type === "childStream" && frame.event === "messageChunk")).toMatchObject([
        { childSessionId: agentId, text: "first child answer" },
        { childSessionId: agentId, text: "nested answer" },
        { childSessionId: agentId, text: "second child answer" },
      ]);
      expect(frames.filter(frame => frame.type === "userMessageChunk").map(frame => frame.text)).toEqual(["Parent prompt", "Next parent prompt"]);

      const { doc, window } = view();
      (window as any).__grokHistoryWindow = 1;
      dispatch(window, { type: "historyReplay", active: true });
      for (const frame of frames) dispatch(window, frame);
      dispatch(window, { type: "historyReplay", active: false });
      expect(doc.querySelector(".subagent-card")).toBeNull();
      expect((window as any).__grokHistory.expandMore()).toBe(true);
      const card = doc.querySelector(".subagent-card")!;
      expect(card.querySelector(".subagent-result")?.textContent).toContain(report);
      expect(card.getAttribute("data-child-session-id")).toBe(agentId);
      expect([...card.querySelectorAll(".subagent-prose")].map(el => el.textContent)).toEqual([
        "first child answer", "nested answersecond child answer",
      ]);
      expect([...doc.querySelectorAll(".msg.user .body")].map(el => el.textContent)).toEqual(["Parent prompt", "Next parent prompt"]);
    } finally {
      rmSync(config, { recursive: true, force: true });
    }
  });

  it.each([["local", sessionId], ["remote", sessionId], ["local", "child-session"], ["remote", "child-session"]] as const)("answers a child-only tool's permission from the %s card, asked by %s", async (origin, asker) => {
    const { client, frames } = setup();
    client.sessionId = sessionId;
    const written: unknown[] = [];
    (client as any).proc = { killed: false, stdin: { writable: true, write: (line: string) => written.push(JSON.parse(line)) } };
    const session = new Session();
    session.provider = "claude";
    session.client = client;
    session.activeSessionId = sessionId;
    session.cwd = process.cwd();
    const webview = view(origin === "remote");
    const sidebar = Object.create(GrokSidebar.prototype);
    const remoteClients = new RemoteClientState<Session>(session.cwd);
    remoteClients.ready("phone");
    remoteClients.setActive("phone", session);
    Object.assign(sidebar, {
      focused: session, remoteClients, pendingTurnDiffCaptures: new Map(),
      view: origin === "local" ? { webview: { postMessage: (msg: HostMsg) => dispatch(webview.window, msg) } } : undefined,
      sendRemoteClient: (_clientId: string, msg: HostMsg) => { if (origin === "remote") dispatch(webview.window, msg); },
      localizeHistoryMessage: (msg: HostMsg) => msg,
      authorizedSessionCwds: () => [session.cwd], workspaceRoot: () => session.cwd,
      host: { workspaceRoot: () => session.cwd, appendLine: vi.fn() },
      state: { get: (_key: string, fallback: unknown) => fallback, update: vi.fn(async () => {}) },
      captureRemoteRequester: vi.fn(), mirrorToProjectsRail: vi.fn(), closeDiffForRequest: vi.fn(),
      setStatus: vi.fn(), noteAnswered: vi.fn(),
    });
    client.on("permissionRequest", req => sidebar.handlePermissionRequest(session, client, req, session.cwd));

    update(client, background.launch[0]);
    const call = child(tool("child-read", "Read child file"), agentId, "Read");
    update(client, call);
    dispatch(webview.window, { type: "session", sessionId });
    for (const frame of frames) dispatch(webview.window, frame);
    expect(webview.doc.querySelector(".subagent-tool")?.getAttribute("data-tool-call-id")).toBe("child-read");
    expect(frames.filter(frame => frame.type === "toolCall").map(frame => frame.call.toolCallId)).toEqual([agentId]);
    (client as any).onLine(JSON.stringify({ jsonrpc: "2.0", id: 91, method: "session/request_permission", params: {
      sessionId: asker, toolCall: call, options: [{ optionId: "allow-child", kind: "allow_once", name: "Allow once" }],
    } }));
    expect(session.pendingPermissions.get(91)?.toolCallId).toBe("child-read");
    const button = webview.doc.querySelector<HTMLButtonElement>(".card.permission .card-actions button")!;
    expect(button.textContent).toContain("Allow once");
    button.click();
    const answer = webview.posted.find(message => message.type === "permissionAnswer");
    expect(answer).toEqual({ type: "permissionAnswer", sessionId, requestId: 91, optionId: "allow-child" });
    await sidebar.onMessage(answer, origin, origin === "remote" ? "phone" : undefined);
    expect(written).toEqual([{ jsonrpc: "2.0", id: 91, result: { outcome: { outcome: "selected", optionId: "allow-child" } } }]);
    expect(session.pendingPermissions.has(91)).toBe(false);
  });
});
