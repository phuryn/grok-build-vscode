import { afterEach, describe, expect, it, vi } from "vitest";
import { makeExplicitChip, makeImageChip } from "../src/chips";
import { queueSnapshotId } from "../src/queued-send";
import { CLOUD_ENVIRONMENT_ENV, parseRemoteWebviewMsg } from "../src/remote-frames";
import { Session } from "../src/session";
import { deliveryId, queueDeliveryHost, type QueueHost } from "./remote-queue-fixture";
import { DeepSeekBackend } from "../src/deepseek-backend";
import { tmpdir } from "node:os";

afterEach(() => { vi.unstubAllEnvs(); });

describe("remote queue delivery", () => {
  it.each([["local", "stopped"], ["remote", "stopped"], ["local", "waiting"], ["cloud", "waiting"]] as const)(
    "restores to the %s composer a queue that was %s when the host shut down", async (surface, state) => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, surface === "cloud" ? "1" : "");
    const h = queueDeliveryHost();
    const attachment = makeExplicitChip("/fixture/config.ts", "config.ts", 2, 4);
    h.session.chips = [attachment];
    h.sidebar.armCancelRecovery = vi.fn();
    await h.submit("first", "Check my settings", [attachment.id]);
    await h.submit("second", "Keep the old defaults");
    if (state === "stopped") {
      await h.receive({ type: "cancel" });
      h.finish();
      expect(h.session.queuedSendPaused).toBe(true);
    } else expect(h.session.queuedSends).toHaveLength(2);
    Object.assign(h.sidebar, {
      sessionMetaWrites: Promise.resolve(), providerRuns: new Map(), turnOrderTimers: new Set(),
      deviceLogins: new Map(), adapterHistoryClients: new Map(), pendingConfirms: new Map(),
      keepAwake: { stop: vi.fn() }, terminalManager: { releaseOwnedBy: vi.fn(), disposeAll: vi.fn() },
      disposeProjectsRailView: vi.fn(), stopVoiceInput: vi.fn(), refreshKeepAwake: vi.fn(),
    });
    h.sidebar.host.setContext = vi.fn();
    h.sidebar.uplink.dispose = vi.fn();
    const shutdown = h.sidebar.dispose();
    expect(h.sidebar.dispose()).toBe(shutdown);
    await shutdown;
    expect(h.prompts).toEqual([]);
    expect(h.session.queuedSends).toEqual([]);

    const reopened = queueDeliveryHost(undefined, false);
    delete reopened.sidebar.restorePersistedDraft;
    reopened.sidebar.state = h.sidebar.state;
    reopened.sidebar.sessionMetaWrites = Promise.resolve();
    reopened.sidebar.editorChats.clear();
    const recipient = surface === "local" ? "local" : { clientId: "viewer" };
    const frames = surface === "local" ? reopened.local : reopened.remote;
    if (surface === "cloud") {
      // The machine's own window opens first, and nobody can see it.
      reopened.sidebar.restorePersistedDraft(reopened.session, "local");
      reopened.sidebar.restorePersistedDraft(reopened.session);
    }
    reopened.sidebar.restorePersistedDraft(reopened.session, recipient);
    reopened.sidebar.restorePersistedDraft(reopened.session, recipient);
    await reopened.sidebar.sessionMetaWrites;
    expect(frames.filter(frame => frame.type === "restoreComposer")).toEqual([
      expect.objectContaining({ text: "Check my settings\n\nKeep the old defaults", draft: true,
        chips: [expect.objectContaining({ id: attachment.id, selectionStart: 2, selectionEnd: 4 })] }),
    ]);
    expect(reopened.session.queuedSends).toEqual([]);
    expect(h.values["grok.sessionMeta"][reopened.sessionId]).not.toHaveProperty("queuedDraft");
    expect(reopened.prompts).toEqual([]);
  });

  it("saves what waits behind a message that is being delivered", async () => {
    const h = queueDeliveryHost();
    await h.submit("first", "Sent now");
    await h.submit("second", "Still waiting");
    const [sending, waiting] = h.session.queuedSends;
    h.session.queuedSendCommit = { text: sending.text, items: [sending] };
    h.session.queuedSendPaused = true;
    h.sidebar.rememberQueuedDraft = vi.fn(async () => {});
    await h.sidebar.parkQueuedSendsForRestart(true);
    expect(h.sidebar.rememberQueuedDraft.mock.calls).toEqual([[h.sessionId, waiting.text, undefined, true]]);
  });

  it("lets the app quit when saving the stopped queue never finishes", async () => {
    vi.useFakeTimers();
    try {
      const h = queueDeliveryHost();
      h.sidebar.armCancelRecovery = vi.fn();
      await h.submit("first", "Never saved");
      await h.receive({ type: "cancel" });
      h.finish();
      Object.assign(h.sidebar, {
        sessionMetaWrites: Promise.resolve(), providerRuns: new Map(), turnOrderTimers: new Set(),
        deviceLogins: new Map(), adapterHistoryClients: new Map(), pendingConfirms: new Map(),
        keepAwake: { stop: vi.fn() }, terminalManager: { releaseOwnedBy: vi.fn(), disposeAll: vi.fn() },
        disposeProjectsRailView: vi.fn(), stopVoiceInput: vi.fn(), refreshKeepAwake: vi.fn(),
        rememberQueuedDraft: () => new Promise(() => {}),
      });
      h.sidebar.host.setContext = vi.fn();
      h.sidebar.uplink.dispose = vi.fn();
      const closed = vi.fn();
      void h.sidebar.dispose().then(closed);
      await vi.advanceTimersByTimeAsync(2_900);
      expect(closed).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(200);
      expect(closed).toHaveBeenCalledOnce();
    } finally { vi.useRealTimers(); }
  });

  it("removes, undoes and edits only the chosen DeepSeek contribution", async () => {
    const h = queueDeliveryHost(new DeepSeekBackend({ storageRoot: tmpdir() }));
    await h.submit("first", "first");
    const photo = makeImageChip("/fixture/photo.png", 1, "image/png");
    h.session.chips = [photo];
    await h.submit("middle", "middle", [photo.id]);
    await h.submit("last", "last");
    const original = h.session.queuedSends;
    const revision = queueSnapshotId(original);
    await h.receive({ type: "clearQueuedContribution", queueRevision: revision, contributionId: deliveryId("middle") });
    expect(h.session.queuedSends).toEqual([original[0], original[2]]);
    await h.submit("append", "append");
    await h.receive({ type: "queueSend", undoRemovalId: revision, text: "", chips: [] });
    expect(h.session.queuedSends.slice(0, 3)).toEqual(original);
    await h.receive({ type: "clearQueuedContribution", queueRevision: queueSnapshotId(h.session.queuedSends),
      contributionId: deliveryId("middle"), restore: true });
    expect(h.session.queuedSends.map(item => item.text)).toEqual(["first", "last", "append"]);
    expect(h.remote).toContainEqual(expect.objectContaining({ type: "restoreComposer", chips: [expect.objectContaining({ id: photo.id })] }));
  });

  it.each(["wrong provider", "stale queue", "old remote"])("does not cancel for Stop and send from %s", async reason => {
    const h = reason === "wrong provider" ? queueDeliveryHost() : queueDeliveryHost(new DeepSeekBackend({ storageRoot: tmpdir() }));
    await h.submit("selected", "a message");
    const revision = queueSnapshotId(h.session.queuedSends);
    if (reason === "stale queue") await h.submit("new", "another");
    if (reason === "old remote") h.disableQueueSubmit();
    const original = h.session.queuedSends;
    await h.receive({ type: "stopAndSendQueued", queueRevision: revision, contributionId: deliveryId("selected") });
    expect(h.client.cancel).not.toHaveBeenCalled();
    expect(h.session.queuedSends).toEqual(original);
    expect(h.session.queuedSendPaused).toBe(false);
  });
  it.each(["unreadable image", "missing pasted text", "changed destination"])("reports a queued Steer refusal for %s", async reason => {
    const h = queueDeliveryHost();
    const steer = vi.spyOn(h.client, "interject").mockResolvedValue("ok");
    const photo = makeImageChip("/fixture/photo.png", 1, "image/png");
    if (reason === "unreadable image") {
      h.session.chips = [photo];
      h.sidebar.readImageChip = vi.fn(async () => "failed");
    }
    await h.submit("refuse-steer", "keep me", reason === "unreadable image" ? [photo.id] : []);
    const action = { type: "steerQueued", queueRevision: queueSnapshotId(h.session.queuedSends),
      contributionIds: [deliveryId("refuse-steer")] };
    const original = h.session.queuedSends[0];
    if (reason === "missing pasted text") h.sidebar.readPastedTextContext = () => undefined;
    if (reason === "changed destination") h.session.autoApprove = true;
    await h.receive(action);
    expect(steer).not.toHaveBeenCalled();
    expect(h.session.queuedSends).toEqual([original]);
    expect(h.session.queuedSendPaused).toBe(true);
    const copy = reason === "unreadable image" ? "Couldn't read an attachment for Codex. Your queued messages are paused."
      : reason === "missing pasted text" ? "Couldn't read an attachment for Codex. Check your message before sending again."
      : "The conversation with Codex changed. Your queued messages are paused.";
    expect(h.sidebar.reportRequester).toHaveBeenCalledWith(expect.objectContaining({ clientId: "viewer" }), "warning", copy);
  });

  it("explains why an older phone cannot steer a host-owned queue", async () => {
    const h = queueDeliveryHost();
    await h.submit("accepted", "keep me");
    const steer = vi.spyOn(h.client, "interject");
    await h.receive({ type: "steerSend", text: "keep me", fromQueue: true });
    expect(steer).not.toHaveBeenCalled();
    expect(h.session.queuedSends.map(entry => entry.text)).toEqual(["keep me"]);
    expect(h.sidebar.reportRequester).toHaveBeenCalledWith(expect.objectContaining({ clientId: "viewer" }), "warning",
      "Wait for the queued messages for Codex to send, or edit them.");
  });

  it("checks a submission and queued Steer against the new binding after a transition", async () => {
    const h = queueDeliveryHost();
    await h.submit("existing", "for this turn");
    const steer = vi.spyOn(h.client, "interject").mockResolvedValue("ok");
    const next = new Session();
    next.activeSessionId = "next";
    const transition = h.clients.runSessionTransition("viewer", "next", async id => { h.clients.setActive(id, next); });
    h.sidebar.handleRemoteMessage("viewer", { type: "steerQueued", queueRevision: queueSnapshotId(h.session.queuedSends),
      contributionIds: [deliveryId("existing")] });
    h.sidebar.handleRemoteMessage("viewer", { type: "queueSubmit", submissionId: deliveryId("stale"),
      text: "wrong tab", chipIds: [], sessionId: h.sessionId });
    await transition;
    await vi.waitFor(() => expect(h.remote).toContainEqual(expect.objectContaining({
      type: "error", submissionId: deliveryId("stale"), deliveryRefused: true,
    })));
    expect(steer).not.toHaveBeenCalled();
    expect(h.session.queuedSends.map(item => item.text)).toEqual(["for this turn"]);
    expect(next.queuedSends).toEqual([]);
  });

  it("keeps later appends paused until the current block is sent once with its photo", async () => {
    const h = queueDeliveryHost();
    const photo = makeImageChip("/fixture/photo.png", 1, "image/png");
    h.session.chips = [photo];
    h.sidebar.readImageChip = vi.fn(async () => ({ index: 1, mimeType: "image/png", data: "AQID" }));
    h.sidebar.armCancelRecovery = vi.fn();
    await h.submit("first", "keep this", [photo.id]);
    await h.receive({ type: "cancel" });
    const stale = { type: "resumeQueuedSends", queueId: queueSnapshotId(h.session.queuedSends) };
    await h.submit("later", "and this");
    h.finish();
    await h.receive(stale);
    expect(h.session.queuedSendPaused).toBe(true);
    const resume = { type: "resumeQueuedSends", queueId: queueSnapshotId(h.session.queuedSends) };
    expect(parseRemoteWebviewMsg({ ...resume, text: "changed" })).toBeNull();
    expect(parseRemoteWebviewMsg({ ...resume, chipIds: [] })).toBeNull();
    await h.receive(resume);
    await h.receive(resume);
    await vi.waitFor(() => expect(h.prompts).toEqual(["high"]));
    expect(h.blocksReceived.filter(b => b.type === "image")).toHaveLength(1);
    expect(h.blocksReceived.find(b => b.type === "text").text).toMatch(/keep this[\s\S]*and this/);
    expect(h.session.queuedSends).toEqual([]);
  });

  it("pauses a late arrival on an errored turn and lets Send release it", async () => {
    const h = queueDeliveryHost();
    h.finish();
    h.session.status = "error";
    await h.submit("late", "follow-up");
    expect(h.session.queuedSendPaused).toBe(true);
    expect(h.prompts).toEqual([]);
    await h.receive({ type: "resumeQueuedSends", queueId: queueSnapshotId(h.session.queuedSends) });
    await vi.waitFor(() => expect(h.prompts).toEqual(["high"]));
  });

  it("a paused queue still requires the current tab capability, workspace and revision", async () => {
    const h = queueDeliveryHost();
    h.sidebar.armCancelRecovery = vi.fn();
    await h.submit("first", "keep this");
    await h.receive({ type: "cancel" });
    h.finish();
    const resume = { type: "resumeQueuedSends", queueId: queueSnapshotId(h.session.queuedSends) };
    h.disableQueueSubmit();
    await h.receive(resume);
    expect(h.session.queuedSendPaused).toBe(true);
    h.sidebar.uplink.queueDeliveryAvailable = true;
    h.sidebar.authorizedSessionCwds = () => [];
    await h.receive(resume);
    await h.receive({ type: "cancel" });
    h.sidebar.authorizedSessionCwds = () => [process.cwd()];
    await h.receive(resume);
    expect(h.session.queuedSendPaused).toBe(true);
    expect(h.prompts).toEqual([]);
    expect(h.session.queuedSends.map(item => item.text)).toEqual(["keep this"]);
  });

  it.each(["deleted", "workspace", "attachment", "update", "other provider session"])(
    "returns a correlated refusal for %s", async reason => {
      const h = queueDeliveryHost();
      if (reason === "deleted") h.session.deleted = true;
      if (reason === "workspace") h.sidebar.authorizedSessionCwds = () => [];
      if (reason === "update") h.sidebar.cloudHostUpdate = { admitting: false };
      if (reason === "other provider session") Object.assign(h.client, { sessionId: "other" });
      await h.submit("refused", "keep my draft", reason === "attachment" ? ["missing"] : []);
      expect(h.remote).toContainEqual(expect.objectContaining({
        type: "error", submissionId: deliveryId("refused"), deliveryRefused: true,
      }));
      expect(h.session.queuedSends).toEqual([]);
    },
  );

  it.each(["starting", "no client", "outside pool"])("returns a follow-up while %s", async phase => {
    const h = queueDeliveryHost();
    h.finish();
    if (phase === "starting") h.session.priming = true;
    if (phase === "no client") h.session.client = undefined;
    if (phase === "outside pool") h.sidebar.pool.delete(h.session);
    await h.submit("starting", "while starting");
    expect(h.remote).toContainEqual(expect.objectContaining({
      type: "error", submissionId: deliveryId("starting"), deliveryRefused: true,
    }));
    expect(h.session.queuedSends).toEqual([]);
    expect(h.prompts).toEqual([]);
  });

  async function stopped() {
    const h = queueDeliveryHost();
    h.sidebar.armCancelRecovery = vi.fn();
    await h.submit("first", "as written");
    await h.receive({ type: "cancel" });
    h.finish();
    const resume = { type: "resumeQueuedSends", queueId: queueSnapshotId(h.session.queuedSends) };
    return { ...h, resume };
  }

  it.each(["mode", "restart", "exit"])("explicit Send uses the current conversation after %s", async change => {
    const h = await stopped();
    if (change === "mode") h.session.autoApprove = true;
    else {
      h.session.gen++;
      h.session.client = Object.create(h.client);
      if (change === "exit") {
        h.session.client = undefined;
        h.session.status = "error";
        h.sidebar.pool.delete(h.session);
        h.sidebar.startSession.mockImplementation(async (id: string, session: Session) => {
          expect(id).toBe(h.sessionId);
          session.client = h.client;
          h.sidebar.pool.add(session);
          return h.client;
        });
      }
    }
    await h.receive(h.resume);
    await vi.waitFor(() => expect(h.prompts).toEqual(["high"]));
    expect(h.sidebar.startSession).toHaveBeenCalledTimes(change === "exit" ? 1 : 0);
    expect(h.session.queuedSends).toEqual([]);
  });

  it.each(["deleted", "continued", "unauthorized", "different"])("withholds Send when the conversation is %s", async reason => {
    const h = await stopped();
    if (reason === "deleted") h.session.deleted = true;
    if (reason === "continued") h.sidebar.continuationMeta = () => ({ continuedIn: { title: "Next" } });
    if (reason === "unauthorized") h.sidebar.authorizedSessionCwds = () => [];
    if (reason === "different") h.session.activeSessionId = "other";
    const snapshot = h.sidebar.uiSnapshot(h.session).find((m: { type: string }) => m.type === "queuedSends");
    expect(snapshot).toMatchObject({ paused: true });
    expect(snapshot.canResume).toBeUndefined();
    h.sidebar.emitQueuedSends(h.session);
    expect(h.local.filter(m => m.type === "queuedSends").at(-1)?.canResume).toBeUndefined();
    await h.receive(h.resume);
    expect(h.session.queuedSendPaused).toBe(true);
    expect(h.remote).toContainEqual(expect.objectContaining({ type: "error" }));
    expect(h.prompts).toEqual([]);
    expect(h.sidebar.startSession).not.toHaveBeenCalled();
  });

  it("keeps the paused block and reports a failed restart", async () => {
    const h = await stopped();
    h.session.client = undefined;
    h.session.status = "error";
    h.sidebar.startSession.mockImplementation(async () => {
      h.session.gen++;
      h.session.activeSessionId = undefined;
    });
    await h.receive(h.resume);
    expect(h.session.activeSessionId).toBe(h.sessionId);
    expect(h.session.queuedSendPaused).toBe(true);
    expect(h.session.queuedSends[0].text).toBe("as written");
    expect(h.remote).toContainEqual(expect.objectContaining({ type: "error" }));
    expect(h.prompts).toEqual([]);
  });

  it("rechecks the destination after restarting before releasing any text", async () => {
    const h = await stopped();
    h.session.client = undefined;
    h.sidebar.startSession.mockImplementation(async () => {
      h.session.client = h.client;
      h.sidebar.authorizedSessionCwds = () => [];
      return h.client;
    });
    await h.receive(h.resume);
    expect(h.session.queuedSendPaused).toBe(true);
    expect(h.prompts).toEqual([]);
    expect(h.remote).toContainEqual(expect.objectContaining({ type: "error" }));
  });

  it("keeps a follow-up that arrives after Stop paused, even for direct Steer", async () => {
    const h = queueDeliveryHost();
    h.sidebar.armCancelRecovery = vi.fn();
    const steer = vi.spyOn(h.client, "interject");
    await h.receive({ type: "cancel" });
    await h.submit("stopping", "wait for me", [], true);
    h.finish();
    await h.sidebar.maybeFlushQueuedSends(h.session);
    expect(h.session.queuedSends).toMatchObject([{ submissionId: deliveryId("stopping") }]);
    expect(h.session.queuedSendPaused).toBe(true);
    expect(steer).not.toHaveBeenCalled();
    expect(h.prompts).toEqual([]);
  });

  it("accepts a follow-up behind a legacy entry and delivers only the admitted text offline", async () => {
    const h = queueDeliveryHost();
    h.disableQueueSubmit();
    await h.receive({ type: "queueSend", text: "legacy" });
    h.sidebar.uplink.queueDeliveryAvailable = true;
    await h.submit("later", "deliver this");
    h.clients.detachClient("viewer");
    h.finish();
    await h.sidebar.maybeFlushQueuedSends(h.session);
    expect(h.blocksReceived).toContainEqual(expect.objectContaining({ type: "text", text: "deliver this" }));
    expect(h.session.queuedSends).toMatchObject([{ text: "legacy", legacy: true }]);
  });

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
