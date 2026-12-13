#!/usr/bin/env node
// Compile with `npx tsc -p .`, then run this read-only report with Node.
const fs = require("node:fs/promises");
const path = require("node:path");
const { parseArgs } = require("node:util");
const { performance } = require("node:perf_hooks");
const { DISK_KEYS } = require("../out/persisted-state");
const { projectImportCandidates, projectImportFs, projectImportHomes, scanProjectImport } = require("../out/project-import");
const { normalizeRepoPath } = require("../out/sessions");

async function readJson(file) {
  try {
    const data = JSON.parse(await fs.readFile(file, "utf8"));
    if (data && typeof data === "object" && !Array.isArray(data)) return data;
  } catch {
    return undefined;
  }
}

async function main() {
  const { values } = parseArgs({ options: {
    "config-dir": { type: "string" },
    now: { type: "string" },
  } });
  const now = values.now === undefined ? Date.now() : Number(values.now);
  if (!Number.isFinite(now)) throw new Error("Expected epoch milliseconds");
  const configDir = values["config-dir"] ?? path.join(process.env.APPDATA ?? "", "GrokBuildDesktop");
  const homes = projectImportHomes();
  const metaKey = "grok.sessionMeta";
  const [config, desktopState, diskMeta] = await Promise.all([
    readJson(path.join(configDir, "config.json")),
    readJson(path.join(configDir, "globalState.json")),
    readJson(path.join(homes.grok, "client-state", DISK_KEYS[metaKey])),
  ]);
  const rail = Array.isArray(config?.workspaceRoots) ? config.workspaceRoots : [];
  const open = [...rail, config?.workspaceRoot].filter((cwd) => typeof cwd === "string" && path.isAbsolute(cwd));
  const sessionMeta = diskMeta ?? desktopState?.[metaKey] ?? {};
  const worktrees = Object.values(sessionMeta).filter((meta) => meta?.worktreePath).map((meta) => ({
    path: meta.worktreePath, sourceGitRoot: meta.sourceGitRoot, project: meta.managedWorktreeProject,
  }));
  const started = performance.now();
  const scan = await scanProjectImport({ fs: projectImportFs, homes, now, worktrees, sessionMeta });
  const projects = projectImportCandidates(scan, open, { firstRunDecided: false, decidedAt: {} }, now);
  const scanMs = Math.round(performance.now() - started);
  const openKeys = new Set(open.map((cwd) => normalizeRepoPath(cwd)));
  const alreadyOpen = scan.activity.filter(({ project, cwd }) =>
    openKeys.has(normalizeRepoPath(project)) || openKeys.has(normalizeRepoPath(cwd))).length;
  const excluded7 = { ...scan.excluded, "already in rail": alreadyOpen };
  console.log(JSON.stringify({
    now: now / 1000,
    projects: projects.map(({ path, name, byProvider, chats, days, last }) => ({
      path, name, inRail: false, n7: byProvider, total7: chats, days, last: last / 1000,
    })),
    excluded7,
    scanMs,
  }, null, 2));
}

main().catch(() => {
  console.error("Could not run the recent projects scan.");
  process.exitCode = 1;
});
