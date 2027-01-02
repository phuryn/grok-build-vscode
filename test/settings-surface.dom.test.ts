// Shared settings surface: overlay in chat.js + the catalog in media/settings.js.
import { describe, expect, it, vi } from "vitest";
import { Window } from "happy-dom";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connectorViews, CONNECTOR_UNAVAILABLE_MESSAGE, TIER1_CONNECTORS } from "../src/mcp-connectors";
import { parseWebviewMsg } from "../src/desktop/webview-msg-validate";
import { openAppSettings, bootWebview, click, dispatch } from "./webview-harness";
import { manifestLabel } from "../test-support/manifest-nls";

const settingsSrc = readFileSync(
  fileURLToPath(new URL("../media/settings.js", import.meta.url)),
  "utf8",
);
const helperSrc = readFileSync(new URL("../media/webview-helpers.js", import.meta.url), "utf8");

function loadSettings() {
  const window = new Window({ url: "https://localhost/" });
  (window as unknown as { eval: (src: string) => void }).eval(settingsSrc);
  return (window as unknown as { GrokSettings: {
    ROWS: Array<{ id: string; category: string; href?: string; enabled?: (s: unknown) => boolean }>;
    CATEGORIES: Array<{ id: string; title: string }>;
    NAV_ICONS: Record<string, string>;
    TELEMETRY_COPY: string;
    THUMBS_COPY: string;
    ABOUT_DISCLAIMER: string;
    GROK_CONNECTORS_URL: string;
    ICON_SETTINGS: string;
    CONNECTOR_LOGO_IDS: Record<string, boolean>;
    keyDocsLabel: (url: string) => string;
    sortConnectorsForDisplay: (connectors: Array<{ name?: string; connected?: boolean }>) => Array<{ name?: string; connected?: boolean }>;
    CONNECTOR_SECTION_HERE: string;
    CONNECTOR_SECTION_GROK: string;
    CONNECTOR_SECTION_LOCAL: string;
    CONNECTOR_BLURB_HERE: string;
    CONNECTOR_BLURB_GROK: string;
    CONNECTOR_BLURB_LOCAL: string;
    CONNECTOR_BLURB_LOCAL_REMOTE: string;
    GITHUB_ISSUE_BUG_URL: string;
    GITHUB_ISSUE_FEATURE_URL: string;
    SUPPORT_MAILTO: string;
    defaultSnapshot: (p?: Record<string, unknown>) => Record<string, unknown>;
    defaultEnv: (p?: Record<string, unknown>) => Record<string, unknown>;
    githubTokenAvailable: (s: unknown, e: unknown) => boolean;
    visibleRows: (s: unknown, e: unknown) => Array<{ id: string; category: string; hostLocal?: boolean }>;
    visibleCategories: (s: unknown, e: unknown) => Array<{ id: string }>;
    filterRows: (q: string, s: unknown, e: unknown) => Array<{ id: string; category: string }>;
    restoreTargets: (id: string, s: unknown, e: unknown) => Array<{ id: string; kind?: string }>;
    restoreChanges: (id: string, s: unknown, e: unknown) => Array<{ id: string; title?: string }>;
    restoreValueLabel: (row: { kind?: string; options?: Array<{ value: string; label: string }> }, value: unknown) => string;
    isRestorableKind: (row: { kind?: string }) => boolean;
    rowEnabled: (row: { enabled?: (s: unknown) => boolean }, s: unknown) => boolean;
    mount: (el: Element, opts: Record<string, unknown>) => { dispose: () => void; snapshot: unknown };
  } }).GrokSettings;
}

it("keeps the linked screen’s alerts out of host preferences and restore defaults", () => {
  const api = loadSettings();
  const env = fullEnv({ isRemote: true });
  const alerts = (enabled: boolean) => ({ screenAlerts: { enabled, needs: true, finished: true, failed: false } });
  const ids = (s: object, e = env) => api.visibleRows(s, e).filter(r => r.id.startsWith("screenAlert")).map(r => r.id);
  expect(ids({})).toEqual([]);
  expect(ids(alerts(true), fullEnv())).toEqual([]);
  expect(ids(alerts(false))).toEqual(["screenAlerts"]);
  expect(ids(alerts(true))).toEqual(["screenAlerts", "screenAlertNeeds", "screenAlertFinished", "screenAlertFailed"]);
  expect(api.restoreTargets("notifications", alerts(true), env).some(r => r.id.startsWith("screenAlert"))).toBe(false);
});

function fullEnv(overrides: Record<string, unknown> = {}) {
  return {
    isRemote: false,
    isDesktop: true,
    clientOwnsFontScale: true,
    ttsAvailable: true,
    steerSupported: true,
    providersKnown: true,
    remoteLinked: true,
    hostCaps: { relocateView: false, showOutput: false, toggleDevTools: true },
    ...overrides,
  };
}

it("offers one reset for saved subagent approvals in the standalone editor and linked overlay", () => {
  for (const remote of [false, true]) {
    const h = bootWebview({ vscode: !remote, remote });
    const snapshot = { appPurpose: "coding", helperApprovals: { hasApprovals: true } };
    let update: (value: unknown) => void;
    if (remote) {
      dispatch(h.window, { type: "initialState", ...snapshot });
      openAppSettings(h.window, h.doc);
      update = value => dispatch(h.window, { type: "helperApprovals", value });
    } else {
      const el = h.doc.createElement("div");
      h.doc.body.appendChild(el);
      const surface = (h.window as any).GrokSettings.mount(el, {
        snapshot, env: fullEnv({ isDesktop: false }), standalone: true,
        post: (msg: any) => h.posted.push(msg),
      });
      update = helperApprovals => surface.update({ helperApprovals });
    }
    const row = () => h.doc.querySelector('[data-id="helperApprovals"]')!;
    const button = () => row().querySelector("button") as HTMLButtonElement;
    expect(row()?.textContent).toContain("Subagent approvals");
    expect(button().disabled).toBe(false);
    click(h.window, button());
    expect(h.posted).toContainEqual({ type: "resetHelperApprovals" });
    update({ hasApprovals: true, outcome: "resetFailed" });
    expect(row().textContent).toContain("Could not reset");
    expect(button().disabled).toBe(false);
    update({ hasApprovals: false, outcome: "reset" });
    expect(row().textContent).toContain("Approvals reset. Agents ask in every project.");
    expect(button().disabled).toBe(true);
    update(undefined);
    expect(row()).toBeNull();
  }
});

it("keeps Product Engineering choices on the host in the standalone settings editor", () => {
  const h = bootWebview({ vscode: true });
  const dom = h.doc.createElement("div");
  h.doc.body.appendChild(dom);
  const messages: unknown[] = [];
  const status = { packs: [{ id: "product", count: 8 }], selected: [], available: false, failures: [] };
  const surface = (h.window as any).GrokSettings.mount(dom, {
    snapshot: { appPurpose: "coding", skillPacks: status },
    env: fullEnv({ isDesktop: false }),
    standalone: true,
    post: (msg: unknown) => messages.push(msg),
  });
  const row = () => dom.querySelector('[data-id="skillPacks"]')!;
  expect(messages).toContainEqual({ type: "getSkillPacks" });
  (row().querySelector(".is-primary") as HTMLButtonElement).click();
  expect(messages).toContainEqual({ type: "setSkillPacks", packIds: ["product"] });
  expect(row().textContent).not.toContain("New chats have them.");
  surface.update({ skillPacks: { ...status, selected: ["product"], available: true } });
  expect(row().textContent).toContain("New chats have them.");
  surface.dispose();
});

describe("Muse default approval mode", () => {
  it.each([
    ["VS Code", false, false, false], ["desktop", false, true, false],
    ["linked phone", true, false, false], ["cloud", true, false, true],
  ] as const)("uses the host's default and advertised modes on %s", (_surface, isRemote, isDesktop, cloud) => {
    const h = bootWebview({ remote: isRemote });
    const api = (h.window as any).GrokSettings;
    const dom = h.doc.createElement("div");
    h.doc.body.appendChild(dom);
    const messages: unknown[] = [];
    const approval = cloud
      ? { mode: "autoReview", modes: ["yolo", "agent", "autoReview"], autoReviewUnsandboxed: true }
      : { mode: "autoReview", modes: ["yolo", "agent", "onRequest", "autoReview"] };
    api.mount(dom, {
      snapshot: api.defaultSnapshot({ providers: [{ id: "muse", connected: true, museApproval: approval }] }),
      env: fullEnv({ isRemote, isDesktop, hostCaps: { remoteAgentSignOut: cloud } }),
      category: "providers", post: (message: unknown) => messages.push(message),
    });
    const row = dom.querySelector('[data-id="defaultMuseMode"]')!;
    const select = row.querySelector('select[aria-label="Default approval mode"]') as HTMLSelectElement;
    expect([...select.options].map(option => option.value)).toEqual(approval.modes);
    expect(select.value).toBe("autoReview");
    expect(row.textContent?.includes("Shell network access is off.")).toBe(!cloud);
    select.value = "agent";
    select.dispatchEvent(new h.window.Event("change", { bubbles: true }) as any);
    expect(messages).toContainEqual({ type: "setDefaultMuseMode", modeId: "agent" });
  });
  it("keeps the row absent on a legacy host", () => {
    const api = loadSettings();
    const rows = api.visibleRows(api.defaultSnapshot({ providers: [{ id: "muse", connected: true }] }), fullEnv());
    expect(rows.some(row => row.id === "defaultMuseMode")).toBe(false);
  });
  it.each([
    [{ mode: "autoReview", modes: ["yolo", "agent", "autoReview"], autoReviewUnsandboxed: true },
      "Muse reviews eligible actions and asks about the rest."],
    [{ mode: "agent", modes: ["yolo", "agent"] }, "Applies to new Muse Code chats."],
  ])("renders the host's default mode and its explanation for %j", (museApproval, explanation) => {
    const h = bootWebview({ remote: true });
    seedChat(h);
    dispatch(h.window, { type: "providerState", providers: [{ id: "muse", connected: true, museApproval }] });
    openSettings(h);
    clickSettingsNav(h, "Providers");
    const row = h.doc.querySelector('#settings-overlay [data-id="defaultMuseMode"]')!;
    const select = row.querySelector("select") as HTMLSelectElement;
    expect([...select.options].map(option => option.value)).toEqual(museApproval.modes);
    expect(select.value).toBe(museApproval.mode);
    expect(row.textContent).toContain(explanation);
    expect(row.textContent).not.toContain("Shell network access is off.");
  });
});

describe("host-resolved Antigravity default approval mode", () => {
  it.each([
    ["VS Code", false, false, false, "auto", "Auto mode"],
    ["desktop", false, true, false, "acceptEdits", "Accept edits"],
    ["linked phone", true, false, false, "agent", "Agent mode"],
    ["cloud", true, false, true, "yolo", "Bypass permissions"],
  ] as const)("renders the reported default in %s Settings and waits for an advertisement", (_surface, isRemote, isDesktop, cloud, mode, label) => {
    const h = bootWebview({ remote: isRemote });
    const api = (h.window as any).GrokSettings;
    const dom = h.doc.createElement("div");
    h.doc.body.appendChild(dom);
    const messages: unknown[] = [];
    const provider = { id: "agy", connected: true, remoteSetup: true };
    const surface = api.mount(dom, {
      snapshot: api.defaultSnapshot({ providers: [provider] }),
      env: fullEnv({ isRemote, isDesktop, hostCaps: { remoteAgentSignOut: cloud } }), category: "providers",
      post: (message: unknown) => messages.push(message),
    });
    const selector = '[data-id="defaultAgyMode"]';
    expect(dom.querySelector(selector)).toBeNull();
    surface.update({ providers: [{ ...provider, agyDefaultMode: mode }] });
    const row = dom.querySelector(selector)!;
    expect(row.querySelector(".settings-value")?.textContent).toBe(label);
    expect(row.querySelector("button, select, input")).toBeNull();
    expect(messages.every((message: any) => message.type !== "setMode" && message.type !== "setDefaultMuseMode")).toBe(true);
    surface.update({ providers: [provider] });
    expect(dom.querySelector(selector)).toBeNull();
  });
});

function withMcpSettings(overrides: Record<string, unknown> = {}) {
  const base = fullEnv(overrides);
  const hostCaps = { ...(base.hostCaps as object), mcpSettings: true };
  return { ...base, hostCaps };
}

function seedChat(h: ReturnType<typeof bootWebview>, extra: Record<string, unknown> = {}) {
  dispatch(h.window, {
    type: "initialState",
    effort: "",
    cwd: "/w",
    useCtrlEnter: false,
    extVersion: "0",
    showThinking: false,
    expandCommandOutputs: false,
    steerByDefault: false,
    soundNotifications: false,
    processingSound: false,
    inputNeededSound: false,
    readRepliesAloud: false,
    appPurpose: "coding",
    capabilities: { uploadFile: true, remoteVoice: true, ...(extra.capabilities as object || {}) },
    ...extra,
  });
  dispatch(h.window, {
    type: "providerState",
    providers: [
      { id: "grok", connected: true },
      { id: "codex", connected: false },
    ],
  });
  dispatch(h.window, { type: "remoteStatus", linked: true });
}

function openSettings(h: ReturnType<typeof bootWebview>) {
  openAppSettings(h.window, h.doc);
}

function settingsNav(h: ReturnType<typeof bootWebview>) {
  return [...h.doc.querySelectorAll("#settings-overlay .settings-nav-item")];
}

function clickSettingsNav(h: ReturnType<typeof bootWebview>, title: string) {
  const item = settingsNav(h).find((el) => (el.textContent || "").trim() === title);
  expect(item).toBeTruthy();
  click(h.window, item!);
  return item!;
}

function gearLabels(h: ReturnType<typeof bootWebview>) {
  return [...h.doc.querySelectorAll("#gear-popover .toolbar-popover-item")]
    .map((el) => (el.textContent || "").replace(/\s+/g, " ").trim());
}

describe("managed worktree settings", () => {
  const id = "a".repeat(32);
  const off = { type: "managedWorktreeSettings", enabled: false, branchPrefix: "afk/" };
  const on = { ...off, enabled: true, entries: [{ id, project: "project", branch: "afk/task", sizeBytes: 1200 }] };
  const selector = (row: string) => `[data-id="${row}"]`;

  it("requests Settings on desktop and shows the three rows only when enabled in Coding", () => {
    const h = bootWebview({ beforeScripts(w) { (w as any).grokDesktopShell = true; } });
    seedChat(h, { capabilities: { relocateView: false, showOutput: false } });
    openSettings(h);
    expect(h.posted).toContainEqual({ type: "listManagedWorktrees" });
    expect(h.doc.querySelector(selector("worktreesEnabled"))).toBeNull();
    dispatch(h.window, off);
    const toggle = () => h.doc.querySelector(selector("worktreesEnabled") + " .settings-switch")!;
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    expect(h.doc.querySelector(selector("worktreeBranchPrefix"))).toBeNull();
    expect(h.doc.querySelector(selector("worktreeCopyFiles"))).toBeNull();
    expect(h.doc.querySelector(selector("managedWorktreeList"))).toBeNull();
    click(h.window, toggle());
    expect(h.posted).toContainEqual({ type: "setManagedWorktrees", key: "enabled", value: true });
    dispatch(h.window, { ...on, workspaceTrust: "available" });
    expect(h.doc.querySelector(selector("worktreeTrust"))).toBeNull();
    const prefix = h.doc.querySelector(selector("worktreeBranchPrefix") + " input") as HTMLInputElement;
    expect(prefix.value).toBe("afk/");
    prefix.value = "trial/";
    prefix.dispatchEvent(new h.window.Event("change", { bubbles: true }) as unknown as Event);
    expect(h.posted).toContainEqual({ type: "setManagedWorktrees", key: "branchPrefix", value: "trial/" });
    expect(h.doc.querySelector(selector("worktreeCopyFiles"))?.textContent).toContain(".worktreeinclude");
    const entry = h.doc.querySelector(selector("managedWorktree-" + id))!;
    expect(entry.textContent).toMatch(/afk\/task.*project.*1[.,]2.*kB/);
    click(h.window, entry.querySelector("button")!);
    expect(h.posted).toContainEqual({ type: "removeManagedWorktree", id });
    dispatch(h.window, { ...on, entries: [] });
    expect(h.doc.querySelector(selector("managedWorktree-" + id))).toBeNull();
    dispatch(h.window, { type: "appPurpose", value: "knowledge" });
    expect(toggle()).toBeNull();
    expect(h.doc.querySelector(selector("managedWorktreeList"))).toBeNull();
  });

  it("uses the same host contract from the standalone VS Code Settings surface", () => {
    const window = new Window({ url: "https://localhost/" });
    (window as any).eval(settingsSrc);
    const root = window.document.createElement("div");
    window.document.body.append(root);
    const posted: unknown[] = [];
    const surface = (window as any).GrokSettings.mount(root, {
      snapshot: { appPurpose: "coding" },
      standalone: true,
      post: (msg: unknown) => posted.push(msg),
    });
    expect(posted).toContainEqual({ type: "listManagedWorktrees" });
    surface.update({ managedWorktreeSettings: on });
    root.querySelector(selector("managedWorktree-" + id) + " button")!.click();
    expect(posted).toContainEqual({ type: "removeManagedWorktree", id });
    root.querySelector(selector("worktreesEnabled") + " .settings-switch")!.click();
    expect(posted).toContainEqual({ type: "setManagedWorktrees", key: "enabled", value: false });
    expect(root.querySelector(selector("managedWorktreeList"))).toBeNull();
    surface.dispose();
  });

  it("shows Workspace Trust beneath the enabled Worktrees switch on a capable VS Code host", () => {
    const window = new Window({ url: "https://localhost/" });
    (window as any).eval(settingsSrc);
    const root = window.document.createElement("div");
    window.document.body.append(root);
    const posted: unknown[] = [];
    const surface = (window as any).GrokSettings.mount(root, {
      snapshot: { appPurpose: "coding" },
      standalone: true,
      post: (msg: unknown) => posted.push(msg),
    });
    const row = () => root.querySelector(selector("worktreeTrust"));
    surface.update({ managedWorktreeSettings: on });
    expect(row()).toBeNull();
    surface.update({ managedWorktreeSettings: { ...off, workspaceTrust: "available" } });
    expect(row()).toBeNull();
    surface.update({ managedWorktreeSettings: { ...on, workspaceTrust: "available" } });
    expect(row()?.previousElementSibling?.getAttribute("data-id")).toBe("worktreesEnabled");
    expect(row()?.querySelector(".settings-row-desc")?.textContent).toContain("Trust the worktrees folder once");
    const button = row()?.querySelector("button");
    expect(button?.textContent).toBe("Trust the worktrees folder");
    button!.click();
    expect(posted).toContainEqual({ type: "openWorktreeTrust" });
    surface.update({ managedWorktreeSettings: { ...on, workspaceTrust: "copied" } });
    expect(row()?.querySelector(".settings-row-desc")?.textContent).toBe(
      "Worktrees folder path copied. Click Add Folder in Manage Workspace Trust and paste it.",
    );
    surface.update({ managedWorktreeSettings: { ...on, workspaceTrust: "failed" } });
    expect(row()?.querySelector(".settings-row-desc")?.textContent).toBe("Could not open Workspace Trust. Try again.");
    surface.update({ appPurpose: "knowledge" });
    expect(row()).toBeNull();
    surface.dispose();
  });

  it("keeps the previous Settings behaviour when the host never offers remote management", () => {
    const h = bootWebview({ remote: true });
    seedChat(h);
    dispatch(h.window, { ...on, workspaceTrust: "available" });
    openSettings(h);
    expect(h.doc.querySelector(selector("worktreesEnabled"))).toBeNull();
    expect(h.doc.querySelector(selector("worktreeTrust"))).toBeNull();
    expect(h.posted.some((m) => m.type === "listManagedWorktrees")).toBe(false);
    seedChat(h, { worktreesEnabled: true });
    expect(h.doc.querySelector(selector("worktreesEnabled"))).toBeTruthy();
    expect(h.doc.querySelector(selector("managedWorktreeList"))).toBeNull();
    expect(h.posted.some((m) => m.type === "listManagedWorktrees")).toBe(false);
  });

  it("lists the selected cloud project, confirms in Settings, and displays the refusal", async () => {
    const h = bootWebview({ remote: true, beforeScripts(w) { (w as any).grokCloudHost = true; } });
    const project = "/home/sprite/AFK Pilot";
    const other = "/home/sprite/Another project";
    seedChat(h, { worktreesEnabled: true, capabilities: { remoteWorktreeManagement: true } });
    const repos = (selectedCwd: string) => dispatch(h.window, { type: "repos", selectedCwd, activeCwd: selectedCwd,
      entries: [project, other].map(cwd => ({ cwd, label: cwd.split("/").at(-1), available: true })) });
    repos(project);
    openSettings(h);
    const request = h.posted.findLast((m) => m.type === "listManagedWorktrees")!;
    expect(request).toEqual({ type: "listManagedWorktrees", requestId: expect.any(Number) });
    const entry = { id, project: "AFK Pilot", branch: "afk/task", hasChanges: true };
    const frame = { type: "remoteManagedWorktreeList", requestId: request.requestId, entries: [entry] };
    dispatch(h.window, frame);
    const row = () => h.doc.querySelector(selector("managedWorktree-" + id));
    expect(row()?.textContent).toContain("AFK Pilot · Uncommitted changes");
    for (const local of ["worktreeBranchPrefix", "worktreeCopyFiles", "worktreeTrust"]) {
      expect(h.doc.querySelector(selector(local))).toBeNull();
    }

    click(h.window, row()!.querySelector("button")!);
    expect(h.doc.querySelector(".confirm-title")?.textContent).toBe("Remove afk/task?");
    expect(h.doc.querySelector(".confirm-body")?.textContent).toContain("Ignored files in this folder will be deleted.");
    click(h.window, h.doc.querySelector(".confirm-actions .confirm-btn")!);
    await Promise.resolve();
    expect(h.posted.some((m) => m.type === "removeManagedWorktree")).toBe(false);
    click(h.window, row()!.querySelector("button")!);
    click(h.window, h.doc.querySelector(".confirm-danger")!);
    await Promise.resolve();
    const remove = h.posted.findLast((m) => m.type === "removeManagedWorktree")!;
    expect(remove).toEqual({ type: "removeManagedWorktree", id, confirmed: true, requestId: expect.any(Number) });
    dispatch(h.window, { ...frame, requestId: remove.requestId, error: "has-changes" });
    expect(h.doc.querySelector(selector("managedWorktreeList"))?.textContent).toContain("Commit or move the uncommitted changes");
    expect(row()).toBeTruthy();

    click(h.window, row()!.querySelector("button")!);
    repos(other);
    click(h.window, h.doc.querySelector(".confirm-danger")!);
    await Promise.resolve();
    expect(h.posted.filter((m) => m.type === "removeManagedWorktree")).toHaveLength(1);
    dispatch(h.window, frame);
    expect(row()).toBeNull();
    const next = h.posted.findLast((m) => m.type === "listManagedWorktrees")!;
    expect(next.requestId).not.toBe(request.requestId);
    dispatch(h.window, { type: "remoteManagedWorktreeList", requestId: next.requestId, entries: [] });
    expect(h.doc.querySelector(selector("managedWorktreeList"))?.textContent).toContain("No worktrees");
  });
});

describe("settings catalog", () => {
  it("exposes every category and hides host-local rows on remote", () => {
    const api = loadSettings();
    const snapshot = api.defaultSnapshot({
      appPurpose: "coding",
      providers: [{ id: "grok", connected: true }, { id: "codex", connected: false }],
    });
    const local = api.visibleCategories(snapshot, api.defaultEnv(withMcpSettings()));
    expect(local.map((c) => c.id)).toEqual([
      "general", "voice", "notifications", "providers", "routines", "connectors", "account", "advanced", "about",
    ]);
    const remoteEnv = withMcpSettings({ isRemote: true });
    const remoteRows = api.visibleRows(snapshot, api.defaultEnv({
      ...remoteEnv, hostCaps: { ...remoteEnv.hostCaps, remoteChatDetailSettings: true },
    }));
    expect(remoteRows.some((row) => row.hostLocal)).toBe(false);
    expect(remoteRows.some((row) => row.id === "openGlobalConfig")).toBe(false);
    expect(remoteRows.some((row) => row.id === "providerGrok")).toBe(false);
    expect(remoteRows.some((row) => row.id === "providerGrokStatus")).toBe(true);
    expect(remoteRows.some((row) => row.id === "remoteAccountStatus")).toBe(true);
    expect(remoteRows.some((row) => row.id === "remoteDeviceManager")).toBe(true);
    expect(remoteRows.some((row) => row.id === "showThinking")).toBe(true);
    expect(remoteRows.some((row) => row.id === "soundNotifications")).toBe(true);
    expect(remoteRows.some((row) => row.id === "voiceSendPhrase")).toBe(true);
    expect(remoteRows.some((row) => row.id === "telemetryRemote")).toBe(true);
    expect(remoteRows.some((row) => row.id === "telemetryDesktop")).toBe(false);
    expect(remoteRows.some((row) => row.id === "connectorsCatalog")).toBe(true);
    expect(remoteRows.some((row) => row.id === "grokConnectorsSite")).toBe(false);
    expect(remoteRows.some((row) => row.id === "mcpCatalog")).toBe(true);
  });

  it("hides Connectors when mcpSettings is absent", () => {
    const api = loadSettings();
    const snapshot = api.defaultSnapshot({ appPurpose: "coding" });
    const env = api.defaultEnv(fullEnv());
    expect(api.visibleCategories(snapshot, env).map((c) => c.id)).toEqual([
      // Routines stays — it is not gated on mcpSettings, and a host without
      // connectors still schedules perfectly well.
      "general", "voice", "notifications", "providers", "routines", "account", "advanced", "about",
    ]);
    const rows = api.visibleRows(snapshot, env);
    expect(rows.some((row) => row.id === "routinesList")).toBe(true);
    expect(rows.some((row) => row.id === "connectorsCatalog")).toBe(false);
    expect(rows.some((row) => row.id === "mcpCatalog")).toBe(false);
  });

  it("shows Connectors as one category with both sections when mcpSettings is present", () => {
    const api = loadSettings();
    const snapshot = api.defaultSnapshot({ appPurpose: "coding" });
    const env = api.defaultEnv(withMcpSettings());
    expect(api.visibleCategories(snapshot, env).map((c) => c.id)).toEqual([
      "general", "voice", "notifications", "providers", "routines", "connectors", "account", "advanced", "about",
    ]);
    expect(api.CATEGORIES.some((c: { id: string }) => c.id === "mcp")).toBe(false);
    expect(api.NAV_ICONS.mcp).toBeUndefined();
    const rows = api.visibleRows(snapshot, env);
    expect(rows.some((row) => row.id === "connectorsCatalog")).toBe(true);
    expect(rows.some((row) => row.id === "mcpCatalog")).toBe(true);
    expect(rows.some((row) => row.id === "grokConnectorsSite")).toBe(false);
    expect(rows.find((row) => row.id === "mcpCatalog")?.category).toBe("connectors");
    expect(api.GROK_CONNECTORS_URL).toBe("https://grok.com/connectors");
    expect(api.CONNECTOR_SECTION_HERE).toBe("On this computer");
    expect(api.CONNECTOR_SECTION_HERE_REMOTE).toBe("On the workspace machine");
    expect(api.CONNECTOR_SECTION_GROK).toBe("Grok.com connectors");
    expect(api.CONNECTOR_SECTION_LOCAL).toBe("Local Grok connectors");
    expect(api.CONNECTOR_BLURB_HERE).toContain("Grok, Codex, and Claude.");
    expect(api.CONNECTOR_BLURB_GROK).toMatch(/follow your Grok account/);
    expect(api.CONNECTOR_BLURB_LOCAL).toMatch(/Grok config files/);
    expect(api.CONNECTOR_BLURB_GROK).not.toMatch(/Codex|Claude|Antigravity|Muse Code|DeepSeek/);
    const mcpCopy = api.ROWS.find((row) => row.id === "mcpCatalog") as { description?: string };
    expect(mcpCopy.description).toBe(api.CONNECTOR_BLURB_GROK);
  });

  it("gives every category a nav icon and folds Chat into General", () => {
    const api = loadSettings();
    expect(api.CATEGORIES.some((c: { id: string }) => c.id === "chat")).toBe(false);
    expect(api.ROWS.filter((r: { category: string }) => r.category === "chat")).toEqual([]);
    expect(api.ROWS.find((r: { id: string }) => r.id === "showThinking")?.category).toBe("general");
    expect(api.NAV_ICONS.providers).toContain("M12 8V4H8");
    expect(api.NAV_ICONS.connectors).toContain("M12 22v-5");
    for (const cat of api.CATEGORIES) {
      expect(api.NAV_ICONS[cat.id]).toMatch(/<svg /);
    }
  });

  it("search matches titles across categories", () => {
    const api = loadSettings();
    const snapshot = api.defaultSnapshot({ appPurpose: "coding" });
    const env = api.defaultEnv(fullEnv());
    const hits = api.filterRows("thinking", snapshot, env);
    expect(hits.map((row) => row.id)).toContain("showThinking");
    expect(hits.every((row) => row.category === "general")).toBe(true);
    const sound = api.filterRows("sound", snapshot, env);
    expect(sound.map((row) => row.id)).toEqual(expect.arrayContaining([
      "soundNotifications",
      "processingSound",
      "inputNeededSound",
    ]));
  });

  it("search finds connectors, grok.com, and Grok inventory names", () => {
    const api = loadSettings();
    const snapshot = api.defaultSnapshot({
      appPurpose: "coding",
      mcpConnectors: [{ id: "linear", name: "Linear", description: "Issues." }],
      mcpServers: [{ name: "managed_gateway:canva", displayName: "Canva" }],
    });
    const env = api.defaultEnv(withMcpSettings());
    expect(api.filterRows("linear", snapshot, env).map((row) => row.id)).toContain("connectorsCatalog");
    expect(api.filterRows("grok.com", snapshot, env).map((row) => row.id)).toContain("mcpCatalog");
    expect(api.filterRows("canva", snapshot, env).map((row) => row.id)).toContain("mcpCatalog");
    expect(api.filterRows("grok connectors", snapshot, env).map((row) => row.id))
      .toEqual(expect.arrayContaining(["mcpCatalog"]));
  });

  it("sorts On this computer connected-first, then by name case-insensitively", () => {
    const api = loadSettings();
    const ordered = api.sortConnectorsForDisplay([
      { name: "stripe", connected: false },
      { name: "Linear", connected: true },
      { name: "canva", connected: true },
      { name: "Atlassian", connected: false },
      { name: "Notion", connected: true },
      { name: "Calendly", connected: false },
      { name: "Airtable", connected: false },
    ]);
    expect(ordered.map((c) => c.name)).toEqual([
      "canva", "Linear", "Notion", "Airtable", "Atlassian", "Calendly", "stripe",
    ]);
  });

  it("reuses the lucide settings gear, not a new SVG path", () => {
    const api = loadSettings();
    expect(api.ICON_SETTINGS).toContain("M12.22 2h-.44");
    expect(api.ICON_SETTINGS).toContain('circle cx="12" cy="12" r="3"');
    const chatSrc = readFileSync(fileURLToPath(new URL("../media/chat.js", import.meta.url)), "utf8");
    expect(chatSrc).toContain("M12.22 2h-.44");
  });

  it("ships a webp mark only for catalog ids that have one", () => {
    const api = loadSettings();
    const dir = fileURLToPath(new URL("../media/connector-logos", import.meta.url));
    const logoIds = Object.keys(api.CONNECTOR_LOGO_IDS).sort();
    const catalog = new Set(TIER1_CONNECTORS.map((c) => c.id));
    expect(logoIds.every((id) => catalog.has(id))).toBe(true);
    // The registry and the directory must agree in BOTH directions. A
    // registered id with no file renders a broken image; a file with no
    // registered id is dead weight vendored to the relay forever, and the
    // vendor manifest hashes that directory so it would ship regardless.
    for (const id of logoIds) {
      expect(existsSync(path.join(dir, `${id}.webp`)), id).toBe(true);
    }
    const onDisk = readdirSync(dir).filter((f) => f.endsWith(".webp")).map((f) => f.replace(/\.webp$/, "")).sort();
    expect(onDisk).toEqual(logoIds);
  });
});

describe("page-local settings layers", () => {
  it.each(["Back to app", "Escape", "closeOnAction"])("reports opening and closing through %s", async (close) => {
    const h = bootWebview();
    seedChat(h);
    const layers = (h.window as any).afkpilotLayers;
    const depths: number[] = [];
    h.window.addEventListener("afkpilot-layers", (event) => {
      expect(event).toBeInstanceOf(h.window.CustomEvent);
      expect((event as any).detail).toBeNull();
      depths.push(layers.depth);
    });
    expect(layers.depth).toBe(0);
    expect(layers.dismissTop()).toBe(false);
    expect(depths).toEqual([]);
    openSettings(h);
    expect(layers.depth).toBe(1);
    expect(depths).toEqual([1]);
    if (close === "Escape") keydown(h.window, { key: "Escape" });
    else if (close === "Back to app") click(h.window, h.doc.querySelector(".settings-back")!);
    else {
      clickSettingsNav(h, "Advanced");
      expect(depths).toEqual([1]);
      click(h.window, h.doc.querySelector('[data-id="showLogs"] .settings-action')!);
      expect(h.posted).toContainEqual({ type: "showLogs" });
    }
    expect(h.doc.getElementById("settings-overlay")).toBeNull();
    expect(layers.depth).toBe(0);
    expect(depths).toEqual([1, 0]);
    expect(layers.dismissTop()).toBe(false);
    expect(depths).toEqual([1, 0]);
    await h.window.happyDOM.abort();
  });

  it.each(["remote", "desktop", "vscode"])("dismisses once, locally, without accessing history on %s", async (surface) => {
    const historyAccess = vi.fn();
    const h = bootWebview({
      remote: surface === "remote",
      vscode: surface === "vscode",
      beforeScripts: (window) => {
        const original = window.history;
        Object.defineProperty(window, "history", {
          configurable: true,
          get: () => { historyAccess("read"); return original; },
          set: () => { historyAccess("write"); },
        });
      },
    });
    seedChat(h, { capabilities: surface === "desktop" ? { relocateView: false, showOutput: false } : {} });
    const layers = (h.window as any).afkpilotLayers;
    const depths: number[] = [];
    h.window.addEventListener("afkpilot-layers", () => depths.push(layers.depth));
    openSettings(h);
    h.posted.length = 0;
    expect(layers.depth).toBe(1);
    expect(layers.dismissTop()).toBe(true);
    expect(layers.depth).toBe(0);
    expect(layers.dismissTop()).toBe(false);
    expect(depths).toEqual([1, 0]);
    expect(h.posted).toEqual([]);
    expect(historyAccess).not.toHaveBeenCalled();
    await h.window.happyDOM.abort();
  });

  it("does not count the host's Settings editor as a renderer layer", async () => {
    const h = bootWebview({ vscode: true });
    seedChat(h, { capabilities: { settingsEditor: true } });
    const depths: number[] = [];
    h.window.addEventListener("afkpilot-layers", () => depths.push((h.window as any).afkpilotLayers.depth));
    openSettings(h);
    expect(h.posted).toContainEqual({ type: "openSettingsSurface" });
    expect((h.window as any).afkpilotLayers.depth).toBe(0);
    expect((h.window as any).afkpilotLayers.dismissTop()).toBe(false);
    expect(depths).toEqual([1, 0]); // The attachment menu opened and retired; Settings is host-owned.
    await h.window.happyDOM.abort();
  });
});

describe("dialogs above renderer layers", () => {
  function bootLayers(kind = "settings", remote = true) {
    const h = bootWebview({ remote });
    seedChat(h, { capabilities: { browseProjectFiles: true, remoteAgentSignIn: true,
      createProject: true, cloneProject: true, addProjectFolder: true } });
    if (kind !== "settings") click(h.window, h.doc.getElementById("files-browse-btn")!);
    if (kind !== "files") openSettings(h);
    const layers = (h.window as any).afkpilotLayers;
    const depth = layers.depth;
    const changes: number[] = [];
    h.window.addEventListener("afkpilot-layers", () => changes.push(layers.historyDepth));
    return { ...h, layers, depth, changes };
  }
  type H = ReturnType<typeof bootLayers>;
  const blocked = (h: H) => {
    expect(h.doc.body.dataset.modalAbove).toBeTruthy();
    expect(h.layers.depth).toBe(0);
  };
  const restored = (h: H, changes = [h.depth + 1, h.depth]) => {
    expect(h.doc.body.dataset.modalAbove).toBeUndefined();
    expect(h.layers.depth).toBe(h.depth);
    expect(h.changes).toEqual(changes);
  };
  const choice = (h: H) => (h.window as any).__grokFilePanelConfirm({ title: "Keep this?" });
  const wizardFrame = (h: H, device: unknown = { status: "waiting", code: "ABCD", url: "https://example.test/login" }) =>
    dispatch(h.window, { type: "onboarding", state: "auth-required", platform: "linux", provider: "codex", device });
  const openAdd = (h: H) => {
    const opener = h.doc.createElement("button");
    opener.className = "onb-action";
    opener.dataset.act = "addProjectFolder";
    h.doc.body.appendChild(opener);
    click(h.window, opener);
    click(h.window, [...h.doc.querySelectorAll(".rail-menu-item")].find((el) => el.textContent?.includes("Clone from GitHub"))!);
  };
  const closeAdd = (h: H) => click(h.window, h.doc.querySelector(".add-project-btn:not(.add-project-primary)")!);
  const closeWizard = (h: H) => click(h.window, h.doc.querySelector(".connect-wizard-panel > .connect-wizard-close")!);

  it("Back cancels sign-in and keeps the layers underneath", () => {
    const h = bootLayers("both");
    wizardFrame(h);
    expect(h.doc.querySelector(".connect-wizard-overlay")).not.toBeNull();
    expect(h.layers.dismissTop()).toBe(true);
    expect(h.doc.querySelector(".connect-wizard-overlay")).toBeNull();
    expect(h.layers.depth).toBe(h.depth);
    expect(h.posted).toContainEqual({ type: "cancelDeviceLogin", provider: "codex" });
  });

  it.each(["settings", "files", "both"])("reads the marker immediately with %s open", (kind) => {
    const h = bootLayers(kind);
    h.doc.body.dataset.modalAbove = "test-dialog";
    blocked(h);
    expect(h.layers.dismissTop()).toBe(false);
    delete h.doc.body.dataset.modalAbove;
    expect(h.layers.depth).toBe(h.depth);
  });

  // A question is a layer: Back answers Cancel, and the next Back closes what is
  // under it. When the count dropped to 0, Back at "Discard changes?" left the
  // page with the edit unsaved.
  it.each(["Escape", "Cancel", "backdrop", "confirm", "Back"])("restores both layers after a confirm exits through %s", async (exit) => {
    const h = bootLayers("both");
    const result = choice(h);
    expect(h.layers.questionOpen).toBe(true);
    expect(h.layers.depth).toBe(h.depth + 1);
    expect(keydown(h.window, { key: "Tab" }).defaultPrevented).toBe(false);
    if (exit === "Escape") keydown(h.window, { key: "Escape" });
    else if (exit === "Back") expect(h.layers.dismissTop()).toBe(true);
    else click(h.window, h.doc.querySelector(exit === "backdrop" ? ".confirm-overlay"
      : exit === "confirm" ? ".confirm-primary" : ".confirm-btn:not(.confirm-primary)")!);
    expect(await result).toBe(exit === "confirm" ? "confirm" : "cancel");
    expect(h.doc.querySelector(".confirm-overlay")).toBeNull();
    expect(h.layers.questionOpen).toBe(false);
    restored(h, [h.depth + 1, h.depth]);
  });

  it.each(["Escape", "Cancel", "scrim", "done"])("restores the layer after Add project exits through %s", (exit) => {
    const h = bootLayers();
    openAdd(h);
    const input = h.doc.querySelector(".add-project-input") as HTMLInputElement;
    input.value = "https://example.test/repo.git";
    dispatch(h.window, { type: "projectSetup", error: "Try again" });
    expect(input.value).toBe("https://example.test/repo.git");
    blocked(h);
    if (exit === "Escape") keydown(h.window, { key: "Escape" });
    else if (exit === "Cancel") closeAdd(h);
    else if (exit === "scrim") h.doc.querySelector(".add-project-scrim")!.dispatchEvent(new h.window.MouseEvent("mousedown", { bubbles: true }));
    else dispatch(h.window, { type: "projectSetup", done: true });
    expect(h.doc.querySelector(".add-project-scrim")).toBeNull();
    restored(h);
  });

  it.each(["Escape", "Close", "backdrop", "cancel flow", "flow gone", "success"])("restores Settings after the wizard exits through %s", async (exit) => {
    const h = bootLayers();
    wizardFrame(h);
    wizardFrame(h); // Live repaints must not acquire another marker.
    blocked(h);
    expect(h.changes).toEqual([h.depth + 1]);
    if (exit === "Escape") keydown(h.window, { key: "Escape" });
    else if (exit === "Close") {
      expect(h.doc.querySelector(".connect-wizard-body")?.textContent).toContain("Sign-in can finish after you close this dialog.");
      expect(h.doc.querySelector('[data-act="cancelDeviceLogin"]')?.textContent).toBe("Cancel sign-in");
      h.posted.length = 0;
      closeWizard(h);
      expect(h.posted.some(message => message.type === "cancelDeviceLogin")).toBe(false);
    }
    else if (exit === "backdrop") click(h.window, h.doc.querySelector(".connect-wizard-overlay")!);
    else if (exit === "cancel flow") click(h.window, h.doc.querySelector('.connect-wizard-overlay [data-act="cancelDeviceLogin"]')!);
    else if (exit === "flow gone") wizardFrame(h, null);
    else {
      wizardFrame(h, { status: "done" });
      blocked(h);
      await vi.waitFor(() => expect(h.doc.querySelector(".connect-wizard-overlay")).toBeNull(), { timeout: 2500 });
    }
    expect(h.doc.querySelector(".connect-wizard-overlay")).toBeNull();
    restored(h);
  });

  it.each(["Escape", "Close", "backdrop", "FAQ"])("clears the explainer marker through %s", (exit) => {
    const h = bootLayers("settings", false);
    dispatch(h.window, { type: "remoteStatus", linked: false });
    click(h.window, h.doc.getElementById("remote-btn")!);
    click(h.window, [...h.doc.querySelectorAll(".remote-handoff-popover button")].find((el) => el.textContent?.includes("How it works"))!);
    blocked(h);
    if (exit === "Escape") keydown(h.window, { key: "Escape" });
    else click(h.window, h.doc.querySelector(exit === "Close" ? ".remote-explainer-close"
      : exit === "backdrop" ? ".remote-explainer-overlay" : ".remote-explainer-panel .confirm-primary")!);
    expect(h.doc.querySelector(".remote-explainer-overlay")).toBeNull();
    expect(h.doc.body.dataset.modalAbove).toBeUndefined();
    expect(h.layers.depth).toBe(0);
    expect(h.doc.getElementById("settings-overlay")).toBeNull();
  });

  it.each(["Escape", "Close", "backdrop", "session reset", "Back"])("dismisses the image lightbox as a LAYER through %s", (exit) => {
    // It used to be a dialog ABOVE the layers, which suppressed all of them --
    // so on a phone Back skipped every one and left the page. Enlarging an
    // image and pressing Back to put it away is the commonest Back there is
    // (owner, on his phone). It is a layer now, and Back closes it.
    const h = bootLayers();
    dispatch(h.window, { type: "chips", chips: [{ id: "image-1", path: "/image.png", relPath: "Image #1",
      imageIndex: 1, hidden: false, previewSrc: "data:image/png;base64,AAAA" }] });
    for (let i = 0; i < 2; i++) click(h.window, h.doc.querySelector(".attachment button")!);
    expect(h.doc.body.dataset.modalAbove).toBeUndefined();
    expect(h.layers.depth).toBe(h.depth + 1);
    expect(h.changes).toEqual([h.depth + 1]);
    if (exit === "Back") {
      expect(h.layers.dismissTop()).toBe(true);
      // Ahead of Settings, which it opened over and covers completely.
      expect(h.doc.getElementById("settings-overlay")).not.toBeNull();
    } else if (exit === "Escape") keydown(h.window, { key: "Escape" });
    else if (exit === "session reset") dispatch(h.window, { type: "clearMessages" });
    else click(h.window, h.doc.querySelector(exit === "Close" ? ".image-preview-close" : ".image-preview-overlay")!);
    expect((h.doc.querySelector(".image-preview-overlay") as HTMLElement).hidden).toBe(true);
    expect(h.layers.depth).toBe(h.depth);
    expect(h.changes).toEqual([h.depth + 1, h.depth]);
    // The node is retained and reused, so a second close must not report a
    // change that never happened -- the shell spends a history entry per one.
    click(h.window, h.doc.querySelector(".image-preview-close")!);
    expect(h.layers.depth).toBe(h.depth);
    expect(h.changes).toEqual([h.depth + 1, h.depth]);
  });

  it.each([false, true])("keeps the marker when nested Add project / wizard dialogs close (outer first=%s)", (outerFirst) => {
    const h = bootLayers();
    openAdd(h);
    wizardFrame(h);
    if (outerFirst) {
      // Host completion can retire the outer form while the wizard is up.
      dispatch(h.window, { type: "projectSetup", done: true });
      dispatch(h.window, { type: "projectSetup", done: true });
    } else closeWizard(h);
    blocked(h);
    expect(h.changes).toEqual([h.depth + 1, h.depth + 2, h.depth + 1]);
    if (outerFirst) closeWizard(h);
    else closeAdd(h);
    restored(h, [h.depth + 1, h.depth + 2, h.depth + 1, h.depth]);
  });

  it("releases replaced forms and wizard instances without orphaning their markers", () => {
    const h = bootLayers();
    openAdd(h);
    const firstForm = h.doc.querySelector(".add-project-scrim");
    openAdd(h);
    expect(h.doc.querySelectorAll(".add-project-scrim")).toHaveLength(1);
    expect(h.doc.querySelector(".add-project-scrim")).not.toBe(firstForm);
    wizardFrame(h);
    const firstWizard = h.doc.querySelector(".connect-wizard-overlay");
    dispatch(h.window, { type: "onboarding", state: "auth-required", provider: "grok", device: { status: "starting" } });
    expect(h.doc.querySelectorAll(".connect-wizard-overlay")).toHaveLength(1);
    expect(h.doc.querySelector(".connect-wizard-overlay")).not.toBe(firstWizard);
    closeWizard(h);
    blocked(h);
    closeAdd(h);
    expect(h.doc.body.dataset.modalAbove).toBeUndefined();
    expect(h.layers.depth).toBe(h.depth);
    expect(h.changes).toEqual([h.depth + 1, h.depth, h.depth + 1, h.depth + 2, h.depth + 1, h.depth + 2, h.depth + 1, h.depth]);
  });

  it("keeps same-kind confirms independent and tolerates a repeated close", async () => {
    const h = bootLayers();
    const first = choice(h);
    const firstButton = h.doc.querySelector(".confirm-primary")!;
    const second = choice(h);
    click(h.window, firstButton);
    click(h.window, firstButton);
    expect(h.layers.questionOpen).toBe(true);
    click(h.window, h.doc.querySelector(".confirm-primary")!);
    expect(await first).toBe("confirm");
    expect(await second).toBe("confirm");
    restored(h, [h.depth + 1, h.depth + 2, h.depth + 1, h.depth]);
  });
});

describe("settings overlay (chat.js)", () => {
  it("renders every category from the gear Settings entry", () => {
    const h = bootWebview();
    seedChat(h);
    openSettings(h);
    const overlay = h.doc.getElementById("settings-overlay");
    expect(overlay).toBeTruthy();
    const nav = settingsNav(h).map((el) => (el.textContent || "").trim());
    expect(nav).toEqual([
      "General", "Voice", "Notifications", "Providers", "Routines", "Remote control", "Advanced", "About",
    ]);
    expect(nav).not.toContain("Connectors");
    expect(nav).not.toContain("MCP servers");
    expect(overlay!.querySelector(".settings-nav-icon svg")).toBeTruthy();
    expect(overlay!.querySelector(".settings-close")).toBeNull();
    const categorySelect = overlay!.querySelector(".settings-nav-select") as HTMLSelectElement;
    expect(categorySelect).toBeTruthy();
    expect(categorySelect.hidden).toBe(true);
    expect([...categorySelect.options].map((opt) => opt.textContent)).toEqual(nav);
    categorySelect.value = "voice";
    categorySelect.dispatchEvent(new h.window.Event("change", { bubbles: true }));
    expect(overlay!.querySelector('[data-id="voiceSendPhrase"]')).toBeTruthy();
  });

  it("does not rebuild the overlay when a live host message repeats the same snapshot", () => {
    const h = bootWebview();
    seedChat(h);
    openSettings(h);
    const overlay = h.doc.getElementById("settings-overlay")!;
    dispatch(h.window, { type: "voiceConfigured", value: true });
    const shell = overlay.querySelector(".settings-shell");
    expect(shell).toBeTruthy();
    dispatch(h.window, { type: "voiceConfigured", value: true });
    dispatch(h.window, { type: "voiceConfigured", value: true });
    expect(overlay.querySelector(".settings-shell")).toBe(shell);
  });

  it("hides the Connectors nav row when mcpSettings is absent", () => {
    const h = bootWebview();
    seedChat(h);
    openSettings(h);
    const nav = settingsNav(h).map((el) => (el.textContent || "").trim());
    expect(nav).not.toContain("Connectors");
    expect(nav).not.toContain("MCP servers");
    expect(h.doc.querySelector('[data-id="connectorsCatalog"]')).toBeNull();
    expect(h.doc.querySelector('[data-id="mcpCatalog"]')).toBeNull();
  });

  it("shows a single Connectors nav row when mcpSettings is present", () => {
    const h = bootWebview();
    seedChat(h, { capabilities: { mcpSettings: true } });
    openSettings(h);
    const nav = settingsNav(h).map((el) => (el.textContent || "").trim());
    expect(nav).toEqual([
      "General", "Voice", "Notifications", "Providers", "Routines", "Connectors", "Remote control", "Advanced", "About",
    ]);
    expect(nav.filter((label) => label === "Connectors")).toHaveLength(1);
    expect(nav).not.toContain("MCP servers");
  });

  it("filters rows across categories from the search box", () => {
    const h = bootWebview();
    seedChat(h);
    openSettings(h);
    const search = h.doc.getElementById("settings-search") as HTMLInputElement;
    search.value = "sound";
    search.dispatchEvent(new h.window.Event("input", { bubbles: true }));
    const overlay = h.doc.getElementById("settings-overlay")!;
    const ids = [...overlay.querySelectorAll(".settings-row")].map((el) => (el as HTMLElement).dataset.id);
    expect(ids).toEqual(expect.arrayContaining(["soundNotifications", "processingSound", "inputNeededSound"]));
    expect(ids).not.toContain("appPurpose");
    expect(overlay.textContent).toMatch(/Notifications/);
  });

  it("posts the same toggle message the gear switch posts", () => {
    const h = bootWebview();
    seedChat(h);
    openSettings(h);
    const overlay = h.doc.getElementById("settings-overlay")!;
    clickSettingsNav(h, "General");
    h.posted.length = 0;
    const thinking = overlay.querySelector('[data-id="showThinking"] .settings-switch') as HTMLElement;
    expect(thinking).toBeTruthy();
    click(h.window, thinking);
    expect(h.posted).toContainEqual({ type: "setShowThinking", value: true });
  });

  it("routes worktrees, thinking, and tool details from the remote Settings overlay", () => {
    const h = bootWebview({ remote: true });
    seedChat(h, { capabilities: { remoteChatDetailSettings: true }, worktreesEnabled: false });
    openSettings(h);
    const toggle = (id: string) => h.doc.querySelector(`[data-id="${id}"] .settings-switch`)!;
    click(h.window, toggle("worktreesEnabled"));
    expect(h.posted).toContainEqual({ type: "setManagedWorktrees", key: "enabled", value: true });
    dispatch(h.window, { type: "worktreesEnabled", value: true });
    expect(toggle("worktreesEnabled").getAttribute("aria-checked")).toBe("true");
    click(h.window, toggle("worktreesEnabled"));
    expect(h.posted).toContainEqual({ type: "setManagedWorktrees", key: "enabled", value: false });
    click(h.window, toggle("showThinking"));
    click(h.window, toggle("expandCommandOutputs"));
    expect(h.posted).toContainEqual({ type: "setShowThinking", value: true });
    expect(h.posted).toContainEqual({ type: "setExpandCommandOutputs", value: true });
    expect(h.doc.querySelector('[data-id="worktreeBranchPrefix"], [data-id="worktreeTrust"], [data-id="managedWorktreeList"]')).toBeNull();
  });

  it("offers only supported remote Settings switches on cloud and older hosts", () => {
    for (const supported of [true, false]) {
      const h = bootWebview({ remote: true });
      seedChat(h, { capabilities: supported ? { remoteChatDetailSettings: true, remoteAgentSignOut: true } : {} });
      openSettings(h);
      expect(h.doc.querySelector('[data-id="worktreesEnabled"]')).toBeNull();
      expect(!!h.doc.querySelector('[data-id="showThinking"]')).toBe(supported);
      expect(!!h.doc.querySelector('[data-id="expandCommandOutputs"]')).toBe(supported);
      expect(h.doc.querySelector('[data-id="expandDiffCard"]')).toBeTruthy();
    }
  });

  it("keeps app purpose and the four detail switches in General Settings", () => {
    const h = bootWebview();
    seedChat(h);
    openSettings(h);
    clickSettingsNav(h, "General");
    const overlay = h.doc.getElementById("settings-overlay")!;
    h.posted.length = 0;
    const switches = {
      showThinking: "setShowThinking",
      expandCommandOutputs: "setExpandCommandOutputs",
      showTurnDiffSummary: "setShowTurnDiffSummary",
      expandDiffCard: "setExpandDiffCard",
    };
    for (const [id, type] of Object.entries(switches).filter(([id]) => id !== "showTurnDiffSummary")) {
      click(h.window, overlay.querySelector(`[data-id="${id}"] .settings-switch`)!);
      expect(h.posted).toContainEqual({ type, value: true });
    }
    click(h.window, overlay.querySelector('[data-id="showTurnDiffSummary"] .settings-switch')!);
    expect(h.posted).toContainEqual({ type: "setShowTurnDiffSummary", value: false });
    const select = overlay.querySelector<HTMLSelectElement>('[data-id="appPurpose"] select')!;
    select.value = "knowledge";
    select.dispatchEvent(new h.window.Event("change", { bubbles: true }));
    expect(h.posted).toContainEqual({ type: "setAppPurpose", value: "knowledge" });
    for (const id of Object.keys(switches)) expect(overlay.querySelector(`[data-id="${id}"]`)).toBeNull();
  });

  it("keeps a remote's input-needed sound switch on the device, through a reconnect snapshot", () => {
    const h = bootWebview({ remote: true });
    seedChat(h);
    openSettings(h);
    clickSettingsNav(h, "Notifications");
    const toggle = () => h.doc.querySelector('[data-id="inputNeededSound"] .settings-switch') as HTMLElement;
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    click(h.window, toggle());
    expect(toggle().getAttribute("aria-checked")).toBe("true");
    // The host drops a remote's setter (host-local), so it is never sent.
    expect(h.posted.some((m) => m.type === "setInputNeededSound")).toBe(false);
    expect(h.window.localStorage.getItem("grok.remote.inputNeededSound")).toBe("true");
    // A reconnect's snapshot carries the DESK's value; the phone keeps its own.
    dispatch(h.window, { type: "initialState", inputNeededSound: false });
    expect(toggle().getAttribute("aria-checked")).toBe("true");
  });

  it("starts a remote from its stored input-needed sound choice", () => {
    const h = bootWebview({ remote: true, beforeScripts(w) {
      w.localStorage.setItem("grok.remote.inputNeededSound", "true");
    } });
    seedChat(h);
    openSettings(h);
    clickSettingsNav(h, "Notifications");
    expect(h.doc.querySelector('[data-id="inputNeededSound"] .settings-switch')?.getAttribute("aria-checked")).toBe("true");
  });

  it.each([
    ["desk", { vscode: true }], ["desktop", {}],
  ] as const)("offers the independent input-needed sound switch on %s", (_surface, options) => {
    const h = bootWebview({ ...options, beforeScripts(w) {
      if (_surface === "desktop") (w as any).grokDesktopShell = true;
    } });
    seedChat(h, _surface === "desktop" ? { capabilities: { relocateView: false, showOutput: false } } : {});
    openSettings(h);
    clickSettingsNav(h, "Notifications");
    const toggle = () => h.doc.querySelector('[data-id="inputNeededSound"] .settings-switch') as HTMLElement;
    expect(toggle()).toBeTruthy();
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    click(h.window, toggle());
    expect(h.posted).toContainEqual({ type: "setInputNeededSound", value: true });
    expect(toggle().getAttribute("aria-checked")).toBe("true");
    expect(h.doc.querySelector('[data-id="soundNotifications"] .settings-switch')?.getAttribute("aria-checked")).toBe("false");
    expect(h.doc.querySelector('[data-id="processingSound"] .settings-switch')?.getAttribute("aria-checked")).toBe("false");
    dispatch(h.window, { type: "inputNeededSound", value: false });
    expect(toggle().getAttribute("aria-checked")).toBe("false");
    dispatch(h.window, { type: "initialState", inputNeededSound: true });
    expect(toggle().getAttribute("aria-checked")).toBe("true");
  });

  it("posts the input-needed sound setter from the separate desk Settings page", () => {
    const window = new Window({ url: "https://localhost/" });
    (window as any).eval(settingsSrc);
    const api = (window as any).GrokSettings;
    const root = window.document.createElement("div");
    window.document.body.append(root);
    const posted: unknown[] = [];
    api.mount(root, {
      snapshot: api.defaultSnapshot(),
      env: api.defaultEnv({ isDesktop: false }),
      standalone: true,
      category: "notifications",
      post: (msg: unknown) => posted.push(msg),
    });
    const toggle = root.querySelector('[data-id="inputNeededSound"] .settings-switch')!;
    expect(toggle).toBeTruthy();
    toggle.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    expect(posted).toContainEqual({ type: "setInputNeededSound", value: true });
  });

  it("shows Desk alerts in desktop Notifications and keeps it independent of sounds", () => {
    const h = bootWebview({ beforeScripts(w) { (w as any).grokDesktopShell = true; } });
    seedChat(h, { deskAlerts: true });
    openSettings(h);
    clickSettingsNav(h, "Notifications");
    const notice = () => h.doc.querySelector('[data-id="deskAlerts"] .settings-switch')!;
    expect(notice().getAttribute("aria-checked")).toBe("true");
    click(h.window, notice());
    expect(h.posted).toContainEqual({ type: "setDeskAlerts", value: false });
    expect(notice().getAttribute("aria-checked")).toBe("false");
    expect(h.doc.querySelector('[data-id="inputNeededSound"] .settings-switch')?.getAttribute("aria-checked")).toBe("false");
    dispatch(h.window, { type: "deskAlerts", value: true });
    expect(notice().getAttribute("aria-checked")).toBe("true");
    dispatch(h.window, { type: "focusInput", closeSettings: true });
    expect(h.doc.querySelector("#settings-overlay")).toBeNull();
    expect(h.doc.activeElement?.id).toBe("input");
  });

  it("posts Desk alerts from the editor's separate Settings page", () => {
    const window = new Window({ url: "https://localhost/" });
    (window as any).eval(settingsSrc);
    const api = (window as any).GrokSettings;
    const root = window.document.createElement("div");
    window.document.body.append(root);
    const posted: unknown[] = [];
    api.mount(root, {
      snapshot: api.defaultSnapshot({ deskAlerts: true }),
      env: api.defaultEnv(),
      standalone: true,
      category: "notifications",
      post: (msg: unknown) => posted.push(msg),
    });
    const toggle = root.querySelector('[data-id="deskAlerts"] .settings-switch')!;
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    toggle.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    expect(posted).toContainEqual({ type: "setDeskAlerts", value: false });
  });

  it.each(["phone", "older host"])("hides Desk alerts from %s", (surface) => {
    const remote = surface === "phone";
    const h = bootWebview({ remote });
    seedChat(h, remote ? { deskAlerts: true } : {});
    openSettings(h);
    clickSettingsNav(h, "Notifications");
    expect(h.doc.querySelector('[data-id="deskAlerts"]')).toBeNull();
    expect(h.doc.querySelector('[data-id="inputNeededSound"]')).toBeTruthy();
  });

  it("omits host-local rows under the remote capability profile", () => {
    const h = bootWebview({ remote: true });
    seedChat(h);
    openSettings(h);
    const overlay = h.doc.getElementById("settings-overlay")!;
    const ids = [...overlay.querySelectorAll(".settings-row")].map((el) => (el as HTMLElement).dataset.id);
    expect(ids).not.toContain("openGlobalConfig");
    expect(ids).not.toContain("runMcpList");
    expect(ids).not.toContain("showLogs");
    expect(ids).not.toContain("providerGrok");
    expect(ids).not.toContain("continueRemotely");
    const nav = settingsNav(h).map((el) => (el.textContent || "").trim());
    expect(nav).toContain("Providers");
    expect(nav).not.toContain("Connectors");
    expect(nav).not.toContain("MCP servers");
    expect(nav).toContain("Remote control");
    clickSettingsNav(h, "Providers");
    expect(overlay.textContent).toMatch(/This account is connected on this machine/);
    clickSettingsNav(h, "Remote control");
    expect(overlay.textContent).toMatch(/Device manager/);
    clickSettingsNav(h, "Advanced");
    expect(overlay.textContent).toMatch(/Host config is managed on the machine running this workspace/);
  });

  it("posts openSettingsSurface when the host advertises the editor tab", () => {
    const h = bootWebview();
    seedChat(h, { capabilities: { settingsEditor: true } });
    openSettings(h);
    expect(h.doc.getElementById("settings-overlay")).toBeNull();
    expect(h.posted).toContainEqual({ type: "openSettingsSurface" });
  });

  it("replaces the legacy gear panels with a single Settings entry", () => {
    const h = bootWebview();
    seedChat(h);
    click(h.window, h.doc.getElementById("add-btn")!);
    const labels = [...h.doc.querySelectorAll("#add-popover .toolbar-popover-item")].map((el) => el.textContent || "");
    expect(labels.some((l) => l === "Settings" || l.endsWith("Settings"))).toBe(true);
    expect(labels.some((l) => l === "All settings")).toBe(false);
    expect(labels.some((l) => /Config & debug/.test(l))).toBe(false);
    expect(labels.some((l) => /Basic settings/.test(l))).toBe(false);
    expect(labels.some((l) => /Advanced settings/.test(l))).toBe(false);
  });

  it("reaches every former Config & debug action from the settings surface", () => {
    const api = loadSettings();
    const snapshot = api.defaultSnapshot({
      appPurpose: "coding",
      providers: [{ id: "grok", connected: true }, { id: "codex", connected: false }],
    });
    const vscodeEnv = api.defaultEnv({
      isRemote: false,
      isDesktop: false,
      clientOwnsFontScale: false,
      ttsAvailable: true,
      steerSupported: true,
      providersKnown: true,
      remoteLinked: true,
      hostCaps: { relocateView: true, secondarySideBar: false, showOutput: true },
    });
    const ids = api.visibleRows(snapshot, vscodeEnv).map((row: { id: string }) => row.id);
    expect(ids).toEqual(expect.arrayContaining([
      "showThinking", "expandCommandOutputs", "showTurnDiffSummary", "expandDiffCard", "showTurnDuration", "steerByDefault",
      "soundNotifications", "processingSound", "inputNeededSound",
      "readRepliesAloud", "summarizeRepliesAloud",
      "openProjectConfig", "showLogs",
      "openVsCodeSettings", "moveView",
    ]));
  });

  it("carries the routines frame through chat.js into the Routines page", () => {
    // The whole point of going through chat.js: settings.js is a VIEW over a
    // snapshot that chat.js builds, and `settingsSnapshot()` is a hand-written
    // field list. A message can be handled, stored on `state`, and still never
    // reach the page — which is exactly what happened. Mounting settings.js
    // directly with a hand-built snapshot cannot see that gap, so this test
    // takes the same route the product does.
    const h = bootWebview();
    seedChat(h);
    openSettings(h);
    clickSettingsNav(h, "Routines");
    expect(h.posted).toContainEqual({ type: "listRoutines" });

    dispatch(h.window, {
      type: "routines",
      entries: [],
      projects: [{ cwd: "/w", label: "workspace" }],
      models: [
        { provider: "grok", model: "", label: "Grok default" },
        { provider: "claude", model: "claude-opus-5", label: "Claude Opus 5" },
      ],
    });

    const overlay = h.doc.getElementById("settings-overlay")!;
    expect(overlay.textContent).toContain("No routines yet");
    click(h.window, overlay.querySelector(".settings-routine-new")!);

    const projects = [...overlay.querySelectorAll('[data-field="cwd"] option')].map((o) => o.textContent);
    expect(projects).toEqual(["workspace"]);
    const models = [...overlay.querySelectorAll('[data-field="model"] option')].map((o) => o.textContent);
    expect(models).toEqual(["Grok default", "Claude Opus 5"]);
    // A provider with no cached model list still offers its default, so an
    // empty picker can only mean no provider at all — never "no model".
    expect(overlay.textContent).not.toContain("No model is connected");
  });

  it("keeps the scroll position when a host frame repaints the page", () => {
    // Every repaint rebuilds the whole surface. Clicking Connect makes the host
    // answer with a fresh mcpConnectors frame, and without this the row the
    // user just clicked jumps off the top of the screen.
    const h = bootWebview();
    seedChat(h, { capabilities: { mcpSettings: true } });
    openSettings(h);
    clickSettingsNav(h, "Connectors");
    const body = h.doc.querySelector("#settings-overlay .settings-body") as HTMLElement;
    expect(body).toBeTruthy();
    Object.defineProperty(body, "scrollTop", { value: 420, writable: true, configurable: true });

    dispatch(h.window, { type: "mcpConnectors", connectors: [] });
    const after = h.doc.querySelector("#settings-overlay .settings-body") as HTMLElement;
    expect(after.scrollTop).toBe(420);
  });

  it("shows a quota refusal on the Routines page, not only in the transcript", () => {
    // A quota-refused save never reaches the host, so the host never answers.
    // The relay bounces a plain `error`, which renders in the transcript —
    // behind the settings overlay. At the paywall that made Create look like it
    // did nothing, which is the worst possible moment to be silent.
    const h = bootWebview();
    seedChat(h);
    openSettings(h);
    clickSettingsNav(h, "Routines");
    dispatch(h.window, { type: "routines", entries: [], projects: [{ cwd: "/w", label: "w" }], models: [{ provider: "grok", model: "", label: "Grok default" }] });

    const overlay = h.doc.getElementById("settings-overlay")!;
    click(h.window, overlay.querySelector(".settings-routine-new")!);
    click(h.window, overlay.querySelector(".settings-routine-save")!);

    dispatch(h.window, { type: "error", text: "Free plan limit reached (100 messages this week). Resets in 3d." });

    expect(overlay.textContent).toContain("Free plan limit reached");
    // And the form stays put, so the typed prompt is not lost.
    expect(overlay.querySelector(".settings-routine.is-new")).toBeTruthy();
  });

  it("labels a key connector's docs link from its own URL", () => {
    // This line was hardcoded to "github.com/settings/personal-access-tokens"
    // under EVERY key connector, so Zapier told its users to go to GitHub.
    const api = loadSettings();
    expect(api.keyDocsLabel("https://mcp.zapier.com/")).toBe("mcp.zapier.com");
    expect(api.keyDocsLabel("https://github.com/settings/personal-access-tokens"))
      .toBe("github.com/settings/personal-access-tokens");
    expect(api.keyDocsLabel("http://example.test/a/b/")).toBe("example.test/a/b");
    expect(api.keyDocsLabel("")).toBe("");
  });

  it("says no PROVIDER is connected when the model list is empty", () => {
    const h = bootWebview();
    seedChat(h);
    openSettings(h);
    clickSettingsNav(h, "Routines");
    dispatch(h.window, { type: "routines", entries: [], projects: [], models: [] });
    const overlay = h.doc.getElementById("settings-overlay")!;
    click(h.window, overlay.querySelector(".settings-routine-new")!);
    expect(overlay.textContent).toContain("No provider connected");
  });

  it("loads a read-only Grok inventory on the Connectors page and marks managed servers", () => {
    const h = bootWebview();
    seedChat(h, { capabilities: { mcpSettings: true } });
    openSettings(h);
    clickSettingsNav(h, "Connectors");
    expect(h.posted).toContainEqual({ type: "listMcpServers" });
    dispatch(h.window, {
      type: "mcpServers",
      servers: [
        { name: "managed_gateway:canva", displayName: "Canva", managed: true, enabled: true, status: "ready", toolCount: 32, scopeName: "Grok CLI" },
        { name: "linear", enabled: false, status: "ready", toolCount: 0, source: "local", configFile: "config.toml" },
      ],
      warning: "This list is read-only. Connector enable/disable is machine-global and is not controlled here.",
    });
    const overlay = h.doc.getElementById("settings-overlay")!;
    expect(overlay.textContent).toContain("On this computer");
    expect(overlay.textContent).toContain("Grok.com connectors");
    expect(overlay.textContent).toContain("Local Grok connectors");
    expect(overlay.textContent).toContain("Canva");
    expect(overlay.textContent).toContain("Grok CLI");
    expect(overlay.textContent).not.toContain("grok.com managed");
    expect(overlay.textContent).toContain("32 tools");
    expect(overlay.textContent).toContain("Disabled · ready · 0 tools");
    const lists = overlay.querySelectorAll('[data-id="mcpCatalog"] .settings-mcp-list');
    const localStatus = lists[1]?.querySelector(".settings-mcp-status");
    expect(localStatus?.classList.contains("is-ready")).toBe(false);
    expect(overlay.textContent).toMatch(/follow your Grok account/);
    expect(overlay.textContent).toMatch(/Grok config files/);
    expect(overlay.querySelector(".settings-switch")).toBeNull();
    expect(h.posted).not.toContainEqual(expect.objectContaining({ type: "setMcpServerEnabled" }));
    const grokLink = overlay.querySelector(".settings-mcp-web") as HTMLButtonElement;
    expect(grokLink).toBeTruthy();
    expect(grokLink.textContent).toContain("Open");
    expect(grokLink.innerHTML).toContain("M15 3h6v6");
    h.posted.length = 0;
    click(h.window, grokLink);
    expect(h.posted).toContainEqual({ type: "openUrl", url: "https://grok.com/connectors" });
    const fileOpen = overlay.querySelector(".settings-mcp-open") as HTMLButtonElement;
    expect(fileOpen).toBeTruthy();
    expect(fileOpen.textContent).toContain("Open");
    expect(fileOpen.querySelector("img")).toBeNull();
    expect(fileOpen.querySelector("svg")).toBeTruthy();
    expect(fileOpen.innerHTML).toContain("M12.22 2h-.44");
    expect(fileOpen.closest(".settings-group-row")).toBeTruthy();
    expect(overlay.querySelectorAll(".settings-mcp-list .settings-mcp-open")).toHaveLength(0);
    click(h.window, fileOpen);
    expect(h.posted).toContainEqual({ type: "openGlobalConfig" });
  });

  it("marks an enabled local server ready when its inventory omits health status", () => {
    const h = bootWebview();
    seedChat(h, { capabilities: { mcpSettings: true } });
    openSettings(h);
    clickSettingsNav(h, "Connectors");
    dispatch(h.window, {
      type: "mcpServers",
      servers: [{
        name: "chrome-devtools",
        source: "local",
        enabled: true,
        command: "npx",
        args: ["chrome-devtools-mcp@latest"],
      }],
      warning: "This list is read-only.",
    });
    const row = h.doc.querySelector('[data-id="mcpCatalog"] .settings-mcp-list .settings-mcp-server')!;
    expect(row.querySelector(".settings-mcp-status")?.classList.contains("is-ready")).toBe(true);
    expect(row.textContent).not.toContain("Disabled");
    expect(row.textContent).toContain("npx chrome-devtools-mcp@latest");
  });

  it("shows Local Open in the section header even when the section is empty", () => {
    const h = bootWebview();
    seedChat(h, { capabilities: { mcpSettings: true } });
    openSettings(h);
    clickSettingsNav(h, "Connectors");
    dispatch(h.window, {
      type: "mcpServers",
      servers: [],
      warning: "This list is read-only.",
    });
    const overlay = h.doc.getElementById("settings-overlay")!;
    expect(overlay.textContent).toContain("Local Grok connectors");
    expect(overlay.textContent).toContain("No local Grok connectors reported.");
    const localHeads = [...overlay.querySelectorAll(".settings-group-row")]
      .filter((row) => (row.textContent || "").includes("Local Grok connectors"));
    expect(localHeads).toHaveLength(1);
    const fileOpen = localHeads[0]!.querySelector(".settings-mcp-open") as HTMLButtonElement;
    expect(fileOpen).toBeTruthy();
    expect(fileOpen.textContent).toContain("Open");
    h.posted.length = 0;
    click(h.window, fileOpen);
    expect(h.posted).toContainEqual({ type: "openGlobalConfig" });
  });

  it("puts a managed row in grok.com with scopeName and a user-level row in local, never a project row", () => {
    const h = bootWebview();
    seedChat(h, { capabilities: { mcpSettings: true } });
    openSettings(h);
    clickSettingsNav(h, "Connectors");
    dispatch(h.window, {
      type: "mcpServers",
      servers: [
        { name: "notes", displayName: "Notes", source: "local", configFile: "config.toml", enabled: true, status: "ready" },
        { name: "managed_gateway:linear", displayName: "Linear", source: "managed", scopeName: "Grok CLI", enabled: true, status: "ready" },
      ],
      warning: "This list is read-only.",
    });
    const overlay = h.doc.getElementById("settings-overlay")!;
    expect(overlay.textContent).not.toContain("User on: Mac (macOS)");
    expect(overlay.textContent).not.toMatch(/\btag\b/i);
    expect(overlay.querySelector(".settings-mcp-badge")).toBeNull();
    expect(overlay.textContent).toContain("Grok CLI");
    expect(overlay.textContent).toContain("Notes");
    expect(overlay.textContent).toContain("Linear");
    expect(overlay.textContent).not.toMatch(/Project:/);
    expect(overlay.textContent).not.toContain("Docs");
    const lists = [...overlay.querySelectorAll(".settings-mcp-list")];
    expect(lists).toHaveLength(2);
    expect(lists[0]!.textContent).toContain("Linear");
    expect(lists[0]!.textContent).toContain("Grok CLI");
    expect(lists[0]!.textContent).not.toContain("Notes");
    expect(lists[1]!.textContent).toContain("Notes");
    expect(lists[1]!.textContent).not.toContain("Linear");
  });

  it("connects and disconnects host-owned connectors from Settings", () => {
    const h = bootWebview();
    seedChat(h, { capabilities: { mcpSettings: true } });
    dispatch(h.window, {
      type: "mcpConnectors",
      connectors: [
        { id: "linear", name: "Linear", description: "Issues.", endpoint: "https://mcp.linear.app/mcp", connected: false, status: "idle" },
        { id: "canva", name: "Canva", description: "Designs.", endpoint: "https://mcp.canva.com/mcp", connected: true, status: "idle" },
      ],
    });
    openSettings(h);
    clickSettingsNav(h, "Connectors");
    const overlay = h.doc.getElementById("settings-overlay")!;
    expect(overlay.textContent).toContain("Linear");
    expect(overlay.textContent).toContain("Canva");
    h.posted.length = 0;
    const connect = [...overlay.querySelectorAll(".settings-connector-action")]
      .find((btn) => (btn as HTMLElement).dataset.id === "linear") as HTMLButtonElement;
    expect(connect.textContent).toBe("Connect");
    click(h.window, connect);
    expect(h.posted).toContainEqual({ type: "connectMcpConnector", id: "linear" });
    const disconnect = [...overlay.querySelectorAll(".settings-connector-action")]
      .find((btn) => (btn as HTMLElement).dataset.id === "canva") as HTMLButtonElement;
    expect(disconnect.textContent).toBe("Disconnect");
    click(h.window, disconnect);
    expect(h.posted).toContainEqual({ type: "disconnectMcpConnector", id: "canva" });
  });

  it("GitHub Connect opens a paste field instead of posting immediately", () => {
    const h = bootWebview();
    seedChat(h, { capabilities: { mcpSettings: true } });
    const planted = "ghp_TESTSECRET_do_not_store";
    dispatch(h.window, {
      type: "mcpConnectors",
      connectors: [
        {
          id: "github",
          name: "GitHub",
          description: "Repos.",
          endpoint: "https://api.githubcopilot.com/mcp/",
          connected: false,
          status: "idle",
          auth: "key",
          keySet: false,
          keyHint: "Paste a GitHub personal access token. Fine-grained tokens are recommended; classic tokens also work.",
          keyDocsUrl: "https://github.com/settings/personal-access-tokens",
        },
      ],
    });
    openSettings(h);
    clickSettingsNav(h, "Connectors");
    const overlay = h.doc.getElementById("settings-overlay")!;
    expect(overlay.textContent).toMatch(/fine-grained/i);
    expect(overlay.querySelector(".settings-connector-key-input")).toBeNull();
    h.posted.length = 0;
    const connect = [...overlay.querySelectorAll(".settings-connector-action")]
      .find((btn) => (btn as HTMLElement).dataset.id === "github") as HTMLButtonElement;
    expect(connect.textContent).toBe("Connect");
    click(h.window, connect);
    expect(h.posted).toEqual([]);
    const input = overlay.querySelector(".settings-connector-key-input") as HTMLInputElement;
    expect(input).toBeTruthy();
    expect(input.type).toBe("password");
    input.value = planted;
    input.dispatchEvent(new h.window.Event("input", { bubbles: true }));
    const box = overlay.querySelector(".settings-connector-readonly-input") as HTMLInputElement;
    box.checked = true;
    box.dispatchEvent(new h.window.Event("change", { bubbles: true }));
    click(h.window, overlay.querySelector(".settings-connector-key-submit") as HTMLButtonElement);
    expect(h.posted).toContainEqual({
      type: "connectMcpConnector",
      id: "github",
      key: planted,
      readOnly: true,
    });
    expect((overlay.querySelector(".settings-connector-key-input") as HTMLInputElement | null)?.value || "").toBe("");
    expect(overlay.textContent).not.toContain(planted);
  });

  it("a connected GitHub row without a key on this host stays connected and offers a paste", () => {
    const h = bootWebview();
    seedChat(h, { capabilities: { mcpSettings: true } });
    const planted = "ghp_TESTSECRET_do_not_store";
    dispatch(h.window, {
      type: "mcpConnectors",
      connectors: [
        {
          id: "github",
          name: "GitHub",
          description: "Repos.",
          endpoint: "https://api.githubcopilot.com/mcp/",
          connected: true,
          status: "idle",
          auth: "key",
          keySet: false,
          keyHint: "Paste a GitHub personal access token.",
          keyDocsUrl: "https://github.com/settings/personal-access-tokens",
        },
      ],
    });
    openSettings(h);
    clickSettingsNav(h, "Connectors");
    const overlay = h.doc.getElementById("settings-overlay")!;
    expect(overlay.querySelector('[data-id="connector-github"]')!.classList.contains("is-connected")).toBe(true);
    expect(overlay.textContent).toMatch(/no key on this machine/i);
    expect(overlay.textContent).not.toContain("Key is set");
    expect(overlay.textContent).not.toContain(planted);
    expect(overlay.querySelector(".settings-connector-key-input")).toBeNull();
    expect(overlay.querySelector(".settings-connector-readonly-live")).toBeNull();
    const disconnect = [...overlay.querySelectorAll(".settings-connector-action")]
      .find((btn) => (btn as HTMLElement).dataset.id === "github") as HTMLButtonElement;
    expect(disconnect.textContent).toBe("Disconnect");
    const paste = overlay.querySelector(".settings-connector-key-open") as HTMLButtonElement;
    expect(paste.textContent).toBe("Paste token");
    h.posted.length = 0;
    click(h.window, disconnect);
    expect(h.posted).toContainEqual({ type: "disconnectMcpConnector", id: "github" });
    click(h.window, paste);
    expect(h.posted).toEqual([{ type: "disconnectMcpConnector", id: "github" }]);
    const input = overlay.querySelector(".settings-connector-key-input") as HTMLInputElement;
    expect(input).toBeTruthy();
    expect(input.value).toBe("");
    input.value = planted;
    input.dispatchEvent(new h.window.Event("input", { bubbles: true }));
    click(h.window, overlay.querySelector(".settings-connector-key-submit") as HTMLButtonElement);
    expect(h.posted).toContainEqual({
      type: "connectMcpConnector",
      id: "github",
      key: planted,
      readOnly: false,
    });
    expect((overlay.querySelector(".settings-connector-key-input") as HTMLInputElement | null)?.value || "").toBe("");
    expect(overlay.textContent).not.toContain(planted);
  });

  it("a connected GitHub row shows that a key is set and never renders it", () => {
    const h = bootWebview();
    seedChat(h, { capabilities: { mcpSettings: true } });
    const planted = "ghp_TESTSECRET_do_not_store";
    dispatch(h.window, {
      type: "mcpConnectors",
      connectors: [
        {
          id: "github",
          name: "GitHub",
          description: "Repos.",
          endpoint: "https://api.githubcopilot.com/mcp/",
          connected: true,
          status: "idle",
          auth: "key",
          keySet: true,
          keyHint: "Paste a GitHub personal access token.",
          readOnly: false,
        },
      ],
    });
    openSettings(h);
    clickSettingsNav(h, "Connectors");
    const overlay = h.doc.getElementById("settings-overlay")!;
    expect(overlay.textContent).toContain("Key is set");
    expect(overlay.textContent).not.toContain(planted);
    expect(overlay.querySelector(".settings-connector-key-input")).toBeNull();
    const disconnect = [...overlay.querySelectorAll(".settings-connector-action")]
      .find((btn) => (btn as HTMLElement).dataset.id === "github") as HTMLButtonElement;
    expect(disconnect.textContent).toBe("Disconnect");
    h.posted.length = 0;
    click(h.window, disconnect);
    expect(h.posted).toContainEqual({ type: "disconnectMcpConnector", id: "github" });
    const replace = overlay.querySelector(".settings-connector-key-open") as HTMLButtonElement;
    expect(replace.textContent).toBe("Replace");
    click(h.window, replace);
    expect(overlay.querySelector(".settings-connector-key-input")).toBeTruthy();
    expect((overlay.querySelector(".settings-connector-key-input") as HTMLInputElement).value).toBe("");
  });

  it("an older host without the capability offers no remote key controls", () => {
    const h = bootWebview({ remote: true });
    seedChat(h, { capabilities: { mcpSettings: true } });
    dispatch(h.window, {
      type: "mcpConnectors",
      connectors: [
        {
          id: "github",
          name: "GitHub",
          description: "Repos.",
          endpoint: "https://api.githubcopilot.com/mcp/",
          connected: true,
          status: "idle",
          auth: "key",
          keySet: true,
        },
      ],
    });
    openSettings(h);
    clickSettingsNav(h, "Connectors");
    const overlay = h.doc.getElementById("settings-overlay")!;
    expect(overlay.querySelector(".settings-connector-action")).toBeNull();
    expect(overlay.querySelector(".settings-connector-key-input")).toBeNull();
    expect(overlay.querySelector(".settings-connector-key-open")).toBeNull();
    expect(overlay.querySelector(".settings-connector-readonly-input")).toBeNull();
    expect(overlay.textContent).toContain("Connected");
    expect(h.posted).not.toContainEqual(expect.objectContaining({ type: "connectMcpConnector" }));
    expect(h.posted).not.toContainEqual(expect.objectContaining({ type: "disconnectMcpConnector" }));
  });

  it.each([false, true])("uses 4.17.33 connector copy and keeps its controls (remote=%s)", remote => {
    const h = bootWebview({ remote });
    seedChat(h, { extVersion: "4.17.33", capabilities: { mcpSettings: true } });
    const providers = ["grok", "codex", "claude", "agy", "muse"].map(id => ({ id, connected: true }));
    dispatch(h.window, { type: "providerState", providers });
    dispatch(h.window, { type: "mcpConnectors", remoteConnect: true, connectors: [
      { id: "linear", name: "Linear", description: "Issues.", auth: "oauth", connected: false, status: "idle" },
    ] });
    openSettings(h);
    clickSettingsNav(h, "Connectors");
    const catalog = () => h.doc.querySelector('#settings-overlay [data-id="connectorsCatalog"]')!;
    const copy = () => catalog().querySelector(".settings-mcp-warning")?.textContent;
    const legacy = remote
      ? "These apps are available to Grok, Codex, and Claude on the machine running this workspace. Sign-in opens in this browser; GitHub takes a token you paste here. The credentials are saved on that machine, not on this one."
      : "These apps are available to Grok, Codex, and Claude. Most open a browser to sign in; GitHub takes a token you paste here. Credentials stay on this machine.";
    expect(copy()).toBe(legacy);
    click(h.window, catalog().querySelector(".settings-connector-action")!);
    expect(h.posted).toContainEqual({ type: "connectMcpConnector", id: "linear" });
    dispatch(h.window, { type: "providerState", providers: providers.map(p => p.id === "agy" ? { ...p, clientMcp: true } : p) });
    expect(copy()).toContain("Grok, Codex, Claude, and Antigravity");
    expect(copy()).not.toContain("Muse Code");
    dispatch(h.window, { type: "providerState", providers: providers.map(p => p.id === "agy" || p.id === "muse" ? { ...p, clientMcp: true } : p) });
    expect(copy()).toContain("Grok, Codex, Claude, Antigravity, and Muse Code");
    expect(copy()).toContain("Muse Code requires workspace trust, which is on by default.");
    dispatch(h.window, { type: "providerState", providers });
    expect(copy()).toBe(legacy);
  });

  it.each([false, true])("an unavailable key connector can retry with an empty token field (remote=%s)", (remote) => {
    const h = bootWebview({ remote });
    seedChat(h, { capabilities: { mcpSettings: true } });
    const connectors = connectorViews({ github: { endpoint: "https://key.example/mcp", readOnly: true } }, {
      unavailable: new Set(["github"]), keySet: new Set(["github"]),
    }).filter((c) => c.id === "github");
    dispatch(h.window, { type: "mcpConnectors", remoteConnect: true, connectors });
    openSettings(h);
    clickSettingsNav(h, "Connectors");
    const overlay = h.doc.getElementById("settings-overlay")!;
    expect(overlay.textContent).toContain(CONNECTOR_UNAVAILABLE_MESSAGE);
    expect(overlay.textContent).toContain("Leave the token field empty");
    expect(overlay.querySelector(".settings-mcp-status.is-ready")).toBeNull();
    click(h.window, overlay.querySelector(".settings-connector-action")!);
    expect((overlay.querySelector(".settings-connector-key-input") as HTMLInputElement).value).toBe("");
    click(h.window, overlay.querySelector(".settings-connector-key-submit")!);
    expect(h.posted).toContainEqual({ type: "connectMcpConnector", id: "github", key: "", readOnly: true });
  });

  it("a remote saved-OAuth retry closes the unused sign-in placeholder", () => {
    const h = bootWebview({ remote: true });
    seedChat(h, { capabilities: { mcpSettings: true } });
    const store = { notion: { endpoint: "https://mcp.example/mcp" } };
    const rows = (opts = {}) => connectorViews(store, opts).filter((c) => c.id === "notion");
    const message = { type: "mcpConnectors", remoteConnect: true, connectors: rows({ unavailable: new Set(["notion"]) }) };
    dispatch(h.window, message);
    openSettings(h);
    clickSettingsNav(h, "Connectors");
    const overlay = h.doc.getElementById("settings-overlay")!;
    const tab = { opener: {}, document: { title: "", body: { textContent: "" } }, location: { replace: vi.fn() }, close: vi.fn() };
    h.window.open = vi.fn().mockReturnValue(tab);
    click(h.window, overlay.querySelector(".settings-connector-action")!);
    expect(h.posted).toContainEqual({ type: "connectMcpConnector", id: "notion" });
    // The host first sends the still-unavailable row, then starts the probe.
    dispatch(h.window, message);
    dispatch(h.window, { ...message, connectors: rows({ unavailable: new Set(["notion"]), connectingId: "notion" }) });
    dispatch(h.window, { ...message, connectors: rows() });
    expect(tab.close).toHaveBeenCalledOnce();
    expect(tab.location.replace).not.toHaveBeenCalled();
    expect(overlay.querySelector(".settings-connector-action")?.textContent).toBe("Disconnect");
  });

  it("a capable remote writes and replaces a key without ever reading one back", () => {
    const h = bootWebview({ remote: true });
    seedChat(h, { capabilities: { mcpSettings: true } });
    const row = { id: "github", name: "GitHub", description: "Repos.", auth: "key", status: "idle", connected: false };
    dispatch(h.window, { type: "mcpConnectors", remoteConnect: true, connectors: [row] });
    openSettings(h);
    clickSettingsNav(h, "Connectors");
    const overlay = h.doc.getElementById("settings-overlay")!;
    click(h.window, overlay.querySelector(".settings-connector-action")!);
    const input = overlay.querySelector(".settings-connector-key-input") as HTMLInputElement;
    expect(input.type).toBe("password");
    expect(input.value).toBe("");
    input.value = "ghp_remote_write_only";
    click(h.window, overlay.querySelector(".settings-connector-key-submit")!);
    expect(h.posted).toContainEqual({ type: "connectMcpConnector", id: "github", key: "ghp_remote_write_only", readOnly: false });
    expect(input.value).toBe("");
    dispatch(h.window, { type: "mcpConnectors", remoteConnect: true, connectors: [{ ...row, connected: true, keySet: true }] });
    expect((overlay.querySelector(".settings-connector-action") as HTMLElement).title)
      .toContain("Tools in already running sessions remain available");
    click(h.window, overlay.querySelector(".settings-connector-key-open")!);
    expect((overlay.querySelector(".settings-connector-key-input") as HTMLInputElement).value).toBe("");
    click(h.window, overlay.querySelector(".settings-connector-key-cancel")!);
    click(h.window, overlay.querySelector(".settings-connector-action")!);
    expect(h.posted).toContainEqual({ type: "disconnectMcpConnector", id: "github" });
    expect(overlay.innerHTML).not.toContain("ghp_remote_write_only");
  });

  it.each([false, true])("a remote Connect tap opens consent automatically with a link fallback (popup blocked=%s)", (blocked) => {
    const h = bootWebview({ remote: true });
    seedChat(h, { capabilities: { mcpSettings: true } });
    const row = { id: "notion", name: "Notion", description: "Pages.", auth: "oauth", status: "idle", connected: false };
    dispatch(h.window, { type: "mcpConnectors", remoteConnect: true, connectors: [row] });
    openSettings(h);
    clickSettingsNav(h, "Connectors");
    const overlay = h.doc.getElementById("settings-overlay")!;
    const tab = { opener: {}, document: { title: "", body: { textContent: "" } }, location: { replace: vi.fn() }, close: vi.fn() };
    const open = vi.fn().mockReturnValue(blocked ? null : tab);
    h.window.open = open;
    click(h.window, overlay.querySelector(".settings-connector-action")!);
    expect(h.posted).toContainEqual({ type: "connectMcpConnector", id: "notion" });
    expect(open).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledWith("", "_blank");
    const consent = { type: "mcpConnectorAuthorization", id: "notion", attemptId: "attempt-1", status: "waiting", url: "https://vendor.example/authorize?state=test" };
    dispatch(h.window, consent);
    if (!blocked) {
      expect(tab.opener).toBeNull();
      expect(tab.location.replace).toHaveBeenCalledOnce();
      expect(tab.location.replace).toHaveBeenCalledWith(consent.url);
    }
    dispatch(h.window, consent);
    expect(open).toHaveBeenCalledOnce();
    const link = overlay.querySelector(".settings-connector-oauth-link") as HTMLAnchorElement;
    expect(link.href).toBe(consent.url);
    expect(link.target).toBe("_blank");
    expect(link.rel).toContain("noopener");
    expect(link.className).toContain("is-primary");
    expect(overlay.textContent).toContain("Connection completes automatically");
    expect(overlay.querySelector(".settings-connector-oauth-input")).toBeNull();
    expect(overlay.querySelector(".settings-connector-oauth-submit")).toBeNull();
    expect(overlay.querySelector(".settings-connector-oauth-step")).toBeNull();
    dispatch(h.window, { ...consent, status: "finished", url: undefined });
    expect(overlay.querySelector(".settings-connector-oauth")).toBeNull();
    // Switching back to a host that lacks the field must drop the capability.
    dispatch(h.window, { type: "mcpConnectors", connectors: [row] });
    expect(overlay.querySelector(".settings-connector-action")).toBeNull();
  });

  it.each([false, true])("a fresh remote restores consent without starting it and can replace it (connected=%s)", (connected) => {
    const h = bootWebview({ remote: true });
    seedChat(h, { capabilities: { mcpSettings: true } });
    const row = { id: "notion", name: "Notion", description: "Pages.", auth: "oauth", status: "connecting", connected };
    const consent = { type: "mcpConnectorAuthorization", id: "notion", attemptId: "live-attempt", status: "waiting", url: "https://vendor.example/authorize?state=live" };
    dispatch(h.window, { type: "mcpConnectors", remoteConnect: true, connectors: [row] });
    dispatch(h.window, consent);
    openSettings(h);
    clickSettingsNav(h, "Connectors");
    const overlay = h.doc.getElementById("settings-overlay")!;
    expect(h.posted).not.toContainEqual({ type: "connectMcpConnector", id: "notion" });
    expect(overlay.querySelector(".settings-connector-oauth-step")).toBeNull();
    expect((overlay.querySelector(".settings-connector-oauth-link") as HTMLAnchorElement).href).toBe(consent.url);
    const restart = overlay.querySelector(".settings-connector-action") as HTMLButtonElement;
    expect(restart.textContent).toBe("Connecting…");
    expect(restart.disabled).toBe(true);
    click(h.window, restart);
    expect(h.posted).not.toContainEqual({ type: "connectMcpConnector", id: "notion" });
    expect(h.posted).not.toContainEqual({ type: "disconnectMcpConnector", id: "notion" });
    dispatch(h.window, { ...consent, attemptId: "new-attempt", url: "https://vendor.example/authorize?state=new" });
    dispatch(h.window, { ...consent, status: "finished", error: "This sign-in expired or was replaced." });
    expect((overlay.querySelector(".settings-connector-oauth-link") as HTMLAnchorElement).href).toContain("state=new");
    expect(overlay.textContent).not.toContain("expired or was replaced");
  });

  it("a remote sees a connected GitHub row without a desk key as connected, with no paste", () => {
    const h = bootWebview({ remote: true });
    seedChat(h, { capabilities: { mcpSettings: true } });
    const planted = "ghp_TESTSECRET_do_not_store";
    dispatch(h.window, {
      type: "mcpConnectors",
      connectors: [
        {
          id: "github",
          name: "GitHub",
          description: "Repos.",
          endpoint: "https://api.githubcopilot.com/mcp/",
          connected: true,
          status: "idle",
          auth: "key",
          keySet: false,
        },
      ],
    });
    openSettings(h);
    clickSettingsNav(h, "Connectors");
    const overlay = h.doc.getElementById("settings-overlay")!;
    expect(overlay.querySelector('[data-id="connector-github"]')!.classList.contains("is-connected")).toBe(true);
    expect(overlay.textContent).toContain("Connected");
    expect(overlay.textContent).toMatch(/no key on the desk/i);
    expect(overlay.textContent).not.toContain(planted);
    expect(overlay.querySelector(".settings-connector-action")).toBeNull();
    expect(overlay.querySelector(".settings-connector-key-input")).toBeNull();
    expect(overlay.querySelector(".settings-connector-key-open")).toBeNull();
    expect(overlay.querySelector(".settings-connector-readonly-input")).toBeNull();
    expect(h.posted).not.toContainEqual(expect.objectContaining({ type: "connectMcpConnector" }));
    expect(h.posted).not.toContainEqual(expect.objectContaining({ type: "disconnectMcpConnector" }));
  });

  it("shows connectors read-only on a remote and never posts connect", () => {
    const h = bootWebview({ remote: true });
    seedChat(h, { capabilities: { mcpSettings: true } });
    dispatch(h.window, {
      type: "mcpConnectors",
      connectors: [
        { id: "linear", name: "Linear", description: "Issues.", endpoint: "https://mcp.linear.app/mcp", connected: true, status: "idle" },
      ],
    });
    openSettings(h);
    const nav = settingsNav(h).map((el) => (el.textContent || "").trim());
    expect(nav).toContain("Connectors");
    expect(nav).not.toContain("MCP servers");
    clickSettingsNav(h, "Connectors");
    dispatch(h.window, {
      type: "mcpServers",
      servers: [
        { name: "notes", displayName: "Notes", source: "local", configFile: "config.toml", enabled: true, status: "ready" },
      ],
      warning: "This list is read-only.",
    });
    const overlay = h.doc.getElementById("settings-overlay")!;
    expect(overlay.textContent).toContain("Linear");
    expect(overlay.textContent).toContain("Notes");
    expect(overlay.textContent).toMatch(/machine running this workspace/);
    expect(overlay.querySelector(".settings-connector-action")).toBeNull();
    expect(overlay.textContent).toContain("Connected");
    expect(overlay.textContent).toContain("On the workspace machine");
    expect(overlay.textContent).toContain("Grok.com connectors");
    expect(overlay.textContent).toContain("Local Grok connectors");
    expect(overlay.textContent).toMatch(/managed on the host machine only/);
    expect(overlay.querySelector(".settings-mcp-open")).toBeNull();
    expect(overlay.querySelector('[data-id="mcpCatalog"]')).toBeTruthy();
    expect(overlay.querySelector(".settings-mcp-web")).toBeTruthy();
    expect(overlay.querySelector(".settings-refresh")).toBeTruthy();
    expect(h.posted).toContainEqual({ type: "listMcpServers" });
    expect(h.posted).not.toContainEqual(expect.objectContaining({ type: "connectMcpConnector" }));
    expect(h.posted).not.toContainEqual(expect.objectContaining({ type: "disconnectMcpConnector" }));
    expect(h.posted).not.toContainEqual(expect.objectContaining({ type: "openGlobalConfig" }));
  });

  it("renders On this computer connected first, each group alphabetical", () => {
    const h = bootWebview();
    seedChat(h, { capabilities: { mcpSettings: true } });
    dispatch(h.window, {
      type: "mcpConnectors",
      connectors: [
        { id: "stripe", name: "Stripe", description: "Pay.", endpoint: "https://mcp.stripe.com", connected: false, status: "idle" },
        { id: "linear", name: "Linear", description: "Issues.", endpoint: "https://mcp.linear.app/mcp", connected: true, status: "idle" },
        { id: "canva", name: "Canva", description: "Designs.", endpoint: "https://mcp.canva.com/mcp", connected: true, status: "idle" },
        { id: "atlassian", name: "Atlassian", description: "Jira.", endpoint: "https://mcp.atlassian.com/v1/mcp/authv2", connected: false, status: "idle" },
        { id: "calendly", name: "Calendly", description: "Meetings.", endpoint: "https://mcp.calendly.com", connected: false, status: "idle" },
        { id: "airtable", name: "Airtable", description: "Bases.", endpoint: "https://mcp.airtable.com/mcp", connected: false, status: "idle" },
      ],
    });
    openSettings(h);
    clickSettingsNav(h, "Connectors");
    const overlay = h.doc.getElementById("settings-overlay")!;
    const ids = [...overlay.querySelectorAll(".settings-connector")].map((row) => (row as HTMLElement).dataset.id);
    expect(ids).toEqual([
      "connector-canva",
      "connector-linear",
      "connector-airtable",
      "connector-atlassian",
      "connector-calendly",
      "connector-stripe",
    ]);
  });

  it("uses the lucide settings gear on Local Open and leaves Grok.com as an external link", () => {
    const h = bootWebview();
    seedChat(h, { capabilities: { mcpSettings: true } });
    openSettings(h);
    clickSettingsNav(h, "Connectors");
    const overlay = h.doc.getElementById("settings-overlay")!;
    const localHeads = [...overlay.querySelectorAll(".settings-group-row")]
      .filter((row) => (row.textContent || "").includes("Local Grok connectors"));
    const localOpen = localHeads[0]!.querySelector(".settings-mcp-open") as HTMLButtonElement;
    expect(localOpen.querySelector("img")).toBeNull();
    expect(localOpen.innerHTML).toContain("M12.22 2h-.44");
    const grokOpen = overlay.querySelector(".settings-mcp-web") as HTMLButtonElement;
    expect(grokOpen.innerHTML).toContain("M15 3h6v6");
    expect(grokOpen.innerHTML).not.toContain("M12.22 2h-.44");
  });

  it("leaves a connector row with no logo looking like a normal row", () => {
    const h = bootWebview({
      beforeScripts(window) {
        const script = window.document.createElement("script");
        script.src = "https://localhost/media/settings.js";
        window.document.head.appendChild(script);
      },
    });
    seedChat(h, { capabilities: { mcpSettings: true } });
    dispatch(h.window, {
      type: "mcpConnectors",
      connectors: [
        { id: "custom-tool", name: "Custom tool", description: "Not a vendor.", endpoint: "https://example.test/mcp", connected: false, status: "idle" },
      ],
    });
    openSettings(h);
    clickSettingsNav(h, "Connectors");
    const overlay = h.doc.getElementById("settings-overlay")!;
    const row = overlay.querySelector('[data-id="connector-custom-tool"]') as HTMLElement;
    expect(row).toBeTruthy();
    expect(row.textContent).toContain("Custom tool");
    expect(row.querySelector(".settings-connector-logo")).toBeNull();
    expect(row.querySelector("img")).toBeNull();
    expect(row.querySelector(".settings-row-title")!.classList.contains("has-logo")).toBe(false);
  });

  it("renders a connector with no vendor mark without a blank logo slot", () => {
    const h = bootWebview({
      beforeScripts(window) {
        const script = window.document.createElement("script");
        script.src = "https://localhost/media/settings.js";
        window.document.head.appendChild(script);
      },
    });
    seedChat(h, { capabilities: { mcpSettings: true } });
    dispatch(h.window, {
      type: "mcpConnectors",
      connectors: [
        // Every shipped catalog id now has a mark, so the no-mark path needs a
        // synthetic row. It is the fallback that matters, not the vendor.
        { id: "nomark", name: "No Mark", description: "Has no vendor logo.", endpoint: "https://example.invalid/mcp", connected: false, status: "idle" },
        { id: "linear", name: "Linear", description: "Issues.", endpoint: "https://mcp.linear.app/mcp", connected: true, status: "idle" },
      ],
    });
    openSettings(h);
    clickSettingsNav(h, "Connectors");
    const overlay = h.doc.getElementById("settings-overlay")!;
    for (const id of ["nomark"]) {
      const row = overlay.querySelector(`[data-id="connector-${id}"]`) as HTMLElement;
      expect(row).toBeTruthy();
      expect(row.querySelector(".settings-connector-logo")).toBeNull();
      expect(row.querySelector("img")).toBeNull();
      expect(row.querySelector(".settings-row-title")!.classList.contains("has-logo")).toBe(false);
    }
    expect(overlay.querySelector('[data-id="connector-linear"] .settings-connector-logo')).toBeTruthy();
  });

  it("drops a failed vendor mark instead of leaving an empty chip", () => {
    const h = bootWebview({
      beforeScripts(window) {
        const script = window.document.createElement("script");
        script.src = "https://localhost/media/settings.js";
        window.document.head.appendChild(script);
      },
    });
    seedChat(h, { capabilities: { mcpSettings: true } });
    dispatch(h.window, {
      type: "mcpConnectors",
      connectors: [
        { id: "linear", name: "Linear", description: "Issues.", endpoint: "https://mcp.linear.app/mcp", connected: true, status: "idle" },
      ],
    });
    openSettings(h);
    clickSettingsNav(h, "Connectors");
    const overlay = h.doc.getElementById("settings-overlay")!;
    const row = overlay.querySelector('[data-id="connector-linear"]') as HTMLElement;
    const chip = row.querySelector(".settings-connector-logo") as HTMLElement;
    const img = chip.querySelector("img") as HTMLImageElement;
    expect(chip.classList.contains("is-ready")).toBe(false);
    expect(img.src).toContain("connector-logos/linear.webp");
    expect(img.alt).toBe("");
    img.dispatchEvent(new h.window.Event("load"));
    expect(chip.classList.contains("is-ready")).toBe(true);
    img.dispatchEvent(new h.window.Event("error"));
    expect(row.querySelector(".settings-connector-logo")).toBeNull();
    expect(row.querySelector("img")).toBeNull();
    expect(row.textContent).toContain("Linear");
    expect(row.querySelector(".settings-row-title")!.classList.contains("has-logo")).toBe(false);
  });

  it("does not put vendor marks on Grok.com or Local rows", () => {
    const h = bootWebview({
      beforeScripts(window) {
        const script = window.document.createElement("script");
        script.src = "https://localhost/media/settings.js";
        window.document.head.appendChild(script);
      },
    });
    seedChat(h, { capabilities: { mcpSettings: true } });
    dispatch(h.window, {
      type: "mcpConnectors",
      connectors: [
        { id: "linear", name: "Linear", description: "Issues.", endpoint: "https://mcp.linear.app/mcp", connected: true, status: "idle" },
      ],
    });
    openSettings(h);
    clickSettingsNav(h, "Connectors");
    dispatch(h.window, {
      type: "mcpServers",
      servers: [
        { name: "notes", displayName: "Notes", source: "local", configFile: "config.toml", enabled: true, status: "ready" },
        { name: "managed_gateway:linear", displayName: "Linear", source: "managed", scopeName: "Grok CLI", enabled: true, status: "ready" },
      ],
    });
    const overlay = h.doc.getElementById("settings-overlay")!;
    expect(overlay.querySelector('[data-id="connector-linear"] .settings-connector-logo')).toBeTruthy();
    const lists = [...overlay.querySelectorAll(".settings-mcp-list")];
    const grokList = lists.find((list) => list.textContent?.includes("Grok CLI"));
    const localList = lists.find((list) => list.textContent?.includes("Notes"));
    expect(grokList!.querySelector(".settings-connector-logo")).toBeNull();
    expect(localList!.querySelector(".settings-connector-logo")).toBeNull();
  });

  it("hides healthy provider rows in the gear and shows them when attention is needed", () => {
    const h = bootWebview({ beforeScripts: (w) => {
      const rail = w.document.createElement("aside"); rail.id = "projects-rail";
      rail.innerHTML = '<div id="rail-scroll"></div><div class="rail-foot"></div>';
      w.document.body.appendChild(rail);
    } });
    dispatch(h.window, { type: "repos", entries: [], selectedCwd: "/w", activeCwd: "/w" });
    seedChat(h);
    click(h.window, h.doc.getElementById("rail-gear-btn")!);
    expect(gearLabels(h).some((l) => /Grok/.test(l) && /Sign out/.test(l))).toBe(false);

    dispatch(h.window, {
      type: "providerState",
      providers: [
        { id: "grok", connected: false },
        { id: "codex", connected: false },
      ],
    });
    click(h.window, h.doc.getElementById("rail-gear-btn")!);
    click(h.window, h.doc.getElementById("rail-gear-btn")!);
    expect(gearLabels(h).join(" ")).toMatch(/Grok/);
    expect(gearLabels(h).join(" ")).toMatch(/Connect/);

    dispatch(h.window, {
      type: "providerState",
      providers: [
        { id: "grok", connected: true, needsLogin: true },
        { id: "codex", connected: true },
      ],
    });
    click(h.window, h.doc.getElementById("rail-gear-btn")!);
    click(h.window, h.doc.getElementById("rail-gear-btn")!);
    // Codex is healthy here, so SOMETHING can answer and the gear stops
    // carrying accounts entirely — Settings → Providers owns them (owner,
    // 2026-08-17). Previously a single lapsed account kept a half-broken
    // Accounts list in the quick menu even on a working setup.
    expect(gearLabels(h).join(" ")).not.toMatch(/Sign in again/);
    expect(gearLabels(h).some((l) => /^(Connect|Sign out)$/.test(l.trim()))).toBe(false);

    dispatch(h.window, {
      type: "providerState",
      providers: [
        { id: "grok", connected: true },
        { id: "codex", connected: true },
      ],
    });
    click(h.window, h.doc.getElementById("rail-gear-btn")!);
    click(h.window, h.doc.getElementById("rail-gear-btn")!);
    expect(gearLabels(h).some((l) => /Sign out/.test(l))).toBe(false);
  });

  it("edits the send phrase and dictionary terms from Voice", () => {
    const h = bootWebview();
    seedChat(h);
    dispatch(h.window, { type: "voiceConfigured", value: true, sendPhrase: "grok send", keyterms: ["useEffect"] });
    openSettings(h);
    clickSettingsNav(h, "Voice");
    h.posted.length = 0;
    const phrase = h.doc.querySelector('[data-id="voiceSendPhrase"] .settings-text') as HTMLInputElement;
    expect(phrase.value).toBe("grok send");
    phrase.value = "ok send";
    phrase.dispatchEvent(new h.window.Event("change", { bubbles: true }));
    expect(h.posted).toContainEqual({ type: "setVoiceSendPhrase", value: "ok send" });

    h.posted.length = 0;
    const tags = h.doc.querySelector('[data-id="voiceKeyterms"] .settings-tags-input') as HTMLInputElement;
    expect(h.doc.querySelector('[data-id="voiceKeyterms"]')!.textContent).toContain("useEffect");
    tags.value = "Get-ChildItem";
    tags.dispatchEvent(new h.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(h.posted).toContainEqual({
      type: "setVoiceKeyterms",
      value: ["useEffect", "Get-ChildItem"],
    });
  });

  it("shows a desktop telemetry toggle and a remote read-only row with the privacy copy", () => {
    const api = loadSettings();
    const snapshot = api.defaultSnapshot({ telemetryEnabled: true });
    const desk = api.visibleRows(snapshot, api.defaultEnv(fullEnv({ isDesktop: true }))).map((r) => r.id);
    expect(desk).toContain("telemetryDesktop");
    expect(desk).not.toContain("telemetryVsCode");
    expect(desk).not.toContain("telemetryRemote");
    const vscode = api.visibleRows(snapshot, api.defaultEnv(fullEnv({ isDesktop: false }))).map((r) => r.id);
    expect(vscode).toContain("telemetryVsCode");
    const remote = api.visibleRows(snapshot, api.defaultEnv(fullEnv({ isRemote: true }))).map((r) => r.id);
    expect(remote).toContain("telemetryRemote");
    expect(api.TELEMETRY_COPY).toContain("never prompts, code, file paths or names");
    expect(api.TELEMETRY_COPY).toContain("The IP address is discarded, never stored.");
  });

  it("orders General rows as purpose, text size, display, steer, stats, previous prompt, thumbs on every surface", () => {
    const api = loadSettings();
    const coding = api.defaultSnapshot({ appPurpose: "coding", turnDurationAvailable: true });
    const generalIds = (env: Record<string, unknown>) =>
      api.visibleRows(coding, api.defaultEnv(env))
        .filter((row) => row.category === "general")
        .map((row) => row.id);
    expect(generalIds(fullEnv({ isDesktop: true, isRemote: false }))).toEqual([
      "appPurpose", "chatFontScale", "showThinking", "expandCommandOutputs", "showTurnDiffSummary", "expandDiffCard", "showTurnDuration", "steerByDefault",
      "telemetryDesktop", "promptNav", "thumbsFeedback",
    ]);
    expect(generalIds(fullEnv({ isDesktop: false, isRemote: false, clientOwnsFontScale: false }))).toEqual([
      "appPurpose", "openChatFontScale", "showThinking", "expandCommandOutputs", "showTurnDiffSummary", "expandDiffCard", "showTurnDuration", "steerByDefault",
      "telemetryVsCode", "promptNav", "thumbsFeedback",
    ]);
    expect(generalIds(fullEnv({ isDesktop: true, isRemote: true, hostCaps: { remoteChatDetailSettings: true } }))).toEqual([
      "appPurpose", "chatFontScale", "showThinking", "expandCommandOutputs", "showTurnDiffSummary", "expandDiffCard", "showTurnDuration", "steerByDefault",
      "telemetryRemote", "promptNav", "thumbsFeedbackRemote",
    ]);
  });

  it("offers Thumbs feedback to SpaceXAI on the desk, default off, next to usage stats", () => {
    const api = loadSettings();
    const row = api.ROWS.find((r: { id: string }) => r.id === "thumbsFeedback") as {
      id: string;
      category: string;
      title: string;
      defaultValue: boolean;
      kind: string;
    };
    expect(row).toMatchObject({
      category: "general",
      title: "Thumbs feedback to SpaceXAI",
      defaultValue: false,
      kind: "toggle",
    });
    const ids = api.ROWS.filter((r: { category: string }) => r.category === "general").map((r: { id: string }) => r.id);
    expect(ids.indexOf("thumbsFeedback")).toBeGreaterThan(ids.indexOf("telemetryRemote"));
    const snapshot = api.defaultSnapshot();
    expect(snapshot.thumbsFeedback).toBe(false);
    expect(api.THUMBS_COPY).toContain("send a rating to SpaceXAI");
    for (const env of [
      api.defaultEnv(fullEnv({ isDesktop: true, isRemote: false })),
      api.defaultEnv(fullEnv({ isDesktop: false, isRemote: false })),
    ]) {
      const visible = api.visibleRows(snapshot, env).map((r) => r.id);
      expect(visible).toContain("thumbsFeedback");
      expect(visible).not.toContain("thumbsFeedbackRemote");
    }
  });

  it("shows thumbs as a read-only status on remote so a tap cannot lie about the host setting", () => {
    const api = loadSettings();
    const remoteRow = api.ROWS.find((r: { id: string }) => r.id === "thumbsFeedbackRemote") as {
      id: string;
      kind: string;
      message?: unknown;
      describe: (s: unknown) => string;
    };
    expect(remoteRow).toMatchObject({ kind: "status" });
    expect(remoteRow.message).toBeUndefined();
    const snapshot = api.defaultSnapshot({ thumbsFeedback: true });
    const env = api.defaultEnv(fullEnv({ isRemote: true }));
    const visible = api.visibleRows(snapshot, env).map((r) => r.id);
    expect(visible).toContain("thumbsFeedbackRemote");
    expect(visible).not.toContain("thumbsFeedback");
    expect(remoteRow.describe(snapshot)).toMatch(/^On\. /);
    expect(remoteRow.describe(snapshot)).toContain(api.THUMBS_COPY);
    expect(remoteRow.describe(api.defaultSnapshot({ thumbsFeedback: false }))).toMatch(/^Off\. /);

    const posted: unknown[] = [];
    const window = new Window({ url: "https://localhost/" });
    (window as unknown as { eval: (src: string) => void }).eval(settingsSrc);
    const grok = (window as unknown as { GrokSettings: ReturnType<typeof loadSettings> }).GrokSettings;
    const doc = window.document as unknown as Document;
    const root = doc.createElement("div");
    doc.body.appendChild(root);
    grok.mount(root, {
      snapshot,
      env,
      post: (msg: unknown) => posted.push(msg),
    });
    expect(root.querySelector('[data-id="thumbsFeedback"]')).toBeNull();
    const status = root.querySelector('[data-id="thumbsFeedbackRemote"]') as HTMLElement;
    expect(status).toBeTruthy();
    expect(status.querySelector(".settings-switch")).toBeNull();
    status.click();
    expect(posted).not.toContainEqual(expect.objectContaining({ type: "setThumbsFeedback" }));
  });
});

function keydown(window: Window, init: Record<string, unknown>) {
  const ev = new (window as unknown as { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent(
    "keydown",
    { bubbles: true, cancelable: true, ...init },
  );
  (window as unknown as { document: Document }).document.dispatchEvent(ev);
  return ev;
}

describe("settings overlay keyboard containment", () => {
  it("traps Shift+Tab from the first control inside the overlay and marks covered chat inert", () => {
    const h = bootWebview();
    seedChat(h);
    openSettings(h);
    const overlay = h.doc.getElementById("settings-overlay")!;
    const back = overlay.querySelector(".settings-back") as HTMLElement;
    expect(back).toBeTruthy();
    back.focus();
    expect(h.doc.activeElement).toBe(back);

    const ev = keydown(h.window, { key: "Tab", shiftKey: true });
    expect(ev.defaultPrevented).toBe(true);
    expect(overlay.contains(h.doc.activeElement)).toBe(true);
    expect(h.doc.activeElement).not.toBe(back);
    expect(h.doc.activeElement).not.toBe(h.doc.getElementById("gear-btn"));
    expect(h.doc.activeElement).not.toBe(h.doc.getElementById("input"));

    const header = h.doc.querySelector("header");
    const main = h.doc.getElementById("messages");
    const footer = h.doc.querySelector("footer");
    expect(header?.hasAttribute("inert") || header?.getAttribute("aria-hidden") === "true").toBe(true);
    expect(main?.hasAttribute("inert") || main?.getAttribute("aria-hidden") === "true").toBe(true);
    expect(footer?.hasAttribute("inert") || footer?.getAttribute("aria-hidden") === "true").toBe(true);
    expect(overlay.hasAttribute("inert")).toBe(false);
  });

  it("keeps focus on the replacement control after paint()", () => {
    const h = bootWebview();
    seedChat(h);
    openSettings(h);
    const overlay = h.doc.getElementById("settings-overlay")!;
    click(h.window, [...overlay.querySelectorAll(".settings-nav-item")].find((el) => (el.textContent || "").trim() === "General")!);
    const sw = overlay.querySelector('[data-id="showThinking"] .settings-switch') as HTMLElement;
    expect(sw).toBeTruthy();
    sw.focus();
    click(h.window, sw);
    const next = overlay.querySelector('[data-id="showThinking"] .settings-switch');
    expect(h.doc.activeElement).toBe(next);
    expect(h.doc.activeElement?.tagName).not.toBe("BODY");
  });

  it("Escape closes the overlay and returns focus to the gear button", () => {
    const h = bootWebview();
    seedChat(h);
    openSettings(h);
    expect(h.doc.getElementById("settings-overlay")).toBeTruthy();
    keydown(h.window, { key: "Escape" });
    expect(h.doc.getElementById("settings-overlay")).toBeNull();
    expect(h.doc.activeElement).toBe(h.doc.getElementById("add-btn"));
    expect(h.doc.querySelector("header")?.hasAttribute("inert")).toBe(false);
    expect(h.doc.querySelector("footer")?.getAttribute("data-settings-cover")).toBeNull();
  });

  it("puts a Back to app link above search on the overlay and closes like Escape", () => {
    const h = bootWebview();
    seedChat(h);
    openSettings(h);
    const overlay = h.doc.getElementById("settings-overlay")!;
    const back = overlay.querySelector(".settings-back") as HTMLElement;
    const search = h.doc.getElementById("settings-search");
    expect(back).toBeTruthy();
    expect(back.textContent).toMatch(/←/);
    expect(back.textContent).toMatch(/Back to app/);
    expect(search).toBeTruthy();
    expect(
      !!(back.compareDocumentPosition(search!) & h.window.Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);

    const header = h.doc.querySelector("header");
    expect(header?.hasAttribute("inert") || header?.getAttribute("aria-hidden") === "true").toBe(true);
    click(h.window, back);
    expect(h.doc.getElementById("settings-overlay")).toBeNull();
    expect(h.doc.activeElement).toBe(h.doc.getElementById("add-btn"));
    expect(h.doc.querySelector("header")?.hasAttribute("inert")).toBe(false);
  });

  it("opens on a phone with the shared arrow and its title, and no second heading", () => {
    const h = bootWebview();
    const real = h.window.matchMedia.bind(h.window);
    (h.window as unknown as { matchMedia: unknown }).matchMedia = (query: string) =>
      /520px/.test(query) ? { matches: true, addEventListener() { /* */ }, removeEventListener() { /* */ } } : real(query);
    seedChat(h);
    openSettings(h);
    const overlay = h.doc.getElementById("settings-overlay")!;
    const back = overlay.querySelector(".settings-phone-header .settings-back") as HTMLElement;
    expect(back.textContent).toBe("");
    expect(back.getAttribute("aria-label")).toBe("Back to app");
    expect(back.querySelector("svg")).toBeTruthy();
    expect(overlay.querySelector(".settings-phone-header h2")?.textContent).toBe("Settings");
    expect((overlay.querySelector(".settings-crumb") as HTMLElement).hidden).toBe(true);
    click(h.window, back);
    expect(h.doc.getElementById("settings-overlay")).toBeNull();
  });

  it("includes Back to app in the overlay focus trap", () => {
    const h = bootWebview();
    seedChat(h);
    openSettings(h);
    const overlay = h.doc.getElementById("settings-overlay")!;
    const focusable = [...overlay.querySelectorAll(
      "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex=\"-1\"])",
    )].filter((el) => (el as HTMLElement).getAttribute("tabindex") !== "-1");
    const back = overlay.querySelector(".settings-back");
    expect(overlay.querySelector(".settings-close")).toBeNull();
    expect(focusable[0]).toBe(back);
    expect(focusable.some((el) => (el as HTMLElement).classList.contains("settings-close"))).toBe(false);
    (focusable[focusable.length - 1] as HTMLElement).focus();
    const ev = keydown(h.window, { key: "Tab" });
    expect(ev.defaultPrevented).toBe(true);
    expect(h.doc.activeElement).toBe(back);
  });
});

describe("settings tab has no overlay Back to app", () => {
  it("omits the Back to app link on the standalone VS Code tab", () => {
    const window = new Window({ url: "https://localhost/" });
    (window as unknown as { eval: (src: string) => void }).eval(settingsSrc);
    const api = (window as unknown as { GrokSettings: ReturnType<typeof loadSettings> }).GrokSettings;
    const doc = window.document as unknown as Document;
    const root = doc.createElement("div");
    doc.body.appendChild(root);
    api.mount(root, {
      snapshot: api.defaultSnapshot(),
      env: api.defaultEnv(fullEnv({ isDesktop: false })),
      standalone: true,
      onClose: () => { /* tab close is host-owned */ },
    });
    expect(root.querySelector(".settings-back")).toBeNull();
    expect(root.querySelector(".settings-close")).toBeNull();
    expect(root.querySelector("#settings-search")).toBeTruthy();
  });
});

describe("settings surface layout pins", () => {
  const css = readFileSync(fileURLToPath(new URL("../media/settings.css", import.meta.url)), "utf8");

  it("uses the flexible row template and scrolls the content region", () => {
    expect(css).toMatch(/\.settings-row\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/s);
    expect(css).toMatch(/\.settings-body\s*\{[^}]*overflow-y:\s*auto/s);
    expect(css).toMatch(/@media \(max-width: 799px\)/);
    expect(css).toMatch(/@media \(max-width: 520px\)/);
    expect(css).not.toMatch(/@media \(max-width: 640px\)/);
    expect(css).not.toMatch(/\.settings-close\b/);
  });
});

describe("settings restore skips disabled rows", () => {
  it("restoreTargets omits summarize while read-aloud is off", () => {
    const api = loadSettings();
    const snapshot = api.defaultSnapshot({
      readRepliesAloud: false,
      summarizeRepliesAloud: false,
    });
    const env = api.defaultEnv(fullEnv());
    const ids = api.restoreTargets("voice", snapshot, env).map((row) => row.id);
    expect(ids).toContain("readRepliesAloud");
    expect(ids).not.toContain("summarizeRepliesAloud");
    const summarize = api.ROWS.find((row: { id: string }) => row.id === "summarizeRepliesAloud");
    expect(api.rowEnabled(summarize, snapshot)).toBe(false);
  });

  it("never treats free-text or list inputs as restorable", () => {
    const api = loadSettings();
    expect(api.isRestorableKind({ kind: "toggle" })).toBe(true);
    expect(api.isRestorableKind({ kind: "select" })).toBe(true);
    expect(api.isRestorableKind({ kind: "range" })).toBe(true);
    expect(api.isRestorableKind({ kind: "text" })).toBe(false);
    expect(api.isRestorableKind({ kind: "tags" })).toBe(false);
    expect(api.isRestorableKind({ kind: "action" })).toBe(false);
    const snapshot = api.defaultSnapshot({
      voiceSendPhrase: "ok send",
      voiceKeyterms: ["useEffect"],
      readRepliesAloud: true,
    });
    const env = api.defaultEnv(fullEnv());
    const ids = api.restoreTargets("voice", snapshot, env).map((row) => row.id);
    expect(ids).not.toContain("voiceSendPhrase");
    expect(ids).not.toContain("voiceKeyterms");
    expect(ids).toContain("readRepliesAloud");
    expect(api.restoreChanges("voice", snapshot, env).map((row) => row.id)).toEqual(["readRepliesAloud"]);
  });

  it("hides Restore defaults when the page has nothing restorable to change", () => {
    const window = new Window({ url: "https://localhost/" });
    (window as unknown as { eval: (src: string) => void }).eval(settingsSrc);
    const api = (window as unknown as { GrokSettings: ReturnType<typeof loadSettings> }).GrokSettings;
    const doc = window.document as unknown as Document;
    const root = doc.createElement("div");
    doc.body.appendChild(root);
    api.mount(root, {
      snapshot: api.defaultSnapshot({
        voiceSendPhrase: "custom send",
        voiceKeyterms: ["Get-ChildItem"],
        readRepliesAloud: false,
        summarizeRepliesAloud: false,
      }),
      env: api.defaultEnv(fullEnv({ ttsAvailable: true })),
      category: "voice",
      standalone: true,
    });
    expect(root.querySelector('[data-id="voiceSendPhrase"]')).toBeTruthy();
    expect(root.querySelector(".settings-restore")).toBeNull();
    expect(root.querySelector(".settings-restore-confirm")).toBeNull();
  });

  it("confirms Restore defaults in-surface, lists concrete targets, and cancel posts nothing", () => {
    const window = new Window({ url: "https://localhost/" });
    (window as unknown as { eval: (src: string) => void }).eval(settingsSrc);
    const api = (window as unknown as { GrokSettings: ReturnType<typeof loadSettings> }).GrokSettings;
    const doc = window.document as unknown as Document;
    const root = doc.createElement("div");
    doc.body.appendChild(root);
    const posted: Array<{ type: string; value?: unknown }> = [];
    api.mount(root, {
      snapshot: api.defaultSnapshot({
        readRepliesAloud: true,
        summarizeRepliesAloud: true,
        voiceSendPhrase: "ok send",
        voiceKeyterms: ["useEffect"],
      }),
      env: api.defaultEnv(fullEnv({ ttsAvailable: true })),
      category: "voice",
      post: (msg: { type: string; value?: unknown }) => posted.push(msg),
      standalone: true,
    });
    const restore = root.querySelector(".settings-restore") as HTMLElement;
    expect(restore).toBeTruthy();
    restore.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(posted).toEqual([]);
    const confirm = root.querySelector(".settings-restore-confirm") as HTMLElement;
    expect(confirm).toBeTruthy();
    expect(confirm.textContent).toContain("Read replies aloud → Off");
    expect(confirm.textContent).not.toMatch(/Send phrase/);
    expect(confirm.textContent).not.toMatch(/Dictionary/);
    expect(root.querySelector(".settings-restore")).toBeNull();

    const cancel = root.querySelector(".settings-restore-confirm-cancel") as HTMLElement;
    expect(cancel).toBeTruthy();
    cancel.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(posted).toEqual([]);
    expect(root.querySelector(".settings-restore-confirm")).toBeNull();
    expect(root.querySelector(".settings-restore")).toBeTruthy();
    expect((root.querySelector('[data-id="voiceSendPhrase"] .settings-text') as HTMLInputElement).value).toBe("ok send");
    expect(root.querySelector('[data-id="voiceKeyterms"]')!.textContent).toContain("useEffect");
  });

  it.each([true, undefined])("restores the collapsed default from Everything (visibility=%s)", showTurnDiffSummary => {
    const window = new Window({ url: "https://localhost/" });
    (window as unknown as { eval: (src: string) => void }).eval(settingsSrc);
    const api = (window as unknown as { GrokSettings: ReturnType<typeof loadSettings> }).GrokSettings;
    const root = window.document.createElement("div");
    window.document.body.appendChild(root);
    const posted: unknown[] = [];
    api.mount(root as unknown as Element, {
      snapshot: api.defaultSnapshot({ appPurpose: "coding", showTurnDiffSummary, expandDiffCard: true }),
      env: api.defaultEnv(fullEnv()), category: "general", standalone: true,
      post: (msg: unknown) => posted.push(msg),
    });
    const click = (selector: string) => root.querySelector(selector)!
      .dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
    click(".settings-restore");
    const confirmation = root.querySelector(".settings-restore-confirm")!.textContent;
    expect(confirmation).not.toContain("Show changed files");
    expect(confirmation).toContain("Expand diff card → Off");
    click(".settings-restore-confirm-go");
    expect(posted).not.toContainEqual(expect.objectContaining({ type: "setShowTurnDiffSummary" }));
    expect(posted).toContainEqual({ type: "setExpandDiffCard", value: false });
    window.close();
  });

  it("Restore confirm applies only restorable rows and never posts voice text setters", () => {
    const window = new Window({ url: "https://localhost/" });
    (window as unknown as { eval: (src: string) => void }).eval(settingsSrc);
    const api = (window as unknown as { GrokSettings: ReturnType<typeof loadSettings> }).GrokSettings;
    const doc = window.document as unknown as Document;
    const root = doc.createElement("div");
    doc.body.appendChild(root);
    const posted: Array<{ type: string; value?: unknown }> = [];
    api.mount(root, {
      snapshot: api.defaultSnapshot({
        readRepliesAloud: true,
        summarizeRepliesAloud: false,
        voiceSendPhrase: "ok send",
        voiceKeyterms: ["useEffect"],
      }),
      env: api.defaultEnv(fullEnv({ ttsAvailable: true })),
      category: "voice",
      post: (msg: { type: string; value?: unknown }) => posted.push(msg),
      standalone: true,
    });
    const restore = root.querySelector(".settings-restore") as HTMLElement;
    restore.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
    const confirmText = root.querySelector(".settings-restore-confirm")!.textContent || "";
    expect(confirmText).toContain("Read replies aloud → Off");
    expect(confirmText).not.toContain("Read simplified summaries → On");
    (root.querySelector(".settings-restore-confirm-go") as HTMLElement)
      .dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(posted).toContainEqual({ type: "setReadRepliesAloud", value: false });
    expect(posted.some((p) => p.type === "setVoiceSendPhrase")).toBe(false);
    expect(posted.some((p) => p.type === "setVoiceKeyterms")).toBe(false);
    expect((root.querySelector('[data-id="voiceSendPhrase"] .settings-text') as HTMLInputElement).value).toBe("ok send");
    expect(root.querySelector('[data-id="voiceKeyterms"]')!.textContent).toContain("useEffect");
    expect(root.querySelector(".settings-restore")).toBeNull();
    expect(root.querySelector(".settings-restore-confirm")).toBeNull();
  });

  it("Voice Restore defaults does not post setSummarizeRepliesAloud while the switch is disabled", () => {
    const window = new Window({ url: "https://localhost/" });
    (window as unknown as { eval: (src: string) => void }).eval(settingsSrc);
    const api = (window as unknown as { GrokSettings: ReturnType<typeof loadSettings> }).GrokSettings;
    const doc = window.document as unknown as Document;
    const root = doc.createElement("div");
    doc.body.appendChild(root);
    const posted: Array<{ type: string }> = [];
    api.mount(root, {
      snapshot: api.defaultSnapshot({
        soundNotifications: true,
        readRepliesAloud: false,
        summarizeRepliesAloud: false,
      }),
      env: api.defaultEnv(fullEnv({ ttsAvailable: true })),
      category: "notifications",
      post: (msg: { type: string }) => posted.push(msg),
      standalone: true,
    });
    const restore = root.querySelector(".settings-restore") as HTMLElement;
    expect(restore).toBeTruthy();
    restore.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
    (root.querySelector(".settings-restore-confirm-go") as HTMLElement)
      .dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(posted).toContainEqual({ type: "setSoundNotifications", value: false });
    expect(posted.some((p) => p.type === "setSummarizeRepliesAloud")).toBe(false);
  });
});

describe("review lows (settings / telemetry / voice write scope)", () => {
  it("closes Settings before opening How it works so the explainer owns focus", () => {
    const h = bootWebview();
    seedChat(h);
    dispatch(h.window, { type: "remoteStatus", linked: false });
    openSettings(h);
    clickSettingsNav(h, "Remote control");
    const btn = h.doc.querySelector('[data-id="remoteHowItWorks"] .settings-action') as HTMLElement;
    expect(btn).toBeTruthy();
    click(h.window, btn);
    expect(h.doc.getElementById("settings-overlay")).toBeNull();
    expect(h.doc.querySelector(".remote-explainer-panel")).toBeTruthy();
  });

  it("offers How it works on the VS Code settings tab", () => {
    const window = new Window({ url: "https://localhost/" });
    (window as unknown as { eval: (src: string) => void }).eval(settingsSrc);
    const api = (window as unknown as { GrokSettings: ReturnType<typeof loadSettings> }).GrokSettings;
    const doc = window.document as unknown as Document;
    const root = doc.createElement("div");
    doc.body.appendChild(root);
    api.mount(root, {
      snapshot: api.defaultSnapshot(),
      env: api.defaultEnv(fullEnv({ isDesktop: false, remoteLinked: false })),
      standalone: true,
      category: "account",
    });
    expect(root.querySelector('[data-id="remoteHowItWorks"]')).not.toBeNull();
  });

  it("broadcasts telemetryEnabled to every remote tab", () => {
    const src = readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "sidebar.ts"),
      "utf8",
    );
    const start = src.indexOf("private static readonly DEVICE_GLOBAL_REMOTE_TYPES");
    const end = src.indexOf("]);", start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const body = src.slice(start, end);
    expect(body).toContain("telemetryEnabled");
    expect(body).toContain("thumbsFeedback");
    expect(body).toContain("mcpConnectors");
    expect(body).toContain("mcpServers");
  });

  it("posts the stored global MCP view device-wide", () => {
    const src = readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "sidebar.ts"),
      "utf8",
    );
    const start = src.indexOf("private postMcpServers");
    const end = src.indexOf("private connectedConnectorStore");
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const body = src.slice(start, end);
    expect(body).toContain("this.post(view)");
    expect(body).toContain("this.mcpServersView");
    expect(body).not.toContain("this.sendRemoteRepo");
    expect(body).not.toContain("this.postLocal");
  });

  it("voice send-phrase and keyterms write the winning inspect scope", () => {
    const src = readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "sidebar.ts"),
      "utf8",
    );
    const start = src.indexOf('case "setVoiceSendPhrase"');
    const end = src.indexOf('case "setVoiceBackend"');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const body = src.slice(start, end);
    expect(body).toContain("voiceSettingWriteTarget");
    expect(body).not.toMatch(/update\(\s*"voiceSendPhrase"[\s\S]*"global"\s*\)/);
    expect(body).not.toMatch(/update\(\s*"voiceKeyterms"[\s\S]*"global"\s*\)/);
  });
});

describe("settings About section", () => {
  it("is the last category, has an info-circle icon, and keeps tracker/contact rows", () => {
    const api = loadSettings();
    expect(api.CATEGORIES.map((c) => c.id).at(-1)).toBe("about");
    expect(api.NAV_ICONS.about).toMatch(/<circle /);
    expect(api.NAV_ICONS.about).toMatch(/M12 16v-4/);
    const ids = api.ROWS.filter((r: { category: string }) => r.category === "about").map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining(["reportBug", "requestFeature", "contactSupport"]));
    expect(api.GITHUB_ISSUE_BUG_URL).toBe("https://github.com/phuryn/grok-build-vscode/issues/new?labels=bug");
    expect(api.GITHUB_ISSUE_FEATURE_URL).toBe("https://github.com/phuryn/grok-build-vscode/issues/new?labels=enhancement");
    expect(api.ROWS.find((r: { id: string }) => r.id === "reportBug")?.href).toBe(api.GITHUB_ISSUE_BUG_URL);
    expect(api.ROWS.find((r: { id: string }) => r.id === "requestFeature")?.href).toBe(api.GITHUB_ISSUE_FEATURE_URL);
    expect(api.SUPPORT_MAILTO).toBe("mailto:contact@afkpilot.com");
  });

  it("puts the non-affiliation disclaimer only at the bottom of the About page", () => {
    const window = new Window({ url: "https://localhost/" });
    (window as unknown as { eval: (src: string) => void }).eval(settingsSrc);
    const api = (window as unknown as { GrokSettings: ReturnType<typeof loadSettings> }).GrokSettings;
    const doc = window.document as unknown as Document;
    const root = doc.createElement("div");
    doc.body.appendChild(root);
    api.mount(root, {
      snapshot: api.defaultSnapshot({ extVersion: "1.4.0" }),
      env: api.defaultEnv(fullEnv()),
      category: "about",
      standalone: true,
    });
    const body = root.querySelector(".settings-body")!;
    const disclaimer = root.querySelector(".settings-about-disclaimer");
    expect(disclaimer).toBeTruthy();
    expect(disclaimer!.textContent).toContain(api.ABOUT_DISCLAIMER);
    expect(body.lastElementChild).toBe(disclaimer);
    expect(root.textContent).toContain("Report a bug");
    expect(root.textContent).toContain("Request a feature");
    expect(root.textContent).toContain("contact@afkpilot.com");

    const general = doc.createElement("div");
    doc.body.appendChild(general);
    api.mount(general, {
      snapshot: api.defaultSnapshot(),
      env: api.defaultEnv(fullEnv()),
      category: "general",
      standalone: true,
    });
    expect(general.querySelector(".settings-about-disclaimer")).toBeNull();
  });
});

describe("remote control live status", () => {
  it("refreshes desktop rows on link and viewer changes and requests the focused chat", () => {
    const h = bootWebview();
    seedChat(h);
    dispatch(h.window, { type: "remoteStatus", linked: false, handoffReady: false });
    openSettings(h);
    clickSettingsNav(h, "Remote control");
    expect(h.doc.querySelector('[data-id="remoteMachineStatus"]')!.textContent).toContain("Not linked");
    expect(h.doc.querySelector('[data-id="remoteSignIn"]')).not.toBeNull();
    dispatch(h.window, { type: "remoteStatus", linked: true, handoffReady: true, viewerCount: 2 });
    expect(h.doc.querySelector('[data-id="remoteSignIn"]')).toBeNull();
    expect(h.doc.querySelector('[data-id="remoteMachineStatus"]')!.textContent).toContain("Linked · phone connected");
    expect(h.doc.querySelector('[data-id="continueRemotely"]')).toBeNull();
    dispatch(h.window, { type: "remoteStatus", linked: true, handoffReady: true, viewerCount: 0 });
    expect(h.doc.querySelector('[data-id="remoteMachineStatus"]')!.textContent).not.toContain("phone connected");
    click(h.window, h.doc.querySelector('[data-id="continueOnPhone"] .settings-action')!);
    expect(h.posted).toContainEqual({ type: "showRemoteHandoff", source: "settings" });
  });

  it("refreshes the actual standalone Settings boot script without reopening the editor", () => {
    const window = new Window({ url: "https://localhost/" });
    const doc = window.document;
    doc.body.innerHTML = '<div id="settings-root"></div>';
    const posted: unknown[] = [];
    (window as any).acquireVsCodeApi = () => ({ postMessage: (m: unknown) => posted.push(m) });
    window.eval(readFileSync(new URL("../media/webview-helpers.js", import.meta.url), "utf8"));
    window.eval(settingsSrc);
    const api = (window as any).GrokSettings;
    (window as any).__grokSettingsBoot = { snapshot: api.defaultSnapshot(), env: { isRemote: false, isDesktop: false, remoteLinked: false, remoteHandoffSupported: true }, category: "account" };
    const hostSource = readFileSync(new URL("../src/sidebar.ts", import.meta.url), "utf8");
    const start = hostSource.indexOf('      var vscode = acquireVsCodeApi();', hostSource.indexOf('private getSettingsHtml'));
    const end = hostSource.indexOf('    })();', start);
    window.eval('(function () {\n' + hostSource.slice(start, end) + '\n})();');
    expect(posted).toContainEqual({ type: "ready" });
    expect(doc.querySelector('[data-id="remoteSignIn"]')).not.toBeNull();
    window.dispatchEvent(new window.MessageEvent("message", { data: { type: "remoteStatus", linked: true, handoffReady: true, viewerCount: 1 } }));
    expect(doc.querySelector('[data-id="remoteSignIn"]')).toBeNull();
    expect(doc.querySelector('[data-id="remoteMachineStatus"]')!.textContent).toContain("Linked · phone connected");
    expect(doc.querySelector('[data-id="unlinkDevice"]')).toBeNull();
    (doc.querySelector('[data-id="continueOnPhone"] .settings-action') as any).click();
    expect(posted).toContainEqual({ type: "showRemoteHandoff", source: "settings" });
    window.dispatchEvent(new window.MessageEvent("message", { data: { type: "remoteStatus", linked: false, handoffReady: false, viewerCount: 0 } }));
    expect(doc.querySelector('[data-id="remoteSignIn"]')).not.toBeNull();
    (doc.querySelector('[data-id="remoteHowItWorks"] .settings-action') as any).click();
    expect(posted).toContainEqual({ type: "showRemoteHandoff", source: "settings", explain: true });
  });
});

describe("settings editor tab dispose (sidebar.ts)", () => {
  it("installs the dispose listener before awaiting the device token", () => {
    const src = readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "sidebar.ts"),
      "utf8",
    );
    const start = src.indexOf("async openSettingsEditor(");
    const end = src.indexOf("private async onSettingsPanelMessage", start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const body = src.slice(start, end);
    const disposeAt = body.indexOf("onDidDispose");
    const awaitAt = body.indexOf("await this.readDeviceToken()");
    expect(disposeAt).toBeGreaterThan(-1);
    expect(awaitAt).toBeGreaterThan(-1);
    expect(disposeAt).toBeLessThan(awaitAt);
    expect(body.indexOf("if (this.settingsEditor !== panel)", awaitAt)).toBeGreaterThan(awaitAt);
  });
});

/** Mount straight onto a page and record what the surface asks the host for. */
function mountAt(category: string, opts: {
  env?: Record<string, unknown>;
  snapshot?: Record<string, unknown>;
} = {}) {
  const window = new Window({ url: "https://localhost/" });
  (window as unknown as { eval: (src: string) => void }).eval(helperSrc);
  (window as unknown as { eval: (src: string) => void }).eval(settingsSrc);
  const api = (window as unknown as { GrokSettings: ReturnType<typeof loadSettings> }).GrokSettings;
  const doc = window.document as unknown as Document;
  const root = doc.createElement("div");
  doc.body.appendChild(root);
  const posted: Array<{ type: string }> = [];
  const surface = api.mount(root, {
    snapshot: api.defaultSnapshot(opts.snapshot),
    env: api.defaultEnv(fullEnv(opts.env)),
    category,
    post: (msg: { type: string }) => posted.push(msg),
    standalone: true,
  }) as unknown as { setCategory: (id: string) => void; update: (s: unknown) => void };
  const types = () => posted.map((msg) => msg.type);
  return { window, root, posted, types, surface };
}

it("toggles a setting from the whole row on touch and keeps mouse clicks on the switch", () => {
  const { window, root, posted } = mountAt("general", { snapshot: { appPurpose: "coding", showThinking: false } });
  const row = root.querySelector('[data-id="showThinking"]')!;
  const description = row.querySelector(".settings-row-desc") as HTMLElement;
  const control = row.querySelector(".settings-switch") as HTMLInputElement;
  expect(control.type).toBe("checkbox");
  const matches = vi.spyOn(window, "matchMedia");
  matches.mockReturnValue({ matches: false } as ReturnType<typeof window.matchMedia>);
  posted.length = 0;
  description.click();
  expect(posted).toEqual([]);
  matches.mockReturnValue({ matches: true } as ReturnType<typeof window.matchMedia>);
  description.click();
  expect(posted).toEqual([{ type: "setShowThinking", value: true }]);
  window.close();
});

describe("Muse settings parity", () => {
  const museDefaults = { shellSandbox: true, sandboxNetwork: "proxy-only", trustWorkspaces: true };
  it("carries the host's Windows restriction through the chat Settings snapshot", () => {
    const h = bootWebview();
    seedChat(h);
    dispatch(h.window, { type: "providerState", providers: [{ id: "muse", connected: true }] });
    dispatch(h.window, { type: "initialState", museSettings: museDefaults, museSandboxUnavailable: true });
    openSettings(h);
    clickSettingsNav(h, "Providers");
    const overlay = h.doc.getElementById("settings-overlay")!;
    expect(overlay.querySelector('[data-id="museShellSandbox"]')).toBeNull();
    expect(overlay.querySelector('[data-id="museSandboxNetwork"]')).toBeNull();
    expect(overlay.querySelector('[data-id="museTrustWorkspaces"]')).not.toBeNull();
  });
  it.each([true, false])("hides Windows sandbox controls but keeps trust (desktop=%s)", isDesktop => {
    const h = mountAt("providers", { env: { isDesktop }, snapshot: { providers: [{ id: "muse", connected: true }],
      museSettings: museDefaults, museSandboxUnavailable: true } });
    expect(h.root.querySelector('[data-id="museShellSandbox"]')).toBeNull();
    expect(h.root.querySelector('[data-id="museSandboxNetwork"]')).toBeNull();
    expect(h.root.querySelector('[data-id="museTrustWorkspaces"]')).not.toBeNull();
  });
  it.each([true, false])("posts all three Muse settings from a host-backed surface (desktop=%s)", isDesktop => {
    const h = mountAt("providers", { env: { isDesktop }, snapshot: { providers: [{ id: "muse", connected: true }], museSettings: museDefaults } });
    expect(h.root.querySelector('[data-id="museShellSandbox"] [role="switch"]')!.getAttribute("aria-checked")).toBe("true");
    expect(h.root.querySelector('[data-id="museTrustWorkspaces"] [role="switch"]')!.getAttribute("aria-checked")).toBe("true");
    expect(h.root.querySelector('[data-id="museTrustWorkspaces"]')!.textContent).toContain("project's instructions, skills, and hooks and can use your connectors");
    const sandboxCopy = h.root.querySelector('[data-id="museShellSandbox"]')!.textContent;
    expect(sandboxCopy).toContain("Prompt unmatched");
    expect(sandboxCopy).toContain("On request always uses the sandbox");
    expect(sandboxCopy).toContain("Allow all disables it");
    expect(sandboxCopy).toContain("unavailable in a running process without the sandbox");
    expect(h.root.querySelector('[data-id="museSandboxNetwork"]')!.textContent).toContain("Prompt unmatched or On request");
    (h.root.querySelector('[data-id="museShellSandbox"] [role="switch"]') as HTMLElement).click();
    (h.root.querySelector('[data-id="museTrustWorkspaces"] [role="switch"]') as HTMLElement).click();
    const network = h.root.querySelector('[data-id="museSandboxNetwork"] select') as HTMLSelectElement;
    expect(network.value).toBe("proxy-only");
    expect([...network.options].map(o => o.value)).toEqual(["proxy-only", "restricted", "enabled"]);
    network.value = "restricted";
    network.dispatchEvent(new h.window.Event("change") as unknown as Event);
    for (const message of [
      { type: "setMuseSetting", key: "museShellSandbox", value: false },
      { type: "setMuseSetting", key: "museTrustWorkspaces", value: false },
      { type: "setMuseSetting", key: "museSandboxNetwork", value: "restricted" },
    ]) {
      expect(h.posted).toContainEqual(message);
      expect(parseWebviewMsg(message)).toEqual(message);
    }
    h.surface.update({ museSettings: { ...museDefaults, sandboxNetwork: "enabled" } });
    expect((h.root.querySelector('[data-id="museSandboxNetwork"] select') as HTMLSelectElement).value).toBe("enabled");
  });

  // The three Muse rows sit in one collapsible group under the Muse row, so
  // "Shell sandbox" is plainly Muse's; collapsed until opened.
  const museGroup = (root: ParentNode) => root.querySelector('details.settings-row-group[data-group="museSettings"]') as HTMLDetailsElement | null;

  it.each([true, false])("groups the Muse rows under Muse, collapsed by default (desktop=%s)", isDesktop => {
    const h = mountAt("providers", { env: { isDesktop }, snapshot: { providers: [{ id: "muse", connected: true }], museSettings: museDefaults } });
    const group = museGroup(h.root)!;
    expect(group).not.toBeNull();
    expect(group.open).toBe(false);
    expect(group.querySelector("summary")!.textContent).toBe("Muse Code (Meta) settings");
    // The summary leads, so the group is reached and opened from the keyboard.
    expect(group.firstElementChild!.tagName).toBe("SUMMARY");
    expect([...group.querySelectorAll(".settings-row")].map((row) => (row as HTMLElement).dataset.id))
      .toEqual(["museShellSandbox", "museSandboxNetwork", "museTrustWorkspaces"]);
    // Under the Muse row, and nothing else of Muse's outside it.
    const ids = [...h.root.querySelectorAll(".settings-body > .settings-row, .settings-body > details")]
      .map((el) => (el as HTMLElement).dataset.id ?? (el as HTMLElement).dataset.group);
    expect(ids.indexOf("museSettings")).toBe(ids.indexOf("providerMuse") + 1);
    expect(ids).not.toContain("museShellSandbox");
  });

  it("stays open across repaints once opened, and its rows still post", () => {
    const h = mountAt("providers", { snapshot: { providers: [{ id: "muse", connected: true }], museSettings: museDefaults } });
    const group = museGroup(h.root)!;
    group.open = true;
    group.dispatchEvent(new h.window.Event("toggle") as unknown as Event);
    h.surface.update({ museSettings: { ...museDefaults, trustWorkspaces: false } });
    const repainted = museGroup(h.root)!;
    expect(repainted.open).toBe(true);
    expect(repainted.querySelector('[data-id="museTrustWorkspaces"] [role="switch"]')!.getAttribute("aria-checked")).toBe("false");
    (repainted.querySelector('[data-id="museShellSandbox"] [role="switch"]') as HTMLElement).click();
    expect(h.posted).toContainEqual({ type: "setMuseSetting", key: "museShellSandbox", value: false });
    repainted.open = false;
    repainted.dispatchEvent(new h.window.Event("toggle") as unknown as Event);
    h.surface.update({ museSettings: museDefaults });
    expect(museGroup(h.root)!.open).toBe(false);
  });

  it.each([{}, { remote: true }])("groups them in the chat's own Settings too (%j)", surface => {
    const h = bootWebview(surface);
    seedChat(h);
    dispatch(h.window, { type: "providerState", providers: [{ id: "muse", connected: true }] });
    dispatch(h.window, { type: "museSettings", value: museDefaults });
    openSettings(h);
    clickSettingsNav(h, "Providers");
    const overlay = h.doc.getElementById("settings-overlay")!;
    const group = museGroup(overlay);
    // Remotes show no Muse settings at all; where the rows show, they are grouped.
    if ("remote" in surface && !overlay.querySelector('[data-id="museShellSandbox"]')) return;
    expect(group).not.toBeNull();
    expect(group!.open).toBe(false);
    expect(group!.querySelector('[data-id="museShellSandbox"]')).not.toBeNull();
  });

  it("lists a matching Muse row flat while searching, so a match is never hidden", () => {
    const h = bootWebview();
    seedChat(h);
    dispatch(h.window, { type: "providerState", providers: [{ id: "muse", connected: true }] });
    dispatch(h.window, { type: "museSettings", value: museDefaults });
    openSettings(h);
    const search = h.doc.getElementById("settings-search") as HTMLInputElement;
    search.value = "sandbox";
    search.dispatchEvent(new h.window.Event("input", { bubbles: true }));
    const overlay = h.doc.getElementById("settings-overlay")!;
    expect(overlay.querySelector('[data-id="museShellSandbox"]')).not.toBeNull();
    expect(museGroup(overlay)).toBeNull();
  });

  it("hides settings on older hosts, without Muse, and on remotes", () => {
    for (const opts of [
      { snapshot: { providers: [{ id: "muse", connected: true }] } },
      { snapshot: { providers: [{ id: "grok", connected: true }], museSettings: museDefaults } },
      { env: { isRemote: true }, snapshot: { providers: [{ id: "muse", connected: true }], museSettings: museDefaults } },
    ]) {
      expect(mountAt("providers", opts).root.querySelector('[data-id="museShellSandbox"]')).toBeNull();
    }
    for (const [key, value] of [["defaultMode", "yolo"], ["museSandboxNetwork", "all"], ["museShellSandbox", "true"], ["museTrustWorkspaces", 1]]) {
      expect(parseWebviewMsg({ type: "setMuseSetting", key, value })).toBeNull();
    }
  });

  it("reflects Muse config updates in the actual standalone Settings boot script", () => {
    const window = new Window({ url: "https://localhost/" });
    window.document.body.innerHTML = '<div id="settings-root"></div>';
    const posted: unknown[] = [];
    (window as any).acquireVsCodeApi = () => ({ postMessage: (m: unknown) => posted.push(m) });
    window.eval(readFileSync(new URL("../media/webview-helpers.js", import.meta.url), "utf8"));
    window.eval(settingsSrc);
    (window as any).__grokSettingsBoot = { snapshot: { providers: [{ id: "muse", connected: true }], museSettings: { ...museDefaults, trustWorkspaces: false } },
      env: { isRemote: false, providersKnown: true }, category: "providers" };
    const hostSource = readFileSync(new URL("../src/sidebar.ts", import.meta.url), "utf8");
    const start = hostSource.indexOf('      var vscode = acquireVsCodeApi();', hostSource.indexOf('private getSettingsHtml'));
    const end = hostSource.indexOf('    })();', start);
    window.eval('(function () {\n' + hostSource.slice(start, end) + '\n})();');
    window.dispatchEvent(new window.MessageEvent("message", { data: { type: "museSettings", value: { ...museDefaults, trustWorkspaces: true } } }));
    const toggle = window.document.querySelector('[data-id="museTrustWorkspaces"] [role="switch"]')!;
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    (toggle as any).click();
    expect(posted).toContainEqual({ type: "setMuseSetting", key: "museTrustWorkspaces", value: false });
  });
  const surfaces = [
    { name: "desktop", env: { isDesktop: true, isRemote: false } },
    { name: "VS Code settings tab", env: { isDesktop: false, isRemote: false } },
    { name: "linked remote", env: { isDesktop: false, isRemote: true, hostCaps: { remoteAgentSignIn: true } } },
    { name: "cloud remote", env: { isDesktop: false, isRemote: true, hostCaps: { remoteAgentSignIn: true, remoteAgentSignOut: true } } },
  ];

  const museRow = '[data-id="providerMuse"], [data-id="providerMuseStatus"], [data-id="providerMuseRemote"]';

  it.each(surfaces)("offers Connect on $name", ({ env }) => {
    const h = mountAt("providers", { env, snapshot: { providers: [{ id: "muse", connected: false }] } });
    const row = h.root.querySelector(museRow)!;
    expect(row.getAttribute("data-id")).toBe(env.isRemote ? "providerMuseRemote" : "providerMuse");
    // One action, the same as the other three. Muse used to carry a second
    // "Check again" button nobody else had -- a leftover from when signing in
    // happened in a terminal we could not see and the row had to ask.
    expect(row.querySelectorAll("button")).toHaveLength(1);
    const connect = row.querySelector<HTMLButtonElement>(".settings-action");
    expect(connect?.textContent).toBe("Connect");
    connect!.click();
    expect(h.posted).toContainEqual({ type: "runGrokLogin", provider: "muse" });
    expect(h.posted.some(msg => msg.type === "recheckConnection")).toBe(false);
  });

  it.each(surfaces)("says whether the account is connected on $name", ({ env }) => {
    const h = mountAt("providers", { env, snapshot: { providers: [{ id: "muse", connected: true }] } });
    const row = () => h.root.querySelector(museRow)!;
    expect(row().textContent).toContain("This account is connected");
    expect(row().textContent).not.toContain("/login");
    expect(row().textContent).not.toContain("use another provider");
    h.surface.update({ providers: [{ id: "muse", connected: true, needsLogin: true }] });
    expect(row().textContent).toContain("needs to sign in again");
    const connect = row().querySelector<HTMLButtonElement>(".settings-action:not(.settings-provider-recheck)")!;
    expect(connect.textContent).toBe("Sign in again");
    connect.click();
    expect(h.posted).toContainEqual({ type: "runGrokLogin", provider: "muse" });
    expect(h.posted.some(m => m.type === "logout")).toBe(false);
    h.surface.update({ providers: [{ id: "muse", connected: false }] });
    expect(row().textContent).not.toContain("This account is connected");
  });

  it("keeps a status row on hosts without remote sign-in capability", () => {
    const h = mountAt("providers", { env: { isRemote: true, hostCaps: {} },
      snapshot: { providers: [{ id: "muse", connected: false }] } });
    expect(h.root.querySelector('[data-id="providerMuseStatus"]')).not.toBeNull();
    expect(h.root.querySelector(museRow)!.querySelector("button")).toBeNull();
  });

  it.each(surfaces)("hides Muse until the host advertises it on $name", ({ env }) => {
    const h = mountAt("providers", { env, snapshot: { providers: [{ id: "grok", connected: true }] } });
    expect(h.root.querySelector(museRow)).toBeNull();
    h.surface.update({ providers: [{ id: "muse", connected: false }] });
    expect(h.root.querySelector(museRow)).not.toBeNull();
    const connect = h.root.querySelector(museRow)!.querySelector<HTMLButtonElement>(".settings-action:not(.settings-provider-recheck)")!;
    h.surface.update({ providers: [{ id: "grok", connected: true }] });
    connect.click(); // A retained control cannot send a new wire value to an older host.
    expect(h.posted.some(m => m.type === "runGrokLogin")).toBe(false);
  });

  it.each(surfaces)("uses execution-host availability on $name", ({ env }) => {
    const reason = "This provider is disabled by the host administrator";
    const h = mountAt("providers", { env,
      snapshot: { providers: [{ id: "muse", connected: false, unavailableReason: reason }] } });
    const row = h.root.querySelector(museRow)!;
    expect(row.textContent).toContain(reason);
    expect(row.querySelector(".settings-provider-recheck")).toBeNull();
    expect([...row.querySelectorAll<HTMLButtonElement>("button")].every(b => b.disabled)).toBe(true);
  });

  it.each(surfaces)("places Muse last, immediately before GitHub on $name", ({ env }) => {
    const providers = ["muse", "grok", "codex", "claude"].map(id => ({ id, connected: false }));
    const h = mountAt("providers", { env, snapshot: { providers, githubState: { connected: false } } });
    const ids = [...h.root.querySelectorAll<HTMLElement>(".settings-row")]
      .map(row => row.dataset.id).filter(id => /^provider(?:Grok|Codex|Claude|Muse)|^githubConnection/.test(id || ""));
    expect(ids.map(id => id!.replace(/Status$|Remote$/, ""))).toEqual([
      "providerGrok", "providerCodex", "providerClaude", "providerMuse", "githubConnection",
    ]);
  });

  it.each(surfaces)("requires a connected provider and reported version in About on $name", ({ env }) => {
    const h = mountAt("about", { env, snapshot: { providers: [] } });
    const row = () => h.root.querySelector('[data-id="aboutMuseCli"]');
    expect(row()).toBeNull();
    h.surface.update({ providers: [{ id: "muse", connected: true }] });
    expect(row()).toBeNull();
    h.surface.update({ providers: [{ id: "muse", connected: true, cliVersion: "1.3.0-R3401.1" }] });
    expect(row()!.textContent).toContain("v1.3.0-R3401.1");
    h.surface.update({ providers: [{ id: "muse", connected: false, cliVersion: "1.3.0-R3401.1" }] });
    expect(row()).toBeNull();
  });

  it("gates remote Sign out on the host capability", () => {
    for (const remoteAgentSignOut of [false, true]) {
      const h = mountAt("providers", { env: { isRemote: true, hostCaps: { remoteAgentSignOut } },
        snapshot: { providers: [{ id: "muse", connected: true }] } });
      const action = h.root.querySelector(museRow)!.querySelector<HTMLButtonElement>('.settings-action:not(.settings-provider-recheck)');
      expect(!!action).toBe(remoteAgentSignOut);
      action?.click();
      expect(h.posted.some(m => m.type === "logout")).toBe(remoteAgentSignOut);
    }
  });

});

// #203: "please do not hard bind the login/logout between grok vscode extension
// and Codex CLI." The host decides what its button does and says so on every
// provider entry; the page only reads it. That is what keeps a phone — always
// newer than the host — from labelling Disconnect for a host that clears the
// CLI's credentials.
describe("the account button says what it does on each surface (#203)", () => {
  const deskRow = (id: string) => `[data-id="provider${id}"]`;
  const desks = [
    { name: "desktop", env: { isDesktop: true, isRemote: false } },
    { name: "VS Code settings tab", env: { isDesktop: false, isRemote: false } },
  ];

  it.each(desks)("reads Disconnect on $name and says the CLI stays signed in", ({ env }) => {
    const h = mountAt("providers", { env, snapshot: { providers: [
      { id: "grok", connected: true, keepsCliSignIn: true },
      { id: "codex", connected: true, keepsCliSignIn: true },
      { id: "claude", connected: true, keepsCliSignIn: true },
      { id: "muse", connected: true, keepsCliSignIn: true },
    ] } });
    for (const [row, cli] of [["Grok", "Grok"], ["Codex", "Codex"], ["Claude", "Claude Code"], ["Muse", "Muse"]]) {
      const action = h.root.querySelector<HTMLButtonElement>(`${deskRow(row)} .settings-action`)!;
      expect(action.textContent).toBe("Disconnect");
      expect(h.root.querySelector(deskRow(row))!.textContent).toContain(`the ${cli} CLI stays signed in`);
    }
    h.root.querySelector<HTMLButtonElement>(`${deskRow("Codex")} .settings-action`)!.click();
    // The same message as ever: the host, not the page, decides what it does.
    expect(h.posted).toContainEqual({ type: "logout", provider: "codex" });
  });

  it.each(desks)("keeps Sign out on $name for a host that clears the CLI's credentials", ({ env }) => {
    const h = mountAt("providers", { env, snapshot: { providers: [{ id: "codex", connected: true }] } });
    expect(h.root.querySelector(`${deskRow("Codex")} .settings-action`)!.textContent).toBe("Sign out");
    expect(h.root.querySelector(deskRow("Codex"))!.textContent).not.toContain("stays signed in");
  });

  it("keeps Sign out on a remote attached to a cloud environment", () => {
    const h = mountAt("providers", {
      env: { isRemote: true, hostCaps: { remoteAgentSignIn: true, remoteAgentSignOut: true } },
      snapshot: { providers: [{ id: "codex", connected: true }] },
    });
    const action = h.root.querySelector<HTMLButtonElement>('[data-id="providerCodexRemote"] button')!;
    expect(action.textContent).toBe("Sign out");
    action.click();
    expect(h.posted).toContainEqual({ type: "logout", provider: "codex" });
  });

  it("offers a remote attached to a desk no button and no Disconnect sentence", () => {
    const h = mountAt("providers", {
      env: { isRemote: true, hostCaps: { remoteAgentSignIn: true } },
      snapshot: { providers: [{ id: "codex", connected: true, keepsCliSignIn: true }] },
    });
    const row = h.root.querySelector('[data-id="providerCodexStatus"]')!;
    expect(row.querySelector("button")).toBeNull();
    expect(row.textContent).toContain("This account is connected on this machine.");
    expect(row.textContent).not.toContain("Disconnect");
  });

  it("does not offer Disconnect for an account that needs to sign in again", () => {
    const h = mountAt("providers", { snapshot: { providers: [{ id: "codex", connected: true, needsLogin: true, keepsCliSignIn: true }] } });
    expect(h.root.querySelector(`${deskRow("Codex")} .settings-action`)!.textContent).toBe("Sign in again");
  });
});

describe("CLI update actions", () => {
  const providers = [
    { id: "codex", connected: true, cliVersion: "0.149.0", latestCliVersion: "0.153.4",
      updateAvailable: true, cliUpdate: { status: "idle" } },
    { id: "claude", connected: true, cliVersion: "2.1.0", latestCliVersion: "2.1.263",
      updateAvailable: true, cliUpdate: { status: "idle" } },
  ];

  it.each([false, true])("renders actions and their live outcomes (remote=%s)", (isRemote) => {
    const h = mountAt("providers", { env: { isRemote }, snapshot: { providers } });
    for (const suffix of ["Codex", "Claude"]) {
      const action = h.root.querySelector(`[data-id="aboutUpdate${suffix}"] button`) as HTMLButtonElement;
      expect(action).toBeTruthy();
      action.click();
      expect(h.types()).toContain("update" + suffix);
    }
    h.surface.update({ providers: providers.map((p) => ({ ...p, cliUpdate: { status: "running", message: "Updating on the host…" } })) });
    expect(h.root.textContent).toContain("Updating on the host…");
    expect((h.root.querySelector('[data-id="aboutUpdateCodex"] button') as HTMLButtonElement).disabled).toBe(true);
    h.surface.update({ providers: providers.map((p) => ({ ...p, cliVersion: "9.0.0", cliUpdate: { status: "failed", message: "Update failed: permission denied" } })) });
    expect(h.root.textContent).toContain("Update failed: permission denied");
    expect(h.root.querySelector('[data-id="aboutUpdateCodex"]')?.textContent).toContain("v9.0.0");
    expect((h.root.querySelector('[data-id="aboutUpdateCodex"] button') as HTMLButtonElement).disabled).toBe(false);
  });

  it("keeps focus and the answer on the row that was tapped, never on search", () => {
    // On a phone, tapping Update moved focus to "Search settings" (the button
    // it was on became disabled), which opened the keyboard, and the result
    // appeared in a separate row below, out of view (owner, 2026-12-06).
    const h = mountAt("providers", { env: { isRemote: true }, snapshot: { providers } });
    const doc = h.window.document as unknown as Document;
    const row = () => h.root.querySelector('[data-id="aboutUpdateClaude"]');
    const status = () => h.root.querySelector('[data-id="aboutClaudeUpdateStatus"]');
    const action = row()!.querySelector("button") as HTMLButtonElement;
    action.focus(); action.click();
    const claude = (patch: Record<string, unknown>) =>
      providers.map((p) => p.id === "claude" ? { ...p, ...patch } : p);

    h.surface.update({ providers: claude({ cliUpdate: { status: "running", message: "Updating Claude Code CLI… This may take a few minutes." } }) });
    expect(doc.activeElement).toBe(row());
    expect(row()!.textContent).toContain("Updating Claude Code CLI");
    expect(status()).toBeNull();

    h.surface.update({ providers: claude({ cliUpdate: { status: "failed",
      message: "Claude Code CLI is still on v2.1.0. The update to v2.1.263 did not take effect." } }) });
    expect(doc.activeElement).toBe(row());
    expect(row()!.textContent).toContain("did not take effect");
    expect(row()!.querySelector("button")).toBeTruthy();

    h.surface.update({ providers: claude({ cliVersion: "2.1.263", updateAvailable: false,
      cliUpdate: { status: "succeeded", message: "Update completed · Claude Code CLI v2.1.263" } }) });
    expect(row()).toBeNull();
    expect(status()!.textContent).toContain("Update completed");
    expect((doc.activeElement as HTMLElement | null)?.id).not.toBe("settings-search");
    expect(doc.activeElement?.tagName).not.toBe("INPUT");
  });

  it("says which version is installed and which is available, on Providers", () => {
    // It used to live in About, titled "Update Codex CLI" with no version
    // anywhere near it, while Providers -- the page a person opens to think
    // about Codex, and the page the release notes name -- said nothing about
    // the CLI at all.
    const h = mountAt("providers", { snapshot: { providers: [
      { id: "codex", connected: true, cliVersion: "0.152.1", latestCliVersion: "0.153.4",
        updateAvailable: true, cliUpdate: { status: "idle" } },
      { id: "claude", connected: true, cliVersion: "2.1.0", latestCliVersion: "2.1.263",
        updateAvailable: true, cliUpdate: { status: "idle" } },
    ] } });
    const codex = h.root.querySelector('[data-id="aboutUpdateCodex"]')?.textContent || "";
    expect(codex).toContain("v0.152.1");
    expect(codex).toContain("v0.153.4 is available");
    const claude = h.root.querySelector('[data-id="aboutUpdateClaude"]')?.textContent || "";
    expect(claude).toContain("v2.1.0");
    expect(claude).toContain("v2.1.263 is available");
  });

  it("does not offer to update a Codex that is already current", () => {
    // Reported from a phone: the page offered "Update Codex CLI" next to a
    // Codex that had just been updated to the pinned version. The operation
    // it offers stops your sessions for minutes, so an offer with nothing
    // behind it is worse than silence.
    const current = { id: "codex", connected: true, cliVersion: "0.153.4",
      latestCliVersion: "0.153.4", updateAvailable: false, cliUpdate: { status: "idle" } };
    const h = mountAt("providers", { snapshot: { providers: [current] } });
    expect(h.root.querySelector('[data-id="aboutUpdateCodex"]')).toBeNull();

    // The outcome of the update that made it current still shows, on its own
    // row -- what goes away is the offer, not the answer.
    h.surface.update({ providers: [{ ...current,
      cliUpdate: { status: "succeeded", message: "Update completed · Codex CLI v0.153.4" } }] });
    expect(h.root.querySelector('[data-id="aboutUpdateCodex"]')).toBeNull();
    expect(h.root.textContent).toContain("Update completed · Codex CLI v0.153.4");

    // A failure keeps the retry where the failure is.
    h.surface.update({ providers: [{ ...current,
      cliUpdate: { status: "failed", message: "Update failed: permission denied" } }] });
    expect(h.root.querySelector('[data-id="aboutUpdateCodex"] button')).toBeTruthy();
  });

  it("holds Claude to the same rule as Codex", () => {
    // Claude was briefly the exception -- always offered, because nothing told
    // us what its current version was. The owner caught it offering to update
    // a CLI whose own "Update completed - Claude Code CLI v2.1.263" line sat
    // directly underneath. The host pins a Claude version now, so there is no
    // exception left to get wrong.
    const current = { id: "claude", connected: true, cliVersion: "2.1.263",
      latestCliVersion: "2.1.263", updateAvailable: false, cliUpdate: { status: "idle" } };
    const h = mountAt("providers", { snapshot: { providers: [current] } });
    expect(h.root.querySelector('[data-id="aboutUpdateClaude"]')).toBeNull();

    // Exactly the shape the report showed: updated a moment ago, outcome on
    // screen, and no second offer beside it.
    h.surface.update({ providers: [{ ...current,
      cliUpdate: { status: "succeeded", message: "Update completed · Claude Code CLI v2.1.263" } }] });
    expect(h.root.querySelector('[data-id="aboutUpdateClaude"]')).toBeNull();
    expect(h.root.textContent).toContain("Update completed · Claude Code CLI v2.1.263");

    // Behind the pin, it is offered again.
    h.surface.update({ providers: [{ ...current, cliVersion: "2.1.0", updateAvailable: true,
      cliUpdate: { status: "idle" } }] });
    expect(h.root.querySelector('[data-id="aboutUpdateClaude"] button')).toBeTruthy();
  });

  it.each([false, true])("hides absent providers and unsupported old hosts (remote=%s)", (isRemote) => {
    const h = mountAt("providers", { env: { isRemote }, snapshot: { providers: [
      { ...providers[0], connected: false }, { id: "claude", connected: true },
    ] } });
    expect(h.root.querySelector('[data-id="aboutUpdateCodex"]')).toBeNull();
    expect(h.root.querySelector('[data-id="aboutUpdateClaude"]')).toBeNull();
  });
});

describe("Providers refresh", () => {

  it("offers Refresh above the rows and asks the host on open", () => {
    const { root, types } = mountAt("providers");
    const button = root.querySelector(".settings-head-actions .settings-refresh") as HTMLButtonElement;
    expect(button).toBeTruthy();
    expect(button.textContent).toBe("Refresh");
    expect(button.disabled).toBe(false);
    // Opening the page IS the request — that is the half the owner asked for
    // alongside the button.
    expect(types()).toEqual(["refreshProviders"]);
  });

  it("posts a refresh when the button is clicked", () => {
    const { window, root, posted, types } = mountAt("providers");
    posted.length = 0;
    const button = root.querySelector(".settings-refresh") as HTMLElement;
    button.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(types()).toEqual(["refreshProviders"]);
  });

  it("says it is checking, driven only by what the host reports", () => {
    const { root, surface } = mountAt("providers");
    expect((root.querySelector(".settings-refresh") as HTMLButtonElement).disabled).toBe(false);
    surface.update({ providersChecking: true });
    const busy = root.querySelector(".settings-refresh") as HTMLButtonElement;
    expect(busy.textContent).toBe("Checking…");
    expect(busy.disabled).toBe(true);
    expect(busy.getAttribute("aria-busy")).toBe("true");
    surface.update({ providersChecking: false });
    const idle = root.querySelector(".settings-refresh") as HTMLButtonElement;
    expect(idle.textContent).toBe("Refresh");
    expect(idle.disabled).toBe(false);
    expect(idle.getAttribute("aria-busy")).toBeNull();
  });

  it("does not re-ask on every repaint, and asks again on a fresh visit", () => {
    const { posted, types, surface } = mountAt("providers");
    expect(types()).toEqual(["refreshProviders"]);
    // Host updates repaint the surface; a latch that leaked here would loop,
    // because the answer to a refresh is itself a providerState update.
    surface.update({ providers: [{ id: "grok", connected: true }] });
    surface.update({ providersChecking: true });
    surface.update({ providersChecking: false });
    expect(types()).toEqual(["refreshProviders"]);

    posted.length = 0;
    surface.setCategory("general");
    expect(types()).toEqual([]);
    surface.setCategory("providers");
    expect(types()).toEqual(["refreshProviders"]);
  });

  it("stays off the remote, where provider probing is the desk's business", () => {
    const { root, types } = mountAt("providers", { env: { isRemote: true } });
    expect(root.querySelector(".settings-refresh")).toBeNull();
    expect(types()).toEqual([]);
    // The rows themselves still render — a phone reads provider state, it just
    // cannot make the desk go looking. This host does not advertise
    // remoteAgentSignIn, so it is the read-only half of the pair.
    expect(root.querySelector('[data-id="providerGrokStatus"]')).toBeTruthy();
  });

  const signInCaps = { hostCaps: { relocateView: false, showOutput: false, toggleDevTools: true, remoteAgentSignIn: true } };

  it("offers Connect on a remote, and never Sign out", () => {
    // `runGrokLogin` from a remote is the headless device-code flow, so a phone
    // or a cloud environment can connect an agent from the page that lists them
    // — not only from the onboarding card. Signing OUT stays desk-only.
    const disconnected = mountAt("providers", {
      env: { isRemote: true, ...signInCaps },
      snapshot: { providers: [{ id: "grok", connected: false }] },
    });
    const action = disconnected.root.querySelector('[data-id="providerGrokRemote"] button');
    expect(action?.textContent).toBe("Connect");
    (action as HTMLButtonElement).click();
    expect(disconnected.types()).toContain("runGrokLogin");

    const connected = mountAt("providers", {
      env: { isRemote: true, ...signInCaps },
      snapshot: { providers: [{ id: "grok", connected: true }] },
    });
    expect(connected.root.querySelector('[data-id="providerGrokRemote"]')).toBeNull();
    expect(connected.root.querySelector('[data-id="providerGrokStatus"]')).toBeTruthy();
    expect(connected.root.querySelector('[data-id="providerGrokStatus"] button')).toBeNull();
  });

  it("offers Sign out on a cloud environment, where the remote is the only surface", () => {
    // `logout` is host-local everywhere else: it revokes a credential every
    // surface on that machine shares, and a phone must not do that to a desk.
    // A cloud box has no other surface, so a credential you can grant and never
    // revoke is the worse answer (owner, 2026-08-30).
    const cloudCaps = {
      hostCaps: {
        relocateView: false, showOutput: false, toggleDevTools: true,
        remoteAgentSignIn: true, remoteAgentSignOut: true,
      },
    };
    const h = mountAt("providers", {
      env: { isRemote: true, ...cloudCaps },
      snapshot: { providers: [{ id: "grok", connected: true }] },
    });
    const action = h.root.querySelector('[data-id="providerGrokRemote"] button');
    expect(action?.textContent).toBe("Sign out");
    (action as HTMLButtonElement).click();
    expect(h.types()).toContain("logout");
  });

  it("still refuses Sign out on a remote attached to a DESK", () => {
    // The desk keeps its read-only row: same page, same provider, no button.
    const h = mountAt("providers", {
      env: {
        isRemote: true,
        hostCaps: {
          relocateView: false, showOutput: false, toggleDevTools: true,
          remoteAgentSignIn: true,
        },
      },
      snapshot: { providers: [{ id: "grok", connected: true }] },
    });
    expect(h.root.querySelector('[data-id="providerGrokRemote"]')).toBeNull();
    expect(h.root.querySelector('[data-id="providerGrokStatus"] button')).toBeNull();
  });

  it("keeps the read-only row against a host that cannot sign in for a remote", () => {
    // The relay serves the client, so the client is always as new as the deploy
    // while the extension is whatever the user installed. A host from before
    // `remoteAgentSignIn` DROPS runGrokLogin silently — a Connect button there
    // would do nothing at all, which is worse than the row it replaced.
    const old = mountAt("providers", {
      env: { isRemote: true },
      snapshot: { providers: [{ id: "grok", connected: false }] },
    });
    expect(old.root.querySelector('[data-id="providerGrokRemote"]')).toBeNull();
    const status = old.root.querySelector('[data-id="providerGrokStatus"]');
    expect(status?.textContent).toContain("Connect on the computer running this workspace, then return here.");
    expect(status?.querySelector("button")).toBeNull();
  });

  it("stays off a host that never reported its providers", () => {
    const { root, types } = mountAt("providers", { env: { providersKnown: false } });
    expect(root.querySelector(".settings-refresh")).toBeNull();
    expect(types()).toEqual([]);
  });

  it("belongs to the Providers page alone", () => {
    const { root, types } = mountAt("general");
    expect(root.querySelector(".settings-refresh")).toBeNull();
    expect(types()).toEqual([]);
  });
});

describe("GitHub connection row", () => {
  const githubCaps = {
    hostCaps: {
      relocateView: false, showOutput: false, toggleDevTools: true,
      remoteGithubSignIn: true, remoteGithubToken: true,
    },
  };

  it("stays hidden until the githubState frame arrives", () => {
    const { root } = mountAt("providers");
    expect(root.querySelector('[data-id="githubConnection"]')).toBeNull();
  });

  it("renders not connected, connected, and connected-but-broken", () => {
    const missing = mountAt("providers", {
      snapshot: { githubState: { connected: false, cliPresent: true } },
    });
    const missingRow = missing.root.querySelector('[data-id="githubConnection"]') as HTMLElement;
    expect(missingRow).toBeTruthy();
    expect(missingRow.textContent).toMatch(/Connect GitHub/);
    expect(missingRow.querySelector(".settings-github-connect")?.textContent)
      .toBe("Connect with GitHub CLI");
    expect(missingRow.querySelector(".settings-github-advanced")?.textContent)
      .toBe("Use a token instead");
    expect(missingRow.querySelector(".settings-github-token")).toBeNull();
    expect(missingRow.querySelector(".settings-github-flow")).toBeNull();

    const ok = mountAt("providers", {
      snapshot: {
        githubState: { connected: true, login: "phuryn", cliPresent: true },
      },
    });
    const okRow = ok.root.querySelector('[data-id="githubConnection"]') as HTMLElement;
    expect(okRow.textContent).toMatch(/@phuryn/);
    expect(okRow.querySelector("button")?.textContent).toBe("Sign out");

    const broken = mountAt("providers", {
      snapshot: {
        githubState: { connected: false, envTokenInForce: true, error: true, cliPresent: true },
      },
    });
    const brokenRow = broken.root.querySelector('[data-id="githubConnection"]') as HTMLElement;
    expect(brokenRow.textContent).toMatch(/GH_TOKEN/);
    expect(brokenRow.textContent).toMatch(/not working/);
    expect(brokenRow.querySelector(".settings-github-connect")?.textContent)
      .toBe("Connect with GitHub CLI");
  });

  it("lets a remote connect when the host advertised remoteGithubSignIn, and signs out only on a cloud host", () => {
    const disconnected = mountAt("providers", {
      env: { isRemote: true, ...githubCaps },
      snapshot: { githubState: { connected: false, cliPresent: true } },
    });
    const connect = disconnected.root.querySelector('[data-id="githubConnectionRemote"] .settings-github-connect');
    expect(connect?.textContent).toBe("Connect with GitHub CLI");
    (connect as HTMLButtonElement).click();
    expect(disconnected.posted).toContainEqual({
      type: "setupGithubCli", action: "auth", surface: "settings",
    });
    expect(disconnected.root.querySelector(".settings-github-flow")).toBeTruthy();
    expect(disconnected.root.querySelector(".settings-github-connect")).toBeNull();
    const open = disconnected.root.querySelector(".settings-github-flow-open");
    expect(open).toBeNull();

    const deskRemote = mountAt("providers", {
      env: { isRemote: true, ...githubCaps },
      snapshot: {
        githubState: { connected: true, login: "phuryn", cliPresent: true },
      },
    });
    expect(deskRemote.root.querySelector('[data-id="githubConnectionRemote"]')).toBeNull();
    expect(deskRemote.root.querySelector('[data-id="githubConnectionStatus"]')).toBeTruthy();

    const cloud = mountAt("providers", {
      env: {
        isRemote: true,
        hostCaps: { ...githubCaps.hostCaps, remoteAgentSignOut: true },
      },
      snapshot: {
        githubState: { connected: true, login: "phuryn", cliPresent: true },
      },
    });
    const signOut = cloud.root.querySelector('[data-id="githubConnectionRemote"] button');
    expect(signOut?.textContent).toBe("Sign out");
    (signOut as HTMLButtonElement).click();
    expect(cloud.posted).toContainEqual({ type: "githubSignOut" });
  });
});

describe("settings update() skips an unchanged snapshot", () => {
  it("does not rebuild the DOM when the displayed snapshot is identical", () => {
    const { root, surface } = mountAt("general", { snapshot: { appPurpose: "coding" } });
    const shell = root.querySelector(".settings-shell");
    expect(shell).toBeTruthy();
    surface.update({ showThinking: false, voiceConfigured: false });
    expect(root.querySelector(".settings-shell")).toBe(shell);
  });

  it("rebuilds when a displayed value actually changes", () => {
    const { root, surface } = mountAt("general", { snapshot: { appPurpose: "coding" } });
    const shell = root.querySelector(".settings-shell");
    surface.update({ showThinking: true });
    const next = root.querySelector(".settings-shell");
    expect(next).toBeTruthy();
    expect(next).not.toBe(shell);
    expect(root.querySelector('[data-id="showThinking"] .settings-switch')?.classList.contains("on")).toBe(true);
  });

  it("defers a real repaint while the phone category menu is focused", () => {
    const window = new Window({ url: "https://localhost/" });
    (window as unknown as { matchMedia: (q: string) => { matches: boolean } }).matchMedia = (query) => ({
      matches: String(query).includes("520px"),
      addEventListener() { /* */ },
      removeEventListener() { /* */ },
      addListener() { /* */ },
      removeListener() { /* */ },
    }) as unknown as { matches: boolean };
    (window as unknown as { eval: (src: string) => void }).eval(settingsSrc);
    const api = (window as unknown as { GrokSettings: ReturnType<typeof loadSettings> }).GrokSettings;
    const doc = window.document as unknown as Document;
    const root = doc.createElement("div");
    doc.body.appendChild(root);
    const surface = api.mount(root, {
      snapshot: api.defaultSnapshot({ appPurpose: "coding" }),
      env: api.defaultEnv(fullEnv()),
      category: "general",
      post: () => { /* */ },
      standalone: true,
    }) as unknown as { update: (s: unknown) => void };
    const select = root.querySelector(".settings-nav-select") as HTMLSelectElement;
    expect(select).toBeTruthy();
    expect(select.hidden).toBe(false);
    select.focus();
    expect(doc.activeElement).toBe(select);
    const shell = root.querySelector(".settings-shell");
    surface.update({ showThinking: true });
    expect(root.querySelector(".settings-shell")).toBe(shell);
    expect(root.querySelector('[data-id="showThinking"] .settings-switch')?.classList.contains("on")).toBe(false);
    select.blur();
    const next = root.querySelector(".settings-shell");
    expect(next).not.toBe(shell);
    expect(root.querySelector('[data-id="showThinking"] .settings-switch')?.classList.contains("on")).toBe(true);
  });
});

describe("settings switch knob theme", () => {
  it("derives the knob from theme tokens, not a raw #fff fallback", () => {
    const css = readFileSync(
      fileURLToPath(new URL("../media/settings.css", import.meta.url)),
      "utf8",
    );
    const match = css.match(/\.settings-switch-knob\s*\{[^}]*\}/);
    expect(match).toBeTruthy();
    expect(match![0]).not.toMatch(/#(?:fff|ffffff)\b/i);
    expect(match![0]).toMatch(/color-mix\s*\(/);
    expect(match![0]).toMatch(/--vscode-/);
  });
});

/**
 * The GitHub token row follows the same gate as the Connect row beside it:
 * can this host sign in to GitHub for a remote at all?
 *
 * It was briefly cloud-only, to match a host policy that was itself briefly
 * cloud-only. Both came back out — a remote that could inject a token can
 * already drive the agent and approve its tool calls on that machine, so the
 * gate protected nothing while removing the narrowest credential we can offer
 * from a phone driving a desk.
 *
 * What these pin is that the CLIENT gate matches the HOST's. Whichever way that
 * decision goes, offering a row the host will refuse is the one shape that is
 * always wrong: it takes the paste and sends a credential across the relay for
 * nothing.
 */
describe("settings: the GitHub token path matches what the host will accept", () => {
  const S = loadSettings();
  const tokenOffered = (env: Record<string, unknown>, githubState: Record<string, unknown>) =>
    S.githubTokenAvailable(
      S.defaultSnapshot({ githubState }),
      S.defaultEnv(env),
    );

  it("offers it locally, where there is also a terminal", () => {
    expect(tokenOffered({ isRemote: false }, { connected: false, cliPresent: true })).toBe(true);
  });

  it("offers it to a remote on a cloud machine — its only way in", () => {
    expect(tokenOffered({
      isRemote: true,
      hostCaps: { remoteGithubSignIn: true, remoteGithubToken: true, remoteAgentSignOut: true },
    }, { connected: false, cliPresent: true })).toBe(true);
  });

  it("offers it to a phone driving a desk too — the host accepts it there", () => {
    expect(tokenOffered({
      isRemote: true,
      hostCaps: { remoteGithubSignIn: true, remoteGithubToken: true, remoteAgentSignOut: false },
    }, { connected: false, cliPresent: true })).toBe(true);
  });

  it("withholds it from a remote whose host cannot sign in to GitHub at all", () => {
    // The honest case: an older host drops `setupGithubCli` and would drop this
    // too, so the row would be a paste that goes nowhere.
    expect(tokenOffered({
      isRemote: true,
      hostCaps: { remoteGithubSignIn: false },
    }, { connected: false, cliPresent: true })).toBe(false);
  });

  it("withholds it from a host that can do the DEVICE flow but not a token", () => {
    // The gap `remoteGithubSignIn` cannot cover. Every host between 4.1.0 and
    // the release that added `githubLoginWithToken` advertises the first and
    // knows nothing of the second, and the relay always serves a client newer
    // than the extension — so this is the ordinary case for anyone who has not
    // updated, not an exotic one. Offering the row there sends a credential
    // across the relay to be dropped in silence.
    expect(tokenOffered({
      isRemote: true,
      hostCaps: { remoteGithubSignIn: true },
    }, { connected: false, cliPresent: true })).toBe(false);
  });

  it("withholds it once GitHub is connected, on every surface", () => {
    expect(tokenOffered({ isRemote: false }, { connected: true, login: "octocat", cliPresent: true }))
      .toBe(false);
    expect(tokenOffered({
      isRemote: true,
      hostCaps: { remoteGithubSignIn: true, remoteAgentSignOut: true },
    }, { connected: true, login: "octocat", cliPresent: true })).toBe(false);
  });

  it("is an advanced second step on the GitHub row, not a sibling row", () => {
    const { root, posted } = mountAt("providers", {
      snapshot: { githubState: { connected: false, cliPresent: true } },
    });
    expect(root.querySelector('[data-id="githubToken"]')).toBeNull();
    const row = root.querySelector('[data-id="githubConnection"]') as HTMLElement;
    expect(row.querySelector(".settings-github-token")).toBeNull();
    const advanced = row.querySelector(".settings-github-advanced") as HTMLButtonElement;
    expect(advanced.textContent).toBe("Use a token instead");
    advanced.click();
    expect(posted.some((m) => m.type === "githubLoginWithToken")).toBe(false);
    expect(root.querySelector(".settings-github-connect")).toBeNull();
    expect(root.querySelector(".settings-github-token")).toBeTruthy();
    expect(root.querySelector(".settings-github-token-input")).toBeTruthy();
  });

  it("the CLI path is two steps: a choice, then a card with a real open link", () => {
    const { root, posted } = mountAt("providers", {
      env: {
        isRemote: true,
        hostCaps: {
          relocateView: false, showOutput: false, toggleDevTools: true,
          remoteGithubSignIn: true,
        },
      },
      snapshot: { githubState: { connected: false, cliPresent: true } },
    });
    const row = root.querySelector('[data-id="githubConnectionRemote"]') as HTMLElement;
    expect(row.querySelector(".settings-github-flow")).toBeNull();
    (row.querySelector(".settings-github-connect") as HTMLButtonElement).click();
    expect(posted).toContainEqual({
      type: "setupGithubCli", action: "auth", surface: "settings",
    });
    expect(root.querySelector(".settings-github-flow")).toBeTruthy();
    expect(root.querySelector(".settings-github-connect")).toBeNull();

    const { root: waiting, surface } = mountAt("providers", {
      env: {
        isRemote: true,
        hostCaps: {
          relocateView: false, showOutput: false, toggleDevTools: true,
          remoteGithubSignIn: true,
        },
      },
      snapshot: { githubState: { connected: false, cliPresent: true } },
    });
    surface.update({
      githubState: {
        connected: false,
        cliPresent: true,
        loginFlow: {
          status: "waiting",
          url: "https://github.com/login/device",
          code: "0D15-6BD9",
        },
      },
    });
    const open = waiting.querySelector(".settings-github-flow-open") as HTMLAnchorElement;
    expect(open).toBeTruthy();
    expect(open.tagName).toBe("A");
    expect(open.getAttribute("href")).toBe("https://github.com/login/device");
    expect(open.target).toBe("_blank");
    expect(waiting.textContent).toContain("0D15-6BD9");
    expect(waiting.querySelector(".settings-github-connect")).toBeNull();
  });

  it("makes 'fine-grained token' a new-tab link in the token step", () => {
    const { root } = mountAt("providers", {
      snapshot: { githubState: { connected: false, cliPresent: true } },
    });
    const advanced = root.querySelector(".settings-github-advanced") as HTMLButtonElement;
    advanced.click();
    const link = root.querySelector(".settings-github-token-link") as HTMLAnchorElement;
    expect(link).toBeTruthy();
    expect(link.textContent).toBe("fine-grained token");
    expect(link.getAttribute("href")).toBe("https://github.com/settings/personal-access-tokens/new");
    expect(link.target).toBe("_blank");
    expect(link.rel).toContain("noopener");
  });

  it("offers Re-check connection on a desk GitHub terminal sign-in", () => {
    const { root, posted } = mountAt("providers", {
      snapshot: { githubState: { connected: false, cliPresent: true } },
    });
    posted.length = 0;
    (root.querySelector(".settings-github-connect") as HTMLButtonElement).click();
    expect(posted).toContainEqual({ type: "setupGithubCli", action: "auth", surface: "settings" });
    const recheck = root.querySelector(".settings-github-flow-recheck") as HTMLButtonElement;
    expect(recheck).toBeTruthy();
    expect(recheck.textContent).toBe("Re-check connection");
    expect(root.querySelector(".settings-github-flow-cancel")?.textContent).toBe("Cancel");
    posted.length = 0;
    recheck.click();
    // The local half only: this asks about GitHub, and proving the agents to
    // answer it is #171 (see the Providers-page describe at the end of this file).
    expect(posted).toContainEqual({ type: "refreshProviders", credentials: false });
    // And ONLY that. The row binder claims any `.settings-action` inside a row
    // as its primary control, so while this button carried that class it fired
    // Connect first and opened a second sign-in terminal behind the refresh.
    expect(posted.some((m) => m.type === "setupGithubCli")).toBe(false);
  });

  it("offers Re-check connection once a desk provider row starts a terminal sign-in", () => {
    const { root, posted } = mountAt("providers", {
      snapshot: {
        providers: [{ id: "grok", connected: true, needsLogin: true }],
      },
    });
    posted.length = 0;
    const connect = root.querySelector('[data-id="providerGrok"] .settings-action') as HTMLButtonElement;
    expect(connect.textContent).toBe("Sign in again");
    connect.click();
    expect(posted).toContainEqual({ type: "runGrokLogin", provider: "grok" });
    expect(root.querySelector('[data-id="providerGrok"] .settings-action')?.textContent)
      .toBe("Connecting…");
    const recheck = root.querySelector(".settings-provider-recheck") as HTMLButtonElement;
    expect(recheck).toBeTruthy();
    expect(recheck.textContent).toBe("Re-check connection");
    expect(root.querySelector(".settings-provider-terminal-cancel")?.textContent).toBe("Cancel");
    posted.length = 0;
    recheck.click();
    expect(posted).toContainEqual({ type: "recheckConnection", provider: "grok" });
  });

  it("does not offer Re-check on a remote GitHub device-code wait", () => {
    const { root } = mountAt("providers", {
      env: {
        isRemote: true,
        hostCaps: {
          relocateView: false, showOutput: false, toggleDevTools: true,
          remoteGithubSignIn: true,
        },
      },
      snapshot: { githubState: { connected: false, cliPresent: true } },
    });
    (root.querySelector(".settings-github-connect") as HTMLButtonElement).click();
    expect(root.querySelector(".settings-github-flow-recheck")).toBeNull();
    expect(root.querySelector(".settings-github-flow-cancel")).toBeTruthy();
  });
});

describe("the connectors header speaks to the surface it is standing on", () => {
  // Rendered on a phone, this section put "On this computer" directly above
  // "on the machine running this workspace" -- two different machines named
  // in two adjacent lines -- and then spent three of the paragraph's seven
  // sentences on what Disconnect does, to a reader who had not pressed it and
  // who on the read-only remote cannot press it at all. Seven lines of
  // callout before the first connector.
  const MCP_CAPS = { hostCaps: { mcpSettings: true, relocateView: false, showOutput: false, toggleDevTools: true } };
  const CONNECTORS = [
    { id: "linear", name: "Linear", auth: "oauth", connected: true, description: "Issues and projects." },
  ];

  function header(env: Record<string, unknown>, snapshot: Record<string, unknown> = {}) {
    const { root } = mountAt("connectors", {
      env: { ...MCP_CAPS, ...env },
      snapshot: { appPurpose: "coding", mcpConnectors: CONNECTORS, ...snapshot },
    });
    const catalog = root.querySelector('[data-id="connectorsCatalog"]') as HTMLElement;
    return {
      heading: (root.querySelector(".settings-group")?.textContent || "").trim(),
      blurb: (catalog?.querySelector(".settings-mcp-warning")?.textContent || "").trim(),
      disconnectTitle: (catalog?.querySelector(".settings-connector-action") as HTMLElement)?.title || "",
    };
  }

  it("names the machine the connectors are actually on", () => {
    expect(header({}).heading).toBe("On this computer");
    // A phone is not that computer, and the blurb underneath always knew it.
    expect(header({ isRemote: true, isDesktop: false }, { mcpRemoteConnect: true }).heading)
      .toBe("On the workspace machine");
    expect(header({ isRemote: true, isDesktop: false }, { mcpRemoteConnect: false }).heading)
      .toBe("On the workspace machine");
  });

  it("says where the sign-in happens and where the credential lands", () => {
    expect(header({}).blurb).toMatch(/Credentials stay on this machine\.$/);
    // The remote copy this replaces put three referents in two sentences --
    // "the machine running this workspace", "this device", "here" -- so
    // "approve access on this device" read as the host when it means the
    // phone. window.open runs in the browser you are holding; only the
    // credential travels.
    const remote = header({ isRemote: true, isDesktop: false }, { mcpRemoteConnect: true }).blurb;
    expect(remote).toMatch(/Sign-in opens in this browser/);
    expect(remote).toMatch(/saved on that machine, not on this one\.$/);
    expect(remote).not.toMatch(/this device/);
  });

  it("shows the supported agents on the desk and phone", () => {
    const providers = [{ id: "agy", clientMcp: true }, { id: "muse", clientMcp: true }];
    for (const blurb of [header({}, { providers }).blurb, header({ isRemote: true }, { providers, mcpRemoteConnect: true }).blurb]) {
      expect(blurb).toContain("Grok, Codex, Claude, Antigravity, and Muse Code");
      expect(blurb).toContain("Muse Code requires workspace trust, which is on by default.");
      expect(blurb).not.toContain("DeepSeek");
    }
    const withDeepSeek = [...providers, { id: "deepseek", clientMcp: true }];
    for (const blurb of [header({}, { providers: withDeepSeek }).blurb, header({ isRemote: true }, { providers: withDeepSeek, mcpRemoteConnect: true }).blurb]) {
      expect(blurb).toContain("DeepSeek also uses connectors that pass a startup check");
    }
  });

  it("does not explain Disconnect to someone who has not pressed it", () => {
    for (const surface of [
      header({}),
      header({ isRemote: true, isDesktop: false }, { mcpRemoteConnect: true }),
      // And least of all here, where there is no Disconnect button at all.
      header({ isRemote: true, isDesktop: false }, { mcpRemoteConnect: false }),
    ]) {
      expect(surface.blurb).not.toMatch(/Disconnect/);
      expect(surface.blurb.split(/(?<=\.)\s+/).length).toBeLessThanOrEqual(3);
    }
    // It moved to the button, which is where it is read at the moment it
    // applies. The other half of it -- "applies to new conversations and when
    // you reopen one" -- is already in every row's own description.
    expect(header({}).disconnectTitle).toMatch(/already running sessions remain available/);
  });
});

describe("the Previous-prompt row (#150)", () => {
  it("carries a host message off-remote, because the VS Code settings tab has no apply", () => {
    const api = loadSettings() as any;
    const row = api.ROWS.find((r: { id: string }) => r.id === "promptNav");
    expect(row).toBeTruthy();
    // On a remote the chat page IS the settings page, so `commit` calls
    // chat.js's apply directly and the change never needs to become a message.
    expect(row.localOnly(undefined, api.defaultEnv({ isRemote: true }))).toBe(true);
    // On a desk it must NOT be local-only. VS Code opens Settings as its own
    // webview, where `commit` has no `apply` to call - so a local-only row with
    // no message dispatches to nothing at all, and the switch flips On while
    // the button never appears and the value is forgotten on reopen.
    expect(row.localOnly(undefined, api.defaultEnv({ isRemote: false }))).toBe(false);
    expect(row.message(true)).toEqual({ type: "setPromptNav", value: true });
    // And it stays reachable everywhere. Hiding it off-remote is the other way
    // to make this consistent, and the wrong one: the IDEs are where it is
    // actually tested.
    expect(row.visible).toBeUndefined();
  });

  it("sits in General, immediately above the compaction settings", () => {
    // It started under Advanced while it was experimental. It is on by
    // default now, so the place it is looked for is the same list as every
    // other everyday toggle -- and Advanced is where a person goes to change
    // something they already know exists.
    const api = loadSettings() as any;
    const general = api.ROWS
      .filter((r: { category: string }) => r.category === "general")
      .map((r: { id: string }) => r.id);
    const at = general.indexOf("promptNav");
    expect(at).toBeGreaterThan(-1);
    // The neighbour is named rather than the index, so inserting a row
    // above this pair does not fail a test about something else.
    expect(general.slice(at + 1, at + 4)).toEqual(["autoCompactEnabled", "autoCompactAt", "thumbsFeedback"]);
  });

  it("is on by default in all four places a default lives, and no longer says Experimental", () => {
    const api = loadSettings() as any;
    const row = api.ROWS.find((r: { id: string }) => r.id === "promptNav");
    expect(row.defaultValue).toBe(true);
    expect(api.defaultSnapshot().promptNav).toBe(true);
    // Four separate defaults, and flipping only the visible ones is how a
    // feature ends up on in VS Code and off in the desktop app. The renderer's
    // own remote fallback lives in prompt-navigation.dom.test.ts, which is
    // where the storage semantics can actually be exercised.
    const pkg = JSON.parse(readFileSync(
      fileURLToPath(new URL("../package.json", import.meta.url)), "utf8",
    ));
    const contributed = pkg.contributes.configuration.properties["grok.promptNav"];
    expect(contributed.default).toBe(true);
    const desktopDefaults = readFileSync(
      fileURLToPath(new URL("../src/desktop/config-store.ts", import.meta.url)), "utf8",
    );
    expect(desktopDefaults).toMatch(/"grok\.promptNav":\s*true,/);
    const sidebarSrc = readFileSync(
      fileURLToPath(new URL("../src/sidebar.ts", import.meta.url)), "utf8",
    );
    expect(sidebarSrc).not.toMatch(/promptNav",\s*false\)/);

    // The word is gone from both places a person reads it.
    expect(row.title).toBe("Previous prompt button");
    const description = manifestLabel(contributed.markdownDescription);
    expect(description).not.toMatch(/%/);
    expect(description).not.toMatch(/Experimental/i);
    expect(description).not.toMatch(/Off by default/i);
  });
});

describe("host-backed compaction settings", () => {
  const disabled = { enabled: false, tokens: 300_000 };
  const toggle = '[data-id="autoCompactEnabled"] .settings-switch';
  const preset = '[data-id="autoCompactAt"] select';

  it("posts from the standalone Settings page and enables the preset from host state", () => {
    const h = mountAt("general", { env: { isDesktop: false }, snapshot: { autoCompactSettings: disabled } });
    const select = () => h.root.querySelector<HTMLSelectElement>(preset)!;
    expect(select().disabled).toBe(true);
    expect(select().value).toBe("300000");
    expect([...select().options].map(option => option.textContent)).toEqual([
      "200K tokens", "300K tokens", "400K tokens", "500K tokens", "750K tokens",
    ]);
    click(h.window, h.root.querySelector(toggle)!);
    expect(h.posted).toContainEqual({ type: "setAutoCompact", key: "enabled", value: true });
    h.surface.update({ autoCompactSettings: { enabled: true, tokens: 400_000 } });
    expect(select().disabled).toBe(false);
    expect(select().value).toBe("400000");
  });

  it.each([false, true])("mirrors host changes and posts from the chat overlay (remote=%s)", remote => {
    const h = bootWebview({ remote });
    seedChat(h, { autoCompactSettings: disabled });
    openSettings(h);
    expect(h.doc.querySelector(toggle)?.getAttribute("aria-checked")).toBe("false");
    dispatch(h.window, { type: "autoCompactSettings", value: { enabled: true, tokens: 500_000 } });
    const select = h.doc.querySelector<HTMLSelectElement>(preset)!;
    expect(select.value).toBe("500000");
    select.value = "750000";
    select.dispatchEvent(new h.window.Event("change"));
    expect(h.posted).toContainEqual({ type: "setAutoCompact", key: "tokens", value: 750_000 });
  });

  it("hides host-backed controls when an old remote host omits the setting", () => {
    const h = bootWebview({ remote: true });
    seedChat(h);
    openSettings(h);
    expect(h.doc.querySelector('[data-id="promptNav"]')).toBeTruthy();
    expect(h.doc.querySelector(toggle)).toBeNull();
    expect(h.doc.querySelector(preset)).toBeNull();
  });

  it("validates both desktop setters", () => {
    for (const msg of [
      { type: "setAutoCompact", key: "enabled", value: false },
      { type: "setAutoCompact", key: "tokens", value: 300_000 },
    ]) expect(parseWebviewMsg(msg)).toEqual(msg);
    for (const msg of [
      { type: "setAutoCompact", key: "enabled", value: 1 },
      { type: "setAutoCompact", key: "tokens", value: 300_001 },
      { type: "setAutoCompact", key: "other", value: true },
    ]) expect(parseWebviewMsg(msg)).toBeNull();
  });
});


describe("every desktop toggle reaches the desktop host", () => {
  it.each(["grok", "codex", "claude"])("accepts the %s config open, read, save and restart messages", (provider) => {
    const api = loadSettings();
    const window = new Window();
    const container = window.document.createElement("div");
    const posted: unknown[] = [];
    const mounted = api.mount(container as unknown as Element, {
      standalone: true, category: "providers",
      env: { hostCaps: { editProviderConfigFiles: true, editProjectFiles: true } },
      post: (msg: unknown) => posted.push(msg),
    });
    (container.querySelector(`[data-provider="${provider}"]`) as any).click();
    expect(posted).toContainEqual({ type: "openProviderConfig", provider });
    for (const message of [
      posted.at(-1),
      { type: "readProviderConfig", provider, requestId: "read" },
      { type: "writeProviderConfig", provider, requestId: "create", text: "{}", stamp: { mtimeMs: 0, size: -1 }, expectedAbsPath: "/home/user/config" },
      { type: "restartProviderSession", provider, sessionId: "current" },
    ]) expect(parseWebviewMsg(message)).not.toBeNull();
    mounted.dispose();
    window.happyDOM.abort();
  });

  it("rejects malformed provider config messages at the desktop boundary", () => {
    for (const type of ["openProviderConfig", "readProviderConfig", "writeProviderConfig", "restartProviderSession"]) {
      for (const provider of [undefined, "__proto__", "../auth.json", "other"]) expect(parseWebviewMsg({ type, provider })).toBeNull();
    }
    expect(parseWebviewMsg({ type: "writeProviderConfig", provider: "grok", text: "", expectedAbsPath: "/tmp/config" })).toBeNull();
    expect(parseWebviewMsg({ type: "restartProviderSession", provider: "grok" })).toBeNull();
  });

  // The desktop app drops any webview message its validator does not list,
  // silently. VS Code has no such gate and a phone applies local-only rows
  // without posting, so a toggle can work on three surfaces and be dead on
  // the fourth — setExpandDiffCard was, for one commit. This walks the rows
  // the desktop actually shows and posts each one through that gate.
  it("accepts the message of every visible toggle row", () => {
    const api = loadSettings() as any;
    const snapshot = { ...api.defaultSnapshot(), appPurpose: "coding" };
    const env = { isRemote: false, isDesktop: true };
    const toggles = api.visibleRows(snapshot, env)
      .filter((r: any) => r.kind === "toggle" && typeof r.message === "function"
        && !(typeof r.localOnly === "function" && r.localOnly(snapshot, env)));
    expect(toggles.length).toBeGreaterThan(5);
    for (const row of toggles) {
      expect(parseWebviewMsg(row.message(true)), row.id).not.toBeNull();
    }
  });
});

describe("Show turn duration across settings surfaces", () => {
  it("posts the default-off switch from the standalone IDE settings page in Knowledge work", () => {
    const api = loadSettings();
    const w = new Window({ url: "https://localhost/" });
    const sent: unknown[] = [];
    const surface = api.mount(w.document.body as unknown as Element, {
      snapshot: api.defaultSnapshot(),
      env: api.defaultEnv({ isRemote: false, isDesktop: false }),
      post: (msg: unknown) => sent.push(msg),
    });
    const row = w.document.querySelector('[data-id="showTurnDuration"]')!;
    expect(row.textContent).toContain("Show turn duration");
    expect(row.textContent).toContain("Show how long each reply took. Time spent waiting for your approval or answer is left out.");
    const toggle = row.querySelector(".settings-switch") as any;
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    toggle.click();
    expect(sent).toContainEqual({ type: "setShowTurnDuration", value: true });
    surface.dispose();
  });

  it("offers the remote row only when the host sends durations", () => {
    const h = bootWebview({ remote: true });
    seedChat(h);
    openSettings(h);
    expect(h.doc.querySelector('[data-id="expandDiffCard"]')).not.toBeNull();
    expect(h.doc.querySelector('[data-id="showTurnDuration"]')).toBeNull();

    const current = bootWebview({ remote: true });
    seedChat(current, { showTurnDuration: false });
    openSettings(current);
    expect(current.doc.querySelector('[data-id="showTurnDuration"]')).not.toBeNull();
  });

  it("toggles existing remote replies locally and keeps its choice on reconnect", () => {
    const h = bootWebview({ remote: true });
    seedChat(h, { showTurnDuration: true });
    dispatch(h.window, { type: "agentStart" });
    dispatch(h.window, { type: "messageChunk", text: "Reply." });
    dispatch(h.window, { type: "agentEnd", durationMs: 2_000 });
    const duration = h.doc.querySelector(".msg-duration")!;
    expect(duration.textContent).toBe("Worked for 2s");
    expect(h.doc.body.classList.contains("show-turn-duration")).toBe(false);

    openSettings(h);
    click(h.window, h.doc.querySelector('[data-id="showTurnDuration"] .settings-switch')!);
    expect(h.posted.filter((m) => m.type === "setShowTurnDuration")).toEqual([]);
    expect(h.window.localStorage.getItem("grok.remote.showTurnDuration")).toBe("true");
    seedChat(h, { showTurnDuration: false });
    dispatch(h.window, { type: "showTurnDuration", value: false });
    expect(h.doc.querySelector(".msg-duration")).toBe(duration);
    expect(h.doc.body.classList.contains("show-turn-duration")).toBe(true);

    const reopened = bootWebview({
      remote: true,
      beforeScripts: (w) => w.localStorage.setItem("grok.remote.showTurnDuration", h.window.localStorage.getItem("grok.remote.showTurnDuration")!),
    });
    expect(reopened.doc.body.classList.contains("show-turn-duration")).toBe(true);
  });
});

describe("Expand diff card across settings surfaces", () => {
  it("keeps the two coding-only rows together after tool details on every surface", () => {
    const api = loadSettings() as any;
    const row = api.ROWS.find((r: { id: string }) => r.id === "expandDiffCard");
    expect(row).toMatchObject({ category: "general", title: "Expand diff card", defaultValue: false });
    expect(api.defaultSnapshot().expandDiffCard).toBe(false);
    for (const env of [
      { isRemote: true, hostCaps: { remoteChatDetailSettings: true } }, { isRemote: false, isDesktop: true },
      ...["VS Code", "Cursor", "Antigravity"].map((hostName) => ({ isRemote: false, isDesktop: false, hostName })),
    ]) {
      const surface = api.defaultEnv(env);
      expect(row.localOnly(undefined, surface)).toBe(env.isRemote);
      const ids = api.visibleRows(api.defaultSnapshot({ appPurpose: "coding" }), surface).map((r: any) => r.id);
      expect(ids.indexOf("showTurnDiffSummary")).toBe(ids.indexOf("expandCommandOutputs") + 1);
      expect(ids.indexOf("expandDiffCard")).toBe(ids.indexOf("showTurnDiffSummary") + 1);
      expect(api.visibleRows(api.defaultSnapshot(), surface).map((r: any) => r.id)).not.toContain("showTurnDiffSummary");
      expect(api.visibleRows(api.defaultSnapshot(), surface).map((r: any) => r.id)).not.toContain("expandDiffCard");
    }
    expect(row.message(true)).toEqual({ type: "setExpandDiffCard", value: true });
  });

  it("posts from a standalone IDE settings page with no chat apply callback", () => {
    const api = loadSettings();
    const w = new Window({ url: "https://localhost/" });
    const sent: unknown[] = [];
    const surface = api.mount(w.document.body as unknown as Element, {
      snapshot: api.defaultSnapshot({ appPurpose: "coding" }),
      env: api.defaultEnv({ isRemote: false, isDesktop: false }),
      post: (m: unknown) => sent.push(m),
    });
    const toggle = () => w.document.querySelector('[data-id="expandDiffCard"] .settings-switch') as any;
    expect(toggle().disabled).toBe(false);
    (w.document.querySelector('[data-id="showTurnDiffSummary"] .settings-switch') as any).click();
    expect(sent).toContainEqual({ type: "setShowTurnDiffSummary", value: false });
    expect(toggle().disabled).toBe(true);
    (w.document.querySelector('[data-id="showTurnDiffSummary"] .settings-switch') as any).click();
    expect(toggle().disabled).toBe(false);
    toggle().click();
    expect(sent).toContainEqual({ type: "setExpandDiffCard", value: true });
    surface.dispose();
  });

  it("applies locally on a remote and keeps the preference when the host reconnects", () => {
    const h = bootWebview({ remote: true });
    seedChat(h);
    dispatch(h.window, { type: "agentStart" });
    dispatch(h.window, { type: "toolCall", call: { toolCallId: "diff-pref", kind: "edit", status: "completed", title: "Edit a.ts", content: [
      { type: "diff", path: "a.ts", oldText: "a", newText: "b" },
    ] } });
    dispatch(h.window, { type: "agentEnd" });
    openSettings(h);
    expect(h.doc.body.classList.contains("hide-turn-diff-summary")).toBe(false);
    click(h.window, h.doc.querySelector('[data-id="showTurnDiffSummary"] .settings-switch')!);
    expect(h.doc.body.classList.contains("hide-turn-diff-summary")).toBe(true);
    click(h.window, h.doc.querySelector('[data-id="showTurnDiffSummary"] .settings-switch')!);
    expect(h.doc.body.classList.contains("hide-turn-diff-summary")).toBe(false);
    expect(h.window.localStorage.getItem("grok.remote.showTurnDiffSummary")).toBe("true");
    expect(h.posted.some((m) => m.type === "setShowTurnDiffSummary")).toBe(false);
    const row = h.doc.querySelector('[data-id="expandDiffCard"]')!;
    click(h.window, row.querySelector('.settings-switch')!);
    expect(h.posted.some((m) => m.type === "setExpandDiffCard")).toBe(false);
    expect(h.window.localStorage.getItem("grok.remote.expandDiffCard")).toBe("true");
    expect(h.doc.querySelector('.turn-diff-summary-header')?.getAttribute('aria-expanded')).toBe('true');
    seedChat(h, { expandDiffCard: false, showTurnDiffSummary: false });
    expect(h.doc.body.classList.contains("hide-turn-diff-summary")).toBe(false);
    dispatch(h.window, { type: "expandDiffCard", value: false });
    expect(h.doc.querySelector('.turn-diff-summary-header')?.getAttribute('aria-expanded')).toBe('true');
  });
});

/**
 * #171 — opening Settings → Providers used to ask the desk to prove every
 * installed account, which means starting each vendor's ACP adapter and
 * creating a real session against that vendor. The reporter watched their
 * machine talk to Anthropic because they opened a settings page, for an account
 * they had never connected here.
 *
 * The page still asks on arrival — for what is INSTALLED, which is a locator
 * and a `--version` and costs nobody anything. Proving an ACCOUNT now needs a
 * person to have pressed something.
 */
describe("Providers page: arriving is not consent to contact anyone (#171)", () => {
  const providers = [
    { id: "grok", connected: true },
    { id: "codex", connected: false },
    { id: "claude", connected: false },
  ];
  const refreshes = (h: { posted: Array<{ type: string }> }) =>
    h.posted.filter((msg) => msg.type === "refreshProviders") as Array<
      { type: string; credentials?: boolean }
    >;

  it("asks for the local half only when the page opens", () => {
    const h = mountAt("providers", { snapshot: { providers } });
    expect(refreshes(h)).toEqual([{ type: "refreshProviders", credentials: false }]);
  });

  it("asks for both halves when a person presses Refresh", () => {
    const h = mountAt("providers", { snapshot: { providers } });
    const refresh = [...h.root.querySelectorAll("button.settings-refresh")]
      .find((btn) => btn.textContent?.trim() === "Refresh") as HTMLElement;
    expect(refresh).toBeTruthy();
    click(h.window, refresh);
    expect(refreshes(h).at(-1)).toEqual({ type: "refreshProviders", credentials: true });
  });

  // The field is always present, never left to a default. An older host reads
  // an absent field as "prove everything" — which is right for an older CLIENT
  // and wrong as a thing this client relies on.
  it("always says which half it means", () => {
    const h = mountAt("providers", { snapshot: { providers } });
    const refresh = [...h.root.querySelectorAll("button.settings-refresh")]
      .find((btn) => btn.textContent?.trim() === "Refresh") as HTMLElement;
    click(h.window, refresh);
    for (const msg of refreshes(h)) expect(typeof msg.credentials).toBe("boolean");
  });

  // Not a hypothetical: this button sits in the GitHub sign-in flow and means
  // "did my GitHub login land?". Answering it by starting Claude Code and Codex
  // is the reported defect wearing a different hat.
  it("does not prove the agents to answer a question about GitHub", () => {
    const at = settingsSrc.indexOf('querySelectorAll(".settings-github-flow-recheck")');
    expect(at).toBeGreaterThan(-1);
    const handler = settingsSrc.slice(at, settingsSrc.indexOf("settings-provider-recheck", at));
    expect(handler).toContain("requestProvidersRefresh(false)");
    expect(handler).not.toMatch(/post\(\{\s*type:\s*"refreshProviders"/);
  });

  // Every surface that posts this message, not just the one the reporter was
  // looking at. The Add-project form has its own GitHub re-check and it posted
  // the unqualified message, which a new host reads as "prove everything".
  it("leaves no caller sending the unqualified message", () => {
    const chatSrc = readFileSync(
      fileURLToPath(new URL("../media/chat.js", import.meta.url)),
      "utf8",
    );
    for (const src of [settingsSrc, chatSrc, readFileSync(fileURLToPath(new URL("../media/projects-rail.js", import.meta.url)), "utf8")]) {
      expect(src).not.toMatch(/\{\s*type:\s*"refreshProviders"\s*\}/);
    }
  });
});

/**
 * #174 — the tray row exists only where there is a tray.
 *
 * The switch posts `setDesktopTray`, which a host that predates this feature
 * has never heard of and silently drops. So the row keys off what the HOST
 * says it can do (`traySupported`) rather than off `isDesktop`, which is true
 * on macOS, on a cloud machine and on every older desktop build alike.
 */
describe("the tray row appears only where a tray does (#174)", () => {
  const row = (root: HTMLElement) => root.querySelector('[data-id="desktopTray"]');

  it("appears on a desktop that reports a tray", () => {
    const h = mountAt("general", {
      env: { isDesktop: true },
      snapshot: { traySupported: true, desktopTray: true },
    });
    expect(row(h.root)).not.toBeNull();
    expect(h.root.textContent).toContain("Keep running in the tray");
  });

  it.each([
    ["an older host that says nothing", { traySupported: undefined }],
    ["a host that says it has none — macOS", { traySupported: false }],
  ])("stays away from %s", (_label, snapshot) => {
    const h = mountAt("general", { env: { isDesktop: true }, snapshot });
    expect(row(h.root)).toBeNull();
  });

  // The tray belongs to the machine the window is on, and a phone has no window
  // there to keep. The relay would refuse the message anyway (host-local), so a
  // row here would be a switch that does nothing.
  it("stays away from a remote, even one driving a desktop that has a tray", () => {
    const h = mountAt("general", {
      env: { isDesktop: true, isRemote: true },
      snapshot: { traySupported: true },
    });
    expect(row(h.root)).toBeNull();
  });

  const switchState = (root: HTMLElement) =>
    root.querySelector('[data-id="desktopTray"] [role="switch"]')?.getAttribute("aria-checked");

  it("is on unless the host says it was turned off", () => {
    // Including when the host said nothing — an absent value is the state of a
    // config file written before the key existed, and it must read as on.
    for (const desktopTray of [undefined, true]) {
      const h = mountAt("general", {
        env: { isDesktop: true },
        snapshot: { traySupported: true, desktopTray },
      });
      expect(switchState(h.root), String(desktopTray)).toBe("true");
    }
    const off = mountAt("general", {
      env: { isDesktop: true },
      snapshot: { traySupported: true, desktopTray: false },
    });
    expect(switchState(off.root)).toBe("false");
  });

  it("posts the desk-only message when flipped", () => {
    const h = mountAt("general", {
      env: { isDesktop: true },
      snapshot: { traySupported: true, desktopTray: true },
    });
    h.posted.length = 0;
    (h.root.querySelector('[data-id="desktopTray"] [role="switch"]') as HTMLElement).click();
    expect(h.posted).toContainEqual({ type: "setDesktopTray", value: false });
  });

  it("explains the off state too, not only the on state", () => {
    const h = mountAt("general", {
      env: { isDesktop: true },
      snapshot: { traySupported: true, desktopTray: true },
    });
    const text = (row(h.root) as HTMLElement).textContent || "";
    // Someone hunting for "why didn't closing quit it" has to recognise this
    // row as the answer.
    expect(text).toMatch(/quit on close/i);
  });
});


describe("live workflow pin setting", () => {
  it("has no app, extension, desktop or renderer preference for the strip", () => {
    const api = loadSettings() as any;
    expect(api.ROWS.some((row: { id: string }) => row.id === "pinLiveWorkflows")).toBe(false);
    const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
    for (const path of ["../package.json", "../package.nls.json", "../package.nls.zh-cn.json", "../src/desktop/config-store.ts",
      "../src/sidebar.ts", "../media/chat.js", "../media/settings.js"]) {
      expect(read(path), path).not.toMatch(/pinLiveWorkflows/i);
    }
  });
});
