import { execFileSync } from "node:child_process";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runGit } from "../src/git-run";
import { inspectWorktreeChanges, moveWorktreeChanges } from "../src/managed-worktree-changes";
import { ManagedWorktrees, validWorktreePrefix, worktreeBranch } from "../src/managed-worktrees";

describe("worktree branch names", () => {
  it("uses a short slug, falls back for messages with no Latin letters, and avoids existing names", () => {
    expect(worktreeBranch("afk/", "  Rétry WEBHOOK!! ", ["AFK/retry-webhook", "afk/retry-webhook-2"]))
      .toBe("afk/retry-webhook-3");
    expect(worktreeBranch("", "你好 👋", [])).toBe("session");
    expect(worktreeBranch("try-", "a".repeat(41) + " bbb", [])).toBe("try-" + "a".repeat(41));
  });

  it("accepts literal prefixes and rejects unsafe refs", () => {
    for (const prefix of ["afk/", "team/alice/", "test-", ""]) expect(validWorktreePrefix(prefix)).toBe(true);
    for (const prefix of ["afk//", "/afk", "-b", "a..b", "with spaces", "refs\\", "a".repeat(65)]) {
      expect(validWorktreePrefix(prefix)).toBe(false);
    }
  });
});

describe("managed Git worktrees", () => {
  let scratch: string;
  let source: string;
  let storage: string;
  let manager: ManagedWorktrees;

  function git(cwd: string, ...args: string[]): string {
    return execFileSync("git", ["-C", cwd, "-c", "user.name=Worktree Test", "-c", "user.email=worktree-test@example.test",
      "-c", "commit.gpgsign=false", ...args], { encoding: "utf8", windowsHide: true }).trim();
  }

  beforeEach(async () => {
    scratch = await fs.mkdtemp(path.join(process.cwd(), ".worktree-test-"));
    source = path.join(scratch, "project");
    storage = path.join(scratch, "managed");
    manager = new ManagedWorktrees(storage);
    await fs.mkdir(source);
    git(source, "init", "-q", "-b", "main");
    await fs.mkdir(path.join(source, "app"));
    await fs.writeFile(path.join(source, "app", "tracked.txt"), "committed");
    await fs.writeFile(path.join(source, ".gitignore"), ".env*\nsecret/\nnode_modules/\n");
    git(source, "add", ".");
    git(source, "commit", "-qm", "Fixture");
  });

  afterEach(async () => {
    if (scratch) await fs.rm(scratch, { recursive: true, force: true });
  });

  it("moves staged, unstaged and untracked changes and preserves the destination index", async () => {
    const file = path.join("app", "tracked.txt");
    await fs.writeFile(path.join(source, file), "staged");
    git(source, "add", "app/tracked.txt");
    await fs.writeFile(path.join(source, file), "unstaged");
    await fs.writeFile(path.join(source, "notes.txt"), "new file");
    const worktree = await manager.create(source, "Move work");
    const snapshot = await inspectWorktreeChanges(source);
    expect(snapshot.files).toEqual(["app/tracked.txt", "notes.txt"]);
    const move = await moveWorktreeChanges(source, worktree.cwd, snapshot.status);
    expect(git(source, "status", "--porcelain")).toBe("");
    expect(git(worktree.cwd, "show", ":app/tracked.txt")).toBe("staged");
    expect(await fs.readFile(path.join(worktree.cwd, file), "utf8")).toBe("unstaged");
    expect(await fs.readFile(path.join(worktree.cwd, "notes.txt"), "utf8")).toBe("new file");
    await move.finish(true);
    expect(git(source, "stash", "list")).toBe("");
  });

  it("restores the project's index and changes if the destination cannot be used", async () => {
    await fs.writeFile(path.join(source, "app", "tracked.txt"), "save me");
    await fs.writeFile(path.join(source, "notes.txt"), "also save me");
    git(source, "add", "notes.txt");
    const worktree = await manager.create(source, "Failed start");
    const snapshot = await inspectWorktreeChanges(source);
    const move = await moveWorktreeChanges(source, worktree.cwd, snapshot.status);
    await move.finish(false);
    expect(git(source, "show", ":notes.txt")).toBe("also save me");
    expect(await fs.readFile(path.join(source, "app", "tracked.txt"), "utf8")).toBe("save me");
    expect(git(source, "stash", "list")).toBe("");
  });

  it("uses the current HEAD from a subfolder, copies ignored env files, and reports checkout bytes", async () => {
    await fs.writeFile(path.join(source, ".env"), "root");
    await fs.writeFile(path.join(source, "app", ".env.local"), "nested");
    await fs.writeFile(path.join(source, "app", "tracked.txt"), "uncommitted");
    await fs.mkdir(path.join(source, "app", "node_modules"));
    await fs.writeFile(path.join(source, "app", "node_modules", ".env"), "dependency");
    const phases: string[] = [];
    const wt = await manager.create(path.join(source, "app"), "Fix tests", undefined, { onProgress: (phase) => phases.push(phase) });
    expect(wt.cwd).toBe(path.join(storage, wt.id, "project"));
    expect(await manager.checkoutAt(wt.cwd)).toEqual(wt);
    expect(await manager.hasCheckout(wt.id, wt.cwd)).toBe(true);
    expect(await manager.hasCheckout(wt.id, source)).toBe(false);
    expect(phases).toEqual(["preparing", "checkingOut", "copyingFiles"]);
    expect(git(wt.cwd, "rev-parse", "HEAD")).toBe(git(source, "rev-parse", "HEAD"));
    expect(git(wt.cwd, "branch", "--show-current")).toBe("afk/fix-tests");
    expect(git(source, "branch", "--show-current")).toBe("main");
    expect(await fs.readFile(path.join(wt.cwd, "app", "tracked.txt"), "utf8")).toBe("committed");
    expect(await fs.readFile(path.join(wt.cwd, ".env"), "utf8")).toBe("root");
    expect(await fs.readFile(path.join(wt.cwd, "app", ".env.local"), "utf8")).toBe("nested");
    await expect(fs.stat(path.join(wt.cwd, "app", "node_modules"))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await new ManagedWorktrees(storage).list()).toEqual([
      { id: wt.id, project: "project", branch: "afk/fix-tests", sizeBytes: expect.any(Number) },
    ]);
    const before = (await manager.list())[0].sizeBytes!;
    await fs.writeFile(path.join(wt.cwd, "test-size"), "four");
    expect((await manager.list())[0].sizeBytes).toBe(before + 4);
  });

  it("copies a file only when the new checkout ignores it too, so it never shows up to be committed", async () => {
    // The checkout starts at HEAD; a rule that exists only in an uncommitted .gitignore edit does not apply there.
    await fs.writeFile(path.join(source, ".gitignore"), "secret/\nnode_modules/\n");
    git(source, "commit", "-qam", "Stop ignoring env files");
    await fs.writeFile(path.join(source, ".gitignore"), ".env*\nsecret/\nnode_modules/\n");
    await fs.writeFile(path.join(source, ".env"), "token");
    const wt = await manager.create(source, "Use the token");
    await expect(fs.stat(path.join(wt.cwd, ".env"))).rejects.toMatchObject({ code: "ENOENT" });
    expect(git(wt.cwd, "status", "--porcelain")).toBe("");
  });

  it("rechecks removal authorization after waiting for the conversation to exit", async () => {
    const checkout = await manager.create(source, "Keep this checkout");
    let authorized = true;
    await expect(manager.remove(checkout.id, async cwd => {
      expect(manager.isRemoving(cwd)).toBe(true);
      authorized = false;
      return false;
    }, () => authorized)).rejects.toThrow("This worktree is no longer available.");
    expect(manager.isRemoving(checkout.cwd)).toBe(false);
    expect(await manager.hasCheckout(checkout.id, checkout.cwd)).toBe(true);
  });

  it("uses the include file as Git ignore patterns, including negation, and only copies Git-ignored files", async () => {
    await fs.writeFile(path.join(source, ".env"), "fallback");
    await fs.mkdir(path.join(source, "secret"));
    await fs.mkdir(path.join(source, "node_modules"));
    await fs.writeFile(path.join(source, "secret", "copy me"), "included");
    await fs.writeFile(path.join(source, "secret", "skip"), "excluded");
    await fs.writeFile(path.join(source, "node_modules", "dependency"), "dependency");
    await fs.writeFile(path.join(source, "unignored"), "unignored");
    await fs.writeFile(path.join(source, ".worktreeinclude"), "secret/*\n!secret/skip\nnode_modules/\nunignored\n");
    const wt = await manager.create(source, "Copy custom", "trial/");
    expect(wt.branch).toBe("trial/copy-custom");
    expect(await fs.readdir(path.join(wt.cwd, "secret"))).toEqual(["copy me"]);
    for (const file of [".env", "node_modules", "unignored"]) {
      await expect(fs.stat(path.join(wt.cwd, file))).rejects.toMatchObject({ code: "ENOENT" });
    }
    await fs.writeFile(path.join(source, ".worktreeinclude"), "");
    const empty = await manager.create(source, "Copy custom", "trial/");
    expect(empty.branch).toBe("trial/copy-custom-2");
    await expect(fs.stat(path.join(empty.cwd, ".env"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("cancels the checkout Git command and rolls back both the registration and branch", async () => {
    const cancel = new AbortController();
    let checkoutWasRunning = false;
    const cancellable = new ManagedWorktrees(storage, (cwd, args, opts) => {
      if (args.includes("reset")) {
        expect(opts?.signal).toBe(cancel.signal);
        const command = runGit(cwd, args, opts);
        checkoutWasRunning = true;
        cancel.abort();
        return command;
      }
      return runGit(cwd, args, opts);
    });
    await expect(cancellable.create(source, "Cancel this", undefined, { signal: cancel.signal }))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(checkoutWasRunning).toBe(true);
    expect(git(source, "worktree", "list", "--porcelain")).not.toContain("afk/cancel-this");
    expect(git(source, "branch", "--list", "afk/*")).toBe("");
    expect(await fs.readdir(storage)).toEqual([]);
  });

  it("rolls back if copying cannot start", async () => {
    await fs.mkdir(path.join(source, ".worktreeinclude"));
    await expect(manager.create(source, "Cannot copy")).rejects.toThrow("must be a regular file");
    expect(git(source, "branch", "--list", "afk/*")).toBe("");
    expect(await fs.readdir(storage)).toEqual([]);
  });

  it("refuses a dirty or in-use worktree, then removes only the folder and recreates from the branch", async () => {
    await fs.writeFile(path.join(source, ".env"), "first");
    const wt = await manager.create(source, "Recover this");
    await expect(manager.remove(wt.id, () => true)).rejects.toThrow("Close the conversation");
    const dirty = path.join(wt.cwd, "app", "tracked.txt");
    await fs.writeFile(dirty, "dirty");
    await expect(manager.remove(wt.id)).rejects.toThrow();
    expect(await fs.readFile(dirty, "utf8")).toBe("dirty");
    await fs.writeFile(dirty, "committed");
    await manager.remove(wt.id);
    expect(await manager.list()).toEqual([]);
    expect(await manager.canRecreate(wt.id)).toBe(true);
    expect(git(source, "branch", "--list", wt.branch)).toBe(wt.branch);
    await fs.writeFile(path.join(source, ".env"), "second");
    expect(await manager.recreate(wt.id)).toEqual(wt);
    expect(await fs.readFile(dirty, "utf8")).toBe("committed");
    expect(await fs.readFile(path.join(wt.cwd, ".env"), "utf8")).toBe("second");
    await fs.rm(wt.cwd, { recursive: true });
    expect(await manager.canRecreate(wt.id)).toBe(true);
    expect(await manager.recreate(wt.id)).toEqual(wt);
    await manager.remove(wt.id);
    git(source, "branch", "-D", wt.branch);
    expect(await manager.canRecreate(wt.id)).toBe(false);
    await expect(manager.recreate(wt.id)).rejects.toThrow("branch is gone");
  });

  it("refuses a foreign worktree even when it occupies a formerly managed location", async () => {
    const wt = await manager.create(source, "Original");
    await manager.remove(wt.id);
    git(source, "worktree", "add", "-qb", "foreign", "--", wt.cwd);
    expect(await manager.hasCheckout(wt.id, wt.cwd)).toBe(false);
    expect(await manager.list()).toEqual([]);
    await expect(manager.remove(wt.id)).rejects.toThrow("no longer available");
    await expect(manager.remove("../project")).rejects.toThrow("was not created by AFK Pilot");
    expect(await manager.canRecreate(wt.id)).toBe(false);
    expect(git(wt.cwd, "branch", "--show-current")).toBe("foreign");
    await fs.rm(wt.cwd, { recursive: true });
    expect(await manager.canRecreate(wt.id)).toBe(false);
    await expect(manager.recreate(wt.id)).rejects.toThrow("unavailable");
    expect(git(source, "worktree", "list", "--porcelain")).toContain("branch refs/heads/foreign");
  });

  it("finds the Git registration when two checkouts share the project's folder name", async () => {
    const foreign = path.join(scratch, "external", "project");
    await fs.mkdir(path.dirname(foreign));
    git(source, "worktree", "add", "-qb", "foreign", "--", foreign);
    const first = await manager.create(source, "First task");
    const second = await manager.create(source, "Second task");
    const registration = async (cwd: string) => (await fs.readFile(path.join(cwd, ".git"), "utf8")).trim();
    expect(path.basename(first.cwd)).toBe("project");
    expect(path.basename(second.cwd)).toBe("project");
    expect(await registration(first.cwd)).not.toBe(await registration(second.cwd));
    expect(await manager.checkoutAt(foreign)).toBeUndefined();
    expect((await manager.list()).map(entry => entry.id)).toEqual([first.id, second.id]);

    await fs.rm(first.cwd, { recursive: true });
    expect(await manager.canRecreate(first.id)).toBe(true);
    expect(await manager.recreate(first.id)).toEqual(first);
    await manager.remove(second.id);
    expect(await manager.hasCheckout(first.id, first.cwd)).toBe(true);
    expect(git(foreign, "branch", "--show-current")).toBe("foreign");
  });

  it("refuses storage under the project before creating the storage directory", async () => {
    const inside = path.join(source, "managed");
    await expect(new ManagedWorktrees(inside).create(source, "Refuse")).rejects.toThrow("outside the project");
    await expect(fs.stat(inside)).rejects.toMatchObject({ code: "ENOENT" });
    expect(git(source, "branch", "--list", "afk/*")).toBe("");
  });
});
