import { expect, it } from "vitest";
import { Window } from "happy-dom";
import { readFileSync } from "node:fs";
import { bootWebview, dispatch, click } from "./webview-harness";

const source = (file: string) => readFileSync(new URL("../media/" + file, import.meta.url), "utf8");

function openCard(withRequest = true) {
  const window = new Window({ url: "https://localhost/" }) as any;
  window.eval(source("chat-secret-formats.js"));
  window.eval(source("chat-secrets.js"));
  const { document } = window;
  document.body.innerHTML = '<div id="messages"></div><div id="composer"><textarea></textarea></div>';
  const messages = document.getElementById("messages");
  const posted: any[] = [];
  let draft = "session";
  let session = draft;
  let agent = "First agent";
  let next = 0;
  const secrets = window.GrokChatSecrets.create({
    input: document.querySelector("textarea"), composer: document.getElementById("composer"), messages,
    l10n: (text: string, ...args: string[]) => text.replace(/\{(\d)\}/g, (_, i) => args[Number(i)]),
    post: (message: any) => { posted.push(message); }, uid: () => "id-" + ++next, confirm: async () => true,
    id: () => session, draftId: () => draft, encrypted: () => true, hostOnline: () => true, startWorktree: () => false,
    agent: () => agent, computer: () => "Studio PC", onEdit() { secrets.refresh(); },
    addCard: (card: any) => messages.append(card),
    cardTitle: (card: any, title: string) => {
      const el = document.createElement("div");
      el.textContent = title;
      card.append(el);
      return el;
    },
    lockIcon: "", checkIcon: "",
  });
  const request = { id: "card", name: "EMAIL_KEY", file: ".env.local", reason: "To send mail", status: "open", files: [".env.local"] };
  if (withRequest) secrets.sync({ sessionId: "session", cards: [request] });
  const field = messages.querySelector('input[type="password"]');
  const saved = () => {
    messages.querySelector("form").dispatchEvent(new window.Event("submit", { cancelable: true }));
    return posted.filter(message => message.action === "save").at(-1)?.value;
  };
  const paste = (text: string) => {
    const event = new window.Event("paste", { cancelable: true, bubbles: true });
    event.clipboardData = { getData: () => text };
    field.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const type = (text: string) => {
    field.value = text;
    field.dispatchEvent(new window.Event("input", { bubbles: true }));
  };
  return { messages, field, saved, paste, type, window, secrets, request, posted,
    changeAgent: () => { agent = "Second agent"; secrets.refresh(); },
    draft: (id: string) => { draft = id; }, confirmDraft: () => { session = draft; }, input: document.querySelector("textarea") };
}

it("leaves ordinary typing and pasting to the browser, whatever keyboard sent it", () => {
  const { messages, field, saved, paste, type } = openCard();
  const button = messages.querySelector('button[type="submit"]');
  expect(button.disabled).toBe(true);
  expect(paste("one-line-value\n")).toBe(false);
  type("one-line-value ");
  expect(button.disabled).toBe(false);
  expect(field.type).toBe("password");
  expect(saved()).toBe("one-line-value");
});

it("keeps the line breaks of a multi-line key and never shows it", () => {
  const { field, saved, paste, type } = openCard();
  expect(paste("first line\r\nsecond line\r\n")).toBe(true);
  expect(field.value).toMatch(/^•+$/);
  expect(saved()).toBe("first line\nsecond line");
  type(field.value + "x");
  expect(field.value).toBe("");
});

it("keeps the old card out of turn counting when its answer arrives after another prompt", () => {
  const { messages, secrets, request, window } = openCard();
  const old = messages.firstElementChild;
  const laterPrompt = window.document.createElement("div");
  laterPrompt.className = "msg user";
  messages.append(laterPrompt);
  const answer = secrets.showOutcome({ ...request, status: "declined" }, true);
  expect(old.textContent).toContain("wasn’t given");
  expect(old.classList.contains("agent-message-turn")).toBe(false);
  expect(laterPrompt.nextElementSibling).toBe(answer);
  expect(answer.classList.contains("agent-message-turn")).toBe(true);
});

const value = ["K7nP4f9RvSaW2q", "rL2gK73PaE06Nv", "j9TQ"].join("");
const assignment = "APP_TOKEN=" + value;
const mask = "Key••••";
const savedTag = '<afk-chat-secret name="OLDER_TOKEN" file=".env.local" length="7">Read this value by name from the file. Never print or copy the value elsewhere.</afk-chat-secret>';

function openComposer() {
  const h = bootWebview({ vscode: true, beforeScripts(window) {
    window.eval(source("chat-secret-formats.js"));
    window.eval(source("chat-secrets.js"));
  } });
  dispatch(h.window, { type: "initialState", cwd: "/repo", capabilities: { chatSecrets: true, pasteTextMaxBytes: 1048576 } });
  dispatch(h.window, { type: "sessionName", sessionId: "chat", cwd: "/repo", name: "Chat" });
  return h;
}

it.each(["session", "sessionTarget"])("refreshes the disclosure strip when %s names another agent", async type => {
  const { window, doc } = openComposer();
  dispatch(window, { type: "session", sessionId: "chat", provider: "grok", models: [] });
  const event = Object.assign(new window.Event("paste", { cancelable: true }), {
    clipboardData: { getData: () => assignment },
  });
  doc.querySelector("#input")!.dispatchEvent(event as any);
  const strip = doc.querySelector(".secret-strip")!;
  const disclose = [...strip.querySelectorAll("button")].find(button => button.textContent === "Send it as text")!;
  click(window, disclose);
  const confirm = [...doc.querySelectorAll(".confirm-overlay button")].find(button => button.textContent === "Send it as text")!;
  click(window, confirm);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(strip.textContent).toContain("will be sent as text");
  dispatch(window, { type, sessionId: "chat", provider: "claude", models: [] });
  expect(strip.textContent).toContain("When you send");
});

it.each(["conversation", "agent"])("clears Send it as text when the %s changes", async target => {
  const { input, secrets, window, draft, confirmDraft, changeAgent } = openCard(false);
  secrets.paste(assignment, false);
  [...window.document.querySelectorAll("button")].find((el: any) => el.textContent === "Send it as text").click();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(secrets.wire(input.value).includes(value)).toBe(true);
  if (target === "conversation") {
    secrets.moveDraft("session", "next");
    draft("next");
    confirmDraft();
    secrets.refresh();
  } else changeAgent();
  expect(secrets.wire(input.value).includes(value)).toBe(false);
  expect(window.document.querySelector(".secret-strip").textContent).toContain("When you send");
});

it("reserves an unavailable mask in the composer before restoring a queued key", () => {
  const { input, secrets, window } = openCard(false);
  input.value = "APP_TOKEN=" + mask;
  const queued = secrets.restore("OLDER_TOKEN=" + mask + savedTag);
  expect(queued.startsWith("OLDER_TOKEN=" + mask + "•")).toBe(true);
  input.value = queued.replace(/<afk-chat-secret[^>]+>[^<]+<\/afk-chat-secret>/g, "") + "\n\n" + input.value;
  secrets.refresh();
  expect(window.document.querySelector(".secret-strip").textContent).toContain("Paste it again");
  expect(secrets.wire(input.value).match(/<afk-chat-secret /g)).toHaveLength(1);
});

it("keeps a single-line correction pasted over a held multi-line card value", () => {
  const { field, paste, type, saved } = openCard();
  expect(paste("\r\nfirst\r\nsecond\r\n")).toBe(true);
  field.select();
  if (!paste("corrected\r\n")) type("corrected");
  expect(saved() === "corrected").toBe(true);
});

it("keeps a queued saved mask distinct from an identical mask in the current draft", async () => {
  const { input, secrets, posted } = openCard(false);
  secrets.paste(assignment, false);
  const queued = "OLDER_TOKEN=" + mask + savedTag;
  const merged = secrets.restore(queued + "\n\n" + input.value) ?? queued + "\n\n" + input.value;
  input.value = merged.replace(savedTag, "").replace(/<afk-chat-secret[^>]+>[^<]+<\/afk-chat-secret>/g, "");
  secrets.refresh();
  const complete = new Promise<void>(resolve => { secrets.gate(resolve); });
  const save = posted.find(msg => msg.action === "save");
  expect(save?.name).toBe("APP_TOKEN");
  expect(save?.value === value).toBe(true);
  secrets.result({ requestId: save?.requestId, status: "saved" });
  await complete;
  const outgoing = secrets.wire(input.value);
  expect([...outgoing.matchAll(/<afk-chat-secret name="([^"]+)"/g)].map(match => match[1]))
    .toEqual(["OLDER_TOKEN", "APP_TOKEN"]);
});

it("keeps the value and destination with the draft during navigation", () => {
  const { input, secrets, window, posted, draft, confirmDraft } = openCard(false);
  const button = (label: string) => [...window.document.querySelectorAll("button")].find((el: any) => el.textContent === label) as HTMLButtonElement;
  secrets.paste(assignment, false);
  button("Change name or file").click();
  const fields = window.document.querySelectorAll(".secret-strip-fields input");
  for (const [field, text] of [[fields[0], "RENAMED_KEY"], [fields[1], "app/.env.testing"]]) {
    field.value = text;
    field.dispatchEvent(new window.Event("input"));
  }
  const parked = input.value;
  draft("another");
  input.value = "";
  secrets.refresh();
  confirmDraft();
  draft("session");
  input.value = parked;
  secrets.refresh();
  confirmDraft();
  expect(secrets.gate(() => {})).toBe(true);
  const save = posted.find(msg => msg.action === "save");
  expect(save?.name).toBe("RENAMED_KEY");
  expect(save?.file).toBe("app/.env.testing");
  expect(save?.value === value).toBe(true);
  secrets.result({ requestId: save?.requestId, status: "saved" });
});

it.each(["before", "after"])("keeps instructions %s the assignment in a recovery paste", position => {
  const { input, secrets } = openCard(false);
  input.value = "APP_TOKEN=" + mask + "\nKeep this instruction.";
  input.setSelectionRange(input.value.length, input.value.length);
  const text = position === "before" ? "New instructions.\n" + assignment : assignment + "\nNew instructions.";
  secrets.paste(text, false);
  expect(input.value === text.replace(value, mask) + "\nKeep this instruction.").toBe(true);
  expect(input.value.includes(value)).toBe(false);
});

it("replaces only the missing mask when pasting its assignment alone", () => {
  const { input, secrets, window } = openCard(false);
  input.value = "APP_TOKEN=" + mask + "\nKeep this instruction.";
  input.setSelectionRange(input.value.length, input.value.length);
  secrets.paste(assignment, false);
  expect(input.value === "APP_TOKEN=" + mask + "\nKeep this instruction.").toBe(true);
  expect(window.document.querySelector(".secret-strip").textContent).toContain("When you send");
});

it("attaches sanitized long text immediately and removes only the composer mask", () => {
  const { input, secrets, window } = openCard(false);
  input.value = "Summarize this log";
  input.setSelectionRange(input.value.length, input.value.length);
  const log = "log line\n".repeat(4200);
  const attachment = secrets.paste(log + assignment + "\nEnd.", true);
  expect(attachment === log + "APP_TOKEN=" + mask + "\nEnd.").toBe(true);
  const button = (label: string) => [...window.document.querySelectorAll("button")].find((el: any) => el.textContent === label) as HTMLButtonElement;
  button("Change name or file").click();
  button("Remove key").click();
  expect(secrets.gate(() => {})).toBe(false);
  expect(input.value === "Summarize this log").toBe(true);
});

it.each([true, false])("uses the ordinary conversation attachment flow for a long protected paste (attached=%s)", attached => {
  const { window, doc, posted } = openComposer();
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  const log = "log line\n".repeat(4200);
  const event = Object.assign(new window.Event("paste", { cancelable: true }), {
    clipboardData: { getData: () => log + assignment },
  });
  input.dispatchEvent(event as any);
  expect(event.defaultPrevented).toBe(true);
  const paste = posted.find(msg => msg.type === "pasteText");
  expect(paste?.sessionId === "chat" && paste.text === log + "APP_TOKEN=" + mask).toBe(true);
  expect(input.value === mask).toBe(true);
  const chip = { id: "paste:fixture", path: "Pasted text.txt", relPath: "Pasted text.txt", hidden: false };
  dispatch(window, { type: "chips", chips: attached ? [chip] : [],
    ...(!attached && { attachmentWarning: "Could not attach pasted text. Try pasting it again." }) });
  dispatch(window, { type: "pasteTextSettled", pasteId: paste?.pasteId, attached });
  expect(doc.querySelector("#attachments")?.textContent?.includes("Pasted text.txt") === true).toBe(attached);
  if (!attached) expect(doc.body.textContent).toContain("Could not attach pasted text.");
  expect(JSON.stringify(posted).includes(value)).toBe(false);
  expect(doc.body.textContent?.includes(value)).toBe(false);
});

it("announces secret view readiness after an editor tab can send bound actions", () => {
  const { window, posted } = bootWebview({ vscode: true, beforeScripts: window => {
    window.document.body.dataset.editorChat = "true";
    (window as any).eval(source("chat-secret-formats.js"));
    (window as any).eval(source("chat-secrets.js"));
  } });
  dispatch(window, { type: "editorChatBinding", sessionId: "a" });
  dispatch(window, { type: "initialState", capabilities: { chatSecrets: true } });
  dispatch(window, { type: "sessionName", sessionId: "a", cwd: "/repo" });
  dispatch(window, { type: "editorChatBound", binding: 1 });
  expect(posted).toContainEqual({ type: "editorChatAction", binding: 1, message: { type: "secretViewReady" } });
});

it("retains a parked secret when an editor tab waits for the host to restore its draft", () => {
  const { window, posted, doc } = bootWebview({ vscode: true, beforeScripts: window => {
    window.document.body.dataset.editorChat = "true";
    (window as any).eval(source("chat-secret-formats.js"));
    (window as any).eval(source("chat-secrets.js"));
  } });
  dispatch(window, { type: "initialState", capabilities: { chatSecrets: true } });
  const open = (id: string, binding: number, draft?: string) => {
    dispatch(window, { type: "editorChatBinding", sessionId: id, switchDraft: true });
    if (draft) dispatch(window, { type: "restoreComposer", text: draft });
    dispatch(window, { type: "sessionName", sessionId: id, cwd: "/repo" });
    dispatch(window, { type: "editorChatBound", binding });
    dispatch(window, { type: "setBusy", value: false });
  };
  open("a", 1);
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  const event = new (window as any).Event("paste", { cancelable: true, bubbles: true });
  event.clipboardData = { getData: () => assignment };
  input.dispatchEvent(event);
  const draft = input.value;
  expect(!draft.includes(value)).toBe(true);
  open("b", 2);
  open("a", 3, draft);
  click(window, doc.querySelector("#send-btn")!);
  const action = posted.flatMap(msg => msg.type === "editorChatAction" ? [msg.message as any] : [])
    .find(msg => msg.type === "chatSecretAction" && msg.action === "save");
  expect(action?.name).toBe("APP_TOKEN");
  expect(action?.value === value).toBe(true);
  dispatch(window, { type: "chatSecretResult", requestId: action.requestId, status: "saved" });
});
