import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { GrokSidebar } from "../src/sidebar";
import { Uri } from "../src/host";
import { bootWebview, click, dispatch, type Posted } from "./webview-harness";

// Run the actual inline boot script in the gap before the large external
// scripts arrive. The usual harness installs chat.js before the first key.
function launch(early = true, ctrl = false, pane = false, text = "first <b>literal</b>") {
  const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
    host: { canSwitchWorkspaceFolder: true, getConfiguration: () => ({ get: () => ctrl }) },
    context: { extensionUri: Uri.file(process.cwd()) }, showThinking: () => false, chatFontScale: () => 1,
  });
  const html: string = sidebar.getHtml({ cspSource: "'self'", asWebviewUri: String }, pane, "codex");
  let input!: HTMLTextAreaElement;
  let enter!: (opts?: KeyboardEventInit) => boolean;
  let firstPrevented = false;
  const snapshots: any[] = [];
  const openingDrafts: string[] = [];
  const h = bootWebview({ ready: false, beforeScripts(window) {
    const doc = window.document as unknown as Document;
    Object.assign(window, { grokDesktopShell: true });
    Object.assign(window, { grokDesktopConversations: {
      appendDraft: (text: string) => openingDrafts.push(text),
      saveMainDraft: (sessionId: string, text: string) => snapshots.push({ sessionId, text }),
      close: (snapshot: unknown) => snapshots.push(snapshot),
    } });
    for (const id of ["desk-conversation-close", "projects-rail"]) {
      const el = doc.createElement("div");
      el.id = id;
      doc.body.appendChild(el);
    }
    if (pane) doc.body.dataset.editorChat = "true";
    input = doc.querySelector("#input")!;
    input.dataset.agent = "codex";
    for (const script of ["chat-secret-formats.js", "chat-secrets.js"]) {
      (window as any).eval(readFileSync("media/" + script, "utf8"));
    }
    for (const match of html.slice(0, html.indexOf("mathjax/tex-svg-full.js")).matchAll(/<script nonce="[^"]+">([\s\S]*?)<\/script>/g)) {
      (window as any).eval(match[1]);
    }
    enter = opts => !input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", cancelable: true, bubbles: true, ...opts }));
    input.value = text;
    if (early) firstPrevented = enter();
  } });
  const frame = (msg: Posted) => dispatch(h.window, msg);
  frame({ type: "initialState", cwd: "/project", useCtrlEnter: ctrl, capabilities: { queueSendChips: true, imageReceipts: true } });
  frame({ type: "setBusy", value: true, locked: true });
  const identify = (sessionId: string, model = "one", effort = "low", provider = "codex") => {
    frame({ type: "session", sessionId, provider, currentModelId: model, models: [{ modelId: model, reasoningEffort: effort }] });
    frame({ type: "sessionName", sessionId, cwd: "/project", name: sessionId, hasHistory: true });
  };
  const settle = (sessionId: string | null) => {
    frame({ type: "setBusy", value: false });
    frame({ type: "desktopLaunchSettled", sessionId, selection: "selection" });
  };
  const sends = () => h.posted.filter(m => ["send", "queueSend", "steerSend", "cancel"].includes(m.type));
  return { ...h, frame, input, enter, firstPrevented, sends, settle, identify, snapshots, openingDrafts };
}

const first = "first <b>literal</b>";

it("masks a recognized key before the inline draft crosses the desktop bridge", () => {
  const key = "ghp_" + "Zy6Ap4".repeat(6);
  const h = launch(true, false, false, "save " + key);
  try {
    expect(h.openingDrafts).toEqual(["save ghp_Zy6••••"]);
    expect(h.doc.querySelector(".queued")?.textContent).not.toContain(key);
  } finally { h.window.close(); }
});

it("saves Enter before scripts without duplicating it when the host returns the draft", () => {
  const h = launch();
  try {
    expect.soft(h.openingDrafts).toEqual([first]);
    h.identify("a");
    h.frame({ type: "restoreComposer", sessionId: "a", draft: true, text: "previous\n\n" + first });
    h.settle("a");
    expect(h.sends()).toEqual([expect.objectContaining({ text: first })]);
    expect(h.input.value).toBe("previous");
  } finally { h.window.close(); }
});

it("parks the restoring pane's draft and sends normally after a rebind", () => {
  const h = launch(true, false, true);
  try {
    h.frame({ type: "editorChatBinding", sessionId: "a", restoreBlocked: true });
    h.frame({ type: "editorChatBound", binding: 7 });
    h.frame({ type: "editorChatBinding", sessionId: "b", switchDraft: true });
    h.identify("b");
    h.frame({ type: "editorChatBound", binding: 8 });
    h.frame({ type: "setBusy", value: false });
    expect.soft(h.doc.querySelector(".queued")).toBeNull();
    expect(h.input.value).toBe("");
    h.input.value = "for b";
    h.enter();
    expect(h.posted.filter((m: any) => m.message?.type === "send")).toEqual([
      { type: "editorChatAction", binding: 8, message: expect.objectContaining({ text: "for b" }) },
    ]);
  } finally { h.window.close(); }
});

it.each(["close", "promote", "quit"])("keeps the restoring pane's held text and later typing on %s", action => {
  const h = launch(true, false, true);
  try {
    h.frame({ type: "editorChatBinding", sessionId: "a", restoreBlocked: true });
    h.frame({ type: "editorChatBound", binding: 7 });
    h.input.value = "later";
    h.input.dispatchEvent(new h.window.Event("input"));
    if (action === "close") click(h.window, h.doc.getElementById("desk-conversation-close")!);
    const snapshot = action === "close" ? h.snapshots.at(-1) : action === "promote"
      ? (h.window as any).__grokLockPaneForPromotion() : h.posted.filter(m => m.type === "editorChatDraft").at(-1);
    expect(snapshot).toMatchObject({ binding: 7, text: first + "\n\nlater" });
  } finally { h.window.close(); }
});

it("saves the held main draft for reload and clears it after delivery", () => {
  const h = launch();
  try {
    h.identify("a");
    h.frame({ type: "desktopMainDraftScope", sessionId: "a" });
    h.window.dispatchEvent(new h.window.Event("pagehide"));
    expect.soft(h.snapshots.at(-1)).toMatchObject({ sessionId: "a", text: first });
    expect.soft(JSON.parse(h.window.sessionStorage.getItem("grok.desktop.composerDrafts") || "{}")).toEqual({ a: first });
    h.settle("a");
    expect(h.snapshots.at(-1)).toMatchObject({ sessionId: "a", text: "" });
  } finally { h.window.close(); }
});

it("parks an id-less launch under New when a saved chat opens first", () => {
  const h = launch();
  try {
    const cwd = "/project";
    h.frame({ type: "repos", entries: [{ cwd, label: "project", available: true }], selectedCwd: cwd, activeCwd: cwd });
    h.frame({ type: "sessions", entries: [{ id: "b", cwd, displayName: "B", numMessages: 2, updatedAt: 1 }], activeId: null });
    click(h.window, h.doc.querySelector('#projects-rail [data-session-id="b"]')!);
    h.identify("b");
    h.settle(null);
    expect.soft(h.input.value).toBe("");
    h.frame({ type: "sessionName", sessionId: "new", cwd, newChat: true });
    expect(h.input.value).toBe(first);
    expect(h.sends()).toEqual([]);
  } finally { h.window.close(); }
});

it.each([true, false])("consumes only the submitted worktree prompt (sent %s)", sent => {
  const h = launch();
  try {
    h.frame({ type: "appPurpose", value: "coding" });
    h.frame({ type: "session", sessionId: "chat", provider: "codex", models: [] });
    h.frame({ type: "sessionName", sessionId: "chat", cwd: "/project", newChat: true });
    h.frame({ type: "desktopWorktreeState", state: "options", sessionId: "chat", canChoose: true, where: "worktree" });
    h.input.value = "later";
    h.settle("chat");
    expect(h.posted.filter(m => m.type === "desktopWorktree")).toEqual([
      expect.objectContaining({ action: "send", text: first }),
    ]);
    h.frame({ type: "desktopWorktreeState", state: "done", sessionId: "chat", sent, targetSessionId: sent ? "checkout" : undefined });
    if (sent) {
      h.frame({ type: "clearMessages" });
      h.identify("checkout");
    }
    expect(h.input.value).toBe(sent ? "later" : first + "\n\nlater");
    expect(h.doc.querySelector(".queued")).toBeNull();
    expect(h.input.readOnly).toBe(false);
  } finally { h.window.close(); }
});

it.each([true, false])("takes Enter before binding (before scripts %s), waits through replay and sends once", early => {
  const h = launch(early);
  try {
    expect(early ? h.firstPrevented : h.enter()).toBe(true);
    expect(h.input.value).toBe("");
    expect(h.doc.querySelector(".queued")?.textContent).toContain("first <b>literal</b>");
    expect(h.doc.querySelector(".queued b")).toBeNull();
    h.enter();
    h.frame({ type: "clearMessages" });
    h.frame({ type: "historyReplay", active: true });
    h.identify("restored");
    h.frame({ type: "historyReplay", active: false });
    h.input.value = "still typing";
    expect(h.sends()).toEqual([]);
    h.settle("restored");
    h.settle("restored");
    expect(h.sends()).toEqual([expect.objectContaining({ type: "send", text: "first <b>literal</b>", sessionId: "restored", launchSelection: "selection" })]);
    expect(h.input.value).toBe("still typing");
  } finally { h.window.close(); }
});

it.each(["failed", "fallback", "model", "effort", "agent", "mode"])("returns an early draft on %s without sending it", reason => {
  const h = launch(false);
  try {
    h.identify("old");
    h.enter();
    expect(h.input.value).toBe("");
    h.input.value = "later";
    h.identify(reason === "fallback" ? "other" : "old", reason === "model" ? "two" : "one",
      reason === "effort" ? "high" : "low", reason === "agent" ? "claude" : "codex");
    if (reason === "mode") h.frame({ type: "modeChanged", modeId: "plan" });
    h.settle(reason === "failed" ? null : reason === "fallback" ? "other" : "old");
    expect(h.sends()).toEqual([]);
    if (reason === "fallback") {
      expect(h.input.value).toBe("");
      h.identify("old");
    }
    expect(h.input.value).toContain("first <b>literal</b>");
    expect(h.input.value).toContain("later");
    expect(h.input.readOnly).toBe(false);
  } finally { h.window.close(); }
});

it("does not submit at a different final effort when the chip is still showing an interim one", () => {
  const h = launch(false);
  try {
    h.frame({ type: "session", sessionId: "new", provider: "codex", currentModelId: "one",
      models: [{ modelId: "one", supportsReasoningEffort: true, reasoningEfforts: ["low", "high"], reasoningEffort: "high" }] });
    h.frame({ type: "sessionName", sessionId: "new", cwd: "/project", newChat: true });
    expect(h.doc.querySelector(".model-chip-effort")?.textContent).toBe("High");
    h.enter();
    h.frame({ type: "setBusy", value: false });
    h.frame({ type: "desktopLaunchSettled", sessionId: "new", selection: "selection", modelId: "one", effort: "low" });
    expect(h.sends()).toEqual([]);
    expect(h.input.value).toBe("first <b>literal</b>");
    expect(h.doc.querySelector(".model-chip-effort")?.textContent).toBe("Low");
  } finally { h.window.close(); }
});

it("respects the desktop Ctrl+Enter preference before initialState", () => {
  const h = launch(true, true);
  try {
    expect(h.firstPrevented).toBe(false);
    expect(h.enter({ ctrlKey: true })).toBe(true);
    expect(h.input.value).toBe("");
    h.settle(null);
    expect(h.input.value).toBe("first <b>literal</b>");
    expect(h.sends()).toEqual([]);
  } finally { h.window.close(); }
});

it.each(["changed agent", "later attachment", "required setup", "missing CLI", "login", "failure"])(
  "keeps pre-script Enter editable on %s", reason => {
    const h = launch();
    try {
      expect(h.firstPrevented).toBe(true);
      if (reason === "missing CLI" || reason === "login" || reason === "failure") {
        h.frame(reason === "failure" ? { type: "agentError", text: "start failed" } :
          { type: "onboarding", state: reason === "login" ? "codex-login" : "missing-codex", provider: "codex" });
        h.settle(null);
      } else {
        if (reason === "required setup") h.frame({ type: "initialState", appPurpose: "coding",
          chatSetup: { required: true, worktreesEnabled: false, worktreesAvailable: true } });
        h.frame({ type: "session", sessionId: "new", provider: reason === "changed agent" ? "claude" : "codex", models: [] });
        h.frame({ type: "sessionName", sessionId: "new", cwd: "/project", newChat: true });
        if (reason === "later attachment") h.frame({ type: "chips", chips: [{ id: "later", relPath: "later.txt" }] });
        h.settle("new");
      }
      expect(h.sends()).toEqual([]);
      expect(h.input.value).toBe("first <b>literal</b>");
      expect(h.input.readOnly).toBe(false);
    } finally { h.window.close(); }
  });

it("takes a new chat's first message once and ignores an empty second Enter", () => {
  const h = launch();
  try {
    h.enter();
    h.frame({ type: "session", sessionId: "new", provider: "codex", models: [] });
    h.frame({ type: "sessionName", sessionId: "new", cwd: "/project", newChat: true });
    h.settle("new");
    h.settle("new");
    expect(h.sends()).toEqual([expect.objectContaining({ type: "send", text: "first <b>literal</b>", sessionId: "new" })]);
  } finally { h.window.close(); }
});

it.each([true, false])("holds Enter in a restoring desktop pane (before scripts %s)", early => {
  const h = launch(early, false, true);
  try {
    h.frame({ type: "editorChatBinding", sessionId: "pane", restoreBlocked: true });
    h.frame({ type: "editorChatBound", binding: 7 });
    if (!early) h.enter();
    expect(h.input.value).toBe("");
    const sends = () => h.posted.filter((m: any) => m.type === "editorChatAction" && m.message.type === "send");
    expect(sends()).toEqual([]);
    h.identify("pane");
    h.frame({ type: "editorChatRestoreBlocked", value: false });
    h.settle("pane");
    expect(sends()).toEqual([{ type: "editorChatAction", binding: 7,
      message: expect.objectContaining({ type: "send", text: "first <b>literal</b>", sessionId: "pane" }) }]);
  } finally { h.window.close(); }
});
