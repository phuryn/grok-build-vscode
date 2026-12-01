import type { HostMsg } from "./protocol";

export const AGENT_MESSAGE_INBOX_MAX = 5;

export interface AgentMessageCard {
  id: string;
  harness: string;
  title: string;
  machine: string;
  text: string;
}

export interface AgentMessage extends AgentMessageCard {
  senderHandle: string;
}

export function agentMessagePrompt(message: AgentMessage): string {
  return [
    "Message from another AFK Pilot conversation.",
    `From ${message.harness} · ${message.title} · ${message.machine}`,
    `To reply, call send_message with the sender's handle ${message.senderHandle}.`,
    "",
    message.text,
  ].join("\n");
}

export function agentMessageInboxFrame(session: { agentMessages: AgentMessageInbox }): Extract<HostMsg, { type: "agentMessageInbox" }> {
  return { type: "agentMessageInbox", cards: session.agentMessages.snapshot() };
}

export class AgentMessageInbox {
  private readonly pending = new Map<string, AgentMessage>();
  private readonly approved: AgentMessage[] = [];

  snapshot(): AgentMessageCard[] {
    return [...this.pending.values()].map(({ id, harness, title, machine, text }) => ({ id, harness, title, machine, text }));
  }

  add(message: AgentMessage): boolean {
    if (this.approved.length >= AGENT_MESSAGE_INBOX_MAX) return false;
    if (this.pending.size + this.approved.length >= AGENT_MESSAGE_INBOX_MAX) {
      const oldest = this.pending.keys().next().value;
      if (oldest !== undefined) this.pending.delete(oldest);
    }
    this.pending.set(message.id, message);
    return true;
  }

  isPending(id: string, senderHandle: string): boolean {
    return this.pending.get(id)?.senderHandle === senderHandle;
  }

  dismiss(id: string): boolean {
    return this.pending.delete(id);
  }

  approve(id: string): boolean {
    const message = this.pending.get(id);
    if (!message) return false;
    this.pending.delete(id);
    this.approved.push(message);
    return true;
  }

  get hasApproved(): boolean {
    return this.approved.length > 0;
  }

  takeReady(blocked: boolean): AgentMessage | undefined {
    if (blocked) return undefined;
    return this.approved.shift();
  }

  clear(): boolean {
    const hadPending = this.pending.size > 0;
    this.pending.clear();
    this.approved.length = 0;
    return hadPending;
  }
}

