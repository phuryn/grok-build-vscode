import type { SessionUpdate } from "@agentclientprotocol/sdk";
import { parseToolInput } from "./tool-input.mjs";

interface ItemState {
  kind?: string;
  revision: number;
  text: string;
  output: string;
  backgroundCommand?: boolean;
  shellCommand?: boolean;
  shellTerminal?: boolean;
  shellPresentation?: string;
  toolCallId?: string;
  delegationTerminal?: boolean;
  childSessionId?: string;
  /** `subagent`: the workflow run that owns it, when Muse names one. */
  workflowRunId?: string;
  /** `subagent`: the last item Muse sent, to settle the card when its run ends. */
  lastItem?: Record<string, any>;
  /** `reasoning`: the summary parts as they stream (`item/delta` field `summary.N`). */
  parts: string[];
  /** `reasoning`: what has been emitted as thinking, the parts joined. */
  thought: string;
}

const newItemState = (): ItemState => ({ revision: -1, text: "", output: "", parts: [], thought: "" });

const MUSE_FAILURE_OUTPUT_LINES = 8;
const MUSE_MESSAGE_TOOLS = new Set(["subagent_send_message", "subagent_followup_task"]);
/** A workflow agent hands its result back with this; the card shows that result. */
const MUSE_RESULT_HANDOFF_TOOL = "submit_result";

function subagentTitle(item: Record<string, any>): string {
  const role = typeof item.role === "string" ? item.role.trim() : "";
  if (role && !/^(assistant|workflow-agent|subagent)$/i.test(role)) return role;
  const objective = typeof item.objective === "string" ? item.objective.trim().split(/\r?\n/, 1)[0].trim() : "";
  return objective.length > 80 ? `${objective.slice(0, 79).trimEnd()}…` : objective || "Subagent";
}

function resultText(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  if (Object.keys(value).some(key => key !== "ref" && key !== "text" && key !== "summary")) return;
  const result = value as { text?: unknown; summary?: unknown };
  return [result.text, result.summary].find((part): part is string => typeof part === "string" && !!part.trim());
}

function workflowResult(summary: unknown): string | undefined {
  if (summary === undefined) return;
  let value: unknown = summary;
  if (typeof summary === "string") {
    try { value = JSON.parse(summary); } catch { return summary; }
  }
  if (value && typeof value === "object" && Object.keys(value).length === 1) {
    const envelope = value as { result?: unknown; results?: unknown };
    const results = Array.isArray(envelope.results) ? envelope.results : [envelope.result ?? envelope.results];
    const text = results.map(resultText);
    if (text.length && text.every(part => part !== undefined)) return text.join("\n\n");
  }
  // The shared renderer uses four backticks for validated workflow JSON.
  return "````json\n" + JSON.stringify(value, null, 2).replace(/`/g, "\\u0060") + "\n````";
}

/** MSP full workflow snapshots, including the same item in resume history. */
function workflowUpdate(item: Record<string, any>): Record<string, any> | undefined {
  if (typeof item.workflowRunId !== "string" || !item.workflowRunId) return;
  let summary: unknown;
  const match = typeof item.message === "string"
    ? /^<workflow-launch-reconciled>([\s\S]*)<\/workflow-launch-reconciled>$/.exec(item.message.trim()) : null;
  if (match) {
    try { summary = JSON.parse(match[1])?.final_summary?.summary; } catch { /* Incomplete envelope: no output yet. */ }
  }
  const children = Array.isArray(item.children) ? item.children : [];
  return {
    sessionUpdate: "workflow_updated", run_id: item.workflowRunId,
    name: item.entryId || item.scriptId || "Workflow", revision: item.revision,
    status: item.status === "inProgress" ? "running" : item.status === "completed" ? "completed"
      : item.status === "cancelled" ? "cancelled" : "failed",
    controlsAvailable: false,
    agentProgressDots: true,
    result_summary: workflowResult(summary),
    agents: children.filter((child: any) => child && typeof child.childId === "string").map((child: any, i: number) => ({
      agent_id: child.childId, label: `Agent ${i + 1}`,
      state: child.status === "terminal" ? child.terminal || "stopped"
        : child.status === "started" || child.status === "usage" ? "active" : child.status,
      tokens_used: typeof child.usage?.inputTokens === "number" && typeof child.usage?.outputTokens === "number"
        ? child.usage.inputTokens + child.usage.outputTokens : undefined,
    })),
  };
}

/** The row already names the tool. Show why it stopped: the reported reason,
 *  the server's one-line summary, else the tail of what the tool printed. */
function museToolFailureMessage(item: Record<string, any>): string {
  const reason = typeof item.failureReason === "string" ? item.failureReason.trim() : "";
  if (reason) return reason;
  const fallback = typeof item.fallbackText === "string" ? item.fallbackText.trim() : "";
  if (fallback) return fallback;
  if (typeof item.visibleOutput === "string") {
    const lines = item.visibleOutput.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (lines.length) return lines.slice(-MUSE_FAILURE_OUTPUT_LINES).join("\n");
  }
  const status = typeof item.status === "string" && item.status.trim() ? item.status.trim() : "failed";
  return `Muse reported "${status}" without a reason.`;
}

/** A single session's raw MSP stream, independent of transport and SDK folds. */
// Muse's shell tool is `bash` or, on Windows, `powershell`; `search` is its grep/glob.
const MUSE_TOOL_KINDS: Record<string, "execute" | "search"> = { bash: "execute", powershell: "execute", search: "search" };
function museToolKind(tool: unknown): "execute" | "search" | "other" {
  return typeof tool === "string" && Object.hasOwn(MUSE_TOOL_KINDS, tool) ? MUSE_TOOL_KINDS[tool] : "other";
}

export class Projection {
  private readonly items = new Map<string, ItemState>();
  private readonly replyTurns = new Map<string, string>();
  private readonly stopTargets = new Map<string, string>();
  /** Workflow runs that have ended, with Muse's terminal status. */
  private readonly endedWorkflows = new Map<string, string>();
  private readonly nativeSubagents = new Map<string, string>();
  private readonly nativeResults = new Map<string, { status: string; text?: string }>();
  stopWorkflows = false;
  stopSubagents = false;
  stopBackgroundCommands = false;
  forkIds = false;
  /** The reasoning item that last emitted thinking, if any. */
  private lastThoughtItem?: string;
  constructor(
    private readonly emit: (update: SessionUpdate) => void,
    private readonly log: (message: string) => void,
    private readonly onSubagentActivity?: (cardId: string, childSessionId: string, terminal: boolean) => void,
  ) {}

  clear(): void {
    this.items.clear(); this.replyTurns.clear(); this.stopTargets.clear(); this.endedWorkflows.clear();
    this.nativeSubagents.clear(); this.nativeResults.clear();
    this.lastThoughtItem = undefined;
  }

  replyTurnId(messageId: string): string | undefined { return this.replyTurns.get(messageId); }

  stopTarget(kind: "workflow" | "subagent" | "backgroundCommand", id: string): string | undefined {
    return this.stopTargets.get(`${kind}:${id}`);
  }

  private recordStopTarget(kind: "workflow" | "subagent" | "backgroundCommand", id: string, target: unknown): boolean {
    const key = `${kind}:${id}`;
    if (typeof target === "string" && target.trim()) {
      this.stopTargets.set(key, target);
      return true;
    }
    this.stopTargets.delete(key);
    return false;
  }

  private projectSubagent(id: string, state: ItemState, item: Record<string, any>, live: boolean): void {
    const first = !state.toolCallId;
    const toolCallId = state.toolCallId ??= `muse-subagent:${id}`;
    const result = !state.workflowRunId ? this.nativeResults.get(item.subagentId) : undefined;
    // A workflow agent's last own update can still say inProgress after its
    // run has ended (observed when Stop cancels the run): the run's end is its end.
    // Native result snapshots can also retain inProgress after the work ends.
    let museStatus: string = item.status;
    if (museStatus === "inProgress") {
      if (state.workflowRunId) museStatus = this.endedWorkflows.get(state.workflowRunId) ?? museStatus;
      else if (result) museStatus = result.status;
      else if (item.controlStatus === "resultReady") museStatus = item.result?.errorKind ? "failed" : "completed";
    }
    state.delegationTerminal = museStatus !== "inProgress";
    // Stopping one agent of a workflow ended its whole run (observed, Muse 1.4.24),
    // so a workflow's agents stop only with their run. A native spawn has no run id.
    const canStop = this.recordStopTarget("subagent", toolCallId,
      live && this.stopSubagents && !state.delegationTerminal && !state.workflowRunId ? item.subagentId : undefined);
    const cancelled = museStatus === "cancelled";
    const stoppedOrDone = cancelled || museStatus === "completed";
    const status = !state.delegationTerminal ? "in_progress" : stoppedOrDone ? "completed" : "failed";
    const output = item.result?.text || result?.text || item.result?.summary
      || (status === "failed" ? museToolFailureMessage({ ...item, status: museStatus }) : "");
    const usage = item.usage;
    const tokens = typeof usage?.inputTokens === "number" && typeof usage?.outputTokens === "number"
      ? usage.inputTokens + usage.outputTokens : undefined;
    this.emit({ sessionUpdate: first ? "tool_call" : "tool_call_update", toolCallId,
      title: subagentTitle(item), kind: "think", status, rawInput: { prompt: item.objective },
      rawOutput: { output }, _meta: { "muse/subagent": true, "muse/cancelled": cancelled, "muse/canStop": canStop,
        subagentStatusAuthoritative: true, subagentUsage: { durationMs: item.durationMs, tokens } } });
    this.linkChild(state, item);
  }

  private linkChild(state: ItemState, item: Record<string, any>): void {
    if (typeof item.childSessionId === "string" && item.childSessionId) state.childSessionId ??= item.childSessionId;
    if (state.toolCallId && state.childSessionId) {
      this.onSubagentActivity?.(state.toolCallId, state.childSessionId, state.delegationTerminal === true);
    }
  }

  private acceptNativeResult(item: Record<string, any>, live: boolean): void {
    const { subagentId, resultStatus, text } = item;
    if (typeof subagentId !== "string" || typeof resultStatus !== "string" || !resultStatus || resultStatus === "inProgress") return;
    this.nativeResults.set(subagentId, { status: resultStatus, text: typeof text === "string" ? text : undefined });
    const id = this.nativeSubagents.get(subagentId);
    const state = id === undefined ? undefined : this.items.get(id);
    if (id !== undefined && state?.lastItem && !state.workflowRunId && state.lastItem.status === "inProgress") {
      this.projectSubagent(id, state, state.lastItem, live);
    }
  }

  /** Settle the cards of a run's agents that are still open when the run ends. */
  private settleWorkflowAgents(runId: string, status: string): void {
    this.endedWorkflows.set(runId, status);
    for (const [id, state] of this.items) {
      if (state.kind === "subagent" && state.workflowRunId === runId && !state.delegationTerminal && state.lastItem) {
        this.projectSubagent(id, state, state.lastItem, false);
      }
    }
  }

  private append(state: ItemState, id: string, field: "text" | "output", text: string): void {
    const previous = state[field];
    if (field === "output" && state.kind === "toolCall" && state.shellCommand) {
      if (state.shellTerminal) return;
      if (text === previous) return;
      state.output = text;
      // Tool content is a replacement snapshot, including prefix revisions.
      this.emit({ sessionUpdate: "tool_call_update", toolCallId: state.toolCallId!,
        content: [{ type: "content", content: { type: "text", text } }] });
      return;
    }
    if (text === previous || previous.startsWith(text)) return;
    if (!text.startsWith(previous)) {
      // An append-only channel cannot represent a revision of an emitted prefix.
      this.log(`Muse projection: prefix-changing ${field} revision for item ${id}`);
      return;
    }
    const suffix = text.slice(previous.length);
    state[field] = text;
    if (field === "text" && (state.kind === "agentMessage" || state.kind === undefined)) {
      this.emit({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: suffix },
        messageId: id });
    } else if (field === "output" && state.kind === "toolCall") {
      this.emit({ sessionUpdate: "tool_call_update", toolCallId: state.toolCallId!,
        content: [{ type: "content", content: { type: "text", text } }] });
    }
  }

  /**
   * Muse's reasoning summary as ACP thinking (#207): the same
   * `agent_thought_chunk` the other agents send, so "Show thinking traces"
   * shows it. Parts are joined with a blank line; only new text is emitted.
   */
  private think(state: ItemState, id: string): void {
    const joined = state.parts.filter((part) => part).join("\n\n");
    if (joined === state.thought || state.thought.startsWith(joined)) return;
    if (!joined.startsWith(state.thought)) {
      this.log(`Muse projection: prefix-changing reasoning revision for item ${id}`);
      return;
    }
    let suffix = joined.slice(state.thought.length);
    state.thought = joined;
    // Consecutive reasoning items can share a renderer block, so retain their
    // paragraph boundary. A block the renderer has just started drops the
    // leading break itself (appendThought).
    if (this.lastThoughtItem !== undefined && this.lastThoughtItem !== id) suffix = `\n\n${suffix}`;
    this.lastThoughtItem = id;
    this.emit({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: suffix } });
  }

  acceptHistory(item: Record<string, any>): void {
    if (item.kind === "userMessage" && typeof item.text === "string") {
      // Reuse the host's replay-only steer envelope and keep the authored text
      // out of the fork boundary logic for ordinary prompts.
      const text = item.steered ? `The user sent a message while you were working:\n${item.text}` : item.text;
      this.emit({ sessionUpdate: "user_message_chunk", content: { type: "text", text },
        ...(this.forkIds && typeof item.itemId === "string" ? { messageId: item.itemId } : {}) });
    }
    this.accept("item/completed", { item }, false);
  }

  accept(method: string, params: Record<string, any>, live = true): void {
    if (method === "session/contextUsage") {
      this.emit({ sessionUpdate: "usage_update", used: params.usedTokens, size: params.windowTokens });
      return;
    }
    if (method === "item/delta") {
      const id = params.itemId;
      if (typeof id !== "string" || typeof params.delta !== "string") return;
      let state = this.items.get(id);
      if (!state) {
        // Muse may send an answer delta without a preceding item/started.
        state = newItemState();
        this.items.set(id, state);
      }
      if (state.kind === "reminderChild" || state.kind === "hiddenTool") return;
      const field: string = params.field ?? "text";
      const part = /^summary\.(\d+)$/.exec(field);
      if (part && (state.kind === "reasoning" || state.kind === undefined)) {
        const n = Number(part[1]);
        state.parts[n] = (state.parts[n] ?? "") + params.delta;
        this.think(state, id);
      } else if (field === "text" || field === "output") this.append(state, id, field, state[field] + params.delta);
      return;
    }
    if (!["item/started", "item/updated", "item/completed"].includes(method)) return;
    const item = params.item;
    if (!item || typeof item.itemId !== "string" || typeof item.revision !== "number") return;
    const id = item.itemId;
    let state = this.items.get(id);
    if (!state) {
      state = newItemState();
      this.items.set(id, state);
    }
    if (item.revision <= state.revision) return;
    if (state.shellTerminal && item.kind === "toolCall" && item.status === "inProgress") return;
    state.revision = item.revision;
    if (state.delegationTerminal && item.status === "inProgress" &&
        !(item.kind === "subagent" && !state.workflowRunId && state.lastItem?.status === "inProgress" && item.controlStatus === "resultReady")) {
      if (item.kind === "subagent" && !state.childSessionId) this.linkChild(state, item);
      return;
    }
    state.kind = item.kind;
    if (this.forkIds && item.kind === "agentMessage" && typeof item.turnId === "string" && item.turnId) {
      this.replyTurns.set(id, item.turnId);
    }
    if (item.kind === "reminderChild") return;
    if (item.kind === "workflow") {
      const workflow = workflowUpdate(item);
      // Keep ACP schema-valid: provider metadata carries the rollup to our
      // backend, which emits the existing runProgress presentation message.
      if (workflow) {
        state.delegationTerminal = item.status !== "inProgress";
        if (this.recordStopTarget("workflow", item.workflowRunId,
          live && this.stopWorkflows && !state.delegationTerminal ? item.workflowRunId : undefined)) {
          workflow.stopAvailable = true;
        }
        this.emit({ sessionUpdate: "session_info_update", _meta: { "muse/workflow": workflow } });
        if (state.delegationTerminal) this.settleWorkflowAgents(item.workflowRunId, item.status);
      }
    } else if (item.kind === "subagent") {
      state.lastItem = item;
      if (typeof item.workflowRunId === "string" && item.workflowRunId) state.workflowRunId = item.workflowRunId;
      if (!state.workflowRunId && typeof item.subagentId === "string") this.nativeSubagents.set(item.subagentId, id);
      this.projectSubagent(id, state, item, live);
    } else if (item.kind === "subagentResult") {
      this.acceptNativeResult(item, live);
    } else if (item.kind === "toolCall") {
      if (typeof item.tool === "string" && (item.tool === MUSE_RESULT_HANDOFF_TOOL
        || (item.tool.startsWith("subagent_") && !MUSE_MESSAGE_TOOLS.has(item.tool)))) {
        state.kind = "hiddenTool";
        return;
      }
      const first = !state.toolCallId;
      state.toolCallId = item.callId || id;
      // MSP's open enum has exactly one nonterminal value. ACP has no
      // terminal-unknown status: use its non-success terminal. The reason
      // stays on rawOutput.message, which is what the row reads first.
      // Muse 1.5.1 reports managed shell handoff on the full item revision.
      // Its older MSP schema also defines the boolean background marker.
      const kind = museToolKind(item.tool);
      state.shellCommand = kind === "execute";
      if (live && kind === "execute" && (item.backgroundStatus?.state === "backgrounded" || item.background === true)) {
        state.backgroundCommand = true;
      }
      const backgroundCommand = live && state.backgroundCommand ? {
        taskId: id,
        status: item.status === "inProgress" ? "running" : item.status === "completed" ? "completed"
          : item.status === "cancelled" ? "cancelled" : "failed",
        canStop: this.recordStopTarget("backgroundCommand", id,
          this.stopBackgroundCommands && item.status === "inProgress" ? id : undefined),
        exitCode: Number.isSafeInteger(item.exitCode) ? item.exitCode : undefined,
      } : undefined;
      const status = item.status === "inProgress" ? "in_progress"
        : item.status === "completed" || (backgroundCommand && item.status === "cancelled") ? "completed" : "failed";
      // Output has to ride the update whose status is completed. The row
      // fills its output box only from that update, and a later content-only
      // update is not merged. A failed command also carries `output` (what
      // it printed, or "") beside `message`. Replay commandOutput has no
      // toolCallId and is served to the oldest row with that command which
      // has not received output yet, so every run emits its own.
      const printed = typeof item.visibleOutput === "string" ? item.visibleOutput : undefined;
      const visible = status === "completed" ? printed : undefined;
      const presentation: SessionUpdate = { sessionUpdate: first ? "tool_call" : "tool_call_update",
        toolCallId: state.toolCallId!, title: item.tool || "Muse tool",
        kind, status, rawInput: parseToolInput(item.args),
        ...(backgroundCommand ? { _meta: { "muse/backgroundCommand": backgroundCommand } } : {}),
        rawOutput: status === "failed" ? { message: museToolFailureMessage(item), output: printed ?? "" }
          : visible !== undefined ? { output: visible } : undefined,
        ...(visible !== undefined ? { content: [{ type: "content", content: { type: "text", text: visible } }] } : {}),
      };
      // Repeated in-progress revisions can differ only in stdout. Avoid
      // repainting the tool row and storing redundant lifecycle frames.
      const signature = kind === "execute" && live && status === "in_progress"
        ? JSON.stringify({ ...presentation, sessionUpdate: "tool_call_update" }) : undefined;
      if (!signature || signature !== state.shellPresentation) this.emit(presentation);
      state.shellPresentation = signature;
      if (typeof item.visibleOutput === "string") {
        // A terminal shell result already carries its authoritative output.
        if (kind === "execute" && live && status !== "in_progress") state.output = item.visibleOutput;
        else this.append(state, id, "output", item.visibleOutput);
      }
      if (kind === "execute" && status !== "in_progress") state.shellTerminal = true;
    } else if (item.kind === "agentMessage" && typeof item.text === "string") {
      this.append(state, id, "text", item.text);
    } else if (item.kind === "reasoning" && Array.isArray(item.summary)) {
      state.parts = item.summary.map((part: unknown) => (typeof part === "string" ? part : ""));
      this.think(state, id);
    }
  }
}
