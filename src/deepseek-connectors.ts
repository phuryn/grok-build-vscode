import * as path from "node:path";
import { createRequire } from "node:module";
import { findCliOnPath, isCliFile } from "./cli-path";
import { bundledMcpRemoteArgs, connectorById, type AcpMcpServer, type AcpMcpStdioServer } from "./mcp-connectors";
import { AGENT_MCP_SERVER_NAME } from "./agent-tools";

// Both installed hosts ship the connector runtime at this location. Resolve
// its client SDK there; the source checkout can also resolve the locked SDK
// through normal Node module lookup before compile has staged the runtime.
const connectorRequire = createRequire(bundledMcpRemoteArgs([])[0]);
const { Client } = connectorRequire("@modelcontextprotocol/sdk/client/index.js") as typeof import("@modelcontextprotocol/sdk/client/index.js");
const { StdioClientTransport } = connectorRequire("@modelcontextprotocol/sdk/client/stdio.js") as typeof import("@modelcontextprotocol/sdk/client/stdio.js");
const { StreamableHTTPClientTransport } = connectorRequire("@modelcontextprotocol/sdk/client/streamableHttp.js") as typeof import("@modelcontextprotocol/sdk/client/streamableHttp.js");

const CHECK_MS = 3_000;
// Our own server never waits for a sign-in or a network. A busy PC can still
// take several seconds to start and end its process.
const OWN_CHECK_MS = 20_000;

export function connectorLabel(server: AcpMcpServer): string {
  if (server.name === AGENT_MCP_SERVER_NAME) return "Helpers and messages between chats";
  return connectorById(server.name)?.name ?? (server.name.replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, 100) || "Unnamed connector");
}

function resolveCommand(server: AcpMcpStdioServer, cwd: string, env: NodeJS.ProcessEnv): string | undefined {
  const command = server.command;
  if (path.isAbsolute(command) || /[/\\]/.test(command)) {
    const absolute = path.resolve(cwd, command);
    return isCliFile(absolute) ? absolute : undefined;
  }
  // Only a bare executable name may reach the locator's POSIX lookup fallback.
  if (!/^[\w.\-]+$/.test(command)) return undefined;
  const found = findCliOnPath(command, env, process.platform);
  return found && path.resolve(cwd, found);
}

function processGone(pid: number | null): boolean {
  if (pid === null) return true;
  try { process.kill(pid, 0); return false; }
  catch (error) { return (error as NodeJS.ErrnoException).code === "ESRCH"; }
}

/** Use the same startup handshake and initial tool discovery that dsh needs.
 * No tool calls, output logging, or auth dialogs. A failed check is local to
 * its connector. A successful child must be gone before it can be mounted. */
async function checkConnector(server: AcpMcpServer, cwd: string, env: NodeJS.ProcessEnv, signal?: AbortSignal): Promise<boolean> {
  const checkMs = server.name === AGENT_MCP_SERVER_NAME ? OWN_CHECK_MS : CHECK_MS;
  const deadline = AbortSignal.timeout(checkMs);
  const checkSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const client = new Client({ name: "AFK Pilot", version: "1" });
  // dsh 0.2.1-rc.5 scrubs these inherited names before adding the explicitly
  // configured environment. Match that boundary for the check as well.
  const inherited = Object.fromEntries(Object.entries(env).filter(([name, value]) => value !== undefined
    && !/KEY|PASSWORD|SECRET|TOKEN|^DSH_|^VSCODE_|^NODE_OPTIONS$|^ELECTRON_RUN_AS_NODE$/i.test(name))) as Record<string, string>;
  const transport = "type" in server
    ? new StreamableHTTPClientTransport(new URL(server.url), {
      requestInit: { headers: Object.fromEntries(server.headers.map(h => [h.name, h.value])) },
      fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.any([checkSignal, ...(init?.signal ? [init.signal] : [])]) }),
    })
    : new StdioClientTransport({ command: server.command, args: server.args, cwd,
      env: { ...inherited, ...Object.fromEntries(server.env.map(e => [e.name, e.value])) }, stderr: "ignore" });
  let passed = false;
  let pid: number | null = null;
  let closed = false;
  let confirmClosed!: () => void;
  const closedPromise = new Promise<void>(resolve => { confirmClosed = resolve; });
  // The SDK starts an unawaited close when initialize fails. Join that same
  // close rather than accidentally returning while its child still holds the
  // workspace (the transport clears its process handle before waiting).
  const closeTransport = transport.close.bind(transport);
  let closing: Promise<void> | undefined;
  transport.close = () => closing ??= closeTransport();
  try {
    checkSignal.throwIfAborted();
    const connecting = client.connect(transport, { signal: checkSignal, timeout: checkMs });
    if (transport instanceof StdioClientTransport) {
      pid = transport.pid;
      const onclose = transport.onclose;
      transport.onclose = () => { closed = true; confirmClosed(); onclose?.(); };
    }
    await connecting;
    if (client.getServerCapabilities()?.tools) await client.listTools(undefined, { signal: checkSignal, timeout: checkMs });
    passed = true;
  } catch { /* Connector diagnostics can contain credentials. */ }
  finally {
    try {
      if (transport instanceof StreamableHTTPClientTransport && transport.sessionId) await transport.terminateSession();
    } catch { passed = false; }
    try { await client.close(); } catch { passed = false; }
    try { await transport.close(); } catch { passed = false; }
    // The SDK's bounded close can return just after sending SIGKILL.
    if (pid !== null && !closed) await Promise.race([closedPromise, new Promise(resolve => setTimeout(resolve, 250))]);
    if (pid !== null && (!closed || !processGone(pid))) passed = false;
  }
  return passed && !checkSignal.aborted;
}

export async function prepareDeepSeekConnectors(servers: readonly AcpMcpServer[], cwd: string, env: NodeJS.ProcessEnv, signal?: AbortSignal) {
  const checked = await Promise.all(servers.map(async server => {
    try {
      if (!("type" in server)) {
        const command = resolveCommand(server, cwd, { ...env, ...Object.fromEntries(server.env.map(e => [e.name, e.value])) });
        if (!command) return { label: connectorLabel(server), reason: "command not found" };
        server = { ...server, command };
      } else if (!/^https?:$/.test(new URL(server.url).protocol)) {
        return { label: connectorLabel(server), reason: "unsupported address" };
      }
      if (await checkConnector(server, cwd, env, signal)) return { server };
    } catch { /* Malformed declarations are also left out. */ }
    return { label: connectorLabel(server), reason: "didn't start" };
  }));
  return {
    servers: checked.flatMap(result => result.server ? [result.server] : []),
    leftOut: checked.flatMap(result => result.label ? [`${result.label} (${result.reason})`] : []),
  };
}
