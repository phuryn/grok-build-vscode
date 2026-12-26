import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import type { AcpProvider } from "./acp-backend";
import { copyTree, missing, readJson, stat, syncSkillFolders, writeJson, type OwnedSkillFolder } from "./skill-pack-files";
import { hasUserClaudePlugin, syncClaudePacks } from "./skill-pack-claude";
import type { SkillPackFailure, SkillPackStatus } from "./skill-pack-wire";

interface Manifest {
  tag: string;
  packs: Record<string, string[]>;
}

interface RecordFile {
  tag: string;
  selected: string[];
  checked?: string;
  folders: Record<string, Record<string, OwnedSkillFolder>>;
  failures: SkillPackFailure[];
}

interface Options {
  home: string;
  bundle: string;
  connected: () => readonly AcpProvider[];
  claudeCli: () => string | undefined;
  codexHome: string;
  claudeConfig: string;
  deepSeekAgentsHome?: string;
  changed: () => void;
  log: (message: string) => void;
}

function isNewer(tag: string, than: string): boolean {
  const previous = than.slice(1).split(".").map(Number);
  const next = tag.slice(1).split(".").map(Number);
  const firstDifference = next.findIndex((value, index) => value !== previous[index]);
  return firstDifference !== -1 && next[firstDifference] > previous[firstDifference];
}

function readSync<T>(file: string): T | undefined {
  try { return JSON.parse(readFileSync(file, "utf8")) as T; }
  catch (error) { if (!missing(error)) throw error; }
}

function retryable(reason: SkillPackFailure["reason"]): boolean {
  return reason === "write" || reason === "unavailable";
}

function checked(record: RecordFile, signature: string): boolean {
  return record.checked === signature && !record.failures.some(failure => retryable(failure.reason));
}

function processAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (error) { return (error as NodeJS.ErrnoException).code !== "ESRCH"; }
}

async function codexPluginPacks(home: string, packs: string[]): Promise<Set<string>> {
  const installed = new Set<string>();
  for (const pack of packs) {
    const root = path.join(home, "plugins", "cache", "product-engineering", pack);
    const versions = await fs.readdir(root).catch(error => { if (!missing(error)) throw error; return []; });
    for (const version of versions) {
      if (await stat(path.join(root, version, ".claude-plugin", "plugin.json"))
        || await stat(path.join(root, version, ".codex-plugin", "plugin.json"))) {
        installed.add(pack);
        break;
      }
    }
  }
  return installed;
}

export class SkillPacks {
  private readonly root: string;
  private readonly ledger: string;
  private readonly manifest: Manifest | undefined;
  private queue = Promise.resolve();
  private busy?: SkillPackStatus["busy"];
  private operationFailed = false;

  constructor(private readonly options: Options) {
    this.root = path.join(options.home, ".grok", "client-state", "skill-packs");
    this.ledger = path.join(this.root, "installed.json");
    try { this.manifest = readSync(path.join(options.bundle, "manifest.json")); }
    catch { options.log("[skills] Could not read the bundled skills manifest."); }
  }

  status(): SkillPackStatus | undefined {
    if (!this.manifest) return;
    let record: RecordFile | undefined;
    let manifest = this.manifest;
    let failed = this.operationFailed;
    try {
      record = readSync(this.ledger);
      if (record && isNewer(record.tag, manifest.tag)) {
        manifest = readSync<Manifest>(path.join(this.bundleCache(record.tag), "manifest.json")) ?? manifest;
      }
    } catch { failed = true; }
    const connected = this.options.connected();
    const selected = record?.selected ?? [];
    const failures = (record?.failures ?? []).filter(({ provider }) => !provider || !selected.length || connected.includes(provider));
    return {
      packs: Object.entries(manifest.packs).map(([id, skills]) => ({ id, count: skills.length })),
      selected,
      failures: failed ? [...failures, { reason: "write" }] : failures,
      available: selected.length > 0 && connected.some(provider => !failures.some(failure => failure.provider === provider)),
      ...(this.busy ? { busy: this.busy } : {}),
    };
  }

  set(ids: string[]): Promise<void> {
    return this.enqueue(ids);
  }

  refresh(): Promise<void> {
    return this.enqueue();
  }

  private enqueue(ids?: string[]): Promise<void> {
    if (!this.manifest) return this.queue;
    this.queue = this.queue.then(async () => {
      try { await this.reconcile(ids); }
      catch (error) {
        this.options.log("[skills] Could not apply skill packs (" + ((error as NodeJS.ErrnoException).code ?? "operation failed") + ").");
        this.operationFailed = true;
        this.options.changed();
      } finally {
        if (this.busy) {
          this.busy = undefined;
          this.options.changed();
        }
      }
    });
    return this.queue;
  }

  private bundleCache(tag: string): string {
    if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error("Invalid skill-pack tag");
    return path.join(this.root, tag);
  }

  private async unpack(bundle: string): Promise<void> {
    if (await stat(bundle)) return;
    const staged = path.join(this.root, "bundle-" + randomUUID());
    await copyTree(this.options.bundle, staged);
    try { await fs.rename(staged, bundle); }
    finally { await fs.rm(staged, { recursive: true, force: true }); }
  }

  /** The collection as ordinary files. An installer keeps its own copy inside an
   *  archive, where no agent can run a skill's scripts. */
  async files(): Promise<string> {
    if (!this.manifest) throw new Error("The bundled skills are unavailable.");
    const bundle = this.bundleCache(this.manifest.tag);
    if (!await stat(bundle)) await this.locked(() => this.unpack(bundle));
    return bundle;
  }

  /** The person installed the delegation skill for this agent, so ours would be a second copy. */
  async hasDelegationSkill(provider: AcpProvider): Promise<boolean> {
    const { home, claudeConfig, codexHome } = this.options;
    try {
      if (provider === "claude" && await hasUserClaudePlugin(claudeConfig, "agent-teams@product-engineering")) return true;
      if (provider === "codex" && (await codexPluginPacks(codexHome, ["agent-teams"])).size) return true;
      const roots = provider === "claude" ? [path.join(claudeConfig, "skills")]
        : [path.join(home, ".agents", "skills"), ...(provider === "grok" ? [path.join(home, ".claude", "skills")] : [])];
      for (const root of roots) if (await stat(path.join(root, "delegation", "SKILL.md"))) return true;
    } catch { /* offering a second copy costs less than offering none */ }
    return false;
  }

  /** Link a fully written lock so both apps can safely inspect its owning PID. */
  private async locked<T>(operation: () => Promise<T>): Promise<T> {
    await fs.mkdir(this.root, { recursive: true, mode: 0o700 });
    const lock = path.join(this.root, "install.lock");
    const candidate = path.join(this.root, "lock-" + randomUUID());
    await fs.writeFile(candidate, JSON.stringify({ pid: process.pid }), { flag: "wx" });
    try {
      for (let attempt = 0; ; attempt++) {
        try { await fs.link(candidate, lock); break; }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST" || attempt >= 120) throw error;
          const owner = await readJson<{ pid: number }>(lock);
          if (owner && Number.isSafeInteger(owner.pid) && owner.pid > 0 && !processAlive(owner.pid)) {
            await fs.rm(lock, { force: true });
          } else await pause(250);
        }
      }
      try { return await operation(); }
      finally { await fs.unlink(lock); }
    } finally { await fs.rm(candidate, { force: true }); }
  }

  private async reconcile(ids?: string[]): Promise<void> {
    const shipped = this.manifest!;
    const connected = [...this.options.connected()].sort();
    const current = await readJson<RecordFile>(this.ledger);
    const context = (tag: string) => JSON.stringify([tag, connected, this.options.claudeConfig,
      this.options.codexHome, this.options.deepSeekAgentsHome]);
    const tag = current && isNewer(current.tag, shipped.tag) ? current.tag : shipped.tag;
    if (!ids && (!current || checked(current, context(tag)))) return;
    await this.locked(async () => {
      const previous = await readJson<RecordFile>(this.ledger);
      const state: RecordFile = {
        tag: previous?.tag ?? shipped.tag,
        selected: previous?.selected ?? [],
        folders: previous?.folders ?? {},
        failures: previous?.failures ?? [],
        checked: typeof previous?.checked === "string" ? previous.checked : undefined,
      };
      const newer = isNewer(shipped.tag, state.tag);
      const bundle = this.bundleCache(newer ? shipped.tag : state.tag);
      const info = newer || state.tag === shipped.tag ? shipped : await readJson<Manifest>(path.join(bundle, "manifest.json"));
      if (!info) throw new Error("Newer bundle unavailable");
      const signature = context(info.tag);
      if (!ids && checked(state, signature)) return;
      const all = Object.keys(info.packs);
      const selected = all.filter(id => (ids ?? state.selected).includes(id));
      if (ids) {
        // Unknown-only input must never remove everything on an older host.
        if (ids.length && !selected.length) return;
        this.busy = selected.length ? "adding" : "removing";
        this.options.changed();
      }
      await this.unpack(bundle);
      let saved = JSON.stringify(previous);
      const save = async () => {
        const content = JSON.stringify(state);
        if (content === saved) return;
        await writeJson(this.ledger, state);
        saved = content;
      };
      const selectionChanged = JSON.stringify(selected) !== JSON.stringify(state.selected);
      if (newer || selectionChanged) {
        state.selected = selected;
        state.tag = info.tag;
        state.checked = undefined;
        await save();
      }
      const failures = new Map<AcpProvider, SkillPackFailure["reason"]>();
      if (selected.length && !selectionChanged && !newer) {
        for (const { provider, reason } of state.failures) {
          if (provider && !connected.includes(provider)) failures.set(provider, reason);
        }
      }
      const fail = (provider: AcpProvider, reason: SkillPackFailure["reason"]) => {
        const previous = failures.get(provider);
        if (previous === "write" || previous && retryable(previous) && !retryable(reason)) return;
        failures.set(provider, reason);
        this.options.log("[skills] " + provider + ": " + reason);
      };

      const shared = path.join(this.options.home, ".agents", "skills");
      const dsh = this.options.deepSeekAgentsHome;
      const deepSeek = dsh && path.isAbsolute(dsh) ? path.join(dsh, "skills") : shared;
      const plain = connected.filter(provider => provider !== "claude");
      const roots = new Map<string, AcpProvider[]>();
      for (const provider of plain) {
        if (provider === "deepseek" && dsh && !path.isAbsolute(dsh)) {
          if (selected.length) fail(provider, "location");
          continue;
        }
        const root = provider === "deepseek" ? deepSeek : shared;
        roots.set(root, [...roots.get(root) ?? [], provider]);
      }
      let fromCodex: Set<string> | undefined;
      if (selected.length && (roots.has(shared) || Object.hasOwn(state.folders, shared))) {
        try { fromCodex = await codexPluginPacks(this.options.codexHome, selected); }
        catch { for (const provider of roots.get(shared) ?? ["codex"] as const) fail(provider, "write"); }
      }
      for (const root of new Set([...Object.keys(state.folders), ...roots.keys()])) {
        if (root === shared && selected.length && !fromCodex) continue;
        const providers = roots.get(root) ?? [];
        const previous = state.folders[root] ?? {};
        const wanted = new Map<string, string>();
        for (const id of selected) {
          const skipped = root === shared && fromCodex?.has(id);
          if (skipped) {
            for (const provider of providers) if (provider !== "codex") fail(provider, "plugin");
            continue;
          }
          for (const skill of info.packs[id]) {
            if (providers.length || Object.hasOwn(previous, skill)) wanted.set(skill, path.join(bundle, id, "skills", skill));
          }
        }
        try {
          const conflict = await syncSkillFolders(root, wanted, previous, async next => {
            if (Object.keys(next).length) state.folders[root] = next;
            else delete state.folders[root];
            try { await save(); }
            catch (error) {
              if (Object.keys(previous).length) state.folders[root] = previous;
              else delete state.folders[root];
              throw error;
            }
          });
          if (conflict) for (const provider of providers) fail(provider, "existing");
        } catch {
          for (const provider of providers.length ? providers : [root === shared ? "codex" : "deepseek"] as const) {
            fail(provider, "write");
          }
        }
      }

      try {
        const issue = await syncClaudePacks({
          cli: this.options.claudeCli, config: this.options.claudeConfig, marketplace: path.join(this.root, "claude-marketplace"),
          bundle, tag: info.tag, packs: all, selected, connected: connected.includes("claude"),
        });
        if (issue) fail("claude", issue);
      } catch { fail("claude", "write"); }
      state.checked = signature;
      state.failures = [...failures].sort(([a], [b]) => a.localeCompare(b)).map(([provider, reason]) => ({ provider, reason }));
      await save();
    });
    this.operationFailed = false;
    this.options.changed();
  }
}
