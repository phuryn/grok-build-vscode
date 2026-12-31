import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { compileFunction, constants as vmConstants } from "node:vm";
import type { SessionMessage } from "@anthropic-ai/claude-agent-sdk";
import type { AcpClient as AdapterClient, ToolUseCache } from "@agentclientprotocol/claude-agent-acp/dist/acp-agent.js";
import packageManifest from "../package.json";
import { grokCliNeedsShell } from "./cli-process";
import type { PromptContentBlock } from "./acp";
import { acpForkRequest, normalizeSessionInfoUpdate } from "./acp-backend";
import type {
  AcpBackend,
  BackendConfigState,
  BackendSessionListEntry,
  BackendSessionListResult,
  BackendSpawnOptions,
  BackendSpawnSpec,
  BackendUpdate,
  ChildHistoryReplay,
  DelegatedWorkKind,
} from "./acp-backend";
import { adapterContextOccupancy } from "./acp-dispatch";
import { ClaudeWorkflows } from "./claude-workflows";
import { claudeConfigDir, claudeProjectDirName } from "./automated-sessions";
import { compactCeiling } from "./auto-compact";
import { claudeUsageWindows, type SubscriptionWindow } from "./subscription-usage";

/** A usage read starts its own short Claude CLI process (about 10 s, no model
 *  call, measured 2026-11-22), so it is pulled only when the meter's popup opens,
 *  and at most this often per conversation. */
export const CLAUDE_USAGE_MIN_INTERVAL_MS = 5 * 60_000;
const CLAUDE_USAGE_TIMEOUT_MS = 30_000;

type ClaudeSdk = typeof import("@anthropic-ai/claude-agent-sdk");

/** Match the bundled SDK's project keys without loading it or enumerating
 * projects. A named project can also have history under its original key. */
async function hasClaudeChildren(sessionId: string, cwd: string): Promise<boolean> {
  if (!/^[\w-]+$/.test(sessionId)) return false;
  const projects = path.join(claudeConfigDir(), "projects");
  const hasChildren = async (project: string) => {
    try { return (await fs.promises.stat(path.join(projects, project, sessionId, "subagents"))).isDirectory(); }
    catch { return false; }
  };
  const named = process.env.CLAUDE_CONFIG_DIR && process.env.CLAUDE_CODE_PROJECT_DIR_NAME;
  if (named && /^[\w-]{1,64}$/.test(named) && await hasChildren(named)) return true;
  const real = await fs.promises.realpath(cwd).catch(() => path.resolve(cwd));
  const dir = process.platform === "darwin" ? real.normalize("NFC") : real;
  const key = claudeProjectDirName(dir);
  if (key.length <= 200) return hasChildren(key);
  // The SDK shortens long folder names and appends the cwd's base-36 hash.
  let hash = 0;
  for (let i = 0; i < dir.length; i++) hash = (31 * hash + dir.charCodeAt(i)) | 0;
  return hasChildren(key.slice(0, 200) + "-" + Math.abs(hash).toString(36));
}

/** Ask Claude Code for every account window, without a prompt or a saved
 *  session: the prompt stream never yields, `persistSession: false` writes no
 *  transcript, and `settingSources: []` runs none of the user's hooks. The CLI
 *  uses the conversation's executable and original host environment so it
 *  reads the same account. */
export async function readClaudeAccountUsage(sdk: ClaudeSdk, cliPath: string, env: NodeJS.ProcessEnv,
  timeoutMs = CLAUDE_USAGE_TIMEOUT_MS): Promise<unknown> {
  // One fixed folder, never removed: the CLI can still hold it when close()
  // returns, and a per-read temp folder was left behind locked (probe, 2026-11-22).
  const cwd = path.join(os.tmpdir(), "afk-claude-usage");
  await fs.promises.mkdir(cwd, { recursive: true });
  let release!: () => void;
  const idle = new Promise<void>((resolve) => { release = resolve; });
  async function* prompt(): AsyncGenerator<never> { await idle; }
  const stringEnv: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) if (typeof value === "string") stringEnv[key] = value;
  delete stringEnv.ELECTRON_RUN_AS_NODE;
  const q = sdk.query({ prompt: prompt(), options: {
    cwd, pathToClaudeCodeExecutable: cliPath, env: stringEnv, persistSession: false, settingSources: [],
  } });
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET(),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("usage read timed out")), timeoutMs); }),
    ]);
  } finally {
    clearTimeout(timer);
    release();
    try { q.close(); } catch { /* already gone */ }
  }
}

const CLAUDE_COMPACT_RESERVE = 33_000;
const CLAUDE_COMPACT_WINDOW = "CLAUDE_CODE_AUTO_COMPACT_WINDOW";

function claudeCompactWindow(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value !== "string") return NaN;
  const match = /^([\d.]+)\s*([km]?)$/i.exec(value.trim());
  if (!match) return NaN;
  const scale = match[2].toLowerCase() === "m" ? 1_000_000 : match[2] ? 1_000 : 1;
  return Number(match[1]) * scale;
}

function claudeCompactionSettings(cwd: string, env: NodeJS.ProcessEnv) {
  const home = env.CLAUDE_CONFIG_DIR || path.join(env.HOME || env.USERPROFILE || os.homedir(), ".claude");
  let disabled = false;
  let window = claudeCompactWindow(env[CLAUDE_COMPACT_WINDOW]);
  if (!(window > CLAUDE_COMPACT_RESERVE)) window = Infinity;
  const envDisables = (values: NodeJS.ProcessEnv) =>
    [values.DISABLE_COMPACT, values.DISABLE_AUTO_COMPACT].some(value => /^(1|true|on|yes)$/i.test(String(value)));
  for (const file of [path.join(home, "settings.json"), path.join(cwd, ".claude", "settings.json"),
    path.join(cwd, ".claude", "settings.local.json")]) {
    try {
      if (fs.statSync(file).size > 256 * 1024) continue;
      const settings = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
      disabled ||= settings.autoCompactEnabled === false || envDisables(settings.env ?? {});
      const configured = claudeCompactWindow(settings.env?.[CLAUDE_COMPACT_WINDOW] ?? settings.autoCompactWindow);
      if (configured > CLAUDE_COMPACT_RESERVE) window = Math.min(window, configured);
    } catch { /* Claude reads settings itself, including managed settings. */ }
  }
  return { disabled: disabled || envDisables(env), window };
}

export const CLAUDE_ACP_ADAPTER_PACKAGE = "@agentclientprotocol/claude-agent-acp";
export const CLAUDE_ACP_ADAPTER_VERSION = packageManifest.dependencies[CLAUDE_ACP_ADAPTER_PACKAGE];

/** The Claude Code CLI version this release is built and tested against.
 *
 *  Codex has had `CODEX_MANAGED_VERSION` all along, and Claude had nothing —
 *  so the Settings row offered to update Claude forever, including seconds
 *  after an update had just reported success. "We cannot know what is current"
 *  was true of the wire and false of the product: we know which version we
 *  built against, which is the same thing the Codex pin claims.
 *
 *  There is no managed installer behind this the way there is for Codex; it
 *  is a comparison point, nothing more. Bump it when a release is validated
 *  against a newer CLI. Falling behind Anthropic's latest is the safe
 *  direction — it means we stop offering, not that we offer wrongly. */
export const CLAUDE_PINNED_CLI_VERSION = "2.1.358";

const PERMISSION_TITLE_LIMIT = 80;

export function resolveClaudeAgentAcpAdapter(
  resolvePath: (specifier: string) => string = require.resolve,
  readFile: (file: string) => string = (file) => fs.readFileSync(file, "utf8"),
): string {
  // The package exports no CJS main — require.resolve(package) throws
  // ERR_PACKAGE_PATH_NOT_EXPORTED. package.json is exported via "./*".
  const manifestPath = resolvePath(`${CLAUDE_ACP_ADAPTER_PACKAGE}/package.json`);
  let bin: unknown;
  try {
    const manifest = JSON.parse(readFile(manifestPath)) as { bin?: string | Record<string, string> };
    bin = typeof manifest.bin === "string" ? manifest.bin : manifest.bin?.["claude-agent-acp"];
  } catch {
    bin = undefined;
  }
  if (typeof bin !== "string" || !bin.trim()) {
    throw new Error(`${CLAUDE_ACP_ADAPTER_PACKAGE} does not declare a claude-agent-acp bin entry.`);
  }
  return path.join(path.dirname(manifestPath), bin);
}

function optionId(option: any): string | undefined {
  const value = option?.id ?? option?.configId;
  return typeof value === "string" ? value : undefined;
}

function optionValue(option: any): unknown {
  return option?.currentValue ?? option?.value;
}

function selectOptions(option: any): any[] {
  return Array.isArray(option?.options) ? option.options : [];
}

/** The picker shows the DESCRIPTION's lead when it is a fuller spelling of the
 *  name (`modelPickerLabel`) — which is how Codex's rows read "6 Astra" rather
 *  than "GPT-6". Claude's Opus row breaks that: measured 2026-09-14, its name
 *  is "Opus 5" and its description "Opus 5 with 1M context · Best for everyday,
 *  complex tasks", so the fuller-spelling rule promoted a CAPABILITY qualifier
 *  into the model's name and the composer chip read "Opus 5 with 1M context".
 *  Every sibling row is `<name> · <blurb>`; this one row is not, so the fix
 *  belongs here rather than in the shared label rule that Codex depends on. */
export function claudeModelDescription(description: unknown): string | undefined {
  if (typeof description !== "string") return undefined;
  return description.replace(/\s+with\s+\d+(?:\.\d+)?[KM]\s+context\b/i, "");
}

/** The vendor's "Default (recommended)" row. Dropped from the picker: its own
 *  description names the model it resolves to ("Opus (1M context)"), so it sits
 *  in a list of models as a second, differently-named way to pick one that is
 *  already there — and the picker is for choosing a model, not a policy.
 *
 *  Kept when it is the CURRENT value, because a session really can be on it
 *  (it is the value a fresh Claude install carries) and a row that is selected
 *  but absent leaves the picker with nothing checked and the composer chip
 *  reading the raw id. Nothing else restores it: moving off it is one-way
 *  inside this picker, and `claude`'s own `/model` is the way back. */
const CLAUDE_DEFAULT_MODEL_ID = "default";

/** What the default row resolves to, for its label: "Default (Opus 5.5)", not
 *  "Default (recommended)" (the owner, 2026-10-15). The adapter itself says it:
 *  claude-agent-acp 0.76 (`buildModelConfigOption`) describes the row with the
 *  SDK's display name of the model the default resolves to ("Opus (1M
 *  context)"), or that model's id when no row shares it, while that model's own
 *  row carries the versioned name ("Opus 5.5"). An older SDK said "Use the
 *  default model (currently Sonnet 4.5) · …". So: the row whose name is the
 *  description, else the one row of the description's family with its context
 *  size, else the description itself. */
export function claudeDefaultModelName(description: unknown, rows: readonly any[]): string | undefined {
  if (typeof description !== "string") return undefined;
  const text = (/\bcurrently\s+([^)·]+)/i.exec(description)?.[1] ?? description.split("·")[0]).trim();
  if (!text) return undefined;
  const named = rows.filter((row) => row?.value !== CLAUDE_DEFAULT_MODEL_ID && typeof row?.name === "string" && row.name.trim());
  const exact = named.find((row) => row.name.trim().toLowerCase() === text.toLowerCase());
  if (exact) return exact.name.trim();
  const family = text.replace(/\s*\([^)]*\)\s*$/, "").trim().toLowerCase();
  const context = /(\d+(?:\.\d+)?[KM])\s+context\b/i.exec(text)?.[1];
  const same = named.filter((row) => {
    const name = row.name.trim().toLowerCase();
    if (!family || (name !== family && !name.startsWith(`${family} `))) return false;
    return !context || new RegExp(`\\b${context.replace(".", "\\.")}\\s+context\\b`, "i").test(String(row.description ?? ""));
  });
  if (same.length === 1) return same[0].name.trim();
  return text.replace(/\s*\(([^)]*)\)\s*$/, ", $1");
}

/** session/new returns configOptions, not the models envelope the host picker reads. */
export function modelsFromClaudeConfigOptions(configOptions: any): { currentModelId?: string; availableModels: any[] } {
  const options = Array.isArray(configOptions) ? configOptions : [];
  const model = options.find((option) => optionId(option) === "model");
  const effort = options.find((option) => optionId(option) === "effort");
  const currentModelId = typeof optionValue(model) === "string" ? optionValue(model) as string : undefined;
  const currentEffort = typeof optionValue(effort) === "string" ? optionValue(effort) as string : undefined;
  const effortValues = selectOptions(effort)
    .map((entry) => entry?.value)
    .filter((value): value is string => typeof value === "string" && value !== "default");
  const rows = selectOptions(model);
  return {
    currentModelId,
    availableModels: rows.flatMap((entry) => {
      const modelId = typeof entry?.value === "string" ? entry.value : "";
      if (!modelId) return [];
      if (modelId === CLAUDE_DEFAULT_MODEL_ID && currentModelId !== CLAUDE_DEFAULT_MODEL_ID) return [];
      const resolved = modelId === CLAUDE_DEFAULT_MODEL_ID ? claudeDefaultModelName(entry?.description, rows) : undefined;
      const size = /\b(\d+(?:\.\d+)?)([KM])\s+context\b/i.exec([entry.name, entry.description].join(" "));
      const window = size ? Number(size[1]) * (size[2].toUpperCase() === "M" ? 1000000 : 1000)
        : /\[1m\]$/i.test(modelId) ? 1000000 : undefined;
      return [{
        modelId,
        name: resolved ? `Default (${resolved})` : typeof entry?.name === "string" && entry.name.trim() ? entry.name : modelId,
        description: claudeModelDescription(entry?.description),
        _meta: {
          ...(window ? { totalContextTokens: window } : {}),
          supportsReasoningEffort: effortValues.length > 0,
          reasoningEfforts: effortValues.map((value) => ({ value })),
          ...(currentModelId === modelId && currentEffort && currentEffort !== "default"
            ? { reasoningEffort: currentEffort }
            : {}),
        },
      }];
    }),
  };
}

export function normalizeClaudeSessionResponse(response: any): any {
  if (!response || typeof response !== "object") return response;
  if (Array.isArray(response.models?.availableModels) && response.models.availableModels.length) {
    return response;
  }
  const models = modelsFromClaudeConfigOptions(response.configOptions);
  if (!models.availableModels.length && !models.currentModelId) return response;
  return { ...response, models };
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function normalizeClaudePromptResult(result: any): any {
  const usage = result?.usage;
  if (!usage || typeof usage !== "object") return result;
  const normalizedUsage = {
    inputTokens: finiteNumber(usage.inputTokens),
    outputTokens: finiteNumber(usage.outputTokens),
    totalTokens: finiteNumber(usage.totalTokens),
    cachedReadTokens: finiteNumber(usage.cachedReadTokens),
    cachedWriteTokens: finiteNumber(usage.cachedWriteTokens),
    reasoningTokens: finiteNumber(usage.thoughtTokens ?? usage.reasoningTokens),
  };
  return {
    ...result,
    _meta: {
      ...(result?._meta ?? {}),
      // Donut occupancy, not the billed sum the adapter puts in usage.totalTokens.
      totalTokens: adapterContextOccupancy(normalizedUsage) ?? finiteNumber(usage.totalTokens),
      inputTokens: finiteNumber(usage.inputTokens),
      outputTokens: finiteNumber(usage.outputTokens),
      cachedReadTokens: finiteNumber(usage.cachedReadTokens),
      cachedWriteTokens: finiteNumber(usage.cachedWriteTokens),
      reasoningTokens: normalizedUsage.reasoningTokens,
      usage: normalizedUsage,
    },
  };
}

// Replay retains the generated script filename: <launched name>-<exact run id>.js.
function claudeWorkflowName(output: string, runId: string): string {
  const file = /^Script file:\s*(.+)$/m.exec(output)?.[1]?.trim().split(/[\\/]/).pop();
  const suffix = `-${runId}.js`;
  return file?.endsWith(suffix) ? file.slice(0, -suffix.length) : "Workflow";
}

const claudeText = (raw: any): string | undefined => typeof raw === "string" ? raw
  : Array.isArray(raw) ? raw.filter(c => c?.type === "text").map(c => c.text).join("\n") : undefined;

function claudeAgentResult(raw: string, report?: string) {
  const trailer = /\r?\nagentId: ([\w-]+) \(use SendMessage [^\r\n]*\)\s+<usage>subagent_tokens: (\d+)\s+tool_uses: \d+\s+duration_ms: (\d+)<\/usage>\s*$/.exec(raw);
  if (!trailer) return;
  const body = raw.slice(0, trailer.index).trim()
    .replace(/^<tools-used-before-summary>[^\r\n]*<\/tools-used-before-summary>\s*/, "");
  const usage = { tokens: Number(trailer[2]), durationMs: Number(trailer[3]) };
  const pointer = /^This agent's report was delivered to you as a message from "([\w-]+)" \(its SubagentHandback call\)\. Read it there; it is not repeated here\.$/.exec(body);
  if (pointer?.[1] === trailer[1]) return { ...usage, output: report ?? "" };
  const direct = /^\[Subagent hand-back\] [^\r\n]*The report follows:\r?\n/.exec(body);
  if (direct) return { ...usage, output: body.slice(direct[0].length).replace(/^  /gm, "").trim() };
}

const taskTerminal = (state: string | undefined) => !!state && /^(completed|failed|stopped|cancelled)$/.test(state);
interface ClaudeSubagentTask {
  toolCallId?: string;
  taskType?: string;
  state?: string;
  canStop?: boolean;
  output?: string;
  durationMs?: number;
  tokens?: number;
}
const taskTag = (text: string, tag: string) => new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(text)?.[1]?.trim();
const cleanClaudeError = (text: string) => text.replace(/^\s*<tool_use_error>([\s\S]*)<\/tool_use_error>\s*$/, "$1").trim();

/** Receipts and task edges arrive separately, sometimes in the opposite order. */
class ClaudeSubagents {
  readonly calls = new Set<string>();
  readonly reports = new Map<string, string>();
  readonly handbacks = new Set<string>();
  private readonly childCalls = new Map<string, string>();
  private readonly transcriptCalls = new Set<string>();
  private readonly agents = new Map<string, string>();
  private readonly tasks = new Map<string, ClaudeSubagentTask>();

  stopTaskId(toolCallId: string): string | undefined {
    let found: string | undefined;
    for (const [id, task] of this.tasks) {
      if ((!task.toolCallId || task.toolCallId === toolCallId) && this.agents.get(id) === toolCallId
          && task.canStop && !taskTerminal(task.state)) {
        if (found) return;
        found = id;
      }
    }
    return found;
  }

  isStoppableTask(id: string | undefined): boolean {
    return id !== undefined && this.agents.has(id) && this.tasks.get(id)?.canStop === true;
  }

  agentCall(agentId: string): string | undefined { return this.agents.get(agentId); }

  childStreamId(update: any): string | undefined {
    const owner = update._meta?.claudeCode?.parentToolUseId;
    const callId = update.toolCallId;
    const known = this.childCalls.get(callId);
    if (known) return known;
    if (this.transcriptCalls.has(callId)) return;
    if (typeof owner !== "string" || !owner || (owner === callId && this.calls.has(callId))) return;
    // Only a subagent has a card. A forked skill tags its tools with the Skill
    // call, and those stay in the transcript as they did in 4.16.0.
    const root = this.childCalls.get(owner) ?? (this.calls.has(owner) ? owner : undefined);
    if (!root) return;
    // A file edit keeps the transcript route too: its diff, the approval card's
    // preview and the turn's changed files all come from there.
    if (update.kind === "edit") {
      if (typeof callId === "string") this.transcriptCalls.add(callId);
      return;
    }
    if (typeof callId === "string" && owner !== callId) this.childCalls.set(callId, root);
    return root;
  }

  accept(update: any): any {
    const claude = update._meta?.claudeCode;
    const callId = update.toolCallId;
    if ((claude?.toolName === "Agent" || claude?.subagent === true) && typeof callId === "string") this.calls.add(callId);
    const text = update.content?.type === "text" ? update.content.text : undefined;
    const notification = update.sessionUpdate === "user_message_chunk" && typeof text === "string" && /^\s*<task-notification>/.test(text);
    if (update.sessionUpdate?.startsWith("async_task_") || notification) {
      const id = notification ? taskTag(text, "task-id") : update.asyncTaskId;
      const toolId = notification ? taskTag(text, "tool-use-id") : callId;
      if (typeof id !== "string" || !id) return;
      const task = this.tasks.get(id) || {};
      const mapped = this.agents.get(id);
      if (toolId && ((mapped && mapped !== toolId) || (task.toolCallId && task.toolCallId !== toolId))) return;
      const owner = mapped || toolId || task.toolCallId;
      if (owner && [...this.agents].some(([key, value]) => value === owner && key !== id)) return;
      if (toolId) task.toolCallId = toolId;
      if (update.taskType) task.taskType = update.taskType;
      if (update.sessionUpdate === "async_task_spawned" && ["agent", "local_agent", "subagent"].includes(update.taskType)) {
        task.canStop = update.canStop === true;
      }
      const state = notification ? taskTag(text, "status") : update.state
        ?? (["async_task_spawned", "async_task_progress"].includes(update.sessionUpdate) ? "running" : undefined);
      // A level-derived stopped edge can be corrected by the final task event.
      if (typeof state === "string" && /^(running|paused|completed|failed|stopped|cancelled)$/.test(state)
          && (!taskTerminal(task.state) || (task.state === "stopped" && taskTerminal(state)) || task.state === state)) {
        task.state = state;
        const result = notification ? taskTag(text, "result") ?? taskTag(text, "summary") : update.summary;
        if (taskTerminal(state) && typeof result === "string") task.output = cleanClaudeError(result);
      }
      const usage = update.usage;
      if (finiteNumber(usage?.durationMs) !== undefined) task.durationMs = usage.durationMs;
      if (finiteNumber(usage?.totalTokens) !== undefined) task.tokens = usage.totalTokens;
      this.tasks.set(id, task);
      if (!owner || !this.calls.has(owner) || (task.taskType && !["agent", "local_agent", "subagent", "task"].includes(task.taskType))) return;
      this.agents.set(id, owner);
      return this.snapshot(owner, task);
    }
    if (!this.calls.has(callId)) return;
    const output = claudeText(update.rawOutput) ?? claudeText(update.content?.map?.((c: any) => c.content));
    const receipt = /^\s*Async agent launched successfully\./.test(output || "");
    const response = claude?.toolResponse;
    if (!receipt && response?.isAsync !== true && response?.status !== "async_launched") return;
    const id = response?.agentId ?? response?.taskId ?? /^agentId:\s*(\S+)/m.exec(output || "")?.[1];
    const mapped = this.agents.get(id);
    if (typeof id === "string" && id && !mapped) this.agents.set(id, callId);
    // Nothing from the model-facing receipt belongs in either output channel.
    const task = this.tasks.get(id);
    const ownTask = (!mapped || mapped === callId) && (!task?.toolCallId || task.toolCallId === callId) ? task : undefined;
    return { ...update, ...this.snapshot(callId, ownTask ?? {}), sessionUpdate: update.sessionUpdate };
  }

  private snapshot(toolCallId: string, task: ClaudeSubagentTask): any {
    // A receipt alone supplies neither liveness nor permission to stop.
    return { sessionUpdate: "tool_call_update", toolCallId, child_session_id: toolCallId,
      ...(task.canStop && !taskTerminal(task.state) ? { stopAvailable: true } : {}),
      status: task.state === "completed" ? "completed" : task.state === "failed" ? "failed"
        : task.state === "stopped" || task.state === "cancelled" ? "cancelled" : task.state ? "in_progress" : "background",
      rawOutput: { output: task.output || "" }, content: [],
      _meta: { claudeCode: { toolName: "Agent", subagent: true }, subagentStatusAuthoritative: true,
        subagentUsage: { durationMs: task.durationMs, tokens: task.tokens } },
    };
  }
}

export function normalizeClaudeUpdate(update: any, meta?: any, subagents = new ClaudeSubagents()): BackendUpdate {
  if (!update || typeof update !== "object") return { update, meta };
  const childSessionId = subagents.childStreamId(update);
  if (childSessionId !== undefined) {
    const claude = update._meta?.claudeCode;
    if (typeof update.toolCallId === "string" && (claude?.toolName === "SubagentHandback"
        || subagents.handbacks.has(update.toolCallId))) {
      subagents.handbacks.add(update.toolCallId);
      // A nested agent's report belongs to its caller, not the outer card.
      const message = update.rawInput?.message;
      if (claude?.parentToolUseId === childSessionId && typeof message === "string" && message.trim()) {
        subagents.reports.set(childSessionId, message);
      }
      return { update: undefined, childSessionId };
    }
    // The child has its own prompt and accounting. Send only the activity the
    // stream can display, without the parent's context-usage envelope.
    const visible = ["agent_message_chunk", "agent_thought_chunk", "tool_call", "tool_call_update"].includes(update.sessionUpdate);
    return { update: visible ? update : undefined, childSessionId };
  }
  const subagent = subagents.accept(update);
  const text = update.content?.type === "text" ? update.content.text : undefined;
  if (update.sessionUpdate === "user_message_chunk" && typeof text === "string"
      && /^\s*<task-notification>/.test(text)) {
    const status = /<status>([^<]*)<\/status>/.exec(text)?.[1];
    // This is a system wake-up, not a user prompt. Never expose its XML,
    // paths or diagnostic instructions as a user bubble on resume.
    const stoppedOnCard = /^(stopped|cancelled)$/.test(status ?? "") && subagents.isStoppableTask(taskTag(text, "task-id"));
    return { update: subagent, meta, notice: stoppedOnCard ? undefined
      : `Background task ${status && /^(completed|failed|cancelled|stopped)$/.test(status) ? status : "updated"}.` };
  }
  if (subagent) return { update: subagent, meta };
  const claude = update._meta?.claudeCode;
  if (subagents.calls.has(update.toolCallId) && (update.sessionUpdate === "tool_call" || update.sessionUpdate === "tool_call_update")) {
    update = { ...update, child_session_id: update.toolCallId };
    const response = claude?.toolResponse;
    const raw = update.rawOutput;
    let output = claudeText(raw);
    if (output !== undefined && update.status === "failed") output = cleanClaudeError(output);
    let durationMs = finiteNumber(response?.totalDurationMs);
    let tokens = finiteNumber(response?.totalTokens);
    // The live response precedes the result. Cold replay has only the
    // child's tool input. Match the complete delivery receipt, never prose
    // that happens to quote it, and keep the usage for the card footer.
    const report = response?.handbackReport?.text;
    if (typeof report === "string" && report.trim()) subagents.reports.set(update.toolCallId, report);
    if (output && update.status === "completed") {
      const result = claudeAgentResult(output, subagents.reports.get(update.toolCallId));
      if (result) {
        tokens ??= result.tokens;
        durationMs ??= result.durationMs;
        output = result.output;
      }
      subagents.reports.delete(update.toolCallId);
    }
    if (output !== undefined || durationMs !== undefined || tokens !== undefined) return { meta, update: {
      ...update,
      _meta: { ...update._meta, subagentUsage: { durationMs, tokens } },
      ...(output === undefined ? {} : { rawOutput: { output }, content: [{ type: "content", content: { type: "text", text: output } }] }),
    } };
  }
  if (claude?.toolName === "Workflow") {
    const response = claude.toolResponse;
    const output = typeof update.rawOutput === "string" ? update.rawOutput : "";
    const launched = response?.status === "async_launched" && response.taskType === "local_workflow";
    // Replay drops toolResponse, but retains this launch acknowledgement.
    const replayRun = /^Workflow launched in background\./.test(output)
      ? /^Run ID:\s*(\S+)/m.exec(output)?.[1] : undefined;
    const runId = launched ? response.runId : replayRun;
    if (typeof runId === "string" && runId) return { update, meta, workflowUpdate: {
      sessionUpdate: "workflow_updated", run_id: runId, status: "launched",
      launchOnly: true,
      name: (launched ? response.workflowName : undefined) || claudeWorkflowName(output, runId), objective: launched ? response.summary : /^Summary:\s*(.+)$/m.exec(output)?.[1],
      controlsAvailable: false,
    } };
  }
  if (update.sessionUpdate === "session_info_update") {
    return normalizeSessionInfoUpdate(update);
  }
  if (update.sessionUpdate === "usage_update") {
    const used = finiteNumber(update.used);
    // 0.76 streams the parent call including cache and output. Only the
    // result (cost-bearing) frame has consulted modelUsage for the window.
    const size = finiteNumber(update.cost?.amount) !== undefined ? finiteNumber(update.size) : undefined;
    return {
      update,
      meta,
      contextWindow: size,
      usageUpdateUsed: used,
    };
  }
  return { update, meta };
}

export function normalizeClaudePermissionParams(params: any): any {
  const toolCall = params?.toolCall ?? {};
  if (typeof toolCall.title === "string" && toolCall.title.trim()) return params;
  const firstLine = typeof toolCall?.rawInput?.command === "string"
    ? toolCall.rawInput.command.split(/\r?\n/, 1)[0].trim()
    : "";
  const title = firstLine.length > PERMISSION_TITLE_LIMIT
    ? `${firstLine.slice(0, PERMISSION_TITLE_LIMIT - 1)}…`
    : firstLine || `permission: ${toolCall.kind || "tool"}`;
  return { ...(params ?? {}), toolCall: { ...toolCall, title } };
}

export function configStateFromClaudeOptions(response: any, fallback: BackendConfigState): BackendConfigState {
  const options = Array.isArray(response?.configOptions) ? response.configOptions : [];
  const byId = new Map<string, unknown>();
  for (const option of options) {
    const id = optionId(option);
    if (id) byId.set(id, optionValue(option));
  }
  const model = byId.get("model");
  const effort = byId.get("effort");
  const mode = byId.get("mode") ?? response?.modes?.currentModeId;
  return {
    modelId: typeof model === "string" ? model : fallback.modelId,
    reasoningEffort: typeof effort === "string" && effort !== "default" ? effort : fallback.reasoningEffort,
    modeId: typeof mode === "string" ? mode : fallback.modeId,
  };
}

/** Host Agent/Plan/Auto-accept ids onto Claude's native permission modes. */
export function claudeModeId(modeId: string): string {
  if (modeId === "yolo") return "bypassPermissions";
  if (modeId === "agent") return "default";
  return modeId;
}

export function claudeSessionPathKey(value: string, platform: NodeJS.Platform): string {
  const api = platform === "win32" ? path.win32 : path;
  const resolved = api.resolve(value);
  return platform === "win32" ? resolved.toLowerCase() : resolved;
}

export async function listClaudeSessions(
  fetchPage: (cursor?: string) => Promise<any>,
  cwd: string,
  platform: NodeJS.Platform,
  maxPages = 100,
): Promise<BackendSessionListResult> {
  const target = claudeSessionPathKey(cwd, platform);
  const sessions: BackendSessionListEntry[] = [];
  const ids = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < maxPages; page += 1) {
    const result = await fetchPage(cursor);
    for (const entry of Array.isArray(result?.sessions) ? result.sessions : []) {
      if (!entry || typeof entry.sessionId !== "string" || typeof entry.cwd !== "string") continue;
      if (claudeSessionPathKey(entry.cwd, platform) !== target || ids.has(entry.sessionId)) continue;
      ids.add(entry.sessionId);
      sessions.push(entry);
    }
    const next = typeof result?.nextCursor === "string" && result.nextCursor ? result.nextCursor : undefined;
    if (!next || cursors.has(next)) return { sessions, nextCursor: null };
    cursors.add(next);
    cursor = next;
  }
  return { sessions, nextCursor: null };
}

export function isClaudeCredentialError(error: unknown): boolean {
  const value = error as any;
  const message = String(value?.message ?? value?.data?.message ?? value ?? "");
  // Quota/rate-limit stays out of this classifier so it cannot open a login screen.
  return /not logged in|please run \/login|sign.?in required|authentication required|auth[_ ]?required|session expired|missing (?:claude|anthropic) credentials?|invalid api key|does not support using claude\.ai subscriptions/i.test(message);
}

export interface ClaudeBackendOptions {
  adapterPath?: string;
  nodePath?: string;
  /** Tests inject the usage report; the unit suite never starts a real CLI. */
  readUsage?: (cliPath: string, env: NodeJS.ProcessEnv) => Promise<unknown>;
}

export class ClaudeBackend implements AcpBackend {
  readonly provider = "claude" as const;
  readonly processName = "Claude ACP adapter";
  // Claude's Plan mode is a native SDK permission mode ("no actual tool
  // execution"). The client gate exists because grok's Plan still lets shell
  // through; do not port that workaround here.
  readonly usesClientPlanGate = false;

  constructor(private readonly options: ClaudeBackendOptions = {}) {}
  private compactWindow?: number;
  private compactModelConfig?: string;
  private usageLaunch?: { cliPath: string; env: NodeJS.ProcessEnv };

  /** Every account window Claude reports; [] when it reports none or the read fails. */
  async readSubscriptionUsage(): Promise<SubscriptionWindow[]> {
    const launch = this.usageLaunch;
    if (!launch?.cliPath) return [];
    const read = this.options.readUsage
      ?? (process.env.NODE_ENV === "test" ? undefined
        : async (cliPath: string, env: NodeJS.ProcessEnv) => readClaudeAccountUsage(await this.loadSdk(), cliPath, env));
    if (!read) return [];
    try { return claudeUsageWindows(await read(launch.cliPath, launch.env)) ?? []; }
    catch { return []; }
  }

  /** The host compiles to CommonJS. Use native import for the adapter's bundled
   *  ESM SDK, including in desktop builds with an older Node runtime. */
  private async loadSdk(): Promise<ClaudeSdk> {
    const importModule = compileFunction("return import(url)", ["url"], {
      importModuleDynamically: vmConstants.USE_MAIN_CONTEXT_DEFAULT_LOADER,
    });
    const sdkPath = createRequire(this.adapterPath()).resolve("@anthropic-ai/claude-agent-sdk");
    return importModule(pathToFileURL(sdkPath).href);
  }

  sessionParams() {
    if (this.compactWindow === undefined) return {};
    const env = { [CLAUDE_COMPACT_WINDOW]: String(this.compactWindow) };
    // The SDK applies env from settings after the subprocess environment.
    // Keep the adapter's model configuration when adding the higher tier.
    const model = this.compactModelConfig ? JSON.parse(this.compactModelConfig) : {};
    const settings = { modelOverrides: model?.modelOverrides, availableModels: model?.availableModels, env };
    return { _meta: { claudeCode: { options: { env, settings } } } };
  }

  private adapterPath(): string {
    if (this.options.adapterPath) return this.options.adapterPath;
    const testAdapter = process.env.NODE_ENV === "test"
      ? process.env.GROK_TEST_CLAUDE_ACP_ADAPTER_PATH?.trim()
      : undefined;
    if (testAdapter) return testAdapter;
    return resolveClaudeAgentAcpAdapter();
  }

  spawn(options: BackendSpawnOptions): BackendSpawnSpec {
    const limit = options.compactAt;
    const own = limit === undefined ? undefined : claudeCompactionSettings(options.cwd, options.env);
    this.compactWindow = limit !== undefined && own && !own.disabled && limit + CLAUDE_COMPACT_RESERVE < own.window
      ? limit + CLAUDE_COMPACT_RESERVE : undefined;
    this.compactModelConfig = options.env.CLAUDE_MODEL_CONFIG;
    this.usageLaunch = { cliPath: options.cliPath, env: options.env };
    // The SDK defaults artifacts off. Keep the opt-in local to the adapter,
    // and prevent even an inherited opt-in from enabling publishing in helpers.
    const env: NodeJS.ProcessEnv = {
      ...options.env,
      // Without the user's CLI the adapter looks for the SDK's optional
      // native package, which we do not ship.
      CLAUDE_CODE_EXECUTABLE: options.cliPath,
      ELECTRON_RUN_AS_NODE: "1",
    };
    // A copy of process.env loses Windows' case-insensitive lookup.
    const artifactKeys = Object.keys(env).filter(key => {
      const name = process.platform === "win32" ? key.toUpperCase() : key;
      return (name === "CLAUDE_CODE_ARTIFACT" || name === "CLAUDE_CODE_DISABLE_ARTIFACT") && env[key] !== undefined;
    });
    if (options.headlessHelper) {
      for (const key of artifactKeys) delete env[key];
      env.CLAUDE_CODE_DISABLE_ARTIFACT = "1";
    } else if (!artifactKeys.length) {
      env.CLAUDE_CODE_ARTIFACT = "1";
    }
    const command = this.options.nodePath || process.execPath;
    const bridgeUrl = pathToFileURL(path.join(__dirname, "claude-async-task-bridge.mjs")).href;
    // Even a missing or unreadable preload must leave the adapter launchable.
    const preload = `data:text/javascript;base64,${Buffer.from(
      `try { await (await import(${JSON.stringify(bridgeUrl)})).installTaskStopBridge(process.argv[1]); } catch {}`,
    ).toString("base64")}`;
    // Deliberately omit `--hide-claude-auth`. That flag makes the adapter
    // reject Claude subscription accounts that already work in official Claude
    // Code. We never handle the credential either way — Anthropic's CLI does.
    return {
      command,
      args: this.options.adapterPath || (process.env.NODE_ENV === "test" && process.env.GROK_TEST_CLAUDE_ACP_ADAPTER_PATH?.trim())
        ? [this.adapterPath()]
        : ["--import", preload, this.adapterPath()],
      env,
      shell: grokCliNeedsShell(command),
      ...(limit !== undefined && own ? { autoCompact: (window: number | undefined) => {
        if (!window || own.disabled) return null;
        const native = Math.min(window, own.window) - CLAUDE_COMPACT_RESERVE;
        return native > 0 ? compactCeiling(limit, native) : null;
      } } : {}),
    };
  }

  normalizeSessionResponse(response: any): any {
    return normalizeClaudeSessionResponse(response);
  }

  normalizePromptResult(result: any): any { return normalizeClaudePromptResult(result); }
  fork = acpForkRequest;
  private readonly workflows = new ClaudeWorkflows();
  private readonly subagents = new ClaudeSubagents();
  private readonly childDelegation = new Map<string, { workflows: ClaudeWorkflows; subagents: ClaudeSubagents }>();
  stopDelegatedWork(sessionId: string, kind: DelegatedWorkKind, id: string) {
    const asyncTaskId = kind === "backgroundCommand" ? id
      : kind === "workflow" ? this.workflows.stopTaskId(id) : this.subagents.stopTaskId(id);
    if (asyncTaskId) return { method: "_session/async_task/stop", params: { sessionId, asyncTaskId } };
  }
  normalizeUpdate(update: any, meta: any, foreignSessionId?: string): BackendUpdate {
    let workflows = this.workflows;
    let subagents = this.subagents;
    // Preserve child routing while keeping child IDs out of the parent's
    // Stop lookup, even when a child reuses a parent tool or task ID.
    if (foreignSessionId !== undefined) {
      let state = this.childDelegation.get(foreignSessionId);
      if (!state) {
        state = { workflows: new ClaudeWorkflows(), subagents: new ClaudeSubagents() };
        this.childDelegation.set(foreignSessionId, state);
      }
      ({ workflows, subagents } = state);
    }
    const result = normalizeClaudeUpdate(update, meta, subagents);
    if (result.childSessionId !== undefined) return result;
    const compact = update?._meta?.contextCompaction;
    if (compact?.trigger === "automatic" && (update.status === "completed" || update.status === undefined)) {
      result.autoCompaction = { id: update.toolCallId, before: compact.preTokens, after: compact.postTokens };
    }
    workflows.toolInput(update);
    if (["async_task_spawned", "async_task_progress", "async_task_state_update"].includes(update?.sessionUpdate)) {
      return { update: result.update === update ? undefined : result.update, meta, workflowUpdate: workflows.accept(update) };
    }
    if (result.workflowUpdate) result.workflowUpdate = workflows.launch(update, result.workflowUpdate);
    if (result.notice) {
      result.workflowUpdate = workflows.notification(update.content.text);
      if (result.workflowUpdate?.controlsAvailable === false && result.workflowUpdate?.status === "stopped"
          && result.workflowUpdate.launchOnly === false) result.notice = undefined;
    }
    return result;
  }

  async prepareChildReplay(sessionId: string, cwd: string): Promise<ChildHistoryReplay> {
    if (!await hasClaudeChildren(sessionId, cwd)) return () => [];
    const sdk = await this.loadSdk();
    const adapterPath = this.adapterPath();
    // The host compiles to CommonJS. Use native import for the bundled ESM
    // dependencies, including in desktop builds with an older Node runtime.
    const importModule = compileFunction("return import(url)", ["url"], {
      importModuleDynamically: vmConstants.USE_MAIN_CONTEXT_DEFAULT_LOADER,
    });
    const adapter: typeof import("@agentclientprotocol/claude-agent-acp/dist/lib.js") =
      await importModule(pathToFileURL(path.join(path.dirname(adapterPath), "lib.js")).href);

    // session/load reads the SDK's parent message chain. Child conversations
    // live in separate transcripts, linked by the SDK's tool-use metadata.
    const transcripts = new Map<string, SessionMessage[]>();
    const unlinked = new Map<string, SessionMessage[]>();
    for (const agentId of await sdk.listSubagents(sessionId, { dir: cwd })) {
      const messages = await sdk.getSubagentMessages(sessionId, agentId, { dir: cwd });
      const owner = messages[0]?.parent_tool_use_id;
      if (owner) transcripts.set(owner, messages);
      else if (messages.length) unlinked.set(agentId, messages);
    }
    const logger = { log() {}, error() {} };
    const subagents = this.subagents;
    function* replay(owner: string): Generator<unknown> {
      let messages = transcripts.get(owner);
      if (!messages && subagents.calls.has(owner)) {
        for (const [agentId, candidate] of unlinked) {
          if (subagents.agentCall(agentId) !== owner) continue;
          unlinked.delete(agentId);
          messages = candidate;
          break;
        }
      }
      if (!messages) return;
      transcripts.delete(owner);
      const tools: ToolUseCache = Object.create(null);
      for (const { message, type } of messages) {
        if (type !== "assistant" && type !== "user") continue;
        const content = (message as { content?: unknown })?.content;
        if (typeof content !== "string" && !Array.isArray(content)) continue;
        // With hooks disabled the mapper only returns notifications.
        let frames: ReturnType<typeof adapter.toAcpNotifications>;
        try {
          frames = adapter.toAcpNotifications(content, type, sessionId, tools, undefined as unknown as AdapterClient,
            logger, { registerHooks: false, parentToolUseId: owner, cwd });
        } catch {
          // A malformed child record must leave the parent history readable.
          continue;
        }
        for (const { update } of frames) {
          yield update;
          if (update.sessionUpdate === "tool_call") yield* replay(update.toolCallId);
        }
      }
    }
    return replay;
  }
  normalizePermissionParams(params: any): any { return normalizeClaudePermissionParams(params); }

  setModel(sessionId: string, modelId: string): { method: string; params: any } {
    return { method: "session/set_config_option", params: { sessionId, configId: "model", value: modelId } };
  }

  setReasoningEffort(sessionId: string, _modelId: string | undefined, level: string): { method: string; params: any } | null {
    return level
      ? { method: "session/set_config_option", params: { sessionId, configId: "effort", value: level } }
      : { method: "session/set_config_option", params: { sessionId, configId: "effort", value: "default" } };
  }

  setMode(sessionId: string, modeId: string): { method: string; params: any } {
    return { method: "session/set_mode", params: { sessionId, modeId: claudeModeId(modeId) } };
  }

  // The adapter takes a mid-turn message through the same `_session/steering`
  // request as Codex's, and says so at initialize. An older adapter does not
  // advertise it, so its turns keep queueing as before.
  steeringCapabilities(initializeResult: any) {
    const supported = initializeResult?._meta?.steering?.supported === true;
    return { supported, acceptsContent: supported };
  }

  // With no prompt running, as during Claude's own reply after a background
  // task, the adapter would otherwise start a turn the host never began: no
  // Stop, no busy state. `promptRequired` hands the text back to the queue.
  interject(sessionId: string, text: string, content?: readonly PromptContentBlock[]) {
    return {
      method: "_session/steering",
      params: {
        sessionId, prompt: content?.length ? [...content] : [{ type: "text", text }],
        _meta: { steering: { idleBehavior: "promptRequired" } },
      },
    };
  }

  // The adapter answers `injected`, or `promptRequired` when no prompt is
  // running, and throws when it cannot deliver. `failed` is kept as a
  // non-delivery in case it ever says so.
  steerDelivered(result: any): boolean {
    return result?.outcome !== "failed" && result?.outcome !== "promptRequired";
  }

  configState(response: any, fallback: BackendConfigState): BackendConfigState {
    return configStateFromClaudeOptions(response, fallback);
  }

  modelSetSucceeded(_response: any): boolean { return true; }

  listSessions(
    request: (method: string, params: any) => Promise<any>,
    cwd: string,
    platform: NodeJS.Platform,
  ): Promise<BackendSessionListResult> {
    return listClaudeSessions(
      (cursor) => request("session/list", cursor ? { cwd, cursor } : { cwd }),
      cwd,
      platform,
    );
  }

  isCredentialError(error: unknown): boolean { return isClaudeCredentialError(error); }
}
