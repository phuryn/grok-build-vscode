/**
 * AFK Pilot's stdio MCP server.
 *
 * A standalone script (`out/agent-mcp.js`), started by the agent's CLI from the
 * `mcpServers` entry the host adds to every conversation it starts. It holds no
 * state and reads one file, its token: it answers the MCP handshake and the tool list
 * itself, and forwards each `tools/call` to the host that started the
 * conversation, over loopback HTTP with the per-conversation token. The token
 * is read from a file only this OS user can read, named in the environment:
 * never the token itself, because some CLIs pass a server's whole environment
 * on their own command line, which other accounts on a machine can read
 * (src/agent-bridge.ts).
 *
 * No dependencies beyond Node's own modules: it runs under whatever Node the
 * host runs under (`ELECTRON_RUN_AS_NODE`), from the packaged `out/` folder.
 */

import * as fs from "node:fs";
import * as http from "node:http";
import * as path from "node:path";
import { AGENT_MCP_SERVER_NAME, AGENT_TOOLS, helperRoster, helperTools, HELPER_TOOL_NAMES, HELPER_TOOL_ORDER, REQUEST_SECRET_TOOL, type AgentToolReply } from "./agent-tools";
import { isInternalProvider, type AcpProvider } from "./acp-backend";
import { HELPER_WAIT_MAX_MS } from "./agent-helper-policy";
import type { AcpMcpStdioServer } from "./mcp-connectors";

export const AGENT_URL_ENV = "AFKPILOT_MCP_URL";
export const AGENT_TOKEN_FILE_ENV = "AFKPILOT_MCP_TOKEN_FILE";

export const HELPER_ROSTER_TOOL = "_helper_roster";
export const HELPER_AGENTS_ENV = "AFKPILOT_MCP_HELPER_AGENTS";

export function agentMcpEntry(url: string, tokenFile: string, helpers: boolean | readonly AcpProvider[] = false, askSecret = true): AcpMcpStdioServer {
  return {
    name: AGENT_MCP_SERVER_NAME,
    command: process.execPath,
    args: [path.join(__dirname, "agent-mcp.js")],
    env: [
      { name: "ELECTRON_RUN_AS_NODE", value: "1" },
      { name: AGENT_URL_ENV, value: url },
      { name: AGENT_TOKEN_FILE_ENV, value: tokenFile },
      ...(!askSecret ? [{ name: "AFKPILOT_MCP_NO_SECRET_ASK", value: "1" }] : []),
      ...(helpers ? [{ name: "AFKPILOT_MCP_HELPERS", value: "1" }] : []),
      ...(Array.isArray(helpers) ? [{ name: HELPER_AGENTS_ENV, value: helpers.join(",") }] : []),
    ],
  };
}

/** Protocol revisions this server speaks. It answers with the client's own
 *  revision when it is one of these, else the oldest, which every client reads. */
const PROTOCOL_VERSIONS = ["2024-11-05", "2025-03-26", "2025-06-18"];

interface JsonRpcMessage {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export type AgentToolCaller = (name: string, args: unknown) => Promise<AgentToolReply>;

/**
 * Answer one JSON-RPC message. Returns the response to write, or undefined for
 * a notification. Exported so the protocol is tested without a process.
 */
export async function handleAgentMcpMessage(
  message: JsonRpcMessage,
  callTool: AgentToolCaller,
  helpers: boolean | readonly AcpProvider[] = false,
  askSecret = true,
): Promise<Record<string, unknown> | undefined> {
  if (!message || typeof message !== "object" || Array.isArray(message) || message.jsonrpc !== "2.0") {
    return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } };
  }
  const { id, method } = message;
  // A message without an id is a notification: never answered.
  if (id === undefined || id === null) return undefined;
  const result = (value: unknown) => ({ jsonrpc: "2.0", id, result: value });
  const error = (code: number, text: string) => ({ jsonrpc: "2.0", id, error: { code, message: text } });
  let agents: readonly AcpProvider[] = [];
  let reviewAvailable = false;
  let guide = true;
  let agyReadUnavailable: string | undefined;
  if (Array.isArray(helpers) && (method === "initialize" || method === "tools/list")) {
    agents = helpers;
    try {
      const roster = await callTool(HELPER_ROSTER_TOOL, {});
      if (!roster.isError) {
        const current = JSON.parse(roster.text);
        if (Array.isArray(current.agents)) agents = current.agents.filter(isInternalProvider);
        reviewAvailable = current.review === true && agents.includes("codex");
        guide = current.guide !== false;
        if (typeof current.agyReadUnavailable === "string") agyReadUnavailable = current.agyReadUnavailable;
      }
    } catch { /* the roster at launch is still useful if the host is shutting down */ }
  }

  if (method === "initialize") {
    const asked = message.params?.protocolVersion;
    return result({
      protocolVersion: typeof asked === "string" && PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
      capabilities: { tools: {} },
      serverInfo: { name: AGENT_MCP_SERVER_NAME, version: "1" },
      instructions: (helpers ? `${HELPER_TOOL_ORDER} ${helperRoster(agents)} ${agyReadUnavailable ? agyReadUnavailable + " " : ""}` : "") + (askSecret ? "To get a secret from the person, call request_secret instead of asking for it in chat. " : "") + "Use list_sessions to find live conversations and send_message to reach them. Replies arrive in a later turn.",
    });
  }
  if (method === "ping") return result({});
  if (method === "tools/list") return result({ tools: [
    ...AGENT_TOOLS, ...(askSecret ? [REQUEST_SECRET_TOOL] : []),
    ...(helpers ? helperTools(agents, reviewAvailable, guide, agyReadUnavailable) : []),
  ] });
  if (method === "tools/call") {
    const name = message.params?.name;
    if (typeof name !== "string" || name === HELPER_ROSTER_TOOL) return error(-32602, "tools/call needs a tool name");
    if (!askSecret && name === REQUEST_SECRET_TOOL.name) return error(-32602, "There is no person to ask in this conversation.");
    if (!helpers && HELPER_TOOL_NAMES.some(tool => tool === name)) return error(-32602, "Helpers are available in Coding mode");
    let reply: AgentToolReply;
    try {
      reply = await callTool(name, message.params?.arguments);
    } catch {
      const args = message.params?.arguments;
      reply = name === "send_message" && args && typeof args === "object" && "text" in args
        ? { text: "delivery unknown: the host did not confirm delivery. Do not send it again." }
        : { text: "unavailable", isError: true };
    }
    return result({ content: [{ type: "text", text: reply.text }], ...(reply.isError ? { isError: true } : {}) });
  }
  if (method === "resources/list") return result({ resources: [] });
  if (method === "prompts/list") return result({ prompts: [] });
  return error(-32601, `Method not found: ${String(method)}`);
}

/** POST one tool call to the host. */
export function hostToolCaller(url: string, token: string): AgentToolCaller {
  return (name, args) =>
    new Promise<AgentToolReply>((resolve, reject) => {
      const body = JSON.stringify({ name, arguments: args ?? {} });
      const timeout = name === "check_helper" ? HELPER_WAIT_MAX_MS + 5_000 : 30_000;
      const req = http.request(
        url,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "content-length": Buffer.byteLength(body),
            authorization: `Bearer ${token}`,
          },
          timeout,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => chunks.push(chunk));
          res.on("error", reject);
          res.on("end", () => {
            const raw = Buffer.concat(chunks).toString("utf8");
            if (res.statusCode !== 200) {
              reject(new Error(`host answered ${res.statusCode}`));
              return;
            }
            try {
              const parsed = JSON.parse(raw) as AgentToolReply;
              resolve({ text: String(parsed.text ?? ""), ...(parsed.isError ? { isError: true } : {}) });
            } catch {
              reject(new Error("host sent an unreadable answer"));
            }
          });
        },
      );
      req.on("timeout", () => req.destroy(new Error(`host did not answer in ${timeout / 1_000} seconds`)));
      req.on("error", reject);
      req.end(body);
    });
}

/** Serve MCP over newline-delimited JSON on the given streams. */
export function serveAgentMcp(
  input: NodeJS.ReadableStream,
  output: NodeJS.WritableStream,
  callTool: AgentToolCaller,
  helpers: boolean | readonly AcpProvider[] = false,
  askSecret = true,
): Promise<void> {
  let buffer = "";
  const pending = new Set<Promise<void>>();
  const onLine = (line: string): void => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let message: JsonRpcMessage;
    try {
      message = JSON.parse(trimmed) as JsonRpcMessage;
    } catch {
      output.write(`${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })}\n`);
      return;
    }
    const request = handleAgentMcpMessage(message, callTool, helpers, askSecret).then(response => {
      if (response) output.write(`${JSON.stringify(response)}\n`);
    });
    pending.add(request);
    void request.finally(() => pending.delete(request));
  };
  input.setEncoding("utf8");
  input.on("data", (chunk: string) => {
    buffer += chunk;
    let at = buffer.indexOf("\n");
    while (at >= 0) {
      onLine(buffer.slice(0, at));
      buffer = buffer.slice(at + 1);
      at = buffer.indexOf("\n");
    }
  });
  return new Promise((resolve, reject) => {
    input.once("error", reject);
    input.once("end", () => {
      if (buffer) onLine(buffer);
      void Promise.all(pending).then(() => resolve(), reject);
    });
  });
}

if (require.main === module) {
  const url = process.env[AGENT_URL_ENV];
  const tokenFile = process.env[AGENT_TOKEN_FILE_ENV];
  let token: string | undefined;
  try {
    token = tokenFile ? fs.readFileSync(tokenFile, "utf8").trim() : undefined;
  } catch {
    // Revoked or never written: every call answers "unavailable".
  }
  const caller: AgentToolCaller = url && token
    ? hostToolCaller(url, token)
    : async () => ({ text: "unavailable", isError: true });
  const helperAgents = process.env[HELPER_AGENTS_ENV];
  void serveAgentMcp(process.stdin, process.stdout, caller, helperAgents !== undefined
    ? helperAgents.split(",").filter(isInternalProvider) : process.env.AFKPILOT_MCP_HELPERS === "1",
    process.env.AFKPILOT_MCP_NO_SECRET_ASK !== "1").then(
    () => process.stdout.write("", () => process.exit(0)),
    () => process.exit(1),
  );
}
