// "Done" must mean usable from the surface that asked.
//
// The owner cloned a PRIVATE repository onto a cloud machine from his phone.
// It cloned, it appeared in the rail, and then the file explorer was empty and
// New Session did nothing visible. Two symptoms that look unrelated and are
// one cause: `cloneProject` registered the project with the HOST and never
// touched the requesting tab's own selected repository, so the tab stayed on
// the project it started from — and both the explorer and New Session follow
// the TAB's repository, not the host's.
//
// The same shape was in `createProject`, unreported only because nobody had
// tried it from a browser yet.
import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { GrokSidebar } from "../src/sidebar";
import { AsyncSerialQueue } from "../src/async-serial";
import { runGitClone } from "../src/git-clone";
import { parseWebviewMsg } from "../src/desktop/webview-msg-validate";
import type { WebviewMsg } from "../src/protocol";
import { RemoteClientState } from "../src/remote-client-state";
import { Session } from "../src/session";

vi.mock("../src/git-clone", async (importOriginal) => ({
  ...await importOriginal<typeof import("../src/git-clone")>(),
  runGitClone: vi.fn(),
}));

const scratch: string[] = [];
afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
  vi.resetAllMocks();
});

function makeSidebar(): any {
  const sidebar = Object.create(GrokSidebar.prototype) as any;
  sidebar.focused = new Session();
  sidebar.remoteClients = new RemoteClientState<Session>("/projects/first");
  sidebar.postProjectSetup = vi.fn();
  sidebar.addProjectFolder = vi.fn(async () => {});
  sidebar.selectRemoteRepo = vi.fn(async () => {});
  return sidebar;
}

describe("a clone enters the project for the tab that asked", () => {
  it("binds the requesting remote client to the newly cloned project", async () => {
    const sidebar = makeSidebar();
    sidebar.remoteClients.ready("client-1");

    await sidebar.enterProjectForRequester("/projects/editor", "remote", "client-1");

    expect(sidebar.selectRemoteRepo).toHaveBeenCalledWith("client-1", "/projects/editor");
  });

  it("does nothing extra at the desk, where activating the folder IS the job", async () => {
    const sidebar = makeSidebar();

    await sidebar.enterProjectForRequester("/projects/editor", "local");

    expect(sidebar.selectRemoteRepo).not.toHaveBeenCalled();
  });

  /**
   * A clone runs for seconds to minutes. A phone changing network in that
   * window is ordinary, and on reconnect the tab arrives with a NEW client id
   * while the old one is dropped — and `select()` throws for an id it does not
   * know. Binding the id we were called with therefore turned a SUCCESSFUL
   * clone into a reported failure with no `done` frame, a form left spinning,
   * and the tab still on its old project: every symptom this method exists to
   * prevent. Found by review.
   */
  it("binds the tab's CURRENT connection when it reconnected mid-clone", async () => {
    const sidebar = makeSidebar();
    sidebar.remoteClients.ready("old-client");
    sidebar.remoteClients.identify("old-client", "tab-1");
    // The reconnect: same tab token, new relay id.
    sidebar.remoteClients.ready("new-client");
    sidebar.remoteClients.identify("new-client", "tab-1");

    await sidebar.enterProjectForRequester("/projects/editor", "remote", "old-client");

    expect(sidebar.selectRemoteRepo).toHaveBeenCalledWith("new-client", "/projects/editor");
  });

  /**
   * The ordering the previous fix missed, and the ORDINARY one: the relay
   * reports the old connection's departure BEFORE the replacement identifies.
   * `deleteClient` deletes the old id's tab-token mapping, so walking
   * id -> token -> current id finds nothing — and the clone reported success
   * while leaving the tab where it started. Carrying the TOKEN from the start
   * of the operation does not depend on that mapping surviving.
   */
  it("binds the replacement even when the old client departed first", async () => {
    const sidebar = makeSidebar();
    sidebar.remoteClients.ready("old-client");
    sidebar.remoteClients.identify("old-client", "tab-1");
    const token = sidebar.remoteClients.tabToken("old-client");
    expect(token).toBeTruthy();

    // Departure lands FIRST — the old id forgets its token entirely.
    sidebar.remoteClients.deleteClient("old-client");
    expect(sidebar.remoteClients.currentClient("old-client")).toBeUndefined();

    // Then the replacement arrives on the same logical tab.
    sidebar.remoteClients.ready("new-client");
    sidebar.remoteClients.identify("new-client", "tab-1");

    await sidebar.enterProjectForRequester("/projects/editor", "remote", "old-client", token);

    expect(sidebar.selectRemoteRepo).toHaveBeenCalledWith("new-client", "/projects/editor");
  });

  /**
   * The FIRST project, which is the case that matters most and the one a
   * readiness check gets wrong. With no project open the host's default cwd is
   * "", so `ready()` registers the tab with an empty string — present in the
   * map, but falsy. `select` gates on presence, so it would have worked;
   * a truthiness guard skipped the bind and reported done, leaving a brand new
   * user's very first clone unopened.
   */
  it("binds a tab that has no project yet, whose cwd is the empty string", async () => {
    const sidebar = makeSidebar();
    sidebar.remoteClients = new RemoteClientState<Session>("");
    sidebar.remoteClients.ready("client-1");
    expect(sidebar.remoteClients.cwdIfPresent("client-1")).toBe("");

    await sidebar.enterProjectForRequester("/projects/editor", "remote", "client-1");

    expect(sidebar.selectRemoteRepo).toHaveBeenCalledWith("client-1", "/projects/editor");
  });

  it("does nothing when the tab has genuinely departed, instead of throwing", async () => {
    const sidebar = makeSidebar();

    await expect(
      sidebar.enterProjectForRequester("/projects/editor", "remote", "never-seen"),
    ).resolves.toBeUndefined();
    expect(sidebar.selectRemoteRepo).not.toHaveBeenCalled();
  });

  it("does nothing for a remote with no client id to bind", async () => {
    const sidebar = makeSidebar();

    await sidebar.enterProjectForRequester("/projects/editor", "remote", undefined);

    expect(sidebar.selectRemoteRepo).not.toHaveBeenCalled();
  });
});

function bootHost(empty = false) {
  const root = mkdtempSync(path.join(process.cwd(), ".tmp-q2-project-"));
  scratch.push(root);
  const first = empty ? "" : path.join(root, "existing");
  const folders = first ? [first] : [];
  if (first) mkdirSync(first);
  let activeRoot = first;
  const sidebar = Object.create(GrokSidebar.prototype) as any;
  const previous = new Session();
  previous.cwd = first || undefined;
  previous.activeSessionId = first ? "previous" : undefined;
  sidebar.focused = previous;
  sidebar.pool = new Set([previous]);
  sidebar.selectedRepoCwd = first;
  sidebar.remoteClients = new RemoteClientState<Session>(() => activeRoot);
  sidebar.remoteClients.ready("phone");
  sidebar.remoteClients.identify("phone", "same-tab");
  if (first) sidebar.remoteClients.setActive("phone", previous);
  sidebar.localWorkspaceSwitchQueue = new AsyncSerialQueue();
  sidebar.remoteVoice = new Map();
  sidebar.authEpoch = 0;
  sidebar.host = {
    canSwitchWorkspaceFolder: true,
    workspaceFolders: () => folders,
    workspaceRoot: () => activeRoot,
    addWorkspaceFolder(cwd: string, activate = true) {
      folders.push(cwd);
      if (activate) activeRoot = cwd;
      return true;
    },
    showOpenDialog: vi.fn(),
    appendLine: vi.fn(),
  };
  sidebar.projectRootPath = () => root;
  sidebar.authorizedSessionCwds = () => folders;
  sidebar.localRepoCatalogEntries = () => folders.map((cwd) => ({ cwd, available: true }));
  sidebar.windowCheckoutFor = (cwd: string) => cwd;
  sidebar.buildSessionsList = () => ({ type: "sessions", entries: [] });
  sidebar.defaultProviderForProject = () => "codex";
  sidebar.findUnusedEmptySession = () => undefined;
  sidebar.clearSettledCliUpdates = vi.fn();
  sidebar.parkFocused = vi.fn();
  sidebar.parkRemoteSession = (id: string) => sidebar.remoteClients.deleteActive(id);
  sidebar.dropRemoteVoice = vi.fn();
  sidebar.emit = vi.fn();
  sidebar.persistWorktreeBinding = vi.fn(async () => {});
  sidebar.restoreClosedDesktopDraft = vi.fn();
  sidebar.sweepEmptySessions = vi.fn();
  sidebar.setSessionCwd = (session: Session, cwd: string) => { session.cwd = cwd; };
  sidebar.postRepoCatalog = vi.fn();
  sidebar.postSessionsList = vi.fn();
  sidebar.sendRemoteRepoCatalog = vi.fn();
  sidebar.sendRemoteSessionList = vi.fn();
  sidebar.sendRemoteClient = vi.fn();
  sidebar.postProjectSetup = vi.fn();
  sidebar.startSession = vi.fn(async (_: string, session: Session) => {
    session.activeSessionId = `started:${session.cwd}`;
  });
  const message = vi.spyOn(sidebar, "onMessage");
  return {
    sidebar, root, first, folders, previous,
    desktop: (msg: WebviewMsg) => {
      const parsed = parseWebviewMsg(msg);
      expect(parsed).not.toBeNull();
      return sidebar.onMessage(parsed, "local");
    },
    remote: (msg: WebviewMsg, clientId = "phone") => {
      sidebar.handleRemoteMessage(clientId, msg);
      const last = message.mock.results.at(-1);
      expect(last?.type).toBe("return");
      return last?.value;
    },
  };
}

const create = { type: "createProject", name: "fresh" } as const;
const clone = { type: "cloneProject", url: "https://github.com/example/fresh" } as const;
const importFolder = { type: "addProjectFolder" } as const;

function mockClone() {
  vi.mocked(runGitClone).mockImplementation(async (_url, dest) => {
    mkdirSync(dest);
    return "";
  });
}

function pauseClone() {
  let finish!: () => void;
  vi.mocked(runGitClone).mockImplementation((_url, dest) => new Promise((resolve) => {
    finish = () => { mkdirSync(dest); resolve(""); };
  }));
  return () => finish();
}

describe("add completion through desktop and linked-host message handlers", () => {
  it.each([create, clone, importFolder])("opens exactly one desktop chat after New → $type", async (msg) => {
    const h = bootHost();
    mockClone();
    const dest = path.join(h.root, "fresh");
    if (msg.type === "addProjectFolder") {
      mkdirSync(dest);
      h.sidebar.host.showOpenDialog.mockResolvedValue([dest]);
    }
    await h.desktop({ ...msg, openSession: true });
    expect(h.folders).toContain(dest);
    expect(h.sidebar.focused.cwd).toBe(dest);
    expect(h.sidebar.startSession).toHaveBeenCalledOnce();
    expect(h.sidebar.remoteClients.active("phone")).toBe(h.previous);
  });

  it.each([create, clone, importFolder])("keeps the existing desktop conversation after Add → $type", async (msg) => {
    const h = bootHost();
    mockClone();
    const dest = path.join(h.root, "fresh");
    if (msg.type === "addProjectFolder") {
      mkdirSync(dest);
      h.sidebar.host.showOpenDialog.mockResolvedValue([dest]);
    }
    await h.desktop(msg);
    expect(h.folders).toContain(dest);
    expect(h.sidebar.selectedRepoCwd).toBe(dest);
    expect(h.sidebar.focused).toBe(h.previous);
    expect(h.sidebar.startSession).not.toHaveBeenCalled();
  });

  it("starts only once when New creates the desktop's first project", async () => {
    const h = bootHost(true);
    await h.desktop({ ...create, openSession: true });
    expect(h.sidebar.focused.cwd).toBe(path.join(h.root, "fresh"));
    expect(h.sidebar.startSession).toHaveBeenCalledOnce();
  });

  it.each([create, clone])("opens a chat for the requesting tab with the original $type message", async (msg) => {
    const h = bootHost();
    mockClone();
    h.sidebar.remoteClients.ready("other");
    await h.remote(msg);
    const dest = path.join(h.root, "fresh");
    expect(h.folders).toContain(dest);
    expect(h.sidebar.remoteClients.active("phone")?.cwd).toBe(dest);
    expect(h.sidebar.remoteClients.cwd("other")).toBe(h.first);
    expect(h.sidebar.focused).toBe(h.previous);
    expect(h.sidebar.startSession).toHaveBeenCalledOnce();
    expect(h.sidebar.postProjectSetup).toHaveBeenLastCalledWith({ done: true });
  });

  it("allows a linked tab with no folder to create its first project", async () => {
    const h = bootHost(true);
    await h.remote(create);
    expect(h.sidebar.remoteClients.active("phone")?.cwd).toBe(path.join(h.root, "fresh"));
    expect(h.sidebar.postProjectSetup).toHaveBeenLastCalledWith({ done: true });
  });

  it("lets a linked tab with no folder sign in to GitHub and list repositories for its first clone", async () => {
    const h = bootHost(true);
    h.sidebar.setupGithubCli = vi.fn(async () => {});
    h.sidebar.listGithubRepos = vi.fn(async () => {});
    h.sidebar.cancelGithubDeviceLogin = vi.fn();
    await h.remote({ type: "setupGithubCli", action: "auth", surface: "clone" });
    expect(h.sidebar.setupGithubCli).toHaveBeenCalledWith("auth", "remote", "phone", "clone");
    await h.remote({ type: "listGithubRepos" });
    expect(h.sidebar.listGithubRepos).toHaveBeenCalledOnce();
    await h.remote({ type: "cancelDeviceLogin", provider: "github" });
    expect(h.sidebar.cancelGithubDeviceLogin).toHaveBeenCalledOnce();
    // Only GitHub's sign-in: an agent's sign-in still needs a folder.
    const before = vi.mocked(h.sidebar.onMessage).mock.calls.length;
    h.sidebar.handleRemoteMessage("phone", { type: "cancelDeviceLogin", provider: "grok" });
    expect(vi.mocked(h.sidebar.onMessage).mock.calls.length).toBe(before);
  });

  it("registers the desktop clone without opening it after a later New", async () => {
    const h = bootHost();
    const completeClone = pauseClone();
    const adding = h.desktop({ ...clone, openSession: true });
    await h.desktop({ type: "newSession" });
    completeClone();
    await adding;
    expect(existsSync(path.join(h.root, "fresh"))).toBe(true);
    expect(h.folders).toContain(path.join(h.root, "fresh"));
    expect(h.sidebar.startSession).toHaveBeenCalledOnce();
    expect(h.sidebar.focused.cwd).toBe(h.first);
    expect(h.sidebar.selectedRepoCwd).toBe(h.first);
  });

  it.each(["newSession", "selectRepo"] as const)("keeps the first prompt in the tab's explicit New via %s after a clone", async type => {
    const h = bootHost();
    const completeClone = pauseClone();
    const adding = h.remote(clone);
    h.sidebar.handleRemoteMessage("phone", type === "newSession" ? { type } : { type, cwd: h.first, newSession: true });
    await h.sidebar.remoteClients.runAfterSessionTransition("phone", async () => {});
    const opened = h.sidebar.remoteClients.active("phone");
    expect(opened?.cwd).toBe(h.first);
    expect(opened).not.toBe(h.previous);
    completeClone();
    await adding;
    expect(h.folders).toContain(path.join(h.root, "fresh"));
    h.sidebar.handleSend = vi.fn();
    h.sidebar.handleRemoteMessage("phone", { type: "send", text: "For A", firstPrompt: true });
    await vi.waitFor(() => expect(h.sidebar.handleSend).toHaveBeenCalledOnce());
    expect(h.sidebar.handleSend.mock.calls[0][2]).toBe(opened);
    expect(h.sidebar.startSession).toHaveBeenCalledOnce();
    expect(h.sidebar.remoteClients.active("phone")).toBe(opened);
  });
});
