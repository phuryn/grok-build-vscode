import { execFile, spawn } from "node:child_process";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { grokCliNeedsShell } from "./cli-process";
import { runGit } from "./git-run";
import { pathIsInside, pathsEqual } from "./worktree";
import { REVIEW_TASK_MAX } from "./agent-tools";

export const REVIEW_TIMEOUT_MS = 60 * 60_000;
const execFileAsync = promisify(execFile);

function reviewExecutable(cli: string) {
  const shell = grokCliNeedsShell(cli);
  return { file: shell ? `"${cli}"` : cli, shell };
}

export interface ReviewResult {
  answer: string;
  outcome: "finished" | "failed" | "timed_out" | "filtered" | "out_of_usage" | "stopped";
  reason?: string;
  reads: number;
  refusals: string[];
  sessionId?: string;
  model?: string;
  effort?: string;
  instructionsStillLoaded: string[];
}

// Older servers can accept thread/start while silently ignoring isolation.
export async function codexSupportsHelperReview(cli: string, cwd: string, signal?: AbortSignal): Promise<boolean> {
  try {
    const { file, shell } = reviewExecutable(cli);
    const { stdout } = await execFileAsync(file, ["--version"], { cwd, shell, signal, timeout: 5_000, windowsHide: true });
    const version = /^codex-cli (\d+)\.(\d+)\.(\d+)\s*$/.exec(stdout.trim());
    return !!version && (Number(version[1]) > 0 || Number(version[2]) >= 180);
  } catch { return false; }
}

async function reviewRoots(cwd: string, signal?: AbortSignal): Promise<string[]> {
  const git = await runGit(cwd, ["rev-parse", "--absolute-git-dir"], { signal });
  signal?.throwIfAborted();
  const directory = git.ok ? git.stdout.replace(/\r?\n$/, "") : "";
  return path.isAbsolute(directory) ? [cwd, await fs.realpath(directory)] : [cwd];
}

async function reviewPath(roots: string[], file: string): Promise<string> {
  const target = path.resolve(roots[0], file);
  const root = roots.find(root => pathIsInside(target, root));
  const outside = "The path is outside the selected checkout and its Git directory.";
  if (!root) throw new Error(outside);
  const resolved = await fs.realpath(target);
  if (!pathIsInside(resolved, root)) throw new Error(outside);
  return resolved;
}

async function reviewText(roots: string[], file: string, limit: number): Promise<string> {
  const resolved = await reviewPath(roots, file);
  const info = await fs.stat(resolved);
  if (!info.isFile() || info.size > limit) throw new Error(`Choose a regular text file up to ${limit} bytes.`);
  const bytes = await fs.readFile(resolved);
  if (bytes.length > limit || bytes.includes(0)) throw new Error("The file is too large or is binary.");
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
}

export async function readReviewPrompt(cwd: string, file: string): Promise<string> {
  return reviewText(await reviewRoots(await fs.realpath(cwd)), file, REVIEW_TASK_MAX);
}

const readTool = {
  type: "function", name: "read_file", description: "Read a UTF-8 file in this checkout or its own Git directory. Offset is one-based. The result gives the last line number and the next offset if another page exists.",
  inputSchema: { type: "object", properties: {
    path: { type: "string" }, offset: { type: "integer", minimum: 1 }, limit: { type: "integer", minimum: 1, maximum: 1000 },
  }, required: ["path"], additionalProperties: false },
};
const listTool = {
  type: "function", name: "list_dir", description: "List entries, including hidden files, in this checkout or its own Git directory.",
  inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"], additionalProperties: false },
};

function reviewOutcome(turn: { status?: string; error?: { codexErrorInfo?: unknown; message?: string } }): ReviewResult["outcome"] {
  const error = turn.error?.codexErrorInfo;
  if (error === "usageLimitExceeded" || error === "apiKeySpendLimitExceeded" || error === "projectSpendLimitExceeded"
    || error === "organizationSpendLimitExceeded" || error === "sessionBudgetExceeded") return "out_of_usage";
  if (error === "misalignmentPolicyViolation" || error === "cyberPolicy" || error === "bioPolicy" || error === "inferenceHookDenied") return "filtered";
  if (turn.status === "completed") return "finished";
  if (turn.status === "interrupted") return "stopped";
  return "failed";
}

const reviewError = (reason: string): ReviewResult => ({
  answer: "", outcome: "failed", reason, reads: 0, refusals: [], instructionsStillLoaded: [],
});

export async function runCodexHelperReview(options: {
  cli: string;
  cwd: string;
  prompt: string;
  model?: string;
  effort?: string;
  signal: AbortSignal;
  started(sessionId: string): void;
}): Promise<ReviewResult> {
  const { cli, prompt, model, effort, started } = options;
  const cwd = await fs.realpath(options.cwd);
  if (!await codexSupportsHelperReview(cli, cwd, options.signal)) {
    return reviewError("This Codex needs version 0.180.0 or later with isolated tools for review.");
  }
  const deadline = AbortSignal.timeout(REVIEW_TIMEOUT_MS);
  const signal = AbortSignal.any([options.signal, deadline]);
  const result = reviewError("");
  signal.throwIfAborted();
  const roots = await reviewRoots(cwd, signal);
  const { file, shell } = reviewExecutable(cli);
  const child = spawn(file, ["app-server", "--listen", "stdio://", "--disable", "hooks",
    "--disable", "plugins", "--disable", "apps", "--disable", "shell_tool", "--disable", "shell_snapshot",
    "-c", "notify=[]", "-c", "memories.use_memories=false", "-c", "memories.generate_memories=false", "-c", 'web_search="disabled"'], {
    cwd, windowsHide: true, shell,
    stdio: ["pipe", "pipe", "ignore"],
  });
  const lines = createInterface({ input: child.stdout });
  let rpcId = 0;
  let ended = false;
  let finalText = "";
  let errorInfo: unknown;
  let turnId: string | undefined;
  const pending = new Map<number, (reply: any) => void>();
  const stop = new Promise<never>((_, reject) => {
    const fail = (error: unknown) => { ended = true; reject(error); };
    child.once("error", fail);
    child.once("exit", () => fail(new Error("Codex exited before returning the review.")));
    child.stdin.on("error", fail);
    signal.addEventListener("abort", () => fail(signal.reason), { once: true });
  });
  // The provider may exit between requests.
  void stop.catch(() => {});
  const send = (payload: object) => { if (!ended) child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...payload }) + "\n"); };
  const request = async (method: string, params = {}) => {
    const id = ++rpcId;
    const response = new Promise<any>(resolve => pending.set(id, resolve));
    send({ id, method, params });
    const reply = await Promise.race([response, stop]);
    pending.delete(id);
    if (reply.error) throw new Error(reply.error.message || "Codex refused the request.");
    return reply.result;
  };
  let complete!: (turn: any) => void;
  const completion = new Promise<any>(resolve => { complete = resolve; });
  async function toolReply(message: any) {
    const { method, params, id } = message;
    try {
      if (method !== "item/tool/call" || !result.sessionId || params?.threadId !== result.sessionId
        || !turnId || params.turnId !== turnId || params.namespace != null) {
        throw new Error("This review allows only repository reads.");
      }
      const { tool, arguments: args } = params;
      if (typeof args?.path !== "string" || !args.path.trim()) throw new Error("Supply a repository path.");
      let text: string;
      if (tool === readTool.name) {
        const offset = args.offset ?? 1, limit = args.limit ?? 1000;
        if (!Number.isSafeInteger(offset) || offset < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 1000) {
          throw new Error("Supply a positive line offset and a limit of 1 to 1000.");
        }
        const file = await reviewText(roots, args.path, 4 * 1024 * 1024);
        const rows = file ? file.split(/\r?\n/) : [];
        const page = rows.slice(offset - 1, offset - 1 + limit).join("\n");
        if (Buffer.byteLength(page) > 160_000) throw new Error("This page is too large. Request fewer lines.");
        if (page) result.reads++;
        const next = offset + limit <= rows.length ? `next offset: ${offset + limit}` : "end of file";
        text = `${args.path} (${rows.length} lines, ${next})\n${page}`;
      } else if (tool === listTool.name) {
        const entries = await fs.readdir(await reviewPath(roots, args.path), { withFileTypes: true });
        text = entries.map(entry => entry.name + (entry.isDirectory() ? "/" : "")).sort().join("\n");
        if (Buffer.byteLength(text) > 160_000) throw new Error("This directory has too many entries.");
      } else {
        throw new Error("This review allows only repository reads.");
      }
      send({ id, result: { success: true, contentItems: [{ type: "inputText", text }] } });
    } catch (error) {
      const reason = (error as Error).message;
      const requestedPath = typeof params?.arguments?.path === "string" ? ` (${params.arguments.path.slice(0, 2_000)})` : "";
      result.refusals.push(`${params?.tool ?? method}${requestedPath}: ${reason}`);
      if (method === "item/tool/call") {
        send({ id, result: { success: false, contentItems: [{ type: "inputText", text: reason }] } });
      } else {
        send({ id, error: { code: -32601, message: reason } });
      }
    }
  }
  lines.on("line", line => {
    let message: any;
    try { message = JSON.parse(line); } catch { return; }
    if (typeof message?.method !== "string") {
      pending.get(message?.id)?.(message);
      return;
    }
    if (message.id !== undefined) { void toolReply(message); return; }
    const { method, params } = message;
    if (!result.sessionId || params?.threadId !== result.sessionId) return;
    if (method === "turn/started") turnId = params.turn?.id;
    if ((params.turnId ?? params.turn?.id) !== turnId) return;
    if (method === "model/rerouted" && typeof params.toModel === "string") result.model = params.toModel;
    if (method === "error" && !params.willRetry) errorInfo = params.error?.codexErrorInfo;
    if (method === "item/completed" && params.item?.type === "agentMessage"
      && params.item.phase !== "commentary" && typeof params.item.text === "string") finalText = params.item.text;
    if (method === "turn/completed") complete(params.turn);
  });

  try {
    await request("initialize", { clientInfo: { name: "afkpilot", version: "1" }, capabilities: { experimentalApi: true } });
    send({ method: "initialized" });
    const { requirements } = await request("configRequirements/read");
    if (requirements?.additionalDeveloperInstructions) result.instructionsStillLoaded.push("Managed developer instructions");
    if (requirements?.hooks && Object.values(requirements.hooks).some(value => Array.isArray(value) ? value.length : !!value)
      || requirements?.featureRequirements?.hooks === true || requirements?.additionalDeveloperInstructions) {
      throw new Error("Codex managed policy requires hooks or instructions. This review needs an isolated agent.");
    }
    const thread = await request("thread/start", {
      cwd, model, modelProvider: "openai", approvalPolicy: "never", sandbox: "read-only", ephemeral: true, environments: [],
      isolatedDynamicTools: true, baseInstructions: "", developerInstructions: "", dynamicTools: [readTool, listTool],
      config: { model_reasoning_effort: effort ?? "high" },
    });
    if (Array.isArray(thread?.instructionSources)) result.instructionsStillLoaded.push(...thread.instructionSources);
    if (thread?.isolatedDynamicTools !== true || thread?.sandbox?.type !== "readOnly" || thread.approvalPolicy !== "never"
      || !thread.thread?.id || !thread.model || !thread.cwd || !pathsEqual(thread.cwd, cwd)
      || (thread.reasoningEffort !== "high" && thread.reasoningEffort !== "xhigh")
      || !Array.isArray(thread.instructionSources) || thread.instructionSources.length) {
      throw new Error("Codex could not confirm the requested review isolation and effort.");
    }
    result.sessionId = thread.thread.id;
    result.model = thread.model;
    result.effort = thread.reasoningEffort;
    started(thread.thread.id);
    const turnStart = await request("turn/start", { threadId: result.sessionId, input: [{ type: "text", text: prompt, text_elements: [] }] });
    turnId ??= turnStart.turn.id;
    const turn = await Promise.race([completion, stop]);
    result.answer = finalText;
    result.outcome = reviewOutcome(turn.error ? turn : { ...turn, error: errorInfo ? { codexErrorInfo: errorInfo } : undefined });
    result.reason = result.outcome !== "finished" ? turn.error?.message || "Codex did not finish the review."
      : !result.reads ? "The reviewer did not read any file content." : !finalText.trim() ? "The reviewer returned an empty answer." : undefined;
    if (result.outcome === "finished" && result.reason) result.outcome = "failed";
  } catch (error) {
    result.outcome = deadline.aborted ? "timed_out" : options.signal.aborted ? "stopped" : "failed";
    result.reason = deadline.aborted ? "The review timed out after one hour." : (error as Error).message;
    result.answer = finalText;
  } finally {
    lines.close();
    child.stdin.end();
    child.kill();
  }
  return result;
}
