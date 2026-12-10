import { describe, expect, it } from "vitest";
import { bootWebview, click, dispatch, type Harness, type Posted } from "./webview-harness";

const offer = { worktreesEnabled: false, worktreesAvailable: true };
const initial = {
  type: "initialState", appPurpose: "coding", chatSetup: offer, capabilities: {},
  showThinking: false, expandCommandOutputs: false, expandDiffCard: false,
};
const card = (h: Harness) => h.doc.getElementById("chat-setup");
const detail = (h: Harness) => card(h)!.querySelector<HTMLFieldSetElement>(".chat-setup-detail")!;
const radio = (h: Harness, value: string) => card(h)!.querySelector<HTMLInputElement>(`input[value="${value}"]`)!;
const submit = (h: Harness) => click(h.window, card(h)!.querySelector("button")!);
const answer = (h: Harness) => h.posted.find((m) => m.type === "completeChatSetup");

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
    expect(radio(h, "coding").checked).toBe(true);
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

  it("shows a returning Knowledge work user's purpose, and hides detail when they choose it again", () => {
    const h = bootWebview();
    connected(h, { appPurpose: "knowledge", showThinking: true, expandCommandOutputs: true, expandDiffCard: true });
    expect(radio(h, "knowledge").checked).toBe(true);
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
    connected(h, { showThinking: true, expandCommandOutputs: true, expandDiffCard: true });
    expect(radio(h, "summary").checked).toBe(true);
    expect(radio(h, "worktrees").disabled).toBe(true);
    radio(h, "everything").click();
    submit(h);
    expect(answer(h)).toMatchObject({ purpose: "coding", detail: "everything", detailChanged: true });
    expect(h.window.localStorage.getItem("grok.remote.expandDiffCard")).toBeNull();
    dispatch(h.window, { type: "chatSetupComplete", expandDiffCard: true });
    expect(h.window.localStorage.getItem("grok.remote.expandDiffCard")).toBe("true");
    expect(h.posted.some((m) => m.type === "setExpandDiffCard")).toBe(false);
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
