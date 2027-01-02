# AFK Pilot: Grok Build, Mistral Vibe, Muse Code, Antigravity, Claude Code, Codex, DeepSeek & more

[![License: FSL-1.1-MIT](https://img.shields.io/badge/License-FSL--1.1--MIT-blue.svg)](LICENSE) ![Agents](https://img.shields.io/badge/Agents-Grok%20Build%20%C2%B7%20Mistral%20Vibe%20%C2%B7%20Muse%20Code%20%C2%B7%20Antigravity%20%C2%B7%20Claude%20Code%20%C2%B7%20Codex%20%C2%B7%20DeepSeek-000000) [![VS Code](https://img.shields.io/badge/VS%20Code-Extension-007ACC?logo=visualstudiocode&logoColor=white)](https://code.visualstudio.com) [![Cursor](https://badgen.net/badge/Cursor/Extension/007ACC)](https://cursor.com) [![The Product Compass](https://img.shields.io/badge/The%20Product%20Compass-productcompass.pm-FF6B35)](https://www.productcompass.pm)

**Seven coding agents in one window: Grok Build (Grok 4.7), Mistral Vibe (Mistral 5 Flash, experimental), Muse Code (Muse Wonder), Google Antigravity (Gemini 4 Neon), Claude Code (Opus 5.6), Codex (GPT-6.2 Sol), and DeepSeek (V4 Pro).** AFK Pilot is the graphical workflow on top of each agent's own CLI, and **Remote Control** is built in: pair your phone at **[afkpilot.com](https://afkpilot.com)** once, then watch, approve and send to any of them from your phone or any browser.

Two ways to use it:

| | **VS Code extension** | **Desktop app** |
|---|---|---|
| **What** | Sidebar chat inside VS Code / Cursor | Standalone Electron app (no editor required) |
| **Get it** | [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=PawelHuryn.grok-vscode-phuryn) · [Open VSX](https://open-vsx.org/extension/PawelHuryn/grok-vscode-phuryn) | [afkpilot.com/desktop](https://afkpilot.com/desktop) (see [Desktop install](#desktop-app)) |
| **Best when** | You already live in the editor | You want the agent as its own window |

**Examples:**

![AFK Pilot Desktop with one Claude Code chat: recent chats on the left, two finished subagents, the result, and two last checks still running](docs/screenshots/desktop_chat.webp)

*One chat in the desktop app. Grok Build, Codex and the others look the same.*

![AFK Pilot in VS Code: the file the agent changed, and beside it the chat with its subagents, the result and two last checks still running](docs/screenshots/vscode_chat.webp)

*The same chat in VS Code*

---

## Requirements

- **VS Code** 1.106+ (or a compatible editor on the same base — Cursor 3.x qualifies; an editor on an older base keeps the last extension version that supports it).
- **macOS, Linux or Windows.** Every agent runs natively on all three, no WSL required (WSL2 + Remote-WSL still works if you prefer it). AFK Pilot installs every agent but Claude Code, which uses the `claude` CLI you have installed.
- **An account or API key for each agent you use.** Its **Setup** below says which.
- **Voice control** is optional and needs [`ffmpeg`](https://ffmpeg.org) to record: [docs/voice-setup.md](docs/voice-setup.md).

---

## Install

### VS Code / Cursor extension

**1. Install the extension.** In VS Code or Cursor, open **Extensions** (`Ctrl/Cmd+Shift+X`) and search **"AFK Pilot"** — or install from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=PawelHuryn.grok-vscode-phuryn) / [Open VSX Registry](https://open-vsx.org/extension/PawelHuryn/grok-vscode-phuryn).

**2. Open AFK Pilot and connect an agent.** Press `Ctrl/Cmd+;`. The sidebar asks which agent to connect, then **walks you through its setup**: it installs the CLI for every agent but Claude Code and guides you through sign-in or key setup. For Claude Code, install Anthropic's `claude` CLI first, then sign in from its card if asked.

**3. Add more agents** any time from **Settings → Providers**, each with its own account. [Each agent's section](#each-agent-in-afk-pilot) below says which account or key it takes.

AFK Pilot defaults to the **Secondary Side Bar** (right side, next to other AI tools). Cursor refuses that container, so a first installation moves the view to the Primary Side Bar. Use the editor's own Move View controls to relocate it; where the secondary container is unavailable, Settings → Advanced → **Move view…** opens that picker.

> Prefer the terminal, building from source, or installing into several IDEs at once? See **[docs/INSTALL.md](docs/INSTALL.md)**.

### Desktop app

The desktop app is called **AFK Pilot**. Until November 2026 it was Grok Build Desktop, and the installer files and the macOS app bundle keep that name so updates find them. A standalone app for **macOS** (Apple Silicon + Intel), **Windows** (x64) and **Linux** (x86_64 AppImage, or a Debian package). Same agent UI as the extension; no VS Code required. The macOS app needs macOS 13 Ventura or later; Macs on older versions keep the version they have; 4.17.37 is the last release that runs there.

In the desktop app, the **File** menu lists **New Chat** (Ctrl+N or Cmd+N) and **Search Chats** (Ctrl+K or Cmd+K).

**1. Download** the installer from **[afkpilot.com/desktop](https://afkpilot.com/desktop)** — it detects your platform and offers the right build. Asset names:

| Platform | File |
|---|---|
| macOS Apple Silicon | `Grok-Build-Desktop-<version>-mac-arm64.dmg` |
| macOS Intel | `Grok-Build-Desktop-<version>-mac-x64.dmg` |
| Windows x64 | `Grok-Build-Desktop-<version>-win-x64.exe` |
| Linux x86_64 | `Grok-Build-Desktop-<version>-linux-x86_64.AppImage` |
| Linux Debian / Ubuntu (amd64) | `Grok-Build-Desktop-<version>-linux-amd64.deb` |

(Zip archives are also published for macOS: `…-mac-arm64.zip` / `…-mac-x64.zip`.)

**2. Install and open** the app, then pick a project folder (File → Add Project Folder). Onboarding asks which agent to connect and walks you through its setup, the same way as the extension.

**macOS is signed and notarised** (since 3.2.7) — the app opens straight from the `.dmg`, with no Gatekeeper warning and nothing to allow through in Settings.

**Windows is not signed yet**, so Microsoft Defender SmartScreen may show “Windows protected your PC.” Choose **More info** → **Run anyway**.

**Debian / Ubuntu:** download the `.deb` from [GitHub Releases](https://github.com/phuryn/grok-build-vscode/releases) and run `sudo apt install ./Grok-Build-Desktop-<version>-linux-amd64.deb`. It installs under `/opt/grok-build-desktop`, adds the **AFK Pilot** menu entry and dependencies, configures Chromium's sandbox helper, and removes with `sudo apt remove grok-build-desktop`. Use this package on Ubuntu 24.04+: its user-namespace restrictions prevent the AppImage from launching normally. **Update available** opens the new `.deb`; install it with the same `apt` command to upgrade.

**Other Linux systems:** the AppImage is one file: `chmod +x` it and run it. It needs FUSE (`libfuse2` on Debian; `libfuse2t64` on Ubuntu 24.04+) and updates itself in place where the distro permits unprivileged user namespaces. There is exactly one AppImage per release.

**Closing the window keeps the app running** on Windows and Linux: it hides to a tray icon so the agent — and any phone linked to this machine — keeps working. **Quit** from the tray menu to stop it, or turn the behaviour off in Settings → General. There is no tray on macOS, where closing the window still quits the app — the macOS answer is its own convention, the dock rather than a menu-bar item, and that is a separate change.

Details, build-from-source, and signing notes: **[docs/desktop.md](docs/desktop.md)**.

---

## Quick start

Open **Settings** from **+** in VS Code, or the rail gear in Desktop and on your phone.

In an empty chat with a connected agent, AFK Pilot asks how you want to use it. Pick **Knowledge work**, **Coding**, or, where available, **Coding with worktrees**. Knowledge work finishes on the first step. For either coding purpose, press **Next** to see previews of the detail choices. AFK Pilot recommends **Coding** with **Summary** detail. Press **Done** or send a message to save your choices. New installs ask for a purpose before sending the first message and keep offering setup in new chats until you choose. On existing installs, sending without a choice dismisses setup and keeps your preferences.

On a phone or in a browser connected to a supported host, you can change the worktrees switch, thinking traces and tool details in **Settings**. Thinking traces are available in Coding and Coding with worktrees. Knowledge work hides them. **Steer by default** is shared with the host. **Show changed files** starts on for both coding setups, and each phone or browser keeps its own choice. Cloud machines offer all three purposes during setup.

In Coding, **Settings → General → Product Engineering skills** gives your agents skills for planning, building, reviewing and shipping. New chats in all your projects have them. [How to add and use them](docs/guides/product-engineering-skills.md).

1. **Open** AFK Pilot — in VS Code: `Ctrl/Cmd+;` (Secondary Side Bar by default); in Desktop: launch the app and add a project folder. When VS Code loads or reloads a window, the chat leaves focus in the terminal or whichever editor part already has it.
2. **Type a prompt** and press **Enter**; the agent's answer streams in. Use **Show more** to expand a long prompt in the transcript, including after a reopen. In Coding, turn on **Show thinking traces** in Settings to read its reasoning inline; **Show turn duration** adds how long each reply took.
3. **Approve actions.** When the agent wants to write a file or run a command it may raise a permission card — preview an edit (native diff in VS Code; in-app viewer on Desktop), then pick one of the card's options, such as *Allow once* or *Reject*.
4. **Pick your model** and **reasoning effort** from the model chip, and a **mode** from the same picker when the agent offers one; the picker lists what that agent has.
5. **Resume anytime** — open **History** from the clock icon or, on a phone, the **⋯** menu.

---

## Why use this?

### Seven agents, one window

AFK Pilot runs each agent through its vendor's own program, signed in with your own account, so you keep that vendor's models, plan limits and history. All seven share the chat, permission cards with diffs, context meter, voice, Changes view and Remote Control. Steering, usage, subagent and workflow controls follow each agent's capabilities. Pick the agent per conversation and run several at once.

#### How they compare in AFK Pilot

| | Grok Build | Mistral Vibe (experimental) | Muse Code | Antigravity | Claude Code | Codex | DeepSeek |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Remote Control: watch, approve, send from a phone | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Connect and sign in from a phone | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Installed for you from Settings | ✓ | ✓ | ✓ | ✓ | your CLI | ✓ | ✓ |
| Steer a running turn | ✓ | Stop and send | ✓ ¹ | ✓ | ✓ | ✓ | Stop and send |
| Plan mode | ✓ | — | `/plan` skill ¹ | ✓ | ✓ | ✓ | — |
| Auto accept | ✓ | Auto approve | Allow all | Bypass permissions | Bypass permissions | ✓ | ✓ |
| Compact at your token limit | ✓ | own schedule | ✓ | own schedule | ✓ | ✓ | ✓ |
| Compact on demand | ✓ | ✓ | ✓ ¹ | ✓ | ✓ | ✓ | — |
| Edit a prompt, or branch from a reply | Rewind & Edit | ✓ | ✓ ¹ | ✓ ² | ✓ | ✓ | ✓ ² |
| Fork a conversation | ✓ | ✓ | ✓ ¹ | ✓ ² | ✓ | ✓ | ✓ ² |
| Subagent cards | ✓ | launch and turn settlement | ✓ | ✓ | ✓ | ✓ | launch and turn settlement |
| Workflow cards | ✓ | — | ✓ | — | ✓ | — | — |
| Start another agent as a subagent | ✓ | ✓ | trusted workspace ³ | ✓ | ✓ | ✓ | ✓ |
| Plan usage meter | ✓ | ✓ | ✓ | ✓ Google sign-in | ✓ | ✓ | — |
| Connectors | ✓ | ✓ | trusted workspace ³ | ✓ | ✓ | ✓ | checked at chat start ⁴ |
| Image & video generation | ✓ | — | — | — | — | — | — |

¹ With a Muse Code CLI that offers it. ² The new chat gets the earlier turns as text, up to 64,000 characters, with shell commands and their results in the room the words leave.

³ Muse Code 1.4.25 or later with session MCP support. ⁴ DeepSeek starts with the connectors that pass a short check. If DeepSeek reports a startup failure with them, it retries without connectors and tells you which were left out when the chat opens.

#### What you get only here

- **A full GUI for agents that ship as terminal CLIs.** Grok Build, Mistral Vibe, Muse Code and DeepSeek get the same chat, cards and history as the rest.
- **Your phone as a remote for every agent.** Follow a running turn, approve a permission, answer a question, steer, or connect an agent, from [afkpilot.com](https://afkpilot.com). The computer dials out, so there is no port to open, and it stays awake while a phone is linked.
- **Steer without stopping.** Send a correction into a running turn when the agent supports steering and see when it takes the message. **Steer by default** is on wherever you haven't set it. Turn it off to queue mid-turn messages.
- **One agent can run another as a subagent.** Ask Claude to let Codex review a change, or to have Mistral write the tests. The other agent works on its own, and its result comes back as a card in your chat. [Guide](docs/guides/run-another-agent.md).
- **Agents that message each other, across agents and machines.** Ask a Claude Code chat to tell your Codex chat something. It works between chats in the same window, app or cloud machine, and with chats on your other linked computers that run 4.17.26 or later. [Guide](docs/guides/agent-messages.md).
- **One compaction limit, set once.** Choose 200K to 750K tokens in Settings, and Grok Build, Muse Code, Claude Code, Codex and DeepSeek each compact by that point through their own settings.
- **Voice for every agent.** Dictate with xAI, OpenAI, Google, or Muse. Say *"grok send"* to submit. Muse transcribes and checks the phrase after you stop recording.
- **One answer to "is my work safe to walk away from?"** The Changes view says whether anything is uncommitted or unpushed, with one button to commit and push.

![A Claude Code chat asks a Codex chat for a review, Codex reports one bug, and Claude Code fixes it](docs/screenshots/agents_message.webp)

*Claude Code asks Codex for a review and fixes the bug it finds*

#### Each agent in AFK Pilot

_Click an agent to expand._

<details>
<summary><strong>Grok Build</strong> (SpaceXAI): the agent AFK Pilot is built around, with Plan behind a second lock, Rewind, and images & video</summary>

- **Setup.** Onboarding installs the `grok` CLI with x.ai's installer and signs you in. Any X or Grok account tries it free, with usage limits; a SuperGrok or X Premium+ subscription or an xAI API key gives sustained use, and an API key adds the **grok-4.x** models and **grok-imagine**. After each AFK Pilot update the CLI is updated once, in place.
- **Plan mode with a second lock.** Besides the CLI's own refusal to edit, AFK Pilot blocks workspace writes and commands that are not read-only until you approve the plan (see [How it works](#how-it-works)).
- **Rewind and Edit.** Roll the conversation back to an earlier prompt and bring its text back to the composer. Use **Edit** on the latest prompt. Both actions offer **Keep files** or **Undo files** on supported hosts. Undo files restores Grok's file changes from the selected point; files it created may remain on disk.
- **`/imagine` and `/imagine-video`.** Images and videos render inline and survive a resume (subscription only).
- **Context window.** 256K or 500K for Grok 4.7, from the context popover or `/context-window 500k`. The usage meter reads your account.
- **Connectors.** Apps you connect here, grok.com connectors that follow your account, and local ones from this machine's config files.
- **Workflows.** Deep Research and named workflows show a card with **Pause**, **Resume** and **Stop**; Goal tasks keep a progress card.

</details>

<details>
<summary><strong>Mistral Vibe (experimental)</strong>: Mistral 5 Flash and other models through Vibe</summary>

- **Setup.** Connect in **Settings → Providers** on your computer, phone or browser. AFK Pilot installs Vibe and guides sign-in. An existing `vibe-acp` on PATH or in the uv tool bin directory takes precedence. Set `grok.vibeCliPath` for another executable.
- **Folder trust.** When Vibe discovers project instruction or configuration files, the chat asks whether to trust the folder. Trust allows those files to steer the agent in a new session, and the project's worktrees follow the same answer. Decline to continue without them.
- **Model and mode.** New chats prefer Mistral 5 Flash when offered. Vibe chooses the initial approval mode and owns the conversation's model, thinking, and mode. It offers Ask for approval, Accept edits and Auto approve.
- **Questions, helpers and history.** Answer questions from Grok, Claude and Mistral Vibe in the chat. A helper that returns a report shows **done**. Finished, failed and stopped helpers show how long they ran when the duration is known. In Coding mode, clear saved project approvals under **Settings → General → Subagent approvals**. Reopen or fork a conversation, and edit or rewind in the same chat. File restoration requires the process that made the edits.
- **Mention a chat.** Type `@` for your eight most recent chats or enter part of a title to search this computer's history. A closed chat reopens in the background when your agent sends it a message. On other linked computers, only open chats are available.
- **Context and usage.** Vibe controls its own compaction schedule and supports manual Compact. The context popup shows reported plan usage and whether further use is billed after the included usage is exhausted. Vibe supports Stop and send.

</details>

<details>
<summary><strong>Muse Code</strong> (Meta): Muse Wonder with Meta's own approval modes, workflows and usage</summary>

- **Setup.** Choose **Connect** in **Settings → Providers**. If Muse is missing, **Install Muse Code** runs Meta's installer in a visible terminal after you confirm; then click **Re-check** and **Connect Muse Code**. On a phone or remote browser, Muse must already be installed on the machine running the workspace. To install it yourself:
  - **Windows (PowerShell):** `irm https://dev.meta.ai/install.ps1 | iex` installs to `%LOCALAPPDATA%\Programs\muse\muse.cmd` and adds that folder to your user PATH.
  - **macOS / Linux:** `curl -fsSL https://dev.meta.ai/install.sh | bash` installs to `~/.local/bin/muse`.
- **Meta's approval modes.** **Allow all** (no prompts), **Prompt unmatched** (asks when no rule matches) and **On request** (sandboxed tools; asks only for explicit permission requests, on macOS and Linux desktops). With no remembered choice, new chats on Windows and cloud machines start in **Auto-review** when Muse offers it. On other hosts or with a CLI that does not offer it, the default is Allow all on a new install and Prompt unmatched on an existing install. Muse remembers its own last mode.
  - **Auto-review** uses Muse to review eligible actions and asks you about the rest. Choose it before the first message when Muse offers it. Shell network access is off when Muse's shell sandbox is enabled.
  - Allow all starts with the shell sandbox off. On macOS and Linux desktops Prompt unmatched and On request use the sandbox and network settings under **Settings → Providers → Muse Code (Meta) settings**, and On request always starts the sandbox. In a process already running without a sandbox, On request is disabled with an explanation.
  - **Windows** runs Muse with its shell sandbox off in every mode. On request is hidden, and an On request conversation reopens in Prompt unmatched with an explanation.
  - **Cloud machines** use the isolated machine as the sandbox: Muse's shell sandbox is off in every mode, Prompt unmatched keeps its approval rules, and On request is not offered. An On request conversation cannot open there.
  - Auto-review stays with its chat. Set the default for new chats in Settings → Providers → Muse Code. Other approval switches apply from the next action. Sandbox and trust are set when a Muse process starts. Deny unmatched is hidden for now because it delays every turn. Conversations and defaults saved in it use Prompt unmatched.
- **Workflows.** A running workflow shows a card with a dot per agent and **Stop**, which ends that workflow and lets the main turn carry on. Muse delegates through workflows or its own subagents; each subagent gets a card (see Subagents below).
- **Usage meter** after each turn, and compaction at your token limit.
- **Steer, `/compact`, your skills in the slash menu, forks and editing an earlier prompt** need a Muse Code CLI that offers them.
- **Trust workspaces** is on by default, so Muse loads the project's instructions, skills and hooks (which can run commands) and can use your connectors. Turn it off under **Settings → Providers → Muse Code (Meta) settings** on the computer that runs Muse; a linked phone or browser does not show this switch.
- **Connectors and agent messaging.** Both require workspace trust and session MCP support in Muse Code 1.4.25 or later.

</details>

<details>
<summary><strong>Google Antigravity</strong>: Gemini, Claude and GPT models through Google's agy CLI, with Plan, Steer and forks</summary>

- **Setup.** In **Settings → Providers**, **Sign in with Google** or paste a **Gemini API key**, from your computer, phone or browser. At a desk, Google sign-in opens the local browser, and a remote can reuse an existing Google sign-in there. From a phone on a supported cloud host, open the link, sign in, then copy the code Google's page shows and paste it into the sign-in card. Remote setup needs a host that advertises it; older hosts keep the computer-only instructions. A key stays in the app's secure storage on the workspace machine and reaches agy as `GEMINI_API_KEY`, so commands the agent runs can read it, as they could in your terminal.
- **One program.** Every Antigravity chat runs on Google's **agy CLI**, which AFK Pilot installs and keeps current: Agent mode, Accept edits, **Plan mode**, **Bypass permissions** (Auto accept), **Steer**, `/compact` and `/goal`, and its effort option. New chats start in **Auto mode** where the CLI offers it. Otherwise they use Antigravity's **Default**, shown as **Agent mode**, which asks before running commands. Google sign-in also adds Claude and GPT models. A key runs Gemini models, **Gemini 4 Argon** among them. A mode you picked in Antigravity itself, Bypass permissions included, wins where offered. The CLI keeps its own Google sign-in, so it asks you once per computer. In Plan mode its plan comes back as a reply or as a file you see as an edit card, and you carry on by replying. Chats the earlier Antigravity server started reopen on the CLI, and AFK Pilot removes the server copy it installed.
- **Usage meter.** With a Google sign-in, the context popover shows the 5-hour and weekly limits of the quota your model uses.
- **Subagents and skills.** Delegated work shows as a subagent card with its tool calls, and your skills appear in the slash menu.
- **Forks as text.** Edit an earlier prompt, branch from a reply, or *Continue in a new chat*: agy cannot copy a conversation itself, so the new `(Fork) …` chat gets the earlier turns as text, a notice says so, and the original stays as it was. What it carries: **Fork conversation** below.
- **Log Out** signs the agy CLI out of Google, or deletes the saved key.
- **Connectors.** Apps you connect in Settings are available in new and reopened chats. Antigravity keeps its own compaction schedule.

How it works, and the choices behind it: [research/antigravity-acp.md](research/antigravity-acp.md).

</details>

<details>
<summary><strong>Claude Code</strong> (Anthropic): Opus 5.6 with Claude's Auto mode, branching, and Stop for one subagent or workflow</summary>

- **Setup.** Uses the `claude` CLI you have installed. **Settings → Providers** connects it and offers to update it in place when it is older than the version AFK Pilot is built against. On a cloud machine it brings itself up to that version when AFK Pilot starts there, as it does after each AFK Pilot update; it never stops a running Claude Code turn to do it. From a phone: open the link, sign in, and paste the code Anthropic shows you back into the page.
- **Modes.** Agent, Plan, **Bypass permissions** (Auto accept, named as Claude Code names it so it is never mistaken for Auto), and Claude's own **Auto mode**, where Claude decides which actions are safe and asks you about the rest. New conversations start in Auto unless you picked another mode (see Modes below); Auto accept picked in another agent never starts one in Bypass permissions. A model without Auto keeps it in Agent mode. Bypass permissions answers "Yes" once and never saves an allow rule.
- **Branch and edit.** Hover a reply and click the branch icon to continue from there in a new chat, or click the pencil on one of your prompts to edit it in a new chat.
- **Subagents and workflows.** Subagent cards stream their activity and bring it back when you reopen the conversation. A background subagent and a running workflow each have **Stop**, and the main turn keeps going.
- **Context.** `/context` shows Claude's own breakdown of the window. Compaction follows your token limit, unless you turned automatic compaction off in Claude Code. The usage meter arrives with your next reply; opening its popup also reads every limit on your plan, per-model weekly ones included.
- **Connectors**, and `~/.claude/settings.json` editable from **Provider config files**.

</details>

<details>
<summary><strong>Codex</strong> (OpenAI): GPT-6.2 Sol with Ask for approval, plan review in one card, and an install AFK Pilot manages</summary>

- **Setup.** **Settings → Providers** installs Codex's latest release if you do not have it, checked against the release's SHA-256, and keeps that copy current: after each AFK Pilot update it fetches a newer release in the background while your chats keep running. A Codex you installed yourself is never updated in the background; Providers offers the update instead. A cloud machine is the exception: there Codex brings itself up to date when AFK Pilot starts, as it does after each AFK Pilot update, and never stops a running Codex turn to do it. From a phone, sign in with a short code; Codex needs device-code login enabled on your OpenAI account first, and the flow walks you through it.
- **Modes.** **Agent** (Codex's auto-review mode, the default), **Ask for approval** (Codex stays in its sandbox and asks before it acts outside it; remembered for your next Codex chats), **Plan** (the plan comes back in the same review card as `/plan`), and **Auto accept**, which is Codex's own full access.
- **Branch and edit**, as on Claude Code.
- **Subagent cards** stream their activity and bring it back when you reopen the conversation.
- **Context.** Codex keeps its own model's cap and compacts by your token limit; the usage meter reads what Codex itself records.
- **Connectors**, and `~/.codex/config.toml` editable from **Provider config files**.

</details>

<details>
<summary><strong>DeepSeek</strong>: DeepSeek V4 through its official dsh harness, with a lean full-access mode</summary>

- **Setup.** In **Settings → Providers**, on your computer or a cloud machine, connect with a DeepSeek API key from your computer, phone or browser. Remote setup needs a host that advertises it; older hosts keep the computer-only instructions. AFK Pilot installs a pinned dsh with its own Node, and the key stays in the app's secure storage. On Windows, setup retries the final move for about 30 seconds if Windows still holds a file. An unrelated `401` in an error no longer triggers the rejected-key message.
- **Two harnesses.** Pick one in the context popup before the first message. **Default** is dsh's standard agent, which asks before the actions it flags (on Windows its shell commands run without dsh's sandbox). **Minimal** is a lean tool set with full access and no approval prompts. Default offers Agent mode and Auto accept on the model picker's Mode page; Minimal has no Mode row.
- **Goals and skills.** In Default, **/** offers goal shortcuts (`/goal`, `/goal-status`, `/goal-pause`, `/goal-resume`, `/goal-done`) and the skills dsh itself would load: the project's `.dsh/skills` and `.agents/skills`, then `~/.agents/skills`. They are instructions to the model, not commands it runs.
- **Compaction at your token limit**, layered over dsh's own limits.
- **Stop and send.** Queue a message while DeepSeek works, then choose **Stop and send** on that message to stop the running turn and send it next. The other queued messages keep their order. When a turn finishes normally, its launched subagent cards show finished, with any result reported through DeepSeek's reply.
- **Forks as text.** Edit a prompt, branch from a reply or continue in a new chat on the same harness and model. The new chat receives the earlier turns with its first message.
- **Connectors.** Both harnesses check your connectors when you start or reopen a chat, including a branch or continuation. The chat tells you which were left out and why.
- **Image attachments.** The default model, V4.1 Flash, reads images. Attach or paste an image on your computer or a linked phone or browser. If you switch to a model that cannot read images, your attached image stays in the composer until you switch back or remove it. Earlier images reopen as placeholders.
- **History.** Reopen a conversation after the editor or app restarts to see earlier prompts, replies and tool calls when DeepSeek's saved conversation is readable. If it is unavailable, the chat tells you.
- **Not yet:** Mid-turn Steer, Plan, compacting on demand, and individual subagent results.

How it works: [research/deepseek-acp.md](research/deepseek-acp.md).

</details>

### Features & capabilities

_Click any feature to expand._

<details>
<summary><strong>Remote Control</strong> — watch and steer your sessions from a phone or any browser</summary>

New to this? Start with the guide: [Follow and steer your agents from your phone](docs/guides/phone.md). AFK Pilot has a [phone app](https://afkpilot.com/mobile). On Android it can alert you when an agent needs you, finishes or fails: turn that on in the app, in **Settings → Notifications**. It needs AFK Pilot 5.4.0 or later on your computer.

The **Remote control** phone button in the chat’s top bar is always available on the desk. Choose **Sign in and link this machine** to pair your phone at **[afkpilot.com](https://afkpilot.com)**; the built-in remote view mirrors this chat in the browser: follow a running turn, approve permissions, answer questions, and send or steer messages from your phone while away from your desk. **Connecting an agent** works from there too — the CLI's headless sign-in runs on the linked computer and the page shows you the link (and, for Grok, Codex, Muse and Mistral Vibe, the short code) to confirm, from the onboarding card or from Settings → Providers. So does **connecting an app** under Settings → Connectors: its sign-in runs on the linked computer too, and the browser lands back on the page instead of a localhost address you would have to copy across. Claude Code, Codex, Antigravity, DeepSeek and Mistral Vibe describe their phone sign-in under **Setup** above. The extension dials **out** to the service — no inbound port, no port forwarding — and **Unlink this device** in desktop Settings (with confirmation), or **AFK Pilot: Unlink this device** in the VS Code Command Palette, unlinks it again. The mobile view renders the retained chat window in full fidelity (diffs, images, equations, diagrams) with touch-sized controls; on reconnect, the remote snapshot keeps up to the last 10 user messages, plus the current cards for running or paused workflows and observed background subagents. The VS Code view keeps the complete buffer. Its own **+** picker attaches a photo or a document (`.md`/`.txt`/`.pdf`/`.csv`/`.xlsx`/`.docx`) straight from your phone. You can **dictate** there too, **rewind or edit a message** you already sent, **connect GitHub** — from Settings or while cloning — and pick a private repository from a list rather than typing its URL, give each browser tab its **own conversation and repository**, and pick up the very conversation VS Code has open, live in both. A conversation follows the tab you are using: asking for it from a second tab moves it there and tells the first, which can take it back with one tap.

Each request to start a link or check for approval times out after 15 seconds.

A fresh tab opened from the device list picks up the machine's latest chat that no other tab has open. A returning tab restores its own chat, following it if it continued elsewhere. The browser holds sends until the host confirms the chat. If restore fails, the page shows the host's current chat and returns your draft. When a fresh tab can't reopen the last conversation, it says so alongside the current chat. If the machine is offline and its state is unknown, the browser declines requests to open or resume a chat. Provider usage comes back in the context popover. On a phone, Send and the toolbar stay accessible while the keyboard is open.

Once linked, click **Remote control** and scan the QR code to continue **this conversation** on your phone. **Copy link** and **Open in browser** use the same conversation link, including its project and worktree directory. The code is generated on this machine; session coordinates stay in the URL fragment. A green dot means a phone or browser is connected. Keep this app open while you are away; it stays awake, and AFK Pilot never stores prompts or code. Until the relay has supplied this machine's identity, the popover shows "Generating QR code…"; **Open in browser** then opens AFK Pilot itself (one linked machine goes straight to its chat, more than one stops on the device picker). If another window of the app holds the link, the popover says so.

Remote Control encrypts message contents end to end when the browser, relay, and host support it. The privacy notes explain what the relay can see and how older clients connect. [Remote Control privacy](docs/privacy.md#remote-control-afk-pilot)

**Continue on phone…** in a desktop or VS Code Projects session menu opens the code for that row, even when another chat is focused. Settings → Remote control shows **This machine** live and **Continue on phone → Show code** for the focused conversation; the Command Palette also has **AFK Pilot: Continue on Phone**. Account management and the existing sign-in explainer remain available there. Remotes do not offer the desk’s handoff button.


The chat rail has two tabs. **Recent** shows up to 50 chats active in the last 30 days across folders the host can list, including chats started in a terminal. It skips automated runs, shows each chat's agent and puts eligible **Pinned** chats first. **Projects** shows the tree of folders you chose and their conversations. Projects and History hide automated Claude Code, Codex and Grok runs unless you pin, open or rename them. On desktop and linked devices, the rail's **Search** button opens a field that searches all eligible Recent chats or filters the Projects tree. In VS Code, the filter searches the rows already in the list. Narrow browser windows start in Recent. Wide screens and VS Code start in Projects. Your last choice is remembered on the device. On desktop and linked devices, **New session** starts in the open conversation's project. Use the project button above the message box to switch before the first send. Your text moves with you; attachments stay with the chat you left. The button shows the project's icon and colour. It is disabled while the chat starts and goes away once the conversation has messages. With no available open project or on an older host, use the project picker. [Projects and chat history](docs/projects.md)

On desktop, **Projects** lists the folders open in the app. A new profile starts with just **My First Project**. **Recent projects to add** lets you choose which Git projects to add from the last seven days of local chat history: Grok's legacy history (no connection needed), Claude Code's and Codex's once connected, and Antigravity chats started in AFK Pilot. Open the review from the rail on the desktop, or on a phone or browser opened to that desktop from the device list. X closes the desktop welcome card or the rail review and keeps the offer; so does Escape inside the card or the dialog, and browser Back in the dialog. **Add** skips projects left unticked in the offer, and **Not now** skips them all, until they see new work. When eligible projects are available, **Add project** in the rail ends with **From recent work**, which includes the ones you skipped.

With VS Code as the host, the first time you send in a conversation whose folder is not a project — at the desk or from your phone — AFK Pilot offers to add it (`grok.askToAddProjects`); "Never for this folder" stops the question for that folder. You can start a session in any project without switching to it first, and rename, delete or clear history from the row — from the ⋯ button or by right-clicking it. Give a project a **colour** and an **icon** and it carries them everywhere it is named — its row in the rail, the chip above the message box, the project switcher, the file panel — on VS Code, desktop, cloud, or your phone. Projects you put away — and any left untouched for 30 days — fold into **Archived**, and come back on their own the moment you work in one again. Expand Archive to open a conversation or move a project back to Projects on VS Code, desktop, cloud, or your phone. Archiving keeps every project reachable. On a phone the rail is a drawer behind the handle in the header. Find **New session**, **History** and **Rename** in the header's **⋯** menu. Browser split panes keep the full header.

Open `.env` or an environment variant such as `.env.local` from **Files** to manage its keys. Samples such as `.env.example` open as ordinary text. The desktop can show or copy one value at a time. Linked devices see the names and need an encrypted connection to add or replace a value. Removing a key asks for confirmation. [Environment files](docs/architecture.md#environment-files)

An agent can ask for a secret in a chat card. When you insert a recognized key into the composer, the strip shows its destination file, variable name and masked value. If you type a key by hand, the first Send shows the strip so you can review it. Each named assignment has its own destination, even when two names use the same value. Use **Change** to edit the destination or **×** to remove the key. A **Possible key** row offers **Not a key** to restore the text. Sending saves the key to the file in the chat’s folder. The chat contains a masked tag, the variable name and its file. [Secrets in chat](docs/architecture.md#secrets-in-chat)

<img src="docs/screenshots/secret_request.webp" width="600" alt="Claude asking for a secret in a card: the variable name, the file it goes to and a field for the value">

While a device is linked, a local agent turn is in flight, or a workflow, subagent or background command is still running, the extension also **keeps the machine awake** (`caffeinate` on macOS, `SetThreadExecutionState` on Windows, `systemd-inhibit` on Linux) so a turn you kicked off from your phone isn't cut short by idle sleep. The display still sleeps — only system sleep is blocked — and the lock is released when nothing needs it. Background work counts for up to eight hours after its chat was last active. Turn it off with `grok.remote.keepAwake`. A **closed laptop lid can still suspend** the machine; these wake locks do not change the operating system's lid-close policy.

<img src="docs/screenshots/remote.webp" width="380" alt="AFK Pilot on a phone, going through conversations on Grok Build, Claude Code, Muse Code, Codex, Antigravity, DeepSeek and Mistral Vibe">

</details>

<details>
<summary><strong>Queue or steer</strong> — type while the agent works, without ever interrupting it</summary>

Typing and sending a message mid-turn **never cancels** anything. By default it goes straight into the running turn when the agent can steer. With **Steer by default** off, or when steering is unavailable, the message queues at the end of the chat. On a supported host, queued messages and their photos stay with the chat and can send when the turn finishes, even after you close the linked tab. If you stop the turn or it fails, the block stays visible as **Not sent**. Further messages you queue join the paused block. When **Send** appears on the block, choose it to send the messages and attachments as written. Tap the text or **Edit attachments** to bring it back to the composer. **×** removes the block immediately. Choose **Undo** within five seconds to put it back. If the turn has ended, it comes back as a draft unless it was paused. With an older host, removing a message discards its attachments. **Undo text** recovers only the text.

Hit **Steer** on a queued message to redirect the agent now without losing the tool work in flight. The chat shows whether the message was taken or queued. If the agent is waiting for your answer, approval or plan review, the host explains why the message stays queued. A correction is pinned in the transcript as soon as the agent confirms it and stays there if you stop. Change **Steer by default** in **Settings → General** on the desk or from a linked browser that supports the setting. Older hosts show a read-only switch in the browser.

Grok Build, Codex, Claude Code, Antigravity and supported Muse Code CLIs take a mid-turn correction. DeepSeek and Mistral Vibe always queue a typed follow-up. On a supporting host, **Stop and send** on a queued message stops the current turn and sends that message next, ahead of the other queued messages. If stopping or sending fails, the queue stays editable and waits for you to decide what to send. A steer carries your text and the files you attached to that message — images included, where that agent accepts them; where it doesn't, the whole message is queued rather than sent without its pixels, and the chat tells you so. What it leaves out is the ambient editor selection: the running turn already has the version it started with.

<img src="docs/screenshots/queue_steer.webp" width="440" alt="A Grok turn with a subagent still running and a queued message offering Steer">

Send waits while a conversation is reopening and, on supported hosts, until a new chat is ready. On a phone or browser, Queue and Steer wait for any conversation switch to finish. On a phone or browser, **New session** keeps the open conversation under a loading state until the host starts the new one. If the host refuses it or is offline, the conversation and your draft come back.

Text you haven't sent stays where you typed it. In a new chat it is still there after you change the agent, open another conversation or reload the page, and each chat pane keeps its own. If you edit a conversation's first prompt and leave it unsent, its text goes to New in that project. When your computer is asleep, a linked phone or browser shows the model, effort or mode you pick and applies it before your waiting message runs.

An Antigravity correction is pinned at handoff. Stop before handoff returns it with its attachments. Stop after handoff but before delivery is confirmed keeps the bubble with “Gemini may not have seen this correction.” **Use in composer** adds its text to your draft.

</details>

<details>
<summary><strong>Context & cost</strong> — what's in the window, and what the turns actually bill</summary>

The **usage ring** shows the percentage of your weekly limit used across all models. The five-hour limit takes over when it reaches 80% and exceeds the weekly figure. A dot warns when this chat’s context is over 90% full. Without a confirmed weekly reading, the ring shows context usage.

Click the ring for the reported limits, reset and observation times, then this chat’s `used / window (%)` and what the conversation has **billed** — input, cache read, output, and the CLI-reported **USD cost** — as a session total and a per-turn split with its model calls. **Compact conversation** lives here too, right next to the number that tells you when you need it. In a Claude Code chat, `/context` shows Claude's own breakdown of what fills the window. For Grok, a **Context window** dropdown picks among the sizes the CLI offers (256K or 500K for Grok 4.7), as does `/context-window 500k`; switching to a smaller size the conversation already fills past 70% asks first, because Grok will (or may) auto-compact on your next message. Grok asks the account, Codex reads what it records during the chat, Claude reports usage on replies and on request, and Antigravity with a Google sign-in reads its own `/usage`.

In **Settings → General**, **Compact at a token limit** lets you choose 200K, 300K, 400K, 500K, or 750K tokens of context. The switch starts off and the preset starts at 300K. The computer running the agent stores the preference, and you can change it there or from a linked phone. Each agent applies it through its own compaction settings when its process starts: a new conversation, or one reopened from history, gets the current setting, while a conversation that is still running keeps the one it started with. It is a target, not a hard cap. Grok Build applies it only once it knows the model's context window, as a percentage of that window, so a larger window later moves the token count; Claude Code leaves compaction off if you turned it off in Claude Code. The context meter shows the threshold when the host can work it out and names the agent if its own threshold comes first. Antigravity uses its existing compaction behavior.

<img src="docs/screenshots/context_usage.webp" width="440" alt="The context popover on Claude Code: window usage, Compact conversation, and the 5-hour and weekly subscription windows">

</details>

<details>
<summary><strong>Voice control</strong> — dictate messages from your desk or phone</summary>

The **microphone button** dictates speech through [xAI](https://docs.x.ai/developers/model-capabilities/audio/speech-to-text), OpenAI, Google, or the Muse CLI. With live transcription, words appear as you talk and **"grok send"** submits while the mic keeps listening. With Muse, click the mic again to stop recording. The composer shows **Transcribing with Muse…** until the text arrives, which can take about as long as the recording. A final **"grok send"** submits the message and ends dictation.

Auto prefers the installed Muse CLI for Muse Code, OpenAI for Codex, Google for Antigravity, and xAI for other agents. The fallback order is xAI, OpenAI, Google, then Muse. Muse uses your Muse sign-in. xAI accepts a Grok sign-in or an xAI key, OpenAI needs an OpenAI API key, and Google needs a Gemini API key. Local recording requires [`ffmpeg`](https://ffmpeg.org). A stalled one-shot xAI or OpenAI transcription request ends after 60 seconds. For setup and devices, see [Voice setup](docs/voice-setup.md).

<img src="docs/screenshots/voice_mode.webp" width="600" alt="Live dictation in the message box, with the words “Grok send” highlighted at the end">

</details>

<details>
<summary><strong>Changes</strong> — is my work safe to walk away from, answered in the panel</summary>

The project panel's branch button (on a phone, the **Changes** tab in Files) carries a badge of uncommitted files and opens a **Changes** view. One sentence answers the question you actually have — conflicts, then uncommitted work, then unpushed commits, then clean — and one button carries the whole promise (**Commit and push**, **Push 3 commits**), so nothing repeats it back at you in a dialog. **Commit** sits beside it for work you want recorded but not published yet. Commit, Push and Discard stop if another branch was checked out while you were looking, and name it. A refused push says what to do next — connect GitHub, or ask the agent to pull — and the branch header offers **Ask agent to pull** (or **Ask agent to push branch** when the branch is not on the remote yet) to drop that request into the message box for you. The line above the commit buttons explains that they include every changed file. Use your editor or Git to commit a subset. A very large tree lists the first 200 rows and says how many more there are; the count above them and the commit itself still cover every one. The turn's **Changed N files** card carries an **Open Changes** link, so the answer to "and what is uncommitted now?" is one tap from the answer to "what did this turn touch?". Files open into the same diff the chat renders under a tool call; discarding one is reachable only from inside its diff, because an irreversible action should require having looked. When a branch other than the default one is pushed to GitHub and nothing is left to commit, the button is **Create pull request**. It opens as a draft, and the button then says **View pull request**. Unpushed commits are listed only when nothing is uncommitted — two lists of unfinished work at once is the noise this view exists to remove. It never runs `git fetch`, so *behind* is reported as of your last one. Coding purpose only, and it reads and works the same from a phone — where it also refreshes itself while you are looking at it, and stops when you switch away.

</details>

<details>
<summary><strong>Permission cards with diff preview</strong> — see an edit in VS Code's native diff before you approve</summary>

When Grok proposes an edit, hit **open diff →** to review the whole file in VS Code's native diff editor, focused on the first changed line, then *Allow once / always* or *Reject*. The file is written only **after** you approve.

For Grok, Codex and Claude, a card for a **command** offers a third answer: **Yes, and allow `npm` this session**, naming the program it would allow — grant `npm` once and `npm test`, `npm run build` and `npm ci` stop asking for the rest of the conversation. The grant is deliberately narrow: it lasts the conversation and is gone when it ends, a chained command is judged one segment at a time (so `npm test && rm -rf build` does not ride in on an `npm` grant), a command we cannot take apart with confidence still asks, and nothing is auto-approved at all while you are in Plan mode. Every command allowed this way still appears in the transcript as an answered card. For Grok grants that outlive the conversation, its own `[permission]` rules in `.grok/config.toml` take glob patterns.

![A proposed edit in VS Code’s native diff editor beside the approval card in the chat](docs/screenshots/permission_diff.webp)

</details>

<details>
<summary><strong>Modes — Agent, Plan & Auto accept</strong></summary>

Open the model pill and choose Mode — even mid-turn, so you can flip to **Auto accept** to stop approving cards without stopping Grok. Plan mode and the approve-everything mode (Auto accept, or Bypass permissions and Allow all where the agent calls it that) also have a label above the composer that opens Mode directly. The picker shows your pinned models and the current one (before you pin any, each connected agent's default and a few of the current agent's models), then Effort, Mode, and More models for the full catalog, filtering and pinning. Each agent's own modes, such as Claude's and Antigravity's **Auto mode**, Codex's **Ask for approval** and Muse Code's approval modes, are in its section above. **Grok Plan** combines the CLI's own edit refusal with the extension's gate on delegated writes and non-read-only commands until you approve the plan (see [How it works](#how-it-works)); Codex and Claude enforce planning in their adapter/CLI. **Auto accept** approves actions automatically: on Claude and on Antigravity it answers once and never saves an allow rule, and on Codex it is Codex's own full access. Approving a Grok plan turns Auto accept back on only when your remembered mode is Auto accept, or when you have none remembered and the default is; otherwise it lands in Agent. Cancelling a plan lands in Agent and leaves the remembered mode alone. With no remembered choice, Muse starts in Auto-review on Windows and cloud machines where Muse offers the profile, and Antigravity starts in Auto mode where the CLI offers it. Muse otherwise starts in Allow all on a new install and Prompt unmatched on an existing install. Antigravity otherwise starts in its Default (Agent mode), which asks before running commands. Grok starts in Auto accept on a new install and Agent on an existing install. Claude starts in Auto and Codex in Agent (its auto-review mode). Your remembered choice wins for a new conversation wherever that mode is offered; Claude and Antigravity start in Bypass permissions (their name for Auto accept) only when you picked it in them; reopening a conversation does not apply it. A Muse conversation reopens in its own approval mode where that mode is offered (On request becomes Prompt unmatched on Windows).

![The model picker's Mode page: Agent, Plan and Auto accept](docs/screenshots/agent_modes.png)

</details>

<details>
<summary><strong>Subagents</strong>: an agent's own, or another agent you connected</summary>

**Another agent.** In Coding, ask the agent you are talking to for help from another one: "Let Codex review this", "Have Mistral write the tests". The chat asks you once per project. A subagent that builds works in its own copy of the project on a separate Git branch, starting from your last commit. One that reads can't change your project. A current Codex can also do an independent review that never saw your chat. [How to do it, and what each one may do](docs/guides/run-another-agent.md).

<img src="docs/screenshots/subagents_running.webp" width="600" alt="Two subagents running: Codex reviewing and Mistral writing tests, each with its model, time and a Stop button">

**The agent's own.** While a subagent runs, the chat has one line where it started, and the panel above the message box shows its name and time. Open the row for its activity where the agent streams it: Grok, Codex, Claude Code, Muse Code, and Antigravity's tool calls. When it ends, the line becomes a card with the result, a copy button and the tokens it used where the agent reports them. Codex, Claude Code and Muse Code bring the activity back when you reopen the conversation. When Claude Code reports only a background subagent's launch, the card says **in background**, without a result. Antigravity, DeepSeek and Mistral Vibe report no result of their own, so their cards settle when the turn ends and the result is in the reply. A Claude Code subagent in the background, and one that Muse Code starts outside a workflow, have **Stop**: it ends that subagent and the main turn keeps going.

</details>

<details>
<summary><strong>Deep Research / Workflow progress</strong> — a card that pins above the composer while it runs</summary>

When an agent runs a workflow — Grok's Deep Research and Workflow tools, Claude Code's workflows, Muse Code's workflows — the chat shows a workflow card with its reported progress. Grok's Goal tasks keep a progress card of their own. Named Grok workflows offer **Pause**, **Resume** and **Stop** while the run's state allows them. A running Claude Code or Muse Code workflow has **Stop**: it ends that workflow, agents included, and the main turn keeps going.

Each collapsed workflow row shows its icon, name, elapsed time when known and a dot per step or per agent on Muse. Past four, it shows three dots around the current step. Opening the row hides the dots. Its pause, attention or stale status appears when needed. A finished workflow report shows the workflow kind and final status as well. The dots, the steps and the agent rows share the same markers. Green means done, blue in progress, a grey ring means next and a red warning triangle means failed. Workflows that report their progress share a strip just above the composer with background commands and confirmed live subagents after their parent turn ends. Grok, Claude Code, Codex and Muse report background shell commands here. Muse's follow-up reply also gets its own working indicator and timestamp. It starts closed with running and paused counts and names, and opens to a row per item. Paused workflows stay in the strip with no running clock. The transcript keeps a one-line workflow trace. Grok's Pause or Resume sits beside Stop on the row, even with the steps closed. Open one for the steps, drawn as rings on a track, with each agent grouped under its step and its tokens where the agent reports them, and the result, which reads like a reply and has a copy button. While a running workflow is live in this view, two minutes without an update shows as "no update for 2 min" unless the row needs attention, which takes precedence. When the run finishes the pin goes and the card lands where the run started, with the outcome. A Grok finish missed while nobody was watching is reconciled from the CLI's saved workflow state, and reopening older turns keeps the card where the run happened. How each agent's workflows and subagents differ: [docs/subagents-and-workflows.md](docs/subagents-and-workflows.md).

</details>

<details>
<summary><strong>Session history</strong> — see which chats need you; resume, rename, search & clear</summary>

**History** lists this project's chats from the last 30 days, newest first. Search follows the same rules as the list. You can still open older chats and hidden runs by link. Open History from the clock icon at the desk or from the header's **⋯** on a touch screen in a narrow window, where it opens as a page. Click a row to resume with its transcript intact. The row actions let you rename it or, where supported, delete it. Older chats load as you scroll. **Clear all history** deletes this project's chats for supported agents, including chats older than 30 days, and keeps open conversations and hidden automated runs. Muse history stays intact.

Sessions run in **parallel**: start a new one from the header while another is mid-turn and switch between them from this list — the one you leave keeps working in the background, and switching back is instant, with no reload.

In **Recent**, **Projects** and **History**, look beside the project name or at the end of the row.

| What you see | What it means |
|---|---|
| **Needs you** | A permission, question or plan is waiting for your answer. |
| **Failed** | The agent hit an error you haven't seen. |
| Ring beside the time | The agent is working. The ring stays still with reduced motion. |
| **Done** | A result is ready that you haven't seen. |
| Pencil and **Draft** | You left unsent text in this view on this device. In VS Code, only **History** shows it. |
| Time alone | No update is waiting. |

**Done** and **Failed** survive a restart and clear when you open the chat. Each view keeps its own drafts.

**Desk alerts** tell you when a turn finishes, fails or waits for you while you are not looking at it: a toast in VS Code when its window is in the background or no open chat shows that conversation, or a system notification on Windows and macOS when the standalone app's window is in the background. Click one to open that conversation.

<img src="docs/screenshots/session_history.webp" width="280" alt="History showing Needs you, a working ring, Failed, Done and Draft alongside the agent for each chat">

</details>

<details>
<summary><strong>Split view</strong> — several conversations on screen at once</summary>

**In VS Code and its forks**, open a conversation in an editor tab beside your files: **Open to the side** in a Projects row's menu, Ctrl/Cmd-click the row, or middle-click it. Each tab is a full chat with its own draft; drag tabs into editor groups to see two or more side by side. A plain click opens a conversation in the chat you used last, and when that is a tab, brings forward the tab already showing the conversation if there is one, and opens a new tab rather than reuse one holding the unsent draft of a new conversation; `grok.openConversationIn` makes that always the sidebar, or always a tab. In Projects, the conversation in that chat has the stronger highlight, and conversations open in other chats a lighter one. While tabs are open, a reply that finishes in a conversation that no chat here is showing and no connected phone or browser has open shows **Done**. Tabs come back after a window reload. Closing one doesn't stop its agent, but it does stop [other agents that this chat started as subagents](docs/guides/run-another-agent.md).

**In the standalone app**, open a chat beside the others the same ways. Every open chat shares the window: chats fill columns from left to right, up to three rows per column, each with its own Files panel. Drag the lines between columns, between stacked chats, and between a chat and its Files to resize them. Double-click a line between columns to reset the column widths, a line between stacked chats to reset that column's heights, or the line beside Files to set Files to 280 px, or less where the chat is narrow. The layout comes back with the window's chats after a restart.

**In a browser on a computer**, connected to your desk or cloud machine, open a conversation beside the page's own chat the same ways, in a window at least 900 px wide with a mouse or trackpad. Chats wrap into rows when the columns run out of room, and each keeps its own draft, queue and Files panel. A plain click opens a conversation in the chat you used last, or focuses it where it is already open, and reloading the tab brings the chats back. In a narrower window or on a touch screen the page is a single chat again, and the other conversations keep running.

![Two Grok Build conversations side by side in VS Code editor tabs, with the Projects rail](docs/screenshots/split_view.webp)

</details>

<details>
<summary><strong>Fork conversation</strong> — branch a thread without touching the original</summary>

The conversation's ⋯ menu → *Continue in a new chat* opens a new session named `(Fork) <the original's name>` with the earlier conversation as context. **Use this workspace** keeps the current checkout. On the desk, in Coding mode with Worktrees enabled, **Continue in a new worktree** opens the conversation in an isolated checkout and lets you choose whether to move the project folder's uncommitted changes with it. A conversation already in a worktree continues in that worktree with **Use this workspace**.

On **Claude Code**, **Codex**, **Muse Code**, **Antigravity** and **DeepSeek** you can also branch from a point. The latest reply and last prompt keep their action rows visible. For earlier messages, hover, tap on a touch screen, or use Tab to reveal the actions. Choose the branch icon beside Copy to continue from a reply in a new chat, or the pencil on a prompt to edit it in a new chat with its text in the message box. The new chat receives the turns before that prompt. Confirm either action before the new chat opens. On the first prompt, the pencil opens a fresh chat on the same agent and model, with the prompt in the message box. Reply actions work once the running turn has finished. Grok keeps its own **Rewind** and **Edit**. Mistral Vibe branches from a reply and uses Rewind and Edit in the current conversation. On Muse Code these need a Muse Code CLI that offers forking. Antigravity and DeepSeek carry the turns before the selected point as text with your first message, up to 64,000 characters, and a notice says so. Your prompts and the agent's replies come first. The shell commands fill the room that is left, newest first, with their exit code or how they ended and the last 2,000 characters of their output. Commands a subagent ran and other tool output stay behind. Images are represented by placeholders. DeepSeek keeps the selected harness and model. On a phone or browser, the controls are available when the connected host offers them.

</details>

<details>
<summary><strong>Rewind</strong> — roll the conversation (and files) back to an earlier point</summary>

Choose **Rewind** on an earlier prompt you sent to remove that message and everything after it. The confirmation says how many later turns will be removed. Choose **Keep files** to leave the files on disk intact, or **Undo files** to roll back Grok's file changes from that point (files it created may remain on disk). **Keep files** is focused by default. **Edit** on the latest prompt offers the same choices before removing its reply. Both buttons return the prompt's text to the composer. **AFK Pilot: Rewind Conversation** picks the point from a list and also undoes Grok's file changes, asking first when there are any. On an up-to-date host, both chat actions work from a phone or browser even when the replay window omits earlier turns. Older hosts offer the original file-undo confirmation and may refuse the action when they cannot match the displayed prompt to a restore point. Mistral Vibe lists files it can restore in the confirmation. After its process restarts, conversation rewind still works and files stay as they are.

</details>

<details>
<summary><strong>Worktree session</strong> — isolate code edits in a git worktree</summary>

Turn on **Worktrees** in **Settings → General → Coding**. In a new chat for a Git project, choose **New worktree** under **Where**, above the message box. The chat then works in its own copy of the project on a new `afk/` branch, and your checkout stays untouched. In VS Code the copy opens in its own window, which you trust once. You can also start one from a phone when the standalone app or a cloud machine runs the agent.

[How to start one, bring the work back and remove it](docs/guides/worktrees.md).

The command **AFK Pilot: New Worktree Session** selects **New worktree** for you. Conversations in worktrees that Grok made itself, before AFK Pilot managed them, still open and keep their **Apply Worktree** and **Remove Worktree** actions on the computer.

</details>

<details>
<summary><strong>Routines</strong>: a prompt that runs on a schedule</summary>

In **Settings → Routines**, save a prompt with a project, a model and a cadence, such as every day at 09:00. Each run is a new chat that you can open and continue. Routines run while AFK Pilot is open on the computer, and a cloud machine wakes up for them. [How to set one up](docs/guides/routines.md).

</details>

<details>
<summary><strong>Product Engineering skills</strong>: teach every agent to review, test and ship</summary>

In Coding, add the skill packs in **Settings → General**: product research, shipping, app stack, agent setup and a text humanizer. Each connected agent gets them, and they update with the app. [What is in them and how to use them](docs/guides/product-engineering-skills.md).

</details>

<details>
<summary><strong>Tool calls</strong> — every read, edit & command inline; expand for full details</summary>

Every action appears as a category-iconed row, batched and summarized ("Explored 5 items", "Edited 2 files"). Calls the agent reports as failed use neutral colours, and the summary counts them. Open a group to see them with a warning triangle, then open one to read the reason the agent gave under an Error label. Edits show a `+N −M` change count and expand to an inline diff at the file's real line numbers; shell command rows and the running group header show the agent's purpose when it provides one, or the command itself, shortened in the middle to fit. Subagent tool rows keep compact labels. Tap a command row for the full command and captured output (up to 100,000 characters) in its **IN/OUT block**. Images returned by tools appear in a thumbnail strip under the step that produced them. Tap one to open it: in VS Code an image saved as a file opens in an editor tab; otherwise the chat viewer opens, with arrows to the other images in the strip. In Coding, each editing turn ends with a **Changed N files** card rolling up every path and its `+N −M`; tap a row for **one diff of that file from before the turn to how it is now** — so on an older turn it also includes later changes — and on a desk **open diff** puts that in its own editor tab. Where a diff cannot be taken honestly (a folder that is not a git repository, a repository busy with another command, a project you switched away from between sending and tapping) the row falls back to the tool call that made the edit; a turn from a conversation you have reloaded says so at the foot of the card instead, because the before-state is kept only while the session stays open. Large diffs focus the preview on changed lines and nearby context. **Show more** expands long inline diffs, and **View all** expands long tool output in the browser or opens a separate preview at the desk. Click the header to reveal the file list and, where available, the Open Changes button. **Expand diff card** controls whether the list starts open and updates existing cards. Both coding presets show the card by default. Knowledge work keeps it hidden. Summary starts with the list collapsed and Everything starts with it expanded. Turn off **Show changed files** in General Settings to hide the card. Each phone or browser keeps its own choices. To audit an Auto-accept run, pre-expand everything with `grok.expandCommandOutputs`, or **AFK Pilot: Expand All Tool Details** from the Command Palette.

On Grok Build, Codex and Muse Code, open the command step while it runs to watch its recent output update in the OUT box. This works at the desk and on a linked phone or browser, including commands that keep printing after the reply ends. Scroll within OUT to read earlier lines. A web link in OUT opens when you click or tap it; right-click or long-press it to copy only the link. When the command ends, its captured result replaces the live text.

When Claude Code, Grok, Codex or Muse leaves a shell command running, its conversation step says **Running in background · live below**. Open the background work strip above the composer for names, elapsed times and Stop where supported. Grok offers Stop when AFK Pilot can identify the command's running terminal. A Codex command you stopped reads as failed with exit -1 when the conversation reloads from disk. Select a command name to jump to its step. The step shows the final outcome, duration and any exit code the agent reports. An agent's follow-up appears live in the chat with the working indicator and a timestamp when the reply ends.

</details>

<details>
<summary><strong>File chips</strong> — your editor and selection as <code>@file</code> context</summary>

The active editor rides along automatically; add more by **typing `@` in the composer** (a workspace file picker opens — arrow keys + Enter, fuzzy-matched), dragging from the Explorer, right-click → **Add to AFK Pilot chat** (one file or a whole selection), **Alt+G**, or the **+** button. Whole-file chips send as path references in a context envelope, so content stays current and history stays small. **Shift-drag from outside the editor** embeds the file inline instead; dragging out of VS Code's own Explorer needs Shift held mid-drag (press it after the drag starts — Shift+click there selects a range) just to reach the panel at all, so those always attach as chips.

<img src="docs/screenshots/file_chips.webp" width="600" alt="The message box with an image, a file and a selected range attached, and the active editor’s chip below">

</details>

<details>
<summary><strong>Paste or attach images</strong> — Grok sees the pixels, not just a path</summary>

**Ctrl+V a screenshot**, drag-drop an image, or attach one with the **+** picker (png/jpg/gif/webp, up to 20 MiB) — it's sent as vision input, so you can ask *"what's wrong with this UI?"* about a dialog you just captured. Disk imports keep their file path so Grok can also act on the real file, and chips restore when you reopen the session. Pasting more than 32 KiB of text, such as a long log, adds a **Pasted text.txt** attachment, up to 1 MiB. Recognized keys are masked in the attachment and shown as masks in the message box so you can choose where to save them.

</details>

<details>
<summary><strong>Image & video generation</strong> — <code>/imagine</code> renders right in the chat</summary>

Type `/imagine <prompt>` (or `/imagine-video <prompt>`) and the result renders **inline** as an image preview or a video with playback controls. Hover for **Copy path** and **Open in VS Code** in the extension, or **Copy path** and **Show in folder** in the desktop app. On a linked phone or browser, images offer **Download** and generated videos are shown only on the desk. Editing a reference photo works too. Both are subscription-only Grok features, and both survive a session resume.

</details>

<details>
<summary><strong>Model picker</strong> — switch models or continue with another provider</summary>

Click the model chip in the composer once the models have loaded. Most model changes within a provider apply live. Pick another connected provider in an idle conversation and confirm to open a linked chat in the same worktree. The earlier chat becomes read-only. Your next message gives the new provider the earlier transcript and a short excerpt. Use **Continued from** and **Continued in** to move between the chats. Opening the earlier chat from history shows it read-only with a card that opens the new chat. Picking another provider in an empty chat switches it in place.

Open **More models** and type a model or agent name, such as **codex**. On a phone, tap **Find a model** to type. Enter picks the first match. Escape clears the filter, then closes the picker. Pin a favorite for a shortcut on the first page. Under **More models** it appears once, in **Pinned**, where you can unpin it.

</details>

<details>
<summary><strong>Reasoning effort</strong> — trade tokens for depth</summary>

Click the composer model chip to choose from the selected model's reasoning levels. Each model remembers its own level. The composer keeps showing the model and effort while a new chat opens. On reconnect, a linked phone or browser keeps the displayed effort while restoring the chat. During a reply, choose a supported level for the **next turn**, including a queued message. The choice saves immediately and leaves the current reply alone. If the agent cannot apply it to the next message, you’ll see a warning.

When the agent is idle, close the picker to apply your choice. Recent CLIs support live changes. Older ones may need a restart, with an optional *Summarize & Restart* that carries context forward.

</details>

<details>
<summary><strong>Providers, connectors & config files</strong>: connect agents, update their CLIs, and edit what they read</summary>

The host talks **ACP** (JSON-RPC over stdio), not a Grok-specific protocol, with packaged adapters for **OpenAI Codex** and **Claude Code**. **Muse Code** speaks Meta's own protocol instead, and reaches the same UI through a small adapter this extension ships. Connect agents in **Settings → Providers**; each signs in with its own account. Providers also offers to **update the Grok, Codex and Claude CLIs in place** when yours is older than the version this app is built against, installed the way you installed it (npm, Homebrew, or the vendor's own installer) and never switching you to a different one, and the conversations you had open reopen when it finishes. **Antigravity** and **DeepSeek** also connect with API keys from a phone or browser.

**Settings → Connectors** shows apps you connect here, grok.com connectors that follow your Grok account, and local Grok connectors declared in the workspace machine's config files. Connected apps are available in Grok, Codex, Claude, Antigravity, DeepSeek, Mistral Vibe and Muse Code 1.4.25 or later with workspace trust on, its default. You can connect from the desk or from a linked phone, including when the workspace runs on a cloud machine. Project-file servers stay off this page. You can edit account connectors at [grok.com/connectors](https://grok.com/connectors).

Settings → Providers → **Provider config files** opens the file each CLI actually reads — `~/.grok/config.toml`, `~/.codex/config.toml`, `~/.claude/settings.json` — and edits it in place, from a phone as readily as at the desk. Those three are the whole list: the credentials that live beside them are not reachable from here. A CLI reads its config once at startup, so the panel offers to **restart the conversation you have open** after you save, and states the limit rather than hiding it — other sessions already running keep the settings they started with.

</details>

<details>
<summary><strong>Math &amp; LaTeX rendering</strong> — equations render as math, not raw TeX</summary>

LaTeX in answers — inline `\(…\)`, display `\[…\]`, matrices, integrals, Greek — renders as real typeset math via [MathJax](https://www.mathjax.org), bundled so it works **offline**. Hover a display equation to copy its source or export it as PNG or SVG. (Bare `$…$` is deliberately not a delimiter — it would mangle "it costs $5".)

<img src="docs/screenshots/latex.webp" width="600" alt="An answer with two formulas for forecast error, rendered as typeset math">

</details>

<details>
<summary><strong>Mermaid diagrams</strong> — flowcharts and sequence diagrams render as diagrams</summary>

A ` ```mermaid ` block renders as a real diagram via [Mermaid](https://mermaid.js.org) — bundled, offline, themed to your light/dark mode. Hover to copy the source or export it as PNG or SVG; while it's still streaming, or if it's malformed, the readable source is shown instead.

<img src="docs/screenshots/mermaid.webp" width="600" alt="A sequence diagram of a shop checkout, drawn in the chat">

</details>

---

## Configuration

AFK Pilot follows VS Code's display language: Simplified Chinese when VS Code runs in Simplified Chinese, English in every other language, Traditional Chinese included. In Chinese you get the command names, the setting descriptions, the projects rail, the Settings page and the chat's own controls: the model picker, modes, message box, menus, history, rewind, find, context usage, plan and question cards, tips and the panels that install and connect an agent. Agent replies and the answers they offer, errors the agent reports, status lines, approval cards, tool rows and diffs stay as they are, and so do the names of providers, models and Muse Code's own modes. AFK Pilot anywhere else stays in English: this is for VS Code and the editors based on it.

<details>
<summary><strong>All <code>grok.*</code> settings</strong> (VS Code Settings → search "grok")</summary>

| Setting | Default | Notes |
|---|---|---|
| `grok.cliPath` | `""` | Path to the `grok` binary. Empty = auto-discover (`~/.grok/bin/grok` → PATH). |
| `grok.codexCliPath` | `""` | Path to the `codex` program. Empty = PATH, then the one in the ChatGPT extension, then the copy AFK Pilot installed. |
| `grok.claudeCliPath` | `""` | Path to the `claude` program. Empty = PATH, then the usual install folders. |
| `grok.museCliPath` | `""` | Path to the `muse` program. Empty = PATH, then the installer's folder. |
| `grok.vibeCliPath` | `""` | Path to `vibe-acp`. Empty = PATH, then the uv tool folder, then the copy AFK Pilot installed. |
| `grok.homeDirectory` | `""` | VS Code only: set an absolute Grok account folder in Workspace settings for each repo, reload, then sign in from AFK Pilot. |
| `grok.deepseekPath` | `""` | A DeepSeek install directory (`node/` and `runtime/`) to use instead of the copy this app installs. PATH is not searched. Restart DeepSeek conversations after changing it. |
| `grok.museTrustWorkspaces` | `true` | Muse Code loads the project's instructions, skills and hooks, and can use your connectors. Applies when a Muse chat starts or reopens. |
| `grok.museShellSandbox` | `true` | Use Muse Code's shell sandbox in Prompt unmatched, on macOS and Linux desktops. |
| `grok.museSandboxNetwork` | `"proxy-only"` | Network access inside that sandbox: `proxy-only`, `restricted` or `enabled`. |
| `grok.terminalShell` | `"auto"` | The shell for the agent's commands. `auto` is PowerShell on Windows and your `$SHELL` on macOS and Linux. `cmd` uses cmd.exe or `/bin/sh`. |
| `grok.askToAddProjects` | `true` | The first time you send in a conversation whose folder is not one of your projects, offer to add it to Projects. Another conversation in that folder asks again; "Never for this folder" stops it for that folder. |
| `grok.openConversationIn` | `"lastUsed"` | Where a plain click on a conversation in Projects opens it: `lastUsed`, the chat you used most recently; `sidebar`, always the sidebar chat; `editor`, its tab if one is open, else the last-used chat tab, else a new tab beside the active editor group. A tab holding the unsent draft of a conversation not saved yet is never reused; a new tab opens instead. In the standalone app, `sidebar` means the main chat, and a conversation already open in a chat is brought forward whatever this says. |
| `grok.defaultModel` | `""` | Model ID for new sessions. Empty = CLI default. |
| `grok.defaultEffort` | `""` | Reasoning effort forwarded as `--reasoning-effort` (`none` / `minimal` / `low` / `medium` / `high` / `xhigh`). Empty = CLI default. Applies live on recent CLIs; older CLIs (and resetting to the model default) restart the session. |
| `grok.defaultMode` | `""` | Mode for new chats with an agent you have not picked a mode for yet. Each agent starts its new chats in the mode last picked for it, including Codex's Ask for approval and Antigravity's Auto and Accept edits (Plan is never kept); this setting follows your last Agent / Claude Auto / Auto accept switch. When empty, Windows and cloud Muse chats start in Auto-review when offered. Muse otherwise uses Allow all on a new install and Prompt unmatched on an existing install. Antigravity uses the mode picked for Antigravity, or starts in Auto where offered and its Default (Agent mode) otherwise. Grok defaults to Auto accept on new installs and Agent on existing installs. Claude and Antigravity use Bypass permissions only when picked for that agent. Claude uses Auto and Codex uses Agent in both cases. Muse's On request is not offered on Windows or cloud machines. |
| `grok.includeActiveFileByDefault` | `true` | Auto-add the active editor as a context chip. Sends the file path and any selected lines. Protected environment files contribute only the path. Click the chip to toggle it off. That choice is remembered across file switches and restarts. |
| `grok.mentionIndexLimit` | `5000` | How many workspace files the composer's **@** autocomplete indexes. Raise it (no upper limit) if files are missing from the `@` list in a large repo; applies on the next `@`. Files you have open as tabs are always mentionable regardless of this cap. |
| `grok.acp.promptIdleTimeoutMs` | `1800000` | Silence before a live turn is treated as hung (`ACP request timed out: session/prompt`). Any ACP traffic resets the idle clock. `0` disables. Applies to new sessions. |
| `grok.acp.promptAbsoluteTimeoutMs` | `86400000` | Hard wall-clock cap for one turn, even while it is still streaming. `0` disables. Applies to new sessions. |
| `grok.acp.requestTimeoutMs` | `120000` | Timeout for ACP methods other than `session/prompt` (`initialize`, `session/new`, …). |
| `grok.useCtrlEnterToSend` | `false` | When true, Enter inserts a newline and Ctrl/Cmd+Enter sends. |
| `grok.showThinking` | `false` | Show reasoning traces in Coding and Coding with worktrees. Knowledge work always hides traces. Off keeps a working indicator on screen while the agent reasons. Also toggleable live from Coding's General Settings. |
| `grok.expandCommandOutputs` | `false` | Expand tool details by default — each shell command's IN/OUT block and each edit's inline diff (useful for auditing Auto-accept sessions). With this setting on, groups containing command or edit details open too; read/explore-only groups stay collapsed, and a lone command outside a group opens its details. Edit rows always show a `+N −M` change count, even when their diff is closed. Toggle live from Settings → **Expand tool details**. (Setting key kept for compatibility.) |
| `grok.showTurnDiffSummary` | `true` | Show the changed-files summary at the end of each coding turn. Turn it off in General Settings to hide the card. Phones and browsers keep their own choice. |
| `grok.expandDiffCard` | `false` | Open each coding turn's Changed-files card by default. Click a header to toggle that card; changing this preference updates all existing cards. Independent of Expand tool details and Expand/Collapse All. Host-backed on desktop and IDEs; stored per device on a phone or browser. |
| `grok.showTurnDuration` | `false` | Show how long each reply took. Time spent waiting for you is left out. |
| `grok.promptNav` | `true` | Show a button above the message box that jumps back to your previous prompt. A phone or browser keeps its own choice. |
| `grok.steerByDefault` | `true` | Send messages straight into the running turn when the agent can steer. Turn this off to queue them until the turn ends. You can steer a queued message with its **Steer** button. Changes in **Settings → General → Steer by default** take effect on the desk and supported linked browsers. An explicit off setting is kept. |
| `grok.soundNotifications` | `false` | Play a short tone when Grok finishes a turn or errors — a rising chime for done, a lower tone for errors — but **only when the Grok panel isn't focused**, so it notifies you when you've stepped away. Toggle live from Settings → **Sound notifications**. |
| `grok.deskAlerts` | `true` | Show alerts for finished turns, failed turns, and requests for input while you’re away from the conversation. Open the conversation from the alert. In VS Code, short, plain shell commands can also offer **Approve once**. Toggle from Settings → Notifications → **Desk alerts**. |
| `grok.processingSound` | `false` | Play a quiet pulse while a turn is working: first after seven seconds, then every eight seconds. Toggle live from Settings → Notifications → **Still-processing sound**. |
| `grok.inputNeededSound` | `false` | Play a distinct chime when a conversation starts waiting for a permission, question, or plan approval, only while the panel is unfocused or hidden. Restored pending requests stay silent. Independent of the other sound switches; toggle live from Settings → Notifications → **Sound when input is needed**. |
| `grok.thumbsFeedback` | `false` | Show thumbs on a finished Grok turn so you can send a rating to SpaceXAI. Off by default. On, thumbs appear only when this Grok session supports feedback — never on Codex, Claude or Muse. Toggle from Settings → General → **Thumbs feedback to SpaceXAI**. |
| `grok.autoCompactEnabled` | `false` | Ask supported agents to compact at a token limit. Takes effect when an agent process starts, so a running conversation keeps its setting. |
| `grok.autoCompactAt` | `300000` | The token limit to compact at when enabled (200K, 300K, 400K, 500K or 750K). |
| `grok.telemetry.enabled` | `true` | Send anonymous, privacy-first usage telemetry (see [Privacy](#privacy)). Also honors VS Code's global `telemetry.telemetryLevel`. |
| `grok.remote.keepAwake` | `true` | Keep the computer awake while it is linked, an agent is working, or its background work still runs. The display can still sleep, and closing a laptop's lid can still suspend it. |
| `grok.readRepliesAloud` | `false` | Read finished replies aloud. Code blocks are skipped. |
| `grok.summarizeRepliesAloud` | `true` | Read a shorter version of each reply. It costs an extra xAI call. Works only while replies are read aloud. |
| `grok.chatFontScale` | `100` | Zoom for the chat panel only, as a percent (`150`, `200`, …). Scales the whole chat UI without rescaling the rest of VS Code (unlike `Ctrl/Cmd+Shift+=`). Applies live; supports User (global) and Workspace (local) scope. |
| `grok.voiceBackend` | `"auto"` | Prefer Muse for Muse Code, OpenAI for Codex, Google for Antigravity, and xAI for other agents. The fallback order is xAI, OpenAI, Google, then Muse. An explicit `xai`, `openai`, `google`, or `muse` choice requires that backend. |
| `grok.voiceOpenAiApiKey` | `""` | OpenAI API-platform key override; empty uses `OPENAI_API_KEY`. Codex / ChatGPT sign-in does not include transcription API access. |
| `grok.voiceOpenAiModel` | `"gpt-live-transcribe"` | OpenAI Realtime transcription model. |
| `grok.voiceGoogleApiKey` | `""` | Gemini API key for Google dictation. Empty uses the Gemini API key saved for Antigravity, then `GEMINI_API_KEY` / `GOOGLE_API_KEY`. A Google sign-in does not include transcription API access. |
| `grok.voiceApiKey` | `""` | Optional xAI key override. Empty = `GROK_VOICE_API_KEY` / `XAI_API_KEY` from `.env` or the host environment, then your cached `grok login` token. See [docs/voice-setup.md](docs/voice-setup.md). |
| `grok.ffmpegPath` | `""` | Path to `ffmpeg` for microphone recording. Empty = use `ffmpeg` from `PATH`, then the usual Homebrew and MacPorts folders on macOS, or system, Snap and Flatpak folders on Linux. |
| `grok.voiceInputDevice` | `""` | Microphone device override. Empty = system default (Windows auto-detects the first DirectShow audio device). |
| `grok.voiceSendPhrase` | `"grok send"` | Spoken phrase that auto-submits when it ends a transcription. Empty = disable hands-free sending. |
| `grok.voiceKeyterms` | `[]` | Project vocabulary hints for xAI, OpenAI, and Google streaming recognition. Up to 100 terms of 50 characters, including the send phrase and `Grok`. |
| `grok.voiceLanguage` | `""` | Optional language code (for example `en`, `fr`, `de`, or `ja`). Controls xAI text formatting and supplies an OpenAI and Google transcription language hint. |
| `grok.voiceStreaming` | `true` | Stream live on the desk with xAI, OpenAI, or Google. Set `false` for one-shot transcription on the desk. Muse always transcribes after Stop. |

</details>

---

## Commands & keybindings

<details>
<summary><strong>VS Code commands & keys</strong> (Ctrl/Cmd+Shift+P → "AFK Pilot")</summary>

VS Code commands (not Grok slash commands):

| Command | What it does |
|---|---|
| `AFK Pilot: Open` | Open the AFK Pilot sidebar |
| `AFK Pilot: New Session` | Start a fresh session |
| `AFK Pilot: New Worktree Session` | Select **New worktree** for a new chat in a Git project |
| `AFK Pilot: Settings` | Open AFK Pilot's settings |
| `AFK Pilot: Find in Conversation` | Search the open conversation |
| `AFK Pilot: Rewind Conversation` | Pick an earlier prompt and go back to it, in Grok Build |
| `AFK Pilot: Link this device` / `Unlink this device` | Connect this computer to your phone and browser, or stop it |
| `AFK Pilot: Continue on Phone` | Show the code that opens this conversation on your phone |
| `AFK Pilot: Compact Conversation` | Show how to compact the current session, for agents that support it (type `/compact` in the message box) |
| `AFK Pilot: Pick Model` | Open the model picker |
| `AFK Pilot: Toggle Plan / Agent Mode` | Open the model picker's Mode page (Agent / Plan / Auto accept) |
| `Add to AFK Pilot chat` | Add files to the composer (the Explorer selection, the active editor, or a file picker) |
| `Add Selection to AFK Pilot` | Attach the selected lines as a snippet chip in the composer |
| `AFK Pilot: Insert @-Mention` | Insert an `@`-mention for the active file into the composer |
| `AFK Pilot: Expand All Tool Details (This Session)` | Open every tool group, command IN/OUT box, and edit inline diff, and keep new ones open — this session only |
| `AFK Pilot: Collapse All Tool Details (This Session)` | Collapse them all, and keep new ones collapsed — this session only |
| `AFK Pilot: Rebuild Projects from recent activity` | Redo the one-time pass that added the folders you sent messages in during the last 30 days. Keeps every project you added, created or cloned, and every pin, colour, icon and archive |
| `AFK Pilot: Show Logs` | Open the AFK Pilot output channel (ACP messages, errors) |
| `AFK Pilot: Log Out` | Sign an agent's CLI out on this machine (`grok logout`, `codex logout`, `claude auth logout`; for Antigravity, the agy CLI's Google sign-in or its saved Gemini API key) — the way to switch accounts. **Settings → Providers → Disconnect** only turns an agent off here and leaves its CLI signed in |

| Key | Action |
|---|---|
| `Ctrl+;` / `Cmd+;` | Open the AFK Pilot sidebar |
| `Ctrl+F` / `Cmd+F` | Search the open conversation (when the sidebar chat is focused) |
| `Alt+G` | Insert `@`-mention for the active file (when the editor is focused) |

Grok's own **slash commands** (`/imagine`, `/compact`, …) autocomplete in the composer when you type `/`, sourced live from your installed CLI version. Reference snapshot: [docs/SLASH-COMMANDS.md](docs/SLASH-COMMANDS.md).

</details>

---

## How it works

The extension is intentionally **thin**: it speaks JSON-RPC to each agent's own program (`grok agent stdio` for Grok Build) and renders the results. The agent owns sessions, memory, MCP, models, and tool execution; the extension mediates file reads/writes, terminal requests, diff previews, the webview UI — and **Plan Mode**.

For Grok Build, Plan Mode is the one place the extension adds defense-in-depth: the CLI owns the plan review, and the extension's **gate** also blocks workspace writes and non-read-only commands while planning, because the CLI's own terminal path remains porous. Plan is disabled fail-closed when the CLI is older than the required version or its version cannot be verified.

Full diagram, message flow, module map, and design notes: **[docs/architecture.md](docs/architecture.md)**.

---

## Development

Building, testing and repo conventions live in **[docs/development.md](docs/development.md)**.

The rest of the documentation is indexed in **[docs/](docs/README.md)**.
Contributions are welcome.

---

## Known limits

- **Diff preview semantics.** The native editor reconstructs both full-file sides from Grok's replaced-region metadata and the current file on disk, then opens on the first changed line. If the file is unreadable, oversized, or has moved on so the region cannot be located, it safely falls back to the region-only diff. The write happens only after approval.

---

## Privacy

**Privacy by design** — no message content, code, or file paths leave your machine automatically. Automatic reports are anonymous, opt-out `session_start`, `remote_portal_opened`, `remote_handoff_shown`, `remote_link_started`, `remote_link_completed`, `remote_link_ended`, `remote_link_feedback`, `session_remote_started`, `activation_panel_opened`, `activation_agent_connected`, `activation_first_message_sent`, `app_purpose_changed`, `rail_interaction`, `chat_setup_shown`, `chat_setup_completed`, and `chat_setup_deferred` events (turn it off with `grok.telemetry.enabled: false` or VS Code's global `telemetry.telemetryLevel`). The session-start event carries an install id plus a low-cardinality settings snapshot, including mode / model / effort, host kind, UI preferences, whether voice input is available, which agents are connected, and `workspaceTurnInFlight` (whether another conversation in the same folder is mid-turn in this process) — **never** message content, code, paths, or free-text settings. The remote handoff events carry only the anonymous install id and `hostKind`, plus `source` (`topbar`, `rail`, `projects`, `settings`, or `palette`) on portal-open, handoff-shown and link-start events, `withHint` on portal-open, and `linked` on handoff-shown; link-completed has only install id and `hostKind`. The activation events mark the first panel open, agent connection, and message sent per install. Agent connection includes `provider`, and purpose changes include `appPurpose`. Link end includes `outcome`, `stage`, and `refusal` when applicable. Link feedback includes the fixed `reason` selected or `dismissed`. Remote-session-start adds `clientDevice`, `sessionOrigin`, and `provider`. No URL, device id, conversation id, title, project path, or working directory is reported. The full field list is in [docs/privacy.md](docs/privacy.md). Data leaves only through features you explicitly enable or invoke: Voice input sends audio to the selected xAI, OpenAI, Google or Muse backend for transcription; the optional **Read simplified summaries** switch in VS Code or AFK Pilot sends the cleaned spoken reply to SpaceXAI for a brief version; optional **Thumbs feedback to SpaceXAI** (off by default) sends a rating on a finished Grok turn; Remote Control relays the chat to your linked devices and, on desktop, the recent-project offer to a phone or browser opened from the device list. Each is disclosed separately from telemetry.

More: [docs/privacy.md](docs/privacy.md).

---

## License & attribution

Licensed under the **Functional Source License, Version 1.1, MIT Future License (FSL-1.1-MIT)** — see [LICENSE](LICENSE). In short: use, modify, and redistribute freely for any purpose **except** offering a competing commercial product or service. Versions up to and including 1.8.1 were published under MIT and remain MIT. If you redistribute it, compiled builds included, keep the copyright notices and include a copy of, or a link to, the license terms — if you're reusing this project, see [docs/attribution.md](docs/attribution.md) for how to credit it properly.

---

## Trademarks

Not affiliated with or endorsed by SpaceXAI (formerly xAI), Meta, Google, Anthropic, OpenAI, DeepSeek or Mistral AI. *Grok*, *Grok Build* and *xAI* are trademarks of xAI; *Muse Code* of Meta; *Antigravity* and *Gemini* of Google; *Claude* and *Claude Code* of Anthropic; *Codex* of OpenAI; *DeepSeek* of DeepSeek. This project uses those names only to describe what it is compatible with.
