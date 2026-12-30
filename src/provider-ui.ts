import type { ModelInfo } from "./acp";
import type { AcpProvider, BackendSessionListEntry } from "./acp-backend";
import { INTERNAL_PROVIDERS, usesAdapterHistory } from "./acp-backend";
import { normalizeWorkspaceFsPath } from "./host";
import { chatMentionTitle } from "./chat-mentions";
import type { SessionListEntry, SessionMetaOverrides } from "./sessions";

export const PROVIDER_ORDER: readonly AcpProvider[] = INTERNAL_PROVIDERS;

export function providerDisplayName(provider: AcpProvider): string {
  if (provider === "codex") return "Codex";
  if (provider === "claude") return "Claude";
  if (provider === "muse") return "Muse Code";
  if (provider === "deepseek") return "DeepSeek";
  if (provider === "vibe") return "Mistral Vibe";
  if (provider === "agy") return "Antigravity";
  return "Grok";
}

export type ProviderConnections = Partial<Record<AcpProvider, boolean>>;

export interface ProviderModelCacheEntry {
  models: ModelInfo[];
  currentModelId?: string;
  seenAt: number;
  /**
   * The CLI version this catalog was read from, when it was known.
   *
   * The catalog is whatever the agent's CLI advertises, so a CLI update can
   * add or remove models — and this cache is persisted, so without a stamp to
   * compare against, nothing ever re-read it. Absent on entries written before
   * this existed, which is treated as "unknown" and re-read once.
   */
  cliVersion?: string;
}

export type ProviderModelCache = Partial<Record<AcpProvider, ProviderModelCacheEntry>>;

export interface ProjectProviderDefault {
  provider: AcpProvider;
  modelId?: string;
}

export type ProjectProviderDefaults = Record<string, ProjectProviderDefault>;

export interface CodexHistoryHighWater {
  updatedAt: number;
  id: string;
}

export interface ProviderHistoryCursor {
  grokOffset: number;
  codexHighWater?: CodexHistoryHighWater;
}

export interface GrokHistorySlot {
  entry: SessionListEntry;
  offset: number;
}

export interface GrokHistoryPage {
  /** Visible disk slots in index order, including the first one beyond the
   * page if present. A live-only row has no slot. */
  slots?: readonly GrokHistorySlot[];
  entries: readonly SessionListEntry[];
  nextOffset: number;
  total: number;
}

export interface ProviderModelInfo extends ModelInfo {
  provider: AcpProvider;
  defaultImplied?: boolean;
}

export function projectProviderKey(cwd: string, platform: NodeJS.Platform = process.platform): string {
  return normalizeWorkspaceFsPath(cwd, platform);
}

/** A provider session id is globally unique. Any collection crossing provider,
 * cache, or live/disk boundaries must collapse on id alone before it reaches a
 * renderer. The newest record wins because it carries the freshest title/cwd. */
export function dedupeSessionEntriesById(
  entries: readonly SessionListEntry[],
): SessionListEntry[] {
  const byId = new Map<string, SessionListEntry>();
  for (const entry of entries) {
    const previous = byId.get(entry.id);
    if (!previous || entry.updatedAt > previous.updatedAt) byId.set(entry.id, entry);
  }
  return [...byId.values()];
}

export function connectedProviderIds(
  connections: ProviderConnections,
  located: Partial<Record<AcpProvider, boolean>>,
): AcpProvider[] {
  return PROVIDER_ORDER.filter((provider) => connections[provider] === true && located[provider] === true);
}

/**
 * Connected AND able to answer — the set a new session may be handed to.
 *
 * "Connected" only means the user linked this provider and we can find its
 * binary. A provider whose credentials have since lapsed is still connected and
 * still located, so it stayed at the head of {@link connectedProviderIds} and
 * captured every new empty session: the owner had Grok and Claude unconnected,
 * Codex connected with expired credentials, and got dropped into "Complete
 * codex login" on a fresh session he might have wanted Grok for.
 *
 * Keep both functions. Deciding whether to OFFER a sign-out, or whether to show
 * a provider as stale at all, genuinely wants "connected"; deciding who runs a
 * turn wants this.
 */
export function usableProviderIds(
  connections: ProviderConnections,
  located: Partial<Record<AcpProvider, boolean>>,
  needsLogin: Partial<Record<AcpProvider, boolean>>,
): AcpProvider[] {
  return connectedProviderIds(connections, located).filter((provider) => needsLogin[provider] !== true);
}

export function providerLoginState(provider: AcpProvider): "auth-required" | "codex-login" | "claude-login" | "muse-login" | "agy-login" | "deepseek-login" | "vibe-login" {
  if (provider === "codex") return "codex-login";
  if (provider === "claude") return "claude-login";
  if (provider === "muse") return "muse-login";
  if (provider === "deepseek") return "deepseek-login";
  if (provider === "vibe") return "vibe-login";
  if (provider === "agy") return "agy-login";
  return "auth-required";
}

export function missingProviderState(provider: AcpProvider): "missing-cli" | "missing-codex" | "missing-claude" | "missing-muse" | "missing-agy" | "missing-deepseek" | "missing-vibe" {
  if (provider === "codex") return "missing-codex";
  if (provider === "claude") return "missing-claude";
  if (provider === "muse") return "missing-muse";
  if (provider === "deepseek") return "missing-deepseek";
  if (provider === "vibe") return "missing-vibe";
  if (provider === "agy") return "missing-agy";
  return "missing-cli";
}

export function findCachedAdapterSession(
  catalogs: Iterable<readonly SessionListEntry[]>,
  id: string,
  allowedCwds: readonly string[],
  belongsToAllowedCwd: (cwd: string, allowedCwds: readonly string[]) => boolean,
): SessionListEntry | undefined {
  for (const entries of catalogs) {
    const found = entries.find((entry) =>
      !!entry.provider && usesAdapterHistory(entry.provider) && entry.id === id && belongsToAllowedCwd(entry.cwd, allowedCwds)
    );
    if (found) return found;
  }
  return undefined;
}

export function findCachedCodexSession(
  catalogs: Iterable<readonly SessionListEntry[]>,
  id: string,
  allowedCwds: readonly string[],
  belongsToAllowedCwd: (cwd: string, allowedCwds: readonly string[]) => boolean,
): SessionListEntry | undefined {
  const found = findCachedAdapterSession(catalogs, id, allowedCwds, belongsToAllowedCwd);
  return found?.provider === "codex" ? found : undefined;
}

export function modelsForConnectedProviders(
  providers: readonly AcpProvider[],
  cache: ProviderModelCache,
  live?: { provider: AcpProvider; models: readonly ModelInfo[]; currentModelId?: string },
): ProviderModelInfo[] {
  const out: ProviderModelInfo[] = [];
  for (const provider of PROVIDER_ORDER) {
    if (!providers.includes(provider)) continue;
    const source = live?.provider === provider && live.models.length
      ? live.models
      : cache[provider]?.models ?? [];
    if (!source.length) {
      out.push({
        provider,
        modelId: "",
        name: `${providerDisplayName(provider)} default`,
        description: "Uses this agent's default model",
        defaultImplied: true,
      });
      continue;
    }
    for (const model of source) out.push({ ...model, provider });
  }
  return out;
}

/**
 * Recency for an adapter history row.
 *
 * Prefer the activity this host observed (`activeAt` — first-seen listing
 * time as a baseline, then send and turn end). The adapter's own stamp is
 * used only when we have never seen the row.
 *
 * Claude restamps `updatedAt` on `session/load` (measured on a fresh
 * process), so `Math.max(reportedAt, activeAt)` is exactly what lets an
 * open win. Codex does not restamp (measured twice), but pinning to our
 * clock is still what we want: opening must not promote the row.
 *
 * Trade-off: work done to that session outside this extension (Claude
 * Code CLI, another host, the Codex app) stops promoting the row. Unlike
 * grok we cannot pick a different on-disk file — there is no better
 * signal available for either adapter.
 */
export function adapterActivityAt(
  provider: AcpProvider,
  reportedAt: number,
  activeAt?: number,
): number {
  if (typeof activeAt !== "number") return reportedAt;
  if (provider === "codex" || provider === "claude") return activeAt;
  return Math.max(reportedAt, activeAt);
}

export function adapterEntriesEligibleForClear<T>(
  caches: ReadonlyArray<{ provider: AcpProvider; entries: readonly T[] }>,
  refreshed: ReadonlySet<AcpProvider>,
): T[] {
  return caches.flatMap((cache) => refreshed.has(cache.provider) ? [...cache.entries] : []);
}

export function adapterListEntry(
  raw: BackendSessionListEntry,
  overrides: SessionMetaOverrides,
  provider: AcpProvider,
  now = Date.now(),
): SessionListEntry {
  const meta = overrides[raw.sessionId];
  const title = !meta?.continuationFile && typeof raw.title === "string" ? chatMentionTitle(raw.title).trim() : "";
  const parsed = typeof raw.updatedAt === "number"
    ? raw.updatedAt
    : Date.parse(String(raw.updatedAt ?? ""));
  const reportedAt = Number.isFinite(parsed) ? parsed : now;
  // dsh lists only id/cwd. Listing or reopening is not conversation activity.
  const updatedAt = provider === "deepseek"
    ? meta?.activeAt ?? meta?.sentAt ?? 0
    : adapterActivityAt(provider, reportedAt, meta?.activeAt);
  const customName = meta?.customName?.trim() || undefined;
  const autoName = meta?.autoName?.trim() || title;
  return {
    id: raw.sessionId,
    cwd: raw.cwd,
    displayName: customName || autoName || (updatedAt ? `Untitled (${new Date(updatedAt).toLocaleDateString()})` : "Untitled"),
    rawSummary: title,
    customName,
    updatedAt,
    createdAt: raw.createdAt === undefined ? updatedAt : (typeof raw.createdAt === "number" ? raw.createdAt : Date.parse(raw.createdAt)) || updatedAt,
    numMessages: raw.turnCount ?? 0,
    ...(raw.modelId ? { modelId: raw.modelId } : {}),
    ...(raw.branch ? { branch: raw.branch } : {}),
    provider,
    pinnedAt: meta?.pinnedAt,
  };
}

export function codexListEntry(
  raw: BackendSessionListEntry,
  overrides: SessionMetaOverrides,
  now = Date.now(),
): SessionListEntry {
  return adapterListEntry(raw, overrides, "codex", now);
}

/** Normalize `codex --version` output (`codex-cli 0.147.0`, etc.) for display. */
export function parseCodexVersionOutput(output: string): string {
  return /(?:^|\s)v?(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)(?:\s|$)/.exec(output.trim())?.[1] ?? "";
}

export function versionIsOlder(current: string, target: string): boolean {
  const parts = (value: string) => value.split(/[.-]/, 3).map((part) => Number.parseInt(part, 10));
  const a = parts(current);
  const b = parts(target);
  if (a.some((part) => !Number.isFinite(part)) || b.some((part) => !Number.isFinite(part))) return false;
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] < b[index];
  }
  return false;
}

export function mergeProviderSessionEntries(
  grokEntries: readonly SessionListEntry[],
  adapterEntries: readonly SessionListEntry[],
  providers: readonly AcpProvider[],
  query = "",
): SessionListEntry[] {
  const q = query.trim().toLowerCase();
  const entries = [
    // Grok rows are disk/buffer-truth (same contract as the unfiltered page).
    // Adapter rows come from session/list, so they stay connection-gated.
    ...grokEntries,
    ...adapterEntries.filter((entry) => !entry.provider || providers.includes(entry.provider)),
  ];
  return dedupeSessionEntriesById(entries)
    .filter((entry) => !q || entry.displayName.toLowerCase().includes(q) || entry.worktreeLabel?.toLowerCase().includes(q))
    .sort(compareHistoryEntries);
}

export function compareHistoryEntries(a: CodexHistoryHighWater, b: CodexHistoryHighWater): number {
  return b.updatedAt - a.updatedAt || a.id.localeCompare(b.id);
}

function followsCodexHighWater(
  entry: SessionListEntry,
  highWater: CodexHistoryHighWater | undefined,
): boolean {
  if (!highWater) return true;
  return entry.updatedAt < highWater.updatedAt ||
    (entry.updatedAt === highWater.updatedAt && entry.id.localeCompare(highWater.id) > 0);
}

/** A filtered page can stop inside a Grok window. Consume only a prefix
 * of its disk slots, then sort the result by exact timestamps. For callers
 * supplying an opaque window, respect its original all-or-nothing cursor. */
export function mergeProviderHistoryPage(
  grok: GrokHistoryPage | undefined,
  codexEntries: readonly SessionListEntry[],
  cursor: ProviderHistoryCursor,
  limit = Number.MAX_SAFE_INTEGER,
): { entries: SessionListEntry[]; providerCursor: ProviderHistoryCursor; hasMore: boolean } {
  const codexRemaining = dedupeSessionEntriesById(codexEntries)
    .sort(compareHistoryEntries)
    .filter((entry) => followsCodexHighWater(entry, cursor.codexHighWater));
  let grokOffset = grok?.nextOffset ?? Math.max(0, cursor.grokOffset);
  let grokEntries = grok?.entries ?? [];
  let grokHasMore = !!grok && grokOffset < grok.total;
  let codexPage: SessionListEntry[];
  if (grok?.slots) {
    // The slot after the last one used is the first safe resume point.
    const stop = grok.slots.findIndex(({ entry }, i) => {
      const adapter = codexRemaining[limit - i - 1];
      return i >= limit || (adapter && compareHistoryEntries(adapter, entry) < 0);
    });
    grokHasMore = stop >= 0;
    if (grokHasMore) {
      grokOffset = grok.slots[stop].offset;
      const deferred = new Set(grok.slots.slice(stop).map(slot => slot.entry.id));
      grokEntries = grokEntries.filter(entry => !deferred.has(entry.id));
    }
    codexPage = codexRemaining.slice(0, limit - (grokHasMore ? stop : grok.slots.length));
  } else if (grokHasMore) {
    const oldest = Math.min(...grokEntries.map(entry => entry.updatedAt));
    codexPage = codexRemaining.filter(entry => entry.updatedAt >= oldest);
  } else {
    codexPage = codexRemaining.slice(0, Math.max(0, limit));
  }
  const lastCodex = codexPage.at(-1);
  const providerCursor: ProviderHistoryCursor = {
    grokOffset,
    ...(lastCodex
      ? { codexHighWater: { updatedAt: lastCodex.updatedAt, id: lastCodex.id } }
      : cursor.codexHighWater
        ? { codexHighWater: cursor.codexHighWater }
        : {}),
  };
  return {
    entries: dedupeSessionEntriesById([...grokEntries, ...codexPage]).sort(compareHistoryEntries),
    providerCursor,
    hasMore: grokHasMore || codexPage.length < codexRemaining.length,
  };
}
