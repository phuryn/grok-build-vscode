---
name: delegation
description: "'Spawn a subagent', 'delegate this build, review or research', 'can I trust its report?', 'ask Codex, Claude, Grok, Gemini, Vibe, Muse or DeepSeek', 'have Codex build this', or stuck between two framings: choose and brief the delegate, drive its CLI, and verify the handoff."
---

# Delegation — a delegate is a partner

**A delegate knows only what you hand it, so brief the goal.** Say what you are trying to achieve and for whom. Name the constraints that bind, the traps a smart newcomer would walk into, and how the result will be proved.

**A brief with the goal in it comes back with judgement.** "Change X to Y" gets Y, even when Y is wrong. A delegate that knows the goal can answer "this step is redundant, here is why", and that answer often changes what ships. That is the return on a brief's length: not compliance, judgement.

**Manage a delegate the way a good owner manages you.** Give it the goal and context, then trust its judgement on the means instead of prescribing steps. Push back where you disagree; its view doesn't bind you.

**Start the agent with the first tool that can: your harness's, then your platform's, then its CLI.** Your harness's own tool starts its own kind, such as Claude Code's Agent tool for another Claude. Next comes a tool that the app or platform you run in gives you for starting agents, because it already handles sign-in, permissions and stopping. Use the CLI when neither can start the agent you need, in the mode you need. The rest of this skill applies whichever you use. A review keeps its own bar: your harness's subagent never reviews your work, and a platform's tool does only where it meets `independent-review` § Reviewer selection and isolation.

**Read the selected CLI's reference before writing the brief or making the first call.** Its rules shape the brief as well as the command. Use it every time you drive the CLI as a peer, builder or reviewer; never drive one from memory. The table under Choosing the delegate lists the references. Any agent can start any other: `references/starting-an-agent.md` holds what every pair shares, and how to test a CLI that has no reference here. Apply the `independent-review` skill for unsteered review in fresh Codex by default, then headless Claude Code, then Grok. Gemini adds a second opinion beside that round.

**Send the owner a fresh flight deck's link before an initiative's first builder starts.** The page behind that link is the only status they see, even when nothing waits on them, so `STATUS.md` and `LOG.md` alone are not a flight deck. Load the `flight-deck` skill at the go, even if you read it earlier: a compaction can drop it. Files left from an initiative that has shipped are not a start: archive them, then begin a new pair and a new page. Even a one-phase build needs all of it, because review rounds alone fill a coordinator's context; a single handoff, such as one question or one small fix, needs none. The launchers check this: a new session that writes takes `--deck <STATUS.md>`, or `--deck none` for a single handoff. Without that skill, keep `STATUS.md` and `LOG.md` in the repository, give the status in chat and pass `none`. Where the app you run in lists its helpers, leave that list to it and keep only decisions and what you checked.

**After a compaction, load this skill again before you go on.** Claude Code puts back only a long skill's first part, and how to check returned work is past it.

## What never delegates

- **Decide what the product should do yourself.** Keep the thesis, scope, taste and interpretation of the owner's wishes with you.
- **Accept or reject review findings yourself.** Treat the finding and its severity as claims (`independent-review` § Triage).
- **Keep operational changes and production credentials with the session agent.** Keep deploys, promotions, pushes, applied migrations, persistent servers, workers, provider settings, secrets and drills with you, including development. Ask the delegate to make each step one command and name those commands; you run them. Development suite runs, including their test server and fixtures, are builder work within the brief's boundary.
- **Perform final verification yourself.** Run the gate, typecheck and smoke, inspecting their results, and check the delegate's other test runs by their evidence (§ When it comes back).
- **Judge whether a stage is done yourself.** A delegate's handoff supplies evidence for that judgement.

## When it is worth handing off: size, not time

**If the brief would be nearly as long as the diff, write the diff.** A delegate must rediscover the file, conventions and surrounding code before changing anything.

| Situation | Who |
|---|---|
| You know the file and the line, and the change is mechanical | **you, directly** — no brief, no round trip |
| It needs exploration, or you are unsure of the mechanism | a delegate |
| It needs real test coverage | a delegate, or one focused test you write yourself |
| A naive fix would walk into a trap | a delegate, **with the trap in the brief** — this is where a long brief earns out |

- **A build round that has made no writes on a small change is stopped.** Kill its leftover process and write the change in-session, keeping your responsibilities and the requirement for independent review.
- **Use the parallelism or don't pay for it.** Work while the background delegate runs. Waiting pays delegation's latency without gaining its throughput.
- **Keep work whose reasoning you need yourself.** Also keep synthesis that needs everything held in one head.

## The brief

Three things, and the first is the one most often skipped:

1. **Explain what you are trying to achieve and why.** Name the decision this handoff feeds. In the owner's terms, "we are choosing between A and B" lets a delegate suggest a third option or challenge the question. A delegate told "research A and B" cannot.
2. **State the constraints that bind, including the do-nots.** Explain traps that would make a plausible local fix wrong in the larger system. For example: "Keep this out of the argument builder; the same string feeds another spawn path."
3. **Define proof for this handoff, including checks you must run.** The builder runs its tests and fixes failures before handoff; name its development test access and serialize suites on shared data. The session agent applies new migrations to development before the builder runs dependent tests. Keep the handoff's done-when narrower than the stage's; final verification and stage judgement stay with you. If a tool or platform blocks a check, name the concrete limit and who runs it: "Write it; I run it." Report those checks as "written, not run", rather than inventing counts or marking the stage done. Use `references/brief-template.md` to plan test access and handback.

**Ask it to exercise every existing page and function the stage touches, not only its own.** Ask for this explicitly in the brief, including code the delegate did not write and the existing tests that read a file it moves or splits.

- **Compress the evidence, not the context.** Three log lines beat twenty lines explaining how you reached your conclusion. Keep the goal, binding constraints and traps at full length. A terse brief can produce a locally correct change that fails in the larger system.
- **The brief is the delegate's entire reality.** Ask it to confirm or refute every consequential claim against primary sources. Treat absence claims such as "none of them shipped X" as extraordinary. Engagement numbers, link lists and filenames do not establish product reality. When a fact changes mid-build, append a dated "Added while you build" section to the brief file. Keep that file complete rather than relying on a side message.
- **A feature that guesses from real-world input starts from evidence.** Run unchanged code on a real corpus first, citing its numbers for each binding decision. After the build, pin a live golden set that runs on demand, outside the gate. Treat a research-based decision as a hypothesis the live run may reverse, and record any reversal with its measurement.
- **Prescribe the means only when they are hard requirements.** Leave paths, filenames, libraries, structure and presentation choices to the delegate's judgement. For example, "the existing system uses X" gives context. A choice you disagree with is something to discuss.
- **Long briefs go in a file.** Pass them by path or stdin, rather than as a long inline argument. Long inline arguments trip permission classifiers and shell quoting.
- **Name ranges, not commits, in a brief you will reuse.** A pinned SHA can send the next round back to an already reviewed commit. Use `git log --oneline <last-reviewed>..HEAD` to fail loudly when the range is stale.
- **Use the brief template and request its handoff.** Start from `references/brief-template.md`, asking for what it built, choices where the brief was silent, spec corrections, blockers and validation actually run. It also names commands for you and what must be redeployed after the push.

For a contract shared by sessions in separate repositories, apply the `release-gate` skill's backend-first rule before handing off a build.

## Peer discussion

**Bring a peer in while it can still change the framing.** Use it to test an angle, hook, load-bearing claim or an unvoiced critique. A different model family can catch different misses. Keep routine drafting and mechanical work in the session.

**State the goal once and give the peer enough context to challenge it.** Explain the reasoning behind non-obvious decisions. Give the peer room to choose the format, fonts, dimensions, libraries and steps unless any are binding.

| Give it | Example |
|---|---|
| Target and audience | "A choice about whether retries belong in the client or the queue" |
| Established facts | Logs, measurements, source quotes, the owner's words, prior attempts and audience context |
| Actual draft | The artifact and alternatives already considered |
| Reasoning and uncertainty | What you rejected and why, what still binds the decision and how you'll prove it |

**Iterate in the same conversation with specific reactions.** Agree where it is right, push back on surprising choices and name missed constraints. Use ordinary replies without repackaging the goal or numbering the reaction. Three to eight turns is normal. For example, "agree on the queue, but a poison message would block the shard. How would that work?"

**Keep iterating while a critique, disputed choice or option remains untested.** If the draft misses the owner's stated goal, or you want to present two reasonable versions, argue through the trade-off first. You have converged when you would defend the result against your own critique, neither peer finds a new angle and the remaining differences concern taste.

**Converge before surfacing.** Bring the owner one result. If a real deadlock remains after iteration, state the disagreement plainly. Ask when intent would change the work or when only the owner knows a fact or constraint that would reshape it. The owner decides intent and taste. Models agreeing on a look or a wording is not evidence for it, so show a cheap draft early.

## Choosing the delegate

| Delegate | Strong at | Watch for |
|---|---|---|
| **A Claude subagent** (the Agent tool) | Work that needs this repository's context: it loads the project instructions automatically | Fresh context: none of your conversation or tool results. It loads project instructions and your settings and inherits your framing, so it never reviews your work. A review starts from the repository and brief alone (`independent-review`). A subagent may have no Agent tool of its own. |
| **The Codex CLI** (`references/codex.md`) | Build a stage to a brief, debate decisions across turns, or review by default (`independent-review`) | A new session is read-only unless told otherwise. A build that changed nothing can sound successful; check the disk. |
| **The Grok CLI** (`references/grok.md`) | A peer, builder or reviewer from a different model family | A round that could not read exits 0 after a sentence; length is the tell. |
| **Headless Claude Code** (`references/claude-code.md`) | A session with none of your conversation: a builder or peer for a non-Claude agent, or a reviewer | Plain `-p` loads project and user instructions and auto-memory; only a restricted review starts from the repository alone. Resume keeps the model but drops effort, permission mode and tools unless re-sent. |
| **The Antigravity CLI** (`references/gemini.md`) | A peer, builder or second opinion from another model family | Its review shell can still write, so a release never rests on its round. Headless commands and writes ran unasked, and a refused permission ended the turn with exit 0. |
| **Mistral Vibe** (`references/vibe.md`) | A peer, builder or stand-in reviewer from another model family | Without the peer flags it edits files. `--trust` runs the repository's hooks. |
| **Muse Code** (`references/muse.md`) | A peer, builder or second opinion from another model family | Its memory can't be switched off, so a release never rests on its round. On a subscription Meta may train on what you send, unless the run turns that off. |
| **DeepSeek Harness** (`references/deepseek.md`) | A peer, builder or stand-in reviewer from another model family | A developer preview, on an API key that bills per token. |

Before selecting a phase builder, use `references/brief-template.md` to check development test access and remaining quota.

**The session that wrote the code never clears it.** Use a fresh reviewer who did not build the code. Prefer another model family, or use a fresh session of the builder's family when no other family can run. Never resume or fork the building thread, or use its subagent as reviewer. Apply `independent-review` for the loop and its stopping rule.

## Model and effort (Claude subagents)

- **Set the model explicitly on every spawn.** Omitting it inherits the parent's model, and "inherit" is never a routing decision: it is the absence of one.
- **Route by the job, not by how important it feels.** Use the smallest tier for bulk mechanics without judgement, such as renames, CSV parsing and log scans. Use the mid tier for scoped research, code exploration and building to a written spec. Reserve top tiers for multi-step reasoning and judgement bottlenecks: architecture, adversarial review and taste. Model names change every few months; the routing principle stays the same.
- **Use the top tier adversarially.** For example, ask "refute this audit" to test your own conclusions against the reviewer's reasoning.
- **Consult up.** A cheaper parent running a plan spawns one top-tier child for the judgement-heavy step. Pack its brief with the full context, the why and the specific decision, then treat its answer as the ruling on that step.
- **Pull down, decide up.** For data work, the child pulls and reduces to a table; the parent decides what it means.
- **Stop at `xhigh`: no agent runs on `max`.** On the author's bug-fixing benchmark, `max` cost Claude models two to six times as much as `xhigh` and fixed 11 to 18% more bugs. The wrappers refuse `max`; a spawned agent inherits your effort, so set its level when yours is higher.
- **Compare effort levels on your own work before paying for the highest.** In the author's benchmark of real builds, GPT-6.3 Astra and Claude Opus 5.6 scored best at `high`; `xhigh` cost over 40% more for no gain. Start such a model at `high`.
- **Before raising a cheaper model's effort, price the stronger model at low.** On that benchmark Opus at `low` cost about as much as Sonnet at `xhigh` and fixed more bugs.
- **Check the effort each spawn actually used.** Each subagent transcript records it: `grep -o '"effort":"[a-z]*"' <transcript> | sort | uniq -c`. Agent-tool spawns inherit parent effort at every tier. Claude Code 2.1.310 adds an Agent-tool `effort` field. Workflow agent options and agent-definition frontmatter can also set it.
- **A child that finds the task needs more reasoning than its tier gives returns to the parent.** The parent reruns that step a tier up, rather than letting the child burn tokens.

## Several agents at once

- **Parallelise on evidence, not impatience.** Measure file overlap before deciding which changes can run together. Use `git show --stat --name-only --format= <ref>` per planned change.
- **Never two writers in one tree.** Give concurrent writers separate worktrees. Two writers in one tree can silently overwrite each other's work. Without separate worktrees, run them one at a time.
- **Worktrees carry their own dependencies.** Never remove a worktree whose `node_modules` links to another checkout; removal deletes through the link on Git for Windows before 2.54.0. Apply `independent-review` for the recipe.
- **Parallel stages merge through an integration branch.** Give each stage its own branch and worktree. The coordinator reads each diff and runs touched and new tests after merging. The phase series reviews the integrated result before its deploying push; no clean round per stage is required. Two passing branches can fail together when one changes a fixture's required fields. Resolve shared-ledger conflicts by keeping both sides' entries: backlog, decision log, test doc, architecture doc and plan. Concurrent briefs reserve shared sequence numbers, including each migration number and timestamp floor. They state which migrations are applied and which are only written.
- **Every merge checks the new migrations' timestamps against the ledger.** Run `migration list` on the database that will receive them, since a reserved floor cannot prevent collisions with migrations applied meanwhile.
- **Parallel sessions share more than a tree.** Give concurrent sessions separate accounts or run them sequentially. They share test accounts, the development database and workers against it, so scope background workers to named accounts. On one machine they also share its CPU, its ports and any test lock: each lane runs the tests it touched, and one full gate runs after the merge.
- **The binding constraint is usually review, not build.** Keep review rounds sequential within a branch. Each round needs a stable account of changes since the last. Findings arrive only when a round runs, and fix commits produce the worst defects. Parallel building cannot shorten that chain.

## While it runs

- **Don't edit a tree a delegate is building in.** Wait or use another worktree.
- **Never `git checkout -- <file>` (or `git restore`) on a tree carrying uncommitted work.** Either destroys everything uncommitted in the file, a delegate's whole build included. Undo a probe by re-editing the exact change back, or use `git stash push -- <file>` around it. Commit a build before deliberately breaking it to verify a test.
- **Long runs go detached, with a completion marker.** On Windows a delegate inherits your priority: when a wrapper warns that it runs below normal, apply `windows-agent-shell` § Commands crawl while the processor looks idle first. Watch the marker for completion. Shell-tool timeouts kill their process trees. Keep state in files that survive your context window; apply `flight-deck`.
- **When a build runs late, measure where the time went before changing the model.** Split elapsed time into model time, gate runs, review rounds and waiting on a person. Read logs and timestamps rather than trusting an impression. Judge whether a run is stuck by its latest tool calls, not by the clock.

## When it comes back

- **A delegated diff is unreviewed code.** Read it before believing it. Review it before shipping or deploying. For staged work, use the phase series (`independent-review` § When). Only a tested early preview may go to the test site first. Apply `release-gate` § The owner's preview.
- **Check the disk before believing a round happened.** Inspect `git status` and file times, since a run without write access can return a convincing report with no changes. Every CLI tested exits 0 when it could not use its tools, so the brief asks a builder for a file and a command's output, or a peer for a fact it can only get by reading.
- **Check its test evidence, and rerun what that evidence does not cover.** A builder's passing report remains a claim; the runner's own log is evidence. Rerunning suites it just ran costs minutes a round and catches nothing a checked log misses. Per suite, the handoff gives the command, the runner's counts and the path of its full log. The builder opens that log at launch with the time, checkout and command as typed, never with a secret expanded. The runner's output and exit code follow, and the log stays outside the checkout. Check the run started in the diff's checkout after its last edit, and its log ends with those counts and a passing exit. Rerun the tests the change added or changed, any it touches that the command left out or the run skipped, and every suite whose log is missing, stale, mismatched or from another environment. A run that reports skips without naming them counts as skipping every test the change touches. Full gates stay your own runs (`release-gate` § Stage and phase close). Read every line it adds to a coverage map or status file; take stage-completion evidence from runs you checked, never invented counts.
- **Compare the test inventory before and after each delegated turn.** Check specs, cases and captured states. Send back cuts the brief did not ask for.
- **Before passing a delegate's "commands for the owner" up, do every one you can.** Use an API, CLI or key you hold and reread the result. Escalate only what needs a person: a dashboard-only click, money or taste.
- **A builder's objection that is a product decision goes to the owner.** Give it its own handoff section, keeping it separate from corrections you can accept yourself.
- **When you take a handoff over, put a dated status line at its top.** Say whether it is merged, which rounds reviewed it, where it is deployed, and what still waits. Keep your changes in their own section, leaving the delegate's text as written. Check claimed deploys against your environment log.
- **Audits record `HEAD` and `git status --short` at the start and again before delivering.** Put this instruction in the audit brief. Reverify findings about deleted, moved or renamed files against current `HEAD`.
- **Repeated correct fixes that don't work mean the model of the problem is wrong.** Stop fixing and distinguish two mechanisms with a screenshot or a question the owner can answer in a minute. Do this on the second failed fix, rather than the fifth. Green tests that exercise a sequence the user never receives turn "I don't understand this" into "this is fixed".
- **"Ready to test" means testable with nothing to do first.** Build, install or deploy it on the surface the owner uses, and say what needs reloading. Complete the handoff, or state its remaining edges plainly.

Each rule's origin, the case that taught it, is in `receipts.md` beside this file; read it when a rule's edge is unclear.

## How you can tell it worked

You can verify the delegate's report without asking it anything, and you repeat no result of its that you have not run yourself or checked in the runner's own log.

## Files

| File | Holds | Read when |
|---|---|---|
| `references/starting-an-agent.md` | what your own shell must reach, whose key pays, how to pass the brief, what a failed run looks like, and five checks for an unlisted CLI | starting any agent's CLI |
| `references/brief-template.md` | a brief's skeleton, with what each part is for, and the handoff the delegate writes back | writing any brief longer than a paragraph; reading a handoff |
