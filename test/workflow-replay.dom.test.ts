import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AcpClient } from "../src/acp";
import { GrokSidebar } from "../src/sidebar";
import { Session } from "../src/session";
import { RemoteClientState } from "../src/remote-client-state";
import type { HostMsg } from "../src/protocol";
import { bootWebview, dispatch, type Harness } from "./webview-harness";
import background from "./fixtures/background-commands.json";
import { Projection } from "../adapters/muse/projection.mts";

const windows: Harness["window"][] = [];
const dirs: string[] = [];
afterEach(() => {
  for (const window of windows.splice(0)) window.happyDOM.abort();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function view(turns: number): Harness {
  const h = bootWebview({ beforeScripts: window => { (window as any).__grokHistoryWindow = turns; } });
  windows.push(h.window);
  return h;
}

// Synthetic conversation and run; the replay revisions follow the probe in
// research/workflow-completion-review.md, not the owner's unavailable session.
const RUN = "wf_replay_middle";
const active = { sessionUpdate: "workflow_updated", run_id: RUN, name: "middle-research",
  status: "active", current_phase: "Research", revision: 1 };
const complete = { ...active, status: "complete", current_phase: "Report", revision: 28,
  result_summary: "Research finished", elapsed_ms: 279000 };
const wire = (client: AcpClient, method: string, update: unknown) => (client as any).onLine(JSON.stringify({
  jsonrpc: "2.0", method, params: { sessionId: client.sessionId, update },
}));
const user = (client: AcpClient, text: string) => wire(client, "session/update", {
  sessionUpdate: "user_message_chunk", content: { type: "text", text },
});
const answer = (client: AcpClient, text: string) => wire(client, "session/update", {
  sessionUpdate: "agent_message_chunk", content: { type: "text", text },
});
const order = (h: Harness) => [...h.doc.querySelectorAll(".msg.user .body, .workflow-card")]
  .map(el => el.getAttribute("data-run-id") ?? el.textContent);

// Keep the real ACP dispatcher, sidebar listeners, emit/buffer, replay boundary
// and renderer. Only process startup and unrelated host services are stubbed.
async function coldReplay(h: Harness, history: (client: AcpClient) => void, provider: "grok" | "claude" | "muse" = "grok") {
  const cwd = mkdtempSync(join(tmpdir(), "workflow-replay-"));
  dirs.push(cwd);
  vi.stubEnv("GROK_HOME", cwd);
  vi.spyOn(AcpClient.prototype, "start").mockResolvedValue();
  vi.spyOn(AcpClient.prototype, "newSession").mockImplementation(async function () {
    this.sessionId = "new-session";
    this.emit("session", { sessionId: this.sessionId });
    return { sessionId: this.sessionId };
  });
  vi.spyOn(AcpClient.prototype, "loadSession").mockImplementation(async function (sessionId) {
    this.sessionId = sessionId;
    this.emit("session", { sessionId });
    history(this);
    this.emit("sessionLoaded", { sessionId });
    return { sessionId };
  });
  vi.spyOn(AcpClient.prototype, "setMode").mockResolvedValue();
  const sidebar = Object.create(GrokSidebar.prototype) as any;
  const session = new Session();
  session.provider = provider;
  session.cwd = cwd;
  Object.assign(sidebar, {
    focused: session, pool: new Set<Session>(), remoteClients: new RemoteClientState<Session>(cwd),
    providerNeedsLogin: {}, providerCliVersions: {}, sessionCache: new Map(),
    // Starting the adapter runs the vendor binary, so the saved consent has to
    // agree with connectedProviders below (#171).
    providerConnectionState: { [provider]: true },
    turnOrderTimers: new Set(), pendingConfirms: new Map(),
    fullImagePaths: new Map(), pendingAttach: new Set(),
    state: { get: (_key: string, fallback: unknown) => fallback, update: vi.fn(async () => {}) },
    host: { canSwitchWorkspaceFolder: false, append: vi.fn(), appendLine: vi.fn(),
      getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback, inspect: () => undefined }),
      fs: { readFile: vi.fn(async () => Buffer.from("")), writeFile: vi.fn(), createDirectory: vi.fn() } },
    context: { globalStorageUri: { fsPath: cwd }, subscriptions: [] },
    terminalManager: { disposeAll: vi.fn(), releaseOwnedBy: vi.fn(), ownedBy: () => ({ create: vi.fn() }) },
    connectedProviders: () => [provider], workspaceRoot: () => cwd, sessionCwd: () => cwd,
    locateProvider: () => "unused-fake-cli", providerDefaultForProject: () => "",
    configForcesAutoApprove: () => false, confirmRepoForcedAutoApprove: async () => true,
    modelsForSession: () => [], buildEnv: () => ({}),
    planModeCompatibility: async () => ({ planModeAvailable: true, planModeVersionVerified: true }),
    localizeHistoryMessage: (message: HostMsg) => message,
    view: { webview: { postMessage: (message: HostMsg) => dispatch(h.window, structuredClone(message)) } },
  });
  for (const method of ["stopVoiceInput", "queueInFlightPlanCommentsOnExit", "warnOAuthShadowOnce",
    "cacheProviderModels", "updateSessionMeta", "postSessionName", "postProviderState", "postSessionsList",
    "postRepoCatalog", "touch", "reapPool", "maybeFlushQueuedSends", "emitContextUsage", "restoreUsage",
    "restorePersistedDraft", "sendRemoteSession", "sendRemoteClient", "sendRemoteHistorySnapshot",
    "mirrorToProjectsRail", "maybeUpdateCliOnUpgrade", "maybePinBrokenCli", "applyPlanModeCompatibility",
    "bindSubscriptionUsage", "refreshSubscriptionUsage"]) sidebar[method] = vi.fn();
  for (const method of ["noteSessionActivity", "markRead", "showDeskTurnAlert"]) sidebar[method] = vi.fn();
  const client: AcpClient = await sidebar.startSession("01a0c8e9-649c-7130-9515-915e62291d30", session);
  expect(client, JSON.stringify(sidebar.host.appendLine.mock.calls)).toBeDefined();
  expect(session.replaying).toBe(false);
  expect(sidebar.host.appendLine.mock.calls.flat().join("\n")).not.toContain("handler error");
  return { sidebar, session, client };
}

it("filters a protected MCP file call before producing its separate output", async () => {
  const { sidebar, session, client } = await coldReplay(view(80), () => {}, "claude");
  const value = ["synthetic", "mcp", "value"].join("-");
  const calls = [
    { title: "mcp__test__read_file", rawInput: { path: "config/.env.local" } },
    { title: "MCP: read_file", rawInput: { server: "test", tool: "read_file", arguments: { path: "config/.env.local" } } },
    { title: "Use tool", rawInput: { tool_name: "test/read_file", tool_input: { path: "config/.env.local" } } },
    { title: "mcp__test__read_file", rawInput: { path: "config/.env.example" } },
  ];
  for (const [index, call] of calls.entries()) {
    const toolCallId = "file-" + index;
    client.emit("toolCall", { ...call, toolCallId, kind: "other", status: "pending" });
    const update = index === 0 ? { title: call.title } : call;
    client.emit("toolCallUpdate", { ...update, toolCallId, status: "completed", rawOutput: value });
  }
  const frames = sidebar.sendRemoteSession.mock.calls.map(([, message]: [Session, HostMsg]) => message) as HostMsg[];
  for (const messages of [frames, session.buffer]) {
    const rows = messages.filter(message => message.type === "toolCallUpdate");
    expect(messages.filter(message => message.type === "commandOutput").map(message => message.toolCallId)).toEqual(["file-3"]);
    expect(rows.filter(message => message.call.protectedFile)).toHaveLength(3);
    expect(rows.slice(0, 3).every(message => !JSON.stringify(message).includes(value))).toBe(true);
  }
});

describe("background command replies", () => {
  it("tracks the Muse ticker after its prompt and shows one fresh working row and its reply timestamp", async () => {
    const desk = view(80);
    const phone = bootWebview({ remote: true });
    windows.push(phone.window);
    for (const h of [desk, phone]) dispatch(h.window, { type: "providerState", providers: [{ id: "muse", connected: true }] });
    const { sidebar, session, client } = await coldReplay(desk, () => {}, "muse");
    delete sidebar.sendRemoteSession;
    sidebar.authorizedSessionCwds = () => [session.cwd];
    delete sidebar.sendRemoteClient;
    const sent = vi.fn((ids: string[], message: HostMsg) => {
      if (ids.includes("phone")) dispatch(phone.window, structuredClone(message));
    });
    sidebar.uplink = { broadcastTo: sent };
    const other = new Session();
    other.cwd = session.cwd; // same authorized project, different conversation
    sidebar.remoteClients.ready("other-phone");
    sidebar.remoteClients.setActive("other-phone", other);
    sidebar.displayMode = () => "agent";
    sidebar.refreshWorkflowCompletions = vi.fn();
    sidebar.startTurnDiffBaseline = vi.fn();
    const emit = (message: HostMsg) => sidebar.emit(session, message);
    const update = (frame: unknown) => wire(client, "session/update", frame);
    const projection = new Projection(update, () => {});
    const item = { kind: "toolCall", itemId: "task", callId: "call", turnId: "user", tool: "powershell",
      args: JSON.stringify({ command: "node ticker.cjs 12 5000", description: "Start ticker background", yield_time_ms: 1000 }) };
    emit({ type: "userMessage", text: "Start the ticker", chips: [] });
    emit({ type: "agentStart" });
    projection.accept("item/started", { item: { ...item, revision: 1, status: "inProgress" } });
    projection.accept("item/updated", { item: { ...item, revision: 2, status: "inProgress", backgroundStatus: { state: "backgrounded" } } });
    emit({ type: "messageChunk", text: "Ticker started." });
    emit({ type: "agentEnd" });
    const pin = () => desk.doc.querySelector(".workflow-pin-summary");
    expect(pin()?.textContent).toBe("1 runningStart ticker background");
    expect(desk.doc.querySelector(".background-command-state")?.textContent).toContain("Running in background");
    vi.useFakeTimers();
    projection.accept("item/updated", { item: { ...item, revision: 3, status: "inProgress", backgroundStatus: { state: "backgrounded" }, visibleOutput: "tick 1\n" } });
    vi.advanceTimersByTime(450);
    sidebar.remoteClients.ready("phone");
    sidebar.focusRemoteSession("phone", session, false);
    expect(phone.doc.querySelector(".workflow-pin-summary")?.textContent).toBe(pin()?.textContent);
    for (const h of [desk, phone]) {
      dispatch(h.window, { type: "setAllToolDetails", open: true });
      expect(h.doc.querySelector(".cmd-out-live pre")?.textContent).toBe("tick 1\n");
    }
    projection.accept("item/updated", { item: { ...item, revision: 4, status: "inProgress", backgroundStatus: { state: "backgrounded" }, visibleOutput: "tick 1\ntick 2\n" } });
    vi.advanceTimersByTime(450);
    expect(phone.doc.querySelector(".cmd-out-live pre")?.textContent).toBe("tick 1\ntick 2\n");
    const liveFrames = sent.mock.calls.filter(([, frame]) => frame.type === "liveCommandOutput");
    expect(liveFrames).toHaveLength(2);
    expect(liveFrames.every(([ids]) => ids.length === 1 && ids[0] === "phone")).toBe(true);
    expect(session.buffer.some(frame => frame.type === "liveCommandOutput" || JSON.stringify(frame).includes("tick 1"))).toBe(false);
    projection.accept("item/completed", { item: { ...item, revision: 5, status: "completed", backgroundStatus: { state: "backgrounded" }, visibleOutput: "PROBE_TICK_12\n" } });
    vi.useRealTimers();
    expect(phone.doc.querySelector(".cmd-out pre")?.textContent).toBe("PROBE_TICK_12\n");
    expect(pin()).toBeNull();
    const boundary = (turnId: string, phase: string, terminal?: string) => update({ sessionUpdate: "session_info_update", _meta: { "muse/followUp": { turnId, phase, terminal } } });
    boundary("wake", "started");
    const token = session.turnToken;
    expect(token).toBeDefined();
    boundary("wake", "started");
    expect(session.turnToken).toBe(token);
    answer(client, "Ticker finished — all 12 ticks printed.");
    for (const h of [desk, phone]) expect(h.doc.querySelectorAll(".turn-working, .grokking")).toHaveLength(1);
    boundary("other", "ended", "completed");
    expect(session.turnToken).toBe(token);
    boundary("wake", "ended", "completed");
    expect(session.turnToken).toBeUndefined();
    boundary("wake", "started");
    expect(session.turnToken).toBeUndefined();
    for (const h of [desk, phone]) {
      expect(h.doc.querySelectorAll(".turn-working, .grokking")).toHaveLength(0);
      const reply = [...h.doc.querySelectorAll(".msg.agent")].find(el => el.textContent?.includes("Ticker finished"));
      expect(reply?.querySelector(".msg-timestamp")?.textContent).toBeTruthy();
    }
  });

  it.each(["claude", "grok"] as const)("streams the %s follow-up to desk and a phone opened during the command", async provider => {
    const desk = view(80);
    const phone = bootWebview({ remote: true });
    windows.push(phone.window);
    const { sidebar, session, client } = await coldReplay(desk, () => {}, provider);
    const sends: HostMsg[] = [];
    delete sidebar.sendRemoteSession;
    sidebar.authorizedSessionCwds = () => [session.cwd];
    sidebar.sendRemoteClient.mockImplementation((_id: string, message: HostMsg) => {
      sends.push(message);
      dispatch(phone.window, structuredClone(message));
    });
    sidebar.displayMode = () => "agent";
    sidebar.refreshWorkflowCompletions = vi.fn();
    // Git capture has its own tests; here only whether the reply takes a baseline.
    sidebar.startTurnDiffBaseline = vi.fn();
    const emit = (message: HostMsg) => sidebar.emit(session, message);
    const update = (frame: object) => wire(client, "session/update", frame);
    const notify = (frame: object) => wire(client, "_x.ai/session_notification", frame);
    const frames = background[provider];
    const summary = (h: Harness) => h.doc.querySelector<HTMLButtonElement>(".workflow-pin-summary")!;
    const row = (h: Harness) => h.doc.querySelector(".background-command-row")!;
    const turnStop = (h: Harness) => h.doc.getElementById("send-btn")!.title;
    emit({ type: "userMessage", text: "Start the smoke checks.", chips: [] });
    emit({ type: "agentStart" });
    for (const frame of frames.launch) update(frame);
    if (provider === "grok") notify(background.grok.snapshot);
    emit({ type: "messageChunk", text: "The checks are running." });
    emit({ type: "agentEnd" });
    expect(summary(desk).textContent).toBe("1 runningRun the smoke checks");
    expect(turnStop(desk)).not.toContain("Stop");

    sidebar.remoteClients.ready("phone");
    sidebar.focusRemoteSession("phone", session, false);
    expect(sends.find(msg => msg.type === "backgroundCommands")).toMatchObject({
      commands: [{ status: "running", elapsedMs: expect.any(Number) }],
    });
    expect(summary(phone).textContent).toBe("1 runningRun the smoke checks");
    expect(summary(phone).closest(".composer")).toBeTruthy();
    const reloaded = view(80);
    replayBuffer(reloaded, session);
    expect(summary(reloaded)).toBeNull();
    for (const message of sidebar.uiSnapshot(session)) dispatch(reloaded.window, structuredClone(message));
    expect(summary(reloaded).textContent).toBe("1 runningRun the smoke checks");
    for (const h of [desk, phone, reloaded]) {
      expect(row(h).querySelector(".tool-label, .tool-item-label")?.textContent).toBe("Run the smoke checks");
      expect(row(h).querySelector(".delegated-stop")).toBeNull();
      summary(h).click();
      expect((h.doc.querySelector(".workflow-pin .delegated-stop") !== null)).toBe(provider === "claude");
      h.doc.querySelector<HTMLButtonElement>(".workflow-pin-jump")!.click();
      expect(h.doc.activeElement).toBe(row(h));
    }

    sends.length = 0;
    if (provider === "claude") background.claude.end.forEach(update);
    else {
      notify(background.grok.end);
      notify(background.grok.end);
    }
    expect(sends.filter(msg => msg.type === "backgroundCommands")).toHaveLength(1);
    expect(session.turnToken).toBeUndefined();
    for (const h of [desk, phone]) {
      expect(summary(h)).toBeNull();
      expect(row(h).querySelector(".background-command-state > span")?.textContent)
        .toBe(provider === "claude" ? "Finished" : "Finished · exit 0");
    }

    if (provider === "claude") {
      update(background.claude.reply[0]); // usage before the first visible output
      expect(session.turnToken).toBeUndefined();
      update(background.claude.reply[1]);
    } else update(background.grok.reply[0]);
    expect(session.turnToken).toBeDefined();
    expect(session.status).toBe("working");
    // The reply's edits get the same Changes summary as a prompted turn's.
    expect(sidebar.startTurnDiffBaseline).toHaveBeenCalledTimes(1);
    expect(sidebar.startTurnDiffBaseline).toHaveBeenCalledWith(session, session.turnToken);
    for (const h of [desk, phone]) expect(turnStop(h)).toContain("Stop");
    frames.reply.slice(provider === "claude" ? 2 : 1).forEach(update);
    if (provider === "grok") notify(background.grok.turnEnd);
    expect(session.turnToken).toBeUndefined();
    expect(session.status).toBe("done");
    expect(sends.filter(msg => msg.type === "agentStart" || msg.type === "agentEnd").map(msg => msg.type))
      .toEqual(["agentStart", "agentEnd"]);
    for (const h of [desk, phone]) {
      const reply = [...h.doc.querySelectorAll(".msg.agent")].find(el => el.textContent?.includes("The smoke checks passed."));
      expect(reply).toBeDefined();
      expect(row(h).compareDocumentPosition(reply!) & 4).toBe(4);
      expect(h.doc.querySelectorAll(".msg.user")).toHaveLength(1);
      expect(turnStop(h)).not.toContain("Stop");
      expect(h.doc.querySelectorAll(".background-command-row")).toHaveLength(1);
    }
    expect(session.buffer.some(msg => msg.type === "backgroundCommands")).toBe(false);
    expect(sidebar.host.appendLine.mock.calls.flat().join("\n")).not.toContain("handler error");
  });
});

function replayBuffer(h: Harness, session: Session) {
  dispatch(h.window, { type: "historyReplay", active: true });
  for (const message of session.buffer) dispatch(h.window, structuredClone(message));
  dispatch(h.window, { type: "historyReplay", active: false });
}

it("keeps Grok's reopened prompt count aligned with the desk through split hidden and visible turns", async () => {
  const desk = view(80);
  const { session } = await coldReplay(desk, client => {
    user(client, "[grok-build-vscode "); user(client, "primer v4]"); answer(client, "primer reply");
    user(client, "First "); user(client, "prompt"); answer(client, "first reply");
    user(client, "The user sent a message "); user(client, "while you were working:\nsteer"); answer(client, "steer reply");
    user(client, "<system-"); user(client, "reminder>maintenance"); answer(client, "hidden reply");
    user(client, "[Plan rejected]"); user(client, "Second prompt"); answer(client, "second reply");
    user(client, "Third prompt"); answer(client, "third reply");
  });
  const prompts = [...desk.doc.querySelectorAll(".msg.user:not([data-steer='1']) .body")].map(el => el.textContent);
  expect(prompts).toEqual(["First prompt", "Second prompt", "Third prompt"]);
  expect(session.userMessageCount).toBe(prompts.length);
  expect(session.interjectionCount).toBe(1);
});

describe("workflow replay routing", () => {
  it("focuses a phone on a live run cut from its transcript, then routes completion only to that conversation", async () => {
    const desk = view(80);
    const phone = bootWebview({ remote: true });
    windows.push(phone.window);
    const { sidebar, session, client } = await coldReplay(desk, () => {});
    delete sidebar.sendRemoteSession;
    delete sidebar.sendRemoteClient;
    sidebar.authorizedSessionCwds = () => [session.cwd];
    sidebar.displayMode = () => "agent";
    const sent = vi.fn((ids: string[], message: HostMsg) => {
      if (ids.includes("phone")) dispatch(phone.window, structuredClone(message));
    });
    sidebar.uplink = { broadcastTo: sent };
    const other = new Session();
    other.cwd = session.cwd;
    sidebar.remoteClients.ready("other-phone");
    sidebar.remoteClients.setActive("other-phone", other);
    const emit = (message: HostMsg) => sidebar.emit(session, message);
    emit({ type: "userMessage", text: "Start research" });
    wire(client, "_x.ai/session_notification", active);
    emit({ type: "agentEnd" });
    for (let i = 0; i < 11; i++) {
      emit({ type: "userMessage", text: `Follow-up ${i}` });
      emit({ type: "messageChunk", text: "OK" });
      emit({ type: "agentEnd" });
    }
    sidebar.remoteClients.ready("phone");
    sidebar.focusRemoteSession("phone", session, false);
    const card = phone.doc.querySelector(".workflow-card");
    expect(card?.getAttribute("data-run-id")).toBe(RUN);
    expect(phone.doc.querySelectorAll(".msg.user")).toHaveLength(10);
    expect(phone.doc.querySelector(".workflow-pin-summary .delegation-kind")?.textContent).toBe("1 running");
    expect(desk.doc.querySelectorAll(".msg.user")).toHaveLength(12);
    expect(sent.mock.calls.filter(([, frame]) => frame.type === "historyBatch").map(([ids]) => ids)).toEqual([["phone"]]);
    sent.mockClear();
    wire(client, "_x.ai/session_notification", complete);
    expect(phone.doc.querySelector(".workflow-card")).toBe(card);
    expect(phone.doc.querySelector(".workflow-pin")).toBeNull();
    expect(card?.querySelector(".workflow-report-state")?.textContent).toBe("done");
    expect(sent.mock.calls.filter(([, frame]) => frame.type === "runProgress").map(([ids]) => ids)).toEqual([["phone"]]);
  });

  it.each([false, true])("anchors an early replay frame after its launch receipt (separate update=%s)", async separateUpdate => {
    const h = view(80);
    const { session } = await coldReplay(h, client => {
      user(client, "Start research"); answer(client, "Starting research");
      wire(client, "_x.ai/session/update", active);
      const call = { toolCallId: "launch", title: "Creating workflow 'middle-research'", kind: "other",
        status: "completed", rawOutput: { type: "Workflow", run_id: RUN, name: "middle-research" } };
      wire(client, "session/update", { sessionUpdate: "tool_call", ...call,
        ...(separateUpdate ? { status: "in_progress", rawOutput: undefined } : {}) });
      if (separateUpdate) wire(client, "session/update", { sessionUpdate: "tool_call_update", ...call });
      wire(client, "_x.ai/session/update", complete);
      user(client, "Later conversation");
    });
    const restored = view(80);
    replayBuffer(restored, session);
    for (const rendered of [h, restored]) {
      const launch = [...rendered.doc.querySelectorAll(".tool-flat, .tool-group")]
        .find(el => el.textContent?.includes("Creating workflow"))!;
      const card = rendered.doc.querySelector(".workflow-card")!;
      expect(launch).toBeDefined();
      expect(launch.nextElementSibling).toBe(card);
      expect(order(rendered)).toEqual(["Start research", RUN, "Later conversation"]);
      expect((card.querySelector("details") as HTMLDetailsElement).open).toBe(false);
    }
  });

  it.each([80, 10])("cold replay places a workflow in the middle, including after reload (%i-turn window)", async turns => {
    const h = view(turns);
    const { session, client } = await coldReplay(h, client => {
      user(client, "Earlier conversation"); answer(client, "Earlier answer");
      user(client, "Start research"); answer(client, "Starting research");
      for (const revision of [1, 2, 7, 16, 23]) {
        wire(client, "_x.ai/session/update", { ...active, revision });
      }
      wire(client, "_x.ai/session/update", complete);
      user(client, "Later conversation"); answer(client, "Last assistant answer");
    });
    const expected = ["Earlier conversation", "Start research", RUN, "Later conversation"];
    expect(order(h)).toEqual(expected);
    expect(session.buffer.filter(m => m.type === "runProgress")).toHaveLength(6);
    expect(session.buffer.filter(m => m.type === "subagentUpdate")).toHaveLength(0);
    const card = h.doc.querySelector(".workflow-card");
    wire(client, "_x.ai/session_notification", complete);
    expect(h.doc.querySelector(".workflow-card")).toBe(card);
    expect(order(h)).toEqual(expected);
    const restored = view(turns);
    replayBuffer(restored, session);
    expect(order(restored)).toEqual(expected);
    for (const rendered of [h, restored]) {
      expect(rendered.doc.querySelectorAll(".workflow-card")).toHaveLength(1);
      expect(rendered.doc.querySelector(".workflow-pin, .workflow-marker, .run-progress-btn")).toBeNull();
      expect((rendered.doc.querySelector(".workflow-report") as HTMLDetailsElement).open).toBe(false);
    }
  });

  it("replay then live updates the same card once per frame without moving or reviving it", async () => {
    const h = view(80);
    const { session, client, sidebar } = await coldReplay(h, client => {
      user(client, "Start research"); answer(client, "Starting research");
      wire(client, "_x.ai/session/update", active);
      user(client, "Later conversation"); answer(client, "Last assistant answer");
    });
    const expected = ["Start research", RUN, "Later conversation"];
    expect(order(h)).toEqual(expected);
    const card = h.doc.querySelector(".workflow-card") as HTMLElement & { _workflow: { update: { revision: number; done: boolean } } };
    const emit = vi.spyOn(sidebar, "emit");
    for (const update of [active, { ...active, revision: 7 }, complete, { ...active, revision: 2 }]) {
      for (const method of ["_x.ai/session/update", "_x.ai/session_notification"]) {
        emit.mockClear();
        wire(client, method, update);
        expect(emit.mock.calls.map(args => (args[1] as HostMsg).type)).toEqual(["runProgress"]);
        expect(order(h)).toEqual(expected);
        expect(h.doc.querySelector(".workflow-card")).toBe(card);
        expect(h.doc.querySelectorAll(".workflow-card")).toHaveLength(1);
        expect(card._workflow.update.revision).toBe(update.revision === 2 ? 28 : update.revision);
      }
    }
    expect(card._workflow.update.done).toBe(true);
    const restored = view(80);
    replayBuffer(restored, session);
    expect(order(restored)).toEqual(expected);
    expect(restored.doc.querySelector(".workflow-pin, .run-progress-btn")).toBeNull();
    expect((restored.doc.querySelector(".workflow-report") as HTMLDetailsElement).open).toBe(false);
    expect(sidebar.host.appendLine.mock.calls.flat().join("\n")).not.toContain("handler error");
  });
});
