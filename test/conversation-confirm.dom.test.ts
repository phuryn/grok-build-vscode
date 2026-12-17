import { expect, it } from "vitest";
import { bootWebview, click, dispatch, type Harness } from "./webview-harness";

async function checkConfirmation(h: Harness, selector: string, wording: RegExp, message: object) {
  const action = h.doc.querySelector(selector)!;
  expect(action).toBeTruthy();
  const actions = () => h.posted.filter(message => message.type !== "composerFocus");
  const before = actions();
  const transcript = h.doc.getElementById("messages")!.textContent;
  const input = h.doc.getElementById("input") as HTMLTextAreaElement;
  input.value = "My draft";
  for (const answer of ["Cancel", "Accept"]) {
    click(h.window, action);
    const dialogs = h.doc.querySelectorAll(".confirm-overlay");
    expect(dialogs).toHaveLength(1);
    expect(dialogs[0].textContent).toMatch(wording);
    expect(actions()).toEqual(before);
    const buttons = [...dialogs[0].querySelectorAll(".confirm-btn")];
    click(h.window, answer === "Cancel" ? buttons.find(button => button.textContent === "Cancel")! : buttons.at(-1)!);
    await Promise.resolve();
    expect(h.doc.querySelector(".confirm-overlay")).toBeNull();
    expect(h.doc.getElementById("messages")!.textContent).toBe(transcript);
    expect(input.value).toBe("My draft");
    expect(actions()).toEqual(answer === "Cancel" ? before : [...before, message]);
  }
}

it.each(["claude", "codex", "muse", "agy"])("%s asks before each new-chat action in the view that clicked", async provider => {
  const h = bootWebview({ remote: true });
  dispatch(h.window, { type: "providerState", providers: [{ id: provider, connected: true }] });
  dispatch(h.window, { type: "session", sessionId: "source", provider, models: [] });
  dispatch(h.window, { type: "sessionName", sessionId: "source", name: "Source", cwd: "/repo", turnForkSupported: true });
  dispatch(h.window, { type: "userMessage", text: "First prompt", forkBefore: "afk:first-prompt" });
  dispatch(h.window, { type: "agentStart" });
  dispatch(h.window, { type: "messageChunk", text: "Reply", messageId: "reply" });
  dispatch(h.window, { type: "agentEnd", forkPoint: "reply" });
  dispatch(h.window, { type: "userMessage", text: "Second prompt", forkBefore: "reply" });
  dispatch(h.window, { type: "setBusy", value: false });
  const fork = provider === "agy" ? /Images and non-command tool output/ :
    provider === "codex" ? /current chat stays in history.*running agent stops/ : /current chat stays as it is/;
  await checkConfirmation(h, '.msg.agent .msg-fork-btn', fork,
    { type: "forkAtReply", sessionId: "source", messageId: "reply" });
  await checkConfirmation(h, '.msg.user .msg-fork-btn[data-message-id="reply"]', fork,
    { type: "forkAtReply", sessionId: "source", messageId: "reply", draft: "Second prompt" });
  await checkConfirmation(h, '.msg-fork-btn[data-message-id="afk:first-prompt"]', /empty chat.*current chat stays as it is/,
    { type: "forkAtReply", sessionId: "source", messageId: "afk:first-prompt", draft: "First prompt" });
  await h.window.happyDOM.close();
});

it("Grok Edit and Rewind each warn about removed messages and files before posting", async () => {
  const h = bootWebview({ vscode: true });
  dispatch(h.window, { type: "initialState", capabilities: { rewindConfirmation: true } });
  dispatch(h.window, { type: "session", sessionId: "source", provider: "grok", models: [] });
  dispatch(h.window, { type: "sessionName", sessionId: "source", name: "Source", cwd: "/repo" });
  for (let i = 0; i < 2; i++) {
    dispatch(h.window, { type: "userMessage", text: `Prompt ${i}` });
    dispatch(h.window, { type: "agentStart" });
    dispatch(h.window, { type: "messageChunk", text: `Reply ${i}` });
    dispatch(h.window, { type: "agentEnd" });
  }
  dispatch(h.window, { type: "setBusy", value: false });
  await checkConfirmation(h, ".msg-edit-btn:not([hidden])", /Remove the reply.*file changes/i,
    { type: "editLastMessage", userBubbleIndex: 1, totalUserBubbles: 2, text: "Prompt 1", confirmed: true, sessionId: "source" });
  await checkConfirmation(h, ".msg-rewind-btn:not([hidden])", /Remove this message and everything after it.*file changes/i,
    { type: "rewindSession", userBubbleIndex: 0, totalUserBubbles: 2, text: "Prompt 0", confirmed: true, sessionId: "source" });
  await h.window.happyDOM.close();
});
