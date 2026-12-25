import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as os from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AcpClient } from "../src/acp";
import { AgentHelpers, MAX_HELPER_STARTS, type HelperRequest } from "../src/agent-helpers";
import { HELPER_CONSENT_PREFIX, isHelperMcpPermission } from "../src/agent-helper-policy";
import { ManagedWorktrees } from "../src/managed-worktrees";
import { runGit } from "../src/git-run";
import type { HostMsg } from "../src/protocol";
import { allowFromRemote, bracketRemoteSnapshot, remoteRequiresBoundSession } from "../src/remote-policy";
import { parseRemoteWebviewMsg } from "../src/remote-frames";
import { Session } from "../src/session";
import { GrokSidebar } from "../src/sidebar";
import { bootWebview, click, dispatch } from "./webview-harness";

const fake = path.join(__dirname, "fixtures", process.platform === "win32" ? "fake-grok-acp.cmd" : "fake-grok-acp.sh");
const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });

async function setup(git = true) {
  // macOS reaches its temporary folder through a link, and a worktree is matched by its real path.
  const dir = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), "afk-helper-test-"));
  const cwd = path.join(dir, "project");
  await fs.mkdir(cwd);
  const sh = async (...args: string[]) => {
    const result = await runGit(cwd, args, { readOnly: false });
    if (!result.ok) throw new Error(result.stderr);
    return result.stdout.trim();
  };
  if (git) {
    await sh("init");
    await sh("config", "core.autocrlf", "false");
    await fs.writeFile(path.join(cwd, "base.txt"), "base\n");
    await sh("add", "base.txt");
    await sh("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-m", "Base");
  }
  const lead = new Session();
  const frames: HostMsg[] = [];
  const notifications = vi.fn();
  const worktrees = new ManagedWorktrees(path.join(dir, "worktrees"));
  const created: string[] = [];
  const registry = new AgentHelpers({
    worktrees,
    async createClient(request, folder, signal) {
      created.push(folder);
      const client = new AcpClient({
        cliPath: fake, cwd: folder, signal,
        headlessHelper: { mode: request.mode, hideSession: () => {} },
        env: { ...process.env, GROK_HOME: path.join(dir, "grok") }, log: () => {},
      });
      client.fsWrite = (file, content) => fs.writeFile(path.resolve(folder, file), content, "utf8");
      return client;
    },
    stillAuthorized: () => true,
    releaseTerminals: () => {}, emit: (_lead, frame) => frames.push(frame), notify: notifications, activity: () => {},
  });
  cleanups.push(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }), () => registry.stopAll(lead, true));
  const project = { cwd, consentKey: cwd, label: "Project" };
  const start = async (task: string, mode: HelperRequest["mode"] = "build") =>
    JSON.parse((await registry.start(lead, { agent: "grok", title: "Test", mode, task }, project, false, () => {})).text);
  const check = async (handle: string) => JSON.parse((await registry.call(lead, "check_helper", { handle, wait_seconds: 35 })).text);
  return { dir, cwd, project, sh, lead, start, check, registry, frames, created, notifications };
}

describe("helper ACP and worktrees", () => {
  it("works off the lead's commit, reports its branch and keeps it after release", async () => {
    const { cwd, sh, start, check, registry, lead, created } = await setup();
    await fs.writeFile(path.join(cwd, "base.txt"), "Lead's draft");
    const started = await start("SCENARIO_HELPER_WRITE first");
    expect(started).toMatchObject({ status: "running", warning: expect.stringContaining("uncommitted") });
    const report = await check(started.handle);
    expect(report).toMatchObject({ status: "reported", answer: '["write allowed"]', files: ["helper.txt"], model: "fake-model", effort: "high" });
    expect(await sh("show", `${report.branch}:helper.txt`)).toBe("SCENARIO_HELPER_WRITE first");
    expect(await fs.readFile(path.join(created[0], "base.txt"), "utf8")).toBe("base\n");
    expect(await sh("status", "--short")).toBe("M base.txt");
    expect(registry.takeNotifications(lead)).toBeUndefined();
    await registry.call(lead, "message_helper", { handle: started.handle, task: "SCENARIO_HELPER_WRITE second" });
    const corrected = await check(started.handle);
    expect(corrected.branch).toBe(report.branch);
    expect(await sh("show", `${report.branch}:helper.txt`)).toBe("SCENARIO_HELPER_WRITE second");
    expect(created).toHaveLength(1);
    expect(JSON.parse((await registry.call(lead, "finish_helper", { handle: started.handle })).text).released).toBe(true);
    await expect(fs.stat(created[0])).rejects.toMatchObject({ code: "ENOENT" });
    expect(await sh("show", `${report.branch}:helper.txt`)).toBe("SCENARIO_HELPER_WRITE second");
  }, 90_000);

  it("answers denied writes, commands, questions, trust and plan requests without waiting", async () => {
    const { cwd, sh, start, check, frames } = await setup();
    const started = await start("SCENARIO_HELPER_WRITE SCENARIO_HELPER_QUESTIONS", "read");
    const report = await check(started.handle);
    expect(report.status).toBe("reported");
    expect(report.answer).toContain("write refused");
    expect(report.answer).toContain("cancelled");
    expect(JSON.parse(report.answer).slice(1)).toEqual([{ outcome: "cancelled" }, { outcome: "cancelled" }, true, true]);
    expect(report.refusals.join("\n")).toMatch(/Can I continue\?[\s\S]*Plan approval[\s\S]*folder_trust[\s\S]*Run /);
    expect(await sh("status", "--short")).toBe("");
    await expect(fs.stat(path.join(cwd, "helper.txt"))).rejects.toMatchObject({ code: "ENOENT" });
    expect(frames.every(msg => msg.type === "subagentUpdate")).toBe(true);
  }, 60_000);

  it("fails an empty reply and a build that changes no file", async () => {
    const { start, check } = await setup();
    let started = await start("SCENARIO_HELPER_EMPTY", "read");
    expect(await check(started.handle)).toMatchObject({ status: "failed", reason: "The helper returned an empty answer." });
    started = await start("SCENARIO_HELPER_QUESTIONS");
    expect(await check(started.handle)).toMatchObject({ status: "failed", reason: "The build helper changed no files." });
  }, 60_000);

  it("reads a non-Git project and refuses a build there", async () => {
    const { start, check, registry, lead, project } = await setup(false);
    const task = "SCENARIO_HELPER_WRITE";
    expect(await registry.start(lead, { agent: "grok", mode: "build", title: "Write", task }, project, false, () => {}))
      .toMatchObject({ isError: true, text: expect.stringContaining("needs a Git project") });
    const started = await start(task, "read");
    expect(await check(started.handle)).toMatchObject({ status: "reported", answer: '["write refused"]' });
  });

  it("keeps running helpers available to a newly joined phone and stops by lead and token", async () => {
    const { registry, start, check, lead, frames } = await setup();
    const started = await start("SCENARIO_HELPER_WAIT", "read");
    const users: HostMsg[] = Array.from({ length: 11 }, () => ({ type: "userMessage", text: "Later message" }));
    const packet = bracketRemoteSnapshot([...frames, ...users])[1];
    expect(packet.type).toBe("historyBatch");
    if (packet.type !== "historyBatch" || frames[0].type !== "subagentUpdate") throw new Error("Missing helper frame");
    expect(packet.messages).toContainEqual(frames[0]);
    const stop = { type: "stopDelegatedWork", kind: "subagent", id: started.handle, stopToken: frames[0].snapshot!.stopToken! } as const;
    expect(parseRemoteWebviewMsg(stop)).toEqual(stop);
    expect(allowFromRemote(stop.type, "propose")).toBe(true);
    expect(registry.stopCard(new Session(), stop.id, stop.stopToken)).toBe(false);
    expect(registry.stopCard(lead, stop.id, randomUUID())).toBe(false);
    expect(registry.stopCard(lead, stop.id, stop.stopToken)).toBe(true);
    expect(await check(stop.id)).toMatchObject({ status: "stopped" });
  });

  it("limits concurrent runs and waits for active children when the lead closes", async () => {
    const { registry, start, lead, project } = await setup();
    for (let i = 0; i < 4; i++) expect((await start("SCENARIO_HELPER_WAIT", "read")).status).toBe("running");
    expect(await registry.start(lead, { agent: "grok", mode: "read", title: "Read", task: "x" }, project, false, () => {}))
      .toMatchObject({ isError: true, text: expect.stringContaining("four") });
    await registry.stopAll(lead, true);
    expect(registry.working).toBe(false);
    expect(registry.hasNotification(lead)).toBe(false);
  });
});

it.each([false, true])("uses the same consent card and Stop action on desk and phone (%s)", async remote => {
  const lead = new Session();
  lead.provider = "claude";
  const sidebar = Object.create(GrokSidebar.prototype);
  const { window, doc, posted } = bootWebview({ remote });
  const handle = randomUUID();
  const project = { cwd: "/project", consentKey: "/project", label: "Project" };
  const consent = vi.fn(() => project);
  const remember = vi.fn();
  Object.assign(sidebar, { emit: (_lead: Session, frame: HostMsg) => dispatch(window, frame),
    syncHumanWait: () => {}, agentHelpers: { consent }, rememberHelperConsent: remember });
  sidebar.askHelperConsent(lead, handle, project);
  expect(doc.querySelector(".permission .card-title")?.textContent).toBe("Let Claude use your other agents as helpers?");
  expect(doc.querySelector(".permission .card-subtitle")?.textContent).toContain("their own copy of Project");
  const buttons = [...doc.querySelectorAll(".permission .card-actions button")];
  const answer = buttons.find(button => button.textContent?.startsWith(remote ? "No" : "Yes"))!;
  click(window, answer);
  expect(posted).toContainEqual({ type: "permissionAnswer", requestId: HELPER_CONSENT_PREFIX + handle, optionId: remote ? "no" : "yes" });
  expect(allowFromRemote("permissionAnswer", "propose")).toBe(false);
  expect(remoteRequiresBoundSession("permissionAnswer")).toBe(true);
  const answerMsg = parseRemoteWebviewMsg({ type: "permissionAnswer", requestId: HELPER_CONSENT_PREFIX + handle, optionId: remote ? "no" : "yes" });
  if (answerMsg?.type !== "permissionAnswer") throw new Error("Missing consent answer");
  expect(sidebar.answerPermission(lead, answerMsg.requestId, answerMsg.optionId)).toBe(true);
  expect(consent).toHaveBeenCalledWith(lead, handle, !remote);
  expect(remember).toHaveBeenCalledTimes(remote ? 0 : 1);

  const token = randomUUID();
  const snapshot = { toolCallId: handle, kind: "subagent", title: "Mistral Vibe · Checkout tests",
    rawInput: { prompt: "Write tests" }, status: "in_progress", stopToken: token,
    _meta: { afkPilotHelper: true, subagentStatusAuthoritative: true, startedAt: Date.now() } };
  dispatch(window, { type: "subagentUpdate", snapshot });
  expect(doc.querySelector(".subagent-status")?.textContent).toBe("running");
  click(window, doc.querySelector(".workflow-pin-summary")!);
  const stop = [...doc.querySelectorAll(".workflow-pin button")].find(button => button.textContent?.trim() === "Stop");
  expect(stop).toBeTruthy();
  click(window, stop!);
  expect(posted).toContainEqual({ type: "stopDelegatedWork", kind: "subagent", id: handle, stopToken: token });
  dispatch(window, { type: "subagentUpdate", snapshot: { ...snapshot, status: "completed", rawOutput: { output: "Tests passed.", duration_ms: 21 } } });
  expect(doc.querySelector(".subagent-status")?.textContent).toBe("reported");
  click(window, doc.querySelector(".subagent-row")!);
  expect(doc.querySelector(".subagent-stream")?.textContent).toBe("Write tests");
  expect(doc.querySelector(".subagent-result")?.textContent).toContain("Tests passed.");
});

it("recognizes the platform tool's permission without matching command text", () => {
  expect(isHelperMcpPermission({ title: "mcp__afkpilot__start_helper", kind: "other" })).toBe(true);
  expect(isHelperMcpPermission({ title: "Shell mcp__afkpilot__start_helper", kind: "execute" })).toBe(false);
  // Mistral Vibe's name for it, as its own permission card showed it.
  expect(isHelperMcpPermission({ title: "mcp_afkpilot.start_helper", kind: "other" })).toBe(true);
  expect(isHelperMcpPermission({ title: "mcp_afkpilot.start_helper", kind: "execute" })).toBe(false);
});

it("remembers a refusal for the lead and presents a project approval only once while it waits", async () => {
  const { registry, lead, project } = await setup(false);
  const request = { agent: "grok", title: "Read task", task: "SCENARIO_HELPER_WRITE", mode: "read" } as const;
  const ask = vi.fn();
  const start = () => registry.start(lead, request, project, true, ask);
  const first = JSON.parse((await start()).text);
  expect(first.status).toBe("asked the person");
  expect((await start()).text).toContain("asked the person");
  expect(ask).toHaveBeenCalledTimes(1);
  const check = await registry.call(lead, "check_helper", { handle: first.handle, wait_seconds: 45 });
  expect(JSON.parse(check.text).status).toBe("asked the person");
  registry.consent(lead, first.handle, false);
  expect(registry.takeNotifications(lead)).toContain("do it alone");
  expect(await start()).toMatchObject({ isError: true, text: expect.stringContaining("do it alone") });
  expect(ask).toHaveBeenCalledTimes(1);
});

it("resets the start budget when the person writes and lets helper reports bypass the message inbox cap", async () => {
  const { registry, lead, project } = await setup(false);
  const leadState = (registry as any).lead(lead);
  leadState.starts = MAX_HELPER_STARTS;
  const request = { agent: "grok", title: "Inspect", task: "SCENARIO_HELPER_WRITE", mode: "read" } as const;
  const start = () => registry.start(lead, request, project, true, vi.fn());
  expect(await start()).toMatchObject({ isError: true, text: expect.stringContaining("20 helper starts") });
  registry.personSent(lead);
  const asked = JSON.parse((await start()).text);
  expect(asked.status).toBe("asked the person");
  registry.consent(lead, asked.handle, true);
  await vi.waitFor(() => expect(registry.hasNotification(lead)).toBe(true), { timeout: 15_000 });
  const sidebar = Object.create(GrokSidebar.prototype);
  lead.client = { sessionId: "lead" } as Session["client"];
  lead.activeSessionId = "lead";
  lead.hasHistory = true;
  lead.queuedSends = [{ text: "Person's message", chips: [] }];
  const prompt = vi.fn();
  Object.assign(sidebar, { agentHelpers: registry, pool: new Set([lead]), pickerFor: () => undefined,
    sessionCwd: () => project.cwd, authorizedSessionCwds: () => [project.cwd], continuationMeta: () => undefined,
    withCloudHostWork: (run: () => unknown) => run(), runPreparedPrompt: prompt });
  await sidebar.maybeRunAgentMessage(lead);
  expect(prompt).not.toHaveBeenCalled();
  lead.queuedSends = [];
  (lead.agentMessages as any).sincePerson = 3;
  await sidebar.maybeRunAgentMessage(lead);
  expect(prompt).toHaveBeenCalledTimes(1);
  expect(prompt.mock.calls[0][2]).toContain('"status":"reported"');
});

it("refuses a known signed-out agent before offering permission and persists private identities", async () => {
  const { dir, lead } = await setup(false);
  lead.provider = "claude";
  const sidebar = Object.create(GrokSidebar.prototype);
  Object.assign(sidebar, { helperRoot: path.join(dir, "markers"), appPurpose: () => "coding", usableProviders: () => [] });
  expect(await sidebar.callHelperTool(lead, "start_helper", { agent: "vibe", mode: "build" }))
    .toMatchObject({ isError: true, text: expect.stringContaining("Mistral Vibe is not signed in") });
  const id = randomUUID();
  expect(sidebar.isHelperSession(id)).toBe(false);
  sidebar.storeHelperMarker("sessions", id);
  const restarted = Object.assign(Object.create(GrokSidebar.prototype), { helperRoot: sidebar.helperRoot });
  expect(restarted.isHelperSession(id)).toBe(true);
});

it("releases a fake lead's tool call while consent waits and runs the fake helper after Yes", async () => {
  const { dir, cwd, lead, registry, check } = await setup(false);
  lead.provider = "claude";
  const frames: HostMsg[] = [];
  const sidebar = Object.create(GrokSidebar.prototype);
  Object.assign(sidebar, { helperRoot: path.join(dir, "markers"), helperToolClients: new WeakSet(),
    appPurpose: () => "coding", usableProviders: () => ["claude", "grok"],
    host: { canSwitchWorkspaceFolder: true, appendLine: vi.fn() }, projectCwdForDisplay: () => cwd,
    sessionCwd: () => cwd, authorizedSessionCwds: () => [cwd], openWorkspaceFolders: () => [cwd],
    agentHelpers: registry, emit: (_lead: Session, frame: HostMsg) => frames.push(frame),
    pool: new Set([lead]), state: { get: (_key: string, fallback: unknown) => fallback }, pushDot: vi.fn(),
  });
  const client: AcpClient = new AcpClient({
    cliPath: fake, cwd,
    env: { ...process.env, GROK_HOME: path.join(dir, "lead") },
    mcpServers: async onDispose => {
      const entry = await sidebar.agentMcpServerFor(lead, client, lead.gen, onDispose);
      return entry ? [entry] : [];
    },
    log: () => {},
  });
  lead.client = client;
  cleanups.push(async () => { await client.dispose(); sidebar.agentBridge?.dispose(); });
  client.on("permissionRequest", req => sidebar.handlePermissionRequest(lead, client, req, cwd));
  let answer = "";
  client.on("messageChunk", text => { answer += text; });
  await client.start();
  lead.activeSessionId = (await client.newSession()).sessionId;
  await client.prompt("SCENARIO_PLATFORM_HELPER_LEAD");
  const asked = JSON.parse(answer);
  expect(asked.status).toBe("asked the person");
  expect(frames.filter(frame => frame.type === "permissionRequest")).toHaveLength(1);
  expect(registry.working).toBe(false);
  // The lead was told to end its turn, so the question has to outlive it.
  lead.pendingPermissions.set(7, { title: "Run a command", options: [] } as any);
  sidebar.noteLiveTurnEnded(lead, undefined, "done");
  expect(frames.filter(frame => frame.type === "permissionResolved").map(frame => (frame as any).requestId)).toEqual([7]);
  expect([...lead.pendingPermissions.keys()]).toEqual([HELPER_CONSENT_PREFIX + asked.handle]);
  lead.status = "done";
  expect(sidebar.dotForId(lead.activeSessionId)).toBe("needs-you");
  expect(sidebar.answerPermission(lead, HELPER_CONSENT_PREFIX + asked.handle, "yes")).toBe(true);
  expect(sidebar.dotForId(lead.activeSessionId)).not.toBe("needs-you");
  expect(lead.status).toBe("done");
  expect(await check(asked.handle)).toMatchObject({ status: "reported", answer: '["write refused"]' });
  const project = sidebar.helperProject(lead);
  expect(project).toBeDefined();
  await expect(fs.stat(sidebar.helperMarker("consent", project.consentKey))).resolves.toBeTruthy();
}, 60_000);
