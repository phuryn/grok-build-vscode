import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { bootWebview, click, dispatch, type Harness, type Posted } from "./webview-harness";

const repos = [{ cwd: "/a", available: true }, { cwd: "/b", available: true }];
const models = [
  { modelId: "sol", name: "Sol", provider: "codex", supportsReasoningEffort: true, reasoningEfforts: ["low", "xhigh"], reasoningEffort: "xhigh" },
  { modelId: "default", name: "Default (Opus 5.5)", provider: "claude" },
  { modelId: "opus", name: "Opus 5.5", provider: "claude" },
];
const session = (sessionId: string, provider: string, currentModelId: string): Posted =>
  ({ type: "session", sessionId, provider, currentModelId, models });
const name = (sessionId: string, cwd: string, hasHistory = false): Posted =>
  ({ type: "sessionName", sessionId, cwd, name: "Conversation", hasHistory });
const idle = { type: "setBusy", value: false };
const clear = { type: "clearMessages" };
const composer = (h: Harness) => [
  h.doc.querySelector("#gear-btn .model-chip-name")?.textContent,
  h.doc.getElementById("gear-btn")?.title.split("\u00b7 ").at(-1),
  (h.doc.getElementById("input") as HTMLTextAreaElement).placeholder,
];

function boot(provider = "codex", model = "sol", timeout?: number) {
  const h = bootWebview({ remote: true, beforeScripts(window) {
    (window as any).__grokRailTransitionTimeoutMs = timeout;
    window.document.body.insertAdjacentHTML("afterbegin", '<aside id="projects-rail"><div id="rail-scroll"></div></aside>');
  } });
  const frame = (msg: Posted) => dispatch(h.window, msg);
  frame({ type: "providerState", providers: [{ id: "codex", connected: true }, { id: "claude", connected: true }] });
  frame({ type: "repos", entries: repos, selectedCwd: "/a", activeCwd: "/a" });
  frame(session("old", provider, model));
  frame({ type: "modeChanged", modeId: "agent" });
  frame(name("old", "/a", true));
  frame(idle);
  const start = () => click(h.window, h.doc.getElementById("session-new") || h.doc.getElementById("new-btn")!);
  const hold = (frames: Posted[]) => {
    const original = composer(h);
    for (const msg of frames) {
      frame(msg);
      expect(composer(h), msg.type).toEqual(original);
    }
  };
  return { ...h, frame, start, hold };
}

it("names New immediately and puts the previous name back on refusal", async () => {
  const h = boot();
  const title = () => h.doc.getElementById("session-head-title")!.textContent;
  expect(title()).toBe("Conversation");
  h.start();
  expect(title()).toBe("New session");
  h.frame({ type: "error", text: "AFK Pilot: newSession failed — Try again." });
  expect(title()).toBe("Conversation");
  await h.window.happyDOM.close();
});

function transcriptDisplay(h: Harness) {
  const style = h.doc.createElement("style");
  style.textContent = readFileSync(new URL("../media/chat.css", import.meta.url), "utf8");
  h.doc.head.appendChild(style);
  return (selector: string) => h.window.getComputedStyle(h.window.document.querySelector(selector)!).display;
}

it("keeps late messages and approvals out of New and returns the live approval on refusal", async () => {
  const h = boot();
  try {
    const display = transcriptDisplay(h);
    h.frame({ type: "initialState", capabilities: { composerDraftSession: true, composerDraftSessionBound: true } });
    h.frame({ type: "userMessage", text: "Earlier prompt" });
    h.start();
    h.frame({ type: "userMessage", text: "Late prompt" });
    h.frame({ type: "permissionRequest", req: { id: 7, toolCall: { toolCallId: "tool", title: "Check changes" },
      options: [{ kind: "allow_once", optionId: "allow", name: "Allow" }] } });
    const approve = h.doc.querySelector(".card.permission button")!;
    expect(display(".msg.user")).toBe("none");
    expect(display(".msg.user + .msg.user")).toBe("none");
    expect(display(".card.permission")).toBe("none");
    (h.window as any).__grokConversationOpenRefused(h.posted.find(msg => msg.type === "newSession"));
    expect(display(".msg.user")).not.toBe("none");
    expect(display(".msg.user + .msg.user")).not.toBe("none");
    expect(display(".card.permission")).not.toBe("none");
    expect(approve.isConnected).toBe(true);
    click(h.window, approve);
    expect(h.posted).toContainEqual({ type: "permissionAnswer", sessionId: "old", requestId: 7, optionId: "allow" });
  } finally { await h.window.happyDOM.close(); }
});

it("locks Auto accept while linked New still targets the old chat", async () => {
  const h = boot("grok", "default");
  try {
    h.frame({ type: "initialState", capabilities: { composerDraftSession: true, composerDraftSessionBound: true } });
    h.frame({ type: "modeChanged", modeId: "agent", modes: ["agent", "yolo"] });
    const auto = () => h.doc.querySelector<HTMLButtonElement>('[data-mode="yolo"]')!;
    h.frame({ type: "openModePopover" });
    const old = auto();
    expect(old.disabled).toBe(false);
    h.start();
    click(h.window, old);
    h.frame({ type: "openModePopover" });
    expect.soft(auto().disabled).toBe(true);
    click(h.window, auto());
    expect(h.posted.filter(m => m.type === "setMode")).toEqual([]);
    (h.window as any).__grokConversationOpenRefused(h.posted.find(m => m.type === "newSession"));
    expect(auto().disabled).toBe(false);
  } finally { await h.window.happyDOM.close(); }
});

it("hides the old continuation and project prompt until New is refused", async () => {
  const h = boot();
  try {
    const display = transcriptDisplay(h);
    h.frame({ ...name("old", "/a", true), continuedIn: { id: "next", title: "Next" } });
    h.frame({ type: "projectPrompt", sessionId: "old", cwd: "/a", label: "Alpha" });
    const strips = ["#session-superseded-banner", ".project-prompt"];
    for (const selector of strips) expect(display(selector)).not.toBe("none");
    h.start();
    for (const selector of strips) expect.soft(display(selector), selector).toBe("none");
    (h.window as any).__grokConversationOpenRefused(h.posted.find(m => m.type === "newSession"));
    for (const selector of strips) expect(display(selector)).not.toBe("none");
  } finally { await h.window.happyDOM.close(); }
});

it("reveals a reused chat's replay, scroll control and Rename on the draft reply", async () => {
  const h = boot();
  try {
    const display = transcriptDisplay(h);
    h.frame({ type: "initialState", capabilities: { composerDraftSession: true, composerDraftSessionBound: true } });
    const entries = [{ id: "empty", cwd: "/a", numMessages: 0 }];
    h.frame({ type: "sessions", activeId: "old", entries });
    h.start();
    const draftId = h.posted.find(msg => msg.type === "newSession")!.draftId;
    h.frame(clear);
    h.frame(session("empty", "codex", "sol"));
    h.frame({ type: "historyReplay", active: true });
    h.frame({ type: "planNotice", text: "Ready to plan" });
    h.frame({ type: "historyReplay", active: false });
    h.frame({ type: "sessions", activeId: "empty", entries });
    h.frame({ ...name("empty", "/a"), newChat: true });
    h.frame(idle);
    expect(display(".plan-notice")).toBe("none");
    h.frame({ type: "composerDraftSession", draftId, sessionId: "empty" });
    expect.soft(display(".plan-notice")).not.toBe("none");
    expect.soft(h.doc.getElementById("welcome")!.hidden).toBe(true);
    expect.soft(h.doc.getElementById("session-head-edit")!.hidden).toBe(false);
    const messages = h.doc.getElementById("messages")!;
    Object.defineProperties(messages, { scrollHeight: { value: 800 }, clientHeight: { value: 200 } });
    messages.dispatchEvent(new h.window.WheelEvent("wheel", { deltaY: -80 }));
    messages.dispatchEvent(new h.window.Event("scroll"));
    expect(h.doc.getElementById("scroll-bottom-btn")!.classList.contains("visible")).toBe(true);
  } finally { await h.window.happyDOM.close(); }
});

it.each([true, false])("offers Rename as soon as the named New binds (catalog arrived %s)", async catalog => {
  const h = boot();
  try {
    h.frame({ type: "initialState", capabilities: { composerDraftSession: true, composerDraftSessionBound: true } });
    h.start();
    const draftId = h.posted.find(msg => msg.type === "newSession")!.draftId;
    h.frame(clear);
    h.frame(session("created", "codex", "sol"));
    h.frame(name("created", "/a"));
    if (catalog) h.frame({ type: "sessions", activeId: "created", entries: [{ id: "created", cwd: "/a", numMessages: 0 }] });
    const edit = h.doc.getElementById("session-head-edit")!;
    expect(edit.hidden).toBe(true);
    h.frame({ type: "composerDraftSession", draftId, sessionId: "created" });
    expect(edit.hidden).toBe(false);
  } finally { await h.window.happyDOM.close(); }
});

it("keeps a superseded replay behind New until the next clear", async () => {
  const h = boot();
  const display = transcriptDisplay(h);
  h.frame({ type: "initialState", capabilities: { composerDraftSession: true, composerDraftSessionBound: true } });
  h.frame({ type: "sessions", activeId: "old", entries: [{ id: "other", cwd: "/a", displayName: "Other", numMessages: 2 }] });
  click(h.window, h.doc.querySelector(".rail-session")!);
  h.frame({ ...clear, resumeId: "other" });
  h.start();
  h.frame(session("other", "codex", "sol"));
  h.frame({ type: "historyReplay", active: true });
  h.frame({ type: "userMessage", text: "Other prompt" });
  h.frame({ type: "historyReplay", active: false });
  h.frame(name("other", "/a", true));
  const bubble = h.doc.querySelector<HTMLElement>(".msg.user");
  expect(bubble?.textContent).toContain("Other prompt");
  expect(display(".msg.user")).toBe("none");
  expect(h.doc.getElementById("session-head-title")!.textContent).toBe("New session");
  h.frame(clear);
  await new Promise<void>(resolve => h.window.requestAnimationFrame(() => resolve()));
  expect(bubble?.isConnected).toBe(false);
  await h.window.happyDOM.close();
});

it("keeps the composer stable through an older host's intermediate project conversation and startup", async () => {
  const h = boot();
  click(h.window, h.doc.querySelector('.rail-repo-head[title="/b"] button[title^="Switch to"]')!);
  h.hold([
    { type: "repos", entries: repos, selectedCwd: "/b" },
    clear, session("intermediate", "claude", "opus"),
    { type: "historyReplay", active: true }, { type: "historyReplay", active: false },
    { type: "modeChanged", modeId: "auto" }, name("intermediate", "/b", true),
    { type: "sessions", activeId: "intermediate", entries: [{ id: "intermediate", cwd: "/b", numMessages: 2 }], offset: 0 },
  ]);
  (h.window as any).__grokLegacyRailNew("intermediate");
  h.hold([
    idle, clear, { type: "sessionTarget", provider: "codex", modelId: "sol", effort: "xhigh" },
    { type: "modeChanged", modeId: "agent" }, session("new", "codex", "sol"), name("new", "/b"),
  ]);
  h.frame(idle);
  expect(composer(h)[0]).toBe("Sol");
  await h.window.happyDOM.close();
});

it("holds the same-project model through a default announcement, then paints the settled state", async () => {
  const h = boot("claude", "opus");
  h.start();
  expect(h.posted.some(msg => msg.type === "newSession")).toBe(true);
  h.hold([
    clear, { type: "sessionTarget", provider: "claude", modelId: "opus" },
    { type: "modeChanged", modeId: "auto" }, session("new", "claude", "default"),
    { type: "modelChanged", modelId: "opus" }, name("new", "/a"),
  ]);
  h.frame(idle);
  expect(composer(h)[0]).toBe("Opus 5.5");
  h.frame({ type: "modelChanged", modelId: "default" });
  expect(composer(h)[0]).toBe("Default (Opus 5.5)");
  await h.window.happyDOM.close();
});

it.each(["refusal", "disconnect", "acceptance"] as const)("keeps the active transcript until same-project New settles by %s", async outcome => {
  const h = boot();
  try {
    h.frame({ type: "initialState", capabilities: { composerDraftSession: true, composerDraftSessionBound: true } });
    h.frame({ type: "userMessage", text: "Prompt in the open conversation" });
    const input = h.doc.getElementById("input") as HTMLTextAreaElement;
    input.value = "Draft in the open conversation";
    h.start();
    const open = h.posted.find(msg => msg.type === "newSession")!;
    const bubble = () => h.doc.querySelector<HTMLElement>(".msg.user");
    // Let the clear's scheduled DOM work run while the host is still deciding.
    await new Promise<void>(resolve => h.window.requestAnimationFrame(() => resolve()));
    expect(bubble()?.textContent ?? "").toContain("Prompt in the open conversation");
    expect(bubble()?.dataset.pendingClear).toBeUndefined();
    input.value = "Typed while opening";
    expect((h.doc.getElementById("send-btn") as HTMLButtonElement).disabled).toBe(true);
    if (outcome === "acceptance") {
      h.frame(clear);
      h.frame(session("new", "codex", "sol"));
      h.frame(name("new", "/a"));
      h.frame({ type: "composerDraftSession", draftId: open.draftId, sessionId: "new" });
      h.frame(idle);
      expect(input.value).toBe("Typed while opening");
    } else {
      if (outcome === "refusal") (h.window as any).__grokConversationOpenRefused(open);
      else h.frame({ type: "hostLink", link: { reachable: false, restored: false, connection: 1 } });
      expect(bubble()?.hidden).toBe(false);
      expect(input.value).toBe("Draft in the open conversation\n\nTyped while opening");
    }
    await new Promise<void>(resolve => h.window.requestAnimationFrame(() => resolve()));
    expect(!!bubble()).toBe(outcome !== "acceptance");
  } finally { await h.window.happyDOM.close(); }
});

it("keeps confirmed effort during remote identity restore", async () => {
  const h = boot();
  h.doc.body.classList.add("identity-restoring");
  const effort = () => h.doc.querySelector(".model-chip-effort")?.textContent;
  expect(effort()).toBe("Extra high");
  h.frame({ type: "initialState", cwd: "/a", effort: "low", capabilities: {} });
  expect(effort()).toBe("Extra high");
  h.frame(session("old", "codex", "sol"));
  expect(effort()).toBe("Extra high");
  await h.window.happyDOM.close();
});

it.each(["error", "refused", "watchdog", "legacy", "disconnect"] as const)("releases the New hold after %s", async reason => {
  const h = boot("codex", "sol", reason === "watchdog" ? 5 : undefined);
  h.start();
  h.hold([
    { type: "modeChanged", modeId: "auto" },
    { type: "error", sessionId: "unrelated", text: "Other conversation" },
  ]);
  if (reason === "watchdog") await new Promise(resolve => setTimeout(resolve, 25));
  if (reason === "error") h.frame({ type: "error", text: "AFK Pilot: newSession failed — Try again." });
  if (reason === "refused") h.frame(idle);
  if (reason === "disconnect") h.frame({ type: "hostLink", link: { reachable: false, restored: false, connection: 1 } });
  if (reason === "legacy") {
    h.hold([clear, session("new", "claude", "opus"), name("new", "/a")]);
    h.frame(idle);
    expect(composer(h)[0]).toBe("Opus 5.5");
  }
  h.frame(session("old", "claude", "default"));
  expect(composer(h)[0]).toBe("Default (Opus 5.5)");
  await h.window.happyDOM.close();
});
