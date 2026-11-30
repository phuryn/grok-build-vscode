// The desk paints its own send at once, as a remote does.
//
// The host echoes `userMessage` only when the turn is about to start: the agent
// is up, attachments are read, the session is ready. In VS Code that is often a
// second or two after Send, and the composer has already cleared, so the message
// was nowhere on screen and the send read as lost. The placeholder covers that
// gap; the echo replaces it, a queued send becomes the queued block, and a send
// the host hands back (`restoreComposer`) leaves the transcript and returns to
// the composer once.
import { describe, expect, it } from "vitest";
import { bootWebview, dispatch } from "./webview-harness";

// A queued block is also `.msg.user`, so sent bubbles exclude it; the bubble
// carries a timestamp, so read the body rather than the whole node.
const bubbles = (doc: Document) =>
  [...doc.querySelectorAll(".msg.user:not(.queued) .body")].map((e) => (e.textContent || "").trim());
const placeholders = (doc: Document) => doc.querySelectorAll(".msg.user[data-optimistic]").length;
const queuedBlocks = (doc: Document) =>
  [...doc.querySelectorAll(".msg.queued .queued-text")].map((e) => e.textContent);

function send(doc: Document, text: string): void {
  (doc.getElementById("input") as HTMLTextAreaElement).value = text;
  (doc.getElementById("send-btn") as HTMLElement).click();
}

describe("the desk paints its own send before the host answers", () => {
  it("shows the message the moment Send is pressed", () => {
    const { window, doc, posted } = bootWebview();
    dispatch(window, { type: "setBusy", value: false });

    send(doc, "Hey");

    expect(posted.filter((p) => p.type === "send").map((p) => p.text)).toEqual(["Hey"]);
    expect(bubbles(doc)).toEqual(["Hey"]);
    expect(placeholders(doc)).toBe(1);
    // The desk carries no submission id: its echo needs none to be recognised.
    expect(posted.find((p) => p.type === "send")!.submissionId).toBeUndefined();
  });

  it("is replaced by the host's echo, never shown twice", () => {
    const { window, doc } = bootWebview();
    dispatch(window, { type: "setBusy", value: false });

    send(doc, "Hey");
    dispatch(window, { type: "userMessage", text: "Hey", chips: [] });

    expect(bubbles(doc)).toEqual(["Hey"]);
    expect(placeholders(doc)).toBe(0);
  });

  it("becomes the queued block when the host queues the send", () => {
    const { window, doc } = bootWebview();
    dispatch(window, { type: "setBusy", value: false });

    send(doc, "Hey");
    dispatch(window, { type: "queuedSends", items: ["Hey"] });

    expect(bubbles(doc)).toEqual([]);
    expect(queuedBlocks(doc)).toEqual(["Hey"]);
  });

  it("leaves the transcript when the host hands the send back, and the text returns once", () => {
    const { window, doc } = bootWebview();
    dispatch(window, { type: "setBusy", value: false });

    send(doc, "Hey");
    expect(doc.querySelector(".grokking")).not.toBeNull();
    // A pasted text the host could not read: the text comes back, with no turn
    // and no agentError to take the waiting indicator down.
    dispatch(window, { type: "restoreComposer", text: "Hey" });

    expect(bubbles(doc)).toEqual([]);
    expect((doc.getElementById("input") as HTMLTextAreaElement).value).toBe("Hey");
    expect(doc.querySelector(".grokking")).toBeNull();
  });

  it("keeps the placeholder when the restore is somebody else's text", () => {
    const { window, doc } = bootWebview();
    dispatch(window, { type: "setBusy", value: false });

    send(doc, "Hey");
    // A parked draft, and an edit-and-resend of an earlier prompt, are not this send.
    dispatch(window, { type: "restoreComposer", text: "Hey", draft: true });
    dispatch(window, { type: "restoreComposer", text: "an earlier prompt" });

    expect(bubbles(doc)).toEqual(["Hey"]);
    expect(placeholders(doc)).toBe(1);
  });

  it("leaves a send of attachments alone to the host's echo", () => {
    const { window, doc, posted } = bootWebview();
    dispatch(window, { type: "setBusy", value: false });
    const chip = { id: "image", path: "/image.png", relPath: "Image #1", imageIndex: 1, mimeType: "image/png" };
    dispatch(window, { type: "chips", chips: [chip] });

    send(doc, "");
    expect(posted.filter((p) => p.type === "send").map((p) => p.text)).toEqual([""]);
    // Nothing for the host to hand back if the agent does not start, so no placeholder.
    expect(placeholders(doc)).toBe(0);
    dispatch(window, { type: "setBusy", value: false });
    expect(placeholders(doc)).toBe(0);
  });

  it("the next send after a handed-back one is painted and answered normally", () => {
    const { window, doc } = bootWebview();
    dispatch(window, { type: "setBusy", value: false });

    send(doc, "Hey");
    dispatch(window, { type: "agentError", text: "Grok did not start." });
    dispatch(window, { type: "restoreComposer", text: "Hey" });
    send(doc, "Hey");
    dispatch(window, { type: "userMessage", text: "Hey", chips: [] });

    expect(bubbles(doc)).toEqual(["Hey"]);
    expect(placeholders(doc)).toBe(0);
  });
});
