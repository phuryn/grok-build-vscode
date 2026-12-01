import { randomUUID } from "node:crypto";
import { AGENT_MESSAGE_RUN_IN_A_ROW, type AgentMessageInbox } from "./agent-message-inbox";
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
    if (!isAgentMessageId(receipt) || handle !== undefined || text !== undefined) return unavailable;
    const pending = live.find(({ session }) => session.agentMessages.isPending(receipt, from.handle));
    if (pending) return waitingForApproval(receipt, pending.row);
    const enqueued = live.find(({ session }) => session.agentMessages.isQueued(receipt, from.handle));
    if (enqueued) return queued(receipt, enqueued.row);
    return unavailable;
  }
  if (typeof handle !== "string" || typeof text !== "string" || text.length > AGENT_MESSAGE_TEXT_MAX || !text.trim()) return unavailable;
  const target = live.find(({ row, readOnly }) => row.handle === handle && !readOnly);
  if (!target || target.session === sender) return unavailable;
  const id = newId();
  const delivery = target.session.agentMessages.deliver({
    id, senderHandle: from.handle, title: from.title, harness: from.harness, machine: from.machine, text,
  });
  if (!delivery) return unavailable;
  inboxChanged(target.session);
  return delivery === "queued" ? queued(id, target.row) : waitingForApproval(id, target.row);
}

function targetLine({ harness, title, project, machine }: AgentSessionRow): string {
  // Keep the plain-text fields distinguishable when a label uses the separator.
  return "To: " + [harness, title, project, machine].map(label => label.replace(/[\\·]/g, "\\$&")).join(" · ");
}

function queued(receipt: string, target: AgentSessionRow): AgentToolReply {
  return { text: `queued: it runs as that conversation's next turn\nReceipt: ${receipt}\n${targetLine(target)}` };
}

function waitingForApproval(receipt: string, target: AgentSessionRow): AgentToolReply {
  return {
    text: `waiting for approval: agent messages already ran there ${AGENT_MESSAGE_RUN_IN_A_ROW} times in a row, `
      + `so a person must press Run message\nReceipt: ${receipt}\n${targetLine(target)}`,
  };
}
