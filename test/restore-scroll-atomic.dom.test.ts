import { afterEach, describe, expect, it, vi } from "vitest";
import { bootWebview, dispatch, type Harness, type Posted } from "./webview-harness";

type Position = { kind: string; anchorKey?: string; offset?: number; fallbackTop?: number };
interface Renderer {
  __grokRestoreScroll: {
    capture(): Position;
    set(next: unknown): Position;
    get(): Position & { overridden: boolean };
    apply(opts?: { keep: boolean }): { applied: boolean; kind?: string; reason?: string };
    clear(): void;
    isPinned(): boolean;
  };
  __grokRestoreCommit(frames: Posted[], opts?: { applyScroll?: boolean; keepIdentityRestoring?: boolean }): void;
}

const views: Harness[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const view of views.splice(0)) view.window.close();
});

function snapshot(turns: number, label = "chat", items: string[] = []): Posted[] {
  const messages = [];
  for (let i = 0; i < turns; i++) {
    messages.push(
      { type: "userMessage", text: label + " prompt " + i, chips: [] },
      { type: "agentStart" },
      { type: "messageChunk", text: label + " answer " + i },
      { type: "agentEnd" },
    );
  }
  return [
    { type: "clearMessages" },
    { type: "session", sessionId: "s1", provider: "grok", models: [] },
    { type: "historyReplay", active: true },
    { type: "historyBatch", messages },
    { type: "historyReplay", active: false },
    { type: "steeringState", provider: "grok", supported: true },
    { type: "chips", chips: [] },
    { type: "queuedSends", items },
    { type: "setBusy", value: true },
    { type: "sessionName", sessionId: "s1", name: "Chat", cwd: "/w" },
  ];
}

function boot(turns = 5, items: string[] = []) {
  const view = bootWebview({ remote: true });
  views.push(view);
  const { window, doc } = view;
  const { __grokRestoreScroll: scroll, __grokRestoreCommit: commit } = window as unknown as Renderer;
  const messages = doc.getElementById("messages")!;
  const rows = () => [...messages.querySelectorAll<HTMLElement>(".msg:not(.queued)")];
  const button = doc.getElementById("scroll-bottom-btn")!;
  let height = 100;
  let top = 0;
  const writes: number[] = [];
  Object.defineProperties(messages, {
    clientHeight: { get: () => 200 },
    scrollHeight: { get: () => rows().length * height + (messages.querySelector(".queued-msgs") ? 60 : 0) },
    scrollTop: {
      get: () => top,
      set: (value: number) => { writes.push(value); top = value; },
    },
  });
  function move(y: number) {
    messages.scrollTop = y;
    messages.dispatchEvent(new window.Event("scroll"));
  }
  function wheel(y: number) {
    messages.dispatchEvent(new window.WheelEvent("wheel", { deltaY: -80 }));
    move(y);
  }
  function play(frames: Posted[]) {
    for (const frame of frames) dispatch(window, frame);
  }
  function layout(rowHeight: number) {
    height = rowHeight;
    messages.getBoundingClientRect = () => new window.DOMRect(0, 40, 320, 200);
    rows().forEach((row, i) => {
      row.getBoundingClientRect = () => new window.DOMRect(0, 40 + i * height - top, 320, height);
    });
  }
  dispatch(window, { type: "initialState", cwd: "/w", capabilities: { remoteSteering: true } });
  if (turns) play(snapshot(turns, "chat", items));
  writes.length = 0;
  return { window, doc, messages, rows, scroll, commit, button, writes, move, wheel, play, layout };
}

describe("renderer restore scroll", () => {
  it.each(["commit", "replay"])("holds the full painted height through %s and follows once", (mode) => {
    const { messages, rows, scroll, commit, button, writes, play } = boot(20);
    expect(messages.scrollTop).toBe(messages.scrollHeight);
    expect(scroll.capture()).toEqual({ kind: "follow" });

    // happy-dom has no layout. Model a browser clamping the scrollport as
    // each old row leaves, even if a later write would conceal the jump.
    const heights: number[] = [];
    for (const row of rows()) {
      const remove = row.remove.bind(row);
      row.remove = () => {
        remove();
        heights.push(messages.scrollHeight);
        if (messages.scrollHeight <= messages.clientHeight) messages.scrollTop = 0;
      };
    }
    const frames = snapshot(20, "reconnected");
    if (mode === "commit") commit(frames);
    else play(frames);
    expect(heights).toHaveLength(40);
    expect(Math.min(...heights)).toBe(4000);
    expect(writes).toEqual([messages.scrollHeight]);
    expect(messages.scrollTop).toBe(messages.scrollHeight);
    expect(messages.classList.contains("stick-to-bottom")).toBe(true);
    expect(button.classList.contains("visible")).toBe(false);
    expect(scroll.get()).toEqual({ kind: "none", overridden: false });
  });

  it("keeps the first partly visible message at its offset after a reflow", () => {
    const { window, messages, scroll, commit, button, wheel, layout, rows, writes } = boot(20);
    layout(100);
    wheel(1225);
    const saved = scroll.capture();
    expect(saved).toMatchObject({ kind: "anchor", offset: -25, fallbackTop: 1225 });
    expect(saved.anchorKey).toBeTruthy();
    saved.offset = 0;
    writes.length = 0;
    commit(snapshot(20), { applyScroll: false });
    expect(writes).toEqual([]);
    layout(125);
    expect(scroll.apply({ keep: true })).toEqual({ applied: true, kind: "anchor" });
    expect(messages.scrollTop).toBe(1525);
    expect(rows()[12].getBoundingClientRect().top - messages.getBoundingClientRect().top).toBe(-25);
    messages.dispatchEvent(new window.Event("scroll"));
    expect(scroll.get().overridden).toBe(false);
    expect(messages.classList.contains("stick-to-bottom")).toBe(false);
    expect(button.classList.contains("visible")).toBe(true);
    scroll.clear();
    expect(scroll.get()).toEqual({ kind: "none", overridden: false });
  });

  it("captures offset geometry without rects and falls back when the anchor disappears", () => {
    const { messages, rows, scroll, commit, wheel } = boot();
    wheel(320);
    expect(scroll.capture()).toEqual({ kind: "anchor", fallbackTop: 320, offset: 0 });
    Object.defineProperties(rows()[3], { offsetTop: { value: 300 }, offsetHeight: { value: 100 } });
    expect(scroll.capture()).toMatchObject({ offset: -20, anchorKey: expect.any(String) });
    messages.scrollTop = 0;
    commit(snapshot(5, "different"));
    expect(messages.scrollTop).toBe(320);
    expect(scroll.isPinned()).toBe(false);
  });

  it("honors a wheel gesture through both a retained and a final apply", () => {
    const { scroll, messages, wheel, writes, commit } = boot();
    expect(scroll.capture()).toEqual({ kind: "follow" });
    wheel(360);
    writes.length = 0;
    expect(scroll.apply({ keep: true })).toEqual({ applied: false, reason: "user-override" });
    expect(scroll.get()).toEqual({ kind: "follow", overridden: true });
    commit(snapshot(5), { applyScroll: false });
    expect(scroll.apply()).toEqual({ applied: false, reason: "user-override" });
    expect(scroll.get()).toEqual({ kind: "none", overridden: false });
    expect(writes).toEqual([]);
    expect(messages.scrollTop).toBe(360);
    expect(scroll.isPinned()).toBe(false);
  });

  it("keeps a cache-supplied pin through a cold snapshot until the shell applies it", () => {
    const { scroll, messages, writes, commit } = boot(0);
    scroll.set({ kind: "anchor", fallbackTop: 320 });
    commit(snapshot(5), { applyScroll: false });
    expect(scroll.isPinned()).toBe(false);
    expect(writes).toEqual([]);
    expect(scroll.apply()).toEqual({ applied: true, kind: "anchor" });
    expect(messages.scrollTop).toBe(320);
  });

  it("restores a cached position directly, clamps it and accepts a fresh follow", () => {
    const { scroll, messages, button } = boot();
    const pointer = vi.fn();
    messages.addEventListener("pointerdown", pointer);
    const cached = { kind: "anchor", fallbackTop: 320, offset: 0 };
    expect(scroll.set(cached)).toEqual(cached);
    expect(scroll.isPinned()).toBe(false);
    expect(button.classList.contains("visible")).toBe(true);
    scroll.apply();
    expect(messages.scrollTop).toBe(320);
    expect(pointer).not.toHaveBeenCalled();
    scroll.set({ kind: "anchor", fallbackTop: 5000 });
    scroll.apply();
    expect(messages.scrollTop).toBe(messages.scrollHeight - messages.clientHeight);
    expect(scroll.set({ kind: "follow" })).toEqual({ kind: "follow" });
    expect(scroll.isPinned()).toBe(true);
    expect(button.classList.contains("visible")).toBe(false);
    for (const invalid of [null, { kind: "unknown" }, { kind: "anchor", fallbackTop: NaN }]) {
      expect(scroll.set(invalid)).toEqual({ kind: "none" });
    }
  });

  it("follows on an empty screen and defers a held replay to the shell", () => {
    const { scroll, messages, doc, play, writes } = boot(0);
    scroll.set({ kind: "anchor", fallbackTop: 90 });
    expect(scroll.capture()).toEqual({ kind: "follow" });
    doc.body.classList.add("identity-restoring");
    play(snapshot(3));
    expect(scroll.get().kind).toBe("follow");
    expect(writes).toEqual([]);
    expect(scroll.apply()).toEqual({ applied: true, kind: "follow" });
    expect(messages.scrollTop).toBe(messages.scrollHeight);
  });
});

describe("touch scroll intent", () => {
  function gesture() {
    const view = boot();
    const { window, messages } = view;
    function touch(type: string, y?: number) {
      const event = new window.Event(type);
      Object.assign(event, { touches: y === undefined ? [] : [{ clientY: y }] });
      messages.dispatchEvent(event);
    }
    return { ...view, touch };
  }

  it.each([0, 3, 7])("keeps the pin across a %ipx tap and content growth", (delta) => {
    const { touch, scroll, window, layout, move } = gesture();
    scroll.capture();
    touch("touchstart", 100);
    if (delta) touch("touchmove", 100 + delta);
    touch("touchend");
    layout(160);
    window.dispatchEvent(new window.Event("resize"));
    move(800);
    expect(scroll.isPinned()).toBe(true);
    expect(scroll.get().overridden).toBe(false);
  });

  it.each(["touchend", "touchcancel"])("latches at 8px and refreshes momentum on %s", (end) => {
    const { touch, scroll, window, messages, move } = gesture();
    const now = vi.spyOn(window.performance, "now").mockReturnValue(100);
    touch("touchstart", 100);
    touch("touchmove", 92);
    move(350);
    expect(scroll.isPinned()).toBe(false);
    now.mockReturnValue(950);
    touch(end);
    // Within the gesture threshold but outside the exact-bottom auto re-pin.
    move(messages.scrollHeight - messages.clientHeight - 5);
    expect(scroll.isPinned()).toBe(true);
    move(messages.scrollHeight - messages.clientHeight);
    expect(scroll.isPinned()).toBe(true);
  });
});

describe("atomic snapshot", () => {
  const queue = ["queued follow-up"];

  it("keeps transcript, queue and Stop painted throughout a busy replacement", () => {
    const { doc, window, messages, rows, scroll, commit, writes } = boot(1, queue);
    const send = doc.getElementById("send-btn")!;
    const icon = send.firstElementChild;
    const welcome = doc.getElementById("welcome")!;
    // happy-dom reports a null oldValue even for hidden=true -> hidden=true.
    const removeWelcomeAttribute = vi.spyOn(welcome, "removeAttribute");
    expect(send.classList.contains("stop")).toBe(true);
    expect(messages.querySelector(".queued-text")?.textContent).toBe(queue[0]);
    let visualMsgs = rows().length;
    let queued = 1;
    const observer = new window.MutationObserver(() => {});
    observer.observe(messages, { childList: true });
    for (const target of [send, doc.body]) {
      observer.observe(target, { attributes: true, attributeOldValue: true, attributeFilter: ["class"] });
    }
    scroll.capture();
    commit(snapshot(2, "fresh", queue));
    // Callbacks see the settled DOM. Replay individual records to detect
    // even a synchronous remove-before-insert or Stop -> Send -> Stop.
    const records = observer.takeRecords();
    observer.disconnect();
    expect(records.length).toBeGreaterThan(0);
    for (const record of records) {
      if (record.target === messages) {
        for (const [nodes, delta] of [[record.addedNodes, 1], [record.removedNodes, -1]] as const) {
          for (const node of nodes) {
            if (!(node instanceof window.HTMLElement)) continue;
            if (node.matches(".msg")) visualMsgs += delta;
            if (node.matches(".queued-msgs")) queued += delta;
          }
        }
        expect(visualMsgs).toBeGreaterThan(0);
        expect(queued).toBeGreaterThan(0);
      } else if (record.target === send) {
        expect(record.oldValue?.split(" ")).toContain("stop");
      } else if (record.target === doc.body) {
        expect(record.oldValue?.split(" ")).toContain("turn-busy");
      }
    }
    expect(visualMsgs).toBe(4);
    expect(queued).toBe(1);
    expect(messages.querySelectorAll(".queued-msgs")).toHaveLength(1);
    expect(messages.querySelector(".queued-text")?.textContent).toBe(queue[0]);
    expect(messages.querySelector(".queued-steer")).not.toBeNull();
    expect(messages.querySelector(".msg.user .body")?.textContent).toContain("fresh prompt 0");
    expect(messages.querySelector(".msg.agent")?.textContent).toContain("fresh answer 0");
    expect(messages.querySelector("[data-pending-clear]")).toBeNull();
    expect(removeWelcomeAttribute).not.toHaveBeenCalledWith("hidden");
    expect(welcome.hidden).toBe(true);
    expect(send.classList.contains("stop")).toBe(true);
    expect(send.firstElementChild).toBe(icon);
    expect(doc.body.classList.contains("turn-busy")).toBe(true);
    expect(writes).toEqual([messages.scrollHeight]);
    expect(messages.scrollTop).toBe(messages.scrollHeight);
  });

  it("uses the final attachment and busy lock for the send control", () => {
    const { doc, commit } = boot(1);
    const send = doc.querySelector<HTMLButtonElement>("#send-btn")!;
    const chip = { id: "file:note", path: "/w/note.txt", relPath: "note.txt" };
    commit([...snapshot(1), { type: "chips", chips: [chip] }]);
    expect(doc.querySelector("#attachments .attachment")?.textContent).toContain("note.txt");
    expect(send.classList.contains("stop")).toBe(false);
    expect(send.disabled).toBe(false);
    expect(send.title).toContain("Queue");
    commit([...snapshot(1), { type: "setBusy", value: true, locked: true }]);
    expect(doc.querySelector("#attachments .attachment")).toBeNull();
    expect(send.classList.contains("initializing")).toBe(true);
    expect(send.disabled).toBe(true);
  });

  it("retires an empty queue and synchronously reveals a confirmed empty session", () => {
    const { doc, messages, commit } = boot(1, queue);
    commit(snapshot(1, "fresh", []));
    expect(messages.querySelector(".queued-msgs")).toBeNull();
    expect(messages.querySelector(".msg.agent")).not.toBeNull();
    expect(doc.querySelector("#send-btn.stop")).not.toBeNull();
    commit([{ type: "clearMessages" }, { type: "setBusy", value: false }]);
    expect(messages.querySelector(".msg")).toBeNull();
    expect(doc.getElementById("welcome")!.hidden).toBe(false);
    expect(doc.querySelector("#send-btn.stop")).toBeNull();
    expect(doc.body.classList.contains("turn-busy")).toBe(false);
  });

  it("keeps the old transcript through an empty replay while identity is held", () => {
    const { doc, messages, commit } = boot(1, queue);
    doc.body.classList.add("identity-restoring");
    commit(snapshot(0), { keepIdentityRestoring: true });
    expect(messages.querySelector(".msg.agent")).not.toBeNull();
    expect(messages.querySelector(".queued-msgs")).not.toBeNull();
    expect(doc.getElementById("welcome")!.hidden).toBe(true);
  });

  it("ignores touch pointerdown on #messages so padding taps never bypass the 8px touch slop", () => {
    const { window, messages, scroll, move } = boot(10);
    expect(scroll.isPinned()).toBe(true);
    const touchDown = new window.Event("pointerdown", { bubbles: true });
    Object.defineProperty(touchDown, "pointerType", { value: "touch" });
    messages.dispatchEvent(touchDown);
    move(400); // keyboard-dismiss resize scroll within 750ms of tap
    expect(scroll.isPinned()).toBe(true);
    expect(messages.classList.contains("stick-to-bottom")).toBe(true);

    const mouseDown = new window.Event("pointerdown", { bubbles: true });
    Object.defineProperty(mouseDown, "pointerType", { value: "mouse" });
    messages.dispatchEvent(mouseDown);
    move(400);
    expect(scroll.isPinned()).toBe(false);
  });

  it("drains contentObserver records so { applyScroll: false } does not follow-scroll on the next frame", async () => {
    const { window, doc, messages, scroll, commit, writes } = boot(10);
    scroll.capture();
    writes.length = 0;
    doc.body.classList.add("identity-restoring");
    commit(snapshot(12, "deferred"), { applyScroll: false, keepIdentityRestoring: true });
    await Promise.resolve();
    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
    expect(writes).toEqual([]);
    doc.body.classList.remove("identity-restoring");
    expect(scroll.apply()).toEqual({ applied: true, kind: "follow" });
    expect(messages.scrollTop).toBe(messages.scrollHeight);
  });

  it("divides anchor coordinates by CSS zoom scale so font scale != 1 lands accurately", () => {
    const { window, messages, scroll, commit, wheel, rows } = boot(20);
    const zoom = 1.5;
    Object.defineProperty(messages, "offsetHeight", { configurable: true, get: () => 200 });
    const applyZoomLayout = (rowHeight: number) => {
      messages.getBoundingClientRect = () => new window.DOMRect(0, 60, 480, 200 * zoom);
      rows().forEach((row, i) => {
        row.getBoundingClientRect = () => new window.DOMRect(0, 60 + (i * rowHeight - messages.scrollTop) * zoom, 480, rowHeight * zoom);
      });
    };
    applyZoomLayout(100);
    wheel(1225);
    const saved = scroll.capture();
    expect(saved).toMatchObject({ kind: "anchor", offset: -25, fallbackTop: 1225 });
    commit(snapshot(20), { applyScroll: false });
    messages.scrollTop = 0;
    applyZoomLayout(100);
    expect(scroll.apply()).toEqual({ applied: true, kind: "anchor" });
    expect(messages.scrollTop).toBe(1225);
  });

  it("re-pins empty welcome instead of leaving Scroll to bottom stuck after an anchor restore", () => {
    const { doc, messages, scroll, commit, button, wheel } = boot(5);
    wheel(100);
    scroll.capture();
    commit([{ type: "clearMessages" }, { type: "setBusy", value: false }]);
    expect(doc.getElementById("welcome")!.hidden).toBe(false);
    expect(messages.classList.contains("stick-to-bottom")).toBe(true);
    expect(button.classList.contains("visible")).toBe(false);
  });

  it("treats clicking Scroll to bottom during restore as user override and follows newly added turns", () => {
    const { messages, scroll, commit, button, wheel } = boot(10);
    wheel(300);
    scroll.capture();
    button.click();
    commit(snapshot(15, "newer"));
    expect(scroll.isPinned()).toBe(true);
    expect(messages.scrollTop).toBe(messages.scrollHeight);
  });

  it("re-pins empty welcome even after user override or deferred keepIdentityRestoring commit", () => {
    const { doc, messages, scroll, commit, button, wheel } = boot(6);
    scroll.capture();
    wheel(200);
    doc.body.classList.add("identity-restoring");
    commit(snapshot(0), { applyScroll: false, keepIdentityRestoring: true });
    expect(doc.getElementById("welcome")!.hidden).toBe(true);
    doc.body.classList.remove("identity-restoring");
    expect(scroll.apply()).toEqual({ applied: false, reason: "empty" });
    expect(doc.getElementById("welcome")!.hidden).toBe(false);
    expect(messages.querySelector(".msg")).toBeNull();
    expect(messages.classList.contains("stick-to-bottom")).toBe(true);
    expect(button.classList.contains("visible")).toBe(false);
  });

  it("re-pins an anchor restore when the restored transcript now fits at the bottom", () => {
    const { messages, scroll, commit, button, wheel } = boot(10);
    wheel(0);
    scroll.capture();
    commit(snapshot(1, "short"), { applyScroll: false });
    expect(scroll.apply()).toEqual({ applied: true, kind: "anchor" });
    expect(messages.classList.contains("stick-to-bottom")).toBe(true);
    expect(button.classList.contains("visible")).toBe(false);
  });

  it("tracks a #messages touch drag even when a second thumb rests outside #messages", () => {
    const { window, messages, scroll, move } = boot(10);
    expect(scroll.isPinned()).toBe(true);
    const makeTouch = (type: string, opts: { touches: unknown[]; targetTouches: unknown[]; changedTouches: unknown[] }) => {
      const ev = new window.Event(type, { bubbles: true });
      Object.assign(ev, opts);
      return ev;
    };
    const outsideThumb = { identifier: 1, clientY: 820 };
    const scrollThumbStart = { identifier: 2, clientY: 500 };
    const scrollThumbDragged = { identifier: 2, clientY: 460 };
    messages.dispatchEvent(makeTouch("touchstart", {
      touches: [outsideThumb, scrollThumbStart],
      targetTouches: [scrollThumbStart],
      changedTouches: [scrollThumbStart],
    }));
    messages.dispatchEvent(makeTouch("touchmove", {
      touches: [outsideThumb, scrollThumbDragged],
      targetTouches: [scrollThumbDragged],
      changedTouches: [scrollThumbDragged],
    }));
    move(600);
    expect(scroll.isPinned()).toBe(false);
    // Lifting the scrolling thumb while outsideThumb remains down must end tracking cleanly.
    messages.dispatchEvent(makeTouch("touchend", {
      touches: [outsideThumb],
      targetTouches: [],
      changedTouches: [scrollThumbDragged],
    }));
  });

  it("recovers touch tracking after a detached streaming node drops touchend and across two-finger #messages interactions", () => {
    const { window, messages, scroll, move } = boot(10);
    const makeTouch = (type: string, opts: { touches: unknown[]; targetTouches: unknown[]; changedTouches: unknown[] }) => {
      const ev = new window.Event(type, { bubbles: true });
      Object.assign(ev, opts);
      return ev;
    };
    // Finger 0 touches a node that detaches (no touchend ever reaches #messages).
    messages.dispatchEvent(makeTouch("touchstart", {
      touches: [{ identifier: 0, clientY: 500 }],
      targetTouches: [{ identifier: 0, clientY: 500 }],
      changedTouches: [{ identifier: 0, clientY: 500 }],
    }));
    // Android reuses identifier 0 at a new Y for a stationary tap — must overwrite startY, never falsely unpin.
    messages.dispatchEvent(makeTouch("touchstart", {
      touches: [{ identifier: 0, clientY: 200 }],
      targetTouches: [{ identifier: 0, clientY: 200 }],
      changedTouches: [{ identifier: 0, clientY: 200 }],
    }));
    messages.dispatchEvent(makeTouch("touchmove", {
      touches: [{ identifier: 0, clientY: 201 }],
      targetTouches: [{ identifier: 0, clientY: 201 }],
      changedTouches: [{ identifier: 0, clientY: 201 }],
    }));
    move(400);
    expect(scroll.isPinned()).toBe(true);
    // Finger 1 starts on another bubble while finger 0 stays resting, then drags >= 8px -> unpins.
    messages.dispatchEvent(makeTouch("touchstart", {
      touches: [{ identifier: 0, clientY: 201 }, { identifier: 1, clientY: 400 }],
      targetTouches: [{ identifier: 1, clientY: 400 }],
      changedTouches: [{ identifier: 1, clientY: 400 }],
    }));
    messages.dispatchEvent(makeTouch("touchmove", {
      touches: [{ identifier: 0, clientY: 201 }, { identifier: 1, clientY: 360 }],
      targetTouches: [{ identifier: 1, clientY: 360 }],
      changedTouches: [{ identifier: 1, clientY: 360 }],
    }));
    move(600);
    expect(scroll.isPinned()).toBe(false);
  });

  it("holds restoreScroll instead of clearing it when apply() runs during a held empty clear, and flushes cold-load empty welcome synchronously", () => {
    const { doc, messages, scroll, commit, wheel } = boot(6);
    wheel(200);
    scroll.capture();
    doc.body.classList.add("identity-restoring");
    commit(snapshot(0), { applyScroll: false, keepIdentityRestoring: true });
    // Still veiled/held: apply() must preserve the saved anchor instead of re-pinning and clearing.
    expect(scroll.apply()).toEqual({ applied: false, reason: "held" });
    expect(scroll.get().kind).toBe("anchor");
    expect(scroll.isPinned()).toBe(false);
    // Once identity-restoring lifts, apply() flushes and re-pins synchronously.
    doc.body.classList.remove("identity-restoring");
    expect(scroll.apply()).toEqual({ applied: false, reason: "empty" });
    expect(doc.getElementById("welcome")!.hidden).toBe(false);
    expect(messages.classList.contains("stick-to-bottom")).toBe(true);
  });

  it("unpins when dragging on a streaming child node that detaches mid-touch", () => {
    const { window, messages, scroll, move } = boot(6);
    expect(scroll.isPinned()).toBe(true);
    const child = messages.querySelector(".msg.agent")!;
    const makeTouch = (type: string, clientY: number) => {
      const ev = new window.Event(type, { bubbles: true });
      const touch = { identifier: 7, clientY, target: child };
      Object.assign(ev, {
        touches: type === "touchend" ? [] : [touch],
        targetTouches: type === "touchend" ? [] : [touch],
        changedTouches: [touch],
      });
      return ev;
    };
    child.dispatchEvent(makeTouch("touchstart", 500));
    // Simulate flushAgent() innerHTML rewrite detaching the touched child before 8px drag.
    child.remove();
    expect(child.isConnected).toBe(false);
    // Per W3C Touch Events, touchmove/touchend fire on the detached child and do NOT bubble.
    child.dispatchEvent(makeTouch("touchmove", 460));
    move(400);
    expect(scroll.isPinned()).toBe(false);
    child.dispatchEvent(makeTouch("touchend", 460));
  });

  it("flushes cold-load empty welcome synchronously via identityRestoreHeld without clearMessages", async () => {
    const { doc, messages, scroll } = boot(0);
    doc.body.classList.add("identity-restoring");
    await Promise.resolve();
    expect(doc.getElementById("welcome")!.hidden).toBe(true);
    scroll.set({ kind: "anchor", fallbackTop: 320 });
    expect(scroll.isPinned()).toBe(false);
    expect(scroll.apply()).toEqual({ applied: false, reason: "held" });
    expect(scroll.get().kind).toBe("anchor");
    doc.body.classList.remove("identity-restoring");
    expect(scroll.apply()).toEqual({ applied: false, reason: "empty" });
    expect(doc.getElementById("welcome")!.hidden).toBe(false);
    expect(messages.classList.contains("stick-to-bottom")).toBe(true);
  });
});

it.each([true, false])("selects a single resume owner with shell ownership %s", (owned) => {
  const view = bootWebview({
    remote: true,
    beforeScripts(window) {
      if (owned) Object.assign(window, { __grokShellOwnsRestore: true });
      window.sessionStorage.setItem("grok.remote.tabSession:default", JSON.stringify({
        id: "saved", repoCwd: "/saved", cwd: "/saved",
      }));
    },
  });
  views.push(view);
  dispatch(view.window, { type: "initialState", cwd: "/other", effort: "", extVersion: "0" });
  expect(view.posted.filter(m => m.type === "selectRepo" || m.type === "resumeSession")).toEqual(owned ? [] : [
    { type: "selectRepo", cwd: "/saved" },
    { type: "resumeSession", id: "saved", cwd: "/saved" },
  ]);
});
