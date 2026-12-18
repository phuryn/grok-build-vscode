// The waiting indicator says nothing about how long it has been waiting, and a
// turn has no deadline the user can see: session/prompt tolerates 30 minutes of
// CLI silence (src/acp-timeout.ts) before it gives up. So "working" and
// "wedged" look identical, and #126 was reported as "keeps spinning ... no way
// to tell whats wrong". A running count is the smallest honest signal.
//
// Drives the REAL media/chat.js in happy-dom. chat.js is eval'd in the window's
// realm, so its setInterval and Date are the WINDOW's — vitest fake timers
// patch globalThis and would never reach them. The tick is captured and the
// clock driven explicitly instead.
import { describe, it, expect } from "vitest";
import { bootWebview, dispatch } from "./webview-harness";

function bootWaiting() {
  const h = bootWebview();
  const win = h.window as any;
  const ticks: Array<() => void> = [];
  const cleared: number[] = [];
  let id = 0;
  const realSetInterval = win.setInterval;
  win.setInterval = (fn: () => void, ms: number) => {
    if (ms === 1000) {
      ticks.push(fn);
      return ++id;
    }
    return realSetInterval(fn, ms);
  };
  win.clearInterval = (handle: number) => { cleared.push(handle); };
  let now = 1_700_000_000_000;
  win.Date.now = () => now;
  const advance = (ms: number) => { now += ms; for (const fn of ticks.slice()) fn(); };
  dispatch(h.window, { type: "userMessage", text: "do it", chips: [] });
  dispatch(h.window, { type: "agentStart" });
  return { ...h, advance, cleared, ticks };
}

const counter = (doc: Document) => doc.querySelector(".grokking-elapsed") as HTMLElement | null;

describe("the waiting indicator counts how long it has been waiting (#126)", () => {
  it("is there from the first frame, with no threshold to cross", () => {
    // A delay meant nothing was on screen at exactly the moment someone starts
    // wondering whether the turn is stuck. The row itself only lives from
    // agentStart to the first content, so on a fast turn it already comes and
    // goes in about a second — the number adds no churn the row does not have.
    const h = bootWaiting();
    expect(h.doc.querySelector(".grokking")).not.toBeNull();
    expect(counter(h.doc)!.textContent).toBe("\u00b7 0s");
  });

  it("keeps counting, in units that stay readable as the wait grows", () => {
    const h = bootWaiting();
    h.advance(21_000);
    expect(counter(h.doc)!.textContent).toBe("\u00b7 21s");
    h.advance(1_826_000); // half an hour later — the idle cap is 30 minutes
    expect(counter(h.doc)!.textContent).toBe("\u00b7 30m 47s");
  });

  it("is hidden from screen readers, because it changes every second", () => {
    const h = bootWaiting();
    expect(counter(h.doc)!.getAttribute("aria-hidden")).toBe("true");
    // The announced label is still the verb alone, not the running number.
    expect(h.doc.querySelector(".grokking")!.getAttribute("aria-label")).not.toMatch(/\d+s/);
  });

  it("sits outside the shimmering label, so the number is not painted transparent", () => {
    // .grokking-label clips a gradient with -webkit-text-fill-color: transparent.
    // A counter inside it would inherit that and read as decoration, not data.
    const h = bootWaiting();
    h.advance(25_000);
    expect(h.doc.querySelector(".grokking-label .grokking-elapsed")).toBeNull();
    expect(counter(h.doc)!.parentElement!.className).toBe("grokking");
  });

  it("keeps one clock through silence, a correction, completed tools and Stop", () => {
    const h = bootWaiting();
    const send = (frame: any) => dispatch(h.window, frame);
    send({ type: "messageChunk", text: "The command is running." });
    h.advance(24_000);
    const clock = () => [...h.doc.querySelectorAll(".turn-elapsed, .grokking-elapsed")].map(e => e.textContent);
    expect(clock()).toEqual(["· 24s"]);
    send({ type: "userMessage", steer: true, chips: [], text: "Use both" });
    send({ type: "toolCall", call: { toolCallId: "t", title: "Check", kind: "read" } });
    send({ type: "toolCallUpdate", call: { toolCallId: "t", status: "completed" } });
    h.advance(3660_000);
    expect(clock()).toEqual(["· 1h 1m"]);
    send({ type: "agentEnd", stopped: true, meta: {} });
    expect(clock()).toEqual([]);
  });

  it("defers a running snapshot until the startup lock clears", () => {
    const h = bootWaiting();
    dispatch(h.window, { type: "setBusy", value: true, locked: true });
    expect(h.doc.querySelector(".turn-elapsed,.grokking-elapsed")).toBeNull();
    dispatch(h.window, { type: "queuedSends", items: [], turnElapsedMs: 65_000 });
    expect(h.doc.querySelector(".turn-elapsed,.grokking-elapsed")).toBeNull();
    dispatch(h.window, { type: "setBusy", value: true, locked: false });
    expect(h.doc.querySelector(".turn-elapsed,.grokking-elapsed")?.textContent).toBe("· 1m 5s");
  });

  it("keeps a background tool and a single clock through three corrections", () => {
    const h = bootWaiting();
    const send = (frame: any) => dispatch(h.window, frame);
    send({ type: "toolCall", call: { toolCallId: "job", title: "Check layouts", kind: "execute", status: "in_progress" } });
    for (const text of ["First", "Second", "Third"]) {
      send({ type: "userMessage", steer: true, text, chips: [] });
      h.advance(5_000);
    }
    expect(h.doc.querySelectorAll(".turn-elapsed,.grokking-elapsed")).toHaveLength(1);
    expect(h.doc.querySelector(".turn-elapsed,.grokking-elapsed")?.textContent).toBe("· 15s");
    expect(h.doc.querySelector("#messages")?.textContent).toContain("Running command");
    send({ type: "toolCallUpdate", call: { toolCallId: "job", status: "completed" } });
    send({ type: "agentEnd", meta: {} });
    expect(h.doc.querySelector(".turn-elapsed,.grokking-elapsed")).toBeNull();
  });

  it("restores real elapsed time from a running snapshot only", () => {
    const h = bootWaiting();
    dispatch(h.window, { type: "messageChunk", text: "Checking" });
    dispatch(h.window, { type: "queuedSends", items: [], turnElapsedMs: 480_000 });
    h.advance(4000);
    expect(h.doc.querySelector(".turn-elapsed")?.textContent).toBe("· 8m 4s");
    dispatch(h.window, { type: "exit", code: 1 });
    expect(h.doc.querySelector(".turn-elapsed")).toBeNull();
  });

  it("keeps the opening row's icon and verb once the reply has started", () => {
    // Two looks for one wait read as two different states: an icon row first,
    // then a plain "Working" line in the same reply.
    const h = bootWaiting();
    const opening = h.doc.querySelector(".grokking")!;
    const verb = opening.querySelector(".grokking-label")!.textContent;
    const aria = opening.getAttribute("aria-label");
    dispatch(h.window, { type: "messageChunk", text: "Checking" });
    const row = h.doc.querySelector(".turn-working")!;
    expect(row.querySelector(".grokking-icon svg")).not.toBeNull();
    expect(row.querySelector(".grokking-label")!.textContent).toBe(verb);
    expect(row.getAttribute("aria-label")).toBe(aria);
    expect(row.querySelector(".turn-elapsed")?.textContent).toBe("· 0s");
  });

  it("keeps one working row through hidden reasoning, with the turn's clock", () => {
    // Codex's verb is "Thinking", so a separate Thinking stand-in read "Thinking" twice.
    const h = bootWaiting();
    const rows = () => [...h.doc.querySelectorAll(".grokking, .thinking-indicator, .turn-working")];
    h.advance(2000);
    dispatch(h.window, { type: "thoughtChunk", text: "Planning." });
    expect(rows().map(r => r.className)).toEqual(["grokking"]);
    expect(h.doc.querySelector(".grokking .grokking-elapsed")?.textContent).toBe("\u00b7 2s");
    dispatch(h.window, { type: "messageChunk", text: "Checking" });
    h.advance(3000);
    dispatch(h.window, { type: "thoughtChunk", text: "More." });
    expect(rows().map(r => r.className)).toEqual(["turn-working"]);
    expect(h.doc.querySelector(".turn-working .turn-elapsed")?.textContent).toBe("\u00b7 5s");
    // The row stays at the tail, after the reply and the reasoning's hidden block.
    const row = h.doc.querySelector(".turn-working")!;
    for (const el of h.doc.querySelectorAll(".msg.agent, .msg.thinking")) {
      expect(el.compareDocumentPosition(row) & 4).toBeTruthy();
    }
  });

  it("shows the Thinking row for hidden reasoning while a workflow from an earlier turn keeps running", () => {
    const h = bootWaiting();
    dispatch(h.window, { type: "runProgress", update: { id: "review", kind: "workflow", title: "Review the release",
      phase: "running", elapsedMs: 60_000, displayName: "release-review", phases: [{ title: "Review", state: "active" }] } });
    expect(h.doc.querySelector(".workflow-pin-run")).not.toBeNull();
    dispatch(h.window, { type: "thoughtChunk", text: "Planning." });
    const rows = [...h.doc.querySelectorAll(".grokking, .thinking-indicator, .turn-working")];
    expect(rows.map(r => r.className)).toEqual(["thinking-indicator"]);
  });

  it("moves the working row below a correction sent during hidden reasoning, keeping its clock", () => {
    const h = bootWaiting();
    h.advance(3000);
    dispatch(h.window, { type: "thoughtChunk", text: "Planning." });
    dispatch(h.window, { type: "userMessage", text: "Use the other file", chips: [], steer: true });
    const row = h.doc.querySelector(".grokking")!;
    const bubbles = h.doc.querySelectorAll(".msg.user");
    expect(bubbles[bubbles.length - 1].compareDocumentPosition(row) & 4).toBeTruthy();
    expect(row.querySelector(".grokking-elapsed")?.textContent).toBe("\u00b7 3s");
  });

  const workflow = (phase = "running") => ({ type: "runProgress", update: {
    id: "run", kind: "workflow", title: "Review", phase, elapsedMs: 10_000,
    phases: [{ title: "Review", state: "active" }],
  } });
  const indicators = (h: ReturnType<typeof bootWaiting>) => h.doc.querySelectorAll(".grokking, .turn-working, .thinking-indicator");

  it("counts a paused workflow separately and keeps the next turn's clock", () => {
    const h = bootWaiting();
    dispatch(h.window, workflow());
    dispatch(h.window, workflow("user_paused"));
    expect(h.doc.querySelector(".workflow-pin-summary .delegation-kind")?.textContent).toBe("1 paused");
    expect(h.doc.querySelector(".workflow-pin-run .delegation-status")?.textContent).toBe("paused");
    expect(h.doc.querySelector(".workflow-pin-run .delegation-time")?.hasAttribute("hidden")).toBe(true);
    dispatch(h.window, { type: "agentEnd" });
    dispatch(h.window, { type: "userMessage", text: "Another prompt" });
    dispatch(h.window, { type: "agentStart" });
    expect(indicators(h)).toHaveLength(1);
    dispatch(h.window, workflow());
    expect(indicators(h)).toHaveLength(1);
  });

  it("retires the hidden reasoning indicator when a question opens (R9.2)", () => {
    const h = bootWaiting();
    dispatch(h.window, workflow());
    dispatch(h.window, { type: "thoughtChunk", text: "Think" });
    dispatch(h.window, { type: "questionRequest", req: { id: 8, questions: [{ question: "Which?", options: [{ label: "A" }] }] } });
    expect(indicators(h)).toHaveLength(0);
    dispatch(h.window, { type: "runProgress", update: { ...workflow().update, done: true } });
    expect(indicators(h)).toHaveLength(0);
  });

  it("reconciles an answered permission without a second clock during a current workflow", () => {
    const h = bootWaiting();
    dispatch(h.window, workflow());
    dispatch(h.window, { type: "thoughtChunk", text: "Think" });
    dispatch(h.window, { type: "permissionRequest", req: { id: 8, toolCall: { toolCallId: "file", kind: "edit", title: "Edit" },
      options: [{ optionId: "ok", name: "Allow", kind: "allow_once" }] } });
    expect(indicators(h)).toHaveLength(0);
    (h.doc.querySelector(".card.permission .card-actions button") as HTMLButtonElement).click();
    expect(indicators(h)).toHaveLength(0);
    dispatch(h.window, { type: "runProgress", update: { ...workflow().update, done: true } });
    expect(indicators(h)).toHaveLength(1);
  });

  it.each([false, true])("restores quiet reasoning on replay and trace preference changes with earlier workflow=%s (R9.3)", earlier => {
    const h = bootWaiting();
    dispatch(h.window, { type: "clearMessages" });
    dispatch(h.window, { type: "historyReplay", active: true });
    dispatch(h.window, { type: "userMessage", text: "Start" });
    dispatch(h.window, { type: "agentStart" });
    dispatch(h.window, workflow());
    if (earlier) {
      dispatch(h.window, { type: "agentEnd" });
      dispatch(h.window, { type: "userMessage", text: "Next prompt" });
      dispatch(h.window, { type: "agentStart" });
    }
    dispatch(h.window, { type: "thoughtChunk", text: "Quiet reasoning" });
    dispatch(h.window, { type: "historyReplay", active: false });
    expect(indicators(h)).toHaveLength(1);
    dispatch(h.window, { type: "queuedSends", items: [], turnElapsedMs: 60_000 });
    expect(indicators(h)).toHaveLength(1);
    dispatch(h.window, { type: "appPurpose", value: "coding" });
    dispatch(h.window, { type: "showThinking", value: true });
    expect(indicators(h)).toHaveLength(0);
    dispatch(h.window, { type: "showThinking", value: false });
    expect(indicators(h)).toHaveLength(1);
  });

  it("keeps the replayed turn clock when a workflow's launch may have been clipped from remote history", () => {
    const h = bootWebview({ remote: true });
    dispatch(h.window, { type: "historyReplay", active: true });
    dispatch(h.window, { type: "historyBatch", droppedUserBubbles: 11, messages: [
      { type: "userMessage", text: "Current prompt" },
      { type: "agentStart" },
      { type: "runProgress", update: { ...workflow().update, revision: 9 } },
      { type: "thoughtChunk", text: "Quiet reasoning" },
    ] });
    dispatch(h.window, { type: "historyReplay", active: false });
    dispatch(h.window, { type: "queuedSends", items: [], turnElapsedMs: 60_000 });
    expect(h.doc.querySelector(".workflow-pin-run")).not.toBeNull();
    expect(h.doc.querySelectorAll(".grokking, .turn-working, .thinking-indicator")).toHaveLength(1);
    expect(h.doc.querySelector(".turn-elapsed,.grokking-elapsed")?.textContent).toMatch(/^· 1m /);
  });

  it("moves renewed reasoning after a subagent card (R9.5)", () => {
    const h = bootWaiting();
    dispatch(h.window, workflow());
    dispatch(h.window, { type: "thoughtChunk", text: "Think" });
    dispatch(h.window, { type: "toolCall", call: { toolCallId: "child", title: "spawn_subagent", kind: "other",
      status: "in_progress", _meta: { "x.ai/tool": { name: "spawn_subagent" } } } });
    expect(indicators(h)).toHaveLength(0);
    dispatch(h.window, { type: "toolCallUpdate", call: { toolCallId: "child", status: "completed" } });
    dispatch(h.window, { type: "thoughtChunk", text: "More" });
    expect(indicators(h)).toHaveLength(1);
    expect(h.doc.querySelector(".subagent-card")!.compareDocumentPosition(indicators(h)[0]) & 4).toBeTruthy();
  });

  it("does not leave a stand-in after unsolicited reasoning on a finished turn (R9.6)", () => {
    const h = bootWaiting();
    dispatch(h.window, workflow());
    dispatch(h.window, { type: "agentEnd" });
    dispatch(h.window, { type: "thoughtChunk", text: "Unsolicited" });
    dispatch(h.window, { type: "runProgress", update: { ...workflow().update, done: true } });
    expect(indicators(h)).toHaveLength(0);
  });

  it("restores the working row when automatic compaction arrives (R9.8)", () => {
    const h = bootWaiting();
    dispatch(h.window, { type: "autoCompactNotice", text: "Auto-compacting" });
    expect(indicators(h)).toHaveLength(1);
  });

  it.each(["codex", "muse", "claude"])("breaks distinct %s messages but joins chunks of one message", provider => {
    const h = bootWaiting();
    dispatch(h.window, { type: "session", sessionId: "parent", provider, models: [] });
    for (const [agentMessageId, text] of [["one", "First "], ["one", "message."], ["two", "Second "], ["two", "message."]]) {
      dispatch(h.window, { type: "messageChunk", text, agentMessageId });
    }
    dispatch(h.window, { type: "agentEnd", forkPoint: "two" });
    expect([...h.doc.querySelectorAll(".msg.agent .body")].map(el => el.textContent)).toEqual(["First message.", "Second message."]);
    expect(h.doc.querySelector(".msg-fork-btn[data-message-id='two']")).not.toBeNull();
  });

  it("yields to a decision and resumes one clock when resolved", () => {
    const h = bootWaiting();
    dispatch(h.window, { type:"messageChunk", text:"Checking" });
    dispatch(h.window, { type:"permissionRequest", req:{id:5,toolCall:{toolCallId:"file",kind:"edit",title:"Edit"},
      options:[{optionId:"ok",name:"Allow",kind:"allow_once"}]} });
    expect(h.doc.querySelector(".turn-elapsed,.grokking-elapsed")).toBeNull();
    h.advance(5000);
    dispatch(h.window, { type:"permissionResolved",requestId:5,optionId:"ok",kind:"allow_once" });
    expect(h.doc.querySelector(".turn-elapsed,.grokking-elapsed")?.textContent).toBe("· 5s");
  });

  it("goes away with the indicator when content finally arrives, and stops its timer", () => {
    const h = bootWaiting();
    h.advance(25_000);
    expect(counter(h.doc)).not.toBeNull();
    dispatch(h.window, { type: "messageChunk", text: "here it is" });
    expect(h.doc.querySelector(".grokking")).toBeNull();
    expect(counter(h.doc)).toBeNull();
    expect(h.cleared.length).toBeGreaterThan(0);
  });

  it("stops counting on its own if the node is detached by some other path", () => {
    // The timer is armed per element precisely so it cannot outlive the node —
    // history hydration nulls state.grokkingEl while the node stays on screen,
    // so a state-keyed timer would have been the wrong lifetime.
    const h = bootWaiting();
    h.advance(25_000);
    const el = h.doc.querySelector(".grokking") as HTMLElement;
    el.parentElement!.removeChild(el);
    h.advance(5_000);
    expect(h.cleared.length).toBeGreaterThan(0);
  });
});
