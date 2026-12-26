import * as fs from "node:fs/promises";
import * as path from "node:path";
import { execGrokCli, grokCliNeedsShell } from "./cli-process";
import { copyTree, readJson, stat, writeJson } from "./skill-pack-files";

const marketplaceName = "afk-pilot-product-engineering";
const marketplaceSuffix = "@" + marketplaceName;

interface Installation {
  scope: string;
  version: string;
}

async function installed(config: string): Promise<Record<string, Installation[]>> {
  const file = path.join(config, "plugins", "installed_plugins.json");
  return (await readJson<{ plugins: Record<string, Installation[]> }>(file))?.plugins ?? {};
}

export async function hasUserClaudePlugin(config: string, id: string): Promise<boolean> {
  return !!(await installed(config))[id]?.some(entry => entry.scope === "user");
}

export async function syncClaudePacks(options: {
  cli: () => string | undefined;
  config: string;
  marketplace: string;
  bundle: string;
  tag: string;
  packs: string[];
  selected: string[];
  connected: boolean;
}): Promise<"existing" | "unavailable" | "write" | undefined> {
  const { config, marketplace, bundle, tag, packs, selected, connected } = options;
  const pluginDir = path.join(config, "plugins");
  const current = await installed(config);
  const ours = new Map(Object.entries(current).filter(([id]) => id.endsWith(marketplaceSuffix))
    .map(([id, entries]) => [id, entries.find(entry => entry.scope === "user")] as const)
    .filter((entry): entry is readonly [string, Installation] => !!entry[1]));
  const wanted = new Set(selected.filter(pack => !current[pack + "@product-engineering"]?.some(entry => entry.scope === "user"))
    .map(pack => pack + marketplaceSuffix));
  const known = (await readJson<Record<string, { source?: { source: string; path?: string } }>>(path.join(pluginDir, "known_marketplaces.json")))?.[marketplaceName];
  if (known && (known.source?.source !== "directory" || !known.source.path || path.relative(marketplace, known.source.path))) {
    return (connected && wanted.size) || ours.size ? "existing" : undefined;
  }

  const version = tag.slice(1);
  const metadataDir = path.join(marketplace, ".claude-plugin");
  const cache = path.join(pluginDir, "cache", marketplaceName);
  let writeFailed = false;
  let publication: Promise<void> | undefined;
  let cli: string | undefined;
  const run = async (...args: string[]) => {
    if (!cli) throw new Error("Claude Code is unavailable");
    // cmd expands percent substitutions even inside quotes. Native Claude
    // needs no shell. For a batch shim allow only a literal local path.
    const shim = grokCliNeedsShell(cli);
    if (shim && [cli, ...args].some(arg => /[%!"&|<>^\r\n]/.test(arg))) throw new Error("Unsupported Claude Code shim path");
    await execGrokCli(cli, shim ? args.map(arg => /\s/.test(arg) ? `"${arg}"` : arg) : args, {
      cwd: path.dirname(marketplace),
      env: { ...process.env, CLAUDE_CONFIG_DIR: config, DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" },
      // The first call after a cloud machine wakes took over 15 seconds (26 Dec 2026).
      timeout: 90_000, windowsHide: true, closeStdin: true,
    });
  };
  const publish = async () => {
    await fs.mkdir(metadataDir, { recursive: true });
    await fs.mkdir(path.join(marketplace, tag), { recursive: true });
    for (const pack of packs) {
      const source = path.join(marketplace, tag, pack);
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
  };

  for (const id of new Set([...ours.keys(), ...(connected ? wanted : [])])) {
    const user = ours.get(id);
    const keep = wanted.has(id);
    if (keep && user?.version === version) continue;
    cli ??= options.cli();
    if (!cli) return "unavailable";
    try {
      if (!keep) {
        await run("plugin", "uninstall", id, "--scope", "user");
        if (await hasUserClaudePlugin(config, id)) throw new Error("Uninstall not confirmed");
      } else {
        await (publication ??= publish());
        // A retired cache can survive uninstall or an interrupted install.
        // Keep the cache if another scope is using this version.
        if (!current[id]?.some(entry => entry.version === version)) {
          await fs.rm(path.join(cache, id.slice(0, -marketplaceSuffix.length), version), { recursive: true, force: true });
        }
        await run("plugin", user ? "update" : "install", id, "--scope", "user");
        if (!(await installed(config))[id]?.some(entry => entry.scope === "user" && entry.version === version)) {
          throw new Error("Install not confirmed");
        }
      }
    } catch { writeFailed = true; }
  }
  const otherScopes = Object.entries(current).some(([id, entries]) =>
    id.endsWith(marketplaceSuffix) && entries.some(entry => entry.scope !== "user"));
  if (!writeFailed && !wanted.size && !otherScopes) {
    if (known) {
      cli ??= options.cli();
      if (!cli) return "unavailable";
      await run("plugin", "marketplace", "remove", marketplaceName);
    }
    // Claude leaves retired copies in its cache even after removing a marketplace.
    await fs.rm(cache, { recursive: true, force: true });
    await fs.rm(marketplace, { recursive: true, force: true });
  }
  return writeFailed ? "write" : undefined;
}
