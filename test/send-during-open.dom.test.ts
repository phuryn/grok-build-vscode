import { expect, it, vi } from "vitest";
import { bootWebview, click, dispatch, type Posted } from "./webview-harness";

const alpha = { cwd: "/work/alpha", label: "Alpha", available: true };
const beta = { cwd: "/work/beta", label: "Beta", available: true };
const conversation = (id: string, cwd: string) => ({
  id, cwd, displayName: id.toUpperCase(), numMessages: 1, updatedAt: 1,
});
const prompt = "Keep this draft for the destination.";

function bootDesk(capable = true, watchdogMs?: number) {
  const open = vi.fn();
  const h = bootWebview({
    beforeScripts(window) {
      Object.assign(window, {
        grokDesktopShell: true,
        grokDesktopConversations: { open },
        __grokRailTransitionTimeoutMs: watchdogMs,
      });
      window.document.body.classList.add("desk");
      window.document.body.insertAdjacentHTML("afterbegin", '<aside id="projects-rail"><div id="rail-scroll"></div></aside>');
    },
  });
  const frame = (msg: Posted) => dispatch(h.window, msg);
  const repos = (cwd: string) => frame({ type: "repos", entries: [alpha, beta], selectedCwd: cwd, activeCwd: alpha.cwd });
  const list = (activeId: string, entries = [conversation("a", alpha.cwd), conversation("b", alpha.cwd)]) =>
    frame({ type: "sessions", activeId, entries, dots: {}, offset: 0 });
  const identify = (sessionId: string, cwd: string) => {
    frame({ type: "session", sessionId, provider: "grok", models: [] });
    frame({ type: "sessionName", sessionId, cwd, name: sessionId.toUpperCase() });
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
  const typeDraft = () => {
    input.value = prompt;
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
    expect(open).toHaveBeenCalledWith("b", alpha.cwd);
    frame({ type: "desktopRailOpenDestination", sessionId: "b", editor: false });
  };
  return { ...h, frame, repos, list, identify, button, input, requests, enter, typeDraft, expectWaiting, openB };
}

it.each(["current project", "other project on a capable host", "other project on an older host"])(
  "holds desktop Send through New in the %s",
  async path => {
    const sameProject = path === "current project";
    const capable = path !== "other project on an older host";
    const h = bootDesk(capable);
    try {
      if (sameProject) click(h.window, h.doc.querySelector(".rail-new-session")!);
      else click(h.window, h.doc.querySelector('.rail-repo-head[title="/work/beta"] button[title^="Switch to"]')!);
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
  const h = bootDesk();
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
  const h = bootDesk();
  try {
    h.openB();
    h.frame({ type: "voiceSubmit", text: prompt });
    expect(h.requests()).toEqual([]);
    expect(h.input.value).toBe(prompt);
    h.expectWaiting();
  } finally { await h.window.happyDOM.close(); }
});

it("keeps Send held if the open watchdog expires before B confirms", async () => {
  const h = bootDesk(true, 5);
  try {
    h.openB();
    h.typeDraft();
    await vi.waitFor(() => expect(h.doc.querySelector(".rail-session.active")?.getAttribute("data-session-id")).toBe("a"));
    h.enter();
    expect(h.requests()).toEqual([]);
    expect(h.button.disabled).toBe(true);
    h.identify("b", alpha.cwd);
    expect(h.button.disabled).toBe(false);
    expect(h.input.value).toBe(prompt);
  } finally { await h.window.happyDOM.close(); }
});
