// Pure policies for remembered mode (#25) and provider-scoped effort (#151),
// kept out of sidebar.ts so they can be tested without vscode/spawn.

import type { ConfigTarget } from "./host";
import type { DefaultModeCohort } from "./default-mode-cohort";

export type MuseModeId = "agent" | "yolo" | "onRequest" | "denyUnmatched" | "autoReview";
export type MuseDefaultMode = Exclude<MuseModeId, "denyUnmatched">;
/** `auto` is a provider's own Auto mode, offered only where one exists. */
export type ModeId = MuseModeId | "plan" | "auto" | "askApproval" | "acceptEdits";
export const MUSE_MODE_PREF_KEY = "grok.defaultMuseMode";
export const CODEX_ASK_APPROVAL_PREF_KEY = "grok.codexAskApproval";
export const CODEX_MODE_WAITS_FOR_PLAN = "Answer the plan first. Codex implements it with the access it had when planning began. To implement it with approvals, choose No on the plan, switch modes, then ask Codex to implement the plan.";
export const MUSE_CLOUD_ON_REQUEST_UNAVAILABLE = "Muse On request is unavailable on cloud machines. Open this conversation on a desktop to change its mode, or start a new cloud conversation in Prompt unmatched.";
export const MUSE_WINDOWS_ON_REQUEST_UNAVAILABLE = "Muse On request is unavailable on Windows because Muse's shell sandbox cannot run there. Use Prompt unmatched or Allow all.";
export type MuseSandboxUnavailable = "cloud" | "windows" | undefined;
export function museSandboxUnavailable(isCloud: boolean, platform: NodeJS.Platform = process.platform): MuseSandboxUnavailable {
  return isCloud ? "cloud" : platform === "win32" ? "windows" : undefined;
}
export function museOnRequestUnavailable(reason: Exclude<MuseSandboxUnavailable, undefined>): string {
  return reason === "cloud" ? MUSE_CLOUD_ON_REQUEST_UNAVAILABLE : MUSE_WINDOWS_ON_REQUEST_UNAVAILABLE;
}

/** A remembered choice wins, followed by an available reviewer and the install cohort. */
export function resolvedDefaultMode(provider: string, remembered: string | undefined,
  cohort: DefaultModeCohort = "existing", reviewer?: "auto" | "autoReview"): string {
  if (remembered) return remembered;
  if (reviewer) return reviewer;
  if (provider === "claude") return "auto";
  return cohort === "new" && ["grok", "agy", "muse"].includes(provider) ? "yolo" : "agent";
}
export const MUSE_ON_REQUEST_UNAVAILABLE = "On request requires the shell sandbox. Switch to Prompt unmatched, enable Shell sandbox in Settings → Providers → Muse Code, then start a new conversation.";
export const MUSE_AUTO_REVIEW_LOCKED = "Start a new chat to change approval mode.";
export const MUSE_AUTO_REVIEW_NEW_CHAT = "Choose Auto-review before sending the first message in a new chat.";

export function isMuseModeId(value: unknown): value is MuseModeId {
  return value === "agent" || value === "yolo" || value === "onRequest" || value === "denyUnmatched" || value === "autoReview";
}

export function isMuseDefaultMode(value: unknown): value is MuseDefaultMode {
  return isMuseModeId(value) && value !== "denyUnmatched";
}

export function isModeId(value: unknown): value is ModeId {
  return value === "plan" || value === "auto" || value === "askApproval" || value === "acceptEdits" || isMuseModeId(value);
}

/**
 * The providers with a native Auto mode, where the agent itself decides which
 * actions are safe and asks about the rest. Claude Code's `auto` ("Claude
 * handles permission decisions") is the only unambiguous one: Codex's choices
 * are its auto-review mode (already its default, `agent`) and the classic Auto
 * preset. Muse's Auto-review is a separate permission profile.
 */
export function hasNativeAutoMode(provider: string): boolean {
  return provider === "claude";
}

/**
 * Whether a brand-new session starts in the provider's native Auto: it has
 * one, nothing else was chosen (an unset `grok.defaultMode`) or Auto was, and
 * this is not a resume.
 */
export function startsInNativeAuto(provider: string, defaultMode: string | undefined, isResume: boolean): boolean {
  return hasNativeAutoMode(provider) && !isResume && (!defaultMode || defaultMode === "auto");
}

export interface MuseSettings {
  shellSandbox: boolean;
  sandboxNetwork: "proxy-only" | "restricted" | "enabled";
  trustWorkspaces: boolean;
}

/** A conversation's current mode and process preferences. Trust is refreshed at each launch. */
export interface MusePosture extends MuseSettings {
  mode: MuseModeId;
  /** Explicit Auto-review selection. Muse can also use this profile under a legacy mode. */
  autoReview?: true;
}

export function museShellSandboxEnabled(posture: MusePosture, sandboxUnavailable = false): boolean {
  return !sandboxUnavailable && (posture.mode === "onRequest" || posture.mode === "autoReview"
    || (posture.mode !== "yolo" && posture.shellSandbox));
}

export function musePosture(defaultMode: string | undefined, isResume: boolean,
  saved: MusePosture | undefined, settings: MuseSettings, sandboxUnavailable?: MuseSandboxUnavailable): MusePosture {
  // Trust follows the current host setting. Unknown histories use conservative
  // sandbox defaults until Muse replays.
  const { trustWorkspaces } = settings;
  if (isResume) return saved
    ? { ...saved, trustWorkspaces, mode: saved.autoReview ? "autoReview" : saved.mode === "denyUnmatched" ? "agent" : saved.mode }
    : { mode: "agent", shellSandbox: true, sandboxNetwork: "proxy-only", trustWorkspaces };
  return { ...settings, mode: isMuseDefaultMode(defaultMode)
    && !(sandboxUnavailable && defaultMode === "onRequest") ? defaultMode : "agent" };
}

export function museDefaultModes(sandboxUnavailable: boolean, autoReview: boolean): MuseDefaultMode[] {
  const modes: MuseDefaultMode[] = sandboxUnavailable ? ["yolo", "agent"] : ["yolo", "agent", "onRequest"];
  if (autoReview) modes.push("autoReview");
  return modes;
}

export function resolvedMuseDefaultMode(remembered: string | undefined, cohort: DefaultModeCohort,
  sandboxUnavailable: MuseSandboxUnavailable, autoReview: boolean): MuseDefaultMode {
  if (remembered === "autoReview" && !autoReview) return "agent";
  const mode = resolvedDefaultMode("muse", remembered, cohort, sandboxUnavailable && autoReview ? "autoReview" : undefined);
  return isMuseDefaultMode(mode) && !(sandboxUnavailable && mode === "onRequest") ? mode : "agent";
}

export function resolvedAgyDefaultMode(remembered: string | undefined, own: ModeId | undefined,
  cohort: DefaultModeCohort, google: boolean, offered?: readonly string[]): "agent" | "auto" | "acceptEdits" | "yolo" {
  const hasAuto = google && (!offered || offered.includes("auto"));
  const mode = resolvedDefaultMode("agy", remembered, cohort, hasAuto ? "auto" : undefined);
  if (mode === "auto") return hasAuto ? "auto" : "agent";
  // Keep the shared Auto accept preference's existing mapping to native Auto.
  if (mode === "yolo" && hasAuto && own !== "yolo") return "auto";
  return (mode === "yolo" || mode === "acceptEdits") && (!offered || offered.includes(mode)) ? mode : "agent";
}

export function usesClientAutoAccept(provider: string): boolean {
  return provider !== "muse";
}

/**
 * The mode value to persist for a user's mode switch, or `null` to leave the
 * shared preference unchanged. Plan is transient (#25); Muse-only modes belong
 * in MUSE_MODE_PREF_KEY, never in the shared grok.defaultMode enum.
 */
export function modeToRemember(modeId: ModeId): "agent" | "yolo" | "auto" | null {
  return modeId === "agent" || modeId === "yolo" || modeId === "auto" ? modeId : null;
}

/**
 * Each agent's own last picked mode, for its new chats: `{provider: modeId}`.
 * One agent's pick never changes another's; the shared `grok.defaultMode`
 * stays the default for an agent never picked. Plan is never kept.
 */
export const MODE_PREFS_KEY = "grok.defaultModeByProvider";
export type ModePrefs = Partial<Record<string, ModeId>>;

export function rememberedMode(prefs: ModePrefs | undefined, provider: string): ModeId | undefined {
  const mode = prefs?.[provider];
  return isModeId(mode) && mode !== "plan" ? mode : undefined;
}

export function withRememberedMode(prefs: ModePrefs | undefined, provider: string, modeId: ModeId): ModePrefs {
  return { ...prefs, [provider]: modeId };
}

/**
 * Whether a brand-new session should start in Auto accept (YOLO), given the
 * remembered `grok.defaultMode` and whether this start is a resume. Resumed
 * sessions are verdict-driven (plan-restore decides), so they never pre-apply
 * the remembered mode.
 */
export function startsInYolo(defaultMode: string | undefined, isResume: boolean): boolean {
  return !isResume && defaultMode === "yolo";
}

/** Modes this session's picker offers. */
export function sessionModes(provider: string, sandboxUnavailable = false): ModeId[] {
  // Deny unmatched stalls Muse's end-of-turn reminder agent; see research/muse-modes.md.
  if (provider === "muse") return museDefaultModes(sandboxUnavailable, false);
  if (hasNativeAutoMode(provider)) return ["agent", "auto", "plan", "yolo"];
  if (provider === "codex") return ["agent", "askApproval", "plan", "yolo"];
  return provider === "agy" || provider === "deepseek"
    ? ["agent", "yolo"]
    : ["agent", "plan", "yolo"];
}

export const EFFORT_PREFS_KEY = "grok.defaultEffortByProvider";
export type EffortPrefs = Record<string, string>;

/**
 * Where a write of `section` has to land for the next `get(section)` to read it
 * back. `get` returns the EFFECTIVE value — folder > workspace > global — so a
 * setting that declares no `scope` (and is therefore `window`-scoped, as
 * `grok.defaultEffort` and `grok.defaultModel` are) can be overridden per
 * workspace. Writing Global underneath such an override persists a value
 * nothing will ever read: the picker records the level, the next spawn re-reads
 * the workspace's level, and the strip snaps back to it on every change (#162).
 *
 * Deliberately writes where the value ALREADY lives rather than forcing Global:
 * a per-workspace effort or model is a legitimate thing to have configured, and
 * the point is only that the picker must move the value the session actually
 * uses.
 */
export function configWriteTarget(
  inspected: { workspaceValue?: unknown; workspaceFolderValue?: unknown } | undefined,
): ConfigTarget {
  if (inspected?.workspaceFolderValue !== undefined) return "workspaceFolder";
  if (inspected?.workspaceValue !== undefined) return "workspace";
  return "global";
}

/** The level last picked on each model, by provider then model id. The
 *  per-provider value above stays the fallback for a model never set. */
export const MODEL_EFFORT_PREFS_KEY = "grok.defaultEffortByModel";
export type ModelEffortPrefs = Record<string, Record<string, string>>;

/** Levels an agent advertises that AFK Pilot does not offer. Codex and Muse list
 *  `ultra` ("Maximum reasoning with automatic task delegation"): Max plus a
 *  delegation behaviour rather than a reasoning level. acp.ts drops it from every
 *  model's ladder, and the readers below drop a level saved before that, so a
 *  new chat or a model switch never sends it. */
export const HIDDEN_EFFORTS: ReadonlySet<string> = new Set(["ultra"]);

/** Undefined when this model has no level of its own; "" is a remembered Default. */
export function rememberedModelEffort(
  prefs: ModelEffortPrefs | undefined,
  provider: string,
  modelId: string | undefined,
): string | undefined {
  if (!modelId) return undefined;
  const level = prefs?.[provider]?.[modelId];
  return typeof level === "string" && !HIDDEN_EFFORTS.has(level) ? level : undefined;
}

export function withModelEffort(
  prefs: ModelEffortPrefs | undefined,
  provider: string,
  modelId: string,
  level: string,
): ModelEffortPrefs {
  return { ...prefs, [provider]: { ...prefs?.[provider], [modelId]: level } };
}

/** Adapter picker choices belong to that provider; existing Grok config stays its fallback. */
export function rememberedEffort(
  prefs: EffortPrefs | undefined,
  provider: string,
  legacy: string | undefined,
): string {
  const own = prefs?.[provider];
  if (typeof own === "string") return HIDDEN_EFFORTS.has(own) ? "" : own;
  return provider === "grok" && legacy && !HIDDEN_EFFORTS.has(legacy) ? legacy : "";
}
