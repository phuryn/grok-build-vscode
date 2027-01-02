// DOM tests for the composer's "@" file autocomplete: typing `@` posts
// mentionQuery, mentionResults renders the popover, keyboard picks rewrite the
// token + attach the file (addMentionFile) — plus the waiting-indicator
// structure the shimmer CSS animates.
import { describe, it, expect, vi } from "vitest";
import { bootWebview, dispatch, click, type Harness } from "./webview-harness";

type TextArea = HTMLTextAreaElement;

function typeInComposer(h: Harness, text: string): TextArea {
  const input = h.doc.getElementById("input") as TextArea;
  input.value = text;
  // happy-dom doesn't move the caret on programmatic value writes — pin it to
  // the end the way a real keystroke leaves it.
  input.selectionStart = text.length;
  input.selectionEnd = text.length;
  input.dispatchEvent(new (h.window as any).Event("input", { bubbles: true }));
  return input;
}

function key(h: Harness, k: string): void {
  const input = h.doc.getElementById("input") as TextArea;
  input.dispatchEvent(
    new (h.window as any).KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }),
  );
}

const mentionQueries = (h: Harness) => h.posted.filter((p) => p.type === "mentionQuery");

it("asks again once the chat is ready when an @ was typed while it opened", () => {
  const h = bootWebview({ vscode: true });
  dispatch(h.window, { type: "setBusy", value: true, locked: true });
  typeInComposer(h, "@pack").focus();
  expect(mentionQueries(h)).toHaveLength(1);
  dispatch(h.window, { type: "setBusy", value: false });
  expect(mentionQueries(h).map(q => q.query)).toEqual(["pack", "pack"]);
  dispatch(h.window, { type: "mentionResults", query: "pack", files: ["package.json"] });
  dispatch(h.window, { type: "setBusy", value: false });
  expect(mentionQueries(h)).toHaveLength(2);
});

it("reissues a multiword chat query on ready and keeps Enter from sending an unfinished tag", () => {
  const h = bootWebview({ vscode: true });
  dispatch(h.window, { type: "initialState", capabilities: { chatMentions: true } });
  dispatch(h.window, { type: "session", sessionId: "lead", provider: "grok", models: [] });
  dispatch(h.window, { type: "setBusy", value: true, locked: true });
  typeInComposer(h, "Ask @Old").focus();
  typeInComposer(h, "Ask @Old ch");
  const previous = mentionQueries(h).at(-1)?.chatQueryId;
  dispatch(h.window, { type: "setBusy", value: false });
  key(h, "Enter");
  expect(h.posted.some(msg => msg.type === "send")).toBe(false);
  expect(mentionQueries(h).map(q => q.query)).toEqual(["Old", "Old ch", "Old ch"]);
  const chatQueryId = mentionQueries(h).at(-1)?.chatQueryId;
  expect(chatQueryId).not.toBe(previous);
  const handle = "11111111-1111-4111-8111-111111111111";
  dispatch(h.window, { type: "mentionResults", query: "Old ch", chatQueryId, chats: [{ title: "Old chat", handle, harness: "Grok" }] });
  key(h, "Enter");
  key(h, "Enter");
  expect(h.posted.find(msg => msg.type === "send")?.text).toContain(handle);
});

it("waits for closed chats across a space and an empty first reply", () => {
  const h = bootWebview({ vscode: true });
  dispatch(h.window, { type: "initialState", capabilities: { chatMentions: true } });
  dispatch(h.window, { type: "session", sessionId: "lead", provider: "grok", models: [] });
  dispatch(h.window, { type: "setBusy", value: false });
  typeInComposer(h, "Ask @Old");
  dispatch(h.window, { type: "mentionResults", query: "Old", historyPending: true, chats: [], files: [] });
  typeInComposer(h, "Ask @Old ch");
  expect(mentionQueries(h).at(-1)?.query).toBe("Old ch");
  dispatch(h.window, { type: "mentionResults", query: "Old ch", historyPending: true, chats: [], files: [] });
  key(h, "Enter");
  expect(h.posted.some(msg => msg.type === "send")).toBe(false);
  const handle = "11111111-1111-4111-8111-111111111111";
  dispatch(h.window, { type: "mentionResults", query: "Old ch", chats: [{ title: "Old chat", handle, harness: "Grok" }] });
  key(h, "Enter");
  key(h, "Enter");
  expect(h.posted.find(msg => msg.type === "send")?.text).toContain(handle);
});

it.each(["reordered", "dropped", "navigated then dropped"])("keeps Enter on the highlighted handle after history arrives (%s)", scenario => {
  const h = bootWebview({ vscode: true });
  dispatch(h.window, { type: "initialState", capabilities: { chatMentions: true } });
  dispatch(h.window, { type: "session", sessionId: "lead", provider: "grok", models: [] });
  dispatch(h.window, { type: "setBusy", value: false });
  typeInComposer(h, "Ask @Rev");
  const rows = Array.from({ length: 10 }, (_, i) => ({
    title: "Review", project: String(i), harness: "Grok", handle: `11111111-1111-4111-8111-11111111111${i}`,
  }));
  const results = { type: "mentionResults", query: "Rev", chatQueryId: mentionQueries(h).at(-1)?.chatQueryId };
  dispatch(h.window, { ...results, historyPending: true, chats: rows.slice(0, 2) });
  const moved = scenario.startsWith("navigated");
  if (moved) key(h, "ArrowDown");
  const chats = rows.slice(2);
  if (scenario === "reordered") chats[4] = rows[0];
  dispatch(h.window, { ...results, chats });
  expect(h.doc.querySelectorAll(".mention-item")).toHaveLength(8);
  key(h, "Enter");
  key(h, "Enter");
  expect(h.posted.find(msg => msg.type === "send")?.text).toContain(rows[moved ? 1 : 0].handle);
});

it("keeps Enter on a highlighted file when history adds the first chat above it", () => {
  const h = bootWebview({ vscode: true });
  dispatch(h.window, { type: "initialState", capabilities: { chatMentions: true } });
  typeInComposer(h, "Ask @Rev");
  const results = { type: "mentionResults", query: "Rev", files: ["Review.md"] };
  dispatch(h.window, { ...results, historyPending: true, chats: [] });
  dispatch(h.window, { ...results, chats: [{ title: "Review", harness: "Grok", handle: "11111111-1111-4111-8111-111111111111" }] });
  key(h, "Enter");
  expect(h.posted.at(-1)).toMatchObject({ type: "addMentionFile", relPath: "Review.md" });
});

it("keeps the chosen chat when Enter follows removal of the trailing space", () => {
  const h = bootWebview({ vscode: true });
  dispatch(h.window, { type: "initialState", capabilities: { chatMentions: true } });
  dispatch(h.window, { type: "session", sessionId: "lead", provider: "grok", models: [] });
  dispatch(h.window, { type: "setBusy", value: false });
  const first = "11111111-1111-4111-8111-111111111111";
  const second = "22222222-2222-4222-8222-222222222222";
  const rows = [first, second].map((handle, i) => ({ title: "Review", handle, project: String(i), harness: "Grok" }));
  typeInComposer(h, "Send to @Rev");
  dispatch(h.window, { type: "mentionResults", query: "Rev", chatQueryId: mentionQueries(h).at(-1)?.chatQueryId, chats: rows });
  key(h, "ArrowDown");
  key(h, "Enter");
  typeInComposer(h, "Send to @Review");
  dispatch(h.window, { type: "mentionResults", query: "Review", chatQueryId: mentionQueries(h).at(-1)?.chatQueryId, chats: rows });
  key(h, "Enter");
  key(h, "Enter");
  const sent = h.posted.find(message => message.type === "send");
  expect(sent?.text).toContain(second);
  expect(sent?.text).not.toContain(first);
});

it("holds Enter for current mention results and releases it after a short timeout", () => {
  vi.useFakeTimers();
  try {
    const h = bootWebview({ vscode: true, beforeScripts: window => {
      (window as any).Date = Date;
    } });
    dispatch(h.window, { type: "initialState", capabilities: { chatMentions: true } });
    dispatch(h.window, { type: "session", sessionId: "lead", provider: "grok", models: [] });
    dispatch(h.window, { type: "setBusy", value: false });
    typeInComposer(h, "Update @readm");
    const old = mentionQueries(h).at(-1)?.chatQueryId;
    dispatch(h.window, { type: "mentionResults", query: "readm", chatQueryId: old, files: ["README.md"] });
    typeInComposer(h, "Update @readme");
    key(h, "Enter");
    expect(h.posted.some(msg => msg.type === "send" || msg.type === "addMentionFile")).toBe(false);
    dispatch(h.window, { type: "mentionResults", query: "readme", chatQueryId: mentionQueries(h).at(-1)?.chatQueryId, files: ["README.md"] });
    key(h, "Enter");
    expect(h.posted.at(-1)).toMatchObject({ type: "addMentionFile", relPath: "README.md" });
    expect(h.posted.some(msg => msg.type === "send")).toBe(false);
    typeInComposer(h, "Update @unanswered");
    key(h, "Enter");
    expect(h.posted.some(msg => msg.type === "send")).toBe(false);
    vi.advanceTimersByTime(2000);
    key(h, "Enter");
    expect(h.posted.find(msg => msg.type === "send")?.text).toBe("Update @unanswered");
  } finally { vi.useRealTimers(); }
});

it("includes the selected recipient in the snapshot of a promoted pane", () => {
  const h = bootWebview({ beforeScripts: window => {
    window.document.body.dataset.editorChat = "true";
    (window as any).grokDesktopShell = {};
    (window as any).grokDesktopConversations = {};
    const close = window.document.createElement("button");
    close.id = "desk-conversation-close";
    window.document.body.append(close);
  } });
  dispatch(h.window, { type: "editorChatBinding", sessionId: "lead" });
  dispatch(h.window, { type: "editorChatBound", binding: 1 });
  dispatch(h.window, { type: "initialState", capabilities: { chatMentions: true } });
  typeInComposer(h, "Send to @Rev");
  const handle = "11111111-1111-4111-8111-111111111111";
  dispatch(h.window, { type: "mentionResults", query: "Rev", chatQueryId: mentionQueries(h).at(-1)?.chatQueryId,
    chats: [{ title: "Review", handle, project: "A", harness: "Grok" }] });
  key(h, "Enter");
  expect((h.window as any).__grokLockPaneForPromotion()?.text).toContain(handle);
});

it("shows an old host’s unnamed chat in autocomplete and inserts its visible name", () => {
  const h = bootWebview({ vscode: true });
  dispatch(h.window, { type: "initialState", capabilities: { chatMentions: true } });
  const input = typeInComposer(h, "Tell @New");
  dispatch(h.window, {
    type: "mentionResults", query: "New", chatQueryId: mentionQueries(h).at(-1)?.chatQueryId,
    chats: [{ title: "New session", handle: "11111111-1111-4111-8111-111111111111", project: "acme", harness: "Grok" }],
  });
  expect(h.doc.getElementById("mention-popover")!.textContent).toContain("New chat");
  key(h, "Enter");
  expect(input.value).toBe("Tell @New chat ");
});

it("keeps the selected chat handle through Send, Copy, replay and Edit", () => {
  const h = bootWebview({ vscode: true });
  dispatch(h.window, { type: "initialState", capabilities: { chatMentions: true } });
  dispatch(h.window, { type: "session", sessionId: "lead", provider: "grok", models: [] });
  dispatch(h.window, { type: "setBusy", value: false });
  const input = typeInComposer(h, "Tell @ch");
  const first = "11111111-1111-4111-8111-111111111111";
  const second = "22222222-2222-4222-8222-222222222222";
  dispatch(h.window, {
    type: "mentionResults", query: "ch", chatQueryId: mentionQueries(h).at(-1)?.chatQueryId,
    files: ["src/checkout.ts"],
    chats: [
      { title: "Checkout totals", handle: first, project: "acme", working: true, harness: "Grok" },
      { title: "Checkout totals", handle: second, project: "web", machine: "Laptop", harness: "Claude" },
    ],
  });
  expect([...h.doc.querySelectorAll(".mention-group")].map(el => el.textContent)).toEqual(["Chats", "Files"]);
  key(h, "ArrowDown");
  key(h, "Enter");
  expect(input.value).toBe("Tell @Checkout totals ");
  typeInComposer(h, input.value + "about promoCode");
  const plain = input.value;
  click(h.window, h.doc.getElementById("send-btn") as HTMLElement);
  const sent = h.posted.find(message => message.type === "send");
  expect(sent?.text).toContain(second);
  expect(sent?.text).not.toContain(first);
  dispatch(h.window, { type: "userMessage", text: plain, chatMentionText: sent?.text });
  expect(h.doc.querySelector(".chat-mention-tag")?.textContent).toBe("@Checkout totals");
  expect((h.doc.querySelector(".msg.user") as any)._copyText).toBe(plain);
  dispatch(h.window, { type: "historyReplay", active: true });
  dispatch(h.window, { type: "historyBatch", messages: [
    { type: "userMessageChunk", text: plain, chatMentionText: sent?.text },
  ] });
  dispatch(h.window, { type: "historyReplay", active: false });
  expect(h.doc.getElementById("messages")?.textContent).not.toContain(second);
  dispatch(h.window, { type: "restoreComposer", text: plain, chatMentionText: sent?.text });
  expect(input.value).toBe(plain);
});

describe("@ file mention popover", () => {
  it("typing @ posts a mentionQuery with the empty token", () => {
    const h = bootWebview();
    typeInComposer(h, "@");
    expect(mentionQueries(h)).toEqual([{ type: "mentionQuery", query: "" }]);
  });

  it("typing after @ posts the growing token", () => {
    const h = bootWebview();
    typeInComposer(h, "@c");
    typeInComposer(h, "@ch");
    expect(mentionQueries(h).map((p) => p.query)).toEqual(["c", "ch"]);
  });

  it("a mid-word @ (email) never posts a query", () => {
    const h = bootWebview();
    typeInComposer(h, "user@host");
    expect(mentionQueries(h)).toEqual([]);
  });

  it("mentionResults renders rows (name + dimmed dir) and shows the popover", () => {
    const h = bootWebview();
    typeInComposer(h, "@");
    dispatch(h.window, { type: "mentionResults", query: "", files: ["README.md", "src/chips.ts"] });

    const popover = h.doc.getElementById("mention-popover") as HTMLElement;
    expect(popover.hidden).toBe(false);
    const rows = [...popover.querySelectorAll(".mention-item")];
    expect(rows.length).toBe(2);
    expect(rows[0].querySelector(".mention-name")?.textContent).toBe("README.md");
    expect(rows[0].querySelector(".mention-dir")).toBeNull(); // root file — no dir span
    expect(rows[1].querySelector(".mention-name")?.textContent).toBe("chips.ts");
    expect(rows[1].querySelector(".mention-dir")?.textContent).toBe("src");
    expect(rows[0].classList.contains("active")).toBe(true);
  });

  it("drops a stale reply (query no longer under the caret)", () => {
    const h = bootWebview();
    typeInComposer(h, "@ch");
    dispatch(h.window, { type: "mentionResults", query: "old", files: ["x.ts"] });
    expect((h.doc.getElementById("mention-popover") as HTMLElement).hidden).toBe(true);
  });

  it("ignores results when no token is active at all", () => {
    const h = bootWebview();
    dispatch(h.window, { type: "mentionResults", query: "", files: ["x.ts"] });
    expect((h.doc.getElementById("mention-popover") as HTMLElement).hidden).toBe(true);
  });

  it("an empty result list hides the popover but keeps the token querying", () => {
    const h = bootWebview();
    typeInComposer(h, "@zz");
    dispatch(h.window, { type: "mentionResults", query: "zz", files: [] });
    expect((h.doc.getElementById("mention-popover") as HTMLElement).hidden).toBe(true);
    // Further typing still queries — the token never went away.
    typeInComposer(h, "@z");
    expect(mentionQueries(h).map((p) => p.query)).toEqual(["zz", "z"]);
  });

  it("ArrowDown + Enter picks the highlighted file: rewrites the token, attaches, hides", () => {
    const h = bootWebview();
    const input = typeInComposer(h, "@ch");
    dispatch(h.window, {
      type: "mentionResults",
      query: "ch",
      files: ["media/chat.js", "src/chips.ts"],
    });

    key(h, "ArrowDown"); // highlight the second row
    key(h, "Enter");

    expect(input.value).toBe("@src/chips.ts ");
    expect(h.posted.filter((p) => p.type === "addMentionFile")).toEqual([
      { type: "addMentionFile", relPath: "src/chips.ts" },
    ]);
    // The Enter was consumed by the pick — nothing was sent or queued.
    expect(h.posted.filter((p) => p.type === "send" || p.type === "queueSend")).toEqual([]);
    expect((h.doc.getElementById("mention-popover") as HTMLElement).hidden).toBe(true);
  });

  it("clicking a row picks it", () => {
    const h = bootWebview();
    const input = typeInComposer(h, "fix @re");
    dispatch(h.window, { type: "mentionResults", query: "re", files: ["README.md"] });

    const row = h.doc.querySelector("#mention-popover .mention-item") as HTMLElement;
    click(h.window, row);

    expect(input.value).toBe("fix @README.md ");
    expect(h.posted.filter((p) => p.type === "addMentionFile")).toEqual([
      { type: "addMentionFile", relPath: "README.md" },
    ]);
  });

  it("Escape closes the popover without touching the text", () => {
    const h = bootWebview();
    const input = typeInComposer(h, "@ch");
    dispatch(h.window, { type: "mentionResults", query: "ch", files: ["src/chips.ts"] });
    expect((h.doc.getElementById("mention-popover") as HTMLElement).hidden).toBe(false);

    key(h, "Escape");
    expect((h.doc.getElementById("mention-popover") as HTMLElement).hidden).toBe(true);
    expect(input.value).toBe("@ch");
  });

  it("deleting back out of the token hides the popover", () => {
    const h = bootWebview();
    typeInComposer(h, "@c");
    dispatch(h.window, { type: "mentionResults", query: "c", files: ["src/chips.ts"] });
    expect((h.doc.getElementById("mention-popover") as HTMLElement).hidden).toBe(false);

    typeInComposer(h, ""); // backspaced everything
    expect((h.doc.getElementById("mention-popover") as HTMLElement).hidden).toBe(true);
  });
});

describe("waiting-for-response indicator", () => {
  it("agentStart shows the Grokking indicator with the shimmer label + title", () => {
    const h = bootWebview();
    dispatch(h.window, { type: "agentStart" });

    const grokking = h.doc.querySelector(".grokking") as HTMLElement;
    expect(grokking).toBeTruthy();
    expect(grokking.title).toBe("Waiting for response");
    // The shimmer CSS animates .grokking-label — the span must exist.
    expect(grokking.querySelector(".grokking-label")?.textContent).toBe("Grokking");
  });
});
