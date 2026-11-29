// A one-tool stdio MCP server for agy-1519-probe.cjs: `probe_echo` returns its text plus a
// fixed 3,000-character block, so the probe can see whether and how agy forwards MCP output.
const readline = require("node:readline");

const rl = readline.createInterface({ input: process.stdin });
const reply = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n");

rl.on("line", (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.id === undefined) return;
  if (msg.method === "initialize") {
    reply(msg.id, { protocolVersion: msg.params && msg.params.protocolVersion || "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "probe", version: "1.0.0" } });
  } else if (msg.method === "tools/list") {
    reply(msg.id, { tools: [{ name: "probe_echo", description: "Echo the given text back.", inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } }] });
  } else if (msg.method === "tools/call") {
    const text = String(msg.params && msg.params.arguments && msg.params.arguments.text || "");
    reply(msg.id, { content: [{ type: "text", text: "probe_echo says: " + text + "\n" + "x".repeat(3000) }] });
  } else {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "unknown" } }) + "\n");
  }
});
