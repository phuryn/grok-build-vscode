import { contextWindowSizes, type ContextWindowSelection } from "./context-selection";
import { HELPER_DECLINE } from "./agent-helper-policy";
import { helperRoster, HELPER_TOOL_ORDER } from "./agent-tools";
import { HELPER_AGENTS_ENV } from "./agent-mcp";
import type { RunAutoCompact } from "./auto-compact";
import { advertisedFork, supportsSessionDeletion, type SessionGoal } from "./acp-backend";
import type { ChildHistoryReplay, DelegatedWorkKind } from "./acp-backend";
import { BackgroundCommands } from "./background-commands";
import { LiveCommandOutput } from "./live-command-output";
import type { WebviewMsg } from "./protocol";
import { GrokHookCalls } from "./grok-hooks";
import { appendContextNote, appendPastedTextContext } from "./prompt-builder";
import { HIDDEN_EFFORTS } from "./mode-prefs";
import { isAgyHandoff, stripPromptHandoff } from "./agy-handoff";
import { claudeElicitationContent, claudeElicitationQuestions } from "./claude-questions";
import { ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { createInterface, Interface } from "node:readline";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { claudeSubscriptionWindows, grokBillingReplyShape, grokSubscriptionWindows, museSubscriptionWindows, vibeSubscriptionWindows, type SubscriptionWindow } from "./subscription-usage";
import * as path from "node:path";
import {
  collectToolImages,
  contextUsedFromUpdateEnvelope,
  extractGeneratedMediaPaths,
  isMediaGenToolCall,
  extractPromptMeta,
  isMethodNotFoundError,
  type PromptResultMeta,
  type PromptUsage,
  type SessionInfoContext,
  makeAckResponse,
  makeExitPlanResponse,
  makeExitPlanUnavailableResponse,
  makePermissionCancelledResponse,
  makePermissionResponse,
  makeQuestionCancelledResponse,
  makeQuestionResponse,
  makeRequest,
  parseAcpLine,
  parseSessionInfoRpcResult,
  resolveModelId,
  routeSessionUpdate,
  isForeignSessionUpdate,
} from "./acp-dispatch";
import {
  PLAN_BLOCKED_CODE,
  PLAN_BLOCKED_TERMINAL_MSG,
  PLAN_BLOCKED_WRITE_MSG,
  isGrokOwnedPlanFile,
  shouldBlockTerminal,
  shouldBlockWrite,
} from "./plan-gate";
import { resolveGrokHome } from "./sessions";
import { resolveCodexHome } from "./codex-cli-locator";
import { inferCodexGeneratedImagePath } from "./media-serve";
import { filterAdvertisedCommands } from "./slash-filter";
import { grokCliNeedsShell } from "./cli-process";
import { compareVersionTuple, parseGrokVersion } from "./cli-locator";
import { resolvedTerminalShellDialect } from "./terminal-manager";
import type { AcpBackend, AcpProvider, BackendConfigState, BackendSessionListEntry, BackendSessionListResult, BackendSteeringCapabilities } from "./acp-backend";
import { isInternalProvider } from "./acp-backend";
import { buildGrokAgentArgs, grokBackend } from "./grok-backend";
import {
  parseWorktreeApply,
  parseWorktreeCreate,
  parseWorktreeList,
  parseWorktreeRemove,
  parseWorktreeStatus,
  type WorktreeApplyResult,
  type WorktreeCreateResult,
  type WorktreeRecord,
  type WorktreeRemoveResult,
} from "./worktree";
import {
  parseRewindExecute,
  parseRewindPoints,
  type RewindExecuteResult,
  type RewindMode,
  type RewindPoint,
} from "./rewind";
import {
  promptTimerDelayMs,
  resolveAcpTimeouts,
  type AcpTimeoutInput,
  type AcpTimeouts,
} from "./acp-timeout";
import type { AcpMcpServer } from "./mcp-connectors";
import { VIBE_DEFAULT_MODEL, VibeBackend, vibeWorkspaceTrustOffer, type VibeTrustDecision, type VibeTrustOffer } from "./vibe-backend";
import { leaseManagedVibe } from "./vibe-managed-installer";
import { DEEPSEEK_IMAGE_REFUSAL } from "./deepseek-backend";
import { AGENT_MCP_SERVER_NAME, hiddenToolsNote } from "./agent-tools";
import {
  FEEDBACK_RPC_METHOD,
  buildClientFeedbackParams,
  isFeedbackDisabledError,
  type FeedbackClientType,
  type ThumbsRating,
} from "./feedback";

export type EffortLevel = "none" | "minimal" | "low" | "medium" | "high" | "xhigh";

export type PromptContentBlock =
  | { type: "text"; text: string }
  | { type: "image"; mimeType: string; data: string };

export { buildInterjectParams, cliHonorsInterjectContent, GROK_INTERJECT_CONTENT_MIN_VERSION } from "./grok-backend";

export interface AcpClientOptions {
  /** Host consent lifetime. Revocation stops the process and forbids later RPCs. */
  signal?: AbortSignal;
  cliPath: string;
  cwd: string;
  effort?: EffortLevel;
  effortForModel?: (model: string | undefined) => string;
  env?: NodeJS.ProcessEnv;
  compactAt?: number;
  modelId?: string;
  modelWindow?: number;
  log: (msg: string) => void;
  backend?: AcpBackend;
  /** Read-only auxiliary ACP connections never service agent requests. */
  refuseServerRequests?: boolean;
  headlessHelper?: {
    mode: "build" | "read";
    hideSession: (id: string) => void;
  };
  initializeTimeoutMs?: number;
  /** Banner or `X.Y.Z` from the grok version probe. Ignored for other providers. */
  grokVersion?: string;
  /**
   * True only after a live parseable `--version`. A cache stand-in or failed
   * probe stays false — `acpClientCapabilities` will not withhold reads from
   * an unverified banner even when the number is at the image-read floor.
   */
  grokVersionVerified?: boolean;
  /**
   * Client-side JSON-RPC timeouts. `session/prompt` uses idle+absolute policy
   * (#117); other methods use `requestTimeoutMs`. Omitted keys take defaults.
   */
  timeouts?: AcpTimeoutInput;
  /**
   * `authenticate` sent right after `initialize`, before any session is opened
   * or loaded. For agents whose shared settings file another client can
   * rewrite, so each process states its method itself.
   */
  startupAuth?: { methodId: string };
  /** Redact the saved credential if the agent sends it back. */
  redactInbound?: (text: string) => string;
  /** The provider history may contain a private first-prompt block. */
  agyFork?: boolean;
  continuation?: boolean;
  claudeHandoffDirectory?: string;
  /**
   * Host-owned MCP servers for `session/new` and `session/load`. A getter is
   * read at request time so a Connect that lands after construct still applies.
   * The getter may be async so a host can re-read its own secrets first.
   * Register cleanup for private spawn files; the CLI lifetime includes proxies
   * initialized asynchronously after session/new and any adapter restarts.
   * Omitted / empty is the historical `[]` — the field is still sent because
   * grok rejects session/new without it.
   */
  mcpServers?: AcpMcpServer[] | ((onDispose: (dispose: () => void) => void) => AcpMcpServer[] | Promise<AcpMcpServer[]>);
  clientMcpServers?: AcpClientOptions["mcpServers"];
  /** The same folder, and the repository, that this worktree was made from (Mistral Vibe's folder trust). */
  worktreeOf?: { folder: string; repository: string };
}

export interface ModelInfo {
  modelId: string;
  name: string;
  description?: string;
  totalContextTokens?: number;
  contextWindowSizes?: number[];
  supportsReasoningEffort?: boolean;
  /** The model's ACTIVE reasoning effort as advertised in `_meta.reasoningEffort`
   *  — the session override (from `SessionHandle.reasoning_effort`), not merely
   *  the catalog default; grok stamps it onto the current model. */
  reasoningEffort?: string;
  /** The effort levels this model OFFERS (`_meta.reasoningEfforts[].value`). Used
   *  to avoid carrying an off-menu override into a model that doesn't offer it
   *  (the CLI gates the flag on this menu but not the `_meta` override, so an
   *  off-menu level could reach the backend and 400). */
  reasoningEfforts?: string[];
}

/** Updates that show a turn running. A command list or usage figure can arrive before the agent takes the prompt. */
const TURN_OUTPUT_UPDATES = new Set(["agent_message_chunk", "agent_thought_chunk", "tool_call", "tool_call_update", "plan"]);

/** A model's `_meta.reasoningEfforts` as the values the picker may offer. */
export function offeredEffortValues(list: unknown): string[] | undefined {
  if (!Array.isArray(list)) return undefined;
  return list.map((e: any) => e?.value).filter((v: unknown): v is string => typeof v === "string" && !HIDDEN_EFFORTS.has(v));
}

/** An agent's advertised list as the picker keeps it. */
export function advertisedModels(list: readonly any[] | undefined, provider: AcpProvider): ModelInfo[] {
  return (list ?? []).map((m: any) => ({
    modelId: m.modelId,
    name: m.name,
    description: m.description,
    totalContextTokens: m._meta?.totalContextTokens,
    contextWindowSizes: provider === "grok" ? contextWindowSizes(m._meta?.contextWindows, m._meta?.totalContextTokens) : undefined,
    supportsReasoningEffort: m._meta?.supportsReasoningEffort === true,
    reasoningEffort: typeof m._meta?.reasoningEffort === "string" ? m._meta.reasoningEffort : undefined,
    reasoningEfforts: offeredEffortValues(m._meta?.reasoningEfforts),
  }));
}

export interface SlashCommand {
  name: string;
  description?: string;
  input?: { hint?: string };
  /**
   * ACP `_meta`. Skills carry `{scope, path}`; builtins omit those keys
   * (`isAdvertisedSkill` in slash-filter.ts).
   */
  _meta?: { path?: string; scope?: string; [k: string]: unknown };
}

// Re-exported, not redeclared: `extractPromptMeta` (acp-dispatch) is what builds
// these, so a second structurally-identical copy here silently drops any field
// added on one side only — which is exactly what `usage` (#53) would have done.
export type { PromptResultMeta, PromptUsage };

export interface PermissionOption {
  optionId: string;
  kind: string; // "allow_always" | "allow_once" | "reject_once" | ...
  name: string;
  /** Muse stamps its own scope here: `once`, `session`, or `localPersistent`. */
  _meta?: { scope?: string; [key: string]: unknown } | null;
}

export interface PermissionRequest {
  id: number | string;
  sessionId: string;
  toolCall: {
    toolCallId: string;
    kind: string; // "edit" | "execute" | "read" | ...
    title: string;
    rawInput?: any;
    content?: unknown;
  };
  options: PermissionOption[];
  _meta?: any;
  /** Present on adapter `switch_mode` reviews (possibly empty). */
  plan?: string;
}

export interface ExitPlanRequest {
  id: number | string;
  sessionId: string;
  plan: string;
}

export interface QuestionOption {
  label: string;
  description?: string;
  preview?: string;
}

export interface QuestionItem {
  question: string;
  header?: string;
  key?: string;
  options: QuestionOption[];
  multiSelect?: boolean;
}

export interface QuestionRequest {
  id: number | string;
  sessionId: string;
  toolCallId?: string;
  questions: QuestionItem[];
}

export interface FsReadHandler {
  (path: string): Promise<string>;
}
export interface FsWriteHandler {
  (path: string, content: string): Promise<void>;
}
export interface TerminalHandler {
  create(params: { command: string; env?: Array<{ name: string; value: string }>; cwd?: string; outputByteLimit?: number }): { terminalId: string };
  output(terminalId: string): { output: string; exitStatus: { exitCode: number } | null; truncated: boolean };
  liveOutput?(terminalId: string): string | undefined;
  isRunning?(terminalId: string): boolean;
  waitForExit(terminalId: string): Promise<{ exitCode: number }>;
  kill(terminalId: string): void;
  release(terminalId: string): void;
}

type Pending = {
  resolve: (v: any) => void;
  reject: (e: any) => void;
  timer?: ReturnType<typeof setTimeout>;
  onResolve?: (value: any) => void;
  onHandoff?: () => void;
  method?: string;
  isPrompt?: boolean;
  promptOwner?: object;
  startedAt?: number;
  lastActivityAt?: number;
  armTimer?: () => void;
};

export { buildGrokAgentArgs } from "./grok-backend";

export type AcpClientCapabilities = {
  elicitation?: { form: Record<string, never> };
  fs: { readTextFile?: boolean; writeTextFile: boolean };
  terminal: boolean;
  subagents?: Record<string, never>;
  _meta?: { "subagent-transcript"?: true; "browser-auth-delegated"?: true; jetbrains?: { air: { version: number; capabilities: string[] } } };
};

/**
 * Antigravity executes its own tools. Advertising client fs swaps its file
 * tools for callbacks into ours, which is a different server than the one
 * measured; the edit-card normalization in agy-backend.ts is for this one.
 */
export const ACP_SERVER_EXECUTED_CAPABILITIES: AcpClientCapabilities = {
  fs: { readTextFile: false, writeTextFile: false },
  terminal: false,
};

/** Handshake every provider used before grok 1.0 — client-delegated fs. */
export const ACP_DELEGATED_FS_CAPABILITIES: AcpClientCapabilities = {
  fs: { readTextFile: true, writeTextFile: true },
  terminal: true,
};

/** Handshake that lets grok >= 1.0.4 run its own image-aware `read_file` (#79). */
export const ACP_IMAGE_READ_FS_CAPABILITIES: AcpClientCapabilities = {
  fs: { writeTextFile: true },
  terminal: true,
};

/**
 * Lowest grok version whose image-aware `read_file` and all-or-nothing client
 * fs were measured (`docs/internal/ACP-feedback.md` §2, 1.0.4). Builds below
 * this keep the delegated handshake — 1.0.0–1.0.3 were never probed, and
 * withholding `readTextFile` also drops write interception.
 *
 * No upper bound. A later major dropping the image branch is a feature
 * removal, which is unlikely and would be caught by
 * `research/image-read-capability-probe.cjs`. Capping would make every future
 * grok release silently lose the #79 fix until someone bumps a constant; run
 * that probe to re-establish the evidence when a new major appears.
 */
export const GROK_IMAGE_READ_MIN_VERSION: [number, number, number] = [1, 0, 4];

/**
 * Advertised `initialize.clientCapabilities`.
 *
 * Withhold `readTextFile` only for a live-verified grok >= 1.0.4, where the
 * image-aware CLI reader exists and the all-or-nothing fs treatment was
 * measured. `versionVerified` must be a live parseable `--version` — a cache
 * stand-in is never treated as verified, even when its number is at the floor.
 *
 * Unknown, unparseable, unverified, or cached grok versions keep the pre-1.0
 * handshake. A missed version probe must not silently drop client fs: on
 * 0.2.117 that can blank plan review (`planContent: null`) and may also stop
 * write delegation. Codex retains delegated fs and opts into subagent sessions
 * and shell async tasks. Claude opts into background task updates. Muse keeps
 * the default handshake.
 */
export function acpClientCapabilities(
  provider: AcpProvider,
  grokVersion?: string | null,
  versionVerified = false,
  headless = false,
): AcpClientCapabilities {
  // codex-acp's bundled ACP schema strips `subagents` before its native gate.
  // AIR metadata survives that parser. asyncTasks announces detached shell calls.
  if (provider === "codex") return { ...ACP_DELEGATED_FS_CAPABILITIES, subagents: {},
    _meta: { jetbrains: { air: { version: 1, capabilities: ["nativeSubagentSessions", "asyncTasks"] } } } };
  if (provider === "claude") return { ...ACP_DELEGATED_FS_CAPABILITIES,
    ...(!headless ? { elicitation: { form: {} } } : {}),
    _meta: { "subagent-transcript": true, jetbrains: { air: { version: 1, capabilities: ["asyncTasks"] } } } };
  if (provider === "vibe") return { ...ACP_SERVER_EXECUTED_CAPABILITIES, elicitation: { form: {} }, _meta: { "browser-auth-delegated": true } };
  if (provider === "agy" || provider === "deepseek") return ACP_SERVER_EXECUTED_CAPABILITIES;
  if (provider !== "grok") return ACP_DELEGATED_FS_CAPABILITIES;
  if (!versionVerified) return ACP_DELEGATED_FS_CAPABILITIES;
  const parsed = parseGrokVersion(grokVersion ?? "");
  if (!parsed) return ACP_DELEGATED_FS_CAPABILITIES;
  return compareVersionTuple(parsed, GROK_IMAGE_READ_MIN_VERSION) >= 0
    ? ACP_IMAGE_READ_FS_CAPABILITIES
    : ACP_DELEGATED_FS_CAPABILITIES;
}

export class AcpClient extends EventEmitter {
  private proc?: ChildProcessWithoutNullStreams;
  private processExited = false;
  private openingSession = false;
  private readonly backgroundCommands = new BackgroundCommands(() => {
    this.emit("backgroundCommands", this.backgroundCommands.snapshot());
  });
  private readonly liveCommandOutput = new LiveCommandOutput(frame => this.emit("liveCommandOutput", frame), id => {
    try { return this.terminal?.liveOutput?.(id); } catch { return undefined; }
  });
  private prompting = false;
  get hasPromptInFlight(): boolean { return this.prompting; }
  private museFollowUpId?: string;
  private readonly museFollowUpsSeen = new Set<string>();

  backgroundCommandSnapshot() { return this.backgroundCommands.snapshot(); }
  liveCommandOutputSnapshot() { return this.liveCommandOutput.snapshot(); }

  hasRunningBackgroundCommand(): boolean { return this.backgroundCommands.hasRunningCommand(); }
  hasPendingBackgroundReply(): boolean { return this.backgroundCommands.hasPendingReply(); }

  disconnectBackgroundCommands(): void {
    this.liveCommandOutput.reset();
    this.backgroundCommands.disconnect();
    this.museFollowUpId = undefined;
    this.museFollowUpsSeen.clear();
  }
  private rl?: Interface;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private readonly hookCalls = new GrokHookCalls();
  private readonly backend: AcpBackend;
  private readonly timeouts: AcpTimeouts;
  private humanWaitActive = false;
  private steering: BackendSteeringCapabilities;
  private forkAdvertised = false;
  private deepseekImageModels = new Set<string>();
  private deepseekConnectorDiagnosticsPrivate = false;
  private deepseekConnectorStartAttempt = false;
  connectorNotice?: string;
  deepseekAgentMessaging = false;
  hasAgentMessaging = false;
  /** Sent once, with the first message that isn't a slash command. */
  private toolNote?: string;
  private toolNoteSent = false;
  get acceptsImageAttachments(): boolean {
    return this.provider !== "deepseek" || (!!this.currentModelId && this.deepseekImageModels.has(this.currentModelId));
  }
  private creatingEmptyFork = false;
  private privateAgyFork = false;
  private privateContinuation = false;
  agyHandoffDispatched = false;
  replayedAgyHandoff = false;
  lastPromptStopReason: string | undefined;
  /** The last prompt's turn showed the agent working (a reply, a thought, a tool call, a plan). */
  lastPromptShowedOutput = false;

  readonly provider: AcpProvider;
  readonly usesClientPlanGate: boolean;

  sessionId?: string;
  private loadingChildSessionIds?: Set<string>;
  private childHistoryReplay?: ChildHistoryReplay;
  private loadingSessionId?: string;
  private readonly delegatedStops = new Map<string, { token: string; submitted: boolean }>();
  currentGoal?: SessionGoal | null;
  currentModelId?: string;
  currentModeId?: string;
  currentPermissionModeId?: string;
  availableModels: ModelInfo[] = [];
  availableCommands: SlashCommand[] = [];
  lastMeta?: PromptResultMeta;
  private lastContextUsed?: number;
  private lastContextWindow?: number;
  private autoCompact?: RunAutoCompact;
  private autoCompactPercent?: number;
  private autoCompactContextWindow?: number;
  private manualCompactPrompt = false;
  private readonly reportedCompactions = new Set<string>();

  autoCompactThreshold(window?: number, reportedPercent?: number) {
    if (!this.autoCompact) return undefined;
    if (reportedPercent !== undefined) this.autoCompactPercent = reportedPercent;
    if (typeof window === "number" && Number.isFinite(window) && window > 0) this.autoCompactContextWindow = window;
    const size = this.autoCompactContextWindow ?? this.lastContextWindow
      ?? this.availableModels.find(model => model.modelId === this.currentModelId)?.totalContextTokens;
    return this.autoCompact(size, this.autoCompactPercent);
  }
  private contextGeneration = 0;
  private selectedContextWindow?: number;
  private contextWindowChanging = false;
  private contextSelectionStale = false;

  get contextWindowSelection(): ContextWindowSelection {
    const model = this.availableModels.find(m => m.modelId === this.currentModelId);
    const sizes = model?.contextWindowSizes ?? [];
    const version = this.opts.grokVersionVerified && parseGrokVersion(this.opts.grokVersion ?? "");
    const nativeRpc = !!version && compareVersionTuple(version, [1, 0, 46]) >= 0;
    const advertised = this.availableCommands.some(c => c.name === "context-window");
    const available = this.provider === "grok" && !!this.sessionId && sizes.length > 1 && (nativeRpc || advertised);
    return { sessionId: this.sessionId ?? "", modelId: this.currentModelId, generation: this.contextGeneration,
      sizes, defaultSize: sizes[0], selectedSize: this.selectedContextWindow, available,
      changing: this.contextWindowChanging, stale: this.contextSelectionStale,
      reason: available ? undefined : "This CLI session does not expose native context-window selection." };
  }

  private publishContextWindowSelection(): void {
    this.emit("contextWindowSelection", this.contextWindowSelection);
  }

  async setContextWindow(size: number, expected: Pick<ContextWindowSelection, "sessionId" | "modelId" | "generation">): Promise<void> {
    const current = this.contextWindowSelection;
    if (expected.sessionId !== current.sessionId || expected.modelId !== current.modelId || expected.generation !== current.generation)
      throw new Error("The context selection belongs to an older session or model. Please choose again.");
    if (!current.available || !current.sizes.includes(size)) throw new Error(current.reason ?? "This model does not offer that context size.");
    if (this.contextWindowChanging || [...this.pending.values()].some(p => p.isPrompt || p.method === "session/set_model" || p.method === "session/set_config_option" || p.method === "session/new" || p.method === "session/load" || p.method === "session/resume")) throw new Error("Wait for the current turn or context change to finish.");
    const previousUsed = this.lastContextUsed;
    const previousWindow = this.lastContextWindow;
    const previousSize = this.selectedContextWindow;
    const previousModelWindow = this.availableModels.find(m => m.modelId === current.modelId)?.totalContextTokens;
    this.contextWindowChanging = true;
    this.contextGeneration++;
    this.publishContextWindowSelection();
    const generation = this.contextGeneration;
    try {
      if (this.availableCommands.some(c => c.name === "context-window")) {
        await this.request("session/prompt", { sessionId: current.sessionId, prompt: [{ type: "text", text: `/context-window ${size}` }] });
      } else {
        // Native Windows CLI 1.0.46: measured set_model override + session/info confirmation.
        const result = await this.request("session/set_model", { sessionId: current.sessionId, modelId: current.modelId,
          _meta: { contextWindow: size, ...(this.currentReasoningEffort ? { reasoningEffort: this.currentReasoningEffort } : {}) } });
        if (!this.backend.modelSetSucceeded(result)) throw new Error("The CLI rejected the context-window change.");
      }
      const raw = await this.request("_x.ai/session/info", { sessionId: current.sessionId });
      const info = parseSessionInfoRpcResult(raw);
      if (generation !== this.contextGeneration || current.sessionId !== this.sessionId || current.modelId !== this.currentModelId)
        throw new Error("The session changed before the context-window update was confirmed.");
      if (!info || info.window !== size) throw new Error("The CLI did not confirm the requested context window. Refresh the session before trying again.");
      this.selectedContextWindow = size;
      this.contextSelectionStale = false;
      this.lastContextUsed = info.used;
      this.lastContextWindow = size;
      const model = this.availableModels.find(m => m.modelId === current.modelId);
      if (model) model.totalContextTokens = size;
      this.emit("contextUsage", info.used, size);
    } catch (error) {
      if (generation === this.contextGeneration) {
        this.selectedContextWindow = previousSize;
        this.contextSelectionStale = true;
        const model = this.availableModels.find(m => m.modelId === current.modelId);
        if (model) model.totalContextTokens = previousModelWindow;
        this.lastContextWindow = previousWindow;
        this.lastContextUsed = previousUsed;
        this.emit("contextUsage", previousUsed, previousWindow);
      }
      throw error;
    } finally {
      this.contextWindowChanging = false;
      this.publishContextWindowSelection();
    }
  }

  private resetContextSelection(): void {
    this.autoCompactPercent = undefined;
    this.autoCompactContextWindow = undefined;
    if (this.provider !== "grok") return;
    this.contextSelectionStale = false;
    this.contextGeneration++;
    this.selectedContextWindow = undefined;
    this.lastContextUsed = undefined;
    this.lastContextWindow = undefined;
  }

  private async refreshContextSelection(): Promise<void> {
    if (this.provider !== "grok") return;
    if (this.contextWindowSelection.sizes.length > 1) {
      try { await this.getSessionInfo(); }
      catch (error) { this.opts.log(`[context-window] ${(error as Error).message}`); }
    }
    this.publishContextWindowSelection();
  }

  /**
   * Remembered -32601 for `_x.ai/git/worktree/list`.
   *
   * A running CLI cannot grow a method, so the answer is settled for this
   * client's life. It is cached because this one is on a HOT path in a way the
   * other optional methods are not: `refreshWorktreeCache()` fires on every
   * `listSessions()`, so a CLI without the method paid a round trip and wrote a
   * log line every time the session list was built — bursts of identical
   * "CLI does not support" lines, seconds apart, drowning everything else in
   * the desktop log (owner-hit, 2026-09-21).
   */
  private worktreeListUnsupported = false;
  private currentSessionTitle?: string;
  /**
   * The session's effective reasoning effort. Seeded from the spawn flag
   * (`opts.effort`), updated by a live `setReasoningEffort`, and CARRIED through a
   * compatible `setModel` (a model switch that omits it lets the server resolve
   * the new model's default, silently dropping a live override). `""`/undefined =
   * the model default (nothing to carry).
   */
  currentReasoningEffort?: string;

  /**
   * Tool-call ids known to be media generations (`/imagine`, `/imagine-video`).
   * grok's image_gen / image_to_video tools report their output as a JSON-in-text
   * path on the *completed* update, whose title is null — so we remember the id
   * from the initial titled call to recognize the result. See
   * research/image-generation.md.
   */
  private mediaGenCallIds = new Set<string>();

  /**
   * terminalId → the command that terminal is running. The chat shows each
   * finished command's full output as the row's expandable detail (#41); the
   * snapshot is taken at `terminal/release`, when the buffer holds exactly
   * what grok itself received (same byte cap).
   */
  private terminalCommands = new Map<string, string>();

  /**
   * Plan-accepted bit used by permission handling (`effectivePlanActive`).
   * For grok (`usesClientPlanGate`) it is also the fs/terminal safety gate.
   * A successful Plan RPC commits it in the response hook so a later line
   * in the same stdout chunk already sees Plan.
   */
  planActive = false;

  /** Set by the host to satisfy server→client fs requests. */
  fsRead?: FsReadHandler;
  fsWrite?: FsWriteHandler;
  /** Set by the host to satisfy server→client terminal/* requests. */
  terminal?: TerminalHandler;

  get cliPath(): string { return this.opts.cliPath; }

  constructor(private opts: AcpClientOptions) {
    super();
    this.backend = opts.backend ?? grokBackend;
    this.steering = this.backend.steeringCapabilities(undefined, opts);
    this.provider = this.backend.provider;
    this.usesClientPlanGate = this.backend.usesClientPlanGate;
    this.currentReasoningEffort = this.opts.effort || undefined;
    this.timeouts = resolveAcpTimeouts(opts.timeouts);
  }

  async start(): Promise<void> {
    if (this.provider === "codex" && this.opts.headlessHelper?.mode === "read") {
      throw new Error("Codex read helpers require the native read-only sandbox.");
    }
    if (this.provider === "agy" && this.opts.headlessHelper?.mode === "read") {
      throw new Error("Antigravity read helpers require the headless CLI with permission overrides.");
    }
    this.opts.signal?.throwIfAborted();
    this.opts.signal?.addEventListener("abort", this.onAbort, { once: true });
    const spawnSpec = this.backend.spawn({
      cliPath: this.opts.cliPath,
      cwd: this.opts.cwd,
      effort: this.opts.effort,
      env: this.opts.env ?? process.env,
      headlessHelper: !!this.opts.headlessHelper,
      compactAt: this.opts.compactAt,
      modelId: this.opts.modelId,
      modelWindow: this.opts.modelWindow,
    });
    this.autoCompact = spawnSpec.autoCompact;
    const helper = this.opts.headlessHelper;
    const args = helper && this.provider === "grok"
      ? ["--no-memory", "--no-subagents", "--tools", helper.mode === "read"
        ? "read_file,list_dir,grep,glob,ask_user_question"
        : "read_file,list_dir,grep,glob,ask_user_question,write_file,edit_file,apply_patch,run_terminal_command,get_command_or_subagent_output",
        ...spawnSpec.args.filter(arg => arg !== "--no-leader").flatMap(arg => arg === "agent" ? ["agent", "--no-leader"] : [arg])]
      : spawnSpec.args;
    const env = helper && this.provider === "vibe" ? {
      ...spawnSpec.env,
      VIBE_MCP_SERVERS: "[]",
      VIBE_DISABLED_TOOLS: "[]",
      VIBE_ENABLED_TOOLS: JSON.stringify(helper.mode === "read" ? ["read_file", "grep", "ask_user_question"]
        : ["read_file", "grep", "write_file", "edit", "bash", "git_bash", "windows_shell", "experimental_bash",
          "todo", "ask_user_question"]),
    } : spawnSpec.env;
    const needsShell = this.provider === "grok"
      ? grokCliNeedsShell(this.opts.cliPath)
      : spawnSpec.shell;

    this.opts.log(`spawning ${spawnSpec.command} ${args.join(" ")} (cwd=${this.opts.cwd})`);
    // Node 18+ refuses to spawn .cmd/.bat without `shell: true` on Windows
    // (CVE-2024-27980). Enable shell mode for those so installs that resolve to
    // a .cmd shim (e.g. some package managers, our test fake-CLI) still work.
    const releaseVibe = this.provider === "vibe" ? leaseManagedVibe(this.opts.cliPath) : () => {};
    try {
      this.proc = spawn(spawnSpec.command, args, {
        cwd: this.opts.cwd,
        env,
        shell: needsShell,
      });
    } catch (error) {
      releaseVibe();
      throw error;
    }
    this.proc.once("close", releaseVibe);

    this.rl = createInterface({ input: this.proc.stdout });
    this.rl.on("line", (line) => this.onLine(line));

    // Without an `error` listener, an async write failure on the stdin pipe
    // (EPIPE / ERR_STREAM_DESTROYED after the CLI exits) becomes an uncaught
    // exception that crashes the extension host. Swallow it here; `writeLine`
    // handles the synchronous path.
    this.proc.stdin.on("error", (err) => {
      this.opts.log(`[acp] stdin error: ${(err as Error).message}`);
    });

    this.proc.stderr.on("data", (d) => {
      if (this.privateAgyFork || this.deepseekConnectorDiagnosticsPrivate) return;
      const raw = d.toString();
      const text = this.opts.redactInbound?.(raw) ?? raw;
      this.opts.log(`[stderr] ${text}`);
      this.emit("stderr", text);
    });
    this.proc.on("exit", (code) => {
      this.opts.log(`${this.backend.processName} exited with code ${code}`);
      // Drop the process handle so later writes are skipped rather than hitting
      // a destroyed pipe (`this.proc?` alone stays truthy after exit).
      this.proc = undefined;
      this.processExited = true;
      this.disconnectBackgroundCommands();
    });
    // Wait for `close`, not merely `exit`, before rejecting pending requests and
    // notifying the host. Node may emit `exit` while stdout is still draining;
    // a final successful interject response must be parsed before exit recovery
    // decides whether its user text still needs to be reclaimed.
    this.proc.on("close", (code) => {
      this.processExited = true;
      this.disconnectBackgroundCommands();
      this.opts.signal?.removeEventListener("abort", this.onAbort);
      this.disposeMcpFiles();
      for (const [id, p] of this.pending) {
        this.pending.delete(id);
        if (p.timer) clearTimeout(p.timer);
        p.reject(new Error(`${this.backend.processName} exited (code ${code})`));
      }
      this.finishHooks();
      this.emit("exit", code);
    });
    this.proc.on("error", (err) => {
      this.opts.log(`spawn error: ${err.message}`);
      // Warm-up clients only await start(); an unhandled "error" event throws.
      if (this.listenerCount("error") > 0) this.emit("error", err);
    });

    const init = await this.request("initialize", {
      protocolVersion: 1,
      clientCapabilities: acpClientCapabilities(
        this.provider,
        this.opts.grokVersion,
        this.opts.grokVersionVerified === true,
        !!this.opts.headlessHelper,
      ),
    }, undefined, this.opts.initializeTimeoutMs);
    this.steering = this.backend.steeringCapabilities(init, this.opts);
    this.forkAdvertised = advertisedFork(init);
    if (this.provider === "vibe") this.vibeCloseAdvertised = !!init?.agentCapabilities?.sessionCapabilities?.close;
    const imageModels = init?._meta?.["afkpilot/imageModels"];
    if (this.provider === "deepseek" && init?.agentCapabilities?.promptCapabilities?.image === true && Array.isArray(imageModels)) {
      this.deepseekImageModels = new Set(imageModels.filter((id: unknown) => typeof id === "string"));
    }
    this.emit("initialized", init);
    const auth = this.opts.startupAuth;
    if (auth) await this.authenticate(auth.methodId, this.timeouts.requestTimeoutMs);
  }

  private async mcpServersForSession(value = this.opts.mcpServers): Promise<AcpMcpServer[]> {
    if (typeof value === "function") return await value((dispose) => {
      if (this.mcpFilesDisposed) dispose();
      else this.mcpFileDisposers.add(dispose);
    });
    return Array.isArray(value) ? value : [];
  }

  private async requestSessionWithMcp(method: "session/new" | "session/load" | "session/resume", params: Record<string, unknown>) {
    if (this.opts.headlessHelper) return this.request(method, { ...params, mcpServers: [] });
    let connectors: AcpMcpServer[] = [];
    this.connectorNotice = undefined;
    this.deepseekAgentMessaging = false;
    this.hasAgentMessaging = false;
    let preparationFailed = false;
    try {
      if (this.opts.clientMcpServers) connectors = await this.mcpServersForSession(this.opts.clientMcpServers);
    } catch {
      preparationFailed = true;
      this.opts.log("[mcp] Could not prepare connectors. Starting the conversation without them.");
    }
    const sessionServers = await this.mcpServersForSession();
    const helperServer = sessionServers.find(server => server.name === AGENT_MCP_SERVER_NAME
      && "env" in server && server.env?.some(value => value.name === "AFKPILOT_MCP_HELPERS" && value.value === "1"));
    if (this.provider === "claude" && helperServer && "env" in helperServer) {
      const agents = (helperServer.env.find(entry => entry.name === HELPER_AGENTS_ENV)?.value ?? "").split(",").filter(isInternalProvider);
      // The system-prompt preset carries the same routing guidance into the
      // Claude SDK even when MCP discovery defers the tool descriptions.
      params = { ...params, _meta: { ...params._meta as object,
        systemPrompt: { append: `${HELPER_TOOL_ORDER} ${helperRoster(agents)} ${agents.includes("vibe") ? "For ‘let Mistral write the tests’, use agent=vibe. " : ""}Use tool discovery if the tools are deferred.` },
      } };
    }
    if (this.provider === "deepseek") {
      const { connectorLabel, prepareDeepSeekConnectors } = await import("./deepseek-connectors");
      const all = [...connectors, ...sessionServers];
      this.deepseekConnectorDiagnosticsPrivate ||= all.length > 0;
      const { servers, leftOut } = await prepareDeepSeekConnectors(all, this.opts.cwd, this.opts.env ?? process.env, this.opts.signal);
      if (preparationFailed) leftOut.push("Some connectors (couldn't prepare them)");
      let raw: any;
      let retried = false;
      try {
        this.deepseekConnectorStartAttempt = servers.length > 0;
        raw = await this.request(method, { ...params, mcpServers: servers });
      } catch (error) {
        // The pinned bridge rolls back failed startup on both new and resume.
        // Only retry an answered RPC, never an ambiguous timeout/disconnect.
        if (!servers.length || this.opts.signal?.aborted || typeof (error as any)?.code !== "number") throw error;
        leftOut.push(...servers.map(server => `${connectorLabel(server)} (couldn't open with connectors)`));
        this.deepseekConnectorStartAttempt = false;
        retried = true;
        raw = await this.request(method, { ...params, mcpServers: [] });
      } finally {
        this.deepseekConnectorStartAttempt = false;
      }
      if (leftOut.length) this.connectorNotice = `${retried ? "Opened without connectors. " : ""}Left out: ${leftOut.join(", ")}. Check your connectors in Settings.`;
      this.deepseekAgentMessaging = !retried && servers.some(server => server.name === AGENT_MCP_SERVER_NAME);
      this.hasAgentMessaging = this.deepseekAgentMessaging;
      return raw;
    }
    let raw: any;
    try {
      raw = await this.request(method, { ...params, mcpServers: [...connectors, ...sessionServers] });
    } catch (error) {
      const { code, message } = (error ?? {}) as { code?: number; message?: string };
      // Retry an explicit connector rejection, where the CLI answered the RPC.
      // A timeout or disconnect can leave a newly created conversation behind.
      if (!connectors.length || this.opts.signal?.aborted || typeof code !== "number"
        || this.backend.isCredentialError(error) || (code !== -32602 && !/\b(?:mcp|connector)\b/i.test(message ?? ""))) throw error;
      this.opts.log("[mcp] The agent refused the connector configuration. Retrying without connectors.");
      raw = await this.request(method, { ...params, mcpServers: sessionServers });
    }
    this.hasAgentMessaging = sessionServers.some(server => server.name === AGENT_MCP_SERVER_NAME)
      && (this.provider !== "muse" || raw?._meta?.museAgentMessaging === true);
    const agentServer = sessionServers.find(server => server.name === AGENT_MCP_SERVER_NAME);
    this.toolNoteSent = false;
    this.toolNote = agentServer && "env" in agentServer
      ? hiddenToolsNote(this.provider, !!helperServer, !agentServer.env?.some(entry => entry.name === "AFKPILOT_MCP_NO_SECRET_ASK")) : undefined;
    return raw;
  }

  private readonly mcpFileDisposers = new Set<() => void>();
  private mcpFilesDisposed = false;

  private disposeMcpFiles(): void {
    this.mcpFilesDisposed = true;
    for (const dispose of this.mcpFileDisposers) {
      try { dispose(); } catch { /* best-effort */ }
    }
    this.mcpFileDisposers.clear();
  }

  async newSession(modelId?: string): Promise<{ sessionId: string }> {
    this.delegatedStops.clear();
    if (this.contextWindowChanging) throw new Error("Wait for the context-window change to finish.");
    this.currentPermissionModeId = undefined;
    this.backgroundCommands.reset();
    this.liveCommandOutput.reset();
    this.museFollowUpId = undefined;
    this.museFollowUpsSeen.clear();
    this.currentGoal = undefined;
    this.openingSession = true;
    let raw: any;
    const open = () => this.requestSessionWithMcp("session/new", {
      cwd: this.opts.cwd,
      ...this.backend.sessionParams?.(this.opts.cwd),
      ...this.handoffSessionParams(),
      ...(this.opts.headlessHelper && this.provider === "claude" ? { _meta: { claudeCode: { options: {
        settingSources: [], strictMcpConfig: true, persistSession: false,
        disallowedTools: ["EnterPlanMode", "ExitPlanMode"],
        ...(this.opts.headlessHelper.mode === "read" ? { tools: ["Read", "Glob", "Grep", "AskUserQuestion"] }
          : { tools: ["Read", "Glob", "Grep", "Write", "Edit", "MultiEdit", "Bash", "AskUserQuestion"] }),
      } } } } : {}),
    });
    try {
      raw = await open();
      if (typeof raw?.sessionId === "string") this.opts.headlessHelper?.hideSession(raw.sessionId);
      const source = this.provider === "vibe" ? this.opts.worktreeOf : undefined;
      const offer = source && vibeWorkspaceTrustOffer(raw);
      if (offer && await this.copyVibeTrust(offer.trust === "trust_repo" ? source.repository : source.folder, raw.sessionId, offer.trust)) {
        // Vibe reads a project's files only in a chat opened after the decision.
        const untrusted = raw.sessionId;
        raw = await open();
        void this.request("session/delete", { sessionId: untrusted }).catch(() => {});
      }
    } finally {
      this.openingSession = false;
    }
    if (this.provider === "vibe") { this.vibeTrust = vibeWorkspaceTrustOffer(raw); this.vibeKnownUserIds.clear(); }
    const res = this.backend.normalizeSessionResponse(raw);
    this.sessionId = res.sessionId;
    if (this.backend.backgroundCommands) void this.refreshCommands();
    else await this.refreshCommands();
    this.resetContextSelection();
    this.availableModels = advertisedModels(res.models?.availableModels, this.provider);
    this.currentModelId = resolveModelId(res.models?.currentModelId, this.availableModels);
    // The active session effort is authoritative from the advertised current
    // model (grok stamps SessionHandle.reasoning_effort onto it); fall back to
    // the spawn flag only when it's absent.
    this.currentReasoningEffort =
      this.availableModels.find((m) => m.modelId === this.currentModelId)?.reasoningEffort ||
      (this.opts.headlessHelper ? undefined : this.opts.effort) ||
      undefined;
    // Adapters take effort as an RPC AFTER session/new (below), so what the CLI
    // just advertised is its own config default -- while `session` is the frame
    // that publishes the catalog the picker reads. Emitting the default and
    // applying the request a moment later is why a Codex effort change snapped
    // back: the strip showed gpt-6-astra's configured `ultra` again, and nothing
    // afterwards corrects it (setReasoningEffort emits no event, and the
    // `modelChanged` a model switch emits keeps an in-ladder level). Publish the
    // level this session is about to be configured with -- but only one the
    // model actually offers, since an off-menu level is refused below and the
    // CLI's own value is then the honest thing to show.
    const requestedEffort = this.opts.effortForModel?.(this.currentModelId) ?? this.opts.effort;
    if (requestedEffort && this.provider !== "grok" && !this.opts.headlessHelper) {
      const current = this.availableModels.find((m) => m.modelId === this.currentModelId);
      if (current?.reasoningEfforts?.includes(requestedEffort)) {
        this.currentReasoningEffort = requestedEffort;
        current.reasoningEffort = requestedEffort;
      }
    }
    // Grok's TOML default can override the spawn flag in session/new's
    // effective state. Apply the preference to the session itself before its
    // catalog reaches the picker (#162, #164) -- but only on the model the
    // session keeps. When a switch to a listed model follows, the switch
    // carries the level: set here first, it lands on the default model, which
    // may not offer it, and the switch then carries the default's level
    // instead (#243). A model the CLI no longer lists may be refused, so the
    // default keeps the level as before.
    const wantedModel = this.provider === "vibe"
      ? [modelId, VIBE_DEFAULT_MODEL].find(id => this.availableModels.some(model => model.modelId === id))
      : modelId;
    const switching = !!wantedModel && wantedModel !== this.currentModelId;
    const switchCarries = switching && this.availableModels.some((m) => m.modelId === wantedModel);
    if (requestedEffort && this.provider === "grok" && !switchCarries && this.currentModelSupportsEffort()) {
      try {
        await this.setReasoningEffort(requestedEffort);
      } catch (err) {
        this.opts.log(`[acp] Failed to set reasoning effort to ${requestedEffort}: ${(err as Error).message}.`);
      }
    }
    if (this.provider === "muse" && res?.modes?.currentModeId) {
      this.currentModeId = res.modes.currentModeId;
      this.emit("modeChanged", this.currentModeId);
    }
    this.readCodexMode(res);
    this.readNativeApprovalMode(res);
    this.emit("session", res);
    if (this.backend.sessionOwnedConfig && this.lastContextWindow !== undefined) this.emit("contextUsage", this.lastContextUsed, this.lastContextWindow);

    if (wantedModel && switching) {
      try {
        await this.setModel(wantedModel, this.provider === "grok" && switchCarries ? requestedEffort : undefined);
      } catch (err) {
        this.opts.log(`[acp] Failed to set model to ${wantedModel}: ${(err as Error).message}. Falling back to default model ${this.currentModelId}.`);
      }
    }
    // Spawn `--reasoning-effort` is grok-only. Adapters take effort as a
    // session config option after session/new — recording `opts.effort`
    // locally without this RPC left the UI showing a level Claude/Codex
    // were not running.
    const selectedEffort = this.opts.effortForModel?.(this.currentModelId) ?? this.opts.effort;
    if (selectedEffort && this.provider !== "grok") {
      const announced = this.currentReasoningEffort;
      try {
        await this.setReasoningEffort(selectedEffort);
        // A startup model switch can report the CLI default. The separate
        // effort write is silent, so correct the picker with the accepted level.
        if (announced !== this.currentReasoningEffort) this.emit("modelChanged", this.currentModelId);
      } catch (err) {
        this.opts.log(`[acp] Failed to set reasoning effort to ${selectedEffort}: ${(err as Error).message}.`);
      }
    }
    await this.refreshContextSelection();
    return { sessionId: res.sessionId };
  }

  async prepareHeadlessHelper(effort?: string): Promise<void> {
    const helper = this.opts.headlessHelper;
    if (!helper) throw new Error("Missing helper policy.");
    if (this.vibeTrust) {
      this.emit("helperRefused", "Folder trust was declined. " + HELPER_DECLINE);
      await this.decideVibeTrust("decline");
    }
    if (helper.mode === "read") {
      if (this.provider === "grok" || this.provider === "claude") await this.setMode("plan");
      else if (this.provider === "vibe") await this.setMode("agent");
      // Muse and DeepSeek set their read-only posture on the serving process.
      else if (this.provider !== "muse" && this.provider !== "deepseek") {
        throw new Error(`${this.backend.processName} has no verified read-only mode for helpers.`);
      }
    } else {
      if (this.provider === "codex") await this.setMode("agent-full-access");
      if (this.provider === "grok") await this.setMode("default");
      if (this.provider === "claude" || this.provider === "agy" || this.provider === "vibe") await this.setMode("agent");
    }
    if (effort && effort !== this.currentReasoningEffort) await this.setReasoningEffort(effort).catch(() => false);
  }

  async loadSession(sessionId: string, modelId?: string, resumeOnly = false): Promise<{ sessionId: string }> {
    this.delegatedStops.clear();
    if (this.contextWindowChanging) throw new Error("Wait for the context-window change to finish.");
    this.currentPermissionModeId = undefined;
    this.backgroundCommands.reset();
    this.liveCommandOutput.reset();
    this.museFollowUpId = undefined;
    this.museFollowUpsSeen.clear();
    // Replay precedes the response and may use a different parent wire ID.
    // Only an explicit spawn identifies a child until the load completes.
    this.loadingChildSessionIds = new Set();
    this.loadingSessionId = sessionId;
    if (this.provider === "vibe") { this.vibeKnownUserIds.clear(); this.vibeReplayUserId = undefined; }
    this.replayedAgyHandoff = false;
    if (this.provider === "agy" && this.opts.agyFork) this.privateAgyFork = true;
    this.privateContinuation = this.opts.continuation === true;
    this.currentGoal = undefined;
    this.hookCalls.reset();
    let raw: any;
    try {
      if (this.backend.prepareChildReplay) {
        try {
          this.childHistoryReplay = await this.backend.prepareChildReplay(sessionId, this.opts.cwd);
        } catch (error) {
          this.opts.log(`[acp] Could not read child history for session ${sessionId}: ${(error as Error).message}`);
        }
      }
      raw = await this.requestSessionWithMcp(resumeOnly || this.provider === "deepseek" ? "session/resume" : "session/load", {
        sessionId, cwd: this.opts.cwd, ...this.backend.sessionParams?.(this.opts.cwd), ...this.handoffSessionParams(),
      });
      // The replay is the session's past turns; whatever the backend still
      // holds open from it is settled, inside the host's replay window.
      this.endTurn("completed");
    } finally {
      this.childHistoryReplay = undefined;
      this.loadingChildSessionIds = undefined;
      this.loadingSessionId = undefined;
    }
    if (this.provider === "vibe") this.vibeTrust = vibeWorkspaceTrustOffer(raw);
    const res = this.backend.normalizeSessionResponse(raw);
    this.sessionId = sessionId;
    if (this.backend.backgroundCommands) void this.refreshCommands();
    else await this.refreshCommands();
    this.resetContextSelection();
    if (res?.models?.availableModels) {
      this.availableModels = advertisedModels(res.models.availableModels, this.provider);
    }
    this.currentModelId =
      resolveModelId(res?.models?.currentModelId, this.availableModels) ?? this.currentModelId;
    // Restore the session's persisted effort from the advertised current model —
    // NOT the global spawn default — so a later model switch carries the real
    // session override, not a stale global value.
    const loadedEffort = this.availableModels.find((m) => m.modelId === this.currentModelId)?.reasoningEffort;
    if (loadedEffort) this.currentReasoningEffort = loadedEffort;
    if (this.provider === "muse" && res?.modes?.currentModeId) {
      this.currentModeId = res.modes.currentModeId;
      this.emit("modeChanged", this.currentModeId);
    }
    this.readCodexMode(res);
    this.readNativeApprovalMode(res);
    this.emit("session", { sessionId, ...(res ?? {}) });
    if (this.backend.sessionOwnedConfig && this.lastContextWindow !== undefined) this.emit("contextUsage", this.lastContextUsed, this.lastContextWindow);
    this.emit("sessionLoaded", { sessionId });
    // Keep Codex's answer until the host reconciles it with the last turn
    // or an unsent pick. The project's new-chat default has no say here.
    const restoredCodexModel = this.provider === "codex" && res?.models?.currentModelId;
    if (!this.backend.sessionOwnedConfig && !restoredCodexModel && modelId && modelId !== this.currentModelId) {
      try {
        await this.setModel(modelId);
      } catch (err) {
        this.opts.log(`[acp] Failed to set model to ${modelId}: ${(err as Error).message}. Keeping ${this.currentModelId}.`);
      }
    }
    await this.refreshContextSelection();
    return { sessionId };
  }

  vibeTrust?: VibeTrustOffer;
  private vibeReplay?: any[];
  private vibeCloseAdvertised = false;
  private vibeKnownUserIds = new Set<string>();
  private vibeReplayUserId?: string;
  lastVibePromptId?: string;

  /** Read an already attached Vibe session without routing any of the replay as live output. */
  async readVibeReplay(): Promise<any[]> {
    if (this.provider !== "vibe" || !this.sessionId || this.prompting || this.vibeQuestions.size || this.vibeReplay)
      throw new Error("Wait for the current turn to finish.");
    const updates: any[] = [];
    this.vibeReplay = updates;
    try {
      await this.request("session/load", { sessionId: this.sessionId, cwd: this.opts.cwd, mcpServers: [] });
      return updates;
    } finally { this.vibeReplay = undefined; }
  }

  private async learnVibePromptId(prompt: PromptContentBlock[]): Promise<void> {
    this.lastVibePromptId = undefined;
    try {
      const updates = await this.readVibeReplay();
      const users = new Map<string, string>();
      for (const update of updates) {
        if (update.sessionUpdate === "user_message_chunk" && typeof update.messageId === "string")
          users.set(update.messageId, (users.get(update.messageId) ?? "") + (update.content?.text ?? ""));
      }
      const text = prompt.filter(block => block.type === "text").map(block => block.text).join("\n\n");
      const matches = [...users].filter(([id, value]) => !this.vibeKnownUserIds.has(id) && value === text);
      if (matches.length === 1) this.lastVibePromptId = matches[0][0];
      this.vibeKnownUserIds = new Set(users.keys());
    } catch { /* The turn succeeded. A later replay can recover its history. */ }
  }

  async vibeRewindPreview(messageId: string): Promise<string[]> {
    if (this.provider !== "vibe" || !this.sessionId || this.prompting || this.vibeQuestions.size)
      throw new Error("Wait for the current turn to finish.");
    const response = await this.request("_rewind/preview", { sessionId: this.sessionId, messageId });
    if (!Array.isArray(response?.paths) || !response.paths.every((p: unknown) => typeof p === "string"))
      throw new Error("Vibe did not return the file list.");
    return response.paths;
  }

  async rewindVibe(messageId: string, restoreFiles: boolean): Promise<{ messageContent: string; restoredPaths: string[]; restoreErrors: unknown[] }> {
    if (this.provider !== "vibe" || !this.sessionId || this.prompting || this.vibeQuestions.size)
      throw new Error("Wait for the current turn to finish.");
    const result = await this.request("_rewind/to", { sessionId: this.sessionId, messageId, restoreFiles });
    this.toolNoteSent = false; // the message that carried it may be gone
    if (typeof result?.messageContent !== "string" || !Array.isArray(result?.restoredPaths) || !Array.isArray(result?.restoreErrors))
      throw new Error("Vibe did not return a restore result.");
    return result;
  }

  /** A worktree gets the trust its original folder has in Vibe, never more. On any doubt the chat asks. */
  private async copyVibeTrust(original: string, sessionId: string, decision: VibeTrustDecision): Promise<boolean> {
    try {
      if ((await this.request("_trust/status", { sessionId, cwd: original }))?.trust_status !== "trusted") return false;
      return (await this.request("_trust/decision", { sessionId, cwd: this.opts.cwd, decision }))?.trust_status === "trusted";
    } catch { return false; }
  }

  async decideVibeTrust(decision: VibeTrustDecision): Promise<boolean> {
    if (this.provider !== "vibe" || !this.sessionId || !this.vibeTrust ||
        decision !== "decline" && decision !== this.vibeTrust.trust) return false;
    const reply = await this.request("_trust/decision", { sessionId: this.sessionId, cwd: this.opts.cwd, decision });
    if (decision !== "decline" && reply?.trust_status !== "trusted") return false;
    this.vibeTrust = undefined;
    return true;
  }

  get nativeApprovalModes(): boolean { return this.backend.nativeApprovalModes === true; }
  /** Opened as another agent's continuation, so the first prompt may carry its handoff. */
  get continuation(): boolean { return this.opts.continuation === true; }
  get pickerModes() { return this.backend.pickerModes; }
  get hasNativeCompactCommand(): boolean {
    return this.backend.nativeCompactCommand === true && this.availableCommands.some(command => command.name === "compact");
  }
  get ownsSteeringQueue(): boolean { return this.backend.ownsSteeringQueue === true; }

  private readNativeApprovalMode(response: unknown): void {
    if (!this.nativeApprovalModes) return;
    const { modeId } = this.backend.configState(response, {});
    if (!modeId) return;
    this.currentModeId = modeId;
    this.emit("modeChanged", modeId);
  }

  private readConfigState(response: unknown, fallback: BackendConfigState): BackendConfigState {
    const state = this.backend.configState(response, fallback);
    // Permission can change while the displayed mode stays Plan. Partial
    // updates to other options leave the last reported preset intact.
    if (state.permissionModeId !== undefined) this.currentPermissionModeId = state.permissionModeId;
    return state;
  }

  private readCodexMode(response: unknown, fallback = this.currentModeId): void {
    if (this.provider !== "codex") return;
    const { modeId } = this.readConfigState(response, { modeId: fallback });
    if (!modeId || modeId === this.currentModeId) return;
    this.currentModeId = modeId;
    this.emit("modeChanged", modeId);
  }

  /** `preferredEffort` is the level the person last used on THIS model; it
   *  wins over the live level when the target offers it, so going back to a
   *  model brings back its own effort rather than the one just used elsewhere. */
  async setModel(modelId: string, preferredEffort?: string): Promise<void> {
    if (this.contextWindowChanging) throw new Error("Wait for the context-window change to finish.");
    if (!this.sessionId) throw new Error("no session");
    // Carry the live effort override through a compatible switch — a bare
    // set_model lets the server resolve the new model's default effort, silently
    // dropping a prior live setReasoningEffort. But ONLY carry a level the TARGET
    // model offers: the CLI gates its flag on the per-model effort menu yet does
    // NOT menu-check a `_meta` override, so carrying an off-menu level could reach
    // the backend and 400. If the target advertises no menu, don't carry (let the
    // server resolve its default) rather than risk an off-menu value.
    const target = this.availableModels.find((m) => m.modelId === modelId);
    const offered = (level: string | undefined): level is string =>
      !!level && Array.isArray(target?.reasoningEfforts) && target!.reasoningEfforts.includes(level);
    const before = this.currentReasoningEffort;
    const restore = !this.backend.sessionOwnedConfig && offered(preferredEffort) && target?.supportsReasoningEffort === true ? preferredEffort : undefined;
    const level = restore ?? (offered(before) ? before : undefined);
    const call = this.backend.setModel(this.sessionId, modelId, level);
    const res = await this.request(call.method, call.params);
    const state = this.readConfigState(res, {
      modelId,
      reasoningEffort: level,
      modeId: this.currentModeId,
    });
    const ok = res?._meta?.model?.Ok;
    if (this.backend.modelSetSucceeded(res)) {
      // grok's set_model echoes a *versioned* id ("grok-build-0.1") that carries no
      // name or context size and isn't in availableModels ("grok-build"). We
      // requested a list id (the picker only ever offers list ids), so anchor to
      // that — it always resolves to a name + context window. Only if the requested
      // id somehow isn't in the list (e.g. a stale grok.defaultModel) do we fall
      // back to normalizing grok's echo.
      const requestedInList = this.availableModels.some((m) => m.modelId === modelId);
      this.currentModelId = this.provider === "grok"
        ? (requestedInList ? modelId : (resolveModelId(ok, this.availableModels) ?? ok))
        : (state.modelId ?? modelId);
      if (this.provider !== "grok") {
        this.currentReasoningEffort = state.reasoningEffort;
        this.currentModeId = state.modeId;
        const current = this.availableModels.find((entry) => entry.modelId === this.currentModelId);
        if (current) current.reasoningEffort = this.currentReasoningEffort;
        // Adapters take the model alone and keep the session's own level
        // (Claude's pinned effort, Codex's carried one), so a level this model
        // remembers has to be stated on its own, before the change is announced.
        if (restore && restore !== before) {
          try {
            await this.setReasoningEffort(restore);
          } catch (err) {
            this.opts.log(`[acp] Failed to restore reasoning effort ${restore} on ${modelId}: ${(err as Error).message}.`);
          }
        }
      }
      this.resetContextSelection();
      if (this.autoCompact && this.provider !== "grok" && !this.backend.sessionOwnedConfig) this.lastContextWindow = undefined;
      this.emit("modelChanged", this.currentModelId);
      await this.refreshContextSelection();
    }
  }

  /** Whether the current model advertises per-session reasoning effort
   *  (`models[]._meta.supportsReasoningEffort`) — the gate for changing effort
   *  live via `setReasoningEffort` instead of restarting the process. */
  currentModelSupportsEffort(): boolean {
    return !!this.availableModels.find((m) => m.modelId === this.currentModelId)?.supportsReasoningEffort;
  }

  /** Change reasoning effort on the LIVE session — no process restart — via
   *  `session/set_model` with `_meta.reasoningEffort` (the same model id + an
   *  effort override; grok applies and persists it per-session, confirmed on
   *  0.2.101). Only a real, non-empty effort can be set this way — unsetting back
   *  to default still needs a fresh spawn without `--reasoning-effort`. Caller
   *  falls back to a restart on `false`/throw.
   *
   *  Return caveat: the boolean means the CLI *accepted the set_model call*
   *  (`_meta.model.Ok`) — the caller gates on the model advertising
   *  `supportsReasoningEffort`. Whether the effort was actually APPLIED is
   *  reflected authoritatively by the `model_changed` notification (handled in
   *  the session_notification path), which carries the EFFECTIVE effort and
   *  updates `currentReasoningEffort`. We deliberately DON'T set that field
   *  optimistically here: the CLI emits `model_changed` BEFORE the set_model
   *  response, so an optimistic post-response write would clobber the true value
   *  on a build that resolved the effort differently. */
  async setReasoningEffort(level: string): Promise<boolean> {
    if (this.contextWindowChanging) throw new Error("Wait for the context-window change to finish.");
    if (!this.sessionId) throw new Error("no session");
    if (!level) return false; // "" = unset → cannot be expressed as an override
    const call = this.backend.setReasoningEffort(this.sessionId, this.currentModelId, level);
    if (!call) return false;
    const res = await this.request(call.method, call.params);
    const accepted = this.backend.modelSetSucceeded(res);
    if (accepted && this.provider !== "grok") {
      const state = this.readConfigState(res, {
        modelId: this.currentModelId,
        reasoningEffort: level,
        modeId: this.currentModeId,
      });
      this.currentModelId = state.modelId ?? this.currentModelId;
      this.currentReasoningEffort = state.reasoningEffort;
      this.currentModeId = state.modeId;
      const current = this.availableModels.find((entry) => entry.modelId === this.currentModelId);
      if (current) current.reasoningEffort = this.currentReasoningEffort;
    }
    return accepted;
  }

  async setMode(modeId: string): Promise<void> {
    if (this.contextWindowChanging) throw new Error("Wait for the context-window change to finish.");
    if (!this.sessionId) throw new Error("no session");
    const call = this.backend.setMode(this.sessionId, modeId);
    let codexModeRead = false;
    const res = await this.request(call.method, call.params, (reply) => {
      // The host still raises session chrome after this await. readline can
      // deliver a later ACP line in this same turn, so the Plan-accepted bit
      // has to land here — after a successful reply, before the next onLine.
      // Grok needs the fs/terminal gate up; Codex/Claude need the same bit so
      // Auto accept cannot grant a same-chunk request_permission (plan review
      // is one). usesClientPlanGate still decides whether writes/terminals
      // are blocked.
      if (modeId === "plan") this.planActive = true;
      // An approval arriving on the next line must already see the new preset.
      if (this.provider === "codex") {
        this.readCodexMode(reply, modeId);
        codexModeRead = true;
      }
    });
    const state = this.backend.configState(res, {
      modelId: this.currentModelId,
      reasoningEffort: this.currentReasoningEffort,
      modeId,
    });
    if (this.provider !== "grok" && state.modeId) {
      const emitMode = this.provider !== "codex" || state.modeId !== this.currentModeId;
      this.currentModelId = state.modelId ?? this.currentModelId;
      this.currentReasoningEffort = state.reasoningEffort;
      const current = this.availableModels.find((entry) => entry.modelId === this.currentModelId);
      if (current) current.reasoningEffort = this.currentReasoningEffort;
      if (!codexModeRead) {
        this.currentModeId = state.modeId;
        if (emitMode) this.emit("modeChanged", state.modeId);
      }
    }
  }

  private commandsRefresh?: Promise<void>;
  refreshCommands(): Promise<void> {
    if (!this.backend.availableCommands || !this.sessionId) return Promise.resolve();
    if (this.commandsRefresh) return this.commandsRefresh;
    const pending = this.refreshBackendCommands();
    this.commandsRefresh = pending;
    void pending.finally(() => { if (this.commandsRefresh === pending) this.commandsRefresh = undefined; });
    return pending;
  }

  private async refreshBackendCommands(): Promise<void> {
    const sessionId = this.sessionId;
    try {
      const commands = await this.backend.availableCommands!(this.opts.cwd, this.opts.log);
      if (this.sessionId !== sessionId) return;
      this.routeUpdate({ sessionUpdate: "available_commands_update", availableCommands: commands }, undefined);
    } catch (error) {
      this.opts.log(`[acp] Could not refresh commands: ${(error as Error).message}`);
    }
  }

  private handoffSessionParams(): Record<string, unknown> {
    return this.provider === "claude" && this.opts.claudeHandoffDirectory
      ? { additionalDirectories: [this.opts.claudeHandoffDirectory] } : {};
  }

  async prompt(textOrBlocks: string | PromptContentBlock[], authoredTexts?: readonly string[], pastedText = "", handoff?: string): Promise<PromptResultMeta> {
    if (this.contextWindowChanging) throw new Error("Wait for the context-window change to finish.");
    const firstText = typeof textOrBlocks === "string" ? textOrBlocks : textOrBlocks[0]?.type === "text" ? textOrBlocks[0].text : "";
    if (this.provider !== "deepseek" && /^\/context-window(?:\s|$)/i.test(firstText) && !this.availableCommands.some(c => c.name === "context-window"))
      throw new Error("Use the native context-window selection; this CLI does not advertise the slash command over ACP.");
    if (!this.sessionId) throw new Error("no session");
    let prompt: PromptContentBlock[] =
      typeof textOrBlocks === "string"
        ? [{ type: "text", text: textOrBlocks }]
        : textOrBlocks;
    if (!this.acceptsImageAttachments && prompt.some(block => block.type === "image"))
      throw new Error(DEEPSEEK_IMAGE_REFUSAL);
    if (this.backend.rewritePrompt) {
      if (!this.backend.backgroundCommands) await this.refreshCommands();
      // Copy at the transport boundary: callers retain the authored message for
      // their transcript, retries, title, and the desk/remote user-message echo.
      prompt = prompt.map((block, index) => {
        if (block.type !== "text") return block;
        if (!authoredTexts || index !== 0) return { ...block, text: this.backend.rewritePrompt!(block.text, this.availableCommands) };
        // The host supplies authored contributions separately from file/editor
        // context. Rewrite those spans only, from the end so offsets stay valid.
        let text = block.text, before = text.length;
        for (let i = authoredTexts.length - 1; i >= 0; i--) {
          const authored = authoredTexts[i];
          if (!authored) continue;
          const start = i === 0 && text.startsWith(authored) ? 0 : text.lastIndexOf(authored, before - authored.length);
          if (start < 0) continue;
          const prefix = start === 0 ? "" : " "; // Goal commands apply only at prompt position 0.
          const rewritten = this.backend.rewritePrompt!(prefix + authored, this.availableCommands).slice(prefix.length);
          text = text.slice(0, start) + rewritten + text.slice(start + authored.length);
          before = start;
        }
        return { ...block, text };
      });
    }
    if (this.toolNote && !this.toolNoteSent && prompt[0]?.type === "text" && !prompt[0].text.trimStart().startsWith("/")) {
      prompt = [{ ...prompt[0], text: appendContextNote(prompt[0].text, this.toolNote) }, ...prompt.slice(1)];
      this.toolNoteSent = true;
    }
    if (pastedText && prompt[0]?.type === "text") {
      prompt = [{ ...prompt[0], text: appendPastedTextContext(prompt[0].text, pastedText) }, ...prompt.slice(1)];
    }
    if (handoff) {
      if (this.provider === "agy" && !this.opts.continuation) this.privateAgyFork = true;
      else this.privateContinuation = true;
      // dsh concatenates adjacent text blocks without a delimiter.
      prompt = [{ type: "text", text: this.provider === "deepseek" ? handoff + "\n\n" : handoff }, ...prompt];
    }
    let raw: any;
    const turn: NonNullable<typeof this.replaceablePrompt> = {};
    const manualCompact = /^\/compact(?:\s|$)/i.test(firstText);
    if (manualCompact) this.manualCompactPrompt = true;
    if (this.ownsSteeringQueue) this.replaceablePrompt = turn;
    this.lastPromptShowedOutput = false;
    this.lastVibePromptId = undefined;
    this.prompting = true;
    try {
      const reply = this.request("session/prompt", {
        sessionId: this.sessionId,
        prompt,
      }, undefined, undefined, handoff && this.privateAgyFork ? () => { this.agyHandoffDispatched = true; } : undefined);
      turn.latest = reply;
      for (;;) {
        // Wake on dispatch as well as settlement. A superseded RPC need
        // never answer. Only an explicit refusal delegates back to it.
        const candidate: Promise<any> = turn.latest;
        if (!this.ownsSteeringQueue) { raw = await candidate; break; }
        const changed = new Promise<void>(resolve => { turn.wake = resolve; });
        try {
          raw = await Promise.race([candidate, changed]);
        } catch (error) {
          if (candidate === turn.latest) throw error;
        }
        if (candidate === turn.latest) break;
      }
    } catch (error) {
      this.endTurn("failed");
      throw error;
    } finally {
      this.prompting = false;
      if (manualCompact) this.manualCompactPrompt = false;
      if (this.replaceablePrompt === turn) {
        this.replaceablePrompt = undefined;
        for (const [id, pending] of this.pending) {
          if (pending.promptOwner !== turn) continue;
          this.pending.delete(id);
          clearTimeout(pending.timer);
          pending.reject(new Error("Superseded prompt"));
        }
      }
    }
    const result = this.backend.normalizePromptResult(raw);
    this.lastPromptStopReason = result?.stopReason;
    if (this.provider === "vibe") await this.learnVibePromptId(prompt);
    this.endTurn(result?.stopReason === "cancelled" ? "cancelled" : "completed");
    const meta = extractPromptMeta(result);
    this.lastMeta = meta;
    this.emit("promptComplete", meta);
    return meta;
  }

  async listSessions(cwd = this.opts.cwd, platform: NodeJS.Platform = process.platform): Promise<BackendSessionListResult> {
    const result = await this.backend.listSessions((method, params) => this.request(method, params), cwd, platform);
    if (this.provider === "grok" || this.provider === "vibe" || !this.sessionId || result.sessions.some((entry) => entry.sessionId === this.sessionId)) {
      return result;
    }
    return {
      ...result,
      sessions: [{ sessionId: this.sessionId, cwd: this.opts.cwd, title: this.currentSessionTitle }, ...result.sessions],
    };
  }

  /**
   * Every folder's sessions from one listing, for an agent whose `session/list`
   * is not scoped by folder anyway; undefined when it is (then list per folder
   * with {@link listSessions}). `sessionsFor(cwd)` is what the backend's own
   * per-folder listing keeps, from the one read. Used by the history process,
   * which never has a session of its own, so nothing live is folded in.
   */
  async listSessionCatalog(platform: NodeJS.Platform = process.platform): Promise<{
    sessionsFor(cwd: string): BackendSessionListEntry[];
  } | undefined> {
    const backend = this.backend;
    if (!backend.listSessionCatalog || !backend.catalogSessionsFor) return undefined;
    const catalog = await backend.listSessionCatalog((method, params) => this.request(method, params), platform);
    return { sessionsFor: (cwd) => backend.catalogSessionsFor!(catalog, cwd, platform) };
  }

  /** Read Grok's MCP inventory from the same ACP session as the conversation. */
  async listMcpServers(): Promise<unknown[] | { servers?: unknown[]; result?: unknown } | "unsupported"> {
    if (this.provider !== "grok") return "unsupported";
    if (!this.sessionId) throw new Error("no session");
    try {
      // The method is scoped to the active ACP session; unlike ordinary ACP
      // methods it accepts an empty parameter object rather than sessionId.
      return await this.request("_x.ai/mcp/list", {});
    } catch (error) {
      if (isMethodNotFoundError(error)) {
        this.opts.log("[mcp] CLI does not support _x.ai/mcp/list");
        return "unsupported";
      }
      throw error;
    }
  }

  async deleteSession(sessionId: string): Promise<void> {
    if (!supportsSessionDeletion(this.provider)) throw new Error("This backend does not support ACP session deletion.");
    await this.request("session/delete", { sessionId });
  }

  isCredentialError(error: unknown): boolean {
    return this.backend.isCredentialError(error);
  }

  /** ACP `authenticate`. Interactive methods wait on a person, so the caller
   *  sets the wait rather than the ordinary request cap. */
  authenticate(methodId: string, timeoutMs: number, meta?: Record<string, unknown>): Promise<any> {
    return this.request("authenticate", { methodId, ...(meta ? { _meta: meta } : {}) }, undefined, timeoutMs);
  }

  authStatus(): Promise<any> { return this.request("_auth/status", {}); }

  /** ACP `logout`: the agent clears its own stored credentials. */
  async logout(): Promise<void> {
    await this.request("logout", {});
  }

  /**
   * Inject into the running turn without cancelling in-flight work. The backend
   * owns the method, content support and initialize capability. An unavailable
   * capability or -32601 returns "unsupported" so the caller queues the whole
   * contribution, including attachments. Grok's unadvertised method starts
   * optimistic and latches off on -32601. A dispatch means the write was
   * accepted. Only a positive delivery verdict acknowledges the correction.
   */
  async interject(
    text: string,
    onQueued?: () => void,
    content?: readonly PromptContentBlock[],
    onDispatched?: (retire: () => void) => void,
    onHandoff?: () => void,
  ): Promise<"ok" | "unsupported" | "failed"> {
    if (!this.supportsInterject()) return "unsupported";
    if (content?.some((block) => block.type === "image") && !this.honorsInterjectContent()) {
      return "unsupported";
    }
    if (!this.sessionId) throw new Error("no session");
    const call = this.backend.interject(this.sessionId, text, content);
    if (!call) return "unsupported";
    if (this.ownsSteeringQueue) {
      const turn = this.replaceablePrompt;
      if (!turn?.latest) return "failed";
      const previous = turn.latest;
      let dispatched = false;
      let confirmed = false;
      const accept = () => {
        if (confirmed || this.replaceablePrompt !== turn) return;
        confirmed = true;
        onQueued?.();
      };
      const reply = this.request(call.method, call.params, result => {
        if (this.backend.steerDelivered(result) && result.stopReason !== "cancelled") accept();
      }, undefined, retire => {
        dispatched = true;
        onDispatched?.(retire);
      }, onHandoff);
      if (dispatched) {
        turn.wake?.();
        turn.latest = reply.then(result => {
          if (!this.backend.steerDelivered(result)) return previous;
          if (result?.stopReason !== "cancelled") accept();
          return result;
        }, error => {
          if (typeof error?.code === "number") return previous;
          throw error;
        });
        // The original prompt may still be waiting when this request fails.
        void turn.latest.catch(() => {});
      }
      try {
        const result = await reply;
        if (result?.stopReason === "cancelled") throw new Error("Cancelled before confirmation");
        return this.backend.steerDelivered(result) ? "ok" : "failed";
      } catch (error) {
        // A JSON-RPC refusal leaves the previous prompt responsible for the
        // turn. A disconnect has unknown delivery and must never resend it.
        if (dispatched && typeof (error as any)?.code !== "number") throw error;
        return "failed";
      }
    }
    try {
      const result = await this.request(
        call.method,
        call.params,
        onQueued && (value => { if (this.backend.steerDelivered(value)) onQueued(); }),
        undefined,
        onDispatched,
      );
      // A steering RPC can RESOLVE and still report that nothing was applied.
      // Reported rather than thrown, and deliberately NOT the same answer as a
      // throw: a throw means the call itself died, while this arrives from a
      // live session whose turn is still streaming. The caller has to fall back
      // WITHOUT suppressing a reply that is perfectly fine.
      if (!this.backend.steerDelivered(result)) return "failed";
      return "ok";
    } catch (e: any) {
      if (isMethodNotFoundError(e)) {
        this.steering = { supported: false, acceptsContent: false };
        this.opts.log(`[interject] CLI does not support ${call.method}; falling back to queue`);
        return "unsupported";
      }
      throw e;
    }
  }

  supportsInterject(): boolean {
    return this.steering.supported;
  }

  /** Whether this backend will apply structured steering content. */
  honorsInterjectContent(): boolean {
    return this.supportsInterject() && this.steering.acceptsContent;
  }

  /**
   * Spontaneous thumbs rating (#114). Logical method `x.ai/feedback`; wire
   * name `_x.ai/feedback` (ACP `_` extension prefix — a bare `x.ai/feedback`
   * is -32601 at decode). `"unsupported"` on -32601, a disabled-feedback
   * internal_error, or a non-Grok backend so the caller can hide the buttons.
   */
  async submitFeedback(opts: {
    ratingValue: ThumbsRating;
    clientType: FeedbackClientType;
    clientVersion?: string;
  }): Promise<"ok" | "unsupported"> {
    if (this.provider !== "grok") return "unsupported";
    if (!this.sessionId) throw new Error("no session");
    try {
      await this.request(FEEDBACK_RPC_METHOD, buildClientFeedbackParams({
        sessionId: this.sessionId,
        clientType: opts.clientType,
        ratingValue: opts.ratingValue,
        clientVersion: opts.clientVersion,
      }));
      return "ok";
    } catch (e: any) {
      if (isMethodNotFoundError(e) || isFeedbackDisabledError(e)) {
        this.opts.log("[feedback] CLI does not accept x.ai/feedback");
        return "unsupported";
      }
      throw e;
    }
  }

  supportsWholeSessionFork(): boolean {
    return !!this.backend.emptyForkParams || (this.forkAdvertised && !!this.backend.fork);
  }

  supportsTurnFork(): boolean { return this.supportsWholeSessionFork(); }

  /** Copy the conversation into a new session ID. Grok's route is whole-session only. */
  async forkSession(cwd: string, messageId?: string): Promise<{ newSessionId: string } | "unsupported"> {
    if (!this.sessionId) throw new Error("no session");
    if (messageId !== undefined && !messageId.trim()) throw new Error("Missing fork point.");
    if (this.backend.emptyForkParams) {
      // Keep the parent's identity, model, commands and turn state. The copy is
      // loaded by a separate client after the host saves its name and handoff.
      this.creatingEmptyFork = true;
      try {
        const r = await this.request("session/new", {
          // No tools here: the copy gets its own when its client loads it, and minting them on this client
          // would revoke the parent's live ones.
          cwd, mcpServers: [], ...this.backend.emptyForkParams(cwd),
        });
        if (typeof r?.sessionId !== "string" || !r.sessionId || r.sessionId === this.sessionId) {
          throw new Error("The agent did not return a new conversation.");
        }
        return { newSessionId: r.sessionId };
      } finally {
        this.creatingEmptyFork = false;
      }
    }
    if (this.provider !== "grok") {
      if (!this.supportsWholeSessionFork()) return "unsupported";
      const call = this.backend.fork!(this.sessionId, cwd, messageId);
      try {
        const r = await this.request(call.method, call.params);
        if (typeof r?.sessionId !== "string" || !r.sessionId || r.sessionId === this.sessionId) {
          throw new Error("The agent did not return a new conversation.");
        }
        // Vibe opens the copy on the source connection. Release just that
        // attachment before the host reopens it in its own conversation process.
        if (this.provider === "vibe" && this.vibeCloseAdvertised) {
          await this.request("session/close", { sessionId: r.sessionId });
        }
        return { newSessionId: r.sessionId };
      } catch (e) {
        if (isMethodNotFoundError(e)) {
          this.forkAdvertised = false;
          return "unsupported";
        }
        throw e;
      }
    }
    if (messageId !== undefined) return "unsupported";
    try {
      const r = await this.request("_x.ai/session/fork", {
        sourceSessionId: this.sessionId,
        sourceCwd: cwd,
        newCwd: cwd,
      });
      const newSessionId = r?.newSessionId;
      if (!newSessionId) throw new Error("fork returned no newSessionId");
      return { newSessionId };
    } catch (e: any) {
      if (isMethodNotFoundError(e)) {
        this.opts.log("[fork] CLI does not support _x.ai/session/fork");
        return "unsupported";
      }
      throw e;
    }
  }

  /**
   * Create an isolated git worktree for this session (P2-8).
   * Required params: `sessionId` (this session) + `sourcePath` (the main
   * checkout). Optional `label` names the worktree dir under
   * `~/.grok/worktrees/<repo>/`. Returns immediately with `status:"creating"`;
   * progress/completion rides `_x.ai/git/worktree/status` (emitted as
   * `worktreeStatus`). `"unsupported"` on older CLIs (-32601).
   */
  async createWorktree(opts: {
    sourcePath: string;
    label?: string;
  }): Promise<WorktreeCreateResult | "unsupported"> {
    if (!this.sessionId) throw new Error("no session");
    try {
      const params: Record<string, string> = {
        sessionId: this.sessionId,
        sourcePath: opts.sourcePath,
      };
      if (opts.label) params.label = opts.label;
      const r = await this.request("_x.ai/git/worktree/create", params);
      const parsed = parseWorktreeCreate(r);
      if (!parsed) throw new Error("worktree/create returned no worktreePath");
      return parsed;
    } catch (e: any) {
      if (isMethodNotFoundError(e)) {
        this.opts.log("[worktree] CLI does not support _x.ai/git/worktree/create");
        return "unsupported";
      }
      throw e;
    }
  }

  /** List tracked worktrees. Empty params = all; optional filters pass through. */
  async listWorktrees(params: Record<string, unknown> = {}): Promise<WorktreeRecord[] | "unsupported"> {
    // Asked and answered, for the life of this process. See the field.
    if (this.worktreeListUnsupported) return "unsupported";
    try {
      const r = await this.request("_x.ai/git/worktree/list", params);
      return parseWorktreeList(r);
    } catch (e: any) {
      if (isMethodNotFoundError(e)) {
        this.worktreeListUnsupported = true;
        this.opts.log("[worktree] CLI does not support _x.ai/git/worktree/list");
        return "unsupported";
      }
      throw e;
    }
  }

  /**
   * Merge a worktree's file changes back into the main checkout.
   * Required: `sessionId` (any live session works) + `worktreePath`.
   */
  async applyWorktree(worktreePath: string): Promise<WorktreeApplyResult | "unsupported"> {
    if (!this.sessionId) throw new Error("no session");
    try {
      const r = await this.request("_x.ai/git/worktree/apply", {
        sessionId: this.sessionId,
        worktreePath,
      });
      const parsed = parseWorktreeApply(r);
      if (!parsed) throw new Error("worktree/apply returned an empty result");
      return parsed;
    } catch (e: any) {
      if (isMethodNotFoundError(e)) {
        this.opts.log("[worktree] CLI does not support _x.ai/git/worktree/apply");
        return "unsupported";
      }
      throw e;
    }
  }

  /** Remove a worktree by path. Fails if a live process still has it as cwd. */
  async removeWorktree(worktreePath: string): Promise<WorktreeRemoveResult | "unsupported"> {
    try {
      const r = await this.request("_x.ai/git/worktree/remove", { worktreePath });
      const parsed = parseWorktreeRemove(r);
      if (!parsed) throw new Error("worktree/remove returned an empty result");
      return parsed;
    } catch (e: any) {
      if (isMethodNotFoundError(e)) {
        this.opts.log("[worktree] CLI does not support _x.ai/git/worktree/remove");
        return "unsupported";
      }
      throw e;
    }
  }

  /**
   * Structured session context size (`_x.ai/session/info`) — control-plane only.
   * Does **not** send a model turn or inflate the context window (probe-verified
   * 0.2.112). Used to seed/refresh the context donut when turn meta / compact
   * notifications / signals.json are missing or stale. `"unsupported"` on
   * older CLIs (-32601); callers fall back to disk or the hidden `/session-info`
   * prompt scrape.
   */
  async getSessionInfo(): Promise<SessionInfoContext | "unsupported"> {
    if (this.contextWindowChanging) throw new Error("Context-window change in progress; retry the session-info refresh.");
    if (!this.sessionId) throw new Error("no session");
    if (this.provider !== "grok") return "unsupported";
    try {
      const generation = this.contextGeneration;
      const sessionId = this.sessionId;
      const r = await this.request("_x.ai/session/info", { sessionId });
      const parsed = parseSessionInfoRpcResult(r);
      if (!parsed) throw new Error("session/info returned no usable context");
      if (generation !== this.contextGeneration || sessionId !== this.sessionId) throw new Error("Session context changed during refresh; retry session-info.");
      this.autoCompactPercent = parsed.autoCompactThresholdPercent;
      if (this.contextWindowSelection.sizes.length > 1) {
        this.selectedContextWindow = parsed.window;
        this.contextSelectionStale = false;
        this.lastContextWindow = parsed.window;
        this.lastContextUsed = parsed.used;
        const model = this.availableModels.find(m => m.modelId === this.currentModelId);
        if (model) model.totalContextTokens = parsed.window;
        this.emit("contextUsage", parsed.used, parsed.window);
        this.publishContextWindowSelection();
      }
      return parsed;
    } catch (e: any) {
      if (isMethodNotFoundError(e)) {
        this.opts.log("[session/info] CLI does not support _x.ai/session/info");
        return "unsupported";
      }
      throw e;
    }
  }

  private billingUnsupported = false;
  private billingShapeLogged = false;
  private billingErrorLogged = false;

  subscriptionCredentialContext(): string | undefined {
    return this.backend.subscriptionCredentialContext?.();
  }

  async getSubscriptionUsage(): Promise<SubscriptionWindow[]> {
    if (this.backend.readSubscriptionUsage) return this.backend.readSubscriptionUsage();
    if (this.provider === "vibe" && this.sessionId) {
      try { return vibeSubscriptionWindows(await this.request("_account/read", { sessionId: this.sessionId })); }
      catch { return []; }
    }
    if (this.provider !== "grok" || this.billingUnsupported) return [];
    try {
      const raw = await this.request("_x.ai/billing", {});
      const windows = grokSubscriptionWindows(raw);
      // An empty popup is otherwise indistinguishable from "nothing to report"
      // (#202). Log the reply's SHAPE once, never its numbers or dates, so a
      // plan that answers differently can be read off the output channel.
      if (!windows.length && !this.billingShapeLogged) {
        this.billingShapeLogged = true;
        this.opts.log(`[billing] no usage window in the _x.ai/billing reply: ${grokBillingReplyShape(raw)}`);
      }
      return windows;
    } catch (error) {
      if (isMethodNotFoundError(error)) {
        this.billingUnsupported = true;
        this.opts.log("[billing] CLI does not support _x.ai/billing");
        return [];
      }
      if (!this.billingErrorLogged) {
        this.billingErrorLogged = true;
        // request() rejects with the JSON-RPC error object, not an Error.
        const e = error as { message?: unknown; code?: unknown } | undefined;
        const detail = typeof e?.message === "string" ? e.message : String(error);
        const code = typeof e?.code === "number" ? ` (code ${e.code})` : "";
        this.opts.log(`[billing] _x.ai/billing failed: ${detail}${code}`);
      }
      throw error;
    }
  }

  /**
   * List rewind points for this session (P2-9). One point per user prompt;
   * each carries a prompt preview + whether file snapshots exist.
   * `"unsupported"` on older CLIs (-32601).
   */
  async listRewindPoints(): Promise<RewindPoint[] | "unsupported"> {
    if (!this.sessionId) throw new Error("no session");
    try {
      const r = await this.request("_x.ai/rewind/points", { sessionId: this.sessionId });
      return parseRewindPoints(r);
    } catch (e: any) {
      if (isMethodNotFoundError(e)) {
        this.opts.log("[rewind] CLI does not support _x.ai/rewind/points");
        return "unsupported";
      }
      throw e;
    }
  }

  /**
   * Rewind conversation (+ optional file snapshots) to `targetPromptIndex`.
   * Always passes `force: true` — the extension's confirm dialog is the UX
   * gate (without force the CLI returns success:false with no truncation).
   * Default mode `"all"` matches the TUI `/rewind` (conversation + files).
   * `"unsupported"` on older CLIs.
   */
  async executeRewind(opts: {
    targetPromptIndex: number;
    mode?: RewindMode;
  }): Promise<RewindExecuteResult | "unsupported"> {
    if (!this.sessionId) throw new Error("no session");
    try {
      const r = await this.request("_x.ai/rewind/execute", {
        sessionId: this.sessionId,
        targetPromptIndex: opts.targetPromptIndex,
        mode: opts.mode ?? "all",
        force: true,
      });
      const parsed = parseRewindExecute(r);
      if (!parsed) throw new Error("rewind/execute returned an empty result");
      return parsed;
    } catch (e: any) {
      if (isMethodNotFoundError(e)) {
        this.opts.log("[rewind] CLI does not support _x.ai/rewind/execute");
        return "unsupported";
      }
      throw e;
    }
  }

  async cancel(reason = "unspecified"): Promise<boolean> {
    if (!this.sessionId) return false;
    // Log every outbound cancel with its trigger — the CLI logs the receipt
    // (`shell.cancel.received … trigger:null`) but not who asked, so when a
    // user reports "my turn died and I touched nothing" (#37) this line is
    // what attributes the cancel to a Stop click / plan verdict / nothing-of-ours.
    this.opts.log(`[cancel] sending session/cancel (${reason}) for ${this.sessionId}`);
    // ACP defines session/cancel as a notification (no id) — sending it as a
    // request causes grok-cli to ignore it. Write directly to stdin without an
    // id and don't await a response.
    const sent = this.writeLine({ jsonrpc: "2.0", method: "session/cancel", params: { sessionId: this.sessionId } });
    for (const id of this.claudeQuestions.keys()) this.respondQuestionCancelled(id);
    return sent;
  }

  /** Respond to a pending permission request (from the agent) with the chosen option id. */
  respondPermission(requestId: number | string, optionId: string): boolean {
    return this.writeLine(makePermissionResponse(requestId, optionId));
  }

  /** Decline a permission request when the client has no safe offered option. */
  respondPermissionCancelled(requestId: number | string): boolean {
    return this.writeLine(makePermissionCancelledResponse(requestId));
  }

  /** Respond to a pending exit_plan_mode request with the user's verdict. */
  respondExitPlan(requestId: number | string, type: "approved" | "abandoned" | "rejected"): boolean {
    return this.writeLine(makeExitPlanResponse(requestId, type));
  }

  /** Refuse an exit-plan request when native verdict semantics are unavailable. */
  respondExitPlanUnavailable(requestId: number | string): boolean {
    return this.writeLine(makeExitPlanUnavailableResponse(requestId));
  }

  private vibeQuestions = new Map<number | string, QuestionItem[]>();
  private claudeQuestions = new Map<number | string, QuestionItem[]>();

  /** Respond to a pending ask_user_question request with the user's selections. */
  respondQuestion(
    requestId: number | string,
    answers: Record<string, string>,
    annotations: Record<string, { notes?: string; preview?: string }> = {},
    vibeAnswers?: Record<string, string | string[]>,
  ): boolean {
    if (this.provider === "claude") {
      const questions = this.claudeQuestions.get(requestId);
      if (!questions) return false;
      this.claudeQuestions.delete(requestId);
      return this.respondOk(requestId, { action: "accept", content: claudeElicitationContent(questions, answers, vibeAnswers) });
    }
    if (this.provider === "vibe") {
      const questions = this.vibeQuestions.get(requestId);
      this.vibeQuestions.delete(requestId);
      if (!questions) return false;
      const content: Record<string, string | string[]> = {};
      for (const question of questions) {
        const key = question.key!;
        const answer = vibeAnswers?.[key];
        if (question.multiSelect
          ? !Array.isArray(answer) || !answer.length || answer.some(v => typeof v !== "string" || !v.trim())
          : typeof answer !== "string" || !answer.trim()) {
          this.respondError(requestId, -32602, "Every question needs an answer.");
          return false;
        }
        content[key] = answer!;
      }
      return this.writeLine({ jsonrpc: "2.0", id: requestId, result: { action: "accept", content } });
    }
    return this.writeLine(makeQuestionResponse(requestId, answers, annotations));
  }

  /** Respond to a pending ask_user_question request that the user dismissed. */
  respondQuestionCancelled(requestId: number | string, skipped = false): boolean {
    if (this.provider === "claude") {
      if (!this.claudeQuestions.delete(requestId)) return false;
      return this.respondOk(requestId, { action: skipped ? "decline" : "cancel" });
    }
    if (this.provider === "vibe") {
      if (!this.vibeQuestions.delete(requestId)) return false;
      return this.writeLine({ jsonrpc: "2.0", id: requestId, result: { action: "cancel" } });
    }
    return this.writeLine(makeQuestionCancelledResponse(requestId));
  }

  /** Release the CLI for binary replacement, rejecting if it stays alive. */
  async disposeForUpdate(timeoutMs = 3000): Promise<void> {
    const proc = this.proc;
    await this.dispose(timeoutMs);
    if (!proc || proc.exitCode != null || proc.signalCode != null) return;
    // dispose's bounded fallback may have only just signalled the hard kill.
    // A binary replacement must observe exit or refuse to run the updater.
    await new Promise<void>((resolve, reject) => {
      const exited = () => { clearTimeout(timer); resolve(); };
      const timer = setTimeout(() => {
        proc.off("exit", exited);
        reject(new Error("CLI process did not exit; update was not started."));
      }, timeoutMs);
      proc.once("exit", exited);
    });
  }

  /**
   * Tear the process down, resolving only once it has *actually* exited — a
   * caller that must replace the binary (`grok update`) can't race a still-open
   * Windows file lock on `grok.exe`. `kill()` only signals; the OS releases the
   * lock a beat later when the process finishes tearing down. On win32 the grok
   * agent backgrounds subagent / command children that a parent-only kill would
   * orphan (and which keep the executable locked), so kill the whole tree via
   * `taskkill /T /F`. Resolves on the `exit` event, or after `timeoutMs` as a
   * fallback so a wedged process can't hang the caller forever. Fire-and-forget
   * callers can ignore the returned promise — the kill is still initiated now.
   */
  private readonly onAbort = () => { void this.dispose(); };
  private vibeDisposal?: Promise<void>;

  dispose(timeoutMs = 3000): Promise<void> {
    if (this.vibeDisposal) return this.vibeDisposal;
    this.liveCommandOutput.reset();
    this.finishHooks();
    this.opts.signal?.removeEventListener("abort", this.onAbort);
    this.setHumanWaitActive(false);
    this.rl?.close();
    const proc = this.proc;
    if (!proc || proc.exitCode !== null || proc.signalCode !== null) {
      try { proc?.kill(); } catch { /* already gone */ }
      this.disposeMcpFiles();
      return Promise.resolve();
    }
    if (this.provider !== "grok") {
      const disposal = new Promise<void>((resolve) => {
        let done = false;
        let killDeadline: ReturnType<typeof setTimeout> | undefined;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          clearTimeout(killDeadline);
          this.disposeMcpFiles();
          resolve();
        };
        const abruptKill = () => {
          if (process.platform === "win32" && proc.pid !== undefined) {
            try {
              const tk = spawn("taskkill", ["/PID", String(proc.pid), "/T", "/F"]);
              tk.on("error", () => { try { proc.kill(); } catch { /* already gone */ } });
              tk.once("exit", code => { if (code !== 0) { try { proc.kill(); } catch { /* already gone */ } } });
            } catch { try { proc.kill(); } catch { /* already gone */ } }
          } else {
            try { proc.kill(); } catch { /* already gone */ }
          }
        };
        const timer = setTimeout(() => {
          abruptKill();
          if (this.provider === "vibe") killDeadline = setTimeout(finish, 5000);
          else finish();
        }, timeoutMs);
        proc.once(this.provider === "vibe" ? "close" : "exit", finish);
        try { proc.stdin.end(); } catch { abruptKill(); }
      });
      if (this.provider === "vibe") this.vibeDisposal = disposal;
      return disposal;
    }
    return new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        this.disposeMcpFiles();
        resolve();
      };
      const timer = setTimeout(finish, timeoutMs);
      proc.once("exit", finish);
      const fallbackKill = () => { try { proc.kill(); } catch { finish(); } };
      if (process.platform === "win32" && proc.pid !== undefined) {
        // Parent-only kill orphans grok's backgrounded children, which keep
        // grok.exe locked; `/T` kills the tree, `/F` forces it. Fall back to a
        // plain signal if taskkill can't be spawned.
        try {
          const tk = spawn("taskkill", ["/PID", String(proc.pid), "/T", "/F"]);
          tk.on("error", fallbackKill);
          tk.once("exit", code => { if (code !== 0) fallbackKill(); });
        } catch {
          fallbackKill();
        }
      } else {
        fallbackKill();
      }
    });
  }

  // ---------- internals ----------

  /**
   * Single gated path for every stdin write. Returns false (and never throws)
   * if the process is gone or the pipe isn't writable — the optional-chaining
   * `this.proc?` check alone is not enough, since a destroyed pipe is still
   * non-null and `write()` on it throws/emits ERR_STREAM_DESTROYED.
   */
  private writeLine(obj: unknown): boolean {
    const proc = this.proc;
    if (!proc || proc.killed || !proc.stdin.writable) return false;
    try {
      proc.stdin.write(JSON.stringify(obj) + "\n");
      return true;
    } catch (err) {
      this.opts.log(`[acp] stdin write failed: ${(err as Error).message}`);
      return false;
    }
  }

  private request(
    method: string,
    params: any,
    onResolve?: (value: any) => void,
    timeoutMs?: number,
    onDispatched?: (retire: () => void) => void,
    onHandoff?: () => void,
  ): Promise<any> {
    if (this.opts.signal?.aborted) return Promise.reject(this.opts.signal.reason);
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const now = Date.now();
      const entry: Pending = {
        resolve,
        reject,
        onResolve,
        onHandoff,
        method,
        isPrompt: method === "session/prompt",
        promptOwner: method === "session/prompt" ? this.replaceablePrompt : undefined,
        startedAt: now,
        lastActivityAt: now,
      };
      this.pending.set(id, entry);
      if (!this.writeLine(makeRequest(id, method, params))) {
        this.pending.delete(id);
        reject(new Error(`Grok process is not running (${method})`));
        return;
      }
      // Tracked on the pending entry so the response/exit paths can clear it.
      // session/prompt uses idle+absolute policy (#117); other methods keep a
      // fixed cap. A live timer must not outlive the request.
      const arm = () => {
        if (entry.timer) clearTimeout(entry.timer);
        entry.timer = undefined;
        let waitMs: number;
        if (entry.isPrompt) {
          waitMs = promptTimerDelayMs({
            startedAt: entry.startedAt ?? now,
            lastActivityAt: entry.lastActivityAt ?? now,
            now: Date.now(),
            idleMs: this.timeouts.promptIdleTimeoutMs,
            absoluteMs: this.timeouts.promptAbsoluteTimeoutMs,
            humanWaitActive: this.humanWaitActive,
          });
          if (!Number.isFinite(waitMs)) return;
        } else {
          waitMs = timeoutMs ?? this.timeouts.requestTimeoutMs;
        }
        entry.timer = setTimeout(() => {
          if (this.pending.delete(id)) {
            reject(new Error(`ACP request timed out: ${method}`));
          }
        }, waitMs);
      };
      entry.armTimer = arm;
      arm();
      // Retire only this local wait. There is no wire cancellation or retry.
      onDispatched?.(() => {
        if (!this.pending.delete(id)) return;
        clearTimeout(entry.timer);
        reject(new Error("Turn ended before confirmation"));
      });
    });
  }

  /** Human waits suspend idle detection, never the independent absolute cap. */
  setHumanWaitActive(active: boolean): void {
    if (this.humanWaitActive === active) return;
    this.humanWaitActive = active;
    const now = Date.now();
    for (const p of this.pending.values()) {
      if (!p.isPrompt) continue;
      // Answering starts a fresh idle interval, even after a long absence.
      if (!active) p.lastActivityAt = now;
      p.armTimer?.();
    }
  }

  /** Re-arm in-flight `session/prompt` idle timers on live ACP traffic. */
  private touchPendingPromptTimers(): void {
    const now = Date.now();
    for (const [, p] of this.pending) {
      if (!p.isPrompt || typeof p.armTimer !== "function") continue;
      p.lastActivityAt = now;
      p.armTimer();
    }
  }

  private respondOk(id: number | string, result: any = {}): boolean {
    return this.writeLine(makeAckResponse(id, result));
  }

  private respondError(id: number | string, code: number, message: string): boolean {
    return this.writeLine({ jsonrpc: "2.0", id, error: { code, message } });
  }

  private onLine(line: string): void {
    const ev = parseAcpLine(this.opts.redactInbound?.(line) ?? line);
    if (!ev) return;
    if (ev.kind === "non-json") {
      if (!this.privateAgyFork && !this.privateContinuation && !this.deepseekConnectorDiagnosticsPrivate) this.opts.log(`[non-json] ${ev.line.slice(0, 200)}`);
      return;
    }
    if (ev.kind === "response") {
      const p = this.pending.get(ev.id as number);
      if (p) {
        this.pending.delete(ev.id as number);
        if (p.timer) clearTimeout(p.timer);
        // A response is ACP traffic too, and the idle policy (#117) is "fire
        // only if nothing has been heard". Concurrent in-turn calls answer
        // during a long prompt — `_x.ai/interject`, `_x.ai/feedback`, `session/set_mode` — and
        // each reply proves the peer is alive. Re-arm AFTER this entry is out
        // of `pending`, so a prompt's own response doesn't arm a timer for a
        // request that just finished.
        this.touchPendingPromptTimers();
        if (ev.error) {
          let error = ev.error;
          const credential = !this.deepseekConnectorStartAttempt && this.provider !== "grok" && this.backend.isCredentialError(error);
          if (this.deepseekConnectorDiagnosticsPrivate && (p.method === "session/new" || p.method === "session/resume")) {
            error = { code: ev.error.code, message: credential ? "DeepSeek authentication failed." : "DeepSeek could not open this conversation." };
          }
          if (this.privateAgyFork) {
            error = credential ? { code: -32000, message: "Antigravity authentication required." }
              : { code: ev.error.code, message: p.method === "session/load"
                ? "Antigravity could not load this conversation." : p.isPrompt
                  ? "Antigravity could not complete this message." : "The Antigravity request failed." };
          }
          if (credential) this.emit("credentialError", error);
          p.reject(error);
        }
        else {
          try {
            p.onResolve?.(ev.result);
            if (p.promptOwner && p.promptOwner === this.replaceablePrompt && ev.result?.stopReason === "end_turn") {
              // Antigravity settles the preceding RPC when it hands off. Match by
              // write order and skip RPCs already rejected by the agent.
              for (const [id, next] of this.pending) {
                if (id <= Number(ev.id) || next.promptOwner !== p.promptOwner || !next.onHandoff) continue;
                next.onHandoff();
                break;
              }
            }
          }
          catch (e) { this.opts.log(`[acp] response hook failed: ${(e as Error).message}`); }
          p.resolve(ev.result);
        }
      }
      return;
    }
    if (ev.kind === "session-update") {
      this.touchPendingPromptTimers();
      this.handleSessionUpdate(ev.update, ev.meta, ev.sessionId);
      return;
    }
    this.touchPendingPromptTimers();
    void this.handleServerRequest({ id: ev.id, method: ev.method, params: ev.params });
  }

  private replaceablePrompt?: {
    latest?: Promise<any>;
    wake?: () => void;
  };

  private handleSessionUpdate(u: any, meta?: any, sessionId?: string): void {
    if (this.vibeReplay) {
      if (!isForeignSessionUpdate(sessionId, this.sessionId)) this.vibeReplay.push(u);
      return;
    }
    if (this.provider === "vibe" && this.loadingSessionId && !isForeignSessionUpdate(sessionId, this.loadingSessionId)) {
      if (u?.sessionUpdate === "user_message_chunk" && typeof u.messageId === "string") {
        this.vibeKnownUserIds.add(u.messageId);
        this.vibeReplayUserId = u.messageId;
      } else if (u?.sessionUpdate === "agent_message_chunk") {
        u = { ...u, messageId: this.vibeReplayUserId };
      }
    }
    if (this.provider === "agy") {
      if (!this.loadingSessionId && isForeignSessionUpdate(sessionId, this.sessionId)
        && (this.creatingEmptyFork || u?.sessionUpdate === "available_commands_update")) return;
    }
    if (u?.sessionUpdate === "user_message_chunk" && isAgyHandoff(u.content?.text)) {
      if (this.provider === "agy" || this.loadingSessionId || this.privateContinuation) {
        if (this.provider === "agy" && !this.privateContinuation && this.loadingSessionId
          && !isForeignSessionUpdate(sessionId, this.loadingSessionId)) {
          this.replayedAgyHandoff = true;
          this.privateAgyFork = true;
        }
        const text = stripPromptHandoff(u.content.text);
        if (!text) return;
        u = { ...u, content: { ...u.content, text } };
      }
    }
    if (!this.loadingSessionId && TURN_OUTPUT_UPDATES.has(u?.sessionUpdate) && !isForeignSessionUpdate(sessionId, this.sessionId))
      this.lastPromptShowedOutput = true;
    if (this.replaceablePrompt && u?.sessionUpdate === "user_message_chunk") return;
    const delegationSession = this.loadingSessionId ?? this.sessionId;
    if (this.routeHookUpdate(u, meta, sessionId)) return;
    if (this.loadingChildSessionIds && u?.sessionUpdate === "subagent_spawned") {
      const childId = u.subagentSessionId ?? u.child_session_id ?? u.subagent_id;
      if (typeof childId === "string" && childId) this.loadingChildSessionIds.add(childId);
    }
    const foreign = this.loadingChildSessionIds
      ? typeof sessionId === "string" && this.loadingChildSessionIds.has(sessionId)
      : isForeignSessionUpdate(sessionId, this.sessionId);
    const updateGeneration = meta?.generation ?? u?._meta?.generation;
    if (this.provider === "grok" && typeof updateGeneration === "number" && updateGeneration !== this.contextGeneration) return;
    const foreignSessionId = isForeignSessionUpdate(sessionId, delegationSession) ? sessionId : undefined;
    if (this.provider === "vibe" && foreignSessionId) return;
    const normalized = this.backend.normalizeUpdate(u, meta, foreignSessionId);
    const liveBackground = !normalized.childSessionId && this.ownsBackgroundUpdate(sessionId)
      && !meta?.isReplay && !u?._meta?.isReplay;
    if (liveBackground) {
      if (this.provider === "codex" && this.backgroundCommands.acceptCodex(u, (id, running) =>
        this.delegatedStopToken("backgroundCommand", id, running, !running))) {
        // A stopped exec still produces its final output, with failed/-1 on
        // the adapter rail. Publish the user's cancellation on the tool rail.
        normalized.update = { ...normalized.update, status: "cancelled" };
      }
      if (this.provider === "claude") {
        this.backgroundCommands.acceptClaude(u, (id, running) =>
          this.delegatedStopToken("backgroundCommand", id, running, !running));
      }
      if (this.provider === "muse") {
        this.backgroundCommands.acceptMuse(u, (id, running) =>
          this.delegatedStopToken("backgroundCommand", id, running, !running));
        const followUp = u?.sessionUpdate === "session_info_update" && u._meta?.["muse/followUp"];
        if (typeof followUp?.turnId === "string" && followUp.turnId) {
          if (followUp.phase === "started" && !this.prompting && !this.museFollowUpId && !this.museFollowUpsSeen.has(followUp.turnId)) {
            this.museFollowUpId = followUp.turnId;
            this.museFollowUpsSeen.add(followUp.turnId);
            this.emit("backgroundFollowUpStarted");
          } else if (followUp.phase === "ended" && this.museFollowUpId === followUp.turnId) {
            this.museFollowUpId = undefined;
            this.backgroundCommands.endFollowUp();
            this.endTurn(followUp.terminal === "cancelled" ? "cancelled" : followUp.terminal === "failed" ? "failed" : "completed");
            this.emit("backgroundFollowUpEnded", followUp.terminal === "cancelled");
          }
        }
      }
      const kind = normalized.update?.sessionUpdate;
      if (this.provider !== "muse" && !this.prompting && (kind === "agent_message_chunk" || kind === "agent_thought_chunk" || kind === "tool_call")
          && this.backgroundCommands.beginFollowUp()) this.emit("backgroundFollowUpStarted");
    }
    const compact = normalized.autoCompaction;
    if (this.autoCompact && compact && !foreign && !this.loadingSessionId && !this.manualCompactPrompt
        && (!compact.id || !this.reportedCompactions.has(compact.id))) {
      if (compact.id) this.reportedCompactions.add(compact.id);
      this.emit("autoCompaction", compact);
    }
    if (this.backend.stopDelegatedWork && !foreign && delegationSession && sessionId === delegationSession) {
      const workflow = normalized.workflowUpdate;
      if (workflow) this.tagDelegatedStop("workflow", workflow.run_id, workflow,
        /^(completed|failed|stopped|cancelled)$/.test(workflow.status));
      const call = normalized.update;
      if (!normalized.childSessionId && (call?.sessionUpdate === "tool_call" || call?.sessionUpdate === "tool_call_update")) {
        this.tagDelegatedStop("subagent", call.toolCallId, call,
          /^(completed|failed|cancelled)$/.test(call.status));
      }
    }
    for (const earlier of normalized.precede ?? []) this.routeUpdate(earlier, undefined);
    if (!foreign) {
      if (normalized.workflowUpdate) this.emit("subagentLifecycle", normalized.workflowUpdate, meta);
      if (normalized.notice) this.emit("notice", normalized.notice);
      if (normalized.credentialRejected) this.emit("credentialRejected");
      if (this.provider === "claude") {
        const windows = claudeSubscriptionWindows(normalized.update);
        if (windows !== undefined) this.emit("subscriptionUsage", windows);
      }
      if (normalized.sessionTitle) {
        this.currentSessionTitle = normalized.sessionTitle;
        this.emit("sessionTitle", normalized.sessionTitle);
      }
      if (normalized.sessionGoal !== undefined && sessionId
          && sessionId === (this.loadingSessionId ?? this.sessionId)) {
        this.currentGoal = normalized.sessionGoal;
        this.emit("sessionGoal");
      }
      if (normalized.contextWindow !== undefined) {
        this.lastContextWindow = normalized.contextWindow;
        // Claude's live id is often an alias (`opus[1m]`) that is not the
        // picker value. Still keep the window — the webview reads it off
        // contextUsage, not the model catalog.
        const model = this.currentModelId
          ? this.availableModels.find((entry) => entry.modelId === this.currentModelId)
          : undefined;
        if (model) model.totalContextTokens = normalized.contextWindow;
      }
    }
    if (normalized.update === undefined && normalized.usageUpdateUsed === undefined && normalized.contextWindow === undefined && normalized.contextUsed === undefined) {
      return;
    }
    if (normalized.update !== undefined) {
      u = normalized.update;
      meta = normalized.meta;
    }
    if (!foreign) {
      // Include only this observation's window. Reusing the previous
      // model's window on a Claude streaming sample poisons the new row.
      if (normalized.usageUpdateUsed !== undefined) {
        this.emit("adapterUsageUpdate", normalized.usageUpdateUsed, normalized.contextWindow);
      }
      const contextUsed = normalized.contextUsed ?? contextUsedFromUpdateEnvelope(meta);
      const usedChanged = contextUsed !== null && contextUsed !== this.lastContextUsed;
      if (usedChanged) this.lastContextUsed = contextUsed;
      if (usedChanged || normalized.contextWindow !== undefined) {
        this.emit("contextUsage", this.lastContextUsed, this.lastContextWindow);
      }
    }
    // Output-only updates must not become transcript/history events. They
    // have their own bounded, session-owned UI stream, even after prompt end.
    if (!foreign && !normalized.childSessionId && sessionId === this.sessionId && !this.loadingSessionId
        && !this.openingSession && !this.processExited && !meta?.isReplay && !u?._meta?.isReplay
        && this.liveCommandOutput.accept(this.provider, u)) return;
    this.routeUpdate(u, meta, foreign ? sessionId : normalized.childSessionId);
    if (liveBackground && this.provider === "grok" && u?.sessionUpdate === "tool_call_update") {
      this.backgroundCommands.acceptGrokReceipt(u, (id, running) => this.grokBackgroundStopToken(id, running));
    }
    if (liveBackground && this.provider === "claude" && u?.sessionUpdate === "usage_update"
        && u._meta?.["_claude/origin"]?.kind === "task-notification" && this.backgroundCommands.endFollowUp()) {
      this.emit("backgroundFollowUpEnded", false);
    }
    if (this.childHistoryReplay && !foreign && normalized.childSessionId === undefined && typeof u?.child_session_id === "string") {
      for (const child of this.childHistoryReplay(u.child_session_id)) this.handleSessionUpdate(child, undefined, sessionId);
    }
  }

  async stopDelegatedWork({ kind, id, stopToken }: Extract<WebviewMsg, { type: "stopDelegatedWork" }>): Promise<void> {
    if (!this.sessionId || this.loadingSessionId || typeof id !== "string"
        || (kind !== "workflow" && kind !== "subagent" && kind !== "backgroundCommand")) return;
    const target = this.delegatedStops.get(`${kind}:${id}`);
    if (!target || target.token !== stopToken || target.submitted) return;
    const taskId = kind === "backgroundCommand" ? this.backgroundCommands.taskToStop(id) : id;
    if (!taskId) return;
    if (this.provider === "grok" && kind === "backgroundCommand") {
      const terminalId = this.runningGrokTerminal(id);
      if (!terminalId) return;
      target.submitted = true;
      this.backgroundCommands.requestedStop(taskId, true);
      this.terminal!.kill(terminalId);
      return;
    }
    const call = this.backend.stopDelegatedWork?.(this.sessionId, kind, taskId);
    if (!call) return;
    target.submitted = true;
    const codexShell = this.provider === "codex" && kind === "backgroundCommand";
    if (codexShell) this.backgroundCommands.requestedStop(taskId, true);
    try {
      const result = await this.request(call.method, call.params);
      if (codexShell && result?.stopped === false) this.backgroundCommands.requestedStop(taskId, false);
    } catch {
      if (codexShell) this.backgroundCommands.requestedStop(taskId, false);
      target.submitted = false;
      this.opts.log("[acp] Delegated work stop request failed.");
    }
  }

  private runningGrokTerminal(id: string): string | undefined {
    const terminalId = this.liveCommandOutput.grokTerminalForCall(id);
    if (terminalId && this.terminalCommands.has(terminalId) && this.terminal?.isRunning?.(terminalId)) return terminalId;
  }

  private grokBackgroundStopToken(id: string, running: boolean): string | undefined {
    const available = running && this.runningGrokTerminal(id) !== undefined;
    return this.delegatedStopToken("backgroundCommand", id, available, !available);
  }

  private tagDelegatedStop(kind: DelegatedWorkKind, id: unknown, update: any, ended: boolean): void {
    const token = this.delegatedStopToken(kind, id, update.stopAvailable, ended);
    if (token) update.stopToken = token;
  }

  private delegatedStopToken(kind: DelegatedWorkKind, id: unknown, available: unknown, ended: boolean): string | undefined {
    if (typeof id !== "string" || !id || id.length > 512) return;
    const key = `${kind}:${id}`;
    if (ended || available === false) {
      this.delegatedStops.delete(key);
    } else if (available === true) {
      let target = this.delegatedStops.get(key);
      if (!target) this.delegatedStops.set(key, target = { token: randomUUID(), submitted: false });
      return target.token;
    }
  }

  private ownsBackgroundUpdate(sessionId: unknown): boolean {
    return (this.provider === "claude" || this.provider === "grok" || this.provider === "muse" || this.provider === "codex")
      && !!this.sessionId && sessionId === this.sessionId
      && !this.loadingSessionId && !this.openingSession && !this.processExited;
  }

  /** What a backend still holds open when a turn or a replay ends. */
  private endTurn(outcome: "completed" | "cancelled" | "failed"): void {
    this.vibeQuestions.clear();
    this.claudeQuestions.clear();
    this.liveCommandOutput.endTurn(this.provider);
    this.finishHooks(this.loadingChildSessionIds ? undefined : this.sessionId);
    for (const update of this.backend.turnEnded?.(outcome) ?? []) this.routeUpdate(update, undefined);
  }

  private routeHookUpdate(u: any, meta?: any, sessionId = this.sessionId): boolean {
    if (this.provider !== "grok" || !sessionId) return false;
    if (u?.sessionUpdate !== "hook_run_started" && u?.sessionUpdate !== "hook_execution") return false;
    const generation = meta?.generation ?? u?._meta?.generation;
    if (typeof generation === "number" && generation !== this.contextGeneration) return true;
    const updates = this.hookCalls.update(u, sessionId, meta);
    if (updates === null) return false;
    const foreign = this.loadingChildSessionIds
      ? this.loadingChildSessionIds.has(sessionId)
      : isForeignSessionUpdate(sessionId, this.sessionId);
    for (const update of updates) this.routeUpdate(update, meta, foreign ? sessionId : undefined);
    return true;
  }

  private finishHooks(sessionId?: string): void {
    for (const entry of this.hookCalls.finish(sessionId)) {
      const foreign = this.loadingChildSessionIds
        ? this.loadingChildSessionIds.has(entry.sessionId)
        : isForeignSessionUpdate(entry.sessionId, this.sessionId);
      this.routeUpdate(entry.update, undefined, foreign ? entry.sessionId : undefined);
    }
  }

  /**
   * Deliver a normalized update. A child's -- from its own session, or tagged
   * by a backend whose child calls arrive on this one -- goes to its card's
   * stream (`childStream`), never into the parent's transcript.
   */
  private routeUpdate(u: any, meta: any, childSessionId?: string): void {
    const r = routeSessionUpdate(u);
    if (!r) return;
    if (childSessionId !== undefined) {
      this.emit("childStream", { childSessionId, route: r, meta });
      return;
    }
    if (r.event === "modeChanged") {
      this.currentModeId = r.modeId;
      this.emit("modeChanged", r.modeId);
      return;
    }
    if (r.event === "configOptionUpdate") {
      if (this.provider === "deepseek" || this.backend.sessionOwnedConfig) {
        const models = this.backend.normalizeSessionResponse({ configOptions: r.configOptions })?.models?.availableModels;
        if (Array.isArray(models)) this.availableModels = models.map((model: any) => ({
          modelId: model.modelId, name: model.name,
          totalContextTokens: this.availableModels.find(old => old.modelId === model.modelId)?.totalContextTokens,
          supportsReasoningEffort: model._meta?.supportsReasoningEffort === true,
          reasoningEffort: model._meta?.reasoningEffort,
          reasoningEfforts: offeredEffortValues(model._meta?.reasoningEfforts),
        }));
      }
      const state = this.readConfigState({ configOptions: r.configOptions }, {
        modelId: this.currentModelId,
        reasoningEffort: this.currentReasoningEffort,
        modeId: this.currentModeId,
      });
      if (state.modelId) this.currentModelId = state.modelId;
      if (state.reasoningEffort !== undefined) {
        this.currentReasoningEffort = state.reasoningEffort;
        const current = this.availableModels.find((entry) => entry.modelId === this.currentModelId);
        if (current) current.reasoningEffort = this.currentReasoningEffort;
      }
      if (state.modeId && state.modeId !== this.currentModeId) {
        this.currentModeId = state.modeId;
        this.emit("modeChanged", state.modeId);
      }
      if (this.provider === "deepseek" || this.backend.sessionOwnedConfig) this.emit("modelChanged", this.currentModelId);
      return;
    }
    if (r.event === "commandsUpdate") {
      // Hide config-mutating no-op commands (`/always-approve`) from both the
      // autocomplete and the dispatch gate at the single ingestion point (#31).
      // DeepSeek has no native commands; those names can be real filesystem skills.
      this.availableCommands = this.provider === "deepseek" ? r.commands : filterAdvertisedCommands(r.commands, this.provider);
      this.emit("commandsUpdate", this.availableCommands);
      this.publishContextWindowSelection();
      return;
    }
    if (r.event === "taskBackgrounded") { this.emit("taskBackgrounded", r.payload); return; }
    if (r.event === "taskCompleted") { this.emit("taskCompleted", r.payload); return; }
    if (r.event === "messageChunk" || r.event === "userMessageChunk") {
      this.emit(r.event, r.text, meta, r.messageId);
    } else if (r.event === "thoughtChunk") this.emit("thoughtChunk", r.text);
    else if (r.event === "mediaContent") this.emit("mediaContent", r.media);
    else if (r.event === "toolCall") {
      this.emit("toolCall", r.payload);
      this.emitToolMedia(r.payload);
    } else if (r.event === "toolCallUpdate") {
      this.emit("toolCallUpdate", r.payload);
      this.emitToolMedia(r.payload);
    } else if (r.event === "plan") this.emit("plan", r.payload);
    else this.emit("update", r.payload);
  }

  /**
   * Emit any media carried by a tool call: ACP-standard image/resource blocks
   * (`collectToolImages`) plus grok's image_gen / image_to_video path-in-JSON
   * result, which only the flagged tool-call ids are allowed to produce.
   */
  private emitToolMedia(payload: any): void {
    const id = payload?.toolCallId;
    if (isMediaGenToolCall(payload, this.provider) && typeof id === "string") this.mediaGenCallIds.add(id);
    const media = collectToolImages(payload);
    const generated = this.mediaGenCallIds.has(id);
    if (generated) {
      media.push(...extractGeneratedMediaPaths(payload));
      if (this.provider === "codex" && payload?.status === "completed" && !media.length && this.sessionId) {
        const inferred = inferCodexGeneratedImagePath(
          resolveCodexHome(this.opts.env ?? process.env),
          this.sessionId,
          id,
        );
        if (!inferred) {
          this.opts.log("[media] refused Codex generated-image ids or resolved path");
          return;
        }
        media.push({ media: "image", kind: "path", path: inferred, mimeType: "image/png" });
      }
    }
    // The generation call may carry standard ACP image blocks too. Its
    // tracked id keeps those in the same large output as generated paths.
    for (const m of media) {
      this.emit("mediaContent", !generated && typeof id === "string" && id ? { ...m, toolCallId: id } : m);
    }
  }

  private async handleServerRequest(msg: any): Promise<void> {
    if (this.opts.refuseServerRequests) {
      if (msg.id != null) {
        this.respondError(msg.id, -32601, "Client requests are disabled");
        this.emit("refusedServerRequest", msg.method, msg.params);
      }
      return;
    }
    const { method, id, params } = msg;
    try {
      if (method === "_x.ai/session/setup") {
        if (this.provider === "grok" && !isForeignSessionUpdate(params?.sessionId, this.sessionId)) {
          this.emit("sessionSetup", params);
        }
        if (id != null) this.respondOk(id, {});
        return;
      }
      if (
        method === "_x.ai/mcp/servers_updated" ||
        method === "_x.ai/mcp/init_progress" ||
        method === "_x.ai/mcp_initialized" ||
        method === "_x.ai/mcp/server_status"
      ) {
        this.emit("mcpNotification", method, params);
        if (id != null) this.respondOk(id, {});
        return;
      }
      if (method === "fs/read_text_file") {
        if (!this.fsRead) throw new Error("fsRead handler not registered");
        const content = await this.fsRead(params.path);
        this.respondOk(id, { content });
        return;
      }
      if (method === "fs/write_text_file") {
        if (this.opts.headlessHelper?.mode === "read") {
          this.emit("helperRefused", `Write ${params.path}: ${HELPER_DECLINE}`);
          this.respondError(id, PLAN_BLOCKED_CODE, HELPER_DECLINE);
          return;
        }
        if (!this.fsWrite) throw new Error("fsWrite handler not registered");
        // Snoop grok's own plan.md write as a fallback. Current CLIs send
        // exit_plan_mode with planContent populated; sidebar.ts prefers
        // req.plan over the snooped lastPlanText.
        const grokHome = resolveGrokHome(this.opts.env ?? process.env);
        if (isGrokOwnedPlanFile(params.path, grokHome)) {
          this.emit("planFileContent", params.content ?? "");
        }
        if (this.usesClientPlanGate && shouldBlockWrite(params.path, {
          active: this.planActive,
          workspaceRoot: this.opts.cwd,
          grokHome,
        })) {
          this.emit("mutationBlocked", { kind: "write", target: params.path });
          this.respondError(id, PLAN_BLOCKED_CODE, PLAN_BLOCKED_WRITE_MSG);
          return;
        }
        await this.fsWrite(params.path, params.content);
        this.respondOk(id, {});
        return;
      }
      if (method === "terminal/create") {
        if (this.opts.headlessHelper?.mode === "read") {
          this.emit("helperRefused", `Run ${params.command}: ${HELPER_DECLINE}`);
          this.respondError(id, PLAN_BLOCKED_CODE, HELPER_DECLINE);
          return;
        }
        if (!this.terminal) throw new Error("terminal handler not registered");
        if (this.usesClientPlanGate && shouldBlockTerminal(params.command, {
          active: this.planActive,
          workspaceRoot: this.opts.cwd,
          grokHome: resolveGrokHome(this.opts.env ?? process.env),
          shellDialect: resolvedTerminalShellDialect(),
        })) {
          this.emit("mutationBlocked", { kind: "terminal", target: params.command });
          this.respondError(id, PLAN_BLOCKED_CODE, PLAN_BLOCKED_TERMINAL_MSG);
          return;
        }
        // Environment overrides can change the meaning of an otherwise
        // read-only command (PATH resolution, NODE_OPTIONS, language startup
        // hooks, etc.). Plan mode classifies the command against the host's
        // environment, so do not pass agent-supplied overrides to the spawner.
        const createParams = { ...params };
        if (this.usesClientPlanGate && this.planActive) delete createParams.env;
        const created = this.terminal.create(createParams);
        this.terminalCommands.set(created.terminalId, params.command);
        if (this.provider === "grok" && this.ownsBackgroundUpdate(params.sessionId)) {
          this.liveCommandOutput.bindGrok(params.command, created.terminalId);
        }
        this.respondOk(id, created);
        return;
      }
      if (method === "terminal/output") {
        if (!this.terminal) throw new Error("terminal handler not registered");
        this.respondOk(id, this.terminal.output(params.terminalId));
        return;
      }
      if (method === "terminal/wait_for_exit") {
        if (!this.terminal) throw new Error("terminal handler not registered");
        const r = await this.terminal.waitForExit(params.terminalId);
        this.respondOk(id, r);
        return;
      }
      if (method === "terminal/kill") {
        if (!this.terminal) throw new Error("terminal handler not registered");
        this.terminal.kill(params.terminalId);
        this.respondOk(id, {});
        return;
      }
      if (method === "terminal/release") {
        if (!this.terminal) throw new Error("terminal handler not registered");
        // Snapshot the finished command's output before the buffer is dropped
        // (#41) — release is the last moment it exists.
        const cmd = this.terminalCommands.get(params.terminalId);
        const toolCallId = this.liveCommandOutput.releaseGrok(params.terminalId);
        if (cmd !== undefined) {
          this.terminalCommands.delete(params.terminalId);
          try {
            const snap = this.terminal.output(params.terminalId);
            const stopped = toolCallId && this.backgroundCommands.releaseGrok(toolCallId, snap.exitStatus?.exitCode ?? null,
              (id, running) => this.grokBackgroundStopToken(id, running));
            this.emit("commandDone", {
              command: cmd,
              ...(toolCallId ? { toolCallId } : {}),
              output: snap.output,
              exitCode: snap.exitStatus ? snap.exitStatus.exitCode : null,
              truncated: snap.truncated,
              ...(stopped ? { cancelled: true } : {}),
            });
          } catch { /* terminal already gone — nothing to report */ }
        }
        this.terminal.release(params.terminalId);
        this.respondOk(id, {});
        return;
      }
      if (method === "session/request_permission") {
        const normalizedParams = this.backend.normalizePermissionParams(params);
        const req: PermissionRequest = {
          id,
          sessionId: normalizedParams.sessionId,
          toolCall: normalizedParams.toolCall,
          options: normalizedParams.options ?? [],
          ...(this.provider !== "grok" && normalizedParams._meta !== undefined
            ? { _meta: normalizedParams._meta }
            : {}),
        };
        if (this.opts.headlessHelper) {
          const call = req.toolCall;
          const kind = call?.kind?.toLowerCase();
          const ordinary = kind === "read" || kind === "search"
            || this.opts.headlessHelper.mode === "build" && (kind === "edit" || kind === "delete"
              || kind === "move" || kind === "execute");
          const identity = `${call?.title ?? ""} ${call?.rawInput?.tool_name ?? ""}`;
          const ask = /ask.?user|elicitation|question|mcp[_.:/]|sign.?in|trust|exit.?plan/i.test(identity)
            || typeof call?.rawInput?.server === "string" || /^mcp$/i.test(String(call?.rawInput?.variant));
          const own = !!this.sessionId && (!req.sessionId || req.sessionId === this.sessionId);
          const option = own && ordinary && !ask && req.options.find(option => option.kind === "allow_once");
          if (option) this.respondPermission(id, option.optionId);
          else {
            this.emit("helperRefused", `${call?.title ?? "Permission"}: ${HELPER_DECLINE}`);
            // ACP cancellation can interrupt the turn. Some bridges also label
            // their Stop choice reject_once, alongside a distinct refusal.
            const reject = req.options.find(option => option.kind === "reject_once"
              && option.optionId !== "cancel" && option._meta?.decision !== "abort" && option._meta?.decision !== "timedOut");
            if (reject && this.provider === "grok") {
              // Grok's "No, and tell Grok what to do differently" ends the
              // prompt unless the client supplies the continuation text.
              const reply = makePermissionResponse(id, reject.optionId);
              this.writeLine({ ...reply, result: { ...reply.result, _meta: { followup_message: HELPER_DECLINE } } });
            } else if (reject) this.respondPermission(id, reject.optionId);
            else if (this.provider === "vibe") {
              // Vibe's approval callback interprets this envelope as DENY.
              this.respondPermissionCancelled(id);
            } else this.respondError(id, PLAN_BLOCKED_CODE, HELPER_DECLINE);
          }
          return;
        }
        this.emit("permissionRequest", req);
        return; // response is async, host calls respondPermission()
      }
      if (
        method === "x.ai/exit_plan_mode" ||
        method === "_x.ai/exit_plan_mode"
      ) {
        if (this.opts.headlessHelper) {
          this.emit("helperRefused", `Plan approval: ${params?.planContent ?? params?.plan ?? ""} ${HELPER_DECLINE}`);
          this.respondExitPlan(id, "rejected");
          return;
        }
        const req: ExitPlanRequest = {
          id,
          sessionId: params?.sessionId ?? this.sessionId ?? "",
          plan: params?.planContent ?? params?.plan ?? params?.input?.plan ?? "",
        };
        this.emit("exitPlanRequest", req);
        return;
      }
      if (method === "elicitation/create" && this.opts.headlessHelper) {
        this.emit("helperRefused", `Question: ${JSON.stringify(params?.message ?? params?.requestedSchema ?? "")}. ${HELPER_DECLINE}`);
        this.respondOk(id, { action: "decline" });
        return;
      }
      if (method === "elicitation/create" && this.backend instanceof VibeBackend) {
        const questions = this.backend.elicitationQuestions(params);
        if (!questions.length || isForeignSessionUpdate(params?.sessionId, this.sessionId)) {
          this.respondOk(id, { action: "cancel" });
          return;
        }
        this.vibeQuestions.set(id, questions);
        if (!this.listenerCount("questionRequest")) {
          this.respondQuestionCancelled(id);
          return;
        }
        this.emit("questionRequest", { id, sessionId: params.sessionId, toolCallId: params.toolCallId, questions } satisfies QuestionRequest);
        return;
      }
      if (method === "elicitation/create" && this.provider === "claude") {
        const questions = claudeElicitationQuestions(params);
        if (!questions.length || !this.sessionId || params.sessionId !== this.sessionId
            || !this.listenerCount("questionRequest")) {
          this.respondOk(id, { action: "decline" });
          return;
        }
        this.claudeQuestions.set(id, questions);
        this.emit("questionRequest", { id, sessionId: params.sessionId, toolCallId: params.toolCallId, questions } satisfies QuestionRequest);
        return;
      }
      if (
        method === "x.ai/ask_user_question" ||
        method === "_x.ai/ask_user_question"
      ) {
        if (this.opts.headlessHelper) {
          this.emit("helperRefused", `Question: ${JSON.stringify(params?.questions ?? [])}. ${HELPER_DECLINE}`);
          this.respondOk(id, { outcome: "skip_interview" });
          return;
        }
        const req: QuestionRequest = {
          id,
          sessionId: params?.sessionId ?? this.sessionId ?? "",
          ...(typeof params?.toolCallId === "string" && params.toolCallId
            ? { toolCallId: params.toolCallId } : {}),
          questions: Array.isArray(params?.questions) ? params.questions : [],
        };
        this.emit("questionRequest", req);
        return; // response is async — host calls respondQuestion()/respondQuestionCancelled()
      }
      if (
        method === "_x.ai/session_notification" ||
        method === "x.ai/session_notification"
      ) {
        if (this.routeHookUpdate(params?.update, params?._meta, params?.sessionId)) {
          if (id != null) this.respondOk(id, {});
          return;
        }
        // `model_changed` carries the EFFECTIVE reasoning effort the CLI actually
        // applied (post-resolution) — the authoritative signal that a live
        // set_model override took (or, on a non-conforming build, didn't). Keep
        // `currentReasoningEffort` in sync with reality so a later model switch
        // carries the real value, not an optimistic one.
        const upd = params?.update as { sessionUpdate?: unknown; reasoning_effort?: unknown; model_id?: unknown } | undefined;
        if (this.provider === "grok" && this.ownsBackgroundUpdate(params?.sessionId ?? this.sessionId)
            && !params?._meta?.isReplay && !params?.update?._meta?.isReplay) {
          if (upd?.sessionUpdate === "background_tasks") this.backgroundCommands.acceptGrokSnapshot(params.update.tasks,
            (id, running) => this.grokBackgroundStopToken(id, running));
          if (upd?.sessionUpdate === "turn_completed" && typeof params.update.prompt_id === "string") {
            const taskId = /^task-completed-(.+)$/.exec(params.update.prompt_id)?.[1];
            if (taskId && this.backgroundCommands.endFollowUp(taskId)) {
              this.endTurn(params.update.stop_reason === "cancelled" ? "cancelled" : "completed");
              this.emit("backgroundFollowUpEnded", params.update.stop_reason === "cancelled");
            }
          }
        }
        if (upd?.sessionUpdate === "model_changed") {
          this.currentReasoningEffort =
            typeof upd.reasoning_effort === "string" && upd.reasoning_effort ? upd.reasoning_effort : undefined;
          // Keep the model id in sync too — a server-side model change would
          // otherwise leave a later set_model/setReasoningEffort pointing at the
          // stale model, silently switching it back.
          if (typeof upd.model_id === "string" && upd.model_id) {
            this.currentModelId = resolveModelId(upd.model_id, this.availableModels) ?? upd.model_id;
          }
          const current = this.availableModels.find((model) => model.modelId === this.currentModelId);
          if (current) current.reasoningEffort = this.currentReasoningEffort;
        }
        this.emit("xaiNotification", params?.update);
        if (id != null) this.respondOk(id, {});
        return;
      }
      if (
        method === "_x.ai/session/prompt_complete" ||
        method === "x.ai/session/prompt_complete"
      ) {
        this.emit("xaiPromptComplete", params);
        if (id != null) this.respondOk(id, {});
        return;
      }
      if (
        method === "_x.ai/session/update" ||
        method === "x.ai/session/update"
      ) {
        if (this.loadingChildSessionIds && params?.update?.sessionUpdate === "subagent_spawned") {
          const u = params.update;
          const childId = u.subagentSessionId ?? u.child_session_id ?? u.subagent_id;
          if (typeof childId === "string" && childId) this.loadingChildSessionIds.add(childId);
        }
        if (this.routeHookUpdate(params?.update, params?._meta, params?.sessionId)) {
          if (id != null) this.respondOk(id, {});
          return;
        }
        // Subagent lifecycle stream (subagent_spawned / subagent_finished) —
        // carries the duration_ms + child output that Composer's completed
        // tool_call_update lacks (wire capture:
        // test/fixtures/composer-subagent-session.jsonl), and doubles as a
        // completion backstop for the card.
        this.emit("subagentLifecycle", params?.update, params?._meta);
        if (id != null) this.respondOk(id, {});
        return;
      }
      if (
        method === "_x.ai/git/worktree/status" ||
        method === "x.ai/git/worktree/status"
      ) {
        // Create progress/completion. Parse into a stable shape; emit even when
        // unparseable so the host can log the raw params.
        const status = parseWorktreeStatus(params) ?? { status: "unknown" };
        this.emit("worktreeStatus", status, params);
        if (id != null) this.respondOk(id, {});
        return;
      }
      if (method === "_muse/subscription_usage") {
        // The adapter forwards Muse's raw MSP usage. Only this provider, and
        // only the session that owns the process — a shared adapter stdout
        // must not paint another conversation's account windows.
        if (this.provider === "muse" && params?.sessionId && params.sessionId === this.sessionId) {
          this.emit("subscriptionUsage", museSubscriptionWindows(params.usage));
        }
        if (id != null) this.respondOk(id, {});
        return;
      }

      // unknown server request: emit + ack so the agent doesn't hang
      if (this.opts.headlessHelper && id != null) {
        this.emit("helperRefused", `${method}: ${HELPER_DECLINE}`);
        this.respondError(id, -32601, HELPER_DECLINE);
        return;
      }
      this.emit("serverRequest", msg);
      if (id != null) this.respondOk(id, {});
    } catch (err) {
      this.opts.log(`server request handler error (${method}): ${(err as Error).message}`);
      if (id != null) {
        this.respondError(id, -32603, (err as Error).message || "Internal error");
      }
    }
  }
}
