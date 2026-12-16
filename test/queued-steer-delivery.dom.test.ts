import { afterEach, describe, expect, it, vi } from "vitest";
import { AcpClient } from "../src/acp";
import { makeImageChip, makeExplicitChip } from "../src/chips";
import { CodexBackend } from "../src/codex-backend";
import { parseRemoteWebviewMsg } from "../src/remote-frames";
import { beginTurn, Session, sessionSteeringStateMessage } from "../src/session";
import { replayHost } from "./sidebar-replay-harness";
import { bootWebview, click, dispatch, press, type Harness } from "./webview-harness";

const views: Harness[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const view of views.splice(0)) view.window.close();
});

// Drive the actual button, then deliver every action it posted. Calling just
// sidebar.steerSend misses any command that follows it from the same press.
function runningCodex(outcome: "injected" | "failed" | "startedNewTurn" | "unsupported" | "rejected" = "injected", delayed = false,
  surface: "remote" | "vscode" | "desktop" = "remote", connected = false) {
  const view = bootWebview({ remote: surface === "remote", vscode: surface === "vscode", ready: false,
    beforeScripts(win) {
      if (connected) (win as any).afkpilotHostLink = { reachable: true, phase: "up", since: Date.now(), restored: true, connection: 1 };
    } });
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
      if (method === "session/cancel") return true;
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
  const { sidebar, remote, editor, local, tab } = replayHost(session);
  Object.assign(sidebar, {
    remoteMediaDeps: { readFile: () => undefined }, pool: new Set([session]), pendingAttach: new Set(), reportRequester: vi.fn(),
    refreshImplicitChip: () => sidebar.postChips(session),
    reportActivation: vi.fn(), reportRemoteMessage: vi.fn(), retainUploadedFilesForSession: vi.fn(),
  });
  for (const frame of [
    { ...sidebar.buildInitialStateMsg(), capabilities: { remoteSteering: true, queueSendChips: true }, steerByDefault: false },
    sidebar.providerStateMessage(),
    { type: "session", sessionId: client.sessionId, provider: "codex", models: [] },
    sessionSteeringStateMessage(session),
    { type: "agentStart" }, { type: "setBusy", value: true, locked: false },
  ]) dispatch(view.window, frame);
  const send = (message: object) => {
    if (surface !== "remote") return sidebar.onMessage(message, "local", undefined, surface === "desktop" ? tab : undefined);
    const parsed = parseRemoteWebviewMsg(message);
    expect(parsed).not.toBeNull();
    return sidebar.onMessage(parsed, "remote", "viewer");
  };
  const frames = surface === "remote" ? remote : surface === "desktop" ? editor : local;
  const drain = () => {
    for (const frame of frames.splice(0)) dispatch(view.window, frame);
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
  return { view, sidebar, session, send, drain, enqueue, tap, pressSteer, queued, visible, calls, written, answer: () => answer(),
    frames, local, editor, remote };
}

describe("Steer from the queued block", () => {
  it("reports an unreadable dropped photo beside the running composer", async () => {
    const h = runningCodex("injected", false, "vscode");
    await h.send({ type: "dropFile", path: "/nonexistent-synthetic/absent.png", shift: false });
    h.drain();
    expect(h.view.doc.querySelector(".attachment-warning")?.textContent).toContain("absent.png");
    expect(h.session.turnToken).toBeDefined();
    expect(h.session.chips).toEqual([]);
  });

  it("fences an in-progress paste on Stop before the cancel RPC resolves", async () => {
    const h = runningCodex();
    let finish!: () => void;
    let cancelled!: () => void;
    h.session.client!.cancel = vi.fn(() => new Promise<boolean>(r => { cancelled = () => r(true); }));
    const chip = makeImageChip("/fixture.png", 1, "image/png");
    h.sidebar.addPastedImage = async () => {
      await new Promise<void>(r => { finish = r; });
      h.session.chips.push(chip);
    };
    const paste = h.send({ type: "pasteImage", data: "AQID", mimeType: "image/png" });
    const sending = h.send({ type: "steerSend", text: "revise", chips: [] });
    const stop = h.send({ type: "cancel" });
    await Promise.resolve();
    finish();
    await Promise.all([paste, sending]);
    expect(h.calls).toEqual([]);
    expect(h.session.chips).toEqual([chip]);
    expect(h.frames.filter(f => f.type === "restoreComposer" && f.text === "revise")).toHaveLength(1);
    cancelled();
    await stop;
    clearTimeout(h.session.turnToken?.cancelTimer);
  });

  it.each(["send", "queueSend", "steerSend"])("never drops missing attachments from a %s", async type => {
    const h = runningCodex();
    h.sidebar.handleSend = vi.fn();
    await h.send({ type, text:"retain",requireChips:true,chips:[{id:"gone"}] });
    expect(h.sidebar.handleSend).not.toHaveBeenCalled();
    expect(h.queued()).toEqual([]);
    expect(h.calls).toEqual([]);
    expect(h.frames.some(frame => frame.type === "restoreComposer" && frame.text === "retain")).toBe(true);
    expect(h.frames.some(frame => frame.type === "chips" && frame.attachmentWarning)).toBe(true);
  });

  it.each(["send", "queueSend", "steerSend"])("binds a pending paste to %s even with an empty chip snapshot", async type => {
    const h = runningCodex();
    const chip = makeImageChip("/fixture.png", 9, "image/png");
    let finish!: () => void;
    h.sidebar.addPastedImage = vi.fn(async () => {
      await new Promise<void>(r => { finish = r; });
      h.session.chips.push(chip);
    });
    h.sidebar.readImageChip = vi.fn(async () => ({ index: 9, data: "AQID", mimeType: "image/png" }));
    h.sidebar.handleSend = vi.fn();
    const paste = h.send({ type: "pasteImage", data: "AQID", mimeType: "image/png" });
    const sending = h.send({ type, text: "keep", chips: [] });
    await Promise.resolve();
    finish();
    await Promise.all([paste, sending]);
    if (type === "send") expect(h.sidebar.handleSend.mock.calls[0][7]).toEqual([chip]);
    else if (type === "queueSend") expect(h.session.queuedSends[0].chips).toEqual([chip]);
    else expect(h.sidebar.readImageChip).toHaveBeenCalledOnce();
  });

  it.each(["switch","restart"])("does not retarget a remote staging operation on %s", async change => {
    const h = runningCodex();
    let owner!: () => Session | undefined;
    h.sidebar.addPastedImage = vi.fn(async (_d, _t, get) => { owner = get; });
    await h.send({ type: "pasteImage", data: "AQID", mimeType: "image/png" });
    if (change === "restart") h.session.gen++;
    else h.sidebar.remoteClients.setActive("viewer", new Session());
    expect(owner()).toBeUndefined();
  });

  it("keeps the running reply and the unreadable chip available for retry", async () => {
    const h = runningCodex();
    const chip = makeImageChip("/missing-synthetic.png", 12, "image/png");
    h.session.chips = [chip];
    await h.send({ type: "steerSend", text: "question", chips: [chip] });
    expect(h.frames.some(frame => frame.type === "agentError")).toBe(false);
    h.drain();
    expect(h.view.doc.querySelector(".attachment-warning")?.textContent).toContain("Image #12");
    expect(h.view.doc.querySelector<HTMLTextAreaElement>("#input")?.value).toBe("question");
    expect(h.view.doc.querySelector("#send-btn")?.classList.contains("stop")).toBe(false);
    expect(h.calls).toEqual([]);
  });

  it.each(["remote", "vscode", "desktop"] as const)("returns a claimed correction only to the %s composer on Stop", async surface => {
    const h = runningCodex("failed", true, surface, true);
    const { window, doc, posted } = h.view;
    const chip = makeExplicitChip("/a.ts", "a.ts");
    h.session.chips = [chip];
    await h.send({ type: "queueSend", text: "hold", chips: [chip] });
    h.drain();
    const pending = h.send(h.pressSteer()[0]);
    await h.written;
    h.drain();
    expect(h.visible()).toBeUndefined();
    expect(doc.querySelector(".steer-pending")?.textContent).toContain("Sending correction");
    const write = vi.spyOn(h.session.client as any, "writeLine");
    vi.useFakeTimers();
    h.sidebar.recoverUnansweredCancel = vi.fn();
    posted.length = 0;
    click(window, doc.getElementById("send-btn")!);
    expect(posted).toEqual([{ type: "cancel" }]);
    await h.send(posted[0]);
    expect(write).toHaveBeenCalledWith(expect.objectContaining({ method: "session/cancel" }));
    expect(h.session.turnToken?.stopRequested).toBe(true);
    const input = doc.getElementById("input") as HTMLTextAreaElement;
    input.value = "new draft  ";
    await h.sidebar.onMessage({ type: "queueSend", text: "later" }, "remote", "viewer");
    h.answer();
    await pending;
    expect(h.frames).toContainEqual({ type: "restoreComposer", text: "hold", sessionId: h.session.activeSessionId, chips: [chip] });
    h.drain();
    expect([...h.local, ...h.editor, ...h.remote].some(m => m.type === "restoreComposer")).toBe(false);
    expect(input.value).toBe("new draft  \n\nhold");
    expect(doc.getElementById("attachments")?.textContent).toContain("a.ts");
    expect(h.sidebar.composerChipsForSend(h.session, [chip])).toEqual([chip]);
    expect(h.visible()).toBe("later");
    expect(h.session.queuedSendRequiresRelay).toBe(true);
    expect(doc.querySelector(".user[data-steer]")).toBeNull();
    // The correction settled, but the original prompt has yet to answer Stop.
    vi.advanceTimersByTime(10_000);
    expect(h.sidebar.recoverUnansweredCancel).toHaveBeenCalledWith(h.session, h.session.turnToken);
  });

  it("hands a stopped direct steer back once while preparing the attachment", async () => {
    const h = runningCodex("injected", false, "remote", true);
    const { window, doc, posted } = h.view;
    const chip = makeExplicitChip("/a.ts", "a.ts");
    h.session.chips = [chip];
    dispatch(window, { type: "chips", chips: [chip] });
    dispatch(window, { type: "steerByDefault", value: true });
    const input = doc.getElementById("input") as HTMLTextAreaElement;
    input.value = "direct";
    click(window, doc.getElementById("send-btn")!);
    const steer = posted.find(m => m.type === "steerSend")!;
    expect(steer.submissionId).toBeTruthy();
    h.sidebar.retainUploadedFilesForSession.mockImplementationOnce(async () => {
      await h.send({ type: "cancel" });
    });
    h.sidebar.armCancelRecovery = vi.fn();
    await h.send(steer);
    h.drain();
    expect(h.session.turnToken?.stopRequested).toBe(true);
    expect(h.calls).toEqual([]);
    expect(h.queued()).toEqual([]);
    expect(input.value).toBe("direct");
    expect(doc.querySelectorAll("#attachments > *")).toHaveLength(1);
    expect(doc.getElementById("attachments")?.textContent).toContain("a.ts");
    dispatch(window, { type: "exit", code: 1 });
    expect(input.value).toBe("direct");
    expect(doc.querySelector(".user[data-steer]")).toBeNull();
  });

  it("keeps a late hand-back with the original conversation after navigating away", async () => {
    const h = runningCodex("failed", true);
    const { window, doc } = h.view;
    const focus = (sessionId: string) => dispatch(window, { type: "sessionName", sessionId, name: sessionId, cwd: "/repo" });
    const id = h.session.activeSessionId!;
    focus(id);
    const chip = makeExplicitChip("/a.ts", "a.ts");
    h.session.chips = [chip];
    await h.send({ type: "queueSend", text: "", chips: [chip] });
    h.drain();
    const pending = h.send(h.pressSteer()[0]);
    await h.written;
    h.drain();
    h.sidebar.armCancelRecovery = vi.fn();
    await h.send({ type: "cancel" });
    const input = doc.getElementById("input") as HTMLTextAreaElement;
    input.value = "working draft";
    focus("other");
    input.value = "unrelated";
    h.answer();
    await pending;
    h.drain();
    expect(input.value).toBe("unrelated");
    expect(doc.getElementById("attachments")?.textContent).not.toContain("a.ts");
    focus(id);
    expect(input.value).toBe("working draft");
    expect(doc.getElementById("attachments")?.textContent).toContain("a.ts");
    expect(h.queued()).toEqual([]);
  });

  it("settles an unconfirmed direct write once while the same client is attached", async () => {
    const h = runningCodex("injected", false, "remote", true);
    const { window, doc, posted } = h.view;
    dispatch(window, { type: "sessionName", sessionId: h.session.activeSessionId, name: "test", cwd: "/repo" });
    dispatch(window, { type: "steerByDefault", value: true });
    const input = doc.getElementById("input") as HTMLTextAreaElement;
    input.value = "check delivery";
    click(window, doc.getElementById("send-btn")!);
    const client = h.session.client!;
    vi.spyOn(client, "interject").mockImplementationOnce(async (_text, _accept, _content, dispatched) => {
      dispatched!(vi.fn());
      throw new Error("transport closed");
    });
    await h.send(posted.find(m => m.type === "steerSend")!);
    h.drain();
    expect(h.sidebar.reportRequester).toHaveBeenCalledWith(expect.objectContaining({ clientId: "viewer" }),
      "warning", expect.stringContaining("could not confirm delivery"));
    dispatch(window, { type: "exit", code: 1 });
    expect(input.value).toBe("check delivery");
    expect(doc.querySelectorAll(".user[data-steer]")).toHaveLength(0);
    expect(h.queued()).toEqual([]);
    expect(h.session.interjectionCount).toBe(0);
    expect(client.listenerCount("exit")).toBe(0);
  });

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
