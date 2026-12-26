import { afterEach, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { bootWebview, click, dispatch, type Harness, pickerPage } from "./webview-harness";
import { advertisedModels } from "../src/acp";
import { VibeBackend } from "../src/vibe-backend";
import frames from "./fixtures/vibe-acp-3.2.9.json";

const views: Harness[] = [];
afterEach(() => views.splice(0).forEach(h => h.window.close()));
const catalog = advertisedModels(new VibeBackend().normalizeSessionResponse({ configOptions: frames.configOptions }).models.availableModels, "vibe").map(m => ({ ...m, provider: "vibe" }));
function open(remote = false, advertise = true, postMessage?: (message: any) => unknown) {
  const h = bootWebview({ remote, postMessage }); views.push(h);
  dispatch(h.window, { type: "initialState", readRepliesAloud: false, capabilities: { queueSubmit: true, remoteSteering: true, remoteAgentSignIn: true, rewindKeepFiles: true } });
  dispatch(h.window, { type: "providerState", providers: [{ id: "grok", connected: true }, ...(advertise ? [{ id: "vibe", connected: true, clientMcp: true, remoteSetup: true, vibeCli: { installed: true } }] : [])] });
  dispatch(h.window, { type: "session", sessionId: "v", provider: advertise ? "vibe" : "grok", currentModelId: advertise ? "mistral-large-4-0" : "grok", models: [{ provider: "grok", modelId: "grok", name: "Grok" }, ...catalog] });
  dispatch(h.window, { type: "sessionName", sessionId: "v", name: "New session", cwd: "/work", wholeForkSupported: true });
  dispatch(h.window, { type: "modeChanged", modeId: "acceptEdits", modes: ["agent", "acceptEdits", "yolo"] });
  dispatch(h.window, { type: "setBusy", value: false });
  return h;
}
it.each([false, true])("names Vibe's grouped models, mode, diff and approval in the real renderer (remote=%s)", remote => {
  const h = open(remote);
  pickerPage(h.window, h.doc, "mode");
  expect([...h.doc.querySelectorAll(".mode-item-label")].map(el => el.textContent)).toEqual(["Ask for approval", "Accept edits", "Auto approve"]);
  pickerPage(h.window, h.doc, "more");
  expect(h.doc.body.textContent).toContain("Mistral Vibe (experimental)");
  expect(h.doc.body.textContent).toContain("Mistral 5 Flash");
  expect([...h.doc.querySelectorAll(".model-picker-row")].some(el => el.textContent?.includes("DeepSeek V4.1 Flash"))).toBe(true);
  dispatch(h.window, { type: "contextUsage", used: 10874, window: 400000 });
  const backend = new VibeBackend();
  backend.normalizeUpdate(frames.edit, undefined);
  const req = backend.normalizePermissionParams({ ...frames.editPermission, id: 1, sessionId: "v" });
  dispatch(h.window, { type: "toolCall", call: frames.edit });
  dispatch(h.window, { type: "permissionRequest", req });
  expect(h.doc.querySelector(".permission .card-title")?.textContent).toContain("note.txt");
  expect(h.doc.querySelector(".permission .card-subtitle")?.textContent).toContain("note.txt");
  expect(h.doc.querySelector(".permission .preview-link")).toBeTruthy();
});
it("an old host never offers Vibe to the current linked page", () => {
  const h = open(true, false);
  pickerPage(h.window, h.doc, "more");
  expect(h.doc.body.textContent).not.toContain("Mistral 5 Flash");
  expect(h.posted.some(m => m.provider === "vibe")).toBe(false);
});
it.each([false, true])("offers the delegated login card (remote=%s)", remote => {
  const h = open(remote);
  dispatch(h.window, { type: "providerState", providers: [{ id: "vibe", connected: false, remoteSetup: true, vibeCli: { installed: true } }] });
  dispatch(h.window, { type: "onboarding", state: "vibe-login", provider: "vibe", device: { status: "waiting", url: "https://example.test/sign-in", ...(remote ? { code: "TEST-CODE" } : {}) } });
  expect(h.doc.body.textContent).toContain("Finish signing in to Mistral Vibe");
  expect(h.doc.body.textContent?.includes("TEST-CODE")).toBe(remote);
  expect(h.doc.querySelector('[data-act="submitDeviceLoginCode"]')).toBeNull();
});

it.each(["vscode", "desktop", "remote"])("offers managed Install, Cancel, Sign in and connected actions in %s Settings", surface => {
  const h = bootWebview({ remote: surface === "remote" });
  views.push(h);
  const api = (h.window as any).GrokSettings;
  const container = h.doc.createElement("div");
  h.doc.body.appendChild(container);
  const posted: any[] = [];
  const provider = { id: "vibe", connected: false, remoteSetup: true, keepsCliSignIn: true, vibeCli: { installed: false, size: 107669961 } };
  const mounted = api.mount(container, { standalone: surface === "vscode", category: "providers",
    snapshot: { providers: [provider] }, env: { providersKnown: true, isRemote: surface === "remote", isDesktop: surface === "desktop" },
    post: (msg: any) => posted.push(msg) });
  const button = () => container.querySelector('[data-id="providerVibe"] .settings-action')!;
  expect(button().textContent).toBe("Install (108 MB)");
  click(h.window, button());
  expect(posted).toContainEqual({ type: "installVibe" });
  mounted.update({ providers: [{ ...provider, vibeCli: { ...provider.vibeCli, progress: { phase: "downloading", receivedBytes: 25, totalBytes: 100 } } }] });
  expect(button().textContent).toBe("Cancel");
  expect(container.querySelector("progress")?.getAttribute("value")).toBe("25");
  click(h.window, button());
  expect(posted).toContainEqual({ type: "cancelVibeInstall" });
  mounted.update({ providers: [{ ...provider, vibeCli: { installed: true } }] });
  expect(button().textContent).toBe("Sign in");
  click(h.window, button());
  expect(posted).toContainEqual({ type: "runGrokLogin", provider: "vibe" });
  mounted.update({ providers: [{ ...provider, vibeCli: { installed: true }, connected: true, cliVersion: "3.2.9" }] });
  expect(button().textContent).toBe("Disconnect");
  expect(container.querySelector('[data-id="providerVibe"]')?.textContent).toContain("3.2.9");
  mounted.update({ providers: [{ ...provider, vibeCli: { installed: true }, connected: true, keySource: "environment", signOutAvailable: false }] });
  expect(button().textContent).toBe("Disconnect");
  expect(container.querySelector('[data-id="providerVibe"]')?.textContent).toContain("MISTRAL_API_KEY");
});


it.each([false, true])("names the slow starter on desk and linked devices (remote=%s)", remote => {
  const h = open(remote);
  dispatch(h.window, { type: "startupStatus", provider: "vibe", stage: "starting", elapsedMs: 6500 });
  expect(h.doc.querySelector(".startup-stage")?.textContent).toBe("Starting Mistral Vibe");
  dispatch(h.window, { type: "startupStatus", provider: "vibe", stage: "opening", elapsedMs: 9500 });
  expect(h.doc.querySelector(".startup-stage")?.textContent).toBe("Opening the conversation");
  dispatch(h.window, { type: "startupStatus", provider: "vibe", stage: null, elapsedMs: 10500 });
  expect((h.doc.getElementById("startup-strip") as HTMLElement).hidden).toBe(true);
});
it.each([false, true])("Clear history names Vibe and says so only when the host offers it (advertised=%s)", async advertised => {
  const h = open(true, advertised);
  dispatch(h.window, { type: "repos", entries: [{ cwd: "/work", label: "work", available: true, pinned: false, updatedAt: 0 }], selectedCwd: "/work", activeCwd: "/work" });
  click(h.window, h.doc.getElementById("history-btn") as HTMLElement);
  dispatch(h.window, { type: "sessions", entries: [{ id: "a", displayName: "One", provider: "grok", cwd: "/work", updatedAt: "2026-12-24T00:00:00Z" }], activeId: null });
  click(h.window, h.doc.querySelector(".history-clear-all") as HTMLElement);
  expect(h.doc.querySelector(".confirm-body")?.textContent?.includes("Mistral Vibe")).toBe(advertised);
  click(h.window, h.doc.querySelector(".confirm-overlay .confirm-danger") as HTMLElement);
  await Promise.resolve();
  expect(h.posted.filter(m => m.type === "clearAllSessions")).toEqual([{ type: "clearAllSessions", cwd: "/work", ...(advertised ? { vibe: true } : {}) }]);
});

it("leaves the trust question open when the page can't reach the computer", () => {
  const h = open(true, true, message => message.type === "vibeTrustDecision" ? false : undefined);
  dispatch(h.window, { type: "session", sessionId: "v", provider: "vibe", models: catalog, currentModelId: catalog[0].modelId,
    vibeTrust: { files: ["AGENTS.md"], trust: "trust_cwd" } });
  for (const index of [0, 1]) {
    click(h.window, h.doc.querySelectorAll(".vibe-trust-card button")[index]);
    expect(h.doc.querySelector(".vibe-trust-card .card-title")?.textContent).toBe("Trust this folder?");
    expect(h.doc.querySelectorAll(".vibe-trust-card button")).toHaveLength(2);
  }
});

it.each([false, true])("shows the advertised trust files and keeps an empty-chat draft on replacement (remote=%s)", remote => {
  const h = open(remote);
  const post = (message: any) => dispatch(h.window, message);
  const identity = { type: "session", sessionId: "v", provider: "vibe", models: catalog,
    currentModelId: catalog[0].modelId, vibeTrust: { files: ["AGENTS.md", ".vibe/config.toml"], trust: "trust_cwd" } };
  post({ type: "sessionName", sessionId: "v", name: "New session", cwd: "/work", newChat: true });
  post(identity);
  post(identity);
  expect(h.doc.querySelectorAll(".vibe-trust-card")).toHaveLength(1);
  const card = h.doc.querySelector(".vibe-trust-card")!;
  expect(card.textContent).toContain("AGENTS.md");
  expect(card.textContent).toContain("A trusted project can steer the agent.");
  expect([...card.querySelectorAll(".card-actions button")].map(b => b.className)).toEqual(["primary", ""]);
  const input = h.doc.getElementById("input") as HTMLTextAreaElement;
  input.value = "A prompt still being typed";
  input.dispatchEvent(new h.window.Event("input", { bubbles: true }));
  click(h.window, card.querySelector("button")!);
  expect(h.posted).toContainEqual({ type: "vibeTrustDecision", sessionId: "v", decision: "trust_cwd" });
  // Answered at once, and open again if the host still offers it.
  expect(card.classList.contains("resolved")).toBe(true);
  expect(card.querySelector(".card-title")?.textContent).toBe("Folder trusted");
  expect(card.textContent).toContain("Vibe reads AGENTS.md, .vibe/config.toml in new chats.");
  expect(card.querySelector("button")).toBeNull();
  post(identity);
  expect(h.doc.querySelectorAll(".vibe-trust-card:not(.resolved) button")).toHaveLength(2);
  click(h.window, h.doc.querySelectorAll(".vibe-trust-card button")[1]);
  expect(h.posted).toContainEqual({ type: "vibeTrustDecision", sessionId: "v", decision: "decline" });
  expect(h.doc.querySelector(".vibe-trust-card")).toBeNull();
  post({ ...identity, sessionId: "v2", vibeTrust: undefined });
  post({ type: "sessionName", sessionId: "v2", name: "New session", cwd: "/work", newChat: true });
  expect(h.doc.querySelector(".vibe-trust-card")).toBeNull();
  expect(input.value).toBe("A prompt still being typed");
});

it("renders one two-part form, then serializes exact multi-choice labels", () => {
  const h = open();
  const backend = new VibeBackend();
  backend.normalizeUpdate(frames.questionCall, undefined);
  const questions = backend.elicitationQuestions(frames.elicitation);
  dispatch(h.window, { type: "toolCall", call: frames.questionCall });
  dispatch(h.window, { type: "questionRequest", req: { id: 2, questions } });
  expect(h.doc.querySelector(".tool-group")).toBeNull();
  const card = h.doc.querySelector(".card.question")!;
  expect(card.textContent).toContain("Color preference");
  expect(card.textContent).toContain("Choose all you like.");
  expect(card.textContent).toContain("Choose red.");
  for (const label of ["Red", "A", "B"]) click(h.window, [...card.querySelectorAll("button.question-option")]
    .find(el => el.querySelector(".question-option-label")?.textContent === label)!);
  click(h.window, [...card.querySelectorAll("button")].find(el => el.textContent === "Submit")!);
  expect(h.posted.find(m => m.type === "questionAnswer")?.vibeAnswers).toEqual({ q0: "Red", q1: ["A", "B"] });
});

it("settles the helper launch with the Vibe turn and keeps child activity unreported", () => {
  const h = open();
  dispatch(h.window, { type: "userMessage", text: "Delegate a check" });
  dispatch(h.window, { type: "agentStart" });
  dispatch(h.window, { type: "toolCall", call: frames.helperStart });
  dispatch(h.window, { type: "toolCallUpdate", call: frames.helperStarted });
  expect(h.doc.querySelector(".subagent-card, .subagent-trace, .workflow-pin")).toBeNull();
  dispatch(h.window, { type: "agentEnd", vibeSubagentsSettled: true });
  const card = h.doc.querySelector(".subagent-card")!;
  expect(card.querySelector(".subagent-status")!.textContent).toBe("finished");
  expect((card.querySelector(".subagent-time") as HTMLElement).hidden).toBe(true);
  expect(card.querySelector(".subagent-result")!.textContent).toBe("");
});

it("only shows Vibe rewind after host advertisement and confirms the preview paths", async () => {
  const h = open(true);
  const post = (message: any) => dispatch(h.window, message);
  post({ type: "userMessage", text: "first" });
  post({ type: "messageChunk", text: "done" });
  post({ type: "agentEnd" });
  post({ type: "userMessage", text: "second" });
  post({ type: "messageChunk", text: "done" });
  post({ type: "agentEnd" });
  expect(h.doc.querySelectorAll(".msg-rewind-btn:not([hidden])")).toHaveLength(0);
  post({ type: "session", sessionId: "v", provider: "vibe", models: catalog, vibeRewind: true });
  click(h.window, h.doc.querySelector(".msg-rewind-btn:not([hidden])")!);
  const request = h.posted.find(msg => msg.type === "rewindSession");
  expect(request).toMatchObject({ sessionId: "v", userBubbleIndex: 0, totalUserBubbles: 2 });
  post({ ...request, type: "vibeRewindPreview", edit: false, messageId: "user-id", paths: ["note.txt", "data.txt"] });
  expect(h.doc.querySelector(".confirm-body")?.textContent).toBe("This also removes one later turn.\nVibe can undo changes to these files:\nnote.txt\ndata.txt");
  click(h.window, [...h.doc.querySelectorAll(".confirm-overlay button")].find(el => el.textContent === "Keep files")!);
  await Promise.resolve();
  expect(h.posted).toContainEqual({ ...request, confirmed: true, vibeMessageId: "user-id", keepFiles: true });
});

it("reports billed use beyond the included Vibe capacity", () => {
  const h = open();
  dispatch(h.window, { type: "contextUsage", used: 12000, window: 400000 });
  dispatch(h.window, { type: "subscriptionUsage", windows: [{ label: "Vibe plan", periodType: "vibe",
    usedPercent: 100, observedAt: "2026-12-24T00:00:00Z", paygEnabled: true }] });
  click(h.window, h.doc.getElementById("donut")!);
  expect(h.doc.querySelector(".subscription-window")?.textContent).toContain("Pay-as-you-go is on. Further use is billed.");
});

it("uses the same single-colour Mistral mark in the chat, rail and Settings", () => {
  const logo = "M3.428 3.4h3.429v3.428h3.429v3.429h-.002 3.431V6.828h3.427V3.4h3.43v13.714H24v3.429H13.714v-3.428h-3.428v-3.429h-3.43v3.428h3.43v3.429H0v-3.429h3.428V3.4zm10.286 13.715h3.428v-3.429h-3.427v3.429z";
  for (const file of ["chat.js", "projects-rail.js", "settings.js"]) {
    const source = readFileSync("media/" + file, "utf8");
    expect(source).toContain('vibe: "' + logo + '"');
    expect(source).toContain('viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd"');
  }
});

it("restores Vibe question answers from its replayed tool output", () => {
  const h = open();
  dispatch(h.window, { type: "historyReplay", active: true });
  dispatch(h.window, { type: "toolCall", call: frames.questionCall });
  dispatch(h.window, { type: "toolCallUpdate", call: frames.questionAnswered });
  dispatch(h.window, { type: "historyReplay", active: false });
  expect(h.doc.querySelector(".card.question .question-answer")?.textContent).toBe("✓ Red");
  expect(h.doc.querySelector(".tool-group")).toBeNull();
});

it("identifies a Vibe helper on its ordinary approval card", () => {
  const h = open();
  const backend = new VibeBackend();
  // A finished card must not still read "Starting calc_reader".
  expect((backend.normalizeUpdate(structuredClone(frames.helperStart), undefined) as any).update.title).toBe("calc_reader");
  backend.normalizeUpdate(structuredClone(frames.helperStarted), undefined);
  const permission = { id: 5, sessionId: "v", toolCall: { ...frames.edit, toolCallId: "child-edit" }, options: [] };
  dispatch(h.window, { type: "permissionRequest", req: backend.normalizePermissionParams(permission) });
  expect(h.doc.querySelector(".permission .card-subtitle")?.textContent).toBe("Requested by calc_reader");
  backend.normalizeUpdate({ ...frames.helperStart, toolCallId: "another-helper" }, undefined);
  expect(backend.normalizePermissionParams(permission).toolCall._meta.vibeHelperApproval).toBe(true);
});
