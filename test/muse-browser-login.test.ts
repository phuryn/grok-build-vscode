import { describe, expect, it, vi } from "vitest";
import { GrokSidebar } from "../src/sidebar";
import { runDeviceLogin } from "../src/device-login-run";

vi.mock("../src/device-login-run", async importOriginal => ({
  ...await importOriginal<typeof import("../src/device-login-run")>(),
  runDeviceLogin: vi.fn(() => ({ cancel: vi.fn() })),
}));

describe("sign-in browser ownership", () => {
  it("shares the current Antigravity code prompt with the machine's other views", async () => {
    vi.stubEnv("GROK_CLOUD_ENVIRONMENT", "1");
    try {
      const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
        providerConnectionState: { agy: true }, prepareAgyCli: vi.fn(),
        host: { appendLine: vi.fn() }, remoteClients: { tabToken: () => "tab" },
        deviceLogins: new Map(), deviceLoginPreflightShown: new Set(["agy"]),
        beginDeviceLoginWork: vi.fn(() => 1), post: vi.fn(), postLocal: vi.fn(),
        broadcastRemoteDevice: vi.fn(), sendRemoteClient: vi.fn(),
      });
      await sidebar.startDeviceLogin("agy", "/fake/cli", "phone", { remote: true });
      vi.mocked(runDeviceLogin).mock.calls.at(-1)![2].onPrompt({
        url: "https://accounts.google.com/o/oauth2/auth", needsCode: true,
      });
      expect(sidebar.broadcastRemoteDevice).toHaveBeenLastCalledWith(expect.objectContaining({
        type: "onboarding", provider: "agy", device: expect.objectContaining({ status: "waiting", needsCode: true }),
      }));
    } finally { vi.unstubAllEnvs(); }
  });

  it.each([
    ["muse", false, false], ["muse", true, false],
    ["claude", false, false], ["claude", true, false],
    ["grok", true, false], ["codex", true, false],
  ] as const)("%s remote=%s opens browser=%s and retains the card", async (provider, remote, opens) => {
    vi.mocked(runDeviceLogin).mockClear();
    const sidebar = Object.create(GrokSidebar.prototype) as any;
    sidebar.providerConnectionState = { [provider]: true };
    sidebar.host = { appendLine: vi.fn(), openExternal: vi.fn(async () => true) };
    let live = "phone";
    sidebar.remoteClients = { tabToken: () => "tab", clientForTabToken: () => live };
    sidebar.deviceLogins = new Map();
    sidebar.deviceLoginPreflightShown = new Set([provider]);
    sidebar.beginDeviceLoginWork = vi.fn(() => 1);
    sidebar.post = vi.fn();
    sidebar.sendRemoteClient = vi.fn();
    await sidebar.startDeviceLogin(provider, "/fake/cli", remote ? "phone" : undefined, { remote });
    const callbacks = vi.mocked(runDeviceLogin).mock.calls[0][2];
    callbacks.onPrompt({ url: "https://example.com/device", code: "ABCD-EFGH" });
    expect(sidebar.host.openExternal).toHaveBeenCalledTimes(opens ? 1 : 0);
    const send = remote ? sidebar.sendRemoteClient : sidebar.post;
    const frame = send.mock.calls.at(-1)[remote ? 1 : 0];
    expect(frame.device).toMatchObject({ status: "waiting", url: "https://example.com/device", code: "ABCD-EFGH" });
    if (!remote) return;
    // Back from the vendor's page on a new connection: the outcome follows the tab.
    live = "phone-again";
    sidebar.endDeviceLoginWork = vi.fn();
    callbacks.onDone({ ok: false, failure: "expired", output: "" });
    expect(sidebar.sendRemoteClient).toHaveBeenLastCalledWith("phone-again",
      expect.objectContaining({ provider, device: expect.objectContaining({ status: "failed" }) }));
  });
});
