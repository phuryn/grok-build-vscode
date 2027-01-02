# release-gate: receipts

Each heading is a rule from `SKILL.md` or a reference, with the case that taught it.

## On another stack, keep the principle and swap the mechanism.

The rules come from two kinds of product, named here only by kind. The web-app half — the bars, the preview, the promotion checklist, go-live, the verify probes, Netlify's edge — was learned on Next.js (App Router) + Supabase + Clerk + Netlify, with Vitest and Playwright, by several products (a live Q&A product, a monitoring product with worker boxes and edge workers beside its web app, and others). The client+backend half — any release as one logged checklist, the backend before the client, artifacts and store listings, issues — was learned on a remote-control product: a relay service with a web client, and an editor extension with desktop installers that drives a CLI agent (`references/runbook.md`). (Undated in the original.)

## Phase ends and deploying pushes require the full applicable gate.

- `2026-11-14`, an evals product: nine development deploys passed a gate with no `e2e` or `e2e:auth`. A promotion-only requirement left the missing browser suites outside the development bar. The owner made the applicable contract the default for stage ends and every deploying push, with narrower gates recorded in the plan.

## Close stages with coordinator checks, reserving the full process for phases.

- `2026-11-17`, the Claude Code team's account of how it verifies changes (Addy Osmani, "How the Claude Code team thinks about verification", claude.dev, 2026-11-16, read `2026-11-17`): each of 39 reliability checks has a trigger readable from a diff, the check, and the incidents behind it; a change runs only those it matches, usually 3 to 10. And: "If a change can modify the check that judges it, the check is broken." With the fresh review moved from each stage to each phase, the stage-end read is where a product's own checks run.
- `2026-11-16`, owner: "The exploratory look at the screens is done by the managing session, not by the session that built it."

## Keep building while the owner decides whether to try a preview.

- `2026-11-16`, owner: "Once you’ve reviewed everything and the phase is complete, I may look at the software and provide feedback … most of the time I’m not here, and that shouldn’t block coding agents."

## Every preview and go message names each suite that did not run.

- `2026-11-14`, an evals product: go messages listed passing unit and integration counts and clean reviews. Its coverage map repeatedly said signed-in browser flows were uncovered, but the owner never saw that gap in the go message.

## A host that deploys by CLI upload deploys the working tree, not a commit.

- `2026-11-01`, an evals product's first deploy: this skill and `environments` both assumed a host that builds from a git branch.

## Local scheduled jobs run a released copy that changes only at release.

- `2026-11-18`, A scheduled job for a desktop tool that writes to an external system's API ran unreleased working-tree changes against production. The job was repointed to a released copy that is updated only at release.

## Stamp every upload with its commit.

- `2026-11-03`, an evals product's worker stop and start script: each found only by running it. A stopped deployment stays in `activeDeployments` with status `SUCCESS` and `deploymentStopped: true`, and reading `environmentStagedChanges` creates an empty staged record (`{ patch: {} }`), so a "nothing staged" check ignores an empty patch.

## Read the exit code from the log, never the notification.

- `2026-09-17`, a visual sweep's log ended `VISUAL_EXIT=1` under an exit-0 notification.

## An inherited report is a claim, not evidence.

- `2026-09-16`, a verified-sounding handoff missed unapplied production migrations.

## The coverage map is written by whoever ran the gate, and by nobody else.

- `2026-09-16` and `2026-09-17`, blocked builder runs were reported in the coordinator's name with invented counts.

## A caveat is a claim about the world, and gets checked like one.

- `2026-08-25`, twice in one session: "never fired on a schedule" with nineteen scheduled runs on disk, and "still needs a live connect" with the token already saved.

## Use fresh Codex when no reviewer is named.

- `2026-11-18`, the owner moved builds and reviews to GPT-6.2 Sol at `xhigh` and made a fresh Codex session the default reviewer, replacing Grok.

## A product's first release runs all three audits on the whole repository.

- `2026-12-07`, an e-signature product's first release: whole-repository audits led to 14 fixes in code a 30-round review series had cleared, the one High among them. The owner made all three audits part of the first release.

## Commit each audit record once no finding above Low remains.

- `2026-12-07`, after an e-signature product's first release, the owner required a committed record of what each audit found and how it closed. The full reports stay local.

## The push applies nothing to the database.

- `2026-09-16`, three migrations were absent from production through a handoff that called the release verified.

## Unread means on.

- `2026-10-24`, a monitoring product: every push to its production branch drew the provider's check against the production project, and whether that run applied migrations was a setting nobody had read.

## Reach production through its connection string only.

- `2026-10-23`, a monitoring product: a review round observed `db push --linked --project-ref <production ref>` write to the linked project. On CLI 2.122.0, read 2026-10-25, a probe with dummy refs saw the typed ref used for the first request, so the precedence of that pair is not something to rely on across versions; a connection string names one database on every version.

## Agree once on early previews when setting up the test site.

- `2026-08-21`, a coding-agent client. Four review rounds missed loading screens covering the open conversation on reconnect. The owner saw it within a minute on a phone.
- `2026-12-28`, the same product's owner said early previews there already arrive without asking and he prefers it.

## Check new or rewritten landing, pricing, onboarding and teaching copy before previews.

- `2026-12-17`, an evals product's five-step practice went through two of the owner's test rounds without a newcomer pass. The owner caught an idiom ("jot down") and a "you" that could mean the example or the reader's own product. A group step never named the group, and explanations came after the options. One pass over 11 screens with two personas took about five minutes.
- `2026-12-17`, an evals product: newcomer passes shaped a rebuilt teaching flow, and the owner judged it better. A screens-only preview, built without reviews, surfaced seven problems missed by the newcomer passes, reviews and visual checks. Two options looked like the same choice. A button gave no destination. An example's name clashed with its story. Faint bold made the Formatted/Raw switch seem ineffective, and spacing beneath it was off. One of two compared labels was a badge and the other plain text. The practice skipped the method's first step. The owner said a person catches what reviews and visual passes miss, and brings experience and taste.

## Send the owner a preview after phase checks and any closing deploy.

- `2026-10-22`, a monitoring product: through a tunnel to `next dev`, its owner found six problems no review had — placeholder examples naming the owner's own app, guessed defaults such as `/api/health` and `$.db.ok` prefilled as if they were real, both free-tier locations in Europe, an image size limit, an accent color that did nothing visible, and a switch for a feature not built yet.

- `2026-11-16`, a live Q&A product: the owner placed the preview after phase tests and full review, while keeping early previews available on request.

## List changed flows as actions with their expected results.

- `2026-11-03`, an evals product's owner, meeting a placeholder landing: "Did you create legal pages, landing page …?"

## "Ready to test" means installed on every surface the owner holds, with nothing for the owner to do first.

- `2026-08-19`, the remote-control product: the owner tested two fixes against the previous night's build and had to ask whether they had been reinstalled.

## First prove the new build is the one serving.

- `2026-09-19` and `2026-09-21`, a live Q&A product: a chunk-hash probe that could never move, then a removal probe that could never reach zero.
- `2026-10-24`, a monitoring product: a release no page showed was proved by Next's build id on `/`, replaced 64 seconds after the push.

## An app deploy leaves other runtimes on their last bundle.

- `2026-10-23` and `2026-10-24`, a monitoring product: its probes ran a build without a new check type for a day while every monitor of that type alerted; a release that changed a shared module but no probe folder left every box behind; and a deploy from a detached operator checkout shipped the previous release while its status read current.

## Behind a CDN, prove on a path it never caches.

- `2026-10-24`, a monitoring product moving its status-page host behind Cloudflare: review rounds found its written procedure repointing DNS before the new host read ready, and calling the move done on a script the CDN could serve from cache.

## A deploy can change behavior nothing in your diff touched.

- `2026-09-17` and `2026-09-18`, identical edge configuration enforced, stopped enforcing, then enforced again.

## If a script exists for a step, use the script.

- `Undated`: A hand-rolled release once attached a staging build to the public release.

- `2026-11-05`, a VS Code extension: one command checks the branch, runs every gate and checks the tag is free, then packages, pushes, waits for CI on the pushed commit, tags, publishes the release with its changelog section and installs it, with `--dry-run` and a skip per gate; the version bump, the changelog and the second store's publish stay the owner's.
- `2026-07-27`, a hand-rolled package step shipped an extension that would not load.
- `2026-08-16`, a hand-rolled release attached a package built locally for testing — pointed at the staging backend by design — to the public release, where it sat for about four minutes before anyone noticed.

## Run each release as one ordered, logged checklist.

- `Undated`: A live Q&A product's release doc lists its no-go checks with their commands, a go/no-go paragraph ("Silence is not go"), the promotion commands with the production refs spelled out, and how to prove the release serves. A skipped gate is a recorded waiver. (No separate date in the original's `2026-11-05` release examples.)

## The backend ships first.

- `2026-11-18`, A build for a live Q&A product started before sessions agreed on the contract. The sessions went on to agree explicitly and pin the version of the identical contract file in each repository. When a response enum gained a value, the compatibility assessment missed that the client's parser would reject it. The backend change waited until the tolerant client was live.

## The branch a plugin or skill marketplace serves is production.

- `2026-11-07`, a skill collection: two commits pushed after a release's tag reached auto-updated installs within the hour, a skill rename among them, before their review had finished.

## Keep owner feedback in the phase currently in flight.

- `2026-11-16`, owner: "Once you’ve reviewed everything and the phase is complete, I may look at the software and provide feedback … most of the time I’m not here, and that shouldn’t block coding agents." The plan records untried phases; release go names them.

## A failure that was red before the release is still a failure

- `2026-09-14`, a live Q&A product promoted with two browser tests that had been red at the previous promotion too; its own record now says pre-existing failures still block promotion: fix them, re-run the full gate, finish the acceptance checks, then ask for the go.

## When the release changes a state every doc describes

- `2026-10-24`, a monitoring product: eight review rounds each found another line still calling production unbuilt; the fifth round's fix was the first swept by phrase, and three later rounds still found more.

## Every backlog entry whose revisit trigger this release fires is acted on, or re-set with a new trigger and the reason

- `2026-10-24`, a monitoring product: an entry triggered by "the first deploy" fired at five promotions in a row; each release record said *smoke: not run*, and nothing was built.

## Every open dependency alert is read and judged for reachability; their count never blocks.

- `2026-12-11`, a live Q&A product: alerts had been off on its private repository until its first public export raised 63. None of the 5 criticals was reachable; two alerts labeled high were, a server-action CPU denial of service and a validator's memory exhaustion on every request body, unseen for 50 and 71 days.

## Name every suite that did not run in the go message.

- `2026-11-14`, an evals product: go messages named only passing counts while its gate omitted both browser suites.

## Name every visible phase the owner has not tried in the go message.

- `2026-11-16`, a live Q&A product: the owner was usually away and wanted phase previews after checks without blocking the next phase.

## Silence is not go

- `2026-10-24`, a monitoring product: a go given on the owner's decisions page had to be typed again in the chat.

## Record each of these deploys, with the commit it was built from

- `2026-10-24`, a monitoring product: a handoff said development's probes ran the new check code, which was true, but no log line said so.

## A vendor component rendered in the browser

- `2026-10-24`, a monitoring product's pricing cards.

## Its data is readable

- `2026-11-07`, a live Q&A product: its adoption pass found a paid feature advertised on Free and production's gated features left unverified because the table needed a browser.

## Sell only what runs.

- `2026-10-23`, a monitoring product: review rounds found an alert delay, maintenance windows, a third check location and CSV export sold as part of the paid plan, and the terms promising locations, all unbuilt.

## The flag flips the day the thing goes live

- `2026-10-24`, a monitoring product: the day its production checks started, the site still said checks had not started, and the go-live check was first found failing only after the push.

## The host's deploy check reads only what a deploy breaks: configuration and the database.

- `2026-12-04`, an e-signature product: a review round found its deploy check on a `/health` that answers `503` when an email is 15 minutes overdue.

## Never ship a new fail-closed guard in the same change as the product it guards.

- `2026-09-16`, an exact-commit CI guard needed six secrets that did not exist.

## The build is deliberately not gated on hosted CI.

- `2026-09-16`, the tested CI guard and workflow remained unwired and had never run.

## Each runtime has its own way back, planned before it is needed, and a rollback never rehearsed is named in the go/no-go

- `2026-10-24`, a monitoring product: none of its rollbacks — the app, the schema, the probe boxes, the status edge, the workers — had been rehearsed.

## A suspected leaked key:

- `2026-10-24`, a monitoring product: after a rotation, one worker was found still holding the old identity-provider key.

## Per-branch values are deploy contexts, and every plan has them; scopes are another feature.

- `2026-10-23`, a monitoring product created both its sites through Netlify's API, which ignored `skip_prs` and `allowed_branches`.

## Declare the Next.js adapter explicitly for a site linked through the API.

- `2026-12-03`, an API-linked site for an e-signature product reported ready without a Next.js handler. `GET /` returned the host's 404. The explicit adapter declaration fixed the deploy.

## Choose the functions and database regions together.

- `2026-12-03`, an e-signature product's database was in Oregon and its functions ran in Ohio. First byte took 1.6–1.9 seconds. The measurement did not isolate the effect of the regions. A region change on the Starter plan returned `422`.

## Send large uploads directly from the browser to private storage.

- `2026-12-03`, publishing an e-signature product exposed a design that buffered files up to 25 MB. Its hosted check passed with a 17.9 MB PDF after the download redirect was fixed.

## Enforcement lags by up to ten seconds

- `2026-09-14`, a live Q&A product's first smoke: the first `429` arrived at request 78 for a limit of 60, and at 620 for 600 — the lag, not a wrong number.

## Every awaited action goes through one client helper

- `2026-09-14`, a live Q&A product's edge-rule stage.

## Read the Netlify-set client IP wherever the app uses it.

- `2026-12-03`, a static audit of an e-signature product found that its signing evidence recorded the leftmost `X-Forwarded-For` value. The defect had survived independent review rounds.

## Store a daily keyed hash, never the address

- `2026-10-01`, a live Q&A product's anonymous start limits.

## treat it as unverified

- `2026-10-07`, a live Q&A product had not yet seen `after()` work on a deploy (a usage log).

## Re-run it after every deploy, not only the one that added the rules

- `2026-09-17` and `2026-09-18`, a live Q&A product: identical edge configuration enforced, stopped enforcing, then enforced again, with no diff to explain it; the likeliest cause is the unpinned adapter.

## Give every such target a nonempty query of its own, and pin that in a unit test

- `2026-09-22`, measured on a live Q&A product's production: a fresh third-party install looped through ten `307`s until the target carried its own marker.

## Run local previews of finished phases from a worktree at the phase tag.

- `2026-12-03`, an e-signature product's preview server stopped or broke with each build in the builder's checkout. The preview stayed up from a separate checkout at the phase tag.

## Run the real journey on the test site before the owner's phone preview.

- `2026-12-03`, a hosted development check on an e-signature product used a 17.9 MB PDF. It went from sender upload to phone signing and verified the downloaded PDF's hash.

## The procedure is one ordered list in one place.

- `2026-09-27`, the remote-control product: the procedure had been spread over five files and was being run from memory. A month earlier, two patch releases went out without the independent review, because the file that required it had silently stopped loading and nothing announced its absence.

## A script the release calls refuses what it does not read.

- `2026-10-24`, a monitoring product's operator CLI: `deploy --dry-run` deployed development's worker for real, because the option was ignored; one allow-list shared by every command let `--project-ref <another project>` through to a command that deployed its own checkout's environment anyway; an unknown `--name=value` was echoed in the refusal, so a pasted connection string would have printed its password; and the edge's status command said "command failed" exactly when the edge was not ready.

## The version is a patch unless the owner said otherwise.

- `2026-08-24`, a minor was spent on a running count added to an existing indicator.

## Name the cheap models up front.

- `2026-10-13` to `2026-10-18`, three releases in a row rediscovered that a cost guard refusing an unnamed model makes every capability read *not exercised*.

## When the version of the vendor tool the product drives changed since the last release, run the full live suite, not the partial one.

- `2026-09-28`, the remote-control product: a partial run was clean after triage, and the full run inside the release script then stopped on an event kind only a later scenario emitted — a whole release cycle lost.

## A round that ran out of turns and reported nothing is a failed round, not a clean one

- `2026-09-28`, a two-commit fix review exhausted a 60-turn default and exited 1 having reported nothing.

## Before hardening anything a round calls a security boundary, write one sentence: if this is wrong, who can do what, and the damage is what.

- `2026-08-10`, the remote-control product: "archived projects should not be reachable remotely" was treated as a permission against the owner's own signed-in device. Seven implementations and six rounds produced thirteen findings, seven High, each introduced by the previous fix, with machinery in the session lifecycle. The owner asked whether this optimized for 0.1% of users; the replacement — a filter on what a remote is shown — removed 331 lines.

## Re-read the public marketing copy against what ships

- `2026-07-30`, re-reading public marketing copy against what ships, including pricing promises.

## Then one independent docs round, with one question: which sentences assert behavior the code does not have?

- `2026-09-11`, the remote-control product: the round found two false claims in user-facing copy, both past the author's own read and a green suite. One of the two had been restated, in new words, from the sentence it replaced.

## Check its premises, not only its status

- `2026-08-22`, three entries found stale in one morning, one of them a fix that came within a brief of being re-implemented.

## A leak check on the outgoing range, when a public repository must not carry something

- `2026-08-11`, a new untracked fixture carrying a private repository's name passed a pre-staging diff check and sat in public history until the next commit's check caught it.

## The pattern is a backstop; read what you are about to push

- `2026-08-22`, the pattern of the day passed a commit naming an unannounced surface in merchandising language.

## A release with several artifacts is finished only when every one is attached.

- `2026-08-09`, a release shipped with only the extension package attached, because the first of two installer dispatches had run.

## Publishing is not availability.

- `2026-09-02`, the VS Code Marketplace took about ten minutes to show a publish, and its `lastUpdated` did not move meanwhile, so an agent reported a successful publish as failed.

## Put a date on every store submission to check it by

- `2026-12-23`, one product's resubmitted add-on had waited 45 days unanswered, while its site promised the new version's feature.

## Deferred deletions only once the store serves the new version.

- `2026-08-07`, a release left alt text and a broken-image icon on a registry's listing because only the repository README was updated.

## When the product updates installations already in the field, getting the release onto them is part of the release — and verified by reading the installation, never the rollout tool's summary.

- `2026-09-03`, every installation reported armed and every one still ran the previous build hours later, the owner's included, which kept reproducing a fixed bug.

## A machine set up by hand is not evidence about the image you ship.

- `2026-09-25`, a newly supported agent reached the desktop and never the cloud image.

## A public comment describes nothing unreleased in the present tense.

- `2026-09-25`, a comment said a defect "is fixed" while the fix was committed and unreleased; the reporter tested the release they had, still saw it, and from their side it was the third claimed fix that was not there.

## A reopened issue means the fix addressed a different cause.

- `2026-09-16`, a fix for a setting that "snapped back" was right for a cause the reporter did not have.

## When merging a contributor branch, read the diff — never take `--theirs` wholesale on shared docs.

- `Undated`: One merge reverted three sections of the test and architecture docs, each fix clobbered again by the next conflict resolution.

## Settle an app store's rules before building the store app.

- `2026-12-23`, a desktop-and-phone agent product went live on Google Play with a Capacitor shell.

## Read the policies for features the app must have, not only forms you must fill.

- `Undated`, on submission day the desktop-and-phone agent product discovered the in-app AI reporting requirement. It took about three hours to build, plus a review and an email provider.

## Know that Capacitor's docs call `server.url` and `allowNavigation` "not intended for use in production"

- `Undated`, the desktop-and-phone agent product shipped with both `server.url` and `allowNavigation` and Google approved it.

## In the Play Console, save part-way through long forms and never scroll sideways.

- `2026-12`, Chrome's swipe back dropped an unsaved form in the Play Console.

## Turn managed publishing on before submitting, and plan for it not to hold.

- `Undated`, the desktop-and-phone agent product’s first approval did wait for the Publish press. It had been on internal testing for two weeks, which may be why.

## The site's store links sit behind a switch, turned on once the public listing answers.

- `2026-12-23`, the public listing answered about four minutes after Publish, while the store’s own search took longer.

## Give the owner a range for the review, not a date.

- `Undated`, the first review took about three days, and Google's dialog said typically within seven, sometimes longer.

## A public page without app logic takes a short path, whatever the size of the change.

- `2026-12-27`, a live Q&A product: its landing page's release ran the app's whole suite. The owner asked "why we need tests of the app when the landing page didn't touch those areas?". On `2026-12-29`: "Fixing a copy or replacing an image is easier and could follow a simplified path", then "User guides, pricing pages, landing page, etc. none of this typically involves risky updates".

## A fact check, which is not a review.

- Two review rounds of the same product's landing copy found sentences that promised more than the code did, so the short path keeps a check of every changed fact.
