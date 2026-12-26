import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { AcpProvider } from "./acp-backend";
import type { AcpClient } from "./acp";
import type { CodexReadHelper } from "./codex-helper-read";
import type { AgyReadHelper } from "./agy-helper-read";
import { providerDisplayName } from "./provider-ui";
import { HELPER_INLINE_TASK_MAX, REVIEW_TASK_MAX, type AgentToolReply } from "./agent-tools";
import { runGit } from "./git-run";
import { HELPER_REPORT_INTRO, HELPER_WAIT_MAX_MS } from "./agent-helper-policy";
import type { ManagedWorktree, ManagedWorktrees } from "./managed-worktrees";
import type { HostMsg } from "./protocol";
import { readReviewPrompt, type ReviewResult } from "./codex-helper-review";
import { pathIsInside } from "./worktree";

export const MAX_RUNNING_HELPERS = 4;
export const MAX_HELPER_STARTS = 20;
export type HelperClient = AcpClient | CodexReadHelper | AgyReadHelper;

interface HelperTask {
  task: string;
  taskFile?: true;
}

export interface HelperRequest extends HelperTask {
  agent: AcpProvider;
  mode: "read" | "build" | "review";
  title: string;
  model?: string;
  effort?: string;
  project?: string;
}

export interface HelperProject {
  cwd: string;
  consentKey: string;
  label: string;
}

type HelperState = "asked the person" | "running" | "reported" | "failed" | "stopped";
type SubagentSnapshot = NonNullable<Extract<HostMsg, { type: "subagentUpdate" }>["snapshot"]>;
export type HelperCard = { type: "subagentUpdate"; snapshot: SubagentSnapshot & {
  toolCallId: string;
  _meta: { afkPilotHelper: true; subagentStatusAuthoritative: true; startedAt: number;
    helperCard: Partial<HelperResult> & { agent: AcpProvider; name: string; title: string; state: HelperState;
      modelName?: string; mode?: HelperRequest["mode"]; project?: string };
  };
} };

export function isHelperCardFrame(frame: HostMsg): frame is HelperCard {
  if (frame.type !== "subagentUpdate" || !frame.snapshot?.toolCallId) return false;
  const meta = frame.snapshot._meta as HelperCard["snapshot"]["_meta"] | undefined;
  return meta?.afkPilotHelper === true && !!meta.helperCard;
}

interface HelperResult {
  answer: string;
  reason?: string;
  files: string[];
  branch?: string;
  refusals: string[];
  model?: string;
  effort?: string;
  durationMs: number;
  outcome?: ReviewResult["outcome"];
  reads?: number;
  instructionsStillLoaded?: string[];
}

interface Helper {
  id: string;
  request: HelperRequest;
  project: HelperProject;
  launchTurn: number;
  state: HelperState;
  revision: number;
  changed: Set<() => void>;
  startAt: number;
  task?: string;
  stopToken: string;
  base?: string;
  worktree?: ManagedWorktree;
  client?: HelperClient;
  model?: { model?: string; effort?: string; name?: string };
  abort?: AbortController;
  running?: Promise<void>;
  removing?: boolean;
  quietStop?: boolean;
  retired?: "keep-card" | "discard-card";
  result?: HelperResult;
  reviewSessionId?: string;
  save?: (frame: HelperCard, replaceOnly?: boolean) => void;
}

interface Lead {
  identity?: string;
  helpers: Map<string, Helper>;
  notifications: Map<string, string>;
  starts: number;
  denied: boolean;
  pending: AbortController;
  retiring: Set<Promise<void>>;
}

interface HelperHost<T> {
  worktrees: ManagedWorktrees;
  identity?(lead: T): string | undefined;
  createClient(request: HelperRequest, cwd: string, signal: AbortSignal): Promise<HelperClient>;
  review?(request: HelperRequest, cwd: string, signal: AbortSignal, started: (id: string, model: string, effort: string) => void): Promise<ReviewResult>;
  stillAuthorized(lead: T, project: HelperProject, request: HelperRequest): boolean;
  releaseTerminals(client: HelperClient): void;
  modelName?(agent: AcpProvider, model: string, client?: HelperClient): string;
  emit(lead: T, frame: HelperCard, replaceOnly?: boolean): void;
  persist?(lead: T): Helper["save"];
  history?(lead: T): HelperCard[];
  closeConsent?(lead: T, handle: string): void;
  notify(lead: T): void;
  activity(): void;
}

function response(data: object): AgentToolReply {
  return { text: JSON.stringify(data) };
}

export function helperError(text: string): AgentToolReply {
  return { text, isError: true };
}

export function helperTaskInput(args: Record<string, unknown>, mode: HelperRequest["mode"]): HelperTask {
  if (args.task_file !== undefined) {
    if (args.task !== undefined || typeof args.task_file !== "string" || args.task_file.length > 2_000 || !args.task_file.trim()) {
      throw new Error("Supply either task or task_file.");
    }
    return { task: args.task_file.trim(), taskFile: true };
  }
  const task = args.task;
  if (mode === "review") {
    if (typeof task === "string" && task.trim() && Buffer.byteLength(task) <= REVIEW_TASK_MAX) return { task };
    throw new Error("Supply a review task or a UTF-8 prompt file up to 256,000 bytes.");
  }
  if (typeof task === "string" && task.trim() && task.length <= HELPER_INLINE_TASK_MAX) return { task: task.trim() };
  throw new Error("Supply a task of up to 12,000 characters or use task_file.");
}

async function loadHelperTask(cwd: string, input: HelperTask): Promise<string> {
  if (!input.taskFile) return input.task;
  const task = await readReviewPrompt(cwd, input.task);
  if (!task.trim()) throw new Error("The task file is empty.");
  return task;
}

/** Match complete path segments and preserve the absolute path dialect of the brief. */
export function translateHelperPaths(task: string, source: string, checkout: string): string {
  const esc = (part: string) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const drive = /^([a-z]):[\\/]/i.exec(source);
  const root = source.replace(/[\\/]+$/, "");
  if (!root) return task;
  const windowsPath = drive && /^([a-z]):[\\/]/i.exec(checkout);
  const segments = drive ? root.slice(3).split(/[\\/]/).filter(Boolean).map(esc).join("[\\\\/]") : esc(root);
  const prefix = drive ? `(?:${drive[1]}:[\\\\/]|/${drive[1]}/)` : "";
  const end = /(?=$|[\\/\s"'\x60<>|),;:!?\]}])/.source;
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}_./\\\\~-])${prefix}${segments}${end}`, drive ? "giu" : "gu");
  return task.replace(pattern, match => {
    if (!windowsPath) return checkout;
    const forward = checkout.replace(/\\/g, "/");
    if (match.startsWith("/")) return `/${windowsPath[1].toLowerCase()}${forward.slice(2)}`;
    return match[2] === "/" ? forward : forward.replace(/\//g, "\\");
  });
}

const GIT_STATE = ["-c", "core.fsmonitor=false", "status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all"];

function gitOutput(result: Awaited<ReturnType<typeof runGit>>): string {
  if (!result.ok) throw new Error(result.stderr.trim() || "Git command failed.");
  return result.stdout;
}

async function changedFiles(cwd: string, from: string, to: string): Promise<string[]> {
  return gitOutput(await runGit(cwd, ["diff", "--name-only", "--no-renames", "-z", from, to, "--"])).split("\0").filter(Boolean);
}

/** One registry per window. Helper clients never enter the conversation pool. */
export class AgentHelpers<T extends object> {
  private readonly leads = new WeakMap<T, Lead>();
  private readonly closing = new WeakMap<T, Promise<unknown>>();
  private active = 0;

  constructor(private readonly host: HelperHost<T>) {}

  get working(): boolean { return this.active > 0; }

  private currentLead(owner: T): Lead | undefined {
    const lead = this.leads.get(owner);
    const identity = this.host.identity?.(owner);
    // A conversation has no id while its agent restarts, and stays the same one.
    // Another conversation has retired this lead before it starts.
    return !identity || lead?.identity === identity ? lead : undefined;
  }

  private lead(owner: T): Lead {
    let lead = this.currentLead(owner);
    if (!lead) {
      if (this.leads.has(owner)) {
        void this.stopAll(owner, true);
        this.closing.delete(owner);
      }
      lead = { identity: this.host.identity?.(owner), helpers: new Map(), notifications: new Map(),
        starts: 0, denied: false, pending: new AbortController(), retiring: new Set() };
      this.leads.set(owner, lead);
    }
    return lead;
  }

  personSent(owner: T): void {
    this.closing.delete(owner);
    const lead = this.currentLead(owner);
    if (lead) lead.starts = 0;
  }

  hasNotification(owner: T): boolean { return !!this.currentLead(owner)?.notifications.size; }

  takeNotifications(owner: T): string | undefined {
    const lead = this.currentLead(owner);
    if (!lead?.notifications.size) return;
    const reports = [...lead.notifications.values()];
    lead.notifications.clear();
    return [
      HELPER_REPORT_INTRO,
      ...reports,
    ].join("\n\n");
  }

  private limit(lead: Lead): string | undefined {
    if (lead.starts >= MAX_HELPER_STARTS) return "You have reached 20 helper starts since the person last wrote. Ask the person before continuing with helpers.";
    if ([...lead.helpers.values()].filter(h => h.state === "running").length >= MAX_RUNNING_HELPERS) {
      return "You already have four helpers running. Ask the person or wait for one to end.";
    }
  }

  private snapshot(helper: Helper) {
    const { refusals, ...result } = helper.result ?? {};
    return { handle: helper.id, status: helper.state, revision: helper.revision,
      agent: providerDisplayName(helper.request.agent), title: helper.request.title, sessionId: helper.reviewSessionId, refusals, ...result,
      ...(helper.result ? { branch: helper.result.branch ?? null, model: helper.result.model ?? null, effort: helper.result.effort ?? null } : {}) };
  }

  /** One question at a time. This helper isn't kept for later, so say so. */
  private waitForAnswer(): AgentToolReply {
    return response({ status: "not started", next: "The person is still answering the question about helpers. End your turn. "
      + "If they agree, the helper you asked for first starts. Start this one again when AFK Pilot brings you its report." });
  }

  async start(owner: T, request: HelperRequest, project: HelperProject, needsConsent: boolean,
    ask: (id: string, project: HelperProject) => void,
    { turn = 0, prepare }: { turn?: number; prepare?: () => Promise<void> } = {}): Promise<AgentToolReply> {
    if (this.closing.has(owner)) return helperError("The lead's conversation closed. Wait for the person to send a new message.");
    const lead = this.lead(owner);
    if (lead.denied) return helperError("The person asked you to do it alone in this conversation.");
    const before = this.limit(lead);
    if (before) return helperError(before);
    if (needsConsent && [...lead.helpers.values()].some(h => h.state === "asked the person")) {
      return this.waitForAnswer();
    }
    const { signal } = lead.pending;
    const save = this.host.persist?.(owner);
    if (prepare) await prepare();
    const unavailable = () => signal.aborted || this.currentLead(owner) !== lead || !this.host.stillAuthorized(owner, project, request);
    if (unavailable()) return helperError("The lead or project is no longer available.");
    let base: string | undefined;
    let warning: string | undefined;
    if (request.mode === "build") {
      const [head, statusResult] = await Promise.all([
        runGit(project.cwd, ["rev-parse", "--verify", "HEAD^{commit}"], { signal }),
        runGit(project.cwd, GIT_STATE, { signal }),
      ]);
      if (unavailable()) return helperError("The lead or project is no longer available.");
      if (!head.ok) return helperError("A build helper needs a Git project with a commit to start from. You can do this work yourself.");
      base = head.stdout.trim();
      const status = gitOutput(statusResult);
      if (status.split("\0").some(row => row && !row.startsWith("# "))) {
        warning = "The project has uncommitted changes. This helper starts from the committed version and cannot see them.";
      }
    }
    let task: HelperTask = request;
    if (!needsConsent && request.taskFile) {
      try { task = { task: await loadHelperTask(project.cwd, request) }; }
      catch (error) { return helperError((error as Error).message); }
      if (unavailable()) return helperError("The lead or project is no longer available.");
    }
    if (lead.denied) return helperError("The person asked you to do it alone in this conversation.");
    const after = this.limit(lead);
    if (after) return helperError(after);
    if (needsConsent && [...lead.helpers.values()].some(h => h.state === "asked the person")) {
      return this.waitForAnswer();
    }
    const helper: Helper = {
      id: randomUUID(), request, project, base, launchTurn: turn,
      state: needsConsent ? "asked the person" : "running", revision: 0,
      changed: new Set(), startAt: Date.now(), stopToken: randomUUID(),
      save,
    };
    lead.helpers.set(helper.id, helper);
    if (needsConsent) {
      this.emitCard(owner, helper);
      ask(helper.id, project);
    }
    else this.run(owner, lead, helper, task);
    return response({ ...this.snapshot(helper), warning,
      ...(needsConsent ? { next: "End your turn. AFK Pilot will act on the person's answer." } : {}) });
  }

  consent(owner: T, handle: string, yes: boolean): HelperProject | undefined {
    const lead = this.currentLead(owner);
    const helper = lead?.helpers.get(handle);
    if (!lead || helper?.state !== "asked the person") return;
    if (!yes) lead.denied = true;
    const reason = !yes ? "The person asked you to do it alone in this conversation."
      : this.limit(lead) ?? (!this.host.stillAuthorized(owner, helper.project, helper.request) ? "The project or helper is no longer available." : undefined);
    if (reason) {
      this.settle(owner, lead, helper, "stopped", { answer: "", reason, files: [], refusals: [], durationMs: 0 });
    } else {
      this.run(owner, lead, helper, helper.request);
    }
    return helper.project;
  }

  cancelConsent(owner: T, handle: string): void {
    const lead = this.currentLead(owner);
    const helper = lead?.helpers.get(handle);
    if (lead && helper?.state === "asked the person") {
      this.settle(owner, lead, helper, "stopped",
        { answer: "", reason: "The permission request was closed.", files: [], refusals: [], durationMs: 0 }, true, false);
    }
  }

  async call(owner: T, name: string, args: Record<string, unknown>): Promise<AgentToolReply> {
    const lead = this.currentLead(owner);
    const handle = args.handle;
    if (name === "check_helper" && handle === undefined) {
      const helpers = new Map((this.host.history?.(owner) ?? []).map(({ snapshot }) => {
        const { agent, title, mode, state, branch } = snapshot._meta.helperCard;
        const handle = snapshot.toolCallId;
        return [handle, { handle, agent, title, mode: mode ?? null, state, branch: branch ?? null, live: false }];
      }));
      for (const helper of lead?.helpers.values() ?? []) {
        const { agent, title, mode } = helper.request;
        helpers.set(helper.id, { handle: helper.id, agent, title, mode, state: helper.state,
          branch: helper.result?.branch ?? helper.worktree?.branch ?? null, live: true });
      }
      return response({ helpers: [...helpers.values()] });
    }
    const helper = typeof handle === "string" ? lead?.helpers.get(handle) : undefined;
    if (!lead || !helper) return helperError("Unknown helper handle in this conversation.");
    switch (name) {
      case "check_helper": {
        const wait = typeof args.wait_seconds === "number" && Number.isFinite(args.wait_seconds)
          ? Math.max(0, Math.min(HELPER_WAIT_MAX_MS, args.wait_seconds * 1_000)) : 0;
        if (wait && helper.state === "running"
          && (args.revision === undefined || args.revision === helper.revision)) {
          await new Promise<void>(resolve => {
            const changed = () => { clearTimeout(timer); helper.changed.delete(changed); resolve(); };
            const timer = setTimeout(changed, wait);
            helper.changed.add(changed);
          });
        }
        if (helper.state !== "running" && helper.state !== "asked the person") lead.notifications.delete(helper.id);
        return response(this.snapshot(helper));
      }
      case "message_helper": {
        const denied = "The person asked you to do it alone in this conversation.";
        if (lead.denied) return helperError(denied);
        if (helper.request.mode === "review") return helperError("A review always starts in a fresh session. Start another review to follow up.");
        const canResume = () => this.currentLead(owner) === lead && lead.helpers.get(helper.id) === helper
          && !helper.running && !helper.removing && !!helper.client?.sessionId && !!helper.result && helper.state !== "stopped";
        if (!canResume()) {
          return helperError("Wait for a report from a live helper before sending a correction.");
        }
        if (!this.host.stillAuthorized(owner, helper.project, helper.request)) return helperError("The project or helper is no longer available.");
        let task: string;
        const revision = helper.revision;
        const { signal } = lead.pending;
        try { task = await loadHelperTask(helper.project.cwd, helperTaskInput(args, helper.request.mode)); }
        catch (error) { return helperError((error as Error).message); }
        if (lead.denied) return helperError(denied);
        if (!canResume() || helper.revision !== revision || signal.aborted
          || !this.host.stillAuthorized(owner, helper.project, helper.request)) {
          return helperError("The project or helper is no longer available.");
        }
        const limit = this.limit(lead);
        if (limit) return helperError(limit);
        lead.notifications.delete(helper.id);
        this.run(owner, lead, helper, { task });
        return response(this.snapshot(helper));
      }
      case "stop_helper":
        if (helper.state === "asked the person") return helperError("The person's permission card is pending. End your turn.");
        this.stop(helper);
        return response({ ...this.snapshot(helper), stopping: helper.state === "running" });
      case "finish_helper":
        if (helper.running || helper.removing || !helper.result) return helperError("Wait for the helper to end before releasing its checkout.");
        helper.removing = true;
        try {
          await this.disposeClient(helper);
          if (helper.worktree) await this.host.worktrees.removeHelper(helper.worktree.id);
          lead.notifications.delete(helper.id);
          lead.helpers.delete(helper.id);
          return response({ ...this.snapshot(helper), released: true });
        } catch (error) {
          return helperError(`Could not release the checkout. ${(error as Error).message}`);
        } finally {
          helper.removing = false;
        }
      default:
        return helperError("Unknown helper tool.");
    }
  }

  stopCard(owner: T, id: string, token: string): boolean {
    const helper = this.currentLead(owner)?.helpers.get(id);
    if (!helper || helper.stopToken !== token || helper.state !== "running") return false;
    this.stop(helper);
    return true;
  }

  rewind(owner: T, surviving: number): string[] {
    const lead = this.currentLead(owner);
    if (!lead) return [];
    this.interruptPending(lead);
    const discarded: string[] = [];
    for (const helper of lead.helpers.values()) {
      if (helper.launchTurn <= surviving) continue;
      discarded.push(helper.id);
      void this.retire(owner, lead, helper, "The lead rewound its launch.", false).catch(() => {});
    }
    return discarded;
  }

  stopAll(owner: T, closing = false, reason = "The lead stopped."): Promise<unknown> {
    const lead = this.leads.get(owner);
    if (!lead) {
      const finished = this.closing.get(owner) ?? Promise.resolve();
      if (closing) this.closing.set(owner, finished);
      return finished;
    }
    this.interruptPending(lead);
    lead.notifications.clear();
    const cleanup = closing ? [...lead.retiring] : [];
    for (const helper of lead.helpers.values()) {
      if (closing) {
        cleanup.push(this.retire(owner, lead, helper, reason, true));
      } else {
        this.cancelConsent(owner, helper.id);
        this.stop(helper, reason);
        helper.quietStop = true;
      }
    }
    const finished = Promise.allSettled(cleanup);
    if (closing) {
      this.leads.delete(owner);
      this.closing.set(owner, finished);
    }
    return finished;
  }

  private interruptPending(lead: Lead): void {
    lead.pending.abort();
    lead.pending = new AbortController();
  }

  private retire(owner: T, lead: Lead, helper: Helper, reason: string, keepCard: boolean): Promise<void> {
    if (helper.state === "asked the person") this.host.closeConsent?.(owner, helper.id);
    helper.retired = keepCard ? "keep-card" : "discard-card";
    this.stop(helper, reason);
    if (helper.state === "asked the person" || helper.state === "running") {
      this.settle(owner, lead, helper, "stopped", {
        answer: "", reason: helper.state === "asked the person" ? "The permission request was closed." : reason,
        files: [], refusals: [], durationMs: Date.now() - helper.startAt,
      }, keepCard, false);
    }
    lead.helpers.delete(helper.id);
    lead.notifications.delete(helper.id);
    const cleanup = Promise.resolve(helper.running).then(async () => {
      await this.disposeClient(helper);
      if (helper.worktree && !helper.removing) await this.host.worktrees.removeHelper(helper.worktree.id);
    }).finally(() => { lead.retiring.delete(cleanup); });
    lead.retiring.add(cleanup);
    return cleanup;
  }

  private stop(helper: Helper, reason = "The helper was stopped."): void {
    helper.abort?.abort(new Error(reason));
  }

  private changed(helper: Helper): void {
    helper.revision++;
    for (const callback of helper.changed) callback();
  }

  private emitCard(owner: T, helper: Helper, live = true, replaceOnly = false): void {
    const result = helper.result;
    const { model, effort } = result?.model ? result : helper.model ?? helper.request;
    const frame: HelperCard = { type: "subagentUpdate", snapshot: {
      kind: "subagent", toolCallId: helper.id, child_session_id: helper.id,
      title: `${providerDisplayName(helper.request.agent)} · ${helper.request.title}`,
      status: helper.state === "reported" ? "completed" : helper.state === "stopped" ? "cancelled"
        : helper.state === "failed" ? "failed" : "in_progress",
      stopToken: helper.state === "running" ? helper.stopToken : undefined,
      rawInput: { prompt: helper.task ?? helper.request.task },
      _meta: { afkPilotHelper: true, subagentStatusAuthoritative: true, startedAt: helper.startAt,
        helperCard: {
          agent: helper.request.agent, name: providerDisplayName(helper.request.agent), title: helper.request.title,
          state: helper.state, mode: helper.request.mode, project: helper.request.project ? helper.project.label : undefined,
          branch: helper.worktree?.branch,
          ...result, model, effort, modelName: model && (model === helper.model?.model && helper.model.name
            || this.host.modelName?.(helper.request.agent, model)),
        },
      },
    } };
    helper.save?.(frame, replaceOnly);
    if (live) this.host.emit(owner, frame, replaceOnly);
  }

  private settle(owner: T, lead: Lead, helper: Helper, state: HelperState, result: HelperResult,
    card = true, notify = true): void {
    helper.result = result;
    helper.state = state;
    this.changed(helper);
    const live = this.currentLead(owner) === lead;
    if (card) this.emitCard(owner, helper, live);
    if (!live) return;
    if (notify) {
      lead.notifications.set(helper.id, JSON.stringify(this.snapshot(helper)));
      this.host.notify(owner);
    }
  }

  private async disposeClient(helper: Helper): Promise<void> {
    const client = helper.client;
    helper.client = undefined;
    if (!client) return;
    this.host.releaseTerminals(client);
    await client.dispose();
  }

  private run(owner: T, lead: Lead, helper: Helper, input: HelperTask): void {
    const abort = new AbortController();
    helper.abort = abort;
    helper.quietStop = false;
    helper.task = input.task;
    helper.state = "running";
    helper.startAt = Date.now();
    helper.stopToken = randomUUID();
    helper.result = undefined;
    this.changed(helper);
    lead.starts++;
    this.active++;
    this.emitCard(owner, helper);
    this.host.activity();
    helper.running = this.execute(helper, input, abort.signal, () => {
      if (!helper.retired) this.emitCard(owner, helper, this.currentLead(owner) === lead);
    }).then(result => {
      helper.running = undefined;
      helper.abort = undefined;
      this.active--;
      if (!helper.retired) {
        this.settle(owner, lead, helper, abort.signal.aborted || result.outcome === "stopped" ? "stopped" : result.reason ? "failed" : "reported",
          result, true, !helper.quietStop);
      } else if (helper.retired === "keep-card") {
        // Closing already settled the card. Fill in the final branch and files
        // only if the card survived a later rewind or deletion.
        helper.result = result;
        this.emitCard(owner, helper, this.host.identity?.(owner) === lead.identity, true);
      }
      this.host.activity();
    });
  }

  private async execute(helper: Helper, input: HelperTask, signal: AbortSignal, cardChanged: () => void): Promise<HelperResult> {
    const { request, project } = helper;
    let task: string;
    try {
      task = await loadHelperTask(project.cwd, input);
      signal.throwIfAborted();
      if (input.taskFile) {
        helper.task = task;
        cardChanged();
      }
    } catch (error) {
      return { answer: "", reason: (error as Error).message, files: [], refusals: [], durationMs: Date.now() - helper.startAt };
    }
    if (request.mode === "review") {
      try {
        if (!this.host.review) throw new Error("An isolated reviewer is unavailable.");
        const head = await runGit(project.cwd, ["symbolic-ref", "--quiet", "--short", "HEAD"], { signal });
        signal.throwIfAborted();
        const { sessionId, ...result } = await this.host.review({ ...request, task, taskFile: undefined }, project.cwd, signal, (id, model, effort) => {
          helper.reviewSessionId = id;
          helper.model = { model, effort };
          cardChanged();
          this.changed(helper);
        });
        helper.reviewSessionId = sessionId ?? helper.reviewSessionId;
        return { ...result, branch: head.ok ? head.stdout.trim() : undefined, files: [], durationMs: Date.now() - helper.startAt };
      } catch (error) {
        return { answer: "", outcome: signal.aborted ? "stopped" : "failed", reason: (error as Error).message,
          files: [], refusals: [], reads: 0, instructionsStillLoaded: [], durationMs: Date.now() - helper.startAt };
      }
    }
    let cwd = project.cwd;
    let before: string | undefined;
    let previousCommit: string | undefined;
    let readBranch: string | undefined;
    let reason: string | undefined;
    let answer = "";
    let model: string | undefined;
    let effort: string | undefined;
    let files: string[] = [];
    const refusals = new Set<string>();
    const output = (text: string) => { answer += text; };
    let declined = false;
    // Text before a request isn't the report, as with any tool call.
    const refused = (text: string) => { refusals.add(text); declined = true; answer = ""; };
    try {
      if (helper.base) {
        if (!helper.worktree) {
          helper.worktree = await this.host.worktrees.create(cwd, `${helper.id.slice(0, 8)}-${request.title}`,
            "afk/helper-", { signal, helperBase: helper.base });
          cardChanged();
        }
        if (!await this.host.worktrees.hasCheckout(helper.worktree.id, helper.worktree.cwd)) {
          throw new Error("The helper's managed checkout is no longer available.");
        }
        const root = await fs.realpath(helper.worktree.cwd);
        const source = await fs.realpath(project.cwd);
        cwd = await fs.realpath(path.join(root, path.relative(helper.worktree.sourceRepo, source)));
        if (!pathIsInside(cwd, root)) throw new Error("The helper's project folder resolves outside its checkout.");
        if (project.cwd !== helper.worktree.sourceRepo) task = translateHelperPaths(task, project.cwd, cwd);
        task = translateHelperPaths(task, helper.worktree.sourceRepo, root);
        previousCommit = gitOutput(await runGit(cwd, ["rev-parse", "HEAD"], { signal })).trim();
      } else {
        const status = await runGit(cwd, GIT_STATE, { signal });
        if (status.ok || !status.stderr.includes("not a git repository") && !status.spawnFailed) before = gitOutput(status);
        const branch = before?.split("\0").find(line => line.startsWith("# branch.head "))?.slice("# branch.head ".length);
        if (branch && !branch.startsWith("(")) readBranch = branch;
      }
      signal.throwIfAborted();
      if (!helper.client) {
        const client = helper.client = await this.host.createClient(request, cwd, signal);
        client.on("helperRefused", refused);
        try {
          signal.throwIfAborted();
          if ("prepareHeadlessHelper" in client) {
            await client.start();
            signal.throwIfAborted();
            await client.newSession(request.model);
            signal.throwIfAborted();
            await client.prepareHeadlessHelper(request.effort);
          } else {
            await client.start(request.model, request.effort);
          }
        } catch (error) {
          await this.disposeClient(helper);
          if (client.isCredentialError(error)) throw new Error(`${providerDisplayName(request.agent)} is not signed in.`);
          throw error;
        } finally {
          client.off("helperRefused", refused);
        }
      }
      const client = helper.client;
      helper.model = { model: client.currentModelId, effort: client.currentReasoningEffort,
        name: client.currentModelId && this.host.modelName?.(request.agent, client.currentModelId, client) };
      cardChanged();
      client.on("helperRefused", refused);
      const toolStarted = () => { answer = ""; };
      client.on("messageChunk", output);
      client.on("toolCall", toolStarted);
      const stop = () => { void client.dispose(); };
      signal.addEventListener("abort", stop, { once: true });
      try {
        signal.throwIfAborted();
        const prompt = [
          `You are a headless AFK Pilot ${request.mode} helper. Your lead is responsible for checking and integrating your work.`,
          request.mode === "build" ? `Work in ${cwd} and leave your changes there. The original project folder is off limits for edits.`
            : request.agent === "codex" ? "Only inspect this project. Do not edit files. Your commands run in a read-only sandbox."
              : "Only inspect this project. Read and search its files. Edits and commands are declined here, git included.",
          "You have not seen the lead's conversation. If you have a question or a request is declined, include it in your final answer. Return a concise final report.",
          "", task,
        ].join("\n");
        declined = false;
        await client.prompt(prompt);
        // Antigravity ends its turn on a refusal, with nothing after it.
        for (let left = 3; left && declined && !answer.trim(); left--) {
          signal.throwIfAborted();
          declined = false;
          await client.prompt("That request was declined, and nobody can approve it here. Go on without it. Then give your final report and say what was declined.");
        }
        if (client.lastPromptStopReason !== "end_turn") reason = `The agent ended the turn with ${client.lastPromptStopReason ?? "no stop reason"}.`;
      } finally {
        model = client.currentModelId;
        effort = client.currentReasoningEffort;
        client.off("messageChunk", output);
        client.off("toolCall", toolStarted);
        client.off("helperRefused", refused);
        signal.removeEventListener("abort", stop);
      }
    } catch (error) {
      reason = (error as Error).message || "The helper failed.";
    }
    if (signal.aborted || !helper.client?.sessionId) await this.disposeClient(helper).catch(() => {});
    else this.host.releaseTerminals(helper.client);
    try {
      if (helper.worktree && previousCommit && helper.base) {
        const commit = await this.host.worktrees.commitHelper(helper.worktree.id, request.title);
        files = await changedFiles(helper.worktree.cwd, helper.base, commit);
        if (!reason && !(await changedFiles(helper.worktree.cwd, previousCommit, commit)).length) reason = "The build helper changed no files.";
      } else if (before !== undefined && before !== gitOutput(await runGit(cwd, GIT_STATE))) {
        reason = "The project Git status changed while the read helper was running.";
      }
    } catch (error) {
      reason = [reason, (error as Error).message].filter(Boolean).join(" ");
    }
    answer = answer.trim();
    return { answer, reason: signal.aborted ? String(signal.reason?.message ?? "The helper was stopped.")
      : reason ?? (!answer ? "The helper returned an empty answer." : undefined),
      files, branch: helper.worktree?.branch ?? readBranch, refusals: [...refusals], model, effort, durationMs: Date.now() - helper.startAt };
  }
}
