import { randomUUID } from "node:crypto";
import type { AgentMessageInbox } from "./agent-message-inbox";
import {
  AGENT_MESSAGE_UNAVAILABLE as unavailable, agentMessageNotPending, callAgentMessagingTool, formatAgentDelivery,
  type LiveAgentSession,
} from "./agent-message-service";
import { cleanAgentLabel, type AgentSessionRow } from "./agent-session-directory";
import { isAgentMessageId, isAgentMessageText, type AgentToolReply } from "./agent-tools";
import type { PeerHost } from "./remote-frames";
import type { RemotePeerConnection } from "./remote-peer";
import { allowPeerRequest } from "./remote-policy";

const LIST_TIMEOUT_MS = 1_000;
const DELIVERY_TIMEOUT_MS = 3_000;
// 64 directory rows with bounded labels fit in one sealed envelope.
const LIST_PAGE_SIZE = 64;
const DEDUPE_WINDOW_MS = 10 * 60_000;
const HISTORY_LIMIT = 4_096;

type Channel = Pick<RemotePeerConnection, "peers" | "request">;
type PeerTarget = { deviceId: string; handle: string; key: string };
type ReceiptHistory = { senderHandle: string; targets: Map<string, PeerTarget> };

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function readRow(value: unknown, peer: PeerHost): AgentSessionRow | undefined {
  const row = record(value);
  if (!row) return;
  const { handle, title, harness, project, state } = row;
  if (!isAgentMessageId(handle) || typeof title !== "string" || typeof harness !== "string" || typeof project !== "string"
      || (state !== "idle" && state !== "working" && state !== "waiting for you")) return;
  return {
    handle, state,
    title: cleanAgentLabel(title, "New session"),
    harness: cleanAgentLabel(harness, "Agent"),
    project: cleanAgentLabel(project, "No project"),
    machine: cleanAgentLabel(peer.name, "Other host"),
  };
}

function directoryRow({ handle, title, harness, project, state }: AgentSessionRow) {
  return { handle, title, harness, project, state };
}

// Not an error: the message may have arrived. A receipt that answers unavailable can mean it already ran, and
// saying so is what keeps an agent from sending it twice.
function deliveryUnknown(id: string): AgentToolReply {
  return {
    text: `delivery unknown: the other machine did not answer in time. Check the receipt: queued or waiting means it arrived; no longer pending can mean it already ran, so do not send it again.\nReceipt: ${id}`,
  };
}

export class AgentPeerMessaging<T extends { agentMessages: AgentMessageInbox }> {
  private readonly handles = new Map<string, PeerTarget>();
  private readonly handleForTarget = new Map<string, string>();
  private readonly receipts = new WeakMap<T, ReceiptHistory>();
  private readonly seen = new Map<string, number>();
  private mentionPeers?: { channel: Channel; expires: number; rows: Promise<AgentSessionRow[]> };

  constructor(
    private readonly live: () => readonly LiveAgentSession<T>[],
    private readonly channel: () => Channel | undefined,
    private readonly inboxChanged: (target: T) => void,
    /** False while this host is about to exit (a cloud machine updating itself): an accepted message would be lost. */
    private readonly accepting: () => boolean = () => true,
    private readonly sendMention?: (sender: T, from: string, handle: string, text: string) => Promise<AgentToolReply> | undefined,
  ) {}

  async call(sender: T, name: string, args: unknown): Promise<AgentToolReply> {
    const live = this.live();
    const from = live.find(entry => entry.session === sender)?.row;
    if (!from) return unavailable;
    const channel = this.channel();
    if (name === "list_sessions" && channel?.peers().length) {
      const remote = await this.peerRows(channel);
      // The tool may have crossed a client lifetime or an uplink replacement.
      const current = this.live();
      if (!current.some(entry => entry.session === sender && entry.row.handle === from.handle)) return unavailable;
      return { text: JSON.stringify([...current.map(({ row }) => row), ...remote]) };
    }

    const input = name === "send_message" ? record(args) : undefined;
    if (input) {
      const { handle, text, receipt } = input;
      const history = this.receipts.get(sender);
      if (isAgentMessageId(receipt) && handle === undefined && text === undefined && history?.senderHandle === from.handle) {
        const target = history.targets.get(receipt);
        if (target) return this.send(channel, target, { type: "receipt", receipt, senderHandle: from.handle }, receipt, undefined, true);
      }
      if (receipt === undefined && typeof handle === "string" && isAgentMessageText(text)) {
        const target = this.handles.get(handle);
        if (target) {
          const id = randomUUID();
          const response = await this.send(channel, target, {
            type: "deliver", handle: target.handle, text,
            senderHandle: from.handle, title: from.title, harness: from.harness,
          }, id, id);
          if (response !== unavailable && this.live().some(entry => entry.session === sender && entry.row.handle === from.handle)) {
            this.rememberReceipt(sender, from.handle, id, target);
          }
          return response;
        }
        if (!live.some(entry => entry.row.handle === handle)) {
          return this.sendMention?.(sender, from.handle, handle, text) ?? unavailable;
        }
      }
    }
    return callAgentMessagingTool(live, sender, name, args, this.inboxChanged);
  }

  /** Coalesce the peer round trips from typing. Local rows are read separately
   * on each request. The tool's directory always takes a fresh peer snapshot. */
  async chatMentionPeers(): Promise<AgentSessionRow[]> {
    const channel = this.channel();
    if (!channel?.peers().length) return [];
    const now = performance.now();
    if (this.mentionPeers?.channel !== channel || this.mentionPeers.expires <= now) {
      this.mentionPeers = { channel, expires: now + LIST_TIMEOUT_MS, rows: this.peerRows(channel, true) };
    }
    const rows = await this.mentionPeers.rows;
    if (this.channel() !== channel) return [];
    const peers = channel.peers();
    return rows.filter(row => {
      const target = this.handles.get(row.handle);
      return peers.some(peer => peer.deviceId === target?.deviceId && peer.key === target.key);
    });
  }

  private async peerRows(channel: Channel, forMentions = false): Promise<AgentSessionRow[]> {
    const lists = await Promise.all(channel.peers().map(async (peer) => ({ peer, rows: await this.listPeer(channel, peer, forMentions) })));
    if (this.channel() !== channel) return [];
    const keys = new Map(channel.peers().map(peer => [peer.deviceId, peer.key]));
    return lists.flatMap(({ peer, rows }) => keys.get(peer.deviceId) === peer.key
      ? rows.map(row => ({ ...row, handle: this.issueHandle(peer.deviceId, row.handle, peer.key) })) : []);
  }

  /** The only ingress for decrypted peer requests. */
  receive(from: PeerHost, id: string, request: unknown): unknown {
    const input = record(request);
    if (!input || !isAgentMessageId(id) || !allowPeerRequest(input.type)) return;
    const live = this.live();
    switch (input.type) {
      case "list_sessions": {
        const { after, forMentions } = input;
        if (after !== undefined && !isAgentMessageId(after)) return;
        if (forMentions === true && !this.accepting()) return { rows: [], more: false };
        const rows = live.filter(({ row, readOnly, session }) =>
          !readOnly && (!after || row.handle > after) && (forMentions !== true || session.agentMessages.canReceive))
          .map(({ row }) => directoryRow(row))
          .sort((a, b) => a.handle < b.handle ? -1 : Number(a.handle > b.handle));
        return { rows: rows.slice(0, LIST_PAGE_SIZE), more: rows.length > LIST_PAGE_SIZE };
      }
      case "receipt":
        if (!isAgentMessageId(input.receipt) || !isAgentMessageId(input.senderHandle)) return { delivery: "unavailable" };
        return this.receiptStatus(live, from.deviceId, input.receipt, input.senderHandle);
      case "deliver": {
        const { handle, senderHandle, harness, title, text } = input;
        if (!isAgentMessageId(handle) || !isAgentMessageId(senderHandle) || typeof harness !== "string"
            || typeof title !== "string" || !isAgentMessageText(text) || !this.accepting()) return { delivery: "unavailable" };
        if (this.seenRecently(from.deviceId, id) || live.some(({ session }) => session.agentMessages.peerDelivery(from.deviceId, id))) {
          return this.receiptStatus(live, from.deviceId, id, senderHandle);
        }
        const target = live.find(({ row, readOnly }) => row.handle === handle && !readOnly);
        if (!target) return { delivery: "unavailable" };
        const delivery = target.session.agentMessages.deliver({
          id: randomUUID(), text,
          senderHandle: this.issueHandle(from.deviceId, senderHandle, from.key),
          harness: cleanAgentLabel(harness, "Agent"),
          title: cleanAgentLabel(title, "New session"),
          machine: cleanAgentLabel(from.name, "Other host"),
          peerReceipt: { deviceId: from.deviceId, receipt: id, senderHandle },
        });
        if (!delivery) return { delivery: "unavailable" };
        this.inboxChanged(target.session);
        return { delivery, target: directoryRow(target.row) };
      }
    }
  }

  private async listPeer(channel: Channel, peer: PeerHost, forMentions: boolean): Promise<AgentSessionRow[]> {
    const deadline = performance.now() + LIST_TIMEOUT_MS;
    let after: string | undefined;
    const rows: AgentSessionRow[] = [];
    while (true) {
      const remaining = deadline - performance.now();
      if (remaining <= 0) return [];
      const result = await channel.request(peer.deviceId, { type: "list_sessions", after, ...(forMentions ? { forMentions: true } : {}) }, remaining);
      if (result.kind !== "reply") return [];
      const page = record(result.value);
      if (!page || typeof page.more !== "boolean" || !Array.isArray(page.rows) || page.rows.length > LIST_PAGE_SIZE) return [];
      for (const value of page.rows) {
        const row = readRow(value, peer);
        if (!row || (after && row.handle <= after)) return [];
        rows.push(row);
        after = row.handle;
      }
      if (!page.more) return rows;
      if (page.rows.length !== LIST_PAGE_SIZE) return [];
    }
  }

  private async send(
    channel: Channel | undefined, target: PeerTarget, request: object, receipt: string, id?: string, checking = false,
  ): Promise<AgentToolReply> {
    const peer = channel?.peers().find(host => host.deviceId === target.deviceId);
    if (!channel || !peer) return unavailable;
    if (peer.key !== target.key) {
      const live = await this.listPeer(channel, peer, false);
      if (!live.some(row => row.handle === target.handle) || this.channel() !== channel ||
          !channel.peers().some(host => host.deviceId === peer.deviceId && host.key === peer.key)) return unavailable;
    }
    const result = await channel.request(target.deviceId, request, DELIVERY_TIMEOUT_MS, id);
    if (result.kind === "unavailable") return unavailable;
    if (result.kind === "timeout") return deliveryUnknown(receipt);
    const reply = record(result.value);
    if (reply?.delivery === "unavailable") return checking ? agentMessageNotPending(receipt) : unavailable;
    const row = readRow(reply?.target, peer);
    return row && (reply?.delivery === "queued" || reply?.delivery === "waiting")
      ? formatAgentDelivery(reply.delivery, receipt, row) : deliveryUnknown(receipt);
  }

  private receiptStatus(live: readonly LiveAgentSession<T>[], deviceId: string, receipt: string, senderHandle: string) {
    for (const { session, row } of live) {
      const delivery = session.agentMessages.peerDelivery(deviceId, receipt, senderHandle);
      if (delivery) return { delivery, target: directoryRow(row) };
    }
    return { delivery: "unavailable" };
  }

  private issueHandle(deviceId: string, handle: string, peerKey: string): string {
    const key = JSON.stringify([deviceId, handle, peerKey]);
    const prior = this.handleForTarget.get(key);
    if (prior) return prior;
    if (this.handles.size >= HISTORY_LIMIT) {
      const oldest = this.handles.keys().next().value!;
      const target = this.handles.get(oldest)!;
      this.handles.delete(oldest);
      this.handleForTarget.delete(JSON.stringify([target.deviceId, target.handle, target.key]));
    }
    const localHandle = randomUUID();
    this.handles.set(localHandle, { deviceId, handle, key: peerKey });
    this.handleForTarget.set(key, localHandle);
    return localHandle;
  }

  private rememberReceipt(sender: T, senderHandle: string, id: string, target: PeerTarget): void {
    let history = this.receipts.get(sender);
    if (history?.senderHandle !== senderHandle) {
      history = { senderHandle, targets: new Map() };
      this.receipts.set(sender, history);
    }
    const targets = history.targets;
    if (targets.size >= HISTORY_LIMIT) targets.delete(targets.keys().next().value!);
    targets.set(id, target);
  }

  private seenRecently(deviceId: string, id: string): boolean {
    const now = performance.now();
    for (const [key, when] of this.seen) {
      if (now - when < DEDUPE_WINDOW_MS) break;
      this.seen.delete(key);
    }
    const key = JSON.stringify([deviceId, id]);
    if (this.seen.has(key)) return true;
    if (this.seen.size >= HISTORY_LIMIT) this.seen.delete(this.seen.keys().next().value!);
    this.seen.set(key, now);
    return false;
  }
}
