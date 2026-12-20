import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rmdir, unlink, writeFile } from "node:fs/promises";
import * as path from "node:path";
import { AGY_HANDOFF_MARKER, HANDOFF_FOOTER } from "./agy-handoff";
import { buildAgyForkHandoff } from "./agy-fork";
import { claudeConfigDir, claudeProjectDirName } from "./automated-sessions";
import { resolveCodexHome } from "./codex-cli-locator";
import type { AcpProvider } from "./acp-backend";
import type { HostMsg } from "./protocol";
import { isValidSessionId, resolveGrokHome, type SessionMetaOverrides } from "./sessions";
import { readDeepSeekHistory } from "./deepseek-history";
import { deepseekManagedDir, deepseekRuntimePaths } from "./deepseek-managed-installer";

// About 2K English tokens. The native file carries the context beyond this excerpt.
export const INLINE_HANDOFF_CHARS = 8_000;

export type ProviderContinuation = {
  parent: { id: string; title: string }; name: string; file: string; prompt: string; keepSource?: boolean;
};

export function latestContinuationId(overrides: SessionMetaOverrides, id: string): string | undefined {
  const seen = new Set([id]);
  let latest = id;
  for (let next = overrides[latest]?.continuedIn?.id; next; next = overrides[latest]?.continuedIn?.id) {
    if (seen.has(next)) return;
    seen.add(next);
    latest = next;
  }
  if (latest !== id) return latest;
}

export function continuationName(title: string, names: Iterable<string>): string {
  const numbered = /^(.*?) ([2-9]|[1-9]\d+)$/.exec(title.trim());
  const base = numbered?.[1] || title.trim();
  let suffix = numbered ? BigInt(numbered[2]) + 1n : 2n;
  const used = new Set(names);
  while (used.has(`${base} ${suffix}`)) suffix++;
  return `${base} ${suffix}`;
}

/** Preserve original lines unless they contain ciphertext that needs removing. */
export function sliceNativeTranscript(provider: AcpProvider, text: string): string {
  const kept: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let record: any;
    try {
      record = JSON.parse(line);
    } catch {
      // A torn last line (the CLI was mid-write) stays as it is.
      kept.push(line);
      continue;
    }
    if ((provider === "claude" && record?.type === "system" && record.subtype === "compact_boundary")
      || (provider === "codex" && record?.type === "compacted")) kept.length = 0;
    if (provider === "codex" && ["event_msg", "token_count", "token_usage_record"].includes(record?.type)) continue;
    if (provider === "codex" && Array.isArray(record?.payload?.replacement_history)) {
      // An encrypted-only compaction item becomes an empty protocol stub.
      record.payload.replacement_history = record.payload.replacement_history.filter(
        (item: any) => !(item?.type === "compaction" && Object.keys(item).every(key => key === "type" || key === "encrypted_content")),
      );
    }
    const filtered = (provider === "grok" || provider === "codex") && line.includes("encrypted_content");
    kept.push(filtered ? JSON.stringify(record, (key, value) => key === "encrypted_content" ? undefined : value) : line);
  }
  return kept.length ? kept.join("\n") + "\n" : "";
}

async function directories(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries.filter(entry => entry.isDirectory()).map(entry => entry.name).sort().reverse();
}

async function findRecord(
  dir: string, depth: number, matches: (file: string) => boolean,
): Promise<string | undefined> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const file = path.join(dir, entry.name);
    if (entry.isFile() && matches(file)) return file;
    if (entry.isDirectory() && depth > 0) {
      const found = await findRecord(file, depth - 1, matches);
      if (found) return found;
    }
  }
}

type Source = {
  id: string;
  provider: AcpProvider;
  cwd: string;
  deepseekHarness?: "default" | "minimal";
  buffer: readonly HostMsg[];
  recoverWorktree?: boolean;
  previousHandoff?: string;
};

function worktreeTranscriptPath(storage: string, id: string): string {
  if (!isValidSessionId(id)) throw new Error("Invalid conversation id.");
  return path.join(storage, "worktree-history", id + ".md");
}

/** Some agents can only replay in their original cwd. Keep a local handoff for
 *  a managed conversation whose checkout may be removed independently. */
export async function saveWorktreeTranscript(storage: string, id: string, buffer: readonly HostMsg[], provider?: AcpProvider): Promise<void> {
  const file = worktreeTranscriptPath(storage, id);
  const contents = buildAgyForkHandoff(buffer, undefined, { header: "# Earlier conversation\n\n", budget: Infinity, deepseek: provider === "deepseek" })!
    .slice(0, -HANDOFF_FOOTER.length);
  const tmp = file + "." + randomUUID();
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  try {
    await writeFile(tmp, contents, { flag: "wx", mode: 0o600 });
    await rename(tmp, file);
  } finally {
    await unlink(tmp).catch(error => { if (error.code !== "ENOENT") throw error; });
  }
}

export async function removeWorktreeTranscript(storage: string, id: string): Promise<void> {
  await unlink(worktreeTranscriptPath(storage, id)).catch(error => { if (error.code !== "ENOENT") throw error; });
}

async function nativeRecord(source: Source, env: NodeJS.ProcessEnv): Promise<string | undefined> {
  const { id, provider, cwd } = source;
  if (!isValidSessionId(id)) return;
  switch (provider) {
    case "grok": {
      const root = path.join(resolveGrokHome(env), "sessions");
      // Grok has written the cwd both slash-encoded and backslash-encoded; try those before scanning.
      const likely = [encodeURIComponent(cwd), encodeURIComponent(cwd.replace(/\\/g, "/"))];
      for (const folder of new Set([...likely, ...await directories(root)])) {
        const text = await readFile(path.join(root, folder, id, "chat_history.jsonl"), "utf8").catch(() => undefined);
        if (text) return text;
      }
      break;
    }
    case "claude":
      return readFile(path.join(claudeConfigDir(env), "projects", claudeProjectDirName(cwd), id + ".jsonl"), "utf8");
    case "codex": {
      const file = await findRecord(path.join(resolveCodexHome(env), "sessions"), 3,
        file => path.basename(file).startsWith("rollout-") && file.endsWith(`-${id}.jsonl`));
      if (file) return readFile(file, "utf8");
      break;
    }
  }
}

export async function writeContinuationTranscript(storage: string, source: Source, env = process.env): Promise<string> {
  let native: string | undefined;
  let priorMarkdown: string | undefined;
  try {
    const previous = source.previousHandoff && isContinuationTranscript(storage, source.previousHandoff) ? source.previousHandoff : undefined;
    const record = previous ? await readFile(previous, "utf8") : await nativeRecord(source, env);
    if (record) {
      if (source.provider === "deepseek" && previous?.endsWith(".md")) priorMarkdown = record;
      else native = sliceNativeTranscript(source.provider, record);
    }
  } catch { /* unreadable provider record: use the replay buffer */ }
  const header = "# Earlier conversation\n\n";
  const deepseek = source.provider === "deepseek";
  let replay = buildAgyForkHandoff(source.buffer, undefined, { header, budget: Infinity, deepseek })!.slice(0, -HANDOFF_FOOTER.length);
  // Cold reopen already supplied the visible turns. Recovery of a removed
  // checkout may lack that buffer; recover the same visible text directly.
  if (deepseek && !native && !priorMarkdown && replay.trim() === header.trim()) {
    const node = deepseekRuntimePaths(deepseekManagedDir(storage)).node;
    const history = await readDeepSeekHistory(storage, source.deepseekHarness ?? "default", source.id, source.cwd, node);
    if (history) replay = buildAgyForkHandoff(history.frames, undefined, { header, budget: Infinity, deepseek })!.slice(0, -HANDOFF_FOOTER.length);
  }
  const saved = source.recoverWorktree && replay.trim() === header.trim()
    ? await readFile(worktreeTranscriptPath(storage, source.id), "utf8").catch(() => undefined) : undefined;
  const contents = native || priorMarkdown || saved || replay;
  if (source.recoverWorktree && contents.trim() === header.trim()) {
    throw new Error("Could not read the conversation to continue it in the project folder.");
  }
  const dir = path.resolve(storage, "handoffs", randomUUID());
  const file = path.join(dir, native ? "transcript.jsonl" : "transcript.md");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  try {
    await writeFile(file, contents, { mode: 0o600, flag: "wx" });
    if (native && replay.trim() !== header.trim()) {
      await writeFile(path.join(dir, "preview.md"), replay, { mode: 0o600, flag: "wx" });
    }
  } catch (error) {
    await removeContinuationTranscript(storage, file).catch(() => {});
    throw error;
  }
  return file;
}

export function continuationPrompt(buffer: readonly HostMsg[], providerName: string, file: string, destination?: "worktree" | "project"): string {
  const location = destination === "worktree" ? "a new Git worktree" : destination === "project" ? "the project folder" : "the same work tree";
  const header = `${AGY_HANDOFF_MARKER}\nRead the following transcript by ${providerName}: ${file}\n`
    + `You continue in ${location}. `
    + "Use the earlier turns as context for the message that follows.\n\n";
  return buildAgyForkHandoff(buffer, undefined, { header, budget: INLINE_HANDOFF_CHARS, recent: true, deepseek: providerName === "DeepSeek" })!;
}

export function isContinuationTranscript(storage: string, file: string): boolean {
  const relative = path.relative(path.resolve(storage, "handoffs"), file);
  const [folder, name, ...rest] = relative.split(path.sep);
  return !rest.length && /^[a-f0-9-]{36}$/.test(folder) && /^transcript\.(jsonl|md)$/.test(name);
}

export async function readContinuationPreview(storage: string, file: string): Promise<string | undefined> {
  if (!isContinuationTranscript(storage, file)) return;
  const preview = file.endsWith(".md") ? file : path.join(path.dirname(file), "preview.md");
  return readFile(preview, "utf8").catch(() => undefined);
}

export async function removeContinuationTranscript(storage: string, file: string): Promise<void> {
  if (!isContinuationTranscript(storage, file)) return;
  const folder = path.dirname(file);
  await unlink(path.join(folder, "preview.md")).catch(error => { if (error.code !== "ENOENT") throw error; });
  await unlink(file).catch(error => { if (error.code !== "ENOENT") throw error; });
  await rmdir(folder).catch(error => { if (error.code !== "ENOENT") throw error; });
}

export function removeContinuationLinks(overrides: SessionMetaOverrides, ids: readonly string[]): SessionMetaOverrides {
  const gone = new Set(ids);
  const next = { ...overrides };
  for (const id of gone) delete next[id];
  for (const [id, meta] of Object.entries(next)) {
    const fromGone = meta.continuedFrom && gone.has(meta.continuedFrom.id);
    const inGone = meta.continuedIn && gone.has(meta.continuedIn.id);
    if (fromGone || inGone) next[id] = {
      ...meta,
      ...(fromGone ? { continuedFrom: undefined } : {}),
      ...(inGone ? { continuedIn: undefined } : {}),
    };
  }
  return next;
}
