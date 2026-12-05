import { afterEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { INTERNAL_PROVIDERS } from "../src/acp-backend";
import { GrokSidebar } from "../src/sidebar";
import { Session } from "../src/session";
import { pathsEqual } from "../src/worktree";
import { saveWorktreeTranscript } from "../src/provider-continuation";
import type { HostMsg } from "../src/protocol";

const scratch: string[] = [];
afterEach(async () => {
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
    worktreeCache: [],
    managedWorktrees: { create: vi.fn(async () => worktree), remove: vi.fn(), hasCheckout: vi.fn(async () => false),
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

describe("desktop managed worktree routing", () => {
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

  it("remembers a project choice and refuses a remote or a stale composer request", async () => {
    const { sidebar, messages } = await desktop();
    await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "where", sessionId: "source", where: "worktree" }, "local");
    expect(messages.at(-1)).toMatchObject({ state: "options", where: "worktree" });
    await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "send", sessionId: "old", text: "wrong" }, "local");
    await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "send", sessionId: "source", text: "from phone" }, "remote");
    expect(sidebar.managedWorktrees.create).not.toHaveBeenCalled();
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

  it("cancels the creator and leaves the original composer bound", async () => {
    const { sidebar, source, messages } = await desktop();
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

  it("uses the existing transcript handoff for a provider without native forks", async () => {
    const { sidebar, source, project, cwd } = await desktop();
    source.provider = "deepseek";
    source.hasHistory = true;
    source.buffer.push({ type: "userMessage", text: "The earlier request" }, { type: "messageChunk", text: "The earlier reply" });
    sidebar.sessionDisplayName = () => "Original";
    sidebar.desktopWorktreePreviews.set(source, { root: project, status: "" });
    await sidebar.onAdmittedMessage({ type: "desktopWorktree", action: "continue", sessionId: "source", moveChanges: false }, "local");
    const opts = sidebar.startSession.mock.calls[0][4];
    expect(sidebar.focused).toMatchObject({ cwd, provider: "deepseek" });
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
