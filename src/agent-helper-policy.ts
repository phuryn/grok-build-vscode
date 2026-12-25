import { HELPER_TOOL_NAMES } from "./agent-tools";

export const HELPER_WAIT_MAX_MS = 45_000;
export const HELPER_CONSENT_PREFIX = "afk-helper-consent:";
export const HELPER_DECLINE = "This helper runs without a person. Include the question or refused request in your final answer.";
export const HELPER_REPORT_INTRO = "AFK Pilot helper results. The following reports came from your helpers. Check their work yourself before you answer the person.";

/** Our question about helpers outlives the turn that raised it: the agent has
 *  already been told to end its turn, and nothing of its own waits for the answer. */
export function isHelperConsent(requestId: unknown): boolean {
  return typeof requestId === "string" && requestId.startsWith(HELPER_CONSENT_PREFIX);
}

/** Match connector identities, never a command or a substring of its arguments. */
export function isHelperMcpPermission(call: { title?: string; kind?: string; rawInput?: unknown }): boolean {
  const raw = call.rawInput && typeof call.rawInput === "object" ? call.rawInput as Record<string, unknown> : {};
  return HELPER_TOOL_NAMES.some(name => {
    if (raw.server === "afkpilot" && raw.tool === name) return true;
    const identities = [`mcp__afkpilot__${name}`, `afkpilot__${name}`, `mcp.afkpilot.${name}`, `MCP: afkpilot/${name}`];
    return identities.includes(String(raw.tool_name))
      || call.kind !== "execute" && call.title === `mcp_afkpilot.${name}` // Mistral Vibe
      || (call.kind === "other" || call.kind === "mcp") && identities.includes(call.title ?? "");
  });
}
