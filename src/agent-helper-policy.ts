import { HELPER_TOOL_NAMES } from "./agent-tools";

export const HELPER_WAIT_MAX_MS = 45_000;
export const HELPER_CONSENT_PREFIX = "afk-helper-consent:";
export const HELPER_DECLINE = "This helper runs without a person. Include the question or refused request in your final answer.";
export const HELPER_REPORT_INTRO = "AFK Pilot helper results. The following reports came from your helpers. Check their work yourself before you answer the person.";
export const { afkPilotTool } = require("../media/webview-helpers.js") as { afkPilotTool(call: unknown): string };

/** Match connector identities, never a command or a substring of its arguments. */
export function isHelperMcpPermission(call: { title?: string; kind?: string; rawInput?: unknown }): boolean {
  const tool = afkPilotTool(call.kind === "other" || call.kind === "mcp"
    ? call : { ...call, title: undefined });
  return HELPER_TOOL_NAMES.some(name => name === tool);
}
