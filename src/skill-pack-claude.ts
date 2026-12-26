import * as fs from "node:fs/promises";
import * as path from "node:path";
import { execGrokCli, grokCliNeedsShell } from "./cli-process";
import { copyTree, folderIdentity, readJson, stat, stillOwns, writeJson, type OwnedSkillFolder } from "./skill-pack-files";

const marketplaceName = "afk-pilot-product-engineering";
// Claude Code writes this marker when uninstall leaves a retired cache behind.
const retiredMarker = ".orphaned_at";

interface Installation {
  scope: string;
  version: string;
  installPath: string;
}

export interface OwnedClaudePack {
  cache: string;
  folder: OwnedSkillFolder;
  source: string;
  sourceFolder: OwnedSkillFolder;
}

export async function syncClaudePacks(options: {
  cli?: string;
  config: string;
  marketplace: string;
  bundle: string;
  tag: string;
  packs: string[];
  wanted: string[];
  owned: Record<string, OwnedClaudePack>;
  save: (next: Record<string, OwnedClaudePack>) => Promise<void>;
}): Promise<"existing" | "unavailable" | "write" | undefined> {
  const { cli, config, marketplace, bundle, tag, packs, wanted, owned, save } = options;
  const pluginDir = path.join(config, "plugins");
  const installed = async () => (await readJson<{ plugins: Record<string, Installation[]> }>(path.join(pluginDir, "installed_plugins.json")))?.plugins ?? {};
  const known = (await readJson<Record<string, { source?: { source: string; path?: string } }>>(path.join(pluginDir, "known_marketplaces.json")))?.[marketplaceName];
  if (known && (known.source?.source !== "directory" || path.resolve(known.source.path ?? "") !== marketplace)) return "existing";

  const next = { ...owned };
  const current = await installed();
  const version = tag.slice(1);
  const metadataDir = path.join(marketplace, ".claude-plugin");
  let issue: "existing" | "unavailable" | "write" | undefined;
  let published = false;
  const run = async (...args: string[]) => {
    if (!cli) throw new Error("Claude Code is unavailable");
    // cmd expands percent substitutions even inside quotes. Native Claude
    // needs no shell. For a batch shim allow only a literal local path.
    const shim = grokCliNeedsShell(cli);
    if (shim && [cli, ...args].some(arg => /[%!"&|<>^\r\n]/.test(arg))) throw new Error("Unsupported Claude Code shim path");
    await execGrokCli(cli, shim ? args.map(arg => /\s/.test(arg) ? `"${arg}"` : arg) : args, {
      cwd: marketplace,
      env: { ...process.env, CLAUDE_CONFIG_DIR: config, DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" },
      // The first call after a cloud machine wakes took over 15 seconds (26 Dec 2026).
      timeout: 90_000, windowsHide: true, closeStdin: true,
    });
  };
  const sourceFor = (pack: string) => path.join(marketplace, tag, pack);
  const publish = async () => {
    await fs.mkdir(metadataDir, { recursive: true });
    await fs.mkdir(path.join(marketplace, tag), { recursive: true });
    for (const pack of packs) {
      const source = sourceFor(pack);
      if (await stat(source)) continue;
      await copyTree(path.join(bundle, pack), source);
      const file = path.join(source, ".claude-plugin", "plugin.json");
      try { await writeJson(file, { ...await readJson<object>(file), version }); }
      catch (error) {
        await fs.rm(source, { recursive: true });
        throw error;
      }
    }
    await writeJson(path.join(metadataDir, "marketplace.json"), {
      name: marketplaceName,
      owner: { name: "AFK Pilot" },
      plugins: packs.map(name => ({ name, source: "./" + tag + "/" + name })),
    });
    if (!known) await run("plugin", "marketplace", "add", marketplace);
    else await run("plugin", "marketplace", "update", marketplaceName);
    published = true;
  };

  for (const pack of new Set([...Object.keys(owned), ...wanted])) {
    const id = pack + "@" + marketplaceName;
    const record = Object.hasOwn(owned, pack) ? owned[pack] : undefined;
    const entries = current[id] ?? [];
    const user = entries.find(entry => entry.scope === "user");
    const external = !!current[pack + "@product-engineering"]?.length;
    const shouldInstall = wanted.includes(pack) && !external;
    const ours = !!user && !!record && user.installPath === record.cache
      && await stillOwns(record.cache, record.folder, retiredMarker)
      && await stillOwns(record.source, record.sourceFolder);
    if (entries.length && (!ours || entries.length !== 1)) {
      delete next[pack];
      await save(next);
      if (shouldInstall) issue ??= "existing";
      continue;
    }
    if (!user && !shouldInstall) {
      continue;
    }
    if (ours && shouldInstall && user.version === version) continue;
    if (!cli) { issue ??= "unavailable"; continue; }
    try {
      if (!shouldInstall) {
        await run("plugin", "uninstall", id, "--scope", "user");
        if ((await installed())[id]?.some(entry => entry.scope === "user")) throw new Error("Uninstall not confirmed");
      } else {
        if (!published) await publish();
        // The CLI may reuse an existing cache directory on update. Never ask
        // it to update into a pre-existing directory outside our record.
        const cache = path.join(pluginDir, "cache", marketplaceName, pack, version);
        if (await stat(cache) && (record?.cache !== cache || !await stillOwns(cache, record.folder, retiredMarker))) {
          issue ??= "existing";
          continue;
        }
        await run("plugin", user ? "update" : "install", id, "--scope", "user");
        const result = (await installed())[id]?.find(entry => entry.scope === "user");
        if (!result || !result.installPath || result.version !== version) throw new Error("Install not confirmed");
        next[pack] = { cache: result.installPath, source: sourceFor(pack),
          folder: await folderIdentity(result.installPath, retiredMarker), sourceFolder: await folderIdentity(sourceFor(pack)) };
      }
      await save(next);
    } catch { issue ??= "write"; }
  }
  return issue;
}
