import { afterEach, expect, it } from "vitest";
import { bootWebview, dispatch, type Harness } from "./webview-harness";

let view: Harness;
afterEach(() => view.window.close());
function chat(provider = "claude", cwd = "C:\\shop") {
  view = bootWebview();
  const post = (frame: any) => dispatch(view.window, frame);
  post({ type: "initialState", cwd, steerByDefault: true });
  post({ type: "session", provider, sessionId: "demo", models: [] });
  return { post, doc: view.doc };
}
const edit = (toolCallId: string, status: string, path = "C:\\shop\\src\\cart.js") => ({
  toolCallId, kind: "edit", status, title: "Edit " + path,
  content: [{ type: "diff", path, oldText: "", newText: "// Total" }],
});
const permission = {
  id: 1, toolCall: edit("a", "pending"),
  options: [{ name: "Yes", optionId: "yes", kind: "allow_once" }, { name: "No", optionId: "no", kind: "reject_once" }],
};

it.each([
  ["claude", "permissionRequest", permission, "permissionResolved"],
  ["codex", "permissionRequest", { ...permission, plan: "Add a test." }, "permissionResolved"],
  ["grok", "exitPlanRequest", { id: 1, plan: "Add a test." }, "planResolved"],
  ["codex", "questionRequest", { id: 1, questions: [{ question: "Which?", options: [{ label: "A" }] }] }, "questionResolved"],
] as const)("explains a direct steer during %s %s without answering", (agent, type, req, resolved) => {
  const { post, doc } = chat(agent);
  post({ type: "agentStart" });
  post({ type, req });
  post({ type: "userMessage", text: "Use TOTAL", steer: true });
  expect(doc.querySelector(".msg.user")?.textContent).toContain("Use TOTAL");
  expect(doc.querySelector(".card:not(.resolved) .card-attention")?.textContent).toMatch(/read.*after you answer/i);
  expect(view.posted.filter(m => /Answer$/.test(m.type))).toEqual([]);
  post({ type: resolved, requestId: 1, outcome: "closed", verdict: "cancelled" });
  expect(doc.querySelector(".card:not(.resolved) .card-attention")).toBeNull();
});

it("uses the chat folder even if the host opened its parent, including quoted paths", () => {
  const { post, doc } = chat("grok", "/work");
  post({ type: "sessionName", sessionId: "demo", name: "Shop", cwd: "/work/shop" });
  const call = { ...edit("a", "pending", "/work/shop/cart.js"), title: "Edit `/work/shop/cart.js`" };
  post({ type: "toolCall", call });
  post({ type: "permissionRequest", req: { ...permission, toolCall: call } });
  const title = doc.querySelector<HTMLElement>(".permission .card-title")!;
  expect(title.textContent).toBe("Edit `cart.js`");
  expect(title.title).toBe(call.title);
  expect(doc.querySelector(".card-subtitle")?.textContent).toBe("cart.js — 1 → 1 lines");
  post({ type: "permissionResolved", requestId: 1, optionId: "yes" });
  expect(doc.querySelector<HTMLElement>(".perm-resolved-what")?.title).toBe(call.title);
});

it.each([false, true])("counts only applied edits, including status-only updates (replay %s)", replay => {
  const { post, doc } = chat();
  if (replay) post({ type: "historyReplay", active: true });
  post({ type: "agentStart" });
  post({ type: "toolCall", call: edit("a", "pending") });
  post({ type: "permissionRequest", req: permission });
  if (!replay) {
    expect.soft(doc.querySelector(".tool-group-label")?.textContent).not.toMatch(/edited|\+1/i);
    expect(doc.querySelector(".preview-link")).toBeTruthy();
  }
  post({ type: "permissionResolved", requestId: 1, optionId: "no" });
  post({ type: "toolCallUpdate", call: { toolCallId: "a", status: "failed" } });
  for (const status of ["rejected", "cancelled", "canceled", "failed"]) {
    post({ type: "toolCall", call: edit(status, status) });
  }
  post({ type: "toolCall", call: edit("b", "in_progress") });
  for (let i = 0; i < 2; i++) post({ type: "toolCallUpdate", call: { toolCallId: "b", status: "completed" } });
  post({ type: "agentEnd" });
  if (replay) post({ type: "historyReplay", active: false });
  expect(doc.querySelector(".turn-diff-summary-header .diff-stat-add")?.textContent).toBe("+1");
  expect([...doc.querySelectorAll(".tool-group-label .diff-stat-add")].map(e => e.textContent)).toEqual(["+1"]);
  post({ type: "toolCallUpdate", call: { toolCallId: "b", status: "failed" } });
  expect(doc.querySelector(".turn-diff-summary")).toBeNull();
});

it.each([
  ["C:\\shop", "c:\\shop\\src\\cart.js", "src/cart.js"],
  ["C:\\shop", "C:\\shopping\\secret", "C:\\shopping\\secret"],
  ["C:\\shop", "C:\\shop\\..\\secret", "C:\\shop\\..\\secret"],
  ["/work", "/Work/secret", "/Work/secret"],
  ["/work", "/work/src/cart.js", "src/cart.js"],
])("approval in %s shows %s as %s", (cwd, path, shown) => {
  const { post, doc } = chat("claude", cwd);
  const call = edit("a", "pending", path);
  post({ type: "toolCall", call });
  post({ type: "permissionRequest", req: { ...permission, toolCall: call } });
  const subtitle = doc.querySelector<HTMLElement>(".permission .card-subtitle")!;
  expect(subtitle.textContent).toBe(shown + " — 1 → 1 lines");
  expect(subtitle.title).toBe(path);
  expect(doc.querySelector(".permission .card-title")?.textContent).toBe("Edit " + shown);
});
