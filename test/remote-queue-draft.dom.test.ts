import { afterEach, expect, it, vi } from "vitest";
import { queueDeliveryHost } from "./remote-queue-fixture";
import { bootWebview, click, dispatch, press, type Harness } from "./webview-harness";

const views: Harness[] = [];
afterEach(() => { for (const view of views.splice(0)) view.window.close(); });

function phone(queueSubmit = true) {
  const view = bootWebview({ remote: true, ready: false, beforeScripts(win) {
    (win as any).afkpilotHostLink = { reachable: true, phase: "up", since: Date.now(), restored: true, connection: 1 };
  } });
  views.push(view);
  const post = (msg: object) => dispatch(view.window, msg as any);
  post({ type: "initialState", capabilities: { queueSendChips: true, remoteSteering: true,
    ...(queueSubmit ? { queueSubmit: true } : {}) } });
  post({ type: "session", sessionId: "current", provider: "codex", models: [] });
  post({ type: "sessions", activeId: "current", entries: [], offset: 0, total: 0, query: "" });
  post({ type: "steeringState", supported: true, provider: "codex" });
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
