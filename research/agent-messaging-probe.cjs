// After compilation: node research/agent-messaging-probe.cjs [app root] [Electron executable]
// App root can be the extracted VSIX's extension folder or the desktop app.asar.
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const path = require("node:path");
const readline = require("node:readline");
const { AgentBridge } = require("../out/agent-bridge.js");
const { agentMcpEntry } = require("../out/agent-mcp.js");

async function main() {
  const [appRoot, executable] = process.argv.slice(2);
  const target = { handle: "probe-target", title: "Client", harness: "Codex", project: "App", machine: "Probe", state: "working" };
  const calls = [];
  const bridge = new AgentBridge((owner, name, args) => {
    calls.push({ owner, name, args });
    return name === "list_sessions" ? { text: JSON.stringify([target]) } : { text: "waiting for approval" };
  });
  let child;
  let timeout;
  try {
    const url = await bridge.url();
    const { token } = bridge.register("probe-source");
    const entry = agentMcpEntry(url, token);
    if (appRoot) entry.args[0] = path.resolve(appRoot, "out", path.basename(entry.args[0]));
    child = spawn(executable ?? require("electron"), entry.args, {
      env: { ...process.env, ...Object.fromEntries(entry.env.map(({ name, value }) => [name, value])) },
      windowsHide: true,
      stdio: ["pipe", "pipe", "inherit"],
    });
    child.stdin.on("error", () => {});
    const exited = once(child, "exit");
    // Install the rejection handler before waiting for a line from stdout.
    void exited.catch(() => {});
    await once(child, "spawn");
    const lines = readline.createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    let id = 0;
    async function request(method, params) {
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) + "\n");
      const { value, done } = await lines.next();
      assert.equal(done, false, "The MCP process closed stdout");
      const reply = JSON.parse(value);
      assert.equal(reply.id, id);
      assert.ok(reply.result, JSON.stringify(reply));
      return reply.result;
    }
    const run = async () => {
      const init = await request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "probe", version: "1" } });
      assert.equal(init.serverInfo.name, entry.name);
      child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
      const listed = await request("tools/list");
      assert.deepEqual(listed.tools.map((tool) => tool.name), ["list_sessions", "send_message"]);
      const list = await request("tools/call", { name: "list_sessions", arguments: {} });
      assert.deepEqual(JSON.parse(list.content[0].text), [target]);
      const args = { handle: target.handle, text: "The client can use the updated response shape." };
      const sent = await request("tools/call", { name: "send_message", arguments: args });
      assert.equal(sent.content[0].text, "waiting for approval");
      assert.deepEqual(calls, [
        { owner: "probe-source", name: "list_sessions", args: {} },
        { owner: "probe-source", name: "send_message", args },
      ]);
      child.stdin.end();
      assert.deepEqual(await exited, [0, null]);
    };
    await Promise.race([
      run(),
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error("MCP probe timed out")), 15_000);
      }),
    ]);
    console.log("MCP handshake, tools/list, list_sessions and send_message passed.");
  } finally {
    clearTimeout(timeout);
    child?.kill();
    bridge.dispose();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
