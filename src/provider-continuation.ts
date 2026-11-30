import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import * as path from "node:path";
import * as zlib from "node:zlib";
import { AGY_HANDOFF_MARKER, HANDOFF_FOOTER } from "./agy-handoff";
import { buildAgyForkHandoff } from "./agy-fork";
import { claudeConfigDir, claudeProjectDirName } from "./automated-sessions";
import { resolveCodexHome } from "./codex-cli-locator";
import type { AcpProvider } from "./acp-backend";
import type { HostMsg } from "./protocol";
import { isValidSessionId, resolveGrokHome, type SessionMetaOverrides } from "./sessions";

// About 2K English tokens. The native file carries the context beyond this excerpt.
export const INLINE_HANDOFF_CHARS = 8_000;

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
};

async function nativeRecord(storage: string, source: Source, env: NodeJS.ProcessEnv): Promise<string | undefined> {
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
    case "deepseek": {
      const decompress = (zlib as typeof zlib & { zstdDecompressSync?: (input: Buffer) => Buffer }).zstdDecompressSync;
      if (!decompress) break;
      const root = path.join(storage, "deepseek-home", source.deepseekHarness ?? "default", "sessions");
      const file = await findRecord(root, 8, file => path.basename(file) === "session.v4.jsonl.zstd"
        && path.relative(root, file).split(path.sep).includes(id));
      if (file) return decompress(await readFile(file)).toString("utf8");
      break;
    }
  }
}

export async function writeContinuationTranscript(storage: string, source: Source, env = process.env): Promise<string> {
  let native: string | undefined;
  try {
    const record = await nativeRecord(storage, source, env);
    if (record) native = sliceNativeTranscript(source.provider, record);
  } catch { /* unreadable provider record: use the replay buffer */ }
  const dir = path.resolve(storage, "handoffs", randomUUID());
  const file = path.join(dir, native ? "transcript.jsonl" : "transcript.md");
  const header = "# Earlier conversation\n\n";
  const contents = native || buildAgyForkHandoff(source.buffer, undefined, { header, budget: Infinity })!
    .slice(0, -HANDOFF_FOOTER.length);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  try {
    await writeFile(file, contents, { mode: 0o600, flag: "wx" });
  } catch (error) {
    await removeContinuationTranscript(storage, file).catch(() => {});
    throw error;
  }
  return file;
}

export function continuationPrompt(buffer: readonly HostMsg[], providerName: string, file: string): string {
  const header = `${AGY_HANDOFF_MARKER}\nRead the following transcript by ${providerName}: ${file}\n`
    + "You continue in the same work tree. Use the earlier turns as context for the message that follows.\n\n";
  return buildAgyForkHandoff(buffer, undefined, { header, budget: INLINE_HANDOFF_CHARS, recent: true })!;
}

export async function removeContinuationTranscript(storage: string, file: string): Promise<void> {
  const relative = path.relative(path.resolve(storage, "handoffs"), file);
  const [folder, name, ...rest] = relative.split(path.sep);
  if (rest.length || !/^[a-f0-9-]{36}$/.test(folder) || !/^transcript\.(jsonl|md)$/.test(name)) return;
  await unlink(file).catch(error => { if (error.code !== "ENOENT") throw error; });
  await rmdir(path.dirname(file)).catch(error => { if (error.code !== "ENOENT") throw error; });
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
