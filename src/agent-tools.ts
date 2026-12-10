import type { AcpProvider } from "./acp-backend";

export const AGENT_MCP_SERVER_NAME = "afkpilot";
export const AGENT_MESSAGE_TEXT_MAX = 8_000;

export interface AgentToolReply {
  text: string;
  isError?: boolean;
}

/** Muse starts the messaging server when the CLI grants its sessionMcp capability. */
export function supportsAgentMessagingMcp(_provider: AcpProvider): boolean {
  return true;
}

export function isAgentMessageId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
}

export function isAgentMessageText(value: unknown): value is string {
  return typeof value === "string" && value.length <= AGENT_MESSAGE_TEXT_MAX && !!value.trim();
}

export const AGENT_TOOLS = [
  {
    name: "list_sessions",
    description: "List live conversations on this machine and other connected AFK Pilot machines on the same account, including their handles, titles, harnesses, projects, machines and states.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "send_message",
    description: "Give a live conversation's handle and your message text. The message runs as that conversation's next turn, marked as written by an agent rather than the person. After 3 agent messages in a row there with nothing from the person, the next waits until a person presses Run message. Any reply arrives later as a new message in this conversation, so end your turn instead of waiting or polling. A receipt by itself says whether a message is still queued or waiting; once it has run or been dismissed, the answer is no longer pending.",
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
