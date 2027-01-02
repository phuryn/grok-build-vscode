import { describe, expect, it } from "vitest";
import { chatSetupChanges, type ChatSetupAnswer } from "../src/chat-setup";
import { bootWebview, click, dispatch, type Harness, type Posted } from "./webview-harness";

const offer = { worktreesEnabled: false, worktreesAvailable: true };
const requiredOffer = { ...offer, required: true, reportActivity: true };
const reassurance = "Not sure? Don't worry, you can change this anytime in Settings.";
const remotePrefs = { capabilities: { remoteChatDetailSettings: true }, worktreesEnabled: false };
const initial = {
  type: "initialState", appPurpose: "coding", chatSetup: offer, capabilities: {},
  showThinking: false, expandCommandOutputs: false, expandDiffCard: false,
};
const card = (h: Harness) => h.doc.getElementById("chat-setup");
const purpose = (h: Harness) => card(h)!.querySelector<HTMLFieldSetElement>(".chat-setup-purpose")!;
const detail = (h: Harness) => card(h)!.querySelector<HTMLFieldSetElement>(".chat-setup-detail")!;
const reassuranceLine = (h: Harness) => card(h)!.querySelector<HTMLElement>(".chat-setup-footer .question-option-desc")!;
const radio = (h: Harness, value: string) => card(h)!.querySelector<HTMLInputElement>(`input[value="${value}"]`)!;
const action = (h: Harness) => card(h)!.querySelector<HTMLButtonElement>(".chat-setup-action")!;
const submit = (h: Harness) => action(h).click();
const back = (h: Harness) => card(h)!.querySelector<HTMLButtonElement>(".chat-setup-back")!.click();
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

function chooseWhere(h: Harness, name: string) {
  const where = h.doc.querySelector<HTMLButtonElement>("#where-btn")!;
  expect(where.hidden).toBe(false);
  click(h.window, where);
  const choice = [...h.doc.querySelectorAll("#where-popover button")].find(el =>
    el.querySelector(".where-item-label")?.textContent === name);
  expect(choice).toBeTruthy();
  click(h.window, choice!);
  expect(where.textContent).toBe(name);
}

describe("first-chat setup", () => {
  it("waits for a connected agent, replaces the tip, keeps the version line and brings back the tip on Done", () => {
    const h = bootWebview({ vscode: true, ready: false });
    dispatch(h.window, initial);
    expect(card(h)).toBeNull();
    connected(h, { showThinking: true });
    expect(card(h)!.querySelector('input[name="chat-setup-purpose"]:checked')).toBeNull();
    expect(detail(h).hidden).toBe(true);
    expect(action(h).disabled).toBe(true);
    expect(action(h).textContent).toBe("Next");
    expect(reassuranceLine(h).textContent).toBe(reassurance);
    expect(reassuranceLine(h).closest("[hidden]")).toBeNull();
    submit(h);
    expect(answer(h)).toBeUndefined();
    radio(h, "coding").click();
    expect(action(h).disabled).toBe(false);
    expect(detail(h).hidden).toBe(true);
    submit(h);
    expect(radio(h, "summary").checked).toBe(true);
    expect(detail(h).hidden).toBe(false);
    expect(action(h).textContent).toBe("Done");
    expect(reassuranceLine(h).textContent).toBe(reassurance);
    expect(reassuranceLine(h).closest("[hidden]")).toBeNull();
    expect(card(h)!.querySelectorAll(".chat-setup-preview")).toHaveLength(1);
    expect(card(h)!.querySelectorAll(".chat-setup-preview .tool-diff-region")).toHaveLength(1);
    expect(h.doc.getElementById("welcome-tip")).toBeNull();
    expect(h.doc.getElementById("welcome-version")!.textContent).toBe("Connected · v1.0.5");
    submit(h);
    expect(answer(h)).toMatchObject({
      reason: "done", purpose: "coding", detail: "summary", purposeChanged: false, detailChanged: false,
    });
    expect(card(h)).toBeNull();
    expect(h.doc.getElementById("welcome-tip")).toBeTruthy();
    expect(h.doc.activeElement).toBe(h.doc.getElementById("input"));
  });

  it.each([false, true])("shows the chosen detail example below both radios, including after Back (remote: %s)", (remote) => {
    const h = bootWebview({ remote });
    connected(h, { ...remotePrefs, chatSetup: requiredOffer });
    radio(h, "coding").click();
    submit(h);
    const preview = detail(h).querySelector(".question-options + .chat-setup-preview");
    expect(preview).toBeTruthy();
    expect(detail(h).querySelector(".question-option .chat-setup-preview")).toBeNull();
    const example = () => preview!.querySelectorAll(".chat-setup-sample:not([aria-hidden=true])");
    expect(example()).toHaveLength(1);
    expect(example()[0].querySelector(".turn-diff-summary.expanded")).toBeNull();
    radio(h, "everything").click();
    expect(example()).toHaveLength(1);
    expect(example()[0].querySelector(".turn-diff-summary.expanded")).toBeTruthy();
    expect(example()[0].querySelector(".tool-diff-region")).toBeTruthy();
    back(h);
    submit(h);
    expect(example()[0].querySelector(".turn-diff-summary.expanded")).toBeTruthy();
    radio(h, "summary").click();
    expect(example()[0].querySelector(".tool-diff-region")).toBeNull();
  });

  it.each(["desktop", "remote", "vscode", "legacy"])("respects a later explicit Where on first send (%s)", (surface) => {
    const remote = surface === "remote" || surface === "legacy";
    const h = bootWebview({ remote, vscode: surface === "vscode", beforeScripts(window) {
      (window as any).grokDesktopShell = surface === "desktop";
    } });
    connected(h, {
      ...(surface === "legacy" ? {} : { ...remotePrefs, worktreesEnabled: true }),
      chatSetup: { ...requiredOffer, worktreesEnabled: true },
    });
    dispatch(h.window, { type: "sessionName", sessionId: "empty", name: "New session", cwd: "/project" });
    dispatch(h.window, { type: "desktopWorktreeState", state: "options", sessionId: "empty", remoteOptions: remote,
      canChoose: true, canContinue: false, where: "project", managed: false });
    radio(h, "coding").click();
    submit(h);
    radio(h, "everything").click();
    chooseWhere(h, "New worktree");
    if (surface === "desktop") dispatch(h.window, { type: "voiceSubmit", text: "Write a test." });
    else {
      h.doc.querySelector<HTMLTextAreaElement>("#input")!.value = "Write a test.";
      click(h.window, h.doc.getElementById("send-btn")!);
    }
    expect(prompts(h)).toEqual([
      expect.objectContaining({ type: "desktopWorktree", action: "where", where: "worktree" }),
      expect.objectContaining({ type: "completeChatSetup", purpose: "coding", detail: "everything", detailChanged: true }),
      expect.objectContaining({ type: "desktopWorktree", action: "send", text: "Write a test.", sessionId: "empty" }),
    ]);
    // Both old and new hosts wait for setup, then refuse a worktree send if disabled.
    const changes = chatSetupChanges(answer(h) as unknown as ChatSetupAnswer, {
      appPurpose: "coding", worktreesEnabled: true, showThinking: false, expandCommandOutputs: false, expandDiffCard: false,
    }, { worktrees: true, local: !remote });
    expect(changes.some(msg => msg.type === "setManagedWorktrees")).toBe(false);
    if (surface !== "legacy") expect(changes).toContainEqual({ type: "setShowThinking", value: true });
  });

  it.each([true, false])("Coding supersedes an earlier worktree location (explicit: %s)", (explicit) => {
    const h = bootWebview();
    connected(h, { ...remotePrefs, worktreesEnabled: true, chatSetup: { ...requiredOffer, worktreesEnabled: true } });
    dispatch(h.window, { type: "sessionName", sessionId: "empty", name: "New session", cwd: "/project" });
    dispatch(h.window, { type: "desktopWorktreeState", state: "options", sessionId: "empty",
      canChoose: true, canContinue: false, where: explicit ? "project" : "worktree", managed: false });
    if (explicit) chooseWhere(h, "New worktree");
    radio(h, "coding").click();
    h.doc.querySelector<HTMLTextAreaElement>("#input")!.value = "Write a test.";
    click(h.window, h.doc.getElementById("send-btn")!);
    expect(answer(h)).toMatchObject({ purpose: "coding", purposeChanged: true });
    expect(prompts(h).at(-1)).toMatchObject({ type: "send", text: "Write a test." });
  });

  it("uses a later Project folder pick when setup keeps worktrees enabled", () => {
    const h = bootWebview();
    connected(h, { ...remotePrefs, worktreesEnabled: true, chatSetup: { ...requiredOffer, worktreesEnabled: true } });
    dispatch(h.window, { type: "sessionName", sessionId: "empty", name: "New session", cwd: "/project" });
    dispatch(h.window, { type: "desktopWorktreeState", state: "options", sessionId: "empty",
      canChoose: true, canContinue: false, where: "worktree", managed: false });
    radio(h, "worktrees").click();
    chooseWhere(h, "Project folder");
    h.doc.querySelector<HTMLTextAreaElement>("#input")!.value = "Write a test.";
    click(h.window, h.doc.getElementById("send-btn")!);
    expect(answer(h)).toMatchObject({ purpose: "worktrees", purposeChanged: false });
    expect(prompts(h).at(-1)).toMatchObject({ type: "send", text: "Write a test." });
  });

  it("starts unselected for a Knowledge work user and hides detail when they choose Knowledge work", () => {
    const h = bootWebview();
    connected(h, { appPurpose: "knowledge", showThinking: true, expandCommandOutputs: true, expandDiffCard: true });
    expect(radio(h, "knowledge").checked).toBe(false);
    expect(detail(h).hidden).toBe(true);
    radio(h, "coding").click();
    submit(h);
    expect(detail(h).hidden).toBe(false);
    expect(radio(h, "everything").checked).toBe(true);
    radio(h, "summary").click();
    back(h);
    radio(h, "knowledge").click();
    expect(detail(h).hidden).toBe(true);
    expect(purpose(h).hidden).toBe(false);
    expect(purpose(h).querySelector("legend")!.textContent).toBe("Step 1 of 1: How will you use AFK Pilot?");
    expect(action(h).textContent).toBe("Done");
    submit(h);
    expect(answer(h)).toMatchObject({
      reason: "done", purpose: "knowledge", detail: undefined, purposeChanged: false, detailChanged: false,
    });
  });

  it("shows one step at a time and restores the selected purpose and detail across Back and Next", () => {
    const h = bootWebview({ remote: true });
    connected(h, { ...remotePrefs, chatSetup: requiredOffer });
    const purposeTitle = purpose(h).querySelector("legend")!;
    const detailTitle = detail(h).querySelector("legend")!;
    expect(purposeTitle.textContent).toBe("Step 1 of 2: How will you use AFK Pilot?");
    expect(purpose(h).hidden).toBe(false);
    expect(detail(h).hidden).toBe(true);
    expect([...purpose(h).querySelectorAll(".question-option input")].map((input) => (input as HTMLInputElement).value))
      .toEqual(["knowledge", "coding", "worktrees"]);
    expect(purpose(h).querySelector("#chat-setup-required")?.textContent).toBe("Choose a purpose before sending.");

    radio(h, "coding").focus();
    radio(h, "coding").click();
    expect(purposeTitle.textContent).toBe("Step 1 of 2: How will you use AFK Pilot?");
    submit(h);
    expect(purpose(h).hidden).toBe(true);
    expect(detail(h).hidden).toBe(false);
    expect(detailTitle.textContent).toBe("Step 2 of 2: How much detail?");
    expect(h.doc.activeElement).toBe(detailTitle);
    expect(radio(h, "summary").checked).toBe(true);
    radio(h, "everything").click();
    back(h);
    expect(radio(h, "coding").checked).toBe(true);
    expect(h.doc.activeElement).toBe(radio(h, "coding"));
    expect(purpose(h).hidden).toBe(false);
    expect(detail(h).hidden).toBe(true);
    expect(purposeTitle.textContent).toBe("Step 1 of 2: How will you use AFK Pilot?");
    submit(h);
    expect(radio(h, "everything").checked).toBe(true);
    expect(activity(h)).toEqual(["shown"]);
    expect(prompts(h)).toEqual([]);
    submit(h);
    expect(answer(h)).toMatchObject({ reason: "done", purpose: "coding", detail: "everything" });
    expect(h.doc.activeElement).not.toBe(h.doc.getElementById("input"));
  });

  it("keeps arrow-driven radio selection on step 1 even when it produces a click and change", () => {
    const h = bootWebview();
    connected(h, { chatSetup: requiredOffer });
    const title = purpose(h).querySelector("legend")!;
    radio(h, "knowledge").focus();
    radio(h, "knowledge").click();
    expect(title.textContent).toBe("Step 1 of 1: How will you use AFK Pilot?");
    expect(h.doc.activeElement).toBe(radio(h, "knowledge"));
    for (const [from, to] of [["knowledge", "coding"], ["coding", "worktrees"], ["worktrees", "knowledge"]]) {
      radio(h, from).focus();
      radio(h, from).dispatchEvent(new h.window.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
      // Happy DOM does not implement native arrow navigation. Replay the radio activation it causes.
      radio(h, to).focus();
      radio(h, to).click();
      expect(radio(h, to).checked).toBe(true);
      expect(h.doc.activeElement).toBe(radio(h, to));
      expect(purpose(h).hidden).toBe(false);
      expect(detail(h).hidden).toBe(true);
      expect(purpose(h).getAttribute("aria-label")).toBe("How will you use AFK Pilot?");
      expect(card(h)!.getAttribute("aria-label")).toBe("How will you use AFK Pilot?");
      expect(title.textContent).toBe(`Step 1 of ${to === "knowledge" ? 1 : 2}: How will you use AFK Pilot?`);
      expect(action(h).textContent).toBe(to === "knowledge" ? "Done" : "Next");
    }
    expect(activity(h)).toEqual(["shown"]);
    expect(prompts(h)).toEqual([]);
  });

  it("dismisses setup on an unchosen send to a 4.17.33 host with a backwards-compatible, unchanged answer", () => {
    const h = bootWebview({ remote: true });
    connected(h, { extVersion: "4.17.33", showThinking: true });
    expect(purpose(h).querySelector("#chat-setup-required")).toBeNull();
    const input = h.doc.getElementById("input") as HTMLTextAreaElement;
    input.value = "Hello";
    click(h.window, h.doc.getElementById("send-btn")!);
    expect(h.posted.filter((m) => m.type === "send" || m.type === "completeChatSetup")).toEqual([
      { type: "completeChatSetup", reason: "sent", purpose: "coding", detail: "summary", purposeChanged: false, detailChanged: false, skipped: true },
      expect.objectContaining({ type: "send", text: "Hello" }),
    ]);
    expect(card(h)).toBeNull();
    expect(activity(h)).toEqual([]);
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
    submit(h);
    expect(detail(h).hidden).toBe(false);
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
    connected(h, { chatSetup: requiredOffer, capabilities: { composerDraftSession: true, composerDraftSessionBound: true } });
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
    const draftId = h.posted.findLast(msg => msg.type === "newSession")?.draftId;
    dispatch(h.window, { type: "session", sessionId: "next", provider: "grok", models: [] });
    dispatch(h.window, { type: "setBusy", value: false });
    expect(card(h)).toBeTruthy();
    expect(h.doc.querySelector<HTMLButtonElement>("#send-btn")!.disabled).toBe(true);
    dispatch(h.window, { type: "sessionName", sessionId: "next", name: "New session", cwd: "/work/repo" });
    dispatch(h.window, { type: "sessions", activeId: "next", entries: [{ id: "next", cwd: "/work/repo", displayName: "New session" }], dots: {} });
    dispatch(h.window, { type: "composerDraftSession", sessionId: "next", draftId });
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
    connected(h, { chatSetup: requiredOffer });
    radio(h, "worktrees").click();
    submit(h);
    expect(purpose(h).hidden).toBe(true);
    expect(detail(h).hidden).toBe(false);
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

  it("saves Knowledge work and sends from step 1 on a required offer", () => {
    const h = bootWebview();
    connected(h, { chatSetup: requiredOffer });
    radio(h, "knowledge").click();
    expect(detail(h).hidden).toBe(true);
    (h.doc.getElementById("input") as HTMLTextAreaElement).value = "Summarize these notes.";
    click(h.window, h.doc.getElementById("send-btn")!);
    expect(prompts(h)).toEqual([
      { type: "completeChatSetup", reason: "sent", purpose: "knowledge", detail: undefined, purposeChanged: true, detailChanged: false },
      { type: "send", text: "Summarize these notes." },
    ]);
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
    submit(h);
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
    submit(h);
    radio(h, "everything").click();
    submit(h);
    expect(answer(h)).toMatchObject({ purpose: "coding", detail: "everything", detailChanged: true });
  });

  it("opens step 2 for already-enabled worktrees on a 4.17.33 host", () => {
    const h = bootWebview({ remote: true });
    connected(h, { extVersion: "4.17.33", chatSetup: { worktreesAvailable: true, worktreesEnabled: true } });
    radio(h, "worktrees").click();
    submit(h);
    expect(detail(h).hidden).toBe(false);
    expect(detail(h).textContent).toContain("Show the list of changed files.");
    submit(h);
    expect(answer(h)).toMatchObject({ purpose: "worktrees", purposeChanged: false });
    expect(answer(h)).not.toHaveProperty("applyHostPreferences");
    expect(activity(h)).toEqual([]);
  });

  it("compares a worktree choice with the live switch value", () => {
    const h = bootWebview({ remote: true });
    connected(h, { ...remotePrefs, worktreesEnabled: true, chatSetup: { ...offer, worktreesEnabled: true } });
    dispatch(h.window, { type: "worktreesEnabled", value: false });
    radio(h, "worktrees").click();
    submit(h);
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
