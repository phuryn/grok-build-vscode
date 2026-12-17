import { afterEach, expect, it, vi } from "vitest";
import { queueDeliveryHost } from "./remote-queue-fixture";
import { bootWebview, click, dispatch, press, type Harness } from "./webview-harness";
import { parseRemoteWebviewMsg } from "../src/remote-frames";

const views: Harness[] = [];
afterEach(() => { for (const view of views.splice(0)) view.window.close(); });

function phone(queueSubmit = true, provider = "codex", boundReply = true) {
  const view = bootWebview({ remote: true, ready: false, beforeScripts(win) {
    (win as any).afkpilotHostLink = { reachable: true, phase: "up", since: Date.now(), restored: true, connection: 1 };
  } });
  views.push(view);
  const post = (msg: object) => dispatch(view.window, msg as any);
  post({ type: "initialState", steerByDefault: provider === "agy", capabilities: { queueSendChips: true, remoteSteering: true,
    composerDraftSession: true, composerDraftSessionBound: boundReply,
    ...(queueSubmit ? { queueSubmit: true } : {}) } });
  if (provider === "agy") post({ type: "providerState", providers: [{ id: provider, connected: true }] });
  post({ type: "session", sessionId: "current", provider, models: [] });
  post({ type: "sessions", activeId: "current", entries: [], offset: 0, total: 0, query: "" });
  post({ type: "steeringState", supported: true, provider });
  post({ type: "agentStart" });
  const input = view.doc.getElementById("input") as HTMLTextAreaElement;
  const submit = (text: string) => {
    input.value = text;
    input.dispatchEvent(new view.window.Event("input", { bubbles: true }));
    click(view.window, view.doc.getElementById("send-btn")!);
    return view.posted.findLast(msg => msg.type === "queueSubmit" || msg.type === "queueSend")!;
  };
  return { view, input, submit, post };
}

const photo = { id: "image-one", path: "/fixture/one.png", relPath: "one.png", imageIndex: 1, mimeType: "image/png" };

it.each([false, true])("settles a replayed correction without the queue frame (later refusal=%s)", refused => {
  const p = phone(true, "agy");
  const timers = vi.spyOn(p.view.window, "setTimeout");
  const first = p.submit("Keep the timeout at four seconds.");
  expect(first).toMatchObject({ type: "queueSubmit", sessionId: "current", steerNow: true });
  const timer = timers.mock.calls.findIndex(([, delay]) => delay === 60000);
  expect(timer).toBeGreaterThanOrEqual(0);
  const clearTimer = vi.spyOn(p.view.window, "clearTimeout");
  const preview = { type: "steerPreview", correctionId: "correction-1", text: first.text, chips: [],
    contributionIds: [first.submissionId] };
  p.post({ type: "historyBatch", messages: [preview] });
  p.post({ type: "queuedSends", items: [], queued: [] });
  expect.soft(clearTimer).toHaveBeenCalledWith(timers.mock.results[timer].value);
  expect(p.view.doc.querySelectorAll('[data-correction-id="correction-1"]')).toHaveLength(1);
  expect(p.view.doc.body.textContent).not.toContain("Message sent.");
  if (refused) {
    p.post({ type: "steerPreview", correctionId: "correction-1", remove: true });
    p.post({ type: "queuedSends", items: [first.text], paused: true,
      queued: [{ text: first.text, id: first.submissionId, admitted: true }] });
    expect(p.view.doc.querySelector(".queued-text")?.textContent).toBe(first.text);
    expect(p.view.doc.querySelector('[data-correction-id="correction-1"]')).toBeNull();
  }
  for (const id of ["other", "current"]) {
    p.post({ type: "sessionName", sessionId: id, name: id, cwd: "/demo" });
  }
  expect.soft(p.input.value).toBe("");
  expect(p.view.doc.body.textContent).not.toContain("Delivery wasn’t confirmed");
  expect(p.view.posted.filter(msg => msg.type === "queueSubmit")).toHaveLength(1);
});

it.each([
  ["agy", { type: "steerPreview", correctionId: "correction-1" }],
  ["claude", { type: "userMessage", steer: true }],
])("confirms a replayed %s correction before the active conversation is rebound", (provider, receipt) => {
  const p = phone(true, provider);
  p.post({ type: "steerByDefault", value: true });
  const timers = vi.spyOn(p.view.window, "setTimeout");
  const correction = p.submit("Keep the timeout at four seconds.");
  expect(correction).toMatchObject({ type: "queueSubmit", sessionId: "current", steerNow: true });
  const timer = timers.mock.calls.findIndex(([, delay]) => delay === 60000);
  expect(timer).toBeGreaterThanOrEqual(0);
  const clearTimer = vi.spyOn(p.view.window, "clearTimeout");
  p.post({ type: "sessions", activeId: null, entries: [], offset: 0, total: 0, query: "" });
  p.post({ type: "clearMessages" });
  p.post({ type: "session", sessionId: "current", provider, models: [] });
  p.post({ type: "historyReplay", active: true });
  p.post({ type: "historyBatch", messages: [{ ...receipt, text: correction.text, chips: [],
    contributionIds: [correction.submissionId] }] });
  p.post({ type: "historyReplay", active: false });
  expect(p.view.doc.querySelector("#messages")?.textContent).toContain(correction.text);
  const cancelled = clearTimer.mock.calls.some(([id]) => id === timers.mock.results[timer].value);
  if (!cancelled) (timers.mock.calls[timer][0] as () => void)();
  p.post({ type: "sessionName", sessionId: "current", name: "Current", cwd: "/demo" });
  expect.soft(cancelled).toBe(true);
  expect(p.input.value).toBe("");
});

// A host whose draft reply can come early (4.14 to 4.17) does not hold Send for
// a New, but a queue names its conversation and still waits out the open.
it.each([[true, true], [false, true], [true, false]])(
  "keeps the new chat draft and blocks queue actions until the tab binds (queueSubmit %s, bound reply %s)",
  (upgraded, boundReply) => {
  const p = phone(upgraded, "codex", boundReply);
  p.post({ type: "queuedSends", queueId: "revision", items: ["previous"],
    queued: [{ text: "previous", id: "selected", ...(upgraded ? { admitted: true } : {}) }] });
  const steer = p.view.doc.querySelector(".queued-steer")!;
  click(p.view.window, p.view.doc.getElementById("new-btn")!);
  const request = p.view.posted.findLast(msg => msg.type === "newSession")!;
  // New clears busy, but the old conversation can still report a running turn.
  p.post({ type: "agentStart" });
  p.submit("only for the new conversation");
  p.input.dispatchEvent(new p.view.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  press(p.view.window, steer);
  expect(p.view.posted.filter(msg => ["queueSubmit", "queueSend", "steerSend", "steerQueued", "cancel"].includes(msg.type))).toEqual([]);
  expect(p.input.value).toBe("only for the new conversation");
  expect((p.view.doc.getElementById("send-btn") as HTMLButtonElement).disabled).toBe(true);
  expect((p.view.doc.getElementById("send-btn")!.previousElementSibling as HTMLButtonElement).hidden).toBe(false);
  p.post({ type: "sessionName", sessionId: "next", name: "New chat", cwd: "/demo" });
  p.post({ type: "sessions", activeId: "next", entries: [{ id: "next", cwd: "/demo", displayName: "New chat" }],
    offset: 0, total: 1, query: "" });
  p.post({ type: "composerDraftSession", draftId: request.draftId, sessionId: "next" });
  p.post({ type: "agentStart" });
  expect(p.submit(p.input.value)).toMatchObject(upgraded
    ? { type: "queueSubmit", sessionId: "next", text: "only for the new conversation" }
    : { type: "queueSend", text: "only for the new conversation" });
});

it.each(["refused", "reused"])("restores Stop and follow-ups after a %s New", result => {
  const p = phone();
  const catalog = (activeId: string) => p.post({ type: "sessions", activeId, offset: 0, total: 2, query: "",
    entries: ["current", "empty"].map(id => ({ id, cwd: "/demo", displayName: id })) });
  catalog("current");
  click(p.view.window, p.view.doc.getElementById("new-btn")!);
  const request = p.view.posted.findLast(msg => msg.type === "newSession")!;
  const id = result === "reused" ? "empty" : "current";
  if (result === "refused") p.post({ type: "error", text: "Try again later" });
  else p.post({ type: "composerDraftSession", draftId: request.draftId, sessionId: id });
  catalog(id);
  p.post({ type: "sessionName", sessionId: id, name: id, cwd: "/demo" });
  p.post({ type: "agentStart" });
  const stop = p.view.doc.getElementById("send-btn") as HTMLButtonElement;
  expect(stop.classList.contains("stop")).toBe(true);
  expect(stop.disabled).toBe(false);
  expect(p.submit("follow-up")).toMatchObject({ type: "queueSubmit", sessionId: id, text: "follow-up" });
});

it.each(["lock", "startup"])("keeps Enter and voice in the composer during a %s", reason => {
  for (const voice of [false, true]) {
    const p = phone();
    if (reason === "lock") p.post({ type: "setBusy", value: true, locked: true });
    else p.post({ type: "startupStatus", provider: "codex", stage: "loading", startedAt: Date.now() });
    if (voice) p.post({ type: "voiceSubmit", text: "hold this" });
    else {
      p.input.value = "hold this";
      p.input.dispatchEvent(new p.view.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    }
    expect(p.view.posted.filter(m => ["queueSubmit", "queueSend", "steerSend", "send", "cancel"].includes(m.type))).toEqual([]);
    expect(p.input.value).toBe("hold this");
    p.post({ type: "startupStatus", provider: "codex", stage: null });
    p.post({ type: "setBusy", value: true, locked: false });
    expect(p.submit(p.input.value)).toMatchObject({ type: "queueSubmit", text: "hold this" });
  }
});

it.each(["no session", "updating"])("keeps a busy draft locally with %s", reason => {
  const p = phone();
  if (reason === "no session") p.post({ type: "sessions", activeId: null, entries: [], offset: 0, total: 0, query: "" });
  else p.post({ type: "cloudHostUpdateState", state: "updating", installed: "1.0.0", latest: "2.0.0" });
  expect(p.submit("keep this")).toBeUndefined();
  expect(p.input.value).toBe("keep this");
});

it("retries a returned photo still on the host with one valid attachment id", () => {
  const p = phone();
  p.post({ type: "chips", chips: [photo] });
  const first = p.submit("look here");
  p.post({ type: "error", from: "relay", submissionId: first.submissionId, text: "Try again later" });
  expect(p.input.value).toBe("look here");
  const retry = p.submit(p.input.value);
  expect(retry.chipIds).toEqual([photo.id]);
  expect(parseRemoteWebviewMsg(retry)).toEqual(retry);
});

it("a voice follow-up consumes a restored photo only once", () => {
  const p = phone();
  p.post({ type: "restoreComposer", text: "", chips: [photo] });
  p.post({ type: "voiceSubmit", text: "dictated" });
  const first = p.view.posted.find(msg => msg.type === "queueSubmit")!;
  expect(first).toMatchObject({ text: "dictated", chipIds: [photo.id] });
  p.post({ type: "chips", chips: [] });
  p.post({ type: "queuedSends", items: ["dictated"], queued: [{ text: "dictated", id: first.submissionId, admitted: true }] });
  expect(p.submit("next")).toMatchObject({ text: "next", chipIds: [] });
});

it("keeps a dictated follow-up editable while the conversation is changing", () => {
  const p = phone();
  click(p.view.window, p.view.doc.getElementById("new-btn")!);
  p.post({ type: "agentStart" });
  p.post({ type: "voiceSubmit", text: "dictated for the new conversation" });
  expect(p.view.posted.filter(msg => ["queueSubmit", "queueSend", "steerSend"].includes(msg.type))).toEqual([]);
  expect(p.input.value).toBe("dictated for the new conversation");
});

it("Send on a stopped block releases the host snapshot without sending the draft", async () => {
  const h = queueDeliveryHost();
  h.sidebar.armCancelRecovery = vi.fn();
  await h.submit("first", "as written");
  await h.receive({ type: "cancel" });
  h.finish();
  const p = phone();
  p.post({ type: "setBusy", value: false });
  const block = h.remote.filter(msg => msg.type === "queuedSends").at(-1)!;
  expect(block.paused).toBe(true);
  p.post({ ...block, canResume: undefined });
  expect(p.view.doc.querySelector(".queued-resume")).toBeNull();
  p.post(block);
  p.input.value = "unsent draft";
  click(p.view.window, p.view.doc.querySelector(".queued-resume")!);
  const resume = p.view.posted.at(-1);
  expect(resume).toEqual({ type: "resumeQueuedSends", queueId: block.queueId });
  expect(p.input.value).toBe("unsent draft");
  await h.receive(resume);
  await vi.waitFor(() => expect(h.prompts).toEqual(["high"]));
  expect(h.session.queuedSends).toEqual([]);
  expect(p.view.posted.filter(msg => ["send", "queueSubmit", "queueSend"].includes(msg.type))).toEqual([]);
});

it("returns a legacy queue refusal to the old page with an editable draft and refresh copy", async () => {
  const h = queueDeliveryHost();
  h.sidebar.uplink.hasQueueSubmit = () => false;
  const p = phone(false);
  const msg = p.submit("keep this on my phone");
  expect(msg.type).toBe("queueSend");
  h.sidebar.handleRemoteMessage("viewer", msg);
  await vi.waitFor(() => expect(h.remote).toContainEqual(expect.objectContaining({ type: "error", text: expect.stringMatching(/Refresh this page/) })));
  for (const frame of h.remote) p.post(frame);
  expect(h.session.queuedSends).toEqual([]);
  expect(p.input.value).toBe("keep this on my phone");
  expect(p.input.readOnly).toBe(false);
  expect(p.view.doc.body.textContent).toContain("Refresh this page");
});

it.each([
  ["offline before delivery", { from: "relay", text: "Device offline" }],
  ["refused", { from: "relay", text: "Try again later" }],
  ["no receipt after disconnect", { from: "relay", text: "Device offline", deliveryUnconfirmed: true }],
] as const)("%s returns the draft and reconnect never submits it", (_name, error) => {
  const p = phone();
  const first = p.submit("same prompt");
  expect(first).toMatchObject({ type: "queueSubmit", sessionId: "current", chipIds: [] });
  expect(p.input.value).toBe("");
  p.post({ type: "error", submissionId: first.submissionId, ...error });
  expect(p.input.value).toBe("same prompt");
  if ("deliveryUnconfirmed" in error) expect(p.view.doc.body.textContent).toContain("Delivery wasn’t confirmed");
  p.post({ type: "hostLink", link: { reachable: false, restored: false, phase: "offline", connection: 1 } });
  p.post({ type: "initialState", capabilities: { queueSendChips: true, queueSubmit: true } });
  p.post({ type: "queuedSends", queueId: "revision", items: ["same prompt"],
    queued: [{ text: "same prompt", id: first.submissionId, admitted: true }] });
  p.post({ type: "setBusy", value: true });
  expect(p.view.posted.filter(msg => msg.type === "queueSubmit")).toHaveLength(1);
  expect(p.view.doc.querySelector(".queued-text")?.textContent).toBe("same prompt");
  expect(p.input.value).toBe("same prompt");
  const retry = p.submit("same prompt");
  expect(retry.submissionId).not.toBe(first.submissionId);
});

it("keeps a submission pending when another tab queues identical text", () => {
  const p = phone();
  const first = p.submit("duplicate wording");
  p.post({ type: "queuedSends", items: ["duplicate wording"],
    queued: [{ text: "duplicate wording", id: "another-tab", admitted: true }] });
  p.post({ type: "error", from: "relay", submissionId: first.submissionId, text: "Try again later" });
  expect(p.input.value).toBe("duplicate wording");
});

it("does not submit the same pending photos again from a second tap", () => {
  const p = phone();
  p.post({ type: "chips", chips: [
    { id: "image-one", path: "/fixture/one.png", relPath: "one.png", imageIndex: 1, mimeType: "image/png" },
    { id: "image-two", path: "/fixture/two.png", relPath: "two.png", imageIndex: 2, mimeType: "image/png" },
  ] });
  expect(p.submit("look at these").chipIds).toEqual(["image-one", "image-two"]);
  p.submit("");
  expect(p.view.posted.filter(msg => msg.type === "queueSubmit")).toHaveLength(1);
});

it("uses the current revision and ids for Steer and returns to legacy submission after a rollback snapshot", () => {
  const p = phone();
  p.post({ type: "queuedSends", queueId: "revision", items: ["same prompt"],
    queued: [{ text: "same prompt", id: "selected", admitted: true }] });
  press(p.view.window, p.view.doc.querySelector(".queued-steer")!);
  expect(p.view.posted).toContainEqual({ type: "steerQueued", queueRevision: "revision", contributionIds: ["selected"] });
  p.post({ type: "initialState", capabilities: { remoteSteering: true, queueSendChips: true } });
  p.post({ type: "queuedSends", queueId: "revision", items: ["same prompt"],
    queued: [{ text: "same prompt", id: "selected", admitted: true }] });
  expect(p.view.doc.querySelector(".queued-steer")).toBeNull();
  p.post({ type: "setBusy", value: true });
  expect(p.submit("after rollback").type).toBe("queueSend");
});
