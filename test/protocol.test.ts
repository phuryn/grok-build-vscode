import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  HOST_CAPABILITIES,
  HOST_MESSAGE_TYPES as TS_HOST,
  INTERRUPTED_SEND_CODE,
  SESSION_SUPERSEDED_CODE,
  WEBVIEW_MESSAGE_TYPES as TS_WEBVIEW,
} from "../src/protocol";
// The webview's own copy of the contract (plain JS — it can't import the TS types).
import { HOST_MESSAGE_TYPES as JS_HOST, WEBVIEW_MESSAGE_TYPES as JS_WEBVIEW } from "../media/webview-helpers.js";
import { CONFIG_DEFAULTS } from "../src/desktop/config-store";
import { parseWebviewMsg } from "../src/desktop/webview-msg-validate";
import { manifestLabel } from "../test-support/manifest-nls";

describe("desktop model pin message validation", () => {
  it("accepts explicit pin and unpin requests for internal provider ids only", () => {
    const change = { type: "toggleModelPin", provider: "agy", modelId: "gemini", pinned: true };
    expect(parseWebviewMsg(change)).toEqual(change);
    expect(parseWebviewMsg({ ...change, pinned: false })).toEqual({ ...change, pinned: false });
    for (const bad of [{ provider: "future" }, { modelId: " " }, { modelId: 1 }, { pinned: undefined }]) {
      expect(parseWebviewMsg({ ...change, ...bad })).toBeNull();
    }
  });
});

// chat.js is loaded as a raw <script> in the webview, so there's nothing to import
// — we assert against its source text instead.
const chatSrc = readFileSync(new URL("../media/chat.js", import.meta.url), "utf8");
const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

// Titles and categories are %key% placeholders (see package.nls.json); localize
// them so the assertions below keep checking the label a person reads.
for (const command of packageJson.contributes.commands) {
  command.title = manifestLabel(command.title);
  if (command.category) command.category = manifestLabel(command.category);
}

const sorted = (a: readonly string[]) => [...a].sort();

it("validates cancellation of an issued project import review", () => {
  const action = { type: "cancelProjectImport", offerId: "f1b3daab-70d4-48b2-b935-6a1e2b00e2f1" };
  expect(parseWebviewMsg(action)).toEqual(action);
  expect(parseWebviewMsg({ ...action, firstRunCard: true })).toEqual({ ...action, firstRunCard: true });
  expect(parseWebviewMsg({ ...action, firstRunCard: false })).toBeNull();
  expect(parseWebviewMsg({ ...action, projectIds: [] })).toBeNull();
});

it("validates the desk worktree messages before dispatch", () => {
  const requests = [
    { type: "listManagedWorktrees" },
    { type: "setManagedWorktrees", key: "enabled", value: false },
    { type: "setManagedWorktrees", key: "branchPrefix", value: "team/" },
    { type: "removeManagedWorktree", id: "b".repeat(32) },
    { type: "openWorktreeTrust" },
  ];
  for (const request of requests) expect(parseWebviewMsg(request)).toEqual(request);
  expect(parseWebviewMsg({ type: "setManagedWorktrees", key: "enabled", value: "true" })).toBeNull();
  expect(parseWebviewMsg({ type: "setManagedWorktrees", key: "branchPrefix", value: false })).toBeNull();
  expect(parseWebviewMsg({ type: "setManagedWorktrees", key: "other", value: false })).toBeNull();
  expect(parseWebviewMsg({ type: "removeManagedWorktree", id: "../project" })).toBeNull();
  expect(parseWebviewMsg({ type: "openWorktreeTrust", path: "/elsewhere" })).toEqual({ type: "openWorktreeTrust" });
  expect(parseWebviewMsg({ type: "newWorktreeSession" })).toEqual({ type: "newWorktreeSession" });
});

it("validates each desktop worktree action before dispatch", () => {
  const base = { type: "desktopWorktree", sessionId: "chat" };
  for (const action of ["cancel", "preview", "recreate", "useProject"]) {
    expect(parseWebviewMsg({ ...base, action })).toEqual({ ...base, action });
  }
  for (const details of [{ action: "where", where: "project" }, { action: "where", where: "worktree" },
    { action: "send", text: "First prompt", chips: [] }, { action: "continue", moveChanges: false }]) {
    expect(parseWebviewMsg({ ...base, ...details })).toEqual({ ...base, ...details });
  }
  for (const details of [{ action: "where", where: "/elsewhere" }, { action: "send", text: 5 },
    { action: "continue", moveChanges: "false" }, { action: "unknown" }, { action: "cancel", sessionId: "" }]) {
    expect(parseWebviewMsg({ ...base, ...details })).toBeNull();
  }
});

describe("host <-> webview message contract (src/protocol.ts is the source of truth)", () => {
  it("enables desk alerts on both hosts and accepts only boolean setting changes", () => {
    expect(packageJson.contributes.configuration.properties["grok.deskAlerts"].default).toBe(true);
    expect(CONFIG_DEFAULTS["grok.deskAlerts"]).toBe(true);
    const change = { type: "setDeskAlerts", value: false };
    expect(parseWebviewMsg(change)).toEqual(change);
    expect(parseWebviewMsg({ ...change, value: "false" })).toBeNull();
  });
  it("contributes the phone handoff command and routes it through the chat host", () => {
    expect(packageJson.contributes.commands).toContainEqual({ command: "grok.continueOnPhone", title: "Continue on Phone", category: "AFK Pilot" });
    const extension = readFileSync(new URL("../src/extension.ts", import.meta.url), "utf8");
    expect(extension).toContain('registerCommand("grok.continueOnPhone", () => sidebar.continueOnPhone())');
  });
  it("pins the interrupted-send error code so harnesses do not match copy", () => {
    expect(INTERRUPTED_SEND_CODE).toBe("interrupted-send");
    expect(chatSrc).toContain('el.setAttribute("data-error-code", code)');
  });

  it("pins the session-superseded error code so a takeover is not matched on copy", () => {
    expect(SESSION_SUPERSEDED_CODE).toBe("session-superseded");
    expect(chatSrc).toContain('const SESSION_SUPERSEDED_CODE = "session-superseded"');
    expect(chatSrc).toContain("msg.claim = true");
    expect(chatSrc).toContain("Continue here");
  });

  it("advertises the host protocol capabilities", () => {
    expect(HOST_CAPABILITIES).toEqual({
      envFiles: true,
      chatSecrets: true,
      museNativeModes: true,
      chatMentions: true,
      installMuse: true,
      uploadFile: true,
      pasteTextMaxBytes: 1024 * 1024,
      remoteVoice: true,
      // Older hosts refuse to delete the conversation the requester is reading,
      // so the client has to be told rather than assume. Capability, not version.
      deleteActiveSession: true,
      queueSendChips: true,
      imageReceipts: true,
      removeRestoredChip: true,
      nextTurnEffort: true,
      // Project file browse for AFK Pilot. Absent on older hosts.
      browseProjectFiles: true,
      // Edit+save existing files — separate from browse so a host can offer
      // list/read without a write path.
      editProjectFiles: true,
      editProviderConfigFiles: true,
      // The Changes view: git status, one file's diff, and the closed set of
      // four write operations. Separate from browse because every host released
      // before it DROPS those three messages in silence.
      gitChanges: true,
      gitPullRequests: true,
      // Running an agent's headless sign-in for a remote. Absent on every host
      // built before it shipped, and those hosts DROP `runGrokLogin` silently —
      // so the client must gate the Connect control on this rather than offer a
      // button that does nothing.
      remoteAgentSignIn: true,
      // Same for GitHub in the clone form: older hosts DROP `setupGithubCli`.
      remoteGithubSignIn: true,
      // And separately for the token paste and the `github` cancel value, which
      // arrived after it — a host advertising only the line above takes a
      // credential across the relay and drops it, and reads a github cancel as
      // `grok`.
      remoteGithubToken: true,
      // Same again for Rewind and Edit, which 4.1.0 opened to remotes. Every
      // host before it classifies `rewindSession` / `editLastMessage` as
      // host-local and drops them, and the relay always deploys ahead of the
      // extension — so without this the browser shows two dead buttons to
      // everyone who has not updated yet.
      remoteRewind: true,
      remoteSteering: true,
      steerQueuedWaitsForQuestion: true,
      // A New's composer waits for this reply; an older host never sends it.
      composerDraftSession: true,
      // Only a host that answers after binding the chat may hold Send for it.
      composerDraftSessionBound: true,
    });
  });

  it("keeps read-aloud defaults explicit", () => {
    expect(
      packageJson.contributes.configuration.properties["grok.readRepliesAloud"].default,
    ).toBe(false);
    expect(
      packageJson.contributes.configuration.properties["grok.processingSound"].default,
    ).toBe(false);
    expect(
      packageJson.contributes.configuration.properties["grok.inputNeededSound"].default,
    ).toBe(false);
    expect(
      packageJson.contributes.configuration.properties["grok.summarizeRepliesAloud"].default,
    ).toBe(true);
    expect(
      packageJson.contributes.configuration.properties["grok.thumbsFeedback"].default,
    ).toBe(false);
  });

  it("scopes the macOS Emacs composer bindings to composer focus", () => {
    const bindings = packageJson.contributes.keybindings;
    expect(bindings).toContainEqual({
      command: "grok.composerForward",
      key: "ctrl+f",
      when: "isMac && grok.composerFocus",
    });
    expect(bindings).toContainEqual({
      command: "grok.composerPreviousLine",
      key: "ctrl+p",
      when: "isMac && grok.composerFocus",
    });
  });

  it("contributes find-in-conversation as a palette command and a Cmd/Ctrl+F fallback", () => {
    expect(packageJson.contributes.commands).toContainEqual({
      command: "grok.findInSession",
      title: "Find in Conversation",
      category: "AFK Pilot",
    });
    expect(packageJson.contributes.keybindings).toContainEqual({
      command: "grok.findInSession",
      key: "ctrl+f",
      mac: "cmd+f",
      when: "focusedView == grok.chat",
    });
  });

  it("contributes a native title-bar settings command on the chat view", () => {
    expect(packageJson.contributes.commands).toContainEqual({
      command: "grok.settings",
      title: "Settings",
      category: "AFK Pilot",
      icon: "$(gear)",
    });
    expect(packageJson.contributes.menus["view/title"]).toContainEqual({
      command: "grok.settings",
      when: "view == grok.chat",
      group: "navigation",
    });
  });

  it("uses findable AFK Pilot titles without changing the remote command ids", () => {
    expect(packageJson.contributes.commands).toContainEqual({
      command: "grok.linkRemote",
      title: "Link this device",
      category: "AFK Pilot",
    });
    expect(packageJson.contributes.commands).toContainEqual({
      command: "grok.unlinkRemote",
      title: "Unlink this device",
      category: "AFK Pilot",
    });
  });

  it("the webview's host-message list matches the TS union exactly", () => {
    // Guards the "post one shape, handle another" class: if the two copies drift,
    // the host could post a type the webview silently drops (or vice versa).
    expect(sorted(JS_HOST)).toEqual(sorted(TS_HOST));
  });

  it("the webview's outgoing-message list matches the TS union exactly", () => {
    expect(sorted(JS_WEBVIEW)).toEqual(sorted(TS_WEBVIEW));
  });

  it("chat.js has a switch handler for every host->webview message type", () => {
    // Collect every `case "x":` in chat.js (a superset — other switches, e.g. tool
    // kinds, contribute too). Every HostMsg discriminant must appear among them, so
    // no host message can reach the webview with no handler.
    const handled = new Set(
      [...chatSrc.matchAll(/case\s+"([^"]+)":/g)].map((m) => m[1]),
    );
    const unhandled = TS_HOST.filter((t) => !handled.has(t));
    expect(unhandled).toEqual([]);
  });

  it("every type chat.js posts back to the host is in the webview->host contract", () => {
    const posted = new Set(
      [...chatSrc.matchAll(/vscode\.postMessage\(\s*\{\s*type:\s*"([^"]+)"/g)].map((m) => m[1]),
    );
    expect(posted.size).toBeGreaterThan(0); // regex still matches the call shape
    const unknown = [...posted].filter((t) => !TS_WEBVIEW.includes(t as never));
    expect(unknown).toEqual([]);
  });
});
