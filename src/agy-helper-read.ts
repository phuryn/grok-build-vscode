import { execFile, spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { isAgyCredentialError, isAgyRejectedCredentialText } from "./agy-backend";
import { resolveAcpTimeouts } from "./acp-timeout";
import { runGit } from "./git-run";
import { pathIsInside } from "./worktree";

export const AGY_READ_UNAVAILABLE = "Antigravity read helpers require a native agy 1.6.4 or later with private headless sessions and permission overrides.";
const FLAGS = ["settings", "print", "input-format", "output-format", "print-timeout", "conversation", "model", "effort",
  "agent", "add-dir", "no-server", "disable-slash-commands", "log-file"];
const DENY = ["write_file(*)", "command(*)", "read_url(*)", "execute_url(*)", "mcp(*)"];
const START_TIMEOUT_MS = 60_000;
const ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const probes = new Map<string, { stamp: string; supported: Promise<boolean> }>();
const exec = promisify(execFile);

function command(cli: string, args: string[], env: NodeJS.ProcessEnv) {
  return /\.[cm]?js$/i.test(cli)
    ? { file: process.execPath, args: [cli, ...args], env: { ...env, ELECTRON_RUN_AS_NODE: "1" } }
    : { file: cli, args, env };
}

export async function agySupportsReadHelper(cli: string): Promise<boolean> {
  // Use native executables on Windows. Inline JSON cannot safely pass through a batch shim.
  if (process.platform === "win32" && /\.(?:cmd|bat)$/i.test(cli)) return false;
  const stat = await fs.stat(cli).catch(() => undefined);
  if (!stat?.isFile()) return false;
  const stamp = `${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
  const cached = probes.get(cli);
  if (cached?.stamp === stamp) return cached.supported;
  const call = (arg: string) => {
    const spec = command(cli, [arg], { ...process.env, AGY_CLI_DISABLE_AUTO_UPDATE: "1" });
    const child = exec(spec.file, spec.args, { env: spec.env, timeout: 10_000, windowsHide: true });
    child.child.stdin?.end();
    return child;
  };
  const supported = Promise.all([call("--help"), call("--version")]).then(([help, version]) => {
    // The policy also depends on the custom agent's tool and customization
    // controls, which have no individual CLI flags to probe.
    const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version.stdout.trim());
    if (!match) return false;
    const [major, minor, patch] = match.slice(1).map(Number);
    if (major < 1 || major === 1 && (minor < 6 || minor === 6 && patch < 4)) return false;
    const flags = new Set((help.stdout + help.stderr).match(/--[a-z][a-z-]+/g));
    return FLAGS.every(flag => flags.has(`--${flag}`));
  }).catch(() => {
    if (probes.get(cli)?.supported === supported) probes.delete(cli);
    return false;
  });
  probes.set(cli, { stamp, supported });
  return supported;
}

interface AgyReadOptions {
  cli: string;
  cwd: string;
  env: NodeJS.ProcessEnv;
  key?: string;
  signal: AbortSignal;
  hideSession: (id: string) => void;
  /** Silence before the turn or the start counts as hung. */
  timeoutMs?: number;
}

/** Separate from ACP, whose Plan mode can write in trusted workspaces. */
export class AgyReadHelper extends EventEmitter {
  sessionId?: string;
  currentModelId?: string;
  currentReasoningEffort?: string;
  lastPromptStopReason?: string;
  private readonly agent = `afk-reader-${randomUUID()}`;
  private model?: string;
  private folder?: string;
  private active?: Promise<void>;
  private readonly abort = new AbortController();
  private readonly signal: AbortSignal;

  constructor(private readonly options: AgyReadOptions) {
    super();
    this.signal = AbortSignal.any([options.signal, this.abort.signal]);
  }

  async start(model?: string, effort?: string): Promise<void> {
    if (!await agySupportsReadHelper(this.options.cli)) throw new Error(AGY_READ_UNAVAILABLE);
    this.signal.throwIfAborted();
    const temp = await fs.realpath(os.tmpdir());
    if (pathIsInside(temp, await fs.realpath(this.options.cwd))) {
      throw new Error("Antigravity needs a temporary folder outside the project for its read helper.");
    }
    this.folder = await fs.mkdtemp(path.join(temp, "afk-agy-read-"));
    const agents = path.join(this.folder, ".agents", "agents");
    await fs.mkdir(agents, { recursive: true });
    // The URL deny rules do not cover search_web. The allowlist also excludes
    // workflows, scheduled commands, delegation, and browser tools.
    await fs.writeFile(path.join(agents, `${this.agent}.md`), [
      "---",
      `name: ${this.agent}`,
      "description: Read local project files for a review.",
      "mainAgent: true",
      "subagent: false",
      "inheritCustomizations: false",
      "inheritMcp: false",
      "excludeDefaultComponents: true",
      "tools: [view_file, list_dir, grep_search, find_by_name]",
      "---",
      "Inspect the project using your file tools. Give your findings to the caller.",
      "",
    ].join("\n"));
    this.model = this.currentModelId = model;
    this.currentReasoningEffort = effort;
    if (!model || !effort) await this.run(this.folder);
  }

  isCredentialError(error: unknown): boolean { return isAgyCredentialError(error); }

  prompt(text: string): Promise<void> {
    if (!this.folder || this.active) throw new Error("Antigravity's read helper is not ready.");
    this.lastPromptStopReason = undefined;
    this.active = this.run(this.folder, text).finally(() => { this.active = undefined; });
    return this.active;
  }

  async dispose(): Promise<void> {
    this.abort.abort();
    await this.active?.catch(() => {});
    const folder = this.folder;
    this.folder = undefined;
    if (folder) await fs.rm(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }

  private async run(folder: string, text?: string): Promise<void> {
    const { cli, cwd, key } = this.options;
    const signal = this.signal;
    const modelQuery = text === undefined;
    // Some model/tool configurations only expose a file reader. Supply names
    // so it can discover files and read current contents in the live project.
    const files = modelQuery ? "" : await projectFiles(cwd, signal);
    signal.throwIfAborted();
    const env: NodeJS.ProcessEnv = { ...this.options.env, AGY_CLI_DISABLE_AUTO_UPDATE: "1", AGY_CLI_NONINTERACTIVE_HEADLESS: "1" };
    for (const name of Object.keys(env)) {
      if (/^(?:GEMINI_API_KEY|GOOGLE_API_KEY|AGY_ADC_AUTH)$/i.test(name)) delete env[name];
    }
    if (key) env.GEMINI_API_KEY = key;
    const settings = { modelProvider: key ? "gemini" : "", agentMode: "", toolPermission: "request-review",
      permissions: { deny: DENY } };
    const spec = command(cli, [
      "--no-server", "--settings", JSON.stringify(settings),
      "--log-file", process.platform === "win32" ? "NUL" : "/dev/null",
      "--agent", this.agent, "--add-dir", cwd,
      ...(this.model ? ["--model", this.model] : []),
      ...(this.currentReasoningEffort ? ["--effort", this.currentReasoningEffort] : []),
      ...(this.sessionId ? ["--conversation", this.sessionId] : []),
      ...(modelQuery ? ["--print", "/model", "--output-format", "json", "--print-timeout", "15s"]
        : ["--disable-slash-commands", "--input-format", "stream-json", "--output-format", "stream-json"]),
    ], env);
    const child = spawn(spec.file, spec.args, {
      cwd: folder, env: spec.env, windowsHide: true, detached: process.platform !== "win32",
    });
    const lines = createInterface({ input: child.stdout });
    let response: { status?: string; response?: string; error?: string; denied_actions?: unknown[]; conversation_id?: string } | undefined;
    const refusals = new Set<string>();
    // At once, so a stopped helper still shows what was declined.
    const refuse = (message: string) => {
      const refusal = this.redact(message).slice(0, 2_000);
      if (refusals.has(refusal)) return;
      refusals.add(refusal);
      this.emit("helperRefused", refusal);
    };
    let failure: Error | undefined;
    let stderr = "";
    let initialized = false;
    let stopping: Promise<void> | undefined;
    const stop = (error: Error) => {
      failure ??= error;
      stopping ??= stopTree(child);
    };
    const onAbort = () => stop(new Error("Antigravity's read helper was stopped."));
    const onPipeError = () => stop(new Error("Antigravity closed its read helper input."));
    const startupTimer = setTimeout(() => {
      if (!initialized) stop(new Error("Antigravity did not start its read helper in time."));
    }, Math.min(modelQuery ? 20_000 : START_TIMEOUT_MS, this.options.timeoutMs ?? START_TIMEOUT_MS));
    // As for every other agent, only silence counts as hung. A review can take
    // many minutes.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(() => stop(new Error("Antigravity's read helper timed out.")),
        this.options.timeoutMs ?? resolveAcpTimeouts().promptIdleTimeoutMs);
    };
    alive();
    try {
      const code = await new Promise<number | null>(resolve => {
        child.once("close", resolve);
        child.once("error", () => { failure ??= new Error("Could not start Antigravity's read helper."); });
        child.stdin.on("error", onPipeError);
        child.stderr.setEncoding("utf8").on("data", chunk => { stderr = (stderr + chunk).slice(-8_192); });
        lines.on("line", line => {
          alive();
          let data;
          try { data = JSON.parse(line); } catch { return; }
          if (modelQuery) {
            const model = data?.command?.name === "model" ? data.command.data : undefined;
            if (data?.status === "SUCCESS" && typeof model?.id === "string" && typeof model.effort === "string") {
              const suffix = `-${model.effort}`;
              const family = model.id.endsWith(suffix) ? model.id.slice(0, -suffix.length) : model.id;
              this.currentModelId = this.redact(family);
              this.model ??= family;
              this.currentReasoningEffort ??= model.effort;
            }
            return;
          }
          if (data?.event === "result") response = data.result;
          if (data?.event === "step_update" && data.step_update?.state === "ERROR") {
            const message = data.step_update.tool_info?.error?.message;
            if (typeof message === "string" && /permission denied|needs approval/i.test(message)) {
              refuse(message);
            }
          }
          if (data?.event !== "init" || initialized || failure) return;
          if (data.init?.agent !== this.agent || typeof data.conversation_id !== "string"
            || !ID.test(data.conversation_id) || this.sessionId && data.conversation_id !== this.sessionId) {
            stop(new Error("Antigravity could not confirm the private read helper session."));
            return;
          }
          try {
            if (!this.sessionId) this.options.hideSession(data.conversation_id);
            this.sessionId = data.conversation_id;
            if (typeof data.init.model === "string" && data.init.model) this.currentModelId = this.redact(data.init.model);
            initialized = true;
            child.stdin.end(JSON.stringify({ event: "user", message: { content:
              `Project folder: ${cwd}\n${files ? `Project file names:\n${files}\n` : ""}\n${text}` } }) + "\n");
          } catch {
            stop(new Error("Antigravity could not hide the read helper session."));
          }
        });
        signal.addEventListener("abort", onAbort, { once: true });
        if (signal.aborted) onAbort();
        else if (modelQuery) child.stdin.end();
      });
      signal.throwIfAborted();
      if (modelQuery) return;
      const error = typeof response?.error === "string" ? response.error : "";
      if (isAgyCredentialError(stderr) || isAgyCredentialError(error) || isAgyRejectedCredentialText(error)
        || /\bAPI_KEY_(?:INVALID|EXPIRED)\b/.test(error)) {
        throw new Error("Antigravity is not signed in.");
      }
      if (failure) throw failure;
      if (code !== 0 || !initialized || response?.status !== "SUCCESS" || response.conversation_id !== this.sessionId) {
        throw new Error("Antigravity did not complete its read helper turn. Check the installed CLI, model and effort.");
      }
      if (!refusals.size && Array.isArray(response.denied_actions)) {
        for (const denied of response.denied_actions) {
          const detail = typeof denied === "string" ? denied : JSON.stringify(denied);
          refuse(detail || "Antigravity declined a tool request.");
        }
      }
      if (typeof response.response === "string") this.emit("messageChunk", this.redact(response.response));
      this.lastPromptStopReason = "end_turn";
    } finally {
      clearTimeout(startupTimer);
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      lines.close();
      await stopping;
    }
  }

  private redact(value: string): string {
    return this.options.key ? value.split(this.options.key).join("[redacted]") : value;
  }
}

async function projectFiles(cwd: string, signal: AbortSignal): Promise<string> {
  const git = await runGit(cwd, ["-c", "core.fsmonitor=false", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { signal, maxBytes: 512_000 });
  if (git.ok) return [...new Set(git.stdout.split("\0"))].filter(Boolean).join("\n").slice(0, 64_000);
  const files: string[] = [];
  const dirs = [""];
  for (const dir of dirs) {
    signal.throwIfAborted();
    const entries = await fs.readdir(path.join(cwd, dir), { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const name = path.join(dir, entry.name);
      if (entry.isFile()) files.push(name);
      if (entry.isDirectory() && entry.name !== ".git" && entry.name !== "node_modules") dirs.push(name);
      if (files.length + dirs.length >= 2_000) return files.join("\n").slice(0, 64_000);
    }
  }
  return files.join("\n").slice(0, 64_000);
}

async function stopTree(child: ChildProcess): Promise<void> {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform !== "win32") {
    try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
    return;
  }
  const taskkill = path.win32.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe");
  await exec(taskkill, ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, timeout: 5_000 })
    .catch(() => { child.kill(); });
}
