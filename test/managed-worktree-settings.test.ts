import { describe, expect, it, vi } from "vitest";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { GrokSidebar } from "../src/sidebar";
import { createVsCodeHost } from "../src/vscode-host";
import type { HostMsg } from "../src/protocol";

const vscode = vi.hoisted(() => ({ writeText: vi.fn(), executeCommand: vi.fn() }));
vi.mock("vscode", () => ({
  env: { clipboard: { writeText: vscode.writeText } },
  commands: { getCommands: async () => [], executeCommand: vscode.executeCommand },
}));

function settingsHost() {
  const sidebar = Object.create(GrokSidebar.prototype) as any;
  const state = new Map<string, unknown>();
  const desk: HostMsg[] = [];
  const editor: HostMsg[] = [];
  const entry = { id: "c".repeat(32), project: "project", branch: "afk/task", sizeBytes: 1200 };
  sidebar.state = { get: (key: string) => state.get(key), update: async (key: string, value: unknown) => state.set(key, value) };
  sidebar.managedWorktreeSettingsRevision = 0;
  sidebar.postLocal = (msg: HostMsg) => desk.push(msg);
  sidebar.settingsEditor = { webview: { postMessage: (msg: HostMsg) => editor.push(msg) } };
  sidebar.managedWorktrees = { list: vi.fn(async () => [entry]), remove: vi.fn() };
  sidebar.workspaceRoot = () => "/project";
  sidebar.openWorkspaceFolders = () => ["/worktree/open-subfolder"];
  sidebar.focused = {};
  sidebar.pool = new Set();
  sidebar.host = { showWarningMessage: vi.fn(), showErrorMessage: vi.fn() };
  sidebar.l10n = (key: string) => key;
  return { sidebar, state, desk, editor, entry };
}

describe("worktree settings host routing", () => {
  it("defaults off, ignores Knowledge work and unsupported remote requests, and updates both local Settings surfaces", async () => {
    const { sidebar, state, desk, editor, entry } = settingsHost();
    const list = { type: "listManagedWorktrees" };
    const enable = { type: "setManagedWorktrees", key: "enabled", value: true };
    await sidebar.onAdmittedMessage(list, "local");
    await sidebar.onAdmittedMessage(enable, "local");
    state.set("grok.appPurpose", "coding");
    await sidebar.onAdmittedMessage(enable, "remote");
    expect(desk).toEqual([]);
    expect(editor).toEqual([]);
    await sidebar.onAdmittedMessage(list, "local");
    expect(desk.at(-1)).toEqual({ type: "managedWorktreeSettings", enabled: false, branchPrefix: "afk/" });
    expect(sidebar.managedWorktrees.list).not.toHaveBeenCalled();
    await sidebar.onAdmittedMessage(enable, "local");
    expect(desk.at(-1)).toEqual({ type: "managedWorktreeSettings", enabled: true, branchPrefix: "afk/", entries: [entry] });
    await sidebar.onAdmittedMessage({ type: "setManagedWorktrees", key: "branchPrefix", value: "trial/" }, "local");
    await sidebar.onAdmittedMessage({ type: "setManagedWorktrees", key: "branchPrefix", value: "../escape" }, "local");
    expect(state.get("grok.managedWorktrees")).toEqual({ enabled: true, branchPrefix: "trial/" });
    expect(editor).toEqual(desk);
    expect(sidebar.host.showWarningMessage).toHaveBeenCalledOnce();
  });

  it("requires a managed id and confirmation before requesting removal", async () => {
    const { sidebar, state, desk, entry } = settingsHost();
    state.set("grok.appPurpose", "coding");
    state.set("grok.managedWorktrees", { enabled: true, branchPrefix: "afk/" });
    await sidebar.onAdmittedMessage({ type: "removeManagedWorktree", id: "../outside" }, "local");
    expect(sidebar.host.showWarningMessage).not.toHaveBeenCalled();
    const remove = { type: "removeManagedWorktree", id: entry.id };
    await sidebar.onAdmittedMessage(remove, "local");
    expect(sidebar.managedWorktrees.remove).not.toHaveBeenCalled();
    sidebar.host.showWarningMessage.mockResolvedValue("Remove");
    sidebar.managedWorktrees.list.mockResolvedValue([]);
    await sidebar.onAdmittedMessage(remove, "local");
    expect(sidebar.managedWorktrees.remove).toHaveBeenCalledWith(entry.id, expect.any(Function));
    const inUse = sidebar.managedWorktrees.remove.mock.calls[0][1];
    expect(inUse("/worktree")).toBe(true);
    expect(inUse("/other")).toBe(false);
    expect(desk.at(-1)).toMatchObject({ type: "managedWorktreeSettings", entries: [] });
  });

  it("creates and copies the managed root before opening Workspace Trust from VS Code Settings", async () => {
    const { sidebar, state, desk, editor } = settingsHost();
    const dir = await fs.mkdtemp(path.join(process.cwd(), ".worktree-trust-test-"));
    const root = path.join(dir, ".afk-pilot", "worktrees");
    sidebar.managedWorktreeRoot = root;
    sidebar.host = createVsCodeHost({ appendLine: vi.fn() } as Parameters<typeof createVsCodeHost>[0]);
    const request = { type: "openWorktreeTrust", path: path.join(dir, "another-folder") };
    vscode.writeText.mockImplementation(async (copied: string) => {
      expect(copied).toBe(root);
      expect((await fs.stat(copied)).isDirectory()).toBe(true);
    });
    try {
      await sidebar.onSettingsPanelMessage(request);
      state.set("grok.appPurpose", "coding");
      await sidebar.onSettingsPanelMessage(request);
      state.set("grok.managedWorktrees", { enabled: true, branchPrefix: "afk/" });
      await sidebar.onAdmittedMessage(request, "remote");
      expect(vscode.writeText).not.toHaveBeenCalled();
      expect(vscode.executeCommand).not.toHaveBeenCalled();
      await expect(fs.stat(root)).rejects.toMatchObject({ code: "ENOENT" });

      await sidebar.onSettingsPanelMessage({ type: "listManagedWorktrees" });
      expect(editor.at(-1)).toMatchObject({ workspaceTrust: "available" });
      await sidebar.onSettingsPanelMessage(request);
      expect(vscode.writeText).toHaveBeenCalledOnce();
      expect(vscode.writeText).toHaveBeenCalledWith(root);
      expect(vscode.executeCommand).toHaveBeenCalledOnce();
      expect(vscode.executeCommand).toHaveBeenCalledWith("workbench.trust.manage");
      expect(vscode.writeText.mock.invocationCallOrder[0]).toBeLessThan(vscode.executeCommand.mock.invocationCallOrder[0]);
      expect(editor.at(-1)).toMatchObject({ workspaceTrust: "copied" });
      expect(desk.at(-1)).toEqual(editor.at(-1));
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it("ignores the trust request on desktop", async () => {
    const { sidebar, state, desk, editor } = settingsHost();
    state.set("grok.appPurpose", "coding");
    state.set("grok.managedWorktrees", { enabled: true, branchPrefix: "afk/" });
    sidebar.host.canSwitchWorkspaceFolder = true;
    await sidebar.onAdmittedMessage({ type: "openWorktreeTrust" }, "local");
    expect(desk).toEqual([]);
    expect(editor).toEqual([]);
  });
});
