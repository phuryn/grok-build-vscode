import { afterEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { AcpClient } from "../src/acp";
import type { HostMsg } from "../src/protocol";
import { RemoteClientState } from "../src/remote-client-state";
import { Session, turnIsInFlight } from "../src/session";
import {
  defaultFs, discoverRepos, findSessionCatalogCwd, indexSessions, indexWellFormedSessions,
  listSessions, readSessionEntries, sessionsDirFor, type SessionMetaOverrides,
} from "../src/sessions";
import { GrokSidebar } from "../src/sidebar";
import { bootWebview, dispatch } from "./webview-harness";

const first = "2cce35d7-a6d9-4cf0-80c6-09bf853ed077";
const second = "041f1eb4-d169-41be-99ae-b2a359737e82";
const third = "208283c9-1696-4f41-8de0-4546b086d18d";
const title = "Request to Reply With Single Word OK";
const roots: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) fs.rmSync(root, { force: true, recursive: true, maxRetries: 5, retryDelay: 100 });
});

function fixture() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "grok-agent-host-")));
  roots.push(root);
  const grokHome = path.join(root, "account home");
  vi.stubEnv("HOME", root);
  vi.stubEnv("USERPROFILE", root);
  vi.stubEnv("GROK_HOME", grokHome);
  const cwd = path.join(root, "project");
  const other = path.join(root, "other");
  for (const folder of [cwd, other]) fs.mkdirSync(folder);
  const now = Date.now();
  const hostDir = (id: string) => path.join(grokHome, "agent-host", "sessions", id);
  const writeHost = (id: string, workspace: string, fields: Record<string, unknown> = {}) => {
    const dir = hostDir(id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify({
      schemaVersion: 1, sessionId: id, origin: "host-native", createdAtMs: now - 60_000,
      updatedAtMs: now - 30_000, title, isArchived: false, workspacePaths: [workspace],
      latestRootBlobIdHex: "890c9e1198d487cc12f0b0d6c482323e5e7bc31a33033863257144ee498cbeba",
      ...fields,
    }));
    return dir;
  };
  const writeLegacy = (id: string, workspace: string, updatedAt: number) => {
    const dir = path.join(sessionsDirFor(grokHome, workspace), id);
    fs.mkdirSync(dir, { recursive: true });
    const summary = path.join(dir, "summary.json");
    fs.writeFileSync(summary, JSON.stringify({ session_summary: "Legacy title", num_messages: 2, updated_at: new Date(updatedAt).toISOString() }));
    fs.utimesSync(summary, updatedAt / 1000, updatedAt / 1000);
    return dir;
  };
  return { root, grokHome, cwd, other, now, hostDir, writeHost, writeLegacy };
}

describe("Grok unified disk catalog", () => {
  it.each([
    ["win32", "C:\\Users\\Admin\\work\\ws", "c:/users/admin/WORK/ws/", "C:\\Users\\Admin\\work\\elsewhere"],
    ["linux", "/home/me/work/ws", "/home/me/work/ws/", "/home/me/work/WS"],
  ] as const)("lists and resumes only in a matching trusted %s folder", (platform, workspace, cwd, other) => {
    const { grokHome, now, writeHost } = fixture();
    writeHost(first, workspace);
    writeHost(second, other, { origin: "imported", title: undefined });
    const options = { fs: defaultFs, grokHome, platform };
    expect(listSessions({ ...options, cwd, overrides: {} })).toMatchObject([
      { id: first, cwd, displayName: title, createdAt: now - 60_000, updatedAt: now - 30_000 },
    ]);
    expect(listSessions({ ...options, cwd: other, overrides: { [second]: { autoName: "First prompt" } } })).toMatchObject([
      { id: second, cwd: other, displayName: "First prompt" },
    ]);
    expect(findSessionCatalogCwd({ ...options, id: first, candidates: [other, cwd] })).toBe(cwd);
    expect(findSessionCatalogCwd({ ...options, id: first, candidates: [other] })).toBeUndefined();
  });

  it("discovers projects and desktop seed timestamps in a unified-only home", () => {
    const { root, grokHome, cwd, other, now, writeHost } = fixture();
    writeHost(first, cwd);
    writeHost(second, cwd, { updatedAtMs: now });
    writeHost(third, other);
    const options = { fs: defaultFs, grokHome };
    expect(discoverRepos({ ...options, pins: {}, tmpDir: path.join(root, "scratch") })).toMatchObject([
      { cwd, updatedAt: now }, { cwd: other, updatedAt: now - 30_000 },
    ]);
    expect(indexWellFormedSessions({ ...options, cwd })).toEqual([
      { id: second, mtimeMs: now }, { id: first, mtimeMs: now - 30_000 },
    ]);
  });

  it("sorts a mixed catalog by activity and shows one row for an id in both stores", () => {
    const { grokHome, cwd, now, writeHost, writeLegacy } = fixture();
    writeHost(first, cwd, { updatedAtMs: now - 40_000 });
    writeHost(second, cwd);
    writeLegacy(second, cwd, now - 60_000);
    writeLegacy(third, cwd, now - 1000);
    const rows = listSessions({ fs: defaultFs, grokHome, cwd, overrides: { [second]: { customName: "My chat", pinnedAt: now } } });
    expect(rows.map((entry) => entry.id)).toEqual([third, second, first]);
    expect(rows.find((row) => row.id === second)).toMatchObject({ rawSummary: title, displayName: "My chat", pinnedAt: now });
    expect(rows.find((row) => row.id === third)).toMatchObject({ displayName: "Legacy title", numMessages: 2 });
  });

  it("skips archived and malformed folders, logs each malformed folder once and sees repairs", () => {
    const { root, grokHome, cwd, other, now, writeHost, hostDir } = fixture();
    writeHost(first, cwd);
    writeHost(second, other, { isArchived: true });
    writeHost(third, cwd, { workspacePaths: undefined });
    fs.mkdirSync(hostDir("partial"));
    fs.mkdirSync(hostDir("bad-json"));
    fs.writeFileSync(path.join(hostDir("bad-json"), "meta.json"), "{");
    const log = vi.fn();
    const options = { fs: defaultFs, grokHome, cwd, log };
    for (let pass = 0; pass < 2; pass++) {
      expect(indexSessions(options).map((entry) => entry.id)).toEqual([first]);
      expect(readSessionEntries({ ...options, ids: [second, third, "partial", "bad-json"], overrides: {} })).toEqual([]);
    }
    expect(log).toHaveBeenCalledTimes(3);
    expect(discoverRepos({ ...options, pins: {}, tmpDir: path.join(root, "scratch") }).map((repo) => repo.cwd)).toEqual([cwd]);
    writeHost("partial", cwd, { updatedAtMs: now });
    expect(indexSessions(options).map((entry) => entry.id)).toEqual(["partial", first]);
  });

  it("does not use a legacy duplicate to authorize a unified conversation from another folder", () => {
    const { grokHome, cwd, other, now, writeHost, writeLegacy } = fixture();
    writeHost(first, other);
    writeLegacy(first, cwd, now);
    const options = { fs: defaultFs, grokHome };
    expect(findSessionCatalogCwd({ ...options, id: first, candidates: [cwd] })).toBeUndefined();
    expect(indexSessions({ ...options, cwd })).toEqual([]);
    expect(indexSessions({ ...options, cwd: other }).map((entry) => entry.id)).toEqual([first]);
  });
});

function coldSidebar(folders: string[], overrides: SessionMetaOverrides = {}) {
  const sidebar = Object.create(GrokSidebar.prototype) as any;
  sidebar.host = {
    canSwitchWorkspaceFolder: true, appendLine: vi.fn(),
    showErrorMessage: vi.fn(), showInformationMessage: vi.fn(), showWarningMessage: vi.fn(),
  };
  sidebar.openWorkspaceFolders = () => folders;
  sidebar.workspaceRoot = () => folders[0];
  sidebar.worktreeCache = [];
  sidebar.focused = new Session();
  sidebar.pool = new Set();
  sidebar.remoteClients = new RemoteClientState<Session>(folders[0]);
  sidebar.sessionCache = new Map();
  sidebar.codexSessionCache = new Map();
  sidebar.claudeSessionCache = new Map();
  sidebar.state = { get: (key: string, fallback: unknown) => key === "grok.sessionMeta" ? overrides : fallback };
  sidebar.connectedProviders = () => ["grok"];
  sidebar.providerConnectionState = { grok: true };
  sidebar.refreshWorktreeCache = vi.fn();
  sidebar.dotForId = () => "cold";
  sidebar.locateProvider = vi.fn(() => { throw new Error("unexpected Grok CLI lookup"); });
  return sidebar;
}

it("rebuilds Projects, Recent and pins from disk after restart and refreshes a title at the same activity time", async () => {
  const { cwd, other, now, writeHost } = fixture();
  writeHost(first, cwd);
  writeHost(second, other, { updatedAtMs: now });
  writeHost(third, other, { updatedAtMs: now - 1000 });
  const sidebar = coldSidebar([cwd, other], {
    [first]: { sentAt: now - 1000, providerCwd: cwd, pinnedAt: now, pinnedCwd: cwd },
    [second]: { sentAt: now, providerCwd: other },
  });
  expect(sidebar.buildSessionsList(cwd).entries.map((row: any) => row.id)).toEqual([first]);
  expect(sidebar.buildSessionsList(other).entries.map((row: any) => row.id)).toEqual([second, third]);
  sidebar.postRecentSessions = vi.fn();
  sidebar.buildRecentSessions();
  await sidebar.recentHistoryRefresh;
  expect(sidebar.buildRecentSessions().entries.map((row: any) => row.id)).toEqual([second, third, first]);
  expect(sidebar.buildPinnedSessions().entries.map((row: any) => row.id)).toEqual([first]);
  writeHost(first, cwd, { title: "Refreshed title" });
  expect(sidebar.buildSessionsList(cwd).entries[0].displayName).toBe("Refreshed title");
  expect(sidebar.locateProvider).not.toHaveBeenCalled();
});

it("keeps the normal local resume gate and uses the unified title in the conversation", () => {
  const { cwd, other, writeHost } = fixture();
  writeHost(first, cwd);
  writeHost(second, other);
  // A stale host-owned cwd hint cannot give a closed folder permission.
  const sidebar = coldSidebar([cwd], { [second]: { providerCwd: other } });
  const session = new Session();
  expect(sidebar.configureLocalResumeSession(session, first, cwd)).toBe(true);
  expect(session.cwd).toBe(cwd);
  expect(sidebar.configureLocalResumeSession(new Session(), second, other)).toBe(false);
  session.activeSessionId = first;
  session.hasHistory = true;
  expect(sidebar.sessionDisplayName(session)).toBe(title);
});

it("checks unified workspace metadata even for a recorded worktree binding", () => {
  const { cwd, other, writeHost } = fixture();
  writeHost(first, other);
  const sidebar = coldSidebar([cwd], { [first]: { managedWorktreeId: "worktree", worktreePath: cwd } });
  expect(sidebar.configureLocalResumeSession(new Session(), first, cwd)).toBe(false);
});

function fakeCli(root: string, grokHome: string, failId?: string, hold = false) {
  const transcript = path.join(root, "cli-calls.jsonl");
  const writerPid = path.join(root, "writer-pid");
  const gate = path.join(root, "delete-release");
  const script = path.join(root, "fake-grok.cjs");
  fs.writeFileSync(script, `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
const home = process.env.GROK_HOME;
if (home !== ${JSON.stringify(grokHome)} || args.length !== 3 ||
    args[0] !== "sessions" || args[1] !== "delete" || !/^[a-z0-9-]+$/.test(args[2])) process.exit(2);
const call = { args, home, cwd: process.cwd() };
if (${hold}) {
  const pid = Number(fs.readFileSync(${JSON.stringify(writerPid)}, "utf8"));
  try { process.kill(pid, 0); call.writerExited = false; }
  catch (error) { if (error.code !== "ESRCH") throw error; call.writerExited = true; }
}
fs.appendFileSync(${JSON.stringify(transcript)}, JSON.stringify(call) + "\\n");
function finish() {
  if (args[2] === ${JSON.stringify(failId)} && (!${hold} || !fs.existsSync(${JSON.stringify(gate)} + ".failed"))) {
    if (${hold}) fs.writeFileSync(${JSON.stringify(gate)} + ".failed", "");
    process.stderr.write("Session has a writer lease");
    process.exit(7);
  }
  fs.rmSync(path.join(home, "agent-host", "sessions", args[2]), { recursive: true });
}
if (${hold}) {
  const timer = setInterval(() => {
    if (!fs.existsSync(${JSON.stringify(gate)})) return;
    clearInterval(timer);
    finish();
  }, 20);
} else {
  finish();
}
`);
  let executable = script;
  if (process.platform === "win32") {
    executable = path.join(root, "fake-grok.cmd");
    fs.writeFileSync(executable, `@echo off\r\n"${process.execPath}" "${script}" %*\r\n`);
  } else {
    fs.chmodSync(script, 0o755);
  }
  const calls = (): Array<{ args: string[]; home: string; cwd: string; writerExited?: boolean }> => fs.existsSync(transcript)
    ? fs.readFileSync(transcript, "utf8").trim().split("\n").map((line) => JSON.parse(line))
    : [];
  return { executable, calls, writerPid, release: () => fs.writeFileSync(gate, "") };
}

function deletionSidebar(cwd: string, cli: string, overrides: SessionMetaOverrides = {}) {
  const sidebar = coldSidebar([cwd], overrides);
  // Use the real path locator with the same configuration the host reads.
  sidebar.locateProvider = GrokSidebar.prototype["locateProvider"];
  sidebar.host.getConfiguration = () => ({ get: () => cli });
  sidebar.localRepoCatalogEntries = () => [{ cwd, available: true }];
  sidebar.selectedRepoCwd = cwd;
  sidebar.sessionLoadReservations = new Map();
  for (const method of [
    "removeUploadsForSessions", "removeSessionContinuationMeta", "removePlanReviews",
    "postSessionsList", "sendLocalRepoSessionsPreview", "refreshRemoteRepoPreview",
  ]) sidebar[method] = vi.fn();
  return sidebar;
}

it("closes a live writer before using the configured CLI and account home to delete", async () => {
  const { root, grokHome, cwd, writeHost, writeLegacy, now } = fixture();
  const dir = writeHost(first, cwd);
  const legacy = writeLegacy(first, cwd, now);
  const { executable, calls } = fakeCli(root, grokHome);
  const sidebar = deletionSidebar(cwd, executable);
  const live = sidebar.focused;
  live.cwd = cwd;
  live.activeSessionId = first;
  live.hasHistory = true;
  sidebar.pool.add(live);
  let release!: () => void;
  const exited = new Promise<void>((resolve) => { release = resolve; });
  const dispose = vi.fn(() => exited);
  live.client = { dispose };
  sidebar.detachClient = vi.fn(() => live.client);
  sidebar.disposeSession = vi.fn();
  sidebar.viewIsOnDeleted = () => false;
  const directRemove = vi.spyOn(defaultFs, "rmSync");
  const deleting = sidebar.deleteSession(first, title, "local");
  expect(dispose).toHaveBeenCalledOnce();
  expect(calls()).toEqual([]);
  expect(fs.existsSync(dir)).toBe(true);
  release();
  await deleting;
  expect(calls()).toEqual([{ args: ["sessions", "delete", first], home: grokHome, cwd: grokHome }]);
  expect(fs.existsSync(dir)).toBe(false);
  expect(fs.existsSync(legacy)).toBe(false);
  expect(directRemove.mock.calls.map(([dir]) => dir)).toEqual([legacy]);
  expect(sidebar.disposeSession).toHaveBeenCalledWith(live);
  expect(sidebar.host.showErrorMessage).not.toHaveBeenCalled();
});

it.each([
  { origin: "local", fails: false },
  { origin: "remote", fails: false },
  { origin: "remote", fails: true },
] as const)("deletes a replying unified chat from $origin (first attempt fails: $fails)", async ({ origin, fails }) => {
  const { root, grokHome, cwd, writeHost } = fixture();
  const dir = writeHost(first, cwd);
  const { executable, calls, writerPid, release } = fakeCli(root, grokHome, fails ? first : undefined, true);
  vi.stubEnv("FAKE_GROK_WRITER_PID_FILE", writerPid);
  const sidebar = deletionSidebar(cwd, executable);
  sidebar.dotForId = GrokSidebar.prototype["dotForId"];
  sidebar.pendingConfirms = new Map();
  sidebar.remoteVoice = new Map();
  sidebar.terminalManager = { releaseOwnedBy: () => 0 };
  sidebar.defaultProviderForProject = () => "grok";
  sidebar.sessionCwd = (session: Session) => session.cwd ?? cwd;
  for (const name of [
    "mirrorToProjectsRail", "postRepoCatalog", "persistWorktreeBinding", "sweepEmptySessions", "sendRemoteSessionList",
    "startTurnDiffBaseline", "noteSessionActivity", "reportActivation", "maybeAskToAddProject", "refreshSessionOrderAfterTurn",
  ]) sidebar[name] = vi.fn();

  const desk = bootWebview({ vscode: true });
  const phone = bootWebview({ remote: true });
  const deskFrames: HostMsg[] = [];
  const phoneFrames: HostMsg[] = [];
  const sendDesk = (msg: HostMsg) => { deskFrames.push(msg); dispatch(desk.window, { ...msg }); };
  const sendPhone = (msg: HostMsg) => { phoneFrames.push(msg); dispatch(phone.window, { ...msg }); };
  sidebar.view = { webview: { postMessage: sendDesk } };
  sidebar.sendRemoteClient = (_id: string, msg: HostMsg) => sendPhone(msg);
  sidebar.postSessionsList = () => {
    sendDesk(sidebar.buildSessionsList(cwd, undefined, sidebar.focused.activeSessionId));
    sendPhone(sidebar.buildSessionsList(cwd, undefined, sidebar.remoteClients.active("phone")?.activeSessionId));
  };
  sidebar.post = sendDesk;
  sidebar.localizeHistoryMessage = (msg: HostMsg) => msg;

  const acpClients: AcpClient[] = [];
  async function connect(session: Session, id?: string): Promise<AcpClient> {
    const extension = process.platform === "win32" ? "cmd" : "sh";
    const client = new AcpClient({
      cliPath: path.join(__dirname, "fixtures", `fake-grok-acp.${extension}`),
      cwd, env: { ...process.env }, log: sidebar.host.appendLine,
    });
    acpClients.push(client);
    await client.start();
    if (id) await client.loadSession(id);
    else await client.newSession();
    session.client = client;
    session.activeSessionId = client.sessionId;
    sidebar.pool.add(session);
    sidebar.emit(session, { type: "session", sessionId: client.sessionId, provider: "grok", models: [] });
    sidebar.emit(session, { type: "sessionName", sessionId: client.sessionId, name: id ? title : "New session" });
    sidebar.emit(session, { type: "setBusy", value: false });
    return client;
  }
  // Keep the editor/bootstrap services stubbed while starting actual fake ACP clients.
  sidebar.startSession = (id?: string, session: Session = sidebar.focused) => connect(session, id);
  const live: Session = sidebar.focused;
  live.cwd = cwd;
  live.hasHistory = true;
  sidebar.remoteClients.ready("phone");
  sidebar.remoteClients.select("phone", cwd);
  sidebar.remoteClients.setActive("phone", live);
  const surfaces = [desk, phone];
  const bindings = (): Array<Session | undefined> => [sidebar.focused, sidebar.remoteClients.active("phone")];
  const transcript = (surface: typeof desk) => surface.doc.getElementById("messages")!.textContent;
  const sendButton = (surface: typeof desk) => surface.doc.getElementById("send-btn")!;
  const stop = "SCENARIO_DELETE_DURING_REPLY";
  const deleteFromHost = () => sidebar.onMessage({ type: "deleteSession", id: first, cwd },
    origin, origin === "remote" ? "phone" : undefined);
  let sending: Promise<void> | undefined;
  let deleting: Promise<void> | undefined;
  try {
    const client = await connect(live, first);
    client.on("messageChunk", (text: string) => sidebar.emit(live, { type: "messageChunk", text }));
    sending = sidebar.runPreparedPrompt(live, client, stop, [{ type: "text", text: stop }], { origin: "local" });
    await vi.waitFor(() => {
      expect(turnIsInFlight(live)).toBe(true);
      for (const surface of surfaces) {
        expect(transcript(surface)).toContain("Partial reply from the old chat");
        expect(sendButton(surface).title).toBe("Stop");
      }
    }, { timeout: 10_000 });

    deleting = deleteFromHost();
    await vi.waitFor(() => expect(calls()).toHaveLength(1), { timeout: 10_000 });
    expect(calls()[0]).toMatchObject({ args: ["sessions", "delete", first], writerExited: true });
    await sending;
    expect(turnIsInFlight(live)).toBe(false);
    expect(fs.existsSync(dir)).toBe(true); // The fake CLI is still waiting for the release.
    await Promise.all(surfaces.map(surface => new Promise<void>(resolve =>
      surface.window.requestAnimationFrame(() => resolve()))));
    for (const surface of surfaces) {
      expect.soft(transcript(surface)).not.toContain("Partial reply from the old chat");
      expect.soft(transcript(surface)).not.toContain(stop);
      expect.soft(surface.doc.querySelector("[data-error-code='interrupted-send']")).toBeNull();
      expect.soft(sendButton(surface).title).not.toBe("Stop");
    }

    release();
    await deleting;
    await vi.waitFor(() => {
      for (const session of bindings()) expect(session?.activeSessionId).toBeDefined();
    }, { timeout: 10_000 });
    for (const session of bindings()) {
      expect.soft(session?.activeSessionId).not.toBe(first);
      expect.soft(session?.hasHistory).toBe(false);
    }
    const rowIds = () => sidebar.buildSessionsList(cwd).entries.map((entry: { id: string }) => entry.id);
    if (fails) {
      expect.soft(rowIds()).toContain(first);
      expect.soft(sidebar.dotForId(first)).toBe("none");
      expect.soft(phoneFrames.filter(msg => msg.type === "error")).toEqual([
        { type: "error", text: "Grok could not delete this conversation. Please try again." },
      ]);
      expect.soft(phone.doc.querySelectorAll(".msg.error")).toHaveLength(1);
      await deleteFromHost();
      expect(calls()).toHaveLength(2);
    }
    expect.soft(rowIds()).not.toContain(first);
    expect.soft(fs.existsSync(dir)).toBe(false);
    for (const surface of surfaces) {
      expect.soft(surface.doc.querySelector("[data-error-code='interrupted-send']")).toBeNull();
      expect.soft(surface.doc.querySelector(".msg.user, .msg.agent")).toBeNull();
      expect.soft(sendButton(surface).title).toBe("Send");
    }
    for (const output of [deskFrames, phoneFrames]) {
      expect.soft(output.some(msg => msg.type === "error" && msg.code === "interrupted-send")).toBe(false);
    }
    expect(sidebar.host.showErrorMessage).not.toHaveBeenCalled();
  } finally {
    release();
    await Promise.allSettled([deleting, ...acpClients.map(client => client.dispose()), sending]);
    await Promise.all(surfaces.map(surface => surface.window.happyDOM.close()));
  }
}, 30_000);

it("clears mixed history through each store and keeps reserved, archived, out-of-project and refused rows", async () => {
  const { root, grokHome, cwd, other, now, writeHost, writeLegacy } = fixture();
  const removed = writeHost(first, cwd);
  const reserved = writeHost(second, cwd);
  const refused = writeHost(third, cwd);
  const legacy = writeLegacy("legacy", cwd, now);
  const refusedLegacy = writeLegacy(third, cwd, now);
  const archived = writeHost("archived", cwd, { isArchived: true });
  const elsewhere = writeHost("elsewhere", other);
  const { executable, calls } = fakeCli(root, grokHome, third);
  const sidebar = deletionSidebar(cwd, executable);
  sidebar.sessionLoadReservations.set(second, { expiresAt: now + 60_000 });
  await sidebar.clearAllSessions(cwd, "local");
  expect(calls().map(({ args }) => args)).toEqual(expect.arrayContaining([
    ["sessions", "delete", first], ["sessions", "delete", third],
  ]));
  expect(calls()).toHaveLength(2);
  expect([removed, legacy].map(fs.existsSync)).toEqual([false, false]);
  expect([reserved, refused, refusedLegacy, archived, elsewhere].every(fs.existsSync)).toBe(true);
  expect(sidebar.host.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining("Session has a writer lease"));
  expect(sidebar.removeSessionContinuationMeta).toHaveBeenCalledWith(["legacy", first]);
});
