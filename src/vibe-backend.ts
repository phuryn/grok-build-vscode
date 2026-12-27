import { homedir } from "node:os";
import * as path from "node:path";
import { findCliOnPath, isCliFile } from "./cli-path";
import { normalizeSessionInfoUpdate, type AcpBackend, type BackendConfigState, type BackendSpawnOptions, type BackendUpdate, type BackendSessionListEntry } from "./acp-backend";
import { normalizeWorkspaceFsPath } from "./host";
import { normalizeAdapterPromptResult } from "./acp-dispatch";
import type { ModeId } from "./mode-prefs";
import { isCloudEnvironment } from "./remote-frames";
import type { QuestionItem } from "./acp";
import type { HostMsg } from "./protocol";
import { stripPromptHandoff } from "./agy-handoff";

export const VIBE_DEFAULT_MODEL = "mistral-5-0-flash";

export type VibeTrustDecision = "trust_cwd" | "trust_repo" | "decline";
export interface VibeTrustOffer {
  files: string[];
  trust: Exclude<VibeTrustDecision, "decline">;
}

export function vibeWorkspaceTrustOffer(response: any): VibeTrustOffer | undefined {
  const trust = response?._meta?.workspace_trust;
  const details = trust?.details;
  if (trust?.status !== "untrusted" || !Array.isArray(details?.availableDecisions) ||
      !details.availableDecisions.includes("decline")) return undefined;
  const local = Array.isArray(details.detectedFiles) ? details.detectedFiles : [];
  const repo = Array.isArray(details.repoDetectedFiles) ? details.repoDetectedFiles : [];
  const files = [...new Set<string>([...local, ...repo].filter(file => typeof file === "string" && file.length))];
  const decision = repo.length && details.availableDecisions.includes("trust_repo") ? "trust_repo" : "trust_cwd";
  return files.length && details.availableDecisions.includes(decision) ? { files, trust: decision } : undefined;
}

/** Convert the ACP replay to the same transcript frames used by other handoffs. */
export function vibeContinuationTranscript(updates: readonly any[]): HostMsg[] {
  const transcript: HostMsg[] = [];
  let previousUserId: string | undefined;
  for (const update of updates) {
    const text = update.content?.text;
    if (update.sessionUpdate === "user_message_chunk" && typeof text === "string") {
      const startsMessage = update.messageId !== previousUserId;
      previousUserId = update.messageId;
      const visibleText = stripPromptHandoff(text);
      if (visibleText) transcript.push({ type: "userMessageChunk", text: visibleText, ...(startsMessage ? { startsMessage: true } : {}) });
    } else if (update.sessionUpdate === "agent_message_chunk" && typeof text === "string") {
      transcript.push({ type: "messageChunk", text });
    } else if (update.sessionUpdate === "tool_call" || update.sessionUpdate === "tool_call_update") {
      transcript.push({ type: update.sessionUpdate === "tool_call" ? "toolCall" : "toolCallUpdate", call: update });
    }
  }
  return transcript;
}

export function vibeEnvironment(env: NodeJS.ProcessEnv, flow?: "device"): NodeJS.ProcessEnv {
  return { ...env, ...(isCloudEnvironment(env) ? { VIBE_TOKEN_STORE: "file" } : {}),
    ...(flow ? { VIBE_CLI_OIDC_FLOW: flow } : {}) };
}

/** A standalone release runs in place beside its _internal directory. uv installs a launcher. */
export function locateVibeCli(configuredPath = "", env = process.env, platform = process.platform,
  home = homedir(), check = isCliFile): string | undefined {
  const paths = platform === "win32" ? path.win32 : path.posix;
  const executable = platform === "win32" ? "vibe-acp.exe" : "vibe-acp";
  // Absolute, because a chat starts the program from its own project folder.
  const absolute = (found: string | undefined) => found && !paths.isAbsolute(found) ? paths.resolve(found) : found;
  if (configuredPath.trim()) return check(configuredPath.trim(), platform) ? absolute(configuredPath.trim()) : undefined;
  const onPath = findCliOnPath(executable, env, platform, candidate => check(candidate, platform));
  if (onPath) return absolute(onPath);
  return absolute([env.UV_TOOL_BIN_DIR, env.XDG_BIN_HOME, env.XDG_DATA_HOME && paths.join(env.XDG_DATA_HOME, "..", "bin"),
    paths.join(env.USERPROFILE || env.HOME || home, ".local", "bin")]
    .filter((dir): dir is string => !!dir).map(dir => paths.join(dir, executable))
    .find(candidate => check(candidate, platform)));
}

const NATIVE_MODES = { agent: "ask", acceptEdits: "accept-edits", yolo: "auto-approve" } as const;
function pickerMode(value: unknown): ModeId | undefined {
  return (Object.keys(NATIVE_MODES) as (keyof typeof NATIVE_MODES)[]).find(id => NATIVE_MODES[id] === value);
}
function configOption(response: any, id: string): any {
  return Array.isArray(response?.configOptions) ? response.configOptions.find((option: any) => option?.id === id) : undefined;
}
function options(option: any): any[] {
  return Array.isArray(option?.options) ? option.options : [];
}

export class VibeBackend implements AcpBackend<"vibe"> {
  readonly provider = "vibe" as const;
  readonly processName = "Mistral Vibe";
  readonly usesClientPlanGate = false;
  readonly nativeApprovalModes = true;
  readonly nativeCompactCommand = true;
  readonly sessionOwnedConfig = true;
  pickerModes: ModeId[] = [];
  private tools = new Map<string, any>();
  private canList = false;

  spawn({ cliPath, env }: BackendSpawnOptions) { return { command: cliPath, args: [], env: vibeEnvironment(env), shell: false }; }

  normalizeSessionResponse(response: any): any {
    const model = configOption(response, "model");
    const thinking = configOption(response, "thinking");
    const mode = configOption(response, "mode");
    if (mode) this.pickerModes = options(mode).flatMap(entry => {
      const id = pickerMode(entry.value);
      return id ? [id] : [];
    });
    if (!model) return response;
    // The picker takes an agent's first model as its default. Vibe lists its own first.
    const rank = (entry: any) => entry.value === VIBE_DEFAULT_MODEL ? 0 : 1;
    const availableModels = options(model).filter(entry => typeof entry.value === "string").sort((a, b) => rank(a) - rank(b)).map(entry => {
      const current = entry.value === model.currentValue;
      const levels: unknown[] = current && thinking ? options(thinking).map(level => level.value)
        : Array.isArray(entry._meta?.thinking_levels) ? entry._meta.thinking_levels : [];
      return { modelId: entry.value, name: entry.name ?? entry.value, _meta: {
        supportsReasoningEffort: levels.length > 0,
        ...(entry.value === VIBE_DEFAULT_MODEL ? { totalContextTokens: 400_000 } : {}),
        reasoningEfforts: levels.filter(level => typeof level === "string").map(value => ({ value })),
        ...(current && thinking ? { reasoningEffort: thinking.currentValue } : {}),
      } };
    });
    return { ...response, models: { currentModelId: model.currentValue, availableModels } };
  }

  normalizePromptResult(result: any): any {
    const normalized = normalizeAdapterPromptResult(result);
    // Prompt usage sums billed calls. usage_update supplies context occupancy.
    if (!normalized?._meta) return normalized;
    const { totalTokens: _total, ...meta } = normalized._meta;
    return { ...normalized, _meta: meta };
  }

  normalizeUpdate(update: any, meta: any): BackendUpdate {
    switch (update?.sessionUpdate) {
      // Until Vibe writes a title it uses the first message, cut short, with any envelope we added.
      case "session_info_update": return normalizeSessionInfoUpdate(typeof update.title === "string"
        ? { ...update, title: update.title.replace(/(\S)\s*<vscode-context[\s\S]*$/, "$1") } : update);
      case "usage_update": return {
        contextUsed: Number.isFinite(update.used) && update.used >= 0 ? update.used : undefined,
        contextWindow: Number.isFinite(update.size) && update.size > 0 ? update.size : undefined,
      };
      case "current_mode_update": {
        const currentModeId = pickerMode(update.currentModeId);
        return currentModeId ? { update: { ...update, currentModeId }, meta } : {};
      }
      case "tool_call":
      case "tool_call_update": {
        const id = update.toolCallId;
        if (typeof id !== "string") break;
        const rawInput = update.rawInput;
        // The shared renderer uses file_path for file tools.
        const shaped = typeof rawInput?.filePath === "string" ? { ...update, rawInput: { ...rawInput, file_path: rawInput.filePath } } : update;
        if (shaped._meta?.effect_kind === "subagent") {
          shaped.rawInput = { ...shaped.rawInput, agent: shaped._meta.agent, task: shaped._meta.task };
          shaped.child_session_id = shaped._meta.child_session_id;
          if (typeof shaped.title === "string") shaped.title = shaped.title.replace(/^Starting\s+/i, "");
        }
        const merged = { ...this.tools.get(id), ...shaped };
        // The helper's completed tool is its launch receipt. Retain the launch
        // through the parent turn so a later permission can name the helper.
        const launch = merged._meta?.effect_kind === "subagent" && merged.status === "completed";
        if (!launch && ["completed", "failed", "cancelled"].includes(merged.status)) this.tools.delete(id);
        else this.tools.set(id, merged);
        return { update: shaped, meta };
      }
    }
    return { update, meta };
  }

  turnEnded(): any[] { this.tools.clear(); return []; }

  normalizePermissionParams(params: any): any {
    const call = params.toolCall;
    const tool = this.tools.get(call?.toolCallId);
    if (!tool && !call?.title) return { ...params, toolCall: { ...call, title: "Tool details unavailable", kind: "other" },
      options: (params.options ?? []).filter((option: any) => option.kind === "reject_once") };
    if (tool) return { ...params, toolCall: { ...tool, ...call } };
    // Parent requests are references; child requests carry the full call.
    // 3.2.9 can omit the child identity when it uses the effect's summary.
    const helpers = [...this.tools.values()].filter(entry => entry._meta?.effect_kind === "subagent");
    const childId = call?._meta?.child_session_id;
    const helper = childId ? helpers.find(entry => entry._meta.child_session_id === childId)
      : helpers.length === 1 ? helpers[0] : undefined;
    const name = helper?.title?.trim() || helper?._meta.agent;
    return { ...params, toolCall: { ...call, _meta: { ...call._meta, vibeHelperApproval: name || true } } };
  }

  elicitationQuestions(params: any): QuestionItem[] {
    const properties = params?.requestedSchema?.properties;
    if (params?.mode !== "form" || !properties || typeof properties !== "object") return [];
    const rawQuestions = this.tools.get(params.toolCallId)?.rawInput?.questions;
    const questions = Object.entries(properties).flatMap(([key, schema]: [string, any], index) => {
      const multiSelect = schema?.type === "array";
      const choices = multiSelect ? schema.items?.anyOf : schema?.oneOf;
      if (!/^q\d+$/.test(key) || !Array.isArray(choices) || typeof schema.description !== "string") return [];
      const descriptions = rawQuestions?.[index]?.options;
      return [{
        key, question: schema.description, header: typeof schema.title === "string" ? schema.title : undefined, multiSelect,
        options: choices.filter(choice => typeof choice?.const === "string").map(choice => ({
          label: choice.const,
          description: Array.isArray(descriptions)
            ? descriptions.find(option => option?.label === choice.const)?.description : undefined,
        })),
      }];
    });
    return questions.length === Object.keys(properties).length ? questions : [];
  }

  private config(sessionId: string, configId: string, value: string) {
    return { method: "session/set_config_option", params: { sessionId, configId, value } };
  }
  setModel(sessionId: string, modelId: string) { return this.config(sessionId, "model", modelId); }
  setReasoningEffort(sessionId: string, _modelId: string | undefined, level: string) { return this.config(sessionId, "thinking", level); }
  setMode(sessionId: string, modeId: string) {
    if (!this.pickerModes.includes(modeId as ModeId)) throw new Error("This session does not offer that mode.");
    return this.config(sessionId, "mode", NATIVE_MODES[modeId as keyof typeof NATIVE_MODES]);
  }
  configState(response: any, fallback: BackendConfigState): BackendConfigState {
    this.normalizeSessionResponse(response);
    return {
      modelId: configOption(response, "model")?.currentValue ?? fallback.modelId,
      reasoningEffort: configOption(response, "thinking")?.currentValue ?? fallback.reasoningEffort,
      modeId: pickerMode(configOption(response, "mode")?.currentValue) ?? fallback.modeId,
    };
  }
  modelSetSucceeded(response: any): boolean { return Array.isArray(response?.configOptions); }
  steeringCapabilities(init: any) {
    this.canList = !!init?.agentCapabilities?.sessionCapabilities?.list;
    return { supported: false, acceptsContent: false };
  }
  interject() { return null; }
  steerDelivered() { return false; }
  fork(sessionId: string, cwd: string, messageId?: string) {
    return { method: "session/fork", params: { sessionId, cwd, mcpServers: [], ...(messageId ? { _meta: { messageId } } : {}) } };
  }
  async listSessions(request: (method: string, params: any) => Promise<any>, cwd: string, platform: NodeJS.Platform) {
    const sessions: BackendSessionListEntry[] = [];
    if (!this.canList) return { sessions };
    const paths = platform === "win32" ? path.win32 : path.posix;
    const seen = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await request("session/list", { cwd, ...(cursor ? { cursor } : {}) });
      for (const row of Array.isArray(page?.sessions) ? page.sessions : []) {
        if (typeof row?.sessionId === "string" && typeof row.cwd === "string" && paths.isAbsolute(row.cwd)
            && normalizeWorkspaceFsPath(row.cwd, platform) === normalizeWorkspaceFsPath(cwd, platform)) {
          sessions.push({ sessionId: row.sessionId, cwd: row.cwd, title: row.title, updatedAt: row.updatedAt });
        }
      }
      cursor = typeof page?.nextCursor === "string" && !seen.has(page.nextCursor) ? page.nextCursor : undefined;
      if (cursor) seen.add(cursor);
    } while (cursor);
    return { sessions };
  }
  isCredentialError(error: unknown): boolean {
    return /Sign in to Mistral to continue\./i.test(String((error as any)?.message ?? error));
  }
}
