import { randomUUID } from "node:crypto";
import * as fsSync from "node:fs";
import { constants } from "node:fs";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { runGit, type GitExecResult } from "./git-run";
import { parseGitStatusPorcelain2 } from "./git-status";
import { normalizeFsPath, pathIsInside, pathsEqual } from "./worktree";

export const DEFAULT_WORKTREE_PREFIX = "afk/";
export const isManagedWorktreeId = (id: unknown): id is string =>
  typeof id === "string" && /^[a-f0-9]{32}$/.test(id);

export function validWorktreePrefix(value: unknown): value is string {
  return typeof value === "string" && value.length <= 64
    && /^[A-Za-z0-9/_-]*$/.test(value) && !value.startsWith("/")
    && !value.startsWith("-") && !value.includes("//");
}

export function worktreeBranch(prefix: string, prompt: string, branches: readonly string[]): string {
  if (!validWorktreePrefix(prefix)) throw new Error("Invalid worktree branch prefix.");
  const slug = prompt.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 42).replace(/-+$/, "") || "session";
  const used = new Set(branches.map((branch) => branch.toLowerCase()));
  const base = prefix + slug;
  let branch = base;
  for (let suffix = 2; used.has(branch.toLowerCase()); suffix++) branch = `${base}-${suffix}`;
  return branch;
}

interface WorktreeRecord {
  sourceRepo: string;
  commonDir: string;
  branch: string;
  helperPid?: number;
}

export interface ManagedWorktree extends WorktreeRecord {
  id: string;
  cwd: string;
}

export interface ManagedWorktreeSummary {
  id: string;
  project: string;
  branch: string;
  sizeBytes: number | null;
  hasChanges?: boolean | null;
}

export class WorktreeRemovalError extends Error {
  constructor(readonly reason: "has-changes" | "in-use", message: string) { super(message); }
}

type Progress = "preparing" | "checkingOut" | "copyingFiles";
interface WorktreeOperation {
  signal?: AbortSignal;
  onProgress?: (phase: Progress) => void;
  helperBase?: string;
}

const EXCLUDE_DEPENDENCIES = ":(exclude,icase,glob)**/node_modules/**";
const isNodeModules = (name: string) => process.platform === "win32" ? /^node_modules$/i.test(name) : name === "node_modules";
const ENV_PATHS = [":(glob)**/.env", ":(glob)**/.env.*"];
const OWNER_FILE = "afk-pilot-owner";

function isMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === "ENOENT";
}

async function statIfPresent(file: string) {
  try { return await fs.lstat(file); }
  catch (error) {
    if (!isMissing(error)) throw error;
    return undefined;
  }
}

/** True once the folder is gone. A folder with anything in it stays. */
async function removeEmptyFolder(folder: string, waitMs = 0): Promise<boolean> {
  for (const deadline = Date.now() + waitMs; ; await new Promise(resolve => setTimeout(resolve, 100))) {
    try { await fs.rmdir(folder); return true; }
    catch (error) {
      if (isMissing(error)) return true;
      if ((error as NodeJS.ErrnoException).code === "ENOTEMPTY" || Date.now() >= deadline) return false;
    }
  }
}

async function prospectiveRealpath(file: string): Promise<string> {
  try { return await fs.realpath(file); }
  catch (error) {
    if (!isMissing(error)) throw error;
    const parent = path.dirname(file);
    if (parent === file) throw error;
    return path.join(await prospectiveRealpath(parent), path.basename(file));
  }
}

function gitOutput(result: GitExecResult): string {
  if (!result.ok) throw new Error(result.stderr.trim() || "Git command failed.");
  return result.stdout;
}

async function repository(cwd: string, git: typeof runGit, signal?: AbortSignal): Promise<Omit<WorktreeRecord, "branch">> {
  const result = await git(cwd, ["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"], { signal });
  signal?.throwIfAborted();
  const output = gitOutput(result);
  const [root, common] = output.replace(/\r?\n$/, "").split(/\r?\n/);
  const [sourceRepo, commonDir] = await Promise.all([fs.realpath(root), fs.realpath(common)]);
  return { sourceRepo, commonDir };
}

async function ignoredCopyPaths(source: string, git: typeof runGit, signal?: AbortSignal): Promise<string[]> {
  const include = path.join(source, ".worktreeinclude");
  const rules = await statIfPresent(include);
  if (rules && !rules.isFile()) throw new Error(".worktreeinclude must be a regular file.");
  const selection = await git(source, [
    "ls-files", "--others", "--ignored", "-z",
    rules ? `--exclude-from=${include}` : "--exclude-standard",
    "--", ...(rules ? [] : ENV_PATHS), EXCLUDE_DEPENDENCIES,
  ], { signal });
  signal?.throwIfAborted();
  const selected = gitOutput(selection).split("\0").filter(Boolean);
  return rules ? await ignoredIn(source, selected, git, signal) : selected;
}

/** The paths, of `files`, that Git ignores in the checkout at `cwd`. */
async function ignoredIn(cwd: string, files: string[], git: typeof runGit, signal?: AbortSignal): Promise<string[]> {
  if (!files.length) return [];
  const ignored = await git(cwd, ["check-ignore", "-z", "--stdin"], { signal, stdin: files.join("\0") + "\0" });
  signal?.throwIfAborted();
  // Exit 1 with no output is "none of them is ignored"; runGit fills stderr with its own message then.
  if (ignored.code === 1 && !ignored.stdout) return [];
  return gitOutput(ignored).split("\0").filter(Boolean);
}

async function copyIgnoredFiles(source: string, dest: string, git: typeof runGit, signal?: AbortSignal): Promise<void> {
  // The checkout starts at HEAD, so an ignore rule that exists only in the project's working tree (an
  // uncommitted .gitignore edit) does not apply there. Copy only what the checkout ignores too, or a
  // copied secret would show up in Changes and go into the next commit.
  const selected = await ignoredIn(dest, await ignoredCopyPaths(source, git, signal), git, signal);
  files: for (const file of selected) {
    signal?.throwIfAborted();
    const parts = file.split("/");
    if (parts.some((part) => !part || part === "." || part === ".." ||
      /^(?:node_modules|\.git)$/i.test(part) || (process.platform === "win32" && /[\\:]/.test(part)))) continue;
    const from = path.join(source, ...parts);
    if (!(await statIfPresent(from))?.isFile() || !pathsEqual(await fs.realpath(from), from)) continue;
    let parent = dest;
    for (const part of parts.slice(0, -1)) {
      parent = path.join(parent, part);
      try { await fs.mkdir(parent); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
      if (!(await fs.lstat(parent)).isDirectory()) continue files;
    }
    if (!pathsEqual(await fs.realpath(parent), parent)) continue;
    try { await fs.copyFile(from, path.join(parent, parts[parts.length - 1]), constants.COPYFILE_EXCL); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
}

async function worktreeSize(root: string): Promise<number> {
  let size = 0;
  const dirs = [root];
  while (dirs.length) {
    const dir = await fs.opendir(dirs.pop()!);
    for await (const entry of dir) {
      const file = path.join(dir.path, entry.name);
      if (entry.isDirectory()) dirs.push(file);
      else if (entry.isFile()) size += (await fs.lstat(file)).size;
    }
  }
  return size;
}

/** Git operations and the on-disk ownership records shared by the two desk hosts. */
export class ManagedWorktrees {
  private readonly busy = new Set<string>();
  private readonly removing = new Set<string>();

  constructor(private readonly root: string, private readonly git = runGit) {}

  private dir(id: string): string { return path.join(this.root, id); }
  private metadata(id: string): string { return path.join(this.dir(id), "worktree.json"); }
  private checkout(id: string, project: string): string {
    const name = path.basename(path.normalize(project));
    // Keep the checkout and the manager's private files in separate paths.
    return path.join(this.dir(id), !name || /^(?:worktree\.json|hooks)$/i.test(name)
      || /^\.window-handoff-/i.test(name) ? `${name || "project"}-checkout` : name);
  }
  private withoutHooks(id: string): string[] { return ["-c", `core.hooksPath=${path.join(this.dir(id), "hooks")}`]; }

  private parseRecord(id: string, raw: string): ManagedWorktree | undefined {
    try {
      const record = JSON.parse(raw) as Partial<WorktreeRecord> | null;
      if (!record || typeof record !== "object") return;
      const { sourceRepo, commonDir, branch, helperPid } = record;
      if (typeof sourceRepo === "string" && path.isAbsolute(sourceRepo)
        && typeof commonDir === "string" && path.isAbsolute(commonDir)
        && typeof branch === "string" && /^[A-Za-z0-9_/-]+$/.test(branch)) {
        return { id, cwd: this.checkout(id, sourceRepo), sourceRepo, commonDir, branch,
          ...(typeof helperPid === "number" && Number.isSafeInteger(helperPid) && helperPid > 0 ? { helperPid } : {}) };
      }
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }

  private async read(id: string): Promise<ManagedWorktree | undefined> {
    if (!isManagedWorktreeId(id) || !(await statIfPresent(this.dir(id)))?.isDirectory()) return;
    const file = this.metadata(id);
    if (!(await statIfPresent(file))?.isFile()) return;
    try {
      return this.parseRecord(id, await fs.readFile(file, "utf8"));
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
  }

  private readSync(id: string): ManagedWorktree | undefined {
    if (!isManagedWorktreeId(id)) return;
    try {
      if (!fsSync.lstatSync(this.dir(id)).isDirectory()) return;
      const file = this.metadata(id);
      if (!fsSync.lstatSync(file).isFile()) return;
      return this.parseRecord(id, fsSync.readFileSync(file, "utf8"));
    } catch {
      return undefined;
    }
  }

  private ownsCheckoutSync(wt: ManagedWorktree): boolean {
    try {
      if (!fsSync.lstatSync(wt.cwd).isDirectory()) return false;
      const gitfile = path.join(wt.cwd, ".git");
      if (!fsSync.lstatSync(gitfile).isFile()) return false;
      const pointer = fsSync.readFileSync(gitfile, "utf8").replace(/\r?\n$/, "");
      if (!pointer.startsWith("gitdir: ")) return false;
      const admin = path.resolve(wt.cwd, pointer.slice(8));
      const registrations = path.join(wt.commonDir, "worktrees");
      if (!pathsEqual(path.dirname(admin), registrations)
        || !fsSync.lstatSync(registrations).isDirectory()
        || !fsSync.lstatSync(admin).isDirectory()) return false;
      const backlink = path.join(admin, "gitdir");
      if (!fsSync.lstatSync(backlink).isFile()) return false;
      const linkedGitfile = fsSync.readFileSync(backlink, "utf8").replace(/\r?\n$/, "");
      if (!linkedGitfile || !pathsEqual(path.resolve(admin, linkedGitfile), gitfile)) return false;
      const marker = path.join(admin, OWNER_FILE);
      return fsSync.lstatSync(marker).isFile() && fsSync.readFileSync(marker, "utf8") === wt.id;
    } catch {
      return false;
    }
  }

  /** Cross-check Git's registration, regardless of the name it assigned. */
  private async matchesRegistration(wt: ManagedWorktree, admin: string): Promise<boolean> {
    const registrations = path.join(wt.commonDir, "worktrees");
    if (!pathsEqual(path.dirname(admin), registrations)
      || !(await statIfPresent(registrations))?.isDirectory()
      || !(await statIfPresent(admin))?.isDirectory()) return false;
    const backlink = path.join(admin, "gitdir");
    if (!(await statIfPresent(backlink))?.isFile()) return false;
    const linkedGitfile = (await fs.readFile(backlink, "utf8")).replace(/\r?\n$/, "");
    return !!linkedGitfile && pathsEqual(path.resolve(admin, linkedGitfile), path.join(wt.cwd, ".git"));
  }

  private async hasOwner(wt: ManagedWorktree, admin: string): Promise<boolean> {
    const marker = path.join(admin, OWNER_FILE);
    return (await statIfPresent(marker))?.isFile() === true && (await fs.readFile(marker, "utf8")) === wt.id;
  }

  private async checkoutRegistration(wt: ManagedWorktree): Promise<string | undefined> {
    if (!(await statIfPresent(wt.cwd))?.isDirectory()) return;
    const gitfile = path.join(wt.cwd, ".git");
    if (!(await statIfPresent(gitfile))?.isFile()) return;
    const pointer = (await fs.readFile(gitfile, "utf8")).replace(/\r?\n$/, "");
    if (!pointer.startsWith("gitdir: ")) return;
    const admin = path.resolve(wt.cwd, pointer.slice(8));
    if (await this.matchesRegistration(wt, admin)) return admin;
  }

  private async staleRegistrations(wt: ManagedWorktree): Promise<string[]> {
    const registrations = path.join(wt.commonDir, "worktrees");
    const dir = await statIfPresent(registrations);
    if (!dir) return [];
    if (!dir.isDirectory()) throw new Error("The Git worktree registrations have changed.");
    const matching: string[] = [];
    for (const name of await fs.readdir(registrations)) {
      const admin = path.join(registrations, name);
      if (await this.matchesRegistration(wt, admin)) matching.push(admin);
    }
    return matching;
  }

  private async ownsCheckout(wt: ManagedWorktree): Promise<boolean> {
    const admin = await this.checkoutRegistration(wt);
    return !!admin && await this.hasOwner(wt, admin);
  }

  private async checkedSource(wt: ManagedWorktree): Promise<string> {
    const repo = await repository(wt.sourceRepo, this.git);
    if (!pathsEqual(repo.commonDir, wt.commonDir)) throw new Error("The project repository has changed.");
    return repo.sourceRepo;
  }

  async list(sourceRepo?: string): Promise<ManagedWorktreeSummary[]> {
    let ids: string[];
    try { ids = await fs.readdir(this.root); }
    catch (error) {
      if (isMissing(error)) return [];
      throw error;
    }
    const entries: ManagedWorktreeSummary[] = [];
    for (const id of ids) {
      const wt = await this.read(id);
      if (!wt || (sourceRepo && !pathsEqual(sourceRepo, wt.sourceRepo)) || !await this.ownsCheckout(wt)) continue;
      const entry = { id, project: path.basename(wt.sourceRepo), branch: wt.branch };
      if (sourceRepo) {
        const status = await this.git(wt.cwd, ["-c", "core.fsmonitor=false", "status", "--porcelain=2",
          "--branch", "-z", "--untracked-files=normal", "--ignore-submodules=none"]);
        const snapshot = status.ok ? parseGitStatusPorcelain2(status.stdout) : undefined;
        entries.push({ ...entry, branch: snapshot?.headers.branch || wt.branch, sizeBytes: null,
          hasChanges: snapshot ? snapshot.files.length > 0 : null });
      } else {
        entries.push({ ...entry, sizeBytes: await worktreeSize(wt.cwd).catch(() => null) });
      }
    }
    return entries.sort((a, b) => a.project.localeCompare(b.project) || a.branch.localeCompare(b.branch));
  }

  async hasCheckout(id: string, cwd: string): Promise<boolean> {
    const wt = await this.read(id);
    return !!wt && pathsEqual(cwd, wt.cwd) && await this.ownsCheckout(wt);
  }

  async checkoutAt(cwd: string): Promise<ManagedWorktree | undefined> {
    const parent = path.dirname(cwd);
    if (!pathsEqual(path.dirname(parent), this.root)) return;
    const wt = await this.read(path.basename(parent));
    if (wt && pathsEqual(cwd, wt.cwd) && await this.ownsCheckout(wt)) return wt;
  }

  /** Read a managed worktree's metadata record synchronously by id (without requiring the checkout on disk). */
  recordSync(id: string): ManagedWorktree | undefined {
    return this.readSync(id);
  }

  /** Synchronous sibling of {@link checkoutAt} for catalog/display grouping. */
  checkoutAtSync(cwd: string): ManagedWorktree | undefined {
    const parent = path.dirname(cwd);
    if (!pathsEqual(path.dirname(parent), this.root)) return;
    const wt = this.readSync(path.basename(parent));
    if (wt && pathsEqual(cwd, wt.cwd) && this.ownsCheckoutSync(wt)) return wt;
  }

  async create(cwd: string, prompt: string, prefix = DEFAULT_WORKTREE_PREFIX, op: WorktreeOperation = {}): Promise<ManagedWorktree> {
    op.signal?.throwIfAborted();
    op.onProgress?.("preparing");
    const repo = await repository(cwd, this.git, op.signal);
    const [head, refs] = await Promise.all([
      this.git(cwd, ["rev-parse", "--verify", `${op.helperBase ?? "HEAD"}^{commit}`], { signal: op.signal }),
      this.git(repo.sourceRepo, ["for-each-ref", "--format=%(refname:strip=2)", "refs/heads"], { signal: op.signal }),
    ]);
    op.signal?.throwIfAborted();
    const commit = gitOutput(head).trim();
    const branch = worktreeBranch(prefix, prompt, gitOutput(refs).split(/\r?\n/));
    const root = await prospectiveRealpath(path.resolve(this.root));
    if (pathIsInside(root, repo.sourceRepo) || pathIsInside(root, repo.commonDir)) {
      throw new Error("Worktree storage must be outside the project repository.");
    }
    await fs.mkdir(this.root, { recursive: true, mode: 0o700 });
    const id = randomUUID().replace(/-/g, "");
    const record = { ...repo, branch, ...(op.helperBase ? { helperPid: process.pid } : {}) };
    const wt = { ...record, id, cwd: this.checkout(id, repo.sourceRepo) };
    await fs.mkdir(this.dir(id), { mode: 0o700 });
    let madeBranch = false;
    try {
      op.signal?.throwIfAborted();
      // Separate the two operations so a failed add can never delete a branch
      // that another window created with the same name.
      gitOutput(await this.git(repo.sourceRepo, [
        ...this.withoutHooks(id), "branch", "--", branch, commit,
      ], { readOnly: false }));
      madeBranch = true;
      if (op.helperBase) await fs.writeFile(this.metadata(id), JSON.stringify(record), { flag: "wx" });
      await this.checkoutBranch(wt, op);
      if (!op.helperBase) await fs.writeFile(this.metadata(id), JSON.stringify(record), { flag: "wx" });
      op.signal?.throwIfAborted();
      return wt;
    } catch (error) {
      await this.rollback(wt, madeBranch ? commit : undefined, error);
      await fs.rm(this.metadata(id), { force: true });
      await fs.rmdir(this.dir(id));
      throw error;
    }
  }

  private async checkoutBranch(wt: ManagedWorktree, op: WorktreeOperation): Promise<void> {
    op.signal?.throwIfAborted();
    op.onProgress?.("checkingOut");
    op.signal?.throwIfAborted();
    const config = [...this.withoutHooks(wt.id), "-c", "core.fsmonitor=false"];
    // Registration is quick. The potentially long checkout runs separately
    // so cancellation has a known registration to undo.
    gitOutput(await this.git(wt.sourceRepo, [
      ...config, "-c", "worktree.guessRemote=false", "-c", "worktree.useRelativePaths=false",
      "worktree", "add", "--no-checkout", "--", wt.cwd, wt.branch,
    ], { readOnly: false }));
    const admin = await this.checkoutRegistration(wt);
    if (!admin) throw new Error("Git did not register the worktree at the expected location.");
    try {
      await fs.writeFile(path.join(admin, OWNER_FILE), wt.id, { flag: "wx" });
    } catch (error) {
      // This call successfully registered the path and verified its backlink.
      gitOutput(await this.git(wt.sourceRepo, ["worktree", "remove", "--force", "--", wt.cwd], { readOnly: false }));
      throw error;
    }
    op.signal?.throwIfAborted();
    const result = await this.git(wt.cwd, [
      ...config, "reset", "--hard", "--no-recurse-submodules", "HEAD",
    ], { readOnly: false, signal: op.signal });
    op.signal?.throwIfAborted();
    gitOutput(result);
    op.onProgress?.("copyingFiles");
    op.signal?.throwIfAborted();
    if (!op.helperBase) await copyIgnoredFiles(wt.sourceRepo, wt.cwd, this.git, op.signal);
    op.signal?.throwIfAborted();
  }

  private async rollback(wt: ManagedWorktree, commit: string | undefined, error: unknown): Promise<void> {
    try {
      if (await this.ownsCheckout(wt)) {
        gitOutput(await this.git(wt.sourceRepo, ["worktree", "remove", "--force", "--", wt.cwd], { readOnly: false }));
      }
      if (await statIfPresent(wt.cwd)) throw new Error("The incomplete checkout is still on disk.");
      if (commit) {
        const head = await this.git(wt.sourceRepo, ["rev-parse", "--verify", `refs/heads/${wt.branch}`]);
        if (gitOutput(head).trim() !== commit) throw new Error("The new branch has changed.");
        gitOutput(await this.git(wt.sourceRepo, [...this.withoutHooks(wt.id), "branch", "-D", "--", wt.branch], { readOnly: false }));
      }
    } catch (cleanup) {
      throw new Error(`Worktree setup failed and cleanup was incomplete: ${String(cleanup)}`, { cause: error });
    }
  }

  isRemoving(cwd: string): boolean {
    return [...this.removing].some(root => pathIsInside(cwd, root));
  }

  async commitHelper(id: string, title: string): Promise<string> {
    return this.withWorktree(id, async (wt) => {
      if (!await this.ownsCheckout(wt)) throw new Error("The helper's checkout is unavailable.");
      const branch = gitOutput(await this.git(wt.cwd, ["symbolic-ref", "HEAD"])).trim();
      if (branch !== `refs/heads/${wt.branch}`) throw new Error("The helper left its assigned branch.");
      const config = [...this.withoutHooks(id), "-c", "core.fsmonitor=false"];
      const status = gitOutput(await this.git(wt.cwd, [...config, "status", "--porcelain=v1", "--untracked-files=all", "-z"]));
      if (status) {
        gitOutput(await this.git(wt.cwd, [...config, "add", "--all", "--", "."], { readOnly: false }));
        const staged = gitOutput(await this.git(wt.cwd, [...config, "diff", "--cached", "--name-only", "-z"]));
        if (staged) {
          const identity = await this.git(wt.cwd, ["var", "GIT_AUTHOR_IDENT"]);
          const author = identity.ok ? [] : ["-c", "user.name=AFK Pilot", "-c", "user.email=helpers@afkpilot.com"];
          gitOutput(await this.git(wt.cwd, [...config, ...author, "commit", "--no-gpg-sign", "-m", `Helper: ${title}`], { readOnly: false }));
        }
      }
      return gitOutput(await this.git(wt.cwd, ["rev-parse", "HEAD"])).trim();
    });
  }

  async removeHelper(id: string): Promise<void> {
    await this.withWorktree(id, async wt => {
      await this.removeCheckout(wt, undefined, undefined, true);
      // Left for recoverHelpers when a closing process still uses the folder.
      if (!await removeEmptyFolder(wt.cwd, 5_000)) return;
      await fs.unlink(this.metadata(id));
      await fs.rmdir(this.dir(id));
    });
  }

  private async clearHelperDependencies(cwd: string): Promise<void> {
    const root = await fs.realpath(cwd);
    const tracked = gitOutput(await this.git(cwd, ["ls-files", "-z", "--",
      ":(icase,glob)**/node_modules", ":(icase,glob)**/node_modules/**"]));
    const trackedDirs = new Set<string>();
    for (const file of tracked.split("\0")) {
      const parts = file.split("/");
      for (const [index, part] of parts.entries()) {
        if (isNodeModules(part)) trackedDirs.add(normalizeFsPath(path.join(root, ...parts.slice(0, index + 1))));
      }
    }
    const folders = [root];
    const dependencies: string[] = [];
    while (folders.length) {
      const folder = folders.pop()!;
      const entries = await fs.readdir(folder, { withFileTypes: true });
      if (folder !== root && entries.some(entry => pathsEqual(path.join(folder, entry.name), path.join(folder, ".git")))) continue;
      for (const entry of entries) {
        const file = path.join(folder, entry.name);
        if (entry.isSymbolicLink()) {
          const relative = path.relative(root, file);
          if (relative.split(path.sep).some(isNodeModules)) {
            throw new WorktreeRemovalError("has-changes", `The helper left a link in its dependencies: ${relative}.`);
          }
        }
        if (!entry.isDirectory() || entry.name === ".git") continue;
        if (isNodeModules(entry.name) && !trackedDirs.has(normalizeFsPath(file))) dependencies.push(file);
        else folders.push(file);
      }
    }
    for (const directory of dependencies) {
      if (!(await fs.lstat(directory)).isDirectory() || !pathsEqual(await fs.realpath(directory), directory)) {
        throw new WorktreeRemovalError("has-changes", `The dependency folder changed: ${path.relative(root, directory)}.`);
      }
      // Older Git for Windows follows junctions during worktree removal.
      // Node removes the junction itself, including links inside this directory.
      await fs.rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    }
  }

  async recoverHelpers(log: (message: string) => void): Promise<void> {
    let ids: string[];
    try { ids = await fs.readdir(this.root); }
    catch (error) {
      if (isMissing(error)) return;
      throw error;
    }
    for (const id of ids) {
      try {
        const wt = await this.read(id);
        if (!wt?.helperPid || processAlive(wt.helperPid)) continue;
        if (!await removeEmptyFolder(wt.cwd)) {
          await this.commitHelper(id, "Recover work after the app closed");
          await this.removeHelper(id);
        } else if (!(await this.staleRegistrations(wt)).length) {
          await fs.unlink(this.metadata(id));
          await fs.rmdir(this.dir(id));
        }
      } catch (error) {
        log(`[helpers] Kept checkout ${id}: ${(error as Error).message}`);
      }
    }
  }

  async remove(id: string, inUse?: (cwd: string) => boolean | Promise<boolean>, authorize?: (wt: ManagedWorktree) => boolean): Promise<void> {
    return this.withWorktree(id, wt => this.removeCheckout(wt, inUse, authorize));
  }

  private async removeCheckout(wt: ManagedWorktree, inUse?: (cwd: string) => boolean | Promise<boolean>,
    authorize?: (wt: ManagedWorktree) => boolean, helper = false): Promise<void> {
    const checkAccess = () => {
      if ((authorize && !authorize(wt)) || !this.ownsCheckoutSync(wt)) throw new Error("This worktree is no longer available.");
    };
    checkAccess();
    const source = await this.checkedSource(wt);
    this.removing.add(wt.cwd);
    try {
      checkAccess();
      if (await inUse?.(wt.cwd)) {
        throw new WorktreeRemovalError("in-use", "Close the conversation using this worktree before removing it.");
      }
      checkAccess();
      if (helper) {
        await this.clearHelperDependencies(wt.cwd);
        checkAccess();
        // Git's ordinary remove can discard ignored files. Keep the copy if
        // any remain, since a helper can leave useful work under an ignore rule.
        const ignored = gitOutput(await this.git(wt.cwd, ["ls-files", "--others", "--ignored", "--exclude-standard",
          "--directory", "--no-empty-directory", "-z"])).split("\0").filter(Boolean);
        if (ignored.length) {
          const listed = ignored.slice(0, 10).join(", ");
          const more = ignored.length > 10 ? ` (${ignored.length - 10} more)` : "";
          throw new WorktreeRemovalError("has-changes", `The helper left ignored files in its checkout: ${listed}${more}.`);
        }
        // A commit on no branch would go with the checkout.
        const held = await this.git(wt.cwd, ["for-each-ref", "--count=1", "--contains", "HEAD", "--format=%(refname)", "refs/heads/"]);
        if (!gitOutput(held).trim()) {
          const commit = gitOutput(await this.git(wt.cwd, ["rev-parse", "--short", "HEAD"])).trim();
          throw new WorktreeRemovalError("has-changes", `The helper left commit ${commit} on no branch. Create a branch for it in ${wt.cwd}, then release the checkout.`);
        }
      }
      checkAccess();
      // Git's non-forced remove inherits status.showUntrackedFiles. Pin it
      // so a repo setting cannot make worktree removal discard untracked files.
      const result = await this.git(source, ["-c", "status.showUntrackedFiles=all", "-c", "core.fsmonitor=false",
        "worktree", "remove", "--", wt.cwd], { readOnly: false });
      if (!result.ok && result.stderr.includes("contains modified or untracked files")) {
        const changed = helper ? await this.git(wt.cwd, ["-c", "core.fsmonitor=false", "status", "--short", "--no-renames", "--untracked-files=all"]) : undefined;
        throw new WorktreeRemovalError("has-changes", [result.stderr.trim(), changed?.ok ? changed.stdout.trim() : ""].filter(Boolean).join("\n"));
      }
      // Windows keeps a folder while any process uses it. Git has then deleted
      // the files and its registration, and only the empty folder is left.
      if (!result.ok && helper && !(await this.staleRegistrations(wt)).length && !(await fs.readdir(wt.cwd)).length) return;
      gitOutput(result);
    } finally {
      this.removing.delete(wt.cwd);
    }
  }

  async canRecreate(id: string): Promise<boolean> {
    const wt = await this.read(id);
    if (!wt || await statIfPresent(wt.cwd)) return false;
    const registrations = await this.staleRegistrations(wt);
    if (registrations.length > 1 || (registrations.length === 1 && !await this.hasOwner(wt, registrations[0]))) return false;
    const source = await this.checkedSource(wt);
    const result = await this.git(source, ["show-ref", "--verify", "--quiet", `refs/heads/${wt.branch}`]);
    return result.ok;
  }

  async recreate(id: string, op: WorktreeOperation = {}): Promise<ManagedWorktree> {
    return this.withWorktree(id, async (wt) => {
      if (!await this.canRecreate(id)) throw new Error("The worktree folder is unavailable or its branch is gone.");
      op.signal?.throwIfAborted();
      const registrations = await this.staleRegistrations(wt);
      if (await statIfPresent(wt.cwd) || registrations.length > 1
        || (registrations.length === 1 && !await this.hasOwner(wt, registrations[0]))) {
        throw new Error("The worktree registration has changed.");
      }
      if (registrations.length === 1) {
        // Git retains this registration when someone deletes the folder in Explorer.
        gitOutput(await this.git(wt.sourceRepo, ["worktree", "remove", "--force", "--", wt.cwd], { readOnly: false }));
      }
      try {
        await this.checkoutBranch(wt, op);
        return wt;
      } catch (error) {
        await this.rollback(wt, undefined, error);
        throw error;
      }
    });
  }

  private async withWorktree<T>(id: string, action: (wt: ManagedWorktree) => Promise<T>): Promise<T> {
    if (this.busy.has(id)) throw new Error("This worktree is already being changed.");
    this.busy.add(id);
    try {
      const wt = await this.read(id);
      if (!wt) throw new Error("This worktree was not created by AFK Pilot.");
      return await action(wt);
    } finally {
      this.busy.delete(id);
    }
  }
}

function processAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (error) { return (error as NodeJS.ErrnoException).code !== "ESRCH"; }
}
