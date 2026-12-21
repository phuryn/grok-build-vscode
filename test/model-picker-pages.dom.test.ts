import { describe, expect, it } from "vitest";
import { bootWebview, click, dispatch, pickerPage } from "./webview-harness";

function setup(surface: "desk" | "sheet" | "pane" | "wide") {
  const h = bootWebview({ remote: surface !== "desk", vscode: surface === "desk", beforeScripts(w) {
    if (surface === "desk") return;
    w.happyDOM.setViewport({ width: surface === "wide" ? 1280 : 320, height: 844 });
    w.document.documentElement.setAttribute("data-compact-composer", "");
    if (surface === "pane") w.document.documentElement.setAttribute("data-browser-pane", "");
  } });
  const models = Array.from({ length: 8 }, (_, i) => ({ provider: "claude", modelId: `m${i}`, name: `Model ${i}`, description: "Fast and capable", reasoningEfforts: ["low", "high"] }));
  const post = (type: string, extra: Record<string, unknown> = {}) => dispatch(h.window, { type, ...extra });
  post("modelPins", { pins: [] });
  post("providerState", { providers: [{ id: "claude", connected: true }, { id: "grok", connected: true }] });
  post("session", { provider: "claude", sessionId: "s", currentModelId: "m7", models: [...models, {provider: "grok", modelId: "grok", name: "Grok"}] });
  post("initialState", { effort: "high" });
  post("modeChanged", { modeId: "agent", modes: ["agent", "plan", "yolo"] });
  const node = (selector: string) => h.doc.querySelector<HTMLElement>(selector)!;
  const tap = (selector: string) => click(h.window, node(selector));
  const open = () => { if (surface === "sheet") tap("#input"); tap("#gear-btn"); };
  const go = (page: "main" | "mode" | "more" | "effort") => pickerPage(h.window, h.doc, page);
  return { ...h, models, post, node, tap, open, go };
}

describe.each(["desk", "sheet", "pane", "wide"] as const)("picker pages on %s", surface => {
  it("before any pin shows each agent's first model, the current one and its agent's next models up to five, without descriptions; then the pinned models and the current one", () => {
    const h = setup(surface);
    h.post("initialState", { effort: "high", capabilities: { pickerCommitAcknowledgment: true } });
    h.open();
    expect(h.node("#gear-popover").dataset.page).toBe("main");
    expect(!!h.node(".model-sheet[open]")).toBe(surface === "sheet");
    expect(h.doc.querySelector("#mode-btn")).toBeNull();
    const names = () => [...h.doc.querySelectorAll(".model-picker-name")].map(n => n.textContent);
    expect(names()).toEqual(["Grok", "Model 0", "Model 1", "Model 2", "Model 7"]);
    expect(h.doc.querySelector("#gear-popover .model-picker-description")).toBeNull();
    expect(h.node('.model-picker-row[aria-checked="true"]').textContent).toContain("Model 7");
    expect(h.node('[data-picker-page="effort"] .picker-value').textContent).toBe("High");
    expect(h.node('[data-picker-page="mode"] .picker-value').textContent).toBe("Agent");
    expect(h.doc.querySelector(".model-picker-pin")).toBeNull();
    h.go("more");
    h.tap('[data-model-pin="claude:m3"]');
    expect(h.posted).toContainEqual({ type: "toggleModelPin", provider: "claude", modelId: "m3", pinned: true });
    h.go("main");
    expect(names()).toEqual(["Model 3", "Model 7"]);
    h.tap('[data-model-key="claude:m3"] button');
    h.go("effort");
    h.tap('[data-effort="low"]');
    expect(h.node('[data-effort="low"]').getAttribute("aria-checked")).toBe("true");
    h.go("main");
    expect(h.node('[data-picker-page="effort"] .picker-value').textContent).toBe("Low");
    h.go("mode");
    const change = h.posted.find(m => m.type === "setModel")!;
    expect(change).toEqual({type: "setModel", modelId: "m3", provider: "claude", effort: "low", pickerCommitId: expect.any(String)});
    expect((h.node('[data-mode="plan"]') as HTMLButtonElement).disabled).toBe(true);
    h.post("modeChanged", {modeId: "agent", modes: ["agent", "plan", "yolo"], provider: "claude", modelId: "m3", pickerCommitId: change.pickerCommitId});
    h.tap('[data-mode="plan"]');
    expect(h.posted.filter(m => m.type === "setMode")).toEqual([{type: "setMode", modeId: "plan"}]);
    h.node("#gear-popover").dispatchEvent(new h.window.KeyboardEvent("keydown", {key: "Escape", bubbles: true}) as any);
    expect(h.posted.filter(m => m.type === "setModel")).toEqual([change]);
    expect(h.doc.activeElement).toBe(h.node("#gear-btn"));
    h.window.close();
  });

  it.each(["provider", "reset"] as const)("commits %s before permitting Plan on the resulting session", changeKind => {
    const h = setup(surface);
    const provider = changeKind === "provider" ? "codex" : "grok";
    const model = { provider, modelId: "target", name: "Target", reasoningEfforts: ["low", "high"] };
    h.post("providerState", { providers: [{id: "claude", connected: true}, {id: provider, connected: true}] });
    h.post("session", { provider: changeKind === "provider" ? "claude" : provider,
      sessionId: "old", currentModelId: changeKind === "provider" ? "m7" : model.modelId, models: [...h.models, model] });
    h.post("initialState", {effort: "high", capabilities: {pickerCommitAcknowledgment: true}});
    h.post("modeChanged", {modeId: "yolo", modes: ["agent", "plan", "yolo"]});
    h.open();
    if (changeKind === "provider") h.tap('[data-model-key="codex:target"] .model-picker-row');
    else {
      h.go("effort");
      h.tap(".effort-reset");
      h.go("main");
    }
    const commits = () => h.posted.filter(m => ["setMode", "setModel", "setEffort"].includes(m.type));
    expect(commits()).toEqual([]);
    h.go("mode");
    const change = commits()[0];
    expect(change).toEqual(changeKind === "provider"
      ? {type: "setModel", modelId: "target", provider: "codex", pickerCommitId: expect.any(String)}
      : {type: "setEffort", level: "", pickerCommitId: expect.any(String)});
    const attemptPlan = () => {
      for (const row of h.doc.querySelectorAll<HTMLButtonElement>(".mode-popover-item")) {
        expect(row.disabled).toBe(true);
        click(h.window, row);
      }
      expect(commits()).toEqual([change]);
    };
    // The restart lock has not arrived yet (preference writes can await).
    attemptPlan();
    h.post("setBusy", {value: true, locked: true});
    h.post("clearMessages");
    h.post("initialized", {info: {provider}});
    h.post("modeChanged", {modeId: "yolo", modes: ["agent", "plan", "yolo"]});
    h.post("session", {provider, sessionId: "new", currentModelId: model.modelId, models: [model]});
    attemptPlan();
    h.post("setBusy", {value: false});
    // An ordinary mode or busy update does not acknowledge the whole commit.
    attemptPlan();
    h.post("modeChanged", {modeId: "yolo", modes: ["agent", "plan", "yolo"], provider, modelId: "target", pickerCommitId: change.pickerCommitId});
    expect((h.node('[data-mode="plan"]') as HTMLButtonElement).disabled).toBe(false);
    h.tap('[data-mode="plan"]');
    expect(commits()).toEqual([change, {type: "setMode", modeId: "plan"}]);
    h.post("modeChanged", {modeId: "plan", modes: ["agent", "plan", "yolo"]});
    expect(h.node('[data-mode="plan"]').getAttribute("aria-checked")).toBe("true");
    // The modal sheet needs dismissal. The anchored picker can send directly.
    if (surface === "sheet") {
      h.go("main");
      h.tap(".picker-page-back");
    }
    const input = h.node("#input") as HTMLTextAreaElement;
    input.value = "Plan the task";
    input.dispatchEvent(new h.window.Event("input", {bubbles: true}) as any);
    h.tap("#send-btn");
    expect(commits()).toEqual([change, {type: "setMode", modeId: "plan"}]);
    expect(h.posted.find(m => m.type === "send")?.text).toBe("Plan the task");
    h.window.close();
  });

  it("labels Auto accept above the composer for every agent, like Plan and Bypass permissions", () => {
    const h = setup(surface);
    const label = () => h.node(".compact-mode-warning");
    h.post("modeChanged", { modeId: "yolo", modes: ["agent", "plan", "yolo"] });
    expect(label().hidden).toBe(false);
    expect(label().textContent).toBe("Bypass permissions");
    h.post("session", { provider: "grok", sessionId: "g", currentModelId: "grok", models: [{ provider: "grok", modelId: "grok", name: "Grok" }] });
    h.post("modeChanged", { modeId: "yolo", modes: ["agent", "plan", "yolo"] });
    expect(label().hidden).toBe(false);
    expect(label().textContent).toBe("Auto accept");
    h.post("modeChanged", { modeId: "agent", modes: ["agent", "plan", "yolo"] });
    expect(label().hidden).toBe(true);
    h.window.close();
  });

  it("retains focused model, effort and pin controls through catalog and model frames", () => {
    const h = setup(surface);
    h.open();
    const model = '[data-model-key="claude:m7"] .model-picker-row';
    h.node(model).focus();
    h.post("modelChanged", {modelId: "m7", effort: "high"});
    expect(h.node("#gear-popover").dataset.page).toBe("main");
    expect(h.doc.activeElement).toBe(h.node(model));
    h.go("effort");
    h.node('[data-effort="low"]').focus();
    h.post("modelChanged", {modelId: "m7", effort: "high"});
    expect(h.node("#gear-popover").dataset.page).toBe("effort");
    expect(h.doc.activeElement).toBe(h.node('[data-effort="low"]'));
    h.go("more");
    const pin = '[data-model-pin="claude:m3"]';
    h.node(pin).focus();
    h.post("session", {provider: "claude", sessionId: "s", currentModelId: "m7", models: h.models});
    expect(h.node("#gear-popover").dataset.page).toBe("more");
    expect(h.doc.activeElement).toBe(h.node(pin));
    h.window.close();
  });

  it("opens from the Plan label and command, preserves the page and focus through host frames, and retains locks", () => {
    const h = setup(surface);
    h.post("modeChanged", {modeId: "plan", modes: ["agent", "plan", "yolo"]});
    expect(h.node(".compact-mode-warning").hidden).toBe(false);
    h.tap(".compact-mode-warning");
    expect(h.node("#gear-popover").dataset.page).toBe("mode");
    h.node('[data-mode="agent"]').focus();
    h.post("modeChanged", {modeId: "yolo", modes: ["agent", "plan", "yolo"]});
    expect(h.doc.activeElement).toBe(h.node('[data-mode="agent"]'));
    h.post("session", {provider: "claude", sessionId: "s", currentModelId: "m7", models: h.models});
    expect(h.node("#gear-popover").dataset.page).toBe("mode");
    expect(h.doc.activeElement).toBe(h.node('[data-mode="agent"]'));
    h.post("setBusy", {value: true});
    expect((h.node('[data-mode="agent"]') as HTMLButtonElement).disabled).toBe(false);
    expect(h.doc.activeElement).toBe(h.node('[data-mode="agent"]'));
    h.go("main");
    expect([...h.doc.querySelectorAll<HTMLButtonElement>(".model-picker-row")].every(r => r.disabled)).toBe(true);
    h.go("mode");
    h.post("setBusy", {value: true, locked: true});
    expect([...h.doc.querySelectorAll<HTMLButtonElement>(".mode-popover-item")].every(r => r.disabled)).toBe(true);
    h.go("effort");
    expect([...h.doc.querySelectorAll<HTMLButtonElement>(".effort-picker-row")].every(r => r.disabled)).toBe(true);
    h.node("#gear-popover").dispatchEvent(new h.window.KeyboardEvent("keydown", {key: "Escape", bubbles: true}) as any);
    h.post("setBusy", {value: false});
    h.post("openModePopover");
    expect(h.node("#gear-popover").dataset.page).toBe("mode");
    h.go("main");
    expect(h.node('[data-picker-page="mode"] .picker-value').textContent).toBe("Bypass permissions");
    h.window.close();
  });
});

it.each(["close", "backdrop", "history", "breakpoint"])("commits the phone sheet on %s and restores the trigger", close => {
  const h = setup("sheet");
  h.open();
  h.go("effort");
  h.tap('[data-effort="low"]');
  h.go("main");
  const sheet = h.node(".model-sheet");
  expect(sheet.getAttribute("aria-modal")).toBe("true");
  const layers = (h.window as any).afkpilotLayers;
  expect(layers.depth).toBe(1);
  if (close === "close") h.tap(".picker-page-back");
  if (close === "backdrop") click(h.window, sheet);
  if (close === "history") expect(layers.dismissTop()).toBe(true);
  if (close === "breakpoint") {
    // happy-dom registers media-query change listeners with a false initial match.
    h.window.dispatchEvent(new h.window.Event("resize"));
    h.window.happyDOM.setViewport({ width: 900, height: 844 });
    h.window.dispatchEvent(new h.window.Event("resize"));
  }
  expect(h.posted.filter(m => m.type === "setEffort")).toEqual([{type: "setEffort", level: "low"}]);
  expect(h.node("#gear-popover").hidden).toBe(true);
  expect(layers.depth).toBe(0);
  expect(h.doc.activeElement).toBe(h.node("#gear-btn"));
  h.window.close();
});

it("cycles Tab within the sheet and restores the pill on close", () => {
  const h = setup("sheet");
  h.open();
  const first = h.node(".picker-page-back");
  const last = h.node('[data-picker-page="more"]');
  expect(h.doc.activeElement).toBe(first);
  first.dispatchEvent(new h.window.KeyboardEvent("keydown", {key: "Tab", shiftKey: true, bubbles: true}) as any);
  expect(h.doc.activeElement).toBe(last);
  last.dispatchEvent(new h.window.KeyboardEvent("keydown", {key: "Tab", bubbles: true}) as any);
  expect(h.doc.activeElement).toBe(first);
  click(h.window, first);
  expect(h.doc.activeElement).toBe(h.node("#gear-btn"));
  h.window.close();
});

it("closes on a pending commit when the host does not advertise an acknowledgment", () => {
  const h = setup("sheet");
  h.open();
  h.go("effort");
  h.tap(".effort-reset");
  h.go("mode");
  expect(h.posted.filter(m => m.type === "setEffort" || m.type === "setMode")).toEqual([{type: "setEffort", level: ""}]);
  expect(h.node("#gear-popover").hidden).toBe(true);
  h.post("setBusy", {value: true, locked: true});
  h.post("setBusy", {value: false});
  h.open();
  h.go("mode");
  h.tap('[data-mode="plan"]');
  expect(h.posted.filter(m => m.type === "setEffort" || m.type === "setMode")).toEqual([
    {type: "setEffort", level: ""}, {type: "setMode", modeId: "plan"},
  ]);
  h.window.close();
});

it("uses the confirmed provider's modes if the pending provider switch is refused", () => {
  const h = setup("desk");
  h.post("initialState", { effort: "high", capabilities: { pickerCommitAcknowledgment: true } });
  h.open();
  h.tap('[data-model-key="grok:grok"] .model-picker-row');
  h.go("mode");
  const change = h.posted.find(m => m.type === "setModel")!;
  h.post("modeChanged", {pickerCommitId: "unrelated", provider: "grok", modelId: "grok", modeId: "yolo", modes: ["agent", "yolo"]});
  expect([...h.doc.querySelectorAll<HTMLButtonElement>(".mode-popover-item")].every(row => row.disabled)).toBe(true);
  h.post("modeChanged", {pickerCommitId: change.pickerCommitId, provider: "claude", modelId: "m7", modeId: "auto", modes: ["agent", "auto", "acceptEdits", "plan", "yolo"]});
  expect(h.node("#gear-btn").textContent).toContain("Model 7");
  expect(h.node('[data-mode="auto"]').getAttribute("aria-checked")).toBe("true");
  expect((h.node('[data-mode="plan"]') as HTMLButtonElement).disabled).toBe(false);
  h.window.close();
});
