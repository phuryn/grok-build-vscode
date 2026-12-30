import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { GrokSidebar } from "../src/sidebar";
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
  const sidebar = Object.create(GrokSidebar.prototype) as any;
  Object.assign(sidebar, {
    host: { appendLine: vi.fn() },
    state: { get: (key: string, fallback: unknown) => key === "grok.sessionMeta" ? meta : fallback },
    focused: new Session(), pool: new Set(), editorChats: new Set(),
    sessionCache: new Map(), claudeSessionCache: new Map(), codexSessionCache: new Map(),
    sessionCwdsForRepo: () => [cwd], authorizedSessionCwds: () => [cwd],
    resolveLocalRepoTarget: () => ({ cwd, available: true }), remoteRepoScope: () => cwd,
    sessionCwd: () => cwd, connectedProviders: () => providers, hasProviderConsent: () => false,
    refreshWorktreeCache: vi.fn(), scheduleAdapterHistoryRefresh: vi.fn(),
    dotForId: () => "none", annotateWorktreeLabels: vi.fn(),
  });
  let order = 0;
  function add(provider: Provider, id: string, kind: "headless" | "human" | "app" | "unreadable" = "headless") {
    const updatedAt = now - ++order * 1000;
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
        session_kind: kind === "headless" ? "headless" : "interactive", session_summary: title,
      });
      return;
    }
    const key = projectProviderKey(cwd);
    const cache = provider === "claude" ? sidebar.claudeSessionCache : sidebar.codexSessionCache;
    if (!cache.has(key)) cache.set(key, []);
    cache.get(key).push(adapterListEntry({ sessionId: id, cwd, updatedAt, title }, meta, provider));
    if (kind === "unreadable") return;
    if (provider === "claude") {
      write(path.join(home, "projects", claudeProjectDirName(cwd), id + ".jsonl"), {
        entrypoint: kind === "app" ? "sdk-ts" : kind === "human" ? "cli" : "sdk-cli",
      });
    } else {
      const d = new Date(now);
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
  return { sidebar, cwd, meta, add, list, preview };
}

const ids = (page: { entries: SessionListEntry[] }) => page.entries.map(row => row.id);

describe.each(["claude", "codex", "grok"] as const)("%s history", provider => {
  it("filters both lists and search, keeps unreadable chats and still resolves the hidden id", async () => {
    const { sidebar, cwd, meta, add, list, preview } = project(provider);
    add(provider, "script");
    add(provider, "terminal", "human");
    add(provider, "ours", "app");
    add(provider, "missing", "unreadable");
    for (const page of [await preview(), await list()]) {
      expect(ids(page)).toEqual(["terminal", "ours", "missing"]);
      expect(page.total).toBe(3);
      expect(page.dots).not.toHaveProperty("script");
    }
    expect(await list({ query: "SCRIPT" })).toMatchObject({ entries: [], total: 0, hasMore: false });
    expect(ids(await list({ query: "terminal" }))).toEqual(["terminal"]);
    expect(sidebar.remoteSessionTarget("phone", "script", meta)).toEqual({ cwd });
  });

  it("applies pins, renames and all open states even after caching the marker", async () => {
    const { sidebar, cwd, meta, add, list, preview } = project(provider);
    const kept = ["pin", "named", "pooled", "focused", "tab", "restoring"];
    for (const id of [...kept, "generated"]) add(provider, id);
    expect(ids(await list())).toEqual([]);
    meta.pin = { pinnedAt: 123, pinnedCwd: cwd };
    meta.named = { customName: "Topic renamed" };
    meta.generated = { autoName: "Topic auto" };
    const session = (activeSessionId: string) => Object.assign(new Session(), { activeSessionId, provider, cwd, hasHistory: true });
    sidebar.pool.add(session("pooled"));
    sidebar.focused = session("focused");
    sidebar.editorChats.add({ session: session("tab") });
    sidebar.editorChats.add({ session: new Session(), targetId: "restoring" });
    for (const page of [await list(), await preview(), await list({ query: "topic" })]) {
      expect(ids(page)).toEqual(kept);
      expect(page.total).toBe(kept.length);
    }
    delete meta.pin;
    expect(ids(await list())).not.toContain("pin");
  });

  it("fills a preview past hidden pages and never offers another page for a hidden tail", async () => {
    const { add, list, preview } = project(provider);
    for (let i = 0; i < 101; ++i) add(provider, "job" + i);
    add(provider, "one", "human");
    for (let i = 0; i < 5; ++i) add(provider, "gap" + i);
    add(provider, "two", "human");
    add(provider, "tail");
    expect(ids(await preview())).toEqual(["one", "two"]);
    for (const query of ["", "topic"]) {
      const a = await list({ limit: 1, query });
      expect(ids(a)).toEqual(["one"]);
      expect(a).toMatchObject({ total: 2, hasMore: true });
      const b = await list({ limit: 1, offset: a.nextOffset, providerCursor: a.providerCursor, query });
      expect(ids(b)).toEqual(["two"]);
      expect(b).toMatchObject({ total: 2, hasMore: false });
    }
  });
});

it("advances both cursors when only one provider fits and a Grok slot is hidden", async () => {
  const { add, list } = project("grok", "codex", "claude");
  add("grok", "job");
  add("claude", "a", "human");
  add("codex", "b", "human");
  add("grok", "c", "human");
  add("codex", "exec");
  add("claude", "d", "app");
  add("grok", "e", "human");
  let page = await list({ limit: 2 });
  const got = ids(page);
  while (page.hasMore) {
    expect(page.entries.length).toBeGreaterThan(0);
    expect(got.length).toBeLessThan(6);
    page = await list({ limit: 2, offset: page.nextOffset, providerCursor: page.providerCursor });
    got.push(...ids(page));
  }
  expect(got).toEqual(["a", "b", "c", "d", "e"]);
  expect(page.total).toBe(5);
});

it("skips the entire older adapter catalog when Grok fills the visible window", async () => {
  const { add, list, sidebar } = project("grok", "claude");
  for (let i = 0; i < 4; i++) add("grok", "human" + i, "human");
  for (let i = 0; i < 25; i++) add("claude", "script" + i);
  const reads = vi.spyOn(fs.promises, "open");
  const page = await list({ limit: 3 });
  expect(ids(page)).toEqual(["human0", "human1", "human2"]);
  expect(page.hasMore).toBe(true);
  expect(reads).not.toHaveBeenCalled();
  expect(sidebar.sessionCache.size).toBe(4);
  const end = await list({ offset: page.nextOffset, providerCursor: page.providerCursor, limit: 3 });
  expect(ids(end)).toEqual(["human3"]);
  expect(end).toMatchObject({ total: 4, hasMore: false });
});

it("counts a live-only chat once across Grok pages with hidden slots", async () => {
  const { add, list, sidebar, cwd } = project("grok");
  add("grok", "script");
  add("grok", "one", "human");
  add("grok", "two", "human");
  sidebar.pool.add(Object.assign(new Session(), { activeSessionId: "live", cwd }));
  const first = await list({ limit: 1 });
  expect(ids(first)).toEqual(["live", "one"]);
  expect(first).toMatchObject({ total: 3, hasMore: true, nextOffset: 2 });
  const last = await list({ limit: 1, offset: first.nextOffset });
  expect(ids(last)).toEqual(["two"]);
  expect(last).toMatchObject({ total: 3, hasMore: false });
});

it.each(["claude", "codex"] as const)("reads just the %s prefix plus one visible row and shares the cache with search", async provider => {
  const { add, list, sidebar } = project(provider);
  for (let i = 0; i < 50; i++) add(provider, "chat" + i, "human");
  const reads = vi.spyOn(fs.promises, "open");
  const first = await list({ limit: 3 });
  expect(ids(first)).toEqual(["chat0", "chat1", "chat2"]);
  expect(first.hasMore).toBe(true);
  expect(reads).toHaveBeenCalledTimes(4);
  expect(ids(await list({ limit: 3 }))).toEqual(ids(first));
  expect(reads).toHaveBeenCalledTimes(4);
  expect(ids(await list({ query: "chat49" }))).toEqual(["chat49"]);
  expect(reads).toHaveBeenCalledTimes(5);
  expect(sidebar.automatedSessionCache.size).toBe(5);
});

it("keeps a late preview or search from overwriting a newer one", async () => {
  const { add, list, sidebar, cwd } = project("claude");
  add("claude", "script");
  add("claude", "terminal", "human");
  const sent = vi.fn();
  const slow = list();
  sidebar.deliverHistory("desk", slow, sent);
  sidebar.deliverHistory("desk", list({ query: "nothing" }), sent);
  await slow;
  expect(sent).toHaveBeenCalledTimes(1);
  expect(sent.mock.calls[0][0]).toMatchObject({ query: "nothing", entries: [] });
  sidebar.postLocal = sent;
  sidebar.sendLocalRepoSessionsPreview(cwd);
  await sidebar.pendingHistory?.get("preview:desk:" + cwd);
  expect(ids(sent.mock.calls.at(-1)![0])).toEqual(["terminal"]);
});
