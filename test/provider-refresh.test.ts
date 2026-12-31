/**
 * Settings → Providers must be able to tell the truth on demand.
 *
 * The page is derived from a persisted connection flag, a cached CLI path and
 * the last credential probe — none of which re-check themselves. `refreshProviders`
 * re-observes all three. What these guard is the difference between observing
 * and asserting: unlike `recheckConnection` it must never mark an account
 * connected, must not spawn a CLI for an account that was never connected, and
 * must never leave the button's spinner running after the probes are done.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as muse from "../src/muse-cli-locator";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { GrokSidebar } from "../src/sidebar";
import { INBOUND_DISPOSITION, allowFromRemote } from "../src/remote-policy";

type AnySidebar = any; // eslint-disable-line @typescript-eslint/no-explicit-any

function makeSidebar(connections: Record<string, boolean>): AnySidebar {
  const sidebar = Object.create(GrokSidebar.prototype) as AnySidebar;
  sidebar.providerConnectionState = { grok: false, codex: false, claude: false, ...connections };
  sidebar.providerConnections = vi.fn(() => sidebar.providerConnectionState);
  sidebar.providerNeedsLogin = {};
  sidebar.providerCliVersions = {};
  sidebar.providerRefreshInFlight = false;
  sidebar.cliPath = "/cached/grok";
  sidebar.cliLookups = new Map(["codex", "claude"].map(id => [id, { path: "/cached/" + id, at: Date.now(), configured: "" }]));
  sidebar.testForceMissingGrokCli = false;
  sidebar.locatedProviders = vi.fn(() => ({ grok: true, codex: true, claude: true }));
  sidebar.connectedProviders = vi.fn(() =>
    (["grok", "codex", "claude"] as const).filter((id) => sidebar.providerConnectionState[id]));
  sidebar.reprobeProviderCredentials = vi.fn(async () => true);
  sidebar.setProviderConnected = vi.fn(async (id: string, on: boolean) => {
    sidebar.providerConnectionState = { ...sidebar.providerConnectionState, [id]: on };
  });
  sidebar.host = { appendLine: vi.fn() };
  // Never the real agy on the machine running the tests: a refresh reads its
  // version and may run `agy update` once after an AFK upgrade.
  sidebar.installedAgyCli = vi.fn(() => undefined);
  // GitHub's independent footer refresh must not invoke the real gh in this harness.
  sidebar.refreshGithubState = vi.fn(async () => {});
  sidebar.settingsEditor = undefined;
  sidebar.post = vi.fn();
  sidebar.postedChecking = [] as boolean[];
  sidebar.postProviderState = vi.fn(function (this: AnySidebar) {
    sidebar.postedChecking.push(sidebar.providerRefreshInFlight === true);
  });
  return sidebar;
}

const refresh = (sidebar: AnySidebar, opts?: { credentials?: boolean }): Promise<void> =>
  (GrokSidebar.prototype as AnySidebar).refreshProviderStates.call(sidebar, opts);

it("reuses CLI discovery across picker builds, then finds a CLI installed after a miss", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "afk-locate-"));
  const first = path.join(dir, "first");
  const second = path.join(dir, "second");
  let configured = first;
  const sidebar = makeSidebar({});
  sidebar.host.getConfiguration = () => ({ get: () => configured });
  delete sidebar.locatedProviders;
  const locate = sidebar.locateProvider.bind(sidebar);
  sidebar.locateProvider = (id: string, ...args: unknown[]) => id === "muse" ? locate(id, ...args) : undefined;
  const discovery = vi.spyOn(muse, "locateMuseCli");
  let now = Date.now();
  const time = vi.spyOn(Date, "now").mockImplementation(() => now);
  try {
    expect(sidebar.locatedProviders().muse).toBe(false);
    expect(sidebar.locatedProviders().muse).toBe(false);
    expect(discovery).toHaveBeenCalledOnce();
    writeFileSync(first, "", { mode: 0o755 });
    await refresh(sidebar);
    expect(sidebar.locatedProviders().muse).toBe(true);
    expect(sidebar.locateProvider("muse")).toBe(first);
    expect(discovery).toHaveBeenCalledTimes(2);
    configured = second;
    expect(sidebar.locatedProviders().muse).toBe(false);
    writeFileSync(second, "", { mode: 0o755 });
    now += 2_000;
    expect(sidebar.locatedProviders().muse).toBe(true);
    expect(sidebar.locateProvider("muse")).toBe(second);
    expect(discovery).toHaveBeenCalledTimes(4);
    sidebar.probeProviderVersion = vi.fn(async () => "");
    sidebar.disposeAdapterHistoryClient = vi.fn();
    sidebar.museSessionCache = new Map();
    for (const connected of [true, false]) {
      discovery.mockClear();
      sidebar.setProviderConnectedInMemory("muse", connected);
      expect(sidebar.locateProvider("muse")).toBe(second);
      expect(discovery).toHaveBeenCalledOnce();
    }
  } finally {
    time.mockRestore();
    discovery.mockRestore();
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("Settings → Providers refresh", () => {
  it.each([false, true])("does not inspect Antigravity credentials without consent, even when installed=%s", async installed => {
    const sidebar = makeSidebar({ grok: true, agy: false });
    sidebar.locatedProviders = vi.fn(() => ({ grok: true, agy: installed }));
    sidebar.agyGoogleAvailable = vi.fn(async () => false);
    sidebar.agySavedKey = vi.fn(async () => undefined);
    await refresh(sidebar, { credentials: true });
    expect(sidebar.agyGoogleAvailable).not.toHaveBeenCalled();
    expect(sidebar.agySavedKey).not.toHaveBeenCalled();
    expect(sidebar.reprobeProviderCredentials).toHaveBeenCalledTimes(1);
    expect(sidebar.reprobeProviderCredentials).toHaveBeenCalledWith("grok");
  });

  it("does not inspect Antigravity credentials on a local-only refresh, even when connected", async () => {
    const sidebar = makeSidebar({ agy: true });
    sidebar.locatedProviders = vi.fn(() => ({ agy: true }));
    sidebar.agyGoogleAvailable = vi.fn(async () => false);
    sidebar.agySavedKey = vi.fn(async () => undefined);
    await refresh(sidebar, { credentials: false });
    expect(sidebar.agyGoogleAvailable).not.toHaveBeenCalled();
    expect(sidebar.agySavedKey).not.toHaveBeenCalled();
    expect(sidebar.reprobeProviderCredentials).not.toHaveBeenCalled();
  });

  it("starts other providers' explicit probes while connected Antigravity is still checking", async () => {
    const sidebar = makeSidebar({ grok: true, agy: true });
    sidebar.locatedProviders = vi.fn(() => ({ grok: true, agy: true }));
    let release!: () => void;
    sidebar.reprobeProviderCredentials = vi.fn((provider: string) => provider === "agy"
      ? new Promise<boolean>(resolve => { release = () => resolve(true); }) : Promise.resolve(true));
    const done = refresh(sidebar, { credentials: true });
    expect(sidebar.reprobeProviderCredentials.mock.calls.map(([id]: [string]) => id)).toEqual(["grok", "agy"]);
    expect(sidebar.providerRefreshInFlight).toBe(true);
    release(); await done;
    expect(sidebar.providerRefreshInFlight).toBe(false);
  });

  it("does not probe installed agents without a saved connection", async () => {
    // The reported bug: approve Grok in a browser, press Refresh, nothing
    // happens — because the stale flag said "not connected" so it was skipped.
    const sidebar = makeSidebar({ grok: false, codex: false, claude: false });
    await refresh(sidebar, { credentials: true });
    const probed = sidebar.reprobeProviderCredentials.mock.calls.map(([id]: [string]) => id);
    expect(probed).toEqual([]);
  });

  it("skips an agent whose CLI is not installed — nothing to run", async () => {
    const sidebar = makeSidebar({ grok: true });
    sidebar.locatedProviders = vi.fn(() => ({ grok: true, codex: false, claude: false }));
    await refresh(sidebar, { credentials: true });
    const probed = sidebar.reprobeProviderCredentials.mock.calls.map(([id]: [string]) => id);
    expect(probed).toEqual(["grok"]);
  });

  it("never promotes an agent that signed in elsewhere", async () => {
    const sidebar = makeSidebar({ grok: false, codex: false, claude: false });
    sidebar.locatedProviders = vi.fn(() => ({ grok: true, codex: false, claude: false }));
    sidebar.reprobeProviderCredentials = vi.fn(async () => true);
    await refresh(sidebar, { credentials: true });
    expect(sidebar.setProviderConnected).not.toHaveBeenCalled();
  });

  it("a failed probe never invents a connection", async () => {
    const sidebar = makeSidebar({ grok: false, codex: false, claude: false });
    sidebar.reprobeProviderCredentials = vi.fn(async () => false);
    await refresh(sidebar, { credentials: true });
    expect(sidebar.setProviderConnected).not.toHaveBeenCalled();
    expect(sidebar.providerConnectionState).toEqual({ grok: false, codex: false, claude: false });
  });

  it("does not re-persist an agent that was already connected", async () => {
    const sidebar = makeSidebar({ grok: true, codex: true, claude: true });
    sidebar.reprobeProviderCredentials = vi.fn(async () => true);
    await refresh(sidebar, { credentials: true });
    expect(sidebar.setProviderConnected).not.toHaveBeenCalled();
  });

  it("drops the cached CLI paths so a newly installed CLI is found", async () => {
    const sidebar = makeSidebar({ grok: true });
    let pathsAtProbe: unknown[] = [];
    sidebar.reprobeProviderCredentials = vi.fn(async () => {
      pathsAtProbe = [sidebar.cliPath, sidebar.cliLookups.get("codex"), sidebar.cliLookups.get("claude")];
      return true;
    });
    await refresh(sidebar, { credentials: true });
    expect(pathsAtProbe).toEqual([undefined, undefined, undefined]);
  });

  it("leaves a test-forced missing Grok CLI alone", async () => {
    const sidebar = makeSidebar({ grok: true });
    sidebar.testForceMissingGrokCli = true;
    sidebar.cliPath = "/cached/grok";
    await refresh(sidebar, { credentials: true });
    expect(sidebar.cliPath).toBe("/cached/grok");
  });

  it("reports checking while it works and idle once it is done", async () => {
    const sidebar = makeSidebar({ grok: true });
    // One installed CLI, so one probe to hold open and release deterministically.
    sidebar.locatedProviders = vi.fn(() => ({ grok: true, codex: false, claude: false }));
    let release: (() => void) | undefined;
    sidebar.reprobeProviderCredentials = vi.fn(() => new Promise<boolean>((resolve) => {
      release = () => resolve(true);
    }));
    const done = refresh(sidebar, { credentials: true });
    expect(sidebar.providerRefreshInFlight).toBe(true);
    expect(sidebar.postedChecking).toEqual([true]);
    release!();
    await done;
    expect(sidebar.providerRefreshInFlight).toBe(false);
    // First frame says checking, last frame says it stopped.
    expect(sidebar.postedChecking[0]).toBe(true);
    expect(sidebar.postedChecking.at(-1)).toBe(false);
  });

  it("stops checking even when a probe rejects", async () => {
    const sidebar = makeSidebar({ grok: true, codex: true });
    sidebar.reprobeProviderCredentials = vi.fn(async () => { throw new Error("CLI exploded"); });
    await expect(refresh(sidebar, { credentials: true })).resolves.toBeUndefined();
    expect(sidebar.providerRefreshInFlight).toBe(false);
    expect(sidebar.postedChecking.at(-1)).toBe(false);
  });

  it("ignores a second request while one is in flight", async () => {
    const sidebar = makeSidebar({ grok: true });
    sidebar.locatedProviders = vi.fn(() => ({ grok: true, codex: false, claude: false }));
    let release: (() => void) | undefined;
    sidebar.reprobeProviderCredentials = vi.fn(() => new Promise<boolean>((resolve) => {
      release = () => resolve(true);
    }));
    const first = refresh(sidebar, { credentials: true });
    await refresh(sidebar, { credentials: true });
    expect(sidebar.reprobeProviderCredentials).toHaveBeenCalledTimes(1);
    release!();
    await first;
  });

  it("carries checking on providerState, and omits it when idle", () => {
    const sidebar = makeSidebar({ grok: true });
    const idle = (GrokSidebar.prototype as AnySidebar).providerStateMessage.call(sidebar);
    expect(idle.checking).toBeUndefined();
    sidebar.providerRefreshInFlight = true;
    const busy = (GrokSidebar.prototype as AnySidebar).providerStateMessage.call(sidebar);
    expect(busy.checking).toBe(true);
  });

  it("reaches the VS Code settings tab, which sits outside post()", () => {
    const sidebar = makeSidebar({ grok: true });
    delete sidebar.postProviderState;
    const tabPosts: unknown[] = [];
    sidebar.settingsEditor = { webview: { postMessage: (msg: unknown) => { tabPosts.push(msg); } } };
    (GrokSidebar.prototype as AnySidebar).postProviderState.call(sidebar);
    expect(sidebar.post).toHaveBeenCalledTimes(1);
    expect(tabPosts).toHaveLength(1);
    expect((tabPosts[0] as { type: string }).type).toBe("providerState");
  });

  it("is host-local: a remote must not spawn the desk's CLIs", () => {
    expect(INBOUND_DISPOSITION.refreshProviders).toBe("host-local");
    for (const tier of ["read-only", "propose", "full"] as const) {
      expect(allowFromRemote("refreshProviders", tier)).toBe(false);
    }
  });
});

/**
 * #171 — "opening the settings page starts Claude Code and talks to Anthropic".
 *
 * The reporter was right about the mechanism and it was worse than they knew:
 * every INSTALLED agent was proved this way, including accounts they had never
 * connected to this extension. Proving one is not a lightweight ping — it
 * starts the vendor's ACP adapter, which starts the vendor's binary and creates
 * a real session (measured: ~14 connections to api.anthropic.com, 5 to
 * mcp-proxy.anthropic.com, one to telemetry, ~3s, the person's MCP connectors
 * started along with it). No prompt is sent, so nothing is billed — but none of
 * that was asked for.
 *
 * Re-reading what is INSTALLED is the cheap half and stays on page open. The
 * expensive half now needs someone to have pressed something.
 */
describe("Providers refresh: the local half never contacts anybody (#171)", () => {
  it("proves no accounts when the page merely opened", async () => {
    const sidebar = makeSidebar({ grok: false, codex: false, claude: false });
    await refresh(sidebar, { credentials: false });
    expect(sidebar.reprobeProviderCredentials).not.toHaveBeenCalled();
  });

  it("still re-runs the locators, so a CLI installed since boot appears", async () => {
    const sidebar = makeSidebar({ grok: true });
    await refresh(sidebar, { credentials: false });
    expect([sidebar.cliPath, sidebar.cliLookups.get("codex"), sidebar.cliLookups.get("claude")])
      .toEqual([undefined, undefined, undefined]);
  });

  it("still re-reads the versions — a spawn, and nothing on the wire", async () => {
    const sidebar = makeSidebar({ grok: true, codex: true, claude: true });
    // Same seam the version tests above use: one level below
    // reprobeProviderVersion, so this asserts the real path runs.
    const seen: string[] = [];
    sidebar.probeProviderVersion = vi.fn(async (provider: string) => {
      seen.push(provider);
      return "9.9.9";
    });
    await refresh(sidebar, { credentials: false });
    expect(seen.sort()).toEqual(["claude", "codex"]);
  });

  it("promotes nothing, because it learned nothing", async () => {
    const sidebar = makeSidebar({ grok: false, codex: false, claude: false });
    // Would have said yes to all three. It is never asked.
    sidebar.reprobeProviderCredentials = vi.fn(async () => true);
    await refresh(sidebar, { credentials: false });
    expect(sidebar.setProviderConnected).not.toHaveBeenCalled();
    expect(sidebar.providerConnectionState).toEqual({ grok: false, codex: false, claude: false });
  });

  it("demotes nothing either — a row keeps what the last real probe found", async () => {
    const sidebar = makeSidebar({ grok: true, codex: true, claude: true });
    await refresh(sidebar, { credentials: false });
    expect(sidebar.providerConnectionState).toEqual({ grok: true, codex: true, claude: true });
    expect(sidebar.setProviderConnected).not.toHaveBeenCalled();
  });

  it("still ends idle, so the button cannot be left spinning", async () => {
    const sidebar = makeSidebar({ grok: true });
    await refresh(sidebar, { credentials: false });
    expect(sidebar.providerRefreshInFlight).toBe(false);
    expect(sidebar.postedChecking.at(-1)).toBe(false);
  });

  // The direction of the default is load-bearing. An older client — a relay
  // still serving a vendored client from before this change — sends no field at
  // all, and its Refresh button has to keep proving accounts. The cost of that
  // pairing is only that the fix arrives with the client, which is the
  // fast-moving surface anyway.
  it.each([
    ["no options at all", undefined, 0],
    ["an empty options object", {}, 0],
    ["credentials: true", { credentials: true }, 3],
  ])("only explicit credential refresh proves connected accounts: %s", async (_label, opts, count) => {
    const sidebar = makeSidebar({ grok: true, codex: true, claude: true });
    await refresh(sidebar, opts as { credentials?: boolean } | undefined);
    expect(sidebar.reprobeProviderCredentials).toHaveBeenCalledTimes(count);
  });
});

/**
 * Grok has no ACP session/delete — AcpClient.deleteSession throws for that
 * provider — so a credential probe that calls newSession() in the workspace
 * and then "best-effort" ACP-deletes leaves a summary-only shell in the
 * project catalog. Cleanup is a scratch cwd plus a filesystem delete after
 * the process exits.
 */
describe("Grok credential probe does not leave a project-catalog shell", () => {
  const src = readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "sidebar.ts"),
    "utf8",
  );

  const reprobe = (() => {
    const start = src.indexOf("private async reprobeProviderCredentials(");
    expect(start).toBeGreaterThan(-1);
    const end = src.indexOf("\n  private ", start + 1);
    return src.slice(start, end);
  })();

  it("still opens a session — that is the credential observation", () => {
    expect(reprobe).toContain("await client.newSession()");
    expect(reprobe).toContain("this.setProviderNeedsLogin(\"grok\", false)");
  });

  it("does not call Grok ACP deleteSession, which always throws", () => {
    expect(reprobe).not.toContain("client.deleteSession");
  });

  it("probes in a scratch cwd so a leftover cannot land in the user's project", () => {
    expect(reprobe).toContain("mkdtempSync");
    expect(reprobe).toContain("grok-cred-probe-");
    expect(reprobe).toContain("cwd: scratch");
    expect(reprobe).not.toContain("cwd: this.workspaceRoot()");
  });

  it("deletes the session directory after the process exits", () => {
    const dispose = reprobe.indexOf("await client.dispose()");
    const remove = reprobe.indexOf("this.removeSessionFromDisk(probeId, scratch, grokHome)");
    expect(dispose).toBeGreaterThan(-1);
    expect(remove).toBeGreaterThan(dispose);
  });
});

describe("Refresh re-reads the CLI version", () => {
  // It used not to, and the comment saying so gave the reason: versions "do not
  // appear on this page". True when it was written; untrue since the CLI update
  // feature made the version the thing that decides whether an update is
  // offered. `probeCodexVersion` memoizes for the life of the host process, so
  // upgrading Codex in a terminal left the offer stuck on the number read at
  // boot — and on a cloud machine there is no window to reload, which made
  // Refresh the only door and it was the one documented not to open.
  const withVersionSpy = (sidebar: AnySidebar) => {
    const seen: { provider: string; memo: unknown }[] = [];
    sidebar.codexVersionProbe = Promise.resolve("0.152.1");
    sidebar.claudeVersionProbe = Promise.resolve("2.1.0");
    sidebar.probeProviderVersion = vi.fn(async (provider: string) => {
      seen.push({ provider, memo: sidebar[provider + "VersionProbe"] });
      return "9.9.9";
    });
    return seen;
  };

  it("re-probes Codex and Claude, with the stale memo already cleared", async () => {
    const sidebar = makeSidebar({ codex: true, claude: true });
    const seen = withVersionSpy(sidebar);
    await refresh(sidebar, { credentials: true });
    expect(seen.map((s) => s.provider).sort()).toEqual(["claude", "codex"]);
    // Cleared BEFORE the fresh read, or the fresh read would return the memo.
    for (const s of seen) expect(s.memo, s.provider).toBeUndefined();
  });

  it("does not spawn --version at the binary an update is replacing", async () => {
    // Open Settings -> Providers, which posts refreshProviders, and press
    // Update before the credential probe ahead of the version probe returns.
    // The updater drains the in-flight version probe and then replaces the
    // binary, so a probe started after that drain is the one it cannot see —
    // on Windows the replace fails and the row reports an update that never
    // happened. reprobeProviderCredentials has carried this guard all along.
    const sidebar = makeSidebar({ codex: true, claude: true });
    const seen = withVersionSpy(sidebar);
    sidebar.providerCliUpdate = { provider: "codex", done: Promise.resolve() };
    await refresh(sidebar, { credentials: true });
    expect(seen.map((s) => s.provider)).toEqual(["claude"]);
  });

  it("leaves Grok's version alone — it has its own update check", async () => {
    // And re-probing it would re-run the locator that refresh deliberately
    // does not touch when a test forces the CLI missing.
    const sidebar = makeSidebar({ grok: true });
    const seen = withVersionSpy(sidebar);
    sidebar.locatedProviders = vi.fn(() => ({ grok: true, codex: false, claude: false }));
    await refresh(sidebar, { credentials: true });
    expect(seen).toEqual([]);
  });
});
