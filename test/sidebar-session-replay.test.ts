import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type { HostMsg, ToolCallPayload } from "../src/protocol";
import { REMOTE_HISTORY_USER_LIMIT } from "../src/remote-policy";
import { historyEventCount, truncateReplayBuffer } from "../src/rewind";
import { IdleHistory } from "../src/idle-history";
import { FIRST_PROMPT_EDIT } from "../src/fork-points";
import * as continuation from "../src/provider-continuation";
import { parseRemoteWebviewMsg } from "../src/remote-frames";
import { parseWebviewMsg } from "../src/desktop/webview-msg-validate";
import { Session } from "../src/session";
import type { SessionMetaOverride } from "../src/sessions";
import { GrokSidebar } from "../src/sidebar";
import { replayHost } from "./sidebar-replay-harness";
import { bootWebview, click, dispatch } from "./webview-harness";

const steering = {
  type: "steeringState", provider: "codex", sessionId: "chat",
  supported: true, ownsQueue: false, acceptsContent: true,
} as const;
const busy = { type: "setBusy", value: true, locked: false } as const;

function setup() {
  const session = new Session();
  session.activeSessionId = "chat";
  session.provider = "codex";
  session.status = "working";
  session.client = {
    sessionId: "chat", currentModelId: "model",
    supportsInterject: () => true, honorsInterjectContent: () => true,
  } as any;
  session.queuedSends = [{ text: "later", chips: [] }];
  session.buffer = Array.from({ length: REMOTE_HISTORY_USER_LIMIT + 1 }, (_, i) =>
    ({ type: "userMessage", text: String(i) }));
  return replayHost(session);
}

describe("card ownership", () => {
  it.each(["local", "remote"] as const)("ignores %s answers after the view moves to another process with the same request id", async origin => {
    const { sidebar, session } = setup();
    const answer = vi.fn();
    sidebar.answerPermission = sidebar.handleExitPlan = answer;
    sidebar.syncHumanWait = vi.fn();
    Object.assign(session.client!, { respondQuestion: answer, respondQuestionCancelled: answer });
    const send = (message: object) => sidebar.onMessage(
      origin === "remote" ? parseRemoteWebviewMsg(message) : parseWebviewMsg(message), origin, origin === "remote" ? "viewer" : undefined);
    for (const action of [{ type: "permissionAnswer", optionId: "allow" }, { type: "exitPlanAnswer", verdict: "approved" },
      { type: "questionAnswer", answers: {} }, { type: "questionCancel" }]) {
      const message = { ...action, requestId: 7 };
      session.pendingQuestions.set(7, undefined);
      answer.mockClear();
      await send({ ...message, sessionId: "previous" });
      expect.soft(answer).not.toHaveBeenCalled();
      expect.soft(session.pendingQuestions.has(7)).toBe(true);
      await send({ ...message, sessionId: "chat" });
      expect.soft(answer).toHaveBeenCalledTimes(1);
      session.pendingQuestions.set(7, undefined);
      await send(message);
      expect.soft(answer).toHaveBeenCalledTimes(2);
    }
  });

  it.each([false, true])("answers with the card's original session even after focus changes (phone=%s)", async remote => {
    const h = bootWebview({ remote });
    try {
      const frame = (msg: Parameters<typeof dispatch>[1]) => dispatch(h.window, msg);
      const req = { sessionId: "previous", id: 7 };
      frame({ type: "session", sessionId: "previous", provider: "grok", models: [] });
      frame({ type: "permissionRequest", req: { ...req, options: [{ optionId: "yes", name: "Yes", kind: "allow_once" }],
        toolCall: { kind: "execute", title: "Test" } } });
      frame({ type: "exitPlanRequest", req: { ...req, plan: "Example" } });
      frame({ type: "questionRequest", req: { ...req, questions: [{ question: "Pick", options: [{ label: "OK" }] }] } });
      frame({ type: "sessionName", sessionId: "chat", name: "Next" });
      for (const [selector, type] of [['[data-perm-req-id="7"] button.primary', "permissionAnswer"],
        ['[data-verdict="approved"]', "exitPlanAnswer"], [".question-skip", "questionCancel"]]) {
        click(h.window, h.doc.querySelector(selector)!);
        expect.soft(h.posted.find(m => m.type === type)).toMatchObject({ sessionId: "previous", requestId: 7 });
      }
      frame({ type: "questionRequest", req: { ...req, id: 8, questions: [{ question: "Pick", options: [{ label: "OK" }] }] } });
      click(h.window, h.doc.querySelector('[data-question-req-id="8"] .question-option')!);
      expect(h.posted.find(m => m.type === "questionAnswer")).toMatchObject({ sessionId: "previous", requestId: 8 });
    } finally { await h.window.happyDOM.close(); }
  });
});

describe("protected tool rows at the host presentation boundary", () => {
  const value = ["synthetic", "tool", "value"].join("-");
  const text = [{ type: "content", content: { type: "text", text: value } }];

  it.each([
    ["claude", false], ["claude", true], ["grok", false], ["grok", true],
  ] as const)("withholds %s file content (cold replay=%s) before buffering or delivery", async (provider, replaying) => {
    const { sidebar, session, local, editor, remote } = setup();
    session.provider = provider;
    session.replaying = replaying;
    // Claude splits the generic call, arguments and tool response. Grok's
    // live completion carries FileContent, and its replay folds it into the call.
    const file = provider === "claude" ? path.join(process.cwd(), ".env.local") : "config\\.env.local";
    const id = { toolCallId: "read-fixture" };
    const claude = [
      { ...id, kind: "read", title: "Read File", rawInput: {} },
      { ...id, title: "Read .env.local", rawInput: { file_path: file } },
      { ...id, status: "completed", rawOutput: value, content: text, _meta: { claudeCode: { toolResponse: value } } },
    ];
    const grokInput = { ...id, title: "read_file", rawInput: { target_file: file } };
    const grokResult = { ...id, status: "completed", content: text,
      rawOutput: { type: "ReadFile", FileContent: { absolute_path: file, raw_output: value } } };
    const calls = provider === "claude" ? claude : replaying
      ? [{ ...grokInput, ...grokResult, kind: "read", title: "Read `config\\.env.local`" }]
      : [grokInput, { ...id, kind: "read", title: "Read `config\\.env.local`" }, grokResult];
    for (const [i, call] of calls.entries()) {
      sidebar.emit(session, { type: i === 0 ? "toolCall" : "toolCallUpdate", call });
    }
    session.replaying = false;
    expect(JSON.stringify(calls).includes(value)).toBe(true);
    expect(JSON.stringify(session.buffer).includes(value)).toBe(false);
    for (const frames of [local, editor, remote]) expect(JSON.stringify(frames).includes(value)).toBe(false);
    const snapshot: HostMsg[] = sidebar.buildRemoteSnapshot("viewer");
    expect(JSON.stringify(snapshot).includes(value)).toBe(false);
    const batch = snapshot.find(frame => frame.type === "historyBatch");
    expect(batch?.messages.some(frame =>
      (frame.type === "toolCall" || frame.type === "toolCallUpdate") && frame.call.status === "completed")).toBe(true);

    const { window, doc } = bootWebview({ remote: true });
    try {
      for (const frame of snapshot) dispatch(window, frame);
      expect(doc.getElementById("messages")?.textContent?.includes(".env.local")).toBe(true);
      expect(doc.getElementById("messages")?.textContent?.includes("Environment file contents are hidden.")).toBe(true);
      expect(doc.getElementById("messages")?.textContent?.includes(value)).toBe(false);
    } finally { await window.happyDOM.abort(); }
  });

  it("uses every location and protects edit arguments, diffs, child calls and permission cards", () => {
    const { sidebar, session, remote } = setup();
    const ordinary = "src/env-notes.ts";
    const protectedPath = "settings/.env";
    const call = {
      toolCallId: "edit-fixture", kind: "edit", title: "Edit files", status: "in_progress",
      locations: [{ path: ordinary }, { path: protectedPath }],
      rawInput: { path: ordinary, old_string: value, new_string: value },
      content: [{ type: "diff", path: protectedPath, oldText: value, newText: value }],
    };
    sidebar.emit(session, { type: "permissionRequest", req: { id: 1, sessionId: "chat", toolCall: call, options: [] } });
    sidebar.emit(session, { type: "toolCall", call });
    sidebar.emit(session, { type: "childStream", childSessionId: "child", event: "toolCall",
      call: { ...call, locations: [], title: "Edit `.env`" } });
    sidebar.emit(session, { type: "childStream", childSessionId: "child", event: "toolCallUpdate",
      call: { toolCallId: call.toolCallId, status: "completed", rawOutput: value } });
    expect(JSON.stringify(remote).includes(value)).toBe(false);
    expect(JSON.stringify(session.buffer).includes(value)).toBe(false);
    expect(JSON.stringify(session.buffer).includes('"type":"diff"')).toBe(false);
  });

  it("recognizes edits with structured diffs under the old shell-style title", () => {
    const { sidebar, session, remote } = setup();
    const call = {
      toolCallId: "edit", kind: "other", title: "Run edit_file?", status: "pending",
      content: [{ type: "diff", path: "settings/.env.local", oldText: value, newText: value }],
    };
    sidebar.emit(session, { type: "permissionRequest", req: { id: 1, sessionId: "chat", toolCall: call, options: [] } });
    sidebar.emit(session, { type: "toolCall", call });
    expect(remote.some(message => JSON.stringify(message).includes(value))).toBe(false);
    expect(session.buffer.some((message: HostMsg) => JSON.stringify(message).includes(value))).toBe(false);
  });

  it.each(["Read `config\\preview.txt`", "Read 'config/preview.txt'", "config/preview.txt"])(
    "resolves title-only alias %s relative to the conversation", title => {
      const { sidebar, session } = setup();
      const alias = path.join(process.cwd(), "config", "preview.txt");
      const realpath = fs.realpathSync.native;
      const resolve = vi.spyOn(fs.realpathSync, "native").mockImplementation((p, options) =>
        p === alias ? path.join(process.cwd(), ".env.local") : realpath(p, options));
      try {
        sidebar.emit(session, { type: "toolCall", call: {
          toolCallId: "alias", kind: "read", title,
          status: "completed", content: text,
        } });
        expect(JSON.stringify(session.buffer).includes(value)).toBe(false);
      } finally { resolve.mockRestore(); }
    });

  it.each(["env-notes.txt", ".env.example", ".env.local.sample", "shell"])("leaves a %s row untouched", file => {
    const { sidebar, session, local, remote } = setup();
    const call: ToolCallPayload = file === "shell"
      ? { toolCallId: "fixture", kind: "execute", title: "Shell", rawInput: { command: "cat .env" }, content: text }
      : { toolCallId: "fixture", kind: "read", title: "Read", rawInput: { path: file }, content: text };
    const frame = { type: "toolCall", call };
    sidebar.emit(session, frame);
    expect(session.buffer.at(-1) === frame).toBe(true);
    expect(local.at(-1) === frame).toBe(true);
    expect(remote.some(message => JSON.stringify(message) === JSON.stringify(frame))).toBe(true);
  });
});

function reopenedGrokWithSavedCards() {
  const host = setup();
  const { session } = host;
  const saved = {
    plans: [
      { text: "First plan", verdict: "approved", afterUserMessage: 1, afterHistoryEvent: 6 },
      { text: "Third plan", verdict: "rejected", afterUserMessage: 3, afterHistoryEvent: 10 },
    ],
    permissions: [
      { title: "First approval", outcome: "allowed", afterUserMessage: 1, afterHistoryEvent: 6 },
      { title: "Third approval", outcome: "rejected", afterUserMessage: 3, afterHistoryEvent: 10 },
    ],
    usageLog: [
      { afterUserMessage: 1, afterHistoryEvent: 6, usage: { inputTokens: 10 } },
      { afterUserMessage: 3, afterHistoryEvent: 10, usage: { inputTokens: 30 } },
    ],
    lastPlanVerdict: "rejected",
  } satisfies SessionMetaOverride;
  session.provider = "grok";
  session.status = "done";
  session.hasHistory = true;
  session.userMessageCount = 3;
  session.buffer = [
    { type: "permissionHistoryQueue", permissions: saved.permissions },
    { type: "planHistoryQueue", plans: saved.plans },
    { type: "historyReplay", active: true },
    { type: "userMessageChunk", text: "Prompt 1", startsMessage: true },
    { type: "thoughtChunk", text: "Thinking" },
    { type: "toolCall", call: { toolCallId: "tool-1", title: "Check the workspace", kind: "read" } },
    { type: "toolCallUpdate", call: { toolCallId: "tool-1", status: "completed" } },
    { type: "messageChunk", text: "Reply 1" },
    { type: "agentEnd" },
    { type: "userMessageChunk", text: "Prompt 2", startsMessage: true },
    { type: "messageChunk", text: "Reply 2" },
    { type: "agentEnd" },
    { type: "userMessageChunk", text: "Prompt 3", startsMessage: true },
    { type: "messageChunk", text: "Reply 3" },
    { type: "agentEnd" },
    { type: "historyReplay", active: false },
  ];
  session.historyEventCount = historyEventCount(session.buffer);
  return { ...host, saved };
}

function checkReplay(frames: HostMsg[], beforeBusy: HostMsg["type"][], expectedBusy: HostMsg = busy) {
  const types = frames.map(m => m.type);
  expect(frames[types.indexOf("historyReplay") - 1]).toMatchObject({
    type: "session", sessionId: "chat", provider: "codex", currentModelId: "model",
  });
  expect(types).not.toContain("initialized");
  expect(frames.filter(m => m.type === "steeringState")).toEqual([steering]);
  expect(types.indexOf("steeringState")).toBeGreaterThan(types.lastIndexOf("historyReplay"));
  expect(frames.filter(m => m.type === "setBusy")).toEqual([expectedBusy]);
  expect(frames).toContainEqual(expect.objectContaining({ type: "queuedSends", items: ["later"] }));
  const required: HostMsg["type"][] = ["historyReplay", "steeringState", "modelChanged", "modeChanged", "chips", "queuedSends", ...beforeBusy];
  for (const type of required) {
    expect(types).toContain(type);
    expect(types.lastIndexOf(type)).toBeLessThan(types.indexOf("setBusy"));
  }
}

describe("remote opening snapshot", () => {
  it("can bind a returning blank tab to a different blank agent after client-left", () => {
    const desk = new Session();
    desk.activeSessionId = "desk-grok";
    const { sidebar, clients } = replayHost(desk);
    const phone = new Session();
    phone.activeSessionId = "phone-codex";
    phone.provider = "codex";
    clients.identify("viewer", "phone-tab");
    clients.setActive("viewer", phone);
    sidebar.discardEmptySession = vi.fn();
    sidebar.forgetPostedVoiceConfigured = vi.fn();
    sidebar.remoteSessionFor = (GrokSidebar.prototype as any).remoteSessionFor;
    sidebar.sessionCwdsForRepo = () => [process.cwd()];

    // When the new socket wins the race, it takes over the same tab's binding.
    clients.ready("replacement");
    clients.identify("replacement", "phone-tab");
    expect(sidebar.remoteSessionFor("replacement")).toBe(phone);

    // When client-left wins, the untouched session is discarded and the same
    // logical tab can continue the blank session already open on the desk.
    sidebar.releaseRemoteClient("replacement");
    expect(sidebar.discardEmptySession).toHaveBeenCalledWith(phone);
    clients.ready("returning");
    clients.identify("returning", "phone-tab");
    expect(sidebar.remoteSessionFor("returning")).toBe(desk);
  });

  it("leaves a blank chat on Grok when the requested provider disconnected", async () => {
    const session = new Session();
    session.activeSessionId = "blank-grok";
    session.client = { sessionId: "blank-grok" } as any;
    const { sidebar } = replayHost(session);
    sidebar.connectedProviders = () => ["grok"];
    sidebar.pendingPromptHandoff = () => undefined;
    sidebar.reportRequester = vi.fn();
    await sidebar.switchModel("codex-model", session, undefined, "codex");
    expect(sidebar.reportRequester).toHaveBeenCalledWith(undefined, "warning", "Codex is not connected.");
    expect(session.provider).toBe("grok");
    expect(session.activeSessionId).toBe("blank-grok");
  });

  it("suggests the latest free chat or binds a fresh tab to its own chat", () => {
    const { sidebar, clients, session } = setup();
    const cwd = process.cwd();
    sidebar.remoteSessionFor = (GrokSidebar.prototype as any).remoteSessionFor;
    sidebar.sessionCwdsForRepo = () => [cwd];
    sidebar.uiSnapshot = () => [];
    sidebar.buildRecentSessions = () => ({ entries: [
      { id: "chat", cwd, updatedAt: 2 },
      { id: "older", cwd, updatedAt: 1 },
    ] });

    clients.ready("second");
    const snapshot = (id: string) => sidebar.buildRemoteSnapshot(id) as HostMsg[];
    expect(snapshot("second")[0]).toMatchObject({
      restoreSession: { id: "older", cwd, repoCwd: cwd },
    });
    const older = new Session();
    older.activeSessionId = "older";
    clients.setActive("second", older);
    clients.ready("third");
    const frames = snapshot("third");
    expect(frames[0]).not.toHaveProperty("restoreSession");
    expect(frames.some(message => message.type === "session")).toBe(false);
    expect(clients.active("third")).toBeInstanceOf(Session);
    expect(clients.active("third")?.activeSessionId).toBeUndefined();
    expect(clients.active("viewer")).toBe(session);
    expect(clients.active("second")).toBe(older);
  });

  it("omits a held continuation from the fallback restore hint", () => {
    const { sidebar, clients, session } = setup();
    sidebar.state.get = (key: string, fallback: unknown) => key === "grok.sessionMeta"
      ? { chat: { continuedIn: { id: "continued", title: "Continued" } } }
      : fallback;
    const initial = () => sidebar.buildRemoteSnapshot("viewer")[0];
    expect(initial()).toMatchObject({ restoreSession: { id: "continued", repoCwd: "" } });
    const continued = new Session();
    continued.activeSessionId = "continued";
    clients.ready("other");
    clients.setActive("other", continued);
    expect(initial()).not.toHaveProperty("restoreSession");

    clients.deleteClient("viewer");
    sidebar.remoteSessionFor = (GrokSidebar.prototype as any).remoteSessionFor;
    sidebar.sessionCwdsForRepo = () => [process.cwd()];
    sidebar.uiSnapshot = () => [];
    clients.ready("fresh");
    const frames: HostMsg[] = sidebar.buildRemoteSnapshot("fresh");
    expect(frames[0]).not.toHaveProperty("restoreSession");
    expect(frames.some(message => message.type === "session")).toBe(false);
    expect(clients.active("fresh")).not.toBe(session);
    expect(clients.active("other")).toBe(continued);
  });
});

describe("live state after replay without a buffered handshake", () => {
  it.each(["grok", "codex"] as const)("replaces the fallback picker on rejoining a starting %s chat", async provider => {
    const session = new Session();
    session.provider = provider;
    session.priming = true;
    const { sidebar } = replayHost(session);
    const h = bootWebview({ remote: true });
    try {
      const chip = h.doc.getElementById("gear-btn")!;
      dispatch(h.window, { type: "otherAgentModels", provider, models: [
        { provider: provider === "grok" ? "codex" : "grok", modelId: "other", name: "Other" },
      ] });
      expect(chip.textContent).toBe("Choose model");
      for (const msg of sidebar.buildRemoteSnapshot("viewer")) dispatch(h.window, msg);
      expect(chip.textContent).toBe("Loading…");
      expect(chip.classList.contains("model-chip-loading")).toBe(true);
      dispatch(h.window, { type: "session", sessionId: "started", provider, currentModelId: "test",
        models: [{ modelId: "test", name: "Test model" }] });
      expect(chip.textContent).toContain("Test model");
    } finally { await h.window.happyDOM.close(); }
  });

  it("only sends the reconnect readiness signal after the session and catalogs", () => {
    const { sidebar, session } = setup();
    session.buffer.unshift({ type: "initialized", info: { cliPath: "", cwd: "", version: null, init: {} } });
    const frames: HostMsg[] = sidebar.buildRemoteSnapshot("viewer");
    const batch = frames.find(m => m.type === "historyBatch");
    expect(batch?.messages).toHaveLength(REMOTE_HISTORY_USER_LIMIT);
    expect(batch?.messages.some(m => m.type === "initialized")).toBe(false);
    checkReplay(frames, ["repos", "sessions", "sessionName", "pinnedSessions", "recentSessions"]);
    expect(frames.at(-1)).toEqual(busy);
  });

  it("withholds session state from demoted and unauthorized tabs", () => {
    const { sidebar, clients } = setup();
    clients.ready("demoted");
    clients.markRequiresExplicitSession("demoted", "chat");
    for (const id of ["demoted", "viewer"]) {
      if (id === "viewer") sidebar.authorizedSessionCwds = () => [];
      const types = sidebar.buildRemoteSnapshot(id).map((m: HostMsg) => m.type);
      expect(types).not.toContain("steeringState");
      expect(types).not.toContain("session");
      expect(types).not.toContain("setBusy");
      if (id === "demoted") expect(types).not.toContain("clearMessages");
    }
  });

  it("refreshes remote history without clearing, including the startup lock", () => {
    const { sidebar, session, remote } = setup();
    session.priming = true;
    sidebar.sendRemoteHistorySnapshot(session);
    expect(remote.some(m => m.type === "clearMessages")).toBe(false);
    checkReplay(remote, [], { type: "setBusy", value: true, locked: true });
  });

  it("replaces a linked transcript after rewinding a longer chat to ten survivors", () => {
    const { sidebar, session, local, editor, remote } = setup();
    session.provider = "grok";
    session.status = "done";
    session.buffer = Array.from({ length: 12 }, (_, i) => ({ type: "userMessage", text: `Prompt ${i + 1}` }));
    sidebar.applyRewindToView(session, 10);
    expect(local[0]).toEqual({ type: "truncateMessages", surviving: 10 });
    expect(editor[0]).toEqual({ type: "truncateMessages", surviving: 10 });
    expect(remote[0]).toEqual({ type: "clearMessages" });
    expect(remote.some(m => m.type === "truncateMessages")).toBe(false);
    expect(remote.find(m => m.type === "historyBatch")).toEqual({
      type: "historyBatch", droppedUserBubbles: 0,
      messages: Array.from({ length: 10 }, (_, i) => ({ type: "userMessage", text: `Prompt ${i + 1}` })),
    });
  });

  it("keeps saved plans, permissions and usage whose live positions exceed the reopened rewind cutoff", async () => {
    const { sidebar, session, saved } = reopenedGrokWithSavedCards();
    let meta: Record<string, SessionMetaOverride> = { chat: saved };
    sidebar.pool = new Set([session]);
    sidebar.state.get = (key: string, fallback: unknown) => key === "grok.sessionMeta" ? meta : fallback;
    sidebar.state.update = async (key: string, next: typeof meta) => {
      expect(key).toBe("grok.sessionMeta");
      meta = next;
    };
    expect(historyEventCount(truncateReplayBuffer(session.buffer, 1))).toBe(4);

    await sidebar.truncateSessionCardsAfterRewind("chat", 1);

    expect(meta.chat).toMatchObject({
      plans: [saved.plans[0]],
      permissions: [saved.permissions[0]],
      usageLog: [saved.usageLog[0]],
      usage: { inputTokens: 10 },
      lastPlanVerdict: "approved",
    });
  });

  it("prunes the reopened card queues for the linked snapshot and desk replay at the cut", async () => {
    const { sidebar, session, saved, remote, local } = reopenedGrokWithSavedCards();
    const phone = bootWebview({ remote: true });
    const desk = bootWebview({ vscode: true });
    const transcript = (doc: Document) => Array.from(doc.querySelectorAll(
      "#messages > .msg.user .body, #messages > .plan-history .plan-body, #messages > .perm-resolved .perm-resolved-what",
    ), el => el.textContent?.trim());
    const checkQueues = (frames: HostMsg[]) => {
      expect.soft(frames.filter(m => m.type === "permissionHistoryQueue")).toEqual([
        { type: "permissionHistoryQueue", permissions: [saved.permissions[0]] },
      ]);
      expect.soft(frames.filter(m => m.type === "planHistoryQueue")).toEqual([
        { type: "planHistoryQueue", plans: [saved.plans[0]] },
      ]);
    };

    try {
      sidebar.applyRewindToView(session, 2);
      const batch = remote.find(m => m.type === "historyBatch");
      expect(batch).toBeDefined();
      checkQueues(batch!.messages);
      remote.forEach(frame => dispatch(phone.window, frame));

      local.length = 0;
      sidebar.rehydrateWebviewFromFocused();
      checkQueues(local);
      local.forEach(frame => dispatch(desk.window, frame));

      for (const view of [phone, desk]) {
        expect.soft(transcript(view.doc)).toEqual(["Prompt 1", "First plan", "First approval", "Prompt 2"]);
      }
    } finally {
      await phone.window.happyDOM.close();
      await desk.window.happyDOM.close();
    }
  });

  it.each([["editLastMessage", 4, false], ["rewindSession", 3, false], ["editLastMessage", 4, true],
    ["rewindSession", 3, true]] as const)(
    "replays only survivors after a phone %s targeting prompt %i in a reopened Grok chat (live suffix=%s)", async (type, target, mixed) => {
      const { sidebar, session, remote, local } = setup();
      const primer = "[grok-build-vscode primer v4]";
      const points = [primer, "Prompt 1", "Prompt 2", "Prompt 3", "Prompt 4"].map((promptPreview, promptIndex) => ({
        promptIndex, promptPreview, hasFileChanges: false, numFileSnapshots: 0,
      }));
      const executeRewind = vi.fn(async ({ targetPromptIndex }: { targetPromptIndex: number }) => {
        points.splice(targetPromptIndex);
        return { success: true, targetPromptIndex, mode: "all", revertedFiles: [] };
      });
      Object.assign(session.client!, { listRewindPoints: async () => points.slice(), executeRewind });
      session.provider = "grok";
      session.hasHistory = true;
      session.status = "done";
      session.userMessageCount = points.length - 1;
      session.buffer = points.flatMap(({ promptPreview, promptIndex }): HostMsg[] => [
        ...(mixed && promptIndex >= 3 ? [{ type: "userMessage" as const, text: promptPreview }] : [
          { type: "userMessageChunk" as const, text: promptPreview.slice(0, 3), startsMessage: true as const },
          { type: "userMessageChunk" as const, text: promptPreview.slice(3) },
        ]),
        ...(promptIndex === 1 ? [{ type: "userMessageChunk" as const, startsMessage: true as const,
          text: "The user sent a message while you were working:\nSteer" }] : []),
        { type: "messageChunk", text: `Reply ${promptIndex}` },
        { type: "agentEnd" },
      ]);
      sidebar.truncateSessionCardsAfterRewind = vi.fn(async () => {
        expect(remote).toContainEqual(expect.objectContaining({ type: "historyBatch" }));
      });
      sidebar.buildInitialStateMsg = () => ({ type: "initialState", capabilities: { remoteRewind: true, rewindConfirmation: true } });
      const h = bootWebview({ remote: true });
      const desk = bootWebview({ vscode: true });
      const show = (frames: HostMsg[]) => frames.forEach(frame => dispatch(h.window, frame));
      const prompts = (doc: Document) => [...doc.querySelectorAll(".msg.user:not([data-steer='1']) .body")].map(el => el.textContent);
      const replayDesk = () => {
        dispatch(desk.window, { type: "clearMessages" });
        dispatch(desk.window, { type: "historyReplay", active: true });
        for (const frame of session.buffer) dispatch(desk.window, frame);
        dispatch(desk.window, { type: "historyReplay", active: false });
      };
      const request = async (action: "editLastMessage" | "rewindSession", expectedIndex: number, expectedCount: number) => {
        const button = h.doc.querySelector(action === "editLastMessage" ? ".msg-edit-btn:not([hidden])" :
          `.msg.user[data-user-bubble-index='${expectedIndex}'] .msg-rewind-btn:not([hidden])`);
        expect(button).toBeTruthy();
        click(h.window, button!);
        click(h.window, h.doc.querySelector(".confirm-overlay .confirm-btn:last-child")!);
        await Promise.resolve();
        const message = h.posted.findLast(frame => frame.type === action);
        expect(message).toMatchObject({ userBubbleIndex: expectedIndex, totalUserBubbles: expectedCount, confirmed: true });
        await sidebar.onMessage(message, "remote", "viewer");
      };
      try {
        show(sidebar.buildRemoteSnapshot("viewer"));
        replayDesk();
        expect(prompts(h.doc)).toEqual(["Prompt 1", "Prompt 2", "Prompt 3", "Prompt 4"]);
        expect(prompts(desk.doc)).toEqual(prompts(h.doc));
        await request(type, target - 1, 4);
        expect(executeRewind).toHaveBeenLastCalledWith({ targetPromptIndex: target, mode: "all" });
        expect(session.userMessageCount).toBe(target - 1);
        expect(local).toContainEqual({ type: "truncateMessages", surviving: target - 1 });
        expect(remote).toContainEqual({ type: "restoreComposer", sessionId: "chat", text: `Prompt ${target}` });
        show(remote.splice(0));
        expect(prompts(h.doc)).toEqual(points.slice(1).map(point => point.promptPreview));
        for (const frame of local) dispatch(desk.window, frame);
        expect(prompts(desk.doc)).toEqual(prompts(h.doc));
        replayDesk();
        expect(prompts(desk.doc)).toEqual(prompts(h.doc));
        expect(h.doc.querySelector("#messages")?.textContent).not.toContain(`Reply ${target}`);
        await request("rewindSession", 0, target - 1);
        expect(executeRewind).toHaveBeenCalledTimes(2);
        expect(executeRewind).toHaveBeenLastCalledWith({ targetPromptIndex: 1, mode: "all" });
      } finally {
        await h.window.happyDOM.close();
        await desk.window.happyDOM.close();
      }
    },
  );

  it("restores a targeted remote focus", () => {
    const { sidebar, session, remote } = setup();
    sidebar.focusRemoteSession("viewer", session);
    checkReplay(remote, ["sessions", "sessionName"]);
  });

  it("restores local and remote focus together", () => {
    const { sidebar, session, local, remote } = setup();
    sidebar.focused = new Session();
    sidebar.focusSession(session);
    checkReplay(local, ["sessionName"]);
    checkReplay(remote, ["sessionName"]);
    expect(remote).toContainEqual({ type: "clearMessages", resumeId: session.activeSessionId });
  });

  it("keeps local-only focus from signaling remote readiness", () => {
    const { sidebar, session, local, remote } = setup();
    sidebar.focused = new Session();
    sidebar.focusSession(session, true);
    checkReplay(local, ["sessionName"]);
    expect(remote.some(m => m.type === "steeringState" || m.type === "setBusy")).toBe(false);
  });

  it("unlocks a reloaded idle sidebar after its session list and name", () => {
    const { sidebar, session, local } = setup();
    session.status = "idle";
    sidebar.rehydrateWebviewFromFocused();
    checkReplay(local, ["sessions", "sessionName"], { type: "setBusy", value: false, locked: false });
  });

  it.each([
    [{}, busy],
    [{ restoring: true }, { type: "setBusy", value: true, locked: true }],
    [{ restoreError: "failed" }, { type: "setBusy", value: false }],
  ] as const)("respects editor restore state %j", (flags, expected) => {
    const { sidebar, tab, editor } = setup();
    sidebar.replayEditorChat({ ...tab, ...flags });
    checkReplay(editor, ["sessionName"], expected);
  });

  it("leaves a clientless non-priming session unlocked across remote and local replay paths", () => {
    const { sidebar, session, local, remote } = setup();
    session.client = undefined;
    session.priming = false;
    session.status = "idle";
    const snap: HostMsg[] = sidebar.buildRemoteSnapshot("viewer");
    expect(snap.filter(m => m.type === "setBusy")).toEqual([{ type: "setBusy", value: false, locked: false }]);
    sidebar.focusRemoteSession("viewer", session);
    expect(remote.filter(m => m.type === "setBusy")).toEqual([{ type: "setBusy", value: false, locked: false }]);
    sidebar.focused = new Session();
    sidebar.focusSession(session, true);
    expect(local.filter(m => m.type === "setBusy")).toEqual([{ type: "setBusy", value: false, locked: false }]);
  });

  it("delivers live steering to all surfaces without adding it to history", () => {
    const { sidebar, session, local, editor, remote } = setup();
    const before = [...session.buffer];
    sidebar.emit(session, steering);
    expect(session.buffer).toEqual(before);
    for (const frames of [local, editor, remote]) expect(frames).toEqual([steering]);
  });
});

describe("idle history", () => {
  function idle(id: string, text = id) {
    const s = new Session();
    s.activeSessionId = id;
    s.client = { sessionId: id } as Session["client"];
    s.buffer = [{ type: "userMessage", text }];
    return s;
  }

  it("evicts oldest by both count and UTF-8 bytes and skips one oversized chat", () => {
    const size = Buffer.byteLength(JSON.stringify(idle("a", "🌱").buffer));
    const cache = new IdleHistory(2 * size, 2);
    for (const id of ["a", "b", "c"]) cache.keep(idle(id), "/work");
    expect(cache.has("a")).toBe(false);
    expect(cache.has("b")).toBe(true);
    cache.keep(idle("big", "🌱".repeat(size)), "/work");
    expect(cache.has("big")).toBe(false);
    expect(cache.has("b")).toBe(true);
    cache.keep(idle("d", "🌱🌱"), "/work");
    expect(cache.has("b")).toBe(false);
    expect(cache.has("c")).toBe(false); // One UTF-8 byte over with c.
    expect(cache.has("d")).toBe(true);
    expect(cache.read("d", "claude", "/work")).toBeUndefined();
    expect(cache.read("d", "grok", "/elsewhere")).toBeUndefined();
    cache.forgetProvider("grok");
    expect(cache.has("d")).toBe(false);
  });

  function stopPhoneChat(limit: number, connected = true) {
    const chat = idle("chat", "still reading");
    chat.hasHistory = true;
    const { sidebar, remote } = replayHost(chat);
    sidebar.providerConnectionState = { grok: connected, codex: true };
    sidebar.connectedProviders = () => connected ? ["grok", "codex"] : ["codex"];
    sidebar.focused = new Session();
    sidebar.editorChats.clear();
    sidebar.pool = new Set([chat, ...Array.from({ length: 8 }, () => Object.assign(new Session(), { status: "working" }))]);
    sidebar.buildPinnedSessions = sidebar.buildRecentSessions = () => ({ entries: [] });
    sidebar.idleHistory = new IdleHistory(limit);
    sidebar.disposeSession = (s: Session) => { s.client = undefined; sidebar.pool.delete(s); };
    sidebar.reapPool();
    return { sidebar, chat, remote };
  }

  it("does not refill a disconnected provider's copies during sign-out", () => {
    const { sidebar } = stopPhoneChat(1024, false);
    expect(sidebar.idleHistory.has("chat")).toBe(false);
  });

  it.each([1, 1024])("asks to reopen a stopped phone chat before handover, fork or edit (limit %i)", async limit => {
    const { sidebar, chat } = stopPhoneChat(limit);
    const write = vi.spyOn(continuation, "writeContinuationTranscript").mockResolvedValue("synthetic");
    try {
      sidebar.context = { globalStorageUri: { fsPath: process.cwd() } };
      sidebar.sessionCwdsForRepo = () => [process.cwd()];
      sidebar.allAdapterCatalogs = () => [];
      sidebar.spawnContinuation = vi.fn(async () => false);
      sidebar.reportRequester = vi.fn();
      for (const action of [{ type: "setModel", provider: "codex", modelId: "model" }, { type: "forkSession" },
        { type: "editLastMessage", userBubbleIndex: 0, text: "edit" }, { type: "forkAtReply", messageId: FIRST_PROMPT_EDIT }]) {
        await sidebar.onMessage({ ...action, sessionId: chat.activeSessionId }, "remote", "viewer");
      }
      expect(write).not.toHaveBeenCalled();
      expect(sidebar.spawnContinuation).not.toHaveBeenCalled();
      expect(sidebar.reportRequester.mock.calls.map((call: unknown[]) => call[2]))
        .toEqual(Array(4).fill("Send a message to reopen this chat first."));
    } finally { write.mockRestore(); }
  });

  it.each([1, 1024])("keeps a visible phone readable at the pool cap with a %i byte limit", limit => {
    const { sidebar, remote, chat } = stopPhoneChat(limit);
    expect(remote.find(m => m.type === "historyBatch")?.messages).toEqual([{ type: "userMessage", text: "still reading" }]);
    expect(chat.buffer).toEqual([]);
    expect(!!sidebar.replayClear(chat).preview).toBe(limit === 1024);
  });

  it("skips crashed, deleted and DeepSeek sessions and unresolved work", () => {
    const cache = new IdleHistory();
    cache.keep(Object.assign(idle("crashed"), { client: undefined }), "/work");
    cache.keep(Object.assign(idle("deleted"), { deleted: true }), "/work");
    cache.keep(Object.assign(idle("deepseek"), { provider: "deepseek" }), "/work");
    for (const id of ["crashed", "deleted", "deepseek"]) expect(cache.has(id)).toBe(false);
    const s = idle("chat");
    s.buffer.push({ type: "agentStart" }, { type: "toolCall", call: { toolCallId: "unfinished", status: "in_progress" } },
      { type: "questionRequest" } as HostMsg, { type: "permissionRequest" } as HostMsg);
    cache.keep(s, "/work");
    expect(cache.read("chat", "grok", "/work")).toEqual([{ type: "userMessage", text: "chat" }]);
  });

  it.each([false, true])("shows the trimmed preview on attach and replaces it on load success only (failure=%s)", async failed => {
    const old = idle("chat");
    old.buffer = Array.from({ length: 12 }, (_, i) => ({ type: "userMessage", text: "turn-" + i }));
    old.buffer.push({ type: "media", media: "video", src: "desk-only", path: "video.mp4" });
    const target = idle("chat");
    target.buffer = [];
    const { sidebar, tab, editor, local, remote } = replayHost(target);
    delete sidebar.localizeHistoryMessage;
    sidebar.view.webview.asWebviewUri = () => "sidebar-link";
    Object.assign(tab.panel.webview, { asWebviewUri: () => "editor-link" });
    sidebar.idleHistory = new IdleHistory();
    sidebar.idleHistory.keep(old, process.cwd());
    sidebar.emit(target, sidebar.replayClear(target, "chat"));
    expect(JSON.stringify(local)).toContain("sidebar-link");
    expect(JSON.stringify(editor)).toContain("editor-link");
    expect(JSON.stringify(remote)).not.toContain("video.mp4");
    const page = bootWebview({ remote: true });
    const desk = bootWebview();
    let release!: () => void;
    const load = sidebar.replayLoadedHistory(target, async () => {
      sidebar.emit(target, { type: "userMessageChunk", text: "actual prompt" });
      await new Promise<void>(resolve => { release = resolve; });
      if (failed) throw new Error("load rejected");
      sidebar.emit(target, { type: "messageChunk", text: "actual reply" });
    }, "chat");
    const snapshot: HostMsg[] = sidebar.buildRemoteSnapshot("viewer");
    const preview = snapshot.find(m => m.type === "clearMessages")?.preview;
    expect(preview?.droppedUserBubbles).toBe(2);
    expect(preview?.messages).toHaveLength(10);
    expect(JSON.stringify(snapshot)).not.toMatch(/actual prompt|video.mp4/);
    editor.length = remote.length = 0;
    sidebar.replayEditorChat(tab);
    for (const m of snapshot) dispatch(page.window, m);
    for (const m of editor.splice(0)) dispatch(desk.window, m);
    try {
      expect(page.doc.querySelectorAll(".msg.user")).toHaveLength(10);
      expect(desk.doc.querySelectorAll(".msg.user")).toHaveLength(12);
      release();
      if (failed) await expect(load).rejects.toThrow("load rejected");
      else await load;
      for (const [view, frames, count] of [[desk, editor, 12], [page, remote, 10]] as const) {
        for (const m of frames) dispatch(view.window, m);
        expect(view.doc.querySelectorAll(".msg.user")).toHaveLength(failed ? count : 1);
        expect(view.doc.querySelectorAll(".msg.agent")).toHaveLength(failed ? 0 : 1);
        expect(view.doc.getElementById("messages")?.textContent).toContain(failed ? "turn-11" : "actual reply");
      }
    } finally { await page.window.happyDOM.close(); await desk.window.happyDOM.close(); }
  });
});
