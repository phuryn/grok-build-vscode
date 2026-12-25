import * as path from "node:path";
import * as fs from "node:fs";
import * as os from "node:os";
import { pathToFileURL } from "node:url";
import type { AcpBackend, BackendConfigState, BackendSpawnOptions } from "./acp-backend";
import { isDeepSeekCredentialError } from "./deepseek-auth";
import { deepseekRuntimePaths } from "./deepseek-managed-installer";
import { DEEPSEEK_GOAL_COMMANDS, discoverDeepSeekSkills, rewriteDeepSeekPrompt } from "./deepseek-commands";
import type { SlashCommand } from "./acp";
import { writeFileAtomic } from "./desktop/safe-secrets";
import { compactCeiling, type RunAutoCompact } from "./auto-compact";

const DEEPSEEK_CONTEXT_WINDOW = 1_048_576;
const DEEPSEEK_COMPACT_HEADROOM = 65_536;
const DEEPSEEK_DEFAULT_MAX_OUTPUT = 256_000;
export const DEEPSEEK_IMAGE_REFUSAL = "This DeepSeek model cannot read images. Choose a model that can, or remove the image to send this message.";

export type DeepSeekHarness = "default" | "minimal";
export const DEEPSEEK_COLD_REOPEN = "Conversation resumed. DeepSeek retains its context, but earlier messages are unavailable in this view.";
export const DEEPSEEK_FULL_ACCESS = "Minimal runs with full access to files and shell commands, without approval prompts.";
export function deepseekShellUnsandboxed(harness: DeepSeekHarness = "default", platform: NodeJS.Platform = process.platform): boolean {
  return harness === "default" && platform === "win32";
}

function config(options: any, id: string): any { return Array.isArray(options) ? options.find((v: any) => v.id === id) : undefined; }
function choices(option: any): any[] {
  return (option?.options ?? []).flatMap((v: any) => Array.isArray(v.options) ? v.options : [v]);
}
export function deepseekModelName(name: string, value?: string): string {
  if (!/^deepseek[-\s]/i.test(name)) return name;
  const pretty = name.replace(/^deepseek/i, "DeepSeek").replace(/-/g, " ")
    .replace(/\bv(?=\d)/gi, "V").replace(/\b(flash|pro)\b/gi, v => v[0].toUpperCase() + v.slice(1).toLowerCase());
  // No release tag: `deepseek-flash` is an alias DeepSeek moves between
  // releases (1017, then 1214 on 2026-12-14), so a tag copied from dsh's
  // 0.2.1-rc.5 badge plugin named the wrong model within two months.
  return pretty;
}
export function normalizeDeepSeekSession(response: any): any {
  const model = config(response?.configOptions, "model");
  const effort = config(response?.configOptions, "reasoning_effort");
  if (!model) return response;
  return { ...response, models: {
    currentModelId: model.currentValue,
    availableModels: choices(model).filter((v) => typeof v.value === "string" && v.value.length > 0).map((v) => ({
      modelId: v.value, name: deepseekModelName(v.name ?? v.value, v.value), description: v.description,
      _meta: { totalContextTokens: DEEPSEEK_CONTEXT_WINDOW, supportsReasoningEffort: !!effort, reasoningEffort: effort?.currentValue,
        reasoningEfforts: choices(effort).map((e) => ({ value: e.value })) },
    })),
  } };
}

/** The official ACP bridge owns the agent loop in both compositions. */
export class DeepSeekBackend implements AcpBackend<"deepseek"> {
  readonly provider = "deepseek" as const;
  readonly processName = "DeepSeek harness";
  readonly usesClientPlanGate = false;
  constructor(private readonly options: { storageRoot: string; harness?: DeepSeekHarness; assets?: string; nodePath?: string; platform?: NodeJS.Platform; helperMode?: "build" | "read" }) {}
  private agentsHome = path.join(os.homedir(), ".agents");
  private get dshHome() {
    const profile = this.options.helperMode ? `helpers-${this.options.helperMode}` : this.options.harness ?? "default";
    return path.join(this.options.storageRoot, "deepseek-home", profile);
  }
  private skills: SlashCommand[] = [];
  async availableCommands(cwd: string, log: (message: string) => void) {
    if (this.options.harness === "minimal") return [];
    try { this.skills = await discoverDeepSeekSkills(cwd, this.dshHome, this.agentsHome); }
    catch (error) { log(`[deepseek] Could not refresh skills; keeping the last catalog: ${(error as Error).message}`); }
    return [...DEEPSEEK_GOAL_COMMANDS, ...this.skills];
  }
  rewritePrompt = rewriteDeepSeekPrompt;
  spawn(options: BackendSpawnOptions) {
    const harness = this.options.helperMode ? "default" : this.options.harness ?? "default";
    const runtime = deepseekRuntimePaths(options.cliPath);
    const env: NodeJS.ProcessEnv = { ...options.env, DSH_HOME: this.dshHome };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.NODE_OPTIONS;
    // The managed profile must not inherit persona/permission/composition overrides.
    for (const key of Object.keys(env)) if (key.startsWith("DSH_") && key !== "DSH_HOME" && key !== "DSH_AGENTS_HOME") delete env[key];
    if (this.options.helperMode === "read") env.DSH_PERMISSION_MODE = "read-only";
    this.agentsHome = env.DSH_AGENTS_HOME ? path.resolve(options.cwd, env.DSH_AGENTS_HOME) : path.join(os.homedir(), ".agents");
    // Nor the editor's own plumbing: with VSCODE_IPC_HOOK inherited, dsh 0.2.1-rc.5
    // never answers initialize (measured: >90s, vs ~15s without it).
    for (const key of Object.keys(env)) if (key.startsWith("VSCODE_")) delete env[key];
    const assets = this.options.assets ?? path.join(__dirname, "../resources/deepseek");
    // The pinned bridge's initialize flag otherwise limits the whole process
    // to the default model's modality. Materialize the narrowly scoped loader
    // alongside the overlays.
    fs.mkdirSync(env.DSH_HOME!, { recursive: true });
    for (const asset of ["image-acp-register.mjs", "image-acp-loader.mjs"]) {
      const target = path.join(this.dshHome, asset);
      const content = fs.readFileSync(path.join(assets, asset), "utf8");
      if (!fs.existsSync(target) || fs.readFileSync(target, "utf8") !== content) writeFileAtomic(target, content);
    }
    const args = ["--import", pathToFileURL(path.join(this.dshHome, "image-acp-register.mjs")).href,
      runtime.cli, "--profile", harness === "minimal" ? "sdk-minimal" : "acp"];
    // An external Node cannot read Electron's app.asar. Materialize the shipped
    // overlay in our own home; the profile's user patches stay isolated there.
    // Default's model row sits apart from the Windows shell row: every
    // platform needs the newest default, only Windows needs the shell swap.
    const overlays = this.options.helperMode === "read" ? ["default-model.patch.yml", "helper-read.patch.yml"]
      : harness === "minimal" ? ["minimal-acp.patch.yml"]
      : ["default-model.patch.yml", ...deepseekShellUnsandboxed(harness, this.options.platform) ? ["windows-shell.patch.yml"] : []];
    for (const overlay of overlays) {
      const patch = path.join(env.DSH_HOME!, "afk-" + overlay);
      fs.mkdirSync(env.DSH_HOME!, { recursive: true });
      const content = fs.readFileSync(path.join(assets, overlay));
      // Another conversation can still be reading this path during startup.
      if (!fs.existsSync(patch) || !fs.readFileSync(patch).equals(content)) fs.writeFileSync(patch, content);
      args.push("--patch", patch);
    }
    const limit = options.compactAt;
    let autoCompact: RunAutoCompact | undefined;
    if (limit !== undefined) {
      const ratio = limit / DEEPSEEK_CONTEXT_WINDOW;
      const patch = path.join(this.dshHome, `afk-compact-${limit}.patch.yml`);
      const content = `- id: compaction-basic\n  config:\n    thresholdRatio: ${ratio}\n`;
      if (!fs.existsSync(patch) || fs.readFileSync(patch, "utf8") !== content) writeFileAtomic(patch, content);
      args.push("--patch", patch);
      autoCompact = window => window === DEEPSEEK_CONTEXT_WINDOW
        ? compactCeiling(limit, window - DEEPSEEK_COMPACT_HEADROOM - DEEPSEEK_DEFAULT_MAX_OUTPUT)
        : null;
    }
    return { command: this.options.nodePath ?? runtime.node, args, env, shell: false, autoCompact };
  }
  private models = new Set<string>();
  normalizeSessionResponse(response: any) {
    const normalized = normalizeDeepSeekSession(response);
    if (normalized?.models?.availableModels) this.models = new Set(normalized.models.availableModels.map((m: any) => m.modelId));
    return normalized;
  }
  normalizePromptResult(result: any) { return result; }
  normalizeUpdate(update: any, meta: any) {
    if (update?.sessionUpdate === "usage_update") return { update, meta, contextUsed: update.used, contextWindow: update.size };
    return { update, meta };
  }
  normalizePermissionParams(params: any) {
    return { ...params, options: (params?.options ?? []).filter((o: any) => o.kind === "allow_once" || o.kind === "reject_once") };
  }
  setModel(sessionId: string, modelId: string) {
    if (!this.models.has(modelId)) throw new Error("Select a model from the current DeepSeek catalog.");
    return { method: "session/set_config_option", params: { sessionId, configId: "model", value: modelId } };
  }
  setReasoningEffort(sessionId: string, _model: string | undefined, level: string) { return { method: "session/set_config_option", params: { sessionId, configId: "reasoning_effort", value: level } }; }
  setMode(_sessionId: string, _modeId: string): never { throw new Error("DeepSeek has no ACP modes."); }
  steeringCapabilities() { return { supported: false, acceptsContent: false }; }
  interject() { return null; }
  steerDelivered() { return false; }
  configState(response: any, fallback: BackendConfigState) {
    return { ...fallback, modelId: config(response?.configOptions, "model")?.currentValue ?? fallback.modelId,
      reasoningEffort: config(response?.configOptions, "reasoning_effort")?.currentValue ?? fallback.reasoningEffort };
  }
  modelSetSucceeded() { return true; }
  async listSessions(request: (method: string, params: any) => Promise<any>, cwd: string) {
    const sessions = [];
    let cursor: string | undefined;
    const seen = new Set<string>();
    do {
      const page = await request("session/list", { cwd, ...(cursor ? { cursor } : {}) });
      if (!Array.isArray(page.sessions)) throw new Error("DeepSeek returned no session catalog.");
      sessions.push(...page.sessions.map((entry: any) => ({ sessionId: entry.sessionId, cwd: entry.cwd, deepseekHarness: this.options.harness ?? "default" })));
      cursor = page.nextCursor || undefined;
      if (cursor && seen.has(cursor)) throw new Error("DeepSeek session cursor repeated.");
      if (cursor) seen.add(cursor);
    } while (cursor);
    return { sessions };
  }
  isCredentialError = isDeepSeekCredentialError;
}
