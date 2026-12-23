import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import { AcpClient, type AcpClientOptions, type PermissionRequest } from "../src/acp";
import { VibeBackend, VIBE_DEFAULT_MODEL, locateVibeCli } from "../src/vibe-backend";
import { grokBackend } from "../src/grok-backend";
import { queueDeliveryHost } from "./remote-queue-fixture";
import { supportsStopAndSend } from "../src/acp-backend";
import { queueContributionId, queueSnapshotId } from "../src/queued-send";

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
  await Promise.all(clients.splice(0).map(c => c.dispose()));
  fs.rmSync(root, { force: true, recursive: true });
});

it("runs the actual ACP client, picks Flash, trusts the server's model-dependent thinking, and retains native modes", async () => {
  const client = open();
  const init = vi.fn(); client.on("initialized", init);
  await client.start(); await client.newSession();
  expect(init.mock.calls[0][0].agentCapabilities).toMatchObject({ promptCapabilities: { image: true, audio: false }, mcpCapabilities: { http: true, sse: false } });
  expect(received()[0].params.clientCapabilities).toEqual({ fs: { readTextFile: false, writeTextFile: false }, terminal: false });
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
  expect(second.supportsWholeSessionFork()).toBe(true); expect(second.supportsTurnFork()).toBe(false);
  expect(await second.forkSession(root, "reply")).toBe("unsupported");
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
  expect(locateVibeCli("", { USERPROFILE: env.USERPROFILE }, "win32", "C:\\user", check)).toBe("C:\\user\\.local\\bin\\vibe-acp.exe");
  expect(new VibeBackend().spawn({ cliPath: "C:/with space/vibe-acp.exe", cwd: root, env: {} })).toEqual({ command: "C:/with space/vibe-acp.exe", args: [], env: {}, shell: false });
});

it("rejects session actions from an older linked page, and permits queueing from a Vibe-aware page", async () => {
  const h = queueDeliveryHost(new VibeBackend());
  h.sidebar.sendRemoteClient = vi.fn();
  await h.submit("legacy", "do not send");
  expect(h.sidebar.sendRemoteClient).toHaveBeenCalledWith("viewer", expect.objectContaining({ type: "error", deliveryRefused: true }));
  expect(h.session.queuedSends).toHaveLength(0);
  await h.receive({ type: "setMode", modeId: "yolo" });
  await h.receive({ type: "setModel", provider: "grok", modelId: "grok-build" });
  expect(h.request).not.toHaveBeenCalled();
  expect(h.sidebar.startSession).not.toHaveBeenCalled();
  await h.receive({ type: "remotePreferences", fontScale: 100, readRepliesAloud: false, usesTouch: true, vibeAware: true });
  await h.submit("new", "wait for the turn");
  expect(h.session.queuedSends).toHaveLength(1);
  expect(supportsStopAndSend(h.session.provider)).toBe(true);
  expect(h.sidebar.queueSnapshot(h.session)).toMatchObject({ stopAndSend: true });
});

it("keeps Vibe model and history actions safe when an older page is on another agent", async () => {
  const h = queueDeliveryHost(grokBackend, false);
  h.session.hasHistory = false;
  h.values["grok.providerModelCache"] = { vibe: { models: [{ modelId: VIBE_DEFAULT_MODEL }] } };
  h.sidebar.providerConnectionState = { grok: true, vibe: true };
  h.sidebar.vibeSessionCache = new Map([[root, [{ id: "cold-vibe", provider: "vibe", cwd: root }]]]);
  const operations = ["switchModel", "updateModelPin", "renameSession", "deleteSession", "toggleSessionPin", "clearAllSessions"];
  for (const operation of operations) h.sidebar[operation] = vi.fn();
  h.sidebar.sendRemoteClient = vi.fn();
  const messages = [
    { type: "setModel", provider: "vibe", modelId: VIBE_DEFAULT_MODEL },
    { type: "setModel", provider: "grok", modelId: VIBE_DEFAULT_MODEL },
    { type: "toggleModelPin", provider: "grok", modelId: VIBE_DEFAULT_MODEL, pinned: true },
    { type: "renameSession", id: "cold-vibe", name: "renamed" },
    { type: "deleteSession", id: "cold-vibe" },
    { type: "toggleSessionPin", id: "cold-vibe", pinned: true, cwd: root },
    { type: "clearAllSessions", cwd: root },
  ];
  for (const message of messages) await h.receive(message);
  expect(h.sidebar.sendRemoteClient).toHaveBeenCalledTimes(messages.length);
  for (const operation of operations) expect(h.sidebar[operation]).not.toHaveBeenCalled();
  await h.receive({ type: "setModel", provider: "grok", modelId: "grok-build" });
  expect(h.sidebar.switchModel).toHaveBeenCalledTimes(1);
  await h.receive({ type: "remotePreferences", fontScale: 100, readRepliesAloud: false, usesTouch: true, vibeAware: true });
  await h.receive(messages[0]);
  await h.receive(messages[3]);
  await h.receive(messages[6]);
  expect(h.sidebar.switchModel).toHaveBeenCalledTimes(2);
  expect(h.sidebar.renameSession).toHaveBeenCalledOnce();
  expect(h.sidebar.clearAllSessions).toHaveBeenCalledOnce();
});


it.each(["local", "remote"] as const)("stops and sends one chosen queued contribution through the real host (%s)", async origin => {
  const client = open(); await client.start(); await client.newSession();
  const h = queueDeliveryHost(new VibeBackend(), false);
  h.session.client = client; h.session.activeSessionId = client.sessionId;
  await h.receive({ type: "remotePreferences", fontScale: 100, readRepliesAloud: false, usesTouch: true, vibeAware: true });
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
