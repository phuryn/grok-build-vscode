import { afterEach, expect, it, vi } from "vitest";
import { bootWebview, click, dispatch, type Harness } from "./webview-harness";

let view: Harness;
afterEach(() => {
  view?.window.close();
  vi.restoreAllMocks();
});

function stream() {
  const { window, doc } = view = bootWebview();
  const send = async (text: string) => {
    dispatch(window, { type: "messageChunk", text });
    // Later text is drawn on the frame after at most 100 ms.
    await new Promise<void>(resolve => window.setTimeout(() => window.requestAnimationFrame(() => resolve()), 100));
    return doc.querySelector(".msg.agent .body")!;
  };
  return { send, doc, window };
}

it("keeps unchanged text and formatting nodes as a reply grows", async () => {
  const { send } = stream();
  const body = await send("First **word**\n\nSecond");
  const first = body.firstChild;
  const bold = body.querySelector("strong");
  const last = body.lastChild;
  await send(" sentence");
  expect(body.firstChild === first).toBe(true);
  expect(body.querySelector("strong") === bold).toBe(true);
  expect(body.lastChild === last).toBe(true);
  expect(body.textContent).toContain("Second sentence");
});

it("replaces text reinterpreted by a closing delimiter and retains the preceding link", async () => {
  const { send } = stream();
  const body = await send("[site](https://example.com)\n\n**bold");
  const link = body.querySelector("a");
  await send("**");
  expect(body.querySelector("strong")?.textContent).toBe("bold");
  expect(link).not.toBeNull();
  expect(body.querySelector("a") === link).toBe(true);
});

it("copies the complete original reply from an old turn, including the rewritten tail", async () => {
  const { send, window } = stream();
  const writeText = vi.fn(async () => {});
  Object.defineProperty(window.navigator, "clipboard", { value: { writeText } });
  const body = await send("Start\n\n**bold");
  await send("** and [link](https://example.com)");
  dispatch(window, { type: "agentEnd" });
  dispatch(window, { type: "userMessage", text: "Next prompt" });
  await send("Next answer");
  click(window, body.closest(".msg")!.querySelector(".msg-copy-btn")!);
  expect(writeText).toHaveBeenCalledWith("Start\n\n**bold** and [link](https://example.com)");
});

it("uses the phone page's preloaded renderer without requesting a script", () => {
  const { doc, window } = view = bootWebview({ remote: true, beforeScripts(w) {
    (w as any).MathJax = { tex2svg: () => ({ outerHTML: "<svg class='phone-math'></svg>" }) };
  } });
  dispatch(window, { type: "messageChunk", text: "$$x$$" });
  dispatch(window, { type: "agentEnd" });
  expect(doc.querySelector(".phone-math")).not.toBeNull();
  expect(doc.head.querySelector("script[src]")).toBeNull();
});

it("only measures the first prompt for button availability", () => {
  const { window, doc } = view = bootWebview();
  for (let i = 0; i < 10; i++) dispatch(window, { type: "userMessage", text: "prompt " + i });
  const prompts = [...doc.querySelectorAll(".msg.user")];
  const last = vi.spyOn(prompts[9], "getBoundingClientRect");
  dispatch(window, { type: "promptNav", value: true });
  expect(last).not.toHaveBeenCalled();
});

it("leaves a working row in place for more text but still yields to a permission", () => {
  const { window, doc } = view = bootWebview();
  dispatch(window, { type: "agentStart" });
  dispatch(window, { type: "messageChunk", text: "First" });
  const row = doc.querySelector(".turn-working");
  expect(row).not.toBeNull();
  const queries = vi.spyOn(doc.getElementById("messages")!, "querySelectorAll");
  dispatch(window, { type: "messageChunk", text: " second" });
  expect(queries.mock.calls.some(([s]) => s.includes(".card.permission"))).toBe(false);
  expect(doc.querySelector(".turn-working") === row).toBe(true);
  dispatch(window, { type: "permissionRequest", req: {
    id: 9, toolCall: { toolCallId: "run", kind: "execute", title: "Test" },
    options: [{ optionId: "allow", kind: "allow_once", name: "Allow once" }],
  } });
  dispatch(window, { type: "messageChunk", text: " third" });
  expect(doc.querySelector(".turn-working")).toBeNull();
});

it("requests each local renderer once on demand and upgrades existing formulae", async () => {
  const { doc, window } = view = bootWebview({ beforeScripts(w) {
    const script = w.document.createElement("script");
    script.dataset.mathjax = "/math.js";
    script.dataset.mermaid = "/diagram.js";
    script.nonce = "test-nonce";
    Object.defineProperty(w.document, "currentScript", { value: script });
  } });
  const reply = (text: string) => {
    dispatch(window, { type: "messageChunk", text });
    dispatch(window, { type: "agentEnd" });
  };
  reply("plain");
  expect(doc.head.querySelector("script[src]")).toBeNull();
  reply("$$x$$\n\n$$y$$");
  expect(doc.head.querySelectorAll("script[src='/math.js']")).toHaveLength(1);
  expect(doc.head.querySelector("script[src='/diagram.js']")).toBeNull();
  const math = doc.head.querySelector<HTMLScriptElement>("script[src='/math.js']")!;
  expect(math.nonce).toBe("test-nonce");
  (window as any).MathJax = { tex2svg: () => ({ outerHTML: "<svg class='equation'></svg>" }) };
  math.dispatchEvent(new window.Event("load") as unknown as Event);
  await Promise.resolve();
  expect(doc.querySelectorAll(".equation")).toHaveLength(2);
  reply("```mermaid\ngraph TD\nA-->B\n```");
  reply("```mermaid\ngraph TD\nC-->D\n```");
  expect(doc.head.querySelectorAll("script[src='/diagram.js']")).toHaveLength(1);
  expect(doc.querySelector(".mermaid-src")?.textContent).toContain("A-->B");
});
