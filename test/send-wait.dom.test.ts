// The "Sending your message" strip on a remote must settle once the host has
// answered the send, whatever else the page went through in between. It used
// to wait for an echo matched against pending-submission fields that a
// clearMessages (relay reattach, CLI respawn) resets, and for an exact text
// match after a queue divert — so a delivered, answered message could leave
// "… 3:23 so far. Waiting for confirmation." up until the next send.
import { afterEach, describe, expect, it, vi } from "vitest";
import { bootWebview, click, dispatch, type Harness } from "./webview-harness";

const opened: Harness[] = [];
const upLink = () => ({ reachable: true, phase: "up", since: Date.now(), restored: true, connection: 1 });
const IMPLICIT = { id: "implicit:/repo/a.ts", path: "/repo/a.ts", relPath: "a.ts", hidden: false };

function boot(hold?: (text: string, chipIds: string[]) => string | false): Harness {
  const h = bootWebview({ remote: true, beforeScripts: (win) => {
    (win as any).afkpilotHostLink = upLink();
    (win as any).__grokHoldRemoteSend = hold;
  } });
  opened.push(h);
  dispatch(h.window, { type: "initialState", cwd: "/repo" });
  dispatch(h.window, { type: "session", sessionId: "s1", models: [] });
  dispatch(h.window, { type: "setBusy", value: false });
  return h;
}
const strip = (h: Harness) => h.doc.getElementById("host-wait-strip");
const pending = (h: Harness) => { const s = strip(h); return !!s && !s.hidden && s.dataset.state === "pending"; };
const sends = (h: Harness) => h.posted.filter((m) => m.type === "send");
function type(h: Harness, text: string) {
  (h.doc.getElementById("input") as HTMLTextAreaElement).value = text;
  click(h.window, h.doc.getElementById("send-btn")!);
  return sends(h).at(-1)!;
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
