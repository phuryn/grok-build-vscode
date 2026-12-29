import * as fs from "node:fs/promises";
import * as path from "node:path";
import { tmpdir } from "node:os";
import * as zlib from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseDeepSeekHistory, readDeepSeekHistory } from "../src/deepseek-history";
import { AGY_HANDOFF_MARKER, HANDOFF_FOOTER } from "../src/agy-handoff";
import { buildAgyForkHandoff } from "../src/agy-fork";
import { FIRST_PROMPT_EDIT } from "../src/fork-points";
import { bootWebview, dispatch } from "./webview-harness";
import type { HostMsg } from "../src/protocol";

// CI's Node 20 has no Zstandard API. Run the exact managed-Node decoder in
// the bundled Electron runtime's Node mode there. On a newer Node the same
// test uses the host-native API. The only test substitution is the executable
// and its required launch flag; bytes, decoding, parser and renderer are real.
const hungDecoder = vi.hoisted(() => ({ started: undefined as (() => void) | undefined, kill: vi.fn() }));
vi.mock("node:child_process", async importOriginal => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return {
    ...actual,
    execFile: (file: string, args: string[], options: any, callback: any) => {
      if (file === "hung-decoder") {
        hungDecoder.started?.();
        return { kill: hungDecoder.kill, stdin: { on: vi.fn(), end: vi.fn() } };
      }
      return actual.execFile(file, args, {
        ...options, timeout: 45_000, env: { ...options.env, ELECTRON_RUN_AS_NODE: "1" },
      }, callback);
    },
  };
});

const fixtures = path.join(__dirname, "fixtures");
const minimal = path.join(fixtures, "deepseek-minimal.v4.jsonl");
const standard = path.join(fixtures, "deepseek-default.v4.jsonl.zstd");
const hasNativeZstd = typeof (zlib as any).zstdDecompress === "function";
let runtime: string | undefined;
try { runtime = require("electron"); } catch { /* Optional Electron download. */ }
const canReadZstd = hasNativeZstd || !!runtime;
const cwd = "/fixture";
let storage: string;
let plain: string;
const logFile = (harness: string, id: string, name: string) =>
  path.join(storage, "deepseek-home", harness, "sessions", "--fixture--", id, name);

async function put(file: string, contents: string | Buffer) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, contents);
}

// On Windows the full suite's process contention gave Electron (the test
// stand-in for the much smaller managed Node executable) a 14.5s successful
// decode and then a >15s launch. Allow 45s for that substitute alone and
// freeze the host clock while checking decoded bytes. The separate hung-child
// test advances the real production deadline and asserts termination.
async function readDefault() {
  if (!hasNativeZstd) vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try { return await readDeepSeekHistory(storage, "default", "synthetic-default", cwd, runtime); }
  finally { if (!hasNativeZstd) vi.useRealTimers(); }
}

function render(frames: HostMsg[], remote = false) {
  const h = bootWebview({ remote, vscode: !remote });
  dispatch(h.window, { type: "providerState", providers: [{ id: "deepseek", connected: true }] });
  dispatch(h.window, { type: "session", sessionId: "restored", provider: "deepseek", models: [] });
  dispatch(h.window, { type: "sessionName", sessionId: "restored", name: "Synthetic chat", cwd, turnForkSupported: true });
  dispatch(h.window, { type: "historyReplay", active: true });
  dispatch(h.window, { type: "historyBatch", messages: frames });
  dispatch(h.window, { type: "historyReplay", active: false });
  return h;
}

beforeEach(async () => {
  storage = await fs.mkdtemp(path.join(tmpdir(), "deepseek-replay-"));
  plain = await fs.readFile(minimal, "utf8");
});
afterEach(async () => { await fs.rm(storage, { force: true, recursive: true }); });

describe("DeepSeek v4 transcript projection", () => {
  it("reads a real Minimal log, with prompts, reasoning, reply, and ordinary tool frames", async () => {
    await put(logFile("minimal", "synthetic-minimal", "session.v4.jsonl"), plain);
    const history = await readDeepSeekHistory(storage, "minimal", "synthetic-minimal", cwd);
    expect(history?.frames.find(frame => frame.type === "agentEnd")).toMatchObject({ timestampMs: 1700000012000 });
    expect(history?.userMessages).toBe(1);
    expect(history?.frames).toContainEqual(expect.objectContaining({
      type: "userMessageChunk", text: "SYNTHETIC_ROOT: print output and delegate if available.", forkBefore: FIRST_PROMPT_EDIT,
    }));
    expect(history?.frames).toContainEqual({ type: "thoughtChunk", text: "Synthetic reasoning." });
    expect(history?.frames).toContainEqual({ type: "toolCall", call: {
      toolCallId: "fixture-shell", title: "pwsh", kind: "other", status: "in_progress",
      rawInput: { command: "Write-Output 'SYNTHETIC_OUTPUT'", description: "Print fixture output" },
    } });
    expect(history?.frames).toContainEqual({ type: "toolCallUpdate", call: {
      toolCallId: "fixture-shell", status: "completed", content: [{ type: "content", content: { type: "text", text: "SYNTHETIC_OUTPUT" } }],
    } });
    const h = render(history!.frames);
    try {
      expect(h.doc.querySelector(".msg.user .body")?.textContent).toContain("SYNTHETIC_ROOT");
      expect(h.doc.querySelector(".msg.agent .body")?.textContent).toContain("Synthetic reply.");
      expect(h.doc.querySelector(".msg.user .msg-fork-btn")?.getAttribute("data-message-id")).toBe(FIRST_PROMPT_EDIT);
      expect(h.doc.querySelectorAll(".msg.agent .msg-fork-btn")).toHaveLength(1);
      expect(h.doc.body.textContent).not.toContain("Synthetic injected context.");
    } finally { h.window.close(); }
    const handoff = buildAgyForkHandoff(history!.frames, undefined, { deepseek: true });
    expect(handoff).toContain("Ran a command (finished):");
    expect(handoff).toContain("SYNTHETIC_OUTPUT");
  });

  it.runIf(canReadZstd)("renders Default's concatenated Zstandard frames and its confirmed root launch on the phone", async () => {
    await put(logFile("default", "synthetic-default", "session.v4.jsonl.zstd"), await fs.readFile(standard));
    const history = await readDefault();
    expect(history?.userMessages).toBe(1);
    expect(history?.frames.filter(frame => frame.type === "messageChunk")).toHaveLength(2);
    expect(history?.frames.filter(frame => frame.type === "agentEnd" && frame.deepseekSubagentsSettled)).toHaveLength(1);
    const h = render(history!.frames, true);
    try {
      expect(h.doc.querySelectorAll(".msg.user")).toHaveLength(1);
      expect(h.doc.querySelectorAll(".msg.agent .msg-fork-btn")).toHaveLength(2);
      const card = h.doc.querySelector(".subagent-card")!;
      expect(card.querySelector(".subagent-title")?.textContent).toBe("Synthetic child task");
      expect(card.querySelector(".subagent-status")?.textContent).toBe("finished");
      expect(card.querySelector(".subagent-result")?.textContent).toBe("");
      expect(h.doc.body.textContent).not.toContain("Synthetic child reply.");
    } finally { h.window.close(); }
  }, 60_000);

  it.runIf(canReadZstd)("keeps a launch started when a torn Default log lacks the later settlement", async () => {
    const bytes = await fs.readFile(standard);
    // The test fixture stores each event as a separately checksummed frame.
    // Cut at the fifth-to-last frame's magic, then retain a torn frame prefix.
    const magic = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
    const offsets: number[] = [];
    for (let at = bytes.indexOf(magic); at >= 0; at = bytes.indexOf(magic, at + magic.length)) offsets.push(at);
    const cut = offsets[offsets.length - 5];
    await put(logFile("default", "synthetic-default", "session.v4.jsonl.zstd"), bytes.subarray(0, cut + 5));
    const history = await readDefault();
    expect(history?.frames.some(frame => frame.type === "toolCallUpdate" && frame.call.toolCallId === "fixture-child")).toBe(true);
    expect(history?.frames.some(frame => frame.type === "agentEnd" && frame.deepseekSubagentsSettled)).toBe(false);
    const h = render(history!.frames);
    try { expect(h.doc.querySelector(".subagent-status")?.textContent).toBe("started"); }
    finally { h.window.close(); }
  }, 60_000);

  it.runIf(canReadZstd)("declines a compressed record with a corrupt checksum", async () => {
    const bytes = await fs.readFile(standard);
    bytes[bytes.length - 1] ^= 0xff;
    await put(logFile("default", "synthetic-default", "session.v4.jsonl.zstd"), bytes);
    expect(await readDefault()).toBeUndefined();
  }, 60_000);

  it.runIf(!hasNativeZstd)("declines a compressed record if the managed decoder is unavailable", async () => {
    await put(logFile("default", "synthetic-default", "session.v4.jsonl.zstd"), await fs.readFile(standard));
    expect(await readDeepSeekHistory(storage, "default", "synthetic-default", cwd, path.join(storage, "missing-node"))).toBeUndefined();
  });

  it.runIf(!hasNativeZstd)("bounds history loading even when a terminated managed decoder never closes", async () => {
    await put(logFile("default", "synthetic-default", "session.v4.jsonl.zstd"), await fs.readFile(standard));
    vi.useFakeTimers();
    try {
      const started = new Promise<void>(resolve => { hungDecoder.started = resolve; });
      let settled = false;
      let value: unknown;
      void readDeepSeekHistory(storage, "default", "synthetic-default", cwd, "hung-decoder").then(history => {
        settled = true;
        value = history;
      });
      await started;
      await vi.advanceTimersByTimeAsync(15_000);
      expect(settled).toBe(true);
      expect(value).toBeUndefined();
      expect(hungDecoder.kill).toHaveBeenCalledOnce();
    } finally {
      hungDecoder.started = undefined;
      hungDecoder.kill.mockClear();
      vi.useRealTimers();
    }
  });

  it("declines an oversized input before reading it", async () => {
    const file = logFile("minimal", "synthetic-minimal", "session.v4.jsonl");
    await put(file, plain);
    await fs.truncate(file, 32 * 1024 * 1024 + 1);
    expect(await readDeepSeekHistory(storage, "minimal", "synthetic-minimal", cwd)).toBeUndefined();
  });

  it.each(["missing", "corrupt", "torn-header", "unknown-version", "child", "wrong-cwd", "unknown-event"] as const)(
    "declines %s history", async kind => {
      const id = "synthetic-minimal";
      const records = plain.trimEnd().split("\n").map(line => JSON.parse(line));
      let contents = plain;
      if (kind === "corrupt") contents = plain.replace(/\n[^\n]+\n/, "\ninvalid\n");
      if (kind === "torn-header") contents = '{"type":"sess';
      if (kind === "unknown-version") { records[0].version = 5; contents = records.map(value => JSON.stringify(value)).join("\n"); }
      if (kind === "child") { records[0].delegationDepth = 1; contents = records.map(value => JSON.stringify(value)).join("\n"); }
      if (kind === "wrong-cwd") { records[0].cwd = "/other"; contents = records.map(value => JSON.stringify(value)).join("\n"); }
      if (kind === "unknown-event") { records[1].type = "future/required"; contents = records.map(value => JSON.stringify(value)).join("\n"); }
      if (kind !== "missing") await put(logFile("minimal", id, "session.v4.jsonl"), contents);
      expect(await readDeepSeekHistory(storage, "minimal", id, cwd)).toBeUndefined();
    },
  );

  it("restores fully parsed rows before a torn final line but does not offer a made-up settled reply", () => {
    const truncated = plain.trimEnd().split("\n").slice(0, -1).join("\n") + '\n{"type":"turn/end"';
    const history = parseDeepSeekHistory(truncated, "synthetic-minimal", cwd);
    expect(history?.frames.some(frame => frame.type === "messageChunk")).toBe(true);
    expect(history?.frames.some(frame => frame.type === "agentEnd" && frame.forkPoint)).toBe(false);
    expect(history?.frames.at(-1)).toEqual({ type: "agentEnd" });
  });

  it("keeps image placeholders and removes the private handoff even if dsh joined both text blocks", () => {
    const records = plain.trimEnd().split("\n").map(line => JSON.parse(line));
    const user = records.find(event => event.type === "user/message" && event.data.source.kind === "user");
    user.data.content = [
      { type: "text", text: AGY_HANDOFF_MARKER + "\nUser: earlier private prompt\n" + HANDOFF_FOOTER + "\n\nEdited question" },
      { type: "image", attachment: { data: "PRIVATE_IMAGE_BYTES" } },
    ];
    const history = parseDeepSeekHistory(records.map(value => JSON.stringify(value)).join("\n"), "synthetic-minimal", cwd)!;
    expect(history.handoffDelivered).toBe(true);
    expect(history.frames.find(frame => frame.type === "userMessageChunk")).toMatchObject({ text: "Edited question\n[Image #1]" });
    expect(JSON.stringify(history.frames)).not.toContain("PRIVATE_IMAGE_BYTES");
    const fork = buildAgyForkHandoff(history.frames, undefined, { deepseek: true })!;
    expect(fork.match(/\[AFK Pilot: earlier conversation\]/g)).toHaveLength(1);
    expect(fork).not.toContain("earlier private prompt");
    expect(fork).toContain("Edited question\n[image]");
  });

  it("keeps earlier visible turns across compaction and skips the synthetic summary", () => {
    const records = plain.trimEnd().split("\n").map(line => JSON.parse(line));
    const original = records.find(event => event.type === "user/message" && event.data.source.kind === "user");
    const source = { ...original, seq: records.length - 1, surfaceOp: { op: "replace", startSeq: original.seq, endSeq: original.seq },
      data: { ...original.data, source: { kind: "compaction" }, content: [{ type: "text", text: "Synthetic compaction summary." }] } };
    const history = parseDeepSeekHistory([...records, source].map(value => JSON.stringify(value)).join("\n"), "synthetic-minimal", cwd)!;
    expect(history.userMessages).toBe(1);
    expect(JSON.stringify(history.frames)).not.toContain("Synthetic compaction summary.");
  });

  it("does not read a child session or another harness when the root is absent", async () => {
    await put(logFile("minimal", "synthetic-minimal", "session.v4.jsonl"), plain);
    await put(path.join(path.dirname(logFile("default", "synthetic-minimal", "session.v4.jsonl")), "child", "session.v4.jsonl"), plain);
    expect(await readDeepSeekHistory(storage, "default", "synthetic-minimal", cwd, runtime)).toBeUndefined();
    expect(await readDeepSeekHistory(storage, "minimal", "../synthetic-minimal", cwd)).toBeUndefined();
  });
});
