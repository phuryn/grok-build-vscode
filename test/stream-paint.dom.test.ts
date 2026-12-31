import { expect, it } from "vitest";
import { bootWebview, dispatch } from "./webview-harness";

function stream() {
  const h = bootWebview();
  const frame = (msg: { type: string; [key: string]: unknown }) => dispatch(h.window, msg);
  frame({ type: "session", sessionId: "s1", provider: "claude", models: [] });
  frame({ type: "userMessage", text: "hi", chips: [] });
  frame({ type: "agentStart" });
  return { ...h, frame,
    chunk: (text: string) => frame({ type: "messageChunk", text }),
    shown: () => [...h.doc.querySelectorAll(".msg.agent .body")].map(el => el.textContent!.trim()),
    wait: (ms: number) => new Promise(resolve => setTimeout(resolve, ms)) };
}

it("draws the first words at once and the following ones together", async () => {
  const h = stream();
  try {
    h.chunk("one");
    await h.wait(30);
    expect(h.shown()).toEqual(["one"]);
    h.chunk(" two");
    h.chunk(" three");
    await h.wait(20);
    expect(h.shown()).toEqual(["one"]);
    await h.wait(180);
    expect(h.shown()).toEqual(["one two three"]);
  } finally { await h.window.happyDOM.close(); }
});

it.each([
  ["the answer ends", (h: ReturnType<typeof stream>) => h.frame({ type: "agentEnd" })],
  ["a tool starts", (h: ReturnType<typeof stream>) => h.frame({ type: "toolCall", call: { toolCallId: "t1", title: "Read a.ts", kind: "read", status: "in_progress" } })],
])("keeps the last words when %s before they are drawn", async (_name, act) => {
  const h = stream();
  try {
    h.chunk("one");
    await h.wait(30);
    h.chunk(" two");
    act(h);
    await h.wait(200);
    expect(h.shown()[0]).toBe("one two");
  } finally { await h.window.happyDOM.close(); }
});

it("keeps a late reply's last words when the reader sends the next message", async () => {
  const h = stream();
  try {
    h.frame({ type: "agentEnd" });
    h.frame({ type: "setBusy", value: false });
    // An agent can still write after its turn ended.
    h.chunk("one");
    await h.wait(30);
    h.chunk(" two");
    const input = h.doc.querySelector<HTMLTextAreaElement>("#input")!;
    input.value = "next";
    input.dispatchEvent(new h.window.Event("input", { bubbles: true }));
    input.dispatchEvent(new h.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(h.posted).toContainEqual(expect.objectContaining({ type: "send", text: "next" }));
    await h.wait(200);
    expect(h.shown()[0]).toBe("one two");
  } finally { await h.window.happyDOM.close(); }
});
