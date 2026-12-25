import { MspError, spawnMspConnection, type MspHandshake, type SpawnedMspConnection } from "@muse-code/sdk";
import { RequestError, type AgentContext, type AvailableCommand, type ContentBlock, type McpServer, type PromptResponse, type SessionUpdate } from "@agentclientprotocol/sdk";
import { museCliInvocation, readMuseMethods } from "./capabilities.mjs";
import { Projection } from "./projection.mjs";
import { ChildActivity } from "./child-activity.mjs";
import { Approvals } from "./approvals.mjs";
import { museSkillCommands, museSkillInput } from "./skills.mjs";
// A deep import because the SDK root re-exports nothing from `msp.js`, and
// this is the only route to the effort vocabulary. Type-only, so it costs
// the packaging graph nothing; the disk-read assertion in
// `test/muse-session.test.ts` is what catches the union changing under us.
import type { ApprovalMode, ReasoningEffort, SessionConfig, SessionMcpServerConfig } from "@muse-code/sdk/dist/src/msp.js";

// MSP exposes a session-wide vocabulary, with no per-model capability list.
export const REASONING_EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"] as const satisfies readonly ReasoningEffort[];

// This adapter has its own NodeNext rootDir; the host keeps the wire ids in mode-prefs.ts.
const APPROVAL_MODES = { yolo: "allowAll", agent: "promptUnmatched", onRequest: "onRequest", denyUnmatched: "denyUnmatched" } as const satisfies Record<string, ApprovalMode>;
const MODE_NAMES = { yolo: "Allow all", agent: "Prompt unmatched", onRequest: "On request", denyUnmatched: "Deny unmatched" };
const AUTO_REVIEW_PROFILE = ":auto-review";
type PermissionState = {
  profileId?: string; reviewerAuthority?: string; reviewerAttached?: boolean;
  axes?: { filesystem?: string; network?: string };
};
type SessionApprovalState = { approvalMode?: { mode: ApprovalMode }; permissionState?: PermissionState };
function isAutoReview(state: SessionApprovalState, shellSandbox: boolean): boolean {
  const profile = state.permissionState;
  return state.approvalMode?.mode === "onRequest" && profile?.profileId === AUTO_REVIEW_PROFILE
    && profile.reviewerAuthority === "autoReview" && profile.reviewerAttached === true
    && (!shellSandbox || (profile.axes?.filesystem === "sandboxed" && profile.axes.network === "off"));
}
function approvalModeFor(id: string): ApprovalMode | undefined {
  return Object.hasOwn(APPROVAL_MODES, id) ? APPROVAL_MODES[id as keyof typeof APPROVAL_MODES] : undefined;
}

type ModelRoute = { providerId?: string; profileId?: string };

/**
 * The route a `model/list` row names, for `session/setModel`, so a pick is
 * selected the way the Muse CLI selects it. MSP reads an omitted `profileId`
 * as "no profile", not as "the row's profile". A row that declares no route
 * (older hosts, `null`) adds nothing.
 */
function catalogRoute(model: any): ModelRoute {
  return {
    ...(typeof model?.providerId === "string" && model.providerId ? { providerId: model.providerId } : {}),
    ...(typeof model?.profileId === "string" && model.profileId ? { profileId: model.profileId } : {}),
  };
}

/**
 * The efforts a `model/list` row offers, in its order. A row from an older
 * host, or one that reports `"unknown"`, offers the whole vocabulary as before.
 */
function effortMenu(model: any): readonly ReasoningEffort[] {
  const variants: ReasoningEffort[] = Array.isArray(model?.variants)
    ? model.variants.filter((level: unknown) => (REASONING_EFFORTS as readonly unknown[]).includes(level))
    : [];
  return variants.length ? variants : REASONING_EFFORTS;
}

type ModelEfforts = { menu: readonly ReasoningEffort[]; fallback?: ReasoningEffort };
/** A row's effort menu, and its own default when that is on the menu. */
function catalogEfforts(model: any): ModelEfforts {
  const menu = effortMenu(model);
  const fallback = menu.find(level => level === model?.defaultReasoningEffort);
  return { menu, ...(fallback ? { fallback } : {}) };
}

/**
 * A failed Muse turn as an error the host can show. A plain Error reaches the
 * host as JSON-RPC's bare "Internal error" -- the SDK keeps a message only for
 * a RequestError -- so an exhausted subscription read as a crash. Muse's own
 * `message` is human-readable by contract (TurnError); `authRequired` keeps its
 * kind in the text because that is what the host's sign-in check matches.
 */
export function museTurnFailure(terminal: { error?: { kind?: string; message?: string }; reason?: string; terminal?: string }): RequestError {
  const kind = terminal.error?.kind;
  const text = terminal.error?.message?.trim() || terminal.reason?.trim() || "Muse Code could not finish this turn.";
  return new RequestError(-32603, kind === "authRequired" ? `${text} (authRequired)` : text, kind ? { kind } : undefined);
}

/**
 * An ACP prompt as Muse turn input. Muse takes images itself (MSP
 * `TurnInputPart`: `{type: "image", base64Data, mediaType}`); this adapter used
 * to refuse any non-text block with a plain Error, which the host showed as a
 * bare "Internal error" for every attached picture (#211). Anything else is
 * still refused, in words.
 */
export function museTurnInput(prompt: ContentBlock[], skills: ReadonlySet<string> = new Set()) {
  if (!prompt.length) throw new RequestError(-32602, "Muse Code got an empty message.");
  return prompt.map((part, index) => {
    if (part.type === "text") return (index === 0 ? museSkillInput(part.text, skills) : undefined)
      ?? { type: "text" as const, text: part.text };
    if (part.type === "image" && part.data && part.mimeType) return { type: "image" as const, base64Data: part.data, mediaType: part.mimeType };
    throw new RequestError(-32602, `Muse Code can't take this kind of attachment (${part.type}); send text or images.`);
  });
}

function isCompactPrompt(prompt: ContentBlock[]): boolean {
  return prompt.length === 1 && prompt[0].type === "text" && prompt[0].text.trim() === "/compact";
}

const RESUME_RETRY_DELAY_MS = 300;
const RESUME_RETRY_WINDOW_MS = 10_000;

/** turnCount counts completed turns, not prompts. Keep unfinished work and
 *  forks; creation/resume bookkeeping can advance updatedAt on a blank row. */
function isBlankMuseSession(session: Record<string, any>): boolean {
  const hasText = (value: unknown) => typeof value === "string" && !!value.trim();
  return session.turnCount === 0 && session.activeTurnId === null
    && session.forkedFrom === null && session.status !== "running"
    && !hasText(session.firstUserPrompt) && !hasText(session.title)
    && !hasText(session.lastActivityAt);
}

/**
 * How long a closing adapter waits for `muse serve` to actually exit. The host
 * gives every adapter three seconds before it kills the tree, so this stays
 * comfortably inside that: a child that will not go must not be the reason the
 * user's app-quit appears to hang, and it does not need to be, because the host
 * reaps the whole tree the moment we are gone.
 */
const CHILD_EXIT_BUDGET_MS = 2000;

function childExitTimeout(): Promise<undefined> {
  return new Promise<undefined>(resolve => {
    const timer = setTimeout(() => resolve(undefined), CHILD_EXIT_BUDGET_MS);
    timer.unref?.();
  });
}

interface PendingTurn {
  turnId?: string;
  queued?: boolean;
  finished?: boolean;
  cancelRequested?: boolean;
  early: Map<string, Record<string, any>>;
  started: Set<string>;
  resolve: (result: Record<string, any>) => void;
  reject: (error: unknown) => void;
}

/** Owns exactly one MSP child and one conversation or a shared read-only catalog connection. */
export class MuseSession {
  private handshake?: MspHandshake;
  private msp?: SpawnedMspConnection;
  private starting?: Promise<void>;
  private closing?: Promise<void>;
  private sessionId?: string;
  private workspaceRoot?: string;
  private methods = new Set<string>();
  private skillSelectors = new Set<string>();
  private refreshingSkills = false;
  private skillsDirty = false;
  private pendingCompact?: { resolve: (item: Record<string, any>) => void; reject: (error: unknown) => void };
  private forking = false;
  private forkLeave?: { sessionId: string; commandId: string; settle: (released: boolean) => void };
  private reasoningEffort?: ReasoningEffort;
  /** Each catalog row's provider route, sent back with a selection of that row. */
  private modelRoutes = new Map<string, ModelRoute>();
  /** Each catalog row's effort menu and its own default, and the model in use. */
  private modelEfforts = new Map<string, ModelEfforts>();
  private currentModelId?: string;
  private approvalMode: ApprovalMode = "promptUnmatched";
  private autoReviewRequested = false;
  private autoReview = false;
  private autoReviewAvailable = false;
  private trustWorkspace = false;
  private shellSandbox = true;
  private sandboxUnavailable?: "cloud" | "windows";
  private explainedWindowsModeRepair = false;
  private pendingModeRepairs = 0;
  private creating = false;
  private replayBuffer?: { method: string; params: Record<string, any> }[];
  private replayChildren?: Map<string, { cardId: string; terminal: boolean }>;
  private childActivity?: ChildActivity;
  private pending?: PendingTurn;
  private followUpTurnId?: string;
  private updates = Promise.resolve();
  private readonly projection: Projection;
  private readonly approvals: Approvals;

  constructor(
    private readonly client: Pick<AgentContext, "notify" | "request">,
    private readonly log: (message: string) => void,
    private readonly fatal: (error: unknown) => void,
    private readonly spawn = spawnMspConnection,
    private readonly probeMethods = readMuseMethods,
  ) {
    this.projection = new Projection(update => this.publish(update), log, (cardId, childSessionId, terminal) => {
      if (!this.childActivity || this.closing || childSessionId === this.sessionId) return;
      if (this.replayChildren) this.replayChildren.set(childSessionId, { cardId, terminal });
      else void this.childActivity.observe(childSessionId, cardId, terminal);
    });
    this.approvals = new Approvals(
      params => this.client.request("session/request_permission", params),
      params => this.connection().command("approval/decide", params),
      () => this.cancel(this.sessionId!),
      error => this.fail(error),
      () => this.approvalMode === "allowAll",
    );
  }

  private publish(update: SessionUpdate): void {
    const sessionId = this.sessionId!;
    this.updates = this.updates.then(() => this.client.notify("session/update", { sessionId, update }));
    void this.updates.catch(error => this.fail(error));
  }

  capabilities() {
    return {
      steer: this.methods.has("turn/steer"),
      compact: this.methods.has("session/compact"),
      fork: this.methods.has("session/fork") && this.methods.has("session/leave"),
      skills: this.methods.has("skill/list"),
      autoReview: this.autoReviewAvailable,
    };
  }

  initialize(): Promise<void> {
    if (this.closing) return Promise.reject(new Error("Muse adapter is closing"));
    return this.starting ??= this.start();
  }

  private async start(): Promise<void> {
    const executable = process.env.MUSE_CODE_EXECUTABLE;
    if (!executable) throw new Error("MUSE_CODE_EXECUTABLE must name the installed Muse CLI");
    const posture = JSON.parse(process.env.GROK_MUSE_POSTURE || "{}");
    this.sandboxUnavailable = posture.sandboxUnavailable === "cloud" || posture.sandboxUnavailable === "windows"
      ? posture.sandboxUnavailable : undefined;
    this.autoReviewRequested = posture.mode === "autoReview";
    // On Windows and cloud the shell flags are the same in either mode, so
    // session/start can use the fallback if this CLI has no reviewer profile.
    const approvalMode = this.autoReviewRequested && this.sandboxUnavailable ? posture.autoReviewFallback : posture.mode;
    this.approvalMode = approvalModeFor(approvalMode) ?? "promptUnmatched";
    if (this.approvalMode === "denyUnmatched") this.approvalMode = "promptUnmatched";
    // Cloud checks saved On request before attaching; Windows repairs it on
    // replay. Both hosts seed new conversations with the safe default.
    if (this.sandboxUnavailable && this.approvalMode === "onRequest") this.approvalMode = "promptUnmatched";
    this.shellSandbox = !this.sandboxUnavailable && (posture.mode === "onRequest" || this.autoReviewRequested
      || (posture.mode !== "yolo" && posture.shellSandbox !== false));
    this.assertSandbox(this.approvalMode);
    const args = ["serve"];
    if (posture.helperMode === "read") args.push("--disable-write", "--disable-shell");
    if (posture.helperMode === "read" || posture.helperMode === "build") args.push("--no-session-log");
    if (posture.compact) {
      args.push("-c", `context_compaction.soft_threshold=${posture.compact.soft}`,
        "-c", `context_compaction.hard_threshold=${posture.compact.hard}`);
    }
    if (!this.shellSandbox) args.push("--disable-sandbox");
    if (!this.sandboxUnavailable && !this.autoReviewRequested
      && (posture.sandboxNetwork === "restricted" || posture.sandboxNetwork === "enabled")) {
      args.push("--sandbox-network", posture.sandboxNetwork);
    }
    this.trustWorkspace = !posture.helperMode && posture.trustWorkspaces !== false;
    if (this.trustWorkspace) args.push("--trust-workspace");
    const methods = this.probeMethods(executable).catch(error => {
      this.log(`Muse schema export unavailable: ${String(error)}`);
      return new Set<string>();
    });
    const experimental = this.probeMethods(executable, true).then(index => index.has("permissionProfile/list"), () => false);
    const handshake = this.handshake = this.spawn({
      ...museCliInvocation(executable, args),
      cwd: process.cwd(), env: process.env,
      onStderr: chunk => process.stderr.write(chunk) });
    handshake.onNotification(notification => {
      try { this.notification(notification.method, notification.params ?? {}); }
      catch (error) { this.fail(error); }
    });
    handshake.onProtocolError(error => this.fail(error));
    handshake.onServerRequest(async request => {
      if (request.method === "approval/request" && request.params && typeof request.params.sessionId === "string") {
        if (request.params.sessionId === this.sessionId) this.notification("approval/requested", request.params);
        // The server request is only a presentation receipt. The decision is
        // sent separately using the offered choice and requirement ids.
        return {};
      }
      const error = new Error(`Unsupported Muse server request: ${request.method}`);
      this.fail(error);
      throw error;
    });
    void handshake.exited.then(exit => {
      if (!this.closing) this.fail(new Error(`Muse exited unexpectedly: ${JSON.stringify(exit)}`));
    }, error => this.fail(error));
    // The lookup has its own limit. Counted in Muse's 20 s, a slow one on a machine that is
    // just starting used up the time Muse itself needed.
    const experimentalApi = await experimental;
    const timeout = setTimeout(() => this.fail(new Error("Muse initialize timed out")), 20_000);
    try {
      this.msp = await handshake.initialize({ clientInfo: { name: "grok_build_muse_adapter", version: "1" },
        capabilities: { requestedCapabilities: ["sessionMcp"], experimentalApi, userInputDialogs: false } });
      this.log(`Muse initialized: ${JSON.stringify(this.msp.initializeResult.serverInfo)}`);
      if (this.msp.fingerprintWarning) this.log(`Muse schema warning: ${JSON.stringify(this.msp.fingerprintWarning)}`);
      void this.msp.connection.closed.then(() => {
        if (!this.closing) this.fail(new Error("Muse transport closed"));
      });
      this.methods = await methods;
      if (experimentalApi) {
        try {
          const { profiles } = await this.connection().request("permissionProfile/list", {});
          this.autoReviewAvailable = Array.isArray(profiles) && profiles.some(
            profile => profile?.profileId === AUTO_REVIEW_PROFILE && profile.available === true
              && profile.reviewerAuthority === "autoReview");
        } catch (error) {
          this.log(`Muse permission profile catalog unavailable: ${String(error)}`);
        }
      }
      this.projection.forkIds = this.capabilities().fork;
      this.projection.stopWorkflows = this.methods.has("workflow/cancel");
      this.projection.stopSubagents = this.methods.has("subagent/stop");
      this.projection.stopBackgroundCommands = this.methods.has("task/stop");
      if (this.methods.has("view/subscribe")) {
        const { connection } = this.msp;
        this.childActivity = new ChildActivity((method, params) => connection.request(method, params), this.methods,
          (cardId, update) => this.publish({ ...update, _meta: { ...update._meta, "muse/childCardId": cardId } }), this.log);
      }
    } finally { clearTimeout(timeout); }
  }

  private connection() {
    if (!this.msp || this.closing) throw new Error("Muse connection is not available");
    return this.msp.connection;
  }

  private get sessionMcpGranted(): boolean {
    return this.msp?.initializeResult.grantedCapabilities?.includes("sessionMcp") === true;
  }

  private sessionMcpConfig(servers: McpServer[]): { config?: SessionConfig } {
    if (!this.trustWorkspace || !this.sessionMcpGranted) return {};
    const stdio = servers.filter(server => "command" in server);
    if (!stdio.length) return {};
    return { config: { mcpServers: Object.fromEntries(stdio.map(server => [server.name, {
      transport: "stdio",
      mode: "optional",
      command: server.command,
      args: server.args,
      env: Object.fromEntries(server.env.map(({ name, value }) => [name, value])),
    } satisfies SessionMcpServerConfig])) } };
  }

  private agentMessagingMeta(servers: McpServer[]): { museAgentMessaging: true } | undefined {
    return this.trustWorkspace && this.sessionMcpGranted
      && servers.some(server => server.name === "afkpilot" && "command" in server)
      ? { museAgentMessaging: true } : undefined;
  }

  async newSession(workspaceRoot: string, mcpServers: McpServer[]) {
    if (this.sessionId || this.creating) throw new Error("Muse adapter already owns a session");
    this.creating = true;
    try {
      const autoReview = this.autoReviewRequested && this.autoReviewAvailable;
      const result = await this.connection().command("session/start", {
        workspaceRoot, ...this.sessionMcpConfig(mcpServers),
        ...(autoReview ? { permissionProfile: AUTO_REVIEW_PROFILE } : { approvalMode: this.approvalMode }),
      }).catch(error => {
        if (autoReview && error instanceof MspError && error.data?.reason === "permission_profile_reviewer_unavailable") {
          throw new RequestError(-32602, "Muse's automated reviewer is unavailable. Try again or choose another approval mode.");
        }
        throw error;
      });
      const session = result.session as (SessionApprovalState & { sessionId?: string; modelId?: string }) | undefined;
      if (!session?.sessionId) throw new Error("Muse session/start returned no sessionId");
      if (autoReview && !isAutoReview(session, this.shellSandbox)) {
        const error = new Error("Muse did not confirm the Auto-review profile.");
        this.fail(error);
        throw error;
      }
      this.sessionId = session.sessionId;
      this.workspaceRoot = workspaceRoot;
      this.autoReview = autoReview;
      this.approvalMode = session.approvalMode?.mode ?? this.approvalMode;
      this.assertSandbox(this.approvalMode);
      await this.refreshSkills();
      return { sessionId: session.sessionId, models: await this.models(session.modelId),
        _meta: this.agentMessagingMeta(mcpServers), ...this.modes(session.approvalMode?.mode) };
    } finally { this.creating = false; }
  }

  private async refreshSkills(): Promise<void> {
    if (!this.capabilities().compact && !this.capabilities().skills) return;
    this.skillsDirty = true;
    if (this.refreshingSkills) return;
    this.refreshingSkills = true;
    const sessionId = this.sessionId!;
    try {
      do {
        this.skillsDirty = false;
        let commands: AvailableCommand[] = [];
        if (this.capabilities().skills) {
          try {
            const result = await this.connection().request("skill/list", { sessionId });
            commands = museSkillCommands(result.skills);
          } catch (error) {
            this.log(`Muse skill/list failed: ${String(error)}`);
            if (this.skillSelectors.size) continue; // Keep the last good catalog.
          }
        }
        if (this.sessionId !== sessionId || this.closing) return;
        this.skillSelectors = new Set(commands.map(command => command.name));
        if (this.capabilities().compact) {
          commands.unshift({ name: "compact", description: "Summarize the conversation so far to free up context",
            _meta: { "afk/compact": true } });
        }
        this.publish({ sessionUpdate: "available_commands_update", availableCommands: commands });
        await this.updates;
      } while (this.skillsDirty);
    } finally { this.refreshingSkills = false; }
  }

  async models(currentModelId?: string) {
    const catalog = await this.connection().request("model/list", {});
    if (!Array.isArray(catalog.models)) throw new Error("Muse model/list returned no models");
    this.modelRoutes = new Map(catalog.models.map((model: any) => [model.modelId, catalogRoute(model)]));
    this.modelEfforts = new Map(catalog.models.map((model: any) => [model.modelId, catalogEfforts(model)]));
    const activeModelId = currentModelId ?? catalog.models.find((m: any) => m.isDefault)?.modelId;
    this.currentModelId = activeModelId;
    return { currentModelId: activeModelId,
      availableModels: catalog.models.map((model: any) => ({ modelId: model.modelId,
        name: model.displayLabel || model.modelId, description: model.description ?? undefined,
        _meta: { totalContextTokens: model.contextLimit,
          supportsReasoningEffort: true,
          reasoningEfforts: effortMenu(model).map(value => ({ value })),
          ...(model.modelId === activeModelId && this.reasoningEffort !== undefined
            ? { reasoningEffort: this.reasoningEffort } : {}),
        } })) };
  }

  async listSessions(cwd?: string, cursor?: string | null) {
    const result = await this.connection().request("session/list", {
      ...(cwd ? { workspaceRoot: cwd } : {}), ...(cursor ? { cursor } : {}), limit: 200,
    });
    if (!Array.isArray(result.sessions)) throw new Error("Muse session/list returned no sessions");
    return { sessions: result.sessions.filter((s: any) => !isBlankMuseSession(s)).map((s: any) => ({ sessionId: s.sessionId, cwd: s.workspaceRoot,
      title: s.title || s.firstUserPrompt, updatedAt: s.updatedAt,
      _meta: { createdAt: s.createdAt, turnCount: s.turnCount, modelId: s.modelId, branch: s.branch } })),
      nextCursor: result.nextCursor as string | null };
  }

  async setModel(sessionId: string, modelId: string) {
    this.assertSession(sessionId);
    const model = { modelId, ...this.modelRoutes.get(modelId) };
    const result = await this.connection().command("session/setModel", { sessionId, model });
    this.log(`Muse model selection: ${JSON.stringify({ ...model, status: result.status })}`);
    if (result.status !== "accepted") throw new Error("Muse model selection was rejected");
    this.currentModelId = modelId;
    // The session's effort outlives a model switch, and a level the new model
    // does not list is accepted and then fails every turn (Spark 1.2 has no
    // Max). Such a level becomes the new model's own default.
    const efforts = this.modelEfforts.get(modelId);
    const effort = this.reasoningEffort;
    if (effort && efforts?.fallback && !efforts.menu.includes(effort)) {
      const reset = await this.connection().command("session/setReasoningEffort", { sessionId, reasoningEffort: efforts.fallback });
      this.log(`Muse effort ${effort} is not offered by ${modelId}; set ${efforts.fallback}: ${reset.status}`);
      if (reset.status === "accepted") this.reasoningEffort = efforts.fallback;
    }
    return {};
  }

  private modes(mode: unknown) {
    if (this.autoReview) return { modes: { currentModeId: "autoReview", availableModes: [{ id: "autoReview", name: "Auto-review" }] } };
    const currentModeId = Object.keys(APPROVAL_MODES).find(id => approvalModeFor(id) === mode);
    if (!currentModeId) return {};
    return { modes: { currentModeId, availableModes: Object.entries(MODE_NAMES)
      .filter(([id]) => id !== "denyUnmatched" && (!this.sandboxUnavailable || id !== "onRequest")).map(([id, name]) => ({ id, name })) } };
  }

  private assertSandbox(mode: unknown): void {
    // Auto-review also reports onRequest as its legacy mode. Its attached
    // reviewer was verified separately before this session became available.
    if (this.autoReview) return;
    if (mode === "onRequest" && this.sandboxUnavailable) {
      throw new RequestError(-32602, this.sandboxUnavailable === "cloud"
        ? "Muse On request is unavailable on cloud machines. Open this conversation on a desktop to change its mode, or start a new cloud conversation in Prompt unmatched."
        : "Muse On request is unavailable on Windows because Muse's shell sandbox cannot run there. Use Prompt unmatched or Allow all.");
    }
    if (mode === "onRequest" && !this.shellSandbox) {
      throw new Error("Muse On request requires the shell sandbox. Reopen with a sandboxed process before continuing.");
    }
  }

  private needsModeRepair(mode: unknown): boolean {
    // The verified Auto-review profile reports On request as its legacy mode.
    return !this.autoReview && (mode === "denyUnmatched" || (mode === "onRequest" && this.sandboxUnavailable === "windows"));
  }

  private publishMode(mode: unknown): Promise<void> {
    const modes = this.modes(mode).modes;
    if (!modes) return this.updates;
    this.approvalMode = mode as ApprovalMode;
    const repair = this.needsModeRepair(mode);
    if (repair) this.pendingModeRepairs++;
    this.updates = this.updates.then(async () => {
      // Repair the durable mode before publishing or admitting a resumed turn.
      // Deny unmatched blocks Muse's own reminder agent (research/muse-modes.md).
      if (repair) {
        await this.setMode(this.sessionId!, "agent");
        this.pendingModeRepairs--;
      } else this.approvalMode = mode as ApprovalMode;
      const explain = repair && mode === "onRequest" && !this.explainedWindowsModeRepair;
      if (explain) this.explainedWindowsModeRepair = true;
      await this.client.notify("session/update", {
        sessionId: this.sessionId!, update: { sessionUpdate: "current_mode_update", currentModeId: repair ? "agent" : modes.currentModeId,
          ...(explain ? { _meta: { "muse/modeNotice": "This conversation was reopened in Prompt unmatched because Muse's shell sandbox is unavailable on Windows. Muse will ask for approval when no rule matches." } } : {}) },
      });
    });
    void this.updates.catch(error => this.fail(error));
    return this.updates;
  }

  async setMode(sessionId: string, modeId: string) {
    this.assertSession(sessionId);
    if (this.autoReview || modeId === "autoReview") {
      if (this.autoReview && modeId === "autoReview") return { _meta: this.modes(this.approvalMode) };
      throw new RequestError(-32602, "Start a new chat to change approval mode.");
    }
    if (modeId === "denyUnmatched") throw new Error("Muse Deny unmatched is temporarily unavailable; use Prompt unmatched.");
    const mode = approvalModeFor(modeId);
    if (!mode) throw new Error("Muse does not offer Plan mode or unknown approval modes");
    this.assertSandbox(mode);
    const result = await this.connection().command("session/setApprovalMode", { sessionId, mode });
    const effective = result.effectiveMode as { mode?: string } | undefined;
    if (result.status !== "accepted" || effective?.mode !== mode) throw new Error("Muse approval mode was not accepted");
    this.approvalMode = mode;
    return { _meta: this.modes(effective.mode) };
  }

  async setReasoningEffort(sessionId: string, reasoningEffort: ReasoningEffort) {
    this.assertSession(sessionId);
    // A remembered level can predate the model's menu (a new chat, an older
    // build). Muse would accept it and fail the turn, so refuse it here.
    const menu = this.currentModelId ? this.modelEfforts.get(this.currentModelId)?.menu : undefined;
    if (menu && !menu.includes(reasoningEffort)) {
      throw new RequestError(-32602, `${this.currentModelId} does not offer the "${reasoningEffort}" effort`);
    }
    const result = await this.connection().command("session/setReasoningEffort", { sessionId, reasoningEffort });
    if (result.status !== "accepted") throw new Error(`Muse reasoning effort "${reasoningEffort}" was rejected`);
    this.reasoningEffort = reasoningEffort;
    return {};
  }

  private async resumeSession(sessionId: string, mcpServers: McpServer[]) {
    const deadline = Date.now() + RESUME_RETRY_WINDOW_MS;
    do {
      try {
        // Each command() mints a fresh commandId on the existing connection.
        return await this.connection().command("session/resume", {
          sessionId, history: "inline", ...this.sessionMcpConfig(mcpServers),
        });
      } catch (error) {
        if (!(error instanceof MspError) || (error.kind !== "sessionInUse" && error.code !== -32021)) throw error;
        // Other serves briefly take the writer lease even for sessions they do
        // not own. This is transient despite MSP reporting retryable: false.
        const remaining = deadline - Date.now();
        if (remaining <= 0) break;
        await new Promise(resolve => setTimeout(resolve, Math.min(RESUME_RETRY_DELAY_MS, remaining)));
      }
    } while (Date.now() < deadline);
    // An ordinary Error loses its message at the ACP boundary.
    throw new RequestError(-32021, "Muse Code is busy with this conversation in another window. Try again in a moment.");
  }

  async loadSession(sessionId: string, cwd: string, mcpServers: McpServer[]) {
    if (this.sessionId || this.creating) throw new Error("Muse adapter already owns a session");
    this.creating = true;
    this.sessionId = sessionId;
    this.replayBuffer = [];
    try {
      if (this.autoReviewRequested && !this.autoReviewAvailable) {
        throw new RequestError(-32602, "Muse cannot reopen this Auto-review chat on this machine.");
      }
      if (this.sandboxUnavailable === "cloud" && !this.autoReviewRequested) {
        // session/read exposes only the legacy mode, which is also onRequest
        // for Auto-review. Only saved Auto-review chats may try attaching;
        // verify their profile before processing any replayed approvals.
        const stored = await this.connection().request("session/read", { sessionId });
        this.assertSandbox((stored.session as SessionApprovalState | undefined)?.approvalMode?.mode);
      }
      const result = await this.resumeSession(sessionId, mcpServers);
      const resumed = result.session as any;
      if (resumed?.sessionId !== sessionId || resumed.workspaceRoot !== cwd) throw new Error("Muse resume workspace/session mismatch");
      this.workspaceRoot = cwd;
      if (this.autoReviewRequested && !isAutoReview(resumed, this.shellSandbox)) {
        throw new RequestError(-32602, "Muse did not restore the Auto-review profile.");
      }
      this.autoReview = this.autoReviewRequested;
      // Native mode must reach the host before Muse reissues pending approvals.
      await this.publishMode(resumed.approvalMode?.mode);
      // Preserve the replayed fact for the host's next start, but never admit
      // tools or pending approvals under On request in this unsandboxed child.
      this.assertSandbox(this.approvalMode);
      const history = result.history as any;
      this.reasoningEffort = history?.snapshot?.state?.reasoningEffort?.reasoningEffort;
      const seen = new Set<string>();
      let items: any[];
      if (history?.mode === "inline" && Array.isArray(history.items)) items = history.items;
      else if (history?.mode === "snapshot" && Array.isArray(history.snapshot?.state?.items)) items = history.snapshot.state.items;
      else {
        // Fold complete durable revisions before projecting: replay deltas are not history.
        const folded = new Map<string, any>();
        let cursor: string | undefined;
        const cursors = new Set<string>();
        let reachedHead = false;
        do {
          const page = await this.connection().request("view/page", { sessionId, direction: "forward", limit: 1000,
            ...(cursor ? { cursor } : {}) });
          if (!Array.isArray(page.events)) throw new Error("Muse history page returned no events");
          for (const event of page.events as any[]) {
            const params = event.params ?? {};
            if (typeof params.viewCursor === "string") seen.add(params.viewCursor);
            const item = params.item;
            if (item && (!folded.has(item.itemId) || folded.get(item.itemId).revision < item.revision)) folded.set(item.itemId, item);
            if (params.viewCursor === result.viewCursor) { reachedHead = true; break; }
          }
          if (reachedHead || !page.nextCursor) break;
          cursor = String(page.nextCursor);
          if (cursors.has(cursor)) throw new Error("Muse history page cursor repeated");
          cursors.add(cursor);
        } while (true);
        items = [...folded.values()];
      }
      this.replayChildren = new Map();
      for (const item of items) this.projection.acceptHistory(item);
      if (history?.snapshot?.state?.contextUsage) {
        this.projection.accept("session/contextUsage", history.snapshot.state.contextUsage);
      }
      const buffered = this.replayBuffer;
      this.replayBuffer = undefined;
      for (const event of buffered) if (!seen.has(event.params.viewCursor)) this.notification(event.method, event.params);
      const children = this.replayChildren;
      this.replayChildren = undefined;
      await Promise.all([...children].map(([id, { cardId, terminal }]) => this.childActivity?.observe(id, cardId, terminal)));
      await this.updates;
      this.assertSandbox(this.approvalMode);
      if (Array.isArray(result.pendingRequests) && result.pendingRequests.length) {
        const pending = await this.connection().request("approval/listPending", { sessionId });
        if (Array.isArray(pending.userInputs) && pending.userInputs.length) throw new Error("Muse resume has an unsupported user-input request");
        for (const approval of (pending.approvals as any[] ?? [])) this.approvals.accept("approval/requested", approval);
      }
      await this.updates;
      await this.refreshSkills();
      return { _meta: { models: await this.models(resumed.modelId), ...this.agentMessagingMeta(mcpServers) },
        ...this.modes(this.approvalMode) };
    } catch (error) {
      this.sessionId = undefined;
      this.projection.clear();
      this.childActivity?.close();
      this.fail(error);
      throw error;
    } finally { this.replayBuffer = undefined; this.replayChildren = undefined; this.creating = false; }
  }

  async prompt(sessionId: string, prompt: ContentBlock[]): Promise<PromptResponse> {
    this.assertSession(sessionId);
    if (this.pendingModeRepairs || this.needsModeRepair(this.approvalMode)) await this.updates;
    this.assertSandbox(this.approvalMode);
    if (this.pending || this.pendingCompact || this.forking) throw new Error("Muse session already has an active prompt");
    if (isCompactPrompt(prompt)) return this.compact(sessionId);
    const input = museTurnInput(prompt, this.skillSelectors);
    let pending!: PendingTurn;
    const completed = new Promise<Record<string, any>>((resolve, reject) => {
      pending = { resolve, reject, early: new Map(), started: new Set() };
    });
    // A transport failure can arrive while turn/start is still awaiting admission.
    void completed.catch(() => {});
    this.pending = pending;
    try {
      // Approvals belong to Muse's turns, not to this prompt: one raised by a turn
      // Muse runs on its own must stay answerable while this prompt queues behind it.
      const admitted = await Promise.race([this.connection().command("turn/start", {
        sessionId, ifBusy: "queue", input,
      }), completed.then(() => new Promise<never>(() => {}))]);
      if (admitted.status !== "accepted" || typeof admitted.turnId !== "string" || !admitted.turnId
        || (admitted.disposition !== "started" && admitted.disposition !== "queued")) {
        throw new Error(`Muse did not admit a prompt turn: ${JSON.stringify(admitted)}`);
      }
      pending.turnId = admitted.turnId;
      pending.queued = admitted.disposition === "queued" && !pending.started.has(admitted.turnId);
      pending.started.clear();
      this.log(`Muse turn admitted: ${admitted.turnId}`);
      const early = pending.early.get(admitted.turnId);
      if (early) {
        pending.finished = true;
        pending.resolve(early);
      }
      else if (pending.cancelRequested) await this.cancel(sessionId);
      pending.early.clear();
      const terminal = await completed;
      await this.updates;
      await this.readSubscriptionUsage();
      this.log(`Muse turn completed: ${JSON.stringify({ turnId: terminal.turnId, terminal: terminal.terminal, kind: terminal.error?.kind })}`);
      if (terminal.terminal === "completed") return { stopReason: "end_turn" };
      if (terminal.terminal === "cancelled") return { stopReason: "cancelled" };
      throw museTurnFailure(terminal);
    } finally {
      this.pending = undefined;
    }
  }

  async steer(sessionId: string, prompt: ContentBlock[]) {
    this.assertSession(sessionId);
    if (!this.capabilities().steer) throw RequestError.methodNotFound("turn/steer");
    const pending = this.pending;
    const expectedTurnId = pending?.turnId;
    if (!expectedTurnId || pending.finished || pending.queued || isCompactPrompt(prompt)) return { outcome: "refused" };
    try {
      const result = await this.connection().command("turn/steer", {
        sessionId, expectedTurnId, input: museTurnInput(prompt, this.skillSelectors),
      });
      if (result.status === "accepted" && result.turnId === expectedTurnId) return { outcome: "injected" };
      throw new Error("Muse returned an unexpected steer acknowledgement");
    } catch (error) {
      if (error instanceof MspError && error.code === -32601) throw RequestError.methodNotFound("turn/steer");
      // These are explicit refusals, so the host can safely send the text once
      // the turn ends. A lost acknowledgement cannot authorize a second send.
      if (error instanceof RequestError || (error instanceof MspError
        && ["commandRejected", "sessionNotLoaded", "invalidParams", "skillNotFound", "overloaded", "backpressured", "inputTooLarge"].includes(error.kind))) {
        return { outcome: "refused" };
      }
      throw error;
    }
  }

  private async compact(sessionId: string): Promise<PromptResponse> {
    if (!this.capabilities().compact) throw RequestError.methodNotFound("session/compact");
    const completed = new Promise<Record<string, any>>((resolve, reject) => {
      this.pendingCompact = { resolve, reject };
    });
    void completed.catch(() => {});
    try {
      const result = await this.connection().command("session/compact", { sessionId }).catch(error => {
        if (error instanceof MspError && error.kind === "commandRejected" && error.data.reason === "missing_run") {
          return { status: "noop" };
        }
        throw error;
      });
      if (result.status === "noop") return { stopReason: "end_turn", _meta: { compactOutcome: "noop" } };
      if (result.status !== "accepted") throw new Error("Unexpected Muse compaction acknowledgement");
      const { outcome, reason } = await completed;
      await this.updates;
      if (outcome === "compacted" || outcome === "noop") {
        if (outcome === "compacted") await this.readSubscriptionUsage();
        return { stopReason: "end_turn", _meta: { compactOutcome: outcome } };
      }
      if (outcome === "cancelled") return { stopReason: "cancelled" };
      this.log(`Muse compaction failed: ${typeof reason === "string" ? reason : "unknown reason"}`);
      throw new RequestError(-32603, "Muse Code could not compact this conversation.");
    } finally { this.pendingCompact = undefined; }
  }

  async fork(sessionId: string, cwd: string, messageId?: string) {
    this.assertSession(sessionId);
    if (!this.capabilities().fork) throw RequestError.methodNotFound("session/fork");
    if (cwd !== this.workspaceRoot || this.pending || this.pendingCompact || this.forking) {
      throw new RequestError(-32602, "Muse cannot fork this conversation right now.");
    }
    const lastTurnId = messageId === undefined ? undefined : this.projection.replyTurnId(messageId);
    if (messageId !== undefined && !lastTurnId) throw RequestError.invalidParams();
    this.forking = true;
    try { return await this.forkAndRelease(sessionId, cwd, lastTurnId); }
    finally { this.forking = false; }
  }

  private async forkAndRelease(sessionId: string, cwd: string, lastTurnId?: string) {
    const connection = this.connection();
    const result = await connection.command("session/fork", {
      sessionId, excludeItems: true, ...(lastTurnId ? { cutPoint: { lastTurnId } } : {}),
    }).catch(error => {
      if (error instanceof MspError && error.kind === "forkBoundaryInvalid") throw RequestError.invalidParams();
      if (error instanceof MspError && error.code === -32601) throw RequestError.methodNotFound("session/fork");
      throw error;
    });
    const fork = result.session as { sessionId?: string; workspaceRoot?: string; forkedFrom?: { sessionId: string } } | undefined;
    if (!fork?.sessionId || fork.sessionId === sessionId || fork.workspaceRoot !== cwd || fork.forkedFrom?.sessionId !== sessionId) {
      throw new Error("Muse fork returned an unexpected conversation");
    }
    // Fork loads the copy in this serve. Release only its writer before AFK
    // opens it in a new process. The original still owns its own live work.
    const commandId = connection.mintCommandId();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const released = new Promise<boolean>(settle => {
      this.forkLeave = { sessionId: fork.sessionId!, commandId, settle };
      timer = setTimeout(() => settle(false), 10_000);
    });
    try {
      const ack = await connection.command("session/leave", { sessionId: fork.sessionId }, { commandId });
      if (ack.status !== "accepted" || !await released) throw new Error("Muse could not release the fork");
    } finally {
      clearTimeout(timer);
      this.forkLeave = undefined;
    }
    return { sessionId: fork.sessionId };
  }

  async stopDelegatedWork(sessionId: string, kind: "workflow" | "subagent" | "backgroundCommand", id: string): Promise<{ stopped: boolean }> {
    this.assertSession(sessionId);
    const target = this.projection.stopTarget(kind, id);
    if (!target) return { stopped: false };
    try {
      const result = kind === "backgroundCommand"
        ? await this.connection().command("task/stop", { sessionId, taskId: target })
        : kind === "workflow"
        ? await this.connection().command("workflow/cancel", { sessionId, workflowRunId: target })
        : await this.connection().command("subagent/stop", { sessionId, subagentId: target });
      return { stopped: result.status === "accepted" };
    } catch (error) {
      if (error instanceof MspError && (error.kind === "commandRejected" || error.kind === "notFound")) {
        return { stopped: false };
      }
      throw error;
    }
  }

  async cancel(sessionId: string): Promise<void> {
    this.assertSession(sessionId);
    const pending = this.pending;
    if (!pending) {
      const turnId = this.followUpTurnId;
      if (turnId) {
        try { await this.connection().command("turn/cancel", { sessionId, turnId }); }
        catch (error) {
          if (!(error instanceof MspError) || (error.kind !== "commandRejected" && error.kind !== "notFound")) throw error;
        }
      }
      return;
    }
    pending.cancelRequested = true;
    const turnId = pending.turnId;
    if (!turnId) return; // Admission will cancel using its authoritative ID.
    if (pending.queued) {
      try {
        await this.connection().command("turn/unqueue", { sessionId, turnId });
        return; // Settlement is turn/unqueued, not the command acknowledgement.
      } catch (error) {
        if (!(error instanceof MspError) || error.kind !== "commandRejected") throw error;
        // Launch can win the reclaim race. Stop only this same admitted turn.
      }
    }
    await this.connection().command("turn/cancel", { sessionId, turnId });
  }

  private assertSession(id: string): void {
    if (!this.sessionId || id !== this.sessionId) throw new Error("Unknown Muse session");
  }

  /** MSP `usage/read` after a turn, and `usage/changed` (no session id). The
   *  host maps the raw payload. A failed read is logged and never fatal. */
  private async readSubscriptionUsage(): Promise<void> {
    if (!this.sessionId) return;
    try {
      const result = await this.connection().request("usage/read", {});
      const usage = result?.usage;
      if (usage && typeof usage === "object") await this.publishSubscriptionUsage(usage as Record<string, any>);
    } catch (error) {
      this.log(`Muse usage/read failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private publishSubscriptionUsage(usage: Record<string, any>): Promise<void> {
    const sessionId = this.sessionId;
    if (!sessionId) return Promise.resolve();
    try {
      return Promise.resolve(this.client.notify("_muse/subscription_usage", { sessionId, usage })).catch(error => {
        this.log(`Muse subscription usage was not delivered: ${error instanceof Error ? error.message : String(error)}`);
      });
    } catch (error) {
      this.log(`Muse subscription usage was not delivered: ${error instanceof Error ? error.message : String(error)}`);
      return Promise.resolve();
    }
  }

  private notification(method: string, params: Record<string, any>): void {
    if (this.closing) return;
    const leave = this.forkLeave;
    if (method === "session/leaveCompleted" && leave && params.sessionId === leave.sessionId && params.commandId === leave.commandId) {
      leave.settle(params.outcome === "released");
      return;
    }
    // `usage/changed` carries no session id, so the check below would drop it.
    if (method === "usage/changed") {
      if (this.sessionId && (params.sessionId == null || params.sessionId === this.sessionId)) {
        void this.publishSubscriptionUsage(params);
      }
      return;
    }
    if (!this.sessionId) return;
    if (params.sessionId !== this.sessionId) {
      if (typeof params.sessionId === "string") this.childActivity?.accept(params.sessionId, method, params);
      return;
    }
    if (this.replayBuffer) { this.replayBuffer.push({ method, params }); return; }
    if (this.autoReview && ((method === "session/approvalModeChanged" && params.mode !== "onRequest")
      || (method === "session/permissionProfileChanged" && params.profileId !== AUTO_REVIEW_PROFILE))) {
      this.fail(new Error("Muse changed the approval posture of this Auto-review chat."));
      return;
    }
    if (method === "session/approvalModeChanged") {
      void this.publishMode(params.mode).then(() => this.assertSandbox(
        this.needsModeRepair(params.mode) ? "promptUnmatched" : params.mode,
      )).catch(error => this.fail(error));
      return;
    }
    if (this.pendingModeRepairs || this.needsModeRepair(this.approvalMode)) {
      void this.updates.then(() => this.notification(method, params)).catch(error => this.fail(error));
      return;
    }
    this.assertSandbox(this.approvalMode);
    if (method === "skill/changed" && this.capabilities().skills) void this.refreshSkills().catch(error => this.fail(error));
    if (method === "item/completed" && params.item?.kind === "compaction") {
      const item = params.item;
      if (item.trigger === "manual") this.pendingCompact?.resolve(item);
      if (item.trigger === "auto" && item.outcome === "compacted") {
        this.publish({ sessionUpdate: "session_info_update", _meta: { "muse/autoCompact": {
          id: item.itemId, before: item.tokensBefore, after: item.tokensAfter,
        } } });
      }
    }
    if (method === "turn/started" && typeof params.turnId === "string") {
      const pending = this.pending;
      if (pending && !pending.turnId) pending.started.add(params.turnId);
      else if (pending?.turnId === params.turnId) pending.queued = false;
      // Muse's own wake-up turn has a fresh turn ID and no submitting command.
      // A prompted turn can start before its admission response arrives.
      if (!pending && !this.pendingCompact && !this.followUpTurnId && typeof params.commandId !== "string") {
        this.followUpTurnId = params.turnId;
        this.publish({ sessionUpdate: "session_info_update", _meta: { "muse/followUp": {
          turnId: params.turnId, phase: "started",
        } } });
      }
    }
    this.projection.accept(method, params);
    this.approvals.accept(method, params);
    if (method === "turn/completed" && typeof params.turnId === "string") {
      this.approvals.forgetTurn(params.turnId);
      if (params.turnId === this.followUpTurnId) {
        this.followUpTurnId = undefined;
        this.publish({ sessionUpdate: "session_info_update", _meta: { "muse/followUp": {
          turnId: params.turnId, phase: "ended", terminal: params.terminal,
        } } });
      }
    }
    if (method === "userInput/requested" || method === "view/gap") {
      this.fail(new Error(`Muse ${method} is unsupported in this boundary slice`));
    }
    if (["turn/completed", "turn/unqueued"].includes(method) && this.pending && typeof params.turnId === "string") {
      const terminal = method === "turn/unqueued" ? { ...params, terminal: "cancelled" } : params;
      if (!this.pending.turnId) this.pending.early.set(params.turnId, terminal);
      else if (params.turnId === this.pending.turnId) {
        this.pending.finished = true;
        this.pending.resolve(terminal);
      }
    }
  }

  private fail(error: unknown): void {
    this.pending?.reject(error);
    this.pendingCompact?.reject(error);
    this.forkLeave?.settle(false);
    if (!this.closing) this.fatal(error);
  }

  close(): Promise<void> {
    return this.closing ??= Promise.resolve().then(async () => {
      this.pending?.reject(new Error("Muse adapter is closing"));
      this.pendingCompact?.reject(new Error("Muse adapter is closing"));
      this.forkLeave?.settle(false);
      this.approvals.clear();
      this.childActivity?.close();
      const handshake = this.handshake;
      if (!handshake) return;
      try { await handshake.close(); }
      finally {
        // The evidence is written only AFTER the SDK observes the child's close
        // — but the wait is bounded (above), so a wedged child costs a logged
        // timeout rather than a frozen quit. No exit observed is not evidence of
        // an unclean one, so it is recorded and not raised.
        const exit = await Promise.race([handshake.exited, childExitTimeout()]);
        this.log(`MUSE_CHILD_EXIT ${JSON.stringify(exit ?? { timedOutMs: CHILD_EXIT_BUDGET_MS })}`);
        if (exit && (exit.code !== 0 || exit.signal !== null)) throw new Error("Muse child did not exit cleanly");
      }
    });
  }
}
