import { afterEach, describe, expect, it, vi } from "vitest";
import { GrokSidebar } from "../src/sidebar";
import { Session } from "../src/session";
import { CLOUD_ENVIRONMENT_ENV } from "../src/remote-frames";
import { installAgyCli } from "../src/agy-cli-lifecycle";
import { installManagedDeepSeek } from "../src/deepseek-managed-installer";
import { allowFromRemote, INBOUND_DISPOSITION, REMOTE_REQUIRES_BOUND_SESSION, transformHostMsgForRemote } from "../src/remote-policy";
import { parseWebviewMsg } from "../src/desktop/webview-msg-validate";

vi.mock("../src/agy-cli-lifecycle", async original => ({ ...await original<object>(), installAgyCli: vi.fn() }));
vi.mock("../src/deepseek-managed-installer", async original => ({ ...await original<object>(), installManagedDeepSeek: vi.fn() }));
afterEach(() => { vi.resetAllMocks(); vi.unstubAllEnvs(); });

function host() {
  const s: any = Object.create(GrokSidebar.prototype);
  s.focused = new Session(); s.pool = new Set([s.focused]);
  s.workspaceRoot = () => "/work";
  s.remoteClients = { active: () => s.focused, cwd: () => "/work", clients: () => [] };
  const requester = { clientId: "phone", tabToken: "same-tab" };
  s.captureRemoteRequester = () => requester;
  s.context = { globalStorageUri: { fsPath: "/storage" } };
  s.host = { appendLine: vi.fn(), getConfiguration: () => ({ get: (_: string, fallback: unknown) => fallback }), showWarningMessage: vi.fn(), revealChatView: vi.fn() };
  s.locateProvider = vi.fn(() => undefined);
  s.installedAgyCli = vi.fn(() => undefined);
  s.state = { get: (_: string, fallback: unknown) => fallback };
  s.context.secrets = { get: async () => undefined };
  s.agyGoogleAuthenticated = {};
  s.agyGoogleStored = vi.fn(async () => false);
  s.postLocal = vi.fn(); s.sendRemoteRequester = vi.fn(); s.postProviderState = vi.fn();
  return { s, requester };
}

describe("remote provider setup", () => {
  it.each(["installAgy", "cancelAgyInstall", "agySignIn", "installDeepSeek", "cancelDeepSeekInstall", "installVibe", "cancelVibeInstall", "deepseekConnect", "disconnectProvider"] as const)("admits %s only at full tier, without a conversation", type => {
    expect(INBOUND_DISPOSITION[type]).toBe("full");
    expect(REMOTE_REQUIRES_BOUND_SESSION[type]).toBe(false);
    for (const isCloud of [false, true]) {
      expect(allowFromRemote(type, "full", { isCloud })).toBe(true);
      expect(allowFromRemote(type, "propose", { isCloud })).toBe(false);
      expect(allowFromRemote(type, "read-only", { isCloud })).toBe(false);
    }
  });

  it.each(["installVibe", "cancelVibeInstall"] as const)("validates the Vibe-specific %s message", type => {
    expect(parseWebviewMsg({ type })).toEqual({ type });
  });

  it.each(["agy", "deepseek"] as const)("routes %s install progress and completion to the requester", async provider => {
    const { s, requester } = host();
    const cli = vi.mocked(installAgyCli);
    const managed = vi.mocked(installManagedDeepSeek);
    cli.mockResolvedValue({ binary: "/installed", version: "1.5.8" });
    managed.mockImplementation(async options => {
      options.onProgress?.("downloading", { receivedBytes: 1, totalBytes: 4 });
      options.onProgress?.("downloading", { receivedBytes: 2, totalBytes: 4 });
      return "/installed";
    });
    await s.onMessage({ type: provider === "agy" ? "installAgy" : "installDeepSeek" }, "remote", "phone");
    expect(provider === "agy" ? cli : managed).toHaveBeenCalledOnce();
    const frames = s.sendRemoteRequester.mock.calls.map(([target, frame]: any[]) => {
      expect(target).toBe(requester); return frame;
    });
    expect(frames).toContainEqual(provider === "agy" ? { type: "agyInstallProgress", provider, phase: "installing" }
      : expect.objectContaining({ type: "agyInstallProgress", provider, phase: "downloading", receivedBytes: 2 }));
    expect(frames.at(-1)).toMatchObject({ type: "onboarding", provider, state: provider === "agy" ? "agy-login" : "deepseek-login" });
    expect(s.postLocal).not.toHaveBeenCalled();
    expect(transformHostMsgForRemote(frames[0], {} as any)).toEqual(frames[0]);
  });

  it.each(["agy", "deepseek"] as const)("lets a remote cancel %s and receive its failure", async provider => {
    const { s } = host();
    let started!: () => void;
    const ready = new Promise<void>(resolve => { started = resolve; });
    const waitForCancel = <T>(signal: AbortSignal) => new Promise<T>((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      started();
    });
    vi.mocked(installAgyCli).mockImplementation(options => waitForCancel(options.signal!));
    vi.mocked(installManagedDeepSeek).mockImplementation(options => waitForCancel(options.signal));
    const installing = s.onMessage({ type: provider === "agy" ? "installAgy" : "installDeepSeek" }, "remote", "phone");
    await ready;
    await s.onMessage({ type: provider === "agy" ? "cancelAgyInstall" : "cancelDeepSeekInstall" }, "remote", "phone");
    await installing;
    expect(s.sendRemoteRequester.mock.calls.at(-1)[1]).toMatchObject({ state: provider === "agy" ? "missing-agy" : "missing-deepseek", reason: expect.stringContaining("cancelled") });
  });

  it.each(["agy", "deepseek", "vibe"] as const)("disconnects %s without a host dialog, even during a reply", async provider => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, "");
    const { s } = host(); s.focused.provider = provider; s.focused.status = "busy";
    s.finishProviderLogout = vi.fn();
    await s.onMessage({ type: "disconnectProvider", provider }, "remote", "phone");
    expect(s.finishProviderLogout).toHaveBeenCalledWith(provider, expect.any(Function));
    expect(s.host.showWarningMessage).not.toHaveBeenCalled();
    expect(parseWebviewMsg({ type: "disconnectProvider", provider })).toEqual({ type: "disconnectProvider", provider });
    expect(parseWebviewMsg({ type: "disconnectProvider", provider: "unknown" })).toBeNull();
  });

  it.each(["agy", "deepseek", "vibe"] as const)("reveals chat before a VS Code Settings %s Connect reply", async provider => {
    const { s } = host(); s.onMessage = vi.fn();
    s.chatReadyForHandoff = true;
    await s.onSettingsPanelMessage({ type: "runGrokLogin", provider });
    expect(s.host.revealChatView).toHaveBeenCalledOnce();
    expect(s.host.revealChatView.mock.invocationCallOrder[0]).toBeLessThan(s.onMessage.mock.invocationCallOrder[0]);
    expect(s.onMessage).toHaveBeenCalledWith({ type: "runGrokLogin", provider }, "local");
  });

  it.each(["agy", "deepseek", "vibe"] as const)("waits for cold chat's ready before answering Settings %s Connect", async provider => {
    const { s } = host(); s.onMessage = vi.fn();
    await s.onSettingsPanelMessage({ type: "runGrokLogin", provider });
    expect(s.onMessage).not.toHaveBeenCalled();
    expect(s.pendingProviderSetup).toBe(provider);
    s.postInitialState = vi.fn(); s.postRepoCatalog = vi.fn(); s.postSessionsList = vi.fn();
    s.firstBootScanCompleted = true;
    await GrokSidebar.prototype["onAdmittedMessage"].call(s, { type: "ready" }, "local");
    expect(s.onMessage).toHaveBeenCalledOnce();
    expect(s.onMessage).toHaveBeenCalledWith({ type: "runGrokLogin", provider }, "local");
    expect(s.pendingProviderSetup).toBeUndefined();
  });
});

describe("Vibe account lifecycle", () => {
  it("starts remote authorization without granting consent before the credential is verified", async () => {
    const { s } = host();
    s.locateProvider = vi.fn(() => "/installed");
    s.hasProviderConsent = vi.fn(() => false);
    s.startDeviceLogin = vi.fn();
    s.setProviderConnected = vi.fn();
    await s.onMessage({ type: "runGrokLogin", provider: "vibe" }, "remote", "phone");
    expect(s.setProviderConnected).not.toHaveBeenCalled();
    expect(s.startDeviceLogin).toHaveBeenCalledWith("vibe", "/installed", "phone", { remote: true });
  });

  it.each([false, true])("grants consent only after a live Vibe verification (cancelled=%s)", async cancelled => {
    const { s } = host();
    const controller = new AbortController();
    s.probeVibeAuth = vi.fn(async () => { if (cancelled) controller.abort(); return true; });
    s.setProviderNeedsLogin = vi.fn();
    s.setProviderConnected = vi.fn();
    s.warmVibeModels = vi.fn();
    s.updateVibeOnUpgrade = vi.fn();
    s.deviceLoginSession = vi.fn(() => s.focused);
    s.adoptSessionsForConnectedProvider = vi.fn();
    const send = vi.fn();
    await s.confirmDeviceLoginInner("vibe", send, "Mistral Vibe", () => ({}), controller.signal);
    if (cancelled) {
      expect(s.setProviderConnected).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
    } else {
      expect(s.setProviderConnected).toHaveBeenCalledWith("vibe", true);
      expect(send).toHaveBeenCalledWith({ status: "done" });
    }
  });

  it.each([false, true])("signs Vibe out from the desk command and a cloud machine's button (cloud=%s)", async cloud => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, cloud ? "1" : "");
    vi.stubEnv("MISTRAL_API_KEY", "");
    const { s } = host();
    s.locateProvider = vi.fn(() => "/installed");
    s.providerRunSignal = () => new AbortController().signal;
    s.finishProviderLogout = vi.fn();
    let authenticated = true;
    const client = { start: vi.fn(), authStatus: vi.fn(async () => ({ authenticated, signOutAvailable: authenticated })),
      logout: vi.fn(async () => { authenticated = false; }), dispose: vi.fn() };
    s.vibeAuthClient = vi.fn(() => client);
    if (cloud) await s.onMessage({ type: "logout", provider: "vibe" }, "remote", "phone");
    else {
      s.disconnectProvider = vi.fn();
      await s.onMessage({ type: "logout", provider: "vibe" }, "local");
      expect(s.disconnectProvider).toHaveBeenCalledOnce();
      expect(client.logout).not.toHaveBeenCalled();
      await s.logout("vibe", { signOutCli: true });
    }
    expect(client.logout).toHaveBeenCalledOnce();
    expect(client.authStatus).toHaveBeenCalledTimes(2);
    expect(s.finishProviderLogout).toHaveBeenCalledOnce();
  });

  it.each([
    { where: "computer", clientId: undefined, flow: undefined }, { where: "phone", clientId: "phone", flow: "device" },
  ])("shows a sign-in only where it was asked for, and a project switch leaves it running ($where)", async ({ clientId, flow }) => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, "");
    const { s } = host();
    s.providerRunSignal = () => new AbortController().signal;
    s.host.openExternal = vi.fn(); s.remoteClients.tabToken = () => "same-tab"; s.remoteClients.clientForTabToken = () => clientId;
    s.deviceLoginPreflightShown = new Set(); s.deviceLogins = new Map(); s.providerLoginAttempts = new Map();
    s.beginDeviceLoginWork = vi.fn(); s.endDeviceLoginWork = vi.fn();
    s.sendRemoteClient = vi.fn(); s.broadcastRemoteDevice = vi.fn(); s.sendRemoteSession = vi.fn(); s.switchRepo = vi.fn();
    const started = { attemptId: "a", expiresAt: new Date(Date.now() + 60_000).toISOString(), signInUrl: "https://example.test/link", flow: flow ?? "browser",
      ...(flow ? { userCode: "CODE", verificationUri: "https://example.test/device", verificationUriComplete: "https://example.test/device?user_code=CODE" } : {}) };
    const client = { start: vi.fn(), authStatus: vi.fn(async () => ({ authenticated: false, signOutAvailable: false })), dispose: vi.fn(async () => {}),
      authenticate: vi.fn((_: string, __: number, meta: any) => meta.action === "start" ? Promise.resolve({ _meta: { "browser-auth-delegated": started } }) : new Promise(() => {})) };
    s.vibeAuthClient = vi.fn(() => client);
    await s.startDeviceLogin("vibe", "/installed", clientId, { remote: !!clientId });
    const shown = clientId ? s.sendRemoteClient : s.postLocal;
    await vi.waitFor(() => expect(shown.mock.calls.at(-1).at(-1)).toMatchObject({ device: { status: "waiting" } }));
    expect(s.vibeAuthClient.mock.calls[0][2]).toBe(flow);
    expect(shown.mock.calls.at(-1).at(-1).device).toMatchObject(flow ? { url: started.verificationUriComplete, code: "CODE" } : { url: started.signInUrl });
    expect(clientId ? s.postLocal : s.sendRemoteClient).not.toHaveBeenCalled();
    expect(s.broadcastRemoteDevice).not.toHaveBeenCalled();
    expect(s.sendRemoteSession).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(s.host.openExternal).toHaveBeenCalledTimes(clientId ? 0 : 1));
    await s.onMessage({ type: "selectRepo", cwd: "/other" }, clientId ? "remote" : "local", clientId).catch(() => {});
    expect(client.dispose).not.toHaveBeenCalled();
    expect(s.deviceLogins.has("vibe")).toBe(true);
    s.deviceLogins.get("vibe").handle.cancel();
  });
});

function credentialHost(provider: "agy" | "deepseek", google = false, method = "api-key") {
  const { s } = host();
  const secrets = new Map([["grok.agy.geminiApiKey", "sentinel-agy-key"], ["grok.deepseekApiKey", "sentinel-deepseek-key"]]);
  s.context.secrets = {
    get: vi.fn(async (key: string) => secrets.get(key)),
    delete: vi.fn(async (key: string) => { secrets.delete(key); }),
  };
  s.state = { get: (key: string, fallback: unknown) => key === "grok.agySignInMethod" ? method : fallback };
  s.focused.provider = provider; s.focused.status = "working"; s.focused.turnToken = {};
  s.finishProviderLogout = vi.fn();
  s.host.createTerminal = vi.fn();
  s.agyGoogleStored = vi.fn(async (profile: string) => profile === "server" && google);
  s.prepareAgyCli = vi.fn(async () => {});
  const client = { start: vi.fn(), logout: vi.fn(async () => { google = false; }), dispose: vi.fn(), authenticate: vi.fn() };
  s.agySignInClient = vi.fn(() => client);
  s.installedAgyCli = vi.fn(() => google ? "/installed" : undefined);
  s.locateProvider = vi.fn(() => "/installed");
  s.startDeviceLogin = vi.fn();
  return { s, secrets, client };
}

describe("cloud provider Sign out", () => {
  it.each(["logout", "disconnectProvider"])("removes DeepSeek's saved key remotely through %s", async type => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, "1");
    vi.stubEnv("DEEPSEEK_API_KEY", "");
    const { s, secrets } = credentialHost("deepseek");
    await s.onMessage({ type, provider: "deepseek" }, "remote", "phone");
    expect(secrets.has("grok.deepseekApiKey")).toBe(false);
    expect(secrets.get("grok.agy.geminiApiKey")).toBe("sentinel-agy-key");
    expect(s.finishProviderLogout).toHaveBeenCalledWith("deepseek", expect.any(Function));
    expect(s.host.showWarningMessage).not.toHaveBeenCalled();
    expect(s.host.createTerminal).not.toHaveBeenCalled();
  });

  it.each([
    ["logout", "api-key", false], ["logout", "api-key", true],
    ["logout", "google", false], ["logout", "google", true],
    ["disconnectProvider", "api-key", true],
  ] as const)("clears every Antigravity credential via %s (method=%s, Google stored=%s)", async (type, method, google) => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, "1");
    const { s, secrets, client } = credentialHost("agy", google, method);
    await s.onMessage({ type, provider: "agy" }, "remote", "phone");
    expect(secrets.has("grok.agy.geminiApiKey")).toBe(false);
    expect(secrets.get("grok.deepseekApiKey")).toBe("sentinel-deepseek-key");
    expect(await s.agyGoogleStored("server")).toBe(false);
    expect(client.logout).toHaveBeenCalledTimes(google ? 2 : 0);
    if (google) expect(client.logout.mock.invocationCallOrder[0]).toBeLessThan(s.context.secrets.delete.mock.invocationCallOrder[0]);
    expect(s.finishProviderLogout).toHaveBeenCalledWith("agy", expect.any(Function));
    expect(s.host.showWarningMessage).not.toHaveBeenCalled();
    expect(s.host.createTerminal).not.toHaveBeenCalled();
    expect(s.startDeviceLogin).not.toHaveBeenCalled();
    expect(client.authenticate).not.toHaveBeenCalled();
  });

  it("keeps the key and connection when Google's logout fails, and reports to the remote", async () => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, "1");
    const { s, secrets, client } = credentialHost("agy", true);
    client.logout.mockRejectedValueOnce(new Error("Server refused logout"));
    await s.onMessage({ type: "logout", provider: "agy" }, "remote", "phone");
    expect(secrets.has("grok.agy.geminiApiKey")).toBe(true);
    expect(s.finishProviderLogout).not.toHaveBeenCalled();
    expect(s.sendRemoteRequester).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ type: "error", text: expect.stringContaining("remains connected") }));
    expect(client.dispose).toHaveBeenCalledOnce();
  });

  it.each(["agy", "deepseek"] as const)("reports a %s secret-store failure without disclosing credentials", async provider => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, "1");
    const { s } = credentialHost(provider);
    s.context.secrets.delete.mockRejectedValueOnce(new Error("sentinel-stored-key"));
    await s.onMessage({ type: "logout", provider }, "remote", "phone");
    expect(s.finishProviderLogout).not.toHaveBeenCalled();
    expect(s.sendRemoteRequester).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ type: "error" }));
    expect(JSON.stringify([s.sendRemoteRequester.mock.calls, s.host.appendLine.mock.calls])).not.toContain("sentinel-stored-key");
  });

  it.each(["agy", "deepseek"] as const)("desk Disconnect keeps %s credentials", async provider => {
    vi.stubEnv(CLOUD_ENVIRONMENT_ENV, "");
    const { s, secrets, client } = credentialHost(provider, true);
    await s.onMessage({ type: "disconnectProvider", provider }, "remote", "phone");
    expect(s.context.secrets.delete).not.toHaveBeenCalled();
    expect(secrets.size).toBe(2);
    expect(client.logout).not.toHaveBeenCalled();
    expect(s.finishProviderLogout).toHaveBeenCalledWith(provider, expect.any(Function));
  });
});
