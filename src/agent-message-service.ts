import { randomUUID } from "node:crypto";
import type { AgentMessageInbox } from "./agent-message-inbox";
import type { AgentSessionRow } from "./agent-session-directory";
import { AGENT_MESSAGE_TEXT_MAX, isAgentMessageId, type AgentToolReply } from "./agent-tools";

export function callAgentMessagingTool<T extends { agentMessages: AgentMessageInbox }>(
  live: readonly { session: T; row: AgentSessionRow; readOnly?: boolean }[],
  sender: T,
  name: string,
  args: unknown,
  inboxChanged: (target: T) => void,
  newId: () => string = randomUUID,
): AgentToolReply {
  const unavailable = { text: "unavailable", isError: true };
  const from = live.find(({ session }) => session === sender)?.row;
  if (!from) return unavailable;
  if (name === "list_sessions") return { text: JSON.stringify(live.map(({ row }) => row)) };
  if (name !== "send_message") return { text: "Unknown tool", isError: true };
  if (!args || typeof args !== "object" || Array.isArray(args)) return unavailable;
  const { handle, text, receipt } = args as Record<string, unknown>;
  if (receipt !== undefined) {
    return isAgentMessageId(receipt) && handle === undefined && text === undefined
      && live.some(({ session }) => session.agentMessages.isPending(receipt, from.handle))
      ? waitingForApproval(receipt) : unavailable;
  }
  if (typeof handle !== "string" || typeof text !== "string" || text.length > AGENT_MESSAGE_TEXT_MAX || !text.trim()) return unavailable;
  const target = live.find(({ row, readOnly }) => row.handle === handle && !readOnly)?.session;
  if (!target || target === sender) return unavailable;
  const id = newId();
  if (!target.agentMessages.add({
    id, senderHandle: from.handle, title: from.title, harness: from.harness, machine: from.machine, text,
  })) return unavailable;
  inboxChanged(target);
  return waitingForApproval(id);
}

function waitingForApproval(receipt: string): AgentToolReply {
  return { text: `waiting for approval\nReceipt: ${receipt}` };
}
