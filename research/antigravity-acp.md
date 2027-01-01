# Antigravity over ACP

AFK uses Google's `agy acp` for Antigravity. `AgyBackend` uses stdio and advertises no host filesystem or terminal tools. The CLI owns those tools and its conversations. Chat sessions receive host-owned connectors and AFK's messaging server as ACP `mcpServers`. Version 1.5.8 identifies itself as `Antigravity ACP Server` in `agentInfo`. Capabilities come from the protocol.

## Installation and history

`ensureAgyCli` shares a cancellable install of up to three minutes. Desktop and phone can start one explicitly. A key setup or a connected chat can also start one at first use. `locateAgyCli` searches the vendor's install location before PATH. Installation verifies `agy --version`. After an AFK upgrade the startup queue allows 20 seconds for `agy update` on all platforms. Antigravity supports self-update while running, so chats can start during the update. `providerState.agyCli` carries version and status. `agyInstallProgress` retains its wire format, including byte-based frames that older hosts and the DeepSeek installer send.

New Google sessions use agy's default `antigravity-cli` profile. New key sessions use `agy acp --gemini-dir <agyGeminiHome(env)> --app-data-dir antigravity-acp`. Reopen uses the session's recorded profile, or looks for its database in the two folders. The legacy `agyProgram: "server"` value still selects `antigravity-acp` and `"cli"` selects the default profile. The selected sign-in method is independent of this choice.

On 2026-11-22, agy 1.5.8 listed and loaded a copy of an older conversation directly in `antigravity-acp` with both key auth and the older Google token file. Replay included the user turn, tool calls and reply. Databases, sidecars, credentials, brain files and the old meter directory stay in place. History listing merges paged ACP catalogs from both profiles with older sidecar entries and known metadata. Historical meter records stay out of AFK history. The CLI advertises load, resume, close, list and additional directories.

## Conversation forks

**Edit in a new chat** sends the turns before the prompt and puts that prompt in the new composer. **Go back to here in a new chat** includes the selected reply. **Continue in a new chat** includes the full visible conversation within the handoff budget. The new chat opens as `(Fork) <name>` in the original checkout, and the original remains in history.

agy has no native `session/fork`. AFK creates a blank chat in the parent's profile and sends earlier turns as text before the person's first message. The text adds the commands agy ran in the chat itself, in the room the turns leave. On agy 1.5.8 a live command arrives as a `tool_call` and its `tool_call_update`s, the completed one with `rawOutput {output, exit_code}`; a chat reopened through `session/load` replays it as a single completed `tool_call` with the same fields. The output starts with `Created At`, `Completed At` and `Command exited with code N` lines before `Command output:`, which the handoff drops (measured 2026-11-22). The host keeps the text through a restart until agy returns a successful prompt response or replays the handoff from its transcript. After a dispatched failure or cancellation, AFK reloads the chat before trying again. The host filters the marked replay chunk before counting user messages or forwarding the transcript. On agy 1.5.8, two separate text blocks replay as separate user chunks, and a second process can load a new, unprompted chat while its parent stays live.

- The handoff is limited to 64,000 characters. It favors the last user message, the last reply, the first user message and then the newest remaining turns. It keeps whole turns in conversation order and gives a count of omitted turns. Turns are chosen by their words; the kept turns then get their command lines, then their output, newest first, while room is left.
- The handoff carries user and reply text, with `[image]` for an image. Other tool output, a subagent's commands, thinking, attachments and the agent's working state stay with the original. The checkout contains the files as they are at the time of the fork. When forking a fork, only turns visible in that chat are eligible.
- A fork with no sends is an empty chat. agy adds it to its own history list after the first prompt.
- On reopen, a person's own message that starts with `[AFK Pilot: earlier conversation]` is hidden too.
- Outside AFK, agy history shows the full handoff in the first prompt.
- Recovery relies on the prompt response or a saved transcript. If agy accepts the first prompt, loses the response and never records the handoff in replay, AFK has no receipt for that delivery.

At host startup, `removeRetiredAgyInstall` removes recognized version directories under AFK's `agy-managed` storage. Configured paths, symlinks and junctions, ambiguous layouts and Gemini homes are excluded. The previous managed bundles occupied 105 to 274 MB. AFK no longer contributes the binary override setting.

## Authentication

Google uses explicit `authenticate oauth-personal` in the chat's profile. If the CLI starts an OAuth redirect or refuses the stored credential, AFK starts its visible sign-in flow for that profile when the host supports it. On a machine with no browser, 1.5.17 refuses `authenticate oauth-personal` with -32603 "No browser is available here" and points to `agy acp --login`, which, with no TTY, prints Google's link (redirect antigravity.google/oauth-callback) on stdout, reads one stdin line (the code that page shows, or its full address) without echoing it, and exits 0, or 1 with `invalid_grant` for a refused code. It honours `--gemini-dir` and `--app-data-dir`. Cloud hosts sign in that way. Phones on desk hosts can adopt stored credentials and see instructions when desktop sign-in is required. The CLI keeps its Google token in the OS credential store under service `gemini`, account `antigravity` (Windows Credential Manager shows the target `gemini:antigravity`), or in the profile's `antigravity-oauth-token` file when the store is unavailable, as on a Mac signed in over SSH (both measured on 1.5.8). The older server wrote `acp_token.json`. AFK reads the files, then the store's attributes for the default profile (`cmdkey /list` on Windows, `security` on macOS), never the secret. A presence check is a hint and successful authentication is the verification.

Cloud hosts show the link `agy acp --login` prints and write the pasted code once to its stdin. The code has no draft or retry storage and no frame echo. Desk Disconnect keeps sign-ins. Log Out clears the selected method through CLI `logout` or HostSecrets. Cloud Sign out clears both methods.

A Gemini API key is stored in HostSecrets and supplied to the chat's CLI as `GEMINI_API_KEY`. The ACP message names `gemini-api-key`. The measured CLI has no key flag and accepts the explicit method even when `settings.json` selects OAuth. AFK never writes either profile's settings. Key entry is write-only from the renderer. The host redacts the saved key from CLI diagnostics. **Commands agy launches inherit `GEMINI_API_KEY`.** Google dictation can also use the same HostSecrets key.

## Models, modes and commands

The picker follows the CLI's native model catalog and `thought_level` option. In the 1.5.8 key probe, agy exposed 21 variants across Gemini 4 Carbon, Hydrogen and Argon, Gemini 3.8, 3.7 and 3.6 Flash, and Gemini 3.1 Pro. Hydrogen also offered `xhigh`. The default was `gemini-3.1-pro-low`, and setting `gemini-4-argon-high` yielded a successful prompt. The key probe advertised `default`, `accept-edits` and `plan`. The picker exposes native modes by advertisement and Auto accept uses the CLI's default mode with eligible `allow_once` approvals. The CLI owns the steering queue, and AFK waits for the last steering response before releasing the next send.

On 2026-12-11, agy 1.5.29 on Windows offered `default`, `accept-edits`, `auto`, and `plan` with an existing Google sign-in. The compiled host selected `auto` (Auto mode in the picker) for a blank chat with no remembered mode. Selecting the API-key method with a synthetic key in an isolated profile offered `default`, `accept-edits`, and `plan`. That probe stopped at `session/new`, so it establishes the mode catalog without exercising inference or validating the key. Setting a key in the process environment alone still returned the Google catalog on this machine.

The 1.5.8 command list included `goal`, `compact`, `schedule`, `browser`, `plan`, `grill-me`, `teamwork`, `learn`, `boost`, `agy-customizations`, `antigravity-guide`, `run-workflow` and `swarm`. ACP treats `/usage` as prompt text.

## Steering and Stop

The host uses the preceding prompt's `end_turn` to place a correction while Antigravity is still working. Consecutive corrections follow the prompt RPC order. The preview names any queued submissions it covers so a reconnect can recognize them even if the earlier queue update was missed. A successful response settles its correction. A refusal returns the text once the preceding corrections have handed off or settled. A deferred refusal that outlives its session generation is kept as a draft for the original conversation if it still exists. Stop before the handoff returns the draft. Stop after the handoff leaves the correction in place and adds a note about delivery. **Use in composer** adds the text to the draft for the conversation showing the bubble. Attachments stay on that bubble and are available while the preview is live.

On 1.5.32 with Gemini 4 Neon, Stop could discard a correction after the preceding prompt had handed off. Output after that handoff was ambiguous too. A saved correction could exist before the first new output, and a chunk from the previous answer could arrive before the correction was saved. The host therefore treats a handoff as the place to show the correction. Reading the history in place can replay old updates onto the active connection even after a local timeout.

## Usage meter

`AgyUsageMeter` runs the default profile's `agy -p /usage` as a bounded subprocess, starting at the measured CLI version 1.5.8. The meter disables CLI self-update for this invocation. It reads the CLI's own Google sign-in and displays only for Google chats in that same profile. Key and older-profile chats omit quota windows. The measured output was four tab-separated percentage and UTC reset rows, for the Gemini and Claude/GPT weekly and five-hour windows. The CLI exited zero and created no conversation. Key usage is tracked in AI Studio and print mode exits 2 for that sign-in. Failed, empty or malformed output produces no quota windows. In-flight reads are shared and the normal usage cache is per session and memory-only. It does not read or hash credential files. AFK sign-in changes invalidate the cached readings.

Token counts come from two places in 1.5.15. Each model call sends a `usage_update` whose `used` is that call's prompt, and the context meter shows it. The prompt result carries ACP's top-level `usage`, which sums every call in the turn: a turn that read a file made calls at 8,872 and 8,972, and the result said input 11,010 plus cache read 6,738 (`research/agy-multicall-usage-probe.cjs`, 2026-11-24). That sum fills the usage rows (Input, Cache read, Output) and never the meter, so `normalizePromptResult` leaves out `_meta.totalTokens`.

## Skills in the slash menu

The CLI lists every skill it loads in `available_commands_update`, beside its
own commands: the project's `.agents/skills` up to the repository root,
`~/.agents/skills`, `~/.gemini/config/skills` and its app-data `skills`
(measured on 1.5.19, `research/agy-1519-probe.cjs`). A prompt that starts with
`/name` runs that skill; the CLI does it itself. So the menu is the CLI's list
and the prompt goes as typed.

Releases before 4.17.18 scanned folders of their own (the retired 1.5.2 server's
roots, among them a project `.gemini/skills` the CLI does not read) and rewrote a
picked skill into a request to load it with `lookup_skill`, a tool the CLI no
longer has. `restoreAgySkillShortcuts` turns that bracketed request back into
`/name` when one of those earlier turns is edited or forked.

### The working folder

In the 1.4.0 capture the harness sorted the project and skill roots together
and used the first as its command directory. The 1.5.2 server puts the project
in `workspaces` and supplies skills separately through `skills_paths`. AFK
still sets the harness's system-prompt append on
`session/new` and `session/load` (`agySessionParams`):

> The project folder for this session is `<cwd>`. It is your working directory:
> run every command with its working directory set to this folder, and create
> or edit files inside it unless the user names another location. The other
> workspace folders listed in your context hold skills only.

It is a prompt-level instruction. The transport tests assert that the adapter sends it.

### An approved edit is reported twice

The approved call (`Run create_file?`, with the diff) is followed by a second
call under a new id (`<sessionId>:N`, `Running edit_file`) that actually runs.
At the end of the turn the harness sweeps the first as `failed`, "Tool call was
approved but never executed." `AgyToolCallMerger` folds the executing call into
the approved card (matched by file, else the only waiting edit) and drops that
sweep for a card whose execution it saw. Commands update in place and need
nothing.

### Tool calls: the harness's field names, the renderer's

Since 1.5.19 every update carries the tool's `name` (`run_command`,
`read_file`, `edit_file`, `write_file`, `invoke_subagent`,
`mcp_<server>_<tool>`), and titles read "Run invoke_subagent", "File notes.txt"
or the command line; the name is read first. Reads, edits and writes name their
file `Path`, and a finished call reports a Windows path as `/C:/...` (locations,
the diff's path, the title), which the backend turns back into `C:/...` so an
opened diff finds its file.

Older servers and transcripts name a tool only in a call's title -- `Run edit_file?` awaiting
approval, `Running edit_file` as it runs and in replayed history -- and titles a
command with its command line. Its arguments use the harness's own names, which
the renderer (shared with the phone) does not read: a command row showed "Run"
with no command and no output, and a PowerShell line containing backticks and
quotes turned into a row like `Run ''"]([^`, because the renderer reads a path
out of a title. `AgyToolCallShapes` maps each call onto the fields every other
provider already sends, keeping the harness's own beside them:

| Tool (live shape) | Added |
|---|---|
| `run_command`: `CommandLine`/`Cwd` pending, `command_line`/`working_dir` running; output in `rawOutput.combinedOutput`/`formatted_output`, `exitCode`/`exit_code` | `command`, `cwd`, `rawOutput.output`, `exit_code`; title "Run command" |
| `view_file`: `absolute_path`, or `AbsolutePath` with `StartLine`/`EndLine` | `file_path`, `start_line`, `end_line` |
| `edit_file`/`replace_file_content`/`multi_replace_file_content`, `create_file`/`write_to_file`: `TargetFile` (pending), `file_path` (running) | `file_path` |
| `read_url_content`: `Url`, then `url` | `url` (renders as "Fetch", not the renderer's "Generate" for kind `fetch`) |
| `search_web`: `query` | `query` |
| `list_dir`/`grep_search`/`find_by_name`: `DirectoryPath`, `Query`+`SearchPath`, `Pattern`+`SearchDirectory` | `target_directory`, `pattern`, `path` |

Each call also gets the renderer's tool name (`tool`). Replayed history sends
`rawInput` as the JSON text the model wrote, which is parsed first. An approval
card keeps the harness's title (the command line is the useful thing there) and
gains the same fields. `list_dir`, `grep_search` and `find_by_name` are not
registered for a Google sign-in on 1.4.0 -- asked to call them, the model said
so and used the shell -- so their row is built from the field names the
server's own location helper reads (`tools.py`) and is not observed live.

### Subagents

`invoke_subagent` arrives as `Run invoke_subagent?` with `rawInput.Subagents:
[{Role, Prompt, TypeName, Model, Workspace}]`, needs approval, then completes at
once -- its `rawOutput` ("Invoke subagent", "Start subagent") is the model's own
summary of the call, like an edit's ("Update const a in app.js"), not a
result. After that the harness reports nothing about the child: no child session
id, no `_meta`, no progress, no completion. It suppresses the child's text
(only the root trajectory streams), and the child's tool calls arrive on the
parent session looking exactly like the parent's -- the same session id, the
same id formats (hex for commands, `call_N` for reads), the same kinds, the same
permission requests, no `_meta` (measured, waited and "background" launches
alike). Left as ordinary rows they landed between the parent's text chunks,
once splitting a markdown link in two.

So the child's work goes where every other provider's does: inside its card.
The launch carries `child_session_id: agy-subagent:<launch id>`, and every
call first seen after a launch, until the turn ends, is routed as that
child's stream (`BackendUpdate.childSessionId` -> `AcpClient` `childStream`,
the path Codex's child sessions take), to the newest card still open; its
later updates follow it. The parent's text stays whole. When the turn ends
(`AcpBackend.turnEnded`), every card it opened settles: done, or stopped for
a cancelled turn, with no result text -- the harness suppresses the child's
words and the parent's reply carries what it found. A replay settles a card
at the next user message and at the end of the load, so history renders the
same grouping. The server streams calls only inside a turn
(`receive_steps()` in `session/prompt`), so nothing can arrive for a card
between turns; a child still busy when its parent's turn ended would surface
in the next turn, indistinguishable from the parent's own calls. Measured
live: one launch, nine child calls (five commands, four reads) in its card,
the parent's text unbroken, the card done at the turn's end.

1.5.19 changed two things (`research/agy-1519-probe.cjs`). A launch's arguments
come flat on the call (`Role`, `Prompt`, `TypeName`, `Model`) rather than as a
`Subagents` list; both shapes are read. And a child's call ids now name the
child, `<child conversation id>:call_...`, while the parent's stay `call_...`.
Once such an id has arrived, a named child's calls go to the card it was first
given (the oldest open card no child holds yet) and every unnamed call is the
parent's, however long the turn runs; servers that send no named id keep the
window rule above.
