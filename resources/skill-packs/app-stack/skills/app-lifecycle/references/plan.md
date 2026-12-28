# The product plan

**What it is for:** the phases and stages that carry the product from its first screen to release and beyond, each with its scope and status. **The status lives here, and only here.**

**Read it** when planning the next stage, when asked what is done or what comes next, and at every release.

**Rules**

- **Phases start from the default stages** (`stages.md`) **or from a capability row** (`capabilities.md`). A product's plan may merge, split or reorder the default stages; its plan wins.
- **Stage skips and deferrals name the owner's decision and return trigger.** A broad go does not waive an unnamed stage. For example: "Owner deferred browser permission proof until the second role exists; resume before that role ships." (`2026-11-14`, an evals product: browser proof stayed "not started", behind later product work, with no owner deferral.)
- **Planning a phase starts by checking what the product assumes.** Read the brief's "what would change it" lines and the decision log's reopening triggers against real use. Read totals only, read-only, under the product's rules for production access; keep the read as a script once it is done a second time. Re-read any curve row the phase rests on. A trigger that has fired goes to the owner as a question, with the numbers and how small they are. Only the owner changes a segment, a position or a decision; then the brief and the log change in the same turn. (`2026-12-28`, an e-signature product: its brief named the usage that would change its first persona, and nothing ever checked it.)
- **Each stage states its own done-when: what a person can check when it is finished.** The default stages' done-whens are a starting point; write the product's own.
- **State the phase split, cadence and builder-hour estimate in the plan message.** The coordinator chooses boundaries for what agents can handle, what slows them down and what improves quality. Apply `independent-review` for cadence; two to four phases usually fit a first version. The suggested SaaS grouping is stages 0–3, 4–7 and 8–9, not a mandate. Put phase boundaries at deploying pushes: a phase that spans one gets a review round in its middle. (`2026-11-16`, owner: trust the agent to propose the exact split; three phases may be a suggestion.)
- **Warn in the plan when a candidate builder's quota may run short.** Read each candidate's remaining quota and compare it with the phase estimate. Apply the `delegation` skill to express available time from measured usage or mark it unknown. Keep the proposed builder in the plan and flag the risk, since early estimates can run high. (`2026-12-03`, an e-signature product had about 100 minutes of Gemini quota for an estimated three to eight hours. The builder changed after the first stage.)
- **Ask for every provider's development access in the plan's first message, as one owner task.** List each provider the product will use and what the agent needs from it: the host's CLI signed in (its Git app gets the repository once the repository exists), the identity and database keys, the email provider's server token, a DNS token limited to the zone. Ask in the same message which of these accounts the owner already has. Access that already exists for this product is collected now. Whatever has to be created, a missing account or this product's own project and keys inside an existing one, is one task when stage 4 needs it, each listed with what it is for and what it costs. Say where each goes (an operator file, never chat) and ask for the narrowest scope the provider offers (`environments`, `references/domain-and-provider-access.md`). Production's keys wait for go-live, again as one task (`release-gate`). Access found missing later is asked once, with a default. (`2026-12-04`, an e-signature product asked for each provider's access when a step first needed it: seven separate waits on the owner. `2026-12-28`, an owner asked that existing accounts come up before the build starts.)
- **Estimate the whole plan and each part in rough agent-builder hours.** Label estimates as estimates and state the unit. Take each number from measured turns in a recorded stage or phase of the same shape in the product's estimates table and name it (the `flight-deck` skill records them), or call it an assumption. A delegate's or a research note's hours are used as given only when they say how they came from the table; otherwise their unit is unknown, often a person's, so scale them by the table's ratio of actual hours to unscaled estimates, or call them an assumption. A build of another shape is no basis. Record the first phase's actual builder hours beside its estimate. When the table holds earlier unscaled estimates beside their actual hours, scale an estimate read from the code by the ratio of actual hours to those estimates and say so in the plan message; a number taken from a recorded phase is already measured. Options put to the owner also show their rough builder-hour estimate and lasting service, store, job or vendor obligations beside each option.
  (`2026-12-03`, an e-signature product measured about 2.5 hours of turns against 18 to 28 estimated for sample-data screens. The phase with real accounts, data and signing projected to 5 to 6.5 against 36 to 57 estimated. `2026-12-20`, the desktop-and-phone agent product of `2026-11-30` below, again: a plan took a research note's 5 to 7 and 9 to 14 hours for two stages, which the builder finished in 44 and 94 minutes; the stages after the first kept their estimates until the owner asked. Its earlier decks showed builders at 0.07 to 0.6 of their estimates.)
- **Budget phase reviews, coordinator checks and owner waits in wall-clock time.** State elapsed-time costs separately. Give the owner two times: when they can try the phase, and when its reviews close. Count measured full gate runs and the review series in phase wall-clock estimates, including a gate rerun after fixes when needed. Stage estimates count touched tests and coordinator checks. Count the builder's touched tests in builder hours and the coordinator's checks in wall-clock time. (`2026-11-13`, a coding-agent client: full gates estimated at 25–42 minutes ran 3–4 times per delegated piece; one stage rose from six hours to 12.5. `2026-11-16`, a live Q&A product: six roughly one-hour stages made a phase; gates consumed 110 of the first three stages' 301 critical-path minutes. `2026-11-20`, an agent product's editor extension: a small build estimated at 31.75 to 58.5 hours from a large cross-repository build's numbers took 4; its pieces took 20 to 28 minutes against 0.5 to 3.5 hours assumed, its full check 167 seconds against 51 minutes. `2026-11-30`, a desktop-and-phone agent product: six phases in one week, each estimated by reading the code, finished at a quarter to two thirds of their estimates (3.75 hours against 8 to 12, 1.2 against 4 to 6), and the owner kept seeing numbers two to three times too high while the log held the ratio.)
- **Plan for the host's payload limits in the phase adding uploads.** Record the host's buffered and streamed limits, the largest accepted input and headroom for the largest output. Apply the `release-gate` skill for the host limits. Include the maximum-size fixture in the Publish journey and state its key screen timing ceiling. (`2026-12-03`, an e-signature product found its buffered file limit during Publish. Changing the file path took two builder turns and two further review rounds.)
- **Keep stage checks light and complete the phase checks in order.** Schedule touched tests and coordinator checks for each stage. Before the closing push and preview, schedule the full gate, visual checks, any newcomer check, docs check and review series. Apply `release-gate` § Stage and phase close.
- **Keep owner-tried status on each visible phase, separate from technical completion.** Awaiting a preview does not hold the next runnable phase. Keep explicit owner-only done-when evidence open, with technical readiness recorded separately. Fold feedback in before review when it arrives in time. Later feedback becomes stages of the phase in flight. Only exclusive owner decisions wait. Stage 3 retains its sample-data owner click-through done-when. The release go message names every visible phase not tried. (`2026-11-16`, owner: "most of the time I’m not here, and that shouldn’t block coding agents.")
- **Each stage line names its journeys, specs and evidence for completion.** Include scope, done-when, status and the brief: active while in flight, archived when done (`stage-brief.md`). At stage end, mark it done against its done-when or state what keeps it open. List the journeys it changes and their committed end-to-end specs; stages adding no journey say so. (`2026-11-14`, an evals product: "click-through pending" survived for weeks while later stages proceeded; none was closed against its done-when.)
- **The status lives here.** The product section of the agent instructions carries at most three lines of it, with a link back.
- **The narrative of what each release shipped** — what it contained, what its review rounds and gates found — **moves to the release history at the next release.** The rules a release taught go into the agent instructions; the story does not.
- **Planned capabilities stay explicitly planned.** A row that is proposed or in flight is never written as though it exists.

## Skeleton — copy from here

```markdown
# Product plan

The phases and stages that carry the product from its first screen to release and beyond, each with its scope and status. Read it when planning the next stage, when asked what is done or what comes next, and at every release. **The status lives here.** The product section of the agent instructions carries at most three lines of it with a link back, and the narrative of what each release shipped moves to <release history path> at the next release.

## Status

<One short paragraph: the current phase and stage, what is in production, what is not, and what is waiting on whom. Planned capabilities stay explicitly planned.>

Estimated total: <agent-builder hours>. Parts: <phase and stage estimates>. Wall-clock estimate: <includes review, coordinator checks and owner waits>.

Cadence: <chosen phase split; coordinator stage checks and full phase close per release-gate § Stage and phase close>. Contract: <applicable suites; any owner-chosen omissions, reason and revisit trigger>. One full gate run: <measured duration>.

## Phases

### Phase 1 — <scope>

Estimate: <agent-builder hours and wall-clock time>. Done when: <clickable, deployable state and phase-check evidence>. Status: <not started | in flight | technically ready, evidence | complete, evidence>. Owner preview: <not tried | tried, date and feedback>.

- <stage> — <scope>. Estimate: <agent-builder hours>. Journeys → specs: <flows-doc journeys and committed end-to-end spec paths, or none changed>. Done when: <what a person can check>. Status: <not started | in flight (what keeps it open) | done (date, evidence) | deferred (owner decision, return trigger)>. Brief: <active or archived path>.
- <stage> — …

### Phase 2 — <scope>

Estimate: <agent-builder hours and wall-clock time>. Done when: <clickable, deployable state and phase-check evidence>. Status: <not started | in flight | technically ready, evidence | complete, evidence>. Owner preview: <not tried | tried, date and feedback>.

- …
```

## A filled stage line, by kind

The first real slice — sign-in landing on the member home, workspaces, a host's rooms, the public room page, questions and upvotes.
Journeys → specs: sign-in and room ownership → `tests/e2e/rooms.auth.spec.ts`; anonymous participation → `tests/e2e/participation.spec.ts`.
Done when: hosts cannot see each other's rooms; anonymous phone users can ask and upvote once; submitted `<script>` renders as text.
The signed-in suite passes twice consecutively, touched tests pass, and the five core docs describe the slice.
Status: done (<date>, <touched-test log>, <diff and docs evidence>, <coordinator screen look>). Brief: <archived brief>.
