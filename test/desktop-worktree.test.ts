import { afterEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import { projectProviderKey } from "../src/provider-ui";
import { INTERNAL_PROVIDERS } from "../src/acp-backend";
import { GrokSidebar } from "../src/sidebar";
import { ManagedWorktrees } from "../src/managed-worktrees";
import { Session } from "../src/session";
import { makeImageChip, makeImplicitChip } from "../src/chips";
import { pathsEqual } from "../src/worktree";
import { saveWorktreeTranscript } from "../src/provider-continuation";
import type { HostMsg, WebviewMsg } from "../src/protocol";
import { RemoteClientState } from "../src/remote-client-state";
import { GitRunGate } from "../src/git-run";
import { publishWorktreeWindowHandoff, takeWorktreeWindowHandoff } from "../src/worktree-window-handoff";
import { transformHostMsgForRemote } from "../src/remote-policy";
import { CLOUD_ENVIRONMENT_ENV } from "../src/remote-frames";
import { effortHost } from "./effort-harness";

const scratch: string[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  for (const dir of scratch.splice(0)) await fs.rm(dir, { recursive: true, force: true });
});

async function desktop() {
  const dir = await fs.mkdtemp(path.join(process.cwd(), ".desktop-worktree-test-"));
  scratch.push(dir);
  const project = path.join(dir, "project");
  const cwd = path.join(dir, "isolated");
  await fs.mkdir(path.join(project, ".git"), { recursive: true });
  const sidebar = Object.create(GrokSidebar.prototype) as any;
  const messages: HostMsg[] = [];
  const source = new Session();
  source.activeSessionId = "source";
  source.cwd = project;
  const data = new Map<string, unknown>([
    ["grok.appPurpose", "coding"], ["grok.managedWorktrees", { enabled: true, branchPrefix: "try/" }],
  ]);
  const worktree = { id: "c".repeat(32), cwd, branch: "try/task", sourceRepo: project };
  Object.assign(sidebar, {
    host: { canSwitchWorkspaceFolder: true, appendLine: vi.fn() },
    context: { globalStorageUri: { fsPath: dir } },
    sessionCache: new Map(),
    state: { get: (key: string, fallback: unknown) => data.get(key) ?? fallback,
      update: async (key: string, value: unknown) => data.set(key, value) },
    focused: source, pool: new Set([source]), pendingAttach: new Set(), editorChats: new Set(),
    workspaceRoot: () => project, openWorkspaceFolders: () => [project],
    desktopWorktreeCreates: new WeakMap(), desktopWorktreePreviews: new WeakMap(), desktopWorktreeMissing: new WeakMap(),
    desktopWorktreeOptionsShown: new WeakSet(),
    worktreeCache: [],
    managedWorktrees: { create: vi.fn(async () => worktree), remove: vi.fn(async () => {}), hasCheckout: vi.fn(async () => false),
      canRecreate: vi.fn(async () => true), recreate: vi.fn() },
    emitLocalTransient: (_session: Session, message: HostMsg) => messages.push(message),
    l10n: (key: string) => key,
    startSession: vi.fn(async (_id, session: Session) => { session.activeSessionId = "isolated"; return {}; }),
    persistWorktreeBinding: vi.fn(),
    writeDesktopMainDraft: vi.fn(), parkFocused: vi.fn(),
    focusSession: (session: Session) => { sidebar.focused = session; },
    handleSend: vi.fn(), postSessionsList: vi.fn(),
    postRepoCatalog: vi.fn(), liveSessionById: vi.fn(), openSession: vi.fn(),
  });
  return { sidebar, source, project, cwd, worktree, messages, data };
}

function linkPhone(sidebar: any, source: Session, project: string) {
  const clients = new RemoteClientState<Session>(project);
  clients.ready("phone");
  clients.setActive("phone", source);
  const frames: HostMsg[] = [];
  Object.assign(sidebar, {
    remoteClients: clients,
    localRepoCatalogEntries: () => [{ cwd: project, available: true }],
    remoteTargetableCwd: (cwd: string) => pathsEqual(cwd, project),
    sendRemoteClient: (_id: string, message: HostMsg) => frames.push(message),
    dropRemoteVoice: vi.fn(), parkRemoteSession: vi.fn(), postSessionName: vi.fn(),
  });
  const send = async (message: WebviewMsg) => {
    await sidebar.onAdmittedMessage(message, "remote", "phone");
    return frames.at(-1);
  };
  return { clients, frames, send };
}

describe("phone worktree journeys", () => {
  it("creates, sends, lists and removes a real checkout through cloud remote ingress", async () => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, "1");
    const { sidebar, source, project } = await desktop();
    const { clients, frames } = linkPhone(sidebar, source, project);
    const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, "-c", "user.name=Worktree Test",
      "-c", "user.email=worktree-test@example.test", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" }).trim();
    const foreign = path.join(path.dirname(project), "another project");
    await fs.mkdir(foreign);
    for (const root of [project, foreign]) {
      git(root, "init", "-qb", "main");
      git(root, "commit", "--allow-empty", "-qm", "Fixture");
    }
    const manager = new ManagedWorktrees(path.join(path.dirname(project), "managed"));
    sidebar.managedWorktrees = manager;
    sidebar.openWorkspaceFolders = () => [project, foreign];
    sidebar.localRepoCatalogEntries = () => [project, foreign].map(cwd => ({ cwd, available: true }));
    delete sidebar.remoteTargetableCwd;
    sidebar.focusRemoteSession = (clientId: string, session: Session) => clients.setActive(clientId, session);
    sidebar.disposeSession = async (session: Session) => { sidebar.pool.delete(session); };
    const foreignCheckout = await manager.create(foreign, "Private task");
    const send = (msg: WebviewMsg) => sidebar.handleRemoteMessage("phone", msg);
    send({ type: "desktopWorktree", sessionId: "source", action: "where", where: "worktree" });
    await vi.waitFor(() => expect(frames.at(-1)).toMatchObject({ remoteOptions: true, canChoose: true, where: "worktree" }));
    send({ type: "desktopWorktree", sessionId: "source", action: "send", text: "Phone task" });
    await vi.waitFor(() => expect(sidebar.handleSend).toHaveBeenCalledOnce(), { timeout: 15_000 });
    const target = clients.active("phone")!;
    const { managedId: id, path: cwd } = target.worktree!;
    expect(id).toBeTruthy();
    expect(sidebar.handleSend.mock.calls[0].slice(0, 4)).toEqual(["Phone task", false, target, "remote"]);
    expect(git(cwd, "branch", "--show-current")).toBe("try/phone-task");

    let requestId = 0;
    const settings = async (remove?: string) => {
      const request = ++requestId;
      send(remove ? { type: "removeManagedWorktree", id: remove, requestId: request, confirmed: true }
        : { type: "listManagedWorktrees", requestId: request });
      return vi.waitFor(() => {
        const reply = frames.find((frame) => frame.type === "remoteManagedWorktreeList" && frame.requestId === request);
        expect(reply).toBeDefined();
        return reply;
      }, { timeout: 15_000 });
    };
    const entry = { id, project: "project", branch: "try/phone-task", hasChanges: false };
    expect(await settings()).toEqual({ type: "remoteManagedWorktreeList", requestId: 1, entries: [entry] });
    expect(await settings(foreignCheckout.id)).toMatchObject({ entries: [entry], error: "remove-failed" });
    expect(await manager.hasCheckout(foreignCheckout.id, foreignCheckout.cwd)).toBe(true);
    expect(await settings(id)).toMatchObject({ entries: [entry], error: "in-use" });
    clients.setActive("phone", source);
    target.status = "working";
    expect(await settings(id)).toMatchObject({ entries: [entry], error: "in-use" });
    target.status = "idle";

    // Both listing and deletion must see untracked data even when the repo's
    // Git configuration hides those files from ordinary status.
    git(project, "config", "status.showUntrackedFiles", "no");
    const notes = path.join(cwd, "local-notes.txt");
    await fs.writeFile(notes, "Do not discard");
    expect(await settings()).toMatchObject({ entries: [{ ...entry, hasChanges: true }] });
    send({ type: "removeManagedWorktree", id: id!, requestId: 99 });
    expect(await settings(id)).toMatchObject({ entries: [{ ...entry, hasChanges: true }], error: "has-changes" });
    expect(await fs.readFile(notes, "utf8")).toBe("Do not discard");
    expect(frames).not.toContainEqual(expect.objectContaining({ requestId: 99 }));
    await fs.unlink(notes);
    clients.deleteActiveValue(source);
    expect(await settings(id)).toMatchObject({ entries: [] });
    expect(await manager.hasCheckout(id!, cwd)).toBe(false);
    expect(git(project, "branch", "--list", "try/phone-task")).toBe("try/phone-task");
  }, 90_000); // Real Git init, checkout, status, removal and branch verification.

  it.each(["desk", "cloud"])("keeps Files and Git on the registered checkout on a %s host", async (host) => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, host === "cloud" ? "1" : "0");
    const { sidebar, source, project } = await desktop();
    const { clients, send } = linkPhone(sidebar, source, project);
    const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
    git(project, "init", "-q", "-b", "main");
    git(project, "config", "user.name", "Worktree Test");
    git(project, "config", "user.email", "worktree-test@example.test");
    git(project, "config", "commit.gpgsign", "false");
    git(project, "config", "core.autocrlf", "false");
    await fs.writeFile(path.join(project, "same.txt"), "committed\n");
    git(project, "add", "same.txt");
    git(project, "commit", "-qm", "Fixture");
    const manager = new ManagedWorktrees(path.join(path.dirname(project), "managed"));
    const checkout = await manager.create(project, "Phone change");
    const wt = new Session();
    wt.activeSessionId = "worktree-chat";
    wt.cwd = checkout.cwd;
    wt.worktree = { managedId: checkout.id, path: checkout.cwd, label: "", project, sourceGitRoot: project };
    clients.setActive("phone", wt);
    sidebar.managedWorktrees = manager;
    sidebar.gitRunGate = new GitRunGate();
    sidebar.turnDiffBaselines = new Map([["turn", { root: checkout.cwd, sha: git(checkout.cwd, "rev-parse", "HEAD") }]]);
    await fs.writeFile(path.join(project, "same.txt"), "keep this project edit\n");
    const cwd = checkout.cwd;
    const relPath = "same.txt";

    expect(await send({ type: "gitRun", op: "revertFile", cwd: project, path: relPath })).toMatchObject({ ok: false });
    expect(await send({ type: "listProjectDir", cwd })).toMatchObject({ ok: true,
      entries: expect.arrayContaining([expect.objectContaining({ relPath })]) });
    const read = await send({ type: "readProjectFile", cwd, relPath });
    expect(read).toMatchObject({ ok: true, text: "committed\n", absPath: path.join(cwd, relPath) });
    if (read?.type !== "projectFileContent" || !read.ok) throw new Error("Expected worktree file content");
    expect(await send({ type: "writeProjectFile", cwd, relPath, text: "worktree edit\n", stamp: read.stamp!, expectedAbsPath: read.absPath! })).toMatchObject({ ok: true });
    expect(await send({ type: "gitStatus", cwd })).toMatchObject({ ok: true, snapshot: { branch: checkout.branch, files: [expect.objectContaining({ path: relPath })] } });
    expect(await send({ type: "gitFileDiff", cwd, path: relPath })).toMatchObject({ ok: true, patch: expect.stringContaining("+worktree edit") });
    expect(await send({ type: "turnFileDiff", cwd, requestId: "diff", turnId: "turn", path: relPath })).toMatchObject({ ok: true, patch: expect.stringContaining("+worktree edit") });
    expect(await send({ type: "gitRun", cwd, op: "newBranch", branch: "phone-edits" })).toMatchObject({ ok: true, snapshot: { branch: "phone-edits" } });
    expect(await send({ type: "gitRun", cwd, op: "commit", message: "Phone edits" })).toMatchObject({ ok: true });
    await fs.writeFile(path.join(cwd, relPath), "discard this\n");
    expect(await send({ type: "gitRun", cwd, op: "revertFile", path: relPath })).toMatchObject({ ok: true });
    expect(await fs.readFile(path.join(cwd, relPath), "utf8")).toBe("worktree edit\n");
    expect(await fs.readFile(path.join(project, relPath), "utf8")).toBe("keep this project edit\n");

    clients.setActive("phone", source);
    expect(await send({ type: "readProjectFile", cwd, relPath })).toMatchObject({ ok: false });
    expect(await send({ type: "readProjectFile", cwd: project, relPath })).toMatchObject({ ok: true, text: "keep this project edit\n" });
    expect(await send({ type: "gitStatus", cwd: project })).toMatchObject({ ok: true, snapshot: { branch: "main" } });
    expect(await send({ type: "gitFileDiff", cwd: project, path: relPath })).toMatchObject({ ok: true, patch: expect.stringContaining("+keep this project edit") });
  }, 90_000); // a real-git journey: init, worktree, edit, branch, commit, revert, diff

  it.each(["desk", "cloud"])("starts in the phone's bound checkout on a %s host", async (host) => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, host === "cloud" ? "1" : "0");
    const { sidebar, source, project, cwd } = await desktop();
    const { clients, frames, send } = linkPhone(sidebar, source, project);
    sidebar.editorDrafts = new Map([[source, { text: "Desk draft" }]]);
    sidebar.focusRemoteSession = (clientId: string, session: Session) => clients.setActive(clientId, session);
    await send({ type: "desktopWorktree", action: "where", sessionId: "source", where: "worktree" });
    expect(frames.at(-1)).toMatchObject({ state: "options", remoteOptions: true, where: "worktree", canChoose: true });
    await send({ type: "desktopWorktree", action: "send", sessionId: "source", text: "From phone" });
    const target = clients.active("phone");
    expect(target?.cwd).toBe(cwd);
    expect(sidebar.handleSend.mock.calls[0].slice(0, 4)).toEqual(["From phone", false, target, "remote"]);
    expect(sidebar.focused).toBe(source);
    expect(sidebar.editorDrafts.get(source)).toEqual({ text: "Desk draft" });
    expect(frames).toContainEqual({ type: "desktopWorktreeState", sessionId: "source", state: "done", sent: true });
  });

  it.each(["desk", "cloud"])("offers missing-folder recovery and recreates the checkout on a %s host", async (host) => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, host === "cloud" ? "1" : "0");
    const { sidebar, source, project, cwd, worktree, data } = await desktop();
    const { clients, frames, send } = linkPhone(sidebar, source, project);
    sidebar.managedWorktrees.recordSync = () => worktree;
    sidebar.openRemoteSession = vi.fn();
    data.set("grok.sessionMeta", { archived: { provider: "grok", worktreePath: cwd, managedWorktreeProject: project,
      managedWorktreeId: worktree.id, sourceGitRoot: project } });
    const missing = new Session();
    expect(await sidebar.noticeMissingDesktopWorktree("archived", missing, "phone")).toBe(true);
    expect(clients.active("phone")).toBe(missing);
    expect(frames.at(-1)).toMatchObject({ state: "missing", sessionId: "archived", canRecreate: true });
    await send({ type: "desktopWorktree", action: "recreate", sessionId: "archived" });
    expect(sidebar.managedWorktrees.recreate).toHaveBeenCalledWith(worktree.id, { signal: expect.anything() });
    expect(sidebar.openRemoteSession).toHaveBeenCalledWith("phone", "archived", cwd);
    expect(sidebar.openSession).not.toHaveBeenCalled();
  });

  it("continues a missing worktree chat in the selected project even if the managed record was removed", async () => {
    const { sidebar, source, project, cwd, worktree, data } = await desktop();
    const { clients, frames, send } = linkPhone(sidebar, source, project);
    sidebar.focusRemoteSession = (clientId: string, session: Session) => clients.setActive(clientId, session);
    sidebar.managedWorktrees.recordSync = () => undefined;
    sidebar.managedWorktrees.canRecreate.mockResolvedValue(false);
    data.set("grok.sessionMeta", { archived: { provider: "grok", customName: "Earlier chat", worktreePath: cwd,
      managedWorktreeProject: project, managedWorktreeId: worktree.id, sourceGitRoot: project } });
    await saveWorktreeTranscript(sidebar.context.globalStorageUri.fsPath, "archived", [{ type: "userMessage", text: "Previous task" }]);
    expect(await sidebar.noticeMissingDesktopWorktree("archived", new Session(), "phone")).toBe(true);
    expect(frames.at(-1)).toMatchObject({ state: "missing", sessionId: "archived", canRecreate: false });
    await send({ type: "desktopWorktree", action: "useProject", sessionId: "archived" });
    expect(clients.active("phone")).toMatchObject({ cwd: project });
    expect(sidebar.focused).toBe(source);
    const handoff = sidebar.startSession.mock.calls[0][4].continuation;
    expect(handoff).toMatchObject({ parent: { id: "archived", title: "Earlier chat" }, keepSource: true });
    expect(await fs.readFile(handoff.file, "utf8")).toContain("Previous task");
  });
});

describe("desktop managed worktree routing", () => {
  it("sends subfolder attachments, editor context and mentions relative to the actual worktree", async () => {
    const { sidebar, source, project, messages } = await desktop();
    source.provider = "codex";
    const app = path.join(project, "app");
    const config = path.join(app, "config.ts");
    await fs.mkdir(app);
    await fs.writeFile(path.join(project, "config.ts"), "Wrong file");
    await fs.writeFile(config, "first line\ncommitted selection\nthird line\n");
    await fs.writeFile(path.join(app, "editor.ts"), "editor content");
    await fs.writeFile(path.join(app, "other.ts"), "mention only");
    await fs.writeFile(path.join(app, "later.ts"), "selected after Send");
    await fs.mkdir(path.join(app, "@modal"));
    await fs.writeFile(path.join(app, "@modal", "page.tsx"), "picked page");
    await fs.mkdir(path.join(app, "media"));
    await fs.writeFile(path.join(app, "media", "print.css"), "");
    const git = (...args: string[]) => execFileSync("git", ["-C", project, "-c", "user.name=Worktree Test",
      "-c", "user.email=worktree-test@example.test", "-c", "commit.gpgsign=false", ...args]);
    git("init", "-qb", "main");
    git("add", ".");
    git("commit", "-qm", "Fixture");
    await fs.writeFile(config, "first line\nuncommitted selection\nthird line\n");
    const draft = path.join(app, "draft.md");
    await fs.writeFile(draft, "not committed yet");

    source.cwd = app;
    sidebar.workspaceRoot = () => app;
    sidebar.openWorkspaceFolders = () => [app];
    sidebar.managedWorktrees = new ManagedWorktrees(path.join(path.dirname(project), "managed"));
    sidebar.postChips = vi.fn();
    await sidebar.addDroppedFile(config, false);
    await sidebar.addDroppedFile(config, true);
    await sidebar.addDroppedFile(draft, false);
    await sidebar.addDroppedFile(path.join(app, "@modal", "page.tsx"), false);
    const create = sidebar.managedWorktrees.create.bind(sidebar.managedWorktrees);
    sidebar.managedWorktrees.create = async (...args: unknown[]) => {
      const made = await create(...args);
      source.chips = [makeImplicitChip(path.join(app, "later.ts"), "later.ts")];
      return made;
    };
    source.chips.push(makeImplicitChip(path.join(app, "editor.ts"), "editor.ts"));

    const send = effortHost(undefined, false);
    delete send.sidebar.sessionCwd;
    send.sidebar.context = sidebar.context;
    send.sidebar.providerConnectionState = { codex: true };
    send.sidebar.host.getConfiguration = () => ({ get: (_key: string, fallback: unknown) => fallback });
    send.sidebar.editorChats.clear();
    send.sidebar.focused = source;
    sidebar.startSession = vi.fn(async (_id, target: Session) => {
      target.activeSessionId = send.sessionId;
      target.client = send.client;
      send.sidebar.pool.add(target);
      return send.client;
    });
    sidebar.handleSend = send.sidebar.handleSend.bind(send.sidebar);
    await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "where", sessionId: "source", where: "worktree" }, "local");
    await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "send", sessionId: "source",
      text: "Check @config.ts and @other.ts against @draft.md and @@modal/page.tsx, then add @media print" }, "local");

    expect(sidebar.focused.worktree.sourceGitRoot).toBe(project);
    expect(await fs.readFile(path.join(sidebar.focused.cwd, "app", "config.ts"), "utf8")).toContain("committed selection");
    expect(messages.filter(frame => frame.type === "error")).toEqual([]);
    expect(send.blocksReceived).toHaveLength(1);
    const prompt = send.blocksReceived[0].text;
    expect.soft(prompt).toContain("app/config.ts");
    expect.soft(prompt).toContain("`app/config.ts` (lines 1-4)");
    // The lines as the person saw them, and the original of a file the checkout doesn't have.
    expect.soft(prompt).toMatch(/\r?\nuncommitted selection\r?\n/);
    expect.soft(prompt.toLowerCase().replaceAll("\\", "/")).toContain(`- ${draft.toLowerCase().replaceAll("\\", "/")}`);
    expect.soft(prompt).toContain("app/editor.ts");
    expect.soft(prompt).toMatch(/Check @app\/config\.ts and @app\/other\.ts against @\S.*draft\.md/);
    expect.soft(prompt).not.toContain("@app/draft.md");
    // A picked path keeps its own "@", and "@media" is no file.
    expect.soft(prompt).toContain("and @app/@modal/page.tsx, then add @media print");
    // The open file is the one from the moment of Send.
    expect.soft(prompt).not.toContain("later.ts");
  });

  it.each([["local", false, true], ["remote", false, true], ["remote", true, true], ["local", false, false], ["remote", false, false]] as const)(
    "finishes a %s first send after opening another chat (cloud: %s, accepted: %s)", async (origin, cloud, accepted) => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, cloud ? "1" : "0");
    const { sidebar, source, project, cwd, worktree, messages } = await desktop();
    const phone = origin === "remote" ? linkPhone(sidebar, source, project) : undefined;
    if (!phone) {
      // Exercise the real scoped transient delivery, not the fixture's
      // unconditional capture, while the requesting view moves elsewhere.
      delete sidebar.emitLocalTransient;
      sidebar.view = { webview: { postMessage: (message: HostMsg) => messages.push(message) } };
      sidebar.emitEditorSession = vi.fn();
      sidebar.mirrorToProjectsRail = vi.fn();
      sidebar.localizeHistoryMessage = (message: HostMsg) => message;
    }
    const other = new Session();
    other.cwd = path.join(path.dirname(project), "other-project");
    other.activeSessionId = "other";
    sidebar.openWorkspaceFolders = () => [project, other.cwd];
    if (phone) sidebar.focused = other;
    sidebar.remoteClients ??= new RemoteClientState<Session>(project);
    sidebar.stopSplitSidebarVoice = vi.fn();
    sidebar.removeSessionFromDisk = vi.fn(() => true);
    sidebar.postSessionRemoved = vi.fn();
    sidebar.disposeSession = vi.fn((session: Session) => {
      session.deleted = true;
      sidebar.pool.delete(session);
    });
    sidebar.focusRemoteSession = vi.fn();
    let checkoutStarted!: () => void;
    let finishCheckout!: (value: typeof worktree) => void;
    let refuseCheckout!: (error: Error) => void;
    const creating = new Promise<void>(resolve => { checkoutStarted = resolve; });
    sidebar.managedWorktrees.create.mockImplementation(() => new Promise((resolve, reject) => {
      finishCheckout = resolve;
      refuseCheckout = reject;
      checkoutStarted();
    }));

    const sending = sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "send", sessionId: "source", text: "Keep this prompt" },
      origin, phone ? "phone" : undefined);
    await creating;
    const host = GrokSidebar.prototype as any;
    if (phone) {
      host.parkRemoteSession.call(sidebar, "phone", other);
      phone.clients.select("phone", other.cwd);
      phone.clients.setActive("phone", other);
    } else {
      host.parkFocused.call(sidebar);
      sidebar.focused = other;
    }
    if (accepted) finishCheckout(worktree);
    else refuseCheckout(new Error("Checkout failed"));
    await sending;

    if (!accepted) {
      expect(sidebar.handleSend).not.toHaveBeenCalled();
      expect(phone ? phone.frames : messages).toContainEqual({ type: "desktopWorktreeState", sessionId: "source", state: "failed", text: "Checkout failed" });
      return;
    }
    expect(sidebar.handleSend).toHaveBeenCalledOnce();
    expect(sidebar.handleSend).toHaveBeenCalledWith("Keep this prompt", false,
      expect.objectContaining({ cwd, activeSessionId: "isolated" }), origin,
      undefined, undefined, undefined, [], expect.any(Function), false, { text: "Keep this prompt", chips: [] });
    expect(sidebar.managedWorktrees.remove).not.toHaveBeenCalled();
    expect(sidebar.focused).toBe(other);
    if (phone) {
      expect(phone.clients.active("phone")).toBe(other);
      expect(phone.clients.cwd("phone")).toBe(other.cwd);
      expect(phone.frames).toEqual([]);
    } else expect(messages).not.toContainEqual({ type: "desktopWorktreeState", sessionId: "source", state: "done", sent: true });
    expect(sidebar.writeDesktopMainDraft).not.toHaveBeenCalled();
    expect(sidebar.pool).toContainEqual(expect.objectContaining({ cwd, activeSessionId: "isolated" }));
    expect(sidebar.focusRemoteSession).not.toHaveBeenCalled();
  });

  it.each(["desk", "cloud"])("uses the Where choice for the command on a %s host and creates only on first send", async (host) => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, host === "cloud" ? "1" : "0");
    const { sidebar, source, messages } = await desktop();
    const createWorktree = vi.fn();
    source.client = { sessionId: "source", createWorktree } as unknown as Session["client"];
    sidebar.displayMode = () => "agent";
    sidebar.host.revealChatView = vi.fn();
    sidebar.postLocal = vi.fn();
    await sidebar.newWorktreeSession();
    expect(messages.at(-1)).toMatchObject({ state: "options", canChoose: true, where: "worktree" });
    expect(sidebar.managedWorktrees.create).not.toHaveBeenCalled();
    await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "send", sessionId: "source", text: "Task" }, "local");
    expect(sidebar.managedWorktrees.create).toHaveBeenCalledOnce();
    expect(createWorktree).not.toHaveBeenCalled();
  });

  it("opens a new composer when the Grok command is invoked from a conversation", async () => {
    const { sidebar, source, project } = await desktop();
    source.hasHistory = true;
    sidebar.host.revealChatView = vi.fn();
    sidebar.postLocal = vi.fn();
    sidebar.newFocusedSession = vi.fn();
    await sidebar.newWorktreeSession();
    expect(sidebar.newFocusedSession).toHaveBeenCalledWith("local", undefined, undefined, { cwd: project, provider: "grok" });
    expect(sidebar.managedWorktrees.create).not.toHaveBeenCalled();
  });

  it("opens a fresh worktree composer from an unsent DeepSeek branch", async () => {
    const { sidebar, source, project, data, messages } = await desktop();
    source.provider = "deepseek";
    source.deepseekHandoffPending = true;
    const branchMeta = { provider: "deepseek", providerCwd: project, customName: "(Fork) Source", promptHandoff: "Earlier turns" };
    data.set("grok.sessionMeta", { source: branchMeta });
    sidebar.host.revealChatView = vi.fn();
    sidebar.postLocal = vi.fn();
    sidebar.discardEmptySession = vi.fn();
    sidebar.stopSplitSidebarVoice = vi.fn();
    // Stand in for provider startup, keeping the command and Where/send gates real.
    sidebar.newFocusedSession = vi.fn(async (_origin, _cwd, _created, spawn) => {
      GrokSidebar.prototype["parkFocused"].call(sidebar);
      const fresh = new Session();
      fresh.activeSessionId = "fresh";
      fresh.cwd = spawn.cwd;
      fresh.provider = spawn.provider;
      sidebar.focused = fresh;
      sidebar.pool.add(fresh);
      sidebar.postDesktopWorktreeOptions(fresh);
    });
    await sidebar.newWorktreeSession();
    expect(sidebar.newFocusedSession).toHaveBeenCalledWith("local", undefined, undefined, { cwd: project, provider: "deepseek" });
    expect(sidebar.focused).not.toBe(source);
    expect(messages.at(-1)).toMatchObject({ sessionId: "fresh", canChoose: true, where: "worktree" });
    expect(sidebar.pool.has(source)).toBe(true);
    expect(data.get("grok.sessionMeta")).toEqual({ source: branchMeta });
    expect(sidebar.discardEmptySession).not.toHaveBeenCalled();
    expect(sidebar.managedWorktrees.create).not.toHaveBeenCalled();
    await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "send", sessionId: "fresh", text: "New task" }, "local");
    expect(sidebar.managedWorktrees.create).toHaveBeenCalledOnce();
    expect(sidebar.handleSend).toHaveBeenCalledWith("New task", false,
      expect.objectContaining({ cwd: sidebar.focused.cwd, activeSessionId: "isolated" }), "local",
      undefined, undefined, undefined, [], expect.any(Function), false, { text: "New task", chips: [] });
    expect(sidebar.focused.cwd).not.toBe(project);
  });

  it("keeps the Grok Apply RPC for older checkouts and guards it for managed ones", async () => {
    const { sidebar, source, project, cwd, worktree } = await desktop();
    const applyWorktree = vi.fn(async () => ({ status: "done", files: [] }));
    source.client = { sessionId: "source", applyWorktree } as unknown as Session["client"];
    source.worktree = { path: cwd, label: "Old worktree", sourceGitRoot: project };
    sidebar.host.showInformationMessage = vi.fn();
    await sidebar.applyFocusedWorktree(source, true);
    expect(applyWorktree).toHaveBeenCalledWith(cwd);
    source.worktree.managedId = worktree.id;
    await sidebar.applyFocusedWorktree(source, true);
    await sidebar.removeFocusedWorktree(source, true);
    expect(applyWorktree).toHaveBeenCalledOnce();
    expect(sidebar.host.showInformationMessage).toHaveBeenLastCalledWith("Remove this worktree from Worktrees in Coding settings.");
  });
  it.each(INTERNAL_PROVIDERS)("starts %s and sends the first prompt in the created checkout", async (provider) => {
    const { sidebar, source, project, cwd, worktree, messages } = await desktop();
    source.provider = provider;
    await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "send", sessionId: "source", text: "Task" }, "local");
    const target = sidebar.focused as Session;
    expect(target).not.toBe(source);
    expect(target.cwd).toBe(cwd);
    expect(target.provider).toBe(provider);
    expect(target.worktree).toMatchObject({ managedId: worktree.id, project });
    expect(sidebar.managedWorktrees.create).toHaveBeenCalledWith(project, "Task", "try/", expect.objectContaining({ signal: expect.anything() }));
    expect(sidebar.startSession.mock.calls[0][1]).toBe(target);
    expect(sidebar.handleSend.mock.calls[0].slice(0, 4)).toEqual(["Task", false, target, "local"]);
    expect(messages).toContainEqual({ type: "desktopWorktreeState", state: "done", sessionId: "source", sent: true });
    const webview = {};
    sidebar.view = { webview };
    sidebar.isAuthorizedCwd = (candidate: string) => pathsEqual(candidate, cwd);
    expect(sidebar.desktopFilePanelScope(webview).root).toBe(cwd);
  });

  it.each(["ready", "failed", "cancelled"])("attachment admission for a first worktree prompt (%s)", async outcome => {
    const { sidebar, source, messages } = await desktop();
    const photo = makeImageChip(path.join(__dirname, "fixtures", "portrait-blue.jpg"), 1, "image/jpeg");
    let finish!: () => void;
    sidebar.addDroppedFile = async () => {
      await new Promise<void>(resolve => { finish = resolve; });
      if (outcome !== "failed") source.chips.push(photo);
    };
    const attaching = sidebar.onAdmittedMessage({ type: "dropFile", path: photo.path, shift: false }, "local");
    const sending = sidebar.onAdmittedMessage({
      type: "desktopWorktree", action: "send", sessionId: "source", text: "Describe this",
    }, "local");
    // Let all other startup checks finish while the disk read is still pending.
    await new Promise<void>(resolve => setImmediate(resolve));
    if (outcome === "cancelled") {
      await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "cancel", sessionId: "source" }, "local");
    }
    finish();
    await Promise.all([attaching, sending]);
    if (outcome === "ready") {
      expect(sidebar.handleSend).toHaveBeenCalledOnce();
      expect(sidebar.handleSend.mock.calls[0][7]).toEqual([photo]);
      expect(messages.at(-1)).toMatchObject({ state: "done", sent: true });
    } else {
      expect(sidebar.managedWorktrees.create).not.toHaveBeenCalled();
      expect(sidebar.handleSend).not.toHaveBeenCalled();
      expect(sidebar.focused).toBe(source);
      expect(messages.at(-1)).toMatchObject({ state: outcome === "failed" ? "failed" : "done" });
      expect(messages.at(-1)).not.toHaveProperty("sent");
    }
  });

  it("remembers a project choice and refuses a remote or a stale composer request", async () => {
    const { sidebar, messages } = await desktop();
    await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "where", sessionId: "source", where: "worktree" }, "local");
    expect(messages.at(-1)).toMatchObject({ state: "options", where: "worktree" });
    await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "send", sessionId: "old", text: "wrong" }, "local");
    await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "send", sessionId: "source", text: "from phone" }, "remote");
    expect(sidebar.managedWorktrees.create).not.toHaveBeenCalled();
  });

  it.each(["same", "source", "checkout"])("checks the held launch selection before sending (changed %s)", async changed => {
    const { sidebar, source, messages } = await desktop();
    const picks = { currentModelId: "chosen-model", currentReasoningEffort: "low" };
    source.client = { sessionId: "source", ...picks } as Session["client"];
    sidebar.displayMode = () => "agent";
    const launchSelection = sidebar.desktopLaunchSelection(source);
    if (changed === "source") source.gen++;
    sidebar.disposeSession = vi.fn();
    sidebar.startSession.mockImplementation(async (_id: string, target: Session) => {
      target.activeSessionId = "isolated";
      return { ...picks, currentReasoningEffort: changed === "checkout" ? "high" : "low" };
    });
    await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "send", sessionId: "source", text: "Hello", launchSelection }, "local");
    if (changed === "source") expect(sidebar.managedWorktrees.create).not.toHaveBeenCalled();
    else expect(sidebar.startSession.mock.calls[0][4]).toMatchObject({ modelId: "chosen-model", effort: "low" });
    expect(sidebar.handleSend).toHaveBeenCalledTimes(changed === "same" ? 1 : 0);
    const done = messages.find(m => m.type === "desktopWorktreeState" && m.state === "done");
    if (changed === "same") expect(done).toMatchObject({ sent: true, targetSessionId: "isolated" });
    else expect(done).toEqual({ type: "desktopWorktreeState", state: "done", sessionId: "source" });
  });

  it("applies the selected Plan mode before sending the first worktree prompt", async () => {
    const { sidebar, source } = await desktop();
    source.client = { sessionId: "source", currentModelId: "chosen-model" } as Session["client"];
    source.planActive = true;
    sidebar.displayMode = (session: Session) => session.planActive ? "plan" : "agent";
    sidebar.setMode = vi.fn(async (_mode, session: Session) => { session.planActive = true; });
    await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "send", sessionId: "source", text: "Plan the task" }, "local");
    const target = sidebar.focused;
    expect(sidebar.startSession.mock.calls[0][4].modelId).toBe("chosen-model");
    expect(sidebar.setMode).toHaveBeenCalledWith("plan", target);
    expect(sidebar.setMode.mock.invocationCallOrder[0]).toBeLessThan(sidebar.handleSend.mock.invocationCallOrder[0]);
  });

  it.each([false, true])("cancels the creator and leaves the original composer bound (VS Code: %s)", async (vscode) => {
    const { sidebar, source, messages } = await desktop();
    const open = vi.fn();
    if (vscode) sidebar.host = { canSwitchWorkspaceFolder: false, openWorktreeWindow: open };
    let begin!: () => void;
    const creating = new Promise<void>(resolve => { begin = resolve; });
    sidebar.managedWorktrees.create.mockImplementation(async (_project, _title, _prefix, { signal }) => {
      begin();
      await new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
    });
    const sending = sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "send", sessionId: "source", text: "Cancel me" }, "local");
    await creating;
    await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "cancel", sessionId: "source" }, "local");
    await sending;
    expect(sidebar.startSession).not.toHaveBeenCalled();
    expect(sidebar.handleSend).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(sidebar.focused).toBe(source);
    expect(messages.at(-1)).toEqual({ type: "desktopWorktreeState", state: "done", sessionId: "source" });
  });

  it("recreates a missing folder by the host-owned id before reopening", async () => {
    const { sidebar, source, project, cwd, worktree, messages, data } = await desktop();
    data.set("grok.sessionMeta", { old: { provider: "grok", worktreePath: cwd, managedWorktreeProject: project,
      managedWorktreeId: worktree.id, sourceGitRoot: project } });
    expect(await sidebar.noticeMissingDesktopWorktree("old", source)).toBe(true);
    expect(messages.at(-1)).toMatchObject({ state: "missing", sessionId: "old", canRecreate: true });
    await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "recreate", sessionId: "old" }, "local");
    expect(sidebar.managedWorktrees.recreate).toHaveBeenCalledWith(worktree.id, { signal: expect.anything() });
    expect(sidebar.openSession).toHaveBeenCalledWith("old", cwd);
  });

  it("groups a managed session under its recorded project and resumes its own folder", async () => {
    const { sidebar, project, cwd, worktree, data } = await desktop();
    const overrides = { old: { provider: "codex", worktreeLabel: "try/task", worktreePath: cwd,
      managedWorktreeProject: project, managedWorktreeId: worktree.id, sourceGitRoot: project } };
    data.set("grok.sessionMeta", overrides);
    expect(sidebar.sessionCwdsForRepo(project, overrides)).toEqual([project, cwd]);
    expect(sidebar.sessionCwdsForRepo(path.join(project, "another-folder"), overrides)).not.toContain(cwd);
    const reopened = new Session();
    expect(sidebar.configureLocalResumeSession(reopened, "old", project)).toBe(true);
    expect(reopened.cwd).toBe(cwd);
    expect(reopened.worktree?.managedId).toBe(worktree.id);
    const row = { id: "old", cwd, worktreeLabel: worktree.branch };
    sidebar.annotateWorktreeLabels([row], overrides, project);
    expect(row).not.toHaveProperty("worktreeLabel");
  });

  it("resumes an unsent text continuation only in the project it was made in", async () => {
    const { sidebar, project, cwd, data } = await desktop();
    // Earlier turns travel as text (no transcript file), but they still belong to the recorded folder.
    data.set("grok.sessionMeta", { handoff: { provider: "codex", providerCwd: cwd, customName: "Fix login 2",
      promptHandoff: "Earlier conversation as text" } });
    const reopened = new Session();
    const opened = sidebar.configureLocalResumeSession(reopened, "handoff", project);
    expect(opened ? reopened.cwd : undefined).not.toBe(project);
    if (opened) expect(reopened.cwd).toBe(cwd);
  });

  it.each(["live", "parked"])("uses the existing transcript handoff for a %s DeepSeek conversation", async where => {
    const { sidebar, source, project, cwd } = await desktop();
    sidebar.defaultModeCohort = "new";
    source.provider = "deepseek";
    source.deepseekHarness = "minimal";
    if (where === "live") source.client = { sessionId: "source", currentModelId: "chosen-model" } as Session["client"];
    else source.buffer.push({ type: "session", sessionId: "source", models: [], currentModelId: "chosen-model", provider: "deepseek" });
    source.hasHistory = true;
    source.buffer.push({ type: "userMessage", text: "The earlier request" }, { type: "messageChunk", text: "The earlier reply" });
    sidebar.sessionDisplayName = () => "Original";
    sidebar.desktopWorktreePreviews.set(source, { root: project, status: "" });
    await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "continue", sessionId: "source", moveChanges: false }, "local");
    const opts = sidebar.startSession.mock.calls[0][4];
    expect(sidebar.focused).toMatchObject({ cwd, provider: "deepseek", deepseekHarness: "minimal" });
    expect(opts).toMatchObject({ modelId: "chosen-model", deepseekHarness: "minimal" });
    expect(opts.continuation).toMatchObject({ keepSource: true, parent: { id: "source", title: "Original" } });
    expect(opts.continuation.prompt).toContain("The earlier reply");
    expect(opts.continuation.prompt).toContain("a new Git worktree");
    expect(sidebar.handleSend).not.toHaveBeenCalled();
  });

  it("continues a cold conversation in the project using its saved transcript", async () => {
    const { sidebar, source, project, cwd, worktree, messages, data } = await desktop();
    data.set("grok.sessionMeta", { old: { provider: "muse", customName: "Original", worktreePath: cwd,
      managedWorktreeProject: project, managedWorktreeId: worktree.id, sourceGitRoot: project } });
    await saveWorktreeTranscript(sidebar.context.globalStorageUri.fsPath, "old", [
      { type: "userMessage", text: "Remember the earlier request" },
      { type: "messageChunk", text: "I remember it." },
    ]);
    sidebar.managedWorktrees.canRecreate.mockResolvedValue(false);
    expect(await sidebar.noticeMissingDesktopWorktree("old", source)).toBe(true);
    expect(messages.at(-1)).toMatchObject({ state: "missing", canRecreate: false });
    await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "useProject", sessionId: "old" }, "local");
    expect(sidebar.focused).toMatchObject({ provider: "muse", cwd: project });
    const handoff = sidebar.startSession.mock.calls[0][4].continuation;
    expect(handoff).toMatchObject({ parent: { id: "old", title: "Original" }, keepSource: true });
    expect(handoff.prompt).toContain("the project folder");
    expect(await fs.readFile(handoff.file, "utf8")).toContain("Remember the earlier request");
    expect(sidebar.managedWorktrees.recreate).not.toHaveBeenCalled();
  });
});

describe("VS Code managed worktree routing", () => {
  it.each([false, true])("settles Cancel according to whether the new window claimed the prompt (%s)", async (claimed) => {
    const { sidebar, source, cwd, worktree, messages } = await desktop();
    let openStarted!: () => void;
    const opening = new Promise<void>(resolve => { openStarted = resolve; });
    const open = vi.fn(async () => {
      if (claimed) expect((await takeWorktreeWindowHandoff(cwd))?.handoff).toMatchObject({ text: "Original draft" });
      openStarted();
    });
    sidebar.host = { canSwitchWorkspaceFolder: false, openWorktreeWindow: open };
    sidebar.postChips = vi.fn();
    const sending = sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "send", sessionId: "source", text: "Original draft" }, "local");
    await opening;
    expect(messages.at(-1)).toEqual({ type: "desktopWorktreeState", state: "starting", sessionId: "source",
      cancellable: true, waitingForWindow: true });
    await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "cancel", sessionId: "source" }, "local");
    await sending;
    const done = { type: "desktopWorktreeState", state: "done", sessionId: "source" };
    if (claimed) {
      // The window took the prompt and is starting it: keeping the text here too
      // would invite a second send of the same prompt.
      expect(messages.at(-1)).toEqual({ ...done, sent: true, windowStatus: "The new window is still starting the session." });
      expect(sidebar.managedWorktrees.remove).not.toHaveBeenCalled();
    } else {
      expect(messages.at(-1)).toEqual(done);
      expect(sidebar.managedWorktrees.remove).toHaveBeenCalledWith(worktree.id);
    }
    expect(sidebar.focused).toBe(source);
    expect(await takeWorktreeWindowHandoff(cwd)).toBeUndefined();
  });

  it("keeps a first send the new window took but never confirmed by the deadline", async () => {
    const { sidebar, cwd, messages } = await desktop();
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    // The window claims the prompt, then is closed while starting: no result ever comes.
    const open = vi.fn(async () => {
      expect((await takeWorktreeWindowHandoff(cwd))?.handoff).toMatchObject({ text: "Original draft" });
      clock.mockReturnValue(now + 5 * 60_000);
    });
    sidebar.host = { canSwitchWorkspaceFolder: false, openWorktreeWindow: open };
    sidebar.postChips = vi.fn();
    try {
      await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "send", sessionId: "source", text: "Original draft" }, "local");
      expect(messages.at(-1)).toEqual({ type: "desktopWorktreeState", state: "done", sessionId: "source",
        windowStatus: "The new window didn't confirm your message, so it is still here. Check that window before you send it again." });
      expect(sidebar.managedWorktrees.remove).not.toHaveBeenCalled();
    } finally {
      clock.mockRestore();
    }
  });

  it("returns an unclaimed VS Code first send to the composer with the trust explanation", async () => {
    const { sidebar, source, cwd, worktree, messages } = await desktop();
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const open = vi.fn(async () => { clock.mockReturnValue(now + 5 * 60_000); });
    sidebar.host = { canSwitchWorkspaceFolder: false, openWorktreeWindow: open };
    try {
      await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "send", sessionId: "source", text: "Original draft" }, "local");
      expect(messages.at(-1)).toEqual({ type: "desktopWorktreeState", state: "failed", sessionId: "source",
        text: "AFK Pilot didn't start in the new window, so your message is back here. If VS Code showed Restricted Mode there, trust the worktrees folder once in AFK Pilot Settings, then send again." });
      expect(open).toHaveBeenCalledWith(cwd);
      expect(sidebar.focused).toBe(source);
      expect(sidebar.handleSend).not.toHaveBeenCalled();
      expect(sidebar.managedWorktrees.remove).toHaveBeenCalledWith(worktree.id);
      expect(await takeWorktreeWindowHandoff(cwd)).toBeUndefined();
    } finally {
      clock.mockRestore();
    }
  });

  it("opens Grok's continuation in the new window with its transcript and leaves the original open", async () => {
    const { sidebar, source, project, cwd, worktree, messages } = await desktop();
    source.hasHistory = true;
    source.buffer.push({ type: "userMessage", text: "An earlier question" });
    sidebar.sessionDisplayName = () => "Original";
    sidebar.desktopWorktreePreviews.set(source, { root: project, status: "" });
    const open = vi.fn(async () => {
      const request = await takeWorktreeWindowHandoff(cwd);
      expect(request?.handoff).toMatchObject({ kind: "continue", provider: "grok", continuation: {
        parent: { id: "source", title: "Original" }, keepSource: true,
      } });
      if (request?.handoff.kind !== "continue") throw new Error("Missing continuation");
      expect(await fs.readFile(request.handoff.continuation.file, "utf8")).toContain("An earlier question");
      const destination = await desktop();
      destination.sidebar.context = sidebar.context;
      await destination.sidebar.applyWorktreeWindowLaunch({ worktree, request });
      expect(destination.sidebar.startSession.mock.calls[0][4].continuation).toBe(request.handoff.continuation);
      expect(destination.sidebar.focused.cwd).toBe(cwd);
      expect(destination.sidebar.handleSend).not.toHaveBeenCalled();
    });
    sidebar.host = { canSwitchWorkspaceFolder: false, openWorktreeWindow: open };
    await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "continue", sessionId: "source", moveChanges: false }, "local");
    expect(open).toHaveBeenCalledWith(cwd);
    expect(sidebar.focused).toBe(source);
    expect(sidebar.startSession).not.toHaveBeenCalled();
    expect(messages.at(-1)).toEqual({ type: "desktopWorktreeState", state: "done", sessionId: "source",
      windowStatus: "Session started in a new window." });
  });
  it.each(INTERNAL_PROVIDERS)("hands off %s and keeps the original session in the project", async (provider) => {
    const { sidebar, source, project, cwd, worktree, messages } = await desktop();
    source.provider = provider;
    sidebar.postChips = vi.fn();
    sidebar.displayMode = () => "plan";
    source.client = { sessionId: "source", currentModelId: "chosen-model" } as Session["client"];
    const open = vi.fn(async () => {
      const request = await takeWorktreeWindowHandoff(cwd);
      expect(request?.handoff).toMatchObject({
        kind: "start", project, provider, mode: "plan", modelId: "chosen-model", text: "Task",
      });
      await request!.complete("started");
    });
    sidebar.host = { canSwitchWorkspaceFolder: false, openWorktreeWindow: open };
    await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "where", sessionId: "source", where: "worktree" }, "local");
    expect(messages.at(-1)).toMatchObject({ state: "options", canChoose: true, where: "worktree" });
    await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "send", sessionId: "source", text: "Task" }, "local");
    expect(open).toHaveBeenCalledWith(cwd);
    expect(sidebar.startSession).not.toHaveBeenCalled();
    expect(sidebar.handleSend).not.toHaveBeenCalled();
    expect(sidebar.managedWorktrees.remove).not.toHaveBeenCalledWith(worktree.id);
    expect(sidebar.focused).toBe(source);
    expect(messages.at(-1)).toMatchObject({ state: "done", sent: true, windowStatus: "Session started in a new window." });
  });

  it("binds the destination session to the checkout before admitting the first prompt", async () => {
    const { sidebar, project, cwd, worktree } = await desktop();
    sidebar.defaultModeCohort = "new";
    sidebar.displayMode = (target: Session) => target.planActive ? "plan" : "agent";
    sidebar.setMode = vi.fn(async (_mode, target: Session) => { target.planActive = true; });
    sidebar.handleSend.mockImplementation(async (...args) => { args[6](); });
    const complete = vi.fn(async () => {});
    await sidebar.applyWorktreeWindowLaunch({ worktree, request: {
      handoff: { kind: "start", project, provider: "deepseek", deepseekHarness: "minimal", mode: "plan",
        modelId: "chosen-model", text: "Plan the task", chips: [] },
      complete,
    } });
    const target = sidebar.focused as Session;
    expect(target.cwd).toBe(cwd);
    expect(target.worktree).toMatchObject({ managedId: worktree.id, project });
    expect(target.provider).toBe("deepseek");
    expect(sidebar.startSession.mock.calls[0][4]).toMatchObject({ modelId: "chosen-model", deepseekHarness: "minimal" });
    expect(sidebar.setMode).toHaveBeenCalledWith("plan", target);
    expect(sidebar.persistWorktreeBinding.mock.invocationCallOrder[0]).toBeLessThan(sidebar.handleSend.mock.invocationCallOrder[0]);
    expect(sidebar.handleSend.mock.calls[0].slice(0, 4)).toEqual(["Plan the task", false, target, "local"]);
    expect(complete).toHaveBeenCalledOnce();
    expect(complete).toHaveBeenCalledWith("started");
    // New Session in this window starts in the checkout the window shows.
    expect(sidebar.selectedRepoCwd).toBe(cwd);
  });

  it("selects the window's checkout for its own project row, and lists the whole project's history", async () => {
    const { sidebar, project, cwd } = await desktop();
    sidebar.managedWorktreeProjectFor = (p: string) => (p === cwd ? project : undefined);
    const other = path.join(path.dirname(project), "other");
    // The desktop app (no worktree windows): a row is its own folder.
    expect(sidebar.windowCheckoutFor(project)).toBe(project);
    // A VS Code window opened on the managed checkout.
    sidebar.host = { canSwitchWorkspaceFolder: false, openWorktreeWindow: vi.fn() };
    sidebar.workspaceRoot = () => cwd;
    expect(sidebar.windowCheckoutFor(project)).toBe(cwd);
    expect(sidebar.windowCheckoutFor(other)).toBe(other);
    expect(sidebar.windowCheckoutFor(cwd)).toBe(cwd);
    // The project's own window keeps its folder.
    sidebar.workspaceRoot = () => project;
    expect(sidebar.windowCheckoutFor(project)).toBe(project);
    // History in the worktree window is built for the project, not only the checkout.
    sidebar.workspaceRoot = () => cwd;
    sidebar.selectedRepoCwd = cwd;
    sidebar.buildSessionsList = vi.fn(() => ({ type: "sessions", sessions: [] }));
    sidebar.postLocal = vi.fn(); sidebar.postSessionName = vi.fn();
    sidebar.postSessionsListNow({});
    expect(sidebar.buildSessionsList).toHaveBeenCalledWith(project, {}, undefined);
    // A catalog refresh keeps the checkout selected while another project's chat is focused.
    const focusedElsewhere = new Session();
    focusedElsewhere.cwd = other;
    Object.assign(sidebar, {
      focused: focusedElsewhere, normalizeArchiveChoices: vi.fn(), remoteClients: { clients: () => [] },
      localRepoCatalogEntries: () => [{ cwd: project, available: true }, { cwd: other, available: true }],
      displayedRepoEntries: (entries: unknown[]) => entries, defaultProviderForProject: () => "grok",
      canAddProjectFolder: () => true,
    });
    sidebar.host.workspaceRoot = () => cwd;
    sidebar.selectedRepoCwd = cwd;
    GrokSidebar.prototype["postRepoCatalog"].call(sidebar);
    expect(sidebar.selectedRepoCwd).toBe(cwd);
    expect(sidebar.postLocal).toHaveBeenLastCalledWith(expect.objectContaining({ type: "repos", selectedCwd: project }));
    // New Session beside the chat, from the project's row, starts in the checkout too.
    sidebar.host.canOpenConversationEditor = true;
    sidebar.resolveLocalRepoTarget = (p: string) => ({ cwd: p, available: true });
    sidebar.newEditorSession = vi.fn();
    await sidebar.onProjectsRailMessage({ type: "newConversationBeside", cwd: project });
    expect(sidebar.newEditorSession).toHaveBeenCalledWith(undefined, cwd);
  });

  it("keeps a desktop selection on a managed checkout opened as its own project", async () => {
    const { sidebar, project, cwd, source } = await desktop();
    sidebar.managedWorktreeProjectFor = (p: string) => (p === cwd ? project : undefined);
    source.cwd = cwd;
    Object.assign(sidebar, {
      normalizeArchiveChoices: vi.fn(), remoteClients: { clients: () => [] }, postLocal: vi.fn(),
      localRepoCatalogEntries: () => [{ cwd: project, available: true }, { cwd, available: true }],
      displayedRepoEntries: (entries: unknown[]) => entries, defaultProviderForProject: () => "grok",
      canAddProjectFolder: () => true,
    });
    sidebar.host.workspaceRoot = () => cwd;
    sidebar.selectedRepoCwd = cwd;
    GrokSidebar.prototype["postRepoCatalog"].call(sidebar);
    expect(sidebar.selectedRepoCwd).toBe(cwd);
    // The rail shows the row the host selected, and History lists that folder.
    expect(sidebar.postLocal).toHaveBeenLastCalledWith(expect.objectContaining({ type: "repos", selectedCwd: cwd }));
    sidebar.buildSessionsList = vi.fn(() => ({ type: "sessions", sessions: [] }));
    sidebar.postSessionName = vi.fn();
    sidebar.postSessionsListNow({});
    expect(sidebar.buildSessionsList).toHaveBeenCalledWith(cwd, {}, undefined);
  });

  it("lists an adapter conversation from a worktree folder in its project's history", async () => {
    const { sidebar, project, cwd } = await desktop();
    const entry = { id: "codex-wt", title: "Fix the retry", updatedAt: Date.now(), cwd, provider: "codex" };
    const live = new Session();
    live.provider = "codex"; live.activeSessionId = "codex-live"; live.cwd = cwd;
    Object.assign(sidebar, {
      authorizedSessionCwds: () => [project, cwd],
      sessionCwdsForRepo: (repo: string) => (repo === project ? [project, cwd] : [repo]),
      connectedProviders: () => ["grok", "codex"], hasProviderConsent: () => false,
      scheduleAdapterHistoryRefresh: vi.fn(),
      buildGrokSessionsList: () => ({ type: "sessions", entries: [], total: 0, hasMore: false, offset: 0, nextOffset: 0, dots: {} }),
      codexSessionCache: new Map([[projectProviderKey(cwd), [entry]]]),
      annotateWorktreeLabels: vi.fn(), dotForId: () => "none",
      pool: new Set([live]),
      liveSessionEntry: (s: Session, id: string, at: string) => ({ id, title: "Live", updatedAt: Date.now(), cwd: at, provider: s.provider }),
    });
    vi.stubEnv("CODEX_HOME", path.join(project, ".codex"));
    const list = await sidebar.buildSessionsList(project, { offset: 0, limit: 20 }, null);
    expect(list.entries.map((e: { id: string }) => e.id).sort()).toEqual(["codex-live", "codex-wt"]);
    expect(sidebar.scheduleAdapterHistoryRefresh).toHaveBeenCalledWith("codex", cwd);
  });

  it("does not offer a conversation already in a managed worktree another new worktree", async () => {
    const { sidebar, source, project, cwd, worktree, messages } = await desktop();
    source.cwd = cwd;
    source.hasHistory = true;
    source.worktree = { path: cwd, label: "", sourceGitRoot: project, managedId: worktree.id, project };
    sidebar.postDesktopWorktreeOptions(source);
    expect(messages.at(-1)).toMatchObject({ state: "options", managed: true, canContinue: false });
    for (const action of ["preview", "continue"] as const) {
      await sidebar.onAdmittedMessage({ type: "desktopWorktree", action, sessionId: "source", moveChanges: true }, "local");
      expect(messages.at(-1)).toEqual({ type: "desktopWorktreeState", sessionId: "source", state: "failed",
        text: "Worktrees are unavailable for this conversation right now." });
    }
    expect(sidebar.managedWorktrees.create).not.toHaveBeenCalled();
  });

  it("reveals the destination panel on activation and claims the handoff when it is ready", async () => {
    const { sidebar, project, cwd, worktree } = await desktop();
    sidebar.worktreeForWindow = vi.fn(async () => worktree);
    sidebar.host = { appendLine: vi.fn(), revealChatView: vi.fn(async () => {}) };
    const open = vi.fn(async () => {
      try {
        await sidebar.watchWorktreeWindowHandoffs();
        // At least once: on macOS fs.watch can also report the file written just before
        // the watch began, and revealing an already revealed panel changes nothing.
        await vi.waitFor(() => expect(sidebar.host.revealChatView).toHaveBeenCalled());
        const launch = await sidebar.takeWorktreeWindowLaunch();
        expect(launch?.request.handoff).toMatchObject({ kind: "start", text: "Task" });
        await launch.request.complete("started");
      } finally {
        sidebar.worktreeWindowWatcher?.close();
      }
    });
    expect(await publishWorktreeWindowHandoff(cwd, { kind: "start", project, provider: "grok", text: "Task", chips: [] },
      open)).toBe("started");
  });

  it("reopens the chat it still holds after its agent stopped, never a second one", async () => {
    const { sidebar, project } = await desktop();
    const held = Object.assign(new Session(), { provider: "grok", activeSessionId: "history-id", cwd: project,
      chips: [makeImplicitChip(path.join(project, "left-open.ts"), "left-open.ts")] });
    sidebar.pool.add(held);
    sidebar.remoteClients = { clients: () => [] };
    sidebar.host = { ...sidebar.host, getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback }) };
    sidebar.activeEditorForContext = () => undefined;
    sidebar.postChips = vi.fn();
    sidebar.startSession = vi.fn(async () => ({}));
    await sidebar.openSessionReserved("history-id", project);
    expect(sidebar.focused).toBe(held);
    // Not the file that was open when it was left.
    expect(held.chips).toEqual([]);
    expect(sidebar.startSession).toHaveBeenCalledWith("history-id", held, "ensure", undefined);
    expect([...sidebar.pool].filter((session: any) => session.activeSessionId === "history-id")).toEqual([held]);
  });

  it("routes a history click to its checkout window and recovers a missing checkout in place", async () => {
    const { sidebar, source, project, cwd, worktree, messages, data } = await desktop();
    const open = vi.fn(async () => {
      expect((await takeWorktreeWindowHandoff(cwd))?.handoff).toEqual({ kind: "resume", id: "history-id" });
    });
    sidebar.host = { canSwitchWorkspaceFolder: false, openWorktreeWindow: open };
    data.set("grok.sessionMeta", { "history-id": { provider: "codex", worktreePath: cwd, managedWorktreeProject: project,
      managedWorktreeId: worktree.id, sourceGitRoot: project } });
    sidebar.managedWorktrees.hasCheckout.mockResolvedValueOnce(true).mockResolvedValueOnce(true);
    await sidebar.openSessionReserved("history-id", project);
    expect(open).toHaveBeenCalledOnce();
    expect(sidebar.focused).toBe(source);
    sidebar.workspaceRoot = () => cwd;
    expect(await sidebar.openManagedWorktreeWindow("history-id")).toBe(false);
    sidebar.workspaceRoot = () => project;
    await sidebar.openSessionReserved("history-id", project);
    expect(open).toHaveBeenCalledOnce();
    expect(messages.at(-1)).toMatchObject({ state: "missing", sessionId: "history-id", canRecreate: true });
  });

  it("groups a VS Code managed worktree window under its parent project with the Your IDE badge and never as a separate project", async () => {
    const dir = await fs.mkdtemp(path.join(process.cwd(), ".vscode-worktree-projects-"));
    scratch.push(dir);
    vi.stubEnv("GROK_HOME", path.join(dir, "grok-home"));
    const parent = path.join(dir, "GitHub", "accredia");
    const clone = path.join(dir, "other", "accredia-clone");
    const wtRoot = path.join(dir, "managed-worktrees");
    const wtId = "a".repeat(32);
    const wtCwd = path.join(wtRoot, wtId, "accredia");
    const commonDir = path.join(parent, ".git");
    const adminDir = path.join(commonDir, "worktrees", "accredia-wt");
    await fs.mkdir(adminDir, { recursive: true });
    await fs.mkdir(path.join(clone, ".git"), { recursive: true });
    await fs.mkdir(wtCwd, { recursive: true });
    await fs.writeFile(path.join(wtCwd, ".git"), `gitdir: ${adminDir}\n`);
    await fs.writeFile(path.join(adminDir, "gitdir"), `${path.join(wtCwd, ".git")}\n`);
    await fs.writeFile(path.join(adminDir, "afk-pilot-owner"), wtId);
    await fs.writeFile(path.join(wtRoot, wtId, "worktree.json"), JSON.stringify({
      sourceRepo: parent, commonDir, branch: "afk/hello",
    }));

    const sidebar = Object.create(GrokSidebar.prototype) as any;
    const posted: HostMsg[] = [];
    const focused = new Session();
    focused.cwd = wtCwd;
    const overrides = {
      "wt-session": {
        provider: "grok",
        worktreePath: wtCwd,
        managedWorktreeId: wtId,
        managedWorktreeProject: parent,
        sourceGitRoot: parent,
      },
    };
    const data = new Map<string, unknown>([
      ["grok.sessionMeta", overrides],
      ["grok.extraProjectFolders", [clone]],
    ]);
    Object.assign(sidebar, {
      host: {
        canSwitchWorkspaceFolder: false,
        canArchiveRepos: false,
        openWorktreeWindow: vi.fn(),
        workspaceRoot: () => wtCwd,
        workspaceFolders: () => [wtCwd],
        appendLine: vi.fn(),
      },
      state: {
        get: (key: string, fallback: unknown) => data.get(key) ?? fallback,
        update: async (key: string, value: unknown) => data.set(key, value),
      },
      focused,
      pool: new Set([focused]),
      worktreeCache: [],
      managedWorktreeRoot: wtRoot,
      managedWorktrees: new ManagedWorktrees(wtRoot),
      remoteClients: { clients: () => [] },
      defaultProviderForProject: () => undefined,
      postLocal: (msg: HostMsg) => posted.push(msg),
    });

    // Even before focused.worktree is bound, checkoutAtSync + metadata map the
    // worktree window to its parent project.
    sidebar.postRepoCatalog();
    const reposMsg = posted.find((m): m is Extract<HostMsg, { type: "repos" }> => m.type === "repos")!;
    expect(reposMsg).toBeTruthy();
    const cwds = reposMsg.entries.map((e) => e.cwd);
    expect(cwds.some((c) => pathsEqual(c, parent))).toBe(true);
    expect(cwds.some((c) => pathsEqual(c, wtCwd))).toBe(false);
    // A separate clone of another checkout stays its own independent project.
    expect(cwds.some((c) => pathsEqual(c, clone))).toBe(true);
    // Parent carries the "Your IDE" badge (workspaceCwd) and is selected;
    // activeCwd stays the worktree path (display grouping only).
    expect(pathsEqual(reposMsg.workspaceCwd || "", parent)).toBe(true);
    expect(pathsEqual(reposMsg.selectedCwd, parent)).toBe(true);
    expect(pathsEqual(reposMsg.activeCwd, wtCwd)).toBe(true);
    // Single project name without the worktree hash prefix.
    const parentEntry = reposMsg.entries.find((e) => pathsEqual(e.cwd, parent))!;
    expect(parentEntry.label).toBe("accredia");
    // Sessions for the parent include the worktree path, and no separate
    // worktree entry exists to show the session a second time.
    expect(sidebar.sessionCwdsForRepo(parent, overrides)).toEqual([parent, wtCwd]);
    expect(sidebar.projectInitExcludeRoots()).toContain(wtRoot);
  });

  it("advertises canEnable when Worktrees are off in Coding mode on a Git project", async () => {
    const { sidebar, messages, data } = await desktop();
    data.set("grok.managedWorktrees", { enabled: false, branchPrefix: "afk/" });
    sidebar.postDesktopWorktreeOptions();
    expect(messages.at(-1)).toMatchObject({
      type: "desktopWorktreeState", state: "options", canChoose: false, canEnable: true,
    });
    // Knowledge mode never offers canEnable.
    data.set("grok.appPurpose", "knowledge");
    sidebar.postDesktopWorktreeOptions();
    expect(messages.at(-1)).toMatchObject({
      type: "desktopWorktreeState", state: "options", canChoose: false,
    });
    expect((messages.at(-1) as Record<string, unknown>).canEnable).toBeUndefined();
  });

  it("attaches host-local worktreeInfo to session rows and desktopWorktreeState, and strips it for remotes", async () => {
    const { sidebar, source, project, cwd, worktree, messages, data } = await desktop();
    sidebar.managedWorktrees.recordSync = vi.fn((id: string) => id === worktree.id ? worktree : undefined);
    sidebar.managedWorktrees.checkoutAtSync = vi.fn((p: string) => pathsEqual(p, cwd) ? worktree : undefined);
    const overrides = {
      wt1: {
        provider: "codex" as const,
        worktreePath: cwd,
        managedWorktreeId: worktree.id,
        managedWorktreeProject: project,
        sourceGitRoot: project,
      },
    };
    data.set("grok.sessionMeta", overrides);

    // Desktop host: inWindow is omitted.
    const deskRow: any = { id: "wt1", cwd, displayName: "Task", rawSummary: "", updatedAt: 1, createdAt: 1, numMessages: 1 };
    sidebar.annotateWorktreeLabels([deskRow], overrides, project);
    expect(deskRow.worktreeLabel).toBeUndefined();
    expect(deskRow.worktreeInfo).toEqual({
      branch: "try/task",
      path: cwd,
      project: "project",
      projectPath: project,
      managed: true,
    });

    // VS Code worktree window: inWindow is true; parent window: inWindow omitted.
    sidebar.host = { canSwitchWorkspaceFolder: false, openWorktreeWindow: vi.fn(), appendLine: vi.fn() };
    sidebar.workspaceRoot = () => cwd;
    const vsHereRow: any = { id: "wt1", cwd, displayName: "Task", rawSummary: "", updatedAt: 1, createdAt: 1, numMessages: 1 };
    sidebar.annotateWorktreeLabels([vsHereRow], overrides, project);
    expect(vsHereRow.worktreeInfo?.inWindow).toBe(true);

    source.activeSessionId = "wt1";
    source.cwd = cwd;
    source.worktree = { path: cwd, label: "", sourceGitRoot: project, managedId: worktree.id, project };
    sidebar.postDesktopWorktreeOptions(source);
    expect(messages.at(-1)).toMatchObject({
      type: "desktopWorktreeState",
      state: "options",
      sessionId: "wt1",
      managed: true,
      canChoose: false,
      worktree: {
        branch: "try/task",
        path: cwd,
        project: "project",
        projectPath: project,
        managed: true,
        inWindow: true,
      },
    });

    // Remote transform strips worktreeInfo from session list frames.
    const stripped = transformHostMsgForRemote({
      type: "sessions",
      entries: [vsHereRow],
      activeId: null,
      dots: {},
      offset: 0,
      total: 1,
      hasMore: false,
      query: "",
    }, {}) as Extract<HostMsg, { type: "sessions" }>;
    expect(stripped.entries[0]).not.toHaveProperty("worktreeInfo");
    expect(stripped.entries[0]).toHaveProperty("managedWorktree", true);
  });

  it("handles a resume handoff in an already-open worktree window without opening a second window", async () => {
    const { sidebar, project, cwd, worktree, data } = await desktop();
    await fs.mkdir(cwd, { recursive: true });
    data.set("grok.sessionMeta", {
      "wt-chat": {
        provider: "codex",
        worktreePath: cwd,
        managedWorktreeId: worktree.id,
        managedWorktreeProject: project,
        sourceGitRoot: project,
      },
      "wt-tab": {
        provider: "codex",
        worktreePath: cwd,
        managedWorktreeId: worktree.id,
        managedWorktreeProject: project,
        sourceGitRoot: project,
      },
    });
    sidebar.worktreeForWindow = vi.fn(async () => worktree);
    sidebar.chatReadyForHandoff = true;
    sidebar.noteSessionOpened = vi.fn();
    sidebar.host = { canSwitchWorkspaceFolder: false, openWorktreeWindow: vi.fn(), appendLine: vi.fn(), revealChatView: vi.fn(async () => {}) };
    sidebar.workspaceRoot = () => cwd;

    // 1. Already-open worktree window watches and claims a resume handoff for an inactive chat.
    try {
      await sidebar.watchWorktreeWindowHandoffs();
      const open = vi.fn(async () => {});
      expect(await publishWorktreeWindowHandoff(cwd, { kind: "resume", id: "wt-chat" }, open)).toBe("started");
      await vi.waitFor(() => expect(sidebar.openSession).toHaveBeenCalledWith("wt-chat", cwd));
      expect(sidebar.host.revealChatView).toHaveBeenCalled();

      // 2. If the requested conversation is already live in this window's focused chat, don't re-open/replay it.
      sidebar.openSession.mockClear();
      sidebar.focused.activeSessionId = "wt-chat";
      sidebar.focused.client = {} as Session["client"];
      sidebar.markRead = vi.fn();
      expect(await publishWorktreeWindowHandoff(cwd, { kind: "resume", id: "wt-chat" }, open)).toBe("started");
      await vi.waitFor(() => expect(sidebar.markRead).toHaveBeenCalledWith(sidebar.focused));
      expect(sidebar.openSession).not.toHaveBeenCalled();

      // 3. If the requested conversation is open in an editor tab, reveal that tab.
      const fakeTab = { session: { activeSessionId: "wt-tab" } };
      sidebar.editorChatById = vi.fn((id: string) => id === "wt-tab" ? fakeTab : undefined);
      sidebar.revealConversationEditor = vi.fn();
      expect(await publishWorktreeWindowHandoff(cwd, { kind: "resume", id: "wt-tab" }, open)).toBe("started");
      await vi.waitFor(() => expect(sidebar.revealConversationEditor).toHaveBeenCalledWith(fakeTab));
    } finally {
      sidebar.worktreeWindowWatcher?.close();
    }
  });

  it("does not reveal the source window's chat after handing off a rail click, and skips other-window worktrees on reopen/delete", async () => {
    const { sidebar, project, cwd, worktree, data } = await desktop();
    const overrides = {
      "wt-id": {
        provider: "grok" as const,
        worktreePath: cwd,
        managedWorktreeId: worktree.id,
        managedWorktreeProject: project,
        sourceGitRoot: project,
      },
    };
    data.set("grok.sessionMeta", overrides);
    data.set("grok.lastConversation", { [project.replace(/\\/g, "/").toLowerCase()]: "wt-id" });
    const open = vi.fn(async () => {
      await takeWorktreeWindowHandoff(cwd);
    });
    const revealChatView = vi.fn(async () => {});
    sidebar.host = { canSwitchWorkspaceFolder: false, openWorktreeWindow: open, appendLine: vi.fn(), revealChatView };
    sidebar.managedWorktrees.hasCheckout.mockResolvedValue(true);
    sidebar.usableProviders = () => ["grok"];

    // Cold-start reopen must never unexpectedly open another worktree window.
    expect(sidebar.conversationToReopen()).toBeUndefined();
    expect(sidebar.isOtherWorktreeWindowSession("wt-id", overrides)).toBe(true);

    // Rail resume hands off to the worktree window and does NOT yank focus back to source window's chat.
    sidebar.projectsRailChatDestination = () => ({ editor: false });
    sidebar.onMessage = vi.fn(async () => { await sidebar.openManagedWorktreeWindow("wt-id"); });
    await sidebar.onProjectsRailMessage({ type: "resumeSession", id: "wt-id", cwd: project, claim: true });
    expect(open).toHaveBeenCalledWith(cwd);
    expect(revealChatView).not.toHaveBeenCalled();
  });
});
