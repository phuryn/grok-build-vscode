import { afterEach, describe, expect, it, vi } from "vitest";
import { bootWebview, click, dispatch, type Harness } from "./webview-harness";

const views: Harness[] = [];
afterEach(() => { for (const view of views.splice(0)) view.window.close(); });

function setup({ remote = true, optIn = true, width = 390, pane = false, savedDraft = "", touch = true } = {}) {
  const h = bootWebview({ remote, beforeScripts(window) {
    window.happyDOM.settings.navigator.maxTouchPoints = touch ? 1 : 0;
    window.happyDOM.setViewport({ width, height: 844 });
    if (optIn) window.document.documentElement.setAttribute("data-compact-composer", "");
    if (pane) window.document.documentElement.setAttribute("data-browser-pane", "");
    if (savedDraft) {
      const original = (window as any).acquireVsCodeApi;
      (window as any).acquireVsCodeApi = () => ({ ...original(), getState: () => ({ composerDrafts: { s1: savedDraft } }) });
    }
  } });
  views.push(h);
  const input = h.doc.querySelector<HTMLTextAreaElement>("#input")!;
  const card = input.closest(".composer-card")!;
  const send = h.doc.querySelector<HTMLButtonElement>("#send-btn")!;
  const node = (selector: string) => h.doc.querySelector<HTMLElement>(selector)!;
  const open = () => card.classList.contains("composer-open");
  const tap = (selector: string) => click(h.window, node(selector));
  const draft = (text: string) => {
    input.value = text;
    input.dispatchEvent(new h.window.Event("input", { bubbles: true }) as unknown as Event);
  };
  const post = (type: string, extra = {}) => dispatch(h.window, { type, ...extra });
  post("initialState", { capabilities: { queueSendChips: true, remoteSteering: true } });
  post("session", { provider: "claude", sessionId: "s1", currentModelId: "opus",
    models: [{ modelId: "opus", name: "Opus 5.5", reasoningEffort: "xhigh", reasoningEfforts: ["low", "medium", "high", "xhigh", "max"] }] });
  post("modeChanged", { modeId: "agent", modes: ["agent", "auto", "acceptEdits", "plan", "yolo"] });
  post("setBusy", { value: false });
  h.posted.length = 0;
  return { ...h, input, card, send, node, open, tap, draft, post };
}

describe("compact composer disclosure", () => {
  it("expands on New without waiting for the host to name the chat", () => {
    const h = setup();
    h.post("sessionName", { sessionId: "s1", name: "Old", cwd: "/repo", hasHistory: true });
    h.tap("#new-btn");
    expect(h.open()).toBe(true);
  });

  it("uses the expanded height during an empty startup, but not during restore", () => {
    const h = setup();
    h.post("clearMessages");
    h.doc.body.classList.add("identity-restoring");
    h.post("startupStatus", { provider: "grok", stage: "starting", elapsedMs: 0 });
    h.post("sessions", { activeId: null, entries: [] });
    expect(h.open()).toBe(false);
    h.doc.body.classList.remove("identity-restoring");
    h.post("sessions", { activeId: null, entries: [] });
    expect(h.open()).toBe(true);
  });

  it("uses that height when the chat list comes before the startup status", () => {
    const h = setup();
    h.post("clearMessages");
    h.post("sessions", { activeId: null, entries: [] });
    expect(h.open()).toBe(false);
    h.post("startupStatus", { provider: "grok", stage: "starting", elapsedMs: 0 });
    expect(h.open()).toBe(true);
  });

  it("opens on activation, survives blur and closes on an empty outside tap", () => {
    const h = setup();
    expect(h.card.classList.contains("compact-composer")).toBe(true);
    h.input.focus();
    expect(h.open()).toBe(false);
    h.tap("#input");
    expect(h.open()).toBe(true);
    h.input.blur();
    expect(h.open()).toBe(true);
    h.tap("#messages");
    expect(h.open()).toBe(false);
  });

  it("shows a new chat's model without a tap, and stays closed once the person closes it", () => {
    const h = setup();
    const named = (sessionId: string, extra = {}) => h.post("sessionName", { sessionId, name: "New session", cwd: "/repo", ...extra });
    named("s1", { hasHistory: true });
    expect(h.open()).toBe(false);
    named("s2", { newChat: true });
    expect(h.open()).toBe(true);
    h.tap("#messages");
    expect(h.open()).toBe(false);
    named("s2", { newChat: true });
    expect(h.open()).toBe(false);
    named("s3", { hasHistory: true });
    expect(h.open()).toBe(false);
  });

  it.each(["keydown", "beforeinput", "paste"])("opens on %s without a prior tap", type => {
    const h = setup();
    h.input.focus();
    const event = type === "keydown" ? new h.window.KeyboardEvent(type, { key: "a", bubbles: true })
      : new h.window.Event(type, { bubbles: true });
    h.input.dispatchEvent(event as unknown as Event);
    expect(h.open()).toBe(true);
  });

  it("opens on keyboard navigation into the field", () => {
    const h = setup();
    h.node("#add-btn").focus();
    h.doc.dispatchEvent(new h.window.KeyboardEvent("keydown", { key: "Tab", bubbles: true }) as unknown as Event);
    h.input.focus();
    expect(h.open()).toBe(true);
  });

  it("opens after a real field tap completes and stays at rest when keyboard navigation leaves automatic focus", async () => {
    const h = setup();
    h.input.focus();
    h.input.dispatchEvent(new h.window.KeyboardEvent("keydown", { key: "Tab", bubbles: true }) as unknown as Event);
    h.node("#add-btn").focus();
    expect(h.open()).toBe(false);
    const pointer = (type: string) => new h.window.PointerEvent(type, { pointerId: 1, bubbles: true, pointerType: "touch" });
    h.input.dispatchEvent(pointer("pointerdown") as unknown as Event);
    expect(h.open()).toBe(false);
    h.input.dispatchEvent(pointer("pointerup") as unknown as Event);
    h.tap("#input");
    await vi.waitFor(() => expect(h.open()).toBe(true));
  });

  it("keeps a draft open when focus leaves and closes on a successful send", () => {
    const h = setup();
    h.draft("Write a report");
    h.tap("#messages");
    expect(h.open()).toBe(true);
    h.tap("#send-btn");
    expect(h.posted).toContainEqual(expect.objectContaining({ type: "send", text: "Write a report" }));
    expect(h.input.value).toBe("");
    expect(h.open()).toBe(true);
    h.post("userMessage", { text: "Write a report", submissionId: h.posted.find(msg => msg.type === "send")!.submissionId });
    expect(h.open()).toBe(false);
  });

  it("keeps a refused queue with attachments open", () => {
    const h = setup();
    h.post("initialState", { capabilities: {} });
    h.post("setBusy", { value: true });
    h.draft("Keep this draft");
    h.post("chips", { chips: [{ id: "file:one", path: "/a.txt", relPath: "a.txt" }] });
    h.tap("#send-btn");
    expect(h.posted.some(msg => msg.type === "queueSend")).toBe(false);
    expect(h.input.value).toBe("Keep this draft");
    expect(h.open()).toBe(true);
  });

  it("opens for a restored draft and a returned submission", () => {
    const h = setup();
    h.post("restoreComposer", { text: "Saved draft", draft: true });
    expect(h.input.value).toBe("Saved draft");
    expect(h.open()).toBe(true);
    h.tap("#send-btn");
    expect(h.input.value).toBe("");
    expect(h.open()).toBe(true);
    h.post("restoreComposer", { text: "Saved draft", handedBack: true });
    expect(h.input.value).toBe("Saved draft");
    expect(h.open()).toBe(true);
  });

  it("opens a saved draft when its conversation binds on load", () => {
    const h = setup({ savedDraft: "Saved before rebuilding the view" });
    h.post("sessionName", { sessionId: "s1", name: "Field notes", hasHistory: true });
    expect(h.input.value).toBe("Saved before rebuilding the view");
    expect(h.open()).toBe(true);
  });

  it("holds for attachments, pending reads, and the system picker", () => {
    const h = setup();
    const beginRead = (h.window as any).grokBeginImageRead as () => () => void;
    const finish = beginRead();
    expect(h.open()).toBe(true);
    h.tap("#messages");
    expect(h.open()).toBe(true);
    h.post("chips", { chips: [{ id: "file:one", path: "/a.txt", relPath: "a.txt" }] });
    finish();
    h.tap("#messages");
    expect(h.open()).toBe(true);
    h.post("chips", { chips: [] });
    const closePicker = (h.window as any).grokHoldComposerPicker();
    h.tap("#messages");
    expect(h.open()).toBe(true);
    closePicker();
    h.tap("#messages");
    expect(h.open()).toBe(false);
  });

  it("keeps recording and transcription open until they finish", () => {
    const h = setup();
    for (const status of ["listening", "transcribing"]) {
      h.post("voiceState", { status });
      h.tap("#messages");
      expect(h.open()).toBe(true);
    }
    h.post("voiceState", { status: "idle" });
    h.tap("#messages");
    expect(h.open()).toBe(false);
  });

  it("keeps the composer open while a sibling picker is open", () => {
    const h = setup();
    h.tap("#input");
    h.tap("#gear-btn");
    expect(h.node("#gear-popover").hidden).toBe(false);
    h.input.blur();
    h.tap("#messages");
    expect(h.open()).toBe(true);
    expect(h.node("#gear-popover").hidden).toBe(true);
    h.tap("#messages");
    expect(h.open()).toBe(false);
  });

  it("keeps Add for attachments and changes mode through the model picker during a turn", () => {
    const h = setup();
    h.post("setBusy", { value: true });
    h.tap("#add-btn");
    expect(h.node("#add-popover").hidden).toBe(false);
    expect(h.node("#add-popover").textContent).not.toContain("Pick mode");
    expect(h.node("#add-popover [data-upload-row=photo]")).toBeTruthy();
    h.tap("#add-btn");
    expect(h.open()).toBe(false);
    h.tap("#input");
    h.tap("#gear-btn");
    expect(h.node("#gear-popover").hidden).toBe(false);
    h.tap('[data-picker-page="mode"]');
    expect(h.node('.mode-popover-item[aria-checked="true"]').textContent).toContain("Agent");
    h.tap('[data-mode="yolo"]');
    expect(h.posted.filter(msg => msg.type === "setMode")).toEqual([{ type: "setMode", modeId: "yolo" }]);
    expect(h.node("#gear-popover").hidden).toBe(false);
    h.post("modeChanged", { modeId: "yolo", modes: ["agent", "auto", "acceptEdits", "plan", "yolo"] });
    expect(h.node('.mode-popover-item[aria-checked="true"]').textContent).toContain("Bypass permissions");
    h.tap(".model-sheet");
    expect(h.posted.filter(msg => msg.type === "setMode")).toHaveLength(1);
    h.tap("#add-btn");
    expect(h.node("#add-popover").textContent).not.toContain("Pick mode");
  });

  it("moves one live context ring and its popover into the header at every fullness", () => {
    const h = setup();
    const ring = h.node("#donut");
    expect(ring.parentElement).toBe(h.node("#session-head"));
    expect(h.node("#context-popover").parentElement).toBe(h.node("#session-head"));
    expect(h.doc.querySelector(".composer #donut, .compact-context-warning")).toBeNull();
    for (const [used, percent, color] of [[0, 0, "green"], [42000, 42, "green"], [62000, 62, "green"], [90000, 90, "yellow"], [90499, 90, "yellow"], [90500, 91, "red"], [100000, 100, "red"], [94000, 94, "red"]] as const) {
      h.post("contextUsage", { used, window: 100000 });
      expect(h.node("#donut-arc").getAttribute("stroke")).toContain(`charts-${color}`);
      expect(h.node("#donut-label").textContent).toBe(percent === 100 ? "100" : percent + "%");
      expect(ring.getAttribute("aria-label")).toContain(`(${percent}%)`);
    }
    expect(ring.getAttribute("aria-label")).toContain("94%");
    h.tap("#session-head #donut");
    expect(h.node("#context-popover").hidden).toBe(false);
    expect(h.node("#context-popover").style.bottom).toBe("auto");
    expect(h.node("#context-popover").textContent).toContain("94%");
    h.doc.dispatchEvent(new h.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as unknown as Event);
    expect(h.node("#context-popover").hidden).toBe(true);
    h.tap("#input");
    expect(h.node("#donut")).toBe(ring);
    expect(ring.parentElement).toBe(h.node("#session-head"));
  });

  it("gives the context details and the model picker one browser history step each", () => {
    const h = setup();
    const layers = (h.window as any).afkpilotLayers;
    const steps: number[] = [];
    h.window.addEventListener("afkpilot-layers", () => { steps.push(layers.historyDepth); });
    h.post("contextUsage", { used: 62000, window: 100000 });
    h.tap("#session-head #donut");
    expect(layers.historyDepth).toBe(1);
    expect(layers.dismissTop()).toBe(true);
    expect(h.node("#context-popover").hidden).toBe(true);
    h.tap("#gear-btn");
    expect(layers.historyDepth).toBe(1);
    expect(layers.dismissTop()).toBe(true);
    expect(h.node("#gear-popover").hidden).toBe(true);
    expect(layers.dismissTop()).toBe(false);
    expect(steps).toEqual([1, 0, 1, 0]);
  });

  it("preserves the provider's risky mode label and its direct menu", () => {
    const h = setup();
    const mode = h.node(".compact-mode-warning");
    for (const modeId of ["auto", "acceptEdits", "agent"]) {
      h.post("modeChanged", { modeId });
      expect(mode.hidden).toBe(true);
    }
    h.post("modeChanged", { modeId: "plan" });
    expect(mode.hidden).toBe(false);
    expect(mode.textContent).toBe("Plan mode");
    h.post("modeChanged", { modeId: "yolo" });
    expect(mode.hidden).toBe(false);
    expect(mode.textContent).toBe("Bypass permissions");
    h.tap(".compact-mode-warning");
    expect(h.node("#gear-popover").dataset.page).toBe("mode");
    h.tap(".model-sheet");
    h.post("providerState", { providers: [{ id: "muse", connected: true }] });
    h.post("session", { provider: "muse", sessionId: "s2", models: [] });
    h.post("modeChanged", { modeId: "yolo", modes: ["yolo", "agent"] });
    expect(mode.textContent).toBe("Allow all");
    expect(mode.hidden).toBe(false);
    h.draft("A longer draft");
    expect(mode.hidden).toBe(false);
    expect(h.node(".compact-composer-warnings").nextElementSibling).toBe(h.card);
  });

  it("hides the header context action when the conversation becomes read-only, then restores it", () => {
    const h = setup();
    h.post("contextUsage", { used: 94000, window: 100000 });
    h.tap("#donut");
    expect(h.node("#context-popover").hidden).toBe(false);
    h.post("sessionName", { sessionId: "s1", name: "Field notes", continuedIn: { id: "s2", title: "Continued" } });
    expect(h.node("#donut").hidden).toBe(true);
    expect(h.node("#context-popover").hidden).toBe(true);
    h.post("sessionName", { sessionId: "s2", name: "Continued" });
    expect(h.node("#donut").hidden).toBe(false);
    expect(h.node("#donut").parentElement).toBe(h.node("#session-head"));
  });

  it("keeps a pressed Stop in place through a turn transition without sending the draft", async () => {
    const h = setup();
    h.post("setBusy", { value: true });
    h.draft("Steer this");
    const stop = h.node(".send.stop:not([hidden])");
    const pointer = (type: string) => new h.window.PointerEvent(type, { pointerId: 1, bubbles: true, pointerType: "touch" });
    stop.dispatchEvent(pointer("pointerdown") as unknown as Event);
    h.post("setBusy", { value: false });
    expect(stop.hidden).toBe(false);
    stop.dispatchEvent(pointer("pointerup") as unknown as Event);
    click(h.window, stop);
    expect(h.posted.some(msg => msg.type === "cancel" || msg.type === "send")).toBe(false);
    await vi.waitFor(() => expect(stop.hidden).toBe(true));
    expect(h.input.value).toBe("Steer this");
  });

  it("does not cover a pressed Stop with the sheet during a second pointer gesture", async () => {
    const h = setup();
    h.post("setBusy", { value: true });
    h.post("modeChanged", { modeId: "plan", modes: ["agent", "plan", "yolo"] });
    h.tap("#input");
    const pointer = (type: string, pointerId: number) => new h.window.PointerEvent(type, { pointerId, bubbles: true, pointerType: "touch" });
    const stop = h.node(".send.stop:not([hidden])");
    stop.dispatchEvent(pointer("pointerdown", 1) as unknown as Event);
    for (const selector of ["#gear-btn", ".compact-mode-warning"]) {
      const target = h.node(selector);
      target.dispatchEvent(pointer("pointerdown", 2) as unknown as Event);
      target.dispatchEvent(pointer("pointerup", 2) as unknown as Event);
      click(h.window, target);
      expect(h.node("#gear-popover").hidden).toBe(true);
    }
    h.post("openModePopover");
    expect(h.node("#gear-popover").hidden).toBe(true);
    stop.dispatchEvent(pointer("pointerup", 1) as unknown as Event);
    click(h.window, stop);
    expect(h.posted.filter(message => message.type === "cancel")).toHaveLength(1);
    await vi.waitFor(() => expect(h.open()).toBe(true));
  });

  it("does not turn a pressed quiet Send into cancellation when a turn starts", async () => {
    const h = setup();
    const pointer = (type: string) => new h.window.PointerEvent(type, { pointerId: 1, bubbles: true, pointerType: "touch" });
    h.send.dispatchEvent(pointer("pointerdown") as unknown as Event);
    h.post("setBusy", { value: true });
    expect(h.send.classList.contains("quiet")).toBe(true);
    h.send.dispatchEvent(pointer("pointerup") as unknown as Event);
    click(h.window, h.send);
    expect(h.posted.some(msg => msg.type === "cancel")).toBe(false);
    await vi.waitFor(() => expect(h.send.classList.contains("stop")).toBe(true));
  });

  it.each([{ remote: false }, { optIn: false }, { width: 900 }, { pane: true }, { touch: false }])(
    "keeps the ordinary renderer layout for %j", options => {
      const h = setup(options);
      h.tap("#input");
      h.draft("Draft");
      expect(h.card.classList.contains("compact-composer")).toBe(false);
      expect(h.open()).toBe(false);
      expect(h.input.closest(".composer-toolbar")).toBeNull();
      expect(h.node(".composer-toolbar #donut")).toBeTruthy();
      expect(h.node(".composer #context-popover")).toBeTruthy();
      expect(h.doc.querySelector(".compact-model-slot")).toBeNull();
      h.post("contextUsage", { used: 62000, window: 100000 });
      expect(h.node("#donut-label").textContent).toBe("62K/100K");
      h.tap("#gear-btn");
      expect(h.doc.querySelector(".model-sheet[open]")).toBeNull();
      expect(h.doc.querySelector('[data-picker-page="mode"]')).not.toBeNull();
      h.tap("#add-btn");
      expect(h.doc.querySelector(".compact-mode-item")).toBeNull();
    });
});
