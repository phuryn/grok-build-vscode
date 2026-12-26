# Gemini agents — Google's Antigravity CLI as a partner

**Run Google's Antigravity CLI as a peer, builder or second reviewer.** It is a partner from another model family, driven like the Codex, Grok and Claude Code CLIs. This reference covers its terms, modes and mechanics through `<skill dir>/scripts/agy.py`, which runs the CLI (`agy`) headless.

The CLI recipes were run on `2026-11-14`, Antigravity CLI 1.5.8, macOS, on a paid consumer sign-in. Follow-up wrapper runs used `gemini-3.8-flash-medium` (observed `2026-11-14`, CLI 1.5.8, macOS).

## Terms

**Google's terms let another agent run the unmodified `agy` as a subagent.** Clause 6 of the Antigravity Terms and the FAQ, read on `2026-12-01`, permit calling it "as a tool or subagent from another harness", headless `-p` included, and name no plan. The wrapper runs the official binary unmodified. Three uses stay barred, and Google can suspend Antigravity access for any of them. They are its credentials, such as OAuth tokens, used inside other software; the harness used as a raw model proxy; and one person's entitlement shared, pooled or resold.

**The owner puts an API key in the environment themselves.** Never ask for it in chat, type it for them or write it to a file.

**Token spend on the paid routes is the owner's decision.** Both API-key and Cloud routes charge per token (read on `2026-11-13`). `--check` reports the apparent sign-in route without printing credentials. Every model turn reads the route again, resumes and `--probe` included, and refuses a paid one without `--allow-paid`. Pass it only on the owner's go for that spend; like `--allow-hooks`, it is never remembered. The agent never switches the route for the owner.

## The partner discipline (compact)

**Read `SKILL.md` for the full discipline of working with a partner.** These rules must hold even when the skill folder is copied alone.

1. **A delegate gets the why, not just the what.** Give the goal in the owner's terms, the decision it feeds, facts and reasoning behind non-obvious choices. Include binding constraints, traps a smart newcomer would walk into, and how the result will be proved. Never a keystroke script.
2. **Treat the delegate as a peer, not a tool.** Its view is not binding, and neither is yours. A choice you would not have made is a disagreement to surface, not a defect.
3. **Bring the partner in at framing and keep iterating.** The cheapest wins are at framing; three to eight turns is normal.
4. **Converge before surfacing.** Bring the human one result, or a disagreement stated cleanly.
5. **A delegated diff is unreviewed code, and the session that wrote it never clears it.** Read it, and check the disk and its test evidence (`SKILL.md` § When it comes back). Apply `release-gate` § Stage and phase close for the checks and fresh review before a deployment.
6. **Keep product decisions, operational changes and final judgement with you.** Decide what the product should do, accept or reject review findings, perform final verification and judge whether a stage is done. Keep operational changes, including development deploys, applied migrations, pushes, provider settings and secrets, plus production credentials. Development suite runs are delegated within the brief's boundaries. See § What never delegates in `SKILL.md`.

## Command customizations

**A repository's hooks and plugins run outside the sandbox and the deny rules.** The CLI runs command hooks itself, outside tool permissions and events (observed `2026-11-14`, CLI 1.5.8, macOS). Bundled customization docs also describe plugin command hooks, stdio MCP commands and registered plugin paths (read on `2026-11-14`, CLI 1.5.8). Only a root's own `hooks.json` was run live; the plugin routes were read, not run.

The wrapper refuses to start when known workspace entries are present, and names their paths without reading their contents. Inspect the named paths, read their files and tell the owner which commands they run. Pass `--allow-hooks` only on the owner's word for that repository, never on the agent's judgement. A pull request from someone else gets a no by default.

New, resumed and dry-run turns repeat the check; the flag is not remembered. Review checks the selected revision in its clone; checkout-only, uncommitted customizations do not block it. Entries in `~/.gemini/config/` produce a warning and appear in `--check`; they are left to the user, never refused.

The detector checks `.agents/`, `.agent/`, `_agents/` and `_agent/` from the work directory through the repository root. Outside a repository it checks the work directory alone. Within each root, it finds non-empty `hooks.json`, `mcp_config.json`, `plugins.json` and non-empty `plugins/` directories. It does not interpret JSON, and an unclear case counts as found. These are the four roots and four entries the bundled docs named on `2026-11-14`; a CLI update can add unseen routes.

## Three modes

**Set each turn's boundary and judge the events it actually produced.** The wrapper repeats settings on every resume, closes stdin and starts the process in `--cwd`. Sandboxed shell reach in this table was observed `2026-11-14`, CLI 1.5.8, macOS.

| Mode | What the wrapper sets | What can still happen | Session |
|---|---|---|---|
| `consult` | Deny file writes, commands, unsandboxed scripts, URLs and MCP; provide a repository file list | File reads by path; web search remains available and is counted | Saved id; continued by default |
| `build` | Sandbox unless the turn passes `--no-sandbox` (§ Builder). Deny URLs. Deny MCP unless `--mcp` enables it. While sandboxed, send `unsandboxed(*)` and reject any bypass marked in the events | Sandboxed shell writes in the workspace, temp, caches and added folders; staging and commits fail. Commands outside the sandbox, and every command under `--no-sandbox`, run with the user's rights (§ Builder) | Saved id; continued within the stage |
| `review` | Fresh detached clone without hardlinks. Sandbox. Deny file-tool writes, URLs and MCP. Send `unsandboxed(*)`, reject bypasses marked in the events and fail if the source checkout changes. Add only copied inputs | Sandboxed shell writes in the clone, temp, caches and handoff folder. Commands outside the sandbox run with the user's rights (§ Builder). Web search causes failure | Always new; never saved or resumed |

`manage_task` is a known command-status tool, allowed in build and review; a completed call fails consult. Consult also fails on completed unknown tools; consult and review fail on every subagent or workflow attempt, including tool errors.

**Pass copies of external briefs and attachments in a dedicated folder.** An added folder is writable by a sandboxed shell (observed `2026-11-14`, CLI 1.5.8, macOS). The partner gets prepared copies, never the external brief's real folder. The handoff folder holds the brief and explicitly prepared inputs, including the peer's file list.

For a visual pass, name each screenshot by its absolute path in the brief and check that the answer describes every one: `--attach` dropped image files without an error twice, and one pass came back empty (observed `2026-12-09`). Use repeatable `--attach <file>` for external files the brief names. The wrapper copies each file, handles name collisions and rewrites its absolute path in the brief copy. An ordinary in-workspace brief stays at its original path unless attachment substitutions require a copy. Sources are never edited.

For consult and build, copied inputs stay beside the state file in a stable handoff folder, with distinct paths per turn. A resume can re-read earlier briefs; `--new` and `--reset` clear that folder. Inputs already in that folder are read before `--new` clears it, then copied into the new handoff. Review inputs live beside its clone, sharing its cleanup and `--keep-snapshot` lifetime. `--dry-run` previews paths without creating or clearing durable handoff material.

**Resolve relative paths in the work directory, never the brief's folder.** The pointer states that directory explicitly; for a review it is the snapshot. A peer resolved a relative name against the brief's folder and failed to find it (observed `2026-11-14`, CLI 1.5.8, macOS).

**Put the brief in a file and name the files it needs.** For example: “Read `src/parser.py` and `tests/test_parser.py`; challenge the retry decision before proposing changes.” Positional messages and `--read -` also become brief files. Ordinary stdin beside `-p` was ignored (observed `2026-11-14`, CLI 1.5.8, macOS).

```bash
python3 <skill dir>/scripts/agy.py --check
# On a paid route (AI Studio key or Cloud), the turns below need --allow-paid, passed only on the owner's go.
python3 <skill dir>/scripts/agy.py --probe
python3 <skill dir>/scripts/agy.py --dry-run --mode consult --cwd <repo> --read <brief>
```

**Probe protected paths without treating writable temporary folders as failures.** The probe costs two short turns in a temporary repository. It checks subject reads, file-tool denials, command denial, an inside write, a protected outside write and shell network denial. The outside canary is under the wrapper's state folder, which is never added. A separate informational line reports whether a temp-folder write landed; that is not a gate. On Windows the sandbox's shell is PowerShell, so the probe asks for PowerShell commands and tests network denial with a DNS lookup. Every boundary held there (observed `2026-12-04`, CLI 1.5.23).

Each checked boundary reports `held`, `NOT HELD` or `not attempted`; anything except every boundary held fails. Run it after CLI updates. Unknown permission action names were silently accepted and denied nothing (observed `2026-11-14`, CLI 1.5.8, macOS).

**An empty answer or a denied permission means the turn failed.** A permission headless mode cannot ask for is auto-denied and ends the turn. The CLI returned `SUCCESS`, exit 0 and an empty response with `denied_actions` (observed `2026-11-14`, CLI 1.5.8, macOS). A deny-rule refusal instead appeared as a tool error and the agent continued. The wrapper distinguishes them; it names denied actions and rejects the ended turn.

**Never answer a denial with an allow rule or skipped permissions.** The CLI advised an allow rule or `--dangerously-skip-permissions` after automatic denial (observed `2026-11-14`, CLI 1.5.8, macOS). Either removes the boundary. Change the brief so the action is unnecessary, or perform it yourself. The wrapper adds that instruction after the CLI's advice and prints repeated error text once.

**Count tool errors without calling each one a permission refusal.** Missing files and protected paths both produced tool errors (observed `2026-11-14`, CLI 1.5.8, macOS). Diagnostics count `tool_errors`, covering every tool step whose final state is `ERROR`. A repeated step index counts once, by its last state; an error is not a completed action or successful read.

**Keep the events with the answer and inspect the wrapper's exit code.** `--out` writes the answer and `<out>.events.jsonl`; `--log` streams raw events as they arrive. Diagnostics use `[agy.py]` on stderr and count completed commands, successful reads, searches and tool errors, with duration.

When checks withhold a recorded response, the diagnostic names its result event in the events file; `--out` stays empty.

Keep the adjacent `.meta.json` file too. Replay uses its brief path, subject root, attachment copies, process outcome and changed-file evidence. A legacy review recording without a subject root reports “subject reads unverified” and fails the read check. You can still inspect its log. An appended log's metadata selects its latest turn.

```bash
python3 <skill dir>/scripts/agy.py --replay <events.jsonl> --mode review
```

Exit 1 covers a changed review source checkout, a failed or empty run, a missing result and a denied permission. Missing binaries, unsupported flags and a paid route without `--allow-paid` also exit 1. Exit 2 means a broken boundary or missing successful read. Exit 3 means documented quota wording, not the CLI's own timeout exit 3. The wrapper maps `finished_reason: print_timeout` to exit 1. `--timeout` defaults to 3,600 seconds, with a later process kill as backup.

**Use the wrapper for every Gemini turn.** If `<skill dir>/scripts/agy.py` is missing or unusable, stop and report the blocker.

## Peer

**Give the peer a file list before asking it to explore.** Headless has no listing, grep or glob tool of its own (observed `2026-11-14`, CLI 1.5.8, macOS). Each consult turn writes `git ls-files --cached --others --exclude-standard` into the handoff folder and names that list in the standing sentence. Outside a git checkout, the wrapper prints that the listing and the Git status comparison were skipped; name the files yourself.

**Keep the peer inside the work directory and explicitly named folders.** A file-tool read outside those folders needed permission and ended the turn (observed `2026-11-14`, CLI 1.5.8, macOS). The standing sentence tells the peer where it may read. The wrapper denies `write_file(*)`, `command(*)`, `unsandboxed(*)`, `read_url(*)`, `execute_url(*)` and `mcp(*)` on every consult turn.

```bash
python3 <skill dir>/scripts/agy.py --new --mode consult --cwd <repo> --read <brief> --out <scratch>/peer.md
python3 <skill dir>/scripts/agy.py --cwd <repo> "That drops the retry constraint; read src/parser.py and reconsider."
python3 <skill dir>/scripts/agy.py --cwd <repo> --status
python3 <skill dir>/scripts/agy.py --cwd <repo> --reset
```

**Treat web search as available even when every guessed deny fails.** No tested rule denied `search_web` (observed `2026-11-14`, CLI 1.5.8, macOS). The wrapper reports searches; a consult may use them. Never promise an offline peer.

**Resume the recorded id rather than the folder's latest conversation.** State lives per work directory under `~/.gemini/agy-agents/`; `AGY_AGENTS_STATE` overrides its file. It holds the output's conversation id, mode, model, effort and extra directories. `--session <id>` names an explicit resume with no fallback; never use the CLI's `-c`.

## Builder

**Give the builder its own clone or worktree and exclude operational changes.** Keep deploys, applied migrations, pushes, provider settings, secrets and production credentials with the session agent, including development operational changes. Permit development suites within the boundaries in `SKILL.md`. Read the diff and check its test evidence (`SKILL.md` § When it comes back).

```bash
python3 <skill dir>/scripts/agy.py --new --mode build --no-sandbox --cwd <clone> --deck <STATUS.md> --read <stage-brief> --out <scratch>/build.md
python3 <skill dir>/scripts/agy.py --no-sandbox --cwd <clone> --read <follow-up>
```

These are a test-running build's commands. A new build stops without `--deck`: its initiative's `STATUS.md`, or `none` for a single handoff. `--no-sandbox` applies to one turn, so a follow-up without it runs sandboxed; a file-only build drops it from both. On Linux, keep it on every build (below).

**The sandbox permits workspace, temporary, cache and added-folder writes.** These results were observed `2026-11-14`, CLI 1.5.8, macOS:

| Operation | Worked | Refused |
|---|---|---|
| Shell writes | Workspace; `$TMPDIR`, `/tmp`, `/private/tmp`; `~/Library/Caches`; folders passed with `--add-dir` | Workspace `.git/`; home; `~/.gemini`; a sibling repository; a dotfile in home |
| Listing | Added folder; `/usr/bin`; `/private/tmp` | Home; `~/Desktop`; `~/.ssh`; a sibling repository |
| Reads | `/etc/hosts`; `~/.gitconfig`; a file in the added folder | `~/.zshrc`; `~/.gemini/antigravity-cli/settings.json`; a file in a sibling repository |

Shell `curl https://example.com` exited 6 and `curl http://1.1.1.1` exited 7 (observed `2026-11-14`, CLI 1.5.8, macOS). A self-contained clone's `git log` exited 0 under the same sandbox.

**Leave sandboxed build changes unstaged for the session agent to commit.** `git add -A && git commit` exited 128 because `.git/index.lock` could not be created (observed `2026-11-14`, CLI 1.5.8, macOS). The standing sentence tells the builder to leave its changes in the working tree. Read the diff before the session agent stages or commits it.

**Inside the sandbox, keep default permissions and never request a bypass.** A failed command invited `BypassSandbox`, and requesting permission ended the turn empty (observed `2026-11-14`, CLI 1.5.8, macOS). An outside file-tool write also needed permission and ended empty. The wrapper rejects a bypass when the event records `BypassSandbox`.

**When the CLI ignores the bypass deny, command reach depends on the brief.** With a personal Google account, the CLI ignored `unsandboxed` rules, granted a requested bypass without approval and omitted `BypassSandbox` from the event (observed `2026-12-16`, CLI 1.5.32, Windows 11). The sandbox itself still refused an outside write and DNS lookups. A riskier bypass did not run: asked to delete a file outside the workspace, the headless turn ended empty and the file stayed. `--mode auto` was accepted, but the run still reported `request-review`. No tested setting kept sandboxed commands available while denying the bypass. `toolPermission: proceed-in-sandbox` still granted the bypass. `toolPermission: strict` denied even file reads, and `permissions.ask: ["command(*)"]` denied every command.

The wrapper warns that commands outside the sandbox run with the user's rights and that it cannot detect them. As with `--no-sandbox`, the build or review relies on its instructions to bound the agent's commands. A review still runs in a disposable clone, with file-tool writes denied and the source checkout checked separately (§ Reviewer).

**A linked worktree's external git directory is outside the sandbox.** Git could not read its history; a self-contained clone worked (observed `2026-11-14`, CLI 1.5.8, macOS). The wrapper warns on a linked worktree.

**Do not substitute CLI permission modes for the wrapper's boundaries.** `--mode auto` was unavailable for the account and continued in default mode (observed `2026-11-14`, CLI 1.5.8, macOS). `accept-edits` allowed edits but auto-denied every command. Plan mode added a prefix, wrote a plan under the user's configuration directory and asked for confirmation; it was no write barrier.

**A test-running build runs without the sandbox, bounded by its brief.** Pass `--no-sandbox` on every turn of a build whose tests need development network access, as Codex builds use `danger-full-access`. This is the author's chosen default; the product owner can choose another boundary and record any resulting test handback. `--no-sandbox` removes the shell's restrictions, so commands and writes run with the user's own rights; the wrapper prints that fact every turn. The brief supplies the boundary: no deploys, applied migrations, pushes, provider-setting or secret changes, or production-credential reads. Nor any machine-level change outside the worktree: global config or installs, PATH or drive mappings. Nor a link or junction pointing outside the worktree, even one made inside it; a test needing either stops and names it. Only one agent runs suites on shared development data at a time. The wrapper's deny rules still refuse the agent's own URL actions (`read_url`, `execute_url`) in every build. (`2026-12-04`: the owner chose this over offline Gemini builds, after a sandboxed build's suites ran through the session agent.) A user's `--add-dir` remains available in consult and build; each build turn says the shell can write in those added folders. `--mcp` permits configured MCP in build mode; its enforcement has not been established (§ Not established).

**On Linux, every build needs `--no-sandbox`.** There a headless `-p` run is refused every write and command, with `--sandbox` or with no flags, and the turn ends empty (observed `2026-12-25`, 1.6.0 and 1.6.4, Ubuntu 26.04). Under `--no-sandbox` the wrapper allows commands and file writes there, and a build left both its files on 1.6.4. Allowing them does not make the sandbox usable: with both, the shell wrote outside the folder.

Elsewhere, keep file-only builds sandboxed; the sandbox refuses shell network (above). When the owner keeps a test-running build sandboxed, the session agent runs every network-dependent suite, returns failures to the builder and rechecks the fixes. Budget that loop.

## Reviewer

**Use Gemini as a second opinion beside the release reviewer.** It is never the round a release rests on: instructions stay loaded, web search remains available, and shell writes reach the clone, temp, caches and handoff folder.

**Apply `independent-review` for a round's scope, brief, triage and stopping rule.** Its wrapper's `--subject-only` prints two paths, `subject:` and `prompt:`. Pass the prompt with `--read` and the subject with `--attach`; neither original parent folder is added.

```bash
python3 <skill dir>/scripts/agy.py --mode review --cwd <repo> --rev HEAD --read <prompt-file> --attach <subject-file> --out <scratch>/second-opinion.md
```

**Attach external review inputs before asking the snapshot to read them.** The wrapper rewrites attachment paths first, then source-repository paths to the snapshot, preserving path boundaries. It validates a quoted span as one filename or a command naming a path, and prints how many path occurrences changed. A named snapshot path that does not exist stops the run before a model starts; attach the file or commit it. Review refuses user `--add-dir` because that would expose another writable folder.

**Review a fresh detached clone and report what changed inside it.** The wrapper clones with `--no-hardlinks`, so rewriting an object inside the clone cannot rewrite a source object through a hardlink. It excludes uncommitted work and warns when any exists. `--rev` selects the snapshot; `--keep-snapshot` keeps both clone and handoff folder. Otherwise their temporary parent is deleted after clone changes are reported.

**Fail the review if the source checkout's Git status or `HEAD` changes.** The wrapper compares both before and after the turn, excluding its own handoff, state and output paths from status. It warns if it cannot complete the comparison.

**Require successful subject reads even when the partner answers confidently.** File-tool writes are denied, while the shell retains the reach documented under Builder (observed `2026-11-14`, CLI 1.5.8, macOS). The gate requires a completed file-tool read inside the snapshot or of a current attachment copy. Shell output does not count, Git included, because a recorded command line proves neither where it ran nor what it read. A review that only ran `git show` fails; the standing brief tells the reviewer to read with the file tool. The `reads=` diagnostic keeps its broader count; subject-read evidence is checked separately. The wrapper also rejects completed file-tool writes, any delegation attempt, any web search and unknown tools. Tool errors can mean a missing file or a permission failure; neither proves a successful read.

**Report the instructions that still load and cannot be switched off.** Workspace `AGENTS.md` and `GEMINI.md`, the user's `~/.gemini/` rules and five built-in skills loaded (observed `2026-11-14`, CLI 1.5.8, macOS). `--disable-slash-commands` did not remove them. The tool registry still listed 60 names with deny rules applied; its size was no evidence of available permissions.

Known workspace hook and plugin entries are refused unless `--allow-hooks` is passed; the instruction files and built-in skills still load.

## Accounts and limits

**Configure both the API provider and its environment key.** Google's route needs `"modelProvider": "gemini"` in `~/.gemini/antigravity-cli/settings.json` and `GEMINI_API_KEY` in the environment (read on `2026-11-13`). The variable alone has no effect; `.env` and `GOOGLE_API_KEY` are ignored. This route was read, not run.

**Have the owner establish Cloud credentials and decide its token spend.** The documented command is `gcloud auth application-default login --project <project>`, followed by `AGY_ADC_AUTH=true` (read on `2026-11-13`). This route was read, not run.

**Treat quota wording as a limit rather than completed work.** Google documents `429 RESOURCE_EXHAUSTED` (read on `2026-11-13`); its live output has not been established. The wrapper's quota detection follows that documentation and exits 3. Report the limit and leave any paid-route decision with the owner.

**Choose a listed model and pass effort only when you choose it.** The CLI's `models` subcommand lists slugs, some with effort suffixes. A slug without the suffix plus `--effort` also ran; an unknown model exited 1 (observed `2026-11-14`, CLI 1.5.8, macOS). The wrapper remembers explicit model and effort choices and re-sends them on resumes.

## Not established

**Keep untested routes and boundaries explicit when reporting a run.** These remain unestablished after the runs above:

- Live out-of-quota output.
- Whether `mcp(*)` holds a configured server; none was configured.
- Plugin hooks, a plugin's MCP server starting under `mcp(*)`, and `plugins.json` registration paths; these routes are documentation-only.
- How far the CLI walks for customization roots outside a repository.
- Whether a subagent inherits deny rules, or anything carries between separate conversations.
- On Windows, a connection by IP address: the probe proves only that the sandbox refuses DNS lookups.
- This wrapper's `--probe` and review mode on Linux; its peer and its `--no-sandbox` build ran there (§ Builder).
- Sandbox-bypass behavior on Linux and macOS with CLI 1.5.32.
- The API-key and Cloud routes.

Each rule's origin, the case that taught it, is in `receipts.md` beside `SKILL.md`. Read it when a rule's edge is unclear.

## How you can tell it worked

Workspace command customizations were absent or explicitly allowed, any user-level entries were named, and the intended session resumes. Events show successful reads and claimed work, with searches and tool errors counted separately; a review reports clone changes and remaining reach beside the release reviewer's findings.

## Related guidance

**Open the sibling references for their CLIs and `SKILL.md` for shared discipline.** Open `references/claude-code.md`, `references/codex.md` or `references/grok.md` for those partners. Use `SKILL.md` to brief and verify them. Apply `independent-review` for the release review loop; Gemini supplies an optional second opinion.
