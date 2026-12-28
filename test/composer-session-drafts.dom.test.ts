import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { bootWebview, click, dispatch } from "./webview-harness";
import { GrokSidebar } from "../src/sidebar";
import { Session } from "../src/session";

it.each(["a", "b"])("keeps a parked draft scoped to A when a linked restore opens %s first", first => {
  const { window, doc } = bootWebview({ remote: true });
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  doc.body.classList.add("identity-restoring");
  dispatch(window, { type: "restoreComposer", sessionId: "a", text: "parked", draft: true, chips: [
    { id: "file", path: "/repo/file.txt", relPath: "file.txt", kind: "file", hidden: false },
  ] });
  expect(input.value).toBe("");
  dispatch(window, { type: "sessionName", sessionId: first, name: first });
  doc.body.classList.remove("identity-restoring");
  if (first === "b") {
    expect(input.value).toBe("");
    expect(doc.getElementById("attachments")!.textContent).not.toContain("file.txt");
    dispatch(window, { type: "sessionName", sessionId: "a", name: "A" });
  }
  expect(input.value).toBe("parked");
  expect(doc.getElementById("attachments")!.textContent).toContain("file.txt");
});

describe("a project's unsent first prompt", () => {
  it.each(["new", "fork"])("keeps a named Antigravity fork's edit separate from New, starting with %s", first => {
    const h = bootWebview({ vscode: true });
    const input = h.doc.querySelector<HTMLTextAreaElement>("#input")!;
    const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
      sessionCwd: () => "/repo", resolveLocalRepoTarget: () => undefined,
      state: { get: () => ({ fork: { customName: "(Fork) Source", agyForkHandoff: "context" } }) },
      turnForkSupported: () => false, supportsManagedWorktrees: () => false,
      postLocal: (frame: object) => dispatch(h.window, frame),
      postDesktopMainDraftScope: () => {}, emitEditorSession: () => {}, sendRemoteSession: () => {},
    });
    const open = (id: string) => {
      const session = new Session();
      session.activeSessionId = id;
      session.provider = "agy";
      sidebar.focused = session;
      sidebar.postSessionName(session, id === "fork" ? "(Fork) Source" : "New session");
    };
    const edit = () => dispatch(h.window, { type: "restoreComposer", sessionId: "fork", text: "edited prompt", draft: true });
    if (first === "new") {
      open("new");
      input.value = "unsent New";
      open("fork");
      expect(input.value).toBe("");
      edit();
    } else {
      open("fork");
      edit();
      open("new");
      expect(input.value).toBe("");
      input.value = "unsent New";
    }
    open("new-again");
    expect(input.value).toBe("unsent New");
    open("fork");
    expect(input.value).toBe("edited prompt");
  });

  it.each(["vscode", "desktop", "remote"])("survives empty-session replacement and leaving New on %s", surface => {
    const { window, doc } = bootWebview({
      vscode: surface === "vscode", remote: surface === "remote",
      beforeScripts: win => { (win as any).grokDesktopShell = surface === "desktop"; },
    });
    const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
    const bind = (id: string, cwd: string, empty: boolean) => {
      dispatch(window, { type: "clearMessages" });
      dispatch(window, { type: "sessions", entries: [], activeId: id });
      dispatch(window, { type: "sessionName", sessionId: id, name: empty ? "New session" : id, cwd,
        ...(empty ? { newChat: true } : { hasHistory: true }) });
      dispatch(window, { type: "setBusy", value: false });
    };
    bind("grok", "/repo", true);
    input.value = "first prompt";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    bind("claude", "/repo", true);
    expect(input.value).toBe("first prompt");
    bind("history", "/repo", false);
    expect(input.value).toBe("");
    bind("other-new", "/other", true);
    expect(input.value).toBe("");
    bind("worktree-new", "/repo-worktree", true);
    expect(input.value).toBe("");
    bind("new-again", "/repo", true);
    expect(input.value).toBe("first prompt");
  });

  it.each([false, true])("returns an abandoned edit to its project's New draft (catalog first: %s)", catalogFirst => {
    const h = bootWebview({ remote: true });
    const input = h.doc.querySelector<HTMLTextAreaElement>("#input")!;
    const open = (id: string, cwd: string, newChat: boolean, draftKey?: string) => {
      dispatch(h.window, { type: "clearMessages" });
      if (catalogFirst) dispatch(h.window, { type: "sessions", activeId: id, entries: [] });
      dispatch(h.window, { type: "sessionName", sessionId: id, cwd, name: id, newChat, hasHistory: !newChat, draftKey });
    };
    open("new", "/repo", true);
    input.value = "Parked first prompt";
    open("source", "/repo", false);
    open("edit", "/repo", true, "unique-edit");
    dispatch(h.window, { type: "restoreComposer", sessionId: "edit", text: "Original edit", draft: true });
    expect(input.value).toBe("Original edit");
    input.value = "Rewritten edit";
    open("replacement", "/repo", true, "unique-edit");
    expect(input.value).toBe("Rewritten edit");
    open("source", "/repo", false);
    expect(input.value).toBe("");
    open("other", "/other", true);
    expect(input.value).toBe("");
    open("new-again", "/repo", true);
    expect(input.value).toBe("Parked first prompt\n\nRewritten edit");
    h.window.close();
  });

  it("recovers the first prompt after the host deletes an abandoned blank chat", () => {
    const { window, doc, posted } = bootWebview({ remote: true });
    const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
    dispatch(window, { type: "initialState", cwd: "/repo", capabilities: { composerDraftSession: true, composerDraftSessionBound: true } });
    dispatch(window, { type: "sessionName", sessionId: "blank", name: "New session", cwd: "/repo", newChat: true });
    input.value = "unsent first prompt";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    dispatch(window, { type: "sessionName", sessionId: "history", name: "Existing", cwd: "/repo", hasHistory: true });
    dispatch(window, { type: "sessionRemoved", id: "blank", cwd: "/repo" });
    expect(input.value).toBe("");
    click(window, doc.getElementById("new-btn")!);
    const draftId = posted.findLast(message => message.type === "newSession")?.draftId;
    expect(draftId).toBeTruthy();
    dispatch(window, { type: "clearMessages" });
    dispatch(window, { type: "sessionName", sessionId: "fresh", name: "New session", cwd: "/repo", newChat: true });
    dispatch(window, { type: "composerDraftSession", draftId, sessionId: "fresh" });
    expect(input.value).toBe("unsent first prompt");
  });

  it("recovers the key and its chosen destination when New restores a project's first prompt", () => {
    const { window, doc, posted } = bootWebview({ vscode: true, beforeScripts(window) {
      for (const script of ["chat-secret-formats.js", "chat-secrets.js"]) {
        window.eval(readFileSync(new URL("../media/" + script, import.meta.url), "utf8"));
      }
    } });
    const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
    const open = (id: string, newChat: boolean) => {
      dispatch(window, { type: "clearMessages" });
      dispatch(window, { type: "sessionName", sessionId: id, name: id, cwd: "/repo", newChat, hasHistory: !newChat });
      dispatch(window, { type: "setBusy", value: false });
    };
    dispatch(window, { type: "initialState", cwd: "/repo", capabilities: { chatSecrets: true } });
    open("blank", true);
    const sample = ["K7nP4f9RvSaW2q", "rL2gK73PaE06Nv", "j9TQ"].join("");
    const event = Object.assign(new window.Event("paste", { cancelable: true }), {
      clipboardData: { getData: () => "APP_TOKEN=" + sample },
    });
    input.dispatchEvent(event as any);
    const change = [...doc.querySelectorAll(".secret-strip button")].find(el => el.textContent === "Change")!;
    click(window, change);
    const file = doc.querySelectorAll<HTMLInputElement>(".secret-strip-fields input")[1];
    file.value = "sub/.env.local";
    file.dispatchEvent(new window.Event("input") as any);
    open("history", false);
    dispatch(window, { type: "sessionRemoved", id: "blank", cwd: "/repo" });
    open("fresh", true);
    expect(input.value === "APP_TOKEN=Key••••").toBe(true);
    click(window, doc.querySelector("#send-btn")!);
    const save = posted.find(msg => msg.type === "chatSecretAction" && msg.action === "save");
    expect(save?.file).toBe("sub/.env.local");
    expect(save?.sessionId === "fresh" && save.value === sample).toBe(true);
    dispatch(window, { type: "chatSecretResult", requestId: save?.requestId, status: "saved" });
  });

  it("keeps drafts for older hosts that only report a blank title by session id", () => {
    const h = bootWebview({ vscode: true });
    const input = h.doc.querySelector<HTMLTextAreaElement>("#input")!;
    const open = (id: string) => {
      dispatch(h.window, { type: "sessions", activeId: id, entries: [{ id, cwd: "/repo", displayName: "New session", updatedAt: 1, numMessages: 0 }] });
      dispatch(h.window, { type: "sessionName", sessionId: id, name: "New session", cwd: "/repo" });
    };
    open("old-one");
    input.value = "older host draft";
    open("old-two");
    expect(input.value).toBe("");
    open("old-one");
    expect(input.value).toBe("older host draft");
  });

  it("pressing New again retains a draft in its own pane only", () => {
    const main = bootWebview({ remote: true });
    const beside = bootWebview({ remote: true, beforeScripts: win => {
      (win as any).grokBrowserChat = {};
    } });
    const mainInput = main.doc.querySelector<HTMLTextAreaElement>("#input")!;
    const besideInput = beside.doc.querySelector<HTMLTextAreaElement>("#input")!;
    const name = (h: typeof main, id: string) => dispatch(h.window, {
      type: "sessionName", sessionId: id, cwd: "/repo", name: "New session", newChat: true,
    });
    dispatch(main.window, { type: "initialState", cwd: "/repo", capabilities: { composerDraftSession: true, composerDraftSessionBound: true } });
    name(main, "main");
    name(beside, "beside");
    mainInput.value = "Main draft";
    besideInput.value = "Pane draft";
    click(main.window, main.doc.getElementById("new-btn")!);
    const draftId = main.posted.findLast(message => message.type === "newSession")?.draftId;
    expect(draftId).toBeTruthy();
    name(main, "main-again");
    dispatch(main.window, { type: "composerDraftSession", draftId, sessionId: "main-again" });
    expect(mainInput.value).toBe("Main draft");
    expect(besideInput.value).toBe("Pane draft");
  });
});

it("restores a browser pane draft only into its confirmed composer and leaves focus alone", () => {
  const split = {
    renderer: undefined as unknown as {
      readDraft: (id: string) => string | undefined;
      restoreDraft: (id: string, value: string) => boolean;
    },
  };
  const { window, doc } = bootWebview({
    remote: true,
    beforeScripts: win => Object.assign(win, { grokBrowserChat: split }),
  });
  dispatch(window, {
    type: "sessions", activeId: "side", offset: 0, dots: {},
    entries: [{ id: "side", displayName: "Side", cwd: "/repo", updatedAt: 1, numMessages: 2 }],
  });
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  const other = doc.querySelector<HTMLButtonElement>("#history-btn")!;
  other.focus();
  expect(split.renderer.restoreDraft("other", "Wrong draft")).toBe(false);
  expect(split.renderer.readDraft("other")).toBeUndefined();
  expect(split.renderer.restoreDraft("side", "Draft for the promoted chat")).toBe(true);
  expect(input.value).toBe("Draft for the promoted chat");
  expect(doc.activeElement).toBe(other);
});

it("lists a browser pane's unsent drafts, the composer's own included", () => {
  const split = { renderer: undefined as unknown as { readDrafts: () => [string, string][] } };
  const { window, doc } = bootWebview({
    remote: true,
    beforeScripts: win => Object.assign(win, { grokBrowserChat: split }),
  });
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  const focus = (sessionId: string) => dispatch(window, { type: "sessionName", sessionId, name: sessionId, cwd: "/repo" });
  focus("a");
  input.value = "left in A";
  focus("b");
  expect(split.renderer.readDrafts()).toEqual([["a", "left in A"]]);
  input.value = "typing in B";
  expect(split.renderer.readDrafts()).toEqual([["a", "left in A"], ["b", "typing in B"]]);
  // Back on A, the composer is A's draft; emptied, nothing is left to keep for it.
  focus("a");
  input.value = "";
  expect(split.renderer.readDrafts()).toEqual([["b", "typing in B"]]);
});

it("keeps what was typed while a browser pane's conversation is still opening", () => {
  const split = {
    renderer: undefined as unknown as {
      readDrafts: () => [string, string][];
      resume: (target: { id: string; cwd: string; repoCwd: string; displayName: string }) => void;
    },
  };
  const { window, doc } = bootWebview({
    remote: true,
    beforeScripts: win => Object.assign(win, { grokBrowserChat: split }),
  });
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  dispatch(window, { type: "sessionName", sessionId: "a", name: "a", cwd: "/repo" });
  // Pick another conversation; the host has not confirmed it yet when the pane closes.
  split.renderer.resume({ id: "b", cwd: "/repo", repoCwd: "/repo", displayName: "B" });
  input.value = "typed while B opens";
  expect(split.renderer.readDrafts()).toEqual([["b", "typed while B opens"]]);
});

it("keeps a new editor's draft when the selected model starts a different provider ID", () => {
  const { window, doc, posted } = bootWebview({ vscode: true,
    beforeScripts: win => { win.document.body.dataset.editorChat = "true"; },
  });
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  const identify = (sessionId: string) => dispatch(window, { type: "sessionName", sessionId, name: "New session", cwd: "/repo" });
  dispatch(window, { type: "editorChatBinding", sessionId: "grok-shell" });
  dispatch(window, { type: "editorChatBound", binding: 1 });
  identify("grok-shell");
  input.value = "Still writing my first prompt";
  input.dispatchEvent(new (window as any).Event("input", { bubbles: true }));
  // switchModel restarts the same Session in place and publishes a new id.
  dispatch(window, { type: "session", sessionId: "codex-shell", models: [], provider: "codex" });
  identify("codex-shell");
  expect(input.value).toBe("Still writing my first prompt");
  expect(posted.filter(msg => msg.type === "editorChatDraft").at(-1)?.text).toBe(input.value);
});

it("keeps the outgoing composer until the host accepts a History open", () => {
  const { window, doc, posted } = bootWebview({ vscode: true,
    beforeScripts: win => { win.document.body.dataset.editorChat = "true"; },
  });
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  const identify = (sessionId: string) => dispatch(window, { type: "sessionName", sessionId, name: sessionId, cwd: "/repo" });
  const type = (text: string) => {
    input.value = text;
    input.dispatchEvent(new (window as any).Event("input", { bubbles: true }));
  };
  const chooseB = () => {
    click(window, doc.getElementById("history-btn")!);
    dispatch(window, { type: "sessions", activeId: "a", entries: ["a", "b"].map(id => ({
      id, displayName: id, cwd: "/repo", updatedAt: 1, numMessages: 2,
    })) });
    click(window, doc.querySelector('#history-popover [data-session-id="b"]')!);
  };
  dispatch(window, { type: "editorChatBinding", sessionId: "a" });
  dispatch(window, { type: "editorChatBound", binding: 1 });
  identify("a");
  type("Draft for A");
  chooseB();
  expect(input.value).toBe("Draft for A");
  dispatch(window, { type: "sessionOpening", sessionId: "b", failed: true });
  expect(input.value).toBe("Draft for A");

  chooseB();
  dispatch(window, { type: "editorChatBinding", sessionId: "b", switchDraft: true });
  dispatch(window, { type: "restoreComposer", sessionId: "b", text: "Draft for B", draft: true });
  dispatch(window, { type: "editorChatBound", binding: 2 });
  dispatch(window, { type: "historyReplay", active: true });
  type("Draft for B plus load typing");
  identify("b");
  dispatch(window, { type: "historyReplay", active: false });
  expect(input.value).toBe("Draft for B plus load typing");
  expect(posted.filter(msg => msg.type === "editorChatDraft" && msg.binding === 2).at(-1)?.text).toBe(input.value);
});

it.each(["new", "history"])("switches the tab draft when the host accepts %s", gesture => {
  const { window, doc, posted } = bootWebview({ vscode: true,
    beforeScripts: win => { win.document.body.dataset.editorChat = "true"; },
  });
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  const type = (text: string) => {
    input.value = text;
    input.dispatchEvent(new (window as any).Event("input", { bubbles: true }));
  };
  const identify = (id: string) => dispatch(window, { type: "sessionName", sessionId: id, name: id, cwd: "/repo" });
  dispatch(window, { type: "initialState", capabilities: { composerDraftSession: true } });
  dispatch(window, { type: "editorChatBinding", sessionId: "a" });
  identify("a");
  dispatch(window, { type: "editorChatBound", binding: 1 });
  type("source draft");

  if (gesture === "new") click(window, doc.getElementById("new-btn")!);
  else {
    click(window, doc.getElementById("history-btn")!);
    dispatch(window, { type: "sessions", activeId: "a", entries: ["a", "b"].map(id => ({
      id, displayName: id, cwd: "/repo", updatedAt: 1, numMessages: 2,
    })) });
    click(window, doc.querySelector('#history-popover [data-session-id="b"]')!);
  }
  const action = posted.find(m => m.type === "editorChatAction" && (m.message as any).type === (gesture === "new" ? "newSession" : "resumeSession"));
  expect(action?.binding).toBe(1);
  expect(action?.message).not.toHaveProperty("draftId");
  expect(posted.filter(m => m.type === "editorChatDraft" && m.binding === 1).at(-1)?.text).toBe("source draft");
  expect(input.value).toBe("source draft");
  dispatch(window, { type: "editorChatBinding", sessionId: gesture === "history" ? "b" : undefined, switchDraft: true });
  expect(input.value).toBe("");
  if (gesture === "history") dispatch(window, { type: "restoreComposer", sessionId: "b", text: "destination draft", draft: true });
  dispatch(window, { type: "editorChatBound", binding: 2 });
  type([input.value, "typed while opening"].filter(Boolean).join("\n\n"));
  identify("b");
  expect(input.value).toBe(gesture === "history" ? "destination draft\n\ntyped while opening" : "typed while opening");
  expect(posted.filter(m => m.type === "editorChatDraft" && m.binding === 2).at(-1)?.text).toBe(input.value);
});

it("keeps text typed before New gets an id when the provider restarts", () => {
  const { window, doc, posted } = bootWebview({ vscode: true,
    beforeScripts: win => { win.document.body.dataset.editorChat = "true"; },
  });
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  dispatch(window, { type: "initialState", capabilities: { composerDraftSession: true } });
  dispatch(window, { type: "editorChatBinding", sessionId: "a" });
  dispatch(window, { type: "sessionName", sessionId: "a", name: "A", cwd: "/repo" });
  dispatch(window, { type: "editorChatBound", binding: 1 });
  click(window, doc.getElementById("new-btn")!);
  dispatch(window, { type: "editorChatBinding", switchDraft: true });
  dispatch(window, { type: "editorChatBound", binding: 2 });
  input.value = "Still writing my first prompt";
  input.dispatchEvent(new (window as any).Event("input", { bubbles: true }));
  expect(posted.at(-1)).toMatchObject({ type: "editorChatDraft", binding: 2, text: input.value });

  dispatch(window, { type: "editorChatBinding" });
  dispatch(window, { type: "editorChatBound", binding: 3 });
  dispatch(window, { type: "sessionName", sessionId: "new-id", name: "New", cwd: "/repo" });
  expect(input.value).toBe("Still writing my first prompt");
  click(window, doc.getElementById("send-btn")!);
  expect(posted).toContainEqual(expect.objectContaining({ type: "editorChatAction", binding: 3,
    message: expect.objectContaining({ type: "send", text: "Still writing my first prompt" }),
  }));
});

it("routes editor chat drafts and sends with the current editor binding", () => {
  const { window, doc, posted } = bootWebview({
    beforeScripts: (win) => { win.document.body.dataset.editorChat = "true"; },
  });
  const input = doc.getElementById("input") as HTMLTextAreaElement;
  const bind = (id: string, binding: number, draft = "") => {
    dispatch(window, { type: "editorChatBinding", sessionId: id, switchDraft: true });
    dispatch(window, { type: "clearMessages" });
    dispatch(window, { type: "sessionName", sessionId: id, cwd: "/repo", name: id });
    dispatch(window, { type: "setBusy", value: false });
    if (draft) dispatch(window, { type: "restoreComposer", text: draft, draft: true });
    dispatch(window, { type: "editorChatBound", binding });
  };
  bind("a", 1);
  input.value = "draft on A";
  input.dispatchEvent(new (window as any).Event("input", { bubbles: true }));
  expect(posted).toContainEqual(expect.objectContaining({ type: "editorChatDraft", binding: 1, text: "draft on A" }));
  bind("b", 2, "draft on B");
  expect(input.value).toBe("draft on B");
  click(window, doc.getElementById("send-btn")!);
  expect(posted).toContainEqual({
    type: "editorChatAction", binding: 2, message: { type: "send", text: "draft on B" },
  });
  expect(posted.some(msg => msg.type === "send")).toBe(false);
  bind("a", 3, "draft on A");
  expect(input.value).toBe("draft on A");
});

describe.each(["desktop", "vscode", "remote"])("composer session drafts (%s)", (surface) => {
  function setup(draftReplies = true, initialSession = true) {
    const h = bootWebview({
      remote: surface === "remote",
      beforeScripts: (window) => {
        (window as any).grokDesktopShell = surface === "desktop";
        const rail = window.document.createElement("aside");
        rail.id = "projects-rail";
        window.document.body.appendChild(rail);
      },
    });
    dispatch(h.window, { type: "initialState", capabilities: draftReplies ? { composerDraftSession: true } : {} });
    const input = h.doc.getElementById("input") as HTMLTextAreaElement;
    const focus = (sessionId: string) => dispatch(h.window, {
      type: "sessionName", sessionId, name: sessionId, cwd: "/repo",
    });
    const rows = ["a", "b"].map(id => ({ id, displayName: id, cwd: "/repo", numMessages: 2, updatedAt: 1 }));
    dispatch(h.window, { type: "repos", entries: [{ cwd: "/repo", label: "repo", available: true }], selectedCwd: "/repo", activeCwd: "/repo" });
    dispatch(h.window, { type: "sessions", entries: rows, activeId: initialSession ? "a" : null });
    const resume = (id: string, history = false) => {
      if (history) {
        click(h.window, h.doc.getElementById("history-btn")!);
        dispatch(h.window, { type: "sessions", entries: rows, activeId: "a" });
      }
      const el = h.doc.querySelector(`${history ? "#history-popover" : "#projects-rail"} [data-session-id="${id}"]`);
      expect(el).not.toBeNull();
      click(h.window, el!);
    };
    const newSession = () => {
      click(h.window, h.doc.getElementById("new-btn")!);
      return h.posted.filter(m => m.type === "newSession").at(-1)!.draftId;
    };
    const bind = (draftId: unknown, sessionId: string) => dispatch(h.window, { type: "composerDraftSession", draftId, sessionId });
    return { ...h, input, focus, resume, newSession, bind };
  }

  it("restores independent drafts across repeated switches and transcript resets", () => {
    const { window, input, focus } = setup();
    focus("a");
    input.value = "draft A\nwith context";
    dispatch(window, { type: "clearMessages" });
    focus("b");
    expect(input.value).toBe("");
    input.value = "draft B";
    focus("a");
    expect(input.value).toBe("draft A\nwith context");
    focus("b");
    expect(input.value).toBe("draft B");
    input.value = "";
    focus("a");
    focus("b");
    expect(input.value).toBe("");
  });

  it("does not clear a draft on same-session replay or rename", () => {
    const { window, input, focus } = setup();
    focus("a");
    input.value = "keep me";
    dispatch(window, { type: "clearMessages" });
    focus("a");
    dispatch(window, { type: "sessions", entries: [], activeId: "a" });
    expect(input.value).toBe("keep me");
  });

  it.each([
    ["", ""], ["older stored draft", ""], ["", "A's draft"], ["older stored draft", "A's draft"],
  ])("keeps typing through the host's replay and late identity (stored: %j, left: %j)", (stored, left) => {
    const { window, input, focus } = setup();
    focus("b");
    input.value = stored;
    focus("a");
    input.value = left;
    // Into an empty composer the keystrokes are B's; after A's text they extend
    // A's draft (a host-driven switch, e.g. another repo, must not carry it).
    const typed = left ? `${left} and more` : "typed while B loads";
    const session = new Session();
    session.activeSessionId = "b";
    session.buffer = [{ type: "messageChunk", text: "Previous answer" }];
    const frames: string[] = [];
    const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
      remoteClients: { cwd: () => "/repo", setActive: () => {} },
      touch: () => {}, markRead: () => {}, refreshWorkflowCompletions: () => {},
      sessionIdentityFrame: () => ({ type: "session", sessionId: "b", provider: "grok", models: [] }),
      displayMode: () => "agent", remoteActiveSessionId: () => "b",
      buildSessionsList: () => ({ type: "sessions", entries: [], activeId: "b" }),
      postSessionName: () => { frames.push("sessionName"); focus("b"); },
      restorePersistedDraft: () => {},
      sendRemoteClient: (_id: string, msg: any) => {
        frames.push(msg.type === "historyReplay" ? `${msg.type}:${msg.active}` : msg.type);
        dispatch(window, msg);
        if (msg.type === "historyReplay" && msg.active) {
          input.value = typed;
          input.dispatchEvent(new (window as any).Event("input", { bubbles: true }));
        }
      },
    });
    sidebar.focusRemoteSession("phone", session, false);
    expect(frames).toEqual([
      "clearMessages", "session", "historyReplay:true", "historyBatch", "historyReplay:false",
      "startupStatus", "subscriptionUsage", "steeringState", "modeChanged", "planModeAvailability",
      "feedbackAvailability", "chips", "queuedSends", "sessions", "sessionName", "setBusy",
    ]);
    // Merged, never replaced: B's saved draft first, then what was typed.
    expect(input.value).toBe(left ? stored : [stored, typed].filter(Boolean).join("\n\n"));
    focus("a");
    expect(input.value).toBe(left ? typed : "");
  });

  it("also switches on host session lists before the name frame arrives", () => {
    const { window, input, focus } = setup();
    focus("a");
    input.value = "A";
    dispatch(window, { type: "sessions", entries: [], activeId: "b" });
    expect(input.value).toBe("");
    input.value = "B";
    focus("b");
    expect(input.value).toBe("B");
    focus("a");
    expect(input.value).toBe("A");
  });

  it("starts New empty and keeps text typed before the new id arrives", () => {
    const { window, input, focus, newSession, bind } = setup();
    focus("a");
    input.value = "old draft";
    const draftId = newSession();
    expect(input.value).toBe("");
    input.value = "new draft";
    input.dispatchEvent(new (window as any).Event("input", { bubbles: true }));
    dispatch(window, { type: "clearMessages" });
    dispatch(window, { type: "startupStatus", provider: "grok", stage: "starting", elapsedMs: 0 });
    focus("a"); // A delayed identity for the session being left.
    expect(input.value).toBe("new draft");
    focus("new");
    bind(draftId, "new");
    dispatch(window, { type: "startupStatus", provider: "grok", stage: null, elapsedMs: 0 });
    dispatch(window, { type: "setBusy", value: false });
    expect(input.value).toBe("new draft");
    focus("a");
    expect(input.value).toBe("old draft");
    focus("new");
    expect(input.value).toBe("new draft");
  });

  it.each([false, true])("switches the draft at the gesture before an identity reply (history: %s)", history => {
    const { input, focus, resume } = setup();
    focus("b");
    input.value = "saved B";
    focus("a");
    input.value = "original A";
    resume("b", history);
    expect(input.value).toBe("saved B");
    input.value = "";
    focus("a"); // delayed echo must not retarget the box
    expect(input.value).toBe("");
    focus("b");
    focus("a");
    expect(input.value).toBe("original A");
    focus("b");
    expect(input.value).toBe("");
  });

  it("keeps a pending New's draft after leaving it for an existing conversation", () => {
    const { input, focus, resume, newSession, bind } = setup();
    input.value = "A draft";
    const draftId = newSession();
    input.value = "pending New draft";
    resume("b");
    expect(input.value).toBe("");
    input.value = "B draft";
    bind(draftId, "new");
    expect(input.value).toBe("B draft");
    focus("b");
    focus("new");
    expect(input.value).toBe("pending New draft");
    focus("a");
    expect(input.value).toBe("A draft");
  });

  it("recovers a bound late New draft in the same folder after its original id disappears", () => {
    const { window, input, focus, resume, newSession, bind } = setup();
    dispatch(window, { type: "initialState", cwd: "/repo", capabilities: { composerDraftSession: true, composerDraftSessionBound: true } });
    const draftId = newSession();
    input.value = "typed before binding";
    resume("b");
    focus("b");
    expect(input.value).toBe("");
    bind(draftId, "abandoned");
    dispatch(window, { type: "sessionRemoved", id: "abandoned", cwd: "/repo" });
    dispatch(window, { type: "sessionName", sessionId: "other-new", name: "New session", cwd: "/other", newChat: true });
    expect(input.value).toBe("");
    dispatch(window, { type: "sessionName", sessionId: "fresh", name: "New session", cwd: "/repo", newChat: true });
    expect(input.value).toBe("typed before binding");
  });

  it.each([false, true])("preserves both rapid New drafts with reversed replies: %s", reversed => {
    const { input, focus, newSession, bind } = setup();
    const first = newSession();
    input.value = "first New";
    const second = newSession();
    expect(input.value).toBe("");
    input.value = "second New";
    const replies = [[first, "new-1"], [second, "new-2"]] as const;
    for (const [token, id] of reversed ? [...replies].reverse() : replies) bind(token, id);
    expect(input.value).toBe("second New");
    focus("new-2");
    focus("new-1");
    expect(input.value).toBe("first New");
    focus("new-2");
    expect(input.value).toBe("second New");
  });

  it("restores an abandoned New if its conversation is opened before its binding reply", () => {
    const { input, focus, resume, newSession, bind } = setup();
    const draftId = newSession();
    input.value = "pending draft";
    resume("b");
    focus("b");
    focus("new");
    input.value = "additional text";
    bind(draftId, "new");
    expect(input.value).toBe("pending draft\n\nadditional text");
  });

  it("binds a New on a host that never names the draft back", () => {
    const { window, input, focus, newSession } = setup(false);
    focus("a");
    input.value = "old draft";
    newSession();
    expect(input.value).toBe("");
    input.value = "new draft";
    dispatch(window, { type: "sessions", entries: [], activeId: "a" }); // the conversation being left
    focus("a");
    expect(input.value).toBe("new draft");
    focus("new");
    expect(input.value).toBe("new draft");
    focus("a");
    expect(input.value).toBe("old draft");
    focus("new");
    expect(input.value).toBe("new draft");
  });

  it.each(["resume", "new"])("restores the displayed composer and preserves both drafts when a %s is refused", kind => {
    const { window, input, focus, resume, newSession, bind } = setup();
    focus("b");
    input.value = "saved B";
    focus("a");
    input.value = "A draft";
    const draftId = kind === "new" ? newSession() : (resume("b"), undefined);
    input.value = kind === "new" ? "typed for New" : "saved B, edited";
    dispatch(window, { type: "error", text: "That conversation is no longer available." });
    const restored = kind === "new" ? "A draft\n\ntyped for New" : "A draft";
    expect(input.value).toBe(restored);
    focus("a"); // the host re-confirms the one it kept
    expect(input.value).toBe(restored);
    if (kind === "new") {
      bind(draftId, "new"); // a late reply cannot take back the returned draft
      focus("new");
      expect(input.value).toBe("");
      focus("a");
      expect(input.value).toBe(restored);
    } else {
      focus("b");
      expect(input.value).toBe("saved B, edited");
    }
  });

  it("parks an Edit reply for the conversation left by a gesture before the host changes focus", () => {
    const { window, input, focus, resume, doc } = setup();
    input.value = "A draft";
    resume("b");
    input.value = "B draft";
    dispatch(window, { type: "restoreComposer", sessionId: "a", text: "edited sentence", chips: [
      { id: "file", path: "/repo/file.txt", relPath: "file.txt", kind: "file", hidden: false },
    ] });
    expect(input.value).toBe("B draft");
    expect(doc.getElementById("attachments")!.textContent).not.toContain("file.txt");
    focus("b");
    focus("a");
    expect(input.value).toBe("A draft\n\nedited sentence");
    expect(doc.getElementById("attachments")!.textContent).toContain("file.txt");
  });

  it("does not restore text that has already been sent", () => {
    const { doc, window, input, focus, posted } = setup();
    focus("a");
    input.value = "send this";
    input.dispatchEvent(new (window as any).Event("input", { bubbles: true }));
    (doc.getElementById("send-btn") as HTMLButtonElement).click();
    expect(input.value).toBe("");
    // The host confirms it. (An unconfirmed remote send comes back by design.)
    const sent = posted.filter((m: any) => m.type === "send").at(-1);
    dispatch(window, { type: "userMessage", text: "send this", chips: [], submissionId: sent?.submissionId });
    focus("b");
    focus("a");
    expect(input.value).toBe("");
  });

  it("keeps input typed before the initial session identity", () => {
    const { doc, window } = bootWebview();
    const input = doc.getElementById("input") as HTMLTextAreaElement;
    const focus = (sessionId: string) => dispatch(window, { type: "sessionName", sessionId, name: sessionId, cwd: "/repo" });
    input.value = "first prompt";
    focus("a");
    expect(input.value).toBe("first prompt");
    focus("b");
    expect(input.value).toBe("");
  });

  it.each(["history", "reconnect", "reload"])("keeps the latest text through %s, including a late persisted draft", load => {
    const { window, input, focus, resume } = setup(true, load !== "reload");
    if (load === "history") resume("b", true);
    else if (load === "reconnect") focus("b");
    // getRemoteSnapshot: initialState, clear, bracketed history, UI snapshot,
    // sessions, sessionName. A cold start later unlocks and restores its draft.
    dispatch(window, { type: "initialState", capabilities: { composerDraftSession: true } });
    dispatch(window, { type: "clearMessages" });
    dispatch(window, { type: "historyReplay", active: true });
    input.value = "my newest keystrokes";
    input.dispatchEvent(new (window as any).Event("input", { bubbles: true }));
    dispatch(window, { type: "messageChunk", text: "Previous answer" });
    dispatch(window, { type: "historyReplay", active: false });
    dispatch(window, { type: "startupStatus", provider: "grok", stage: null, elapsedMs: 0 });
    dispatch(window, { type: "sessions", entries: [], activeId: "b" });
    focus("b");
    dispatch(window, { type: "setBusy", value: false });
    // Nothing typed is replaced; a parked draft is merged beside it, once.
    dispatch(window, { type: "restoreComposer", sessionId: "b", text: "", draft: true });
    expect(input.value).toBe("my newest keystrokes");
    for (let i = 0; i < 2; i++) {
      dispatch(window, { type: "restoreComposer", sessionId: "b", text: "older persisted text", draft: true });
      expect(input.value).toBe("my newest keystrokes\n\nolder persisted text");
    }
    expect(input.disabled).toBe(false);
  });

  it("files a new chat's handed-over prompt under that chat when it lands before the switch", () => {
    // First-prompt Edit: the host opens the new chat and hands the prompt over
    // before the frame that moves the composer arrives.
    const { window, input, focus } = setup();
    focus("a");
    dispatch(window, { type: "clearMessages" });
    dispatch(window, { type: "restoreComposer", sessionId: "c", text: "Edited first prompt", draft: true });
    expect(input.value).toBe("");
    dispatch(window, { type: "sessions", entries: [], activeId: "c" });
    expect(input.value).toBe("Edited first prompt");
    focus("a");
    expect(input.value).toBe("");
  });

  it("restores an automatic draft into an untouched empty composer", () => {
    const { window, input, focus } = setup();
    focus("a");
    dispatch(window, { type: "restoreComposer", sessionId: "a", text: "parked draft", draft: true });
    expect(input.value).toBe("parked draft");
  });
});

// The relay page hands a send back into the composer when the host is away.
// When the host then binds the tab elsewhere on its own (a restarted host's
// fresh session, a refused restore), parking the text under the old id could
// throw it away for good (2026-12-06: a message handed back during a cloud
// machine's update vanished when the machine came back).
describe("a send handed back while the host was away", () => {
  function boot(surface: "remote" | "desktop" = "remote") {
    const { window, doc, posted } = bootWebview({
      remote: surface === "remote",
      beforeScripts: (win) => { (win as any).grokDesktopShell = surface === "desktop"; },
    });
    const input = doc.getElementById("input") as HTMLTextAreaElement;
    const row = (id: string, numMessages: number) => ({ id, displayName: id, cwd: "/repo", numMessages, updatedAt: 1 });
    const bindTo = (id: string, entries: object[]) => {
      dispatch(window, { type: "clearMessages" });
      dispatch(window, { type: "initialState", cwd: "/repo" });
      dispatch(window, { type: "repos", entries: [{ cwd: "/repo", label: "repo", available: true }], selectedCwd: "/repo", activeCwd: "/repo" });
      dispatch(window, { type: "sessions", entries, activeId: id, offset: 0, dots: {} });
    };
    const handBack = (text: string, followTab = true) =>
      dispatch(window, { type: "restoreComposer", text, handedBack: true, ...(followTab ? { followTab: true } : {}) });
    return { window, doc, input, row, bindTo, handBack, posted };
  }

  it.each([0, 3])("stays in the composer when the host binds a fresh session (old one had %i messages)", (messages) => {
    const { input, row, bindTo, handBack } = boot();
    bindTo("old", [row("old", messages)]);
    handBack("Test");
    expect(input.value).toBe("Test");
    bindTo("fresh", [row("fresh", 0)]);
    expect(input.value).toBe("Test");
  });

  it("keeps the draft beside it byte for byte, and does not take focus", () => {
    const { doc, input, row, bindTo, handBack } = boot();
    bindTo("old", [row("old", 0)]);
    input.value = "    indented()  ";
    (doc.activeElement as HTMLElement | null)?.blur?.();
    handBack("Test");
    expect(input.value).toBe("    indented()  \n\nTest");
    expect(doc.activeElement).not.toBe(input);
  });

  it("parks a hand-back the page did not mark to follow the tab (a conversation to restore, or one left on purpose)", () => {
    const { input, row, bindTo, handBack } = boot();
    bindTo("old", [row("old", 3)]);
    handBack("Test", false);
    expect(input.value).toBe("Test");
    bindTo("other", [row("other", 4)]);
    expect(input.value).toBe("");
    bindTo("old", [row("old", 3), row("other", 4)]);
    expect(input.value).toBe("Test");
  });

  it("keeps following the tab after the host confirms the same new chat, into another agent's session", () => {
    const { window, input, row, bindTo, handBack } = boot();
    bindTo("grok-empty", [row("grok-empty", 0)]);
    handBack("Test");
    bindTo("grok-empty", [row("grok-empty", 0)]);
    // Picking another agent's model in an empty chat replaces its session.
    dispatch(window, { type: "session", sessionId: "claude-new", models: [], provider: "claude" });
    bindTo("claude-new", [row("claude-new", 0)]);
    expect(input.value).toBe("Test");
  });

  it("comes back with the composer when a New pressed while the host was away is refused", () => {
    const { window, doc, input, row, bindTo, handBack } = boot();
    bindTo("old", [row("old", 3)]);
    click(window, doc.getElementById("new-btn")!);
    // The page returns the waiting text while the New is pending, then the
    // refusal ("Nothing was changed") aborts it and the composer goes back.
    handBack("Test");
    expect(input.value).toBe("Test");
    dispatch(window, { type: "error", text: "That didn't reach your machine. Nothing was changed." });
    expect(input.value).toBe("Test");
  });

  it("keeps typing in the composer when a New is refused and nothing was handed back", () => {
    const { window, doc, input, row, bindTo } = boot();
    bindTo("old", [row("old", 3)]);
    click(window, doc.getElementById("new-btn")!);
    input.value = "typed into the new chat";
    dispatch(window, { type: "error", text: "That didn't reach your machine. Nothing was changed." });
    expect(input.value).toBe("typed into the new chat");
  });

  it("parks typed text as before when nothing was handed back (a project picked elsewhere)", () => {
    const { input, row, bindTo } = boot();
    bindTo("old", [row("old", 0)]);
    input.value = "my long draft";
    bindTo("other", [row("other", 4)]);
    expect(input.value).toBe("");
    bindTo("old", [row("old", 0), row("other", 4)]);
    expect(input.value).toBe("my long draft");
  });

  it("is spent once the text is sent", () => {
    const { window, doc, input, row, bindTo, handBack, posted } = boot();
    (window as any).afkpilotHostLink = { reachable: true, phase: "up", since: Date.now(), restored: true, connection: 1 };
    bindTo("old", [row("old", 0)]);
    handBack("Test");
    click(window, doc.getElementById("send-btn")!);
    const sent = posted.filter((m: any) => m.type === "send").at(-1);
    dispatch(window, { type: "userMessage", text: "Test", chips: [], submissionId: sent?.submissionId });
    input.value = "a new draft";
    bindTo("other", [row("other", 4)]);
    expect(input.value).toBe("");
  });

  it("leaves the desk's per-conversation drafts as they were", () => {
    const { input, row, bindTo, handBack } = boot("desktop");
    bindTo("old", [row("old", 0)]);
    handBack("Test");
    bindTo("fresh", [row("fresh", 0)]);
    expect(input.value).toBe("");
  });
});

it("stores the host-issued editor restore key alongside existing webview state", () => {
  let saved: Record<string, unknown> = { disclosure: true };
  const h = bootWebview({ vscode: true, beforeScripts: window => {
    window.document.body.dataset.editorChat = "true";
    (window as any).acquireVsCodeApi = () => ({
      getState: () => saved,
      setState: (value: typeof saved) => { saved = value; },
      postMessage: () => {},
    });
  } });
  dispatch(h.window, { type: "editorChatBinding", sessionId: "one", restoreKey: "panel-key" });
  expect(saved).toEqual({ disclosure: true, editorChatRestoreKey: "panel-key" });
  dispatch(h.window, { type: "editorChatBinding", sessionId: "two", switchDraft: true });
  expect(saved.editorChatRestoreKey).toBe("panel-key");
});

it("keeps a restored draft in the composer while send is blocked", () => {
  const { window, doc, posted } = bootWebview({ vscode: true, beforeScripts: window => {
    window.document.body.dataset.editorChat = "true";
  } });
  dispatch(window, { type: "editorChatBinding", restoreBlocked: true });
  dispatch(window, { type: "editorChatBound", binding: 1 });
  dispatch(window, { type: "restoreComposer", text: "draft to keep", draft: true });
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  const send = doc.querySelector<HTMLButtonElement>("#send-btn")!;
  expect(send.disabled).toBe(true);

  input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  expect(input.value).toBe("draft to keep");
  expect(posted.some(msg => msg.type === "editorChatAction" && (msg.message as Posted).type === "send")).toBe(false);

  dispatch(window, { type: "editorChatRestoreBlocked", value: false });
  expect(send.disabled).toBe(false);
});

// #239: VS Code rebuilds the sidebar when it restarts a frozen extension host.
// The view's own state (getState/setState) is what the rebuilt panel gets back;
// a second boot sharing that store plays the rebuilt panel.
describe("unsent text across a rebuilt panel (#239)", () => {
  function panel(store: { state?: unknown }) {
    const sent: Posted[] = [];
    const h = bootWebview({
      vscode: true,
      beforeScripts: (window) => {
        (window as any).acquireVsCodeApi = () => ({
          postMessage: (m: Posted) => { sent.push(m); },
          setState: (s: unknown) => { store.state = s; return s; },
          getState: () => store.state,
        });
      },
    });
    const input = h.doc.getElementById("input") as HTMLTextAreaElement;
    const focus = (sessionId: string) => dispatch(h.window, { type: "sessionName", sessionId, name: sessionId, cwd: "/repo" });
    const type = async (text: string) => {
      input.value = text;
      input.dispatchEvent(new (h.window as any).Event("input", { bubbles: true }));
      // Past the 400 ms pause after which typing is saved.
      await new Promise(resolve => setTimeout(resolve, 450));
    };
    return { ...h, posted: sent, input, focus, type };
  }

  it("puts back what was being typed in each conversation, and only there", async () => {
    const store: { state?: unknown } = {};
    const before = panel(store);
    before.focus("a");
    await before.type("a long prompt for A");
    before.focus("b");
    await before.type("half a thought for B");

    const after = panel(store);
    after.focus("b");
    expect(after.input.value).toBe("half a thought for B");
    after.focus("c");
    expect(after.input.value).toBe("");
    after.focus("a");
    expect(after.input.value).toBe("a long prompt for A");
  });

  it("does not bring back a prompt that was sent or a composer that was emptied", async () => {
    const store: { state?: unknown } = {};
    const before = panel(store);
    before.focus("a");
    await before.type("send this");
    (before.doc.getElementById("send-btn") as HTMLButtonElement).click();
    expect(before.input.value).toBe("");
    before.focus("b");
    await before.type("typed then deleted");
    await before.type("");

    const after = panel(store);
    after.focus("a");
    expect(after.input.value).toBe("");
    after.focus("b");
    expect(after.input.value).toBe("");
  });

  it("keeps a draft the host parked beside the saved text, once", async () => {
    const store: { state?: unknown } = {};
    const before = panel(store);
    before.focus("a");
    await before.type("my unsent words");

    const after = panel(store);
    dispatch(after.window, { type: "restoreComposer", sessionId: "a", text: "a queued send", draft: true });
    after.focus("a");
    expect(after.input.value).toBe("my unsent words\n\na queued send");
    dispatch(after.window, { type: "restoreComposer", sessionId: "a", text: "a queued send", draft: true });
    expect(after.input.value).toBe("my unsent words\n\na queued send");
  });

  it("restores a first prompt after a rebuilt panel receives a different empty session id, and spends it on send", async () => {
    const store: { state?: unknown } = {};
    const bind = (h: ReturnType<typeof panel>, sessionId: string, cwd: string) => {
      dispatch(h.window, { type: "sessionName", sessionId, cwd, name: "New session", newChat: true });
    };
    const before = panel(store);
    bind(before, "one", "/repo");
    await before.type("First prompt");
    const after = panel(store);
    bind(after, "other-folder", "/other");
    expect(after.input.value).toBe("");
    bind(after, "replacement", "/repo");
    expect(after.input.value).toBe("First prompt");
    click(after.window, after.doc.getElementById("send-btn")!);
    expect(after.input.value).toBe("");
    const reopened = panel(store);
    bind(reopened, "later", "/repo");
    expect(reopened.input.value).toBe("");
  });

  it("debounces writing a new-chat draft and writes an emptied composer immediately", async () => {
    const store: { state?: unknown } = {};
    const h = panel(store);
    dispatch(h.window, { type: "sessionName", sessionId: "one", cwd: "/repo", name: "New session", newChat: true });
    const persisted = () => (store.state as { composerDrafts?: Record<string, string> } | undefined)?.composerDrafts;
    h.input.value = "first prompt";
    h.input.dispatchEvent(new h.window.Event("input", { bubbles: true }));
    expect(persisted()).toBeUndefined();
    await new Promise(resolve => setTimeout(resolve, 450));
    expect(persisted()).toEqual({ "new:/repo": "first prompt" });
    h.input.value = "";
    h.input.dispatchEvent(new h.window.Event("input", { bubbles: true }));
    expect(persisted()).toBeUndefined();
  });
});
