import type { HostMsg, ToolCallPayload } from "./protocol";

const { isSubagentToolCall, parseSubagentTaskResult, subagentCallConfirmsBackground, subagentIsRunning, subagentLabel } = require("../media/webview-helpers.js") as {
  isSubagentToolCall(call: ToolCallPayload): boolean;
  subagentCallConfirmsBackground(call: ToolCallPayload): boolean;
  subagentIsRunning(evidence: { exited?: boolean; done?: boolean; helperState?: string; backgroundObserved?: boolean }): boolean;
  parseSubagentTaskResult(text: string): { taskId: string; status: string } | null;
  subagentLabel(call: ToolCallPayload): string;
};

type WorkflowFrame = Extract<HostMsg, { type: "runProgress" }>;
type SubagentFrame = Extract<HostMsg, { type: "subagentUpdate" }>;
type Subagent = {
  index: number;
  call: ToolCallPayload;
  replayed: boolean;
  childId?: string;
  subagentId?: string;
  taskId?: string;
  observed: boolean;
  done: boolean;
};

function record(value: unknown): Record<string, any> {
  return value && typeof value === "object" ? value as Record<string, any> : {};
}

function string(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

/** A task poll ends a task unless it reports the task is still going. Grok's
 * poll can wait and then answer `status: "running"`. */
function taskSettled(status: unknown): boolean {
  return !/^(running|pending|queued|in_progress)$/i.test(String(status ?? ""));
}

function outputText(call: ToolCallPayload): string {
  const out = record(call.rawOutput);
  return string(out.output) ?? string(out.text) ?? string(call.rawOutput)
    ?? (Array.isArray(call.content) ? call.content.map(item => item?.content?.text ?? item?.text).find(text => typeof text === "string") : undefined) ?? "";
}

function observeCall(agent: Subagent, call: ToolCallPayload, replaying: boolean): void {
  const input = record(call.rawInput);
  const meta = record(call._meta);
  agent.call = {
    ...agent.call, ...call,
    title: call.title || agent.call.title,
    rawInput: { ...record(agent.call.rawInput), ...input },
    _meta: { ...record(agent.call._meta), ...meta },
  };
  agent.subagentId ??= string(call.subagent_id);
  agent.childId ??= string(call.child_session_id) ?? agent.subagentId;
  agent.taskId ??= string(input.task_id);
  if (call.stopAvailable === false) agent.call.stopToken = undefined;
  const status = call.status?.toLowerCase();
  if (status === "background") agent.observed = false;
  else if (subagentCallConfirmsBackground(call)) agent.observed = true;
  if (!/^(completed|failed|cancelled)$/.test(status ?? "") && record(call.rawOutput).type !== "SubagentCompleted") return;
  const output = outputText(call);
  if (/^subagent started in background\b/i.test(output.trim())) {
    const id = /subagent_id:\s*([0-9a-f-]+)/i.exec(output)?.[1];
    agent.subagentId ??= id;
    agent.childId ??= id;
    if (id && !replaying) agent.observed = true;
    return;
  }
  agent.done = true;
}

function compactSubagent(agent: Subagent): ToolCallPayload {
  const input = record(agent.call.rawInput);
  const title = string(input.description) ?? (agent.call.title && !/^(spawn_subagent|run_terminal_command|subagent|task)$/i.test(agent.call.title)
    ? agent.call.title : undefined) ?? string(input.prompt)?.trim().split(/\r?\n/)[0].slice(0, 80) ?? subagentLabel(agent.call);
  return {
    toolCallId: agent.call.toolCallId, kind: "subagent", title, status: "in_progress",
    subagent_id: agent.subagentId, child_session_id: agent.childId,
    rawInput: { task_id: agent.taskId }, stopToken: agent.call.stopToken,
    _meta: { subagentStatusAuthoritative: true, subagentUsage: record(agent.call._meta).subagentUsage },
  };
}

/** Whether a workflow or an observed background child is still running, by the
 * same evidence the remote replay carries across its cut. */
export function hasLiveDelegatedWork(buffer: readonly HostMsg[], scope: "all" | "children" = "all"): boolean {
  return remoteDelegatedWork(buffer, true)(Number.POSITIVE_INFINITY).before
    .some(frame => scope === "all" || frame.type === "subagentUpdate");
}

/** Fold the session's own lifecycle messages, before the remote history cut.
 * An exit retires the owning process's work. Unpinned receipts and unobserved children
 * alone never qualify. The same terminal and exact-ID evidence drives the desk. */
export function remoteDelegatedWork(buffer: readonly HostMsg[], liveClient: boolean, sessionId?: string) {
  const workflows = new Map<string, { index: number; frame: WorkflowFrame }>();
  const agents = new Map<string, Subagent>();
  const helpers = new Map<string, { first: number; index: number; frame: SubagentFrame; running: boolean }>();
  let replaying = false;
  let lastExit = -1;
  for (const [index, msg] of buffer.entries()) {
    if (msg.type === "exit" || msg.type === "clearMessages") {
      workflows.clear();
      agents.clear();
      if (msg.type === "clearMessages") helpers.clear();
      else lastExit = index;
    } else if (msg.type === "historyReplay") {
      replaying = msg.active;
    } else if (msg.type === "runProgress" && msg.update.kind === "workflow") {
      const previous = workflows.get(msg.update.id)?.frame.update;
      if (previous?.revision !== undefined && msg.update.revision !== undefined && msg.update.revision < previous.revision) continue;
      workflows.set(msg.update.id, { index, frame: msg });
    } else if (msg.type === "toolCall" || msg.type === "toolCallUpdate") {
      const { call } = msg;
      const id = call.toolCallId;
      let agent = id ? agents.get(id) : undefined;
      if (!agent && id && msg.type === "toolCall" && isSubagentToolCall(call)) {
        agent = { index, call, replayed: replaying, observed: false, done: false };
        agents.set(id, agent);
      }
      if (agent) observeCall(agent, call, replaying);
      else if (agents.size) {
        // Grok's output poll may be the only terminal observation.
        const out = record(call.rawOutput);
        const results = out.type === "TaskOutput" ? [out.Result, ...(Array.isArray(out.Results) ? out.Results : [])] : [];
        const parsed = parseSubagentTaskResult(outputText(call));
        const ids = results.filter(result => taskSettled(result?.status))
          .map(result => string(result?.task_id ?? result?.taskId)).filter(Boolean);
        if (parsed && taskSettled(parsed.status)) ids.push(parsed.taskId);
        if (!ids.length) continue;
        for (const child of agents.values()) {
          if (ids.some(id => id === child.taskId || id === child.subagentId)) child.done = true;
        }
      }
    } else if (msg.type === "subagentUpdate") {
      if (msg.sessionId !== undefined && msg.sessionId !== sessionId) continue;
      const helper = msg.snapshot;
      if (helper && record(helper._meta).afkPilotHelper === true && helper.toolCallId) {
        const first = helpers.get(helper.toolCallId)?.first ?? index;
        const helperState = record(record(helper._meta).helperCard).state;
        const running = helperState ? subagentIsRunning({ helperState }) : helper.status === "in_progress";
        helpers.set(helper.toolCallId, { first, index, frame: msg, running });
        continue;
      }
      const update = record(msg.update);
      const id = string(update.subagent_id);
      const cards = [...agents.values()];
      if (update.sessionUpdate === "subagent_spawned" && id) {
        const agent = cards.find(card => card.subagentId === id || card.childId === id)
          ?? cards.find(card => !card.subagentId && (replaying || !card.replayed));
        if (!agent) continue;
        agent.subagentId ??= id;
        agent.childId ??= string(update.child_session_id) ?? id;
        if (!replaying) agent.observed = true;
      } else if (update.sessionUpdate === "subagent_finished") {
        const matches = id ? cards.filter(card => card.subagentId === id || card.childId === id)
          : cards.filter(card => !card.done && (replaying || !card.replayed));
        if (matches.length === 1) matches[0].done = true;
      }
    }
  }

  return (start: number, includeHelperHistory = false) => {
    const before: HostMsg[] = [], after: HostMsg[] = [];
    const finishedBeforeWindow = new Set<string>();
    for (const helper of helpers.values()) {
      if (helper.first >= start || helper.index >= start) continue;
      if (includeHelperHistory || helper.running && liveClient && lastExit < helper.index) {
        before.push(sessionId === undefined ? helper.frame : { ...helper.frame, sessionId });
      }
    }
    for (const { index, frame } of workflows.values()) {
      if (index >= start) continue;
      if (frame.update.done) finishedBeforeWindow.add(frame.update.id);
      else if (liveClient && !frame.update.launchOnly) {
        before.push({ type: "runProgress", update: frame.update });
      }
    }
    for (const agent of agents.values()) {
      if (!subagentIsRunning({ exited: !liveClient, done: agent.done, backgroundObserved: agent.observed })) continue;
      const frame: SubagentFrame = { type: "subagentUpdate", snapshot: compactSubagent(agent), liveConfirmation: true,
        ...(sessionId === undefined ? {} : { sessionId }) };
      // Seed a clipped launch before its later frames. Confirm every retained
      // child after replay, including children started in the current turn.
      (agent.index < start ? before : after).push(frame);
    }
    return { before, after, finishedBeforeWindow };
  };
}
