# Privacy

**Privacy by design.** The extension sends **no** background data about you or your code — the only thing it reports on its own is an anonymous usage count, with no content and no identity, and you can turn even that off. A computer you link to AFK Pilot also tells the relay when an agent needs you, finishes or fails, as described under Remote Control. Data leaves your machine only at your request: **voice input** (you send audio to xAI, OpenAI, Google, or Muse to transcribe it), optional **spoken-reply summarization** (you send one reply to SpaceXAI to shorten what is spoken), optional **thumbs on a Grok turn** (you send a rating to SpaceXAI), and **Remote Control** (you link this machine to [AFK Pilot](https://afkpilot.com) so your own devices can reach it) — all disclosed in full below, separate from telemetry.

## Telemetry — what is sent

Anonymous events go to [Aptabase](https://aptabase.com). **`session_start`** fires on the **first real message** of a conversation — never for empty or abandoned conversations. Legacy primer turns replayed from sessions created by older extension builds do not count as real messages. It gauges how many people use the extension, which models/modes are popular, and whether our default settings are the right ones.

The following events measure activation and app preferences:

- **`activation_panel_opened`** fires once per install when a local chat panel becomes visible. Its only custom props are the anonymous install id and `hostKind`.
- **`activation_agent_connected`** fires once per install on the first successful agent connection or session start. It adds `provider` (`grok`, `codex`, `claude`, `muse`, `agy`, or `deepseek`) to the anonymous install id and `hostKind`.
- **`activation_first_message_sent`** fires once per install when a person first sends a message to an agent, including after an upgrade. Its only custom props are the anonymous install id and `hostKind`.
- **`app_purpose_changed`** fires when someone changes the app purpose. Its only custom props are the anonymous install id, `hostKind`, and the selected `appPurpose` (`knowledge` or `coding`).
- **`chat_setup_shown`** fires when a page first presents setup in an eligible empty chat. It sends the anonymous `installId`, `hostKind`, `clientDevice` (`desk`, `desktop_browser`, or `mobile`), `installCohort` (`new` or `existing`), and `firstShowing` (true for the first showing recorded by that install with telemetry enabled). Repainting or reconnecting in the same page and chat does not report another showing.
- **`chat_setup_completed`** records a selected first-chat setup answer when the installation claims it. It sends the anonymous `installId`, `hostKind`, `clientDevice` and `installCohort` (the same values as above), `reason` (`done` or `sent`), `purpose` (`knowledge`, `coding`, or `worktrees`), and `detail` (`summary` or `everything`, omitted for Knowledge work). Boolean `purposeChanged` and `detailChanged` record whether each choice differed from the existing preferences.
- **`chat_setup_deferred`** sends the anonymous `installId`, `hostKind`, `clientDevice`, `installCohort`, and `outcome` (`held` or `skipped`). A required card reports `held` on its first send attempt without a purpose. If a page sends without choosing a purpose on a skippable card, the host records `skipped`. This includes skips from older pages, even if the installation will offer the card again.

**`rail_interaction`** records a click that opens an existing conversation or asks to start a new one from the chat rail, including a selection in the New session picker. Its only custom props are the anonymous `installId`, `hostKind`, `clientDevice` (`desk`, `desktop_browser`, or `mobile`), `railSurface` (`vscode` for the separate VS Code Projects rail or `chat` for the shared desktop and browser rail), `view` (`recent` or `projects`), and `action` (`open` or `new`). Recent adds `recentFiltered` (whether a search or filter was active). The event contains no search text, project information, conversation information, or row counts.

The following events measure remote intent, linking and use:

- **`remote_portal_opened`** fires when someone opens the AFK Pilot portal from the local host. Its only custom props are the anonymous install id, `hostKind`, `source` (`topbar`, `rail`, `projects`, `settings`, or `palette`), and `withHint` (whether the portal was opened with connection guidance). It can fire without starting a conversation.
- **`remote_handoff_shown`** fires when the desk opens the phone handoff popover. Its only custom props are the anonymous install id, `hostKind`, `source` (the same five values above), and `linked` (a boolean). Refreshing a code does not emit another event.
- **`remote_link_started`** fires when a device-link flow starts. Its only custom props are the anonymous install id, `hostKind`, and `source`.
- **`remote_link_completed`** fires after a successful device link. Its only custom props are the anonymous install id and `hostKind`.
- **`remote_link_ended`** fires once when a device-link attempt ends. It carries the anonymous install id, `hostKind`, `outcome` (`completed`, `cancelled`, `expired`, `failed`, or `refused`), and the furthest recorded `stage` (`none`, `opened`, `signed_in`, or `unknown`). `none` means the attempt ended before requesting the browser page. `unknown` means the host received no recognized progress. Refused attempts add `refusal` (`limit` or `other`).
- **`remote_link_feedback`** records the answer to a question shown at most once per install after a cancelled or expired link attempt. Its only custom props are the anonymous install id, `hostKind`, and `reason` (`phone_not_with_me`, `no_account`, `didnt_work`, `just_looking`, or `dismissed`).
- **`session_remote_started`** fires once on the first remote message of a live conversation, including one that began locally. Its only custom props are the anonymous install id, `hostKind`, `clientDevice` (touch/mobile or desktop browser), `sessionOrigin` (the original first-message origin), and `provider` (the current CLI). A remote-first conversation deliberately emits both this event and `session_start`. The origin and once-only flag are ephemeral, held on the live conversation; after a cold reload the original origin is unknown and omitted, and a new live instance can report remote use again.

All events share the system fields below and the same opt-out/fork gates. Their random Aptabase envelope `sessionId` is shared across conversations within one extension host process and rotates after **more than one hour without an emitted event**, or on process restart. It is never a conversation id. Aptabase session totals therefore count activity windows, which may contain several conversations or just a portal open. Use the `session_start` event count for conversation totals comparable with historical data.

Handoff telemetry never includes a URL, QR code, relay device id, conversation id, conversation title, repository path, or working directory. The QR is generated locally; conversation coordinates are URL-fragment fields used by the phone tab, not HTTP request fields.

The `session_start` event carries:

| Field | Example | Why |
|---|---|---|
| Anonymous **install id** | a random GUID generated once on your machine | count distinct installs — **not** your account, email, or grok login |
| **mode / model / effort** | `agent` / `grok-build` / `high` | which features are used (`yolo` is Auto accept; model ids are picker tokens, never paths) |
| **Local UI preferences** | `showThinking: false`, `expandToolDetails: false`, `steerByDefault: true`, `chatFontScale: 100`, `readRepliesAloud: false`, `soundNotifications: false` | whether the webview defaults we picked are the ones people keep |
| **App purpose** | `appPurpose: knowledge` / `coding` | which surface people use |
| **Voice input available** | `voiceConfigured: false`, `voiceStreaming: true`, `voiceLanguageSet: false` | whether a transcription backend is available and how streaming is configured. The event excludes the API key, send phrase, device name, and language code |
| **Provider connections** | `grokConnected: true`, `codexConnected: false`, `claudeConnected: false` | which agents are signed in on this machine. These three flags (and `voiceConfigured`) come from the last cached refresh and are **omitted entirely when no snapshot exists** — an unknown is never reported as `false` |
| **Selected CLI** | `provider: grok` / `codex` / `claude` | which CLI this session is running on, as of the first user message. Independent of the connection flags (those are what is *available*; this is what was *chosen*) |
| **Connector count** | `connectorCount: 0` … `10` | how many Tier-1 MCP connectors are connected on this machine (a count, never the id list) |
| **Worktree session** | `worktree: false` | whether this session was started in an isolated git worktree |
| **Session folder** | `where: project` / `worktree` | where the session started. The fixed values carry no folder path, branch name, or worktree id |
| **Concurrent turn in the workspace folder** | `workspaceTurnInFlight: true` / `false` | whether another conversation in the same folder is mid-turn in this host process when the first message is sent |
| **Returning install** | `returningInstall: true` / `false` | `false` on the first `session_start` from a new install, even if another event created its anonymous install id earlier; `true` on every later one |
| **AFK Pilot UI preferences** (when reported by a connected browser) | `remoteFontScale: 140`, `remoteReadRepliesAloud: true` | whether remote users adjust text size or enable spoken replies; omitted when no browser reports them |
| **Session origin / client device** | `sessionOrigin: remote`, `clientDevice: mobile` | whether the first message came from the desk host or AFK Pilot, and whether that client was a desktop browser or looked touch/mobile; local desk sessions are always desktop |
| **Host kind** | `hostKind: vscode` / `desktop` / `sprite` | whether the session ran in a VS Code-compatible editor, the standalone desktop client, or a cloud host; cloud takes precedence even when it runs the desktop binary |
| **Host app** | `host: Visual Studio Code`, `Cursor`, `Antigravity IDE`, `Grok Build Desktop` | `vscode.env.appName` after a length / character / path check; omitted when missing or malformed. Product names we have not seen yet are forwarded — vocabulary is not allowlisted |
| **OS name** | `Windows`, `macOS`, `Linux` | coarse platform label (`systemProps.osName`) |
| **Kernel version** | `10.0.26200`, `23.6.0` | `systemProps.osVersion` is Node's `os.release()` string — a kernel/build id, not a marketing OS version such as "Windows 11" |
| **Extension version** | `1.6.1` | `systemProps.appVersion` of this install |
| **Locale** | `en` | host UI language (`vscode.env.language` / desktop `en`); not a geographic location |
| **Debug vs Release** | `isDebug: false` | development host vs a published/installed build — this is what splits Aptabase's Debug/Release streams |
| **SDK label** | `grok-vscode-phuryn@1.6.1` | Aptabase `systemProps.sdkVersion`; names this client, not a third-party SDK |
| **Event session id** | a random UUID shared within the process's activity window | Aptabase envelope `sessionId`, renewed after more than one idle hour or process restart — not the grok conversation id and not the install id |
| **Country** | derived by Aptabase from your IP | rough geography |

Country is the only thing derived from your IP, and the **IP itself is discarded — never stored**.

## What telemetry never contains

- **No message content** — nothing you type, and nothing grok replies.
- **No code** — not a single line, ever.
- **No file names or paths**, no workspace name, no repo/branch, no CLI binary paths (`grok.cliPath`, `grok.codexCliPath`, `grok.ffmpegPath`).
- **No free-text settings** — voice send phrase, keyterms, language codes, microphone device names, and path-like or malformed host-app strings are not sent. A host product name that passes the shape check is sent as the IDE reports it. A custom path is recorded at most as a boolean, and today those path settings are not sent at all.
- **No personal identity** — no account, email, grok login, machine name, or any way to tie the install id back to you.

There is no SDK and no third-party tracker — just one small, dependency-free HTTPS POST that is fire-and-forget (it can never slow down, surface to, or break a turn).

## How telemetry is gated

Telemetry sends **only when all** of these allow it:

1. The host telemetry gate — `Host.isTelemetryEnabled`. In VS Code this is the global `telemetry.telemetryLevel` setting (anything other than `off`). In the **desktop app** there is no VS Code global setting: `isTelemetryEnabled` is mapped to the same `grok.telemetry.enabled` switch as (2).
2. The product opt-out — `grok.telemetry.enabled` (default `true`).
3. This is the official published build (`PawelHuryn.grok-vscode-phuryn` / `OFFICIAL_EXTENSION_ID`). A fork rebuilt under another publisher never reports into the official project.

Any one of these refusing stops **all** sending.

> **Note on Aptabase build modes.** Events from a published/installed build report as **Release**; events from a development host (running the extension from source) report as **Debug**. In the Aptabase dashboard these are two separate streams toggled by the Bug/Rocket icon — Release data won't appear while the dashboard is in Debug view, and vice-versa.

## How to opt out

Do **any** of the following:

- Set `grok.telemetry.enabled` to `false` in VS Code settings or the desktop config. On desktop this is the only switch — it is also the host telemetry gate.
- In VS Code, disable global telemetry: set `telemetry.telemetryLevel` to `off`.

Either change takes effect immediately — no reload needed. A non-official build never sends, regardless of these settings.

## Thumbs feedback

Separate from telemetry: when **Thumbs feedback to SpaceXAI** is on (`grok.thumbsFeedback`, default **off**) and a Grok session advertises feedback, the turn footer offers thumbs. Clicking one sends a rating (`-1` / `0` / `1`) to the Grok Build CLI over `_x.ai/feedback`. No comment, no message content, and nothing is stored or read back. Codex and Claude never show thumbs. Off, the buttons are not offered and a click is ignored.

## Voice input (Speech-to-Text)

**Voice input** sends data to the selected transcription backend (xAI, OpenAI,
Google, or Muse) when you choose to use it. Capture starts when you click the mic. In
VS Code and on the desktop, ffmpeg captures locally in the extension host. In AFK
Pilot, the browser sends ephemeral raw PCM through the linked relay connection to
that same host, with the encryption described under [Remote Control](#remote-control-afk-pilot).
Explicit local batch mode and Muse write a temporary WAV for transcription and
remove it when the operation ends. The host keeps no recording history or
audio content logs.

The host sends the following to the selected backend to produce the transcript:

- your **audio** (the recording, streamed live or as a clip);
- an **STT credential**, and which one depends on the backend:
  - **SpaceXAI** — the dedicated key you configured (`grok.voiceApiKey` /
    `GROK_VOICE_API_KEY` / `XAI_API_KEY`) if set, otherwise the token from your
    `grok login` (`~/.grok/auth.json`), reused so voice works without a separate
    key;
  - **OpenAI** — `grok.voiceOpenAiApiKey` or `OPENAI_API_KEY`, and nothing else.
    Your **Codex sign-in is never read or forwarded**: there is no fallback to
    those OAuth credentials, so with no key set this backend is simply
    unavailable;
  - **Google** uses `grok.voiceGoogleApiKey`, the saved Antigravity Gemini API key,
    `GEMINI_API_KEY`, or `GOOGLE_API_KEY`, in that order. On the free tier, Google
    may use your audio to improve its products. See [Gemini API pricing](https://aistudio.google.com/docs/pricing#gemini-3.5-transcribe).
  - **Muse** reads your existing Muse sign-in through the installed CLI. AFK
    Pilot passes the temporary WAV to the CLI for transcription.
- for streaming voice, the configured **language code** (`grok.voiceLanguage`),
  when set; and
- for streaming voice, the **recognition keyterms**: the send phrase, `Grok`, and
  entries from `grok.voiceKeyterms`. These can include project vocabulary, so
  treat the setting as data sent to whichever vendor is selected.

The STT credential stays in the extension host and is never sent to AFK Pilot, the
browser, or the availability frames the chat and remote clients read. Remote
microphone audio necessarily crosses AFK Pilot on its way back to your linked
host; the host-to-vendor STT request is otherwise the same as local voice. Voice
connection diagnostics log the endpoint and query-parameter names, but redact all
query values, including language and vocabulary. If you never use voice, none of
this happens.

To use a dedicated xAI key instead of your `grok login` token, set
`grok.voiceApiKey`. OpenAI and Google use their own API keys.

Auto prefers the installed Muse CLI for Muse Code, Google for Antigravity, OpenAI
for Codex, and xAI for other agents. If the preferred backend is unavailable,
Auto checks xAI, OpenAI, Google, then Muse, in that order. An explicit choice requires that backend's credential. The
recording keeps its backend through hands-free restarts and service errors.
See the [voice setup guide](voice-setup.md).

## Read simplified summaries

Separate from both telemetry and Voice input: **Read simplified summaries** is on by default. VS Code and each AFK Pilot browser keep independent preferences; AFK Pilot stores its choice in that browser's local storage. The switch is disabled and forced off whenever that device's **Read replies aloud** switch is off. When both are enabled, the extension sends only the already-cleaned spoken text (after thinking and fenced code have been removed) to SpaceXAI's Responses API. Each spoken reply costs an extra SpaceXAI call and adds network delay; SpaceXAI returns a short, speech-friendly version, and the visible chat reply is never changed.

Each spoken reply costs an extra billed SpaceXAI API call and adds network delay. The request uses `grok-4.3` with reasoning disabled and server-side response storage disabled (`store: false`). It reuses the Voice credential order (`grok.voiceApiKey` → `GROK_VOICE_API_KEY` → `XAI_API_KEY` → the token from `grok login`); the key remains in the extension host and is never sent to the webview or AFK Pilot. For AFK Pilot, the browser sends the cleaned reply through the linked relay to the host, and only the shortened text returns to that requesting browser. Its preference follows the browser tab across conversation switches. With no usable key, or on timeout, refusal, unsupported-host, network, rate-limit, or response failure, the browser speaks the retained original cleaned text instead and ignores any summary that arrives after that fallback.

## MCP connector credentials

Settings → Connectors on this computer. OAuth apps open a browser; those tokens stay in `~/.mcp-auth` (`mcp-remote`), never in this extension's store. GitHub uses a personal access token you paste in Settings, on this computer or from a linked browser. That token is stored in the platform secret store (VS Code Secret Storage; on the desktop app, OS-encrypted `HostSecrets`) and reaches `mcp-remote` without appearing on the process command line: through an environment variable, or for Antigravity and Muse Code through a private temporary file that the proxy's preload reads. It is not written to `~/.grok/client-state/`, not shadowed into VS Code `globalState`, and never sent from this computer to AFK Pilot or a phone. A linked browser can see that GitHub is connected, set a new token and disconnect it. It can't read the stored token. A token you paste in a linked browser travels through the AFK Pilot service to this computer, encrypted end to end when both sides support it (see below).

## Remote Control (AFK Pilot)

Also separate from telemetry, and **entirely opt-in**: nothing runs until you explicitly link this machine (the phone button in the chat's top bar, or Settings → **Remote control** → **Link this device**). Once linked, the extension keeps an outbound connection to the [AFK Pilot](https://afkpilot.com) service so *your own* paired devices (your phone, another browser) can see and drive this workspace's chat. Live messages, replies, tool activity, and generated images flow through the service while a device is linked; a reconnect snapshot contains the last 10 user messages, the events within that retained window and the conversation's current state, such as open questions, requests for a secret and running subagents, while the desk webview keeps its full buffer. In the desktop app, a phone or browser opened from the device list also receives the recent-project offer: the names and paths of Git projects from the last seven days of local chat history that are not in your rail yet, with their chat counts per agent, active days and latest activity time. The machine introduces itself by **hostname + OS** (e.g. "Dell (Windows 11)") — your workspace path is deliberately not part of it.

When the browser, relay, and host support end-to-end encryption, each browser tab and the linked host automatically encrypt message contents before sending them through the relay. This covers prompts, replies, reconnect history, tool activity, files, images, and voice audio carried by Remote Control. The tab and host keep the encryption keys in memory. Older browsers, relays, or hosts can still connect using the original transport, where TLS protects each connection and the relay can read the messages it forwards.

The relay can see when a browser connects and disconnects, message sizes and timing, browser-to-host message types and submission IDs, and whether a plan answer includes a non-blank comment. Encrypted host-to-browser messages show the envelope type `sealed` and conceal the underlying message type. The browser's `ready`, `presence`, `transportProbe`, and `wakeDemand` frames go to the relay in plaintext, as do routing metadata, key exchange messages, and stale-session replies.

When the relay supports alerts, the linked computer can also tell it which agent needs you, finished or failed. A request says whether it needs an approval, an answer, a plan review or a secret. The relay sees a random reference that lets it group alerts for the same conversation. An alert contains no conversation ID, title, project, path, command or message text. Only the computer keeps the mapping and it answers a request to open that reference over an encrypted connection.

Messages that your agents send to [chats on your other linked computers](guides/agent-messages.md) are encrypted in the same way, from one computer to the other. A computer accepts three requests from another one on your account: list the live chats, deliver a message, and check a receipt.

This first phase protects message contents if the relay reads, logs, or stores the traffic. The relay serves the browser page, and the exchanged keys have no device verification. A relay that actively substitutes a key could read the messages.

**Unlink this device** (`AFK Pilot: Unlink this device` in the Command Palette) removes the device token locally and revokes it on your account — after that, nothing connects. If you never link a device, none of this exists. AFK Pilot's own data handling is covered by its policies at [afkpilot.com](https://afkpilot.com).
