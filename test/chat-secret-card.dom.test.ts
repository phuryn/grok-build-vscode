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
  const staged: string[] = [];
  let draft = "session";
  let session = draft;
  let next = 0;
  const secrets = window.GrokChatSecrets.create({
    input: document.querySelector("textarea"), composer: document.getElementById("composer"), messages,
    l10n: (text: string, ...args: string[]) => text.replace(/\{(\d)\}/g, (_, i) => args[Number(i)]),
    post: (message: any) => { posted.push(message); }, uid: () => "id-" + ++next, confirm: async () => true,
    id: () => session, draftId: () => draft, encrypted: () => true, hostOnline: () => true, startWorktree: () => false,
    agent: () => "Claude", computer: () => "Studio PC", onEdit() { secrets.refresh(); },
    stageText: async (text: string) => { staged.push(text); return true; },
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
  return { messages, field, saved, paste, type, window, secrets, request, posted, staged,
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

it("keeps new prose when a person pastes again to recover a missing value", () => {
  const { input, secrets } = openCard(false);
  input.value = "APP_TOKEN=" + mask;
  input.setSelectionRange(input.value.length, input.value.length);
  secrets.paste(assignment + "\nNew instructions.", false);
  expect(input.value === "APP_TOKEN=" + mask + "\nNew instructions.").toBe(true);
});

it("attaches sanitized long text after the person removes its only key", async () => {
  const { input, secrets, staged, window } = openCard(false);
  input.value = "Summarize this log";
  input.setSelectionRange(input.value.length, input.value.length);
  const log = "log line\n".repeat(4200);
  secrets.paste(log + assignment + "\nEnd.", true);
  const button = (label: string) => [...window.document.querySelectorAll("button")].find((el: any) => el.textContent === label) as HTMLButtonElement;
  button("Change name or file").click();
  button("Remove key").click();
  let done = () => {};
  const complete = new Promise<void>(resolve => { done = resolve; });
  expect(secrets.gate(done)).toBe(true);
  await complete;
  expect(staged.length).toBe(1);
  expect(staged[0] === log + "APP_TOKEN=\nEnd.").toBe(true);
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
