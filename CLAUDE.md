# CLAUDE.md — grok-build-vscode

VS Code sidebar and desktop client for Grok Build, OpenAI Codex, Claude Code, Muse Code, Google's Antigravity, DeepSeek and Mistral Vibe, driven through the [Agent Client Protocol (ACP)](https://agentclientprotocol.com). The host owns presentation and provider metadata; each CLI owns its conversation state, tools, memory and provider-specific plan enforcement.

Remote Control pairs this host with **[AFK Pilot](https://afkpilot.com)**, whose server half lives outside this repo. Issues for AFK Pilot are tracked here too.

This file holds the rules and says where everything else is. It is loaded in every session, so keep it short.

## Read before you change something

| When you are… | Read |
|---|---|
| changing one agent, its sign-in, modes, history or updates | its paragraph in [agents-and-hosts.md](docs/agents-and-hosts.md) and the `research/` file it links |
| changing anything a phone or another linked page sees | [agents-and-hosts.md § Linked pages and hosts](docs/agents-and-hosts.md#linked-pages-and-hosts), [architecture.md](docs/architecture.md) § Message flow |
| looking for which file holds what, or why a subsystem works as it does | [architecture.md § Module map](docs/architecture.md#module-map), [§ Subsystem notes](docs/architecture.md#subsystem-notes) |
| adding or changing an ACP method | [architecture.md § ACP surfaces implemented](docs/architecture.md#acp-surfaces-implemented); update [ACP-feedback.md](docs/internal/ACP-feedback.md) when a workaround lands or is no longer needed |
| editing either README | [development.md § The two READMEs](docs/development.md#the-two-readmes): `README.marketplace.md` is generated, never edited |
| running a command for an agent, picking a shell, finding a CLI | [agents-and-hosts.md § Shells and paths](docs/agents-and-hosts.md#shells-and-paths) |
| working on dictation | [voice setup](docs/voice-setup.md), [OpenAI](research/openai-voice.md), [Google](research/google-voice.md) |
| writing or running tests | [TESTS.md](TESTS.md), [development.md](docs/development.md) |
| releasing, packaging or publishing | [releasing.md](docs/releasing.md), and § Releasing below |
| asking what shipped when | [CHANGELOG.md](CHANGELOG.md) |

**Keep the docs true.** When behavior changes, rewrite the lines that describe it, in the doc that owns them, in the same commit. One fact has one home: name the function, constant or setting to search for, and link the investigation. No version history, measurements, "used to" or bug stories: those go to `CHANGELOG.md`, `research/` or a code comment. New product facts go to `docs/`, not here.

## Rules the code won't tell you

- **The wire contract is mirrored on the server.** `src/remote-frames.ts` is this side of it. Bump `REMOTE_PROTO_VERSION` on any incompatible change, and prefer additive ones: a client shows something new when the frame that feeds it arrived, never because of a version number.
- **A new host message must be added in several hand-written lists.** TypeScript makes you classify it in `protocol.ts`, which feels like handling it. Search for a comparable message, such as `welcomeTips`, and account for every place it appears. At least: `mayDeliverRemoteHostMsg` (its `"entries"` branch lets through a type it doesn't list), `DEVICE_GLOBAL_REMOTE_TYPES` (which linked pages get it), `buildRemoteSnapshot` (whether a page that connects later ever gets it), and for settings `settingsSnapshot()` and `SETTINGS_LIVE_MSGS` in `media/chat.js` and the settings tab's own message listener in `src/sidebar.ts`. A request sent from settings also needs `SETTINGS_PANEL_TYPES`.
- **Every `session.provider === …` branch has coverage for each agent it affects.** A wrapper that relies on what a function guarantees carries that function's contract tests. Fixtures for outside artifacts copy the real listing and layout. Every new file or network stream has tests for its asynchronous errors, before the first byte and midway.
- **Tests use `node -e "…"` for commands,** never `pwd`, `awk`, `sleep` or `true`, so they run the same on every platform.
- **A test that pins source text asserts the whole condition,** and fails when the branch is made dead (`if (false && …)`).
- **Don't hardcode shell paths, and never set `GROK_SHELL` on POSIX.** Windows PowerShell 5.1 turns every failing exit code into 1 and rejects `&&`. Grok's `/bin/bash -lc` wrapper is peeled on purpose (issue #140).
- **Generated media is served only from the agent's own media folder,** proven by resolving the real path.
- **Run `npm run test:live` after any Grok CLI update.** The wire format is what drifts.
- **Manifest text lives in `package.nls.json` and `package.nls.zh-cn.json`.** Change both in the same commit: a reworded English line whose Chinese is stale passes the tests.
- **Panel text goes through `l10n("…")`, with the English sentence as the key.** Wrap what a person reads, never a value that is compared, stored or sent. One text is one key with `{0}` for values, never glued pieces. Then `npm run l10n -- --write`, and translate. Not wrapped: errors an agent or CLI reports, the chat's status lines, approval cards and their results, the answers an agent offers, tool rows, diffs, prompts and other text the host sends. The exceptions are the edit and rewind confirmations (`l10nHostDialog`) and the host's own errors for a failed restore or conversation action.
- **Don't rename or delete anything under `docs/screenshots/`** without checking the published store page: its images load from `main`.
- No speculative abstractions, and no comments that repeat well-named code. Commits explain why, not what.

## Build and test

```bash
npm install
npm test                       # unit, DOM and fake-CLI tests; never starts a real agent
npm run test:integration       # real VS Code Extension Host; CI requires it too
npm run test:live              # real Grok: needs a login, spends credits; required before a release
npm run test:perf              # opt-in history timing
npm run e2e:lifecycle-host     # long-lived desktop host for the relay's lifecycle test
npm run package                # deletes every .vsix in the root, then builds; refuses a non-production relay address
./scripts/install.sh           # install locally: macOS, Linux, WSL (Remote-WSL: into the WSL-side VS Code server)
pwsh scripts\install.ps1       # install locally: Windows
```

- **8238 passing tests is the floor.** `npm test` alone is not all of CI: run `test:integration` too. Probes that need a real CLI live in `research/*.cjs` and are run by hand.
- **Edit everything, then package, then install.** The vsix carries `README.md`, `CLAUDE.md` and `docs/` as files, so a later edit makes the installed copy stale.
- A vsix from `install.ps1` is built against staging on purpose. Never attach one to a release.

## Git

- **Work on `main`, no feature branches.** Start by fetching and fast-forwarding (`git merge --ff-only origin/main`): a stale checkout misnumbers the changelog. If the tree has uncommitted changes, or the fast-forward is refused, stop and say so. Never `git reset --hard` or `git checkout -- <file>` over work you did not verify is saved. Two exceptions to `main`: a patch cut from the last tag on a `release-*` branch, and a test branch for work that waits for the maintainer's look.
- **Commit finished work locally once its tests pass.** Push `main` only when the maintainer asked for the change to be handed over or released, after the full suite has passed.
- **This repository is public, and so is all of `docs/`, `docs/internal/` included.** Before staging, read `git status --short` and `git ls-files --others --exclude-standard`; never `git add -A` blind. `release.ps1` stages everything, so the tree must be clean of strays first. Ignore machine-specific files in the same commit.
- **A contributor stays visible as a contributor.** Merge so their commit survives. Never squash it into ours or rebuild a PR as our own change, however much we rewrite. Put adjustments in commits on top; if history must be collapsed, carry `Co-authored-by: Name <email>` from their commits.

## Releasing

- **Only a direct instruction to release starts one** ("release it", "publish 2.0.3"). Naming a version is not one: "put this under 2.0.3" labels the work. In any doubt, ask; a tag, a GitHub Release and a store publish can't be taken back.
- **An authorization is spent by the release it authorizes.** A bug report about what just shipped is a report, not a new go, even when the fix is obvious.
- **The version goes up by a patch (+0.0.1), and only when a release was asked for.** A minor or major needs Paweł's explicit approval. The test is whether people can do something they couldn't before, not the size of the change.
- **Run the script, never by hand:** `pwsh scripts\release.ps1` or `./scripts/release.sh`. Before it: the changelog entry (1–3 short bullets per release) and the review of the public docs. Steps, stores, installers and what the Bash script leaves to you: [releasing.md](docs/releasing.md).
- **Never say a store is live right after publishing.** Say "~10 minutes" for both stores.

## Issues and comments

- **Don't close an issue because its fix shipped.** Comment with what shipped and in which version, label it `done-please-confirm` and leave it open. Say it stays open for them to confirm, never that you are closing it. The reporter decides; `close-confirmed.yml` closes it after 3 quiet days.
- **Label only once the VS Code Marketplace, and the reporter's own store if it is another one, serves the fix.** The label starts those 3 days. A comment may come earlier if it says where the build can be had.
- **Never write `Fixes #N`, `Closes #N` or `Resolves #N`** in a commit message or PR: GitHub then closes the issue silently. Write `#N` or "see #N".
- **Sign every comment posted for the maintainer** on its last line, in italics: `_Written with an agent, reviewed by Paweł_` only if he reviewed that text, otherwise `_Written by Pawel's agent_`.
- **The `phuryn` account is Paweł,** the repository's owner. His unsigned comments are his own words.
