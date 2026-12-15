import { describe, expect, it } from "vitest";
import type { HostMsg } from "../src/protocol";
import { REMOTE_HISTORY_USER_LIMIT } from "../src/remote-policy";
import { Session } from "../src/session";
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
