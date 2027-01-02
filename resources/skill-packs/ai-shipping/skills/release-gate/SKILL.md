---
name: release-gate
description: "Before 'push it', 'ship it', a deploy, release or go-live, 'put it on Google Play', or calling a stage done: the gate, the owner's preview, go/no-go, promote, prove it serves, roll back."
---

# Release gate — how a change ships

A release is a decision: **the owner says go; the agent supplies the evidence.** This skill defines the evidence needed at each shipping step, the promotion procedure and how to prove the reviewed build serves.

**The product's own instructions come first.** Use its named branches, gate, backlog and record files, taking these rules as defaults where its instructions or release doc say nothing.

**On another stack, keep the principle and swap the mechanism.** Each rule states its principle first and the stack's mechanism second. The web-app rules were learned on Next.js (App Router), Supabase, Clerk and Netlify, with Vitest and Playwright. The client-and-backend rules were learned on a relay service with a web client and an editor extension with desktop installers (`references/runbook.md`).

## Two branches, named once

**Name the product and production branches in the release doc.** Write their real names there at the first push, and nowhere else.

- **Land stage work on the product branch.** Its default name is `<product>`.
- **Move the production branch only by fast-forward after release approval.** The host deploys this branch to production, with `<product>-prod` as its default name. Require the local gate, independent review and owner's go first.

**A product branch push saves code and builds nothing by default.** Disable automatic builds from it and read the setting back. Keep production values off the site until the product branch is pinned to development and the production branch exists. Apply `environments` for the mapping.

When uploading a working tree with a host CLI or releasing code used by a local scheduled job, open `references/deployments.md`.

## The product's records

**Keep the release's evidence in the product's existing records.**

When setting up the release records or matching their names and scripts to your product, open `references/records-and-audits.md`.

## Stage and phase close

**Phase ends and deploying pushes require the full applicable gate.** Apply `test-harness` to compare the script with its suite contract. The owner decides any narrower set; record the choice in the plan with its reason and revisit trigger.

**Close stages with coordinator checks, reserving the full process for phases.** The coordinator runs touched and new tests, or checks a builder's evidence of them (`delegation` § When it comes back), and confirms changed journeys' end-to-end specs. Tests and corrected docs land with the change. Read the diff and run the router rows it matches (apply `agent-instructions` for those checks). An edited test, gate script or instruction file needs its reason, so a change cannot loosen the check that judges it. For screens, the coordinator takes a quick look at the running result, at phone and desktop widths and both themes when two exist. The builder never substitutes for that look. A stage owes no mandatory full gate, fresh review or `document-app` check. Mark its plan line done when its done-when holds from the coordinator's evidence, or write what keeps it open.

**A change confined to wording, labels or links may skip the round, with the owner's agreement.** Propose it for a phase or deploying push only when logic, data, permissions and contracts stay the same. Copy that makes a factual claim keeps its round: what the product does, a threshold, a citation, how a method works, legal text. Apply `independent-review` for the author's checks of the copy pins, lint or typecheck, and rendered text in both themes. The full applicable gate and production promotion review still run.

**A public page without app logic takes a short path, whatever the size of the change.** Landing, pricing, user guide and comparison pages are examples. What a change touches decides its risk, not how many lines it has. Agree on this path with the owner once, and record it. The page's copy, images and layout then skip the review round and the whole-app suite. Wherever this skill names the wording exception, this path counts too. It takes:

- The build or typecheck, and the tests that read the changed files.
- **A fact check, which is not a review.** It asks whether the page is true; a review looks for bugs in code. Check each changed fact against the code or the plan settings, and a competitor's fact against its own page.
- A look at phone and desktop widths, in both themes, to confirm nothing broke. A new or changed layout also gets its design checks (`ui-design`).
- The `newcomer-check` skill for a new or rewritten page. A fixed sentence or a replaced image needs none; a rewritten instruction in a guide does.
- The deploy check (§ Verify), and the owner's go where production needs one.

The full process stays for a change that reaches past the page: a shared component, the kit's CSS, sign-in, checkout or plan settings; a price or limit that changes, not only its wording; or a changed promise in legal text. A push that carries anything else owes what that needs.

**The short path reaches production only when everything unreleased is public-page work.** At that promotion its checks stand in for the full gate and the independent review, and the commit they ran on is the cleared one. Record both boxes as "short path" with that evidence. Every other precondition and the owner's go still hold.

**Finish phase checks in order before the closing preview.** A test site update under § The owner's preview may precede review. It cannot close the phase. Review each phase separately, never several together.

1. The coordinator runs the full applicable gate on the finished phase.
2. The coordinator explores added or changed journeys and checks affected screens as rendered. Apply `ui-design` § Complete phase visual checks. For a new or materially changed journey, a kit change or an owner request, also run the screenshot critique and scored audit. Fix visual defects before the review series.
3. For each new or materially changed journey, apply the `newcomer-check` skill. Fix findings above Low before the review series and list the Lows.
4. Apply `document-app` in check mode. It reports disagreements without rewriting docs. Then correct what the phase changed in the product's brief: use cases, and any competitive position or score it touched.
5. Apply `independent-review` to the whole phase and run fresh rounds until the bar holds, subject to the wording exception above. List Lows for the owner. If a fix followed the last full gate, rerun the full gate on the cleared state. A resulting fix needs another fresh round. Earlier phase series never replace the first release's whole-product review.
6. Push only the cleared snapshot to a deploying branch. Keep stage commits local or on a non-deploying branch until then. An advisory stage round can overlap the next build for migration, authorization or money risks and clears nothing.
7. Send the closing preview (§ The owner's preview). Name the state shown and how it cleared the gate. Record whether the owner tried each visible phase separately from completion.

## Deploying pushes and production promotions

| Moment | What it owes |
|---|---|
| A push to a branch that deploys | The full applicable gate and a clean independent review round covering everything the push adds, subject to the wording exception in § Stage and phase close. **The push closes that round.** For a development deploy, apply pending migrations to development first. Production preconditions apply only to promotions. **"Just push it" is a go for the push it names**: name back, in one line, any of these still open rather than pushing past it. |
| **A promotion to production** | Every precondition (`references/checklist.md`), then the go/no-go, the promote and the verify. **Going live is the first promotion** (`references/go-live.md`). |

## What counts as evidence

- **Read the exit code from the log, never the notification.** A background wrapper can report exit 0 when its inner command failed, so read that command's code rather than the notification.
- **An inherited report is a claim, not evidence.** Run the gate yourself before repeating a count, and take the release subject from git.
- **The coverage map is written by whoever ran the gate, and by nobody else.** A builder records its actual runs and their limits. Read every line it adds. Keep a builder's line, red or green, once you have checked its log (`delegation` § When it comes back), and write the full gate's evidence from your own run, rather than editing its numbers. Apply `test-harness` for the map's format.
- **A delegated diff is unreviewed code.** Read it before believing it. Apply § The owner's preview for an early test site update. Otherwise require independent review before shipping or deploying, subject to the wording exception. Keep product decisions, review-finding acceptance and stage-completion judgment with you. Keep operational changes too: deploys, applied migrations, pushes, workers, provider settings and secrets, including development, plus production credentials. Builders run development suites within their brief's boundary. Apply the `delegation` skill for these boundaries, including its Codex reference when Codex builds.
- **What was left out is stated, not hidden.** Record preconditions the owner waives as waived, never ticked as completed.
- **A caveat is a claim about the world, and gets checked like one.** Before saying something has not happened, was not tested or still needs doing, find where its evidence would live and look. Caveats can sound humble enough to escape verification, yet wrong ones still cost the owner's time.
- **The gate is the exit code, not the printed counts.** Printed passing counts can accompany exit 1 (`test-harness`).

## The independent review — mandatory at every release

**Review before every deploying push and again before production promotion.** Apply this however small the change and however green the gate; only the wording exception in § Stage and phase close skips a deploying push's round, and only its public-page short path also skips a promotion's. Before every round, apply `independent-review` § Reviewer selection and isolation and § Running it for its wrapper, selection, fallbacks and failed-round evidence.

**Use fresh Codex when no reviewer is named.** Prefer a qualifying product-named reviewer or recorded fallback. Otherwise use the wrapper's available reviewer without asking. A fresh session of the builder's family can serve when other families cannot. Record the reviewer, why it ran and anything left enabled.

When reviewer CLIs cannot run, open `references/checklist.md` § Manual review before clearing the release or deploying push.

**Compute review subjects from git and repeat until the bar holds.** Cover the whole unreleased range in round one, then only changes since the last round, with everything else as context. Fix what the bar names, rerun the tests each fix touches yourself or check a builder's evidence of them (`delegation` § When it comes back), then review again. Apply `independent-review` for full gate timing and recording accepted Lows. Stop only when the round has no INTRODUCED finding above Low after `independent-review` § Triage, and no High or Critical of any age remains open. Put pre-existing findings in the backlog with a reason and revisit trigger. Fix High and Critical now, regardless of age.

## Static audits

**A product's first release runs all three audits on the whole repository.** The audits catch defects the review can miss. Apply the `static-audit` skill for security, performance and legal checks after the independent review series meets its bar, as extra steps, never instead of it. Give audit fixes a fresh independent review round.

**Later releases propose the audits and run them on request.** Scope them to the release's changes, or the whole repository after a large refactor or when the owner asks. Record declined passes as declined. Exact scopes are in `references/checklist.md`.

**Commit each audit record once no finding above Low remains.** Each run gets its own dated file in `docs/audits/`, named as `references/records-and-audits.md` gives. A legal finding the owner accepted as a dated risk does not hold it back before its close-by date; no security or performance finding can be accepted that way. Fix or backlog Lows and keep full reports in gitignored `reports/`; the committed file, not the report, is the record. Open `references/records-and-audits.md` for the record and before doc checks or acting on audit recommendations.

## Migrations: never rely on a push to apply them, or not to

For a product with migrations, open `references/migrations.md` before a test site update, deploying push or promotion. Check the integration, the ledger and what must be applied first.

## The paid-launch check

**Sell only what runs.** Every selling or promising surface reads the same launch list. Require its separate, non-skippable test to pass on the exact commit before production billing exists and at every promotion. Flip an area's flag and update its claims in the release that makes it live. The list, its consumers and the test are in `references/go-live.md` § The paid-launch check.

## The owner's preview

**Agree once on early previews when setting up the test site.** Get a yes before the first public address and before each tunnel. When a phase's screens run and its tests pass, update the agreed test site and tell the owner without asking again. Never show a failing version or change the site while they test. Keep review and the next work moving in parallel. An early fix can save a review round.

**Check new or rewritten landing, pricing, onboarding and teaching copy before previews.** Any other public page counts, a user guide or a comparison page included. Apply the `newcomer-check` skill before any such stage preview, even when the owner defers reviews and tests. Find what tests and screenshots can catch yourself. An owner can still spot unclear destinations, look-alike choices and gaps in framing, and judge matters of taste. Apply `references/preview.md` for every early look, including requests. In one line, name the version, changes since their last look, what to try and which phase review is unfinished.

**Send the owner a preview after phase checks and any closing deploy.** Name the reviewed state it shows, or the state cleared under the wording exception. Give a link and a short list of what to try, including the look review. Ten minutes using the product catches what reading code misses.

- **List changed flows as actions with their expected results.** For example: "Upload a 6 MB photo as the logo: the page shows it sharp." Then state missing or unverified work and unbuilt features, naming the stage that brings each. This keeps the owner's review focused on what exists.
- **Every preview and go message names each suite that did not run.** Counts alone can imply the running app and real sign-in were tested. For example: "Unit and integration passed; `e2e:auth` did not run: development test mode is not configured." Name the reason and what brings each run back, even when the coverage map already records the gap.
- **Link the test site when it shows the change.** Otherwise use `references/preview.md` § The preview link. Before the owner tries the test site by phone, apply § Hosted development check in that file.
- **Keep owner feedback in the phase currently in flight.** Fold feedback that arrives before the series into the phase before review starts. Make later feedback stages of the phase in flight and review fixes like any other change. Fix feedback and review findings together. The owner decides product questions. The reviewer judges correctness. Track whether each visible phase was tried. Stage 3's explicit sample-data click-through remains its done-when; one link and list fulfill that request.
- **Keep building while the owner decides whether to try a preview.** Silence approves nothing. Only the release waits for a go. Design direction, artboards, options, legal text and release go remain owner decisions. The release go message names every visible phase the owner has not tried.
- **"Ready to test" means installed on every surface the owner holds, with nothing for the owner to do first.** When the change reaches an installed app, an extension or a phone the owner uses, open `references/preview.md` § Promotion and installed surfaces before sending the link.
- **Explore changed screens and affected shared surfaces at promotion.** For a go-live or broad UI change, or a preview on an installed app, extension or phone, open `references/preview.md`.

## Verify — the build serving is the one you reviewed

Commands and the record are in `references/checklist.md § 4`.

- **First prove the new build is the one serving.** A failed build can leave the old deploy serving, letting checks pass against old code. Find something the diff adds and something it removes, then check both in production's response. A cache holding two builds can serve an addition, while a removal rules that out.
  For content probes or a build that changes no served bytes, open `references/deployments.md`.
- When the deploy serves code that reads a database, leaves other runtimes on separate bundles or changes a host's settings file, open `references/deployments.md` for the schema, runtime and settings checks.
- **Deploy production only from a clean checkout at the release branch's tip.** Make every production deploy and status command refuse any other tree. The test site deploys from a clean checkout of the tested commit, and its command refuses a production target. A promotion does not move an operator's checkout, and "current" compares only with the tree running the check.
- When a CDN sits in front of the origin, or the origin is moving, open `references/deployments.md`.
- **A deploy can change behavior nothing in your diff touched.** Reverify hardening controls after every deploy. The local gate has no edge. An unpinned host adapter is an untracked release input. When behavior changes without a diff, check versions before changing code. **A transient control is worse than an absent one.** Its passing run is the one you quote.
- **The smoke runs last.** Edge limits can refuse your own address for a minute.
- For a deploy touching sign-in, sessions, ownership or entitlements, or a release with an installed client, open `references/deployments.md` for the canary and installation checks.
- **Tag after the checks, never before.** Record the results with the release. When it ships an initiative's last phase, mark that initiative shipped in its `STATUS.md` and on the owner's page.

## Any release, not only a web deploy

**Run each release as one ordered, logged checklist.** This includes packages, extensions, installers, store listings, and clients with backends. Log each step's command, pass and evidence in the release plan (`references/runbook.md`). Record every skip with its reason; correct a faulty list in the same pass.

- **If a script exists for a step, use the script.**
  When running or writing a release script, open `references/runbook.md` § One list, run with a log.
- For a client with a backend, or a shared contract across repositories, open `references/runbook.md` § C.
- For release artifacts or a store listing, open `references/runbook.md` § D.
- **Settle an app store's rules before building the store app.** The account type, a required feature or the reviewer's account can each cost days. To put a web app in Google Play or the App Store, open `references/store-app.md`.
- **Nothing unreleased is described in the present tense.** Describe it as future work.
- Before closing an issue whose fix ships through a store, open `references/runbook.md` § E.
- For a public ref, generated listing or contribution going out in the release, open `references/runbook.md`.
- When a plugin or skill marketplace serves a branch, open `references/runbook.md` § The marketplace branch before pushing.

## Never

Force-push the production branch · promote with an unapproved suite omission, a stale doc, or an unrun local gate (on the public-page short path, its checks are the gate) · run any authenticated smoke with a real user's credentials · test against production data · apply a migration through an MCP server or the dashboard · link the database CLI to any project · deploy a production runtime from a checkout that is not the release tip · hand-roll a step a release script encodes · infer a go from an ambiguous reply · announce a store listing as live before it serves the version.

## A promotion, in order

1. **Complete every precondition with evidence.** Use `references/checklist.md § 1`.
2. **Silence is not go.** Post the go/no-go with the checklist, evidence and one paragraph (`§ 2`), and get the owner's answer in chat.
3. **Migrate by production connection string before promoting by fast-forward.** First check that the promotion can go through, then apply pending migrations through the CLI and reread the ledger (`§ 3`).
4. **Verify the serving build, schema and runtimes before tagging and recording.** Check that every other runtime is current (`§ 4`).

When rolling back code, schema, a runtime, configuration or a key, or when adding guards or hosted CI, open `references/go-live.md`.

Each rule's origin, the case that taught it, is in `receipts.md` beside this file; read it when a rule's edge is unclear.

## How you can tell it worked

The reviewed commit serves on the live site, beyond the deploy log, and the post-promotion checks passed. The owner gave the go after the preview.

## Files

When choosing a reference or related skill for a release task, open `references/records-and-audits.md` § Files.

For a Netlify edge rule, client-IP check, redirect, or deploy whose behavior changed without a diff, open `references/netlify.md`.
Use the same reference for Netlify file transfers and Functions region checks.
