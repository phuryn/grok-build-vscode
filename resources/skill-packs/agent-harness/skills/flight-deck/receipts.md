# flight-deck: receipts

Each heading is a rule from `SKILL.md` or its references, with the case that taught it.

## Put the quick status, the decisions and anything to see first.

- `2026-12-26`, the owner, reading an agent product's page on a phone: "the most important thing for a person is quick status + decisions to make + when there's something to see". The page showed every phase, three lists and eight cards before the line saying nothing was needed. The owner asked for "phase x/y + ETA till everything built", the release left out because it "needs my go", and the rest behind a "more" link.

## Each initiative has its own page and its own link.

- `2026-12-26`, the owner, on the tabs a page had for several pieces of work: "I never understood those tabs anyway", and "This has never worked. I'd rather keep separate artifacts for each initiative." The tabs had shipped on 2026-11-06.

## Give each milestone its duration and, until it is done, an ETA.

- `2026-12-20`, a desktop-and-phone agent product: a stage estimated at 5 to 7 hours closed in 44 minutes, and the owner's page kept the next stage at 9 to 14 hours until the owner asked; it took 94 minutes.
- `2026-12-26`, an agent product: its page listed seven steps, and none of the three still ahead had an ETA. The durations read "on dev 25 Dec 22:19" and "your go". The page then hid the whole ETA column, and the owner noticed first: "I see no eta". The page now says "No ETA yet" on each such step.

## Read each new timestamp from the clock when you write it.

- `2026-11-18`, The coordinator of a live Q&A product twice corrected estimated log times that ran ahead of the machine clock. A status report built from the log would have repeated them.

## Give the owner a short status and only asks that need them.

- `2026-10-21` to `25`: The owner's-page rules come from a monitoring product built in this period, where the owner ran the whole build from such a page.

## Put RESUME first, with the work's location and how to resume.

- `2026-11-06`: with several areas in flight, an owner asked for this because finding where a piece of work stood meant hunting through old sessions.

- `2026-12-26`, an e-signature product: its status file still gave 14 December as its time while it was appended to until the 26th, and nothing in it said the work it was named for had shipped. Hence the line with the name, the state and the time.

## Before building it, open `references/owner-page.md` (the data, publishing, the loop) and `assets/owner-page.html` (the page you copy).

- `2026-10-27`: of two sessions that ran this skill the same day, one read only this file, called the page overkill for a test, and built it only when the owner asked for it as an artifact.

- `2026-12-14`, the owner noticed sessions checking their artifacts' renders at several widths and themes, and polishing pages built only to report or ask. A page reporting the work's status, never a product's own status page, only has to be readable; a proposal for a new product or a larger initiative stays polished, since the owner shares those with readers and organizations share them with stakeholders. The Artifacts tool's own guide asks every page to look like a studio's work, which is the push this rule answers.

- `2026-12-26`, the owner asked for the design rules on this page itself, once, since every project's page is a copy of it. Six lines about Save had stood above the status even with nothing waiting, asks sat below a half-empty board, a link in a board note couldn't be tapped, and the page claimed "0 things wait on you" while it was still loading. A page built from an older copy gets the fixes when it is republished.

## A progress report starts here.

- `2026-11-01`, an evals product: asked for a deck of the progress and open decisions, an agent built slides from nothing, and the owner corrected it: the flight deck is the core way to present where the work stands.

## Ask only for a decision, a go or an owner-only task.

- `2026-10-24`: one item asked the owner to create database logins, which the agent then made itself. The owner's reply: "I'm not sure what you need… should I put it where exactly?"

## Ask in chat only what the next step cannot proceed without.

- `2026-12-07`: an e-signature product's go-live asked the owner seven things in chat, and only two blocked it: the production database credential and the go. The owner, on a phone across several projects, asked for the rest on the owner's page.

## Each item carries everything needed to answer it.

- `2026-11-03`: "the curl loop from my message of 1 Nov" was gone two days and a compaction later.

## Check every step against the product before it goes on the page.

- `Undated`: A checklist sent the owner to open an incident with a button the product doesn't have.
- `2026-11-20`: in one build of an agent product, four wrong premises reached decisions the owner made: CLI facts credited to the server the product installs (a stage was rescoped and another added), a misread of a competitor's behavior, a usage source its provider refused with a 403, and a misdescribed credential. The coordinator had checked its steps, not its facts. A first version told the agent to check each fact live or at its source. Two review rounds running found the checking itself did harm: a key read into the transcript, a token on a command line, a ping to a production heartbeat that hid a missed run. So the facts are labeled instead, and the owner decides whether an assumed one needs a check.

## A go typed on the page doesn't clear your harness's permission check for a one-way door.

- `2026-10-24`, a production release.

## Delete the item and answer once you have read the answer.

- `2026-10-24`, the owner: "I don't need answers when something is done." Replies left on finished items had left him not knowing what to do with them.

## Check at fixed points, because nothing notifies you when they save.

- `Undated`: Answers the owner never mentioned were caught only this way.

## An idle session with items waiting schedules its own check.

- `2026-11-03`: six answers saved at 17:35 were read nine hours later, when the owner asked whether the page was up to date.
- `2026-12-23`, an agent product's mobile apps: four of a session's scheduled prompts led to a change of state. The one that named the owner's page got it updated within a minute. The three that didn't left it wrong for 33 hours, for 80 minutes, and for good. For those 33 hours the page said a store was still reviewing an app it had already approved.

## Make Save trustworthy.

- `2026-10-22`: The owner asked "Can you really read my answers?"
- `2026-10-23`: "What was the url of the artifact".

## Keep files needed after a restart outside scratchpads and system temp.

- `2026-11-11`, an evals product's owner asked to verify key flows when built without repeating costly screenshot reviews. The session kept one-off scripts in its scratchpad. A `2026-11-14` restart deleted them, every evidence file the status cited, and a kept development token. The durable response is a committed flow test rerun by the gate, with status and evidence stored where a restart cannot delete them.

## Record each stage's and phase's estimate beside what it actually took.

- `2026-11-20`, an agent product (an editor extension, its relay and a phone client): none of these numbers existed until a review of build speed computed them from git, the build logs and the session transcripts. One stage's round count was first questioned at its ninth round.
- `2026-12-20`, a desktop-and-phone agent product: a plan took a research note's 5 to 7 and 9 to 14 hours for two stages, which the builder finished in 44 and 94 minutes. The stages after the first kept their estimates until the owner asked. Its earlier decks showed builders at 0.07 to 0.6 of their estimates, recorded in about 20 initiative logs that a new plan did not open.

## Start a fresh builder session for each stage, never a new coordinator.

- `2026-11-20`, the same product: re-reading context was 55%, 71% and 85% of three sessions' usage. A builder's turn cost 39.5k input-token equivalents on a day at 347k tokens of context and 23.1k at 178k, and the context alone accounts for 88% of that gap (computed from the transcripts, a cache read weighted at a tenth of an input token). Whether a fresh session needs more turns for the same work was not measured.
- `2026-12-04`, owner: the rule said only "a fresh session", and two of those three sessions were coordinators. An e-signature product's coordinator read it as itself and started a second coordinator at a phase close, the first time the owner had seen one do so. The owner keeps one coordinating session, which compacts, and starts fresh builder and review sessions.

## A long-running coordinator reloads its skills.

- `2026-12-26`, observed in transcripts, Claude Code 2.1.357: an e-signature product's coordinator loaded this skill on `2026-12-13`, moved to a new transcript file, and compacted eleven times in two days. After each compaction four skills came back and this one did not. On this machine a long skill came back as its first 20,000 characters and a note that it was cut; two just above that, of 20,659 and 23,396 characters, came back whole. Claude Code's documentation gives 5,000 tokens a skill and 25,000 for all of them, the last invoked first (read the same day). This skill had said that a session keeps its skill text through every compaction.

- `2026-12-13`, an e-signature product's coordinator, running since `2026-11-30`, applied this skill as loaded that day: "Start each phase of a long build in a fresh session", replaced on `2026-12-04`. It started a second coordinator for a new feature, and the owner stopped it. The same day this collection's maintaining session invoked the skill afresh and got a copy two days and 24 commits old, from a folder Claude Code keeps beside the installed one. In the coordinator, the owner's `/reload-skills` changed nothing: the skill still loaded from the old folder.
- `2026-12-13`, observed: Claude Code kept serving a session the pack version it started with, and `/reload-skills` reread that same version.
- `2026-12-27`, read in Claude Code's plugin docs (CLI reference): an updated plugin loads in the next session, or after `/reload-plugins` in a running one. Not yet seen working by the author.

## Archive an initiative's pair when new scope arrives after it is done.

- `2026-12-13`, owner: a coordinator that runs for days takes one initiative after another, and nothing said when its status and log end, so both would grow for as long as the session lived. The owner asked that a finished initiative's files be archived and the next started fresh. An initiative ends only when its scope, changes included, is built and new scope arrives; the agent decides rather than asks, since an archive can be restored.
- `2026-12-26`, an e-signature product: twelve days of new work ran on a shipped initiative's pair, and the page showed "Phase 1 released" throughout. Marking it shipped lets the next ask, or the launcher, see that the pair is used up.

## Refresh the owner's page at each milestone, closed stage or phase, and new ask.

- `2026-12-13`, owner: coordinators of builds the owner had not asked a status board for often never showed the owner's page. The owner wants status kept there on Claude, refreshed at each milestone, each phase completed and each new question.

## An answer outlives its item unless you delete both.

- `2026-10-25`, 27 orphaned answers were found under items removed days earlier.

## A page that still holds several initiatives is split.

- `2026-12-26`, between the first check and the publish, an owner saved three answers, two on items already copied.

## An answer given in chat closes its item too.

- `2026-10-24`, observed: an item left open after the owner answered it elsewhere was the most common stale line.

## After every status write, run `scripts/owner_headline.cjs` on it before you call the page current.

- `2026-12-29`, a live Q&A product: for three hours, while two releases shipped, its owner's page showed one phase as late. The session had written `phase`, `progress` and a state "current", none of which the page reads beside milestones, and told the owner the page was up to date without looking. Run on that status, the script prints the late headline and warns about all three.

## Give every release that changes the app its own row.

- `2026-12-29`, the same page: two small releases had shipped on a standing go and the owner couldn't see them. The owner: "when we release after each phase, Id like to see this release as a position meaning something has changed and we have this in production", and "Phase done isn't clear enough it ended with a release".
