import { afterEach, expect, it, vi } from "vitest";
import { queueDeliveryHost } from "./remote-queue-fixture";
import { bootWebview, click, dispatch, press, type Harness } from "./webview-harness";
import { parseRemoteWebviewMsg } from "../src/remote-frames";
import { ClaudeBackend } from "../src/claude-backend";
import { CodexBackend } from "../src/codex-backend";
import { beginQueuedSendCommit } from "../src/session";
import type { QueueHost } from "./remote-queue-fixture";

const views: Harness[] = [];
afterEach(() => { for (const view of views.splice(0)) view.window.close(); });

function phone(queueSubmit = true, provider = "codex", boundReply = true, postMessage?: (message: any) => unknown) {
  const view = bootWebview({ remote: true, ready: false, beforeScripts(win) {
    (win as any).afkpilotHostLink = { reachable: true, phase: "up", since: Date.now(), restored: true, connection: 1 };
  }, postMessage });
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

it.each([new ClaudeBackend(), new CodexBackend()].flatMap(backend => [false, true].map(replay => ({ backend, replay }))))("touch Steer reaches $backend.provider while a shell command is running (replay=$replay)", async ({ backend, replay }) => {
  const h = queueDeliveryHost(backend);
  const p = phone(true, backend.provider);
  Object.assign(h.client, { steering: backend.steeringCapabilities({ _meta: { steering: { supported: true } } }) });
  h.request.mockImplementation(async (method, params) => {
    expect(method).toBe("_session/steering");
    expect(params.prompt).toEqual([{ type: "text", text: "Hey" }]);
    return { outcome: "injected" } as any;
  });
  const tool = { type: "toolCall", call: { toolCallId: "long-shell", kind: "execute", title: "Run command",
    status: "in_progress", rawInput: { command: "node -e \"setTimeout(() => {}, 120000)\"", description: "Wait for a marker" } } };
  p.post(tool);
  await h.receive(p.submit("Hey"));
  const block = h.remote.filter(msg => msg.type === "queuedSends").at(-1)!;
  p.post(block);
  const button = p.view.doc.querySelector(".queued-steer")!;
  expect(button).toBeTruthy();
  const event = (name: string) => new p.view.window.PointerEvent(name, { bubbles: true, cancelable: true, pointerType: "touch", pointerId: 1 });
  button.dispatchEvent(event("pointerdown"));
  // An accepted submission can be replayed and republish the same snapshot.
  // The tap has already started, and the card still represents the same work.
  if (replay) {
    await h.receive(p.view.posted.find(msg => msg.type === "queueSubmit")!);
    const repeated = h.remote.filter(msg => msg.type === "queuedSends").at(-1)!;
    expect(repeated).toMatchObject({ queueId: block.queueId, queued: block.queued });
    p.post(repeated);
  }
  button.dispatchEvent(event("pointerup"));
  const request = p.view.posted.filter(msg => msg.type === "steerQueued");
  expect(request).toHaveLength(1);
  await h.receive(request[0]);
  expect(h.request).toHaveBeenCalledOnce();
  expect(h.session.queuedSends).toEqual([]);
  for (const frame of h.remote) p.post(frame);
  expect(p.view.doc.querySelectorAll('.user[data-steer="1"]')).toHaveLength(1);
  expect(p.view.doc.querySelector(".queued-text")).toBeNull();
});

const refusalCases: { reason: string; set: (h: QueueHost) => void; copy: string; provider?: "codex" }[] = [
  { reason: "capability lost", set: h => h.disableQueueSubmit(), copy: "Refresh this page to steer Claude." },
  { reason: "turn ended", set: h => h.finish(), copy: "The current turn with Claude has ended." },
  { reason: "queue changed", set: h => { h.session.queuedSends = [...h.session.queuedSends]; }, copy: "The queued messages for Claude changed." },
  { reason: "paused", set: h => { h.session.queuedSendPaused = true; }, copy: "The queued messages for Claude are paused." },
  { reason: "commit", set: h => { beginQueuedSendCommit(h.session, "Hey"); }, copy: "The queued messages for Claude are already being prepared to send." },
  { reason: "client unavailable", set: h => { h.session.client = undefined; }, copy: "Can't steer Claude right now." },
  { reason: "mode change", set: h => { h.session.queueModeChanges++; }, copy: "Wait for Claude's mode to change." },
  { reason: "codex mode", provider: "codex", set: h => { h.session.codexModeChange = Promise.resolve(true); }, copy: "Wait for Codex's mode to change." },
  { reason: "picker", set: h => { h.sidebar.pickerChange = Promise.resolve(); }, copy: "Wait for the Claude selection to finish." },
  { reason: "question", set: h => { h.session.pendingQuestions.set(1, "question-tool"); }, copy: "Answer Claude's question above." },
  { reason: "approval", set: h => { h.session.pendingPermissions.set(1, {} as any); }, copy: "Respond to Claude's approval request above." },
  { reason: "plan", set: h => { h.session.pendingExitPlans.set(1, { planText: "Review" }); }, copy: "Review Claude's plan above." },
];

it.each(refusalCases)("reports $reason to the phone that tapped Steer", async ({ set, copy, provider = "claude" }) => {
  const h = queueDeliveryHost(provider === "codex" ? new CodexBackend() : new ClaudeBackend());
  delete h.sidebar.reportRequester; // Use the real requester-targeted warning channel.
  const p = phone(true, provider);
  const steer = vi.spyOn(h.client, "interject").mockResolvedValue("ok");
  await h.receive(p.submit("Hey"));
  p.post(h.remote.filter(msg => msg.type === "queuedSends").at(-1)!);
  const entry = h.session.queuedSends[0];
  h.remote.length = 0;
  set(h);
  press(p.view.window, p.view.doc.querySelector(".queued-steer")!);
  await h.receive(p.view.posted.find(msg => msg.type === "steerQueued"));
  expect(steer).not.toHaveBeenCalled();
  expect(h.session.queuedSends).toEqual([entry]);
  const notice = h.remote.find(msg => msg.type === "hostNotice");
  expect(notice).toMatchObject({ type: "hostNotice", level: "warning", text: expect.stringContaining(copy) });
  expect(h.local.some(msg => msg.type === "hostNotice")).toBe(false);
  for (const frame of h.remote) p.post(frame);
  expect(p.view.doc.querySelector(".plan-notice")?.textContent).toContain(copy);
  expect(p.view.doc.querySelector(".plan-notice")?.getAttribute("role")).toBe("status");
  expect(p.view.doc.querySelector(".queued-text")?.textContent).toBe("Hey");
  expect(p.view.doc.querySelector('.user[data-steer="1"]')).toBeNull();
});

it("reports a question that arrived while Steer prepared the message", async () => {
  const h = queueDeliveryHost(new ClaudeBackend());
  delete h.sidebar.reportRequester;
  const p = phone(true, "claude");
  const steer = vi.spyOn(h.client, "interject").mockResolvedValue("ok");
  await h.receive(p.submit("Hey"));
  p.post(h.remote.filter(msg => msg.type === "queuedSends").at(-1)!);
  h.sidebar.retainUploadedFilesForSession.mockImplementationOnce(async () => { h.session.pendingQuestions.set(1, "ask"); });
  press(p.view.window, p.view.doc.querySelector(".queued-steer")!);
  await h.receive(p.view.posted.find(msg => msg.type === "steerQueued"));
  for (const frame of h.remote) p.post(frame);
  expect(steer).not.toHaveBeenCalled();
  expect(p.view.doc.querySelector(".queued-text")?.textContent).toBe("Hey");
  expect(p.view.doc.querySelector(".plan-notice")?.textContent).toContain("Answer Claude's question above.");
  h.session.pendingQuestions.clear();
  h.finish();
  await h.sidebar.maybeFlushQueuedSends(h.session);
  expect(h.blocksReceived).toContainEqual({ type: "text", text: "Hey" });
  expect(h.session.queuedSends).toEqual([]);
});

it("keeps the queued card and reports a transport refusal to the tapping phone", () => {
  const p = phone(true, "claude", true, msg => msg.type === "steerQueued" ? false : undefined);
  p.post({ type: "queuedSends", queueId: "fixture-revision", items: ["Hey"],
    queued: [{ text: "Hey", id: "fixture-contribution", admitted: true }] });
  press(p.view.window, p.view.doc.querySelector(".queued-steer")!);
  press(p.view.window, p.view.doc.querySelector(".queued-steer")!);
  expect(p.view.doc.querySelector(".queued-text")?.textContent).toBe("Hey");
  expect(p.view.doc.querySelector(".plan-notice")?.textContent).toBe("Couldn't steer Claude. Your message is still queued.");
  expect(p.view.doc.querySelectorAll(".plan-notice")).toHaveLength(1);
  expect(p.view.doc.querySelector('.user[data-steer="1"]')).toBeNull();
});

it.each([new ClaudeBackend(), new CodexBackend()])("steers a queued message and composer correction on the $provider desk webview", async backend => {
  const h = queueDeliveryHost(backend);
  const v = bootWebview({ vscode: true });
  views.push(v);
  const post = (msg: any) => dispatch(v.window, msg);
  const interject = vi.spyOn(h.client, "interject").mockResolvedValue("ok");
  post({ type: "initialState", steerByDefault: false, capabilities: { queueSendChips: true, remoteSteering: true } });
  post({ type: "session", sessionId: h.sessionId, provider: backend.provider, models: [] });
  post({ type: "steeringState", supported: true, provider: backend.provider });
  post({ type: "agentStart" });
  post({ type: "toolCall", call: { toolCallId: "long-shell", kind: "execute", title: "Run command", status: "in_progress",
    rawInput: { command: "node -e \"setTimeout(() => {}, 120000)\"", description: "Wait for a marker" } } });
  await h.sidebar.onMessage({ type: "queueSend", text: "Hey" }, "local");
  post(h.local.filter(msg => msg.type === "queuedSends").at(-1)!);
  press(v.window, v.doc.querySelector(".queued-steer")!);
  await h.sidebar.onMessage(v.posted.find(msg => msg.type === "steerSend"), "local");
  expect(interject).toHaveBeenCalledOnce();
  expect(h.session.queuedSends).toEqual([]);
  for (const msg of h.local.splice(0)) post(msg);
  expect(v.doc.querySelectorAll('.user[data-steer="1"]')).toHaveLength(1);
  post({ type: "steerByDefault", value: true });
  const input = v.doc.getElementById("input") as HTMLTextAreaElement;
  input.value = "Now check the output";
  click(v.window, v.doc.getElementById("send-btn")!);
  await h.sidebar.onMessage(v.posted.findLast(msg => msg.type === "steerSend"), "local");
  expect(interject).toHaveBeenCalledTimes(2);
  expect(h.session.queuedSends).toEqual([]);
  await h.sidebar.onMessage({ type: "queueSend", text: "After the question" }, "local");
  post(h.local.filter(msg => msg.type === "queuedSends").at(-1)!);
  h.session.pendingQuestions.set(1, "question-tool");
  press(v.window, v.doc.querySelector(".queued-steer")!);
  await h.sidebar.onMessage(v.posted.findLast(msg => msg.type === "steerSend"), "local");
  expect(interject).toHaveBeenCalledTimes(2);
  expect(h.session.queuedSends.map(entry => entry.text)).toEqual(["After the question"]);
  expect(h.sidebar.reportRequester).toHaveBeenCalledWith(undefined, "warning", expect.stringContaining("question above"));
});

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

// The previous conversation's Stop and queue controls stay unavailable throughout New.
it.each([[true, true], [false, true], [true, false]])(
  "keeps the new chat draft and blocks queue actions until the tab binds (queueSubmit %s, bound reply %s)",
  (upgraded, boundReply) => {
  const p = phone(upgraded, "codex", boundReply);
  p.post({ type: "queuedSends", queueId: "revision", items: ["previous"],
    queued: [{ text: "previous", id: "selected", ...(upgraded ? { admitted: true } : {}) }] });
  const steer = p.view.doc.querySelector(".queued-steer")!;
  click(p.view.window, p.view.doc.getElementById("new-btn")!);
  const request = p.view.posted.findLast(msg => msg.type === "newSession")!;
  // The old conversation can still report a running turn.
  p.post({ type: "agentStart" });
  expect(p.view.doc.querySelector<HTMLButtonElement>("#send-btn")!.disabled).toBe(true);
  p.submit("");
  p.submit("only for the new conversation");
  p.input.dispatchEvent(new p.view.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  press(p.view.window, steer);
  expect(p.view.posted.filter(msg => ["queueSubmit", "queueSend", "steerSend", "steerQueued", "cancel"].includes(msg.type))).toEqual([]);
  expect(p.input.value).toBe("only for the new conversation");
  expect((p.view.doc.getElementById("send-btn") as HTMLButtonElement).disabled).toBe(true);
  expect((p.view.doc.getElementById("send-btn")!.previousElementSibling as HTMLButtonElement).hidden).toBe(true);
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
  p.post({ type: "queuedSends", items: ["same prompt"],
    queued: [{ text: "same prompt", id: "selected", admitted: true }] });
  expect(p.view.doc.querySelector(".queued-steer")).toBeNull();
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
