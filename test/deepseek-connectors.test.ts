import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import * as http from "node:http";
import { describe, expect, it } from "vitest";
import { prepareDeepSeekConnectors } from "../src/deepseek-connectors";

describe("DeepSeek connector startup checks", () => {
  it("waits for the stdio process to exit and resolves the executable before returning it", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-connector-"));
    try {
      const pidFile = path.join(root, "pid");
      const server = { name: "synthetic", command: "node", args: [path.join(__dirname, "fixtures/fake-deepseek-connector.cjs"), "ok", pidFile], env: [] };
      const checked = await prepareDeepSeekConnectors([server], root, process.env);
      expect(checked.leftOut).toEqual([]);
      expect(checked.servers).toHaveLength(1);
      expect(path.isAbsolute((checked.servers[0] as typeof server).command)).toBe(true);
      const pid = Number(fs.readFileSync(pidFile, "utf8"));
      expect(() => process.kill(pid, 0)).toThrow();
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it("checks HTTP initialization and tools discovery with the configured headers and releases the session", async () => {
    const methods: string[] = [];
    let headersMatched = true;
    const server = http.createServer(async (req, res) => {
      headersMatched &&= req.headers["x-synthetic"] === "synthetic-secret-sentinel";
      if (req.method === "DELETE") { methods.push("delete"); res.writeHead(204).end(); return; }
      if (req.method !== "POST") { res.writeHead(405).end(); return; }
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const { id, method, params } = JSON.parse(raw);
      methods.push(method);
      if (id === undefined) { res.writeHead(202).end(); return; }
      const result = method === "initialize" ? { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "synthetic", version: "1" } }
        : { tools: [] };
      res.writeHead(200, { "content-type": "application/json", "mcp-session-id": "synthetic-session" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id, result }));
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    try {
      const port = (server.address() as { port: number }).port;
      const connector = { type: "http" as const, name: "HTTP", url: `http://127.0.0.1:${port}/mcp`, headers: [{ name: "x-synthetic", value: "synthetic-secret-sentinel" }] };
      const checked = await prepareDeepSeekConnectors([connector], process.cwd(), {});
      expect(checked.leftOut).toEqual([]);
      expect(checked.servers.map(server => server.name)).toEqual(["HTTP"]);
      expect(headersMatched).toBe(true);
      expect(methods).toEqual(["initialize", "notifications/initialized", "tools/list", "delete"]);
    } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
  });

  it("leaves out a silent connector while admitting a ready sibling and closes both checks", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-connector-timeout-"));
    try {
      const connector = (name: string, mode: string) => ({ name, command: process.execPath,
        args: [path.join(__dirname, "fixtures/fake-deepseek-connector.cjs"), mode, path.join(root, name)], env: [] });
      const checked = await prepareDeepSeekConnectors([connector("silent", "slow"), connector("ready", "ok")], root, {});
      expect(checked.servers.map(server => server.name)).toEqual(["ready"]);
      expect(checked.leftOut).toEqual(["silent (didn't start)"]);
      for (const name of ["silent", "ready"]) {
        const pid = Number(fs.readFileSync(path.join(root, name), "utf8"));
        expect(() => process.kill(pid, 0)).toThrow();
      }
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  }, 12_000);
});
