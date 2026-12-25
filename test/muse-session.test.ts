import { afterEach, describe, expect, it, vi } from "vitest";
import { MuseSession } from "../adapters/muse/session.mts";
import { museSchemaMethods, readMuseMethods } from "../adapters/muse/capabilities.mts";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { AcpClient } from "../src/acp";
import { MuseBackend } from "../src/muse-backend";
import { MspError } from "@muse-code/sdk";
import { RequestError } from "@agentclientprotocol/sdk";
import { adapterListEntry } from "../src/provider-ui";
import { museSandboxUnavailable } from "../src/mode-prefs";
import museListing from "./fixtures/muse-session-list.json";

// The session tests inject a fake SDK connection; no vendor executable is used.
vi.mock("@muse-code/sdk", async importOriginal => ({
  ...await importOriginal<typeof import("@muse-code/sdk")>(),
  spawnMspConnection: () => { throw new Error("inject the fake spawn"); },
}));
const platformDescriptor = Object.getOwnPropertyDescriptor(process, "platform")!;
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  Object.defineProperty(process, "platform", platformDescriptor);
});

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

const stageMethods = ["turn/steer", "session/compact", "skill/list", "session/fork", "session/leave"];
const compactPrompt = [{ type: "text" as const, text: "/compact" }];

function setup(methods: string[] = [], grantedCapabilities: string[] = []) {
  vi.stubEnv("MUSE_CODE_EXECUTABLE", "/fake/muse");
  let notify!: (notification: any) => void;
  let protocolError!: (error: Error) => void;
  const exited = deferred<{ code: number; signal: null }>();
  const closed = deferred<void>();
  const admission = deferred<any>();
  const command = vi.fn(async (method: string, params?: any) => {
    if (method === "session/start") return { session: { sessionId: "session", modelId: "default-model", approvalMode: { mode: params.approvalMode, source: "startup" } } };
    if (method === "turn/start") return admission.promise;
    return {};
  });
  const description = "Your content, including inter-session messages, may be used for product improvement.";
  const connection = { command, closed: closed.promise, mintCommandId: () => "leave-command",
    request: vi.fn(async () => ({ models: [{ modelId: "default-model", displayLabel: "Default",
      description, contextLimit: 1007997 }] })) };
  const handshake = { exited: exited.promise, onNotification: (fn: typeof notify) => { notify = fn; },
    onProtocolError: (fn: typeof protocolError) => { protocolError = fn; }, onServerRequest: vi.fn(),
    initialize: vi.fn(async () => ({ connection, initializeResult: { serverInfo: { name: "muse", version: "1.3.0" }, grantedCapabilities } })),
    close: vi.fn(async () => exited.promise) };
  const client = { notify: vi.fn(async () => {}), request: vi.fn() };
  const logs: string[] = [], fatal = vi.fn(), spawn = vi.fn((_options: { command: string; args: string[] }) => handshake);
  const session = new MuseSession(client as any, message => logs.push(message), fatal, spawn as any,
    async () => museSchemaMethods({ methods: Object.fromEntries(methods.map(method => [method, {}])) }));
  const event = (method: string, params: any = {}) => notify({ method, params: { sessionId: "session", ...params } });
  const raw = (method: string, params: Record<string, any> = {}) => notify({ method, params });
  return { session, spawn, handshake, client, logs, fatal, event, raw, admission, exited, closed, command, connection, description, protocolError: (e: Error) => protocolError(e) };
}

it("starts a read helper with writes and shell disabled and no workspace trust", async () => {
  const posture = new MuseBackend(undefined, "windows", undefined, "read").spawn({
    cwd: "/scratch", cliPath: "/fake/muse", env: {},
  });
  vi.stubEnv("GROK_MUSE_POSTURE", posture.env.GROK_MUSE_POSTURE);
  const s = setup();
  await s.session.initialize();
  expect(s.spawn.mock.calls[0][0].args).toEqual([
    "serve", "--disable-write", "--disable-shell", "--no-session-log", "--disable-sandbox",
  ]);
});

describe("Muse Auto-review profile", () => {
  const nativeProfile = {
    approvalMode: { mode: "onRequest" },
    permissionState: {
      profileId: ":auto-review", reviewerAuthority: "autoReview", reviewerAttached: true,
      axes: { filesystem: "sandboxed", network: "off" },
    },
  };
  function autoReview(sandboxUnavailable?: "windows" | "cloud") {
    vi.stubEnv("GROK_MUSE_POSTURE", JSON.stringify({ mode: "autoReview", shellSandbox: false, sandboxNetwork: "enabled", sandboxUnavailable }));
    const s = setup(["permissionProfile/list"]);
    s.connection.request.mockResolvedValueOnce({ profiles: [
      { profileId: ":auto-review", available: true, reviewerAuthority: "autoReview" },
    ] } as any);
    return s;
  }
  it("chooses the native profile at session/start and locks the acknowledged mode", async () => {
    const s = autoReview();
    await s.session.initialize();
    expect(s.session.capabilities().autoReview).toBe(true);
    expect(s.spawn.mock.calls[0][0].args).toEqual(["serve", "--trust-workspace"]);
    s.command.mockResolvedValueOnce({ session: { sessionId: "session", ...nativeProfile } });
    const result = await s.session.newSession("/workspace", []);
    expect(s.command).toHaveBeenCalledWith("session/start", { workspaceRoot: "/workspace", permissionProfile: ":auto-review" });
    expect(result.modes).toEqual({ currentModeId: "autoReview", availableModes: [{ id: "autoReview", name: "Auto-review" }] });
    await expect(s.session.setMode("session", "autoReview")).resolves.toMatchObject({ _meta: { modes: result.modes } });
    for (const mode of ["agent", "onRequest", "yolo", "denyUnmatched"]) {
      await expect(s.session.setMode("session", mode)).rejects.toThrow("Start a new chat");
    }
    expect(s.command).toHaveBeenCalledTimes(1);
  });
  it("restores Auto-review only when the saved choice and live native state agree", async () => {
    const s = autoReview();
    await s.session.initialize();
    s.command.mockResolvedValueOnce({ session: { sessionId: "session", workspaceRoot: "/workspace", ...nativeProfile },
      history: { mode: "inline", items: [] } });
    await expect(s.session.loadSession("session", "/workspace", [])).resolves.toMatchObject({ modes: { currentModeId: "autoReview" } });
    expect(s.command).toHaveBeenCalledWith("session/resume", { sessionId: "session", history: "inline" });

    const changed = autoReview();
    await changed.session.initialize();
    changed.command.mockResolvedValueOnce({ session: { sessionId: "session", workspaceRoot: "/workspace", approvalMode: { mode: "onRequest" } } });
    await expect(changed.session.loadSession("session", "/workspace", [])).rejects.toThrow("did not restore");
    expect(changed.fatal).toHaveBeenCalled();
  });
  const unsandboxedProfile = {
    ...nativeProfile,
    permissionState: { ...nativeProfile.permissionState, axes: { filesystem: "unrestricted", network: "enabled" } },
  };
  it.each(["cloud", "windows"] as const)("starts and restores locked Auto-review on %s with the sandbox disabled", async host => {
    const fresh = autoReview(host);
    await fresh.session.initialize();
    expect(fresh.session.capabilities().autoReview).toBe(true);
    expect(fresh.spawn.mock.calls[0][0].args).toEqual(["serve", "--disable-sandbox", "--trust-workspace"]);
    expect(fresh.connection.request).toHaveBeenCalledWith("permissionProfile/list", {});
    fresh.command.mockResolvedValueOnce({ session: { sessionId: "session", ...unsandboxedProfile } });
    await expect(fresh.session.newSession("/workspace", [])).resolves.toMatchObject({ modes: { currentModeId: "autoReview" } });
    expect(fresh.command).toHaveBeenCalledWith("session/start", { workspaceRoot: "/workspace", permissionProfile: ":auto-review" });
    await expect(fresh.session.setMode("session", "agent")).rejects.toThrow("Start a new chat");

    const reopened = autoReview(host);
    await reopened.session.initialize();
    reopened.command.mockResolvedValueOnce({ session: { sessionId: "session", workspaceRoot: "/workspace", ...unsandboxedProfile },
      history: { mode: "inline", items: [] } });
    await expect(reopened.session.loadSession("session", "/workspace", [])).resolves.toMatchObject({ modes: { currentModeId: "autoReview" } });
    expect(reopened.connection.request).not.toHaveBeenCalledWith("session/read", { sessionId: "session" });
    expect(reopened.command).toHaveBeenCalledWith("session/resume", { sessionId: "session", history: "inline" });
  });
  it("still requires a confirmed profile and attached reviewer on cloud", async () => {
    const fresh = autoReview("cloud");
    await fresh.session.initialize();
    fresh.command.mockResolvedValueOnce({ session: { sessionId: "session", ...unsandboxedProfile,
      permissionState: { ...unsandboxedProfile.permissionState, reviewerAttached: false } } });
    await expect(fresh.session.newSession("/workspace", [])).rejects.toThrow("did not confirm");
    expect(fresh.fatal).toHaveBeenCalled();

    const changed = autoReview("cloud");
    await changed.session.initialize();
    changed.command.mockResolvedValueOnce({ session: { sessionId: "session", workspaceRoot: "/workspace",
      approvalMode: { mode: "onRequest" } }, pendingRequests: [{ kind: "approval" }] });
    await expect(changed.session.loadSession("session", "/workspace", [])).rejects.toThrow("did not restore");
    expect(changed.connection.request).not.toHaveBeenCalledWith("approval/listPending", { sessionId: "session" });
    expect(changed.client.notify).not.toHaveBeenCalled();
  });
  it("falls back to the legacy start when the profile API is absent and refuses a live selection", async () => {
    vi.stubEnv("GROK_MUSE_POSTURE", JSON.stringify({ mode: "autoReview" }));
    const s = setup();
    await s.session.initialize();
    expect(s.session.capabilities().autoReview).toBe(false);
    await expect(s.session.newSession("/workspace", [])).resolves.toMatchObject({ modes: { currentModeId: "agent" } });
    await expect(s.session.setMode("session", "autoReview")).rejects.toThrow("Start a new chat");
    expect(s.command).toHaveBeenCalledTimes(1);
  });
  it.each([["windows", "yolo", "allowAll"], ["cloud", "agent", "promptUnmatched"]] as const)(
    "starts the %s fallback when the profile API is absent", async (sandboxUnavailable, autoReviewFallback, approvalMode) => {
      vi.stubEnv("GROK_MUSE_POSTURE", JSON.stringify({ mode: "autoReview", sandboxUnavailable, autoReviewFallback }));
      const s = setup();
      await s.session.initialize();
      expect(s.session.capabilities().autoReview).toBe(false);
      await expect(s.session.newSession("/workspace", [])).resolves.toMatchObject({ modes: { currentModeId: autoReviewFallback } });
      expect(s.command.mock.calls).toEqual([["session/start", { workspaceRoot: "/workspace", approvalMode }]]);
    });
  it.each([undefined, "windows", "cloud"] as const)("reports a refused reviewer without publishing a session on %s", async host => {
    const s = autoReview(host);
    await s.session.initialize();
    s.command.mockRejectedValueOnce(new MspError({ code: -32030, message: "reviewer unavailable",
      data: { kind: "commandRejected", reason: "permission_profile_reviewer_unavailable" } }));
    await expect(s.session.newSession("/workspace", [])).rejects.toThrow("Muse's automated reviewer is unavailable");
    expect(s.client.notify).not.toHaveBeenCalled();
    expect(s.command).toHaveBeenCalledTimes(1);
  });
});

async function ready(methods: string[] = []) {
  const s = setup(methods);
  await s.session.initialize();
  const result = await s.session.newSession("/workspace", []);
  return { ...s, result };
}

describe("Muse session connectors", () => {
  const servers = [
    { name: "github", command: "npx", args: ["proxy"], env: [{ name: "AUTH_HEADER", value: "Bearer dummy" }] },
    { name: "afkpilot", command: "node", args: ["agent-mcp.js"], env: [{ name: "AFKPILOT_MCP_TOKEN_FILE", value: "/test/token" }] },
  ];
  const config = { mcpServers: {
    github: { transport: "stdio", mode: "optional", command: "npx", args: ["proxy"], env: { AUTH_HEADER: "Bearer dummy" } },
    afkpilot: { transport: "stdio", mode: "optional", command: "node", args: ["agent-mcp.js"], env: { AFKPILOT_MCP_TOKEN_FILE: "/test/token" } },
  } };

  it.each([[undefined, true], [true, true], [true, false], [false, true], [false, false]] as const)(
    "starts and reopens with trust=%s and the sessionMcp grant=%s", async (trusted, granted) => {
    vi.stubEnv("GROK_MUSE_POSTURE", JSON.stringify({ mode: "agent", trustWorkspaces: trusted }));
    const make = () => setup([], granted ? ["sessionMcp"] : []);
    const fresh = make();
    await fresh.session.initialize();
    expect(fresh.spawn.mock.calls[0][0].args).toEqual(trusted !== false ? ["serve", "--trust-workspace"] : ["serve"]);
    expect(fresh.handshake.initialize).toHaveBeenCalledWith(expect.objectContaining({
      capabilities: { requestedCapabilities: ["sessionMcp"], experimentalApi: false, userInputDialogs: false },
    }));
    await expect(fresh.session.newSession("/workspace", servers)).resolves.toMatchObject({ sessionId: "session" });
    expect(fresh.command).toHaveBeenCalledWith("session/start", {
      workspaceRoot: "/workspace", approvalMode: "promptUnmatched", ...(trusted !== false && granted ? { config } : {}),
    });

    const reopened = make();
    await reopened.session.initialize();
    reopened.command.mockResolvedValueOnce({ session: { sessionId: "session", workspaceRoot: "/workspace",
      approvalMode: { mode: "promptUnmatched" } }, history: { mode: "inline", items: [] } });
    await reopened.session.loadSession("session", "/workspace", servers);
    expect(reopened.command).toHaveBeenCalledWith("session/resume", {
      sessionId: "session", history: "inline", ...(trusted !== false && granted ? { config } : {}),
    });
  });

  it.each([
    [true, true, true, true],
    [true, true, false, false],
    [true, false, true, false],
    [false, true, true, false],
  ])("advertises messaging only with trust=%s, session MCP=%s and the AFK server=%s", async (trusted, granted, afkServer, expected) => {
    vi.stubEnv("GROK_MUSE_POSTURE", JSON.stringify({ mode: "agent", trustWorkspaces: trusted }));
    const selected = afkServer ? servers : [servers[0]];
    const metadata = (result: { _meta?: { museAgentMessaging?: true } }) => result._meta?.museAgentMessaging;
    const fresh = setup([], granted ? ["sessionMcp"] : []);
    await fresh.session.initialize();
    expect(metadata(await fresh.session.newSession("/workspace", selected))).toBe(expected ? true : undefined);

    const reopened = setup([], granted ? ["sessionMcp"] : []);
    await reopened.session.initialize();
    reopened.command.mockResolvedValueOnce({ session: { sessionId: "session", workspaceRoot: "/workspace",
      approvalMode: { mode: "promptUnmatched" } }, history: { mode: "inline", items: [] } });
    expect(metadata(await reopened.session.loadSession("session", "/workspace", selected))).toBe(expected ? true : undefined);
  });
});

describe("Muse delegated work control", () => {
  it.each(["resultReady", "subagentResult"] as const)("settles a native card on %s and removes Stop", async signal => {
    const { session, command, event, client } = await ready(["subagent/stop"]);
    const card = { kind: "subagent", itemId: "card", subagentId: "worker", revision: 1, status: "inProgress" };
    event("item/started", { item: card });
    if (signal === "resultReady") {
      event("item/updated", { item: { ...card, revision: 2, controlStatus: "resultReady", result: { text: "ok" } } });
    } else {
      event("item/completed", { item: { kind: "subagentResult", itemId: "result", subagentId: "worker",
        revision: 1, status: "completed", resultStatus: "completed", text: "ok" } });
    }
    await expect(session.stopDelegatedWork("session", "subagent", "muse-subagent:card")).resolves.toEqual({ stopped: false });
    await vi.waitFor(() => {
      const updates = client.notify.mock.calls.map(([, params]: any) => params.update);
      expect(updates).toMatchObject([
        { status: "in_progress", _meta: { "muse/canStop": true } },
        { status: "completed", rawOutput: { output: "ok" }, _meta: { "muse/canStop": false } },
      ]);
    });
    expect(command).not.toHaveBeenCalledWith("subagent/stop", expect.anything());
  });

  it.each(["workflow", "subagent"] as const)("resolves a live %s in the owning session without touching the admitted turn", async kind => {
    const method = kind === "workflow" ? "workflow/cancel" : "subagent/stop";
    const { session, command, event, client, admission } = await ready([method]);
    const item = { itemId: "item", kind, revision: 1, status: "inProgress",
      ...(kind === "workflow" ? { workflowRunId: "native-run" } : { subagentId: "native-agent" }) };
    const id = kind === "workflow" ? "native-run" : "muse-subagent:item";
    const otherItem = { ...item, itemId: "sibling", workflowRunId: "other-run", subagentId: "other-agent" };
    const terminal = { ...item, revision: 2, status: "cancelled" };
    const prompt = session.prompt("session", [{ type: "text", text: "Keep the parent working" }]);
    admission.resolve({ status: "accepted", disposition: "started", turnId: "parent-turn" });
    event("turn/started", { turnId: "parent-turn" });
    event("item/started", { item, sessionId: "foreign" });
    expect(await session.stopDelegatedWork("session", kind, id)).toEqual({ stopped: false });
    event("item/started", { item });
    event("item/started", { item: otherItem });
    await expect(session.stopDelegatedWork("foreign", kind, id)).rejects.toThrow("Unknown Muse session");
    expect(await session.stopDelegatedWork("session", kind, "missing")).toEqual({ stopped: false });
    command.mockResolvedValueOnce({ status: "accepted" });
    expect(await session.stopDelegatedWork("session", kind, id)).toEqual({ stopped: true });
    event("item/completed", { item: terminal });
    event("item/updated", { item });
    event("item/updated", { item: { ...item, revision: 3 } });
    expect(await session.stopDelegatedWork("session", kind, id)).toEqual({ stopped: false });
    const sent = command.mock.calls.filter(([name]) => name !== "session/start");
    expect(sent.map(([name]) => name)).toEqual(["turn/start", method]);
    expect(sent[1][1]).toEqual({ sessionId: "session",
      ...(kind === "workflow" ? { workflowRunId: "native-run" } : { subagentId: "native-agent" }) });
    event("turn/completed", { turnId: "parent-turn", terminal: "completed" });
    await expect(prompt).resolves.toMatchObject({ stopReason: "end_turn" });
    const updates = client.notify.mock.calls.map(([, params]: any) => params.update);
    if (kind === "workflow") {
      expect(updates.filter(update => update?._meta?.["muse/workflow"]?.run_id === id).map(update => update._meta["muse/workflow"]))
        .toMatchObject([{ status: "running", stopAvailable: true, controlsAvailable: false }, { status: "cancelled", controlsAvailable: false }]);
    } else {
      expect(updates.filter(update => update?.toolCallId === id)).toMatchObject([
        { sessionUpdate: "tool_call", status: "in_progress", _meta: { "muse/canStop": true } },
        { sessionUpdate: "tool_call_update", _meta: { "muse/cancelled": true, "muse/canStop": false } },
      ]);
    }
  });

  // Observed live (Muse 1.4.24): subagent/stop on a workflow's agent cancelled the
  // whole run, and after a stop the agent's own item can stay inProgress while only
  // its run reports "cancelled".
  it("stops a workflow's agents only with their run, and settles their cards when it ends", async () => {
    const { session, command, event, client } = await ready(["workflow/cancel", "subagent/stop"]);
    const agent = { itemId: "agent", kind: "subagent", subagentId: "native-agent", workflowRunId: "run",
      status: "inProgress", revision: 1 };
    const run = { itemId: "run-item", kind: "workflow", workflowRunId: "run", status: "inProgress", revision: 1 };
    const sibling = { ...agent, itemId: "sibling", subagentId: "other-agent", workflowRunId: "other-run" };
    const spawned = { itemId: "spawned", kind: "subagent", subagentId: "spawned-agent", status: "inProgress", revision: 1 };
    event("item/started", { item: run });
    event("item/started", { item: agent });
    event("item/started", { item: sibling });
    event("item/started", { item: spawned });
    expect(await session.stopDelegatedWork("session", "subagent", "muse-subagent:agent")).toEqual({ stopped: false });
    command.mockResolvedValueOnce({ status: "accepted" });
    expect(await session.stopDelegatedWork("session", "workflow", "run")).toEqual({ stopped: true });
    event("item/updated", { item: { ...agent, revision: 2 } });
    event("item/completed", { item: { ...run, revision: 2, status: "cancelled" } });
    // A late inProgress revision of the agent changes nothing.
    event("item/updated", { item: { ...agent, revision: 3 } });
    // A replayed agent whose run already ended opens settled.
    event("item/started", { item: { ...agent, itemId: "late", subagentId: "late-agent", revision: 1 } });
    await new Promise(resolve => setImmediate(resolve)); // Updates reach the client in order, asynchronously.
    const updates = client.notify.mock.calls.map(([, params]: any) => params.update);
    const card = (id: string) => updates.filter(update => update?.toolCallId === id);
    expect(card("muse-subagent:agent").map(update => [update.status, update._meta["muse/cancelled"], update._meta["muse/canStop"]]))
      .toEqual([["in_progress", false, false], ["in_progress", false, false], ["completed", true, false]]);
    expect(card("muse-subagent:sibling")).toMatchObject([{ status: "in_progress", _meta: { "muse/canStop": false } }]);
    expect(card("muse-subagent:spawned")).toMatchObject([{ status: "in_progress", _meta: { "muse/canStop": true } }]);
    expect(card("muse-subagent:late")).toMatchObject([{ sessionUpdate: "tool_call", status: "completed",
      _meta: { "muse/cancelled": true, "muse/canStop": false } }]);
    expect(command.mock.calls.map(([name]) => name).filter(name => name !== "session/start")).toEqual(["workflow/cancel"]);
  });

  it("does not advertise stop for methods absent from the installed method index", async () => {
    const { session, event, command } = await ready();
    event("item/started", { item: { itemId: "item", kind: "workflow", workflowRunId: "run", status: "inProgress", revision: 1 } });
    event("item/started", { item: { itemId: "agent", kind: "subagent", subagentId: "child", status: "inProgress", revision: 1 } });
    expect(await session.stopDelegatedWork("session", "workflow", "run")).toEqual({ stopped: false });
    expect(await session.stopDelegatedWork("session", "subagent", "muse-subagent:agent")).toEqual({ stopped: false });
    expect(command.mock.calls.map(([name]) => name)).toEqual(["session/start"]);
  });

  it("replays terminal cards without a live stop target", async () => {
    const { session, command, client } = setup(["workflow/cancel", "subagent/stop"]);
    await session.initialize();
    command.mockResolvedValueOnce({ session: { sessionId: "session", workspaceRoot: "/workspace" },
      history: { mode: "inline", items: [
        { kind: "workflow", itemId: "run-item", workflowRunId: "native-run", status: "cancelled", revision: 2 },
        { kind: "subagent", itemId: "child-item", subagentId: "native-child", status: "cancelled", revision: 2 },
      ] } } as any);
    await session.loadSession("session", "/workspace", []);
    const updates = client.notify.mock.calls.map(([, params]: any) => params.update);
    expect(updates.find(update => update?._meta?.["muse/workflow"])?.["_meta"]["muse/workflow"])
      .toMatchObject({ status: "cancelled", controlsAvailable: false });
    expect(updates.find(update => update?.toolCallId === "muse-subagent:child-item")?._meta)
      .toMatchObject({ "muse/cancelled": true, "muse/canStop": false });
    expect(await session.stopDelegatedWork("session", "workflow", "native-run")).toEqual({ stopped: false });
    expect(await session.stopDelegatedWork("session", "subagent", "muse-subagent:child-item")).toEqual({ stopped: false });
    expect(command.mock.calls.map(([name]) => name)).toEqual(["session/resume"]);
  });
});

describe("Muse child activity", () => {
  const methods = ["view/subscribe", "view/unsubscribe", "view/page"];
  const card = { kind: "subagent", itemId: "card", subagentId: "worker", revision: 1, status: "inProgress" };
  const answer = (itemId: string, text: string, revision = 2) =>
    ({ kind: "agentMessage", itemId, revision, status: "completed", text });
  const durable = (sessionId: string, viewCursor: string, item: Record<string, unknown>) =>
    ({ method: "item/completed", params: { sessionId, viewCursor, sourceRange: {}, item } });

  it("fills a late child, streams its activity, and reads its final output before dropping the lane subscription", async () => {
    const s = await ready([...methods, "skill/list", "session/compact"]);
    const head = deferred<any>();
    const child = { sessionId: "child" };
    const tool = { kind: "toolCall", itemId: "tool", callId: "child-tool", tool: "bash", revision: 1, status: "inProgress" };
    s.connection.request.mockImplementation(async (method?: string, params?: any) => {
      if (method === "view/subscribe") return { viewCursor: "head" } as any;
      if (method === "view/unsubscribe") return {} as any;
      if (method === "view/page" && !params.cursor) return head.promise;
      if (method === "view/page" && params.cursor === "live-tool") {
        return { events: [durable("child", "end", answer("final", "Finished."))], nextCursor: null } as any;
      }
      throw new Error(`Unexpected request ${method}`);
    });
    s.connection.request.mockClear();
    const prompt = s.session.prompt("session", [{ type: "text", text: "Check the files" }]);
    const parentFinished = vi.fn();
    void prompt.then(parentFinished);
    s.admission.resolve({ status: "accepted", disposition: "started", turnId: "parent-turn" });
    s.event("item/started", { item: card });
    expect(s.connection.request).not.toHaveBeenCalledWith("view/subscribe", expect.anything());
    const linked = { ...card, childSessionId: "child", revision: 2 };
    s.event("item/updated", { item: linked });
    await vi.waitFor(() => expect(s.connection.request).toHaveBeenCalledWith("view/page", {
      sessionId: "child", direction: "forward", limit: 1000,
    }));
    const before = durable("child", "head", answer("prior", "Before subscription."));
    s.raw("item/completed", durable("child", "prompt", { kind: "userMessage", itemId: "child-prompt",
      revision: 1, status: "completed", text: "Role: assistant\nObjective: Check the files" }).params);
    s.raw("item/delta", { ...child, itemId: "in-flight", delta: " the rest." });
    s.raw("item/completed", durable("child", "committed", answer("in-flight", "Here is the rest.")).params);
    s.raw("item/started", { ...child, item: { ...answer("stream", "", 1), status: "inProgress" } });
    s.raw("item/delta", { ...child, itemId: "stream", delta: "Live text." });
    // The page can include post-subscribe events. The live feed owns that suffix.
    head.resolve({ events: [before, durable("child", "committed", answer("in-flight", "Here is the rest."))], nextCursor: null });
    const updates = () => s.client.notify.mock.calls.map(([, params]: any) => params.update);
    const activity = () => updates().filter(u => u?._meta?.["muse/childCardId"] === "muse-subagent:card");
    const text = () => activity().filter(u => u.sessionUpdate === "agent_message_chunk").map(u => u.content.text);
    await vi.waitFor(() => expect(text()).toEqual(["Before subscription.", "Here is the rest.", "Live text."]));

    s.raw("item/completed", durable("child", "live-text", answer("stream", "Live text.")).params);
    s.raw("item/started", { ...child, item: tool });
    s.raw("item/completed", durable("child", "live-tool", { ...tool, revision: 2, status: "completed",
      visibleOutput: "example.txt" }).params);
    s.raw("turn/started", { ...child, turnId: "parent-turn" });
    s.raw("turn/completed", { ...child, turnId: "parent-turn", terminal: "completed" });
    s.raw("session/tokenUsage", { ...child, inputTokens: 9999 });
    s.raw("session/contextUsage", { ...child, usedTokens: 9999, windowTokens: 10000 });
    s.raw("usage/changed", { ...child, usage: {} });
    s.raw("approval/requested", child);
    s.raw("session/approvalModeChanged", { ...child, mode: "allowAll" });
    s.raw("item/completed", { ...child, item: { kind: "compaction", itemId: "compact", revision: 1,
      trigger: "auto", outcome: "compacted", tokensBefore: 9999, tokensAfter: 100 } });
    s.raw("skill/changed", child);
    const serverRequest = s.handshake.onServerRequest.mock.calls[0][0] as any;
    await expect(serverRequest({ method: "approval/request", params: child })).resolves.toEqual({});
    await vi.waitFor(() => expect(activity().some(u => u.toolCallId === "child-tool" && u.status === "completed")).toBe(true));
    expect(parentFinished).not.toHaveBeenCalled();
    expect(s.client.request).not.toHaveBeenCalled();
    expect(s.fatal).not.toHaveBeenCalled();
    expect(s.connection.request.mock.calls.map(([method]: any) => method)).toEqual(["view/subscribe", "view/page"]);
    expect(text()).toEqual(["Before subscription.", "Here is the rest.", "Live text."]);
    expect(activity().some(u => u.sessionUpdate === "user_message_chunk")).toBe(false);
    expect(updates().filter(u => u && u.sessionUpdate !== "available_commands_update" && !u._meta?.["muse/childCardId"]))
      .toMatchObject([{ toolCallId: "muse-subagent:card" }, { toolCallId: "muse-subagent:card" }]);
    expect(s.client.notify.mock.calls.every(([method, params]: any) =>
      method === "session/update" && params.sessionId === "session")).toBe(true);

    s.event("item/updated", { item: { ...linked, revision: 3, controlStatus: "resultReady", result: { text: "Done" } } });
    await vi.waitFor(() => expect(text().at(-1)).toBe("Finished."));
    expect(s.connection.request.mock.calls.slice(2)).toEqual([
      ["view/unsubscribe", child], ["view/page", { ...child, direction: "forward", limit: 1000, cursor: "live-tool" }],
    ]);
    s.event("item/updated", { item: { ...linked, revision: 4, controlStatus: "resultReady", result: { text: "Done" } } });
    s.raw("item/completed", durable("child", "after", answer("late", "Ignored after detach.")).params);
    s.event("turn/completed", { turnId: "parent-turn", terminal: "completed" });
    await expect(prompt).resolves.toMatchObject({ stopReason: "end_turn" });
    expect(text()).toEqual(["Before subscription.", "Here is the rest.", "Live text.", "Finished."]);
    expect(s.connection.request.mock.calls.map(([method]: any) => method).filter((method: string) => method === "view/subscribe"))
      .toHaveLength(1);
  });

  it("keeps concurrent workflow lanes distinct and detaches a pending subscription on close", async () => {
    const s = await ready(methods);
    const pending = deferred<any>();
    s.connection.request.mockImplementation(async (method?: string, params?: any) => {
      if (method === "view/subscribe") return params.sessionId === "two" ? pending.promise : { viewCursor: "" } as any;
      return { events: [], nextCursor: null } as any;
    });
    for (const id of ["one", "two"]) {
      s.event("item/started", { item: { ...card, itemId: id, subagentId: id, workflowRunId: "run", childSessionId: id } });
      s.raw("item/completed", durable(id, "same-cursor", answer("same-item", id)).params);
    }
    pending.resolve({ viewCursor: "" });
    await vi.waitFor(() => expect(s.client.notify.mock.calls.map(([, params]: any) => params.update)
      .filter(update => update?.sessionUpdate === "agent_message_chunk")).toMatchObject([
      { content: { text: "one" }, _meta: { "muse/childCardId": "muse-subagent:one" } },
      { content: { text: "two" }, _meta: { "muse/childCardId": "muse-subagent:two" } },
    ]));
    const inFlight = deferred<any>();
    s.connection.request.mockReturnValueOnce(inFlight.promise);
    s.event("item/started", { item: { ...card, itemId: "three", subagentId: "three", workflowRunId: "run", childSessionId: "three" } });
    s.exited.resolve({ code: 0, signal: null });
    await s.session.close();
    inFlight.resolve({ viewCursor: "head" });
    await new Promise(resolve => setImmediate(resolve));
    expect(s.connection.request.mock.calls).toMatchObject([
      ["model/list", {}],
      ["view/subscribe", { sessionId: "one" }], ["view/subscribe", { sessionId: "two" }],
      ["view/subscribe", { sessionId: "three" }],
      ["view/unsubscribe", { sessionId: "one" }], ["view/unsubscribe", { sessionId: "two" }],
      ["view/unsubscribe", { sessionId: "three" }],
    ]);
  });

  it("replays durable child activity through the host before session/load resolves", async () => {
    const s = setup(methods);
    await s.session.initialize();
    s.command.mockResolvedValueOnce({ session: { sessionId: "session", workspaceRoot: "/work/demo" },
      history: { mode: "inline", items: [
        { kind: "agentMessage", itemId: "parent", status: "completed", revision: 2, text: "Parent reply." },
        { ...card, workflowRunId: "run", childSessionId: "child" },
        { kind: "workflow", itemId: "run", workflowRunId: "run", revision: 2, status: "completed" },
      ] } } as any);
    s.connection.request.mockImplementation(async (method?: string, params?: any) => {
      if (method === "model/list") return { models: [{ modelId: "model" }] } as any;
      expect(method).toBe("view/page");
      expect(params.sessionId).toBe("child");
      return (params.cursor === "first"
        ? { events: [durable("child", "last", { kind: "toolCall", itemId: "tool", revision: 2,
          status: "completed", tool: "bash", args: '{"command":"ls"}', visibleOutput: "demo.txt" })], nextCursor: null }
        : { events: [durable("child", "first", answer("reply", "Child reply."))], nextCursor: "first" }) as any;
    });
    const host = new AcpClient({ cliPath: "/unused", cwd: "/work/demo", backend: new MuseBackend(), log: () => {} });
    const transcript: any[] = [];
    const lane: any[] = [];
    host.on("messageChunk", text => transcript.push(text));
    host.on("toolCall", call => transcript.push(call));
    host.on("childStream", activity => {
      expect((host as any).loadingSessionId).toBe("session");
      expect(transcript[1].child_session_id).toBe(activity.childSessionId);
      lane.push(activity);
    });
    s.client.notify.mockImplementation(async (...[method, params]: any[]) => {
      (host as any).onLine(JSON.stringify({ jsonrpc: "2.0", method, params }));
    });
    vi.spyOn(host as any, "request").mockImplementation(async (method: string, p: any) => {
      if (method === "session/load") return s.session.loadSession(p.sessionId, p.cwd, p.mcpServers);
      throw new Error(`Unexpected request ${method}`);
    });
    await host.loadSession("session");
    expect(transcript).toMatchObject(["Parent reply.", { toolCallId: "muse-subagent:card",
      child_session_id: "muse-subagent:card", kind: "subagent", stopAvailable: false }]);
    expect(lane).toMatchObject([
      { route: { event: "messageChunk", text: "Child reply." } },
      { route: { event: "toolCall", payload: { title: "bash", status: "completed", rawOutput: { output: "demo.txt" } } } },
      { route: { event: "toolCallUpdate", payload: { toolCallId: "tool" } } },
    ]);
    expect(s.connection.request.mock.calls.map(([method]: any) => method)).toEqual(["view/page", "view/page", "model/list"]);
  });

  it("keeps the card and skips activity when view/subscribe is absent", async () => {
    const s = setup(["view/page", "view/unsubscribe"]);
    await s.session.initialize();
    s.command.mockResolvedValueOnce({ session: { sessionId: "session", workspaceRoot: "/work/demo" },
      history: { mode: "inline", items: [{ ...card, childSessionId: "child", status: "completed" }] } } as any);
    await s.session.loadSession("session", "/work/demo", []);
    s.raw("item/completed", durable("child", "head", answer("reply", "Child reply.")).params);
    expect(s.connection.request.mock.calls).toEqual([["model/list", {}]]);
    expect(s.client.notify.mock.calls.map(([, params]: any) => params.update)).toMatchObject([
      { toolCallId: "muse-subagent:card", status: "completed" },
    ]);
  });
});

describe("Muse native steering, compaction, skills and forks", () => {
  it("passes compaction ratios to the MSP process and forwards a successful automatic boundary", async () => {
    vi.stubEnv("GROK_MUSE_POSTURE", JSON.stringify({ compact: { soft: 0.28, hard: 0.29 } }));
    const s = await ready();
    const args = s.spawn.mock.calls[0][0].args;
    const at = args.indexOf("-c");
    expect(at).toBeGreaterThan(-1);
    // Muse 1.4.25 names the setting without a `settings.` prefix and refuses an unknown key at startup (exit 2,
    // measured 2026-11-21: "-c settings.context_compaction.soft_threshold: refusing run: unknown key").
    expect(args.slice(at, at + 4)).toEqual([
      "-c", "context_compaction.soft_threshold=0.28",
      "-c", "context_compaction.hard_threshold=0.29",
    ]);
    s.event("item/completed", { item: {
      kind: "compaction", itemId: "boundary", trigger: "auto", outcome: "compacted", tokensBefore: 304_000, tokensAfter: 38_000,
    } });
    await vi.waitFor(() => expect(s.client.notify).toHaveBeenCalledWith("session/update", {
      sessionId: "session",
      update: { sessionUpdate: "session_info_update", _meta: { "muse/autoCompact": { id: "boundary", before: 304_000, after: 38_000 } } },
    }));
  });

  // The official installer's target is %LOCALAPPDATA%\Programs\muse\muse.cmd, so
  // a user name with a space puts one in the shim path and in %TEMP% alike.
  it("gives Muse its full 20 seconds after a slow lookup", async () => {
    vi.useFakeTimers();
    try {
      const h = setup();
      (h.session as any).probeMethods = () => new Promise(resolve => setTimeout(() => resolve(new Set(["turn/steer"])), 11_000));
      const connected = await h.handshake.initialize();
      h.handshake.initialize.mockImplementation(() => new Promise(resolve => setTimeout(() => resolve(connected), 15_000)));
      const started = h.session.initialize();
      await vi.advanceTimersByTimeAsync(26_500);
      await started;
      expect(h.fatal).not.toHaveBeenCalled();
      expect(h.session.capabilities().steer).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it.runIf(process.platform === "win32")("waits for a slow export instead of calling steering and Compact missing", async () => {
    const root = mkdtempSync(join(tmpdir(), "afk-muse-slow-"));
    try {
      const shim = join(root, "muse.cmd");
      writeFileSync(shim, `@echo off\r\nping -n 8 127.0.0.1 >nul\r\n>"%~4\\msp.schema.json" echo {"methods":{"turn/steer":{}}}\r\n`);
      expect([...await readMuseMethods(shim)]).toEqual(["turn/steer"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 20_000);

  it.runIf(process.platform === "win32")("reads the method list when the shim and the temp folder both contain a space", async () => {
    const root = mkdtempSync(join(tmpdir(), "afk muse "));
    try {
      const shim = join(root, "Programs muse", "muse.cmd");
      const temp = join(root, "Local Temp");
      for (const dir of [dirname(shim), temp]) mkdirSync(dir, { recursive: true });
      writeFileSync(shim, `@echo off\r\nif not "%3"=="--out" exit /b 2\r\n>"%~4\\msp.schema.json" echo {"methods":{"turn/steer":{},"skill/list":{}}}\r\n`);
      vi.stubEnv("TEMP", temp);
      vi.stubEnv("TMP", temp);
      expect([...await readMuseMethods(shim)].sort()).toEqual(["skill/list", "turn/steer"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("keeps capabilities independent and uses no unavailable method", async () => {
    const s = await ready(["skill/list", "session/fork"]);
    expect(s.session.capabilities()).toEqual({ steer: false, compact: false, skills: true, fork: false, autoReview: false });
    await expect(s.session.steer("session", compactPrompt)).rejects.toMatchObject({ code: -32601 });
    await expect(s.session.prompt("session", compactPrompt)).rejects.toMatchObject({ code: -32601 });
    await expect(s.session.fork("session", "/workspace")).rejects.toMatchObject({ code: -32601 });
    expect(s.command.mock.calls.map(([method]) => method)).toEqual(["session/start"]);
    expect(museSchemaMethods({ methods: ["turn/steer"] }).size).toBe(0);
  });

  it("steers only the admitted foreground turn and keeps the exact ID through a refusal", async () => {
    const s = await ready(stageMethods);
    const input = [{ type: "text" as const, text: "keep every word" }];
    const turn = s.session.prompt("session", [{ type: "text", text: "start" }]);
    await expect(s.session.steer("session", input)).resolves.toEqual({ outcome: "refused" });
    s.event("turn/started", { turnId: "background" });
    s.admission.resolve({ status: "accepted", disposition: "queued", turnId: "ours" });
    await vi.waitFor(() => expect(s.logs).toContain("Muse turn admitted: ours"));
    await expect(s.session.steer("session", input)).resolves.toEqual({ outcome: "refused" });
    s.event("turn/started", { turnId: "ours" });
    await expect(s.session.steer("session", compactPrompt)).resolves.toEqual({ outcome: "refused" });
    s.command.mockResolvedValueOnce({ status: "accepted", turnId: "ours" });
    await expect(s.session.steer("session", input)).resolves.toEqual({ outcome: "injected" });
    s.command.mockRejectedValueOnce(new MspError({ code: -32030, message: "turn ended", data: { kind: "commandRejected" } }));
    await expect(s.session.steer("session", input)).resolves.toEqual({ outcome: "refused" });
    s.command.mockRejectedValueOnce(new Error("lost acknowledgement"));
    await expect(s.session.steer("session", input)).rejects.toThrow("lost acknowledgement");
    s.event("turn/completed", { turnId: "ours", terminal: "completed" });
    await turn;
    await expect(s.session.steer("session", input)).resolves.toEqual({ outcome: "refused" });
    expect(s.command.mock.calls.filter(([method]) => method === "turn/steer")).toEqual(
      Array.from({ length: 3 }, () => ["turn/steer", { sessionId: "session", expectedTurnId: "ours", input }]),
    );
    expect(s.command.mock.calls.filter(([method]) => method === "turn/start")).toHaveLength(1);
  });

  it.each(["compacted", "noop", "failed", "cancelled"])("settles accepted compact from its manual terminal (%s)", async outcome => {
    const s = await ready(stageMethods);
    const ack = deferred<any>();
    s.command.mockReturnValueOnce(ack.promise);
    const turn = s.session.prompt("session", compactPrompt);
    const settled = vi.fn();
    void turn.then(settled, settled);
    expect(s.command).toHaveBeenLastCalledWith("session/compact", { sessionId: "session" });
    s.event("item/completed", { item: { kind: "compaction", trigger: "auto", outcome: "compacted" } });
    s.event("item/completed", { sessionId: "other", item: { kind: "compaction", trigger: "manual", outcome: "compacted" } });
    s.event("item/completed", { item: { kind: "compaction", trigger: "manual", outcome, reason: "summarizer_failed" } });
    expect(settled).not.toHaveBeenCalled();
    ack.resolve({ status: "accepted" });
    if (outcome === "failed") await expect(turn).rejects.toThrow("Muse Code could not compact this conversation.");
    else if (outcome === "cancelled") await expect(turn).resolves.toEqual({ stopReason: "cancelled" });
    else await expect(turn).resolves.toEqual({ stopReason: "end_turn", _meta: { compactOutcome: outcome } });
    expect(s.command.mock.calls.some(([method]) => method === "turn/start")).toBe(false);
  });

  it("treats a noop acknowledgement and a missing run as ordinary empty history", async () => {
    const s = await ready(["session/compact"]);
    s.command.mockResolvedValueOnce({ status: "noop", reason: "no_compactable_history" });
    s.command.mockRejectedValueOnce(new MspError({ code: -32030, message: "missing run",
      data: { kind: "commandRejected", reason: "missing_run" } }));
    for (let count = 0; count < 2; count++) {
      await expect(s.session.prompt("session", compactPrompt)).resolves.toEqual({ stopReason: "end_turn", _meta: { compactOutcome: "noop" } });
    }
  });

  it("publishes a bounded skill catalog, refreshes on change and submits the exact qualified selector", async () => {
    const s = setup(stageMethods);
    const catalog = [
      null, { selector: "broken" }, { selector: "/bad", description: "no" },
      { selector: "x".repeat(129), description: "too long" }, { selector: "compact", description: "collision" },
      { selector: "context-window", description: "collision" },
      { selector: "plugin:example", description: "a".repeat(400), source: "plugin" },
      { selector: "plugin:example", description: "duplicate" },
      ...Array.from({ length: 210 }, (_, index) => ({ selector: `skill-${index}`, description: "Skill" })),
    ];
    s.connection.request.mockImplementation(async (method: string) =>
      method === "skill/list" ? { skills: catalog } : { models: [] } as any);
    await s.session.initialize();
    await s.session.newSession("/workspace", []);
    const commands = () => (s.client.notify.mock.lastCall as any)?.[1].update.availableCommands;
    expect(commands().map((c: any) => c.name)).toEqual([
      "compact", "plugin:example", ...Array.from({ length: 199 }, (_, index) => `skill-${index}`),
    ]);
    expect(commands()[1].description).toHaveLength(300);
    const turn = s.session.prompt("session", [{ type: "text", text: "/plugin:example  an argument" }]);
    expect(s.command).toHaveBeenLastCalledWith("turn/start", { sessionId: "session", ifBusy: "queue",
      input: [{ type: "skill", selector: "plugin:example", arguments: "an argument" }] });
    s.event("turn/completed", { turnId: "t", terminal: "completed" });
    s.admission.resolve({ status: "accepted", disposition: "started", turnId: "t" });
    await turn;
    expect(s.connection.request.mock.calls.filter(([method]) => method === "skill/list")).toHaveLength(1);
    catalog.splice(0, catalog.length, { selector: "fresh", description: "New skill" });
    s.event("skill/changed");
    await vi.waitFor(() => expect(commands()?.map((c: any) => c.name)).toEqual(["compact", "fresh"]));
  });

  it("forks whole or through a settled reply, including the reply preceding an edit", async () => {
    const s = setup(stageMethods);
    const first = { kind: "agentMessage", itemId: "reply-1", turnId: "turn-1", revision: 1, text: "first" };
    const second = { kind: "agentMessage", itemId: "reply-2", turnId: "turn-2", revision: 1, text: "second" };
    s.command.mockImplementation(async (method: string, params?: any) => {
      if (method === "session/resume") return { session: { sessionId: "session", workspaceRoot: "/workspace" },
        history: { mode: "inline", items: [first, { kind: "userMessage", itemId: "prompt-2", text: "edit me" }, second] } } as any;
      if (method === "session/fork") return { session: { sessionId: "child", workspaceRoot: "/workspace",
        forkedFrom: { sessionId: "session" } } } as any;
      if (method === "session/leave") {
        s.event("session/leaveCompleted", { sessionId: params.sessionId, commandId: "different", outcome: "failed" });
        s.event("session/leaveCompleted", { sessionId: params.sessionId, commandId: "leave-command", outcome: "released" });
        return { status: "accepted" };
      }
      return {};
    });
    await s.session.initialize();
    await s.session.loadSession("session", "/workspace", []);
    const ids = (s.client.notify.mock.calls as any[]).map(([, params]) => params.update?.messageId).filter(Boolean);
    expect(ids).toEqual(["reply-1", "prompt-2", "reply-2"]);
    for (const [point, cutPoint] of [[undefined, undefined], ["reply-2", { lastTurnId: "turn-2" }], ["reply-1", { lastTurnId: "turn-1" }]] as const) {
      await expect(s.session.fork("session", "/workspace", point)).resolves.toEqual({ sessionId: "child" });
      expect(s.command).toHaveBeenCalledWith("session/fork", {
        sessionId: "session", excludeItems: true, ...(cutPoint ? { cutPoint } : {}),
      });
      expect(s.command).toHaveBeenLastCalledWith("session/leave", { sessionId: "child" }, { commandId: "leave-command" });
    }
    await expect(s.session.fork("session", "/workspace", "prompt-2")).rejects.toMatchObject({ code: -32602 });
    s.command.mockRejectedValueOnce(new MspError({ code: -32025, message: "gone", data: { kind: "forkBoundaryInvalid" } }));
    await expect(s.session.fork("session", "/workspace", "reply-1")).rejects.toMatchObject({ code: -32602 });
    expect(s.command.mock.calls.filter(([method]) => method === "session/leave")).toHaveLength(3);
    expect(s.fatal).not.toHaveBeenCalled();
  });
});

describe("Muse native modes", () => {
  it.each(["agent", "yolo", "onRequest", "denyUnmatched"])("starts Windows %s without sandbox/network flags and keeps workspace trust", async mode => {
    Object.defineProperty(process, "platform", { value: "win32" });
    for (const trustWorkspaces of [false, true]) {
      const s = setup();
      const spec = new MuseBackend({ mode, shellSandbox: true, sandboxNetwork: "enabled", trustWorkspaces } as any,
        museSandboxUnavailable(false)).spawn({ cliPath: "/fake/muse", cwd: "/workspace", env: {} });
      vi.stubEnv("GROK_MUSE_POSTURE", spec.env.GROK_MUSE_POSTURE!);
      await s.session.initialize();
      expect(s.spawn.mock.calls[0][0].args).toEqual(["serve", "--disable-sandbox",
        ...(trustWorkspaces ? ["--trust-workspace"] : [])]);
      const result = await s.session.newSession("/workspace", []);
      expect(result.modes?.currentModeId).toBe(mode === "yolo" ? "yolo" : "agent");
      expect(result.modes?.availableModes.map(m => m.id)).toEqual(["yolo", "agent"]);
      await expect(s.session.setMode("session", "onRequest")).rejects.toThrow("unavailable on Windows");
    }
  });

  it.each(["resumed", "buffered", "live"])("repairs Windows On request (%s) before approvals or a turn, and explains once", async source => {
    const s = setup();
    vi.stubEnv("GROK_MUSE_POSTURE", JSON.stringify({ mode: "onRequest", sandboxUnavailable: "windows" }));
    await s.session.initialize();
    const repair = deferred<any>();
    s.command.mockImplementation(async (method: string) => {
      if (method === "session/resume") {
        if (source === "buffered") s.event("session/approvalModeChanged", { mode: "onRequest" });
        return { session: { sessionId: "session", workspaceRoot: "/workspace", approvalMode: { mode: source === "resumed" ? "onRequest" : "promptUnmatched" } },
          history: { mode: "inline", items: [] } } as any;
      }
      if (method === "session/setApprovalMode") return repair.promise;
      if (method === "turn/start") return { status: "accepted", disposition: "started", turnId: "t" };
      return {};
    });
    const loading = s.session.loadSession("session", "/workspace", []);
    if (source === "live") {
      await loading;
      s.event("session/approvalModeChanged", { mode: "onRequest" });
    }
    await vi.waitFor(() => expect(s.command).toHaveBeenCalledWith("session/setApprovalMode", { sessionId: "session", mode: "promptUnmatched" }));
    // A native mode notification can arrive before setApprovalMode's reply.
    // It must not release the admission barrier before acceptance is checked.
    if (source === "live") s.event("session/approvalModeChanged", { mode: "promptUnmatched" });
    const prompting = s.session.prompt("session", [{ type: "text", text: "go" }]);
    expect(s.command.mock.calls.some(([method]) => method === "turn/start")).toBe(false);
    repair.resolve({ status: "accepted", effectiveMode: { mode: "promptUnmatched" } });
    const result = await loading;
    expect(result.modes?.currentModeId).toBe("agent");
    await vi.waitFor(() => expect(s.command.mock.calls.some(([method]) => method === "turn/start")).toBe(true));
    s.event("turn/completed", { turnId: "t", terminal: "completed" });
    await prompting;
    const notices = () => s.client.notify.mock.calls.filter(([, p]: any) => p?.update?._meta?.["muse/modeNotice"]);
    expect(notices()).toHaveLength(1);
    const update = (notices()[0][1] as any).update;
    expect(new MuseBackend().normalizeUpdate(update, {}).notice).toContain("reopened in Prompt unmatched");
    s.event("session/approvalModeChanged", { mode: "onRequest" });
    await (s.session as any).updates;
    expect(notices()).toHaveLength(1);
    expect(s.fatal).not.toHaveBeenCalled();
  });

  it("fails a rejected Windows repair before any pending approvals or turn", async () => {
    const s = setup();
    vi.stubEnv("GROK_MUSE_POSTURE", JSON.stringify({ sandboxUnavailable: "windows" }));
    await s.session.initialize();
    s.command.mockResolvedValueOnce({ session: { sessionId: "session", workspaceRoot: "/workspace", approvalMode: { mode: "onRequest" } },
      history: { mode: "inline", items: [] }, pendingRequests: [{}] } as any);
    s.command.mockResolvedValueOnce({ status: "rejected" } as any);
    await expect(s.session.loadSession("session", "/workspace", [])).rejects.toThrow("not accepted");
    expect(s.client.request).not.toHaveBeenCalled();
    expect(s.command.mock.calls.some(([method]) => method === "turn/start")).toBe(false);
  });

  it("still refuses a cloud On request notification even if another mode follows immediately", async () => {
    vi.stubEnv("GROK_MUSE_POSTURE", JSON.stringify({ sandboxUnavailable: "cloud" }));
    const s = await ready();
    s.event("session/approvalModeChanged", { mode: "onRequest" });
    s.event("session/approvalModeChanged", { mode: "promptUnmatched" });
    await vi.waitFor(() => expect(s.fatal).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringContaining("unavailable on cloud machines"),
    })));
    expect(s.command.mock.calls.some(([method]) => method === "session/setApprovalMode")).toBe(false);
  });
  it.each([["agent", "promptUnmatched"], ["yolo", "allowAll"], ["denyUnmatched", "promptUnmatched"]])("starts cloud %s without the Muse sandbox, preserving approvals and trust", async (mode, approvalMode) => {
    const s = setup();
    const posture = { mode, shellSandbox: true, sandboxNetwork: "restricted", trustWorkspaces: false } as any;
    const spec = new MuseBackend(posture, "cloud").spawn({ cliPath: "/fake/muse", cwd: "/workspace", env: {} });
    expect(JSON.parse(spec.env.GROK_MUSE_POSTURE!)).toMatchObject({ mode, shellSandbox: false, sandboxUnavailable: "cloud" });
    vi.stubEnv("GROK_MUSE_POSTURE", spec.env.GROK_MUSE_POSTURE!);
    await s.session.initialize();
    expect(s.spawn.mock.calls[0][0].args).toEqual(["serve", "--disable-sandbox"]);
    const result = await s.session.newSession("/workspace", []);
    expect(s.command).toHaveBeenCalledWith("session/start", { workspaceRoot: "/workspace", approvalMode });
    expect(result.modes?.currentModeId).toBe(mode === "denyUnmatched" ? "agent" : mode);
    expect(result.modes?.availableModes.map(m => m.id)).toEqual(["yolo", "agent"]);
    s.command.mockResolvedValueOnce({ status: "accepted", effectiveMode: { mode: approvalMode } } as any);
    await s.session.setMode("session", mode === "denyUnmatched" ? "agent" : mode);
    expect(s.command).toHaveBeenLastCalledWith("session/setApprovalMode", { sessionId: "session", mode: approvalMode });
    await expect(s.session.setMode("session", "onRequest")).rejects.toThrow("unavailable on cloud machines");
  });

  it("uses Prompt unmatched and no Muse sandbox for a new cloud session seeded from On request", async () => {
    const s = setup();
    const spec = new MuseBackend({ mode: "onRequest", shellSandbox: true, sandboxNetwork: "proxy-only", trustWorkspaces: false }, "cloud")
      .spawn({ cliPath: "/fake/muse", cwd: "/workspace", env: {} });
    expect(JSON.parse(spec.env.GROK_MUSE_POSTURE!).shellSandbox).toBe(false);
    vi.stubEnv("GROK_MUSE_POSTURE", spec.env.GROK_MUSE_POSTURE!);
    await s.session.initialize();
    expect(s.spawn.mock.calls[0][0].args).toEqual(["serve", "--disable-sandbox"]);
    const result = await s.session.newSession("/workspace", []);
    expect(s.command).toHaveBeenCalledWith("session/start", { workspaceRoot: "/workspace", approvalMode: "promptUnmatched" });
    expect(result.modes?.currentModeId).toBe("agent");
  });

  it.each(["agent", "onRequest"])("refuses a cloud history stored as On request without attaching or admitting a turn (saved=%s)", async mode => {
    const s = setup();
    vi.stubEnv("GROK_MUSE_POSTURE", JSON.stringify({ mode, sandboxUnavailable: "cloud" }));
    await s.session.initialize();
    s.connection.request.mockResolvedValueOnce({ session: { approvalMode: { mode: "onRequest" } } } as any);
    await expect(s.session.loadSession("session", "/workspace", [])).rejects.toThrow("unavailable on cloud machines");
    expect(s.connection.request).toHaveBeenCalledWith("session/read", { sessionId: "session" });
    expect(s.command).not.toHaveBeenCalled();
    expect(s.client.request).not.toHaveBeenCalled();
    await expect(s.session.prompt("session", [{ type: "text", text: "go" }])).rejects.toThrow("Unknown Muse session");
  });

  it("can resume on cloud after a desktop changes a saved On request history to Prompt unmatched", async () => {
    const s = setup();
    vi.stubEnv("GROK_MUSE_POSTURE", JSON.stringify({ mode: "onRequest", sandboxUnavailable: "cloud" }));
    await s.session.initialize();
    s.connection.request.mockResolvedValueOnce({ session: { approvalMode: { mode: "promptUnmatched" } } } as any);
    s.command.mockResolvedValueOnce({ session: { sessionId: "session", workspaceRoot: "/workspace", approvalMode: { mode: "promptUnmatched" } },
      history: { mode: "inline", items: [] } } as any);
    const result = await s.session.loadSession("session", "/workspace", []);
    expect(result.modes?.currentModeId).toBe("agent");
    expect(result.modes?.availableModes.map(m => m.id)).toEqual(["yolo", "agent"]);
  });

  it("also refuses On request when the cloud replay differs from the preflight read", async () => {
    const s = setup();
    vi.stubEnv("GROK_MUSE_POSTURE", JSON.stringify({ mode: "agent", sandboxUnavailable: "cloud" }));
    await s.session.initialize();
    s.connection.request.mockResolvedValueOnce({ session: { approvalMode: { mode: "promptUnmatched" } } } as any);
    s.command.mockResolvedValueOnce({ session: { sessionId: "session", workspaceRoot: "/workspace", approvalMode: { mode: "onRequest" } },
      history: { mode: "inline", items: [] }, pendingRequests: [{}] } as any);
    await expect(s.session.loadSession("session", "/workspace", [])).rejects.toThrow("unavailable on cloud machines");
    expect(s.fatal).toHaveBeenCalled();
    expect(s.client.request).not.toHaveBeenCalled();
    await expect(s.session.prompt("session", [{ type: "text", text: "go" }])).rejects.toThrow("Unknown Muse session");
    expect(s.command.mock.calls.some(([method]) => method === "turn/start")).toBe(false);
  });

  it("keeps the SDK dictionary but offers only available modes under Muse's names", async () => {
    const require = createRequire(import.meta.url);
    const schema = readFileSync(join(dirname(require.resolve("@muse-code/sdk")), "msp.d.ts"), "utf8");
    const vocabulary = schema.match(/export type ApprovalMode = ([^;]+);/)![1];
    expect([...vocabulary.matchAll(/"([^"]+)"/g)].map(match => match[1])).toEqual(["allowAll", "promptUnmatched", "onRequest", "denyUnmatched"]);
    const s = await ready();
    expect(s.result.modes?.availableModes).toEqual([
      { id: "yolo", name: "Allow all" }, { id: "agent", name: "Prompt unmatched" },
      { id: "onRequest", name: "On request" },
    ]);
  });

  it.each([{ mode: "yolo" }, { mode: "agent", shellSandbox: false }])("rejects On request before sending it from unsandboxed %j, even after switching to Prompt unmatched", async posture => {
    vi.stubEnv("GROK_MUSE_POSTURE", JSON.stringify(posture));
    const s = await ready();
    s.command.mockResolvedValueOnce({ status: "accepted", effectiveMode: { mode: "promptUnmatched" } } as any);
    await s.session.setMode("session", "agent");
    s.command.mockClear();
    await expect(s.session.setMode("session", "onRequest")).rejects.toThrow("requires the shell sandbox");
    expect(s.command).not.toHaveBeenCalled();
  });

  it("fails closed before forwarding pending approvals if an unsandboxed resume replays On request", async () => {
    vi.stubEnv("GROK_MUSE_POSTURE", JSON.stringify({ mode: "yolo" }));
    const s = setup();
    await s.session.initialize();
    s.command.mockResolvedValueOnce({ session: { sessionId: "session", workspaceRoot: "/workspace", approvalMode: { mode: "onRequest" } },
      history: { mode: "inline", items: [] }, pendingRequests: [{}] } as any);
    await expect(s.session.loadSession("session", "/workspace", [])).rejects.toThrow("requires the shell sandbox");
    expect(s.client.notify).toHaveBeenCalledWith("session/update", { sessionId: "session", update: { sessionUpdate: "current_mode_update", currentModeId: "onRequest" } });
    expect(s.fatal).toHaveBeenCalled();
    expect(s.client.request).not.toHaveBeenCalled();
    await expect(s.session.prompt("session", [{ type: "text", text: "go" }])).rejects.toThrow("Unknown Muse session");
    expect(s.command.mock.calls.some(([method]) => method === "turn/start")).toBe(false);
  });

  it("uses the latest mode notification buffered during resume", async () => {
    const s = setup();
    await s.session.initialize();
    s.command.mockImplementationOnce(async () => {
      s.event("session/approvalModeChanged", { mode: "denyUnmatched" });
      return { session: { sessionId: "session", workspaceRoot: "/workspace", approvalMode: { mode: "promptUnmatched" } },
        history: { mode: "inline", items: [] } } as any;
    });
    s.command.mockResolvedValueOnce({ status: "accepted", effectiveMode: { mode: "promptUnmatched" } } as any);
    const result = await s.session.loadSession("session", "/workspace", []);
    expect(result.modes?.currentModeId).toBe("agent");
    expect(s.command).toHaveBeenLastCalledWith("session/setApprovalMode", { sessionId: "session", mode: "promptUnmatched" });
  });

  it.each([
    [{ mode: "agent" }, ["serve", "--trust-workspace"], "promptUnmatched"],
    [{ mode: "agent", shellSandbox: false }, ["serve", "--disable-sandbox", "--trust-workspace"], "promptUnmatched"],
    [{ mode: "agent", sandboxNetwork: "restricted", trustWorkspaces: true }, ["serve", "--sandbox-network", "restricted", "--trust-workspace"], "promptUnmatched"],
    [{ mode: "agent", sandboxNetwork: "enabled" }, ["serve", "--sandbox-network", "enabled", "--trust-workspace"], "promptUnmatched"],
    [{ mode: "agent", sandboxNetwork: "proxy-only", trustWorkspaces: false }, ["serve"], "promptUnmatched"],
    [{ mode: "yolo", shellSandbox: true, trustWorkspaces: false }, ["serve", "--disable-sandbox"], "allowAll"],
    [{ mode: "yolo", shellSandbox: true }, ["serve", "--disable-sandbox", "--trust-workspace"], "allowAll"],
    [{ mode: "onRequest", shellSandbox: false }, ["serve", "--trust-workspace"], "onRequest"],
    [{ mode: "onRequest", shellSandbox: true, sandboxNetwork: "restricted" }, ["serve", "--sandbox-network", "restricted", "--trust-workspace"], "onRequest"],
    [{ mode: "denyUnmatched", shellSandbox: true }, ["serve", "--trust-workspace"], "promptUnmatched"],
    [{ mode: "denyUnmatched", shellSandbox: false }, ["serve", "--disable-sandbox", "--trust-workspace"], "promptUnmatched"],
  ])("spawns %j and starts in %s", async (posture, args, approvalMode) => {
    for (const platform of ["win32", "linux"] as const) {
      const s = setup();
      Object.defineProperty(process, "platform", { value: platform });
      const executable = platform === "win32" ? "C:\\Muse Code\\muse.cmd" : "/fake/muse";
      const backend = new MuseBackend(posture as any);
      const spec = backend.spawn({ cliPath: executable, cwd: "/workspace", env: {} });
      vi.stubEnv("MUSE_CODE_EXECUTABLE", executable);
      vi.stubEnv("GROK_MUSE_POSTURE", spec.env.GROK_MUSE_POSTURE!);
      await s.session.initialize();
      expect(s.spawn.mock.calls[0][0].args).toEqual(platform === "win32" ? ["/d", "/c", executable, ...args] : args);
      const result = await s.session.newSession("/workspace", []);
      expect(s.command).toHaveBeenCalledWith("session/start", { workspaceRoot: "/workspace", approvalMode });
      expect(result.modes?.currentModeId).toBe(posture.mode === "denyUnmatched" ? "agent" : posture.mode);
    }
  });

  it("switches approval on the live MSP connection and carries the accepted mode through ACP", async () => {
    const s = await ready();
    const host = new AcpClient({ cliPath: "/unused", cwd: "/workspace", backend: new MuseBackend(), log: () => {} });
    vi.spyOn(host as any, "request").mockImplementation(async (method: string, p: any) => {
      if (method === "session/new") return s.result;
      if (method === "session/set_mode") return s.session.setMode(p.sessionId, p.modeId);
      throw new Error(method);
    });
    const changed = vi.fn();
    host.on("modeChanged", changed);
    await host.newSession();
    expect(host.currentModeId).toBe("agent");
    for (const [modeId, mode] of [["yolo", "allowAll"], ["agent", "promptUnmatched"], ["onRequest", "onRequest"]]) {
      s.command.mockResolvedValueOnce({ status: "accepted", effectiveMode: { mode, source: "approvalReconfigure" } } as any);
      await host.setMode(modeId);
      expect(s.command).toHaveBeenLastCalledWith("session/setApprovalMode", { sessionId: "session", mode });
      expect(host.currentModeId).toBe(modeId);
      expect(changed).toHaveBeenLastCalledWith(modeId);
    }
    expect(s.spawn).toHaveBeenCalledOnce();
  });

  it.each(["allowAll", "promptUnmatched", "onRequest", "denyUnmatched"])("reopens with replayed %s driving the host mode", async mode => {
    const s = setup();
    await s.session.initialize();
    s.command.mockResolvedValueOnce({ session: { sessionId: "session", workspaceRoot: "/workspace", modelId: "default-model",
      approvalMode: { mode, source: "replay", lastCommandId: "stored" } }, history: { mode: "inline", items: [] } } as any);
    if (mode === "denyUnmatched") s.command.mockResolvedValueOnce({ status: "accepted", effectiveMode: { mode: "promptUnmatched" } } as any);
    const host = new AcpClient({ cliPath: "/unused", cwd: "/workspace", backend: new MuseBackend(), log: () => {} });
    vi.spyOn(host as any, "request").mockImplementation(async (method: string, p: any) => {
      expect(method).toBe("session/load");
      return s.session.loadSession(p.sessionId, p.cwd, p.mcpServers);
    });
    const changed = vi.fn();
    host.on("modeChanged", changed);
    await host.loadSession("session");
    expect(host.currentModeId).toBe(mode === "allowAll" ? "yolo" : mode === "promptUnmatched" || mode === "denyUnmatched" ? "agent" : mode);
    expect(changed).toHaveBeenLastCalledWith(host.currentModeId);
    expect(s.command.mock.calls).toEqual([
      ["session/resume", { sessionId: "session", history: "inline" }],
      ...(mode === "denyUnmatched" ? [["session/setApprovalMode", { sessionId: "session", mode: "promptUnmatched" }]] : []),
    ]);
  });

  it.each([false, true])("repairs durable Deny unmatched before pending approvals and a turn (cloud=%s)", async cloud => {
    vi.stubEnv("GROK_MUSE_POSTURE", JSON.stringify({ mode: "denyUnmatched", cloud }));
    const s = setup();
    await s.session.initialize();
    s.command.mockResolvedValueOnce({ session: { sessionId: "session", workspaceRoot: "/workspace", approvalMode: { mode: "denyUnmatched" } },
      history: { mode: "inline", items: [] }, pendingRequests: [{}] } as any);
    const repair = deferred<any>();
    s.command.mockReturnValueOnce(repair.promise);
    s.connection.request.mockImplementation(async (method?: string) => method === "approval/listPending"
      ? { approvals: [], userInputs: [] } as any : { models: [] });
    const loading = s.session.loadSession("session", "/workspace", []);
    await vi.waitFor(() => expect(s.command).toHaveBeenCalledWith("session/setApprovalMode", { sessionId: "session", mode: "promptUnmatched" }));
    expect(s.connection.request).not.toHaveBeenCalledWith("approval/listPending", expect.anything());
    repair.resolve({ status: "accepted", effectiveMode: { mode: "promptUnmatched" } });
    expect((await loading).modes?.currentModeId).toBe("agent");
    expect(s.client.notify).toHaveBeenCalledWith("session/update", { sessionId: "session", update: { sessionUpdate: "current_mode_update", currentModeId: "agent" } });
    expect(s.client.notify.mock.calls.some(([, payload]) => payload.update?.currentModeId === "denyUnmatched")).toBe(false);
    s.admission.resolve({ status: "accepted", turnId: "next", disposition: "started" });
    const prompt = s.session.prompt("session", [{ type: "text", text: "go" }]);
    await vi.waitFor(() => expect(s.command).toHaveBeenCalledWith("turn/start", expect.anything()));
    s.event("turn/completed", { turnId: "next", terminal: "completed" });
    await prompt;
  });

  it("fails resume without approvals or a turn if the Deny unmatched repair is refused", async () => {
    const s = setup();
    await s.session.initialize();
    s.command.mockResolvedValueOnce({ session: { sessionId: "session", workspaceRoot: "/workspace", approvalMode: { mode: "denyUnmatched" } },
      history: { mode: "inline", items: [] }, pendingRequests: [{}] } as any);
    s.command.mockResolvedValueOnce({ status: "rejected" } as any);
    await expect(s.session.loadSession("session", "/workspace", [])).rejects.toThrow("not accepted");
    expect(s.client.request).not.toHaveBeenCalled();
    await expect(s.session.prompt("session", [{ type: "text", text: "go" }])).rejects.toThrow("Unknown Muse session");
  });

  it("does not report a refused or missing effective mode as accepted", async () => {
    const s = await ready();
    for (const response of [{ status: "rejected" }, { status: "accepted" }, { status: "accepted", effectiveMode: { mode: "promptUnmatched" } }]) {
      s.command.mockResolvedValueOnce(response as any);
      await expect(s.session.setMode("session", "yolo")).rejects.toThrow("not accepted");
    }
    s.command.mockClear();
    await expect(s.session.setMode("session", "denyUnmatched")).rejects.toThrow("temporarily unavailable");
    await expect(s.session.setMode("session", "plan")).rejects.toThrow("Plan");
    await expect(s.session.setMode("foreign", "yolo")).rejects.toThrow("Unknown Muse session");
    expect(s.command).not.toHaveBeenCalled();
  });

  it("publishes replayed full access before forwarding pending approvals", async () => {
    const s = setup();
    await s.session.initialize();
    s.command.mockResolvedValueOnce({ session: { sessionId: "session", workspaceRoot: "/workspace", approvalMode: { mode: "allowAll", source: "replay" } },
      history: { mode: "inline", items: [] }, pendingRequests: [{}] } as any);
    s.connection.request.mockImplementation(async (method?: string) => method === "approval/listPending"
      ? { approvals: [{ approvalId: "pending" }], userInputs: [] } as any : { models: [] });
    const accept = vi.spyOn((s.session as any).approvals, "accept").mockImplementation(() => {
      expect(s.client.notify).toHaveBeenCalledWith("session/update", { sessionId: "session", update: { sessionUpdate: "current_mode_update", currentModeId: "yolo" } });
    });
    await s.session.loadSession("session", "/workspace", []);
    expect(accept).toHaveBeenCalledWith("approval/requested", { approvalId: "pending" });
  });

  it("projects live approval changes and ignores foreign sessions", async () => {
    const s = await ready();
    s.event("session/approvalModeChanged", { mode: "allowAll" });
    s.event("session/approvalModeChanged", { mode: "promptUnmatched", sessionId: "foreign" });
    await Promise.resolve();
    expect(s.client.notify).toHaveBeenCalledWith("session/update", { sessionId: "session", update: { sessionUpdate: "current_mode_update", currentModeId: "yolo" } });
  });
});

describe("Muse blank session history", () => {
  // session/list from the Run 3 binary/store, with paths, IDs and prompts scrubbed.
  // The blank row has a NUMBER zero; title/firstUserPrompt are omitted, not null.
  it("hides the real blank listing shape before it reaches rail/history, including a fresh catalog client", async () => {
    for (let reopen = 0; reopen < 2; reopen++) {
      const s = setup();
      await s.session.initialize(); // catalog only: no session/start or prompt
      s.connection.request.mockResolvedValue(museListing as any);
      const result = await new MuseBackend().listSessions(async (_method, params) =>
        JSON.parse(JSON.stringify(await s.session.listSessions(params.cwd, params.cursor))), "/example/project");
      const rows = result.sessions.map(entry => adapterListEntry(entry, {}, "muse"));
      expect(rows.map(row => row.id)).toEqual(["muse-parallel-demo", "muse-sequential-demo"]);
      expect(rows.map(row => row.numMessages)).toEqual([1, 1]);
      expect(rows.every(row => !row.displayName.startsWith("Untitled"))).toBe(true);
      expect(s.command).not.toHaveBeenCalled();
    }
  });

  it.each([
    { firstUserPrompt: "Interrupted before the first turn completed" },
    { title: "A conversation with content" },
    { lastActivityAt: "2026-09-27T05:45:52.000000Z" },
    { activeTurnId: "in-flight" },
    { status: "running" },
    { forkedFrom: { sessionId: "source", viewCursor: "opaque" } },
    { turnCount: 1 },
    { turnCount: undefined },
    { activeTurnId: undefined },
    { forkedFrom: undefined },
  ])("preserves zero-turn content or uncertain metadata: %j", async content => {
    const s = setup(); await s.session.initialize();
    const row = { ...museListing.sessions[2], ...content };
    s.connection.request.mockResolvedValue({ sessions: [row], nextCursor: null } as any);
    expect((await s.session.listSessions("/example/project")).sessions).toHaveLength(1);
  });

  it("continues pagination through an entirely blank page", async () => {
    const s = setup(); await s.session.initialize();
    s.connection.request.mockResolvedValueOnce({ sessions: [museListing.sessions[2]], nextCursor: "next" } as any)
      .mockResolvedValueOnce({ sessions: [museListing.sessions[0]], nextCursor: null } as any);
    const result = await new MuseBackend().listSessions((_method, params) => s.session.listSessions(params.cwd, params.cursor), "/example/project");
    expect(result.sessions.map(row => row.sessionId)).toEqual(["muse-parallel-demo"]);
    expect(s.connection.request).toHaveBeenLastCalledWith("session/list", { workspaceRoot: "/example/project", cursor: "next", limit: 200 });
  });
});

describe("Muse reasoning effort", () => {
  const levels = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"] as const;

  it("advertises the SDK vocabulary in order as value objects on every model", async () => {
    const require = createRequire(import.meta.url);
    const schema = readFileSync(join(dirname(require.resolve("@muse-code/sdk")), "msp.d.ts"), "utf8");
    const vocabulary = schema.match(/export type ReasoningEffort = ([^;]+);/)![1];
    expect([...vocabulary.matchAll(/"([^"]+)"/g)].map(match => match[1])).toEqual(levels);
    const s = await ready();
    s.connection.request.mockResolvedValue({ models: [
      { modelId: "one", isDefault: true, contextLimit: 100 }, { modelId: "two", contextLimit: 200 },
    ] } as any);
    const models = await s.session.models();
    expect(models.currentModelId).toBe("one");
    expect(models.availableModels.map((m: any) => m._meta)).toEqual([100, 200].map(totalContextTokens => ({
      totalContextTokens, supportsReasoningEffort: true, reasoningEfforts: levels.map(value => ({ value })),
    })));
  });

  it("sends each effort verbatim to MSP and reflects only the accepted current value", async () => {
    const s = await ready();
    s.command.mockResolvedValue({ status: "accepted" } as any);
    for (const level of levels) {
      await expect(s.session.setReasoningEffort("session", level)).resolves.toEqual({});
      expect(s.command).toHaveBeenLastCalledWith("session/setReasoningEffort", { sessionId: "session", reasoningEffort: level });
      expect((await s.session.models("default-model")).availableModels[0]._meta.reasoningEffort).toBe(level);
    }
  });

  it("rejects a refused effort clearly without changing the value or killing the session", async () => {
    const s = await ready();
    s.command.mockResolvedValueOnce({ status: "accepted" } as any);
    await s.session.setReasoningEffort("session", "low");
    for (const status of ["rejected", "future-status", undefined]) {
      s.command.mockResolvedValueOnce({ status } as any);
      await expect(s.session.setReasoningEffort("session", "ultra")).rejects.toThrow('Muse reasoning effort "ultra" was rejected');
      expect((await s.session.models("default-model")).availableModels[0]._meta.reasoningEffort).toBe("low");
    }
    expect(s.fatal).not.toHaveBeenCalled();
    s.command.mockResolvedValueOnce({ status: "accepted" } as any);
    await expect(s.session.setReasoningEffort("session", "medium")).resolves.toEqual({});
  });

  it("refuses an effort for a foreign session before sending MSP", async () => {
    const s = await ready();
    s.command.mockClear();
    await expect(s.session.setReasoningEffort("foreign", "high")).rejects.toThrow("Unknown Muse session");
    expect(s.command).not.toHaveBeenCalled();
  });

  it("restores snapshot effort only on the current model", async () => {
    const s = setup();
    await s.session.initialize();
    s.command.mockResolvedValue({ session: { sessionId: "session", workspaceRoot: "/workspace", modelId: "default-model" },
      history: { mode: "snapshot", snapshot: { state: { items: [], reasoningEffort: { reasoningEffort: "max", source: "user" } } } },
    } as any);
    const result = await s.session.loadSession("session", "/workspace", []);
    expect(result._meta.models.availableModels[0]._meta.reasoningEffort).toBe("max");
    expect((await s.session.models("another-model")).availableModels[0]._meta).not.toHaveProperty("reasoningEffort");
  });

  it("carries the advertised menu and accepted effort through the ACP host", async () => {
    const s = await ready();
    const host = new AcpClient({ cliPath: "/unused", cwd: "/workspace", backend: new MuseBackend(), log: () => {} });
    vi.spyOn(host as any, "request").mockImplementation(async (method: string, params: any) => {
      if (method === "session/new") return s.result;
      if (method === "session/set_config_option") return s.session.setReasoningEffort(params.sessionId, params.value);
      throw new Error(`Unexpected request: ${method}`);
    });
    await host.newSession();
    // Muse advertises `ultra` (Max plus automatic delegation); AFK Pilot offers no model it.
    expect(host.availableModels[0].reasoningEfforts).toEqual(levels.filter(level => level !== "ultra"));
    expect(host.currentModelSupportsEffort()).toBe(true);
    s.command.mockResolvedValueOnce({ status: "accepted" } as any);
    await expect(host.setReasoningEffort("max")).resolves.toBe(true);
    expect(host.currentReasoningEffort).toBe("max");
    s.command.mockResolvedValueOnce({ status: "rejected" } as any);
    await expect(host.setReasoningEffort("xhigh")).rejects.toThrow('Muse reasoning effort "xhigh" was rejected');
    expect(host.currentReasoningEffort).toBe("max");
  });
});

describe("Muse model selection", () => {
  const catalog = { providerId: "meta", profileId: "tbh", source: "providerCatalog", models: [
    { modelId: "default-model", isDefault: true, providerId: "meta", profileId: "tbh" },
    { modelId: "muse-ember-1.0", providerId: "meta", profileId: "ember" },
    { modelId: "no-profile", providerId: "meta", profileId: null },
    { modelId: "bare" },
  ] };

  it("selects a model with the provider route its catalog row names (#237)", async () => {
    const s = await ready();
    s.connection.request.mockResolvedValue(catalog as any);
    await s.session.models();
    s.command.mockResolvedValue({ status: "accepted" } as any);
    await expect(s.session.setModel("session", "muse-ember-1.0")).resolves.toEqual({});
    expect(s.command).toHaveBeenLastCalledWith("session/setModel",
      { sessionId: "session", model: { modelId: "muse-ember-1.0", providerId: "meta", profileId: "ember" } });
    await s.session.setModel("session", "no-profile");
    expect(s.command).toHaveBeenLastCalledWith("session/setModel",
      { sessionId: "session", model: { modelId: "no-profile", providerId: "meta" } });
    await s.session.setModel("session", "bare");
    expect(s.command).toHaveBeenLastCalledWith("session/setModel", { sessionId: "session", model: { modelId: "bare" } });
    await s.session.setModel("session", "not-in-catalog");
    expect(s.command).toHaveBeenLastCalledWith("session/setModel", { sessionId: "session", model: { modelId: "not-in-catalog" } });
  });

  it("offers each model the efforts its catalog row lists, else the whole vocabulary", async () => {
    const s = await ready();
    s.connection.request.mockResolvedValue({ models: [
      { modelId: "ember", isDefault: true, variants: ["minimal", "low", "medium", "high", "xhigh", "max"] },
      { modelId: "odd", variants: ["high", "future-tier", "low"] },
      { modelId: "unknown", variants: "unknown" }, { modelId: "old" }, { modelId: "empty", variants: [] },
    ] } as any);
    const menus = (await s.session.models()).availableModels.map((m: any) => m._meta.reasoningEfforts.map((e: any) => e.value));
    const all = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"];
    expect(menus).toEqual([["minimal", "low", "medium", "high", "xhigh", "max"], ["high", "low"], all, all, all]);
  });

  const tiers = { models: [
    { modelId: "ember", isDefault: true, defaultReasoningEffort: "max", variants: ["minimal", "low", "medium", "high", "xhigh", "max"] },
    { modelId: "spark-1.2", defaultReasoningEffort: "xhigh", variants: ["minimal", "low", "medium", "high", "xhigh"] },
  ] };

  it("moves an effort the new model does not offer to that model's own default", async () => {
    const s = await ready();
    s.connection.request.mockResolvedValue(tiers as any);
    await s.session.models("ember");
    s.command.mockResolvedValue({ status: "accepted" } as any);
    await s.session.setReasoningEffort("session", "max");
    await s.session.setModel("session", "spark-1.2");
    // Muse 1.4.25 accepts Max on Spark 1.2 and then fails every turn with a 400.
    expect(s.command.mock.calls.slice(-2)).toEqual([
      ["session/setModel", { sessionId: "session", model: { modelId: "spark-1.2" } }],
      ["session/setReasoningEffort", { sessionId: "session", reasoningEffort: "xhigh" }],
    ]);
    // A level both models offer stays as it is.
    await s.session.setModel("session", "ember");
    expect(s.command).toHaveBeenLastCalledWith("session/setModel", { sessionId: "session", model: { modelId: "ember" } });
  });

  it("refuses an effort the current model does not offer without sending it", async () => {
    const s = await ready();
    s.connection.request.mockResolvedValue(tiers as any);
    await s.session.models("spark-1.2");
    s.command.mockClear();
    await expect(s.session.setReasoningEffort("session", "max")).rejects.toThrow('spark-1.2 does not offer the "max" effort');
    expect(s.command).not.toHaveBeenCalled();
    s.command.mockResolvedValueOnce({ status: "accepted" } as any);
    await expect(s.session.setReasoningEffort("session", "xhigh")).resolves.toEqual({});
  });

  it("logs the route and outcome of every selection", async () => {
    const s = await ready();
    s.connection.request.mockResolvedValue(catalog as any);
    await s.session.models();
    s.command.mockResolvedValueOnce({ status: "accepted" } as any);
    await s.session.setModel("session", "muse-ember-1.0");
    expect(s.logs).toContain('Muse model selection: {"modelId":"muse-ember-1.0","providerId":"meta","profileId":"ember","status":"accepted"}');
  });

  it("still reports a refused selection", async () => {
    const s = await ready();
    s.connection.request.mockResolvedValue(catalog as any);
    await s.session.models();
    s.command.mockResolvedValueOnce({ status: "rejected" } as any);
    await expect(s.session.setModel("session", "muse-ember-1.0")).rejects.toThrow("Muse model selection was rejected");
    expect(s.fatal).not.toHaveBeenCalled();
  });

  it("carries the route from the ACP host's model switch", async () => {
    const s = await ready();
    s.connection.request.mockResolvedValue(catalog as any);
    const result = { sessionId: "session", models: await s.session.models("default-model") };
    const host = new AcpClient({ cliPath: "/unused", cwd: "/workspace", backend: new MuseBackend(), log: () => {} });
    vi.spyOn(host as any, "request").mockImplementation(async (method: string, params: any) => {
      if (method === "session/new") return result;
      if (method === "session/set_model") return s.session.setModel(params.sessionId, params.modelId);
      throw new Error(`Unexpected request: ${method}`);
    });
    await host.newSession();
    s.command.mockResolvedValue({ status: "accepted" } as any);
    await host.setModel("muse-ember-1.0");
    expect(s.command).toHaveBeenLastCalledWith("session/setModel",
      { sessionId: "session", model: { modelId: "muse-ember-1.0", providerId: "meta", profileId: "ember" } });
    expect(host.currentModelId).toBe("muse-ember-1.0");
  });
});

describe("Muse CLI spawn", () => {
  it.skipIf(process.platform !== "win32")("starts a real Windows shim from an install path containing spaces", async () => {
    const dir = mkdtempSync(join(tmpdir(), "Muse install with spaces "));
    try {
      const executable = join(dir, "muse.cmd");
      writeFileSync(executable, "@echo off\r\necho SPAWN_OK %1\r\n");
      const s = setup();
      vi.stubEnv("MUSE_CODE_EXECUTABLE", executable);
      await s.session.initialize();
      // Use the adapter's actual SDK spawn plan in Node, not a quoted mock.
      const { command, args } = s.spawn.mock.calls[0][0];
      const result = spawnSync(command, args, { encoding: "utf8", windowsHide: true, timeout: 5000 });
      expect({ code: result.status, stdout: result.stdout.trim(), stderr: result.stderr.trim() })
        .toEqual({ code: 0, stdout: "SPAWN_OK serve", stderr: "" });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it.each([
    ["win32", String.raw`C:\Users\Dell\AppData\Local\Programs\muse\muse.cmd`],
    ["win32", String.raw`C:\Users\Dell User\AppData\Local\Programs\muse\muse.CMD`],
  ])("wraps %s shim %s with separate executable and serve arguments", async (platform, executable) => {
    const s = setup();
    Object.defineProperty(process, "platform", { value: platform });
    vi.stubEnv("MUSE_CODE_EXECUTABLE", executable);
    const comspec = String.raw`C:\Windows\System32\cmd.exe`;
    vi.stubEnv("COMSPEC", comspec);
    await s.session.initialize();
    expect(s.spawn).toHaveBeenCalledOnce();
    const { command, args } = s.spawn.mock.calls[0][0];
    expect({ command, args }).toEqual({
      command: comspec, args: ["/d", "/c", executable, "serve", "--trust-workspace"],
    });
  });

  it("wraps a win32 .bat with cmd.exe when COMSPEC is absent", async () => {
    const s = setup();
    Object.defineProperty(process, "platform", { value: "win32" });
    const executable = String.raw`C:\muse\muse.bat`;
    vi.stubEnv("MUSE_CODE_EXECUTABLE", executable);
    vi.stubEnv("COMSPEC", "");
    delete process.env.COMSPEC;
    await s.session.initialize();
    expect(s.spawn).toHaveBeenCalledOnce();
    const { command, args } = s.spawn.mock.calls[0][0];
    expect({ command, args }).toEqual({
      command: "cmd.exe", args: ["/d", "/c", executable, "serve", "--trust-workspace"],
    });
  });

  it.each([
    ["win32", String.raw`C:\muse\muse.exe`],
    ["linux", "/home/u/.local/bin/muse"],
    ["darwin", "/home/u/.local/bin/muse"],
    ["linux", "/home/u/.local/bin/muse.cmd"],
  ])("launches %s executable %s directly", async (platform, executable) => {
    const s = setup();
    Object.defineProperty(process, "platform", { value: platform });
    vi.stubEnv("MUSE_CODE_EXECUTABLE", executable);
    await s.session.initialize();
    expect(s.spawn).toHaveBeenCalledOnce();
    const { command, args } = s.spawn.mock.calls[0][0];
    expect({ command, args }).toEqual({
      command: executable, args: ["serve", "--trust-workspace"],
    });
  });
});

describe("Muse subscription usage", () => {
  const usage = {
    tier: "hidden-tier", observedAtMs: 1_700_000_000_000,
    window: { usedPercent: 12, resetsAtMs: 1_700_000_300_000, windowDurationMins: 300 },
    weekly: { usedPercent: 40, resetsAtMs: 1_700_600_000_000 },
  };

  it("sends usage after a turn and on usage/changed, and nothing without a session", async () => {
    const s = setup();
    await s.session.initialize();
    s.raw("usage/changed", usage);
    expect(s.client.notify).not.toHaveBeenCalled();

    await s.session.newSession("/workspace", []);
    s.connection.request.mockResolvedValueOnce({ usage });
    const prompt = s.session.prompt("session", [{ type: "text", text: "hello" }]);
    s.admission.resolve({ status: "accepted", turnId: "turn", startedNewTurn: true, disposition: "started" });
    s.event("turn/completed", { turnId: "turn", terminal: "completed" });
    await expect(prompt).resolves.toEqual({ stopReason: "end_turn" });
    expect(s.connection.request).toHaveBeenCalledWith("usage/read", {});
    expect(s.client.notify).toHaveBeenCalledWith("_muse/subscription_usage", { sessionId: "session", usage });

    s.client.notify.mockClear();
    s.command.mockResolvedValueOnce({ status: "accepted", turnId: "next", startedNewTurn: true, disposition: "started" } as any);
    s.connection.request.mockResolvedValueOnce({});
    const quiet = s.session.prompt("session", [{ type: "text", text: "again" }]);
    s.event("turn/completed", { turnId: "next", terminal: "completed" });
    await expect(quiet).resolves.toEqual({ stopReason: "end_turn" });
    expect(s.client.notify).not.toHaveBeenCalled();

    s.raw("usage/changed", usage);
    expect(s.client.notify).toHaveBeenCalledWith("_muse/subscription_usage", { sessionId: "session", usage });
  });

  it("logs a failed usage read and still finishes the turn", async () => {
    const s = await ready();
    s.connection.request.mockRejectedValueOnce(new Error("usage unavailable"));
    const prompt = s.session.prompt("session", [{ type: "text", text: "hello" }]);
    s.admission.resolve({ status: "accepted", turnId: "turn", startedNewTurn: true, disposition: "started" });
    s.event("turn/completed", { turnId: "turn", terminal: "completed" });
    await expect(prompt).resolves.toEqual({ stopReason: "end_turn" });
    expect(s.fatal).not.toHaveBeenCalled();
    expect(s.logs).toContain("Muse usage/read failed: usage unavailable");
    expect(s.client.notify.mock.calls.some((call: any[]) => call[0] === "_muse/subscription_usage")).toBe(false);
  });
});

// #211: an attached picture reached the host as a bare "Internal error",
// because this adapter refused every non-text block. Muse takes images itself.
describe("Muse prompt input", () => {
  it("sends an attached image to Muse as an image part, after the text", async () => {
    const s = await ready();
    void s.session.prompt("session", [
      { type: "text", text: "describe this picture" },
      { type: "image", mimeType: "image/png", data: "iVBORw0KGgo=" },
    ]);
    expect(s.command).toHaveBeenCalledWith("turn/start", { sessionId: "session", ifBusy: "queue", input: [
      { type: "text", text: "describe this picture" },
      { type: "image", base64Data: "iVBORw0KGgo=", mediaType: "image/png" },
    ] });
  });

  it.each([
    [[] as any[], "Muse Code got an empty message."],
    [[{ type: "audio", mimeType: "audio/wav", data: "AAAA" }], "Muse Code can't take this kind of attachment (audio); send text or images."],
  ])("refuses what it cannot send, in words (%#)", async (prompt, text) => {
    const s = await ready();
    await expect(s.session.prompt("session", prompt)).rejects.toMatchObject({ code: -32602, message: text });
    expect(s.command.mock.calls.some(([method]: any[]) => method === "turn/start")).toBe(false);
  });
});

describe("Muse turn admission and process ownership", () => {
  it("publishes a self-started turn's boundaries and cancels that turn by its own id", async () => {
    const s = await ready();
    const prompt = s.session.prompt("session", [{ type: "text", text: "Start the ticker" }]);
    s.admission.resolve({ status: "accepted", disposition: "started", turnId: "user" });
    s.event("turn/started", { turnId: "user", commandId: "user" });
    s.event("turn/completed", { turnId: "user", terminal: "completed" });
    await prompt;
    s.event("turn/started", { turnId: "wake" });
    s.event("item/started", { item: { kind: "agentMessage", itemId: "reply", turnId: "wake", revision: 1, text: "Ticker finished" } });
    await s.session.cancel("session");
    expect(s.command).toHaveBeenCalledWith("turn/cancel", { sessionId: "session", turnId: "wake" });
    s.command.mockRejectedValueOnce(new MspError({ code: -32030, message: "turn ended", data: { kind: "commandRejected" } }));
    await expect(s.session.cancel("session")).resolves.toBeUndefined();
    s.event("turn/completed", { turnId: "user", terminal: "completed" });
    s.event("turn/completed", { turnId: "wake", terminal: "cancelled" });
    await new Promise(resolve => setImmediate(resolve));
    const updates = s.client.notify.mock.calls.map((call: any[]) => call[1].update);
    const edges = updates.filter(update => update._meta?.["muse/followUp"]);
    expect(edges.map(update => update._meta["muse/followUp"])).toEqual([
      { turnId: "wake", phase: "started" }, { turnId: "wake", phase: "ended", terminal: "cancelled" },
    ]);
    const reply = updates.findIndex(update => update.sessionUpdate === "agent_message_chunk");
    expect(reply).toBeGreaterThan(updates.indexOf(edges[0]));
    expect(reply).toBeLessThan(updates.indexOf(edges[1]));
  });

  it.each([false, true])("admits a queued prompt with delivery already observed=%s and waits for its own terminal", async observed => {
    const s = await ready();
    if (observed) s.event("turn/started", { turnId: "delivery" });
    const prompt = s.session.prompt("session", [{ type: "text", text: "hello" }]);
    const settled = vi.fn(); void prompt.then(settled);
    expect(s.command).toHaveBeenCalledWith("turn/start", { sessionId: "session", ifBusy: "queue", input: [{ type: "text", text: "hello" }] });
    s.admission.resolve({ status: "accepted", turnId: "user", startedNewTurn: false, disposition: "queued" });
    await new Promise(resolve => setImmediate(resolve));
    await expect(s.session.prompt("session", [{ type: "text", text: "again" }])).rejects.toThrow("already has an active prompt");
    s.event("turn/completed", { turnId: "delivery", terminal: "completed" });
    await new Promise(resolve => setImmediate(resolve));
    expect(settled).not.toHaveBeenCalled();
    s.event("turn/started", { turnId: "user" });
    s.event("turn/completed", { turnId: "user", terminal: "completed" });
    await expect(prompt).resolves.toEqual({ stopReason: "end_turn" });
    expect(s.command.mock.calls.filter(([method]) => method === "turn/start")).toHaveLength(1);
  });

  it.each([false, true])("withdraws a queued prompt, including cancel before admission=%s", async beforeAdmission => {
    const s = await ready();
    // Stop while idle still does nothing. Once a self-started turn has begun,
    // its own Stop is meaningful; a queued prompt must only reclaim itself.
    await s.session.cancel("session");
    s.event("turn/started", { turnId: "delivery" });
    const prompt = s.session.prompt("session", [{ type: "text", text: "hello" }]);
    const settled = vi.fn(); void prompt.then(settled);
    if (beforeAdmission) await s.session.cancel("session");
    expect(s.command).not.toHaveBeenCalledWith("turn/cancel", expect.anything());
    s.admission.resolve({ status: "accepted", turnId: "user", startedNewTurn: false, disposition: "queued" });
    await new Promise(resolve => setImmediate(resolve));
    if (!beforeAdmission) await s.session.cancel("session");
    expect(s.command).toHaveBeenCalledWith("turn/unqueue", { sessionId: "session", turnId: "user" });
    s.event("turn/completed", { turnId: "delivery", terminal: "completed" });
    await new Promise(resolve => setImmediate(resolve));
    expect(settled).not.toHaveBeenCalled();
    s.event("turn/unqueued", { turnId: "user" });
    await expect(prompt).resolves.toEqual({ stopReason: "cancelled" });
    expect(s.command).not.toHaveBeenCalledWith("turn/cancel", expect.anything());
  });

  it("stops the live background shell by its native task ID and drops the target when it ends", async () => {
    const s = await ready(["task/stop"]);
    const item = { kind: "toolCall", itemId: "task", callId: "call", tool: "powershell", revision: 1,
      args: JSON.stringify({ command: "node ticker.cjs 12 5000" }), status: "inProgress", backgroundStatus: { state: "backgrounded" } };
    s.event("item/updated", { item });
    s.command.mockResolvedValueOnce({ status: "accepted", taskId: "task" });
    await expect(s.session.stopDelegatedWork("session", "backgroundCommand", "task")).resolves.toEqual({ stopped: true });
    expect(s.command).toHaveBeenCalledWith("task/stop", { sessionId: "session", taskId: "task" });
    s.event("item/completed", { item: { ...item, revision: 2, status: "cancelled" } });
    await expect(s.session.stopDelegatedWork("session", "backgroundCommand", "task")).resolves.toEqual({ stopped: false });
    expect(s.command.mock.calls.filter(([method]) => method === "task/stop")).toHaveLength(1);
    await new Promise(resolve => setImmediate(resolve));
    expect(s.client.notify.mock.calls.map((call: any[]) => call[1].update)).toContainEqual(expect.objectContaining({
      status: "completed", _meta: { "muse/backgroundCommand": expect.objectContaining({ status: "cancelled", canStop: false }) },
    }));
  });

  it("cancels only the admitted prompt when launch wins the unqueue race", async () => {
    const s = await ready();
    s.event("turn/started", { turnId: "delivery" });
    const prompt = s.session.prompt("session", [{ type: "text", text: "hello" }]);
    s.admission.resolve({ status: "accepted", turnId: "user", startedNewTurn: false, disposition: "queued" });
    await new Promise(resolve => setImmediate(resolve));
    s.command.mockRejectedValueOnce(new MspError({ code: -32030, message: "already launched", data: { kind: "commandRejected" } }));
    await s.session.cancel("session");
    expect(s.command).toHaveBeenCalledWith("turn/cancel", { sessionId: "session", turnId: "user" });
    expect(s.command).not.toHaveBeenCalledWith("turn/cancel", { sessionId: "session", turnId: "delivery" });
    s.event("turn/completed", { turnId: "user", terminal: "cancelled" });
    await expect(prompt).resolves.toEqual({ stopReason: "cancelled" });
  });

  it.each(["turn/completed", "turn/unqueued"])("keeps queued settlement before acknowledgement: %s", async method => {
    const s = await ready();
    const prompt = s.session.prompt("session", [{ type: "text", text: "hello" }]);
    s.event(method, { turnId: "user", terminal: "completed" });
    s.admission.resolve({ status: "accepted", turnId: "user", startedNewTurn: false, disposition: "queued" });
    await expect(prompt).resolves.toEqual({ stopReason: method === "turn/unqueued" ? "cancelled" : "end_turn" });
  });

  it("does not turn an unqueue transport failure into a foreground cancellation", async () => {
    const s = await ready();
    const prompt = s.session.prompt("session", [{ type: "text", text: "hello" }]);
    s.admission.resolve({ status: "accepted", turnId: "user", startedNewTurn: false, disposition: "queued" });
    await new Promise(resolve => setImmediate(resolve));
    s.command.mockRejectedValueOnce(new Error("transport lost"));
    await expect(s.session.cancel("session")).rejects.toThrow("transport lost");
    expect(s.command).not.toHaveBeenCalledWith("turn/cancel", expect.anything());
    s.event("turn/completed", { turnId: "user", terminal: "completed" });
    await expect(prompt).resolves.toEqual({ stopReason: "end_turn" });
  });

  it("uses authoritative disposition instead of the legacy boolean and rejects steering", async () => {
    const s = await ready();
    const prompt = s.session.prompt("session", [{ type: "text", text: "hello" }]);
    s.admission.resolve({ status: "accepted", turnId: "delivery", startedNewTurn: true, disposition: "steered" });
    await expect(prompt).rejects.toThrow("Muse did not admit a prompt turn");
    await s.session.cancel("session");
    expect(s.command).not.toHaveBeenCalledWith("turn/cancel", expect.anything());
  });

  it("keeps rejecting a second prompt during our own admission and active turn", async () => {
    const s = await ready();
    const first = s.session.prompt("session", [{ type: "text", text: "hello" }]);
    await expect(s.session.prompt("session", [{ type: "text", text: "second" }])).rejects.toThrow("already has an active prompt");
    s.admission.resolve({ status: "accepted", turnId: "user", startedNewTurn: true, disposition: "started" });
    s.event("turn/started", { turnId: "user" });
    await expect(s.session.prompt("session", [{ type: "text", text: "third" }])).rejects.toThrow("already has an active prompt");
    s.event("turn/completed", { turnId: "user", terminal: "completed" });
    await expect(first).resolves.toEqual({ stopReason: "end_turn" });
  });

  it.each(["protocol", "close"])("cleans up a queued prompt on %s", async failure => {
    vi.useFakeTimers();
    const s = await ready();
    s.event("turn/started", { turnId: "delivery" });
    const prompt = s.session.prompt("session", [{ type: "text", text: "hello" }]);
    s.admission.resolve({ status: "accepted", turnId: "user", disposition: "queued", startedNewTurn: false });
    await Promise.resolve();
    const rejected = expect(prompt).rejects.toThrow(failure === "protocol" ? "invalid MSP" : "closing");
    if (failure === "protocol") s.protocolError(new Error("invalid MSP"));
    else {
      s.exited.resolve({ code: 0, signal: null });
      await s.session.close();
    }
    await rejected;
    expect(s.command).toHaveBeenCalledWith("turn/start", expect.anything());
    expect(vi.getTimerCount()).toBeLessThanOrEqual(failure === "close" ? 1 : 0);
  });

  it("requests no capabilities and preserves the complete model description", async () => {
    const s = await ready();
    expect(s.handshake.initialize).toHaveBeenCalledWith({ clientInfo: { name: "grok_build_muse_adapter", version: "1" },
      capabilities: { requestedCapabilities: ["sessionMcp"], experimentalApi: false, userInputDialogs: false } });
    expect(s.result.models.availableModels[0].description).toBe(s.description);
  });

  it("waits beyond admission for the matching terminal and flushes text updates first", async () => {
    const s = await ready();
    const delivered = deferred<void>();
    s.client.notify.mockImplementation(() => delivered.promise);
    const prompt = s.session.prompt("session", [{ type: "text", text: "hello" }]);
    let settled = false;
    void prompt.then(() => { settled = true; });
    s.admission.resolve({ status: "accepted", turnId: "turn", startedNewTurn: true, disposition: "started" });
    await new Promise(resolve => setImmediate(resolve));
    expect(settled).toBe(false);
    s.event("turn/completed", { turnId: "old", terminal: "completed" });
    s.event("item/delta", { itemId: "answer", field: "text", delta: "hello" });
    s.event("turn/completed", { turnId: "turn", terminal: "completed" });
    await new Promise(resolve => setImmediate(resolve));
    expect(settled).toBe(false);
    delivered.resolve();
    await expect(prompt).resolves.toEqual({ stopReason: "end_turn" });
  });

  it("handles completion before admission and a second prompt in the same session", async () => {
    const s = await ready();
    const first = s.session.prompt("session", [{ type: "text", text: "one" }]);
    s.event("turn/completed", { turnId: "first", terminal: "completed" });
    s.admission.resolve({ status: "accepted", turnId: "first", startedNewTurn: true, disposition: "started" });
    await expect(first).resolves.toEqual({ stopReason: "end_turn" });
    s.command.mockImplementation(async () => ({ status: "accepted", turnId: "second", startedNewTurn: true, disposition: "started" }));
    const second = s.session.prompt("session", [{ type: "text", text: "two" }]);
    s.event("turn/completed", { turnId: "second", terminal: "completed" });
    await expect(second).resolves.toEqual({ stopReason: "end_turn" });
  });

  it.each(["protocol", "transport", "exit", "turn"])("rejects a prompt on %s failure", async failure => {
    const s = await ready();
    const prompt = s.session.prompt("session", [{ type: "text", text: "hello" }]);
    const rejected = expect(prompt).rejects.toBeInstanceOf(Error);
    s.admission.resolve({ status: "accepted", turnId: "turn", startedNewTurn: true, disposition: "started" });
    await new Promise(resolve => setImmediate(resolve));
    if (failure === "protocol") s.protocolError(new Error("invalid MSP"));
    if (failure === "transport") s.closed.resolve();
    if (failure === "exit") s.exited.resolve({ code: 7, signal: null });
    if (failure === "turn") s.event("turn/completed", { turnId: "turn", terminal: "failed", error: { message: "failed" } });
    await rejected;
  });

  // An exhausted subscription arrived at the host as JSON-RPC's bare "Internal
  // error": a plain Error loses its message on the wire. Muse's own text has to
  // survive, and authRequired keeps the word the host's sign-in check matches.
  it.each([
    [{ kind: "modelError", message: "You have reached your Muse usage limit. It resets at 5 PM." }, "You have reached your Muse usage limit. It resets at 5 PM."],
    [{ kind: "authRequired", message: "Sign in to Muse Code." }, "Sign in to Muse Code. (authRequired)"],
    [undefined, "Muse Code could not finish this turn."],
  ])("rejects a failed turn with Muse's own words (%o)", async (error, text) => {
    const s = await ready();
    const prompt = s.session.prompt("session", [{ type: "text", text: "hello" }]);
    const rejected = expect(prompt).rejects.toMatchObject({ code: -32603, message: text });
    s.admission.resolve({ status: "accepted", turnId: "turn", startedNewTurn: true, disposition: "started" });
    await new Promise(resolve => setImmediate(resolve));
    s.event("turn/completed", { turnId: "turn", terminal: "failed", ...(error ? { error: { ...error, retryable: false } } : {}) });
    await rejected;
  });

  it("does not finish shutdown or report an exit until the child has actually exited", async () => {
    const s = await ready();
    const close = s.session.close();
    let settled = false;
    void close.then(() => { settled = true; });
    await new Promise(resolve => setImmediate(resolve));
    expect(s.handshake.close).toHaveBeenCalledOnce();
    expect(settled).toBe(false);
    expect(s.logs.some(line => line.startsWith("MUSE_CHILD_EXIT"))).toBe(false);
    s.exited.resolve({ code: 0, signal: null });
    await close;
    expect(s.logs.at(-1)).toBe('MUSE_CHILD_EXIT {"code":0,"signal":null}');
  });
});


describe("Muse cancellation and resume", () => {
  const busy = () => new MspError({ code: -32021, message: "session session is already in use",
    data: { kind: "sessionInUse", retryable: false, sessionId: "session" } });

  it.each([1, 5, 33])("resumes after %i lease conflicts on the same connection and projects history once", async conflicts => {
    vi.useFakeTimers();
    const s = setup();
    await s.session.initialize();
    for (let i = 0; i < conflicts; i++) s.command.mockRejectedValueOnce(busy());
    s.command.mockResolvedValue({ session: { sessionId: "session", workspaceRoot: "/workspace" },
      history: { mode: "inline", items: [{ itemId: "answer", revision: 1, kind: "agentMessage", text: "Restored" }] },
    } as any);
    const loading = s.session.loadSession("session", "/workspace", []);
    await vi.advanceTimersByTimeAsync(299);
    expect(s.command).toHaveBeenCalledOnce();
    expect(s.client.notify).not.toHaveBeenCalled();
    expect(s.fatal).not.toHaveBeenCalled();
    await expect(s.session.newSession("/workspace", [])).rejects.toThrow("already owns a session");
    await vi.advanceTimersByTimeAsync(conflicts * 300 - 299);
    await loading;
    expect(s.command).toHaveBeenCalledTimes(conflicts + 1);
    // No commandId override: each SDK command call gets a fresh id.
    for (const call of s.command.mock.calls) expect(call).toEqual(["session/resume", { sessionId: "session", history: "inline" }]);
    expect(s.spawn).toHaveBeenCalledOnce();
    expect(s.handshake.initialize).toHaveBeenCalledOnce();
    expect(s.handshake.close).not.toHaveBeenCalled();
    expect(s.fatal).not.toHaveBeenCalled();
    expect(s.client.notify).toHaveBeenCalledOnce();
    expect(s.client.notify.mock.calls[0]?.[1].update.content.text).toBe("Restored");
  });

  it("reports a persistent lease conflict through ACP after 10 seconds without spawning or creating sessions", async () => {
    vi.useFakeTimers();
    const s = setup();
    await s.session.initialize();
    s.command.mockRejectedValue(busy());
    const loading = s.session.loadSession("session", "/workspace", []);
    const failed = loading.catch(error => error);
    await vi.advanceTimersByTimeAsync(9999);
    expect(s.fatal).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    const error = await failed;
    expect(error).toBeInstanceOf(RequestError);
    expect(error.toErrorResponse()).toEqual({ code: -32021,
      message: "Muse Code is busy with this conversation in another window. Try again in a moment." });
    expect(s.fatal).toHaveBeenCalledOnce();
    expect(s.fatal).toHaveBeenCalledWith(error);
    expect(s.command).toHaveBeenCalledTimes(34);
    for (const call of s.command.mock.calls) expect(call).toEqual(["session/resume", { sessionId: "session", history: "inline" }]);
    expect(s.spawn).toHaveBeenCalledOnce();
    expect(s.handshake.initialize).toHaveBeenCalledOnce();
    expect(s.handshake.close).not.toHaveBeenCalled();
    expect(s.connection.request).not.toHaveBeenCalled();
    expect(s.client.notify).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("preserves fast failure for non-transient resume errors", async () => {
    vi.useFakeTimers();
    const s = setup();
    await s.session.initialize();
    const error = new MspError({ code: -32020, message: "Session not found",
      data: { kind: "sessionNotFound", retryable: false } });
    s.command.mockRejectedValue(error);
    await expect(s.session.loadSession("session", "/workspace", [])).rejects.toBe(error);
    expect(s.command).toHaveBeenCalledOnce();
    expect(s.fatal).toHaveBeenCalledOnce();
    expect(s.fatal).toHaveBeenCalledWith(error);
    expect(s.spawn).toHaveBeenCalledOnce();
    expect(s.client.notify).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("queues cancellation before admission and waits for the terminal", async () => {
    const s = await ready();
    const prompt = s.session.prompt("session", [{ type: "text", text: "hello" }]);
    await s.session.cancel("session");
    expect(s.command).not.toHaveBeenCalledWith("turn/cancel", expect.anything());
    s.admission.resolve({ status: "accepted", turnId: "turn", startedNewTurn: true, disposition: "started" });
    await new Promise(resolve => setImmediate(resolve));
    expect(s.command).toHaveBeenCalledWith("turn/cancel", { sessionId: "session", turnId: "turn" });
    let settled = false;
    void prompt.then(() => { settled = true; });
    await new Promise(resolve => setImmediate(resolve));
    expect(settled).toBe(false);
    s.event("turn/completed", { turnId: "turn", terminal: "cancelled" });
    await expect(prompt).resolves.toEqual({ stopReason: "cancelled" });
  });

  it.each(["inline", "snapshot"])("projects %s history before the first live event", async mode => {
    const s = setup();
    await s.session.initialize();
    const resumed = deferred<any>();
    s.command.mockImplementation(async () => resumed.promise);
    const loading = s.session.loadSession("session", "/workspace", []);
    s.event("item/delta", { itemId: "answer", field: "text", delta: " world", viewCursor: "live" });
    expect(s.client.notify).not.toHaveBeenCalled();
    const items = [
      { itemId: "user", revision: 1, kind: "userMessage", text: "Hello" },
      { itemId: "reminder", revision: 1, kind: "reminderChild", text: "private reminder" },
      { itemId: "answer", revision: 1, kind: "agentMessage", text: "Hello" },
    ];
    resumed.resolve({ session: { sessionId: "session", workspaceRoot: "/workspace", modelId: "default-model" },
      history: mode === "inline" ? { mode, items } : { mode, snapshot: { state: { items } } }, viewCursor: "head" });
    await loading;
    const updates = s.client.notify.mock.calls.map((args: any) => args[1].update);
    expect(updates.map((u: any) => [u.sessionUpdate, u.content.text])).toEqual([
      ["user_message_chunk", "Hello"], ["agent_message_chunk", "Hello"], ["agent_message_chunk", " world"],
    ]);
    s.event("item/completed", { item: { itemId: "answer", revision: 2, kind: "agentMessage", text: "Hello world" } });
    await new Promise(resolve => setImmediate(resolve));
    expect(s.client.notify).toHaveBeenCalledTimes(3);
    s.command.mockImplementation(async () => ({ status: "accepted", turnId: "next", startedNewTurn: true, disposition: "started" }));
    const next = s.session.prompt("session", [{ type: "text", text: "next" }]);
    s.event("item/delta", { itemId: "next-answer", field: "text", delta: "Next" });
    s.event("turn/completed", { turnId: "next", terminal: "completed" });
    await next;
    expect(s.client.notify.mock.calls.at(-1)?.[1].update.content.text).toBe("Next");
  });

  it("pages durable revisions when inline history is unavailable, without replaying deltas", async () => {
    const s = setup(); await s.session.initialize();
    s.command.mockResolvedValue({ session: { sessionId: "session", workspaceRoot: "/workspace" },
      history: { mode: "none" }, viewCursor: "head" } as any);
    const modelRequest = s.connection.request.getMockImplementation()!;
    s.connection.request.mockImplementation(async (...args: any[]) => {
      if (args[0] !== "view/page") return modelRequest();
      return { events: [
        { method: "item/delta", params: { itemId: "a", delta: "Ignore delta", viewCursor: "one" } },
        { method: "item/completed", params: { item: { itemId: "a", revision: 1, kind: "agentMessage", text: "Final" }, viewCursor: "head" } },
      ], nextCursor: null } as any;
    });
    await s.session.loadSession("session", "/workspace", []);
    expect(s.client.notify).toHaveBeenCalledOnce();
    expect(s.client.notify.mock.calls[0]?.[1].update.content.text).toBe("Final");
  });
});


it("fails promptly if the process dies while admission is still outstanding", async () => {
  const s = await ready();
  const prompt = s.session.prompt("session", [{ type: "text", text: "hello" }]);
  const rejected = expect(prompt).rejects.toThrow("exited unexpectedly");
  s.exited.resolve({ code: 1, signal: null });
  await rejected;
});


it("keeps reminder identities hidden across consecutive turns", async () => {
  const s = await ready();
  const first = s.session.prompt("session", [{ type: "text", text: "first" }]);
  s.event("item/started", { item: { itemId: "reminder", revision: 1, kind: "reminderChild" } });
  s.admission.resolve({ status: "accepted", turnId: "first", startedNewTurn: true, disposition: "started" });
  s.event("turn/completed", { turnId: "first", terminal: "completed" }); await first;
  s.command.mockImplementation(async () => ({ status: "accepted", turnId: "second", startedNewTurn: true, disposition: "started" }));
  const second = s.session.prompt("session", [{ type: "text", text: "second" }]);
  s.event("item/delta", { itemId: "reminder", field: "text", delta: "must stay hidden" });
  s.event("item/delta", { itemId: "answer", field: "text", delta: "Answer" });
  s.event("turn/completed", { turnId: "second", terminal: "completed" }); await second;
  expect(s.client.notify).toHaveBeenCalledOnce();
  expect(s.client.notify.mock.calls[0]?.[1].update.content.text).toBe("Answer");
});


it("acknowledges approval presentation and deduplicates the paired notification", async () => {
  const s = await ready();
  const answer = deferred<any>(); s.client.request.mockReturnValue(answer.promise);
  const params = { sessionId: "session", approvalId: "approval", toolCallId: "call", toolName: "bash", rawArgs: "{}",
    currentRequirementId: { approvalId: "approval", sourceIndex: 0 },
    availableChoices: [{ choiceId: "server-denial", decision: "denied", scope: "once", label: "Deny" }] };
  const request = s.handshake.onServerRequest.mock.calls[0][0];
  await expect(request({ method: "approval/request", params })).resolves.toEqual({});
  s.event("approval/requested", params);
  expect(s.client.request).toHaveBeenCalledOnce();
  expect(s.command).not.toHaveBeenCalledWith("approval/decide", expect.anything());
  answer.resolve({ outcome: { outcome: "selected", optionId: "server-denial" } });
  await new Promise(resolve => setImmediate(resolve));
  expect(s.command).toHaveBeenCalledWith("approval/decide", { sessionId: "session", approvalId: "approval",
    choiceId: "server-denial", requirementId: params.currentRequirementId });
  expect(s.fatal).not.toHaveBeenCalled();
});

const museApproval = (turnId: string) => ({ sessionId: "session", approvalId: `approval-${turnId}`, turnId, toolCallId: "call",
  toolName: "bash", rawArgs: "{}", currentRequirementId: { approvalId: `approval-${turnId}`, sourceIndex: 0 },
  availableChoices: [{ choiceId: "allow", decision: "approved", scope: "once", label: "Allow" }] });

it("answers a subagent's approval only while Muse confirms Allow all (#221)", async () => {
  const s = await ready();
  s.client.request.mockReturnValue(new Promise(() => {}));
  const child = (id: string) => ({ ...museApproval(id), subagentOrigin: { childRunId: "run", childSessionId: "kid", subagentId: "sub" },
    subject: { kind: "shell", command: "echo hi" }, protectedWrite: false, judgeEscalated: false });
  s.command.mockResolvedValueOnce({ status: "accepted", effectiveMode: { mode: "allowAll" } });
  await s.session.setMode("session", "yolo");
  s.event("approval/requested", child("allowed"));
  await new Promise(resolve => setImmediate(resolve));
  expect(s.command).toHaveBeenCalledWith("approval/decide", expect.objectContaining({ approvalId: "approval-allowed", choiceId: "allow" }));
  expect(s.client.request).not.toHaveBeenCalled();
  s.command.mockResolvedValueOnce({ status: "accepted", effectiveMode: { mode: "promptUnmatched" } });
  await s.session.setMode("session", "agent");
  s.event("approval/requested", child("asked"));
  await new Promise(resolve => setImmediate(resolve));
  expect(s.client.request).toHaveBeenCalledOnce();
  expect(s.command).not.toHaveBeenCalledWith("approval/decide", expect.objectContaining({ approvalId: "approval-asked" }));
  expect(s.fatal).not.toHaveBeenCalled();
});

it("keeps an approval from Muse's own turn answerable while a prompt queues behind it", async () => {
  const s = await ready();
  const answer = deferred<any>(); s.client.request.mockReturnValue(answer.promise);
  s.event("approval/requested", museApproval("delivery"));
  const prompt = s.session.prompt("session", [{ type: "text", text: "while Muse is busy" }]);
  s.admission.resolve({ status: "accepted", turnId: "mine", startedNewTurn: false, disposition: "queued" });
  await new Promise(resolve => setImmediate(resolve));
  answer.resolve({ outcome: { outcome: "selected", optionId: "allow" } });
  await new Promise(resolve => setImmediate(resolve));
  expect(s.command).toHaveBeenCalledWith("approval/decide", expect.objectContaining({ approvalId: "approval-delivery", choiceId: "allow" }));
  s.event("turn/completed", { turnId: "delivery", terminal: "completed" });
  s.event("turn/completed", { turnId: "mine", terminal: "completed" });
  await expect(prompt).resolves.toEqual({ stopReason: "end_turn" });
  expect(s.fatal).not.toHaveBeenCalled();
});

it("drops a finished turn's approval so a late answer never reaches Muse", async () => {
  const s = await ready();
  const answer = deferred<any>(); s.client.request.mockReturnValue(answer.promise);
  s.event("approval/requested", museApproval("done"));
  s.event("turn/completed", { turnId: "done", terminal: "cancelled" });
  answer.resolve({ outcome: { outcome: "selected", optionId: "allow" } });
  await new Promise(resolve => setImmediate(resolve));
  expect(s.command).not.toHaveBeenCalledWith("approval/decide", expect.anything());
  expect(s.fatal).not.toHaveBeenCalled();
});
