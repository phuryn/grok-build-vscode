---
name: flight-deck
description: "'What's the status', 'where were we', a progress report or status deck; long work that must survive compaction: a delegated build and its reviews, multi-hour runs, background jobs, waiting on a decision."
---

# Flight Deck — surviving your own context window

**Write state down where it cannot be summarized.** In a long session, tool output scrolls away and context becomes a plausible narrative with operational details sanded off. The work keeps running while your model of it goes stale. Then you re-run a paid job, report a number from memory, or forget that something is blocked.

**The flight deck is `STATUS.md`, `LOG.md` and the owner's page.** When the Artifact tool exists, build the initiative its own page in the first pass, as an artifact with a database (`capabilities: {db: {}}`), and send its link before the first builder starts. Use `assets/owner-page.html`, following `references/owner-page.md`; use `OWNER.md` only when the tool does not exist. A test run, or one with nothing for the owner to decide yet, still builds the page. It carries status too, and a test exercises it. A scheduled pass with no chat never builds or publishes a page; it checks the one its prompt names.

## The two files (per initiative, not per repo)

**Rewrite `STATUS.md` in place to describe only what is true now.** Never append to it, because a growing status file leaves the reader unsure which line is still true. Use these sections where they earn their place:

- **Put RESUME first, with the work's location and how to resume.** Above it go two lines, `Initiative: <name> · running · rewritten <time>` (`shipped` once it is) and `Owner's page: <link>`; the `delegation` skill's launchers read both before a new builder starts. Name the repository or folder and branch, and the coordinating session with how to reopen it; then the last few other sessions that touched it. Give each a date and one-line summary, dropping the oldest. Resume by reopening the coordinating session and having it read `STATUS.md` first, since its memory may be stale. Start a fresh agent in that folder only when that session cannot be resumed.
- **List RUNNING NOW with process ids, log paths and each wait.** Say what each thing is waiting on.
- **Keep QUEUED in order so the next task needs no judgment.**
- **Name why each BLOCKED item is blocked and what unblocks it.**
- **List HELD work deliberately not shipped and who owes the decision.** The work is finished.
- **Put questions you cannot answer yourself under AWAITING <person>.**
- **Keep DONE to one line each, enough to prevent redoing it.**
- **Record EVIDENCE as measurements with their actual numbers.** See § Write down evidence, not just tasks.
- **List STANDING RULES a fresh reader would otherwise violate.**

**Use the same sections for work that isn't code.** `references/other-work.md` says how they map.

**Append decisions and their reasoning to `LOG.md`, never rewrite its history.** Include corrections and dead ends. Status answers "where are we"; the log answers "how did we get here, and what did we already rule out". Both are needed, in separate files.

**Optionally commit a how-it-works doc when the machinery is non-obvious.** Status and log are volatile; this durable doc belongs in version control and your routing file.

## The owner's page

**Give the owner a short status and only asks that need them.** `STATUS.md` and `LOG.md` are for you. The page serves someone who isn't watching the session, so they never need the transcript to find the status or what you need. They open it, answer, save, and you read the answers at your next check-in. It makes `STATUS.md`'s AWAITING section answerable. Without the Artifact tool, use `OWNER.md` with the same shape.

**Keep a proposal's or plan's open decisions on the proposal's page.** The owner's page links there and doesn't ask them; apply the `propose` skill, § 7.

**Before building it, open `references/owner-page.md` (the data, publishing, the loop) and `assets/owner-page.html` (the page you copy).** The page only has to be readable: fill the copy, with no visual pass or restyle unless the owner asks.

**A progress report starts here.** Asked for "where we are", a status report, "what's done and what's next" or a progress deck, update `STATUS.md` and the owner's page first. Project the report from them; a deck is a view of the flight deck, never a separate account of the work.

### What is on it

**Project a short status from `STATUS.md`, rather than every detail.** A status block nobody reads to the end is no status.

- **Put the quick status, the decisions and anything to see first.** The owner reads how many things need them, the phase ("3 of 5"), when everything is built, and what they can open now. A release that waits for their go is named apart, never counted in that time. The plan, and at most three lines each of what was just built, what's in progress and what's next, open on a tap.
- **Give every release that changes the app its own row.** A finished phase reads "Built, not released yet" until then, since "done" doesn't say whether anyone can use it. Mark the release done only once it is reviewed, tested and serving in production. One that ships on a standing go counts too, however small. An update to a public page without app logic is a `done` line instead.
- **Give each milestone its duration and, until it is done, an ETA.** The owner plans when to look from them. The duration is the plan's estimate, then how long the step took. Work the ETA out from the estimate and the product's estimates table (below), as a range when unsure, or say what it follows ("30 min after your go"). When a stage lands outside its range, early or late, re-estimate every step still ahead and move their ETAs.
- **Each initiative has its own page and its own link.** Never put two on one page: the owner opens a link to see one piece of work. A page that still holds several is split (`references/owner-page.md`).
- **Ask only for a decision, a go or an owner-only task.** A go is for a one-way door. Never put status, receipts, finished work, or anything you could do yourself among the asks.
- **Ask in chat only what the next step cannot proceed without.** Everything else goes on the page, with the default the work uses until it is answered, so nothing waits on a follow-up.
- **Each item carries everything needed to answer it.** Say what you need, where (the link, file or setting), why only they can, your preselected recommendation, and what happens after they answer. Never use a pointer to the chat, since it may be gone after a compaction.
- **Check every step against the product before it goes on the page.** Each fact a decision rests on says how it is known: observed, read in a named source, or assumed.
- **Never collect a secret.** Name the file or setting the key goes into.
- **A go typed on the page doesn't clear your harness's permission check for a one-way door.** The page asks; the go is typed in the chat.

### Reading and consuming answers

**Delete the item and answer once you have read the answer.** A gate stays until the go is typed in chat, and a task until it is done; a note on either deletes only the answer. Leave no reply on the page, no "settled" list, and nothing showing their feedback was processed. Work in this order:

1. **Record the decision before deleting the item and its answer.** Use the product's decision log, `STATUS.md` QUEUED for work it creates, and `LOG.md` for the why, with the answer's id and `at`. An answer whose id and `at` `LOG.md` already holds is not recorded or queued again.
2. **Delete the item and its answer in one write.** For a gate or a task not done yet, delete only the answer.
3. **Act only after recording the answer and deleting what should go.** On a gate, act only once the go is in chat.
4. **Confirm in chat, in one line.**

**Consume answers before acting, so answered items don't remain during work.** Acting first leaves them on the page for as long as the work takes.

**A run with no chat does steps 1 and 2 only.** This scheduled pass does none of the work and never passes a gate. Put its confirmation in `STATUS.md` for the next session to repeat in chat.

**Check at fixed points, because nothing notifies you when they save.** Check at each stage boundary, while a build or review runs, before ending a turn, after a compaction, and whenever they say they answered.

**An idle session with items waiting schedules its own check.** Use a cron or loop where the harness has one, rather than waiting for the next message. Any check you schedule names the owner's page beside `STATUS.md`, or the page is left behind. For hours when no session runs, a scheduled headless pass checks instead (`references/owner-page.md` § A scheduled check without a session).

**An answer given in chat closes its item too.** A gate closes only when the answer is the go.

**Make Save trustworthy.** The page says Save is what you read and that nothing notifies you. On first use, quote one saved answer back. Put the link in every chat message that mentions the page.

## The rule that makes it work

**Update `STATUS.md` on every state change.** Do it when a job starts, finishes, fails or gets published, a decision lands, or something becomes blocked. Not "at the end", not "when asked": the moment it changes. A status file that is 80% true is worse than none, because it is trusted.

**Refresh the owner's page at each milestone, closed stage or phase, and new ask.** The owner reads status there, not in the chat, so a page that lags misleads them as a stale `STATUS.md` misleads you.

**After every status write, run `scripts/owner_headline.cjs` on it before you call the page current.** It prints the headline the owner now sees, from the page's own code, and warns about a field the page ignores, a state it doesn't know and an ETA that is missing or has passed. What you meant to write is not evidence of what the page shows.

**Read each new timestamp from the clock when you write it.** Use that reading in the status, the log and the owner's page.

**Keep status short enough to stay true.** If maintaining it is a burden, it is too detailed.

## Write down evidence, not just tasks

**Record measurements with their numbers and verdict, not the conclusion alone.** The highest-value lines are probe results, benchmark numbers, verdicts, costs, and "we tested X and it does not work". Losing task state costs a re-read; losing evidence costs money and credibility. You might re-run a paid experiment or restate a number from a summary and get it wrong.

**Record each stage's and phase's estimate beside what it actually took.** For a build, add a row to the product's one estimates table, which its agent instructions name, when each stage or phase closes. A row holds the estimate, where it came from and any scaling applied, the builder hours, and, once known, the wall-clock time until the owner could test it (builder, checks and deploy). A phase's row adds its review rounds, its findings (fixed and listed apart), added lines and the AI usage where the harness records it. Keep each row to figures and one cause; the story goes in the log. One table outlives each initiative's archived pair, so the next plan finds it (the `app-lifecycle` skill), and drift shows in it long before it shows in a calendar.

## Where to put them

**Keep one pair and one page per initiative, not per repository.** A repository with three unrelated efforts wants three; three repositories serving one effort want one. The initiative is the unit someone would ask a status question about.

**Archive an initiative's pair when new scope arrives after it is done.** An initiative is the scope the owner asked for, with every change made on the way, until all its phases have shipped. Until then its pair grows, and that is fine. When its last phase ships, mark it shipped in `STATUS.md` and on the owner's page. When new scope arrives after that, stop the old initiative's scheduled check and let a running pass finish. Close its items on the owner's page: record any saved answer against it, and carry forward only asks still open and work still queued. Then move `STATUS.md`, `LOG.md` and any `OWNER.md` into `archive/<date>-<initiative>/` beside them, never over an existing folder, and start the new pair and its page at once. The old page stays as the record of what shipped. Decide this yourself, since the archive can restore it.

**Keep files needed after a restart outside scratchpads and system temp.** Status, logs, scripts, tools and cited evidence belong in the repository or another persistent working folder. Keep sensitive operator files uncommitted and protected there. Cross-link from the log to the status, and from long-lived docs to both, so a fresh reader can resume.

## Reading them after a compaction

**Read `STATUS.md` first, then skim the last few decisions in `LOG.md`.** Verify that a process listed as running is actually running.

**Do not trust the file over reality.** Reconcile, then fix the file. A stale status caught early is a small problem. Trusting it blindly is how you report a job finished when it crashed an hour ago.

**Start a fresh builder session for each stage, never a new coordinator.** Every turn re-reads the session's whole context, so a builder thread resumed for days pays for those days on every turn; start each builder as the selected CLI's reference in the `delegation` skill says. The coordinating session runs the whole build and compacts. Rewrite `STATUS.md` when a phase closes; the coordinator reads it first after a compaction.

**A long-running coordinator reloads its skills.** A compaction can drop one without a word: Claude Code puts back the start of each skill, the last loaded first, until its budget is full. So load each skill the work runs on again at the start of every initiative and phase. A pack update doesn't reach the session either: Claude Code keeps serving the version it started with, and `/reload-skills` rereads that same version. Before each phase or new feature starts, and before a phase's closing gate, compare the version a loaded skill's folder names with the one installed. When they differ, read each skill the work runs on from the installed folder and run its scripts from there. That folder is the `installPath` in `plugins/installed_plugins.json` under the session's config folder: `~/.claude`, unless `CLAUDE_CONFIG_DIR` names another. Or ask the owner to type `/reload-plugins`, which Claude Code's docs say gives a running session the new version, then load each skill again and check its folder's version. If it is still the old one, the session needs a restart with `claude --resume` in its folder, on its host. Codex keeps each pack in one folder, so a Codex coordinator reads those skills again at that point instead.

## When NOT to use this

**Skip this for short sessions, single-shot tasks and one-context-window work.** The overhead is real and pointless there. Use it when a session will outlive its own memory. You can usually tell at the start from background jobs, queues, or a run measured in hours. A coordinator delegating even one phase to builders and reviewers qualifies, since the review rounds alone fill its context.

Each rule's origin, the case that taught it, is in `receipts.md` beside this file; read it when a rule's edge is unclear.

## How you can tell it worked

After a compaction, one read of the status board says what is running, what is blocked and on whom. Every line still matches what is on disk and what is running.
