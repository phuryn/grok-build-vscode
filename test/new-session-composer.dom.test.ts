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

it("keeps a superseded replay behind New until the next clear", async () => {
  const h = boot();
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
  expect(bubble?.hidden).toBe(true);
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
