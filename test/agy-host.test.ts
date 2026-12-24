/**
 * Antigravity at the host: the providerState row, the choice of how to sign
 * in (Google, or a pasted Gemini API key), Disconnect and Sign out -- driven
 * against the fake ACP server, whose state lives under GEMINI_HOME exactly
 * where the real one's does, so the host's own credential checks read real
 * files. The key lives only in a fake HostSecrets.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GrokSidebar } from "../src/sidebar";
import { FIRST_PROMPT_EDIT } from "../src/fork-points";
import { Session } from "../src/session";
import { RemoteClientState } from "../src/remote-client-state";
import type { HostMsg, WebviewMsg } from "../src/protocol";
import { bootWebview, click, dispatch } from "./webview-harness";
import { CLOUD_ENVIRONMENT_ENV, parseRelayFrame } from "../src/remote-frames";
import { agyGoogleSignInPresent } from "../src/agy-auth";
import { parseWebviewMsg } from "../src/desktop/webview-msg-validate";
import * as agyLifecycle from "../src/agy-cli-lifecycle";
import { hostToolCaller } from "../src/agent-mcp";
import { AgentSessionDirectory } from "../src/agent-session-directory";
import { DeepSeekBackend } from "../src/deepseek-backend";
import { deepseekRuntimePaths } from "../src/deepseek-managed-installer";
import { AGY_HANDOFF_MARKER, HANDOFF_FOOTER } from "../src/agy-handoff";

const FAKE = path.join(__dirname, "fixtures", "fake-agy-acp.cjs");
const KEY = "AIza-host-test-key";

let home: string;
const token = (profile = "antigravity-cli") => path.join(home, profile, "acp_token.json");

function signIn(): void {
  fs.mkdirSync(path.dirname(token()), { recursive: true });
  fs.writeFileSync(path.join(path.dirname(token()), "settings.json"), JSON.stringify({ auth: { type: "oauth-personal" } }));
  fs.writeFileSync(token(), "{}");
}

function host(opts: { connected?: boolean; experimental?: boolean; method?: "google" | "api-key"; key?: string } = {}): any {
  const sidebar = Object.create(GrokSidebar.prototype) as any;
  const session = new Session();
  session.provider = "agy";
  session.cwd = home;
  sidebar.focused = session;
  sidebar.pool = new Set([session]);
  sidebar.providerConnectionState = opts.connected ? { agy: true } : {};
  sidebar.providerNeedsLogin = {};
  sidebar.providerCliVersions = {};
  sidebar.deviceLogins = new Map();
  sidebar.agyGoogleAuthenticated = {};
  // The token files are real, under GEMINI_HOME; the OS credential store is
  // the machine's own, so a test never reads it.
  sidebar.agyGoogleStored = (profile: "cli" | "server") => agyGoogleSignInPresent(profile, { storeEntry: async () => false });
  sidebar.prepareAgyCli = vi.fn(async () => {});
  sidebar.deviceLoginPreflightShown = new Set();
  sidebar.deviceLoginWork = new Set();
  sidebar.deviceLoginWorkSeq = 0;
  sidebar.refreshKeepAwake = vi.fn();
  sidebar.captureRemoteRequester = () => ({ clientId: "phone", tabToken: "tab" });
  sidebar.sendRemoteRequester = vi.fn();
  sidebar.sendRemoteClient = vi.fn();
  sidebar.broadcastRemoteDevice = vi.fn((message: HostMsg) => sidebar.sendRemoteClient("phone", message));
  sidebar.remoteClients = { active: () => session, cwd: () => home, detachedActiveValues: () => [], clients: () => [], tabToken: () => undefined, cwdIfPresent: () => undefined };
  sidebar.locateProvider = vi.fn(() => FAKE);
  sidebar.installedAgyCli = vi.fn(() => FAKE);
  sidebar.locatedProviders = () => ({ agy: true });
  sidebar.workspaceRoot = vi.fn(() => home);
  const config = { inspect: () => undefined, update: vi.fn(async () => {}) };
  sidebar.host = {
    appendLine: vi.fn(),
    createTerminal: vi.fn(),
    showWarningMessage: vi.fn(async () => "Sign Out"),
    showErrorMessage: vi.fn(async () => undefined),
    getConfiguration: () => ({ ...config, get: (key: string, fallback: unknown) => key === "experimentalAntigravity" ? opts.experimental !== false : fallback }),
  };
  sidebar.configUpdate = config.update;
  const memento: Record<string, unknown> = opts.method ? { "grok.agySignInMethod": opts.method } : {};
  sidebar.memento = memento;
  sidebar.state = {
    get: (key: string, fallback?: unknown) => Object.prototype.hasOwnProperty.call(memento, key) ? memento[key] : fallback,
    update: vi.fn(async (key: string, value: unknown) => { memento[key] = value; }),
  };
  const secrets = new Map<string, string>(opts.key ? [["grok.agy.geminiApiKey", opts.key]] : []);
  sidebar.secrets = secrets;
  sidebar.context = {
    globalStorageUri: { fsPath: home },
    secrets: {
      get: async (key: string) => secrets.get(key),
      store: vi.fn(async (key: string, value: string) => { secrets.set(key, value); }),
      delete: vi.fn(async (key: string) => { secrets.delete(key); }),
    },
  };
  sidebar.invalidateSubscriptionUsage = vi.fn();
  sidebar.adapterHistory = vi.fn(() => undefined);
  sidebar.rearmAuthRecovery = vi.fn();
  sidebar.post = vi.fn();
  sidebar.postLocal = vi.fn();
  sidebar.postProviderState = vi.fn();
  // A saved Gemini key also makes Google voice available.
  sidebar.postVoiceConfigured = vi.fn();
  sidebar.adoptSessionsForConnectedProvider = vi.fn(async () => {});
  sidebar.resetProviderSessionsAfterLogout = vi.fn();
  sidebar.probeProviderVersion = vi.fn(async () => "");
  sidebar.disposeAdapterHistoryClient = vi.fn(async () => {});
  sidebar.postSessionsList = vi.fn();
  sidebar.worktreeCache = new Map();
  return sidebar;
}

const row = (sidebar: any) => GrokSidebar.prototype["providerStateMessage"].call(sidebar).providers.find((p: any) => p.id === "agy");
const frames = (spy: any) => spy.mock.calls.map(([message]: any[]) => message);
const deviceFrames = (sidebar: any) => [...frames(sidebar.post), ...frames(sidebar.postLocal)]
  .filter((m: any) => m.type === "onboarding" && m.device).map((m: any) => m.device);
const choices = (sidebar: any) => frames(sidebar.postLocal).filter((m: any) => m.type === "onboarding" && m.agyChoice);

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "agy-host-test-"));
  vi.stubEnv("GEMINI_HOME", home);
  vi.stubEnv(CLOUD_ENVIRONMENT_ENV, "");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(home, { recursive: true, force: true });
});

describe("Antigravity approval and installation", () => {
  it("accepts the existing desk and phone mode action only for an advertising session", async () => {
    const sidebar = host();
    const session = sidebar.focused;
    const client = { sessionId: "s", pickerModes: ["agent", "yolo"], nativeApprovalModes: false, currentModeId: "agent", setMode: vi.fn(async mode => { client.currentModeId = mode === "yolo" ? "agent" : mode; }) };
    session.client = client;
    sidebar.sendRemoteSession = vi.fn();
    const message = { type: "setMode", modeId: "acceptEdits" };
    expect(parseWebviewMsg(message)).toEqual(message);
    expect(parseRelayFrame(JSON.stringify({ t: "msg", clientId: "phone", msg: message }))).toMatchObject({ msg: message });
    await sidebar.setMode(message.modeId, session);
    expect(client.setMode).not.toHaveBeenCalled();
    client.pickerModes = ["agent", "acceptEdits", "yolo"];
    client.nativeApprovalModes = true;
    await sidebar.setMode(message.modeId, session);
    expect(client.setMode).toHaveBeenCalledWith("acceptEdits");
    expect(sidebar.sendRemoteSession).toHaveBeenLastCalledWith(session, { type: "modeChanged", modeId: "acceptEdits", modes: ["agent", "acceptEdits", "yolo"] });
    await sidebar.setMode("yolo", session);
    expect(session.autoApprove).toBe(true);
    expect(sidebar.displayMode(session)).toBe("yolo");
    expect(sidebar.memento["grok.agyAcceptEdits"]).toBeUndefined();
    expect(sidebar.configUpdate).toHaveBeenCalledWith("defaultMode", "yolo", "global");
    expect(sidebar.memento["grok.defaultModeByProvider"]).toEqual({ agy: "yolo" });
  });

  it("answers the approval already on screen when a native session switches to Auto accept", async () => {
    const sidebar = host();
    const session = sidebar.focused;
    const client = { sessionId: "s", pickerModes: ["agent", "acceptEdits", "yolo"], currentModeId: "agent", setMode: vi.fn(async mode => { client.currentModeId = mode === "yolo" ? "agent" : mode; }) };
    session.client = client;
    sidebar.sendRemoteSession = vi.fn();
    sidebar.autoApprovePendingPermissions = vi.fn();
    await sidebar.setMode("acceptEdits", session);
    expect(sidebar.autoApprovePendingPermissions).not.toHaveBeenCalled();
    await sidebar.setMode("yolo", session);
    expect(session.autoApprove).toBe(true);
    expect(sidebar.autoApprovePendingPermissions).toHaveBeenCalledOnce();
    expect(sidebar.autoApprovePendingPermissions).toHaveBeenCalledWith(session);
  });

});

describe("Antigravity in providerState", () => {
  it("is advertised with remote setup and Disconnect semantics", () => {
    const sidebar = host({ connected: true });
    sidebar.agyCliVersion = { binary: FAKE, version: "1.5.8" };
    sidebar.providerNeedsLogin = { agy: true };
    expect(row(sidebar)).toEqual({ id: "agy", connected: true, keepsCliSignIn: true, clientMcp: true, cliVersion: "1.5.8", needsLogin: true, signInMethod: "google", remoteSetup: true, googleSignIn: true, agyCli: { installed: true, version: "1.5.8" } });
  });

  it("names the way it is signed in and what is stored, never the key", async () => {
    signIn();
    const sidebar = host({ connected: true, method: "api-key", key: KEY });
    await sidebar.refreshAgySaved();
    expect(row(sidebar)).toMatchObject({ signInMethod: "api-key", savedSignIns: ["google", "api-key"] });
    expect(JSON.stringify(GrokSidebar.prototype["providerStateMessage"].call(sidebar))).not.toContain(KEY);
  });

  it("is advertised without the retired setting and on a cloud machine", () => {
    const off = host({ connected: true, experimental: false });
    expect(GrokSidebar.prototype["providerStateMessage"].call(off).providers.map((p: any) => p.id)).toContain("agy");
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, "1");
    const cloud = host({ connected: true });
    expect(GrokSidebar.prototype["providerStateMessage"].call(cloud).providers.map((p: any) => p.id)).toContain("agy");
  });

  it("notes the CLI's version from its handshake", () => {
    const sidebar = host({ connected: true });
    sidebar.noteAgyVersion("1.5.8", FAKE);
    expect(row(sidebar).agyCli.version).toBe("1.5.8");
    expect(sidebar.postProviderState).toHaveBeenCalledTimes(1);
    sidebar.noteAgyVersion("1.5.8", FAKE);
    expect(sidebar.postProviderState).toHaveBeenCalledTimes(1);
  });

  it("reports only the current sign-in's catalog and drops it when the CLI changes", () => {
    const sidebar = host({ connected: true });
    sidebar.noteAgyVersion("1.5.29", FAKE);
    sidebar.noteAgyModes(FAKE, "google", ["agent", "auto", "yolo"]);
    expect(row(sidebar).agyDefaultMode).toBe("auto");
    sidebar.memento["grok.agySignInMethod"] = "api-key";
    expect(row(sidebar).agyDefaultMode).toBeUndefined();
    sidebar.noteAgyModes(FAKE, "api-key", ["agent", "yolo"]);
    expect(row(sidebar).agyDefaultMode).toBe("agent");
    sidebar.noteAgyVersion("1.5.30", FAKE);
    expect(row(sidebar).agyDefaultMode).toBeUndefined();
  });

  it("an Antigravity conversation that cannot start gets a card a renderer will draw", () => {
    const off = host({ experimental: false });
    off.usableProviders = () => ["grok"];
    expect(off.refusedStartOnboarding("agy")).toEqual({ state: "missing-agy", provider: "agy" });
    const on = host();
    on.usableProviders = () => ["grok", "agy"];
    expect(on.refusedStartOnboarding("agy")).toEqual({ state: "missing-agy", provider: "agy" });
  });

  it("ignores retired experimental controls from an old client", async () => {
    const sidebar = host();
    await sidebar.onMessage({ type: "setExperimentalAntigravity", value: true }, "local");
    await sidebar.onMessage({ type: "setExperimentalAntigravity", value: false }, "local");
    expect(sidebar.configUpdate).not.toHaveBeenCalled();
  });
});

describe("remote key secrecy", () => {
  it.each(["none", "store", "connect"])("does not echo the key in frames or logs, including failure=%s", async failure => {
    const sidebar = host();
    if (failure === "store") sidebar.context.secrets.store.mockRejectedValue(new Error(KEY));
    if (failure === "connect") sidebar.adoptSessionsForConnectedProvider.mockRejectedValue(new Error(KEY));
    await sidebar.onMessage({ type: "agySignIn", method: "api-key", key: KEY }, "remote", "phone");
    const outbound = [...frames(sidebar.post), ...frames(sidebar.postLocal), ...sidebar.sendRemoteRequester.mock.calls.map((c: any[]) => c[1]), ...sidebar.sendRemoteClient.mock.calls.map((c: any[]) => c[1]), sidebar.providerStateMessage()];
    expect(JSON.stringify(outbound)).not.toContain(KEY);
    expect(JSON.stringify(sidebar.host.appendLine.mock.calls)).not.toContain(KEY);
    expect(sidebar.host.createTerminal).not.toHaveBeenCalled();
    if (failure === "none") expect(sidebar.sendRemoteRequester).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ state: "provider-connected" }));
  });
});

describe("Connect offers the choice of how to sign in", () => {
  it.each([false, true])("records nothing and opens nothing, with a Google sign-in stored=%s", async stored => {
    if (stored) signIn();
    const sidebar = host();
    await sidebar.onMessage({ type: "runGrokLogin", provider: "agy" }, "local");
    expect(sidebar.providerConnectionState.agy).toBeUndefined();
    expect(choices(sidebar)).toEqual([{ type: "onboarding", state: "agy-login", provider: "agy", platform: process.platform, agyChoice: true }]);
    expect(sidebar.agySaved).toEqual({ google: stored, apiKey: false });
    expect(sidebar.post).not.toHaveBeenCalled();
    expect(sidebar.adoptSessionsForConnectedProvider).not.toHaveBeenCalled();
  });

  it("answers a missing CLI with the install panel", async () => {
    const sidebar = host();
    sidebar.locateProvider = vi.fn(() => undefined);
    await sidebar.onMessage({ type: "runGrokLogin", provider: "agy" }, "local");
    expect(sidebar.postLocal).toHaveBeenCalledWith(expect.objectContaining({
      type: "onboarding", state: "missing-agy", provider: "agy",
      device: { status: "failed", message: "Antigravity is not installed on this machine." },
    }));
    expect(sidebar.providerConnectionState.agy).toBeUndefined();
  });

  it("accepts local and remote install requests", async () => {
    const sidebar = host();
    sidebar.ensureAgyCli = vi.fn(async () => FAKE);
    await sidebar.onMessage({ type: "installAgy" }, "remote");
    expect(sidebar.ensureAgyCli).toHaveBeenCalledTimes(1);
    await sidebar.onMessage({ type: "installAgy" }, "local");
    expect(sidebar.ensureAgyCli).toHaveBeenCalledTimes(2);
  });

  it("mirrors an indeterminate CLI install and its version through the provider and progress frames", async () => {
    const sidebar = host();
    sidebar.installedAgyCli.mockReturnValue(undefined);
    let finish!: (value: { binary: string; version: string }) => void;
    const install = vi.spyOn(agyLifecycle, "installAgyCli").mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const requester = { clientId: "phone", tabToken: "tab" };
    const started = sidebar.ensureAgyCli(requester);
    expect(row(sidebar).agyCli).toEqual({ installed: false, installing: true });
    expect(sidebar.sendRemoteRequester).toHaveBeenCalledWith(requester, { type: "agyInstallProgress", provider: "agy", phase: "installing" });
    sidebar.installedAgyCli.mockReturnValue("fake-agy");
    finish({ binary: "fake-agy", version: "1.5.8" });
    await expect(started).resolves.toBe("fake-agy");
    expect(install).toHaveBeenCalledOnce();
    expect(row(sidebar).agyCli).toEqual({ installed: true, version: "1.5.8" });
    expect(sidebar.sendRemoteRequester).toHaveBeenLastCalledWith(requester, { type: "agyInstallProgress", provider: "agy", phase: "idle" });
    expect(sidebar.postProviderState).toHaveBeenCalledTimes(2);
  });

  it("accepts a remote key into host secret storage", async () => {
    const sidebar = host();
    await sidebar.onMessage({ type: "agySignIn", method: "api-key", key: KEY }, "remote");
    expect(sidebar.secrets.get("grok.agy.geminiApiKey")).toBe(KEY);
    expect(sidebar.providerConnectionState.agy).toBe(true);
  });
});

describe("Sign in with Google", () => {
  it("installs agy for Google sign-in requested from a legacy conversation", async () => {
    const sidebar = host({ connected: true });
    sidebar.focused.hasHistory = true;
    sidebar.focused.activeSessionId = "legacy-history";
    await sidebar.state.update("grok.sessionMeta", { "legacy-history": { agyProgram: "server" } });
    sidebar.ensureAgyCli = vi.fn(async () => FAKE);
    sidebar.startDeviceLogin = vi.fn();
    await sidebar.onMessage({ type: "agySignIn", method: "google" }, "local");
    expect(sidebar.ensureAgyCli).toHaveBeenCalledOnce();
    expect(sidebar.startDeviceLogin.mock.calls[0][3]).toEqual({ remote: false, agyProfile: "server" });
  });

  it("refuses browser sign-in from a remote desk but may adopt an existing token", async () => {
    const sidebar = host();
    sidebar.startDeviceLogin = vi.fn();
    await sidebar.onMessage({ type: "agySignIn", method: "google" }, "remote", "phone");
    expect(sidebar.startDeviceLogin).not.toHaveBeenCalled();
    expect(sidebar.providerConnectionState.agy).toBeUndefined();
    expect(row(sidebar)).not.toHaveProperty("googleSignInPaste");
    expect(sidebar.sendRemoteRequester).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ agyChoice: true, reason: expect.stringContaining("workspace computer") }));
    signIn();
    await sidebar.onMessage({ type: "agySignIn", method: "google" }, "remote", "phone");
    expect(sidebar.providerConnectionState.agy).toBe(true);
    expect(sidebar.startDeviceLogin).not.toHaveBeenCalled();
    expect(sidebar.sendRemoteRequester).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ state: "provider-connected" }));
  });

  // Windows keeps the CLI's Google token in Credential Manager, with no file.
  it("adopts a Google sign-in the CLI keeps only in the OS credential store", async () => {
    const sidebar = host();
    sidebar.startDeviceLogin = vi.fn();
    sidebar.agyGoogleStored = (profile: "cli" | "server") => agyGoogleSignInPresent(profile, { storeEntry: async () => profile === "cli" });
    await sidebar.onMessage({ type: "agySignIn", method: "google" }, "remote", "phone");
    expect(sidebar.providerConnectionState.agy).toBe(true);
    expect(sidebar.startDeviceLogin).not.toHaveBeenCalled();
  });

  it.each(["local", "remote"])("a cloud host starts paste sign-in from %s and advertises it", async origin => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, "1");
    const sidebar = host(); sidebar.startDeviceLogin = vi.fn();
    sidebar.installedAgyCli.mockReturnValue("fake-agy");
    await sidebar.onMessage({ type: "agySignIn", method: "google" }, origin, origin === "remote" ? "phone" : undefined);
    expect(sidebar.startDeviceLogin).toHaveBeenCalledWith("agy", "fake-agy", origin === "remote" ? "phone" : undefined, { remote: origin === "remote", agyProfile: "cli" });
    expect(row(sidebar)).toMatchObject({ remoteSetup: true, googleSignIn: false, googleSignInPaste: true });
    sidebar.startDeviceLogin.mockClear();
    signIn();
    await sidebar.onMessage({ type: "agySignIn", method: "google" }, origin, origin === "remote" ? "phone" : undefined);
    expect(sidebar.startDeviceLogin).toHaveBeenCalledOnce();
    expect(sidebar.providerConnectionState.agy).toBe(true);
  });

  it("the device runner also refuses a direct remote desk request", async () => {
    const sidebar = host({ connected: true });
    sidebar.agySignInClient = vi.fn();
    await sidebar.startDeviceLogin("agy", FAKE, "phone", { remote: true });
    expect(sidebar.agySignInClient).not.toHaveBeenCalled();
    expect(sidebar.deviceLogins.size).toBe(0);
  });

  it.each([false, true])("keeps callback codes out of the ACP log on cloud=%s", cloud => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, cloud ? "1" : "");
    const sidebar = host();
    const client = sidebar.agySignInClient(FAKE, new AbortController().signal);
    client.opts.log("[stderr] GET /?code=sentinel-callback-code");
    expect(sidebar.host.appendLine).not.toHaveBeenCalled();
  });

  it("sanitizes an unexpected callback submission exception before the remote error handler", async () => {
    const sidebar = host({ connected: true });
    sidebar.deviceLogins.set("agy", { handle: { submitCode: () => { throw new Error("sentinel-callback-code"); } } });
    await sidebar.onMessage({ type: "submitDeviceLoginCode", provider: "agy", code: "http://127.0.0.1:43210/?code=sentinel-callback-code" }, "remote", "phone");
    expect(JSON.stringify(sidebar.sendRemoteClient.mock.calls)).not.toContain("sentinel-callback-code");
    expect(JSON.stringify(sidebar.host.appendLine.mock.calls)).not.toContain("sentinel-callback-code");
    expect(sidebar.sendRemoteClient).toHaveBeenCalledWith("phone", expect.objectContaining({ type: "error" }));
  });

  // A cloud machine has no browser: agy refuses ACP `authenticate` there
  // (FAKE_AGY_HEADLESS models 1.5.17), so the host runs `agy acp --login`.
  it("a phone signs a cloud machine in with the code Google shows, without echoing it", async () => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, "1");
    vi.stubEnv("FAKE_AGY_HEADLESS", "1");
    vi.stubEnv("FAKE_AGY_LOGIN_CODE", "4/0Asentinel-login-code");
    const sidebar = host();
    const device = () => sidebar.sendRemoteClient.mock.calls.map((c: any[]) => c[1].device).filter(Boolean).at(-1);
    try {
      await sidebar.onMessage({ type: "agySignIn", method: "google" }, "remote", "phone");
      // This waits for a real subprocess to boot and publish its link. Use
      // the same readiness budget as the browser-login fixture below.
      await vi.waitFor(() => expect(device()).toMatchObject({ status: "waiting", needsCode: true }), { timeout: 15_000 });
      expect(new URL(device().url).searchParams.get("redirect_uri")).toBe("https://antigravity.google/oauth-callback");
      await sidebar.onMessage({ type: "submitDeviceLoginCode", provider: "agy", code: "  4/0Asentinel-login-code " }, "remote", "phone");
      expect(device()).toMatchObject({ status: "waiting", submitted: true });
      await vi.waitFor(() => expect(device()).toEqual({ status: "done" }), { timeout: 15_000 });
      await vi.waitFor(() => expect(sidebar.adoptSessionsForConnectedProvider).toHaveBeenCalledWith("agy", sidebar.focused), { timeout: 15_000 });
      expect(fs.existsSync(token())).toBe(true);
      expect(sidebar.providerNeedsLogin.agy).toBe(false);
      expect(sidebar.agyGoogleAuthenticated.cli).toBe(true);
      const outbound = [...frames(sidebar.post), ...frames(sidebar.postLocal), ...sidebar.sendRemoteClient.mock.calls.map((c: any[]) => c[1]), ...sidebar.sendRemoteRequester.mock.calls.map((c: any[]) => c[1]), sidebar.providerStateMessage()];
      expect(JSON.stringify(outbound)).not.toContain("sentinel-login-code");
      expect(JSON.stringify(sidebar.host.appendLine.mock.calls)).not.toContain("sentinel-login-code");
      expect(sidebar.host.createTerminal).not.toHaveBeenCalled();
    } finally {
      sidebar.deviceLogins.get("agy")?.handle.cancel();
    }
  });

  it("says plainly when Google refuses the pasted code", async () => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, "1");
    vi.stubEnv("FAKE_AGY_LOGIN_CODE", "4/0Agood");
    const sidebar = host();
    const device = () => sidebar.sendRemoteClient.mock.calls.map((c: any[]) => c[1].device).filter(Boolean).at(-1);
    await sidebar.onMessage({ type: "agySignIn", method: "google" }, "remote", "phone");
    await vi.waitFor(() => expect(device()).toMatchObject({ status: "waiting", needsCode: true }), { timeout: 15_000 });
    await sidebar.onMessage({ type: "submitDeviceLoginCode", provider: "agy", code: "4/0Astale" }, "remote", "phone");
    await vi.waitFor(() => expect(device()).toMatchObject({ status: "failed", message: expect.stringMatching(/^Google did not accept that code\./) }), { timeout: 15_000 });
    expect(sidebar.deviceLogins.size).toBe(0);
    expect(fs.existsSync(token())).toBe(false);
  });

  it("signs the key-free server profile in where its chats read the token", async () => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, "1");
    vi.stubEnv("FAKE_AGY_LOGIN_CODE", "4/0Agood");
    const sink = path.join(home, "login-argv.json");
    vi.stubEnv("FAKE_AGY_LOGIN_SINK", sink);
    const sidebar = host({ connected: true });
    const device = () => deviceFrames(sidebar).at(-1);
    await sidebar.startDeviceLogin("agy", FAKE, undefined, { remote: false, agyProfile: "server" });
    await vi.waitFor(() => expect(device()).toMatchObject({ status: "waiting", needsCode: true }), { timeout: 15_000 });
    expect(JSON.parse(fs.readFileSync(sink, "utf8"))).toEqual(["acp", "--gemini-dir", path.resolve(home), "--app-data-dir", "antigravity-acp", "--login"]);
    await sidebar.onMessage({ type: "submitDeviceLoginCode", provider: "agy", code: "4/0Agood" }, "local");
    await vi.waitFor(() => expect(device()).toEqual({ status: "done" }), { timeout: 15_000 });
    expect(fs.existsSync(token("antigravity-acp"))).toBe(true);
    expect(sidebar.agyGoogleAuthenticated.server).toBe(true);
  });

  it("verifies a stored Google sign-in through the CLI", async () => {
    signIn();
    const sidebar = host({ method: "api-key" });
    await sidebar.connectAgy("google", FAKE, sidebar.focused);
    expect(sidebar.memento["grok.agySignInMethod"]).toBe("google");
    expect(sidebar.providerConnectionState.agy).toBe(true);
    await vi.waitFor(() => expect(deviceFrames(sidebar).at(-1)).toEqual({ status: "done" }));
    expect(sidebar.providerNeedsLogin.agy).toBe(false);
    expect(sidebar.adoptSessionsForConnectedProvider).toHaveBeenCalledWith("agy", sidebar.focused);
    expect(deviceFrames(sidebar).some((device: any) => device.status === "waiting")).toBe(false);
  });

  it("runs Google's browser sign-in through the CLI when nothing is stored, and connects", async () => {
    const sidebar = host();
    await sidebar.connectAgy("google", FAKE, sidebar.focused);
    await vi.waitFor(() => expect(deviceFrames(sidebar).at(-1)).toEqual({ status: "done" }), { timeout: 15_000 });
    const statuses = deviceFrames(sidebar).map((device: any) => device.status);
    expect(statuses[0]).toBe("starting");
    expect(statuses).toContain("verifying");
    expect(deviceFrames(sidebar).find((device: any) => device.status === "waiting").url)
      .toBe("https://accounts.google.com/o/oauth2/v2/auth?client_id=fake");
    expect(fs.existsSync(token())).toBe(true);
    expect(sidebar.providerNeedsLogin.agy).toBe(false);
    expect(sidebar.adoptSessionsForConnectedProvider).toHaveBeenCalled();
  });

  it("cancels a sign-in that is waiting on the browser, back to the choice", async () => {
    vi.stubEnv("FAKE_AGY_SIGN_IN", "hang");
    const sidebar = host();
    await sidebar.connectAgy("google", FAKE, sidebar.focused);
    await vi.waitFor(() => expect(deviceFrames(sidebar).some((device: any) => device.status === "waiting")).toBe(true), { timeout: 15_000 });
    await sidebar.onMessage({ type: "cancelDeviceLogin", provider: "agy" }, "local");
    expect(sidebar.deviceLogins.size).toBe(0);
    expect(sidebar.post.mock.calls.at(-1)[0]).toEqual(expect.objectContaining({ state: "agy-login", provider: "agy" }));
    expect(sidebar.post.mock.calls.at(-1)[0]).not.toHaveProperty("device");
    expect(fs.existsSync(token())).toBe(false);
  });
});

describe("Use a Gemini API key", () => {
  it("installs agy when a phone enters its first key", async () => {
    const sidebar = host();
    sidebar.locateProvider.mockReturnValue(undefined);
    sidebar.ensureAgyCli = vi.fn(async () => FAKE);
    await sidebar.onMessage({ type: "agySignIn", method: "api-key", key: KEY }, "remote", "phone");
    expect(sidebar.ensureAgyCli).toHaveBeenCalledWith({ clientId: "phone", tabToken: "tab" });
    expect(sidebar.secrets.get("grok.agy.geminiApiKey")).toBe(KEY);
    expect(sidebar.providerConnectionState.agy).toBe(true);
  });

  it("keeps a pasted key in HostSecrets only", async () => {
    const sidebar = host();
    await sidebar.onMessage({ type: "agySignIn", method: "api-key", key: `  ${KEY}  ` }, "local");
    expect(sidebar.secrets.get("grok.agy.geminiApiKey")).toBe(KEY);
    expect(sidebar.memento["grok.agySignInMethod"]).toBe("api-key");
    expect(sidebar.providerConnectionState.agy).toBe(true);
    expect(sidebar.providerNeedsLogin.agy).not.toBe(true);
    expect(sidebar.googleVoiceKeyAvailable).toBe(true);
    expect(sidebar.postVoiceConfigured).toHaveBeenCalled();
    expect(sidebar.adoptSessionsForConnectedProvider).toHaveBeenCalledWith("agy", sidebar.focused);
    // Nowhere else: not in state, not in a frame, not in the log.
    expect(JSON.stringify(sidebar.memento)).not.toContain(KEY);
    expect(JSON.stringify([...frames(sidebar.postLocal), ...frames(sidebar.post)])).not.toContain(KEY);
    expect(JSON.stringify(sidebar.host.appendLine.mock.calls)).not.toContain(KEY);
  });

  it("uses the saved key when none is pasted, and asks for one when there is none", async () => {
    const saved = host({ key: KEY });
    await saved.onMessage({ type: "agySignIn", method: "api-key" }, "local");
    expect(saved.providerConnectionState.agy).toBe(true);
    const none = host();
    await none.onMessage({ type: "agySignIn", method: "api-key" }, "local");
    expect(none.providerConnectionState.agy).toBeUndefined();
    expect(choices(none).at(-1)).toMatchObject({ reason: "Paste a Gemini API key." });
  });

  it("refuses something that is not a key, back on the choice and saving nothing", async () => {
    const sidebar = host();
    await sidebar.onMessage({ type: "agySignIn", method: "api-key", key: "two words" }, "local");
    expect(sidebar.secrets.size).toBe(0);
    expect(sidebar.providerConnectionState.agy).toBeUndefined();
    expect(choices(sidebar).at(-1)).toMatchObject({ reason: "That does not look like a Gemini API key." });
  });

  it("lands a key Google rejected back on the choice, saying so", async () => {
    const sidebar = host({ connected: true, method: "api-key", key: "bad-key" });
    await sidebar.rejectAgyCredential();
    expect(sidebar.providerNeedsLogin.agy).toBe(true);
    expect(choices(sidebar).at(-1)).toMatchObject({ reason: "Google rejected this API key." });
    // The next Connect still says why, until a choice is made.
    await sidebar.onMessage({ type: "runGrokLogin", provider: "agy" }, "local");
    expect(choices(sidebar).at(-1)).toMatchObject({ reason: "Google rejected this API key." });
    await sidebar.onMessage({ type: "agySignIn", method: "api-key", key: KEY }, "local");
    expect(sidebar.agySignInError).toBeUndefined();
    expect(sidebar.providerNeedsLogin.agy).toBe(false);
  });

  it("a refusal replayed from the conversation's history does not reject the new key", () => {
    const sidebar = host({ connected: true, method: "api-key", key: KEY });
    sidebar.rejectAgyCredential = vi.fn(async () => {});
    const session = new Session();
    session.gen = 3;
    session.replaying = true;
    sidebar.onAgyCredentialRejected(session, 3);
    expect(sidebar.rejectAgyCredential).not.toHaveBeenCalled();
    session.replaying = false;
    sidebar.onAgyCredentialRejected(session, 2);
    expect(sidebar.rejectAgyCredential).not.toHaveBeenCalled();
    sidebar.onAgyCredentialRejected(session, 3);
    expect(sidebar.rejectAgyCredential).toHaveBeenCalledTimes(1);
  });

});

describe("Disconnect and Sign out", () => {
  it("Disconnect keeps both the Google sign-in and the saved key, and Connect offers both again", async () => {
    signIn();
    const sidebar = host({ connected: true, method: "api-key", key: KEY });
    sidebar.persistProviderConnections = vi.fn(async () => {});
    await sidebar.logout("agy");
    expect(sidebar.providerConnectionState.agy).toBe(false);
    expect(fs.existsSync(token())).toBe(true);
    expect(sidebar.secrets.get("grok.agy.geminiApiKey")).toBe(KEY);
    await sidebar.onMessage({ type: "runGrokLogin", provider: "agy" }, "local");
    expect(row(sidebar)).toMatchObject({ connected: false, signInMethod: "api-key", savedSignIns: ["google", "api-key"] });
  });

  it("Sign out with Google clears the Google sign-in through ACP logout and keeps the key", async () => {
    signIn();
    const sidebar = host({ connected: true, method: "google", key: KEY });
    sidebar.persistProviderConnections = vi.fn(async () => {});
    await sidebar.logout("agy", { signOutCli: true });
    expect(sidebar.host.showWarningMessage).toHaveBeenCalledWith(expect.stringContaining("clears the Google sign-in"), { modal: true }, "Sign Out");
    expect(fs.existsSync(token())).toBe(false);
    expect(sidebar.secrets.get("grok.agy.geminiApiKey")).toBe(KEY);
    expect(sidebar.providerConnectionState.agy).toBe(false);
  });

  it("Sign out with Google clears both profiles through the CLI", async () => {
    signIn();
    const sidebar = host({ connected: true, method: "google" });
    const legacyToken = token("antigravity-acp");
    fs.mkdirSync(path.dirname(legacyToken), { recursive: true });
    fs.writeFileSync(legacyToken, "{}");
    sidebar.persistProviderConnections = vi.fn(async () => {});
    await sidebar.logout("agy", { signOutCli: true });
    expect(sidebar.host.showWarningMessage).toHaveBeenCalledWith(expect.stringContaining("clears the Google sign-in"), { modal: true }, "Sign Out");
    expect(fs.existsSync(token())).toBe(false);
    expect(fs.existsSync(legacyToken)).toBe(false);
    expect(sidebar.host.showErrorMessage).not.toHaveBeenCalled();
    expect(sidebar.providerConnectionState.agy).toBe(false);
  });

  it("Sign out with a key deletes the saved key and leaves the Google sign-in", async () => {
    signIn();
    const sidebar = host({ connected: true, method: "api-key", key: KEY });
    sidebar.persistProviderConnections = vi.fn(async () => {});
    await sidebar.logout("agy", { signOutCli: true });
    expect(sidebar.host.showWarningMessage).toHaveBeenCalledWith(expect.stringContaining("deletes the Gemini API key"), { modal: true }, "Sign Out");
    expect(sidebar.secrets.has("grok.agy.geminiApiKey")).toBe(false);
    expect(fs.existsSync(token())).toBe(true);
    expect(sidebar.providerConnectionState.agy).toBe(false);
  });

  it("keeps the account when the person declines", async () => {
    signIn();
    const sidebar = host({ connected: true, key: KEY });
    sidebar.host.showWarningMessage = vi.fn(async () => undefined);
    await sidebar.logout("agy", { signOutCli: true });
    expect(fs.existsSync(token())).toBe(true);
    expect(sidebar.providerConnectionState.agy).toBe(true);
  });
});

describe("Text forks through the host and an ACP subprocess", () => {
  const clients = new Set<NonNullable<Session["client"]>>();
  const metaKey = "grok.sessionMeta";
  const history = () => fs.readFileSync(path.join(home, "fork-requests.jsonl"), "utf8")
    .trim().split("\n").map(line => JSON.parse(line));
  const promptRequests = (id: string) => history().filter(row => row.method === "session/prompt" && row.params.sessionId === id);

  function makeHost(previous?: Record<string, unknown>, provider: "agy" | "deepseek" = "agy") {
    vi.stubEnv("FAKE_AGY_FORK_HISTORY", "1");
    vi.stubEnv("FAKE_AGY_SINK", path.join(home, "fork-requests.jsonl"));
    const sidebar = host({ connected: true, method: "api-key", key: KEY });
    Object.assign(sidebar.memento, structuredClone(previous ?? {}));
    const desk = vi.fn();
    sidebar.view = { webview: { postMessage: desk } };
    sidebar.postLocal = desk;
    sidebar.remoteClients = new RemoteClientState<Session>(home);
    sidebar.remoteClients.ready("phone");
    sidebar.remoteClients.setActive("phone", sidebar.focused);
    sidebar.sessionMetaWrites = Promise.resolve();
    sidebar.sessionCache = new Map();
    sidebar.pendingAttach = new Set();
    sidebar.pendingConfirms = new Map();
    sidebar.fullImagePaths = new Map();
    sidebar.pendingTurnDiffCaptures = new WeakSet();
    sidebar.turnOrderTimers = new Set();
    sidebar.host.getConfiguration = () => ({ get: (_key: string, fallback: unknown) => fallback, inspect: () => undefined });
    sidebar.localizeHistoryMessage = (message: HostMsg) => message;
    sidebar.providerRunSignal = () => new AbortController().signal;
    sidebar.isAuthorizedCwd = () => true;
    sidebar.authorizedSessionCwds = () => [home];
    sidebar.connectedProviders = sidebar.usableProviders = () => [provider];
    sidebar.terminalManager = { ownedBy: vi.fn(), releaseOwnedBy: vi.fn() };
    sidebar.configForcesAutoApprove = () => false;
    sidebar.providerDefaultForProject = () => "";
    sidebar.modelsForSession = () => [];
    sidebar.allAdapterCatalogs = () => [];
    sidebar.resolveLocalRepoTarget = () => undefined;
    sidebar.setStatus = (session: Session, status: Session["status"]) => { session.status = status; };
    for (const method of [
      "stopVoiceInput", "queueInFlightPlanCommentsOnExit", "warnOAuthShadowOnce", "cacheProviderModels",
      "touch", "reapPool", "maybeFlushQueuedSends",
      "restoreUsage", "mirrorToProjectsRail", "setProviderNeedsLogin", "refreshAgySaved",
      "publishSubscriptionUsage", "bindSubscriptionUsage", "refreshSubscriptionUsage",
      "retainUploadedFilesForSession", "refreshImplicitChip", "postChips", "reportSessionStart",
      "reportRemoteMessage", "startTurnDiffBaseline", "noteSessionActivity", "rememberProjectProvider",
      "maybeAskToAddProject", "noteLiveTurnEnded", "maybeGenerateTitle", "reportRequester",
    ]) sidebar[method] = vi.fn();
    if (provider === "deepseek") {
      vi.stubEnv("FAKE_DSH_SINK", path.join(home, "fork-requests.jsonl"));
      vi.stubEnv("DSH_AGENTS_HOME", path.join(home, "agents"));
      vi.stubEnv("DEEPSEEK_API_KEY", "");
      const cli = deepseekRuntimePaths(home).cli;
      fs.mkdirSync(path.dirname(cli), { recursive: true });
      fs.mkdirSync(path.join(home, ".git"), { recursive: true });
      fs.copyFileSync(path.join(__dirname, "fixtures/fake-deepseek-acp.cjs"), cli);
      sidebar.focused.provider = provider;
      sidebar.providerConnectionState = { deepseek: true };
      sidebar.deepseekOffered = () => true;
      sidebar.deepseekCredential = async () => ({ key: "fake-key", source: "saved" });
      const connector = (name: string, mode = "ok") => ({ name, command: process.execPath,
        args: [path.join(__dirname, "fixtures/fake-deepseek-connector.cjs"), mode], env: [] });
      sidebar.hostMcpServersFor = async () => [connector("good"), connector("GitHub", "fail")];
      sidebar.agentMcpServerFor = async () => connector("afkpilot");
      sidebar.locateProvider = () => home;
      sidebar.createProviderBackend = (_provider: string, harness: "default" | "minimal") =>
        new DeepSeekBackend({ storageRoot: home, harness, nodePath: process.execPath });
      sidebar.historyCwdFor = () => home;
      sidebar.newLocalSession = () => new Session();
      sidebar.defaultProviderForProject = () => "deepseek";
      sidebar.findUnusedEmptySession = vi.fn();
      sidebar.worktreeCache = [];
      sidebar.captureRemoteRequester = GrokSidebar.prototype["captureRemoteRequester"];
      for (const method of [
        "clearSettledCliUpdates", "parkFocused", "parkRemoteSession", "dropRemoteVoice", "persistWorktreeBinding",
        "sweepEmptySessions", "postRepoCatalog", "sendRemoteSessionList",
      ]) sidebar[method] = vi.fn();
    }
    const start = sidebar.startSession.bind(sidebar);
    sidebar.startSession = async (...args: any[]) => {
      const client = await start(...args);
      expect(client, JSON.stringify(desk.mock.calls.filter(([frame]) => frame.type === "error"))).toBeDefined();
      clients.add(client);
      await sidebar.sessionMetaWrites;
      return client;
    };
    const open = async (id: string, cwd: string) => {
      const child = new Session();
      child.provider = provider;
      child.cwd = cwd;
      sidebar.focused = child;
      sidebar.remoteClients.setActive("phone", child);
      await sidebar.startSession(id, child);
    };
    sidebar.openSession = vi.fn(open);
    sidebar.openRemoteSession = vi.fn(async (_clientId: string, id: string, cwd: string) => open(id, cwd));
    return sidebar;
  }

  afterEach(async () => {
    for (const client of clients) {
      client.removeAllListeners();
      await client.dispose();
    }
    clients.clear();
  });

  it.each([
    ["default", "continue", "local"], ["minimal", "branch", "local"],
    ["minimal", "edit", "remote"], ["default", "first-edit", "remote"],
  ] as const)("DeepSeek %s %s starts a normal new session on %s and hands over exactly the selected turns", async (harness, action, origin) => {
    const sidebar = makeHost(undefined, "deepseek");
    const parent: Session = sidebar.focused;
    parent.deepseekHarness = harness;
    const first = await sidebar.startSession(undefined, parent, "replace", undefined, {
      modelId: '["deepseek-official","deepseek-v4-pro"]', deepseekHarness: harness,
    });
    const parentId = parent.activeSessionId!;
    const model = first.currentModelId;
    expect(model).toBe('["deepseek-official","deepseek-v4-pro"]');
    await sidebar.updateSessionMeta(current => ({ ...current, [parentId]: { ...current[parentId], customName: "Source" } }));
    await sidebar.handleSend("First prompt", false, parent, "local");
    await sidebar.handleSend("Second prompt", false, parent, "local");
    const userFrames = parent.buffer.filter(frame => frame.type === "userMessage");
    const ends = parent.buffer.filter(frame => frame.type === "agentEnd");
    expect(userFrames[0].forkBefore).toBe(FIRST_PROMPT_EDIT);
    expect(ends[0].forkPoint).toBeTruthy();
    expect(userFrames[1].forkBefore).toBeTruthy();
    const sourceBuffer = structuredClone(parent.buffer);
    const actionMessage: WebviewMsg = action === "continue"
      ? { type: "forkSession", sessionId: parentId }
      : { type: "forkAtReply", sessionId: parentId,
        messageId: action === "branch" ? ends[0].forkPoint! : action === "edit" ? userFrames[1].forkBefore! : FIRST_PROMPT_EDIT,
        ...(action.endsWith("edit") ? { draft: "Edited prompt" } : {}),
      };
    await sidebar.onMessage(actionMessage, origin, origin === "remote" ? "phone" : undefined);
    const child: Session = origin === "remote" ? sidebar.remoteClients.active("phone") : sidebar.focused;
    expect(child, JSON.stringify(sidebar.reportRequester.mock.calls)).not.toBe(parent);
    expect(child.activeSessionId).not.toBe(parentId);
    expect(child.provider, JSON.stringify(sidebar.reportRequester.mock.calls)).toBe("deepseek");
    expect(child.deepseekHarness).toBe(harness);
    expect(child.client?.currentModelId).toBe(model);
    expect(parent.buffer).toEqual(sourceBuffer);
    const id = child.activeSessionId!;
    const meta = sidebar.memento[metaKey][id];
    if (action === "first-edit") {
      expect(meta.promptHandoff).toBeUndefined();
      expect(sidebar.reportRequester).toHaveBeenLastCalledWith(expect.objectContaining({ clientId: "phone" }), "info",
        expect.stringContaining("Your prompt is in a new chat"));
    } else {
      expect(meta.customName).toBe("(Fork) Source");
      expect(meta.promptHandoff).toContain(AGY_HANDOFF_MARKER);
      expect(meta.promptHandoff).toContain("User: First prompt\nAssistant: done");
      expect(meta.promptHandoff.includes("Second prompt")).toBe(action === "continue");
      expect(meta.promptHandoff.endsWith(HANDOFF_FOOTER)).toBe(true);
      const sessionFrames = origin === "remote" ? sidebar.sendRemoteClient.mock.calls.map(([, frame]) => frame) : frames(sidebar.postLocal);
      expect(sessionFrames).toContainEqual(expect.objectContaining({ type: "sessionName", sessionId: id, hasHistory: true }));
      expect(sidebar.reportRequester).toHaveBeenLastCalledWith(origin === "remote" ? expect.objectContaining({ clientId: "phone" }) : undefined,
        "info", expect.stringContaining("DeepSeek can't branch a conversation, so it got"));
    }
    if (action.endsWith("edit")) {
      expect(sidebar.sendRemoteClient.mock.calls.map(([, frame]) => frame)).toContainEqual({
        type: "restoreComposer", sessionId: id, text: "Edited prompt", draft: true,
      });
    }
    await sidebar.handleSend("Follow-up", false, child, origin);
    await sidebar.handleSend("Second send", false, child, origin);
    expect(promptRequests(id).map(row => row.params.prompt)).toEqual([
      [...(action === "first-edit" ? [] : [{ type: "text", text: meta.promptHandoff + "\n\n" }]), { type: "text", text: "Follow-up" }],
      [{ type: "text", text: "Second send" }],
    ]);
    expect(history().filter(row => ["session/fork", "session/load", "session/truncate"].includes(row.method))).toEqual([]);
    expect(history().filter(row => row.method === "session/new")).toHaveLength(2);
    expect(history().filter(row => row.method === "session/new").map(row => row.params.mcpServers.map((server: any) => server.name)))
      .toEqual([["good", "afkpilot"], ["good", "afkpilot"]]);
    for (const chat of [parent, child]) expect(chat.buffer.filter(frame => frame.type === "planNotice" && frame.text.includes("GitHub (didn't start)"))).toHaveLength(1);
    const notice = expect.objectContaining({ type: "planNotice", text: expect.stringContaining("GitHub (didn't start)") });
    expect(frames(sidebar.postLocal)).toContainEqual(notice);
    expect(sidebar.sendRemoteClient.mock.calls.map(([, frame]) => frame)).toContainEqual(notice);
    if (action !== "first-edit") expect(sidebar.memento[metaKey][id].promptHandoff).toBeNull();
  });

  it("switches an unsent DeepSeek reply branch to Antigravity through ACP and sends its selected turns", async () => {
    const sidebar = makeHost(undefined, "deepseek");
    const parent: Session = sidebar.focused;
    await sidebar.startSession(undefined, parent);
    await sidebar.handleSend("First prompt", false, parent, "local");
    await sidebar.handleSend("Later prompt", false, parent, "local");
    const point = parent.buffer.find(frame => frame.type === "agentEnd" && frame.forkPoint);
    await sidebar.forkFocusedSession(parent, undefined, { type: "forkAtReply", sessionId: parent.activeSessionId, messageId: point.forkPoint });
    const branch: Session = sidebar.focused;
    const before = sidebar.memento[metaKey][branch.activeSessionId!];
    expect(branch.hasHistory).toBe(false);
    expect(before.promptHandoff).toContain("User: First prompt\nAssistant: done");
    expect(before.promptHandoff).not.toContain("Later prompt");
    expect(before.continuationFile).toBeUndefined();

    sidebar.providerConnectionState.agy = true;
    sidebar.connectedProviders = sidebar.usableProviders = () => ["deepseek", "agy"];
    sidebar.locateProvider = (provider: string) => provider === "agy" ? FAKE : home;
    sidebar.focusSession = (target: Session) => { sidebar.focused = target; };
    sidebar.sessionCwdsForRepo = () => [home];
    sidebar.buildSessionsList = () => ({ entries: [] });
    await sidebar.switchModel("", branch, undefined, "agy");
    const target: Session = sidebar.focused;
    expect(target).not.toBe(branch);
    expect(target.provider).toBe("agy");
    expect(target.client?.continuation).toBe(true);
    const id = target.activeSessionId!;
    expect(sidebar.memento[metaKey][id]).toMatchObject({ promptHandoff: before.promptHandoff });
    expect(sidebar.memento[metaKey][id].continuationFile).toBeUndefined();
    await sidebar.handleSend("Follow-up", false, target, "local");
    expect(promptRequests(id).map(row => row.params.prompt)).toEqual([
      [{ type: "text", text: before.promptHandoff }, { type: "text", text: "Follow-up" }],
    ]);
    expect(sidebar.memento[metaKey][id].promptHandoff).toBeNull();
  });

  it("DeepSeek reopens a hand-off chat through resume, hides the preamble and forks its visible turns", async () => {
    const sidebar = makeHost(undefined, "deepseek");
    const parent: Session = sidebar.focused;
    await sidebar.startSession(undefined, parent, "replace", undefined, { deepseekHarness: "minimal" });
    await sidebar.handleSend("Earlier private prompt", false, parent, "local");
    await sidebar.forkFocusedSession(parent);
    const child: Session = sidebar.focused;
    const id = child.activeSessionId!;
    const handoff = sidebar.memento[metaKey][id].promptHandoff;
    await sidebar.handleSend("Question after fork", false, child, "local");
    const wireText = promptRequests(id)[0].params.prompt.map((block: { text: string }) => block.text).join("");
    // Reconstruct the fake subprocess's committed messages using the physical
    // rows captured from the real pinned Minimal runtime.
    const records = fs.readFileSync(path.join(__dirname, "fixtures/deepseek-minimal.v4.jsonl"), "utf8")
      .trimEnd().split("\n").map(line => JSON.parse(line));
    const header = { ...records[0], id, cwd: home };
    const user = records.find(event => event.type === "user/message" && event.data.source.kind === "user");
    const assistant = records.find(event => event.type === "assistant/message" && event.data.message.content[0].type === "text");
    user.data.content = [{ type: "text", text: wireText }];
    assistant.data.message.content = [{ type: "text", text: "done" }];
    const events = [records.find(event => event.type === "turn/start"), user, assistant, records.find(event => event.type === "turn/end")];
    const folder = path.join(home, "deepseek-home", "minimal", "sessions", "fixture-project", id);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "session.v4.jsonl"),
      [header, ...events.map((event, seq) => ({ ...event, seq }))].map(value => JSON.stringify(value)).join("\n") + "\n");
    // Simulate the hand-off being committed by dsh before AFK could clear its
    // pending metadata, then destroy the live clients to force a cold open.
    await sidebar.updateSessionMeta(current => ({ ...current, [id]: { ...current[id], promptHandoff: handoff } }));
    for (const client of clients) {
      client.removeAllListeners();
      await client.dispose();
    }
    clients.clear();
    const reopened = makeHost(sidebar.memento, "deepseek");
    await reopened.startSession(id);
    expect(reopened.focused.userMessageCount).toBe(1);
    expect(reopened.focused.buffer).toContainEqual(expect.objectContaining({ type: "userMessageChunk", text: "Question after fork" }));
    const restored = reopened.focused.buffer;
    const omissions = restored.filter((frame: any) => frame.type === "planNotice" && frame.text.includes("GitHub (didn't start)"));
    expect(omissions).toHaveLength(1);
    expect(restored.indexOf(omissions[0])).toBeGreaterThan(restored.findIndex((frame: any) => frame.type === "userMessageChunk"));
    expect(frames(reopened.postLocal)).toContainEqual(omissions[0]);
    expect(reopened.sendRemoteClient.mock.calls.map(([, frame]) => frame)).toContainEqual(omissions[0]);
    expect(JSON.stringify(reopened.focused.buffer)).not.toContain("Earlier private prompt");
    expect(JSON.stringify(reopened.focused.buffer)).not.toContain(AGY_HANDOFF_MARKER);
    expect(reopened.memento[metaKey][id].promptHandoff).toBeNull();
    const point = reopened.focused.buffer.find(frame => frame.type === "agentEnd" && frame.forkPoint);
    await reopened.forkFocusedSession(reopened.focused, undefined, { type: "forkAtReply", sessionId: id, messageId: point.forkPoint });
    const next = reopened.focused.activeSessionId;
    const nextHandoff = reopened.memento[metaKey][next].promptHandoff;
    expect(nextHandoff).toContain("User: Question after fork\nAssistant: done");
    expect(nextHandoff).not.toContain("Earlier private prompt");
    expect(nextHandoff.match(/\[AFK Pilot: earlier conversation\]/g)).toHaveLength(1);
    expect(history().filter(row => row.method === "session/resume" && row.params.sessionId === id)).toHaveLength(1);
    expect(history().filter(row => row.method === "session/resume" && row.params.sessionId === id)[0].params.mcpServers.map((server: any) => server.name)).toEqual(["good", "afkpilot"]);
    expect(history().some(row => ["session/fork", "session/load", "session/truncate"].includes(row.method))).toBe(false);
  });

  it.each(["live", "replay", "parked"] as const)("matches a %s button to its exact cut and preserves the parent", async where => {
    const sidebar = makeHost();
    const parent: Session = sidebar.focused;
    parent.worktree = { path: home, label: "Topic worktree", sourceGitRoot: path.dirname(home) };
    const original = await sidebar.startSession();
    const parentId = parent.activeSessionId!;
    await sidebar.updateSessionMeta(current => ({ ...current, [parentId]: { ...current[parentId], customName: "Source" } }));
    await sidebar.handleSend("First prompt", false, parent, "local");
    await sidebar.handleSend("Second prompt", false, parent, "local");
    expect(parent.userMessageCount).toBe(2);
    if (where === "replay") await sidebar.startSession(parentId);
    const replyPoints = parent.buffer.filter(m => m.type === (where === "replay" ? "messageChunk" : "agentEnd")
      && "forkPoint" in m && m.forkPoint);
    expect(replyPoints).toHaveLength(where === "replay" ? 4 : 2);
    const prompts = parent.buffer.filter(m => (m.type === "userMessage" || m.type === "userMessageChunk") && m.forkBefore);
    // The first prompt has no reply before it: its Edit opens a new chat instead.
    expect(prompts[0]).toMatchObject({ text: "First prompt", forkBefore: FIRST_PROMPT_EDIT });
    const edit = prompts[1];
    expect(prompts).toHaveLength(2);
    expect(edit).toMatchObject({ text: "Second prompt", forkBefore: expect.any(String) });
    if (where === "parked") {
      await sidebar.detachClient(parent).dispose();
      sidebar.postSessionName(parent);
      expect(sidebar.postLocal).toHaveBeenLastCalledWith(expect.objectContaining({ turnForkSupported: true }));
    }
    const webview = bootWebview({ vscode: true });
    dispatch(webview.window, { type: "providerState", providers: [{ id: "agy", connected: true }] });
    for (const frame of frames(sidebar.postLocal)) dispatch(webview.window, frame);
    const buttons = webview.doc.querySelectorAll(".msg.agent .msg-fork-btn");
    expect(buttons).toHaveLength(2);
    expect(buttons[0].closest(".msg")?.textContent).toContain("First prompt");
    const confirmFork = async (button: Element) => {
      click(webview.window, button);
      click(webview.window, webview.doc.querySelector(".confirm-overlay .confirm-primary")!);
      await Promise.resolve();
    };
    await confirmFork(buttons[0]);
    const clickedReply = webview.posted.at(-1) as Extract<WebviewMsg, { type: "forkAtReply" }>;
    expect(clickedReply).toMatchObject({ type: "forkAtReply", sessionId: parentId });
    const requester = where === "replay" ? { clientId: "phone" } : undefined;
    await sidebar.forkFocusedSession(parent, requester, clickedReply);
    const copy: Session = sidebar.focused;
    expect(copy.activeSessionId).not.toBe(parentId);
    const saved = sidebar.memento[metaKey][copy.activeSessionId!];
    expect(saved).toMatchObject({ customName: "(Fork) Source", provider: "agy", providerCwd: home,
      agyProgram: "server", worktreePath: home, worktreeLabel: "Topic worktree" });
    expect(saved.agyForkHandoff).toContain("User: First prompt\nAssistant: Reply to First prompt\n");
    expect(saved.agyForkHandoff).not.toContain("Second prompt");
    expect(saved.agyForkHandoff).not.toContain("Private thinking");
    expect(sidebar.reportRequester).toHaveBeenCalledWith(requester, "info",
      "Forked into \"(Fork) Source\". Antigravity can't branch a conversation, so it got the conversation up to that reply as text. The original conversation is unchanged and is in your session history as \"Source\". Files on disk were not touched.");
    expect(copy.userMessageCount).toBe(0);
    expect(parent.activeSessionId).toBe(parentId);
    if (where === "live") {
      expect(parent.client).toBe(original);
      const creates = history().filter(row => row.method === "session/new");
      expect(creates).toHaveLength(2);
      // The copy is created without tools (its own client gives it some when it loads), so the parent keeps its
      // messaging capability; everything else is the parent's.
      expect(creates[1].params).toEqual({ ...creates[0].params, mcpServers: [] });
      (sidebar as any).agentSessionDirectory = new AgentSessionDirectory();
      const env = Object.fromEntries(creates[0].params.mcpServers[0].env.map(({ name, value }: any) => [name, value]));
      expect(JSON.parse((await hostToolCaller(env.AFKPILOT_MCP_URL, fs.readFileSync(env.AFKPILOT_MCP_TOKEN_FILE, "utf8"))("list_sessions", {})).text)).toEqual(
        expect.arrayContaining([expect.objectContaining({ title: "Source" })]));
      await sidebar.handleSend("Parent still works", false, parent, "local");
      expect(promptRequests(parentId)).toHaveLength(3);
      expect(promptRequests(copy.activeSessionId!)).toHaveLength(0);
    }
    if (where !== "parked" && edit && "forkBefore" in edit) {
      sidebar.focused = parent;
      sidebar.remoteClients.setActive("phone", parent);
      const edits = webview.doc.querySelectorAll(".msg.user .msg-fork-btn");
      expect(edits).toHaveLength(2);
      await confirmFork(edits[0]);
      expect(webview.posted.at(-1)).toEqual({ type: "forkAtReply", sessionId: parentId, messageId: FIRST_PROMPT_EDIT, draft: "First prompt" });
      await confirmFork(edits[1]);
      const clickedEdit = webview.posted.at(-1) as Extract<WebviewMsg, { type: "forkAtReply" }>;
      expect(clickedEdit).toEqual({ type: "forkAtReply", sessionId: parentId, messageId: edit.forkBefore, draft: "Second prompt" });
      await sidebar.forkFocusedSession(parent, requester, clickedEdit);
      const edited = sidebar.focused.activeSessionId;
      expect(sidebar.memento[metaKey][edited].agyForkHandoff).toBe(saved.agyForkHandoff);
      expect(sidebar.postLocal.mock.calls).toContainEqual([{ type: "restoreComposer", sessionId: edited, text: "Second prompt", draft: true }]);
      expect(sidebar.reportRequester).toHaveBeenLastCalledWith(requester, "info", expect.stringContaining(
        "so it got the turns before your edit as text. The original conversation is unchanged and is in your session history as \"Source\". Files on disk were not touched. Attachments stay with the original message. Add them again if needed."));
    }
  });

  it("keeps the first handoff across a restart and never posts its payload to the desk or the phone", async () => {
    const sidebar = makeHost();
    await sidebar.startSession();
    const parentId = sidebar.focused.activeSessionId;
    // Not started yet, so the composer may offer another project.
    sidebar.postSessionName(sidebar.focused);
    expect(sidebar.postLocal).toHaveBeenLastCalledWith(expect.objectContaining({ type: "sessionName", sessionId: parentId, newChat: true }));
    await sidebar.updateSessionMeta(current => ({ ...current, [parentId]: { ...current[parentId], customName: "Named original" } }));
    await sidebar.handleSend("Unique past wording", false, sidebar.focused, "local");
    await sidebar.handleSend("Last original question", false, sidebar.focused, "local");
    await sidebar.forkFocusedSession(sidebar.focused);
    const id = sidebar.focused.activeSessionId;
    const handoff = sidebar.memento[metaKey][id].agyForkHandoff;
    expect(handoff).toContain("User: Last original question");
    expect(sidebar.reportRequester).toHaveBeenLastCalledWith(undefined, "info", expect.stringContaining("so it got the conversation as text."));
    for (const client of clients) {
      client.removeAllListeners();
      await client.dispose();
    }
    const reopened = makeHost(sidebar.memento);
    await reopened.startSession(id);
    expect(reopened.memento[metaKey][id].agyForkHandoff).toBe(handoff);
    // No message yet, but it carries the earlier conversation: not a new chat, and no new worktree.
    reopened.postSessionName(reopened.focused);
    const forkName = reopened.postLocal.mock.calls.at(-1)[0];
    expect(forkName).toMatchObject({ type: "sessionName", sessionId: id, name: "(Fork) Named original" });
    expect(forkName.hasHistory).toBe(true);
    expect(forkName.newChat).toBeUndefined();
    await reopened.handleSend("Question after fork", false, reopened.focused, "local");
    await reopened.handleSend("Second send", false, reopened.focused, "local");
    expect(promptRequests(id).map(row => row.params.prompt)).toEqual([
      [{ type: "text", text: handoff }, { type: "text", text: "Question after fork" }],
      [{ type: "text", text: "Second send" }],
    ]);
    expect(reopened.memento[metaKey][id].agyForkHandoff).toBeNull();
    await reopened.startSession(id);
    const desk = frames(reopened.postLocal);
    const phone: HostMsg[] = reopened.sendRemoteClient.mock.calls.map(([, message]: any[]) => message);
    expect(desk).toContainEqual(expect.objectContaining({
      type: "sessionName", sessionId: id, name: "(Fork) Named original", turnForkSupported: true,
    }));
    for (const out of [desk, phone, reopened.focused.buffer]) {
      expect(out.flatMap((frame: HostMsg) => frame.type === "historyBatch" ? frame.messages : [frame]))
        .toContainEqual(expect.objectContaining({ type: "userMessageChunk", text: "Question after fork" }));
      expect(JSON.stringify(out)).not.toContain("Unique past wording");
      expect(JSON.stringify(out)).not.toContain("[AFK Pilot: earlier conversation]");
    }
    expect(reopened.focused.userMessageCount).toBe(2);
    expect(JSON.stringify(reopened.host.appendLine.mock.calls)).not.toContain("Unique past wording");
  });

  it.each(["before", "after"] as const)("reconciles a prompt failure %s agy saves its first send", async (failure) => {
    const sidebar = makeHost();
    await sidebar.startSession();
    await sidebar.handleSend("Private original", false, sidebar.focused, "local");
    await sidebar.forkFocusedSession(sidebar.focused);
    const child: Session = sidebar.focused;
    const id = child.activeSessionId!;
    const handoff = sidebar.memento[metaKey][id].agyForkHandoff;
    const originalClient = child.client;
    await sidebar.handleSend("refuse " + failure + " saving", false, child, "local");
    expect(sidebar.memento[metaKey][id].agyForkHandoff).toBe(handoff);
    await sidebar.handleSend("Retry the send", false, child, "local");
    expect(child.client).not.toBe(originalClient);
    expect(promptRequests(id).map(row => row.params.prompt)).toEqual([
      [{ type: "text", text: handoff }, { type: "text", text: "refuse " + failure + " saving" }],
      [...(failure === "before" ? [{ type: "text", text: handoff }] : []), { type: "text", text: "Retry the send" }],
    ]);
    expect(sidebar.memento[metaKey][id].agyForkHandoff).toBeNull();
    expect(JSON.stringify([frames(sidebar.postLocal), sidebar.sendRemoteClient.mock.calls, sidebar.host.appendLine.mock.calls]))
      .not.toContain("[AFK Pilot: earlier conversation]");
  });
});
