import { execFile, type ChildProcess } from "node:child_process";
import { open, readdir } from "node:fs/promises";
import * as path from "node:path";
import * as zlib from "node:zlib";
import { isAgyHandoff, stripPromptHandoff } from "./agy-handoff";
import { FIRST_PROMPT_EDIT } from "./fork-points";
import type { HostMsg } from "./protocol";
import { isValidSessionId } from "./sessions";
import type { DeepSeekHarness } from "./deepseek-backend";
import { countsAsUserBubble } from "./plan-restore";

const MAX_RECORD_BYTES = 32 * 1024 * 1024;
const MAX_TRANSCRIPT_BYTES = 64 * 1024 * 1024;
const MAX_ZSTD_FRAMES = 32_768;
const DECODE_TIMEOUT_MS = 15_000;
const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);

type ZstdFrame = { bytes: Buffer; torn?: true };

/** dsh appends an independently checksummed frame per write. Node 22's
 * one-shot decoder returns only the first frame of a concatenation. Walk the
 * pinned writer's frame structure and distinguish a torn suffix from damage
 * to a complete frame before asking Node to decode it. */
function zstdFrames(input: Buffer): ZstdFrame[] {
  const frames: ZstdFrame[] = [];
  let at = 0;
  while (at < input.length) {
    if (frames.length >= MAX_ZSTD_FRAMES) throw new Error("Too many session history frames");
    const start = at;
    const magic = input.subarray(at, at + ZSTD_MAGIC.length);
    if (!magic.equals(ZSTD_MAGIC.subarray(0, magic.length))) throw new Error("Invalid Zstandard frame");
    at += ZSTD_MAGIC.length;
    if (at >= input.length) return frames;
    const descriptor = input[at++];
    if (descriptor & 0x18) throw new Error("Invalid Zstandard frame header");
    const singleSegment = (descriptor & 0x20) !== 0;
    const sizeFlag = descriptor >> 6;
    const sizeBytes = sizeFlag === 0 ? Number(singleSegment) : 1 << sizeFlag;
    at += Number(!singleSegment) + [0, 1, 2, 4][descriptor & 3] + sizeBytes;
    if (at > input.length) return frames;
    const torn = () => {
      frames.push({ bytes: input.subarray(start), torn: true });
      return frames;
    };
    for (;;) {
      if (at + 3 > input.length) return torn();
      const block = input.readUIntLE(at, 3);
      at += 3;
      const type = (block >> 1) & 3;
      if (type === 3) throw new Error("Invalid Zstandard block");
      at += type === 1 ? 1 : block >> 3;
      if (at > input.length) return torn();
      if (block & 1) break;
    }
    if (descriptor & 4) at += 4;
    if (at > input.length) return torn();
    frames.push({ bytes: input.subarray(start, at) });
  }
  return frames;
}

// Node 20 is still a supported build/test runtime. The managed dsh Node can
// decode on hosts whose embedded Node predates the public Zstandard API.
type ZstdOptions = { maxOutputLength: number; finishFlush?: number };
type ZstdDecompress = (input: Buffer, options: ZstdOptions, callback: (error: NodeJS.ErrnoException | null, output: Buffer) => void) => void;
const decompressScript = `
const fs = require("node:fs"), z = require("node:zlib");
const input = fs.readFileSync(0);
let offset = 0, remaining = ${MAX_TRANSCRIPT_BYTES};
while (offset < input.length) {
  const length = input.readUInt32LE(offset), torn = input[offset + 4] === 1;
  offset += 5;
  const frame = input.subarray(offset, offset + length);
  offset += length;
  if (remaining <= 0) process.exit(1);
  const options = { maxOutputLength: remaining };
  if (torn) options.finishFlush = z.constants.ZSTD_e_flush;
  let output;
  try { output = z.zstdDecompressSync(frame, options); }
  catch (error) { if (torn && error.code === "Z_BUF_ERROR") break; throw error; }
  remaining -= output.length;
  process.stdout.write(output);
}
`;

async function decompress(input: Buffer, nodePath?: string): Promise<Buffer> {
  const frames = zstdFrames(input);
  const native = (zlib as typeof zlib & { zstdDecompress?: ZstdDecompress }).zstdDecompress;
  if (native) {
    const outputs: Buffer[] = [];
    let remaining = MAX_TRANSCRIPT_BYTES;
    for (const frame of frames) {
      if (remaining <= 0) throw new Error("Session history too large");
      const options: ZstdOptions = { maxOutputLength: remaining };
      if (frame.torn) options.finishFlush = (zlib.constants as typeof zlib.constants & { ZSTD_e_flush: number }).ZSTD_e_flush;
      try {
        const output = await new Promise<Buffer>((resolve, reject) =>
          native(frame.bytes, options, (error, decoded) => error ? reject(error) : resolve(decoded)));
        remaining -= output.length;
        outputs.push(output);
      } catch (error) {
        if (frame.torn && (error as NodeJS.ErrnoException).code === "Z_BUF_ERROR") break;
        throw error;
      }
    }
    return Buffer.concat(outputs, MAX_TRANSCRIPT_BYTES - remaining);
  }
  if (!nodePath) throw new Error("Zstandard unavailable");
  // Pass the already-scanned boundaries to one managed process, so each
  // complete frame is decoded strictly without spawning a process per write.
  const framed = Buffer.concat(frames.flatMap(frame => {
    const prefix = Buffer.alloc(5);
    prefix.writeUInt32LE(frame.bytes.length);
    prefix[4] = Number(frame.torn === true);
    return [prefix, frame.bytes];
  }));
  return new Promise((resolve, reject) => {
    let child: ChildProcess | undefined;
    // execFile's timeout terminates the child, but its callback still waits
    // for the process and stdio to close. History open has its own deadline.
    const timer = setTimeout(() => {
      reject(new Error("Session history decoder timed out"));
      try { child?.kill(); } catch { /* The process may already have exited. */ }
    }, DECODE_TIMEOUT_MS);
    try {
      child = execFile(nodePath, ["-e", decompressScript], {
        encoding: "buffer", maxBuffer: MAX_TRANSCRIPT_BYTES, timeout: DECODE_TIMEOUT_MS, windowsHide: true,
        env: process.platform === "win32" ? { SystemRoot: process.env.SystemRoot } : {},
      }, (error, stdout) => {
        clearTimeout(timer);
        if (error) reject(error);
        else resolve(stdout);
      });
      child.stdin?.on("error", () => {}); // The process may exit before reading all its input.
      child.stdin?.end(framed);
    } catch (error) {
      clearTimeout(timer);
      reject(error);
    }
  });
}

async function readBounded(file: string): Promise<Buffer> {
  const handle = await open(file, "r");
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_RECORD_BYTES) throw new Error("Session history too large");
    const bytes = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    return bytes.subarray(0, offset);
  } finally { await handle.close(); }
}

type JsonObject = Record<string, any>;
function object(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Known non-transcript events at dsh-v0.2.1-rc.5. In particular, compaction
// changes the model's context surface, while the append-only log retains the
// original conversation. Injected user-role context is filtered separately.
const ignoredEvents = new Set([
  "agent-preset/selected", "agent/inbox/spliced", "approval/asked", "approval/decided", "approval/policy",
  "assistant/attempt", "command/done", "command/run", "compaction/end", "compaction/prune", "compaction/start",
  "compaction/summary", "deliverables/presented", "developer/message", "feedback/message-delete",
  "feedback/message-put", "feedback/record", "goal/change", "hook/invoked", "hook/result", "image/offload",
  "job/registered", "job/settled", "llm/retry", "llm/retry-started", "model/selection", "permission/preset",
  "plan/mode", "request/context", "request/header", "sandbox/mode", "schedule/change",
  "session-log-deepseek/delivery-accepted", "session/end-seed", "session/title", "session/title-llm-request",
  "step/end", "step/start", "subagent/catalog", "subagent/descriptor", "subagent/model-selection-policy",
  "system/message", "team/member", "team/message/delivered", "team/message/queued", "team/task", "todo/write",
  "tool-workflow/agent-end", "tool-workflow/agent-start", "tool-workflow/run-end", "tool-workflow/run-start",
  "tool/ptc-dispatch", "tool/ptc-dispatch-start", "web/deepseek-search-llm-request", "working-directory/change",
  "workspace/changes",
]);

function message(value: unknown, role: string): value is JsonObject {
  return object(value) && value.role === role && typeof value.id === "string" && object(value.source)
    && typeof value.source.kind === "string" && Array.isArray(value.content);
}

function validSurface(value: unknown): boolean {
  return value === "append" || (object(value) && value.op === "replace"
    && Number.isSafeInteger(value.startSeq) && Number.isSafeInteger(value.endSeq)
    && value.startSeq >= 0 && value.endSeq >= value.startSeq);
}

function blockText(block: unknown): string | undefined {
  if (!object(block)) throw new Error("Invalid message block");
  if (block.type === "text" || block.type === "reasoning") {
    if (typeof block.text !== "string") throw new Error("Invalid message text");
    return block.text;
  }
  if (block.type === "image") return "[image]";
  if (block.type === "file") return "[file]";
  if (block.type === "tool-call") return;
  throw new Error("Unknown message block");
}

export type DeepSeekHistory = { frames: HostMsg[]; userMessages: number; handoffDelivered: boolean };

/** Project the pinned v4 root log onto the same frames used by live chat.
 * A torn final line is the only malformed JSON row that can be skipped. */
export function parseDeepSeekHistory(text: string, id: string, cwd: string): DeepSeekHistory | undefined {
  try {
    const lines = text.split(/\r?\n/);
    const header = JSON.parse(lines.shift() ?? "");
    const sameCwd = (value: string) => process.platform === "win32"
      ? path.normalize(value).toLowerCase() === path.normalize(cwd).toLowerCase()
      : path.normalize(value) === path.normalize(cwd);
    if (!object(header) || header.type !== "session" || header.version !== 4 || header.id !== id
      || header.delegationDepth !== 0 || header.isSeeded !== false || header.origin === "subagent"
      || !Number.isSafeInteger(header.createdAt) || header.createdAt < 0 || typeof header.cwd !== "string" || !sameCwd(header.cwd)) return;
    if (lines.length === 1 && lines[0] === "") return { frames: [], userMessages: 0, handoffDelivered: false };
    const frames: HostMsg[] = [];
    let userMessages = 0, handoffDelivered = false;
    let turn: number | undefined, started = false, replyId: string | undefined, hasReply = false;
    const calls = new Map<string, string>();
    let launches = new Set<string>();
    const settled = new Set<string>();
    const completedLaunchTurns: { frame: Extract<HostMsg, { type: "agentEnd" }>; children: Set<string> }[] = [];
    const start = () => {
      if (!started) { frames.push({ type: "agentStart" }); started = true; }
    };
    const end = (completed: boolean, timestampMs?: number) => {
      if (started) {
        const frame: Extract<HostMsg, { type: "agentEnd" }> = {
          type: "agentEnd", timestampMs, ...(completed && replyId ? { forkPoint: replyId } : {}),
        };
        frames.push(frame);
        if (completed && launches.size) completedLaunchTurns.push({ frame, children: launches });
        if (completed && replyId) hasReply = true;
      }
      started = false;
      turn = undefined;
      replyId = undefined;
      launches = new Set();
    };
    for (let seq = 0; seq < lines.length; seq++) {
      const line = lines[seq];
      if (!line && seq === lines.length - 1) break;
      let event: unknown;
      try { event = JSON.parse(line); }
      catch {
        if (seq === lines.length - 1) break;
        return;
      }
      if (!object(event) || event.seq !== seq || !Number.isSafeInteger(event.time) || event.time < 0
        || typeof event.type !== "string" || !object(event.data)) return;
      const data = event.data;
      switch (event.type) {
        case "turn/start":
          if (!Number.isSafeInteger(data.turn) || turn !== undefined) return;
          turn = data.turn;
          break;
        case "turn/end":
          if (turn === undefined || data.turn !== turn || !object(data.reason) || typeof data.reason.kind !== "string") return;
          end(data.reason.kind === "completed", event.time);
          break;
        case "user/message": {
          if (!message(data, "user") || !validSurface(event.surfaceOp)) return;
          if (data.source.kind === "subagent-settled" && typeof data.source.senderSessionId === "string")
            settled.add(data.source.senderSessionId);
          if (data.source.kind !== "user" || event.surfaceOp !== "append") break;
          const texts: string[] = [];
          let images = 0;
          for (const block of data.content) {
            const value = blockText(block);
            if (block.type === "image") { images++; continue; }
            if (value !== undefined) texts.push(value);
          }
          let body = texts.join("\n");
          if (isAgyHandoff(body)) {
            handoffDelivered = true;
            body = stripPromptHandoff(body);
          }
          // dsh stores an inline image as an attachment reference. Reuse the
          // existing replay placeholders, and avoid duplicating AFK's tags.
          const tags = body.match(/^\[Image #\d+\](?: \(.*\))?$/gm)?.length ?? 0;
          for (let index = tags + 1; index <= images; index++) body += `\n[Image #${index}]`;
          if (!body.trim() || !countsAsUserBubble(body)) break;
          const forkBefore = !userMessages ? FIRST_PROMPT_EDIT : hasReply ? `deepseek-edit-${seq}` : undefined;
          frames.push({ type: "userMessageChunk", text: body, startsMessage: true, timestampMs: event.time, forkBefore });
          userMessages++;
          break;
        }
        case "assistant/message": {
          if (!message(data.message, "assistant") || !validSurface(event.surfaceOp)) return;
          if (event.surfaceOp !== "append") break;
          start();
          for (const block of data.message.content) {
            const value = blockText(block);
            if (!value) continue;
            if (block.type === "reasoning") frames.push({ type: "thoughtChunk", text: value });
            else {
              if (value.trim()) replyId ??= `deepseek-reply-${seq}`;
              frames.push({ type: "messageChunk", text: value, messageId: replyId });
            }
          }
          break;
        }
        case "tool/call": {
          if (typeof data.callId !== "string" || typeof data.name !== "string" || typeof data.arguments !== "string") return;
          start();
          let rawInput: unknown = data.arguments;
          try { rawInput = JSON.parse(data.arguments); } catch { /* ACP preserves malformed model arguments. */ }
          calls.set(data.callId, data.name);
          frames.push({ type: "toolCall", call: { toolCallId: data.callId, title: data.name, kind: "other", status: "in_progress", rawInput } });
          break;
        }
        case "tool/result": {
          const result = data.message;
          if (!message(result, "tool") || typeof result.toolCallId !== "string" || !validSurface(event.surfaceOp)) return;
          if (event.surfaceOp !== "append" || !calls.has(result.toolCallId)) break;
          const content = result.content.flatMap((block: unknown) => {
            const value = blockText(block);
            return value === undefined ? [] : [{ type: "content", content: { type: "text", text: value } }];
          });
          if (calls.get(result.toolCallId) === "subagent" && result.isError !== true) {
            const receipt = /^started subagent\s+([a-z0-9-]+)\s*$/i.exec(
              content.map((block: { content: { text: string } }) => block.content.text).join(""));
            if (receipt) launches.add(receipt[1]);
          }
          frames.push({ type: "toolCallUpdate", call: { toolCallId: result.toolCallId, status: result.isError === true ? "failed" : "completed", content } });
          calls.delete(result.toolCallId);
          break;
        }
        default:
          if (!ignoredEvents.has(event.type) && event.ignorable !== true) return;
      }
    }
    // A turn interrupted by a crash has no normal settlement or fork point.
    end(false);
    // dsh can finish a root turn while a child is still working. A later
    // root inbox notification identifies the settled child without reading its
    // session. Only an affirmative settlement for every launch in a normally
    // completed turn carries the existing turn-scoped card completion signal.
    for (const { frame, children } of completedLaunchTurns) {
      if ([...children].every(child => settled.has(child))) frame.deepseekSubagentsSettled = true;
    }
    // A header or metadata-only log has no transcript to restore.
    if (!frames.some(frame => frame.type === "userMessageChunk" || frame.type === "messageChunk" || frame.type === "toolCall")) return;
    return { frames, userMessages, handoffDelivered };
  } catch { return undefined; }
}

/** Look only two levels deep, at the exact requested root session id, in its
 * own harness. A child or a mismatched project header cannot supply its history. */
export async function readDeepSeekHistory(
  storage: string, harness: DeepSeekHarness, id: string, cwd: string, nodePath?: string,
): Promise<DeepSeekHistory | undefined> {
  if (!isValidSessionId(id)) return;
  const root = path.join(storage, "deepseek-home", harness, "sessions");
  try {
    for (const project of await readdir(root, { withFileTypes: true })) {
      if (!project.isDirectory()) continue;
      const projectDir = path.join(root, project.name);
      const sessions = await readdir(projectDir, { withFileTypes: true }).catch(() => []);
      if (!sessions.some(entry => entry.isDirectory() && entry.name === id)) continue;
      const dir = path.join(projectDir, id);
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
      const names = harness === "minimal" ? ["session.v4.jsonl", "session.v4.jsonl.zstd"] : ["session.v4.jsonl.zstd", "session.v4.jsonl"];
      for (const name of names) {
        if (!entries.some(entry => entry.isFile() && entry.name === name)) continue;
        const bytes = await readBounded(path.join(dir, name));
        const plain = name.endsWith(".zstd") ? await decompress(bytes, nodePath) : bytes;
        const history = parseDeepSeekHistory(plain.toString("utf8"), id, cwd);
        if (history) return history;
      }
    }
  } catch { /* No recoverable transcript. The host shows its existing notice. */ }
}
