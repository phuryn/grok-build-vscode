import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { grokCliNeedsShell } from "./cli-process";

export function codexHelperExecutable(cli: string) {
  const shell = grokCliNeedsShell(cli);
  return { file: shell ? `"${cli}"` : cli, shell };
}

/** Private app-server stdio for headless Codex helpers. */
export class CodexHelperServer {
  private readonly child;
  private readonly lines;
  private readonly closed: Promise<never>;
  private readonly exited: Promise<void>;
  private readonly pending = new Map<number, (reply: any) => void>();
  private nextId = 0;
  private ended = false;
  private closing?: Promise<void>;

  constructor(options: { cli: string; args: string[]; cwd: string; env?: NodeJS.ProcessEnv; exitMessage: string },
    receive: (message: any) => void) {
    const { file, shell } = codexHelperExecutable(options.cli);
    const child = this.child = spawn(file, ["app-server", "--listen", "stdio://", ...options.args], {
      cwd: options.cwd, env: options.env, windowsHide: true, shell, stdio: ["pipe", "pipe", "ignore"],
    });
    this.exited = new Promise(resolve => child.once("close", () => resolve()));
    this.closed = new Promise((_, reject) => {
      const fail = (error: unknown) => { this.ended = true; reject(error); };
      child.once("error", fail);
      child.once("exit", () => fail(new Error(options.exitMessage)));
      child.stdin.on("error", fail);
    });
    void this.closed.catch(() => {});
    this.lines = createInterface({ input: child.stdout });
    this.lines.on("line", line => {
      let message: any;
      try { message = JSON.parse(line); } catch { return; }
      if (typeof message?.method === "string") receive(message);
      else this.pending.get(message?.id)?.(message);
    });
  }

  send(payload: object): void {
    if (!this.ended && this.child.stdin.writable) this.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...payload }) + "\n");
  }

  async request(method: string, params = {}, signal?: AbortSignal): Promise<any> {
    const id = ++this.nextId;
    const response = new Promise<any>(resolve => this.pending.set(id, resolve));
    try {
      signal?.throwIfAborted();
      this.send({ id, method, params });
      const reply = await this.wait(response, signal);
      if (reply.error) throw new Error(reply.error.message || "Codex refused the request.");
      return reply.result;
    } finally { this.pending.delete(id); }
  }

  async wait<T>(response: Promise<T>, signal?: AbortSignal): Promise<T> {
    if (!signal) return Promise.race([response, this.closed]);
    signal.throwIfAborted();
    let abort!: () => void;
    const stopped = new Promise<never>((_, reject) => { abort = () => reject(signal.reason); });
    signal.addEventListener("abort", abort, { once: true });
    try { return await Promise.race([response, this.closed, stopped]); }
    finally { signal.removeEventListener("abort", abort); }
  }

  dispose(graceful = false): Promise<void> {
    return this.closing ??= this.close(graceful);
  }

  private async close(graceful: boolean): Promise<void> {
    this.lines.close();
    this.child.stdin.end();
    if (!graceful) { this.child.kill(); return; }
    const timer = setTimeout(() => {
      if (process.platform !== "win32" || !this.child.pid) { this.child.kill(); return; }
      const kill = spawn("taskkill", ["/PID", String(this.child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
      kill.once("error", () => this.child.kill());
      kill.once("exit", code => { if (code !== 0) this.child.kill(); });
    }, 1_000);
    try { await this.exited; }
    finally { clearTimeout(timer); }
  }
}
