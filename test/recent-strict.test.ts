import { describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { GrokSidebar } from "../src/sidebar";
import { AcpClient } from "../src/acp";
import { CodexBackend } from "../src/codex-backend";
import { Session } from "../src/session";
import { RemoteClientState } from "../src/remote-client-state";
import {
  readSessionEntries,
  sessionsDirFor,
  defaultFs,
  type SessionListEntry,
  type SessionMetaOverrides,
} from "../src/sessions";
import { claudeEntrypoint, claudeProjectDirName, codexOriginator, codexRolloutPaths, type MarkerFs } from "../src/automated-sessions";
import { ROUTINE_SESSION_TAG } from "../src/routines";
import { projectProviderKey } from "../src/provider-ui";

const DAY = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 9, 15, 12);

describe("automation markers", () => {
  it("reads Grok's headless session_kind where the summary is already parsed", () => {
    const grokHome = fs.mkdtempSync(path.join(os.tmpdir(), "grok-headless-"));
    try {
      const cwd = path.join(grokHome, "repo");
      const dir = sessionsDirFor(grokHome, cwd);
      for (const [id, kind] of [["01a0f5ae-e280-7e03-a0be-f7732d081be5", "headless"], ["01a0f5c6-8aec-7f43-962f-9c007f2929d6", undefined]] as const) {
        fs.mkdirSync(path.join(dir, id), { recursive: true });
        fs.writeFileSync(path.join(dir, id, "summary.json"), JSON.stringify({ session_summary: "t", ...(kind ? { session_kind: kind } : {}) }));
      }
      const entries = readSessionEntries({ fs: defaultFs, grokHome, cwd, ids: ["01a0f5ae-e280-7e03-a0be-f7732d081be5", "01a0f5c6-8aec-7f43-962f-9c007f2929d6"], overrides: {} });
      expect(Object.fromEntries(entries.map((e) => [e.id, !!e.automated]))).toEqual({
        "01a0f5ae-e280-7e03-a0be-f7732d081be5": true,
        "01a0f5c6-8aec-7f43-962f-9c007f2929d6": false,
      });
    } finally {
      fs.rmSync(grokHome, { recursive: true, force: true });
    }
  });

  it("reads codex exec's originator from the rollout's first line, in the horizon's day folders only", () => {
    const day = new Date(now - 2 * DAY);
    const pad = (n: number) => String(n).padStart(2, "0");
    const dayDir = path.join("/codex", "sessions", String(day.getFullYear()), pad(day.getMonth() + 1), pad(day.getDate()));
    const files: Record<string, string> = {
      [path.join(dayDir, "rollout-2026-10-13T10-00-00-exec-1.jsonl")]: JSON.stringify({ type: "session_meta", payload: { originator: "codex_exec" } }) + "\n{}",
      [path.join(dayDir, "rollout-2026-10-13T11-00-00-ours-1.jsonl")]: JSON.stringify({ type: "session_meta", payload: { originator: "@agentclientprotocol/codex-acp" } }),
    };
    const reads: string[] = [];
    const io: MarkerFs = {
      readdirSync: (dir) => {
        if (dir === dayDir) return Object.keys(files).map((f) => path.basename(f));
        throw new Error("ENOENT");
      },
      readHead: (file) => { reads.push(path.basename(file)); return files[file]; },
    };
    const found = codexRolloutPaths("/codex", new Set(["exec-1", "ours-1", "missing-1"]), now, 30, io);
    expect(reads).toEqual([]);
    expect([...found.keys()]).toEqual(["exec-1", "ours-1"]);
    expect(codexOriginator(found.get("exec-1")!, io)).toBe("codex_exec");
    expect(codexOriginator(found.get("ours-1")!, io)).toBe("@agentclientprotocol/codex-acp");
  });

  it("matches the first candidate in set order, even when ids overlap", () => {
    const names = ["rollout-new-long-short.jsonl", "rollout-old-short.jsonl", "rollout-older-long-short.jsonl",
      "rollout-unrelatedshort.jsonl", "not-a-rollout-long-short.jsonl", "rollout-.jsonl"];
    const today = new Date(now);
    const dir = path.join("/codex", "sessions", String(today.getFullYear()),
      String(today.getMonth() + 1).padStart(2, "0"), String(today.getDate()).padStart(2, "0"));
    const io: MarkerFs = {
      readdirSync: (target) => target === dir ? names : [],
      readHead: () => { throw new Error("lookup must not read the file"); },
    };
    for (const ordered of [["short", "long-short", ""], ["long-short", "short", ""], ["", "short", "long-short"]]) {
      const expected = new Map<string, string>();
      for (const name of names) {
        if (!name.startsWith("rollout-") || !name.endsWith(".jsonl")) continue;
        const id = ordered.find((candidate) => name.endsWith(`-${candidate}.jsonl`));
        if (id && !expected.has(id)) expected.set(id, path.join(dir, name));
      }
      expect([...codexRolloutPaths("/codex", new Set(ordered), now, 30, io)]).toEqual([...expected]);
    }
  });

  it("reads Claude's entrypoint from the transcript's first records, past the queue lines", () => {
    const cwd = "C:\\GitHub\\bench";
    const file = path.join("/claude", "projects", claudeProjectDirName(cwd), "abc.jsonl");
    expect(claudeProjectDirName(cwd)).toBe("C--GitHub-bench");
    const io: MarkerFs = {
      readdirSync: () => [],
      readHead: (target) => {
        if (target !== file) throw new Error("ENOENT");
        return [JSON.stringify({ type: "queue-operation" }), JSON.stringify({ type: "queue-operation" }), JSON.stringify({ type: "user", entrypoint: "sdk-cli" })].join("\n");
      },
    };
    expect(claudeEntrypoint("/claude", cwd, "abc", io)).toBe("sdk-cli");
    expect(claudeEntrypoint("/claude", cwd, "nope", io)).toBeUndefined();
  });
});

function makeSidebar(overrides: SessionMetaOverrides, rowsByFolder: Record<string, SessionListEntry[]>): any {
  const sidebar = Object.create(GrokSidebar.prototype) as any;
  const memento: Record<string, unknown> = { "grok.sessionMeta": overrides };
  sidebar.state = {
    get: vi.fn((key: string, fallback: unknown) => (key in memento ? memento[key] : fallback)),
    update: vi.fn(async (key: string, value: unknown) => { memento[key] = value; }),
  };
  sidebar.memento = memento;
  sidebar.sessionMetaWrites = Promise.resolve();
  sidebar.pool = new Set<Session>();
  sidebar.liveSessionById = (id: string) => [...sidebar.pool].find((s: Session) => s.activeSessionId === id);
  sidebar.remoteClients = new RemoteClientState<Session>("/a");
  sidebar.openWorkspaceFolders = () => Object.keys(rowsByFolder);
  sidebar.authorizedSessionCwds = vi.fn(() => Object.keys(rowsByFolder));
  sidebar.sessionCwd = vi.fn((session: Session) => session.cwd);
  sidebar.dotForId = vi.fn(() => "none");
  sidebar.host = { canSwitchWorkspaceFolder: true, appendLine: vi.fn() };
  sidebar.connectedProviders = () => ["claude", "codex"];
  sidebar.hasProviderConsent = () => false;
  sidebar.scheduleAdapterHistoryRefresh = vi.fn();
  sidebar.sessionCache = new Map();
  sidebar.automatedSessionCache = new Map(Object.values(rowsByFolder).flat().map((entry) => [entry.id, false]));
  sidebar.postSessionsList = vi.fn();
  sidebar.postRecentSessions = vi.fn();
  sidebar.sendLocalRepoSessionsPreview = vi.fn();
  sidebar.refreshRemoteRepoPreview = vi.fn();
  sidebar.adapterHistory = (provider: string) => ({
    cache: new Map(Object.entries(rowsByFolder).map(([cwd, rows]) => [
      projectProviderKey(cwd),
      rows.filter((entry) => entry.provider === provider),
    ])),
  });
  return sidebar;
}

const row = (id: string, cwd: string, updatedAt: number, extra: Partial<SessionListEntry> = {}): SessionListEntry => ({
  id, cwd, displayName: id, rawSummary: "", updatedAt, createdAt: 1, numMessages: 1, ...extra,
});

async function warmRecent(sidebar: any): Promise<{ entries: SessionListEntry[] }> {
  sidebar.buildRecentSessions();
  await sidebar.recentHistoryRefresh;
  return sidebar.buildRecentSessions();
}

describe("buildRecentSessions", () => {
  it("delivers a new adapter chat and a changed title to desk and phone", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "recent-adapter-"));
    const cwd = path.join(root, "project");
    const sidebar = makeSidebar({}, { [cwd]: [] });
    const proto = GrokSidebar.prototype as any;
    const posted = vi.fn();
    const id = "terminal-chat";
    let rows: { sessionId: string; cwd: string; title: string; updatedAt: number }[] = [];
    const client = new AcpClient({ cliPath: "unused", cwd, backend: new CodexBackend(), log: () => {} });
    (client as any).request = async () => ({ sessions: rows });
    Object.assign(sidebar, {
      adapterHistory: proto.adapterHistory,
      codexSessionCache: new Map(),
      adapterHistoryClient: async () => client,
      connectedProviders: () => ["codex"],
      locateProvider: () => "unused",
      providerRunSignal: () => new AbortController().signal,
      workspaceRoot: () => cwd,
      focused: new Session(),
      postSessionsList: proto.postSessionsList,
      postRecentSessions: proto.postRecentSessions,
      sendLocalRepoSessionsPreview: proto.sendLocalRepoSessionsPreview,
      scheduleAdapterHistoryRefresh: proto.scheduleAdapterHistoryRefresh,
      postTap: posted,
    });
    sidebar.remoteClients.ready("phone");
    sidebar.remoteClients.select("phone", cwd);
    sidebar.automatedSessionCache.set(id, false);
    vi.stubEnv("GROK_HOME", root);
    const tick = () => new Promise((resolve) => setImmediate(resolve));
    const refresh = async () => {
      await sidebar.refreshAdapterHistory("codex", cwd, true);
      for (let i = 0; i < 6; i++) await tick();
      await sidebar.recentHistoryRefresh;
    };
    try {
      await refresh();
      expect(posted).toHaveBeenCalledWith("local", expect.objectContaining({ type: "sessions", entries: [] }));
      const assertTitle = (displayName: string) => {
        const entries = [expect.objectContaining({ id, displayName })];
        for (const type of ["sessions", "recentSessions"]) {
          expect(posted).toHaveBeenCalledWith("local", expect.objectContaining({ type, entries }));
          expect(posted).toHaveBeenCalledWith("remote", expect.objectContaining({ type, entries }), ["phone"]);
        }
        expect(posted).toHaveBeenCalledWith("local", expect.objectContaining({ type: "repoSessions", cwd, entries }));
      };

      posted.mockClear();
      rows = [{ sessionId: id, cwd, title: "First title", updatedAt: Date.now() }];
      await refresh();
      assertTitle("First title");

      posted.mockClear();
      rows = [{ ...rows[0], title: "New title" }];
      await refresh();
      assertTitle("New title");

      posted.mockClear();
      await refresh();
      expect(posted).not.toHaveBeenCalled();
    } finally {
      sidebar.recentHistoryStopped = true;
      clearTimeout(sidebar.recentHistoryTimer);
      vi.unstubAllEnvs();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("keeps sending in an older chat immediate without rescanning disk on a refresh", async () => {
    const grokHome = fs.mkdtempSync(path.join(os.tmpdir(), "recent-hot-"));
    const cwd = path.join(grokHome, "project");
    const t = Date.now();
    const older = "01a0f5ae-e280-7e03-a0be-f7732d081be5";
    const newer = "01a0f5c6-8aec-7f43-962f-9c007f2929d6";
    const terminal = "01a0f5c6-8aec-7f43-962f-9c007f2929d7";
    function writeChat(id: string, at: number) {
      const dir = path.join(sessionsDirFor(grokHome, cwd), id);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "summary.json"), JSON.stringify({ session_summary: id }));
      for (const name of ["events.jsonl", "updates.jsonl"]) {
        const file = path.join(dir, name);
        fs.writeFileSync(file, "{}\n");
        fs.utimesSync(file, new Date(at), new Date(at));
      }
    }
    try {
      vi.stubEnv("GROK_HOME", grokHome);
      writeChat(older, t - DAY);
      writeChat(newer, t - 60_000);
      const sidebar = makeSidebar({}, { [cwd]: [] });
      sidebar.buildRecentSessions();
      await sidebar.recentHistoryRefresh;
      expect(sidebar.buildRecentSessions().entries.map((e: SessionListEntry) => e.id)).toEqual([newer, older]);

      const stat = vi.spyOn(defaultFs, "statSync");
      vi.spyOn(Date, "now").mockReturnValue(t + 20_000);
      writeChat(terminal, t + 10_000);
      sidebar.buildRecentSessions();
      expect(stat.mock.calls.filter(([file]) => file.endsWith("updates.jsonl"))).toHaveLength(0);

      const session = new Session();
      Object.assign(session, { activeSessionId: older, cwd, hasHistory: true });
      sidebar.pool.add(session);
      sidebar.noteSessionActivity(session, true);
      expect(sidebar.buildRecentSessions().entries.map((e: SessionListEntry) => e.id)).toEqual([older, newer]);
      expect(stat.mock.calls.filter(([file]) => file.endsWith("updates.jsonl"))).toHaveLength(0);
      sidebar.pool.delete(session);
      expect(sidebar.buildRecentSessions().entries.map((e: SessionListEntry) => e.id)).toEqual([older, newer]);
      await sidebar.recentHistoryRefresh;
      expect(sidebar.buildRecentSessions().entries.map((e: SessionListEntry) => e.id)).toEqual([older, terminal, newer]);
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      fs.rmSync(grokHome, { recursive: true, force: true });
    }
  });

  it("publishes a terminal chat after the refresh interval with an idle rail", async () => {
    const grokHome = fs.mkdtempSync(path.join(os.tmpdir(), "recent-poll-"));
    const cwd = path.join(grokHome, "project");
    const id = "01a0f5ae-e280-7e03-a0be-f7732d081be5";
    const sidebar = makeSidebar({}, { [cwd]: [] });
    sidebar.connectedProviders = () => [];
    sidebar.postRecentSessions = (GrokSidebar.prototype as any).postRecentSessions;
    sidebar.postLocal = vi.fn();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.stubEnv("GROK_HOME", grokHome);
    try {
      sidebar.postRecentSessions();
      await sidebar.recentHistoryRefresh;
      expect(sidebar.postLocal).toHaveBeenLastCalledWith({ type: "recentSessions", entries: [], dots: {} });

      const dir = path.join(sessionsDirFor(grokHome, cwd), id);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "summary.json"), JSON.stringify({ session_summary: "Terminal chat" }));
      await vi.advanceTimersByTimeAsync(45_000);
      await sidebar.recentHistoryRefresh;
      expect(sidebar.postLocal).toHaveBeenLastCalledWith(expect.objectContaining({
        type: "recentSessions", entries: [expect.objectContaining({ id, displayName: "Terminal chat" })],
      }));
    } finally {
      clearTimeout(sidebar.recentHistoryTimer);
      vi.useRealTimers();
      vi.unstubAllEnvs();
      fs.rmSync(grokHome, { recursive: true, force: true });
    }
  });

  it("checks Codex and Claude markers before applying the cap", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "recent-markers-"));
    const cwd = path.join(root, "project");
    const t = Date.now();
    const codex = row("exec-run", cwd, t, { provider: "codex" });
    const claude = row("script-run", cwd, t, { provider: "claude" });
    const terminal = row("terminal-chat", cwd, t - 1, { provider: "claude" });
    const sidebar = makeSidebar({}, { [cwd]: [codex, claude, terminal] });
    sidebar.automatedSessionCache.clear();
    try {
      vi.stubEnv("GROK_HOME", root);
      vi.stubEnv("CODEX_HOME", root);
      vi.stubEnv("CLAUDE_CONFIG_DIR", root);
      const day = new Date(t);
      const pad = (n: number) => String(n).padStart(2, "0");
      const rolloutDir = path.join(root, "sessions", String(day.getFullYear()), pad(day.getMonth() + 1), pad(day.getDate()));
      fs.mkdirSync(rolloutDir, { recursive: true });
      fs.writeFileSync(path.join(rolloutDir, `rollout-test-${codex.id}.jsonl`),
        JSON.stringify({ type: "session_meta", payload: { originator: "codex_exec" } }));
      const transcriptDir = path.join(root, "projects", claudeProjectDirName(cwd));
      fs.mkdirSync(transcriptDir, { recursive: true });
      fs.writeFileSync(path.join(transcriptDir, `${claude.id}.jsonl`), JSON.stringify({ entrypoint: "sdk-cli" }));
      fs.writeFileSync(path.join(transcriptDir, `${terminal.id}.jsonl`), JSON.stringify({ entrypoint: "cli" }));
      expect((await warmRecent(sidebar)).entries.map((e: SessionListEntry) => e.id)).toEqual([terminal.id]);
    } finally {
      vi.unstubAllEnvs();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("scopes cached and live rows to currently authorized folders", async () => {
    const t = Date.now();
    const sidebar = makeSidebar({}, {
      "/a": [row("inside", "/a", t - 10, { provider: "claude" }), row("misbucketed", "/b", t, { provider: "claude" })],
      "/b": [row("outside", "/b", t, { provider: "codex" })],
    });
    sidebar.authorizedSessionCwds = () => ["/a"];
    for (const [id, cwd, hasHistory] of [["live", "/a", true], ["closed", "/b", true], ["blank", "/a", false]] as const) {
      const session = new Session();
      Object.assign(session, { activeSessionId: id, cwd, hasHistory, lastActiveAt: t });
      sidebar.pool.add(session);
    }
    expect((await warmRecent(sidebar)).entries.map((e: SessionListEntry) => e.id)).toEqual(["live", "inside"]);
  });

  it("includes terminal chats across folders, newest first, and excludes routines", async () => {
    const t = Date.now();
    const overrides: SessionMetaOverrides = {
      sent: { provider: "claude", providerCwd: "/a", sentAt: t - DAY },
      legacy: { provider: "claude", providerCwd: "/b", activeAt: t - 2 * DAY, usageLog: [{}] as any },
      opened: { provider: "codex", providerCwd: "/b", openedAt: t - DAY },
      openedLongAgo: { provider: "codex", providerCwd: "/b", openedAt: t - 5 * DAY },
      listedOnly: { provider: "claude", providerCwd: "/a", activeAt: t - DAY, autoName: "bench" },
      headless: { provider: "claude", providerCwd: "/a", sentAt: t },
      routine: { provider: "claude", providerCwd: "/a", sentAt: t, customName: `${ROUTINE_SESSION_TAG} nightly` },
      unplaced: { usageLog: [{}] as any },
      // Sent in, but our last word on it is outside the horizon: its folder is
      // not even listed.
      ancient: { provider: "claude", providerCwd: "/c", sentAt: t - 40 * DAY },
    };
    const claude = (id: string, cwd: string, at: number, extra: Partial<SessionListEntry> = {}) =>
      row(id, cwd, at, { provider: "claude", ...extra });
    const sidebar = makeSidebar(overrides, {
      "/a": [claude("headless", "/a", t, { automated: true }), claude("sent", "/a", t - DAY), claude("listedOnly", "/a", t - 10), claude("routine", "/a", t)],
      "/b": [row("opened", "/b", t - 3 * DAY, { provider: "codex" }), claude("legacy", "/b", t - 2 * DAY), row("openedLongAgo", "/b", t - 4 * DAY, { provider: "codex" })],
      "/c": [claude("ancient", "/c", t - 40 * DAY)],
    });
    const { entries } = await warmRecent(sidebar);
    expect(entries.map((e: SessionListEntry) => e.id)).toEqual(["listedOnly", "sent", "legacy", "opened", "openedLongAgo"]);
    expect(sidebar.scheduleAdapterHistoryRefresh).not.toHaveBeenCalled();
  });

  it("uses the 30-day cutoff and takes 50 human chats after filtering", async () => {
    vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      const cwd = "/a";
      const boundary = row("boundary", cwd, now - 30 * DAY, { provider: "claude" });
      const earlier = row("earlier", cwd, now - 30 * DAY - 1, { provider: "claude" });
      const recent = Array.from({ length: 51 }, (_, i) =>
        row(`chat-${i}`, cwd, now - i - 1, { provider: "claude" }));
      const automatic = row("automatic", cwd, now, { provider: "claude", automated: true });
      const candidates = [earlier, automatic, boundary, ...recent];
      const overrides = Object.fromEntries(candidates.map((entry) => [
        entry.id, { provider: entry.provider, providerCwd: cwd, sentAt: entry.updatedAt },
      ]));
      const sidebar = makeSidebar(overrides, { [cwd]: candidates });
      expect((await warmRecent(sidebar)).entries.map((e: SessionListEntry) => e.id))
        .toEqual(recent.slice(0, 50).map((e) => e.id));
      const small = makeSidebar(overrides, { [cwd]: [earlier, boundary, automatic] });
      expect((await warmRecent(small)).entries.map((e: SessionListEntry) => e.id)).toEqual(["boundary"]);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("keeps the worktree checkout for actions and identifies its parent in Recent and Pinned", async () => {
    const t = Date.now();
    const checkout = "/worktrees/task";
    const project = "/work/project";
    const chat = row("chat", checkout, t, { provider: "claude" });
    const terminal = row("terminal", checkout, t, { provider: "claude" });
    const auto = row("auto", checkout, t, { provider: "claude", automated: true });
    const meta = { provider: "claude" as const, providerCwd: checkout, pinnedCwd: checkout, pinnedAt: t,
      managedWorktreeId: "task", managedWorktreeProject: project, worktreePath: checkout };
    const sidebar = makeSidebar({
      chat: { ...meta, sentAt: t },
      terminal: { ...meta, pinnedAt: t - 1 },
      auto: { ...meta, sentAt: t, pinnedAt: t - 2 },
    }, { [checkout]: [chat, terminal, auto], [project]: [] });
    expect((await warmRecent(sidebar)).entries).toEqual([
      expect.objectContaining({ id: "chat", cwd: checkout, projectCwd: project, worktreeInfo: expect.objectContaining({ managed: true }) }),
      expect.objectContaining({ id: "terminal", cwd: checkout, projectCwd: project }),
    ]);
    expect(sidebar.buildPinnedSessions().entries).toEqual([
      expect.objectContaining({ id: "chat", cwd: checkout, projectCwd: project, recentEligible: true }),
      expect.objectContaining({ id: "terminal", recentEligible: true }),
      expect.objectContaining({ id: "auto", recentEligible: false }),
    ]);
  });

  it("reuses the Projects stat and row caches for Grok and includes an unrecorded unified chat", async () => {
    const grokHome = fs.mkdtempSync(path.join(os.tmpdir(), "recent-grok-"));
    const cwd = path.join(grokHome, "project");
    const t = Date.now();
    const legacy = "01a0f5ae-e280-7e03-a0be-f7732d081be5";
    const unified = "01a0f5c6-8aec-7f43-962f-9c007f2929d6";
    const archived = "01a0f5c6-8aec-7f43-962f-9c007f2929d7";
    const untracked = "01a0f5c6-8aec-7f43-962f-9c007f2929d8";
    function write(file: string, value: object) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(value));
    }
    try {
      vi.stubEnv("GROK_HOME", grokHome);
      write(path.join(sessionsDirFor(grokHome, cwd), legacy, "summary.json"),
        { session_summary: "Legacy chat", updated_at: new Date(t - 1_000).toISOString() });
      for (const id of [unified, archived, untracked]) {
        write(path.join(grokHome, "agent-host", "sessions", id, "meta.json"), {
          sessionId: id, workspacePaths: [cwd], createdAtMs: t, updatedAtMs: t, title: "Unified chat",
          isArchived: id === archived,
        });
      }
      const read = vi.spyOn(defaultFs, "readFileSync");
      const overrides = Object.fromEntries([legacy, unified, archived].map((id) =>
        [id, { providerCwd: cwd, sentAt: t }]));
      const sidebar = makeSidebar(overrides, { [cwd]: [] });
      sidebar.workspaceRoot = () => cwd;
      sidebar.sessionCwdsForRepo = () => [cwd];
      sidebar.refreshWorktreeCache = vi.fn();
      sidebar.buildSessionsList(cwd, undefined, null);
      sidebar.scheduleAdapterHistoryRefresh.mockClear();
      read.mockClear();
      const stat = vi.spyOn(defaultFs, "statSync");
      expect((await warmRecent(sidebar)).entries.map((entry: SessionListEntry) => [entry.id, entry.displayName]))
        .toEqual([[unified, "Unified chat"], [untracked, "Unified chat"], [legacy, "Legacy chat"]]);
      expect(read.mock.calls.some(([file]) => file.endsWith("summary.json"))).toBe(false);
      expect(stat.mock.calls.some(([file]) => file.endsWith("summary.json"))).toBe(false);
      expect(sidebar.scheduleAdapterHistoryRefresh).not.toHaveBeenCalled();
      read.mockRestore();
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      fs.rmSync(grokHome, { recursive: true, force: true });
    }
  });

  it("stamps sentAt at send for Projects seeding", () => {
    const sidebar = makeSidebar({ chat: { provider: "grok" }, run: { customName: `${ROUTINE_SESSION_TAG} nightly` } }, {});
    const session = new Session();
    session.activeSessionId = "chat";
    sidebar.noteSessionActivity(session, true);
    expect(sidebar.memento["grok.sessionMeta"].chat.sentAt).toEqual(expect.any(Number));
    // Turn end: activity, not a send.
    const turnEnd = new Session();
    turnEnd.activeSessionId = "other";
    sidebar.noteSessionActivity(turnEnd);
    expect(sidebar.memento["grok.sessionMeta"].other.sentAt).toBeUndefined();
    const routine = new Session();
    routine.activeSessionId = "run";
    sidebar.noteSessionActivity(routine, true);
    expect(sidebar.memento["grok.sessionMeta"].run.sentAt).toBeUndefined();
  });
});
