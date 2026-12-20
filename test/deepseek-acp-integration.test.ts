import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AcpClient, type AcpClientOptions, type PermissionRequest } from "../src/acp";
import { DeepSeekBackend, deepseekModelName, normalizeDeepSeekSession } from "../src/deepseek-backend";
import { deepseekRuntimePaths } from "../src/deepseek-managed-installer";
import { supportsCompaction } from "../src/acp-backend";
import { DEEPSEEK_GOAL_COMMANDS } from "../src/deepseek-commands";
import { GrokSidebar } from "../src/sidebar";
import { Session } from "../src/session";
import { queueDeliveryHost } from "./remote-queue-fixture";
import { queueContributionId, queueSnapshotId } from "../src/queued-send";
import { makeExplicitChip } from "../src/chips";
import { bootWebview, click, dispatch } from "./webview-harness";

describe("DeepSeek official ACP contract (fake subprocess only)", () => {
  it("cleans catalog labels and preserves supplied release tags, descriptions and opaque values", () => {
    const value = '["deepseek-official","model-id-must-stay-opaque"]';
    const normalized = normalizeDeepSeekSession({ configOptions: [{ id: "model", currentValue: value,
      options: [{ name: "DeepSeek", options: [{ value, name: "DeepSeek-V4.1-Flash-1017", description: "Catalog description" }] }] }] });
    expect(normalized.models.availableModels[0]).toMatchObject({ modelId: value, name: "DeepSeek V4.1 Flash 1017", description: "Catalog description" });
    expect(normalized.models.currentModelId).toBe(value);
  });
  it("adds dsh's own 1017 badge only under dsh's condition", () => {
    const flash = JSON.stringify(["deepseek-official", "deepseek-flash"]);
    expect(deepseekModelName("DeepSeek-V4.1-Flash", flash)).toBe("DeepSeek V4.1 Flash 1017");
    expect(deepseekModelName("DeepSeek-V4.1-Flash", JSON.stringify(["deepseek-account", "deepseek-flash"]))).toBe("DeepSeek V4.1 Flash 1017");
    expect(deepseekModelName("DeepSeek-V4.1-Flash", JSON.stringify(["someone-else", "deepseek-flash"]))).toBe("DeepSeek V4.1 Flash");
    expect(deepseekModelName("DeepSeek-V4.2-Flash", flash)).toBe("DeepSeek V4.2 Flash");
    expect(deepseekModelName("deepseek-v4-flash", JSON.stringify(["deepseek-official", "deepseek-v4-flash"]))).toBe("DeepSeek V4 Flash");
    expect(deepseekModelName("DeepSeek-V4.1-Flash", "not json")).toBe("DeepSeek V4.1 Flash");
  });
  let root: string;
  const clients: AcpClient[] = [];
  const sink = () => path.join(root, "requests.jsonl");
  const received = () => fs.readFileSync(sink(), "utf8").trim().split(/\r?\n/).map(v => JSON.parse(v));
  function make(harness: "default" | "minimal" = "default", key = "", options: Partial<AcpClientOptions> = {}) {
    const client = new AcpClient({ cliPath: root, cwd: root,
      backend: new DeepSeekBackend({ storageRoot: root, harness, nodePath: process.execPath }),
      env: { ...process.env, DSH_AGENTS_HOME: path.join(root, "agents"), FAKE_DSH_SINK: sink(), DEEPSEEK_API_KEY: key }, log: () => {},
      timeouts: { requestTimeoutMs: 5000, promptIdleTimeoutMs: 5000 },
      ...options,
    });
    clients.push(client); return client;
  }
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "deepseek-fake-"));
    // Keep skill discovery inside this project even when the temp folder is in a checkout.
    fs.mkdirSync(path.join(root, ".git"));
    const cli = deepseekRuntimePaths(root).cli;
    fs.mkdirSync(path.dirname(cli), { recursive: true });
    fs.copyFileSync(path.join(__dirname, "fixtures/fake-deepseek-acp.cjs"), cli);
  });
  afterEach(async () => {
    await Promise.all(clients.splice(0).map(client => client.dispose()));
    fs.rmSync(root, { force: true, recursive: true });
  });
  it.each(["default", "minimal"] as const)("keyless %s handshake/new, opaque model and live effort", async harness => {
    const client = make(harness); await client.start(); await client.newSession();
    expect(received()[0].params.clientCapabilities).toEqual({ fs: { readTextFile: false, writeTextFile: false }, terminal: false });
    expect(received().find(v => v.method === "session/new").params.mcpServers).toEqual([]);
    expect(client.availableModels).toHaveLength(1);
    expect(client.availableModels[0]).toMatchObject({ name: "DeepSeek V4 Flash", totalContextTokens: 1048576 });
    expect(client.currentModelId).toBe('["deepseek-official","deepseek-v4-flash"]');
    await expect(client.setModel('["deepseek-official","deepseek-v4-pro"]')).rejects.toThrow();
    await client.setReasoningEffort("max");
    expect(client.currentModelId).toContain("flash"); expect(client.currentReasoningEffort).toBe("max");
    expect(received().some(v => v.method === "authenticate")).toBe(false);
  });
  it("lists id/cwd only and resumes with no transcript or session/load", async () => {
    const first = make(); await first.start(); const { sessionId } = await first.newSession();
    // The host already knows the live conversation; dsh excludes it from list.
    const liveList = await (first as any).request("session/list", { cwd: root });
    expect(liveList.sessions).toEqual([]);
    expect((await first.listSessions()).sessions[0].sessionId).toBe(sessionId);
    await first.dispose();
    const next = make(); const messages: string[] = []; next.on("messageChunk", v => messages.push(v));
    await next.start();
    expect((await next.listSessions(root, process.platform)).sessions).toEqual([{ sessionId, cwd: root, deepseekHarness: "default" }]);
    await next.loadSession(sessionId);
    expect(messages).toEqual([]);
    expect(received().some(v => v.method === "session/load")).toBe(false);
    expect((await make("minimal").start())).toBeUndefined();
  });
  it("keeps keyed model names and opaque values, four efforts, shell frames and the 1M window", async () => {
    const client = make("minimal", "fake-key");
    const init: any[] = [], calls: any[] = [], usage: any[] = [];
    client.on("initialized", v => init.push(v));
    client.on("toolCall", v => calls.push(v));
    client.on("contextUsage", (used, window) => usage.push({ used, window }));
    await client.start(); await client.newSession();
    expect(init[0]).toMatchObject({ authMethods: [], agentCapabilities: { promptCapabilities: { image: true } } });
    expect(client.availableModels.map(m => m.name)).toEqual(["DeepSeek V4 Flash", "DeepSeek V4.1 Flash 1017", "DeepSeek V4 Pro"]);
    expect(client.currentModelId).toBe('["deepseek-official","deepseek-v4-flash"]');
    expect(client.acceptsImageAttachments).toBe(false);
    const value = '["deepseek-official","deepseek-flash"]';
    await client.setModel(value);
    expect(client.currentModelId).toBe(value);
    expect(client.acceptsImageAttachments).toBe(true);
    expect(received().find(v => v.method === "session/set_config_option").params.value).toBe(value);
    for (const effort of ["off", "low", "high", "max"]) await client.setReasoningEffort(effort);
    await client.prompt("shell");
    expect(calls[0]).toMatchObject({ title: "pwsh", kind: "other", rawInput: { command: "echo 42" } });
    expect(usage.at(-1)).toMatchObject({ used: 123, window: 1000000 });
    const image = { type: "image" as const, mimeType: "image/png", data: "AA==" };
    await client.prompt([image]);
    expect(received().filter(v => v.method === "session/prompt").at(-1).params.prompt).toEqual([image]);
    await client.setModel('["deepseek-official","deepseek-v4-pro"]');
    const before = received().filter(v => v.method === "session/prompt").length;
    await expect(client.prompt([image])).rejects.toThrow("cannot read images");
    expect(received().filter(v => v.method === "session/prompt")).toHaveLength(before);
  });
  it.each(["default", "minimal"] as const)("checks connectors on %s new and resume and reports just the omitted names", async harness => {
    const connector = (name: string, mode = "ok", command = "node") => ({ name, command,
      args: [path.join(__dirname, "fixtures/fake-deepseek-connector.cjs"), mode], env: [{ name: "SYNTHETIC_TOKEN", value: "synthetic-secret-sentinel" }] });
    const logs: string[] = [];
    const options = { clientMcpServers: [connector("good"), connector("GitHub", "fail"), connector("Missing", "ok", "afk-nonexistent-command")],
      mcpServers: [connector("afkpilot")], log: (msg: string) => logs.push(msg) };
    const first = make(harness, "", options);
    await first.start();
    const { sessionId } = await first.newSession();
    expect(first.deepseekAgentMessaging).toBe(true);
    expect(first.connectorNotice).toContain("GitHub (didn't start)");
    expect(first.connectorNotice).toContain("Missing (command not found)");
    expect(first.connectorNotice?.includes("synthetic-secret-sentinel")).toBe(false);
    await first.dispose();
    const reopened = make(harness, "", options);
    await reopened.start(); await reopened.loadSession(sessionId);
    expect(reopened.deepseekAgentMessaging).toBe(true);
    expect(reopened.connectorNotice).toBe(first.connectorNotice);
    for (const request of received().filter(v => v.method === "session/new" || v.method === "session/resume")) {
      expect(request.params.mcpServers.map((v: any) => v.name)).toEqual(["good", "afkpilot"]);
      expect(request.params.mcpServers.every((v: any) => path.isAbsolute(v.command))).toBe(true);
    }
    expect(logs.some(line => line.includes("synthetic-secret-sentinel"))).toBe(false);
  });
  it("retries an answered connector startup failure once without any connector", async () => {
    const logs: string[] = [];
    const fixture = path.join(__dirname, "fixtures/fake-deepseek-connector.cjs");
    const options: Partial<AcpClientOptions> = { log: line => logs.push(line), clientMcpServers: [{ name: "late-failure", command: process.execPath,
      args: [fixture, "ok"], env: [{ name: "SYNTHETIC_TOKEN", value: "synthetic-secret-sentinel" }] }],
      mcpServers: [{ name: "afkpilot", command: process.execPath, args: [fixture, "ok"], env: [] }] };
    const client = make("default", "", options);
    await client.start(); const { sessionId } = await client.newSession();
    expect(client.deepseekAgentMessaging).toBe(false);
    expect(received().filter(v => v.method === "session/new").map(v => v.params.mcpServers.map((s: any) => s.name))).toEqual([["late-failure", "afkpilot"], []]);
    expect(client.connectorNotice).toContain("Opened without connectors. Left out: late-failure");
    expect(client.connectorNotice).toContain("Messages between chats");
    expect(client.connectorNotice?.includes("synthetic-secret-sentinel")).toBe(false);
    expect(logs.some(line => line.includes("synthetic-secret-sentinel"))).toBe(false);
    await client.prompt("hello");
    await client.dispose();
    const reopened = make("default", "", options);
    await reopened.start(); await reopened.loadSession(sessionId);
    expect(received().filter(v => v.method === "session/resume").map(v => v.params.mcpServers.map((s: any) => s.name))).toEqual([["late-failure", "afkpilot"], []]);
    expect(reopened.connectorNotice).toBe(client.connectorNotice);
    expect(reopened.deepseekAgentMessaging).toBe(false);
    expect(logs.some(line => line.includes("synthetic-secret-sentinel"))).toBe(false);
  });
  it("Stop settles the turn, then another prompt works; permissions are one-shot", async () => {
    const client = make(); await client.start(); await client.newSession();
    let permission: PermissionRequest | undefined;
    client.on("permissionRequest", p => { permission = p; client.respondPermission(p.id, "allow-once"); });
    await client.prompt("permission");
    expect(permission!.options.map(o => o.kind)).toEqual(["allow_once", "reject_once"]);
    const turn = client.prompt("long");
    // Wait for admission at the fake, avoiding a race between writes.
    while (!received().some(v => v.method === "session/prompt" && v.params.prompt[0].text === "long")) await new Promise(r => setTimeout(r, 10));
    await expect((client as any).request("session/prompt", {
      sessionId: client.sessionId, prompt: [{ type: "text", text: "too early" }],
    })).rejects.toMatchObject({ code: -32602, message: "a prompt is already in flight for this session" });
    await client.cancel(); await turn;
    expect(received().some(v => v.method === "session/cancel")).toBe(true);
    const chunks: string[] = []; client.on("messageChunk", v => chunks.push(v));
    await client.prompt("next"); expect(chunks).toEqual(["done"]);
  });
  async function runningHost(text = "long") {
    const client = make();
    await client.start();
    await client.newSession();
    const h = queueDeliveryHost(new DeepSeekBackend({ storageRoot: root }), false);
    h.session.client = client;
    h.session.activeSessionId = client.sessionId;
    h.sidebar.emitForkableTurnEnd = GrokSidebar.prototype["emitForkableTurnEnd"];
    const original = h.sidebar.handleSend(text, false, h.session, "local");
    await vi.waitFor(() => expect(received().filter(v => v.method === "session/prompt")).toHaveLength(1), { timeout: 5000 });
    return { ...h, client, original };
  }
  const promptTexts = () => received().filter(v => v.method === "session/prompt").map(v => v.params.prompt[0].text);
  it.each(["local", "remote"] as const)("stops, waits for dsh's cancelled reply, and sends only the chosen queue entry first (%s)", async origin => {
    const h = await runningHost();
    const file = path.join(root, "note.txt");
    fs.writeFileSync(file, "attachment");
    const chip = makeExplicitChip(file, "note.txt");
    h.session.chips = [chip];
    await h.sidebar.onMessage({ type: "queueSend", text: "first", chips: [] }, "local");
    if (origin === "remote") {
      await h.receive({ type: "queueSubmit", text: "selected", chipIds: [chip.id], submissionId: "selected-submission", sessionId: h.client.sessionId });
    } else await h.sidebar.onMessage({ type: "queueSend", text: "selected", chips: [chip] }, "local");
    await h.sidebar.onMessage({ type: "queueSend", text: "third", chips: [] }, "local");
    const selected = h.session.queuedSends[1];
    const action = { type: "stopAndSendQueued", queueRevision: queueSnapshotId(h.session.queuedSends),
      contributionId: queueContributionId(selected) };
    let request = action;
    if (origin === "remote") {
      const view = bootWebview({ remote: true, ready: false, beforeScripts(win) {
        (win as any).afkpilotHostLink = { reachable: true, phase: "up", since: Date.now(), restored: true, connection: 1 };
      } });
      try {
        dispatch(view.window, { type: "initialState", capabilities: { queueSubmit: true, queueSendChips: true } });
        dispatch(view.window, { type: "providerState", providers: [{ id: "deepseek", connected: true }] });
        dispatch(view.window, { type: "session", sessionId: h.client.sessionId, provider: "deepseek", models: [] });
        dispatch(view.window, { type: "sessions", activeId: h.client.sessionId, entries: [], offset: 0, total: 0, query: "" });
        dispatch(view.window, { type: "agentStart" });
        dispatch(view.window, h.remote.filter(frame => frame.type === "queuedSends").at(-1)!);
        click(view.window, view.doc.querySelectorAll(".queued-stop-send")[1]);
        request = view.posted.find(message => message.type === action.type) as typeof action;
        expect(request).toEqual(action);
      } finally { view.window.close(); }
    }
    const cancel = h.client.cancel.bind(h.client);
    vi.spyOn(h.client, "cancel").mockImplementationOnce(async reason => {
      expect(h.session.stopAndSend?.phase).toBe("stopping");
      expect(promptTexts()).toEqual(["long"]);
      await h.sidebar.onMessage({ type: "queueSend", text: "fourth", chips: [] }, "local");
      // Replaying the same request while cancellation is reserved cannot cancel again.
      await h.sidebar.onMessage(action, "local");
      return cancel(reason);
    });
    const operation = origin === "remote" ? h.receive(request) : h.sidebar.onMessage(request, "local");
    await operation;
    await h.original;
    await vi.waitFor(() => expect(promptTexts()).toHaveLength(3), { timeout: 5000 });
    expect(promptTexts()[1]).toContain("selected");
    expect(promptTexts()[1]).toContain("note.txt");
    expect(promptTexts()[1]).not.toMatch(/first|third|fourth/);
    expect(promptTexts()[2]).toBe("first\n\nthird\n\nfourth");
    expect(received().filter(v => v.method === "session/cancel")).toHaveLength(1);
    expect(h.session.queuedSends).toEqual([]);
    const stopped = h.session.buffer.find(message => message.type === "agentEnd" && message.stopped);
    expect(stopped).toBeDefined();
    expect(stopped).not.toHaveProperty("deepseekSubagentsSettled");
    expect(h.session.buffer).toContainEqual(expect.objectContaining({ type: "agentEnd", stopAndSendConfirmed: true, deepseekSubagentsSettled: true }));
  });
  it("keeps the original queue, including attachments, when the stop notification cannot be written", async () => {
    const h = await runningHost();
    const chip = makeExplicitChip(path.join(root, "note.txt"), "note.txt");
    h.session.chips = [chip];
    await h.sidebar.onMessage({ type: "queueSend", text: "keep me", chips: [chip] }, "local");
    const queued = h.session.queuedSends[0];
    vi.spyOn(h.client, "cancel").mockResolvedValueOnce(false);
    await h.receive({ type: "stopAndSendQueued", queueRevision: queueSnapshotId(h.session.queuedSends), contributionId: queueContributionId(queued) });
    expect(h.session.queuedSends).toEqual([queued]);
    expect(h.session.queuedSendPaused).toBe(true);
    expect(h.session.stopAndSendError).toContain("Couldn't stop");
    expect(promptTexts()).toEqual(["long"]);
    await h.client.cancel();
    await h.original;
    expect(promptTexts()).toEqual(["long"]);
    expect(h.session.queuedSends).toEqual([queued]);
  });
  it("does not deliver the selected message when the cancelled prompt answers with an error", async () => {
    const h = await runningHost("long cancel error");
    await h.sidebar.onMessage({ type: "queueSend", text: "keep me", chips: [] }, "local");
    const queue = h.session.queuedSends;
    await h.receive({ type: "stopAndSendQueued", queueRevision: queueSnapshotId(queue), contributionId: queueContributionId(queue[0]) });
    await h.original;
    expect(promptTexts()).toEqual(["long cancel error"]);
    expect(h.session.queuedSends).toEqual(queue);
    expect(h.session.queuedSendPaused).toBe(true);
    expect(h.session.stopAndSendError).toContain("Couldn't stop");
  });
  it("rejects a delayed Stop and send from a previous turn even when the queue entries are unchanged", async () => {
    const h = await runningHost();
    await h.receive({ type: "queueSubmit", text: "keep me", chipIds: [], submissionId: "delayed-submission", sessionId: h.client.sessionId });
    const queued = h.session.queuedSends[0];
    const revision = queueSnapshotId(h.session.queuedSends);
    const action = { type: "stopAndSendQueued", queueRevision: revision, contributionId: queueContributionId(queued) };
    // A concurrent mode change can delay the automatic flush when a turn ends.
    h.session.queueModeChanges++;
    await h.client.cancel();
    await h.original;
    expect(h.session.queuedSends).toEqual([queued]);
    const next = h.sidebar.handleSend("long", false, h.session, "local");
    await vi.waitFor(() => expect(promptTexts()).toEqual(["long", "long"]), { timeout: 5000 });
    h.session.queueModeChanges--;
    await h.receive(action);
    expect(h.session.queuedSendPaused).toBe(false);
    expect(queueSnapshotId(h.session.queuedSends)).not.toBe(revision);
    expect(received().filter(v => v.method === "session/cancel")).toHaveLength(1);
    await h.sidebar.onMessage({ type: "cancel" }, "local");
    await next;
    expect(promptTexts()).toEqual(["long", "long"]);
    expect(h.session.queuedSends).toEqual([queued]);
  });
  it("keeps a replacement denied for missing credentials queued and preserves the sign-in notice", async () => {
    const h = await runningHost();
    await h.sidebar.onMessage({ type: "queueSend", text: "require key", chips: [] }, "local");
    const queue = h.session.queuedSends;
    await h.receive({ type: "stopAndSendQueued", queueRevision: queueSnapshotId(queue), contributionId: queueContributionId(queue[0]) });
    await h.original;
    expect(h.sidebar.setProviderNeedsLogin).toHaveBeenCalledWith("deepseek", true);
    expect(h.session.queuedSends).toEqual(queue);
    expect(h.session.queuedSendPaused).toBe(true);
    expect(promptTexts()).toEqual(["long", "require key"]);
  });
  it("retains a rejected replacement and other messages for explicit editing without automatically retrying", async () => {
    const h = await runningHost();
    await h.receive({ type: "queueSubmit", text: "first", chipIds: [], submissionId: "first-submission", sessionId: h.client.sessionId });
    const file = path.join(root, "note.txt");
    fs.writeFileSync(file, "attachment");
    const chip = makeExplicitChip(file, "note.txt");
    h.session.chips = [chip];
    await h.receive({ type: "queueSubmit", text: "failed prompt", chipIds: [chip.id], submissionId: "failed-submission", sessionId: h.client.sessionId });
    const originalQueue = h.session.queuedSends;
    await h.receive({ type: "stopAndSendQueued", queueRevision: queueSnapshotId(originalQueue), contributionId: queueContributionId(originalQueue[1]) });
    await h.original;
    expect(promptTexts()).toEqual(["long", expect.stringContaining("failed prompt")]);
    expect(promptTexts()[1]).toContain("note.txt");
    expect(h.session.queuedSends).toEqual(originalQueue);
    expect(h.session.queuedSendPaused).toBe(true);
    expect(h.session.stopAndSendError).toContain("Couldn't confirm");
    expect(h.session.buffer).toContainEqual(expect.objectContaining({ type: "agentError" }));
    expect(h.session.buffer).not.toContainEqual(expect.objectContaining({ type: "agentEnd", stopAndSendConfirmed: true }));
    await h.sidebar.maybeFlushQueuedSends(h.session);
    expect(promptTexts()).toHaveLength(2);
    await h.receive({ type: "clearQueuedSends", queueId: queueSnapshotId(originalQueue), restore: true });
    expect(h.session.queuedSends).toEqual(originalQueue);
    await h.receive({ type: "clearQueuedSends", queueId: queueSnapshotId(h.session.queuedSends), restore: true });
    expect(h.session.queuedSends).toEqual([]);
    expect(h.remote).toContainEqual(expect.objectContaining({ type: "restoreComposer", chips: [expect.objectContaining({ id: chip.id })] }));
  });
  it("authenticate is no proof and a rejected key is scoped to DeepSeek", async () => {
    const client = make("default", "rejected"); await client.start(); await client.newSession();
    await expect((client as any).request("authenticate", { methodId: "anything" })).resolves.toEqual({});
    const error = await client.prompt("hello").catch(e => e);
    expect(client.isCredentialError(error)).toBe(true);
    expect(error.message).toContain("Internal error");
  });
  it("reports a prompt failure with 401 in a stack location without requesting a new key", async () => {
    const client = make("default", "fake-key");
    const credentialError = vi.fn();
    client.on("credentialError", credentialError);
    await client.start();
    await client.newSession();
    await expect(client.prompt("failed prompt")).rejects.toMatchObject({ message: "Internal error", data: expect.stringContaining("model.js:401:12") });
    expect(credentialError).not.toHaveBeenCalled();
  });
  it("requests a key when dsh reports a missing provider credential as text", async () => {
    const client = make();
    const credentialError = vi.fn();
    client.on("credentialError", credentialError);
    await client.start();
    await client.newSession();
    await expect(client.prompt("require key")).rejects.toMatchObject({ message: "Internal error", data: expect.stringContaining("no API key for provider route") });
    expect(credentialError).toHaveBeenCalledOnce();
  });
  it.each(["default", "minimal"] as const)("offers only supported instruction shortcuts, without claiming native compaction in %s", async harness => {
    const client = make(harness);
    await client.start(); await client.newSession();
    expect(client.availableCommands).toEqual(harness === "default" ? DEEPSEEK_GOAL_COMMANDS : []);
    expect(supportsCompaction(client.provider)).toBe(false);
    const chunks: string[] = [], occupancy: number[] = [];
    client.on("messageChunk", text => chunks.push(text));
    client.on("contextUsage", used => occupancy.push(used));
    await client.prompt("hello");
    const before = occupancy.at(-1);
    chunks.length = 0;
    await client.prompt("/compact");
    expect(received().at(-1).params.prompt).toEqual([{ type: "text", text: "/compact" }]);
    expect(chunks).toEqual(["done"]); // Ordinary prompt; no command execution in the fake bridge.
    expect(occupancy.at(-1)).toBe(before);
  });
  it("advertises and refreshes skills through commandsUpdate on new, send and resume", async () => {
    const client = make(), updates: any[] = [];
    client.on("commandsUpdate", commands => updates.push(commands));
    await client.start(); const { sessionId } = await client.newSession();
    expect(updates.at(-1)).toEqual(DEEPSEEK_GOAL_COMMANDS);
    const file = path.join(root, ".agents/skills/review.md");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "---\nname: review\ndescription: Review this code\n---\nInstructions");
    const blocks = [{ type: "text" as const, text: "Please /review this patch" }];
    await client.prompt(blocks);
    expect(blocks[0].text).toBe("Please /review this patch");
    expect(updates.at(-1).at(-1)).toMatchObject({ name: "review", description: "Review this code", _meta: { path: fs.realpathSync(file), scope: "project-agents" } });
    expect(received().at(-1).params.prompt[0].text).toBe("Please Use the `review` skill: load it with the skill tool and follow it. this patch");
    fs.unlinkSync(file);
    await client.refreshCommands(); // Warm conversation reopen uses this same method.
    expect(client.availableCommands).toEqual(DEEPSEEK_GOAL_COMMANDS);
    await client.dispose();
    fs.writeFileSync(file, "---\nname: replacement\ndescription: New skill\n---\nInstructions");
    const next = make(); await next.start(); await next.loadSession(sessionId);
    expect(next.availableCommands.at(-1)?.name).toBe("replacement");
  });
  it("rewrites goals at the transport boundary, preserving blocks and excluding attached context from the objective", async () => {
    const client = make(); await client.start(); await client.newSession();
    const typed = "/goal fix the build";
    const text = typed + "\n\n<attached_context>\nAttached file: build.ts\n</attached_context>";
    const blocks = [{ type: "text" as const, text }];
    await client.prompt(blocks, [typed]);
    expect(blocks).toEqual([{ type: "text", text }]);
    expect(received().at(-1).params.prompt[0].text).toBe("Set a session goal with create_goal. Objective: fix the build. Then start working on it.\n\n<attached_context>\nAttached file: build.ts\n</attached_context>");
    await client.prompt("/goal \n");
    expect(received().at(-1).params.prompt[0].text).toContain("Ask me what its objective should be");
    for (const [command, action] of [["goal-pause", "pause"], ["goal-resume", "resume"], ["goal-done", "complete"]]) {
      await client.prompt("/" + command);
      expect(received().at(-1).params.prompt[0].text).toContain(`update_goal using those values and action "${action}"`);
    }
  });
  it("rewrites authored skills but leaves file snippets and queued goal-like prose intact", async () => {
    const file = path.join(root, ".agents/skills/review.md");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "---\nname: review\ndescription: Review\n---\nInstructions");
    const client = make(); await client.start(); await client.newSession();
    const snippet = "```md\n/review file example\n```\n\n";
    await client.prompt([{ type: "text", text: snippet + "Please /review patch\n\n/goal later" }], ["Please /review patch", "/goal later"]);
    expect(received().at(-1).params.prompt[0].text).toBe(snippet + "Please Use the `review` skill: load it with the skill tool and follow it. patch\n\n/goal later");
  });
  it("retains the typed host userMessage and title while only the expanded instruction reaches dsh", async () => {
    const client = make(); await client.start(); await client.newSession();
    const sidebar: any = Object.create(GrokSidebar.prototype);
    const session = new Session();
    session.provider = "deepseek"; session.client = client; session.activeSessionId = client.sessionId;
    sidebar.focused = session; sidebar.pendingAttach = new Set();
    sidebar.state = { get: (_key: string, fallback: unknown) => fallback };
    sidebar.sessionCwd = () => root;
    sidebar.modelsForSession = () => [];
    sidebar.setStatus = (_session: Session, status: Session["status"]) => { session.status = status; };
    for (const method of ["waitForSessionStart", "retainUploadedFilesForSession", "rememberProjectProvider",
      "refreshImplicitChip", "postChips", "reportSessionStart", "reportRemoteMessage", "startTurnDiffBaseline",
      "noteSessionActivity", "maybeAskToAddProject", "noteLiveTurnEnded", "setProviderNeedsLogin",
      "maybeGenerateTitle", "postSessionName", "mirrorToProjectsRail", "sendRemoteSession"]) sidebar[method] = vi.fn();
    const typed = "/goal fix the build";
    await sidebar.handleSend(typed, false, session, "remote");
    expect(received().at(-1).params.prompt[0].text).toBe("Set a session goal with create_goal. Objective: fix the build. Then start working on it.");
    const bubbles = session.buffer.filter(message => message.type === "userMessage");
    expect(bubbles).toEqual([expect.objectContaining({ text: typed })]);
    expect(session.firstUserMessageForTitle).toBe(typed);
    expect(sidebar.sendRemoteSession).toHaveBeenCalledWith(session, expect.objectContaining({ type: "userMessage", text: typed }));
    // Warm replay and reconnect snapshots use this same buffer, not the ACP payload.
    expect(JSON.stringify(session.buffer)).not.toContain("Set a session goal with create_goal");
  });
});
