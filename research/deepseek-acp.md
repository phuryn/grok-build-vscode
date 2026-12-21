# DeepSeek through the official dsh harness

Offered on desktops and cloud machines, starting disconnected. Install and
connect under Settings > Providers locally or from a phone/browser using an API
key. There is no experimental setting. `remoteSetup: true` in the provider row
advertises managed install, cancellation, write-only key entry and account actions;
older hosts without it keep the computer-only instructions.

**Decision:** make the harness available everywhere. A key submitted from the
phone removes the need for a person at the host's screen. Every remote already
has full host access; keys stay in host secret storage and are never read back.
Setup responses and installer progress follow the requesting tab. Known offline
key submissions never reach the transport, and key fields have no draft/retry
storage. The relay client's external outbox still needs a separate exclusion
check, including a socket-drop race. Real Linux/cloud runtime startup remains
unverified here.

`deepseek` belongs to `INTERNAL_PROVIDERS`, never the frozen `ACP_PROVIDERS`.
Every renderer gates it on the host's `providerState`. Its action row enables
adapter history, client-side one-shot auto acceptance and text forks. Plan, native
mode switching, manual compaction, deletion and native steering are unavailable.
Both compositions accept client MCP after host startup checks. The host offers explicit Stop and send on queued messages. The context popup explains the manual compaction limit. Minimal suppresses approval controls entirely, with a persistent
full-access notice. The official harness owns all agent execution.

## Compositions and native runtime

The provider mark comes from dsh-web-frontend's MIT-licensed favicon; its notice
is included in resources/deepseek/LICENSE.

The pin is `@deepseek-ai/dsh@0.2.1-rc.5`. Default uses `--profile acp --patch <default-model.patch.yml>`,
which starts new chats on `deepseek-official` / `deepseek-flash` (V4.1 Flash) on every platform.
Minimal uses `--profile sdk-minimal --patch <minimal-acp.patch.yml>`; the
overlay in `resources/deepseek/` disables SDK startup/JSON-RPC and inserts
the official ACP startup and bridge. It retains the shipped minimal tool tree,
persona and compaction. The Web UI's preset registry is not on ACP's session
creation path. No composed replacement for dsh-base and no SDK adapter is used.

## Connectors and images

The ACP bridge mounts stdio and Streamable HTTP clients in the session's
unpublished agent scope (`packages/acp/acp/src/mcp.ts`, `session.ts` at the
pin). Both Default and Minimal include the tool and attachment services.
`prepareDeepSeekConnectors` resolves commands to absolute paths, checks the
initial handshake and tool discovery concurrently with a three-second deadline,
and closes each check before passing it on. The host uses headless connector
preloads and keeps credentials outside the bridge's session declaration. A
short-lived server may start twice. If a subsequent connector mount rejects the
session RPC, `requestSessionWithMcp` retries once with an empty list. An
unanswered RPC is ambiguous and is not retried there. The notice names skipped
connectors and uses fixed reasons; connector-controlled diagnostics are kept
out of startup logs. On reopen it follows the restored transcript.
The host resolves its check SDK from the staged connector runtime on both
installed surfaces; the compile and VSIX file-list checks verify that tree.
The host advertises agent messaging for DeepSeek's actual session only when
its server passed the checks and the bridge mounted the list. The pin's
model-facing names are `mcp__<server>__<tool>` and match the shared messaging
renderer. Delivery and the next-turn inbox policy use the existing host tools.

The official bridge's initialize image flag uses only the configured default;
its prompt admission checks the actual selected route (`content.ts`). The pin's
configured `deepseek-v4-flash` can be absent from the model catalog, so selecting
`deepseek-flash` at profile startup and trying to switch back is unreliable.
`image-acp-loader.mjs` changes only the exact pinned bridge's initialize
calculation in memory, using dsh's own `listModels`, declared `inputModalities`
and `supportsAcpImagePrompts`. The bridge reports the opaque eligible model ids
in `_meta["afkpilot/imageModels"]`. An unmatched distribution retains the
original behavior. The configured and restored model selections and the
per-prompt route check remain owned by dsh. The host accepts an image only on
an advertised route and sends `imageAttachments` on the session and model
frames, including reconnect snapshots. The same renderer handles desk and
linked composers; absent capability keeps the DeepSeek image control gated.
An incompatible model switch leaves the existing chip and blocks send until
the person changes model or removes it. Cold history uses placeholders.

In a disposable Windows home, the pinned dsh on Node 22.23.4 and 24 completed
the same keyless loopback Messages-adapter probe in both compositions. The
default request used `deepseek-v4-flash`; after selection, the requests used
`deepseek-flash` and contained a base64 JPEG after the local Files service
intentionally failed. The registered `mcp__afkpilot__list_sessions` synthetic
tool was called and its result reached the follow-up request. The API service's
acceptance of images and real connectors still needs the owner's keyed run.

The two profiles have separate persistent `deepseek-home/default` and
`deepseek-home/minimal` directories in host storage. The overlay is copied
there before launch so external Node can read it even from packaged Electron.
Default on Windows uses `windows-shell.patch.yml` to select the official
`dsh-pwsh-local` executor. The file-tool policy and approval services stay
composed; its shell commands run without a sandbox, and no client notice says so
(removed at the owner's request in `a136ee9`; only Minimal shows a banner). Minimal
retains its persistent full-access terminal. Inherited DSH composition overrides
are removed. The homes are separate from
the person's normal `~/.dsh` configuration.

Source inspection of the installed pin, **not a live measurement**, establishes:

- Minimal's persistent shell calls the terminal service, which reaches
  `dsh-subprocess-local`'s lazy `node-pty` require and `spawn`.
- Default includes subprocess-local and JSONL persistence. Windows process
  containment calls `dsh-win32-process`, which loads Koffi; POSIX JSONL locking
  calls `@deepseek-ai/node-addon-system/flock` and its native `system.node`.
- Windows minimal's tool is named `pwsh`. Its resolver tries PowerShell 7,
  then falls back to Windows PowerShell 5.1 (`powershell.exe`). It does not
  require the user to install `pwsh`.
- The subprocess service strips sensitive environment names before spawning
  agent shell commands, including `DEEPSEEK_API_KEY`. This needs to be checked
  again on every pin update.

The private runtime is official Node 22.23.4. Installation downloads its archive
and `SHASUMS256.txt` from nodejs.org, checks SHA-256 before extraction, then runs
that Node's own npm with `ci` against the checked-in lockfile. Native install
scripts run under that Node, not Electron. The global Node installation stays
unchanged. The verified tree stays in staging until an atomic rename publishes
the pin. Windows waits briefly and retries the rename if file access blocks it.
Cancel stops that wait and the installer cleans up staging. Antigravity's
installer panel and progress frames are shared. DeepSeek uses the tool rows'
blinking dots. Percentages appear only during download.

`grok.deepseekPath` optionally names an installation directory containing
`node/` (the extracted official distribution) and `runtime/` (package.json,
package-lock.json and the installed dsh tree). The installation must contain the pinned dsh version. An explicit path wins outright;
otherwise only the current managed pin is located. No PATH or older-pin
adoption. The installer does not run during extension installation or tests.

Node release provenance: https://nodejs.org/en/blog/release/v22.23.4
Upstream: https://github.com/deepseek-ai/deepseek-harness

## Conversations and credentials

After choosing a DeepSeek model, open the context popup and choose Harness:
Default / Minimal (the same location and row shape as Grok context-window
selection). Before the first message the choice replaces the untouched process,
keeping the model and draft. Thereafter the row is disabled and reads
"Start a new session to use a different DeepSeek harness."
Host checks bind each choice to session id, model and generation,
and recheck that no first send won the race. The selected harness is fixed; a cold reopen restores `SessionMetaOverride.deepseekHarness`
from the existing `grok.sessionMeta` store. That store already owns custom
renames, first-prompt `autoName`, activity, provider and project metadata. A
named fork with a pending handoff keeps the selected harness until it is sent.

History uses `session/list` in both homes and `session/resume`, never
`session/load`. The catalog only returns id and cwd, and excludes the live session on the same
connection. The host retains the id from session/new and includes its known
live sessions independently of the catalog. Warm host buffers remain
visible. On cold reopen `deepseek-history.ts` reads the root's
`session.v4.jsonl.zstd` (Default) or `session.v4.jsonl` (Minimal) from its
host-managed harness home. It verifies the version, id, cwd and zero
delegation depth, projects the human prompts, committed assistant text and
reasoning, and tool calls/results into the shared transcript frames. It skips
synthetic model context and compaction surface replacements, and uses image
placeholders. A torn last line retains the complete prefix. Missing,
unreadable, unsupported, or oversized history uses the existing
unavailable-messages notice. The reader runs once on cold open and never from
the catalog. The input limit is 32 MiB, the expanded limit is 64 MiB and the
frame count is bounded at 32,768. A log is an append-only sequence of independent
checksummed Zstandard frames; Node 22.23.4's one-shot decoder returns the first
frame only, so the reader scans the frame boundaries and decodes each one.
On hosts with the Node Zstandard API, decompression is asynchronous;
older hosts can use the installed DeepSeek Node with the same bound and a
15-second limit even if the decoder's process and pipes take longer to close.
The record format is pinned and must be rechecked when dsh
changes.

The host advertises `sessionName.turnForkSupported` for DeepSeek's text fork
actions. `usesTextFork` selects host-generated reply and edit points and
`buildAgyForkHandoff` cuts the visible buffer with the shared 64,000-character
budget. The DeepSeek command titles `bash` and `pwsh` supply the shell
lines and result text. The new chat is an ordinary `session/new` on its own
client with the source model, harness and checkout. Its private first-message
text lives in `SessionMetaOverride.promptHandoff`; dsh concatenates adjacent
text blocks, so a blank line separates the handoff and authored prompt.
`sessionHasConversation` also recognizes a pending handoff before any user
turn has been sent. The host retains the chat and its drafts by session id,
and New Worktree Session starts a separate chat. Picking another agent
starts a continuation with the same pending text and the branch's checkout.
The host binds the new chat after successful startup and then links it to
the source branch in history.
Cold replay strips the marked preamble and reconciles a committed handoff
with pending metadata. Forking the reopened chat uses its displayed turns.
Editing the first prompt opens a fresh chat with its draft. No fork, truncate
or load RPC is sent to dsh. The existing managed-worktree continuation uses
the visible transcript and its private file handoff on the desk.

Context occupancy comes from `usage_update`;
no cost or subscription figures are invented.

Connected hosts warm the model catalog with `session/new` before the first
message, including when another provider owns the visible conversation. Key
replacement invalidates the cache and aborts older reads before rediscovery.
The throwaway is never prompted and is excluded from AFK Pilot history. Names
are formatted for display; descriptions, supplied release tags and opaque tuple
values are preserved. Catalog discovery can consult dsh's authenticated model
listing; it is not a credential check.

Key priority: `DEEPSEEK_API_KEY`, then `HostSecrets`' `grok.deepseekApiKey`.
Only source/presence is advertised; no key is read back by a remote. Connect
records consent after local or remote key submission/adoption. `authenticate` is a no-op,
so it is never used to prove a credential. A rejected key stays attributed to
DeepSeek and never triggers token recovery or an automatic resend. Desk Disconnect
keeps the saved key; cloud Sign out and explicit host logout remove it, and cannot unset a parent
process's environment variable.

## Verification and the manual probe

`test/fixtures/fake-deepseek-acp.cjs` implements the source-shaped ACP contract:
no load/modes/delete, list id/cwd only, no-op authenticate, one-shot permissions,
config options, cancellation, and resume without replay. Unit/DOM/host tests use
this fixture, fake downloads and the synthetic v4 history fixtures generated
with the real pinned harness and a keyless mock model adapter. They cannot
prove real provider cancellation or approval coverage.

Owner-run measurements on **2026-11-01**, dsh 0.2.1-rc.5, Node 24.11,
Windows 11 (not run by this implementation agent):

- Both compositions answered ACP; Minimal's transport overlay worked keyless
  and live. Minimal exposed exactly pwsh, read_image and working_directory.
  Windows PowerShell 5.1 was sufficient.
- Initialize took about 6.7-7.6 seconds for Default, 1.5-2.1 seconds for Minimal.
  It reported no auth methods, no image prompts, close/list/resume and HTTP MCP.
  These are measurements of the unmodified initialize path. Both compositions
  now use the connector check and model-specific image negotiation above.
- Model values are opaque JSON tuple strings. The original names below were
  supplied by dsh; the client now formats their labels. Keyless listed only deepseek-v4-flash; keyed added DeepSeek-V4.1-Flash
  (deepseek-flash) and DeepSeek-V4-Pro. Efforts: off, low, high, max; default high.
- Both shells ran echo without asking permission. Default permission coverage
  remains unobserved. Its 25-tool tree remains upstream-owned.
- Tool title pwsh, kind other, rawInput.command and completed text content are
  rendered as a command row. Common file/search tools use the title fallback
  for kind other; existing subagent cards display the description.
- usage_update reports size 1000000. A live session was absent from list;
  an earlier closed, empty session was present.

`research/deepseek-acp-probe.cjs` is manual. Build first, then pass the runtime
directory and an empty scratch directory with `DEEPSEEK_API_KEY` in the
environment. `--check-credentials` compares the first prompt with and without
the key in separate dsh homes. It reports the launch key count, ACP stage and
error classification. `--run` covers:
Default file-write permission (reports UNOBSERVED if none), Stop during an
actual long shell command then a successful shell prompt in both modes,
switching to another advertised opaque model value, close and resume in a
**fresh process** using the retained id, child-process cleanup, and a rejected
key. It uses at most eight tiny prompts, sets effort off, does not retry, and
does not repeat tool inventory or shell-persistence questions. The owner
ran it against the real managed Node 22.23.4 installation on Windows: Stop and
the next prompt, model switching, fresh-process resume, child cleanup, and
rejected-key checks all passed. The installer completed in about 5.5 minutes.
Default write again requested no permission, so live approval coverage remains
**unobserved**. The owner also exercised connect, the context-popup harness
picker, a Minimal live turn, and the subsequent lock in VS Code 1.142.

Revisit the composition, native dependencies, cancellation/cleanup, and credential
scrubbing whenever updating the pinned preview. Default permission requests are
still covered only by source-shaped fixtures, not by a live observed request.

## Review fixes

DeepSeek restarts preserve the held transcript, including a failed send, because
resume supplies no replay. On a genuine cold open, a readable v4 log restores
the conversation. The missing-transcript notice is the fallback and keeps the
harness locked. The host retains its session id if a warm startup fails before resume.

Approval cards use the tool-row input/label helpers for full shell commands and
file paths, with the existing diff preview. An image on an incompatible model
is refused before the composer consumes text or enters busy; the host also
restores the sender's text and ends busy if an older renderer sends it.
Environment-key connection offers only Connect. Subscription placeholders are
hidden. The rail glyph names DeepSeek.

The context popup is right-anchored and capped to its panel width; locked copy
wraps. Happy DOM tests cover the positioning
bound and wrapping rules, but cannot measure rendered CSS geometry. Verify the
locked popup visually in a narrow VS Code panel.

## First-test feedback: source evidence

This pass read the published **dsh-v0.2.1-rc.5** source as a fallback: the
execution sandbox denied reading the installed runtime directory. No installed
files were changed. Published source cannot prove a compiled installation's
behavior; all automated runs use our fake ACP fixture, with no DeepSeek API calls.

### Windows shell

The [base composition](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.1-rc.5/packages/bundle/base/cordis.patch.yml#L235)
mounts the sandboxed PowerShell executor on Windows. Before spawn,
[`sandbox-local`](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.1-rc.5/packages/sandbox/sandbox-local/src/index.ts#L381)
grants the canonical session workspace, then a private `os.tmpdir()/dsh-*`
directory. Changing only the temp path cannot fix the workspace grant.
[`acl.ts`](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.1-rc.5/packages/sandbox/sandbox-windows-acl/src/acl.ts#L243)
calls `SetNamedSecurityInfoW` with DACL and mandatory-label edits together.
It needs ownership/WRITE_DAC and WRITE_OWNER for the Low label. Modify access
does not suffice. This workspace's ACL showed inherited Modify for authenticated
users, consistent with this failure. The abbreviated owner error does not prove
which grant path or Win32 code failed; retain the full diagnostic if it recurs.

Supported alternatives are the wrapper's `danger-full-access` policy or the
official [`dsh-pwsh-local`](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.1-rc.5/packages/shell/pwsh-local/src/index.ts)
component. Our Windows-only Default overlay selects the latter, retaining the
normal subprocess manager, file-tool policy and approval services. No ACL repair,
elevated launch, temp-path workaround or vendor edit is needed. Minimal already
uses a persistent full-access terminal. Muse's precedent is commit `40f793c`;
its launch rule is unchanged.

**Measured 2026-12-21, to revisit on every dsh bump.** dsh's own runner
(`dsh-sandbox-windows-acl/lib/runner.js`, `workspace-write`), run from a
non-elevated shell on scratch folders, at 0.2.1-rc.5 and 0.3.0-rc.4:

- It cannot start on a folder created under a folder made at the root of `C:`
  (such as `C:\GitHub`): `SetNamedSecurityInfoW failed (Win32 5)`. The creator
  gets WRITE_DAC as owner but not WRITE_OWNER, because root-level ACLs carry no
  CREATOR OWNER entry. It starts on folders under the user profile.
- Inside it, reads, workspace edits, node, tsc and local git work. These fail:
  any Node child process with piped stdio (`spawn EPERM`; the README lists this
  limit), so npm install scripts and vitest; npm's default cache under
  `%LOCALAPPDATA%`; git over HTTPS (schannel `SEC_E_NO_CREDENTIALS`); Python
  3.13 venv, pip and `tempfile` cleanup (`WinError 5`).

Until those pass, the Windows Default overlay stays. Re-run the same checks
when `DEEPSEEK_VERSION` changes.

### Catalog, Compact and child results

The [model controller](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.1-rc.5/packages/acp/acp/src/model-control.ts#L145)
returns names/descriptions and inserts a raw selected id when discovery omits it.
Its exact tuple values are validated when selecting models.
[API-key discovery](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.1-rc.5/packages/llm/llm-deepseek-api-key/src/index.ts#L102)
depends on credential presence and may follow a model listing. This accounts for
the measured keyless fallback and keyed choices. The
[built-in catalog](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.1-rc.5/packages/llm/llm-deepseek/src/models.ts)
contains `deepseek-flash` / `DeepSeek-V4.1-Flash` and `deepseek-v4-pro` /
`DeepSeek-V4-Pro`, with a descriptive Pro blurb and no release-date field or
`1017` suffix. The client formats supplied names and preserves any supplied tag
without inventing a version or parsing opaque values for display.

The [ACP contract](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.1-rc.5/packages/acp/acp/README.md#L70)
omits commands. Its [prompt path](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.1-rc.5/packages/acp/acp/src/session.ts#L266)
queues a user message through `agent.followup`, without human-command dispatch.
No native commands are advertised. A `/compact` prompt therefore does not establish
native compaction or fresh compacted occupancy. Compact stays disabled and the
popup explains why; the fake also treats slash text as ordinary prompt text.
The [compact plugin contract](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.1-rc.5/packages/compaction/command-compact/README.md#L56)
explicitly leaves automation surfaces without command adapters on automatic
condensation only.

The [subagent tool](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.1-rc.5/packages/subagent/tool-subagent/src/index.ts#L252)
returns an activation id and renders `started subagent <id>`. Internal
`subagent/start` and `subagent/end` events exist, but the
[ACP event path](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.1-rc.5/packages/acp/acp/src/index.ts#L124)
projects owned root-session assistant/tool events, not child lifecycle or parent
inbox messages. No individual child terminal result is projected in the inspected
path. `list_agents` reports activity, not a task result; inactive residency must
not be treated as completion. Parent tools remain visible as ordinary tools.
The [runtime contract](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.1-rc.5/packages/subagent/subagent/README.md#L137)
describes results delivered as user-role parent notices; those notices are not
among the ACP mapper's forwarded event types.
A DeepSeek launch receipt shows "started", with an explanation and no duration.
The [pinned settlement loop](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.1-rc.5/packages/acp/acp/src/session.ts#L512-L556)
waits for the root and progressing descendants, then drains output and rechecks
root activity. On normal settlement, the owning turn's launch cards show
"finished" and direct the person to DeepSeek's reply for any result. Idle
descendants with parked input may still exist. A cancelled or failed turn leaves
its launch cards at "started", without live tracking. A launch failure still
shows its error. The receipt parser accepts both the pinned UUID and
the name-style receipts used by 0.3.0-rc.4.

### Stop and send

The [pinned ACP session](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.1-rc.5/packages/acp/acp/src/session.ts#L246-L334)
holds one prompt slot and refuses a second request while it is occupied.
[Cancellation](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.1-rc.5/packages/acp/acp/src/session.ts#L493-L539)
aborts admission, or cancels an admitted root turn and waits for its activity
and output to settle. The reply returns `cancelled` after the slot is cleared.
The [root driver](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.1-rc.5/packages/core/agent-loop/src/agent.ts#L155-L190)
also clears pending root input. Children can survive and wake the root later.
The host retains its own queue, selects one entry by revision and identity,
waits for the cancelled prompt to settle, and then submits that entry through
the normal send path. The selected entry stays reserved until the new prompt
settles normally. Failures pause the queue with its original text and attachments.
The host never automatically retries an unconfirmed replacement.

Measured live on Windows, 2026-11-02/03 (Flash, one prompt each). The first
overlay (`- id: pwsh-sandbox` with `name: '@deepseek-ai/dsh-pwsh-local'`) was
silently skipped: dsh's `applyEntryPatches` treats a row's `name` as a match
guard (`dsh-app-boot`, "name mismatch ... skipping"), so the sandbox stayed. A
plain `Get-ChildItem` in a fresh temp folder could not tell the difference; a
write outside the workspace could: denied with that overlay, `ok` with the
current one (disable `pwsh-sandbox`, insert `dsh-pwsh-local`). The keyed
catalog read "DeepSeek V4 Flash", "DeepSeek V4.1 Flash 1017"
(dsh's own `ui-deepseek-model-label-1017` badge, mirrored under its condition)
and "DeepSeek V4 Pro"; the launch receipt was exactly
`started subagent <uuid>`, and the parent's next reply carried the child's
result. dsh never answered `initialize` while it inherited `VSCODE_IPC_HOOK`
(>90 s; about 15 s warm without it), so the backend strips `VSCODE_*`.

### Remaining owner-run checks

After rebuilding and installing this working tree:

1. Leave a fresh install card open through npm dependency installation: dots
   animate, download percentages disappear after download, Cancel still works.
2. Connect DeepSeek while another provider is selected. Before sending, open
   the picker and check the keyed catalog and clean names. Without an environment
   key, replace the saved key via Connect and check that an old keyless catalog
   is replaced. Reload the host and check discovery again.
3. Select DeepSeek, type a draft, switch Minimal then Default before sending.
   Check that the draft and model survive. After a send, check the disabled
   selector and exact new-session note, with no new-conversation button.
4. In Default on Windows, ask for `Get-ChildItem -Force`
   in the project, then Stop a long command and run a short command again. Repeat
   a short command in Minimal. Keep any full Win32 error, including its path.
5. After a turn, open the context popup on desk and phone: manual Compact is
   unavailable and explained. No `/compact` prompt should be generated by the UI.
6. Delegate a small read-only task in Default. Check the running launch card,
   task title and expanded explanation on desk, phone and reconnect. If a later
   parent tool carries a correlated result, capture the raw ACP update for a
   source-backed mapping. Check that launch failures remain visible.

No elapsed install clock was added: the shared animation needs no timer lifecycle,
and npm supplies no honest install percentage. No live DeepSeek request was run.

## Goal and skill instruction shortcuts

Default advertises the five goal commands and discovered skills as best-effort
model instructions, not native ACP dispatch. Minimal's shipped composition has
neither tool family and advertises none; its tool tree is unchanged.

The pinned [`dsh-tool-goal`](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.1-rc.5/packages/goal/tool-goal/src/index.ts)
registers `create_goal(objective, max_goal_rounds?)`, `get_goal()` and
`update_goal(goal_id, revision, action)`. Updates request the current id/revision
first; pause/resume explicitly state the person's direct request. The pinned
[`dsh-tool-skill`](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.1-rc.5/packages/skill/tool-skill/src/index.ts)
registers `skill(name)`. AFK Pilot maintains no goal state.

`deepseek-commands.ts` mirrors the default roots and top-level file layouts in
[`dsh-skill-filesystem`](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.2.1-rc.5/packages/skill/skill-filesystem/README.md):
nearest git ancestor (else cwd) `.dsh/skills`, its `.agents/skills`, the active
harness's managed `DSH_HOME/skills`, then `DSH_AGENTS_HOME/skills` (else
`~/.agents/skills`). Spawn preserves `DSH_AGENTS_HOME`. YAML frontmatter supplies
the kebab-case name and description; lower ranks win before visibility filtering,
and goal names are reserved. Invalid metadata, `user-invocable: false`, and
`disable-model-invocation: true` are omitted: the latter cannot use the model's
loader. The managed home's `.system` child is skipped. Resolved `_meta.path`
and `_meta.scope` identify skills to the shared anywhere-in-prompt menu.
`js-yaml` is an explicit dependency, using YAML's core schema.

`AcpClient.refreshCommands` feeds `availableCommands` and `commandsUpdate` through
the existing ACP update route. Scans run on new/resumed sessions, warm desk/remote
focus, webview rehydration, remote snapshots and before sends; concurrent scans
coalesce. There is no watcher. Unexpected I/O failures log and retain the last
complete skill catalog; missing paths are empty, and malformed files are skipped.

`AcpClient.prompt` rewrites a copied outbound payload. The host passes authored
contributions separately to preserve file/editor context and exact goal objectives.
Typed text stays in the host echo, transcript buffer, titles and retry input;
live provider user-message echoes are already ignored, and cold dsh resume has no
replay. Bare `/goal` uses `planNotice` without a prompt or user-message record,
plus `agentEnd` only when idle. DeepSeek bypasses the existing `/context-window`
interceptors so that name can be a skill. Other providers and remote send policy
are unchanged; no new relay frame or renderer command channel is needed.

Tests use the fake ACP process and temporary skill roots. Owner-run live checks:
verify goal tool calls, automatic continuation and each goal action; skill loading
at the start and mid-prompt; add/remove skills then reopen on desk and phone;
exact typed bubbles after sends, warm reopen and browser reload; the empty-objective
notice; and no shortcuts in Minimal. No real DeepSeek request was run for this work.
