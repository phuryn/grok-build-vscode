import { afterEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { APP_PURPOSE_KEY, initializeAppPurpose, parseAppPurpose } from "../src/app-purpose";
import { CHAT_SETUP_KEY, chatSetupChanges, claimChatSetup, type ChatSetupAnswer } from "../src/chat-setup";
import { parseWebviewMsg } from "../src/desktop/webview-msg-validate";
import { INSTALL_MILESTONE_KEYS, PersistedState } from "../src/persisted-state";
import { CLOUD_ENVIRONMENT_ENV, parseRemoteWebviewMsg } from "../src/remote-frames";
import { allowFromRemote, OUTBOUND_DISPOSITION } from "../src/remote-policy";
import { GrokSidebar } from "../src/sidebar";
import type { HostMsg } from "../src/protocol";
import type { AptabaseEvent, SystemProps } from "../src/telemetry";
import { bootWebview, click, dispatch } from "./webview-harness";

const { chatSetupPreselection } = createRequire(import.meta.url)("../media/webview-helpers.js");
const local = { local: true, worktrees: true };
const remote = { local: false, worktrees: false };
const off = { showThinking: false, expandCommandOutputs: false, expandDiffCard: false };
const prefs = { appPurpose: "coding" as const, worktreesEnabled: false, ...off };
const summary = [
  { type: "setExpandDiffCard", value: false },
  { type: "setShowTurnDiffSummary", value: false },
];
const unchanged: ChatSetupAnswer = {
  reason: "done", purpose: "coding", detail: "summary", purposeChanged: false, detailChanged: false,
};

function diskState(dir: string) {
  const shadow = new Map<string, unknown>();
  return new PersistedState({
    get: <T>(key: string) => shadow.get(key) as T | undefined,
    update: async (key, value) => { shadow.set(key, value); },
  }, dir, fs);
}

describe("first-chat setup choices", () => {
  it("uses the current installation's purpose and offers Summary by default", () => {
    for (const [firstActivation, purpose] of [[true, "coding"], [false, "knowledge"]] as const) {
      const state = { getOrCreate: vi.fn((_key, create) => create()) };
      initializeAppPurpose(state, firstActivation);
      const appPurpose = parseAppPurpose(state.getOrCreate.mock.results[0]?.value);
      expect(chatSetupPreselection({ ...prefs, appPurpose })).toEqual({ purpose, detail: "summary" });
    }
  });

  it("preselects worktrees for Coding and Everything only for all three switches", () => {
    for (const showThinking of [false, true]) {
      for (const expandCommandOutputs of [false, true]) {
        for (const expandDiffCard of [false, true]) {
          expect(chatSetupPreselection({
            ...prefs, worktreesEnabled: true, showThinking, expandCommandOutputs, expandDiffCard,
          })).toEqual({
            purpose: "worktrees",
            detail: showThinking && expandCommandOutputs && expandDiffCard ? "everything" : "summary",
          });
        }
      }
    }
  });

  it("keeps unrelated mixed preferences when accepting Summary as shown", () => {
    expect(chatSetupChanges(unchanged, { ...prefs, showThinking: true }, local)).toEqual(summary);
  });

  it("applies changed detail switches and saves both changed-files preferences", () => {
    expect(chatSetupChanges({ ...unchanged, detail: "everything", detailChanged: true }, {
      ...prefs, showThinking: true,
    }, local)).toEqual([
      { type: "setExpandCommandOutputs", value: true },
      { type: "setExpandDiffCard", value: true },
      { type: "setShowTurnDiffSummary", value: true },
    ]);
    expect(chatSetupChanges({ ...unchanged, detailChanged: true }, {
      ...prefs, showThinking: true, expandCommandOutputs: true, expandDiffCard: true,
    }, local)).toEqual([
      { type: "setShowThinking", value: false },
      { type: "setExpandCommandOutputs", value: false },
      ...summary,
    ]);
  });

  it("reuses the purpose setter and keeps hidden coding preferences for Knowledge work", () => {
    expect(chatSetupChanges({ ...unchanged, purpose: "knowledge", detail: undefined, purposeChanged: true }, {
      ...prefs, worktreesEnabled: true, showThinking: true,
    }, local)).toEqual([{ type: "setAppPurpose", value: "knowledge" }]);
  });

  it("switches worktrees both ways only when the purpose choice changes", () => {
    const enable = { ...unchanged, purpose: "worktrees", purposeChanged: true } as const;
    expect(chatSetupChanges(enable, { ...prefs, appPurpose: "knowledge" }, local)).toEqual([
      { type: "setAppPurpose", value: "coding" },
      { type: "setManagedWorktrees", key: "enabled", value: true },
      ...summary,
    ]);
    expect(chatSetupChanges({ ...unchanged, purposeChanged: true }, { ...prefs, worktreesEnabled: true }, local))
      .toEqual([{ type: "setManagedWorktrees", key: "enabled", value: false }, ...summary]);
    expect(chatSetupChanges({ ...enable, purposeChanged: false }, prefs, local)).toEqual(summary);
  });

  it("keeps the existing remote permission tiers and validates the completion message", () => {
    expect(OUTBOUND_DISPOSITION.chatSetupComplete).toBe("mirror");
    for (const tier of ["read-only", "propose", "full"] as const) {
      expect(allowFromRemote("completeChatSetup", tier)).toBe(allowFromRemote("setAppPurpose", tier));
    }
    const msg = { type: "completeChatSetup", ...unchanged };
    expect(parseWebviewMsg(msg)).toEqual(msg);
    expect(parseWebviewMsg({ ...msg, reason: "unrecognized" })).toBeNull();
    expect(parseWebviewMsg({ ...msg, purpose: "knowledge" })).toBeNull();
    expect(parseWebviewMsg({ ...msg, reason: "sent", skipped: true })).not.toBeNull();
    expect(parseWebviewMsg({ ...msg, skipped: true })).toBeNull();
    expect(parseWebviewMsg({ ...msg, reason: "sent", skipped: true, detailChanged: true })).toBeNull();
  });

  it("claims completion once across state instances and after a restart", () => {
    const dir = fs.mkdtempSync(join(tmpdir(), "chat-setup-test-"));
    try {
      const first = diskState(dir);
      const other = diskState(dir);
      expect(first.get(CHAT_SETUP_KEY)).toBeUndefined();
      expect(other.get(CHAT_SETUP_KEY)).toBeUndefined();
      expect(claimChatSetup(first)).toBe(true);
      expect(claimChatSetup(other)).toBe(false);
      expect(claimChatSetup(diskState(dir))).toBe(false);
      expect(first.get(APP_PURPOSE_KEY)).toBeUndefined();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

function host(cohort: "new" | "existing" = "existing") {
  const sidebar = Object.create(GrokSidebar.prototype);
  const values = new Map<string, unknown>();
  const posted: HostMsg[] = [];
  const config = new Map<string, boolean>();
  const update = vi.fn(async (key: string, value: boolean) => { config.set(key, value); });
  const requester = { clientId: "phone" };
  const events: AptabaseEvent[] = [];
  sidebar.defaultModeCohort = cohort;
  sidebar.state = {
    get: (key: string) => values.get(key),
    getOrCreate: (key: string, create: () => string) => {
      if (!values.has(key)) values.set(key, create());
      return values.get(key);
    },
    update: async (key: string, value: unknown) => { values.set(key, value); },
  };
  sidebar.host = {
    appendLine: vi.fn(), canSwitchWorkspaceFolder: true,
    getConfiguration: () => ({ get: (key: string, fallback: unknown) => config.get(key) ?? fallback, update }),
  };
  sidebar.context = { extensionVersion: "test" };
  sidebar.autoCompactSettings = () => undefined;
  sidebar.museSettings = () => undefined;
  sidebar.defaultEffortForProvider = () => "";
  sidebar.post = (message: HostMsg) => posted.push(message);
  sidebar.postDesktopWorktreeOptions = vi.fn();
  sidebar.refreshManagedWorktreeSettings = vi.fn();
  sidebar.reportTelemetry = vi.fn((build: (sys: SystemProps, id: string, timestamp: string) => AptabaseEvent) =>
    events.push(build({ appVersion: "1", osName: "Windows", osVersion: "1", locale: "en", isDebug: true }, "s", "t")));
  sidebar.focused = { provider: "grok", client: { sessionId: "empty" }, priming: false, hasHistory: false };
  sidebar.remoteClients = {
    active: () => sidebar.focused, cwd: () => "/project", isCurrent: () => true, ready: vi.fn(),
    metadata: () => ({ usesTouch: true }),
  };
  sidebar.workspaceRoot = () => "/project";
  sidebar.sessionCwd = () => "/project";
  sidebar.authorizedSessionCwds = () => ["/project"];
  sidebar.captureRemoteRequester = () => requester;
  sidebar.sendRemoteRequester = vi.fn();
  return { sidebar, posted, values, config, update, requester, events };
}

describe("host setup completion", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([false, true])("advertises worktree availability on the desktop host (cloud: %s)", (cloud) => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, cloud ? "1" : "0");
    const { sidebar, values } = host();
    const initial = sidebar.buildInitialStateMsg();
    expect(initial.chatSetup).toEqual({ worktreesAvailable: true, worktreesEnabled: false, reportActivity: true });
    expect(initial.worktreesEnabled).toBe(false);
    expect(initial.capabilities.remoteWorktreeManagement).toBe(true);
    expect(initial.capabilities.remoteChatDetailSettings).toBe(true);
    values.set(CHAT_SETUP_KEY, "done");
    expect(sidebar.buildInitialStateMsg().chatSetup).toBeUndefined();
    expect(sidebar.buildInitialStateMsg().worktreesEnabled).toBe(false);
  });
  it("applies the chosen settings before the first send and declines a second answer", async () => {
    const { sidebar, posted, values, config, update } = host();
    sidebar.handleSend = vi.fn(async () => {
      expect(values.get(APP_PURPOSE_KEY)).toBe("coding");
      expect(Object.fromEntries(config)).toEqual({ showThinking: true, expandCommandOutputs: true, expandDiffCard: true, showTurnDiffSummary: true });
    });
    const completion = sidebar.onAdmittedMessage({
      type: "completeChatSetup", reason: "sent", purpose: "coding", detail: "everything",
      purposeChanged: true, detailChanged: true,
    }, "local");
    const sending = sidebar.onAdmittedMessage({ type: "send", text: "Hello" }, "local");
    expect(sidebar.handleSend).not.toHaveBeenCalled();
    await Promise.all([completion, sending]);
    await sidebar.onAdmittedMessage({ type: "completeChatSetup", ...unchanged, purpose: "knowledge",
      detail: undefined, purposeChanged: true }, "local");
    expect(posted).toEqual([{ type: "appPurpose", value: "coding" }, { type: "chatSetupComplete" }]);
    expect(update).toHaveBeenCalledTimes(4);
    expect(sidebar.handleSend).toHaveBeenCalledOnce();
  });

  it("enables worktrees and host detail from a bound remote, and acknowledges changed files to that browser", async () => {
    const { sidebar, posted, values, update, requester } = host();
    await sidebar.onAdmittedMessage({
      type: "completeChatSetup", reason: "done", purpose: "worktrees", detail: "everything",
      purposeChanged: true, detailChanged: true, applyHostPreferences: true,
    }, "remote", "phone");
    expect(values.get(APP_PURPOSE_KEY)).toBe("coding");
    expect(values.get("grok.managedWorktrees")).toEqual({ enabled: true, branchPrefix: "afk/" });
    expect(update.mock.calls).toEqual([["showThinking", true, "global"], ["expandCommandOutputs", true, "global"]]);
    expect(sidebar.sendRemoteRequester).toHaveBeenCalledOnce();
    expect(sidebar.sendRemoteRequester).toHaveBeenCalledWith(requester, {
      type: "chatSetupComplete", expandDiffCard: true,
    });
    expect(posted.at(-1)).toEqual({ type: "chatSetupComplete" });
  });

  it("keeps the legacy remote answer browser-only for detail", async () => {
    const { sidebar, values, update, requester } = host();
    await sidebar.onAdmittedMessage({
      type: "completeChatSetup", reason: "done", purpose: "coding", detail: "everything",
      purposeChanged: true, detailChanged: true,
    }, "remote", "phone");
    expect(values.get(APP_PURPOSE_KEY)).toBe("coding");
    expect(update).not.toHaveBeenCalled();
    expect(sidebar.sendRemoteRequester).toHaveBeenCalledWith(requester, { type: "chatSetupComplete", expandDiffCard: true });
  });

  it("enables cloud worktrees when a remote chooses them in setup", async () => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, "1");
    const { sidebar, values, update } = host();
    await sidebar.onAdmittedMessage({
      type: "completeChatSetup", reason: "done", purpose: "worktrees", detail: "everything",
      purposeChanged: true, detailChanged: true, applyHostPreferences: true,
    }, "remote", "phone");
    expect(values.get(APP_PURPOSE_KEY)).toBe("coding");
    expect(values.get("grok.managedWorktrees")).toEqual({ enabled: true, branchPrefix: "afk/" });
    expect(update).toHaveBeenCalledTimes(2);
  });

  it("retires setup after a legacy skip on an existing installation and separately reports it once", async () => {
    const { sidebar, posted, values, update, events } = host();
    const skip = parseRemoteWebviewMsg({ type: "completeChatSetup", ...unchanged, reason: "sent", skipped: true });
    await sidebar.onAdmittedMessage(skip, "remote", "phone");
    await sidebar.onAdmittedMessage(skip, "remote", "phone");
    expect(values.get(CHAT_SETUP_KEY)).toEqual(expect.any(String));
    expect(update).not.toHaveBeenCalled();
    expect(events.map(({ eventName, props }) => ({ eventName, props }))).toEqual([{
      eventName: "chat_setup_deferred", props: {
        installId: values.get("grok.installId"), hostKind: "desktop", clientDevice: "mobile", installCohort: "existing", outcome: "skipped",
      },
    }]);
    expect(sidebar.sendRemoteRequester).not.toHaveBeenCalled();
    expect(posted).toEqual([{ type: "chatSetupComplete" }]);
    expect(sidebar.buildInitialStateMsg().chatSetup).toBeUndefined();
  });

  it("keeps a legacy skip unclaimed on a new installation and retires it only on a choice", async () => {
    const { sidebar, posted, values, update, events } = host("new");
    const skip = parseRemoteWebviewMsg({ type: "completeChatSetup", ...unchanged, reason: "sent", skipped: true });
    expect(sidebar.buildInitialStateMsg().chatSetup).toMatchObject({ required: true, reportActivity: true });
    await sidebar.onAdmittedMessage(skip, "remote", "phone");
    await sidebar.onAdmittedMessage(skip, "remote", "phone");
    expect(events.map(({ eventName, props }) => [eventName, props.installCohort, props.outcome])).toEqual([
      ["chat_setup_deferred", "new", "skipped"],
    ]);
    expect(posted).toEqual([]);
    expect(values.has(CHAT_SETUP_KEY)).toBe(false);
    expect(update).not.toHaveBeenCalled();
    sidebar.focused = { ...sidebar.focused, client: { sessionId: "next" }, chatSetupSkipReported: false };
    expect(sidebar.buildInitialStateMsg().chatSetup).toMatchObject({ required: true });

    await Promise.all([
      sidebar.onAdmittedMessage({ type: "completeChatSetup", ...unchanged }, "local"),
      sidebar.onAdmittedMessage({ type: "completeChatSetup", ...unchanged }, "remote", "phone"),
    ]);
    expect(events.map(({ eventName }) => eventName)).toEqual(["chat_setup_deferred", "chat_setup_completed"]);
    expect(events[1].props).toMatchObject({ installCohort: "new", purpose: "coding", detail: "summary" });
    expect(posted).toEqual([{ type: "chatSetupComplete" }]);
    expect(sidebar.buildInitialStateMsg().chatSetup).toBeUndefined();
  });

  it("keeps the offer and its requirement when telemetry is off, and honors old claims", () => {
    const { sidebar, values } = host("new");
    sidebar.reportTelemetry = vi.fn();
    sidebar.handleRemoteMessage("phone", { type: "chatSetupActivity", activity: "shown" });
    expect(values.has(INSTALL_MILESTONE_KEYS.chat_setup_shown)).toBe(false);
    expect(sidebar.buildInitialStateMsg().chatSetup).toMatchObject({ required: true });
    values.set(CHAT_SETUP_KEY, "an old claim with no answer");
    expect(sidebar.buildInitialStateMsg().chatSetup).toBeUndefined();
  });

  it("reports shown and held for bound empty chats with an install-wide first-show flag", async () => {
    const { sidebar, events } = host("new");
    const shown = parseRemoteWebviewMsg({ type: "chatSetupActivity", activity: "shown" });
    const held = parseWebviewMsg({ type: "chatSetupActivity", activity: "send_held" });
    sidebar.handleRemoteMessage("phone", shown);
    await sidebar.onAdmittedMessage(held, "local");
    sidebar.focused = { ...sidebar.focused, client: { sessionId: "next" } };
    await sidebar.onAdmittedMessage(shown, "local");
    sidebar.focused.hasHistory = true;
    sidebar.handleRemoteMessage("phone", shown);
    expect(events.map(({ eventName, props }) => [eventName, props.clientDevice, props.firstShowing, props.outcome])).toEqual([
      ["chat_setup_shown", "mobile", true, undefined],
      ["chat_setup_deferred", "desk", undefined, "held"],
      ["chat_setup_shown", "desk", false, undefined],
    ]);
  });

  it("runs a required first send from the renderer through desktop parsing and host admission", async () => {
    const { sidebar, values, events } = host("new");
    values.set(APP_PURPOSE_KEY, "coding"); // Initial activation seeds the new cohort's current preference.
    const operations: Promise<void>[] = [];
    const webview = bootWebview({
      postMessage(raw) {
        const msg = parseWebviewMsg(raw);
        if (msg?.type === "chatSetupActivity" || msg?.type === "completeChatSetup" || msg?.type === "send") {
          operations.push(sidebar.onAdmittedMessage(msg, "local"));
        }
      },
    });
    const receive = (msg: Parameters<typeof dispatch>[1]) => dispatch(webview.window, msg);
    sidebar.post = receive;
    sidebar.handleSend = vi.fn(async () => {
      expect(sidebar.state.get(CHAT_SETUP_KEY)).toEqual(expect.any(String));
      expect(sidebar.appPurpose()).toBe("coding");
    });
    receive(sidebar.buildInitialStateMsg());
    receive({ type: "providerState", providers: [{ id: "grok", connected: true }] });
    receive({ type: "initialized", info: { provider: "grok" } });
    receive({ type: "session", sessionId: "empty", provider: "grok", models: [] });
    receive({ type: "setBusy", value: false });
    const input = webview.doc.querySelector<HTMLTextAreaElement>("#input")!;
    const send = webview.doc.getElementById("send-btn")!;
    input.value = "Keep this draft";
    click(webview.window, send);
    expect(sidebar.handleSend).not.toHaveBeenCalled();
    expect(input.value).toBe("Keep this draft");
    webview.doc.querySelector<HTMLInputElement>('#chat-setup input[value="coding"]')!.click();
    click(webview.window, send);
    await Promise.all(operations);
    expect(sidebar.handleSend).toHaveBeenCalledOnce();
    expect(events.map(({ eventName }) => eventName)).toEqual(["chat_setup_shown", "chat_setup_deferred", "chat_setup_completed"]);
    expect(webview.doc.getElementById("chat-setup")).toBeNull();
  });

  it.each(["1", "0"])("admits remote Settings writes without exposing branch naming (cloud flag %s)", async (cloud) => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, cloud);
    const { sidebar, posted, values, config } = host();
    values.set(APP_PURPOSE_KEY, "coding");
    values.set("grok.managedWorktrees", { enabled: false, branchPrefix: "desk/" });
    for (const message of [
      { type: "setManagedWorktrees", key: "enabled", value: true },
      { type: "setManagedWorktrees", key: "branchPrefix", value: "phone/" },
      { type: "setShowThinking", value: true },
      { type: "setExpandCommandOutputs", value: true },
      { type: "setExpandDiffCard", value: true },
      { type: "setShowTurnDiffSummary", value: true },
    ]) sidebar.handleRemoteMessage("phone", message);
    await vi.waitFor(() => expect(posted).toContainEqual({ type: "worktreesEnabled", value: true }));
    expect(values.get("grok.managedWorktrees")).toEqual({ enabled: true, branchPrefix: "desk/" });
    expect([...config]).toEqual([["showThinking", true], ["expandCommandOutputs", true]]);
    sidebar.handleRemoteMessage("phone", { type: "setManagedWorktrees", key: "enabled", value: false });
    await vi.waitFor(() => expect(posted.at(-1)).toEqual({ type: "worktreesEnabled", value: false }));
    expect(values.get("grok.managedWorktrees")).toEqual({ enabled: false, branchPrefix: "desk/" });
  });
});
