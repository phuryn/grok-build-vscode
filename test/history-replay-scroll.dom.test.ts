import { describe, it, expect, vi } from "vitest";
import { createRequire } from "node:module";
import { bootWebview, dispatch } from "./webview-harness";

const INIT = {
  type: "initialState",
  effort: "",
  cwd: "/w",
  useCtrlEnter: false,
  extVersion: "0",
  showThinking: false,
};

function bootWithScrollMeter() {
  let scrollHeight = 400;
  let writes = 0;
  const harness = bootWebview({
    beforeScripts(window) {
      const messages = window.document.getElementById("messages")!;
      let scrollTop = 0;
      Object.defineProperty(messages, "clientHeight", { configurable: true, get: () => 200 });
      Object.defineProperty(messages, "scrollHeight", { configurable: true, get: () => scrollHeight });
      Object.defineProperty(messages, "scrollTop", {
        configurable: true,
        get: () => scrollTop,
        set: (value) => {
          writes += 1;
          scrollTop = Number(value);
        },
      });
    },
  });
  return {
    ...harness,
    writes: () => writes,
    resetWrites: () => { writes = 0; },
    setHeight: (height: number) => { scrollHeight = height; },
  };
}

describe("history replay does not per-element scroll", () => {
  it("suppresses auto-scroll during replay and scrolls once when it ends", () => {
    const { window, doc, writes, resetWrites, setHeight } = bootWithScrollMeter();
    dispatch(window, INIT);
    resetWrites();

    dispatch(window, { type: "historyReplay", active: true });
    for (let i = 0; i < 24; i++) {
      setHeight(400 + (i + 1) * 80);
      dispatch(window, { type: "userMessageChunk", text: `prompt ${i}` });
      dispatch(window, { type: "messageChunk", text: `answer ${i}` });
      dispatch(window, {
        type: "toolCall",
        call: { toolCallId: `t${i}`, kind: "read", title: `Read file-${i}.ts` },
      });
    }
    expect(writes()).toBe(0);
    expect((doc.getElementById("messages") as HTMLElement).scrollTop).toBe(0);

    const finalHeight = 400 + 24 * 80;
    setHeight(finalHeight);
    dispatch(window, { type: "historyReplay", active: false });
    expect(writes()).toBe(1);
    expect((doc.getElementById("messages") as HTMLElement).scrollTop).toBe(finalHeight);
  });

  it("does not scroll on the inner close of a nested replay", () => {
    const { window, writes, resetWrites, setHeight } = bootWithScrollMeter();
    dispatch(window, INIT);
    resetWrites();

    dispatch(window, { type: "historyReplay", active: true });
    dispatch(window, { type: "historyReplay", active: true });
    setHeight(900);
    dispatch(window, { type: "messageChunk", text: "inner" });
    dispatch(window, { type: "historyReplay", active: false });
    expect(writes()).toBe(0);

    setHeight(1200);
    dispatch(window, { type: "historyReplay", active: false });
    expect(writes()).toBe(1);
  });

  it("live streaming still follows the bottom", async () => {
    const { window, doc, setHeight } = bootWithScrollMeter();
    dispatch(window, INIT);
    dispatch(window, { type: "userMessage", text: "go", chips: [] });
    dispatch(window, { type: "agentStart" });

    setHeight(700);
    dispatch(window, { type: "messageChunk", text: "hello " });
    setHeight(1400);
    dispatch(window, { type: "messageChunk", text: "world" });

    await vi.waitFor(() => {
      expect((doc.getElementById("messages") as HTMLElement).scrollTop).toBe(1400);
    });
  });

  it("after replay ends, a live chunk follows the bottom again", async () => {
    const { window, doc, resetWrites, setHeight } = bootWithScrollMeter();
    dispatch(window, INIT);
    dispatch(window, { type: "historyReplay", active: true });
    setHeight(800);
    dispatch(window, { type: "messageChunk", text: "old" });
    dispatch(window, { type: "historyReplay", active: false });
    resetWrites();

    dispatch(window, { type: "agentStart" });
    setHeight(1600);
    dispatch(window, { type: "messageChunk", text: "new" });
    await vi.waitFor(() => {
      expect((doc.getElementById("messages") as HTMLElement).scrollTop).toBe(1600);
    });
  });
});

function messagesOf(doc: Document) {
  return doc.getElementById("messages") as HTMLElement;
}

function unpinAt(window: Window, messages: HTMLElement, top: number) {
  messages.dispatchEvent(new window.WheelEvent("wheel", { deltaY: -80, bubbles: true }));
  messages.scrollTop = top;
  messages.dispatchEvent(new window.Event("scroll"));
}

function replayTranscript(
  window: Window,
  setHeight: (height: number) => void,
  height: number,
  text: string,
) {
  dispatch(window, { type: "historyReplay", active: true });
  setHeight(height);
  dispatch(window, { type: "userMessageChunk", text });
  dispatch(window, { type: "messageChunk", text: `answer ${text}` });
  dispatch(window, { type: "historyReplay", active: false });
}

describe("history replay end follows the pin", () => {
  it("leaves the place alone when the reader has scrolled up", () => {
    const { window, doc, writes, resetWrites, setHeight } = bootWithScrollMeter();
    dispatch(window, INIT);
    replayTranscript(window, setHeight, 1200, "first");
    const messages = messagesOf(doc);
    unpinAt(window, messages, 80);
    expect(messages.classList.contains("stick-to-bottom")).toBe(false);
    resetWrites();

    replayTranscript(window, setHeight, 1800, "second");
    expect(writes()).toBe(0);
    expect(messages.scrollTop).toBe(80);
    expect(messages.classList.contains("stick-to-bottom")).toBe(false);
  });

  it("stays at the bottom so new messages are visible when the reader is pinned", () => {
    const { window, doc, setHeight } = bootWithScrollMeter();
    dispatch(window, INIT);
    replayTranscript(window, setHeight, 800, "old");
    expect(messagesOf(doc).scrollTop).toBe(800);
    expect(messagesOf(doc).classList.contains("stick-to-bottom")).toBe(true);

    replayTranscript(window, setHeight, 1600, "new");
    expect(messagesOf(doc).scrollTop).toBe(1600);
    expect(messagesOf(doc).classList.contains("stick-to-bottom")).toBe(true);
  });

  it("survives a snapshot replay then a resumeSession replay", () => {
    const { window, doc, setHeight } = bootWithScrollMeter();
    dispatch(window, INIT);
    doc.body.classList.add("identity-restoring");
    replayTranscript(window, setHeight, 1200, "snapshot");
    const messages = messagesOf(doc);
    // Cache restore is programmatic: it establishes a place without unpinning.
    messages.scrollTop = 90;

    // resumeSession rebuilds the same conversation: clear + a second replay.
    dispatch(window, { type: "clearMessages" });
    replayTranscript(window, setHeight, 2000, "resume");
    expect(messages.scrollTop).toBe(90);
  });

  it("lands a fresh open with no established pin at the bottom", () => {
    const { window, doc, setHeight } = bootWithScrollMeter();
    dispatch(window, INIT);
    dispatch(window, { type: "clearMessages" });
    expect(messagesOf(doc).classList.contains("stick-to-bottom")).toBe(true);

    replayTranscript(window, setHeight, 1400, "fresh");
    expect(messagesOf(doc).scrollTop).toBe(1400);
    expect(messagesOf(doc).classList.contains("stick-to-bottom")).toBe(true);
  });
});

describe("idle history handover", () => {
  it.each(["reading", "bottom", "failed", "empty"])("keeps the transcript and draft while %s", async mode => {
    // The usual suite needs only happy-dom. Also run these frames against jsdom
    // with an isolated install, without adding it to the extension's dependencies.
    const jsdom = process.env.TEST_JSDOM === "1" && new (createRequire(import.meta.url)("jsdom").JSDOM)("", {
      url: "https://localhost/", runScripts: "outside-only", pretendToBeVisual: true,
    });
    const observers: MutationObserver[] = [];
    const errors: Error[] = [];
    if (jsdom) {
      jsdom.window.CSS = { escape: String };
      jsdom.window.addEventListener("error", (e: ErrorEvent) => errors.push(e.error));
      jsdom.window.MutationObserver = class extends jsdom.window.MutationObserver {
        constructor(fn: MutationCallback) { super(fn); observers.push(this); }
      };
      jsdom.window.matchMedia = () => ({ matches: false, addEventListener() {} });
      jsdom.window.HTMLElement.prototype.scrollIntoView = () => {};
    }
    const { window, doc } = bootWebview({ window: jsdom ? jsdom.window : undefined });
    try {
      const chat = doc.getElementById("messages")!;
      const input = doc.querySelector("textarea")!;
      let height = 900;
      Object.defineProperties(chat, {
        scrollHeight: { get: () => height }, clientHeight: { value: 250 },
      });
      const opening = [
        { type: "userMessage", text: "prompt", forkBefore: "old" },
        { type: "messageChunk", text: "kept answer", forkPoint: "old" },
        { type: "agentEnd" },
      ];
      const next = (type: string, fields = {}) => dispatch(window, { type, ...fields });
      dispatch(window, INIT);
      next("sessionName", { sessionId: "previous", name: "Previous" });
      next("userMessage", { text: "other chat" });
      next("sessionOpening", { sessionId: "chat" });
      next("clearMessages", { preview: { sessionId: "chat", messages: opening } });
      const check = () => {
        expect(chat.querySelectorAll(".msg.user")).toHaveLength(1);
        expect(chat.querySelectorAll(".msg.agent")).toHaveLength(1);
        expect(chat.textContent).toContain("kept answer");
        expect(chat.textContent).not.toMatch(/other chat|fresh answer/);
        expect(chat.querySelector(".msg-edit-btn,.msg-rewind-btn,.msg-fork-btn")).toBeNull();
        expect(doc.getElementById("welcome")!.hidden).toBe(true);
      };
      check();
      next("setBusy", { value: true, locked: true });
      await new Promise(resolve => window.requestAnimationFrame(resolve));
      check();
      input.value = "draft";
      input.dispatchEvent(new window.Event("input", { bubbles: true }));
      next("planHistoryQueue", { plans: [] });
      next("historyReplay", { active: true });
      check();
      if (mode === "reading") {
        chat.dispatchEvent(new window.WheelEvent("wheel", { deltaY: -120 }));
        chat.scrollTop = 264;
        chat.dispatchEvent(new window.Event("scroll"));
      }
      if (mode !== "empty") {
        next("userMessageChunk", { text: "prompt" });
        check();
        next("messageChunk", { text: "fresh answer" });
        check();
      }
      next("session", { sessionId: "chat", provider: "grok", models: [] });
      await new Promise(resolve => window.requestAnimationFrame(resolve));
      check();
      height = 1200;
      next("historyReplay", { active: false, failed: mode === "failed" });
      if (mode === "failed") {
        next("setBusy", { value: false });
        next("error", { text: "Load failed" });
        check();
        expect(chat.textContent).toContain("Load failed");
        next("onboarding", { state: "missing-cli", provider: "grok" });
        expect(chat.querySelector("#welcome-onboarding")?.parentElement).toBe(chat);
        expect(chat.textContent).toContain("kept answer");
        next("clearMessages");
        expect(doc.querySelector("#welcome #welcome-onboarding")).not.toBeNull();
      } else if (mode === "empty") {
        expect(chat.querySelector(".msg")).toBeNull();
        expect(doc.getElementById("welcome")!.hidden).toBe(false);
      } else {
        expect(chat.querySelectorAll(".msg.user")).toHaveLength(1);
        expect(chat.querySelectorAll(".msg.agent")).toHaveLength(1);
        expect(chat.textContent).toContain("fresh answer");
        expect(chat.textContent).not.toContain("kept answer");
        next("sessionName", { sessionId: "chat", name: "Chat", hasHistory: true });
        next("setBusy", { value: false });
        expect(chat.scrollTop).toBe(mode === "reading" ? 264 : height);
      }
      expect(input.value).toBe("draft");
      expect(errors).toEqual([]);
    } finally {
      for (const observer of observers) observer.disconnect();
      if (jsdom) jsdom.window.close();
      else await window.happyDOM.close();
    }
  });
});
