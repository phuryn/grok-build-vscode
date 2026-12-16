import { describe, expect, it, vi } from "vitest";
import { makeImageChip } from "../src/chips";
import { queueSnapshotId } from "../src/queued-send";
import { parseRemoteWebviewMsg } from "../src/remote-frames";
import { deliveryId, queueDeliveryHost, type QueueHost } from "./remote-queue-fixture";

describe("remote queue delivery", () => {
  it("sends two attached photos and later local and remote text once into the background conversation", async () => {
    const h = queueDeliveryHost();
    const a = makeImageChip("/fixture/photo-a.png", 1, "image/png");
    const b = makeImageChip("/fixture/photo-b.png", 2, "image/png");
    h.session.chips = [a, b];
    h.sidebar.readImageChip = vi.fn(async chip => ({ index: chip.imageIndex, mimeType: "image/png", data: "AQID" }));
    await h.submit("first", "look at both", [a.id, b.id]);
    await h.sidebar.onMessage({ type: "queueSend", text: "desk note" }, "local");
    await h.submit("second", "phone note");
    expect(h.session.queuedSends.map(item => item.chips.length)).toEqual([2, 0, 0]);
    expect(h.remote).toContainEqual(expect.objectContaining({ type: "queuedSends", queued: expect.arrayContaining([
      expect.objectContaining({ id: deliveryId("first"), admitted: true }),
      expect.objectContaining({ id: deliveryId("second"), admitted: true }),
    ]) }));
    h.clients.detachClient("viewer");
    h.finish();
    await h.sidebar.maybeFlushQueuedSends(h.session);
    await h.sidebar.maybeFlushQueuedSends(h.session);
    expect(h.prompts).toEqual(["high"]);
    expect(h.blocksReceived.filter(block => block.type === "image")).toHaveLength(2);
    const text = h.blocksReceived.find(block => block.type === "text").text;
    expect(text).toMatch(/look at both[\s\S]*desk note[\s\S]*phone note/);
    expect(h.session.queuedSends).toEqual([]);
    expect(h.remote.some(frame => frame.type === "submitQueuedSend")).toBe(false);
  });

  it.each([
    ["provider startup", (h: QueueHost) => { h.session.priming = true; }],
    ["missing provider client", (h: QueueHost) => { h.session.client = undefined; }],
    ["replaced provider client", (h: QueueHost) => { h.session.client = Object.create(h.client); }],
    ["changed conversation", (h: QueueHost) => { h.session.activeSessionId = "other"; }],
    ["changed generation", (h: QueueHost) => { h.session.gen++; }],
    ["permission", (h: QueueHost) => { h.session.pendingPermissions.set("wait", {} as never); }],
    ["question", (h: QueueHost) => { h.session.pendingQuestions.set("wait", {} as never); }],
    ["review", (h: QueueHost) => { h.session.pendingExitPlans.set("wait", {} as never); }],
    ["mode transition", (h: QueueHost) => { h.session.queueModeChanges++; }],
    ["effective mode changed", (h: QueueHost) => { h.session.autoApprove = true; }],
    ["worktree revoked", (h: QueueHost) => { h.sidebar.authorizedSessionCwds = () => []; }],
    ["workspace lookup unavailable", (h: QueueHost) => {
      h.sidebar.authorizedSessionCwds = () => { throw new Error("Workspace lookup unavailable"); };
    }],
    ["working", (h: QueueHost) => { h.session.status = "working"; }],
    ["replay", (h: QueueHost) => { h.session.replaying = true; }],
    ["paused", (h: QueueHost) => { h.session.queuedSendPaused = true; }],
    ["host update", (h: QueueHost) => { h.sidebar.cloudHostUpdate = { admitting: false }; }],
  ] as const)("holds when there are no viewers and %s", async (_name, hold) => {
    const h = queueDeliveryHost();
    await h.submit("first", "hold this");
    h.clients.detachClient("viewer");
    h.finish();
    hold(h);
    await h.sidebar.maybeFlushQueuedSends(h.session);
    expect(h.prompts).toEqual([]);
    expect(h.session.queuedSends.map(item => item.text)).toEqual(["hold this"]);
  });

  it.each(["permission", "worktree", "mode", "Stop", "Edit", "Remove"] as const)(
    "rechecks %s after the photo read starts, preserving a later append", async (change) => {
      const h = queueDeliveryHost();
      const image = makeImageChip("/fixture/photo.png", 1, "image/png");
      h.session.chips = [image];
      let finishImage!: () => void;
      h.sidebar.readImageChip = vi.fn(() => new Promise(resolve => {
        finishImage = () => resolve({ index: 1, mimeType: "image/png", data: "AQID" });
      }));
      await h.submit("first", "before the read", [image.id]);
      h.finish();
      const delivery = h.sidebar.maybeFlushQueuedSends(h.session);
      await vi.waitFor(() => expect(h.sidebar.readImageChip).toHaveBeenCalledOnce());
      const queueId = queueSnapshotId(h.session.queuedSends);
      if (change === "Stop") {
        h.sidebar.armCancelRecovery = vi.fn();
        await h.receive({ type: "cancel" });
      } else if (change === "Edit" || change === "Remove") {
        await h.receive({ type: "clearQueuedSends", queueId, ...(change === "Edit" ? { restore: true } : {}) });
      } else if (change === "permission") h.session.pendingPermissions.set("wait", {} as never);
      else if (change === "mode") h.session.queueModeChanges++;
      else h.sidebar.authorizedSessionCwds = () => [];
      if (change === "Edit" || change === "Remove") h.session.status = "working";
      if (change !== "worktree") await h.submit("later", "later arrival");
      finishImage();
      await delivery;
      expect(h.prompts).toEqual([]);
      expect(h.session.queuedSends.map(item => item.text)).toEqual(
        change === "Edit" || change === "Remove" ? ["later arrival"]
          : change === "worktree" ? ["before the read"] : ["before the read", "later arrival"],
      );
      if (change === "Edit") {
        expect(h.remote).toContainEqual(expect.objectContaining({ type: "restoreComposer",
          chips: [expect.objectContaining({ id: image.id })] }));
      }
    },
  );

  it("claims exact entries once and leaves an append made before a definite Steer refusal", async () => {
    const h = queueDeliveryHost();
    const image = makeImageChip("/fixture/photo.png", 1, "image/png");
    h.session.chips = [image];
    h.sidebar.readImageChip = vi.fn(async () => ({ index: 1, mimeType: "image/png", data: "AQID" }));
    vi.spyOn(h.client, "honorsInterjectContent").mockReturnValue(true);
    let answer!: (result: "failed") => void;
    const steer = vi.spyOn(h.client, "interject").mockImplementation(() => new Promise(resolve => { answer = resolve; }));
    await h.submit("selected", "same words", [image.id]);
    const revision = queueSnapshotId(h.session.queuedSends);
    const action = { type: "steerQueued", queueRevision: revision, contributionIds: [deliveryId("selected")] };
    const attempt = h.receive(action);
    await vi.waitFor(() => expect(steer).toHaveBeenCalledOnce());
    await h.submit("append", "same words");
    await h.receive(action);
    answer("failed");
    await attempt;
    await h.receive(action);
    expect(steer).toHaveBeenCalledOnce();
    expect(h.session.queuedSends.map(item => [item.submissionId, item.chips.length])).toEqual([
      [deliveryId("selected"), 1], [deliveryId("append"), 0],
    ]);
    h.clients.detachClient("viewer");
    h.finish();
    await h.sidebar.maybeFlushQueuedSends(h.session);
    expect(h.prompts).toEqual(["high"]);
    expect(h.blocksReceived.filter(block => block.type === "image")).toHaveLength(1);
  });

  it.each(["ok", "unsupported"] as const)("an authored direct Steer with %s uses the same accepted entry", async outcome => {
    const h = queueDeliveryHost();
    const steer = vi.spyOn(h.client, "interject").mockResolvedValue(outcome);
    await h.submit("direct", "correction", [], true);
    expect(steer).toHaveBeenCalledOnce();
    if (outcome === "ok") {
      expect(h.session.queuedSends).toEqual([]);
      expect(h.remote).toContainEqual(expect.objectContaining({ type: "userMessage", steer: true, contributionIds: [deliveryId("direct")] }));
    } else {
      expect(h.session.queuedSends).toMatchObject([{ submissionId: deliveryId("direct"), text: "correction" }]);
      h.clients.detachClient("viewer");
      h.finish();
      await h.sidebar.maybeFlushQueuedSends(h.session);
      expect(h.prompts).toEqual(["high"]);
    }
  });

  it("keeps an uncertain Steer visible and paused", async () => {
    const h = queueDeliveryHost();
    vi.spyOn(h.client, "interject").mockImplementation(async (_text, _seen, _content, onWrite) => {
      onWrite?.(() => {});
      throw new Error("transport interrupted");
    });
    await h.submit("first", "check this", [], true);
    expect(h.session.queuedSends).toMatchObject([{ submissionId: deliveryId("first") }]);
    expect(h.session.queuedSendPaused).toBe(true);
    expect(h.prompts).toEqual([]);
  });

  it("Undo restores the original entry and a separate explicit submission has its own identity", async () => {
    const h = queueDeliveryHost();
    await h.submit("original", "edit this");
    const entry = h.session.queuedSends[0];
    const queueId = queueSnapshotId(h.session.queuedSends);
    await h.receive({ type: "clearQueuedSends", queueId });
    expect(h.session.queuedSends).toEqual([]);
    await h.receive({ type: "queueSend", text: "", chips: [], undoRemovalId: queueId });
    expect(h.session.queuedSends[0]).toBe(entry);
    expect(h.session.queuedSendRequiresRelay).toBe(false);
    await h.receive({ type: "clearQueuedSends", queueId: queueSnapshotId(h.session.queuedSends), restore: true });
    await h.submit("edited", "edited text");
    expect(h.session.queuedSends).toMatchObject([{ submissionId: deliveryId("edited"), text: "edited text" }]);
  });

  it("uses the legacy path after rollback and delivers previously accepted work independently", async () => {
    const h = queueDeliveryHost();
    await h.submit("accepted", "queued before rollback");
    h.disableQueueSubmit();
    await h.receive({ type: "queueSend", text: "legacy" });
    await h.submit("unsupported", "do not queue");
    expect(h.remote).toContainEqual(expect.objectContaining({ type: "error", submissionId: deliveryId("unsupported") }));
    h.clients.detachClient("viewer");
    h.finish();
    await h.sidebar.maybeFlushQueuedSends(h.session);
    expect(h.blocksReceived).toContainEqual(expect.objectContaining({ type: "text", text: expect.stringContaining("queued before rollback") }));
    expect(h.session.queuedSends).toMatchObject([{ text: "legacy", legacy: true }]);
    h.clients.ready("viewer");
    h.clients.setActive("viewer", h.session);
    await h.sidebar.maybeFlushQueuedSends(h.session);
    expect(h.remote).toContainEqual(expect.objectContaining({ type: "submitQueuedSend", text: "legacy" }));
  });

  it("refuses a stale session and rejects authored fields on Steer", async () => {
    const h = queueDeliveryHost();
    await h.receive({ type: "queueSubmit", text: "for a different conversation", chipIds: [], sessionId: "other", submissionId: deliveryId("wrong") });
    expect(h.remote).toContainEqual(expect.objectContaining({ type: "error", submissionId: deliveryId("wrong") }));
    expect(h.session.queuedSends).toEqual([]);
    const steer = { type: "steerQueued", queueRevision: deliveryId("revision"), contributionIds: [deliveryId("first")] };
    expect(parseRemoteWebviewMsg(steer)).toEqual(steer);
    expect(parseRemoteWebviewMsg({ ...steer, text: "extra" })).toBeNull();
    expect(parseRemoteWebviewMsg({ ...steer, chipIds: [] })).toBeNull();
    expect(parseRemoteWebviewMsg({ ...steer, contributionIds: [deliveryId("first"), deliveryId("first")] })).toBeNull();
  });
});
