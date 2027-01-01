import { expect, it, vi } from "vitest";
import { bootWebview, click, dispatch, pickerPage, type Posted } from "./webview-harness";

const alpha = { cwd: "/work/alpha", label: "Alpha", available: true };
const beta = { cwd: "/work/beta", label: "Beta", available: true };
const conversation = (id: string, cwd: string) => ({
  id, cwd, displayName: id.toUpperCase(), numMessages: 1, updatedAt: 1,
});
const prompt = "Keep this draft for the destination.";
const waitingTitle = "Your message will be sent when this chat opens.";

function bootChat({ capable = true, bound = capable, projectNew = capable, watchdogMs, remote = false, vscode = false, initialSession = true }: {
  capable?: boolean; bound?: boolean; projectNew?: boolean; watchdogMs?: number; remote?: boolean;
  vscode?: boolean; initialSession?: boolean;
} = {}) {
  const open = vi.fn();
  const h = bootWebview({
    remote, vscode,
    beforeScripts(window) {
      if (vi.isFakeTimers()) Object.assign(window, { setTimeout, clearTimeout, Date });
      Object.assign(window, {
        grokDesktopShell: !remote && !vscode,
        grokDesktopConversations: { open },
        __grokRailTransitionTimeoutMs: watchdogMs,
      });
      if (remote) Object.defineProperty(window, "innerWidth", { value: 390 });
      else if (!vscode) window.document.body.classList.add("desk");
      if (!vscode) window.document.body.insertAdjacentHTML("afterbegin", '<aside id="projects-rail"><div id="rail-scroll"></div></aside>');
    },
  });
  const frame = (msg: Posted) => dispatch(h.window, msg);
  const repos = (cwd: string) => frame({ type: "repos", entries: [alpha, beta], selectedCwd: cwd, activeCwd: alpha.cwd });
  const list = (activeId: string, entries = [conversation("a", alpha.cwd), conversation("b", alpha.cwd)]) =>
    frame({ type: "sessions", activeId, entries, dots: {}, offset: 0 });
  const identify = (sessionId: string, cwd: string, provider = "grok", hasHistory = sessionId === "a" || sessionId === "b") => {
    frame({ type: "session", sessionId, provider, models: [] });
    // Like the host: a chat with no turns of its own is a new chat.
    frame({ type: "sessionName", sessionId, cwd, name: sessionId.toUpperCase(), ...(hasHistory ? { hasHistory } : { newChat: true }) });
  };
  frame({ type: "initialState", appPurpose: "coding", useCtrlEnter: false, capabilities: {
    composerDraftSession: capable, composerDraftSessionBound: bound, newSessionInProject: projectNew, queueSendChips: true,
  } });
  repos(alpha.cwd);
  if (initialSession) {
    identify("a", alpha.cwd);
    list("a");
  } else frame({ type: "sessions", activeId: null, entries: [], dots: {}, offset: 0 });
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
    expect(button.title).toBe(remote ? "Opening the conversation…" : waitingTitle);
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

it.each(["current project", "other project"])(
  "holds desktop Send through New in the %s",
  async path => {
    const sameProject = path === "current project";
    const h = bootChat();
    try {
      if (sameProject) h.newHere();
      else h.newInBeta();
      const cwd = sameProject ? alpha.cwd : beta.cwd;
      if (!sameProject) {
        expect(h.posted.filter(msg => msg.type === "selectRepo")).toEqual([
          { type: "selectRepo", cwd, newSession: true, draftId: expect.any(String) },
        ]);
      }
      h.typeDraft();
      h.expectWaiting();
      if (!sameProject) h.repos(cwd);
      h.frame({ type: "setBusy", value: false });
      h.expectWaiting();
      h.frame({ type: "clearMessages" });
      h.frame({ type: "sessionTarget", provider: "grok" });
      h.frame({ type: "setBusy", value: true, locked: true });
      h.expectWaiting();
      h.identify("new", cwd);
      h.list("new", [conversation("new", cwd)]);
      h.frame({ type: "setBusy", value: false });
      h.expectWaiting();
      const draft = h.posted.find(msg => msg.draftId && (msg.type === "selectRepo" || msg.type === "newSession"))!;
      h.frame({ type: "composerDraftSession", draftId: draft.draftId, sessionId: "new" });
      expect(h.requests()).toEqual([{ type: "send", sessionId: "new", text: prompt }]);
      expect(h.input.value).toBe("");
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
    expect(h.requests()).toEqual([{ type: "send", sessionId: "b", text: prompt }]);
    expect(h.input.value).toBe("");
  } finally { await h.window.happyDOM.close(); }
});

it.each(["Enter", "Enter twice", "click"])("VS Code New sends once after binding (%s)", async gesture => {
  const h = bootChat({ vscode: true });
  try {
    click(h.window, h.doc.getElementById("new-btn")!);
    const draftId = h.posted.find(msg => msg.type === "newSession")!.draftId;
    h.frame({ type: "clearMessages" });
    h.frame({ type: "setBusy", value: true, locked: true });
    h.typeDraft();
    if (gesture === "click") {
      expect(h.button.disabled).toBe(false);
      expect(h.button.title).toBe("Send when this chat opens");
      h.button.click();
    } else {
      h.enter();
      if (gesture === "Enter twice") h.enter();
    }
    expect(h.button.classList.contains("initializing")).toBe(true);
    h.identify("new", alpha.cwd);
    h.frame({ type: "setBusy", value: false });
    h.frame({ type: "composerDraftSession", draftId: "foreign", sessionId: "new" });
    expect(h.requests()).toEqual([]);
    expect(h.input.value).toBe(prompt);
    for (let i = 0; i < 2; i++) {
      h.frame({ type: "composerDraftSession", draftId, sessionId: "new" });
      h.identify("new", alpha.cwd);
      h.frame({ type: "setBusy", value: false });
    }
    expect(h.requests()).toEqual([{ type: "send", text: prompt, sessionId: "new" }]);
    expect(h.input.value).toBe("");
  } finally { await h.window.happyDOM.close(); }
});

it.each(["edit", "edit and undo", "attachment", "Escape", "failure", "another New", "another chat"])(
  "cancels the send and keeps the draft after %s", async reason => {
    const h = bootChat();
    try {
      h.newHere();
      const draftId = h.posted.find(msg => msg.type === "newSession")!.draftId;
      h.typeDraft();
      h.expectWaiting();
      if (reason.startsWith("edit")) h.typeDraft("Revised");
      if (reason === "edit and undo") h.typeDraft();
      if (reason === "attachment") {
        h.frame({ type: "chips", chips: [{ id: "image", imageIndex: 1, relPath: "test.png" }] });
        h.frame({ type: "chips", chips: [] });
      }
      if (reason === "Escape") h.input.dispatchEvent(new h.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      if (reason === "failure") {
        h.frame({ type: "error", text: "Could not open the chat." });
        expect(h.input.value).toBe(prompt);
      }
      if (reason === "another chat") {
        h.openB();
        h.identify("b", alpha.cwd);
      }
      if (reason === "another New") {
        click(h.window, h.doc.getElementById("new-btn")!);
        const second = h.posted.filter(msg => msg.type === "newSession")[1].draftId;
        h.identify("second", alpha.cwd);
        h.frame({ type: "composerDraftSession", draftId: second, sessionId: "second" });
      }
      h.frame({ type: "composerDraftSession", draftId, sessionId: "new" });
      h.identify("new", alpha.cwd);
      h.frame({ type: "setBusy", value: false });
      expect(h.requests()).toEqual([]);
      if (reason === "failure") h.identify("a", alpha.cwd);
      expect(h.input.value).toBe(reason === "edit" ? "Revised" : prompt);
    } finally { await h.window.happyDOM.close(); }
  },
);

it.each(["before", "after"])("waits for a reopened chat when Enter comes %s a catalog match", async when => {
  const h = bootChat();
  try {
    h.openB();
    h.typeDraft();
    if (when === "before") h.enter();
    h.list("b");
    h.frame({ type: "clearMessages" });
    h.frame({ type: "setBusy", value: true, locked: true });
    if (when === "after") h.enter();
    h.identify("b", alpha.cwd);
    expect(h.requests()).toEqual([]);
    h.frame({ type: "setBusy", value: false });
    expect(h.requests()).toEqual([{ type: "send", sessionId: "b", text: prompt }]);
  } finally { await h.window.happyDOM.close(); }
});

it("drops a failed resume even when the catalog already names it", async () => {
  const h = bootChat();
  try {
    h.openB();
    h.typeDraft();
    h.enter();
    h.list("b");
    h.frame({ type: "sessionOpening", sessionId: "b", failed: true });
    h.identify("b", alpha.cwd);
    h.frame({ type: "setBusy", value: false });
    expect(h.requests()).toEqual([]);
    expect(h.input.value).toBe(prompt);
  } finally { await h.window.happyDOM.close(); }
});

it("ignores the previous chat going idle and waits for the destination's replay", async () => {
  const h = bootChat();
  try {
    h.openB();
    h.typeDraft();
    h.enter();
    h.frame({ type: "setBusy", value: false });
    h.frame({ type: "clearMessages" });
    h.frame({ type: "session", sessionId: "b", provider: "grok", models: [] });
    h.frame({ type: "historyReplay", active: true });
    h.frame({ type: "agentError", text: "Earlier error" });
    h.frame({ type: "historyReplay", active: false });
    h.frame({ type: "sessionName", sessionId: "b", cwd: alpha.cwd, hasHistory: true });
    expect(h.requests()).toEqual([]);
    h.frame({ type: "setBusy", value: false });
    expect(h.requests()).toEqual([{ type: "send", text: prompt, sessionId: "b" }]);
  } finally { await h.window.happyDOM.close(); }
});

it.each(["setup", "unsupported image", "worktree", "remove before reply"])(
  "uses the normal Send checks when a New binds (%s)", async check => {
    const h = bootChat();
    try {
      const provider = check === "unsupported image" ? "deepseek" : "grok";
      if (check === "setup") h.frame({ type: "initialState", appPurpose: "coding",
        capabilities: { composerDraftSession: true, composerDraftSessionBound: true, newSessionInProject: true },
        chatSetup: { required: true, worktreesEnabled: false, worktreesAvailable: true } });
      h.frame({ type: "providerState", providers: [{ id: provider, connected: true }] });
      h.newHere();
      const draftId = h.posted.find(msg => msg.type === "newSession")!.draftId;
      h.identify("new", alpha.cwd, provider);
      if (check === "unsupported image" || check === "remove before reply") {
        h.frame({ type: "chips", chips: [{ id: "image", imageIndex: 1, relPath: "test.png" }] });
      }
      h.typeDraft();
      h.expectWaiting();
      if (check === "remove before reply") click(h.window, h.doc.querySelector(".attachment-remove")!);
      if (check === "worktree") h.frame({ type: "desktopWorktreeState", state: "options",
        sessionId: "new", canChoose: true, where: "worktree" });
      h.frame({ type: "setBusy", value: false });
      h.frame({ type: "composerDraftSession", draftId, sessionId: "new" });
      expect(h.requests()).toEqual([]);
      expect(h.input.value).toBe(prompt);
      if (check === "setup") expect(h.doc.getElementById("chat-setup")).toBeTruthy();
      if (check === "unsupported image") expect(h.doc.getElementById("deepseek-image-compatibility")).toBeTruthy();
      expect(h.posted.filter(m => m.type === "desktopWorktree")).toEqual(check === "worktree"
        ? [{ type: "desktopWorktree", action: "send", sessionId: "new", text: prompt }] : []);
    } finally { await h.window.happyDOM.close(); }
  },
);

it.each(["same", "agent", "mode", "model", "effort", "loading", "empty"])(
  "compares the choices still on screen at Enter with the ready chat (%s)", async change => {
    const h = bootChat();
    try {
      const models = ["one", "two"].map(modelId => ({ modelId, name: modelId, reasoningEfforts: ["low", "high"] }));
      const loading = change === "loading" || change === "empty";
      h.frame({ type: "session", sessionId: "a", provider: "claude",
        currentModelId: change === "empty" ? "" : "one", models: change === "loading" ? [] : models });
      h.frame({ type: "modelChanged", modelId: change === "empty" ? "" : "one", effort: "low" });
      h.frame({ type: "modeChanged", modeId: "agent" });
      h.newHere();
      const draftId = h.posted.find(msg => msg.type === "newSession")!.draftId;
      const provider = change === "agent" ? "grok" : "claude";
      const modelId = change === "model" || loading ? "two" : "one";
      h.frame({ type: "clearMessages" });
      h.frame({ type: "setBusy", value: true, locked: true });
      h.frame({ type: "sessionTarget", provider, modelId, effort: change === "effort" ? "high" : "low" });
      h.frame({ type: "modeChanged", modeId: change === "mode" ? "yolo" : "agent" });
      expect(h.input.placeholder).toContain("Claude");
      if (!loading) {
        expect(h.doc.querySelector(".model-chip-name")?.textContent).toBe("one");
        expect(h.doc.querySelector(".model-chip-effort")?.textContent).toBe("Low");
      }
      h.typeDraft();
      h.expectWaiting();
      h.frame({ type: "session", sessionId: "new", provider, currentModelId: modelId, models });
      h.frame({ type: "modelChanged", modelId, effort: change === "effort" ? "high" : "low" });
      h.frame({ type: "sessionName", sessionId: "new", cwd: alpha.cwd, newChat: true });
      h.frame({ type: "setBusy", value: false });
      h.frame({ type: "composerDraftSession", draftId, sessionId: "new" });
      const send = loading || change === "same";
      expect(h.requests()).toEqual(send ? [{ type: "send", text: prompt, sessionId: "new" }] : []);
      expect(h.input.value).toBe(send ? "" : prompt);
    } finally { await h.window.happyDOM.close(); }
  },
);

it.each(["unchanged", "new selection", "range", "file", "hidden"])(
  "checks visible editor context when sending in VS Code (%s)", async change => {
    const h = bootChat({ vscode: true });
    try {
      click(h.window, h.doc.getElementById("new-btn")!);
      const draftId = h.posted.find(msg => msg.type === "newSession")!.draftId;
      const chip = { id: "implicit:/repo/a.ts", path: "/repo/a.ts", relPath: "a.ts", selectionStart: 2, selectionEnd: 4 };
      if (change !== "new selection") h.frame({ type: "chips", chips: [chip] });
      h.typeDraft();
      h.expectWaiting();
      h.identify("new", alpha.cwd);
      h.frame({ type: "chips", chips: [{ ...chip, hidden: change === "hidden",
        selectionEnd: change === "range" ? 7 : 4, ...(change === "file" ? { id: "implicit:/repo/b.ts", path: "/repo/b.ts", relPath: "b.ts" } : {}) }] });
      h.frame({ type: "composerDraftSession", draftId, sessionId: "new" });
      expect(h.requests()).toEqual(change === "unchanged" ? [{ type: "send", text: prompt, sessionId: "new" }] : []);
      expect(h.input.value).toBe(change === "unchanged" ? "" : prompt);
    } finally { await h.window.happyDOM.close(); }
  },
);

it.each(["free", "menu", "dialog"])("handles Escape after a mouse Send with focus outside the input (%s)", async owner => {
  const h = bootChat();
  try {
    h.newHere();
    const draftId = h.posted.find(msg => msg.type === "newSession")!.draftId;
    h.input.focus();
    h.typeDraft();
    h.button.focus();
    h.button.click();
    expect(h.doc.activeElement).not.toBe(h.input);
    expect(h.button.title).toBe(waitingTitle);
    if (owner === "menu") click(h.window, h.doc.getElementById("add-btn")!);
    if (owner === "dialog") h.doc.body.dataset.modalAbove = "confirm";
    h.doc.activeElement!.dispatchEvent(new h.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    delete h.doc.body.dataset.modalAbove;
    h.identify("new", alpha.cwd);
    h.frame({ type: "setBusy", value: false });
    h.frame({ type: "composerDraftSession", draftId, sessionId: "new" });
    expect(h.requests()).toEqual(owner === "free" ? [] : [{ type: "send", text: prompt, sessionId: "new" }]);
    expect(h.input.value).toBe(owner === "free" ? prompt : "");
  } finally { await h.window.happyDOM.close(); }
});

it.each([0, 45_000])("confirms Enter on the startup line until cancellation at %i ms", async elapsedMs => {
  const h = bootChat();
  try {
    h.newHere();
    h.frame({ type: "startupStatus", provider: "grok", stage: "opening", elapsedMs });
    const line = () => h.doc.querySelector(".startup-stage")!.textContent;
    const before = line();
    expect(before).toContain("Opening the conversation");
    h.typeDraft();
    h.enter();
    expect(line()).toBe("Sends when the conversation opens");
    h.typeDraft("Changed");
    expect(line()).toBe(before);
  } finally { await h.window.happyDOM.close(); }
});

it("addresses the model and effort preview to the opening chat before sending", async () => {
  const h = bootChat({ vscode: true });
  try {
    click(h.window, h.doc.getElementById("new-btn")!);
    const draftId = h.posted.find(msg => msg.type === "newSession")!.draftId;
    const models = ["one", "two"].map(modelId => ({ modelId, name: modelId, reasoningEfforts: ["low", "high"] }));
    h.frame({ type: "session", sessionId: "new", provider: "grok", currentModelId: "one", models });
    h.typeDraft();
    click(h.window, h.doc.getElementById("gear-btn")!);
    click(h.window, h.doc.querySelector('[data-model-key="grok:two"] .model-picker-row')!);
    pickerPage(h.window, h.doc, "effort");
    click(h.window, h.doc.querySelector('[data-effort="high"]')!);
    h.enter();
    h.frame({ type: "sessionName", sessionId: "new", cwd: alpha.cwd, newChat: true });
    h.frame({ type: "setBusy", value: false });
    h.frame({ type: "composerDraftSession", draftId, sessionId: "new" });
    expect(h.posted.filter(m => ["setModel", "setEffort", "send"].includes(m.type))).toEqual([
      expect.objectContaining({ type: "setModel", sessionId: "new", modelId: "two", effort: "high" }),
      { type: "send", sessionId: "new", text: prompt },
    ]);
  } finally { await h.window.happyDOM.close(); }
});

it("locks permissions during opening so a second click on Agent cannot leave Auto accept pending", async () => {
  const h = bootChat({ vscode: true });
  try {
    click(h.window, h.doc.getElementById("new-btn")!);
    const draftId = h.posted.find(msg => msg.type === "newSession")!.draftId;
    h.frame({ type: "session", sessionId: "new", provider: "grok", models: [] });
    h.frame({ type: "modeChanged", modeId: "agent", modes: ["agent", "yolo"] });
    h.frame({ type: "openModePopover" });
    click(h.window, h.doc.querySelector('[data-mode="yolo"]')!);
    click(h.window, h.doc.querySelector('[data-mode="agent"]')!);
    const mode = () => h.doc.querySelector<HTMLButtonElement>('[data-mode="yolo"]')!;
    expect.soft(mode().disabled).toBe(true);
    h.typeDraft();
    h.enter();
    h.frame({ type: "sessionName", sessionId: "new", cwd: alpha.cwd, newChat: true });
    h.frame({ type: "composerDraftSession", draftId, sessionId: "new" });
    expect(h.posted.filter(m => ["setMode", "send"].includes(m.type))).toEqual([
      { type: "send", text: prompt, sessionId: "new" },
    ]);
    expect(mode().disabled).toBe(false);
    mode().click();
    expect(h.posted.filter(m => m.type === "setMode")).toEqual([{ type: "setMode", modeId: "yolo", sessionId: "new" }]);
  } finally { await h.window.happyDOM.close(); }
});

it.each(["new", "b"])("reload restores only the text while opening %s", async id => {
  const h = bootChat();
  const next = bootWebview({ beforeScripts(w) {
    Object.assign(w, { grokDesktopShell: true });
    w.document.body.classList.add("desk");
    if (id === "b") h.openB();
    else h.newHere();
    h.typeDraft();
    h.enter();
    h.window.dispatchEvent(new h.window.Event("pagehide"));
    const key = "grok.desktop.composerDrafts";
    w.sessionStorage.setItem(key, h.window.sessionStorage.getItem(key)!);
  } });
  try {
    dispatch(next.window, { type: "session", sessionId: id, provider: "grok", models: [] });
    dispatch(next.window, { type: "sessionName", sessionId: id, cwd: alpha.cwd, newChat: id === "new" });
    dispatch(next.window, { type: "setBusy", value: false });
    expect(next.doc.querySelector<HTMLTextAreaElement>("#input")!.value).toBe(prompt);
    expect(next.posted.filter(m => m.type === "send")).toEqual([]);
  } finally {
    await h.window.happyDOM.close();
    await next.window.happyDOM.close();
  }
});

it("keeps immediate New sends on a host without draft replies", async () => {
  const h = bootChat({ capable: false });
  try {
    h.newHere();
    h.typeDraft();
    h.enter();
    expect(h.requests()).toEqual([{ type: "send", text: prompt }]);
    h.identify("new", alpha.cwd);
    expect(h.requests()).toHaveLength(1);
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

it.each([true, false])("opens a listed empty chat with draft replies supported: %s", async capable => {
  const h = bootChat({ capable, watchdogMs: capable ? undefined : 100 });
  const empty = { ...conversation("empty", alpha.cwd), numMessages: 0 };
  try {
    h.list("a", [conversation("a", alpha.cwd), empty]);
    click(h.window, h.doc.querySelector("#new-btn")!);
    const draftId = h.posted.find(msg => msg.type === "newSession")?.draftId;
    expect(draftId).toBeTruthy();
    h.typeDraft();
    if (capable) {
      h.expectWaiting();
      h.frame({ type: "composerDraftSession", draftId: "another-tab", sessionId: "empty" });
      h.expectWaiting();
      h.identify("empty", alpha.cwd);
      h.frame({ type: "setBusy", value: false });
      h.expectWaiting();
      h.frame({ type: "composerDraftSession", draftId, sessionId: "empty" });
      expect(h.requests()).toEqual([{ type: "send", sessionId: "empty", text: prompt }]);
      expect(h.input.value).toBe("");
      return;
    }
    expect(h.button.disabled).toBe(false);
    h.identify("empty", alpha.cwd);
    h.frame({ type: "setBusy", value: false });
    await new Promise(resolve => setTimeout(resolve, 120));
    expect(h.input.value).toBe(prompt);
    h.enter();
    expect(h.requests()).toEqual([{ type: "send", text: prompt }]);
  } finally { await h.window.happyDOM.close(); }
});

it("does not hold Send on a host whose draft reply can come before the chat opens", async () => {
  // Hosts from 4.14 to 4.17 answer a reused empty chat before opening it, or
  // not at all when the view has no conversation bound. Send there behaves as
  // it did before the wait existed.
  const h = bootChat({ bound: false, projectNew: false });
  const empty = { ...conversation("empty", alpha.cwd), numMessages: 0 };
  try {
    h.list("a", [conversation("a", alpha.cwd), empty]);
    click(h.window, h.doc.querySelector("#new-btn")!);
    const draftId = h.posted.find(msg => msg.type === "newSession")?.draftId;
    expect(draftId).toBeTruthy();
    h.typeDraft();
    expect(h.button.disabled).toBe(false);
    expect(h.button.title).not.toBe("Opening the conversation…");
    h.frame({ type: "composerDraftSession", draftId, sessionId: "empty" });
    h.identify("empty", alpha.cwd);
    h.frame({ type: "setBusy", value: false });
    expect(h.input.value).toBe(prompt);
    h.enter();
    expect(h.requests()).toEqual([{ type: "send", text: prompt }]);
  } finally { await h.window.happyDOM.close(); }
});

it.each([false, true])("keeps text typed during a New taking over a minute (remote: %s)", async remote => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  const h = bootChat({ remote });
  try {
    h.frame({ type: "providerState", providers: [{ id: "deepseek", connected: true }] });
    h.identify("a", alpha.cwd, "deepseek", true);
    if (remote) h.link(true);
    h.typeDraft("Draft for A");
    h.newHere();
    const request = h.posted.find(msg => msg.type === "newSession")!;
    expect(request.draftId).toBeTruthy();
    h.frame({ type: "clearMessages" });
    h.frame({ type: "sessionTarget", provider: "deepseek" });
    h.frame({ type: "setBusy", value: true, locked: true });
    h.typeDraft();
    vi.advanceTimersByTime(68_000);
    h.expectWaiting();
    h.identify("new", alpha.cwd, "deepseek");
    h.frame({ type: "setBusy", value: false });
    h.frame({ type: "composerDraftSession", draftId: request.draftId, sessionId: "new" });
    expect(h.input.value).toBe(remote ? prompt : "");
    expect(h.button.disabled).toBe(false);
    expect(h.requests()).toEqual(remote ? [] : [{ type: "send", sessionId: "new", text: prompt }]);
    h.identify("a", alpha.cwd, "deepseek", true);
    expect(h.input.value).toBe("Draft for A");
    h.identify("new", alpha.cwd, "deepseek");
    expect(h.input.value).toBe(remote ? prompt : "");
  } finally {
    vi.useRealTimers();
    await h.window.happyDOM.close();
  }
});

it("keeps a phone New in its requested project during a locked startup", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  const h = bootChat({ remote: true });
  try {
    h.link(true);
    h.typeDraft("Draft for A");
    h.newInBeta();
    const request = h.posted.find(msg => msg.type === "selectRepo")!;
    expect(request).toEqual({ type: "selectRepo", cwd: beta.cwd, newSession: true, draftId: expect.any(String) });
    h.repos(beta.cwd);
    h.frame({ type: "clearMessages" });
    h.frame({ type: "setBusy", value: true, locked: true });
    h.typeDraft();
    vi.advanceTimersByTime(68_000);
    h.expectWaiting();
    h.identify("new-beta", beta.cwd);
    h.frame({ type: "setBusy", value: false });
    h.frame({ type: "composerDraftSession", draftId: request.draftId, sessionId: "new-beta" });
    expect(h.input.value).toBe(prompt);
    expect(h.button.disabled).toBe(false);
    h.identify("a", alpha.cwd, "grok", true);
    expect(h.input.value).toBe("Draft for A");
    h.identify("b", alpha.cwd, "grok", true);
    expect(h.input.value).toBe("");
    h.identify("new-beta", beta.cwd);
    expect(h.input.value).toBe(prompt);
    expect(h.requests()).toEqual([]);
  } finally {
    vi.useRealTimers();
    await h.window.happyDOM.close();
  }
});

it("releases Send when the New reply arrives with another chat open in VS Code", async () => {
  const h = bootChat({ vscode: true });
  try {
    click(h.window, h.doc.getElementById("new-btn")!);
    const draftId = h.posted.find(msg => msg.type === "newSession")?.draftId;
    expect(draftId).toBeTruthy();
    h.frame({ type: "clearMessages" });
    h.frame({ type: "setBusy", value: true, locked: true });
    h.typeDraft();
    h.expectWaiting();
    // VS Code's separate Projects view changes the focused conversation.
    // There is no navigation gesture in the chat webview itself.
    h.frame({ type: "clearMessages" });
    h.identify("b", alpha.cwd, "grok", true);
    h.list("b");
    h.frame({ type: "setBusy", value: false });
    h.frame({ type: "composerDraftSession", draftId, sessionId: "new" });
    expect(h.button.disabled).toBe(false);
    expect(h.button.title).toBe("Send");
    h.identify("new", alpha.cwd);
    h.frame({ type: "setBusy", value: false });
    expect(h.input.value).toBe(prompt);
    expect(h.requests()).toEqual([]);
  } finally { await h.window.happyDOM.close(); }
});

it("keeps the composer editable after an unlocked New is refused for onboarding", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  const h = bootChat({ vscode: true, initialSession: false });
  try {
    h.frame({ type: "providerState", providers: [{ id: "grok", connected: false }] });
    click(h.window, h.doc.getElementById("new-btn")!);
    expect(h.posted).toContainEqual({ type: "newSession", draftId: expect.any(String) });
    h.typeDraft();
    h.frame({ type: "clearMessages" });
    h.frame({ type: "setBusy", value: false });
    h.frame({ type: "onboarding", state: "connect-agent", provider: "grok" });
    vi.advanceTimersByTime(59_999);
    h.enter();
    expect(h.button.title).toBe("Opening the conversation…");
    expect(h.button.disabled).toBe(true);
    expect(h.requests()).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(h.input.value).toBe(prompt);
    expect(h.button.disabled).toBe(false);
    expect(h.button.title).toBe("Send");
    // Connecting a provider starts the first chat without a New draft reply.
    h.frame({ type: "providerState", providers: [{ id: "grok", connected: true }] });
    h.frame({ type: "clearMessages" });
    h.frame({ type: "setBusy", value: true, locked: true });
    h.identify("connected", alpha.cwd);
    h.frame({ type: "setBusy", value: false });
    expect(h.input.value).toBe(prompt);
    expect(h.button.disabled).toBe(false);
    expect(h.requests()).toEqual([]);
  } finally {
    vi.useRealTimers();
    await h.window.happyDOM.close();
  }
});

it.each([false, true])("keeps the legacy New watchdog fallback (draft replies: %s)", async capable => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  const h = bootChat({ capable, bound: false });
  try {
    h.typeDraft("Draft for A");
    click(h.window, h.doc.getElementById("new-btn")!);
    const draftId = h.posted.find(msg => msg.type === "newSession")?.draftId;
    expect(draftId).toBeTruthy();
    expect(h.input.value).toBe("");
    h.frame({ type: "setBusy", value: true, locked: true });
    h.typeDraft();
    vi.advanceTimersByTime(59_999);
    expect(h.input.value).toBe(prompt);
    vi.advanceTimersByTime(1);
    expect(h.input.value).toBe(`Draft for A\n\n${prompt}`);
    h.frame({ type: "setBusy", value: false });
    h.identify("late", alpha.cwd);
    if (capable) h.frame({ type: "composerDraftSession", draftId, sessionId: "late" });
    expect(h.input.value).toBe("");
    h.identify("a", alpha.cwd);
    expect(h.input.value).toBe(`Draft for A\n\n${prompt}`);
    expect(h.requests()).toEqual([]);
  } finally {
    vi.useRealTimers();
    await h.window.happyDOM.close();
  }
});

it("aborts a locked New at ten minutes even if the host never clears the lock", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  const h = bootChat();
  try {
    h.typeDraft("Draft for A");
    h.newHere();
    const draftId = h.posted.find(msg => msg.type === "newSession")?.draftId;
    expect(draftId).toBeTruthy();
    h.frame({ type: "clearMessages" });
    h.frame({ type: "setBusy", value: true, locked: true });
    h.typeDraft();
    vi.advanceTimersByTime(10 * 60_000 - 1);
    h.expectWaiting();
    vi.advanceTimersByTime(1);
    expect(h.input.value).toBe(`Draft for A\n\n${prompt}`);
    expect(h.button.title).toBe("Initializing…");
    h.frame({ type: "setBusy", value: false });
    expect(h.button.disabled).toBe(false);
    h.identify("late", alpha.cwd);
    h.frame({ type: "composerDraftSession", draftId, sessionId: "late" });
    expect(h.input.value).toBe("");
    h.identify("a", alpha.cwd);
    expect(h.input.value).toBe(`Draft for A\n\n${prompt}`);
    expect(h.requests()).toEqual([]);
  } finally {
    vi.useRealTimers();
    await h.window.happyDOM.close();
  }
});

it("takes the ordinary abort path on the next New watchdog tick after the lock clears", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  const h = bootChat();
  try {
    h.newHere();
    expect(h.posted).toContainEqual({ type: "newSession", draftId: expect.any(String) });
    h.frame({ type: "clearMessages" });
    h.frame({ type: "setBusy", value: true, locked: true });
    h.typeDraft();
    vi.advanceTimersByTime(68_000);
    h.expectWaiting();
    h.frame({ type: "setBusy", value: false });
    vi.advanceTimersByTime(51_999);
    h.expectWaiting();
    vi.advanceTimersByTime(1);
    expect(h.button.disabled).toBe(false);
    expect(h.input.value).toBe(prompt);
    expect(h.requests()).toEqual([]);
  } finally {
    vi.useRealTimers();
    await h.window.happyDOM.close();
  }
});

it("unlocks the displayed composer at the watchdog and keeps the resume's draft with its conversation", async () => {
  const h = bootChat({ watchdogMs: 5 });
  try {
    h.typeDraft("Draft for A");
    h.openB();
    h.typeDraft();
    h.expectWaiting();
    await vi.waitFor(() => expect(h.doc.querySelector(".rail-session.active")?.getAttribute("data-session-id")).toBe("a"));
    // A very slow host can still answer after this point. Let the displayed
    // conversation send again instead of waiting indefinitely for that answer.
    // What was typed for B stays B's draft: B is a real conversation.
    expect(h.button.disabled).toBe(false);
    expect(h.input.value).toBe("Draft for A");
    expect(h.requests()).toEqual([]);
    h.identify("b", alpha.cwd);
    expect(h.button.disabled).toBe(false);
    expect(h.input.value).toBe(prompt);
    expect(h.requests()).toEqual([]);
  } finally { await h.window.happyDOM.close(); }
});

it("names the displayed chat on a linked send after the open watchdog", async () => {
  const h = bootChat({ watchdogMs: 5, remote: true });
  try {
    h.typeDraft("Draft for A");
    h.openB();
    await vi.waitFor(() => expect(h.doc.querySelector(".rail-session.active")?.getAttribute("data-session-id")).toBe("a"));
    h.enter();
    expect(h.requests()).toEqual([expect.objectContaining({ type: "send", text: "Draft for A", sessionId: "a" })]);
  } finally { await h.window.happyDOM.close(); }
});

it("marks a linked first prompt even after the open watchdog", async () => {
  const h = bootChat({ watchdogMs: 5, remote: true });
  try {
    h.identify("a", alpha.cwd, "grok", false);
    h.typeDraft("Draft for New");
    h.openB();
    await vi.waitFor(() => expect(h.doc.querySelector(".rail-session.active")?.getAttribute("data-session-id")).toBe("a"));
    h.enter();
    expect(h.requests()).toEqual([expect.objectContaining({ type: "send", text: "Draft for New", firstPrompt: true })]);
  } finally { await h.window.happyDOM.close(); }
});

it("rejects catalog history before the active name and transcript arrive on an older host", () => {
  const h = bootChat({ remote: true, bound: false });
  h.identify("a", alpha.cwd, "grok", false);
  h.list("b", [conversation("b", alpha.cwd)]);
  expect((h.window as any).__grokWaitingNewChat()).toBe(false);
});

it("recognizes an empty chat on a draft-binding host without the New marker", () => {
  const h = bootChat({ remote: true });
  h.list("empty", [{ ...conversation("empty", alpha.cwd), numMessages: 0 }]);
  h.frame({ type: "sessionName", sessionId: "empty", name: "New session", cwd: alpha.cwd });
  expect((h.window as any).__grokWaitingNewChat()).toBe(true);
  // Named by someone, so a waiting first message must not land in it.
  h.list("empty", [{ ...conversation("empty", alpha.cwd), numMessages: 0, customName: "Tax return" }]);
  expect((h.window as any).__grokWaitingNewChat()).toBe(false);
});

it("shows the first agent's own modes again when an offline pick comes back to it", () => {
  const h = bootChat({ remote: true });
  const w = h.window as any;
  expect(w.__grokShownMode()).toBeUndefined();
  h.frame({ type: "providerState", providers: [{ id: "muse", connected: true }, { id: "codex", connected: true }] });
  h.frame({ type: "session", sessionId: "a", provider: "muse", currentModelId: "muse-model", models: [
    { modelId: "muse-model", name: "Muse", provider: "muse" }, { modelId: "codex-model", name: "Codex", provider: "codex" }] });
  h.frame({ type: "modeChanged", modeId: "agent", modes: ["yolo", "agent", "onRequest"] });
  w.__grokPreviewHeldPicker({ type: "setMode", modeId: "yolo" });
  w.__grokPreviewHeldPicker({ type: "setModel", provider: "codex", modelId: "codex-model" });
  w.__grokPreviewHeldPicker({ type: "setModel", provider: "muse", modelId: "muse-model" });
  w.__grokShowHeldMode("yolo");
  expect([w.__grokShownMode(), w.__grokConfirmedMode()]).toEqual(["yolo", "agent"]);
  expect(h.doc.querySelector(".compact-mode-warning")?.textContent).toContain("Allow all");
  w.__grokShowHeldMode();
  expect(w.__grokShownMode()).toBe("agent");
});

it("waits for the active identity before declaring a catalogued empty chat New", () => {
  const h = bootChat({ remote: true, bound: false });
  h.list("empty", [{ ...conversation("empty", alpha.cwd), numMessages: 0 }]);
  expect((h.window as any).__grokWaitingNewChat()).toBeNull();
});

it.each([[true, true], [false, true], [true, false], [false, false]])(
  "sends the first DeepSeek prompt (reply first %s, early Enter %s)", async (replyFirst, early) => {
  const h = bootChat();
  try {
    h.frame({ type: "providerState", providers: [{ id: "deepseek", connected: true }] });
    h.identify("a", alpha.cwd, "deepseek", true);
    h.newHere();
    h.typeDraft();
    if (early) h.expectWaiting();
    h.frame({ type: "clearMessages" });
    h.frame({ type: "sessionTarget", provider: "deepseek" });
    const draftId = h.posted.find(msg => msg.type === "newSession")?.draftId;
    const reply = () => h.frame({ type: "composerDraftSession", sessionId: "deepseek-new", draftId });
    if (replyFirst) reply();
    h.identify("deepseek-new", alpha.cwd, "deepseek");
    if (!replyFirst) {
      reply();
      // The reply alone settles the chat, so the switcher shows without a later frame.
      if (!early) expect(h.doc.querySelector<HTMLButtonElement>("#new-project-btn")?.hidden).toBe(false);
    }
    h.frame({ type: "setBusy", value: false });
    expect(h.button.disabled).toBe(false);
    if (!early) {
      expect(h.doc.querySelector<HTMLButtonElement>("#new-project-btn")?.hidden).toBe(false);
      h.enter();
    }
    expect(h.requests()).toEqual([{ type: "send", ...(early ? { sessionId: "deepseek-new" } : {}), text: prompt }]);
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

it.each(["expired", "forwarded"])("holds a linked prompt on an older host's intermediate project chat (New %s)", async step => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  const h = bootChat({ remote: true, capable: false });
  try {
    h.newInBeta();
    Object.assign(h.window, { __grokRailNewIntent: null });
    if (step === "expired") vi.advanceTimersByTime(10_001);
    h.repos(beta.cwd);
    h.frame({ type: "clearMessages" });
    h.identify("latest", beta.cwd, "grok", true);
    if (step === "forwarded") (h.window as any).__grokLegacyRailNew("latest");
    h.list("latest", [conversation("latest", beta.cwd)]);
    h.frame({ type: "setBusy", value: false });
    h.typeDraft();
    h.expectWaiting();
    if (step === "forwarded") {
      h.frame({ type: "clearMessages" });
      h.identify("created", beta.cwd);
      h.enter();
      expect(h.requests()).toEqual([expect.objectContaining({ type: "send", text: prompt, firstPrompt: true })]);
    } else {
      vi.advanceTimersByTime(50_000);
      expect(h.doc.getElementById("session-head-title")!.textContent).toBe("LATEST");
      expect(h.input.value).toBe(prompt);
      expect(h.button.disabled).toBe(false);
      expect(h.requests()).toEqual([]);
    }
  } finally {
    vi.useRealTimers();
    await h.window.happyDOM.close();
  }
});

it("waits through the legacy project selection for the second leg's draft reply", async () => {
  const h = bootChat({ remote: true, projectNew: false });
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
    const draftId = (h.window as unknown as { __grokLegacyRailNew(id: string): string }).__grokLegacyRailNew("latest");
    expect(draftId).toBeTruthy();
    h.list("latest", [latest, empty]);
    h.expectWaiting();
    h.frame({ type: "clearMessages" });
    h.identify("empty", beta.cwd);
    h.frame({ type: "setBusy", value: false });
    h.expectWaiting();
    h.frame({ type: "composerDraftSession", draftId, sessionId: "empty" });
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

it("remembers the displayed conversation again after a refused cross-project open", async () => {
  const h = bootChat({ remote: true });
  try {
    h.link(true);
    const storage = h.window.sessionStorage;
    const key = Object.keys(storage).find(key => key.startsWith("grok.remote.tabSession:"))!;
    const remembered = storage.getItem(key);
    expect(remembered).toContain('"id":"a"');
    const other = { ...conversation("other", beta.cwd), projectCwd: beta.cwd, updatedAt: Date.now() };
    h.frame({ type: "recentSessions", entries: [other] });
    click(h.window, h.doc.querySelector('#projects-rail [data-session-id="other"]')!);
    expect(h.posted).toContainEqual(expect.objectContaining({ type: "resumeSession", id: "other", claim: true }));
    expect(storage.getItem(key)).toBeNull();
    h.frame({ type: "error", resumeFailed: { id: "other" }, text: "Could not restore the conversation." });
    expect(storage.getItem(key)).toBe(remembered);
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
    h.expectWaiting();
    h.link(false);
    expect(h.input.value).toBe(prompt);
  } finally { await h.window.happyDOM.close(); }
});

it("keeps a bound New's draft if the link drops before the screen changes", async () => {
  const h = bootChat({ remote: true });
  try {
    h.link(true);
    h.newHere();
    h.typeDraft();
    const draftId = h.posted.find(msg => msg.type === "newSession")?.draftId;
    h.frame({ type: "composerDraftSession", draftId, sessionId: "unlisted" });
    expect(h.button.disabled).toBe(false);
    h.link(false);
    expect(h.input.value).toBe(prompt);
  } finally { await h.window.happyDOM.close(); }
});

it("keeps a failed opening's draft through a switch back to A", async () => {
  const h = bootChat();
  try {
    h.typeDraft("only for A");
    h.openB();
    h.frame({ type: "sessionOpening", sessionId: "b" });
    const preview = { sessionId: "b", messages: [{ type: "userMessage", text: "B history" }] };
    h.frame({ type: "clearMessages", preview });
    h.frame({ type: "setBusy", value: true, locked: true });
    h.typeDraft();
    h.enter();
    h.frame({ type: "setBusy", value: false });
    h.frame({ type: "error", sessionId: "b", text: "Start failed" });
    h.frame({ type: "sessionOpening", sessionId: "b", failed: true });
    expect.soft(h.requests()).toEqual([]);
    expect.soft(h.input.value).toBe(prompt);
    h.frame({ type: "clearMessages" });
    h.identify("a", alpha.cwd);
    expect.soft(h.input.value).toBe("only for A");
    h.frame({ type: "clearMessages", preview });
    h.identify("b", alpha.cwd);
    h.frame({ type: "setBusy", value: false });
    expect(h.input.value).toBe(prompt);
  } finally { await h.window.happyDOM.close(); }
});

it("retries B with its saved text after a failed replay before sessionName", async () => {
  const h = bootChat();
  try {
    h.typeDraft("A draft");
    h.openB();
    h.frame({ type: "clearMessages", preview: { sessionId: "b", messages: [{ type: "userMessage", text: "B history" }] } });
    h.frame({ type: "setBusy", value: true, locked: true });
    h.frame({ type: "historyReplay", active: true });
    h.typeDraft();
    h.expectWaiting();
    h.frame({ type: "historyReplay", active: false, failed: true });
    h.frame({ type: "setBusy", value: false });
    h.frame({ type: "error", text: "Load failed", sessionId: "b" });
    h.frame({ type: "sessionOpening", sessionId: "b", failed: true });
    expect(h.requests()).toEqual([]);
    h.enter();
    expect(h.requests()).toEqual([{ type: "send", text: prompt, sessionId: "b" }]);
  } finally { await h.window.happyDOM.close(); }
});

it("names an existing chat on an ordinary desktop send", async () => {
  const h = bootChat();
  try {
    h.typeDraft();
    h.enter();
    expect(h.requests()).toEqual([{ type: "send", sessionId: "a", text: prompt }]);
  } finally { await h.window.happyDOM.close(); }
});

it("still names B when retrying a failed open without a kept copy", async () => {
  const h = bootChat();
  try {
    h.typeDraft("only for A");
    h.openB();
    h.frame({ type: "clearMessages", resumeId: "b" });
    h.frame({ type: "setBusy", value: false });
    h.frame({ type: "error", text: "Worktree is being removed", sessionId: "b" });
    h.frame({ type: "sessionOpening", sessionId: "b", failed: true });
    expect(h.input.value).toBe("");
    h.typeDraft();
    h.enter();
    expect(h.requests()).toEqual([{ type: "send", text: prompt, sessionId: "b" }]);
  } finally { await h.window.happyDOM.close(); }
});

it("shows no preview of a chat the person has already clicked away from", async () => {
  const h = bootChat();
  try {
    h.openB();
    (h.doc.querySelector('.rail-session[data-session-id="a"], .rail-session') as HTMLElement).click();
    h.frame({ type: "clearMessages", preview: { sessionId: "b", messages: [{ type: "userMessage", text: "B history" }] } });
    expect(h.doc.getElementById("messages")!.textContent).not.toContain("B history");
  } finally { await h.window.happyDOM.close(); }
});

it("comes back to the chat on screen when the link drops during its preview", async () => {
  const h = bootChat({ remote: true });
  const remembered = () => Object.entries({ ...h.window.sessionStorage }).filter(([key]) => key.startsWith("grok.remote.tabSession:"))
    .map(([, value]) => JSON.parse(String(value)).id);
  try {
    expect(remembered()).toEqual(["a"]);
    h.openB();
    h.frame({ type: "clearMessages", preview: { sessionId: "b", messages: [{ type: "userMessage", text: "B history" }] } });
    expect(remembered()).toEqual(["b"]);
    h.frame({ type: "error", text: "The link dropped." });
    expect(remembered()).toEqual(["b"]);
  } finally { await h.window.happyDOM.close(); }
});

it("returns a worktree chat to its project, and can send again after its agent failed to start", async () => {
  const h = bootChat({ remote: true });
  const remembered = () => JSON.parse(h.window.sessionStorage.getItem(
    Object.keys(h.window.sessionStorage).find(key => key.startsWith("grok.remote.tabSession:"))!)!);
  try {
    h.list("a", [conversation("a", alpha.cwd), conversation("wt", "/work/trees/wt")]);
    click(h.window, h.doc.getElementById("history-btn")!);
    click(h.window, [...h.doc.querySelectorAll("#history-popover .history-row")].find(row => /wt/i.test(row.textContent!))!);
    h.frame({ type: "clearMessages", resumeId: "wt" });
    expect(remembered()).toEqual({ id: "wt", cwd: "/work/trees/wt", repoCwd: alpha.cwd });
    h.frame({ type: "setBusy", value: false });
    h.frame({ type: "error", text: "Start failed", sessionId: "wt" });
    h.typeDraft();
    h.enter();
    expect(h.requests()).toEqual([expect.objectContaining({ type: "send", text: prompt, sessionId: "wt" })]);
    expect(h.requests()[0]).not.toHaveProperty("firstPrompt");
  } finally { await h.window.happyDOM.close(); }
});

it("treats a reopened chat without any messages as new once its agent has started", async () => {
  const h = bootChat({ remote: true });
  try {
    h.openB();
    h.frame({ type: "clearMessages", resumeId: "b" });
    h.frame({ type: "historyReplay", active: true });
    h.frame({ type: "historyReplay", active: false });
    h.identify("b", alpha.cwd, "grok", false);
    h.frame({ type: "setBusy", value: false });
    h.typeDraft();
    h.enter();
    expect(h.requests()).toEqual([expect.objectContaining({ type: "send", text: prompt, firstPrompt: true })]);
  } finally { await h.window.happyDOM.close(); }
});

it("keeps the sign-in panel after a preview with one is replaced", async () => {
  const h = bootChat();
  try {
    h.openB();
    h.frame({ type: "clearMessages", preview: { sessionId: "b", messages: [{ type: "userMessage", text: "B history" }] } });
    h.frame({ type: "historyReplay", active: true });
    h.frame({ type: "onboarding", state: "auth-required", platform: "win32", provider: "grok" });
    expect(h.doc.getElementById("welcome-onboarding")!.parentElement!.id).toBe("messages");
    h.frame({ type: "userMessage", text: "B history" });
    h.frame({ type: "historyReplay", active: false });
    await new Promise(resolve => h.window.requestAnimationFrame(resolve));
    expect(h.doc.getElementById("welcome-onboarding")!.parentElement!.id).toBe("welcome");
  } finally { await h.window.happyDOM.close(); }
});

it("sends once after the idle preview is replaced, even with the same prompt", async () => {
  const h = bootChat();
  try {
    h.openB();
    h.frame({ type: "sessionOpening", sessionId: "b" });
    h.frame({ type: "clearMessages", preview: { sessionId: "b", messages: [{ type: "userMessage", text: prompt }] } });
    h.frame({ type: "setBusy", value: true, locked: true });
    h.frame({ type: "historyReplay", active: true });
    h.typeDraft();
    h.expectWaiting();
    h.frame({ type: "userMessageChunk", text: prompt });
    h.frame({ type: "messageChunk", text: "old answer" });
    h.frame({ type: "historyReplay", active: false });
    h.identify("b", alpha.cwd);
    expect(h.requests()).toEqual([]);
    h.frame({ type: "setBusy", value: false });
    expect(h.requests()).toEqual([{ type: "send", sessionId: "b", text: prompt }]);
    h.frame({ type: "userMessage", text: prompt });
    expect([...h.doc.querySelectorAll("#messages .msg")].map(el => el.classList[1])).toEqual(["user", "agent", "user"]);
  } finally { await h.window.happyDOM.close(); }
});
