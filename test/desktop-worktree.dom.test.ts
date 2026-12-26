import { expect, it } from "vitest";
import { bootWebview, click, dispatch } from "./webview-harness";

function openDesktop(remote = false) {
  const h = bootWebview({ remote, beforeScripts(window) { (window as any).grokDesktopShell = !remote; } });
  dispatch(h.window, { type: "appPurpose", value: "coding" });
  dispatch(h.window, { type: "session", sessionId: "chat", provider: "grok", models: [] });
  dispatch(h.window, { type: "sessionName", sessionId: "chat", name: "New session", cwd: "/project" });
  return h;
}

const options = { type: "desktopWorktreeState", state: "options", sessionId: "chat",
  canChoose: true, canContinue: false, where: "project", managed: false };

it.each([[false, false], [false, true], [true, false], [true, true]])(
  "uses Where for a dictated first send (remote: %s, chose worktrees in setup: %s)", (remote, chosen) => {
  const h = openDesktop(remote);
  dispatch(h.window, { type: "initialState", appPurpose: "coding", capabilities: { remoteChatDetailSettings: true },
    worktreesEnabled: true,
    chatSetup: { worktreesEnabled: true, worktreesAvailable: true } });
  dispatch(h.window, { type: "providerState", providers: [{ id: "grok", connected: true }] });
  dispatch(h.window, { type: "initialized", info: { provider: "grok", version: "1.0.5" } });
  dispatch(h.window, { type: "session", sessionId: "chat", provider: "grok", models: [] });
  dispatch(h.window, { type: "setBusy", value: false });
  dispatch(h.window, { ...options, remoteOptions: remote, where: "worktree" });
  if (chosen) h.doc.querySelector<HTMLInputElement>('#chat-setup input[value="worktrees"]')!.click();
  dispatch(h.window, { type: "voiceSubmit", text: "Review the checkout" });

  expect(h.posted.filter(msg => ["send", "desktopWorktree", "completeChatSetup"].includes(msg.type))).toEqual([
    expect.objectContaining({ type: "completeChatSetup", reason: "sent", purpose: "worktrees", purposeChanged: false,
      ...(!chosen ? { skipped: true } : {}) }),
    { type: "desktopWorktree", action: "send", sessionId: "chat", text: "Review the checkout",
      ...(remote ? { submissionId: expect.any(String) } : {}) },
  ]);
  const input = h.doc.querySelector<HTMLTextAreaElement>("#input")!;
  expect(input.value).toBe("Review the checkout");
  dispatch(h.window, { type: "desktopWorktreeState", state: "done", sessionId: "chat" });
  expect(input.value).toBe("Review the checkout");
  expect(input.readOnly).toBe(false);
});

it.each([false, true])("holds a dictated first prompt before it creates a worktree (remote: %s)", (remote) => {
  const h = openDesktop(remote);
  dispatch(h.window, { type: "initialState", appPurpose: "coding", capabilities: { remoteChatDetailSettings: true },
    worktreesEnabled: true, chatSetup: { worktreesEnabled: true, worktreesAvailable: true, required: true, reportActivity: true } });
  dispatch(h.window, { type: "providerState", providers: [{ id: "grok", connected: true }] });
  dispatch(h.window, { type: "initialized", info: { provider: "grok" } });
  dispatch(h.window, { type: "session", sessionId: "chat", provider: "grok", models: [] });
  dispatch(h.window, { type: "setBusy", value: false });
  dispatch(h.window, { ...options, remoteOptions: remote, where: "worktree" });
  dispatch(h.window, { type: "voiceSubmit", text: "Review the checkout" });
  expect(h.posted.filter(({ type }) => ["send", "completeChatSetup", "desktopWorktree"].includes(type))).toEqual([]);
  expect(h.posted).toContainEqual({ type: "chatSetupActivity", activity: "send_held" });
  expect(h.doc.querySelector<HTMLTextAreaElement>("#input")!.value).toBe("Review the checkout");
  h.doc.querySelector<HTMLInputElement>('#chat-setup input[value="worktrees"]')!.click();
  click(h.window, h.doc.getElementById("send-btn")!);
  expect(h.posted.filter(({ type }) => ["send", "completeChatSetup", "desktopWorktree"].includes(type))).toEqual([
    expect.objectContaining({ type: "completeChatSetup", purpose: "worktrees" }),
    { type: "desktopWorktree", action: "send", sessionId: "chat", text: "Review the checkout",
      ...(remote ? { submissionId: expect.any(String) } : {}) },
  ]);
});

it("chooses Where using a composer chip and preserves a cancelled first message", () => {
  const h = openDesktop();
  const chip = h.doc.querySelector<HTMLButtonElement>("#where-btn")!;
  expect(chip.hidden).toBe(true);
  dispatch(h.window, options);
  expect(chip.hidden).toBe(false);
  expect(chip.parentElement?.id).toBe("new-chat-top-row");
  expect(h.doc.getElementById("new-project-btn")).toBeNull();
  const getInput = () => h.doc.querySelector<HTMLTextAreaElement>("#input")!;
  expect(chip.textContent).toBe("Project folder");
  // No chevron with a mouse, like the model and mode beside it.
  expect(chip.querySelectorAll("svg")).toHaveLength(1);
  click(h.window, chip);
  click(h.window, [...h.doc.querySelectorAll("#where-popover button")].find(el => el.querySelector(".where-item-label")?.textContent === "New worktree")!);
  expect(h.posted).toContainEqual({ type: "desktopWorktree", action: "where", sessionId: "chat", where: "worktree" });
  getInput().value = "Create a report";
  click(h.window, h.doc.querySelector("#send-btn")!);
  expect(h.posted).toContainEqual({ type: "desktopWorktree", action: "send", sessionId: "chat", text: "Create a report" });
  expect(h.posted.some(msg => msg.type === "send")).toBe(false);
  dispatch(h.window, { type: "desktopWorktreeState", sessionId: "chat", state: "copyingFiles" });
  expect(h.doc.querySelector("#running-work #worktree-progress")?.textContent).toContain("Copying worktree files");
  click(h.window, h.doc.querySelector("#worktree-progress button")!);
  expect(h.posted).toContainEqual({ type: "desktopWorktree", action: "cancel", sessionId: "chat" });
  dispatch(h.window, { type: "desktopWorktreeState", sessionId: "chat", state: "done" });
  expect(getInput().value).toBe("Create a report");
  expect(getInput().readOnly).toBe(false);
  expect(h.doc.querySelector(".session-context-banner")).toBeNull();
  expect(h.doc.getElementById("worktree-progress")?.hidden).toBe(true);
  click(h.window, h.doc.querySelector("#send-btn")!);
  dispatch(h.window, { type: "desktopWorktreeState", sessionId: "chat", state: "done", sent: true });
  dispatch(h.window, { ...options, canChoose: false, managed: true });
  expect(getInput().value).toBe("");
  expect(chip.hidden).toBe(true);
  dispatch(h.window, { ...options, canChoose: false, managed: false });
  expect(chip.hidden).toBe(true);
});

it("hides Where outside Coding and leaves a phone on its ordinary send path", () => {
  const h = openDesktop();
  dispatch(h.window, options);
  dispatch(h.window, { type: "appPurpose", value: "knowledge" });
  expect((h.doc.querySelector("#where-btn") as HTMLButtonElement).hidden).toBe(true);
  const phone = openDesktop(true);
  dispatch(phone.window, { ...options, where: "worktree" });
  expect((phone.doc.querySelector("#where-btn") as HTMLButtonElement).hidden).toBe(true);
  (phone.doc.querySelector("#input") as HTMLTextAreaElement).value = "Send from phone";
  click(phone.window, phone.doc.querySelector("#send-btn")!);
  expect(phone.posted.some(msg => msg.type === "send" && msg.text === "Send from phone")).toBe(true);
  expect(phone.posted.some(msg => msg.type === "desktopWorktree")).toBe(false);
});

it.each([false, true])("shows one recovery banner and offers recreation only when advertised (VS Code: %s)", (vscode) => {
  const h = vscode ? bootWebview({ vscode: true }) : openDesktop();
  const missing = { type: "desktopWorktreeState", state: "missing", sessionId: "previous" };
  dispatch(h.window, { ...missing, canRecreate: true });
  expect(h.doc.querySelector(".session-context-banner")?.textContent).toContain("Recreate the folder from the branch");
  dispatch(h.window, { ...missing, canRecreate: false });
  expect(h.doc.querySelectorAll(".session-context-banner")).toHaveLength(1);
  expect(h.doc.querySelector(".session-context-banner")?.textContent).not.toContain("Recreate");
  click(h.window, h.doc.querySelector(".session-context-banner button")!);
  expect(h.posted).toContainEqual({ type: "desktopWorktree", action: "useProject", sessionId: "previous" });
});

it("uses the same chip in VS Code and clears the draft only after the handoff", () => {
  const h = bootWebview({ vscode: true });
  dispatch(h.window, { type: "appPurpose", value: "coding" });
  dispatch(h.window, { type: "session", sessionId: "chat", provider: "codex", models: [] });
  dispatch(h.window, { type: "sessionName", sessionId: "chat", name: "New session", cwd: "/project" });
  const input = h.doc.querySelector<HTMLTextAreaElement>("#input")!;
  const where = h.doc.querySelector<HTMLButtonElement>("#where-btn")!;
  expect(where.hidden).toBe(true);
  dispatch(h.window, { ...options, where: "worktree" });
  expect(where.textContent).toBe("New worktree");
  expect(where.hidden).toBe(false);
  input.value = "First prompt";
  click(h.window, h.doc.querySelector("#send-btn")!);
  expect(h.posted).toContainEqual({ type: "desktopWorktree", action: "send", sessionId: "chat", text: "First prompt" });
  dispatch(h.window, { type: "desktopWorktreeState", sessionId: "chat", state: "starting" });
  expect(input.value).toBe("First prompt");
  expect(h.doc.querySelector("#worktree-progress .running-work-label")?.textContent).toBe("Starting in the worktree");
  const waiting = { type: "desktopWorktreeState", sessionId: "chat", state: "starting", cancellable: true, waitingForWindow: true };
  dispatch(h.window, waiting);
  const banner = h.doc.querySelector("#worktree-progress")!;
  expect(banner.querySelector('.running-work-label')?.textContent).toBe(
    "Waiting for the new window. If VS Code shows Restricted Mode there, click Manage, then Trust.",
  );
  click(h.window, banner.querySelector("button")!);
  expect(h.posted).toContainEqual({ type: "desktopWorktree", action: "cancel", sessionId: "chat" });
  dispatch(h.window, { type: "desktopWorktreeState", sessionId: "chat", state: "done" });
  expect(input.value).toBe("First prompt");
  expect(input.readOnly).toBe(false);
  click(h.window, h.doc.querySelector("#send-btn")!);
  dispatch(h.window, waiting);
  const timeout = "AFK Pilot didn't start in the new window, so your message is back here. If VS Code showed Restricted Mode there, trust the worktrees folder once in AFK Pilot Settings, then send again.";
  dispatch(h.window, { type: "desktopWorktreeState", sessionId: "chat", state: "failed", text: timeout });
  expect(h.doc.querySelector(".msg.error")?.textContent).toBe(timeout);
  expect(h.doc.querySelector(".session-context-banner")).toBeNull();
  expect(h.doc.getElementById("worktree-progress")?.hidden).toBe(true);
  expect(input.value).toBe("First prompt");
  expect(input.readOnly).toBe(false);
  click(h.window, h.doc.querySelector("#send-btn")!);
  dispatch(h.window, { type: "desktopWorktreeState", sessionId: "chat", state: "done", sent: true,
    windowStatus: "Session started in a new window." });
  expect(input.value).toBe("");
  expect(input.readOnly).toBe(false);
  expect(h.doc.querySelectorAll(".session-context-banner")).toHaveLength(1);
  expect(h.doc.querySelector(".session-context-banner")?.textContent).toBe("Session started in a new window.");
  dispatch(h.window, { type: "clearMessages" });
  expect(h.doc.querySelector(".session-context-banner")).toBeNull();
});

it("keeps the worktree destination explicit when the agent has no native fork", () => {
  const h = openDesktop();
  dispatch(h.window, { type: "providerState", providers: [{ id: "deepseek", connected: true }] });
  dispatch(h.window, { type: "session", sessionId: "chat", provider: "deepseek", models: [] });
  dispatch(h.window, { type: "sessionName", sessionId: "chat", name: "Original", cwd: "/project", hasHistory: true });
  dispatch(h.window, { ...options, canChoose: false, canContinue: true });
  click(h.window, h.doc.querySelector(".rail-menu-btn")!);
  click(h.window, [...h.doc.querySelectorAll(".rail-menu-item")].find(el => el.textContent?.includes("Continue in a new chat"))!);
  expect(h.posted.some(msg => msg.type === "desktopWorktree")).toBe(false);
  const destinations = [...h.doc.querySelectorAll("#gear-popover .toolbar-popover-item")];
  expect(destinations).toHaveLength(1);
  expect(destinations[0].textContent).toContain("Continue in a new worktree");
  click(h.window, destinations[0]);
  expect(h.posted).toContainEqual({ type: "desktopWorktree", action: "preview", sessionId: "chat" });
});

it.each([true, false])("lists uncommitted files and sends the selected move choice (%s)", async (move) => {
  const h = openDesktop();
  dispatch(h.window, { type: "sessionName", sessionId: "chat", name: "Original", cwd: "/project", hasHistory: true });
  dispatch(h.window, { ...options, canChoose: false, canContinue: true });
  click(h.window, h.doc.querySelector(".rail-menu-btn")!);
  click(h.window, [...h.doc.querySelectorAll(".rail-menu-item")].find(el => el.textContent?.includes("Continue in a new chat"))!);
  click(h.window, [...h.doc.querySelectorAll("#gear-popover .toolbar-popover-item")].find(el => el.textContent?.includes("Continue in a new worktree"))!);
  expect(h.posted).toContainEqual({ type: "desktopWorktree", action: "preview", sessionId: "chat" });
  dispatch(h.window, { type: "desktopWorktreeState", state: "files", sessionId: "chat", files: ["src/main.ts", "notes.txt"] });
  const dialog = h.doc.querySelector(".confirm-panel")!;
  expect(dialog.textContent).toContain("src/main.ts");
  expect(dialog.textContent).toContain("notes.txt");
  const checkbox = dialog.querySelector<HTMLInputElement>("input[type=checkbox]")!;
  expect(checkbox.checked).toBe(true);
  checkbox.checked = move;
  click(h.window, dialog.querySelector(".confirm-primary")!);
  await Promise.resolve();
  expect(h.posted).toContainEqual({ type: "desktopWorktree", action: "continue", sessionId: "chat", moveChanges: move });
});

it.each(["vscode", "desktop", "phone"] as const)("shows Where on its own before sending and hides it in a managed chat on %s", surface => {
  const h = surface === "vscode" ? bootWebview({ vscode: true }) : openDesktop(surface === "phone");
  if (surface === "vscode") {
    dispatch(h.window, { type: "appPurpose", value: "coding" });
    dispatch(h.window, { type: "session", sessionId: "chat", provider: "codex", models: [] });
    dispatch(h.window, { type: "sessionName", sessionId: "chat", name: "New session", cwd: "/project" });
  }
  const where = h.doc.querySelector<HTMLButtonElement>("#where-btn")!;
  const frame = { ...options, remoteOptions: surface === "phone" };
  dispatch(h.window, frame);
  expect(where.hidden).toBe(false);
  expect(where.parentElement?.id).toBe("new-chat-top-row");
  expect(where.textContent).toBe("Project folder");
  expect(h.doc.getElementById("new-project-btn")).toBeNull();
  dispatch(h.window, { type: "userMessage", text: "Start the chat" });
  expect(where.hidden).toBe(true);
  dispatch(h.window, { ...frame, canChoose: false, managed: true });
  expect(where.hidden).toBe(true);
  expect(where.hasAttribute("role")).toBe(false);
});

it("sends and cancels using the advertised remote Where choice, and shows the missing-folder actions", () => {
  const h = openDesktop(true);
  const where = h.doc.querySelector<HTMLButtonElement>("#where-btn")!;
  dispatch(h.window, { ...options, remoteOptions: true, canChoose: false });
  expect(where.hidden).toBe(true);
  dispatch(h.window, { ...options, remoteOptions: true });
  expect(where.hidden).toBe(false);
  click(h.window, where);
  click(h.window, [...h.doc.querySelectorAll("#where-popover button")].find(el => el.querySelector(".where-item-label")?.textContent === "New worktree")!);
  const input = h.doc.querySelector<HTMLTextAreaElement>("#input")!;
  input.value = "First worktree message";
  click(h.window, h.doc.querySelector("#send-btn")!);
  expect(h.posted).toContainEqual({ type: "desktopWorktree", action: "send", sessionId: "chat", text: input.value,
    submissionId: expect.any(String) });
  expect(h.posted.some(msg => msg.type === "send")).toBe(false);
  dispatch(h.window, { type: "desktopWorktreeState", sessionId: "chat", state: "copyingFiles" });
  click(h.window, h.doc.querySelector("#worktree-progress button")!);
  expect(h.posted).toContainEqual({ type: "desktopWorktree", action: "cancel", sessionId: "chat" });
  dispatch(h.window, { type: "desktopWorktreeState", sessionId: "chat", state: "done" });
  expect(input.value).toBe("First worktree message");
  expect(input.readOnly).toBe(false);

  dispatch(h.window, { type: "desktopWorktreeState", sessionId: "chat", state: "missing", canRecreate: true });
  const actions = [...h.doc.querySelectorAll(".session-context-banner button")];
  expect(actions.map(button => button.textContent)).toEqual(["Recreate the folder from the branch", "Continue in the project folder"]);
  click(h.window, actions[1]);
  expect(h.posted).toContainEqual({ type: "desktopWorktree", action: "useProject", sessionId: "chat" });
});

it.each(["The frame was refused.", "Device offline."])("keeps the first worktree draft editable after a relay refusal: %s", reason => {
  const h = openDesktop(true);
  dispatch(h.window, { ...options, remoteOptions: true });
  click(h.window, h.doc.querySelector("#where-btn")!);
  click(h.window, [...h.doc.querySelectorAll("#where-popover button")].find(el => el.querySelector(".where-item-label")?.textContent === "New worktree")!);
  const input = h.doc.querySelector<HTMLTextAreaElement>("#input")!;
  const send = h.doc.querySelector<HTMLButtonElement>("#send-btn")!;
  input.value = "First worktree message";
  click(h.window, send);
  expect(input.readOnly).toBe(true);
  const submissionId = h.posted.find(msg => msg.type === "desktopWorktree" && msg.action === "send")?.submissionId;
  expect(h.posted.some(msg => msg.type === "send")).toBe(false);
  expect(typeof submissionId).toBe("string");
  dispatch(h.window, { type: "error", from: "relay", submissionId: "another-request", text: reason });
  expect(input.readOnly).toBe(true);
  dispatch(h.window, { type: "error", from: "relay", submissionId, text: reason });
  expect(input.readOnly).toBe(false);
  expect(input.value).toBe("First worktree message");
  expect(send.disabled).toBe(false);
  expect(h.doc.querySelector(".msg.error:last-child")?.textContent).toContain("AFK Pilot: desktopWorktree failed — " + reason);
});

it.each([[true, false, false, false], [false, false, false, false], [true, true, false, false], [false, true, false, false],
  [true, false, true, false], [false, false, true, false], [false, false, true, true]])("spends only an accepted background worktree send (sent=%s, revisit=%s, remote=%s, relay refusal=%s)", (sent, revisit, remote, relayRefusal) => {
  const h = bootWebview({ remote, beforeScripts: win => {
    (win as any).grokDesktopShell = !remote;
    win.document.body.insertAdjacentHTML("afterbegin", '<aside id="projects-rail"><button id="rail-toggle"></button><input id="rail-search"><div id="rail-scroll"></div></aside>');
  } });
  const frame = (msg: object) => dispatch(h.window, msg);
  frame({ type: "appPurpose", value: "coding" });
  frame({ type: "repos", entries: [{ cwd: "/project", available: true, label: "Project" }], selectedCwd: "/project", activeCwd: "/project" });
  frame({ type: "sessions", activeId: "chat", entries: [{ id: "chat", cwd: "/project", displayName: "New session", updatedAt: 1, numMessages: 0 }, { id: "other", cwd: "/project", displayName: "Other", updatedAt: 1, numMessages: 2 }] });
  frame({ type: "session", sessionId: "chat", provider: "grok", models: [] });
  frame({ type: "sessionName", sessionId: "chat", cwd: "/project", name: "New session", newChat: true });
  frame({ type: "setBusy", value: false });
  frame({ ...options, where: "worktree", remoteOptions: remote });
  const input = h.doc.querySelector<HTMLTextAreaElement>("#input")!;
  input.value = "First worktree message";
  click(h.window, h.doc.getElementById("send-btn")!);
  expect(h.posted).toContainEqual(expect.objectContaining({ type: "desktopWorktree", action: "send", sessionId: "chat", text: input.value }));
  const submissionId = h.posted.find(msg => msg.type === "desktopWorktree" && msg.action === "send")?.submissionId;
  frame({ type: "desktopWorktreeState", sessionId: "chat", state: "copyingFiles" });
  expect(h.doc.getElementById("worktree-progress")?.hidden).toBe(false);
  click(h.window, h.doc.querySelector('[data-session-id="other"]')!);
  frame({ type: "clearMessages" });
  frame({ type: "sessionName", sessionId: "other", cwd: "/project", name: "Other", hasHistory: true });
  if (revisit) {
    frame({ type: "sessionName", sessionId: "chat", cwd: "/project", name: "New session", newChat: true });
    expect(input.value).toBe("");
    frame({ type: "sessionName", sessionId: "other", cwd: "/project", name: "Other", hasHistory: true });
  }
  if (relayRefusal) frame({ type: "error", from: "relay", submissionId, text: "Device offline." });
  else if (!sent) frame({ type: "desktopWorktreeState", sessionId: "chat", state: "done" });
  frame({ type: "sessionName", sessionId: "next-new", cwd: "/project", name: "New session", newChat: true });
  expect(input.value).toBe(sent ? "" : "First worktree message");
});

it("unlocks the desktop composer when a replaced agent's worktree request ends", () => {
  const h = openDesktop();
  const frame = (msg: object) => dispatch(h.window, msg);
  frame({ type: "sessionName", sessionId: "chat", cwd: "/project", name: "New session", newChat: true });
  frame({ type: "setBusy", value: false });
  frame({ ...options, where: "worktree" });
  const input = h.doc.querySelector<HTMLTextAreaElement>("#input")!;
  input.value = "First worktree message";
  click(h.window, h.doc.getElementById("send-btn")!);
  expect(input.readOnly).toBe(true);
  frame({ type: "desktopWorktreeState", sessionId: "chat", state: "copyingFiles" });
  expect(h.doc.getElementById("worktree-progress")?.hidden).toBe(false);
  frame({ type: "session", sessionId: "replacement", provider: "claude", models: [] });
  frame({ type: "sessionName", sessionId: "replacement", cwd: "/project", name: "New session", newChat: true });
  expect(h.doc.getElementById("worktree-progress")?.hidden).toBe(true);
  frame({ type: "desktopWorktreeState", sessionId: "chat", state: "done" });
  expect(input.readOnly).toBe(false);
  expect(input.value).toBe("First worktree message");
  expect((h.doc.getElementById("send-btn") as HTMLButtonElement).disabled).toBe(false);
  expect(h.doc.getElementById("worktree-progress")?.hidden).toBe(true);
});
