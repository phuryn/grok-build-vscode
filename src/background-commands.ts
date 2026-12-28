import type { BackgroundCommand, HostMsg } from "./protocol";

type Status = BackgroundCommand["status"];
type Snapshot = Extract<HostMsg, { type: "backgroundCommands" }>;

interface Task {
  toolCallId?: string;
  status: Status;
  startedAt: number;
  reportedStart?: number;
  endedAt?: number;
  exitCode?: number;
  command?: string;
  purpose?: string;
  stopToken?: string;
  canStop?: boolean;
  stopRequested?: boolean;
}

function isTerminal(status: Status): boolean {
  return status === "finished" || status === "failed" || status === "stopped";
}

function endedOnItsOwn(status: Status): boolean {
  return status === "finished" || status === "failed";
}

function statusOf(value: unknown): Status {
  switch (value) {
    case "running": return "running";
    case "completed": return "finished";
    case "failed": return "failed";
    case "stopped":
    case "cancelled":
    case "killed": return "stopped";
    default: return "unavailable";
  }
}

/** Live shell commands belong to one ACP process and one conversation. */
export class BackgroundCommands {
  private readonly tasks = new Map<string, Task>();
  private readonly awaitingReply = new Set<string>();
  /** The task each recent Claude call's structured result says it started, or null. */
  private readonly startedByCall = new Map<string, string | null>();
  private followingUp = false;

  constructor(private readonly changed: () => void) {}

  reset(): void {
    const hadRows = [...this.tasks.values()].some(task => task.toolCallId);
    this.tasks.clear();
    this.awaitingReply.clear();
    this.startedByCall.clear();
    this.followingUp = false;
    if (hadRows) this.changed();
  }

  disconnect(): void {
    this.awaitingReply.clear();
    this.followingUp = false;
    let changed = false;
    for (const [id, task] of this.tasks) {
      if (task.status === "running") changed = this.set(id, { ...task, status: "unavailable", stopToken: undefined }) || changed;
    }
    if (changed) this.changed();
  }

  snapshot(now = performance.now()): Snapshot {
    const commands: BackgroundCommand[] = [];
    for (const task of [...this.tasks.values()].reverse().sort((a, b) => b.startedAt - a.startedAt)) {
      if (!task.toolCallId) continue;
      const { toolCallId, status, command, purpose, exitCode, stopToken } = task;
      commands.push({ toolCallId, status, command, purpose, exitCode, stopToken,
        elapsedMs: Math.max(0, Math.floor((task.endedAt ?? now) - task.startedAt)) });
    }
    return { type: "backgroundCommands", commands };
  }

  hasRunningCommand(): boolean {
    for (const task of this.tasks.values()) {
      if (task.toolCallId && task.status === "running") return true;
    }
    return false;
  }

  hasPendingReply(): boolean {
    return this.awaitingReply.size > 0;
  }

  taskToStop(toolCallId: string): string | undefined {
    return [...this.tasks].find(([, task]) => task.toolCallId === toolCallId
      && task.status === "running" && task.canStop)?.[0];
  }

  requestedStop(id: string, requested: boolean): void {
    const task = this.tasks.get(id);
    if (task?.status === "running") task.stopRequested = requested;
  }

  acceptCodex(update: any, stopToken: (id: string, running: boolean) => string | undefined): boolean {
    const callId = stringValue(update?.toolCallId);
    if (!callId) return false;
    const previous = this.tasks.get(callId);
    if (update.sessionUpdate === "async_task_spawned" && update.taskType === "shell"
        && update.asyncTaskId === callId && !previous) {
      const canStop = update.canStop === true;
      if (this.set(callId, { toolCallId: callId, status: "running", startedAt: performance.now(),
        command: stringValue(update.name), canStop, stopToken: stopToken(callId, canStop) }, false)) this.changed();
    } else if (previous && update.sessionUpdate === "async_task_state_update" && update.asyncTaskId === callId
        && previous.status === "running") {
      const status = statusOf(update.state);
      if (isTerminal(status) && this.set(callId, { ...previous, status, stopToken: stopToken(callId, false) }, false)) this.changed();
    } else if (previous && update.sessionUpdate === "tool_call_update"
        && ["completed", "failed", "cancelled"].includes(update.status)) {
      const exit = update.rawOutput?.exit_code ?? update._meta?.terminal_exit?.exit_code;
      const exitCode = Number.isSafeInteger(exit) ? exit : previous.exitCode;
      // The adapter may infer a stopped edge when a terminal disappears from
      // its live list. The exec result settles natural exits; a requested
      // termination returns failed/-1 on the tool rail.
      const status = previous.stopRequested && (previous.status === "stopped" || exitCode === -1)
        ? "stopped" : update.status === "completed" && (exitCode === undefined || exitCode === 0)
          ? "finished" : update.status === "cancelled" ? "stopped" : "failed";
      if (this.set(callId, { ...previous, status, exitCode, stopToken: stopToken(callId, false) }, false)) this.changed();
      return status === "stopped";
    }
    return false;
  }

  acceptClaude(update: any, stopToken: (id: string, running: boolean) => string | undefined): void {
    // The adapter also reads a launch out of any output that quotes Claude
    // Code's receipt line. A call's structured result names the task it really
    // started, asked for or moved to the background at its timeout; it can
    // arrive before or after the adapter links a task to that call. The
    // adapter's progress beats for a long call (status in_progress, elapsed
    // seconds only) come before that result and are not one.
    const response = update?.sessionUpdate === "tool_call_update" && update.status !== "in_progress"
      ? update._meta?.claudeCode?.toolResponse : undefined;
    if (response && typeof response === "object" && typeof update.toolCallId === "string" && update.toolCallId) {
      const started = typeof response.backgroundTaskId === "string" && response.backgroundTaskId
        ? response.backgroundTaskId : null;
      this.startedByCall.delete(update.toolCallId);
      this.startedByCall.set(update.toolCallId, started);
      if (this.startedByCall.size > 32) this.startedByCall.delete(this.startedByCall.keys().next().value!);
      for (const [id, task] of this.tasks) {
        if (task.toolCallId === update.toolCallId && id !== started) this.drop(id, task, stopToken);
      }
      return;
    }
    if (update?.sessionUpdate !== "async_task_spawned" && update?.sessionUpdate !== "async_task_progress"
        && update?.sessionUpdate !== "async_task_state_update") return;
    const id = update?.asyncTaskId;
    if (typeof id !== "string" || !id) return;
    const previous = this.tasks.get(id);
    const spawned = update.sessionUpdate === "async_task_spawned" && update.taskType === "shell";
    if (!spawned && (!previous || update.sessionUpdate === "async_task_spawned")) return;
    const task: Task = previous ?? {
      status: "running", startedAt: performance.now(), canStop: update.canStop === true,
      purpose: typeof update.description === "string" ? update.description : undefined,
    };
    // Keep the first link: a later receipt quoted by another call must not move it.
    const toolCallId = task.toolCallId
      ?? (typeof update.toolCallId === "string" && update.toolCallId ? update.toolCallId : undefined);
    const started = toolCallId === undefined ? undefined : this.startedByCall.get(toolCallId);
    if (started !== undefined && started !== id) {
      this.drop(id, task, stopToken);
      return;
    }
    const status = update.sessionUpdate === "async_task_state_update" && update.state !== undefined
      ? statusOf(update.state) : task.status;
    // The adapter can correct a stopped edge it derived from a live-task level
    // with the task's own terminal event.
    if (isTerminal(task.status) && status !== task.status && task.status !== "stopped") return;
    const token = toolCallId && task.canStop ? stopToken(toolCallId, status === "running") : undefined;
    if (this.set(id, { ...task, toolCallId, status, stopToken: token })) this.changed();
  }

  acceptGrokReceipt(update: any, stopToken?: (id: string, running: boolean) => string | undefined): void {
    const output = update?.rawOutput;
    const id = output?.task_id;
    const toolCallId = update?.toolCallId;
    if (output?.type !== "BackgroundTaskStarted" || typeof id !== "string" || !id
        || (output.task_type && !["bash", "shell", "pwsh", "powershell"].includes(output.task_type))
        || typeof toolCallId !== "string" || !toolCallId) return;
    const task = this.tasks.get(id) ?? { status: statusOf(output.status), startedAt: performance.now() };
    if (task.toolCallId && task.toolCallId !== toolCallId) return;
    const token = stopToken?.(toolCallId, task.status === "running");
    if (this.set(id, { ...task, toolCallId, command: task.command ?? stringValue(output.command),
      canStop: !!token, stopToken: token })) this.changed();
  }

  /** Release is the last chance to read the host's terminal result. */
  releaseGrok(toolCallId: string, exitCode: number | null, stopToken: (id: string, running: boolean) => string | undefined): boolean {
    const entry = [...this.tasks].find(([, task]) => task.toolCallId === toolCallId);
    if (!entry) return false;
    const [id, task] = entry;
    const stopped = task.stopRequested === true && exitCode !== 0;
    stopToken(toolCallId, false);
    if (this.set(id, { ...task, canStop: false, stopToken: undefined,
      ...(stopped ? { status: "stopped", exitCode: exitCode ?? undefined } : {}) })) this.changed();
    return stopped;
  }

  acceptMuse(update: any, stopToken: (id: string, running: boolean) => string | undefined): void {
    const meta = update?._meta?.["muse/backgroundCommand"];
    const id = stringValue(meta?.taskId);
    const toolCallId = stringValue(update?.toolCallId);
    if (!id || !toolCallId || update.kind !== "execute") return;
    const reported = statusOf(meta.status);
    const status = reported === "finished" && Number.isSafeInteger(meta.exitCode) && meta.exitCode !== 0 ? "failed" : reported;
    if (status === "unavailable") return;
    const previous = this.tasks.get(id);
    if (!previous && status !== "running") return;
    if (previous && (previous.toolCallId !== toolCallId || isTerminal(previous.status))) return;
    const canStop = meta.canStop === true && status === "running";
    const token = stopToken(toolCallId, canStop);
    if (this.set(id, {
      ...previous, toolCallId, status, canStop, stopToken: token,
      startedAt: previous?.startedAt ?? performance.now(),
      command: stringValue(update.rawInput?.command) ?? previous?.command,
      purpose: stringValue(update.rawInput?.description) ?? previous?.purpose,
      exitCode: Number.isSafeInteger(meta.exitCode) ? meta.exitCode : previous?.exitCode,
    })) this.changed();
  }

  acceptGrokSnapshot(tasks: unknown, stopToken?: (id: string, running: boolean) => string | undefined): void {
    if (!Array.isArray(tasks)) return;
    const now = performance.now();
    const wallTime = Date.now();
    const seen = new Set<string>();
    let changed = false;
    for (const entry of tasks) {
      const id = entry?.task_id;
      if (typeof id !== "string" || !id) continue;
      seen.add(id);
      const previous = this.tasks.get(id);
      const reportedStatus = statusOf(entry.status);
      if (previous && isTerminal(previous.status) && !isTerminal(reportedStatus)) continue;
      const exitCode = Number.isSafeInteger(entry.exit_code) ? entry.exit_code : previous?.exitCode;
      const status = previous?.stopRequested && isTerminal(reportedStatus) && exitCode !== 0
        ? "stopped" : reportedStatus === "finished" && exitCode !== undefined && exitCode !== 0
        ? "failed" : reportedStatus;
      if (previous && isTerminal(previous.status) && previous.status !== status
          && !(previous.status === "finished" && status === "failed" && exitCode !== undefined)) continue;
      const started = Date.parse(entry.started_at);
      const ended = Date.parse(entry.ended_at);
      const reportedStart = Number.isFinite(started) ? started : previous?.reportedStart;
      const startedAt = reportedStart !== undefined && reportedStart !== previous?.reportedStart
        ? now - Math.max(0, wallTime - started) : previous?.startedAt ?? now;
      const token = previous?.toolCallId && stopToken?.(previous.toolCallId, status === "running");
      changed = this.set(id, {
        ...previous, startedAt, reportedStart, status,
        canStop: !!token, stopToken: token || undefined,
        ...(Number.isFinite(ended)
          ? { endedAt: reportedStart === undefined ? now : startedAt + Math.max(0, ended - reportedStart) } : {}),
        command: stringValue(entry.command) ?? previous?.command,
        purpose: stringValue(entry.description) ?? previous?.purpose,
        exitCode,
      }) || changed;
    }
    for (const [id, task] of this.tasks) {
      if (!seen.has(id) && task.status === "running") {
        if (task.toolCallId) stopToken?.(task.toolCallId, false);
        changed = this.set(id, { ...task, status: "unavailable", canStop: false, stopToken: undefined }) || changed;
      }
    }
    if (changed) this.changed();
  }

  beginFollowUp(): boolean {
    if (!this.awaitingReply.size || this.followingUp) return false;
    this.followingUp = true;
    return true;
  }

  endFollowUp(taskId?: string): boolean {
    const pending = this.hasPendingReply();
    if (taskId !== undefined) {
      if (!this.awaitingReply.delete(taskId)) return false;
    } else {
      this.awaitingReply.clear();
    }
    const started = this.followingUp;
    this.followingUp = false;
    // A reply can end without a message chunk or a separate follow-up turn.
    if (pending && !started && !this.hasPendingReply()) this.changed();
    return started;
  }

  private drop(id: string, task: Task, stopToken: (id: string, running: boolean) => string | undefined): void {
    this.tasks.delete(id);
    this.awaitingReply.delete(id);
    if (task.toolCallId && task.stopToken) stopToken(task.toolCallId, false);
    if (task.toolCallId) this.changed();
  }

  private set(id: string, next: Task, expectsFollowUp = true): boolean {
    const previous = this.tasks.get(id);
    if (next.status === "running") next.endedAt = undefined;
    else next.endedAt ??= previous?.endedAt ?? performance.now();
    // A finished or failed command gets the agent's own reply. One stopped by
    // hand may get none, and a reply that never comes would hold a turn open.
    if (expectsFollowUp && next.toolCallId && endedOnItsOwn(next.status)
        && (!previous?.toolCallId || !endedOnItsOwn(previous.status))) this.awaitingReply.add(id);
    this.tasks.set(id, next);
    return !!next.toolCallId && (!previous || next.toolCallId !== previous.toolCallId || next.status !== previous.status
      || next.exitCode !== previous.exitCode || next.stopToken !== previous.stopToken
      || next.purpose !== previous.purpose || next.command !== previous.command || next.startedAt !== previous.startedAt);
  }
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}
