import { afterEach, describe, expect, it, vi } from "vitest";
import { AcpClient } from "../src/acp";
import { ClaudeBackend } from "../src/claude-backend";
import { CodexBackend } from "../src/codex-backend";
import { MuseBackend } from "../src/muse-backend";
import { GrokSidebar } from "../src/sidebar";
import { Session, beginTurn, sessionUiSnapshot } from "../src/session";
import { RemoteClientState } from "../src/remote-client-state";
import { parseWebviewMsg } from "../src/desktop/webview-msg-validate";
import { allowFromRemote, remoteRequiresBoundSession } from "../src/remote-policy";
import { parseRunProgressUpdate } from "../src/run-progress";
import type { WebviewMsg } from "../src/protocol";
import { bootWebview, dispatch, type Harness } from "./webview-harness";
import background from "./fixtures/claude-background-subagent.json";
import commands from "./fixtures/background-commands.json";
import codexCommand from "./fixtures/codex-background-command.json";
import codexNatural from "./fixtures/codex-background-natural.json";
import { commandOutputFromLiveTerminal } from "../src/acp-dispatch";

type Stop = Extract<WebviewMsg, { type: "stopDelegatedWork" }>;
const windows: Harness["window"][] = [];
afterEach(() => {
  for (const window of windows.splice(0)) window.happyDOM.abort();
});

const token = "11111111-2222-4333-8444-555555555555";
const stop = (kind: Stop["kind"], id: string, stopToken = token): Stop => ({ type: "stopDelegatedWork", kind, id, stopToken });
const controls = (h: Harness) => [...h.doc.querySelectorAll<HTMLButtonElement>(".run-progress-btn")];
const view = (remote = false) => {
  const h = bootWebview({ remote });
  windows.push(h.window);
  return h;
};
const agent = { sessionUpdate: "tool_call", kind: "subagent", toolCallId: "agent", status: "in_progress", title: "Check output" };
const workflow = { sessionUpdate: "workflow_updated", status: "running", run_id: "workflow", name: "check-output", controlsAvailable: false };

function host(provider: "claude" | "muse" | "codex" | "grok", sessionId = "first") {
  const backend = provider === "claude" ? new ClaudeBackend() : provider === "muse" ? new MuseBackend()
    : provider === "codex" ? new CodexBackend() : undefined;
  const client = new AcpClient({ backend, cliPath: "unused", cwd: process.cwd(), log: vi.fn() });
  client.sessionId = sessionId;
  const session = new Session();
  session.client = client;
  session.provider = provider;
  session.cwd = process.cwd();
  const remoteClients = new RemoteClientState<Session>(session.cwd);
  remoteClients.ready("phone");
  remoteClients.setActive("phone", session);
  const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
    focused: session, remoteClients, workspaceRoot: () => session.cwd, captureRemoteRequester: vi.fn(),
    authorizedSessionCwds: () => [session.cwd], host: { appendLine: vi.fn() },
  });
  const traces: any[] = [];
  const onLine = (msg: object) => (client as any).onLine(JSON.stringify({ jsonrpc: "2.0", ...msg }));
  (client as any).proc = { killed: false, stdin: { writable: true, write: (line: string) => traces.push(JSON.parse(line)) } };
  const update = (update: object, source = sessionId) => onLine({ method: "session/update", params: { sessionId: source, update } });
  const reply = (id: number, result: object) => onLine({ id, result });
  const h = view(true);
  for (const type of ["toolCall", "toolCallUpdate"] as const) client.on(type, call => dispatch(h.window, { type, call }));
  client.on("backgroundCommands", message => dispatch(h.window, message));
  client.on("subagentLifecycle", raw => dispatch(h.window, { type: "runProgress", update: parseRunProgressUpdate(raw) }));
  const notices = vi.fn(), complete = vi.fn();
  client.on("notice", notices).on("promptComplete", complete);
  return { client, session, sidebar, traces, update, reply, h, notices, complete };
}

function clickStop(h: Harness): Stop {
  const summary = h.doc.querySelector<HTMLButtonElement>(".workflow-pin-summary[aria-expanded='false']");
  summary?.click();
  const [button] = controls(h);
  expect(button?.textContent).toBe("Stop");
  button.click();
  return parseWebviewMsg(h.posted.at(-1)) as Stop;
}

describe("card Stop", () => {
  it("stops the measured Codex shell task from its bound phone and retains the stopped result", async () => {
    const { client, sidebar, update, reply, traces, h, session } = host("codex");
    const [start, backgrounded, spawn, stopped, final] = codexCommand;
    dispatch(h.window, { type: "agentStart" });
    [start, backgrounded, spawn].forEach(frame => update(frame));
    dispatch(h.window, { type: "agentEnd" });
    const snapshot = client.backgroundCommandSnapshot();
    expect(snapshot.commands).toMatchObject([{ toolCallId: spawn.toolCallId, status: "running", stopToken: expect.any(String) }]);
    expect(h.doc.querySelector(".background-command-state > span")?.textContent).toBe("Running in background · live below");
    expect(h.doc.getElementById("send-btn")?.classList.contains("stop")).toBe(false);
    const reopened = view(true);
    dispatch(reopened.window, { type: "historyReplay", active: true });
    dispatch(reopened.window, { type: "toolCall", call: start });
    dispatch(reopened.window, { type: "historyReplay", active: false });
    for (const msg of sessionUiSnapshot(session, "agent")) dispatch(reopened.window, msg);
    reopened.doc.querySelector<HTMLButtonElement>(".workflow-pin-summary")!.click();
    const msg = clickStop(reopened);
    const foreign = host("codex", "other");
    [start, backgrounded, spawn].forEach(frame => foreign.update(frame));
    await foreign.sidebar.onMessage(msg, "remote", "phone");
    expect(foreign.traces).toHaveLength(0);
    const request = sidebar.onMessage(msg, "remote", "phone");
    expect(traces[0]).toMatchObject({ method: "_session/async_task/stop", params: { sessionId: "first", asyncTaskId: spawn.asyncTaskId } });
    update(stopped);
    reply(traces[0].id, { stopped: true });
    await request;
    const finalTool = vi.fn(); client.on("toolCallUpdate", finalTool);
    update(final);
    expect(client.backgroundCommandSnapshot().commands).toMatchObject([{ status: "stopped", exitCode: -1, stopToken: undefined }]);
    expect(h.doc.querySelector(".background-command-state > span")?.textContent).toBe("Stopped · exit -1");
    expect(h.doc.querySelector(".tool-failed, .cmd-out.failed")).toBeNull();
    expect(h.doc.querySelector(".cmd-out pre")?.textContent).toContain("PROBE_TICK_3");
    expect(h.doc.querySelector(".workflow-pin-summary")).toBeNull();
    const settled = view(true);
    dispatch(settled.window, { type: "historyReplay", active: true });
    dispatch(settled.window, { type: "toolCall", call: start });
    dispatch(settled.window, { type: "toolCallUpdate", call: backgrounded });
    dispatch(settled.window, { type: "toolCallUpdate", call: finalTool.mock.lastCall![0] });
    dispatch(settled.window, { type: "historyReplay", active: false });
    for (const msg of sessionUiSnapshot(session, "agent")) dispatch(settled.window, msg);
    expect(settled.doc.querySelector(".background-command-state > span")?.textContent).toBe("Stopped · exit -1");
    expect(settled.doc.querySelector(".cmd-out pre")?.textContent).toContain("PROBE_TICK_3");
    expect(settled.doc.querySelector(".tool-failed, .cmd-out.failed")).toBeNull();
    await sidebar.onMessage(msg, "remote", "phone");
    expect(traces).toHaveLength(1);
  });

  it.each([{ code: 0, state: "completed" }, { code: 3, state: "failed" },
    { code: -1, state: "stopped" }, { code: 0, state: "stopped" }])(
    "settles a natural Codex exit $code after $state without starting a follow-up turn", ({ code, state }) => {
      const { client, update, h } = host("codex");
      const [start, final] = codexNatural;
      const [, backgrounded, spawn, stopped] = codexCommand;
      const id = start.toolCallId;
      update(start);
      update({ ...backgrounded, toolCallId: id });
      update({ ...spawn, name: start.title, toolCallId: id, asyncTaskId: id });
      update({ ...stopped, toolCallId: id, asyncTaskId: id, state });
      update({ ...final, status: code === 0 ? "completed" : "failed", rawOutput: { ...final.rawOutput, exit_code: code },
        _meta: { terminal_exit: { ...final._meta.terminal_exit, exit_code: code } } });
      expect(client.backgroundCommandSnapshot().commands).toMatchObject([{ status: code === 0 ? "finished" : "failed", exitCode: code }]);
      expect(h.doc.querySelector(".background-command-state > span")?.textContent).toBe(`${code === 0 ? "Finished" : "Failed"} · exit ${code}`);
      expect(h.doc.querySelector(".cmd-out pre")?.textContent).toContain("PROBE_TICK_12");
      expect(!!h.doc.querySelector(".cmd-out.failed")).toBe(code !== 0);
      expect(h.doc.querySelector(".workflow-pin-summary")).toBeNull();
      const followUp = vi.fn(); client.on("backgroundFollowUpStarted", followUp);
      update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "late" } });
      expect(followUp).not.toHaveBeenCalled();
    });

  it("ignores non-shell tasks, child sessions and replayed Codex spawns", () => {
    const { client, update } = host("codex");
    const spawn = codexCommand[2];
    update({ ...spawn, taskType: "workflow" });
    update({ ...spawn, asyncTaskId: "different" });
    update(spawn, "child");
    update({ ...spawn, _meta: { isReplay: true } });
    expect(client.backgroundCommandSnapshot().commands).toEqual([]);
  });

  it("Grok Stop kills only the unambiguous running terminal in its own session", async () => {
    const own = host("grok");
    const { client, sidebar, h } = own;
    const other = host("grok", "other");
    const kill = vi.fn(), otherKill = vi.fn();
    let serial = 0;
    const exited = new Set<string>();
    const terminal = (kill: ReturnType<typeof vi.fn>) => ({ create: () => ({ terminalId: `t-${++serial}` }),
      output: (id: string) => ({ output: "tick", truncated: false, exitStatus: kill.mock.calls.some(([target]) => target === id) ? { exitCode: 1 } : null }),
      isRunning: (id: string) => !exited.has(id) && !kill.mock.calls.some(([target]) => target === id),
      waitForExit: async () => ({ exitCode: 0 }), kill, release: vi.fn() });
    client.terminal = terminal(kill); other.client.terminal = terminal(otherKill);
    const launch = async (target: ReturnType<typeof host>, id: string, command: string, ambiguous = false) => {
      const start = { sessionUpdate: "tool_call", toolCallId: id, kind: "execute", status: "in_progress", rawInput: { command } };
      target.update(start, target.client.sessionId);
      if (ambiguous) target.update({ ...start, toolCallId: `${id}-duplicate` }, target.client.sessionId);
      await (target.client as any).handleServerRequest({ id: 8, method: "terminal/create", params: { sessionId: target.client.sessionId, command } });
      target.update({ sessionUpdate: "tool_call_update", toolCallId: id, status: "completed", rawOutput: { type: "BackgroundTaskStarted", task_id: `task-${id}`, status: "running", command } }, target.client.sessionId);
    };
    await launch(own, "one", "node one.cjs");
    await launch(own, "two", "node two.cjs");
    await launch(own, "ambiguous", "node same.cjs", true);
    await launch(other, "one", "node one.cjs");
    const snapshots = client.backgroundCommandSnapshot().commands;
    expect(snapshots.find(cmd => cmd.toolCallId === "ambiguous")?.stopToken).toBeUndefined();
    const first = snapshots.find(cmd => cmd.toolCallId === "one")!;
    expect(first.stopToken).toEqual(expect.any(String));
    expect(snapshots.find(cmd => cmd.toolCallId === "two")?.stopToken).toEqual(expect.any(String));
    const msg = stop("backgroundCommand", "one", first.stopToken);
    await other.sidebar.onMessage(msg, "remote", "phone");
    expect(otherKill).not.toHaveBeenCalled();
    await sidebar.onMessage(msg, "remote", "phone");
    await sidebar.onMessage(msg, "remote", "phone");
    expect(kill.mock.calls).toEqual([["t-1"]]);
    client.on("commandDone", info => dispatch(h.window, { type: "commandOutput", ...commandOutputFromLiveTerminal(info) }));
    await (client as any).handleServerRequest({ id: 9, method: "terminal/release", params: { terminalId: "t-1" } });
    (client as any).onLine(JSON.stringify({ jsonrpc: "2.0", method: "_x.ai/session_notification", params: {
      sessionId: "first", update: { sessionUpdate: "background_tasks", tasks: [
        { task_id: "task-one", status: "failed", exit_code: 1 },
        { task_id: "task-two", status: "running" },
        { task_id: "task-ambiguous", status: "running" },
      ] },
    } }));
    expect(client.backgroundCommandSnapshot().commands.find(cmd => cmd.toolCallId === "one")).toMatchObject({ status: "stopped", exitCode: 1, stopToken: undefined });
    expect(h.doc.querySelector(".tool-failed, .cmd-out.failed")).toBeNull();
    expect(client.backgroundCommandSnapshot().commands.find(cmd => cmd.toolCallId === "two")?.status).toBe("running");
    exited.add("t-2");
    await sidebar.onMessage(stop("backgroundCommand", "two", snapshots.find(cmd => cmd.toolCallId === "two")!.stopToken), "remote", "phone");
    expect(kill.mock.calls).toEqual([["t-1"]]);
  });
  it("accepts only scoped card stops and uses the workflow control tier", () => {
    const msg = stop("workflow", "card");
    expect(parseWebviewMsg(msg)).toEqual(msg);
    for (const change of [{ kind: "turn" }, { id: "" }, { id: " " }, { id: "a".repeat(513) }, { id: 9 }, { stopToken: "missing" }]) {
      expect(parseWebviewMsg({ ...msg, ...change })).toBeNull();
    }
    expect(remoteRequiresBoundSession(msg.type)).toBe(true);
    expect(allowFromRemote(msg.type, "read-only")).toBe(false);
    expect(allowFromRemote(msg.type, "propose")).toBe(true);
    expect(allowFromRemote(msg.type, "full")).toBe(true);
  });

  it.each(["workflow", "subagent"] as const)("renders the %s Stop only with a host token, with a stable node and no Stop after settlement or replay", kind => {
    const h = view();
    const post = (fields: object) => kind === "workflow"
      ? dispatch(h.window, { type: "runProgress", update: parseRunProgressUpdate({ ...workflow, ...fields }) })
      : dispatch(h.window, { type: h.doc.querySelector(".subagent-card") ? "toolCallUpdate" : "toolCall", call: { ...agent, ...fields } });
    post({});
    expect(controls(h)).toHaveLength(0);
    post({ stopToken: token, revision: 1 });
    expect(controls(h).map(el => el.textContent)).toEqual(["Stop"]);
    const [button] = controls(h);
    h.doc.querySelector<HTMLButtonElement>(".workflow-pin-summary")!.click();
    if (kind === "workflow") {
      h.doc.querySelector<HTMLButtonElement>(".workflow-pin-toggle")!.click();
    }
    button.focus();
    post({ stopToken: token, revision: 2 });
    expect(controls(h)[0]).toBe(button);
    expect(h.doc.activeElement).toBe(button);
    expect(clickStop(h)).toEqual(stop(kind, kind === "workflow" ? "workflow" : "agent"));
    post({ status: "cancelled", revision: 3 });
    expect(controls(h)).toHaveLength(0);
    expect(h.doc.querySelector(".delegation-status")?.textContent).toBe("stopped");
    dispatch(h.window, { type: "clearMessages" });
    dispatch(h.window, { type: "historyReplay", active: true });
    post({ status: "cancelled", revision: 3 });
    dispatch(h.window, { type: "historyReplay", active: false });
    expect(controls(h)).toHaveLength(0);
  });

  it.each(["running", "paused"])("preserves the existing named workflow controls for %s", status => {
    const h = view();
    dispatch(h.window, { type: "runProgress", update: parseRunProgressUpdate({ ...workflow, controlsAvailable: undefined, status }) });
    expect(controls(h).map(el => el.textContent)).toEqual(["Stop", status === "paused" ? "Resume" : "Pause"]);
    controls(h)[0].click();
    expect(h.posted.at(-1)).toEqual({ type: "workflowControl", action: "stop", displayName: "check-output" });
  });

  it("routes the stop of a correlated workflow once and leaves the parent prompt and queued text alone", async () => {
    const target = host("claude");
    const { client, session, sidebar, traces, update, reply, h, notices, complete } = target;
    const turn = beginTurn(session);
    session.queuedSends = [{ text: "Send me next", chips: [] }];
    const prompt = client.prompt("Continue after the workflow");
    const call = { sessionUpdate: "tool_call_update", toolCallId: "workflow-tool", status: "completed",
      _meta: { claudeCode: { toolName: "Workflow", toolResponse: {
        status: "async_launched", taskType: "local_workflow", taskId: "native-task", runId: "workflow",
      } } } };
    const spawned = { sessionUpdate: "async_task_spawned", asyncTaskId: "native-task", taskType: "workflow", toolCallId: "workflow-tool", canStop: true };
    update(call);
    expect(controls(h)).toHaveLength(0);
    update(spawned, "foreign");
    update({ sessionUpdate: "async_task_state_update", asyncTaskId: "native-task", state: "stopped" }, "foreign");
    expect(controls(h)).toHaveLength(0);
    update(spawned);
    const msg = clickStop(h);
    const pending = sidebar.onMessage(msg, "remote", "phone");
    await sidebar.onMessage(msg, "remote", "phone");
    await sidebar.onMessage({ ...msg, id: "native-task" }, "local");
    expect(traces.map(({ method, params }) => ({ method, params }))).toEqual([
      { method: "session/prompt", params: { sessionId: "first", prompt: [{ type: "text", text: "Continue after the workflow" }] } },
      { method: "_session/async_task/stop", params: { sessionId: "first", asyncTaskId: "native-task" } },
    ]);
    update({ sessionUpdate: "async_task_state_update", asyncTaskId: "native-task", state: "stopped" });
    reply(traces[1].id, { stopped: true });
    await pending;
    update({ ...spawned, sessionUpdate: "async_task_progress" });
    await sidebar.onMessage(msg, "local");
    expect(traces).toHaveLength(2);
    expect(h.doc.querySelector(".workflow-card .delegation-status")?.textContent).toBe("stopped");
    expect(controls(h)).toHaveLength(0);
    expect(notices).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
    expect(session.turnToken).toBe(turn);
    expect(session.queuedSends).toEqual([{ text: "Send me next", chips: [] }]);
    reply(traces[0].id, { stopReason: "end_turn" });
    await prompt;
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("requires a native stop handle for a background subagent and keeps nested activity scoped to the root", async () => {
    const { sidebar, update, traces, reply, h } = host("claude");
    update({ sessionUpdate: "async_task_spawned", toolCallId: "agent-tool", asyncTaskId: "agent-task", taskType: "subagent", canStop: true }, "foreign");
    for (const frame of background.launch) update(frame);
    expect(controls(h)).toHaveLength(0);
    update({ sessionUpdate: "tool_call", toolCallId: "nested", kind: "think", status: "in_progress",
      _meta: { claudeCode: { toolName: "Agent", parentToolUseId: "agent-tool" } } });
    update({ sessionUpdate: "async_task_spawned", toolCallId: "nested", asyncTaskId: "nested-task", taskType: "subagent", canStop: true });
    expect(controls(h)).toHaveLength(0);
    update({ sessionUpdate: "async_task_spawned", toolCallId: "agent-tool", asyncTaskId: "agent-task", taskType: "subagent", canStop: true });
    const msg = clickStop(h);
    const pending = sidebar.onMessage(msg, "local");
    expect(traces).toHaveLength(1);
    expect(traces[0]).toMatchObject({ method: "_session/async_task/stop", params: { sessionId: "first", asyncTaskId: "agent-task" } });
    reply(traces[0].id, { stopped: false });
    await pending;
    await sidebar.onMessage(msg, "local");
    expect(traces).toHaveLength(1);
    update({ sessionUpdate: "async_task_state_update", toolCallId: "agent-tool", asyncTaskId: "agent-task", state: "completed" });
    expect(h.doc.querySelector(".subagent-status")?.textContent).toBe("done");
    expect(controls(h)).toHaveLength(0);
  });

  it.each(["workflow", "subagent"] as const)("routes a %s only to the bound Muse session and rejects a stale card with the same id", async kind => {
    const first = host("muse");
    const next = host("muse", "second");
    const frame = kind === "workflow" ? { sessionUpdate: "session_info_update",
      _meta: { "muse/workflow": { ...workflow, stopAvailable: true } } }
      : { ...agent, kind: "think", _meta: { "muse/subagent": true, "muse/canStop": true } };
    first.update(frame);
    next.update(frame);
    const prior = clickStop(first.h), current = clickStop(next.h);
    expect(prior.id).toBe(current.id);
    expect(prior.stopToken).not.toBe(current.stopToken);
    next.sidebar.focused = first.session;
    await next.sidebar.onMessage(prior, "remote", "phone");
    expect(next.traces).toHaveLength(0);
    expect(first.traces).toHaveLength(0);
    const pending = next.sidebar.onMessage(current, "remote", "phone");
    expect(next.traces[0]).toMatchObject({ method: "_muse/stop_delegated_work",
      params: { sessionId: "second", kind, id: current.id } });
    next.reply(next.traces[0].id, { stopped: true });
    await pending;
  });

  it.each(["failed", "stopped", "cancelled"])("removes a Claude shell command from the strip when %s", async state => {
    const { sidebar, update, reply, traces, h } = host("claude");
    for (const frame of commands.claude.launch) update(frame);
    const row = h.doc.querySelector(".tool-item.background-command-row")!;
    expect(row.querySelector(".background-command-meta")?.textContent).toBe("Running in background · live below");
    expect(row.querySelector(".delegated-stop")).toBeNull();
    h.doc.querySelector<HTMLButtonElement>(".workflow-pin-summary")!.click();
    expect(h.doc.querySelector(".subagent-card")).toBeNull();
    const msg = clickStop(h);
    expect(msg).toMatchObject({ kind: "backgroundCommand", id: "bash-call" });
    expect(allowFromRemote(msg.type, "read-only")).toBe(false);
    expect(allowFromRemote(msg.type, "propose")).toBe(true);
    expect(allowFromRemote(msg.type, "full")).toBe(true);
    expect(remoteRequiresBoundSession(msg.type)).toBe(true);
    await sidebar.onMessage({ ...msg, stopToken: token }, "remote", "phone");
    await sidebar.onMessage(msg, "remote", "unbound");
    expect(traces).toHaveLength(0);
    const pending = sidebar.onMessage(msg, "remote", "phone");
    expect(traces[0]).toMatchObject({
      method: "_session/async_task/stop", params: { sessionId: "first", asyncTaskId: "shell-task" },
    });
    reply(traces[0].id, { stopped: true });
    await pending;
    expect(h.doc.querySelector(".workflow-pin-summary .delegation-kind")?.textContent).toBe("1 running");
    expect(h.doc.querySelector<HTMLButtonElement>(".workflow-pin .delegated-stop")?.disabled).toBe(true);
    update({ ...commands.claude.end[0], state });
    update({ ...commands.claude.end[1], state });
    expect(row.querySelector(".background-command-state > span")?.textContent).toBe(state === "failed" ? "Failed" : "Stopped");
    expect(row.querySelector(".background-command-elapsed")?.textContent).toMatch(/^ · /);
    expect(h.doc.querySelector(".workflow-pin")).toBeNull();
    expect(controls(h).filter(button => !button.hidden)).toHaveLength(0);
    await sidebar.onMessage(msg, "remote", "phone");
    expect(traces).toHaveLength(1);
  });
});
