import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { agyProfileDir } from "./agy-backend";
import { AUTOMATED_CLAUDE_ENTRYPOINT, AUTOMATED_CODEX_ORIGINATOR, claudeConfigDir } from "./automated-sessions";
import { resolveCodexHome } from "./codex-cli-locator";
import { isPrimerText } from "./grok-primer";
import { isRoutineRun, normalizeRepoPath, resolveGrokHome, type SessionMetaOverrides } from "./sessions";
import { gitRootForPathAsync, pathsEqual, pathIsInside, worktreeCwdsForRepo, type WorktreeParentRef } from "./worktree";

const DAY_MS = 24 * 60 * 60 * 1000;
export const PROJECT_IMPORT_WINDOW_MS = 7 * DAY_MS;
const TRANSCRIPT_HEAD_BYTES = 256 * 1024;
const EXTENDED_HEAD_BYTES = 2 * 1024 * 1024;
const METADATA_HEAD_BYTES = 64 * 1024;
const SCAN_BATCH_SIZE = 16;
export const PROJECT_IMPORT_CONFIG_KEY = "projectImport";

export type ProjectImportProvider = "claude" | "codex" | "grok" | "agy";
type Exclusion = "automated" | "subagent" | "no folder" | "temporary folder" | "folder gone"
  | "folder alias" | "not a repository" | "started in a subfolder" | "unlisted worktree"
  | "antigravity (no marker)" | "unknown Claude entrypoint" | "never prompted" | "unreadable";

export interface ProjectImportFs {
  readdir(dir: string): Promise<{ name: string; isDirectory(): boolean; isFile(): boolean }[]>;
  stat(file: string): Promise<{ mtimeMs: number; isDirectory(): boolean; isFile(): boolean }>;
  realpath(dir: string): Promise<string>;
  access(file: string): Promise<void>;
  readHead(file: string, bytes: number): Promise<string>;
}

export const projectImportFs: ProjectImportFs = {
  readdir: (dir) => fs.readdir(dir, { withFileTypes: true }),
  stat: fs.stat,
  realpath: fs.realpath,
  access: fs.access,
  async readHead(file, bytes) {
    const handle = await fs.open(file, "r");
    try {
      const buffer = Buffer.alloc(bytes);
      const { bytesRead } = await handle.read(buffer, 0, bytes, 0);
      return buffer.toString("utf8", 0, bytesRead);
    } finally {
      await handle.close();
    }
  },
};

export interface ProjectImportHomes {
  claude: string;
  codex: string;
  grok: string;
  agyCli: string;
  agyServer: string;
  temp: string[];
}

export function projectImportHomes(env = process.env): ProjectImportHomes {
  return {
    claude: claudeConfigDir(env),
    codex: resolveCodexHome(env),
    grok: resolveGrokHome(env),
    agyCli: agyProfileDir("cli", env),
    agyServer: agyProfileDir("server", env),
    temp: [os.tmpdir(), ...(env.LOCALAPPDATA ? [path.join(env.LOCALAPPDATA, "Temp")] : [])],
  };
}

interface SessionFile {
  provider: ProjectImportProvider;
  file: string;
  subagent?: boolean;
}

interface SessionMarker {
  cwd?: unknown;
  prompted?: boolean;
  excluded?: Exclusion;
}

interface ReadSession {
  last: number;
  marker: SessionMarker;
  readMore?: () => Promise<SessionMarker>;
}

interface Activity {
  provider: ProjectImportProvider;
  cwd: string;
  project: string;
  last: number;
}

interface ScanOptions {
  fs: ProjectImportFs;
  homes: ProjectImportHomes;
  now: number;
  worktrees?: WorktreeParentRef[];
  sessionMeta?: SessionMetaOverrides;
}

export interface ProjectImportScan {
  activity: Activity[];
  excluded: Partial<Record<Exclusion, number>>;
}

type JsonRecord = Record<string, unknown>;

function object(value: unknown): JsonRecord | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : undefined;
}

function jsonRecord(line: string): JsonRecord | undefined {
  try { return object(JSON.parse(line)); } catch { return undefined; }
}

function* records(head: string): Generator<JsonRecord> {
  for (const line of head.split("\n")) {
    const record = jsonRecord(line);
    if (record) yield record;
  }
}

function textParts(value: unknown, types?: ReadonlySet<string>): string[] {
  if (typeof value === "string") return [value];
  if (!Array.isArray(value)) return [];
  return value.flatMap((part) => {
    if (!types && typeof part === "string") return [part];
    const block = object(part);
    return typeof block?.text === "string" && (!types || types.has(String(block.type))) ? [block.text] : [];
  });
}

const CLAUDE_TEXT_PARTS = new Set(["text"]);
const CODEX_TEXT_PARTS = new Set(["input_text"]);

function claudeMarker(head: string): SessionMarker {
  let cwd: unknown;
  let entrypoint: unknown;
  let prompted = false;
  for (const row of records(head)) {
    cwd ??= row.cwd;
    entrypoint ??= row.entrypoint;
    if (entrypoint === AUTOMATED_CLAUDE_ENTRYPOINT) return { excluded: "automated" };
    if (row.type === "user" && !row.isMeta && !row.isSidechain) {
      prompted ||= textParts(object(row.message)?.content, CLAUDE_TEXT_PARTS).some((value) => {
        const prompt = value.trimStart();
        return !!prompt && !prompt.startsWith("<");
      });
    }
    if (cwd && prompted && entrypoint) break;
  }
  if (entrypoint !== "cli" && entrypoint !== "claude-vscode" && entrypoint !== "sdk-ts") {
    return { cwd, prompted, ...(prompted && { excluded: "unknown Claude entrypoint" }) };
  }
  return { cwd, prompted };
}

function codexMarker(head: string): SessionMarker {
  let meta: JsonRecord | undefined;
  let prompted = false;
  for (const row of records(head)) {
    if (row.type === "session_meta" && !meta) {
      meta = object(row.payload);
      const source = object(meta?.source);
      if (source && Object.hasOwn(source, "subagent")) return { excluded: "subagent" };
      if (meta?.originator === AUTOMATED_CODEX_ORIGINATOR) return { excluded: "automated" };
    }
    const payload = object(row.payload);
    if (row.type === "event_msg" && payload?.type === "user_message"
      && typeof payload.message === "string" && payload.message.trim()) prompted = true;
    if (row.type === "response_item" && payload?.role === "user") {
      prompted ||= textParts(payload.content, CODEX_TEXT_PARTS).some((value) => {
        const prompt = value.trimStart();
        return !!prompt && !prompt.startsWith("<") && !/^# AGENTS\.md instructions\b/i.test(prompt);
      });
    }
    if (meta && prompted) break;
  }
  return meta ? { cwd: meta.cwd, prompted } : { excluded: "unreadable" };
}

function grokPrompted(head: string): boolean {
  for (const row of records(head)) {
    if ((row.type !== "user" && row.role !== "user") || Object.hasOwn(row, "synthetic_reason")) continue;
    const text = textParts(row.content ?? row.text).join("").trim();
    const wrapped = text.match(/<user_query>([\s\S]*?)(?:<\/user_query>|$)/);
    const query = wrapped ? wrapped[1].trim() : text.startsWith("<") ? "" : text;
    if (query && !isPrimerText(query)) return true;
  }
  return false;
}

async function transcript(
  io: ProjectImportFs, file: string, last: number, parse: (head: string) => SessionMarker,
): Promise<ReadSession> {
  const head = await io.readHead(file, TRANSCRIPT_HEAD_BYTES);
  const marker = parse(head);
  const canExtend = Buffer.byteLength(head, "utf8") >= TRANSCRIPT_HEAD_BYTES;
  return {
    last, marker,
    // Startup context and pasted selections can put the first prompt past the usual head.
    ...(!marker.prompted && canExtend && { readMore: async () => parse(await io.readHead(file, EXTENDED_HEAD_BYTES)) }),
  };
}

async function grokSession(io: ProjectImportFs, folder: string, files: string[], last: number): Promise<ReadSession> {
  const context = jsonRecord(await io.readHead(path.join(folder, "prompt_context.json"), METADATA_HEAD_BYTES));
  if (!context) return { last, marker: { excluded: "unreadable" } };
  const summary = files.includes("summary.json")
    ? jsonRecord(await io.readHead(path.join(folder, "summary.json"), METADATA_HEAD_BYTES).catch(() => ""))
    : undefined;
  if (context.audience === "subagent" || summary?.session_kind === "subagent") {
    return { last, marker: { excluded: "subagent" } };
  }
  if (context.is_non_interactive === true || summary?.session_kind === "headless") {
    return { last, marker: { excluded: "automated" } };
  }
  const cwd = context.working_directory;
  if (!files.includes("chat_history.jsonl")) return { last, marker: { cwd, prompted: false } };
  return transcript(io, path.join(folder, "chat_history.jsonl"), last, (head) => ({ cwd, prompted: grokPrompted(head) }));
}

function agyMarker(file: string, meta: SessionMetaOverrides, server: boolean): SessionMarker {
  const saved = meta[path.basename(file, ".db")];
  if (saved?.provider !== "agy" || !saved.agyStartedHere) return { excluded: "antigravity (no marker)" };
  if (isRoutineRun(saved)) return { excluded: "automated" };
  if (saved.agyProgram && (saved.agyProgram === "server") !== server) return { excluded: "antigravity (no marker)" };
  return { cwd: saved.providerCwd, prompted: typeof saved.sentAt === "number" && saved.sentAt > 0 };
}

async function entries(io: ProjectImportFs, dir: string) {
  return io.readdir(dir).catch(() => []);
}

async function* sessionFiles({ fs: io, homes }: ScanOptions): AsyncGenerator<SessionFile> {
  const claude = path.join(homes.claude, "projects");
  for (const project of await entries(io, claude)) {
    if (!project.isDirectory()) continue;
    const folder = path.join(claude, project.name);
    for (const child of await entries(io, folder)) {
      const file = path.join(folder, child.name);
      if (child.isFile() && child.name.endsWith(".jsonl")) {
        yield { provider: "claude", file, subagent: child.name.startsWith("agent-") };
      } else if (child.isDirectory()) {
        const subagents = path.join(file, "subagents");
        for (const row of await entries(io, subagents)) {
          if (row.isFile() && row.name.endsWith(".jsonl")) {
            yield { provider: "claude", file: path.join(subagents, row.name), subagent: true };
          }
        }
      }
    }
  }
  // The day folders record creation; a recently resumed chat can live in an older one.
  const rollouts = path.join(homes.codex, "sessions");
  for (const year of await entries(io, rollouts)) {
    if (!year.isDirectory() || !/^\d{4}$/.test(year.name)) continue;
    const yearDir = path.join(rollouts, year.name);
    for (const month of await entries(io, yearDir)) {
      if (!month.isDirectory() || !/^\d{2}$/.test(month.name)) continue;
      const monthDir = path.join(yearDir, month.name);
      for (const day of await entries(io, monthDir)) {
        if (!day.isDirectory() || !/^\d{2}$/.test(day.name)) continue;
        const dayDir = path.join(monthDir, day.name);
        for (const row of await entries(io, dayDir)) {
          if (row.isFile() && /^rollout-.+\.jsonl$/.test(row.name)) {
            yield { provider: "codex", file: path.join(dayDir, row.name) };
          }
        }
      }
    }
  }
  const grok = path.join(homes.grok, "sessions");
  for (const project of await entries(io, grok)) {
    if (!project.isDirectory()) continue;
    const folder = path.join(grok, project.name);
    for (const child of await entries(io, folder)) {
      if (child.isDirectory()) yield { provider: "grok", file: path.join(folder, child.name) };
    }
  }
  for (const home of [homes.agyCli, homes.agyServer]) {
    const folder = path.join(home, "conversations");
    for (const row of await entries(io, folder)) {
      if (row.isFile() && row.name.endsWith(".db")) yield { provider: "agy", file: path.join(folder, row.name) };
    }
  }
}

function withinWeek(last: number, now: number): boolean {
  return last >= now - PROJECT_IMPORT_WINDOW_MS && last <= now;
}

async function readSession(item: SessionFile, { fs: io, now, homes, sessionMeta }: ScanOptions): Promise<ReadSession | undefined> {
  const { file, provider, subagent } = item;
  if (provider === "grok") {
    const names = (await entries(io, file)).filter((row) => row.isFile()).map((row) => row.name);
    if (!names.includes("prompt_context.json")) return;
    const times = await Promise.all(names.map(async (name) =>
      (await io.stat(path.join(file, name)).catch(() => undefined))?.mtimeMs ?? -Infinity));
    const last = times.reduce((newest, at) => Math.max(newest, at), -Infinity);
    if (withinWeek(last, now)) return grokSession(io, file, names, last);
    return;
  }
  const last = (await io.stat(file)).mtimeMs;
  if (!withinWeek(last, now)) return;
  if (subagent) return { last, marker: { excluded: "subagent" } };
  if (provider === "agy") {
    return { last, marker: agyMarker(file, sessionMeta ?? {}, pathsEqual(path.dirname(path.dirname(file)), homes.agyServer)) };
  }
  return transcript(io, file, last, provider === "claude" ? claudeMarker : codexMarker);
}

function isTemp(cwd: string, roots: readonly string[]): boolean {
  return roots.some((root) => pathIsInside(cwd, root));
}

async function gitMarkerTarget(io: ProjectImportFs, marker: string): Promise<string | undefined> {
  const stat = await io.stat(marker);
  if (stat.isDirectory()) return io.realpath(marker);
  if (!stat.isFile()) return;
  const match = (await io.readHead(marker, METADATA_HEAD_BYTES)).match(/^gitdir: *([^\r\n]+)\s*$/);
  if (!match) return;
  const target = await io.realpath(path.resolve(path.dirname(marker), match[1].trim()));
  if ((await io.stat(target)).isDirectory()) return target;
}

async function checkoutProject(io: ProjectImportFs, cwd: string): Promise<string | undefined> {
  const marker = path.join(cwd, ".git");
  const gitDir = await gitMarkerTarget(io, marker);
  if (!gitDir) return;
  const pointer = path.join(gitDir, "commondir");
  const hasCommonDir = await io.stat(pointer).then(() => true, (error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return false;
    throw error;
  });
  if (!hasCommonDir) return cwd;
  const commonPointer = (await io.readHead(pointer, METADATA_HEAD_BYTES)).trim();
  if (!commonPointer || /[\r\n\0]/.test(commonPointer)) return;
  const common = await io.realpath(path.resolve(gitDir, commonPointer));
  if (pathsEqual(common, gitDir) || path.basename(common).toLowerCase() !== ".git") return;
  const project = path.dirname(common);
  if ((await io.stat(common)).isDirectory()) return project;
}

/** Recheck the exact folder issued in the offer, including its real path. */
export async function verifyProjectImportRoot(
  cwd: string, io: ProjectImportFs, tempRoots: readonly string[],
): Promise<boolean> {
  if (!path.isAbsolute(cwd) || isTemp(cwd, tempRoots)) return false;
  try {
    const real = await io.realpath(cwd);
    return pathsEqual(real, cwd) && (await io.stat(real)).isDirectory()
      && pathsEqual(await checkoutProject(io, real) ?? "", real);
  } catch {
    return false;
  }
}

async function projectForCheckout(cwd: string, options: ScanOptions): Promise<{ project: string } | { excluded: Exclusion }> {
  const { fs: io, homes } = options;
  if (isTemp(cwd, homes.temp)) return { excluded: "temporary folder" };
  const real = await io.realpath(cwd).catch(() => undefined);
  if (!real || !(await io.stat(real).catch(() => undefined))?.isDirectory()) return { excluded: "folder gone" };
  if (isTemp(real, homes.temp)) return { excluded: "temporary folder" };
  if (!pathsEqual(real, cwd)) return { excluded: "folder alias" };
  const root = await gitRootForPathAsync(real, io.access);
  if (!root) return { excluded: "not a repository" };
  if (!pathsEqual(root, real)) return { excluded: "started in a subfolder" };
  const project = await checkoutProject(io, real).catch(() => undefined);
  if (!project) return { excluded: "not a repository" };
  if (isTemp(project, homes.temp)) return { excluded: "temporary folder" };
  if (!pathsEqual(project, real) && !worktreeCwdsForRepo({
    repoCwd: project, repoGitRoot: project, worktrees: options.worktrees ?? [],
  }).some((listed) => pathsEqual(listed, real))) return { excluded: "unlisted worktree" };
  return { project };
}

export async function scanProjectImport(options: ScanOptions): Promise<ProjectImportScan> {
  const activity: Activity[] = [];
  const excluded: ProjectImportScan["excluded"] = {};
  const exclude = (reason: Exclusion) => { excluded[reason] = (excluded[reason] ?? 0) + 1; };
  const resolved = new Map<string, ReturnType<typeof projectForCheckout>>();
  const scan = async (item: SessionFile) => {
    try {
      const session = await readSession(item, options);
      if (!session) return;
      const { last } = session;
      let { marker, readMore } = session;
      if (!marker.cwd && readMore && (!marker.excluded || marker.excluded === "unreadable")) {
        marker = await readMore();
        readMore = undefined;
      }
      if (marker.excluded) return exclude(marker.excluded);
      const { cwd } = marker;
      if (typeof cwd !== "string" || !path.isAbsolute(cwd) || cwd.includes("\0")) return exclude("no folder");
      const key = normalizeRepoPath(cwd);
      let lookup = resolved.get(key);
      if (!lookup) {
        lookup = projectForCheckout(cwd, options);
        resolved.set(key, lookup);
      }
      const location = await lookup;
      if ("excluded" in location) return exclude(location.excluded);
      if (!marker.prompted && readMore) marker = await readMore();
      if (marker.excluded) return exclude(marker.excluded);
      if (!marker.prompted) return exclude("never prompted");
      activity.push({ provider: item.provider, cwd, project: location.project, last });
    } catch {
      exclude("unreadable");
    }
  };
  let batch: Promise<void>[] = [];
  for await (const item of sessionFiles(options)) {
    batch.push(scan(item));
    if (batch.length < SCAN_BATCH_SIZE) continue;
    await Promise.all(batch);
    batch = [];
  }
  await Promise.all(batch);
  return { activity, excluded };
}

export interface ProjectImportDecisions {
  firstRunDecided: boolean;
  firstRunCardClosed?: true;
  decidedAt: Record<string, number>;
}

export function readProjectImportDecisions(value: unknown, now: number): ProjectImportDecisions {
  const saved = object(value);
  const decidedAt: Record<string, number> = {};
  for (const [cwd, at] of Object.entries(object(saved?.decidedAt) ?? {})) {
    if (path.isAbsolute(cwd) && typeof at === "number" && Number.isFinite(at) && at >= now - PROJECT_IMPORT_WINDOW_MS) {
      const key = normalizeRepoPath(cwd);
      decidedAt[key] = Math.max(decidedAt[key] ?? 0, at);
    }
  }
  return {
    firstRunDecided: saved?.firstRunDecided === true,
    ...(saved?.firstRunCardClosed === true ? { firstRunCardClosed: true } : {}),
    decidedAt,
  };
}

export interface ProjectImportCounts {
  byProvider: Partial<Record<ProjectImportProvider, number>>;
  chats: number;
  days: number;
  last: number;
}

export interface ProjectImportCandidate extends ProjectImportCounts {
  path: string;
  name: string;
}

export function projectImportCandidates(
  scan: ProjectImportScan, open: readonly string[], decisions: ProjectImportDecisions, now: number,
  listableProviders?: ReadonlySet<ProjectImportProvider>,
): ProjectImportCandidate[] {
  const openKeys = new Set(open.map((cwd) => normalizeRepoPath(cwd)));
  const projects = new Map<string, { row: ProjectImportCandidate; days: Set<string> }>();
  for (const { provider, cwd, project, last } of scan.activity) {
    if (listableProviders && !listableProviders.has(provider)) continue;
    const key = normalizeRepoPath(project);
    const decided = Math.max(decisions.decidedAt[key] ?? -Infinity, decisions.decidedAt[normalizeRepoPath(cwd)] ?? -Infinity);
    if (!withinWeek(last, now) || openKeys.has(key) || openKeys.has(normalizeRepoPath(cwd))
      || last <= decided) continue;
    let group = projects.get(key);
    if (!group) {
      group = { row: { path: project, name: path.basename(project), byProvider: {}, chats: 0, days: 0, last }, days: new Set() };
      projects.set(key, group);
    }
    const { row, days } = group;
    days.add(new Date(last).toDateString());
    row.byProvider[provider] = (row.byProvider[provider] ?? 0) + 1;
    row.chats++;
    row.days = days.size;
    row.last = Math.max(row.last, last);
  }
  return [...projects.values()].map(({ row }) => row)
    .sort((a, b) => b.days - a.days || b.chats - a.chats || b.last - a.last || a.path.localeCompare(b.path));
}
