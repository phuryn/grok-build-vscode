import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { effortHost } from "./effort-harness";
import { makeExplicitChip, makeImageChip } from '../src/chips';
import { beginTurn, Session } from '../src/session';
import { parseRemoteWebviewMsg } from '../src/remote-frames';
import { parseWebviewMsg } from '../src/desktop/webview-msg-validate';
import { replayHost } from './sidebar-replay-harness';
import { bootWebview, dispatch, type Harness } from './webview-harness';

const views: Harness[] = [];
afterEach(() => {
  for (const v of views.splice(0)) v.window.close();
});

function tap(view: Harness, item: Element) {
  const w: any = view.window;
  const P = w.PointerEvent || w.MouseEvent;
  for (const name of ["pointerdown", "pointerup"]) {
    item.dispatchEvent(new P(name, { bubbles: true, cancelable: true, pointerType: "touch", pointerId: 1, isPrimary: true }));
  }
  item.dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true }));
}

function surface(name: string) {
  const remote = name === "phone";
  const v = bootWebview({
    remote, vscode: name === "vscode", ready: false, beforeScripts: w => {
      if (name === "vscode") return;
      const rail = w.document.createElement("aside");
      rail.id = "projects-rail";
      rail.innerHTML = '<div id="rail-scroll"></div><div class="rail-foot"></div>';
      w.document.body.appendChild(rail);
    }
  });
  views.push(v);
  const post = (frame: any) => dispatch(v.window, frame);
  post({ type: "initialState", cwd: "/demo", steerByDefault: false, capabilities: { remoteSteering: true, queueSendChips: true } });
  post({ type: "session", provider: "codex", sessionId: "alpha", models: [] });
  post({ type: "agentStart" });
  post({ type: "setBusy", value: true, locked: false });
  const queue = (text: string) => post({ type: "queuedSends", items: text ? [text] : [], queued: text ? [{ text }] : [] });
  const input = v.doc.getElementById("input") as HTMLTextAreaElement;
  const remove = () => v.doc.querySelector('.msg.queued [title="Remove from queue"],.msg.queued [aria-label="Remove from queue"]')!;
  const undo = () => [...v.doc.querySelectorAll('button,[role="button"]')].find(el =>
    (el.textContent?.trim() === "Undo" || el.getAttribute("aria-label") === "Undo") && !el.closest("[hidden]"));
  v.posted.length = 0;
  return { v, input, queue, post, remove, undo };
}

describe.each(["vscode", "desktop", "phone"])("Queue actions on %s", name => {
  it("uses the queue text as Edit and keeps the later draft", () => {
    const { v, input, queue } = surface(name);
    queue("early");
    input.value = "later";
    input.setSelectionRange(1, 4, "backward");
    const text = v.doc.querySelector(".msg.queued .queued-text")!;
    expect(text.textContent).toBe("early");
    tap(v, text);
    expect(input.value).toBe("early\n\nlater");
    expect([input.selectionStart, input.selectionEnd, input.selectionDirection]).toEqual([8, 11, "backward"]);
    expect(v.doc.querySelector('.queued-actions [title^="Edit"]')).toBeNull();
    expect(v.posted.filter(m => m.type === "clearQueuedSends")).toHaveLength(1);
    expect(v.posted.some(m => ["send", "cancel", "steerSend"].includes(m.type))).toBe(false);
  });

  it("offers Undo for a removed block even when the host confirms removal", () => {
    const { v, queue, remove, undo } = surface(name);
    queue("early");
    expect(remove()).toBeTruthy();
    tap(v, remove());
    expect(v.posted.filter(m => m.type === "clearQueuedSends")).toHaveLength(1);
    queue("");
    expect(!!undo()).toBe(true);
    expect(v.doc.body.textContent).toContain("Removed");
    expect(v.posted.some(m => ["send", "cancel", "steerSend"].includes(m.type))).toBe(false);
  });

  it("edits attachments alone by keyboard and leaves preview buttons independent", () => {
    const { v, input, post } = surface(name);
    input.value = "draft ";
    input.setSelectionRange(2, 4);
    const chip = { id: "p", path: "/demo/img.png", relPath: "img.png", imageIndex: 1, mimeType: "image/png", previewSrc: "data:image/png;base64,AQID" };
    const queued = [{ text: "", chips: [chip] }];
    if (name === "phone") queued.push({ text: "", chips: [{ ...chip, id: "p2", imageIndex: 2 }] });
    post({ type: "queuedSends", items: queued.map(item => item.text), queued });
    tap(v, v.doc.querySelector(".msg-chip-preview")!);
    expect(v.posted.some(m => m.type === "clearQueuedSends")).toBe(false);
    const edit = v.doc.querySelector("button.queued-text")!;
    expect(edit.textContent).toBe("Edit attachments");
    edit.dispatchEvent(new v.window.KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }) as unknown as Event);
    expect(input.value).toBe("draft ");
    expect([input.selectionStart, input.selectionEnd]).toEqual([2, 4]);
    expect(v.posted.filter(m => m.type === "clearQueuedSends")).toEqual([{ type: "clearQueuedSends", restore: true }]);
  });

  it("ignores an expired or different conversation's Undo", () => {
    const { v, input, queue, post, remove, undo } = surface(name);
    const clock = vi.spyOn(v.window.Date, "now");
    try {
      queue("first");
      tap(v, remove());
      const stale = undo()!;
      clock.mockReturnValue(Date.now() + 7000);
      tap(v, stale);
      expect(undo()).toBeUndefined();
      queue("second");
      tap(v, remove());
      const moved = undo()!;
      post({ type: "sessionName", sessionId: "beta", name: "B", cwd: "/demo" });
      input.value = "only B";
      expect(undo()).toBeUndefined();
      tap(v, moved);
      expect(input.value).toBe("only B");
      expect(v.posted.filter(m => m.type === "queueSend" || m.type === "send")).toEqual([]);
    } finally { clock.mockRestore(); }
  });

  it("Steers once through a streaming reflow and a synthetic follow-up click", () => {
    const { v, post, queue } = surface(name);
    post({ type: "steeringState", provider: "codex", supported: true });
    queue("use the second example");
    const button = v.doc.querySelector(".queued-steer")!;
    const wrap = button.closest(".queued-msgs")!;
    const mutations = new v.window.MutationObserver(() => {});
    mutations.observe(wrap.parentElement! as any, { childList: true });
    const event = (type: string) => new v.window.PointerEvent(type, { bubbles: true, cancelable: true, pointerType: "touch", pointerId: 7, isPrimary: true }) as unknown as Event;
    button.dispatchEvent(event("pointerdown"));
    post({ type: "messageChunk", text: "Another line of the ongoing answer.\n" });
    post({ type: "thoughtChunk", text: "Starting another step" });
    const detached = mutations.takeRecords().some(record => Array.from(record.removedNodes).includes(wrap as any));
    mutations.disconnect();
    expect(detached).toBe(false);
    expect(wrap.nextElementSibling).toBeNull();
    button.dispatchEvent(event("pointerup"));
    button.dispatchEvent(new v.window.MouseEvent("click", { bubbles: true }) as unknown as Event);
    expect(v.posted.filter(m => m.type === "steerSend")).toEqual([{ type: "steerSend", fromQueue: true, text: "use the second example" }]);
    expect(v.posted.filter(m => m.type === "clearQueuedSends")).toHaveLength(0);
  });

  it("does not remove on the start of a touch scroll", () => {
    const { v, queue, remove } = surface(name);
    queue("please keep");
    const button = remove();
    const w: any = v.window;
    const P = w.PointerEvent || w.MouseEvent;
    for (const [type, y] of [["pointerdown", 280], ["pointermove", 180], ["pointercancel", 180]] as const) {
      button.dispatchEvent(new P(type, { pointerType: "touch", pointerId: 1, isPrimary: true, clientY: y, bubbles: true, cancelable: true }));
    }
    expect(v.posted.map(m => m.type)).not.toContain("clearQueuedSends");
  });

  it("does not put a discarded attachment in the next draft on an older host", () => {
    const { v, post, remove, input } = surface(name);
    input.value = "unrelated";
    post({ type: "queuedSends", items: ["inspect"], queued: [{ text: "inspect",
      chips: [makeImageChip("/demo/example.png", 1, "image/png")] }] });
    tap(v, remove());
    expect(v.posted.filter(m => m.type === "clearQueuedSends")).toEqual([{ type: "clearQueuedSends" }]);
    expect(input.value).toBe("unrelated");
    const button = v.doc.querySelector(".queue-undo button")!;
    expect(button.textContent).toBe("Undo text");
    tap(v, button);
    expect(input.value).toBe("inspect\n\nunrelated");
  });
});

it.each(["edit", "drained", "appended", "remove"])("waits for the bound queue owner before editing (%s)", async kind => {
  const { v, post, remove, input, undo } = surface("phone");
  const h = effortHost();
  const drain = () => { for (const msg of h.remote.splice(0)) post(msg); };
  h.sidebar.refreshImplicitChip = () => h.sidebar.postChips(h.session);
  post({ type: "session", provider: "codex", sessionId: h.sessionId, models: [] });
  post({ type: "sessionName", sessionId: h.sessionId, name: "Current", cwd: "/demo" });
  const photo = makeImageChip("/demo/photo.png", 1, "image/png");
  h.sidebar.readImageChip = vi.fn(async () => ({ index: 1, mimeType: "image/png", data: "AQID" }));
  h.session.chips = [photo];
  await h.receive({ type: "queueSend", text: "early", chips: [photo] });
  drain();
  input.value = "later";
  input.setSelectionRange(1, 4, "backward");
  if (kind === "drained") {
    h.finish();
    await h.sidebar.maybeFlushQueuedSends(h.session);
    const submit = h.remote.find(m => m.type === "submitQueuedSend")!;
    await h.receive({ type: "send", text: "early", queuedSendId: submit.id });
    expect(h.session.queuedSends).toHaveLength(0);
    expect(h.prompts).toHaveLength(1);
  } else if (kind !== "edit") await h.receive({ type: "queueSend", text: "new", chips: [] });
  tap(v, kind === "remove" ? remove() : v.doc.querySelector(".queued-text")!);
  const clear = v.posted.find(m => m.type === "clearQueuedSends")!;
  expect(clear?.queueId).toBeTruthy();
  if (kind !== "remove") expect(v.doc.querySelector(".queued-text")?.textContent).toBe("early");
  expect(input.value).toBe("later");
  await h.receive(clear);
  drain();
  expect(input.value).toBe(kind === "edit" ? "early\n\nlater" : "later");
  expect(undo()).toBeUndefined();
  expect(h.local.some(m => m.type === "restoreComposer")).toBe(false);
  expect(h.editor.some(m => m.type === "restoreComposer")).toBe(false);
  if (kind === "edit") {
    expect([input.selectionStart, input.selectionEnd, input.selectionDirection]).toEqual([8, 11, "backward"]);
    const release = v.posted.filter(m => m.type === "clearQueuedSends").at(-1)!;
    expect(release.queueId).not.toBe(clear.queueId);
    // A second copy of the original request cannot release the held block.
    await h.receive(clear);
    expect(h.session.queuedSends.map(q => q.text)).toEqual(["early"]);
    await h.receive(release);
    drain();
    expect(h.session.queuedSends).toHaveLength(0);
    expect(v.doc.querySelectorAll("#attachments .attachment")).toHaveLength(1);
    expect(input.value).toBe("early\n\nlater");
  } else if (kind !== "drained") {
    expect(h.session.queuedSends.map(q => q.text)).toEqual(["early", "new"]);
    expect(v.doc.querySelector(".queued-text")?.textContent).toBe("early\n\nnew");
  }
  expect(h.prompts).toHaveLength(kind === "drained" ? 1 : 0);
});

it("leaves Edit queued until the host can address the draft to its conversation", async () => {
  const h = effortHost();
  h.session.priming = true;
  h.session.activeSessionId = undefined;
  await h.receive({ type: "queueSend", text: "keep me" });
  const queueId = h.remote.filter(m => m.type === "queuedSends").at(-1)?.queueId;
  expect(queueId).toBeTruthy();
  await h.receive({ type: "clearQueuedSends", queueId, restore: true });
  expect(h.session.queuedSends.map(item => item.text)).toEqual(["keep me"]);
  expect(h.remote.some(m => m.type === "restoreComposer")).toBe(false);
  h.session.activeSessionId = h.sessionId;
  h.session.priming = false;
  await h.receive({ type: "clearQueuedSends", queueId, restore: true });
  expect(h.remote).toContainEqual(expect.objectContaining({ type: "queuedSends", heldFromId: queueId, items: ["keep me"] }));
});

it.each(["before", "after"])("Stop holds an append %s Edit without waiting for a phone snapshot", async when => {
  const { v, post, input } = surface("phone");
  const h = effortHost();
  const drain = () => { for (const msg of h.remote.splice(0)) post(msg); };
  h.sidebar.refreshImplicitChip = () => h.sidebar.postChips(h.session);
  h.sidebar.armCancelRecovery = vi.fn();
  post({ type: "session", provider: "codex", sessionId: h.sessionId, models: [] });
  post({ type: "sessionName", sessionId: h.sessionId, name: "Current", cwd: "/demo" });
  post({ type: "setBusy", value: true, locked: false });
  const photo = makeImageChip("/demo/photo.png", 1, "image/png");
  h.session.chips = [photo];
  await h.receive({ type: "queueSend", text: "first", chips: [photo] });
  drain();
  v.posted.length = 0;
  // Hold replies until after Stop. The desk can append before Edit reaches
  // the host, or the phone can queue another thought before Edit returns.
  tap(v, v.doc.querySelector(".queued-text")!);
  const button = v.doc.getElementById("send-btn")!;
  if (when === "before") await h.sidebar.onMessage({ type: "queueSend", text: "second" }, "local");
  else {
    input.value = "second";
    button.click();
    expect(input.value).toBe("");
  }
  button.click();
  for (const msg of v.posted.filter(m => ["clearQueuedSends", "queueSend", "cancel"].includes(m.type))) {
    await h.receive(msg);
  }
  expect(h.client.cancel).toHaveBeenCalledOnce();
  expect(h.session.queuedSends.map(q => q.text)).toEqual(["first", "second"]);
  h.finish();
  await h.sidebar.maybeFlushQueuedSends(h.session);
  expect(h.remote.some(m => m.type === "submitQueuedSend")).toBe(false);
  expect(h.prompts).toEqual([]);
  drain();
  expect(input.value).toBe("");
  expect(v.doc.querySelector(".queued-tag")?.textContent).toContain("Not sent");
  v.posted.length = 0;
  tap(v, v.doc.querySelector(".queued-text")!);
  await h.receive(v.posted.find(m => m.type === "clearQueuedSends"));
  drain();
  expect(h.session.queuedSends).toEqual([]);
  expect(h.session.queuedSendRequiresRelay).toBe(false);
  expect(input.value).toBe("first\n\nsecond");
  expect(v.doc.querySelectorAll("#attachments .attachment")).toHaveLength(1);
  expect(h.session.chips).toEqual([photo]);
  expect([...h.local, ...h.editor].some(m => m.type === "restoreComposer")).toBe(false);
});

it("keeps a pending Edit out of the composer on Stop", () => {
  const { v, post, input } = surface("phone");
  post({ type: "queuedSends", items: ["one"], queueId: "snapshot" });
  tap(v, v.doc.querySelector(".queued-text")!);
  v.doc.getElementById("send-btn")!.click();
  expect(v.posted.some(m => m.type === "cancel")).toBe(true);
  post({ type: "queuedSends", items: ["one"], heldFromId: "snapshot", queueId: "held" });
  expect(input.value).toBe("");
  expect(v.doc.querySelector(".queued-text")?.textContent).toBe("one");
  expect(v.posted.filter(m => m.type === "clearQueuedSends")).toHaveLength(1);
});

it.each(["Stop", "Edit", "Stop before first snapshot", "Stop during dispatch", "Stop with a desk queue"])(
  "keeps text and a photo after a dropped %s reply, including on reconnect", async kind => {
    const h = effortHost();
    h.sidebar.armCancelRecovery = vi.fn();
    h.sidebar.modelsForSession = () => [];
    h.sidebar.refreshImplicitChip = () => h.sidebar.postChips(h.session);
    const photo = makeImageChip("/demo/photo.png", 1, "image/png");
    h.session.chips = [photo];
    const queue = { type: "queueSend", text: "keep this", chips: [photo] };
    if (kind === "Stop with a desk queue") await h.sidebar.onMessage(queue, "local");
    else await h.receive(queue);
    const first = h.remote.find(m => m.type === "queuedSends")!;
    if (kind === "Stop during dispatch") {
      h.finish();
      await h.sidebar.maybeFlushQueuedSends(h.session);
      expect(h.session.queuedSendDispatch).toBeDefined();
    }
    const old = surface("phone");
    old.post({ type: "session", provider: "codex", sessionId: h.sessionId, models: [] });
    old.post({ type: "sessionName", sessionId: h.sessionId, name: "Current", cwd: "/demo" });
    old.post({ type: "setBusy", value: true, locked: false });
    if (kind !== "Stop before first snapshot") old.post(first);
    tap(old.v, old.v.doc.querySelector(kind === "Edit" ? ".queued-text" : "#send-btn")!);
    for (const msg of old.v.posted.filter(m => ["clearQueuedSends", "cancel"].includes(m.type))) await h.receive(msg);
    expect(h.client.cancel).toHaveBeenCalledTimes(kind === "Edit" ? 0 : 1);
    h.remote.length = 0; // Drop every reply to the first phone.
    if (kind !== "Stop during dispatch") h.finish();
    await h.sidebar.maybeFlushQueuedSends(h.session);
    const snapshot = h.sidebar.buildRemoteSnapshot("viewer") as typeof h.remote;
    expect([...h.remote, ...snapshot].some(m => m.type === "submitQueuedSend")).toBe(false);
    expect(h.prompts).toEqual([]);
    const block = snapshot.find(m => m.type === "queuedSends")!;
    expect(block.heldFromId).toBe(first.queueId);
    expect(block.items).toEqual(["keep this"]);
    expect(block.queued?.[0].chips?.[0].id).toBe(photo.id);
    const { v, input, post } = surface("phone");
    post({ type: "session", provider: "codex", sessionId: h.sessionId, models: [] });
    post({ type: "sessionName", sessionId: h.sessionId, name: "Current", cwd: "/demo" });
    post({ type: "steeringState", provider: "codex", supported: true });
    post(block);
    expect(v.doc.querySelector(".queued-steer")).toBeNull();
    expect(v.doc.querySelector(".queued-tag")?.textContent).toContain("Not sent");
    input.value = "new draft";
    tap(v, v.doc.querySelector(".queued-text")!);
    expect(input.value).toBe("keep this\n\nnew draft");
    await h.receive(v.posted.find(m => m.type === "clearQueuedSends"));
    expect(h.session.chips).toEqual([photo]);
    expect(h.session.queuedSends).toEqual([]);
    expect(h.prompts).toEqual([]);
  },
);

it("keeps a stopped block unsent through a stale Steer, Remove and Undo", async () => {
  const h = effortHost();
  h.sidebar.armCancelRecovery = vi.fn();
  await h.receive({ type: "queueSend", text: "hold this", chips: [] });
  await h.receive({ type: "cancel" });
  const held = h.remote.filter(m => m.type === "queuedSends").at(-1)!;
  expect(held.heldFromId).toBeTruthy();
  await h.receive({ type: "steerSend", fromQueue: true, text: "hold this", chips: [] });
  expect(h.session.queuedSends.map(q => q.text)).toEqual(["hold this"]);
  await h.receive({ type: "clearQueuedSends", queueId: held.queueId });
  expect(h.session.queuedSends).toHaveLength(0);
  h.finish();
  await h.receive({ type: "queueSend", text: "", chips: [], undoRemovalId: held.queueId });
  await h.sidebar.maybeFlushQueuedSends(h.session);
  expect(h.remote.filter(m => m.type === "queuedSends").at(-1)).toMatchObject({
    items: ["hold this"], heldFromId: held.heldFromId,
  });
  expect(h.remote.some(m => m.type === "submitQueuedSend" || m.type === "restoreComposer")).toBe(false);
  expect(h.prompts).toEqual([]);
});

it("does not take a late Edit into a different conversation", () => {
  const { v, post, input } = surface("phone");
  post({ type: "queuedSends", items: ["one"], queueId: "a" });
  tap(v, v.doc.querySelector(".queued-text")!);
  post({ type: "sessionName", sessionId: "beta", name: "B", cwd: "/demo" });
  input.value = "only B";
  post({ type: "queuedSends", items: ["one"], heldFromId: "a", queueId: "held" });
  tap(v, v.doc.querySelector(".queued-text")!);
  expect(input.value).toBe("only B");
  expect(v.posted.filter(m => m.type === "clearQueuedSends")).toHaveLength(1);
});

it.each(["remove", "queue", "send"])("releases a restored photo after %s", async action => {
  const h = effortHost();
  const photo = makeImageChip("/demo/example.png", 1, "image/png");
  h.sidebar.restoreComposerFor(h.session, undefined, "inspect", [photo]);
  expect(h.session.restoredChips).toHaveLength(1);
  h.sidebar.readImageChip = vi.fn(async () => ({ index: 1, mimeType: "image/png", data: "AQID" }));
  if (action === "remove") {
    const { v, post } = surface("phone");
    post({ type: "initialState", capabilities: { removeRestoredChip: true } });
    post({ type: "restoreComposer", text: "inspect", chips: [photo] });
    tap(v, v.doc.querySelector(".attachment-remove")!);
    const removal = v.posted.find(m => m.type === "removeChip");
    expect(removal).toEqual({ type: "removeChip", id: photo.id, restoredOnly: true });
    for (const parse of [parseRemoteWebviewMsg, parseWebviewMsg]) {
      expect(parse(removal)).toEqual(removal);
      expect(parse({ ...removal, restoredOnly: "yes" })).toBeNull();
    }
    const shared = makeExplicitChip("/demo/shared.ts", "shared.ts");
    h.session.chips = [shared];
    await h.receive(removal);
    expect(h.session.chips).toEqual([shared]);
  } else if (action === "queue") await h.receive({ type: "queueSend", text: "first", chips: [photo] });
  else {
    h.finish();
    await h.receive({ type: "send", text: "first", chips: [photo] });
    expect(h.prompts).toHaveLength(1);
  }
  expect(h.session.restoredChips).toHaveLength(0);
  expect(h.sidebar.composerChipsForSend(h.session, [photo])).toEqual([]);
});

it("reserves the image number of a removed contribution through Undo", async () => {
  const h = effortHost();
  const dir = await mkdtemp(join(tmpdir(), "queue-image-"));
  try {
    h.sidebar.imageStagingDir = () => dir;
    const stage = () => h.sidebar.stageImageAttachment(Buffer.from([1]), "image/png");
    await stage();
    await h.receive({ type: "queueSend", text: "first", chips: h.session.chips });
    const queueId = h.remote.filter(m => m.type === "queuedSends").at(-1)?.queueId;
    await h.receive({ type: "clearQueuedSends", queueId });
    await stage();
    await h.receive({ type: "queueSend", text: "second", chips: h.session.chips });
    await h.receive({ type: "queueSend", text: "", chips: [], undoRemovalId: queueId });
    expect(h.session.queuedSends.flatMap(item => item.chips.map(c => c.imageIndex))).toEqual([1, 2]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

it("control — removing an attachment then posting only its old id cannot recover it", async () => {
  const s = new Session();
  s.activeSessionId = "alpha"; s.status = "working"; s.provider = "codex";
  s.client = { sessionId: "alpha" } as any;
  beginTurn(s);
  const { sidebar } = replayHost(s);
  Object.assign(sidebar, { pool: new Set([s]), pendingAttach: new Set(), reportRemoteMessage: vi.fn() });
  const chip = makeExplicitChip("/demo/example.ts", "example.ts");
  s.chips = [chip];
  const send = async (m: any) => {
    const parsed = parseRemoteWebviewMsg(m);
    if (!parsed) throw Error("unrecognized remote action");
    await sidebar.onMessage(parsed, "remote", "viewer");
  };
  const again = { type: "queueSend", text: "early", chips: [chip] };
  await send(again);
  expect(s.queuedSends[0].chips.map(c => c.id)).toEqual([chip.id]);
  await send({ type: "clearQueuedSends" });
  expect(s.queuedSends.length).toBe(0);
  await send(again);
  expect(s.queuedSends[0].chips).toHaveLength(0);
});

it.each(["with text", "alone", "after completion"])("restores a removed photo %s through the bound host once", async kind => {
  const { v, post, input, remove, undo } = surface("phone");
  const h = effortHost();
  const { session, sidebar, receive, remote } = h;
  const drain = () => { for (const msg of remote.splice(0)) post(msg); };
  const action = async (button: Element, type: string) => {
    v.posted.length = 0;
    tap(v, button);
    const messages = v.posted.filter(m => m.type === type);
    expect(messages).toHaveLength(1);
    await receive(messages[0]);
    drain();
    return messages[0];
  };
  post({ type: "session", provider: "codex", sessionId: h.sessionId, models: [] });
  post({ type: "sessionName", sessionId: h.sessionId, name: "Current", cwd: "/demo" });
  sidebar.refreshImplicitChip = () => sidebar.postChips(session);
  sidebar.readImageChip = vi.fn(async () => ({ index: 1, mimeType: "image/png", data: "AQID" }));
  const photo = makeImageChip("/demo/example.png", 1, "image/png");
  const file = makeExplicitChip("/demo/later.ts", "later.ts");
  const text = kind === "alone" ? "" : "first";
  session.chips = [photo];
  await receive({ type: "queueSend", text, chips: [photo] });
  drain();
  const clear = await action(remove(), "clearQueuedSends");
  expect(session.queuedSends).toEqual([]);
  expect(session.chips).toEqual([]);
  expect(undo()).toBeTruthy();
  if (kind === "after completion") {
    h.finish();
    post({ type: "agentEnd" });
    const restore = await action(undo()!, "queueSend");
    await receive(restore);
    drain();
    expect(h.prompts).toEqual([]);
    expect(session.queuedSends).toEqual([]);
    expect(input.value).toBe(text);
    expect(v.doc.querySelectorAll("#attachments .attachment")).toHaveLength(1);
    await action(v.doc.querySelector("#send-btn")!, "send");
  } else {
    session.chips = [file];
    sidebar.postChips(session);
    drain();
    input.value = "later draft";
    await receive({ type: "queueSend", text: "added during Undo", chips: [] });
    drain();
    const restore = await action(undo()!, "queueSend");
    await receive(restore);
    await receive(clear);
    drain();
    expect(session.queuedSends).toEqual([{ text, chips: [photo] }, { text: "added during Undo", chips: [] }]);
    expect(input.value).toBe("later draft");
    expect(session.chips).toEqual([file]);
    expect(h.prompts).toEqual([]);
    h.finish();
    await sidebar.maybeFlushQueuedSends(session);
    drain();
    const echo = v.posted.filter(m => m.type === "send");
    expect(echo).toHaveLength(1);
    await receive(echo[0]);
    expect(session.chips).toEqual([file]);
    expect(h.blocksReceived[0].text).toContain("added during Undo");
    expect(h.blocksReceived[0].text).not.toContain("later.ts");
    post({ type: "agentEnd" });
    await action(v.doc.querySelector("#send-btn")!, "send");
    expect(h.blocksReceived.at(-1).text).toContain("later.ts");
    expect(h.blocksReceived.at(-1).text).toContain("later draft");
  }
  expect(h.prompts).toHaveLength(kind === "after completion" ? 1 : 2);
  expect(sidebar.readImageChip).toHaveBeenCalledTimes(1);
  expect(h.blocksReceived.filter(b => b.type === "image")).toEqual([{ type: "image", mimeType: "image/png", data: "AQID" }]);
  expect(session.queuedSends).toEqual([]);
  h.uninterrupted();
});

it("withdraws Undo after five seconds even without user interaction", () => {
  const { v, queue, remove, undo, input } = surface("phone");
  queue("expired");
  const timer = vi.spyOn(v.window, "setTimeout");
  try {
    tap(v, remove());
    const button = undo()!;
    const expire = timer.mock.calls.find(([, delay]) => delay === 5000)![0] as () => void;
    expire();
    expect(undo()).toBeUndefined();
    tap(v, button);
    expect(input.value).toBe("");
  } finally { timer.mockRestore(); }
});

it.each(["expired", "different session", "newer removal"])("rejects a stale host Undo (%s)", async reason => {
  const h = effortHost();
  const queue = async () => {
    await h.receive({ type: "queueSend", text: "same" });
    const queueId = h.remote.filter(m => m.type === "queuedSends").at(-1)?.queueId;
    expect(queueId).toBeTruthy();
    await h.receive({ type: "clearQueuedSends", queueId });
    return queueId;
  };
  const id = await queue();
  if (reason === "expired") h.session.removedQueue!.expires = Date.now() - 1;
  if (reason === "different session") h.session.activeSessionId = "other";
  if (reason === "newer removal") expect(await queue()).not.toBe(id);
  await h.receive({ type: "queueSend", text: "", chips: [], undoRemovalId: id });
  expect(h.session.queuedSends).toEqual([]);
  expect(h.remote.some(m => m.type === "restoreComposer")).toBe(false);
  expect(h.prompts).toEqual([]);
});

it("supports keyboard Steer, Remove and draft-only Undo on an older host", () => {
  const { v, queue, post, remove, undo, input } = surface("vscode");
  const key = (el: Element, key: string) => {
    (el as HTMLButtonElement).focus();
    el.dispatchEvent(new v.window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }) as unknown as Event);
  };
  post({ type: "steeringState", provider: "codex", supported: true });
  queue("one");
  key(v.doc.querySelector(".queued-steer")!, "Enter");
  expect(v.posted.filter(m => m.type === "steerSend")).toHaveLength(1);
  queue("two");
  key(remove(), " ");
  expect(v.doc.activeElement).toBe(undo());
  input.value = "draft";
  queue("");
  key(undo()!, "Enter");
  expect(input.value).toBe("two\n\ndraft");
  expect(v.posted.filter(m => ["queueSend", "send"].includes(m.type))).toHaveLength(0);
});
