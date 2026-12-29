import { describe, expect, it } from "vitest";
import { bootWebview, click, dispatch, pickerPage } from "./webview-harness";

function setup(surface: "desk" | "sheet" | "pane" | "wide") {
  const h = bootWebview({ remote: surface !== "desk", vscode: surface === "desk", beforeScripts(w) {
    if (surface === "desk") return;
    w.happyDOM.settings.navigator.maxTouchPoints = surface === "wide" ? 0 : 1;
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

it("commits the chosen model and explicitly selected baseline effort before an outside navigation click", () => {
  const h = setup("wide");
  h.post("sessionName", { sessionId: "s", cwd: "/repo", name: "A", hasHistory: true });
  h.open();
  h.tap('[data-model-key="claude:m0"] .model-picker-row');
  h.go("effort");
  h.tap('[data-effort="high"]');
  const outside = h.doc.createElement("button");
  outside.onclick = () => h.posted.push({ type: "resumeSession", id: "other" });
  h.doc.body.appendChild(outside);
  click(h.window, outside);
  expect(h.posted.filter(m => ["setModel", "resumeSession"].includes(m.type))).toEqual([
    { type: "setModel", modelId: "m0", provider: "claude", effort: "high", sessionId: "s" },
    { type: "resumeSession", id: "other" },
  ]);
  h.window.close();
});

it.each([true, false])("a separate Projects webview cannot commit the old pick in its new chat (blur first: %s)", blurFirst => {
  const h = setup("desk");
  h.post("sessionName", { sessionId: "s", cwd: "/repo", name: "A", hasHistory: true });
  h.open();
  h.tap('[data-model-key="claude:m0"] .model-picker-row');
  if (blurFirst) h.window.dispatchEvent(new h.window.Event("blur"));
  h.post("sessionName", { sessionId: "next", cwd: "/repo", name: "B", hasHistory: true });
  h.tap("#gear-btn");
  expect(h.posted.filter(m => m.type === "setModel")).toEqual(blurFirst
    ? [{ type: "setModel", modelId: "m0", provider: "claude", sessionId: "s" }]
    : []);
  h.window.close();
});

it.each(["effort reset", "agent default"])("keeps a first prompt through the empty session replacement caused by %s", choice => {
  const h = setup("desk");
  h.post("sessionName", { sessionId: "s", cwd: "/repo", name: "New session", newChat: true });
  (h.node("#input") as HTMLTextAreaElement).value = "Still writing";
  if (choice === "agent default") {
    h.post("session", { sessionId: "s", provider: "claude", currentModelId: "m7",
      models: [{ provider: "claude", modelId: "", name: "Agent default" }, ...h.models] });
  } else {
    h.post("session", { sessionId: "s", provider: "grok", currentModelId: "grok",
      models: [{ provider: "grok", modelId: "grok", name: "Grok", reasoningEfforts: ["low", "high"] }] });
    h.post("initialState", { effort: "high" });
  }
  h.open();
  if (choice === "effort reset") {
    h.go("effort");
    h.tap(".effort-reset");
  } else h.tap('[data-model-key="claude:"] .model-picker-row');
  h.tap("#gear-btn");
  expect(h.posted.filter(m => m.type === "setEffort" || m.type === "setModel")).toEqual(choice === "effort reset"
    ? [{ type: "setEffort", level: "", sessionId: "s" }]
    : [{ type: "setModel", modelId: "", provider: "claude", sessionId: "s" }]);
  h.post("clearMessages");
  h.post("session", { sessionId: "replacement", provider: choice === "effort reset" ? "grok" : "claude", models: [] });
  h.post("sessionName", { sessionId: "replacement", cwd: "/repo", name: "New session", newChat: true });
  expect((h.node("#input") as HTMLTextAreaElement).value).toBe("Still writing");
  h.window.close();
});

it.each([
  [false, "accepted"], [true, "accepted"], [false, "refused"], [true, "refused"],
  [false, "other chat"], [true, "other chat"],
] as const)("settles a first Send made while the agent picker is open (catalog first: %s, outcome: %s)", (catalogFirst, outcome) => {
  const h = setup("wide");
  h.post("sessionName", { sessionId: "s", cwd: "/repo", name: "New session", newChat: true });
  const input = h.node("#input") as HTMLTextAreaElement;
  input.value = "Send once";
  input.dispatchEvent(new h.window.Event("input", { bubbles: true }));
  h.open();
  h.tap('[data-model-key="grok:grok"] .model-picker-row');
  h.tap("#send-btn");
  const sent = h.posted.filter(m => ["setModel", "send"].includes(m.type));
  expect(sent.map(m => m.type)).toEqual(["setModel", "send"]);
  expect(sent[1]).toMatchObject({ firstPrompt: true, text: "Send once" });
  h.post("clearMessages");
  h.post("session", { sessionId: "replacement", provider: "grok", models: [] });
  if (catalogFirst) h.post("sessions", { entries: [], activeId: "replacement" });
  h.post("sessionName", { sessionId: "replacement", cwd: "/repo", name: outcome === "other chat" ? "History" : "New session",
    newChat: outcome !== "other chat", hasHistory: outcome === "other chat" });
  expect(input.value).toBe("");
  if (outcome === "other chat") {
    h.post("sessionName", { sessionId: "next-new", cwd: "/repo", name: "New session", newChat: true });
    expect(input.value).toBe("Send once");
  } else if (outcome === "refused") {
    h.post("restoreComposer", { text: "Send once", sessionId: "replacement" });
    expect(input.value).toBe("Send once");
  } else {
    h.post("userMessage", { text: "Send once", submissionId: sent[1].submissionId });
    h.post("agentEnd");
    expect(input.value).toBe("");
  }
  h.window.close();
});

describe.each(["desk", "sheet", "pane", "wide"] as const)("picker pages on %s", surface => {
  it("before any pin shows each agent's first model, the current one and its agent's next models up to five, without descriptions; then the pinned models and the current one", () => {
    const h = setup(surface);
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
    expect(h.posted.filter(m => ["setMode", "setModel", "setEffort"].includes(m.type))).toEqual([
      {type: "setModel", modelId: "m3", provider: "claude", effort: "low"},
    ]);
    expect(h.node("#gear-popover").hidden).toBe(true);
    if (surface === "sheet") expect(h.doc.activeElement).toBe(h.node("#gear-btn"));
    h.window.close();
  });

  it.each(["provider", "reset"] as const)("commits %s before permitting Plan on the resulting session", changeKind => {
    const h = setup(surface);
    const provider = changeKind === "provider" ? "codex" : "grok";
    const model = { provider, modelId: "target", name: "Target", reasoningEfforts: ["low", "high"] };
    h.post("providerState", { providers: [{id: "claude", connected: true}, {id: provider, connected: true}] });
    h.post("session", { provider: changeKind === "provider" ? "claude" : provider,
      sessionId: "old", currentModelId: changeKind === "provider" ? "m7" : model.modelId, models: [...h.models, model] });
    h.post("initialState", {effort: "high"});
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
    const change = changeKind === "provider"
      ? {type: "setModel", modelId: "target", provider: "codex"}
      : {type: "setEffort", level: ""};
    expect(commits()).toEqual([change]);
    expect(h.node("#gear-popover").hidden).toBe(true);
    expect(h.doc.querySelector(".model-sheet[open]")).toBeNull();
    const attemptPlan = () => {
      const rows = [...h.doc.querySelectorAll<HTMLButtonElement>(".mode-popover-item")];
      expect(rows).toHaveLength(3);
      for (const row of rows) {
        expect(row.disabled).toBe(true);
        click(h.window, row);
      }
      expect(commits()).toEqual([change]);
    };
    h.post("clearMessages");
    h.post("initialized", {info: {provider}});
    h.post("modeChanged", {modeId: "yolo", modes: ["agent", "plan", "yolo"]});
    h.post("session", {provider, sessionId: "new", currentModelId: model.modelId, models: [model]});
    h.open();
    h.go("mode");
    // Startup alone does not lock the rows (the host ignores a mode while a
    // session primes); the host's busy lock does.
    expect((h.node('[data-mode="plan"]') as HTMLButtonElement).disabled).toBe(false);
    h.post("setBusy", {value: true, locked: true});
    attemptPlan();
    h.post("setBusy", {value: false});
    expect((h.node(".compact-mode-warning") as HTMLButtonElement).disabled).toBe(false);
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

  it("opens Mode without committing when the choices have not changed", () => {
    const h = setup(surface);
    h.open();
    h.go("mode");
    expect(h.node("#gear-popover").hidden).toBe(false);
    expect(h.node("#gear-popover").dataset.page).toBe("mode");
    expect(h.posted.filter(m => ["setMode", "setModel", "setEffort"].includes(m.type))).toEqual([]);
    h.go("effort");
    h.tap('[data-effort="low"]');
    h.tap('[data-effort="high"]');
    h.go("mode");
    expect(h.node("#gear-popover").hidden).toBe(false);
    expect(h.node("#gear-popover").dataset.page).toBe("mode");
    expect(h.posted.filter(m => ["setMode", "setModel", "setEffort"].includes(m.type))).toEqual([]);
    h.tap('[data-mode="plan"]');
    expect(h.posted.filter(m => ["setMode", "setModel", "setEffort"].includes(m.type))).toEqual([
      {type: "setMode", modeId: "plan"},
    ]);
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

it.each(["desk", "sheet"] as const)("filters models and agents, with keyboard navigation on %s", surface => {
  const h = setup(surface);
  h.open();
  h.go("more");
  const field = h.node(".model-filter input") as HTMLInputElement;
  expect(field.placeholder).toBe("Find a model");
  expect(h.doc.activeElement === field).toBe(surface === "desk");
  const type = (text: string) => {
    field.focus();
    field.value = text;
    field.dispatchEvent(new h.window.Event("input", { bubbles: true }));
  };
  const key = (key: string) => h.doc.activeElement!.dispatchEvent(new h.window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  type(" ClAuDe ");
  expect(h.doc.querySelectorAll(".model-picker-row")).toHaveLength(8);
  expect(h.doc.querySelectorAll(".model-provider-heading")).toHaveLength(1);
  key("ArrowDown");
  expect(h.doc.activeElement).toBe(h.node(".model-picker-row"));
  key("ArrowUp");
  expect(h.doc.activeElement).toBe(field);
  type("nothing here");
  expect(h.node(".model-picker-list").textContent).toBe("No matching models");
  key("Enter");
  expect(h.node("#gear-popover").hidden).toBe(false);
  key("Escape");
  expect(field.value).toBe("");
  expect(h.doc.querySelectorAll(".model-picker-row")).toHaveLength(9);
  key("Escape");
  expect(h.node("#gear-popover").hidden).toBe(true);
});

it.each(["", "   "])("ignores Enter in a blank filter (%j) until a row has focus", value => {
  const h = setup("desk");
  h.go("more");
  const field = h.node(".model-filter input") as HTMLInputElement;
  field.value = value;
  field.dispatchEvent(new h.window.Event("input", { bubbles: true }));
  const key = (key: string) => h.doc.activeElement!.dispatchEvent(new h.window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  expect(h.doc.activeElement).toBe(field);
  key("Enter");
  expect(h.posted.filter(m => m.type === "setModel")).toEqual([]);
  expect(h.node("#gear-popover").hidden).toBe(false);
  key("ArrowDown");
  expect(h.doc.activeElement).toBe(h.node(".model-picker-row"));
  key("Enter");
  expect(h.posted.filter(m => m.type === "setModel")).toHaveLength(1);
  h.window.close();
});

it("types from a focused row, retains the query through pinning and commits the first match on Enter", () => {
  const h = setup("desk");
  h.go("more");
  h.node(".model-picker-row").focus();
  const key = (key: string) => h.doc.activeElement!.dispatchEvent(new h.window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  key("3");
  const field = h.node(".model-filter input") as HTMLInputElement;
  expect(h.doc.activeElement).toBe(field);
  expect(field.value).toBe("3");
  h.tap(".model-picker-pin");
  expect(h.doc.querySelectorAll(".model-picker-option")).toHaveLength(1);
  expect(h.node(".model-pinned-heading").textContent).toBe("Pinned");
  field.focus();
  key("Enter");
  expect(h.posted).toContainEqual({ type: "setModel", provider: "claude", modelId: "m3" });
  expect(h.node("#gear-popover").hidden).toBe(true);
});
