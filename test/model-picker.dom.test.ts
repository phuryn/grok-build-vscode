/**
 * Model picker rows: provider marks always, versioned Claude labels, and a
 * fixed Manage providers footer. Drives the shipped media/chat.js.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { bootWebview, click, dispatch, pickerPage } from "./webview-harness";
import { normalizeClaudeSessionResponse } from "../src/claude-backend";

const $ = (doc: Document, id: string) => doc.getElementById(id) as HTMLElement;
const modelBtn = (doc: Document) => doc.querySelector(".model-picker-row") as HTMLButtonElement;
const pickerItems = (doc: Document) => [...doc.querySelectorAll("#gear-popover .toolbar-popover-item")];
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
/** Picks another agent's model: the row asks first, and `answer` is the button pressed. */
async function pickContinuation(h: ReturnType<typeof bootWebview>, name: string, answer: "Continue" | "Cancel" = "Continue") {
  click(h.window, [...h.doc.querySelectorAll(".model-picker-row")].find(row => row.textContent?.includes(name))!);
  const button = [...h.doc.querySelectorAll<HTMLButtonElement>(".confirm-overlay .confirm-btn")].find(el => el.textContent === answer);
  expect(button, `the ${answer} button`).toBeTruthy();
  click(h.window, button!);
  await settle();
}

function openModelPicker(h: ReturnType<typeof bootWebview>, models: object[], extra: object = {}) {
  dispatch(h.window, {
    type: "session",
    sessionId: "fresh",
    provider: "grok",
    currentModelId: "grok-build",
    models,
    ...extra,
  });
  pickerPage(h.window, h.doc, "more");
}

describe("model picker provider marks and manage-providers", () => {
  it.each([false, true])("gates other providers in phone history on host support (%s)", async capability => {
    const h = bootWebview({ remote: true });
    dispatch(h.window, { type: "providerState", ...(capability ? { providerContinuation: true } : {}), providers: [
      { id: "grok", connected: true }, { id: "claude", connected: true },
    ] });
    dispatch(h.window, { type: "userMessage", text: "Fix login" });
    openModelPicker(h, [
      { provider: "grok", modelId: "grok-build", name: "Grok Build" },
      { provider: "claude", modelId: "sonnet", name: "Sonnet" },
    ]);
    const sonnet = [...h.doc.querySelectorAll(".model-picker-row")].find(row => row.textContent?.includes("Sonnet"));
    if (capability) {
      // Pawel, 2026-11-30: "I also don't like 'Continue in a new chat' labels
      // everywhere. Can't we display a popup to confirm the action?"
      expect(sonnet?.textContent).not.toContain("Continue in a new chat");
      click(h.window, sonnet!);
      expect($(h.doc, "gear-popover").hidden).toBe(true);
      expect(h.doc.querySelector(".confirm-overlay .confirm-title")?.textContent).toBe("Continue with Sonnet?");
      expect(h.doc.querySelector(".confirm-overlay .confirm-body")?.textContent)
        .toBe("Claude picks up this conversation in a new chat. This chat becomes read-only.");
      click(h.window, [...h.doc.querySelectorAll<HTMLButtonElement>(".confirm-overlay .confirm-btn")].find(el => el.textContent === "Cancel")!);
      await settle();
      expect(h.doc.querySelector(".confirm-overlay")).toBeNull();
      expect(h.posted.filter(m => m.type === "setModel")).toEqual([]);
      pickerPage(h.window, h.doc, "more");
      await pickContinuation(h, "Sonnet");
      expect(h.posted).toContainEqual({ type: "setModel", modelId: "sonnet", provider: "claude" });
    } else expect(sonnet).toBeUndefined();
    await h.window.happyDOM.close();
  });

  it("names the agent, not its stand-in row, when its models are still loading", async () => {
    const h = bootWebview();
    dispatch(h.window, { type: "providerState", providerContinuation: true, providers: [
      { id: "grok", connected: true }, { id: "claude", connected: true },
    ] });
    dispatch(h.window, { type: "userMessage", text: "Fix login" });
    openModelPicker(h, [
      { provider: "grok", modelId: "grok-build", name: "Grok Build" },
      { provider: "claude", modelId: "", name: "Claude default", defaultImplied: true },
    ]);
    click(h.window, [...h.doc.querySelectorAll(".model-picker-row")].find(row => row.textContent?.includes("Claude default"))!);
    expect(h.doc.querySelector(".confirm-overlay .confirm-title")?.textContent).toBe("Continue with Claude?");
    await h.window.happyDOM.close();
  });

  it.each([false, true])("moves typed text into the continuation and holds Send until it binds, remote=%s", async remote => {
    const h = bootWebview({ remote });
    dispatch(h.window, { type: "providerState", providerContinuation: true, providers: [
      { id: "grok", connected: true }, { id: "claude", connected: true },
    ] });
    dispatch(h.window, { type: "setBusy", value: false });
    dispatch(h.window, { type: "sessionName", sessionId: "a", name: "Fix login", cwd: "/work", hasHistory: true });
    dispatch(h.window, { type: "userMessage", text: "Fix login" });
    const input = $(h.doc, "input") as HTMLTextAreaElement;
    const send = $(h.doc, "send-btn") as HTMLButtonElement;
    input.value = "Now try the happy path";
    input.dispatchEvent(new h.window.Event("input", { bubbles: true }));
    expect(send.disabled).toBe(false);
    openModelPicker(h, [
      { provider: "grok", modelId: "grok-build", name: "Grok Build" },
      { provider: "claude", modelId: "sonnet", name: "Sonnet" },
    ]);
    await pickContinuation(h, "Sonnet");
    expect(send.disabled).toBe(true);
    const enter = () => input.dispatchEvent(new (h.window as any).KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    enter();
    click(h.window, send);
    expect(h.posted.filter(m => m.type === "send")).toEqual([]);
    dispatch(h.window, { type: "clearMessages" });
    dispatch(h.window, { type: "sessionName", sessionId: "b", name: "Fix login 2", cwd: "/work", continuedFrom: { id: "a", title: "Fix login" } });
    expect(input.value).toBe("Now try the happy path");
    expect(send.disabled).toBe(false);
    // The text moved; the chat it was typed in keeps no copy.
    dispatch(h.window, { type: "sessionName", sessionId: "a", name: "Fix login", cwd: "/work", hasHistory: true });
    expect(input.value).toBe("");
    await h.window.happyDOM.close();
  });

  it("moves typed text into the chat the command palette continued in", async () => {
    const h = bootWebview();
    dispatch(h.window, { type: "setBusy", value: false });
    dispatch(h.window, { type: "sessionName", sessionId: "a", name: "Fix login", cwd: "/work", hasHistory: true });
    dispatch(h.window, { type: "userMessage", text: "Fix login" });
    const input = $(h.doc, "input") as HTMLTextAreaElement;
    input.value = "Now try the happy path";
    input.dispatchEvent(new h.window.Event("input", { bubbles: true }));
    dispatch(h.window, { type: "continuationCarry" });
    expect(($(h.doc, "send-btn") as HTMLButtonElement).disabled).toBe(true);
    dispatch(h.window, { type: "clearMessages" });
    dispatch(h.window, { type: "sessionName", sessionId: "b", name: "Fix login 2", cwd: "/work", continuedFrom: { id: "a", title: "Fix login" } });
    expect(input.value).toBe("Now try the happy path");
    expect(($(h.doc, "send-btn") as HTMLButtonElement).disabled).toBe(false);
    // The chat left is read-only now, and keeps no copy hidden behind its card.
    dispatch(h.window, { type: "sessionName", sessionId: "a", name: "Fix login", cwd: "/work", hasHistory: true,
      continuedIn: { id: "b", title: "Fix login 2" } });
    expect(input.value).toBe("");
    await h.window.happyDOM.close();
  });

  it("releases Send and keeps the text when the phone is told the continuation was refused", async () => {
    const h = bootWebview({ remote: true });
    dispatch(h.window, { type: "providerState", providerContinuation: true, providers: [
      { id: "grok", connected: true }, { id: "claude", connected: true },
    ] });
    dispatch(h.window, { type: "setBusy", value: false });
    dispatch(h.window, { type: "sessionName", sessionId: "a", name: "Fix login", cwd: "/work", hasHistory: true });
    dispatch(h.window, { type: "userMessage", text: "Fix login" });
    const input = $(h.doc, "input") as HTMLTextAreaElement;
    input.value = "Keep me";
    openModelPicker(h, [
      { provider: "grok", modelId: "grok-build", name: "Grok Build" },
      { provider: "claude", modelId: "sonnet", name: "Sonnet" },
    ]);
    await pickContinuation(h, "Sonnet");
    expect(($(h.doc, "send-btn") as HTMLButtonElement).disabled).toBe(true);
    dispatch(h.window, { type: "hostNotice", level: "warning", text: "Wait for the current turn or session setup to finish before switching providers." });
    expect(($(h.doc, "send-btn") as HTMLButtonElement).disabled).toBe(false);
    expect(input.value).toBe("Keep me");
    await h.window.happyDOM.close();
  });

  async function pickSonnetWithText(h: ReturnType<typeof bootWebview>, id: string, text: string, extra: object = {}) {
    dispatch(h.window, { type: "providerState", providerContinuation: true, providers: [
      { id: "grok", connected: true }, { id: "claude", connected: true },
    ] });
    dispatch(h.window, { type: "setBusy", value: false });
    dispatch(h.window, { type: "sessionName", sessionId: id, name: "Fix login", cwd: "/work", hasHistory: true, ...extra });
    dispatch(h.window, { type: "userMessage", text: "Fix login" });
    const input = $(h.doc, "input") as HTMLTextAreaElement;
    input.value = text;
    input.dispatchEvent(new h.window.Event("input", { bubbles: true }));
    openModelPicker(h, [
      { provider: "grok", modelId: "grok-build", name: "Grok Build" },
      { provider: "claude", modelId: "sonnet", name: "Sonnet" },
    ]);
    await pickContinuation(h, "Sonnet");
    expect(($(h.doc, "send-btn") as HTMLButtonElement).disabled).toBe(true);
    return input;
  }

  it.each([false, true])("keeps the text with its chat when a chat that does not continue it opens, remote=%s", async remote => {
    const h = bootWebview({ remote });
    const input = await pickSonnetWithText(h, "a", "For project A");
    // The start was refused without a notice, then a chat in another project was opened.
    dispatch(h.window, { type: "clearMessages" });
    dispatch(h.window, { type: "sessionName", sessionId: "other", name: "Other project", cwd: "/elsewhere", hasHistory: true });
    expect(input.value).toBe("");
    expect(($(h.doc, "send-btn") as HTMLButtonElement).disabled).toBe(false);
    dispatch(h.window, { type: "sessionName", sessionId: "a", name: "Fix login", cwd: "/work", hasHistory: true });
    expect(input.value).toBe("For project A");
    await h.window.happyDOM.close();
  });

  it("carries the text when an unsent continuation moves to another agent", async () => {
    const h = bootWebview({ remote: true });
    const input = await pickSonnetWithText(h, "u", "Start with the tests", { continuedFrom: { id: "s", title: "Fix login" } });
    dispatch(h.window, { type: "clearMessages" });
    dispatch(h.window, { type: "sessionName", sessionId: "n", name: "Fix login 2", cwd: "/work", continuedFrom: { id: "s", title: "Fix login" } });
    expect(input.value).toBe("Start with the tests");
    expect(($(h.doc, "send-btn") as HTMLButtonElement).disabled).toBe(false);
    await h.window.happyDOM.close();
  });

  it.each([false, true])("keeps continuation links at the transcript edges and resumes in place, remote=%s", async remote => {
    const h = bootWebview({ remote });
    const msg = { type: "sessionName", sessionId: "b", name: "Fix login 2", cwd: "/worktree",
      continuedFrom: { id: "a", title: "Fix login" }, continuedIn: { id: "c", title: "Fix login 3" } };
    dispatch(h.window, msg);
    dispatch(h.window, { type: "userMessage", text: "Try the happy path." });
    const transcript = $(h.doc, "messages");
    const from = transcript.querySelector(".continuation-link.from")!;
    const into = transcript.querySelector(".continuation-link.in")!;
    expect(from.nextElementSibling?.textContent).toContain("Try the happy path.");
    expect(transcript.lastElementChild).toBe(into);
    expect(from.textContent).toBe("Continued from Fix login");
    expect(into.textContent).toBe("Continued in Fix login 3");
    click(h.window, from);
    click(h.window, into);
    expect(h.posted.filter(m => m.type === "resumeSession")).toEqual([
      { type: "resumeSession", id: "a", cwd: "/worktree", claim: true },
      { type: "resumeSession", id: "c", cwd: "/worktree", claim: true },
    ]);
    dispatch(h.window, { ...msg, continuedFrom: undefined, continuedIn: undefined });
    expect(transcript.querySelector(".continuation-link")).toBeNull();
    await h.window.happyDOM.close();
  });
  it.each([false, true])("keeps untagged legacy Muse rows with their supplying provider during a preview, remote=%s", async remote => {
    const h = bootWebview({ remote });
    dispatch(h.window, { type: "providerState", providers: [
      { id: "muse", connected: true }, { id: "grok", connected: true },
    ] });
    dispatch(h.window, { type: "session", sessionId: "muse", provider: "muse", currentModelId: "muse-spark-1.3", models: [
      { modelId: "muse-spark-1.3", name: "muse-spark-1.3" },
      { modelId: "muse-spark-1.2", name: "muse-spark-1.2" },
      { provider: "grok", modelId: "grok-4.7", name: "Grok 4.7" },
    ] });
    dispatch(h.window, { type: "modeChanged", modeId: "onRequest", modes: ["yolo", "agent", "onRequest", "denyUnmatched"] });
    pickerPage(h.window, h.doc, "more");
    click(h.window, [...h.doc.querySelectorAll(".model-picker-row")].find(row => row.textContent?.includes("Grok 4.7"))!);
    expect($(h.doc, "gear-btn").textContent).toContain("Grok 4.7");
    let heading = "";
    for (const row of h.doc.querySelectorAll(".model-picker-list > *")) {
      if (row.classList.contains("model-provider-heading")) heading = row.textContent ?? "";
      else if (row.textContent?.includes("muse-spark")) expect(heading).toBe("Muse Code");
    }
    pickerPage(h.window, h.doc, "main");
    pickerPage(h.window, h.doc, "mode");
    expect($(h.doc, "gear-popover").hidden).toBe(true);
    expect(h.posted).toContainEqual({ type: "setModel", modelId: "grok-4.7", provider: "grok" });
    expect(h.posted).not.toContainEqual({ type: "setMode", modeId: "plan" });
    // Older hosts omit modes and row providers. Their original fallbacks still
    // apply after the confirmed provider arrives, in startup's mode-first order.
    dispatch(h.window, { type: "modeChanged", modeId: "agent" });
    dispatch(h.window, { type: "session", sessionId: "grok", provider: "grok", currentModelId: "grok-4.7", models: [
      { modelId: "grok-4.7", name: "Grok 4.7" },
    ] });
    pickerPage(h.window, h.doc, "mode");
    expect([...h.doc.querySelectorAll(".mode-item-label")].map(row => row.textContent)).toEqual(["Agent mode", "Plan mode", "Auto accept"]);
    expect($(h.doc, "gear-btn").textContent).toContain("Grok 4.7");
    await h.window.happyDOM.close();
  });

  it("preserves all four Muse modes after committing another Muse model", async () => {
    const h = bootWebview();
    dispatch(h.window, { type: "providerState", providers: [{ id: "muse", connected: true }] });
    openModelPicker(h, [
      { provider: "muse", modelId: "muse-spark-1.3", name: "muse-spark-1.3" },
      { provider: "muse", modelId: "muse-spark-1.2", name: "muse-spark-1.2" },
    ], { provider: "muse", currentModelId: "muse-spark-1.3" });
    dispatch(h.window, { type: "modeChanged", modeId: "denyUnmatched", modes: ["yolo", "agent", "onRequest", "denyUnmatched"] });
    click(h.window, h.doc.querySelectorAll(".model-picker-row")[1]);
    pickerPage(h.window, h.doc, "mode");
    expect($(h.doc, "gear-popover").hidden).toBe(true);
    expect(h.posted.filter(m => ["setMode", "setModel", "setEffort"].includes(m.type))).toEqual([
      { type: "setModel", modelId: "muse-spark-1.2", provider: "muse" },
    ]);
    dispatch(h.window, { type: "modelChanged", modelId: "muse-spark-1.2" });
    pickerPage(h.window, h.doc, "mode");
    expect($(h.doc, "gear-btn").title).toContain("Deny unmatched");
    expect([...h.doc.querySelectorAll(".mode-item-label")].map(row => row.textContent)).toEqual(["Allow all", "Prompt unmatched", "On request", "Deny unmatched"]);
    await h.window.happyDOM.close();
  });

  it("restores Muse's modes when a cross-provider preview returns to the original pick", async () => {
    const h = bootWebview();
    dispatch(h.window, { type: "providerState", providers: [{ id: "muse", connected: true }, { id: "grok", connected: true }] });
    openModelPicker(h, [
      { provider: "muse", modelId: "muse-spark-1.3", name: "muse-spark-1.3" },
      { provider: "grok", modelId: "grok-4.7", name: "Grok 4.7" },
    ], { provider: "muse", currentModelId: "muse-spark-1.3" });
    dispatch(h.window, { type: "modeChanged", modeId: "onRequest", modes: ["yolo", "agent", "onRequest", "denyUnmatched"], disabledModes: { denyUnmatched: "Test restriction" } });
    const pick = (name: string) => click(h.window, [...h.doc.querySelectorAll(".model-picker-row")].find(row => row.textContent?.includes(name))!);
    pick("Grok 4.7");
    pick("muse-spark-1.3");
    pickerPage(h.window, h.doc, "mode");
    expect(h.posted.filter(m => m.type === "setModel")).toEqual([]);
    expect($(h.doc, "gear-btn").title).toContain("On request");
    expect([...h.doc.querySelectorAll(".mode-item-label")].map(row => row.textContent)).toEqual(["Allow all", "Prompt unmatched", "On request", "Deny unmatched"]);
    expect(h.doc.querySelector(".mode-item-disabled-note")?.textContent).toBe("Test restriction");
    await h.window.happyDOM.close();
  });

  it("puts a provider mark on every model row even when only one agent is connected", () => {
    const h = bootWebview();
    dispatch(h.window, {
      type: "providerState",
      providers: [{ id: "grok", connected: true }],
    });
    openModelPicker(h, [
      { provider: "grok", modelId: "grok-build", name: "Grok Build" },
    ]);

    const rows = [...h.doc.querySelectorAll("#gear-popover .model-picker-row")];
    expect(rows).toHaveLength(1);
    expect(rows[0].querySelector(".provider-glyph.provider-grok")).toBeTruthy();
    expect(rows[0].textContent).toContain("Grok Build");
    expect(h.doc.querySelectorAll(".model-provider-heading")).toHaveLength(0);
  });

  it("always offers Manage providers and opens Settings → Providers", () => {
    const h = bootWebview();
    dispatch(h.window, {
      type: "providerState",
      providers: [{ id: "grok", connected: true }],
    });
    openModelPicker(h, [
      { provider: "grok", modelId: "grok-build", name: "Grok Build" },
    ]);

    const manage = pickerItems(h.doc).find((el) => el.classList.contains("model-manage-providers"));
    expect(manage, "Manage providers footer").toBeTruthy();
    expect(manage!.textContent).toContain("Manage providers");
    expect(manage!.previousElementSibling?.classList.contains("popover-sep")).toBe(true);

    click(h.window, manage!);
    expect(h.doc.getElementById("settings-overlay")).toBeTruthy();
    const activeNav = h.doc.querySelector("#settings-overlay .settings-nav-item.active");
    expect(activeNav?.textContent).toContain("Providers");
  });

  it("surfaces Claude generation numbers from the adapter description", () => {
    const h = bootWebview();
    dispatch(h.window, {
      type: "providerState",
      providers: [{ id: "claude", connected: true }],
    });
    openModelPicker(h, [
      {
        provider: "claude",
        modelId: "claude-sonnet-4-5",
        name: "Sonnet",
        description: "Sonnet 5 · Efficient for routine tasks",
      },
      {
        provider: "claude",
        modelId: "claude-haiku-4-5",
        name: "Haiku",
        description: "Haiku 4.5 · Fastest for quick answers",
      },
    ], { provider: "claude", currentModelId: "claude-sonnet-4-5" });

    const text = h.doc.getElementById("gear-popover")!.textContent || "";
    expect(text).toContain("Sonnet 5");
    expect(text).toContain("Haiku 4.5");
    const sonnet = [...h.doc.querySelectorAll("#gear-popover .model-picker-row")]
      .find((el) => el.textContent?.includes("Sonnet 5"));
    expect(sonnet?.querySelector(".provider-glyph.provider-claude")).toBeTruthy();
  });

  // The owner, 2026-10-15: "'Default (recommended)' is not the information."
  // The live catalog of a fresh Claude install, through the host's own
  // normalisation: the default row says which model it resolves to, and keeps
  // its value.
  it("names the model Claude's default row resolves to, in the row and the chip", () => {
    const live = JSON.parse(readFileSync(fileURLToPath(new URL("./fixtures/smoke-live-catalogs.json", import.meta.url)), "utf8")).claude.session;
    const { models } = normalizeClaudeSessionResponse({ sessionId: "c", ...live });
    const h = bootWebview();
    dispatch(h.window, { type: "providerState", providers: [{ id: "claude", connected: true }] });
    openModelPicker(h, models.availableModels.map((model: object) => ({ provider: "claude", ...model })),
      { provider: "claude", currentModelId: models.currentModelId });
    const rows = [...h.doc.querySelectorAll("#gear-popover .model-picker-row")];
    const active = rows.find((row) => row.classList.contains("active"));
    expect(active?.querySelector(".model-picker-name")?.textContent).toBe("Default (Opus 5.5)");
    expect($(h.doc, "gear-btn").textContent).toContain("Default (Opus 5.5)");
    expect(h.doc.getElementById("gear-popover")!.textContent).not.toContain("recommended");
    // Only the label changed: the row is still the vendor's `default` value.
    expect(models.currentModelId).toBe("default");
    expect(models.availableModels[0]).toMatchObject({ modelId: "default", name: "Default (Opus 5.5)" });
  });

  // The owner, 2026-11-30: hovers showed JSON or the model's name again.
  it("hovers a model row only with text the row does not already show", () => {
    const h = bootWebview();
    dispatch(h.window, { type: "providerState", providers: [
      { id: "grok", connected: true }, { id: "deepseek", connected: true }, { id: "agy", connected: true },
    ] });
    openModelPicker(h, [
      { provider: "grok", modelId: "grok-build", name: "Grok Build", description: "Best for long coding tasks" },
      { provider: "grok", modelId: "grok-route", name: "Grok Route", description: '["grok-route","grok-route"]' },
      { provider: "grok", modelId: "grok-long", name: "Grok Build Long Context Preview Edition" },
      // DeepSeek's id is its route, and a catalog entry may carry no description.
      { provider: "deepseek", modelId: '["deepseek-official","deepseek-flash"]', name: "DeepSeek V4 Flash" },
      { provider: "agy", modelId: "gemini-4-carbon", name: "Gemini 4 Carbon", description: "gemini-4-carbon" },
    ]);
    const rows = [...h.doc.querySelectorAll<HTMLElement>("#gear-popover .model-picker-row")];
    const hover = (name: string) => {
      const row = rows.find((el) => el.querySelector(".model-picker-name")?.textContent === name);
      if (!row) throw new Error(`no row "${name}" among ${rows.map((el) => el.querySelector(".model-picker-name")?.textContent).join(" | ")}`);
      return row.title;
    };
    expect(hover("Grok Build")).toBe("Best for long coding tasks");
    expect(hover("DeepSeek V4 Flash")).toBe("");
    expect(hover("Gemini 4 Carbon")).toBe("");
    expect(hover("Grok Route")).toBe("");
    expect(hover("Grok Build Long Context Prev…")).toBe("Grok Build Long Context Preview Edition");
  });
});

describe("model pins in the composer picker", () => {
  const grok = { provider: "grok", modelId: "grok-build", name: "Grok Build" };
  const fast = { provider: "grok", modelId: "grok-fast", name: "Grok Fast" };
  const claude = { provider: "claude", modelId: "sonnet", name: "Sonnet" };
  const providers = [{ id: "grok", connected: true }, { id: "claude", connected: true }];
  const advertise = (h: ReturnType<typeof bootWebview>, ...models: typeof grok[]) => dispatch(h.window, {
    type: "modelPins",
    pins: models.map(({ provider, modelId }, pinnedAt) => ({ provider, modelId, pinnedAt })),
  });
  const items = (doc: Document) => [...doc.querySelectorAll(".model-picker-list > *")].map((el) => {
    if (el.classList.contains("model-pin-separator")) return "|";
    return el.querySelector(".model-picker-name")?.textContent ?? el.textContent;
  });
  const pinButton = (doc: Document, model: typeof grok) =>
    doc.querySelector<HTMLButtonElement>(`.model-picker-pin[data-model-pin="${model.provider}:${model.modelId}"]`)!;

  it("duplicates pinned rows across agents in one group in the host's order", async () => {
    const h = bootWebview({ remote: true });
    dispatch(h.window, { type: "providerState", providers });
    advertise(h, claude, fast);
    openModelPicker(h, [grok, fast, claude]);
    expect(items(h.doc)).toEqual(["Pinned", "Sonnet", "Grok Fast", "Grok", "Grok Build", "Grok Fast", "Claude", "Sonnet"]);
    for (const model of [claude, fast, grok]) {
      const pin = pinButton(h.doc, model);
      const radio = pin.previousElementSibling!;
      expect(radio.querySelector(`.provider-glyph.provider-${model.provider}`)).toBeTruthy();
      expect(radio.getAttribute("role")).toBe("radio");
      expect(radio.closest('[role="radiogroup"]')).toBeTruthy();
      expect(pin.parentElement?.tagName).toBe("DIV");
    }
    await h.window.happyDOM.close();
  });

  it.each([false, true])("puts pins before a separator in an ungrouped picker (has messages=%s)", async (continued) => {
    const h = bootWebview();
    dispatch(h.window, { type: "providerState", providers: continued ? providers : providers.slice(0, 1) });
    if (continued) dispatch(h.window, { type: "userMessage", text: "Continue this chat", chips: [] });
    advertise(h, claude, fast);
    openModelPicker(h, continued ? [grok, fast, claude] : [grok, fast]);
    expect(items(h.doc)).toEqual(["Grok Fast", "|", "Grok Build", "Grok Fast"]);
    const chip = $(h.doc, "gear-btn");
    click(h.window, chip);
    advertise(h, fast, grok, claude);
    pickerPage(h.window, h.doc, "more");
    expect(items(h.doc)).toEqual(["Grok Fast", "Grok Build", "|", "Grok Build", "Grok Fast"]);
    click(h.window, chip);
    advertise(h);
    pickerPage(h.window, h.doc, "more");
    expect(items(h.doc)).toEqual(["Grok Build", "Grok Fast"]);
    await h.window.happyDOM.close();
  });

  it("keeps the catalog pin focused through live reordering and host correction", async () => {
    const h = bootWebview({ remote: true });
    dispatch(h.window, { type: "providerState", providers });
    advertise(h, claude);
    openModelPicker(h, [grok, fast, claude]);
    const original = ["Pinned", "Sonnet", "Grok", "Grok Build", "Grok Fast", "Claude", "Sonnet"];
    const pinned = ["Pinned", "Sonnet", "Grok Fast", "Grok", "Grok Build", "Grok Fast", "Claude", "Sonnet"];
    const catalogPin = () => h.doc.querySelector<HTMLButtonElement>('.model-picker-option:not([data-pinned]) [data-model-pin="grok:grok-fast"]')!;
    const picker = $(h.doc, "gear-popover");
    const list = h.doc.querySelector<HTMLElement>(".model-picker-list")!;
    const pin = pinButton(h.doc, fast);
    const outline = pin.innerHTML;
    pin.focus();
    list.scrollTop = 41;
    h.posted.length = 0;
    click(h.window, pin);
    expect(pin.getAttribute("aria-pressed")).toBe("true");
    expect(pin.getAttribute("aria-label")).toBe("Unpin Grok Fast");
    expect(pin.title).toBe("Unpin Grok Fast");
    expect(pin.innerHTML).not.toBe(outline);
    expect(h.doc.activeElement).toBe(pin);
    expect(picker.hidden).toBe(false);
    expect(list.scrollTop).toBe(41);
    expect(picker.querySelector(".model-picker-row.active .model-picker-name")?.textContent).toBe("Grok Build");
    expect(items(h.doc)).toEqual(pinned);
    expect(h.posted).toEqual([{ type: "toggleModelPin", provider: "grok", modelId: "grok-fast", pinned: true }]);

    advertise(h, claude); // The host refused the first request.
    expect(items(h.doc)).toEqual(original);
    expect(catalogPin()).toBe(pin);
    expect(pin.innerHTML).toBe(outline);
    expect(pin.getAttribute("aria-pressed")).toBe("false");
    expect(pin.getAttribute("aria-label")).toBe("Pin Grok Fast");
    expect(h.doc.activeElement).toBe(pin);
    expect(list.scrollTop).toBe(41);
    click(h.window, pin);
    advertise(h, claude, fast);
    expect(items(h.doc)).toEqual(pinned);
    expect(catalogPin()).toBe(pin);
    expect(h.doc.activeElement).toBe(pin);
    dispatch(h.window, { type: "providerState", providers });
    expect(items(h.doc)).toEqual(pinned);
    expect(h.doc.activeElement).toBe(catalogPin());
    click(h.window, pinButton(h.doc, fast).previousElementSibling!); // Preview a model.
    expect(items(h.doc)).toEqual(pinned);
    expect(pinButton(h.doc, fast).getAttribute("aria-pressed")).toBe("true");

    expect(h.doc.querySelectorAll(".model-picker-row.active")).toHaveLength(2);
    const chip = $(h.doc, "gear-btn");
    click(h.window, chip);
    pickerPage(h.window, h.doc, "more");
    expect(items(h.doc)).toEqual(pinned);
    h.posted.length = 0;
    pinButton(h.doc, fast).focus();
    click(h.window, pinButton(h.doc, fast));
    // The Pinned section keeps focus: the row now in the unpinned row's place.
    expect(h.doc.activeElement).toBe(pinButton(h.doc, claude));
    expect(h.doc.activeElement?.closest("[data-pinned]")).toBeTruthy();
    expect(pinButton(h.doc, fast).getAttribute("aria-pressed")).toBe("false");
    expect(items(h.doc)).toEqual(original);
    expect(h.posted).toEqual([{ type: "toggleModelPin", provider: "grok", modelId: "grok-fast", pinned: false }]);
    await h.window.happyDOM.close();
  });

  it("unpins several models from the Pinned section without scrolling to the catalog", async () => {
    const h = bootWebview({ remote: true });
    dispatch(h.window, { type: "providerState", providers });
    advertise(h, grok, fast, claude);
    openModelPicker(h, [grok, fast, claude]);
    const pinnedPin = (model: typeof grok) =>
      h.doc.querySelector<HTMLButtonElement>(`.model-picker-option[data-pinned] [data-model-pin="${model.provider}:${model.modelId}"]`);
    const scrolled: string[] = [];
    const original = h.window.HTMLElement.prototype.scrollIntoView;
    h.window.HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
      scrolled.push(this.closest(".model-picker-option")?.hasAttribute("data-pinned") ? "pinned" : "catalog");
    };
    try {
      pinnedPin(grok)!.focus();
      click(h.window, pinnedPin(grok)!);
      expect(h.doc.activeElement).toBe(pinnedPin(fast)); // the next pinned row took its place
      click(h.window, pinnedPin(fast)!);
      expect(h.doc.activeElement).toBe(pinnedPin(claude));
      click(h.window, pinnedPin(claude)!); // the last pin: nothing pinned is left
      expect(h.doc.querySelector("[data-pinned]")).toBeNull();
      expect(h.doc.activeElement).toBe(pinButton(h.doc, claude));
      expect(scrolled).toEqual([]);
      expect(h.posted.filter(m => m.type === "toggleModelPin").map(m => `${m.modelId}:${m.pinned}`))
        .toEqual(["grok-build:false", "grok-fast:false", "sonnet:false"]);
    } finally {
      h.window.HTMLElement.prototype.scrollIntoView = original;
      await h.window.happyDOM.close();
    }
  });

  it("keeps identical model ids from different providers distinct", async () => {
    const h = bootWebview();
    const other = { ...claude, modelId: grok.modelId };
    dispatch(h.window, { type: "providerState", providers });
    advertise(h, other);
    openModelPicker(h, [grok, other]);
    expect(items(h.doc)).toEqual(["Pinned", "Sonnet", "Grok", "Grok Build", "Claude", "Sonnet"]);
    expect(h.doc.querySelectorAll(".model-picker-row.active")).toHaveLength(1);
    click(h.window, pinButton(h.doc, grok));
    expect(items(h.doc)).toEqual(["Pinned", "Sonnet", "Grok Build", "Grok", "Grok Build", "Claude", "Sonnet"]);
    expect(h.doc.querySelectorAll(".model-picker-row.active")).toHaveLength(2);
    advertise(h, grok, other);
    expect(items(h.doc)).toEqual(["Pinned", "Grok Build", "Sonnet", "Grok", "Grok Build", "Claude", "Sonnet"]);
    await h.window.happyDOM.close();
  });

  it("shows no pin controls before the first modelPins frame, and enables them on an empty frame", async () => {
    const h = bootWebview({ remote: true });
    openModelPicker(h, [grok, fast]);
    expect(items(h.doc)).toEqual(["Grok Build", "Grok Fast"]);
    expect(h.doc.querySelector(".model-picker-pin")).toBeNull();
    advertise(h);
    expect(pinButton(h.doc, grok).getAttribute("aria-pressed")).toBe("false");
    expect(items(h.doc)).toEqual(["Grok Build", "Grok Fast"]);
    await h.window.happyDOM.close();
  });

  // The host drops a disconnected agent's models; a signed-out one keeps sending them.
  it.each([
    ["disconnected", { connected: false }, [grok, fast]],
    ["signed-out", { connected: true, needsLogin: true }, [grok, fast, claude]],
  ])("keeps a %s agent's pin for when its models come back", async (_state, claudeState, sent) => {
    const h = bootWebview();
    dispatch(h.window, { type: "providerState", providers: [providers[0], { id: "claude", ...claudeState }] });
    advertise(h, claude);
    openModelPicker(h, sent);
    expect(h.doc.querySelector(".model-pinned-heading")).toBeNull();
    expect(pinButton(h.doc, claude)).toBeNull();
    expect(items(h.doc)).not.toContain("Sonnet");
    click(h.window, $(h.doc, "gear-btn"));
    dispatch(h.window, { type: "providerState", providers });
    openModelPicker(h, [grok, fast, claude]);
    expect(items(h.doc)).toEqual(["Pinned", "Sonnet", "Grok", "Grok Build", "Grok Fast", "Claude", "Sonnet"]);
    expect(pinButton(h.doc, claude).getAttribute("aria-pressed")).toBe("true");
    await h.window.happyDOM.close();
  });

  it("leaves the pin actionable when model selection is locked", async () => {
    const h = bootWebview();
    advertise(h);
    openModelPicker(h, [grok, fast]);
    dispatch(h.window, { type: "setBusy", value: true });
    const pin = pinButton(h.doc, fast);
    expect((pin.previousElementSibling as HTMLButtonElement).disabled).toBe(true);
    expect(pin.disabled).toBe(false);
    h.posted.length = 0;
    click(h.window, pin);
    expect(h.posted).toEqual([{ type: "toggleModelPin", provider: "grok", modelId: "grok-fast", pinned: true }]);
    await h.window.happyDOM.close();
  });

  it("omits pins from the fallback and implied defaults while keeping real catalog rows", async () => {
    const h = bootWebview();
    advertise(h, grok);
    openModelPicker(h, []);
    expect(items(h.doc)).toEqual(["grok-build"]);
    expect(h.doc.querySelector(".model-picker-pin")).toBeNull();
    click(h.window, $(h.doc, "gear-btn"));
    dispatch(h.window, { type: "providerState", providers });
    openModelPicker(h, [grok, { provider: "claude", name: "Claude default", modelId: "", defaultImplied: true }]);
    expect(items(h.doc)).toEqual(["Pinned", "Grok Build", "Grok", "Grok Build", "Claude", "Claude default"]);
    expect(h.doc.querySelectorAll(".model-picker-pin")).toHaveLength(2);
    await h.window.happyDOM.close();
  });
});

function overflowLabels(window: Window, doc: Document, slotId: string): string[] {
  const overflow = $(doc, slotId).querySelector(".rail-menu-btn");
  expect(overflow, `${slotId} ⋯ menu`).toBeTruthy();
  click(window, overflow!);
  return [...doc.querySelectorAll(".rail-menu-item")].map((el) => (el.textContent || "").trim());
}

describe("New session in the top bar", () => {
  it("keeps New session next to History; overflow keeps Delete and Continue", () => {
    const h = bootWebview();
    dispatch(h.window, { type: "sessionName", sessionId: "s1", name: "Live", cwd: "/w" });
    const newBtn = $(h.doc, "new-btn") as HTMLButtonElement;
    expect(newBtn.hidden).toBe(false);
    expect(newBtn.title).toBe("New session");

    const labels = overflowLabels(h.window, h.doc, "session-head-actions");
    expect(labels.some((t) => /New session/.test(t))).toBe(false);
    expect(labels.some((t) => /Continue in a new chat/.test(t))).toBe(true);
    expect(labels.some((t) => t === "Delete")).toBe(true);
  });

  it("injects New session beside Session history on a remote header and leaves it out of ⋯", () => {
    const h = bootWebview({
      remote: true,
      beforeScripts: (window) => {
        const head = window.document.getElementById("session-head")!;
        const history = window.document.createElement("button");
        history.id = "session-history";
        head.appendChild(history);
      },
    });
    dispatch(h.window, { type: "sessionName", sessionId: "s1", name: "Live", cwd: "/w" });
    const history = $(h.doc, "session-history");
    const sessionNew = $(h.doc, "session-new");
    expect(sessionNew).toBeTruthy();
    expect(sessionNew.hidden).toBe(false);
    expect(sessionNew.previousElementSibling).toBe(history);
    expect(sessionNew.getAttribute("aria-label")).toBe("New session");

    const labels = overflowLabels(h.window, h.doc, "session-head-actions");
    expect(labels.some((t) => /New session/.test(t))).toBe(false);
    expect(labels.some((t) => /Continue in a new chat/.test(t))).toBe(true);
    expect(labels.some((t) => t === "Delete")).toBe(true);
  });

  it("keeps VS Code New on the top bar; overflow stays Continue and Export", () => {
    const h = bootWebview({ vscode: true });
    dispatch(h.window, { type: "sessionName", sessionId: "s1", name: "Live", cwd: "/w" });
    const newBtn = $(h.doc, "new-btn") as HTMLButtonElement;
    expect(newBtn.hidden).toBe(false);
    expect(newBtn.title).toBe("New session");

    const labels = overflowLabels(h.window, h.doc, "vscode-session-actions");
    expect(labels).toEqual([
      "Continue in a new chat",
      "Export conversation as Markdown",
      "Find in conversation",
    ]);
  });

  it("does not hide the command: top-bar New still posts newSession", () => {
    const h = bootWebview();
    click(h.window, $(h.doc, "new-btn"));
    expect(h.posted.some((m) => m.type === "newSession")).toBe(true);
  });

  it("drops the includeNew overflow hook so the duplicate cannot come back quietly", () => {
    const src = readFileSync(fileURLToPath(new URL("../media/chat.js", import.meta.url)), "utf8");
    const pkg = readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8");
    expect(src).not.toMatch(/includeNew/);
    expect(src).toContain("beginNewSession");
    expect(pkg).toContain('"command": "grok.newSession"');
  });
});

describe("context popover width", () => {
  it("caps the shared popover at 350px in CSS", () => {
    const css = readFileSync(fileURLToPath(new URL("../media/chat.css", import.meta.url)), "utf8");
    expect(css).toMatch(/#context-popover\s*\{[^}]*max-width:\s*min\(350px, var\(--context-panel-width/);
  });
});
