import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bootWebview, click, dispatch, pickerPage } from "./webview-harness";

const models = [
  { provider: "grok", modelId: "grok-build", name: "Grok Build", reasoningEffort: "high", reasoningEfforts: ["low", "medium", "high", "xhigh"] },
  { provider: "grok", modelId: "grok-fast", name: "Grok Fast", reasoningEffort: "low", reasoningEfforts: ["low", "medium"] },
];
function boot(surface = "vscode", connected = true) {
  const h = bootWebview({ remote: surface === "remote" || surface === "phone" || surface === "compact", vscode: surface === "vscode",
    beforeScripts: (w) => {
      if (surface === "compact") {
        w.happyDOM.settings.navigator.maxTouchPoints = 1;
        w.happyDOM.setViewport({ width: 320, height: 844 });
        w.document.documentElement.setAttribute("data-compact-composer", "");
      }
      if (surface === "vscode") return;
      const rail = w.document.createElement("aside"); rail.id = "projects-rail";
      rail.innerHTML = '<div id="rail-scroll"></div><div class="rail-foot"></div>';
      w.document.body.appendChild(rail);
    },
  });
  dispatch(h.window, { type: "initialState", appPurpose: "coding", capabilities: { settingsEditor: surface === "vscode" }, effort: "high" });
  dispatch(h.window, { type: "providerState", providers: [{ id: "grok", connected }] });
  dispatch(h.window, { type: "session", provider: "grok", currentModelId: "grok-build", models: structuredClone(models) });
  if (surface !== "vscode") dispatch(h.window, { type: "repos", entries: [], selectedCwd: "/repo", activeCwd: "/repo" });
  return h;
}
type H = ReturnType<typeof boot>;
const open = (h: H, id = "gear-btn") => click(h.window, h.doc.getElementById(id)!);
const effortGroup = (h: H) => { pickerPage(h.window, h.doc, "effort"); return h.doc.querySelector('#gear-popover [role="radiogroup"][aria-label="Reasoning effort"]')!; };
const effortButton = (h: H, level: string) => effortGroup(h).querySelector<HTMLButtonElement>(`[data-effort="${level}"]`)!;
const sequence = (h: H) => [...h.doc.querySelector("#add-popover")!.children].map((el) =>
  (el.classList.contains("popover-section") ? "heading: " : "row: ") + el.textContent?.trim());

describe("composer chip", () => {
  it("gives the model the narrow pill's full width before yielding the name and restores the effort when it fits", () => {
    const h = boot("compact");
    const slot = h.doc.querySelector<HTMLElement>(".compact-model-slot")!;
    const chip = h.doc.querySelector<HTMLElement>("#gear-btn")!;
    const name = chip.querySelector<HTMLElement>(".model-chip-name")!;
    const word = chip.querySelector<HTMLElement>(".model-chip-effort")!;
    expect(slot.contains(chip)).toBe(true);
    // Supply layout widths to the disclosure path. The browser screens gate
    // measures the actual pill, text, clipping and resizing in Chromium.
    let nameRoom = 45;
    Object.defineProperty(slot, "clientWidth", { get: () => 144 });
    Object.defineProperty(chip, "clientWidth", { get: () => 144 });
    Object.defineProperty(chip, "scrollWidth", { get: () => 144 });
    Object.defineProperty(name, "clientWidth", { get: () => nameRoom });
    Object.defineProperty(name, "scrollWidth", { get: () => 63 });
    open(h, "input");
    expect(word.hidden).toBe(true);
    expect(chip.getAttribute("aria-label")).toContain("High");
    click(h.window, h.doc.getElementById("messages")!);
    nameRoom = 63;
    open(h, "input");
    expect(word.hidden).toBe(false);
    h.window.close();
  });

  it("commits effort and model before applying mode on a narrow opted-in surface", () => {
    const h = boot("compact");
    dispatch(h.window, { type: "initialState", effort: "high" });
    dispatch(h.window, { type: "modeChanged", modeId: "agent", modes: ["agent", "plan", "yolo"] });
    open(h, "input");
    open(h);
    const mode = (id: string) => h.doc.querySelector<HTMLButtonElement>(`[data-mode="${id}"]`)!;
    pickerPage(h.window, h.doc, "mode");
    expect(mode("agent").getAttribute("aria-checked")).toBe("true");
    expect(h.doc.querySelector("#gear-btn .effort-bars")).toBeNull();
    click(h.window, effortButton(h, "medium"));
    pickerPage(h.window, h.doc, "main");
    click(h.window, h.doc.querySelector('.model-picker-row[aria-checked="false"]')!);
    pickerPage(h.window, h.doc, "mode");
    const change = h.posted.find(m => m.type === "setModel")!;
    expect(change).toEqual({ type: "setModel", modelId: "grok-fast", provider: "grok", effort: "medium" });
    expect(h.posted.filter(m => ["setMode", "setModel", "setEffort"].includes(m.type))).toEqual([change]);
    expect(h.doc.getElementById("gear-popover")!.hidden).toBe(true);
    dispatch(h.window, { type: "modelChanged", modelId: "grok-fast", effort: "medium" });
    pickerPage(h.window, h.doc, "mode");
    click(h.window, mode("yolo"));
    expect(h.posted.filter(m => ["setMode", "setModel", "setEffort"].includes(m.type))).toEqual([change, { type: "setMode", modeId: "yolo" }]);
    dispatch(h.window, { type: "modeChanged", modeId: "yolo", modes: ["agent", "plan", "yolo"] });
    expect(mode("yolo").getAttribute("aria-checked")).toBe("true");
    click(h.window, mode("yolo"));
    open(h);
    expect(h.posted.filter(m => ["setMode", "setModel", "setEffort"].includes(m.type))).toEqual([
      change,
      { type: "setMode", modeId: "yolo" },
    ]);
    h.window.close();
  });

  it("locks model selection during a turn, and modes only during startup or an advertised restriction", () => {
    const h = boot("compact");
    dispatch(h.window, { type: "modeChanged", modeId: "agent", modes: ["agent", "plan", "yolo"], disabledModes: { plan: "Unavailable" } });
    dispatch(h.window, { type: "setBusy", value: true });
    open(h, "input");
    open(h);
    const mode = (id: string) => h.doc.querySelector<HTMLButtonElement>(`[data-mode="${id}"]`)!;
    expect([...h.doc.querySelectorAll<HTMLButtonElement>(".model-picker-row")].every(row => row.disabled)).toBe(true);
    pickerPage(h.window, h.doc, "mode");
    expect(mode("yolo").disabled).toBe(false);
    expect(mode("plan").disabled).toBe(true);
    dispatch(h.window, { type: "setBusy", value: true, locked: true });
    expect(mode("yolo").disabled).toBe(true);
    dispatch(h.window, { type: "setBusy", value: true, locked: false });
    pickerPage(h.window, h.doc, "mode");
    expect(mode("yolo").disabled).toBe(false);
    open(h);
    expect(h.posted.some(m => m.type === "setMode")).toBe(false);
    h.window.close();
  });

  it("keeps a confirmed mode reply with its provider during a different provider preview", () => {
    const h = boot("compact");
    dispatch(h.window, { type: "providerState", providers: [{ id: "grok", connected: true }, { id: "codex", connected: true }] });
    dispatch(h.window, { type: "session", provider: "grok", currentModelId: "grok-build",
      models: [...models, { provider: "codex", modelId: "codex-one", name: "Codex one" }] });
    dispatch(h.window, { type: "modeChanged", modeId: "agent", modes: ["agent", "plan", "yolo"] });
    open(h, "input");
    open(h);
    pickerPage(h.window, h.doc, "mode");
    click(h.window, h.doc.querySelector('[data-mode="yolo"]')!);
    pickerPage(h.window, h.doc, "more");
    click(h.window, h.doc.querySelector('[data-model-key="codex:codex-one"] .model-picker-row')!);
    dispatch(h.window, { type: "modeChanged", modeId: "yolo", modes: ["agent", "plan", "yolo"] });
    pickerPage(h.window, h.doc, "main");
    expect(h.doc.querySelector('[data-picker-page="mode"] .picker-value')?.textContent).toBe("");
    pickerPage(h.window, h.doc, "more");
    click(h.window, h.doc.querySelector('[data-model-key="grok:grok-build"] .model-picker-row')!);
    pickerPage(h.window, h.doc, "mode");
    expect(h.doc.querySelector('.mode-popover-item[aria-checked="true"]')?.getAttribute("data-mode")).toBe("yolo");
    open(h);
    expect(h.posted.filter(m => ["setMode", "setModel"].includes(m.type))).toEqual([{ type: "setMode", modeId: "yolo" }]);
    h.window.close();
  });

  it("outlines both picker selections in forced colours", () => {
    const css = readFileSync(new URL("../media/chat.css", import.meta.url), "utf8");
    const blocks = [...css.matchAll(/@media \(forced-colors: active\)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)];
    const picker = blocks.find(([, rules]) => rules.includes(".effort-picker-row"))?.[1];
    expect(picker).toMatch(/\.effort-picker-row\[aria-checked="true"\]\s*\{[^}]*outline:\s*2px solid Highlight/);
    expect(picker).toMatch(/\.model-picker-option\.active\s*\{[^}]*outline:\s*1px solid CanvasText/);
  });

  it.each(["vscode", "desktop", "remote", "phone"])("opens directly with pinned effort/models/recovery on %s", (surface) => {
    const h = boot(surface);
    const chip = h.doc.getElementById("gear-btn")!;
    expect([...chip.children].map((el) => el.classList[0])).toEqual([
      "model-chip-name", "model-chip-effort",
    ]);
    expect(chip.textContent).toBe("Grok BuildHigh");
    expect(chip.querySelector(".effort-bars")).toBeNull();
    open(h);
    const pop = h.doc.getElementById("gear-popover")!;
    expect(pop.hidden).toBe(false);
    expect([...pop.children].map((el) => el.className)).toEqual([
      "picker-page-header picker-heading-only", "model-picker-list",
    ]);
    expect(pop.querySelector(".popover-back")).toBeNull();
    expect(pop.querySelector(".model-picker-modes")).toBeNull();
    expect(chip.getAttribute("aria-expanded")).toBe("true");
    open(h); expect(pop.hidden).toBe(true);
    expect(chip.getAttribute("aria-expanded")).toBe("false");
  });

  it.each([
    { levels: ["low", "medium", "high", "xhigh"], words: ["Low", "Medium", "High", "Extra high"] },
    { levels: ["minimal", "low", "medium", "high", "xhigh"], words: ["Minimal", "Low", "Medium", "High", "X-high"] },
    { levels: ["none", "minimal", "low", "medium", "high", "xhigh"], words: ["None", "Minimal", "Low", "Medium", "High", "X-high"] },
  ])("labels every segment when the model offers $levels.length levels", ({ levels, words }) => {
    const h = boot();
    dispatch(h.window, { type: "session", provider: "grok", currentModelId: "grok-build",
      models: [{ ...models[0], reasoningEfforts: levels }] });
    open(h);
    const segments = [...effortGroup(h).querySelectorAll('[role="radio"]')];
    expect(segments.map((el) => el.querySelector("span:not(.effort-bars):not(.popover-check)")?.textContent)).toEqual(words);
    expect(segments.map((el) => el.getAttribute("data-effort"))).toEqual(levels);
    const extraHigh = effortButton(h, "xhigh");
    click(h.window, extraHigh);
    expect(extraHigh.getAttribute("aria-label")).toBe("Extra high");
    expect(extraHigh.title).toBe("Extra high — deepest reasoning, slowest");
    expect(h.doc.querySelector(".effort-picker-tip")?.textContent).toBe(extraHigh.title);
    expect(h.doc.querySelector(".model-chip-effort")?.textContent).toBe(words.at(-1));
    expect(h.doc.getElementById("gear-btn")?.getAttribute("aria-label")).toContain("Extra high");
    expect(extraHigh.querySelectorAll(".effort-bars .filled")).toHaveLength(levels.length);
  });

  it("leaves the name out of the tooltip for a provider's unnamed default model", () => {
    const h = boot();
    const title = (reasoningEfforts: string[]) => {
      dispatch(h.window, { type: "session", provider: "grok", currentModelId: "",
        models: [{ provider: "grok", modelId: "", name: "Grok default", supportsReasoningEffort: reasoningEfforts.length > 0,
          reasoningEffort: reasoningEfforts[0], reasoningEfforts }] });
      return h.doc.getElementById("gear-btn")!.title;
    };
    expect(title([])).toBe("Model and effort \u00b7 Agent mode");
    expect(title(["low"])).toBe("Low \u00b7 Model and effort \u00b7 Agent mode");
    dispatch(h.window, { type: "setBusy", value: true, locked: true });
    expect(title([])).toContain("selection available once the session is ready");
  });

  it("moves the active model row and its check on preview", () => {
    const h = boot();
    open(h);
    const active = () => h.doc.querySelector('.model-picker-list .model-picker-row.active[aria-checked="true"]');
    expect(active()?.textContent).toBe("Grok Build✓");
    click(h.window, h.doc.querySelector('.model-picker-list .model-picker-row[aria-checked="false"]')!);
    expect(active()?.textContent).toBe("Grok Fast✓");
    expect(h.doc.querySelectorAll(".model-picker-list .popover-check")).toHaveLength(1);
    expect(h.posted.filter((m) => m.type === "setModel")).toEqual([]);
  });

  it.each(["grok", "codex", "claude"])("keeps recovery actionable when %s is signed out", (provider) => {
    const h = boot();
    dispatch(h.window, { type: "providerState", providers: [{ id: provider, connected: true, needsLogin: true }] });
    dispatch(h.window, { type: "setBusy", value: true, locked: true });
    open(h);
    expect((h.doc.getElementById("gear-btn") as HTMLButtonElement).disabled).toBe(false);
    expect(h.doc.getElementById("gear-popover")!.hidden).toBe(false);
    expect([...h.doc.querySelectorAll<HTMLButtonElement>(".model-picker-row, .effort-picker-row, .effort-reset")].every((el) => el.disabled)).toBe(true);
    pickerPage(h.window, h.doc, "more");
    click(h.window, h.doc.querySelector(".model-manage-providers")!);
    expect(h.posted).toContainEqual({ type: "openSettingsSurface", category: "providers" });
    expect(h.posted.some((m) => ["setEffort", "setModel"].includes(m.type))).toBe(false);
  });

  const efforts = (h: H) => h.posted.filter((m) => m.type === "setEffort");

  it("previews each click and commits only the last choice on close", () => {
    const h = boot();
    open(h);
    const group = effortGroup(h);
    for (const [level, label] of [["low", "Low"], ["medium", "Medium"], ["xhigh", "Extra high"]]) {
      const button = effortButton(h, level);
      click(h.window, button);
      expect(h.doc.querySelector(".model-chip-effort")?.textContent).toBe(label);
      expect(group.querySelector('[aria-checked="true"][tabindex="0"]')).toBe(button);
      expect(effortGroup(h)).toBe(group);
      expect(efforts(h)).toEqual([]);
    }
    open(h);
    expect(efforts(h)).toEqual([{ type: "setEffort", level: "xhigh" }]);
  });

  it("commits nothing when the selection ends where it started", () => {
    const h = boot(); // boots at high
    open(h);
    pickerPage(h.window, h.doc, "effort");
    click(h.window, h.doc.querySelector('[data-effort="low"]')!);
    click(h.window, h.doc.querySelector('[data-effort="high"]')!);
    open(h);
    expect(efforts(h)).toEqual([]);
  });

  it("roves focus and previews with arrows, Home and End until Escape commits", () => {
    const h = boot();
    const chip = h.doc.getElementById("gear-btn")!;
    const press = (el: Element, key: string) => el.dispatchEvent(new h.window.KeyboardEvent("keydown", { key, bubbles: true }));
    press(chip, "ArrowDown");
    pickerPage(h.window, h.doc, "effort");
    effortButton(h, "high").focus();
    expect(h.doc.activeElement).toBe(effortButton(h, "high"));
    for (const [key, level, label] of [
      ["ArrowLeft", "medium", "Medium"], ["ArrowUp", "low", "Low"], ["ArrowLeft", "xhigh", "Extra high"],
      ["ArrowRight", "low", "Low"], ["ArrowDown", "medium", "Medium"], ["Home", "low", "Low"], ["End", "xhigh", "Extra high"],
    ]) {
      press(h.doc.activeElement!, key);
      const button = effortButton(h, level);
      expect(h.doc.activeElement).toBe(button);
      expect([...effortGroup(h).querySelectorAll('[tabindex="0"]')]).toEqual([button]);
      expect([...effortGroup(h).querySelectorAll('[aria-checked="true"]')]).toEqual([button]);
      expect(h.doc.querySelector(".model-chip-effort")?.textContent).toBe(label);
      expect(efforts(h)).toEqual([]);
    }
    press(h.doc.activeElement!, "Escape");
    expect(h.doc.activeElement).toBe(chip);
    expect(efforts(h)).toEqual([{ type: "setEffort", level: "xhigh" }]);
  });

  it.each(["priming", "login", "unbound", "older host"])("locks supported levels and Reset during %s", reason => {
    const h = boot();
    dispatch(h.window, { type: "initialState", capabilities: reason === "older host" ? {} : { nextTurnEffort: true } });
    dispatch(h.window, { type: "session", provider: "grok", sessionId: reason === "unbound" ? undefined : "bound",
      currentModelId: "grok-build", models: models.map(m => ({ ...m, supportsReasoningEffort: true })) });
    if (reason === "login") dispatch(h.window, { type: "providerState", providers: [
      { id: "grok", connected: true, needsLogin: true }, { id: "codex", connected: true },
    ] });
    dispatch(h.window, { type: "setBusy", value: true, locked: reason === "priming" });
    open(h);
    const segments = [...effortGroup(h).querySelectorAll<HTMLButtonElement>("button")];
    expect(segments).toHaveLength(4);
    expect(segments.every((el) => el.disabled)).toBe(true);
    const reset = h.doc.querySelector<HTMLButtonElement>(".effort-reset")!;
    expect(reset.disabled).toBe(true);
    click(h.window, segments[0]);
    click(h.window, reset);
    expect(h.doc.querySelector(".model-chip-effort")?.textContent).toBe("High");
    open(h);
    expect(efforts(h)).toEqual([]);
  });

  it("reconciles a refusal without clearing context, and Reset commits the default", () => {
    const h = boot();
    dispatch(h.window, { type: "contextUsage", used: 71000, window: 100000, systemPromptTokens: 1234, messageTokens: 69000 });
    open(h);
    dispatch(h.window, { type: "initialState", effort: "high", appPurpose: "coding" });
    expect(h.doc.querySelector(".model-chip-effort")?.textContent).toBe("High");
    expect(h.doc.getElementById("donut-label")?.textContent).toBe("71K/100K");
    expect(h.doc.getElementById("gear-popover")!.hidden).toBe(false);
    pickerPage(h.window, h.doc, "effort");
    click(h.window, h.doc.querySelector(".effort-reset")!);
    expect(h.doc.querySelectorAll('.effort-picker-row[aria-checked="true"]')).toHaveLength(0);
    expect(h.doc.querySelector("#gear-btn .effort-bars, #gear-btn .model-chip-effort")).toBeNull();
    open(h, "donut"); // opening another popover closes this one, which commits
    expect(efforts(h)).toEqual([{ type: "setEffort", level: "" }]);
    dispatch(h.window, { type: "initialState", effort: "medium", appPurpose: "coding" });
    expect(h.doc.querySelector(".model-chip-effort")?.textContent).toBe("Medium");
    expect(h.doc.getElementById("context-popover")!.textContent).toContain("In this window");
    expect(h.doc.getElementById("context-popover")!.textContent?.replace(/\s/g, "")).toContain("System1.23K");
  });

  it("reconciles a model's narrower ladder from existing metadata", () => {
    const h = boot();
    dispatch(h.window, { type: "modelChanged", modelId: "grok-fast" });
    expect(h.doc.querySelector(".model-chip-name")?.textContent).toBe("Grok Fast");
    expect(h.doc.querySelector(".model-chip-effort")?.textContent).toBe("Low");
    // Older hosts can echo the saved preference after a model has narrowed
    // its ladder. It must not replace valid model metadata with an off-menu word.
    dispatch(h.window, { type: "initialState", effort: "high" });
    expect(h.doc.querySelector(".model-chip-effort")?.textContent).toBe("Low");
    open(h);
    pickerPage(h.window, h.doc, "effort");
    expect([...h.doc.querySelectorAll(".effort-picker-row")].map((el) => el.getAttribute("data-effort"))).toEqual(["low", "medium"]);
  });

  // The chip's bars say the level; no separate line repeats it (Pawel, 2026-12-17).
  it("shows a switch's new level on the chip without a separate line, on replay and on a switch this view asked for", () => {
    const h = boot("phone");
    const notice = () => [...h.doc.querySelectorAll('.composer [role="status"]')].filter(el => !el.closest("#running-work")).map(el => el.textContent).join("");
    const progress = h.doc.querySelector("#running-work .running-work-label")?.textContent;
    // A reload replays the chat's earlier switches and then the model it runs now, each with a level.
    dispatch(h.window, { type: "modelChanged", modelId: "grok-fast", effort: "low" });
    dispatch(h.window, { type: "modelChanged", modelId: "grok-build", effort: "low" });
    dispatch(h.window, { type: "modelChanged", modelId: "grok-build", effort: "high" });
    expect(notice()).toBe("");
    expect(h.doc.querySelector("#running-work .running-work-label")?.textContent).toBe(progress);
    expect(h.doc.querySelector(".model-chip-effort")?.textContent).toBe("High");
    // The picker writes its choice before the host confirms it; the confirmation still announces.
    open(h);
    click(h.window, [...h.doc.querySelectorAll<HTMLElement>(".model-picker-list .model-picker-row")].find((row) => row.textContent?.startsWith("Grok Fast"))!);
    open(h);
    expect(h.posted.filter((m) => m.type === "setModel").map((m) => m.modelId)).toEqual(["grok-fast"]);
    dispatch(h.window, { type: "modelChanged", modelId: "grok-fast", effort: "medium" });
    expect(h.doc.querySelector(".model-chip-effort")?.textContent).toBe("Medium");
    expect(notice()).toBe("");
    expect(h.doc.querySelector("#running-work .running-work-label")?.textContent).toBe(progress);
    expect(h.doc.body.textContent).not.toContain("uses Medium effort");
  });

  it("shows the level the host reports after a switch, and keeps the old rule only without the field", () => {
    const h = boot();
    dispatch(h.window, { type: "modelChanged", modelId: "grok-fast", effort: "medium" });
    expect(h.doc.querySelector(".model-chip-effort")?.textContent).toBe("Medium");
    dispatch(h.window, { type: "modelChanged", modelId: "grok-build", effort: "xhigh" });
    expect(h.doc.querySelector(".model-chip-effort")?.textContent).toBe("Extra high");
    // An older host sends no field: the chip keeps an in-ladder level.
    dispatch(h.window, { type: "modelChanged", modelId: "grok-build" });
    expect(h.doc.querySelector(".model-chip-effort")?.textContent).toBe("Extra high");
    // "" is the agent at its default (claude-agent-acp 0.76.0 drops X-high on
    // Opus -> Haiku -> Sonnet), so the chip falls back to the model's own
    // metadata instead of the level it had.
    dispatch(h.window, { type: "modelChanged", modelId: "grok-build", effort: "" });
    expect(h.doc.querySelector(".model-chip-effort")?.textContent).toBe("High");
    // Off-menu reads the same way: never a level the model does not show.
    dispatch(h.window, { type: "modelChanged", modelId: "grok-build", effort: "xhigh" });
    dispatch(h.window, { type: "modelChanged", modelId: "grok-build", effort: "max" });
    expect(h.doc.querySelector(".model-chip-effort")?.textContent).toBe("High");
  });

  it("keeps the advertised effective effort when an older host reports no override", () => {
    const h = boot();
    dispatch(h.window, { type: "initialState", effort: "" });
    expect(h.doc.querySelector(".model-chip-effort")?.textContent).toBe("High");
  });

  it("supports keyboard entry and Escape back to the chip", () => {
    const h = boot();
    const chip = h.doc.getElementById("gear-btn")!;
    chip.dispatchEvent(new h.window.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    expect(h.doc.activeElement?.classList.contains("model-picker-row")).toBe(true);
    h.doc.activeElement!.dispatchEvent(new h.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(h.doc.getElementById("gear-popover")!.hidden).toBe(true);
    expect(h.doc.activeElement).toBe(chip);
  });

  it("does not invent an effective default on an old host, and retains its account action", () => {
    const h = bootWebview();
    dispatch(h.window, { type: "session", currentModelId: "grok-build", models: [{ modelId: "grok-build", name: "Grok Build" }] });
    open(h);
    expect(h.doc.querySelector("#gear-btn .effort-bars, #gear-btn .model-chip-effort")).toBeNull();
    pickerPage(h.window, h.doc, "effort");
    expect(h.doc.querySelector(".effort-strip-header")?.textContent).toBe("Reset");
    expect(h.doc.querySelector(".effort-picker-tip")?.textContent).toBe("Uses the provider default");
    expect(effortGroup(h).querySelectorAll('[aria-checked="false"]')).toHaveLength(6);
    expect(effortGroup(h).querySelector('[tabindex="0"]')).toBe(effortButton(h, "none"));
    pickerPage(h.window, h.doc, "more");
    const logout = [...h.doc.querySelectorAll(".model-picker-footer .toolbar-popover-item")].find((el) => el.textContent === "Log out")!;
    click(h.window, logout);
    expect(h.posted).toContainEqual({ type: "logout" });
  });

  it("omits effort on an Orchestrator even when a previous model used it", () => {
    const h = boot();
    dispatch(h.window, { type: "providerState", providers: [{ id: "agy", connected: true }] });
    dispatch(h.window, { type: "session", provider: "agy", currentModelId: "orchestrator",
      models: [{ provider: "agy", modelId: "orchestrator", name: "Orchestrator (Neon)", supportsReasoningEffort: false }] });
    open(h);
    expect(h.doc.querySelector("#gear-btn .effort-bars, #gear-btn .model-chip-effort")).toBeNull();
    expect(h.doc.querySelector('[data-picker-page="effort"]')).toBeNull();
    expect(h.doc.querySelector(".model-picker-row.active")?.textContent).toContain("Orchestrator (Neon)");
  });
});

describe("VS Code + app sections", () => {
  it.each([false, true])("renders the full flat sequence (linked=%s) and groups by headings", (linked) => {
    const h = boot();
    dispatch(h.window, { type: "remoteStatus", linked });
    open(h, "add-btn");
    expect(sequence(h)).toEqual([
      "heading: Attach", "row: Upload from computer", "heading: Use this app for", "row: Knowledge work", "row: Coding✓",
      "heading: Settings", "row: Settings",
    ]);
    expect(h.doc.querySelectorAll("#add-popover .popover-sep")).toHaveLength(0); // Rules are on headings themselves.
    const upload = h.doc.querySelector('[data-upload-row="photo"]')!;
    const docRow = h.doc.createElement("div"); docRow.className = "toolbar-popover-item"; docRow.textContent = "Add document";
    // The relay-owned adapter consumes this insertion contract. Its code is
    // outside this repository; this proves our marker remains unambiguous.
    upload.after(docRow);
    expect(sequence(h).slice(0, 4)).toEqual(["heading: Attach", "row: Upload from computer", "row: Add document", "heading: Use this app for"]);
    const settings = [...h.doc.querySelectorAll("#add-popover .toolbar-popover-item")].find((el) => el.textContent === "Settings")!;
    click(h.window, settings);
    expect(h.posted).toContainEqual({ type: "openSettingsSurface" });
  });

  it("omits the unavailable Remote control heading and its rule, and keeps purpose choices flat", () => {
    const h = boot(); open(h, "add-btn");
    expect(sequence(h).some((row) => row.includes("Remote control"))).toBe(false);
    const knowledge = [...h.doc.querySelectorAll("#add-popover .toolbar-popover-item")].find((el) => el.textContent === "Knowledge work")!;
    click(h.window, knowledge);
    expect(h.posted).toContainEqual({ type: "setAppPurpose", value: "knowledge" });
    expect(h.doc.getElementById("add-popover")!.hidden).toBe(false);
    expect(sequence(h)).toContain("row: Knowledge work✓");
  });

  it.each(["desktop", "remote", "phone"])("keeps + as upload only and keeps the rail menu on %s", (surface) => {
    const h = boot(surface); open(h, "add-btn");
    expect(sequence(h)).toEqual(["row: Upload from computer"]);
    open(h, "rail-gear-btn");
    expect(h.doc.getElementById("gear-popover")!.textContent).toContain("Use this app for");
    expect(h.doc.getElementById("gear-popover")!.textContent).toContain("Settings");
    expect(h.doc.querySelector('[data-picker-page="effort"]')).toBeNull();
  });
});

describe("context fullness", () => {
  for (const purpose of ["knowledge", "coding"]) {
    it.each([[70499, 70, "green"], [70500, 71, "yellow"], [90499, 90, "yellow"], [90500, 91, "red"]])(
      `${purpose}: bar and donut share rounded thresholds at %s`, (used, pct, color) => {
        const h = boot();
        dispatch(h.window, { type: "initialState", appPurpose: purpose });
        dispatch(h.window, { type: "contextUsage", used, window: 100000 });
        open(h, "donut");
        const pop = h.doc.getElementById("context-popover")!;
        expect(pop.hidden).toBe(false);
        expect(pop.style.bottom).not.toBe("");
        const bar = pop.querySelector(".context-fullness")!;
        expect(bar.getAttribute("aria-valuenow")).toBe(String(pct));
        expect(bar.children).toHaveLength(1);
        const fill = bar.firstElementChild as HTMLElement;
        expect(fill.style.width).toBe(pct + "%");
        expect(fill.style.getPropertyValue("--context-fill")).toContain(String(color));
        expect(h.doc.getElementById("donut-arc")!.getAttribute("stroke")).toBe(fill.style.getPropertyValue("--context-fill"));
        expect(bar.previousElementSibling?.textContent).toContain("Context used");
        const compact = bar.nextElementSibling as HTMLButtonElement;
        expect(compact.tagName).toBe("BUTTON"); expect(compact.disabled).toBe(false);
        click(h.window, compact);
        expect(h.posted).toContainEqual({ type: "send", text: "/compact", bare: true });
      },
    );
  }
});

// The owner, 2026-10-15: "When model and effort are loading, don't make this
// clickable as there is rubbish inside." Until THIS conversation's provider has
// published its catalog the chip is a closed door, on every surface.
describe("the model chip while models load", () => {
  const chipOf = (h: ReturnType<typeof bootWebview>) => h.doc.getElementById("gear-btn") as HTMLButtonElement;
  const popover = (h: ReturnType<typeof bootWebview>) => h.doc.getElementById("gear-popover")!;
  function starting(surface: "vscode" | "remote", providers = [{ id: "grok", connected: true }, { id: "claude", connected: true }]) {
    const h = bootWebview({ remote: surface === "remote", vscode: surface === "vscode" });
    dispatch(h.window, { type: "initialState", appPurpose: "coding", capabilities: { settingsEditor: surface === "vscode" }, effort: "high" });
    dispatch(h.window, { type: "providerState", providers });
    dispatch(h.window, { type: "initialized", info: { provider: "grok", version: "1.0.0" } });
    return h;
  }
  const expectClosedDoor = (h: ReturnType<typeof bootWebview>) => {
    const chip = chipOf(h);
    expect(chip.disabled).toBe(true);
    expect(chip.getAttribute("aria-disabled")).toBe("true");
    expect(chip.title).toContain("Loading models\u2026");
    expect(chip.classList.contains("model-chip-loading")).toBe(true);
    click(h.window, chip);
    chip.dispatchEvent(new h.window.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }) as any);
    expect(popover(h).hidden).toBe(true);
  };

  it.each(["vscode", "remote"] as const)("stays shut while starting and opens on the catalog (%s)", (surface) => {
    const h = starting(surface);
    expectClosedDoor(h);
    dispatch(h.window, { type: "session", provider: "grok", currentModelId: "grok-build", models: structuredClone(models) });
    const chip = chipOf(h);
    expect(chip.disabled).toBe(false);
    expect(chip.getAttribute("aria-disabled")).toBe("false");
    expect(chip.textContent).toBe("Grok BuildHigh");
    click(h.window, chip);
    expect(popover(h).hidden).toBe(false);
  });

  it("closes again when the conversation moves to another provider, until that provider's catalog arrives", () => {
    const h = starting("vscode");
    // Mid-load the host switches the conversation to Claude.
    dispatch(h.window, { type: "initialized", info: { provider: "claude", version: "1.0.0" } });
    expectClosedDoor(h);
    dispatch(h.window, { type: "session", provider: "claude", currentModelId: "sonnet",
      models: [{ provider: "claude", modelId: "sonnet", name: "Sonnet 5" }] });
    expect(chipOf(h).disabled).toBe(false);
    expect(chipOf(h).textContent).toContain("Sonnet 5");
    // A later restart (another provider switch) shuts it, and an open picker
    // on the old catalog closes with it.
    click(h.window, chipOf(h));
    expect(popover(h).hidden).toBe(false);
    dispatch(h.window, { type: "initialized", info: { provider: "grok", version: "1.0.0" } });
    expect(popover(h).hidden).toBe(true);
    expectClosedDoor(h);
  });

  it("shows the new chat's agent, model and modes while that agent starts, not the chat left", () => {
    const h = starting("vscode");
    const opus = { provider: "claude", modelId: "opus", name: "Opus 5", reasoningEffort: "medium", reasoningEfforts: ["low", "medium", "high"] };
    dispatch(h.window, { type: "session", sessionId: "s1", provider: "grok", currentModelId: "grok-build", models: [...structuredClone(models), opus] });
    dispatch(h.window, { type: "modeChanged", modeId: "yolo", modes: ["agent", "plan", "yolo"] });
    expect(chipOf(h).textContent).toBe("Grok BuildHigh");
    // Opus picked in a chat with history: the host opens a new chat and names it before Claude is up.
    dispatch(h.window, { type: "clearMessages" });
    dispatch(h.window, { type: "sessionTarget", provider: "claude", modelId: "opus", effort: "high" });
    dispatch(h.window, { type: "modeChanged", modeId: "auto", modes: ["agent", "auto", "plan", "yolo"] });
    dispatch(h.window, { type: "setBusy", value: true, locked: true });
    expect(chipOf(h).textContent).toBe("Opus 5High");
    expectClosedDoor(h);
    expect(h.doc.getElementById("gear-btn")?.title).toContain("Auto mode");
    // Claude reports what it actually runs, and the chip opens on its catalog.
    dispatch(h.window, { type: "session", sessionId: "s2", provider: "claude", currentModelId: "opus", models: [opus] });
    dispatch(h.window, { type: "modelChanged", modelId: "opus", effort: "high" });
    dispatch(h.window, { type: "setBusy", value: false });
    expect(chipOf(h).disabled).toBe(false);
    expect(chipOf(h).textContent).toBe("Opus 5High");
  });

  it("says Loading for a new chat on another agent whose model it cannot name yet", () => {
    const h = starting("vscode");
    dispatch(h.window, { type: "session", sessionId: "s1", provider: "grok", currentModelId: "grok-build", models: structuredClone(models) });
    dispatch(h.window, { type: "clearMessages" });
    dispatch(h.window, { type: "sessionTarget", provider: "claude" });
    expect(chipOf(h).textContent).toBe("Loading…");
    // The same agent with no model named keeps what the footer shows.
    const same = starting("vscode");
    dispatch(same.window, { type: "session", sessionId: "s1", provider: "grok", currentModelId: "grok-build", models: structuredClone(models) });
    dispatch(same.window, { type: "clearMessages" });
    dispatch(same.window, { type: "sessionTarget", provider: "grok" });
    expect(chipOf(same).textContent).toBe("Grok BuildHigh");
  });

  it("never stays shut: a failed start, a signed-out agent and the failsafe all open it", async () => {
    const failed = starting("vscode");
    dispatch(failed.window, { type: "error", text: "Failed to start" });
    dispatch(failed.window, { type: "setBusy", value: false });
    expect(chipOf(failed).disabled).toBe(false);

    const ended = starting("vscode");
    dispatch(ended.window, { type: "setBusy", value: false });
    expect(chipOf(ended).disabled).toBe(false);

    // Recovery lives in the picker: a signed-out agent keeps it reachable.
    const signedOut = starting("vscode", [{ id: "grok", connected: true, needsLogin: true } as any]);
    expect(chipOf(signedOut).disabled).toBe(false);
    click(signedOut.window, chipOf(signedOut));
    expect(popover(signedOut).hidden).toBe(false);

    const silent = bootWebview({ vscode: true, beforeScripts: (w: any) => { w.__grokModelCatalogFailsafeMs = 5; } });
    dispatch(silent.window, { type: "providerState", providers: [{ id: "grok", connected: true }] });
    dispatch(silent.window, { type: "initialized", info: { provider: "grok", version: "1.0.0" } });
    expect(chipOf(silent).disabled).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(chipOf(silent).disabled).toBe(false);
  });
});
