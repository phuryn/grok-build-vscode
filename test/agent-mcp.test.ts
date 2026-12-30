import { afterEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as http from "node:http";
import * as path from "node:path";
import { PassThrough } from "node:stream";
import { AGENT_BRIDGE_BODY_MAX, AgentBridge } from "../src/agent-bridge";
import { agentMcpEntry, handleAgentMcpMessage, hostToolCaller, serveAgentMcp } from "../src/agent-mcp";

describe("AFK Pilot MCP protocol", () => {
  const never = async () => ({ text: "should not be called" });

  it("negotiates the protocol revision and lists the conversation tools", async () => {
    const initialize = (protocolVersion: string) => handleAgentMcpMessage({
      jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion },
    }, never);
    expect(await initialize("2025-06-18")).toMatchObject({
      id: 1, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "afkpilot" } },
    });
    expect(await initialize("2099-01-01")).toMatchObject({ result: { protocolVersion: "2024-11-05" } });
    const list = await handleAgentMcpMessage({ jsonrpc: "2.0", id: 3, method: "tools/list" }, never);
    expect((list?.result as { tools: { name: string }[] }).tools.map(({ name }) => name)).toEqual(["list_sessions", "send_message", "request_secret"]);
    const unattended = await handleAgentMcpMessage({ jsonrpc: "2.0", id: 3, method: "tools/list" }, never, false, false);
    expect(JSON.stringify(unattended).includes("request_secret")).toBe(false);
    expect(await handleAgentMcpMessage({ jsonrpc: "2.0", method: "notifications/initialized" }, never)).toBeUndefined();
    expect(await handleAgentMcpMessage({ jsonrpc: "2.0", id: 4, method: "unknown" }, never)).toMatchObject({ error: { code: -32601 } });
  });

  it("reports an unreachable host as unavailable", async () => {
    const reply = await handleAgentMcpMessage({
      jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "send_message" },
    }, async () => { throw new Error("connect ECONNREFUSED"); });
    expect(reply).toMatchObject({ result: { isError: true, content: [{ type: "text", text: "unavailable" }] } });
  });

  it("does not invite a second send when the delivery reply was lost", async () => {
    const reply = await handleAgentMcpMessage({
      jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "send_message", arguments: { text: "hello" } },
    }, async () => { throw new Error("reply lost"); });
    expect(reply).toMatchObject({ result: { content: [{ text: expect.stringMatching(/^delivery unknown:.*Do not send/) }] } });
  });

  it("reads split stdio lines and survives malformed JSON and invalid requests", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const lines: Array<{ id: number; error?: { code: number } }> = [];
    output.on("data", (chunk: Buffer) => lines.push(JSON.parse(chunk.toString("utf8"))));
    let finish!: () => void;
    const first = new Promise<void>((resolve) => { finish = resolve; });
    const served = serveAgentMcp(input, output, async (name) => {
      if (name === "list_sessions") await first;
      return { text: name };
    });
    input.write('{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_sessions"}}\n{"jsonrpc":"2.0","id":2,"meth');
    input.end('od":"tools/call","params":{"name":"send_message"}}\nnot json\nnull\n');
    finish();
    await served;
    expect(lines.filter(({ error }) => !error).map(({ id }) => id)).toEqual([2, 1]);
    expect(lines.filter(({ error }) => error).map(({ error }) => error?.code)).toEqual([-32700, -32600]);
  });

  it("advertises platform-owned helper tools to Coding conversations", async () => {
    const roster = async () => ({ text: JSON.stringify({ agents: ["claude", "vibe", "codex"], review: true }) });
    const list = await handleAgentMcpMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" }, roster, ["grok"]);
    const tools = (list?.result as { tools: { name: string; description: string; inputSchema: { required?: string[] } }[] }).tools;
    expect(tools.map(tool => tool.name)).toEqual([
      "list_sessions", "send_message", "request_secret", "delegation_guide", "start_helper", "check_helper", "message_helper", "stop_helper", "finish_helper",
    ]);
    const start = tools.find(tool => tool.name === "start_helper")!;
    expect(start.description).toMatch(/^AFK Pilot is the app this conversation runs in/);
    expect(start.description).toContain("let Mistral write the tests");
    expect(start.description).toContain("Claude (claude), Mistral Vibe (vibe), Codex (codex)");
    expect(start.description).toContain("Read delegation_guide");
    expect(start.inputSchema).toMatchObject({ properties: {
      agent: { enum: ["claude", "vibe", "codex"] }, mode: { enum: ["build", "read", "review"] }, task_file: { type: "string" },
    } });
    const named = (name: string) => tools.find(tool => tool.name === name)!;
    expect(named("check_helper").description).toContain("Omit handle to list");
    expect(named("check_helper").inputSchema.required).toBeUndefined();
    expect(named("message_helper").inputSchema).toMatchObject({ required: ["handle"], properties: { task_file: { type: "string" } } });
    // A lead with the skill installed reads its own copy.
    const own = await handleAgentMcpMessage({ jsonrpc: "2.0", id: 9, method: "tools/list" },
      async () => ({ text: JSON.stringify({ agents: ["grok"], review: false, guide: false }) }), ["grok"]);
    expect(JSON.stringify(own)).not.toContain("delegation_guide");
    const request = { jsonrpc: "2.0", id: 8, method: "tools/call",
      params: { name: "delegation_guide", arguments: {} } };
    expect(await handleAgentMcpMessage(request, never)).toMatchObject({ error: { code: -32602 } });
    expect(await handleAgentMcpMessage(request, async () => ({ text: "Guide" }), true))
      .toMatchObject({ result: { content: [{ type: "text", text: "Guide" }] } });
    const initialize = await handleAgentMcpMessage({ jsonrpc: "2.0", id: 2, method: "initialize" }, roster, ["grok"]);
    expect(initialize?.result).toMatchObject({ instructions: expect.stringContaining("Claude (claude), Mistral Vibe (vibe), Codex (codex)") });
  });

  it("uses the bundled runtime and supplies the stdio entry environment", () => {
    expect(agentMcpEntry("http://127.0.0.1:1234/tool", "/private/example.token")).toEqual({
      name: "afkpilot",
      command: process.execPath,
      args: [expect.stringMatching(/[\\/]agent-mcp\.js$/)],
      env: [
        { name: "ELECTRON_RUN_AS_NODE", value: "1" },
        { name: "AFKPILOT_MCP_URL", value: "http://127.0.0.1:1234/tool" },
        { name: "AFKPILOT_MCP_TOKEN_FILE", value: "/private/example.token" },
      ],
    });
  });

  it("explains a build-only Antigravity entry to the lead", async () => {
    const reason = "This Antigravity CLI lacks permission overrides.";
    const roster = async () => ({ text: JSON.stringify({ agents: ["agy", "grok"], agyReadUnavailable: reason }) });
    const list = await handleAgentMcpMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" }, roster, ["grok", "agy"]);
    const tools = (list?.result as { tools: { name: string }[] }).tools;
    expect(tools.find(tool => tool.name === "start_helper")).toMatchObject({
      inputSchema: { properties: {
        agent: { enum: ["agy", "grok"] },
        mode: { enum: ["build", "read"], description: expect.stringContaining(`Antigravity (agy) is available for build only. ${reason}`) },
      } },
    });
    const init = await handleAgentMcpMessage({ jsonrpc: "2.0", id: 2, method: "initialize" }, roster, ["grok", "agy"]);
    expect(init?.result).toMatchObject({ instructions: expect.stringContaining(reason) });
  });
});

describe("loopback tool bridge", () => {
  const bridges: AgentBridge<string>[] = [];
  afterEach(() => {
    for (const bridge of bridges.splice(0)) bridge.dispose();
  });
  function start(handler = (owner: string) => ({ text: owner })) {
    const bridge = new AgentBridge<string>(handler);
    bridges.push(bridge);
    return bridge;
  }
  function post(url: string, token: string, body: string): Promise<number> {
    return new Promise((resolve, reject) => {
      const req = http.request(url, { method: "POST", headers: { authorization: `Bearer ${token}` } }, (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode ?? 0));
      });
      req.on("error", reject);
      req.end(body);
    });
  }

  it("resolves each capability to its owner and refuses revoked or foreign capabilities", async () => {
    const bridge = start();
    const url = await bridge.url();
    const a = bridge.register("conversation-a");
    const b = bridge.register("conversation-b");
    const foreign = start().register("other host");
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/tool$/);
    expect(await hostToolCaller(url, a.token)("send_message", { sender: "conversation-b" })).toEqual({ text: "conversation-a" });
    expect(await hostToolCaller(url, b.token)("list_sessions", {})).toEqual({ text: "conversation-b" });
    await expect(hostToolCaller(url, foreign.token)("list_sessions", {})).rejects.toThrow("401");
    a.revoke();
    await expect(hostToolCaller(url, a.token)("list_sessions", {})).rejects.toThrow("401");
  });

  it("keeps the token out of the server entry: only the path of a private file that revoke removes", async () => {
    const bridge = start();
    const url = await bridge.url();
    const lease = bridge.register("conversation-a");
    // Some CLIs put a server's whole entry, environment included, on their command line.
    expect(JSON.stringify(agentMcpEntry(url, lease.tokenFile))).not.toContain(lease.token);
    expect(fs.readFileSync(lease.tokenFile, "utf8")).toBe(lease.token);
    if (process.platform !== "win32") {
      expect(fs.statSync(lease.tokenFile).mode & 0o777).toBe(0o600);
      expect(fs.statSync(path.dirname(lease.tokenFile)).mode & 0o777).toBe(0o700);
    }
    lease.revoke();
    expect(fs.existsSync(lease.tokenFile)).toBe(false);
    const other = bridge.register("conversation-b");
    bridge.dispose();
    expect(fs.existsSync(path.dirname(other.tokenFile))).toBe(false);
  });

  it("rechecks the capability after a slow body and refuses the call if the client exited", async () => {
    const handler = vi.fn(() => ({ text: "ok" }));
    const bridge = start(handler);
    const url = await bridge.url();
    const lease = bridge.register("a");
    const server = (bridge as unknown as { server: http.Server }).server;
    const received = new Promise<void>((resolve) => server.once("request", () => resolve()));
    const status = await new Promise<number>((resolve, reject) => {
      const req = http.request(url, { method: "POST", headers: { authorization: `Bearer ${lease.token}` } }, (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode ?? 0));
      });
      req.on("error", reject);
      req.write('{"name":');
      void received.then(() => {
        lease.revoke();
        req.end('"send_message"}');
      });
    });
    expect(status).toBe(401);
    expect(handler).not.toHaveBeenCalled();
  });

  it("bounds and validates requests and contains handler errors", async () => {
    const bridge = start(() => { throw new Error("private exception"); });
    const url = await bridge.url();
    const { token } = bridge.register("a");
    expect(await post(url, token, "x".repeat(AGENT_BRIDGE_BODY_MAX + 10))).toBe(413);
    expect(await post(url, token, "{bad")).toBe(400);
    expect(await post(url, token, '{"arguments":{}}')).toBe(400);
    expect(await post(url.replace("/tool", "/other"), token, "{}")).toBe(404);
    expect(await hostToolCaller(url, token)("list_sessions", {})).toEqual({ text: "unavailable", isError: true });
  });
});
