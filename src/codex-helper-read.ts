import { EventEmitter } from "node:events";
import * as fs from "node:fs/promises";
import { HELPER_DECLINE } from "./agent-helper-policy";
import { parseCompositeModelId, isCodexCredentialError } from "./codex-backend";
import { CodexHelperServer } from "./codex-helper-server";
import { resolveAcpTimeouts } from "./acp-timeout";
import { pathsEqual } from "./worktree";

type TurnResult = { status: string; error?: { message?: string } };
type ReadTurn = { id?: string; answer: string; finish: (turn: TurnResult) => void };
type CommandResult = { exitCode: number; stdout: string; stderr: string };
const readOnlyError = "Codex could not confirm a private read-only session with approvals off.";
const accessDenied = /permission ?denied|access (?:is )?denied|unauthorizedaccessexception|operation not permitted|read.only file system/i;
const disabledFeatures = ["hooks", "apps", "plugins", "shell_snapshot", "shell_tool", "unified_exec", "code_mode",
  "multi_agent", "multi_agent_v2", "request_permissions_tool"];
const platformShell = process.platform === "win32" ? "PowerShell" : "POSIX sh";
const commandTool = {
  type: "function", name: "run_command",
  description: `Run a ${platformShell} command in this project's Codex read-only sandbox. Returns output and exit status.`,
  inputSchema: { type: "object", properties: { script: { type: "string" } }, required: ["script"], additionalProperties: false },
};

/** Codex ACP's "read-only" picker still uses workspace-write. The app-server
 * lets this helper keep a native read-only thread across follow-ups. */
export class CodexReadHelper extends EventEmitter {
  sessionId?: string;
  currentModelId?: string;
  currentReasoningEffort?: string;
  lastPromptStopReason?: string;
  private server?: CodexHelperServer;
  private turn?: ReadTurn;
  private readonly lifetime = new AbortController();
  private readonly signal: AbortSignal;

  constructor(private readonly options: {
    cli: string; cwd: string; env: NodeJS.ProcessEnv; signal: AbortSignal; hideSession: (id: string) => void;
  }) {
    super();
    this.signal = AbortSignal.any([options.signal, this.lifetime.signal]);
    options.signal.addEventListener("abort", () => { void this.dispose(); }, { once: true, signal: this.lifetime.signal });
  }

  async start(model?: string, effort?: string): Promise<void> {
    const cwd = await fs.realpath(this.options.cwd);
    this.signal.throwIfAborted();
    const signal = AbortSignal.any([this.signal, AbortSignal.timeout(60_000)]);
    try {
      let { server, config } = await this.open(cwd, signal);
      if (process.platform === "win32" && !config.windows?.sandbox) {
        // Until a Windows sandbox is chosen, Codex runs "read-only" commands
        // with full access. This one needs no setup. It is set for this
        // process alone.
        await server.dispose(true);
        ({ server, config } = await this.open(cwd, signal, ["-c", 'windows.sandbox="unelevated"']));
      }
      const { requirements } = await server.request("configRequirements/read", {}, signal);
      if (requirements?.allowedSandboxModes?.includes("read-only") === false
        || requirements?.allowedApprovalPolicies?.includes("never") === false) {
        throw new Error("Codex managed policy does not allow the read-only sandbox with approvals off.");
      }
      const requiredFeature = disabledFeatures.find(feature => requirements?.featureRequirements?.[feature] === true);
      if (requiredFeature) throw new Error(`Codex managed policy requires ${requiredFeature}, which is disabled for read helpers.`);
      if (requirements?.hooks
        && Object.values(requirements.hooks).some(value => Array.isArray(value) ? value.length : !!value)) {
        throw new Error("Codex managed policy requires hooks. A read helper cannot run them.");
      }
      // An empty overlay merges into the configured server table. Disable the
      // named servers so their tools and local executables stay out of the helper.
      const mcpServers = Object.fromEntries(Object.keys(config.mcp_servers ?? {}).map(name => [name, { enabled: false }]));
      if (process.platform === "win32" && !["elevated", "unelevated", "mxc"].includes(config.windows?.sandbox)) {
        throw new Error("Codex has no Windows sandbox for this helper.");
      }
      const probe = await this.command(server, cwd, process.platform === "win32" ? "[Environment]::CurrentDirectory" : "pwd", signal);
      if (probe.exitCode !== 0) throw new Error("Codex could not start a command in the read-only sandbox.");
      const composite = parseCompositeModelId(model);
      const thread = await server.request("thread/start", {
        cwd, model: composite?.modelId ?? model, approvalPolicy: "never", approvalsReviewer: "user", sandbox: "read-only", ephemeral: true,
        // Use Codex's standalone sandbox for every command. A saved exec-policy
        // allow rule can take a normal Codex shell call outside its turn sandbox.
        environments: [{ environmentId: "local", cwd }], dynamicTools: [commandTool],
        config: {
          mcp_servers: mcpServers,
          model_reasoning_effort: effort ?? composite?.reasoningEffort,
        },
      }, signal);
      if (thread?.sandbox?.type !== "readOnly" || thread.sandbox.networkAccess === true || thread.approvalPolicy !== "never"
        || thread.thread?.ephemeral !== true || !thread.thread.id || !thread.cwd || !pathsEqual(thread.cwd, cwd)) {
        throw new Error("The new thread did not report the requested sandbox, approval policy, folder and history settings.");
      }
      this.sessionId = thread.thread.id;
      this.currentModelId = thread.model;
      this.currentReasoningEffort = thread.reasoningEffort ?? undefined;
      this.options.hideSession(thread.thread.id);
    } catch (error) {
      throw new Error(`${readOnlyError} ${(error as Error).message}`, { cause: error });
    }
  }

  private async open(cwd: string, signal: AbortSignal, args: string[] = []) {
    const server: CodexHelperServer = this.server = new CodexHelperServer({
      cli: this.options.cli, cwd, env: this.options.env, exitMessage: "Codex exited before returning the helper's report.",
      args: [...disabledFeatures.flatMap(feature => ["--disable", feature]),
        "-c", 'sandbox_mode="read-only"', "-c", 'approval_policy="never"', "-c", "notify=[]",
        "-c", 'web_search="disabled"', "-c", "memories.use_memories=false", "-c", "memories.generate_memories=false", ...args],
    }, message => this.receive(server, cwd, message));
    await server.request("initialize", { clientInfo: { name: "afkpilot", version: "1" }, capabilities: { experimentalApi: true } }, signal);
    server.send({ method: "initialized" });
    const { config } = await server.request("config/read", { cwd }, signal);
    if (!config || typeof config !== "object") throw new Error("Codex did not return its effective configuration.");
    return { server, config };
  }

  async prompt(text: string): Promise<void> {
    const { server, sessionId } = this;
    if (!server || !sessionId || this.turn) throw new Error("The Codex read helper is unavailable.");
    const signal = AbortSignal.any([this.signal, AbortSignal.timeout(resolveAcpTimeouts().promptAbsoluteTimeoutMs)]);
    this.lastPromptStopReason = undefined;
    let finish!: ReadTurn["finish"];
    const completion = new Promise<TurnResult>(resolve => { finish = resolve; });
    const turn: ReadTurn = this.turn = { answer: "", finish };
    try {
      const started = await server.request("turn/start", { threadId: sessionId,
        input: [{ type: "text", text, text_elements: [] }],
      }, AbortSignal.any([signal, AbortSignal.timeout(30_000)]));
      turn.id ??= started.turn.id;
      const result = await server.wait(completion, signal);
      this.emit("messageChunk", turn.answer);
      this.lastPromptStopReason = result.status === "completed" ? "end_turn" : result.status;
      if (result.error?.message) throw new Error(result.error.message);
    } catch (error) {
      await this.dispose();
      throw error;
    } finally { this.turn = undefined; }
  }

  isCredentialError(error: unknown): boolean { return isCodexCredentialError(error); }

  async dispose(): Promise<void> {
    if (this.sessionId && this.turn?.id) {
      this.server?.send({ id: "stop", method: "turn/interrupt", params: { threadId: this.sessionId, turnId: this.turn.id } });
    }
    this.sessionId = undefined;
    this.lifetime.abort();
    await this.server?.dispose(true);
  }

  private async command(server: CodexHelperServer, cwd: string, script: string, signal = this.signal): Promise<CommandResult> {
    const command = process.platform === "win32"
      ? ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script] : ["/bin/sh", "-c", script];
    const result = await server.request("command/exec", { command, cwd, sandboxPolicy: { type: "readOnly", networkAccess: false },
      timeoutMs: 120_000 }, signal);
    if (!Number.isInteger(result?.exitCode) || typeof result.stdout !== "string" || typeof result.stderr !== "string") {
      throw new Error("Codex did not return a command result.");
    }
    return result;
  }

  private async runCommandTool(server: CodexHelperServer, cwd: string, id: number | string, params: any): Promise<void> {
    const reply = (success: boolean, text: string) => server.send({ id, result: { success, contentItems: [{ type: "inputText", text }] } });
    const script = params?.arguments?.script;
    if (!this.turn?.id || params?.turnId !== this.turn.id || !this.sessionId || params.threadId !== this.sessionId
      || params.namespace != null || params.tool !== commandTool.name || typeof script !== "string" || !script.trim()) {
      this.emit("helperRefused", `${params?.tool ?? "Tool"}: ${HELPER_DECLINE}`);
      reply(false, "Supply one shell command for this read helper's current turn.");
      return;
    }
    try {
      const { exitCode, stdout, stderr } = await this.command(server, cwd, script);
      if (exitCode !== 0 && accessDenied.test(stdout + "\n" + stderr)) {
        this.emit("helperRefused", `Run ${script.slice(0, 2_000)}: Codex's read-only sandbox denied access.`);
      }
      reply(exitCode === 0, `Exit code ${exitCode}\n${stdout.slice(0, 64_000)}\n${stderr.slice(0, 16_000)}`);
    } catch (error) {
      const reason = (error as Error).message;
      this.emit("helperRefused", `Run ${script.slice(0, 2_000)}: ${reason}`);
      reply(false, reason);
    }
  }

  private receive(server: CodexHelperServer, cwd: string, { id, method, params }: any): void {
    const turn = this.turn;
    if (id !== undefined) {
      if (method === "item/tool/call") { void this.runCommandTool(server, cwd, id, params); return; }
      this.emit("helperRefused", `${params?.reason ?? method}: ${HELPER_DECLINE}`);
      switch (method) {
        case "item/commandExecution/requestApproval":
        case "item/fileChange/requestApproval": server.send({ id, result: { decision: "decline" } }); return;
        case "item/permissions/requestApproval": server.send({ id, result: { permissions: {}, scope: "turn" } }); return;
        case "mcpServer/elicitation/request": server.send({ id, result: { action: "decline", content: null, _meta: null } }); return;
        case "item/tool/requestUserInput": server.send({ id, result: { answers: {} } }); return;
        default: server.send({ id, error: { code: -32601, message: HELPER_DECLINE } }); return;
      }
    }
    if (!turn || !this.sessionId || params?.threadId !== this.sessionId) return;
    if (method === "turn/started") turn.id ??= params.turn?.id;
    if (!turn.id || (params.turnId ?? params.turn?.id) !== turn.id) return;
    if (method === "model/rerouted" && typeof params.toModel === "string") this.currentModelId = params.toModel;
    if (method === "item/completed") {
      const item = params.item;
      if (item?.type === "agentMessage" && item.phase !== "commentary" && typeof item.text === "string") turn.answer = item.text;
      if (item?.type === "fileChange" && item.status !== "completed") {
        this.emit("helperRefused", "File change: Codex's read-only sandbox did not allow the edit.");
      }
    }
    if (method === "turn/completed") turn.finish(params.turn);
  }
}
