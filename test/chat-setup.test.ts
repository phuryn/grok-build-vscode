import { afterEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import * as fs from "node:fs";
import { join } from "node:path";
import { APP_PURPOSE_KEY, initializeAppPurpose, parseAppPurpose } from "../src/app-purpose";
import { CHAT_SETUP_KEY, chatSetupChanges, claimChatSetup, type ChatSetupAnswer } from "../src/chat-setup";
import { parseWebviewMsg } from "../src/desktop/webview-msg-validate";
import { PersistedState } from "../src/persisted-state";
import { CLOUD_ENVIRONMENT_ENV } from "../src/remote-frames";
import { allowFromRemote, OUTBOUND_DISPOSITION } from "../src/remote-policy";
import { GrokSidebar } from "../src/sidebar";
import type { HostMsg } from "../src/protocol";

const { chatSetupPreselection } = createRequire(import.meta.url)("../media/webview-helpers.js");
const local = { local: true, worktrees: true };
const remote = { local: false, worktrees: false };
const off = { showThinking: false, expandCommandOutputs: false, expandDiffCard: false };
const prefs = { appPurpose: "coding" as const, worktreesEnabled: false, ...off };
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

  it("keeps a mixed configuration when accepting Summary as shown", () => {
    expect(chatSetupChanges(unchanged, { ...prefs, showThinking: true }, local)).toEqual([]);
  });

  it("only sets the switches that differ from a newly chosen detail level", () => {
    expect(chatSetupChanges({ ...unchanged, detail: "everything", detailChanged: true }, {
      ...prefs, showThinking: true,
    }, local)).toEqual([
      { type: "setExpandCommandOutputs", value: true },
      { type: "setExpandDiffCard", value: true },
    ]);
    expect(chatSetupChanges({ ...unchanged, detailChanged: true }, {
      ...prefs, showThinking: true, expandCommandOutputs: true, expandDiffCard: true,
    }, local)).toEqual([
      { type: "setShowThinking", value: false },
      { type: "setExpandCommandOutputs", value: false },
      { type: "setExpandDiffCard", value: false },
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
    ]);
    expect(chatSetupChanges({ ...unchanged, purposeChanged: true }, { ...prefs, worktreesEnabled: true }, local))
      .toEqual([{ type: "setManagedWorktrees", key: "enabled", value: false }]);
    expect(chatSetupChanges({ ...enable, purposeChanged: false }, prefs, local)).toEqual([]);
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
    const dir = fs.mkdtempSync(join(process.cwd(), ".chat-setup-test-"));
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

function host() {
  const sidebar = Object.create(GrokSidebar.prototype);
  const values = new Map<string, unknown>();
  const posted: HostMsg[] = [];
  const config = new Map<string, boolean>();
  const update = vi.fn(async (key: string, value: boolean) => { config.set(key, value); });
  const requester = { clientId: "phone" };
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
  sidebar.reportTelemetry = vi.fn();
  sidebar.focused = { provider: "grok", client: { sessionId: "empty" }, priming: false, hasHistory: false };
  sidebar.remoteClients = { active: () => sidebar.focused, cwd: () => "/project", isCurrent: () => true, ready: vi.fn() };
  sidebar.workspaceRoot = () => "/project";
  sidebar.sessionCwd = () => "/project";
  sidebar.authorizedSessionCwds = () => ["/project"];
  sidebar.captureRemoteRequester = () => requester;
  sidebar.sendRemoteRequester = vi.fn();
  return { sidebar, posted, values, config, update, requester };
}

describe("host setup completion", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([false, true])("advertises worktree availability on the desktop host (cloud: %s)", (cloud) => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, cloud ? "1" : "0");
    const { sidebar, values } = host();
    const initial = sidebar.buildInitialStateMsg();
    expect(initial.chatSetup).toEqual({ worktreesAvailable: true, worktreesEnabled: false });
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
      expect([...config.values()]).toEqual([true, true, true]);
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
    expect(update).toHaveBeenCalledTimes(3);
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

  it("claims an unchosen send without writing preferences or reporting an answer", async () => {
    const { sidebar, posted, values, update } = host();
    await sidebar.onAdmittedMessage({ type: "completeChatSetup", ...unchanged, reason: "sent", skipped: true }, "remote", "phone");
    expect([...values.keys()]).toEqual([CHAT_SETUP_KEY]);
    expect(update).not.toHaveBeenCalled();
    expect(sidebar.reportTelemetry).not.toHaveBeenCalled();
    expect(sidebar.sendRemoteRequester).not.toHaveBeenCalled();
    expect(posted).toEqual([{ type: "chatSetupComplete" }]);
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
    ]) sidebar.handleRemoteMessage("phone", message);
    await vi.waitFor(() => expect(posted).toContainEqual({ type: "worktreesEnabled", value: true }));
    expect(values.get("grok.managedWorktrees")).toEqual({ enabled: true, branchPrefix: "desk/" });
    expect([...config]).toEqual([["showThinking", true], ["expandCommandOutputs", true]]);
    sidebar.handleRemoteMessage("phone", { type: "setManagedWorktrees", key: "enabled", value: false });
    await vi.waitFor(() => expect(posted.at(-1)).toEqual({ type: "worktreesEnabled", value: false }));
    expect(values.get("grok.managedWorktrees")).toEqual({ enabled: false, branchPrefix: "desk/" });
  });
});
