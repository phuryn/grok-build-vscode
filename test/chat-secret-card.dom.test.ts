import { expect, it, vi } from "vitest";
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
  const availability = { encrypted: true, connecting: false, online: true, newCheckout: false };
  const confirmations: any[] = [];
  let next = 0;
  const secrets = window.GrokChatSecrets.create({
    input: document.querySelector("textarea"), composer: document.getElementById("composer"), messages,
    l10n: (text: string, ...args: string[]) => text.replace(/\{(\d)\}/g, (_, i) => args[Number(i)]),
    post: (message: any) => { posted.push(message); }, uid: () => "id-" + ++next,
    confirm: async (details: any) => { confirmations.push(details); return true; },
    id: () => session, draftId: () => draft, encrypted: () => availability.encrypted, connecting: () => availability.connecting,
    hostOnline: () => availability.online, startWorktree: () => availability.newCheckout,
    agent: () => "First agent", computer: () => "Studio PC", onEdit() { secrets.refresh(); },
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
  return { messages, field, saved, paste, type, window, secrets, request, posted, availability, confirmations,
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
const secondValue = ["qA4S2v7J5yRw8K", "cR58V7zLmPq56B"].join("");
const assignment = "APP_TOKEN=" + value;
const secondAssignment = "SECOND_TOKEN=" + secondValue;
const mask = "Key••••";
const numberedMask = "Key(2)••••";
const savedTag = '<afk-chat-secret name="OLDER_TOKEN" file=".env.local" length="7">Read this value by name from the file. Never print or copy the value elsewhere.</afk-chat-secret>';

function openComposer(chatSecrets = true) {
  const h = bootWebview({ vscode: true, beforeScripts(window) {
    window.eval(source("chat-secret-formats.js"));
    window.eval(source("chat-secrets.js"));
  } });
  dispatch(h.window, { type: "initialState", cwd: "/repo", capabilities: { ...(chatSecrets && { chatSecrets }), pasteTextMaxBytes: 1048576 } });
  dispatch(h.window, { type: "sessionName", sessionId: "chat", cwd: "/repo", name: "Chat" });
  return h;
}

const keyboardKey = ["sb_", "secret_", value].join("");
const probableKey = ["token", ".", value].join("");
const railwayKey = ["a8423db2", "7ac3", "44a6", "ad82", "643cb6b9f1d8"].join("-");

it.each(["paste", "keyboard", "typing"])("reuses the hidden key for a later copy from %s", async method => {
  const { window, doc, posted } = openComposer();
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  expect(pasteComposer(window, input, "RAILWAY_TOKEN=" + railwayKey)).toBe(true);
  const line = "\nAuthorization: Bearer " + railwayKey;
  if (method === "paste") expect(pasteComposer(window, input, line)).toBe(true);
  else {
    input.value += line;
    input.setSelectionRange(input.value.length, input.value.length);
    input.dispatchEvent(new window.InputEvent("input", { inputType: "insertText", data: method === "typing" ? line.at(-1) : line }));
    if (method === "typing") {
      expect(input.value.includes(railwayKey)).toBe(true);
      click(window, doc.querySelector("#send-btn")!);
      expect(posted.some(message => message.type === "chatSecretAction" || message.type === "send")).toBe(false);
    }
  }
  expect(input.value.includes(railwayKey)).toBe(false);
  expect(input.value).toBe("RAILWAY_TOKEN=" + mask + "\nAuthorization: Bearer " + mask);
  expect(doc.querySelectorAll(".secret-strip-row")).toHaveLength(1);
  click(window, doc.querySelector("#send-btn")!);
  const saves = posted.filter(message => message.type === "chatSecretAction" && message.action === "save");
  expect(saves).toHaveLength(1);
  expect(saves[0]?.name === "RAILWAY_TOKEN" && saves[0]?.value === railwayKey).toBe(true);
  dispatch(window, { type: "chatSecretResult", requestId: saves[0].requestId, status: "saved" });
  await vi.waitFor(() => expect(posted.some(message => message.type === "send")).toBe(true));
  const prompt = String(posted.find(message => message.type === "send")?.text);
  expect(prompt.includes(railwayKey)).toBe(false);
  expect(prompt.match(/name="RAILWAY_TOKEN"/g)).toHaveLength(2);
});

it("keeps a repeated value private in the stored draft and scoped to that draft", () => {
  const { input, secrets, draft, confirmDraft } = openCard(false);
  secrets.paste("RAILWAY_TOKEN=" + railwayKey, false);
  const repeat = "\nAuthorization: Bearer " + railwayKey;
  expect(secrets.safeDraft(input.value + repeat).includes(railwayKey)).toBe(false);
  draft("next");
  confirmDraft();
  input.value = "";
  secrets.refresh();
  expect(secrets.paste(repeat, false)).toBe(false);
});

it.each([
  ["paste", "STAGING_GROQ_API_KEY", ["gsk_", value, value.slice(0, 20)].join("")],
  ["keyboard", "STAGING_GROQ_API_KEY", ["gsk_", value, value.slice(0, 20)].join("")],
  ["paste", "RAILWAY_TOKEN", railwayKey],
  ["keyboard", "RAILWAY_TOKEN", railwayKey],
])("uses the typed assignment name for %s into %s", (method, name, key) => {
  const { window, doc, posted } = openComposer();
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  const prefix = "A note\nexport " + name + " = '";
  input.value = prefix + "'\nKeep this.";
  input.setSelectionRange(prefix.length, prefix.length);
  if (method === "paste") expect(pasteComposer(window, input, key)).toBe(true);
  else {
    input.dispatchEvent(new window.InputEvent("beforeinput", { inputType: "insertText", data: key }));
    input.value = prefix + key + "'\nKeep this.";
    input.setSelectionRange(prefix.length + key.length, prefix.length + key.length);
    input.dispatchEvent(new window.InputEvent("input", { inputType: "insertText", data: key }));
  }
  expect(doc.querySelector(".secret-strip-row code")?.textContent).toBe(name);
  expect(input.value.includes(key)).toBe(false);
  expect(input.value.endsWith("'\nKeep this.")).toBe(true);
  click(window, doc.querySelector("#send-btn")!);
  const save = posted.find(message => message.type === "chatSecretAction" && message.action === "save");
  expect(save?.name === name && save?.value === key).toBe(true);
  dispatch(window, { type: "chatSecretResult", requestId: save?.requestId, status: "saved" });
});

it("hides a keyboard clipboard insertion that emits input without paste", () => {
  const { window, doc, posted } = openComposer();
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  input.value = `Use ${keyboardKey} here`;
  input.setSelectionRange(4 + keyboardKey.length, 4 + keyboardKey.length);
  input.dispatchEvent(new window.InputEvent("input", { inputType: "insertText", data: keyboardKey }));
  expect(input.value.includes(keyboardKey)).toBe(false);
  expect(input.value.endsWith(" here")).toBe(true);
  expect(window.document.querySelector(".secret-strip")?.textContent).toContain("SUPABASE_SECRET_KEY");
  expect(posted.some(message => message.type === "chatSecretAction")).toBe(false);
});

it("uses a keyboard clipboard insertion to recover an existing unavailable mask", () => {
  const { window, doc } = openComposer();
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  const recovered = ["Use sb_", "secret_K7n••••• here."].join("");
  input.value = recovered + "\n" + keyboardKey;
  input.setSelectionRange(input.value.length, input.value.length);
  input.dispatchEvent(new window.InputEvent("input", { inputType: "insertText", data: keyboardKey }));
  expect(input.value).toBe(recovered.replace("•••••", "••••") + "\n");
  expect(doc.querySelectorAll(".secret-strip-row")).toHaveLength(1);
  expect(doc.querySelector(".secret-strip")?.textContent).toContain("SUPABASE_SECRET_KEY");
});

it.each(["send", "queueSend", "steerSend"])("holds %s the first time a manually assembled key is sent", async (type) => {
  const { window, doc, posted } = openComposer();
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  if (type !== "send") {
    dispatch(window, { type: "setBusy", value: true });
    dispatch(window, { type: "steeringState", supported: true });
    dispatch(window, { type: "steerByDefault", value: type === "steerSend" });
  }
  input.value = keyboardKey;
  input.dispatchEvent(new window.InputEvent("input", { inputType: "insertText", data: keyboardKey.at(-1) }));
  expect(input.value === keyboardKey).toBe(true);
  click(window, doc.querySelector("#send-btn")!);
  expect(input.value.includes(keyboardKey)).toBe(false);
  expect(window.document.querySelector(".secret-strip")).toBeTruthy();
  expect(posted.some(message => ["send", "queueSend", "steerSend", "chatSecretAction"].includes(message.type))).toBe(false);
  click(window, doc.querySelector("#send-btn")!);
  const save = posted.find(message => message.type === "chatSecretAction" && message.action === "save");
  expect(save?.value === keyboardKey).toBe(true);
  dispatch(window, { type: "chatSecretResult", requestId: save?.requestId, status: "saved" });
  await vi.waitFor(() => expect(posted.some(message => message.type === type && String(message.text).includes("SUPABASE_SECRET_KEY"))).toBe(true));
  expect(posted.some(message => message.type === type && String(message.text).includes(keyboardKey))).toBe(false);
});

it.each(["voiceTranscript", "voiceSubmit", "drop", "insertReplacementText"])("hides a whole key delivered through %s", type => {
  const { window, doc, posted } = openComposer();
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  if (type === "drop") {
    const dataTransfer = new window.DataTransfer();
    dataTransfer.setData("text/plain", keyboardKey);
    const event = new window.Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
    input.dispatchEvent(event);
  } else if (type === "insertReplacementText") {
    input.value = keyboardKey;
    input.dispatchEvent(new window.InputEvent("input", { inputType: type, bubbles: true }));
  } else {
    dispatch(window, { type, text: keyboardKey, send: true });
  }
  expect(doc.querySelector(".secret-strip")?.textContent).toContain("SUPABASE_SECRET_KEY");
  expect(input.value.includes(keyboardKey)).toBe(false);
  expect(posted.some(message => ["send", "chatSecretAction"].includes(message.type))).toBe(false);
});

it("keeps known and named keys without a Not a key action", () => {
  const { window, doc } = openComposer();
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  pasteComposer(window, input, `APP_TOKEN=${probableKey}\n${keyboardKey}`);
  expect(doc.querySelectorAll(".secret-strip-row")).toHaveLength(2);
  expect(doc.querySelector(".secret-strip")?.textContent).not.toContain("Not a key");
});

it.each([true, false])("uses the allocated temporary name in the wire note (host allocation %s)", async hostAllocates => {
  const { window, doc, posted } = openComposer();
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  pasteComposer(window, input, probableKey);
  click(window, doc.querySelector("#send-btn")!);
  const save = posted.find(message => message.type === "chatSecretAction" && message.action === "save")!;
  expect(save).toMatchObject({ name: "TEMP_KEY_1", autoName: true });
  if (hostAllocates) dispatch(window, { type: "chatSecretResult", requestId: save.requestId, status: "saved", name: "TEMP_KEY_2" });
  else {
    dispatch(window, { type: "chatSecretResult", requestId: save.requestId, status: "exists", revision: "a".repeat(64) });
    await vi.waitFor(() => expect(posted.filter(message => message.action === "save")).toHaveLength(2));
    const retry = posted.filter(message => message.action === "save").at(-1)!;
    expect(retry).toMatchObject({ name: "TEMP_KEY_2", revision: undefined });
    dispatch(window, { type: "chatSecretResult", requestId: retry.requestId, status: "saved" });
  }
  await vi.waitFor(() => expect(posted.find(message => message.type === "send")?.text).toContain('name="TEMP_KEY_2"'));
  const wire = String(posted.find(message => message.type === "send")?.text);
  expect(wire).toContain("Rename the variable in place");
  expect(wire).toContain("Never read, print, or copy its value");
  expect(wire).toContain("Ask what the key is for");
  expect(wire.includes(probableKey)).toBe(false);
  const other = openCard(false);
  other.input.value = other.secrets.restore(wire).replace(/<afk-chat-secret[^>]+>[^<]+<\/afk-chat-secret>/g, "");
  other.secrets.refresh();
  expect(other.window.document.querySelector(".secret-strip")?.textContent).toContain("TEMP_KEY_2");
  expect(other.secrets.gate(vi.fn())).toBe(false);
});

it("restores only a guessed key and leaves it alone when sending this draft", () => {
  const { window, doc, posted } = openComposer();
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  input.value = probableKey;
  input.setSelectionRange(probableKey.length, probableKey.length);
  input.dispatchEvent(new window.InputEvent("input", { inputType: "insertText", data: probableKey }));
  const action = [...window.document.querySelectorAll<HTMLButtonElement>(".secret-strip button")]
    .find(button => button.textContent === "Not a key");
  expect(action).toBeTruthy();
  action!.click();
  expect(input.value === probableKey).toBe(true);
  expect(pasteComposer(window, input, probableKey)).toBe(false);
  click(window, doc.querySelector("#send-btn")!);
  expect(posted.some(message => message.type === "send" && message.text === probableKey)).toBe(true);
});

it("hides a value once called not a key when it is pasted under a key's name", () => {
  const { input, secrets, window } = openCard(false);
  secrets.paste(probableKey, false);
  [...window.document.querySelectorAll<HTMLButtonElement>(".secret-strip button")].find(button => button.textContent === "Not a key")!.click();
  expect(input.value === probableKey).toBe(true);
  input.value += "\n";
  input.setSelectionRange(input.value.length, input.value.length);
  secrets.paste("APP_TOKEN=" + probableKey, false);
  expect(input.value.split("\n")[1]!.includes(probableKey)).toBe(false);
  expect(window.document.querySelector(".secret-strip")?.textContent).toContain("APP_TOKEN");
});

it("keeps explicitly named copies of the same value independently editable and saveable", async () => {
  const { input, secrets, window, posted } = openCard(false);
  const url = ["postgres", "://user:", "R7pQ9m6C2a", "@db.example.invalid/app"].join("");
  secrets.paste(`Authorization: Bearer ${url}\nDATABASE_URL=${url}\nDIRECT_URL=${url}\nFetch ${url} again.`, false);
  const rows = [...window.document.querySelectorAll(".secret-strip-row")] as HTMLElement[];
  const names = rows.map(row => row.querySelector("code")?.textContent);
  expect(names).toEqual(["DATABASE_URL", "DIRECT_URL"]);
  const [first, second] = rows.map(row => row.querySelectorAll("code")[1].textContent);
  expect(first).not.toBe(second);
  expect(input.value === `Authorization: Bearer ${first}\nDATABASE_URL=${first}\nDIRECT_URL=${second}\nFetch ${first} again.`).toBe(true);
  rows[1].querySelector("button")!.click();
  const name = window.document.querySelector(".secret-strip-fields input");
  name.value = "READ_ONLY_URL";
  name.dispatchEvent(new window.Event("input"));
  window.document.querySelector(".secret-strip-fields button").click();
  const resume = vi.fn();
  expect(secrets.gate(resume)).toBe(true);
  for (const destination of ["DATABASE_URL", "READ_ONLY_URL"]) {
    const save = posted.at(-1);
    expect(save?.name === destination && save.value === url).toBe(true);
    secrets.result({ requestId: save.requestId, status: "saved" });
    await Promise.resolve();
    await Promise.resolve();
  }
  expect(resume).toHaveBeenCalledOnce();
});

it.each([
  ["xoxb", "1357924680-2468013579-" + "Za9hL4pT7m".repeat(2)],
  ["xoxp", "1357924680-2468013579-1234567890-" + "Za9hL4pT7m".repeat(3)],
])("recovers a %s token with a numeric sample from a longer saved mask", (prefix, body) => {
  const { input, secrets, window } = openCard(false);
  const token = [prefix, "-", body].join("");
  input.value = `Use ${prefix}-135••••• here.`;
  secrets.refresh();
  input.setSelectionRange(0, 0);
  secrets.paste(token, false);
  expect(input.value === `Use ${prefix}-135•••• here.`).toBe(true);
  expect(window.document.querySelectorAll(".secret-strip-row")).toHaveLength(1);
  expect(window.document.querySelector(".secret-strip-row button").textContent).toBe("Change");
});

it.each(["hidden", "other draft"])("keeps a bare paste in the composer when the card is %s", condition => {
  const { messages, field, secrets, draft, input } = openCard();
  if (condition === "hidden") messages.firstElementChild.hidden = true;
  else draft("next");
  const token = ["gh", "p_", ("Zy6R2vnT7q").repeat(4).slice(0, 36)].join("");
  expect(secrets.paste(token, false)).toBe(true);
  expect(field.value === "").toBe(true);
  expect(input.value).toBe("ghp_Zy6••••");
});

it("fills the visible card for the current conversation from a bare composer paste", () => {
  const { field, secrets, input } = openCard();
  const token = ["gh", "p_", ("Zy6R2vnT7q").repeat(4).slice(0, 36)].join("");
  expect(secrets.paste(token, false)).toBe(true);
  expect(field.value === token).toBe(true);
  expect(input.value).toBe("");
});

it("leaves an answer being typed in the card alone and hides the pasted key in the composer", () => {
  const { field, secrets, input, type } = openCard();
  type("half an answer");
  const token = ["gh", "p_", ("Zy6R2vnT7q").repeat(4).slice(0, 36)].join("");
  expect(secrets.paste(token, false)).toBe(true);
  expect(field.value).toBe("half an answer");
  expect(input.value).toBe("ghp_Zy6••••");
});

it("can edit a queued key referenced twice and send it with a new key", async () => {
  const { window, doc, posted } = openComposer();
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  dispatch(window, { type: "queuedSends", queueId: "queue", items: [`OLDER_TOKEN=${mask}${savedTag}\nRead ${mask}${savedTag} again.`] });
  click(window, doc.querySelector('[aria-label^="Edit queued message"]')!);
  expect(input.value).toBe(`OLDER_TOKEN=${mask}\nRead ${mask} again.`);
  input.setRangeText("\n", input.value.length, input.value.length, "end");
  pasteComposer(window, input, secondAssignment);
  click(window, doc.querySelector("#send-btn")!);
  const save = posted.find(msg => msg.type === "chatSecretAction" && msg.action === "save");
  expect(save?.name === "SECOND_TOKEN" && save.value === secondValue).toBe(true);
  dispatch(window, { type: "chatSecretResult", requestId: save?.requestId, status: "saved" });
  await Promise.resolve();
  await Promise.resolve();
  const send = posted.find(msg => msg.type === "send");
  expect(typeof send?.text === "string" && send.text.match(/name="OLDER_TOKEN"/g)?.length === 2).toBe(true);
});

function pasteComposer(window: ReturnType<typeof bootWebview>["window"], input: HTMLTextAreaElement, text: string) {
  const event = Object.assign(new window.Event("paste", { cancelable: true }), { clipboardData: { getData: () => text } });
  input.dispatchEvent(event as any);
  return event.defaultPrevented;
}

it.each([false, true])("masks all copies of a recognized value before insertion or attachment (long=%s)", long => {
  const { input, secrets, window } = openCard(false);
  const token = ["a8423db2", "7ac3", "44a6", "ad82", "643cb6b9f1d8"].join("-");
  const log = long ? "log line\n".repeat(4200) : "";
  const text = log + `POSTMARK_SERVER_TOKEN=${token}\nAuthorization: Bearer ${token}\n` +
    `https://example.invalid/x${token}y\nPOSTMARK_SERVER_TOKEN=${token}\nKeep the rest.`;
  const result = secrets.paste(text, long);
  expect((long ? result : input.value) === text.replaceAll(token, mask)).toBe(true);
  expect(input.value.includes(token)).toBe(false);
  expect(window.document.body.textContent.includes(token)).toBe(false);
  if (long) expect(input.value).toBe(mask);
});

it("masks embedded copies of a short recognized assignment without masking other text", () => {
  const { input, secrets } = openCard(false);
  const short = ["A7!xZ5+u", "B4%qR9-h"].join("");
  secrets.paste(`APP_TOKEN='${short}'\nBearer x${short}y, then A7!xZ5+u.`, false);
  expect(input.value === "APP_TOKEN='Key••••'\nBearer xKey••••y, then A7!xZ5+u.").toBe(true);
});

it("masks repeated large multiline keys within the attachment limit", () => {
  const { secrets } = openCard(false);
  const key = ["-----BEGIN ", "PRIVATE KEY-----\n", "Ab3Jx9/r".repeat(12_500),
    "\n-----END ", "PRIVATE KEY-----"].join("");
  let masked = false;
  try {
    masked = secrets.paste(assignment + "\n" + key + "\nSecond copy: " + key, true) ===
      "APP_TOKEN=Key••••\nPrivateKey••••\nSecond copy: PrivateKey••••";
  } catch { /* Do not include an interpolated credential in assertion output. */ }
  expect(masked).toBe(true);
});

it.each(["last dot", "closing parenthesis"])("keeps a one-character deletion of the %s from substituting another key", character => {
  const { input, secrets, window, posted } = openCard(false);
  secrets.paste(assignment + "\n" + secondAssignment, false);
  const [first, second] = input.value.split("\n").map((line: string) => line.split("=")[1]);
  expect(first).toBe(mask);
  input.value = character === "last dot" ? input.value.slice(0, -1) : input.value.replace(")", "");
  secrets.refresh();
  expect(window.document.querySelectorAll(".secret-strip-row")).toHaveLength(1);
  expect(second).toBe(numberedMask);
  expect(secrets.gate(() => {})).toBe(true);
  expect(posted.filter(message => message.action === "save").map(message => message.name)).toEqual(["APP_TOKEN"]);
  secrets.result({ requestId: posted.at(-1)?.requestId, status: "saved" });
});

it("removing a missing mask leaves its live counterpart in another draft", () => {
  const { input, secrets, window, posted, draft, confirmDraft } = openCard(false);
  draft("b");
  confirmDraft();
  secrets.paste(secondAssignment, false);
  const textB = input.value;
  expect(textB).toBe("SECOND_TOKEN=" + mask);
  draft("a");
  confirmDraft();
  input.value = "APP_TOKEN=" + mask;
  secrets.refresh();
  window.document.querySelector('[aria-label="Remove key"]').click();
  expect(input.value).toBe("APP_TOKEN=");
  draft("b");
  confirmDraft();
  input.value = textB;
  secrets.refresh();
  expect(window.document.querySelector(".secret-strip-row").textContent).toContain("SECOND_TOKEN");
  expect(secrets.gate(() => {})).toBe(true);
  const save = posted.find(message => message.action === "save");
  expect(save?.sessionId === "b" && save.value === secondValue).toBe(true);
  secrets.result({ requestId: save?.requestId, status: "saved" });
});

it("recovers several missing assignments in place, even in a different paste order", async () => {
  const { input, secrets, posted } = openCard(false);
  const stored = "APP_TOKEN='" + mask + "'\nKeep this instruction.\nSECOND_TOKEN=" + mask + "•";
  input.value = stored;
  secrets.refresh();
  input.setSelectionRange(0, 0);
  secrets.paste(secondAssignment + "\nexport APP_TOKEN='" + value + "'", false);
  expect(input.value === "APP_TOKEN='" + mask + "'\nKeep this instruction.\nSECOND_TOKEN=" + numberedMask).toBe(true);
  const done = new Promise<void>(resolve => { secrets.gate(resolve); });
  let save = posted.at(-1);
  expect(save?.name === "APP_TOKEN" && save.value === value).toBe(true);
  secrets.result({ requestId: save.requestId, status: "saved" });
  await Promise.resolve();
  await Promise.resolve();
  save = posted.at(-1);
  expect(save?.name === "SECOND_TOKEN" && save.value === secondValue).toBe(true);
  secrets.result({ requestId: save.requestId, status: "saved" });
  await done;
});

it("recovers bare keys in place when the paste contains only keys", () => {
  const { input, secrets, window } = openCard(false);
  const first = "gh" + "p_" + ("Zy6R2vnT7q").repeat(4).slice(0, 36);
  const second = "gh" + "p_" + ("Qp4uN3LfYd").repeat(4).slice(0, 36);
  input.value = "Use ghp_Zy6•••• here and ghp_Qp4•••• there.";
  const stored = input.value;
  secrets.refresh();
  input.setSelectionRange(0, 0);
  secrets.paste(first + " " + second, false);
  expect(input.value === stored).toBe(true);
  expect([...window.document.querySelectorAll(".secret-strip-row button")].filter(button => button.textContent === "Change")).toHaveLength(2);
});

it.each(["session", "sessionTarget"])("refreshes the strip’s save line when %s names another agent", type => {
  const { window, doc } = openComposer();
  dispatch(window, { type: "session", sessionId: "chat", provider: "grok", models: [] });
  const event = Object.assign(new window.Event("paste", { cancelable: true }), {
    clipboardData: { getData: () => assignment },
  });
  doc.querySelector("#input")!.dispatchEvent(event as any);
  const strip = doc.querySelector(".secret-strip")!;
  expect(strip.textContent).toContain("Saved when you send. Grok gets only the name.");
  dispatch(window, { type, sessionId: "chat", provider: "claude", models: [] });
  expect(strip.textContent).toContain("Saved when you send. Claude gets only the name.");
});

it("shows file, names and masks in rows with only the key’s own actions", () => {
  const { input, secrets, window, posted } = openCard(false);
  secrets.paste(assignment + "\n" + secondAssignment, false);
  const { document } = window;
  expect(document.querySelector(".secret-strip h3")?.textContent).toBe(".env.local");
  const rows = [...document.querySelectorAll(".secret-strip-row")] as HTMLElement[];
  expect(rows.map(row => [...row.querySelectorAll("code")].map(code => code.textContent)))
    .toEqual([["APP_TOKEN", mask], ["SECOND_TOKEN", numberedMask]]);
  expect([...rows[0].querySelectorAll("button")].map(button => button.textContent)).toEqual(["Change", "×"]);
  expect(document.querySelector(".secret-strip-copy").textContent).toBe("Saved when you send. First agent gets only the names.");
  rows[0].querySelector<HTMLButtonElement>('[aria-label="Remove key APP_TOKEN"]')!.click();
  expect(input.value).toBe("APP_TOKEN=\nSECOND_TOKEN=" + numberedMask);
  expect(document.querySelectorAll(".secret-strip-row")).toHaveLength(1);
  expect(secrets.wire(input.value).includes(value)).toBe(false);
  expect(posted).toHaveLength(0);
});

it("keeps the editor, caret and scroll while typing and regroups on Done", async () => {
  const { input, secrets, window, posted } = openCard(false);
  secrets.paste(assignment + "\n" + secondAssignment, false);
  const { document } = window;
  const list = document.querySelector(".secret-strip-list");
  list.querySelector(".secret-strip-row button").click();
  const [name, file] = list.querySelectorAll("input");
  expect(name).toBe(document.activeElement);
  file.focus();
  const files = posted.at(-1);
  expect(files).toMatchObject({ action: "files", file: ".env.local" });
  secrets.result({ requestId: files.requestId, status: "files", files: [".env.local", "app/.env.testing"] });
  await Promise.resolve();
  file.value = "app\\.env.testing ";
  file.setSelectionRange(3, 5);
  file.dispatchEvent(new window.Event("input"));
  list.scrollTop = 42;
  input.value += " then run it";
  secrets.refresh();
  expect(list.querySelector("h3").textContent).toBe(".env.local");
  expect(document.activeElement).toBe(file);
  expect([file.selectionStart, file.selectionEnd, list.scrollTop]).toEqual([3, 5, 42]);
  expect([...file.parentElement.querySelectorAll("option")].map((option: any) => option.value)).toEqual([".env.local", "app/.env.testing"]);
  document.querySelector(".secret-strip-fields button").click();
  expect([...list.querySelectorAll("h3")].map((el: any) => el.textContent)).toEqual(["app/.env.testing", ".env.local"]);
  expect(document.activeElement.closest(".secret-strip-row").textContent).toContain("APP_TOKEN");
  expect(list.querySelectorAll("input")).toHaveLength(0);
});

it.each([[0, "invalid name"], [1, "../notes.txt"]])("keeps one editor open and validates field %i on Send", async (field, invalid) => {
  const { secrets, window, posted } = openCard(false);
  secrets.paste(assignment + "\n" + secondAssignment, false);
  const { document } = window;
  document.querySelector(".secret-strip-row button").click();
  document.querySelector(".secret-strip-row button").click();
  const fields = document.querySelectorAll(".secret-strip-fields input");
  expect(fields).toHaveLength(2);
  expect(fields[0].value).toBe("SECOND_TOKEN");
  fields[field].value = invalid;
  fields[field].dispatchEvent(new window.Event("input"));
  document.querySelector(".secret-strip-fields button").click();
  document.querySelector('[aria-label="Remove key APP_TOKEN"]').click();
  expect(secrets.gate(() => { throw new Error("Invalid send resumed"); })).toBe(true);
  await Promise.resolve();
  expect(document.querySelector(".secret-strip-copy").textContent).toContain("Enter a variable name and a relative environment file");
  expect(posted).toHaveLength(0);
});

it.each([
  ["encrypted", false, "Encrypt this chat"],
  ["online", false, "The computer is offline"],
  ["newCheckout", true, "This send would create a new checkout"],
] as const)("shows the %s notice alongside the masked row and blocks saving", (field, state, notice) => {
  const { secrets, window, posted, availability } = openCard(false);
  availability[field] = state;
  secrets.paste(assignment, false);
  expect(secrets.gate(() => { throw new Error("Blocked send resumed"); })).toBe(true);
  const { document } = window;
  expect(document.querySelector(".secret-strip [role=status]").textContent).toContain(notice);
  if (field === "encrypted") {
    availability.connecting = true;
    secrets.refresh();
    expect(document.querySelector(".secret-strip [role=status]").textContent).toContain("Reconnecting. You can save this once connected.");
  }
  expect(document.querySelector(".secret-strip-row").textContent).toContain(mask);
  expect(document.querySelector(".secret-strip").textContent).not.toContain("Saved when you send");
  expect(posted).toHaveLength(0);
});

it("shows a failed save, then confirms replacement and shows the save receipt", async () => {
  const { input, secrets, window, posted, confirmations } = openCard(false);
  secrets.paste(assignment, false);
  const { document } = window;
  const reply = (result: Record<string, string>) => secrets.result({ requestId: posted.at(-1).requestId, ...result });
  secrets.gate(() => { throw new Error("Failed send resumed"); });
  reply({ status: "failed", reason: "Could not verify the saved value. Try again." });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(document.querySelector(".secret-strip [role=status]")?.textContent).toContain("Could not verify the saved value");
  expect(document.querySelector(".secret-strip-row").textContent).toContain(mask);
  const complete = new Promise<void>(resolve => { secrets.gate(resolve); });
  reply({ status: "exists", revision: "first-revision" });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(posted.at(-1).revision).toBe("first-revision");
  expect(confirmations[0]).toMatchObject({ title: "Replace the existing value?" });
  reply({ status: "saved" });
  await complete;
  expect(document.querySelector(".secret-save-receipt").textContent).toBe("APP_TOKEN saved in .env.local");
  expect(secrets.wire(input.value)).toContain('<afk-chat-secret name="APP_TOKEN" file=".env.local"');
  expect(secrets.wire(input.value).includes(value)).toBe(false);
});

it("reserves an unavailable mask in the composer before restoring a queued key", () => {
  const { input, secrets, window } = openCard(false);
  input.value = "APP_TOKEN=" + mask;
  const queued = secrets.restore("OLDER_TOKEN=" + mask + savedTag);
  expect(queued.startsWith("OLDER_TOKEN=" + numberedMask)).toBe(true);
  input.value = queued.replace(/<afk-chat-secret[^>]+>[^<]+<\/afk-chat-secret>/g, "") + "\n\n" + input.value;
  secrets.refresh();
  expect(window.document.querySelector(".secret-strip").textContent).toContain("Paste it again");
  expect(secrets.wire(input.value).match(/<afk-chat-secret /g)).toHaveLength(1);
  expect(window.document.querySelector('.secret-strip-row [aria-label="Remove key"]').parentElement.parentElement.textContent).toContain(mask);
  window.document.querySelector('.secret-strip-row [aria-label="Remove key"]').click();
  expect(window.document.querySelectorAll(".secret-strip-row")).toHaveLength(1);
  expect(window.document.querySelector(".secret-strip-row").textContent).toContain("OLDER_TOKEN");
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
  button("Change").click();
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
  expect(window.document.querySelector(".secret-strip").textContent).toContain("Saved when you send");
});

it("attaches sanitized long text immediately and removes only the composer mask", () => {
  const { input, secrets, window } = openCard(false);
  input.value = "Summarize this log";
  input.setSelectionRange(input.value.length, input.value.length);
  const log = "log line\n".repeat(4200);
  const attachment = secrets.paste(log + assignment + "\nEnd.", true);
  expect(attachment === log + "APP_TOKEN=" + mask + "\nEnd.").toBe(true);
  window.document.querySelector('[aria-label="Remove key APP_TOKEN"]').click();
  expect(secrets.gate(() => {})).toBe(false);
  expect(input.value === "Summarize this log").toBe(true);
});

it("leaves ordinary paste to the browser on hosts without the secret capability", () => {
  const { window, doc, posted } = openComposer(false);
  const event = Object.assign(new window.Event("paste", { cancelable: true }), { clipboardData: { getData: () => assignment } });
  doc.querySelector("#input")!.dispatchEvent(event as any);
  expect(event.defaultPrevented).toBe(false);
  expect(doc.querySelector(".secret-strip")).toBeNull();
  expect(posted.some(message => message.type === "chatSecretAction")).toBe(false);
});

it("refuses a long protected paste while opening and accepts a clean retry", () => {
  const { window, doc, posted } = openComposer();
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  click(window, doc.querySelector("#new-btn")!);
  input.value = "Existing text";
  input.setSelectionRange(2, 6);
  const log = "log line\n".repeat(4200);
  const event = () => Object.assign(new window.Event("paste", { cancelable: true }), {
    clipboardData: { getData: () => log + assignment },
  });
  const blocked = event();
  input.dispatchEvent(blocked as any);
  expect(blocked.defaultPrevented).toBe(true);
  expect(input.value).toBe("Existing text");
  expect([input.selectionStart, input.selectionEnd]).toEqual([2, 6]);
  expect(doc.querySelector(".secret-strip")).toBeNull();
  expect(posted.some(message => message.type === "pasteText")).toBe(false);
  expect(doc.body.textContent).toContain("Wait for the conversation to finish opening. Try pasting it again.");
  dispatch(window, { type: "clearMessages" });
  dispatch(window, { type: "sessionName", sessionId: "next", cwd: "/repo", name: "New session", newChat: true });
  dispatch(window, { type: "sessions", activeId: "next", entries: [{ id: "next", cwd: "/repo" }] });
  dispatch(window, { type: "setBusy", value: false });
  input.setSelectionRange(input.value.length, input.value.length);
  input.dispatchEvent(event() as any);
  const staged = posted.find(message => message.type === "pasteText");
  expect(staged?.sessionId === "next" && staged.text === log + "APP_TOKEN=" + mask).toBe(true);
  expect(input.value).toBe("Existing text" + mask);
  expect(doc.querySelectorAll(".secret-strip-row")).toHaveLength(1);
  dispatch(window, { type: "pasteTextSettled", pasteId: staged?.pasteId, attached: true });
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

it.each(["editor", "desktop main", "desktop close", "desktop pane"])("hands the host a masked copy from %s", surface => {
  const desktop = surface !== "editor";
  const editor = !desktop || surface === "desktop pane";
  const saveMainDraft = vi.fn();
  const close = vi.fn().mockResolvedValue(true);
  const { window, doc, posted } = bootWebview({ vscode: !desktop, beforeScripts(window) {
    if (editor) window.document.body.dataset.editorChat = "true";
    if (desktop) {
      Object.assign(window, { grokDesktopShell: true, grokDesktopConversations: { close, saveMainDraft } });
      const button = window.document.createElement("button");
      button.id = "desk-conversation-close";
      window.document.body.append(button);
    }
    window.eval(source("chat-secret-formats.js"));
    window.eval(source("chat-secrets.js"));
  } });
  dispatch(window, { type: "initialState", capabilities: { chatSecrets: true } });
  if (editor) dispatch(window, { type: "editorChatBinding", sessionId: "chat" });
  dispatch(window, { type: "sessionName", sessionId: "chat", cwd: "/repo" });
  if (editor) dispatch(window, { type: "editorChatBound", binding: 1 });
  if (surface === "desktop main") dispatch(window, { type: "desktopMainDraftScope", sessionId: "chat" });
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  input.value = assignment;
  input.setSelectionRange(3, 3);
  input.dispatchEvent(new window.InputEvent("input", { inputType: "insertText", data: value.at(-1) }));
  if (surface === "desktop close") click(window, doc.querySelector("#desk-conversation-close")!);
  const snapshot = surface === "desktop pane" ? (window as any).__grokLockPaneForPromotion() : undefined;
  const stored = surface === "editor" ? posted.findLast(message => message.type === "editorChatDraft")?.text
    : surface === "desktop main" ? saveMainDraft.mock.lastCall?.[1]
    : surface === "desktop close" ? close.mock.lastCall?.[0]?.text
    : snapshot?.text;
  expect(stored === "APP_TOKEN=" + mask).toBe(true);
  expect(input.value === assignment).toBe(true);
  expect(input.selectionStart).toBe(3);
});

it("recovers one saved draft mask without binding it to a different hidden value", () => {
  const { input, secrets } = openCard(false);
  secrets.paste(assignment, false);
  input.value += "\n" + secondAssignment;
  const stored = secrets.safeDraft(input.value);
  const restored = openCard(false);
  restored.input.value = stored;
  restored.input.setSelectionRange(0, 0);
  restored.secrets.paste(assignment, false);
  expect(restored.input.value).toBe("APP_TOKEN=" + mask + "\nSECOND_TOKEN=" + numberedMask);
  expect(restored.window.document.querySelectorAll(".secret-strip-row")).toHaveLength(2);
  const resume = vi.fn();
  expect(restored.secrets.gate(resume)).toBe(true);
  expect(restored.posted).toHaveLength(0);
  expect(resume).not.toHaveBeenCalled();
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

it("hides a key pasted before the computer says what it can do, and holds Send until then", () => {
  const { window, doc, posted } = bootWebview({ vscode: true, beforeScripts(window) {
    window.eval(source("chat-secret-formats.js"));
    window.eval(source("chat-secrets.js"));
  } });
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  input.focus();
  input.dispatchEvent(Object.assign(new window.Event("paste", { cancelable: true }), { clipboardData: { getData: () => assignment + "\nKeep this." } }) as any);
  expect(input.value === "APP_TOKEN=" + mask + "\nKeep this.").toBe(true);
  click(window, doc.querySelector<HTMLElement>("#send-btn")!);
  expect(posted.some((message: any) => message.type === "send" || message.action === "save")).toBe(false);
  dispatch(window, { type: "initialState", capabilities: { chatSecrets: true } });
  expect(input.value.includes(value)).toBe(false);
  expect(doc.querySelector(".secret-strip-row")?.textContent).toContain("APP_TOKEN");
});

it("gives the pasted text back when the computer is too old to save keys", () => {
  const { window, doc } = bootWebview({ vscode: true, beforeScripts(window) {
    window.eval(source("chat-secret-formats.js"));
    window.eval(source("chat-secrets.js"));
  } });
  const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
  const text = "Keep the introduction.\n" + assignment + "\nKeep the rest.";
  input.focus();
  input.dispatchEvent(Object.assign(new window.Event("paste", { cancelable: true }), { clipboardData: { getData: () => text } }) as any);
  expect(input.value.includes(value)).toBe(false);
  dispatch(window, { type: "initialState", capabilities: {} });
  expect(input.value === text).toBe(true);
  expect(doc.querySelector(".secret-strip")).toBeNull();
});

it("leaves a pasted key in the message box when two cards ask for its name", () => {
  const { messages, secrets, request, window, input } = openCard(false);
  const neon = ["napi", "_", "83ea0b62c7f1d94a".repeat(4)].join("");
  const card = { ...request, id: "one", name: "NEON_API_KEY", file: ".env.test" };
  const fields = () => [...messages.querySelectorAll('input[type="password"]')].map((field: any) => field.value.length);
  secrets.sync({ sessionId: "session", cards: [card, { ...card, id: "two", file: ".env.production" }] });
  expect(secrets.paste(neon, false)).toBe(true);
  expect(fields()).toEqual([0, 0]);
  expect(window.document.querySelector(".secret-strip")?.textContent).toContain("NEON_API_KEY");
  input.value = "";
  secrets.sync({ sessionId: "session", cards: [card] });
  secrets.paste(neon, false);
  expect(fields()).toEqual([neon.length]);
});
