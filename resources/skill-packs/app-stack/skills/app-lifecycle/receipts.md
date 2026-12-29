# app-lifecycle: receipts

Each heading is a rule from `SKILL.md` or a reference, with the case that taught it.

## Keep the stage principles and substitute your stack's vendor mechanisms.

- `Undated`: The path was learned building SaaS products with coding agents on Next.js (App Router) + Supabase Postgres + Clerk + Netlify, tested with Vitest and Playwright. A live Q&A product walked every stage first; a monitoring product and several others followed.

## Follow the product's plan; only the owner skips or defers a stage.

- `2026-11-14`, an evals product: browser proof stayed "not started" through stages 0–5 and six later stages, item four of seven behind product work. No owner decision deferred it; a broad "create everything and go with full implementation" was treated as a waiver. On `2026-11-03`, an agent's recorded call had similarly moved past design without bringing it back; see “Only the owner can approve skipping or deferring the design stage.” below.

## Each document has one job, one moment it is created and named moments it is updated.

- `2026-12-28`, an e-signature product: its competitor scores and known gaps lived only in the proposal, so a release changed them and no document said so. The brief said what would change its segment and first persona, and nobody had looked; one read of production totals showed that every workspace sending regularly had one member, the case the persona's line named. The owner asked for a structure later sessions keep, "not just fixes done once here".

## Tests and docs land with the change.

- `2026-11-14`, an evals product: 77 reviews and nine development deploys ran without a browser test of the running app. The owner required implemented end-to-end tests at every phase's end; exploratory screen checks alone did not meet that need.

## Core docs arrive with the first real slice by default.

- `2026-11-14`, an evals product: architecture, flows and assumptions were first written two weeks into the build, after its original session was lost. Five agents had to read code to reconstruct the system. Feature docs had become dated build notes with current truth in the last paragraph. Plan statuses stayed "click-through pending" for weeks, with no stage closed against its done-when. The owner moved core docs to stage 5 and added check-only docs and plan-status checks at each stage end.
- `2026-12-03`, an e-signature product's deferred work accumulated in phase handoffs until the owner asked for a durable backlog with reopening triggers.

## Keep product decisions, operational changes and completion judgement with the coordinator.

- `2026-11-14`, the owner allowed builders to run and fix development suites, with one runner on shared data. Deploys, applied migrations, pushes, provider settings, secrets, production credentials and final stage judgement remained with the session agent.

- `2026-11-16`, owner on scope found while building: "Common sense. Unless something truly costly, state the assumption and continue." Costly choices come with their size and a cheaper option.

## Order every stage and phase by visible value against cost.

- `2026-11-03`, an evals product: its plan followed the proposal's build order, so after three phases and 22 review rounds, ten of them on the hard logic of paid sampling, it had no landing, legal pages or pricing. The owner: "Seeing app with all those elements that costs a little is wow. Debugging hard logic for hours isn't."

## A stage closes when its done-when holds on the coordinator's evidence.

- `2026-10-22`, a monitoring product: ten minutes of its owner using a preview found six problems no review had.
- `2026-11-14`, an evals product: a green product-defined gate omitted both browser suites through nine development deploys. The session agent now compares the gate with the applicable suite contract rather than trusting its name.

## Example prompts are one way to drive it.

- `Undated`: A set of prompts walked a live Q&A product through stages 0–8, one per stage. The guidance under *Doing it well* was distilled from those prompts. Each told the agent where it sat in the lifecycle, not how to do its job, because the instructions already held the how.
- `Undated`: The example prompt for stage 5 also asked for a pass over the agent instructions at its end (the `agent-instructions` skill), where the instructions first meet real code.

## Show a CLI device code beside its link when supported.

- `2026-12-28`, provider setup on Windows. A new account could lose the code in the approval link and need it typed at the end. Railway CLI 5.91.2 also allowed approval by phone.

- `2026-10-31`, an evals product signed its reviewer CLI in this way.

## Let the coordinator choose phase boundaries for agent capacity and quality.

- `2026-11-16`, owner: "Rather than prescribing everything I’d rather trust the agent to choose best and propose the exact split that works for it considering what agents can handle and what will slow us down vs. what will improve quality." Three phases for a new product were a suggestion, not a mandated split.

## Start a fresh flight deck before the first phase of each initiative.

- `2026-12-03`, an e-signature product: a multi-phase build with background builders and review rounds went about five hours before an explicit request started its flight deck.
- `2026-12-13`, owner: a coordinator's context fills from the review rounds alone, so even a one-phase delegated build needs the status board; "a long build" left that to the agent's judgement.
- `2026-12-26`: the rule moved up from the end of the skill, which Claude Code cuts at 20,000 characters after a compaction, so long sessions had been losing it.

## Offer guided setup in the first plan message after proposal approval.

- `2026-12-28`, owner decision. Offer development setup in the first plan message and leave hosting sign-up until the app goes online. The owner creates accounts and the agent provisions development.
- `2026-12-04`, an e-signature product asked for each provider's access when a step first needed it: seven separate waits on the owner.
- `2026-12-28`, an owner asked that existing accounts come up before the build starts.

## Offer phase previews without making owner absence a coding dependency.

- `2026-12-28`, owner decision. Product branch pushes save work. The test site shows tested screens by agreement at setup and stays unchanged during testing.

- `2026-11-16`, owner: "Once you’ve reviewed everything and the phase is complete, I may look at the software and provide feedback … most of the time I’m not here, and that shouldn’t block coding agents."

## Plan for the cases people meet, and state the rest as assumptions.

- `2026-11-18`, the owner, after one release's review rounds rated rare triggers Medium and two fixes added machinery that was later replaced by a stated assumption, asked for this weighing in planning and in fixing bugs, not only in review triage.

## Recommend stopping to use the product once it does its key job.

- `2026-11-19`, an agent product (an editor extension, a desktop app and a web relay): a build doing the feature's key job existed from stage 4 of 7. The coordinator never recommended using it, because the owner had said he would test at the end and this skill said early previews require the owner's request. Stage 5 then took nine review rounds, about 22 to 31 hours (9 rounds at the builder logs' 2.5 to 3.5 hours each), without one observation from use.

## Prove an untested premise live before a stage builds on it.

- `2026-11-20`, an agent product's editor extension: a four-minute live proof ran before a small build's third stage, and that stage's review found nothing. In a larger build of the same product, one area's design changed more than once inside a review series.

## A product's first release runs all three audits on the whole repository.

- `2026-12-07`, an e-signature product's first release: whole-repository audits found issues after 30 review rounds. The owner added all three audits to the go-live stage.

## Start the backlog with the first deferral, and beside the core docs at stage 5 at the latest.

- `2026-12-03`, an e-signature product kept Lows and deferrals in phase handoffs until the owner asked for a lasting Markdown backlog.

## What the ask means in this app.

- `Undated`: The first capability built this way (edge flood limits, on a live Q&A product) is the model. The owner's whole ask was two sentences: *a limit against abuse, about sixty requests a minute per IP, only for the API calls; make a plan — what to implement, how to test it, acceptance criteria.* The agent answered with a plan before writing any code. There was no `/api/`: every write was a server action, sent as a `POST` to the page the caller is on. So "the API calls" became "limit `POST`s, leave `GET`s alone" — moving the actions under `/api/` just to have a prefix to match would have been a rewrite for nothing. The plan separated the host and the hall because a hundred phones on one Wi-Fi network share one IP. It included the refusal screen, unit tests, deploy log, deployed smoke, phone checks, acceptance criteria, host plan and a judgement call on the limit. “if the first real room on a shared network trips it, change the number, not the design.”

## A test holds each guide to the code.

- `2026-09-22`, a live Q&A product wrote its first guide because a meeting app's directory listing had to point at one. By `2026-12-08` it had eleven, each pinned to the code this way. An audit that day found guide tests reading the migration each guide was written against, so a later migration redefining the function had gone unnoticed.

## A pick the agent made under the owner's blanket go is provisional

- `2026-10-30`, an evals product: with an accepted proposal and a go on every suggestion, the useful brief-stage output was provisional entries listed for one read, and the log had no word for them.

## Every pick says who made it.

- `2026-10-22` to `2026-10-24`, a monitoring product's log attributed every pick this way, quoting the owner wherever the owner decided.

## Reopen the host choice when a requirement exceeds the default's limits.

- `2026-12-03`, an e-signature product carried Netlify through planning. File sizes, a Word-conversion container and paid EU functions surfaced later. Direct file uploads fit the file requirement. Word conversion was deferred, and the owner reopened the host choice.

## Every workspace is an organization by default.

- `Undated`: The individual shape has been built once, without billing.

## Keep organization management in the identity provider's own modal.

- `2026-09-20`, a live Q&A product retired its own invitation form once the provider's role picker offered its custom role.

## Use the billing provider's table and one billing configuration file.

- `2026-10-23`, a monitoring product applied its plans from such a file to its development instance; its read-back test went red the moment the file and the instance disagreed on one label.
- `2026-10-24`, a monitoring product's owner: Clerk's signed-out cards hid most features behind *See all features* and carried no button.

## Every dialog has a close button in its head

- `2026-11-03`, an evals product's owner could not find how to close a dialog holding a shown-once secret and chose "Keep X with a warning".

## Test a refusal from the deepest place the component is really rendered

- `2026-09-20`, a live Q&A product: one Escape on a dialog holding an API token shown once, inside the identity provider's organization modal, closed the provider's modal and destroyed the secret.

## Every product has an SVG logo, made when it has none.

- `2026-12-07`, an e-signature product served the scaffold's favicon through its release, and its status page took that for the logo.

## Right-clicking the product's logo offers it in the forms people ask for.

- `2026-12-07`, an e-signature product's owner asked for it as the common pattern on product sites. On `2026-12-09` the owner asked for the brand page too, since a press visitor never finds a right-click menu, and a visual pass read a light logo on a light tile as broken.

## Default reads to Server Components and client reads to `GET` route handlers.

- `2026-12-03`, an e-signature product's shell and page reads took about 1.25 seconds each in development. The agreement appeared 4.3 to 4.9 seconds after reload.

## Send uploads that can exceed the host's payload limit straight to private Storage on a signed ticket.

- `2026-12-03`, an e-signature product accepted 25 MB PDFs through a route handler before Publish exposed its host's buffered limit. Direct uploads, an 18 MB cap and signed download URLs for larger stamped outputs let a hosted 17.9 MB PDF complete.

## Move per-IP budgets when the host lacks the required edge limits.

- `2026-10-30`, an evals product hosted only on Railway found no default here.

## The outside monitor watches every runtime the product runs, not only the app.

- `2026-10-24`, a monitoring product's infrastructure pass ranked "nothing outside watches production" its first risk: no external monitor at all, and its one watchdog read only the probes, never the app, the status host, the alert sender or itself.

## Keep the front door session-free and give members their own home.

- `Undated`: A client-only choice showed a signed-in visitor Sign in for about 1.7 s on a slow phone.
- `2026-11-07`, measured: without a session cookie the session read was local. A signed-in visitor now stays on `/` instead of being redirected. The `clerk-production` skill's front-door reference has the numbers and what they do not measure.
- `2026-10-21`, first proven on a different stack, a Node relay serving static HTML, so the pattern carries and the mechanics in `default-choices.md` are this stack's: until `2026-10-17` its `/` kept the hero hidden until the identity provider had loaded; after the split `/` loads no provider script, a header script labels one `/dashboard` button from `__client_uat`, and browser tests assert that the landing renders with the provider's cookies set and no auth request, and that a signed-in user can return to `/`.
- `2026-10-22`, the first product on this stack to build it, a monitoring product, pinned it with the source guard and a signed-out visit to the member home landing on sign-in with the way back kept; its cookie-label and signed-in tests were still to write (the `clerk-production` skill). Two earlier products on this stack had read the session on `/` before it painted.

## Stage skips and deferrals name the owner's decision and return trigger.

- `2026-11-14`, an evals product: browser proof stayed "not started", behind later product work, with no owner deferral.

## Planning a phase starts by checking what the product assumes.

- `2026-12-28`, an e-signature product: its brief named the usage that would change its first persona, and nothing ever checked it.

## State the phase split, cadence and builder-hour estimate in the plan message.

- `2026-11-16`, owner: trust the agent to propose the exact split; three phases may be a suggestion.

## Warn in the plan when a candidate builder's quota may run short.

- `2026-12-03`, an e-signature product had about 100 minutes of Gemini quota for an estimated three to eight hours. The builder changed after the first stage.

## Estimate the whole plan and each part in rough agent-builder hours.

- `2026-12-03`, an e-signature product measured about 2.5 hours of turns against 18 to 28 estimated for sample-data screens. The phase with real accounts, data and signing projected to 5 to 6.5 against 36 to 57 estimated.
- `2026-12-20`, the desktop-and-phone agent product of `2026-11-30` below, again: a plan took a research note's 5 to 7 and 9 to 14 hours for two stages, which the builder finished in 44 and 94 minutes; the stages after the first kept their estimates until the owner asked. Its earlier decks showed builders at 0.07 to 0.6 of their estimates.

## Budget phase reviews, coordinator checks and owner waits in wall-clock time.

- `2026-11-13`, a coding-agent client: full gates estimated at 25–42 minutes ran 3–4 times per delegated piece; one stage rose from six hours to 12.5.
- `2026-11-16`, a live Q&A product: six roughly one-hour stages made a phase; gates consumed 110 of the first three stages' 301 critical-path minutes.
- `2026-11-20`, an agent product's editor extension: a small build estimated at 31.75 to 58.5 hours from a large cross-repository build's numbers took 4; its pieces took 20 to 28 minutes against 0.5 to 3.5 hours assumed, its full check 167 seconds against 51 minutes.
- `2026-11-30`, a desktop-and-phone agent product: six phases in one week, each estimated by reading the code, finished at a quarter to two thirds of their estimates (3.75 hours against 8 to 12, 1.2 against 4 to 6), and the owner kept seeing numbers two to three times too high while the log held the ratio.

## Plan for the host's payload limits in the phase adding uploads.

- `2026-12-03`, an e-signature product found its buffered file limit during Publish. Changing the file path took two builder turns and two further review rounds.

## Keep owner-tried status on each visible phase, separate from technical completion.

- `2026-11-16`, owner: "most of the time I’m not here, and that shouldn’t block coding agents."

## Each stage line names its journeys, specs and evidence for completion.

- `2026-11-14`, an evals product: "click-through pending" survived for weeks while later stages proceeded; none was closed against its done-when.

## Status is at most three lines

- `Undated`: A live Q&A product's status section grew until it was most of the file every session reads, and had to be moved out at least four times in four days.

## Billing in the individual shape (user plans) has not been built yet, so a product that charges takes the organization shape until a product writes and proves that recipe.

- `2026-10-11`, a product on this stack proved the individual shape without billing.

## If the brief would be nearly as long as the diff, write the diff yourself.

- `2026-09-22`, a live Q&A product: a builder sat twelve minutes on a fifteen-line change with zero writes.

## Two done-whens, kept apart.

- `2026-10-23`, a monitoring product: once its briefs split the two, every handoff opened "This is a code handoff, not a claim that the stage's live done-when passed" and reported database tests as written but not run.
- `2026-09-16` and `2026-09-17`, on another product, builders whose sandbox reached no database had twice reported gate counts nobody ran.

## Development test access excludes operational changes and production credentials.

- `2026-11-14`, the owner enabled builder-run tests after a sandboxed build could not launch Chromium or resolve DNS.

## Give builders development-test network access by default.

- `2026-12-03`, an e-signature product's sandboxed Gemini builder left the coordinator to install dependencies, apply migrations, run suites and send failures back at every stage.

## A stage that adds or changes screens names the `ui-design` skill

- `2026-11-03`, an evals product's builder, Codex with no pack installed, built its screens without the method.

## Ask what you need first; then write, stop, and list the open entries.

- `2026-10-30`, an evals product: the owner had already accepted a proposal and said go on every suggestion at the brief stage.

## Only the owner can approve skipping or deferring the design stage.

- `2026-11-03`, an evals product: design was skipped by a recorded decision, "setup before design and screens", and nothing brought it back: no artboards, and its builder, Codex with no pack installed, never read the method, and the owner's click-through found five layout bugs.

## Scaffold the app with Cache Components off.

- `2026-10-31`, an evals product's fresh app had both `cacheComponents` and `partialPrefetching` on.

## When the product's content arrives from an integration

- `2026-11-03`, an evals product's owner, at the first click-through: "Is the only option to see something generating data externally? … please allow demo mode."

## Implement each slice journey once, then keep rerunning it through the gate.

- `2026-11-14`, an evals product: stages 0–5 and six later stages passed 77 reviews and nine development deploys with no running-app browser test.

## Turn on the code host's dependency alerts when the repository is made.

- `2026-12-11`, a live Q&A product's private repository had them off from its start; its first public export raised 63 alerts, two of them in code production runs.

## Keep the host's build configuration in the repository

- `2026-12-03`, an e-signature product's API-linked site reported ready and served Netlify's 404 until its config named the adapter.

## Run one journey on the test site before the phone try.

- `2026-12-03`, an e-signature product's deployed sender and phone-signer journeys recorded timings and both downloads returned the same signed file hash. One run used a 17.9 MB PDF.

## Propose uptime monitoring once go-live's done-when holds (stage 9).

- `2026-11-03`, an evals product's owner, of a monitor on development: "just a link in the footer".

## A long landing reads by its shape, not its length

- `2026-12-08`, an e-signature product went live with one hero and one picture; its owner had expected a landing as full as their other products', and Google's branding review rejected the page. Its first full landing then read heavy at 1,441 words: about 36 identical bordered boxes on one background, three calls to action ten phone screens apart, and the free allowance inside a paragraph. The owner's other two products run about 1,100 words, and each lets a visitor try it without an account.

## The public header grows with its destinations

- `2026-12-13`, a monitoring product followed "one flat list" and its phone menu put Stripe and Supabase among its features; a live Q&A product's headings read right.

## A header or footer link never points into another page

- `2026-12-09`, an e-signature product's header and footer pointed into its landing and privacy pages; its owner's rule: a link either deserves its own page or is a detail on one.

## Sell only what runs.

- `2026-10-23`, a monitoring product's paid plan was found selling four capabilities that were not built.

## Every sentence of the legal copy matches what the code does today.

- `Undated`: The live Q&A product's original ask requested the analytics sentence before the tag existed — exactly the overclaim this rule forbids.

## Only production's own domain is indexable

- `2026-12-05`, an e-signature product's front door reached its test site indexable.

## `robots.txt` disallows only the app's own routes

- `2026-12-08`, an e-signature product's `robots.txt` allowed six exact paths and blocked its own assets.

## The front door on a real phone

- `2026-09-04`, a live Q&A product shipped a responsive rule that never fired and a screenshot caught it; the suite now measures left edges and overflow rather than visibility.

## Choose both production regions from the product's data residency rule.

- `2026-12-03`, an e-signature product promised EU hosting. Its development account's plan refused a region change, and the proposed US production database had to be corrected.
