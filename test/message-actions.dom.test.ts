import { afterEach, describe, expect, it, vi } from "vitest";
import { bootWebview, dispatch, type Harness, type Posted } from "./webview-harness";

const opened: Harness[] = [];
afterEach(() => {
  for (const h of opened.splice(0)) h.window.happyDOM.abort();
});

function conversation(remote = false, vscode = false) {
  const copied = vi.fn(async (_text: string) => {});
  const h = bootWebview({ remote, vscode, beforeScripts(w) {
    Object.defineProperty(w.navigator, "clipboard", { value: { writeText: copied } });
  } });
  opened.push(h);
  const emit = (m: Posted) => dispatch(h.window, m);
  emit({ type: "initialState", capabilities: { remoteRewind: true } });
  emit({ type: "session", sessionId: "fixture", provider: "grok", models: [] });
  const turn = (prompt: string, reply = "Reply " + prompt) => {
    emit({ type: "userMessage", text: prompt });
    emit({ type: "agentStart" });
    emit({ type: "messageChunk", text: reply });
    emit({ type: "agentEnd" });
  };
  const tap = (target: Element, options: { move?: boolean; cancel?: boolean; long?: boolean; type?: string; afterDown?: () => void } = {}) => {
    const pointer = { bubbles: true, pointerId: 1, pointerType: options.type ?? "touch", isPrimary: true, clientX: 10, clientY: 10 };
    target.dispatchEvent(new h.window.PointerEvent("pointerdown", pointer));
    options.afterDown?.();
    if (options.move) target.dispatchEvent(new h.window.PointerEvent("pointermove", { ...pointer, clientY: 40 }));
    const clock = options.long ? vi.spyOn(h.window.performance, "now").mockReturnValue(h.window.performance.now() + 1000) : null;
    target.dispatchEvent(new h.window.PointerEvent(options.cancel ? "pointercancel" : "pointerup", pointer));
    clock?.mockRestore();
    target.dispatchEvent(new h.window.MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
  };
  const rows = (role: string) => [...h.doc.querySelectorAll<HTMLElement>(`#messages > .msg.${role} > .msg-actions`)];
  const revealed = () => h.doc.querySelector(".message-actions-revealed");
  const expectLatest = async (agentIndex: number | null, userIndex: number | null) => {
    await Promise.resolve(); // MutationObserver runs before the next paint.
    for (const [role, index] of [["agent", agentIndex], ["user", userIndex]] as const) {
      const marks = [...h.doc.querySelectorAll(`#messages > .msg.${role}.latest-actions`)];
      expect(marks).toHaveLength(index === null ? 0 : 1);
      if (index !== null) expect(marks[0]).toBe(rows(role)[index].parentElement);
    }
    expect(h.doc.querySelectorAll("#messages > .latest-actions")).toHaveLength(Number(agentIndex !== null) + Number(userIndex !== null));
  };
  return { ...h, emit, turn, tap, rows, revealed, copied, expectLatest };
}

it("does not copy or claim success when a message has no copyable source", async () => {
  const h = conversation(true);
  h.turn("First");
  const reply = h.doc.querySelector("#messages .msg.agent") as HTMLElement & { _copyText?: string };
  delete reply._copyText;
  const copy = reply.querySelector(".msg-copy-btn")!;
  h.tap(copy);
  await Promise.resolve();
  expect(h.copied).not.toHaveBeenCalled();
  expect(copy.classList.contains("copied")).toBe(false);
});

describe.each(["desk", "linked", "vscode"])("message actions on %s", surface => {
  it("uses the last settled turn footer through streaming, truncation and replay", async () => {
    const h = conversation(surface === "linked", surface === "vscode");
    h.turn("First");
    await h.expectLatest(0, 0);
    h.emit({ type: "userMessage", text: "Second" });
    h.emit({ type: "agentStart" });
    h.emit({ type: "messageChunk", text: "Working" });
    h.emit({ type: "promptComplete" });
    await h.expectLatest(0, 1);
    expect(h.rows("agent")[1].hidden).toBe(true);
    h.emit({ type: "agentEnd" });
    await h.expectLatest(1, 1);
    expect(h.rows("agent").map(row => row.hidden)).toEqual([false, false]);
    h.emit({ type: "truncateMessages", surviving: 1 });
    await h.expectLatest(0, 0);
    expect(h.rows("user")[0].querySelector<HTMLButtonElement>(".msg-edit-btn")?.hidden).toBe(false);
    h.emit({ type: "clearMessages" });
    h.emit({ type: "historyReplay", active: true });
    h.turn("Restored first");
    h.turn("Restored second");
    h.emit({ type: "historyReplay", active: false });
    await h.expectLatest(1, 1);
  });
});

it("keeps the latest marks through history prepend, Rewind and Edit", async () => {
  const h = conversation();
  (h.window as any).__grokHistoryWindow = 2;
  h.emit({ type: "historyReplay", active: true });
  for (const prompt of ["First", "Second", "Third", "Fourth"]) h.turn(prompt);
  h.emit({ type: "historyReplay", active: false });
  expect(h.rows("user")).toHaveLength(2);
  await h.expectLatest(1, 1);
  (h.window as any).__grokHistory.expandMore();
  expect(h.rows("user")).toHaveLength(4);
  await h.expectLatest(3, 3);

  h.tap(h.rows("user")[2].parentElement!.querySelector(".body")!);
  h.tap(h.rows("user")[2].querySelector(".msg-rewind-btn")!);
  expect(h.posted).toContainEqual(expect.objectContaining({ type: "rewindSession", userBubbleIndex: 2 }));
  h.emit({ type: "truncateMessages", surviving: 2 });
  await h.expectLatest(1, 1);
  h.tap(h.rows("user")[1].querySelector(".msg-edit-btn")!);
  expect(h.posted).toContainEqual(expect.objectContaining({ type: "editLastMessage", userBubbleIndex: 1 }));
  h.emit({ type: "truncateMessages", surviving: 1 });
  await h.expectLatest(0, 0);
  h.turn("Edited second");
  await h.expectLatest(1, 1);
  h.emit({ type: "truncateMessages", surviving: 0 });
  await h.expectLatest(null, null);
});

it("keeps the ordinary prompt marked through steer and uncertain steer messages", async () => {
  const h = conversation();
  h.turn("First");
  h.emit({ type: "userMessage", text: "Second" });
  h.emit({ type: "agentStart" });
  h.emit({ type: "messageChunk", text: "Working" });
  h.emit({ type: "userMessage", text: "Steer", steer: true });
  h.emit({ type: "userMessage", text: "Uncertain steer", steer: true, steerUncertain: true });
  expect(h.rows("user")[3].classList.contains("steer-uncertain-actions")).toBe(true);
  await h.expectLatest(0, 1);
  h.emit({ type: "messageChunk", text: "Finished" });
  h.emit({ type: "agentEnd" });
  await h.expectLatest(1, 1);
});

it("recomputes marks on a repainted transcript and direct footer or steer changes", async () => {
  const h = conversation(true);
  const messages = h.doc.getElementById("messages")!;
  messages.innerHTML = `
    <div class="msg user latest-actions"><div class="msg-actions"></div></div>
    <div class="msg agent latest-actions"><div class="msg-actions"></div></div>
    <div class="msg user"><div class="msg-actions"></div></div>
    <div class="msg agent"><div class="msg-actions"></div></div>
    <div class="msg user latest-actions" data-steer="1"><div class="msg-actions"></div></div>
    <div class="msg agent latest-actions"><div class="msg-actions" hidden></div></div>`;
  await h.expectLatest(1, 1);
  h.rows("agent")[2].hidden = false;
  h.rows("user")[2].parentElement!.removeAttribute("data-steer");
  await h.expectLatest(2, 2);
  h.rows("agent")[2].hidden = true;
  h.rows("user")[2].parentElement!.setAttribute("data-steer", "1");
  await h.expectLatest(1, 1);
  const footer = h.rows("agent")[1];
  const agent = footer.parentElement!;
  footer.remove();
  await h.expectLatest(0, 1);
  agent.appendChild(footer);
  await h.expectLatest(1, 1);
});

it("moves and toggles a touch reveal, while mouse and cancelled or moved touches leave it alone", () => {
  const h = conversation();
  h.turn("First"); h.turn("Second"); h.turn("Third");
  const [first, second] = h.doc.querySelectorAll("#messages > .msg.agent");
  const body = (el: Element) => el.querySelector(".body")!;
  h.tap(body(first));
  expect(h.revealed()).toBe(first);
  h.tap(body(second), { move: true });
  h.tap(body(second), { cancel: true });
  h.tap(body(second), { long: true });
  h.tap(body(second), { type: "mouse" });
  expect(h.revealed()).toBe(first);
  h.tap(body(second));
  expect(h.revealed()).toBe(second);
  h.tap(body(second));
  expect(h.revealed()).toBeNull();
  h.tap(body(first));
  h.tap(h.doc.getElementById("messages")!);
  expect(h.revealed()).toBeNull();
});

it("leaves links, code copy, images, text selection and message copy to their existing handlers", async () => {
  const h = conversation();
  h.emit({ type: "userMessage", text: "First", chips: [
    { relPath: "picture.png", imageIndex: 1, previewSrc: "data:image/png;base64,AA==" },
  ] });
  h.emit({ type: "agentStart" });
  h.emit({ type: "messageChunk", text: "A [link](https://example.test/)\n\n```js\nconst x = 1;\n```" });
  h.emit({ type: "agentEnd" });
  h.turn("Second");
  const first = h.doc.querySelector("#messages > .msg.agent")!;
  const link = first.querySelector("a")!;
  let linkClicked = false;
  link.addEventListener("click", e => {
    expect(e.defaultPrevented).toBe(false);
    linkClicked = true;
    e.preventDefault();
  });
  h.tap(link);
  expect(linkClicked).toBe(true);
  expect(h.revealed()).toBeNull();
  h.tap(h.doc.querySelector(".msg-chip-preview img")!);
  expect(h.revealed()).toBeNull();
  expect(h.doc.querySelector(".image-preview-overlay")).toBeTruthy();
  h.tap(h.doc.querySelector(".image-preview-close")!);
  h.tap(first.querySelector(".code-copy-btn")!);
  expect(h.copied).toHaveBeenLastCalledWith("const x = 1;\n");
  expect(h.revealed()).toBeNull();
  const selection = h.window.getSelection()!;
  selection.selectAllChildren(first.querySelector(".body")! as any);
  h.tap(first.querySelector(".body")!, { afterDown: () => selection.removeAllRanges() });
  expect(h.revealed()).toBeNull();
  h.tap(first.querySelector(".body")!, { afterDown: () => selection.selectAllChildren(first.querySelector(".body")! as any) });
  expect(h.revealed()).toBeNull();
  h.tap(first.querySelector(".body")!);
  expect(h.revealed()).toBeNull();
  selection.removeAllRanges();
  h.tap(first.querySelector(".body")!);
  expect(h.revealed()).toBe(first);
  h.tap(first.querySelector(".msg-copy-btn")!);
  expect(h.copied).toHaveBeenLastCalledWith(expect.stringContaining("A [link]"));
  expect(h.revealed()).toBe(first);
  const copy = first.querySelector<HTMLButtonElement>(".msg-copy-btn")!;
  copy.focus();
  expect(h.doc.activeElement).toBe(copy);
  expect(first.querySelector(".msg-actions")?.contains(h.doc.activeElement)).toBe(true);
  h.tap(h.doc.getElementById("messages")!);
  expect(h.revealed()).toBeNull();
  expect(h.doc.activeElement).not.toBe(copy);
});
