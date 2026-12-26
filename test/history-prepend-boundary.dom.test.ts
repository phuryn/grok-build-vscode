// What a page of earlier history must keep when it is loaded on scroll-up or
// by a rewind. Since #238 the open window is 30 prompts, so these pages load in
// ordinary conversations, not only in very long ones.
import { describe, it, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { parseRunProgressUpdate } from "../src/run-progress";
import { bootWebview, dispatch, type Harness } from "./webview-harness";

const windows: Harness["window"][] = [];
afterEach(() => { for (const window of windows.splice(0)) window.happyDOM.abort(); });

function boot(historyWindow: number) {
  const h = bootWebview();
  windows.push(h.window);
  (h.window as any).__grokHistoryWindow = historyWindow;
  return h;
}

async function settle(window: any) {
  await window.happyDOM.waitUntilComplete();
}

function history(window: any) {
  return window.__grokHistory as { expandMore: () => boolean; prefixRemaining: () => number };
}

function replay(window: any, messages: unknown[]) {
  dispatch(window, { type: "historyReplay", active: true } as any);
  for (const m of messages) dispatch(window, m as any);
  dispatch(window, { type: "historyReplay", active: false } as any);
}

/** A Claude/Codex-shaped session/load: prompts arrive as userMessageChunk and
 *  nothing marks a turn's end except the next prompt. */
function acpTurns(from: number, to: number) {
  const out: unknown[] = [];
  for (let i = from; i < to; i++) {
    out.push({ type: "userMessageChunk", text: `prompt-${i}` }, { type: "messageChunk", text: `reply-${i}` });
  }
  return out;
}

const replies = (doc: Document) => [...doc.querySelectorAll(".msg.agent .body")].map((el) => (el.textContent || "").trim());
const prompts = (doc: Document) => [...doc.querySelectorAll(".msg.user:not(.queued) .body")].map((el) => (el.textContent || "").trim());

describe("a page of earlier history", () => {
  it("draws the reply that ends the page when nothing marked the turn's end", async () => {
    const { window, doc } = boot(4);
    replay(window, acpTurns(0, 10));
    await settle(window);
    history(window).expandMore();
    await settle(window);
    expect(replies(doc)).toEqual(Array.from({ length: 10 }, (_, i) => `reply-${i}`));
  });

  it.each([[false, 0], [true, 1]])("shows a subagent started there as running only if the host says so (%s)", async (confirmed, rows) => {
    const child = { toolCallId: "child", kind: "subagent", title: "Check the docs", status: "in_progress",
      stopToken: "stop-child", child_session_id: "child", _meta: { subagentStatusAuthoritative: true } };
    const { window, doc } = boot(2);
    replay(window, [
      { type: "userMessage", text: "Check the docs" },
      { type: "toolCall", call: child },
      ...[1, 2, 3].map((i) => ({ type: "userMessage", text: `later-${i}` })),
      ...confirmed ? [{ type: "subagentUpdate", snapshot: child, liveConfirmation: true }] : [],
    ]);
    // A running child keeps a clock going, so settle() would never return.
    await vi.waitFor(() => expect(history(window).prefixRemaining()).toBeGreaterThan(0));
    history(window).expandMore();
    await vi.waitFor(() => expect(prompts(doc)).toContain("Check the docs"));
    dispatch(window, { type: "userMessage", text: "one more" } as any);
    dispatch(window, { type: "agentStart" } as any);
    dispatch(window, { type: "agentEnd" } as any);
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(doc.querySelectorAll(".workflow-pin-task")).toHaveLength(rows);
    expect(doc.querySelectorAll("#messages .subagent-card, #messages .subagent-trace")).toHaveLength(1);
  });

  it("applies every update of a workflow that ran inside the page", async () => {
    const complete = JSON.parse(readFileSync(new URL("fixtures/workflow-state/complete.json", import.meta.url), "utf8"));
    const base = { ...complete.state, sessionUpdate: "workflow_updated", run_id: "wf_page", name: "page-run" };
    const running = parseRunProgressUpdate({ ...base, status: "active", revision: 1 })!;
    const done = parseRunProgressUpdate({ ...base, revision: 2 })!;
    expect(done.done).toBe(true);
    const { window, doc } = boot(2);
    replay(window, [
      { type: "userMessage", text: "Run it" },
      { type: "runProgress", update: running },
      { type: "runProgress", update: done },
      ...[1, 2, 3].map((i) => ({ type: "userMessage", text: `later-${i}` })),
    ]);
    await settle(window);
    expect(doc.querySelector(".workflow-card")).toBeNull();
    history(window).expandMore();
    await settle(window);
    const fresh = boot(5);
    replay(fresh.window, [{ type: "userMessage", text: "Run it" }, { type: "runProgress", update: running }, { type: "runProgress", update: done }]);
    await settle(fresh.window);
    const card = (d: Document) => (d.querySelector(".workflow-card") as HTMLElement | null)?.textContent;
    expect(card(doc)).toBe(card(fresh.doc));
  });

  it("closes a plan and a question that were answered inside the page", async () => {
    const { window, doc } = boot(1);
    replay(window, [
      { type: "userMessage", text: "plan it" },
      { type: "exitPlanRequest", req: { id: 7, plan: "Do it" } },
      { type: "planResolved", requestId: 7, verdict: "approved" },
      { type: "questionRequest", req: { id: 8, questions: [] } },
      { type: "questionResolved", requestId: 8, outcome: "accepted" },
      { type: "userMessage", text: "later" },
    ]);
    await settle(window);
    history(window).expandMore();
    await settle(window);
    expect(prompts(doc)).toEqual(["plan it", "later"]);
    expect(doc.querySelector(".card.plan")?.classList.contains("resolved")).toBe(true);
    expect(doc.querySelector(".card.question")?.classList.contains("resolved")).toBe(true);
  });

  it("leaves the queued message alone when the page holds an answered question", async () => {
    const { window, doc } = boot(1);
    dispatch(window, { type: "initialState", cwd: "/demo", capabilities: { steerQueuedWaitsForQuestion: true } } as any);
    replay(window, [
      { type: "userMessage", text: "ask me" },
      { type: "questionRequest", req: { id: 8, questions: [] } },
      { type: "questionResolved", requestId: 8, outcome: "accepted" },
      { type: "userMessage", text: "later" },
    ]);
    dispatch(window, { type: "queuedSends", items: ["next"], queued: [{ text: "next" }] } as any);
    await settle(window);
    history(window).expandMore();
    await settle(window);
    expect(prompts(doc)).toEqual(["ask me", "later"]);
    expect(doc.querySelectorAll(".msg.queued")).toHaveLength(1);
    expect(doc.querySelector("#messages")!.lastElementChild!.querySelector(".msg.queued")).not.toBeNull();
  });

  it("shows the prompts a rewind keeps when they were all above the window", async () => {
    const { window, doc } = boot(4);
    replay(window, acpTurns(0, 10));
    await settle(window);
    expect(prompts(doc)).toEqual(["prompt-6", "prompt-7", "prompt-8", "prompt-9"]);
    dispatch(window, { type: "truncateMessages", surviving: 3 } as any);
    await settle(window);
    expect(prompts(doc)).toEqual(["prompt-0", "prompt-1", "prompt-2"]);
    expect(replies(doc)).toEqual(["reply-0", "reply-1", "reply-2"]);
    expect(history(window).prefixRemaining()).toBe(0);
  });
});
