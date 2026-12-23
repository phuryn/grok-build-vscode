import { expect, it, vi } from "vitest";
import { GrokSidebar } from "../src/sidebar";
import { RemoteClientState } from "../src/remote-client-state";
import { Session } from "../src/session";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { AsyncSerialQueue } from "../src/async-serial";
import { normalizeFsPath } from "../src/worktree";
import { defaultFs } from "../src/sessions";

it("selects the requested project and starts New without opening its newest conversation", async () => {
  const sidebar = Object.create(GrokSidebar.prototype) as any;
  sidebar.focused = new Session();
  sidebar.remoteClients = new RemoteClientState("/alpha");
  sidebar.remoteClients.ready("view");
  sidebar.remoteVoice = new Map();
  sidebar.localRepoCatalogEntries = () => [{ cwd: "/beta", available: true }];
  sidebar.parkRemoteSession = vi.fn();
  sidebar.sendRemoteRepoCatalog = vi.fn();
  sidebar.buildSessionsList = vi.fn(() => ({ type: "sessions", entries: [{ id: "newest", cwd: "/beta", updatedAt: 1 }] }));
  sidebar.pool = new Set();
  sidebar.continuationMeta = () => undefined;
  sidebar.openRemoteSession = vi.fn(async () => {});
  sidebar.newRemoteSession = vi.fn(async () => expect(sidebar.remoteClients.cwd("view")).toBe("/beta"));
  await sidebar.onMessage({ type: "selectRepo", cwd: "/beta", newSession: true, draftId: "draft" }, "remote", "view");
  expect(sidebar.newRemoteSession).toHaveBeenCalledOnce();
  expect(sidebar.openRemoteSession).not.toHaveBeenCalled();
  expect(sidebar.buildSessionsList).not.toHaveBeenCalled();
});

it("confirms a palette agent switch on the desk before switching", async () => {
  const sidebar = Object.create(GrokSidebar.prototype) as any;
  const session = new Session();
  session.hasHistory = true;
  session.client = { availableModels: [{ modelId: "grok-build" }], currentModelId: "grok-build" } as any;
  sidebar.modelsForSession = () => [{ modelId: "opus", name: "Opus", provider: "claude" }];
  sidebar.switchModel = vi.fn(async () => {});
  sidebar.host = {
    showQuickPick: vi.fn(async items => items[0]),
    showWarningMessage: vi.fn().mockResolvedValueOnce(undefined).mockResolvedValueOnce("Continue"),
  };
  await sidebar.pickModel(session);
  expect(sidebar.host.showWarningMessage).toHaveBeenCalledWith(
    expect.stringMatching(/Continue with[\s\S]*read-only/), { modal: true }, "Continue");
  expect(sidebar.switchModel).not.toHaveBeenCalled();
  await sidebar.pickModel(session);
  expect(sidebar.switchModel).toHaveBeenCalledOnce();
  expect(sidebar.switchModel).toHaveBeenCalledWith("opus", session, undefined, "claude");
});

// Keep the real project switch, empty-session reuse, preference lookup and
// remote frame order. Only providers, the catalog and the transport are fake.
it.each([
  { where: "worktree", enabled: true, git: true, expected: "worktree", writes: 1 },
  { where: "project", enabled: true, git: true, expected: "project", writes: 1 },
  { where: undefined, enabled: true, git: true, expected: "worktree", writes: 0 },
  { where: "unknown", enabled: true, git: true, expected: "project", writes: 0 },
  { where: "worktree", enabled: false, git: true, expected: "project", writes: 0 },
  { where: "worktree", enabled: true, git: false, expected: "project", writes: 0 },
  { where: "worktree", enabled: true, git: true, expected: "worktree", writes: 1, local: true },
  { where: undefined, enabled: true, git: true, expected: "worktree", writes: 0, local: true },
])("applies $where before reusing an empty chat ($enabled, $git, local=$local)", async ({ where, enabled, git, expected, writes, local }) => {
  const cwd = mkdtempSync(join(tmpdir(), "project-where-"));
  // The runner may put its temporary fixtures beneath a checkout. Only the
  // fixture's own Git marker belongs to this project; ignore ambient ancestors.
  const exists = defaultFs.existsSync.bind(defaultFs);
  const isolated = vi.spyOn(defaultFs, "existsSync").mockImplementation(p =>
    basename(p) === ".git" && normalizeFsPath(p) !== normalizeFsPath(join(cwd, ".git")) ? false : exists(p));
  try {
    if (git) mkdirSync(join(cwd, ".git"));
    const session = new Session();
    session.activeSessionId = "unused";
    session.client = {} as any;
    const remoteClients = new RemoteClientState("/alpha");
    remoteClients.ready("view");
    let remembered = { [normalizeFsPath(cwd)]: { where: where === undefined || where === "project" ? "worktree" : "project" } };
    const frames: any[] = [];
    const update = vi.fn(async (_key: string, value: typeof remembered) => { remembered = value; });
    const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
      focused: new Session(), remoteClients, pool: new Set([session]),
      host: { canSwitchWorkspaceFolder: true }, localWorkspaceSwitchQueue: new AsyncSerialQueue(),
      workspaceRoot: () => cwd, view: { webview: { postMessage: (msg: unknown) => frames.push(msg) } },
      postLocal: (msg: unknown) => frames.push(msg), postDesktopMainDraftScope: () => {},
      stopSplitSidebarVoice: () => {}, localPreviewChips: () => [], postMode: () => {},
      parkFocused: () => {}, restoreClosedDesktopDraft: () => {}, persistWorktreeBinding: async () => {},
      sweepEmptySessions: () => {}, postSessionsList: () => {},
      emitLocalTransient: (_session: Session, msg: unknown) => frames.push(msg),
      localRepoCatalogEntries: () => [{ cwd, available: true }],
      openWorkspaceFolders: () => [cwd], appPurpose: () => "coding",
      managedWorktreePreferences: () => ({ enabled }),
      state: { get: (key: string, fallback: unknown) => key === "grok.worktreeWhere" ? remembered : fallback, update },
      sessionCwd: () => cwd, sessionHasLiveOwner: () => false, pendingPromptHandoff: () => undefined,
      clearSettledCliUpdates: () => {}, parkRemoteSession: () => {}, dropRemoteVoice: () => {},
      sendRemoteRepoCatalog: () => {}, postRepoCatalog: () => {},
      touch: () => {}, markRead: () => {}, refreshWorkflowCompletions: () => {},
      sessionIdentityFrame: () => ({ type: "session", sessionId: "unused", provider: "grok", models: [] }),
      uiSnapshot: () => [], remoteActiveSessionId: () => "unused",
      buildSessionsList: () => ({ type: "sessions", entries: [], activeId: "unused" }),
      remoteWorktreeFileBinding: () => ({}), resolveLocalRepoTarget: () => ({ cwd }),
      sessionDisplayName: () => "New session", sessionIsNewChat: () => true,
      turnForkSupported: () => false, emitEditorSession: () => {}, editorChatFor: () => undefined,
      restorePersistedDraft: () => {},
      sendRemoteSession: (_session: Session, msg: unknown) => frames.push(msg),
      sendRemoteClient: (_id: string, msg: unknown) => frames.push(msg),
    });
    const onCreated = (id: string) => frames.push({ type: "composerDraftSession", sessionId: id });
    if (local) await sidebar.selectLocalRepoForNew(cwd, onCreated, where);
    else await sidebar.selectRemoteRepo("view", cwd, { where, onCreated });
    expect(local ? sidebar.focused : remoteClients.active("view")).toBe(session);
    expect(update).toHaveBeenCalledTimes(writes);
    expect(remembered[normalizeFsPath(cwd)].where).toBe(expected);
    const options = frames.findIndex(msg => msg.type === "desktopWorktreeState");
    const bound = frames.findIndex(msg => msg.type === "composerDraftSession");
    expect(options).toBeGreaterThan(frames.findIndex(msg => msg.type === "sessionName"));
    expect(bound).toBeGreaterThan(options);
    expect(frames[options]).toMatchObject({ where: expected, canChoose: enabled && git });
  } finally {
    isolated.mockRestore();
    rmSync(cwd, { recursive: true, force: true });
  }
});

it.each([false, true])("tells a remote page that New holds none of the last chat's files before it can send (reuse: %s)", async reused => {
  // The page kept showing them, and the first prompt went without them.
  const remoteClients = new RemoteClientState("/beta");
  remoteClients.ready("view");
  const left = new Session();
  left.chips = [{ id: "file", path: "/alpha/notes.txt", relPath: "notes.txt" }] as any;
  const unused = new Session();
  unused.activeSessionId = "unused";
  remoteClients.setActive("view", left);
  const frames: any[] = [];
  const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
    focused: new Session(), remoteClients, workspaceRoot: () => "/beta", clearSettledCliUpdates: () => {}, parkRemoteSession: () => {},
    dropRemoteVoice: () => {}, findUnusedEmptySession: () => reused ? { session: unused, id: "unused", cwd: "/beta" } : undefined,
    defaultProviderForProject: () => "grok",
    emit: (_session: Session, msg: unknown) => frames.push(msg), sendRemoteClient: (_id: string, msg: unknown) => frames.push(msg),
    startSession: async (_id: unknown, session: Session) => { session.activeSessionId = reused ? "unused" : "fresh"; }, persistWorktreeBinding: async () => {},
    sweepEmptySessions: () => {}, sessionCwd: () => "/beta", postRepoCatalog: () => {}, sendRemoteSessionList: () => {}, setSessionCwd: () => {},
  });
  await sidebar.newRemoteSession("view", true, (id: string) => frames.push({ type: "composerDraftSession", sessionId: id }));
  expect(frames).toEqual([{ type: "clearMessages" }, { type: "chips", chips: [] }, { type: "composerDraftSession", sessionId: reused ? "unused" : "fresh" }]);
  expect(left.chips).toHaveLength(1);
});

it.each([false, true])("clears the local composer's previous image before New binds (reuse: %s)", async reused => {
  const left = new Session();
  left.chips = [{ id: "image", path: "/alpha/image.png", relPath: "Image #1", imageIndex: 1 }] as any;
  const unused = new Session();
  unused.activeSessionId = "unused";
  const frames: any[] = [];
  const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
    focused: left, workspaceRoot: () => "/beta", clearSettledCliUpdates: () => {}, parkFocused: () => {},
    pool: new Set([unused]), findUnusedEmptySession: () => reused ? { session: unused, id: "unused", cwd: "/beta" } : undefined,
    defaultProviderForProject: () => "grok", historyCwdFor: () => "/beta",
    newLocalSession: () => new Session(), emit: (_session: Session, msg: unknown) => frames.push(msg),
    postLocal: (msg: unknown) => frames.push(msg),
    startSession: async (_id: unknown, session: Session) => { session.activeSessionId = reused ? "unused" : "fresh"; },
    persistWorktreeBinding: async () => {}, restoreClosedDesktopDraft: () => {},
    sweepEmptySessions: () => {}, sessionCwd: () => "/beta", postRepoCatalog: () => {}, postSessionsList: () => {}, setSessionCwd: () => {},
  });
  await sidebar.newFocusedSession("local", undefined, (id: string) => frames.push({ type: "composerDraftSession", sessionId: id }));
  expect(frames).toEqual([{ type: "clearMessages" }, { type: "chips", chips: [] }, { type: "composerDraftSession", sessionId: reused ? "unused" : "fresh" }]);
  expect(left.chips).toHaveLength(1);
});
