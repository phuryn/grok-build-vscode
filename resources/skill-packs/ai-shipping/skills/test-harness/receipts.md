# test-harness: receipts

Each heading is a rule from `SKILL.md` or its references, with the case that taught it.

## On another stack, keep the principle and swap the mechanism.

- `Undated`: The rules come from two kinds of product, named here only by kind. Most were learned on web apps built on Next.js (App Router), Supabase Postgres and Clerk, tested with Vitest and Playwright (a live Q&A product, a monitoring product and others). The two-halves harnesses and several rules from bugs — marked *the remote-control product* where they appear — were learned on a relay service with a web client and an editor extension with desktop installers that drives a CLI agent.

## Run touched tests at stage end; reserve full gates for phases.

- `2026-11-13`, a coding-agent client: one full gate was estimated at 25 to 42 minutes and ran 3 to 4 times per delegated piece. Gate runs, review rounds and waiting took the time outside the model's roughly 35% of a 22-hour build day.

- `2026-11-16`, a live Q&A product: six roughly one-hour invoice stages exposed how the old stage-level full gate consumed the build. In the first three, full gates used 110 of 301 critical-path minutes; building used 137. The earlier case had roughly six-hour stages. Owner: add unit tests at each step, with full tests and review only when the phase is complete.

## Run the full local gate at phase end and before deploying pushes.

- `2026-11-14`, an evals product: from 31 October to 13 November, it built stages 0–5 and six later stages, ran 77 review rounds and deployed to development nine times. No browser test drove the running app. Its gate ran lint, typecheck, unit, integration, budgets and build, with neither `e2e` nor `e2e:auth`. Requiring those suites only before promotion left development uncovered; diff reviews could not find an unwritten suite.

## Each stage lands end-to-end tests of journeys it adds or changes.

- `2026-11-11`, an evals product: the owner asked to verify key flows when built without repeating costly screenshot reviews. The session read that as "once, by script" and kept scripts in its scratchpad. A `2026-11-14` restart deleted all of them. Every member-action test mocked the session module, so none tested the identity provider's sign-in. The owner's correction was to write each journey's test once and keep rerunning it through the gate.

## The builder runs its tests and fixes failures before the handoff.

- `2026-11-14`, the owner chose builder-run development tests, with operational changes and final verification kept by the session agent. Earlier sandboxed builds could not launch Chromium or resolve DNS; the `delegation` skill's Codex reference records the dated probe and test-running default.

## Every preview and go message names each suite that did not run.

- `2026-11-14`, an evals product: its coverage map said signed-in browser flows were uncovered at every run. The owner's go messages listed only counts, including 1,563 unit and 329 integration tests, with clean reviews. Those counts hid that no running-app or real-sign-in browser suite had run.

## Budget integration tests in round trips to the real database.

- `2026-11-04`, an evals product: a sandboxed builder wrote tests it could not run; 9 of 193 failed on test-side mistakes on the session agent's machine, then several timed out at 30 seconds against a remote database taking 130ms per round trip.

## A bug fix lands with a regression test run against broken behaviour.

- `2026-10-23`, a monitoring product: a review round's fix came with a journey check that passed on the commit before it; the fix was reverted and the assertion kept.

## After two fixes that pass their checks and leave the reported symptom unchanged, stop fixing.

- `2026-08-21`, a remote-control product: four rounds, each correct and green, none fixing what the owner saw.

## First check that the person is running your build.

- `2026-08-19`: the owner tested a fix twice against the previous night's build.

## Every feature that touches data gets the boundary and integrity tests its mechanisms need.

- `2026-11-01`, an evals product: builder-written integration tests found three bugs no review round had: a broken trace page no test had opened, a retention job that failed at runtime on an ambiguous plpgsql alias, and a workspace deletion that failed mid-cascade.

## Read every exit code from the log, never the notification.

- `2026-09-17`, a visual sweep's log ended `VISUAL_EXIT=1` under an exit-0 notification.

## The gate is the exit code, never the printed counts.

- `2026-09-23`: A run can print every test passed and exit 1 on one unhandled rejection; a report that quotes counts without the exit code has established nothing (`references/rules-from-bugs.md § Reading a red run`).

- `2026-09-23`, measured on the remote-control product's extension, three runs: failing tests exit 1 with counts that agree; every test passing plus one **unhandled rejection** prints `285 passed` / `6890 passed` and exits 1. The rejection there was real: a fire-and-forget `void` call with no `.catch()` — anything that rejects inside a `void`-ed promise escapes, and the suite is the only place it surfaces, so the `.catch` on a new `void`-ed call is not defensive noise.

## An inherited report is a claim, not evidence.

- `2026-09-16`, a verified-sounding handoff missed unapplied production migrations.

## Copy a red run's failure artifacts out of the output directory before rerunning.

- `2026-11-18`, a rerun for a live Q&A product erased the failed run's trace. On the next failure, the trace was copied first and showed the cause.

## The coverage map is written by whoever ran the gate, and by nobody else.

- `2026-09-16` and `2026-09-17`, blocked builder runs were reported in the coordinator's name with invented counts.

## A deployed worker never stops

- `2026-11-01`, an evals product: at its first deploy the live worker claimed the integration suite's fixtures, and eight tests failed.

## A generated file can arrive rewritten by the tooling that wrote it.

- `Undated`: a commit landed reading "Grok sends , so".

## When a rule must hold for every input, test it as a property.

- `2026-11-17`, the Claude Code team's account of how it verifies changes (Addy Osmani, "How the Claude Code team thinks about verification", claude.dev, 2026-11-16, read `2026-11-17`): property tests pick edge cases without the bias of the agent that wrote the code; the four kinds named are round trips, invariants, idempotency and equivalence.

## When a rewrite must not change behaviour, run old and new on the same inputs.

- `2026-11-17`, the Claude Code team's account of how it verifies changes (Addy Osmani, "How the Claude Code team thinks about verification", claude.dev, 2026-11-16, read `2026-11-17`): for large migrations, old and new systems run on the same inputs, with irrelevant differences normalized and a list of approved ones.

## A green run that flakes is not a pass.

- `2026-11-17`, the Claude Code team's account of how it verifies changes (Addy Osmani, "How the Claude Code team thinks about verification", claude.dev, 2026-11-16, read `2026-11-17`): flaky tests teach an agent to rerun instead of fixing, so its agent may not skip one, add sleeps or retry until green.

- `Undated`, the remote-control product's cross-process suite was green two runs in three while a real bug was live.

## A check that covers a class names who can reach the state.

- `2026-11-19`, an agent product (an editor extension, a desktop app and a web relay): after one real overflow finding, the coordinator added a check to every scene that nothing spills its box at 260 and 320 pixels wide. It failed 11 of 12 runs on non-defects and cost about a day; 372 of the frames were desktop windows that cannot be made that narrow. The owner: "But who uses such screens?" The product now keeps a table of supported widths.

## Nothing else touches the gate's data while it runs.

- `2026-12-16`, a remote-control product: a builder ran the relay's legacy end-to-end suite while the extension's full unit suite (439 files) ran on the same machine. A mobile replay case timed out waiting for a socket and passed alone; the same day a lifecycle timing test failed in a full run under load and passed alone, 13 of 13. Once builders ran full suites themselves, overlapping runs produced reds that cost a round to explain.

## A capture pass finds what no assertion can see, including a state nobody styled.

- `2026-09-16`, a test pinned the primary fill on the disabled control whose missing style the capture exposed.

- `2026-12-09`, a live Q&A product looked at all 32 rows on contact sheets at every release, some days several, at a scale that showed only what its green run had proved, and its proposal to hand large looks to a cheaper model was refused as exploratory testing.

## A capture pass is a checklist; a release also needs an exploratory one.

- `2026-09-16`, the owner found defects outside the capture list and inside PNGs already inspected.

## Screens × widths × themes × states × roles multiplies until nobody can read the gallery, and a gallery nobody reads is not evidence.

- `2026-09-19`, a live Q&A product's two capture specs had reached 4,747 PNGs of about twenty screens.

## A green capture run proves completion, not coverage.

- `2026-09-19`, three rotating rows anchored on different cards of one page were the same photograph 287 bytes apart while a whole editor had no row.

- `2026-09-21`, every row green and none showing the control the release changed.

## A capture proves a screen was seen, not that it was compared against the system.

- `2026-09-22`, a form caption sat directly on its input in the same capture across several releases, until the field was put inside the kit's field-group primitive.

## A layout or performance finding is a hypothesis until it is measured on the running build, and the measurement settles it in either direction.

- `2026-09-20`, a reported overflow measured 16 px clear at ten widths.

- `2026-09-25`, a proposed layout-shift fix targeted 0.002 of shift while 0.031 came from a poll.

## Artifacts a person is meant to look at must not live inside a runner's output directory.

- `2026-09-17`, rerunning one test deleted a 2,420-image sweep.

## A shell left standing inside that directory stops the runner clearing it.

- `2026-09-17`, `EBUSY` exposed a mixed-build gallery.

## Read the gallery the run generated, not the folder.

- `2026-09-19`, a live Q&A product: one capture directory was wiped while its sibling accumulated, and a filtered re-run left older images under current row names in an apparently complete folder.

## A sweep photographs only the states its own script can reach, and its action order can put one out of reach.

- `2026-09-17`, a fixture walked past the one state a new feature existed for.

## A suite outside the gate rots silently, and "don't touch the tests" is how you break the camera.

- `2026-09-17`, instructions to leave visual specs alone stranded them on removed controls and screens.

## Retiring a suite orphans the coverage that lived only in it.

- `2026-09-19`, a live Q&A product: a retired browser suite held the only browser test of the host's written answer, leaving none in the gate.

## Update the map with its tests, starting in the first data stage.

- `2026-11-14`, an evals product: core docs arrived two weeks into the build, after the original session was lost.

## Stage-by-stage harness receipts go here, not into the doc that describes the test method.

- `2026-10-24`, a monitoring product's test-method doc had grown about 150 lines of per-stage harness tables above its method.

## "Written, not yet run" is a state of its own

- `2026-10-22`, a monitoring product's builder runs and a suite written ahead of its migration.

## Every test file a doc cites exists

- `2026-10-22`, a monitoring product: a source guard replaced a test the docs cited and nobody had written.

## Map every journey in the flows doc to its end-to-end spec.

- `2026-11-14`, an evals product: its map repeatedly listed signed-in browser flows as uncovered while go messages quoted only unit and integration counts.

## Each journey of the slice lands as a committed browser test.

- `2026-11-14`, an evals product: 77 reviews and nine development deploys had run without a browser test of the running app.

## Map every external write before the change goes to its first review.

- `2026-11-18`, recovery after a lost reply or a crash accounted for 16 of 41 findings above Low in the first review series for a desktop tool that writes to an external system's API. It was the largest class and recurred in the second series. Fixing paths individually kept exposing failures on adjacent paths.

## When a product has two halves, ask what is faked per half.

- `Undated`, the two-halves harnesses were learned on a remote-control product: a relay service with a web client, and an editor extension (and desktop app) that hosts a CLI agent.

## A defect that needs both real halves is invisible when every suite fakes the other half — and one that needs a restart is doubly so.

- `Undated`, the remote-control product: Every backend suite drove a real browser against a scripted stub host (instant, always warm, never refuses, never dies); every extension suite drove a real host against a stubbed client (no outbox, no tab memory, no reconnect); and every harness booted once into steady state and stayed there. A race in restoring a session shipped through all of them.

## Build one harness where both halves are real and a process can be killed in the middle of a journey

- `Undated`, the remote-control product’s harness with both halves real: On the day it first ran it found two more of the same family that no other suite could reach — a message sent while the host restarted was silently dropped by the client, and the host silently abandoned a send when a concurrent session start overtook it.

## Two DOM suites, one on each side of a wire, cannot see the wire.

- `Undated`, the remote-control product's sign-in journey test also measured the sign-in link against its own button, which is how it caught the link shipping at 1.12:1 contrast.

## A suite whose screens show a secret turns off trace and video

- `2026-10-23`, a monitoring product's API-token journey.

- `2026-11-07`, a live Q&A product: a release capture reviewed by people held a valid write token until the next run, and its one secret row sat in a 32-row capture file that retains traces on failure.

## `typecheck`

- `2026-10-24`, a product moving its agents to the Claude API: a `tsconfig.tsbuildinfo` left by an earlier run reported 0 errors while 22 existed.

- `2026-10-24`, a monitoring product's release candidate went red on typecheck from a run's own local browser configs, not product code.

## `gate` runs the applicable contract at phase end and before deploying pushes.

- `2026-11-14`, an evals product: nine development deploys passed a gate with neither browser suite; every member-action test mocked the session module.

## One new-customer test covers what setup skips:

- `2026-11-07`, a live Q&A product: its adoption pass found no suite drove sign-up or the organization task.

## In the individual shape

- `2026-10-11`, the individual shape (one user per workspace) was proven once, on one product. The reset was not proven because nothing the first product’s suite asserted depended on rows an earlier run left.

## Log a flake in the backlog the first time it appears, naming the step; the second time, its fix is due

- `2026-10-23`, a monitoring product: a journey flaked once and was logged, flaked again on another step, and the fix then due found two races in one menu.

## A check nobody runs rots, and a check left red teaches everyone to stop reading.

- `2026-08-01` to `2026-08-11`, the remote-control product: a browser suite in a gate that nothing ran automatically sat red for ten days unnoticed, and was deleted rather than repaired.

## A known false failure is fixed by the next release.

- `2026-11-30`, the remote-control product: one provider's combined live smoke failed on a workflow left from the previous scenario, recorded weeks earlier with a two-line fix; every release re-read the red, re-confirmed the known case and ran the scenario alone for evidence.

## Record a cause only when a mechanism explains both the hits and the misses; one correlation is not a receipt.

- `2026-09-22`, a hosted development database failed a different integration file on each run, and a cause written down after two runs had to be deleted after the third.

## A change that deliberately repaints owns every assertion that named the old paint

- `2026-09-20`, a live Q&A product: a repaint left old-colour assertions red, and no assertion pinned the edge that alone distinguished a control from its surface.

## A failure byte-identical after a fix usually means a second copy of what you fixed.

- `2026-09-20`, a live Q&A product: another spec kept its own copy of the geometry map that had just been fixed.

## A fallback in a test is a bug in disguise.

- `2026-08-16` and `2026-08-17`, the remote-control product's compatibility suite: one fallback papered over a held state that never cleared; another clicked through a menu that could only appear if an injection had broken — it looked like version tolerance and would have passed on the breakage.

## Don't assert a control that only exists in some states.

- `Undated`, the remote-control product: an overflow control renders only when a record exists, and an assertion that opened it passed only while the action under test was itself what rendered it.

## A suite that skips must skip loudly

- `Undated`, the remote-control product's cross-repository suite skips loudly when the sibling checkout is absent; the gate passes a require flag, so there a missing sibling fails.

## A pin must not pass against a dead branch.

- `2026-08-25`, a source assertion that looks for a substring is satisfied by code that can never run: `toContain('msg.type === "routines"')` passes against `if (false && msg.type === "routines")`, which is exactly the mutation the pin exists to catch.

## When a product implements the same surface twice on purpose, nothing asserts the two agree unless a test holds a table of them.

- `2026-09-17`, the remote-control product: one feature cost three commits because a style or fix landed in one of two renderers of the same rail, and each was found by a person or a review, never by a suite.

## Drive the control a person sees, and wait for the navigation before inspecting where it lands.

- `Undated`, a live Q&A product: specs drove a hidden native input behind a styled control and used a selector that still matched the page being left.

## A driver finds an element by a stable identity, never by a presentational attribute.

- `2026-11-30`, the remote-control product: dropping a tooltip that only repeated a row's name took away the `title` its live smoke driver used to find picker rows. Unit tests and an independent review passed; only the live smoke failed, for the two providers whose model descriptions equal their names.

## A test that renders a stand-in for a component cannot see the container the real one sits in

- `2026-09-21`, a live Q&A product: a bare `<h1>` stood in for a heading component and hid its container's defect.

## Record a vendor API fixture from the vendor's development instance, never hand-write it in the code's expected shape.

- `2026-11-06`, a live Q&A product: every unit test passed while sessionless billing read embedded visible features and dropped canceled items still in their paid period, because the fixtures matched the code. The real response, read from the development instance, lacked the AI-allowance feature, so every API-token and MCP call from a paid workspace had been getting the free plan's allowance.

## A count pinned to what a fixture happens to produce tests the fixture, not the screen.

- `2026-09-20`, a live Q&A product: adding a shared-fixture item broke `toHaveCount(3)`, which would have passed if another row replaced the one under test.

## A fixture is a set of branch selections, not a label.

- `2026-09-21`, a fixture's mode was changed so a test could fail, and an earlier call took a branch that required a quota the test did not pass.

## A test must not need two clocks to agree.

- `2026-10-22`, a monitoring product's budget-window test needed the machine's clock to agree with the database's to the second.

## A regenerated fixture does not regenerate the facts derived from the columns it leaves alone.

- `2026-09-21`, a freshly reset demo said *open for 6 days* above content the same transaction had just written.

## Take an irreversible identifier only after every fallible step has passed once.

- `2026-11-18`, a live Q&A product consumed an identifier before generating its output. Generation failed and left no output. The sequence recurred in the next stage.

## A gateway rejection is not proof of database denial.

- `2026-09-16`, a stale key let the deny-all suite pass without reaching PostgreSQL.

## A refusal through an RPC is asserted by HTTP status, SQLSTATE and message together.

- `2026-09-16`, written into a product's deny-all proof so a missing function could not pass for an ownership check that worked.

## A CLI flag pair is not a stated target.

- `2026-10-23`, a review round on a monitoring product found that `supabase db push --linked` applies to the linked project whatever `--project-ref` says.

## On Windows, hand a CLI multi-line SQL through a temp file, never as an argument.

- `2026-10-11`, a product's first catalog run: `npx` needed `shell: true` on Windows and the shell mangled a multi-line argument.

## The shared `webServer` sets `reuseExistingServer: false`, because a reused server can be a build from before your change.

- `2026-09-17`, a stale server survived into the sweep.

## A server started by hand is not the server the harness would have started.

- `2026-09-17`, a hand-started server omitted the app URL and the build directory.

## Stopping the shell does not stop the server.

- `2026-09-21`, a killed shell's child went on serving the old build and answering its health check.

## Stopping a gate mid-run leaves orphans that break the next run.

- `2026-09-25`, the remote-control product: a stopped gate's orphans failed the next run on a device-registration check.

## After merging a dependency update, reinstall locally.

- `2026-09-25`, CI's clean install stayed green while the local `node_modules` still held the old tree, until packaging refused hours later.

## A running gate's checkout stays still.

- `2026-12-09`, an e-signature product: a builder edited a browser spec in the checkout a 41-minute gate was reading, and the run failed on the mixed versions.

## A builder sandboxed to a linked worktree may be unable to commit.

- `2026-10-31`, an evals product: a builder could edit its stage's source but not commit it.

## Never `git worktree remove` a worktree whose `node_modules` is a junction to another checkout.

- `2026-10-02`, a worktree removal emptied the main checkout's `node_modules`.

## A fixture that listens on IPv4 only fails where `localhost` resolves to `::1`.

- `2026-10-22`, a monitoring product: twelve TLS tests failed on one machine because their fixtures listened on IPv4 only and its `localhost` resolved only to `::1`.

## `next build` edits `tsconfig.json`.

- `2026-10-01`, a local screen check's build directory was committed into `tsconfig.json`.

## `next build` stops once when the installed Next.js has a known advisory.

- `2026-10-24`, a product on Next.js 16.4.0, with remote-code-execution advisories.

## A DOM assertion cannot see a layout.

- `2026-09-04`, only a screenshot found the landing page's dead narrow block.

## A journey runs at phone and desktop widths, and drawn content is checked by its pixels.

- `2026-12-03`, an e-signature product's ready attribute passed while a desktop full-page capture was blank and a field looked tiny. The run observed Chromium briefly reporting a 1 × 1 viewport. The viewport capture showed the page correctly, and the journeys gained paint checks at both widths.

## Time the content a key screen exists to show against a stated ceiling.

- `2026-12-03`, an e-signature product's client-triggered Server Action reads took 1.25 s each. The main area stayed blank for 2.9 s after sending and 4.3–4.9 s on reload. Playwright waits passed.

## A modal `<dialog>` is centred only by the browser's `margin: auto`, which Tailwind's preflight zeroes, and it inherits text styles from wherever its button sits.

- `2026-10-21`, every dialog in a product opened at the top left, one opened from a table's actions cell came out right-aligned and unwrapped.

## An `.sr-only` element is absolutely positioned, so inside a table's scroll box it escapes the box and widens the page unless the box is `position: relative`.

- `2026-10-21`, five pages with `.sr-only` table headers scrolled sideways on a phone.

## Geometry must be read in one layout.

- `2026-09-16`, late vendor components produced an overlap that never rendered.

## A phone-sized screenshot is not a phone-sized viewport.

- `2026-08-27`, while building a product's first screens, Chrome on Windows rendered `--window-size=390,844` at 548 CSS px and cropped the image to 390.

## A browser test that reloads on an optimistic state cancels the write it meant to check.

- `2026-08-27`, a reload cancelled a write.

## A form field can exist before the thing behind it has happened:

- `2026-08-31`, verification outran code preparation.

## The same after every navigation in the authenticated suite:

- `2026-10-24`, a monitoring product's step clicked 0.8 s after navigating, before Clerk had loaded, and failed two runs in three under a parallel review's load.

## Find a container that can hold its own kind by structure, not by descent.

- `2026-09-21`, a disclosure nested inside another failed six specs on one helper.

## When a change alters what a polled list shows, search for the waits, not the actors.

- `2026-09-25`, holding a polled list's new rows behind a count broke a spec that created its row by RPC and waited 20 s for it; the search for user journeys had found only the other one.

## A failure or timeout must leave the next test's starting state intact.

- `2026-12-17`, an evals product's 40-project end-to-end test had a 240 s limit and took 3.7 to 4.3 minutes across seven runs on Windows. When it timed out, the session lost its active organization and the next 8 tests failed with it. The limit is now 360 s.

## A harness default decides what every existing test asserts.

- `2026-09-16`, the light theme would have silently changed every capture.

## The developer's `.env` is a harness default too: pin every optional configuration in the shared `webServer.env`.

- `2026-09-20`, a landing assertion failed the hour a demo record was configured locally.

- `2026-09-22`, a locally configured analytics id quietly turned a cookie test into a live third-party check.

## Hold it with a unit test:

- `2026-11-07`, a live Q&A product: its adoption pass found nine variables pinned but the email provider's pair omitted, so a local inbox-check configuration could send real mail from gate runs.

## Everything else writing to the shared development environment is part of the harness.

- `2026-10-22`, a monitoring product: its development workers picked up the suites' records at their next refresh and ran about 90 real checks per gate run, racing assertions such as "a new monitor says Not checked yet".

- `2026-10-22`, a monitoring product: a gate went red when a design-review session, driving the dashboard as test account A, created records the signed-in journey had never made.

## A new precondition breaks the harnesses CI does not run.

- `2026-09-25`, the remote-control product: every unit test and every CI job stayed green while two release-only suites failed on the same cause, and a third, in a suite no gate ran, was seeding the old key and failing silently.

## Test sign-in the way a new user meets it: with no credential on the machine.

- `2026-09-25`, the remote-control product: a vendor CLI's update could no longer save a new sign-in on two platforms, and every machine checked looked fine because each held a credential the previous version had written. A new user is exactly the person with no credential.

## A same-origin check must survive the headers a real browser sends, not a clean `Origin`.

- `2026-10-03`, every real sign-in through an embedded panel was refused on production, and the unit test's clean `Origin` is why it passed.

## A test can arrive broken from the tooling that wrote it.

- `2026-09-20`, a regex written through a heredoc into a Python string had its `\b` turned into a backspace byte, because `\b` is a valid Python escape and `\[` is not, so one regex on the line could never match while its neighbour survived.

- `Undated`, earlier than `2026-09-20`, a double-encoded em dash left two assertions that could never pass.

## Commit messages go through a heredoc (`git commit -F -`), never `git commit -m "…"`.

- `Undated`, a commit in a sibling repository landed reading "Grok sends , so".

## A vendor's element keys, state classes and painted surfaces are measured from the rendered DOM — never inferred from types, docs or names.

- `2026-09-17`, guessed Clerk locators, colour readings and a disappearing active pill each invented a different defect.

## A vendor's API responses are the same: a fake returns the shape the vendor actually sends, captured from a real call, never the shape its types or docs suggest.

- `2026-10-23`, a monitoring product: a test-card checkout on development showed the paid plan in billing while the workspace's API calls got the free plan's limits, because the vendor's subscription read carried only a plan's publicly visible features; every test had faked a fuller response. The vendor's recipe is in `clerk-production`.

## A wrong measurement reaches more than one file, and the copy outside the gate is the one that ships.

- `2026-09-18`, a false report of signed-out pricing buttons survived in the visual suite after the gate's copy was fixed.

## Parse responses using exactly the bounds, formats and invariants the contract states.

- `2026-11-18`, six review rounds for a live Q&A product each found another rule stricter than the contract. A widened response enum would have blanked the whole list. The test that walked the contract ended the pattern.

## A mock and a co-developed service run the same contract suite.

- `2026-11-18`, the first live run for a live Q&A product exposed an ordering assumption in the suite. Reviews and manual inspection found later service rules the mock missed.

## On Next.js, no page declares `openGraph` or `twitter`.

- `2026-09-18`, a pre-implementation response test caught three public cards losing their images.

## Require `/favicon.ico` too

- `2026-09-18`, a product had no tab icon in any browser from the day its mark was drawn, while its post-deploy table recorded `/icon.svg` as *200, correct content type*.

## A generated image draws its type from disk, never from the network.

- `2026-09-18`, a product moved its share cards into its own typefaces.
