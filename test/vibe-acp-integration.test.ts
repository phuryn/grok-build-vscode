import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import { AcpClient, type AcpClientOptions, type PermissionRequest } from "../src/acp";
import { VibeBackend, VIBE_DEFAULT_MODEL, locateVibeCli, vibeEnvironment } from "../src/vibe-backend";
import { CONTEXT_TAG_CLOSE, CONTEXT_TAG_OPEN } from "../src/prompt-builder";
import { runVibeSignIn, vibeAuthStatus } from "../src/vibe-auth";
import { GrokSidebar } from "../src/sidebar";
import { Session } from "../src/session";
import { projectProviderKey } from "../src/provider-ui";
import { queueDeliveryHost } from "./remote-queue-fixture";
import { supportsStopAndSend } from "../src/acp-backend";
import { queueContributionId, queueSnapshotId } from "../src/queued-send";
import { AGY_HANDOFF_MARKER, HANDOFF_FOOTER } from "../src/agy-handoff";

const { parseAttachmentContext } = require("../media/webview-helpers.js");
let root: string;
const clients: AcpClient[] = [];
const received = () => fs.readFileSync(path.join(root, "vibe-fixture-requests.jsonl"), "utf8").trim().split(/\r?\n/).map(line => JSON.parse(line));
function open(options: Partial<AcpClientOptions> = {}) {
  const backend = new VibeBackend();
  const spawn = backend.spawn.bind(backend);
  backend.spawn = o => ({ ...spawn(o), command: process.execPath, args: [path.join(__dirname, "fixtures/fake-vibe-acp.cjs"), root] });
  const client = new AcpClient({ cliPath: "vibe-acp", cwd: root, backend, log: () => {}, ...options });
  clients.push(client);
  return client;
}
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-acp-test-")); });
afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(clients.splice(0).map(c => c.dispose()));
  fs.rmSync(root, { force: true, recursive: true });
});

it.each(["browser", "device"] as const)("completes delegated %s sign-in on one process and revokes through ACP", async flow => {
  vi.stubEnv("FAKE_VIBE_SIGNED_OUT", "1");
  const client = open({ env: { ...process.env, VIBE_CLI_OIDC_FLOW: flow } });
  const prompt = vi.fn();
  const browser = vi.fn();
  const result = await new Promise(resolve => runVibeSignIn(client, { onPrompt: prompt, onDone: resolve }, flow === "browser" ? browser : undefined));
  expect(result).toEqual({ ok: true, output: "" });
  expect(prompt).toHaveBeenCalledWith(flow === "device" ? { url: "https://example.test/device?user_code=TEST-CODE", code: "TEST-CODE" } : { url: "https://example.test/sign-in" });
  expect(browser).toHaveBeenCalledTimes(flow === "browser" ? 1 : 0);
  expect(received().filter(m => m.method === "authenticate").map(m => m.params)).toEqual([
    { methodId: "browser-auth-delegated", _meta: { action: "start" } },
    { methodId: "browser-auth-delegated", _meta: { action: "complete", attemptId: "fixture-attempt" } },
  ]);
  expect(received().some(m => m.method === "session/new" || m.method === "session/prompt")).toBe(false);
  const after = open(); await after.start();
  expect(await vibeAuthStatus(after)).toEqual({ authenticated: true, signOutAvailable: true });
  await after.logout();
  expect(await vibeAuthStatus(after)).toEqual({ authenticated: false, signOutAvailable: false });
});

it("cancels the device attempt, refuses paste-back and disposes the process", async () => {
  vi.stubEnv("FAKE_VIBE_SIGNED_OUT", "1");
  vi.stubEnv("FAKE_VIBE_HOLD_AUTH", "1");
  const client = open({ env: { ...process.env, VIBE_CLI_OIDC_FLOW: "device" } });
  let resolvePrompt!: () => void;
  const prompt = new Promise<void>(resolve => { resolvePrompt = resolve; });
  const done = vi.fn();
  const handle = runVibeSignIn(client, { onPrompt: resolvePrompt, onDone: done });
  await prompt;
  expect(handle.submitCode("TEST-CODE")).toBe(false);
  handle.cancel();
  await client.dispose();
  expect(done).toHaveBeenCalledTimes(1);
  expect(done).toHaveBeenCalledWith({ ok: false, cancelled: true, output: "" });
});

it("reports environment key sign-in without offering logout", async () => {
  vi.stubEnv("FAKE_VIBE_SIGNED_OUT", "1");
  vi.stubEnv("FAKE_VIBE_API_KEY", "1");
  const client = open(); await client.start();
  expect(await vibeAuthStatus(client)).toEqual({ authenticated: true, signOutAvailable: false });
});

it("uses the same file token store for every cloud launch and leaves desk storage to Vibe", () => {
  const cloud = { GROK_CLOUD_ENVIRONMENT: "1" };
  expect(new VibeBackend().spawn({ cliPath: "vibe-acp", cwd: root, env: cloud }).env.VIBE_TOKEN_STORE).toBe("file");
  expect(vibeEnvironment(cloud, "device")).toEqual({ ...cloud, VIBE_TOKEN_STORE: "file", VIBE_CLI_OIDC_FLOW: "device" });
  expect(vibeEnvironment({})).toEqual({});
});

it("runs the actual ACP client, picks Flash, trusts the server's model-dependent thinking, and retains native modes", async () => {
  const client = open();
  const init = vi.fn(); client.on("initialized", init);
  await client.start(); await client.newSession();
  expect(init.mock.calls[0][0].agentCapabilities).toMatchObject({ promptCapabilities: { image: true, audio: false }, mcpCapabilities: { http: true, sse: false } });
  expect(received()[0].params.clientCapabilities).toEqual({ fs: { readTextFile: false, writeTextFile: false }, terminal: false, elicitation: { form: {} }, _meta: { "browser-auth-delegated": true } });
  expect(client.currentModelId).toBe(VIBE_DEFAULT_MODEL);
  expect(client.currentModeId).toBe("acceptEdits");
  expect(client.pickerModes).toEqual(["agent", "acceptEdits", "yolo"]);
  expect(client.availableModels.find(m => m.modelId === "deepseek-v4-1-flash-1017")).toMatchObject({ name: "DeepSeek V4.1 Flash (Mistral Hosted)", reasoningEfforts: ["off", "low", "high", "max"] });
  expect(client.availableModels.find(m => m.modelId === "mistral-medium-latest")?.reasoningEfforts).toEqual(["off", "high"]);
  expect(await client.setReasoningEffort("max")).toBe(true);
  await client.setModel("mistral-large-4-0", "high");
  expect(client.currentReasoningEffort).toBe("low"); // server resets unsupported max to low
  expect(client.availableModels.find(m => m.modelId === "mistral-large-4-0")?.reasoningEfforts).toEqual(["low", "medium", "high"]);
  await client.setMode("agent"); expect(client.currentModeId).toBe("agent");
  await client.setMode("yolo"); expect(client.currentModeId).toBe("yolo");
  await expect(client.setMode("plan")).rejects.toThrow("does not offer");
  expect(received().filter(r => r.method === "session/set_config_option").map(r => [r.params.configId, r.params.value])).toEqual([
    ["model", VIBE_DEFAULT_MODEL], ["thinking", "max"], ["model", "mistral-large-4-0"], ["mode", "ask"], ["mode", "auto-approve"],
  ]);
});

it("keeps Vibe's default when Flash isn't offered and reports signed-out startup", async () => {
  const client = open({ env: { ...process.env, FAKE_VIBE_NO_FLASH: "1" } });
  await client.start(); await client.newSession();
  expect(client.currentModelId).toBe("mistral-large-4-0");
  const signedOut = open({ env: { ...process.env, FAKE_VIBE_SIGNED_OUT: "1" } });
  await signedOut.start();
  await expect(signedOut.newSession()).rejects.toMatchObject({ code: -32000, message: "Sign in to Mistral to continue." });
  expect(signedOut.isCredentialError({ message: "Sign in to Mistral to continue." })).toBe(true);
  expect(signedOut.isCredentialError({ code: -32000, message: "Unexpected error" })).toBe(false);
});

it("correlates minimal permission requests with the actual tool and diff, handles both connector transports and direct context", async () => {
  const servers = [ { name: "local", command: "node", args: [], env: [] }, { type: "http" as const, name: "web", url: "https://example.test/mcp", headers: [] } ];
  const client = open({ clientMcpServers: servers });
  const requests: PermissionRequest[] = [], context: unknown[] = [];
  client.on("permissionRequest", req => { requests.push(req); client.respondPermission(req.id, "allow_once"); });
  client.on("contextUsage", (used, window) => context.push({ used, window }));
  await client.start(); await client.newSession();
  expect(received().find(r => r.method === "session/new").params.mcpServers).toEqual(servers);
  const edit = await client.prompt("edit");
  expect(requests[0].toolCall).toMatchObject({ kind: "edit", title: "Writing note.txt", content: [{ type: "diff", newText: "hi" }] });
  await client.prompt("command");
  expect(requests[1].toolCall).toMatchObject({ kind: "execute", title: "bash: python test_calc.py" });
  expect(requests[1].options.map(o => o.optionId)).toEqual(["allow_once", "allow_always", "allow_always_permanent", "reject_once"]);
  expect(context.at(-1)).toEqual({ used: 10874, window: 400000 });
  expect(edit.totalTokens).toBeUndefined();
  expect(edit.usage?.totalTokens).toBe(10874);
  expect(client.availableCommands.map(c => c.name)).toEqual(["compact", "mcp", "reload", "retry", "usage", "vibe:skill-creator"]);
  expect(client.hasNativeCompactCommand).toBe(true);
  await client.prompt("/compact"); expect(context.at(-1)).toEqual({ used: 100, window: 400000 });
  const image = { type: "image" as const, mimeType: "image/png", data: "AA==" };
  await client.prompt([image]);
  expect(received().filter(r => r.method === "session/prompt").at(-1).params.prompt).toEqual([image]);
});

it("stops without steering, lists by folder, loads old replay with session-owned options, and forks and deletes", async () => {
  const first = open(); await first.start(); const { sessionId } = await first.newSession();
  await first.setModel("mistral-5-0-nano"); await first.setReasoningEffort("low"); await first.setMode("agent");
  await first.prompt("hello");
  first.on("permissionRequest", req => first.respondPermission(req.id, "allow_once"));
  await first.prompt("edit");
  expect((await first.listSessions(path.join(root, "other"))).sessions).toEqual([]);
  expect(first.supportsInterject()).toBe(false);
  const held = first.prompt("hold");
  await vi.waitFor(() => expect(received().some(r => r.method === "session/prompt" && r.params.prompt[0].text === "hold")).toBe(true));
  // The fake emits Vibe's measured immediate refusal; stop the held turn before submitting the next.
  await expect((first as any).request("session/prompt", { sessionId, prompt: [{ type: "text", text: "busy" }] })).rejects.toMatchObject({ code: -31010 });
  await first.cancel(); await held; expect(first.lastPromptStopReason).toBe("cancelled");
  const exited = new Promise(resolve => first.once("exit", resolve)); await first.dispose(); expect(await exited).toBe(0);
  const second = open(); const updates = vi.fn(), title = vi.fn(), thought = vi.fn();
  second.on("toolCall", updates); second.on("sessionTitle", title); second.on("thoughtChunk", thought);
  await second.start();
  expect((await second.listSessions(root)).sessions.map(s => s.sessionId)).toContain(sessionId);
  expect((await second.listSessions(path.join(root, "other"))).sessions).toEqual([]);
  await second.loadSession(sessionId, VIBE_DEFAULT_MODEL);
  expect(second.currentModelId).toBe("mistral-5-0-nano"); expect(second.currentReasoningEffort).toBe("low"); expect(second.currentModeId).toBe("agent");
  expect(updates.mock.calls.some(([call]) => call.content?.some((c: any) => c.type === "diff"))).toBe(true);
  expect(thought).toHaveBeenCalled();
  expect(second.supportsWholeSessionFork()).toBe(true); expect(second.supportsTurnFork()).toBe(true);
  await expect(second.forkSession(root, "reply")).rejects.toMatchObject({ code: -32602 });
  const fork = await second.forkSession(root); expect(fork).not.toBe("unsupported");
  if (fork === "unsupported") throw Error("No fork");
  await second.deleteSession(fork.newSessionId);
  expect((await second.listSessions(root)).sessions.map(s => s.sessionId)).toEqual([sessionId]);
  await second.prompt("hello"); expect(title).toHaveBeenCalledWith("calc.py addition bug");
});

it("locates an executable in configured, PATH and uv bin order without a shell", () => {
  const check = (candidate: string) => ["C:\\custom\\vibe-acp.exe", "C:\\bin\\vibe-acp.exe", "C:\\user\\.local\\bin\\vibe-acp.exe"].includes(candidate);
  const env = { PATH: "C:\\bin", USERPROFILE: "C:\\user" };
  expect(locateVibeCli("C:\\custom\\vibe-acp.exe", env, "win32", "C:\\user", check)).toBe("C:\\custom\\vibe-acp.exe");
  expect(locateVibeCli("", env, "win32", "C:\\user", check)).toBe("C:\\bin\\vibe-acp.exe");
  expect(path.isAbsolute(locateVibeCli("bin/vibe-acp", {}, process.platform, root, () => true)!)).toBe(true);
  expect(path.isAbsolute(locateVibeCli("", { UV_TOOL_BIN_DIR: "tools" }, process.platform, root, file => file.startsWith("tools"))!)).toBe(true);
  expect(locateVibeCli("", { USERPROFILE: env.USERPROFILE }, "win32", "C:\\user", check)).toBe("C:\\user\\.local\\bin\\vibe-acp.exe");
  expect(new VibeBackend().spawn({ cliPath: "C:/with space/vibe-acp.exe", cwd: root, env: {} })).toEqual({ command: "C:/with space/vibe-acp.exe", args: [], env: {}, shell: false });
});

it("queues a message for a running turn from a linked page", async () => {
  const h = queueDeliveryHost(new VibeBackend());
  await h.submit("new", "wait for the turn");
  expect(h.session.queuedSends).toHaveLength(1);
  expect(supportsStopAndSend(h.session.provider)).toBe(true);
  expect(h.sidebar.queueSnapshot(h.session)).toMatchObject({ stopAndSend: true });
});

it.each([{ named: false }, { named: true }])("Clear history deletes Vibe chats only when the confirmation named Vibe (named=$named)", async ({ named }) => {
  vi.stubEnv("GROK_HOME", path.join(root, "grok-home"));
  const client = open(); await client.start();
  const { sessionId } = await client.newSession();
  const host: any = Object.create(GrokSidebar.prototype);
  const parked = new Session(); parked.provider = "vibe"; parked.cwd = root; parked.activeSessionId = sessionId;
  host.pool = new Set([parked]); host.focused = new Session();
  host.remoteRepoScope = () => root; host.captureRemoteRequester = () => ({ clientId: "phone" });
  host.remoteClients = { clients: () => ["phone"], cwd: () => root, active: () => undefined };
  host.state = { get: (_: string, fallback: unknown) => fallback, update: vi.fn(async () => {}) };
  host.host = { appendLine: vi.fn(), showErrorMessage: vi.fn() };
  host.localRepoCatalogEntries = () => [{ cwd: root }];
  host.sessionCwdsForRepo = () => [root]; host.sessionCwd = () => root;
  host.sessionHasLiveOwner = () => false; host.reservedSessionIds = () => []; host.editorSessions = () => [];
  host.connectedProviders = () => ["vibe"]; host.hasProviderConsent = () => true;
  host.locateProvider = () => "vibe-acp"; host.providerRunSignal = () => undefined;
  host.createProviderBackend = () => {
    const backend = new VibeBackend(); const spawn = backend.spawn.bind(backend);
    backend.spawn = o => ({ ...spawn(o), command: process.execPath, args: [path.join(__dirname, "fixtures/fake-vibe-acp.cjs"), root] });
    return backend;
  };
  host.vibeSessionCache = new Map([[projectProviderKey(root), [{ id: sessionId, provider: "vibe", cwd: root, displayName: "Chat" }]]]);
  for (const cache of ["codexSessionCache", "claudeSessionCache", "sessionCache"]) host[cache] = new Map();
  for (const method of ["reportRequester", "disposeSession", "refreshAdapterHistory", "postSessionsList", "sendLocalRepoSessionsPreview", "refreshRemoteRepoPreview", "removeUploadsForSessions", "removePlanReviews", "sendRemoteClient"]) host[method] = vi.fn();
  await host.clearAllSessions(root, "remote", "phone", named);
  expect(received().filter(r => r.method === "session/delete").map(r => r.params.sessionId)).toEqual(named ? [sessionId] : []);
  expect(host.disposeSession.mock.calls.length > 0).toBe(named);
});


it.each(["local", "remote"] as const)("stops and sends one chosen queued contribution through the real host (%s)", async origin => {
  const client = open(); await client.start(); await client.newSession();
  const h = queueDeliveryHost(new VibeBackend(), false);
  h.session.client = client; h.session.activeSessionId = client.sessionId;
  const first = h.sidebar.handleSend("hold", false, h.session, "local");
  await vi.waitFor(() => expect(received().filter(r => r.method === "session/prompt")).toHaveLength(1));
  await h.sidebar.onMessage({ type: "queueSend", text: "first", chips: [] }, "local");
  await h.sidebar.onMessage({ type: "queueSend", text: "selected", chips: [] }, "local");
  await h.sidebar.onMessage({ type: "queueSend", text: "last", chips: [] }, "local");
  expect(h.sidebar.queueSnapshot(h.session).stopAndSend).toBe(true);
  const action = { type: "stopAndSendQueued", queueRevision: queueSnapshotId(h.session.queuedSends), contributionId: queueContributionId(h.session.queuedSends[1]) };
  if (origin === "remote") await h.receive(action); else await h.sidebar.onMessage(action, "local");
  await first;
  await vi.waitFor(() => expect(received().filter(r => r.method === "session/prompt")).toHaveLength(3));
  expect(received().filter(r => r.method === "session/prompt").map(r => r.params.prompt[0].text)).toEqual(["hold", "selected", "first\n\nlast"]);
  expect(received().filter(r => r.method === "session/cancel")).toHaveLength(1);
  expect(h.session.queuedSends).toHaveLength(0);
});


it("keeps Vibe's session and permanent command permission choices in the host card", () => {
  const h = queueDeliveryHost(new VibeBackend());
  h.sidebar.syncHumanWait = vi.fn(); h.sidebar.showDeskAlert = vi.fn(); h.sidebar.pendingTurnDiffCaptures = new WeakSet();
  h.client.respondPermission = vi.fn(() => true);
  h.session.autoApprove = true; // stale host flag must not pre-answer native requests
  h.session.allowedCommandPrograms.add("python");
  const options = [
    { optionId: "allow_once", kind: "allow_once", name: "Allow once" },
    { optionId: "allow_always", kind: "allow_always", name: "Allow for remainder of this session" },
    { optionId: "allow_always_permanent", kind: "allow_always", name: "Always allow" },
    { optionId: "reject_once", kind: "reject_once", name: "Deny" },
  ];
  h.sidebar.handlePermissionRequest(h.session, h.client, { id: 1, sessionId: h.sessionId,
    toolCall: { toolCallId: "c", title: "bash: python test_calc.py", kind: "execute", rawInput: { command: "python test_calc.py" } }, options }, root);
  expect(h.client.respondPermission).not.toHaveBeenCalled();
  expect(h.session.buffer.find(frame => frame.type === "permissionRequest")).toMatchObject({ req: { options } });
});

it("learns user IDs by silent replay and forks or rewinds at a user entry", async () => {
  const client = open(); await client.start(); await client.newSession();
  const user = vi.fn(), assistant = vi.fn(), occupancy = vi.fn();
  client.on("userMessageChunk", user); client.on("messageChunk", assistant); client.on("contextUsage", occupancy);
  await client.prompt("first");
  const first = client.lastVibePromptId;
  expect(first).toBe("user-0");
  await client.prompt("/compact");
  expect(client.lastVibePromptId).toBeUndefined();
  client.on("permissionRequest", req => client.respondPermission(req.id, "allow_once"));
  await client.prompt("edit");
  const edit = client.lastVibePromptId!;
  expect(edit).toBeTruthy();
  expect(user).not.toHaveBeenCalled();
  expect(assistant).toHaveBeenCalledTimes(3);
  expect(occupancy).toHaveBeenCalledTimes(3);
  const fork = await client.forkSession(root, first);
  expect(fork).not.toBe("unsupported");
  expect(received().findLast(r => r.method === "session/fork").params._meta).toEqual({ messageId: first });
  expect(received().findLast(r => r.method === "session/close").params.sessionId).toBe(fork === "unsupported" ? undefined : fork.newSessionId);
  const preview = await client.vibeRewindPreview(edit);
  expect(preview).toEqual([path.join(root, "note.txt")]);
  const result = await client.rewindVibe(edit, true);
  expect(result.messageContent).toBe("edit");
  expect(fs.readFileSync(path.join(root, "note.txt"), "utf8")).toBe("before");
  expect((await client.readVibeReplay()).filter(u => u.sessionUpdate === "user_message_chunk").map(u => u.messageId)).toEqual([first]);
});

it.each(["trust_cwd", "decline"] as const)("sends the offered folder trust decision %s", async decision => {
  const client = open({ env: { ...process.env, FAKE_VIBE_TRUST: "1" } });
  await client.start(); const { sessionId } = await client.newSession();
  expect(client.vibeTrust).toEqual({ files: ["AGENTS.md", ".vibe/config.toml"], trust: "trust_cwd" });
  expect(await client.decideVibeTrust(decision)).toBe(true);
  expect(received().find(r => r.method === "_trust/decision").params).toEqual({ sessionId, cwd: root, decision });
  await client.newSession();
  expect(client.vibeTrust).toBeUndefined();
});

it("gives a worktree the trust its original folder has, and asks for anything more", async () => {
  const env = { ...process.env, FAKE_VIBE_TRUST: "1" };
  const project = path.join(root, "project"), copy = path.join(root, "copy");
  fs.mkdirSync(project); fs.mkdirSync(copy);
  const worktree = (folder = project) => open({ cwd: copy, worktreeOf: { folder, repository: project }, env });
  const calls = () => received().map(m => m.method).filter(m => ["session/new", "_trust/status", "_trust/decision", "session/delete"].includes(m));

  const before = worktree(); await before.start(); await before.newSession();
  expect(before.vibeTrust).toMatchObject({ trust: "trust_cwd" });
  expect(calls()).toEqual(["session/new", "_trust/status"]);

  const original = open({ cwd: project, env }); await original.start(); await original.newSession();
  expect(await original.decideVibeTrust("trust_cwd")).toBe(true);
  // Only the project folder is trusted, so a chat in another folder of the copy asks.
  const elsewhere = worktree(path.join(project, "other")); await elsewhere.start(); await elsewhere.newSession();
  expect(elsewhere.vibeTrust).toBeDefined();

  const after = worktree(); const sessions = vi.fn(); after.on("session", sessions);
  await after.start(); const { sessionId } = await after.newSession();
  expect(after.vibeTrust).toBeUndefined();
  expect(sessions).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => expect(received().some(m => m.method === "session/delete")).toBe(true));
  expect(received().find(m => m.method === "session/delete").params.sessionId).not.toBe(sessionId);
});

it("fails the start when a trusted worktree can't be reopened, instead of running without its instructions", async () => {
  const client = open({ worktreeOf: { folder: root, repository: root } });
  await client.start();
  let opened = 0;
  (client as any).request = async (method: string) => {
    if (method === "session/new" && ++opened === 2) throw new Error("no second chat");
    return method.startsWith("_trust/") ? { trust_status: "trusted" }
      : { sessionId: "first", _meta: { workspace_trust: { status: "untrusted", details: { detectedFiles: ["AGENTS.md"], availableDecisions: ["trust_cwd", "decline"] } } } };
  };
  await expect(client.newSession()).rejects.toThrow("no second chat");
});

it.each([{ when: "before", kept: true }, { when: "after", kept: false }])("a message sent $when Trust decides whether the empty chat is replaced", async ({ when, kept }) => {
  const client = open({ env: { ...process.env, FAKE_VIBE_TRUST: "1" } });
  await client.start(); const { sessionId } = await client.newSession();
  const h = queueDeliveryHost(new VibeBackend(), false);
  Object.assign(h.session, { client, activeSessionId: sessionId, hasHistory: false });
  h.sidebar.modelsForSession = () => []; h.sidebar.discardAdapterEmptySession = vi.fn(async () => false);
  if (when === "before") h.session.sendsInFlight++;
  const trusted = h.sidebar.onMessage({ type: "vibeTrustDecision", sessionId, decision: "trust_cwd" }, "local");
  if (when === "after") h.session.sendsInFlight++;
  await trusted;
  expect(h.sidebar.startSession).toHaveBeenCalledTimes(kept ? 0 : 1);
});

it("keeps a declined folder declined in its worktrees", async () => {
  const client = open({ env: { ...process.env, FAKE_VIBE_TRUST: "1" } });
  await client.start(); const { sessionId } = await client.newSession();
  const h = queueDeliveryHost(new VibeBackend(), false);
  Object.assign(h.session, { client, activeSessionId: sessionId, hasHistory: true, cwd: root });
  h.session.worktree = { path: root, label: "copy", sourceGitRoot: "/work/app" };
  h.sidebar.modelsForSession = () => []; h.sidebar.sessionCwd = (session: Session) => session.cwd;
  await h.sidebar.onMessage({ type: "vibeTrustDecision", sessionId, decision: "decline" }, "local");
  const offered = { vibeTrust: { files: ["AGENTS.md"], trust: "trust_cwd" } };
  const session = (cwd: string, worktree?: Session["worktree"]) => Object.assign(new Session(), { provider: "vibe", cwd, worktree });
  expect(h.sidebar.vibeSessionFields(session("/two", { path: "/two", label: "two", sourceGitRoot: "/work/app" }), offered)).toEqual({ vibeRewind: true });
  expect(h.sidebar.vibeSessionFields(session("/work/app"), offered)).toEqual({ vibeRewind: true });
  expect(h.sidebar.vibeSessionFields(session("/work/other"), offered)).toMatchObject(offered);
});

it("lists Mistral 5 Flash first, which is the model the picker offers before any pin", async () => {
  const client = open(); await client.start(); await client.newSession();
  expect(client.availableModels[0].modelId).toBe(VIBE_DEFAULT_MODEL);
  expect(client.availableModels.length).toBeGreaterThan(3);
});

it("keeps the approval mode the person picked when trusting a folder replaces the empty chat", async () => {
  const client = open({ env: { ...process.env, FAKE_VIBE_TRUST: "1" } });
  await client.start(); const { sessionId } = await client.newSession();
  await client.setMode("agent");
  await client.setReasoningEffort("max");
  const h = queueDeliveryHost(new VibeBackend(), false);
  h.session.client = client; h.session.activeSessionId = sessionId; h.session.hasHistory = false;
  h.sidebar.discardAdapterEmptySession = vi.fn(async () => false);
  await h.sidebar.onMessage({ type: "vibeTrustDecision", sessionId, decision: "trust_cwd" }, "local");
  expect(h.sidebar.startSession.mock.calls.at(-1).at(-1)).toMatchObject({ pinProvider: true, approvalMode: "agent", effort: "max" });
});

it("starts the replacement with a mode picked just after Trust, and keeps a chat the person named", async () => {
  const client = open({ env: { ...process.env, FAKE_VIBE_TRUST: "1" } });
  await client.start(); const { sessionId } = await client.newSession();
  await client.setMode("yolo");
  const h = queueDeliveryHost(new VibeBackend(), false);
  h.session.client = client; h.session.activeSessionId = sessionId; h.session.hasHistory = false;
  h.sidebar.discardAdapterEmptySession = vi.fn(async () => false);
  const order: string[] = [];
  h.sidebar.startSession = vi.fn(async (...args: any[]) => { order.push("start " + args.at(-1).approvalMode); return client; });
  h.sidebar.setMode = vi.fn(async (mode: string) => { order.push("mode " + mode); });
  await Promise.all([
    h.sidebar.onMessage({ type: "vibeTrustDecision", sessionId, decision: "trust_cwd" }, "local"),
    h.sidebar.onMessage({ type: "setMode", modeId: "agent", sessionId }, "local"),
  ]);
  expect(order).toEqual(["start yolo", "mode agent"]);

  const named = open({ env: { ...process.env, FAKE_VIBE_TRUST: "1" }, cwd: fs.mkdtempSync(path.join(root, "named-")) });
  await named.start(); const kept = await named.newSession();
  h.session.client = named; h.session.activeSessionId = kept.sessionId;
  h.values["grok.sessionMeta"] = { [kept.sessionId]: { customName: "Release notes" } };
  h.sidebar.modelsForSession = () => [];
  h.sidebar.startSession = vi.fn();
  await h.sidebar.onMessage({ type: "vibeTrustDecision", sessionId: kept.sessionId, decision: "trust_cwd" }, "local");
  expect(h.sidebar.startSession).not.toHaveBeenCalled();
  expect(h.sidebar.reportRequester.mock.calls.at(-1)[2]).toBe("Vibe will read project instructions in your next chat.");
});

it("gives a continued chat its earlier conversation back when its first prompt is edited", async () => {
  const client = open(); await client.start(); const { sessionId } = await client.newSession();
  const handoff = `${AGY_HANDOFF_MARKER}\nUser: earlier\n${HANDOFF_FOOTER}`;
  await client.prompt(`${handoff}\n\nfirst`);
  const h = queueDeliveryHost(new VibeBackend(), false);
  Object.assign(h.session, { client, activeSessionId: sessionId, userMessageCount: 1 });
  Object.defineProperty(client, "continuation", { value: true });
  h.session.buffer.push({ type: "userMessage", text: "first", vibeMessageId: client.lastVibePromptId } as any);
  Object.assign(h.sidebar, { applyRewindToView: vi.fn(), truncateSessionCardsAfterRewind: vi.fn(), restoreComposerFor: vi.fn(),
    sessionMetaWrites: Promise.resolve() });
  await h.sidebar.handleVibeRewind({ type: "editLastMessage", sessionId, userBubbleIndex: 0, totalUserBubbles: 1, text: "first",
    confirmed: true, keepFiles: true, vibeMessageId: client.lastVibePromptId }, h.session);
  expect(h.sidebar.reportRequester).not.toHaveBeenCalled();
  expect(h.values["grok.sessionMeta"][sessionId].promptHandoff).toBe(handoff);
  expect(h.sidebar.restoreComposerFor.mock.calls[0][2]).toBe("first");
});

it("accepts a form with a typed answer and an exact list, and cancels skipped forms", async () => {
  const client = open(); await client.start(); await client.newSession();
  const questions = vi.fn();
  client.on("questionRequest", req => {
    questions(req);
    client.respondQuestion(req.id, {}, {}, { q0: "Something else", q1: ["A", "B"] });
  });
  await client.prompt("question");
  expect(questions.mock.calls[0][0].questions).toMatchObject([
    { key: "q0", header: "Color preference", question: "Do you prefer red or blue?", options: [{ label: "Red", description: "Choose red." }, { label: "Blue" }] },
    { key: "q1", header: "Toppings", question: "Which toppings?\n\nChoose all you like.", multiSelect: true },
  ]);
  expect(received().find(r => r.result?.action === "accept").result.content).toEqual({ q0: "Something else", q1: ["A", "B"] });
  client.removeAllListeners("questionRequest");
  await client.prompt("question");
  expect(received().some(r => r.result?.action === "cancel")).toBe(true);
});

it("projects only plan usage and exposes the helper's launch marker", async () => {
  const client = open(); await client.start(); await client.newSession();
  const calls = vi.fn(); client.on("toolCallUpdate", calls);
  await client.prompt("helper");
  expect(calls.mock.calls[0][0]).toMatchObject({ _meta: { effect_kind: "subagent", agent: "explore", child_session_id: expect.any(String) } });
  const usage = await client.getSubscriptionUsage();
  expect(usage).toEqual([{ usedPercent: 100, label: "Vibe plan", periodType: "vibe", periodEnd: "2027-01-07T00:00:00.000Z", paygEnabled: true, observedAt: expect.any(String) }]);
  expect(JSON.stringify(usage)).not.toContain("PRIVATE");
});

it("tells Vibe once about the app's tools, inside the envelope that restore hides", async () => {
  const mcpServers = [{ name: "afkpilot", command: process.execPath, args: ["agent-mcp.js"], env: [{ name: "AFKPILOT_MCP_HELPERS", value: "1" }] }];
  const sent = () => received().filter(m => m.method === "session/prompt").map(m => m.params.prompt[0].text as string);
  const client = open({ mcpServers }); await client.start(); await client.newSession();
  await client.prompt("/compact");
  await client.prompt(`Ask me for a key\n\n${CONTEXT_TAG_OPEN}\nAttached file: a.ts\n${CONTEXT_TAG_CLOSE}`);
  await client.prompt("Next");
  const [command, first, next] = sent();
  expect(command).toBe("/compact");
  expect(first).toContain("request_secret");
  expect(first).toContain("start_helper");
  expect(first!.split(CONTEXT_TAG_OPEN)).toHaveLength(2);
  expect(parseAttachmentContext(first)).toEqual({ files: ["a.ts"], body: "Ask me for a key" });
  expect(next).toBe("Next");
  await client.rewindVibe(client.lastVibePromptId!, false);
  await client.prompt("Edited");
  expect(sent().at(-1)).toContain("request_secret");
});

it("leaves the secret tool out of the note when nobody can answer", async () => {
  const client = open({ mcpServers: [{ name: "afkpilot", command: process.execPath, args: [], env: [{ name: "AFKPILOT_MCP_NO_SECRET_ASK", value: "1" }] }] });
  await client.start(); await client.newSession(); await client.prompt("Hello");
  const text = received().find(m => m.method === "session/prompt").params.prompt[0].text;
  expect(text).toContain("send_message");
  expect(text).not.toMatch(/request_secret|start_helper/);
  const plain = open(); await plain.start(); await plain.newSession(); await plain.prompt("Plain");
  expect(received().filter(m => m.method === "session/prompt").at(-1).params.prompt[0].text).toBe("Plain");
});

it("keeps the note out of Vibe's first title", () => {
  const title = "Ask me for a key  <vscode-context note=\"added by the editor, not typed by the user\"> The mcp_afkpilot tool\u2026";
  expect(new VibeBackend().normalizeUpdate({ sessionUpdate: "session_info_update", title }, {}).sessionTitle).toBe("Ask me for a key");
});
