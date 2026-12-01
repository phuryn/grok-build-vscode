import type { AcpProvider } from "./acp-backend";

export const AGENT_MCP_SERVER_NAME = "afkpilot";
export const AGENT_MESSAGE_TEXT_MAX = 8_000;

export interface AgentToolReply {
  text: string;
  isError?: boolean;
}

/** Harnesses that start the stdio server AFK Pilot passes in session/new and let the model call it (measured
 *  live for each). Independent of client connectors: DeepSeek and Antigravity get these two tools without
 *  connectors. Muse is left out: Muse 1.4.25 accepts a session MCP server and never starts it, so a Muse
 *  conversation can receive messages but not send them. */
export function supportsAgentMessagingMcp(provider: AcpProvider): boolean {
  return provider !== "muse";
}

export function isAgentMessageId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
}

export const AGENT_TOOLS = [
  {
    name: "list_sessions",
    description: "List live conversations on this AFK Pilot host, including their handles, titles, harnesses, projects, machines and states.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "send_message",
    description: "Give a live conversation's handle and your message text. A person must click Run message before the recipient gets a turn. Use a receipt by itself to check whether a previous message is still waiting for approval.",
    inputSchema: {
      type: "object",
      properties: {
        handle: { type: "string", description: "Recipient handle from list_sessions or an incoming message." },
        text: { type: "string", minLength: 1, maxLength: AGENT_MESSAGE_TEXT_MAX },
        receipt: { type: "string", description: "Receipt from an earlier send_message call." },
      },
      additionalProperties: false,
    },
  },
];
