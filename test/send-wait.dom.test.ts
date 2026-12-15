// The "Sending your message" strip on a remote must settle once the host has
// answered the send, whatever else the page went through in between. It used
// to wait for an echo matched against pending-submission fields that a
// clearMessages (relay reattach, CLI respawn) resets, and for an exact text
// match after a queue divert — so a delivered, answered message could leave
// "… 3:23 so far. Waiting for confirmation." up until the next send.
import { afterEach, describe, expect, it, vi } from "vitest";
import { bootWebview, click, dispatch, press, type Harness } from "./webview-harness";

const opened: Harness[] = [];
const upLink = () => ({ reachable: true, phase: "up", since: Date.now(), restored: true, connection: 1 });
const IMPLICIT = { id: "implicit:/repo/a.ts", path: "/repo/a.ts", relPath: "a.ts", hidden: false };

function boot(hold?: (text: string, chipIds: string[]) => string | false): Harness {
  const h = bootWebview({ remote: true, beforeScripts: (win) => {
    (win as any).afkpilotHostLink = upLink();
    (win as any).__grokHoldRemoteSend = hold;
  } });
  opened.push(h);
  dispatch(h.window, { type: "initialState", cwd: "/repo", capabilities: { remoteSteering: true } });
  dispatch(h.window, { type: "session", sessionId: "s1", models: [] });
  dispatch(h.window, { type: "setBusy", value: false });
  return h;
}
const strip = (h: Harness) => h.doc.getElementById("host-wait-strip");
const pending = (h: Harness) => { const s = strip(h); return !!s && !s.hidden && s.dataset.state === "pending"; };
const composer = (h: Harness) => h.doc.getElementById("input") as HTMLTextAreaElement;
const sends = (h: Harness) => h.posted.filter((m) => m.type === "send");
const optimistic = (h: Harness) => h.doc.querySelector(".msg.user[data-optimistic]");
function type(h: Harness, text: string) {
  (h.doc.getElementById("input") as HTMLTextAreaElement).value = text;
  click(h.window, h.doc.getElementById("send-btn")!);
  // A hand-back must not take focus; start each check with the composer blurred.
  (h.doc.activeElement as HTMLElement | null)?.blur?.();
  return sends(h).at(-1)!;
}
function bind(h: Harness, id: string, messages = 0) {
  dispatch(h.window, { type: "sessions", activeId: id, entries: [
    { id, cwd: "/repo", displayName: id, numMessages: messages, updatedAt: 1 },
  ], dots: {}, offset: 0, total: 1 });
}
function answer(h: Harness, reply = "Hello back") {
  dispatch(h.window, { type: "agentStart" });
  dispatch(h.window, { type: "messageChunk", text: reply });
  dispatch(h.window, { type: "agentEnd", meta: {} });
}

afterEach(async () => {
  vi.restoreAllMocks();
  for (const h of opened.splice(0)) await h.window.happyDOM.abort();
});

describe("remote send wait", () => {
  it("settles on the host's echo of the submission", () => {
    const h = boot();
    const req = type(h, "htrtj");
    expect(req.submissionId).toBeTruthy();
    expect(pending(h)).toBe(true);
    dispatch(h.window, { type: "userMessage", text: "htrtj", chips: [], submissionId: req.submissionId });
    expect(pending(h)).toBe(false);
  });

  it("settles when the CLI respawns between the send and its echo", () => {
    const h = boot();
    const req = type(h, "htrtj");
    dispatch(h.window, { type: "clearMessages" });
    dispatch(h.window, { type: "setBusy", value: true, locked: true });
    dispatch(h.window, { type: "historyReplay", active: true });
    dispatch(h.window, { type: "userMessageChunk", text: "earlier prompt" });
    dispatch(h.window, { type: "messageChunk", text: "earlier answer" });
    dispatch(h.window, { type: "historyReplay", active: false });
    dispatch(h.window, { type: "setBusy", value: false });
    dispatch(h.window, { type: "userMessage", text: "htrtj", chips: [], submissionId: req.submissionId });
    answer(h);
    expect(pending(h)).toBe(false);
  });

  it("settles when a relay reattach replays the echo inside its snapshot", () => {
    const h = boot();
    const req = type(h, "htrtj");
    dispatch(h.window, { type: "clearMessages" });
    dispatch(h.window, { type: "historyReplay", active: true });
    dispatch(h.window, { type: "historyBatch", messages: [
      { type: "userMessage", text: "htrtj", chips: [], submissionId: req.submissionId },
      { type: "agentStart" },
      { type: "messageChunk", text: "Hello back" },
      { type: "agentEnd", meta: {} },
    ] });
    dispatch(h.window, { type: "historyReplay", active: false });
    expect(pending(h)).toBe(false);
  });

  it("settles when a send typed while the link was down is echoed after the attach burst", () => {
    const h = boot();
    const down = { reachable: false, phase: "waking", since: Date.now(), restored: false, connection: 2 };
    (h.window as any).afkpilotHostLink = down;
    dispatch(h.window, { type: "hostLink", link: down });
    const req = type(h, "htrtj");
    const up = { reachable: true, phase: "up", since: Date.now(), restored: true, connection: 2 };
    (h.window as any).afkpilotHostLink = up;
    dispatch(h.window, { type: "hostLink", link: up });
    dispatch(h.window, { type: "clearMessages" });
    dispatch(h.window, { type: "historyReplay", active: true });
    dispatch(h.window, { type: "historyBatch", messages: [{ type: "userMessage", text: "older", chips: [], submissionId: "x" }] });
    dispatch(h.window, { type: "historyReplay", active: false });
    dispatch(h.window, { type: "userMessage", text: "htrtj", chips: [], submissionId: req.submissionId });
    answer(h);
    expect(pending(h)).toBe(false);
  });

  it("leaves a waiting send unpainted, then submits it without editing a newer draft", () => {
    const hold = vi.fn(() => "held");
    const h = boot(hold);
    type(h, "While away");
    expect(hold).toHaveBeenCalledWith("While away", []);
    expect(sends(h)).toEqual([]);
    expect(h.doc.querySelector(".msg.user")).toBeNull();
    expect(h.doc.querySelector("#send-btn.stop")).toBeNull();
    expect(pending(h)).toBe(false);
    const input = h.doc.getElementById("input") as HTMLTextAreaElement;
    expect(input.value).toBe("");
    input.value = "a newer draft  ";
    expect((h.window as any).__grokSendWaitingMessage("While away", true, [])).toBe(true);
    expect(input.value).toBe("a newer draft  ");
    const req = sends(h).at(-1)!;
    expect(req.text).toBe("While away");
    expect(pending(h)).toBe(true);
    expect(h.doc.querySelector(".msg.user[data-optimistic]")?.textContent).toContain("While away");
    dispatch(h.window, { type: "userMessage", text: req.text, chips: [], submissionId: req.submissionId });
    expect(pending(h)).toBe(false);
  });

  it("takes down only the optimistic message named by the bounced submission", () => {
    const h = boot();
    const req = type(h, "Bounce me");
    const unpaint = (h.window as any).__grokUnpaintRemoteSend;
    unpaint("some-other-send");
    expect(h.doc.querySelector(".msg.user[data-optimistic]")).not.toBeNull();
    expect(pending(h)).toBe(true);
    expect(unpaint(req.submissionId)).toEqual([]);
    expect(h.doc.querySelector(".msg.user[data-optimistic]")).toBeNull();
    expect(h.doc.querySelector("#send-btn.stop")).toBeNull();
    expect(pending(h)).toBe(false);
    type(h, "Another message");
    expect(sends(h).map(m => m.text)).toEqual(["Bounce me", "Another message"]);
  });

  it("only sends the held attachment ids still available to the composer", () => {
    const h = boot();
    const sendWaiting = (h.window as any).__grokSendWaitingMessage;
    expect(sendWaiting("With a file", false, ["file:/repo/a.ts"])).toBe(false);
    expect(sends(h)).toEqual([]);
    const file = { id: "file:/repo/a.ts", path: "/repo/a.ts", relPath: "a.ts", hidden: false };
    const later = { id: "file:/repo/b.ts", path: "/repo/b.ts", relPath: "b.ts", hidden: false };
    dispatch(h.window, { type: "chips", chips: [file, later] });
    expect(sendWaiting("With a file", false, [file.id])).toBe(true);
    expect(sends(h).at(-1)?.chips).toEqual([file]);
  });

  it("settles as queued when the host diverts the send into its queue", () => {
    const h = boot();
    dispatch(h.window, { type: "chips", chips: [IMPLICIT] });
    type(h, "htrtj");
    dispatch(h.window, { type: "queuedSends", items: ["htrtj"], queued: [{ text: "htrtj" }] });
    expect(pending(h)).toBe(false);
  });

  it("stays settled when the dequeued echo's chip or text differs from the send", () => {
    for (const [queued, echo] of [
      [[{ text: "htrtj" }], { text: "htrtj", chips: [{ ...IMPLICIT, id: "implicit:/repo/b.ts", path: "/repo/b.ts", relPath: "b.ts" }] }],
      [[{ text: "htrtj" }, { text: "from desk" }], { text: "htrtj\n\nfrom desk", chips: [] }],
    ] as const) {
      const h = boot();
      dispatch(h.window, { type: "chips", chips: [IMPLICIT] });
      type(h, "htrtj");
      dispatch(h.window, { type: "queuedSends", items: queued.map((q) => q.text), queued });
      dispatch(h.window, { type: "submitQueuedSend", id: "33333333-3333-4333-8333-333333333333", text: echo.text });
      dispatch(h.window, { type: "queuedSends", items: [], queued: [] });
      dispatch(h.window, { type: "userMessage", ...echo });
      answer(h);
      expect(pending(h)).toBe(false);
    }
  });

  // The relay page hands a send back when it cannot follow the tab to a
  // conversation (a restore refused, or none to restore). Sometimes a reattach
  // has already reset the pending fields by then, and the strip used to count
  // "so far" for good after the text was back in the input (2026-12-06).
  it("ends when the send is handed back, with or without a reattach first", () => {
    for (const reattach of [false, true]) {
      const h = boot();
      type(h, "htrtj");
      if (reattach) dispatch(h.window, { type: "clearMessages" });
      expect(pending(h)).toBe(true);
      dispatch(h.window, { type: "restoreComposer", text: "htrtj" });
      expect(pending(h)).toBe(false);
      expect((h.doc.getElementById("input") as HTMLTextAreaElement).value).toBe("htrtj");
    }
  });

  it("keeps waiting when a different text is handed back", () => {
    const h = boot();
    type(h, "htrtj");
    dispatch(h.window, { type: "clearMessages" });
    dispatch(h.window, { type: "restoreComposer", text: "an older draft" });
    expect(pending(h)).toBe(true);
  });

  // Owner-hit 2026-12-06 17:20: from a new chat while his machine restarted, he
  // sent, got the text back, and sent again. The first send had left the view
  // busy, so the second went out as a queued send, came back too, and its
  // "Sending your message" counted "so far" until the next page load.
  it("a send made again after a hand-back goes out as a send, and its hand-back ends the strip", () => {
    const h = boot();
    type(h, "Hey");
    dispatch(h.window, { type: "restoreComposer", text: "Hey", handedBack: true, followTab: true });
    expect(pending(h)).toBe(false);
    click(h.window, h.doc.getElementById("send-btn")!);
    expect(h.posted.at(-1)?.type).toBe("send");
    expect(pending(h)).toBe(true);
    dispatch(h.window, { type: "restoreComposer", text: "Hey", handedBack: true, followTab: true });
    expect(pending(h)).toBe(false);
    expect((h.doc.getElementById("input") as HTMLTextAreaElement).value).toBe("Hey");
  });

  it("ends a queued send's wait when that text is handed back", () => {
    const h = boot();
    dispatch(h.window, { type: "setBusy", value: true });
    type(h, "a follow-up");
    expect(h.posted.at(-1)?.type).toBe("queueSend");
    expect(pending(h)).toBe(true);
    dispatch(h.window, { type: "restoreComposer", text: "a follow-up", handedBack: true });
    expect(pending(h)).toBe(false);
  });

  it("returns an interrupted send once, beside the draft, on a fresh binding", () => {
    const h = boot();
    bind(h, "s1");
    const req = type(h, "Could have arrived");
    composer(h).value = "new draft  ";
    expect((h.window as any).__grokRecoverRemoteSend(req.submissionId, true, false, true)).toBe(true);
    // The hand-back itself takes no focus. (A reset of an empty transcript
    // focuses the composer when the page has focus, as it always has.)
    expect(h.doc.activeElement).not.toBe(composer(h));
    expect((h.window as any).__grokRecoverRemoteSend(req.submissionId, true)).toBe(false);
    dispatch(h.window, { type: "clearMessages" });
    bind(h, "fresh");
    expect(pending(h)).toBe(false);
    expect(strip(h)?.textContent).toContain("Delivery wasn’t confirmed");
    expect(optimistic(h)).toBeNull();
    expect(composer(h).value).toBe("new draft  \n\nCould have arrived");
    expect(sends(h)).toHaveLength(1);
  });

  it.each([
    ["update drain", "The cloud host is updating. Please wait for it to reconnect."],
    ["send handler error", "Host: send failed — unavailable"],
    ["project unavailable", "That project folder is no longer open on the desktop. Select another project to continue."],
  ])("returns an unconfirmed send on %s", (_kind, message) => {
    const h = boot();
    type(h, "Still mine");
    expect(pending(h)).toBe(true);
    dispatch(h.window, { type: "error", text: message });
    expect(pending(h)).toBe(false);
    expect(strip(h)?.textContent).toContain("Delivery wasn’t confirmed");
    expect(composer(h).value).toBe("Still mine");
    expect(optimistic(h)).toBeNull();
    expect(h.doc.querySelector("#send-btn.stop")).toBeNull();
  });

  it("keeps a tagged refusal in the input through a reconnect reset", () => {
    const h = boot();
    const req = type(h, "Rate limited");
    composer(h).value = "keep my draft  ";
    dispatch(h.window, { type: "error", from: "relay", submissionId: req.submissionId,
      text: "Slow down — at most 5 messages per minute." });
    expect(pending(h)).toBe(false);
    expect(optimistic(h)).toBeNull();
    expect(composer(h).value).toBe("keep my draft  \n\nRate limited");
    dispatch(h.window, { type: "clearMessages" });
    expect(composer(h).value).toBe("keep my draft  \n\nRate limited");
    expect(h.doc.activeElement).not.toBe(composer(h));
  });

  it("keeps a local refusal separate from a steerable host queue with identical text", () => {
    const h = boot();
    type(h, "same words");
    dispatch(h.window, { type: "error", from: "relay", text: "Slow down — at most 5 messages per minute." });
    dispatch(h.window, { type: "initialized", info: { provider: "codex", steeringSupported: true, init: {} } });
    dispatch(h.window, { type: "session", sessionId: "s1", provider: "codex", models: [] });
    dispatch(h.window, { type: "setBusy", value: true });
    dispatch(h.window, { type: "queuedSends", items: ["same words"] });
    expect(h.doc.querySelector(".queued-tag")?.textContent).toBe("Not sent");
    expect(h.doc.querySelector(".queued-steer")).toBeNull();
    h.posted.length = 0;
    click(h.window, h.doc.querySelector(".queued-remove")!);
    expect(h.doc.querySelector(".queued-steer")).toBeTruthy();
    click(h.window, h.doc.querySelector(".queue-undo button")!);
    expect(h.doc.querySelector(".queued-tag")?.textContent).toBe("Not sent");
    expect(h.doc.querySelector(".queued-steer")).toBeNull();
    expect(h.posted).toEqual([]);
    click(h.window, h.doc.querySelector('.queued-text')!);
    expect(composer(h).value).toBe("same words");
    expect(h.doc.querySelector(".queued-tag")?.textContent).toBe("Queued");
    press(h.window, h.doc.querySelector(".queued-steer")!);
    expect(h.posted).toEqual([{ type: "steerSend", text: "same words", fromQueue: true }]);
  });

  it("moves an editable legacy refusal into the composer before clearMessages", () => {
    const h = boot();
    type(h, "Editable refusal");
    composer(h).value = "keep  ";
    dispatch(h.window, { type: "error", from: "relay", text: "Slow down — at most 5 messages per minute." });
    expect(pending(h)).toBe(false);
    expect(h.doc.querySelector(".queued-tag")?.textContent).toBe("Not sent");
    dispatch(h.window, { type: "clearMessages" });
    expect(h.doc.querySelector(".msg.queued")).toBeNull();
    expect(composer(h).value).toBe("keep  \n\nEditable refusal");
    expect(h.doc.activeElement).not.toBe(composer(h));
  });

  // The host holds a queued follow-up until a dispatch of it lands. Copying a
  // refused one into the composer left a draft the host then ignored as a
  // duplicate of its own dispatch (review p1 round 1).
  it("leaves a refused queued dispatch with the host and dispatches its next offer", () => {
    const h = boot();
    const dispatchMsg = { type: "submitQueuedSend", id: "33333333-3333-4333-8333-333333333333", text: "Queued refusal" };
    dispatch(h.window, { type: "queuedSends", items: [dispatchMsg.text] });
    dispatch(h.window, dispatchMsg);
    dispatch(h.window, { type: "error", from: "relay", text: "Slow down — at most 5 messages per minute." });
    expect(h.doc.querySelector(".queued-tag")?.textContent).toBe("Not sent");
    composer(h).value = "draft  ";
    dispatch(h.window, { type: "clearMessages" });
    dispatch(h.window, { type: "queuedSends", items: [dispatchMsg.text] });
    dispatch(h.window, dispatchMsg);
    expect(composer(h).value).toBe("draft  ");
    expect(sends(h).map(m => m.queuedSendId)).toEqual([dispatchMsg.id, dispatchMsg.id]);
  });

  it("queues a waiting follow-up released while the conversation's turn still runs", () => {
    const h = boot();
    dispatch(h.window, { type: "initialState", cwd: "/repo", capabilities: { remoteSteering: true, queueSendChips: true } });
    bind(h, "s1", 2);
    dispatch(h.window, { type: "setBusy", value: true });
    expect((h.window as any).__grokSendWaitingMessage("While the turn runs", false, [])).toBe(true);
    expect(sends(h)).toEqual([]);
    expect(h.posted.filter(m => m.type === "queueSend").map(m => m.text)).toEqual(["While the turn runs"]);
    // A locked busy state (a command the host is finishing) still refuses.
    const locked = boot();
    bind(locked, "s1", 2);
    dispatch(locked.window, { type: "setBusy", value: true, locked: true });
    expect((locked.window as any).__grokSendWaitingMessage("Not now", false, [])).toBe(false);
    // A host before per-entry queues (no queueSendChips) would merge it into
    // the queued entry and drop its attachments: it comes back instead.
    const old = boot();
    bind(old, "s1", 2);
    dispatch(old.window, { type: "setBusy", value: true });
    expect((old.window as any).__grokSendWaitingMessage("Old host", false, [])).toBe(false);
    expect(old.posted.filter(m => m.type === "queueSend")).toEqual([]);
  });

  it.each(["queueSend", "steerSend"] as const)("returns only the tagged %s refusal and keeps the real turn busy", (kind) => {
    const h = boot();
    if (kind === "steerSend") {
      dispatch(h.window, { type: "commandsUpdate", commands: [], steeringOwner: "grok" });
      dispatch(h.window, { type: "steerByDefault", value: true });
    }
    dispatch(h.window, { type: "agentStart" });
    type(h, "one");
    type(h, "two");
    const requests = h.posted.filter(m => m.type === kind);
    expect(requests.map(m => m.text)).toEqual(["one", "two"]);
    expect(requests[0].submissionId).toBeTruthy();
    expect(requests[1].submissionId).not.toBe(requests[0].submissionId);
    dispatch(h.window, { type: "error", from: "relay", submissionId: requests[1].submissionId,
      text: "Slow down — at most 5 messages per minute." });
    expect(composer(h).value).toBe("two");
    // The returned notice shows for a few seconds over the live "one" wait.
    expect(strip(h)?.dataset.state).toBe("returned");
    expect(h.doc.body.classList.contains("turn-busy")).toBe(true);
    dispatch(h.window, { type: "queuedSends", items: ["one"] });
    expect(pending(h)).toBe(false);
    expect(h.doc.querySelector(".queued-text")?.textContent).toBe("one");
  });

  it.each(["exit", "agentError"])("returns an un-echoed send when the host reports %s", (event) => {
    const h = boot();
    type(h, "Keep on failure");
    dispatch(h.window, { type: event, code: 1, text: "Process ended" });
    expect(composer(h).value).toBe("Keep on failure");
    expect(pending(h)).toBe(false);
    expect(optimistic(h)).toBeNull();
    expect(h.doc.querySelector("#send-btn.stop")).toBeNull();
    if (event === "agentError") {
      dispatch(h.window, { type: "restoreComposer", text: "Keep on failure" });
      expect(composer(h).value).toBe("Keep on failure");
    }
  });

  it.each(["exit", "agentError"])("returns an un-echoed queued contribution on %s", (event) => {
    const h = boot();
    dispatch(h.window, { type: "agentStart" });
    type(h, "Keep this contribution");
    expect(h.posted.some(m => m.type === "queueSend")).toBe(true);
    expect(pending(h)).toBe(true);
    dispatch(h.window, { type: event, code: 1, text: "Process ended" });
    expect(pending(h)).toBe(false);
    expect(composer(h).value).toBe("Keep this contribution");
    expect(h.doc.querySelector(".msg.user.queued, #send-btn.stop")).toBeNull();
  });

  it("parks an unconfirmed queued contribution in the conversation it came from", () => {
    const h = boot();
    bind(h, "s1", 2);
    dispatch(h.window, { type: "setBusy", value: true });
    type(h, "For the first conversation");
    expect(pending(h)).toBe(true);
    bind(h, "s2", 2);
    expect(pending(h)).toBe(false);
    expect(composer(h).value).toBe("");
    bind(h, "s1", 2);
    expect(composer(h).value).toBe("For the first conversation");
    expect(h.posted.filter(m => m.type === "queueSend")).toHaveLength(1);
  });

  it("takes down an attachment-only send on hand-back without adding blank lines", () => {
    const h = boot();
    const file = { id: "file:/repo/a.ts", path: "/repo/a.ts", relPath: "a.ts", hidden: false };
    dispatch(h.window, { type: "chips", chips: [file] });
    type(h, "");
    expect(pending(h)).toBe(true);
    expect(optimistic(h)).not.toBeNull();
    composer(h).value = "draft  ";
    dispatch(h.window, { type: "restoreComposer", text: "" });
    expect(pending(h)).toBe(false);
    expect(optimistic(h)).toBeNull();
    expect(composer(h).value).toBe("draft  ");
    expect(h.doc.querySelector("#send-btn.stop")).toBeNull();
    expect(h.doc.activeElement).not.toBe(composer(h));
  });

  it("ends an unattributed host error at the confirmation deadline", () => {
    const h = boot();
    const timers = vi.spyOn(h.window, "setTimeout");
    type(h, "No receipt");
    expect(pending(h)).toBe(true);
    dispatch(h.window, { type: "error", text: "An action failed without an identifier." });
    expect(pending(h)).toBe(true);
    const deadline = timers.mock.calls.find(([, delay]) => delay === 60000)?.[0];
    expect(typeof deadline).toBe("function");
    (deadline as () => void)();
    expect(pending(h)).toBe(false);
    expect(strip(h)?.textContent).toContain("Delivery wasn’t confirmed");
    expect(composer(h).value).toBe("No receipt");
    expect(optimistic(h)).toBeNull();
    expect(sends(h)).toHaveLength(1);
  });

  it("shows the same notice once when it repeats back to back", () => {
    const h = boot();
    const text = "This tab had not started a conversation yet, so your unsent message is back in the input.";
    dispatch(h.window, { type: "hostNotice", text });
    dispatch(h.window, { type: "hostNotice", text });
    const notices = () => [...h.doc.querySelectorAll("#messages .plan-notice")].map((n) => n.textContent);
    expect(notices()).toEqual([text]);
    dispatch(h.window, { type: "hostNotice", text: "Something else." });
    dispatch(h.window, { type: "hostNotice", text });
    expect(notices()).toEqual([text, "Something else.", text]);
  });
});
