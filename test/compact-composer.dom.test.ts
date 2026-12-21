import { afterEach, describe, expect, it, vi } from "vitest";
import { bootWebview, click, dispatch, type Harness } from "./webview-harness";

const views: Harness[] = [];
afterEach(() => { for (const view of views.splice(0)) view.window.close(); });

function setup({ remote = true, optIn = true, width = 390, pane = false, savedDraft = "" } = {}) {
  const h = bootWebview({ remote, beforeScripts(window) {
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

  it("offers mode via Add only at rest and changes it during a turn", () => {
    const h = setup();
    h.post("setBusy", { value: true });
    h.tap("#add-btn");
    expect(h.node(".compact-mode-item")).toBeTruthy();
    h.tap(".compact-mode-item");
    expect(h.node("#mode-popover").hidden).toBe(false);
    const bypass = [...h.doc.querySelectorAll(".mode-popover-item")].find(el => el.textContent?.includes("Bypass permissions"))!;
    click(h.window, bypass);
    expect(h.posted).toContainEqual({ type: "setMode", modeId: "yolo" });
    expect(h.open()).toBe(false);
    h.tap("#input");
    h.tap("#add-btn");
    expect(h.doc.querySelector(".compact-mode-item")).toBeNull();
  });

  it("shows only reported context above 90% and the provider's risky mode", () => {
    const h = setup();
    const warning = h.node(".compact-context-warning");
    const mode = h.node(".compact-mode-warning");
    h.post("contextUsage", { used: 90000, window: 100000 });
    expect(warning.hidden).toBe(true);
    h.post("contextUsage", { used: 94000, window: 100000 });
    expect(warning.hidden).toBe(false);
    expect(warning.textContent).toBe("Context 94%");
    h.tap(".compact-context-warning");
    expect(h.node("#context-popover").hidden).toBe(false);
    h.tap(".compact-context-warning");
    for (const modeId of ["auto", "acceptEdits", "plan", "agent"]) {
      h.post("modeChanged", { modeId });
      expect(mode.hidden).toBe(true);
    }
    h.post("modeChanged", { modeId: "yolo" });
    expect(mode.hidden).toBe(false);
    expect(mode.textContent).toBe("Bypass permissions");
    h.tap(".compact-mode-warning");
    expect(h.node("#mode-popover").hidden).toBe(false);
    h.tap(".compact-mode-warning");
    h.post("providerState", { providers: [{ id: "muse", connected: true }] });
    h.post("session", { provider: "muse", sessionId: "s2", models: [] });
    h.post("modeChanged", { modeId: "yolo", modes: ["yolo", "agent"] });
    expect(mode.textContent).toBe("Allow all");
    expect(mode.hidden).toBe(false);
    h.post("contextUsage", { used: 94000, window: 100000 });
    h.draft("A longer draft");
    expect(warning.textContent).toBe("Context 94%");
    expect(warning.hidden).toBe(true);
    expect(mode.hidden).toBe(true);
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

  it.each([{ remote: false }, { optIn: false }, { width: 900 }, { pane: true }])(
    "keeps the ordinary renderer layout for %j", options => {
      const h = setup(options);
      h.tap("#input");
      h.draft("Draft");
      expect(h.card.classList.contains("compact-composer")).toBe(false);
      expect(h.open()).toBe(false);
      expect(h.input.closest(".composer-toolbar")).toBeNull();
      h.tap("#add-btn");
      expect(h.doc.querySelector(".compact-mode-item")).toBeNull();
    });
});
