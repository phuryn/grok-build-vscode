import { expect, it, vi } from "vitest";
import { bootWebview, click, dispatch, type Posted } from "./webview-harness";

const alpha = { cwd: "/work/alpha", label: "Alpha", available: true };
const beta = { cwd: "/work/beta", label: "Beta", available: true };
const conversation = (id: string, cwd: string) => ({
  id, cwd, displayName: id.toUpperCase(), numMessages: 1, updatedAt: 1,
});
const prompt = "Keep this draft for the destination.";

function bootChat({ capable = true, watchdogMs, remote = false }: {
  capable?: boolean; watchdogMs?: number; remote?: boolean;
} = {}) {
  const open = vi.fn();
  const h = bootWebview({
    remote,
    beforeScripts(window) {
      Object.assign(window, {
        grokDesktopShell: !remote,
        grokDesktopConversations: { open },
        __grokRailTransitionTimeoutMs: watchdogMs,
      });
      if (remote) Object.defineProperty(window, "innerWidth", { value: 390 });
      else window.document.body.classList.add("desk");
      window.document.body.insertAdjacentHTML("afterbegin", '<aside id="projects-rail"><div id="rail-scroll"></div></aside>');
    },
  });
  const frame = (msg: Posted) => dispatch(h.window, msg);
  const repos = (cwd: string) => frame({ type: "repos", entries: [alpha, beta], selectedCwd: cwd, activeCwd: alpha.cwd });
  const list = (activeId: string, entries = [conversation("a", alpha.cwd), conversation("b", alpha.cwd)]) =>
    frame({ type: "sessions", activeId, entries, dots: {}, offset: 0 });
  const identify = (sessionId: string, cwd: string, provider = "grok", hasHistory = false) => {
    frame({ type: "session", sessionId, provider, models: [] });
    frame({ type: "sessionName", sessionId, cwd, name: sessionId.toUpperCase(), hasHistory });
  };
  frame({ type: "initialState", appPurpose: "coding", useCtrlEnter: false, capabilities: {
    composerDraftSession: capable, newSessionInProject: capable, queueSendChips: true,
  } });
  repos(alpha.cwd);
  identify("a", alpha.cwd);
  list("a");
  frame({ type: "setBusy", value: false });
  const input = h.doc.querySelector<HTMLTextAreaElement>("#input")!;
  const button = h.doc.querySelector<HTMLButtonElement>("#send-btn")!;
  const requests = () => h.posted.filter(msg => ["send", "steerSend", "queueSend", "queueSubmit"].includes(msg.type));
  const enter = () => input.dispatchEvent(new h.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  const typeDraft = (text = prompt) => {
    input.value = text;
    input.dispatchEvent(new h.window.Event("input", { bubbles: true }));
  };
  const expectWaiting = () => {
    enter();
    expect(requests()).toEqual([]);
    expect(input.value).toBe(prompt);
    expect(button.disabled).toBe(true);
    expect(button.title).toBe("Opening the conversation…");
  };
  const openB = () => {
    click(h.window, h.doc.querySelector('#projects-rail [data-session-id="b"]')!);
    if (remote) expect(h.posted).toContainEqual(expect.objectContaining({ type: "resumeSession", id: "b" }));
    else {
      expect(open).toHaveBeenCalledWith("b", alpha.cwd);
      frame({ type: "desktopRailOpenDestination", sessionId: "b", editor: false });
    }
  };
  const link = (reachable: boolean, connection = 1) => frame({ type: "hostLink", link: {
    reachable, connection, restored: reachable, phase: reachable ? "up" : "offline", since: Date.now(),
  } });
  const newHere = () => click(h.window, h.doc.querySelector(".rail-new-session")!);
  const newInBeta = () => click(h.window, h.doc.querySelector('.rail-repo-head[title="/work/beta"] button[title^="Switch to"]')!);
  return { ...h, frame, repos, list, identify, button, input, requests, enter, typeDraft, expectWaiting, openB, link, newHere, newInBeta };
}

it.each(["current project", "other project on a capable host", "other project on an older host"])(
  "holds desktop Send through New in the %s",
  async path => {
    const sameProject = path === "current project";
    const capable = path !== "other project on an older host";
    const h = bootChat({ capable });
    try {
      if (sameProject) h.newHere();
      else h.newInBeta();
      const cwd = sameProject ? alpha.cwd : beta.cwd;
      if (!sameProject) {
        expect(h.posted.filter(msg => msg.type === "selectRepo")).toEqual([capable
          ? { type: "selectRepo", cwd, newSession: true, draftId: expect.any(String) }
          : { type: "selectRepo", cwd }]);
      }
      h.typeDraft();
      h.expectWaiting();
      if (!sameProject) h.repos(cwd);
      h.frame({ type: "setBusy", value: false });
      h.expectWaiting();
      h.frame({ type: "clearMessages" });
      if (capable) h.frame({ type: "sessionTarget", provider: "grok" });
      h.frame({ type: "setBusy", value: true, locked: true });
      h.expectWaiting();
      h.identify("new", cwd);
      h.list("new", [conversation("new", cwd)]);
      h.frame({ type: "setBusy", value: false });
      if (capable) {
        const draft = h.posted.find(msg => msg.draftId && (msg.type === "selectRepo" || msg.type === "newSession"))!;
        h.frame({ type: "composerDraftSession", draftId: draft.draftId, sessionId: "new" });
      }
      expect(h.button.disabled).toBe(false);
      expect(h.input.value).toBe(prompt);
      h.enter();
      expect(h.requests()).toEqual([{ type: "send", text: prompt }]);
    } finally { await h.window.happyDOM.close(); }
  },
);

it("keeps Stop live on busy A and holds typed Send until B opens on the desk", async () => {
  const h = bootChat();
  try {
    h.frame({ type: "agentStart" });
    h.openB();
    expect(h.button.title).toBe("Stop");
    expect(h.button.disabled).toBe(false);
    click(h.window, h.button);
    expect(h.posted.filter(msg => msg.type === "cancel")).toEqual([{ type: "cancel" }]);
    h.typeDraft();
    h.expectWaiting();
    h.frame({ type: "clearMessages" });
    h.identify("b", alpha.cwd);
    h.frame({ type: "setBusy", value: false });
    expect(h.button.disabled).toBe(false);
    expect(h.input.value).toBe(prompt);
    h.enter();
    expect(h.requests()).toEqual([{ type: "send", text: prompt }]);
  } finally { await h.window.happyDOM.close(); }
});

it("holds a dictated send in the destination draft during a rail open", async () => {
  const h = bootChat();
  try {
    h.openB();
    h.frame({ type: "voiceSubmit", text: prompt });
    expect(h.requests()).toEqual([]);
    expect(h.input.value).toBe(prompt);
    h.expectWaiting();
  } finally { await h.window.happyDOM.close(); }
});

it("unlocks the displayed composer at the watchdog, even if an unacknowledged open can still answer late", async () => {
  const h = bootChat({ watchdogMs: 5 });
  try {
    h.typeDraft("Draft for A");
    h.openB();
    h.typeDraft();
    await vi.waitFor(() => expect(h.doc.querySelector(".rail-session.active")?.getAttribute("data-session-id")).toBe("a"));
    // A very slow host can still answer after this point. Let the displayed
    // conversation send again instead of waiting indefinitely for that answer.
    expect(h.button.disabled).toBe(false);
    expect(h.input.value).toBe("Draft for A");
    expect(h.requests()).toEqual([]);
    h.identify("b", alpha.cwd);
    expect(h.button.disabled).toBe(false);
    expect(h.input.value).toBe(prompt);
  } finally { await h.window.happyDOM.close(); }
});

it("sends the first DeepSeek prompt as soon as the host names the unlisted New", async () => {
  const h = bootChat();
  try {
    h.frame({ type: "providerState", providers: [{ id: "deepseek", connected: true }] });
    h.identify("a", alpha.cwd, "deepseek", true);
    h.newHere();
    h.typeDraft();
    h.expectWaiting();
    h.frame({ type: "clearMessages" });
    h.frame({ type: "sessionTarget", provider: "deepseek" });
    h.identify("deepseek-new", alpha.cwd, "deepseek");
    const draftId = h.posted.find(msg => msg.type === "newSession")?.draftId;
    h.frame({ type: "composerDraftSession", sessionId: "deepseek-new", draftId });
    h.list("deepseek-new"); // DeepSeek lists the chat after its first prompt.
    h.frame({ type: "setBusy", value: false });
    expect(h.button.disabled).toBe(false);
    h.enter();
    expect(h.requests()).toEqual([{ type: "send", text: prompt }]);
  } finally { await h.window.happyDOM.close(); }
});

it.each(["unreachable", "replaced"])("releases a phone resume when the host link is %s", async change => {
  const h = bootChat({ remote: true });
  try {
    h.link(true);
    h.typeDraft("Draft for A");
    h.openB();
    h.typeDraft();
    h.expectWaiting();
    h.link(change === "replaced", change === "replaced" ? 2 : 1);
    expect(h.button.title).not.toBe("Opening the conversation…");
    h.link(true, 2);
    h.identify("a", alpha.cwd);
    expect(h.input.value).toBe("Draft for A");
    expect(h.button.disabled).toBe(false);
  } finally { await h.window.happyDOM.close(); }
});

it("holds through the legacy project selection and sends once the host names a reused empty chat", async () => {
  const h = bootChat({ remote: true, capable: false });
  try {
    const latest = conversation("latest", beta.cwd);
    const empty = { ...conversation("empty", beta.cwd), numMessages: 0 };
    h.frame({ type: "repoSessions", cwd: beta.cwd, entries: [latest, empty], dots: {}, total: 2 });
    h.newInBeta();
    expect(h.posted).toContainEqual({ type: "selectRepo", cwd: beta.cwd });
    // The browser consumes this intent when it forwards selectRepo.
    Object.assign(h.window, { __grokRailNewIntent: null });
    h.typeDraft();
    h.repos(beta.cwd);
    h.identify("latest", beta.cwd, "grok", true);
    h.expectWaiting();
    (h.window as unknown as { __grokLegacyRailNew(id: string): void }).__grokLegacyRailNew("latest");
    h.list("latest", [latest, empty]);
    h.expectWaiting();
    h.frame({ type: "clearMessages" });
    h.identify("empty", beta.cwd);
    h.frame({ type: "setBusy", value: false });
    expect(h.button.disabled).toBe(false);
    expect(h.input.value).toBe(prompt);
    h.enter();
    expect(h.requests()).toEqual([expect.objectContaining({ type: "send", text: prompt })]);
  } finally { await h.window.happyDOM.close(); }
});

it.each(["refused", "disconnected"])("keeps both drafts when a New is %s", async reason => {
  const h = bootChat({ remote: true });
  try {
    h.link(true);
    h.typeDraft("Draft for A");
    h.newHere();
    h.typeDraft();
    h.expectWaiting();
    if (reason === "refused") h.frame({ type: "error", text: "Could not open a new chat." });
    else h.link(false);
    expect(h.input.value).toBe(`Draft for A\n\n${prompt}`);
    expect(h.button.title).not.toBe("Opening the conversation…");
  } finally { await h.window.happyDOM.close(); }
});

it("keeps a named New's draft if the link drops before the draft id is bound", async () => {
  const h = bootChat({ remote: true });
  try {
    h.link(true);
    h.newHere();
    h.typeDraft();
    h.expectWaiting();
    h.identify("unlisted", alpha.cwd);
    expect(h.button.disabled).toBe(false);
    h.link(false);
    expect(h.input.value).toBe(prompt);
  } finally { await h.window.happyDOM.close(); }
});
