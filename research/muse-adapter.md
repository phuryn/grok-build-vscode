# Muse Code adapter

`MuseBackend` starts `out/muse-adapter/main.mjs` with Node semantics and an explicitly located Muse executable. The adapter uses `@muse-code/sdk` 1.3.0 to run that executable as `muse serve`. Its NodeNext build is separate from the extension's CommonJS build. Diagnostics and child stderr never enter ACP stdout.

`ACP_PROVIDERS` and `isAcpProvider` retain the three legacy ids. `INTERNAL_PROVIDERS` includes Muse. Renderers expose Muse only after a host `providerState` advertises it, and guard outgoing provider messages as well. Availability comes from the execution host. CLI discovery uses `grok.museCliPath`, `MUSE_CODE_EXECUTABLE`, PATH, then the official installer's default target: `~/.local/bin/muse` on POSIX or `%LOCALAPPDATA%\Programs\muse\muse.cmd` on Windows. Meta provides both a [POSIX installer](https://dev.meta.ai/install.sh) and a [PowerShell installer](https://dev.meta.ai/install.ps1); the latter also adds its directory to the user PATH. The Windows target fallback works before a running editor inherits that PATH change. `findCliOnPath` holds its `where` fallback to PATHEXT names so an extensionless POSIX launcher on PATH is never handed to a spawn that cannot run it. Custom installer targets can be configured through `grok.museCliPath` or `MUSE_CODE_EXECUTABLE`.

Desk installation uses the distinct `runMuseInstallCmd` message, advertised by `installMuse`, validated on desktop, and classified `host-local`. The host confirms and runs a fixed Meta installer in a visible terminal. Installation does not grant consent; Re-check locates the CLI and offers Connect. A missing Connect reply targets the requesting remote client or local view and retains a missing-Muse dialog above Settings or a conversation. Remote views show the missing state without an installer button.

Sign-in runs `muse login`: the shared device-login runner displays Meta's URL and code in the connect wizard while the CLI polls on plain pipes. At the desk, the host also opens that URL in the browser; remote sign-in leaves opening it to the person on their device. Unlike the bare binary, `login` loads no workspace and cannot reach the workspace-trust gate (measured with launcher 1.3.0; `grok-remote/scripts/install-muse-cli.mjs`, `AUTH` block). Settings places Muse after Claude and before GitHub, with the same Status/Remote row pair and capability gates as the other providers. Successful device-login exit plus presence of `~/.config/muse/auth.json` confirms that a credential landed; only `existsSync` is used, never credential contents. MSP exposes no credential-status operation: a successful model catalog or history read is not proof of authentication. Actual credential failures remain visible through the normal conversation error path.

`probeMuseVersion` reads the installed binary with `muse --version` on connection and startup, and Providers refresh re-reads it. About requires both a connected Muse entry and its `cliVersion`, so older hosts without a version produce no placeholder row. The version command is documented in [Meta's plugin quickstart](https://meta-models.github.io/muse-code-sdk/next/guides/plugins/quickstart/). The installed 1.3.0 launcher answers `Muse Code 1.3.0 (1.3.0-R3401.1)`, measured on a cloud host, so the output carries two version-like tokens; the parser prefers the parenthesised build.

The adapter requests no granted capabilities and declines user-input dialogs. It forwards text, images, tool calls and output, server-minted approval choices, cancellation, workspace-scoped session listing and explicit resume history. It reads MSP `usage/read` after a turn or successful manual compaction and forwards `usage/changed` as `_muse/subscription_usage` `{sessionId, usage}`. A failed read is logged and the turn can still succeed. The model picker preserves the vendor defaults and advertises all eight MSP reasoning tiers. It uses `session/set_config_option` to call `session/setReasoningEffort`. The host offers Allow all, Prompt unmatched and On request through native approval modes. See [Muse modes](muse-modes.md) for platform and launch restrictions.

## Steering, compaction, skills and forks

MSP `initialize` gives a schema fingerprint. The adapter also runs the installed CLI's offline `schema generate-json-schema` and reads the stable method index. The 1.4.24 export confirms the methods and item shapes below. The method index gates steering, compaction, skills and forks independently. A missing or unreadable export leaves those controls off. The ACP adapter advertises steering and forking at initialize, and the session advertises Compact in `available_commands_update`. The desktop and phone reuse those frames and the existing controls.

- **Steer.** `turn/start` supplies the authoritative turn ID. A queued submission becomes steerable upon its own `turn/started`. `turn/steer` carries that exact ID as `expectedTurnId` and uses the same text and image parts as a prompt. Explicit refusal returns the contribution to the host's queue. The host checks the turn token again after preparing attachments and flushes a late refusal when the session is idle. A lost acknowledgement leaves the text visible with an unconfirmed-delivery warning. The SDK mints UUIDv7 IDs and reuses them for its own retryable admission failures.
- **Compact.** The standalone `/compact` gesture calls `session/compact`. An accepted request waits for a manual `compaction` item to finish. `noop` and an empty session's `missing_run` show “Nothing to compact yet.” A failed item reports a compaction error. Muse's context-usage stream continues to drive the context meter.
- **Skills.** The adapter reads `skill/list` on new/load and refreshes on `skill/changed`. Inspecting the menu performs no CLI call. The menu includes up to 200 valid unique selectors, at most 128 characters each, with descriptions capped at 300 characters. AFK reserves Compact and its existing command names. A slash shortcut at the start of the prompt becomes a typed MSP `skill` part using the exact catalog selector, including a plugin qualifier where present. Trailing text supplies the skill arguments. Images remain separate input parts.
- **Fork.** Projection exposes the durable answer item ID as the ACP message ID and records its owning MSP turn ID, both live and on replay. AFK saves the last reply of a settled turn as a fork point. Go back names the chosen reply, and Edit names the preceding settled reply. Both become an inclusive `cutPoint.lastTurnId`. Continue omits the boundary to copy all completed turns. Muse validates the cut, creates a durable copy and returns its identity in `session.forkedFrom`. The adapter waits for `session/leaveCompleted` on the copy before opening it in another process. AFK keeps the source open and records the copy's title, folder, posture and any edit draft through its existing history path. Reply actions on pre-existing history depend on AFK having recorded the reply IDs.

## Provider enumeration audit

Agent identity and implemented operations are separate sets. `providerState` establishes host availability; it does not establish that a provider supports an action. The desktop validator ships with its host and accepts `INTERNAL_PROVIDERS`. Config handlers still reject providers without a config file.

| Enumeration | Muse decision |
| --- | --- |
| `acp-backend.ts`: `INTERNAL_PROVIDERS`, `isInternalProvider`, capability table | Muse implements history listing, native approvals, compaction and forks. The installed method index gates the last two. |
| `acp-backend.ts`: `ACP_PROVIDERS`, `isAcpProvider` | Legacy vocabulary remains frozen at three. |
| `desktop/webview-msg-validate.ts`: provider-bearing messages | Included through the shared identity predicate. `github` remains exclusive to device-login cancellation. |
| `provider-ui.ts`: order, connections, model caches, names, onboarding and history | Included. `adapterActivityAt` retains the measured Codex/Claude timestamp policy; Muse uses reported activity with host observations. |
| `sidebar.ts`: locator, backend factory, advertised state, history caches, model/default selection, credential checks | Included. Adapter iteration derives from the shared provider set and history capability. Legacy connection migration leaves new providers unconnected. |
| `sidebar.ts`: clear-history and single-row deletion | Excluded by capability. Clear-history reports why Muse conversations were not cleared, preserves its processes/cache, and does not call that an empty history. |
| `media/webview-helpers.js`, `chat.js`, `projects-rail.js`: provider identity and actions | Host advertisement controls Muse availability. Chat reads Compact and skills from the session's command frame, steering from initialize and forks from the host's session capability. Both renderers omit Delete and clear-history dialogs name only supported providers. |
| `media/settings.js`: provider rows, labels and routine options | Included; the Muse row requires advertisement. Config-file rows remain the three supported files. Glyph catalogs retain Muse's text mark separately from SVG paths. |
| `remote-frames.ts`: config read/write; `protocol.ts`, `provider-config.ts`: config types, paths and stubs | Excluded deliberately: Muse has no editable provider config. Remote read/write literal lists remain unchanged; session restart uses full agent identity. |
| `session.mts`: session MCP | Requests `sessionMcp` and passes ACP stdio entries as optional MSP session configuration on start and resume when Muse grants the capability and workspace trust is on. |
| `cli-update-plan.ts`, sidebar version/update paths, settings update rows | Muse reports its installed CLI version; existing CLI update operations only. Muse installation invokes Meta's fixed installer after a desk confirmation; updating remains CLI-owned. |
| `telemetry.ts`: allowed provider identities | Included through `INTERNAL_PROVIDERS`. The three historical connection booleans in telemetry/sidebar are fixed event fields, not the identity allowlist. |
| `subscription-usage.ts`, voice routing and backend normalizers | Muse forwards MSP usage and `museSubscriptionWindows` maps it; the cache is per process because the credential key is the constant `muse:cli-owned`. Voice routing stays on the shared fallback. Provider-specific metrics and protocol translations are not agent allowlists. |
| `scripts/acp-smoke.mjs`, adapter packaging | The ACP smoke runs the shipped Muse adapter. It checks live steering, compaction, the skill listing and separate-process fork replay. |

`provider-enumerations.test.ts` compares provider identity and action routing across host, desktop and renderer. The Muse DOM tests cover model and compact controls. `matchProviderSlashCommand` requires the Muse compact command advertisement before applying compact accounting or confirmation.

A prompt waits for its matching terminal notification, not admission. Projection retains per-item emitted text across turns, suppresses duplicates and stale revisions, and logs prefix rewrites that ACP's append-only text channel cannot represent. Reminder items never contribute answer text. Approval presentation receipts are separate from decision commands; only offered choice ids may be sent.

Resume projects inline items or snapshot state explicitly, with paged durable revisions as the fallback. Incoming live events are buffered until history is projected. The host's shared history process starts in the home directory and is reused per provider. Path changes, failed starts and disconnects drain owned processes; the adapter awaits its SDK child before reporting `MUSE_CHILD_EXIT`.

`MuseSession.resumeSession` retries `sessionInUse` (-32021) every 300 ms within a 10-second window, despite MSP's `retryable: false`. Each attempt issues a fresh command on the same connection; no new serve or session is created. Other live serves briefly acquire foreign sessions' OS writer leases when the shared store changes; `.session.lock` PID text does not identify the current lease holder. Persistent contention becomes an ACP `RequestError` with a busy-conversation message; other errors retain their existing failure path. `test/muse-session.test.ts` covers recovery, exhaustion and non-transient failure with fake MSP responses.

Build and binary-free validation:

```sh
npm run compile
npx tsc -p . --noEmit
npm test
npm run check:vsix
```

The separate real-CLI proof runs on macOS or Linux after CLI sign-in:

```sh
node research/muse-acp-probe.cjs /absolute/path/to/muse /absolute/workspace
```

The probe also accepts `MUSE_CODE_EXECUTABLE` and `MUSE_PROBE_WORKSPACE`. It prints a new session, two checked answers in that session, and evidence of both process exits. It requires no TTY.
