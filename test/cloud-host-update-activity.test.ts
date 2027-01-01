import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { CLOUD_UPDATE_BOOT_MARKER, cloudHostBootSupportsUpdate, cloudHostBusyReason, cloudLiveWorkflowRuns } from "../src/cloud-host-update";
import { GrokSidebar } from "../src/sidebar";
import { Session } from "../src/session";
import { parseRunProgressUpdate } from "../src/run-progress";

vi.mock("node:os", async (original) => ({ ...await original<typeof import("node:os")>(), homedir: vi.fn() }));
let home: string;
const sidebars: any[] = [];
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(10_000_000);
  home = mkdtempSync(join(tmpdir(), "cloud-activity-"));
  vi.mocked(homedir).mockReturnValue(home);
  vi.stubEnv("GROK_CLOUD_ENVIRONMENT", "1");
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ latest: "4.13.1", mandatoryBelow: "4.13.1" }) })));
});
afterEach(() => {
  for (const sidebar of sidebars.splice(0)) sidebar.cloudHostUpdate?.dispose();
  vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals();
  rmSync(home, { recursive: true, force: true });
});

function fixture(boot: string | null = `${CLOUD_UPDATE_BOOT_MARKER}() { :; }`, provider: Session["provider"] = "grok") {
  if (boot !== null) writeFileSync(join(home, "afkpilot-boot.sh"), boot);
  mkdirSync(join(home, "afkpilot"), { recursive: true });
  writeFileSync(join(home, "afkpilot", ".afkpilot-asset"), "Grok-Build-Desktop-4.13.0-linux-x86_64.AppImage");
  const sidebar = Object.create(GrokSidebar.prototype) as any;
  const session = new Session(); session.provider = provider;
  const runningCommand = vi.fn();
  Object.assign(sidebar, {
    host: { exitCloudHost: vi.fn(), appendLine: vi.fn() },
    uplink: { publishCloudUpdate: vi.fn(), maintenance: vi.fn(async () => {}) },
    focused: new Session(), pool: new Set([session]), cloudHostWork: 0,
    cloudWorkflowReceivedAt: new WeakMap(), cloudLastAgentActivity: -Infinity,
    terminalManager: { runningCommand, anyRunning: () => !!runningCommand() }, deviceLoginInFlight: () => false,
    state: { get: (_key: string, fallback: unknown) => fallback },
    relayUrl: () => "wss://relay.invalid", workflowCompletion: vi.fn(),
    sendRemoteSession: vi.fn(), postLocal: vi.fn(),
  });
  sidebars.push(sidebar);
  sidebar.startCloudHostUpdate();
  const client = new EventEmitter();
  sidebar.trackCloudAgentActivity(session, client, session.gen);
  client.on("subagentLifecycle", update => sidebar.emit(session, { type: "runProgress", update }));
  const workflow = (done = false, id = "run") => client.emit("subagentLifecycle", parseRunProgressUpdate({
    sessionUpdate: "workflow_updated", run_id: id, status: done ? "completed" : "active",
  }));
  return { sidebar, session, client, workflow, update: sidebar.cloudHostUpdate, exit: sidebar.host.exitCloudHost };
}

function serverInstall() {
  const app = join(home, ".local", "share", "afk-pilot-server");
  mkdirSync(join(app, "agents"), { recursive: true });
  vi.stubEnv("GROK_SERVER_UPDATE_DIR", app);
  const stamps = ["host-checked", ...["grok", "claude", "codex", "muse"].map(a => join("agents", a + ".checked"))];
  const keep = ["owner", "device", "run", "agents/credentials", "projects", "other.checked"];
  for (const file of [...stamps, ...keep]) writeFileSync(join(app, file), "keep");
  writeFileSync(join(app, "asset"), "https://example.test/Grok-Build-Desktop-4.12.0-linux-x86_64.AppImage\n");
  return { app, stamps, keep, attempt: join(app, ".afkpilot-host-update-attempt") };
}

it.each([false, true])("personal server waits for idle even on repeated remote presses (required=%s)", async mandatory => {
  const { app, stamps, keep, attempt } = serverInstall();
  vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({ latest: "4.13.1", mandatoryBelow: mandatory ? "4.13.1" : null }) } as Response);
  const h = fixture(null);
  expect(h.update).toBeDefined();
  h.session.turnToken = {};
  await h.update.check();
  expect(h.update.snapshot).toMatchObject({ server: true, installed: "4.12.0", state: mandatory ? "queued" : "available" });
  for (let i = 0; i < 2; i++) h.sidebar.handleRemoteMessage("phone", { type: "cloudHostUpdate" });
  await vi.advanceTimersByTimeAsync(120_000);
  expect(h.update.snapshot).toMatchObject({ state: "queued", busyReason: expect.stringContaining("working") });
  expect(h.update.admitting).toBe(true);
  h.session.turnToken = undefined;
  h.session.queuedSends = [{ text: "next", chips: [] }];
  await vi.advanceTimersByTimeAsync(1000);
  expect(h.update.snapshot.busyReason).toContain("queued");
  h.session.queuedSends = [];
  h.sidebar.cloudLastAgentActivity = Date.now();
  await vi.advanceTimersByTimeAsync(89_999);
  expect(h.exit).not.toHaveBeenCalled();
  expect(existsSync(attempt)).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  await vi.waitFor(() => expect(h.exit).toHaveBeenCalledOnce());
  expect(h.sidebar.uplink.maintenance).not.toHaveBeenCalled();
  expect(h.sidebar.uplink.publishCloudUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ state: "updating", server: true }));
  expect(JSON.parse(readFileSync(attempt, "utf8")).target).toBe("4.13.1");
  for (const stamp of stamps) expect(existsSync(join(app, stamp))).toBe(false);
  for (const file of keep) expect(readFileSync(join(app, file), "utf8")).toBe("keep");
  expect(readFileSync(join(app, "asset"), "utf8")).toContain("4.12.0");
  h.update.dispose();

  const fallback = fixture(null);
  expect(fallback.update.snapshot).toMatchObject({ server: true, state: "failed", error: expect.stringContaining("4.12.0 is still running") });
  await fallback.update.check();
  expect(fallback.exit).not.toHaveBeenCalled();
  fallback.update.dispose();
  writeFileSync(join(app, "asset"), "Grok-Build-Desktop-4.13.1-linux-x86_64.AppImage");
  expect(fixture(null).update.snapshot).toMatchObject({ server: true, installed: "4.13.1", state: "current" });
  expect(existsSync(attempt)).toBe(false);
});

it("does not count the Update now press itself as server work, and fails closed on a stamp error", async () => {
  const { app } = serverInstall();
  mkdirSync(join(app, "agents", "blocked.checked"));
  vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({ latest: "4.13.1" }) } as Response);
  const h = fixture(null);
  await h.update.check();
  h.sidebar.handleRemoteMessage("phone", { type: "cloudHostUpdate" });
  await vi.waitFor(() => expect(h.update.snapshot.state).toBe("failed"));
  expect(h.sidebar.uplink.publishCloudUpdate.mock.calls.map(([frame]: any[]) => frame.state))
    .toEqual(["available", "updating", "failed"]);
  expect(h.update.snapshot.error).not.toContain("cloud");
  expect(h.update.admitting).toBe(true);
  expect(h.exit).not.toHaveBeenCalled();
});

it("recognizes the existing server launcher only for its own running AppImage", () => {
  const { app } = serverInstall();
  vi.stubEnv("GROK_SERVER_UPDATE_DIR", "");
  expect(fixture(null).update).toBeUndefined();
  vi.stubEnv("APPDIR", join(app, "squashfs-root"));
  expect(fixture(null).update?.snapshot).toMatchObject({ server: true, installed: "4.12.0" });
});

it.each([null, "#!/bin/sh\nXvfb :99 &\nexec host", "directory"])(
  "old, missing or unreadable BOOT offers nothing and ignores the floor (%s)", async boot => {
    const h = fixture(boot === "directory" ? null : boot);
    if (boot === "directory") {
      mkdirSync(join(home, "afkpilot-boot.sh"));
      h.sidebar.startCloudHostUpdate();
    }
    expect(cloudHostBootSupportsUpdate(home)).toBe(false);
    expect(h.update).toBeUndefined();
    h.sidebar.handleRemoteMessage("phone", { type: "cloudHostUpdate" });
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(fetch).not.toHaveBeenCalled();
    expect(h.sidebar.uplink.publishCloudUpdate).not.toHaveBeenCalled();
    expect(h.sidebar.uplink.maintenance).not.toHaveBeenCalled();
    expect(h.exit).not.toHaveBeenCalled();
  });

it.each([false, true])("new BOOT keeps manual/mandatory update behaviour (mandatory=%s)", async mandatory => {
  vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({ latest: "4.13.1", mandatoryBelow: mandatory ? "4.13.1" : null }) } as Response);
  const h = fixture();
  expect(cloudHostBootSupportsUpdate(home)).toBe(true);
  await h.update.check();
  if (!mandatory) {
    expect(h.update.snapshot.state).toBe("available");
    h.update.request();
  }
  await vi.waitFor(() => expect(h.exit).toHaveBeenCalledOnce());
  expect(h.sidebar.uplink.maintenance).toHaveBeenCalledOnce();
});

it("accepts the existing one-key request to restart while a named conversation is active", async () => {
  const h = fixture(undefined, "claude");
  h.session.activeSessionId = "solution";
  h.session.agentTitle = "Solution analysis";
  h.session.turnToken = {};
  await h.update.check();
  expect.soft(h.update.snapshot.busyReason).toBe("Claude is working in “Solution analysis”.");
  await h.sidebar.onMessage({ type: "cloudHostUpdate" }, "local");
  expect(h.update.admitting).toBe(true);
  h.sidebar.handleRemoteMessage("phone", { type: "cloudHostUpdate" });
  expect(h.update.admitting).toBe(false);
  await vi.waitFor(() => expect(h.exit).toHaveBeenCalledOnce());
});

it.each([true, false])("parks a follow-up queued behind the turn before restarting, or does not restart (saved %s)", async (saved) => {
  // Review round 1, 2026-12-06: Update now mid-turn quit with the queued
  // follow-up only in memory, and the reconnect showed an empty queue.
  {
    const h = fixture(undefined, "codex");
    h.session.activeSessionId = "solution";
    h.session.turnToken = {};
    const chip = { id: "c1", name: "shot.png", kind: "image" } as any;
    h.session.queuedSends = [{ text: "Then add tests", chips: [chip] }, { text: "And the docs", chips: [] }];
    const order: string[] = [];
    h.sidebar.rememberQueuedDraft = vi.fn(async () => {
      order.push("park");
      if (!saved) throw new Error("disk full");
    });
    h.sidebar.uplink.maintenance.mockImplementation(async () => { order.push("maintenance"); });
    await h.update.check();
    h.sidebar.handleRemoteMessage("phone", { type: "cloudHostUpdate" });
    if (saved) {
      await vi.waitFor(() => expect(h.exit).toHaveBeenCalledOnce());
      expect(h.sidebar.rememberQueuedDraft).toHaveBeenCalledWith("solution", "Then add tests\n\nAnd the docs", [chip], true);
      expect(order).toEqual(["park", "maintenance"]);
    } else {
      await vi.waitFor(() => expect(h.update.snapshot.state).toBe("failed"));
      expect(h.exit).not.toHaveBeenCalled();
      expect(h.sidebar.uplink.maintenance).not.toHaveBeenCalled();
    }
  }
});

it("reports a running command with its conversation and waits until it exits", async () => {
  const h = fixture(undefined, "codex");
  h.session.activeSessionId = "dev";
  h.session.agentTitle = "Dev server";
  h.session.client = h.client as unknown as Session["client"];
  h.sidebar.terminalManager.runningCommand.mockReturnValue({ owner: h.client });
  await h.update.check();
  await vi.advanceTimersByTimeAsync(120_000);
  expect(h.update.snapshot).toMatchObject({
    state: "queued", busyReason: "A command Codex started is still running in “Dev server”.",
  });
  expect(h.exit).not.toHaveBeenCalled();
  expect(h.sidebar.uplink.publishCloudUpdate).toHaveBeenCalledTimes(1);
  h.sidebar.terminalManager.runningCommand.mockReturnValue(undefined);
  await vi.advanceTimersByTimeAsync(1_000);
  await vi.waitFor(() => expect(h.exit).toHaveBeenCalledOnce());
});

it.each(["grok", "claude", "muse"] as const)("holds a background %s workflow until completion and quiet", async provider => {
  const h = fixture(undefined, provider);
  h.workflow();
  await h.update.check();
  await vi.advanceTimersByTimeAsync(120_000);
  expect(h.update.snapshot).toMatchObject({ state: "queued", busyReason: expect.stringContaining("workflow is running") });
  expect(h.exit).not.toHaveBeenCalled();
  h.workflow(true);
  expect(h.update.snapshot.busyReason).toBe("Waiting for 90 seconds of quiet after the last agent activity.");
  expect(cloudLiveWorkflowRuns([h.session], h.sidebar.cloudWorkflowReceivedAt, Date.now())).toBe(0);
  await vi.advanceTimersByTimeAsync(89_999);
  expect(h.exit).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await vi.waitFor(() => expect(h.exit).toHaveBeenCalledOnce());
});

it.each(["command", "reply", "child"])("waits for a background %s even after the quiet period", async work => {
  const h = fixture(undefined, "codex");
  let live = true;
  h.session.client = Object.assign(h.client, {
    hasRunningBackgroundCommand: () => live && work === "command",
    hasPendingBackgroundReply: () => live && work === "reply",
  }) as unknown as Session["client"];
  if (work === "child") h.session.buffer.push({ type: "toolCall", call: {
    toolCallId: "child", title: "Check changes", kind: "subagent", status: "in_progress",
    _meta: { subagentStatusAuthoritative: true },
  } });
  await h.update.check();
  vi.setSystemTime(Date.now() + 31 * 60_000);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(h.update.snapshot.state).toBe("queued");
  expect(h.exit).not.toHaveBeenCalled();
  live = false;
  if (work === "child") h.session.buffer.push({ type: "toolCallUpdate", call: { toolCallId: "child", status: "completed" } });
  await vi.advanceTimersByTimeAsync(1_000);
  await vi.waitFor(() => expect(h.exit).toHaveBeenCalledOnce());
});

it("tracks workflows for CLI updates even when the host cannot restart itself", () => {
  const h = fixture(null);
  h.workflow();
  expect(cloudLiveWorkflowRuns([h.session], h.sidebar.cloudWorkflowReceivedAt, Date.now())).toBe(1);
});

it("expires a silent run at 30 minutes, measured from its latest report", async () => {
  const h = fixture(); h.workflow(); await h.update.check();
  h.session.client = h.client as unknown as Session["client"];
  await vi.advanceTimersByTimeAsync(60_000); h.workflow();
  await vi.advanceTimersByTimeAsync(1_799_999);
  expect(h.exit).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await vi.waitFor(() => expect(h.exit).toHaveBeenCalledOnce());
});

it("reconsiders a queued update when disk polling repairs a completed workflow", async () => {
  const h = fixture(); h.workflow(); await h.update.check();
  await vi.advanceTimersByTimeAsync(120_000);
  h.sidebar.workflowCompletion.mockImplementation((_session: Session, update: object) => ({ ...update, done: true }));
  h.sidebar.refreshWorkflowCompletions(h.session);
  expect(h.update.admitting).toBe(false); // Immediate reconsideration, without a timer tick.
  await vi.waitFor(() => expect(h.exit).toHaveBeenCalledOnce());
});

it.each(["messageChunk", "thoughtChunk", "toolCallUpdate", "mediaContent", "childStream", "update"])(
  "holds an unprompted delivery's %s and resets the 90-second quiet period", async event => {
    const h = fixture(undefined, "muse");
    h.client.emit(event, "delivery"); await h.update.check();
    expect(h.session.turnToken).toBeUndefined();
    await vi.advanceTimersByTimeAsync(89_000); h.client.emit(event, "more delivery");
    await vi.advanceTimersByTimeAsync(89_999);
    expect(h.exit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await vi.waitFor(() => expect(h.exit).toHaveBeenCalledOnce());
  });

it("uses the latest frame per run and keeps identical run IDs in separate sessions", () => {
  const h = fixture(); h.workflow(); h.workflow();
  const other = new Session();
  const frame = structuredClone(h.session.buffer[0]); other.buffer.push(frame);
  h.sidebar.cloudWorkflowReceivedAt.set(frame, Date.now());
  const count = () => cloudLiveWorkflowRuns([h.session, other], h.sidebar.cloudWorkflowReceivedAt, Date.now());
  expect(count()).toBe(2);
  h.workflow(true); expect(count()).toBe(1);
  vi.setSystemTime(Date.now() + 1_800_000);
  expect(count()).toBe(0);
});

it("counts replayed agent output conservatively but ignores a replaced client's output", () => {
  const h = fixture();
  h.session.replaying = true;
  h.client.emit("messageChunk", "replayed or concurrent live output");
  expect(cloudHostBusyReason([h.session], { lastAgentActivity: h.sidebar.cloudLastAgentActivity, now: Date.now() })).not.toBeNull();
  vi.setSystemTime(Date.now() + 90_000);
  h.session.gen++;
  h.client.emit("messageChunk", "stale client");
  expect(cloudHostBusyReason([h.session], { lastAgentActivity: h.sidebar.cloudLastAgentActivity, now: Date.now() })).toBeNull();
});

const relayBootstrap = ["pool-bootstrap.ts", "linux-runtime.ts", "linux-host.ts"]
  .map(name => new URL("../../grok-remote/src/" + name, import.meta.url)).filter(file => existsSync(file));
it.skipIf(!relayBootstrap.length)("pins the restart-safe BOOT marker to the relay function", () => {
  expect(CLOUD_UPDATE_BOOT_MARKER).toBe("cleanup_display");
  expect(relayBootstrap.map(file => readFileSync(file, "utf8")).join("\n")).toContain(`${CLOUD_UPDATE_BOOT_MARKER}() {`);
});

it("waits for a message from another agent, which a restart would lose", () => {
  const session = new Session();
  const reason = () => cloudHostBusyReason([session], { describeSession: () => ({ agent: "Codex", title: "Fix login" }) });
  expect(reason()).toBeNull();
  session.agentMessages.add({ id: "m", harness: "Claude Code", title: "Review", machine: "here", text: "Please check", senderHandle: "h" } as any);
  expect(reason()).toBe("Codex has a message from another agent waiting in “Fix login”.");
});
