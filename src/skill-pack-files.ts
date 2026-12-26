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

async function treeHash(dir: string): Promise<string | undefined> {
  const entries = (await fs.readdir(dir, { withFileTypes: true })).sort((a, b) => a.name < b.name ? -1 : a.name === b.name ? 0 : 1);
  const hash = createHash("sha256");
  for (const entry of entries) {
    const file = path.join(dir, entry.name);
    if (!entry.isDirectory() && !entry.isFile()) return;
    const digest = entry.isDirectory() ? await treeHash(file) : createHash("sha256").update(await fs.readFile(file)).digest("hex");
    if (digest === undefined) return;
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
      // Our own folder that cannot be read is tried again. Someone else's is theirs, readable or not.
      const currentHash = existing?.isDirectory() && (old || source)
        ? await treeHash(target).catch(error => { if (old) throw error; return undefined; }) : undefined;
      const ours = !!old && currentHash === old.hash;
      if (existing && !ours) {
        delete next[name];
        if (old || source && (!currentHash || currentHash !== await treeHash(source))) {
          hasConflict = true;
        }
        continue;
      }
      const hash = source ? await treeHash(source) : undefined;
      if (source && hash === undefined) throw new Error("Unexpected entry in shipped skill folder");
      if (ours && hash === currentHash) continue;
      if (!existing && !source) { delete next[name]; continue; }
      if (!scratch) {
        await fs.mkdir(root, { recursive: true });
        // Inside the folder itself: always the same disk and as writable, wherever a link leads.
        scratch = await fs.mkdtemp(path.join(root, ".afk-skill-packs-"));
      }
      const change: typeof changes[number] = { name };
      if (existing) {
        const backup = path.join(scratch, name);
        await fs.rename(target, backup);
        change.backup = backup;
      }
      changes.push(change);
      delete next[name];
      if (source && hash) {
        await copyTree(source, target);
        change.installed = next[name] = { hash };
      }
    }
    await save(next);
  } catch (error) {
    for (const change of changes.reverse()) {
      const target = path.join(root, change.name);
      if (change.installed && (await stat(target))?.isDirectory() && await treeHash(target) === change.installed.hash) {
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
