import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";

export function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === "ENOENT";
}

export async function readJson<T>(file: string): Promise<T | undefined> {
  try { return JSON.parse(await fs.readFile(file, "utf8")) as T; }
  catch (error) { if (!missing(error)) throw error; }
}

export async function writeJson(file: string, value: unknown): Promise<void> {
  const pending = file + "." + randomUUID();
  try {
    await fs.writeFile(pending, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
    await fs.rename(pending, file);
  } finally { await fs.rm(pending, { force: true }); }
}

export async function stat(file: string) {
  return fs.lstat(file).catch(error => { if (!missing(error)) throw error; });
}

async function treeHash(dir: string, ignoreEntry?: string): Promise<string> {
  const entries = (await fs.readdir(dir, { withFileTypes: true })).sort((a, b) => a.name < b.name ? -1 : a.name === b.name ? 0 : 1);
  const hash = createHash("sha256");
  for (const entry of entries) {
    if (entry.name === ignoreEntry && entry.isFile()) continue;
    const file = path.join(dir, entry.name);
    if (!entry.isDirectory() && !entry.isFile()) throw new Error("Unexpected entry in skill folder");
    const digest = entry.isDirectory() ? await treeHash(file) : createHash("sha256").update(await fs.readFile(file)).digest("hex");
    hash.update((entry.isDirectory() ? "d" : "f") + entry.name + "\0" + digest);
  }
  return hash.digest("hex");
}

/** Copy through fs.readFile so the source can also be inside Electron's ASAR. */
export async function copyTree(from: string, to: string): Promise<void> {
  await fs.mkdir(to);
  try {
    for (const entry of await fs.readdir(from, { withFileTypes: true })) {
      const source = path.join(from, entry.name);
      const dest = path.join(to, entry.name);
      if (entry.isDirectory()) await copyTree(source, dest);
      else if (entry.isFile()) {
        await fs.writeFile(dest, await fs.readFile(source), { flag: "wx", mode: (await fs.stat(source)).mode & 0o777 });
      } else throw new Error("Unexpected entry in skill folder");
    }
  } catch (error) {
    await fs.rm(to, { recursive: true, force: true });
    throw error;
  }
}

/** Ours while its content is what we wrote. A disk's own numbers for a folder can
 *  change with a restart, which would make every folder of ours look like someone else's. */
export interface OwnedSkillFolder {
  hash: string;
}

export async function folderIdentity(dir: string, ignoreEntry?: string): Promise<OwnedSkillFolder> {
  const info = await fs.lstat(dir);
  if (!info.isDirectory()) throw new Error("Expected a skill directory");
  return { hash: await treeHash(dir, ignoreEntry) };
}

export async function stillOwns(dir: string, old: OwnedSkillFolder, ignoreEntry?: string): Promise<boolean> {
  const info = await stat(dir);
  if (!info?.isDirectory()) return false;
  return await treeHash(dir, ignoreEntry).catch(() => undefined) === old.hash;
}

/** Apply one destination transaction. Change the ownership record before discarding backups. */
export async function syncSkillFolders(root: string, wanted: Map<string, string>, owned: Record<string, OwnedSkillFolder>,
  save: (next: Record<string, OwnedSkillFolder>) => Promise<void>): Promise<boolean> {
  const next = { ...owned };
  const changes: { name: string; backup?: string; installed?: OwnedSkillFolder }[] = [];
  let hasConflict = false;
  let scratch: string | undefined;
  try {
    for (const name of new Set([...Object.keys(owned), ...wanted.keys()])) {
      if (!/^[\w-]+$/.test(name)) throw new Error("Invalid skill name");
      const target = path.join(root, name);
      const source = wanted.get(name);
      const existing = await stat(target);
      const old = Object.hasOwn(owned, name) ? owned[name] : undefined;
      const ours = !!old && await stillOwns(target, old);
      if (existing && !ours) {
        delete next[name];
        if (old || source && (!existing.isDirectory() || await treeHash(target).catch(() => undefined) !== await treeHash(source))) {
          hasConflict = true;
        }
        continue;
      }
      if (source && ours && old.hash === await treeHash(source)) continue;
      if (!existing && !source) { delete next[name]; continue; }
      if (!scratch) {
        await fs.mkdir(root, { recursive: true });
        scratch = await fs.mkdtemp(path.join(path.dirname(root), ".afk-skill-packs-"));
      }
      const change: typeof changes[number] = { name };
      if (existing) {
        const backup = path.join(scratch, name);
        await fs.rename(target, backup);
        change.backup = backup;
      }
      changes.push(change);
      delete next[name];
      if (source) {
        await copyTree(source, target);
        change.installed = next[name] = await folderIdentity(target);
      }
    }
    await save(next);
  } catch (error) {
    for (const change of changes.reverse()) {
      const target = path.join(root, change.name);
      if (change.installed && await stillOwns(target, change.installed)) {
        await fs.rm(target, { recursive: true });
      }
      if (change.backup && !await stat(target)) await fs.rename(change.backup, target);
    }
    // A user-created replacement during rollback may still have a backup beside it.
    if (scratch && (await fs.readdir(scratch)).length === 0) await fs.rmdir(scratch);
    throw error;
  }
  if (scratch) await fs.rm(scratch, { recursive: true, force: true }).catch(() => {});
  return hasConflict;
}
