import { expect, it } from "vitest";
import { Window } from "happy-dom";
import { readFileSync } from "node:fs";

const source = (file: string) => readFileSync(new URL("../media/" + file, import.meta.url), "utf8");

function openCard() {
  const window = new Window({ url: "https://localhost/" }) as any;
  window.eval(source("chat-secret-formats.js"));
  window.eval(source("chat-secrets.js"));
  const { document } = window;
  document.body.innerHTML = '<div id="messages"></div><div id="composer"><textarea></textarea></div>';
  const messages = document.getElementById("messages");
  const posted: any[] = [];
  let next = 0;
  const secrets = window.GrokChatSecrets.create({
    input: document.querySelector("textarea"), composer: document.getElementById("composer"), messages,
    l10n: (text: string, ...args: string[]) => text.replace(/\{(\d)\}/g, (_, i) => args[Number(i)]),
    post: (message: any) => { posted.push(message); }, uid: () => "id-" + ++next, confirm: async () => true,
    id: () => "session", encrypted: () => true, hostOnline: () => true, startWorktree: () => false,
    agent: () => "Claude", computer: () => "Studio PC", onEdit() {}, stageText: async () => true,
    addCard: (card: any) => messages.append(card),
    cardTitle: (card: any, title: string) => {
      const el = document.createElement("div");
      el.textContent = title;
      card.append(el);
      return el;
    },
    lockIcon: "", checkIcon: "",
  });
  secrets.sync({ sessionId: "session", cards: [
    { id: "card", name: "EMAIL_KEY", file: ".env.local", reason: "To send mail", status: "open", files: [".env.local"] }] });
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
  return { messages, field, saved, paste, type };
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
