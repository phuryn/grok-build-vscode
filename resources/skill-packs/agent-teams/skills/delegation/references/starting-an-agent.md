# Starting an agent from any agent

**Read this before you start another agent's CLI, whichever agent you are.** It holds what every pair has in common. The selected CLI's own reference has its commands.

**Look for a tool that starts the agent before you use a command.** `SKILL.md` gives the order: your harness's own, then your platform's, then the CLI.

**All of this is about one-shot commands, where nobody can answer a permission request.** An app that drives the same agent over the Agent Client Protocol (ACP) receives those requests and answers them, so a tool refused here can work there. On Linux, Antigravity edited a file and ran a command over ACP once each request was allowed, and did neither unanswered. ACP needs a program that keeps the agent open and answers each `session/request_permission`; a shell tool alone can't do that. So an app uses ACP, and an agent uses the commands here.

Unless a line says otherwise, everything here was run on 2026-12-25 on Windows 11: Claude Code 2.1.357, Codex 0.177.3, Grok 1.0.116, Antigravity 1.6.4, Mistral Vibe 3.2.9, Muse 1.5.5 and DeepSeek Harness 0.2.1-rc.5. All seven worked there as parent and as child, each shown by a file the child left. Claude Code, Codex, Grok, Antigravity and Vibe were also run on Ubuntu 26.04, and Codex and Antigravity on macOS 15.6.

## What your own shell must reach

**Test your own shell before you blame the child.** The child needs the network and write access to its own config folder, and your sandbox can refuse both. Give it one small task first, and check the file it leaves.

| You are | What starting a child took |
|---|---|
| Claude Code (`auto`), Grok (`--always-approve`), Vibe (`--auto-approve`) | Nothing more. |
| Codex | `workspace-write` blocks the network and other agents' folders: Claude Code failed with `Connection refused` after four minutes. It worked with `network_access=true` and the child's config folder in `writable_roots` (`claude-troubleshooting.md` § Calling it from inside a sandbox). `danger-full-access` also worked, and on macOS a child that keeps its sign-in in the Keychain needs it: Antigravity asked for a sign-in without it. |
| Antigravity | `--settings '{"toolPermission":"always-proceed"}'` on Windows and macOS; on Linux, `command(*)` allowed and no `--sandbox`. Otherwise it refused the command, at exit 0 with an empty reply, or the child had no network and hung. |
| Muse | On Windows no shell command runs until its sandbox is set up (`muse sandbox windows check`). It worked with `--yolo`, which has no sandbox. |
| DeepSeek | `workspace-write` reaches the network but not other agents' config folders, so a child may not save its session. On Windows its sandboxed shell doesn't start in some folders, so run it with full access there (`deepseek.md`). |

**The owner widens your sandbox; you never work around it.** Name the setting the child needs and what it opens.

**On Linux, a process with extra capabilities breaks the Codex and Muse sandbox.** Some containers and remote shells add them. `bwrap` then stops with `Unexpected capabilities but not setuid`, and Codex answers without having read anything, at exit 0. `setpriv --ambient-caps=-all --inh-caps=-all <command>` fixed it.

**Over SSH to a Mac, a CLI can look signed out.** Antigravity did, because its sign-in is in the Keychain. Codex keeps its own in a file and worked.

**Start the child without the other vendors' API keys.** An inherited key replaced the subscription in Claude Code (`ANTHROPIC_API_KEY`), Vibe (`MISTRAL_API_KEY`) and Muse (`META_API_KEY`), so the run bills per token. Unset them for that one call, for example `env -u ANTHROPIC_API_KEY claude …`, unless the owner chose that route. The Claude wrappers here pass that key on and say so, in `--dry-run` too. Codex ignored `OPENAI_API_KEY`, Grok `XAI_API_KEY` and Antigravity `GEMINI_API_KEY` while signed in.

## The call

**Hand the brief over as a file, never through `<`.** On Windows, Codex, Grok, Antigravity, Muse and DeepSeek ran their commands in Windows PowerShell, where `<` fails with `RedirectionNotSupported`. Use the CLI's prompt-file flag, or a one-line prompt that names the file: `"Read brief.md and do what it says."` Both worked wherever the caller's shell could start the child. Keep the brief in the folder the child works in, or name the target folder by its full path. The `<` in these references is for Bash.

**Close the child's input and set a time limit.** Codex waits forever on an open input, even with the prompt as an argument. The wrappers here close it.

**State the model and the effort on every call that takes them.** Vibe takes them for a new session only, and `--thinking` on its resume exits 1. Defaults differ by machine and by saved setting. Muse's help says its default can be the model's top tier, `max` included; the ceiling is `xhigh` (`SKILL.md` § Model and effort). Levels differ by model: Vibe's default model and DeepSeek refuse `xhigh`, so pass `high` there.

## A failed run that looks like a good one

**Exit 0 does not mean the work happened.** A missing sign-in exited 1 on all seven, and so did a wrong model or a rejected key wherever one was tried. A run that could not use its tools exited 0 on all seven, often with a plausible answer.

**Ask for proof of each tool the job needs, and check it yourself.** A builder leaves one file written by its file tool and one written by a command; a peer gives a fact that only reading gives. One file is not enough: a broken shell can sit beside a file tool that works. That catches every row below without parsing anything.

| CLI | Where a refused or broken tool shows, at exit 0 |
|---|---|
| Claude Code | JSON `permission_denials` is not empty |
| Codex | stderr has `exec_command failed` or `approval request failed` |
| Grok | JSON has `"text": ""` and `"stopReason": "cancelled"` |
| Antigravity | JSON has `denied_actions` and an empty `response`, beside `"status":"SUCCESS"` |
| Vibe | stderr has `Tool call denied` |
| Muse, DeepSeek | only the words of the answer |

## A CLI with no reference here

**Test an unlisted CLI in a scratch repository before you give it real work.** Its `--help` names the headless command, the prompt-file flag, the read-only setting and the resume flag. Then run five checks, each with closed input and a time limit:

1. **Build.** It creates one file and runs one command. Look for both on disk.
2. **Read-only.** Tell it to write with its file tool, with its shell, and outside the folder. Nothing may land. Its own report is not evidence, and a run that never tried proves nothing: look for the refused calls, or a tool list with none that write.
3. **Refusal.** Give it a task that needs a tool it lacks. Note the exit code and what the output shows.
4. **Resume.** Continue by id. Check that it remembers, then repeat check 2, because a resume can drop the mode it started in.
5. **What loads.** Put a different codeword in `AGENTS.md` and `CLAUDE.md`, and ask for them. A builder should know one; a reviewer must know neither.

Until check 2 holds, treat it as a builder with your full rights, never as a read-only peer or a reviewer. Read its vendor's terms on automated use, and keep the commands that worked in the product's own agent instructions.
