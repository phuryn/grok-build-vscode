import { afterEach, expect, it } from "vitest";
import { bootWebview, click, dispatch, type Harness } from "./webview-harness";
import { parseRemoteWebviewMsg } from "../src/remote-frames";
import { parseWebviewMsg } from "../src/desktop/webview-msg-validate";

const views: Harness[] = [];
afterEach(() => { for (const view of views.splice(0)) view.window.close(); });

function open(remote: boolean, advertised = true, queueSubmit = true) {
  const view = bootWebview({ remote, ready: false, beforeScripts(win) {
    (win as any).afkpilotHostLink = { reachable: true, phase: "up", since: Date.now(), restored: true, connection: 1 };
  } });
  views.push(view);
  const post = (message: object) => dispatch(view.window, message as any);
  post({ type: "initialState", steerByDefault: true, capabilities: {
    queueSendChips: true, remoteSteering: true, ...(queueSubmit ? { queueSubmit: true } : {}),
  } });
  post({ type: "providerState", providers: [{ id: "deepseek", connected: true }] });
  post({ type: "session", sessionId: "current", provider: "deepseek", models: [] });
  post({ type: "sessions", activeId: "current", entries: [], offset: 0, total: 0, query: "" });
  post({ type: "steeringState", supported: false, provider: "deepseek" });
  post({ type: "agentStart" });
  const queued = [
    { id: "first-contribution", text: "First", admitted: true },
    { id: "next-contribution", text: "Correction", admitted: true, chips: [{ id: "file-1", path: "/work/a.txt", relPath: "a.txt" }] },
    { id: "last-contribution", text: "Last", admitted: true },
  ];
  const snapshot = { type: "queuedSends", queueId: "deepseek-queue-revision", items: queued.map(item => item.text),
    queued, ...(advertised ? { stopAndSend: true } : {}) };
  post(snapshot);
  const enter = (text: string) => {
    const input = view.doc.getElementById("input") as HTMLTextAreaElement;
    input.value = text;
    input.dispatchEvent(new view.window.Event("input", { bubbles: true }));
    input.dispatchEvent(new view.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  };
  return { view, post, enter, snapshot };
}

it.each([false, true])("offers a separate Stop and send on each queued DeepSeek message and Enter still queues (remote=%s)", remote => {
  const { view, post, enter, snapshot } = open(remote);
  expect(view.doc.querySelector(".queued-steer")).toBeNull();
  const rows = [...view.doc.querySelectorAll(".msg.queued")];
  expect(rows.map(row => row.querySelector(".queued-text")?.textContent)).toEqual(["First", "Correction", "Last"]);
  const button = rows[1].querySelector(".queued-stop-send")!;
  expect(button.textContent).toBe("Stop and send");
  expect(rows[1].textContent).toContain("a.txt");
  if (remote) {
    for (const type of ["pointerdown", "pointerup"]) {
      button.dispatchEvent(new view.window.PointerEvent(type, { bubbles: true, cancelable: true, pointerType: "touch", pointerId: 1 }));
    }
  }
  click(view.window, button);
  const action = { type: "stopAndSendQueued", queueRevision: "deepseek-queue-revision", contributionId: "next-contribution" };
  expect(view.posted.filter(message => message.type === action.type)).toEqual([action]);
  expect(parseRemoteWebviewMsg(action)).toEqual(action);
  expect(parseWebviewMsg(action)).toEqual(action);
  expect(view.posted.some(msg => msg.type === "cancel" || msg.type === "send")).toBe(false);
  expect(view.doc.querySelectorAll(".msg.queued")).toHaveLength(3);
  view.posted.length = 0;
  enter("Fourth");
  expect(view.posted).toContainEqual(expect.objectContaining({ type: remote ? "queueSubmit" : "queueSend", text: "Fourth" }));
  expect(view.posted.some(msg => msg.steerNow || ["steerSend", "steerQueued", "stopAndSendQueued", "cancel"].includes(msg.type))).toBe(false);
  post({ ...snapshot, paused: true, stopAndSendPending: "stopping", stopAndSendId: "next-contribution" });
  expect(view.doc.querySelector(".queued-stop-send")).toBeNull();
  expect(view.doc.querySelector<HTMLButtonElement>(".queued-remove")?.disabled).toBe(true);
  // The chosen message is the row that says Stopping; the others stay queued.
  const tags = () => [...view.doc.querySelectorAll(".msg.queued")].map(row =>
    [row.querySelector(".queued-text")?.textContent, row.querySelector(".queued-tag")?.textContent]);
  expect(tags()).toEqual([["First", "Queued"], ["Correction", "Stopping…"], ["Last", "Queued"]]);
  expect([...view.doc.querySelectorAll<HTMLButtonElement>(".queued-remove")].every(b => b.disabled)).toBe(true);
  post({ ...snapshot, stopAndSendPending: "sending", stopAndSendId: "next-contribution" });
  expect(tags()).toEqual([["First", "Queued"], ["Correction", "Sending…"], ["Last", "Queued"]]);
  expect(view.doc.querySelector(".queued-stop-send")).toBeNull();
});

it.each([[false, true], [true, false]])("hides Stop and send on a phone without both host features (advertised=%s, queueSubmit=%s)", (advertised, queueSubmit) => {
  const { view, enter } = open(true, advertised, queueSubmit);
  expect(view.doc.querySelector(".queued-stop-send")).toBeNull();
  expect(view.doc.querySelector(".queued-steer")).toBeNull();
  enter("Still queue");
  expect(view.posted).toContainEqual(expect.objectContaining({ type: queueSubmit ? "queueSubmit" : "queueSend", text: "Still queue" }));
  expect(view.posted.some(msg => msg.steerNow || msg.type === "cancel" || msg.type === "stopAndSendQueued")).toBe(false);
});

it("keeps a failed replacement marked unconfirmed and the queue editable", () => {
  const { view, post, snapshot } = open(true);
  post({ type: "agentEnd", stopped: true });
  post({ ...snapshot, stopAndSendPending: "sending", stopAndSendId: "next-contribution" });
  post({ type: "userMessage", text: "Correction", stopAndSend: true });
  post({ type: "agentStart" });
  expect(view.doc.querySelector(".msg.user:not(.queued) .queued-reason")?.textContent).toBe("Sending…");
  expect(view.doc.querySelector(".queued-text")?.textContent).not.toContain("Correction");
  post({ type: "agentError", text: "Could not send" });
  post({ ...snapshot, paused: true, stopAndSendError: "Couldn't confirm the new message. Check the conversation before sending again." });
  expect(view.doc.querySelector(".msg.user:not(.queued) .queued-reason")?.textContent).toBe("Delivery unconfirmed");
  expect(view.doc.querySelector(".msg.queued .queued-reason")?.textContent).toContain("Couldn't confirm");
  expect(view.doc.querySelector(".msg.queued .queued-text")?.textContent).toContain("Correction");
  click(view.window, view.doc.querySelector(".queued-text")!);
  expect(view.posted).toContainEqual({ type: "clearQueuedSends", queueId: "deepseek-queue-revision", restore: true });
  expect((view.doc.getElementById("input") as HTMLTextAreaElement).value).toContain("Correction");
});

it("clears the provisional delivery status after confirmation and preserves the other rows", () => {
  const { view, post, snapshot } = open(false);
  post({ type: "agentEnd", stopped: true });
  post({ ...snapshot, stopAndSendPending: "sending", stopAndSendId: "next-contribution" });
  expect([...view.doc.querySelectorAll(".queued-text")].map(row => row.textContent)).toContain("Correction");
  post({ type: "userMessage", text: "Correction", stopAndSend: true });
  post({ type: "agentStart" });
  expect(view.doc.querySelector(".queued-text")?.textContent).not.toContain("Correction");
  post({ type: "agentEnd", stopAndSendConfirmed: true, deepseekSubagentsSettled: true });
  const queued = snapshot.queued.filter(item => item.id !== "next-contribution");
  post({ ...snapshot, queued, items: queued.map(item => item.text) });
  expect(view.doc.querySelector(".msg.user:not(.queued) .queued-reason")).toBeNull();
  expect(view.doc.querySelector(".msg.user[data-steer]")).toBeNull();
  expect([...view.doc.querySelectorAll(".queued-text")].map(row => row.textContent)).toEqual(["First", "Last"]);
});

it("clears only the displayed contribution and rejects extra wire fields", () => {
  const { view } = open(true);
  const row = view.doc.querySelectorAll(".msg.queued")[1];
  click(view.window, row.querySelector(".queued-text")!);
  const action = { type: "clearQueuedContribution", queueRevision: "deepseek-queue-revision", contributionId: "next-contribution", restore: true };
  expect(view.posted).toContainEqual(action);
  expect(parseRemoteWebviewMsg(action)).toEqual(action);
  expect(parseRemoteWebviewMsg({ type: "stopAndSendQueued", queueRevision: "deepseek-queue-revision", contributionId: "next-contribution", text: "stray" })).toBeNull();
  expect((view.doc.getElementById("input") as HTMLTextAreaElement).value).toBe("Correction");
  expect(view.doc.querySelector(".queued-msgs")?.textContent).not.toContain("Correction");
});
