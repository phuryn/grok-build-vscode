import { describe, it, expect } from "vitest";
import { bootWebview, dispatch } from './webview-harness';
import { chatSetupChanges } from '../src/chat-setup';

describe("turn boundaries", () => {
  for (const purpose of ["coding", "worktrees"] as const) {
    for (const detail of ["summary", "everything"] as const) {
      it("records the preselected " + purpose + " " + detail + " at completion", () => {
        const expand = detail === "everything";
        const prefs = {
          appPurpose: "coding" as const, worktreesEnabled: purpose === "worktrees",
          showThinking: expand, expandCommandOutputs: expand, expandDiffCard: expand
        };
        const answer = { reason: "done" as const, purpose, detail, detailChanged: false, purposeChanged: false };
        expect(chatSetupChanges(answer, prefs, { local: true, worktrees: true })).toContainEqual(
          { type: "setShowTurnDiffSummary", value: true });
      });
    }
  }
  it("preserves skipped onboarding", () => {
    expect(chatSetupChanges({
      reason: "sent", skipped: true, purpose: "coding", detail: "summary",
      detailChanged: false, purposeChanged: false
    }, {
      appPurpose: "coding", worktreesEnabled: false,
      showThinking: true, expandCommandOutputs: true, expandDiffCard: true
    }, { local: true, worktrees: true })).toEqual([]);
  });
  function turn(expand: boolean) {
    const view = bootWebview();
    const send = (m: any) => dispatch(view.window, m);
    send({ type: "appPurpose", value: "coding" });
    send({ type: "expandDiffCard", value: expand });
    send({ type: "userMessage", text: "Look at this file" });
    send({ type: "agentStart" });
    const edit = (id: string) => {
      const path = id + ".ts";
      send({ type: "toolCall", call: { toolCallId: id, kind: "edit", title: "Edit " + path } });
      send({
        type: "toolCallUpdate", call: {
          toolCallId: id, status: "completed", content: [
            { type: "diff", path, oldText: "a", newText: "b" }]
        }
      });
    };
    return { ...view, send, edit, cards: () => view.doc.querySelectorAll(".turn-diff-summary") };
  }
  it("keeps the expanded preference and never paints a moving card", () => {
    const h = turn(true);
    try {
      h.edit("alpha");
      expect.soft(h.cards()).toHaveLength(0);
      h.send({ type: "userMessage", text: "Also update beta", steer: true });
      h.edit("beta");
      expect.soft(h.cards()).toHaveLength(0);
      h.send({ type: "agentEnd" });
      expect(h.cards()).toHaveLength(1);
      expect(h.cards()[0].querySelector(".turn-diff-summary-title")?.textContent).toBe("Changed 2 files");
    } finally { h.window.close(); }
  });
  it("shows a collapsed card for Summary and can hide it", () => {
    const h = turn(false);
    try {
      h.edit("alpha");
      h.send({ type: "agentEnd" });
      const card = h.cards()[0];
      expect(h.doc.body.classList.contains("hide-turn-diff-summary")).toBe(false);
      expect(card.querySelector(".turn-diff-summary-header")?.getAttribute("aria-expanded")).toBe("false");
      h.send({ type: "showTurnDiffSummary", value: false });
      expect(h.doc.body.classList.contains("hide-turn-diff-summary")).toBe(true);
      h.send({ type: "showTurnDiffSummary", value: true });
      expect(h.doc.body.classList.contains("hide-turn-diff-summary")).toBe(false);
      expect(h.cards()[0]).toBe(card);
      expect(card.querySelector(".turn-diff-file-path")?.getAttribute("title")).toBe("alpha.ts");
    }
    finally { h.window.close(); }
  });
  for (const replay of [false, true]) {
    it("renders later tokens below the steer in " + (replay ? "replay" : "live chat"), () => {
      const h = turn(false);
      try {
        if (replay) h.send({ type: "historyReplay", active: true });
        h.send({ type: "messageChunk", text: "BeforeCorrection" });
        h.send({ type: "userMessage", text: "CorrectionHere", steer: true });
        h.send({ type: "messageChunk", text: "AfterCorrection" });
        h.send({ type: "agentEnd" });
        if (replay) h.send({ type: "historyReplay", active: false });
        const text = h.doc.getElementById("messages")!.textContent!;
        const order = ["BeforeCorrection", "CorrectionHere", "AfterCorrection"].map(t => text.indexOf(t));
        expect(order.every(n => n >= 0)).toBe(true);
        expect(order).toEqual([...order].sort((a, b) => a - b));
      } finally { h.window.close(); }
    });
  }
});
