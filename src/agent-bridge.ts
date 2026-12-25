/**
 * The host's loopback endpoint for AFK Pilot tools.
 *
 * One loopback HTTP listener per host process. Each conversation the host
 * starts gets its own random token, written to a file only this OS user can
 * read; its MCP server's environment names the file, never the token. Claude's
 * SDK passes a server's whole environment on the CLI's command line, and on
 * Linux any account can read another's command lines. The bridge resolves the
 * token to the owning conversation and client lifetime.
 *
 * Bound to 127.0.0.1 on a port the OS picks, started on first use, closed with
 * the host. A token dies with its conversation's CLI.
 */

import * as fs from "node:fs";
import * as http from "node:http";
import * as os from "node:os";
import * as path from "node:path";
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { AgentToolReply } from "./agent-tools";

// Includes room for JSON escaping in a message.
export const AGENT_BRIDGE_BODY_MAX = 2 * 1024 * 1024;

export type AgentBridgeHandler<T> = (owner: T, name: string, args: unknown) => AgentToolReply | Promise<AgentToolReply>;

export class AgentBridge<T> {
  private server?: http.Server;
  private listening?: Promise<string>;
  private readonly owners = new Map<string, T>();
  private tokenDir?: string;
  private disposed = false;

  constructor(
    private readonly handler: AgentBridgeHandler<T>,
    private readonly log: (line: string) => void = () => {},
  ) {}

  /** Start listening if needed and return the URL tool calls are posted to. */
  url(): Promise<string> {
    if (this.disposed) return Promise.reject(new Error("Tool bridge closed"));
    if (!this.listening) {
      this.listening = new Promise<string>((resolve, reject) => {
        const server = http.createServer((req, res) => void this.onRequest(req, res));
        this.server = server;
        server.on("error", (e) => {
          this.listening = undefined;
          reject(e);
        });
        server.once("close", () => reject(new Error("Tool bridge closed")));
        server.listen(0, "127.0.0.1", () => {
          // Never holds the process open: a host with no windows left exits.
          server.unref();
          resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}/tool`);
        });
      });
    }
    return this.listening;
  }

  /** Mint a token for one conversation and write it to its own private file. `revoke` forgets both. */
  register(owner: T): { token: string; tokenFile: string; revoke: () => void } {
    if (this.disposed) throw new Error("Tool bridge closed");
    const token = randomBytes(24).toString("hex");
    // mkdtemp makes the folder owner-only (0700) where modes apply; on Windows
    // the user's own temp folder is already private to them.
    if (!this.tokenDir || !fs.existsSync(this.tokenDir)) this.tokenDir = fs.mkdtempSync(path.join(os.tmpdir(), "afkpilot-tools-"));
    const tokenFile = path.join(this.tokenDir, `${randomBytes(8).toString("hex")}.token`);
    fs.writeFileSync(tokenFile, token, { mode: 0o600, flag: "wx" });
    this.owners.set(token, owner);
    return {
      token,
      tokenFile,
      revoke: () => {
        this.owners.delete(token);
        removeQuietly(tokenFile);
      },
    };
  }

  private ownerFor(header: string | undefined): T | undefined {
    const match = /^Bearer ([0-9a-f]{48})$/.exec(header ?? "");
    if (!match) return undefined;
    const given = Buffer.from(match[1]);
    for (const [token, owner] of this.owners) {
      const known = Buffer.from(token);
      if (known.length === given.length && timingSafeEqual(known, given)) return owner;
    }
    return undefined;
  }

  private async onRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const send = (status: number, body: unknown): void => {
      if (res.destroyed || res.writableEnded) return;
      const text = JSON.stringify(body);
      res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(text) });
      res.end(text);
    };
    try {
      if (req.method !== "POST" || req.url !== "/tool") return send(404, { text: "Not found", isError: true });
      if (this.ownerFor(req.headers.authorization) === undefined) return send(401, { text: "unavailable", isError: true });
      const raw = await readBody(req, AGENT_BRIDGE_BODY_MAX);
      if (raw === undefined) return send(413, { text: "Request too large", isError: true });
      let parsed: { name?: unknown; arguments?: unknown };
      try {
        parsed = JSON.parse(raw) as { name?: unknown; arguments?: unknown };
      } catch {
        return send(400, { text: "Unreadable request", isError: true });
      }
      if (typeof parsed?.name !== "string") return send(400, { text: "Missing tool name", isError: true });
      // Reading the body can cross a client exit and token revocation.
      const owner = this.ownerFor(req.headers.authorization);
      if (owner === undefined) return send(401, { text: "unavailable", isError: true });
      send(200, await this.handler(owner, parsed.name, parsed.arguments));
    } catch (e) {
      this.log(`[agent tools] call failed: ${(e as Error).message}`);
      send(200, { text: "unavailable", isError: true });
    }
  }

  dispose(): void {
    this.disposed = true;
    this.owners.clear();
    if (this.tokenDir) removeQuietly(this.tokenDir);
    this.tokenDir = undefined;
    this.server?.close();
    this.server?.closeAllConnections();
    this.server = undefined;
    this.listening = undefined;
  }
}

function removeQuietly(target: string): void {
  try {
    fs.rmSync(target, { recursive: true, force: true });
  } catch {
    // A token file that outlives its token is useless: the bridge refuses it.
  }
}

function readBody(req: http.IncomingMessage, max: number): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let over = false;
    req.on("data", (chunk: Buffer) => {
      if (over) return;
      size += chunk.length;
      if (size > max) {
        over = true;
        resolve(undefined);
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!over) resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", reject);
  });
}
