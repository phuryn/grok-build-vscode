import { homedir } from "node:os";
import * as path from "node:path";
import { findCliOnPath, isCliFile } from "./cli-path";
import { acpForkRequest, normalizeSessionInfoUpdate, type AcpBackend, type BackendConfigState, type BackendSpawnOptions, type BackendUpdate, type BackendSessionListEntry } from "./acp-backend";
import { normalizeWorkspaceFsPath } from "./host";
import { normalizeAdapterPromptResult } from "./acp-dispatch";
import type { ModeId } from "./mode-prefs";
import { isCloudEnvironment } from "./remote-frames";

export const VIBE_DEFAULT_MODEL = "mistral-5-0-flash";

export function vibeEnvironment(env: NodeJS.ProcessEnv, flow?: "device"): NodeJS.ProcessEnv {
  return { ...env, ...(isCloudEnvironment(env) ? { VIBE_TOKEN_STORE: "file" } : {}),
    ...(flow ? { VIBE_CLI_OIDC_FLOW: flow } : {}) };
}

/** A standalone release runs in place beside its _internal directory. uv installs a launcher. */
export function locateVibeCli(configuredPath = "", env = process.env, platform = process.platform,
  home = homedir(), check = isCliFile): string | undefined {
  const paths = platform === "win32" ? path.win32 : path.posix;
  const executable = platform === "win32" ? "vibe-acp.exe" : "vibe-acp";
  if (configuredPath.trim()) return check(configuredPath.trim(), platform) ? configuredPath.trim() : undefined;
  const onPath = findCliOnPath(executable, env, platform, candidate => check(candidate, platform));
  if (onPath) return onPath;
  return [env.UV_TOOL_BIN_DIR, env.XDG_BIN_HOME, env.XDG_DATA_HOME && paths.join(env.XDG_DATA_HOME, "..", "bin"),
    paths.join(env.USERPROFILE || env.HOME || home, ".local", "bin")]
    .filter((dir): dir is string => !!dir).map(dir => paths.join(dir, executable))
    .find(candidate => check(candidate, platform));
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
  readonly wholeSessionForkOnly = true;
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
    const availableModels = options(model).filter(entry => typeof entry.value === "string").map(entry => {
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
      case "session_info_update": return normalizeSessionInfoUpdate(update);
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
        const merged = { ...this.tools.get(id), ...shaped };
        if (["completed", "failed", "cancelled"].includes(merged.status)) this.tools.delete(id);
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
    return { ...params, toolCall: { ...tool, ...call } };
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
  fork(sessionId: string, cwd: string) { return acpForkRequest(sessionId, cwd); }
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
