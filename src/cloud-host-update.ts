import type { HostMsg } from "./protocol";
import { existsSync, promises as fs, readFileSync } from "node:fs";
import * as path from "node:path";
import { agentAwaitsPermission } from "./agent-helper-policy";

// Restart-safe BOOT function defined in grok-remote/src/pool-bootstrap.ts.
export const CLOUD_UPDATE_BOOT_MARKER = "cleanup_display";
export function cloudHostBootSupportsUpdate(home: string): boolean {
  try { return readFileSync(path.join(home, "afkpilot-boot.sh"), "utf8").includes(CLOUD_UPDATE_BOOT_MARKER); }
  catch { return false; }
}

export function hostUpdateFiles(home: string, env: NodeJS.ProcessEnv = process.env) {
  // Older service launchers already export APPDIR. A server installation in
  // the same home alone must never opt another host into restarting.
  const legacy = path.join(home, ".local", "share", "afk-pilot-server");
  const server = env.GROK_SERVER_UPDATE_DIR ||
    (env.APPDIR === path.join(legacy, "squashfs-root") ? legacy : undefined);
  if (server) {
    if (!path.isAbsolute(server) || !existsSync(path.join(server, "owner")) || !existsSync(path.join(server, "run"))) return;
    return {
      server: true, app: server, asset: path.join(server, "asset"),
      removeStamps: async () => {
        const agents = path.join(server, "agents");
        const names = await fs.readdir(agents).catch(error => {
          if (error.code === "ENOENT") return [];
          throw error;
        });
        for (const name of names) if (name.endsWith(".checked")) await removeStamp(path.join(agents, name));
        await removeStamp(path.join(server, "host-checked"));
      },
    };
  }
  if (!cloudHostBootSupportsUpdate(home)) return;
  const app = path.join(home, "afkpilot");
  return { server: false, app, asset: path.join(app, ".afkpilot-asset"), removeStamps: () => removeCloudHostUpdateStamps(home) };
}

export const CLOUD_WORKFLOW_SILENCE_MS = 30 * 60_000;
export const CLOUD_AGENT_QUIET_MS = 90_000;

/** Latest frame wins per run and per session; a lost completion cannot block forever. */
export function cloudLiveWorkflowRuns(sessions: Iterable<{ buffer: readonly HostMsg[] }>,
  receivedAt: WeakMap<object, number>, now: number): number {
  let count = 0;
  for (const session of sessions) {
    const latest = new Map<string, Extract<HostMsg, { type: "runProgress" }>>();
    for (const message of session.buffer) {
      if (message.type === "runProgress" && message.update.kind === "workflow") latest.set(message.update.id, message);
    }
    for (const message of latest.values()) {
      const at = receivedAt.get(message);
      if (!message.update.done && at !== undefined && now - at < CLOUD_WORKFLOW_SILENCE_MS) count++;
    }
  }
  return count;
}

async function removeStamp(stamp: string): Promise<void> {
  try { await fs.unlink(stamp); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
}

/** BOOT rechecks the host and reinstalls agent CLIs after this handoff. */
export async function removeCloudHostUpdateStamps(home: string): Promise<void> {
  await removeStamp(path.join(home, "afkpilot", ".afkpilot-host-checked"));
  await removeStamp(path.join(home, ".afkpilot-agents-updated"));
}

export type CloudHostUpdateState = Extract<HostMsg, { type: "cloudHostUpdateState" }>;
const HOUR = 3_600_000;
const CLIENT_THROTTLE = 300_000;

export interface CloudHostUpdateAttempt { target: string; at: number }

export function parseCloudHostUpdateAttempt(record: string): CloudHostUpdateAttempt | null {
  try {
    const value = JSON.parse(record);
    return version(value?.target) && Number.isSafeInteger(value.at) && value.at >= 0
      ? { target: value.target, at: value.at } : null;
  } catch { return null; }
}

function version(value: unknown): string | null {
  return typeof value === "string" && /^\d+\.\d+\.\d+$/.test(value)
    && value.split(".").every((n) => Number.isSafeInteger(Number(n))) ? value : null;
}

export function installedCloudHostVersion(record: string | null | undefined): string | null {
  const match = record?.trim().match(/(?:^|\/)Grok-Build-Desktop-(\d+\.\d+\.\d+)-linux-x86_64\.AppImage$/);
  return version(match?.[1]);
}

export function compareCloudVersions(a: string, b: string): number {
  const left = a.split(".").map(Number), right = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (left[i] !== right[i]) return left[i] - right[i];
  return 0;
}

export function cloudUpdateMandatory(installed: string | null, latest: string | null, floor: unknown): boolean {
  const validFloor = version(floor);
  return !!(installed && latest && validFloor
    && compareCloudVersions(installed, validFloor) < 0
    && compareCloudVersions(validFloor, latest) <= 0);
}

export interface CloudUpdateSession {
  turnToken?: object;
  pendingPermissions: { size: number; keys(): Iterable<unknown> };
  pendingQuestions: { size: number };
  pendingExitPlans: { size: number };
  priming: boolean;
  queuedSends: readonly unknown[];
  agentMessages?: { hasMessages: boolean };
}

interface CloudHostActivity<S> {
  server?: boolean;
  runningCommand?: true | S;
  signingIn?: boolean;
  admittedWork?: number;
  liveWorkflow?: true | S;
  backgroundWork?: S;
  lastAgentActivity?: number;
  now?: number;
  describeSession?: (session: S) => { agent: string; title: string };
}

/** Automatic restarts require no blocker, including in background sessions. */
export function cloudHostBusyReason<S extends CloudUpdateSession>(sessions: Iterable<S>, {
  server, runningCommand, signingIn, admittedWork = 0, liveWorkflow, backgroundWork, lastAgentActivity = -Infinity, now = 0, describeSession,
}: CloudHostActivity<S> = {}): string | null {
  const inConversation = (title?: string) => title ? ` in “${title}”` : "";
  const sessionReason = (s: S, action: string) => {
    const info = describeSession?.(s);
    return `${info?.agent || "An agent"} ${action}${inConversation(info?.title)}.`;
  };
  for (const s of sessions) {
    if (agentAwaitsPermission(s)) return sessionReason(s, "is waiting for your approval");
    if (s.pendingQuestions.size) return sessionReason(s, "is waiting for your answer");
    if (s.pendingExitPlans.size) return sessionReason(s, "is waiting for you to review its plan");
    if (s.turnToken) return sessionReason(s, "is working");
    if (s.priming) return sessionReason(s, "is starting");
    if (s.pendingPermissions.size) return "A helper request is waiting for your answer.";
    if (s.queuedSends.length) {
      const info = describeSession?.(s);
      return `A message${info?.agent ? ` to ${info.agent}` : ""} is queued to send${inConversation(info?.title)}.`;
    }
    // Held in memory only, so a restart would lose it.
    if (s.agentMessages?.hasMessages) return sessionReason(s, "has a message from another agent waiting");
  }
  if (runningCommand) {
    const info = runningCommand === true ? undefined : describeSession?.(runningCommand);
    return `A command ${info?.agent || "an agent"} started is still running${inConversation(info?.title)}.`;
  }
  if (signingIn) return "Sign-in is in progress.";
  if (liveWorkflow) {
    const info = liveWorkflow === true ? undefined : describeSession?.(liveWorkflow);
    return `A ${info?.agent ? info.agent + " " : ""}workflow is running${inConversation(info?.title)}.`;
  }
  if (backgroundWork) return sessionReason(backgroundWork, "is working in the background");
  if (admittedWork > 0) return server ? "AFK Pilot is finishing work in progress." : "The cloud host is finishing work in progress.";
  if (now - lastAgentActivity < CLOUD_AGENT_QUIET_MS) {
    return "Waiting for 90 seconds of quiet after the last agent activity.";
  }
  return null;
}

interface Options {
  server?: boolean;
  installed: string | null;
  attempt?: CloudHostUpdateAttempt | null;
  /** Small synchronous record: persist before exit; null clears a completed attempt. */
  saveAttempt: (attempt: CloudHostUpdateAttempt | null) => void;
  check: () => Promise<unknown>;
  busyReason: () => string | null;
  publish: (state: CloudHostUpdateState) => void | Promise<void>;
  maintenance: () => Promise<void>;
  removeStamp: () => Promise<void>;
  exit: () => void;
  now?: () => number;
  random?: () => number;
}

/** Metadata and BOOT handoff only. This never starts, probes or installs an agent. */
export class CloudHostUpdate {
  private readonly now: () => number;
  private timer?: ReturnType<typeof setInterval>;
  private startup?: ReturnType<typeof setTimeout>;
  private lastTick: number;
  private nextCheck: number;
  private lastClientCheck = -Infinity;
  private retryAfter = 0;
  private failures = 0;
  private checking = false;
  private disposed = false;
  private connectedOnce = false;
  private applying = false;
  private state: CloudHostUpdateState;
  private attempt: CloudHostUpdateAttempt | null;

  constructor(private readonly opts: Options) {
    this.now = opts.now ?? Date.now;
    this.lastTick = this.now();
    const jitter = Math.floor((opts.random ?? Math.random)() * 60_000);
    this.nextCheck = this.now() + jitter;
    this.state = { type: "cloudHostUpdateState", installed: opts.installed, latest: null, state: "current", busyReason: null };
    this.attempt = opts.attempt ?? null;
    if (this.attempt && opts.installed && compareCloudVersions(opts.installed, this.attempt.target) >= 0) {
      this.attempt = null;
      try { opts.saveAttempt(null); }
      catch { /* A completed record is inert; the next startup can retry removing it. */ }
    }
    if (this.automaticRetryHeld()) {
      this.state = { ...this.state, latest: this.attempt!.target, state: "failed",
        error: this.attemptFailureText(), busyReason: opts.busyReason() };
    }
    this.startup = setTimeout(() => void this.check(), jitter);
    this.startup.unref?.();
    this.timer = setInterval(() => this.tick(), 1_000);
    this.timer.unref?.();
  }

  get snapshot(): CloudHostUpdateState { return this.opts.server ? { ...this.state, server: true } : { ...this.state }; }
  get refusal(): string {
    return this.opts.server ? "AFK Pilot is updating on your server. Please wait for it to reconnect."
      : "The cloud host is updating. Please wait for it to reconnect.";
  }
  get admitting(): boolean { return !this.applying; }

  private automaticRetryHeld(): boolean {
    return !!(this.attempt && this.state.installed
      && compareCloudVersions(this.state.installed, this.attempt.target) < 0
      && this.now() < this.attempt.at + HOUR);
  }

  private attemptFailureText(mandatory = false): string {
    return `The update to ${this.attempt!.target} did not finish installing. `
      + (this.opts.server ? `AFK Pilot ${this.state.installed} is still running. ` : "")
      + (mandatory ? "It will retry automatically in about an hour — or press Update now."
        : "Press Update now to try again.");
  }

  connected(): void {
    if (this.connectedOnce) void this.check();
    this.connectedOnce = true;
  }

  clientReady(): void {
    if (this.now() - this.lastClientCheck < CLIENT_THROTTLE) return;
    this.lastClientCheck = this.now();
    void this.check();
  }

  private tick(): void {
    const now = this.now();
    const woke = now - this.lastTick > 30_000;
    this.lastTick = now;
    if (woke || now >= this.nextCheck) void this.check();
    this.considerApply();
  }

  async check(): Promise<void> {
    if (this.disposed || this.applying || this.checking || this.now() < this.retryAfter) return;
    this.checking = true;
    // An earlier client-ready consumes the startup check too.
    if (this.startup) clearTimeout(this.startup);
    try {
      const raw = await this.opts.check() as { latest?: unknown; mandatoryBelow?: unknown } | null;
      const latest = version(raw?.latest);
      if (!latest) throw new Error("The latest cloud host version could not be checked.");
      if (this.disposed || this.applying) return;
      const available = !!this.state.installed && compareCloudVersions(this.state.installed, latest) < 0;
      const mandatory = cloudUpdateMandatory(this.state.installed, latest, raw?.mandatoryBelow);
      const queued = this.state.state === "queued";
      const held = this.automaticRetryHeld() && !queued;
      const next: CloudHostUpdateState = { type: "cloudHostUpdateState", installed: this.state.installed, latest,
        state: available ? (held ? "failed" : mandatory || queued ? "queued" : "available") : "current",
        busyReason: available ? this.opts.busyReason() : null,
        ...(available && held ? { error: this.attemptFailureText(mandatory) } : {}),
        ...(mandatory ? { mandatory: true } : {}) };
      this.failures = 0;
      this.retryAfter = 0;
      this.nextCheck = this.now() + HOUR;
      await this.publishState(next);
    } catch {
      if (this.disposed || this.applying) return;
      this.retryAfter = this.now() + Math.min(HOUR, 60_000 * 2 ** Math.min(this.failures++, 6));
      this.nextCheck = this.retryAfter;
    } finally {
      this.checking = false;
    }
    this.considerApply();
  }

  request(): void {
    if (this.disposed || this.applying || !this.state.installed || !this.state.latest
      || compareCloudVersions(this.state.installed, this.state.latest) >= 0
      || !["available", "queued", "failed"].includes(this.state.state)) return;
    // On personal servers even a stale or repeated press must respect live work.
    if (this.opts.server) {
      const busyReason = this.opts.busyReason();
      if (busyReason !== null) {
        void this.publishState({ ...this.state, state: "queued", busyReason, error: undefined }).catch(() => {});
        return;
      }
    }
    this.startApply();
  }

  considerApply(): void {
    if (this.disposed || this.applying || this.state.state === "current") return;
    const busyReason = this.opts.busyReason();
    const retry = this.state.state === "failed" && this.state.mandatory && this.attempt && !this.automaticRetryHeld();
    if ((this.state.state === "queued" || retry) && busyReason === null) {
      this.startApply();
      return;
    }
    const next: CloudHostUpdateState = { ...this.state, busyReason };
    if (retry) {
      next.state = "queued";
      delete next.error;
    }
    void this.publishState(next).catch(() => {});
  }

  private async publishState(next: CloudHostUpdateState): Promise<void> {
    const last = this.state;
    if (next.state === last.state && next.latest === last.latest && next.mandatory === last.mandatory
      && next.error === last.error && next.busyReason === last.busyReason) return;
    this.state = next;
    await this.opts.publish(this.snapshot);
  }

  private startApply(): void {
    this.applying = true;
    void this.apply();
  }

  private async apply(): Promise<void> {
    this.attempt = { target: this.state.latest!, at: this.now() };
    try {
      await this.opts.maintenance();
      if (this.disposed) return;
      await this.publishState({ ...this.state, state: "updating", busyReason: null, error: undefined });
      if (this.disposed) return;
      this.attempt.at = this.now();
      this.opts.saveAttempt(this.attempt);
      await this.opts.removeStamp();
      if (this.disposed) return;
      this.opts.exit();
    } catch {
      this.applying = false;
      await this.publishState({ ...this.state, state: "failed", busyReason: this.opts.busyReason(),
        error: this.opts.server ? "Could not restart AFK Pilot on your server. Please try again."
          : "Could not restart the cloud host to update. Please try again." }).catch(() => {});
    }
  }

  dispose(): void {
    this.disposed = true;
    clearInterval(this.timer);
    clearTimeout(this.startup);
  }
}
