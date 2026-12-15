import { afterEach, describe, expect, it, vi } from "vitest";
import { AcpClient } from "../src/acp";
import { makeExplicitChip } from "../src/chips";
import { CodexBackend } from "../src/codex-backend";
import { parseRemoteWebviewMsg } from "../src/remote-frames";
import { beginTurn, Session, sessionSteeringStateMessage } from "../src/session";
import { replayHost } from "./sidebar-replay-harness";
import { bootWebview, dispatch, press, type Harness } from "./webview-harness";

const views: Harness[] = [];
afterEach(() => {
  for (const view of views.splice(0)) view.window.close();
});

// Drive the actual button, then deliver every action it posted. Calling just
// sidebar.steerSend misses any command that follows it from the same press.
function runningCodex(outcome: "injected" | "failed" | "startedNewTurn" | "unsupported" | "rejected" = "injected", delayed = false) {
  const view = bootWebview({ remote: true, ready: false });
  views.push(view);
  const backend = new CodexBackend();
  const client = new AcpClient({ cliPath: "unused", cwd: process.cwd(), backend, log: vi.fn() });
  const calls: string[] = [];
  let answer!: () => void;
  let wrote!: () => void;
  const written = new Promise<void>(resolve => { wrote = resolve; });
  Object.assign(client, {
    steering: backend.steeringCapabilities({ _meta: { steering: { supported: true } } }),
    writeLine: ({ id, method, params }: any) => {
      expect(method).toBe("_session/steering");
      calls.push(params.prompt[0]?.text);
      const reply = outcome === "unsupported" ? { error: { code: -32601, message: "Method not found" } }
        : outcome === "rejected" ? { error: { code: -32000, message: "Turn no longer available" } }
        : { result: { outcome } };
      answer = () => (client as any).onLine(JSON.stringify({ jsonrpc: "2.0", id, ...reply }));
      wrote();
      if (!delayed) queueMicrotask(answer);
      return true;
    },
  });
  const session = new Session();
  session.activeSessionId = client.sessionId = "codex-queue-test";
  session.provider = "codex";
  session.client = client;
  session.status = "working";
  beginTurn(session);
  const { sidebar, remote } = replayHost(session);
  Object.assign(sidebar, {
    pool: new Set([session]), pendingAttach: new Set(), reportRequester: vi.fn(),
    reportActivation: vi.fn(), reportRemoteMessage: vi.fn(), retainUploadedFilesForSession: vi.fn(),
  });
  for (const frame of [
    { ...sidebar.buildInitialStateMsg(), steerByDefault: false },
    sidebar.providerStateMessage(),
    { type: "session", sessionId: client.sessionId, provider: "codex", models: [] },
    sessionSteeringStateMessage(session),
    { type: "agentStart" }, { type: "setBusy", value: true, locked: false },
  ]) dispatch(view.window, frame);
  const send = (message: object) => {
    const parsed = parseRemoteWebviewMsg(message);
    expect(parsed).not.toBeNull();
    return sidebar.onMessage(parsed, "remote", "viewer");
  };
  const drain = () => {
    for (const frame of remote.splice(0)) dispatch(view.window, frame);
  };
  const enqueue = (text: string) => send({ type: "queueSend", text });
  const pressSteer = () => {
    view.posted.length = 0;
    press(view.window, view.doc.querySelector(".queued-steer")!);
    return [...view.posted];
  };
  const tap = async () => {
    await enqueue("first");
    drain();
    expect(visible()).toBe("first");
    const posted = pressSteer();
    expect(posted[0]).toMatchObject({ type: "steerSend", fromQueue: true, text: "first" });
    return posted;
  };
  const queued = () => session.queuedSends.map(entry => entry.text);
  const visible = () => view.doc.querySelector(".queued-text")?.textContent;
  return { view, sidebar, session, send, drain, enqueue, tap, pressSteer, queued, visible, calls, written, answer: () => answer() };
}

describe("Steer from the queued block", () => {
  it("injects the displayed correction once into the running Codex turn", async () => {
    const h = runningCodex();
    for (const message of await h.tap()) await h.send(message);
    h.drain();
    expect(h.calls).toEqual(["first"]);
    expect(h.queued()).toEqual([]);
    expect(h.visible()).toBeUndefined();
    expect(h.view.doc.querySelectorAll('.msg.user[data-steer="1"]')).toHaveLength(1);
  });

  it("leaves the host queue intact if the steer never reaches the host", async () => {
    const h = runningCodex();
    for (const message of await h.tap()) {
      if (message.type !== "steerSend") await h.send(message);
    }
    h.drain();
    expect(h.calls).toEqual([]);
    expect(h.queued()).toEqual(["first"]);
    expect(h.visible()).toBe("first");
    expect(h.session.interjectionCount).toBe(0);
    expect(h.view.doc.querySelector('.msg.user[data-steer="1"]')).toBeNull();
  });

  it("keeps a correction restored before the next browser frame arrives", async () => {
    const h = runningCodex("failed");
    for (const message of await h.tap()) await h.send(message);
    h.drain();
    expect(h.calls).toEqual(["first"]);
    expect(h.queued()).toEqual(["first"]);
    expect(h.visible()).toBe("first");
    expect(h.session.interjectionCount).toBe(0);
    expect(h.view.doc.querySelector('.msg.user[data-steer="1"]')).toBeNull();
  });

  it("leaves a new contribution queued while the first steer settles", async () => {
    const h = runningCodex();
    const [steer, ...rest] = await h.tap();
    const pending = h.send(steer);
    await h.enqueue("second");
    for (const message of rest) await h.send(message);
    await pending;
    h.drain();
    expect(h.calls).toEqual(["first"]);
    expect(h.queued()).toEqual(["second"]);
    expect(h.visible()).toBe("second");
  });

  it("preserves a remote append's relay requirement when a desk correction is refused", async () => {
    const h = runningCodex("failed", true);
    await h.sidebar.onMessage({ type: "queueSend", text: "desk", chips: [] }, "local");
    h.drain();
    const [frame] = h.pressSteer();
    const pending = h.send(frame);
    await h.written;
    await h.enqueue("phone");
    h.answer();
    await pending;
    h.drain();
    expect(h.calls).toEqual(["desk"]);
    expect(h.visible()).toBe("desk\n\nphone");
    expect(h.session.queuedSendRequiresRelay).toBe(true);
  });

  it("does not inject an unseen contribution that arrived before the tap reached the host", async () => {
    const h = runningCodex();
    const messages = await h.tap();
    await h.enqueue("second");
    for (const message of messages) await h.send(message);
    h.drain();
    expect(h.calls).toEqual([]);
    expect(h.queued()).toEqual(["first", "second"]);
  });

  it.each(["injected", "startedNewTurn"] as const)("ignores duplicate taps before and after %s", async outcome => {
    const h = runningCodex(outcome);
    const [frame] = await h.tap();
    await Promise.all([h.send(frame), h.send(frame)]);
    await h.send(frame);
    h.drain();
    expect(h.calls).toEqual(["first"]);
    expect(h.session.interjectionCount).toBe(1);
    expect(h.view.doc.querySelectorAll('.user[data-steer="1"]')).toHaveLength(1);
    expect(h.queued()).toEqual([]);
  });

  it.each(["failed", "unsupported", "rejected"] as const)("preserves the reply and restores a delayed %s response ahead of a desk append", async outcome => {
    const h = runningCodex(outcome, true);
    const [frame] = await h.tap();
    h.sidebar.emit(h.session, { type: "messageChunk", text: "still writing" });
    const pending = h.send(frame);
    await h.written;
    await h.sidebar.onMessage({ type: "queueSend", text: "from desk", chips: [] }, "local");
    h.drain();
    const premature = h.view.doc.querySelector('.user[data-steer="1"]');
    h.answer();
    await pending;
    h.sidebar.emit(h.session, { type: "messageChunk", text: " the reply" });
    h.drain();
    expect(premature).toBeNull();
    expect(h.visible()).toBe("first\n\nfrom desk");
    expect(h.session.interjectionCount).toBe(0);
    expect(h.session.buffer.map(m => m.type)).not.toContain("agentReset");
    expect(h.session.buffer.map(m => m.type)).not.toContain("userMessage");
    await new Promise(resolve => h.view.window.requestAnimationFrame(resolve));
    expect(h.view.doc.querySelector(".msg.agent")?.textContent).toContain("still writing the reply");
    expect(!!h.view.doc.querySelector(".queued-steer")).toBe(outcome !== "unsupported");
  });

  it("steers direct busy-turn input independently of the visible queue", async () => {
    const h = runningCodex();
    await h.enqueue("later");
    h.drain();
    const { window, doc, posted } = h.view;
    dispatch(window, { type: "steerByDefault", value: true });
    const input = window.document.getElementById("input");
    if (!(input instanceof window.HTMLTextAreaElement)) throw new Error("Missing composer");
    input.value = "now";
    posted.length = 0;
    input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(posted).toEqual([{ type: "steerSend", text: "now" }]);
    await h.send(posted[0]);
    h.drain();
    expect(h.calls).toEqual(["now"]);
    expect(h.visible()).toBe("later");
    expect(doc.querySelector('.user[data-steer="1"]')?.textContent).toContain("now");
  });

  it("leaves an unavailable client's queue and composer intact", async () => {
    const h = runningCodex();
    const frames = await h.tap();
    h.session.client = undefined;
    const chip = makeExplicitChip("/draft", "draft");
    h.session.chips = [chip];
    for (const message of frames) await h.send(message);
    h.drain();
    expect(h.calls).toEqual([]);
    expect(h.visible()).toBe("first");
    expect(h.session.chips).toEqual([chip]);
  });

  it.each([false, true])("restores chip-only work with the original attachments (mixed=%s)", async mixed => {
    const h = runningCodex("failed");
    const a = makeExplicitChip("/a.ts", "a.ts");
    const b = makeExplicitChip("/b.ts", "b.ts");
    h.session.chips = [a, b];
    await h.send({ type: "queueSend", text: "", chips: [a] });
    if (mixed) await h.send({ type: "queueSend", text: "also this", chips: [b] });
    h.drain();
    const frames = h.pressSteer();
    expect(frames[0]).toMatchObject({ text: mixed ? "\n\nalso this" : "", fromQueue: true });
    for (const message of frames) await h.send(message);
    h.drain();
    expect(h.calls).toHaveLength(1);
    expect(h.calls[0]).toContain("Attached file: a.ts");
    if (mixed) expect(h.calls[0]).toContain("Attached file: b.ts");
    expect(h.session.queuedSends).toEqual([{ text: "", chips: [a] }, ...(mixed ? [{ text: "also this", chips: [b] }] : [])]);
    expect(h.view.doc.querySelector(".queued .msg-chips")?.children.length).toBe(mixed ? 2 : 1);
    expect(h.session.chips).toEqual(mixed ? [] : [b]);
  });
});
