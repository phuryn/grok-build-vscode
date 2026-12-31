import type { HostMsg } from "./protocol";
import type { Session } from "./session";

// Keep transcript data only. Replaying a handshake, a queue acknowledgement or
// a request from the old process would give that process control of the new UI.
function readableHistory(buffer: HostMsg[]): HostMsg[] {
  const finished = new Set<string>();
  for (const m of buffer) {
    if (m.type !== "toolCall" && m.type !== "toolCallUpdate") continue;
    if (m.call.toolCallId && (m.call.status === "completed" || m.call.status === "failed")) finished.add(m.call.toolCallId);
  }
  return buffer.filter(m => {
    switch (m.type) {
      case "toolCall": case "toolCallUpdate": return !!m.call.toolCallId && finished.has(m.call.toolCallId);
      case "userMessage": case "userMessageChunk": case "messageChunk": case "thoughtChunk":
      case "media": case "commandOutput": case "agentEnd": case "agentReset": case "agentError":
        return true;
      default: return false;
    }
  });
}

/** UTF-8 bytes give a hard limit on retained payload, even for many tiny deltas.
 * Never keep the Session, its client or the original object graph alive. */
export class IdleHistory {
  private readonly copies = new Map<string, { provider: Session["provider"]; cwd: string; data: Buffer }>();

  constructor(private readonly maxBytes = 12 * 1024 * 1024, private readonly maxChats = 24) {}

  keep(session: Session, cwd: string): void {
    const id = session.activeSessionId;
    if (!id || !session.client || session.deleted || session.replaying || session.provider === "deepseek") return;
    this.delete(id);
    const messages = readableHistory(session.buffer);
    if (!messages.some(m => m.type === "userMessage" || m.type === "userMessageChunk" || m.type === "messageChunk")) return;
    let json: string;
    try { json = JSON.stringify(messages); } catch { return; }
    const bytes = Buffer.byteLength(json);
    if (bytes > this.maxBytes) return;
    let total = bytes;
    for (const copy of this.copies.values()) total += copy.data.length;
    for (const [oldest, copy] of this.copies) {
      if (total <= this.maxBytes && this.copies.size < this.maxChats) break;
      this.delete(oldest);
      total -= copy.data.length;
    }
    this.copies.set(id, { provider: session.provider, cwd, data: Buffer.from(json) });
  }

  read(id: string, provider: Session["provider"], cwd: string): HostMsg[] | undefined {
    const copy = this.copies.get(id);
    if (copy && copy.provider === provider && copy.cwd === cwd) return JSON.parse(copy.data.toString());
  }

  has(id: string): boolean { return this.copies.has(id); }

  delete(id: string): void {
    this.copies.delete(id);
  }

  forgetProvider(provider: Session["provider"]): void {
    for (const [id, copy] of this.copies) if (copy.provider === provider) this.delete(id);
  }
}
