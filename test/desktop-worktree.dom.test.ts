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

it("chooses Where using a composer chip and preserves a cancelled first message", () => {
  const h = openDesktop();
  const chip = h.doc.querySelector<HTMLButtonElement>("#where-btn")!;
  expect(chip.hidden).toBe(true);
  dispatch(h.window, options);
  expect(chip.hidden).toBe(false);
  const getInput = () => h.doc.querySelector<HTMLTextAreaElement>("#input")!;
  expect(chip.textContent).toBe("Project folder");
  click(h.window, chip);
  click(h.window, [...h.doc.querySelectorAll("#where-popover button")].find(el => el.textContent === "New worktree")!);
  expect(h.posted).toContainEqual({ type: "desktopWorktree", action: "where", sessionId: "chat", where: "worktree" });
  getInput().value = "Create a report";
  click(h.window, h.doc.querySelector("#send-btn")!);
  expect(h.posted).toContainEqual({ type: "desktopWorktree", action: "send", sessionId: "chat", text: "Create a report" });
  expect(h.posted.some(msg => msg.type === "send")).toBe(false);
  dispatch(h.window, { type: "desktopWorktreeState", sessionId: "chat", state: "copyingFiles" });
  expect(h.doc.querySelector(".session-context-banner")?.textContent).toContain("Copying worktree files");
  click(h.window, h.doc.querySelector(".session-context-banner button")!);
  expect(h.posted).toContainEqual({ type: "desktopWorktree", action: "cancel", sessionId: "chat" });
  dispatch(h.window, { type: "desktopWorktreeState", sessionId: "chat", state: "done" });
  expect(getInput().value).toBe("Create a report");
  expect(getInput().readOnly).toBe(false);
  expect(h.doc.querySelector(".session-context-banner")).toBeNull();
  click(h.window, h.doc.querySelector("#send-btn")!);
  dispatch(h.window, { type: "desktopWorktreeState", sessionId: "chat", state: "done", sent: true });
  dispatch(h.window, { ...options, canChoose: false, managed: true });
  expect(getInput().value).toBe("");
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
  expect(h.doc.querySelector(".session-context-banner")?.textContent).toBe("Starting in the worktree…");
  const waiting = { type: "desktopWorktreeState", sessionId: "chat", state: "starting", cancellable: true, waitingForWindow: true };
  dispatch(h.window, waiting);
  const banner = h.doc.querySelector(".session-context-banner")!;
  expect(banner.querySelector('[role="status"]')?.textContent).toBe(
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
