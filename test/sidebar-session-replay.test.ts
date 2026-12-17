import { describe, expect, it } from "vitest";
import type { HostMsg } from "../src/protocol";
import { REMOTE_HISTORY_USER_LIMIT } from "../src/remote-policy";
import { Session } from "../src/session";
import { GrokSidebar } from "../src/sidebar";
import { replayHost } from "./sidebar-replay-harness";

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
