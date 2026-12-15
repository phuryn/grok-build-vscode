import { describe, expect, it, vi } from "vitest";
import type { HostMsg } from "../src/protocol";
import { RemoteClientState } from "../src/remote-client-state";
import { REMOTE_HISTORY_USER_LIMIT } from "../src/remote-policy";
import { Session } from "../src/session";
import { GrokSidebar } from "../src/sidebar";

const steering = {
  type: "steeringState", provider: "codex", sessionId: "chat",
  supported: true, ownsQueue: false, acceptsContent: true,
} as const;
const busy = { type: "setBusy", value: true, locked: false } as const;

// Keep the host replay methods, routing, remote transforms and scope checks real.
// Replace the provider, catalog, voice service and surface transports.
function setup() {
  const local: HostMsg[] = [];
  const remote: HostMsg[] = [];
  const editor: HostMsg[] = [];
  const root = process.cwd();
  const sessions: HostMsg = {
    type: "sessions", entries: [], activeId: "chat", dots: {}, offset: 0, total: 0, hasMore: false, nextOffset: 0, query: "",
  };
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
  const clients = new RemoteClientState<Session>(root);
  clients.ready("viewer");
  clients.setActive("viewer", session);
  const tab = { session, binding: 1, ready: true, panel: {
    title: "chat", webview: { postMessage: (m: HostMsg) => editor.push(m) },
  } };
  const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
    focused: session, host: { appendLine: vi.fn() },
    state: { get: (_key: string, fallback: unknown) => fallback },
    view: { webview: { postMessage: (m: HostMsg) => local.push(m) } },
    editorChats: new Set([tab]), editorDrafts: new Map(), editorChatTitle: () => "chat",
    postEditorVoiceConfigured: vi.fn(), postLocalVoiceBusy: vi.fn(), dotForId: () => "working",
    refreshImplicitChip: vi.fn(), localPreviewChips: () => [], localizeHistoryMessage: (m: HostMsg) => m,
    stopSplitSidebarVoice: vi.fn(), touch: vi.fn(), markRead: vi.fn(), refreshWorkflowCompletions: vi.fn(),
    restorePersistedDraft: vi.fn(), postMode: vi.fn(), postRepoCatalog: vi.fn(),
    postSessionsList: () => local.push(sessions),
    sessionCwd: () => root, workspaceRoot: () => root, authorizedSessionCwds: () => [root],
    isAuthorizedCwd: (cwd: string) => cwd === root, resolveLocalRepoTarget: () => undefined,
    sessionDisplayName: () => "chat", remoteWorktreeOptions: () => undefined,
    remoteClients: clients, remoteSessionFor: (id: string) => clients.active(id),
    uplink: { broadcastTo: (ids: string[], m: HostMsg) => {
      expect(ids).toEqual(["viewer"]);
      remote.push(m);
    } },
    localRepoCatalogEntries: () => [], buildInitialStateMsg: () => ({ type: "initialState", capabilities: {} }),
    providerStateMessage: () => ({ type: "providerState" }), githubStateMessage: () => ({ type: "githubState" }),
    mcpConnectorsMessage: () => ({ type: "mcpConnectors" }), mcpConnectorAuthorizationMessage: () => undefined,
    mcpServersMessage: () => ({ type: "mcpServers", servers: [] }), welcomeTipsMessage: () => ({ type: "welcomeTips" }),
    modelPinsMessage: () => ({ type: "modelPins" }), projectSetupMessage: () => ({ type: "projectSetup" }),
    githubProjectSetupExtra: () => ({}), defaultProviderForProject: () => "grok", remoteVoice: new Map(),
    voiceBackendState: () => ({}), rememberVoiceConfigured: vi.fn(), seedPostedVoiceConfigured: vi.fn(),
    voiceConfiguredMsg: () => ({ type: "voiceConfigured", configured: false }),
    buildRemoteReposMsg: () => ({ type: "repos", entries: [] }), remoteActiveSessionId: () => "chat",
    buildSessionsList: () => sessions,
    buildPinnedSessions: () => ({}), buildRecentSessions: () => ({}),
  });
  return { sidebar, session, tab, clients, local, remote, editor };
}

function checkReplay(frames: HostMsg[], beforeBusy: HostMsg["type"][], expectedBusy: HostMsg = busy) {
  const types = frames.map(m => m.type);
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
    checkReplay(editor, [], expected);
  });

  it("delivers live steering to all surfaces without adding it to history", () => {
    const { sidebar, session, local, editor, remote } = setup();
    const before = [...session.buffer];
    sidebar.emit(session, steering);
    expect(session.buffer).toEqual(before);
    for (const frames of [local, editor, remote]) expect(frames).toEqual([steering]);
  });
});
