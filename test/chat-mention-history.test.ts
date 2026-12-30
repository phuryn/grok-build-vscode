import { afterEach, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { GrokSidebar } from "../src/sidebar";
import { beginTurn, endTurn, Session } from "../src/session";
import { RemoteClientState } from "../src/remote-client-state";
import { AgentSessionDirectory } from "../src/agent-session-directory";
import { ChatMentionTargets, type ChatMentionRow } from "../src/chat-mentions";
import { projectProviderKey } from "../src/provider-ui";
import { sessionsDirFor, type SessionMetaOverrides } from "../src/sessions";
import type { HostMsg } from "../src/protocol";

const homes: string[] = [];
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  for (const home of homes.splice(0)) fs.rmSync(home, { recursive: true, force: true });
});

function gate() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { wait, release };
}

function fixture() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "chat-mention-"));
  homes.push(home);
  for (const name of ["GROK_HOME", "CODEX_HOME", "CLAUDE_CONFIG_DIR"]) vi.stubEnv(name, home);
  const cwd = path.join(home, "project");
  fs.mkdirSync(cwd);
  const meta: SessionMetaOverrides = {};
  const frames: Extract<HostMsg, { type: "mentionResults" }>[] = [];
  const live = (id: string, title: string) => Object.assign(new Session(), {
    activeSessionId: id, cwd, provider: "grok", agentTitle: title, hasHistory: true,
    client: { sessionId: id, hasAgentMessaging: true, dispose: vi.fn(), setHumanWaitActive: vi.fn() },
  });
  const lead = live("lead", "Sender");
  beginTurn(lead);
  const phone = live("phone", "Phone");
  const remoteClients = new RemoteClientState<Session>(cwd);
  remoteClients.ready("mobile");
  remoteClients.setActive("mobile", phone);
  const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
    focused: lead, pool: new Set([lead, phone]), remoteClients, editorChats: new Set(),
    sessionLoadReservations: new Map(), sessionCache: new Map(), worktreeCache: [], pendingConfirms: new Map(),
    agentSessionDirectory: new AgentSessionDirectory(), chatTargets: new ChatMentionTargets(),
    openingForMessage: new Map(), agentMessageCounts: new Map(), recentHistoryRevision: 0,
    host: { appendLine: vi.fn() }, state: { get: (key: string, fallback: unknown) => key === "grok.sessionMeta" ? meta : fallback },
    workspaceRoot: () => cwd, authorizedSessionCwds: () => [cwd], localTrustedSessionCwds: () => [cwd],
    resolveLocalRepoTarget: () => undefined, adapterHistoryProviders: () => [], usableProviders: () => ["grok", "muse"],
    postLocal: (frame: any) => frames.push(frame), sendRemoteRequester: (_: unknown, frame: any) => frames.push(frame),
    mentionFileIndexForCwd: async () => ({ rels: [] }), emit: vi.fn(), post: vi.fn(), refreshKeepAwake: vi.fn(),
    runPreparedPrompt: vi.fn(), scheduleAdapterHistoryRefresh: vi.fn(), asksAboutHelpers: () => false, dotForId: () => "none",
    noticeMissingDesktopWorktree: async () => false, openManagedWorktreeWindow: async () => false,
    followSessionWorkspace: vi.fn(), sweepEmptySessions: vi.fn(), focusSession: (s: Session) => { sidebar.focused = s; },
  });
  const started = gate();
  const load = gate();
  sidebar.startSession = vi.fn(async (id: string, session: Session, intent: string) => {
    expect(intent).toBe("ensure");
    sidebar.pool.add(session);
    session.activeSessionId = id;
    session.priming = true;
    const client = session.client = live(id, "loaded").client;
    started.release();
    await load.wait;
    sidebar.restoreAgentMessageCount(session, id);
    session.priming = false;
    sidebar.touch(session);
    sidebar.reapPool();
    return client;
  });
  const disk = (title: string, days = 90, extra = {}) => {
    const id = randomUUID();
    const dir = path.join(sessionsDirFor(home, cwd), id);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, "summary.json");
    const at = new Date(Date.now() - days * 86_400_000);
    fs.writeFileSync(file, JSON.stringify({ session_summary: title, num_messages: 2, updated_at: at.toISOString(), ...extra }));
    fs.utimesSync(file, at, at);
    return id;
  };
  const id = disk("Checkout totals");
  const query = async (query: string, remote = false): Promise<ChatMentionRow[]> => {
    await sidebar.onAdmittedMessage({ type: "mentionQuery", query, chatQueryId: 1 },
      remote ? "remote" : "local", remote ? "mobile" : undefined);
    return frames.at(-1)!.chats!;
  };
  const authorize = (handle: string) => sidebar.chatTargets.authorize("lead",
    'Ask @Checkout totals<afk-chat-mention handle="' + handle + '" length="16"/>');
  const pick = async () => {
    const [row] = await query("Checkout");
    authorize(row.handle);
    return row.handle;
  };
  const call = (handle: string, text = "check", sender = lead) => sidebar.agentMessaging().call(sender, "send_message", { handle, text });
  return { sidebar, meta, frames, live, lead, phone, cwd, started, load, disk, id, query, authorize, pick, call };
}

it("shows live rows first, then the newest eight across the pool and all ages, including on a phone", async () => {
  const { sidebar, meta, frames, phone, disk, id, query } = fixture();
  phone.turnToken = {} as any;
  meta.phone = { activeAt: Date.now() - 3.5 * 86_400_000 };
  for (let day = 1; day <= 10; day++) disk("Task " + day, day);
  const scan = vi.spyOn(sidebar, "scanHistoryCatalog");
  const rows = await query("");
  expect(frames[0]).toMatchObject({ historyPending: true, chats: [{ title: "Phone", working: true }] });
  expect(rows.map(row => row.title)).toEqual(["Task 1", "Task 2", "Task 3", "Phone", "Task 4", "Task 5", "Task 6", "Task 7"]);
  expect(rows[3]).toMatchObject({ working: true, handle: frames[0].chats![0].handle });
  const old = await query("out TOT", true);
  expect(old.map(row => row.title)).toEqual(["Checkout totals"]);
  expect(JSON.stringify(old)).not.toContain(id);
  expect(Object.keys(old[0]).sort()).toEqual(["handle", "harness", "machine", "project", "title", "working"]);
  expect(scan).toHaveBeenCalledTimes(1);
  expect(sidebar.startSession).not.toHaveBeenCalled();
  expect(sidebar.scheduleAdapterHistoryRefresh).not.toHaveBeenCalled();
});

it("joins a cold adapter listing and uses its provider for an old chat without saved metadata", async () => {
  const { sidebar, cwd, frames, query, authorize, call, load } = fixture();
  sidebar.adapterHistoryProviders = () => ["muse"];
  sidebar.museSessionCache = new Map();
  const listing = gate();
  sidebar.adapterHistoryRuns = new Map([["muse", listing.wait]]);
  const joins = vi.spyOn(sidebar.adapterHistoryRuns, "get");
  const result = query("Checkout");
  await vi.waitFor(() => expect(joins).toHaveBeenCalledWith("muse"));
  expect(frames[0]?.historyPending).toBe(true);
  sidebar.museSessionCache.set(projectProviderKey(cwd), [{
    id: "adapter", provider: "muse", displayName: "Checkout totals", cwd, updatedAt: 1, numMessages: 1,
  }]);
  listing.release();
  const matches = await result;
  expect(matches.map(row => row.title)).toEqual(["Checkout totals", "Checkout totals"]);
  expect(sidebar.scheduleAdapterHistoryRefresh).not.toHaveBeenCalled();
  expect(sidebar.startSession).not.toHaveBeenCalled();
  const handle = matches[1].handle;
  authorize(handle);
  load.release();
  expect((await call(handle)).text).toContain("queued:");
  expect(sidebar.runPreparedPrompt.mock.calls[0][0].activeSessionId).toBe("adapter");
  expect(sidebar.runPreparedPrompt.mock.calls[0][0].provider).toBe("muse");
});

it("excludes helpers, automation, deleted, empty, read-only and unauthorized chats, even with cached rows", async () => {
  const { sidebar, meta, phone, disk, cwd, query } = fixture();
  phone.hasHistory = false;
  disk("sub", 1, { session_kind: "subagent" });
  disk("auto", 1, { session_kind: "headless" });
  disk("", 1, { num_messages: 0 });
  const helper = disk("helper");
  sidebar.isHelperSession = (id: string) => id === helper;
  meta[disk("old")] = { continuedIn: "new" };
  sidebar.recentRemovedIds = new Set([disk("removed")]);
  sidebar.adapterHistoryProviders = () => ["muse"];
  const row = { id: "adapter", provider: "muse", displayName: "Ancient", cwd, updatedAt: 1, numMessages: 1 };
  sidebar.museSessionCache = new Map([[projectProviderKey(cwd), [row, { ...row, id: "outside", cwd: cwd + "-other" }]]]);
  expect((await query("")).map(row => row.title)).toEqual(["Checkout totals", "Ancient"]);
});

it("keeps suggestions inert, list_sessions live-only and authorization specific to the sender", async () => {
  const { sidebar, lead, phone, query, authorize, call } = fixture();
  const [row] = await query("Checkout");
  const list = JSON.parse((await sidebar.agentMessaging().call(lead, "list_sessions", {})).text);
  expect(list.map((entry: any) => entry.title)).toEqual(["Sender", "Phone"]);
  expect((await call(row.handle)).isError).toBe(true);
  authorize(row.handle);
  expect((await call(row.handle, "hi", phone)).isError).toBe(true);
  expect((await call(randomUUID())).isError).toBe(true);
  await sidebar.disposeSession(phone);
  expect((await call(list[1].handle)).isError).toBe(true);
  expect(sidebar.startSession).not.toHaveBeenCalled();
});

it("joins two messages to one load, waits through replay and runs each once without taking a view", async () => {
  const { sidebar, lead, phone, pick, call, load, started, id } = fixture();
  const handle = await pick();
  const sends = [call(handle, "first"), call(handle, "second")];
  await started.wait;
  const session = sidebar.sessionLoadReservations.get(id).session;
  expect(session.agentMessages.hasApproved).toBe(false);
  expect(sidebar.runPreparedPrompt).not.toHaveBeenCalled();
  load.release();
  const replies = await Promise.all(sends);
  expect(replies.every(reply => reply.text.startsWith("queued:"))).toBe(true);
  expect(sidebar.startSession).toHaveBeenCalledTimes(1);
  expect(sidebar.runPreparedPrompt.mock.calls.map((args: any[]) => [args[0] === session, args[2].split("\n").at(-1)]))
    .toEqual([[true, "first"], [true, "second"]]);
  expect(sidebar.focused).toBe(lead);
  expect(sidebar.remoteClients.active("mobile")).toBe(phone);
  expect(sidebar.editorChats.size).toBe(0);
  expect(sidebar.followSessionWorkspace).not.toHaveBeenCalled();
});

it("a desk click during a wake joins its client", async () => {
  const { sidebar, pick, call, started, load, id, cwd } = fixture();
  const send = call(await pick());
  await started.wait;
  const click = sidebar.openSession(id, cwd);
  load.release();
  await Promise.all([send, click]);
  expect(sidebar.focused).toBe(sidebar.runPreparedPrompt.mock.calls[0][0]);
  expect(sidebar.startSession).toHaveBeenCalledTimes(1);
});

it.each(["stop", "ended", "replaced"])("does not deliver after the sending turn changes during load (%s)", async reason => {
  const { sidebar, pick, call, lead, started, load, id } = fixture();
  const send = call(await pick());
  await started.wait;
  const turn = lead.turnToken!;
  if (reason === "stop") turn.stopRequested = true;
  else {
    endTurn(lead, turn);
    if (reason === "replaced") beginTurn(lead);
  }
  load.release();
  expect((await send).text).toContain("not queued");
  expect(sidebar.liveSessionById(id).agentMessages.hasMessages).toBe(false);
  expect(sidebar.runPreparedPrompt).not.toHaveBeenCalled();
});

it("omits another window's managed chat and refuses a pick made before the move", async () => {
  const { sidebar, meta, id, cwd, pick, query, call, live } = fixture();
  const handle = await pick();
  sidebar.host.openWorktreeWindow = vi.fn();
  sidebar.workspaceRoot = () => path.dirname(cwd);
  meta[id] = { managedWorktreeId: "tree", worktreePath: cwd, managedWorktreeProject: path.dirname(cwd) };
  expect(await query("Checkout")).toEqual([]);
  expect((await call(handle)).text).toContain("another window");
  sidebar.pool.add(live(id, "Checkout totals"));
  expect(await query("Checkout")).toEqual([]);
  expect(sidebar.host.openWorktreeWindow).not.toHaveBeenCalled();
  expect(sidebar.startSession).not.toHaveBeenCalled();
});

it("rejects a replaced managed checkout even when the directory still exists", async () => {
  const { sidebar, meta, id, cwd, pick, call } = fixture();
  const handle = await pick();
  meta[id] = { managedWorktreeId: "tree", worktreePath: cwd, managedWorktreeProject: path.dirname(cwd) };
  sidebar.managedWorktrees = { hasCheckout: vi.fn(async () => false) };
  expect((await call(handle)).text).toContain("folder is missing");
  expect(sidebar.managedWorktrees.hasCheckout).toHaveBeenCalledWith("tree", cwd);
  expect(sidebar.startSession).not.toHaveBeenCalled();
});

it("keeps the opening recipient in a full pool even when every other chat is busy", async () => {
  const { sidebar, pick, call, live, load, phone } = fixture();
  phone.status = "working";
  const handle = await pick();
  for (let i = 0; i < 8; i++) sidebar.pool.add(Object.assign(live("busy" + i, "busy"), { status: "working" }));
  load.release();
  expect((await call(handle)).text).toContain("queued:");
  expect(sidebar.runPreparedPrompt).toHaveBeenCalledTimes(1);
});

it("waits for a phone's reservation even if the client already shows an id", async () => {
  const { sidebar, pick, call, live, id } = fixture();
  const handle = await pick();
  const { reservation } = sidebar.reserveSessionLoad(id, "mobile");
  const held = live(id, "Checkout totals");
  sidebar.pool.add(held);
  const send = call(handle);
  expect(sidebar.runPreparedPrompt).not.toHaveBeenCalled();
  sidebar.releaseSessionLoad(id, reservation);
  expect((await send).text).toContain("queued:");
  expect(sidebar.startSession).not.toHaveBeenCalled();
  expect(sidebar.runPreparedPrompt.mock.calls[0][0]).toBe(held);
});

it("never substitutes a same-title chat after deletion, even if the old id returns", async () => {
  const { sidebar, pick, call, live, id } = fixture();
  const handle = await pick();
  sidebar.forgetRecentSessions([id]);
  sidebar.pool.add(live("another", "Checkout totals"));
  sidebar.pool.add(live(id, "Checkout totals"));
  expect((await call(handle)).isError).toBe(true);
  expect(sidebar.startSession).not.toHaveBeenCalled();
  expect(sidebar.runPreparedPrompt).not.toHaveBeenCalled();
});

it("never retries a failed concurrent phone load", async () => {
  const { sidebar, pick, call, id } = fixture();
  const handle = await pick();
  const { reservation } = sidebar.reserveSessionLoad(id, "mobile");
  const send = call(handle);
  sidebar.releaseSessionLoad(id, reservation, new Error("failed"));
  expect((await send).text).toContain("Could not load");
  expect(sidebar.startSession).not.toHaveBeenCalled();
});

it("keeps a live pick through reaping, including the three-message stop", async () => {
  const { sidebar, pick, call, live, id, load } = fixture();
  const session = live(id, "Checkout totals");
  sidebar.pool.add(session);
  const handle = await pick();
  for (let i = 0; i < 3; i++) expect((await call(handle)).text).toContain("queued:");
  session.lastActiveAt = 1;
  sidebar.reapPool();
  expect(sidebar.pool.has(session)).toBe(false);
  load.release();
  expect((await call(handle)).text).toContain("waiting for approval");
  expect(sidebar.runPreparedPrompt).toHaveBeenCalledTimes(3);
  expect(sidebar.startSession).toHaveBeenCalledTimes(1);
  const reopened = sidebar.liveSessionById(id);
  reopened.lastActiveAt = 1;
  sidebar.reapPool();
  expect(sidebar.pool.has(reopened)).toBe(true);
  const [card] = reopened.agentMessages.snapshot();
  expect(card.text).toBe("check");
  reopened.agentMessages.dismiss(card.id);
  sidebar.reapPool();
  expect(sidebar.pool.has(reopened)).toBe(false);
});

it.each(["failed", "wrong id", "sender replaced", "revoked"])("fails closed after a load with %s", async reason => {
  const { sidebar, pick, call, lead, id } = fixture();
  sidebar.startSession.mockImplementation(async (_: string, session: Session) => {
    const client = session.client = { sessionId: reason === "wrong id" ? "other" : id } as any;
    sidebar.pool.add(session);
    if (reason === "sender replaced") lead.client = { ...lead.client } as any;
    if (reason === "revoked") sidebar.authorizedSessionCwds = () => [];
    return reason === "failed" ? undefined : client;
  });
  const reply = await call(await pick());
  expect(reply.isError).toBe(true);
  expect(sidebar.startSession).toHaveBeenCalledTimes(1);
  expect(sidebar.runPreparedPrompt).not.toHaveBeenCalled();
  expect(sidebar.sessionLoadReservations.size).toBe(0);
  for (const session of sidebar.pool) expect(session.agentMessages.hasApproved).toBe(false);
});

it("reports a disconnected agent or missing folder before starting a client", async () => {
  const { sidebar, pick, call, cwd } = fixture();
  const handle = await pick();
  sidebar.usableProviders = () => [];
  expect((await call(handle)).text).toContain("not connected");
  sidebar.usableProviders = () => ["grok"];
  fs.rmdirSync(cwd);
  expect((await call(handle)).text).toContain("folder is missing");
  expect(sidebar.startSession).not.toHaveBeenCalled();
});

it("never delivers when a slow open finishes after the deadline", async () => {
  const { sidebar, pick, call, started, load, id } = fixture();
  const handle = await pick();
  vi.useFakeTimers();
  const send = call(handle);
  await started.wait;
  const opening = sidebar.openingForMessage.get(id);
  await vi.advanceTimersByTimeAsync(20_000);
  expect((await send).text).toContain("not queued");
  load.release();
  await opening;
  expect(sidebar.runPreparedPrompt).not.toHaveBeenCalled();
});
