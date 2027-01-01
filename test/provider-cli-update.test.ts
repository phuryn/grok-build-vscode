import * as fs from "node:fs/promises";
import * as fsSync from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GrokSidebar } from "../src/sidebar";
import { Session } from "../src/session";
import { execGrokCli } from "../src/cli-process";
import { warmCodexModelCache } from "../src/codex-model-cache";
import { warmClaudeModelCache } from "../src/claude-model-cache";
import * as codexLocator from "../src/codex-cli-locator";
import * as codexInstaller from "../src/codex-managed-installer";
import * as codexUpgrade from "../src/codex-managed-upgrade";
import { CODEX_MANAGED_VERSION } from "../src/codex-managed-installer";
import { CLAUDE_PINNED_CLI_VERSION } from "../src/claude-backend";
import { allowFromRemote, remoteRequiresBoundSession, transformHostMsgForRemote } from "../src/remote-policy";

vi.mock("../src/cli-process", () => ({ execGrokCli: vi.fn() }));
// Pass-through by default; the cloud-image tests below answer for one path.
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return { ...actual, existsSync: vi.fn(actual.existsSync) };
});
vi.mock("node:os", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:os")>();
  return { ...actual, homedir: vi.fn(actual.homedir) };
});
vi.mock("../src/codex-model-cache", () => ({ warmCodexModelCache: vi.fn() }));
vi.mock("../src/claude-model-cache", () => ({ warmClaudeModelCache: vi.fn() }));

const CACHE = "grok.providerModelCache";
/** What is on disk BEFORE the update, matching the harness's cached row.
 *  Older than both pins, so the freshness guard lets the update proceed. */
const INSTALLED_BEFORE = "0.149.0";
/** What the CLI's own updater is asked, now that the plan carries a target.
 *  claude takes `install <version>`; codex has no measured version-capable
 *  spelling of its own, so it keeps the plain update. */
const updaterArgs = (provider: "codex" | "claude") =>
  provider === "claude" ? ["install", CLAUDE_PINNED_CLI_VERSION] : ["update"];
const exec = vi.mocked(execGrokCli);
const defer = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => { resolve = r; });
  return { promise, resolve };
};

function harness(provider: "codex" | "claude") {
  const host = Object.create(GrokSidebar.prototype) as any;
  host.deviceLoginWork = new Set<number>();
  host.pendingConfirms = new Map();
  const local = new Session();
  local.provider = provider;
  local.activeSessionId = "local-thread";
  local.userMessageCount = 3;
  local.cwd = "/project";
  const phone = new Session();
  phone.provider = provider;
  phone.activeSessionId = "phone-thread";
  phone.userMessageCount = 1;
  const background = new Session();
  background.provider = provider;
  background.activeSessionId = "background-thread";
  const other = new Session();
  other.provider = "grok";
  for (const session of [local, phone, background, other]) {
    session.client = { setHumanWaitActive: vi.fn(), disposeForUpdate: vi.fn(async () => {}) } as any;
  }
  const store: Record<string, any> = {
    [CACHE]: { [provider]: { models: [{ modelId: "old-model" }], cliVersion: "0.149.0" } },
  };
  Object.assign(host, {
    focused: local, pool: new Set([local, phone, background, other]),
    // Shared per-provider history process: the update path tears it down
    // before replacing the binary, the way it drains the throwaway probes.
    adapterHistoryClients: new Map(),
    providerCliVersions: { [provider]: "0.149.0" }, providerCliUpdates: {},
    [`${provider}VersionProbe`]: Promise.resolve("0.149.0"),
    providerConnections: () => ({ [provider]: true }),
    locatedProviders: () => ({ [provider]: true }),
    locateProvider: vi.fn(() => "/installed/cli"),
    workspaceRoot: () => "/project",
    setProviderNeedsLogin: vi.fn(), emptySessionsForModelRefresh: () => [],
    state: { get: (key: string, fallback: unknown) => store[key] ?? fallback,
      update: async (key: string, value: unknown) => { store[key] = value; } },
    host: { appendLine: vi.fn(), showWarningMessage: vi.fn(), showInformationMessage: vi.fn() },
    terminalManager: { releaseOwnedBy: vi.fn(() => 0) },
    remoteClients: { clients: () => ["phone"], active: () => phone,
      isActiveValueVisible: (s: Session) => s === phone },
    post: vi.fn(), emit: vi.fn(), setStatus: vi.fn(),
    settingsEditor: { webview: { postMessage: vi.fn() } },
    // A resolved client means the conversation reopened. Returning undefined
    // unconditionally (as this fake used to) models a FAILED resume, which is
    // the state the update path must not report as success.
    startSession: vi.fn(async () => ({}) as unknown),
  });
  // `--version` answers what is INSTALLED, and a successful updater run is what
  // changes it. The update path now reads the version twice — once before it
  // tears anything down, once after — so a single static answer would make a
  // real update look like a no-op to the freshness guard. Modelling the state
  // rather than counting calls also survives the probes other tests fire first.
  let installed = INSTALLED_BEFORE;
  const versionReply = () => ({ stdout: `${provider} ${installed}`, stderr: "" });
  exec.mockImplementation(async (_path, args) => {
    if (args[0] === "--version") return versionReply();
    installed = provider === "codex" ? CODEX_MANAGED_VERSION : CLAUDE_PINNED_CLI_VERSION;
    return { stdout: "arbitrary updater output", stderr: "" };
  });
  /** Fail the UPDATER only, leaving the version reads working — a bare
   *  `mockRejectedValueOnce` would land on the freshness probe instead. The
   *  installed version stays put, which is what a failed update means. */
  const rejectUpdater = (error: unknown) => exec.mockImplementation(async (_path, args) => {
    if (args[0] === "--version") return versionReply() as never;
    throw error;
  });
  for (const warm of [vi.mocked(warmCodexModelCache), vi.mocked(warmClaudeModelCache)]) {
    warm.mockImplementation(async (options) => {
      await options.onModels([{ modelId: "new-model", name: "New model" }]);
    });
  }
  return { host, store, local, phone, background, other, rejectUpdater };
}

beforeEach(() => vi.clearAllMocks());

describe.each(["codex", "claude"] as const)("%s explicit CLI update", (provider) => {
  it("resumes a clientless conversation in its existing editor tab", async () => {
    const { host } = harness(provider);
    const session = Object.assign(new Session(), { provider, activeSessionId: "editor-thread", userMessageCount: 2 });
    const panel = { dispose: vi.fn() };
    host.editorChats = new Set([{ session, panel }]);
    await host.updateProviderCliOnDemand(provider);
    expect(host.startSession).toHaveBeenCalledWith("editor-thread", session, "ensure", undefined, { silent: true });
    expect(panel.dispose).not.toHaveBeenCalled();
  });

  it("awaits every target process exit, re-observes the memoized version, and re-reads models", async () => {
    const { host, store, local, phone, background, other } = harness(provider);
    const exits = [defer(), defer(), defer()];
    [local, phone, background].forEach((s, i) => vi.mocked(s.client!.disposeForUpdate).mockReturnValue(exits[i].promise));
    const untouched = other.client;
    const updating = host.updateProviderCliOnDemand(provider);
    await vi.waitFor(() => expect(local.client).toBeUndefined());
    expect(exec.mock.calls.map((c) => c[1])).toEqual([["--version"]]);
    // The waiting conversation says it is updating, not stuck starting.
    expect(host.emit).toHaveBeenCalledWith(local, expect.objectContaining({ type: "startupStatus", stage: "updating" }));
    exits[0].resolve(); exits[1].resolve();
    await Promise.resolve();
    expect(exec.mock.calls.map((c) => c[1])).toEqual([["--version"]]);
    exits[2].resolve();
    await updating;
    expect(exec.mock.calls.map((c) => c[1])).toEqual([["--version"], updaterArgs(provider), ["--version"]]);
    expect(exec.mock.calls[1][2]).toMatchObject({ windowsHide: true, closeStdin: true, timeout: 180_000 });
    const target = provider === "codex" ? CODEX_MANAGED_VERSION : CLAUDE_PINNED_CLI_VERSION;
    expect(host.providerCliVersions[provider]).toBe(target);
    expect(store[CACHE][provider]).toMatchObject({ cliVersion: target, models: [{ modelId: "new-model" }] });
    expect(provider === "codex" ? warmCodexModelCache : warmClaudeModelCache).toHaveBeenCalledOnce();
    expect(other.client).toBe(untouched);
    expect(untouched!.disposeForUpdate).not.toHaveBeenCalled();
    // silent: this resume is ours, not the person's -- its failure must reach
    // the update row, never a red banner in a conversation they were reading.
    expect(host.startSession.mock.calls).toEqual([
      ["local-thread", local, "ensure", undefined, { silent: true }],
      ["phone-thread", phone, "ensure", undefined, { silent: true }],
    ]);
    expect(background.activeSessionId).toBe("background-thread");
    expect(host.pool.has(phone)).toBe(true);
    const frame = host.providerStateMessage();
    expect(frame.providers.find((p: any) => p.id === provider).cliUpdate.status).toBe("succeeded");
    expect(host.settingsEditor.webview.postMessage).toHaveBeenLastCalledWith(frame);
    expect(transformHostMsgForRemote(frame, { readFile: () => null, toBase64: () => "" })).toEqual(frame);
    expect(host.host.showWarningMessage).not.toHaveBeenCalled();
    expect(host.host.showInformationMessage).not.toHaveBeenCalled();
  });

  it("reports a nonzero exit even when stdout claims success, then probes and resumes", async () => {
    const { host, rejectUpdater } = harness(provider);
    rejectUpdater(Object.assign(new Error("updater exited with code 7"), { code: 7, stdout: "Successfully updated" }));
    await host.updateProviderCliOnDemand(provider);
    expect(host.providerCliUpdates[provider]).toMatchObject({ status: "failed", message: expect.stringContaining("code 7") });
    expect(exec.mock.calls.map((c) => c[1])).toEqual([["--version"], updaterArgs(provider), ["--version"]]);
    expect(host.startSession).toHaveBeenCalledTimes(2);
  });

  it("starts a fresh session rather than reopening one nobody typed in", async () => {
    // The owner pressed Update on an empty "New session" and was told the
    // conversation could not be reopened. Codex never persisted a session for
    // it -- the same absence behind "could not discard empty session ...:
    // Internal error" in the host log -- so the load could only fail, and the
    // row reported a loss of something that did not exist.
    const { host, local, phone } = harness(provider);
    local.userMessageCount = 0;
    await host.updateProviderCliOnDemand(provider);
    expect(host.startSession.mock.calls).toEqual([
      [undefined, local, "ensure", undefined, { silent: true }],
      ["phone-thread", phone, "ensure", undefined, { silent: true }],
    ]);
    expect(host.providerCliUpdates[provider]).toMatchObject({ status: "succeeded" });
  });

  it("holds a queued message whose turn or permission the update ended", async () => {
    const { host, local } = harness(provider);
    local.queuedSends = [{ text: "Remove the originals", chips: [] }] as any;
    await host.updateProviderCliOnDemand(provider);
    expect(local.queuedSendPaused).toBe(true);
    expect(local.queuedSends).toHaveLength(1);
  });

  it("reopens a chat continued from another agent before its first message", async () => {
    const { host, local, store } = harness(provider);
    local.userMessageCount = 0;
    store["grok.sessionMeta"] = { "local-thread": { promptHandoff: "The earlier conversation" } };
    await host.updateProviderCliOnDemand(provider);
    expect(host.startSession.mock.calls[0]).toEqual(["local-thread", local, "ensure", undefined, { silent: true }]);
  });

  it("forgets a finished update when the person starts a new conversation", async () => {
    // The row had no expiry and providerState carries it everywhere, so
    // "Update completed - Codex CLI v0.153.4" greeted the owner on the empty
    // state of every new conversation until the host restarted (2026-09-06).
    const { host } = harness(provider);
    await host.updateProviderCliOnDemand(provider);
    expect(host.providerCliUpdates[provider]).toMatchObject({ status: "succeeded" });
    host.postProviderState = vi.fn();
    (host as any).clearSettledCliUpdates();
    expect(host.providerCliUpdates[provider]).toBeUndefined();
    expect(host.postProviderState).toHaveBeenCalledOnce();
    // Idempotent: nothing settled left to forget, so no repaint.
    (host as any).clearSettledCliUpdates();
    expect(host.postProviderState).toHaveBeenCalledOnce();
  });

  it("clears a settled update wherever a new conversation is actually made", async () => {
    // The clear lived in `case "newSession"`, which is not where a new session
    // is made. Two deliberate doors never reach that case: a remote's New,
    // which serializesRemoteSessionTransition routes straight to
    // newRemoteSession, and the IDE's own newSession() command, which calls
    // newFocusedSession. So the owner kept being greeted by "Update completed"
    // on a fresh conversation from his phone (2026-09-06) -- with the
    // mechanism fully covered by the test above and the wiring covered by
    // nothing. Both constructors clear it FIRST, before anything else in them
    // can throw, which is what makes this assertable without a whole sidebar.
    for (const [make, arg] of [["newFocusedSession", "local"], ["newRemoteSession", "phone"]] as const) {
      const bare = Object.create(GrokSidebar.prototype) as Record<string, unknown>;
      const cleared = vi.fn();
      bare.clearSettledCliUpdates = cleared;
      await (bare[make] as (a: string) => Promise<void>).call(bare, arg).catch(() => {});
      expect(cleared, make).toHaveBeenCalledOnce();
    }
  });

  it("keeps an update that is still running", async () => {
    const { host } = harness(provider);
    host.providerCliUpdates = { [provider]: { status: "running", message: "Updating..." } };
    host.postProviderState = vi.fn();
    (host as any).clearSettledCliUpdates();
    expect(host.providerCliUpdates[provider]).toMatchObject({ status: "running" });
    expect(host.postProviderState).not.toHaveBeenCalled();
  });

  it("does not claim success when the conversation it reopened failed to start", async () => {
    // startSessionBody reports its own failure into the conversation and returns
    // undefined rather than throwing. The owner saw the result of trusting that:
    // "Update completed - Codex CLI v0.153.4" on the row, and a red "Failed to
    // start Codex: Internal error" in the conversation underneath it.
    const { host } = harness(provider);
    host.startSession = vi.fn(async () => undefined);
    await host.updateProviderCliOnDemand(provider);
    expect(host.startSession).toHaveBeenCalled();
    expect(host.providerCliUpdates[provider]).toMatchObject({
      status: "failed", message: expect.stringContaining("could not be reopened"),
    });
  });

  it("reports an update that exited cleanly but left the version below the target", async () => {
    // Claude Code answered "Update completed · v2.1.251" on a cloud machine
    // whose target was 2.1.336 (owner, 2026-12-06): the updater exited 0 and
    // the binary we run never moved.
    const { host } = harness(provider);
    const target = provider === "codex" ? CODEX_MANAGED_VERSION : CLAUDE_PINNED_CLI_VERSION;
    exec.mockImplementation(async (_path, args) => ({
      stdout: args[0] === "--version" ? `${provider} ${INSTALLED_BEFORE}` : "Successfully updated", stderr: "",
    }));
    await host.updateProviderCliOnDemand(provider);
    expect(exec.mock.calls.map((c) => c[1])).toContainEqual(updaterArgs(provider));
    expect(host.providerCliUpdates[provider]).toMatchObject({
      status: "failed",
      message: expect.stringContaining(`still on v${INSTALLED_BEFORE}. The update to v${target} did not take effect`),
    });
  });

  it("reports an unverifiable version instead of repeating the old observed version", async () => {
    const { host } = harness(provider);
    exec.mockResolvedValue({ stdout: "", stderr: "" });
    await host.updateProviderCliOnDemand(provider);
    expect(host.providerCliVersions[provider]).toBeUndefined();
    expect(host.providerCliUpdates[provider].message).toContain("could not be verified");
  });

  it("serializes repeat clicks and holds new session starts until binary replacement ends", async () => {
    const { host } = harness(provider);
    const updating = defer();
    exec.mockImplementationOnce(async () => { await updating.promise; return { stdout: "", stderr: "" }; });
    const run = host.updateProviderCliOnDemand(provider);
    await vi.waitFor(() => expect(exec).toHaveBeenCalledOnce());
    await host.updateProviderCliOnDemand(provider);
    const startBody = vi.fn(async () => undefined);
    host.startSessionBody = startBody;
    const newSession = new Session(); newSession.provider = provider;
    const started = (GrokSidebar.prototype as any).startSession.call(host, undefined, newSession);
    await Promise.resolve();
    expect(startBody).not.toHaveBeenCalled();
    updating.resolve();
    await Promise.all([run, started]);
    expect(startBody).toHaveBeenCalledOnce();
    expect(exec.mock.calls.filter((c) => c[1][0] !== "--version")).toHaveLength(1);
  });

  it("waits for an existing model probe and declines new probes during replacement", async () => {
    const { host } = harness(provider);
    const pending = defer();
    host.providerModelProbes = new Map([[provider, new Set([pending.promise])]]);
    const run = host.updateProviderCliOnDemand(provider);
    await Promise.resolve();
    expect(await host.reprobeProviderCredentials(provider)).toBe(false);
    expect(exec.mock.calls.map((c) => c[1])).toEqual([["--version"]]);
    pending.resolve();
    await run;
    expect(exec).toHaveBeenCalled();
  });

  it("does not run the updater after a failed teardown and still releases the startup gate", async () => {
    const { host, local } = harness(provider);
    vi.mocked(local.client!.disposeForUpdate).mockRejectedValueOnce(new Error("process did not exit"));
    await host.updateProviderCliOnDemand(provider);
    // The freshness read, then the finally's re-probe. The updater never ran.
    expect(exec.mock.calls.map((c) => c[1])).toEqual([["--version"], ["--version"]]);
    expect(host.providerCliUpdate).toBeUndefined();
    expect(host.providerCliUpdates[provider].message).toContain("process did not exit");
  });

  it("drains history readers and prevents history refreshes during the update", async () => {
    const { host } = harness(provider);
    const reader = defer();
    host.adapterHistory = () => ({ refresh: new Map([["project", reader.promise]]) });
    const run = host.updateProviderCliOnDemand(provider);
    await host.refreshAdapterHistory(provider, "/project");
    await Promise.resolve();
    expect(exec.mock.calls.map((c) => c[1])).toEqual([["--version"]]);
    reader.resolve();
    await run;
    expect(exec.mock.calls[1][1]).toEqual(updaterArgs(provider));
  });

  it("waits for a late old version observation before clearing its memo", async () => {
    const { host } = harness(provider);
    const old = defer();
    host[`${provider}VersionProbe`] = old.promise.then(() => { host.providerCliVersions[provider] = "0.149.0"; });
    const run = host.updateProviderCliOnDemand(provider);
    await Promise.resolve();
    // Nothing is spawned yet: the freshness read drains the in-flight probe
    // before dropping the memo, so a late answer cannot land on top of it.
    expect(exec).not.toHaveBeenCalled();
    old.resolve();
    await run;
    expect(host.providerCliVersions[provider]).toBe(provider === "codex" ? CODEX_MANAGED_VERSION : CLAUDE_PINNED_CLI_VERSION);
  });

  it("says so instead of stopping sessions when the CLI is already on the pin", async () => {
    // The row that enables this button can be minutes old: the person may have
    // updated in a terminal, or another window may have run this already. What
    // used to follow was the full teardown -- every conversation on this
    // provider stopped and reopened -- to install a version already on disk.
    const { host, local, phone } = harness(provider);
    const pinned = provider === "codex" ? CODEX_MANAGED_VERSION : CLAUDE_PINNED_CLI_VERSION;
    exec.mockImplementation(async (_path, args) => ({
      stdout: args[0] === "--version" ? `${provider} ${pinned}` : "arbitrary updater output",
      stderr: "",
    }));
    const clients = [local.client, phone.client];

    await host.updateProviderCliOnDemand(provider);

    expect(exec.mock.calls.map((c) => c[1])).toEqual([["--version"]]);
    expect(host.providerCliUpdates[provider]).toMatchObject({
      status: "succeeded", message: expect.stringContaining(`already on v${pinned}`),
    });
    // Nothing was torn down, and nothing was reopened -- the difference between
    // a no-op and the old behaviour is exactly these two lines.
    expect([local.client, phone.client]).toEqual(clients);
    expect(local.client!.disposeForUpdate).not.toHaveBeenCalled();
    expect(host.startSession).not.toHaveBeenCalled();
    // The gate is released, or every later session start would wait on it.
    expect(host.providerCliUpdate).toBeUndefined();
  });

  it("still updates when the installed version is merely unreadable", async () => {
    // An unparseable `--version` is not evidence of being current. Refusing to
    // update on it would strand a machine on a broken binary with no way back.
    const { host } = harness(provider);
    exec.mockImplementation(async (_path, args) => ({
      stdout: args[0] === "--version" ? "" : "arbitrary updater output", stderr: "",
    }));
    await host.updateProviderCliOnDemand(provider);
    expect(exec.mock.calls.map((c) => c[1])).toContainEqual(updaterArgs(provider));
  });

  it("installs the version the product shows, not whatever npm calls latest", async () => {
    // Settings has already told this person their target is `latestCliVersion`
    // and computed "update available" against it. Fetching `@latest` installed
    // a number they were never shown and left the row still offering an update.
    const { host } = harness(provider);
    const pkg = provider === "codex" ? "@openai/codex" : "@anthropic-ai/claude-code";
    const pinned = provider === "codex" ? CODEX_MANAGED_VERSION : CLAUDE_PINNED_CLI_VERSION;
    host.locateProvider = vi.fn(() => `/home/x/.local/lib/node_modules/${pkg}/bin/cli.js`);
    host.isManagedCodexBinary = () => false;

    await host.updateProviderCliOnDemand(provider);

    const install = exec.mock.calls.find((c) => c[1][0] === "install");
    expect(install![1]).toEqual(["install", "-g", "--prefix", "/home/x/.local", `${pkg}@${pinned}`]);
    expect(install![1].join(" ")).not.toContain("@latest");
  });

  it("keeps a missing-binary failure in the UI even when the provider disappears", async () => {
    const { host } = harness(provider);
    host.locateProvider.mockReturnValue(undefined);
    host.locatedProviders = () => ({});
    await host.updateProviderCliOnDemand(provider);
    const entry = host.providerStateMessage().providers.find((p: any) => p.id === provider);
    expect(entry.connected).toBe(false);
    expect(entry.cliUpdate).toMatchObject({ status: "failed", message: expect.stringContaining("not found") });
    expect(exec).not.toHaveBeenCalled();
  });
});

/**
 * Grok's own Update button, which #10 originally left alone.
 *
 * It is the one CLI whose update path is separate — grok holds its binary open
 * while running, so this tears the WHOLE pool down and resumes, where codex and
 * claude only stop the sessions on that provider. That makes an unnecessary run
 * of it the most expensive of the three, and it was the one still doing it.
 */
describe("grok explicit CLI update", () => {
  function grokHarness(check: () => { stdout: string; stderr: string }) {
    const host = Object.create(GrokSidebar.prototype) as any;
  host.pendingConfirms = new Map();
    const focused = new Session();
    focused.provider = "grok";
    focused.activeSessionId = "grok-thread";
    focused.cwd = "/project";
    Object.assign(host, {
      focused,
      pool: new Set([focused]),
      providerCliVersions: {},
      providerConnections: () => ({ grok: true }),
      locateProvider: vi.fn(() => "/installed/grok"),
      host: { appendLine: vi.fn(), showWarningMessage: vi.fn(), showInformationMessage: vi.fn() },
      post: vi.fn(),
      settingsEditor: { webview: { postMessage: vi.fn() } },
      editorChats: new Set(),
      remoteClients: { clients: () => [], active: () => undefined, isActiveValueVisible: () => false },
      waitForSessionStart: vi.fn(async () => {}),
      dispose: vi.fn(async () => {}),
      detachClient: vi.fn(() => ({ dispose: host.dispose })),
      setStatus: vi.fn(), emit: vi.fn(), setStartupStage: vi.fn(),
      state: { get: (_key: string, fallback: unknown) => fallback },
      runGrokUpdate: vi.fn(async () => {}),
      startSession: vi.fn(async () => ({}) as unknown),
    });
    exec.mockImplementation(async (_path, args) => {
      if (args[0] === "--version") return { stdout: "grok 1.4.2", stderr: "" };
      return check();
    });
    return host;
  }

  const current = () => ({
    stdout: JSON.stringify({ currentVersion: "1.4.2", latestVersion: "1.4.2", updateAvailable: false }),
    stderr: "",
  });

  const newer = () => ({
    stdout: JSON.stringify({ currentVersion: "1.4.2", latestVersion: "1.5.0", updateAvailable: true }),
    stderr: "",
  });

  it("says so instead of stopping any chat when grok is already current", async () => {
    const host = grokHarness(current);
    await host.updateGrokCliOnDemand();
    // The expensive half never ran: no stop, no update, no resume.
    expect(host.detachClient).not.toHaveBeenCalled();
    expect(host.runGrokUpdate).not.toHaveBeenCalled();
    expect(host.startSession).not.toHaveBeenCalled();
    expect(host.focused.activeSessionId).toBe("grok-thread");
    expect(host.host.showInformationMessage).toHaveBeenCalledWith(
      "Grok Build CLI is already on v1.4.2.",
    );
    // The stale row that offered the button is corrected in the same breath, on
    // both surfaces — otherwise the only way to learn is to press it again.
    const status = { type: "grokUpdateStatus", current: "1.4.2", latest: "1.4.2", updateAvailable: false, policy: { allow: true } };
    expect(host.post).toHaveBeenCalledWith(status);
    expect(host.settingsEditor.webview.postMessage).toHaveBeenCalledWith(status);
  });

  it("updates when the check says a newer one exists", async () => {
    // An empty chat too: a new id would leave its name and draft behind.
    const host = grokHarness(newer);
    await host.updateGrokCliOnDemand();
    expect(host.runGrokUpdate).toHaveBeenCalledWith("/installed/grok", ["update"]);
    expect(host.startSession).toHaveBeenCalledWith("grok-thread", host.focused, "ensure");
  });

  it("restarts only Grok's chats, in place, and leaves other agents' chats running", async () => {
    const host = grokHarness(newer);
    const grok = host.focused as Session;
    grok.hasHistory = true;
    grok.queuedSends = [{ text: "After this", chips: [] }];
    const background = Object.assign(new Session(), { provider: "grok", activeSessionId: "grok-background", hasHistory: true });
    const linked = Object.assign(new Session(), { provider: "grok", activeSessionId: "grok-phone", hasHistory: true });
    const codex = Object.assign(new Session(), { provider: "codex", activeSessionId: "codex-thread", client: {}, status: "working" });
    host.pool = new Set([grok, background, linked, codex]);
    host.remoteClients.isActiveValueVisible = (session: Session) => session === linked;
    host.runGrokUpdate.mockImplementation(async () => {
      expect(host.dispose).toHaveBeenCalledTimes(3);
      // A send meanwhile waits for this instead of starting the old program.
      expect(host.providerCliUpdate.provider).toBe("grok");
      // The person opens another chat during a slow update.
      host.focused = codex;
    });
    await host.updateGrokCliOnDemand();
    expect(host.host.showWarningMessage).not.toHaveBeenCalled();
    expect(host.detachClient).not.toHaveBeenCalledWith(codex);
    expect(host.providerCliUpdate).toBeUndefined();
    expect(host.focused).toBe(codex);
    expect(host.startSession.mock.calls).toEqual([["grok-phone", linked, "ensure"]]);
    // Its turn, or the plan it waited for, is gone: the person sends it.
    expect(grok.queuedSends).toHaveLength(1);
    expect(grok.queuedSendPaused).toBe(true);
  });

  it("updates rather than trusting a check that could not answer", async () => {
    const host = grokHarness(() => { throw new Error("network unreachable"); });
    await host.updateGrokCliOnDemand();
    // Not evidence of being current: refusing here would strand someone on a
    // binary too broken to describe itself, which is the state they came to fix.
    expect(host.runGrokUpdate).toHaveBeenCalledWith("/installed/grok", ["update"]);
    expect(host.host.appendLine).toHaveBeenCalledWith(
      expect.stringContaining("network unreachable"),
    );
  });
});

it.each(["updateCodex", "updateClaude"] as const)("%s is available to full remotes without a bound conversation", (type) => {
  expect(allowFromRemote(type, "full")).toBe(true);
  expect(allowFromRemote(type, "propose")).toBe(false);
  expect(allowFromRemote(type, "view")).toBe(false);
  expect(remoteRequiresBoundSession(type)).toBe(false);
});

it.each(["0.149.0", CODEX_MANAGED_VERSION, "1.0.0"])("observes Codex %s against the shipped version without polling", (version) => {
  const { host } = harness("codex");
  host.providerCliVersions.codex = version;
  const codex = host.providerStateMessage().providers.find((p: any) => p.id === "codex");
  expect(codex.latestCliVersion).toBe(CODEX_MANAGED_VERSION);
  expect(codex.updateAvailable).toBe(version === "0.149.0");
  expect(exec).not.toHaveBeenCalled();
});

const latestCodex = () => {
  const floor = codexInstaller.codexManagedRelease()!;
  return { ...floor, version: "0.171.0", tag: "rust-v0.171.0", url: floor.url.replace(floor.tag, "rust-v0.171.0") };
};

it("uses the host's last seen Codex release for Settings and the managed Update button", async () => {
  const { host, store } = harness("codex");
  const latest = latestCodex();
  store["grok.codexManagedRelease"] = latest;
  host.providerCliVersions.codex = CODEX_MANAGED_VERSION;
  const storage = path.resolve("storage");
  const current = codexInstaller.codexManagedBinaryPath(storage);
  const updated = codexInstaller.codexManagedBinaryPath(storage, process.platform, latest.tag);
  host.context = { globalStorageUri: { fsPath: storage } };
  host.locateProvider.mockReturnValue(current);
  exec.mockImplementation(async (binary) => ({
    stdout: `codex ${binary === current ? CODEX_MANAGED_VERSION : latest.version}`, stderr: "",
  }));
  const install = vi.spyOn(codexInstaller, "installManagedCodex").mockImplementation(async () => {
    host.locateProvider.mockReturnValue(updated);
    return updated;
  });
  try {
    expect(host.providerStateMessage().providers.find((p: any) => p.id === "codex")).toMatchObject({
      latestCliVersion: latest.version, updateAvailable: true,
    });
    await host.updateProviderCliOnDemand("codex");
    expect(install).toHaveBeenCalledOnce();
    expect(install).toHaveBeenCalledWith(expect.objectContaining({ release: latest, keepBinary: current }));
    expect(exec.mock.calls.map(([binary, args]) => [binary, args])).toEqual([
      [current, ["--version"]], [updated, ["--version"]],
    ]);
    expect(host.providerStateMessage().providers.find((p: any) => p.id === "codex")).toMatchObject({
      cliVersion: latest.version, latestCliVersion: latest.version, updateAvailable: false,
    });
  } finally { install.mockRestore(); }
});

it("finds the Codex it just installed even when an old codexCliPath points nowhere", async () => {
  const { host } = harness("codex");
  const storage = await fs.mkdtemp(path.join(os.tmpdir(), "afk-codex-stale-path-"));
  const binary = path.join(storage, "codex-installed");
  const install = vi.spyOn(codexInstaller, "installManagedCodex").mockImplementation(async () => {
    await fs.writeFile(binary, "installed");
    return binary;
  });
  const claim = vi.spyOn(codexUpgrade, "claimManagedCodexUpgrade").mockResolvedValue(true as never);
  try {
    delete host.locateProvider;
    host.context = { globalStorageUri: { fsPath: storage }, extensionVersion: "5.6.7" };
    host.host.getConfiguration = () => ({ get: () => path.join(storage, "gone") });
    host.prepareManagedCodex = vi.fn();
    host.postLocal = vi.fn();
    host.postProviderState = vi.fn();
    expect(host.locateProvider("codex")).toBeUndefined();
    await host.installManagedCodexCli();
    expect(host.postLocal).toHaveBeenLastCalledWith(expect.objectContaining({ state: "codex-login" }));
    host.forgetCli("codex");
    expect(host.locateProvider("codex")).toBe(binary);
  } finally {
    install.mockRestore();
    claim.mockRestore();
    await fs.rm(storage, { recursive: true, force: true });
  }
});

it("returns the installed Codex while the background update is pending and locates the new binary afterwards", async () => {
  const { host, store } = harness("codex");
  const storage = await fs.mkdtemp(path.join(os.tmpdir(), "afk-codex-selection-test-"));
  const current = codexInstaller.codexManagedBinaryPath(storage);
  const latest = latestCodex();
  const updated = codexInstaller.codexManagedBinaryPath(storage, process.platform, latest.tag);
  const locate = codexLocator.locateCodexCli;
  const locator = vi.spyOn(codexLocator, "locateCodexCli").mockImplementation((options) =>
    locate({ ...options, home: storage, which: () => undefined }));
  const releaseDownload = defer();
  const updater = vi.spyOn(codexUpgrade, "updateManagedCodexOnUpgrade").mockImplementation(async (options) => {
    options.onRelease(latest);
    await releaseDownload.promise;
    await fs.mkdir(path.dirname(updated), { recursive: true });
    await fs.writeFile(updated, "updated");
    return updated;
  });
  try {
    await fs.mkdir(path.dirname(current), { recursive: true });
    await fs.writeFile(current, "working");
    delete host.locateProvider;
    host.context = { globalStorageUri: { fsPath: storage }, extensionVersion: "4.18.0" };
    host.host.getConfiguration = () => ({ get: () => "" });
    host.reprobeProviderVersion = vi.fn(async () => {});
    host.refreshModelsIfCliChanged = vi.fn(async () => {});
    expect(host.locateProvider("codex")).toBe(current);
    expect(host.locateProvider("codex")).toBe(current);
    expect(locator).toHaveBeenCalledOnce();
    await new Promise(resolve => setImmediate(resolve));
    expect(updater).toHaveBeenCalledOnce();
    expect(store["grok.codexManagedRelease"]).toEqual(latest);
    releaseDownload.resolve();
    await host.codexManagedUpgrade;
    expect(host.locateProvider("codex")).toBe(updated);
    expect(updater).toHaveBeenCalledOnce();
    expect(await fs.readFile(current, "utf8")).toBe("working");
  } finally {
    releaseDownload.resolve();
    await host.codexManagedUpgrade;
    updater.mockRestore();
    locator.mockRestore();
    await fs.rm(storage, { recursive: true, force: true });
  }
});

describe.each(["codex", "claude"] as const)("%s updates itself on a cloud machine", (provider) => {
  // Owner, 2026-12-06: "Claude and Codex updating themselves in Cloud
  // machines". The host restarts with every AFK Pilot update and the pin ships
  // in it, so the first version read after a start brings the CLI up to the
  // pin, once per pinned version, and never while that agent is running.
  const target = provider === "codex" ? CODEX_MANAGED_VERSION : CLAUDE_PINNED_CLI_VERSION;
  const cloud = (on: boolean) => {
    if (on) process.env.GROK_CLOUD_ENVIRONMENT = "1";
    else delete process.env.GROK_CLOUD_ENVIRONMENT;
  };
  function idleHarness() {
    const h = harness(provider);
    for (const s of [h.local, h.phone, h.background]) s.client = undefined;
    h.host.updateProviderCliOnDemand = vi.fn(async () => {});
    h.host.hasProviderConsent = () => true;
    return h;
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("updates below the pin when nothing of that agent runs, once per pinned version", async () => {
    cloud(true);
    try {
      const { host, store } = idleHarness();
      host.autoUpdateCloudCli(provider, INSTALLED_BEFORE);
      await settle();
      expect(host.updateProviderCliOnDemand).toHaveBeenCalledWith(provider, { auto: true });
      expect(store["grok.cloudCliAutoUpdate"]).toEqual({ [provider]: target });
      host.autoUpdateCloudCli(provider, INSTALLED_BEFORE);
      await settle();
      expect(host.updateProviderCliOnDemand).toHaveBeenCalledOnce();
    } finally { cloud(false); }
  });

  it("never cuts off a turn: holds back while the agent works or waits on a question", async () => {
    cloud(true);
    try {
      for (const status of ["working", "needs-you"] as const) {
        const { host, phone } = idleHarness();
        phone.client = { setHumanWaitActive: vi.fn(), disposeForUpdate: vi.fn() } as any;
        phone.status = status;
        host.autoUpdateCloudCli(provider, INSTALLED_BEFORE);
        await settle();
        expect(host.updateProviderCliOnDemand).not.toHaveBeenCalled();
      }
    } finally { cloud(false); }
  });

  it("holds back while a sign-in is in progress, and stays untried", async () => {
    // Connect reads the version before the sign-in finishes; replacing the CLI
    // under the sign-in failed its credential check (2026-12-06).
    cloud(true);
    try {
      const { host, store } = idleHarness();
      host.deviceLoginWork.add(1);
      host.autoUpdateCloudCli(provider, INSTALLED_BEFORE);
      await settle();
      expect(host.updateProviderCliOnDemand).not.toHaveBeenCalled();
      expect(store["grok.cloudCliAutoUpdate"]?.[provider]).toBeUndefined();
      host.deviceLoginWork.delete(1);
      host.autoUpdateCloudCli(provider, INSTALLED_BEFORE);
      await settle();
      expect(host.updateProviderCliOnDemand).toHaveBeenCalledWith(provider, { auto: true });
    } finally { cloud(false); }
  });

  it("still updates with an open conversation that is not mid-turn", async () => {
    // A host restores the visible conversation as it starts. Holding back for
    // it meant a machine whose open conversation was Codex never updated.
    cloud(true);
    try {
      const { host, phone } = idleHarness();
      phone.client = { setHumanWaitActive: vi.fn(), disposeForUpdate: vi.fn() } as any;
      phone.status = "done";
      host.autoUpdateCloudCli(provider, INSTALLED_BEFORE);
      await settle();
      expect(host.updateProviderCliOnDemand).toHaveBeenCalledTimes(1);
    } finally { cloud(false); }
  });

  it("updates both agents one after the other when both are below (one image ships both)", async () => {
    // Both version reads land at start. The second used to find the first
    // update holding the lock and was skipped until the next start (review
    // round 1, 2026-12-06).
    cloud(true);
    try {
      const { host } = idleHarness();
      const other = provider === "codex" ? "claude" : "codex";
      const first = defer();
      const calls: string[] = [];
      host.updateProviderCliOnDemand = vi.fn(async (p: string) => {
        calls.push(p);
        if (p !== other) return;
        host.providerCliUpdate = { provider: p, done: first.promise };
        await first.promise;
        host.providerCliUpdate = undefined;
      });
      host.autoUpdateCloudCli(other, "0.0.1");
      host.autoUpdateCloudCli(provider, INSTALLED_BEFORE);
      await settle();
      expect(calls).toEqual([other]);
      first.resolve();
      await settle();
      await settle();
      expect(calls).toEqual([other, provider]);
    } finally { cloud(false); }
  });

  it("holds back, untouched and untried, when a turn starts while the update drains", async () => {
    // A send can land while the update awaits its drains; the check runs again
    // just before anything is stopped (review round 1, 2026-12-06).
    cloud(true);
    try {
      const { host, store, local, phone, background } = harness(provider);
      host.hasProviderConsent = () => true;
      host.waitForSessionStart = vi.fn(async () => { phone.turnToken = {} as any; });
      host.autoUpdateCloudCli(provider, INSTALLED_BEFORE);
      await settle();
      await host.cloudCliAutoUpdates;
      for (const s of [local, phone, background]) expect(s.client!.disposeForUpdate).not.toHaveBeenCalled();
      expect(exec.mock.calls.filter(([, args]) => args[0] !== "--version")).toEqual([]);
      expect(host.providerCliUpdate).toBeUndefined();
      expect(host.providerCliUpdates[provider]).toBeUndefined();
      expect(store["grok.cloudCliAutoUpdate"]?.[provider]).toBeUndefined();
    } finally { cloud(false); }
  });

  it("holds back while a send is still being prepared, before it has a turn", async () => {
    // A send reads its images and waits for its session before it gets a turn
    // token. Stopping the conversation then dropped the phone's message
    // (review round 2, 2026-12-06).
    cloud(true);
    try {
      const { host, store, local, phone, background } = harness(provider);
      host.hasProviderConsent = () => true;
      host.waitForSessionStart = vi.fn(async () => { phone.sendsInFlight = 1; });
      host.autoUpdateCloudCli(provider, INSTALLED_BEFORE);
      await settle();
      await host.cloudCliAutoUpdates;
      for (const s of [local, phone, background]) expect(s.client!.disposeForUpdate).not.toHaveBeenCalled();
      expect(exec.mock.calls.filter(([, args]) => args[0] !== "--version")).toEqual([]);
      expect(store["grok.cloudCliAutoUpdate"]?.[provider]).toBeUndefined();
    } finally { cloud(false); }
  });

  describe.each(["before the update", "during the drain"])("work that outlives a turn %s", when => {
    it.each(["command", "reply", "child"])("leaves a running %s untouched and the update untried", async work => {
      cloud(true);
      try {
        const { host, store, background } = harness(provider);
        host.hasProviderConsent = () => true;
        const client = background.client!;
        const start = () => {
          if (work === "child") background.buffer.push({ type: "toolCall", call: {
            toolCallId: "child", title: "Check changes", kind: "subagent", status: "in_progress",
            _meta: { subagentStatusAuthoritative: true },
          } });
          else Object.assign(client, {
            hasRunningBackgroundCommand: () => work === "command",
            hasPendingBackgroundReply: () => work === "reply",
          });
        };
        if (when === "before the update") start();
        else host.waitForSessionStart = vi.fn(async (session: Session) => { if (session === background) start(); });
        host.autoUpdateCloudCli(provider, INSTALLED_BEFORE);
        await host.cloudCliAutoUpdates;
        if (when === "before the update") expect(exec).not.toHaveBeenCalled();
        else expect(host.waitForSessionStart).toHaveBeenCalled();
        expect(client.disposeForUpdate).not.toHaveBeenCalled();
        expect(store["grok.cloudCliAutoUpdate"]?.[provider]).toBeUndefined();
      } finally { cloud(false); }
    });
  });

  it.each(["completion", "30 minutes of silence"])("holds back after the turn until workflow %s", async end => {
    // A workflow keeps delivering with no turn token; stopping the agent cut it
    // off (review round 2, 2026-12-06).
    cloud(true);
    try {
      const { host, store, local, phone, background } = harness(provider);
      host.hasProviderConsent = () => true;
      const frame = { type: "runProgress", update: { kind: "workflow", id: "run-1", done: false } };
      phone.buffer.push(frame as any);
      host.cloudWorkflowReceivedAt = new WeakMap([[frame, Date.now()]]);
      host.autoUpdateCloudCli(provider, INSTALLED_BEFORE);
      await settle();
      await host.cloudCliAutoUpdates;
      for (const s of [local, phone, background]) expect(s.client!.disposeForUpdate).not.toHaveBeenCalled();
      expect(exec.mock.calls.filter(([, args]) => args[0] !== "--version")).toEqual([]);
      expect(store["grok.cloudCliAutoUpdate"]?.[provider]).toBeUndefined();

      if (end === "completion") frame.update.done = true;
      else host.cloudWorkflowReceivedAt.set(frame, Date.now() - 30 * 60_000);
      const phoneClient = phone.client!;
      host.autoUpdateCloudCli(provider, INSTALLED_BEFORE);
      await settle();
      await host.cloudCliAutoUpdates;
      expect(phoneClient.disposeForUpdate).toHaveBeenCalled();
    } finally { cloud(false); }
  });

  it("counts a send on its conversation from before its first await until it ends", async () => {
    const { host, phone } = harness(provider);
    for (const outcome of ["resolve", "reject"] as const) {
      let settleSend!: () => void;
      const gate = new Promise<void>((resolve, reject) => {
        settleSend = outcome === "resolve" ? resolve : () => reject(new Error("failed"));
      });
      host.handleAdmittedSend = vi.fn(() => gate);
      const sending = host.handleSend("hello", false, phone);
      expect(phone.sendsInFlight).toBe(1);
      settleSend();
      await sending.catch(() => {});
      expect(phone.sendsInFlight).toBe(0);
    }
  });

  it("does nothing at the pin, or away from a cloud machine", async () => {
    cloud(true);
    try {
      const { host } = idleHarness();
      host.autoUpdateCloudCli(provider, target);
      await settle();
      expect(host.updateProviderCliOnDemand).not.toHaveBeenCalled();
    } finally { cloud(false); }
    const { host } = idleHarness();
    host.autoUpdateCloudCli(provider, INSTALLED_BEFORE);
    await settle();
    expect(host.updateProviderCliOnDemand).not.toHaveBeenCalled();
  });
});

describe("the agents a cloud image ships under ~/.local/share/sprite-agents", () => {
  // The owner's second cloud machine, 2026-12-06: ~/.local/bin/claude and
  // ~/.local/bin/codex were links into the image's own copies. `codex update`
  // refused, and `claude install` exited 0 while the link stayed on 2.1.251.
  const home = "/home/sprite";
  const imageCopy = { codex: `${home}/.local/share/sprite-agents/codex/codex-x86_64-unknown-linux-musl`,
    claude: `${home}/.local/share/sprite-agents/claude/claude` };
  function onImageLayout(provider: "codex" | "claude", cloud = true) {
    if (cloud) process.env.GROK_CLOUD_ENVIRONMENT = "1";
    else delete process.env.GROK_CLOUD_ENVIRONMENT;
    const h = harness(provider);
    h.host.locateProvider = vi.fn(() => `${home}/.local/bin/${provider}`);
    h.host.isManagedCodexBinary = () => false;
    const to = `${home}/.local/share/claude/versions/${CLAUDE_PINNED_CLI_VERSION}`;
    const homedir = vi.mocked(os.homedir);
    const realHome = homedir.getMockImplementation()!;
    homedir.mockReturnValue(home);
    const exists = vi.mocked(fsSync.existsSync);
    const passThrough = exists.getMockImplementation()!;
    exists.mockImplementation((p) => p === to || passThrough(p));
    const spies = [vi.spyOn(fsSync.promises, "realpath").mockResolvedValue(imageCopy[provider] as any)];
    const symlink = vi.spyOn(fsSync.promises, "symlink").mockResolvedValue(undefined);
    const rename = vi.spyOn(fsSync.promises, "rename").mockResolvedValue(undefined);
    const rm = vi.spyOn(fsSync.promises, "rm").mockResolvedValue(undefined);
    const restore = () => {
      for (const spy of [...spies, symlink, rename, rm]) spy.mockRestore();
      exists.mockImplementation(passThrough);
      homedir.mockImplementation(realHome);
      delete process.env.GROK_CLOUD_ENVIRONMENT;
    };
    return { ...h, to, symlink, rename, restore };
  }

  it("installs Codex with npm over the image's link", async () => {
    const { host, restore } = onImageLayout("codex");
    try {
      await host.updateProviderCliOnDemand("codex");
      const install = exec.mock.calls.find((c) => c[1][0] === "install");
      expect(install![1]).toEqual(["install", "-g", "--prefix", `${home}/.local`, "--force", `@openai/codex@${CODEX_MANAGED_VERSION}`]);
    } finally { restore(); }
  });

  it("points Claude Code's link at the version its installer put on disk", async () => {
    const { host, to, symlink, rename, restore } = onImageLayout("claude");
    try {
      await host.updateProviderCliOnDemand("claude");
      expect(exec.mock.calls.map((c) => c[1])).toContainEqual(["install", CLAUDE_PINNED_CLI_VERSION]);
      expect(symlink).toHaveBeenCalledTimes(1);
      const tmp = symlink.mock.calls[0][1];
      expect(symlink).toHaveBeenCalledWith(to, tmp);
      expect(rename).toHaveBeenCalledWith(tmp, `${home}/.local/bin/claude`);
    } finally { restore(); }
  });

  it("never moves a link off a cloud machine", async () => {
    const { host, symlink, restore } = onImageLayout("claude", false);
    try {
      await host.updateProviderCliOnDemand("claude");
      expect(symlink).not.toHaveBeenCalled();
    } finally { restore(); }
  });
});
