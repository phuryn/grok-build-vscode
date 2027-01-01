/**
 * `autoName` write sites and the session-meta setter must store a capped value.
 * The helper itself is tested in `sessions.test.ts`; the load sweep in
 * `persisted-state.test.ts`. This file drives the two live writers plus the
 * setter they share, so a later third path that goes through `updateSessionMeta`
 * cannot persist a raw prompt either.
 */
import { describe, expect, it, vi } from "vitest";
import { bootWebview, dispatch } from "./webview-harness";

vi.mock("../src/acp", async (importOriginal) => {
  const { EventEmitter } = await import("node:events");
  const actual = await importOriginal<typeof import("../src/acp")>();
  class FakeAcpClient extends EventEmitter {
    setHumanWaitActive = vi.fn();
    supportsInterject(): boolean { return true; }
    provider = "grok" as const;
    usesClientPlanGate = false;
    sessionId: string | undefined;
    availableModels: { modelId: string; name: string }[] = [];
    currentModelId = "fake-model";
    constructor(_opts: unknown) {
      super();
    }
    async start(): Promise<void> {
      this.emit("initialized", { protocolVersion: 1, serverInfo: { version: "0.2.117" } });
    }
    async newSession(): Promise<{ sessionId: string }> {
      this.sessionId = "new-session";
      this.emit("session", { sessionId: this.sessionId });
      return { sessionId: this.sessionId };
    }
    async loadSession(sessionId: string): Promise<{ sessionId: string }> {
      this.sessionId = sessionId;
      this.emit("session", { sessionId });
      this.emit("sessionLoaded", { sessionId });
      return { sessionId };
    }
    async listSessions(): Promise<{ sessions: Array<{ sessionId: string; title: string; cwd: string; updatedAt: number }> }> {
      return { sessions: adapterSessions };
    }
    // Codex's whole catalog in one read; the fixture is all one folder.
    async listSessionCatalog() {
      return { sessionsFor: () => adapterSessions };
    }
    async dispose(): Promise<void> {}
    async setMode(): Promise<void> {}
    isCredentialError(): boolean {
      return false;
    }
  }
  return { ...actual, AcpClient: FakeAcpClient };
});

import { GrokSidebar } from "../src/sidebar";
import { RemoteClientState } from "../src/remote-client-state";
import { Session } from "../src/session";
import { AUTO_NAME_MAX_CHARS, capAutoName } from "../src/sessions";
import type { HostMsg } from "../src/protocol";

const SESSION_META_KEY = "grok.sessionMeta";
const FAT_TITLE = "please rewrite this entire module from first principles and then keep going ".repeat(20).trim();

let adapterSessions: Array<{ sessionId: string; title: string; cwd: string; updatedAt: number }> = [];

function makeSidebar(cwd: string): any {
  const sidebar = Object.create(GrokSidebar.prototype) as any;
  const memento: Record<string, unknown> = {};
  sidebar.providerConnectionState = { grok: true, codex: true, claude: false };
  sidebar.providerConnections = vi.fn(() => sidebar.providerConnectionState);
  sidebar.connectedProviders = vi.fn(() => ["grok", "codex"]);
  sidebar.providerNeedsLogin = {};
  sidebar.providerCliVersions = {};
  sidebar.remoteClients = new RemoteClientState<Session>(cwd);
  sidebar.pool = new Set<Session>();
  sidebar.focused = new Session();
  sidebar.focused.provider = "grok";
  sidebar.focused.cwd = cwd;
  sidebar.sessionMetaWrites = Promise.resolve();
  sidebar.sessionCache = new Map();
  sidebar.codexSessionCache = new Map();
  sidebar.automatedSessionCache = new Map([["codex-1", false]]);
  // The shared per-provider history process. Listings reuse one process
  // across repos, so a double that reaches them needs it.
  sidebar.adapterHistoryClients = new Map();
  sidebar.claudeSessionCache = new Map();
  sidebar.worktreeCache = [];
  sidebar.loginReprobeTimers = new Map();
  sidebar.turnOrderTimers = new Set();
  sidebar.pendingConfirms = new Map();
  sidebar.fullImagePaths = new Map();
  sidebar.pendingAttach = new Set();
  sidebar.state = {
    get: vi.fn((key: string, fallback: unknown) =>
      Object.prototype.hasOwnProperty.call(memento, key) ? memento[key] : fallback),
    update: vi.fn(async (key: string, value: unknown) => { memento[key] = value; }),
  };
  sidebar._memento = memento;
  sidebar.host = {
    canSwitchWorkspaceFolder: false,
    append: vi.fn(),
    appendLine: vi.fn(),
    showInformationMessage: vi.fn(async () => undefined),
    showWarningMessage: vi.fn(async () => undefined),
    getConfiguration: vi.fn(() => ({
      get: (_key: string, fallback: unknown) => fallback,
      inspect: () => undefined,
      update: vi.fn(async () => {}),
    })),
    fs: {
      readFile: vi.fn(async () => Buffer.from("")),
      writeFile: vi.fn(async () => {}),
      createDirectory: vi.fn(async () => {}),
    },
  };
  sidebar.context = { globalStorageUri: { fsPath: cwd }, subscriptions: [] };
  sidebar.terminalManager = { create: vi.fn(), disposeAll: vi.fn(), ownedBy: vi.fn(() => ({ create: vi.fn() })), releaseOwnedBy: vi.fn(() => 0) };
  sidebar.workspaceRoot = vi.fn(() => cwd);
  sidebar.sessionCwd = vi.fn((session: Session) => session.cwd || cwd);
  sidebar.locateProvider = vi.fn((provider: string) => `/bin/${provider}`);
  sidebar.providerDefaultForProject = vi.fn(() => "");
  sidebar.configForcesAutoApprove = vi.fn(() => false);
  sidebar.confirmRepoForcedAutoApprove = vi.fn(async () => true);
  sidebar.stopVoiceInput = vi.fn();
  sidebar.queueInFlightPlanCommentsOnExit = vi.fn();
  sidebar.warnOAuthShadowOnce = vi.fn();
  sidebar.cacheProviderModels = vi.fn(async () => {});
  sidebar.modelsForSession = vi.fn(() => []);
  sidebar.postSessionName = vi.fn();
  sidebar.postProviderState = vi.fn();
  sidebar.postSessionsList = vi.fn();
  sidebar.postRepoCatalog = vi.fn();
  sidebar.sendLocalRepoSessionsPreview = vi.fn();
  sidebar.setProviderNeedsLogin = vi.fn();
  sidebar.touch = vi.fn();
  sidebar.reapPool = vi.fn();
  sidebar.maybeFlushQueuedSends = vi.fn(async () => {});
  sidebar.emitContextUsage = vi.fn();
  sidebar.restoreUsage = vi.fn();
  sidebar.restorePersistedDraft = vi.fn();
  sidebar.sendRemoteSession = vi.fn();
  sidebar.sendRemoteClient = vi.fn();
  sidebar.sendRemoteHistorySnapshot = vi.fn();
  sidebar.mirrorToProjectsRail = vi.fn();
  sidebar.localizeHistoryMessage = (message: HostMsg) => message;
  sidebar.maybeUpdateCliOnUpgrade = vi.fn(async () => {});
  sidebar.maybePinBrokenCli = vi.fn(async () => {});
  sidebar.planModeCompatibility = vi.fn(async () => ({
    planModeAvailable: true,
    planModeVersionVerified: true,
    usedCache: true,
  }));
  sidebar.applyPlanModeCompatibility = vi.fn();
  sidebar.buildEnv = vi.fn(() => ({ ...process.env }));
  sidebar.usableProviders = vi.fn(() => ["grok", "codex"]);
  sidebar.view = { webview: { postMessage: vi.fn() } };
  return sidebar;
}

describe("autoName setter", () => {
  it("caps autoName even when the mutator writes a raw prompt", async () => {
    const sidebar = makeSidebar("/repo");
    await sidebar.updateSessionMeta(() => ({
      s1: { autoName: FAT_TITLE, customName: "keep me" },
    }));
    const stored = sidebar._memento[SESSION_META_KEY].s1;
    expect(stored.autoName).toBe(capAutoName(FAT_TITLE));
    expect(stored.autoName.length).toBeLessThanOrEqual(AUTO_NAME_MAX_CHARS);
    expect(stored.customName).toBe("keep me");
    expect(stored.autoName).not.toBe(FAT_TITLE);
  });
});

describe("sessionTitle write site", () => {
  it("stores a capped autoName from a long session title", async () => {
    expect(FAT_TITLE.length).toBeGreaterThan(AUTO_NAME_MAX_CHARS);
    const sidebar = makeSidebar("/repo");
    const client = await sidebar.startSession("resume-1", sidebar.focused);
    expect(client).toBeDefined();
    client.emit("sessionTitle", FAT_TITLE);
    await sidebar.sessionMetaWrites;
    const stored = sidebar._memento[SESSION_META_KEY]["resume-1"];
    expect(stored.autoName).toBe(capAutoName(FAT_TITLE));
    expect(stored.autoName.length).toBeLessThanOrEqual(AUTO_NAME_MAX_CHARS);
  });
});

describe("adapter history write site", () => {
  it("stores a capped autoName from a long adapter title", async () => {
    const sidebar = makeSidebar("/repo");
    adapterSessions = [{
      sessionId: "codex-1",
      title: FAT_TITLE,
      cwd: "/repo",
      // Recent: a row older than the history horizon is not stamped.
      updatedAt: Date.now(),
    }];
    await sidebar.refreshAdapterHistory("codex", "/repo");
    const stored = sidebar._memento[SESSION_META_KEY]["codex-1"];
    expect(stored.autoName).toBe(capAutoName(FAT_TITLE));
    expect(stored.autoName.length).toBeLessThanOrEqual(AUTO_NAME_MAX_CHARS);
    expect(stored.provider).toBe("codex");
  });
});

describe("live Grok titles and startup signals", () => {
  it("publishes every startup stage from the existing lifecycle and clears readiness", async () => {
    const sidebar = makeSidebar("/repo");
    sidebar.maybeUpdateCliOnUpgrade = async (_path: string, session: Session) => sidebar.setStartupStage(session, "updating", "1.0.41");
    await sidebar.startSession("resume-1", sidebar.focused);
    const frames = sidebar.view.webview.postMessage.mock.calls.map(([m]: [HostMsg]) => m);
    const stages = frames.filter((m: HostMsg) => m.type === "startupStatus").map((m: any) => m.stage);
    expect(stages).toEqual(["starting", ...(process.platform === "win32" ? ["updating"] : []),
      "starting", "starting", "opening", "loading", null]);
    expect(sidebar.focused.startup).toBeUndefined();
  });
  it("returns a locked conversation to idle when the always-approve warning is declined", async () => {
    const sidebar = makeSidebar("/repo");
    sidebar.confirmRepoForcedAutoApprove = vi.fn(async () => false);
    // A sign-out or connect path locks the conversation before starting it.
    sidebar.focused.priming = true;
    sidebar.emit(sidebar.focused, { type: "setBusy", value: true, locked: true });
    expect(sidebar.focused.startup?.stage).toBe("starting");
    expect(await sidebar.startSession(undefined, sidebar.focused)).toBeUndefined();
    const frames = sidebar.view.webview.postMessage.mock.calls.map(([m]: [HostMsg]) => m);
    expect(frames.filter((m: HostMsg) => m.type === "setBusy").at(-1)).toMatchObject({ value: false });
    expect(frames.filter((m: HostMsg) => m.type === "startupStatus").at(-1)).toMatchObject({ stage: null });
    expect(sidebar.focused.startup).toBeUndefined();
    // The callers that lock a conversation also set `priming`; a declined start clears it, or the next
    // Send would queue against a start that never comes.
    expect(sidebar.focused.priming).toBe(false);
  });
  it.each(["grok", "codex", "claude", "muse"] as const)("uses a known %s replay count and clears on teardown", (provider) => {
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused; session.provider = provider; session.activeSessionId = "counted";
    if (provider === "grok") sidebar.sessionCache.set("counted", { entry: { numMessages: 42 } });
    else sidebar.adapterHistory(provider).cache.set("/repo", [{ id: "counted", numMessages: 42 }]);
    sidebar.emit(session, { type: "setBusy", value: true, locked: true });
    sidebar.emit(session, { type: "historyReplay", active: true });
    expect(session.startup.messageCount).toBe(42);
    sidebar.detachClient(session);
    expect(session.startup).toBeUndefined();
  });
  it("stamps every live startup frame with a rising, clock-seeded seq", () => {
    const sidebar = makeSidebar("/repo");
    const frames: any[] = [];
    const emit = sidebar.emit.bind(sidebar);
    sidebar.emit = (session: Session, message: HostMsg) => { if (message.type === "startupStatus") frames.push(message); emit(session, message); };
    const before = Date.now();
    sidebar.setStartupStage(sidebar.focused, "starting");
    sidebar.setStartupStage(sidebar.focused, "opening");
    sidebar.setStartupStage(sidebar.focused, null);
    const seqs = frames.map((frame) => frame.seq);
    expect(seqs).toHaveLength(3);
    expect(seqs[0]).toBeGreaterThanOrEqual(before);
    expect(seqs[1]).toBeGreaterThan(seqs[0]);
    expect(seqs[2]).toBeGreaterThan(seqs[1]);
  });
  it("maps setup notifications only while Grok is opening", async () => {
    const sidebar = makeSidebar("/repo");
    const client = await sidebar.startSession("resume-1", sidebar.focused);
    sidebar.setStartupStage(sidebar.focused, "opening");
    client.emit("sessionSetup", { method: "session/new", phase: "auth", sessionId: null });
    expect(sidebar.focused.startup.detail).toBe("signing in");
    client.emit("sessionSetup", { method: "session/new", phase: "response_ready", sessionId: "resume-1" });
    expect(sidebar.focused.startup.detail).toBeUndefined();
    sidebar.setStartupStage(sidebar.focused, "loading");
    client.emit("sessionSetup", { method: "session/load", phase: "auth" });
    expect(sidebar.focused.startup.stage).toBe("loading");
    sidebar.setStartupStage(sidebar.focused, null);
    client.emit("sessionSetup", { method: "session/new", phase: "auth" });
    expect(sidebar.focused.startup).toBeUndefined();
  });
  it.each(["grok", "codex", "claude", "muse"] as const)("uses host stages for %s", async (provider) => {
    const sidebar = makeSidebar("/repo");
    sidebar.connectedProviders = sidebar.usableProviders = () => [provider];
    sidebar.focused.provider = provider;
    sidebar.emit(sidebar.focused, { type: "setBusy", value: true, locked: true });
    expect(sidebar.focused.startup.stage).toBe("starting");
    sidebar.emit(sidebar.focused, { type: "initialized", info: { provider } });
    expect(sidebar.focused.startup.stage).toBe("opening");
    sidebar.emit(sidebar.focused, { type: "exit", code: 1 });
    expect(sidebar.focused.startup).toBeUndefined();
  });
  it("refreshes live rail/header titles, with a manual name winning even over later agent renames", async () => {
    const sidebar = makeSidebar("/repo");
    const client = await sidebar.startSession("resume-1", sidebar.focused);
    sidebar.resolveLocalRepoTarget = () => ({ cwd: "/repo" });
    sidebar.postLocal = vi.fn();
    sidebar.postSessionName = (GrokSidebar.prototype as any).postSessionName.bind(sidebar);
    client.emit("sessionTitle", "Live Grok title");
    await sidebar.sessionMetaWrites; await Promise.resolve();
    expect(sidebar.postLocal).toHaveBeenLastCalledWith(expect.objectContaining({ type: "sessionName", name: "Live Grok title" }));
    expect(sidebar.sendRemoteSession).toHaveBeenLastCalledWith(sidebar.focused, expect.objectContaining({ type: "sessionName", name: "Live Grok title" }));
    const row = { id: "resume-1", displayName: "Old disk summary" };
    expect(sidebar.withLiveSessionTitle(row, {}).displayName).toBe("Live Grok title");
    expect(sidebar.sendLocalRepoSessionsPreview).toHaveBeenCalledWith("/repo");
    sidebar.renameSession("resume-1", "My name", "local");
    client.emit("sessionTitle", "Later Grok title");
    await sidebar.sessionMetaWrites; await Promise.resolve();
    const meta = sidebar._memento[SESSION_META_KEY];
    expect(meta["resume-1"].customName).toBe("My name");
    expect(sidebar.sessionDisplayName(sidebar.focused)).toBe("My name");
    expect(sidebar.withLiveSessionTitle(row, meta).displayName).toBe("My name");
    expect(sidebar.postLocal).toHaveBeenLastCalledWith(expect.objectContaining({ name: "My name" }));
    sidebar.renameSession("resume-1", "", "local");
    expect(sidebar.sessionDisplayName(sidebar.focused)).toBe("Later Grok title");
  });
});

describe("Grok rename on the shipped surfaces", () => {
  it.each([false, true])("updates the rail and header live (remote=%s)", async (remote) => {
    vi.stubEnv("GROK_HOME", process.cwd() + "/.verification/lane1-empty-title-history");
    const h = bootWebview({ remote, beforeScripts: (win) => {
      const rail = win.document.createElement("aside"); rail.id = "projects-rail"; win.document.body.appendChild(rail);
      const search = win.document.createElement("input"); search.id = "rail-search"; win.document.body.appendChild(search);
    } });
    try {
      const sidebar = makeSidebar("/repo");
      const client = await sidebar.startSession("resume-1", sidebar.focused);
      sidebar.focused.hasHistory = true;
      sidebar.authorizedSessionCwds = () => ["/repo"];
      sidebar.refreshWorktreeCache = async () => {};
      sidebar.sessionCwdsForRepo = () => ["/repo"];
      sidebar.annotateWorktreeLabels = () => {};
      sidebar.dotForId = () => "idle";
      sidebar.resolveLocalRepoTarget = () => ({ cwd: "/repo" });
      sidebar.postLocal = (m: HostMsg) => { if (!remote) dispatch(h.window, m); };
      sidebar.sendRemoteSession = (_s: Session, m: HostMsg) => { if (remote) dispatch(h.window, m); };
      sidebar.postSessionName = (GrokSidebar.prototype as any).postSessionName.bind(sidebar);
      sidebar.postSessionsList = () => dispatch(h.window, sidebar.buildGrokSessionsList("/repo"));
      dispatch(h.window, { type: "repos", entries: [{ cwd: "/repo", label: "repo", available: true, updatedAt: 1 }], selectedCwd: "/repo", activeCwd: "/repo" });
      const title = () => h.doc.getElementById(remote ? "session-head-title" : "session-name-label")?.textContent;
      const row = () => h.doc.querySelector('.rail-session[data-session-id="resume-1"] .rail-session-name')?.textContent;
      client.emit("sessionTitle", "Live Grok rename");
      await sidebar.sessionMetaWrites; await Promise.resolve();
      expect(title()).toBe("Live Grok rename"); expect(row()).toBe("Live Grok rename");
      sidebar.renameSession("resume-1", "Manual title", "local");
      client.emit("sessionTitle", "Another agent title");
      await sidebar.sessionMetaWrites; await Promise.resolve();
      expect(title()).toBe("Manual title"); expect(row()).toBe("Manual title");
    } finally {
      await h.window.happyDOM.abort(); vi.unstubAllEnvs();
    }
  });
});
