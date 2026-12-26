# DeepSeek Harness as a partner

**Run `dsh` headless as a peer, builder or stand-in reviewer from another model family.** Read `SKILL.md` for the brief and the handoff, and `starting-an-agent.md` for what every CLI shares. Run on 2026-12-25, `dsh` 0.2.1-rc.5 on Windows 11, unless a line says otherwise.

**Treat it as a developer preview.** DeepSeek warns of breaking changes and says it has had no security audit (its README and `SAFETY.md`, read 2026-12-25). Keep it to a worktree with nothing in it you can't lose, and recheck these commands after an update.

**It runs on an API key that bills per token, so the owner decides the spend.** The key goes in `DEEPSEEK_API_KEY`, put there by the owner. Headless had no other way in. The package is `@deepseek-ai/dsh` on npm; its `latest` needs Node 24.22.3 or later, or 26.13.1 or later.

`DSH_PERMISSION_MODE` sets what a run may do. It still works in 0.3.0-rc.4, npm's `latest` that day, where `--permission-mode read-only` also left nothing on disk and `--permission-mode danger-full-access --approval-policy never` left both files. An unknown preset stops at exit 1 and lists the known ones. Two settings are patch files:

```yaml
# effort.yml: levels are off, low, high and max; xhigh stops with UNSUPPORTED_REASONING_EFFORT
- id: agent-default-model
  config: { provider: deepseek-official, model: deepseek-flash, reasoningEffort: high }
```

```yaml
# no-instructions.yml: a reviewer sees no project or personal guidance
- id: agent-instructions
  disabled: true
```

```bash
# peer: reads only
DSH_PERMISSION_MODE=read-only dsh --profile headless --patch effort.yml --json "Read brief.md and do what it says." < /dev/null
# builder on Windows: no sandbox, no approvals; start it in a worktree of its own
DSH_PERMISSION_MODE=danger-full-access dsh --profile headless --patch effort.yml --json "Read brief.md and do what it says." < /dev/null
# builder elsewhere (not run on macOS or Linux): its default sandbox keeps writes in the folder it starts in
dsh --profile headless --patch effort.yml --json "Read brief.md and do what it says." < /dev/null
# any next turn: the same command, permission mode included, with the id from the first line of --json's output
DSH_PERMISSION_MODE=read-only dsh --profile headless --patch effort.yml --session-id <id> --json "Read next.md and do what it says." < /dev/null
# reviewer: read only, no guidance, and an empty home so no configured tool server starts
DSH_HOME="$(mktemp -d)" DSH_PERMISSION_MODE=read-only dsh --profile headless --patch effort.yml --patch no-instructions.yml \
    --json "Read <prompt file> and do what it says." < /dev/null
```

- **`DSH_PERMISSION_MODE=read-only` is the peer's write boundary, on every turn.** Told to write three ways, the run left nothing on disk. Without the variable the same command can write.
- **Read-only does not stop a tool server configured in your profile.** A reviewer reached one. If you have any, give the peer an empty `DSH_HOME` too, and keep that same folder for its next turns (that resume was not run).
- **On Windows, run a builder without the sandbox.** The sandbox works in some folders and not in others. Where the user could modify files but not permissions, every shell command failed with `SetNamedSecurityInfoW failed (Win32 5)`, while its file tool still wrote and the run exited 0. In a folder under the user's home it worked. Even there it blocks a Node program that starts another with piped input and output, as most JavaScript test tools do (observed 2026-12-21). A build that can't run its tests and still looks finished costs more than the sandbox saves.
- **Without the sandbox, the brief is the only boundary.** The builder wrote outside its folder, with the user's own rights and no approvals. A worktree protects your files from a clash, not the machine. Keep production credentials out of its environment, and use it only on a repository you trust (`SKILL.md` § What never delegates).
- **A peer or a reviewer stays read-only on Windows too.** It reads with its file tool, which needs no shell.
- **It loads both `AGENTS.md` and `CLAUDE.md`.** `no-instructions.yml` removed both, and personal guidance too.
- **As a reviewer, it needs read-only mode, `no-instructions.yml` and an empty `DSH_HOME`.** Without the empty home, a tool server configured in the user's profile still started, and the reviewer called it. Give it the `independent-review` skill's prompt, which its wrapper writes with `--subject-only`. Where that skill isn't installed, use your project's review prompt and put the range's log and diff in a file it names. In a test repository the round read the subject inside the Git folder, found the planted bug with its file and line, and changed nothing.
- **Keep the brief in the folder it works in.** With the brief one folder up, a run took "this folder" to mean the brief's and wrote there.

**Terms.** DeepSeek's Open Platform terms (effective 2026-04-29, read on 2026-12-25) allow building the API into other tools and bar sharing the key.
