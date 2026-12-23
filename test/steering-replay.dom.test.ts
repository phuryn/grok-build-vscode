import { afterEach, describe, expect, it, vi } from "vitest";
import { AcpClient } from "../src/acp";
import { INTERNAL_PROVIDERS, type AcpBackend, type AcpProvider } from "../src/acp-backend";
import { AgyBackend } from "../src/agy-backend";
import { ClaudeBackend } from "../src/claude-backend";
import { CodexBackend } from "../src/codex-backend";
import { VibeBackend } from "../src/vibe-backend";
import { DeepSeekBackend } from "../src/deepseek-backend";
import { grokBackend } from "../src/grok-backend";
import { MuseBackend } from "../src/muse-backend";
import type { HostMsg } from "../src/protocol";
import { REMOTE_HISTORY_BYTE_LIMIT } from "../src/remote-policy";
import { beginTurn, Session, sessionSteeringStateMessage } from "../src/session";
import { replayHost } from "./sidebar-replay-harness";
import { bootWebview, click, dispatch, openAppSettings, press, type Harness } from "./webview-harness";

// Use the real backend capability rules, sidebar snapshots and chat.js. Supply
// the initialize result without launching a CLI, and deliver frames in memory.
const backends: Record<AcpProvider, () => AcpBackend> = {
  grok: () => grokBackend, codex: () => new CodexBackend(), claude: () => new ClaudeBackend(),
  muse: () => new MuseBackend(), agy: () => new AgyBackend(),
  deepseek: () => new DeepSeekBackend({ storageRoot: process.cwd() }),
  vibe: () => new VibeBackend(),
};
const names = { grok: "Grok", codex: "Codex", claude: "Claude", muse: "Muse", agy: "Antigravity", deepseek: "DeepSeek", vibe: "Mistral Vibe" };

function conversation(provider: AcpProvider, count: number) {
  const session = new Session();
  const backend = backends[provider]();
  const options = { grokVersion: "1.0.5", grokVersionVerified: true };
  const client = new AcpClient({ cliPath: "unused", cwd: process.cwd(), log: vi.fn(), backend, ...options });
  const init = { agentInfo: { version: "1.5.8" }, _meta: { steering: { supported: true } } };
  const steering = backend.steeringCapabilities(init, options);
  Object.assign(client, { steering, refreshCommands: vi.fn() });
  const sessionId = provider + "-chat";
  session.activeSessionId = client.sessionId = sessionId;
  session.provider = provider;
  session.client = client;
  session.status = "working";
  session.queuedSends = [{ text: "later", chips: [] }];
  session.buffer = [
    { type: "initialized", info: { cliPath: "", cwd: "", provider, version: null, init: {}, steeringSupported: steering.supported } },
    { type: "session", sessionId, provider, models: [], currentModelId: undefined },
  ];
  for (let i = 1; i <= count; i++) session.buffer.push({ type: "userMessage", text: "prompt " + i });
  return session;
}

const views: Harness[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.window.close();
});

function openView(remote: boolean) {
  const view = bootWebview({ remote, ready: false });
  views.push(view);
  return view;
}

function play(view: Harness, frames: HostMsg[]) {
  for (const frame of frames) dispatch(view.window, frame);
}

it.each([false, true])("keeps an uncertain Antigravity correction in place and offers a composer-only action (remote=%s)", async remote => {
  const view = openView(remote);
  const session = conversation("agy", 1);
  const preview = { type: "steerPreview", correctionId: "correction-1", text: "Leave the timeout alone." } as unknown as HostMsg;
  const final = { ...preview, type: "userMessage", steer: true, steerUncertain: true } as HostMsg;
  play(view, session.buffer);
  play(view, [{ type: "agentStart" }, preview, { type: "messageChunk", text: "I will keep the timeout." }]);
  await vi.waitFor(() => expect(Array.from(view.doc.querySelectorAll("#messages .msg .body")).map(el => el.textContent?.trim()))
    .toEqual(["prompt 1", "Leave the timeout alone.", "I will keep the timeout."]));
  expect(view.doc.querySelector(".steer-uncertain-note")).toBeNull();
  play(view, [final, { type: "agentEnd", stopped: true }]);
  expect(view.doc.querySelectorAll('[data-correction-id="correction-1"]')).toHaveLength(1);
  expect(view.doc.querySelector(".steer-uncertain-note")?.textContent).toBe("Gemini may not have seen this correction.");
  const input = view.doc.getElementById("input") as HTMLTextAreaElement;
  input.value = "Existing draft";
  view.posted.length = 0;
  click(view.window, view.doc.querySelector(".steer-use-draft")!);
  expect(input.value).toBe("Existing draft\n\nLeave the timeout alone.");
  expect(view.posted.some(frame => ["send", "steerSend", "queueSubmit"].includes(frame.type))).toBe(false);

  const reconnected = openView(remote);
  session.buffer.push({ type: "agentStart" }, final, { type: "messageChunk", text: "I will keep the timeout." }, { type: "agentEnd", stopped: true });
  const { sidebar } = replayHost(session);
  play(reconnected, remote ? sidebar.buildRemoteSnapshot("viewer") : session.buffer);
  expect(reconnected.doc.querySelectorAll('[data-correction-id="correction-1"]')).toHaveLength(1);
  expect(reconnected.doc.querySelector(".steer-uncertain-note")?.textContent).toContain("Gemini");
});

function batch(frames: HostMsg[]) {
  const history = frames.find(m => m.type === "historyBatch");
  expect(history).toBeDefined();
  return history!.messages;
}

it.each([false, true])("uses a replayed correction in its own composer (remote=%s)", remote => {
  const view = openView(remote);
  const select = (sessionId: string) => play(view, [
    { type: "sessionName", sessionId, name: sessionId, cwd: "/demo" },
    { type: "sessions", activeId: sessionId, entries: [], dots: {} },
  ]);
  const input = view.doc.getElementById("input") as HTMLTextAreaElement;
  select("Antigravity conversation");
  select("Other conversation");
  input.value = "Draft for the other conversation";

  play(view, [
    { type: "clearMessages" },
    { type: "session", sessionId: "Antigravity conversation", provider: "agy", models: [] },
    { type: "historyReplay", active: true },
    { type: "userMessage", correctionId: "stopped", text: "Keep my first answer.", steer: true, steerUncertain: true },
    { type: "historyReplay", active: false },
  ]);
  select("Antigravity conversation");
  view.posted.length = 0;
  const action = view.doc.querySelector(".steer-use-draft")!;
  click(view.window, action);
  expect.soft(input.value).toBe("Keep my first answer.");
  play(view, [{ type: "clearMessages" }]);
  select("Other conversation");
  click(view.window, action);
  expect.soft(input.value).toBe("Draft for the other conversation");
  expect(view.posted.filter(frame => ["send", "steerSend", "queueSubmit"].includes(frame.type))).toEqual([]);
});

function checkQueue(view: Harness, provider: AcpProvider, supported = provider !== "deepseek" && provider !== "vibe", busy = true) {
  const { doc } = view;
  expect((doc.getElementById("input") as HTMLTextAreaElement).placeholder).toBe("Ask " + names[provider] + "…");
  expect(doc.body.classList.contains("turn-busy")).toBe(busy);
  expect(doc.querySelector(".queued-text")?.textContent).toBe("later");
  expect(!!doc.querySelector(".queued-steer")).toBe(supported);
}

function enter(view: Harness, expected: "steerSend" | "queueSend" | "send") {
  const { doc, posted } = view;
  posted.length = 0;
  const input = doc.getElementById("input") as HTMLTextAreaElement;
  input.value = "new direction";
  input.dispatchEvent(new doc.defaultView!.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  expect(posted.filter(m => ["steerSend", "queueSend", "send", "cancel"].includes(m.type)))
    .toEqual([expect.objectContaining({ type: expected, text: "new direction" })]);
}

describe.each(INTERNAL_PROVIDERS)("%s steering replay", provider => {
  const supported = provider !== "deepseek" && provider !== "vibe";
  const ownsQueue = provider === "muse" || provider === "agy";

  it.each([0, 9, 10, 11, 30])("reconnects a fresh remote during a turn after %i prompts", count => {
    const { sidebar } = replayHost(conversation(provider, count));
    const frames: HostMsg[] = sidebar.buildRemoteSnapshot("viewer");
    const messages = batch(frames);
    expect(messages.filter(m => m.type === "session" || m.type === "initialized").map(m => m.type))
      .toEqual(count > 10 ? [] : ["initialized", "session"]);
    expect(messages.filter(m => m.type === "userMessage")).toHaveLength(Math.min(10, count));
    expect(frames.find(m => m.type === "steeringState")).toMatchObject({
      provider, supported, ownsQueue, acceptsContent: supported && provider !== "agy",
    });
    const view = openView(true);
    play(view, frames);
    checkQueue(view, provider);
    if (supported) {
      view.posted.length = 0;
      press(view.window, view.doc.querySelector(".queued-steer")!);
      expect(view.posted).toEqual([
        { type: "steerSend", text: "later", fromQueue: true },
      ]);
    }
    enter(view, supported ? "steerSend" : "queueSend");
  });

  it.each([0, 9, 10, 11, 30])("rehydrates a local webview without a handshake after %i prompts", count => {
    const { sidebar, session, local } = replayHost(conversation(provider, count));
    session.buffer.splice(0, 2);
    sidebar.rehydrateWebviewFromFocused();
    const view = openView(false);
    play(view, [sidebar.buildInitialStateMsg(), sidebar.providerStateMessage(), ...local]);
    checkQueue(view, provider);
    enter(view, supported ? "steerSend" : "queueSend");
  });

  it("keeps an interjection-only transcript even above the prompt limit", () => {
    const { sidebar, session } = replayHost(conversation(provider, 0));
    for (let i = 0; i < 12; i++) session.buffer.push({ type: "userMessage", text: "change " + i, steer: true });
    const frames: HostMsg[] = sidebar.buildRemoteSnapshot("viewer");
    expect(batch(frames)).toEqual(session.buffer);
    const view = openView(true);
    play(view, frames);
    expect(view.doc.querySelectorAll('.user[data-steer="1"]')).toHaveLength(12);
    checkQueue(view, provider);
  });

  it.each(["working", "idle"] as const)("restores a detached tab on a new connection while %s", status => {
    const { sidebar, clients, session } = replayHost(conversation(provider, 30));
    clients.identify("viewer", "tab");
    const view = openView(true);
    play(view, sidebar.buildRemoteSnapshot("viewer"));
    clients.detachClient("viewer");
    expect(clients.active("viewer")).toBeUndefined();
    session.status = status;
    if (status === "idle") session.queuedSends = [];
    clients.identify("replacement", "tab");
    clients.ready("replacement");
    expect(clients.active("replacement")).toBe(session);
    play(view, sidebar.buildRemoteSnapshot("replacement"));
    if (status === "idle") {
      expect(view.doc.body.classList.contains("turn-busy")).toBe(false);
      expect(view.doc.querySelector(".queued-steer")).toBeNull();
      enter(view, "send");
    } else {
      checkQueue(view, provider);
      enter(view, supported ? "steerSend" : "queueSend");
    }
  });

  it("replays cold history after joining mid-load, trimming a reply above 8 MiB", async () => {
    const { sidebar, session, remote } = replayHost(conversation(provider, 0));
    const view = openView(true);
    await sidebar.replayLoadedHistory(session, async () => {
      const joining: HostMsg[] = sidebar.buildRemoteSnapshot("viewer");
      expect(joining.some(m => m.type === "historyBatch")).toBe(false);
      play(view, joining);
      checkQueue(view, provider);
      sidebar.emit(session, { type: "userMessageChunk", text: "old" });
      sidebar.emit(session, { type: "messageChunk", text: "x".repeat(REMOTE_HISTORY_BYTE_LIMIT + 1) });
      sidebar.emit(session, { type: "userMessageChunk", text: "kept" });
      expect(remote).toHaveLength(0);
    });
    expect(batch(remote).map(m => m.type)).toEqual(["userMessageChunk"]);
    expect(remote[0]).toMatchObject({ type: "session", provider });
    play(view, remote);
    expect(view.doc.querySelector(".msg.user .body")?.textContent).toBe("kept");
    checkQueue(view, provider);
  });

  it("keeps consecutive interjections and their cards within one retained prompt", () => {
    const { sidebar, session } = replayHost(conversation(provider, 1));
    session.buffer.push(
      { type: "userMessage", text: "old correction", steer: true },
      { type: "planHistoryQueue", plans: [1, 2, 3].map(afterInterjection => ({
        text: "draft " + afterInterjection, afterUserMessage: 2, afterInterjection,
      })) },
      { type: "userMessage", text: "kept" },
      { type: "userMessage", text: "one", steer: true },
      { type: "userMessage", text: "two", steer: true },
    );
    for (let i = 1; i <= 9; i++) session.buffer.push({ type: "userMessage", text: "next " + i });
    const frames: HostMsg[] = sidebar.buildRemoteSnapshot("viewer");
    expect(batch(frames)[0]).toEqual({
      type: "planHistoryQueue", plans: [0, 1, 2].map(n => ({
        text: "draft " + (n + 1), afterUserMessage: 1, afterInterjection: n,
      })),
    });
    const view = openView(true);
    play(view, frames);
    const rows = view.doc.querySelectorAll("#messages .msg.user .body, #messages .plan-history .plan-body");
    expect(Array.from(rows, el => el.textContent?.trim()).slice(0, 7))
      .toEqual(["kept", "draft 1", "one", "draft 2", "two", "draft 3", "next 1"]);
    checkQueue(view, provider);
  });
});

describe.each([false, true])("focus and live capability (remote=%s)", remote => {
  it("switches providers through DeepSeek before the new active id is confirmed", () => {
    const host = replayHost(new Session());
    const { sidebar } = host;
    const view = openView(remote);
    play(view, [sidebar.buildInitialStateMsg(), sidebar.providerStateMessage()]);
    for (const provider of ["grok", "muse", "agy", "codex", "deepseek", "claude"] as const) {
      const session = conversation(provider, 11);
      session.buffer.splice(0, 2);
      if (remote) sidebar.focusRemoteSession("viewer", session);
      else sidebar.focusSession(session, true);
      const frames = (remote ? host.remote : host.local).splice(0);
      const confirmation = frames.findIndex(m => m.type === "sessions" || m.type === "sessionName");
      expect(confirmation).toBeGreaterThan(0);
      expect(frames.slice(0, confirmation)).toContainEqual(expect.objectContaining({
        type: "steeringState", sessionId: session.activeSessionId,
      }));
      play(view, frames.slice(0, confirmation));
      checkQueue(view, provider, provider !== "deepseek", false);
      play(view, frames.slice(confirmation));
      checkQueue(view, provider);
    }
    enter(view, "steerSend");
  });

  it("refreshes the steering preference in open Settings when support changes", () => {
    const { sidebar, session } = replayHost(conversation("codex", 0));
    const view = openView(remote);
    play(view, [sidebar.buildInitialStateMsg(), sidebar.providerStateMessage(), ...session.buffer,
      { type: "setBusy", value: false }]);
    openAppSettings(view.window, view.doc);
    const row = () => view.doc.querySelector('[data-id="steerByDefault"]');
    expect(row()).not.toBeNull();
    const capable = sessionSteeringStateMessage(session);
    dispatch(view.window, { ...capable, supported: false });
    expect(!!row()).toBe(remote);
    dispatch(view.window, capable);
    expect(row()).not.toBeNull();
  });

  it("repaints a waiting queue on live changes without resetting the send preference", () => {
    const { sidebar, session } = replayHost(conversation("codex", 0));
    const view = openView(remote);
    play(view, [sidebar.buildInitialStateMsg(), sidebar.providerStateMessage(), ...session.buffer,
      { type: "setBusy", value: true }, { type: "queuedSends", items: ["later"] }]);
    checkQueue(view, "codex");
    const capable = sessionSteeringStateMessage(session);
    dispatch(view.window, { ...capable, supported: false });
    checkQueue(view, "codex", false);
    dispatch(view.window, { ...capable, provider: "grok" });
    checkQueue(view, "codex", false);
    dispatch(view.window, capable);
    checkQueue(view, "codex");
    enter(view, "steerSend");
  });

  it("disables Steer on -32601 and keeps the queued text on replay", async () => {
    const { sidebar, session, local, remote: sent } = replayHost(conversation("codex", 0));
    const view = openView(remote);
    play(view, [sidebar.buildInitialStateMsg(), sidebar.providerStateMessage(), ...session.buffer,
      { type: "setBusy", value: true }, { type: "queuedSends", items: ["later"] }]);
    checkQueue(view, "codex");
    beginTurn(session);
    sidebar.retainUploadedFilesForSession = vi.fn();
    sidebar.reportRequester = vi.fn();
    const request = vi.fn().mockRejectedValue({ code: -32601, message: "Method not found" });
    Object.assign(session.client!, { request });
    view.posted.length = 0;
    press(view.window, view.doc.querySelector(".queued-steer")!);
    expect(view.posted).toHaveLength(1);
    const [steer] = view.posted;
    await sidebar.steerSend(steer.text, session, undefined, steer.chips, steer.fromQueue);
    expect(request).toHaveBeenCalledOnce();
    const frames = remote ? sent : local;
    const lost = frames.findIndex(m => m.type === "steerUnavailable");
    expect(lost).toBeGreaterThanOrEqual(0);
    expect(frames[lost + 1]).toMatchObject({ type: "steeringState", supported: false });
    play(view, frames);
    checkQueue(view, "codex", false);
    if (remote) play(view, sidebar.buildRemoteSnapshot("viewer"));
    else {
      local.length = 0;
      sidebar.rehydrateWebviewFromFocused();
      play(view, local);
    }
    checkQueue(view, "codex", false);
    expect(view.doc.querySelector('.user[data-steer="1"]')).toBeNull();
    enter(view, "queueSend");
  });

  it.each(["muse", "agy"] as const)("honors %s queue ownership from steeringState alone", provider => {
    const { sidebar, session } = replayHost(conversation(provider, 0));
    const view = openView(remote);
    play(view, [sidebar.buildInitialStateMsg(), sidebar.providerStateMessage(), ...session.buffer,
      { type: "setBusy", value: true }, { type: "queuedSends", items: ["later"] },
      sessionSteeringStateMessage(session)]);
    checkQueue(view, provider);
    view.posted.length = 0;
    press(view.window, view.doc.querySelector(".queued-steer")!);
    expect(view.posted).toEqual([{ type: "steerSend", text: "later", fromQueue: true }]);
  });

  it.each(["muse", "agy"] as const)("supports an older %s host without steeringState", provider => {
    const view = openView(remote);
    const { window, doc, posted } = view;
    dispatch(window, { type: "initialState", capabilities: { remoteSteering: true }, steerByDefault: true });
    dispatch(window, { type: "providerState", providers: [{ id: provider, connected: true }] });
    dispatch(window, { type: "initialized", info: { provider, steeringSupported: false, init: {} } });
    dispatch(window, { type: "session", provider, sessionId: "old", models: [] });
    dispatch(window, { type: "setBusy", value: true });
    dispatch(window, { type: "queuedSends", items: ["later"] });
    checkQueue(view, provider, false);
    dispatch(window, { type: "commandsUpdate", commands: [], steeringOwner: provider });
    checkQueue(view, provider);
    posted.length = 0;
    press(window, doc.querySelector(".queued-steer")!);
    expect(posted).toEqual([{ type: "steerSend", text: "later", fromQueue: true }]);
    enter(view, "steerSend");
  });
});

it.each([undefined, false])("requires remoteSteering even after a positive snapshot (capability=%s)", remoteSteering => {
  const { sidebar } = replayHost(conversation("codex", 11));
  sidebar.buildInitialStateMsg = () => ({ type: "initialState", steerByDefault: true, capabilities: { remoteSteering, queueSendChips: true } });
  const frames: HostMsg[] = sidebar.buildRemoteSnapshot("viewer");
  expect(frames.find(m => m.type === "steeringState")).toMatchObject({ supported: true });
  const view = openView(true);
  play(view, frames);
  checkQueue(view, "codex", false);
  enter(view, "queueSend");
});
