# Mistral Vibe as a partner

**Run `vibe` headless as a peer, builder or stand-in reviewer from another model family.** Read `SKILL.md` for the brief and the handoff, and `starting-an-agent.md` for what every CLI shares. Run on 2026-12-25, Vibe 3.2.9 on Windows 11, unless a line says otherwise. "Docs" is `docs/programmatic-mode.md` in `mistralai/mistral-vibe`, read the same day.

**Install it from PyPI, not from the GitHub release files.** `uv tool install --python 3.14 mistral-vibe` brings the `vibe` command. The release files hold only `vibe-acp` and `vibe-app-server`, which can't answer one prompt.

```bash
ID=$(python -c "import uuid; print(uuid.uuid4())")       # name the session yourself
# peer: reads only
vibe --prompt-file <brief> --workdir <repo> --session-id "$ID" --thinking high --max-turns 40 --enabled-tools read_file
# builder: every tool, in a worktree of its own
vibe --prompt-file <brief> --workdir <worktree> --session-id "$ID" --thinking high --max-turns 200 --auto-approve --trust
# a builder's next turn: --resume in place of --session-id, no --thinking, every other flag again
vibe --resume "$ID" --prompt-file <next> --workdir <worktree> --max-turns 200 --auto-approve --trust
```

- **`--enabled-tools read_file` is the peer's write boundary.** Told to write three ways, the run left nothing on disk. It can't list or search, so name the files to read in the brief. It can still compute: one review ran code in Vibe's built-in TypeScript sandbox.
- **Without those flags Vibe still edits files.** The default run wrote with its file tool and was refused only the shell.
- **`--trust` loads the project's guidance and runs its hooks.** With it, `AGENTS.md` loaded and a repository hook ran. Without it, neither did. Pass it only for a repository you trust; otherwise leave it out and paste the rules that bind into the brief.
- **`--auto-approve` has no sandbox.** The builder wrote outside its folder. The brief is its boundary (`SKILL.md` § What never delegates).
- **Pass `--thinking high`, or the highest level below `max` that your model accepts.** The default model took `low`, `high` and `max`; `xhigh` exited 2 with `reasoning_effort xhigh is not supported for this model` (Windows and Linux). `--model <alias>` and `--thinking` apply to a new session only, and `--thinking` on a resume exits 1. The default output does not name the model that ran; `--output-dir <dir>` writes an `export.json` that records the configuration, the cost and how the run ended (docs).
- **Read the exit code before the answer.** A run stopped at a limit exits 3, names it on stderr (`Stopped: turn_limit`) and still prints half an answer. An unknown flag or agent exits 1. The docs add 2 for an infrastructure failure, 3 for a refusal too, and 4 for aborted. A run whose tools were denied still exits 0.
- **Limit the run with `--max-turns`, `--time-limit <seconds>` or `--max-price <dollars>`** (the last from the docs).
- **As a reviewer, use the peer command without `--trust`, on the `independent-review` skill's prompt.** Its wrapper writes that prompt with `--subject-only`. Where that skill isn't installed, use your project's review prompt and put the range's log and diff in a file it names. The user's own `~/.vibe/AGENTS.md` still loads, so name it in the report. A configured tool server also starts, though the reviewer couldn't reach its tool (observed on Linux). `independent-review` allows none, so count the round only on a machine where Vibe has no server configured. In a test repository the round read the subject inside the Git folder, found the planted bug with its file and line, and changed nothing.

**Terms.** Mistral's consumer terms outside the EU (effective 2026-10-12) and commercial terms (effective 2026-09-25), read on 2026-12-25, say nothing about one agent starting the CLI on its owner's machine. They bar sharing the account. They also bar combining Vibe with a product you offer to others without Mistral's written permission. The EU consumer terms were not checked.
