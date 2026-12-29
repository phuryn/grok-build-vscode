# The product plan

**What it is for:** the phases and stages that carry the product from its first screen to release and beyond, each with its scope and status. **The status lives here, and only here.**

**Read it** when planning the next stage, when asked what is done or what comes next, and at every release.

**Rules**

- **Phases start from the default stages** (`stages.md`) **or from a capability row** (`capabilities.md`). A product's plan may merge, split or reorder the default stages; its plan wins.
- **Stage skips and deferrals name the owner's decision and return trigger.** A broad go does not waive an unnamed stage. For example: "Owner deferred browser permission proof until the second role exists; resume before that role ships."
- **Planning a phase starts by checking what the product assumes.** Read the brief's "what would change it" lines and the decision log's reopening triggers against real use. Read totals only, read-only, under the product's rules for production access; keep the read as a script once it is done a second time. Re-read any curve row the phase rests on. A trigger that has fired goes to the owner as a question, with the numbers and how small they are. Only the owner changes a segment, a position or a decision; then the brief and the log change in the same turn.
- **Each stage states its own done-when: what a person can check when it is finished.** The default stages' done-whens are a starting point; write the product's own.
- **State the phase split, cadence and builder-hour estimate in the plan message.** The coordinator chooses boundaries for what agents can handle, what slows them down and what improves quality. Apply `independent-review` for cadence; two to four phases usually fit a first version. The suggested SaaS grouping is stages 0–3, 4–7 and 8–9, not a mandate. Put phase boundaries at deploying pushes: a phase that spans one gets a review round in its middle.
- **Warn in the plan when a candidate builder's quota may run short.** Read each candidate's remaining quota and compare it with the phase estimate. Apply the `delegation` skill to express available time from measured usage or mark it unknown. Keep the proposed builder in the plan and flag the risk, since early estimates can run high.
- **Offer guided setup in the first plan message after proposal approval.** List the services the product needs and when. Ask which accounts exist, including Netlify or Railway, and reuse access already verified for this product. “Can I walk you through what's missing now (recommended), or later?” Keep building screens on sample data either way.
  - **Start with GitHub for code and Supabase for data.** The owner signs up. Create Clerk's development app for sign-in without an account, for the owner to claim later. Choose the host now (`default-choices.md` § Hosting). Sign up when the app first goes online. Leave the domain, email provider and Clerk production for go-live. If the app sends its own mail, set up that provider in the stage building it. Clerk sends sign-in emails. Google sign-in needs no setup on its development instance and needs its own credentials at launch (Clerk, `2026-12-28`).
  - **Walk through one service at a time.** Explain its job and cost in plain words. Give the sign-up link, suggesting GitHub sign-in where offered and the same account and email throughout. Use the provider's CLI, explain what approval allows, let the owner approve, then verify before moving on. Apply `environments` § Who holds what. Keep the CLI's device code visible beside its link. Sign-up can drop it from the link and the owner must type it at the end (Railway, observed `2026-12-28`). Never put a password, emailed code or key in chat. Save credentials in the appropriate uncommitted operator file.
  - **Mark a service ready only after testing this product's resource.** Keep a resumable checklist in the plan or status file with each next step and proof. “Signed in, project still to create” stays open. Ask once with a default for any later gap. Group production keys into one go-live task (apply `release-gate`).
- **Estimate the whole plan and each part in rough agent-builder hours.** Label estimates as estimates and state the unit. Take each number from measured turns in a recorded stage or phase of the same shape in the product's estimates table and name it (the `flight-deck` skill records them), or call it an assumption. A delegate's or a research note's hours are used as given only when they say how they came from the table; otherwise their unit is unknown, often a person's, so scale them by the table's ratio of actual hours to unscaled estimates, or call them an assumption. A build of another shape is no basis. Record the first phase's actual builder hours beside its estimate. When the table holds earlier unscaled estimates beside their actual hours, scale an estimate read from the code by the ratio of actual hours to those estimates and say so in the plan message; a number taken from a recorded phase is already measured. Options put to the owner also show their rough builder-hour estimate and lasting service, store, job or vendor obligations beside each option.
- **Budget phase reviews, coordinator checks and owner waits in wall-clock time.** State elapsed-time costs separately. Give the owner two times: when they can try the phase, and when its reviews close. Count measured full gate runs and the review series in phase wall-clock estimates, including a gate rerun after fixes when needed. Stage estimates count touched tests and coordinator checks. Count the builder's touched tests in builder hours and the coordinator's checks in wall-clock time.
- **Plan for the host's payload limits in the phase adding uploads.** Record the host's buffered and streamed limits, the largest accepted input and headroom for the largest output. Apply the `release-gate` skill for the host limits. Include the maximum-size fixture in the Publish journey and state its key screen timing ceiling.
- **Keep stage checks light and complete the phase checks in order.** Schedule touched tests and coordinator checks for each stage. Before the closing preview and any deploying push, schedule the full gate, visual checks, any newcomer check, docs check and review series. Apply `release-gate` § Stage and phase close. For earlier test site updates apply § The owner's preview.
- **Keep owner-tried status on each visible phase, separate from technical completion.** Awaiting a preview does not hold the next runnable phase. Keep explicit owner-only done-when evidence open, with technical readiness recorded separately. Fold feedback in before review when it arrives in time. Later feedback becomes stages of the phase in flight. Only exclusive owner decisions wait. Stage 3 retains its sample-data owner click-through done-when. The release go message names every visible phase not tried.
- **Each stage line names its journeys, specs and evidence for completion.** Include scope, done-when, status and the brief: active while in flight, archived when done (`stage-brief.md`). At stage end, mark it done against its done-when or state what keeps it open. List the journeys it changes and their committed end-to-end specs; stages adding no journey say so.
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
