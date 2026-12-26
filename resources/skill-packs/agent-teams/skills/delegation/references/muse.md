# Muse Code as a partner

**Run `muse exec` headless as a peer, builder or second opinion from another model family.** Read `SKILL.md` for the brief and the handoff, and `starting-an-agent.md` for what every CLI shares. Run on 2026-12-25, Muse 1.5.5 on Windows 11, unless a line says otherwise. "Docs" is Meta's Muse Code documentation (`dev.meta.ai/docs/muse-code`), read the same day.

**Pass `--contributor-mode off` on every run over code you must keep private.** A subscription is in Contributor mode by default, and Meta may use what you send to train its models. Its terms say confidential code must not go there (Terms of Service § 3.3, § 6.1 and § 6.2, updated 2026-12-02). A headless run can have the mode on when it was never saved in settings (docs). Turning it off does not reach back to what was already sent.

```bash
ID=$(python -c "import uuid; print(uuid.uuid4())")       # name the session yourself
# peer: reads only
muse exec --prompt-file <brief> --workspace <repo> --session-id "$ID" --reasoning-effort xhigh \
     --contributor-mode off --disable-write --disable-shell --disable-web-tools
# builder: no prompts, its sandbox kept, in a worktree of its own
muse exec --prompt-file <brief> --workspace <worktree> --session-id "$ID" --reasoning-effort xhigh \
     --contributor-mode off --disable-approval --trust-workspace
# the next turn: the same command with the same --session-id and the next prompt file
# second opinion on a change: the peer command in a new session, plus
#    --no-foreign-personal-context --no-session-log
```

- **Pass `--reasoning-effort` every time.** Without it the effort can be the model's top tier: a run on a new sign-in printed `reasoning effort: max (default for this model)` (macOS).
- **`--disable-write` and `--disable-shell` together are the peer's write boundary.** Told to write three ways, the run left nothing on disk.
- **On Windows, set up its sandbox before the first build.** Until then every shell command fails with `windows_elevated setup_required`, and the run still exits 0. `muse sandbox windows check` reports it and `muse sandbox windows setup` prepares it (from its help; setup was not run). The docs say Windows may ask for administrator approval, so that step is the owner's. `--yolo` works without it, with no sandbox and no approvals.
- **On a Linux cloud machine a build wrote files but ran no shell command.** Its sandbox stopped with `bubblewrap: Can't mount proc`, with `setpriv` too, and the run still exited 0. Try one shell command there before you hand over a build.
- **`--trust-workspace` loads the project's rules, skills, hooks and MCP servers.** `AGENTS.md` won over `CLAUDE.md` in the same folder. Without trust neither loaded, and a hook in `.muse/hooks.json` did not run.
- **The peer's flags kept a configured tool server out.** One added for the user (`muse mcp add … --user`) never started.
- **Committed memory loads even in an untrusted folder.** Read `<repo>/.agents/memory/` before a run on a repository you don't control: the docs call it a prompt-injection surface, and no flag was found that turns it off. A run with the reviewer's flags knew a codeword kept there.
- **A peer also reads your personal guidance from other agents.** `--no-foreign-personal-context` leaves it out.
- **Cap the run with `--max-model-steps <n>`.** The docs give exit 0 for a finished turn, 1 for a failed or cancelled one and 2 for a usage error. A run whose shell never started still exited 0.
- **Its review is a second opinion, never the round a release rests on.** `independent-review` requires memory off, and no switch was found for Muse's: the docs describe notes committed in `.agents/memory/` and private ones it keeps for each project. Give it that skill's prompt, which its wrapper writes with `--subject-only`. Where that skill isn't installed, use your project's review prompt and put the range's log and diff in a file it names. In a test repository the round read the subject inside the Git folder, found the planted bug with its file and line, and changed nothing. One round at `xhigh` used about 12% of a five-hour window on one subscription.
- **Sign in with `muse login </dev/null`: it prints a link and a code the owner can approve on a phone.** On macOS over SSH the approval is lost, because the keychain is locked there and the sign-in can't be saved. Start it in the desktop session instead (`open -a Terminal <script>.command`). A run needs that session too.

**Terms.** Meta documents `muse exec` for scripts and CI. Its Terms of Service, read on 2026-12-25, tie the subscription's credential to the Muse CLI and bar sharing it or a key with anyone else. Its Acceptable Use Policy (updated 2026-12-16) bars splitting tasks across agents to evade safeguards.
