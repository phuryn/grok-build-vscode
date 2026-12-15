import { randomUUID } from "node:crypto";
import type { AppPurpose } from "./app-purpose";
import type { PersistedState } from "./persisted-state";
import type { WebviewMsg } from "./protocol";

export const CHAT_SETUP_KEY = "grok.chatSetup";

const PURPOSES = ["knowledge", "coding", "worktrees"] as const;
const DETAILS = ["summary", "everything"] as const;
type SetupPurpose = typeof PURPOSES[number];
type SetupDetail = typeof DETAILS[number];

export interface ChatSetupAnswer {
  reason: "done" | "sent";
  purpose: SetupPurpose;
  detail?: SetupDetail;
  purposeChanged: boolean;
  detailChanged: boolean;
  /** Older hosts accept a skip as a sent answer with both change flags false. */
  skipped?: true;
  /** The remote renderer offered host-backed setup choices. */
  applyHostPreferences?: true;
}

export function isChatSetupAnswer(value: unknown): value is ChatSetupAnswer {
  if (!value || typeof value !== "object") return false;
  const { reason, purpose, detail, purposeChanged, detailChanged, skipped, applyHostPreferences } = value as ChatSetupAnswer;
  return (reason === "done" || reason === "sent")
    && PURPOSES.includes(purpose)
    && (purpose === "knowledge" ? detail === undefined && detailChanged === false
      : detail !== undefined && DETAILS.includes(detail))
    && typeof purposeChanged === "boolean" && typeof detailChanged === "boolean"
    && (skipped === undefined || (skipped === true && reason === "sent" && !purposeChanged && !detailChanged))
    && (applyHostPreferences === undefined || applyHostPreferences === true);
}

export function claimChatSetup(state: Pick<PersistedState, "get" | "getOrCreate">): boolean {
  if (state.get(CHAT_SETUP_KEY) !== undefined) return false;
  const claim = randomUUID();
  return state.getOrCreate(CHAT_SETUP_KEY, () => claim) === claim;
}

interface SetupPreferences {
  appPurpose: AppPurpose;
  worktreesEnabled: boolean;
  showThinking: boolean;
  expandCommandOutputs: boolean;
  expandDiffCard: boolean;
}

export function chatSetupChanges(
  answer: ChatSetupAnswer,
  current: SetupPreferences,
  access: { local: boolean; worktrees: boolean },
): WebviewMsg[] {
  const changes: WebviewMsg[] = [];
  if (answer.skipped) return changes;
  const appPurpose = answer.purpose === "knowledge" ? "knowledge" : "coding";
  if (answer.purposeChanged && appPurpose !== current.appPurpose) {
    changes.push({ type: "setAppPurpose", value: appPurpose });
  }
  if ((!access.local && !answer.applyHostPreferences) || appPurpose === "knowledge") return changes;
  const worktrees = answer.purpose === "worktrees";
  if (access.worktrees && answer.purposeChanged && worktrees !== current.worktreesEnabled) {
    changes.push({ type: "setManagedWorktrees", key: "enabled", value: worktrees });
  }
  if (answer.detailChanged) {
    const expand = answer.detail === "everything";
    if (expand !== current.showThinking) changes.push({ type: "setShowThinking", value: expand });
    if (expand !== current.expandCommandOutputs) changes.push({ type: "setExpandCommandOutputs", value: expand });
  }
  // Accepting the displayed preset pins both choices, even when the effective
  // value already matches. Other detail preferences stay put unless changed.
  if (access.local) {
    const expand = answer.detail === "everything";
    changes.push({ type: "setExpandDiffCard", value: expand }, { type: "setShowTurnDiffSummary", value: expand });
  }
  return changes;
}
