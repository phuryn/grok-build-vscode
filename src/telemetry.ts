import type { RailAction, RailInteraction, RemoteHandoffSource } from "./protocol";
import type { ChatSetupAnswer } from "./chat-setup";
import type { DefaultModeCohort } from "./default-mode-cohort";
import { INTERNAL_PROVIDERS } from "./acp-backend";
import type { AcpProvider } from "./acp-backend";
// Privacy-first, cookieless usage telemetry via Aptabase. `session_start` fires
// on the first real user message; lean remote events count portal opens and the
// first remote message, including conversations that began locally. Only an
// anonymous install id + a low-cardinality
// settings snapshot (mode/model/effort, host kind, feature flags, provider
// connection, voice configured/streaming). No content (prompts, code, paths)
// is ever sent, and the IP is used by Aptabase only to derive country, then
// discarded. The whole
// thing is gated on VS Code's global telemetry setting + `grok.telemetry.enabled`.
//
// This module is pure + fire-and-forget: the builders have no I/O (unit-tested),
// and `postEvent` never throws or blocks the caller. Every event's sanitizer
// uses the same value gates and its own closed key allowlist — unknown keys and
// path-like / free-text values are dropped.
import * as https from "node:https";

// Aptabase ingestion app keys (region-prefixed write-only keys meant to ship in
// the client, not secrets). Two projects keep test traffic out of the real
// analytics: the **extension always reports to PROD** (dev host, local install,
// and the published Marketplace build alike); the **DEV** key is used only by the
// `telemetry:probe` script / tests, so probe traffic lands in a separate project.
export const APTABASE_APP_KEY_PROD = "A-EU-2294571902";
export const APTABASE_APP_KEY_DEV = "A-EU-5074036690";

/** The label Aptabase shows as the SDK that sent the event. */
export const TELEMETRY_SDK = "grok-vscode-phuryn";

/** The publisher.name id of the official build. The Aptabase app key is a
 *  write-only client key that necessarily ships in the vsix, so a fork that
 *  rebuilds carries it too — but a fork can only be *published* under its own
 *  publisher, so its `context.extension.id` differs. Gating telemetry on this id
 *  keeps forks' usage out of the official project (they simply never send). */
export const OFFICIAL_EXTENSION_ID = "PawelHuryn.grok-vscode-phuryn";

export interface SystemProps {
  appVersion: string;
  osName: string;
  osVersion: string;
  locale: string;
  isDebug: boolean;
}

export type TelemetryHostKind = "desktop" | "vscode" | "sprite";
export type TelemetryAppPurpose = "knowledge" | "coding";
export type TelemetryMode = "agent" | "plan" | "yolo";
export type TelemetryEffort = "" | "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max" | "ultra";
export type TelemetrySessionOrigin = "local" | "remote";
export type TelemetryClientDevice = "desktop" | "mobile";
export type InteractionDevice = "desk" | "desktop_browser" | "mobile";
export type RailSurface = "vscode" | "chat";
export type TelemetryProvider = AcpProvider;

export interface SessionStartProps {
  /** Anonymous, per-install GUID — a property like model/effort, not an identity. */
  installId: string;
  mode: string;
  model: string;
  effort: string;
  /** Webview-only configuration, so we can see which defaults people keep.
   *  Values only, no content. Disclosed in docs/privacy.md. */
  showThinking: boolean;
  expandToolDetails: boolean;
  steerByDefault: boolean;
  /** Effective local VS Code chat zoom, as a displayed percentage. */
  chatFontScale: number;
  readRepliesAloud: boolean;
  soundNotifications: boolean;
  sessionOrigin: TelemetrySessionOrigin;
  clientDevice: TelemetryClientDevice;
  /** Cloud hosts are `sprite`, including those running the desktop binary.
   *  Off-cloud: the desktop app is `desktop`; editor hosts are `vscode`. */
  hostKind: TelemetryHostKind;
  appPurpose: TelemetryAppPurpose;
  /** Omitted (undefined) when no snapshot exists for the session's cwd. */
  voiceConfigured?: boolean;
  voiceStreaming: boolean;
  /** True when a language code is set. The code itself is free text, so it is
   *  never sent — see `grok.voiceLanguage`. */
  voiceLanguageSet: boolean;
  /** Omitted (undefined) until the first providerState refresh. */
  grokConnected?: boolean;
  codexConnected?: boolean;
  claudeConnected?: boolean;
  /** The CLI this session is running on, as of the first user message.
   *  Independent of the *Connected flags (those are availability). */
  provider?: TelemetryProvider;
  /** Count of connected Tier-1 MCP connectors (0–10). Not the id list. */
  connectorCount?: number;
  /** Whether this session was started inside an isolated git worktree. */
  worktree?: boolean;
  where: "project" | "worktree";
  /** Another conversation in the same workspace folder is mid-turn. */
  workspaceTurnInFlight?: boolean;
  /** Whether this machine already had an anonymous install id stored — a
   *  returning install versus this session also creating the id. */
  returningInstall?: boolean;
  /** Browser-owned AFK Pilot preferences. Omitted until a remote reports them. */
  remoteFontScale?: number;
  remoteReadRepliesAloud?: boolean;
  /** Host application name (`vscode.env.appName`). Shape-validated product
   *  names only — omitted when the host doesn't report one or the string
   *  fails the length / character / path checks. Vocabulary is not allowlisted. */
  host?: string;
}

export interface AptabaseEvent {
  timestamp: string;
  sessionId: string;
  eventName: string;
  systemProps: Record<string, unknown>;
  props: Record<string, string | number | boolean>;
}

export interface RemotePortalOpenedProps extends Pick<SessionStartProps, "installId" | "hostKind"> {
  withHint: boolean;
  source?: RemoteHandoffSource;
}

export interface SessionRemoteStartedProps extends Pick<SessionStartProps, "installId" | "hostKind" | "clientDevice"> {
  /** Omitted when the conversation's first message predates this live Session. */
  sessionOrigin?: TelemetrySessionOrigin;
  provider: TelemetryProvider;
}

type InstallEventProps = Pick<SessionStartProps, "installId" | "hostKind">;
export type ActivationEventName = "activation_panel_opened" | "activation_agent_connected" | "activation_first_message_sent";
export type RemoteLinkOutcome = "completed" | "cancelled" | "expired" | "failed" | "refused";
export type RemoteLinkStage = "none" | "opened" | "signed_in" | "unknown";
export type RemoteLinkRefusal = "limit" | "other";
export type RemoteLinkFeedbackReason = "phone_not_with_me" | "no_account" | "didnt_work" | "just_looking" | "dismissed";
export interface RemoteLinkEnd {
  outcome: RemoteLinkOutcome;
  stage: RemoteLinkStage;
  refusal?: RemoteLinkRefusal;
}

export const TELEMETRY_SESSION_INACTIVITY_MS = 60 * 60 * 1000;

export interface TelemetrySession {
  id: string;
  lastEventAt: number;
}

/** The host owns this state; time and id generation are supplied, never read here. */
export function nextTelemetrySession(
  previous: TelemetrySession | undefined,
  now: number,
  createId: () => string,
): TelemetrySession {
  return {
    id: !previous || now - previous.lastEventAt > TELEMETRY_SESSION_INACTIVITY_MS
      ? createId()
      : previous.id,
    lastEventAt: now,
  };
}

export type SessionStartPropKey = (typeof SESSION_START_ALLOWED_KEYS)[number];

/** Closed key set the builder will emit. Extra keys on the input are dropped. */
export const SESSION_START_ALLOWED_KEYS = [
  "installId",
  "mode",
  "model",
  "effort",
  "showThinking",
  "expandToolDetails",
  "steerByDefault",
  "chatFontScale",
  "readRepliesAloud",
  "soundNotifications",
  "sessionOrigin",
  "clientDevice",
  "remoteFontScale",
  "remoteReadRepliesAloud",
  "host",
  "hostKind",
  "appPurpose",
  "voiceConfigured",
  "voiceStreaming",
  "voiceLanguageSet",
  "grokConnected",
  "codexConnected",
  "claudeConnected",
  "provider",
  "connectorCount",
  "worktree",
  "where",
  "workspaceTurnInFlight",
  "returningInstall",
] as const;

export const REMOTE_PORTAL_OPENED_ALLOWED_KEYS = ["installId", "hostKind", "withHint", "source"] as const;
export const SESSION_REMOTE_STARTED_ALLOWED_KEYS = [
  "installId", "hostKind", "clientDevice", "sessionOrigin", "provider",
] as const;

const ALLOWED_MODES = new Set<string>(["agent", "plan", "yolo", "onRequest", "denyUnmatched", "autoReview", "acceptEdits"]);
const ALLOWED_EFFORTS = new Set<string>(["", "off", "none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"]);
const ALLOWED_ORIGINS = new Set<string>(["local", "remote"]);
const ALLOWED_DEVICES = new Set<string>(["desktop", "mobile"]);
const ALLOWED_HOST_KINDS = new Set<string>(["desktop", "vscode", "sprite"]);
const ALLOWED_PURPOSES = new Set<string>(["knowledge", "coding"]);
const ALLOWED_SESSION_LOCATIONS = new Set<string>(["project", "worktree"]);
const ALLOWED_PROVIDERS = new Set<string>(INTERNAL_PROVIDERS);
const ALLOWED_LINK_OUTCOMES = new Set<string>(["completed", "cancelled", "expired", "failed", "refused"]);
const ALLOWED_LINK_STAGES = new Set<string>(["none", "opened", "signed_in", "unknown"]);
const ALLOWED_LINK_REFUSALS = new Set<string>(["limit", "other"]);
const ALLOWED_LINK_FEEDBACK_REASONS = new Set<string>(["phone_not_with_me", "no_account", "didnt_work", "just_looking", "dismissed"]);

const INSTALL_ID_RE = /^[A-Za-z0-9._-]{1,80}$/;
/** Picker / CLI model ids: `grok-build`, `grok-4.5`, `gpt-5.6-sol`. Empty = CLI default. */
const MODEL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/;
/** IDE product names (`vscode.env.appName`): letters, digits, spaces, hyphens,
 *  underscores. Same 64-char cap as `model`. Silent about vocabulary. */
const HOST_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,63}$/;

const PATH_LIKE_RE = /[\\/]|^[A-Za-z]:|\.\./;

/**
 * True when a string looks like a filesystem path, URI, or an over-long value.
 * Per-field character classes (`MODEL_ID_RE`, `HOST_NAME_RE`, `pickEnum`) are
 * what constrain vocabulary; this gate does not.
 */
export function telemetryStringLooksSensitive(value: string): boolean {
  if (!value) return false;
  if (PATH_LIKE_RE.test(value)) return true;
  if (value.length > 80) return true;
  return false;
}

function isSafeInstallId(value: string): boolean {
  return INSTALL_ID_RE.test(value) && !telemetryStringLooksSensitive(value);
}

function isSafeModelId(value: string): boolean {
  if (value === "") return true;
  return MODEL_ID_RE.test(value) && !telemetryStringLooksSensitive(value);
}

function isSafeHost(value: string): boolean {
  if (value !== value.trim()) return false;
  return HOST_NAME_RE.test(value) && !telemetryStringLooksSensitive(value);
}

function pickEnum(value: unknown, allowed: Set<string>): string | undefined {
  if (typeof value !== "string") return undefined;
  if (!allowed.has(value)) return undefined;
  if (telemetryStringLooksSensitive(value)) return undefined;
  return value;
}

function pickBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function pickBoundedInt(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const n = Math.round(value);
  if (n < min || n > max) return undefined;
  return n;
}

/**
 * Allowlist + type/enum/path gate for `session_start` props. Unknown keys,
 * wrong types, out-of-range numbers, and path-like / free-text strings are
 * dropped. The builder never copies input through.
 */
export function sanitizeSessionStartProps(raw: unknown): Record<string, string | number | boolean> {
  return sanitizeTelemetryProps(raw, SESSION_START_ALLOWED_KEYS);
}

export function sanitizeRemotePortalOpenedProps(raw: unknown): Record<string, string | number | boolean> {
  return sanitizeTelemetryProps(raw, REMOTE_PORTAL_OPENED_ALLOWED_KEYS);
}

export function sanitizeSessionRemoteStartedProps(raw: unknown): Record<string, string | number | boolean> {
  return sanitizeTelemetryProps(raw, SESSION_REMOTE_STARTED_ALLOWED_KEYS);
}

function sanitizeTelemetryProps(raw: unknown, allowedKeys: readonly string[]): Record<string, string | number | boolean> {
  const src = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const picked: Record<string, string | number | boolean> = {};

  const installId = typeof src.installId === "string" && isSafeInstallId(src.installId)
    ? src.installId
    : undefined;
  if (installId !== undefined) picked.installId = installId;

  const mode = pickEnum(src.mode, ALLOWED_MODES);
  if (mode !== undefined) picked.mode = mode;

  if (typeof src.model === "string" && isSafeModelId(src.model)) picked.model = src.model;

  const effort = pickEnum(src.effort, ALLOWED_EFFORTS);
  if (effort !== undefined) picked.effort = effort;

  const showThinking = pickBoolean(src.showThinking);
  if (showThinking !== undefined) picked.showThinking = showThinking;
  const expandToolDetails = pickBoolean(src.expandToolDetails);
  if (expandToolDetails !== undefined) picked.expandToolDetails = expandToolDetails;
  const steerByDefault = pickBoolean(src.steerByDefault);
  if (steerByDefault !== undefined) picked.steerByDefault = steerByDefault;

  const chatFontScale = pickBoundedInt(src.chatFontScale, 60, 300);
  if (chatFontScale !== undefined) picked.chatFontScale = chatFontScale;

  const readRepliesAloud = pickBoolean(src.readRepliesAloud);
  if (readRepliesAloud !== undefined) picked.readRepliesAloud = readRepliesAloud;
  const soundNotifications = pickBoolean(src.soundNotifications);
  if (soundNotifications !== undefined) picked.soundNotifications = soundNotifications;

  const sessionOrigin = pickEnum(src.sessionOrigin, ALLOWED_ORIGINS);
  if (sessionOrigin !== undefined) picked.sessionOrigin = sessionOrigin;
  const clientDevice = pickEnum(src.clientDevice, ALLOWED_DEVICES);
  if (clientDevice !== undefined) picked.clientDevice = clientDevice;

  const remoteFontScale = pickBoundedInt(src.remoteFontScale, 80, 160);
  if (remoteFontScale !== undefined) picked.remoteFontScale = remoteFontScale;
  const remoteReadRepliesAloud = pickBoolean(src.remoteReadRepliesAloud);
  if (remoteReadRepliesAloud !== undefined) picked.remoteReadRepliesAloud = remoteReadRepliesAloud;

  if (typeof src.host === "string" && isSafeHost(src.host)) picked.host = src.host;

  const hostKind = pickEnum(src.hostKind, ALLOWED_HOST_KINDS);
  if (hostKind !== undefined) picked.hostKind = hostKind;
  const appPurpose = pickEnum(src.appPurpose, ALLOWED_PURPOSES);
  if (appPurpose !== undefined) picked.appPurpose = appPurpose;

  const voiceConfigured = pickBoolean(src.voiceConfigured);
  if (voiceConfigured !== undefined) picked.voiceConfigured = voiceConfigured;
  const voiceStreaming = pickBoolean(src.voiceStreaming);
  if (voiceStreaming !== undefined) picked.voiceStreaming = voiceStreaming;
  const voiceLanguageSet = pickBoolean(src.voiceLanguageSet);
  if (voiceLanguageSet !== undefined) picked.voiceLanguageSet = voiceLanguageSet;

  const grokConnected = pickBoolean(src.grokConnected);
  if (grokConnected !== undefined) picked.grokConnected = grokConnected;
  const codexConnected = pickBoolean(src.codexConnected);
  if (codexConnected !== undefined) picked.codexConnected = codexConnected;
  const claudeConnected = pickBoolean(src.claudeConnected);
  if (claudeConnected !== undefined) picked.claudeConnected = claudeConnected;

  const provider = pickEnum(src.provider, ALLOWED_PROVIDERS);
  if (provider !== undefined) picked.provider = provider;

  const connectorCount = pickBoundedInt(src.connectorCount, 0, 10);
  if (connectorCount !== undefined) picked.connectorCount = connectorCount;

  const worktree = pickBoolean(src.worktree);
  if (worktree !== undefined) picked.worktree = worktree;
  const where = pickEnum(src.where, ALLOWED_SESSION_LOCATIONS);
  if (where !== undefined) picked.where = where;
  const workspaceTurnInFlight = pickBoolean(src.workspaceTurnInFlight);
  if (workspaceTurnInFlight !== undefined) picked.workspaceTurnInFlight = workspaceTurnInFlight;
  const returningInstall = pickBoolean(src.returningInstall);
  if (returningInstall !== undefined) picked.returningInstall = returningInstall;

  const withHint = pickBoolean(src.withHint);
  if (withHint !== undefined) picked.withHint = withHint;
  const source = pickEnum(src.source, new Set(["topbar", "rail", "projects", "settings", "palette"]));
  if (source !== undefined) picked.source = source;
  const linked = pickBoolean(src.linked);
  if (linked !== undefined) picked.linked = linked;

  const outcome = pickEnum(src.outcome, ALLOWED_LINK_OUTCOMES);
  if (outcome !== undefined) picked.outcome = outcome;
  const stage = pickEnum(src.stage, ALLOWED_LINK_STAGES);
  if (stage !== undefined) picked.stage = stage;
  const refusal = outcome === "refused" ? pickEnum(src.refusal, ALLOWED_LINK_REFUSALS) : undefined;
  if (refusal !== undefined) picked.refusal = refusal;
  const reason = pickEnum(src.reason, ALLOWED_LINK_FEEDBACK_REASONS);
  if (reason !== undefined) picked.reason = reason;

  // The allowlist is the only way a key can leave. A picker for an unlisted
  // name writes into `picked` and is dropped here.
  const out: Record<string, string | number | boolean> = {};
  for (const key of allowedKeys) {
    if (Object.prototype.hasOwnProperty.call(picked, key)) out[key] = picked[key];
  }
  return out;
}

/**
 * Base URL for the Aptabase ingest API, derived from the app key's region prefix
 * (`A-EU-…` / `A-US-…`). Returns undefined for `A-DEV-…` / malformed keys (self-
 * hosted needs an explicit host we don't support here), which disables sending.
 */
export function aptabaseHost(appKey: string): string | undefined {
  const region = appKey.split("-")[1];
  if (region === "EU") return "https://eu.aptabase.com";
  if (region === "US") return "https://us.aptabase.com";
  return undefined;
}

/** Map a Node `process.platform` to a human OS name for `systemProps.osName`. */
export function osNameFromPlatform(platform: string): string {
  if (platform === "darwin") return "macOS";
  if (platform === "win32") return "Windows";
  if (platform === "linux") return "Linux";
  return platform;
}

/** Telemetry sends only when ALL gates allow: VS Code's global setting, our own
 *  opt-out, AND this being the official build (so a republished fork never reports
 *  into the official project — see OFFICIAL_EXTENSION_ID). Default-on for the first
 *  two, but the global setting always wins. */
export function shouldSendTelemetry(
  globalEnabled: boolean,
  settingEnabled: boolean,
  isOfficialBuild: boolean,
): boolean {
  return globalEnabled && settingEnabled && isOfficialBuild;
}

/** Classify the surface that sent a session's first message. Local VS Code is
 * always desktop; AFK Pilot uses its coarse-pointer/hover touch signal. */
export function sessionStartSurface(
  origin: TelemetrySessionOrigin,
  remoteUsesTouch?: boolean,
): Pick<SessionStartProps, "sessionOrigin" | "clientDevice"> {
  return {
    sessionOrigin: origin,
    clientDevice: origin === "remote" && remoteUsesTouch ? "mobile" : "desktop",
  };
}

/** Cloud takes precedence: sprites run the desktop binary too. */
export function sessionStartHostKind(isDesktopHost: boolean, isCloudHost = false): TelemetryHostKind {
  if (isCloudHost) return "sprite";
  return isDesktopHost ? "desktop" : "vscode";
}

/** Build the Aptabase `session_start` event body. Pure — no clock, no network;
 *  the caller supplies `sessionId` + `timestamp` so it's deterministic in tests. */
export function buildSessionStartEvent(
  props: SessionStartProps,
  sys: SystemProps,
  sessionId: string,
  timestamp: string,
): AptabaseEvent {
  return buildEvent("session_start", sanitizeSessionStartProps(props), sys, sessionId, timestamp);
}

export function buildRemotePortalOpenedEvent(
  props: RemotePortalOpenedProps,
  sys: SystemProps,
  sessionId: string,
  timestamp: string,
): AptabaseEvent {
  return buildEvent("remote_portal_opened", sanitizeRemotePortalOpenedProps(props), sys, sessionId, timestamp);
}

/** Fixed event/field vocabulary: no conversation coordinates, title, or link. */
export function buildRemoteHandoffEvent(
  name: "remote_handoff_shown" | "remote_link_started" | "remote_link_completed",
  props: Pick<RemotePortalOpenedProps, "installId" | "hostKind" | "source"> & { linked?: boolean },
  sys: SystemProps, sessionId: string, timestamp: string,
): AptabaseEvent {
  const keys = name === "remote_handoff_shown" ? ["installId", "hostKind", "source", "linked"]
    : name === "remote_link_started" ? ["installId", "hostKind", "source"] : ["installId", "hostKind"];
  return buildEvent(name, sanitizeTelemetryProps(props, keys), sys, sessionId, timestamp);
}

export function buildSessionRemoteStartedEvent(
  props: SessionRemoteStartedProps,
  sys: SystemProps,
  sessionId: string,
  timestamp: string,
): AptabaseEvent {
  return buildEvent("session_remote_started", sanitizeSessionRemoteStartedProps(props), sys, sessionId, timestamp);
}

export function buildActivationEvent(
  name: ActivationEventName,
  props: InstallEventProps & { provider?: TelemetryProvider },
  sys: SystemProps, sessionId: string, timestamp: string,
): AptabaseEvent {
  const keys = name === "activation_agent_connected" ? ["installId", "hostKind", "provider"] : ["installId", "hostKind"];
  return buildEvent(name, sanitizeTelemetryProps(props, keys), sys, sessionId, timestamp);
}

export function buildAppPurposeChangedEvent(
  props: InstallEventProps & { appPurpose: TelemetryAppPurpose },
  sys: SystemProps, sessionId: string, timestamp: string,
): AptabaseEvent {
  return buildEvent("app_purpose_changed", sanitizeTelemetryProps(props, ["installId", "hostKind", "appPurpose"]), sys, sessionId, timestamp);
}

const CHAT_SETUP_REASONS = new Set(["done", "sent"]);
const CHAT_SETUP_PURPOSES = new Set(["knowledge", "coding", "worktrees"]);
const CHAT_SETUP_DETAILS = new Set(["summary", "everything"]);
const INSTALL_COHORTS = new Set(["new", "existing"]);
const INTERACTION_DEVICES = new Set(["desk", "desktop_browser", "mobile"]);
const RAIL_VIEWS = new Set(["recent", "projects"]);
const RAIL_SURFACES = new Set(["vscode", "chat"]);
const RAIL_ACTIONS = new Set(["open", "new"]);
const CHAT_SETUP_DEFERRED_OUTCOMES = new Set(["skipped", "held"]);

type ChatSetupEventProps = InstallEventProps & { installCohort?: DefaultModeCohort; clientDevice?: InteractionDevice };

function chatSetupEventProps(props: ChatSetupEventProps): AptabaseEvent["props"] {
  const picked = sanitizeTelemetryProps(props, ["installId", "hostKind"]);
  const installCohort = pickEnum(props.installCohort, INSTALL_COHORTS);
  const clientDevice = pickEnum(props.clientDevice, INTERACTION_DEVICES);
  if (installCohort !== undefined) picked.installCohort = installCohort;
  if (clientDevice !== undefined) picked.clientDevice = clientDevice;
  return picked;
}

export function buildRailInteractionEvent(
  props: InstallEventProps & RailInteraction & { railSurface: RailSurface; action: RailAction; clientDevice: InteractionDevice },
  sys: SystemProps, sessionId: string, timestamp: string,
): AptabaseEvent {
  const picked = sanitizeTelemetryProps(props, ["installId", "hostKind"]);
  const clientDevice = pickEnum(props.clientDevice, INTERACTION_DEVICES);
  const railSurface = pickEnum(props.railSurface, RAIL_SURFACES);
  const view = pickEnum(props.view, RAIL_VIEWS);
  const action = pickEnum(props.action, RAIL_ACTIONS);
  if (clientDevice !== undefined) picked.clientDevice = clientDevice;
  if (railSurface !== undefined) picked.railSurface = railSurface;
  if (view !== undefined) picked.view = view;
  if (action !== undefined) picked.action = action;
  if (props.view === "recent" && typeof props.recentFiltered === "boolean") picked.recentFiltered = props.recentFiltered;
  return buildEvent("rail_interaction", picked, sys, sessionId, timestamp);
}

export function buildChatSetupShownEvent(
  props: ChatSetupEventProps & { firstShowing: boolean },
  sys: SystemProps, sessionId: string, timestamp: string,
): AptabaseEvent {
  const picked = chatSetupEventProps(props);
  if (typeof props.firstShowing === "boolean") picked.firstShowing = props.firstShowing;
  return buildEvent("chat_setup_shown", picked, sys, sessionId, timestamp);
}

export function buildChatSetupDeferredEvent(
  props: ChatSetupEventProps & { outcome: "skipped" | "held" },
  sys: SystemProps, sessionId: string, timestamp: string,
): AptabaseEvent {
  const picked = chatSetupEventProps(props);
  const outcome = pickEnum(props.outcome, CHAT_SETUP_DEFERRED_OUTCOMES);
  if (outcome !== undefined) picked.outcome = outcome;
  return buildEvent("chat_setup_deferred", picked, sys, sessionId, timestamp);
}

export function buildChatSetupCompletedEvent(
  props: ChatSetupEventProps & ChatSetupAnswer,
  sys: SystemProps, sessionId: string, timestamp: string,
): AptabaseEvent {
  const picked = chatSetupEventProps(props);
  const reason = pickEnum(props.reason, CHAT_SETUP_REASONS);
  const purpose = pickEnum(props.purpose, CHAT_SETUP_PURPOSES);
  const detail = pickEnum(props.detail, CHAT_SETUP_DETAILS);
  if (reason !== undefined) picked.reason = reason;
  if (purpose !== undefined) picked.purpose = purpose;
  if (detail !== undefined) picked.detail = detail;
  if (typeof props.purposeChanged === "boolean") picked.purposeChanged = props.purposeChanged;
  if (typeof props.detailChanged === "boolean") picked.detailChanged = props.detailChanged;
  return buildEvent("chat_setup_completed", picked, sys, sessionId, timestamp);
}

export function buildRemoteLinkEndedEvent(
  props: InstallEventProps & RemoteLinkEnd,
  sys: SystemProps, sessionId: string, timestamp: string,
): AptabaseEvent {
  return buildEvent("remote_link_ended", sanitizeTelemetryProps(props, ["installId", "hostKind", "outcome", "stage", "refusal"]), sys, sessionId, timestamp);
}

export function buildRemoteLinkFeedbackEvent(
  props: InstallEventProps & { reason: RemoteLinkFeedbackReason },
  sys: SystemProps, sessionId: string, timestamp: string,
): AptabaseEvent {
  return buildEvent("remote_link_feedback", sanitizeTelemetryProps(props, ["installId", "hostKind", "reason"]), sys, sessionId, timestamp);
}

function buildEvent(
  eventName: string,
  props: AptabaseEvent["props"],
  sys: SystemProps,
  sessionId: string,
  timestamp: string,
): AptabaseEvent {
  return {
    timestamp,
    sessionId,
    eventName,
    systemProps: {
      isDebug: sys.isDebug,
      locale: sys.locale,
      osName: sys.osName,
      osVersion: sys.osVersion,
      appVersion: sys.appVersion,
      sdkVersion: `${TELEMETRY_SDK}@${sys.appVersion}`,
    },
    props,
  };
}

/**
 * Fire-and-forget POST of an event to Aptabase. Never throws, never blocks — any
 * failure (offline, DNS, 4xx) is swallowed (optionally logged). A no-op if the
 * app key has no resolvable region host.
 */
export function postEvent(appKey: string, event: AptabaseEvent, log?: (msg: string) => void): void {
  const host = aptabaseHost(appKey);
  if (!host) return;
  try {
    const body = JSON.stringify(event);
    const url = new URL(`${host}/api/v0/event`);
    const req = https.request(
      url,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "App-Key": appKey,
          "Content-Length": Buffer.byteLength(body),
        },
      },
      (res) => res.resume(), // drain so the socket can close
    );
    req.on("error", (e) => log?.(`[telemetry] ${e.message}`));
    req.write(body);
    req.end();
  } catch (e) {
    log?.(`[telemetry] ${(e as Error).message}`);
  }
}
