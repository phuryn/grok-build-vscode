import { afterEach, expect, it } from "vitest";
import { bootWebview, click, dispatch, type Harness, pickerPage } from "./webview-harness";
import { advertisedModels } from "../src/acp";
import { VibeBackend } from "../src/vibe-backend";
import frames from "./fixtures/vibe-acp-3.2.9.json";

const views: Harness[] = [];
afterEach(() => views.splice(0).forEach(h => h.window.close()));
const catalog = advertisedModels(new VibeBackend().normalizeSessionResponse({ configOptions: frames.configOptions }).models.availableModels, "vibe").map(m => ({ ...m, provider: "vibe" }));
function open(remote = false, advertise = true) {
  const h = bootWebview({ remote }); views.push(h);
  dispatch(h.window, { type: "initialState", readRepliesAloud: false, capabilities: { queueSubmit: true, remoteSteering: true } });
  dispatch(h.window, { type: "providerState", providers: [{ id: "grok", connected: true }, ...(advertise ? [{ id: "vibe", connected: true, clientMcp: true }] : [])] });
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
it("gives terminal setup instructions only with Vibe advertisement", () => {
  const h = open();
  dispatch(h.window, { type: "onboarding", state: "vibe-login", provider: "vibe" });
  expect(h.doc.body.textContent).toContain("Run vibe-acp --setup in a terminal");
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
