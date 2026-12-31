import { isModeId, isMuseDefaultMode } from "../mode-prefs";
import { isChatSetupAnswer } from "../chat-setup";
import { isAgentMessageId } from "../agent-tools";
import { parseSkillPackSelection } from "../skill-pack-wire";
import { isAutoCompactPreset } from "../auto-compact";
import { isPastedText, isPasteTextId } from "../chips";

/**
 * Runtime schema validation for renderer → host messages.
 *
 * The Electron renderer is untrusted (preload bridge with ambient authority).
 * A TypeScript cast of arbitrary IPC data to {@link WebviewMsg} is not a
 * security boundary — unknown / malformed messages must be dropped before
 * {@link GrokSidebar} acts on them (openFile, dropFile, logout, prompts, …).
 *
 * Pure module: no Electron, no vscode. VS Code keeps its cast path (sandboxed
 * webview); ElectronWebview.dispatchMessage runs this gate first.
 *
 * THIS SWITCH IS A REGISTRATION SITE, and the least visible one. `TYPE_SET`
 * lets a known type in, but a type with no `case` label then falls to
 * `default: return null` and is dropped — silently, on the desktop app only,
 * while VS Code (which never loads this file) works. Seven types had been
 * missed that way by 2026-09-14: the git panel, Update Codex / Update Claude,
 * and both popover refreshes were dead on desktop and nobody had noticed,
 * because there is nothing to notice. `desktop-host-pure.test.ts` now asserts
 * every `WebviewMsg["type"]` has a label here, so the next omission fails a
 * test instead of one surface.
 */
import {
  WEBVIEW_MESSAGE_TYPES,
  isWorktreeWhere,
  parseChatSetupActivity,
  parseAlertAction,
  parseProjectImportAction,
  parseRailInteraction,
  parseRecentSessionSearch,
  type WebviewMsg,
} from "../protocol";
import { MAX_CONNECTOR_KEY_CHARS } from "../mcp-connectors";
import { MAX_GITHUB_TOKEN_CHARS } from "../github-auth";
import { MAX_AGY_API_KEY_CHARS } from "../agy-auth";
import { ROUTINE_PROMPT_MAX } from "../routines";
import { isInternalProvider } from "../acp-backend";
import { isModelPinId } from "../model-pins";
import { isManagedWorktreeId } from "../managed-worktrees";
import { parseRemoteWebviewMsg } from "../remote-frames";
import { parseEnvEntryRequest } from "../env-file-request";
import { parseChatSecretAction } from "../chat-secret-request";

/** Generous next to {@link ROUTINE_PROMPT_MAX}: this gate rejects the absurd,
 *  and validateRoutine does the real trimming once past the boundary. */
const MAX_ROUTINE_PROMPT_CHARS = ROUTINE_PROMPT_MAX * 4;

const TYPE_SET = new Set<string>(WEBVIEW_MESSAGE_TYPES);

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isString(v: unknown): v is string {
  return typeof v === "string";
}

function isBoolean(v: unknown): v is boolean {
  return typeof v === "boolean";
}

function isNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function isStringOrNumber(v: unknown): v is string | number {
  return isString(v) || isNumber(v);
}

/** Optional field: absent, or matching the predicate. */
function opt<T>(v: unknown, pred: (x: unknown) => x is T): boolean {
  return v === undefined || pred(v);
}

/**
 * Validate a raw renderer message. Returns the same object typed as
 * WebviewMsg when shape-ok, or null when it must be dropped.
 *
 * Validation is structural (discriminant + required field types), not a full
 * deep sanitizer of every nested payload — host handlers still apply their
 * own path/auth checks. The point of this gate is to refuse unknown types and
 * messages that lack the fields handlers assume exist.
 */
export function parseWebviewMsg(raw: unknown): WebviewMsg | null {
  if (!isObject(raw)) return null;
  if (!isString(raw.type) || !TYPE_SET.has(raw.type)) return null;
  const type = raw.type as WebviewMsg["type"];

  switch (type) {
    case "alertView":
    case "resolveAlert":
      return parseAlertAction(raw);
    case "secretViewReady":
    case "chatSecretAction":
      return parseChatSecretAction(raw);
    case "railInteraction":
      return parseRailInteraction(raw);
    case "chatSetupActivity":
      return parseChatSetupActivity(raw);
    case "setVoiceBackend":
      if (raw.value !== "auto" && raw.value !== "xai" && raw.value !== "openai" && raw.value !== "google" && raw.value !== "muse") return null;
      break;
    case "configureOpenAiVoice":
    case "configureGoogleVoice":
      break;
    case "cloudHostUpdate":
      return Object.keys(raw).length === 1 ? { type: "cloudHostUpdate" } : null;
    case "ready":
      if (!opt(raw.tabToken, isString)) return null;
      if (raw.projectImport !== undefined && raw.projectImport !== true) return null;
      break;
    case "remotePreferences":
      if (!isNumber(raw.fontScale) || !isBoolean(raw.readRepliesAloud) || !isBoolean(raw.usesTouch)) {
        return null;
      }
      if (!opt(raw.summarizeRepliesAloud, isBoolean)) return null;
      break;
    case "send":
      if (!isString(raw.text)) return null;
      if (!opt(raw.sessionId, isString)) return null;
      if (!opt(raw.firstPrompt, isBoolean)) return null;
      if (!opt(raw.launchSelection, isString)) return null;
      if (!opt(raw.bare, isBoolean)) return null;
      if (!opt(raw.queuedSendId, isString)) return null;
      if (!opt(raw.submissionId, isString)) return null;
      // chips: host re-validates; only require array-or-absent
      if (raw.chips !== undefined && !Array.isArray(raw.chips)) return null;
      break;
    case "addProjectFolder":
      if (!opt(raw.openSession, isBoolean)) return null;
      break;
    case "openProjectImport":
    case "dismissProjectImport":
    case "cancelProjectImport":
    case "addImportedProjects":
      return parseProjectImportAction(raw, true);
    case "newSession":
    case "cancel":
    case "pickModel":
    case "removeProjectFolder":
    case "openGlobalConfig":
    case "openProjectConfig":
    case "listMcpServers":
    case "connectMcpConnector":
    case "disconnectMcpConnector":
      if ((type === "connectMcpConnector" || type === "disconnectMcpConnector") && !isString(raw.id)) {
        return null;
      }
      if (type === "connectMcpConnector") {
        if (!opt(raw.key, isString)) return null;
        if (typeof raw.key === "string" && raw.key.length > MAX_CONNECTOR_KEY_CHARS) return null;
        if (!opt(raw.readOnly, isBoolean)) return null;
      }
      break;
    // Routines. `listRoutines` carries nothing; the writers carry an id, and
    // `saveRoutine` a draft object whose FIELDS are re-validated host-side by
    // validateRoutine — this gate only has to establish the shape.
    case "listRoutines":
      break;
    case "deleteRoutine":
    case "runRoutineNow":
      if (!isString(raw.id)) return null;
      break;
    case "setRoutinePaused":
      if (!isString(raw.id) || !isBoolean(raw.paused)) return null;
      break;
    case "saveRoutine": {
      if (!opt(raw.id, isString)) return null;
      if (!isObject(raw.draft)) return null;
      const draft = raw.draft;
      if (!opt(draft.title, isString) || !opt(draft.prompt, isString)) return null;
      if (!opt(draft.cwd, isString) || !opt(draft.provider, isString)) return null;
      if (!opt(draft.model, isString)) return null;
      // A prompt is the one unbounded field here, and it crosses an untrusted
      // bridge before anything caps it. validateRoutine slices to
      // ROUTINE_PROMPT_MAX, but that runs after this gate has already accepted
      // whatever arrived, so bound it here too rather than trusting the cap
      // downstream of the boundary.
      if (isString(draft.prompt) && draft.prompt.length > MAX_ROUTINE_PROMPT_CHARS) return null;
      if (isString(draft.title) && draft.title.length > MAX_ROUTINE_PROMPT_CHARS) return null;
      if (draft.cadence !== undefined) {
        if (!isObject(draft.cadence)) return null;
        const cadence = draft.cadence;
        if (!opt(cadence.every, isNumber) || !opt(cadence.unit, isString)) return null;
        if (!opt(cadence.at, isString)) return null;
      }
      break;
    }
    case "showLogs":
    case "toggleDevTools":
    case "restartToUpdate":
    case "openSettings":
      if (type === "openSettings" && raw.section !== undefined && !isString(raw.section)) return null;
      break;
    case "openSettingsSurface":
      if (raw.category !== undefined && !isString(raw.category)) return null;
      break;
    case "closeSettingsSurface":
      break;
    case "runInstallCmd":
    case "runMuseInstallCmd":
    case "installCodex":
    case "cancelCodexInstall":
    case "installDeepSeek":
    case "cancelDeepSeekInstall":
    case "installVibe":
    case "cancelVibeInstall":
    case "installAgy":
    case "cancelAgyInstall":
    case "checkGrokUpdate":
    case "updateGrok":
    case "updateCodex":
    case "updateClaude":
    case "refreshContextDetails":
    case "refreshSubscriptionUsage":
    case "pickFile":
    case "voiceStart":
    case "remoteVoiceStart":
    case "forkSession":
    case "newWorktreeSession":
    case "applyWorktree":
    case "removeWorktree":
    case "remoteSignOut":
    case "unlinkRemoteDevice":
      break;
    case "forkAtReply":
      if (!isString(raw.sessionId) || !raw.sessionId.trim()
        || !isString(raw.messageId) || !raw.messageId.trim()
        || !opt(raw.draft, isString)) return null;
      break;
    case "runGrokLogin":
    case "logout":
    case "recheckConnection":
    case "retryProviderSession":
      if (!opt(raw.provider, isInternalProvider)) return null;
      break;
    case "cancelDeviceLogin":
      if (raw.provider !== undefined
        && !isInternalProvider(raw.provider) && raw.provider !== "github") return null;
      break;
    case "submitDeviceLoginCode":
      if (!isString(raw.code)) return null;
      if (!opt(raw.provider, isInternalProvider)) return null;
      break;
    case "setMode":
      if (!isModeId(raw.modeId)) {
        return null;
      }
      if (!opt(raw.sessionId, isString)) return null;
      if (raw.modeId === "autoReview" && (!isString(raw.sessionId) || !raw.sessionId || !opt(raw.draftId, isString))) return null;
      break;
    case "setDefaultMuseMode":
      if (!isMuseDefaultMode(raw.modeId)) return null;
      break;
    case "removeChip":
      if (!isString(raw.id) || (raw.restoredOnly !== undefined && raw.restoredOnly !== true)) return null;
      break;
    case "toggleChip":
      if (!isString(raw.id)) return null;
      break;
    case "openFile":
    case "showInFolder":
      if (!isString(raw.path)) return null;
      break;
    case "dropFile":
      // VS Code: path (file URI / abs). Desktop: host-minted handle only.
      // Schema allows either; authorization decides which is accepted.
      if (!isBoolean(raw.shift)) return null;
      if (!isString(raw.path) && !isString(raw.handle)) return null;
      if (raw.path !== undefined && !isString(raw.path)) return null;
      if (raw.handle !== undefined && !isString(raw.handle)) return null;
      break;
    case "openUrl":
    case "openUpdateRelease":
      if (!isString(raw.url)) return null;
      break;
    case "openText":
      if (!isString(raw.content)) return null;
      if (!opt(raw.language, isString)) return null;
      if (!opt(raw.filename, isString)) return null;
      break;
    case "openDiff":
      if (!isString(raw.path) || !isString(raw.oldText) || !isString(raw.newText)) return null;
      if (!opt(raw.requestId, isStringOrNumber)) return null;
      if (!opt(raw.replaceAll, isBoolean)) return null;
      if (raw.sites !== undefined && !Array.isArray(raw.sites)) return null;
      break;
    case "exportExpr":
      if (!isString(raw.action) || !isString(raw.kind)) return null;
      break;
    case "setEffort":
      if (!isString(raw.level)) return null;
      if (!opt(raw.sessionId, isString)) return null;
      if (raw.nextTurn !== undefined) {
        const target = raw.nextTurn as Record<string, unknown>;
        if (!target || !isString(target.sessionId) || !isString(target.provider) || !isString(target.modelId)) return null;
      }
      break;
    case "moveView":
      if (raw.location !== "panel" && raw.location !== "sidebar" && raw.location !== "auxiliarybar") {
        return null;
      }
      break;
    case "setMuseSetting":
      if (raw.key === "museSandboxNetwork") {
        if (!["proxy-only", "restricted", "enabled"].includes(raw.value as string)) return null;
      } else if (raw.key === "museShellSandbox" || raw.key === "museTrustWorkspaces") {
        if (!isBoolean(raw.value)) return null;
      } else return null;
      return { type, key: raw.key, value: raw.value } as WebviewMsg;
    case "setAutoCompact":
      if (raw.key === "enabled" ? !isBoolean(raw.value) : raw.key !== "tokens" || !isAutoCompactPreset(raw.value)) return null;
      break;
    case "setShowThinking":
    case "setExperimentalDeepSeek":
    case "setExperimentalAntigravity":
    case "setSoundNotifications":
    case "setProcessingSound":
    case "setInputNeededSound":
    case "setDeskAlerts":
    case "setReadRepliesAloud":
    case "setSummarizeRepliesAloud":
    case "setExpandCommandOutputs":
    case "setSteerByDefault":
    case "setPromptNav":
    case "setShowTurnDiffSummary":
    case "setExpandDiffCard":
    case "setShowTurnDuration":
    case "setTelemetryEnabled":
    case "setDesktopTray":
    case "setThumbsFeedback":
    case "composerFocus":
      if (type === "composerFocus") {
        if (!isBoolean(raw.focused)) return null;
      } else if (!isBoolean(raw.value)) {
        return null;
      }
      break;
    case "setVoiceSendPhrase":
      if (!isString(raw.value)) return null;
      break;
    case "setVoiceKeyterms":
      if (!Array.isArray(raw.value) || raw.value.some((item) => !isString(item))) return null;
      break;
    case "setAppPurpose":
      if (raw.value !== "knowledge" && raw.value !== "coding") return null;
      break;
    case "getSkillPacks":
      return { type: "getSkillPacks" };
    case "setSkillPacks": {
      const packIds = parseSkillPackSelection(raw.packIds);
      return packIds ? { type: "setSkillPacks", packIds } : null;
    }
    case "resetHelperApprovals":
      return Object.keys(raw).length === 1 ? { type: "resetHelperApprovals" } : null;
    case "completeChatSetup":
      if (!isChatSetupAnswer(raw)) return null;
      break;
    case "listManagedWorktrees":
      return { type: "listManagedWorktrees" };
    case "setManagedWorktrees":
      if (raw.key === "enabled" && typeof raw.value === "boolean") {
        return { type: "setManagedWorktrees", key: raw.key, value: raw.value };
      }
      if (raw.key === "branchPrefix" && typeof raw.value === "string" && raw.value.length <= 256) {
        return { type: "setManagedWorktrees", key: raw.key, value: raw.value };
      }
      return null;
    case "removeManagedWorktree":
      return isManagedWorktreeId(raw.id) ? { type: "removeManagedWorktree", id: raw.id } : null;
    case "openWorktreeTrust":
      return { type: "openWorktreeTrust" };
    case "desktopWorktree":
      if (!isString(raw.sessionId) || !raw.sessionId) return null;
      switch (raw.action) {
        case "where":
          if (raw.where !== "project" && raw.where !== "worktree") return null;
          break;
        case "send":
          if (!opt(raw.launchSelection, isString)) return null;
          if (!isString(raw.text) || (raw.chips !== undefined && !Array.isArray(raw.chips))) return null;
          break;
        case "continue":
          if (!isBoolean(raw.moveChanges)) return null;
          break;
        case "cancel":
        case "preview":
        case "recreate":
        case "useProject":
          break;
        default:
          return null;
      }
      break;
    case "summarizeSpeech":
      if (!isNumber(raw.requestId) || !isString(raw.text)) return null;
      break;
    case "requestImageFull":
      if (!isString(raw.fullId)) return null;
      break;
    case "requestImageOriginal":
      if (!isString(raw.fullId) || !/^[A-Za-z0-9_-]{20,128}$/.test(raw.fullId) || !Number.isSafeInteger(raw.requestId)) return null;
      break;
    case "permissionAnswer":
      if (!opt(raw.sessionId, isString) || !isStringOrNumber(raw.requestId) || !isString(raw.optionId)) return null;
      break;
    case "runAgentMessage":
    case "dismissAgentMessage":
      if (!isAgentMessageId(raw.id)) return null;
      return { type: type === "runAgentMessage" ? type : "dismissAgentMessage", id: raw.id };
    case "exitPlanAnswer":
      if (!opt(raw.sessionId, isString) || !isStringOrNumber(raw.requestId)) return null;
      if (raw.verdict !== "approved" && raw.verdict !== "abandoned" && raw.verdict !== "rejected") {
        return null;
      }
      if (!opt(raw.comment, isString)) return null;
      break;
    case "questionAnswer":
      if (!opt(raw.sessionId, isString) || !isStringOrNumber(raw.requestId)) return null;
      if (raw.vibeAnswers !== undefined && (!isObject(raw.vibeAnswers)
          || !Object.values(raw.vibeAnswers).every(answer => isString(answer) || Array.isArray(answer) && answer.every(isString)))) return null;
      break;
    case "vibeTrustDecision":
      if (typeof raw.sessionId !== "string" || !["trust_cwd", "trust_repo", "decline"].includes(raw.decision as string)) return null;
      break;
    case "questionCancel":
      if (!opt(raw.sessionId, isString) || !isStringOrNumber(raw.requestId)) return null;
      break;
    case "setContextWindow":
      if (!isString(raw.sessionId) || !raw.sessionId || !isString(raw.modelId) || !raw.modelId) return null;
      if (!isNumber(raw.generation) || !Number.isSafeInteger(raw.generation) || raw.generation < 0) return null;
      if (!isNumber(raw.size) || !Number.isSafeInteger(raw.size) || raw.size <= 0) return null;
      break;
    case "setModel":
      if (!isString(raw.modelId)) return null;
      if (!opt(raw.provider, isInternalProvider)) return null;
      if (!opt(raw.sessionId, isString) || !opt(raw.effort, isString)) return null;
      break;
    case "listSessions":
      if (!opt(raw.offset, isNumber) || !opt(raw.limit, isNumber) || !opt(raw.query, isString)) {
        return null;
      }
      if (raw.providerCursor !== undefined) {
        if (!isObject(raw.providerCursor)) return null;
        if (!isNumber(raw.providerCursor.grokOffset) || raw.providerCursor.grokOffset < 0) return null;
        if (raw.providerCursor.codexHighWater !== undefined) {
          if (!isObject(raw.providerCursor.codexHighWater)) return null;
          if (!isNumber(raw.providerCursor.codexHighWater.updatedAt)) return null;
          if (!isString(raw.providerCursor.codexHighWater.id)) return null;
        }
      }
      break;
    case "searchRecentSessions":
      return parseRecentSessionSearch(raw);
    case "listRepoSessions":
      if (!isString(raw.cwd)) return null;
      if (!opt(raw.limit, isNumber)) return null;
      break;
    case "toggleSessionPin":
      if (!isString(raw.id) || !isBoolean(raw.pinned)) return null;
      if (!opt(raw.requestId, isString) || (typeof raw.requestId === "string" && raw.requestId.length > 128)) return null;
      if (!opt(raw.cwd, isString)) return null;
      break;
    case "selectRepo":
      if (!isString(raw.cwd) || (raw.newSession !== undefined && raw.newSession !== true) ||
        !opt(raw.draftId, isString)) return null;
      return { type: "selectRepo", cwd: raw.cwd,
        ...(raw.newSession === true ? { newSession: true as const,
          ...(isWorktreeWhere(raw.where) ? { where: raw.where } : {}) } : {}),
        ...(typeof raw.draftId === "string" ? { draftId: raw.draftId } : {}) };
    case "addToProjects":
      if (!isString(raw.cwd)) return null;
      break;
    case "answerProjectPrompt":
      if (!isString(raw.cwd) || (raw.choice !== "notNow" && raw.choice !== "never")) return null;
      break;
    case "toggleRepoPin":
      if (!isString(raw.cwd) || !isBoolean(raw.pinned)) return null;
      break;
    case "toggleModelPin":
      if (!isInternalProvider(raw.provider) || !isModelPinId(raw.modelId) || !isBoolean(raw.pinned)) return null;
      return { type: "toggleModelPin", provider: raw.provider, modelId: raw.modelId, pinned: raw.pinned };
    case "setRepoArchived":
      if (!isString(raw.cwd) || !isBoolean(raw.archived)) return null;
      break;
    case "setRepoColor":
      if (!isString(raw.cwd) || !isString(raw.color)) return null;
      break;
    case "setRepoIcon":
      if (!isString(raw.cwd) || !isString(raw.icon)) return null;
      break;
    case "resumeSession":
      if (!isString(raw.id)) return null;
      if (!opt(raw.cwd, isString)) return null;
      if (!opt(raw.claim, isBoolean)) return null;
      break;
    case "renameSession":
      if (!isString(raw.id) || !isString(raw.name)) return null;
      if (!opt(raw.cwd, isString)) return null;
      break;
    case "deleteSession":
      if (!isString(raw.id)) return null;
      if (!opt(raw.name, isString) || !opt(raw.cwd, isString)) return null;
      break;
    case "clearAllSessions":
      if (!isString(raw.cwd) || (raw.vibe !== undefined && raw.vibe !== true)) return null;
      break;
    case "mentionQuery":
      if (!isString(raw.query) || (raw.chatQueryId !== undefined && !Number.isSafeInteger(raw.chatQueryId))) return null;
      break;
    case "addMentionFile":
      if (!isString(raw.relPath)) return null;
      break;
    case "listProjectDir":
      if (!isString(raw.cwd)) return null;
      if (!opt(raw.relPath, isString)) return null;
      break;
    case "gitStatus":
      if (!isString(raw.cwd)) return null;
      if (!opt(raw.requestId, isString)) return null;
      break;
    case "gitPullRequestStatus":
    case "gitCreatePullRequest":
      return parseRemoteWebviewMsg(raw);
    case "gitFileDiff":
      if (!isString(raw.cwd) || !isString(raw.path)) return null;
      if (!opt(raw.requestId, isString)) return null;
      break;
    case "turnFileDiff":
      if (!isString(raw.cwd) || !isString(raw.path)
        || !isString(raw.turnId) || !isString(raw.requestId)) return null;
      break;
    case "turnFileOpenDiff":
      if (!isString(raw.turnId) || !isString(raw.cwd) || !isString(raw.path)) return null;
      break;
    case "gitRun":
      if (!isString(raw.cwd)) return null;
      if (!["commit", "push", "newBranch", "revertFile"].includes(raw.op as string)) return null;
      if (raw.expectedBranch !== null && !opt(raw.expectedBranch, isString)) return null;
      if (!opt(raw.requestId, isString) || !opt(raw.message, isString)
        || !opt(raw.branch, isString) || !opt(raw.path, isString)
        || !opt(raw.push, isBoolean)) return null;
      if (raw.paths !== undefined
        && (!Array.isArray(raw.paths) || raw.paths.some((item) => !isString(item)))) return null;
      break;
    case "openProviderConfig":
    case "readProviderConfig":
      if (!isInternalProvider(raw.provider)) return null;
      if (!opt(raw.requestId, isString)) return null;
      break;
    case "restartProviderSession":
      if (!isInternalProvider(raw.provider) || !isString(raw.sessionId) || !raw.sessionId) return null;
      break;
    case "writeProviderConfig":
      if (!isInternalProvider(raw.provider)
        || !opt(raw.requestId, isString) || !isString(raw.text) || !isString(raw.expectedAbsPath)
        || !isObject(raw.stamp) || !isNumber(raw.stamp.mtimeMs) || !isNumber(raw.stamp.size)) return null;
      break;
    case "readProjectFile":
      if (!isString(raw.cwd) || !isString(raw.relPath)) return null;
      break;
    case "changeEnvEntry":
      return parseRemoteWebviewMsg(raw);
    case "revealEnvEntry": {
      const request = parseEnvEntryRequest(raw);
      if (request?.action !== "reveal" || !isString(raw.cwd) || !isString(raw.requestId) || !raw.requestId || raw.requestId.length > 128) return null;
      return { ...request, type: "revealEnvEntry", cwd: raw.cwd, requestId: raw.requestId };
    }
    case "writeProjectFile": {
      if (
        !isString(raw.cwd) ||
        !isString(raw.relPath) ||
        !isString(raw.text) ||
        !isString(raw.expectedAbsPath)
      ) {
        return null;
      }
      const stamp = raw.stamp;
      if (
        !isObject(stamp) ||
        !isNumber(stamp.mtimeMs) ||
        !isNumber(stamp.size)
      ) {
        return null;
      }
      break;
    }
    case "pasteImage":
      if (!isString(raw.mimeType) || !isString(raw.data)) return null;
      if (!opt(raw.previewId, isString) || !opt(raw.sessionId, isString)) return null;
      break;
    case "uploadFile":
      if (!isString(raw.name) || !isString(raw.data) || !opt(raw.sessionId, isString)) return null;
      break;
    case "pasteText":
      return isPastedText(raw.text) && isPasteTextId(raw.pasteId) && opt(raw.sessionId, isString)
        ? { type: "pasteText", text: raw.text, pasteId: raw.pasteId,
          ...(isString(raw.sessionId) ? { sessionId: raw.sessionId } : {}) } : null;
    case "voiceStop":
      if (!opt(raw.discard, isBoolean)) return null;
      break;
    case "remoteVoiceChunk":
      if (!isString(raw.data)) return null;
      break;
    case "remoteVoiceStop":
      if (!opt(raw.cancel, isBoolean)) return null;
      break;
    case "queueSubmit":
    case "steerQueued":
    case "stopAndSendQueued":
    case "clearQueuedContribution":
    case "resumeQueuedSends":
      return parseRemoteWebviewMsg(raw);
    case "queueSend":
      if (raw.undoRemovalId !== undefined && (!isString(raw.undoRemovalId)
        || raw.text !== "" || !Array.isArray(raw.chips) || raw.chips.length !== 0)) return null;
      if (!isString(raw.text)) return null;
      if (raw.chips !== undefined && !Array.isArray(raw.chips)) return null;
      break;
    case "steerSend":
      if (!isString(raw.text)) return null;
      if (raw.chips !== undefined && !Array.isArray(raw.chips)) return null;
      if (!opt(raw.fromQueue, isBoolean)) return null;
      break;
    case "clearQueuedSends":
      if (!opt(raw.queueId, isString)) return null;
      if (!opt(raw.restore, isBoolean)) return null;
      break;
    case "turnFeedback":
      if (raw.rating !== -1 && raw.rating !== 0 && raw.rating !== 1) return null;
      break;
    case "dequeueSend":
      if (!isNumber(raw.index)) return null;
      break;
    case "rewindSession":
      if (!opt(raw.userBubbleIndex, isNumber)) return null;
      if (!opt(raw.text, isString)) return null;
      if (!opt(raw.totalUserBubbles, isNumber)) return null;
      if (!opt(raw.keepFiles, isBoolean) || !opt(raw.vibeMessageId, isString)) return null;
      if (raw.confirmed !== undefined && (raw.confirmed !== true || !isString(raw.sessionId) || !isNumber(raw.userBubbleIndex))) return null;
      break;
    case "editLastMessage":
      if (!isNumber(raw.userBubbleIndex) || !isString(raw.text)) return null;
      if (!opt(raw.totalUserBubbles, isNumber)) return null;
      if (!opt(raw.keepFiles, isBoolean) || !opt(raw.vibeMessageId, isString)) return null;
      if (raw.confirmed !== undefined && (raw.confirmed !== true || !isString(raw.sessionId))) return null;
      break;
    case "uiConfirmAnswer":
      if (!isString(raw.id) || !isBoolean(raw.ok)) return null;
      break;
    case "createProject":
      // Bounded here as well as in the host: the name becomes a path segment,
      // and an unbounded string should not reach the code that joins it.
      if (!isString(raw.name) || !raw.name || raw.name.length > 256) return null;
      if (!opt(raw.openSession, isBoolean)) return null;
      break;
    case "cloneProject":
      if (!isString(raw.url) || !raw.url || raw.url.length > 2048) return null;
      if (!opt(raw.name, isString)) return null;
      if (typeof raw.name === "string" && raw.name.length > 256) return null;
      if (!opt(raw.openSession, isBoolean)) return null;
      break;
    case "setupGithubCli":
      if (raw.action !== "install" && raw.action !== "auth") return null;
      if (raw.surface !== undefined && raw.surface !== "settings") return null;
      break;
    case "listGithubRepos":
      break;
    case "githubSignOut":
      break;
    case "githubLoginWithToken":
      if (!isString(raw.token) || !raw.token || raw.token.length > MAX_GITHUB_TOKEN_CHARS) return null;
      break;
    case "setDeepSeekHarness":
      if (raw.harness !== "default" && raw.harness !== "minimal") return null;
      if (!isString(raw.sessionId) || !raw.sessionId || !Number.isSafeInteger(raw.generation) || (raw.generation as number) < 0) return null;
      if (raw.modelId !== undefined && !isString(raw.modelId)) return null;
      if (raw.newConversation !== undefined) return null;
      if (raw.draftId !== undefined && (!isString(raw.draftId) || !raw.draftId || raw.draftId.length > 200)) return null;
      break;
    case "deepseekConnect":
      if (raw.key !== undefined && (typeof raw.key !== "string" || !raw.key || raw.key.length > 512 || /\s|[\x00-\x1f\x7f]/.test(raw.key))) return null;
      break;
    case "disconnectProvider":
      if (raw.provider !== "agy" && raw.provider !== "deepseek" && raw.provider !== "vibe") return null;
      break;
    case "agySignIn":
      if (raw.method !== "google" && raw.method !== "api-key") return null;
      if (raw.key !== undefined && (raw.method !== "api-key" || !isString(raw.key) || raw.key.length > MAX_AGY_API_KEY_CHARS)) return null;
      break;
    case "starPromptAction":
      if (!isString(raw.id) || !raw.id || raw.id.length > 64
        || Object.keys(raw).length !== 3
        || !["ready", "shown", "star", "open", "dismiss"].includes(raw.action as string)) return null;
      break;
    case "welcomeTipShown":
    case "dismissWelcomeTip":
      // Bounded because it becomes a key in a persisted record map. The host
      // also refuses ids it does not know, but a length cap here keeps an
      // unbounded string out of that file in the first place.
      if (!isString(raw.id) || !raw.id || raw.id.length > 64) return null;
      break;
    case "workflowControl":
      if (raw.action !== "pause" && raw.action !== "resume" && raw.action !== "stop") {
        return null;
      }
      if (!isString(raw.displayName)) return null;
      break;
    case "stopDelegatedWork":
      if ((raw.kind !== "workflow" && raw.kind !== "subagent" && raw.kind !== "backgroundCommand") ||
          !isString(raw.id) || !raw.id.trim() || raw.id.length > 512 ||
          !isString(raw.stopToken) || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(raw.stopToken)) return null;
      break;
    case "showRemoteHandoff":
    case "remoteHandoff":
      if (!["topbar", "rail", "projects", "settings", "palette"].includes(raw.source as string)
        || !opt(raw.sessionId, isString) || !opt(raw.repoCwd, isString)) return null;
      if (type === "remoteHandoff" && (!Number.isSafeInteger(raw.requestId)
        || (raw.action !== undefined && !["show", "refresh", "open"].includes(raw.action as string)))) return null;
      if (type === "showRemoteHandoff" && !opt(raw.explain, isBoolean)) return null;
      break;
    case "remoteSignIn":
      if (raw.source !== undefined && !["topbar", "rail", "projects", "settings", "palette"].includes(raw.source as string)) return null;
      break;
    case "openRemotePortal":
      if (raw.source !== undefined && !["topbar", "rail", "projects", "settings", "palette"].includes(raw.source as string)) return null;
      if (!opt(raw.withHint, isBoolean)) return null;
      break;
    // `credentials: false` asks for the local half only -- locators and
    // `--version`, contacting nobody. Absent means both halves, which is what
    // this message has always done and what an older client still sends (#171).
    case "refreshProviders":
      if (!opt(raw.credentials, isBoolean)) return null;
      break;
    default:
      return null;
  }

  return raw as WebviewMsg;
}

/** True when a raw IPC payload is a known, shape-valid WebviewMsg. */
export function isValidWebviewMsg(raw: unknown): raw is WebviewMsg {
  return parseWebviewMsg(raw) !== null;
}
