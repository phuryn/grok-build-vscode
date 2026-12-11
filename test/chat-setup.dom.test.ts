import { describe, expect, it } from "vitest";
import { bootWebview, click, dispatch, type Harness, type Posted } from "./webview-harness";

const offer = { worktreesEnabled: false, worktreesAvailable: true };
const requiredOffer = { ...offer, required: true, reportActivity: true };
const remotePrefs = { capabilities: { remoteChatDetailSettings: true }, worktreesEnabled: false };
const initial = {
  type: "initialState", appPurpose: "coding", chatSetup: offer, capabilities: {},
  showThinking: false, expandCommandOutputs: false, expandDiffCard: false,
};
const card = (h: Harness) => h.doc.getElementById("chat-setup");
const detail = (h: Harness) => card(h)!.querySelector<HTMLFieldSetElement>(".chat-setup-detail")!;
const radio = (h: Harness, value: string) => card(h)!.querySelector<HTMLInputElement>(`input[value="${value}"]`)!;
const submit = (h: Harness) => click(h.window, card(h)!.querySelector("button")!);
const answer = (h: Harness) => h.posted.find((m) => m.type === "completeChatSetup");
const activity = (h: Harness) => h.posted.filter((m) => m.type === "chatSetupActivity").map((m) => m.activity);
const prompts = (h: Harness) => h.posted.filter((m) => ["send", "completeChatSetup", "desktopWorktree", "queueSend"].includes(m.type));

function connected(h: Harness, seed: Partial<Posted> = {}) {
  dispatch(h.window, { ...initial, ...seed });
  dispatch(h.window, { type: "providerState", providers: [{ id: "grok", connected: true }] });
  dispatch(h.window, { type: "initialized", info: { provider: "grok", version: "1.0.5" } });
  dispatch(h.window, { type: "session", sessionId: "empty", provider: "grok", models: [] });
  dispatch(h.window, { type: "setBusy", value: false });
}

describe("first-chat setup", () => {
  it("waits for a connected agent, replaces the tip, keeps the version line and brings back the tip on Done", () => {
    const h = bootWebview({ vscode: true, ready: false });
    dispatch(h.window, initial);
    expect(card(h)).toBeNull();
    connected(h, { showThinking: true });
    expect(card(h)!.querySelector('input[name="chat-setup-purpose"]:checked')).toBeNull();
    expect(detail(h).hidden).toBe(true);
    expect(card(h)!.querySelector("button")!.disabled).toBe(true);
    expect(card(h)!.querySelector(".chat-setup-footer span")!.textContent).toBe("Change your preferences anytime in Settings.");
    submit(h);
    expect(answer(h)).toBeUndefined();
    radio(h, "coding").click();
    expect(card(h)!.querySelector("button")!.disabled).toBe(false);
    expect(radio(h, "summary").checked).toBe(true);
    expect(detail(h).hidden).toBe(false);
    expect(card(h)!.querySelectorAll(".chat-setup-preview")).toHaveLength(2);
    expect(card(h)!.querySelectorAll(".chat-setup-preview .tool-diff-region")).toHaveLength(1);
    expect(h.doc.getElementById("welcome-tip")).toBeNull();
    expect(h.doc.getElementById("welcome-version")!.textContent).toBe("Connected · v1.0.5");
    submit(h);
    expect(answer(h)).toMatchObject({
      reason: "done", purpose: "coding", detail: "summary", purposeChanged: false, detailChanged: false,
    });
    expect(card(h)).toBeNull();
    expect(h.doc.getElementById("welcome-tip")).toBeTruthy();
  });

  it("starts unselected for a Knowledge work user and hides detail when they choose Knowledge work", () => {
    const h = bootWebview();
    connected(h, { appPurpose: "knowledge", showThinking: true, expandCommandOutputs: true, expandDiffCard: true });
    expect(radio(h, "knowledge").checked).toBe(false);
    expect(detail(h).hidden).toBe(true);
    radio(h, "coding").click();
    expect(detail(h).hidden).toBe(false);
    expect(radio(h, "everything").checked).toBe(true);
    radio(h, "summary").click();
    radio(h, "knowledge").click();
    expect(detail(h).hidden).toBe(true);
    submit(h);
    expect(answer(h)).toMatchObject({
      reason: "done", purpose: "knowledge", detail: undefined, purposeChanged: false, detailChanged: false,
    });
  });

  it("dismisses setup on an unchosen send with a backwards-compatible, unchanged answer", () => {
    const h = bootWebview({ remote: true });
    connected(h, { showThinking: true });
    const input = h.doc.getElementById("input") as HTMLTextAreaElement;
    input.value = "Hello";
    click(h.window, h.doc.getElementById("send-btn")!);
    expect(h.posted.filter((m) => m.type === "send" || m.type === "completeChatSetup")).toEqual([
      { type: "completeChatSetup", reason: "sent", purpose: "coding", detail: "summary", purposeChanged: false, detailChanged: false, skipped: true },
      expect.objectContaining({ type: "send", text: "Hello" }),
    ]);
    expect(card(h)).toBeNull();
  });

  it.each(["Send", "Enter", "voiceSubmit", "voiceTranscript"] as const)("holds %s with the draft intact until a purpose is picked", (way) => {
    const h = bootWebview({ remote: way === "voiceTranscript" });
    connected(h, { ...remotePrefs, chatSetup: requiredOffer });
    const input = h.doc.getElementById("input") as HTMLTextAreaElement;
    const send = h.doc.getElementById("send-btn")!;
    const text = "Keep this draft.";
    const trySend = () => {
      if (way === "voiceSubmit" || way === "voiceTranscript") dispatch(h.window, { type: way, text, send: true });
      else {
        input.value = text;
        input.dispatchEvent(new h.window.Event("input", { bubbles: true }));
        if (way === "Send") click(h.window, send);
        else input.dispatchEvent(new h.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      }
    };
    expect(card(h)!.querySelector("#chat-setup-required")?.textContent).toBe("Choose a purpose before sending.");
    expect(radio(h, "coding").checked).toBe(false);
    expect(radio(h, "summary").checked).toBe(true);
    expect(card(h)!.querySelector("#chat-setup-coding")?.textContent).toBe("Coding (Recommended)");
    expect(card(h)!.querySelector("#chat-setup-summary")?.textContent).toBe("Summary (Recommended)");
    trySend();
    expect(input.value).toBe(text);
    click(h.window, send);
    expect(input.value).toBe(text);
    expect(prompts(h)).toEqual([]);
    expect(activity(h)).toEqual(["shown", "send_held"]);

    radio(h, "coding").click();
    expect(prompts(h)).toEqual([]);
    click(h.window, send);
    expect(prompts(h)).toEqual([
      { type: "completeChatSetup", reason: "sent", purpose: "coding", detail: "summary",
        purposeChanged: false, detailChanged: false, ...(way === "voiceTranscript" ? { applyHostPreferences: true } : {}) },
      expect.objectContaining({ type: "send", text }),
    ]);
    expect(input.value).toBe("");
  });

  it("reports a repeat only for a different empty chat and re-arms without fresh capabilities", () => {
    const h = bootWebview();
    connected(h, { chatSetup: requiredOffer });
    const input = h.doc.getElementById("input") as HTMLTextAreaElement;
    const attempt = () => {
      input.value = "Keep this";
      click(h.window, h.doc.getElementById("send-btn")!);
    };
    attempt();
    dispatch(h.window, { type: "historyReplay", active: true });
    dispatch(h.window, { type: "historyReplay", active: false });
    expect(card(h)).toBeTruthy();
    attempt();
    expect(activity(h)).toEqual(["shown", "send_held"]);
    click(h.window, h.doc.getElementById("new-btn")!);
    dispatch(h.window, { type: "session", sessionId: "next", provider: "grok", models: [] });
    dispatch(h.window, { type: "setBusy", value: false });
    expect(card(h)).toBeTruthy();
    attempt();
    expect(activity(h)).toEqual(["shown", "send_held", "shown", "send_held"]);
    radio(h, "knowledge").click();
    submit(h);
    dispatch(h.window, { type: "clearMessages" });
    dispatch(h.window, { type: "session", sessionId: "third", provider: "grok", models: [] });
    expect(card(h)).toBeNull();
    expect(activity(h)).toHaveLength(4);
  });

  it("keeps an existing installation skippable when the host can report card activity", () => {
    const h = bootWebview();
    connected(h, { chatSetup: { ...offer, reportActivity: true } });
    expect(card(h)!.querySelector("#chat-setup-required")).toBeNull();
    (h.doc.getElementById("input") as HTMLTextAreaElement).value = "Hello";
    click(h.window, h.doc.getElementById("send-btn")!);
    expect(prompts(h)).toEqual([
      expect.objectContaining({ type: "completeChatSetup", skipped: true }),
      expect.objectContaining({ type: "send", text: "Hello" }),
    ]);
    expect(activity(h)).toEqual(["shown"]);
  });

  it("leaves a waiting remote send and the host's queue dispatch alone", () => {
    const h = bootWebview({ remote: true });
    connected(h, { ...remotePrefs, chatSetup: requiredOffer });
    dispatch(h.window, { type: "submitQueuedSend", id: "queued", text: "Queued earlier" });
    expect((h.window as any).__grokSendWaitingMessage("Sent while away", true, [])).toBe(true);
    expect(prompts(h)).toEqual([
      { type: "send", text: "Queued earlier", queuedSendId: "queued" },
      expect.objectContaining({ type: "send", text: "Sent while away" }),
    ]);
    expect(activity(h)).toEqual(["shown"]);
    expect(answer(h)).toBeUndefined();
  });

  it("saves changed purpose and detail on send before posting the prompt", () => {
    const h = bootWebview();
    connected(h);
    radio(h, "worktrees").click();
    radio(h, "everything").click();
    const input = h.doc.getElementById("input") as HTMLTextAreaElement;
    input.value = "Write a test.";
    input.dispatchEvent(new h.window.Event("input", { bubbles: true }));
    click(h.window, h.doc.getElementById("send-btn")!);
    expect(h.posted.filter((m) => m.type === "send" || m.type === "completeChatSetup")).toEqual([
      { type: "completeChatSetup", reason: "sent", purpose: "worktrees", detail: "everything", purposeChanged: true, detailChanged: true },
      { type: "send", text: "Write a test." },
    ]);
    expect(card(h)).toBeNull();
    connected(h);
    expect(card(h)).toBeNull();
  });

  it("dismisses a second open surface on host completion", () => {
    const h = bootWebview({ remote: true });
    connected(h);
    expect(card(h)).toBeTruthy();
    dispatch(h.window, { type: "chatSetupComplete" });
    expect(card(h)).toBeNull();
    expect(answer(h)).toBeUndefined();
  });

  it("keeps a remote silent when the host never offers setup", () => {
    const h = bootWebview({ remote: true });
    connected(h, { chatSetup: undefined, extVersion: "99.99.99" });
    expect(card(h)).toBeNull();
    const input = h.doc.getElementById("input") as HTMLTextAreaElement;
    input.value = "Hello";
    click(h.window, h.doc.getElementById("send-btn")!);
    expect(answer(h)).toBeUndefined();
    expect(h.posted.some((m) => m.type === "send")).toBe(true);
  });

  it("uses the phone's own diff preference and saves it only on a host acknowledgement", () => {
    const h = bootWebview({ remote: true });
    connected(h, { ...remotePrefs, showThinking: true, expandCommandOutputs: true, expandDiffCard: true });
    expect(radio(h, "summary").checked).toBe(true);
    expect(radio(h, "worktrees").disabled).toBe(false);
    radio(h, "worktrees").click();
    expect(detail(h).hidden).toBe(false);
    radio(h, "everything").click();
    submit(h);
    expect(answer(h)).toMatchObject({ purpose: "worktrees", purposeChanged: true, detail: "everything", detailChanged: true });
    expect(h.window.localStorage.getItem("grok.remote.expandDiffCard")).toBeNull();
    dispatch(h.window, { type: "chatSetupComplete", expandDiffCard: true });
    expect(h.window.localStorage.getItem("grok.remote.expandDiffCard")).toBe("true");
    expect(h.posted.some((m) => m.type === "setExpandDiffCard")).toBe(false);
  });

  it.each([
    ["cloud host", { capabilities: remotePrefs.capabilities, chatSetup: { worktreesAvailable: false, worktreesEnabled: true } }],
    ["older host with worktrees off", { extVersion: "99.99.99" }],
  ])("hides the worktrees purpose over a remote connection to %s", (_label, seed) => {
    const h = bootWebview({ remote: true });
    connected(h, seed);
    expect(radio(h, "worktrees")).toBeNull();
    expect(card(h)!.querySelector(".chat-setup-remote-note")).toBeNull();
    radio(h, "coding").click();
    radio(h, "everything").click();
    submit(h);
    expect(answer(h)).toMatchObject({ purpose: "coding", detail: "everything", detailChanged: true });
  });

  it("keeps already-enabled worktrees selectable on an older host", () => {
    const h = bootWebview({ remote: true });
    connected(h, { chatSetup: { worktreesAvailable: true, worktreesEnabled: true } });
    radio(h, "worktrees").click();
    expect(detail(h).textContent).toContain("Show the list of changed files.");
    submit(h);
    expect(answer(h)).toMatchObject({ purpose: "worktrees", purposeChanged: false });
    expect(answer(h)).not.toHaveProperty("applyHostPreferences");
  });

  it("compares a worktree choice with the live switch value", () => {
    const h = bootWebview({ remote: true });
    connected(h, { ...remotePrefs, worktreesEnabled: true, chatSetup: { ...offer, worktreesEnabled: true } });
    dispatch(h.window, { type: "worktreesEnabled", value: false });
    radio(h, "worktrees").click();
    submit(h);
    expect(answer(h)).toMatchObject({ purpose: "worktrees", purposeChanged: true });
  });

  it("stays out of a restored transcript and appears on the next empty chat", () => {
    const h = bootWebview({ ready: false });
    dispatch(h.window, initial);
    dispatch(h.window, { type: "historyReplay", active: true });
    dispatch(h.window, { type: "session", sessionId: "history", provider: "grok", models: [] });
    dispatch(h.window, { type: "userMessage", text: "Old message" });
    dispatch(h.window, { type: "historyReplay", active: false });
    dispatch(h.window, { type: "setBusy", value: false });
    expect(card(h)).toBeNull();
    dispatch(h.window, { type: "clearMessages" });
    dispatch(h.window, { type: "historyReplay", active: true });
    connected(h);
    dispatch(h.window, { type: "historyReplay", active: false });
    expect(card(h)).toBeTruthy();
  });
});
