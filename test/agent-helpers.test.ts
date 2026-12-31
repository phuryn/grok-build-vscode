import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as os from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AcpClient } from "../src/acp";
import { AgentHelpers, MAX_HELPER_STARTS, type HelperCard, type HelperRequest } from "../src/agent-helpers";
import { HELPER_APP_CLOSED, HelperCardHistory } from "../src/helper-card-history";
import { HELPER_CONSENT_PREFIX, HELPER_REPORT_INTRO, isHelperMcpPermission, isSecretAskPermission } from "../src/agent-helper-policy";
import { ManagedWorktrees } from "../src/managed-worktrees";
import { runGit } from "../src/git-run";
import * as gitRun from "../src/git-run";
import * as helperReview from "../src/codex-helper-review";
import type { HostMsg } from "../src/protocol";
import { allowFromRemote, bracketRemoteSnapshot, remoteRequiresBoundSession } from "../src/remote-policy";
import { parseRemoteWebviewMsg } from "../src/remote-frames";
import { beginTurn, Session } from "../src/session";
import { hasLiveDelegatedWork } from "../src/remote-delegated-work";
import { bubbleMapIsConsistent, replayUserBoundaries, resolveEditRewindTarget, type RewindPoint } from "../src/rewind";
import { GrokSidebar } from "../src/sidebar";
import { bootWebview, click, dispatch } from "./webview-harness";
import { defaultPermissionIndex, orderPermissionOptions } from "../media/webview-helpers.js";

vi.mock("node:fs/promises", async importOriginal => ({ ...await importOriginal<typeof fs>() }));

const fake = path.join(__dirname, "fixtures", process.platform === "win32" ? "fake-grok-acp.cmd" : "fake-grok-acp.sh");
const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

async function setup(git = true, gitRunner: typeof runGit = runGit, useSidebarClient = false) {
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
  const history = new HelperCardHistory(path.join(dir, "cards"), () => {});
  const worktrees = new ManagedWorktrees(path.join(dir, "worktrees"), gitRunner);
  const created: string[] = [];
  const prompts: string[] = [];
  const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
    helperRoot: path.join(dir, "markers"), usableProviders: () => ["codex"],
    providerRunSignal: () => new AbortController().signal,
  });
  const registry = new AgentHelpers({
    worktrees,
    async createClient(request, folder, signal) {
      if (request.mode === "review") throw new Error("Unexpected ACP review");
      created.push(folder);
      if (useSidebarClient) return sidebar.createHelperClient(request, folder, signal);
      const client = new AcpClient({
        cliPath: fake, cwd: folder, signal,
        headlessHelper: { mode: request.mode, hideSession: () => {} },
        env: { ...process.env, GROK_HOME: path.join(dir, "grok") }, log: () => {},
      });
      client.fsWrite = (file, content) => fs.writeFile(path.resolve(folder, file), content, "utf8");
      const prompt = client.prompt.bind(client);
      client.prompt = (text, ...args) => {
        if (typeof text === "string") prompts.push(text);
        return prompt(text, ...args);
      };
      return client;
    },
    identity: (owner: Session) => owner.activeSessionId,
    stillAuthorized: () => true,
    closeConsent: (owner, handle) => { owner.pendingPermissions.delete(HELPER_CONSENT_PREFIX + handle); },
    modelName: (_agent, model) => model === "fake-model" ? "Fake Model" : model,
    releaseTerminals: () => {}, emit: (_lead, frame) => frames.push(frame), notify: notifications, activity: () => {},
    persist: (owner: Session) => {
      const offset = frames.length;
      const { activeSessionId, userMessageCount } = owner;
      return (frame, replaceOnly) => {
        if (activeSessionId) history.save(activeSessionId, frame, userMessageCount, undefined, offset, replaceOnly);
      };
    },
    history: (owner: Session) => owner.activeSessionId ? history.load(owner.activeSessionId).map(card => card.frame) : [],
  });
  cleanups.push(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }), () => registry.stopAll(lead, true));
  const project = { cwd, consentKey: cwd, label: "Project" };
  const start = async (task: string, mode: HelperRequest["mode"] = "build") =>
    JSON.parse((await registry.start(lead, { agent: "grok", title: "Test", mode, task }, project, false, () => {})).text);
  const check = async (handle: string) => JSON.parse((await registry.call(lead, "check_helper", { handle, wait_seconds: 35 })).text);
  return { dir, cwd, project, sh, lead, start, check, registry, frames, created, prompts, notifications, history, worktrees, sidebar };
}

it.each(["safe", "no sandbox chosen", "unsafe", "sandbox unavailable"])("uses a private Codex 0.177.3 thread only after confirming the read-only policy (%s)", async scenario => {
  const { dir, cwd, project, sh, lead, check, registry, frames, created, sidebar } = await setup(true, runGit, true);
  const cli = path.join(dir, process.platform === "win32" ? "codex.cmd" : "codex");
  const fixture = path.join(__dirname, "fixtures/fake-codex-read.cjs");
  const launch = `"${process.execPath}" "${fixture}"`;
  await fs.writeFile(cli, process.platform === "win32" ? `@echo off\r\n${launch} %*\r\n` : `#!/bin/sh\nexec ${launch} "$@"\n`, { mode: 0o700 });
  await fs.writeFile(path.join(cwd, "scenario.txt"), scenario);
  await fs.writeFile(path.join(cwd, "base.txt"), "Uncommitted content");
  const before = await sh("status", "--short");
  sidebar.locateProvider = () => cli;
  const request = { agent: "codex", mode: "read", title: "Inspect", task: "Read three times and attempt a write.",
    model: "small", effort: "low" } as const;
  const { handle } = JSON.parse((await registry.start(lead, request, project, false, () => {})).text);
  const report = await check(handle);
  if (scenario === "unsafe" || scenario === "sandbox unavailable") {
    expect(report).toMatchObject({ status: "failed", reason: expect.stringMatching(/confirm.*read-only/) });
    if (scenario === "sandbox unavailable") expect(report.reason).toContain("The sandbox could not start.");
    expect(sidebar.isHelperSession("read-helper")).toBe(false);
  } else {
    expect(report).toMatchObject({ status: "reported", answer: "Three commands. Uncommitted content. Write blocked.",
      model: "small", effort: "low", durationMs: expect.any(Number),
      refusals: [expect.stringContaining("attempt to write"), expect.stringContaining("Write note.txt")] });
    expect(sidebar.isHelperSession("read-helper")).toBe(true);
    await registry.call(lead, "message_helper", { handle, task: "Follow up" });
    expect(await check(handle)).toMatchObject({ status: "reported", answer: "Turn 2: still here" });
    await registry.call(lead, "message_helper", { handle, task: "Wait until stopped" });
    const token = (frames.at(-1) as HelperCard).snapshot.stopToken!;
    expect(registry.stopCard(lead, handle, token)).toBe(true);
    expect(await check(handle)).toMatchObject({ status: "stopped" });
    expect(created).toEqual([cwd]);
  }
  expect(await sh("status", "--short")).toBe(before);
  await expect(fs.stat(path.join(cwd, "note.txt"))).rejects.toMatchObject({ code: "ENOENT" });
}, 60_000);

it.each(["google", "api-key"] as const)("keeps a trusted Antigravity reader and its follow-ups off disk (%s)", async method => {
  const { dir, cwd, project, sh, lead, check, registry, frames, history, sidebar } = await setup(true, runGit, true);
  const cli = path.join(__dirname, "fixtures/fake-agy-read.cjs");
  const key = "test-key-not-for-the-card";
  Object.assign(sidebar, { usableProviders: () => ["claude", "agy"], locateProvider: () => cli, agyMethod: () => method,
    agySavedKey: async () => key, agyProfileForChat: () => "cli", agentHelpers: registry, appPurpose: () => "coding",
    helperProject: () => project, sessionCwd: () => cwd });
  lead.provider = "claude";
  lead.autoApprove = true;
  lead.client = { usesClientPlanGate: false } as AcpClient;
  lead.activeSessionId = "agy-lead";
  const task = "Inspect the live source. " + "Long task body. ".repeat(3_000) + "LONG_TASK_END";
  await fs.writeFile(path.join(cwd, ".git", "read.txt"), task);
  await fs.writeFile(path.join(cwd, "base.txt"), "uncommitted source");
  const before = await sh("status", "--short");
  const reply = await sidebar.callHelperTool(lead, "start_helper", {
    agent: "agy", mode: "read", title: "Inspect", task_file: ".git/read.txt",
    ...(method === "api-key" ? { model: "gemini-helium", effort: "low" } : {}),
  });
  expect(reply.isError, reply.text).toBeUndefined();
  const { handle } = JSON.parse(reply.text);
  const first = await check(handle);
  await expect(fs.stat(path.join(cwd, "file-write.txt"))).rejects.toMatchObject({ code: "ENOENT" });
  expect(first.status, first.reason).toBe("reported");
  expect(first).toMatchObject({ status: "reported",
    answer: method === "google" ? "Uncommitted: uncommitted source" : "Uncommitted: uncommitted source ([redacted])",
    model: "gemini-helium", effort: "low", durationMs: expect.any(Number) });
  expect(sidebar.isHelperSession("11b8d3c4-56b5-48ed-81df-eb0b5db3c2c3")).toBe(true);

  await registry.call(lead, "message_helper", { handle, task: "TRY_WRITES" });
  expect(await check(handle)).toMatchObject({ status: "reported", answer: "Resumed. Continued after refusal.",
    refusals: [expect.stringContaining("file-write.txt"), expect.stringContaining("shell")] });
  await registry.call(lead, "message_helper", { handle, task: "Follow up" });
  expect(await check(handle)).toMatchObject({ status: "reported", answer: "Resumed. Follow-up." });
  expect(JSON.stringify(history.load(lead.activeSessionId))).not.toContain(key);

  await registry.call(lead, "message_helper", { handle, task: "WAIT_FOR_STOP" });
  const pidFile = path.join(dir, "child-pid");
  await vi.waitFor(() => fs.stat(pidFile), { timeout: 15_000 });
  const childPid = Number(await fs.readFile(pidFile, "utf8"));
  expect(registry.stopCard(lead, handle, (frames.at(-1) as HelperCard).snapshot.stopToken!)).toBe(true);
  expect(await check(handle)).toMatchObject({ status: "stopped" });
  await vi.waitFor(async () => {
    try { process.kill(childPid, 0); } catch { return; }
    // A Linux container's PID 1 can leave an exited orphan as a zombie.
    const stat = process.platform === "linux" ? await fs.readFile(`/proc/${childPid}/stat`, "utf8").catch(() => undefined) : undefined;
    expect(stat).toMatch(/\) Z /);
  }, { timeout: 20_000 });
  expect(await sh("status", "--short")).toBe(before);
  expect(await fs.readFile(path.join(cwd, "base.txt"), "utf8")).toBe("uncommitted source");
  for (const file of ["file-write.txt", "command-write.txt", "../outside-write.txt"]) {
    await expect(fs.stat(path.join(cwd, file))).rejects.toMatchObject({ code: "ENOENT" });
  }
}, 60_000);

it("explains unsupported Antigravity readers before asking for consent and still offers build", async () => {
  const { dir, cwd, project, lead, registry, frames, sidebar } = await setup(true, runGit, true);
  const cli = path.join(dir, "old-agy.cjs");
  await fs.copyFile(path.join(__dirname, "fixtures/fake-agy-read.cjs"), cli);
  const ask = vi.fn();
  Object.assign(sidebar, { usableProviders: () => ["claude", "agy"], locateProvider: () => cli, agyMethod: () => "google",
    agyProfileForChat: () => "cli", agentHelpers: registry, appPurpose: () => "coding", helperProject: () => project,
    sessionCwd: () => cwd, askHelperConsent: ask });
  lead.provider = "claude";
  lead.client = { usesClientPlanGate: false } as AcpClient;
  vi.stubEnv("FAKE_AGY_OLD", "1");
  try {
    const start = (mode: string) => sidebar.callHelperTool(lead, "start_helper", {
      agent: "agy", mode, title: "Test", task: "Test the project",
    });
    expect(await start("read")).toMatchObject({ isError: true, text: expect.stringContaining("permission overrides") });
    expect(ask).not.toHaveBeenCalled();
    expect(frames).toEqual([]);
    expect((await start("build")).isError).toBeUndefined();
    expect(ask).toHaveBeenCalledOnce();
  } finally { vi.unstubAllEnvs(); }
});

describe("helper ACP and worktrees", () => {
  it.each([["read", "", "deny-this"], ["read", "NO_REJECT", "permission error"], ["build", "", "deny-this"]] as const)(
    "keeps a %s helper running after a refused permission (%s)", async (mode, variant, decision) => {
      const { start, check } = await setup();
      const started = await start(`SCENARIO_HELPER_REFUSAL ${variant} ${mode === "build" ? "SCENARIO_HELPER_WRITE" : ""}`, mode);
      expect(await check(started.handle)).toMatchObject({
        status: "reported", answer: expect.stringContaining(decision), refusals: [expect.stringContaining("Ask user")],
      });
    }, 60_000);

  it("asks a helper that stops without an answer after a refusal to go on without it", async () => {
    const { start, check, prompts } = await setup();
    const started = await start("SCENARIO_HELPER_REFUSAL NO_ANSWER", "read");
    const report = await check(started.handle);
    expect(report).toMatchObject({ status: "reported", refusals: [expect.stringContaining("Ask user")] });
    expect(report.answer).not.toContain("Let me look");
    expect(prompts.map(prompt => /Go on without it/.test(prompt))).toEqual([false, true]);
  }, 60_000);

  it("works off the lead's commit, reports its branch and keeps it after release", async () => {
    const { cwd, sh, start, check, registry, lead, created, frames } = await setup();
    await fs.writeFile(path.join(cwd, "base.txt"), "Lead's draft");
    const started = await start("SCENARIO_HELPER_WRITE first");
    expect(started).toMatchObject({ status: "running", warning: expect.stringContaining("uncommitted") });
    const report = await check(started.handle);
    expect(report).toMatchObject({ status: "reported", answer: '["write allowed"]', files: ["helper.txt"], model: "fake-model", effort: "high" });
    const running = (frames as HelperCard[]).map(frame => frame.snapshot._meta.helperCard).filter(card => card.state === "running");
    expect(running.at(-1)).toMatchObject({ model: "fake-model", effort: "high", modelName: "Fake Model" });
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

  it("releases installed dependencies without following a junction inside them", async () => {
    let dependencies: string | undefined;
    const { cwd, sh, start, check, registry, lead, created } = await setup(true, async (folder, args, options) => {
      if (dependencies && args.includes("worktree") && args.includes("remove")) {
        await expect(fs.lstat(dependencies)).rejects.toMatchObject({ code: "ENOENT" });
      }
      return runGit(folder, args, options);
    });
    await fs.writeFile(path.join(cwd, ".gitignore"), "node_modules/\ncache/\n");
    const target = path.join(cwd, "cache", "packages");
    await fs.mkdir(target, { recursive: true });
    await fs.writeFile(path.join(target, "keep.txt"), "Other checkout data");
    await sh("add", ".gitignore");
    await sh("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-m", "Ignore dependencies");
    const started = await start("SCENARIO_HELPER_WRITE installed");
    const report = await check(started.handle);
    dependencies = path.join(created[0], "cache", "nested", "node_modules");
    await fs.mkdir(dependencies, { recursive: true });
    await fs.writeFile(path.join(dependencies, "package.txt"), "Package data");
    const link = path.join(dependencies, "workspace-package");
    await fs.symlink(target, link, process.platform === "win32" ? "junction" : "dir");
    try {
      const released = await registry.call(lead, "finish_helper", { handle: started.handle });
      expect(released.isError, released.text).toBeUndefined();
      expect(JSON.parse(released.text).released).toBe(true);
      await expect(fs.lstat(created[0])).rejects.toMatchObject({ code: "ENOENT" });
      expect(await sh("show", `${report.branch}:helper.txt`)).toBe("SCENARIO_HELPER_WRITE installed");
    } finally {
      await fs.unlink(link).catch(error => { if (error.code !== "ENOENT") throw error; });
      expect(await fs.readFile(path.join(target, "keep.txt"), "utf8")).toBe("Other checkout data");
    }
  }, 90_000);

  it("names and keeps a linked dependency folder and unrelated ignored files", async () => {
    const { cwd, sh, start, check, registry, lead, created } = await setup();
    await fs.writeFile(path.join(cwd, ".gitignore"), "node_modules\n/keep-output.txt\n");
    await sh("add", ".gitignore");
    await sh("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-m", "Ignore output");
    const target = path.join(cwd, "node_modules");
    await fs.mkdir(target);
    await fs.writeFile(path.join(target, "keep.txt"), "Other checkout data");
    const started = await start("SCENARIO_HELPER_WRITE kept");
    await check(started.handle);
    const link = path.join(created[0], "node_modules");
    await fs.symlink(target, link, process.platform === "win32" ? "junction" : "dir");
    const output = path.join(created[0], "keep-output.txt");
    await fs.writeFile(output, "Important output");
    try {
      const result = await registry.call(lead, "finish_helper", { handle: started.handle });
      expect(result).toMatchObject({ isError: true, text: expect.stringContaining("node_modules") });
      expect((await fs.lstat(link)).isSymbolicLink()).toBe(true);
      await fs.unlink(link);
      const retry = await registry.call(lead, "finish_helper", { handle: started.handle });
      expect(retry).toMatchObject({ isError: true, text: expect.stringContaining("keep-output.txt") });
      expect(await fs.readFile(output, "utf8")).toBe("Important output");
    } finally {
      await fs.unlink(link).catch(error => { if (error.code !== "ENOENT") throw error; });
    }
    expect(await fs.readFile(path.join(target, "keep.txt"), "utf8")).toBe("Other checkout data");
  }, 90_000);

  it("removes root dependencies when the lead closes and keeps tracked dependency edits on refusal", async () => {
    const { cwd, sh, start, check, registry, lead, created } = await setup();
    await fs.writeFile(path.join(cwd, ".gitignore"), "node_modules/\n");
    const vendored = path.join("vendor", "node_modules", "tracked.txt");
    await fs.mkdir(path.dirname(path.join(cwd, vendored)), { recursive: true });
    await fs.writeFile(path.join(cwd, vendored), "Tracked package");
    await sh("add", ".gitignore");
    await sh("add", "-f", vendored);
    await sh("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-m", "Vendor a package");
    const { handle } = await start("SCENARIO_HELPER_WRITE installed");
    await check(handle);
    const tracked = path.join(created[0], vendored);
    await fs.writeFile(tracked, "Unsaved edit");
    const refusal = await registry.call(lead, "finish_helper", { handle });
    expect(refusal).toMatchObject({ isError: true, text: expect.stringContaining("vendor/node_modules/tracked.txt") });
    expect(await fs.readFile(tracked, "utf8")).toBe("Unsaved edit");
    await fs.writeFile(tracked, "Tracked package");
    const deps = path.join(created[0], "node_modules");
    await fs.mkdir(deps);
    await fs.writeFile(path.join(deps, "package.txt"), "Installed package");
    await registry.stopAll(lead, true);
    await expect(fs.lstat(created[0])).rejects.toMatchObject({ code: "ENOENT" });
  }, 90_000);

  it("answers denied writes, commands, questions, trust and plan requests without waiting", async () => {
    const { cwd, sh, start, check, frames } = await setup();
    const started = await start("SCENARIO_HELPER_WRITE SCENARIO_HELPER_QUESTIONS", "read");
    const report = await check(started.handle);
    expect(report.status).toBe("reported");
    expect(report.answer).toContain("write refused");
    expect(report.answer).toContain("cancelled");
    expect(JSON.parse(report.answer).slice(1)).toEqual([{ outcome: "skip_interview" }, { outcome: "cancelled" }, true, true]);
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
    _meta: { afkPilotHelper: true, subagentStatusAuthoritative: true, startedAt: Date.now() - 1_000 } };
  dispatch(window, { type: "subagentUpdate", snapshot });
  expect(doc.querySelector("#messages .subagent-card")).toBeNull();
  expect(doc.querySelector("#messages .subagent-trace")?.textContent).toBe("Mistral started: Checkout tests · live below");
  click(window, doc.querySelector(".workflow-pin-summary")!);
  const stop = [...doc.querySelectorAll(".workflow-pin button")].find(button => button.textContent?.trim() === "Stop");
  expect(stop).toBeTruthy();
  click(window, stop!);
  expect(posted).toContainEqual({ type: "stopDelegatedWork", kind: "subagent", id: handle, stopToken: token });
  dispatch(window, { type: "subagentUpdate", snapshot: { ...snapshot, status: "completed", rawOutput: { output: "Tests passed.", duration_ms: 21 } } });
  expect(doc.querySelector(".subagent-status")?.textContent).toBe("done");
  expect(doc.querySelector(".subagent-time")?.textContent).toBe("0:00");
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
  expect(isHelperMcpPermission({ title: "mcp__afkpilot__delegation_guide", kind: "other" })).toBe(true);
  expect(isHelperMcpPermission({ title: "mcp__elsewhere__delegation_guide", kind: "other" })).toBe(false);
  expect(isSecretAskPermission({ title: "mcp_afkpilot.request_secret", kind: "other" })).toBe(true);
  expect(isSecretAskPermission({ title: "mcp__afkpilot__request_secret", kind: "other" })).toBe(true);
  expect(isSecretAskPermission({ title: "mcp_afkpilot.request_secret", kind: "execute" })).toBe(false);
  expect(isSecretAskPermission({ title: "mcp_elsewhere.request_secret", kind: "other" })).toBe(false);
  expect(isSecretAskPermission({ title: "mcp_afkpilot.send_message", kind: "other" })).toBe(false);
});

it("remembers a refusal for the lead and presents a project approval only once while it waits", async () => {
  const { registry, lead, project } = await setup(false);
  const request = { agent: "grok", title: "Read task", task: "SCENARIO_HELPER_WRITE", mode: "read" } as const;
  const ask = vi.fn();
  const start = () => registry.start(lead, request, project, true, ask);
  const first = JSON.parse((await start()).text);
  expect(first.status).toBe("asked the person");
  const second = JSON.parse((await start()).text);
  expect(second.status).toBe("not started");
  expect(second.next).toContain("Start this one again");
  expect(second.handle).toBeUndefined();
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
  lead.activeSessionId = "lead";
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

it("restores finished and interrupted cards to their owner and replays them to a phone", async () => {
  const { dir, frames, registry, lead, start, check } = await setup(false);
  const finished = await start("SCENARIO_HELPER_WRITE", "read");
  await check(finished.handle);
  const running = await start("SCENARIO_HELPER_WAIT", "read");
  const root = path.join(dir, "cards");
  const log = vi.fn();
  const store = new HelperCardHistory(root, log);
  for (const frame of frames as HelperCard[]) {
    store.save("lead-a", frame, 1, frame.snapshot.toolCallId === finished.handle ? "launch-a" : "launch-b");
  }
  expect((await registry.call(new Session(), "check_helper", { handle: running.handle })).isError).toBe(true);
  const restored = new HelperCardHistory(root, log);
  expect(restored.load("lead-b")).toEqual([]);
  const snapshots = restored.load("lead-a").map(card => card.frame);
  expect(snapshots).toHaveLength(2);
  const result = snapshots[0].snapshot._meta.helperCard;
  expect(result).toMatchObject({ state: "reported", answer: '["write refused"]', durationMs: expect.any(Number) });
  expect(snapshots[1].snapshot).toMatchObject({ status: "cancelled", _meta: { helperCard: { reason: HELPER_APP_CLOSED } } });
  expect(snapshots[1].snapshot.stopToken).toBeUndefined();
  const sidebar = Object.create(GrokSidebar.prototype);
  Object.assign(sidebar, { helperCards: restored, helperRoot: path.join(dir, "markers"), replayHelperCards: new WeakMap(),
    emitEditorSession: vi.fn(), sendRemoteSession: vi.fn(), sendRemoteHistorySnapshot: vi.fn(), refreshWorkflowCompletions: vi.fn() });
  const reopened = new Session();
  reopened.provider = "claude";
  await sidebar.replayLoadedHistory(reopened, async () => {
    reopened.userMessageCount = 1;
    sidebar.emit(reopened, { type: "userMessageChunk", text: "Read the project" });
    for (const id of ["launch-a", "launch-b"]) {
      sidebar.emit(reopened, { type: "toolCall", call: { toolCallId: id, title: "mcp__afkpilot__start_helper" } });
      sidebar.emit(reopened, { type: "messageChunk", text: "Next part of the chat." });
    }
  }, "lead-a");
  expect(reopened.buffer.filter(frame => ["toolCall", "subagentUpdate", "messageChunk"].includes(frame.type))
    .map(frame => frame.type)).toEqual(["toolCall", "subagentUpdate", "messageChunk", "toolCall", "subagentUpdate", "messageChunk"]);
  const late = bracketRemoteSnapshot([...reopened.buffer, ...Array.from({ length: 11 }, (): HostMsg =>
    ({ type: "userMessage", text: "Later message" }))], false);
  const phone = bootWebview({ remote: true });
  for (const frame of late) dispatch(phone.window, frame);
  const cards = [...phone.doc.querySelectorAll(".helper-card")];
  expect(cards.map(card => card.querySelector(".subagent-status")?.textContent)).toEqual(["done", "stopped"]);
  expect(cards[0].querySelector(".subagent-status")?.getAttribute("data-state")).toBe("reported");
  const seconds = Math.floor(result.durationMs! / 1000);
  expect(cards[0].querySelector(".subagent-time")?.textContent).toBe(`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`);
  expect(cards[1].querySelector(".subagent-time")?.hasAttribute("hidden")).toBe(true);
  expect(phone.doc.querySelector(".workflow-pin")).toBeNull();
  sidebar.storeHelperMarker("denied", "lead-a");
  const refusal = sidebar.helperMarker("denied", "lead-a");
  sidebar.removeHelperHistory("lead-a");
  await expect(fs.stat(refusal)).rejects.toMatchObject({ code: "ENOENT" });
  expect(restored.load("lead-a")).toEqual([]);
  expect(log).not.toHaveBeenCalled();
});

it("recovers a dead window's checkout without removing another window's work", async () => {
  const { dir, cwd, sh } = await setup();
  await fs.writeFile(path.join(cwd, ".gitignore"), "node_modules/\n");
  await sh("add", ".gitignore");
  await sh("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-m", "Ignore dependencies");
  const root = path.join(dir, "recover");
  const worktrees = new ManagedWorktrees(root);
  const helperBase = await sh("rev-parse", "HEAD");
  const crashed = await worktrees.create(cwd, "crashed", "afk/helper-", { helperBase });
  const active = await worktrees.create(cwd, "active", "afk/helper-", { helperBase });
  const child = spawn(process.execPath, ["-e", ""], { windowsHide: true });
  await once(child, "exit");
  const record = path.join(root, crashed.id, "worktree.json");
  const payload = JSON.parse(await fs.readFile(record, "utf8"));
  await fs.writeFile(record, JSON.stringify({ ...payload, helperPid: child.pid }));
  await fs.writeFile(path.join(crashed.cwd, "recovered.txt"), "keep this");
  await fs.mkdir(path.join(crashed.cwd, "node_modules"));
  await fs.writeFile(path.join(crashed.cwd, "node_modules", "package.txt"), "Installed package");
  await fs.writeFile(path.join(active.cwd, "unsaved.txt"), "still running");
  await new ManagedWorktrees(root).recoverHelpers(message => { throw new Error(message); });
  expect(await sh("show", `${crashed.branch}:recovered.txt`)).toBe("keep this");
  await expect(fs.stat(crashed.cwd)).rejects.toMatchObject({ code: "ENOENT" });
  expect(await fs.readFile(path.join(active.cwd, "unsaved.txt"), "utf8")).toBe("still running");
});

it("keeps a helper's checkout while a commit in it is on no branch", async () => {
  const { dir, cwd, sh } = await setup();
  const worktrees = new ManagedWorktrees(path.join(dir, "detached"));
  const wt = await worktrees.create(cwd, "detached", "afk/helper-", { helperBase: await sh("rev-parse", "HEAD") });
  await runGit(wt.cwd, ["checkout", "--detach"], { readOnly: false });
  await fs.writeFile(path.join(wt.cwd, "work.txt"), "the helper's work");
  await runGit(wt.cwd, ["add", "work.txt"], { readOnly: false });
  await runGit(wt.cwd, ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-m", "Work"], { readOnly: false });
  await runGit(wt.cwd, ["update-ref", "refs/worktree/checkpoint", "HEAD"], { readOnly: false });
  await expect(worktrees.removeHelper(wt.id)).rejects.toThrow(/on no branch/);
  expect(await fs.readFile(path.join(wt.cwd, "work.txt"), "utf8")).toBe("the helper's work");
  await runGit(wt.cwd, ["branch", "rescued"], { readOnly: false });
  await worktrees.removeHelper(wt.id);
  await expect(fs.stat(wt.cwd)).rejects.toMatchObject({ code: "ENOENT" });
  expect(await sh("show", "rescued:work.txt")).toBe("the helper's work");
}, 60_000);

it.runIf(process.platform === "win32")("releases a finished helper whose folder a closing process still uses", async () => {
  const { dir, cwd, sh } = await setup();
  const root = path.join(dir, "held");
  const worktrees = new ManagedWorktrees(root);
  const wt = await worktrees.create(cwd, "held", "afk/helper-", { helperBase: await sh("rev-parse", "HEAD") });
  const holder = spawn(process.execPath, ["-e", "console.log(1); setInterval(() => {}, 1000)"], { cwd: wt.cwd, windowsHide: true });
  cleanups.push(async () => { holder.kill(); });
  await once(holder.stdout!, "data");
  await worktrees.removeHelper(wt.id);
  expect(await fs.readdir(wt.cwd)).toEqual([]);
  expect(await sh("worktree", "list")).not.toContain(wt.id);
  holder.kill();
  await once(holder, "exit");
  const record = path.join(root, wt.id, "worktree.json");
  await fs.writeFile(record, JSON.stringify({ ...JSON.parse(await fs.readFile(record, "utf8")), helperPid: holder.pid }));
  await new ManagedWorktrees(root).recoverHelpers(message => { throw new Error(message); });
  await expect(fs.stat(path.join(root, wt.id))).rejects.toMatchObject({ code: "ENOENT" });
}, 60_000);

it("runs two leads independently and stops only the selected lead's helper", async () => {
  const { registry, start, lead, project, check, created } = await setup(false);
  const other = new Session();
  cleanups.push(() => registry.stopAll(other, true));
  const first = await start("SCENARIO_HELPER_WAIT", "read");
  const second = JSON.parse((await registry.start(other, { agent: "grok", title: "Other lead", mode: "read",
    task: "SCENARIO_HELPER_WAIT" }, project, false, () => {})).text);
  expect([first.status, second.status]).toEqual(["running", "running"]);
  await vi.waitFor(() => expect(created).toHaveLength(2));
  expect((await registry.call(lead, "stop_helper", { handle: second.handle })).isError).toBe(true);
  await registry.call(lead, "stop_helper", { handle: first.handle });
  expect(await check(first.handle)).toMatchObject({ status: "stopped" });
  expect(JSON.parse((await registry.call(other, "check_helper", { handle: second.handle })).text)).toMatchObject({ status: "running" });
});

it("shows only the helper card when the lead's harness reports tools and result delivery", () => {
  const { doc, window } = bootWebview({ remote: true });
  dispatch(window, { type: "toolCall", call: { toolCallId: "helper-tool", kind: "other", title: "MCP call" } });
  dispatch(window, { type: "toolCallUpdate", call: { toolCallId: "helper-tool", title: "MCP: afkpilot/start_helper", status: "completed" } });
  dispatch(window, { type: "toolCall", call: { toolCallId: "check", title: "check_helper", rawOutput: { server_name: "afkpilot", tool_name: "check_helper" } } });
  dispatch(window, { type: "toolCall", call: { toolCallId: "guide", title: "MCP: afkpilot/delegation_guide" } });
  dispatch(window, { type: "toolCallUpdate", call: { toolCallId: "guide", status: "completed",
    rawOutput: { server_name: "afkpilot", tool_name: "delegation_guide", content: "Private guide result" } } });
  dispatch(window, { type: "subagentUpdate", snapshot: {
    toolCallId: "helper-card", kind: "subagent", title: "Mistral Vibe · Checkout tests", status: "failed",
    rawInput: { prompt: "Write tests" }, _meta: { afkPilotHelper: true, helperCard: {
      agent: "vibe", name: "Mistral Vibe", title: "Checkout tests", state: "failed", reason: "The tests could not run.",
      model: "Mistral 5 Flash", branch: "afk/helper-tests", durationMs: 2000, answer: "A test file was drafted.",
    } },
  } });
  dispatch(window, { type: "userMessage", text: HELPER_REPORT_INTRO + '\n\n{"status":"failed"}' });
  dispatch(window, { type: "historyReplay", active: true });
  dispatch(window, { type: "userMessageChunk", text: HELPER_REPORT_INTRO + "\n\n", startsMessage: true });
  dispatch(window, { type: "userMessageChunk", text: '{"replayedReport":"hidden"}' });
  dispatch(window, { type: "messageChunk", text: "The agent can still reply." });
  dispatch(window, { type: "historyReplay", active: false });
  expect(doc.querySelectorAll(".helper-card")).toHaveLength(1);
  expect(doc.querySelector(".helper-failure")?.textContent).toBe("The tests could not run.");
  expect(doc.querySelector(".helper-card .subagent-label")?.textContent).toBe("Mistral");
  expect(doc.body.textContent).not.toMatch(/MCP call|check_helper|delegation_guide|Private guide result|helper results|See the helper card|replayedReport/);
  click(window, doc.querySelector(".helper-card .subagent-row")!);
  expect(doc.querySelector(".helper-details")?.textContent).toContain("ResultA test file was drafted.The tests could not run.TaskWrite tests");
  expect(doc.querySelector(".helper-details")?.textContent).toContain("Mistral 5 Flash · afk/helper-tests");
});

it("rewrites absolute build paths on every prompt while keeping the brief on the card", async () => {
  const { cwd, sh, start, check, lead, registry, frames, created, prompts } = await setup();
  await fs.writeFile(path.join(cwd, "base.txt"), "Personal edits\n");
  const before = await sh("status", "--short");
  const slash = (value: string) => value.replace(/\\/g, "/");
  const variants = (value: string) => process.platform === "win32" ? [
    `${value}\\base.txt`, `${slash(value).toLowerCase()}/base.txt`,
    slash(value).replace(/^([a-z]):/i, (_, drive) => "/" + drive.toLowerCase()) + "/base.txt",
  ] : [`${value}/base.txt`];
  const paths = variants(cwd);
  const task = `SCENARIO_HELPER_WRITE ${paths.map(file => '"' + file + '"').join(" ")} "${slash(cwd)}/" "${slash(cwd)}-sibling/base.txt"`;
  const { handle } = await start(task);
  expect(await check(handle)).toMatchObject({ status: "reported" });
  const checkout = created[0];
  const correct = (prompt: string) => {
    for (const [index, file] of variants(checkout).entries()) {
      expect(process.platform === "win32" && index === 1 ? prompt.toLowerCase() : prompt).toContain(file);
    }
    for (const file of paths) expect(prompt).not.toContain(file);
    expect(prompt).toContain(`"${slash(checkout)}/"`);
    expect(prompt).toContain(`"${slash(cwd)}-sibling/base.txt"`);
    expect(prompt).toContain(`Work in ${checkout} and leave your changes there. The original project folder is off limits for edits.`);
  };
  correct(prompts[0]);
  expect((frames.at(-1) as HelperCard).snapshot.rawInput).toEqual({ prompt: task });
  const correction = task + " Correction";
  await registry.call(lead, "message_helper", { handle, task: correction });
  expect(await check(handle)).toMatchObject({ status: "reported" });
  correct(prompts[1]);
  expect((frames.at(-1) as HelperCard).snapshot.rawInput).toEqual({ prompt: correction });
  expect(await sh("status", "--short")).toBe(before);
  expect(await fs.readFile(path.join(cwd, "base.txt"), "utf8")).toBe("Personal edits\n");
  const read = await start(task, "read");
  await check(read.handle);
  expect(prompts[2]).toContain(task);
  expect(prompts[2]).not.toContain("off limits for edits");
}, 90_000);

it("reopens a running message_helper follow-up before its original launch is loaded", async () => {
  const { lead, registry, frames, start, check } = await setup(false);
  lead.activeSessionId = "helper-conversation";
  const { handle } = await start("SCENARIO_HELPER_WRITE", "read");
  expect(await check(handle)).toMatchObject({ status: "reported" });
  await registry.call(lead, "message_helper", { handle, task: "SCENARIO_HELPER_WAIT" });
  const latest = frames.findLast(frame => (frame as HelperCard).snapshot?.toolCallId === handle)!;
  expect((latest as HelperCard).snapshot.status).toBe("in_progress");
  const buffer: HostMsg[] = [
    { type: "userMessage", text: "Original helper launch" }, latest, { type: "agentEnd" },
    ...Array.from({ length: 30 }, (_, i): HostMsg => ({ type: "userMessage", text: "Follow-up " + (i + 1) })),
  ];
  const { window, doc } = bootWebview();
  cleanups.push(async () => window.happyDOM.abort());
  for (const msg of [{ type: "historyReplay", active: true }, ...buffer, { type: "historyReplay", active: false }]) dispatch(window, msg);
  expect(doc.querySelector("#messages")?.textContent).not.toContain("Original helper launch");
  expect(doc.querySelector(".workflow-pin-task .delegated-stop")?.textContent).toBe("Stop");
  click(window, doc.querySelector(".workflow-pin-summary")!);
  const row = doc.querySelector(".workflow-pin-task");
  click(window, row!.querySelector(".workflow-pin-jump")!);
  expect(doc.querySelector("#messages .msg.user")?.textContent).toContain("Original helper launch");
  expect(doc.activeElement?.matches(".subagent-trace")).toBe(true);
  expect(doc.querySelector(".workflow-pin-task")).toBe(row);
  expect(doc.querySelectorAll(".helper-card")).toHaveLength(1);
  await registry.call(lead, "stop_helper", { handle });
  await vi.waitFor(() => expect((frames.at(-1) as HelperCard).snapshot.status).toBe("cancelled"));
  dispatch(window, frames.at(-1)!);
  expect(doc.querySelector(".workflow-pin")).toBeNull();
  expect(doc.querySelector("#messages .helper-card .delegation-status")?.textContent).toBe("stopped");
});

it("leaves a build folder outside the managed checkout untouched", async () => {
  const { cwd, sh, project, lead, registry, check, created, worktrees } = await setup();
  const nested = path.join(cwd, "nested");
  const elsewhere = path.join(cwd, "elsewhere");
  await fs.mkdir(elsewhere);
  if (process.platform !== "win32") {
    await fs.symlink(elsewhere, nested);
    await sh("add", "nested");
  } else {
    // Keep the Windows test independent of symlink privileges. Simulate the
    // realpath of the committed link after Git lays out the checkout.
    await fs.mkdir(nested);
    await fs.writeFile(path.join(nested, "file.txt"), "Test");
    await sh("add", "nested");
  }
  await sh("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-m", "Nested project");
  if (process.platform !== "win32") {
    await fs.unlink(nested);
    await fs.mkdir(nested);
  } else {
    const create = worktrees.create.bind(worktrees);
    const realpath = fs.realpath;
    vi.spyOn(worktrees, "create").mockImplementation(async (...args) => {
      const checkout = await create(...args);
      const resolved = vi.spyOn(fs, "realpath").mockImplementation(async file =>
        file === path.join(checkout.cwd, "nested") ? elsewhere : realpath(file));
      cleanups.push(async () => resolved.mockRestore());
      return checkout;
    });
  }
  const reply = await registry.start(lead, { agent: "grok", title: "Nested", mode: "build", task: "SCENARIO_HELPER_WRITE" },
    { ...project, cwd: nested }, false, () => {});
  const report = await check(JSON.parse(reply.text).handle);
  expect(report).toMatchObject({ status: "failed", reason: "The helper's project folder resolves outside its checkout." });
  expect(created).toEqual([]);
});

it.each(["no", "yes"] as const)("shows only the task file path while waiting for %s", async answer => {
  const { dir, cwd, project, lead, registry, frames, history, prompts } = await setup();
  const other = path.join(dir, "other-project");
  await fs.mkdir(other);
  const secret = "SCENARIO_HELPER_WRITE private task text";
  await fs.writeFile(path.join(other, "task.txt"), secret);
  lead.activeSessionId = "consent-file";
  lead.provider = "claude";
  lead.client = { usesClientPlanGate: false } as AcpClient;
  const ask = vi.fn();
  const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
    helperRoot: path.join(dir, "markers"), appPurpose: () => "coding", usableProviders: () => ["claude", "grok"],
    helperProject: () => ({ ...project, cwd: other, consentKey: other, label: "Other project" }),
    sessionCwd: () => cwd, agentHelpers: registry, askHelperConsent: ask,
  });
  const started = await sidebar.callHelperTool(lead, "start_helper", {
    agent: "grok", mode: "read", title: "Read a task", project: "Other project", task_file: "task.txt",
  });
  const { handle } = JSON.parse(started.text);
  expect(ask).toHaveBeenCalled();
  expect((frames.at(-1) as HelperCard).snapshot.rawInput).toEqual({ prompt: "task.txt" });
  expect(JSON.stringify(bracketRemoteSnapshot(frames, true))).not.toContain(secret);
  expect(JSON.stringify(history.load(lead.activeSessionId))).not.toContain(secret);
  registry.consent(lead, handle, answer === "yes");
  if (answer === "yes") {
    await vi.waitFor(() => expect(prompts[0] ?? "").toContain(secret), { timeout: 15_000 });
  } else {
    expect(JSON.stringify(frames)).not.toContain(secret);
    expect(JSON.stringify(history.load(lead.activeSessionId))).not.toContain(secret);
    expect(prompts).toEqual([]);
  }
});

it.each([false, true])("invalidates a build checking Git when the lead stops (closing=%s)", async closing => {
  const { lead, project, registry, created } = await setup();
  const gotStatus = deferred<void>();
  const release = deferred<void>();
  const git = gitRun.runGit;
  const mock = vi.spyOn(gitRun, "runGit").mockImplementation(async (cwd, args, options) => {
    if (args.includes("--porcelain=v2")) {
      gotStatus.resolve();
      await release.promise;
    }
    return git(cwd, args, options);
  });
  try {
    const pending = registry.start(lead, { agent: "grok", mode: "build", title: "Test", task: "SCENARIO_HELPER_WRITE" },
      project, false, () => {});
    await gotStatus.promise;
    await registry.stopAll(lead, closing);
    registry.personSent(lead);
    release.resolve();
    expect(await pending).toMatchObject({ isError: true });
    expect(created).toEqual([]);
  } finally {
    release.resolve();
    mock.mockRestore();
  }
});

it("invalidates a build still reading its approved task file when the editor closes and reopens", async () => {
  const { dir, project, lead, registry, created } = await setup();
  lead.provider = "claude";
  lead.autoApprove = true;
  lead.client = { usesClientPlanGate: false } as AcpClient;
  const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
    helperRoot: path.join(dir, "markers"), appPurpose: () => "coding", usableProviders: () => ["claude", "grok"],
    helperProject: () => project, agentHelpers: registry,
  });
  const started = deferred<void>();
  const release = deferred<string>();
  const read = vi.spyOn(helperReview, "readReviewPrompt").mockImplementation(() => {
    started.resolve();
    return release.promise;
  });
  try {
    const pending = sidebar.callHelperTool(lead, "start_helper", {
      agent: "grok", mode: "build", title: "Test", task_file: "task.txt",
    });
    await started.promise;
    await registry.stopAll(lead, true);
    registry.personSent(lead);
    release.resolve("SCENARIO_HELPER_WRITE");
    expect(await pending).toMatchObject({ isError: true });
    expect(created).toEqual([]);
  } finally {
    release.resolve("");
    read.mockRestore();
  }
});

it.each(["stop", "close", "no"] as const)("blocks a file correction if %s happens while reading it", async action => {
  const { lead, start, registry, check, prompts, project } = await setup(false);
  const { handle } = await start("SCENARIO_HELPER_WRITE", "read");
  expect(await check(handle)).toMatchObject({ status: "reported" });
  const gotRead = deferred<void>();
  const release = deferred<string>();
  const mock = vi.spyOn(helperReview, "readReviewPrompt").mockImplementation(() => {
    gotRead.resolve();
    return release.promise;
  });
  try {
    const correction = registry.call(lead, "message_helper", { handle, task_file: "update.txt" });
    await gotRead.promise;
    if (action === "no") {
      const asked = await registry.start(lead, { agent: "grok", title: "Another project", mode: "read", task: "Inspect" },
        { ...project, consentKey: "another" }, true, () => {});
      registry.consent(lead, JSON.parse(asked.text).handle, false);
    } else await registry.stopAll(lead, action === "close");
    release.resolve("SCENARIO_HELPER_WRITE Correction");
    expect(await correction).toMatchObject({ isError: true });
    expect((await registry.call(lead, "message_helper", { handle, task: "Another correction" })).isError)
      .toBe(action === "stop" ? undefined : true);
    if (action !== "stop") expect(prompts).toHaveLength(1);
  } finally {
    release.resolve("");
    mock.mockRestore();
  }
});

it("settles the warm card when its editor closes and clears the reaper blocker", async () => {
  const { lead, start, frames, registry, history } = await setup(false);
  lead.activeSessionId = "warm-close";
  beginTurn(lead);
  const { handle } = await start("SCENARIO_HELPER_WAIT", "read");
  const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
    agentHelpers: registry, editorChats: new Set(), host: {}, parkBoundEditorDraft: vi.fn(),
    postProjectsRailChatTarget: vi.fn(), persistDesktopConversationLayout: vi.fn(),
  });
  const tab = { session: lead, panel: {} };
  sidebar.editorChats.add(tab);
  expect(hasLiveDelegatedWork(frames)).toBe(true);
  sidebar.forgetEditorChat(tab);
  await registry.stopAll(lead, true);
  expect((frames.at(-1) as HelperCard).snapshot).toMatchObject({
    toolCallId: handle, status: "cancelled", stopToken: undefined, _meta: { helperCard: { state: "stopped" } },
  });
  expect(hasLiveDelegatedWork(frames)).toBe(false);
  expect(history.load(lead.activeSessionId)[0].frame.snapshot.status).toBe("cancelled");
  expect(registry.hasNotification(lead)).toBe(false);
});

it("delivers a report that lands while the lead's agent restarts", async () => {
  const { lead, start, registry } = await setup(false);
  lead.activeSessionId = "same-chat";
  await start("SCENARIO_HELPER_WRITE", "read");
  lead.activeSessionId = undefined;
  await vi.waitFor(() => expect(registry.working).toBe(false), { timeout: 20_000 });
  lead.activeSessionId = "same-chat";
  expect(registry.takeNotifications(lead)).toContain("AFK Pilot helper results");
});

it("retires the old helpers when Just Restart reuses their lead session", async () => {
  const { lead, start, registry, frames, history } = await setup(false);
  lead.activeSessionId = "old-chat";
  const { handle } = await start("SCENARIO_HELPER_WAIT", "read");
  const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
    agentHelpers: registry, emit: vi.fn(), startSession: vi.fn(async () => { lead.activeSessionId = "new-chat"; }),
  });
  await sidebar.restartSession("clear", lead);
  registry.personSent(lead);
  expect(registry.hasNotification(lead)).toBe(false);
  expect((await registry.call(lead, "check_helper", { handle })).isError).toBe(true);
  expect((frames.at(-1) as HelperCard).snapshot.status).toBe("cancelled");
  expect(history.load("old-chat")).toHaveLength(1);
  expect(history.load("new-chat")).toHaveLength(0);
});

it("keeps earlier helpers on rewind and removes discarded live and saved work", async () => {
  const { lead, project, registry, check, history, frames } = await setup();
  lead.activeSessionId = "rewind-helpers";
  const launch = async (turn: number, task: string, ask = false) => {
    lead.userMessageCount = turn;
    const result = await registry.start(lead, { agent: "grok", mode: "read", title: "Inspect", task }, project,
      ask, id => lead.pendingPermissions.set(HELPER_CONSENT_PREFIX + id, {} as never), { turn });
    return JSON.parse(result.text).handle as string;
  };
  const earlier = await launch(1, "SCENARIO_HELPER_WRITE");
  expect(await check(earlier)).toMatchObject({ status: "reported" });
  const report = await launch(2, "SCENARIO_HELPER_WRITE");
  await vi.waitFor(() => expect(registry.hasNotification(lead)).toBe(true), { timeout: 20_000 });
  const running = await launch(2, "SCENARIO_HELPER_WAIT");
  const asked = await launch(3, "SCENARIO_HELPER_WRITE", true);
  lead.buffer = [
    { type: "userMessage", text: "First" }, ...frames.filter(f => (f as HelperCard).snapshot.toolCallId === earlier),
    { type: "userMessage", text: "Second" }, ...frames.filter(f => (f as HelperCard).snapshot.toolCallId !== earlier),
    { type: "userMessage", text: "Third" },
  ];
  const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
    agentHelpers: registry, helperCards: history, emitLocalTransient: vi.fn(), sendRemoteHistorySnapshot: vi.fn(),
  });
  sidebar.applyRewindToView(lead, 1);
  expect(lead.pendingPermissions.size).toBe(0);
  expect(registry.hasNotification(lead)).toBe(false);
  for (const handle of [running, report, asked]) {
    expect((await registry.call(lead, "check_helper", { handle })).isError).toBe(true);
  }
  expect(JSON.parse((await registry.call(lead, "check_helper", { handle: earlier })).text).status).toBe("reported");
  expect(history.load(lead.activeSessionId).map(card => card.frame.snapshot.toolCallId)).toEqual([earlier]);
  expect(sidebar.emitLocalTransient).toHaveBeenCalledWith(lead, {
    type: "truncateMessages", surviving: 1, discardedHelpers: expect.arrayContaining([running, report, asked]),
  });
});

it("returns the lead to working with a helper consent still on screen", async () => {
  const lead = new Session();
  beginTurn(lead);
  lead.status = "needs-you";
  lead.pendingPermissions.set(HELPER_CONSENT_PREFIX + "question", {} as never);
  const keepAwake = vi.fn();
  const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
    touch: vi.fn(), refreshKeepAwake: keepAwake, sessionHasViewingSurface: () => true,
  });
  sidebar.noteAnswered(lead);
  expect(lead.status).toBe("working");
  await vi.waitFor(() => expect(keepAwake).toHaveBeenCalled());
  expect(lead.pendingPermissions.size).toBe(1);
});

it.each(["live", "reopened", "linked", "report in linked prefix"] as const)(
  "keeps Vibe Edit ordinals and Grok restore points aligned with a hidden report (%s)", async mode => {
    const remote = mode.startsWith("linked") || mode === "report in linked prefix";
    const replay = mode !== "live";
    const hidden = HELPER_REPORT_INTRO + '\n\n{"status":"reported"}';
    const before = mode === "linked" ? Array.from({ length: 10 }, (_, index) => "Older " + index) : [];
    const after = mode === "report in linked prefix" ? Array.from({ length: 9 }, (_, index) => "Newer " + index) : [];
    const prompts = [...before, "First", "Second", hidden, "Third", ...after];
    const frames: HostMsg[] = prompts.flatMap((text, index): HostMsg[] => [
      ...(replay
        ? text === hidden ? [
          { type: "userMessageChunk" as const, text: text.slice(0, 20), startsMessage: true, vibeMessageId: "id-" + index },
          { type: "userMessageChunk" as const, text: text.slice(20) },
        ] : [{ type: "userMessageChunk" as const, text, startsMessage: true, vibeMessageId: "id-" + index }]
        : [{ type: "userMessage" as const, text, vibeMessageId: "id-" + index }]),
      { type: "messageChunk", text: "Done" }, { type: "agentEnd" },
    ]);
    const history = remote ? bracketRemoteSnapshot(frames, true)
      : replay ? [{ type: "historyReplay", active: true }, ...frames, { type: "historyReplay", active: false }] : frames;
    for (const provider of ["vibe", "grok"] as const) {
      const { window, doc, posted } = bootWebview({ remote });
      dispatch(window, { type: "initialState", capabilities: { remoteRewind: true } });
      dispatch(window, { type: "providerState", providers: [{ id: provider, connected: true }] });
      dispatch(window, { type: "session", sessionId: "edit-report", provider, vibeRewind: provider === "vibe", models: [] });
      dispatch(window, { type: "sessionName", sessionId: "edit-report", name: "Report between prompts", cwd: "/work", hasHistory: true });
      for (const frame of history) dispatch(window, frame);
      expect(doc.getElementById("messages")?.textContent).not.toContain("AFK Pilot helper results.");
      const visible = [...doc.querySelectorAll<HTMLElement>(".msg.user")];
      const texts = mode === "report in linked prefix" ? ["Third"] : ["First", "Second", "Third"];
      for (const text of texts) {
        const index = prompts.indexOf(text);
        const bubble = visible.find(el => el.querySelector(".body")?.textContent === text);
        expect(bubble?.dataset.userBubbleIndex).toBe(String(index));
        const edit = provider === "vibe" || index === prompts.length - 1;
        const button = bubble!.querySelector<HTMLButtonElement>(edit ? ".msg-edit-btn" : ".msg-rewind-btn")!;
        expect(button.hidden).toBe(false);
        click(window, button);
        const request = posted.at(-1)!;
        expect(request).toMatchObject({
          type: edit ? "editLastMessage" : "rewindSession", userBubbleIndex: index, totalUserBubbles: prompts.length, text,
        });
        if (provider === "grok") {
          const points = prompts.map((promptPreview, promptIndex) => ({ promptPreview, promptIndex }) as RewindPoint);
          expect(bubbleMapIsConsistent(points, request.totalUserBubbles)).toBe(true);
          expect(resolveEditRewindTarget(points, request.userBubbleIndex)?.promptPreview).toBe(text);
          const executeRewind = vi.fn(async () => ({
            success: true, targetPromptIndex: index, revertedFiles: [], mode: "conversation_only",
          }));
          const session = Object.assign(new Session(), {
            activeSessionId: "edit-report", buffer: frames, userMessageCount: prompts.length, hasHistory: true,
            client: { sessionId: "edit-report", listRewindPoints: async () => points, executeRewind } as unknown as AcpClient,
          });
          const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
            host: { appendLine: vi.fn() }, reportRequester: vi.fn(), focused: session, applyRewindToView: vi.fn(),
            truncateSessionCardsAfterRewind: vi.fn(), restoreComposerFor: vi.fn(),
          });
          await sidebar.editLastMessage(index, text, request.totalUserBubbles, session, undefined, undefined, true, true);
          expect(executeRewind).toHaveBeenCalledWith({ targetPromptIndex: index, mode: "conversation_only" });
          expect(sidebar.applyRewindToView).toHaveBeenCalledWith(session, index);
        } else {
          const session = new Session();
          const messageId = "id-" + index;
          const preview = vi.fn(async () => []);
          const rewind = vi.fn(async () => ({ messageContent: text, restoreErrors: [] }));
          Object.assign(session, { activeSessionId: "edit-report", buffer: frames, userMessageCount: prompts.length,
            client: { sessionId: "edit-report", vibeRewindPreview: preview, rewindVibe: rewind } });
          const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
            host: {}, reportRequester: vi.fn(), postLocal: vi.fn(), focused: session, applyRewindToView: vi.fn(), sessionCwd: () => "/work",
            truncateSessionCardsAfterRewind: vi.fn(), restoreComposerFor: vi.fn(),
          });
          await sidebar.handleVibeRewind(request, session);
          expect(replayUserBoundaries(frames)).toHaveLength(prompts.length);
          expect(sidebar.reportRequester.mock.calls).toEqual([]);
          expect(preview).toHaveBeenCalledWith(messageId);
          await sidebar.handleVibeRewind({ ...request, confirmed: true, vibeMessageId: messageId, keepFiles: true }, session);
          expect(rewind).toHaveBeenCalledWith(messageId, false);
          expect(sidebar.restoreComposerFor).toHaveBeenCalledWith(session, undefined, text, undefined, false, undefined);
        }
      }
    }
  },
);

it("lists this lead's helpers oldest first, including cards with no live helper", async () => {
  const { dir, frames, lead, start, check, registry } = await setup(false);
  lead.activeSessionId = "current-lead";
  const history = new HelperCardHistory(path.join(dir, "cards"), vi.fn());
  const restoredHandle = randomUUID();
  history.save(lead.activeSessionId, {
    type: "subagentUpdate", snapshot: {
      toolCallId: restoredHandle, kind: "subagent", status: "in_progress",
      _meta: { afkPilotHelper: true, subagentStatusAuthoritative: true, startedAt: 1, helperCard: {
        agent: "claude", name: "Claude", title: "Previous launch", state: "running", branch: "afk/helper-previous",
      } },
    },
  }, 0);
  const first = await start("SCENARIO_HELPER_WRITE", "read");
  await check(first.handle);
  const second = await start("SCENARIO_HELPER_WAIT", "read");
  const list = await registry.call(lead, "check_helper", {});
  expect(list.isError).toBeUndefined();
  expect(JSON.parse(list.text)).toEqual({ helpers: [
    { handle: restoredHandle, agent: "claude", title: "Previous launch", mode: null, state: "stopped", branch: "afk/helper-previous", live: false },
    { handle: first.handle, agent: "grok", title: "Test", mode: "read", state: "reported", branch: null, live: true },
    { handle: second.handle, agent: "grok", title: "Test", mode: "read", state: "running", branch: null, live: true },
  ] });
  expect(JSON.parse((await registry.call(new Session(), "check_helper", {})).text)).toEqual({ helpers: [] });
  expect((await registry.call(lead, "message_helper", { handle: restoredHandle, task: "Correction" })).isError).toBe(true);
  expect(frames).toHaveLength(4);
});

it.each([
  ["Claude in its own Auto", { provider: "claude", nativeAuto: true }, {}, true],
  ["Codex in Auto-review", { provider: "codex" }, { nativeApprovalModes: true, currentModeId: "autoReview" }, true],
  ["Agent mode", { provider: "grok" }, {}, true],
  ["Auto accept", { provider: "grok", autoApprove: true }, {}, false],
  ["Vibe's Auto approve", { provider: "vibe" }, { nativeApprovalModes: true, currentModeId: "auto-approve" }, false],
] as const)("asks before the first helper unless the person said not to ask: %s", async (_name, session, client, asks) => {
  const { dir, project, lead, registry } = await setup();
  Object.assign(lead, session, { client: { usesClientPlanGate: false, ...client } });
  const start = vi.spyOn(registry, "start").mockResolvedValue({ text: "{}" } as any);
  const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
    helperRoot: path.join(dir, "markers"), appPurpose: () => "coding", usableProviders: () => ["claude", "codex", "grok", "vibe", "muse"],
    helperProject: () => project, agentHelpers: registry,
  });
  const reply = await sidebar.callHelperTool(lead, "start_helper", { agent: "muse", mode: "build", title: "Tests", task: "Write tests" });
  expect(reply.isError, reply.text).toBeUndefined();
  expect(start.mock.calls[0][3]).toBe(asks);
});

it("sends a long task file to build, read and message helper through the tool paths", async () => {
  const { cwd, dir, lead, check, registry, frames, sh, created } = await setup();
  lead.provider = "claude";
  lead.autoApprove = true;
  const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
    helperRoot: path.join(dir, "markers"), appPurpose: () => "coding", usableProviders: () => ["claude", "grok"],
    host: { canSwitchWorkspaceFolder: true }, projectCwdForDisplay: () => cwd, sessionCwd: () => cwd,
    authorizedSessionCwds: () => [cwd], openWorkspaceFolders: () => [cwd], agentHelpers: registry,
  });
  lead.client = { usesClientPlanGate: false } as AcpClient;
  const prompt = "  SCENARIO_HELPER_WRITE\r\n" + "Body evidence. ".repeat(3_000) + "\nLong task evidence.  ";
  await fs.writeFile(path.join(cwd, ".git", "task.txt"), prompt);
  await fs.writeFile(path.join(cwd, ".git", "too-big.txt"), "é".repeat(128_001));
  const launch = (mode: "build" | "read", input: object) =>
    sidebar.callHelperTool(lead, "start_helper", { agent: "grok", title: "Long task", mode, ...input });
  expect((await launch("build", { task: prompt })).isError).toBe(true);
  expect((await launch("read", { task_file: ".git/task.txt", task: "Both" })).isError).toBe(true);
  expect((await launch("read", { task_file: ".git/too-big.txt" })).isError).toBe(true);
  for (const mode of ["build", "read"] as const) {
    const reply = await launch(mode, { task_file: ".git/task.txt" });
    expect(reply.isError, reply.text).toBeUndefined();
    const { handle } = JSON.parse(reply.text);
    const report = await check(handle);
    expect(report.status).toBe("reported");
    const card = (frames as HelperCard[]).filter(frame => frame.snapshot.toolCallId === handle).at(-1);
    expect(card?.snapshot.rawInput).toEqual({ prompt });
    if (mode === "build") {
      expect(await sh("show", `${report.branch}:helper.txt`)).toBe("Long task evidence.");
      const correction = prompt.replace("Long task evidence.", "Updated task evidence.");
      await fs.writeFile(path.join(cwd, ".git", "correction.txt"), correction);
      expect((await registry.call(lead, "message_helper", { handle, task_file: ".git/correction.txt", task: "Both" })).isError).toBe(true);
      const followup = await registry.call(lead, "message_helper", { handle, task_file: ".git/correction.txt" });
      expect(followup.isError, followup.text).toBeUndefined();
      expect(await check(handle)).toMatchObject({ status: "reported", branch: report.branch });
      expect(await sh("show", `${report.branch}:helper.txt`)).toContain("Updated task evidence.");
      expect(created).toHaveLength(1);
    }
  }
}, 90_000);

it("shows refused reads and the result of a reported card before its long task", () => {
  const { doc, window } = bootWebview({ remote: true });
  const prompt = "Review prompt evidence. ".repeat(3_000);
  dispatch(window, { type: "subagentUpdate", snapshot: {
    toolCallId: "review", kind: "subagent", title: "Codex · Review", status: "completed", rawInput: { prompt },
    _meta: { afkPilotHelper: true, helperCard: { agent: "codex", name: "Codex", title: "Review", state: "reported",
      model: "gpt-6.3-astra", modelName: "GPT-6.3 Astra", effort: "high",
      outcome: "finished", refusals: ["read_file: subject.txt was refused."], answer: "The review result." } },
  } });
  expect(doc.querySelector(".helper-card .helper-refusal-summary")?.textContent).toBe("Declined requests");
  click(window, doc.querySelector(".helper-card .subagent-row")!);
  expect(doc.querySelector(".helper-details .helper-answer")?.textContent).toBe("The review result.");
  expect(doc.querySelector(".helper-details")?.textContent).toContain("subject.txt was refused");
  const details = [...doc.querySelector(".helper-details")!.children];
  expect(details[0].textContent).toBe("GPT-6.3 Astra High");
  expect(details.at(-1)!.textContent).toBe(prompt);
});

it("names the model of a running helper and shows its task with one click", () => {
  const { doc, window } = bootWebview({ remote: true });
  const prompt = "Review prompt evidence. ".repeat(3_000);
  const send = (agent: string, name: string, card: object) => dispatch(window, { type: "subagentUpdate", snapshot: {
    toolCallId: agent, kind: "subagent", title: `${name} · Review`, status: "in_progress", stopToken: "stop", rawInput: { prompt },
    _meta: { afkPilotHelper: true, startedAt: Date.now() - 5_000, helperCard: { agent, name, title: "Review", state: "running", ...card } },
  } });
  const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 1_000);
  send("codex", "Codex", { model: "gpt-6.3-astra", modelName: "GPT-6.3 Astra", effort: "xhigh" });
  send("deepseek", "DeepSeek", { model: "flash", modelName: "DeepSeek V4.1 Flash" });
  send("vibe", "Mistral Vibe", {});
  now.mockRestore();
  expect([...doc.querySelectorAll(".workflow-pin-task-agent")].map(el => el.textContent))
    .toEqual(["Codex · GPT-6.3 Astra X-high", "DeepSeek V4.1 Flash", "Mistral"]);
  const row = doc.querySelector(".workflow-pin-task")!;
  click(window, row.querySelector(".workflow-pin-task-details-toggle")!);
  expect(row.querySelector("details")).toBeNull();
  expect(row.textContent!.match(/Astra/g)).toHaveLength(1);
  expect(row.querySelector(".helper-details")!.hasAttribute("hidden")).toBe(false);
  expect(row.querySelector(".helper-task")!.textContent).toBe(prompt);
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
  const questions = frames.filter(frame => frame.type === "permissionRequest");
  expect(questions).toHaveLength(1);
  // A yes lasts for the project, so the card must not offer it to the next Enter.
  expect(defaultPermissionIndex(orderPermissionOptions((questions[0] as any).req.options))).toBe(-1);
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
