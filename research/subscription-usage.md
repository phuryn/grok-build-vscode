# Subscription usage in the ring and context popover (#159)

The account capacity section is separate from context occupancy and appears in
both app purposes. Session total, Last turn, and the structured context breakdown
retain their existing coding-purpose gate. Missing measurements show “No
subscription usage reported yet.”, without a meter. Claude has its own empty
message. Antigravity and Vibe omit the empty section. DeepSeek omits it entirely.

## Provider contract

Based on the owner's probes of 2026-09-13; this implementation does not run new
provider probes or model turns to obtain capacity.

- Grok: `_x.ai/billing`, with `{}` parameters. Only
  `config.creditUsagePercent` and `config.currentPeriod.{type,start,end}` are
  consumed. The measured period is weekly, and that is the only label we claim:
  `creditUsagePercent` sits on `config` rather than on the period, so an
  unrecognized period type keeps the number under the neutral label "Current
  period" instead of blanking the panel for a plan we have never seen. A missing
  or non-string type is still rejected. The optional-method handling latches
  `-32601` for the lifetime of the process and logs the missing capability once.
- Claude: `usage_update._meta["_claude/rateLimit"]`, on the update itself, passes
  through `normalizeClaudeUpdate`. A parent-session event replaces the last
  named window; ordinary usage updates without this metadata leave it alone.
  `utilization` is a fraction (0..1); `resetsAt` is Unix seconds. The fraction
  is **measured**, not inferred from the typing, because the SDK's other
  `utilization` — `SDKControlGetUsageResponse.rate_limits`, behind `/usage` —
  is documented "0-100" and rendered as a percent by the adapter. Same word,
  opposite scale. In the shipped Claude binary `rate_limit_info` is built from
  the `anthropic-ratelimit-unified-*` response headers and the CLI's own key
  for those objects is `Math.round(utilization * 100)`. Labels distinguish
  five-hour, weekly, Opus, Sonnet, included overage, and overage windows. The SDK
  may omit reset time and never supplies period start here: these remain absent,
  with an explicit “Reset time not reported.” when necessary. Opening the
  popover can also read the SDK's full account report. Each subsequent reply
  replaces only its own window, keeping the other reported limits.
- Muse: MSP `usage/read` after each completed turn, and the `usage/changed`
  notification, which carries no session id. The adapter forwards the raw
  payload as `_muse/subscription_usage` `{sessionId, usage}` only once a
  session exists. A failed read is logged and does not fail the turn. An
  omitted `usage` member (nothing observed yet) sends nothing, so it does not
  clear a window already on screen. `museSubscriptionWindows` keeps the
  rolling window and the weekly block. `usedPercent` is already 0..100 and is
  clamped by `percentage()`. `resetsAtMs` is epoch milliseconds — Claude and
  Codex reset fields are Unix seconds. The rolling window's label is
  `codexWindowLabel(windowDurationMins)` (300 is "5-hour"); the weekly block
  is "Weekly". A malformed window is dropped. `tier` is not shown. The
  popover does not trigger a read. A new Muse process starts empty.
- Codex exposes no ACP subscription surface. `readCodexSubscriptionWindows`
  reads a bounded tail of the attached conversation's rollout. The file
  survives login changes and its records carry no account id. Only events
  since this process bound a confirmed login can seed the account cache.
  The `codex` bucket supplies account windows. Other buckets stay separate
  even when they have the same durations. No `/status` or `/usage` prompt.
- Antigravity keeps its Google quota groups filtered to the selected model.
  Vibe sends the reported budget and its `paygEnabled` flag. Both readings
  stay local to the reporting chat.

## Cache and delivery

`src/subscription-usage.ts` normalizes fresh objects containing only
`usedPercent`, `label`, `periodType`, optional `periodStart`/`periodEnd`, and
`observedAt`, plus Vibe's flag. Never forward `config`, balances, on-demand
amounts, unified-billing flags, or billing-period dates. In particular,
`billingPeriodEnd` is not the reset boundary.

`SubscriptionUsageBinding` shares a host-memory `SubscriptionUsageCache`
only with a matching, confirmed credential context. The key covers provider,
effective login file, its contents and authentication overrides. Grok requires
a recognized xAI login. Codex requires the signed-in account and access token
in its login file. Claude requires its file-backed OAuth login outside macOS
or an explicit OAuth token. API overrides, absent or unreadable stores, opaque
keychains and fixed provider identifiers such as `muse:cli-owned` cannot
establish shared identity. The existing per-process popup readings remain
available when the agent reports them. Only confirmed readings carry the
optional `accountConfirmed: true` flag. Credentials and digests stay on the host.

The host checks the context before and after launch, on snapshots, when an
observation arrives and when a read completes. Login changes, sign-out and
credential failures retire bindings and invalidate pending reads. File watchers
also clear live snapshots on changes to the host's default login files. A CLI
may retain its original login, so only a new process can bind again. A token
rotation also invalidates the reading. Dated windows expire independently at
their reset. Windows with no reset stay on the reporting chat only. A failed
pull cannot replace an unexpired confirmed reading. A newer observation wins
over an older result that arrives late.

`refreshSubscriptionUsage` publishes the cache at startup before any reply.
Grok reads at startup and on popover open. Codex also reads after a live
turn. Claude pulls on popover open or reconnect with no reading, at most
every five minutes per cache. Muse supplies events only. Grok's minimum
interval is 60 seconds, including
failed attempts, with in-flight coalescing. There are no refresh timers: auxiliary
ACP responses re-arm pending prompt idle timers, so polling would mask a hung
prompt. Existing `refreshContextDetails` traffic does not refresh subscription
usage. Incoming UI frames only redraw this section.

The dedicated `subscriptionUsage` message mirrors to an
authenticated phone under the session's project scope. It is transient and never
enters transcript buffers, persisted history, or exports. `sessionUiSnapshot`
and history snapshot delivery send the latest value (including an empty list),
so reconnects and focus changes cannot recover old billing snapshots.

## Verification

`subscription-usage.test.ts`, `subscription-usage.dom.test.ts`, and the ACP client
tests cover normalization, explicit remote field omissions, unsupported methods,
credential changes and late responses, cache coalescing without timers, the
Claude update/envelope distinction, Muse millisecond resets and per-process
caches, singular replacement, empty states, independent
context occupancy, both app purposes, and reconnect snapshots.
