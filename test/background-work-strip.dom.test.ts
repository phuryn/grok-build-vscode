import { afterEach, describe, expect, it } from "vitest";
import { bootWebview, dispatch, type Harness } from "./webview-harness";

const windows: Harness["window"][] = [];
afterEach(() => { for (const window of windows.splice(0)) window.happyDOM.abort(); });
function boot(options?: Parameters<typeof bootWebview>[0]) {
  const h = bootWebview(options);
  windows.push(h.window);
  return h;
}
function bootWithRevealClock() {
  let now = 100_000;
  const callbacks: (() => void)[] = [];
  const h = boot({ beforeScripts(window) {
    const timeout = window.setTimeout.bind(window);
    window.setTimeout = ((fn: () => void, ms: number) => {
      if (ms === 500) { callbacks.push(fn); return 100; }
      return timeout(fn, ms);
    }) as typeof window.setTimeout;
    (window as any).Date = class extends window.Date { static now() { return now; } };
  } });
  return { ...h, advanceReveal() {
    expect(callbacks).toHaveLength(1);
    now += 500;
    callbacks.shift()!();
  } };
}
const send = (h: Harness, msg: Record<string, unknown>) => dispatch(h.window, msg);
const query = <T extends HTMLElement = HTMLElement>(h: Harness, selector: string) => h.doc.querySelector<T>(selector)!;
const toggle = (h: Harness) => query<HTMLButtonElement>(h, ".workflow-pin-summary");
const workflow = (h: Harness, extra = {}) => send(h, { type: "runProgress", update: {
  id: "review", kind: "workflow", title: "Review the release", phase: "running", elapsedMs: 125_000,
  displayName: "release-review", phases: [{ title: "Review", state: "active" }], ...extra,
} });
const server = { toolCallId: "serve", status: "running", purpose: "Keep the development server running", elapsedMs: 245_000, stopToken: "serve-stop" };
const watch = { toolCallId: "watch", status: "running", command: "npm run watch", elapsedMs: 63_000 };
const snapshot = (h: Harness, ...commands: object[]) => send(h, { type: "backgroundCommands", commands });
const commandCall = { toolCallId: "serve", kind: "execute", title: "npm run dev", rawInput: { description: server.purpose, command: "npm run dev" } };
const helper = (state: string, extra = {}) => ({ type: "subagentUpdate", snapshot: {
  toolCallId: "helper", child_session_id: "helper", kind: "subagent", title: "Review paging",
  status: state === "failed" ? "failed" : state === "reported" ? "completed" : state === "stopped" ? "cancelled" : "in_progress",
  rawInput: { prompt: "Check the last page in detail." },
  stopToken: state === "running" ? "helper-stop" : undefined,
  _meta: { afkPilotHelper: true, startedAt: Date.now() - 10_000,
    helperCard: { agent: "codex", name: "Codex", title: "Review paging", state, ...extra } },
} });

describe("background work strip", () => {
  it.each(["reported", "failed", "stopped"])("shows the saved duration for a %s helper live and on replay", state => {
    const h = boot();
    const finished = helper(state, { durationMs: 94_000 });
    send(h, helper("running"));
    send(h, finished);
    const time = () => query(h, "#messages .helper-card .subagent-time");
    expect(time().textContent).toBe("1:34");
    send(h, { type: "clearMessages" });
    send(h, { type: "historyReplay", active: true });
    send(h, finished);
    send(h, { type: "historyReplay", active: false });
    expect(time().hidden).toBe(false);
    expect(time().textContent).toBe("1:34");
  });

  it.each([true, false])("does not time a replayed helper from its start timestamp (legacy %s)", legacy => {
    const h = boot();
    send(h, { type: "historyReplay", active: true });
    for (const { snapshot } of [helper("running"), helper("reported")]) {
      const meta = legacy ? { afkPilotHelper: true, startedAt: 1 } : snapshot._meta;
      send(h, { type: "subagentUpdate", snapshot: { ...snapshot, _meta: meta } });
    }
    send(h, { type: "historyReplay", active: false });
    expect(query(h, "#messages .subagent-status").textContent).toBe("done");
    expect(query(h, "#messages .subagent-time").hidden).toBe(true);
    expect(query(h, "#messages .subagent-time").textContent).toBe("");
  });

  it("keeps the task in the strip during a run and replaces the line in place with a failure", () => {
    const h = boot();
    send(h, { type: "agentStart" });
    send(h, helper("running"));
    send(h, { type: "messageChunk", text: "The lead keeps working." });
    send(h, { type: "agentEnd" });
    const line = query(h, "#messages .subagent-trace");
    const launch = line.parentElement!;
    const next = launch.nextElementSibling;
    expect(next?.textContent).toContain("The lead keeps working.");
    expect(line.textContent).toBe("Codex started: Review paging · live below");
    expect(line.querySelector("button, .delegation-time")).toBeNull();
    expect(h.doc.querySelector("#messages .subagent-card")).toBeNull();
    expect(toggle(h).getAttribute("aria-expanded")).toBe("false");
    expect(toggle(h).textContent).toBe("1 runningReview paging");
    toggle(h).click();
    query(h, ".workflow-pin-jump").click();
    expect(h.doc.activeElement).toBe(line);
    query(h, ".workflow-pin-task-details-toggle").click();
    expect(query(h, ".workflow-pin-task .delegated-stop").textContent).toBe("Stop");
    expect(query(h, ".workflow-pin-task-details").hidden).toBe(false);
    expect(query(h, ".workflow-pin-task-details").textContent).toContain("Check the last page in detail.");
    send(h, helper("failed", { reason: "Usage limit reached." }));
    expect(h.doc.querySelector(".workflow-pin, #messages .subagent-trace")).toBeNull();
    expect(launch.nextElementSibling).toBe(next);
    expect(launch.querySelector(".subagent-card.subagent-failed")?.textContent).toContain("Usage limit reached.");
  });

  it("restores confirmed live helpers and completed history on another device", () => {
    const h = boot({ remote: true });
    send(h, { type: "historyReplay", active: true });
    send(h, { type: "userMessage", text: "Review paging" });
    send(h, { type: "toolCall", call: { toolCallId: "old", kind: "subagent", title: "Earlier review",
      status: "completed", rawOutput: { text: "Earlier result" } } });
    send(h, helper("running"));
    send(h, { type: "historyReplay", active: false });
    expect(query(h, "#messages .subagent-card").textContent).toContain("Earlier result");
    expect(query(h, "#messages .subagent-trace").textContent).toContain("Review paging · live below");
    expect(toggle(h).textContent).toBe("1 runningReview paging");
    send(h, { type: "exit" });
    expect(h.doc.querySelector(".workflow-pin, #messages .subagent-trace")).toBeNull();
    expect(query(h, "#messages .helper-card .delegation-status").textContent).toBe("Status unavailable");
  });

  it("uses the last helper snapshot in an unrendered history prefix", () => {
    const h = boot({ beforeScripts(window) { (window as any).__grokHistoryWindow = 1; } });
    send(h, { type: "historyReplay", active: true });
    send(h, { type: "userMessage", text: "Old launch" });
    send(h, helper("running"));
    send(h, helper("failed", { reason: "The helper exited." }));
    send(h, { type: "agentEnd" });
    send(h, { type: "userMessage", text: "Most recent turn" });
    send(h, { type: "agentEnd" });
    send(h, { type: "historyReplay", active: false });
    expect(h.doc.querySelector(".workflow-pin, #messages .subagent-card")).toBeNull();
    expect(query(h, "#messages").textContent).not.toContain("Old launch");
  });

  it("keeps an older host's unconfirmed launch readable and uses its existing lifecycle when it reports one", () => {
    const h = boot({ remote: true });
    send(h, { type: "initialState", extVersion: "4.18.0" });
    send(h, { type: "historyReplay", active: true });
    send(h, { type: "toolCall", call: { toolCallId: "old", title: "spawn_subagent",
      _meta: { "x.ai/tool": { name: "spawn_subagent" } }, rawInput: { description: "Earlier review" } } });
    send(h, { type: "historyReplay", active: false });
    expect(query(h, "#messages .subagent-card").textContent).toContain("Earlier review");
    expect(query(h, "#messages .subagent-status").textContent).toBe("Status unavailable");
    expect(h.doc.querySelector(".workflow-pin, .subagent-trace")).toBeNull();
    send(h, { type: "toolCall", call: { toolCallId: "new", title: "spawn_subagent",
      _meta: { "x.ai/tool": { name: "spawn_subagent" } }, rawInput: { description: "Current review" } } });
    send(h, { type: "subagentUpdate", update: { sessionUpdate: "subagent_spawned", subagent_id: "older-child" } });
    expect(query(h, "#messages .subagent-trace").textContent).toContain("Current review · live below");
    expect(toggle(h).textContent).toBe("1 runningCurrent review");
    send(h, { type: "subagentUpdate", update: { sessionUpdate: "subagent_finished", subagent_id: "older-child", output: "Checked." } });
    expect(query(h, "#messages .subagent-done").textContent).toContain("Checked.");
    expect(h.doc.querySelector(".workflow-pin, .subagent-trace")).toBeNull();
  });

  it("lets the first helper's permission question stand alone", () => {
    const h = boot();
    send(h, helper("asked the person"));
    send(h, { type: "permissionRequest", req: {
      id: "helper-consent:1", toolCall: { toolCallId: "permission", kind: "other", title: "Let Claude use helpers?" },
      options: [{ optionId: "yes", name: "Yes, in this project", kind: "allow_once" }],
    } });
    expect(query(h, ".card.permission").textContent).toContain("Let Claude use helpers?");
    expect(h.doc.querySelector("#messages .helper-card, #messages .subagent-trace, .workflow-pin")).toBeNull();
  });

  it("goes straight to a report when a foreground child finishes within the reveal window", () => {
    const h = bootWithRevealClock();
    send(h, { type: "agentStart" });
    const call = { toolCallId: "short", kind: "subagent", title: "Check one name", status: "in_progress" };
    send(h, { type: "toolCall", call });
    expect(h.doc.querySelector("#messages .subagent-card, #messages .subagent-trace, .workflow-pin")).toBeNull();
    send(h, { type: "toolCallUpdate", call: { ...call, status: "completed", rawOutput: { text: "Name matches." } } });
    h.advanceReveal();
    expect(query(h, "#messages .subagent-card.subagent-done").textContent).toContain("Name matches.");
    expect(h.doc.querySelector("#messages .subagent-trace, .workflow-pin")).toBeNull();
  });

  it.each([
    ["vibe", { _meta: { effect_kind: "subagent", child_session_id: "child" } }, "vibeSubagentsSettled"],
    ["deepseek", { rawOutput: { text: "Started subagent child" } }, "deepseekSubagentsSettled"],
  ] as const)("shows a %s launch receipt in the panel until the owning turn settles", (provider, receipt, settled) => {
    const h = bootWithRevealClock();
    send(h, { type: "providerState", providers: [{ id: provider, connected: true }] });
    send(h, { type: "session", provider, sessionId: "parent", models: [] });
    send(h, { type: "agentStart" });
    const call = { toolCallId: "child", kind: "subagent", title: "Check facts", status: "pending" };
    send(h, { type: "toolCall", call });
    send(h, { type: "toolCallUpdate", call: { ...call, ...receipt, status: "completed" } });
    h.advanceReveal();
    expect(query(h, "#messages .subagent-trace").textContent).toContain("Check facts · live below");
    expect(query(h, ".workflow-pin-task .delegation-time").hidden).toBe(true);
    expect(h.doc.querySelector("#messages .subagent-card, .workflow-pin .delegated-stop")).toBeNull();
    const reopened = boot({ remote: true });
    const launch = [
      { type: "agentStart" }, { type: "toolCall", call },
      { type: "toolCallUpdate", call: { ...call, ...receipt, status: "completed" } },
    ];
    send(reopened, { type: "providerState", providers: [{ id: provider, connected: true }] });
    send(reopened, { type: "session", provider, sessionId: "parent", models: [] });
    send(reopened, { type: "historyReplay", active: true });
    for (const msg of launch) send(reopened, msg);
    send(reopened, { type: "historyReplay", active: false });
    expect(toggle(reopened).textContent).toBe("1 runningCheck facts");
    send(reopened, { type: "agentEnd", [settled]: true });
    expect(reopened.doc.querySelector(".workflow-pin")).toBeNull();
    send(h, { type: "agentEnd", [settled]: true });
    expect(query(h, "#messages .subagent-status").textContent).toBe("finished");
    expect(h.doc.querySelector("#messages .subagent-trace, .workflow-pin")).toBeNull();
  });
  it.each([{}, { vscode: true }, { remote: true }])("shows a collapsed count and names in the composer, with no header counter on %j", options => {
    const h = boot(options);
    workflow(h);
    snapshot(h, watch, server);
    expect(h.doc.querySelector(".background-command-marker")).toBeNull();
    expect(toggle(h).closest(".composer > .workflow-pin")).not.toBeNull();
    expect(toggle(h).getAttribute("aria-expanded")).toBe("false");
    expect(toggle(h).querySelector(".delegation-kind")?.textContent).toBe("3 running");
    expect(toggle(h).querySelector(".delegation-name")?.textContent).toBe(`${server.purpose} · Review the release · ${watch.command}`);
    expect(query(h, ".workflow-pin-runs").hidden).toBe(true);
  });

  it("keeps the person's disclosure choice and workflow details across frames", () => {
    const h = boot();
    workflow(h);
    expect(toggle(h).getAttribute("aria-expanded")).toBe("false");
    toggle(h).click();
    const rowToggle = query(h, ".workflow-pin-run .workflow-pin-toggle");
    rowToggle.click();
    snapshot(h, server);
    workflow(h, { elapsedMs: 126_000 });
    expect(toggle(h).getAttribute("aria-expanded")).toBe("true");
    expect(query(h, ".workflow-pin-run .workflow-pin-toggle")).toBe(rowToggle);
    expect(rowToggle.getAttribute("aria-expanded")).toBe("true");
    toggle(h).click();
    workflow(h, { elapsedMs: 127_000 });
    snapshot(h, watch, server);
    expect(toggle(h).getAttribute("aria-expanded")).toBe("false");
    expect(query(h, ".workflow-pin-runs").hidden).toBe(true);
  });

  it("shows one row per item in start order with the full name, clock and applicable control", () => {
    const h = boot();
    workflow(h);
    snapshot(h, watch, server);
    toggle(h).click();
    const rows = [...query(h, ".workflow-pin-runs").children];
    expect(rows.map(row => [row.querySelector(".delegation-name")?.textContent,
      row.querySelector(".delegation-time")?.textContent, !!row.querySelector(".delegated-stop"),
      !!row.querySelector(".workflow-dot"), !!row.querySelector(".delegation-chevron"), !!row.querySelector(".delegation-icon svg")]))
      .toEqual([[server.purpose, "4:05", true, false, false, true],
        ["Review the release", "2:05", false, true, true, true], [watch.command, "1:03", false, false, false, true]]);
  });

  it.each(["finished", "failed", "stopped"])("removes a %s command at once and removes the strip when the workflow also completes", status => {
    const h = boot();
    workflow(h);
    snapshot(h, server);
    toggle(h).click();
    snapshot(h, { ...server, status, stopToken: undefined });
    expect(query(h, ".workflow-pin-runs").children).toHaveLength(1);
    expect(toggle(h).textContent).toBe("1 runningReview the release");
    workflow(h, { done: true, phase: "complete" });
    expect(h.doc.querySelector(".workflow-pin")).toBeNull();
  });

  it.each(["waiting_approval", "failed"])("names a workflow with a %s agent while the strip stays collapsed", state => {
    const h = boot();
    snapshot(h, server);
    workflow(h, { agents: [{ label: "Reviewer", state }] });
    expect(toggle(h).getAttribute("aria-expanded")).toBe("false");
    expect(toggle(h).textContent).toContain(`Needs attentionReview the release · ${server.purpose}`);
  });

  it("takes a command name to its conversation step and sends one token-scoped Stop across snapshots", () => {
    const h = boot();
    send(h, { type: "toolCall", call: commandCall });
    snapshot(h, server);
    toggle(h).click();
    query(h, ".workflow-pin-runs button.workflow-pin-jump .delegation-name").click();
    expect(h.doc.activeElement).toBe(query(h, "#messages .background-command-row"));
    const stop = query<HTMLButtonElement>(h, ".workflow-pin .delegated-stop");
    stop.focus();
    snapshot(h, { ...server, elapsedMs: 246_000 });
    expect(query(h, ".workflow-pin .delegated-stop")).toBe(stop);
    expect(h.doc.activeElement).toBe(stop);
    stop.click();
    snapshot(h, { ...server, elapsedMs: 247_000 });
    expect(stop.disabled).toBe(true);
    expect(stop.textContent).toBe("Stop sent");
    stop.click();
    expect(h.posted.filter(m => m.type === "stopDelegatedWork")).toEqual([
      { type: "stopDelegatedWork", kind: "backgroundCommand", id: "serve", stopToken: "serve-stop" },
    ]);
  });

  it.each([["finished", undefined, "Finished"], ["failed", 7, "Failed · exit 7"], ["stopped", undefined, "Stopped"]])
    ("keeps the running command's transcript quiet and shows its %s outcome and duration", (status, exitCode, label) => {
      const h = boot({ remote: true });
      send(h, { type: "historyReplay", active: true });
      send(h, { type: "toolCall", call: commandCall });
      send(h, { type: "historyReplay", active: false });
      expect(h.doc.querySelector(".workflow-pin, .background-command-meta")).toBeNull();
      snapshot(h, server);
      const meta = query(h, "#messages .background-command-meta");
      expect(meta.textContent).toBe("Running in background · live below");
      expect(meta.querySelector("button")).toBeNull();
      snapshot(h, { ...server, status, exitCode, elapsedMs: 252_000, stopToken: undefined });
      expect(meta.textContent).toBe(`${label} · 4m 12s`);
    });

  it("lists a token-bearing live subagent after its turn and drops it on completion", () => {
    const h = boot();
    send(h, { type: "agentStart" });
    const call = { toolCallId: "child", kind: "think", title: "Review edge cases", status: "in_progress",
      _meta: { claudeCode: { toolName: "Agent", subagent: true } }, stopToken: "child-stop" };
    send(h, { type: "toolCall", call });
    send(h, { type: "toolCall", call: { ...call, toolCallId: "receipt", title: "Untracked child", status: "background", stopToken: undefined } });
    expect(h.doc.querySelector(".workflow-pin")).toBeNull();
    send(h, { type: "agentEnd" });
    expect(toggle(h).textContent).toBe("1 runningReview edge cases");
    toggle(h).click();
    expect(h.doc.querySelector("#messages .delegated-stop")).toBeNull();
    query(h, ".workflow-pin .delegated-stop").click();
    expect(h.posted).toContainEqual({ type: "stopDelegatedWork", kind: "subagent", id: "child", stopToken: "child-stop" });
    send(h, { type: "toolCallUpdate", call: { ...call, status: "completed", stopToken: undefined } });
    expect(h.doc.querySelector(".workflow-pin")).toBeNull();
  });

  it("lists a confirmed Claude background task without inventing a Stop control", () => {
    const h = boot();
    send(h, { type: "agentStart" });
    const call = { toolCallId: "child", kind: "think", title: "Review edge cases", status: "in_progress",
      _meta: { claudeCode: { toolName: "Agent", subagent: true }, subagentStatusAuthoritative: true } };
    send(h, { type: "toolCall", call });
    send(h, { type: "agentEnd" });
    expect(toggle(h).querySelector(".delegation-name")?.textContent).toBe("Review edge cases");
    toggle(h).click();
    expect(h.doc.querySelector(".workflow-pin .delegated-stop")).toBeNull();
    send(h, { type: "toolCallUpdate", call: { ...call, status: "failed" } });
    expect(h.doc.querySelector(".workflow-pin")).toBeNull();
  });

  it("lists a live Grok child by its lifecycle and removes it when finished", () => {
    const h = boot();
    send(h, { type: "agentStart" });
    send(h, { type: "toolCall", call: { toolCallId: "child", kind: "other", title: "spawn_subagent", status: "in_progress",
      _meta: { "x.ai/tool": { name: "spawn_subagent" } }, rawInput: { description: "Review edge cases", background: true } } });
    send(h, { type: "subagentUpdate", update: { sessionUpdate: "subagent_spawned", subagent_id: "child-id" } });
    send(h, { type: "agentEnd" });
    expect(toggle(h).querySelector(".delegation-name")?.textContent).toBe("Review edge cases");
    expect(h.doc.querySelector(".workflow-pin .delegated-stop")).toBeNull();
    send(h, { type: "subagentUpdate", update: { sessionUpdate: "subagent_finished", subagent_id: "child-id", status: "completed", duration_ms: 1000 } });
    expect(h.doc.querySelector(".workflow-pin")).toBeNull();
  });

  it("lists a Codex native child whose status remains live after its parent ends", () => {
    const h = boot();
    send(h, { type: "session", sessionId: "parent", provider: "codex", models: [] });
    send(h, { type: "agentStart" });
    send(h, { type: "toolCall", call: { toolCallId: "codex-subagent:child", kind: "subagent", title: "Review edge cases", status: "in_progress",
      child_session_id: "child", subagent_id: "child" } });
    send(h, { type: "agentEnd" });
    expect(toggle(h).querySelector(".delegation-name")?.textContent).toBe("Review edge cases");
    expect(h.doc.querySelector(".workflow-pin .delegated-stop")).toBeNull();
    send(h, { type: "toolCallUpdate", call: { toolCallId: "codex-subagent:child", status: "cancelled" } });
    expect(h.doc.querySelector(".workflow-pin")).toBeNull();
  });

  it("keeps a running strip out of the conversation when its owning process exits", () => {
    const h = boot();
    send(h, { type: "agentStart" });
    workflow(h);
    snapshot(h, server);
    send(h, { type: "toolCall", call: { toolCallId: "child", kind: "think", title: "Review edge cases", status: "in_progress",
      _meta: { claudeCode: { toolName: "Agent", subagent: true } }, stopToken: "child-stop" } });
    send(h, { type: "exit", code: 1 });
    expect(h.doc.querySelector(".workflow-pin")).toBeNull();
    snapshot(h);
    expect(h.doc.querySelector(".workflow-pin")).toBeNull();
  });

  it("uses the conversation's purpose when the live snapshot only names the tool id", () => {
    const h = boot();
    send(h, { type: "toolCall", call: commandCall });
    snapshot(h, { ...server, purpose: undefined });
    expect(toggle(h).querySelector(".delegation-name")?.textContent).toBe(server.purpose);
  });

  it("puts the attention label on the blocked workflow's expanded row", () => {
    const h = boot();
    workflow(h, { agents: [{ label: "Reviewer", state: "permission_blocked" }] });
    toggle(h).click();
    const row = query(h, ".workflow-pin-run");
    expect(row.getAttribute("data-attention")).toBe("waiting");
    expect(row.querySelector(".delegation-status")?.textContent).toBe("Needs attention");
  });

  it.each([{ vscode: true }, { remote: true }])("ignores legacy pin settings and keeps the workflow trace on %j", options => {
    const h = boot({ ...options, beforeScripts: w => w.localStorage.setItem("grok.remote.pinLiveWorkflows", "false") });
    send(h, { type: "initialState", pinLiveWorkflows: false });
    workflow(h);
    send(h, { type: "pinLiveWorkflows", value: false });
    expect(query(h, ".workflow-trace").textContent).toContain("started · live below");
    toggle(h).click();
    query(h, ".workflow-pin-run .workflow-pin-toggle").click();
    expect(h.doc.querySelector(".workflow-pin-pref")).toBeNull();
    expect(h.posted.some(m => m.type === "setPinLiveWorkflows")).toBe(false);
  });
});
