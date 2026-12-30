import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { GrokSidebar } from "../src/sidebar";
import { AcpClient } from "../src/acp";
import type { BackendSessionListEntry } from "../src/acp-backend";
import { Session } from "../src/session";
import { claudeProjectDirName } from "../src/automated-sessions";
import { adapterListEntry, projectProviderKey } from "../src/provider-ui";
import { sessionsDirFor, type SessionListEntry, type SessionMetaOverrides } from "../src/sessions";

type Provider = "claude" | "codex" | "grok";
let home: string;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "history-automation-"));
  for (const key of ["HOME", "USERPROFILE", "GROK_HOME", "CODEX_HOME", "CLAUDE_CONFIG_DIR"]) vi.stubEnv(key, home);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(home, { recursive: true, force: true });
});

function project(...providers: Provider[]) {
  const cwd = path.join(home, "repo");
  const meta: SessionMetaOverrides = {};
  const now = Date.now();
  const catalog: Record<Provider, BackendSessionListEntry[]> = { claude: [], codex: [], grok: [] };
  const sidebar = Object.create(GrokSidebar.prototype) as any;
  Object.assign(sidebar, {
    host: { appendLine: vi.fn() },
    state: {
      get: (key: string, fallback: unknown) => key === "grok.sessionMeta" ? meta : fallback,
      update: async (_key: string, next: SessionMetaOverrides) => Object.assign(meta, next),
    },
    sessionMetaWrites: Promise.resolve(), postSessionsList: vi.fn(), sendLocalRepoSessionsPreview: vi.fn(),
    locateProvider: () => "fake", providerRunSignal: () => new AbortController().signal,
    adapterHistoryClient: async (provider: Provider) => ({
      listSessionCatalog: async () => provider === "codex" ? { sessionsFor: () => catalog.codex } : undefined,
      listSessions: async () => ({ sessions: catalog[provider] }),
    }),
    focused: new Session(), pool: new Set(), editorChats: new Set(),
    sessionCache: new Map(), claudeSessionCache: new Map(), codexSessionCache: new Map(),
    sessionCwdsForRepo: () => [cwd], authorizedSessionCwds: () => [cwd],
    resolveLocalRepoTarget: () => ({ cwd, available: true }), remoteRepoScope: () => cwd,
    sessionCwd: () => cwd, connectedProviders: () => providers, hasProviderConsent: () => false,
    refreshWorktreeCache: vi.fn(), scheduleAdapterHistoryRefresh: vi.fn(),
    dotForId: () => "none", annotateWorktreeLabels: vi.fn(),
  });
  let order = 0;
  function add(provider: Provider, id: string, kind: "headless" | "human" | "app" | "unreadable" | "subagent" = "headless", age = 0) {
    const updatedAt = now - ++order * 1000 - age * 86_400_000;
    const title = "Topic " + id;
    const write = (file: string, record: object) => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(record) + "\n");
      fs.utimesSync(file, updatedAt / 1000, updatedAt / 1000);
    };
    if (provider === "grok") {
      const dir = path.join(sessionsDirFor(home, cwd), id);
      write(path.join(dir, "events.jsonl"), {});
      if (kind !== "unreadable") write(path.join(dir, "summary.json"), {
        session_kind: kind === "headless" || kind === "subagent" ? kind : "interactive", session_summary: title,
      });
      return;
    }
    catalog[provider].push({ sessionId: id, cwd, updatedAt, title });
    if (kind === "unreadable") return;
    if (provider === "claude") {
      write(path.join(home, "projects", claudeProjectDirName(cwd), id + ".jsonl"), {
        entrypoint: kind === "app" ? "sdk-ts" : kind === "human" ? "cli" : "sdk-cli",
      });
    } else {
      const d = new Date(updatedAt);
      const pad = (n: number) => String(n).padStart(2, "0");
      write(path.join(home, "sessions", String(d.getFullYear()), pad(d.getMonth() + 1), pad(d.getDate()),
        "rollout-2026-10-13T10-00-00-" + id + ".jsonl"), {
        type: "session_meta", payload: { originator: kind === "app" ? "@agentclientprotocol/codex-acp"
          : kind === "human" ? "codex_cli_rs" : "codex_exec" },
      });
    }
  }
  const list = (opts = {}) => sidebar.buildSessionsList(cwd, opts, null);
  const preview = () => sidebar.buildRepoSessionsPreview(cwd, 20, null, "remote");
  const refresh = async () => {
    for (const provider of providers) if (provider !== "grok") await sidebar.refreshAdapterHistory(provider, cwd);
  };
  return { sidebar, cwd, meta, add, list, preview, refresh };
}

const ids = (page: { entries: SessionListEntry[] }) => page.entries.map(row => row.id);

describe.each(["claude", "codex", "grok"] as const)("%s history", provider => {
  it("filters both lists and search, keeps unreadable chats and still resolves the hidden id", async () => {
    const { sidebar, cwd, meta, add, list, preview, refresh } = project(provider);
    add(provider, "script");
    add(provider, "terminal", "human");
    add(provider, "ours", "app");
    add(provider, "missing", "unreadable");
    await refresh();
    for (const page of [preview(), list()]) {
      // A Grok chat with no readable summary can't be opened, so it isn't listed.
      expect(ids(page)).toEqual(provider === "grok" ? ["terminal", "ours"] : ["terminal", "ours", "missing"]);
      expect(page.total).toBe(provider === "grok" ? 2 : 3);
      expect(page.dots).not.toHaveProperty("script");
    }
    expect(list({ query: "SCRIPT" })).toMatchObject({ entries: [], total: 0, hasMore: false });
    expect(ids(list({ query: "terminal" }))).toEqual(["terminal"]);
    expect(sidebar.remoteSessionTarget("phone", "script", meta)).toEqual({ cwd });
  });

  it("applies pins, renames and all open states even after caching the marker", async () => {
    const { sidebar, cwd, meta, add, list, preview, refresh } = project(provider);
    const kept = ["pin", "named", "pooled", "focused", "tab", "restoring"];
    for (const id of [...kept, "generated"]) add(provider, id);
    await refresh();
    expect(ids(list())).toEqual([]);
    meta.pin = { pinnedAt: 123, pinnedCwd: cwd };
    meta.named = { customName: "Topic renamed" };
    meta.generated = { autoName: "Topic auto" };
    const session = (activeSessionId: string) => Object.assign(new Session(), { activeSessionId, provider, cwd, hasHistory: true });
    sidebar.pool.add(session("pooled"));
    sidebar.focused = session("focused");
    sidebar.editorChats.add({ session: session("tab") });
    sidebar.editorChats.add({ session: new Session(), targetId: "restoring" });
    for (const page of [list(), preview(), list({ query: "topic" })]) {
      expect(ids(page)).toEqual(kept);
      expect(page.total).toBe(kept.length);
    }
    delete meta.pin;
    expect(ids(list())).not.toContain("pin");
  });

  it("fills a preview past hidden pages and never offers another page for a hidden tail", async () => {
    const { add, list, preview, refresh } = project(provider);
    for (let i = 0; i < 101; ++i) add(provider, "job" + i);
    add(provider, "one", "human");
    for (let i = 0; i < 5; ++i) add(provider, "gap" + i);
    add(provider, "two", "human");
    add(provider, "tail");
    await refresh();
    expect(ids(preview())).toEqual(["one", "two"]);
    for (const query of ["", "topic"]) {
      const a = list({ limit: 1, query });
      expect(ids(a)).toEqual(["one"]);
      expect(a).toMatchObject({ total: 2, hasMore: true });
      const b = list({ limit: 1, offset: a.nextOffset, providerCursor: a.providerCursor, query });
      expect(ids(b)).toEqual(["two"]);
      expect(b).toMatchObject({ total: 2, hasMore: false });
    }
  });
});

it.each(["", "topic"])("pages mixed providers without gaps or repeats (query '%s')", async query => {
  const { add, list, refresh } = project("grok", "codex", "claude");
  add("grok", "job");
  add("claude", "a", "human");
  add("codex", "b", "human");
  add("grok", "c", "human");
  add("codex", "exec");
  add("claude", "d", "app");
  add("grok", "e", "human");
  await refresh();
  let page = list({ limit: 2, query });
  const got = ids(page);
  expect(got).toEqual(["a", "b"]);
  if (query) expect(page.total).toBe(5);
  while (page.hasMore) {
    expect(page.entries).toHaveLength(2);
    expect(got.length).toBeLessThan(6);
    page = list({ limit: 2, offset: page.nextOffset, providerCursor: page.providerCursor, query });
    got.push(...ids(page));
  }
  expect(got).toEqual(["a", "b", "c", "d", "e"]);
  expect(page.total).toBe(5);
});

it("uses cached adapter markers and reads just one visible Grok row past the page", async () => {
  const { add, list, sidebar, refresh } = project("grok", "claude");
  for (let i = 0; i < 4; i++) add("grok", "human" + i, "human");
  for (let i = 0; i < 25; i++) add("claude", "script" + i);
  await refresh();
  const reads = vi.spyOn(fs.promises, "open");
  const page = list({ limit: 3 });
  expect(ids(page)).toEqual(["human0", "human1", "human2"]);
  expect(page.hasMore).toBe(true);
  expect(reads).not.toHaveBeenCalled();
  expect(sidebar.sessionCache.size).toBe(4);
  const end = list({ offset: page.nextOffset, providerCursor: page.providerCursor, limit: 3 });
  expect(ids(end)).toEqual(["human3"]);
  expect(end).toMatchObject({ total: 4, hasMore: false });
});

it("counts a live-only chat once across Grok pages with hidden slots", () => {
  const { add, list, sidebar, cwd } = project("grok");
  add("grok", "script");
  add("grok", "one", "human");
  add("grok", "two", "human");
  sidebar.pool.add(Object.assign(new Session(), { activeSessionId: "live", cwd }));
  const first = list({ limit: 1 });
  expect(ids(first)).toEqual(["live", "one"]);
  expect(first).toMatchObject({ total: 3, hasMore: true, nextOffset: 2 });
  const last = list({ limit: 1, offset: first.nextOffset });
  expect(ids(last)).toEqual(["two"]);
  expect(last).toMatchObject({ total: 3, hasMore: false });
});

it.each(["claude", "codex"] as const)("learns %s markers before publishing and never reads headers to draw a page", async provider => {
  const { add, list, preview, sidebar, refresh, cwd } = project(provider);
  for (let i = 0; i < 50; i++) add(provider, "chat" + i, "human");
  add(provider, "old", "headless", 90);
  const reads = vi.spyOn(fs.promises, "open");
  const read = sidebar.readAutomationMarker.bind(sidebar);
  let busy = 0, peak = 0;
  sidebar.readAutomationMarker = async (...args: unknown[]) => {
    expect(sidebar.adapterHistory(provider).cache.size).toBe(0);
    expect(sidebar.postSessionsList).not.toHaveBeenCalled();
    peak = Math.max(peak, ++busy);
    await read(...args);
    busy--;
  };
  await refresh();
  expect(peak).toBeGreaterThan(1);
  expect(peak).toBeLessThanOrEqual(8);
  expect(sidebar.automatedSessionCache.size).toBe(50);
  expect(sidebar.automatedSessionCache.has("old")).toBe(false);
  expect(sidebar.adapterHistory(provider).cache.get(projectProviderKey(cwd))).toHaveLength(51);
  expect(ids(list({ limit: 3 }))).toEqual(["chat0", "chat1", "chat2"]);
  expect(ids(list({ query: "chat49" }))).toEqual(["chat49"]);
  expect(ids(preview())).toHaveLength(20);
  await refresh();
  expect(reads).toHaveBeenCalledTimes(50);
});

it("retries an unreadable marker on an unchanged listing and republishes the project", async () => {
  const { add, refresh, list, sidebar, cwd } = project("claude");
  add("claude", "script");
  vi.spyOn(fs.promises, "open").mockRejectedValueOnce(new Error("locked"));
  await refresh();
  expect(ids(list())).toEqual(["script"]);
  sidebar.sendLocalRepoSessionsPreview.mockClear();
  await refresh();
  expect(sidebar.sendLocalRepoSessionsPreview).toHaveBeenCalledWith(cwd);
  expect(ids(list())).toEqual([]);
});

it("returns lists synchronously even with unknown adapter rows and a long hidden Grok prefix", () => {
  const { add, list, preview, sidebar, cwd } = project("claude", "grok");
  for (let i = 0; i < 110; i++) add("grok", "script" + i);
  add("grok", "terminal", "human");
  const row = adapterListEntry({ sessionId: "unknown", cwd, title: "Unknown" }, {}, "claude");
  sidebar.claudeSessionCache.set(projectProviderKey(cwd), [row]);
  const reads = vi.spyOn(fs.promises, "open");
  const grok = sidebar.buildGrokSessionsList(cwd);
  expect(grok).not.toBeInstanceOf(Promise);
  expect(ids(grok)).toEqual(["terminal"]);
  for (const result of [list(), preview(), list({ query: "n" })]) {
    expect(result).not.toBeInstanceOf(Promise);
    expect(ids(result)).toEqual(["unknown", "terminal"]);
  }
  expect(reads).not.toHaveBeenCalled();
});

function clearFixture(...providers: Provider[]) {
  const fixture = project(...providers);
  const { sidebar, cwd } = fixture;
  Object.assign(sidebar, {
    localRepoCatalogEntries: () => [{ cwd }], reservedSessionIds: () => [], remoteClients: { clients: () => [], active: () => undefined },
    createProviderBackend: (provider: Provider) => ({ provider, steeringCapabilities: () => ({}) }),
    hasProviderConsent: (id: Provider) => providers.includes(id),
    reportRequester: vi.fn(), refreshRemoteRepoPreview: vi.fn(), removeUploadsForSessions: vi.fn(),
    removeSessionContinuationMeta: vi.fn(), removePlanReviews: vi.fn(),
  });
  vi.spyOn(AcpClient.prototype, "start").mockResolvedValue(undefined);
  vi.spyOn(AcpClient.prototype, "dispose").mockResolvedValue(undefined);
  const deleted = vi.spyOn(AcpClient.prototype, "deleteSession").mockResolvedValue(undefined);
  return { ...fixture, deleted };
}

it.each(["claude", "codex", "grok"] as const)("Clear all preserves hidden %s runs of any age and only those runs", async provider => {
  const { add, sidebar, cwd, meta, list, preview, deleted } = clearFixture(provider);
  add(provider, "script");
  add(provider, "old-script", "headless", 90);
  add(provider, "old-human", "human", 90);
  add(provider, "terminal", "human");
  add(provider, "unknown", "unreadable");
  add(provider, "pin");
  add(provider, "named");
  meta.pin = { pinnedAt: 123, pinnedCwd: cwd };
  meta.named = { customName: "Kept visible" };
  if (provider === "grok") add(provider, "child", "subagent");
  await sidebar.clearAllSessions(cwd, "local");
  if (provider === "grok") {
    expect(fs.readdirSync(sessionsDirFor(home, cwd)).sort()).toEqual(["old-script", "script"]);
  } else {
    expect(deleted.mock.calls.map(([id]) => id).sort()).toEqual(["named", "old-human", "pin", "terminal", "unknown"]);
  }
  for (const page of [list(), preview()]) expect(page).toMatchObject({ entries: [], total: 0 });
});

it("Clear all keeps a chat a phone still shows after its process was closed", async () => {
  const { add, sidebar, cwd, deleted } = clearFixture("claude");
  add("claude", "on-phone", "human");
  add("claude", "other", "human");
  sidebar.remoteClients = { clients: () => ["phone"], active: () => undefined };
  sidebar.remoteActiveSessionId = () => "on-phone";
  sidebar.host.showInformationMessage = vi.fn();
  await sidebar.clearAllSessions(cwd, "local");
  expect(deleted.mock.calls.map(([id]) => id)).toEqual(["other"]);
});

it("Clear all keeps what the desk showed at the moment of confirming, even after its process exited", async () => {
  const { add, sidebar, cwd, deleted } = clearFixture("claude");
  for (const id of ["shown", "opened-later", "other"]) add("claude", id, "human");
  sidebar.host.showInformationMessage = vi.fn();
  sidebar.focused = { activeSessionId: "shown" };
  const learn = sidebar.learnAutomationMarkers.bind(sidebar);
  sidebar.learnAutomationMarkers = async (...args: unknown[]) => {
    await learn(...args);
    sidebar.focused = { activeSessionId: "opened-later" };
  };
  await sidebar.clearAllSessions(cwd, "local");
  expect(deleted.mock.calls.map(([id]) => id)).toEqual(["other"]);
});

it("finishes checking older adapter markers before the first Grok deletion", async () => {
  const { add, sidebar, cwd, deleted } = clearFixture("grok", "codex", "claude");
  add("grok", "human", "human");
  add("claude", "old-sdk", "headless", 90);
  add("codex", "old-exec", "headless", 90);
  const dir = path.join(sessionsDirFor(home, cwd), "human");
  const read = sidebar.readAutomationMarker.bind(sidebar);
  const checked: string[] = [];
  sidebar.readAutomationMarker = async (row: SessionListEntry, file?: string) => {
    await read(row, file);
    if (fs.existsSync(dir)) checked.push(row.id);
  };
  await sidebar.clearAllSessions(cwd, "local");
  expect(checked.sort()).toEqual(["old-exec", "old-sdk"]);
  expect(fs.existsSync(dir)).toBe(false);
  expect(deleted).not.toHaveBeenCalled();
});
