import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PROJECT_IMPORT_WINDOW_MS, projectImportCandidates, projectImportFs, readProjectImportDecisions,
  scanProjectImport, verifyProjectImportRoot, type ProjectImportHomes, type ProjectImportScan,
} from "../src/project-import";
import { normalizeRepoPath } from "../src/sessions";

const NOW = new Date(2026, 5, 10, 12).getTime();
const DAY = PROJECT_IMPORT_WINDOW_MS / 7;
const NO_DECISIONS = { firstRunDecided: false, decidedAt: {} };

let fixture: string;
let project: string;
let homes: ProjectImportHomes;

async function write(file: string, value: string, last = NOW - 1000): Promise<string> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, value);
  await fs.utimes(file, last / 1000, last / 1000);
  return file;
}

function jsonl(rows: unknown[]): string {
  return rows.map((row) => JSON.stringify(row)).join("\n") + "\n";
}

function claude(
  id: string, options: { cwd?: string | null; entrypoint?: string; last?: number; rows?: unknown[]; rel?: string } = {},
) {
  const { cwd = project, entrypoint = "cli", last, rows, rel = id + ".jsonl" } = options;
  return write(path.join(homes.claude, "projects", "encoded-name", rel), jsonl([
    { type: "queue-operation" }, { cwd, entrypoint },
    ...(rows ?? [{ type: "user", message: { content: [{ type: "text", text: "Synthetic fixture prompt" }] } }]),
  ]), last);
}

function codex(id: string, fields: Record<string, unknown>, rows: unknown[]) {
  return write(path.join(homes.codex, "sessions", "2024", "01", "01", "rollout-" + id + ".jsonl"), jsonl([
    { type: "session_meta", payload: { cwd: project, ...fields } }, ...rows,
  ]));
}

async function grok(id: string, fields: Record<string, unknown>, rows: unknown[], summary?: string) {
  const dir = path.join(homes.grok, "sessions", "encoded-folder", id);
  await write(path.join(dir, "prompt_context.json"), JSON.stringify({ working_directory: project, ...fields }), NOW - 2 * DAY);
  if (summary) await write(path.join(dir, "summary.json"), JSON.stringify({ session_kind: summary }));
  await write(path.join(dir, "chat_history.jsonl"), jsonl(rows));
}

function scan(options: Partial<Parameters<typeof scanProjectImport>[0]> = {}) {
  return scanProjectImport({ fs: projectImportFs, homes, now: NOW, ...options });
}

function candidates(result: ProjectImportScan, open: string[] = []) {
  return projectImportCandidates(result, open, NO_DECISIONS, NOW);
}

beforeEach(async () => {
  fixture = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "project-import-")));
  const dir = (name: string) => path.join(fixture, name);
  homes = { claude: dir("claude"), codex: dir("codex"), grok: dir("grok"),
    agyCli: dir("agy-cli"), agyServer: dir("agy-server"), temp: [dir("temp"), dir("another-temp")] };
  project = dir("example-project");
  await fs.mkdir(path.join(project, ".git"), { recursive: true });
});

afterEach(async () => {
  await fs.rm(fixture, { recursive: true, force: true });
});

describe("recent project readers", () => {
  it("uses each interactive Claude entrypoint and excludes both subagent layouts and automation", async () => {
    await claude("terminal");
    await claude("editor", { entrypoint: "claude-vscode" });
    await claude("desktop", { entrypoint: "sdk-ts" });
    await claude("headless", { entrypoint: "sdk-cli" });
    await claude("agent-legacy");
    await claude("child", { rel: "parent/subagents/agent-child.jsonl" });
    await claude("unknown", { entrypoint: "other" });
    await claude("blank", { rows: [
      { type: "user", isMeta: true, message: { content: "injected" } },
      { type: "user", isSidechain: true, message: { content: "sidechain" } },
      { type: "user", message: { content: "<system-reminder>context</system-reminder>" } },
      { type: "user", message: { content: "  " } },
    ] });
    const result = await scan();
    expect(candidates(result)).toEqual([expect.objectContaining({ chats: 3, byProvider: { claude: 3 }, path: project })]);
    expect(result.excluded).toEqual({ automated: 1, subagent: 2, "unknown Claude entrypoint": 1, "never prompted": 1 });
    expect(JSON.stringify(result)).not.toContain("Synthetic fixture prompt");
  });

  it("finds resumed Codex rollouts and distinguishes user records from startup context", async () => {
    const typed = { type: "event_msg", payload: { type: "user_message", message: "Check fixtures" } };
    const recorded = (text: string) => ({
      type: "response_item", payload: { role: "user", content: [{ type: "input_text", text }] },
    });
    await codex("terminal", { originator: "codex_cli_rs" }, [typed]);
    await codex("desktop", { originator: "@agentclientprotocol/codex-acp" }, [recorded("Check fixtures")]);
    await codex("regular-origin", { originator: "codex_vscode" }, [typed]);
    await codex("long-meta", { instructions: "x".repeat(300 * 1024) }, [typed]);
    await codex("automation", { originator: "codex_exec" }, [typed]);
    await codex("subagent", { source: { subagent: "review" } }, [typed]);
    await codex("blank", {}, [recorded("# AGENTS.md instructions for the workspace"), recorded("<environment_context>")]);
    const result = await scan();
    expect(candidates(result)[0]?.byProvider).toEqual({ codex: 4 });
    expect(result.excluded).toEqual({ automated: 1, subagent: 1, "never prompted": 1 });
  });

  it("checks Grok context and summary markers and skips synthetic turns", async () => {
    const typed = { role: "user", content: [{ text: "<user_query> Check fixtures </user_query>" }] };
    await grok("prompted", { audience: "primary" }, [typed]);
    await grok("agent", { audience: "subagent" }, [typed]);
    await grok("headless", { is_non_interactive: true }, [typed]);
    await grok("summary", {}, [typed], "headless");
    await grok("child-summary", {}, [typed], "subagent");
    await grok("blank", {}, [
      { role: "user", content: "<user_info>Injected</user_info>" },
      { ...typed, synthetic_reason: "context" },
      { role: "user", content: "<user_query>  </user_query>" },
    ]);
    const result = await scan();
    expect(candidates(result)[0]?.byProvider).toEqual({ grok: 1 });
    expect(result.excluded).toEqual({ automated: 2, subagent: 2, "never prompted": 1 });
  });

  it("stats Antigravity conversations without reading the databases", async () => {
    for (const id of ["typed", "external", "blank", "old-metadata", "routine"]) {
      await write(path.join(homes.agyCli, "conversations", id + ".db"), "");
    }
    await write(path.join(homes.agyServer, "conversations", "key-chat.db"), "");
    const readHead = vi.fn(projectImportFs.readHead);
    const owned = { provider: "agy", providerCwd: project, agyStartedHere: true } as const;
    const result = await scan({ fs: { ...projectImportFs, readHead }, sessionMeta: {
      typed: { ...owned, agyProgram: "cli", sentAt: NOW - 3000 },
      blank: owned,
      routine: { ...owned, customName: "[Routine] Daily fixture", sentAt: NOW - 3000 },
      "old-metadata": { provider: "agy", providerCwd: project, sentAt: NOW - 3000 },
      "key-chat": { ...owned, agyProgram: "server", sentAt: NOW - 1000 },
    } });
    expect(candidates(result)[0]?.byProvider).toEqual({ agy: 2 });
    expect(result.excluded).toEqual({ "antigravity (no marker)": 2, "never prompted": 1, automated: 1 });
    expect(readHead).not.toHaveBeenCalled();
  });

  it("stats first, uses the inclusive seven-day window and skips failed reads", async () => {
    const edge = await claude("edge", { last: NOW - PROJECT_IMPORT_WINDOW_MS });
    const current = await claude("current", { last: NOW });
    await claude("too-old", { last: NOW - PROJECT_IMPORT_WINDOW_MS - 1000 });
    await claude("future", { last: NOW + 1000 });
    const unreadable = await claude("unreadable");
    const readHead = vi.fn(async (file: string, bytes: number) => {
      if (file === unreadable) throw new Error("Cannot read fixture");
      return projectImportFs.readHead(file, bytes);
    });
    const result = await scan({ fs: { ...projectImportFs, readHead } });
    expect(candidates(result)[0]?.chats).toBe(2);
    expect(result.excluded).toEqual({ unreadable: 1 });
    expect(readHead.mock.calls.map(([file]) => file).sort()).toEqual([edge, current, unreadable].sort());
    expect(readHead.mock.calls.every(([, bytes]) => bytes <= 256 * 1024)).toBe(true);
  });

  it("extends the bounded head when startup context hides the first prompt", async () => {
    await claude("long-context", { rows: [
      { type: "user", isMeta: true, message: { content: "x".repeat(900 * 1024) } },
      { type: "user", message: { content: "Synthetic fixture prompt" } },
    ] });
    const result = await scan();
    expect(candidates(result)[0]?.chats).toBe(1);
    expect(JSON.stringify(result)).not.toContain("Synthetic fixture prompt");
  });
});

describe("eligible import folders", () => {
  it("uses exact roots and rejects missing, gone, temp and non-repository folders", async () => {
    const noGit = path.join(fixture, "no-git");
    const nested = path.join(project, "packages");
    const similarName = path.join(fixture, "temp-neighbor");
    const alias = path.join(fixture, "folder-alias");
    await fs.mkdir(noGit);
    await fs.mkdir(nested);
    await fs.mkdir(path.join(similarName, ".git"), { recursive: true });
    await fs.symlink(project, alias, process.platform === "win32" ? "junction" : "dir");
    await claude("missing", { cwd: null });
    await claude("gone", { cwd: path.join(fixture, "gone") });
    await claude("temp", { cwd: homes.temp[0] });
    await claude("other-temp", { cwd: path.join(homes.temp[1], "project") });
    await claude("subfolder", { cwd: nested });
    await claude("plain", { cwd: noGit });
    await claude("alias", { cwd: alias });
    await claude("neighbor", { cwd: similarName });
    await claude("kept");
    const result = await scan({ fs: {
      ...projectImportFs,
      access: async (target) => {
        if (path.relative(fixture, target).startsWith("..")) throw new Error("Outside fixture");
        await projectImportFs.access(target);
      },
    } });
    expect(result.excluded).toEqual({ "no folder": 1, "folder gone": 1, "temporary folder": 2,
      "started in a subfolder": 1, "not a repository": 1, "folder alias": 1 });
    expect(candidates(result, [project]).map(({ path }) => path)).toEqual([similarName]);
    if (process.platform === "win32") {
      expect(candidates(result, [project.toUpperCase().replaceAll("\\", "/")]).map(({ path }) => path)).toEqual([similarName]);
    }
    expect(await verifyProjectImportRoot(project, projectImportFs, homes.temp)).toBe(true);
    expect(await verifyProjectImportRoot(nested, projectImportFs, homes.temp)).toBe(false);
    expect(await verifyProjectImportRoot(alias, projectImportFs, homes.temp)).toBe(false);
    await fs.rmdir(path.join(project, ".git"));
    expect(await verifyProjectImportRoot(project, projectImportFs, homes.temp)).toBe(false);
  });

  it("groups a listed linked worktree by the main git root and leaves out its subfolders", async () => {
    const linked = path.join(fixture, "linked");
    const unlisted = path.join(fixture, "unlisted");
    for (const dir of [linked, unlisted]) {
      const gitDir = path.join(project, ".git", "worktrees", path.basename(dir));
      await write(path.join(dir, ".git"), "gitdir: " + path.relative(dir, gitDir));
      await write(path.join(gitDir, "commondir"), "../..\n");
    }
    const nested = path.join(linked, "package");
    await fs.mkdir(nested);
    await claude("main");
    await claude("linked", { cwd: linked });
    await claude("unlisted", { cwd: unlisted });
    await claude("nested", { cwd: nested });
    const result = await scan({ worktrees: [{ path: linked, sourceGitRoot: project }] });
    expect(candidates(result)).toEqual([expect.objectContaining({ path: project, chats: 2 })]);
    expect(candidates(result, [linked])[0]?.chats).toBe(1);
    expect(result.excluded).toEqual({ "unlisted worktree": 1, "started in a subfolder": 1 });
    expect(await verifyProjectImportRoot(linked, projectImportFs, homes.temp)).toBe(false);
  });
});

it("ranks by days, chats and then last activity, and uses only new chats for later offers", () => {
  const activity: ProjectImportScan["activity"] = [];
  const add = (name: string, ...times: number[]) => {
    const root = path.join(fixture, name);
    for (const last of times) activity.push({ provider: "claude", cwd: root, project: root, last });
    return root;
  };
  const manyDays = add("several-days", NOW - DAY, NOW - 2 * DAY);
  const manyChats = add("several-chats", NOW - 3, NOW - 2, NOW - 1);
  const newer = add("more-recent", NOW);
  const older = add("less-recent", NOW - 2);
  const result = { activity, excluded: {} };
  expect(candidates(result).map(({ path }) => path)).toEqual([manyDays, manyChats, newer, older]);
  const decisions = readProjectImportDecisions({
    firstRunDecided: true, decidedAt: { [manyDays]: NOW - DAY, [manyChats]: NOW - 2,
      [older]: NOW, [newer]: NOW - 8 * DAY }, unknown: "ignored",
  }, NOW);
  expect(decisions.decidedAt[normalizeRepoPath(newer)]).toBeUndefined();
  expect(projectImportCandidates(result, [], decisions, NOW)).toEqual([
    expect.objectContaining({ path: newer, chats: 1 }),
    expect.objectContaining({ path: manyChats, chats: 1, days: 1, last: NOW - 1, byProvider: { claude: 1 } }),
  ]);
  expect(projectImportCandidates(result, [], decisions, NOW + 8 * DAY)).toEqual([]);
});
