/**
 * Markers that a conversation was started by automation rather than a person:
 * a headless Grok run (`session_kind: "headless"`, read where the summary is
 * already parsed -- see `buildEntry`), `codex exec` (`originator: "codex_exec"`
 * on the rollout's first `session_meta` line), and a Claude Code SDK script
 * (`entrypoint: "sdk-cli"` on the transcript's first records). The host uses
 * these markers in Recent, Projects and History.
 *
 * Neither adapter's `session/list` carries these, so they are read from the
 * CLI's own files when listing recent chats or clearing history. Only the
 * header is read. An unreadable marker stays unknown and can be retried.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export interface MarkerFs {
  readdirSync(dir: string): string[];
  /** Up to `bytes` from the start of `file`, as UTF-8; throws when unreadable. */
  readHead(file: string, bytes: number): string;
}

export const defaultMarkerFs: MarkerFs = {
  readdirSync: (dir) => fs.readdirSync(dir),
  readHead: (file, bytes) => {
    const fd = fs.openSync(file, "r");
    try {
      const buf = Buffer.alloc(bytes);
      const n = fs.readSync(fd, buf, 0, bytes, 0);
      return buf.subarray(0, n).toString("utf8");
    } finally {
      fs.closeSync(fd);
    }
  },
};

const HEAD_BYTES = 64 * 1024;

function firstLines(text: string, max: number): unknown[] {
  const out: unknown[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (out.length >= max) break;
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* a line cut at the byte limit */ }
  }
  return out;
}

/**
 * Locate rollout files for Codex sessions in `ids`. Rollouts live at
 * `<codexHome>/sessions/YYYY/MM/DD/rollout-<ts>-<id>.jsonl`;
 * Clear all also checks day directories outside the history horizon.
 */
export function codexRolloutPaths(
  codexHome: string,
  ids: ReadonlySet<string>,
  now: number,
  days: number,
  io: MarkerFs = defaultMarkerFs,
): Map<string, string> {
  const scan = scanCodexRolloutPaths(codexHome, ids, now, days, io);
  let step = scan.next();
  while (!step.done) step = scan.next();
  return step.value;
}

/** Codex UUIDv7 thread IDs encode the creation time. */
export function codexSessionCreatedAt(id: string): number | undefined {
  const stamp = /^([\da-f]{8})-([\da-f]{4})-7[\da-f]{3}-[\da-f]{4}-[\da-f]{12}$/i.exec(id);
  return stamp ? parseInt(stamp[1] + stamp[2], 16) : undefined;
}

export function* rolloutDays(home: string, now: number, days: number | "all", io: Pick<MarkerFs, "readdirSync">) {
  const root = path.join(home, "sessions");
  if (days === "all") {
    const folders = (dir: string, pattern: RegExp) => {
      try { return io.readdirSync(dir).filter(name => pattern.test(name)).map(name => path.join(dir, name)); }
      catch { return []; }
    };
    for (const year of folders(root, /^\d{4}$/)) {
      for (const month of folders(year, /^\d{2}$/)) yield* folders(month, /^\d{2}$/);
    }
    return;
  }
  const pad = (n: number) => String(n).padStart(2, "0");
  // One day of slack each way: the folder is the rollout's local date.
  for (let back = -1; back <= days + 1; back++) {
    const d = new Date(now - back * 24 * 60 * 60 * 1000);
    yield path.join(root, String(d.getFullYear()), pad(d.getMonth() + 1), pad(d.getDate()));
  }
}

export function* scanCodexRolloutPaths(
  codexHome: string,
  ids: ReadonlySet<string>,
  now: number,
  days: number | "all",
  io: MarkerFs = defaultMarkerFs,
): Generator<void, Map<string, string>> {
  const found = new Map<string, string>();
  if (!ids.size) return found;
  const rank = new Map<string, number>();
  const lengths = new Set<number>();
  for (const id of ids) {
    rank.set(id, rank.size);
    lengths.add(id.length);
  }
  for (const dir of rolloutDays(codexHome, now, days, io)) {
    if (found.size === ids.size) break;
    yield;
    let names: string[];
    try { names = io.readdirSync(dir); } catch { continue; }
    for (let i = 0; i < names.length; i++) {
      if (i > 0 && i % 128 === 0) yield;
      const name = names[i];
      if (!name.startsWith("rollout-") || !name.endsWith(".jsonl")) continue;
      const end = name.length - ".jsonl".length;
      let id: string | undefined;
      let firstRank = Infinity;
      // Several ids can match the same filename. Keep the first in set order,
      // even if it already has a file or is a suffix of a longer matching id.
      for (const length of lengths) {
        const start = end - length;
        if (start <= 0 || name[start - 1] !== "-") continue;
        const candidate = name.slice(start, end);
        const order = rank.get(candidate);
        if (order !== undefined && order < firstRank) {
          id = candidate;
          firstRank = order;
        }
      }
      if (!id || found.has(id)) continue;
      found.set(id, path.join(dir, name));
    }
  }
  return found;
}

/** Read the originator only once this row is near enough to the top to show. */
export function codexOriginator(file: string, io: MarkerFs = defaultMarkerFs): string | undefined {
  let head: string;
  try { head = io.readHead(file, HEAD_BYTES); } catch { return undefined; }
  return codexOriginatorFromHead(head);
}

function codexOriginatorFromHead(head: string): string | undefined {
  const meta = firstLines(head, 1)[0] as { type?: unknown; payload?: { originator?: unknown } } | undefined;
  const originator = meta?.type === "session_meta" ? meta.payload?.originator : undefined;
  return typeof originator === "string" ? originator : undefined;
}

/** Claude Code's project folder name for a cwd: every character that is not a
 *  letter or digit becomes `-` (`C:\GitHub\x` -> `C--GitHub-x`). */
export function claudeProjectDirName(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, "-");
}

/** The `entrypoint` of Claude session `id` in `cwd`, from the first records of
 *  `<configDir>/projects/<dir>/<id>.jsonl` (the first one or two lines are queue
 *  records without it). */
export function claudeEntrypoint(
  configDir: string,
  cwd: string,
  id: string,
  io: MarkerFs = defaultMarkerFs,
): string | undefined {
  let head: string;
  try { head = io.readHead(claudeTranscriptPath(configDir, cwd, id), HEAD_BYTES); }
  catch { return undefined; }
  return claudeEntrypointFromHead(head);
}

function claudeTranscriptPath(configDir: string, cwd: string, id: string): string {
  return path.join(configDir, "projects", claudeProjectDirName(cwd), `${id}.jsonl`);
}

function claudeEntrypointFromHead(head: string): string | undefined {
  for (const record of firstLines(head, 20)) {
    const entrypoint = (record as { entrypoint?: unknown } | null)?.entrypoint;
    if (typeof entrypoint === "string") return entrypoint;
  }
  return undefined;
}

async function readMarkerHead(file: string): Promise<string | undefined> {
  try {
    const handle = await fs.promises.open(file, "r");
    try {
      const buffer = Buffer.alloc(HEAD_BYTES);
      const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0);
      return buffer.toString("utf8", 0, bytesRead);
    } finally {
      await handle.close();
    }
  } catch {
    return undefined;
  }
}

/** Shared by adapter listings, Clear all and Recent search. */
export async function recentAutomationMarker(
  provider: string | undefined, cwd: string, id: string, codexRollout: string | undefined,
): Promise<boolean | undefined> {
  const file = provider === "claude" ? claudeTranscriptPath(claudeConfigDir(), cwd, id)
    : provider === "codex" ? codexRollout : undefined;
  if (!file) return undefined;
  const head = await readMarkerHead(file);
  if (head === undefined) return undefined;
  const marker = provider === "claude" ? claudeEntrypointFromHead(head) : codexOriginatorFromHead(head);
  if (marker === undefined) return undefined;
  return marker === (provider === "claude" ? AUTOMATED_CLAUDE_ENTRYPOINT : AUTOMATED_CODEX_ORIGINATOR);
}

export function claudeConfigDir(env: NodeJS.ProcessEnv = process.env): string {
  return env.CLAUDE_CONFIG_DIR || path.join(env.HOME || env.USERPROFILE || os.homedir(), ".claude");
}

/** The values that mark automation. Anything else -- this app's own sessions
 *  included (`@agentclientprotocol/codex-acp`, Claude's `sdk-ts`) -- does not. */
export const AUTOMATED_CODEX_ORIGINATOR = "codex_exec";
export const AUTOMATED_CLAUDE_ENTRYPOINT = "sdk-cli";
