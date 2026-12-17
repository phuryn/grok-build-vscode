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
  private readonly backgroundLaunches = new Set<string>();
  private followingUp = false;

  constructor(private readonly changed: () => void) {}

  reset(): void {
    const hadRows = [...this.tasks.values()].some(task => task.toolCallId);
    this.tasks.clear();
    this.awaitingReply.clear();
    this.backgroundLaunches.clear();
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

  taskToStop(toolCallId: string): string | undefined {
    return [...this.tasks].find(([, task]) => task.toolCallId === toolCallId
      && task.status === "running" && task.canStop)?.[0];
  }

  acceptClaude(update: any, stopToken: (id: string, running: boolean) => string | undefined): void {
    // Claude streams a call's input before the task events that link to it.
    if ((update?.sessionUpdate === "tool_call" || update?.sessionUpdate === "tool_call_update")
        && typeof update.toolCallId === "string" && update.rawInput?.run_in_background === true) {
      this.backgroundLaunches.add(update.toolCallId);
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
    const toolCallId = typeof update.toolCallId === "string" && update.toolCallId ? update.toolCallId : task.toolCallId;
    if (task.toolCallId && toolCallId !== task.toolCallId) return;
    // The adapter also reads a launch out of any Bash output that quotes Claude
    // Code's receipt line. Only a call that asked to run in the background counts.
    if (toolCallId && !this.backgroundLaunches.has(toolCallId)) {
      this.tasks.delete(id);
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

  acceptGrokReceipt(update: any): void {
    const output = update?.rawOutput;
    const id = output?.task_id;
    const toolCallId = update?.toolCallId;
    if (output?.type !== "BackgroundTaskStarted" || typeof id !== "string" || !id
        || (output.task_type && !["bash", "shell", "pwsh", "powershell"].includes(output.task_type))
        || typeof toolCallId !== "string" || !toolCallId) return;
    const task = this.tasks.get(id) ?? { status: statusOf(output.status), startedAt: performance.now() };
    if (task.toolCallId && task.toolCallId !== toolCallId) return;
    if (this.set(id, { ...task, toolCallId, command: task.command ?? stringValue(output.command) })) this.changed();
  }

  acceptGrokSnapshot(tasks: unknown): void {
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
      const status = reportedStatus === "finished" && exitCode !== undefined && exitCode !== 0
        ? "failed" : reportedStatus;
      if (previous && isTerminal(previous.status) && previous.status !== status
          && !(previous.status === "finished" && status === "failed" && exitCode !== undefined)) continue;
      const started = Date.parse(entry.started_at);
      const ended = Date.parse(entry.ended_at);
      const reportedStart = Number.isFinite(started) ? started : previous?.reportedStart;
      const startedAt = reportedStart !== undefined && reportedStart !== previous?.reportedStart
        ? now - Math.max(0, wallTime - started) : previous?.startedAt ?? now;
      changed = this.set(id, {
        ...previous, startedAt, reportedStart, status,
        ...(Number.isFinite(ended)
          ? { endedAt: reportedStart === undefined ? now : startedAt + Math.max(0, ended - reportedStart) } : {}),
        command: stringValue(entry.command) ?? previous?.command,
        purpose: stringValue(entry.description) ?? previous?.purpose,
        exitCode,
      }) || changed;
    }
    for (const [id, task] of this.tasks) {
      if (!seen.has(id) && task.status === "running") changed = this.set(id, { ...task, status: "unavailable" }) || changed;
    }
    if (changed) this.changed();
  }

  beginFollowUp(): boolean {
    if (!this.awaitingReply.size || this.followingUp) return false;
    this.followingUp = true;
    return true;
  }

  endFollowUp(taskId?: string): boolean {
    if (taskId !== undefined) {
      if (!this.awaitingReply.delete(taskId)) return false;
    } else {
      this.awaitingReply.clear();
    }
    const started = this.followingUp;
    this.followingUp = false;
    return started;
  }

  private set(id: string, next: Task): boolean {
    const previous = this.tasks.get(id);
    if (next.status === "running") next.endedAt = undefined;
    else next.endedAt ??= previous?.endedAt ?? performance.now();
    // A finished or failed command gets the agent's own reply. One stopped by
    // hand may get none, and a reply that never comes would hold a turn open.
    if (next.toolCallId && endedOnItsOwn(next.status)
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
