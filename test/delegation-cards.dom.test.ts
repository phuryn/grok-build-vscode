import { afterEach, describe, expect, it } from "vitest";
import { bootWebview, dispatch, click, type Harness } from "./webview-harness";

const windows: Harness["window"][] = [];
afterEach(() => { for (const window of windows.splice(0)) window.happyDOM.abort(); });

function view(provider = "grok", { searchYields = false } = {}) {
  let now = 100_000;
  let perf = 0;
  const ticks: (() => void)[] = [];
  const h = bootWebview({ beforeScripts(window) {
    (window as any).Date = class extends window.Date { static now() { return now; } };
    // Find searches in 8 ms slices timed by performance.now(). On the real
    // clock a loaded machine could yield mid-search, and a test asserting
    // straight after next() then raced the rest of the search. Frozen here
    // unless a test asks for a search that yields after every node.
    Object.defineProperty(window.performance, "now", { configurable: true, value: () => (searchYields ? (perf += 10) : perf) });
    const interval = window.setInterval.bind(window);
    window.setInterval = ((fn: () => void, ms: number) => {
      if (ms === 1000) { ticks.push(fn); return 123; }
      return interval(fn, ms);
    }) as any;
  } });
  windows.push(h.window);
  dispatch(h.window, { type: "providerState", providers: [{ id: provider }] });
  dispatch(h.window, { type: "session", sessionId: "parent", provider, models: [] });
  return { ...h, tick(ms: number) { now += ms; for (const fn of ticks) fn(); } };
}

function subagent(h: Harness, status = "in_progress", extra = {}) {
  dispatch(h.window, { type: h.doc.querySelector(".subagent-card") ? "toolCallUpdate" : "toolCall", call: {
    toolCallId: "child-tool", title: "spawn_subagent", child_session_id: "child",
    rawInput: { description: "Check facts" }, status, ...extra,
  } });
  return h.doc.querySelector(".subagent-card")!;
}
function workflow(h: Harness, provider: string, status = "running", extra = {}) {
  dispatch(h.window, { type: "runProgress", update: {
    id: "run", kind: "workflow", title: "Check facts", displayName: "check",
    phase: status, done: status !== "running", failed: status === "failed",
    controlsAvailable: provider === "grok",
    phases: [{ title: "Secret step name", state: status === "running" ? "active" : "done" }],
    agents: [{ id: "agent", label: "Researcher", state: status, tokensUsed: 36420 }],
    agentsUsed: 1, ...extra,
  } });
  return h.doc.querySelector(".workflow-card")!;
}
const liveWorkflow = (h: Harness) => h.doc.querySelector(".workflow-pin-run")!;
function header(card: Element, kind: string, status: string, expandable: boolean) {
  const row = card.querySelector(".delegation-header")!;
  expect([...row.children].map(el => [...el.classList].find(c => c.startsWith("delegation-"))))
    .toEqual(["delegation-icon", "delegation-kind", "delegation-name", ...(kind === "Workflow" ? ["delegation-dots"] : []),
      "delegation-status", "delegation-time", ...(expandable ? ["delegation-chevron"] : [])]);
  expect(row.querySelector(".delegation-icon svg")).not.toBeNull();
  expect(row.querySelector(".delegation-kind")!.textContent).toBe(kind);
  expect(row.querySelector(".delegation-status")!.textContent).toBe(status);
  expect(row.textContent).not.toMatch(/tokens|Secret step|Child prose|updated|Output/);
  expect(row.getAttribute("aria-expanded")).toBe("false");
  expect(card.querySelector(".blink-dots")).toBeNull();
  return row;
}

describe("Find inside a closed card", () => {
  const find = (h: Harness, q: string) => {
    const api = (h.window as any).__grokFind;
    api.open(); api.setQuery(q); api.next();
    return api;
  };

  it("finds a live child's task and opens its activity in the panel", () => {
    const h = view("claude");
    const card = subagent(h, "in_progress", { stopToken: "live-child",
      rawInput: { description: "Check facts", prompt: "Search the archives for the citation." } });
    dispatch(h.window, { type: "childStream", childSessionId: "child", event: "toolCall",
      call: { toolCallId: "read", kind: "read", title: "Read extract.txt" } });
    find(h, "archives");
    expect(h.doc.querySelector(".workflow-pin-summary")?.getAttribute("aria-expanded")).toBe("true");
    expect(h.doc.querySelector(".workflow-pin-task-details-toggle")?.getAttribute("aria-expanded")).toBe("true");
    expect((card.querySelector(".subagent-stream") as HTMLElement).hidden).toBe(false);
    expect(card.querySelector(".subagent-stream")?.textContent).toContain("extract.txt");
  });

  it("opens a finished subagent card and keeps it open through the refresh timer", () => {
    const h = view("claude");
    const card = subagent(h);
    subagent(h, "completed", { rawOutput: { text: "needle in the result" }, _meta: { subagentUsage: { tokens: 10, durationMs: 1000 } } });
    expect((card.querySelector(".subagent-result") as HTMLElement).hidden).toBe(true);
    find(h, "needle");
    h.tick(3000);
    expect((card.querySelector(".subagent-result") as HTMLElement).hidden).toBe(false);
    expect(card.querySelector(".delegation-header")!.getAttribute("aria-expanded")).toBe("true");
  });

  it("opens a finished workflow's closed report when the hit is inside it", () => {
    const h = view();
    const card = workflow(h, "grok", "done", { phases: [{ title: "Needle step", state: "done" }] });
    const report = card.querySelector("details") as HTMLDetailsElement;
    expect(report.open).toBe(false);
    find(h, "Needle step");
    expect(report.open).toBe(true);
    workflow(h, "grok", "done", { phases: [{ title: "Needle step", state: "done" }] });
    expect(report.open).toBe(true);
  });

  // What a slow machine does: the search yields between slices, so next()
  // lands before the search reaches the card. The card must still open once
  // the search finishes, and stay open.
  it("opens the card once a search that yields mid-way finishes", async () => {
    const h = view("grok", { searchYields: true });
    const card = workflow(h, "grok", "done", { phases: [{ title: "Needle step", state: "done" }] });
    const report = card.querySelector("details") as HTMLDetailsElement;
    find(h, "Needle step");
    const count = () => h.doc.querySelector(".find-count")!.textContent || "";
    expect(count()).toMatch(/…$/);
    for (let i = 0; i < 2000 && /…$/.test(count()); i++) await new Promise(resolve => h.window.setTimeout(resolve, 0));
    expect(count()).not.toMatch(/…$/);
    expect(report.open).toBe(true);
    workflow(h, "grok", "done", { phases: [{ title: "Needle step", state: "done" }] });
    expect(report.open).toBe(true);
  });

  it.each(["running", "done"])("leaves an empty %s workflow card closed when Find has no step to reveal", status => {
    const h = view("claude");
    const card = workflow(h, "claude", status, { phases: [], agents: [], agentsUsed: undefined, controlsAvailable: false });
    find(h, "Steps");
    const row = (status === "running" ? liveWorkflow(h) : card).querySelector(".delegation-header")!;
    expect(row.getAttribute("aria-expanded")).toBe("false");
    expect(row.querySelector(".delegation-chevron")).toBeNull();
    if (status === "done") expect((card.querySelector("details") as HTMLDetailsElement).open).toBe(false);
    else {
      expect(card.classList.contains("workflow-trace")).toBe(true);
      expect((liveWorkflow(h).querySelector(".workflow-expanded") as HTMLElement).hidden).toBe(true);
    }
  });
});

describe("header dots for long workflows", () => {
  const shown = (card: Element) => [...card.querySelector(".delegation-header .workflow-dots")!.children]
    .filter(el => !(el as HTMLElement).hidden)
    .map(el => el.classList.contains("workflow-dots-more") ? "…" : (el as HTMLElement).dataset.state);
  const steps = (states: string[]) => states.map((state, i) => ({ title: `Step ${i + 1}`, state }));

  it("keeps every dot up to four steps", () => {
    const h = view();
    workflow(h, "grok", "running", { phases: steps(["done", "done", "active", "pending"]) });
    expect(shown(liveWorkflow(h)))
      .toEqual(["done", "done", "active", "pending"]);
  });

  it("windows eight steps to the current one and its neighbours, marking what is hidden", () => {
    const h = view();
    workflow(h, "grok", "running", { phases: steps(["active", ...Array(7).fill("pending")]) });
    expect(shown(liveWorkflow(h)))
      .toEqual(["active", "pending", "pending", "…"]);
    workflow(h, "grok", "running", { phases: steps(["done", "done", "done", "active", "pending", "pending", "pending", "pending"]) });
    expect(shown(liveWorkflow(h)))
      .toEqual(["…", "done", "active", "pending", "…"]);
    expect(shown(workflow(h, "grok", "done", { phases: steps(Array(8).fill("done")) })))
      .toEqual(["…", "done", "done", "done"]);
  });

  // The stepper keeps every step without adding empty roster groups.
  it("keeps the full list of steps inside the card", () => {
    const h = view();
    workflow(h, "grok", "running", { phases: steps(["done", "active", ...Array(6).fill("pending")]) });
    const card = liveWorkflow(h);
    expect(card.querySelectorAll(".workflow-phases > .workflow-phase")).toHaveLength(8);
    expect([...card.querySelectorAll(".workflow-phases > li")].filter(li => !(li as HTMLElement).hidden)
      .map(li => li.textContent)).toEqual(["Step 1", "Step 2", "Step 3", "+5"]);
    // Only started steps and agents need roster groups.
    expect([...card.querySelectorAll(".workflow-group-title")].map(el => el.textContent))
      .toEqual(["Step 1", "Step 2", "Other"]);
    expect(card.querySelector(".workflow-group-next")).toBeNull();
    expect(card.querySelectorAll(".workflow-phases button.workflow-step")).toHaveLength(2);
  });
});

describe("a delegation card ends the narration above it", () => {
  // Muse hides the rows that launch and await a delegation, so nothing but the
  // card separates the reply before it from the reply after it.
  it.each(["subagent", "workflow"])("the %s card keeps the replies on either side apart", async kind => {
    const h = view("muse");
    dispatch(h.window, { type: "messageChunk", text: "Delegating that now." });
    const card = kind === "subagent" ? subagent(h) : workflow(h, "muse");
    dispatch(h.window, { type: "messageChunk", text: "The subagent found three files." });
    await new Promise(resolve => h.window.requestAnimationFrame(() => resolve(undefined)));
    const bubbles = [...h.doc.querySelectorAll(".msg.agent")];
    // The last bubble also carries the turn's time; only the reply text matters here.
    expect(bubbles.map(b => b.textContent!.trim().replace(/\s*\d{1,2}:\d{2}\s*[AP]M$/, "")))
      .toEqual(["Delegating that now.", "The subagent found three files."]);
    expect(bubbles[0].compareDocumentPosition(card) & h.window.Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(card.compareDocumentPosition(bubbles[1]) & h.window.Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("quiet delegation card contract", () => {
  it.each(["grok", "claude", "codex"])("%s subagent has a live trace and the same closed header for done and failed", provider => {
    for (const state of ["running", "done", "failed"]) {
      const h = view(provider);
      subagent(h, "in_progress", { stopToken: "live-child" });
      expect(h.doc.querySelector("#messages .subagent-card")).toBeNull();
      expect(h.doc.querySelector("#messages .subagent-trace")?.textContent).toContain("Check facts · live below");
      if (state === "running") continue;
      const card = subagent(h, state === "done" ? "completed" : "failed", {
        rawOutput: { text: "**Result**" }, _meta: { subagentUsage: { tokens: 36420, durationMs: 7343 } },
      });
      header(card, "Subagent", state, true);
      expect((card.querySelector(".subagent-result") as HTMLElement).hidden).toBe(true);
      expect(card.querySelector(".delegation-meta")!.textContent).toBe("36.42K tokens");
      expect(card.querySelector(".subagent-time")!.textContent).toBe("0:07");
    }
  });

  it.each(["grok", "claude", "muse"])("%s workflow shares its strip row header with the finished report", provider => {
    for (const state of ["running", "done", "failed"]) {
      const h = view(provider);
      const card = workflow(h, provider, state);
      const surface = state === "running" ? h.doc.querySelector(".workflow-pin-run")! : card;
      header(surface, "Workflow", state, true);
      if (state === "running") {
        expect(card.classList.contains("workflow-trace")).toBe(true);
        expect((surface.querySelector(".workflow-expanded") as HTMLElement).hidden).toBe(true);
      } else expect((card.querySelector("details") as HTMLDetailsElement).open).toBe(false);
      expect(surface.querySelector(".delegation-meta")!.textContent).toBe("1 agent · 36.42K tokens");
    }
  });

  it("offers a chevron only when activity, result, metadata or controls exist", () => {
    const h = view("claude");
    const card = subagent(h, "in_progress", { stopToken: "live-child" });
    const row = h.doc.querySelector<HTMLButtonElement>(".workflow-pin-task-details-toggle")!;
    expect(row.hidden).toBe(true);
    dispatch(h.window, { type: "childStream", childSessionId: "child", event: "messageChunk", text: "Child prose" });
    expect(row.hidden).toBe(false);
    h.doc.querySelector<HTMLButtonElement>(".workflow-pin-summary")!.click();
    expect(row.tagName).toBe("BUTTON"); // native Enter/Space activation
    expect(row.tabIndex).toBe(0);
    click(h.window, row);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    expect(row.querySelector(".delegation-chevron")!.classList.contains("is-open")).toBe(true);
    expect((card.querySelector(".subagent-stream") as HTMLElement).hidden).toBe(false);
    const empty = workflow(h, "claude", "failed", { phases: [], agents: [], agentsUsed: undefined });
    const summary = header(empty, "Workflow", "failed", false);
    click(h.window, summary);
    expect((empty.querySelector("details") as HTMLDetailsElement).open).toBe(false);
    expect(empty.textContent).not.toMatch(/No agents reported|final workflow update|historical workflow update/);
  });

  it.each(["subagent", "workflow"])("%s measures time only after a live start and freezes at completion", kind => {
    const h = view(kind === "subagent" ? "codex" : "muse");
    const send = (status = "running") => kind === "subagent"
      ? subagent(h, status === "running" ? "in_progress" : "completed", { stopToken: "live-child" })
      : workflow(h, "muse", status);
    const card = send();
    h.tick(5000);
    const liveSurface = kind === "workflow" ? liveWorkflow(h) : h.doc.querySelector(".workflow-pin-task")!;
    expect(liveSurface.querySelector(".delegation-time")!.textContent).toBe("0:05");
    send("done"); h.tick(60000);
    expect(card.querySelector(".delegation-time")!.textContent).toBe("0:05");
    send("done");
    expect(card.querySelector(".delegation-time")!.textContent).toBe("0:05");
    const replay = view();
    dispatch(replay.window, { type: "historyReplay", active: true });
    if (kind === "subagent") subagent(replay); else workflow(replay, "muse");
    if (kind === "subagent") subagent(replay, "completed"); else workflow(replay, "muse", "done");
    dispatch(replay.window, { type: "historyReplay", active: false });
    const restored = replay.doc.querySelector(kind === "subagent" ? ".subagent-card" : ".workflow-card")!;
    replay.tick(60000);
    expect(restored.querySelector(".delegation-time")!.textContent).toBe("");
    expect((restored.querySelector(".delegation-time") as HTMLElement).hidden).toBe(true);
    const terminalFirst = view();
    const finished = kind === "subagent" ? subagent(terminalFirst, "completed") : workflow(terminalFirst, "muse", "done");
    expect(finished.querySelector(".delegation-time")!.textContent).toBe("");
  });

  it("advances reported workflow time and puts two-minute staleness in the live header", () => {
    const h = view();
    const card = workflow(h, "grok", "running", { elapsedMs: 10000 });
    h.tick(119000);
    expect(liveWorkflow(h).querySelector(".delegation-time")!.textContent).toBe("2:09");
    expect(liveWorkflow(h).querySelector(".delegation-status")!.textContent).toBe("running");
    h.tick(1000);
    expect([...h.doc.querySelectorAll(".delegation-status")].map(el => el.textContent)).toEqual(["no update for 2 min"]);
    workflow(h, "grok", "done", { elapsedMs: 123000 }); h.tick(60000);
    expect(card.querySelector(".delegation-time")!.textContent).toBe("2:03");
    expect(card.querySelector(".delegation-status")!.textContent).toBe("done");
    expect(h.doc.querySelector(".workflow-receipt")).toBeNull();
  });

  it("does not rewind elapsed on duplicate receipts, and hides the clock during a reported pause", () => {
    const h = view();
    workflow(h, "grok", "running", { elapsedMs: 10000 });
    const card = liveWorkflow(h);
    h.tick(5000);
    workflow(h, "grok", "running", { elapsedMs: 10000 });
    expect(card.querySelector(".delegation-time")!.textContent).toBe("0:15");
    workflow(h, "grok", "running", { elapsedMs: 16000, phase: "user_paused" });
    h.tick(150000);
    expect(card.querySelector(".delegation-time")!.hasAttribute("hidden")).toBe(true);
    expect(card.querySelector(".delegation-status")!.textContent).toBe("paused");
    expect([...card.querySelectorAll(".workflow-heading .workflow-pin-task-actions > button")].map(b => b.textContent)).toEqual(["Resume", "Stop"]);
    workflow(h, "grok", "running", { elapsedMs: 16000, phase: "running" });
    expect(card.querySelector(".delegation-time")!.textContent).toBe("0:16");
  });

  it("keeps Claude's Allowed Workflow decision row", () => {
    const h = view("claude");
    dispatch(h.window, { type: "historyBatch", messages: [
      { type: "permissionRequest", req: { id: 9, toolCall: { toolCallId: "approval", title: "Workflow", kind: "other" }, options: [] } },
      { type: "permissionResolved", requestId: 9, optionId: "once" },
    ] });
    workflow(h, "claude");
    expect(h.doc.querySelector(".card.permission")!.textContent).toMatch(/Allowed\s*Workflow/);
  });

  it.each(["subagent", "workflow"])("%s result uses assistant markdown and copies the source", async kind => {
    const h = view();
    const source = "## Result\n\n**Source** [unsafe](javascript:alert(1)) <script>bad()</script>";
    const card = kind === "subagent" ? subagent(h, "completed", { rawOutput: { text: source } })
      : workflow(h, "grok", "done", { workflowContent: { resultSummary: source } });
    const result = card.querySelector(".delegation-result")!;
    const body = result.firstElementChild!;
    expect(body.innerHTML.replaceAll(' dir="auto"', "")).toBe((h.window as any).__grokRenderMarkdown(source));
    expect(body.querySelector("script")).toBeNull();
    expect(card.querySelector(".subagent-result-label, .workflow-output-label")).toBeNull();
    click(h.window, card.querySelector(".delegation-header")!);
    const button = result.querySelector(".msg-copy-btn")!;
    expect(button.parentElement).toBe(result.lastElementChild);
    click(h.window, button);
    expect(await h.window.navigator.clipboard.readText()).toBe(source);
  });

  it("reads Grok lifecycle tokens even when tool completion wins the race", () => {
    const h = view();
    const card = subagent(h);
    dispatch(h.window, { type: "subagentUpdate", update: { sessionUpdate: "subagent_spawned", subagent_id: "child" } });
    subagent(h, "completed", { rawOutput: { text: "Answer" } });
    dispatch(h.window, { type: "subagentUpdate", update: { sessionUpdate: "subagent_finished", subagent_id: "child",
      status: "completed", duration_ms: 9000, tokens_used: 36420 } });
    expect(card.querySelector(".delegation-meta")!.textContent).toBe("36.42K tokens");
    expect((card.querySelector(".delegation-meta") as HTMLElement).hidden).toBe(true);
    expect(card.querySelector(".delegation-time")!.textContent).toBe("0:09");
  });

  it("omits Muse's raw workflow tool on live and replay updates", () => {
    for (const replay of [false, true]) {
      const h = view("muse");
      dispatch(h.window, { type: "historyReplay", active: replay });
      dispatch(h.window, { type: "toolCall", call: { toolCallId: "raw", title: "workflow", kind: "other", status: "in_progress" } });
      workflow(h, "muse");
      dispatch(h.window, { type: "toolCallUpdate", call: { toolCallId: "raw", title: "workflow", kind: "other", status: "completed" } });
      dispatch(h.window, { type: "historyReplay", active: false });
      expect(h.doc.querySelector(".tool-flat, .tool-group")).toBeNull();
      expect(h.doc.querySelectorAll(".workflow-card")).toHaveLength(1);
    }
  });
});
