import { randomUUID } from "node:crypto";
import type { AgentSessionRow } from "./agent-session-directory";
import type { HostMsg } from "./protocol";
import type { SessionListEntry } from "./sessions";

const { chatDisplayName } = require("../media/webview-helpers.js") as { chatDisplayName(name: string): string };

export interface ChatMentionRow {
  handle: string;
  title: string;
  harness: string;
  project: string;
  machine?: string;
  working: boolean;
}

export type LocalMention = Omit<AgentSessionRow, "handle"> & { handle: string | (() => string) };

export function matchChatMentions(
  local: readonly LocalMention[], peers: readonly AgentSessionRow[], query: string,
): ChatMentionRow[] {
  const search = query.toLowerCase();
  return [...local.map(row => ({ row, remote: false })), ...peers.map(row => ({ row, remote: true }))]
    .filter(({ row }) => chatDisplayName(row.title).toLowerCase().includes(search))
    .slice(0, 8)
    .map(({ row, remote }) => ({
      handle: typeof row.handle === "function" ? row.handle() : row.handle,
      title: row.title,
      harness: row.harness,
      project: row.project,
      machine: remote ? row.machine : undefined,
      working: row.state === "working",
    }));
}

const { decodeChatMentions } = require("../media/chat-mentions.js") as {
  decodeChatMentions(text: string): { text: string; mentions: { handle: string }[] };
};

export type ChatTarget = Required<Pick<SessionListEntry, "id" | "cwd" | "provider">>;

/** Picker handles are never directory or reply handles. Even a suggestion is
 * inert until the person includes its annotation in a prompt to this sender. */
export class ChatMentionTargets {
  private readonly handles = new Map<string, string>();
  private readonly targets = new Map<string, { target: ChatTarget; senders: Set<string> }>();

  suggest(target: ChatTarget): string {
    const key = JSON.stringify([target.provider, target.cwd, target.id]);
    const existing = this.handles.get(key);
    if (existing) return existing;
    const handle = randomUUID();
    this.handles.set(key, handle);
    this.targets.set(handle, { target, senders: new Set() });
    return handle;
  }

  authorize(senderId: string, text: string): void {
    for (const { handle } of decodeChatMentions(text).mentions) this.targets.get(handle)?.senders.add(senderId);
  }

  resolve(senderId: string, handle: string): ChatTarget | undefined {
    const pick = this.targets.get(handle);
    if (pick?.senders.has(senderId) && pick.target.id !== senderId) return pick.target;
  }

  forget(ids: ReadonlySet<string>): void {
    for (const [key, handle] of this.handles) {
      const { target, senders } = this.targets.get(handle)!;
      if (ids.has(target.id)) {
        this.handles.delete(key);
        this.targets.delete(handle);
      } else {
        for (const sender of senders) if (ids.has(sender)) senders.delete(sender);
      }
    }
  }
}
export const chatMentionDisplayText = (text: string): string => decodeChatMentions(text).text;

/** Some provider catalogs derive a clipped title directly from the prompt. */
export function chatMentionTitle(text: string): string {
  const title = chatMentionDisplayText(text);
  const partial = title.search(/<afk-chat-(?:mention|secret)/);
  return partial < 0 ? title : title.slice(0, partial);
}

function visibleText<T extends { text: string }>(frame: T): T {
  if (!frame.text?.includes("<afk-chat-mention ") && !frame.text?.includes("<afk-chat-secret ")) return frame;
  const { text } = decodeChatMentions(frame.text);
  return text === frame.text ? frame : { ...frame, text, chatMentionText: frame.text };
}

/** Keep plain text in the legacy fields. New pages can draw the tags and
 * recover the binding when a queued message or draft is returned. */
export function presentChatMentions(frame: HostMsg): HostMsg {
  switch (frame.type) {
    case "userMessage":
    case "userMessageChunk":
    case "restoreComposer":
    case "submitQueuedSend":
      return visibleText(frame);
    case "steerPreview":
      return frame.remove ? frame : visibleText(frame);
    case "queuedSends":
      if (!frame.items?.some(text => text.includes("<afk-chat-mention ") || text.includes("<afk-chat-secret "))) return frame;
      return {
        ...frame,
        items: frame.items.map(text => decodeChatMentions(text).text),
        queued: frame.queued?.map(visibleText),
      };
    case "clearMessages":
      return frame.preview ? { ...frame, preview: { ...frame.preview, messages: presentChatMentionHistory(frame.preview.messages) } } : frame;
    case "historyBatch":
      return { ...frame, messages: presentChatMentionHistory(frame.messages) };
    default:
      return frame;
  }
}

/** Some adapters split a user prompt into multiple ACP chunks. Strip the
 * annotation after joining those chunks so older pages also get clean prose. */
export function presentChatMentionHistory(frames: readonly HostMsg[]): HostMsg[] {
  const messages: HostMsg[] = [];
  for (let i = 0; i < frames.length; i++) {
    const first = frames[i];
    if (first.type === "userMessageChunk") {
      let end = i + 1;
      let text = first.text;
      const images = [...(first.images ?? [])];
      for (let next; (next = frames[end])?.type === "userMessageChunk" && !next.startsMessage; end++) {
        text += next.text;
        if (next.images) images.push(...next.images);
      }
      if (end > i + 1 && chatMentionDisplayText(text) !== text) {
        messages.push(visibleText({ ...first, text, ...(images.length ? { images } : {}) }));
      } else {
        for (let index = i; index < end; index++) messages.push(presentChatMentions(frames[index]));
      }
      i = end - 1;
    } else messages.push(presentChatMentions(first));
  }
  return messages;
}
