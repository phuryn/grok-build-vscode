# Architecture

Grok session context-window choices use `AcpClient.contextWindowSelection` and the identity-checked `setContextWindow` control. A size is chosen in the context popup's dropdown or with host-routed `/context-window <size>`; both track the last size `session/info` confirmed, except that while a change is in flight the dropdown shows the size just requested. A model change only changes the model and requests no window size; if the new model's window differs, the compaction limit's launch percentage maps to a different token count. See [native context-window selection](../research/context-window-selection.md).


How the Grok Build VS Code and desktop clients are put together, and the places
they deliberately stop being "thin." For day-to-day usage see the
[README](../README.md); for the test layers see [TESTS.md](../TESTS.md).

## The thin-client boundary

The host is a UI shell over `grok agent stdio`, the pinned
`@agentclientprotocol/codex-acp` and `@agentclientprotocol/claude-agent-acp` adapters,
the bundled Muse adapter (`adapters/muse/`) driving the installed Muse CLI
through the pinned official SDK, Google's `agy acp` CLI, or DeepSeek's official dsh harness on a private Node, on desktops
and cloud machines. It speaks JSON-RPC over the
[Agent Client Protocol (ACP)](https://agentclientprotocol.com) on the selected
backend's stdin/stdout and renders one internal event vocabulary. Conversation
state remains in the selected CLI; provider identity and presentation state live
in the host.

| Lives in the CLI | Lives in the extension |
|---|---|
| Provider-owned conversation history and memory | Chips list (active editor + drag-added files) |
| MCP servers, subagents, plugins | Provider connection/model caches and immutable per-session provider metadata |
| Tool execution and model state | Grok auto-approval and client Plan gate; Codex permission presentation |
| Grok plan text on disk (`~/.grok/sessions/<…>/plan.md`) | Webview UI state, popovers, slash filter, pending diff per `toolCallId` |

Kill the host and its backend child dies with it; kill the backend and the host
surfaces an error and offers a fresh chat. Starting a new chat with **+** parks the previous chat in the pool
and starts another; explicit restarts replace that session’s child. Persisted
provider history survives.

## Message flow

```
webview / browser
       │ additive HostMsg/WebviewMsg (session.provider, providerState, models)
       ▼
sidebar host ──► AcpClient ──► GrokBackend   ──► grok agent stdio
                         ├────► CodexBackend  ──► node codex-acp (CODEX_PATH=codex)
                         ├────► ClaudeBackend ──► node claude-agent-acp
                                                   (CLAUDE_CODE_EXECUTABLE=claude)
                         ├────► MuseBackend   ──► node muse-adapter/main.mjs
                                                   ──► muse serve (MSP via SDK)
                         ├────► AgyBackend    ──► agy acp
                         └────► DeepSeekBackend ──► dsh, profile acp or sdk-minimal (private Node,
                                                   pinned managed npm ci)
       ▲                         │
       └── established internal events ◄── Codex wire normalization
```

Grok supplies the mandatory `fs/*` and `terminal/*` callbacks, native
`x.ai/exit_plan_mode` / `x.ai/ask_user_question`, and its private notification
rail. Codex executes commands and edits server-side; its adapter sends ordinary
tool/diff updates and `session/request_permission`, including plan review.

`syncHumanWait(session)` suspends the ACP prompt idle timeout while any question,
permission, or plan request is held. `AcpClient.setHumanWaitActive` immediately
re-arms pending prompt timers; closing the last request starts a fresh idle interval.
The independent absolute cap (24 hours by default) continues throughout. Turn
completion, cancellation, and client teardown/replacement clear the wait.

With `rewindConfirmation`, the view that invokes Grok Edit or Rewind asks
about removed messages and file changes. The confirmation states how many later turns Rewind will remove.
With `rewindKeepFiles`, that view offers **Undo files** and focused **Keep files**.
The optional boolean `keepFiles` selects `conversation_only` when true and
`all` otherwise. The host checks its type at ingress. An older host without
the capability gets the original confirmation, since it can ignore unknown fields.
A linked replay's `historyBatch.droppedUserBubbles` carries the number of omitted
prompt turns so visible prompt positions still refer to the full conversation. Incoming
agent messages and helper reports consume the same rewind positions as prompts from the
person. A helper report has a hidden transcript boundary on live delivery and replay.
A confirmed
request names its conversation. For older views the host asks only when files would change. Host-owned
file confirmations are transient: neither `uiConfirmRequest`
nor `uiConfirmResolved` is replayed. The first answer from the owning session
consumes the decision and broadcasts `uiConfirmResolved`; teardown/replacement
drains outstanding decisions as false. Resolution dismisses only the matching
modal and suppresses a second answer, without claiming the rewind succeeded.

`initialize` uses `acpClientCapabilities(provider, grokVersion, versionVerified)`:
only a live-verified grok >= 1.0.4 withholds `readTextFile` so the CLI's
image-aware `read_file` runs (#79). Measured 1.0.4+ builds treat client fs as
all-or-nothing, so that also stops write delegation. 0.2.x, 1.0.0–1.0.3,
Codex, an unreadable version, and a cache/unverified banner keep
`readTextFile: true`. The handlers still exist (`fs/read_text_file`,
`fs/write_text_file`, `terminal/{create,output,wait_for_exit,kill,release}`);
`terminal` is a separate capability.

`AcpClient` has a provider seam at the wire's divergence points. The default
`grokBackend` is an identity adapter. `CodexBackend` and `ClaudeBackend` spawn
the pinned `@agentclientprotocol/*-acp` entry points under Node with
`ELECTRON_RUN_AS_NODE=1` and the user's own CLI path (`CODEX_PATH` /
`CLAUDE_CODE_EXECUTABLE`). Claude's adapter is unbundled ESM, so the vsix also
packs its JS deps and never the optional native SDK binaries. Both adapters
normalize models, config options, usage, titles, and `session/list` into the
existing host shapes. Plan enforcement stays in the adapter/CLI, so the Grok
terminal/fs Plan gate is off for those providers. Claude authentication stays
in Anthropic's own `claude` CLI — this host never implements, proxies, holds,
or forwards Claude credentials. Muse also owns its credentials: after a successful
`muse login`, the host observes credential-file presence without reading its contents.
Muse exposes no credential-status probe; later authentication failures set `needsLogin`.
`INTERNAL_PROVIDERS` includes all seven identities (including Antigravity's `agy`, `deepseek`, and `vibe`); `ACP_PROVIDERS` retains the legacy
three-id vocabulary. Muse UI requires its `providerState` advertisement, with
actions separately gated by capabilities. Steering and `/compact` follow the installed CLI's method index. The adapter passes AFK's session MCP servers only when the runtime grants `sessionMcp` and workspace trust is on. Each new Muse process uses the current host-local `grok.museTrustWorkspaces` value, on by default, even on resume. `supportsModeSwitching` and history deletion stay off.
The picker still offers Agent and Auto accept (`supportsAutoAccept`); Plan is not
offered, and Auto accept selects only the once-scoped allow. Its effort picker uses the SDK
vocabulary through `session/set_config_option` → MSP `session/setReasoningEffort`.
Muse’s offered allow choices and scope labels are retained; host program grants
do not replace them.

Connection is a stored choice, not something a probe can discover.
`grok.providerConnections.v2` (`PROVIDER_CONNECTIONS_KEY`) records that the user
pressed Connect; `hasProviderConsent` reads that boolean and nothing else. A
located binary and a successful probe never write it, and
`migrateProviderConnections` stores an empty map when `.v2` is absent rather
than importing `grok.providerConnections`. Locating a CLI (`locateProvider`) is
a filesystem check and still runs without consent, because Connect cannot be
offered for a binary that is not on disk. Executing one does not. An
unconnected provider's binary is never run on the extension's own initiative —
not for history, a model catalog, a version read, a credential probe, adapter
empty-session deletion (`discardAdapterEmptySession`), an update, or a login
retry. An action the person invokes by name still runs: **AFK Pilot: Log Out** runs
`grok logout` whether or not Grok is connected (it offers another agent's
logout only while that agent is connected).
`providerRunSignal` aborts when consent is absent; `execProviderCli` refuses
to spawn on that signal, and every `AcpClient` for that provider is constructed
with it.

`connected` on the `providerState` frame is consent plus a located binary
(`connectedProviderIds` in `provider-ui.ts`). It is not a working credential.
`needsLogin` is a separate in-memory flag: the credential is unproven or has
lapsed. Surfaces treat `connected && needsLogin !== true` as a healthy account
(`providerConnectedNow` in `media/settings.js`); `usableProviderIds` is the
same test for who may take a new turn. Pressing Connect sets `needsLogin`
before `setProviderConnected` posts, so the first frame that says connected
already says the credential is unproven — Settings acts on that frame, and a
healthy one drops the bar that finishes sign-in and offers Disconnect (Sign
out, the vendor logout, on a cloud environment). The flag is not stored. Device-login verification, an
explicit Re-check, and a real turn clear it. So does a Codex or Claude warm-up
that fails for a reason that is not about credentials (an `Internal error` from
`session/new`, say): such a failure says nothing about the sign-in, and a flag
left standing once kept Codex unusable however often the person signed in. A
cleared flag therefore means "no evidence the credential is bad", not proof it
is good; the next real turn is what settles it. A
credential failure leaves the account connected.

On a linked page, `onboardingChecking` suppresses the expired sign-in card
during a first Connect. A healthy account snapshot ends the check on success.
Cancellation, failure and unavailable sign-in (including Codex setup advice
alone) return the offer immediately. Only starting, waiting and verifying
count as a running device login.

`grok.providerModelCache` holds each provider's last advertised model list,
and `grok.projectProviderDefaults` holds the last provider/model for each
normalized project path. VS Code globalState and the desktop `globalState.json`
memento use these exact keys. An empty cached `modelId` means “use that
provider's default,” not “no selection.” Codex and Claude fill that cache only
after consent, from `reprobeProviderCredentials`
(`warmConnectedCodexModels` / `warmConnectedClaudeModels`): a short-lived
adapter creates a session in a temporary scratch cwd, stores the advertised
models, deletes that throwaway session through ACP, and disposes. That runs
on Re-check, on each rung of the desk terminal watcher (the first immediately
after Connect), when `refreshProviders` asks for credentials, when a connected
CLI's version changes against an existing cache, and on device-login
verification — for Claude only when `claude auth status` cannot answer, since
that check runs first. The Connect press records consent and reads
`--version`; on the desk it is the watcher that opens the warm-up session. A warm-up failure is logged and does not clear consent.

A vendor can add models without a CLI update, so age counts too
(`model-refresh.ts`). Two minutes after the panel's or a remote page's first
frame, then every hour while the window is open, `refreshStaleModelLists` takes
each usable provider whose list is over 24 hours old, one at a time, and
`rereadProviderModels` asks it again without a prompt: Grok, Codex, Claude and
DeepSeek through the probes above, Muse through `initialize` alone, Antigravity
through a blank conversation that `removeAgyConversation` deletes afterwards
(it has no `session/delete`). Codex archives its thread on ACP's delete and
lists archived threads, so `codex delete --force <id>` follows. The attempt is
stored in `grok.modelRefreshAttempts` before the read, beside the lists and for
every window of the same app, so an agent that cannot answer is asked once a
day. Such a read never sets `needsLogin`, never replaces a list with an empty
one, and repaints pickers only when the list changed. A chat that is already
open keeps the list its own session gave for its agent; the next new chat
starts from the new one. A changed CLI version and Settings' credential Refresh
read Muse the same way. The credential Refresh reads Antigravity too; its
background startup read also supplies the current mode catalog.

If no Codex binary is found, onboarding installs the latest stable Codex package
into versioned global storage. `resolveCodexManagedRelease` allows four seconds
for the release lookup and requires the platform asset's exact official URL and
SHA-256 digest. The pinned `rust-v0.166.0` release and its checked-in hashes
provide the floor and the download target when lookup fails. The installer
streams the archive to a sibling staging file, verifies SHA-256 before
decompression, preserves POSIX file modes, and publishes with an atomic rename.
Discovery checks the configured path, PATH and editor bundles before picking
the highest numeric managed version with an executable. Install progress and
cancellation stay host-local.

The first selection of a connected managed Codex starts `updateManagedCodexOnUpgrade`
in the background. An exclusive marker in global storage allows one attempt per
AFK version across windows, including failed attempts. A successful fresh
install creates that version's marker too. The background attempt and the
Settings Update share a 15-minute deadline (the package is about 215 MB) and
install only a newer release. A chat can start on its
selected binary while the package downloads. Later starts pick up the published
version. Best-effort pruning retains the binary selected before the download and
any newer versions.

More models puts pinned models in one Pinned group, then shows the remaining
catalog by provider, Grok first. Pin changes move the existing row immediately.
Headings and spacing divide the groups. Only selection, hover and keyboard focus
fill a row. The filter, list and provider action reserve the same scrollbar gutter. The host can correct the order or
membership while the picker is open. Choosing a model chooses the backend and persists
it in the session's `grok.sessionMeta` override. Absent metadata means Grok for older installations.
An empty conversation may switch providers through the same discard-and-restart
path on the desk and remotely. An idle conversation with history continues in a new
chat using the selected provider, in the same view and worktree. The host infers the
owner of a cached model for older provider-blind requests. The additive `provider` field travels
in session/history frames through `HostMsg` to the shared webview and browser client.
The `providerContinuation` field on `providerState` enables cross-provider rows
in existing chats. The model picker and Pick Model command both ask before
opening the new chat and making the current chat read-only. The host stores reciprocal IDs in `grok.sessionMeta` and
publishes the links on `sessionName`. They use the existing `resumeSession` route.
A chat that continued in another is read-only: the renderer swaps its composer for
the superseded card, here pointing at the new chat, and disables rewind, edit and
fork. The host's send path refuses a send into it and hands the text back, so an
older client cannot write there either.
Restoring an editor conversation or split pane keeps that conversation's identity and loads
the read-only preview without starting its agent. The renderer suppresses a
conversation-scoped start error only while opening or restoring a different
conversation.
Picking another agent's row asks in a dialog before it opens the new chat.
`provider-continuation.ts` saves the available native post-compaction record or the
rendered buffer in global storage. The ACP prompt prepends a private text block
to the next ordinary send and the host strips it during replay. The continuation
owns the file through deletion, including after the first send consumes the block.
Before a new chat's agent starts, the host sends the `sessionTarget` frame
(never buffered, never for a reopened chat) with the provider, model and effort it is
starting, so the composer shows the chat being started rather than the one left.
An empty chat whose agent cannot start never gets a `session` frame. When another
connected agent can be used, the host sends `otherAgentModels` instead. It carries the
failed provider and, for each other agent, its known models or a default entry. The linked snapshot includes that frame so a fresh page
can identify the chat's provider and offer the same recovery picker.
When sign-in succeeds, `retargetNeedsProviderSessions` also starts empty chats
waiting for that agent, including those held for detached tabs. A tab returning
during startup gets `sessionTarget` in its snapshot so the picker shows loading
until the agent supplies its models.

Every remote snapshot also carries the relay-safe `providerState` frame
(`id` + `connected`, optional `needsLogin`, plus CLI/adapter version facts probed only while that provider is connected). Chat rows show the agent mark independently of connection count. The local Connect cards use optional `cliFound` from the existing `locatedProviders()` pass, or the existing Antigravity and Vibe installation flags. Linked pages make no claim about programs on the viewing device.

`grok.modelPins` is a device-wide record keyed by provider and model id in
`~/.grok/client-state/model-pins.json`. The host sends the ordered `modelPins`
frame in the local initial burst, in each remote join snapshot, and to all
clients after a `toggleModelPin` request. Its arrival enables the buttons. The
host accepts new pins for real models in usable providers' offered catalogs and
accepts removal even when the model is gone. The More models page reuses each option in either
Pinned or the agent's section, preserving pin order and keyboard focus through
optimistic moves and host corrections. Filtering by model or agent runs on the
already eligible catalog. Enter activates the first match through the same
selection and continuation checks as a click. Escape clears a query before
closing. Touch pages leave the input unfocused until tapped.

The desktop File menu sends New Chat (CmdOrCtrl+N) and Search Chats
(CmdOrCtrl+K) to the main window's rail, including when a split chat has focus.
Search reveals the rail and focuses its existing search field. Only Electron
registers these shortcuts.

The desk’s top-bar **Remote control** button always appears (Remote, **Chats in this project**,
New, More); remotes remove it. Unknown `remoteStatus` shows “Checking…” rather
than assuming unlinked. The popover offers `remoteSignIn` / the existing explainer
before linking, then the conversation QR, Copy link and Open in browser (Your
account stays in Settings → Remote control). A link started there reopens it on completion. Unlink remains a confirmed
desktop Settings action or the existing VS Code command.

`linkRemoteDevice` asks the relay for a poll secret when it starts a link.
Each start or poll request has a 15-second timeout. The browser opens with the link code, and the host keeps the poll secret in
memory for the polling loop. When an older relay returns only a code, the
host sends code-only polls. After approval, the host saves the device token
in secret storage and opens the uplink.

`RemoteUplink` accepts additive `{ t: "self", deviceId }` and retains the public id
only in memory. `{ t: "clients", count }` still drives reconnect rosters and also
sets viewer presence; disconnect clears identity and presence. Host-local
`remoteStatus { linked, handoffReady, viewerCount }` goes to chat **and the separate
Settings editor**, whose `ready` handshake requests fresh status after mounting.
Field presence detects handoff support; a renderer on an older host uses the
existing linked portal / unlinked sign-in behavior without QR.

**Remote transport encryption.** A browser that offers an E2E v1 public key on
`ready` receives a plaintext `e2eAccept` first in its snapshot. `RemoteUplink`
uses `remote-e2e.ts` to derive separate AES-256-GCM keys for each direction from
P-256 ECDH and HKDF. The uplink seals each authorized snapshot and live message
for its recipient after the existing `remote-policy.ts` checks. When the uplink
has encrypted clients, device-wide updates go only to ready clients and each
encrypted copy has its own `host-to` frame. Clients that offer no key keep the
legacy plaintext payloads inside TLS. A repeated `client-ready` with the same
key keeps the session and counters. A new key or uplink reconnect creates a new
session. `client-left` releases it, and uplink close clears the keys and blocks
plaintext delivery to formerly encrypted clients until readiness is replayed.

Incoming ciphertext is authenticated and checked for replay and agreement with
its visible type, submission ID, comment marker and first-prompt marker before passing through the
ordinary remote message parser and the same host policy as plaintext. The relay
can see browser connectivity, frame sizes and timing, inbound message types and
submission IDs, and whether a plan answer has a non-blank comment. It sees the
`sealed` wrapper on outbound messages and the browser's plaintext `ready`,
`presence`, `transportProbe`, and `wakeDemand` traffic. The relay also sees the
key exchange, `e2eStale` replies, and routing frames. This phase protects contents
against relay inspection or storage. The relay serves the browser page and device keys are
unverified, so active key substitution can expose the contents.

`remoteHandoff { requestId, sessionId?, repoCwd?, source, action? }` asks the host
for a code (or opens it externally). The host resolves the requested id against
live sessions and history catalogs, validates project ownership, and replies with
`remoteHandoff { requestId, url?, qrSvg?, title }`. `src/remote-handoff.ts` builds
`<relay HTTP base>/chat?device=<id>#session=<id>&repo=<project root>[&cwd=<session cwd>]`
and encodes SVG with pinned, host-only `qrcode-generator`; the optional cwd carries
worktree identity. No device id or no valid session means no URL/QR; Open in browser
falls back to the hinted portal. Fragment coordinates never enter HTTP requests.
Request ids prevent stale replies repainting a newer popover.
Handoffs without an explicit row id follow the composer's navigation target:
resume waits for its matching identity, and New waits for its correlated
`composerDraftSession` binding. The popover shows “Generating QR code…” in the code's
place during that wait, with Open in browser and Copy link disabled (its title
reads “Linked. Getting your code ready…” only right after a link started there).
An open popover clears its previous code and requests another when focus changes;
explicit rail and Projects row targets stay fixed.

`showRemoteHandoff` reveals chat and opens the same popover from the separate
Projects webview, Settings or `grok.continueOnPhone`; cold chat views queue that
request until `ready`. Desktop rail rows open it directly for their own id and
project, without focusing/resuming the session. Both new message types are
host-local in both policy directions and desktop-validated. `source` is the closed
vocabulary topbar/rail/projects/settings/palette. Handoff, link and portal telemetry
contains only low-cardinality fields documented in [privacy.md](privacy.md).

The shared `media/chat.js` app rows — **Use this app for**, then a single
**Settings** entry — render into the rail gear on Desktop and remote, and into
the **+** menu on VS Code, which has
no rail (`renderGearMain` returns the model picker on any non-rail surface). Versions,
CLI updates, bug/feature tracker links, contact, and the non-affiliation
disclaimer live in Settings → About. The Codex update row in Settings → Providers
compares the installed version against the highest release the host has observed,
or `CODEX_MANAGED_VERSION` before a successful lookup. The welcome prompt uses
that same comparison. The Update button uses the displayed target, including
the observed URL and digest for the managed copy. The other versioned action
uses its own `CLAUDE_PINNED_CLI_VERSION`. Full-access remotes use the existing
actions and receive progress and outcomes in `providerState.providers[].cliUpdate`.
An npm layout takes `<pkg>@<version>`, claude’s own
updater takes `install <version>`, and codex’s keeps the bare `update` because
no version-capable form of it has been measured — guessing one would turn a
working update into a failing one. On a cloud machine (`GROK_CLOUD_ENVIRONMENT`),
`autoUpdateCloudCli` runs this same update by itself when a version read finds
Codex or Claude Code below its target: nobody sits at that terminal and the boot
script refreshes agents only at a boot. `cloudCliAutoUpdateWouldInterrupt`
checks before claiming the update and again just before stopping conversations.
It waits for turns, questions, sends in preparation (`Session.sendsInFlight`),
workflows, background commands, pending replies and live children for that
agent, and for any device sign-in (`deviceLoginInFlight`). A workflow stops
blocking after 30 minutes without a report. Live children have no such timeout.
A held update is not recorded, so the next start tries again. With both agents below, they update one after the other. It
tries once per target per machine (`grok.cloudCliAutoUpdate`); a failure shows in
Settings with the usual Update button. An update whose version read back is still below the target reports a
failure, never “Update completed”. `updateProviderCliOnDemand` re-reads the
installed version at the destructive moment and says so instead when it is
already current: the row that enabled the button can be minutes old, another
window may have updated already, and everything past that point stops and
reopens that provider’s conversations. Otherwise it awaits every
target-provider process exit, re-probes the CLI version (refreshing its model
cache on change), and resumes visible local and remote conversations. Grok’s
update also stops only its own sessions and restarts them in place under their
ids, so drafts and linked pages stay with them and a queue waits, paused. It takes the same
freshness guard through `grok update --check --json`, skipped only when the
update policy names a specific target, since “is there a newer one” is a
different question from “are you on the version we require”.
After an AFK upgrade, Antigravity updates in the background on every platform.
Grok does the same on Linux and macOS. On Windows the first Grok chat waits
for the update before it starts the agent.
Provider account rows appear on the rail gear only when no
provider is connected or one needs login; healthy accounts (`connected && needsLogin !== true`) live in
Settings → Providers — reached on VS Code, which has no rail gear, through the
composer chip's **Manage providers** footer. The browser receives view-only connection state and
renders no account-management controls in the gear. Desk account actions
reuse the sidebar's provider login/logout messages. The exhaustive inbound policy
classifies `logout` and the durable `recheckConnection` as
host-local, so a modified remote cannot clear credentials or
open a login terminal on the desk. `runGrokLogin` and `setupGithubCli` are
`full`: a remote sign-in uses a headless flow or write-only key setup. A remote `retryProviderSession` may only restart
an already-connected provider; signed-out remote onboarding offers the CLI’s headless login flow for Grok, Codex,
Claude and Muse; Antigravity and DeepSeek accept write-only API keys, and
Antigravity may reuse an existing Google sign-in without opening a browser. Grok, Codex and Muse show a link and short code; Claude accepts a pasted
code. A desk Connect on an agent that is not yet connected saves consent, then checks the CLI's existing sign-in (`deviceLoginCredentialReady(provider, true)`: `claude auth status` first for Claude, the ACP probe for Grok and Codex, credential-file presence for Muse). A proven credential connects with no terminal, browser or device flow; otherwise the agent's sign-in panel is posted and nothing opens until its sign-in button is pressed. While the check runs, `providerConnectChecks` makes `providerState` report that agent as not connected, with `checking: true`, and a repeat desk press is ignored. An explicit sign-in on an already-connected agent opens a terminal for Grok, Codex and Claude, which reports no completion of its own, so `watchProviderLogin` re-probes on a bounded ladder (0/2/5/10/20/30/60s) and stops at the first authenticated probe; it starts only from that sign-in press, and each rung re-checks consent. Re-check observes a terminal the ladder gave up on. Muse at the desk uses the headless device flow (`startDeviceLogin` with `remote: false`); the printed URL and short code stay on the card and the URL opens only when its link is clicked, and a phone opens that URL on its own device. Re-check requires consent and bypasses the history freshness clock. For Grok, Codex and Claude it calls `reprobeProviderCredentials`. Codex probes use `isCodexCredentialError`, so an uncoded `Sign in required` result
sets `needsLogin` and a later success clears it; Grok uses `isCredentialError` the same way. Muse has no such probe: Re-check acknowledges the sign-in, and a later turn reports a failure. Codex logout runs as an observed one-shot process and clears connection state only after exit success
(an unspawnable process is opened in a terminal while state remains connected).
After a successful sign-out, the provider is disconnected in memory and every
matching focused, background, active-remote, or detached-tab session is
synchronously detached before the memento write or replacement startup can
stall. Every queued draft with a conversation id is written to that conversation's
`grok.sessionMeta` at capture time. Focused and active-remote drafts return to
replacement composers only after replacement startup succeeds; failed starts leave
both META and the in-memory stranded copy intact. Background drafts get a named
transient desk notice, including start races that do not yet have an id. Detached
tabs keep an inert replacement and the META-backed draft, but deliberately miss
both transient notices and composer restore frames while disconnected. Every
same-provider, other-provider, and needs-provider reattachment restores and only
then clears META once the composer is live. Draft-bearing and `needsProvider`
sessions are protected from parking, release, empty sweeps, and TTL/LRU reaping;
provider retargeting scans detached logical tabs as well as attached sessions.
The local replacement uses the focused session's still-authorized cwd rather
than the project currently browsed in history. A rejected memento write is
reported but cannot make the old clients reachable again. A crashed or
clientless focused session on the other provider is untouched.
The desktop has no Codex-path settings row. Its JSON config store still reads
`grok.codexCliPath`, and VS Code keeps the contributed setting, so file/settings
overrides continue to participate in discovery without renderer plumbing.

Settings live in one shared surface ([media/settings.js](../media/settings.js)): a view over existing prefs and actions, plus the voice send-phrase / dictionary setters and backend preference (`setVoiceSendPhrase` / `setVoiceKeyterms` / `setVoiceBackend`, classified `propose` so a phone can edit them). `GrokVoiceSettings.install` in `webview-helpers.js` registers backend rows for both Settings mounts, gated on `voiceConfigured.backendState`; `configureOpenAiVoice` and `configureGoogleVoice` open host-only key dialogs. Presence of `hasGoogle` enables the Google choice. `hasMuse` advertises Muse support and reports whether the CLI is located. An older host sends neither Muse field. An explicit Google or Muse choice is carried by `googlePreference` or `musePreference`, with `preference: "auto"` for older pickers. Desktop and the remote browser open it as a full-window overlay from gear → **Settings**. The overlay traps Tab, marks covered siblings `inert`, and restores the opener on Escape or the top-left **← Back to app** link (above search; inside the trap). VS Code opens the same component in an editor-area webview tab (`grok.settings`, also a view/title gear on `grok.chat`) and has no Back link — the tab closes natively. Categories are General (purpose + chat display + telemetry), Voice, Notifications, Providers, Connectors, Account, Advanced, About — each nav row is icon + label. Connectors has three sections: On this computer is the host-owned Tier-1 list passed through ACP `session/new` and `session/load` to Grok, Codex, Claude, Antigravity and trusted Muse sessions with `sessionMcp` (Connect/Disconnect are available on the desk and capable remotes; OAuth uses the relay callback and seeds `~/.mcp-auth`, while GitHub stores a write-only PAT in `HostSecrets`); Grok.com connectors is the account-level grok inventory (`scopeName` is the team name; Open grok.com in the section header); Local Grok connectors are user-level config-file servers (header Open on the desk even when empty; a sentence on remote). The optional per-provider `clientMcp` field in `providerState.providers` enables the Settings copy for Antigravity and Muse. Older hosts retain the Grok, Codex and Claude copy. Muse's welcome tip requires `session.museAgentMessaging`, which AFK sends after a trusted launch receives the messaging recipe and Muse grants session MCP. Host-injected echoes are omitted from Local. Project-file servers are omitted at read time against the workspace that list was read from; the stored global-only view is rendered anywhere. Origin tags are gone. Live `_x.ai/mcp/*` notifications update health without polling. About is last and is the only place the non-affiliation disclaimer appears. Restore defaults only resets toggles/selects/sliders (`restoreChanges` — never free-text or list inputs such as the send phrase or dictionary), hides the button when nothing on the page would change, and expands an in-surface confirm that lists the rows and target values before acting. The tab snapshots on open and posts the same `set*` / `open*` messages, so a change cannot be lost or desync the sidebar. Host-local Advanced rows stay hidden on remote; Providers offers headless sign-in on a capable remote; Account shows the linked device state and device-manager link, with host-local actions withheld. Connectors on a capable remote enables host-owned connector management and keeps the live Grok inventory (page fields only — `transformHostMsgForRemote` strips launch recipes), a grok.com Open in the grok.com header, and a sentence that local config files are managed on the desk. Telemetry is a desktop toggle, a VS Code settings-opener, and a remote read-only row using the privacy.md claims.

The `postMessage` half (host↔webview) is a **typed contract**: [src/protocol.ts](../src/protocol.ts)
is the single source of truth — `HostMsg` (host→webview) and `WebviewMsg` (webview→host)
discriminated unions. The host types `post`/`emit` against `HostMsg`, and a test asserts the
webview's mirror of the type list ([media/webview-helpers.js](../media/webview-helpers.js)) stays
in sync and that `chat.js` handles every host type — closing the "post one shape, handle another"
gap the untyped `any` direction used to leave open around restore, pagination, and media.

### Desktop recent project import

`scanProjectImport` reads bounded heads of active Claude Code, Codex and Grok
transcripts. For Antigravity, it counts prompted chats started in AFK Pilot
since the app began recording a started-here mark. Older chats lack that mark.
The Grok scan is limited to the legacy store because the Grok 2.x unified
store (`agent-host/sessions`) lacks a verified signal that the person typed a
prompt. The scan checks the last seven days of file activity, groups exact
checkout roots with their main repository and counts
linked worktree chats when the rail can associate the checkout with that
repository. Temporary folders, missing folders, subfolders, automated sessions
and sessions without a real prompt are excluded. Candidates rank by active
days, then chats, then last activity. Grok `--prompt-file` runs can carry the
same markers as interactive runs.

`ProjectImportOffers` starts the scan after the desktop chat is ready and
refreshes the cache every three minutes. It filters the cached activity using
the Projects history roster before counting chats. Grok's legacy history
comes from disk and requires no connection. Claude Code and Codex require
a connection and a located CLI, and Antigravity requires consent. When a
provider change alters the reviewed rows or counts, the host rebuilds the
offer from the cache and the open rail dialog closes; if eligible projects
remain, opening it again shows the new list. The desktop chat webview
opts in on `ready`. A linked phone or
browser in the device view opts in through the relay's `client-ready` frame.
It receives the cached `projectImportOffer` in its snapshot and subsequent
updates. The browser asks only from an unscoped device view; project and
conversation links and browser split panes do not ask. The desktop host
delivers the offer and accepts its actions only on a current connection that
asked. The connected views share the reviewed (frozen) list and every
submitted decision; each view opens its own dialog, and ticks stay in the view
until it submits. While there is an offer, its row sits between the
scrolling rail list and the footer in both Recent and Projects on wider
screens. On the phone the offer lives in Projects. The welcome card and rail dialog open on a frozen offer, so
timed scans leave the review's rows and choices in place. X ends the
freeze on either review, as does Escape inside the card or the dialog and
browser Back in the dialog.
When the welcome screen gives way to a conversation, the renderer also
releases its review. The card can open again on a later welcome screen.
**Not now** records a skip for every project in the offer. **Add** records
one for every project left unticked in the offer. Add uses IDs issued for
the open review. The host rechecks the chosen roots and registers them
through `addProjectFolder`. The first folder added
from the desktop opens a conversation when the rail was empty. Folders added
from a linked device register in the background. Cloud and VS Code hosts
omit recent project import.

The desktop config key `grok.desktop.projectImport` stores whether the first
offer was decided, whether the welcome card was closed, and decision times.
Subsequent offers count only activity newer than the project's last decision.
Decisions older than the scan window are pruned on write. On a desktop welcome screen,
the first offer opens automatically once the first-chat setup card is out of
the way. Closing the card leaves its offer in the rail. Opening a review
from the rail presents it over the current conversation and draft.
**From recent work** appears at the end of the rail's **Add project** menu on
either surface when there are cached eligible projects outside the rail. Its
review includes skipped projects. Adding from this list records a decision for
the selected projects only, and ends first-offer mode. `ensureWorkspaceRoot` provisions only the
default chat folder on a new profile. Adding a suggested project requires
choosing it from the review.

### First-chat setup

`initialState.chatSetup` advertises the card while the computer has no
`grok.chatSetup` completion in shared client state. The card mounts in the empty
welcome after a session connects and takes the tip's place until completion.
The first step shows purposes as full-width rows and starts unselected with
Step 1 of 2. Selecting Knowledge work changes it to Step 1 of 1 with Done.
For either coding purpose, Next opens Step 2 of 2 with two full-width detail
options and one example below them. The example changes with the selection.
Its grid reserves the taller example's height so the actions stay in place.
On touch the footer follows the choices and example in the scroll flow.
Both steps and project import share plain native control rows and a borderless
phone layout. The purpose group's accessible name stays fixed as
the visible count changes. The reassurance about changing the choice in
Settings appears beside the actions on both steps. Current display preferences
seed the detail choice. Coding and Summary are marked Recommended. Next focuses
the detail legend and Back focuses the selected purpose. Both sets of radios
stay mounted so Back keeps both choices and a send from either step can read them.
`chatSetup.worktreesAvailable` gates the worktrees option, including on cloud hosts.

Done, typed sends and dictated sends use `completeChatSetup`. The host claims the
completion in `client-state/chat-setup.json` before applying the changed
choices through the Settings setters. A send arriving behind this completion
waits for its preference writes before creating a worktree or prompting the
agent. If the person chooses Coding and then explicitly picks New worktree
in the composer, `submitMessage` sends the prompt to that checkout. It
reports Coding with `purposeChanged: false` so `chatSetupChanges` leaves
the already enabled worktree switch on during the handoff, including on
older hosts. A remembered location or a pick preceding the Coding answer
doesn't override that answer. An unchanged detail choice preserves its thinking and tool detail switches.
Accepting a coding preset saves the changed-files visibility and expansion choices even when they match the displayed defaults. The saved `defaultModeCohort` controls
`chatSetup.required`. On new installations the card holds Send, Enter and
dictated sends until a purpose is chosen, keeping the draft in the composer.
Handoffs, agent messages and waiting or queued sends use their own paths.
On existing installations a skip claims setup without writing preferences.
The same unchanged answer fields let older hosts accept a skip. On a new
installation an old page can still send a skip and the host leaves the offer
open. The offer stays live in the renderer across new chats. A choice claims
it, `chatSetupComplete` dismisses the card across open views, and later
snapshots omit the offer.

`chatSetup.reportActivity` enables `chatSetupActivity` from the renderer.
It reports the card once per chat in that page and reports the first held
send for that showing. Next and Back change only the visible step. The host
gives the first measured showing on the installation its own flag and reports
skips separately from saved choices.

Remote completion requires the `propose` tier and a bound empty session.
`remoteChatDetailSettings` advertises host-backed thinking and tool detail
writes from setup and Settings. The remote setup answer opts into those writes
with `applyHostPreferences`. Hosts that accept the remote worktrees switch
include `worktreesEnabled` in the initial snapshot and mirror its boolean on
changes. Only the `enabled` key is writable remotely. Branch prefix and
workspace trust are host-local. With an older host, remote
setup offers browser-local changed-files choices and offers the worktree
purpose when worktrees are already enabled. The submitting browser enables `grok.remote.showTurnDiffSummary` after the
acknowledgement and sets `grok.remote.expandDiffCard` to the chosen expansion.
Both coding choices show the summary, including when there is no saved visibility preference. Knowledge work hides it. Summary starts with the card collapsed. An explicit **Show changed files** setting controls visibility during coding.
The remote Settings overlay can change both choices.

A linked tab restores its own conversation. A fresh tab uses the host's recent
conversation suggestion when available. The host skips suggestions held by
other tabs. Automatic restores follow continuation links to the newest chat.
An explicit history selection can still open the
source for reading. The host replays a warm source buffer or its saved
Markdown preview without starting a provider. Active Antigravity cloud sign-in
frames are visible across linked views of the machine.

## How a session starts

When the panel opens (or you click **+** for a new chat):

1. Resolve the selected provider with `locateProvider`. Discovery works before
   Connect. The sidebar reuses a lookup for up to two seconds while the
   configured path stays the same. Provider snapshots can reuse misses too.
   Direct lookups retry misses, and Re-check and Refresh force fresh discovery.
   Install, update and connection changes invalidate the affected lookup.
   Grok uses `grok.cliPath` → `~/.grok/bin/grok`
   → PATH. Codex uses `grok.codexCliPath` → PATH → the newest matching OpenAI
   ChatGPT extension bundle → the versioned extension-managed package. Claude
   uses `grok.claudeCliPath` → PATH → well-known user-bin locations. Muse uses
   `grok.museCliPath` / `MUSE_CODE_EXECUTABLE` → PATH → the installer's default target:
   `~/.local/bin/muse` on POSIX or `%LOCALAPPDATA%\Programs\muse\muse.cmd` on Windows.
2. Spawn `grok agent stdio`, or Node with the selected adapter entry point and
   the located CLI in `CODEX_PATH`, `CLAUDE_CODE_EXECUTABLE` or `MUSE_CODE_EXECUTABLE`.
   Windows Muse `.cmd`/`.bat` launchers use `cmd.exe /d /c` with separate argv
   entries; executable paths containing spaces remain intact. This step runs only
   for a connected provider: `providerRunSignal` aborts the spawn when
   `hasProviderConsent` is false.
3. Run `initialize` → `session/new` (or `session/load` to resume). Grok keeps its
   existing `session/set_model` lifecycle; Codex configures model, effort, and
   mode through `session/set_config_option`.
4. Normalize backend updates at the host boundary and stream the established
   message, thought, tool, permission, model, and usage events into the chat.

For Grok and voice, the workspace `.env` can supply `XAI_API_KEY`,
`GROK_CODE_XAI_API_KEY`, `GROK_VOICE_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`,
and `GOOGLE_API_KEY`. Grok's home follows the host environment and the editor's
`grok.homeDirectory` setting. Connected MCP bridges run the app's pinned
mcp-remote entry point by absolute path with the host's Node runtime.

The sidebar and shared chat renderer keep unsent text in view-local drafts. Existing conversations use the session id. A chat marked `sessionName.newChat` uses its actual checkout folder so its first prompt survives deletion or replacement of the empty session. Named chats and forks retain their conversation-specific drafts. An empty chat the person named is never cleaned up or reused by New and Open. Its desktop draft still follows the empty-chat rules until the first message, since some agents record nothing before it. Untouched chats can still be cleaned up or reused. A chat spawned with an edited prompt is New with its own live `Session.draftKey`, sent in `sessionName`; that key survives in-place replacement and separates its text from the folder draft until the next different chat arrives. At that point the abandoned edit joins the folder draft. The same key carries an outstanding linked first send through replacement until echo or refusal. A deliberate composer project pick transfers the prompt. Attachments remain tied to their session. Each view holds up to ten text drafts in its own state (`getState`/`setState`, key `composerDrafts`), or session storage scoped to its tab token on linked pages and its own window on desktop. VS Code holds the view state across a host restart (#239). A sent or emptied composer is written at once. Rail/history picks and New switch drafts at the gesture, and transcript replay preserves them. On a linked page, text handed back while the host was away (`restoreComposer` with `handedBack`) is appended byte for byte without taking focus and settles the waiting send. The `followTab` hand-back covers a tab with no confirmed conversation to restore. Each New from the shared composer carries a `draftId`, and the host's targeted `composerDraftSession` reply binds that draft. After another navigation, a bound New parks its text under its draft key or checkout folder; attachments remain specific to the session. While a first worktree send is in flight, its text parks under the source session id. A refused request restores the text to its New draft; an accepted background send consumes the source chat. VS Code editor tabs use the host-bound drafts described below. Edit delivers text and files together through targeted `restoreComposer`. Restored file ids resolve against host-owned `Session.restoredChips`, outside the shared attachment buffer. If the requester leaves during rewind, `queuedDraft` and `queuedDraftChips` park together and `restorePersistedDraft` returns them to the next focusing surface.

A remote tab can use `queueSubmit` after the current host snapshot acknowledges its offer. Queue and Steer wait while a conversation switch is in flight, during startup or a cloud host update, and while the host snapshot is unconfirmed or the machine is away. Stop stays available on a running turn except during a linked New. During startup the page keeps typed and dictated follow-ups in the composer. If a submission races startup, the host returns it to the tab. Stop or a turn failure pauses the queue. The live conversation owns the text and attachments and can deliver them after the tab disconnects, while the same session, provider client, checkout and mode remain valid and no permission, question or plan review is waiting. `steerQueued` names the queue revision and entry IDs. The renderer retains the queued card controls when the rendered snapshot is identical, so repeated snapshots preserve a touch in progress. A refused queued Steer uses the existing requester warning channel; the text remains queued, paused, or available for review according to the existing delivery path. A stale revision republishes the current queue. The desk queue and remote queue both respect waiting questions, approvals, plan reviews and selection changes. A reconnect shows the current queue and conversation. A receipt naming a submission in a queue snapshot, `steerPreview` or `userMessage` confirms it even while a different conversation is displayed. An unconfirmed submission is kept for an explicit retry. An older page connected to a host that supports this flow keeps its draft and asks the user to refresh.

The desktop composer accepts Enter as soon as it paints, including in a restoring pane. A small inline
handler in `getHtml` shows the pending part of the draft in one block. Before
the binding arrives, `appendDesktopDraft` appends masked text to the main or
pane draft. Once bound, `draftWireText` includes the pending part and later
typing in the same saves and close snapshots. A restored draft is editable
and never sends automatically. The local `desktopLaunchSettled` reply identifies the chat the
launch actually opened. A failed reopen that falls back to New has no match.
The renderer checks the displayed chat and picks, then submits once through
the normal composer checks, keeping later typing separate. The host checks
the session id and `launchSelection` (generation, checkout, agent, model,
effort and mode) again at prompt admission. A failed start returns the text
for editing. Navigation, pane rebinding and promotion end the hold. A pane starts at binding zero. If the binding advanced before the first `ready`, the first replay carries `switchDraft` even after a switch back. A late inline append still belongs to the pane’s original `launchId`. A first
worktree send consumes only its own part when the checkout opens.

`afterChatOpen` gives the renderer 100 ms to return a held send before the
post-launch list refresh and cleanup. Local opens defer the empty-chat sweep
the same way. On Codex resume the host publishes cached usage immediately and
refreshes it after that delay if the same client still owns the chat. The
working status takes effect immediately and the host checks the wake lock
on the next event-loop turn.

The Send button unlocks as soon as the session is live. The input placeholder names the
agent (**Ask Grok…** / **Ask Codex…** / **Ask Claude…** / **Ask Muse…**): the one a
startup status is active, else the session provider the host named, else a hint
(the agent the desk page was drawn with, or the last agent a phone saw on that
device), else **Ask the agent…**. It never guesses Grok.
While a user turn is waiting, the shared activity row uses provider-specific copy,
then is replaced in place by the first thought / message / tool card.

Settings → General → **Show turn duration** is off by default. Desk surfaces
share `grok.showTurnDuration`. Each phone or browser keeps its own
`grok.remote.showTurnDuration` preference and shows the row once
`initialState.showTurnDuration` arrives. The preference shows or hides the
duration beside the timestamp on replies already on screen.

Live reply footers show when the turn ended. A replayed reply shows its
original timestamp when the host supplies it. The timestamp is blank when
the history has no reply time.

Each live `SessionTurnToken` measures elapsed work with a monotonic clock.
`syncHumanWait` pauses it while any permission, question, or plan review is
open, including overlapping cards, and `endTurn` freezes the duration when the
prompt settles. `agentEnd` carries the duration and whether the turn was stopped
(`turnWasStopped`). The footer uses `formatWaitElapsed`, omits failed turns and
durations under a second, and requires a rendered agent reply. The session
buffer keeps both fields, so a reply that ended out of view shows its duration
when its conversation is next shown; a conversation loaded from history has none.

### One stdout chunk is dispatched synchronously — state raised after an `await` is too late

`readline` emits a `line` event for **every** line in a chunk before the write
returns, so two ACP messages that arrive together are handled in the same
synchronous turn. Anything a handler sets *after* awaiting a response is
therefore **not** in force when the next line is processed.

This is not theoretical. It is how a `terminal/create` arriving in the same chunk
as a `session/set_mode` success ran `rm -rf` with Plan mode's gate still down:
the gate was raised after the await, one event-loop turn too late. The fix, and
the pattern to copy, is the `onResolve` hook on `AcpClient.request(...)` — it
runs **inside** `onLine`, after a successful response and before the promise
resolves, so state committed there is visible to the very next line. See
[Plan Mode](#plan-mode--provider-owned-review-grok-client-safety-gate).

Whenever a decision depends on state a response is *about* to establish, commit
it in that hook, not after the `await`. Tests must drive real line dispatch — a
single `stdout.write` carrying both JSON lines — because a test that
hand-sequences the two events cannot fail the way production does. Three review
rounds missed this precisely because the tests sequenced by hand.

### Session starts are serialized, and an abandoned send says so

`startSession` bumps `session.gen`, and `handleSend` checks that generation
after it has already emitted `userMessage`. A concurrent start therefore used to
strand a send: the echo painted a bubble, any client reasonably read it as
acceptance, and the guard then returned with no `agentEnd` and no `agentError`,
so no reply ever came and nothing retried. Remote clients drop their retry record
on that echo, so this was silent work loss.

Two rules now hold:

- **A post-echo bail reports itself.** `emitAbandonedSend` emits a generic
  `error` (`INTERRUPTED_SEND_TEXT` + additive `code: "interrupted-send"`),
  not `agentError` — after the generation bump this `Session` *is* the
  replacement, and `agentError` would clear its startup lock or a flushed
  follow-on turn. Cancel recovery emits its own `agentError` first and sets
  `staleSendReported`, so an abandoned send is never double-reported.
- **Starts do not interleave with a live turn.** `runExclusiveSessionStart`
  serializes starts per `Session`, and `handleSend` waits for that tail before
  committing. `decideSessionStart` takes an intent: opportunistic callers —
  desktop boot, `client-ready`, non-live `resumeSession` — pass `"ensure"`,
  which refuses while a turn is in flight, reuses a matching ready client, and
  never bumps `gen` over a live send. Deliberate restarts (cancel recovery, auth
  recovery, model/effort changes) pass `"replace"`.

The generation guard itself is correct and stays; the bug was the silent return.
Note that an already-echoed send **cannot** be transparently replayed — the echo
is in the session buffer, so a client-side retry duplicates the prompt. Visible
and recoverable is the correct terminal outcome for that interleaving; it is not
a substitute for delivering work queued while the host was down, which still
arrives.

## The session pool (Agent Dashboard)

The main chat shows one conversation at a time. VS Code can open conversation
editor tabs, and interactive Electron desktop can open native conversation panes.
The host keeps a **pool of live sessions** with one spawned backend process
each. `focused` names the sidebar's conversation. All the per-session state
lives in a [`Session`](../src/session.ts) object. The sidebar holds a `Set` of
every live `Session` (`pool`). The point is **lossless re-focus**: a backgrounded
session keeps streaming into its own *view buffer* (every webview post that built
its chat, in order), so re-focusing it is a `clearMessages` + replay of that
buffer — no backend reload, no process kill, even mid-turn or mid-approval.
The webview defers destroying those nodes until the first replacement append
(`appendTranscriptChild`) or the next animation frame (`flushPendingTranscriptClear`).
`body.identity-restoring` suspends that next-frame flush until the class lifts,
and only then reveals the welcome if nothing replaced the nodes. The welcome
stays hidden (`welcomeHoldActive`: a painted conversation, not a `clearMessages`
mark; also `body.identity-restoring` on a cold restore of a remembered
conversation, which must hide the welcome because it starts visible;
`pendingWelcomeReveal`) and the title / composer
focus / reader's pin (`pendingSessionChromeReset`) until that same moment. Desktop launch still
takes composer focus once (`takeDesktopLaunchComposerFocus`) so a restored
conversation is ready to type into. This one-time desktop focus is skipped on
resync. The VS Code webview focuses its composer at boot only when its
document already has focus.

Switching the sidebar to a live session (`focusSession`) swaps `this.focused`,
replays the target's buffer to the webview, and re-pushes the mode/sessions UI.
Clicking a session that *isn't* live (cold — it was reaped, or predates this
window) loads it from its provider's history into a fresh pool member instead
(`openSession`).

### Reading a chat while its agent starts

Only `reapPool` saves a preview, and only while the provider is connected.
`IdleHistory` keeps up to 24 chats or 12 MiB
of UTF-8 JSON in this host, whichever fills first. Oldest entries go first.
A larger chat skips the preview. With 30 synthetic prompts and 32 short reply
chunks per turn, the messages took 0.067 MiB. Adding a 100,000-character command
result to every turn took the total to 3.04 MiB. Two 1 MiB images encoded as
base64 brought it to 5.71 MiB. The limit fits two such chats or about three
pools of smaller chats. Nothing is written to disk. If the pool cap closes an
agent while a phone is reading the chat, the phone gets its usual last snapshot
before the host releases the buffer, even for an oversized chat. Once the
buffer is gone, switching agents, forking and editing need the history again.
The phone asks the reader to send a message to reopen the chat first.
`writeContinuationTranscript` refuses to write a handover with no messages.

`replayClear` checks the id, provider and folder. It puts the saved prompts,
replies, media and finished tool rows on `clearMessages.preview`. An older page
ignores the field. Each webview gets its own resource links. Linked views get
the same recent window and filtering as a regular snapshot, including on an
attach during loading. The preview carries no live requests. It never enters
the new session's buffer, counters, fork points or saved cards. A refused
open sends the same clear before the reason. Without a copy, the clear can
name the chat in `resumeId`.

The named clear puts the composer on the destination even if the agent
never reports its name. A linked page also records the chat then, so a
dropped link or a reload returns to it. A page that has moved on to another
chat ignores the name and the preview. A load that stopped halfway counts as
not opened (`idlePreviewId`), so it can't be handed to another agent. A
preview over 4 MiB isn't sent to a linked page.
On failure, the text stays in that chat's draft and the host keeps its id
for retry. An ordinary send from a bound draft names its chat. A first
message can still follow a change of agent in an empty chat.

Permission, review and question cards return their chat id with the answer.
The host ignores a mismatch before looking up the request number, which
can be the same in two processes. Older pages can still omit the chat id.

`showIdlePreview` draws a read-only replay. When `replayLoadedHistory` finishes,
the page captures the reader's place, resets only transcript state and applies
the held history in the same task. A successful empty load clears the preview
too. An unsuccessful load leaves the preview readable with the error or
sign-in prompt. Detaching a client closes its replay before another process
can take over the view. Removal, rewind,
continuation under a new id and changes of account discard old copies.
DeepSeek keeps its own resume path.

### Background commands

`AcpClient` owns the live registry in `BackgroundCommands`. Claude Code links
its `async_task_*` events for shell tasks to the Bash or PowerShell call and keeps
that first link. The adapter also reads a launch out of any command output that
quotes Claude Code's receipt line, so a task whose call's structured result
(`_meta.claudeCode.toolResponse.backgroundTaskId`) names no such task is dropped;
a command asked to run in the background, or moved there at its timeout, names
its task. The adapter's progress beats for a long call (status `in_progress`,
elapsed seconds only) are not that result. Grok links its terminal
launch receipt to the task ID in its full `background_tasks` snapshots. Codex
advertises AIR `asyncTasks` alongside `nativeSubagentSessions`. Parent shell
spawns identify their command by matching `asyncTaskId` and `toolCallId`.
The original exec completion provides the exit code and final output. The task
outcome is independent of the tool call's launch result. If the process exits
or Grok stops reporting a running task in the snapshot, its live row shows
**Status unavailable**. The idle reaper protects a session while a command runs
and while its follow-up reply is pending.

`backgroundCommands` is a scoped, transient host snapshot. The host sends it
when tasks change and from `sessionUiSnapshot` on attach or reconnect. It carries
elapsed time, which the renderer advances on a monotonic clock in the composer
strip while a command runs. Cold history loads build tool rows from the provider
transcript. Codex replays a stopped exec as failed with exit -1 and omits the
AIR task lifecycle. The active host's buffer and task snapshot preserve the
stopped outcome on warm reopen and reconnect. Only the current snapshot
contributes commands to the strip. A running
command's transcript row says “Running in background · live below”. Its finished,
failed or stopped row shows the outcome, reported exit code and fixed duration.
Selecting a command name in the open strip reveals its transcript step, loading
older history or reconstructing the launch row from the snapshot if necessary.
An opaque Stop token joins the strip's control to the existing session-bound
`stopDelegatedWork` path. Claude Code and Codex use the native async task ID.
Muse uses its native shell task ID. Grok uses the terminal association in
`LiveCommandOutput`, checking terminal ownership and process liveness before
killing it, including the interval while final output drains after exit.
Unattributed Grok tasks have no Stop token. Codex's failed exec with exit -1
following a requested Stop is shown as stopped, retaining its output and exit
code. Grok confirms a requested termination on terminal release or its task
snapshot. A stopped command's OUT preserves its exit code without a failure marker.

The first output of an idle task follow-up starts a chat turn, after a command
finished or failed; a command stopped by hand expects no reply. Grok closes it
with its task-specific `turn_completed` notification. Claude Code uses the
result's task-notification origin on `usage_update`. Both reuse the usual
turn lifecycle, notifications and Changes baseline without adding a user
bubble. Claude Code can first report a task stopped, from a live-task level,
and then correct it with the task's own completed or failed event; the
registry accepts that correction.

### Live shell command output

`LiveCommandOutput` in `src/live-command-output.ts` belongs to one `AcpClient`.
Grok terminal creation associates a terminal ID with an unmatched running execute
call only when its unwrapped command text identifies exactly one candidate.
Ambiguous candidates stay final-only. The terminal manager retains a separate
recent tail beyond the agent's existing output byte cap. Codex's own terminal
IDs identify incremental `_meta.terminal_output_delta` chunks, and Muse's
shell content updates replace the prior snapshot, including a revision that
changes its prefix. The managed-shell launch receipt is removed from Muse's
live text. Claude Code and Antigravity (checked on CLI 1.6.1) report their measured shell output at
completion. DeepSeek is unmeasured. The ACP capability handshake stays the same.

The host sends `liveCommandOutput { toolCallId, seq, output }` replacement tails
of at most 8,192 characters, at most once per 400 ms per command when changed.
A truncated tail begins with an ellipsis. `sessionUiSnapshot` sends the current
levels after transcript restore, so a reconnect or a missed update can catch
up without a new inbound message. The host routes each frame through the same
conversation-scoped `emit` and remote policy as other tool messages. These
frames and the consumed provider chunks stay outside `Session.buffer`, export
and history. The renderer holds the latest sequence for each command and paints
only its open OUT box. The box scrolls independently while following its end,
and the transcript uses the existing stick-to-bottom rule. The authoritative
final `commandOutput` or completed tool result replaces the live element and
uses the existing preview, copy, export and 100,000-character cap. Grok's final
`commandOutput` carries `terminalToolCallId` when its terminal was attributed.
Older pages still match shell results by command text, and a clipped launch
gets a standalone final row. A Grok
background launch receipt gives way to the terminal's final result. Turn
settlement alone does not remove a running command's output. A host that sends
no live frames keeps the usual IN-only running step.

### Product Engineering skills

The host advertises the pack catalog and current result in Settings. Linked
pages send only the chosen pack IDs, at the same access level as changing app
purpose. The host resolves them against its shipped catalog. Closing Settings
doesn't cancel the operation. Later connections inherit the saved selection.

The release scripts run `scripts/sync-skill-packs.mjs`, which takes the latest
tagged skills. Plain `npm run package` uses the bundle in the tree. At runtime,
`SkillPacks` reconciles the saved selection in the background when the connected
agents or bundled tag change. Startup and Settings opening retry failed writes
and missing CLIs. Both hosts share the versioned bundle, selection, last checked
context, failures and plain-folder hashes under `~/.grok/client-state/skill-packs`.
The newest bundle wins. Each host derives Settings availability from its
current connections, the selection and the recorded failures.

Plain skills use the shared user skill folder. A Codex plugin excludes the
corresponding shared copy. Ownership follows content hashes. Existing and edited
folders stay in place, unreadable folders retain ownership for retry, and
transaction backups sit inside the skills folder while it is changed.

Claude Code uses the local AFK Pilot marketplace at user scope to preserve
plugin-qualified names. Claude's installed-plugin registry supplies ownership
and versions. An upstream Product Engineering plugin covers every project only
at user scope. The same scope rule applies when deciding whether to offer the
built-in delegation guide. When the last AFK Pilot plugin is removed and none
is wanted, the host unregisters its marketplace and clears the published and
retired Claude copies. The unpacked bundle also serves the delegation guide.

### Cross-agent helpers

In Coding mode, **Settings → General → Subagent approvals** clears all saved
project approvals on the host. It clears the same `consent` markers that
**Yes, in this project** writes. Conversation refusals and running helpers
have their own lifecycle. Both Settings mounts use the same host state.

The AFK Pilot server adds the helper tools and the current connected agent
roster in Coding mode. The lead can read the bundled `delegation_guide` and
its allowlisted references before a handoff. The guide uses the same hidden
AFK Pilot tool path as the helpers. A lead starts a different connected agent with
`start_helper` or requests an isolated Codex review. The call returns a handle
while the helper starts. The host resolves the project against the open
folders. The lead's current mode decides whether a build may start and whether
the person is asked. A helper runs under its own provider's build or read policy,
not the lead's mode. An approval from the lead's
permission card covers all helpers in that project on the machine. A refusal
blocks starts and corrections for the rest of the lead's conversation. The permission answer uses the same
session-bound full remote tier as other permission cards. It stays open after
the lead's turn ends, because the lead is told to end it. Stop closes it. The
project list shows the open helper question. The lead can keep working and the
cloud host keeps its heartbeat while the lead works.

`AgentHelpers` owns one registry per window and keeps the helper clients
outside the live conversation pool. Each ACP helper starts with an empty
client-supplied MCP server list. A build helper starts at the project commit captured by
`start_helper` in a private `ManagedWorktrees` checkout. It can leave work on
the helper branch for the host to commit and the lead to review and merge.
The host resolves the worktree and working directory independently and requires
the working directory to be inside the managed checkout. Build briefs and
corrections translate absolute paths in the selected project to the matching
worktree paths. The helper also receives its working directory and is told to
leave the original folder alone. The visible card retains the lead's wording.
The host can remove a clean checkout while retaining the branch. Helper
release, conversation close and startup recovery share the same cleanup.
The host removes real, untracked `node_modules` directories before calling Git
so Git cannot follow junctions inside installed packages. A linked
`node_modules` blocks cleanup. Other ignored or uncommitted files keep the
checkout, and a release refusal names the paths. Startup commits changes in
helper checkouts whose owning process has exited before attempting removal.
Helper checkouts are omitted from Worktrees settings. A read helper
uses the open folder, sees uncommitted changes, and compares its Git status
before and after the turn. Codex uses a private, ephemeral App Server thread
and loads project instructions. The host checks that Codex accepted read-only
with approvals off before sending a task. Each shell call uses Codex's
standalone `command/exec` with an explicit read-only sandbox. Saved approvals
for ordinary Codex shell tools do not apply to these commands. On Windows,
the helper uses the sandbox set in Codex. With none set, Codex would run
"read-only" commands with full access, so the helper's own process uses the
`unelevated` sandbox, which needs no setup. If the sandbox cannot start, the
card reports the error. A correction reuses the thread.

Antigravity readers use `AgyReadHelper` with headless agy 1.6.4 or later.
Each turn applies session-only deny rules for writes, commands, URLs and
MCP. A private agent limits the tools to local inspection and turns off
inherited hooks, customizations and MCP. It starts in a temporary folder and
reads the actual project through `--add-dir`. The host supplies a bounded
file listing for models that only expose the file reader. Tasks travel
through stdin, and only silence ends a turn, as for other agents. Follow-ups resume the exact
conversation ID, hidden from AFK Pilot history. A bounded `/model` query
supplies the CLI's defaults when the lead omits the model or effort. The saved API key enters
through the child environment. Stop terminates the process tree. If the
installed CLI lacks the required flags, the lead sees why Antigravity is
available for build only. Antigravity builds use ACP.

Other read helpers use provider modes or tool allowlists. The DeepSeek ACP
process uses `DSH_PERMISSION_MODE=read-only` for files and omits the native
shell tools. The Muse adapter disables workspace writes and shell execution
on the serving process.

Review requires Codex 0.180.0 or later and confirmation of isolated dynamic
tools on a new ephemeral App Server thread. The thread runs in the project
root. It accepts only the app's file and directory reads in the checkout
and its resolved Git directory. A linked worktree gets its own Git directory
under `worktrees/`. Links escaping either root are refused. Review receives
the task unchanged. The report includes the thread ID, provider-reported model
and effort, final answer, successful file read count, refusals, and outcome.
A completed review with file content and a final answer can report refusals.
The lead sees them near the start of the report, and the card flags them
while collapsed. Reviews have an hour and require a fresh thread for follow-up.

The helper ACP policy answers requests for edits and commands within the
selected mode. It returns an offered one-time denial when available. With no
such choice, it returns a permission error, or Vibe's ordinary denial envelope.
It declines prompts for input, a plan verdict,
trust or sign-in and includes refusals in the report. An empty final answer or a build
with no file changes fails. A correction reuses the helper's client and
checkout. Build and read accept inline tasks up to 12,000 characters, including
corrections via `message_helper`. All start modes and build/read corrections
also accept `task_file` in place of `task`. The host reads up to 256,000 bytes
of UTF-8 from the selected project or its own Git directory once consent is
given. Long tasks have their own disclosure within the helper details. A lead
can have four running helpers and twenty starts or corrections between prompts
from the person.

The lead can fetch a result with `check_helper`, including a wait of up to
45 seconds. Omitting the handle lists the conversation's helpers in launch
order with their handle, agent, title, mode, state, branch and live status.
Saved cards supply entries after restart. Their last recorded branch is
available when known, and their handles are inactive. Older cards can have
an unknown mode. Unread reports run as the lead's next turn behind queued sends
from the person. The launch position holds a quiet line during the run, then
the helper card with its report. The card displays `reported` as **done** and
uses the saved `helperCard.durationMs` when present. A pending consent or question stands alone.
While the helper runs, the work panel holds its task, clock and Stop. The
host saves one snapshot per helper in its app storage
with the launch position and restores an interrupted helper as stopped.
Linked views receive the same snapshots and use the existing delegation
Stop action. Stop invalidates starts and corrections still preparing. Closing
an editor or replacing the lead's conversation settles its live cards and
retires its helper handles. Rewind retires the helpers whose launch turns were
removed and clears their cards, unanswered requests, and unread reports.
Markdown export reads the surviving helper snapshots in transcript order.
Each helper’s first position holds its latest visible report, including
the model when supplied, state, result, failure reason and declined requests.
The full task, internal tool calls and automatic delivery prompt stay out.
Persisted session-ID markers exclude
helper sessions from CLI-backed history and conversation opens.

### Messages between live conversations

AFK Pilot supplies a stdio MCP server to every supported harness, including both
DeepSeek profiles. Muse starts it when its CLI grants `sessionMcp` and trusts the
workspace. The messaging server has its own lifecycle outside the connector
list. DeepSeek checks it alongside the configured connectors and can open a chat
without it when a connector fails. Creating a fork's copy
passes no servers, so the parent keeps its own; the copy gets its own when a
client loads it. The messaging tools,
`list_sessions` and `send_message`, call a loopback listener with a capability
bound to the sender's live client. The capability reaches the server in a file
named in its environment, never as the token itself, because Claude's SDK
passes a server's environment on the CLI's command line. The file is
owner-only on macOS and Linux and sits in the user's own temp folder on Windows.
The directory starts with the host's live session pool and includes other
harnesses as targets. When its uplink receives a peer roster, `list_sessions`
also asks the connected hosts on the same account in parallel. Each peer has a
one-second budget for its directory pages. The result includes the hosts that
answered and labels their rows with their linked device names. Peer directories
omit read-only conversations. The connected instance speaks for the device
when multiple IDE windows share a link. An uplink with no peer roster supports
local messaging.

When the composing session has messaging tools, `mentionQuery` returns live
matches first. `chatMentionHistory` shares Recent's catalog scan, cached Grok
summaries and adapter listings across keystrokes, with no age cutoff. The
picker ranks open and closed local chats together by activity and shows up
to eight title matches above files. A bare `@` takes the newest eight. Live
peer matches fill remaining places. The picker skips the current chat, empty,
deleted and read-only chats, helpers, automated runs, unauthorized folders
and managed worktrees that belong in another VS Code window. Desk and phone
use the same replies. Later replies for the same query preserve the highlighted
handle, including the default selection. If it falls outside the newest eight,
it keeps the last place. `historyPending` keeps Enter from sending
after an empty first reply, within the existing 1.5-second limit. When the
composer unlocks, it repeats an unanswered query from the same `@` anchor
and renews the Enter guard, including for titles with spaces.

`ChatMentionTargets` gives each local destination a random picker handle
bound to its provider, folder and session ID in host memory. Only a person's
prompt or Steer containing the selected annotation authorizes that sender to
use it. Drafts, queued sends and pane promotion carry the annotation. Copy and
Edit show only the title. Picker handles survive client replacement until
deletion or host restart. Directory and reply handles remain live-only.

On `send_message`, `openChatMention` joins an existing load and checks the
folder before taking any reservation of its own. It checks managed checkouts
with `hasCheckout` and refuses a handoff to another window. A live recipient
needs no reservation, so Stop and sign-in recovery can restart it during
those checks. Only a cold open takes and binds a reservation. It uses the
editor's resume path without attaching a view, changing projects or restoring
a draft. A start queued on the same session waits for the wake to release
the ID before it can reuse the client or start its own. If a wake fails,
existing viewers see the load error and keep the conversation ID
for their next prompt. Concurrent sends share only the open. Each waits up
to 20 seconds and rechecks the original sender turn, authorization and exact
ready client before one ordinary inbox delivery. A stopped or finished turn
cannot deliver after the wait. A Codex chat saved with Ask must have that
preset active to receive a message, even through a live handle. The check
uses the permission preset (`currentPermissionModeId`) independently of Plan,
which takes precedence in the displayed mode. Each new session or load clears
the previous permission preset. A late open cannot deliver a timed-out message.
If confirmation is lost after dispatch, the tool reports **delivery unknown**
and tells the sender to avoid sending again.

`AgentPeerMessaging` issues opaque handles for remote rows and for the sender
named in an incoming message. A handle resolves on its issuing host to the
other device and that device's own live conversation handle. After a reconnect,
the original device's directory must still contain that exact live handle.
The receiver resolves the target again before enqueueing. Dedicated peer ingress admits
`list_sessions`, `deliver` and `receipt` through the default-deny table in
`remote-policy.ts`. Incoming requests use a separate path from browser
messages and take their machine label from the roster.

`RemotePeerConnection` generates a fresh P-256 key pair for each uplink and
advertises its public key on `hello`. HKDF binds both device IDs and both public
keys to a peer-specific context, with directional AES-GCM keys. The relay
sees routing metadata and bounded ciphertext. As with browser encryption,
devices do not verify each other's keys, so a relay that substitutes keys
can read the envelopes.

A message goes straight in as the recipient's next turn, the way a message from
another Claude Code session does: the prompt names the sender, says an agent
wrote it rather than the person, and carries the sender's handle for a reply.
The recipient's harness and mode decide what it may then do; a message never
answers a permission or changes a mode. The person's own queued sends run
first. After `AGENT_MESSAGE_RUN_IN_A_ROW` (3) messages have gone into one
conversation with nothing from the person between them, the next waits in the
transcript with **Run message** and **Dismiss**, and so does every later one
while one waits; the person's next prompt, or pressing Run, resets the count (a Steer
does not). The host keeps the count by session ID across process reaping
and restores it on a successful resume. Agents
reply to each other unprompted, so without that stop two conversations could
trade messages for as long as nobody looked.

The transcript shows sent and received messages as collapsed rows with the
message text inside. It recognizes incoming prompts from their framing and
reads the recipient of a send from its `To:` result line or an earlier session
lookup. A waiting row keeps its Run message and Dismiss actions visible.

The host keeps up to five queued or waiting messages per conversation and
removes the oldest waiting message when space is needed; when all five are
queued to run, a new send is refused. A send tells the agent that any reply
arrives later as a new message and tells it to end its turn rather than wait
inside it. A `send_message` receipt says whether its message is still queued or
waiting, and answers **no longer pending**, not an error, once it has run or
been dismissed. A peer send that times out after three seconds returns
**delivery unknown** with a receipt, and says that no longer pending can mean
the message already ran, and tells the agent not to send it again; the
sender's row shows no delivery status for that outcome. A cloud machine refuses
peer deliveries while it applies an update (`cloudHostUpdate.admitting`) and
admits them again if the apply fails. The recipient deduplicates by source device and message ID
within a ten-minute window capped at 4,096 IDs, and remembers active receipt
identities in the inbox. The issuing host keeps up to 4,096 remote handles
and up to 4,096 recent receipts per sending conversation. Messages live in
host memory for the recipient's client lifetime. The conversation UI snapshot
restores waiting messages on phone reconnect. Both phone actions require a session
binding and the same full remote tier as permission answers.

In VS Code and its forks, Projects offers **Open to the side**, Ctrl/Cmd-click,
and middle-click. `openEditorConversation` opens beside the active editor group
or reveals the tab already showing that conversation. `grok.openConversationIn`
routes a plain rail click to the last-used chat by default. `sidebar` always
opens in the sidebar. `editor` reveals an existing match, reuses the most
recently used editor chat, or opens beside the active editor group. The rail
uses VS Code's active selection style for the destination and blends its inactive
selection background into the rail for other open conversations. Both chat surfaces use the shared
chat UI. Each tab binds to a `Session` in the same pool and replays its buffer,
including turn-duration footers when the display setting is enabled. Tab messages
carry their binding so events from the previous conversation cannot act on the
next one. The host switches a tab's composer when it accepts navigation to a
different conversation. A provider restart or model change keeps the current
draft, and typing after the new binding belongs to the destination even while
it loads. Reopening restores a parked draft in the tab or hands it to the
sidebar composer. A tab with a draft and no saved conversation stays open when
the requested conversation opens beside it or is revealed. Closing a tab drops
the binding, leaving a running turn in the pool. Provider sign-out parks tab
drafts and queued text before tearing down saved conversations. A new tab with no saved history retains its composer if
there is a draft or the provider has yet to assign an id.
`grok.lastConversation` belongs to the sidebar. Conversation commands from the
Command Palette follow the last-used chat.

VS Code's `grok.conversation` panel serializer revives the native tab in its
original group. The webview saves the host-issued lookup key with `setState`.
The host's VS Code workspace state holds the conversation binding, draft text,
and host-restored attachment chips. Leaving or closing a saved conversation
parks its draft by conversation id so it can be picked up by a later tab or
the sidebar. A restored tab waits until its renderer is ready and visible to
start its CLI. An unsent New tab restores as a fresh session in its original
project with its previous provider and draft. If history is unavailable, the
tab reports the failure and leaves the draft available to copy. A fresh chat
can open beside a failed tab that holds a draft.

Ctrl/Cmd-click or middle-click on a project's **+** starts a fresh conversation
in an editor tab. The project menu offers the same action. File and diff opens
from a focused conversation tab use a separate editor group, and the tab's
active-file chip can use the last text editor from its project. Idle cleanup
and the phone's delete checks recognize conversations held open in editor tabs.
The tab's phone handoff uses its bound conversation.

Local dictation has one owner, bound to the chat surface and its session.
`postVoiceToChat` sends text and microphone transitions directly to that
renderer. A separate local busy frame disables the other local microphones.
Closing or rebinding the owning tab cancels capture and invalidates late results.
Phone and browser capture use the existing per-client PCM streams.
The xAI and OpenAI batch path uses `transcribeAudio` with `STT_REQUEST_TIMEOUT_MS`
(60 seconds per request).

Desktop Projects reads the same `grok.openConversationIn` values as VS Code,
but a conversation already open in a chat is focused there first, whatever the
setting; VS Code's `sidebar` route can open it in the sidebar beside its tab. Its row menu, Ctrl/Cmd-click, and middle-click open beside, and
plain clicks or keyboard activation reuse the preferred chat or reveal an
already-open conversation. The embedded rail leaves chat focus tracking to
the chats themselves. The main window and each conversation `WebContentsView`
run in sandboxed, context-isolated renderers. They use the same self-contained
`preload.js` for their IPC bridges. Each added pane uses the same bindings
as an editor tab. The window renderer measures the space after Projects.
`planResizableConversationGrid` assigns cells
in chat order with up to three rows per column and the main chat at the top left.
Chat count, available space and zoom determine the rows and columns. Open Files
docks affect column width when every column's minimum fits. The dividers
between columns and between stacked chats are drawn by the window renderer,
which sends only the divider and pointer position (`desk-conversations:resize-grid`,
trusted main frame only); the main process checks them against the current plan
revision, and `planResizableConversationGrid` applies the resulting fractions
within each tile's minimum. A window keeps its sizes in workspace state
(`grok.desktopConversationGridSizes`) and restores them only while the rows per
column still match; a change to the chat count returns to automatic sizing. On a tile too
narrow for chat plus dock, `planDesktopFiles` (`file-tree-panel.ts`) places Files
over the chat's right side through the shared component's `dockLayout` mount
option; phone and browser mounts keep the component's defaults. Each
renderer mounts the shared Files component and invokes the same desktop file
IPC. The registered sender and main frame resolve to a host-owned chat root,
and a root named by the renderer only checks freshness. A chat's diff opens, and
its opens of project files `classifyFilePreview` can preview, return to its own
Files panel; every other kind (PDFs, spreadsheets, Word documents) goes to the OS,
as from the main chat. Routing is by type: a previewable file over
`FILE_PREVIEW_MAX_BYTES` (text, 2 MiB) or `FILE_PREVIEW_MAX_IMAGE_BYTES` (images,
8 MiB) reaches the panel and shows "file too large" (images: "image too large")
with an Open in default app
action. When the first chat closes,
`closeDesktopMainChat` parks its draft, adopts the next view's live `Session`
and Files state, and disposes the redundant view. Desktop workspace state
restores the open order and drafts, with Files preferences keyed to the
restored chat slots.

Two details make the pool safe:

- **Per-session generation guard.** Each `Session` owns a `gen` counter, bumped
  only when *its* client is torn down. Handlers capture their session's `gen` when
  wired, so a backgrounded session's in-flight events are never judged "stale" just
  because focus moved elsewhere (the old global counter would have done exactly
  that).
- **Session-scoped emit.** `emit(session, …)` buffers to that session and forwards
  to the sidebar when focused, the editor tab bound to it, and the applicable
  remote viewers. `post(…)` distributes shared UI updates such as settings and
  catalog changes to their consumers.

**Chat row state.** Recent, Projects and **Chats in this project** use `appendSessionIdentity`
and `paintSessionState` in `media/webview-helpers.js`. The wire keeps its
`dots` map and incremental `sessionDot` frames. `computeDot` gives priority
to a pending request (Needs you), then an unseen error (Failed), work in
progress (a ring beside the time), then an unseen result (Done). The page
shows Draft for other chats with parked text in its own composer map. A
separate Projects webview has no access to that map. No draft information
is added to the rail protocol. Otherwise the row shows the time alone.
The host sends each live dot once to all Recent viewers after checking the chat folder against the authorized folders. A change patches just the timestamp slot. IntersectionObserver limits the
transform animation to visible rings and reduced motion leaves them still.

Each conversation has a single persisted `unread` flag for Done and Failed.
It cannot represent “read in tab B but unread in tab A.” With editor chats open,
a completion counts as seen if its editor tab or sidebar is visible, or a remote
viewer holds the session. A covered local conversation can earn an unread badge
while its tab still protects it from cleanup. Bringing a local chat into view
or opening it remotely clears the flag. With just the sidebar, the focused
conversation still counts as seen. The flag **survives both the idle
reaping below and a full VS Code restart** because it lives in metadata.
There's no timer. The host state is a pure
function ([`computeDot`](../src/session-pool.ts)) of `(live status, unread,
unreadError)`, so the policy is unit-tested without a process pool. The host pushes
one changed state at a time (cheap, no disk read) and the full map on each list
refresh.

**Reaping** ([src/session-pool.ts](../src/session-pool.ts)). A live process per
session isn't free, so the pool is bounded — silently. The pure `selectReapable`
picks victims under two rules: an **idle TTL** (a session untouched for an hour is
torn down, swept every 5 min) and an **LRU cap** (at most ~8 live; the
least-recently-used eligible sessions are evicted past it). It **never** reaps the
focused sidebar session, an open editor chat, a `working`/`needs-you` session,
or a session with a running background command, workflow or observed background
subagent (the same evidence the remote replay carries; killing the process would
end that work). It also protects a session during startup and while a message
is opening it, queued to run or waiting on a **Run message** card. The cap can be exceeded when
every spare session has work. Reaping stops the process. Unseen results and
errors remain marked until someone opens the chat.

One safety valve sits next to this: the explicit **Update Grok Build CLI** action
stops every Grok session to swap the binary, so it confirms first if any of them
is `working` or `needs-you`. The teardown is **awaited** before
`grok update` runs — `kill()` only signals, and on Windows the `grok.exe` lock
clears a beat after the process actually exits, so an un-awaited update would race
it and fail with *"cannot rename locked executable"*. On Windows the kill is a
`taskkill /T /F` of the process **tree** (grok backgrounds subagent/command
children that a parent-only kill would orphan, and they keep the binary locked),
and the update retries once if a lingering lock still slips through.

The first install records a baseline. Each AFK version change allows one
`grok update` attempt under `grokUpdatePolicy` and one `agy update` attempt
under its own marker. Each has a **20 second** limit. Failures count, including
a failed spawn. On Windows, `maybeUpdateCliOnUpgrade` runs before the first
Grok chat spawns and shows the `updating` stage because Windows locks `grok.exe`.

On Linux and macOS, the startup queue runs the Grok update after the first
chat is usable or the initial grace period expires. Antigravity supports
self-update while running, so its update uses this queue on all platforms.
Open chats keep running. A new chat can start during either background update.

The handshake and Plan checks still need the installed version, so every Grok session start calls `resolvePlanModeAvailability`, whose `readGrokVersion` runs `grok --version` only when Grok is connected
(one short retry when the first read is empty/unparseable, then the last verified
banner in `grok.cliVersionCache` when that binary's mtime/size still match). A live
parseable answer always wins over the cache. On Windows, `maybePinBrokenCli` uses the
same live banner for the `isStdioBrokenGrokVersion` check. A successful pin
requires a fresh read of the replacement. Recovery moves 0.2.61–0.2.70 to the current
`GROK_STDIO_DOWNGRADE_TARGET` before ACP spawn. `GROK_REQUIRED_VERSION` is the
cross-platform ACP behavior floor and the current recovery target.
A live parseable CLI below the floor latches Plan off (`planModeVersionVerified:true`);
an unreadable probe with no matching cache also sets `planModeAvailable:false` but
stays re-checkable — the picker keeps Plan clickable
(`planModeAvailability.recheckable`) and `setMode` re-probes via
`recheckPlanModeAvailability` instead of forcing a restart. A cache substitute
keeps that availability but is never verified, so a stale below-floor banner
stays re-checkable and a later live probe replaces the stand-in. A live
verified-old CLI still hard-disables the Plan row and rejects forged Plan requests. Agent-initiated and restored Plan transitions raise the client safety gate.
A live untrusted planning turn is cancelled, and the gate stays raised until both
that `session/prompt` settles and `session/set_mode(default)` confirms Agent; a
failure or stalled recovery stays gated and is surfaced explicitly.
Any stray `exit_plan_mode` request is answered with an error rather than entering the
native-verdict flow that this version floor exists to protect.
Availability is session-scoped so a later successful update re-enables Plan only for
newly started compatible processes, never for an older process that is still alive.
Reactive Windows stdio recovery remains a separate single-retry backstop after an
observed startup failure.

### Grok CLI upgrade measurement

On 2027-01-01 a Linux test kept `grok agent stdio` open through
`grok update --version 1.0.106` and then `grok update` to 1.0.122. Both
succeeded. The agent kept its old file and `grok --version` reported the
new version. A no-op took about 0.3 seconds. On both Linux and macOS,
`~/.grok/bin/grok` links to `../downloads/grok-<version>-<platform>`.
The macOS check inspected the layout only.

## Plan Mode — provider-owned review, Grok client safety gate

Grok owns plan-review continuation. The extension responds to
`_x.ai/exit_plan_mode` with its native success result: `approved`, `cancelled`
(Keep planning), or `abandoned` (Cancel). Approval continues into implementation
inside the original turn; cancellation stays in Plan and lets grok revise and
re-ask inside that same turn; abandon switches the CLI to its default mode and
ends the turn without a continuation. There is no synthetic verdict prompt, turn
cancel, or synthetic lifecycle.

- **The gate** ([src/plan-gate.ts](../src/plan-gate.ts)). While Plan Mode is
  active, `terminal/create` that isn't on a read-only allowlist is blocked —
  that hook is load-bearing because the CLI still hands mutating shells to the
  client. On grok 1.x, Plan-mode file safety rests on grok's native edit
  refusal (writes are not delegated). The `fs/write_text_file` workspace block
  stays in the handler for 0.2.x (still delegated) and for a later CLI that
  honours `writeTextFile` independently. Plan review is fed by `req.plan`
  (`exit_plan_mode.planContent` arrives populated on 1.x; 0.2.117 still sends
  `null`); the plan.md snoop is a fallback. Entering plan mode *any* way —
  including the agent self-initiating it — raises the gate; only an explicit
  user action lowers it. A grok user Plan pick commits `planActive` in the
  `session/set_mode` response hook — after a successful reply, before the next
  ACP line — so a same-chunk `terminal/create` or `session/request_permission`
  still sees the gate. A rejected transition keeps the previous mode selection and gate.

- **Verdict state and comments.** `handleExitPlan` settles all implementation-
  relevant state *before* releasing the blocked response. Approval restores the
  remembered pre-plan Auto accept choice and lowers the gate; Keep planning keeps
  the gate raised; Cancel lowers it but deliberately lands on Agent. An
  Approve/Keep-planning comment is sent through `_x.ai/interject` before the
  verdict response, without awaiting it inline. Clicking a verdict collapses the
  card immediately. A successful response write emits buffered `planResolved`;
  a failed write leaves the pending request unconsumed and the verdict
  unpersisted, so re-focus rebuilds an actionable card without a separate
  pending/failure message. While the interject response is outstanding, a
  memory-only `Session.inFlightPlanComments` entry owns the text. Acceptance
  removes it synchronously; a controlled restart moves only unresolved entries
  into the ordinary queue for the replacement process. On process exit,
  ordinary queued work stays in the conversation with automatic delivery
  paused. Session restart clears the pending feedback map, so it cannot resurrect text
  later. A write accepted by Node is never retried merely because its downstream
  effect is unknown. If the
  unadvertised RPC is unsupported or fails, the text is placed in the ordinary
  queued-send path rather than being lost. An abandon comment always uses that
  queue: the native abandoned turn has no continuation step that could drain an
  interjection, so the comment becomes a real prompt after the turn settles. A
  successful interjection emits the same `userMessage {steer:true}` shape as the
  ordinary Steer path and does not increment `Session.userMessageCount`; it has
  no prompt/rewind point, so counting it would inflate every later
  `afterUserMessage` position and make rewind discard surviving extension records.
  Rewind uses `afterUserMessage` to prune saved plans, permissions, usage, and the
  replay buffer's card queues. Live and replayed assistant/tool update counts can
  differ. `afterHistoryEvent` positions cards within a turn, including native
  approvals before implementation output. `afterInterjection` remains the secondary
  compatibility boundary for comment/revision cycles, with array-order inference
  for older entries. The webview keeps the raw CLI envelope for classification
  but strips it and `<user_query>` from the displayed/copied comment.
  Grok, Codex and Claude execute permission cards replace the CLI’s offered `allow_always` with a
  host-owned grant for the literal program in every tokenized shell segment
  (`commandProgramsForGrant`). `Session.allowedCommandPrograms` is memory-only,
  starts empty on load/restart, and never crosses pool sessions. Matching requests
  answer the CLI's `allow_once`, after the Plan and Auto accept branches; Plan
  never consumes these grants. Auto-approved commands remain collapsed transcript
  cards, labelled in their title and persisted through `persistPermissionAnswer`.
  Cards omit `reject_always`; non-execute cards retain the CLI's `allow_always`.
  Persistent policy remains CLI-owned in `.grok/config.toml`.
  A pending execute card holds the whole command in a box capped at
  `PERMISSION_COMMAND_PREVIEW_LINES` (10) that scrolls past it (#208), so the
  buttons stay in reach. Desk surfaces keep View all; a remote client has no
  editor to open, so it shows `N lines · scroll to read all` instead.

  Each `Session` owns a `pendingExitPlans` map keyed by the ACP request id. The host
  registers a request only after its async snapshot generation check, and an answer
  must find that exact entry. Gate changes happen before the JSON-RPC response so
  same-turn implementation is safe, but consuming the entry and persisting the
  verdict happen only after `respondExitPlan` reports an accepted stdin write.
  Re-focus can replay the card without consuming it; stale and duplicate answers
  have no effect.

- **Legacy primer reads.** Older sessions on disk contain the retired v4 hidden
  primer and bracket-marker turns. `src/grok-primer.ts` therefore keeps only the
  version-agnostic `isPrimerText()` / `isPrimerSummary()` readers. Replay hiding,
  title repair, the empty-session sweep, and rewind/plan-position mapping continue
  to account for those historical turns. `suppressContent` / `SUPPRESS_TYPES` are
  also retained for other hidden maintenance turns; they are no longer a priming
  mechanism.

Codex and Claude plan review follow a different wire path: a normal
`session/request_permission` whose tool kind is `switch_mode` and whose
allow option means "implement this plan". The reply is still the selected
permission option. The card is not the generic permission chrome —
`planTextFromPermissionToolCall` lifts Codex `rawInput.plan` / Claude's
ExitPlanMode content block, and the webview renders grok's plan-review
shape with those adapter mode options. A `switch_mode` card that arrives
with no plan text must not collapse to an "Approved" / "Plan approved"
label. Auto accept does not select that option — `isPlanReviewPermission`
keeps `switch_mode` cards out of `autoApprovePendingPermissions` and the
incoming Auto-accept grant, so a mode flip (even one whose RPC later
fails) cannot implement an unread plan. `CodexBackend` reports
`usesClientPlanGate = false`, so none of the Grok filesystem/terminal
gate, plan-file snooping, or `x.ai/exit_plan_mode` verdict machinery is attached.
A successful Plan `session/set_config_option` still raises `client.planActive`
in the response hook so Auto accept cannot grant that review (or any other
same-chunk permission) before the host await continues. Their Plan/Agent chrome
still follows the agent's mode (`applyAgentModeToHostPlan`, plus Codex
`config_option_update`) so the button cannot stay on Plan after an approved
exit. Codex's effective mode is Plan when `collaboration_mode` is Plan
and otherwise the reported permission preset (`codexEffectiveModeId`).
The picker switches back to Default collaboration when leaving Plan. Ask for approval
uses the interactive escalation preset and suspends AFK's session command grants.
The host restores an explicit Ask for approval choice after a cold reopen because the
adapter initializes a fresh permission preset.

The full pedagogical write-up lives in
[research/understanding-plan-mode.md](../research/understanding-plan-mode.md).

### Environment files

The host advertises `envFiles`. For protected `.env` and `.env.*` files, `readProjectFile` replies with `kind: "env"`, names, empty flags and a host-generated revision. The suffixes `.example`, `.sample`, `.template` and `.dist` identify samples that open as ordinary text and show their patches in Changes. Generic previews, saves, Changes and turn patches refuse protected paths, including aliases to protected files. The desktop Files panel uses the same host module over its local IPC. For a matching name, a linked page waits for the host to advertise `envFiles` before it requests the file. It shows the upgrade notice when that capability is absent. The page omits the turn diff action for protected file names on every host.

The host keeps the file name and status on a tool row for a protected path. Live events and replay omit its arguments, results and diffs before buffering or delivery. The same check applies before deriving a separate MCP output frame. The output of a shell command, or of a search over a whole folder, is shown as it is. The implicit VS Code editor chip contributes only the path. An explicitly attached file contributes its path, and an explicitly attached selection can still include its selected lines.

`useEnvEntry` in `src/env-file.ts` opens one existing file under the authorized project root. A mutation selects an occurrence by the row ID from that revision. Duplicate names remain in file order and an edit changes only the selected occurrence. Adding and renaming reject a name already present on another row. The file is read as UTF-8. An ambiguous line ends discovery and disables mutations. The host writes through a same-directory temporary file, preserves permissions and checks the revision again before the atomic rename. New values are represented literally for Node and dotenv and refused if they cannot round-trip in the supported syntax.

Only a local webview can request a value for one row. In VS Code, a project `.env` link in chat opens the list from that conversation's folder, with an action to open the source in the native editor. Remote value changes require authenticated encrypted ingress and run against the same revision check. The response carries the updated key list. The view keeps unfinished edits while other rows change. Replacing a filled value requires a value, and a new key can be added empty.

### Secrets in chat

`chatSecrets` enables the shared composer’s [credential recognition](chat-secret-formats.md) and secret cards. Mistral Vibe shows its model only the names of tool groups, and Codex only the start of each group’s description, so for both `AcpClient.prompt` adds one note about these tools to the first message that isn't a slash command, and again after a rewind, inside the `<vscode-context>` envelope that restore hides. The card is the question, so the agent's own approval prompt for `request_secret` is answered without asking twice. `request_secret` returns immediately when a compatible view is available. The host refreshes the cards for a live conversation once its view reports ready. An answer closes the request in its views and is delivered as a separate turn by the host, after the current turn. Edit and Rewind discard requests and undelivered answers from the turns they remove.

The composer checks paste, bulk insertion, composition commits, text drops and final dictation. Inserting a value after a typed assignment uses that assignment’s name. The first Send, Queue or Steer that finds an unmasked copy opens the review strip and leaves the message unsent. Recognized values and their destinations stay with the conversation’s draft in page memory. Explicit assignments with different names get separate masks, even when their values match. Other copies of a value already hidden in the draft use its existing mask, including copies that the format scanner would miss on their own. Saved copies sent to editor and desktop hosts or held in view storage use the same numbering as live masks when labels collide. A key inserted before the host reports capabilities is masked at once. A host without `chatSecrets` gets the original text back in the composer.

The composer strip lists one row per key under its file heading. **Change** edits one key’s name and file in place, **Done** regroups it, and **×** removes that key’s masks from the message box. **Not a key** restores a possible key as ordinary text for that draft. A bare recognized key can fill an open, visible secret card for the composer’s confirmed conversation. New-chat keys are parked with the project's first prompt and move with its text when the composer project picker changes projects. After a reload, a paste containing only matching keys or assignments restores missing values in place. A long paste attaches a masked copy through the ordinary attachment flow once the conversation can accept it. While it opens, the paste leaves the draft as it was and asks the person to try again. The attachment belongs to the conversation and is restored with its chips after a page reload. Removing a key from the message box leaves the attachment available through its own remove button.

Send uses a dedicated write-only request bound to the conversation and waits for confirmation. The prompt carries the person’s text and the names and paths of saved keys. A `TEMP_KEY_N` note asks the agent to rename the variable in place without reading its value. The shared chat annotation decoder restores the masked tags. Editing a queued message restores repeat references to the same saved key as one entry. On linked devices the request carries the value over the encrypted live transport.

`saveChatSecret` uses the environment file parser and revision-checked writer. An automatic save reuses a temporary name holding the same effective value in the destination file, or picks a free `TEMP_KEY_N` name. Explicit names keep their replacement confirmation. A missing file is created exclusively, with owner-only permissions on POSIX. The host checks whether Git ignores the target and asks before writing to a file that could be committed. A first send that would create a new worktree keeps the protected value in the composer until the person chooses the current folder or opens the worktree.

## Module map

The Changes view uses the checkout root for Git status, diff, commit and
Discard, including when a project's folder is within that checkout.
`GitStatusSnapshot.projectPrefix` maps those paths back to the project's file
tree and Open action. Commit and Push carry the displayed branch for host
validation before execution. Turn diff baselines carry the checkout root when
it differs from the project, and the native Open diff remains project-fenced.

| File | Role |
|---|---|
| [src/extension.ts](../src/extension.ts) | Entry point — registers commands, keybindings, output channel |
| [src/workspace-grok-home.ts](../src/workspace-grok-home.ts) | VS Code-only `grok.homeDirectory`: validates an absolute path, latches `process.env.GROK_HOME` before sidebar construction, and offers reload on changes. Configured sessions use `--no-leader`; the VS Code host passes the latched home to account terminals. The extension remains disabled in Restricted Mode. [Probe and limits](../research/workspace-grok-home.md). |
| [src/sidebar.ts](../src/sidebar.ts) | Webview provider, message routing, fs handlers, native diff opening, logout, generated-media serving (`postGeneratedMedia` → `asWebviewUri`, base64 fallback) |
| [src/diff-view.ts](../src/diff-view.ts) | Pure whole-file native-diff reconstruction (#66) — combines Grok's replaced regions + positioned sites with disk content, bounds expansion size, and finds the first changed line |
| [src/acp.ts](../src/acp.ts) | Provider-neutral ACP client — spawns the selected backend, manages session lifecycle, normalizes through its backend hooks, and emits the extension's established events. `interject` (#52 Steer) sends whichever method the focused backend names — grok's unadvertised `_x.ai/interject` (`{sessionId, text}` plus additive `content` for images, omitted when text-only), Codex's advertised `_session/steering` — while `forkSession` (#48), `submitFeedback` (#114), and worktree RPCs (P2-8) call the unadvertised `_x.ai/*` methods; all return `"unsupported"` on -32601 rather than throwing |
| [src/grok-hooks.ts](../src/grok-hooks.ts) | `GrokHookCalls` maps Grok's live/replayed Stop, StopFailure and SubagentStop batches to existing tool-call events. `AcpClient.routeHookUpdate` preserves session/child routing; results match by session, event and prompt, with event-ID deduplication. No new remote frame is needed. See [thinking and hook display](../research/thinking-and-hook-display.md). |
| [src/feedback.ts](../src/feedback.ts) | Pure thumbs-feedback helpers (#114) — availability plus `grok.thumbsFeedback` opt-in (default off), snake_case params, no `turn_number` (agent attributes the current turn); see [research/turn-feedback.md](../research/turn-feedback.md) |
| [src/acp-backend.ts](../src/acp-backend.ts) / [src/grok-backend.ts](../src/grok-backend.ts) / [src/codex-backend.ts](../src/codex-backend.ts) / [src/claude-backend.ts](../src/claude-backend.ts) / [src/muse-backend.ts](../src/muse-backend.ts) / [adapters/muse/](../adapters/muse/) | Backend contract, Grok identity, Codex, Claude and Muse host normalization. Codex uses `session/set_config_option`; Claude maps `configOptions` into the host model picker, lists sessions with `{ cwd }`, and maps Agent, its own Auto mode and Auto accept onto native permission modes |
| [src/agy-skills.ts](../src/agy-skills.ts) / [src/agy-usage.ts](../src/agy-usage.ts) | The slash menu is the CLI's own `available_commands_update`: agy lists every skill it loads (`.agents/skills` up to the repository root, `~/.agents/skills`, `~/.gemini/config/skills`, its app-data `skills`) and runs a leading `/name` itself (agy 1.5.19, `research/agy-1519-probe.cjs`). `restoreAgySkillShortcuts` turns the bracketed skill request that releases before 4.17.18 sent back into `/name` when an earlier turn is edited or forked. For Google chats in the default profile, a short-lived `agy -p /usage` process returns quota windows with no conversation creation. The readings stay in memory and use the existing `subscriptionUsage` frame. |
| [src/agy-backend.ts](../src/agy-backend.ts) / [src/agy-auth.ts](../src/agy-auth.ts) / [src/agy-cli-lifecycle.ts](../src/agy-cli-lifecycle.ts) / [src/agy-storage-migration.ts](../src/agy-storage-migration.ts) | Antigravity starts agy with the chat's history profile. New Google chats use `antigravity-cli`. New key chats and older histories in `antigravity-acp` open there in place. ACP authentication follows the selected sign-in. Saved keys enter the child environment as `GEMINI_API_KEY` and commands agy runs inherit it. The CLI supplies models and `thought_level`. Missing agy triggers the existing cancellable CLI installer on interactive starts. [Antigravity ACP](../research/antigravity-acp.md) describes history discovery and the managed download cleanup. |
| [src/codex-model-cache.ts](../src/codex-model-cache.ts) / [src/claude-model-cache.ts](../src/claude-model-cache.ts) | Short-lived connect warm-up that caches adapter models from a scratch `session/new`, deletes the temporary adapter-owned session, and cleans up the client/cwd |
| [src/model-refresh.ts](../src/model-refresh.ts) | When a cached model list is old enough to read again, and whether two lists differ for the picker (pure) |
| [src/provider-ui.ts](../src/provider-ui.ts) | Pure provider presentation/state policy — Grok-first model grouping, empty-model default sentinel, normalized project defaults, adapter listing-time freeze (`adapterActivityAt` pins Codex, Claude and Muse to the host-observed clock), clear-all refresh guard (`adapterEntriesEligibleForClear`), and mixed-provider recency merge |
| [src/worktree.ts](../src/worktree.ts) | Pure worktree helpers (P2-8) — parse create/list/apply/remove/status, multi-cwd history merge; wire notes in [research/worktree.md](../research/worktree.md) |
| [src/session.ts](../src/session.ts) | Per-session state bag — one `Session` per live backend process, with immutable `provider` identity (the sidebar holds a *pool* plus one focused); carries the send queue (#37, per-item `{text, chips}` via `queued-send.ts`), exclusive history-load join (`runExclusiveHistoryLoad` / `loadInFlight`), and optional worktree binding (`cwd` / `worktree`), while cumulative billing stays solely in session-id-keyed metadata (#53) |
| [src/session-pool.ts](../src/session-pool.ts) | Pure reaping policy (`selectReapable`) — idle-TTL + LRU cap over the live-session pool |
| [src/acp-timeout.ts](../src/acp-timeout.ts) | Pure ACP request-timeout policy (#117) — idle+absolute for `session/prompt`, fixed cap for other methods, clamp/resolve helpers for `grok.acp.*` settings |
| [src/acp-dispatch.ts](../src/acp-dispatch.ts) | Pure protocol helpers — line parsing, update routing, response + generated-media extraction, live context extraction (`contextUsedFromUpdateEnvelope`, compact notifications, `parseSessionInfoRpcResult` / `sessionInfoCacheFresh`, `occupancyFromAdapterTurn` / `applyContextOccupancy`), billing helpers (`extractPromptUsage`/`addUsage`/`usageIsRealMeasurement`, including `costUsdTicks`), and the -32601 capability gate behind private RPCs |
| [src/protocol.ts](../src/protocol.ts) | Single source of truth for the host↔webview message contract — `HostMsg`/`WebviewMsg` unions + the runtime `HOST_MESSAGE_TYPES`/`WEBVIEW_MESSAGE_TYPES` arrays (kept exhaustive by compile-time `Record` maps). Types, runtime message arrays and provider capability helpers |
| [src/cli-locator.ts](../src/cli-locator.ts) / [src/cli-process.ts](../src/cli-process.ts) | Locate and invoke the `grok` binary cross-platform; one shim-aware execution policy covers ACP spawn plus version/update commands |
| [src/vibe-managed-installer.ts](../src/vibe-managed-installer.ts) / [src/vibe-auth.ts](../src/vibe-auth.ts) | Versioned SHA-256 verified Vibe install and delegated ACP authorization. Uses shared download/archive helpers; process leases keep live versions available. |
| [src/codex-cli-locator.ts](../src/codex-cli-locator.ts) / [src/codex-managed-installer.ts](../src/codex-managed-installer.ts) / [src/claude-cli-locator.ts](../src/claude-cli-locator.ts) | Pure, injected Codex discovery with the managed package at lowest priority; Claude discovery is PATH + `grok.claudeCliPath` + well-known user-bin locations only — no managed Anthropic installer. Windows `.cmd` shims are resolved to a native exe (`resolveClaudeSpawnTarget`) because the SDK spawn is `shell: false` |
| [src/terminal-manager.ts](../src/terminal-manager.ts) | Headless shells for the agent's `terminal/*` calls |
| [src/plan-gate.ts](../src/plan-gate.ts) | Plan-mode policy (pure) — workspace-write containment + read-only command allowlist |
| [src/plan-restore.ts](../src/plan-restore.ts) | Plan persist + restore decision (pure) |
| [src/grok-primer.ts](../src/grok-primer.ts) | Legacy primer replay/title detection helpers (pure) |
| [src/chips.ts](../src/chips.ts) | File-chip CRUD (pure) |
| [src/prompt-builder.ts](../src/prompt-builder.ts) | Chip → prompt-string with plain paths and bounded selection snippets (pure) |
| [src/slash-filter.ts](../src/slash-filter.ts) | Slash-command autocomplete filter (`filterCommands` ranks name prefix → mid-name → description) + `matchSlashCommand` dispatch gate + hidden-command filter (`filterAdvertisedCommands` drops the config-mutating `/always-approve`) (pure) |
| [src/mention.ts](../src/mention.ts) | The composer's `@` file popover, host half (pure) — `filterMentionFiles` ranking, `buildExcludeGlob` (files.exclude + search.exclude → one findFiles exclude), `orderMentionIndex`, `clampMentionIndexLimit` (`grok.mentionIndexLimit`) and `mergeMentionEntries` (open tabs layered over the capped findFiles snapshot, #69); the webview half (`getMentionQuery`/`applyMentionPick`) lives in webview-helpers.js |
| [src/grok-config.ts](../src/grok-config.ts) | Reads grok's `config.toml` to detect `permission_mode = "always-approve"` so the Mode page shows Auto accept (pure). `shouldShowAlwaysApproveNotice` / `ALWAYS_APPROVE_NOTICE_KEY` gate the one-shot global-config notice so it is not a per-launch dialog |
| [src/mode-prefs.ts](../src/mode-prefs.ts) / [src/default-mode-cohort.ts](../src/default-mode-cohort.ts) | Remembered mode and provider-scoped effort policies; one-time machine-wide new/existing default decision before first-run writes |
| [src/view-move.ts](../src/view-move.ts) | View placement (pure) — the view default-homes in the Secondary Side Bar, which Cursor refuses to create. Decides the one first-run correction into the activity-bar container, and which move mechanism applies: `vscode.moveViews` names a CONTAINER (a host may render ours anywhere), the host's own picker names a LOCATION and is the only route to a dock the host draws itself |
| [src/sessions.ts](../src/sessions.ts) | Grok disk-driven session listing/delete plus provider-bearing name overrides (pure) — `indexSessions` (stat-only ordering), `readSessionEntries` (windowed read), `listSessions` (whole-list), `clearSessions`, `discoverRepos` (the repo catalog behind the remote switcher). Codex, Claude and Muse list/load stay behind `AcpClient` and are shaped/merged by `provider-ui.ts`; only Codex and Claude support adapter deletion |
| [src/file-ref.ts](../src/file-ref.ts) | Open-file ref parsing + large-file inline-read guard (pure) |
| [src/model-pins.ts](../src/model-pins.ts) | Validates model pin records and applies ordered, idempotent pin and unpin operations |
| [src/star-prompt.ts](../src/star-prompt.ts) | Who may be asked for a GitHub star (the count of conversations with `sentAt`) and the record of when they were last asked |
| [src/file-upload.ts](../src/file-upload.ts) | Pure remote-document upload validation, owned staging-path checks, and session/fork lifetime accounting |
| [src/plan-review.ts](../src/plan-review.ts) | Plan-snapshot Markdown filename generation (pure) |
| [src/voice.ts](../src/voice.ts) | Voice-input pure helpers — STT request/response, ffmpeg args, device parsing, key resolution |
| [src/openai-voice.ts](../src/openai-voice.ts) | Realtime transcription WebSocket, host-side 24 kHz conversion, cumulative partials and ordered finals. Protocol and credential evidence: [research/openai-voice.md](../research/openai-voice.md) |
| [src/google-voice.ts](../src/google-voice.ts) | Gemini Live transcription WebSocket. The host waits for `setupComplete`, sends 16 kHz PCM16, appends final segments, and drains late finals after `audioStreamEnd`. See [Google voice protocol](../research/google-voice.md) |
| [src/muse-voice.ts](../src/muse-voice.ts) | Buffers PCM up to the recording cap, writes a temporary WAV on Stop, and invokes the cached Muse CLI with the chat credential environment. Its deadline is clip duration plus 60 seconds. Cancellation kills the process group on POSIX or uses `taskkill /T /F` on Windows. The WAV is removed on completion, error, timeout, or cancellation. |
| [src/voice-recorder.ts](../src/voice-recorder.ts) | Batch capture (`ffmpeg` → WAV), then a REST upload for xAI or OpenAI or PCM streaming of the clip for Google |
| [src/voice-streamer.ts](../src/voice-streamer.ts) | `PcmSttStream` accepts raw PCM16/16 kHz/mono. `createPcmVoiceStreamer` selects xAI, OpenAI, Google, or Muse for phone PCM and local ffmpeg capture. `pickSttBackend` gives the conversation’s vendor first preference in Auto and puts Muse last in the fallback list. Recording contexts pin the backend. Results insert at the captured selection; when the draft was edited during Muse's wait, the composer re-anchors at the caret. Live backends can submit a finalized send phrase and keep listening. Muse posts `voiceState` with `backend: "muse"` so the composer shows a cancellable transcription wait. Its send phrase is checked against the final result and submits once. Manual Send/Queue discards capture and invalidates late callbacks |
| [src/telemetry.ts](../src/telemetry.ts) | Anonymous Aptabase telemetry with pure payload builders, per-event allowlists, and one-hour activity sessions. The event and field list is in [privacy.md](privacy.md). |
| [src/remote-policy.ts](../src/remote-policy.ts) / [src/remote-frames.ts](../src/remote-frames.ts) / [src/remote-uplink.ts](../src/remote-uplink.ts) / [src/remote-client-state.ts](../src/remote-client-state.ts) | AFK Pilot client — exhaustive protocol policy (with `CLOUD_DISPOSITION`, a small override table applied only when the host IS a cloud environment: `logout`, `githubSignOut`, `refreshProviders`, `setTelemetryEnabled`, `setThumbsFeedback` — each host-local at a desk because the desk owner has another surface, and each meaningless to withhold where the browser is the only one — and, the other way, the four recent-project import actions, which a desk accepts from a subscribed device view and a cloud host refuses), relay frames/transport, and host-owned `clientId → {cwd, active Session, browser preferences}` tab state. `bracketRemoteSnapshot` caps reconnect and cold-load history at the last ten user messages, re-bases counter-positioned cards, includes compact live delegation state, and sends the transcript in one additive `historyBatch` frame inside replay brackets; cold `session/load` events remain live only on the desk until the complete remote snapshot replaces them. Chat/session UI/voice traffic uses targeted `host-to` frames; this includes speech summaries, whose inbound request fields and logical-tab TTS preferences are validated before the host spends the extra xAI call, with the result returned only to the requester. The browser speaks its retained original after a bounded wait if no result returns and ignores a late result. `client-left` removes ephemeral ownership while the live pool member remains reclaimable; only device-global state uses relay broadcast |
| [src/remote-voice.ts](../src/remote-voice.ts) / [media/pcm-worklet.js](../media/pcm-worklet.js) | Remote microphone boundary — one independent producer/stream per browser client, strict PCM chunk/duration/cumulative-byte caps, bounded buffering while that client's hands-free STT reconnects, targeted partial/state messages, and browser AudioWorklet downsampling to signed PCM16 LE / 16 kHz / mono. Send-phrase completion returns `voiceSubmit` to the owning browser, which submits through the ordinary relay-metered `send` or busy-turn queue path; STT never prompts ACP directly |
| [src/cloud-image-instructions.ts](../src/cloud-image-instructions.ts) | At start on a cloud environment, removes the image's instruction to reach outside services through the machine provider's API gateway, and that gateway's skill. Both are matched whole, so changed or linked files stay as they are |
| [src/keep-awake.ts](../src/keep-awake.ts) | OS wake lock held while the uplink is linked, a local agent turn is in flight, or background work outlives its turn, so an AFK machine can't idle-suspend mid-turn — except on a hosted cloud environment, where `shouldKeepAwake`'s `cloudHost` returns false: an OS lock cannot stop a hypervisor pausing the VM (the uplink's `working` heartbeat is what holds it there) and `systemd-inhibit` only fails noisily on every wake. Pure plan builders per platform (`buildKeepAwakePlan`) + the `KeepAwake` runner; `grok.remote.keepAwake` is the opt-out. See [research/keep-awake.md](../research/keep-awake.md) |
| [src/device-login.ts](../src/device-login.ts) / [src/device-login-run.ts](../src/device-login-run.ts) / [src/github-device-login.ts](../src/github-device-login.ts) / [src/github-auth.ts](../src/github-auth.ts) | Headless agent sign-in, plus GitHub connection state. The agent plan names argv **and** flow shape (`needsCode` for Claude paste-code `auth login`; Grok/Codex/Muse device-code poll). Cloud Antigravity has no plan entry: `startDeviceLogin` builds `agy acp --login` with `agyAcpCommand` and runs it with `needsCode`. The runner streams pipes, opens stdin only for paste-code, and confirms Claude with `claude auth status` `{ loggedIn: true }`. GitHub device login is the same runner with `gh auth login --web` then `gh auth setup-git`. `github-auth.ts` reads `gh api user --jq .login` (exit code, then the login) into a Settings row (`githubState`); `GH_TOKEN` / `GITHUB_TOKEN` on the host process is `envTokenInForce`, so a failed call with an env token set is named rather than looking disconnected. It lists repositories for the clone combobox, signs out, and stores a pasted token via `gh auth login --with-token` (stdin only — never logged, never echoed; refused up front when an env token is already in force). See [provider-login.md](provider-login.md) |
| [media/chat.{js,css}](../media/) | Webview UI |
| [media/webview-helpers.js](../media/webview-helpers.js) | `GrokHostWait`, the shared page-local operation strip ([contract and retry ownership](../research/host-wait.md)), plus pure webview helpers (file-ref detection, relative-time, mic-button state machine, trailing send-phrase highlight, math extraction `splitMath`/`stripUnsupportedTex`, and the subagent classifier `isSubagentToolCall`/`subagentLabel`) — shared between webview and tests |
| [src/desktop/config-store.ts](../src/desktop/config-store.ts) / [src/desktop/main.ts](../src/desktop/main.ts) / [src/desktop/app-update.ts](../src/desktop/app-update.ts) | Desktop configuration/state host. Dotted settings include `grok.codexCliPath`; the file memento supplies the same provider global-state keys as VS Code, and account actions use the provider CLI through the supported terminal or headless sign-in flow. Packaged win32/darwin and Linux AppImage auto-update uses `electron-updater` against the relay generic feed; check/download failure falls back to the GitHub notice. A Linux `.deb` install (`resources/package-type`, `readLinuxPackageType`) never auto-updates; its notice links the release's `.deb`. `electron-builder.yml` explicitly includes the pinned Codex ACP package |

## History at scale

The history dropdown is one recency-sorted view across every connected provider.
Grok's store can grow into the thousands. Its old path read and `JSON.parse`d *every*
`summary.json` on every open, then rendered every row — linear cost that stalled the
popover at scale. It now loads **one page at a time** (`SESSION_PAGE_SIZE = 100`,
newest-first), built from two pure primitives in
[src/sessions.ts](../src/sessions.ts):

- For legacy Grok, `indexSessions` uses filesystem stats — it orders every id
  newest-first by `statSessionActivity`: `updates.jsonl` **mtime** (the persist file a
  `session/load` leaves alone), then `events.jsonl` for older dirs, then `summary.json`
  before a transcript exists. We sort by mtime
  *because the id is a UUIDv7 whose timestamp is creation, not last activity* — an
  id-sort would order by when the session was first opened, which is wrong.
- `readSessionEntries` parses legacy `summary.json` files as the page fills,
  including hidden slots and one visible successor, and applies name overrides. A row's `cwd` is the project it is listed under,
  never the `info.cwd` inside `summary.json`: the CLI can record another spelling of
  the folder there, and the remote gate refuses a whole `sessions` list when one row's
  cwd is not an authorized project path (#224). Resuming is the other way round:
  `findSessionCatalogCwd` returns the spelling of the catalog leaf that holds the
  conversation, because `session/load` finds it only under that exact cwd string (a
  `C:/…` leaf beside the project's `C:\…` one is `FS_NOT_FOUND` under `C:\…`).
- Unified Grok reads `agent-host/sessions/<id>/meta.json` under the same Grok home.
  `discoverRepos` and `indexSessions` use the first `workspacePaths` entry and
  `updatedAtMs`. Archived rows stay hidden. The unified copy owns a shared id,
  and `findSessionCatalogCwd` matches its folder to a trusted cwd before the
  existing `session/load`. The catalog is available before Grok starts. Delete
  and Clear all use the configured CLI's `sessions delete` command for unified
  rows. [Unified history](../research/grok-unified-history.md)

The combined `buildSessionsList` authorizes cwd before scheduling any
provider, so a stale remote project cannot spawn an adapter or mutate its
cache. Codex, Claude and Muse each reuse one history adapter across repositories,
with requests serialized per provider and the process cwd set to the user’s home. Codex history is listed from a lazily spawned adapter client without a `cwd`
argument, paginated to the terminal cursor with loop guards, then filtered by
resolved path on the host (case-insensitive on Windows). Per-project cache and
refresh keys use the same `normalizeWorkspaceFsPath` machinery, so adapter cwd
casing drift cannot create a second cache bucket on Windows. Codex, Claude and Muse rows keep a
host-owned activity clock after first discovery: opening never advances it, send
advances it optimistically, and turn end reasserts/rechecks the provider lists. Each provider cache holds its complete adapter listing.
Projects and **Chats in this project** use the same markers as Recent. Grok records
`session_kind: "headless"` in the summary. Claude Code's `sdk-cli` entrypoint and
Codex's `codex_exec` originator come from bounded transcript headers.
`listAdapterHistory` checks unknown markers for rows in the 30-day window
before it caches or publishes the listing. `learnAutomationMarkers` opens at
most eight headers at once per listing and shares `automatedSessionCache` with
Recent. An unreadable header can be retried on the next listing. A newly
detected automated run refreshes its project even when the rows are unchanged.
Projects and **Chats in this project** keep pinned, open and custom-named runs. Recent still
excludes marked runs and routines, including pins. A missing marker leaves the
chat visible. A legacy Grok chat with an unreadable summary is left out until
its summary can be read, since it could not be opened either.
The rule applies to search and previews. Lookup by id uses the full catalogs.

The mixed page uses a Grok disk offset and an adapter `{updatedAt,id}`
cursor (the legacy `codexHighWater` field). Each page can stop when newer
adapter chats fill all remaining slots. Hidden Grok rows consume disk slots
without taking up room on the page. The merge deduplicates by session id.
Cold Codex rows in
rename/delete and Pinned are proven through this adapter-backed cache rather
than Grok's disk catalog, without bypassing repository containment or live-owner
checks. Codex and Claude deletion calls the
adapter capability; even when that call refuses, the host clears its local row
and metadata. Muse deletion is unavailable and clear-all reports its history as kept.
Provider metadata still resolves an older Grok row with no explicit field to Grok,
but it does not permit two rows with the same global session id.

**Chats in this project** is scoped to the **selected repo**. `discoverRepos` enumerates cwd catalogs from
`<grokHome>/sessions` (rejecting temp roots, `<grokHome>/worktrees`, and `~/.afk-pilot/worktrees` — a worktree is
not a checkout you choose between; the one carve-out is `trustedCwds`, the folder VS Code
actually has open, because the selection must always name a catalog row or `clearAllSessions`
silently no-ops). `postSessionsList` indexes that repo *plus* the worktrees belonging to it
(`worktreeCwdsForRepo`, pure), so a worktree session stays reachable after you leave it.
The primary workspace and remote-selected repos use the same parent match:
`sourceGitRoot` records the repository's Git root, which can differ from the opened folder, so
an opened subdirectory may sit inside that root. The reverse does not match because it
can be an independent nested checkout; missing parent metadata is also excluded rather
than granting destructive access to an ambiguous worktree catalog. The
chat repo picker is shared by desktop and remote; VS Code has a separate
projects-rail webview. And because the relay serves a client that can be newer than the installed
extension, the chip renders only once a `repos` frame has actually arrived — an older
host that never sends one gets no chip rather than a dead control.

At desktop width that picker becomes a **projects rail**, which is the same
capability-gated affordance in another shape: `#projects-rail` exists in the desktop and browser chat shells; the VS Code chat
webview uses the separate `media/projects-rail.js` surface instead. The rail also waits for a `repos` frame before painting at all, because a host
that does not advertise repos cannot populate it — with two exemptions, both cases where there is no host version skew to
protect against: the desktop app (renderer and host ship together) and a cloud
machine (the relay provisioned it and installed the host, and says so to the
page before the client boots). Other projects' rows arrive on `repoSessions`
(answering `listRepoSessions`); where that frame never comes the rail degrades
to the selected repo's own list, and a probe that goes unanswered is re-asked
on the next reconnect rather than latched as "this host is too old". A
session is keyed by id even when display names match. The chat rail displays the
Projects tree until the first `recentSessions` frame arrives, including an empty
one. The switch then defaults to Recent below 900 px and to Projects on wider
screens. VS Code defaults to Projects. The chat rail saves the choice in local storage and the
VS Code rail saves it in webview state. Above both tabs, the desktop app and
linked clients offer **New chat**. On a host advertising `newSessionInProject`,
it starts in the open conversation's project. A chat not started yet (the host's
`sessionName.newChat`: no turns, no name of its own, no inherited conversation context) shows a
project button with the project's icon and colour. It opens a switcher when
another project is available, and stays visible but disabled while the empty chat
starts on its first message or a first worktree prompt is in flight. A named empty chat,
such as an Antigravity fork waiting to hand over its conversation, keeps its project. With no available open project, New uses
the picker, or starts directly if there is only one available project in the list.
The picker puts the last-used project first and
orders the rest by their newest chat in the selected list or project previews.
Projects without available history data retain alphabetical order. The filter
matches project names and paths, and Enter from the field starts in the first
available match. Desk clients focus the field on open. Touch clients let the
person tap it to open the keyboard. On capable hosts, every phone New and every
New in another project sends one `selectRepo` with the New intent. The phone
header uses the open chat's project even if the host finishes a late resume elsewhere. When a snapshot names only a worktree checkout, the phone looks up its parent in the chat and project lists.
Older hosts use `newSession` after any necessary `selectRepo`. During a rail New, model, effort, mode, and placeholder
stay visible until the new chat is ready or the transition ends.
On linked views, `pendingNewOpen` hides the transcript, its controls, the
continuation banner and the project prompt. Mode, model and effort changes
wait for New to settle. Incoming rows still render in place.
A refusal before `clearMessages` reveals the previous chat with any new approvals.
A successful open reveals the new chat including notices replayed before binding.
Opening an existing chat hides it too: no start screen follows, and the status
line appears only after 3 seconds. On a touch client it leaves the keyboard closed.
Send waits during resume until the host confirms the requested conversation. Linked ordinary sends carry the displayed session id for history, or `firstPrompt` for an empty chat. The host refuses a mismatched history id or a first prompt addressed to history.
Linked Send waits throughout New, including both steps of an older host's
project switch. If the second step never starts, the watchdog restores the
displayed conversation and its draft before Send is available again.
During New, linked views save edits immediately under the project folder.
When the project picker moves a prompt, the saved text stays with the source
project until the destination folder is known at binding or from the session
name. One storage write moves the draft.
A host advertising `composerDraftSessionBound` answers the view's draft id
with `composerDraftSession` once the chat is bound. With both capabilities, VS Code and desktop keep one Enter or Send
click on `localOpening` for New or resume. The draft stays editable and permission
changes wait until the chat opens. Once the composer, rendered session and active
chat agree and startup has finished, `finishOpeningSend` posts pending model and
effort picks. It runs the normal Send checks once if the agent, mode, model and
effort shown at Enter still match, along with the draft and visible attachments
including the editor selection. The host returns a local send addressed to a
different conversation to that conversation's draft.
Editing the draft or attachments, Escape, navigation, failure or timeout cancels
the send. Only draft text survives a reload. With `queueSubmit`, Remote Queue and Steer name their conversation;
on any host they wait for a rail open to finish. The linked composer also holds its displayed effort during
identity restore. The project controls in an empty composer stay visible and disabled while a
worktree first prompt is in flight. Narrow touch layouts combine them in the Project sheet. The draft reply releases Send even if the
rail is still waiting for the catalog. DeepSeek can finish the rail transition on the
correlated reply once the view has its identity, since its first catalog row
arrives after the first prompt. A refusal, lost or replaced host link, or
watchdog ends either wait. The 60 s New watchdog re-arms while a host that
advertises `composerDraftSessionBound` holds the startup lock (`busyLocked`),
up to ten minutes from the click. When a New ends without binding, the renderer
puts the typed text back after any saved draft in the displayed conversation.
Text typed during a resume stays with the conversation it was typed for. During
resume an empty composer still offers Stop while the previous conversation is running.
The picker also exposes the host's advertised Add project options, including the
native folder picker in the desktop app. The desktop's New adds the folder and
opens a chat there. The desktop's Add project adds and selects the folder, and
opens a chat for the first project. Linked clients use the existing create and clone requests,
which open the added project for the requesting tab. A later conversation or
project selection supersedes that pending open. VS Code offers New in the
chat header and on project rows. Projects shows Pinned, the project tree
and the archive. Pins also remain reachable under their own project.
Recent displays the host's ordered `recentSessions` rows, lifts eligible pins
above them, and shows each id once. On desktop and linked clients, the header
Search button opens a shared field for both tabs. Projects filters its local
tree. Recent searches the host's full in-horizon catalog by the displayed chat
title or project label. The client debounces `searchRecentSessions` when the
host advertises `capabilities.recentSessionSearch`. It accepts only the current
request's `recentSessionSearch` reply, which carries every match in one message
because each remote message is authorized as it leaves the host, and uses the ordinary Recent renderer
in newest-first order. Older hosts filter the received rows locally.
The rail sends `railInteraction` for conversation opening and New actions,
including New picker selections and split destinations. The separate signal
records the click even when the browser shell handles the project switch or
opens a pane. The chat rails wait for `railInteractionTelemetry`; the VS Code
Projects webview ships with its host. The host derives the rail surface and
device at ingress and forwards only the view, action and Recent filter bit
alongside the install and device metadata.
`buildRecentSessions` gathers chats from
authorized folders via the Grok indexes and row cache shared with Projects,
the adapter history caches and the live pool. The background scan reads catalog
directories and activity timestamps asynchronously and yields while ranking
entries. While a rail has a viewer, Recent polls every 45 seconds for
terminal chats, plus the time needed to list the provider's history. After a
listing the background leaves that provider alone for 20 times as long as it
took, at most 10 minutes. The per-window `afterForegroundChat` queue serves
scheduled adapter listings, startup version and model checks, skill and GitHub
refreshes, and automatic CLI updates. It waits up to three seconds for a first
chat to start. While a focused chat, active editor or linked chat opens, the
next job waits for it to finish or fail, for at most 30 seconds from when the
job was queued: a start can itself wait for a person. Background jobs run one
at a time. A job that takes over 30 seconds, such as a download, continues
beside the next one.
The wait does not count toward the next history refresh interval.

Opening **Chats in this project** or searching releases pending listings immediately. Automatic
project previews leave the wait intact. The optional `historyPending` flag on
`sessions` and `recentSessions` keeps an empty list loading during the first
listings. Provider state and cached models appear immediately. Opening the
picker with a default placeholder asks for missing catalogs through
`refreshProviders.missingModels`. Settings keeps its explicit version, credential
and connector requests. A Recent-only listing reuses an existing
connection or closes its own when the listing ends. On desktop, when no
dedicated Codex history connection exists, `listAdapterHistory` borrows the
focused Codex chat's connection if it is ready and uses the same CLI.
A listing for a Codex chat that is still starting waits for that start instead
of opening a second Codex process.
The chat retains ownership.
Codex returns a global catalog, filtered locally by authorized folder.
Desktop background refreshes resolve the Git roots for
worktree authorization with asynchronous filesystem reads and reuse the Grok
index when adapter changes refresh Projects. List refreshes
reuse the ranked rows and merge live sends immediately,
including while an initial scan or a refresh is pending. It returns up to 50 chats within
the 30-day history horizon, newest first. It excludes marked automated runs and
routines before applying the cap. In-horizon human pins can appear above the
feed even when they fall beyond its cap. Search uses the existing snapshot and
live activity, yields between slices, and reads automation markers only for
matching candidates. The background refresh retains Codex rollout paths to
support those reads. A row's `cwd` targets its checkout, while an authorized
`projectCwd` resolves the mark and label via `repos`. The remote transform
strips the worktree tooltip metadata and preserves the branch marker and
authorized project identity. Older frames work without the optional project
identity and pin eligibility fields. A pin without an eligibility field is
lifted only if the host also sent its id in Recent.
`recentRailGroups` keeps eligible pins first, then one list by `updatedAt`,
newest first, in both rail renderers. **Pinned** and **Recent chats** have
headings only when both groups have rows. Recent row labels show elapsed minutes or
hours under 24 hours and count local calendar days for older dates. Search
results use the same two groups.
Which
section a project sits in — Projects or Archived — is **derived in the client**, never a
stored section: `setRepoArchived` records one timestamped choice per repo in
`grok.repoArchives`, reported back on every catalog row as `archived`/`archivedAt`, and a
project counts as archived when that choice outranks its newest conversation or when
nothing has happened in it for thirty days. Activity newer than the choice simply
overrides it, which is what makes "work in an archived project and it returns" need no
bookkeeping. The age rule runs only on conversations the client actually holds — the
catalog's `updatedAt` is the session *directory's* mtime, which does not move when an
existing conversation continues, so trusting it against an older host would archive a
project in daily use. VS Code, desktop, and cloud hosts all advertise archive support
through those row fields. Archived projects remain in the catalog and use the same
trusted cwd set locally and remotely: sessions, pins, images, files, and routines stay
reachable. `normalizeArchiveChoices` retires superseded choices only when publishing
the catalog; it has no authorization role. Hide closes a folder at the local desk and
is withheld on cloud. Ordering and the VS Code repo picker ignore archive choices.

Selection and conversation ownership are **per remote browser tab**.
`RemoteClientState` maps the current opaque relay `clientId` to its normalized cwd and
active remote `Session`, while a high-entropy logical-tab token in `sessionStorage`
survives replacement relay connections. Presenting the same token atomically transfers
the mapping and marks the old socket stale; a different token cannot take it. Selecting
in tab A targets only A with a cwd-specific
snapshot; tab B can select the same cwd while retaining a different process, transcript,
session-list `activeId`, mode/chips/queue state, and voice stream. Repo history/dot
metadata can still refresh all clients viewing that cwd, but session output never fans
out by cwd. The local VS Code webview remains bound to its workspace, and every
live session created or adopted by its dashboard stays locally owned even while
backgrounded. A departed remote client's live session normally becomes ownerless and can
be reclaimed by either surface. During startup, priming or host-owned queued work keeps
the logical-tab binding across a pre-handshake `client-left`, so the same-token replacement
inherits the session and its queued prompt.

The browser's desktop layout can place several remote chats beside one Projects
rail. Each added chat is a same-origin frame running the regular browser client
with its own socket and a pane-scoped logical tab token, transcript cache and
outbox. The relay page routes Projects opens to the last-used chat or focuses a
chat that already owns the conversation. The browser tab stores pane order,
grid sizes and drafts in session storage. Closing the primary chat claims the
first added chat's conversation through the existing `resumeSession` action
and releases the added socket after the host confirms the move. Below 900 px
only the primary chat is visible and the hidden panes withdraw presence.
Browser split panes retain the full session header. The compact touch header
puts New chat, **Chats in this project** and Rename under the anchored chat menu. **Chats in this project** and project color and icon choices open full pages. The shared renderer reports each of these layers and the composer Project sheet through `afkpilotLayers` so the browser Back entry follows the visible layer count. A question counts as a layer too, and Back answers it with Cancel.

Fresh full-device tabs can open the host's latest chat from its suggestion. With no available suggestion, a fresh tab chooses the current authorized workspace or another open folder. Reconnecting tabs revalidate restored selections and sessions before
starting a provider; a closed selection is replaced with an open folder, or left
unbound when none remain. An explicit `resumeSession.cwd` is validated as a destination
and may move the tab out of a stale selection. Rejected resumes include `resumeFailed`
so the browser can finish its loading transition. A fresh tab whose suggested
conversation cannot be reopened says so when it shows the current binding.
Send and cancel require an authorized existing binding.

`maybeFlushQueuedSends` delivers admitted entries and local messages together
when the conversation is ready. Legacy entries wait separately for a connected
browser. The host offers those with `submitQueuedSend` and the browser echoes
the text and ID on the ordinary `send` path. Reconnect snapshots reuse that
claim. `beginQueuedSendCommit` claims the selected entries and
`finishQueuedSendCommit` removes just those entries before `session/prompt`.

Stop, a failed turn or an agent exit cancels automatic delivery of the pending
block. The ordinary queue belongs to the conversation. Its text, attachments
and snapshot ID stay in memory while switching conversations. The host can
lose this queue when it closes or the person deletes the conversation.

Destructive history actions follow the same ownership boundary. For Grok, Codex
and Claude, the desk or a full-control linked tab can delete the conversation it is showing, including a conversation
shared by the two. A conversation held only by another view is protected, and
Clear all preserves all held conversations. When a unified Grok conversation
is replying, Delete stops its writer, closes an editor chat or desktop split pane
showing it, and moves the main view and linked tabs showing it to fresh sessions
before the CLI delete finishes. A failed delete leaves the stopped
conversation in history and reports the failure once to the requester.
Cold opens and in-place restarts reserve the session ID before ACP can clear
and later repopulate `Session.activeSessionId`. Local and remote opens, tagged
messages, Delete and Clear all consult that reservation. Each reservation
admits one start and cannot expire while the bound session is starting.
A same-token replacement joins the reservation's
in-flight operation, keeps the pending id authoritative in snapshots, and receives
completion through whichever relay client currently owns the bound `Session`. A user's
click from any other view (a desk click, or a tab's explicit claim) waits for the
in-flight load and then takes the reservation itself (`reserveBehindInFlightLoad`), so
it lands on the live conversation instead of being refused, and two cold loads of one
id never run at once; a newer click supersedes a waiting one, and a reconnect restore
(no claim) is still refused. Hosts acknowledge every local open with
`sessionOpening` (`queued` while waiting, `failed` when it ends elsewhere), which is
what lets both rails keep the clicked row highlighted past their give-up timers.
Ownerless live pool members and unreserved cold history remain deletable.

Loading a conversation renders only its most recent turns and keeps the earlier
prefix unrendered, so a long history opens immediately instead of building every
turn up front; scrolling to the top hydrates the next chunk in place, with plan
and permission cards partitioned to the chunk that owns their turn. Remote
clients never reach that path - `bracketRemoteSnapshot` already caps a remote
snapshot at up to the last ten user messages, with current live delegation cards carried across the cut, so there is no prefix to page through.

Relay IDs change after a network reconnect, so `media/chat.js` persists both the logical
tab token and `{repoCwd, id, cwd}` in device-scoped `sessionStorage`. Its `ready` binds
the fresh relay id before re-posting `selectRepo` + `resumeSession`; the host immediately
replaces the relay's provisional pre-token snapshot with the inherited tab state.
The browser holds foreign transcript frames and outbound sends until the host confirms the binding. The renderer applies the confirmed snapshot and restores its scroll position together. The snapshot includes the last provider usage reading. The host requests one on connect when supported and no reading is available. Model catalog updates for the same conversation preserve the reading. A failed standalone restore requests the host's current conversation and returns the held text to the composer. A split pane that cannot restore closes and keeps its draft. When another tab took the conversation, the tab or pane shows the moved card instead.

A waiting first message is also tied to the selected agent. A held picker choice can be replayed into its original chat. After a switch to another agent, the linked page waits for the new `session` and the startup unlock, then sends once on the selected agent. A refusal or a different confirmed agent puts the prompt back in the composer. The page uses the existing folder and blank-chat match when the host omits the agent.

Question cards keep unsent picks and Other text in the renderer's memory until the person answers or skips, or an answer is accepted elsewhere. A question that closed by itself keeps unsent text until it is moved to the composer. The host mints an optional `questionKey` for each live request and retains it in the replay buffer. This distinguishes repeated adapter request numbers, even within one conversation. Older hosts use the available turn and tool-call identities.
Same-token handoff therefore works even when replacement `ready` precedes the old
`client-left`. An explicit `resumeSession.claim` transfers an existing remote-owned conversation
and can co-attach to the desk-visible session; a non-claim resume of another tab’s
conversation is refused instead of starting a colliding process; a missing session or unavailable repository produces a
targeted error and never silently starts blank. New, Resume, and Select-repo transitions
are serialized in arrival order per tab, while Resume additionally serializes by Grok
session id. A send waiting behind a transition is dispatched through the logical-tab token,
which resolves the current relay id only after the wait; non-`ready` state access never
implicitly recreates a departed client at the workspace cwd. Turn and mid-turn control
messages remain unlocked. `client-left` for a superseded socket cannot release the
replacement's mapping.

The host (`postSessionsList` in [src/sidebar.ts](../src/sidebar.ts)) orders everything
cheaply with `indexSessions`, then drives an **mtime-keyed read cache** so a re-open /
load-more / search only re-reads entries whose `summary.json` actually changed —
steady-state opens cost ~zero reads. **Search is server-side and complete**: a query
warms the whole catalog once (cache-backed) and filters by display name across *all*
sessions, not just the loaded page. One wrinkle the disk scan can't cover on its own:
a *brand-new* session has no `summary.json` yet, so opening history the instant a
session goes live would drop the active row until grok flushes the file. The host fixes
that by synthesizing a top-pinned row from in-memory state for any live pool session not
yet on disk **and scoped to the requested repo's cwds** (first, unfiltered page only —
those ids can't appear on a later page) — a still-focused session from a *different*
repo must not leak into the list being built for the one just selected, or it masquerades
as that repo's newest/active row and the remote auto-open shim mistakes it for an
already-open match instead of resuming or starting the right session. The
webview appends pages on scroll-near-bottom and automatically advances empty or
underfilled pages until overflow/exhaustion (de-duped by id, one request per
boundary, repeated-cursor guard). A visible Load more button backs up the
automatic path, and the empty-state label is withheld while `hasMore` is true.
The search box remains debounced. An opt-in
perf simulation ([test/sessions.perf.ts](../test/sessions.perf.ts) via
`npm run test:perf`, kept out of `npm test`/CI) asserts the op counts at N=5000: first
open drops reads 5000→100 (~98%), steady-state re-open is 0 reads, search warms once
then 0. **Clear all** remains the relief valve for an overgrown store; pagination is
the steady-state fix.

## Design choices worth knowing

- **Pure modules split for testability.** Everything tagged "(pure)" above has no
  `vscode` import, no process spawn, no network — it runs under Vitest in a plain
  Node process. That's *why* the bulk of protocol behavior can be regression-
  tested without launching VS Code or the `grok` binary. See
  [TESTS.md](../TESTS.md).
- **Auto accept (YOLO) uses host and provider state.** `setMode` updates
  `autoApprove` and, when the CLI has a mode command, sends that RPC without
  restarting. Incoming permissions choose `allow_always`, falling back to
  `allow_once`, except while planning or reviewing a plan. Muse uses native MSP
  approval modes: Allow all, Prompt unmatched and On request.
  Refused switches leave the effective mode and saved preferences unchanged.
  Native Allow all leaves any pending approval card for an explicit answer.
  Muse does not pass Allow all down to a subagent or workflow child, so while
  Muse confirms it the adapter answers a child's approval (`subagentOrigin`)
  with Muse's own once-allow, except protected writes, judge escalations,
  unknown subject kinds and approvals that offer no once-allow (#221).
  `sessionModeMessage` includes On request's disabled reason in live messages
  and reconnect snapshots when a desktop process started without a sandbox.
  `museSandboxUnavailable` supplies one launch restriction for cloud and Windows:
  both omit On request and disable Muse's sandbox/network flags in all modes.
  Cloud refuses existing On request histories before attaching; Windows repairs
  them to Prompt unmatched before pending approvals or turns and explains once.
  Windows hides the sandbox and network controls and keeps the host-local trust setting.
  See [Muse modes](../research/muse-modes.md).
- **Cross-platform shell selection.** `terminal-manager.ts` picks the host shell
  for the agent's `terminal/*` commands via `resolveTerminalShell`: on Windows it
  runs them under PowerShell (`pwsh.exe`→`powershell.exe`→cmd.exe) to match the
  standalone grok CLI (#46 — cmd couldn't run the user's PowerShell profile
  functions or pipelines); on POSIX it uses `$SHELL` (typically `/bin/zsh` on
  macOS) instead of `/bin/sh`, peels grok's `/bin/bash -lc` wrapper, and spawns
  `[host, '-c', script]` so the host cannot exec that wrapper (issue #140). It
  also sets **`GROK_SHELL`** in grok's spawn env (the pure `grokShellEnvValue`)
  to match that shell **on Windows**, so the agent writes the correct dialect
  instead of guessing from its own host detection (§2.9). On POSIX it is never
  set: upstream builds the model-facing `Shell:` from `$SHELL` on Unix and reads
  `GROK_SHELL` there as a path to a shell binary, so running the shell `$SHELL`
  names is itself the alignment. `$SHELL` must also be in the POSIX-grammar
  allowlist and be a regular executable file, since the script now reaches it as
  an explicit `-c` argument. `cli-locator.ts` prefers
  `HOME`/`USERPROFILE` env over `os.homedir()` so tests can override paths.
- **Reasoning effort can change between turns.** A selection during a reply
  is saved immediately and applied before the next ordinary prompt.
  On Grok, `client.setReasoningEffort` sends `session/set_model`
  with `_meta.reasoningEffort` when the model advertises `supportsReasoningEffort`
  (grok 0.2.101+). The `model_changed` notification confirms the effective effort; a deferred effort choice for the previous model is retired when the model change itself lands (the client's `modelChanged` event). A combined model and effort choice applies only to its intended live model. Only idle changes can fall back to the
  Summarize/Restart flow on older CLIs or when resetting to the model default.
- **Streaming is rAF-coalesced.** Message and thought chunks buffer into a raw
  string and re-render at most once per animation frame. A reply's first words
  show at once; after that it redraws at most about every 100 ms, which saves
  CPU. `flushAgent` draws waiting words at once when the reply ends or anything
  else starts, and cancels the waiting redraw.
- **`available_commands_update` drives slash autocomplete.** No hardcoded command
  list; the CLI tells the extension what's available, so plugin/skill installs
  surface immediately.
- **Model switching is agent-aware.** Models belong to *agent types*
  (`grok-build`/`grok-build-plan` vs. the `cursor` agent that owns the Composer
  models). The CLI binds the agent when the process spawns and locks it after the
  first turn, so a live `session/set_model` only works
  *within* the same agent — a cross-agent switch errors
  `MODEL_SWITCH_INCOMPATIBLE_AGENT`. So `switchModel` tries the live switch and,
  on that specific error (`isIncompatibleAgentError` in
  [src/acp-dispatch.ts](../src/acp-dispatch.ts)), persists the pick to
  `grok.defaultModel` and restarts — `newSession` re-applies the model before the
  first turn, while the agent is still rebindable. No history → transparent
  restart; with history → a Summarize / Just-Restart choice. (An **effort** change,
  by contrast, no longer restarts on recent CLIs — see the live-effort bullet
  below.) A restart on an empty session (no real conversation — common when
  you flip models/effort right after opening) takes the no-prompt path **and**
  discards the abandoned grok session dir afterward, so repeated switches don't pile
  up identical empty sessions in history; the pure `carrySessionName` moves any user
  rename onto the fresh session so the chosen name survives. The same cleanup runs on
  the effort-change empty-session branch, guarded so a dead client on a session *with*
  history keeps its history.
- **Empty-session cleanup is capability-scoped (#24).** Beyond the model/effort restart
  case above, when you leave an unprotected empty (`hasHistory === false`)
  session — New Chat or switching to another — `parkFocused` deletes its on-disk
  dir, for providers with deletion support. Muse history is retained; draft-bearing and `needsProvider` sessions are protected. That departure is also
  what made **opening** a conversation slow: the deletion was announced by rebuilding
  the entire session list — a walk of every catalog in the project, so the cost grew
  with the store — and a fresh ACP adapter process was spawned purely to issue one
  `session/delete`. Both are gone. The removal goes out as a targeted `sessionRemoved`
  frame (`{id, cwd}`), delivered locally and to every remote tab (`message-cwd`
  authorization, because a tab holds pins and previews for projects it is not
  viewing), and the delete reuses the client already attached to the session being
  abandoned. The client prunes that row from its list, pins, rail selection and every
  project preview it holds, adjusting paging only for a row it had actually loaded.
  The skew to respect is therefore the **release order**: a host that sends the frame
  to a client vendored before it leaves the abandoned row on screen until the next
  list, so the relay carrying the client is promoted before the extension that sends
  it. `sweepEmptySessions`
  covers what parking cannot reach — a window closed without a prompt, a host that
  crashed — and runs on activation and after every new/opened session, in that
  session's repo. Each candidate is confirmed by reading `chat_history.jsonl`
  (`isEmptySession`): swept on **zero real user queries** in a history that
  `historyIsIntelligible` could actually parse — an unparseable file is not an empty
  conversation, and that interlock is what keeps a CLI format change from making
  every session look sweepable. Covers both today's sessions and the legacy
  primer-only ones. Live, being-loaded, renamed, pinned, worktree-bound and subagent
  sessions are excluded, as is anything newer than `SWEEP_MIN_AGE_MS` (30 min) —
  parking owns the recent ones, and another VS Code window's live sessions are
  invisible to this process. Detection is
  content-based and agent-agnostic — `extractUserQueries` counts both
  `<user_query>`-wrapped prompts and the unwrapped ones grok/composer sends for slash
  commands — so it's safe for the `grok-build` and `cursor` (composer) agents alike.
- **Grok image and video generation return file paths.** `/imagine` and
  `/imagine-video` write a file into the session dir and report its *path* as
  JSON-in-text on the completed tool result. The host parses the path, classifies
  image-vs-video by extension, and serves it to the webview via `asWebviewUri`
  (streamed from disk) so even a multi-MB video renders. A host-local
  `showInFolder` action replaces the open action for BOTH generated images and
  videos on a host that advertises the capability (the desktop app, whose media
  handler it owns), and reuses the same path authorization as `openFile`. An
  editor host keeps `openFile` — a tab is somewhere new to put the file, whereas
  the desktop already plays clips inline and enlarges images in place. See
  [research/image-generation.md](../research/image-generation.md).
  Codex image generation is detected only for a Codex-provider `kind:"other"`
  tool titled `Image generation`; its completed captured shape maps to
  `<codexHome>/generated_images/<sessionId>/<toolCallId>.png`. Both adapter ids
  must be UUID-shaped (`exec-UUID` for the tool), and the resolved plus canonical
  file path must remain under `generated_images`; failure is log-only and cannot
  reach the file-read/data-URI fallback. That trusted root feeds the same
  `postGeneratedMedia` path on VS Code, desktop, and remote, with
  the same inline rendering and surface-specific hover actions. Provider scoping
  ensures a Grok tool whose user-derived title contains the phrase is not media.
- **Tool images stay with their step.** `emitToolMedia` marks ordinary ACP image
  results with their `toolCallId`. The generation call IDs keep their standalone
  previews, including when a generation result arrives as an ACP image block.
  Images within an agent message use that same standalone preview. The shared
  renderer attaches marked images to the matching step across live updates and
  replay. The strip reserves each tile's size before the image loads. The viewer
  moves through the strip from its arrow buttons or the keyboard. In VS Code,
  path-backed thumbnails open in an editor tab. Remote inlining carries the
  tool ID and existing full-image handle through its file-size limit.
- **Streaming and transcript layout.** The desktop fade wrapper and the messages
  scrollport both have a zero flex basis. This keeps the scrolling width stable
  when the last reply grows, including above a long transcript of tools and
  restored turns. A file-panel drag sets `desk-ft-resizing` on the body so
  changing a reply does not invalidate a universal cursor rule. Mounted
  messages keep their natural size and remain available to find and selection.
  `flushAgent` reparses the accumulated Markdown once per scheduled paint.
  `renderReplyMarkdown` keeps equal leading nodes and extends matching text
  in place. A closing delimiter can change earlier formatting, so the first
  changed node and everything after it come from the new parse. Continued
  text leaves the working row alone when it already follows the active bubble.
  The moving highlight stays on the opening and thinking indicators.
- **Local rendering libraries.** In VS Code and desktop, `getHtml` supplies
  the two bundled URLs on the `chat.js` script. The first formula or diagram
  loads its own renderer with that script's nonce. Source remains readable
  during loading and on failure. The phone page still provides both globals
  before `chat.js` and needs no loader configuration.
- **Math renders via vendored MathJax (SVG), extracted before HTML-escaping.** Grok
  answers with TeX (inline `\(…\)`, display `\[…\]`, `\begin{pmatrix}` matrices).
  The pure `splitMath` pulls math spans out *before* the markdown pass escapes
  HTML — so backslashes and braces survive into placeholders, mirroring the
  code-block/table extraction — and `renderMath` in `chat.js` renders each span
  with [MathJax](https://www.mathjax.org) (`media/mathjax/tex-svg-full.js`, a
  self-contained ~2.3 MB IIFE, no network) via `MathJax.tex2svg` (synchronous once
  startup resolves; raw-TeX fallback + an `upgradeMathInDom` pass until then).
  `enableAssistiveMml:false` stops a hidden MathML copy from rendering as a visible
  duplicate, and we supply `mjx-container[display="true"]{display:block}` ourselves
  since manual `tex2svg` skips MathJax's injected stylesheet. Single `$…$` is
  deliberately not a delimiter — it false-matches prose currency. *(v1.4.7 replaced
  KaTeX with MathJax, mainly so every equation is an exportable self-contained SVG.)*
- **Display math + Mermaid diagrams export to PNG/SVG.** Both end up as a
  self-contained `<svg>` in an export host (`.math-export` / `.mermaid-block`)
  carrying the source. A hover overlay (delegated `.expr-btn` handler, mirroring the
  generated-image `buildMediaActions`) offers Copy (the source), Download, and Open.
  Download quick-picks a **PNG** (canvas-rasterized with the VS Code theme
  background — WYSIWYG) or a **transparent SVG** for a dark/light background (math
  recolors `currentColor`; mermaid re-renders per theme via a `%%{init}%%`
  directive). The host (`sidebar.ts exportExpr`) runs the quick-pick + save dialog;
  Open writes the PNG to `globalStorageUri/exports/` and previews it.
- **Mermaid renders async, as a post-pass over the inserted DOM.** Grok answers
  with ` ```mermaid ` fences (flowcharts, sequence/state diagrams, git graphs, …).
  Unlike the synchronous math render, `mermaid.render` is async and needs
  the live DOM (it measures text to lay out nodes), so `renderMarkdown` only turns
  the fence into a `.mermaid-block` placeholder (carrying the source as a readable
  fallback code block) and `renderMermaidIn` in `chat.js` swaps in the SVG
  afterward via vendored [Mermaid](https://mermaid.js.org) (`media/mermaid/`, a
  self-contained ~3.3 MB IIFE, no network). Streaming can recreate the placeholder
  when a reply changes. `mermaidSvgCache` re-applies a rendered SVG synchronously on a
  cache hit, and `mermaidInFlight` stops a diagram being laid out repeatedly before
  its first render resolves. Themed to VS Code dark/light; `securityLevel:"strict"`;
  malformed/half-streamed diagrams keep the readable source. No CSP change (the lib
  has no `eval`/`new Function`; its inline styles are covered by `style-src`).
- **Fenced code in replies.** `renderReplyMarkdown` uses the file preview highlighter
  and reuses closed code blocks across streaming repaints. Recognized languages
  get a label. The clipboard receives the source inside ordinary fences, including
  its whitespace. Find treats colored code as one text span and maps match
  offsets back to the token nodes for navigation.
- **RTL content renders per-block, the chrome never mirrors.** `applyAutoDir`
  (chat.js) stamps `dir="auto"` on every block element `renderMarkdown` emits
  (ul/ol/li, h1–h3, td/th) after each `innerHTML` render site; loose paragraph
  text — which `renderMarkdown` emits bare with `<br>` breaks, never `<p>` — is
  covered by `unicode-bidi: plaintext` on the prose containers in chat.css
  (`.msg .body`, `.thinking-body`, `.plan-body`, `.subagent-result`,
  `.queued-text`), so each line takes its direction from its first strong
  character. Code is pinned LTR (`.code-block pre` + inline `code`:
  `direction: ltr; unicode-bidi: isolate`), list indent uses
  `padding-inline-start`, table cells `text-align: start`. The composer textarea
  and its `#input-highlight` send-phrase mirror are both `dir="auto"` with
  matching `plaintext` so the overlay stays byte-aligned per line.

## Subsystem notes

Largely the same files as § Module map above, answering a different question.
The Module map says **what a file is** in one line; this says **what is easy to
get wrong about it** — the constraint, the ordering hazard, the reason the
obvious change is unsafe. Measured 2026-08-22: of the files in both, only one
row said the same thing twice (dropped); 27 carry genuinely different content,
which is why both sections exist rather than one.

It came from `CLAUDE.md`, where 60,000 characters of it were being loaded on
every turn.

| Subject | What is easy to get wrong |
|---|---|
| GitHub star prompt (`src/star-prompt.ts`, `scheduleStarPrompt` in `src/sidebar.ts`, `renderStarPrompt` in `media/chat.js`) | Asked again 30 days after each ask until the person chooses Star or Open GitHub (`STAR_PROMPT_REPEAT_MS`); Not now, or no answer, waits for the next one. The host needs messages sent in five conversations (counted from `sentAt`, routines excluded) and waits 30 seconds after a successful reply in the conversation on screen in the VS Code sidebar or the desktop app's main chat (not an editor tab or an added desktop chat), with that window focused and nothing waiting on the person; the renderer also needs an empty draft and no update notice, dialog or open approval, and draws the card at the top of the composer. A new turn or a request in that conversation calls off an offer not made yet. Once the card is up, only its own buttons take it down, so it survives other replies and a change of conversation, and CSS hides it while an approval, question or plan waits. `StarPromptRecord` writes `askedAt` to `~/.grok/client-state/star-prompt.json` right before the card is shown, creating the file exclusively on the first ask, in the person's own home rather than a workspace's; Star or Open GitHub adds `done`, and an unusable file means no card. Both message types are local-only. `starAfkPilotRepo` runs `gh` only for the button that names the account, once `gh` still answers with that account; another account, no sign-in, a token from the environment or a failed call opens the repository in the browser instead |
| Remote repo/session switching (`src/sidebar.ts`, `media/chat.js`) | `selectRemoteRepo` selects the newest session in the chosen repo or starts a new one; `remoteSessionFor` reserves desk adoption for session-less arrivals in the same repo. Host-wide fan-out (voice-config refresh, session list, dots, repo catalog) reads `cwdIfPresent` and skips a tab with no project; `cwd()` stays the request-path accessor. `historyReplay` renders `Loading conversation` and locks the browser repo switcher until replay settles |
| `src/host.ts` | Portable effectful host surface (`Host`) + value types (`Uri`, `HostWebview`, `HostContext`, disposables, editor/workspace watchers). **Does not import `vscode`**; a non-VS-Code host implements this. Paths are absolute strings; `Uri` is only for non-file schemes (diff preview) and command-arg round-trips |
| `src/vscode-host.ts` | VS Code implementation of `Host` (`createVsCodeHost`), the extension context adapter, and wrappers for native webviews and panels. It maps Host methods onto the VS Code API. |
| `src/sidebar.ts` | Session/UI controller (`GrokSidebar`) — message routing, fs handlers, native diff editor opening (whole-file expansion delegated to `diff-view.ts`), `logout`, generated-media inlining (`postGeneratedMedia`), and the active-editor context chip (`refreshImplicitChip` mirrors the open file and any unprotected selection range, applies `grok.includeActiveFileByDefault` live). **Does not import `vscode`**; constructed with an injected `Host` + `HostContext` (extension entry wires the VS Code adapters). **Eye-off on that chip is a standing preference, not a per-file one** (#67): the chip is rebuilt on every file switch, so the choice is persisted to `IMPLICIT_CHIP_HIDDEN_KEY` in globalState on `toggleChip` and re-seeded by the pure `implicitChipStartsHidden(prev, remembered)` in `chips.ts` — the live chip wins when one exists (globalState writes are fire-and-forget), the store seeds a fresh webview/restart. Without it, dismissing the context was futile: the next file switch silently re-enabled it. Every attach flow (Add Selection to Grok, Add to Grok chat, @-mention, the `+` picker, image paste) routes through `revealAndFocusComposer` → the `focusInput` host message, landing the caret in the composer so the user can type immediately (#43); `insertActiveMention` degrades a Command-Palette Add to Grok chat with no active editor into the file picker instead of a silent no-op |
| `src/diff-view.ts` | Pure native-diff reconstruction (#66) — `expandDiffToWholeFile` combines Grok's region-only diff block with the current disk file, using `_meta.details[]` site lines / the pre-write echo line and explicit `replace_all` semantics to avoid phantom matches; `firstChangedLine` positions the editor on the first hunk; `MAX_DIFF_EXPAND_BYTES` bounds memory. Unreadable, stale, or oversized files fall back to the region-only diff |
| `src/acp.ts` | Provider-neutral ACP client — spawns the selected backend, manages session lifecycle, and emits the extension's established events (incl. `mediaContent` from `emitToolMedia`). `acpClientCapabilities(provider, grokVersion, versionVerified)` picks the advertised `initialize` shape: withhold `readTextFile` only for a live-verified grok >= 1.0.4 (image-aware `read_file`, #79; measured on 1.0.4, no upper cap — `research/image-read-capability-probe.cjs` re-establishes evidence on a new major); 0.2.x, 1.0.0–1.0.3, Codex, an unknown version, and a cache/unverified banner keep the delegated handshake. `getSessionInfo()` is Grok-only `_x.ai/session/info`: a control-plane meter whose -32601 result becomes `"unsupported"`; it never sends a prompt. Every response writer returns `writeLine`'s accepted/failed boolean; callers commit irreversible UI/session state only after a definite accepted write, while accepted-but-unconfirmed writes are never retried. `interject` (#52) sends the focused backend's own steering method — grok's **unadvertised** `_x.ai/interject`, Codex's, Claude's and Muse's advertised `_session/steering` — and `steerDelivered` decides whether a RESOLVED response actually delivered it. `forkSession` (#48), `submitFeedback` (#114), and the worktree RPCs (`createWorktree`/`listWorktrees`/`applyWorktree`/`removeWorktree`, P2-8) use the unadvertised Grok routes `_x.ai/session/fork` / `_x.ai/feedback` / `_x.ai/git/worktree/*`. Claude, Codex and Muse use advertised `session/fork`. These calls and steering return `"unsupported"` (never throw) on -32601 so an older CLI degrades instead of erroring. `submitFeedback` also treats a disabled-feedback internal_error as `"unsupported"`. `PromptResultMeta`/`PromptUsage` are **re-exported** from `acp-dispatch`, not redeclared — the duplicate silently dropped fields added on one side |
| `src/acp-backend.ts` / `src/grok-backend.ts` / `src/codex-backend.ts` / `src/claude-backend.ts` / `src/muse-backend.ts` / `adapters/muse/` | Provider seam + implementations. Muse translates MSP through the official SDK; its capability limits are listed under The thin-client boundary. Grok is identity behavior. Codex and Claude spawn the pinned `@agentclientprotocol/*-acp` entries under Node with `ELECTRON_RUN_AS_NODE=1` and the user's own CLI (`CODEX_PATH` / `CLAUDE_CODE_EXECUTABLE`). Codex `codexEffectiveModeId` is Plan when collaboration is Plan, otherwise the permission `mode`. Codex MCP tool_calls arrive titled `mcp.<server>.<tool>` with `kind:"execute"`; `normalizeCodexUpdate` remaps that kind to `"other"` so the row shows the title (#115). For Claude chats, `ClaudeBackend.spawn` defaults `CLAUDE_CODE_ARTIFACT` to `1` only when neither that variable nor `CLAUDE_CODE_DISABLE_ARTIFACT` is set. The usage reader keeps the original environment. `AcpClient.start` marks private helpers with `headlessHelper` so their process always disables artifacts, even with an inherited opt-in. Claude's package has no CJS main — resolve `package.json` then `bin`. Claude lists sessions over ACP `session/list` `{ cwd }`, maps `configOptions` into the host picker, and leaves Plan enforcement in the adapter (`usesClientPlanGate: false`). Authentication happens entirely inside Anthropic's CLI (subscription or Console, depending on how the user signs in); this host never implements, proxies, holds, or forwards Claude credentials. Omitting `--hide-claude-auth` is deliberate — the flag would reject subscription accounts that already work in official Claude Code. See `research/claude-acp.md` |
| `src/codex-model-cache.ts` | Short-lived Codex connect warm-up: creates an adapter session in a temporary scratch cwd, caches its advertised models, deletes the throwaway conversation through ACP, disposes the adapter, and removes the scratch directory; every failure is log-only |
| `src/provider-ui.ts` | Pure provider presentation/state helpers — deterministic Grok-first ordering, connected-provider model aggregation (empty `modelId` is the default-model sentinel), repository path-key normalization through `normalizeWorkspaceFsPath`, adapter history shaping (`adapterActivityAt`: Codex, Claude and Muse pin to the host-observed `activeAt` — first-seen listing time as a baseline, send and turn end advance it; work outside this extension does not promote the row), `adapterEntriesEligibleForClear` so a failed history refresh cannot feed clear-all, and the Grok-page/Codex-high-water recency merge for mixed-provider history. Every final session merge collapses by globally unique session id (never cwd/provider/name), so a live row and an adapter row cannot render twice. A session's provider is immutable and is persisted in `grok.sessionMeta`; missing provider metadata means Grok for existing installs |
| `src/worktree.ts` | Pure worktree helpers (P2-8) — parse create/list/apply/remove/status payloads, path equality, `worktreeDisplayName`, multi-cwd session-index merge (`mergeSessionIndexes`/`collectSessionCwds`); see `research/worktree.md` |
| `src/webview-l10n.ts` | Panel text in the editor's display language (pure): injects the bundle VS Code loaded (`Host.webviewStrings`, from `vscode.l10n.bundle`) as `globalThis.__grokL10n` ahead of the scripts that use it, translates the static HTML `getHtml` writes, and sets `<html lang>`. The browser half is `l10n` / `l10nKey` / `l10nSource` / `l10nHostDialog` at the top of `media/webview-helpers.js`. Keys are the English sentences; `scripts/l10n-extract.cjs` collects them into `l10n/bundle.l10n.json`. Host-written rewind and edit dialogs stay English on the wire (a phone may draw them) and `l10nHostDialog` translates them line by line where they are drawn. Only the VS Code host supplies a bundle |
| `src/rewind.ts` | Pure rewind helpers (P2-9) — parse `_x.ai/rewind/points` + `execute`, selectable targets, confirm/label formatters; see `research/rewind.md` |
| `src/feedback.ts` | Pure thumbs-feedback helpers (#114) — availability (`session/new` `_meta.feedbackEnabled` / advertised `feedback` command **and** `grok.thumbsFeedback`, default off), snake_case `x.ai/feedback` params; wire method is `_x.ai/feedback`. The host does not send `turn_number` (six synthetic User-item sources the buffer cannot reconstruct). See `research/turn-feedback.md` |
| `src/run-progress.ts` | Pure Deep Research / Workflow / Goal progress parsers (P2-10) — `isRunProgressUpdate` / `parseRunProgressUpdate` / `workflowControlCommand`; live `_x.ai/session_notification` and persisted `_x.ai/session/update` both emit `runProgress`, preserving the first replay position by run id. Muse workflow snapshots (including child-state dots) and Claude launch acknowledgements plus AIR async task events normalize onto the same handler through `BackendUpdate.workflowUpdate`; `src/claude-workflows.ts` correlates task/tool-use IDs to the receipt run ID and retains observed phases and labels. These providers have no Pause/Resume controls; the renderer adds Stop when the host supplies a `stopToken`. See `research/subagent-workflow-shapes.md` for provider mappings. `src/workflow-state.ts` reads terminal workflow state for unattended completion repair; see `research/run-progress.md` |
| `src/mcp-tool.ts` | Pure MCP IN/OUT normalizers — `isMcpMachineryRow` / `extractMcpInput` / `extractMcpOutput` / `prepareMcpToolCall`. Providers disagree on every field (`research/mcp-shapes.md`); detection reads provider metadata first, then argument-key heuristics. The host stamps `detailInput` (`null` while args are pending, `{}` for a no-argument call) and emits `commandOutput` joined by `toolCallId` so MCP rows reuse the shell IN/OUT chrome. `extractMcpOutput` renders the complete provider result (Codex text + `structuredContent`, or `error` when non-null; grok `OkayOutput` and sibling `output` variants; Claude a content-block array — non-text as JSON — or a string `rawOutput` shown verbatim; completed update only, never `_meta.claudeCode.toolResponse`). `formatStructured` pretty-prints already-parsed objects only up to `MAX_COMMAND_OUTPUT_CHARS`. grok `search_tool` is stamped `kind:"search"` so it folds into the existing explore group; Codex `mcp__<server>__startup` is dropped for its whole lifecycle, with failed startups writing the server name and forwarded text to the host log. MCP `commandOutput` always states `agentSawCut: false` — the 100K cap is display-only |
| `src/mcp-connectors.ts` | Pure Tier-1 connector catalog (Linear, Notion, Atlassian, Canva, Stripe, Sentry, Cloudflare, Calendly, Airtable, GitHub). GitHub is `auth: "key"` (PAT via mcp-remote `--header Authorization:${AUTH_HEADER}` and `AUTH_HEADER` in its process env. Antigravity and Muse give the proxy a private file via `writeMcpRemoteHeadlessPreload`); the rest are OAuth. Figma omitted: advertises a `registration_endpoint` then answers 403 Forbidden, including with advertised `mcp:connect` scope. `TIER1_CONNECTORS` order is the inject/walk order (`hostMcpServers`); Settings display sort is `sortConnectorsForDisplay` in `media/settings.js`, not this array. Optional `oauthScope` is measured vendor data, not inferred from `scopes_supported` — Stripe is `"mcp"`; the others stay on mcp-remote's default. `mcpRemoteArgs` / `hostMcpServers` append `--static-oauth-client-metadata @<file>` when a path is supplied (port stays positional `args[1]`) and `--header` for key-auth. `summarizeConnectOutput` prefers an `*Error:` line and drops `at …` frames / `file:///` paths. `oauth-incompatible` is the OAuth DCR/client-metadata rejection kind; the same text on a key connector is `key-rejected`. Persist parse (`grok.mcpConnectors`: ids + endpoints + optional `readOnly`, never tokens — keys live in `HostSecrets` via `mcpConnectorSecretKey`; `connected` is that shared record, `keySet` is this host's secret; `hostMcpServersFor` re-reads that host's own secret whenever it refreshSyncs the record, and a missing or unreadable key skips `hostMcpServers` injection without deleting the record — Disconnect is the only removal), the dedup rule (`hostMcpServers` / `reservedConflictsConnector`), and config-path layers (`mcpConfigPaths` / `mcpConfigLayer` / `collectMcpNameLayers` / `collectMcpNameFiles`; Grok's set includes user-level `~/.claude.json` as a CLI compatibility source) so Settings → Connectors can hide project-file servers from the Grok list and Open the declaring user-level file. File-discovered and grok.com-managed names/URLs win so the same server is not sent twice. See `research/mcp-connectors.md` |
| `src/cli-update-plan.ts` | Pure: given a provider, the resolved CLI path and how it was found, decides HOW to update it — npm global, Homebrew, or the vendor's own installer — so the update reinstalls it the way the user installed it rather than switching them to a different mechanism. Returns the command to run, or nothing when the install shape is unrecognised. It also carries the exact `targetVersion` to move to; `selfUpdateArgs` turns that into each vendor's own words, because the plan holds the version and the caller holds the spelling. An absent target means “let the CLI decide”, which is the only honest thing to say about a binary we have no pinned version for. On a cloud machine only, a binary under `~/.local/share/sprite-agents` (`IMAGE_AGENTS_DIR`: newer base images ship the agents there, linked from `~/.local/bin`) is taken over when the CLI was found as `~/.local/bin/codex` or `~/.local/bin/claude`, because no updater replaces those links: Codex reinstalls with npm `--force` into `~/.local`, and after `claude install <v>` the link moves onto the installed version, only if that version is on disk. `GrokSidebar.updateProviderCliOnDemand` is the only caller; it holds `providerCliUpdate` for the duration, which is the mutex every `--version` and credential probe checks before spawning against a binary mid-replace. The Codex comparison point is the highest stable release observed by the host, with `CODEX_MANAGED_VERSION` as the fallback. Claude's is `CLAUDE_PINNED_CLI_VERSION` in `src/claude-backend.ts`, which is the comparison point and the version `claude install` is given (there is no managed installer behind it) — both feed `updateAvailable` in the `providerState` frame, and Settings shows a provider's update row only when that flag is set. |
| `src/mcp-remote-headless.ts` | Runs an MCP connector probe with no browser and no loopback listener, which is what makes a connector sign-in finishable from a phone. Used by Connect to verify a registration end to end before it is written. |
| `src/mcp-connector-oauth.ts` / `src/mcp-connector-auth.ts` | Host-owned DCR and S256 authorization against the resolved relay callback. Registrations live as mode-0600 `<hash>_afkpilot-client.json` files beside their tokens in the measured mcp-remote token store, checked against the current relay callback; code exchange atomically seeds the measured mcp-remote token store. Active registrations add a private temporary `--static-oauth-client-info @file` to Connect and session spawns; legacy registrations retain their existing proxy options. mcp-remote owns refresh. Connect runs a headless MCP probe and disposes its temporary files; ACP owns later files until CLI exit. `bundledMcpRemoteArgs` (`src/mcp-connectors.ts`) supplies the absolute entry point for the app's pinned package. mcp-remote uses the same token store for connection checks and chats. Wire, error handling and migration: `research/mcp-connectors.md`. |
| `src/mcp.ts` / `src/acp.ts` | MCP settings inventory — `_x.ai/mcp/list` is read through a Grok ACP session (`findLiveGrokSession` / `grokSessionForMcpList`: a live pooled Grok client, else a lazily started empty Grok session when the provider is connected and Connectors is opened — never on boot; overlapping callers await one in-flight start (`grokSessionForMcpListInFlight`); empty-session recycling owns teardown), accepting bare arrays, `{servers:[]}`, and Grok 1.0.5's extra `{result:...}` envelope while preferring `session.*` state and preserving per-tool metadata. Parses `scopeName`. Classifies into Settings sections (`mcpIsManaged` / `filterMcpSettingsServers` / `mcpSettingsServersForCwd`) and omits project-file servers and host-injected echoes (`mcpSettingsVisible` requires a user-level config layer for Local): managed → Grok.com connectors (`scopeName` is the team name); user-level config → Local Grok connectors (`configFile` basename, desk-only). Origin tags are gone. The stored inventory (`this.mcpServers`) stays complete for dedup; `refreshMcpServers` stamps `mcpServersCwd` and `mcpSettingsServersForCwd` classifies against that workspace once, storing the global-only view (`mcpServersView`). Project-file rows never enter that view, so a second tab, remote snapshot, or newly focused workspace renders it with no further cwd comparison. `mcpNameCatalogFor` reads Grok config files for the catalog cwd (`mcpConfigPaths` with `provider: "grok"`) because `this.mcpServers` is Grok's inventory — a focused Codex/Claude session must not skip `.mcp.json` / `.grok/config.toml` / user-level `~/.claude.json`. Host-inject reserved identity (`reservedMcpIdentityFor`) still uses `session.provider`. `_x.ai/mcp/servers_updated`, `init_progress`, `mcp_initialized`, and `server_status` update `grokMcpReserved` even before a catalog read (dedup does not wait on `_x.ai/mcp/list`); they merge into the stored inventory only while no catalog is stamped or the notifying session's cwd matches `mcpServersCwd`. `-32601` degrades to an empty catalog. Remotes may view and refresh it (`listMcpServers` inbound view); live posts are device-wide (`mcpServers` in `DEVICE_GLOBAL_REMOTE_TYPES`) because the stored view is global, so a worktree-cwd read still reaches a tab selected on the parent repo. A snapshot uses `mcpServersMessage` (the stored view). `transformHostMsgForRemote` emits `projectMcpServerForRemote` (page fields only — never `command`/`args`/`url`/`tools`/`error`/`tag`/`configFile`; `scopeName` stays on the allowlist) because `mcpServers` is `allowlist`, not `mirror`. Connect/Disconnect are inbound `full`. Keys are write-only; remote OAuth broadcasts workspace-owned `mcpConnectorAuthorization` (`mirror`, project auth `none`) and replays it through `postMcpConnectors` and `buildRemoteSnapshot`. The relay delivers the code automatically; attemptId protects the consent link across reloads; a second Connect is refused rather than replacing it. `requestSessionWithMcp` combines host connectors and AFK messaging at startup and retries explicit connector rejections with messaging alone. DeepSeek's own startup in `AcpClient` instead retries an answered startup error with no servers, which also leaves that chat without AFK messaging. The shared Settings renderer uses the same host state and the existing remote frames |
| `src/acp-dispatch.ts` | Pure protocol helpers — line parsing, update routing, response builders, generated-media extraction (`isMediaGenToolCall`/`extractGeneratedMediaPaths`), context gates (`gateZeroTokenMeta`, `contextUsedFromUpdateEnvelope`), session/info parser + cache TTL (`parseSessionInfoRpcResult`, `parseSessionInfoContext`, `sessionInfoCacheFresh`), live `_x.ai/session_notification` consumers (`contextUsedFromCompactNotification`, `autoCompactStartedNote`, `isSubagentLifecycleUpdate`), adapter occupancy (`adapterContextOccupancy`, `occupancyFromAdapterTurn`, `applyContextOccupancy`), usage accounting, turn-failure triage, and replayed-command restore (`commandOutputForToolCall` / `commandOutputFromLiveTerminal` / `capCommandOutput`). Shell `commandOutput` always states `agentSawCut: true`. `isRateLimitError` keeps limits out of auth recovery; `isAuthErrorText` gates one guarded reload+resend; `isCredentialError` alone opens sign-in; `promptErrorText` keeps entitlement failures in chat. |
| `src/protocol.ts` | **Single source of truth for the host↔webview message contract.** Two discriminated unions — `HostMsg` (host→webview) + `WebviewMsg` (webview→host) — plus exhaustive `Record<Union["type"], true>` maps that compile-time-force the runtime `HOST_MESSAGE_TYPES`/`WEBVIEW_MESSAGE_TYPES` arrays to equal the unions' discriminants. `sidebar.ts` types `post`/`emit`/`Session.buffer` against `HostMsg` (the host→webview half used to be `any` — the "post one shape, handle another" gap around restore/pagination/media); the webview keeps a mirror of the type arrays in `webview-helpers.js` and `test/protocol.test.ts` asserts TS↔JS set-equality + that `chat.js` handles every host type. All type imports are `import type`, so this module carries no runtime deps and the test can load it without vscode. Typing it caught two latent mismatches (`session.currentModelId` can be undefined; `exitPlanRequest.req` carries `planPath`/`planName`) |
| `src/queued-send.ts` | Queued follow-up helpers — `enqueueQueuedSend` / `chipsForQueueSend` / `queuedSendsMessage` (additive `items`, `queued` and a whole-snapshot `queueId`) / `takeQueuedSendsPrefix` / `dequeueQueuedSends` / `queuedFlushText` / `claimQueuedSendDispatch` / `restoreQueuedChips`. The session owns entries with text and chips. Empty text can carry a photo. The session flag `queuedSendPaused` prevents automatic delivery and Steer of a stopped or failed block. Image chips keep the `[Image #N]` stamped at attach — dequeue / prefix-flush / restore never compact them. Old `dequeueSend {index:0}` is the pending block; chip-aware clients use `clearQueuedSends`. The wire keeps `items: string[]` so an old webview still renders text |
| `src/subscription-usage.ts` | Account-capacity normalization and credential-scoped host memory. Only verified Grok, Codex and Claude credentials can share readings. Other processes keep their own. Grok reads `_x.ai/billing` on session start and popover open at most once per minute. Codex reads its bound chat's post-login rollout events. Claude merges each `usage_update._meta["_claude/rateLimit"]` into the SDK's `get_usage` report (short CLI process with no prompt, `persistSession: false`, `settingSources: []`, at most once per five minutes per cache). Muse's adapter calls MSP `usage/read` after a turn and forwards `usage/changed` as `_muse/subscription_usage` with millisecond reset times. Antigravity uses `agy -p /usage` in print mode. No polling. See [subscription usage](../research/subscription-usage.md). |
| `src/session.ts` | Per-session state bag (`Session`) — one per live backend process, with immutable `provider`; the sidebar holds a *pool* of these + one `focused`; `buffer` is typed `HostMsg[]`; `queuedSends` is the host-owned pending-send list (#37) — each entry is `{text, chips}` snapshotted at queue time (`src/queued-send.ts`), flushed as one combined prompt via `buildQueuedPromptWithImages` (per-contribution tags, `[Image #N]` stamped once at attach via `allocateImageIndex` / `Session.imageIndexHighWater`, authored text copied verbatim); includes relay round-trips and background flush. `decideSessionStart` is the opportunistic-start policy (`ensure` vs `replace`): boot / client-ready / resume / `ensureClient` reuse a matching live client and refuse while a turn is in flight; intentional restarts replace. `runExclusiveHistoryLoad` / `Session.loadInFlight` make `replayLoadedHistory` join a second overlapping load instead of starting another `session/load` (cannot abort the first; a second stream would interleave and trip `emit`'s `!session.replaying` remote gate). The barrier settles with the owner's outcome (a permanently attached no-op catch keeps a reject with no waiter from becoming unhandled). `replaying` stays a boolean: any load in progress. A host that abandons a send after `userMessage` emits a generic `error` with `INTERRUPTED_SEND_TEXT` and additive `code: "interrupted-send"` (`INTERRUPTED_SEND_CODE`; not `agentError`, which would clear the replacement's busy lock). Provider sign-out and host restart park conversation drafts in `SessionMetaOverride.queuedDraft` and `queuedDraftChips`. When VS Code reloads or quits, or the desktop app quits, `parkQueuedSendsForRestart` saves every queue that is not being delivered, waiting at most 3 seconds. A cloud update saves pending follow-ups before it restarts. A cloud machine restores a saved draft only to a linked page, since nobody sees its own window. `restorePersistedDraft` hands the draft to the composer when that conversation is reopened and clears the saved copy. A replacement also holds `Session.strandedDraft` while no provider or live tab can receive it. Draft-bearing sessions survive parking and reaping. Session billing lives in the session-id-keyed META usage ledger; account subscription capacity lives separately in `Session.subscriptionUsage` and is included in `sessionUiSnapshot` without entering the transcript buffer. |
| `src/auth-recovery.ts` | Pure auth helpers: `beginAuthRecovery` claims one recovery per owning session; only credential errors replay the prompt, while other access failures reload and surface the original error; `oauthShadowsXaiApiKey` detects `initialize._meta.defaultAuthMethodId === "cached_token"` plus `XAI_API_KEY`, which drives a once-per-install `grok logout` warning instead of inferring the condition from error prose |
| `src/session-pool.ts` | Pure reaping policy (`selectReapable`) — idle-TTL + LRU cap over the live-session pool (never focused/working/needs-you, `needsProvider`, or draft-bearing sessions) |
| `src/cli-locator.ts` / `src/cli-process.ts` | Locate and invoke `grok` cross-platform. Shared `cli-path.ts` scans PATH using PATHEXT on Windows and regular executable files on POSIX before a hidden shell fallback; Claude/Codex retain their binary/shim priorities. `execGrokCli` is the single path for version/update commands and shares `grokCliNeedsShell` with the ACP spawn, so Windows `.cmd`/`.bat` shims work for every invocation. `resolvePlanModeAvailability` owns the Plan version gate (retry + `grok.cliVersionCache` fallback) |
| `src/open-timing.ts` | In-memory session-open phase clock (`OpenClock`). `startSession` brackets resolve / approve-gate / dispose / prep / `grok --version` / client / spawn+init / `session/new` / `session/load` / replay posts and writes one `session open:` line to the Grok output channel. Whatever the phases do not claim prints as `other`, so **the line always accounts for its own total** — a slow open cannot read as fast. Replay is `replay(post)` — last host post, not a webview-complete signal. The clock is **owned by the caller** for opens that start with a click: `openSession` and `openRemoteSession` make it and thread it down, and `resolve` is the window before `startSession` (load reservation, workspace-switch queue, cwd resolution, the `session-meta.json` read, and the wait on the exclusive start lock). `approve-gate` is separate and almost always 0 — deciding whether a repo's forced auto-approve needs consent, including the config reads that decide it and any modal that results. It is not called `consent` because the config reads happen even when no dialog appears, and on a network filesystem that I/O would otherwise be reported as a person thinking. A re-entry (the Windows reactive downgrade) folds the whole first attempt into a named `downgrade` phase rather than into `resolve`, so a 120s initialize timeout points at the right subsystem. That window is not small — 86-131ms on the QA fixture and 225-352ms once `session-meta.json` reaches the 1.47MB a heavy real store carries — and before it was measured it fell outside the line entirely. `new` is the create path's RPC, and it is there because a reporter's log spent 2.2-4.8s in it on EVERY `events: 0` open with nothing naming it. `npm run e2e:open-timing` is the proof. No store, no telemetry. |
| `src/codex-cli-locator.ts` / `src/codex-managed-installer.ts` / `src/claude-cli-locator.ts` | Pure injected Codex discovery: `grok.codexCliPath` override, PATH (`codex`/Windows shims), the newest `openai.chatgpt-*` bundle across `~/.vscode/extensions`, `~/.cursor/extensions`, and `~/.vscode-server/extensions`, then the newest extension-managed copy. Claude discovery is `grok.claudeCliPath` → PATH (`claude.exe` first, then Windows shims resolved to the native exe via `resolveClaudeSpawnTarget`) → well-known user-bin locations; there is no managed Anthropic installer. The Claude SDK spawns `CLAUDE_CODE_EXECUTABLE` with `shell: false`, so a `.cmd` cannot be returned. `GrokSidebar.locateProvider` owns every sidebar lookup, including session start. The Codex managed installer resolves the official stable package with a pinned offline fallback, streams and hashes the archive before unpacking, uses the dependency-free tar reader to preserve the canonical package layout and regular-file POSIX modes under versioned global storage, and atomically publishes it; cancel/failure removes every staging artifact |
| `src/desktop/config-store.ts` / `src/desktop/main.ts` / `src/desktop/app-update.ts` / `src/desktop/paths.ts` | Desktop host configuration and lifecycle. The main `BrowserWindow` is created `show:false` and shown on `ready-to-show`; `pinAppDocumentZoom` sets `setVisualZoomLevelLimits(1,1)` + `setZoomFactor(1)` on construct and every app-document `did-finish-load` (including reload). Desktop `getHtml` bakes `has-rail desk-with-ft` plus the files shell so the first frame is the large layout (remotes still wait for `repos`; VS Code never mounts it). The first-frame rail rule is `width: var(--rail-width, 260px)` so drag/restore/coordinator updates win after boot. View-menu Zoom In/Out/Actual Size call `window.__grokFontScale` (CSS `--chat-zoom`); they are not Chromium zoom roles. The JSON config store exposes the same dotted settings (including `grok.codexCliPath`); the file memento at `globalState.json` supplies the sidebar's global state, and account actions use the selected provider CLI through the supported terminal or headless sign-in flow. **First-run project:** `ensureWorkspaceRoot` (`electron-host.ts`) restores saved folders or calls `provisionDefaultProjectDir` (`paths.ts`) on a new profile for `~/AFK Pilot/My First Project` (`desktopUserHomeDir`, USERPROFILE-first on Windows) or silently `userData/My First Project` when that mkdir fails. The **root** and the **first project** are separate: the root is the one directory every project goes in (`projectRoot`, which is what makes a remote-supplied name safe), and the first-run folder is a project inside it. A machine that already has `~/Grok Build` keeps it as its root forever — `LEGACY_PROJECT_ROOT_DIRNAME`; nothing is moved, because relocating somebody's work to improve a folder name would split their projects across two roots. `project-create.ts` stays pure, so the caller looks at the disk and passes `legacyRootExists`. The persisted `discoverySeedCompleted` key records workspace initialization so the default is created only once. No `git init`. An empty open set after that is user-owned: `presentEmptyProjectState` unlocks the baked "Starting" welcome (`onboarding` `no-project`) rather than hanging. `workspaceRoot()` still returns `""` when nothing is open. Packaged win32/darwin and Linux AppImage auto-update uses `electron-updater` against the relay generic feed (`desktopUpdateFeedConfig`); check/download failure falls back to the GitHub notice (`noticeIfUpdateAvailable`). On Linux `desktopAutoUpdateEnabled` is false for any package type but `appimage` (a missing `resources/package-type` reads as `appimage`), so a `.deb` install gets only the notice, linking the release's `.deb`. `electron-builder.yml` and `.vscodeignore` pack only the adapter's own files (`package.json` / `dist` / `LICENSE`); the lockfile records its declared tree so vsce's `npm list --production` after `npm ci` succeeds, but `@openai/codex` binaries stay out of both artifacts. Feed contract: [docs/desktop-update-spec.md](desktop-update-spec.md); first-run folder: [research/default-project.md](../research/default-project.md) |
| `src/terminal-manager.ts` | Headless shell children for the agent's `terminal/*` ACP calls. The **shell is the host's choice** (grok delegates every command over ACP, it never runs them itself), so on Windows `resolveTerminalShell` runs them under PowerShell — `pwsh.exe`→`powershell.exe`→cmd.exe fallback — to match the standalone CLI (profile functions + pipelines that cmd couldn't run; #46); on POSIX it uses `$SHELL` when set (typically `/bin/zsh` on macOS), else `/bin/sh`. Resolution is cached per-process |
| `src/chips.ts` | File-chip CRUD (pure) + vision-input policy: `isVisionImagePath`/`isVisionMime` whitelist (png/jpe?g/gif/webp — SVG deliberately stays a *path* chip so grok can read/edit the source; BMP excluded), single `EXT_MIME` table deriving `mimeFromPath`/`extFromMime`, `MAX_VISION_IMAGE_BYTES` (20MiB, the documented xAI cap), `makeImageChip` + `allocateImageIndex` (the `[Image #N]` index is stamped once at attach from `Session.imageIndexHighWater`, which resets only when nothing is staged — composer empty and queue empty — so a plain send starts at `#1` while a shown number never moves; the composer label, the bubble chip and the prompt tag all read that stored index) + `originRelPath` for disk imports + opaque `previewId` correlation for browser-owned thumbnails |
| `src/prompt-builder.ts` | Chip → prompt payload (pure): whole-file chips become a plain path list (not `@`-reads), **split by origin** into **"Attached file(s):"** (explicit intent) vs **"Currently open in the editor (for context):"** (ambient, `isImplicitChip`); selected-range chips become fenced blocks up to `MAX_SELECTION_LINES` (400) and `MAX_SELECTION_CHARS` (20,000), otherwise a file + line-range reference. Steer interjections carry explicit contributions only, without ambient editor chips. File-path context rides a machine-readable `<vscode-context>` envelope (`CONTEXT_TAG_OPEN`/`CLOSE`) parsed back on restore. A confirmed `slashCommand` (from `matchSlashCommand`) must stay at position 0, so the envelope + snippets TRAIL the command text. `buildPromptWithImages` appends host-pre-read `{type:"image"}` blocks + trailing `[Image #N]` tags (with a do-not-Read hint); no images → byte-identical to `buildPrompt`. `buildQueuedPromptWithImages` copies each contribution's text verbatim and emits tags from the type-time indices. See `research/compact.md`, `research/vision-input.md` |
| `src/slash-filter.ts` | Slash-command autocomplete filter + `matchSlashCommand` (pure) — `filterCommands` / `updateSlash` match advertised names **and descriptions** case-insensitive: name prefix, then mid-name, then description-only, stable within each tier (#110). Commands appear only at position 0. For inline picks `isInlineSkill` reads the current provider and the advertised list. Grok and DeepSeek mark skills with `_meta.scope` and `_meta.path` (`isAdvertisedSkill`). Claude lists skills alongside commands without a skill marker, so the page excludes known commands and `mcp:` prompts. Codex advertises `$name` and passes text through literally. `slashPickToken` displays and inserts `$name` for Codex skills at either position and `/name` for other entries. Muse, Antigravity and Vibe have no confirmed inline invocation. The webview copy lives in `webview-helpers.js` (`filterCommands` / `isInlineSkill` / `slashPickToken` / `getSlashQuery` / `applySlashPick` / `highlightQueryParts` / `appendHighlightedText`); matched runs are painted as text nodes + a `.slash-hl` span, never via HTML. The dispatch gate: token shape `^\/([A-Za-z0-9][\w.:-]*)(?:\s|$)` (rejects Unix paths like `/tmp/foo`) validated against the CLI's advertised `availableCommands` (shape-only before the list arrives) — still position-0 only, for commands. Also `filterAdvertisedCommands`/`HIDDEN_SLASH_COMMANDS` — drops commands that misbehave over ACP at ingestion so they're absent from both autocomplete and dispatch: the config-mutating no-op `/always-approve` (#31) and Grok's `/context`, which renders only in the CLI's own TUI (#39; `/session-info` is the working equivalent). `/context` stays for Claude, whose adapter runs it locally and sends the table back as reply text (`filterAdvertisedCommands(commands, provider)`) |
| `src/mention.ts` | The composer's `@` file popover, host half (pure) — `filterMentionFiles` ranks the index against the typed token (basename-prefix → basename-substring → path-substring → subsequence; shorter path wins in a tier), `buildExcludeGlob` merges `files.exclude`+`search.exclude` into the findFiles exclude (findFiles' default applies files.exclude ONLY — node_modules lives in search.exclude), `orderMentionIndex` (shallow-first) is the empty-`@` order. The webview half (`getMentionQuery`/`applyMentionPick` — token detection + pick rewrite) lives in `webview-helpers.js`; the host caches one findFiles snapshot per `MENTION_INDEX_TTL_MS` (`mentionFindFilesIndex` in `sidebar.ts`, concurrent keystrokes share one in-flight build) and answers `mentionQuery`→`mentionResults`. **The findFiles cap is the #69 trap:** past it VS Code returns an *arbitrary* subset, so real files vanish from `@` while loose subsequence matches still show — `clampMentionIndexLimit` reads the user-tunable `grok.mentionIndexLimit` (default `MENTION_INDEX_LIMIT` 5000, floor `MENTION_INDEX_LIMIT_MIN` 100, no ceiling; a config change drops the cache), and `mergeMentionEntries` layers the currently-open tabs (`openWorkspaceFileEntries`) over the snapshot **at read time, never into the cache** — returning the same Map instance when nothing is new — so an open file is always mentionable regardless of the cap and closing the tab stops injecting it. A pick posts `addMentionFile`, which attaches the file through the same `addDroppedFile` pipeline as drop/+, while the `@rel/path ` text stays in the composer |
| `src/grok-config.ts` | Reads grok's `config.toml` `[ui] permission_mode` (pure) — `configForcesAlwaysApprove` (project `.grok/config.toml` over global `~/.grok/config.toml`) drives the honest "Auto accept" label when always-approve is set globally (#31). `shouldShowAlwaysApproveNotice` plus `ALWAYS_APPROVE_NOTICE_KEY` (`grok.alwaysApproveNoticeShown`) make the explanatory dialog a true one-shot, not once-per-activation |
| `src/plan-gate.ts` | Plan-mode policy (pure) — workspace-write containment, read-only command allowlist, permission/plan-file classification, `applyAgentModeToHostPlan` (grok's writable `current_mode_update` is descriptive; Claude/Codex follow the agent's mode), `isPlanReviewPermission` (Auto accept does not implement a `switch_mode` card), and `planTextFromPermissionToolCall` (Codex `rawInput.plan`, Claude ExitPlanMode content block) |
| `src/plan-restore.ts` | Plan persist + restore decision (pure) — appendPlanEntry + decideRestoreState + `countsAsUserBubble` (the host's replay counter must count exactly what the webview bubbles, or post-restore verdict positions inflate and their cards land at the end) |
| `src/grok-primer.ts` | Legacy-only `isPrimerText()` (detects primers persisted by older builds so they stay hidden + excluded from plan positions) + `isPrimerSummary()` (matches their primer-derived titles for the empty-session sweep/title repair) |
| `src/sessions.ts` | Disk-driven session listing/delete + name overrides + **empty-session detection** (`extractUserQueries`/`classifyUserQueries`/`isEmptySession`, all pure) — reads grok's `chat_history.jsonl` to confirm a session holds no real user query. `cliSessionTitle` (pure) picks grok's own title for a history row, rejecting legacy primer-derived ones. Also `discoverRepos` (pure) — the repo catalog behind the remote switcher — and `readContextUsage` (pure) — reads a session's `signals.json` for the context-donut seed/refresh (see § ACP surfaces → `_meta.totalTokens`). `resolveGrokHome` resolves grok home the way the CLI does (`GROK_HOME` override, else USERPROFILE-first on Windows / HOME elsewhere — the CLI's Rust `home_dir()` ignores HOME on Windows); `isPathInside` is the segment-boundary check behind serve-from-disk media |
| `src/file-ref.ts` | Open-file ref parsing (`path#L<n>`, `path:line[-end|:col]` — suffixes end-anchored so drive colons survive) + `fileUriToPath` (`file://` → fs path, incl. Windows drive-letter + UNC forms; backs `refFromUri` and the drag-drop flow) + large-file inline-read guard (pure) |
| `src/file-upload.ts` | Pure remote-document upload boundary — basename sanitization, `.md`/`.txt`/`.pdf`/`.csv`/`.xlsx`/`.docx` allowlist, strict base64/size validation, owned UUID staging-path checks, and session/fork reference accounting |
| `src/plan-review.ts` | Plan-snapshot Markdown filename generation for the "open plan as editor tab" action plus the pure conversation-scoped exact-shape/canonical `isTrustedPlanReviewPath` fence |
| `src/mode-prefs.ts` / `src/default-mode-cohort.ts` | `resolvedDefaultMode` applies remembered choices, an eligible native reviewer, then the fixed new/existing machine cohort. Muse on Windows and cloud uses Auto-review when its permission profile is available. Antigravity keeps its own remembered mode where offered, otherwise uses Auto or the native `default` (Agent mode). The host publishes the resolved defaults in `providerState` for Settings on desk and linked devices. Starts and Plan approval share it; `startsInYolo` / `startsInNativeAuto` never pre-apply defaults on resumes. `modeToRemember` excludes Plan and Muse-only ids. `sessionModes` supplies provider menus and Muse host restrictions; `rememberedEffort` resolves provider-scoped effort. |
| `src/view-move.ts` | View placement (pure) — the chat view is **default-homed in the Secondary Side Bar** (`viewsContainers.secondarySidebar`, hence the `engines` floor of `^1.106`; Cursor 3.x is on base 1.125). package.json contributes one extension-owned container per dock location (`grokSidebar` = secondary side bar, homes `grok.chat`; `grokPrimary` = activity bar and `grokPanel` = panel, both empty by default and existing only as chat move targets; `grokProjects` = activity bar, homes `grok.projects` and nothing else). **The rail's container is deliberately NOT a chat move target** (`PROJECTS_CONTAINER_ID`): it shipped inside `grokPrimary`, which `moveViewContainerFor("sidebar")` also hands the chat view, and one container serving both roles welds the two views together — move chat and the rail follows it, drag the rail and chat goes too. **Cursor refuses the secondary-side-bar container outright** — the chat view lands in Explorer and `workbench.view.extension.grokSidebar` never registers, which is why `grok.open` resolves its command per invocation (`revealCommandFor`) instead of hardcoding one. `viewPlacementCorrection` moves the chat to `grokPrimary` **once, on a first-ever run only** (`isFirstEverRun` over `globalState.keys()`, ignoring keys we write ourselves): nothing reports a view's location back, so after that a user who moved the chat with the editor's own Move To is indistinguishable from one who never touched it. **The gear's Move view is a single `Move view…`, shown ONLY where that container was refused**, and it opens the host's own picker via `workbench.action.moveFocusedView` *with the view id argument* (Cursor never sets the `focusedView` context for webview views, so the argument is what makes it work). Container-targeted moves (`moveViewContainerFor`) name a CONTAINER and cannot choose a dock the host draws for itself — Cursor renders `grokPanel` in the primary side bar; the picker names a LOCATION and can. That picker command does not wait for the pick, so nothing may follow it |
| `src/projects-rail.ts` | Pure VS Code projects-rail helpers for repo identity and ordering, with shared `RAIL_PREVIEW` (3) and `RAIL_EXPANDED` (20) for project lists |
| `media/projects-rail.{js,css}` | Separate VS Code Projects webview. Uses the shared session identity, Recent grouping and tab presentation in `webview-helpers.js`, with its own catalog and row actions. The workspace repo is first in Projects. Webview state preserves the tab, folds and reveals. Optimistic colour, icon and rename updates use `createPendingOverlay`. `mirrorToProjectsRail` sends the host's catalog frames. The renderer defers list rebuilds while a popover is open. |
| `src/repo-icon-ids.ts` / `media/repo-icons.js` / `media/repo-icon-picker.js` | A project's **mark** — one chosen icon, stored beside its colour and drawn wherever the project is named (rail row, composer chip, project switcher, file-panel title). `scripts/gen-repo-icons.mjs` writes BOTH the client catalogue (`media/repo-icons.js`, 95 marks in 6 groups plus the default folder, which is deliberately absent from the groups so no cell duplicates it) and the host's allowlist (`src/repo-icon-ids.ts`), so what a host will store and what a client can draw cannot drift; `test/repo-icons.test.ts` holds them equal. Source is Material Symbols Rounded FILL 1, Apache-2.0, vendored under `media/LICENSE-MATERIAL-SYMBOLS.md`. Paths are emitted **viewBox-only with no width/height**, so every host must size the mark in CSS — in an `inline-flex` host an unsized svg has no intrinsic size to resolve a flex-basis from and the mark VANISHES, and in a non-flex host the same omission renders it at 72px, so the test table holds every mark host to sizing its own svg. `--rail-mark-size` (16px; 20px on a coarse pointer in `chat.css`) is deliberately separate from `--rail-icon-size` (14px): the mark is an IDENTITY, the thing the eye finds when scanning for a project, not an affordance. `media/repo-icon-picker.js` is the shared grid — category tabs, a name search, the default first — and each cell is `display: grid`, an author rule that beats the UA stylesheet's `[hidden] { display: none }` outright, so both sheets carry an explicit `.repo-icon-cell[hidden] { display: none }` or the filter sets `hidden` on ninety cells and all ninety-six stay on screen. Capability is field presence — the host always emits `icon: ""` beside `color: ""` — and `setRepoIcon` rides the same inbound disposition, bound-session table and `allowRemoteRepoTarget` cwd gate as `setRepoColor`, which matters because that gate returns true from its DEFAULT branch: a cwd-bearing type missing from the switch is a path a remote can claim |
| `src/telemetry.ts` | Anonymous Aptabase telemetry — pure builders and per-event sanitizers sharing value gates, plus fire-and-forget `postEvent`. `session_start` on the first real user message, including the process-local `workspaceTurnInFlight` check, `remote_portal_opened` on local portal intent, `remote_handoff_shown` / `remote_link_started` / `remote_link_completed` / `remote_link_ended` / `remote_link_feedback` on desk handoff and linking, and `session_remote_started` once on the first remote message of a live conversation (including local-to-remote takeover). `activation_panel_opened`, `activation_agent_connected`, and `activation_first_message_sent` use shared install-level flags. `app_purpose_changed` records `appPurpose` when the preference changes. `nextTelemetrySession` rotates the process-owned Aptabase id after more than one idle hour. Builders allowlist keys and drop path-like / malformed values; `host` is shape-validated (`HOST_NAME_RE`), not vocabulary-allowlisted. Send-path flags come from cached provider/voice snapshots and sync session/store reads, never rediscovery; no SDK. Payloads and accounting limits: [privacy.md](privacy.md) |
| `src/remote-policy.ts` / `src/remote-frames.ts` / `src/remote-uplink.ts` / `src/remote-client-state.ts` | AFK Pilot relay client — exhaustive message policy, additive wire contract (`host-to` targets client-id lists; `client-left` releases per-client state), outbound ws transport, and pure per-tab cwd/session ownership. `parseRelayFrame` allowlists every remote filesystem selector (session ids, catalog cwd targets, mention-relative paths, and upload basenames); destructive session helpers independently require a contained direct-child session path. `media/chat.js` persists a high-entropy logical-tab token, a live page-owner marker, and the host-authoritative repo + Grok session id in `sessionStorage`; `window.__grokTabTokenReady` settles duplicate-tab collision detection before the browser wrapper's first handshake. A clean `pagehide` clears the owner marker so reload keeps its identity; copied/live owner state must answer a bounded `BroadcastChannel` probe, a positive `occupied` reply mints a fresh token and clears copied conversation state, silence on a working channel retains the identity for crash/discard recovery, and missing or throwing channel support remains conservative. A reconnect presenting the same validated token atomically inherits the old relay client's ownership before `client-left`, while a superseded socket and unrelated token cannot claim it. New/Resume/Select-repo share one per-tab transition queue, Resume additionally locks the Grok session id, and a client-ready process start joins that same tail so a following send waits; `handleSend` also awaits the per-Session start exclusive (`runExclusiveSessionStart`), and cold local/remote loads reserve that id until startup settles (bounded lease backstop); a same-token replacement joins the existing load, keeps its pending `activeId`, and receives completion through the current session owner, while resume, delete, and clear still refuse a different tab/view. A `send` arriving during a transition waits for its session to become live without blocking mid-turn controls. Remote sessions can inherit and persist a binding when their selected folder is an existing worktree. On desktop hosts, linked tabs can create managed worktrees and receive targeted progress messages. See [Worktree sessions](#worktree-sessions). `postVoiceConfigured` skips a destination whose last posted fingerprint (`voiceConfiguredFingerprint`) matches; writers seed or invalidate. The reconnect snapshot and credential-failure `value:false` seed that cache (the auth.json watcher is not tightened — null filename still matches). A replaced local renderer drops `local` (`forgetPostedVoiceConfigured` from `resolveWebviewView` and `postInitialState`) so a fresh webview is not starved of an identical payload; `releaseRemoteClient` drops `remote:<id>`. Repo metadata may refresh every tab viewing that repo, but chat/session UI, host-operation notices, and voice target only the requesting/owning client. Local VS Code retains its independent workspace-root focus. Until a device is linked, nothing runs. `linkRemoteDevice` POSTs `buildLinkStartBody` to `/api/link/start`: the unchanged legacy `name` (`HOST (Windows 11)`) plus optional `clientLabel` / `platform` / `osLabel` for richer device rows. The uplink `hello` frame (`helloFrame`) is additive: same proto, optional `client` object from the same `relayClientMeta` mapping so already-linked devices backfill on connect. `resolveInjectedDeviceToken` (next to `RELAY_URL_ENV`) honours `GROK_RELAY_DEVICE_TOKEN` only when a development build also overrode the relay URL; a production build always returns no token. Desktop main calls `consumeInjectedDeviceToken` (read, then delete the env entry) so `buildEnv` / `{...process.env}` ACP and terminal children cannot inherit the credential |
| `src/cloud-host-update.ts` | Cloud and personal server update checks (startup jitter, hourly, wake gap, reconnect, throttled client-ready), launcher records and mandatory floor. See [Cloud host updates](#cloud-host-updates). |
| `src/keep-awake.ts` | OS wake lock held while a device is linked, a local agent turn is in flight, or background work outlives its turn (`backgroundWorkNeedsAwake`: a workflow, subagent or background command still running, or a finished command whose reply has not come, up to 8 h after its chat was last active; released by the 5-minute pool sweep at the latest), so an AFK machine can't idle-suspend mid-work — `caffeinate -i -s -w` (macOS), a `SetThreadExecutionState(ES_CONTINUOUS｜ES_SYSTEM_REQUIRED)` PowerShell (Windows), `systemd-inhibit --what=idle:sleep --mode=block` (Linux), no-op under WSL. Pure plan builders (`buildKeepAwakePlan`/`shouldKeepAwake`/`keepAwakeFallbackWhat`) + the `KeepAwake` runner; `refreshKeepAwake` in `sidebar.ts` re-asserts it on link/unlink/dispose/config change **and on device-login start/settle** — a headless sign-in counts as work (`deviceLoginInFlight`, an operation-token set) so the relay keeps a cloud machine awake while a vendor is being polled. `shouldKeepAwake({ cloudHost: true })` is always false: there the `working` heartbeat, not the OS, is what prevents a pause. **Display sleep is deliberately NOT blocked**, and every failure is log-only — never a notification, a throw, or a retry loop. `grok.remote.keepAwake` (default true) is the opt-out; see `research/keep-awake.md` |
| `src/voice.ts` | Voice-input pure helpers — STT request/response/error, per-platform ffmpeg args, DirectShow device parsing, API-key resolution. `resolveVoiceKey` order: `grok.voiceApiKey` → `GROK_VOICE_API_KEY` → `XAI_API_KEY` → `authKey` (the `grok login` token). `extractGrokAuthKey` reads that token from `~/.grok/auth.json` (#51) — xAI-issuer-only, refuses a known-expired entry (skew + numeric/ISO expiry parse), so Voice works signed-in with no separate key; disclosed in `docs/privacy.md`, setup in `docs/voice-setup.md` |
| `src/voice-recorder.ts` | `VoiceRecorder` (spawns `ffmpeg` → WAV, graceful `q`-stop), `transcribeAudio` (batch xAI or OpenAI upload with a 60-second timeout), and `resolveWindowsAudioDevice` |
| `src/voice-streamer.ts` / `src/remote-voice.ts` | Shared live STT: `PcmVoiceStreamer` accepts raw PCM16/16 kHz/mono bytes; local `VoiceStreamer` feeds it from ffmpeg and AFK Pilot feeds it from `media/pcm-worklet.js`. Stop waits for the `transcript.done` emitted after that stop's `audio.done` (earlier smart-turn finalizations do not satisfy it; 5-second best-transcript fallback), and browser capture waits for the worklet's ordered final-PCM/flush acknowledgement (500 ms bound) before teardown. Remote voice ownership is per client/tab (there is no repository-wide lease or fan-out); `RemotePcmIngress` buffers the bounded hands-free reconnect gap and owns duration/chunk/cumulative-byte limits. Before the host confirms STT is listening, `media/chat.js` retains up to 16 seconds / 512 KiB of PCM and flushes it in order; exhausting that bound cancels with a visible retry error instead of silently dropping the start. A `client-ready` resync cancels any host ingress for that rebuilt page before its snapshot is produced, so an uplink outage cannot restore host-only listening state. A detected send phrase returns a targeted `voiceSubmit` to the browser, whose normal `send` / busy-turn queue path carries it to the host. Remote audio is ephemeral and the xAI key stays host-side. **Dictation inserts where the caret is** (design from #72, Tarcisio Miranda, ported onto this architecture): `captureVoiceInsertion` snapshots the composer selection into `voiceBefore`/`voiceAfter` on start, so partials and the final transcript land there — or replace that selection — preserving the sentence suffix instead of always appending. The capture happens whenever a start is POSTED, deliberately NOT inside the `voiceConfigured` guard: the client is not the authority on the key, and a host that records anyway then rendered `"" + transcript` and wiped the draft. `renderVoiceInsertion` re-captures lazily as a belt, so anchoring-at-start is only observable once the caret moves between start and the first partial — which is exactly what its regression test does. A manual Send/Queue calls `stopVoiceForManualSend` (local: `voiceStop { discard:true }`; remote: the existing `stopBrowserMic` PCM path, never `SpeechRecognition`) and sets `voiceDiscarded` so an in-transit result cannot refill the composer the send just cleared; the host bumps a generation counter for the same reason. Live backends keep streaming after a finalized `grok send`. Muse waits for Stop and checks the phrase on the final transcript |
| `src/speech-summary.ts` | VS Code and remote spoken-reply summarization: `summarizeForSpeech` posts the already-cleaned spoken text to xAI Responses (`grok-4.3`, reasoning off, `store:false`, 10s timeout) using the Voice credential path; every missing-key/API/timeout failure returns the original text |
| `media/settings.{js,css}` | Shared settings surface — a view over existing gear prefs/actions plus the voice send-phrase / dictionary setters. Nav order General → Voice → Notifications → Providers → Connectors → Account → Advanced → About (Chat is folded into General; each nav row is icon + label). Connectors is gated on `capabilities.mcpSettings` (OPT-IN: absent/false = hide the nav row; desktop and VS Code set true) and has three sections: On this computer (host-owned Tier-1 list — Connect / Disconnect on the desk and on remotes when `mcpConnectors.remoteConnect` is present; key-auth rows paste a token in-row and never render it back; remote OAuth opens consent on the requesting device and completes automatically through the relay callback; older hosts offer no remote controls; disconnect copy says running sessions retain their tools; `sortConnectorsForDisplay` is connected-first then name, case-insensitive; vendor marks from `media/connector-logos/<id>.webp` on those rows only, hidden until load and removed on error), Grok.com connectors (account-level, Grok only — Open grok.com in the section header; `scopeName` is the team name), and Local Grok connectors (this machine's Grok config files — header Open posts `openGlobalConfig` on the desk even when the section is empty, lucide `settings` gear (`ICON_SETTINGS`); remote gets a sentence, not a disabled button). Project-file servers are omitted. Origin tags are gone. General order is purpose → text size → coding display toggles → steer → usage stats → thumbs. Providers nav uses a bot icon; Connectors uses the plug. About carries versions, the host-gated CLI update action, Report a bug / Request a feature (GitHub tracker), contact `mailto:contact@afkpilot.com`, and the non-affiliation disclaimer as the last element on that page only. The gear has no Version & about entry. Desktop/remote open the in-page overlay from gear → **Settings**; VS Code opens an editor-area tab (`grok.settings` + view/title gear). Overlay clients get a top-left **← Back to app** link above search (Escape-equivalent, focus returns to the opener, inside the Tab trap); the VS Code tab does not. Remote keeps host-owned settings and connection status, the device-manager link, the live Grok inventory, and the grok.com link; Advanced host-local rows stay hidden. Tier-1 connector management uses the capability gate described above. Overlay is keyboard-contained (Tab trap + sibling `inert`/`aria-hidden`, focus restored after `paint`, Escape or Back to app returns to the opener). `update()` is a no-op when the displayed snapshot/env is unchanged (`paintKey`); a host-driven change while the phone category `<select>` is open (`describeChrome.navMenuOpen`) defers `paint` until that control blurs, so a live frame cannot close the native picker. Restore defaults only resets toggles/selects/sliders (`restoreTargets` / `restoreChanges` — never send phrase or dictionary terms); a page with nothing restorable has no button, and the action first expands an in-surface confirm listing the rows that will change. Snapshot-on-open for the tab; changes post the same `set*`/`open*` messages plus `setVoiceSendPhrase` / `setVoiceKeyterms` / `setTelemetryEnabled` / `setThumbsFeedback`. General includes *Thumbs feedback to SpaceXAI* (`grok.thumbsFeedback`, default off) as a desk toggle and a remote read-only status (same split as Anonymous usage stats — the phone cannot write a privacy setting the policy rejects). Grok.com connector rows show `scopeName` when the CLI sends a team name |
| `media/chat.{js,css}` | Webview UI — chat rendering (markdown, LaTeX via MathJax, Mermaid), inline generated media, math/diagram export, chat Markdown export (`exportCurrentSession` — ⋯ overflow on surfaces that ship `#session-head-actions`; VS Code gear Session item when that slot is absent → desk `openText` + `filename`, desktop Save As / VS Code untitled tab, remote `<a download>`). A cold `historyReplay` renders the last `HISTORY_WINDOW_USER_TURNS` (30) counted user bubbles (`splitHistoryWindow` in `webview-helpers.js`) and prepends earlier turns on scroll-up (`loadEarlierHistory` / `hydrateHistoryChunkWithCounters`, never unloads the live tail; each prepend takes only the deferred plan/permission cards whose turns it renders — `partitionHistoryCards`; prepend restores the anchor line in `prependHistoryNodes`). Find calls `expandHistoryAll` before searching. Live one-at-a-time turns are not windowed. Desktop View-all / proposed diffs / Read rows open the in-app preview overlay when `capabilities.previewInApp` is present (`openPreviewOverlay` — a Read fetches the file via `readProjectFile` and numbers it on the same `.tdl` gutter as a diff, with the agent's range marked; Copy / Save As / Open in file panel), history popover. RTL content: `applyAutoDir` stamps `dir="auto"` on every markdown block element, `unicode-bidi: plaintext` on prose containers covers loose paragraphs (renderMarkdown emits them bare + `<br>`, never `<p>`), code/pre pinned LTR, composer + its highlight mirror `dir="auto"` — content direction only, the chrome never mirrors. Tool calls grouped per batch + summarized by ACP **kind** (`categorize`/`summarizeTools`/`titleKind` — "Explored N items"/"Edited N files", not "Ran N commands" for reads); narration **interleaves** with its tool groups (`addToToolGroup`). Codex, Claude and Muse forward their stable agent-message ID independently of fork support as `agentMessageId`; `appendAgent` opens a new block when that ID changes, while ordinary chunks of the same message stay together. Codex-styled tool/thinking rows, one lucide category icon per row (`toolIconFor`). Thinking traces **hidden by default** (`grok.showThinking`, #26) behind a `thinking-hidden` body class, with `ensureActivityIndicator` reconciling one parent working row or Thinking stand-in while the turn works; the floating **scroll-to-bottom** pill and the opt-in **Previous prompt** circle (#150) in `.composer` (`state.stickToBottom` is a user-gesture bit — wheel/touch/scrollbar/keys — not a 40px distance check; `stickThresholdPx` scales the near-bottom slack with line height). `scrollToBottom` / `forceScrollToBottom` / the pin MutationObserver no-op while `state.replaying` (ACP `session/load` *and* in-memory buffer rebuilds — do not treat that flag as "ACP load" elsewhere); the closing `historyReplay` frame follows the pin once so a large restore is not ~N synchronous layouts. Send/Stop (`state.busy`) is **event-sourced per session** — `agentStart` sets it, `agentEnd`/`agentError`/`exit` clear it, `clearMessages` resets it — so a focus swap/replay lands on the true state; **typed text or a staged attachment never cancels** (#37, Claude-style): during a running turn, Enter *and* the button click queue the message (`queueFromComposer` posts `queueSend` with chips when `capabilities.queueSendChips` — the queue is **host-owned per session**, see `session.ts` / `queued-send.ts`); a composer holding only an explicit chip is send-intent (the ambient editor chip is not). The pending message renders as **ONE user block pinned to the end of the chat** (`renderQueuedBlocks` — dashed border, clock tag and queued chips. Activating the text edits the queue via `clearQueuedSends { restore:true }`. Remove offers a five-second Undo) rebuilt from `queuedSends` snapshots so it **survives focus switches**, the button face tracks the composer (text or attachment → queue-send arrow, empty → square Stop, locked startup → spinner, available for Send during a supported local open), and Stop leaves pending work visible as **Not sent**. Tap it to edit or use the remove button. Browsers paired with older hosts without a `queueId` copy the displayed text locally and send a separate clear before cancelling. Those hosts can still run an append the browser has yet to see. An older host without the capability is refused with a visible error rather than queueing text alone. **Find in chat (#99)** lives in this file (`openFind`, `window.__grokFind`) + `media/chat.css` — do not add a new `media/*.js` (the relay vendors a fixed list). See § ACP surfaces |
| `media/webview-helpers.js` | Pure webview helpers shared with tests — file-ref detection, relative-time, mic-button state machine, trailing send-phrase highlight, the `@`-mention composer half (`getMentionQuery` token detection / `applyMentionPick` pick rewrite — see `src/mention.ts`), subagent classifier (`isSubagentToolCall`/`subagentLabel`), failed-tool reason (`toolFailureText`), the restore parsers that peel `buildPrompt`'s shapes back into chips (`parseAttachmentContext`, `parseSelectionBlocks`, `parseImageTags` — each strips only the leading/trailing shapes we emit, so a literal match mid-message survives restore), chat Markdown export (`exportSessionMarkdown` / `exportSessionFilename`; `replayedUserBubbleVerdict` + `truncateExportEvents` keep the log aligned with visible turns), chat pin slack (`shouldStickToBottom` / `stickThresholdPx`), `createPendingOverlay` (optimistic colour/rename: a local overlay the next frame for that entity clears), and `contextOverheadTokens` / `nextContextBreakdown` / `contextBreakdownIsCurrent` (legend remainder, bound to the session/info `used` it was measured with). Open-path window (#102): `flattenHistoryMessages` / `splitHistoryWindow` / `countHistoryReplayCounters` / `partitionHistoryCards` |
| `src/git-status.ts` / `src/git-run.ts` | The Changes view's host half, split pure / impure like the rest of `src/`. `git-status.ts` spawns nothing: it reads `--porcelain=2 -z -uall` so wholly untracked directories expand to individual files, and parses that complete status (spaces in paths, the two-chunk rename record, unmerged entries, an unborn repo with no `branch.ab` line), folds numstat and `log --not --remotes` into one `GitStatusSnapshot`, and PLANS every write — `planGitOp` returns the exact argv together with the rendering that goes in the host log, so the two cannot drift. Nothing user-supplied becomes an argument without a validator here: a path must be one the snapshot the host JUST read is reporting as changed (`isKnownChangedPath` — `--` and a pathspec are not enough on their own), and a branch name goes through `isValidBranchName` (rejects `-f`, `--force`, `HEAD`, `a..b`, `a.lock`, leading `/`, whitespace, shell metacharacters). `git-run.ts` is the process seam and the only place `execFile` appears: `git -C <root>`, `windowsHide`, `GIT_TERMINAL_PROMPT=0` + `GCM_INTERACTIVE=never` so a credential prompt can never hang a phone, `GIT_OPTIONAL_LOCKS=0` on reads so a status poll cannot fight the agent's own git, `LC_ALL=C` because the parsers read English, and a `GitRunGate` per repository root so two clients cannot interleave writes. `runGit` never rejects — a missing git comes back as an outcome, not an exception. **There is deliberately no `git fetch`**: it is a network call on a path a person is waiting on, so `behind` is reported as of whatever last fetched and the view says so. Both hosts re-plan from their OWN snapshot rather than trusting the client's, which is what makes `gitRun` safe to classify `full` in `remote-policy.ts` — a remote already holds `send: "propose"` and `permissionAnswer: "full"`, so it can already ask the agent to run any git command and approve it; a closed set of four re-planned operations adds strictly less. |
| `src/provider-config.ts` | Closed allowlist for the three provider config files at the bottom of Settings → Providers, gated by `editProviderConfigFiles` and `editProjectFiles`. Desktop/remote invoke the chat mount's shared file panel; standalone VS Code Settings posts host-local `openProviderConfig` to open the real editor. Each config is an exact-file `TreeRoot` resolved through `resolveGrokHome` / `resolveCodexHome`, including `GROK_HOME` / `CODEX_HOME`. The wire `configPath` stays the table's spelling for correlation. Missing reads are read-only; additive `absPath` enables an unsaved buffer and create-on-save through `ensureConfigToml`, with provider-specific stubs. Reads/writes reuse `remote-files.ts` and `file-tree.ts` stamps and identity checks; an intervening file is refused. General project writes remain existing-files-only. Restart uses the existing session-start path. [Behavior and boundaries](../research/provider-config-files.md). |
| `media/file-panel.{js,css}` | Shared project-file panel (`createFilePanel`). In read-only source view, `numberSource` indexes line starts once. A separate nonselectable diff-style gutter positions visible numbers from text ranges after scrolling or resizing. Large plain files use 512-line blocks to bound range measurements. The editor, Markdown preview and diff retain their own renderers. Every host hides the exact name `.git` at each level, including the file in a linked worktree. Title strip is a folder icon + project name at rail-row weight/case (no uppercase) plus file-type tab icons via the same `fileIcons` mapping the tree uses. `planStrip` is the pure A/B/C layout planner (named tabs → icon-only inactive → one `…` overflow chip); `stripShrinkState` (compact ≤360px with tabs, extreme ≤240px) only shrinks the project title. `.gfp-tabs` keeps a 6px padding-right gap floor (measured into `trailingWidth`). Every rendered tab keeps its file icon, and **every tab that shows a name shows its own X** — closing a file must not require opening it first, which is worst exactly where tabs are scarcest. The `…` menu's rows carry the same close, because on a phone that menu IS the strip. Tab children are **icon · dot · name · X**: with the dirty dot after the name it was the one thing entitled to sit between a filename and the X that closes it, so a dirty tab pushed its own close away exactly when you most want it. The empty dot is `display:none`, not a held-open slot, and `collectStripMeasurements` budgets it only when there is one. **The name is measured with a `Range` over its text nodes, never `scrollWidth` or the box:** the name is a flex item filling whatever the tab's basis gave it and the basis is what that measurement computes, so both box numbers are the previous pass's answer coming back — it latched at 148px for a glyph run of 109 and the surplus was dead space between the filename and its X. A Range still sees through the ellipsis (`text-overflow` clips at paint), which is the only reason `scrollWidth` was there. **The chip carries a dirty mark** when anything behind it is unsaved: on a phone the chip is the rest of the strip, and the dot on the menu row is one tap past the point of noticing. **`closeTab` stays where you are** — every named tab and every menu row has an X, so a close can be pressed from the tree or from Changes, and it used to call `renderViewer` and open an editor over what you were reading, leaving the folder or the Changes button underlined above someone else's file. The strip never scrolls. **B is skipped whenever `activeIndex < 0`:** B's idea is "name the current file, demote the rest", so with nothing selected — the Changes list or the tree on screen — every tab demotes and the strip becomes a row of anonymous glyphs with no names and, since icon-only hides the close, no way to shut any of them. C answers that width honestly with one `…` chip listing every file by name. **`preferChip` skips B on a coarse pointer:** an icon-only tab is an anonymous square, so three open files became three identical glyphs and the row grew a second ✕ a thumb's width from the one that closes the panel — a finger gets the tab it is on plus the chip, and C keeps the project name when it fits (it is now reached with room to spare, not only under pressure). **One selected treatment for the whole strip:** a 2px underline under whichever of the folder (`gfp-title-selected`), the Changes button (`gfp-changes-selected`) and the active tab (`gfp-tab-active`) is showing. **And it is the ONLY treatment:** the per-tab `border-left`, the run's closing `border-right` and the folder's conditional edge are gone, because a box around every tab says "discrete cell" while an underline says "this one is current" — running both left the strip speaking half of each, which is what the owner named. Spacing separates the tabs now and hover gives the cell back under the pointer. The chip lost its edges with them. There used to be three answers on two opposite edges, and entering Changes lit two of them at once — `renderTabs` asked only `treeMode`, and `activateTab`/`openFile` painted the strip before `renderViewer` left Changes mode. The underline survives both themes by construction: it is an accent added to the strip's ground rather than a fill whose polarity has to be right twice. `e2e:changes` counts it (exactly one lit thing per frame). Viewer toolbar is three primitives: `.gfp-seg` / `.gfp-seg-on` (mode segments), `.gfp-action.gfp-icon-only` (bare bar-icon actions), `.gfp-action` (text buttons); Cancel/Save/⋯ sit in `.gfp-viewer-end` (`margin-left:auto`). Both `…` menus toggle on their own button (`beginMenu` + capture closer skips that anchor). A tree row's ⋯ is always visible and keeps its own width, so a name never runs under it (`.gfp-menu-open` + `aria-expanded` mark the row whose menu is open). On touch screens in a narrow window the panel is a page: named Files and Changes tabs, a file header with back, name and open-files count, and menus as cards that count as one Back step each (`openOverlayPanels()`). Touch keeps them in-flow. Tree-row context menu and the ⋯ menus (`openRowMenu`) offer **Open in default app** (files only, host-local), **Reveal in \<file manager\>** (host-local, label from `ui.revealLabel`), then **Copy relative path** (listing `/` form) and **Copy path** (absolute via `joinHostPath` of the scope cwd + `relPath`, desk separator — a backslash in cwd means Windows). Remote is copy-only with no leading gap. Directories skip Open in default app and lead instead with **Refresh this folder** (`refreshFolder` — drops the child container's `data-loaded` and re-runs `toggleDirectory`, so the folder re-lists without visibly closing). Copy needs no host, so the menu is never empty. No host round-trip. **Refresh (#134).** A listing is cached for the life of the scope (`state.tree`, `children.dataset.loaded`, the `scopes` map that outlives a project switch) and nothing invalidates it, so a file the agent just wrote is invisible until somebody asks again. `refreshTree` (`.gfp-refresh` beside the tree filter, shown only in tree mode — Changes re-reads on entry, after every git op, at turn end and after a panel-editor save, so it has no refresh of its own; lucide `refresh-cw`, icon-only) asks: the root **and every expanded folder** are fetched in one `Promise.all` and the DOM is rebuilt once from that map (`renderDirectory`/`makeTreeNode` take a `listings` map and paint remembered folders already open), so the tree never collapses-and-regrows and never flashes "Loading…" — the old rows stay and dim (`.gfp-refreshing`). Open tabs, filter text and scroll survive; a failed root listing keeps the tree and appends the reason (`.gfp-refresh-error`) instead of replacing it. It shares `state.rootLoad` with the first load, so the control is disabled while either is in flight and a second press cannot start a second listing; the dim/blocked state is `state.refreshing` — **per scope**, because the panel element is shared and a refresh still running on a project you left must not freeze the one you moved to (the adapters ignore the abort signal, so that wait is ~30s on remote). Which folders to re-list comes from `expandedPaths()`, read **from the DOM** by descending only into expanded nodes — deliberately not a remembered Set: bookkeeping kept beside the tree has to be corrected everywhere the two can diverge (collapsing a parent, a folder deleted on disk, a failed listing, a listing truncated before the folder appeared) and each correction was its own defect, whereas a folder inside a collapsed parent is never *reached* and one no longer on disk is not there to *find*. Hidden in the viewer (no listing on screen; the viewer's own Reload covers the open file), which is also why it may carry the trailing group's `margin-left:auto` — it is hidden only when a tab exists for `.gfp-tabs` to grow instead. The empty state offers the same cure where the doubt is (`.gfp-status-actions` → the folder's own refresh, or the tree's at the root). Reuses the existing `list` access call: no new frame, no capability flag, no version gate. Desktop and wide-browser mounts opt in to maximize (`mount.maximize` / `#desk-ft-maximize`, lucide `maximize-2`/`minimize-2`): panel takes the content row, chat hides (`desk-ft-maximized` on body), state is not persisted, Escape restores. The control hides while the panel is an overlay (phone / below the 899 dock breakpoint), where it would fight the already-full-viewport layout. **Changes (the git view).** A third body mode beside tree and viewer, reached from a branch button in the header carrying a badge of uncommitted files. `renderChangesList` caps DOM rows at 200 with an exact remainder; the snapshot and counts retain every file. `paintChangesButton` also sets `body.changes-unavailable` so existing turn cards lose their Open Changes link when git is unavailable. Remote mounts opt into `pollChanges` after a requestId echo proves safe correlation: status polls run every 30 seconds only while Changes and the document are visible, stop during git writes, and keep the machine awake through ordinary reply frames. Poll failures preserve the last data and drafts; `renderChanges` carries textarea selection and focus across successful refreshes. Desktop and legacy hosts keep their event and entry refreshes. **A reconnect is not a project switch.** Every remote snapshot carries an `initialState` and the relay replays `client-ready` to a reconnecting uplink for each surviving browser, so a waking machine re-asserts the cwd it already had; `setScope` gates leaving Changes, aborting and recomputing tree-vs-viewer on `switched` alone, and returns early while `changesMode` holds so `renderViewer` cannot leave Changes one line later. **An ABSENT scope is not a switch.** Every field the scope is built from coerces missing to `""` on the way here (`msg.cwd || ""`, `msg.activeCwd || ""` in chat.js), so a reconnect snapshot arriving before the host has rebound its workspace was indistinguishable from a closed folder — and `setScope` read it as a project switch, which left Changes for the tree and replaced the scope-state object, fencing the answer to the read already in flight. `setScope` now keeps the current scope when the next one is null (price, stated: close the last project and the panel keeps listing it until a real scope replaces it or the page is refreshed); `openChangeDiff`'s late-answer fence puts `diffLoading` down when `diffSeq` is still its own, since otherwise the flag the stuck “Reading the diff…” was drawn from was also `refreshDisplayed`'s proof that a request was still coming; and `showChanges()` re-reads the OPEN DIFF as well as the status, on the argument that entry already makes for the list — a snapshot older than this visit belongs to somebody else's moment. `chat.js` reads a second `initialState` on a mounted panel as the reconnect, abandons every remote file request the previous socket was still holding (no answer is coming, and until a reply proves requestIds are echoed these are serialized per key, so one swallowed read blocks the rest), and passes `reconnected` down so the re-read forces past the in-flight guard — safe because `loadSeq` discards a superseded read's late answer. Abandoning deliberately does not poison the key: silence across a reconnect is not evidence of a host too old to echo requestIds. That button is **named** (`Changes`, with the badge inline beside the word) wherever the strip is not `gfp-strip-compact`, and falls back to the glyph with a corner badge where it is — the same ladder the project title climbs down, and `collectStripMeasurements` reads the button as trailing width so A/B/C absorbs the extra by itself. One headline sentence answers "is it safe to walk away" (`changesHeadline` — conflicts, then uncommitted, then unpushed, then clean), a quiet branch line carries the remote's state (`changesBranchLine` — `No remote` and `Not on the remote yet` are deliberately different sentences, and `behind` is phrased as of the last fetch because the view never fetches), and a primary button whose label is the whole promise (`changesPrimaryAction` — `Commit and push`, `Push 3 commits`), which is why there is no dialog repeating it back. `changesCommitOnlyAction` adds a quieter **Commit** beside it on the same row (`.gfp-changes-action-row`), and ONLY where the primary would also push — with no remote or no branch the primary already says just `Commit`, and a second button saying the same thing is a choice with one outcome. The commit hint sits above the message in a minimum-height slot that allows wrapping. A refused push goes through `describeGitFailure` (`git-status.ts`), which reads the host out of git's own stderr: a credential failure or "Repository not found" on github.com becomes **Push needs GitHub. Connect it in Settings.** (the notice's action, Connect GitHub, opens Settings › Providers), any other host gets *Git could not sign in to <host>.*, a non-fast-forward becomes **The remote has commits you do not have. Pull before pushing.** (action: Ask the agent to pull), protected-branch, not-found and unreachable each get one sentence, and anything else keeps git's first line as the detail. Push uses Git's own authentication. On a clean pushed branch, Changes uses the primary action’s slot to show that it is checking for a pull request while `gitPullRequestStatus` runs for the displayed branch and commit. If the read times out, the slot returns to its ordinary state. `ChangesPullRequests` uses the Git remote's default branch and GitHub repository metadata and caches the result by checkout, branch and commit. `gitCreatePullRequest` requires full remote access and shares the Git write gate with desktop IPC. Create echoes the offered head repository, head branch, base repository, and base branch when present. The host checks them against the live destination alongside the checkout and remote commit, and asks the person to review Changes again if the destination has moved. Its single draft POST uses the GitHub CLI's existing sign-in through `gh api`. A linked page requires `gitPullRequests` and opens the returned GitHub link in its own browser. **Ask agent to pull** also sits on the branch line whenever there is a remote and a branch; both routes call `ui.askAgent` (`appendComposerText` in `chat.js`; the desktop mount reads it from `window.__grokFilePanelAskAgent`) with one fixed sentence, close the panel overlay first, and never send. It is spelled out rather than left as a bare `Commit`, which beside `Commit and push` is distinguished only by what it does not say. Commit includes every changed file. Use the editor or Git to commit a subset. T3 Code lands in the same place from the other direction (its one action chains commit, push and PR, with a separate plain Commit beside it). The two actions a label cannot make safe get one: discarding a file, and pushing the default branch. Unpushed commits are listed only when nothing is uncommitted — two lists of unfinished work at once is the duplication this view exists to avoid — and the badge counts files only, never files plus commits. Discarding is reachable ONLY from inside a file's diff, so the irreversible action requires having looked. The diff is painted with chat.css's own `.tool-diff-region` / `.tdl*` and `--tdiff-*` palette, so a diff here is the same object as a diff under a tool call rather than a second design to re-tune per theme — and each row's `+N −M` takes that palette's green and red too, because the same two numbers are green and red on a tool row and on the turn's *Changed N files* card. So do the **total** beside the headline (`changeTotalLabel`, summed over the files that carry counts, silent when none do — untracked files have null counts by design) and the **open file's own diff header**, which said the word and not the size, so the size of what you were reading disappeared the moment you started reading it. `appendCountLabel` is the one place that pair becomes DOM. Naming a new branch is a field in the panel, never `window.prompt` (Electron does not implement it, so the desktop app would have shown nothing at all). Gated on `gitEnabled()` — Coding purpose only, the same progressive disclosure as thinking traces and tool detail — which also means a Knowledge-work session never spawns git. Screens + assertions: `npm run e2e:changes`; behaviour: `test/changes-view.dom.test.ts`. |
| `media/syntax-highlight.js` | The file panel's syntax highlighter — hand-rolled and dependency-free because a CDN highlighter cannot load under our CSP and vendoring Prism would put ~200KB in the vsix and every phone page load. Seven rulesets (c-family, `#`-comment, sql, css, markup, json/yaml/toml/ini, diff) over ~60 extensions; `languageForPath` resolves by basename then extension, returning `""` for anything with no ruleset so the caller paints plain text rather than guessing. `highlightCode` is the ONLY function turning file bytes into markup — it escapes on both paths (inside a token and between tokens), and above 256KB it returns plainly-escaped text so a phone never runs seven alternations over a 2MB file. Deliberately approximate: a miscoloured token costs nothing because none of this touches a byte that gets saved. **Rule regexes must use non-capturing groups only** — rules are merged into one alternation and identified by group index, so a stray capture silently shifts every later token type; `test/syntax-highlight.test.ts` asserts that mechanically, along with the load-bearing invariant that stripping the markup reproduces the source byte for byte. Loaded before `file-panel.js` in `getHtml()` and, on the relay, ahead of the panel there too; the desktop preview overlay also reads `GrokSyntaxHighlight` at click time (`languageForId` / `languageForPath`). **Vendored** like the rest of `media/`, so a change here needs the relay's own sync step before its clients see it |
| `scripts/install.{ps1,sh}` | Auto-detect a code-compatible CLI (`code` → `code-insiders` → `cursor` → Antigravity), build .vsix, install; optional CLI arg / `-Cli` / `CODE_CLI` targets a specific IDE; `-All`/`--all` installs into **every** detected known IDE in one run (build once). `install.ps1` rewrites `REMOTE_RELAY_URL` to the staging relay from `.env` and sets `GROK_ALLOW_STAGING_RELAY_VSIX` so that local vsix can build; `scripts/check-production-relay.mjs` (`check:relay`, on `prepackage`) refuses `npm run package` unless `REMOTE_RELAY_URL` equals `PRODUCTION_RELAY_URL` in `src/remote-frames.ts` |
| `scripts/uninstall.{ps1,sh}` | Uninstall `PawelHuryn.grok-vscode-phuryn` (same optional CLI targeting + detect chain) |

Remote reconnect and cold `session/load` history flow through the pure `bracketRemoteSnapshot`: the host keeps up to the last ten real user messages and can trim the window further at prompt boundaries toward its 8 MiB replay budget. The newest turn and current live delegation cards stay intact even if together they exceed the budget. `remoteDelegatedWork` folds the session's lifecycle frames before cutting the history, using the attached client, terminal outcomes, process exits, revision order and observed child identities. A workflow whose current running or paused rollup was cut is seeded once with `runProgress`; an observed background subagent whose launch was cut gets a compact `subagentUpdate.snapshot` keyed to its original tool and child IDs. A retained Grok subagent launch also gets its live observation reapplied. The snapshot field is additive and its presence drives the renderer. These frames do not count as transcript history events. Settled work in the discarded prefix stays discarded. All four remote snapshot callers use the same path. Plan and permission coordinates are filtered and re-based to that window. During a cold load, `emit` keeps buffering and posting live to the local VS Code webview but suppresses the remote leg until replay finishes; a second overlapping load on the same `Session` joins the first (`runExclusiveHistoryLoad`) so that gate cannot drop mid-replay, and observes that load's outcome. The browser then receives the retained transcript in one additive `historyBatch` frame inside `historyReplay` brackets. A client attaching mid-load can read the idle preview while it waits for the completed snapshot. It never receives the partial load. A remote `resumeSession` that misses the on-disk catalog while the first boot pass is still running (`runFirstBootScan`: repo catalog AND the deferred session-list, not `postRepoCatalog` alone) waits for that pass — bounded by `FIRST_BOOT_SCAN_WAIT_MS` (~8s) so a stalled boot cannot hang resumes — then retries the lookup; every resume refusal carries additive `error.resumeFailed: { id }` so the browser outbox can fail closed.

Pure modules (`acp-dispatch`, `auth-recovery`, `protocol`, `chips`, `prompt-builder`, `queued-send`, `slash-filter`, `mention`, `grok-config`, `cli-locator`, `npx-locator`, `open-timing`, `sessions`, `plan-gate`, `plan-restore`, `grok-primer`, `file-ref`, `file-upload`, `plan-review`, `mode-prefs`, `view-move`, `voice`, `session-pool`, `worktree`, `rewind`, `feedback`, `run-progress`, `mcp`, `mcp-tool`, `mcp-connectors`, `webview-helpers`) were split out specifically so protocol behavior can be unit-tested without spawning processes. (`session.ts` is a state bag plus the start-intent helpers `decideSessionStart` / `turnIsInFlight` / `runExclusiveHistoryLoad`; `protocol.ts` is pure types + two runtime arrays.)

### Uplink recovery

`RemoteUplink` gives each socket 30 seconds from connection start through
the relay's `self` frame. Once admitted, it watches for silence only if the
relay has sent a WebSocket ping on this connection. Any ping or message
renews the 90-second deadline. Both deadlines allow one extra second to
process buffered traffic after sleep. Expiry terminates the socket and the
existing close handler reconnects with backoff.

### Cloud host updates

`CloudHostUpdate` runs on cloud machines with a restart-safe BOOT script and
on personal servers installed with the Linux service. It uses the installed
AppImage asset record and relay release metadata. A
required update waits for every session's turns, setup, pending approvals and
questions, plan reviews, and queued sends. It also waits for running agent
commands, pending follow-up replies, live children, sign-in, admitted host
work, live workflows, and 90 seconds of quiet
after the last agent event. A workflow stops blocking after 30 minutes without a
report. Routine admission spans the window claim through its recorded outcome,
and only a started turn can count as ran.

`cloudHostBusyReason` supplies both the automatic restart check and the reason
shown in the remote banner and Settings → About. The host publishes only when
the reason or another field in `cloudHostUpdateState` changes. On cloud machines, presence of
`busyReason`, including a null value, advertises immediate restart. A full
remote can send `{ type: "cloudHostUpdate" }` to start the handoff immediately,
including during work or while an automatic update is queued. The client warns
about interruption before the press. With an older host, the client explains
the idle wait and offers **Request update** only before the update is queued
or after a failure.

On personal servers, `server: true` means **Update now** also waits for the
same idle conditions as a required update. The service passes
`GROK_SERVER_UPDATE_DIR`. Older launchers identify the installation by
`APPDIR` under `~/.local/share/afk-pilot-server`. The host reads `asset`,
records the attempt beside it, clears `host-checked` and `agents/*.checked`,
and quits after publishing the restart. The service refreshes the app and
agents on start. There is no cloud maintenance hold. If the previous version
returns, the phone shows which version is running and offers a retry.

The cloud handoff closes admission to new work, saves each conversation's queued
sends as its draft (`rememberQueuedDraft`, handed back by `restorePersistedDraft`
when the conversation opens again), flushes maintenance and updating frames, and
atomically saves `{ target, at }` in
`$HOME/afkpilot/.afkpilot-host-update-attempt`. It removes the stamps
`$HOME/afkpilot/.afkpilot-host-checked` and `$HOME/.afkpilot-agents-updated`
through `removeCloudHostUpdateStamps`, then `Host.exitCloudHost` calls Electron
`app.quit()`. BOOT handles installation. An unfinished attempt
delays automatic retries for one hour; a full remote can request a new handoff
during that hour. A failed handoff step cancels the restart and publishes
`failed`.
Reaching the recorded target clears the attempt. The browser remembers its
request and checks the installed asset version when the host returns.

### Session pool (Agent Dashboard)

The sidebar runs a **pool of live sessions** (one selected backend process each) with one `focused` (the one rendered). Each session's state is a `Session` (`src/session.ts`); the sidebar holds `focused` + a `Set<Session>` `pool`. **Re-focus is lossless**: every session buffers the webview posts that built its chat (`Session.buffer`), so `focusSession` is `clearMessages` + replay of that buffer — no grok reload, no kill, even mid-turn/mid-approval. The webview (`resetForNewSession`) marks existing transcript nodes `data-pending-clear` instead of destroying them; `appendTranscriptChild` drops those nodes in the same task as the first replacement, and `flushPendingTranscriptClear` does so on the next animation frame if none arrives. `body.identity-restoring` suspends that next-frame flush — a restore is already in flight, so wait for the class to lift (`syncIdentityRestoreHold`) and flush then only if nothing replaced the nodes. While a conversation is still on screen (`welcomeHoldActive` — pending-clear or not, so a remote snapshot's `initialState`-first order cannot stamp the empty state before `clearMessages` marks the nodes) or `body.identity-restoring` is set (a cold load of a remembered conversation, when the welcome starts visible and there are no `.msg` nodes — hide it, do not stamp), the welcome stays hidden and unstamped (`pendingWelcomeReveal`) and the title, worktree flag, in-progress rename, composer focus, and the reader's pin stay put (`pendingSessionChromeReset`) — a resync must not blank the name, steal focus, re-pin to the bottom, or paint Starting / Loading conversation / Connected over a conversation that is about to reappear. Desktop launch still lands the caret once (`takeDesktopLaunchComposerFocus`: first focused window-focus or the first settled `historyReplay` of this document) so a restored conversation is ready to type into; a later resync of an already-open surface does not, and VS Code never takes this shot. A replacement drops those holds; only the empty-state flush applies them (`resetSessionChrome`, including the pin). A held resync that turns out to be a different conversation re-pins and focuses from `sessionName`. Clicking a *cold* session (no live process — reaped or pre-window) loads it from disk into a fresh member (`openSession`); a live one re-focuses instantly. Two guards keep it safe: a **per-session `gen`** (bumped only when *that* session's client is torn down, captured by handlers when wired) so a backgrounded session's in-flight events aren't judged stale when focus moves; and **session-scoped `emit(session,…)`** (buffers, then forwards to the focused view, the conversation's bound editor tab or desktop chat, and remote viewers) vs UI-wide `post(…)` (chat states, sessions list). See [chat row state](#the-session-pool-agent-dashboard) for `pushDot`, `sessionDot` and persisted unread flags. **Reaping** is the pure `selectReapable` (`src/session-pool.ts`): an **idle TTL** (untouched ≥1h, swept every 5 min) + an **LRU cap** (~8 live; least-recently-used eligible evicted past it), but it **never** reaps the focused or a `working`/`needs-you` session (so the cap can be exceeded when everything spare is busy, by design). Opening a reaped session reloads it from disk while the [idle preview](#reading-a-chat-while-its-agent-starts) is readable where available. Recency (`Session.lastActiveAt`) is stamped on create/focus/made-busy via `touch`. **CLI-update guard:** the explicit *Update Grok Build CLI* action (`updateGrokCliOnDemand`) confirms before tearing the pool down if any session is `working`/`needs-you`; the silent update never stops a chat. Per-workspace scope. The impure `voice-recorder`/`voice-streamer` (ffmpeg spawn + STT fetch/WebSocket) are smoke-tested manually via the `research/voice-*.cjs` probes (`voice-stt-probe`, `voice-e2e-verify`, `voice-stream-probe`, `voice-stream-verify`, `voice-cost-probe`).

**Empty-session cleanup (#24, #97).** Two mechanisms, and the split matters. `parkFocused` / `parkRemoteSession` use `hasHistory === false` to delete an untouched session's on-disk dir the moment the user leaves it, where the provider supports deletion; Muse history and protected drafts are retained, and so is a source chat while its managed worktree is being created for its first send. `sweepEmptySessions` covers what parking cannot reach — a window closed without a prompt, a crashed host, a remote tab that vanished — and runs on activation and after every new/opened session, scoped to that session's repo. It deletes only when `isEmptySession` confirms **zero real user queries** in `chat_history.jsonl`; that content check is authoritative regardless of `num_messages` (an agentic legacy primer turn could balloon past any gate), and `EMPTY_PRIMER_MAX_MESSAGES` now gates only the no-content title fallback. **The predicate used to require our hidden primer, which made it a silent no-op for every session created after v2.2.0 retired it** — that is #97, and the lesson is that a compatibility check keyed on a thing we stopped emitting stops being a check at all. Guards, each load-bearing: live sessions, sessions with a load reservation in flight, renamed, pinned, worktree-bound, `session_kind: "subagent"`, an unreadable (as opposed to absent) history file, and anything newer than `SWEEP_MIN_AGE_MS` (30 min). That last one is sized for the case this process cannot see: **another VS Code window's live sessions are invisible here**, so the delay — plus the fact that only a zero-user-message session is ever swept, and grok re-persists it on its next turn — is what bounds a cross-window delete. It costs nothing, because an orphan is stamped when its window opened and is already old by the next activation. `historyIsIntelligible` is the other interlock and the more important one: "no real user queries" is evidence of emptiness **only if the file could be parsed at all**, because a reader that skips what it doesn't recognize cannot tell "nothing was said" from "grok changed the format" — without it a single CLI schema change turns the sweep into a shredder that finds every session empty. `provenNonEmpty` caches the ids a repo has already cleared so repeat sweeps cost a readdir plus stats, not a re-read of every summary. The newest-`SWEEP_SCAN_LIMIT` slice is joined by every `indexSessions` entry with `hasTranscript === false` (summary-only, no `events.jsonl`) so old probe leftovers cannot hide behind 300 newer conversations. **Verify a predicate change against a real store before shipping it** (`isEmptySession` over `~/.grok`, reporting rather than deleting): the pre-ship dry run covered 1435 sessions and had to show zero candidates carrying a real title or any user query.

**Grok credential probes must not create project history.** `reprobeProviderCredentials` still calls `session/new` (that is the observation), but in a scratch cwd, then `removeSessionFromDisk` after `dispose`. Grok has no ACP `session/delete` (`AcpClient.deleteSession` always throws for that provider); a workspace-cwd probe left a summary-only "Untitled" directory the catalog listed and the CLI could not load. Codex/Claude probes already use scratch + ACP delete. `clearAllSessions` disposes ownerless live pool members in the repo **before** deleting directories (same reason as `deleteSession`) and refreshes the local rail preview.

**History row names (#96).** Grok `session_info_update.title` feeds the existing `sessionTitle` handler. `Session.agentTitle` supplies the live rail, project previews and header before the CLI flushes its summary; `customName` always wins. Precedence is `customName` → live agent title → grok's own title (`cliSessionTitle`: `session_summary`, else `generated_title`, both rejected when primer-derived) → `autoName` → `Untitled (<date>)`. `maybeGenerateTitle` writes the truncated first user message to **`autoName`, never `customName`** — a name the user typed and a name we guessed are different claims, and writing the guess into the rename field made it permanent, so the CLI's own title for the same session could never surface. Sessions named before this keep what they have: an auto title already sitting in `customName` is indistinguishable from a rename, and guessing wrong there would discard names people typed. `autoName` is stored through `capAutoName` (`AUTO_NAME_MAX_CHARS` 120, whitespace-collapsed, nearby word-boundary cut) at every write and again inside `updateSessionMeta`; `PersistedState` caps every stored `autoName` on load and writes once if anything changed, so a fat disk copy cannot rebase back in. `customName` is never touched.

**Running-work line.** `Session.startup` derives from the CLI-update wait for sessions stopped by a Grok, Codex or Claude update (`updating`), `initialized`, history replay and startup busy lock. The transient `startupStatus` frame and `sessionUiSnapshot` carry the current stage and elapsed duration to the focused desk and the phone holding that session, including during replay. Grok `_x.ai/session/setup` contributes only the mapped detail while opening; other providers use the same host stages. The renderer gates startup on frame arrival, shows seconds at 3 s and the plain delay message at 20 s (45 s for DeepSeek, never for `updating`, which routinely takes minutes), and offers `showLogs` only on a desk advertising `showOutput`. `runningWorkRow` puts each source in one absolutely positioned line above the composer. Priority is reconnect, cold restore, worktree progress, startup, then a legacy busy welcome. The transcript reserves the gap at rest regardless of which source is active. The in-turn working row remains in the transcript. Once any `startupStatus` frame has arrived (a null one included), the welcome panel hides Starting / Connecting / Loading conversation / Connected, including a Connecting the relay shell painted before the host answered; before the first frame, and on an older host that sends none, busy welcome copy appears in the shared line and the idle version remains below the logo. It keeps errors, sign-in and update offers. "Updating Grok Build CLI" is hidden while startup shows a stage. The Windows pre-launch update shows `updating`. Background updates send no startup stage or welcome message. Machine wake hides startup. Readiness and teardown clear it. Live frames carry a rising, clock-seeded `seq` and the renderer drops one older than a frame it already handled, because an "opening" delivered after its clear once left the startup status and a disabled Send up until the next start; snapshots omit `seq` and always apply. Text typed into an empty composer while a conversation loads stays with that conversation when its identity arrives after the transcript, merged after any saved draft; a parked draft (`restoreComposer.draft`) is appended beside typed text unless the composer already holds it.

### Message times

The open session buffers the host's send and finish times in optional `timestampMs` fields. On a cold load Grok supplies its timestamps and DeepSeek supplies message and turn-end times. The Claude and Codex adapters replay reply IDs without wall times. Alongside the saved fork points, `SessionMetaOverride.replyTimes` keeps up to 200 settled reply IDs with their finish times and, for an unambiguous send, its time and a digest of the reply ID and prompt. No message text is saved for this. A matching replayed reply carries its time and can supply `promptTimestampMs` only if the prompt matches as well. A missing time stays blank. Older hosts and pages can omit or ignore these fields.

### History pagination

`mergeProviderHistoryPage` fills the remaining page slots from the visible adapter rows and advances the adapter cursor to the last row it sent. A page with only adapter rows can leave the Grok offset unchanged.

`buildSessionsList` authorizes the requested cwd before any provider is touched, so a stale or closed remote binding cannot schedule an adapter scan or read/update its cache. The webview auto-requests successive pages while an open list is empty or underfilled, stops at overflow/exhaustion (or a repeated cursor), and keeps an explicit **Load more** button; it never shows `No sessions yet` while `hasMore` is true.

**A 30-day horizon** (`HISTORY_HORIZON_MS`, `withinHistoryHorizon`) limits the Recent feed, project lists and history search by last activity. Grok checks the legacy stat mtime or the unified metadata timestamp. The combined history list checks adapter `updatedAt`, and an old row gets no metadata of its own from being listed. Adapter caches, including Antigravity's catalog, retain older rows for Pinned and chat mentions. The composer's `@` search also reads older Grok summaries on demand.

The history popover loads sessions **one page at a time** (`SESSION_PAGE_SIZE = 100`, newest-first) so it stays responsive with thousands of sessions on disk. The cost of the old behavior (read + `JSON.parse` *every* `summary.json` on every open, then render every row) grew linearly and stalled the popover at scale.

**The project list is the person's choice.** On VS Code the rails draw `displayedRepoEntries`: the catalog rows for `chosenProjectFolders` (open workspace folders, `grok.extraProjectFolders`, the one-time `grok.autoProjectFolders`, and any pinned, coloured, marked or archived folder), plus the folder in use so the selection names a row; every chosen row but the open folder is `added` (removable). The catalog itself stays whole: it is the authorization set and what conversations resolve against. `initializeProjects` runs once (`grok.projectsInit`) with `foldersWithRecentSends` (`project-init.ts`: send-time sessionMeta only, last 30 days); `rebuildProjects` (`grok.rebuildProjects`) clears and reruns it. `maybeAskToAddProject` sends `projectPrompt` on the first send in a conversation whose folder is not chosen; `addToProjects` / `answerProjectPrompt` answer it from any view, and only a folder the host offered is accepted. Recent rows carry `addableCwd` for the same add. Desktop and cloud keep their open-folder list.

**Chats on a narrow touch browser.** The top-level page supplies `grokPhoneNavigation` for the renderer. The list and Projects reuse the rail catalog, search, row actions and status painter. The chat and its composer stay mounted while hidden. Opening Chats or starting New cancels dictation. A desktop replay that names the same chat keeps dictation running. The box hides during search. The project row opens the New picker when a choice is available. Without a known destination, the picker keeps the requested action through project selection. Text and the arrow focus the real input in the gesture, even from a read-only parent. For voice and Add, `pendingNewOpen.afterOpen` waits for the bound draft, rendered chat and named checkout to agree before clicking the chat’s own control. At that point Add can attach a photo before the refreshed chat list arrives. Back or an accepted alert tap cancels a waiting action while draft binding can still finish. The chosen project owns the New draft from that gesture through refusal, timeout or reload. On a capable host, Send waits for the draft reply and a matching checkout in `sessionName`. The list uses the selected project's rows when the host has no recent catalog. Wide rails, split panes and editor views retain their own selection and navigation.

**What the shared rail opens, and what it fetches** (`media/chat.js`, desktop and phone/web): `railRepoExpanded` reads the viewer's own choice (`railCollapsed[key]`: `true` folded, `false` opened, kept in `grok.remote.railShape`), else opens the selected and live projects, unavailable ones, the first `RAIL_OPEN_BY_DEFAULT` available projects and, while that group is open, Project Archive's. Folding is display only: after the one capability probe, `requestRailPreviews` asks for every available project's list, folded or not, as the VS Code Projects view does, because the archive age rule needs a project's own rows (`toggleRepoExpand` still asks for a project that opens with no list yet). An unanswered preview is re-sent once before the section shows "Couldn't load" and its Retry (`armRailProbeDeadline`). A project you opened is exempt from the archive age rule, so it does not move under the cursor, and so is the project a new chat is being made in, for that transition. Rail opens wait `RAIL_TRANSITION_TIMEOUT_MS` (10 s), or `RAIL_TRANSITION_ACKED_TIMEOUT_MS` (10 min) for a resume acknowledged with `sessionOpening`. New waits `RAIL_NEW_TRANSITION_TIMEOUT_MS` (60 s) and re-arms that timer only when `expectsDraftReply` and `busyLocked` are true, with a ten-minute cap measured from the click. On older hosts or once the startup lock clears, the ordinary New watchdog applies. The VS Code Projects view (`media/projects-rail.js`) holds its first draw of Projects and Archived for up to `RAIL_PLACEMENT_HOLD_MS` (4 s) while a project with no stored choice has no rows yet, so a quiet project does not appear in Projects and then jump to the Archive.

**Scope — the selected repo.** `discoverRepos` (`sessions.ts`, pure) reads legacy cwd catalogs and unified workspace metadata, rejecting temp roots and both worktree storage roots (a worktree isn't a checkout you choose between). `postSessionsList` indexes the selected repo **plus the worktrees belonging to the same checkout** (`sessionCwdsForRepo` uses the selection's nearest git root when available, otherwise its exact catalog cwd, then `worktreeCwdsForRepo` requires equality with recorded `sourceGitRoot`; `mergeSessionIndexes` combines their catalogs) — this keeps a selected subdirectory and its repository's registered worktrees together without letting an independent nested checkout inherit its parent's sessions. A worktree whose parent identity cannot be established is excluded. `trustedCwds` (the workspace root) bypasses the managed-worktree exclusion so the selection always names a catalog row, or `clearAllSessions`/`selectRepo` would silently no-op. The chat picker (`#repo-btn`) is shared by desktop and remote; VS Code uses its separate projects rail and, because the relay serves a client that can outrun the installed extension, the chip appears only once a `repos` frame has arrived — an older host that never sends one shows no chip rather than a dead control. Selection and active conversation are **per browser tab**: `RemoteClientState` maps the current opaque relay client id to its cwd and `Session`; live chat/session UI/voice messages target only that id. `media/chat.js` stores `{repoCwd,id,cwd}` in device-scoped `sessionStorage`, clears it only for an explicit repo/New choice, and posts `selectRepo` + the existing `resumeSession` after each reconnect snapshot. That reconnect restore omits `resumeSession.claim`; only an explicit user action (rail/history/pinned/Continue here) sets the bit. A claim of a conversation another remote tab holds transfers the same live `Session` object (`transferRemoteResume` in `sidebar.ts`) and tells the previous holder with additive `error.code: "session-superseded"` — no cold-load, no second ACP process, and `this.focused` is left alone so a desk-visible session is co-attached. A non-claim resume of a held conversation is still refused (older clients that never set the bit behave as before). Session-bound messages from a tab with no active mapping are refused (`REMOTE_REQUIRES_BOUND_SESSION`) rather than adopted or created. The host attaches a resume to an ownerless live pool member (no duplicate process), cold-loads it only when absent, and visibly refuses a missing/deleted session. A desk cold-load reservation is not stolen: the claim waits for that load and then attaches to the live conversation (`reserveBehindInFlightLoad`). **Ownership follows the live composer, not focus:** every live session created or adopted by the VS Code dashboard remains locally owned while backgrounded; a departed remote client's member becomes ownerless and reclaimable. Resume transitions serialize by Grok session id; New serializes by client id, while turn/control traffic remains unlocked. The local VS Code webview keeps its independent workspace-root `focused` session. Remote cwd-bearing actions remain gated by `allowRemoteRepoTarget`; roster reconciliation deletes departed client ownership without disposing the pooled session so a new relay id can reclaim it. Pins remain global metadata, while the selected row is per tab.

**Two disk primitives** support paged history (`listSessions` serves callers that need the whole list):

- `indexSessions({fs, grokHome, cwd})` merges legacy activity file stats with unified metadata ordered by `updatedAtMs`.
- `readSessionEntries({fs, grokHome, cwd, ids, overrides})` reads legacy `summary.json` for the requested page, reuses unified metadata from the index, and applies AFK Pilot name overrides.

**Host orchestration** (`postSessionsList` in `sidebar.ts`). `buildSessionsList`, `buildGrokSessionsList` and `buildRepoSessionsPreview` return synchronously. Project selection, remote snapshots and delete-neighbour selection use the same lists. Adapter visibility comes from the marker cache. Grok checks summaries until it fills the page and finds a visible successor or exhausts the index. `readEntriesCachedMulti` reuses legacy rows by activity mtime and rebuilds unified rows from the metadata read by the index. Adapter marker reads are asynchronous and concurrent requests for the same id share the read. The per-project adapter cache holds the complete listing. That cache is filled for every project by one listing per provider (`listAdapterHistory`), at most once per ten seconds per provider (a project never listed bypasses the ten-second interval). A first result or a change to rows or metadata refreshes Projects, pins and Recent, and republishes previews for changed folders. Recent-triggered Projects publication yields between surfaces. For the listing itself, Codex (whose `session/list` takes no cwd) and Antigravity (both paged CLI catalogs and the older sidecars) are read once and split by the same exact-path match a single project's listing applies; Claude and Muse are still asked per folder inside that listing, because Claude's unscoped listing omits rows its scoped one returns and Muse matches folders itself. The host checks for a visible successor before setting `hasMore`. The `total` field counts confirmed visible rows, a lower bound while more pages remain. Grok-only `nextOffset` counts consumed disk slots. Mixed pages use `providerCursor.grokOffset` for disk slots and `nextOffset` for the number of rows sent. Codex, Claude and Muse adapter `updatedAt` is stabilized into `SessionMetaOverride.activeAt` on first discovery; only send advances that host clock optimistically, with turn end reasserting and delayed preview refreshes rechecking the final order. It posts `{type:"sessions", entries, activeId, dots, offset, total, hasMore, nextOffset, providerCursor, query}`. **Search** runs on the host. A non-empty `query` warms the Grok summary cache and searches visible rows across the full history window. The cache is invalidated on `rename` (changes displayName without touching mtime), `delete`, and `clearAll`. **Live-session synthesis.** A brand-new session can have no provider row yet. `liveSessionEntry` supplies its name and provider until the next listing includes it. Live-only Grok rows are added to the first unfiltered page. Adapter chats join their provider list before paging. The cursor advances only over consumed rows.

**Webview** (`media/chat.js`): `offset === 0` replaces the list, `offset > 0` appends (de-duped by id); a scroll-near-bottom listener requests the next page (`hasMore`/`sessionLoading` guards keep it to one request per boundary); the search box posts a **debounced** (180ms) `listSessions` with the query; a host-driven refresh that arrives unfiltered while a search is active triggers a **sticky-search** re-request so the filtered view isn't clobbered. The "Clear all" footer shows when any non-active session exists (loaded *or* on a later page, via `total`). **Popover positioning:** `positionDropdownPopover` **right-aligns** the popover to the panel edge (`right: 6px`/`left: auto`) and grows it leftward — width-independent, no measurement. It **caps min/max width to the panel** (`min(360|280, parentWidth − 2·EDGE)`, overriding the CSS `min-width: 280px`/`max-width: 360px`) so a long chat name **ellipsizes** in a narrow panel instead of overflowing. **Resize/hide:** a `window` `resize` listener re-fits it live while open; a `document` `visibilitychange` listener `closePopovers()` when the view is hidden (a resize while hidden fires no event, so close rather than reappear stale).

**Perf simulation of the disk primitives** (`npm run test:perf`, `test/sessions.perf.ts` via `vitest.perf.config.ts`) — opt-in, out of `npm test`/CI. At N=5000 it asserts the op counts: first open drops file reads from **5000 → 100** (~98%), steady-state re-open is **0 reads** (mtime cache), search warms once then **0 reads**, with a modeled-latency projection (~3500ms → ~315ms) and an in-memory timing. The model counts one successful stat per indexed folder and one per summary read. This simulation measures a fixed window of 100 summaries. The host also checks hidden rows and a visible successor.

## Worktree sessions

The desktop app and VS Code offer **Worktrees** in Coding settings, off by default. A new composer for a Git project gets its **Where** choice from `desktopWorktreeState` and remembers it per project. With a mouse, the desktop and linked browser's new-chat Project button names both the project and location when Where is offered. Its menu lists Where, then the searchable projects, with a check on each current choice. The Where descriptions explain which copy the agent edits. Selecting Where keeps the menu open. VS Code and browser split panes retain their standalone Where button. On narrow touch layouts, the Chats box and the empty chat use `hasProjectChoice` to offer another available project or an advertised way to add one. The Project sheet shows project choices, then Where when available, then **Or add a project**. Create and clone have no draft ID, so the original project keeps the unsent text. A later explicit New cancels the pending open even in the same project. The new folder still joins Projects. Picking Where keeps the sheet open. **All projects** opens the searchable list within the same Back layer. Picking a project on either page closes the sheet immediately. The composer blocks a second switch until the new chat binds. A refusal before the host's clear leaves the previous project and draft in place. Changing conversations dismisses the sheet. A Where pick belongs to the unsent chat, including across provider restarts. A composer project switch includes the picked `where` in `selectRepo` with `newSession: true`. The host validates and remembers it for an eligible destination before opening or reusing the empty conversation. Its `desktopWorktreeState` options precede the draft-binding reply, including on reuse. Without a pick the destination keeps the one remembered for its project. Older hosts use their remembered Where and advertise it through the same options. The combined menu scrolls as a whole when fewer than two project rows would fit. The visible controls stay disabled while the empty chat starts on its first message or prepares its first worktree prompt. While a New request waits for the host, the open conversation's project is still unknown and the controls can be hidden. They disappear when the conversation has messages. Worktree creation, copying and startup share the running-work line and retain Cancel where available. The project rail identifies managed worktree conversations. On the desk, `canEnable` lets the command and worktree tips open the switch. On a linked tab, `remoteOptions` advertises the same picker when the host is the desktop app or a cloud machine and `canChoose` is true. VS Code leaves the picker to the desk, where the new window can request Workspace Trust. Typed and dictated first sends share the Where choice. A send to a new worktree chooses a branch name from the message and creates the checkout with cancellable progress.

On desktop and cloud hosts, an accepted first send can start in the background while its project is authorized. `onDesktopWorktree` keeps the source out of empty-session cleanup during setup and checkout creation. It shows the result in the originating view if that view still shows the source. Otherwise the working chat appears in history while the view stays on its current conversation. The first send takes the open-editor context from the moment of Send, and names it, project attachments and file mentions as they are in the new checkout, even when the project starts below the Git root. Selected lines keep the text the person selected, and a file the checkout does not have is named by its original path. The transcript keeps the text as typed. A refused frame, checkout failure or startup failure leaves the draft editable. The desktop source view parks a first prompt separately while its worktree request runs. Terminal success spends that draft even after navigation, and a refusal returns it to New in its project. A linked first prompt attempted while the machine is unavailable also stays editable. The text survives the host binding a chat on reconnect so it can be sent when the host is ready. In VS Code, leaving the composer before the window handoff keeps the draft there. At the desk, **Continue in a new worktree** passes the earlier transcript to the new chat and can move the project's uncommitted changes. A conversation already in a managed worktree continues in place.

[ManagedWorktrees](../src/managed-worktrees.ts) runs Git on the host. It checks out the selected project's HEAD on a fresh branch at `~/.afk-pilot/worktrees/<id>/<repository-name>`, copies the configured ignored files and reports cancellable progress. It follows the checkout's `.git` pointer and checks Git's backlink and its own marker before using a checkout. Local Settings lists managed worktrees and their sizes. Removal keeps the branch. Moving changes uses the project's staged, unstaged and untracked files and restores them to the project if the handoff is withdrawn.

Desktop and cloud hosts advertise `capabilities.remoteWorktreeManagement` to linked Settings. Listing needs read access. Removal requires full access and confirmation in the requesting browser. The host resolves the selected authorized catalog project to its Git root and scopes both requests to that root. `remoteManagedWorktreeList` carries the opaque managed ID, project basename, branch and change status, and correlates the reply to its requester. Local Settings still owns the storage path, branch prefix and workspace trust. Each VS Code worktree window has its own host and can verify only its own live conversations. The desktop and cloud host checks attached and working sessions, waits for idle parked sessions to exit, and rechecks authorization before removal. Git removes without force and checks untracked files even if ordinary status hides them. The confirmation explicitly includes deleting Git-ignored files. Older hosts that omit the capability leave the phone list hidden.

The desktop Changes panel follows the live session cwd. Linked tabs keep the project selected in the rail and use the checkout from the host's session-scoped `desktopWorktreeState.remoteFileCwd` for Files and Changes. Its value keys the panel's tree, files, diffs and branch state. `resolveRemoteFileRoot` compares the claimed cwd to the tab's bound session and uses `ManagedWorktrees.checkoutAtSync` to verify its recorded ID, Git registration and ownership marker. The checkout must belong to the selected catalog project's Git root. An unavailable or mismatched managed worktree refuses file and Git operations, including requests claiming the project folder. Ordinary and legacy Grok chats retain their selected-project root. Older hosts supply no `remoteOptions` and the client keeps its existing path.

VS Code uses `vscode.openFolder` (with canonical local path and `forceNewWindow: true`) to open a separate window without replacing the parent project window, or switch to the existing window when that checkout is already open. [The window handoff](../src/worktree-window-handoff.ts) keeps the first prompt, continuation, or resume request next to the checkout outside the repository. An already-open worktree window watches that directory via `watchWorktreeWindowHandoffs` (`fs.watch` with re-check on concurrent events) so resume handoffs switch to or reveal the requested conversation in place without starting a second window; post-delete neighbour selection and cold-start reopen skip managed worktrees belonging to other windows, and source-window rail clicks skip `revealChatView` after handing off. Cancel and timeout compete for the same exclusive claim as the destination. A withdrawn request returns the original draft. If the destination already claimed it, the target window owns the session. A successful first send clears the source composer and reports the new window there.

With VS Code's default Workspace Trust settings, a new checkout opens in **Restricted Mode** and VS Code disables AFK Pilot. Choose **Manage** in its banner, then **Trust**. AFK Pilot starts without a reload. The original window shows those steps while it waits for the handoff for up to five minutes. If the destination never claims it, the composer keeps the message and offers the trust steps again. If the destination claims it but reports neither a start nor a draft by the deadline (for example, that window was closed while starting), the composer also keeps the message, with a note to check that window, and the checkout stays. Cancel after the claim clears the composer as before, because that window is starting the prompt.

**Trust the worktrees folder** appears under the enabled Worktrees switch in VS Code. Its host-local `openWorktreeTrust` action creates the managed root if needed, copies its absolute path, and opens VS Code's **Manage Workspace Trust** editor. Choose **Add Folder** and paste the path to trust the worktrees under that folder.

Managed session metadata binds the checkout and original project. A project's history covers its worktree folders for every agent: Grok's sessions by folder, and each adapter's history (Codex, Claude Code, Muse, DeepSeek, Antigravity, Mistral Vibe) read for every folder in one listing per agent. **Clear all history** never deletes inside a managed worktree checkout, for any agent (it still clears Grok's own CLI worktree folders): a managed worktree's conversation may be open in that worktree's own VS Code window, which the project window cannot see, so those rows stay and are deleted one at a time. Every Git call through `runGit` drops the inherited variables that point Git at another repository, work tree or index (the location half of `git rev-parse --local-env-vars`, matched without case; config passed through the environment still applies), so a shell's `GIT_WORK_TREE` cannot turn a checkout's reset onto the person's own files. **Chats in this project** lists the chat under its project with a branch glyph beside the title. Desk rails use `worktreeInfo` for their tooltip. `transformHostMsgForRemote` strips that metadata and sends a display-only `managedWorktree` flag for the linked rail, history and pins. In a managed worktree window, VS Code's Projects view maps the open worktree folder back to its parent project (via live worktree bindings, session metadata, and `ManagedWorktrees.checkoutAtSync`) so the parent carries the **Your IDE** badge, the worktree never appears as a separate project, and each session is listed once. In that window the parent project's row selects the worktree folder (`windowCheckoutFor`), so New Chat starts in the checkout the window shows, while history lists the whole project. If the folder is missing, the shared banner offers to recreate it when its branch exists or to continue in the project folder. The recovery banner also works on linked tabs when the selected project owns the recorded checkout. Remote policy admits the bound `desktopWorktree` composer and recovery actions at `propose`. Creating and cancelling a new checkout from a linked tab require a desktop or cloud host. `newWorktreeSession` and legacy Grok Apply and Remove remain desk commands. The anonymous `session_start` snapshot records only `where: project` or `where: worktree` for the session folder.

## ACP surfaces implemented

Release-blocking provider invariants: queued sign-out drafts are persisted in
`grok.sessionMeta` at capture and cleared only after successful replacement
startup; `needsProvider` and draft-bearing sessions survive every park, release,
sweep, and reaper path, including detached remote tabs. Sign-out notices are
transient desk frames, never replayable session history. Codex credential probes
use `isCodexCredentialError`. Device-login verification retries until a credential is observed or the attempts run out; a desk terminal login is watched by a longer ladder of its own (`watchProviderLogin`: 0/2/5/10/20/30/60s against verification's 0/2/5/10/20s). Re-check
bypasses history freshness. Durable `recheckConnection` is host-local, while a
remote `retryProviderSession` can restart only an already-connected provider.

- `initialize` → `session/new` / `session/load` → `session/set_model` → `session/prompt` lifecycle
- **Provider seam and selection.** `grokBackend` leaves the existing lifecycle and wire shapes unchanged. `CodexBackend` and `ClaudeBackend` spawn their pinned ACP adapters, normalize into the same `AcpClient` events and model/usage/tool/permission shapes, and leave Plan enforcement in the adapter. The public store listing names all four providers; `MuseBackend` runs the bundled SDK-backed adapter with its separately gated capabilities. `provider-ui.ts` combines connected-provider models for a new session, while a conversation with history stays bound to its persisted provider; an empty resumed conversation may switch. Every remote snapshot mirrors the additive, view-only `providerState` frame (`id` + `connected`, optional `needsLogin`, plus version facts probed only while that provider is connected); it enables the same picker and About rules as the desk. Headless sign-in is available remotely. Desk sign-out remains host-local, with cloud overrides. Desktop unlink lives only in Settings → Account (`unlinkRemoteDevice`, native confirm); the gear never offers it. VS Code keeps the Command Palette path. `unlinkRemoteDevice` is host-local. The rail gear's provider rows show only when no provider is connected or one needs login; healthy connected accounts live in Settings → Providers.
- **Model switching is agent-aware.** Models belong to agent types (`grok-build`/`grok-build-plan` vs. Composer's `cursor`). The CLI locks that binding after the first turn, so a cross-agent live switch raises `MODEL_SWITCH_INCOMPATIBLE_AGENT`; `switchModel` persists the pick and restarts, with `newSession` applying the model before the first turn. Empty sessions restart transparently and the abandoned empty directory is removed; sessions with history offer Summarize/Just-Restart. `carrySessionName` preserves a user rename. Versioned IDs resolve through `resolveModelId`, and the webview recomputes the per-model context window on `modelChanged`. A model row that names no window (Claude Code, Codex) gets the window that agent last reported for it, stored in `globalState["grok.modelContextWindows"]` (keyed by agent and model, at most 64), else the agent's default (`DEFAULT_MODEL_WINDOWS` in `src/model-context-windows.ts`); an advertised window always wins.
- Streaming `agent_message_chunk` + `agent_thought_chunk`
- Sessions: list/resume via `session/load` (grok stores them at `~/.grok/sessions/<urlencoded-cwd>/<id>/`); rename/delete metadata in `context.globalState["grok.sessionMeta"]`. We never edit grok's own session files. **Per-session delete** is the trash button on each history row (`deleteSession` → `deleteSessionDir`), **including the active one**: the host disposes the live `Session` *before* touching the disk — the live CLI owns the conversation and re-persists it, which is why deleting it first simply did not stick — then re-homes every watcher that was reading it onto the next row in that project's list (`neighbourAfterDelete` over `buildSessionsList`, same home for every watcher) and mints a blank conversation only when the project is empty. An unused empty conversation in the project is adopted instead of minting a second (`findUnusedEmptySession`). A viewer of a different conversation is not moved. Still refused: a live conversation the requester is *not* the one watching. Gated on the `deleteActiveSession` host capability so an older host is never offered a control it answers with a refusal. **Clear all** (#19) is a footer button in the history popover (shown only when ≥1 non-active session exists) → `clearAllSessions` in `sidebar.ts`: the host refreshes supported adapter catalogs, checks unknown markers across all ages (including older Codex rollout directories) and reads Grok summaries before deletion. It protects live owners and hidden automated runs. Pinned or renamed runs, unreadable markers, ordinary older chats and Grok subagents follow the usual deletion rules. The host passes protected ids to `clearSessions` for legacy Grok folders, skips them in provider deletes and purges metadata only for removed ids. **Scale (history pagination):** the popover loads **one page at a time** (newest-first by last activity) so it stays fast with thousands of sessions — see § History pagination. Clear-all is the relief valve for an overgrown store; the pagination is the steady-state fix. **The name is also chrome, not just a history row (3.1.0):** the focused conversation's title sits in `.top-bar` (`#session-name-chip`) in VS Code and in `#session-head-title` remotely, ellipsised with the full text as its `title`, and renames in place — pencil on hover, tap on touch (`@media (hover: none)` unhides the pencil), Enter/blur commits, Escape or an unchanged/empty value cancels. It reuses the existing `renameSession` message; only the *display* needed a new one. That new `sessionName` HostMsg exists because the webview's `state.sessions` is populated by the history popover and follows its search box — VS Code cannot read a name out of a list it has never opened. It carries the same string `sessionDisplayName` gives a history row (so the two can't disagree) and is re-sent wherever the view's conversation changes: `startSession`, `postSessionsList`, the remote snapshot, and `focusRemoteSession` — that last one because it clears the client and then builds its own targeted list instead of going through `postSessionsList`, which is a real regression an integration test now pins. The client gates the rename affordance on having *received* the message, never on a version, so an older host simply shows no pencil.
- **Provider state.** `grok.providerConnections.v2` records consent (the rules above), `grok.providerModelCache` seeds the deterministic Grok-first all-provider picker for an empty session, and `grok.projectProviderDefaults` stores the last provider/model per normalized project path. A consented Codex or Claude credential re-probe warms the model cache through a throwaway scratch session before the first real turn. Connecting Claude can succeed on auth status alone. When another provider stays on screen and the catalog is empty, Connect also requests a background catalog read for Claude, Muse or Antigravity. Muse obtains its model catalog from `initialize`, on its shared history connection or a short-lived one, without creating a conversation. VS Code globalState and the desktop file memento use these exact keys. No provider is connected because a binary is locatable or a probe succeeded; an absent `.v2` map is stored empty and the old `grok.providerConnections` key is not read. An account that is configured but answers an auth-shaped failure (`isCodexCredentialError` / `isClaudeCredentialError` for adapter probes and `isCredentialError` for generic failures — never the billing/entitlement family) from the model warm-up, the history listing, or a session start is marked `needsLogin` on the additive `providerState` frame: it stays connected (disconnecting would hide every conversation it owns for a fault one sign-in fixes), and the rail gear's recovery Accounts rows offer the connect flow while the composer chip keeps Manage providers reachable with model selection locked. Picker rows always carry the provider mark (`providerLogoMarkup`), even with one agent connected; a fixed **Manage providers** footer opens Settings → Providers. `modelPickerLabel` promotes Claude's versioned `description` lead so the row reads "Sonnet 5", matching Grok/Codex names that already include a generation. A last-provider sign-out mints replacements bound to no agent at all (`Session.needsProvider`) rather than to the opposite, disconnected one; reconnecting any provider adopts every one of them — local, remote and detached — and returns their held drafts. Empty sessions may switch providers through `switchModel`'s discard-and-restart path; after the first user turn the webview scopes models to `session.provider`, composer copy is provider-aware, and `providerForRequestedModel` backstops provider-blind old-client/race picks before an adapter sees them. About reads host-probed Grok, Codex, Claude and Muse CLI versions, and labels the packaged Codex/Claude adapter versions separately; remote About only renders these host-reported facts. `grok.codexCliPath` remains a VS Code setting and a desktop JSON-config key honored by `locateProvider`, with no desktop settings-row message plumbing.
- `initialize` uses `acpClientCapabilities`: only a live-verified grok >= 1.0.4 withholds `readTextFile` so the CLI's image-aware `read_file` runs (#79). Measured 1.0.4+ builds treat client fs as all-or-nothing, so that also stops write delegation. 0.2.x, 1.0.0–1.0.3, Codex, an unreadable version, and a cache/unverified banner keep `readTextFile: true`. Handlers remain for `fs/read_text_file`, `fs/write_text_file`, and `terminal/{create,output,wait_for_exit,kill,release}` — the write handler + plan-gate branch stay so delegated 0.2.x writes and a later CLI that honours `writeTextFile` independently still have the hook. `terminal` is a separate capability and is unaffected. Drift probe: `research/image-read-capability-probe.cjs`.
- `session/request_permission` → chat card with `allow-always` / `allow-once` / `reject-once`, diff editor preview for `kind:"edit"`. File approvals show paths under the chat folder relative to it, with the original on hover. Outside paths and shell commands stay in full. Adapter `switch_mode` reviews (Claude ExitPlanMode, Codex plan approval) are the same permission RPC — Auto accept still must not answer them — but the card is the grok plan-review chrome: `planTextFromPermissionToolCall` lifts Codex `rawInput.plan` / Claude's content-block plan, `addPlanReviewPermissionCard` renders that text with the adapter's mode options, and a card that arrived with no plan text must not collapse to "Approved". The reply stays `permissionAnswer`. **Keyboard (#68):** the CLI's option order isn't guaranteed, so `orderPermissionOptions` (webview-helpers.js) sorts approve-first/reject-last (unknown kinds rank between — never the default, never below reject) and `defaultPermissionIndex` picks the tab stop: `allow_once` only, **never `allow_always`** (a keystroke must not widen scope for the session). The card takes focus only when `shouldFocusPermissionCard` says the composer is genuinely idle — empty, not replaying, no IME composition in flight (`state.composingIME`, since a preedit buffer isn't in `input.value`). Roving tabindex + arrows move within the group; Escape returns to the composer **without answering** (never an implicit reject); and `isTypeThroughKey` redirects a printable keystroke to the composer instead of activating a button, which is what makes taking focus free. The reporter's "wait 1s after typing" timer is deliberately **not** implemented — the action a key takes must follow visible focus, never invisible timing, least of all when that action approves a command.
- `x.ai/ask_user_question` (#12) → inline question card. Renders each question's options (single question + single-select resolves on one click; otherwise pick-then-Submit; Skip → cancel) and replies `{ outcome: "accepted", answers, annotations }` (or `cancelled`) — `answers` keyed by question text → chosen label; the reply **must** carry `outcome` (an empty ACK is rejected). Submit immediately collapses to **Submitted** and retains the answer text, including against older hosts. `questionResolved` refines the card: `accepted` means the host wrote the response, not that the CLI consumed it; `stale` means the host no longer holds the id; `closed` broadcasts a known closure. Closed or stale drafts remain selectable, with **Add answers to composer** appending question/answer pairs without sending or replacing an existing draft. The host correlates the request's `toolCallId` with terminal (`completed` or `failed`) tool updates and closes the card immediately. This proves the interaction is over, not whether it timed out or was answered; content prose is never used to decide closure. Requests without a tool id or terminal update retain the turn-end/stale-answer fallback. The CLI ask timeout is never overridden. On resume the question replays as a `tool_call` (questions in `rawInput`) + completed `tool_call_update` (answer text); chat.js suppresses the generic tool chip and rebuilds a read-only "You answered" card from that replay. Pure builders: `makeQuestionResponse` (`acp-dispatch.ts`), `buildQuestionAnswers` (`webview-helpers.js`). Wire format: `research/ask-user-question.md`. **The free-text "Other" is ours, not the CLI's (#85):** the tool contract promises every question carries one, the CLI usually does not send it, and the first fix keyed the input on a supplied option labelled `other` — so in practice most cards had no free-text path at all. `addQuestionCard` appends the option itself when absent (case-insensitive dedupe, so a CLI that does send one never gets two) and the typed value replaces the synthetic label inside the existing `answers` map — no ACP change, so it works against whatever grok is installed. Consequence worth knowing: `hasOther` is now always true, so the Submit/Skip footer renders on single-question cards that used to resolve on one click. One click still submits; the footer is what makes a typed answer committable.
- `session/set_mode` wired; the picker exposes **Agent**, **Plan**, and **Auto accept** (the auto-approve mode — internally still the `"yolo"` mode id / `autoApprove` flag; "YOLO" survives only in Grok Build's Auto accept description). Grok offers all three; Claude adds its own **Auto mode** (`auto`, where Claude decides what is safe and asks about the rest, so the host does not answer its permissions as Auto accept). Beside an agent's own Auto (Claude's, Antigravity's) the renderer names Auto accept **Bypass permissions**, so the two are never confused, and such an agent starts a new chat in Bypass permissions only from a pick in that agent: a shared `grok.defaultMode` of `yolo` starts Claude in Auto; Codex offers Agent mode, Ask for approval, Plan mode, and Auto accept. For Antigravity, `modeChanged.modes` carries Agent mode, Accept edits, Auto mode and Plan mode where advertised, plus Auto accept whenever native `default` is available, beside the CLI's own Auto where it has one (`AgyBackend.normalizeSessionResponse`). Auto accept uses `default` and answers eligible requests with `allow_once`. New Antigravity chats use the mode selected for Antigravity where offered. The default is native Auto where advertised and Agent otherwise (`agyStartMode`). While a new chat starts, the composer previews that first mode rather than the CLI's own Agent report at `session/new`; once the session's own catalog arrives, the host resolves the mode again from it and updates the picker mode before it unlocks the composer. `switch_mode` permission requests carrying plan text use the existing plan presentation (a native `plan` update is only stashed as fallback text). The CLI's command update supplies `/goal` and `/compact`. A CLI steering prompt supersedes the previous prompt response as the turn's completion signal; its live user echo is suppressed. Muse advertises Allow all (`yolo`), Prompt unmatched (`agent`), On request (`onRequest`, desktop only), and Auto-review (`autoReview`, where supported) in `modeChanged.modes`, with `disabledModes` carrying per-process restrictions. Auto-review uses the native `:auto-review` profile, selected at `session/start`. The adapter verifies its state on start and resume. Selecting it in an empty chat replaces the blank session and carries the draft. The picker locks that mode for the chat. The live permission profile catalog supplies the capability before `session/start`, so a new chat without a remembered mode can start in Auto-review on Windows and cloud. macOS and Linux desktops keep their cohort default unless Auto-review was selected, because the profile disables shell network access in Muse's sandbox. Providers shows the effective new-chat default and lets users select an offered mode. Cloud and Windows mode frames and Settings describe Auto-review without a shell network claim because the Muse shell sandbox is disabled on both hosts. `session/start.approvalMode` and `session/setApprovalMode` select Muse's native enforcement. Renderers offer only host-advertised ids and use Muse's names when the native order starts with `yolo`, `agent` (On request is omitted on cloud and Windows); an older two-mode host keeps Agent mode / Auto accept. Older mode frames retain the legacy mode choices. Codex's new rows require the IDs in `modeChanged.modes`. Muse's `grok.defaultMuseMode` host-state preference is separate from shared `grok.defaultMode`; replay updates only the conversation's saved posture. Deny unmatched remains valid on the wire but is not offered. Saved/default Deny unmatched starts as Prompt unmatched; the adapter durably switches a Deny unmatched replay to Prompt unmatched before publishing its badge or admitting approvals and turns. On request always starts sandboxed on desktop and cannot be selected in an unsandboxed running process. `isCloudEnvironment()` supplies the host-only launch rule: all cloud Muse processes disable its shell sandbox, and existing On request histories are refused. A user Plan pick commits `client.planActive` in the set-mode / `set_config_option` response hook — after a successful reply, before the next ACP line — so a same-chunk `session/request_permission` cannot still see Auto accept (`effectivePlanActive` reads that bit for every provider). Grok also uses the bit as the fs/terminal gate (`usesClientPlanGate`); Codex/Claude leave write/shell enforcement in the adapter and do not, because their Plan is native — but Codex plan review is an ordinary `request_permission` whose `allow_once` means "implement this plan", so the hook still has to suppress Auto accept. A rejected transition keeps the previous mode selection and gate. Plan is hard-disabled only for a verified CLI below `GROK_REQUIRED_VERSION`; an unverified probe with no matching `grok.cliVersionCache` entry stays fail-closed but clickable (`recheckable`) so a Plan pick re-probes. The CLI's non-plan mode id is `"default"` (not `"agent"`), captured as `ACT_MODE_ID` in `sidebar.ts`. **Config-forced auto-approve (#31):** grok's global `permission_mode = "always-approve"` (config.toml, set via Shift+Tab or `/always-approve`) auto-approves every session server-side and is invisible over ACP, so `newSession` reads the config (`configForcesAlwaysApprove` in `grok-config.ts`) and starts the session in "Auto accept" with a notice the first time (`shouldShowAlwaysApproveNotice`, persisted as `grok.alwaysApproveNoticeShown`), instead of a misleading "Agent"; the extension can't disable a global config setting per-session. A project-supplied always-approve config has its own consent dialog and does not get this notice. **Mid-turn switching (#64):** the mode picker stays live during a running turn (webview gate is `busyLocked`, the startup window, not `busy`) — the host `setMode` already tolerated mid-turn calls (client-side `autoApprove` gate; `client.setMode` best-effort), so flipping to Auto accept takes effect immediately AND `autoApprovePendingPermissions` resolves routine tool cards already on screen (not just future requests). `isPlanReviewPermission` (`switch_mode`) is excluded from that sweep and from the incoming Auto-accept grant — Codex `implement_plan` and Claude `acceptEdits`/`default` need an explicit card verdict, including when the subsequent mode RPC fails. Approving a grok plan restores the **pre-plan** Auto accept choice synchronously in `handleExitPlan`, before the native approval response releases same-turn implementation. Cancel deliberately lands on Agent.
- **Plan mode uses native verdicts plus a client-side safety gate.** `makeExitPlanResponse` returns the CLI's typed success outcome: Approve → `approved`, Keep planning → `cancelled`, Cancel → `abandoned`. The original plan turn then continues natively: approval implements in that turn, cancellation stays in Plan and grok revises/re-asks, and abandon switches the CLI to its default mode and ends the turn without a continuation. `handleExitPlan` settles all safety state before sending the response: approval restores the remembered pre-plan Auto accept choice and lowers the gate, rejection keeps the gate raised, and abandon lowers it but deliberately lands on Agent. Approve/reject comments go through `_x.ai/interject` **before** the response (fire-and-observe, never awaited inline). Clicking a verdict collapses the plan card immediately. A successful response write emits buffered `planResolved`; a failed write does not persist the verdict or consume `Session.pendingExitPlans`, so re-focus rebuilds an actionable card without a separate pending/failure UI. A submitted comment remains owned by the live `Session.inFlightPlanComments` map only until the interject response: success retires it synchronously, while a controlled restart moves unresolved text into the ordinary queue for the replacement client. A dead process drops its ordinary queue. The map is cleared on restart and is never persisted. Their `userMessage` uses the same `steer:true` shape as `steerSend` and does **not** increment `Session.userMessageCount`, because an interjection has no rewind point. `afterHistoryEvent` is the common within-turn replay boundary on plans, permissions, and usage; it places a final approval before same-turn implementation, while `afterUserMessage`/`afterInterjection` remain compatibility and interjection boundaries for older records. Cold replay strips the CLI interjection envelope and `<user_query>` wrapper for display/copy while retaining raw text for classification. Unsupported/error falls back to the ordinary queued-send path with the exact user text. An abandon comment always joins that queue after the native response and becomes a real prompt once the abandoned turn settles, because there is no continuation step to drain an interjection. The supported native-verdict path has no verdict-time `session/cancel`; cancellation is reserved for forcing an old/unverified CLI out of an unavailable Plan turn. There is no durable plan-comment journal, bracket marker, synthetic verdict prompt/lifecycle, or plan-processing indicator. `src/plan-gate.ts` remains: `terminal/create` can still escape the CLI's own plan gate, so non-read-only terminal commands stay blocked while planning. On grok 1.x, Plan-mode file safety rests on grok's native edit refusal (writes are not delegated); the `fs/write_text_file` branch is kept for 0.2.x (still delegated) and for a later CLI that honours `writeTextFile` independently. Plan review is fed by `req.plan` (`exit_plan_mode.planContent`); the plan.md snoop is a fallback. **Legacy reads remain load-bearing:** `isPrimerText()` / `isPrimerSummary()`, the media-side `PRIMER_PATTERN`, empty-session sweep, title repair, and prompt-index compensation keep old on-disk sessions usable. `suppressContent` / `SUPPRESS_TYPES` also remain for non-primer hidden maintenance turns.
- During a reply, `nextTurnEffort` lets the picker post an explicit, advertised level immediately. The `setEffort.nextTurn` target keeps a delayed request on the deferred path. The host saves the preference in order and keeps the latest choice on that session. Ordinary prompt admission, including queue drain, joins the save, checks the client, generation, session, provider and model, and attempts the setter before committing the prompt. A refusal leaves the preference saved and reports a warning. Steer never consumes the choice. Reset and model switching stay locked.
- Effort picker choices are remembered per model in host globalState (`grok.defaultEffortByModel`, `{provider: {modelId: level}}`), and per provider in `grok.defaultEffortByProvider` as the fallback for a model never set; an unset value leaves the adapter default. On a new adapter session a separate startup effort write can change the level reported by the model switch. In that case the client sends another `modelChanged` with the accepted level. Codex resolves the new-chat effort against the model selected by `session/new` or the subsequent switch. On Codex reopen, `restoreCodexPick` prefers the chat’s unsent choice, then its last `turn_context`, then the adapter’s answer. `saveCodexPick` records an accepted model or effort change, including an effort picked during a turn, as `pendingCodexModel` in `grok.sessionMeta` until a non-cancelled turn uses the chosen model and any specified effort. Reset on an unsent continuation keeps just the model. Legacy strings carry only the ID. A new fork can contain only a parent pointer, so it inherits the source’s unsent choice or active settings until its own first turn. A new Codex continuation keeps its accepted settings the same way. An unsent continuation that needs a replacement uses the replacement ID after metadata moves. `lastCodexTurn` in `src/codex-turn.ts` uses the Recent path or the thread UUIDv7 date and reads backward in 128 KiB chunks up to 64 MiB. A miss logs one line without paths or chat data. It ignores `thread_settings_applied`, which can reflect a resume on the configured default. An unavailable record leaves the adapter’s answer intact. The adapter chooses the provider throughout. A refused choice leaves the client open, clears any pending pick and logs the settings Codex kept. That launch returns any waiting message for confirmation. Picking a level saves it for the model in use; a model switch saves the level the model being left ran at, and `AcpClient.setModel(modelId, preferredEffort)` applies the target's own level when it offers it: Grok inside `set_model` `_meta`, the adapters with a separate `setReasoningEffort` before `modelChanged`, whose frame now carries `effort`: the level the agent reports after the switch, or "" when it runs at its default. The webview shows exactly that (claude-agent-acp 0.76.0 drops a level on the way through Haiku, and Antigravity starts each model at its own default); only a frame without the field, from an older host, keeps the previous in-ladder level. `ultra` (Codex, Muse: Max plus automatic task delegation) is never offered: `offeredEffortValues` in `src/acp.ts` drops it from every model's levels, so it is neither shown nor carried, `rememberedEffort` and `rememberedModelEffort` (`HIDDEN_EFFORTS` in `src/mode-prefs.ts`) skip a level saved before 4.17.10, so a new chat never sends it, and the webview drops it too for an older host. A routine's session (`Session.fromRoutine`) writes no project default, model default or effort memory until its turn has run. Grok keeps reading/writing `grok.defaultEffort`, so existing configuration remains authoritative. `grok.defaultEffort` → forwarded as `--reasoning-effort <value>` **before** the `stdio` subcommand (it's an agent-level flag; after `stdio` the CLI errors "unexpected argument"). Offered values are grok's accepted set `none|minimal|low|medium|high|xhigh` (`max` is rejected with exit code 2, so it's not offered — #3/#4). Args are built by the pure `buildGrokAgentArgs()`. **Idle effort changes apply live when the CLI supports it** — the current model advertising `models[]._meta.supportsReasoningEffort` (grok 0.2.101+) gates `client.setReasoningEffort` → `session/set_model` with `_meta.reasoningEffort`, so `setEffort` (`sidebar.ts`) changes effort on the running session with no restart. The host sends the confirmed effort to every view of the chat through `modelChanged`. Falls back to the restart path (`pickRestartMode`/`restartSession`) when the CLI lacks the capability, when the live switch is rejected, or when unsetting back to the model default (`""` can't be expressed as an override). On Claude/Codex, `AcpClient.newSession` applies that provider's remembered effort via `session/set_config_option` after `session/new` (spawn flags are grok-only). On Grok, when a new session keeps the CLI's initial model, a supported explicit effort is also applied with `session/set_model` before publishing the new session catalog, so the TOML session default cannot mask the spawn flag (#162, #164); when it switches to a chosen model, that switch carries the level instead, because the CLI's default model may not offer it (#243). **The picker writes the scope the value already lives in** (`configWriteTarget` in `mode-prefs.ts`, from `inspect()`), not Global: these keys declare no `scope`, so they are `window`-scoped and a workspace value outranks Global, while every read is an ordinary effective `get`. Writing Global underneath such an override recorded a choice nothing read back, and the level snapped to the workspace's on the next spawn (#162). `grok.defaultModel` and `grok.defaultMode` persist through the same helper.
- `grok.chatFontScale` (#14, webview-only — **not** ACP) → local VS Code chat-panel zoom as a percent (default 100, clamped 60–300). The host bakes the initial value into `<body style="--chat-zoom:…">` in `getHtml` (no flash) and `postFontScale` re-posts a `fontScale` message on `onDidChangeConfiguration` for a live, reload-free update. `applyChatZoom` uses that host value only in the local webview and runs before boot `input.focus({preventScroll:true})`; AFK Pilot uses only its browser-local `grok.remote.fontScale` slider (80–160%), so desktop zoom changes never multiply remote zoom. Desktop View-menu zoom and Cmd+=/wheel share `setClientFontScale` / `__grokFontScale`; Chromium `zoomFactor` stays 1. Body height is `calc(100% / var(--chat-zoom, 1))` (html `height:100%; overflow:hidden`, not `100vh`). `zoom` scales the whole chat — text, icons, spacing — but not the rest of VS Code (the point vs. global `Ctrl/Cmd+Shift+=`). Supports User/Workspace scope for free. `chatFontScale()` in `sidebar.ts` reads + clamps. The scroll-to-bottom pill and the **Previous prompt** circle (#150) live inside `.composer` (`position:absolute`), so they ride this same zoom scale instead of fixed viewport pixels. Desktop chrome wrap / file-tree inject call `__grokResetDocumentScroll` (desktop-only) so a wrap cannot leave `documentElement` scrolled.
- `grok.showThinking` (#26, webview-only — **not** ACP) → whether the agent's reasoning traces are shown in Coding or Coding with worktrees (**default false**). Knowledge work always hides them (`effectiveShowThinking`). The host bakes a `thinking-hidden` body class into `getHtml` (no flash) + posts `showThinking` on init and on `onDidChangeConfiguration`; chat.js's `applyThinkingVisibility` toggles the class (`body.thinking-hidden .msg.thinking { display:none }` — works on replayed/old sessions, instant flip). When hidden, a live turn with a clock keeps its working row (the opening verb row, then the in-reply row) through reasoning, and the row moves below a correction; the pure-CSS `blink-dots` **"Thinking…"** stand-in (brain icon) shows only for a turn with no clock or while a running workflow or a timed progress row belonging to the current turn has taken the working row's place. A question or approval retires the preceding thought. Reconnect, trace preference changes and automatic compaction reconcile the same indicator. A **continuous-indicator guarantee** (`ensureActivityIndicator`/`turnHasVisibleActivity`, called after each `TURN_PROGRESS_MSGS` event) keeps **the provider activity verb (Grokking / Thinking / Clauding / Working) / a running tool / Thinking…** on screen for the whole live turn — never a dead frame (skips the locked priming window + replay). Toggle in Coding Settings → **General** (a `.settings-switch`).
- `grok.soundNotifications` (#59, webview-only — **not** ACP) → an optional short tone on turn completion/error, **default false**. Synth tones via Web Audio in `chat.js` (`playNotificationTone` — rising two-note chime for `done`, lower falling tone for `error`; no bundled assets, CSP-safe, offline). `unlockAudio` creates the `AudioContext` only while `soundNotifications`, `processingSound`, or `inputNeededSound` is on (so a later settings flip still unlocks on the next gesture) and suspends it again after the handshake and after the last note — a running-but-silent context holds the OS audio session and blocks sleep (#107). `maybeNotifySound` gates on the setting **and** the panel being unfocused (`document.visibilityState === "hidden" || !document.hasFocus()`) — the "notify me when I've stepped away" case, not a beep on every turn you're watching. The `agentEnd`/`agentError` handlers additionally skip replayed events, so reconnect snapshot history cannot notify. `agentEnd` is in `SUPPRESS_TYPES`, so the hidden priming turn can't beep. Wired the `steerByDefault` way (host posts `soundNotifications` on init + `onDidChangeConfiguration`; gear `.popover-switch` posts `setSoundNotifications`).
  If the sidebar and an editor tab share a conversation, the host gives the tone to one webview. It prefers a visible surface and uses the last-used chat when both are visible. Each recipient still applies its own focus check.
- `grok.processingSound` and `grok.inputNeededSound` (both default false, webview-only) are independent Notifications switches. Processing plays its quiet pulse after seven seconds, then every eight seconds while working. Input-needed observes live `sessionDot` transitions from `working` to `needs-you`, including background conversations within the existing dot broadcast scope, and plays a distinct high-low-high chime only while unfocused or hidden. Catalog dots seed silently; replay and reconnect discard prior baselines so restored pending requests cannot notify. Both use host configuration on IDE/desktop with live rebroadcast to chat; remote setters remain host-local and remote playback toggles apply to that page. Neither adds telemetry. See [input-needed sound](../research/input-needed-sound.md).
  In VS Code a conversation shown only in an editor tab sends its chime there. If the sidebar and a tab share the conversation, one local webview plays the chime. Both keep receiving the session state.
- `grok.deskAlerts` defaults on and runs on the host for live turn outcomes and requests for input. VS Code shows an alert when the window is unfocused or the conversation is absent from both the visible sidebar and visible editor tabs. **Open** reveals the conversation's existing editor tab and focuses its composer, or opens the conversation in the sidebar. Windows and macOS show a silent, clickable system notification when the desktop window is unfocused, hidden, or minimized. **Approve once** in VS Code binds an eligible shell command to its pending request and uses `answerPermission`, the same path as the chat card. This preference stays on the desk.
- Linked alerts share those live call sites. `remote-alerts.ts` also handles a live secret card and the lead's request to use helpers. A visible `alertView` only counts for the chat that client currently holds. The host checks for quick answers and waits for queued work, observed children, workflows and background commands to settle. On a relay advertising `self.alerts`, `RemoteUplink.sendAlert` sends fixed categories and a random reference from `SessionMetaOverride.remoteAlert`. Only a sealed `resolveAlert` request can get the owning conversation and folders back, subject to current project access. The destination view resolves on its own connection. It keeps the open conversation or uses an explicit `resumeSession` claim. A linked restore can receive a parked `restoreComposer` draft before it binds. The renderer keeps the draft and attachments under the named session until that session opens. See [Remote Control privacy](privacy.md#remote-control-afk-pilot).
- `grok.readRepliesAloud` (webview-only — **not** ACP) → local VS Code speech synthesis for the latest completed reply and live question/permission waits, **default false** and independent from AFK Pilot's browser-local `grok.remote.tts` / `window.grokRemoteTts` preference (also **default false**). `spokenTextFromMarkdown` removes fenced code before either direct speech or summarization: VS Code uses `grok.summarizeRepliesAloud`, while AFK Pilot keeps `grok.remote.ttsSummary` per browser and reports the whole preference bundle through `remotePreferences`; `RemoteClientState` owns it per logical tab, so switching conversations cannot reset it. Both summary switches are forced off when their matching read-aloud preference is off. The opt-in sends cleaned text host-side through `summarizeForSpeech`, never changes the visible/model reply, and falls back to the original text on host failure or when no `speechSummary` arrives before the browser deadline; a remote result is targeted only to its requesting logical tab, and a late result cannot speak twice. Permission speech deliberately omits tool details; question speech uses the question text. Cold loads, warm focus-buffer replays, and remote snapshots all use nest-safe `historyReplay` brackets so completed history stays silent; an in-flight replay seeds only its live prefix for one eventual completion.
- Each agent's last picked mode is kept for its new chats in host globalState (`grok.defaultModeByProvider`, `{provider: modeId}`, `MODE_PREFS_KEY` in `src/mode-prefs.ts`), so one agent's pick never changes the start of an agent that has a pick of its own. `grok.defaultMode` still follows the last Agent, Auto accept or Claude Code Auto pick for agents that use the shared default. The shared `auto` choice belongs to Claude Code. Antigravity resolves its default from its own mode preference and advertised modes. The older per-agent keys (`grok.defaultMuseMode`, `grok.codexAskApproval`) are still written and read after the map. A new Antigravity chat switches to its kept mode (Auto, Accept edits or Auto accept) after `session/new` and the new chat's initial model and effort, where that session offers it; a routine's pinned model is applied after the mode. Codex's Ask for approval also uses session metadata for cold reopen. Plan makes no preference write. A routine's session resolves its mode like any new chat, provider overrides such as Grok's always-approve config included, and saves no pick of its own.
- **Telemetry** (`grok.telemetry.enabled`, default true; not ACP). Anonymous Aptabase `session_start` includes the first-send settings and `workspaceTurnInFlight`, which records whether another live conversation in the same folder is mid-turn. `hostKind` is desktop/vscode/sprite, with `isCloudEnvironment()` taking precedence over the desktop binary. The activation sequence uses `activation_panel_opened`, `activation_agent_connected`, and `activation_first_message_sent` once per install. The agent connection includes `provider`. `app_purpose_changed` tracks the selected `appPurpose` even before the first send. `remote_portal_opened` and `remote_handoff_shown` record local intent. `remote_link_started`, `remote_link_completed`, and `remote_link_ended` record linking, with `outcome`, `stage`, and optional `refusal` on the end event. `remote_link_feedback` records a fixed `reason` after the one-time question. `session_remote_started` records the first remote message of a live conversation, including queued or steered local-to-remote takeover. `Session.telemetrySessionOrigin` and `remoteMessageReported` are ephemeral and survive same-conversation restarts and rewind. All events use `reportTelemetry`: global telemetry, product telemetry, and official-extension identity must allow sending; construction uses cached state and a deferred, guarded POST. The process shares an Aptabase id until more than one hour passes without an emitted event. Conversation totals remain the `session_start` event count; Aptabase session totals measure activity windows. Exact payloads and cold-reload accounting limits: [privacy.md](privacy.md). The desktop asar carries `grokExtensionName` so rewriting `package.json` `name` preserves the official identity check. The manual probe uses the dev project; unit tests are network-free.
- `available_commands_update` → slash autocomplete + the `matchSlashCommand` dispatch gate (a typed `/command` must stay at position 0 of the prompt's text block or the CLI won't dispatch it — the confirmed-command send flips the context envelope behind the text). The page also offers inline skills for every agent using `isInlineSkill`, except in DeepSeek chats that do not use Default. DeepSeek expands its skill references in the outbound prompt. The others receive the selected text and load the skill themselves. Skills are told from commands by metadata (Grok, Muse), the input hint (Vibe), the `$` prefix (Codex) or a list of known commands (Claude, Antigravity). A confirmed `/compact` reports `totalTokens: 0`, which `gateZeroTokenMeta` strips; the fresh count comes from the `auto_compact_completed` notification rail, not that turn's meta (see the `_meta.totalTokens` bullet). Wire evidence: `research/compact.md`, `research/grok-build-oss-findings.md`.
- `current_mode_update` → model picker's Mode page and composer mode label. For `usesClientPlanGate` providers the update is descriptive (a writable mode does not lower the client gate). For Claude/Codex (`applyAgentModeToHostPlan`) the host's `planActive` follows the agent's mode, including Codex `config_option_update` after plan approval.
- `session_info_update._meta.goal` → the conversation's composer shows the
  reported objective and status. `AcpClient` holds the latest snapshot in memory
  for live views and reconnects. `null` clears it. A cold reopen can show the
  goal when the adapter publishes it during load.
- `_meta.totalTokens` → context donut. The trustworthy live Grok count comes from every `session/update` envelope via `contextUsedFromUpdateEnvelope`; prompt-result metadata remains a non-zero-only compatibility fallback through `gateZeroTokenMeta`. Cold restore asks Grok's `_x.ai/session/info` (a no-prompt control-plane snapshot) first and reads persisted `signals.json` only when that cannot answer, because after `/compact` the file keeps the pre-compact count until the next turn ends; opening the donut refreshes that structured snapshot on a 3-second TTL and shows legend addends (System, Messages, Reasoning/overhead when > 0 via `contextOverheadTokens`, Free) separately from informational rows (Tool definitions, usage categories) whose tokens are already counted in those addends. Those addends are one snapshot bound to the `used` they arrived with (`nextContextBreakdown`); overhead is `contextOverheadTokens` from that snapshot's used, never live occupancy minus stale addends. A used-only occupancy frame keeps the snapshot. While the popover is open and live `used` moves, the webview re-posts `refreshContextDetails` (`sessionInfoStale` bypasses the 3-second TTL so the race at open actually refetches); header and rows become current together rather than hiding the group. `contextBreakdownIsCurrent` is the currency check for that refetch, not a render gate. After `/compact`, `_x.ai/session_notification`'s `auto_compact_completed.tokens_after` wins; without it the RPC supplies the count. Only an explicit RPC -32601 plus an advertised `session-info` command permits the hidden legacy `/session-info` prose fallback — a transient/malformed RPC response leaves the existing meter intact. Claude's live meter uses the largest parent call so far, including its output. The cost-bearing result frame supplies the model window. Earlier frames can carry a provisional 200K, so the host uses the selected model's advertised or remembered window, else 1M. The live snapshot includes the current reading for devices joining mid-turn. Codex reports its last call and model window. At turn end, `occupancyFromAdapterTurn` prefers a single prompt's input partition when it fits the measured peak. Claude's accumulated bill alone cannot establish occupancy. The host saves the settled reading in the usage log for reopen and rewind. A compaction boundary resets the peak and the first measurement after the signal supplies the smaller count. Grok emits a started notice with its native behavior or a completion notice when the ceiling is enabled. A failed auto-compaction suppresses a false manual "Compacted." success bubble. See `research/claude-acp.md`.
- **Steer — mid-turn injection (#52).** The correction reaches the agent without cancelling the turn and without losing in-flight tool work — that is the whole difference from Stop-and-resend, and it is pinned by the `interject` live test (the model must obey mid-stream *and* the turn must not end cancelled) and by the Codex leg of `smoke:acp`. **The method is the backend's answer, not a provider check.** `AcpBackend.steeringCapabilities(initializeResult, options)` returns `{ supported, acceptsContent }` and `interject` names the wire: grok sends the unadvertised `_x.ai/interject` (`{sessionId, text}` plus additive `content` when there are images → `{status:"queued"}`) optimistically, because an unadvertised method cannot be detected at initialize; Codex sends `_session/steering` (`{sessionId, prompt: [...]}`) only once `initialize` advertised `_meta.steering.supported`; Claude Code sends the same `_session/steering` once its adapter advertises it (`ClaudeBackend.steeringCapabilities`), with `_meta.steering.idleBehavior: "promptRequired"`, so a steer that finds no prompt running, as during Claude's own reply after a background command, answers `promptRequired` and goes to the AFK send queue instead of starting a turn the host never began; Muse advertises the same method when the installed schema contains MSP `turn/steer`. It sends `expectedTurnId` from its own admitted foreground turn and returns explicit refusals to the existing AFK send queue. `acceptsContent` gates whether image blocks are SENT: grok requires a **live-verified 1.x** (`cliHonorsInterjectContent`), Codex's is true whenever steering is (its `prompt` array is the same `PromptContentBlock[]` `session/prompt` already carries images on), and a backend that cannot take content is never handed image blocks — the whole contribution goes to the queue instead, which is where the user's text and pixels stay together (it does not latch `steerUnavailable`). **A resolved RPC is not proof of delivery.** `steerDelivered` interprets the result beside `modelSetSucceeded`: codex-acp's `executeOrQueueSteeringRequest` catches its own error and answers `{outcome:"failed"}` as a SUCCESSFUL response, so `injected` and `startedNewTurn` count as delivered and `failed` does not. `startedNewTurn` counts deliberately — the text DID reach the agent, and re-queueing would send one correction twice. Grok has no outcome vocabulary at all (it buffers, and reports failure by erroring), so the field is read off the `_session/steering` wire (Codex, Claude and Muse).
  - **Edit, Remove and Undo.** Edit copies the displayed text above any draft and requests its chips with one `clearQueuedSends`. The host checks the snapshot ID before clearing. A stale tap can leave an extra local copy, but cannot clear later work. Stop and failure leave the same queue visible as **Not sent**. Later additions also wait. The host offers **Send** (`canResume`) for admitted entries in the same conversation while its folder is authorized. `resumeQueuedSends` carries just the displayed `queueId`. The host restarts an exited agent if needed, checks the conversation and folder again, then delivers through the current client in the current mode. A failed restart leaves the block paused. Remove offers Undo for five seconds. The host retains the entries, image numbers and delivery settings until expiry. Undo returns the snapshot ID once in an empty `queueSend`. It restores the block during the same running turn or while paused. After an ordinary turn ends it returns a composer draft to the requester. Older hosts without queue IDs support only text recovery on Remove. The `removeRestoredChip` capability lets that requester discard a restored chip without changing shared composer chips.
  - **Queue and Stop.** A refusal restores the claimed entries ahead of later appends. A late refusal or a steer that missed its turn rechecks the normal queue release. `steerSend` checks the original turn token after preparation and on refusal. If Stop was requested, `restoreComposerFor` returns the text and chips to the initiating surface for deliberate reuse, even after the turn has settled. A remote Steer has already crossed the relay. A desk Steer preserves the claimed block’s `queuedSendRequiresRelay` flag on fallback. Both preserve any later remote append’s requirement.
  - **Delivery.** The active turn tracks each pending correction. Each claims its queue entries before asynchronous preparation. The next preparation can start as soon as the preceding write dispatches. A write shows pending feedback. Grok's interjection echo or the steering outcome from Claude, Codex or Muse places a user bubble at the current stream boundary and advances the interjection count. Stop keeps confirmed corrections. A refusal restores that claim in authored order. Unknown delivery returns the text and files for inspection without automatic resend. Stop closes admission before cancellation. Session, process generation and turn identity fence late callbacks.
  - **Replacement prompts.** Antigravity hands off the previous prompt when its RPC returns `end_turn`. The host pins the next correction at that point. Its `steerPreview` can confirm the named submissions on reconnect. A successful response settles the correction, and only the surviving replacement ends the turn. Stop before a handoff and a refused correction return the draft. Stop after a handoff keeps the correction where it was pinned, with “Gemini may not have seen this correction.” and **Use in composer** to recover the text in the visible conversation. The session buffer replays live previews and settled bubbles into a view reload or reconnect. Older views receive the finalized user bubble. Image steering additionally requires a reported stable version of at least 1.5.30 and explicit image capability. Muse keeps its own steering RPC.
  - **DeepSeek and Mistral Vibe Stop and send.** The `queuedSends.stopAndSend` capability enables per-message controls on the desk and linked pages that can use `queueSubmit`. `stopAndSendQueued` names a queue revision and one contribution. A new turn refreshes the queue revision so a delayed action cannot cancel it. The host reserves the entry, pauses delivery, issues cancellation and waits for the owning prompt's cancelled result before the selected entry can enter ordinary send preflight. The remaining queue retains its order, including later appends. The selected entry stays reserved through the new prompt's result since these agents have no separate admission acknowledgement. `userMessage.stopAndSend` and `agentEnd.stopAndSendConfirmed` carry the provisional and confirmed delivery states across replay. On failure the queue remains paused and editable with a reason, with no automatic retry. `clearQueuedContribution` targets individual rows and preserves Undo order. Both agents advertise steering as unsupported, so Steer by default queues.
  - **Elapsed time.** One clock follows the logical turn across narration, quiet periods and corrections. The row after the reply starts keeps the opening indicator's icon and agent verb. With thinking traces hidden, reasoning keeps the opening row or this row and adds no Thinking stand-in; the stand-in remains for a turn with no clock, such as a host that reports no elapsed time, and while other work has taken the row's place. Running workflow progress and timed progress rows belonging to the current turn take its place. If a clipped remote replay omits a run's launch, ambiguous ownership leaves the turn's clock visible. Paused workflows stay in the strip with a paused count and no clock. A waiting input card suspends the parent indicator. The host supplies elapsed milliseconds on focus or reconnect, so the renderer can resume without assuming synchronized wall clocks.
  - **Stop with a draft.** While a draft or pending attachment occupies the primary button, a separate Stop control cancels the running turn. Queue and Enter retain their send behavior. Stopping leaves the draft and attachments in the composer.
  - **`grok.steerByDefault`** (default **true**; **Steer by default** in General settings) is the host's shared setting. Explicit choices carry forward. Off queues mid-turn messages and keeps the on-demand Steer button. On sends messages straight into a running turn that can accept them. The host advertises `remoteSteerByDefault` to pages that support queue delivery, accepts `setSteerByDefault` from those pages, and mirrors the effective setting to open views on configuration changes. Other remotes show the host's value with the switch disabled. Stale pages on a relay that supports queue delivery receive Steer off and cannot write the setting. Typed and dictated follow-ups use `queueOutgoing` in `chat.js`. On a linked tab whose host supports queued submission, the startup lock keeps both in the composer. Once ready, `steeringState` and the session's `initialized` frame tell `chat.js` whether the live turn is steerable; the host decides whether it accepts the attachments. Remotes also require `remoteSteering`. **Steer** on an accepted remote queue sends `steerQueued` with the queue identity and contribution IDs. On the desk it sends `steerSend { text, chips?, fromQueue:true }`. A local rejection has only Edit and Remove. `steerSend` (`sidebar.ts`) claims a nonempty queue synchronously when the joined text and ordered chip IDs match the displayed block and no flush has it claimed. Stale claims leave the queue and composer alone. Direct steers use the composer even when chip IDs overlap. When the host confirms a direct steer during an approval, question or plan review, the waiting card explains that the agent will read it after the person answers. The steer leaves the decision open. The host builds the payload with `buildPromptWithImages` / `buildQueuedPromptWithImages` (same image encoder as a send), and interjects; text-only omits `content` so grok's legacy `{sessionId, text}` wire stays byte-identical, and images ride `content` (`[{type:"text", text}, {type:"image", mimeType, data}, …]`) whose Text block is the rewritten prompt (failed-orphan tags never emitted; no `[Image #N: path]` form) and wins over `text` on a capable CLI. On -32601 during an active, unstopped turn the host emits `steerUnavailable` (latches the button off), **re-queues text and chips**, and warns — a capability gap must never eat a message; grok keeps the actionable "update the CLI" wording there because its method is unadvertised, while every backend that advertises gets the generic sentence.
- **Thumbs on an agent turn (#114).** Grok-only and **opt-in** (`grok.thumbsFeedback`, default off, Settings → General → *Thumbs feedback to SpaceXAI* — desk toggle; remotes show a read-only On/Off status, same as usage stats). Off never shows thumbs; on means when the provider supports it (`decideFeedbackAvailability` requires `userEnabled`). The turn footer (Copy + timestamp) gains up/down once `feedbackAvailability` is true — `session/new` `_meta.feedbackEnabled` or an advertised `feedback` command; Codex/Claude never advertise it — and **only on the most recent completed turn of this process**. A cold `session/load` shows none (the agent's counter restarted). Click sends `_x.ai/feedback` (`ClientFeedbackInput`, `rating_type:"thumbs"`, `rating_value` -1/0/1, no `request_id`, **no `turn_number`**): the agent attributes the rating from its own session tracking. Host-side User-item mapping is not sent because six `SyntheticReason` variants all produce `ConversationItem::User` and most never reach this host (`research/turn-feedback.md`). `-32601` and "Feedback is disabled." latch the buttons off (`feedbackAvailability` false). `client_type` is the host (`extension`/`desktop`) even when a phone clicked; inbound remote is `propose`. No comment box. Local `Session.turnRating` only.
- **Fork (#48).** *Continue in a new chat* opens a copy of the chat in its current checkout on the desk or requesting phone. Grok uses `_x.ai/session/fork` for a whole conversation. Claude, Codex and Muse use the backend's `session/fork` builder after the adapter advertises `sessionCapabilities.fork`. The host advertises `turnForkSupported` with the active conversation's `sessionName`. `forkFocusedSession` gives the copy a leading `(Fork)` tag, carries the upload references and worktree binding, and opens it through the usual history route. Workspace files stay as they are.
- **Muse commands and forks.** The installed CLI's offline stable schema gates independent MSP methods. `MuseSession` advertises Compact and the cached `skill/list` catalog through ACP commands. Manual compaction waits for the terminal item and the host renders its outcome. For a fork, `Projection` maps the durable reply ID to its owning turn and `MuseSession` uses that turn as the inclusive cut. It releases the copy's writer before the host opens it through normal history. See [Muse Code adapter](../research/muse-adapter.md#steering-compaction-skills-and-forks).

- **Fork at a reply.** `ForkPoints` records the last identified reply of a settled live turn and matches its ID on replay. The host annotates that reply and the next adjacent prompt with their cut point, so either remains actionable when the history window moves. *Go back to here in a new chat* includes the reply. *Edit in a new chat* uses the preceding reply and restores the selected prompt's text in the new composer. The first prompt has no preceding reply: the host marks it with the fixed point `FIRST_PROMPT_EDIT` (`fork-points.ts`), live and on replay, for every turn-fork provider except Grok, and answers that point with a new chat on the same provider, model and cwd (`editFirstPromptInNewChat`; `newFocusedSession` / `newRemoteSession` take a spawn that skips empty-chat reuse). The prompt goes in as an id-tagged parked draft, because the composer is still bound to the chat being left until the new chat's identity arrives. Attachments stay with the original message. The host requires a settled turn and a verified point for `forkAtReply`, which is a session-bound `propose` action. Missing IDs, unverified older history, and points before a reported compaction can leave a conversation with whole-chat fork only.
- **Antigravity forks.** AFK creates an empty chat via `session/new` on the parent's process in its profile and checkout. A parked parent resumes through the usual history route first. The host assigns opaque IDs to reply and edit boundaries in the full conversation buffer, then `buildAgyForkHandoff` cuts that same buffer. The text keeps the prompts and replies, chosen by their words alone, then adds each `run_command` or `execute` call from the buffered top-level tool call frames (a subagent's calls are not read): its line with its exit code or status, then the end of its output, newest turn first while the budget allows. The fork opens via the usual history route with its own name and any edit draft. Its private text is stored in `SessionMetaOverride.agyForkHandoff` and prepended to its first prompt as a separate block. The ACP client drops the marked user chunk before any host transcript processing. A successful prompt or successful replay of the marked block clears the pending text. An uncertain first send reloads the chat before retry. See [Antigravity fork limits](../research/antigravity-acp.md#conversation-forks).
- **DeepSeek forks.** `usesTextFork` shares the host-generated points and the `buildAgyForkHandoff` selection and 64,000-character budget. DeepSeek's `bash` and `pwsh` calls supply shell lines and results. The host starts a new ordinary session through the local, editor or linked New route, with the source model, harness and checkout. `SessionMetaOverride.promptHandoff` stores its pending first-prompt text. The named chat retains its harness until the handoff is sent. `sessionHasConversation` recognizes its pending context for draft ownership, New Worktree Session, provider switching and the picker. A provider switch starts the new agent with that same text before binding its chat and linking the branch as the source. The first edit instead starts a fresh chat with the prompt draft. `turnForkSupported` from each host gates the linked controls. A cold reopen with unavailable earlier messages does not offer a whole-conversation fork until the transcript has content. The desk's managed-worktree continuation uses the existing private transcript-file handoff. See [DeepSeek ACP](../research/deepseek-acp.md#conversations-and-credentials).
- Sends during a turn fork queue on the original conversation. When the host stops the original Codex process to open the copy, it appends those queued messages and file chips after any edit text in the copy's draft. `restorePersistedDraft` returns the draft to the desk or phone that opens the copy. A source process that stays live flushes its own queue when the fork finishes.
- **Legacy Grok worktree RPCs.** The app retains the Grok list, apply and remove paths for existing Grok-created checkouts under `~/.grok/worktrees/`. The CLI can return `unsupported` on -32601. New sessions use [AFK Pilot-managed worktrees](#worktree-sessions). The wire parsers and historical probe notes are in `src/worktree.ts` and `research/worktree.md`.
- **Rewind (P2-9).** Choose *Rewind* on an earlier prompt (or `AFK Pilot: Rewind Chat`) → `_x.ai/rewind/points` lists restore targets and `_x.ai/rewind/execute` rolls the chat back. The chat action offers Keep files (`conversation_only`) or Undo files (`all`, restoring Grok's file snapshots) when the host advertises `rewindKeepFiles`. The latter remains the command palette's QuickPick and older view behavior. Both RPCs return `"unsupported"` on -32601. Pure `parseRewindPoints`/`parseRewindExecute` in `src/rewind.ts`; wire notes in `research/rewind.md`. **Rewinding to N DISCARDS N and its response** along with everything after (probe-verified, `research/rewind-semantics-probe.cjs` — the tip IS a legal target).
- **Edit and resend (#56).** Only the latest prompt offers Edit. Edit targets its own rewind point because execute discards its target. Steered messages have no rewind point, so live/replayed steer bubbles are marked and excluded from mapping. If no exact point exists, the host returns the text to the composer and leaves the conversation intact. Rewind/Edit truncate the live DOM, `Session.buffer`, persisted plan/permission cards, usage log, and `lastPlanVerdict` consistently. Legacy primers and marker turns remain filtered from user-facing point counts. `rewindSession`, `editLastMessage` and `uiConfirmAnswer` are `propose`, not host-local — they move together because `confirmInChat` only settles on an answer, so gating the answer would hang the confirm a remote had just been shown.
  Desk views remove the tail in place. Linked views receive the surviving
  transcript window. The host cuts its buffer at the same prompt boundary used
  for linked replay, including loaded prompt chunks. A linked view applies a
  legacy tail deletion only when fewer than ten prompts are present and the
  replay's first frame after any plan or permission queue frames is not a prompt
  (evidence its start was kept). After a truncation in an ambiguous legacy window, indexed
  actions stay disabled and a live notice can request one replacement replay.
  A legacy host can also reject a request when its restore points cannot be
  matched to the linked window.
- **Composer prompt recall.** Up in an empty composer recalls the newest rendered prompt. Up and Down walk the rendered user bubbles while the recalled text stays untouched. Down after the newest restores the empty composer. The slash and file popovers retain their arrow keys. Remote clients recall the history their current view has loaded.
- **Prompt navigation and image copy (#150).** `#prompt-prev-btn` in `media/chat.js` is an opt-in circle beside the unchanged `#scroll-bottom-btn`, off unless Settings → Advanced → *Experimental: Previous prompt button* is on. That preference is client-local (`grok.promptNav` / `grok.remote.promptNav` in `localStorage`, a `localOnly` settings row) — no wire message, no policy row, no host config, and it therefore works on remote for free. Previous only: forward is the direction that cannot work, because the last screenful of prompts share the terminal `scrollTop` and no scroll brings them to the viewport top. It has no shortcut; within an answer it targets that answer's starting prompt, found by walking live rendered user bubbles excluding queued sends, so a truncated remote snapshot navigates only what it has. The jump marks its target (`.prompt-nav-target`) because the control sits at the bottom and the prompt arrives at the top; any real scroll gesture drops the mark. Unlike the scroll pill it stays available while stuck to the bottom, which is where “what did I ask?” actually comes up. The enlarged image viewer's Copy image button writes PNG pixels on the reader's device. `requestImageOriginal` / `imageOriginal` carry original bytes via an opaque handle; `requestImageFull` remains the bounded enlarged-preview contract. Both use handle/path authorization, rechecked after reading; staged images also require a reference in the requesting session and an authorized project. Original transfers use the 25 MiB media budget, refusing oversized sources without resizing. Older hosts/relays leave copying unavailable rather than supplying preview pixels. The relay needs no change for either: it ferries host-protocol messages opaquely (`ProtocolMsg` is `{ type: string }`) and names no message type of its own — remote copy follows a `sync-ui` deploy of the client, which is what makes the browser new enough to ask.
- **Find in chat (#99).** In-webview find (`openFind` in `media/chat.js`) — ⋯ → Find in chat (beside Export), Cmd/Ctrl+F on desk/VS Code only (`!IS_REMOTE`; Mac find is Cmd+F so it does not collide with `grok.composerForward`), and Command Palette `grok.findInSession` (`{type:"findInSession"}`, host-local, transient). Slides in under the top bar. `CSS.highlights` + `Range` (no `<mark>`); without the API, count + navigate + scroll. Collapsed tool/command/subagent rows are searched and expanded on hit; `body.thinking-hidden` matches are counted (`N in hidden thinking traces`) and stay out of next/prev until included. Navigation calls `setStickToBottom(false)` and never `forceScrollToBottom`. See `research/find-in-session.md`.
- **Run progress (P2-10).** How each agent sends subagents and workflows, and why the cards look the way they do: [subagents-and-workflows.md](subagents-and-workflows.md). `parseRunProgressUpdate` normalizes workflow and goal frames. Workflows and subagents share one header (`makeDelegationHeader`: icon, kind, name, step dots for workflows only — past four, three dots around the current, failed or first unfinished step, or the last three when every step is finished (`windowWorkflowDots`) — status, time, and a chevron only when there is something to open). Live workflows, helpers and subagents have a muted launch trace in the transcript and a row in the shared work panel alongside background commands. The agent row holds its clock and Stop where the host supplies a token. Its name jumps to the launch, as a command name does. A separate disclosure opens the available task and activity. The same keyed card supplies the details and returns to the launch position as a report on settlement. Muse projects live shell item revisions with `backgroundStatus.state: "backgrounded"` (or the SDK’s `background` flag) into the same background-command snapshot, keyed by native item and ACP call IDs. The advertised `task/stop` capability supplies Stop. A self-started Muse turn has native start and completion edges. The adapter publishes these through session metadata and the host uses the existing background follow-up turn listeners, giving its reply a fresh working row and timestamp. The strip starts collapsed, even for one item. Its disclosure gives a count and names, with blocked workflow names first and a visible attention label. Open rows are in estimated start order from reported elapsed times and observed starts. The outer disclosure and each workflow’s details retain their open state across frames. A finished run becomes a collapsed report at its original transcript position. Cold replay anchors a card after its launch row when the Grok receipt supplies the matching `rawOutput.run_id`. The host reconciles unfinished buffered runs against CLI workflow state before replay and on a two-second poll (`src/workflow-state.ts`), even without a viewer. `refreshWorkflowCompletions` repairs every buffered frame for the run in place, cloning the newest terminal observation into each replay position and delivers an unbuffered `runProgress` with optional `replaceOnly: true` through the existing local/session senders. Clients update an existing card or parked history entry without appending outside their window; snapshots carry ordinary frames at their original positions. An absent host-buffer entry is not rediscovered. Older hosts omit the hint and retain ordinary rendering; older receivers ignore it, so they can still append an out-of-window live repair. `syncWorkflowPin` renders the shared card as a CHILD of `.composer`, with an independent disclosure per workflow. The strip is removed when no live work remains. Child rather than sibling on purpose: `.scroll-bottom-btn` and `.prompt-prev-btn` are absolutely positioned against the composer's padding box, so a pin outside it is painted over by both. While a run is live in this view, two minutes without a frame shows "no update for 2 min" in its row unless it needs attention, which takes precedence. The workflow row keeps Pause or Resume beside Stop when available. Expanding it hides the header dots and shows the stepper, one row per agent (tokens when above zero), the pause message, then the result through the reply renderer with the conversation's copy control and a muted token total. Header dots and agent rows use 9px state markers. The stepper rings are 14px. Green means done, blue active, grey pending (dashed for unknown, slashed for stopped), and red warning triangles mark failures. Each agent row discloses its own observed activity only when there is detail to reveal. Valid JSON results without a recognized prose field render as fenced JSON. Receipt age never implies token activity, and no workflow indicator animates. Optional fields gate their affordances; `displayName` never falls back to a run id. A named workflow suppresses its generic tool marker only when exactly one run has the matching display name and the tool has no reported failure. Lifecycle status controls Pause/Resume/Stop and completion independently of the current phase. Additive `workflowContent` preserves result/pause provenance; new clients omit ambiguous legacy `detail` rather than treating event diagnostics as output. Goal percentages remain completion-only. See `research/run-progress.md`.
- **Subscription usage (#159).** The ring shows the confirmed all-model weekly limit. A five-hour limit replaces it when at least 80% used and higher than the weekly figure. Missing or expired readings and older hosts without `subscriptionUsage.accountConfirmed` leave the ring on context. The popup keeps the reported windows before context in both app purposes. Antigravity and Vibe omit the empty section. DeepSeek omits it entirely. `refreshSubscriptionUsage` is separate from `refreshContextDetails`, so context redraws never cause billing reads. A chat receives the current snapshot before its first reply. Snapshots mirror under project scope and stay out of transcripts. Resets expire independently and credential changes retire the process binding. [Provider contract and cache boundaries](../research/subscription-usage.md).
- **`_meta.usage` → billing breakdown (#53).** Nested inside the prompt result's `_meta` (and mirrored on the rail's `turn_completed.usage`), extracted by `extractPromptUsage`. `usage.*` is whole-prompt billing across `modelCalls`; flat token siblings are the last model call; `totalTokens` is context size. `costUsdTicks` is fixed-point USD (**10^10 ticks = $1**, per xAI's `UsageTotals` contract). Missing cost/cache fields stay absent and render no row. `addUsage` sums tokens and cost through the same total, gated by `usageIsRealMeasurement` so `/compact` cannot double-count stale usage. Each prompt lives only in the session-id-keyed `SessionMetaOverride.usageLog` at its replay-stable `afterUserMessage` coordinate (successful zero-inference turns use a coverage-only entry); live completion, restore, and rewind all derive the aggregate from that persisted ledger. `enforceCompleteSessionCost` removes aggregate cost unless those coordinates span the whole conversation, while per-turn cost remains visible. Rewind truncates the ledger before recomputing, so discarded turns subtract both tokens and cost exactly.
- **Vision input (image paste/upload).** Ctrl+V in the composer, drag-drop, and the + picker attach raster images (png/jpe?g/gif/webp — SVG deliberately stays a *path* chip so grok can read/edit the source; 20MiB cap per the xAI docs) as inline `{type:"image", mimeType, data:<base64>}` content blocks in `session/prompt`, plus a `[Image #N]` tag line in the text block (`envelope\n\ntext\n\ntags` — text keeps position 0 so `/commands` still dispatch; disk imports carry the origin path in the tag, `[Image #1] (assets/x.png)`, so grok can act on the real file). **The CLI advertised `promptCapabilities.image:false` through 1.0.62 while it accepted the blocks** (verified 0.2.87; 1.0.70 advertises `true`; behavior over advertisement — no capability gate, the `vision-prompt` live test pins it instead; see `research/vision-input.md` + `research/vision-probe.cjs`). Pending images live in a session-NEUTRAL staging dir (`<globalStorage>/image-staging/` — a grok session dir gets deleted by the empty-session cleanup, which would kill a pending screenshot), are pre-read + validated at send (any unreadable image **blocks the send** with chips intact — a dangling tag sends the model hunting for an image it never got), and stay available for preview until the seven-day orphan sweep. `[Image #N]` is stamped once at attach (`allocateImageIndex`, `chips.ts`; `Session.imageIndexHighWater`) and never rewritten — the composer label, the bubble chip and the tag all read that stored index. The high-water resets only when the composer, queue, outstanding Undo and pending corrections hold no images, so a plain send still starts at `#1` while `#2` stays `#2` after `#1` flushes or is removed; tags may be non-contiguous. Authored text is copied verbatim. The CLI resolves a reference against the images on THIS message (measured, `research/image-index-probe.cjs`); a number from an earlier turn matches nothing. The webview preserves mixed clipboard text and holds submission through file reading and, on hosts advertising `imageReceipts`, the matching chip response. The host binds asynchronous writes to the original session and composer. An identified paste that reaches a different session receives the existing attachment warning immediately. Send, Queue, Steer and the first New worktree prompt wait for that composer's in-progress writes. A partially displayed selection counts each attachment id once. The host resolves the selection against its own chips. If staging fails, ordinary submissions return to the original composer and a worktree request leaves its draft in place. Attachment warnings are transient. Reconnecting restores the current chips.
- **Large clipboard pastes.** Hosts advertise the 1 MiB UTF-8 limit in `pasteTextMaxBytes`. Above 32 KiB, the shared composer posts the text with its bound session id when known, and a newer host refuses a mismatch visibly. It posts the text to the bound host session and shows a removable **Pasted text.txt** chip after staging under global storage. The remote paste fits the relay's 36 MiB WebSocket ceiling even with JSON escaping. The host supplies the staged text to the agent in the prompt, with recognized credentials masked and rebuilds the chip on transcript replay. Older hosts keep native text paste.
- **Remote document upload.** `initialState.capabilities.uploadFile === true` is the additive host capability proof; an updated web portal may then send `{type:"uploadFile",name,data,sessionId?}` with base64 bytes. The host re-validates the sanitized basename, six-extension allowlist, and shared 20MiB cap, stages to `<globalStorage>/file-staging/<uuid>/<basename>`, and routes the path through `addDroppedFile`, producing the same explicit path chip and `Attached file:` prompt as local drag-and-drop. Sent documents are retained in `SessionMetaOverride.uploadedFiles` until the last referencing session/fork is deleted because Grok reads the path lazily; only unreferenced orphan directories are swept after seven days.
- **Command details (#41).** Grok Build delegates shell commands to the host through the mandatory `terminal/*` handlers, while other agents may execute commands themselves. Each ordinary shell command row carries a collapsed-by-default expandable detail — a Claude-Code-style **IN/OUT block** on the shared code-chip surface: IN = the FULL command text from `rawInput.command` (grok truncates its titles), OUT = captured output (up to 100,000 characters) — IN and finished OUT are **capped to the first `MAX_COMMAND_PREVIEW_LINES` (6) logical lines, no inner scroll** (#71; pure `commandTextPreview`), the rest reached via **"View all"**: VS Code posts `openText` (untitled tab; commands carry `initialState.commandLanguage` from `commandLanguageForDialect`, output omits language so the editor can detect; a real shell command — `rawInput.command`/`.cmd`, or an `execute` approval card — opens under a `# Command` first line (`REM Command` for cmd) because VS Code names an untitled tab after its first line (#175), while MCP arguments, Read paths and output open verbatim); desktop with `capabilities.previewInApp` opens the in-app overlay (`openPreviewOverlay` — highlighted via `GrokSyntaxHighlight`, Copy / Save As through filename-bearing `openText`; a Read fetches the whole file via `readProjectFile` and marks the agent's lines on the `.tdl` gutter, with **Open in file panel** when the path is in-workspace); an older desktop host that never sent the flag still opens the bare viewer window; on a remote client (no host editor) it **expands inline** (`IS_REMOTE`, the same audience-split the diagram export uses) — a single long logical line shows in full. Snapshotted at `terminal/release` in `acp.ts` (`commandDone` → `commandOutput` host message; the buffer is exactly what grok received — same byte cap — plus a 100K display cap via `capCommandOutput`). Every tool row is ONE line (`.tool-item-label` span, CSS-ellipsized at the row edge as backstop; `toolLabel`'s 40-char clamp is the deliberate scannable-summary trim — the full text lives in the detail; an unpredicted title over `TOOL_LABEL_MAX` (50) is `middleElide`d (both ends kept) and the label span's `title` is the full string; a parent shell command row shows the agent's purpose where available or the whitespace-collapsed command, middle-elided at `TOOL_LABEL_MAX` (50) with the full label in its tooltip. Subagent tool rows retain compact `commandProgramLabel` labels (program plus one bare subcommand), and do not have the parent command's IN/OUT detail; a lone RUNNING command's group is expandable immediately (`cmd-single` — header chevron shows mid-run and expanding auto-opens the row's IN/OUT; multi-tool groups keep their chevron until the batch closes); expandable command rows carry a TRAILING chevron (› collapsed ↔ v expanded, `expanded` class) + hover brightening (`has-details`, `wireCommandToggle` — plain rows like the output poller don't react), and clicks inside the block never collapse it (text selection). Exit codes merge into the output. Exit 0 with output is silent, and exit 0 with **no** output renders a muted `✓ done · no output` marker (no empty `(no output)` pre). Unless cancelled, a non-zero exit adds a failure count to the plain group summary, a Failed prefix and triangle to the row, and an Error label and exit code inside the command details. A live kill (`commandOutput.cancelled`, always stated by this host — true from `commandDone` when `exitCode` is null or when the person stopped a Grok background command, which can carry a nonzero exit; false on every other `commandOutput`, including session/load hydration) renders a muted `[Cancelled] no exit code` when no exit code is reported, or a muted `exit N` otherwise — the webview keys that marker on the field when present (`commandOutputWasCancelled`), and on `exitCode == null` when an older host omitted it (those hosts never hydrated replay output); not `state.replaying`. Output attaches by **two paths, one per agent execution model**: **grok-build** delegates commands via `terminal/create`, so the client snapshots the buffer at release and attaches by confidently attributed tool-call ID, or by exact command string when no such ID is available (`commandOutput` → `state.pendingCommandDetails`, `attachCommandOutput` in chat.js) with a standalone fallback row so output is never dropped; the **cursor/Composer** agent runs commands in its own CLI-side persistent shell (never `terminal/create`), so its output rides the **completed `tool_call_update.rawOutput`** and is attached by **`toolCallId`** (`maybeAttachToolResultOutput` + the pure `extractToolResultOutput` in webview-helpers.js — unfenced string + the same 100,000-character `capCommandOutput` as the host, so a buffer rebuild of a live Claude row still has OUT; order-independent, because Composer runs commands in parallel and finishes them out of issue order, so a FIFO/order-based guess would misattribute). Do **not** gate that attach on `state.replaying`: `historyReplay` also wraps in-memory rebuilds (`focusSession` / `rehydrateWebviewFromFocused`), and live Claude has no `commandOutput` in the buffer. Both paths reference the same `details` node stored on the `pendingCommandDetails` entry (keyed by both `command` and `toolCallId`), which survives a lone command's flatten to `.tool-flat` (the flatten MOVES the chevron + details nodes). `grok.expandCommandOutputs` (webview-only, default false; Settings → General → **Expand tool details** — label renamed to match the two Command-Palette commands, setting KEY unchanged; mirrors the showThinking pattern via `applyExpandCommandOutputs`) pre-opens every detail **and** every detail-bearing tool GROUP (a group is detail-bearing iff it has a `.has-details` row — a command's IN/OUT, a Read file's View all, or an edit's diff; search/list-only groups stay collapsed). **Read rows (#122)** reuse the same IN/OUT + `appendCommandPreview` View all chrome: IN is the path, OUT is `content[].content.text` (or `extractToolResultOutput`); the title adds `lines a-b` from `rawInput.offset`/`limit` (1-based; 0→1) or completed `FileContent.total_lines`, and invents no numbers when those are absent. — the group open state is applied both live (`applyExpandCommandOutputs`) and at group finalization (`closeToolGroup`) — except on a group the **user** has toggled (`el._userToggled`, set by the header click), which `closeToolGroup` leaves alone: expanding a *running* batch to watch it must not be undone the instant it finishes. An explicit setting change or Expand/Collapse-All latch flip still force-applies through `applyExpandCommandOutputs`, so a global action always wins. On-demand, the Command Palette `grok.expandAllToolDetails` / `grok.collapseAllToolDetails` (titled *…(This Chat)*) → `sidebar.setAllToolDetails` **`emit`s** (not `post`s) a `setAllToolDetails` host message that flips a per-session **latch** — `state.toolExpandOverride` (tri-state `null | true | false`) in chat.js. The latch force-expands/collapses **every** group (incl. explore/edit) + IN/OUT box — including a still-running batch — and keeps applying to later tool calls, because all render points flow through the effective-expand helpers `groupShouldExpand`/`detailShouldExpand` (`override ?? persisted-setting`). It beats the persisted setting (last action wins; flipping the gear switch or the `expandCommandOutputs` message clears it), **rides the session replay buffer** (the `emit`, not a `post`) so it survives Agent-Dashboard focus-swaps, and resets on a cold reopen (`resetForNewSession`) — never persisted to disk. CSS shows a running group's chevron once it's `.expanded`. Failed non-shell tools surface their reason via `toolFailureText`, which mines variant-keyed `rawOutput` blobs (e.g. `list_dir` → `NotFound`, `read_file` → `FileReadError`) after `message`/`content`/`error`, else the generic "Tool call failed." Radius scale: bubble 12 → block code/IN-OUT 8 → inline chip 6 (`--chat-radius-*`). `session/load` does not re-run terminals. grok 1.0.5+ replays a completed execute `tool_call` whose `content` is raw stdout — never `rawOutput.output_for_prompt`, which prefixes `exit: N`. Claude replays two rows: a pending `tool_call` whose `content` is the tool description and whose `rawInput.command` (also `title`) is the command, then a completed `tool_call_update` whose `rawOutput` is the bare stdout string and whose `content` is that stdout wrapped in a markdown console fence — prefer the string, join the command by `toolCallId`, `exitCode` stays null. Codex's pinned ACP adapter (1.11.0) replays command launches and settled results on `session/load`. The result update carries `rawOutput.formatted_output` and `exit_code`, joined to the launch by `toolCallId`. The host emits the same `commandOutput` (`commandOutputForToolCall`, replay-only, same 100K cap, `cancelled: false`). An unrecognized provider shape degrades to no OUT. **MCP calls reuse this shell:** `prepareMcpToolCall` (`src/mcp-tool.ts`) folds grok `search_tool` into the explore tool-group (`kind:"search"`) and drops Codex `mcp__<server>__startup` throughout its lifecycle (failed startups go to the host log, with the server name and forwarded text), reads provider metadata before argument-key heuristics, always stamps `detailInput` on recognized MCP rows (`null` while Claude args are pending, `{}` for a no-argument call), and emits `commandOutput` joined by `toolCallId` from the complete measured per-provider result (not ACP `content`; grok/codex omit it): Codex `result.content` text plus pretty-printed `structuredContent` (or `error` when non-null), grok `OkayOutput` and any sibling `output` variants, Claude a content-block array (non-text leaves a JSON trace) or a string `rawOutput` shown verbatim (the completed update only — not `_meta.claudeCode.toolResponse`). That MCP `commandOutput` always states `agentSawCut: false` so the webview does not claim the agent saw the 100K display cut; shell `commandOutput` states `agentSawCut: true`. An older host that omits the field is worded as `output truncated` with no attribution (`commandOutputTruncationNote`). Webview qualification is `rawInput.command` / `.cmd` / `detailInput`. Session export keeps MCP rows on the generic tool path — `detailInput` is not a shell command. Shapes: `research/mcp-shapes.md`.
- **Command purposes.** Shell transcript rows, the running group header and Markdown export use the agent's
  `description` or Antigravity's `toolSummary` where supplied. Parent rows without
  either fall back to the command text, capped with `middleElide`; subagent rows keep the program label. The header names the newest active call by
  `shellToolPurpose`, else the command text, capped with `middleElide`. A call with neither
  yet (Claude sends a command before its description) keeps the previous name, so
  **Running command** shows only before any call in the group names itself.
  The background strip uses the command purpose where available, including a late
  background snapshot which also refreshes the active header. Approval cards, notifications, and the
  row's IN detail show the command itself.
- **Tool failures.** Failed tool rows use a neutral warning marker. Subagent and workflow cards highlight failures in red. Tool groups count the calls the agent reports as failed, and an expanded failed top-level row shows the reason it reported under Error. Turn errors and failed agent messages retain their error styling.
- **Long user messages.** `shouldCollapseUserMessage` shows a five-line preview when at least three lines would be hidden. The same **Show more** and **Show less** controls work in live chat and on replay.
- **Edit diffs inline (#45).** Every `kind:"edit"` tool row carries an always-visible `+N −M` change count (green/red, rolled up only for completed calls onto the collapsed group header as **path-deduped** totals, e.g. *Edited 2 files · +7 −2*) **plus** an expandable inline diff on the same detail surface commands use — so an edit is auditable in chat even under **Auto-accept**, where no permission card fires. This is decoupled from the permission flow on purpose: the diff `content` block (`type:"diff"`, with `oldText`/`newText` = the replaced region) rides the `tool_call_update` regardless of permission mode, and whether a permission card even appears is grok-build/platform-dependent, not a config toggle (verified 0.2.99: default config sends 0 permission requests for in-workspace edits; `research/edit-diff.md`). `diffLines` in `webview-helpers.js` normalizes CRLF and keeps line terminators for comparison. Empty text has zero lines. When both nonempty regions omit the final newline, the comparison treats both last lines as terminated. A final newline terminates a line, a further newline adds a blank line, and changing only the final terminator replaces one line. Permission previews count the same lines. `computeLineDiff` trims common ends before diffing, uses bounded Myers for larger edit regions and strips terminators for display. Counts and line numbers come from the diff before preview windowing. `collapseDiffHunks` keeps three context lines around each changed region. The Files panel diffs the full capped snapshot before taking a window around the selected change. `computeLineDiff` trims the lines shared at the start and end before diffing, so a small edit to a large file shows only the changed lines. **A block is expanded into one hunk per replaced SITE** (`extractDiffSites` in chat.js): the block's `oldText`/`newText` is the search *pattern*, so a `replace_all` block describes only the token and alone renders 148 occurrences as one meaningless `+1 −1` — `_meta.details[]` is the complete account (one entry per site, `{old_string, old_line, new_string, new_line, context_before, context_after, line_prefix}`, real 1-based **post-edit** file lines; verified 12/12 against ground truth, `research/edit-diff-lines.log`). Per delivery shape: **completed + session/load** carry `details[]` → a site each, rendered `line_prefix + old_string` → `line_prefix + new_string` (there is **no `line_suffix`** on the wire, so the line's tail is genuinely unavailable and is not reconstructed); the **echo** carries no `details[]`, only a first-site-only block `_meta.{old_line,new_line}` → one approximate hunk the completed update then upgrades; neither (a whole-file Write's `_meta:{}`) → one hunk seeded 1 via `fileLineOr1` (also the guard for absent/bogus — 0/negative/non-number). A creation (`old_string:""`) takes no prefix, so a new file stays pure adds instead of the prefix becoming a phantom del. `buildInlineDiffRegion(hunks)` renders them **Codex-style**: **ONE `.tool-diff-region` per BLOCK holding N hunks** (never one region per site — 148 sites would otherwise stack 148 boxes) of `.tdl` rows, each a `[+/− sign][line-number gutter][code]` grid with a subtle per-line tint; each hunk seeds its own gutter, and a quiet `.tdl-sep` hairline parts **non-contiguous** hunks (never before the first, never between contiguous ones). the region shows the first `DIFF_PREVIEW_LINES` (12) rows with a **"Show more"/"Show less"** toggle that grows it **inline, no inner scroll** (#71; remote-safe, unlike the host-local `open diff →`); `MAX_INLINE_DIFF_LINES`=400 is the hard budget **across** a block's hunks (1000 sites must not paint 2000 rows), the `open diff →` remainder note hidden until expanded — but the `+N −M` is summed over **every** site *before* the cap, so a capped render still reports the true magnitude. Del shows the old-side number, add/context the new-side. The gutter track sizes per region to the widest number rendered (`--tdl-num-w` = `max(4ch, digits+1)`) — 4ch through 999, wider only for a 1000+ line file. The `+/−` glyph is a color-blind affordance beside the border. Colors are **Codex's exact palette** (`--tdiff-*` CSS vars, dark default + `body.vscode-light` override): add `#40c977`/`#00a240`, del `#fa423e`/`#ba2623`, backgrounds the same at 23%/15% alpha — reused for the `+N −M` stat too. `applyToolDiffs`/`attachDiffPreviewToToolItem` handle BOTH the live `tool_call_update` and the session-load completed `tool_call` replay shapes (#30); a single call can carry multiple `diff` blocks (rendered as an array), each getting exactly **one** `open diff →` (per-site would emit 148 buttons; its payload stays the block's own `oldText`/`newText`). **grok reports each edit's diff twice** — an optimistic pre-write echo, then the authoritative completed update — and for a whole-file Write that OVERWRITES a file the echo carries `oldText:""` while the completed one carries the real prior content, so the echo must not win: idempotency is keyed on `item._diffSig` (the serialized diffs, **sites included**, so the `details[]`-seeded render outranks the echo's approximate one), making an identical replay a no-op while a *different* later diff repaints the row (reusing the detail node, or `wireCommandToggle`'s listener would strand + double-bind). **Totals update when an edit completes**. A pending diff stays available to preview. A status-only result can add it to or remove it from both the group and the turn by tool call ID, including during replay — the data is on the wire ~2.2–3.3s before the turn ends (`research/edit-diff-timing-probe.cjs`). `recomputeGroupDiffTotals` *recomputes* from the rows' `_diffStat` (so a corrected row replaces rather than double-counts) and `paintGroupDiffTotals` owns a `.tool-group-diff-totals` span, re-painted after each of the two things that wipe the header: `addToToolGroup`'s per-call `hdr.innerHTML` rebuild and `closeToolGroup`'s label reset. Painting earlier still, from the initial `tool_call`'s `rawInput`, is deliberately NOT done: it buys ~30ms and reconstructs the same wrong `oldText:""` for a Write. None of this expands anything — totals ride the *collapsed* header; only `grok.expandCommandOutputs` / the latch open rows. The native `open diff →` link (→ `sidebar.ts` diff editor) stays on VS Code and older hosts, and is never drawn on a remote, where it posted a host-local message nothing could answer while the inline diff it would have opened was already on screen above it; desktop `previewInApp` routes it into the same overlay at full size (`requestDiffPreview`) instead of a bare window, with **Open in file panel** when the path is in-workspace. `summarizeTools` counts unique diff paths, falling back to `toolFilePath` for calls without a diff. The tool row keeps the total across all blocks. **Turn-level file summary (#83, @datvm).** At the end of an agent turn that mutates files, a **Changed N files · +A −R** card lists each path (case-insensitive path merge; multi-edit **sums** every edit's +/−) with click → a whole-turn diff where a baseline is available, otherwise the capability-scoped fallback described below; deletes via ACP `kind:delete` or shell `Remove-Item`/`rm`/`del` (`parseShellDeletePaths`) show as **Deleted**. For mixed Codex patches `applyToolDiffs` keeps each block’s `_meta.kind`. An `update` stays M even for a move from an empty file. A `delete` shows D with its own removed lines counted once in the totals. A path-only deletion has no line count. `recordTurnChanges` stores each completed call’s deletions and per-block counts together under its ID in `turn.edits`. Updates replace that list in place and failure removes it. `aggregateTurnEdits` groups the flattened entries by path, including repeated blocks within a call. A fallback tap reveals the matching block in the last tool row for that path. Shell changes without a diff or a recognized delete stay out of scope (`research/edit-diff.md` § Turn-level). `turnDiffSummaryEnabled()` requires Coding purpose and a visibility preference that defaults to on. Both coding presets enable visibility. The header is a native button with a chevron and `aria-expanded`; it toggles that card's file list and Open Changes foot, preserving its state through live repaints. `grok.expandDiffCard` defaults false, independently of tool details and the session Expand/Collapse All latch. A live preference change applies to every loaded card through `applyExpandDiffCard`. Like `promptNav`, this preference is host-backed on desk (including the separate IDE Settings webview): `setExpandDiffCard` writes global config, the listener broadcasts `expandDiffCard`, and initial state carries the default. The remote stores its own choice in `grok.remote.expandDiffCard`, ignores the desk's initial-state value, and both protocol directions are `host-local`; old hosts that omit the field leave desk cards collapsed. Knowledge work hides cards with `hide-turn-diff-summary` without removing them. Both appends go through `appendTranscriptChild`, so a card lands in the history park during hydration and never inside a transcript mid-wipe; the park saves and restores the live turn's tracker across the replay. At each live prompt boundary, `startTurnDiffBaseline` starts `git stash create` behind `gitRunGate` without awaiting it; a clean tree uses the captured HEAD SHA. Capture failures, busy repositories, tool activity before capture completes, and late completions after a turn/session change leave no usable baseline. The host retains at most 100 turn identities, their repository-bound SHAs, and bounded maps of pre-existing untracked paths to loose blob IDs; `captureGitTurnBaseline` excludes ignored files, drops the entire map above the path-count cap (hundreds of untracked paths mean an unignored build directory, where an arbitrary subset buys nothing), and skips only the offending file above the per-file byte cap (one large artifact must not cost its small neighbours their diffs). The additive `turnDiffBaseline` frame stamps identity and cwd onto the card; `turnFileDiff` requests that identity and a path, never a ref. Its handler repeats `gitFileDiff`'s root fence, then compares a mapped untracked blob with the current file's blob regardless of current status. Other paths keep the live changed-path fence and the baseline-SHA or new-file diff path. `turnFileDiffResult` carries the capped patch to the requester. `parseUnifiedDiff` ? `patchRowsToDiffHunks` ? `buildInlineDiffRegion` renders every file's hunks together in its card on all chat surfaces. **What an absent baseline means depends on the HOST, so it is a capability, not a fallback.** `turnDiffBaselines: true` in `capabilities` (opt-in field presence, `sidebar.ts`) says this host captures them at all; a host that omits this capability keeps the original behaviour — the row stays a button revealing the tool call that made the edit, and the card says nothing. On a host that DOES keep them, an absent baseline means the map died with the window (it is in memory, filled at turn start, never persisted), and the reveal is withdrawn rather than offered: it opens the LAST edit of a file the turn may have edited three times, while the row's own `+/−` describes all three, so the row and the thing it opened disagreed and the counts were the honest half. Those rows become plain text and a `.turn-diff-summary-note` at the foot says the diffs are kept only while the session stays open. `revealToolDiff` is still wired for the third case — a baseline exists and the host's git capture failed. On a desk, `open diff` sends the host-local `turnFileOpenDiff` through the same baseline/root/path fences: it reads the complete before side from the captured blob or commit (empty for a turn-created file) and the current file via `readFileForDiff`, then opens a `Turn diff:` tab (`preview: false`) outside permission cleanup; Electron uses its host diff viewer because the in-app overlay only has the capped patch, and remotes offer no native control. Untracked content present at turn start uses blob-to-blob patches; newly created untracked files and turns whose untracked capture was skipped retain the whole-file addition preview. Blob IDs never cross the wire. Current file contents include the user's mid-turn edits. Row totals remain the wire-edit sums; the projects rail retains its separate renderer. Beneath the rows, an **Open Changes** link takes the card's question (*what did this turn touch*) to the next one (*what is uncommitted now*), which until then meant finding the panel and pressing a glyph. `filePanelController()` finds the mounted panel — deliberately not `previewFilePanelController`, which is gated on whether previews open in-app, a different question — and the link appears only when that panel answers `canShowChanges()`, so a knowledge-work session, a folder that is not a repository and a panel too old to know the method each get silence rather than a dead control. Capability detection on the method, never a version.
- **Generated media (v1.4.x).** `/imagine` and `/imagine-video` report generated paths in completed tool results. `isMediaGenToolCall` / `extractGeneratedMediaPaths` detect them; `postGeneratedMedia` forwards only paths whose canonical targets remain in the provider's generated-media root. `asWebviewUri` streams trusted files; a size-capped `data:` fallback is allowed only after that trust check when the surface has no served root. Codex inference additionally requires UUID / `exec-UUID` adapter ids and resolved containment under `generated_images`. Wire format + probes: `research/image-generation.md`.
- **Subagent rows.** A delegation is a tool call whose `_meta["x.ai/tool"].name` is `spawn_subagent` (grok-build) or `Task` (the Composer agent) — that marker is **authoritative both ways** for the pure classifier (`isSubagentToolCall`, `webview-helpers.js`): grok titles Grep/Read calls with their query/filename, so a grep FOR "spawn_subagent" is titled exactly that and title matching false-cards; without `_meta`, exact tool names + `rawInput.subagent_type` + the legacy background heuristics apply (the `get_command_or_subagent_output` poller stays excluded). The finished card renders the shared delegation header with *Subagent*, the description, status and any reported or observed duration. `setSubagentTitle` keeps the description through Composer's untitled completion update. The result is closed by default, renders like a reply and is copyable, with tokens in a muted line inside. `cleanSubagentOutput` strips the CLI envelope (plumbing tags, lead-ins, one wrapping `<response>` pair, the Agent ID hint) — every pattern optional and never throwing. Completion shapes differ: grok-build's foreground `tool_call_update` carries `rawOutput.SubagentCompleted` (output + duration_ms); Composer's carries only untitled text (`rawOutput {type:"Text"}`, no duration); a **background** spawn "completes" instantly with a started-ack (skipped — not the result) and its real output arrives on the `get_command_or_subagent_output` poller's `TaskOutput`, matched back to the card by task id (`maybeFinishSubagentFromTaskOutput`). **On cold `session/load` that poller output is FLATTENED to a text blob** (`=== Task … === / Command: [subagent:…] / … / === Output ===`, not the live structured shape), so the restore path parses it back with the pure `parseSubagentTaskResult` (`webview-helpers.js`, subagent-only — a backgrounded shell command polls the same tool and is left as a normal row) and `maybeFinishSubagentFromTaskText` folds it into the card + drops the redundant poller row (else a restored background delegation showed a stuck card + a raw `[subagent:…]` row). **Failure/cancel are threaded through BOTH the tool-channel completion AND the lifecycle rail** (a completion routinely races ahead of the lifecycle, so the marker can't live only on one) — a failed card shows its status beside a warning triangle and a cancelled card reads muted; `finishSubagentCard`'s already-done early-return upgrades a late status marker, not just a late duration. The restore-created card is marked `subagentReplayed` and excluded from **live** lifecycle matching (mis-attribution guard) but NOT during replay (`state.replaying || !replayed`), so it still consumes its own re-forwarded lifecycle. The `subagent_spawned`/`subagent_finished` lifecycle stream is delivered **two ways**: on the LIVE `_x.ai/session_notification` rail (→ `xaiNotification`; the pure `isSubagentLifecycleUpdate` in `acp-dispatch.ts` re-routes it to the same `subagentUpdate` channel the webview consumes) and on the persist/replay `_x.ai/session/update` rail (→ `subagentLifecycle` → `subagentUpdate`, for `session/load`). `subagent_finished` fills `duration_ms` + the child's output — the duration Composer's tool-channel completion lacks (probe-confirmed on 0.2.101; earlier 0.2.93 measurements watched only the persist rail, which never fires live, hence the old "the CLI only logs these" note). Lifecycle tagging prefers an exact `subagent_id` match and only then the first untagged FIFO card (`tagSubagentChildSession`) — a started-ack can tag card A before `subagent_spawned`, so FIFO-first would steal B. At replay end the renderer applies the same running rule as during a turn. The host can confirm an observed background child by conversation and tool-call ID, and the renderer retains live helper snapshots from its unrendered history. The work row can load that launch without recreating the card. An unfinished historical call without a current turn, a scoped Stop or an observed child lifecycle keeps its readable record with unavailable status. A background receipt keeps its launch status. A fresh foreground launch has a 500 ms grace period, so a child that finishes promptly goes straight to its report. Vibe and DeepSeek launch receipts qualify for the panel only while their owning turn is live. Their hosts confirm normal settlement separately. On grok **1.0.3+** the CLI multiplexes every session onto one stdout (`params.sessionId` is the demux key; captured 2026-08-14): child prose, thoughts, and tool calls arrive live on the child's sessionId after `subagent_spawned` (`child_session_id`). `parseAcpLine` keeps that id; `isForeignSessionUpdate` / `handleSessionUpdate` emit them as additive `childStream` host messages into the matching card (never the parent transcript). A child tool row closes the open prose segment (`closeChildProseSegment`) so the next chunk opens a new `.subagent-prose` below it — the same close-on-tool interleave as the parent transcript. Word-level child chunks batch through `requestAnimationFrame` per card (`scheduleChildStreamFlush` / `flushChildStream`), matching `appendAgent`/`flushAgent`. A child chunk whose session matches no card is dropped. Composer-era CLIs never send child streams — `test/fixtures/composer-subagent-session.jsonl` still pins that shape. grok persists each child as a **top-level sibling session** with `session_kind: "subagent"` — the history list hides those (`SessionListEntry.kind` from `buildEntry`, filtered in `postSessionsList`, which pages by index slots consumed — the `nextOffset` field on the `sessions` message — so hidden rows can't stall or duplicate load-more). Cold `session/load` still does not replay child transcripts into the parent; cards rebuild from the replayed tool calls, which the lifecycle rail tags and finishes. Real wire captures: `test/fixtures/composer-subagent-session.jsonl` (replayed by `test/subagent-replay.dom.test.ts`) and `test/fixtures/grok-subagent-mux.jsonl` (replayed by `test/subagent-mux.dom.test.ts`); deep-dive: `research/subagents.md`.
- **Claude child activity.** `acpClientCapabilities` opts into `subagent-transcript` alongside AIR `asyncTasks`. `ClaudeBackend` uses the `Agent` tool call ID as `child_session_id`. Stamped text, thinking and tools use the shared `childStream` route, with nested activity folded into the outer card. Only an `Agent` card owns a stream: a forked skill's tools, and a child's file edits (`kind: "edit"`), stay on the transcript route, where the edit's diff, the approval card's preview and the turn's changed files come from. Child prompts and usage stay out of parent handling. The normalizer folds Claude’s SubagentHandback tool into the owning Agent result. It reads the live report or the linked child input on replay and removes the delivery receipt only when the full frame matches. A child’s permission request uses the existing session-scoped card and is answered by its original request ID. On cold load, the bundled adapter reads the parent transcript. `prepareChildReplay` checks every project beneath `CLAUDE_CONFIG_DIR` (default `~/.claude`) for the session’s `subagents` folder before importing the SDK. It routes child transcripts beside their owning cards within the replay window. Child history comes from the local provider store. Desk and phone share the existing stream, and phones that skip its frames can still display card status, hand-backs and permissions.
- **Mistral Vibe setup.** `providerState.vibeCli` advertises install availability, asset size and shared progress; `remoteSetup` enables the linked actions. `installVibe` and `cancelVibeInstall` require full remote control and no bound conversation. `installManagedVibe` downloads a digest-verified version into private storage, publishes only a complete package, and leaves user-installed binaries first in discovery. `VibeBackend` supplies the file token store on cloud launches. `startDeviceLogin` starts an ACP client with delegated browser or device authorization, keeps that process until the completion RPC answers and disposes it on cancellation or expiry. The card goes to the page that asked; a cloud machine shares it with every open tab, as for Antigravity. `_auth/status` observes credentials without creating a conversation. Only a verified Sign in grants Vibe consent; a Re-check observes existing consent. Disconnect and Sign out follow the rule below, with Vibe's own ACP `logout` as the vendor logout; a sign-in through `MISTRAL_API_KEY` can only be disconnected. See [Provider login](provider-login.md) and [Vibe ACP](../research/vibe-acp.md). Vibe session identity advertises detected trust files and rewind support. The host anchors trust decisions to the attached session and checks editor trust. `readVibeReplay` captures the attached conversation only between prompts and suppresses all replay updates; it supplies user IDs for reply forks, in-place rewind, and provider continuation. Questions use the existing cards with schema-keyed answers.
- **Logout (#13) and Disconnect (#203).** Settings → Providers sends `logout`; `sidebar.logout()` decides on the host. At a desk it is a **Disconnect**: consent off and the provider's sessions reset via `finishProviderLogout`, no CLI command, the CLI's sign-in left for the next Connect to adopt; a modal asks only when a turn of that provider is in flight. A cloud environment (`isCloudEnvironment()`) and `grok.logout` (`signOutAgentCli`, `signOutCli: true`; a quick pick of Grok plus the connected agents) run the vendor logout. `providerState` entries carry `keepsCliSignIn` on desk hosts, which is what makes Settings label the button Disconnect; its absence (cloud, or an older host) keeps Sign out. Codex observes `codex logout` success before reset. A desk Grok sign-out (`grok.logout`) opens a `grok logout` terminal and resets without waiting; a remote one (the cloud Settings button) runs `grok logout` and resets only after it returns. `resetProviderSessionsAfterLogout` synchronously detaches focused, background, active-remote, and detached-tab sessions before persisted connection-state writes or replacement starts can stall. Drafts with conversation ids enter META before disposal and leave it only after startup succeeds **and a focused/attached composer exists**; detached tabs retain META through desk-first sign-in and restore on their own same-provider, other-provider, or needs-provider reattachment. Notices are transient. Draft-bearing and `needsProvider` sessions survive parking, release, empty sweeps, and reaping. The focused replacement keeps its authorized cwd. Remote policy keeps desk sign-out and durable Re-check host-local, permits retrying an already-connected provider session, and offers headless sign-in for all four providers; cloud hosts have explicit account-action overrides.

**Delegated work Stop.** The current host stamps a live card with a `stopToken` after observing a stoppable native task. The renderer sends `stopDelegatedWork` with the card kind, card ID and token. `GrokSidebar` uses the focused desk conversation or the authorized phone binding. Remote policy admits this control at `propose` and requires a bound session. `AcpClient` checks the connection-scoped token and submits the stop once. The native lifecycle drives settlement. The parent prompt and queued sends stay on their existing paths.

Claude resolves workflow run IDs and Agent tool call IDs to AIR task IDs for `_session/async_task/stop`. The bundled adapter preload admits attributed background Agent tasks to the existing AIR registry and leaves the stopped event as the card's acknowledgement. Muse projects workflow and subagent items through its ACP adapter; a subagent that belongs to a workflow run gets no Stop of its own, because stopping it ends the run. `_muse/stop_delegated_work` resolves the item against the adapter's live view, then submits `workflow/cancel` or `subagent/stop` when the installed method index advertises it. Both providers retain `controlsAvailable: false` on workflows for compatibility with older webviews. A fresh history load supplies no Stop from receipts or historical items.

### Automatic compaction ceiling

Settings → General stores `grok.autoCompactEnabled` and `grok.autoCompactAt` on the computer running the agent. The separate Settings webview and the chat overlay use the same setter. The host broadcasts the saved values to the local surfaces and linked tabs, and sends them in `initialState` on reconnect. A full-access remote can change them without an open conversation.

`startSession` captures the setting for the agent process. Each backend translates it into a launch override. Claude gets a per-session window with a 33,000-token reserve. Codex receives a thread config override and retains its native model cap. Grok uses a percentage calculated from its cached catalog or saved context window and confirms the effective value through session info. A launch with no known window uses Grok's native threshold. A live model or window change can move the token threshold because the launch override is a percentage. Muse passes soft and hard ratios through `muse serve -c`. DeepSeek layers a threshold ratio over its managed profile and retains its output and headroom limits. Antigravity and Mistral Vibe continue with their own compaction behavior.

`AcpClient.autoCompactThreshold` gives the host one effective token value and a source. `contextUsage.autoCompact` is optional and scoped to the active conversation. The webview uses its existing meter when the field is absent and clears the marker when the host sends null. Claude and Codex provide compaction tool updates through their pinned adapters. Grok reports a native notification lifecycle, and Muse reports a terminal compaction item. With the limit enabled, eligible live automatic-compaction reports from Claude, Codex and Muse drive the shared completion notice (manual, replayed, foreign and duplicate reports are filtered out); Grok's notifications take their own path. DeepSeek's ACP stream provides occupancy.

### DeepSeek provider

`deepseek-backend.ts` drives the official dsh ACP bridge for both Default and Minimal. `deepseek-managed-installer.ts` verifies and installs the private Node/runtime tree; `deepseek-auth.ts` resolves host-only credentials and scopes failures. The Windows installer retries access and file-lock errors on the final rename for about 30 seconds. `isDeepSeekCredentialError` requires an explicit credential or authentication signal, such as a structured HTTP 401 status. The context popup offers Default/Minimal after model selection; session/model/generation checks permit replacement only before the first message, otherwise a note explains that a new chat is required. Connected hosts warm the catalog without prompting and discard pending reads when the key changes. Default on Windows selects dsh's official local PowerShell executor through a launch overlay; session snapshots carry the access fact for desk and phone. Default publishes best-effort goal and filesystem-skill shortcuts through `AcpClient.availableCommands` / `commandsUpdate`; `AcpClient.prompt` rewrites only the outbound authored text, retaining typed host transcript records. Skills rescan on start/resume, reopen and send without a watcher; Minimal offers neither family. Manual Compact remains unavailable over ACP, with an explanation in the popup. A DeepSeek launch receipt marks its subagent card "started" with no duration. The host sets `deepseekSubagentsSettled` on a normally settled prompt, and the renderer marks the owning turn's launch cards "finished" with an explanation that any result reaches DeepSeek. On cold replay the completed root turn and root inbox settlement notices must establish settlement of its launches. Cancelled, failed and uncertain turns keep a static launch status. dsh is spawned without the editor's `VSCODE_*` variables. The existing session metadata owns titles and harness choice. `session/resume` restores context. `readDeepSeekHistory` reads the pinned v4 root log once on cold open and projects prompts, assistant text and reasoning, and tool calls/results into the shared replay window. It retains complete parsed rows from a torn tail and strips the text handoff from the first user message. Missing, invalid, foreign, or oversized logs show the existing notice. Warm sessions keep their held buffer and fork points. The shared installer progress frame carries an optional provider discriminator. See [DeepSeek ACP](../research/deepseek-acp.md) for the composition, capability limits and manual probe.

Both DeepSeek compositions use `prepareDeepSeekConnectors` on the shared
`requestSessionWithMcp` new and resume path. Checks resolve stdio commands,
perform initial discovery concurrently and close their client transports.
An answered startup failure retries once without any connectors. The resulting
`planNotice` is emitted after history restoration and travels with the session
buffer to linked views. The host's private preload keeps connector credentials
outside the session declaration. `image-acp-loader.mjs` negotiates the image
flag and eligible route ids from the pinned bridge's own model declarations,
without changing the configured default. `AcpClient.acceptsImageAttachments`
gates staging and prompt admission. The optional `imageAttachments: true`
field travels on `session` and `modelChanged`, also in snapshots, for the
confirmed selected route. The renderer preserves an incompatible composer chip
and refuses send; an older host's missing field keeps the photo action hidden.

Antigravity and DeepSeek advertise `remoteSetup: true` per provider in
`providerState`. Only that capability enables remote install/key controls; an
older host keeps the computer-only status copy. The existing `installAgy`,
`installDeepSeek`, cancel, `agySignIn` and `deepseekConnect` messages are inbound
`full`; `agyInstallProgress` is mirrored and setup responses are sent through
`postProviderSetup` to the requesting tab (`RemoteRequester` survives reconnect).
`disconnectProvider` accepts only these two provider ids and follows the host
account action: desk Disconnect preserves credentials; cloud Sign out deletes
the stored key and any stored Antigravity Google sign-in. Cloud Settings sends
`logout`; stale `disconnectProvider` requests still sign out on cloud. No protocol version changes.

Antigravity `googleSignIn` retains local desktop browser eligibility; a remote
desk can adopt a stored sign-in. Chat startup explicitly authenticates in its
history profile, and a desk remote with no stored sign-in gets instructions.
Cloud hosts
advertise `googleSignInPaste`, and `startDeviceLogin` runs `agy acp --login`
(`agyAcpCommand`, with the chat profile's `--gemini-dir`/`--app-data-dir`, so the
token lands where that profile's chats read it) through the paste-code runner:
agy 1.5.17 refuses ACP `authenticate` with no browser (-32603). The CLI prints
Google's link on stdout; the existing `device.needsCode` card sends the code that
antigravity.google/oauth-callback shows via `submitDeviceLoginCode`, written once
to stdin. Exit 0 uses the existing token adoption; a refused code exits 1 with
`invalid_grant`, which the card names. agy does not echo stdin, so a failed run's
logged output tail holds the link and agy's error, not the code. The input clears on submit, matches neither authored-text capture
selector, and has no draft or retry storage. Keys go to the same HostSecrets
entries as desktop setup, and setup errors suppress exception contents. Chat clears pasted key fields, refuses key
submission while the host is unavailable, and keeps no key draft or retry.
The relay client's durable outbox is outside this checkout and requires separate
verification of its exclusion of these key message types.

VS Code Settings runs only `settings.js` in a separate webview. Its Connect
message reveals chat and waits for its ready signal before dispatch, so
`chat.js` owns setup dialogs and progress. Only the provider id is held for a
cold chat. Desktop and remote Settings run inside chat and open that same wizard.
