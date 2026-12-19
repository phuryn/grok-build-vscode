import { describe, it, expect, vi } from "vitest";
import { GrokSidebar } from "../src/sidebar";
import { RemoteClientState } from "../src/remote-client-state";
import { Session } from "../src/session";
import { bracketRemoteSnapshot } from "../src/remote-policy";
import { parseRunProgressUpdate } from "../src/run-progress";
import { parseRemoteWebviewMsg } from "../src/remote-frames";
import { parseWebviewMsg } from "../src/desktop/webview-msg-validate";
import type { HostMsg } from "../src/protocol";
import { bootWebview, click, dispatch } from "./webview-harness";
import {
  historyEventCount,
  parseRewindPoint,
  parseRewindPoints,
  parseRewindExecute,
  formatRewindPointLabel,
  formatRewindPointDetail,
  selectableRewindPoints,
  userFacingRewindPoints,
  resolveUserBubbleRewind,
  isHiddenRewindPoint,
  rewindConfirmMessage,
  resolveEditRewindTarget,
  survivingUserMessagesAfterRewind,
  truncateReplayBuffer,
  anyFilesAfter,
  bubbleMapIsConsistent,
  editRewindConfirmMessage,
  REWIND_MODES,
} from "../src/rewind";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function makeRewindSidebar(hasFiles = true) {
  const sidebar = Object.create(GrokSidebar.prototype) as any;
  const session = new Session();
  session.activeSessionId = "original-session";
  session.hasHistory = true;
  session.userMessageCount = 2;
  session.status = "done";
  const points = [0, 1].map((promptIndex) => ({
    promptIndex, createdAt: "t", promptPreview: `message ${promptIndex}`,
    hasFileChanges: hasFiles, numFileSnapshots: hasFiles ? 1 : 0,
  }));
  const fakeClient = () => ({
    listRewindPoints: vi.fn(async () => points),
    executeRewind: vi.fn(async () => "unsupported"),
  });
  const original = fakeClient();
  const replacement = fakeClient();
  session.client = original as any;
  sidebar.focused = session;
  sidebar.workspaceRoot = () => "/repo";
  sidebar.remoteClients = new RemoteClientState<Session>("/repo");
  sidebar.remoteClients.ready("browser-view");
  sidebar.remoteClients.setActive("browser-view", session);
  sidebar.pendingConfirms = new Map();
  sidebar.confirmSeq = 0;
  const confirmation = deferred<string>();
  sidebar.emit = vi.fn((_session, msg) => {
    if (msg.type === "uiConfirmRequest") confirmation.resolve(msg.id);
  });
  sidebar.host = {
    appendLine: vi.fn(), showWarningMessage: vi.fn(),
    showInformationMessage: vi.fn(), showErrorMessage: vi.fn(),
  };
  sidebar.sendRemoteClient = vi.fn();
  sidebar.postLocal = vi.fn();
  const store: Record<string, any> = {};
  sidebar.state = { get: (key, fallback) => store[key] ?? fallback, update: async (key, value) => { store[key] = value; } };
  sidebar.sessionMetaWrites = Promise.resolve();
  vi.spyOn(sidebar, "reportRequester");
  sidebar.applyRewindToView = vi.fn();
  sidebar.restoreComposerFor = vi.fn();
  sidebar.truncateSessionCardsAfterRewind = vi.fn();
  return { sidebar, session, original, replacement, points, confirmation };
}

it("returns a tab's rewound prompt to that tab even when the sidebar shares its conversation", async () => {
  const { sidebar, session, original } = makeRewindSidebar(false);
  original.executeRewind.mockResolvedValueOnce({ success: true, targetPromptIndex: 0, revertedFiles: [] } as any);
  const postMessage = vi.fn();
  const tab = { session, ready: true, panel: { webview: { postMessage } } };
  sidebar.editorChats = new Set([tab]);
  sidebar.restoreComposerFor = (GrokSidebar.prototype as any).restoreComposerFor;
  await sidebar.onMessage({ type: "rewindSession", userBubbleIndex: 0, totalUserBubbles: 2, text: "Restore to tab" }, "local", undefined, tab);
  expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "restoreComposer", text: "Restore to tab" }));
  expect(sidebar.postLocal).not.toHaveBeenCalledWith(expect.objectContaining({ type: "restoreComposer" }));
});

it.each([["rewindSession", false, 2], ["editLastMessage", false, 11], ["rewindSession", true, 2]] as const)(
  "routes phone %s to the displayed prompt in a 12-prompt chat (older host: %s, target: %i)", async (type, legacy, target) => {
    const { sidebar, session, original, points } = makeRewindSidebar(false);
    for (let i = 2; i < 12; i++) points.push({ ...points[0], promptIndex: i, promptPreview: `message ${i}` });
    session.userMessageCount = points.length;
    session.buffer = points.flatMap(point => [
      { type: "userMessage" as const, text: point.promptPreview },
      { type: "agentStart" as const },
      { type: "messageChunk" as const, text: `reply ${point.promptIndex}` },
      { type: "agentEnd" as const },
    ]);
    session.buffer.splice(2, 0,
      { type: "runProgress", update: parseRunProgressUpdate({ sessionUpdate: "workflow_updated", run_id: "old-run", name: "Research", status: "active" })! },
      { type: "toolCall", call: { toolCallId: "old-child", kind: "subagent", title: "Check details", status: "in_progress" } },
      { type: "subagentUpdate", update: { sessionUpdate: "subagent_spawned", subagent_id: "old-child-id" } });
    const h = bootWebview({ remote: true });
    try {
      dispatch(h.window, { type: "initialState", capabilities: { remoteRewind: true, rewindConfirmation: true } });
      dispatch(h.window, { type: "session", sessionId: session.activeSessionId, provider: "grok", models: [] });
      dispatch(h.window, { type: "sessionName", sessionId: session.activeSessionId, name: "Long conversation", cwd: "/repo" });
      const beforeReplay = h.posted.length;
      for (const frame of bracketRemoteSnapshot(session.buffer)) {
        dispatch(h.window, legacy && frame.type === "historyBatch" ? {
          type: "historyBatch",
          messages: frame.messages,
        } : frame);
      }
      expect(h.posted.slice(beforeReplay).some(msg => msg.type === "ready")).toBe(false);
      dispatch(h.window, { type: "setBusy", value: false });
      const edit = type === "editLastMessage";
      expect(h.doc.querySelectorAll(".msg.user")).toHaveLength(10);
      expect(h.doc.querySelector(".workflow-pin-summary .delegation-kind")?.textContent).toBe("2 running");
      // One control per prompt on every surface: Edit only on the latest.
      expect(h.doc.querySelectorAll(".msg.user .msg-edit-btn:not([hidden])")).toHaveLength(1);
      const bubble = h.doc.querySelectorAll(".msg.user")[target - 2];
      const action = bubble.querySelector(edit ? ".msg-edit-btn:not([hidden])" : ".msg-rewind-btn:not([hidden])");
      expect(action).toBeTruthy();
      click(h.window, action!);
      if (target === 2 && !legacy) expect(h.doc.querySelector(".confirm-overlay")?.textContent).toContain("This also removes 9 later turns.");
      click(h.window, h.doc.querySelector(".confirm-overlay .confirm-btn:last-child")!);
      await Promise.resolve();
      const message = h.posted.find(frame => frame.type === type)!;
      expect(message.text).toBe(`message ${target}`);
      original.executeRewind.mockResolvedValueOnce({ success: true, targetPromptIndex: target, revertedFiles: [] } as any);
      await sidebar.onMessage(message, "remote", "browser-view");
      if (legacy) {
        expect(original.executeRewind).not.toHaveBeenCalled();
        expect(sidebar.reportRequester).toHaveBeenCalledWith(expect.anything(), "warning", expect.stringContaining("restore points no longer line up"));
        // A desk rewind can make the old phone's count (10) agree by accident
        // while it still shows prompts 3–12. Wait for a replacement window.
        const before = h.posted.length;
        dispatch(h.window, { type: "truncateMessages", surviving: 10 });
        expect(h.posted.slice(before)).toContainEqual({ type: "ready" });
        expect((action as HTMLButtonElement).disabled).toBe(true);
        click(h.window, action!);
        expect(h.doc.querySelector(".confirm-overlay")).toBeNull();
      } else {
        expect(original.executeRewind).toHaveBeenCalledWith({ targetPromptIndex: target, mode: "all" });
        expect(message).toMatchObject({ userBubbleIndex: target, totalUserBubbles: 12, sessionId: session.activeSessionId });
      }
    } finally { await h.window.happyDOM.close(); }
  },
);

it("maps a Rewind bubble in prompt order when Grok returns checkpoints out of order", () => {
  const { points } = makeRewindSidebar(false);
  const newest = { ...points[1], promptIndex: 2 };
  expect(resolveUserBubbleRewind([newest, points[0], points[1]], 1)).toBe(points[1]);
});

it.each(["editLastMessage", "rewindSession"] as const)("does not ask again for a confirmed %s even with changed files", async type => {
  const { sidebar, session, original } = makeRewindSidebar(true);
  sidebar.confirmInChat = vi.fn(async () => false);
  await sidebar.onMessage({
    type, userBubbleIndex: type === "rewindSession" ? 0 : 1, totalUserBubbles: 2, text: "Prompt",
    confirmed: true, sessionId: session.activeSessionId,
  }, "remote", "browser-view");
  expect(sidebar.confirmInChat).not.toHaveBeenCalled();
  expect(original.executeRewind).toHaveBeenCalledOnce();
});

it.each(["rewindSession", "editLastMessage"] as const)("offers safe file retention for %s only on a capable host", async type => {
  for (const [capable, keep] of [[false, false], [true, true], [true, false]]) {
    const h = bootWebview({ remote: true });
    const { sidebar, session, original } = makeRewindSidebar();
    try {
      dispatch(h.window, { type: "initialState", capabilities: { remoteRewind: true, rewindConfirmation: true,
        ...(capable ? { rewindKeepFiles: true } : {}) } });
      dispatch(h.window, { type: "session", sessionId: session.activeSessionId, provider: "grok", models: [] });
      dispatch(h.window, { type: "sessionName", sessionId: session.activeSessionId, name: "Test", cwd: "/repo" });
      for (const text of ["First", "Second"]) {
        dispatch(h.window, { type: "userMessage", text });
        dispatch(h.window, { type: "agentStart" });
        dispatch(h.window, { type: "agentEnd" });
      }
      const edit = type === "editLastMessage";
      click(h.window, h.doc.querySelector(edit ? ".msg-edit-btn:not([hidden])" : ".msg-rewind-btn:not([hidden])")!);
      const buttons = [...h.doc.querySelectorAll(".confirm-actions button")];
      expect(buttons.map(b => b.textContent)).toEqual(capable ? ["Cancel", "Undo files", "Keep files"] : ["Cancel", edit ? "Edit" : "Rewind"]);
      if (capable) {
        expect(h.doc.activeElement).toBe(buttons[2]);
        expect(buttons[1].classList.contains("confirm-danger")).toBe(true);
        expect(buttons[2].classList.contains("confirm-primary")).toBe(true);
      }
      click(h.window, buttons[capable && !keep ? 1 : buttons.length - 1]);
      await Promise.resolve();
      const msg = h.posted.find(frame => frame.type === type)!;
      expect(msg.keepFiles).toBe(capable ? keep : undefined);
      await sidebar.onMessage(msg, "remote", "browser-view");
      expect(original.executeRewind).toHaveBeenCalledWith({ targetPromptIndex: edit ? 1 : 0, mode: keep ? "conversation_only" : "all" });
    } finally { await h.window.happyDOM.close(); }
  }
});

it.each(["rewindSession", "editLastMessage"] as const)("rejects an invalid keepFiles value for %s without undoing files", async type => {
  const { sidebar, session, original } = makeRewindSidebar();
  const msg = { type, userBubbleIndex: type === "rewindSession" ? 0 : 1, totalUserBubbles: 2,
    text: "Prompt", confirmed: true, sessionId: session.activeSessionId, keepFiles: "true" };
  expect(parseRemoteWebviewMsg(msg)).toBeNull();
  expect(parseWebviewMsg(msg)).toBeNull();
  await sidebar.onMessage(msg, "remote", "browser-view");
  expect(original.executeRewind).not.toHaveBeenCalled();
  for (const keepFiles of [true, false]) {
    expect(parseRemoteWebviewMsg({ ...msg, keepFiles })).toEqual({ ...msg, keepFiles });
    expect(parseWebviewMsg({ ...msg, keepFiles })).toEqual({ ...msg, keepFiles });
  }
});

it("withdraws a Keep files choice if the host loses its capability while the confirmation is open", async () => {
  const h = bootWebview({ remote: true });
  try {
    dispatch(h.window, { type: "initialState", capabilities: { remoteRewind: true, rewindConfirmation: true, rewindKeepFiles: true } });
    dispatch(h.window, { type: "session", sessionId: "session", provider: "grok", models: [] });
    dispatch(h.window, { type: "sessionName", sessionId: "session", name: "Test", cwd: "/repo" });
    for (const text of ["First", "Second"]) {
      dispatch(h.window, { type: "userMessage", text });
      dispatch(h.window, { type: "agentStart" });
      dispatch(h.window, { type: "agentEnd" });
    }
    click(h.window, h.doc.querySelector(".msg-rewind-btn:not([hidden])")!);
    dispatch(h.window, { type: "initialState", capabilities: { remoteRewind: true, rewindConfirmation: true } });
    click(h.window, h.doc.querySelector(".confirm-primary")!);
    await Promise.resolve();
    expect(h.posted.some(frame => frame.type === "rewindSession")).toBe(false);
  } finally { await h.window.happyDOM.close(); }
});

it.each(["local", "remote"] as const)("Edit restores only host-recorded chips through the %s handler", async source => {
  const { sidebar, session, original } = makeRewindSidebar(false);
  const chip = { id: "recorded", path: "/repo/recorded.txt", relPath: "recorded.txt", kind: "file" as const };
  const forged = { ...chip, id: "forged", path: "/outside/private.txt" };
  // A replayed prefix must not prevent restoring the newest live bubble.
  session.buffer = [{ type: "userMessageChunk", text: "older message" },
    { type: "userMessage", text: "latest", chips: [chip] },
    { type: "userMessage", text: "steering", chips: [forged], steer: true }];
  original.executeRewind.mockResolvedValueOnce({ success: true, targetPromptIndex: 1, revertedFiles: [] } as any);
  sidebar.restoreComposerFor = (GrokSidebar.prototype as any).restoreComposerFor;
  sidebar.refreshImplicitChip = vi.fn();
  sidebar.postChips = vi.fn();
  // The real rewind discards the record before restoring the composer.
  sidebar.applyRewindToView = vi.fn(() => { session.buffer = []; });
  await sidebar.onMessage({ type: "editLastMessage", userBubbleIndex: 1, totalUserBubbles: 2, text: "latest", chips: [forged] }, source,
    source === "remote" ? "browser-view" : undefined);
  expect(original.executeRewind).toHaveBeenCalledOnce();
  expect(session.chips).toEqual([]);
  expect(session.restoredChips).toEqual([chip]);
  expect(session.restoredChips.some(c => c.path === forged.path)).toBe(false);
  const message = { type: "restoreComposer", text: "latest", sessionId: session.activeSessionId, chips: [chip] };
  if (source === "remote") {
    expect(sidebar.sendRemoteClient).toHaveBeenCalledWith("browser-view", message);
    expect(sidebar.postLocal).not.toHaveBeenCalled();
  } else {
    expect(sidebar.postLocal).toHaveBeenCalledWith(message);
    expect(sidebar.sendRemoteClient).not.toHaveBeenCalled();
  }
  expect(sidebar.postChips).not.toHaveBeenCalled();
  // The other surface's existing text cannot acquire this file on Send.
  expect(sidebar.composerChipsForSend(session)).toEqual([]);
  expect(sidebar.composerChipsForSend(session, [])).toEqual([]);
  expect(sidebar.composerChipsForSend(session, [forged, { ...chip, path: forged.path }])).toEqual([chip]);
});

it.each(["local", "remote"] as const)("parks Edit text and files together when the %s leaves during rewind, then restores on focus", async source => {
  const { sidebar, session, original } = makeRewindSidebar(false);
  const chip = { id: "file", path: "/repo/file.txt", relPath: "file.txt", kind: "file" as const };
  session.buffer = [{ type: "userMessage", text: "first" }, { type: "userMessage", text: "latest", chips: [chip] }];
  const execution = deferred<any>();
  original.executeRewind.mockReturnValueOnce(execution.promise);
  sidebar.restoreComposerFor = (GrokSidebar.prototype as any).restoreComposerFor;
  sidebar.view = { webview: { postMessage: vi.fn() } };
  const pending = sidebar.onMessage({ type: "editLastMessage", userBubbleIndex: 1, totalUserBubbles: 2, text: "latest" }, source,
    source === "remote" ? "browser-view" : undefined);
  await vi.waitFor(() => expect(original.executeRewind).toHaveBeenCalledOnce());
  const other = new Session();
  other.activeSessionId = "other";
  if (source === "remote") sidebar.remoteClients.setActive("browser-view", other);
  else sidebar.focused = other;
  execution.resolve({ success: true, targetPromptIndex: 1, revertedFiles: [] });
  await pending;
  await sidebar.sessionMetaWrites;
  expect(session.chips).toEqual([]);
  expect(session.restoredChips).toEqual([]);
  expect(sidebar.postLocal).not.toHaveBeenCalled();
  expect(sidebar.sendRemoteClient).not.toHaveBeenCalled();
  expect(sidebar.state.get("grok.sessionMeta", {})[session.activeSessionId]).toMatchObject({ queuedDraft: "latest", queuedDraftChips: [chip] });

  sidebar.touch = vi.fn();
  sidebar.markRead = vi.fn();
  sidebar.refreshWorkflowCompletions = vi.fn();
  sidebar.sessionIdentityFrame = () => undefined;
  sidebar.displayMode = () => "agent";
  sidebar.postMode = vi.fn();
  sidebar.postRepoCatalog = vi.fn();
  sidebar.postSessionName = vi.fn();
  sidebar.buildSessionsList = () => ({ type: "sessions", entries: [], activeId: session.activeSessionId });
  if (source === "remote") sidebar.focusRemoteSession("browser-view", session);
  else sidebar.focusSession(session);
  // A second focus request before META's async write settles must not append twice.
  sidebar.restorePersistedDraft(session, source === "remote" ? { clientId: "browser-view" } : "local");
  await sidebar.sessionMetaWrites;
  const message = { type: "restoreComposer", text: "latest", sessionId: session.activeSessionId, chips: [chip], draft: true };
  if (source === "remote") {
    expect(sidebar.sendRemoteClient).toHaveBeenCalledWith("browser-view", message);
    expect(sidebar.sendRemoteClient.mock.calls.filter(([, msg]) => msg.type === "restoreComposer")).toHaveLength(1);
    expect(sidebar.postLocal).not.toHaveBeenCalled();
  } else {
    expect(sidebar.postLocal).toHaveBeenCalledWith(message);
    expect(sidebar.postLocal).toHaveBeenCalledOnce();
  }
  expect(sidebar.emit).not.toHaveBeenCalledWith(session, expect.objectContaining({ type: "restoreComposer" }));
  expect(session.chips).toEqual([]);
  expect(session.restoredChips).toEqual([chip]);
  expect(sidebar.state.get("grok.sessionMeta", {})[session.activeSessionId]).not.toHaveProperty("queuedDraft");
  expect(sidebar.state.get("grok.sessionMeta", {})[session.activeSessionId]).not.toHaveProperty("queuedDraftChips");
});

it("appends multiple parked Edit messages and their files atomically", async () => {
  const { sidebar, session } = makeRewindSidebar(false);
  sidebar.focused = new Session();
  const chips = ["one", "two"].map(id => ({ id, path: `/repo/${id}.txt`, relPath: `${id}.txt`, kind: "file" as const }));
  for (const chip of chips) (GrokSidebar.prototype as any).restoreComposerFor.call(sidebar, session, undefined, chip.id, [chip]);
  await sidebar.sessionMetaWrites;
  expect(sidebar.state.get("grok.sessionMeta", {})[session.activeSessionId]).toMatchObject({
    queuedDraft: "one\n\ntwo", queuedDraftChips: expect.arrayContaining(chips),
  });
});

it("Edit never restores a supplied chip when the host has no attachment record", async () => {
  const { sidebar, session, original } = makeRewindSidebar(false);
  original.executeRewind.mockResolvedValueOnce({ success: true, targetPromptIndex: 1, revertedFiles: [] } as any);
  await sidebar.onMessage({ type: "editLastMessage", userBubbleIndex: 1, totalUserBubbles: 2, text: "latest",
    chips: [{ id: "forged", path: "/outside/private.txt", kind: "file" }] }, "local");
  expect(sidebar.restoreComposerFor).toHaveBeenCalledWith(session, undefined, "latest", undefined, false, undefined);
});

describe.each(["editLastMessage", "rewindSession"] as const)("%s lifecycle", (type) => {
  const request = { type, userBubbleIndex: 0, text: "original draft", totalUserBubbles: 2 };

  describe.each(["confirmation", "listing"] as const)("delayed %s", (delay) => {
    it.each(["new-turn", "started-and-finished-turn", "replaced-client"])("refuses a stale browser request after %s", async (change) => {
      // Both views hold the same Session object. Listing-only cases have no
      // file changes, so they must be guarded even without a confirmation.
      const { sidebar, session, original, replacement, points, confirmation } = makeRewindSidebar(delay === "confirmation");
      const listing = deferred<typeof points>();
      if (delay === "listing") original.listRewindPoints.mockReturnValueOnce(listing.promise);
      const pending = sidebar.onMessage(request, "remote", "browser-view");
      const id = delay === "confirmation" ? await confirmation.promise : undefined;
      expect(original.listRewindPoints).toHaveBeenCalledOnce();
      expect(original.executeRewind).not.toHaveBeenCalled();

      if (change !== "replaced-client") {
        // The desk starts another turn while the browser is waiting.
        session.status = "working";
        session.userMessageCount++;
        // Finishing leaves client, generation and session id unchanged.
        if (change === "started-and-finished-turn") session.status = "done";
      } else {
        session.gen++;
        session.activeSessionId = "replacement-session";
        session.client = replacement as any;
      }

      if (id) await sidebar.onMessage({ type: "uiConfirmAnswer", id, ok: true }, "remote", "browser-view");
      else listing.resolve(points);
      await pending;

      expect(original.executeRewind).not.toHaveBeenCalled();
      expect(replacement.executeRewind).not.toHaveBeenCalled();
      expect(sidebar.reportRequester).toHaveBeenCalledOnce();
      expect(sidebar.reportRequester).toHaveBeenCalledWith(
        expect.objectContaining({ clientId: "browser-view" }), "warning",
        expect.stringMatching(/(?:Edit|Rewind) cancelled because the conversation changed or another turn started/),
      );
      expect(sidebar.sendRemoteClient).toHaveBeenCalledWith("browser-view", expect.objectContaining({
        type: "hostNotice", level: "warning", text: expect.stringContaining("Nothing was rewound."),
      }));
      expect(sidebar.host.showWarningMessage).not.toHaveBeenCalled();
      expect(sidebar.applyRewindToView).not.toHaveBeenCalled();
      expect(sidebar.restoreComposerFor).not.toHaveBeenCalled();
      expect(sidebar.truncateSessionCardsAfterRewind).not.toHaveBeenCalled();
    });
  });

  it.each(["client", "generation", "session-id", "needs-you"])("independently rechecks %s for a desk confirmation", async (change) => {
    const { sidebar, session, original, replacement, confirmation } = makeRewindSidebar();
    const pending = sidebar.onMessage(request, "local");
    const id = await confirmation.promise;
    if (change === "client") session.client = replacement as any;
    if (change === "generation") session.gen++;
    if (change === "session-id") session.activeSessionId = "replacement-session";
    if (change === "needs-you") session.status = "needs-you";
    await sidebar.onMessage({ type: "uiConfirmAnswer", id, ok: true }, "local");
    await pending;
    expect(original.executeRewind).not.toHaveBeenCalled();
    expect(replacement.executeRewind).not.toHaveBeenCalled();
    expect(sidebar.reportRequester).toHaveBeenCalledOnce();
    expect(sidebar.reportRequester).toHaveBeenCalledWith(
      undefined, "warning", expect.stringContaining("Nothing was rewound."),
    );
    expect(sidebar.host.showWarningMessage).toHaveBeenCalledOnce();
    expect(sidebar.sendRemoteClient).not.toHaveBeenCalled();
  });

  it.each([true, false])("still executes an unchanged, finished conversation (file changes: %s)", async (hasFiles) => {
    const { sidebar, original, confirmation } = makeRewindSidebar(hasFiles);
    const pending = sidebar.onMessage(request, "remote", "browser-view");
    if (hasFiles) {
      const id = await confirmation.promise;
      await sidebar.onMessage({ type: "uiConfirmAnswer", id, ok: true }, "remote", "browser-view");
    }
    await pending;
    expect(original.executeRewind).toHaveBeenCalledOnce();
    expect(original.executeRewind).toHaveBeenCalledWith({ targetPromptIndex: 0, mode: "all" });
  });

  it("still cancels when the confirmation is declined", async () => {
    const { sidebar, original, confirmation } = makeRewindSidebar();
    const pending = sidebar.onMessage(request, "remote", "browser-view");
    const id = await confirmation.promise;
    await sidebar.onMessage({ type: "uiConfirmAnswer", id, ok: false }, "remote", "browser-view");
    await pending;
    expect(original.executeRewind).not.toHaveBeenCalled();
    expect(sidebar.reportRequester).not.toHaveBeenCalled();
  });
});

describe("historyEventCount", () => {
  it("skips synthesized hook rows, which do not replay one-for-one (#215)", () => {
    const hook = { toolCallId: "afk-hook-1", status: "in_progress", _meta: { afkPilotHook: true } };
    expect(historyEventCount([
      { type: "messageChunk", text: "reply" },
      { type: "toolCall", call: hook },
      { type: "toolCallUpdate", call: { ...hook, status: "completed" } },
      { type: "toolCall", call: { toolCallId: "t1" } },
    ] as any)).toBe(2);
  });
});

describe("parseRewindPoints", () => {
  const row = {
    prompt_index: 0,
    created_at: "2026-07-23T03:00:00Z",
    num_file_snapshots: 2,
    has_file_changes: true,
    prompt_preview: "Fix the auth bug",
  };

  it("parses bare { rewind_points }", () => {
    const pts = parseRewindPoints({ rewind_points: [row] });
    expect(pts).toHaveLength(1);
    expect(pts[0]).toEqual({
      promptIndex: 0,
      createdAt: "2026-07-23T03:00:00Z",
      numFileSnapshots: 2,
      hasFileChanges: true,
      promptPreview: "Fix the auth bug",
    });
  });

  it("unwraps a double-wrapped result", () => {
    expect(parseRewindPoints({ result: { rewind_points: [row] } })).toHaveLength(1);
  });

  it("parses a bare array", () => {
    expect(parseRewindPoints([row])).toHaveLength(1);
  });

  it("returns [] for empty / garbage", () => {
    expect(parseRewindPoints(null)).toEqual([]);
    expect(parseRewindPoints({})).toEqual([]);
    expect(parseRewindPoints({ rewind_points: [] })).toEqual([]);
  });

  it("skips rows without a valid prompt_index", () => {
    expect(parseRewindPoint({ prompt_preview: "x" })).toBeNull();
    expect(parseRewindPoint({ prompt_index: -1 })).toBeNull();
  });

  it("accepts camelCase fallbacks", () => {
    const p = parseRewindPoint({
      promptIndex: 3,
      createdAt: "t",
      numFileSnapshots: 0,
      hasFileChanges: false,
      promptPreview: "hi",
    });
    expect(p?.promptIndex).toBe(3);
    expect(p?.promptPreview).toBe("hi");
  });
});

describe("parseRewindExecute", () => {
  it("parses a successful execute result", () => {
    const r = parseRewindExecute({
      success: true,
      target_prompt_index: 1,
      mode: "all",
      reverted_files: ["a.ts"],
      clean_files: [],
      conflicts: [],
      prompt_text: "Say B",
      error: null,
    });
    expect(r).toEqual({
      success: true,
      targetPromptIndex: 1,
      mode: "all",
      revertedFiles: ["a.ts"],
      cleanFiles: [],
      conflicts: [],
      promptText: "Say B",
      error: null,
    });
  });

  it("parses success:false with an error string", () => {
    const r = parseRewindExecute({
      success: false,
      target_prompt_index: 0,
      mode: "all",
      reverted_files: [],
      clean_files: [],
      conflicts: [],
      prompt_text: null,
      error: "Cannot rewind to prompt #0 — current prompt index is 0",
    });
    expect(r?.success).toBe(false);
    expect(r?.error).toMatch(/Cannot rewind/);
  });

  it("returns null without a boolean success", () => {
    expect(parseRewindExecute({ target_prompt_index: 1 })).toBeNull();
    expect(parseRewindExecute(null)).toBeNull();
  });

  it("unwraps double-wrapped payloads", () => {
    const r = parseRewindExecute({
      result: {
        success: true,
        target_prompt_index: 0,
        mode: "conversation_only",
        reverted_files: [],
        clean_files: [],
        conflicts: [],
        prompt_text: "x",
        error: null,
      },
    });
    expect(r?.mode).toBe("conversation_only");
  });
});

describe("selectableRewindPoints / labels", () => {
  const pts = [
    { promptIndex: 0, createdAt: "2026-07-23T01:00:00Z", numFileSnapshots: 0, hasFileChanges: false, promptPreview: "alpha" },
    { promptIndex: 1, createdAt: "2026-07-23T01:01:00Z", numFileSnapshots: 1, hasFileChanges: true, promptPreview: "beta" },
    { promptIndex: 2, createdAt: "2026-07-23T01:02:00Z", numFileSnapshots: 0, hasFileChanges: false, promptPreview: "gamma" },
  ];

  it("drops the latest tip (no-op target)", () => {
    const sel = selectableRewindPoints(pts);
    expect(sel.map((p) => p.promptIndex)).toEqual([0, 1]);
  });

  it("returns [] when only one point exists", () => {
    expect(selectableRewindPoints([pts[0]])).toEqual([]);
    expect(selectableRewindPoints([])).toEqual([]);
  });

  it("numbers by VISIBLE position, never the wire prompt_index", () => {
    // The wire index counts turns the user can't see (hidden primer, marker-only
    // plan verdicts), so labelling with it yields "#1 #2 … #6 #8" — a sequence
    // that matches nothing on screen.
    expect(formatRewindPointLabel(pts[0], 1)).toBe("1. alpha");
    expect(formatRewindPointLabel(pts[1], 2)).toBe("2. beta · 1 file");
  });

  it("drops the number entirely when there is no visible position", () => {
    // Better no number than a wrong one.
    expect(formatRewindPointLabel(pts[0])).toBe("alpha");
    expect(formatRewindPointLabel(pts[1], 0)).toBe("beta · 1 file");
  });

  it("formats a locale timestamp detail", () => {
    const d = formatRewindPointDetail(pts[0]);
    expect(d).toBeTruthy();
    expect(formatRewindPointDetail({ ...pts[0], createdAt: "" })).toBeUndefined();
  });

  it("builds a confirm message for the target bubble", () => {
    const msg = rewindConfirmMessage(pts[1], "all");
    expect(msg).toMatch(/Rewind to this message/i);
    expect(msg).toContain("beta");
    expect(msg).toMatch(/discarded|restored/i);
  });
});

describe("REWIND_MODES", () => {
  it("lists the four wire modes", () => {
    expect(REWIND_MODES).toEqual(["all", "conversation_only", "code_only", "files_only"]);
  });
});

describe("userFacingRewindPoints / resolveUserBubbleRewind", () => {
  const primer = {
    promptIndex: 0,
    createdAt: "t0",
    numFileSnapshots: 0,
    hasFileChanges: false,
    promptPreview: "[grok-build-vscode primer v4]\n\n## HIDDEN PRIMER",
  };
  const u0 = {
    promptIndex: 1,
    createdAt: "t1",
    numFileSnapshots: 0,
    hasFileChanges: false,
    promptPreview: "first user message",
  };
  const u1 = {
    promptIndex: 2,
    createdAt: "t2",
    numFileSnapshots: 1,
    hasFileChanges: true,
    promptPreview: "second user message",
  };
  const u2 = {
    promptIndex: 3,
    createdAt: "t3",
    numFileSnapshots: 0,
    hasFileChanges: false,
    promptPreview: "third user message",
  };
  const all = [primer, u0, u1, u2];

  it("hides the primer and system-reminder points", () => {
    expect(isHiddenRewindPoint(primer)).toBe(true);
    expect(isHiddenRewindPoint(u0)).toBe(false);
    expect(
      isHiddenRewindPoint({
        ...u0,
        promptPreview: "<system-reminder>bg task</system-reminder>",
      }),
    ).toBe(true);
  });

  it("maps bubble index past the primer to the wire prompt_index", () => {
    const facing = userFacingRewindPoints(all);
    expect(facing.map((p) => p.promptIndex)).toEqual([1, 2, 3]);
    expect(resolveUserBubbleRewind(all, 0)?.promptIndex).toBe(1);
    expect(resolveUserBubbleRewind(all, 1)?.promptIndex).toBe(2);
  });

  it("returns null for the tip bubble and out-of-range", () => {
    expect(resolveUserBubbleRewind(all, 2)).toBeNull(); // tip
    expect(resolveUserBubbleRewind(all, 99)).toBeNull();
    expect(resolveUserBubbleRewind(all, -1)).toBeNull();
  });

  it("works when there is no primer", () => {
    const bare = [u0, u1].map((p, i) => ({ ...p, promptIndex: i }));
    expect(resolveUserBubbleRewind(bare, 0)?.promptIndex).toBe(0);
    expect(resolveUserBubbleRewind(bare, 1)).toBeNull();
  });
});


// Edit-and-resend (#56).
//
// PROBE-VERIFIED SEMANTICS (research/rewind-semantics-probe.cjs, CLI 0.2.111):
// `_x.ai/rewind/execute` DISCARDS the target prompt as well as everything after
// it. A 4-prompt session rewound to #1 went 4 points -> 1; rewound to the tip
// #3 it went 4 -> 3. The tip IS a legal target.
//
// The method name reads like "rewind TO N, keeping N". It does not. Building on
// that reading made Edit eat one extra turn every time, so these tests assert
// the target is the edited message's OWN point.
describe("resolveEditRewindTarget (#56)", () => {
  const pt = (promptIndex: number, promptPreview: string) => ({
    promptIndex,
    createdAt: `t${promptIndex}`,
    numFileSnapshots: 0,
    hasFileChanges: false,
    promptPreview,
  });
  const primer = pt(0, "[grok-build-vscode primer v4]\n\n## HIDDEN PRIMER");
  const one = pt(1, "I'm testing something. Repeat after me: One");
  const two = pt(2, "Two");
  const three = pt(3, "Three");
  const four = pt(4, "Four");
  const all = [primer, one, two, three, four];

  it("targets the edited message ITSELF, so only that turn is discarded", () => {
    // The reported bug: editing "Four" (bubble 3) targeted "Three" and lost it
    // too. It must target #4.
    expect(resolveEditRewindTarget(all, 3)?.promptIndex).toBe(4);
  });

  it("maps every bubble to its own point, primer skipped", () => {
    expect([0, 1, 2, 3].map((i) => resolveEditRewindTarget(all, i)?.promptIndex))
      .toEqual([1, 2, 3, 4]);
  });

  it("targets the first user message's own point, leaving the primer intact", () => {
    // #1 is discarded, #0 (the primer + its "ok") survives — which it must, or
    // the session loses the plan-verdict protocol.
    expect(resolveEditRewindTarget(all, 0)?.promptIndex).toBe(1);
  });

  it("works on an unprimed session's first message", () => {
    const bare = [pt(0, "only message")];
    expect(resolveEditRewindTarget(bare, 0)?.promptIndex).toBe(0);
  });

  it("is not confused by an unsorted points array", () => {
    expect(resolveEditRewindTarget([four, primer, two, one, three], 3)?.promptIndex).toBe(4);
  });

  it("returns null for a bubble with no point — NOT a wrong-turn guess", () => {
    // A steered message paints a bubble but has no rewind point, so the index
    // can overrun the list. Guessing here would discard someone else's turn.
    expect(resolveEditRewindTarget(all, 4)).toBeNull();
    expect(resolveEditRewindTarget([], 0)).toBeNull();
  });

  it("rejects a non-integer / negative index", () => {
    expect(resolveEditRewindTarget(all, -1)).toBeNull();
    expect(resolveEditRewindTarget(all, 1.5)).toBeNull();
    expect(resolveEditRewindTarget(all, NaN)).toBeNull();
  });

  it("confirm text promises the message comes back, and names files only when there are some", () => {
    const withFiles = editRewindConfirmMessage({ ...three, hasFileChanges: true }, true);
    expect(withFiles).toContain("put back in the composer");
    expect(withFiles).toContain("files it changed in that turn will be restored");
    const noFiles = editRewindConfirmMessage(three, false);
    expect(noFiles).toContain("Earlier messages are untouched");
    expect(noFiles).not.toContain("files it changed");
  });
});

// The confirm dialog is the only place the user learns what they're about to
// lose. It said "Conversation AFTER this turn will be discarded", which claimed
// the clicked message survives — the opposite of what the wire does.
describe("rewindConfirmMessage matches the wire's discard semantics", () => {
  const p = {
    promptIndex: 2,
    createdAt: "t",
    numFileSnapshots: 1,
    hasFileChanges: true,
    promptPreview: "beta",
  };

  it("says THIS message goes too, not just what follows", () => {
    for (const mode of ["all", "conversation_only"] as const) {
      const msg = rewindConfirmMessage(p, mode);
      expect(msg).toContain("This message and everything after it");
      expect(msg).not.toMatch(/after this turn will be discarded/i);
    }
  });

  it("files-only still leaves the conversation alone", () => {
    expect(rewindConfirmMessage(p, "files_only")).toContain("conversation stays");
  });
});

// The count handed to truncateResolvedAfter after a rewind. Execute discards
// the target, so the survivors are the user-facing points strictly before it.
describe("survivingUserMessagesAfterRewind", () => {
  const pt = (promptIndex: number, promptPreview: string) => ({
    promptIndex,
    createdAt: `t${promptIndex}`,
    numFileSnapshots: 0,
    hasFileChanges: false,
    promptPreview,
  });
  // Mirrors the real reported session: primer, six bubbles, a marker-only plan
  // verdict at #7 that renders no bubble, then a final bubble at #8.
  const all = [
    pt(0, "[grok-build-vscode primer v4]"),
    pt(1, "One"),
    pt(2, "Two"),
    pt(3, "Three"),
    pt(6, "Present a no-op plan"),
    pt(7, "[Plan rejected]"),
    pt(8, "Repeat: Six"),
  ];

  it("counts only the bubbles before the discarded target", () => {
    expect(survivingUserMessagesAfterRewind(all, pt(8, "Repeat: Six"))).toBe(4);
  });

  it("does not count hidden plumbing points (primer / plan verdict)", () => {
    // #7 is a marker-only verdict and #0 the primer — neither is a user bubble,
    // so neither may inflate the count or every card lands one turn too late.
    expect(survivingUserMessagesAfterRewind(all, pt(6, "Present a no-op plan"))).toBe(3);
  });

  it("is 0 when the first user message is discarded", () => {
    expect(survivingUserMessagesAfterRewind(all, pt(1, "One"))).toBe(0);
  });

  it("counts every bubble when the target is past them all", () => {
    expect(survivingUserMessagesAfterRewind(all, pt(99, "future"))).toBe(5);
  });
});

// The replay buffer is what a focus-swap replays to rebuild the chat, so it has
// to be cut at the same point the DOM is — otherwise switching sessions and back
// resurrects every turn the rewind just discarded.
describe("truncateReplayBuffer", () => {
  const u = (steer?: boolean): HostMsg => ({ type: "userMessage", text: "prompt", ...(steer ? { steer: true } : {}) });
  const a: HostMsg = { type: "agentEnd" };
  const t: HostMsg = { type: "toolCall", call: {} };

  it("keeps everything before the first discarded user message", () => {
    const buf = [u(), a, u(), t, a, u(), a];
    expect(truncateReplayBuffer(buf, 2)).toEqual([u(), a, u(), t, a]);
  });

  it("keeps the whole buffer when nothing is discarded", () => {
    const buf = [u(), a, u(), a];
    expect(truncateReplayBuffer(buf, 2)).toBe(buf);
    expect(truncateReplayBuffer(buf, 5)).toBe(buf);
  });

  it("empties the buffer when no message survives", () => {
    expect(truncateReplayBuffer([u(), a, u(), a], 0)).toEqual([]);
  });

  it("does NOT count steered messages — they bubble but aren't prompts", () => {
    // Same rule as the DOM: a steer has no rewind point. Counting it would cut
    // one turn early and drop a message the CLI still has. Here the steer rides
    // inside surviving turn 1, so it stays and shifts nothing.
    const buf = [u(), a, u(true), a, u(), a, u(), a];
    expect(truncateReplayBuffer(buf, 2)).toEqual([u(), a, u(true), a, u(), a]);
  });

  it("keeps a steer that belongs to the last surviving turn", () => {
    const buf = [u(), a, u(), u(true), a, u(), a];
    expect(truncateReplayBuffer(buf, 2)).toEqual([u(), a, u(), u(true), a]);
  });

  it("cuts reopened chunk groups at the first discarded prompt in reopened and mixed history", () => {
    const chunk = (text: string, startsMessage?: true): HostMsg => ({ type: "userMessageChunk", text, startsMessage });
    const primer = [chunk("[grok-build-vscode "), chunk("primer v4]"), a];
    const first = [chunk("first "), chunk("prompt"), chunk("The user sent a message ", true),
      chunk("while you were working:\nsteer"), a];
    const hidden = [chunk("<system-reminder>maintenance", true), chunk("[Plan approved]", true), a];
    const second = [chunk("[Plan rejected]", true), chunk(" second prompt"), a];
    const third = [chunk("third ", true), chunk("prompt"), a];
    const reopened = [...primer, ...first, ...hidden, ...second, ...third];
    expect(truncateReplayBuffer(reopened, 2)).toEqual([...primer, ...first, ...hidden, ...second]);
    expect(truncateReplayBuffer(reopened, 0)).toEqual(primer);

    const liveSteer = [u(true), a];
    const mixed = [...reopened, ...liveSteer, u(), a, u(), a];
    expect(truncateReplayBuffer(mixed, 3)).toEqual([...reopened, ...liveSteer]);
    expect(truncateReplayBuffer(mixed, 4)).toEqual([...reopened, ...liveSteer, u(), a]);
  });

  it("does not mutate the input", () => {
    const buf = [u(), a, u(), a];
    truncateReplayBuffer(buf, 1);
    expect(buf).toHaveLength(4);
  });

  it("treats a negative count as everything discarded", () => {
    expect(truncateReplayBuffer([u(), a], -1)).toEqual([]);
  });
});

// Whether a rewind shows a confirm at all. mode:"all" restores files for the
// target AND every turn after it, so checking the target alone under-reports —
// and under-reporting here means silently reverting code with no warning.
describe("anyFilesAfter (drives whether we confirm)", () => {
  const pt = (promptIndex: number, hasFileChanges = false) => ({
    promptIndex, createdAt: "t", numFileSnapshots: hasFileChanges ? 1 : 0,
    hasFileChanges, promptPreview: "p" + promptIndex,
  });

  it("is false for a chat-only rewind — no dialog needed", () => {
    const pts = [pt(0), pt(1), pt(2)];
    expect(anyFilesAfter(pts, pts[1])).toBe(false);
  });

  it("is true when the target itself touched files", () => {
    const pts = [pt(0), pt(1, true), pt(2)];
    expect(anyFilesAfter(pts, pts[1])).toBe(true);
  });

  it("is true when a LATER turn touched files — the under-report case", () => {
    // Rewinding to #1 also reverts #2's edits, so the target's own flag is not
    // enough to decide whether code is at stake.
    const pts = [pt(0), pt(1), pt(2, true)];
    expect(anyFilesAfter(pts, pts[1])).toBe(true);
  });

  it("ignores file changes in EARLIER turns, which survive the rewind", () => {
    const pts = [pt(0, true), pt(1), pt(2)];
    expect(anyFilesAfter(pts, pts[1])).toBe(false);
  });

  it("handles an empty point list", () => {
    expect(anyFilesAfter([], pt(0))).toBe(false);
  });
});

// The bubble→point map rests on two heuristics that can drift: preview-text
// detection of plumbing turns, and the CLI's interjection wording for steers.
// Drift doesn't error — it targets the WRONG turn and reverts the wrong files.
// So the counts are compared before executing, and a mismatch refuses.
describe("bubbleMapIsConsistent (refuse rather than mis-target)", () => {
  const pt = (promptIndex: number, promptPreview: string) => ({
    promptIndex, createdAt: "t", numFileSnapshots: 0, hasFileChanges: false, promptPreview,
  });
  const primer = pt(0, "[grok-build-vscode primer v4]");
  const pts = [primer, pt(1, "one"), pt(2, "two")];

  it("agrees when the wire and the screen match", () => {
    expect(bubbleMapIsConsistent(pts, 2)).toBe(true);
  });

  it("catches an unrecognized plumbing turn — the dangerous direction", () => {
    // A new silent turn shape we don't filter shows up as an extra wire point,
    // so bubble N would map one turn too late and revert someone else's edits.
    const withUnknownPlumbing = [...pts, pt(3, "<new-synthetic-shape/>")];
    expect(bubbleMapIsConsistent(withUnknownPlumbing, 2)).toBe(false);
  });

  it("catches a steer we failed to recognize on restore", () => {
    // If the interjection wording changes, the webview counts the steer as a
    // real bubble: 3 on screen, 2 on the wire.
    expect(bubbleMapIsConsistent(pts, 3)).toBe(false);
  });

  it("skips the check for an older webview that sends no count", () => {
    // Absent field must not break rewind for a stale webview.
    expect(bubbleMapIsConsistent(pts, undefined)).toBe(true);
  });

  it("handles the empty conversation", () => {
    expect(bubbleMapIsConsistent([], 0)).toBe(true);
    expect(bubbleMapIsConsistent([], 1)).toBe(false);
  });
});
