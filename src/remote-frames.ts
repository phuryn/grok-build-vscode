import { isInternalProvider, type AcpProvider } from "./acp-backend";
import { createHash } from "node:crypto";
import { isAgentMessageId } from "./agent-tools";
import { parseSkillPackSelection } from "./skill-pack-wire";
import { isModelPinId } from "./model-pins";
import { isModeId, isMuseDefaultMode } from "./mode-prefs";
import { isManagedWorktreeId } from "./managed-worktrees";
import { isPastedText, isPasteTextId } from "./chips";
import { E2E_PUBLIC_KEY_RE } from "./remote-e2e";
import { parseEnvEntryRequest } from "./env-file-request";
import { parseChatSecretAction } from "./chat-secret-request";
// Extension <-> relay wire contract (Phase 1, topology B — the extension dials
// OUT to a relay; browsers connect to the same relay; the relay ferries the
// existing HostMsg/WebviewMsg protocol between them).
//
// Pure: types + parse/build helpers only, unit-testable grok-free. The relay
// repo keeps its own mirror of these frame shapes — the contract is these
// little envelopes, deliberately tiny so the mirror can't drift far. Browsers
// speak HostMsg/WebviewMsg JSON or the E2E envelopes below. The extension<->relay
// leg wraps them in frames so the relay can route per client.

import { WEBVIEW_MESSAGE_TYPES, isWorktreeWhere, parseAlertAction, parseChatSetupActivity, parseProjectImportAction, parseRailInteraction, parseRecentSessionSearch, type HostMsg, type WebviewMsg } from "./protocol";
import { isPullRequestTarget } from "./git-status";

/** Bump when a frame shape changes incompatibly. The relay refuses a mismatched
 *  hello rather than mis-parsing — clients and extensions update independently. */
export const REMOTE_PROTO_VERSION = 1;

/** Optional richer-device fields on hello / link/start. */
export type RelayClientMeta = {
  clientLabel?: string;
  platform?: "win" | "mac" | "linux" | "cloud";
  osLabel?: string;
};

/** Inputs shared by `buildLinkStartBody` and `helloFrame` for client metadata. */
export type RelayClientSource = {
  platform: string;
  release: string;
  appName: string;
  isDesktop: boolean;
  /** This host IS an AFK Pilot cloud environment. Set from
   *  {@link CLOUD_ENVIRONMENT_ENV}; see {@link relayClientMeta}. */
  isCloud?: boolean;
};

/**
 * Marks a host as a hosted cloud environment rather than someone's machine.
 *
 * The host reports this about ITSELF rather than the relay inferring it, for
 * the same reason every other client field works that way: the relay stores
 * what it is told and never invents a label. When the relay grows a real
 * environments table it will know independently, and this stays true anyway.
 */
export const CLOUD_ENVIRONMENT_ENV = "GROK_CLOUD_ENVIRONMENT";

/** The parenthetical a cloud environment shows in the device picker. */
export const CLOUD_CLIENT_LABEL = "by afkpilot.com";

export type E2eOffer = { v: 1; key: string };
export type E2eAccept = { type: "e2eAccept"; v: 1; key: string; k: string };
export type E2eStale = { type: "e2eStale"; submissionId?: string };
export type SealedHostMsg = { type: "sealed"; k: string; n: number; c: string };
export type SealedWebviewMsg = {
  type: string;
  submissionId?: unknown;
  authored?: unknown;
  action?: unknown;
  k: string;
  n: number;
  sealed: string;
};
type HostToClientMsg = HostMsg | E2eAccept | E2eStale | SealedHostMsg;

export const MAX_PEER_ENVELOPE_BYTES = 128 * 1024;
export interface PeerHost {
  deviceId: string;
  name: string;
  platform?: RelayClientMeta["platform"] | "unknown";
  key: string;
}

/** extension -> relay */
export type AlertReason = "approval" | "question" | "plan" | "secret";
export type AlertFrame = { t: "alert"; agent: AcpProvider; ref: string } & (
  | { kind: "needs"; reason: AlertReason }
  | { kind: "finished" | "failed" }
);

export type UplinkFrame =
  | AlertFrame
  | { t: "hello"; proto: number; device?: { name?: string }; client?: RelayClientMeta; peerKey?: string }
  | { t: "peer-send"; to: string; id: string; envelope: string }
  | { t: "host"; msg: HostMsg }
  | { t: "host-to"; clientIds: string[]; msg: HostToClientMsg }
  | { t: "snapshot"; clientId: string; msgs: HostToClientMsg[] }
  /**
   * "I am mid-turn." No payload, no side effect at the other end — its only job
   * is to ARRIVE. A cloud machine is held awake by traffic on its uplink, and a
   * turn spends most of its life waiting on a tool with nothing to say, so
   * streaming text keeps the machine alive only by accident. This does it on
   * purpose.
   *
   * Additive, so REMOTE_PROTO_VERSION does not move: a relay that predates it
   * does not recognise the frame, drops it, and says nothing. Sending it is
   * therefore safe against every relay this extension can reach.
   */
  | { t: "working" }
  /**
   * "I am about to exit to update myself. Keep this machine running until my uplink comes back, or holdMs."
   * Clamp holdMs to (0, 3_600_000]. Release on a new uplink hello or at the cap.
   * Additive: older relays drop it silently; REMOTE_PROTO_VERSION does not move.
   * The relay learns only "hold this machine", never why or whether it is idle.
   */
  | { t: "maintenance"; holdMs: number };

/** relay -> extension */
export type RelayFrame =
  | { t: "peer-roster"; peers: PeerHost[] }
  | { t: "peer-message"; from: string; id: string; envelope: string }
  | { t: "peer-unavailable"; id: string }
  | { t: "self"; deviceId: string; alerts?: true }
  | { t: "client-ready"; clientId: string; tabToken?: string; e2e?: E2eOffer; projectImport?: true; queueSubmit?: boolean }
  | { t: "client-left"; clientId: string }
  | { t: "msg"; clientId: string; msg: WebviewMsg | SealedWebviewMsg }
  | { t: "clients"; count: number };

export function helloFrame(deviceName?: string, clientSource?: RelayClientSource, peerKey?: string): UplinkFrame {
  const client = clientSource ? relayClientMeta(clientSource) : undefined;
  const hasClient = !!client && !!(client.clientLabel || client.platform || client.osLabel);
  return {
    t: "hello",
    proto: REMOTE_PROTO_VERSION,
    ...(deviceName ? { device: { name: deviceName } } : {}),
    ...(hasClient ? { client } : {}),
    ...(peerKey ? { peerKey } : {}),
  };
}

export function hostFrame(msg: HostMsg): UplinkFrame {
  return { t: "host", msg };
}

export function hostToFrame(clientIds: string[], msg: HostToClientMsg): UplinkFrame {
  return { t: "host-to", clientIds, msg };
}

export function snapshotFrame(clientId: string, msgs: HostToClientMsg[]): UplinkFrame {
  return { t: "snapshot", clientId, msgs };
}

export function workingFrame(): UplinkFrame {
  return { t: "working" };
}

/** Parse + shape-validate a relay->extension frame. null = drop (never throw). */
export function parseRelayFrame(raw: string): RelayFrame | null {
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof obj !== "object" || obj === null) return null;
  const f = obj as Record<string, unknown>;
  switch (f.t) {
    case "peer-roster":
      return Array.isArray(f.peers) && f.peers.every(isPeerHost) ? { t: "peer-roster", peers: f.peers } : null;
    case "peer-message":
      return isDeviceId(f.from) && isAgentMessageId(f.id) && typeof f.envelope === "string"
        && f.envelope.length > 0 && f.envelope.length <= MAX_PEER_ENVELOPE_BYTES
        && Buffer.byteLength(f.envelope) <= MAX_PEER_ENVELOPE_BYTES
        ? { t: "peer-message", from: f.from, id: f.id, envelope: f.envelope } : null;
    case "peer-unavailable":
      return isAgentMessageId(f.id) ? { t: "peer-unavailable", id: f.id } : null;
    case "self":
      return isDeviceId(f.deviceId)
        ? { t: "self", deviceId: f.deviceId, ...(f.alerts === true ? { alerts: true } : {}) } : null;
    case "client-ready": {
      if (typeof f.clientId !== "string") return null;
      if (
        f.tabToken !== undefined &&
        (typeof f.tabToken !== "string" || !REMOTE_TAB_TOKEN_RE.test(f.tabToken))
      ) return null;
      const e2e = parseE2eOffer(f.e2e);
      return {
        t: "client-ready",
        clientId: f.clientId,
        ...(f.tabToken !== undefined ? { tabToken: f.tabToken } : {}),
        ...(e2e ? { e2e } : {}),
        ...(f.projectImport === true ? { projectImport: true } : {}),
        ...(typeof f.queueSubmit === "boolean" ? { queueSubmit: f.queueSubmit } : {}),
      };
    }
    case "client-left":
      return typeof f.clientId === "string" ? { t: "client-left", clientId: f.clientId } : null;
    case "msg":
      if (typeof f.clientId !== "string") return null;
      {
        const msg = typeof f.msg === "object" && f.msg !== null && "sealed" in f.msg
          ? parseSealedWebviewMsg(f.msg as Record<string, unknown>)
          : parseRemoteWebviewMsg(f.msg);
        return msg ? { t: "msg", clientId: f.clientId, msg } : null;
      }
    case "clients":
      return typeof f.count === "number" && Number.isSafeInteger(f.count) && f.count >= 0
        ? { t: "clients", count: f.count } : null;
    default:
      return null;
  }
}

function isDeviceId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 256;
}

function isPeerHost(value: unknown): value is PeerHost {
  if (!value || typeof value !== "object") return false;
  const { deviceId, name, key, platform } = value as Record<string, unknown>;
  return isDeviceId(deviceId) && typeof name === "string" && typeof key === "string" && E2E_PUBLIC_KEY_RE.test(key)
    && (platform === undefined || platform === "win" || platform === "mac" || platform === "linux"
      || platform === "cloud" || platform === "unknown");
}

function parseE2eOffer(raw: unknown): E2eOffer | undefined {
  if (!raw || typeof raw !== "object") return;
  const { v, key } = raw as Record<string, unknown>;
  if (v === 1 && typeof key === "string" && E2E_PUBLIC_KEY_RE.test(key)) return { v, key };
}

function parseSealedWebviewMsg(msg: Record<string, unknown>): SealedWebviewMsg | null {
  const { type, submissionId, authored, action, k, n, sealed } = msg;
  if (typeof type !== "string" || typeof k !== "string" || typeof sealed !== "string" ||
      typeof n !== "number" || !Number.isSafeInteger(n) || n <= 0) return null;
  return { type, k, n, sealed,
    ...(submissionId !== undefined ? { submissionId } : {}),
    ...(authored !== undefined ? { authored } : {}),
    ...(action !== undefined ? { action } : {}),
  };
}

const WEBVIEW_TYPE_SET = new Set<string>(WEBVIEW_MESSAGE_TYPES);
const REMOTE_TAB_TOKEN_RE = /^[A-Za-z0-9_-]{20,128}$/;
const REMOTE_SUBMISSION_ID_RE = /^[A-Za-z0-9_-]{16,128}$/;
const REMOTE_SESSION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const REMOTE_UPLOAD_NAME_RE = /^[^/\\\0-\x1f\x7f]{1,240}$/;
const REMOTE_UPLOAD_EXTENSION_RE = /\.(?:md|txt|pdf|csv|xlsx|docx)$/i;

function pathSegments(value: string): string[] {
  return value.split(/[\\/]/);
}

function hasOnlyConcretePathSegments(value: string): boolean {
  return pathSegments(value).every((part) => part !== "." && part !== "..");
}

function isRemoteCwd(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 32_767 ||
    /[\0-\x1f\x7f]/.test(value) ||
    !hasOnlyConcretePathSegments(value)
  ) return false;
  return value.startsWith("/") ||
    /^[A-Za-z]:[\\/]/.test(value) ||
    /^\\\\[^\\]+\\[^\\]+/.test(value);
}

function isRemoteSessionId(value: unknown): value is string {
  return typeof value === "string" &&
    REMOTE_SESSION_ID_RE.test(value) &&
    value !== "__proto__" &&
    value !== "prototype" &&
    value !== "constructor";
}

function isRemoteMentionPath(value: unknown): value is string {
  return typeof value === "string" &&
    value.length > 0 &&
    value.length <= 4096 &&
    !value.startsWith("/") &&
    !value.startsWith("\\") &&
    !/^[A-Za-z]:/.test(value) &&
    !/[\0-\x1f\x7f]/.test(value) &&
    pathSegments(value).every((part) => !!part && part !== "." && part !== "..");
}

function isRemoteUploadName(value: unknown): value is string {
  return typeof value === "string" &&
    REMOTE_UPLOAD_NAME_RE.test(value) &&
    REMOTE_UPLOAD_EXTENSION_RE.test(value);
}

export function parseRemoteWebviewMsg(msg: unknown): WebviewMsg | null {
  if (typeof msg !== "object" || msg === null) return null;
  const value = msg as Record<string, unknown>;
  if (typeof value.type !== "string" || !WEBVIEW_TYPE_SET.has(value.type)) return null;
  switch (value.type) {
    case "alertView":
    case "resolveAlert":
      return parseAlertAction(value);
    case "secretViewReady":
    case "chatSecretAction":
      return parseChatSecretAction(value);
    case "gitPullRequestStatus":
    case "gitCreatePullRequest":
      return isPullRequestTarget(value) && isRemoteCwd(value.cwd) && typeof value.requestId === "string"
        && /^[\w-]{1,128}$/.test(value.requestId)
        ? { type: value.type, cwd: value.cwd, requestId: value.requestId,
            expectedBranch: value.expectedBranch, expectedHead: value.expectedHead,
            ...(value.type === "gitCreatePullRequest" && value.expectedDestination ? { expectedDestination: {
              headRepo: value.expectedDestination.headRepo, headBranch: value.expectedDestination.headBranch,
              baseRepo: value.expectedDestination.baseRepo, baseBranch: value.expectedDestination.baseBranch,
            } } : {}) }
        : null;
    case "setSteerByDefault":
      return typeof value.value === "boolean" ? { type: "setSteerByDefault", value: value.value } : null;
    case "getSkillPacks":
      return { type: "getSkillPacks" };
    case "setSkillPacks": {
      const packIds = parseSkillPackSelection(value.packIds);
      return packIds ? { type: "setSkillPacks", packIds } : null;
    }
    case "openProjectImport":
    case "addImportedProjects":
    case "dismissProjectImport":
    case "cancelProjectImport":
      return parseProjectImportAction(value);
    case "railInteraction":
      return parseRailInteraction(value);
    case "chatSetupActivity":
      return parseChatSetupActivity(value);
    case "searchRecentSessions":
      return parseRecentSessionSearch(value);
    case "removeChip":
      return typeof value.id === "string" && (value.restoredOnly === undefined || value.restoredOnly === true)
        ? msg as WebviewMsg : null;
    case "setEffort": {
      if (typeof value.level !== "string") return null;
      if (value.nextTurn === undefined) return { type: "setEffort", level: value.level };
      const target = value.nextTurn as Record<string, unknown> | null;
      if (!target || typeof target.sessionId !== "string" || typeof target.provider !== "string"
        || typeof target.modelId !== "string") return null;
      const { sessionId, provider, modelId } = target;
      return { type: "setEffort", level: value.level, nextTurn: { sessionId, provider, modelId } };
    }
    case "setMode":
      if (!isModeId(value.modeId)) return null;
      if (value.modeId !== "autoReview") return { type: "setMode", modeId: value.modeId };
      return typeof value.sessionId === "string" && value.sessionId
        && (value.draftId === undefined || (typeof value.draftId === "string" && REMOTE_TAB_TOKEN_RE.test(value.draftId)))
        ? { type: "setMode", modeId: value.modeId, sessionId: value.sessionId, ...(value.draftId ? { draftId: value.draftId } : {}) } : null;
    case "setDefaultMuseMode":
      return isMuseDefaultMode(value.modeId) ? { type: "setDefaultMuseMode", modeId: value.modeId } : null;
    case "cloudHostUpdate":
      return Object.keys(value).length === 1 ? { type: "cloudHostUpdate" } : null;
    case "listManagedWorktrees":
      return typeof value.requestId === "number" && Number.isSafeInteger(value.requestId)
        ? { type: "listManagedWorktrees", requestId: value.requestId } : null;
    case "removeManagedWorktree":
      return typeof value.requestId === "number" && Number.isSafeInteger(value.requestId)
        && isManagedWorktreeId(value.id) && value.confirmed === true
        ? { type: "removeManagedWorktree", requestId: value.requestId, id: value.id, confirmed: true } : null;
    case "connectMcpConnector":
      if (typeof value.id !== "string" || (value.key !== undefined && typeof value.key !== "string")
        || (value.readOnly !== undefined && typeof value.readOnly !== "boolean")) return null;
      return { type: "connectMcpConnector", id: value.id,
        ...(value.key !== undefined ? { key: value.key } : {}),
        ...(value.readOnly !== undefined ? { readOnly: value.readOnly } : {}),
      };
    case "disconnectMcpConnector":
      return typeof value.id === "string" ? { type: "disconnectMcpConnector", id: value.id } : null;
    case "ready":
      return value.tabToken === undefined
        ? { type: "ready" }
        : (
        typeof value.tabToken === "string" &&
        REMOTE_TAB_TOKEN_RE.test(value.tabToken)
          ? { type: "ready", tabToken: value.tabToken }
          : null
        );
    case "send": {
      if (typeof value.text !== "string") return null;
      if (value.sessionId !== undefined && typeof value.sessionId !== "string") return null;
      if (value.firstPrompt !== undefined && typeof value.firstPrompt !== "boolean") return null;
      if (value.bare !== undefined && typeof value.bare !== "boolean") return null;
      if (
        value.queuedSendId !== undefined &&
        (typeof value.queuedSendId !== "string" ||
          !REMOTE_SUBMISSION_ID_RE.test(value.queuedSendId))
      ) return null;
      if (
        value.submissionId !== undefined &&
        (typeof value.submissionId !== "string" ||
          !REMOTE_TAB_TOKEN_RE.test(value.submissionId))
      ) return null;
      const chips = value.chips === undefined ? undefined : parseRemoteWebviewMsg({ type: "queueSend", text: "", chips: value.chips });
      if (value.chips !== undefined && (!chips || chips.type !== "queueSend")) return null;
      // Reconstruct this newly-extended payload instead of passing the remote
      // object wholesale. That keeps future send fields outside the host until
      // this boundary explicitly validates and copies them.
      return {
        type: "send",
        text: value.text,
        ...(value.bare !== undefined ? { bare: value.bare } : {}),
        ...(value.queuedSendId !== undefined ? { queuedSendId: value.queuedSendId } : {}),
        ...(value.submissionId !== undefined ? { submissionId: value.submissionId } : {}),
        ...(value.sessionId !== undefined ? { sessionId: value.sessionId } : {}),
        ...(value.firstPrompt !== undefined ? { firstPrompt: value.firstPrompt } : {}),
        ...(chips?.type === "queueSend" ? { chips: chips.chips } : {}),
        ...(value.requireChips === true ? { requireChips: true } : {}),
      };
    }
    case "remotePreferences":
      if (
        typeof value.fontScale !== "number" ||
        !Number.isFinite(value.fontScale) ||
        value.fontScale < 80 ||
        value.fontScale > 160 ||
        typeof value.readRepliesAloud !== "boolean" ||
        (value.summarizeRepliesAloud !== undefined && typeof value.summarizeRepliesAloud !== "boolean") ||
        typeof value.usesTouch !== "boolean"
      ) return null;
      return {
        type: "remotePreferences",
        fontScale: value.fontScale,
        readRepliesAloud: value.readRepliesAloud,
        ...(value.summarizeRepliesAloud !== undefined
          ? { summarizeRepliesAloud: value.summarizeRepliesAloud }
          : {}),
        usesTouch: value.usesTouch,
      };
    case "summarizeSpeech":
      return Number.isSafeInteger(value.requestId) && typeof value.text === "string"
        ? { type: "summarizeSpeech", requestId: value.requestId as number, text: value.text }
        : null;
    case "requestImageFull":
      // Shape-check only; the host still has to recognise the handle. This just
      // keeps anything path-like from reaching that lookup in the first place.
      return typeof value.fullId === "string" && REMOTE_TAB_TOKEN_RE.test(value.fullId)
        ? { type: "requestImageFull", fullId: value.fullId }
        : null;
    case "requestImageOriginal":
      return typeof value.fullId === "string" && REMOTE_TAB_TOKEN_RE.test(value.fullId)
        && Number.isSafeInteger(value.requestId)
        ? { type: "requestImageOriginal", fullId: value.fullId, requestId: value.requestId as number }
        : null;
    case "selectRepo":
      if (!isRemoteCwd(value.cwd)) return null;
      if (value.newSession === undefined) return { type: "selectRepo", cwd: value.cwd };
      if (value.newSession !== true || (value.draftId !== undefined &&
        (typeof value.draftId !== "string" || !REMOTE_TAB_TOKEN_RE.test(value.draftId)))) return null;
      return { type: "selectRepo", cwd: value.cwd, newSession: true,
        ...(value.draftId !== undefined ? { draftId: value.draftId } : {}),
        ...(isWorktreeWhere(value.where) ? { where: value.where } : {}) };
    case "clearAllSessions":
      return isRemoteCwd(value.cwd) && (value.vibe === undefined || value.vibe === true) ? msg as WebviewMsg : null;
    case "editLastMessage":
    case "rewindSession":
      return (value.keepFiles === undefined || typeof value.keepFiles === "boolean") &&
        (value.confirmed === undefined || (value.confirmed === true && isRemoteSessionId(value.sessionId)
          && Number.isSafeInteger(value.userBubbleIndex))) ? msg as WebviewMsg : null;
    case "toggleRepoPin":
      return isRemoteCwd(value.cwd) && typeof value.pinned === "boolean"
        ? msg as WebviewMsg
        : null;
    case "toggleModelPin":
      return isInternalProvider(value.provider) && isModelPinId(value.modelId) && typeof value.pinned === "boolean"
        ? { type: "toggleModelPin", provider: value.provider, modelId: value.modelId, pinned: value.pinned }
        : null;
    case "setRepoArchived":
      return isRemoteCwd(value.cwd) && typeof value.archived === "boolean"
        ? msg as WebviewMsg
        : null;
    case "setRepoColor":
      // Shape only: the host still allowlists the colour id and re-checks the
      // cwd against the live catalog. Empty string is a valid "none".
      return isRemoteCwd(value.cwd) && typeof value.color === "string"
        ? msg as WebviewMsg
        : null;
    case "setRepoIcon":
      // Shape only, exactly as for the colour above: the host allowlists the
      // mark id against REPO_ICON_IDS and re-checks the cwd against the live
      // catalog. Empty string is a valid "default folder".
      return isRemoteCwd(value.cwd) && typeof value.icon === "string"
        ? msg as WebviewMsg
        : null;
    // Shape-checked here like its repo-level sibling rather than riding the
    // `default` passthrough: the host validates too, but a malformed message
    // that reaches the host has already crossed the boundary this parser exists
    // to hold. `cwd` is optional — the host falls back to its own lookup.
    case "toggleSessionPin":
      return isRemoteSessionId(value.id) &&
        typeof value.pinned === "boolean" &&
        (value.requestId === undefined || (typeof value.requestId === "string" && value.requestId.length <= 128)) &&
        (value.cwd === undefined || isRemoteCwd(value.cwd))
        ? msg as WebviewMsg
        : null;
    case "newSession":
      if (value.draftId !== undefined && (typeof value.draftId !== "string" || !REMOTE_TAB_TOKEN_RE.test(value.draftId))) return null;
      return { type: "newSession", ...(value.draftId !== undefined ? { draftId: value.draftId } : {}) };
    case "forkAtReply":
      return isRemoteSessionId(value.sessionId)
        && typeof value.messageId === "string" && !!value.messageId.trim()
        && (value.draft === undefined || typeof value.draft === "string")
        ? { type: "forkAtReply", sessionId: value.sessionId, messageId: value.messageId,
          ...(typeof value.draft === "string" ? { draft: value.draft } : {}) }
        : null;
    case "resumeSession": {
      if (!isRemoteSessionId(value.id)) return null;
      if (value.cwd !== undefined && !isRemoteCwd(value.cwd)) return null;
      if (value.claim !== undefined && typeof value.claim !== "boolean") return null;
      // Reconstruct so a future field cannot ride this newly-extended payload
      // the way `send` used to. `claim: true` is the only value that changes
      // host behaviour; false/absent is today's refusal.
      return {
        type: "resumeSession",
        id: value.id,
        ...(typeof value.cwd === "string" ? { cwd: value.cwd } : {}),
        ...(value.claim === true ? { claim: true } : {}),
      };
    }
    case "renameSession":
    case "deleteSession":
      // cwd is optional and, when present, must look like a repo path. The host
      // still matches it against its OWN catalog before acting, so this only
      // keeps obvious rubbish off the wire.
      return isRemoteSessionId(value.id) &&
        (value.cwd === undefined || isRemoteCwd(value.cwd))
        ? msg as WebviewMsg
        : null;
    case "addMentionFile":
      return isRemoteMentionPath(value.relPath) ? msg as WebviewMsg : null;
    // Project browse/save. cwd must look like a catalog path; relPath must be
    // relative (or empty for the repo root on list). Host still runs
    // resolveRemoteFileRoot + resolveTreePath — this only keeps garbage off the wire.
    case "listProjectDir":
      return isRemoteCwd(value.cwd) &&
        (value.relPath === undefined ||
          value.relPath === "" ||
          isRemoteMentionPath(value.relPath))
        ? msg as WebviewMsg
        : null;
    case "readProjectFile":
      return isRemoteCwd(value.cwd) && isRemoteMentionPath(value.relPath)
        ? msg as WebviewMsg
        : null;
    case "revealEnvEntry":
      return null;
    case "changeEnvEntry": {
      const request = parseEnvEntryRequest(value);
      if (!request || request.action === "reveal" || !isRemoteCwd(value.cwd) || !isRemoteMentionPath(request.relPath) ||
          typeof value.requestId !== "string" || !value.requestId || value.requestId.length > 128) return null;
      return { ...request, type: "changeEnvEntry", cwd: value.cwd, requestId: value.requestId };
    }
    case "readProviderConfig":
      return ["grok", "codex", "claude"].includes(value.provider as string) ? msg as WebviewMsg : null;
    case "restartProviderSession":
      return isInternalProvider(value.provider) && isRemoteSessionId(value.sessionId)
        ? msg as WebviewMsg : null;
    case "writeProviderConfig":
    case "writeProjectFile": {
      // Stamp + expectedAbsPath are mandatory. Project saves require existing
      // files; provider configs can carry the missing-file stamp from a read.
      if (value.type === "writeProviderConfig") {
        if (!["grok", "codex", "claude"].includes(value.provider as string)) return null;
      } else if (!isRemoteCwd(value.cwd) || !isRemoteMentionPath(value.relPath)) return null;
      if (typeof value.text !== "string") return null;
      if (!isRemoteCwd(value.expectedAbsPath)) return null;
      const stamp = value.stamp;
      if (
        !stamp ||
        typeof stamp !== "object" ||
        typeof (stamp as { mtimeMs?: unknown }).mtimeMs !== "number" ||
        !Number.isFinite((stamp as { mtimeMs: number }).mtimeMs) ||
        typeof (stamp as { size?: unknown }).size !== "number" ||
        !Number.isFinite((stamp as { size: number }).size)
      ) {
        return null;
      }
      return msg as WebviewMsg;
    }
    case "uploadFile":
      return isRemoteUploadName(value.name) && (value.sessionId === undefined || typeof value.sessionId === "string") ? msg as WebviewMsg : null;
    case "pasteText":
      return isPastedText(value.text) && isPasteTextId(value.pasteId) && (value.sessionId === undefined || typeof value.sessionId === "string")
        ? { type: "pasteText", text: value.text, pasteId: value.pasteId,
          ...(typeof value.sessionId === "string" ? { sessionId: value.sessionId } : {}) } : null;
    case "pasteImage":
      if (typeof value.mimeType !== "string" || typeof value.data !== "string") return null;
      if (value.sessionId !== undefined && typeof value.sessionId !== "string") return null;
      if (
        value.previewId !== undefined &&
        (typeof value.previewId !== "string" || !REMOTE_TAB_TOKEN_RE.test(value.previewId))
      ) return null;
      return {
        type: "pasteImage",
        mimeType: value.mimeType,
        data: value.data,
        ...(value.sessionId !== undefined ? { sessionId: value.sessionId } : {}),
        ...(value.previewId !== undefined ? { previewId: value.previewId } : {}),
      };
    case "queueSubmit": {
      const { text, chipIds, submissionId, sessionId, steerNow } = value;
      if (typeof text !== "string" || typeof sessionId !== "string" || !sessionId ||
          typeof submissionId !== "string" || !REMOTE_SUBMISSION_ID_RE.test(submissionId) ||
          (steerNow !== undefined && steerNow !== true) || !Array.isArray(chipIds) ||
          !chipIds.every(id => typeof id === "string" && id.length > 0 && id.length <= 512) ||
          new Set(chipIds).size !== chipIds.length || (!text.trim() && !chipIds.length)) return null;
      return { type: "queueSubmit", text, chipIds, submissionId, sessionId, ...(steerNow ? { steerNow } : {}) };
    }
    case "resumeQueuedSends":
      return Object.keys(value).length === 2 && typeof value.queueId === "string" && REMOTE_TAB_TOKEN_RE.test(value.queueId)
        ? { type: "resumeQueuedSends", queueId: value.queueId } : null;
    case "steerQueued": {
      const { queueRevision, contributionIds } = value;
      if (Object.keys(value).some(key => key !== "type" && key !== "queueRevision" && key !== "contributionIds") ||
          typeof queueRevision !== "string" || !REMOTE_SUBMISSION_ID_RE.test(queueRevision) ||
          !Array.isArray(contributionIds) || !contributionIds.length ||
          !contributionIds.every(id => typeof id === "string" && REMOTE_SUBMISSION_ID_RE.test(id)) ||
          new Set(contributionIds).size !== contributionIds.length) return null;
      return { type: "steerQueued", queueRevision, contributionIds };
    }
    case "stopAndSendQueued":
    case "clearQueuedContribution": {
      const { queueRevision, contributionId, restore } = value;
      if (Object.keys(value).some(key => key !== "type" && key !== "queueRevision" && key !== "contributionId" &&
            !(key === "restore" && value.type === "clearQueuedContribution" && restore === true)) ||
          typeof queueRevision !== "string" || !REMOTE_SUBMISSION_ID_RE.test(queueRevision) ||
          typeof contributionId !== "string" || !REMOTE_SUBMISSION_ID_RE.test(contributionId)) return null;
      return value.type === "stopAndSendQueued" ? { type: value.type, queueRevision, contributionId }
        : { type: value.type, queueRevision, contributionId, ...(restore === true ? { restore } : {}) };
    }
    case "queueSend": {
      if (value.undoRemovalId !== undefined) {
        return typeof value.undoRemovalId === "string" && REMOTE_TAB_TOKEN_RE.test(value.undoRemovalId)
          && value.text === "" && Array.isArray(value.chips) && !value.chips.length
          ? { type: "queueSend", text: "", chips: [], undoRemovalId: value.undoRemovalId } : null;
      }
      if (typeof value.text !== "string") return null;
      if (value.chips === undefined) return { type: "queueSend", text: value.text };
      if (!Array.isArray(value.chips)) return null;
      const chips: { id: string; path: string; relPath: string; hidden: boolean }[] = [];
      for (const raw of value.chips) {
        if (!raw || typeof raw !== "object") return null;
        const id = (raw as { id?: unknown }).id;
        if (typeof id !== "string" || !id || id.length > 512) return null;
        // Ids only — the host looks the chip up on the session. Never accept a
        // caller-supplied path over this boundary.
        chips.push({ id, path: "", relPath: "", hidden: false });
      }
      return { type: "queueSend", text: value.text, chips, ...(value.requireChips === true ? { requireChips: true } : {}) };
    }
    case "clearQueuedSends":
      if (value.restore !== undefined && typeof value.restore !== "boolean") return null;
      if (value.queueId !== undefined && (typeof value.queueId !== "string" || !REMOTE_TAB_TOKEN_RE.test(value.queueId))) return null;
      return { type: "clearQueuedSends", ...(value.restore !== undefined ? { restore: value.restore } : {}),
        ...(value.queueId ? { queueId: value.queueId } : {}) };
    case "steerSend": {
      if (typeof value.text !== "string") return null;
      if (value.fromQueue !== undefined && typeof value.fromQueue !== "boolean") return null;
      const fromQueue = value.fromQueue === true ? { fromQueue: true as const } : {};
      if (value.chips === undefined) {
        return { type: "steerSend", text: value.text, ...fromQueue };
      }
      if (!Array.isArray(value.chips)) return null;
      const chips: { id: string; path: string; relPath: string; hidden: boolean }[] = [];
      for (const raw of value.chips) {
        if (!raw || typeof raw !== "object") return null;
        const id = (raw as { id?: unknown }).id;
        if (typeof id !== "string" || !id || id.length > 512) return null;
        chips.push({ id, path: "", relPath: "", hidden: false });
      }
      return { type: "steerSend", text: value.text, chips, ...fromQueue, ...(value.requireChips === true ? { requireChips: true } : {}) };
    }
    case "runAgentMessage":
    case "dismissAgentMessage":
      return isAgentMessageId(value.id) ? { type: value.type, id: value.id } : null;
    case "exitPlanAnswer": {
      if (value.sessionId !== undefined && typeof value.sessionId !== "string") return null;
      const validRequestId = typeof value.requestId === "string" || typeof value.requestId === "number";
      if (
        !validRequestId ||
        (value.verdict !== "approved" && value.verdict !== "abandoned" && value.verdict !== "rejected")
      ) return null;
      if (value.comment !== undefined && typeof value.comment !== "string") return null;
      return {
        type: "exitPlanAnswer",
        ...(value.sessionId !== undefined ? { sessionId: value.sessionId } : {}),
        requestId: value.requestId as number | string,
        verdict: value.verdict,
        ...(value.comment !== undefined ? { comment: value.comment } : {}),
      };
    }
    default:
      return msg as WebviewMsg;
  }
}

/** The production relay. The hostname is written only here.
 *  `scripts/check-production-relay.mjs` refuses to package unless
 *  {@link REMOTE_RELAY_URL} resolves to this value. */
export const PRODUCTION_RELAY_URL = "wss://afkpilot.com";

/** The relay the extension talks to. Fixed in code on purpose — the pairing
 *  flow, the web portal, and the gear "AFK Pilot" section all assume this one
 *  service, so there is no user SETTING. A development build can override it
 *  (see {@link resolveRelayUrl}); a published one never can. A local
 *  `install.ps1` build rewrites this assignment to a staging URL and restores
 *  it afterwards. */
export const REMOTE_RELAY_URL = PRODUCTION_RELAY_URL;

/** Environment variable a DEVELOPMENT build reads instead of the constant. */
export const RELAY_URL_ENV = "GROK_RELAY_URL";

/**
 * Environment variable a DEVELOPMENT build may read as a pre-linked device
 * token. Honour it only when {@link RELAY_URL_ENV} actually moved the relay
 * off this build's default — see {@link resolveInjectedDeviceToken}. A
 * published build never can: {@link resolveRelayUrl} already ignores the
 * URL override in production, and this gate pairs the token to that same
 * condition so the two cannot be split.
 *
 * Lives next to {@link RELAY_URL_ENV} so a third development-only override
 * is not invented somewhere else.
 */
export const RELAY_DEVICE_TOKEN_ENV = "GROK_RELAY_DEVICE_TOKEN";

/**
 * SecretStorage key for the linked-device token. The development overlay
 * and the sidebar uplink must name the same slot.
 */
export const RELAY_DEVICE_TOKEN_SECRET = "grok.remoteControl.deviceToken";

/** Leave the installed link's keys intact; each other relay owns its own link. */
export function relayStorageKey(key: string, relayUrl: string): string {
  if (relayUrl === PRODUCTION_RELAY_URL) return key;
  return key + ".relay." + createHash("sha256").update(relayUrl).digest("hex");
}

/**
 * The relay this build should actually use.
 *
 * Production ignores the environment entirely: a packaged desktop app
 * (`app.isPackaged`) and a published extension (`ExtensionMode.Production`) are
 * both production, so nobody running a real build can be talked into pointing
 * their client — and their linked device token — at someone else's relay. That
 * is the whole reason there is no user setting, and the gate here is what keeps
 * it true while still letting a build run from source reach staging.
 *
 * The alternative was editing the constant and remembering to change it back,
 * which is how a staging URL reached the public repo once already.
 *
 * Anything malformed falls back to the constant rather than throwing: a typo in
 * a shell variable should cost you a staging session, not a working client.
 */
export function resolveRelayUrl(opts: {
  isProduction: boolean;
  env?: Record<string, string | undefined>;
  /**
   * A build made to run as a cloud environment — see
   * `PACKAGED_CLOUD_BUILD_FIELD`. Such a build is packaged, so `isProduction`
   * is true, but it has no user at a keyboard and is told where to dial by the
   * relay that created it. Requires the machine to ALSO declare itself a cloud
   * environment at runtime, so the artifact alone is not enough.
   */
  cloudBuild?: boolean;
}): string {
  const cloudManaged = !!opts.cloudBuild && isCloudEnvironment(
    (opts.env ?? {}) as NodeJS.ProcessEnv,
  );
  if (opts.isProduction && !cloudManaged) return REMOTE_RELAY_URL;
  const raw = (opts.env ?? {})[RELAY_URL_ENV];
  if (typeof raw !== "string") return REMOTE_RELAY_URL;
  const trimmed = raw.trim();
  // Empty authority, before parsing. ws is a special scheme, so the URL parser
  // resolves `wss:///relay` to host `relay` — it silently promotes the first
  // path segment to a hostname. Falling back is the honest reading of a value
  // that named no host, and it keeps this function's rule ("an authority is
  // required") true rather than nearly true.
  if (/^wss?:\/\/\//i.test(trimmed)) return REMOTE_RELAY_URL;
  // Parsed, not pattern-matched. A prefix test waves through authorities the
  // URL parser rejects (`wss://relay.test:bad`), and that value reaches
  // `new WebSocket()` in remote-uplink and throws synchronously — the opposite
  // of the fallback promised above.
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return REMOTE_RELAY_URL;
  }
  // ws/wss only: any other scheme would send a device token somewhere it
  // cannot go. An authority is required — `wss://` alone names nothing.
  if (parsed.protocol !== "ws:" && parsed.protocol !== "wss:") return REMOTE_RELAY_URL;
  if (!parsed.host) return REMOTE_RELAY_URL;
  // Credentials in the URL would be logged wherever the relay URL is logged.
  if (parsed.username || parsed.password) return REMOTE_RELAY_URL;
  // No query or fragment. Callers append `/uplink` and `/api/…` to this value,
  // so `wss://relay.test?x=1` would build `wss://relay.test?x=1/uplink` — a dead
  // endpoint that reads like the relay is down rather than like a bad variable.
  if (parsed.search || parsed.hash) return REMOTE_RELAY_URL;
  return `${parsed.protocol}//${parsed.host}${parsed.pathname}`.replace(/\/+$/, "");
}

/**
 * A development-only device token, or `undefined`.
 *
 * Fail closed on every path that is not certain:
 *   - production (`isProduction: true`) — packaged desktop / published
 *     extension — never reads the environment, even when both variables
 *     are set;
 *   - the relay URL was not overridden (resolved URL equals this build's
 *     default, including a malformed {@link RELAY_URL_ENV} that fell back);
 *   - the resolved URL is the production hostname, so a source-run cannot
 *     be talked into handing a token to the real relay via env;
 *   - missing / non-string / blank token.
 *
 * Same shape as `acpClientCapabilities`: the safe value (`undefined`)
 * is the default, and only a fully-qualified development override returns
 * the token. The uplink still starts from SecretStorage; this function
 * never opens a socket.
 */
export function resolveInjectedDeviceToken(opts: {
  isProduction: boolean;
  env?: Record<string, string | undefined>;
  /** See {@link resolveRelayUrl}. A cloud build takes its identity from the
   *  environment because nothing else can give it one. */
  cloudBuild?: boolean;
}): string | undefined {
  const env = opts.env ?? {};
  // A cloud environment is the one case where a packaged build may take its
  // identity from the environment: the relay created the machine, wrote the
  // file over TLS, and there is nobody there to link it by hand.
  //
  // It also skips the URL interlock below. That interlock pairs the token to a
  // relay override so the two cannot be split — good on a desk, wrong here,
  // because a production cloud machine dials the PRODUCTION relay and would
  // otherwise be refused for pointing exactly where it should.
  if (opts.cloudBuild && isCloudEnvironment(env as NodeJS.ProcessEnv)) {
    const injected = env[RELAY_DEVICE_TOKEN_ENV];
    if (typeof injected !== "string") return undefined;
    return injected.trim() || undefined;
  }
  if (opts.isProduction) return undefined;
  const resolved = resolveRelayUrl({ isProduction: false, env });
  const baseline = resolveRelayUrl({ isProduction: false, env: {} });
  if (resolved === baseline) return undefined;
  if (resolved === PRODUCTION_RELAY_URL) return undefined;
  const raw = env[RELAY_DEVICE_TOKEN_ENV];
  if (typeof raw !== "string") return undefined;
  const token = raw.trim();
  if (!token) return undefined;
  return token;
}

/**
 * Read {@link resolveInjectedDeviceToken}, then drop the env entry.
 *
 * Desktop `buildEnv` and every `{...process.env}` spawn copy inherit the
 * process environment. Leaving the token there would leak a credential that
 * used to live only in SecretStorage into the agent binary and any command
 * it runs. The in-memory overlay already holds the value.
 */
export function consumeInjectedDeviceToken(opts: {
  isProduction: boolean;
  env: NodeJS.ProcessEnv | Record<string, string | undefined>;
  cloudBuild?: boolean;
}): string | undefined {
  const token = resolveInjectedDeviceToken(opts);
  delete opts.env[RELAY_DEVICE_TOKEN_ENV];
  return token;
}

/**
 * Overlay one SecretStorage key. `undefined` / empty returns `get` unchanged
 * so a production build — whose resolver already returned `undefined` —
 * cannot grow an overlay by accident.
 *
 * The overlay answers the key from memory and never touches the encrypted
 * store, which is what makes a headless Linux runner work: Electron
 * safeStorage is often unavailable there, and a disk write would throw.
 */
export function withInjectedSecret(
  get: (key: string) => PromiseLike<string | undefined>,
  key: string,
  value: string | undefined,
): (key: string) => PromiseLike<string | undefined> {
  if (typeof value !== "string" || !value) return get;
  return (k) => (k === key ? Promise.resolve(value) : get(k));
}

/**
 * A relay URL reduced to what is safe to write into a log: scheme and host.
 *
 * Everything that logs a relay URL goes through this. A base path is accepted
 * by {@link resolveRelayUrl} (a relay can live behind a prefix), so the path may
 * carry something the owner would not want in an output channel or in a pasted
 * terminal dump — and scheme plus host already answers the only question a log
 * line is asked here, which is *which relay is this*.
 */
export function redactRelayUrl(relayUrl: string): string {
  try {
    const u = new URL(String(relayUrl).trim());
    if (u.host) return `${u.protocol}//${u.host}`;
  } catch {
    /* fall through */
  }
  return "(unparseable relay url)";
}

/** ws(s)://relay[/base] + device token -> the uplink endpoint URL. */
export function buildUplinkUrl(relayUrl: string, token: string): string {
  return `${relayUrl.replace(/\/+$/, "")}/uplink?token=${encodeURIComponent(token)}`;
}

/** ws(s)://relay -> http(s)://relay, for the REST link endpoints + browser pages. */
export function httpBaseFromRelayUrl(relayUrl: string): string {
  return relayUrl.replace(/^ws:/i, "http:").replace(/^wss:/i, "https:").replace(/\/+$/, "");
}

/** OS string embedded in the legacy device name ("Windows 11", "macOS", …). */
export function deviceOsLabel(platform: string, release: string): string {
  if (platform === "win32") {
    // Windows 11 reports kernel 10.0.22000+; Windows 10 stays below.
    const build = Number(release.split(".")[2] ?? "0");
    return build >= 22000 ? "Windows 11" : "Windows 10";
  }
  if (platform === "darwin") return "macOS";
  if (platform === "linux") return "Linux";
  return platform;
}

/** "Dell (Windows 11)" — how this machine introduces itself to the relay
 *  (shown on the link-approval page and the portal's device list). Hostname +
 *  a human OS label; the workspace path deliberately stays out of it. */
export function deviceDisplayName(hostname: string, platform: string, release: string): string {
  const os = deviceOsLabel(platform, release);
  return hostname ? `${hostname} (${os})` : os;
}

/** Coarse platform token the relay's richer device rows accept. */
export function devicePlatformCode(platform: string): "win" | "mac" | "linux" | undefined {
  if (platform === "win32") return "win";
  if (platform === "darwin") return "mac";
  if (platform === "linux") return "linux";
  return undefined;
}

/** Client product label for richer device rows. Desktop is never derived
 *  from `appName` — the desktop host's name would otherwise become
 *  "Grok Build Desktop extension". */
export function deviceClientLabel(appName: string, isDesktop: boolean): string {
  if (isDesktop) return "Desktop app";
  if (appName === "Visual Studio Code") return "VS Code extension";
  if (appName === "Cursor") return "Cursor extension";
  if (appName === "Antigravity") return "Antigravity extension";
  const name = String(appName || "").trim();
  return name ? `${name} extension` : "extension";
}

const RELAY_DEVICE_FIELD_MAX = 64;

/** Relay `/api/link/start` optional fields: trim, drop control chars, max 64. */
export function sanitizeRelayDeviceField(value: string): string {
  return String(value).replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, RELAY_DEVICE_FIELD_MAX);
}

export type LinkStartBody = {
  name: string;
  installId: string;
  requirePollSecret: true;
} & RelayClientMeta;

/** Older relays return only the code. */
export type LinkStartResponse = { code: string; pollSecret?: string };
export type LinkPollBody = { code: string; pollSecret?: string };
export type LinkPollResponse =
  | { status: "pending"; stage?: "opened" | "signed_in"; refused?: string }
  | { status: "approved"; token: string; deviceId?: string }
  | { status: "expired" | "unknown" };

/** Same mapped `clientLabel` / `platform` / `osLabel` as link/start — omit empty. */
export function relayClientMeta(input: RelayClientSource): RelayClientMeta {
  // A cloud environment says what it IS and nothing about the box underneath.
  //
  // It genuinely runs the desktop host on Linux, and reporting either fact is
  // worse than useless to the person reading the picker: they cannot act on the
  // operating system of a machine they do not administer, and "desktop app" is
  // actively wrong — nobody installed anything. What they need to know is who
  // runs it, so the whole parenthetical is "by afkpilot.com" and the OS half is
  // omitted rather than blanked.
  if (input.isCloud) {
    return { clientLabel: CLOUD_CLIENT_LABEL, platform: "cloud" };
  }
  const clientLabel = sanitizeRelayDeviceField(deviceClientLabel(input.appName, input.isDesktop));
  const platform = devicePlatformCode(input.platform);
  const osLabel = sanitizeRelayDeviceField(deviceOsLabel(input.platform, input.release));
  return {
    ...(clientLabel ? { clientLabel } : {}),
    ...(platform ? { platform } : {}),
    ...(osLabel ? { osLabel } : {}),
  };
}

/** Older relays omit this progress metadata. */
export function parseLinkPollProgress(raw: unknown): {
  stage: "opened" | "signed_in" | "unknown";
  refusal?: "limit" | "other";
} {
  const body = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const stage = body.stage === "opened" || body.stage === "signed_in" ? body.stage : "unknown";
  // Any other refusal a newer relay names still counts as a refusal.
  const refusal = body.refused === "device-limit" ? "limit"
    : typeof body.refused === "string" && body.refused ? "other" : undefined;
  return { stage, refusal };
}

/** POST `/api/link/start` body. Older relays ignore the poll-secret opt-in
 *  and can still use the legacy "HOST (Windows 11)" name. */
export function buildLinkStartBody(input: {
  hostname: string;
  platform: string;
  release: string;
  installId: string;
  appName: string;
  isDesktop: boolean;
  isCloud?: boolean;
}): LinkStartBody {
  return {
    name: deviceDisplayName(input.hostname, input.platform, input.release),
    installId: input.installId,
    requirePollSecret: true,
    ...relayClientMeta(input),
  };
}

/** The relay refused this socket because it is already holding one for this
 *  device. Mirrors CLOSE_DEVICE_BUSY in the relay's server.ts. */
export const CLOSE_DEVICE_BUSY = 4002;
/** The relay rejected the device credential itself: re-link, never retry.
 *  Mirrors CLOSE_BAD_TOKEN in the relay's server.ts. */
export const CLOSE_BAD_TOKEN = 4001;

export const INITIAL_BACKOFF_MS = 1000;
export const MAX_BACKOFF_MS = 30_000;

/** Reconnect backoff: double up to the cap. */
export function nextBackoffMs(prev: number): number {
  return Math.min(Math.max(prev, INITIAL_BACKOFF_MS) * 2, MAX_BACKOFF_MS);
}

/**
 * Did this connection last long enough to call it healthy?
 *
 * Backoff used to reset when the socket OPENED, which sounds right and is
 * not: it means the delay can only grow while connections FAIL, and never
 * against one that succeeds and then dies — exactly the case it exists to
 * damp. A host whose socket opened and dropped therefore retried once a
 * second for ever, and every attempt costs the relay a database lookup.
 * Production measured 65,792,061 of them against 23,832 for the
 * per-connection ownership query, and sat at 90-95% CPU for a week.
 *
 * KNOWN COST, accepted deliberately. If the delay has already grown to the
 * cap (about five consecutive failures) and the next connection works but is
 * cut short of the bar by a SECOND interruption, the host waits the full 30s
 * instead of a second, and a phone shows the machine offline meanwhile. An
 * independent round raised it; before this change that case retried at once.
 *
 * Kept anyway. Every alternative is worse: resetting on open is the defect
 * itself, a smaller bar is a knob nobody can pick correctly, and resetting on
 * “did some real work” re-admits the storm, since a socket the relay served
 * for half a second did work too. The cost is a bounded wait that heals
 * itself; the alternative was 65 million queries and a week at 95% CPU.
 *
 * The bar is `MAX_BACKOFF_MS` rather than a new constant, and it says
 * something meaningful: a connection that outlived the longest delay we
 * would ever wait was working. Anything shorter is a flap, and a flap must
 * keep the delay it has earned.
 */
export function connectionWasHealthy(connectedMs: number): boolean {
  return connectedMs >= MAX_BACKOFF_MS;
}

/**
 * The relay closes 4002 when another socket is already holding this device.
 *
 * Almost always that other socket is THIS host's previous one, frozen open:
 * the machine suspended, no FIN ever reached the relay, and the close event
 * that would have detached it never fired. The relay now challenges such an
 * incumbent with a ping the moment a second socket claims the device, so the
 * corpse is retired within its probe deadline and the very next attempt gets
 * in. Measured on a real machine, the wait used to be twenty-eight seconds.
 *
 * A refusal is therefore not a flap. `connectionWasHealthy` exists because a
 * socket that OPENS and dies proves nothing, and doubling the delay is what
 * stops it hammering the relay — but 4002 is a definite answer from a relay
 * that is plainly up and plainly working, and it says the thing we are
 * waiting for is measured in seconds. Growing the delay to thirty for that
 * makes the host wait long after the obstacle has gone.
 *
 * It is not free either: every attempt costs the relay a device lookup, which
 * is the exact query that once ran sixty-five million times in a week. So the
 * short retry is BOUNDED, by the only number that means anything here — how
 * long the relay needs to retire the incumbent. Past that the refusal is no
 * longer transient (two windows on one desk genuinely share a device token,
 * and one of them has to lose), and ordinary backoff takes over with whatever
 * delay it had already earned. Nothing resets it.
 *
 * Jittered because every host refused by one relay is refused at once.
 */
export const REFUSAL_SHORT_RETRY_WINDOW_MS = 10_000;
export const REFUSAL_SHORT_RETRY_MIN_MS = 1_000;
export const REFUSAL_SHORT_RETRY_MAX_MS = 2_000;

/**
 * How long to wait after a 4002, given how long this run of refusals has been
 * going. `undefined` means the short window is over: use ordinary backoff.
 */
export function refusalRetryMs(
  refusedForMs: number,
  random: () => number = Math.random,
): number | undefined {
  if (refusedForMs >= REFUSAL_SHORT_RETRY_WINDOW_MS) return undefined;
  const spread = REFUSAL_SHORT_RETRY_MAX_MS - REFUSAL_SHORT_RETRY_MIN_MS;
  return REFUSAL_SHORT_RETRY_MIN_MS + Math.floor(random() * (spread + 1));
}

/**
 * Is this host an AFK Pilot cloud environment?
 *
 * One env var, read in one place, so "am I hosted" is never re-derived from
 * something adjacent like the platform or the relay URL. Both of those have
 * other reasons to be true.
 */
export function isCloudEnvironment(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[CLOUD_ENVIRONMENT_ENV] === "1";
}
