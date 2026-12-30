import { afterEach, describe, expect, it, vi } from "vitest";
import { AcpClient } from "../src/acp";
import { AgyBackend } from "../src/agy-backend";
import { CodexBackend } from "../src/codex-backend";
import { ClaudeBackend } from "../src/claude-backend";
import { DeepSeekBackend } from "../src/deepseek-backend";
import { BackgroundCommands } from "../src/background-commands";
import { OUTBOUND_DISPOSITION, mayDeliverRemoteHostMsg } from "../src/remote-policy";
import type { HostMsg } from "../src/protocol";
import { bootWebview, dispatch, type Harness } from "./webview-harness";
import fixture from "./fixtures/background-commands.json";
import codexCommand from "./fixtures/codex-background-command.json";

const windows: Harness["window"][] = [];
afterEach(() => {
  for (const window of windows.splice(0)) window.happyDOM.abort();
  vi.restoreAllMocks();
});

it("correlates a Grok level before its receipt and treats missing and unknown levels as unavailable", () => {
  let now = 28000;
  const task = fixture.grok.snapshot.tasks[0];
  const wall = Date.parse(task.started_at) + now;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.spyOn(Date, "now").mockImplementation(() => wall + now - 28000);
  const changed = vi.fn();
  const registry = new BackgroundCommands(changed);
  registry.acceptGrokSnapshot([task]);
  expect(registry.snapshot().commands).toEqual([]);
  registry.acceptGrokReceipt(fixture.grok.launch.at(-1));
  expect(registry.snapshot().commands).toMatchObject([{ toolCallId: "terminal-call", status: "running", elapsedMs: 28000 }]);
  now += 1000;
  registry.acceptGrokSnapshot([task]);
  expect(changed).toHaveBeenCalledTimes(1);
  expect(registry.hasRunningCommand()).toBe(true);

  registry.acceptGrokSnapshot([]);
  expect(registry.hasRunningCommand()).toBe(false);
  expect(registry.snapshot().commands).toMatchObject([{ status: "unavailable" }]);
  registry.acceptGrokSnapshot([{ ...task, status: "future-status" }]);
  expect(changed).toHaveBeenCalledTimes(2);
  expect(registry.beginFollowUp()).toBe(false);
  registry.acceptGrokSnapshot([task]);
  expect(registry.snapshot().commands).toMatchObject([{ status: "running", elapsedMs: 29000 }]);

  registry.acceptGrokSnapshot([{ ...fixture.grok.end.tasks[0], exit_code: undefined }]);
  expect(registry.snapshot().commands).toMatchObject([{ status: "finished", exitCode: undefined }]);
  registry.acceptGrokSnapshot([{ ...fixture.grok.end.tasks[0], exit_code: 3 }]);
  registry.acceptGrokSnapshot([task]);
  expect(registry.snapshot().commands).toMatchObject([{ status: "failed", exitCode: 3 }]);
  expect(registry.hasRunningCommand()).toBe(false);
  expect(changed).toHaveBeenCalledTimes(5);
});

it("scopes background state to authorized remote conversations", () => {
  const msg: HostMsg = { type: "backgroundCommands", commands: [] };
  expect(OUTBOUND_DISPOSITION[msg.type]).toBe("mirror");
  expect(mayDeliverRemoteHostMsg(msg, ["/workspace"], "/workspace", (a, b) => a === b)).toBe(true);
  expect(mayDeliverRemoteHostMsg(msg, ["/other"], "/workspace", (a, b) => a === b)).toBe(false);
  expect(mayDeliverRemoteHostMsg(msg, ["/workspace"], undefined, (a, b) => a === b)).toBe(false);
});

it.each([new CodexBackend(), new AgyBackend(), new DeepSeekBackend({ storageRoot: process.cwd() })])("leaves $provider command status on its existing tool rail", backend => {
  const client = new AcpClient({ backend, cwd: process.cwd(), cliPath: "unused", log: vi.fn() });
  client.sessionId = "fixture";
  const changed = vi.fn();
  const tool = vi.fn();
  client.on("backgroundCommands", changed).on("toolCall", tool);
  const wire = (method: string, update: unknown) => (client as any).onLine(JSON.stringify({
    jsonrpc: "2.0", method, params: { sessionId: client.sessionId, update },
  }));
  wire("session/update", { ...fixture.claude.launch[0], status: "in_progress" });
  wire("_x.ai/session_notification", fixture.grok.snapshot);
  for (const frame of fixture.claude.launch.slice(1)) wire("session/update", frame);
  expect(tool).toHaveBeenCalledWith(expect.objectContaining({ status: "in_progress" }));
  expect(changed).not.toHaveBeenCalled();
  expect(client.backgroundCommandSnapshot().commands).toEqual([]);
});

it.each(["claude", "grok", "codex"] as const)("does not revive a %s task recorded in cold history", async provider => {
  const backend = provider === "claude" ? new ClaudeBackend() : provider === "codex" ? new CodexBackend() : undefined;
  if (backend instanceof ClaudeBackend) vi.spyOn(backend, "prepareChildReplay").mockResolvedValue(function* () {});
  const client = new AcpClient({ backend, cwd: process.cwd(), cliPath: "unused", log: vi.fn() });
  const launch = vi.fn();
  client.on("toolCall", launch);
  const snapshot = vi.fn();
  client.on("backgroundCommands", snapshot);
  const wire = (method: string, update: unknown) => (client as any).onLine(JSON.stringify({
    jsonrpc: "2.0", method, params: { sessionId: "fixture", update },
  }));
  vi.spyOn(client, "refreshCommands").mockResolvedValue();
  vi.spyOn(client as any, "refreshContextSelection").mockResolvedValue(undefined);
  vi.spyOn(client as any, "requestSessionWithMcp").mockImplementation(async () => {
    const frames = provider === "codex" ? codexCommand.slice(0, 3) : fixture[provider].launch;
    for (const frame of frames) wire("session/update", frame);
    if (provider === "grok") wire("_x.ai/session_notification", fixture.grok.snapshot);
    return { sessionId: "fixture" };
  });
  await client.loadSession("fixture");
  expect(launch).toHaveBeenCalledTimes(1);
  expect(snapshot).not.toHaveBeenCalled();
  expect(client.backgroundCommandSnapshot().commands).toEqual([]);
});

describe("background command chrome", () => {
  it("uses one monotonic clock, keeps Stop focused through a tick and clears on a session switch", () => {
    let clock = 4200000;
    let tick: (() => void) | undefined;
    const timerId = 773;
    const startTimer = vi.fn();
    const endTimer = vi.fn();
    const h = bootWebview({ remote: true, beforeScripts(window) {
      vi.spyOn(window.performance, "now").mockImplementation(() => clock);
      vi.spyOn((window as any).Date, "now").mockReturnValue(0);
      vi.spyOn(window, "setInterval").mockImplementation((callback, ms) => {
        expect(ms).toBe(1000);
        startTimer();
        tick = callback as () => void;
        return timerId;
      });
      vi.spyOn(window, "clearInterval").mockImplementation(id => {
        if (id === timerId) {
          endTimer();
          tick = undefined;
        }
      });
    } });
    windows.push(h.window);
    const addRow = (id: string) => dispatch(h.window, { type: "toolCall", call: {
      toolCallId: id, kind: "execute", title: "Command", rawInput: { command: "node check.cjs", description: id },
    } });
    const receive = (ids: string[]) => dispatch(h.window, {
      type: "backgroundCommands", commands: ids.map(toolCallId => ({ toolCallId, purpose: toolCallId,
        status: "running", elapsedMs: 62056, stopToken: `stop-${toolCallId}` })),
    });
    addRow("old"); addRow("new");
    receive(["new", "old"]);
    receive(["new", "old"]);
    expect(startTimer).toHaveBeenCalledTimes(1);
    h.doc.querySelector<HTMLButtonElement>(".workflow-pin-summary")!.click();
    const times = () => [...h.doc.querySelectorAll(".workflow-pin-task .delegation-time")].map(el => el.textContent);
    const stop = h.doc.querySelector<HTMLButtonElement>(".workflow-pin-task .delegated-stop")!;
    stop.focus();
    expect(times()).toEqual(["1:02", "1:02"]);
    clock += 3000;
    tick?.();
    expect(times()).toEqual(["1:05", "1:05"]);
    expect(h.doc.activeElement).toBe(stop);
    expect(h.doc.querySelector(".workflow-pin-task .delegated-stop")).toBe(stop);
    const jump = [...h.doc.querySelectorAll<HTMLButtonElement>(".workflow-pin-jump")].find(button => button.getAttribute("aria-label") === "new");
    jump!.click();
    expect(h.doc.activeElement?.querySelector(".tool-item-label")?.textContent).toBe("new");
    dispatch(h.window, { type: "clearMessages" });
    expect(h.doc.querySelector(".workflow-pin")).toBeNull();
    expect(endTimer).toHaveBeenCalledTimes(1);
    dispatch(h.window, { type: "historyReplay", active: true });
    addRow("another chat");
    dispatch(h.window, { type: "historyReplay", active: false });
    expect(h.doc.querySelector(".workflow-pin")).toBeNull();
    expect(h.doc.querySelector(".background-command-row")).toBeNull();
  });
});

it("lets Claude's terminal event correct a stopped edge taken from a live-task level", () => {
  const registry = new BackgroundCommands(vi.fn());
  const token = vi.fn((id: string, running: boolean) => running ? `stop-${id}` : undefined);
  for (const frame of fixture.claude.launch) registry.acceptClaude(frame, token);
  // The adapter closes a task missing from a level as stopped, then corrects it.
  registry.acceptClaude({ sessionUpdate: "async_task_state_update", asyncTaskId: "shell-task", state: "stopped" }, token);
  expect(registry.snapshot().commands).toMatchObject([{ toolCallId: "bash-call", status: "stopped" }]);
  registry.acceptClaude(fixture.claude.end[0], token);
  expect(registry.snapshot().commands).toMatchObject([{ toolCallId: "bash-call", status: "finished" }]);
  // A finished task stays finished.
  registry.acceptClaude({ sessionUpdate: "async_task_state_update", asyncTaskId: "shell-task", state: "failed" }, token);
  expect(registry.snapshot().commands).toMatchObject([{ status: "finished" }]);
  expect(registry.beginFollowUp()).toBe(true);
});

// Claude Code's post-tool hook: the structured result of a call, on its own channel.
const toolResult = (toolCallId: string, backgroundTaskId?: string, extra: object = {}) => ({
  sessionUpdate: "tool_call_update", toolCallId,
  _meta: { claudeCode: { toolName: "Bash", toolResponse: { stdout: "", stderr: "", interrupted: false,
    ...(backgroundTaskId ? { backgroundTaskId } : {}), ...extra } } },
});

it.each(["after", "before"] as const)("drops a launch read out of quoted output, result %s the link", order => {
  const changed = vi.fn();
  const registry = new BackgroundCommands(changed);
  const token = vi.fn((id: string, running: boolean) => running ? `stop-${id}` : undefined);
  const receipt = toolResult("cat-log", undefined, { stdout: "Command running in background with ID: old-task." });
  // A foreground Bash call prints an old log line; the adapter announces it as a launch.
  if (order === "before") registry.acceptClaude(receipt, token);
  registry.acceptClaude({ sessionUpdate: "async_task_spawned", asyncTaskId: "old-task", taskType: "shell",
    description: "cat build.log", canStop: true, toolCallId: "cat-log" }, token);
  registry.acceptClaude({ sessionUpdate: "async_task_progress", asyncTaskId: "old-task", toolCallId: "cat-log" }, token);
  if (order === "after") registry.acceptClaude(receipt, token);
  expect(registry.snapshot().commands).toEqual([]);
  expect(registry.hasRunningCommand()).toBe(false);
  if (order === "after") expect(token).toHaveBeenLastCalledWith("cat-log", false);
  registry.acceptClaude({ sessionUpdate: "async_task_state_update", asyncTaskId: "old-task", state: "completed" }, token);
  expect(registry.snapshot().commands).toEqual([]);
  expect(registry.beginFollowUp()).toBe(false);
});

it("keeps a command Claude Code moved to the background at its timeout", () => {
  const registry = new BackgroundCommands(vi.fn());
  const token = vi.fn((id: string, running: boolean) => running ? `stop-${id}` : undefined);
  registry.acceptClaude({ sessionUpdate: "tool_call", toolCallId: "build", kind: "execute",
    rawInput: { command: "npm run build", description: "Build the app" } }, token);
  registry.acceptClaude({ sessionUpdate: "async_task_spawned", asyncTaskId: "build-task", taskType: "shell",
    description: "Build the app", canStop: true }, token);
  registry.acceptClaude({ sessionUpdate: "async_task_progress", asyncTaskId: "build-task", toolCallId: "build" }, token);
  registry.acceptClaude(toolResult("build", "build-task", { timedOutAfterMs: 120000 }), token);
  expect(registry.snapshot().commands).toMatchObject([{ toolCallId: "build", status: "running", stopToken: "stop-build" }]);
  expect(registry.hasRunningCommand()).toBe(true);
});

it("keeps a timeout launch that Claude Code's progress beats came before", () => {
  const registry = new BackgroundCommands(vi.fn());
  const token = vi.fn((id: string, running: boolean) => running ? `stop-${id}` : undefined);
  // The adapter's tool_progress beat for a long foreground call: not its result.
  const beat = (seconds: number) => ({ sessionUpdate: "tool_call_update", toolCallId: "build", status: "in_progress",
    _meta: { claudeCode: { toolName: "Bash", toolResponse: { elapsedTimeSeconds: seconds } } } });
  registry.acceptClaude({ sessionUpdate: "tool_call", toolCallId: "build", kind: "execute",
    rawInput: { command: "npm run build", description: "Build the app" } }, token);
  for (const seconds of [3, 30, 90]) registry.acceptClaude(beat(seconds), token);
  registry.acceptClaude({ sessionUpdate: "async_task_spawned", asyncTaskId: "build-task", taskType: "shell",
    description: "Build the app", canStop: true, toolCallId: "build" }, token);
  registry.acceptClaude(beat(121), token);
  expect(registry.snapshot().commands).toMatchObject([{ toolCallId: "build", status: "running", stopToken: "stop-build" }]);
  registry.acceptClaude(toolResult("build", "build-task", { timedOutAfterMs: 120000 }), token);
  expect(registry.snapshot().commands).toMatchObject([{ toolCallId: "build", status: "running", stopToken: "stop-build" }]);
  expect(registry.hasRunningCommand()).toBe(true);
});

it("keeps a live command's row when another call quotes its receipt", () => {
  const registry = new BackgroundCommands(vi.fn());
  const token = vi.fn((id: string, running: boolean) => running ? `stop-${id}` : undefined);
  for (const frame of fixture.claude.launch) registry.acceptClaude(frame, token);
  registry.acceptClaude(toolResult("bash-call", "shell-task"), token);
  // A foreground call prints the running task's receipt; the adapter moves its link there.
  registry.acceptClaude({ sessionUpdate: "async_task_progress", asyncTaskId: "shell-task", toolCallId: "grep-log" }, token);
  registry.acceptClaude(toolResult("grep-log", undefined, { stdout: "Command running in background with ID: shell-task." }), token);
  expect(registry.snapshot().commands).toMatchObject([{ toolCallId: "bash-call", status: "running" }]);
  registry.acceptClaude({ ...fixture.claude.end[0], toolCallId: "grep-log" }, token);
  expect(registry.snapshot().commands).toMatchObject([{ toolCallId: "bash-call", status: "finished" }]);
  expect(registry.hasRunningCommand()).toBe(false);
});

it("expects no reply after a stop by hand", () => {
  const registry = new BackgroundCommands(vi.fn());
  const token = vi.fn((id: string, running: boolean) => running ? `stop-${id}` : undefined);
  for (const frame of fixture.claude.launch) registry.acceptClaude(frame, token);
  expect(registry.snapshot().commands).toMatchObject([{ toolCallId: "bash-call", status: "running", stopToken: "stop-bash-call" }]);
  // The person presses Stop; the adapter confirms with its own event.
  registry.acceptClaude({ sessionUpdate: "async_task_state_update", asyncTaskId: "shell-task", state: "stopped" }, token);
  expect(registry.snapshot().commands).toMatchObject([{ status: "stopped" }]);
  expect(registry.beginFollowUp()).toBe(false);
});
