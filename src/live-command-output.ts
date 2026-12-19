import type { HostMsg } from "./protocol";
import type { AcpProvider } from "./acp-backend";
import { capLiveCommandTail, unwrapGrokBashLoginWrapper } from "./terminal-manager";

type Frame = Extract<HostMsg, { type: "liveCommandOutput" }>;
const INTERVAL_MS = 400;

interface Call {
  command: string;
  terminalId?: string;
  grokTerminal?: boolean;
  ambiguous?: boolean;
  complete?: boolean;
  output?: Frame;
  sentSeq?: number;
}

function commandText(command: string): string {
  return (unwrapGrokBashLoginWrapper(command) ?? command).trim();
}

// Muse's managed-shell receipt can be followed by stdout in the same snapshot.
// Find the end of the JSON object without treating braces inside strings as
// delimiters. Ordinary JSON printed by a command must still be visible.
function museOutput(text: string): string {
  if (!text.trimStart().startsWith("{") || !text.includes('"background_running"')) return text;
  let depth = 0, quoted = false, escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) {
      try {
        const receipt = JSON.parse(text.slice(0, i + 1));
        if (receipt.execution_state === "background_running" && Number.isSafeInteger(receipt.session_id)
            && typeof receipt.work_id === "string" && typeof receipt.chunk_id === "string") {
          return (typeof receipt.output === "string" ? receipt.output : "") + text.slice(i + 1);
        }
      } catch { /* ordinary output */ }
      break;
    }
  }
  return text;
}

/** One ACP conversation's ephemeral output. Only changed, bounded snapshots
 * cross the host/UI boundary; a reconnect reads the latest level directly. */
export class LiveCommandOutput {
  private readonly calls = new Map<string, Call>();
  private seq = 0;
  private timer?: ReturnType<typeof setInterval>;

  constructor(private readonly emit: (frame: Frame) => void,
    private readonly terminalOutput: (id: string) => string | undefined) {}

  reset(): void {
    this.calls.clear();
    this.stopTimer();
  }

  snapshot(): Frame[] {
    return [...this.calls.values()].flatMap(call => !call.complete && call.output ? [call.output] : []);
  }

  /** Returns true for an output-only provider frame that is consumed here. */
  accept(provider: AcpProvider, update: any): boolean {
    if (!["grok", "codex", "muse"].includes(provider)
        || !["tool_call", "tool_call_update"].includes(update?.sessionUpdate)) return false;
    const id = update.toolCallId;
    if (typeof id !== "string" || !id) return false;
    let call = this.calls.get(id);
    if (update.sessionUpdate === "tool_call" && !call && (update.kind === "execute" ||
        (provider === "grok" && update._meta?.["x.ai/tool"]?.kind === "execute"))
        && !["completed", "failed", "cancelled"].includes(update.status)) {
      const command = update.rawInput?.command;
      const terminalId = provider === "codex" ? update._meta?.terminal_info?.terminal_id
        ?? (Array.isArray(update.content) ? update.content.find((block: any) => block?.type === "terminal")?.terminalId : undefined) : undefined;
      call = { command: typeof command === "string" ? commandText(command) : "",
        terminalId: typeof terminalId === "string" && terminalId ? terminalId : undefined };
      this.calls.set(id, call);
    }
    const delta = provider === "codex" && (update._meta?.terminal_output_delta ?? update._meta?.terminal_output);
    if (delta && update.status === undefined) {
      if (call && !call.complete && call.terminalId && call.terminalId === delta.terminal_id && typeof delta.data === "string") {
        this.set(id, call, (call.output?.output ?? "") + capLiveCommandTail(delta.data));
      }
      return true;
    }
    if (!call) return false;
    const terminal = ["completed", "failed", "cancelled"].includes(update.status);
    if (terminal && !(provider === "grok" && update.rawOutput?.type === "BackgroundTaskStarted" && call.terminalId)) {
      if (provider === "grok" && call.terminalId) { call.complete = true; call.output = undefined; }
      else this.calls.delete(id);
      return false;
    }
    if (provider === "grok" && !call.terminalId && typeof update.rawInput?.command === "string") {
      call.command = commandText(update.rawInput.command);
    }
    if (provider === "muse" && update.status === undefined && Array.isArray(update.content)) {
      const text = update.content.find((block: any) => block?.content?.type === "text")?.content?.text;
      if (typeof text === "string") this.set(id, call, museOutput(text));
      return true;
    }
    return false;
  }

  bindGrok(command: string, terminalId: string): void {
    const text = commandText(command);
    const matches = [...this.calls.values()].filter(call => !call.complete && !call.terminalId && call.command === text);
    if (matches.length !== 1) {
      for (const call of matches) call.ambiguous = true;
      return;
    }
    if (matches[0].ambiguous) return;
    matches[0].terminalId = terminalId;
    matches[0].grokTerminal = true;
    this.schedule();
  }

  releaseGrok(terminalId: string): string | undefined {
    for (const [id, call] of this.calls) {
      if (!call.grokTerminal || call.terminalId !== terminalId) continue;
      this.calls.delete(id);
      return id;
    }
  }

  grokTerminalForCall(toolCallId: string): string | undefined {
    const call = this.calls.get(toolCallId);
    return call?.grokTerminal && !call.complete ? call.terminalId : undefined;
  }

  endTurn(provider: AcpProvider): void {
    // An unanswered Grok permission or an abandoned pending call cannot own a
    // terminal created on the next turn. Already delegated work can outlive it.
    if (provider === "grok") for (const [id, call] of this.calls) {
      if (!call.terminalId) this.calls.delete(id);
    }
  }

  private set(id: string, call: Call, text: string): void {
    const output = capLiveCommandTail(text);
    if (output === (call.output?.output ?? "")) return;
    this.seq = Math.max(this.seq + 1, Date.now());
    call.output = { type: "liveCommandOutput", toolCallId: id, output, seq: this.seq };
    this.schedule();
  }

  private schedule(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.flush(), INTERVAL_MS);
    this.timer.unref?.();
  }

  private flush(): void {
    let polling = false;
    for (const [id, call] of this.calls) {
      if (call.complete) continue;
      // Only delegated Grok terminals have a host buffer. Codex terminal IDs
      // refer to the adapter's own process and are never polled by this client.
      if (call.terminalId && call.grokTerminal) {
        const output = this.terminalOutput(call.terminalId);
        if (output !== undefined) { polling = true; this.set(id, call, output); }
      }
      if (call.output && call.sentSeq !== call.output.seq) {
        call.sentSeq = call.output.seq;
        this.emit(call.output);
      }
    }
    if (!polling) this.stopTimer();
  }

  private stopTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
}
