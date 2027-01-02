import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import * as path from "node:path";
import type { AcpProvider } from "./acp-backend";
import { extractGrokAuthKey } from "./voice";

/** Account-wide capacity only. Never put the billing response itself on the wire. */
export interface SubscriptionWindow {
  usedPercent: number;
  label: string;
  periodType: string;
  periodStart?: string;
  periodEnd?: string;
  observedAt: string;
  paygEnabled?: boolean;
}

const isoDate = (value: unknown): string | undefined => {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
};
const percentage = (value: unknown, scale = 1): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.min(100, value * scale) : undefined;

/** Project only capacity fields from Vibe's account response. */
export function vibeSubscriptionWindows(raw: any, now = Date.now()): SubscriptionWindow[] {
  const usedPercent = percentage(raw?.budget?.usagePercentage);
  if (usedPercent === undefined) return [];
  return [{
    usedPercent, label: typeof raw?.plan?.name === "string" && raw.plan.name.trim() ? raw.plan.name : "Vibe",
    periodType: "vibe", periodEnd: isoDate(raw.budget.resetAt),
    paygEnabled: raw.budget.paygEnabled === true, observedAt: new Date(now).toISOString(),
  }];
}

/** Only WEEKLY has been measured (SuperGrok Heavy, 2026-09-13), and the enum
 *  name says there are siblings. Gating on it would blank the panel for every
 *  other plan forever — but `creditUsagePercent` sits on `config`, not on the
 *  period, so it means the same thing whatever the period is; the period only
 *  supplies the dates. An unrecognized type therefore keeps the number under a
 *  label that claims no period length, rather than guessing "Weekly" or
 *  showing nothing. */
const GROK_PERIOD_LABELS: Record<string, string> = {
  USAGE_PERIOD_TYPE_WEEKLY: "Weekly",
};

export function grokSubscriptionWindows(raw: any, now = Date.now()): SubscriptionWindow[] {
  const config = raw?.config;
  const usedPercent = percentage(config?.creditUsagePercent);
  const period = config?.currentPeriod;
  const periodType = typeof period?.type === "string" ? period.type.trim() : "";
  const periodStart = isoDate(period?.start);
  const periodEnd = isoDate(period?.end);
  if (usedPercent === undefined || !periodType
    || !periodStart || !periodEnd || periodEnd <= periodStart) return [];
  return [{ usedPercent, label: GROK_PERIOD_LABELS[periodType] ?? "Current period", periodType,
    periodStart, periodEnd, observedAt: new Date(now).toISOString() }];
}

/** The key names of a `_x.ai/billing` reply (top level, `config`, and
 *  `config.currentPeriod`) plus the plan name, for a log line when no usage
 *  window could be read from it. No numbers, dates or other values. */
export function grokBillingReplyShape(raw: any): string {
  const keys = (value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value) ? `{${Object.keys(value).join(", ")}}` : typeof value;
  const tier = typeof raw?.subscription_tier === "string" ? ` tier=${JSON.stringify(raw.subscription_tier)}` : "";
  return `reply ${keys(raw)} config ${keys(raw?.config)} currentPeriod ${keys(raw?.config?.currentPeriod)}${tier}`;
}

const CLAUDE_WINDOW_LABELS: Record<string, string> = {
  five_hour: "5-hour",
  seven_day: "Weekly",
  seven_day_opus: "Weekly · Opus",
  seven_day_sonnet: "Weekly · Sonnet",
  seven_day_overage_included: "Weekly · included overage",
  overage: "Overage",
};

/** undefined = no event; [] = an event without a usable measurement.
 *
 *  `utilization` here is a FRACTION (0..1), hence the x100 — and this is the
 *  one line in the file most likely to be "corrected" into a bug, because the
 *  SDK's *other* utilization means the opposite. `SDKControlGetUsageResponse`
 *  (the `/usage` command's shape, from the claude.ai usage endpoint) documents
 *  "Percentage of the window used, 0-100", and the adapter's own renderer
 *  prints it as `${utilization}%`. Same word, same vendor, different scale.
 *
 *  MEASURED in the shipped Claude binary, 2026-09-14: `rate_limit_info` is
 *  built from the response headers (`anthropic-ratelimit-unified-*`), and the
 *  CLI's own key for those objects is `Math.round(e.utilization*100)`. Getting
 *  this backwards does not fail visibly — it pins every user at 100% used,
 *  which reads as "you are out of quota". Do not change it without re-measuring. */
export function claudeSubscriptionWindows(update: any, now = Date.now()): SubscriptionWindow[] | undefined {
  if (update?.sessionUpdate !== "usage_update") return undefined;
  const rate = update?._meta?.["_claude/rateLimit"];
  if (rate === undefined) return undefined;
  const usedPercent = percentage(rate?.utilization, 100);
  const periodType = rate?.rateLimitType;
  const label = typeof periodType === "string" && Object.prototype.hasOwnProperty.call(CLAUDE_WINDOW_LABELS, periodType)
    ? CLAUDE_WINDOW_LABELS[periodType] : undefined;
  if (usedPercent === undefined || !label) return [];
  let periodEnd: string | undefined;
  if (rate.resetsAt !== undefined) {
    if (typeof rate.resetsAt !== "number" || !Number.isFinite(rate.resetsAt) || rate.resetsAt <= 0) return [];
    const reset = new Date(rate.resetsAt * 1000);
    if (!Number.isFinite(reset.getTime())) return [];
    periodEnd = reset.toISOString();
  }
  return [{ usedPercent, label, periodType, ...(periodEnd ? { periodEnd } : {}),
    observedAt: new Date(now).toISOString() }];
}

/** Every account window from the SDK's experimental `get_usage` request
 *  (`usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET`). Its numbers
 *  are PERCENT (0..100), unlike the rate-limit event's fraction above.
 *
 *  MEASURED 2026-11-22 on a Max plan (SDK 0.3.257): `rate_limits.limits` lists
 *  `weekly_all` (percent 89) and `weekly_scoped` whose `scope.model.display_name`
 *  is "Fable" (percent 18), both with an ISO `resets_at`; `five_hour` is null and
 *  `seven_day.utilization` repeats the 89. A kind or scope not measured yields no
 *  window, and so does an unavailable report: undefined, never zeros. */
export function claudeUsageWindows(usage: any, now = Date.now()): SubscriptionWindow[] | undefined {
  const rate = usage?.rate_limits;
  if (usage?.rate_limits_available !== true || !rate || typeof rate !== "object") return undefined;
  const observedAt = new Date(now).toISOString();
  const windows: SubscriptionWindow[] = [];
  const add = (label: string, periodType: string, value: unknown, resetsAt: unknown) => {
    const usedPercent = percentage(value);
    const periodEnd = isoDate(resetsAt);
    if (usedPercent === undefined || (resetsAt !== undefined && resetsAt !== null && !periodEnd)) return;
    if (windows.some((window) => window.periodType === periodType)) return;
    windows.push({ usedPercent, label, periodType, ...(periodEnd ? { periodEnd } : {}), observedAt });
  };
  const five = rate.five_hour;
  if (five && typeof five === "object") add("5-hour", "five_hour", five.utilization, five.resets_at);
  const limits: any[] = Array.isArray(rate.limits) ? rate.limits : [];
  for (const limit of limits) {
    if (limit?.kind === "weekly_all") add("Weekly", "seven_day", limit.percent, limit.resets_at);
  }
  const week = rate.seven_day;
  if (week && typeof week === "object") add("Weekly", "seven_day", week.utilization, week.resets_at);
  for (const limit of limits) {
    if (limit?.kind !== "weekly_scoped" || (limit.scope?.surface !== null && limit.scope?.surface !== undefined)) continue;
    const name = limit.scope?.model?.display_name;
    if (typeof name !== "string" || !name.trim()) continue;
    add(`Weekly · ${name.trim()}`, `seven_day_model_${name.trim().toLowerCase()}`, limit.percent, limit.resets_at);
  }
  if (!limits.length) {
    for (const key of ["seven_day_opus", "seven_day_sonnet"]) {
      const scoped = rate[key];
      if (scoped && typeof scoped === "object") add(CLAUDE_WINDOW_LABELS[key], key, scoped.utilization, scoped.resets_at);
    }
  }
  return windows;
}

/** A rate-limit event names ONE window. Replace that one and keep the rest a
 *  usage read found, so a reply does not erase the per-model weekly limit. */
export function mergeSubscriptionWindows(current: readonly SubscriptionWindow[], observed: readonly SubscriptionWindow[]): SubscriptionWindow[] {
  const merged = new Map(current.map(window => [window.periodType, window]));
  for (const window of observed) {
    const previous = merged.get(window.periodType);
    if (!previous || previous.observedAt <= window.observedAt) merged.set(window.periodType, window);
  }
  return [...merged.values()];
}

/** Codex publishes its account windows NOWHERE on the wire we speak: the
 *  adapter receives `account/rateLimits/updated`, files it into its own session
 *  state for the `/status` markdown, and returns null to the client (measured
 *  in @agentclientprotocol/codex-acp, 2026-09-14). What it does do is write
 *  each one into the session's rollout as a `token_count` event, so that file
 *  is the only structured source a client can read without occupying the
 *  session with a prompt.
 *
 *  That makes this a read of a VENDOR-PRIVATE on-disk format, and the failure
 *  mode when Codex changes it is the one to keep: every field below is checked,
 *  and an unrecognized record yields NO window rather than a wrong number. The
 *  panel then says the same thing it says today.
 *
 *  `usedPercent` here is already 0..100 (`used_percent: 50.0` = half the
 *  weekly allowance), unlike Claude's 0..1 fraction two functions up. */
const CODEX_WINDOW_LABELS: Record<number, string> = {
  300: "5-hour",
  1440: "Daily",
  10080: "Weekly",
  43200: "Monthly",
};

/** A window we have no name for still has a length, and saying "10,080 minutes"
 *  is not saying it. Hours up to a day, then days — and never a guess. */
export function codexWindowLabel(windowMinutes: unknown): string | undefined {
  if (typeof windowMinutes !== "number" || !Number.isFinite(windowMinutes) || windowMinutes <= 0) return undefined;
  const named = CODEX_WINDOW_LABELS[windowMinutes];
  if (named) return named;
  if (windowMinutes < 60) return `${Math.round(windowMinutes)}-minute`;
  if (windowMinutes < 1440) return `${Math.round(windowMinutes / 60)}-hour`;
  return `${Math.round(windowMinutes / 1440)}-day`;
}

function codexWindow(slot: string, raw: any, observedAt: string): SubscriptionWindow | undefined {
  const usedPercent = percentage(raw?.used_percent);
  const label = codexWindowLabel(raw?.window_minutes);
  if (usedPercent === undefined || !label) return undefined;
  // Unix SECONDS, like Claude's resetsAt. A present-but-unusable value is a
  // record we do not understand, so it takes the window with it.
  let periodEnd: string | undefined;
  if (raw.resets_at !== undefined && raw.resets_at !== null) {
    if (typeof raw.resets_at !== "number" || !Number.isFinite(raw.resets_at) || raw.resets_at <= 0) return undefined;
    const reset = new Date(raw.resets_at * 1000);
    if (!Number.isFinite(reset.getTime())) return undefined;
    periodEnd = reset.toISOString();
  }
  return { usedPercent, label, periodType: `${slot}_${raw.window_minutes}m`,
    ...(periodEnd ? { periodEnd } : {}), observedAt };
}

/** `rateLimits` as Codex writes it, plus when it was written. */
export function codexSubscriptionWindows(rateLimits: any, observedAt: string): SubscriptionWindow[] {
  if (!isoDate(observedAt)) return [];
  const at = isoDate(observedAt)!;
  const windows = ["primary", "secondary"]
    .map((slot) => codexWindow(slot, rateLimits?.[slot], at))
    .filter((window): window is SubscriptionWindow => window !== undefined);
  // Only the general Codex bucket is account-wide. Other buckets can have
  // exactly the same durations, including a weekly model-specific limit.
  if (rateLimits?.limit_id === "codex") return windows;
  const label = typeof rateLimits?.limit_name === "string" ? rateLimits.limit_name.trim() : "";
  return windows.map(window => ({ ...window, periodType: "scoped_" + window.periodType,
    ...(label ? { label: window.label + " · " + label } : {}) }));
}

/** `resetsAtMs` is epoch milliseconds. Claude's `resetsAt` and Codex's
 *  `resets_at` are Unix seconds — multiplying this stamp puts the reset
 *  tens of thousands of years out. `usedPercent` is already 0..100. `tier`
 *  stays off the wire. A window we cannot label is dropped, not guessed. */
function musePeriodEnd(resetsAtMs: unknown): string | undefined {
  if (typeof resetsAtMs !== "number" || !Number.isFinite(resetsAtMs) || resetsAtMs <= 0) return undefined;
  const reset = new Date(resetsAtMs);
  return Number.isFinite(reset.getTime()) ? reset.toISOString() : undefined;
}

export function museSubscriptionWindows(usage: any, now = Date.now()): SubscriptionWindow[] {
  if (!usage || typeof usage !== "object") return [];
  const observedAt = new Date(now).toISOString();
  const windows: SubscriptionWindow[] = [];
  const rolling = usage.window;
  const rollingPercent = percentage(rolling?.usedPercent);
  const rollingLabel = codexWindowLabel(rolling?.windowDurationMins);
  const rollingEnd = musePeriodEnd(rolling?.resetsAtMs);
  if (rollingPercent !== undefined && rollingLabel && rollingEnd) {
    windows.push({ usedPercent: rollingPercent, label: rollingLabel,
      periodType: `window_${rolling.windowDurationMins}m`, periodEnd: rollingEnd, observedAt });
  }
  const weekly = usage.weekly;
  const weeklyPercent = percentage(weekly?.usedPercent);
  const weeklyEnd = musePeriodEnd(weekly?.resetsAtMs);
  if (weeklyPercent !== undefined && weeklyEnd) {
    windows.push({ usedPercent: weeklyPercent, label: "Weekly", periodType: "weekly",
      periodEnd: weeklyEnd, observedAt });
  }
  return windows;
}

export const SUBSCRIPTION_USAGE_MIN_INTERVAL_MS = 60_000;

/** Shared only by processes with the same effective credential context. No timers. */
export class SubscriptionUsageCache {
  windows: SubscriptionWindow[] = [];
  private attemptedAt = -Infinity;
  private pending?: Promise<void>;
  private revision = 0;
  get generation(): number { return this.revision; }

  snapshot(): SubscriptionWindow[] {
    const now = Date.now();
    this.windows = this.windows.filter(window => window.periodEnd === undefined || Date.parse(window.periodEnd) > now);
    return this.windows;
  }

  replace(windows: SubscriptionWindow[]): void {
    const current = this.snapshot();
    // A slow pull cannot replace a more recent reply. Scoped buckets also
    // arrive independently of the general Codex account windows.
    const retained = current.filter(previous => windows.length > 0 && (
      previous.observedAt > windows[0].observedAt
      || previous.periodType.startsWith("scoped_") !== windows[0].periodType.startsWith("scoped_")
    ));
    this.windows = mergeSubscriptionWindows(retained, windows);
  }

  invalidate(): void {
    this.revision++;
    this.windows = [];
    this.attemptedAt = -Infinity;
    this.pending = undefined;
  }

  async refresh(read: () => Promise<SubscriptionWindow[]>, now = Date.now(),
    minIntervalMs = SUBSCRIPTION_USAGE_MIN_INTERVAL_MS, keepLast = true): Promise<void> {
    if (this.pending) return this.pending;
    if (now - this.attemptedAt < minIntervalMs) return;
    this.attemptedAt = now;
    const revision = this.revision;
    const pending = (async () => {
      let windows: SubscriptionWindow[] = [];
      try { windows = await read(); } catch { /* Optional read: absence is not zero. */ }
      if (revision !== this.revision) return;
      if (windows.length || !keepLast) this.replace(windows);
      else this.snapshot();
    })();
    this.pending = pending;
    await pending;
    if (this.pending === pending) this.pending = undefined;
  }
}

/** A running CLI may retain its old login. Never rebind it to a new account. */
export class SubscriptionUsageBinding {
  readonly boundAt = Date.now();
  private readonly generation: number;
  private readonly local = new WeakSet<SubscriptionWindow>();
  constructor(
    readonly cache: SubscriptionUsageCache,
    private readonly context: string,
    private readonly currentContext: () => string,
  ) { this.generation = cache.generation; }
  get accountConfirmed(): boolean { return confirmedSubscriptionAccount(this.context); }
  invalidate(): void {
    if (this.cache.generation === this.generation) this.cache.invalidate();
  }
  current(): boolean {
    if (this.cache.generation !== this.generation) return false;
    if (this.context === this.currentContext()) return true;
    this.invalidate();
    return false;
  }
  snapshot(): SubscriptionWindow[] {
    if (!this.current()) return [];
    // A window with no reset is useful on its own chat, but has no safe
    // cross-chat lifetime. Keep the existing missing-reset note there.
    return this.cache.snapshot().filter(window => window.periodEnd || this.local.has(window));
  }
  observe(windows: SubscriptionWindow[]): void {
    if (!this.current()) return;
    for (const window of windows) this.local.add(window);
    this.cache.replace(windows);
  }
  merge(windows: SubscriptionWindow[]): void {
    if (!this.current()) return;
    for (const window of windows) this.local.add(window);
    this.cache.windows = mergeSubscriptionWindows(this.cache.snapshot(), windows);
  }
  async refresh(read: () => Promise<SubscriptionWindow[]>, minIntervalMs?: number): Promise<void> {
    if (this.current()) await this.cache.refresh(async () => {
      const windows = await read();
      for (const window of windows) this.local.add(window);
      return this.current() ? windows : [];
    }, Date.now(), minIntervalMs, this.accountConfirmed);
  }
}

/** File contents also detect an external login. Unreadable stores fail closed. */
const CREDENTIAL_ENV_KEYS: Partial<Record<AcpProvider, string[]>> = {
  grok: ["GROK_CODE_XAI_API_KEY", "XAI_API_KEY", "GROK_CODE_BASE_URL"],
  claude: ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_BASE_URL",
    "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY"],
  codex: ["OPENAI_API_KEY", "CODEX_API_KEY", "OPENAI_BASE_URL"],
};

type FileAccount = "grok" | "claude" | "codex";

export function subscriptionLoginFile(provider: FileAccount, env: NodeJS.ProcessEnv): string {
  const home = (process.platform === "win32" ? env.USERPROFILE : env.HOME) || homedir();
  if (provider === "grok") return path.join(env.GROK_HOME || path.join(home, ".grok"), "auth.json");
  if (provider === "codex") return path.join(env.CODEX_HOME || path.join(home, ".codex"), "auth.json");
  return path.join(env.CLAUDE_CONFIG_DIR || path.join(home, ".claude"), ".credentials.json");
}

function subscriptionLogin(provider: FileAccount, file: string): boolean {
  if (provider === "grok") return !!extractGrokAuthKey(file);
  const text = (value: unknown) => typeof value === "string" && !!value.trim();
  try {
    const data = JSON.parse(file);
    if (provider === "claude") {
      const login = data?.claudeAiOauth;
      return process.platform !== "darwin" && text(login?.accessToken)
        && (login.expiresAt === undefined || login.expiresAt > Date.now());
    }
    return !data?.OPENAI_API_KEY && text(data?.tokens?.account_id) && text(data?.tokens?.access_token);
  } catch { return false; }
}

export function confirmedSubscriptionAccount(key: string): boolean {
  return /^(grok|claude|codex):[a-f0-9]+:confirmed:/.test(key);
}

export function subscriptionCredentialContext(provider: AcpProvider, env: NodeJS.ProcessEnv): string {
  if (provider === "muse") return "muse:cli-owned";
  if (provider === "deepseek") return "deepseek:server-owned";
  if (provider === "vibe") return "vibe:server-owned";
  // Its backend binds the meter to the effective Google sign-in.
  if (provider === "agy") return "agy:server-owned";
  const file = subscriptionLoginFile(provider, env);
  const scope = provider + ":" + createHash("sha256").update(file).digest("hex");
  const keys = CREDENTIAL_ENV_KEYS[provider] ?? [];
  const effectiveEnv: NodeJS.ProcessEnv = { ...env, GROK_CODE_XAI_API_KEY: env.GROK_CODE_XAI_API_KEY || env.XAI_API_KEY };
  const hash = createHash("sha256").update(JSON.stringify(keys.map((key) => effectiveEnv[key] ?? null)));
  const oauth = provider === "claude" && !!env.CLAUDE_CODE_OAUTH_TOKEN?.trim();
  const overridden = keys.some(key => key !== "CLAUDE_CODE_OAUTH_TOKEN" && effectiveEnv[key]);
  let confirmed = oauth && !overridden;
  try {
    const contents = readFileSync(file, "utf8");
    hash.update(contents);
    confirmed ||= !overridden && subscriptionLogin(provider, contents);
  }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") return `${scope}:unreadable:${randomUUID()}`;
    hash.update("absent");
  }
  return `${scope}:${confirmed ? "confirmed" : "local"}:${hash.digest("hex")}`;
}
