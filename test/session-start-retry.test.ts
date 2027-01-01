/**
 * Bounded spawn retry in startSession: a transient plain failure after an
 * update must not paint "Failed to start …" on a brand-new empty session.
 * Auth still surfaces immediately; only the last of 3 plain attempts emits.
 */
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { RemoteClientState } from "../src/remote-client-state";
import { beginTurn, endTurn, Session, sessionUiSnapshot } from "../src/session";
import { makeExplicitChip } from "../src/chips";
import type { HostMsg } from "../src/protocol";
import { CLOUD_ENVIRONMENT_ENV } from "../src/remote-frames";
import { bootWebview, click, dispatch, press, pickerPage } from "./webview-harness";
import * as agyLifecycle from "../src/agy-cli-lifecycle";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { tmpdir } from "node:os";
import { DEEPSEEK_COLD_REOPEN } from "../src/deepseek-backend";

const platformDescriptor = Object.getOwnPropertyDescriptor(process, "platform")!;
beforeEach(() => Object.defineProperty(process, "platform", { value: "linux" }));
afterEach(() => Object.defineProperty(process, "platform", platformDescriptor));

const startControl = {
  failuresRemaining: 0,
  failWith: "Internal error",
  starts: 0,
  disposes: 0,
  loadFailuresRemaining: 0,
  loadFailWith: "Internal error",
  exitDuringNewSessionRemaining: 0,
  efforts: [] as Array<string | undefined>,
  museMode: undefined as string | undefined,
  museAutoReviewOffered: false,
  musePostures: [] as any[],
  museRefusesFullAccess: false,
  museFailsAfterReplay: false,
  catalogs: {} as Record<string, { modelId: string; name: string }[]>,
  startWait: undefined as Promise<void> | undefined,
  startupAuths: [] as unknown[],
  explicitAuth: [] as string[],
  startEnvs: [] as Array<NodeJS.ProcessEnv | undefined>,
  setModes: [] as string[],
  worktreeOf: [] as unknown[],
  claudeAutoUnsupported: false,
  agyPrograms: [] as string[],
  agyCliNeedsLogin: false,
  agyCliInitialMode: "agent",
  // The modes agy 1.5.19 offers (test/fixtures/smoke-agy-1519.json).
  agyCliModes: ["default", "accept-edits", "auto", "plan"],
};

vi.mock("../src/acp", async (importOriginal) => {
  const { EventEmitter } = await import("node:events");
  const actual = await importOriginal<typeof import("../src/acp")>();
  class FakeAcpClient extends EventEmitter {
    prompt = vi.fn(async (_blocks: unknown) => ({}));
    supportsTurnFork() { return false; }
    setHumanWaitActive = vi.fn();
    provider: "grok" | "codex" | "claude" | "muse" | "agy";
    pickerModes?: string[];
    nativeApprovalModes = false;
    respondPermission = vi.fn(() => true);
    currentModeId?: string;
    usesClientPlanGate = false;
    sessionId: string | undefined;
    availableModels: { modelId: string; name: string }[] = [];
    currentModelId = "fake-model";
    fsRead?: unknown;
    fsWrite?: unknown;
    terminal?: unknown;
    constructor(private opts: { log: (msg: string) => void; effort?: string; backend?: any; startupAuth?: unknown; env?: NodeJS.ProcessEnv; cliPath: string; cwd: string }) {
      super();
      startControl.startupAuths.push(opts.startupAuth);
      startControl.worktreeOf.push((opts as any).worktreeOf);
      startControl.startEnvs.push(opts.env);
      this.provider = opts.backend?.provider ?? "grok";
      this.availableModels = startControl.catalogs[this.provider] ?? [];
      this.currentModelId = this.availableModels[0]?.modelId ?? "fake-model";
      startControl.efforts.push(opts.effort);
      if (this.provider === "muse") startControl.musePostures.push(JSON.parse(opts.backend.spawn({ cliPath: "/fake/muse", cwd: "/repo", env: {} }).env.GROK_MUSE_POSTURE));
    }
    async start(): Promise<void> {
      await startControl.startWait;
      startControl.starts += 1;
      if (this.provider === "agy") {
        const args = this.opts.backend.spawn({ cliPath: this.opts.cliPath, env: this.opts.env, cwd: this.opts.cwd }).args;
        startControl.agyPrograms.push(args.includes("antigravity-acp") ? "server" : "cli");
      }
      if (startControl.failuresRemaining > 0) {
        startControl.failuresRemaining -= 1;
        throw new Error(startControl.failWith);
      }
      this.emit("initialized", { protocolVersion: 1, serverInfo: { version: "0.2.117" },
        ...(this.provider === "muse" && startControl.museAutoReviewOffered ? { _meta: { museAutoReview: true } } : {}) });
    }
    async authenticate(method: string) {
      startControl.explicitAuth.push(method);
      if (startControl.agyCliNeedsLogin) throw Object.assign(new Error("Authentication required"), { code: -32000 });
    }
    async newSession(): Promise<{ sessionId: string }> {
      if (this.provider === "agy") {
        this.opts.backend.normalizeSessionResponse({ configOptions: [{ id: "mode", currentValue: "default",
          options: startControl.agyCliModes.map(value => ({ name: value, value })) }] });
        this.pickerModes = this.opts.backend.pickerModes;
        this.nativeApprovalModes = this.opts.backend.nativeApprovalModes;
        this.currentModeId = startControl.agyCliInitialMode;
        this.emit("modeChanged", this.currentModeId);
      }
      // A process death mid-startup: the exit event fires while startSession
      // is still awaiting a step that will SUCCEED (the swallowed-error class).
      if (startControl.exitDuringNewSessionRemaining > 0) {
        startControl.exitDuringNewSessionRemaining -= 1;
        this.emit("exit", 0);
      }
      this.sessionId = "new-session";
      if (this.provider === "muse") {
        const posture = startControl.musePostures.at(-1);
        this.currentModeId = startControl.museMode ?? (posture.mode === "autoReview" && !startControl.museAutoReviewOffered
          ? posture.autoReviewFallback : posture.mode);
        this.emit("modeChanged", this.currentModeId);
      }
      this.emit("session", { sessionId: this.sessionId });
      return { sessionId: this.sessionId };
    }
    async loadSession(sessionId: string): Promise<{ sessionId: string }> {
      if (startControl.loadFailuresRemaining > 0) {
        startControl.loadFailuresRemaining -= 1;
        throw new Error(startControl.loadFailWith);
      }
      this.sessionId = sessionId;
      if (this.provider === "codex") this.currentReasoningEffort = "low";
      if (this.provider === "muse") {
        this.currentModeId = startControl.museMode ?? "agent";
        this.emit("modeChanged", this.currentModeId);
      }
      if (startControl.museFailsAfterReplay) throw new Error("On request requires the shell sandbox");
      if (sessionId === "tagged-history") this.emit("messageChunk", "Prior answer");
      this.emit("session", { sessionId });
      this.emit("sessionLoaded", { sessionId });
      return { sessionId };
    }
    async dispose(): Promise<void> {
      startControl.disposes += 1;
    }
    async deleteSession(): Promise<void> {}
    currentReasoningEffort?: string;
    currentModelSupportsEffort() { return this.provider === "codex"; }
    async setReasoningEffort(level: string) { this.currentReasoningEffort = level; return true; }
    async setModel(id: string, effort?: string) {
      if (id === "retired") throw new Error("Unknown model");
      if (id === "refused") return;
      this.currentModelId = id;
      this.currentReasoningEffort = effort;
    }
    async setMode(mode: string): Promise<void> {
      startControl.setModes.push(`${this.provider}:${mode}`);
      if (this.provider === "agy" && this.pickerModes) {
        const native = this.opts.backend.setMode(this.sessionId, mode).params.value;
        this.currentModeId = ({ default: "agent", "accept-edits": "acceptEdits" } as Record<string, string>)[native] ?? native;
        this.emit("modeChanged", this.currentModeId);
      }
      if (this.provider === "muse" && mode === "yolo" && startControl.museRefusesFullAccess) {
        throw new Error("approval mode allowAll was not accepted");
      }
      if (this.provider === "muse") { this.currentModeId = mode; this.emit("modeChanged", mode); }
      if (this.provider === "claude" && mode === "auto") {
        // claude-agent-acp 0.76.0, a model without Auto: it switches to Accept
        // edits and says so, then the RPC resolves and AcpClient reports the
        // mode it asked for.
        if (startControl.claudeAutoUnsupported) this.emit("modeChanged", "acceptEdits");
        this.emit("modeChanged", "auto");
      } else if (this.provider === "claude") {
        this.emit("modeChanged", mode);
      }
    }
    supportsInterject(): boolean { return this.provider === "grok"; }
    isCredentialError(error?: unknown): boolean {
      return /auth|unauthor|401|api[_\s-]?key|credential|sign.?in/i.test(String(error ?? startControl.failWith));
    }
  }
  return { ...actual, AcpClient: FakeAcpClient };
});

import { GrokSidebar } from "../src/sidebar";
import { ChatMentionTargets } from "../src/chat-mentions";
import { AgentSessionDirectory } from "../src/agent-session-directory";

function makeSidebar(cwd: string): any {
  const sidebar = Object.create(GrokSidebar.prototype) as any;
  sidebar.pendingTurnDiffCaptures = new WeakSet();
  const memento: Record<string, unknown> = {};
  sidebar.providerConnectionState = { grok: true, codex: false };
  sidebar.providerConnections = vi.fn(() => sidebar.providerConnectionState);
  sidebar.connectedProviders = vi.fn(() => ["grok"]);
  sidebar.providerNeedsLogin = {};
  sidebar.providerCliVersions = {};
  sidebar.remoteClients = new RemoteClientState<Session>(cwd);
  sidebar.pool = new Set<Session>();
  sidebar.focused = new Session();
  sidebar.focused.provider = "grok";
  sidebar.focused.cwd = cwd;
  sidebar.sessionMetaWrites = Promise.resolve();
  sidebar.sessionCache = new Map();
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
  sidebar.host = {
    canSwitchWorkspaceFolder: false,
    append: vi.fn(),
    appendLine: vi.fn(),
    showInformationMessage: vi.fn(async () => undefined),
    showWarningMessage: vi.fn(async () => undefined),
    showErrorMessage: vi.fn(async () => undefined),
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
  sidebar.locateProvider = vi.fn(() => "grok");
  sidebar.installedAgyCli = vi.fn(() => sidebar.agyCliLookup?.path);
  sidebar.agyGoogleAvailable = vi.fn(async () => false);
  sidebar.agyGoogleAuthenticated = {};
  sidebar.providerDefaultForProject = vi.fn(() => "");
  sidebar.configForcesAutoApprove = vi.fn(() => false);
  sidebar.confirmRepoForcedAutoApprove = vi.fn(async () => true);
  sidebar.stopVoiceInput = vi.fn();
  sidebar.queueInFlightPlanCommentsOnExit = vi.fn();
  sidebar.warnOAuthShadowOnce = vi.fn();
  sidebar.cacheProviderModels = vi.fn(async () => {});
  sidebar.modelsForSession = vi.fn(() => []);
  sidebar.updateSessionMeta = vi.fn(async () => {});
  sidebar.postSessionName = vi.fn();
  sidebar.postProviderState = vi.fn();
  sidebar.postSessionsList = vi.fn();
  sidebar.postRepoCatalog = vi.fn();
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
  sidebar.setProviderNeedsLogin = vi.fn();
  sidebar.buildEnv = vi.fn(() => ({ ...process.env }));
  sidebar.posted = [] as HostMsg[];
  sidebar.view = { webview: { postMessage: (message: HostMsg) => sidebar.posted.push(message) } };
  return sidebar;
}

function startErrors(sidebar: any): HostMsg[] {
  return sidebar.posted.filter(
    (message: HostMsg) => message.type === "error" && String(message.text).startsWith("Failed to start"),
  );
}

function onboardings(sidebar: any): HostMsg[] {
  return sidebar.posted.filter((message: HostMsg) => message.type === "onboarding");
}

describe("startSession bounded spawn retry", () => {
  it.each(["codex", "muse", "claude"] as const)("forwards %s's agent message IDs independently of fork support", async provider => {
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused as Session;
    session.provider = provider;
    sidebar.providerConnectionState = { [provider]: true };
    sidebar.connectedProviders = vi.fn(() => [provider]);
    const client = await sidebar.startSession(undefined, session);
    expect(client).toBeDefined();
    client.supportsTurnFork = () => false;
    client.emit("messageChunk", "First", undefined, "one");
    client.emit("messageChunk", "Second", undefined, "two");
    expect(session.buffer.filter(msg => msg.type === "messageChunk")).toEqual([
      { type: "messageChunk", text: "First", agentMessageId: "one" },
      { type: "messageChunk", text: "Second", agentMessageId: "two" },
    ]);
  });
  it.each([false, true])("keeps the ordinary queue through Stop, CLI exit and navigation (remote=%s)", async remote => {
    const sidebar = makeSidebar("/repo");
    const session: Session = sidebar.focused;
    const client = await sidebar.startSession(undefined, session);
    const id = session.activeSessionId!;
    const other = new Session();
    other.cwd = "/repo";
    await sidebar.startSession("other", other);
    client.cancel = vi.fn();
    sidebar.armCancelRecovery = vi.fn();
    sidebar.refreshImplicitChip = () => sidebar.postChips(session);
    sidebar.setStatus = (s: Session, status: Session["status"]) => { s.status = status; };
    sidebar.stopSplitSidebarVoice = sidebar.postMode = vi.fn();
    sidebar.openManagedWorktreeWindow = sidebar.noticeMissingDesktopWorktree = vi.fn(async () => false);
    sidebar.remoteVoice = new Map();
    sidebar.sessionLoadReservations = new Map();
    sidebar.worktreeCache = [];
    sidebar.reportRemoteMessage = sidebar.retainUploadedFilesForSession = vi.fn();
    sidebar.authorizedSessionCwds = () => ["/repo"];
    sidebar.isAuthorizedCwd = (cwd: string) => cwd === "/repo";
    sidebar.buildSessionsList = (_cwd: string, _params: unknown, activeId: string) =>
      ({ type: "sessions", entries: [], activeId, dots: {} });
    const request = (msg: unknown) => remote
      ? sidebar.onMessage(msg, "remote", "viewer") : sidebar.onMessage(msg, "local");
    const h = bootWebview({ remote });
    try {
      const frames: HostMsg[] = [];
      const post = (msg: HostMsg) => { frames.push(msg); dispatch(h.window, msg); };
      if (remote) {
        sidebar.focused = other;
        sidebar.remoteClients.ready("viewer");
        sidebar.remoteClients.select("viewer", "/repo");
        sidebar.remoteClients.setActive("viewer", session);
        delete sidebar.sendRemoteSession;
        delete sidebar.sendRemoteClient;
        delete sidebar.sendRemoteHistorySnapshot;
        sidebar.uplink = { broadcastTo: (ids: string[], msg: HostMsg) => {
          expect(ids).toEqual(["viewer"]);
          post(msg);
        } };
        sidebar.findRemoteResumeTarget = (_: string, key: string) => key === "other"
          ? { kind: "live", selectedCwd: "/repo", session: other }
          : { kind: "disk", provider: "grok", selectedCwd: "/repo", actualCwd: "/repo" };
      } else sidebar.view.webview.postMessage = post;
      const open = (key: string) => remote
        ? sidebar.openRemoteSessionReserved("viewer", key, { token: Symbol() })
        : sidebar.openSessionReserved(key);
      const active = () => remote ? sidebar.remoteClients.active("viewer") : sidebar.focused;
      dispatch(h.window, { type: "session", sessionId: id, models: [] });
      dispatch(h.window, { type: "agentStart" });
      const token = beginTurn(session);
      const chip = makeExplicitChip("/repo/a.ts", "a.ts");
      session.chips = [chip];
      await request({ type: "queueSend", text: "keep me", chips: [chip] });
      const original = session.queuedSends;
      const snapshot = frames.find(m => m.type === "queuedSends");
      await request({ type: "cancel" });
      endTurn(session, token);
      client.emit("exit", 1);
      expect(session.client).toBeUndefined();
      expect(h.doc.querySelector(".queued-text")?.textContent).toBe("keep me");
      await open("other");
      expect(active()).toBe(other);
      expect(h.doc.querySelector(".msg.queued")).toBeNull();
      expect([...sidebar.pool].some((s: Session) => s.activeSessionId === id && s.queuedSends.length),
        "exited conversation lost its queued text on switch").toBe(true);
      await open(id);
      expect(active()).toBe(session);
      expect(session.queuedSends).toBe(original);
      expect(original).toEqual([{ text: "keep me", chips: [chip], ...(remote ? { legacy: true } : {}) }]);
      expect(sidebar.queuedSendReadyText(session)).toBeUndefined();
      expect(frames.some(m => m.type === "submitQueuedSend" || m.type === "restoreComposer")).toBe(false);
      expect(h.doc.querySelectorAll(".msg.queued")).toHaveLength(1);
      click(h.window, h.doc.querySelector(".queued-text")!);
      expect((h.doc.getElementById("input") as HTMLTextAreaElement).value).toBe("keep me");
      const clear = h.posted.filter(m => m.type === "clearQueuedSends");
      expect(snapshot?.queueId).toBeTruthy();
      expect(clear).toEqual([{ type: "clearQueuedSends", restore: true, queueId: snapshot?.queueId }]);
      await request(clear[0]);
      expect(session.chips).toEqual([chip]);
      expect(h.doc.getElementById("attachments")?.textContent).toContain("a.ts");
      expect(session.queuedSends).toEqual([]);
      expect(other.queuedSends).toEqual([]);
      expect(h.doc.querySelector(".msg.queued")).toBeNull();
    } finally {
      h.window.close();
    }
  });

  it.each(["error", "exit"])("does not auto-submit pending work after %s", async kind => {
    const sidebar = makeSidebar("/repo");
    const session: Session = sidebar.focused;
    const client = await sidebar.startSession(undefined, session);
    const turn = beginTurn(session);
    session.status = "working";
    sidebar.showDeskTurnAlert = vi.fn();
    sidebar.setStatus = (s: Session, status: Session["status"]) => { s.status = status; };
    sidebar.refreshImplicitChip = vi.fn();
    await sidebar.onMessage({ type: "queueSend", text: "unsent" }, "local");
    endTurn(session, turn);
    session.status = "error";
    if (kind === "exit") client.emit("exit", 1);
    else sidebar.noteLiveTurnEnded(session, turn, "error");
    expect(session.queuedSends).toEqual([{ text: "unsent", chips: [] }]);
    expect(sidebar.queuedSendReadyText(session)).toBeUndefined();
    expect(sidebar.posted).toContainEqual(expect.objectContaining({
      type: "queuedSends", items: ["unsent"], paused: true,
    }));
  });

  it.each([true, false])("recovers a dispatched correction once on real client exit (queued=%s)", async queued => {
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused;
    const client = await sidebar.startSession(undefined, session);
    const h = bootWebview({ remote: true, beforeScripts(win) {
      (win as any).afkpilotHostLink = { reachable: true, phase: "up", since: Date.now(), restored: true, connection: 1 };
    } });
    try {
      sidebar.remoteClients.ready("viewer");
      sidebar.remoteClients.setActive("viewer", session);
      sidebar.sendRemoteSession = (_: Session, msg: HostMsg) => dispatch(h.window, msg);
      sidebar.sendRemoteClient = (_: string, msg: HostMsg) => dispatch(h.window, msg);
      sidebar.retainUploadedFilesForSession = vi.fn();
      sidebar.refreshImplicitChip = () => sidebar.postChips(session);
      sidebar.reportRequester = vi.fn();
      sidebar.showDeskTurnAlert = vi.fn();
      sidebar.setStatus = (s: Session, status: Session["status"]) => { s.status = status; };
      session.status = "working";
      beginTurn(session);
      const chip = makeExplicitChip("/a.ts", "a.ts");
      session.chips = [chip];
      dispatch(h.window, { type: "initialState", cwd: "/repo", steerByDefault: !queued,
        capabilities: { remoteSteering: true, queueSendChips: true } });
      dispatch(h.window, { type: "session", sessionId: client.sessionId, models: [] });
      dispatch(h.window, { type: "sessionName", sessionId: client.sessionId, name: "test", cwd: "/repo" });
      dispatch(h.window, { type: "commandsUpdate", commands: [], steeringOwner: "grok" });
      dispatch(h.window, { type: "agentStart" });
      dispatch(h.window, { type: "chips", chips: [chip] });
      const input = h.doc.getElementById("input") as HTMLTextAreaElement;
      input.value = "keep";
      click(h.window, h.doc.getElementById("send-btn")!);
      if (queued) {
        await sidebar.onMessage(h.posted.find(m => m.type === "queueSend"), "remote", "viewer");
        press(h.window, h.doc.querySelector(".queued-steer")!);
      }
      const steer = h.posted.find(m => m.type === "steerSend")!;
      expect(steer).toMatchObject({ text: "keep", chips: [chip] });
      expect(!!steer.fromQueue).toBe(queued);
      input.value = "later";
      client.availableCommands = [];
      let reject!: (error: Error) => void;
      client.interject = vi.fn((_text, _accept, _content, dispatched) => {
        dispatched();
        return new Promise((_resolve, fail) => { reject = fail; });
      });
      const pending = sidebar.onMessage(steer, "remote", "viewer");
      await vi.waitFor(() => expect(client.interject).toHaveBeenCalledOnce());
      reject(new Error("transport closed"));
      client.emit("exit", 1);
      await pending;
      expect(!!session.client).toBe(false);
      expect(session.queuedSends).toEqual([]);
      expect(input.value).toBe("later\n\nkeep");
      expect(h.doc.querySelectorAll("#attachments > *")).toHaveLength(1);
      expect(h.doc.getElementById("attachments")?.textContent).toContain("a.ts");
      expect(h.doc.querySelector(".user[data-steer]")).toBeNull();
      expect(session.buffer.some((m: HostMsg) => m.type === "userMessage" || m.type === "restoreComposer")).toBe(false);
      expect(sidebar.posted.some((m: HostMsg) => m.type === "restoreComposer")).toBe(false);
      expect(sidebar.reportRequester).toHaveBeenCalledWith(expect.objectContaining({ clientId: "viewer" }),
        "warning", expect.stringContaining("could not confirm delivery"));
    } finally {
      h.window.close();
    }
  });

  it.each(["replacement", "detach", "Stop"])("retires DeepSeek permissions on %s before a new client reuses their ids", async cause => {
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused;
    session.provider = "deepseek";
    sidebar.connectedProviders = sidebar.usableProviders = () => ["deepseek"];
    sidebar.providerConnectionState = { deepseek: true };
    sidebar.deepseekOffered = () => true;
    sidebar.deepseekCredential = async () => ({ key: "test-key", source: "saved" });
    const h = bootWebview();
    dispatch(h.window, { type: "providerState", providers: [{ id: "deepseek", connected: true }] });
    sidebar.view.webview.postMessage = (message: HostMsg) => dispatch(h.window, message);
    const first = await sidebar.startSession(undefined, session);
    session.autoApprove = false;
    const request = (id: number, command: string) => ({ id, toolCall: { toolCallId: command, title: "pwsh", kind: "other", rawInput: { command } },
      options: [{ optionId: "allow", kind: "allow_once", name: "Allow once" }, { optionId: "reject", kind: "reject_once", name: "Reject" }] });
    first.emit("permissionRequest", request(0, "echo X"));
    first.emit("permissionRequest", request(1, "echo another old request"));
    expect(session.pendingPermissions.size).toBe(2);
    expect(h.doc.querySelectorAll(".permission .card-actions")).toHaveLength(2);
    if (cause === "detach") sidebar.detachClient(session);
    if (cause === "Stop") {
      first.cancel = vi.fn(async () => {});
      await sidebar.onMessage({ type: "cancel" }, "local");
    }
    const replacement = await sidebar.startSession("new-session", session, "replace");
    expect(replacement).toBeDefined();
    expect(replacement).not.toBe(first);
    expect(session.pendingPermissions.size).toBe(0);
    for (const requestId of [0, 1]) expect(session.buffer).toContainEqual({ type: "permissionResolved", requestId, outcome: "closed" });
    expect(h.doc.querySelectorAll(".permission .card-actions")).toHaveLength(0);
    expect(h.doc.querySelectorAll(".perm-closed")).toHaveLength(2);
    session.autoApprove = false;
    replacement.emit("permissionRequest", request(0, "echo Y"));
    // Refocus replays the held transcript, then updates the new request's buttons.
    dispatch(h.window, { type: "clearMessages" });
    for (const message of session.buffer) dispatch(h.window, message);
    for (const message of sessionUiSnapshot(session, "agent")) dispatch(h.window, message);
    expect(h.doc.querySelectorAll(".perm-closed")).toHaveLength(2);
    expect(h.doc.querySelectorAll(".permission .card-actions")).toHaveLength(1);
    const live = h.doc.querySelector(".permission:not(.perm-resolved)")!;
    expect(live.textContent).toContain("echo Y");
    expect(h.doc.querySelectorAll(".perm-resolved button")).toHaveLength(0);
    click(h.window, live.querySelector("button.primary"));
    expect(h.posted.filter(message => message.type === "permissionAnswer")).toEqual([
      { type: "permissionAnswer", sessionId: "new-session", requestId: 0, optionId: "allow" },
    ]);
  });

  it.each(["re-key", "crash", "unsettled Stop", "path change"])("keeps DeepSeek's held transcript on %s without replay", async cause => {
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused;
    session.provider = "deepseek";
    sidebar.connectedProviders = sidebar.usableProviders = () => ["deepseek"];
    sidebar.providerConnectionState = { deepseek: true };
    sidebar.deepseekOffered = () => true;
    sidebar.deepseekCredential = async () => ({ key: "test-key", source: "saved" });
    const first = await sidebar.startSession(undefined, session);
    expect(first).toBeDefined();
    sidebar.emit(session, { type: "userMessage", text: "Keep my failed message" });
    sidebar.emit(session, { type: "agentError", text: "DeepSeek rejected the key" });
    session.userMessageCount = 1;
    session.hasHistory = true;
    const held = [...session.buffer];
    if (cause !== "unsettled Stop") session.client = undefined;
    else session.turnToken = {}; // replacement must also clear a wedged turn
    if (cause === "crash") {
      startControl.failuresRemaining = 1;
      startControl.failWith = "401 Invalid API key";
      expect(await sidebar.startSession("new-session", session, "replace")).toBeUndefined();
      expect(session.activeSessionId).toBe("new-session");
      expect(session.buffer.slice(0, held.length)).toEqual(held);
    }
    sidebar.posted.length = 0;
    const resumed = await sidebar.startSession("new-session", session, "replace");
    expect(resumed).toBeDefined();
    expect(resumed).not.toBe(first);
    expect(startErrors(sidebar)).toEqual([]);
    expect(session.buffer.slice(0, held.length)).toEqual(held);
    expect(session.buffer).toContainEqual({ type: "userMessage", text: "Keep my failed message", timestampMs: expect.any(Number) });
    expect(session.userMessageCount).toBe(1);
    expect(session.hasHistory).toBe(true);
    expect(session.turnToken).toBeUndefined();
    expect(sidebar.posted.some((m: HostMsg) => m.type === "clearMessages" || m.type === "historyReplay" || m.type === "planNotice")).toBe(false);
  });

  it("marks only a cold DeepSeek resume as missing its transcript, and keeps its harness locked", async () => {
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused;
    session.provider = "deepseek";
    session.activeSessionId = "cold-session"; // reservation is not a held transcript
    sidebar.connectedProviders = sidebar.usableProviders = () => ["deepseek"];
    sidebar.providerConnectionState = { deepseek: true };
    sidebar.deepseekOffered = () => true;
    sidebar.deepseekCredential = async () => ({ key: "test-key", source: "saved" });
    expect(await sidebar.startSession("cold-session", session, "replace")).toBeDefined();
    expect(startErrors(sidebar)).toEqual([]);
    expect(sidebar.posted).toContainEqual({ type: "clearMessages", resumeId: "cold-session" });
    expect(sidebar.posted.filter((m: HostMsg) => m.type === "planNotice")).toHaveLength(1);
    expect(session.hasHistory).toBe(true);
  });

  it("keeps an untouched warm DeepSeek conversation unlocked after restarting", async () => {
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused;
    session.provider = "deepseek";
    sidebar.connectedProviders = sidebar.usableProviders = () => ["deepseek"];
    sidebar.providerConnectionState = { deepseek: true };
    sidebar.deepseekOffered = () => true;
    sidebar.deepseekCredential = async () => ({ key: "test-key", source: "saved" });
    expect(await sidebar.startSession(undefined, session)).toBeDefined();
    expect(await sidebar.startSession("new-session", session, "replace")).toBeDefined();
    expect(startErrors(sidebar)).toEqual([]);
    expect(session.hasHistory).toBe(false);
    expect(session.userMessageCount).toBe(0);
    expect(session.titleGenerated).toBe(false);
  });

  it.each(["history", "missing", "corrupt", "torn-header", "unknown-version", "torn-tail"] as const)(
    "opens DeepSeek from a cold %s record, then keeps the held buffer on replacement", async kind => {
      const storage = await fs.mkdtemp(path.join(tmpdir(), "deepseek-host-reopen-"));
      try {
        const sidebar = makeSidebar("/fixture");
        sidebar.context.globalStorageUri.fsPath = storage;
        const session: Session = sidebar.focused;
        const id = "synthetic-minimal";
        session.provider = "deepseek";
        session.activeSessionId = id;
        sidebar.connectedProviders = sidebar.usableProviders = () => ["deepseek"];
        sidebar.providerConnectionState = { deepseek: true };
        sidebar.deepseekOffered = () => true;
        sidebar.deepseekCredential = async () => ({ key: "test-key", source: "saved" });
        sidebar.postLocal = (frame: HostMsg) => sidebar.posted.push(frame);
        sidebar.postDesktopMainDraftScope = vi.fn();
        sidebar.resolveLocalRepoTarget = () => undefined;
        sidebar.postSessionName = (target: Session) => GrokSidebar.prototype["postSessionName"].call(sidebar, target, "Synthetic history");
        await sidebar.state.update("grok.sessionMeta", { [id]: { provider: "deepseek", deepseekHarness: "minimal" } });
        const fixture = await fs.readFile(path.join(__dirname, "fixtures/deepseek-minimal.v4.jsonl"), "utf8");
        let contents = fixture;
        if (kind === "corrupt") contents = fixture.replace(/\n[^\n]+\n/, "\ninvalid\n");
        if (kind === "torn-header") contents = '{"type":"sess';
        if (kind === "unknown-version") contents = fixture.replace('"version":4', '"version":42');
        if (kind === "torn-tail") contents = fixture.trimEnd().split("\n").slice(0, -1).join("\n") + '\n{"type":"turn/end"';
        if (kind !== "missing") {
          const dir = path.join(storage, "deepseek-home", "minimal", "sessions", "--fixture--", id);
          await fs.mkdir(dir, { recursive: true });
          await fs.writeFile(path.join(dir, "session.v4.jsonl"), contents);
        }
        expect(await sidebar.startSession(id, session, "replace")).toBeDefined();
        const restored = kind === "history" || kind === "torn-tail";
        const notices = () => session.buffer.filter(frame => frame.type === "planNotice" && frame.text === DEEPSEEK_COLD_REOPEN);
        const user = () => session.buffer.filter(frame => frame.type === "userMessageChunk");
        expect(session.deepseekHarness).toBe("minimal");
        expect(session.hasHistory).toBe(true);
        expect(user()).toHaveLength(restored ? 1 : 0);
        expect(notices()).toHaveLength(restored ? 0 : 1);
        expect(session.userMessageCount).toBe(restored ? 1 : 0);
        const name = sidebar.posted.filter((frame: HostMsg) => frame.type === "sessionName").at(-1);
        expect(name?.turnForkSupported).toBe(restored ? true : undefined);
        if (restored) {
          expect(session.buffer).toContainEqual(expect.objectContaining({ type: "messageChunk", text: "Synthetic reply." }));
          expect(session.forkPoints.observed.size).toBe(kind === "history" ? 1 : 0);
        }
        const held = [...session.buffer];
        expect(await sidebar.startSession(id, session, "replace")).toBeDefined();
        expect(session.buffer.slice(0, held.length)).toEqual(held);
        expect(user()).toHaveLength(restored ? 1 : 0);
        expect(notices()).toHaveLength(restored ? 0 : 1);
        expect(session.forkPoints.observed.size).toBe(kind === "history" ? 1 : 0);
      } finally { await fs.rm(storage, { recursive: true, force: true }); }
    },
  );

  it("reopens a named, unsent DeepSeek fork with its pending handoff and a locked harness", async () => {
    const storage = await fs.mkdtemp(path.join(tmpdir(), "deepseek-unsent-fork-"));
    try {
      const sidebar = makeSidebar("/fixture");
      sidebar.context.globalStorageUri.fsPath = storage;
      const session: Session = sidebar.focused;
      const id = "synthetic-minimal";
      session.provider = "deepseek";
      sidebar.connectedProviders = sidebar.usableProviders = () => ["deepseek"];
      sidebar.providerConnectionState = { deepseek: true };
      sidebar.deepseekOffered = () => true;
      sidebar.deepseekCredential = async () => ({ key: "test-key", source: "saved" });
      await sidebar.state.update("grok.sessionMeta", { [id]: { provider: "deepseek", deepseekHarness: "minimal",
        customName: "(Fork) Source", promptHandoff: "Pending private context" } });
      const fixture = await fs.readFile(path.join(__dirname, "fixtures/deepseek-minimal.v4.jsonl"), "utf8");
      const folder = path.join(storage, "deepseek-home", "minimal", "sessions", "--fixture--", id);
      await fs.mkdir(folder, { recursive: true });
      await fs.writeFile(path.join(folder, "session.v4.jsonl"), fixture.split("\n")[0] + "\n");
      expect(await sidebar.startSession(id, session, "replace")).toBeDefined();
      expect(session.hasHistory).toBe(false);
      expect(session.deepseekHandoffPending).toBe(true);
      expect(session.buffer.some(frame => frame.type === "planNotice" && frame.text === DEEPSEEK_COLD_REOPEN)).toBe(false);
      expect(sidebar.state.get("grok.sessionMeta")[id].promptHandoff).toBe("Pending private context");
      expect(sessionUiSnapshot(session, "agent").find(frame => frame.type === "modeChanged")).toMatchObject({ deepseekHarnessLocked: true });
    } finally { await fs.rm(storage, { recursive: true, force: true }); }
  });

  it.each(["agent", "onRequest", "yolo"])("a new cohort keeps Muse's remembered %s above the shared preference", async mode => {
    const sidebar = makeSidebar("/repo");
    sidebar.defaultModeCohort = "new";
    const session = sidebar.focused;
    session.provider = "muse";
    sidebar.connectedProviders = () => ["muse"];
    sidebar.usableProviders = () => ["muse"];
    sidebar.providerConnectionState = { muse: true };
    sidebar.host.getConfiguration = () => ({ get: (key: string, fallback: unknown) => key === "defaultMode" ? "yolo" : fallback });
    await sidebar.state.update("grok.defaultMuseMode", mode);
    await sidebar.startSession(undefined, session);
    expect(startControl.musePostures.at(-1).mode).toBe(mode);
  });
  it.each([
    ["win32", false, "existing", true, "autoReview"],
    ["win32", false, "new", false, "yolo"],
    ["linux", true, "new", true, "autoReview"],
    ["linux", true, "existing", false, "agent"],
    ["darwin", false, "new", true, "yolo"],
    ["linux", false, "existing", true, "agent"],
  ] as const)("launches Muse on %s (cloud %s, cohort %s, offered %s) in %s", async (platform, cloud, cohort, offered, mode) => {
    Object.defineProperty(process, "platform", { value: platform });
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, cloud ? "1" : "");
    startControl.museAutoReviewOffered = offered;
    const sidebar = makeSidebar("/repo");
    sidebar.defaultModeCohort = cohort;
    sidebar.focused.provider = "muse";
    sidebar.connectedProviders = sidebar.usableProviders = () => ["muse"];
    sidebar.providerConnectionState = { muse: true };
    sidebar.locateProvider = (_provider: string) => sidebar.museCliPath = "/fake/muse";
    sidebar.locatedProviders = () => ({ muse: true });
    const client = await sidebar.startSession();
    expect(client.currentModeId).toBe(mode);
    expect(sidebar.providerStateMessage().providers.find((provider: any) => provider.id === "muse").museApproval.mode).toBe(mode);
    expect(sidebar.state.get("grok.defaultModeByProvider")).toBeUndefined();
    expect(startControl.musePostures).toHaveLength(1);
    expect(startControl.setModes).not.toContain("muse:autoReview");
    if (!offered) {
      expect(sidebar.posted.filter((m: HostMsg) => m.type === "modeChanged").every((m: any) =>
        m.modeId !== "autoReview" && !m.modes?.includes("autoReview"))).toBe(true);
    }
  });

  it("leaves a resumed Windows Muse chat in its saved mode with Auto-review offered", async () => {
    Object.defineProperty(process, "platform", { value: "win32" });
    startControl.museAutoReviewOffered = true;
    startControl.museMode = "yolo";
    const sidebar = makeSidebar("/repo");
    sidebar.focused.provider = "muse";
    sidebar.connectedProviders = sidebar.usableProviders = () => ["muse"];
    sidebar.providerConnectionState = { muse: true };
    await sidebar.state.update("grok.sessionMeta", { history: { musePosture: { mode: "yolo", shellSandbox: false } } });
    const client = await sidebar.startSession("history");
    expect(client.currentModeId).toBe("yolo");
    expect(startControl.musePostures).toEqual([expect.objectContaining({ mode: "yolo", sandboxUnavailable: "windows" })]);
    expect(sidebar.state.get("grok.sessionMeta").history.musePosture.mode).toBe("yolo");
  });

  it("restarts the macOS Muse process with Prompt unmatched flags when remembered Auto-review is unavailable", async () => {
    Object.defineProperty(process, "platform", { value: "darwin" });
    const sidebar = makeSidebar("/repo");
    sidebar.defaultModeCohort = "new";
    sidebar.focused.provider = "muse";
    sidebar.connectedProviders = sidebar.usableProviders = () => ["muse"];
    sidebar.providerConnectionState = { muse: true };
    sidebar.museSettings = () => ({ shellSandbox: false, sandboxNetwork: "enabled", trustWorkspaces: true });
    await sidebar.state.update("grok.defaultMuseMode", "autoReview");
    const client = await sidebar.startSession();
    expect(startControl.musePostures.map(posture => posture.mode)).toEqual(["autoReview", "agent"]);
    expect(client.currentModeId).toBe("agent");
    expect(sidebar.focused.museShellSandbox).toBe(false);
    expect(sidebar.state.get("grok.defaultMuseMode")).toBe("autoReview");
  });
  it.each(["grok", "codex", "claude", "muse"] as const)("paints and starts fresh-cohort %s with the resolved default", async provider => {
    const sidebar = makeSidebar("/repo");
    sidebar.defaultModeCohort = "new";
    const session = sidebar.focused;
    session.provider = provider;
    sidebar.connectedProviders = () => [provider];
    sidebar.usableProviders = () => [provider];
    sidebar.providerConnectionState = { [provider]: true };
    const expected = provider === "claude" ? "auto" : provider === "codex" ? "agent" : "yolo";
    expect(sidebar.displayMode(session)).toBe(expected);
    await sidebar.startSession(undefined, session);
    expect(sidebar.posted.find((message: HostMsg) => message.type === "modeChanged")).toMatchObject({ modeId: expected });
    expect(sidebar.displayMode(session)).toBe(expected);
    expect(sidebar.host.getConfiguration().update).not.toHaveBeenCalled();
  });

  function codexSidebar() {
    const sidebar = makeSidebar("/repo");
    sidebar.focused.provider = "codex";
    sidebar.connectedProviders = sidebar.usableProviders = () => ["codex"];
    sidebar.providerConnectionState = { codex: true };
    delete sidebar.updateSessionMeta;
    delete sidebar.providerDefaultForProject;
    return sidebar;
  }

  it.each(["retired", "refused"])("keeps the loaded Codex chat when its saved pick is %s", async pick => {
    const sidebar = codexSidebar();
    const session = sidebar.focused;
    await sidebar.state.update("grok.sessionMeta", { chat: { provider: "codex", pendingCodexModel: pick } });
    await sidebar.startSession("chat", session);
    expect(session.client?.currentModelId).toBe("fake-model");
    expect(sidebar.state.get("grok.sessionMeta").chat.pendingCodexModel).toBeUndefined();
    expect(sidebar.posted.findLast((m: HostMsg) => m.type === "session")).toMatchObject({ currentModelId: "fake-model" });
    sidebar.host.canSwitchWorkspaceFolder = true;
    sidebar.settleDesktopLaunch(session);
    expect(sidebar.posted.at(-1)).toEqual({ type: "desktopLaunchSettled", sessionId: null });
    // Reloading the page under this live client is a different launch.
    sidebar.settleDesktopLaunch(session);
    expect(sidebar.posted.at(-1)).toMatchObject({ type: "desktopLaunchSettled", sessionId: "chat" });
    await sidebar.startSession("chat", session, "replace");
    expect(session.client?.currentModelId).toBe("fake-model");
    expect(sidebar.host.appendLine.mock.calls.filter(([line]: string[]) => line.includes(pick) && line.includes("fake-model"))).toHaveLength(1);
  });

  it("keeps the initial Codex choice on an unsent continuation with no turn_context", async () => {
    const sidebar = codexSidebar();
    const session = sidebar.focused;
    await sidebar.startSession(undefined, session);
    Object.assign(session.client, { currentModelId: "gpt-6-luna", currentReasoningEffort: "medium" });
    await sidebar.recordProviderContinuation(session, {
      parent: { id: "parent", title: "Original" }, name: "Original 2", prompt: "From Grok",
    }, "gpt-6-luna");
    await sidebar.startSession(session.activeSessionId, session, "replace");
    expect(session.client).toMatchObject({ currentModelId: "gpt-6-luna", currentReasoningEffort: "medium" });
  });

  it("applies the pending Codex choice to the replacement of an unsent continuation", async () => {
    const sidebar = codexSidebar();
    const session = sidebar.focused;
    await sidebar.state.update("grok.sessionMeta", { chat: { provider: "codex", promptHandoff: "From Grok" } });
    await sidebar.startSession("chat", session);
    await sidebar.switchModel("chosen", session);
    startControl.loadFailuresRemaining = 1;
    await sidebar.startSession("chat", session, "replace");
    expect(session.activeSessionId).toBe("new-session");
    expect(session.client?.currentModelId).toBe("chosen");
    expect(sidebar.state.get("grok.sessionMeta")["new-session"].promptHandoff).toBe("From Grok");
  });

  it.each(["chosen", "fake-model"])("restores this chat's effort on %s after another chat changes the default", async model => {
    const sidebar = codexSidebar();
    const session = sidebar.focused;
    await sidebar.startSession("chat", session);
    if (model === "fake-model") await sidebar.switchModel("intermediate", session);
    await sidebar.switchModel(model, session);
    await sidebar.applyEffort("high", session, "local");
    expect(session.client.currentReasoningEffort).toBe("high");
    await sidebar.startSession("other", session, "replace");
    if (model === "fake-model") await sidebar.switchModel("intermediate", session);
    await sidebar.switchModel(model, session);
    await sidebar.applyEffort("low", session, "local");
    expect(sidebar.rememberedEffortForModel("codex", model)).toBe("low");
    await sidebar.startSession("chat", session, "replace");
    expect(session.client.currentReasoningEffort).toBe("high");
  });

  it("reopens a Codex CLI turn on Luna Low even after a resume recorded Sol X-high", async () => {
    const sidebar = codexSidebar();
    const session = sidebar.focused;
    const id = "019bc186-de00-7000-8000-000000000001";
    const home = await fs.mkdtemp(path.join(tmpdir(), "codex-reopen-"));
    vi.stubEnv("CODEX_HOME", home);
    try {
      const dir = path.join(home, "sessions", "2026", "01", "15");
      await fs.mkdir(dir, { recursive: true });
      const file = path.join(dir, `rollout-2026-01-15T12-00-00-${id}.jsonl`);
      const luna = "gpt-6-luna", sol = "gpt-6.2-sol";
      await fs.writeFile(file, [
        { type: "turn_context", payload: { model: sol, effort: "high" } },
        { type: "turn_context", payload: { model: luna, effort: "low" } },
        { type: "event_msg", payload: { type: "thread_settings_applied",
          thread_settings: { model: sol, model_provider_id: "openai", reasoning_effort: "xhigh" } } },
      ].map(row => JSON.stringify(row)).join("\n") + "\n");

      // Real ACP normalization and config writes. Only the RPC answers are simulated.
      const { AcpClient } = await vi.importActual<typeof import("../src/acp")>("../src/acp");
      const { CodexBackend } = await import("../src/codex-backend");
      const client = new AcpClient({ cwd: "/repo", cliPath: "codex", backend: new CodexBackend(), log: vi.fn() });
      const request = vi.fn(async (method: string, params: any) => method === "session/load" ? {
        models: { currentModelId: sol + "[xhigh]", availableModels: [sol + "[xhigh]", luna + "[low]", luna + "[xhigh]"]
          .map(modelId => ({ modelId, name: modelId })) },
      } : { configOptions: [{ id: "model", currentValue: luna },
        { id: "reasoning_effort", currentValue: params.configId === "model" ? "xhigh" : params.value }] });
      Object.assign(client, { request, refreshCommands: vi.fn(), refreshContextSelection: vi.fn() });
      session.client = client;
      await client.loadSession(id);
      expect(client).toMatchObject({ currentModelId: sol, currentReasoningEffort: "xhigh" });
      await sidebar.restoreCodexPick(session, client, id);
      expect(client).toMatchObject({ currentModelId: luna, currentReasoningEffort: "low" });
      expect(request.mock.calls.slice(1).map(([, p]) => [p.configId, p.value])).toEqual([
        ["model", luna], ["reasoning_effort", "low"],
      ]);
      expect(sidebar.state.get("grok.sessionMeta")?.[id]?.pendingCodexModel).toBeUndefined();
      await sidebar.state.update("grok.sessionMeta", { [id]: { pendingCodexModel: { modelId: luna, effort: "high" } } });
      await sidebar.startSession(id, session, "replace");
      expect(session.client).toMatchObject({ currentModelId: luna, currentReasoningEffort: "high" });
      await sidebar.state.update("grok.sessionMeta", {});
      await fs.appendFile(file, JSON.stringify({ type: "turn_context", payload: { model: "retired", effort: "low" } }));
      await sidebar.startSession(id, session, "replace");
      expect(session.client).toMatchObject({ sessionId: id, currentModelId: "fake-model" });
      expect(sidebar.host.appendLine).toHaveBeenCalledWith(expect.stringContaining("Could not restore retired"));
    } finally {
      vi.unstubAllEnvs();
      await fs.rm(home, { recursive: true, force: true });
    }
  });

  it("logs one generic line when Codex has no last turn to restore", async () => {
    const sidebar = codexSidebar();
    await sidebar.startSession("chat", sidebar.focused);
    expect(sidebar.host.appendLine.mock.calls.filter(([line]: string[]) => line.includes("no last turn")))
      .toEqual([["[codex] no last turn found, keeping the adapter settings"]]);
  });

  it("restores High picked during a Low turn after that turn finishes and the chat restarts", async () => {
    const sidebar = codexSidebar();
    const session = sidebar.focused;
    await sidebar.startSession("chat", session);
    const first = session.client;
    first.availableModels = [{ modelId: "fake-model", reasoningEfforts: ["low", "high"] }];
    const token = beginTurn(session);
    first.prompt = async () => {
      await sidebar.applyEffort("high", session, "local");
      expect(first.currentReasoningEffort).toBe("low");
      return {};
    };
    await sidebar.promptWithHandoff(session, first, "first");
    endTurn(session, token);
    await sidebar.startSession("chat", session, "replace");
    expect(session.client.currentReasoningEffort).toBe("high");
  });

  it("resets a Claude continuation's Codex effort before reopening and keeps its model", async () => {
    const sidebar = codexSidebar();
    const session = sidebar.focused;
    await sidebar.startSession(undefined, session);
    const id = session.activeSessionId;
    Object.assign(session.client, { continuation: true, currentModelId: "chosen", currentReasoningEffort: "high" });
    await sidebar.recordProviderContinuation(session, {
      parent: { id: "parent", title: "Original" }, name: "Original 2", prompt: "From Claude",
    }, "chosen");
    await sidebar.applyEffort("", session, "local");
    expect(sidebar.state.get("grok.sessionMeta")[id].pendingCodexModel).toEqual({ modelId: "chosen" });
    await sidebar.startSession(id, session, "replace");
    expect(session.client.currentModelId).toBe("chosen");
    expect(session.client.currentReasoningEffort).not.toBe("high");
  });

  it("restores an effort-only Codex pick after a completed Low turn and restart before Send", async () => {
    const sidebar = codexSidebar();
    const session = sidebar.focused;
    await sidebar.startSession("chat", session);
    const first = session.client;
    expect(first.currentReasoningEffort).toBe("low");
    first.prompt = vi.fn(async () => ({}));
    await sidebar.promptWithHandoff(session, first, "first");
    await sidebar.applyEffort("high", session, "local");
    expect(first.currentReasoningEffort).toBe("high");
    await sidebar.startSession("chat", session, "replace");
    expect(session.client).not.toBe(first);
    expect(session.client.currentReasoningEffort).toBe("high");
    expect(sidebar.state.get("grok.sessionMeta").chat.pendingCodexModel).toEqual({ modelId: "fake-model", effort: "high" });
    session.client.prompt = vi.fn(async () => ({}));
    await sidebar.promptWithHandoff(session, session.client, "second");
    expect(sidebar.state.get("grok.sessionMeta").chat.pendingCodexModel).toBeUndefined();
  });

  it("reapplies only this Codex chat's unsent pick after restarting the client", async () => {
    const sidebar = codexSidebar();
    const session = sidebar.focused;
    await sidebar.startSession("chat", session);
    await sidebar.switchModel("chosen", session);
    expect(session.client.currentModelId).toBe("chosen");
    await sidebar.rememberProjectProvider("/repo", "codex", "other");
    await sidebar.startSession("chat", session, "replace");
    expect(session.client.currentModelId).toBe("chosen");
    session.client.prompt = vi.fn(async () => ({}));
    await sidebar.promptWithHandoff(session, session.client, "use it");
    expect(sidebar.state.get("grok.sessionMeta").chat.pendingCodexModel).toBeUndefined();
    await sidebar.startSession("different", session, "replace");
    expect(session.client.currentModelId).toBe("fake-model");
  });

  it("uses the Codex session/new model's effort when the last catalog came from another model", async () => {
    const sidebar = codexSidebar();
    await sidebar.state.update("grok.providerModelCache", { codex: { currentModelId: "b", models: [] } });
    await sidebar.state.update("grok.defaultEffortByModel", { codex: { a: "high", b: "low" } });
    await sidebar.startSession(undefined, sidebar.focused);
    // Run the real model selection with the options supplied by startSession.
    const { AcpClient } = await vi.importActual<typeof import("../src/acp")>("../src/acp");
    const { CodexBackend } = await import("../src/codex-backend");
    const client = new AcpClient({ ...sidebar.focused.client.opts, backend: new CodexBackend(), mcpServers: undefined, clientMcpServers: undefined });
    const request = vi.fn(async (method: string, params: any) => method === "session/new" ? {
      sessionId: "fresh", models: { currentModelId: "a[low]",
        availableModels: ["a[low]", "a[high]"].map(modelId => ({ modelId, name: modelId })) },
    } : { configOptions: [{ id: "reasoning_effort", currentValue: params.value }] });
    Object.assign(client, { request, refreshCommands: vi.fn(), refreshContextSelection: vi.fn() });
    await client.newSession();
    expect(client.currentModelId).toBe("a");
    expect(client.currentReasoningEffort).toBe("high");
    expect(request).toHaveBeenCalledWith("session/set_config_option", expect.objectContaining({ value: "high" }));
  });

  it("names a new chat's agent, model and effort before its mode, and a reopened chat's not at all", async () => {
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused;
    session.provider = "claude";
    sidebar.connectedProviders = () => ["claude"];
    sidebar.usableProviders = () => ["claude"];
    sidebar.providerConnectionState = { claude: true };
    await sidebar.state.update("grok.defaultEffortByProvider", { claude: "high" });
    await sidebar.startSession(undefined, session, "replace", undefined, { modelId: "opus" });
    const types = sidebar.posted.map((message: HostMsg) => message.type);
    expect(sidebar.posted.find((message: HostMsg) => message.type === "sessionTarget"))
      .toEqual({ type: "sessionTarget", provider: "claude", modelId: "opus", effort: "high" });
    expect(types.indexOf("sessionTarget")).toBeLessThan(types.indexOf("modeChanged"));
    // A live-only guess: a later replay of the buffer never repaints the footer with it.
    expect(session.buffer.some((message: HostMsg) => message.type === "sessionTarget")).toBe(false);

    sidebar.posted.length = 0;
    await sidebar.startSession("old-chat", session);
    expect(sidebar.posted.some((message: HostMsg) => message.type === "sessionTarget")).toBe(false);
  });

  it.each(["agent", "yolo", "onRequest", "denyUnmatched"])("applies the Windows launch rule to remembered %s and catalog processes", async mode => {
    Object.defineProperty(process, "platform", { value: "win32" });
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused;
    session.provider = "muse";
    sidebar.connectedProviders = () => ["muse"];
    sidebar.usableProviders = () => ["muse"];
    sidebar.providerConnectionState = { muse: true };
    await sidebar.state.update("grok.defaultMuseMode", mode);
    await sidebar.startSession(undefined, session);
    expect(startControl.musePostures.at(-1)).toMatchObject({
      mode: mode === "yolo" ? "yolo" : "agent", sandboxUnavailable: "windows", shellSandbox: false,
    });
    expect(session.museShellSandbox).toBe(false);
    expect(sidebar.posted.filter((message: HostMsg) => message.type === "modeChanged").every((message: any) =>
      !message.modes.includes("onRequest") && !message.disabledModes)).toBe(true);
    const catalog = sidebar.createProviderBackend("muse").spawn({ cliPath: "/fake/muse", cwd: "/repo", env: {} });
    expect(JSON.parse(catalog.env.GROK_MUSE_POSTURE)).toMatchObject({ sandboxUnavailable: "windows", shellSandbox: false });
    expect(sidebar.state.get("grok.defaultMuseMode")).toBe(mode);
  });

  it("saves the Windows adapter's repaired mode for an existing On request history", async () => {
    Object.defineProperty(process, "platform", { value: "win32" });
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused;
    session.provider = "muse";
    sidebar.connectedProviders = () => ["muse"];
    sidebar.usableProviders = () => ["muse"];
    sidebar.providerConnectionState = { muse: true };
    delete sidebar.updateSessionMeta;
    await sidebar.state.update("grok.sessionMeta", { history: { musePosture: {
      mode: "onRequest", shellSandbox: true, sandboxNetwork: "restricted", trustWorkspaces: false,
    } } });
    startControl.museMode = "agent";
    await sidebar.startSession("history", session);
    await sidebar.sessionMetaWrites;
    expect(startControl.musePostures.at(-1)).toMatchObject({ mode: "onRequest", sandboxUnavailable: "windows", shellSandbox: false });
    expect(sidebar.displayMode(session)).toBe("agent");
    expect(sidebar.state.get("grok.sessionMeta").history.musePosture).toEqual({
      mode: "agent", shellSandbox: true, sandboxNetwork: "restricted", trustWorkspaces: true,
    });
    expect(startErrors(sidebar)).toEqual([]);
  });

  const switchCatalogs = {
    muse: [
      { modelId: "muse-spark-1.3", name: "muse-spark-1.3" },
      { modelId: "muse-spark-1.3-contributor", name: "muse-spark-1.3-contributor" },
      { modelId: "muse-spark-1.2", name: "muse-spark-1.2" },
    ],
    grok: [{ modelId: "grok-4.7", name: "Grok 4.7" }],
    codex: [{ modelId: "gpt-test", name: "GPT Test" }],
    claude: [{ modelId: "claude-test", name: "Claude Test" }],
  };

  async function switchingSidebar(provider: keyof typeof switchCatalogs) {
    const sidebar = makeSidebar(process.cwd());
    startControl.catalogs = switchCatalogs;
    sidebar.providerConnectionState = { grok: true, muse: true, codex: true, claude: true };
    const locate = sidebar.locateProvider;
    sidebar.locateProvider = (id: string) => id === "vibe" ? undefined : locate(id);
    sidebar.focused.provider = provider;
    sidebar.connectedProviders = () => Object.keys(switchCatalogs);
    sidebar.usableProviders = sidebar.connectedProviders;
    // Keep the real cache, catalog composition and project-default methods.
    delete sidebar.cacheProviderModels;
    delete sidebar.modelsForSession;
    delete sidebar.providerDefaultForProject;
    sidebar.discardRestartedEmptySession = vi.fn();
    for (const [id, models] of Object.entries(switchCatalogs)) {
      await sidebar.cacheProviderModels(id, models, models[0].modelId);
    }
    await sidebar.startSession(undefined, sidebar.focused);
    expect(startErrors(sidebar)).toEqual([]);
    const update = sidebar.state.update;
    sidebar.state.update = async (key: string, value: unknown) => {
      await update(key, value);
      if (key === "grok.projectProviderDefaults") {
        // A catalog warm-up finishes while switchModel awaits the preference
        // write, before startSession can detach the old client. Use the real
        // refresh path so its emitted session frame/order is not hand-written.
        await sidebar.cacheProviderModels("grok", switchCatalogs.grok, "grok-4.7");
        await Promise.resolve();
      }
    };
    return sidebar;
  }

  it.each(["grok", "codex", "claude", "muse"] as const)(
    "never attributes the retiring %s client's catalog to its replacement",
    async provider => {
      const sidebar = await switchingSidebar(provider);
      const session = sidebar.focused;
      const oldClient = session.client;
      const next = provider === "grok" ? "muse" : "grok";
      sidebar.posted.length = 0;
      await sidebar.switchModel(switchCatalogs[next][0].modelId, session, undefined, next);
      expect(startErrors(sidebar)).toEqual([]);
      expect(session.client).not.toBe(oldClient);
      expect(session.client.provider).toBe(next);
      expect(startControl.disposes).toBe(1);
      const frames = sidebar.posted.filter((m: HostMsg) => m.type === "session");
      expect(frames.length).toBeGreaterThan(0);
      for (const frame of frames) {
        expect(frame.currentModelId).toBe(switchCatalogs[frame.provider as keyof typeof switchCatalogs][0].modelId);
        for (const model of frame.models) {
          expect(switchCatalogs[model.provider as keyof typeof switchCatalogs]).toContainEqual({
            modelId: model.modelId, name: model.name,
          });
        }
      }
    },
  );

  it.each([false, true])("drives Muse → Grok through the host's restart frames, remote=%s", async remote => {
    const sidebar = await switchingSidebar("muse");
    const h = bootWebview({ remote });
    const el = (id: string) => h.doc.getElementById(id)!;
    dispatch(h.window, { type: "providerState", providers: Object.keys(switchCatalogs).map(id => ({ id, connected: true })) });
    for (const frame of sidebar.posted) dispatch(h.window, frame);
    const modes = () => [...h.doc.querySelectorAll(".mode-item-label")].map(row => row.textContent);
    pickerPage(h.window, h.doc, "mode");
    expect(modes()).toEqual(["Allow all", "Prompt unmatched", "On request"]);
    expect(el("gear-btn").title).toContain("Prompt unmatched");
    pickerPage(h.window, h.doc, "more");
    const grokRow = [...h.doc.querySelectorAll(".model-picker-row")].find(row => row.textContent?.includes("Grok 4.7"))!;
    click(h.window, grokRow);
    expect(el("gear-btn").textContent).toContain("Grok 4.7");
    expect(h.posted.filter(m => m.type === "setModel")).toEqual([]);
    pickerPage(h.window, h.doc, "main");
    expect(h.doc.querySelector('[data-picker-page="mode"] .picker-value')?.textContent).toBe("");
    click(h.window, el("gear-btn"));
    expect.soft((el("input") as HTMLTextAreaElement).placeholder).toContain("Ask Grok");
    const pick = h.posted.find(m => m.type === "setModel")!;
    expect(pick).toEqual({ type: "setModel", provider: "grok", modelId: "grok-4.7" });

    const assertUi = () => {
      // Inspect each frame, including the catalog refresh during the switch
      // and modeChanged BEFORE session; final-only assertions miss both bugs.
      // While the catalog is pending, the chip may be closed. Once open,
      // inspect the confirmed provider's model and mode pages.
      if ((el("gear-btn") as HTMLButtonElement).disabled) return;
      pickerPage(h.window, h.doc, "main");
      if (h.doc.querySelector('[data-picker-page="mode"]')) {
        pickerPage(h.window, h.doc, "mode");
        expect.soft(modes()).toEqual(["Agent mode", "Plan mode", "Auto accept"]);
        expect.soft(el("gear-btn").title).toContain("Agent mode");
        expect.soft(el("gear-popover").textContent).not.toMatch(/Unknown mode|Muse|Prompt unmatched|Deny unmatched|On request/);
      }
      pickerPage(h.window, h.doc, "more");
      let heading = "";
      for (const row of h.doc.querySelectorAll(".model-picker-list > *")) {
        if (row.classList.contains("model-provider-heading")) heading = row.textContent ?? "";
        else if (heading === "Grok") expect.soft(row.textContent).not.toContain("muse-spark");
      }
      expect.soft(el("gear-btn").textContent).toContain("Grok 4.7");
    };
    sidebar.posted.length = 0;
    let release!: () => void;
    startControl.startWait = new Promise<void>(resolve => { release = resolve; });
    const switching = sidebar.switchModel(pick.modelId, sidebar.focused, remote ? { clientId: "phone" } : undefined, pick.provider);
    try {
      await vi.waitFor(() => expect(sidebar.focused.priming).toBe(true));
      const beforeReady = sidebar.posted.splice(0);
      expect(beforeReady.find((m: HostMsg) => m.type === "modeChanged")).toMatchObject({ modeId: "agent", modes: ["agent", "plan", "yolo"] });
      for (const frame of beforeReady) { dispatch(h.window, frame); assertUi(); }
    } finally {
      release();
      await switching;
    }
    const readyFrames = sidebar.posted;
    expect(readyFrames.find((m: HostMsg) => m.type === "session")).toMatchObject({ provider: "grok", currentModelId: "grok-4.7" });
    for (const frame of readyFrames) { dispatch(h.window, frame); assertUi(); }
    expect(startErrors(sidebar)).toEqual([]);
    expect((el("input") as HTMLTextAreaElement).placeholder).toContain("Ask Grok");
    expect(h.doc.querySelector(".model-picker-row.active")?.textContent).toContain("Grok 4.7");
    await h.window.happyDOM.close();
  });

  it.each(["agent", "yolo", "onRequest", "denyUnmatched"])("applies the host cloud launch rule for remembered %s without persisting cloud flags", async mode => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, "1");
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused;
    session.provider = "muse";
    sidebar.connectedProviders = () => ["muse"];
    sidebar.usableProviders = () => ["muse"];
    sidebar.providerConnectionState = { muse: true };
    delete sidebar.updateSessionMeta;
    await sidebar.state.update("grok.defaultMuseMode", mode);
    await sidebar.startSession(undefined, session);
    await sidebar.sessionMetaWrites;
    const effective = mode === "onRequest" || mode === "denyUnmatched" ? "agent" : mode;
    expect(startControl.musePostures.at(-1)).toMatchObject({ mode: effective, sandboxUnavailable: "cloud", shellSandbox: false });
    expect(session.museSandboxUnavailable).toBe("cloud");
    expect(session.museShellSandbox).toBe(false);
    expect(sidebar.displayMode(session)).toBe(effective);
    const saved = sidebar.state.get("grok.sessionMeta", {})["new-session"].musePosture;
    expect(saved).toMatchObject({ mode: effective, shellSandbox: true });
    expect(saved).not.toHaveProperty("sandboxUnavailable");
    expect(sidebar.state.get("grok.defaultMuseMode")).toBe(mode);
    expect(sidebar.posted.filter((message: HostMsg) => message.type === "modeChanged").every((message: any) =>
      !message.modes.includes("onRequest") && !message.disabledModes)).toBe(true);
    // Shared catalog connections use the same host launch rule.
    const catalog = sidebar.createProviderBackend("muse").spawn({ cliPath: "/fake/muse", cwd: "/repo", env: {} });
    expect(JSON.parse(catalog.env.GROK_MUSE_POSTURE)).toMatchObject({ sandboxUnavailable: "cloud", shellSandbox: false });
  });
  it("saves a replayed On request before a sandbox mismatch aborts resume", async () => {
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused;
    session.provider = "muse";
    sidebar.connectedProviders = () => ["muse"];
    sidebar.usableProviders = () => ["muse"];
    sidebar.providerConnectionState = { muse: true };
    delete sidebar.updateSessionMeta;
    await sidebar.state.update("grok.sessionMeta", { history: { musePosture: { mode: "yolo", shellSandbox: false, sandboxNetwork: "proxy-only", trustWorkspaces: true } } });
    startControl.museMode = "onRequest";
    startControl.museFailsAfterReplay = true;
    await sidebar.startSession("history", session);
    await sidebar.sessionMetaWrites;
    expect(sidebar.state.get("grok.sessionMeta", {}).history.musePosture.mode).toBe("onRequest");
    startControl.museFailsAfterReplay = false;
    await sidebar.startSession("history", session);
    expect(startControl.musePostures.at(-1).mode).toBe("onRequest");
    expect(session.museShellSandbox).toBe(true);
  });
  it.each([false, true])("starts saved/default Deny unmatched as Prompt unmatched and shows its badge (cloud=%s)", async cloud => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, cloud ? "1" : "");
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused;
    session.provider = "muse";
    sidebar.connectedProviders = () => ["muse"];
    sidebar.usableProviders = () => ["muse"];
    sidebar.providerConnectionState = { muse: true };
    delete sidebar.updateSessionMeta;
    await sidebar.state.update("grok.defaultMuseMode", "denyUnmatched");
    await sidebar.state.update("grok.sessionMeta", { history: { musePosture: {
      mode: "denyUnmatched", shellSandbox: true, sandboxNetwork: "proxy-only", trustWorkspaces: true,
    } } });
    // The adapter's durable replay repair is tested in muse-session.test.ts.
    startControl.museMode = "agent";
    const h = bootWebview({ remote: cloud });
    dispatch(h.window, { type: "providerState", providers: [{ id: "muse", connected: true }] } as any);
    for (const resumeId of [undefined, "history"]) {
      await sidebar.startSession(resumeId, session);
      await sidebar.sessionMetaWrites;
      expect(startControl.musePostures.at(-1).mode).toBe("agent");
      expect(sidebar.displayMode(session)).toBe("agent");
      dispatch(h.window, { type: "session", sessionId: "m", provider: "muse", models: [] } as any);
      dispatch(h.window, sidebar.posted.filter((message: HostMsg) => message.type === "modeChanged").at(-1));
      expect(h.doc.getElementById("gear-btn")!.title).toContain("Prompt unmatched");
    }
    expect(sidebar.state.get("grok.sessionMeta", {}).history.musePosture).toMatchObject({ mode: "agent", trustWorkspaces: true });
    await h.window.happyDOM.close();
  });
  it.each(["agent", "yolo", "onRequest"])("follows replayed Muse %s and preserves it for the next process start", async mode => {
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused;
    session.provider = "muse";
    sidebar.connectedProviders = () => ["muse"];
    sidebar.usableProviders = () => ["muse"];
    sidebar.providerConnectionState = { muse: true };
    delete sidebar.updateSessionMeta;
    startControl.museMode = mode;
    await sidebar.startSession("history", session);
    await sidebar.sessionMetaWrites;
    expect(sidebar.displayMode(session)).toBe(mode);
    expect(sidebar.state.get("grok.sessionMeta", {}).history.musePosture.mode).toBe(mode);
    await sidebar.startSession("history", session);
    expect(startControl.musePostures.at(-1).mode).toBe(mode);
    expect(session.museShellSandbox).toBe(mode !== "yolo");
  });

  it.each(["onRequest"])("starts a new Muse conversation in remembered %s without writing the shared default", async mode => {
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused;
    session.provider = "muse";
    sidebar.connectedProviders = () => ["muse"];
    sidebar.usableProviders = () => ["muse"];
    sidebar.providerConnectionState = { muse: true };
    delete sidebar.updateSessionMeta;
    const update = vi.fn();
    let sandboxSetting = true;
    sidebar.host.getConfiguration.mockReturnValue({
      get: (key: string, fallback: unknown) => key === "museShellSandbox" ? sandboxSetting : fallback,
      inspect: () => undefined, update,
    });
    await sidebar.startSession(undefined, session);
    await sidebar.setMode(mode, session);
    expect(update).not.toHaveBeenCalled();
    sandboxSetting = false;
    await sidebar.startSession(undefined, session);
    expect(startControl.musePostures.at(-1)).toMatchObject({ mode, shellSandbox: false });
    expect(session.museShellSandbox).toBe(mode === "onRequest");
    expect(sidebar.displayMode(session)).toBe(mode);
  });

  it.each([undefined, false, true])("passes the current workspace trust setting (%s) to a new Muse process", async trustWorkspaces => {
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused;
    session.provider = "muse";
    sidebar.connectedProviders = sidebar.usableProviders = () => ["muse"];
    sidebar.providerConnectionState = { muse: true };
    sidebar.host.getConfiguration.mockReturnValue({
      get: (key: string, fallback: unknown) => key === "museTrustWorkspaces" ? trustWorkspaces ?? fallback : fallback,
    });
    expect(await sidebar.startSession(undefined, session)).toBeDefined();
    expect(startControl.musePostures.at(-1)).toEqual({
      mode: "agent", shellSandbox: true, sandboxNetwork: "proxy-only", trustWorkspaces: trustWorkspaces ?? true,
    });
  });

  it("starts remembered Muse full access, persists live switches, and follows replay on reopen", async () => {
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused;
    session.provider = "muse";
    sidebar.connectedProviders = () => ["muse"];
    sidebar.usableProviders = () => ["muse"];
    sidebar.providerConnectionState = { muse: true };
    delete sidebar.updateSessionMeta; // exercise the serialized, durable store
    const config: Record<string, unknown> = { defaultMode: "yolo", museSandboxNetwork: "restricted" };
    sidebar.host.getConfiguration.mockReturnValue({
      get: (key: string, fallback: unknown) => config[key] ?? fallback,
      inspect: () => undefined,
      update: vi.fn(async (key: string, value: unknown) => { config[key] = value; }),
    });
    const client = await sidebar.startSession(undefined, session);
    expect(client).toBeDefined();
    await sidebar.sessionMetaWrites;
    const original = { mode: "yolo", shellSandbox: true, sandboxNetwork: "restricted", trustWorkspaces: true };
    expect(startControl.musePostures.at(-1)).toEqual(original);
    expect(sidebar.displayMode(session)).toBe("yolo");
    expect(sidebar.state.get("grok.sessionMeta", {})["new-session"].musePosture).toEqual(original);

    const starts = startControl.starts;
    await sidebar.setMode("agent", session);
    expect(startControl.starts).toBe(starts);
    expect(sidebar.state.get("grok.sessionMeta", {})["new-session"].musePosture).toEqual({ ...original, mode: "agent" });
    // On reopen, only trust follows the latest host setting.
    config.museTrustWorkspaces = false;
    config.museSandboxNetwork = "enabled";
    startControl.museMode = "yolo"; // Muse replay is authority even when it differs.
    await sidebar.startSession("new-session", session);
    await sidebar.sessionMetaWrites;
    expect(startControl.musePostures.at(-1)).toEqual({ ...original, mode: "agent", trustWorkspaces: false });
    expect(sidebar.displayMode(session)).toBe("yolo");
    expect(session.planModeAvailable).toBe(false);
    expect(config.defaultMode).toBe("agent"); // replay never overwrites shared preference
    await sidebar.startSession("new-session", session);
    expect(startControl.musePostures.at(-1)).toEqual({ ...original, trustWorkspaces: false });
  });
  it("keeps Muse's kept mode for the next start when it refuses full access", async () => {
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused;
    session.provider = "muse";
    sidebar.connectedProviders = () => ["muse"];
    sidebar.usableProviders = () => ["muse"];
    sidebar.providerConnectionState = { muse: true };
    delete sidebar.updateSessionMeta;
    const config: Record<string, unknown> = { defaultMode: "agent" };
    sidebar.host.getConfiguration.mockReturnValue({
      get: (key: string, fallback: unknown) => config[key] ?? fallback,
      inspect: () => undefined,
      update: vi.fn(async (key: string, value: unknown) => { config[key] = value; }),
    });
    await sidebar.startSession(undefined, session);
    await sidebar.sessionMetaWrites;
    const agent = startControl.musePostures.at(-1);
    expect(agent.mode).toBe("agent");
    startControl.museRefusesFullAccess = true;
    await sidebar.setMode("yolo", session);
    await sidebar.sessionMetaWrites;
    expect(session.autoApprove).toBe(false);
    expect(sidebar.state.get("grok.sessionMeta", {})["new-session"].musePosture).toEqual(agent);
    await sidebar.startSession("new-session", session);
    expect(startControl.musePostures.at(-1)).toEqual(agent);
  });
  it.each(["completed", "failed"])("the live tool update handler closes a question on %s", async (status) => {
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused;
    const client = await sidebar.startSession(undefined, session);
    session.turnToken = {};
    client.emit("questionRequest", { id: 0, toolCallId: "call-colour", questions: [{ question: "Which colour?" }] });
    expect(session.pendingQuestions.get(0)).toBe("call-colour");
    expect(session.status).toBe("needs-you");
    client.emit("toolCallUpdate", { toolCallId: "call-colour", status });
    expect(session.pendingQuestions.size).toBe(0);
    expect(client.setHumanWaitActive).toHaveBeenLastCalledWith(false);
    expect(session.status).toBe("working");
    expect(sidebar.posted.filter((m: HostMsg) => m.type === "questionResolved"))
      .toEqual([{ type: "questionResolved", requestId: 0, outcome: "closed" }]);
    session.turnToken = undefined;
  });

  it("skips Claude's question in a scheduled run, where nobody is there to answer", async () => {
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused;
    const client = await sidebar.startSession(undefined, session);
    client.respondQuestionCancelled = vi.fn(() => true);
    session.provider = "claude";
    session.fromRoutine = true;
    client.emit("questionRequest", { id: 0, questions: [{ question: "Which colour?" }] });
    expect(client.respondQuestionCancelled).toHaveBeenCalledWith(0, true);
    expect(sidebar.posted.some((m: HostMsg) => m.type === "questionRequest")).toBe(false);
    session.fromRoutine = false;
    client.emit("questionRequest", { id: 1, questions: [{ question: "Which colour?" }] });
    expect(client.respondQuestionCancelled).toHaveBeenCalledTimes(1);
    expect(sidebar.posted.some((m: HostMsg) => m.type === "questionRequest")).toBe(true);
  });

  it("ignores a replaced client's terminal update even when tool and request ids are reused", async () => {
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused;
    const first = await sidebar.startSession(undefined, session);
    first.emit("questionRequest", { id: 0, toolCallId: "reused", questions: [] });
    const firstQuestion = sidebar.posted.findLast((m: HostMsg) => m.type === "questionRequest");
    const replacement = await sidebar.startSession(undefined, session);
    replacement.emit("questionRequest", { id: 0, toolCallId: "reused", questions: [] });
    const replacementQuestion = sidebar.posted.findLast((m: HostMsg) => m.type === "questionRequest");
    expect(firstQuestion?.questionKey).toEqual(expect.any(String));
    expect(replacementQuestion?.questionKey).toEqual(expect.any(String));
    expect(replacementQuestion?.questionKey).not.toBe(firstQuestion?.questionKey);
    sidebar.posted.length = 0;
    first.emit("toolCallUpdate", { toolCallId: "reused", status: "completed" });
    expect(session.pendingQuestions.get(0)).toBe("reused");
    expect(sidebar.posted).toEqual([]);
    replacement.emit("toolCallUpdate", { toolCallId: "reused", status: "completed" });
    expect(session.pendingQuestions.size).toBe(0);
    expect(sidebar.posted).toContainEqual({ type: "questionResolved", requestId: 0, outcome: "closed" });
  });

  it("tracks arriving human requests and closes them and confirmations before replacing the client", async () => {
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused;
    const first = await sidebar.startSession(undefined, session);
    session.planModeAvailable = true;
    vi.spyOn(sidebar, "createPlanReviewSnapshot").mockResolvedValue({ path: "/plan", name: "Plan" });
    first.emit("questionRequest", { id: "question", questions: [{ question: "Q?" }] });
    expect(first.setHumanWaitActive).toHaveBeenLastCalledWith(true);
    first.emit("permissionRequest", {
      id: "permission", toolCall: { title: "Read?", kind: "read" },
      options: [{ optionId: "yes", kind: "allow_once", name: "Allow" }],
    });
    first.emit("exitPlanRequest", { id: "plan", plan: "Plan" });
    await vi.waitFor(() => expect(session.pendingExitPlans.size).toBe(1));
    expect(session.pendingPermissions.size).toBe(1);
    const confirm = sidebar.confirmInChat(session, { title: "Revert?", confirmLabel: "Rewind" });
    const replacement = await sidebar.startSession(undefined, session);
    await expect(confirm).resolves.toBe(false);
    expect(replacement).not.toBe(first);
    expect(first.setHumanWaitActive).toHaveBeenLastCalledWith(false);
    expect(replacement.setHumanWaitActive).toHaveBeenLastCalledWith(false);
    expect(session.pendingQuestions.size + session.pendingPermissions.size + session.pendingExitPlans.size).toBe(0);
    expect(sidebar.posted).toContainEqual({ type: "questionResolved", requestId: "question", outcome: "closed" });
    expect(sidebar.posted.some((m: HostMsg) => m.type === "uiConfirmResolved")).toBe(true);
  });

  it.each([
    ["grok", undefined, "high"],
    ["claude", "low", "low"],
    ["codex", "medium", "medium"],
    ["claude", undefined, undefined],
    ["codex", undefined, undefined],
  ] as const)("starts %s with its own remembered effort (%s)", async (provider, remembered, expected) => {
    const sidebar = makeSidebar(process.cwd());
    sidebar.focused.provider = provider;
    sidebar.connectedProviders = () => [provider];
    sidebar.usableProviders = () => [provider];
    // Starting the adapter runs the vendor binary, so the saved consent has
    // to agree with the mocked derived views above (#171).
    sidebar.providerConnectionState = { [provider]: true };
    sidebar.createProviderBackend = () => ({ provider });
    await sidebar.state.update("grok.defaultEffortByProvider", { [provider]: remembered });
    sidebar.host.getConfiguration.mockReturnValue({
      get: (key: string, fallback: unknown) => key === "defaultEffort" ? "high" : fallback,
    });
    startControl.efforts = [];
    await sidebar.startSession(undefined, sidebar.focused);
    expect(sidebar.focused.provider).toBe(provider);
    expect(startControl.efforts).toEqual([expected]);
    expect(sidebar.posted.find((message: HostMsg) => message.type === "initialized")).toMatchObject({
      info: { provider, steeringSupported: provider === "grok" },
    });
    const handshake = sidebar.posted.findIndex((m: HostMsg) => m.type === "initialized");
    expect(sidebar.posted[handshake + 1]).toMatchObject({
      type: "steeringState", provider, supported: provider === "grok", ownsQueue: false,
    });
  });

  beforeEach(() => {
    startControl.catalogs = {};
    startControl.startWait = undefined;
    startControl.museMode = undefined;
    startControl.museAutoReviewOffered = false;
    startControl.musePostures = [];
    startControl.museRefusesFullAccess = false;
    startControl.museFailsAfterReplay = false;
    startControl.failuresRemaining = 0;
    startControl.failWith = "Internal error";
    startControl.starts = 0;
    startControl.disposes = 0;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    startControl.failuresRemaining = 0;
    startControl.failWith = "Internal error";
    startControl.starts = 0;
    startControl.disposes = 0;
    startControl.agyPrograms = [];
    startControl.explicitAuth = [];
    startControl.agyCliNeedsLogin = false;
    startControl.agyCliInitialMode = "agent";
    startControl.agyCliModes = ["default", "accept-edits", "auto", "plan"];
  });

  const upgradeKey = "grok.cliUpdateExtVersion";
  function upgradedGrok() {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    onTestFinished(() => vi.useRealTimers());
    const s = makeSidebar("/repo");
    delete s.maybeUpdateCliOnUpgrade;
    s.context.extensionVersion = "5.6.9";
    s.providerCliVersions.grok = "1.0.4";
    s.probeProviderVersion = vi.fn(async () => "1.0.4");
    s.readGrokVersion = vi.fn(async () => "grok 1.0.4");
    s.execProviderCli = vi.fn(async () => ({ stdout: "Already up to date" }));
    return s;
  }

  it.each(["linux", "darwin"])("updates beside an open Grok chat on %s and lets another start during the update", async platform => {
    Object.defineProperty(process, "platform", { value: platform });
    const s = upgradedGrok();
    await s.state.update(upgradeKey, "5.6.8");
    let ready!: () => void;
    startControl.startWait = new Promise<void>(resolve => { ready = resolve; });
    let finish!: () => void;
    s.execProviderCli.mockImplementation(() => new Promise(resolve => {
      finish = () => resolve({ stdout: "Already up to date" });
    }));
    s.startModelRefresh();
    const first = s.startSession();
    await vi.advanceTimersByTimeAsync(4000);
    expect(s.execProviderCli).not.toHaveBeenCalled();
    ready();
    expect(await first).toBeDefined();
    await vi.advanceTimersByTimeAsync(100);
    expect(s.execProviderCli).toHaveBeenCalledWith("grok", "grok", ["update"], { timeout: 20_000 });
    expect(s.posted.some((m: HostMsg) => m.type === "cliUpdating")).toBe(false);
    const other = new Session();
    other.provider = "grok";
    other.cwd = "/repo";
    const second = s.startSession(undefined, other);
    await vi.advanceTimersByTimeAsync(0);
    expect(startControl.starts).toBe(2);
    expect(startControl.disposes).toBe(0);
    finish();
    expect(await second).toBeDefined();
    await vi.advanceTimersByTimeAsync(100);
    expect(s.execProviderCli).toHaveBeenCalledOnce();
    expect(s.host.appendLine).toHaveBeenCalledWith("Already up to date");
    expect(s.state.get(upgradeKey)).toBe("5.6.9");
    const next = upgradedGrok();
    next.state = s.state;
    next.startModelRefresh();
    await vi.advanceTimersByTimeAsync(4000);
    expect(next.execProviderCli).not.toHaveBeenCalled();
  });

  it("on Windows only the first Grok launch awaits the upgrade and shows updating", async () => {
    Object.defineProperty(process, "platform", { value: "win32" });
    const s = upgradedGrok();
    await s.state.update(upgradeKey, "5.6.8");
    let fail!: () => void;
    s.execProviderCli.mockImplementation(() => new Promise((_, reject) => {
      fail = () => reject(new Error("timed out"));
    }));
    s.startModelRefresh();
    await vi.advanceTimersByTimeAsync(4000);
    expect(s.execProviderCli).not.toHaveBeenCalled();
    const chat = s.startSession();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.execProviderCli).toHaveBeenCalledWith("grok", "grok", ["update"], { timeout: 20_000 });
    expect(s.focused.startup?.stage).toBe("updating");
    expect(s.posted.some((m: HostMsg) => m.type === "cliUpdating")).toBe(true);
    expect(s.maybePinBrokenCli).not.toHaveBeenCalled();
    expect(startControl.starts).toBe(0);
    fail();
    expect(await chat).toBeDefined();
    expect(s.host.appendLine).toHaveBeenCalledWith("grok update failed (continuing with current binary): timed out");
    expect(s.state.get(upgradeKey)).toBe("5.6.9");
    expect(await s.startSession()).toBeDefined();
    expect(s.execProviderCli).toHaveBeenCalledOnce();
    const next = upgradedGrok();
    next.state = s.state;
    expect(await next.startSession()).toBeDefined();
    expect(next.execProviderCli).not.toHaveBeenCalled();
  });

  it("a hanging background version read owns no launch lock or upgrade marker", async () => {
    const s = upgradedGrok();
    await s.state.update(upgradeKey, "5.6.8");
    delete s.providerCliVersions.grok;
    s.probeProviderVersion.mockImplementation(() => new Promise(() => {}));
    s.startModelRefresh();
    await vi.advanceTimersByTimeAsync(3100);
    expect(s.probeProviderVersion).toHaveBeenCalledOnce();
    expect(await s.startSession()).toBeDefined();
    expect(s.execProviderCli).not.toHaveBeenCalled();
    expect(s.state.get(upgradeKey)).toBe("5.6.8");
  });

  it("records a fresh install baseline and counts a failed spawn once per upgrade", async () => {
    const s = upgradedGrok();
    s.startModelRefresh();
    await vi.advanceTimersByTimeAsync(4000);
    expect(s.execProviderCli).not.toHaveBeenCalled();
    expect(s.state.get(upgradeKey)).toBe("5.6.9");
    const next = upgradedGrok();
    next.context.extensionVersion = "5.7.0";
    next.state = s.state;
    next.execProviderCli.mockRejectedValue(new Error("ENOENT"));
    next.startModelRefresh();
    await vi.advanceTimersByTimeAsync(4000);
    expect(next.execProviderCli).toHaveBeenCalledOnce();
    expect(s.state.get(upgradeKey)).toBe("5.7.0");
  });

  it("starts the chat before background agents, even on upgrade and through a quick second open", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    onTestFinished(() => vi.useRealTimers());
    const s = makeSidebar("/repo");
    s.context.extensionVersion = "5.6.9";
    await s.state.update("grok.cliUpdateExtVersion", "5.6.8");
    delete s.maybeUpdateCliOnUpgrade;
    startControl.startEnvs = [];
    s.post = vi.fn();
    const never = new Promise<never>(() => {});
    const work: string[] = [];
    s.execProviderCli = vi.fn((id: string, _path: string, args: string[]) => { work.push(id + " " + args[0]); return never; });
    s.providerConnectionState = { grok: true, claude: true, muse: true };
    s.connectedProviders = s.usableProviders = () => ["grok", "claude", "muse"];
    s.defaultProviderForProject = () => "grok";
    for (const name of ["initializeProjects", "postRemoteStatus", "postMcpConnectors", "postProjectSetup", "refreshGithubState",
      "postVoiceConfigured", "refreshImplicitChip", "buildInitialStateMsg", "modelPinsMessage", "conversationToReopen", "sweepEmptySessions"]) s[name] = vi.fn();
    let finish!: () => void;
    startControl.startWait = new Promise<void>(resolve => { finish = resolve; });
    s.probeProviderVersion = async (id: string) => { work.push(id); return never; };
    s.rereadProviderModels = async (id: string) => { work.push(id); return never; };
    s.claudeSessionCache = new Map();
    s.authorizedSessionCwds = () => ["/repo"];
    s.listAdapterHistory = async (id: string) => { work.push(id); return never; };
    s.postInitialState();
    s.scheduleAdapterHistoryRefresh("claude", "/repo");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(startControl.startEnvs.length).toBeGreaterThan(0);
    expect(work).toEqual([]);
    expect(s.execProviderCli).not.toHaveBeenCalled();
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(startControl.starts).toBe(1);
    let again!: () => void;
    startControl.startWait = new Promise<void>(resolve => { again = resolve; });
    const second = s.startSession();
    await vi.advanceTimersByTimeAsync(4000);
    expect(work).toEqual([]);
    again();
    await second;
    await vi.advanceTimersByTimeAsync(200);
    expect(work).toEqual(["grok update"]);
    await s.startSession();
    expect(startControl.starts).toBe(3);
    await s.onMessage({ type: "listSessions" }, "local");
    expect(work).toContain("claude");
  });

  it.each([undefined, "saved-session"])("a new/load start (%s) clears grants even when reusing a Session object", async (resumeId) => {
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused;
    session.allowedCommandPrograms.add("npm");
    const client = await sidebar.startSession(resumeId, session);
    expect(client).toBeDefined();
    expect(session.allowedCommandPrograms.size).toBe(0);
  });

  it("sets the approval mode a replaced chat had before the new one accepts a prompt", async () => {
    startControl.setModes = [];
    const sidebar = makeSidebar("/repo");
    sidebar.focused.provider = "vibe";
    sidebar.connectedProviders = sidebar.usableProviders = () => ["vibe"];
    sidebar.providerConnectionState = { vibe: true };
    expect(await sidebar.startSession(undefined, sidebar.focused, "replace", undefined, { pinProvider: true, approvalMode: "agent", effort: "max" })).toBeDefined();
    expect(startControl.efforts.at(-1)).toBe("max");
    expect(startControl.setModes).toEqual(["vibe:agent"]);

    // A worktree chat names the folder it was made from, never a wider one.
    startControl.worktreeOf = [];
    await sidebar.startSession(undefined, sidebar.focused, "replace", undefined, { pinProvider: true });
    sidebar.focused.worktree = { path: "/repo", label: "copy", sourceGitRoot: "/original" };
    await sidebar.startSession(undefined, sidebar.focused, "replace", undefined, { pinProvider: true });
    expect(startControl.worktreeOf).toEqual([undefined, { repository: "/original", folder: path.join("/original") }]);
    sidebar.focused.worktree = { path: "/elsewhere", label: "copy", sourceGitRoot: "/original" };
    expect(sidebar.worktreeOf(sidebar.focused)).toBeUndefined();
  });

  it("retries two transient spawn failures then comes up with no error", async () => {
    startControl.failuresRemaining = 2;
    const sidebar = makeSidebar("/repo");
    const client = await sidebar.startSession(undefined, sidebar.focused);
    expect(client).toBeDefined();
    expect(startControl.starts).toBe(3);
    expect(startControl.disposes).toBe(2);
    expect(startErrors(sidebar)).toEqual([]);
    expect(onboardings(sidebar)).toEqual([]);
    expect(sidebar.pool.has(sidebar.focused)).toBe(true);
    expect(sidebar.focused.priming).toBe(false);
  });

  it("emits exactly one plain error after three spawn failures", async () => {
    startControl.failuresRemaining = 3;
    const sidebar = makeSidebar("/repo");
    const client = await sidebar.startSession(undefined, sidebar.focused);
    expect(client).toBeUndefined();
    expect(startControl.starts).toBe(3);
    expect(startControl.disposes).toBe(3);
    const errors = startErrors(sidebar);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      type: "error",
      text: "Failed to start Grok: Internal error",
    });
    expect(onboardings(sidebar)).toEqual([]);
  });

  async function taggedChat(provider: Session["provider"] = "grok") {
    const cwd = await fs.mkdtemp(path.join(tmpdir(), "mention-start-"));
    onTestFinished(() => fs.rm(cwd, { recursive: true, force: true }));
    vi.stubEnv("GROK_HOME", cwd);
    vi.stubEnv("CODEX_HOME", cwd);
    vi.stubEnv("CLAUDE_CONFIG_DIR", cwd);
    const sidebar = makeSidebar(cwd);
    const sender = sidebar.focused;
    sender.activeSessionId = "lead";
    sender.client = { sessionId: "lead" };
    sidebar.pool.add(sender);
    const id = "tagged-history";
    const recipient = Object.assign(new Session(), { cwd, activeSessionId: id, provider, hasHistory: true });
    sidebar.pool.add(recipient);
    Object.assign(sidebar, {
      chatTargets: new ChatMentionTargets(), openingForMessage: new Map(),
      sessionLoadReservations: new Map(),
      agentSessionDirectory: new AgentSessionDirectory(), agentMessageCounts: new Map([[id, 2]]),
      connectedProviders: () => [provider], usableProviders: () => [provider], providerConnectionState: { [provider]: true },
      authorizedSessionCwds: () => [cwd], resolveLocalRepoTarget: () => undefined,
    });
    const handle = sidebar.chatTargets.suggest({ id, cwd, provider });
    sidebar.chatTargets.authorize("lead", `@Saved<afk-chat-mention handle="${handle}" length="6"/>`);
    beginTurn(sender);
    const send = () => sidebar.agentMessaging().call(sender, "send_message", { handle, text: "Check" });
    return { sidebar, sender, recipient, id, cwd, send };
  }

  it.each(["grok", "codex", "claude", "muse"] as const)("reopens a tagged %s chat through startup without taking the draft", async provider => {
    const { sidebar, sender, recipient, id, send } = await taggedChat(provider);
    const result = await send();
    expect(result.text).toMatch(/^queued:/);
    expect(recipient.client?.sessionId).toBe(id);
    expect(recipient.agentMessages.consecutive).toBe(3);
    expect(recipient.agentMessages.takeReady(false)?.text).toBe("Check");
    expect(recipient.agentMessages.hasApproved).toBe(false);
    expect(startControl.starts).toBe(1);
    expect(sidebar.focused).toBe(sender);
    expect(sidebar.restorePersistedDraft).not.toHaveBeenCalled();
  });

  it.each(["Stop", "sign-in"])("keeps %s recovery while a tagged message checks a live chat's folder", async recovery => {
    const { sidebar, recipient, id, cwd, send } = await taggedChat();
    const original = await sidebar.ensureClient(recipient);
    expect(original?.sessionId).toBe(id);
    sidebar.focused = recipient;
    const turn = beginTurn(recipient);
    let release!: () => void;
    const check = new Promise<boolean>(resolve => { release = () => resolve(true); });
    await sidebar.state.update("grok.sessionMeta", { [id]: { managedWorktreeId: "tree", worktreePath: cwd } });
    sidebar.managedWorktrees = { hasCheckout: vi.fn(() => check) };
    const message = send();
    await vi.waitFor(() => expect(sidebar.managedWorktrees.hasCheckout).toHaveBeenCalledOnce());
    try {
      if (recovery === "Stop") {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const recover = vi.spyOn(sidebar, "recoverUnansweredCancel");
        original.cancel = vi.fn(async () => {});
        await sidebar.onMessage({ type: "cancel" }, "local");
        expect(turn.stopRequested).toBe(true);
        await vi.advanceTimersByTimeAsync(10_000);
        expect(recover).toHaveBeenCalledOnce();
        await recover.mock.results[0].value;
        expect(recipient.turnToken).toBeUndefined();
      } else {
        Object.assign(sidebar, {
          startTurnDiffBaseline: vi.fn(), setStatus: vi.fn(), noteLiveTurnEnded: vi.fn(),
          maybeGenerateTitle: vi.fn(), scheduleStarPrompt: vi.fn(),
        });
        const blocks = [{ type: "text", text: "My prompt" }];
        expect(await sidebar.recoverAuthAndResend(recipient, new Error("Authentication required"), "My prompt", [], blocks)).toBe(true);
        expect(recipient.client?.prompt).toHaveBeenCalledTimes(1);
        expect(recipient.client?.prompt).toHaveBeenCalledWith(blocks);
      }
      expect(startControl.disposes).toBe(1);
      expect(startControl.starts).toBe(2);
      expect(recipient.client !== original).toBe(true);
      expect(recipient.client?.sessionId).toBe(id);
    } finally {
      vi.useRealTimers();
      release();
      await message;
    }
    expect((await message).text).toMatch(/^queued:/);
    expect(recipient.agentMessages.takeReady(false)?.text).toBe("Check");
    expect(recipient.agentMessages.hasMessages).toBe(false);
    expect(startControl.starts).toBe(2);
  });

  it("does not retry a live recipient's failed restart after the folder check", async () => {
    const { sidebar, recipient, id, cwd, send } = await taggedChat();
    await sidebar.ensureClient(recipient);
    await sidebar.state.update("grok.sessionMeta", { [id]: { managedWorktreeId: "tree", worktreePath: cwd } });
    startControl.loadFailuresRemaining = 1;
    sidebar.managedWorktrees = { hasCheckout: async () => {
      await sidebar.startSession(id, recipient);
      return true;
    } };
    sidebar.configureLocalResumeSession = (session: Session) => { session.cwd = cwd; return true; };
    expect((await send()).text).toContain("not queued");
    expect(startControl.starts).toBe(2);
    expect(recipient.agentMessages.hasMessages).toBe(false);
  });

  it.each([false, true])("an in-place start behind a cold wake gets a client even if the wake fails (%s)", async fails => {
    const { sidebar, recipient, id, send } = await taggedChat();
    let release!: () => void;
    startControl.startWait = new Promise<void>(resolve => { release = resolve; });
    startControl.loadFailuresRemaining = Number(fails);
    const message = send();
    await vi.waitFor(() => expect(recipient.priming && !!recipient.client).toBe(true));
    const start = sidebar.startSession(id, recipient, "ensure");
    release();
    const [reply, client] = await Promise.all([message, start]);
    expect(client?.sessionId).toBe(id);
    expect(client === recipient.client).toBe(true);
    expect(startControl.starts).toBe(fails ? 2 : 1);
    expect(reply.text).toContain(fails ? "not queued" : "queued:");
    expect(recipient.agentMessages.hasMessages).toBe(!fails);
  });

  it("joins a restart from a message, the desk and a phone while the active id is cleared", async () => {
    const { sidebar, recipient, id, cwd, send } = await taggedChat();
    Object.assign(sidebar, {
      noticeMissingDesktopWorktree: async () => false, openManagedWorktreeWindow: async () => false,
      followSessionWorkspace: vi.fn(), focusSession: (session: Session) => { sidebar.focused = session; },
      sessionCwdsForRepo: () => [cwd], remoteTargetableCwd: () => true, firstBootScanCompleted: true,
      parkRemoteSession: vi.fn(), dropRemoteVoice: vi.fn(), sweepEmptySessions: vi.fn(), postLocal: vi.fn(),
      focusRemoteSession: (client: string, session: Session) => sidebar.remoteClients.setActive(client, session),
    });
    sidebar.remoteClients.ready("phone");
    sidebar.remoteClients.select("phone", cwd);
    let release!: () => void;
    startControl.startWait = new Promise<void>(resolve => { release = resolve; });
    const restart = sidebar.ensureClient(recipient);
    await vi.waitFor(() => expect(!!recipient.client && recipient.priming && !recipient.activeSessionId).toBe(true));
    // Even an expired claim must not admit another writer during a start.
    sidebar.sessionLoadReservations.get(id).expiresAt = 0;
    const message = send();
    const desk = sidebar.openSession(id, cwd);
    const phone = sidebar.openRemoteSession("phone", id, cwd, false, true);
    expect(recipient.agentMessages.hasMessages).toBe(false);
    release();
    const [client, reply] = await Promise.all([restart, message, desk, phone]);
    expect(startControl.starts).toBe(1);
    expect(client?.sessionId).toBe(id);
    expect(reply.text).toMatch(/^queued:/);
    expect(recipient.agentMessages.takeReady(false)?.text).toBe("Check");
    expect(recipient.agentMessages.hasMessages).toBe(false);
    expect(sidebar.focused === recipient && sidebar.remoteClients.active("phone") === recipient).toBe(true);
    expect(sidebar.sessionLoadReservations.size).toBe(0);
  });

  it("shows a failed wake to the current viewer and keeps the id for the next prompt", async () => {
    const { sidebar, recipient, id, send } = await taggedChat();
    sidebar.focused = recipient;
    startControl.loadFailuresRemaining = 1;
    expect((await send()).text).toContain("not queued");
    expect(startErrors(sidebar)).toMatchObject([{ sessionId: id }]);
    expect(recipient.activeSessionId).toBe(id);
    expect(recipient.agentMessages.hasMessages).toBe(false);
    expect((await sidebar.ensureClient(recipient))?.sessionId).toBe(id);
    expect(startControl.starts).toBe(2);
  });

  it("refuses a delayed restart on another object once a wake owns the live id", async () => {
    const { sidebar, id, cwd, send } = await taggedChat();
    const stale = Object.assign(new Session(), { activeSessionId: id, cwd, hasHistory: true });
    expect((await send()).text).toMatch(/^queued:/);
    expect(!!(await sidebar.ensureClient(stale))).toBe(false);
    expect(startControl.starts).toBe(1);
  });

  it("does not lend a view's reservation to a second restart on the same object", async () => {
    const { sidebar, recipient, id } = await taggedChat();
    const { reservation } = sidebar.reserveSessionLoad(id);
    try {
      const client = await sidebar.resumeReservedSession(id, reservation, recipient);
      expect(client?.sessionId).toBe(id);
      const extra = await sidebar.startSession(id, recipient, "replace");
      expect(!!extra).toBe(false);
      expect(recipient.client === client).toBe(true);
      expect(startControl.starts).toBe(1);
    } finally { sidebar.releaseSessionLoad(id, reservation); }
  });

  it("refuses both the tag and a live handle when Codex stays in a looser mode", async () => {
    const { sidebar, sender, recipient, id, send } = await taggedChat("codex");
    await sidebar.state.update("grok.sessionMeta", { [id]: { provider: "codex", codexAskApproval: true } });
    let release!: () => void;
    startControl.startWait = new Promise<void>(resolve => { release = resolve; });
    const message = send();
    await vi.waitFor(() => expect(!!recipient.client).toBe(true));
    recipient.client!.currentPermissionModeId = recipient.client!.currentModeId = "agent";
    const mode = vi.spyOn(recipient.client!, "setMode").mockRejectedValue(new Error("refused"));
    release();
    expect((await message).text).toContain("approval mode. The message was not queued.");
    expect(mode).toHaveBeenCalledWith("askApproval");
    const { row } = sidebar.liveAgentSessions().find((entry: any) => entry.session === recipient);
    const retry = await sidebar.agentMessaging().call(sender, "send_message", { handle: row.handle, text: "Check" });
    expect(retry.isError).toBe(true);
    expect(recipient.agentMessages.hasMessages).toBe(false);
    recipient.client!.currentPermissionModeId = recipient.client!.currentModeId = "askApproval";
    expect((await send()).text).toMatch(/^queued:/);
  });

  it("does not retry a plain failure once resume replay has begun", async () => {
    // A second attempt after a partial history load would replay onto the
    // partial transcript and duplicate every message — the retry budget ends
    // the moment the resume branch starts emitting.
    startControl.loadFailuresRemaining = 1;
    const sidebar = makeSidebar("/repo");
    const client = await sidebar.startSession("resume-1", sidebar.focused);
    expect(client).toBeUndefined();
    expect(startControl.starts).toBe(1);
    const errors = startErrors(sidebar);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ type: "error", sessionId: "resume-1" });
    expect(onboardings(sidebar)).toEqual([]);
  });

  it("retries a mid-startup death and comes up clean, with no banner", async () => {
    // The best-effort awaits in startup swallow their errors, so a death
    // there completes startup with the pipe already detached. That death
    // must be treated as a startup failure (retry budget), never a silent
    // undefined: recoverAuthAndResend reads silent undefined as "failure
    // already surfaced" and abandons the resend.
    startControl.exitDuringNewSessionRemaining = 1;
    const sidebar = makeSidebar("/repo");
    const client = await sidebar.startSession(undefined, sidebar.focused);
    expect(client).toBeDefined();
    expect(sidebar.focused.client).toBe(client);
    expect(startControl.starts).toBe(2);
    expect(startErrors(sidebar)).toEqual([]);
    expect(sidebar.posted.filter((m: HostMsg) => m.type === "exit")).toEqual([]);
  });

  it("surfaces one error when the process dies mid-startup every time", async () => {
    startControl.exitDuringNewSessionRemaining = 99;
    const sidebar = makeSidebar("/repo");
    const client = await sidebar.startSession(undefined, sidebar.focused);
    startControl.exitDuringNewSessionRemaining = 0;
    expect(client).toBeUndefined();
    expect(sidebar.focused.client).toBeUndefined();
    expect(startControl.starts).toBe(3);
    const errors = startErrors(sidebar);
    expect(errors).toHaveLength(1);
    expect(String((errors[0] as any).text)).toContain("exited during startup");
    expect(sidebar.posted.filter((m: HostMsg) => m.type === "exit")).toEqual([]);
  });

  it("does not retarget a resumed Grok conversation onto a usable Codex", async () => {
    // openSession mints a fresh Session (hasHistory still false) then calls
    // startSession(resumeId). The empty-session fallback used to see that as
    // "nothing to preserve" and hand the Grok row to Codex — then blame Codex
    // for the spawn that followed.
    const sidebar = makeSidebar("/repo");
    sidebar.connectedProviders = vi.fn(() => ["codex"]);
    sidebar.usableProviders = vi.fn(() => ["codex"]);
    sidebar.defaultProviderForProject = vi.fn(() => "codex");
    sidebar.rememberProjectProvider = vi.fn(async () => {});
    sidebar.locateProvider = vi.fn((provider: string) => provider === "codex" ? "codex" : undefined);
    sidebar.focused.provider = "grok";
    sidebar.focused.hasHistory = false;

    const client = await sidebar.startSession("existing-grok-session", sidebar.focused);

    expect(client).toBeUndefined();
    expect(sidebar.focused.provider).toBe("grok");
    expect(sidebar.defaultProviderForProject).not.toHaveBeenCalled();
    expect(startControl.starts).toBe(0);
    expect(startErrors(sidebar)).toEqual([]);
    expect(onboardings(sidebar)).toEqual([
      expect.objectContaining({ type: "onboarding", provider: "grok" }),
    ]);
    expect(String((onboardings(sidebar)[0] as any).state)).not.toMatch(/codex/i);
  });

  it("still retargets a brand-new empty session whose provider cannot answer", async () => {
    const sidebar = makeSidebar("/repo");
    sidebar.connectedProviders = vi.fn(() => ["codex"]);
    sidebar.usableProviders = vi.fn(() => ["codex"]);
    sidebar.defaultProviderForProject = vi.fn(() => "codex");
    sidebar.rememberProjectProvider = vi.fn(async () => {});
    // Refuse the spawn itself — this test only cares that the empty session
    // moved onto Codex before anyone tried to start an agent.
    sidebar.locateProvider = vi.fn(() => undefined);
    sidebar.focused.provider = "grok";
    sidebar.focused.hasHistory = false;

    const client = await sidebar.startSession(undefined, sidebar.focused);

    expect(sidebar.focused.provider).toBe("codex");
    expect(sidebar.defaultProviderForProject).toHaveBeenCalled();
    expect(sidebar.rememberProjectProvider).toHaveBeenCalled();
    expect(client).toBeUndefined();
    expect(startControl.starts).toBe(0);
  });

  it("keeps Ask for approval when an unsent Codex continuation reopens under a new id", async () => {
    // Codex published the continuation's id before anything reached its disk,
    // so the reopen loads nothing and the host moves the chat to a fresh id.
    // The approval choice moves with it and must be applied from there.
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused as Session;
    session.provider = "codex";
    sidebar.providerConnectionState = { grok: false, codex: true };
    sidebar.connectedProviders = vi.fn(() => ["codex"]);
    delete sidebar.updateSessionMeta;
    await sidebar.state.update("grok.sessionMeta", {
      "old-chat": { provider: "codex", promptHandoff: "Carried over from Grok", codexAskApproval: true },
    });
    startControl.setModes = [];
    startControl.loadFailuresRemaining = 1;
    expect(await sidebar.startSession("old-chat", session)).toBeDefined();
    await sidebar.sessionMetaWrites;
    expect(session.activeSessionId).toBe("new-session");
    const meta = sidebar.state.get("grok.sessionMeta", {});
    expect(meta["old-chat"]).toBeUndefined();
    expect(meta["new-session"]).toMatchObject({ codexAskApproval: true });
    expect(startControl.setModes).toContain("codex:askApproval");
  });

  it.each([false, true])("drops Codex startup events without transcript side effects (child: %s)", async (child) => {
    const sidebar = makeSidebar("/repo");
    const session = sidebar.focused as Session;
    session.provider = "codex";
    sidebar.providerConnectionState = { grok: false, codex: true };
    sidebar.connectedProviders = vi.fn(() => ["codex"]);
    const client = await sidebar.startSession(undefined, session);
    expect(client).toBeDefined();
    expect(startErrors(sidebar)).toEqual([]);
    session.replaying = true;
    session.inUserMessage = true;
    const countBefore = session.historyEventCount;
    const bufferBefore = [...session.buffer];
    const postedBefore = [...sidebar.posted];
    sidebar.host.appendLine.mockClear();
    const compactSignal = vi.spyOn(sidebar, "noteAdapterCompactSignal");
    const send = (event: "toolCall" | "toolCallUpdate", call: unknown) => {
      if (child) client.emit("childStream", { childSessionId: "child-1", route: { event, payload: call } });
      else client.emit(event, call);
    };
    send("toolCall", {
      toolCallId: "startup-1", title: "mcp__canva__startup", status: "in_progress",
      rawInput: { command: "connect canva" },
    });
    expect(sidebar.host.appendLine).not.toHaveBeenCalled();
    const forwarded = "[codex-acp forwarded startup error] MCP server `canva` startup was cancelled.";
    send("toolCallUpdate", {
      toolCallId: "startup-1", status: "failed",
      rawOutput: forwarded,
      content: [{ type: "content", content: { type: "text", text: forwarded } }],
    });
    expect(sidebar.host.appendLine).toHaveBeenCalledTimes(1);
    expect(sidebar.host.appendLine).toHaveBeenCalledWith(`[mcp] canva startup failed: ${forwarded}`);
    expect(session.historyEventCount).toBe(countBefore);
    expect(session.inUserMessage).toBe(true);
    expect(session.buffer).toEqual(bufferBefore);
    expect(sidebar.posted).toEqual(postedBefore);
    expect(compactSignal).not.toHaveBeenCalled();

    send("toolCall", {
      toolCallId: "real-1", title: "mcp__canva__list_designs", status: "in_progress", rawInput: {},
    });
    expect(session.historyEventCount).toBe(countBefore + (child ? 0 : 1));
    expect(sidebar.posted.at(-1)).toMatchObject({
      type: child ? "childStream" : "toolCall", call: { toolCallId: "real-1" },
    });
  });

  // Every Antigravity start authenticates with the way the person chose, and
  // with nothing stored for it starts no server: `authenticate` and the
  function googleAgySidebar() {
    const sidebar = makeSidebar("/repo");
    sidebar.connectedProviders = sidebar.usableProviders = () => ["agy"];
    sidebar.providerConnectionState = { agy: true };
    sidebar.focused.provider = "agy";
    sidebar.locateProvider = vi.fn(() => sidebar.installedAgyCli());
    sidebar.agyGoogleAvailable.mockResolvedValue(true);
    sidebar.context.extensionVersion = "4.17.3";
    sidebar.postLocal = vi.fn();
    sidebar.deviceLogins = new Map();
    sidebar.startDeviceLogin = vi.fn(async () => {});
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, "");
    return sidebar;
  }

  it("installs at the next Google chat and shares the running install across two chats", async () => {
    const sidebar = googleAgySidebar();
    let complete!: (installed: { binary: string; version: string }) => void;
    const install = vi.spyOn(agyLifecycle, "installAgyCli").mockImplementation(() => new Promise(resolve => { complete = resolve; }));
    const other = new Session();
    other.provider = "agy";
    other.cwd = "/repo";
    const first = sidebar.startSession(undefined, sidebar.focused);
    const second = sidebar.startSession(undefined, other);
    await vi.waitFor(() => expect(install).toHaveBeenCalledOnce());
    expect(startControl.agyPrograms).toEqual([]);
    expect(install).toHaveBeenCalledOnce();
    complete({ binary: "fake agy", version: "1.5.8" });
    expect((await Promise.all([first, second])).map(client => client.pickerModes)).toEqual([
      ["agent", "acceptEdits", "auto", "plan", "yolo"], ["agent", "acceptEdits", "auto", "plan", "yolo"],
    ]);
    expect(startControl.agyPrograms).toEqual(["cli", "cli"]);
  });

  it("shows CLI install failure and retries on the next chat", async () => {
    const sidebar = googleAgySidebar();
    const install = vi.spyOn(agyLifecycle, "installAgyCli").mockRejectedValueOnce(new Error("Disk full."))
      .mockResolvedValueOnce({ binary: "fake agy", version: "1.5.8" });
    expect(await sidebar.startSession()).toBeUndefined();
    expect(sidebar.posted).toContainEqual({ type: "error", text: "Couldn't install the Antigravity CLI: Disk full." });
    expect(startControl.agyPrograms).toEqual([]);
    expect(await sidebar.startSession()).toBeDefined();
    expect(startControl.agyPrograms).toEqual(["cli"]);
    expect(install).toHaveBeenCalledTimes(2);
  });

  it("names the requested conversation when Antigravity installation fails", async () => {
    const sidebar = googleAgySidebar();
    vi.spyOn(agyLifecycle, "installAgyCli").mockRejectedValueOnce(new Error("Disk full."));
    expect(await sidebar.startSession("agy-history")).toBeUndefined();
    expect(sidebar.posted).toContainEqual({
      type: "error", sessionId: "agy-history", text: "Couldn't install the Antigravity CLI: Disk full.",
    });
  });

  it("installs agy and opens saved server history directly with Google sign-in", async () => {
    const sidebar = googleAgySidebar();
    sidebar.connectedProviders = sidebar.usableProviders = () => [];
    await sidebar.state.update("grok.sessionMeta", { "server-history": { agyProgram: "server" } });
    const install = vi.spyOn(agyLifecycle, "installAgyCli").mockResolvedValue({ binary: "fake agy", version: "1.5.8" });
    expect(await sidebar.startSession("server-history")).toBeDefined();
    expect(sidebar.focused.activeSessionId).toBe("server-history");
    expect(startControl.agyPrograms).toEqual(["server"]);
    expect(startControl.explicitAuth).toEqual(["oauth-personal"]);
    expect(install).toHaveBeenCalledOnce();
  });

  it.each(["linux", "darwin", "win32"])("updates agy after the first chat on %s without holding the next one", async platform => {
    Object.defineProperty(process, "platform", { value: platform });
    vi.useFakeTimers();
    onTestFinished(() => vi.useRealTimers());
    const sidebar = googleAgySidebar();
    sidebar.installedAgyCli.mockReturnValue("fake agy");
    await sidebar.state.update("grok.agyCliLastUpdateVersion", "4.17.2");
    let finish!: () => void;
    const update = vi.spyOn(agyLifecycle, "updateAgyCliOnUpgrade").mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const version = vi.spyOn(agyLifecycle, "readAgyCliVersion").mockResolvedValue("1.5.8");
    sidebar.rereadProviderModels = vi.fn(async () => {});
    let ready!: () => void;
    startControl.startWait = new Promise<void>(resolve => { ready = resolve; });
    sidebar.startModelRefresh();
    const chat = sidebar.startSession();
    await vi.advanceTimersByTimeAsync(3500);
    expect(update).not.toHaveBeenCalled();
    ready();
    expect(await chat).toBeDefined();
    await vi.advanceTimersByTimeAsync(100);
    expect(update).toHaveBeenCalledWith("fake agy", "4.17.3", "4.17.2", expect.any(Function), expect.any(Function),
      expect.objectContaining({ signal: expect.anything() }));
    const other = new Session();
    other.provider = "agy";
    other.cwd = "/repo";
    const second = sidebar.startSession(undefined, other);
    const reading = sidebar.refreshAgyCliVersion();
    await vi.advanceTimersByTimeAsync(0);
    expect(startControl.agyPrograms).toEqual(["cli", "cli"]);
    expect(startControl.disposes).toBe(0);
    expect(version).toHaveBeenCalledWith("fake agy");
    finish();
    await reading;
    expect(await second).toBeDefined();
    expect(update).toHaveBeenCalledOnce();
  });

  it("starts CLI sign-in on a desk and gives an unattended phone a reason", async () => {
    startControl.agyCliNeedsLogin = true;
    const phone = googleAgySidebar();
    phone.installedAgyCli.mockReturnValue("fake agy");
    phone.postAgyChoice = vi.fn();
    expect(await phone.startSession(undefined, phone.focused, "replace", undefined, { agyRemoteClientId: "phone" })).toBeUndefined();
    expect(phone.startDeviceLogin).not.toHaveBeenCalled();
    expect(phone.postAgyChoice).toHaveBeenCalledWith(expect.stringContaining("workspace computer"), expect.anything());
    const desk = googleAgySidebar();
    desk.installedAgyCli.mockReturnValue("fake agy");
    await desk.state.update("grok.sessionMeta", { "server-history": { agyProgram: "server" } });
    expect(await desk.startSession("server-history")).toBeUndefined();
    expect(desk.focused.activeSessionId).toBe("server-history");
    expect(desk.startDeviceLogin).toHaveBeenCalledWith("agy", "fake agy", undefined, { remote: false, agyProfile: "server" });
  });

  // Pawel, 2026-11-30: "make sure we don't present our custom auto mode when
  // providers auto mode is available". Antigravity's Auto replaces Auto accept.
  it.each(["remembered", "new install", "existing install"])("starts a Google chat in Antigravity's own Auto for %s", async source => {
    const sidebar = googleAgySidebar();
    sidebar.installedAgyCli.mockReturnValue("fake agy");
    sidebar.defaultModeCohort = source === "new install" ? "new" : "existing";
    if (source === "remembered") {
      sidebar.host.getConfiguration.mockReturnValue({
        get: (key: string, fallback: unknown) => key === "defaultMode" ? "yolo" : fallback,
        inspect: () => undefined, update: vi.fn(async () => {}),
      });
    }
    // The first paint, before the CLI starts, already says Auto.
    expect(sidebar.displayMode(sidebar.focused)).toBe("auto");
    // ...and so does every frame while it starts, with nothing answered for the user meanwhile.
    const modes: { modeId: string; autoApprove: boolean }[] = [];
    const emit = sidebar.emit.bind(sidebar);
    sidebar.emit = (session: Session, message: HostMsg) => {
      if (message.type === "modeChanged") modes.push({ modeId: message.modeId, autoApprove: session.autoApprove });
      return emit(session, message);
    };
    const client = await sidebar.startSession();
    expect(modes[0]).toEqual({ modeId: "auto", autoApprove: false });
    expect(modes.map(mode => mode.modeId)).not.toContain("yolo");
    // What the composer actually receives, the CLI's own Agent report at session/new included.
    const delivered = sidebar.posted.filter((m: HostMsg) => m.type === "modeChanged").map((m: any) => m.modeId);
    expect(delivered.length).toBeGreaterThan(0);
    expect(new Set(delivered)).toEqual(new Set(["auto"]));
    expect(client.pickerModes).toEqual(["agent", "acceptEdits", "auto", "plan", "yolo"]);
    expect(client.currentModeId).toBe("auto");
    expect(sidebar.displayMode(sidebar.focused)).toBe("auto");
    expect(sidebar.focused.autoApprove).toBe(false);
    // The start is not a pick: an older CLI without Auto still starts in Auto accept.
    expect(sidebar.state.get("grok.defaultModeByProvider")).toBeUndefined();
  });

  it.each([
    ["google", "existing", false, "agent"], ["google", "new", false, "agent"],
    ["api-key", "existing", false, "agent"], ["api-key", "new", false, "agent"],
  ] as const)("shows and starts %s %s with Auto offered=%s in %s", async (method, cohort, auto, expected) => {
    const sidebar = googleAgySidebar();
    sidebar.installedAgyCli.mockReturnValue("fake agy");
    sidebar.agySavedKey = vi.fn(async () => "fake-key");
    sidebar.defaultModeCohort = cohort;
    await sidebar.state.update("grok.agySignInMethod", method);
    startControl.agyCliModes = ["default", "accept-edits", "plan", ...(auto ? ["auto"] : [])];
    await sidebar.startSession();
    expect(sidebar.displayMode(sidebar.focused)).toBe(expected);
    const providers = sidebar.providerStateMessage().providers;
    expect(providers.find((provider: any) => provider.id === "agy").agyDefaultMode).toBe(expected);
    expect(sidebar.state.get("grok.defaultModeByProvider")).toBeUndefined();
  });

  it("keeps a Bypass permissions choice made specifically for Antigravity", async () => {
    const sidebar = googleAgySidebar();
    await sidebar.state.update("grok.agySignInMethod", "api-key");
    sidebar.host.getConfiguration.mockReturnValue({
      get: (key: string, fallback: unknown) => key === "defaultMode" ? "yolo" : fallback,
      inspect: () => undefined, update: vi.fn(async () => {}),
    });
    expect(sidebar.displayMode(sidebar.focused)).toBe("agent");
    await sidebar.state.update("grok.defaultModeByProvider", { agy: "yolo" });
    expect(sidebar.displayMode(sidebar.focused)).toBe("yolo");
  });

  it("starts an Antigravity key chat in Agent when Auto was picked under Google, since a key brings no Auto", async () => {
    const sidebar = googleAgySidebar();
    await sidebar.state.update("grok.defaultModeByProvider", { agy: "auto" });
    expect(sidebar.displayMode(sidebar.focused)).toBe("auto");
    await sidebar.state.update("grok.agySignInMethod", "api-key");
    expect(sidebar.displayMode(sidebar.focused)).toBe("agent");
  });

  // Pawel, 2026-11-23: "I choosed Auto for Gemini and the next Gemini session
  // had Agent". Only Agent and Auto accept were kept, and only Auto accept was
  // switched to at the start.
  it.each(["auto", "acceptEdits"])("starts the next chat in the %s picked in the last one, never in Plan", async mode => {
    const sidebar = googleAgySidebar();
    sidebar.installedAgyCli.mockReturnValue("fake agy");
    await sidebar.startSession();
    await sidebar.setMode(mode, sidebar.focused);
    await sidebar.setMode("plan", sidebar.focused);
    expect(sidebar.state.get("grok.defaultModeByProvider")).toEqual({ agy: mode });
    const next = new Session();
    next.provider = "agy";
    next.cwd = "/repo";
    sidebar.focused = next;
    // The first paint, before the CLI starts, already says where it will be.
    expect(sidebar.displayMode(next)).toBe(mode);
    const client = await sidebar.startSession(undefined, next);
    expect(client.currentModeId).toBe(mode);
    expect(sidebar.displayMode(next)).toBe(mode);
    expect(next.autoApprove).toBe(false);
  });

  it("starts Antigravity in its offered Auto mode after Auto was picked in Claude", async () => {
    const sidebar = googleAgySidebar();
    sidebar.installedAgyCli.mockReturnValue("fake agy");
    sidebar.host.getConfiguration.mockReturnValue({
      get: (key: string, fallback: unknown) => key === "defaultMode" ? "auto" : fallback,
      inspect: () => undefined, update: vi.fn(async () => {}),
    });
    await sidebar.state.update("grok.defaultModeByProvider", { claude: "auto" });
    expect(sidebar.displayMode(sidebar.focused)).toBe("auto");
    const client = await sidebar.startSession();
    expect(client.currentModeId).toBe("auto");
    expect(sidebar.displayMode(sidebar.focused)).toBe("auto");
  });

  // ...and the reverse: Antigravity's Auto never becomes the shared Auto that starts Claude in its own.
  it("keeps an Antigravity Auto pick out of the shared setting; Agent still reaches it", async () => {
    const sidebar = googleAgySidebar();
    sidebar.installedAgyCli.mockReturnValue("fake agy");
    const update = vi.fn(async () => {});
    sidebar.host.getConfiguration.mockReturnValue({
      get: (_key: string, fallback: unknown) => fallback, inspect: () => undefined, update,
    });
    await sidebar.startSession();
    await sidebar.setMode("auto", sidebar.focused);
    expect(sidebar.state.get("grok.defaultModeByProvider")).toEqual({ agy: "auto" });
    await sidebar.setMode("agent", sidebar.focused);
    expect(update.mock.calls.filter(([key]) => key === "defaultMode").map(([, value]) => value)).toEqual(["agent"]);
  });

  // Pawel, 2026-11-30: keep it beside Antigravity's Auto, "call it Bypass ... so people don't confuse it with Auto".
  it("offers Bypass permissions beside Antigravity's Auto and starts the next chat in it once picked", async () => {
    const sidebar = googleAgySidebar();
    sidebar.installedAgyCli.mockReturnValue("fake agy");
    const client = await sidebar.startSession();
    expect(client.pickerModes).toEqual(["agent", "acceptEdits", "auto", "plan", "yolo"]);
    await sidebar.setMode("yolo", sidebar.focused);
    expect(sidebar.displayMode(sidebar.focused)).toBe("yolo");
    expect(sidebar.focused.autoApprove).toBe(true);
    expect(sidebar.state.get("grok.defaultModeByProvider")).toEqual({ agy: "yolo" });
    const next = new Session();
    next.provider = "agy";
    next.cwd = "/repo";
    sidebar.focused = next;
    expect(sidebar.displayMode(next)).toBe("yolo");
    sidebar.posted.length = 0;
    const nextClient = await sidebar.startSession(undefined, next);
    expect(new Set(sidebar.posted.filter((m: HostMsg) => m.type === "modeChanged").map((m: any) => m.modeId))).toEqual(new Set(["yolo"]));
    expect(nextClient.currentModeId).toBe("agent");
    expect(next.autoApprove).toBe(true);
  });

  it("answers only allow once in an older CLI's Auto accept and leaves plan reviews for the person", async () => {
    startControl.agyCliModes = ["default", "accept-edits", "plan"];
    const sidebar = googleAgySidebar();
    sidebar.installedAgyCli.mockReturnValue("fake agy");
    const client = await sidebar.startSession();
    const session = sidebar.focused;
    expect(client.pickerModes).toEqual(["agent", "acceptEdits", "plan", "yolo"]);
    await sidebar.setMode("acceptEdits", session);
    expect(client.currentModeId).toBe("acceptEdits");
    expect(session.autoApprove).toBe(false);
    await sidebar.setMode("yolo", session);
    expect(client.currentModeId).toBe("agent");
    expect(sidebar.displayMode(session)).toBe("yolo");
    const request = (id: number, kind: string, allowOnce = true) => client.emit("permissionRequest", {
      id, toolCall: { toolCallId: "tool-" + id, kind, title: "Please review", rawInput: { plan: "Plan text" } },
      options: [
        { optionId: "always", kind: "allow_always", name: "Always" },
        ...(allowOnce ? [{ optionId: "once", kind: "allow_once", name: "Once" }] : []),
        { optionId: "deny", kind: "reject_once", name: "Deny" },
      ],
    });
    request(1, "edit");
    request(2, "switch_mode");
    request(3, "edit", false);
    expect(client.respondPermission.mock.calls).toEqual([[1, "once"]]);
    expect([...session.pendingPermissions.keys()]).toEqual([2, 3]);
  });

  it("starts agy for key auth with the saved key only in the environment", async () => {
    const sidebar = googleAgySidebar();
    const key = "test-session-key";
    sidebar.installedAgyCli.mockReturnValue("fake agy");
    sidebar.agySavedKey = vi.fn(async () => key);
    await sidebar.state.update("grok.agySignInMethod", "api-key");
    startControl.startupAuths = [];
    startControl.startEnvs = [];
    const client = await sidebar.startSession();
    expect(client?.provider).toBe("agy");
    expect(startControl.agyPrograms).toEqual(["server"]);
    expect(startControl.startupAuths).toEqual([{ methodId: "gemini-api-key" }]);
    expect(startControl.startEnvs[0]?.GEMINI_API_KEY).toBe(key);
    client.emit("stderr", "key=" + key);
    expect(sidebar.host.append).toHaveBeenCalledWith("key=[redacted]");
    expect(JSON.stringify(sidebar.posted)).not.toContain(key);
  });

  // Claude Code's native Auto is the default for a new conversation where no
  // mode was chosen; it still asks about what it judges risky, so the host
  // does not answer for the person.
  describe("Claude's native Auto at the start of a conversation", () => {
    function claudeSidebar(defaultMode?: string): any {
      const sidebar = makeSidebar("/repo");
      sidebar.providerConnectionState = { claude: true };
      sidebar.connectedProviders = vi.fn(() => ["claude"]);
      sidebar.usableProviders = vi.fn(() => ["claude"]);
      sidebar.focused.provider = "claude";
      sidebar.host.getConfiguration = vi.fn(() => ({
        get: (key: string, fallback: unknown) => key === "defaultMode" && defaultMode !== undefined ? defaultMode : fallback,
        inspect: () => undefined,
        update: vi.fn(async () => {}),
      }));
      startControl.setModes = [];
      startControl.claudeAutoUnsupported = false;
      return sidebar;
    }
    const modes = (sidebar: any) => sidebar.posted.filter((message: HostMsg) => message.type === "modeChanged");

    it("starts in Auto when no mode was chosen, from the first frame", async () => {
      const sidebar = claudeSidebar();
      await sidebar.startSession(undefined, sidebar.focused);
      expect(startControl.setModes).toEqual(["claude:auto"]);
      expect(modes(sidebar).map((message: any) => message.modeId)).not.toContain("agent");
      expect(modes(sidebar).at(-1)).toMatchObject({ modeId: "auto", modes: ["agent", "auto", "plan", "yolo"] });
      expect(sidebar.focused.autoApprove).toBe(false);
    });

    it("keeps an explicit agent", async () => {
      const sidebar = claudeSidebar("agent");
      await sidebar.startSession(undefined, sidebar.focused);
      expect(startControl.setModes).toEqual([]);
      expect(modes(sidebar).at(-1)).toMatchObject({ modeId: "agent" });
    });

    // Pawel, 2026-11-30: "make sure the default is Claude's Auto not Bypass".
    // The shared default is set by a pick in any agent, so only Claude's own pick starts Bypass permissions.
    it("starts in Auto, not Bypass permissions, when Auto accept was picked in another agent", async () => {
      const sidebar = claudeSidebar("yolo");
      await sidebar.startSession(undefined, sidebar.focused);
      expect(startControl.setModes).toEqual(["claude:auto"]);
      expect(modes(sidebar).map((message: any) => message.modeId)).not.toContain("yolo");
      expect(sidebar.focused.autoApprove).toBe(false);
    });

    it("starts in Bypass permissions when it was picked in Claude", async () => {
      const sidebar = claudeSidebar("yolo");
      await sidebar.state.update("grok.defaultModeByProvider", { claude: "yolo" });
      await sidebar.startSession(undefined, sidebar.focused);
      expect(startControl.setModes).toEqual([]);
      expect(modes(sidebar).at(-1)).toMatchObject({ modeId: "yolo" });
      expect(sidebar.focused.autoApprove).toBe(true);
    });

    it("settles once on Agent mode when the model has no Auto, and does not ask again this run", async () => {
      startControl.claudeAutoUnsupported = true;
      const sidebar = claudeSidebar();
      startControl.claudeAutoUnsupported = true;
      await sidebar.startSession(undefined, sidebar.focused);
      expect(startControl.setModes).toEqual(["claude:auto", "claude:agent"]);
      expect(modes(sidebar).at(-1)).toMatchObject({ modeId: "agent" });
      // Never the adapter's Accept edits, which this host would answer for.
      expect(sidebar.focused.autoApprove).toBe(false);
      startControl.setModes = [];
      const next = new Session();
      next.provider = "claude";
      next.cwd = "/repo";
      sidebar.focused = next;
      await sidebar.startSession(undefined, next);
      expect(startControl.setModes).toEqual([]);
      expect(modes(sidebar).at(-1)).toMatchObject({ modeId: "agent" });
    });

    // One agent's pick used to rewrite the shared default every agent starts in.
    it("keeps Claude's Auto after Agent is picked in a Grok chat; an agent never picked follows the last pick", async () => {
      const sidebar = claudeSidebar();
      const config: Record<string, unknown> = {};
      sidebar.host.getConfiguration = vi.fn(() => ({
        get: (key: string, fallback: unknown) => key in config ? config[key] : fallback,
        inspect: (key: string) => ({ key, globalValue: config[key] }),
        update: vi.fn(async (key: string, value: unknown) => { config[key] = value; }),
      }));
      await sidebar.startSession(undefined, sidebar.focused);
      await sidebar.setMode("auto", sidebar.focused);
      const grok = new Session();
      grok.provider = "grok";
      grok.cwd = "/repo";
      sidebar.focused = grok;
      sidebar.providerConnectionState = { claude: true, grok: true };
      sidebar.connectedProviders = sidebar.usableProviders = vi.fn(() => ["claude", "grok"]);
      await sidebar.startSession(undefined, grok);
      await sidebar.setMode("agent", grok);
      await vi.waitFor(() => expect(config.defaultMode).toBe("agent"));
      expect(sidebar.state.get("grok.defaultModeByProvider")).toEqual({ claude: "auto", grok: "agent" });
      startControl.setModes = [];
      const next = new Session();
      next.provider = "claude";
      next.cwd = "/repo";
      sidebar.focused = next;
      await sidebar.startSession(undefined, next);
      expect(startControl.setModes).toEqual(["claude:auto"]);
      expect(modes(sidebar).at(-1)).toMatchObject({ modeId: "auto" });
      expect(sidebar.defaultModeForProvider("codex")).toBe("agent");
    });

    it("picking Auto by hand on a model without it says so and stays in Agent mode", async () => {
      const sidebar = claudeSidebar("agent");
      await sidebar.startSession(undefined, sidebar.focused);
      startControl.claudeAutoUnsupported = true;
      sidebar.reportRequester = vi.fn();
      await sidebar.setMode("auto", sidebar.focused);
      expect(startControl.setModes).toEqual(["claude:auto", "claude:agent"]);
      expect(modes(sidebar).at(-1)).toMatchObject({ modeId: "agent" });
      expect(sidebar.reportRequester).toHaveBeenCalledWith(undefined, "warning", expect.stringContaining("Auto mode isn't available for this model"));
    });
  });

  it("keeps a conversation's helpers through a restart of its agent and retires them with the conversation", async () => {
    const sidebar = makeSidebar("/repo");
    const session: Session = sidebar.focused;
    await sidebar.startSession("a-chat", session);
    sidebar.agentHelpers = { stopAll: vi.fn(async () => {}), working: false };
    await sidebar.startSession("a-chat", session);
    expect(sidebar.agentHelpers.stopAll).not.toHaveBeenCalled();
    await sidebar.startSession(undefined, session);
    expect(sidebar.agentHelpers.stopAll).toHaveBeenCalledWith(session, true, expect.any(String));
  });

  it("emits onboarding on the first credential failure and does not retry", async () => {
    startControl.failWith = "401 Unauthorized";
    startControl.failuresRemaining = 5;
    const sidebar = makeSidebar("/repo");
    const began = Date.now();
    const client = await sidebar.startSession(undefined, sidebar.focused);
    const elapsed = Date.now() - began;
    expect(client).toBeUndefined();
    expect(startControl.starts).toBe(1);
    expect(elapsed).toBeLessThan(250);
    expect(startErrors(sidebar)).toEqual([]);
    expect(onboardings(sidebar)).toHaveLength(1);
    expect(onboardings(sidebar)[0]).toMatchObject({ type: "onboarding" });
  });

  it.each([true, false])("tells an empty chat what the other agents offer when its own cannot start (other agent connected: %s)", async other => {
    startControl.failWith = "401 Unauthorized";
    startControl.failuresRemaining = 1;
    const sidebar = makeSidebar("/repo");
    sidebar.usableProviders = () => other ? ["claude", "grok"] : ["grok"];
    await sidebar.state.update("grok.providerModelCache", { claude: { models: [{ modelId: "opus", name: "Opus" }] } });
    expect(await sidebar.startSession(undefined, sidebar.focused)).toBeUndefined();
    const sent = sidebar.posted.filter((message: HostMsg) => message.type === "otherAgentModels");
    expect(sent.map((message: any) => message.models.map((m: any) => [m.provider, m.modelId]))).toEqual(other ? [[["claude", "opus"]]] : []);
    // A chat that starts names its own list; a reopened one belongs to its agent.
    sidebar.posted.length = 0;
    await sidebar.startSession(undefined, sidebar.focused);
    startControl.failuresRemaining = 1;
    await sidebar.startSession("old-chat", sidebar.focused);
    expect(sidebar.posted.some((message: HostMsg) => message.type === "otherAgentModels")).toBe(false);
  });
});
