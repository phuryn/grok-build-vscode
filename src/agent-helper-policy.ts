import { HELPER_TOOL_NAMES } from "./agent-tools";

export const HELPER_WAIT_MAX_MS = 45_000;
export const HELPER_CONSENT_PREFIX = "afk-helper-consent:";
export const HELPER_DECLINE = "This helper runs without a person. Include the question or refused request in your final answer.";
export const HELPER_REPORT_INTRO = "AFK Pilot helper results. The following reports came from your helpers. Check their work yourself before you answer the person.";
export const { afkPilotTool } = require("../media/webview-helpers.js") as { afkPilotTool(call: unknown, only?: RegExp): string };

/** Our question about helpers outlives the turn that raised it: the agent has
 *  already been told to end its turn, and nothing of its own waits for the answer. */
export function isHelperConsent(requestId: unknown): boolean {
  return typeof requestId === "string" && requestId.startsWith(HELPER_CONSENT_PREFIX);
}

export function agentAwaitsPermission(session: { pendingPermissions: { keys(): Iterable<unknown> } }): boolean {
  for (const id of session.pendingPermissions.keys()) if (!isHelperConsent(id)) return true;
  return false;
}

/** The secret card is itself the question, so the agent's own approval prompt for it is skipped. */
export function isSecretAskPermission(call: { title?: string; kind?: string; rawInput?: unknown }): boolean {
  return afkPilotTool(call.kind === "execute" ? { ...call, title: undefined } : call, /^request_secret$/i) !== "";
}

/** Match connector identities, never a command or a substring of its arguments. */
export function isHelperMcpPermission(call: { title?: string; kind?: string; rawInput?: unknown }): boolean {
  const tool = afkPilotTool(call.kind === "execute"
    ? { ...call, title: undefined } : call);
  return HELPER_TOOL_NAMES.some(name => name === tool);
}
