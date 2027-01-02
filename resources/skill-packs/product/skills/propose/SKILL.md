---
name: propose
description: "'I have an idea', 'is this worth building', 'what next': research it and propose what to build, with sources and key screens to review. Not for agreed changes or bugs."
---

# Propose — research an idea, then propose what to build

**Research the idea, then propose what to build, interface first.** The owner has an idea, or a product in use needs its next step. Read what the owner shared, find what is missing, set the idea against that evidence, and propose something the owner reviews.

**Every claim is a hypothesis with a source until people use and pay.** What comes out is informed hypotheses, never findings.

**Understand the owner first, research second, ask for decisions last.** A few opening questions keep the research from answering the wrong idea (§ 1). They never replace it: questions sharpen what the owner already thinks, and research brings in what the owner doesn't know yet.

**Not for an agreed change, a bug or a small UI change.** Those go straight to a plan or a build, as does anything the owner has already decided and asks to have built. One thing comes before the build: a visible change that leaves a choice about layout, controls or what is shown gets one picture for the owner (the `ui-design` skill).

**The owner decides; the agent owns the evidence.** The owner owns the thesis, the segment, what gets built and when. The agent owns the evidence and the proposal artifact, and says plainly where the evidence and the owner's idea disagree.

## Steps

### 1. Read what was shared, then what already exists

**Read the owner's material and the product's existing record first.** Read all supplied notes, research, data, links, screenshots and competitor names, then any brief, decision log and earlier proposal.

**Use the repository's existing equivalent of a proposal.** Duplicated proposals lose decisions between them. Rewrite an existing Markdown proposal once as HTML in the same place, removing the Markdown in that change while git keeps its history. On a rerun, start from the existing proposal (§ Running it again).

**When the product implements a published method, write its steps before the use cases.** Put those steps in the brief, above its use cases. Use the `app-lifecycle` skill's brief or the product's equivalent. Give each step a source, have the owner identify the authority and any simplification, then order the use cases accordingly. Check the first use case against the authoritative document as the first thing a new user does.

**Before researching a new idea, ask up to three questions about what only the owner knows.** Research and screens built on a wrong guess about them are wasted.

- **Ask only what changes the research and what nothing shared already answers.** Often that is one question, or none. Good ones: "Is this for yourself, for people you work with, or for people who will pay?" and "Who has this problem, and what happened the last time?" The first sets how much to do: for something only the owner will use, leave the segment, the value proposition, the value curve and pricing out of the research, the page and the brief.
- **Leave out anything that needs options compared.** A segment, a price or a design is a decision, and it waits for the evidence (§ 7).
- **Send them in one message, in plain words, and say they can skip any.** A question skipped, or a run with nobody to answer, becomes a stated assumption, and the work goes on.
- **Record the answers as the owner's view, by the kinds in § 3.** They open the proposal's research, so the owner can correct them.
- **Interview at length only when the owner asks for it.** Then ask one question at a time, each following from the last answer, and stop when they say so.

### 2. Research what is missing

- **Research up to five alternatives the people in question actually use, including doing nothing.** Include substitutes such as spreadsheets, agencies and manual workarounds, keeping them distinct from direct competitors. When installed, apply `competitor-analysis` § Output structure with five as the cap across all alternatives. Omit market-size, share and funding figures without sources.
- **Research an open segment and compare the value offered.** Apply `market-segments` and `beachhead-segment` while the segment remains open. Apply `value-proposition` and `value-curve` for the proposition and curve against alternatives.
- **Gather what people say when the owner wants it.** Use reviews, forums, Reddit and X for problems and people's words, without inferring prevalence or willingness to pay from those comments.
  - **Each quote is verbatim, checked against the page as fetched.** Include its link and the date read.
  - **Leave out posts by a vendor, its staff or its affiliates.** Also exclude paid or promoted posts. Keep only independent posts: astroturf reads as demand.
  - **Flag quotes fetched through mirrors or archives.** Say when blocked fetching required that route.
- **Every source gets its address and the date it was read.** A claim without a source is your own.

**Handle standalone market research here without building a proposal.** For requests covering competitors, segments, a value proposition, a value curve or people's comments, follow this order without a proposal. Gather people's comments alongside under the same rules:

1. The alternatives: `competitor-analysis`.
2. The segments: `market-segments`, then `beachhead-segment` while the first one is open.
3. The value proposition for the chosen segment: `value-proposition`.
4. The value curve against the alternatives: `value-curve`.

Finish by marking every claim by kind (step 3); standalone research ends there.

### 3. Mark every claim by kind

**If the proposal doesn't show each claim's source and mark the agent's own inferences, it is assumptions in a confident tone.** For new products, most evidence is other people's words interpreted by a fluent model.

| Kind | Example | Used as |
|---|---|---|
| Observed fact or reported behavior | a published price; a review saying "I export it to a spreadsheet every Friday" | evidence, with source and date |
| Owner constraint or preference | "I want to start with educators"; "no mobile app" | a decision: recorded, not argued with |
| Agent inference | "educators will pay, because they already pay for a similar tool" | marked as the agent's, with the evidence it rests on |
| Unsupported assumption | "teams will switch within a month" | named, and tested before anything rests on it |

- **A competitor's marketing is evidence of how it positions itself.** It does not establish capabilities or customer outcomes.
- **The owner's preference is a decision; the owner's assertion is a hypothesis.** "I want this segment" records a choice. "This segment will pay" remains a hypothesis sourced only to the owner; say so in the proposal.

### 4. Check feasibility before drawing screens

**Check what may not exist or may not be allowed before drawing screens.** Screens of something that can't be built waste the owner's review. Check the API, the platform rule, access to the data, or a cost per user that eats the price, and say what you checked.

### 5. Propose

- **One direction when the evidence clearly favors it; two or three, with their trade-offs, when the choice is real.** Inventing alternatives hides the recommendation.
- **Show rough builder-hour size and lasting obligations beside every option.** Label size as an estimate; lines of code can help when useful. Name what it adds to run: each service, store, job or vendor the product keeps. Put this beside directions and open decisions, so the owner sees the cost while choosing. Use the measured-turn guidance in `references/proposal.md`.
- **List the services the first version needs, with the monthly cost and whatever is slow to get.** A domain, a payment account's checks or a store's review can take days. Name them here and ask for no account yet: screens on sample data need none.
- **Explain each direction's audience, value proposition, scope and advantage over alternatives.** State what its first version does and deliberately leaves out.
- **For a new product, optimize the time to learn, not completeness.** A first user stays for a few key jobs done well, not for fifty features. Build the fewest jobs that make the value proposition true, polish their common path, and put them in front of real users as soon as they work. Everything else waits for what those users do.
- **A product charges its first real users unless the owner makes it free.** Whether people pay is part of what the first version learns, and a free product is an exception the owner names.
- **Mark every requirement by its evidence: seen in use, asked for by a named person, or assumed.** The first version holds the key jobs and the value proposition. An assumed requirement beyond them goes on the leave-out list with the trigger that brings it back. The same test applies to detail inside a requirement that stays.
- **Weigh each part of the first version by what people will see against what it costs.** Put visible, cheap parts early: a landing, displayed pricing and example data filling every screen. Add hard logic once the product is worth it.
- **When users send work to outsiders, the first version offers those outsiders their own.** A document to sign, a booking link, a form or an invoice reaches someone with no account. The confirmation they see once their task is done offers it, and nothing before then, because their task carries the sender's value. Emails to them stay free of it, since there it can count as marketing they never agreed to. It costs a link, and every invite sent without it is reach the product never gets back.
- **Show each agent a direction includes as a card, never as one word.** "An assistant" hides the decision the owner has to make. The card names the agent's job, every tool by what it does, what it must never do, what code enforces rather than its instructions ask, and what waits for a person's click. An action that can't be taken back, such as a charge, a sent message or a deletion, waits for a click. Apply the `embedded-agents` skill, with `app-stack` installed, or write those parts without it.
- **Name the weakest consequential assumption.** Choose the one that, if wrong, changes the recommendation. A shaky detail that changes nothing can wait, even if it is the weakest overall.
- **Recommend one direction and give the reason.** Make the choice explicit in the artifact.

### 6. Build what the owner reviews, interface first

**Build one self-contained HTML page with research, decisions and key screens.** The page opens from its file without a server or build, with its sections in this order:

1. Research, marking every claim by kind and source (§ 3).
2. Alternatives.
3. Segment.
4. Value proposition and value curve.
5. Recommendation (§ 5), with each agent's card and the impact-and-effort grid.
6. Jobs map.
7. Key screens.
8. Open decisions.
9. Hypotheses, including the weakest consequential assumption and its experiment.

- **Map jobs before drawing one high-fidelity screen per key job.** Number each job in the user's words, naming its screen, the question that screen answers and its primary action. Each screen shows its job's number and realistic sample data labeled as such. When replacing a familiar tool, start from its structure and justify departures. Where an agent waits for a click, the screen carrying that button is a key screen.
- **Apply the `ui-design` skill.** Read the method first, with `app-stack` installed, or use the jobs map, `frontend-design` direction, token values and a checked screenshot without it. Embed and compose an existing kit's CSS inside the HTML. Polish the whole page for a new product or a larger initiative, since it gets shared with readers and stakeholders; a small proposal, such as a choice between two navigation designs, gets this on its screens, and the page around them only has to be readable. For new products, choose one subject-grounded direction and keep values in tokens. Where the method is present, check screenshots against it before the owner sees them.
- **Show each key journey as a clickable prototype that the screen's own controls advance.** Separate pictures show fragments. Clicking through one screen at a time shows the owner what will happen. Make interactive HTML for two or three key journeys, focusing on the ones a change alters. The control the user would press takes the owner to the next screen. Leave out screen pickers such as menus, tab strips or dropdowns, and canvases of side-by-side static screens. Put the prototype in the proposal page, or link its own HTML page beside the proposal when large. Keep prototyping inside that HTML. The first working version takes hours and tests the full flow. The owner can choose a screens-only build inside the app, for example for a long journey through existing screens.
- **Charts follow `dataviz`'s rules in any agent.** In Claude Code, apply the built-in `dataviz` skill. In any other agent, follow its rules:
  - The form first: sometimes a number, not a chart.
  - One axis, and a legend for two or more series.
  - Color follows the entity; status colors only for status.
  - Text in text colors, never a series color.
  - Look at the render.

  Draw the value curve, segment scores and impact-and-effort grid. The grid weighs § 5's first-version parts and next builds by what people will see against cost. Mark "do first".
- **Fresh eyes before the owner: a fresh session reads the page first.** It gets only the page's screenshots (a tall page cut into ordered parts) and a reader's role, never the brief or the code. Ask what the page is, what the reader would decide from it and what is unclear, then fix what they cannot explain. This checks the page itself: no app crawl or sign-in. For landing, pricing, onboarding or teaching screens in it, apply the `newcomer-check` skill to those screens as well, captured without the page around them.
- **Name key screens and what to inspect before any plan.** Give the owner that preview.
- **Define the customer experiment and what would change the recommendation.** Include hypothesis ID, participants, task, observed behavior and the decisive result. Building the first version and putting it before paying users is often the experiment.

### 7. Ask only what the evidence can't decide

**Keep questions in the artifact and record every answer durably.** Ask only the few questions evidence cannot decide, about the owner's values, segment or scope. Put each in open decisions with options, a recommendation and its reason. Each option shows its rough builder-hour estimate and what it adds to run (§ 5).

**Support both saved page picks and choices copied into chat.** Where the host saves viewer picks, let the person pick on the page and read those picks next iteration. Claude.ai artifacts can save picks. For local files and other hosts without saved picks, provide a button copying choices as text for chat; direct chat answers also work. The same file supports both paths. When the owner can't open the page, for example on a phone, send its open decisions in one chat message: numbered, options lettered, the recommended one marked, so "1 yes, 2b" answers them.

**Write each pick into HTML and the decision log immediately.** Do this in the same turn whichever way it arrives, then republish. Host-only page storage loses choices to the next session and other agents.

**Ask these questions only here and keep decisions with the owner.** If work has an owner's page, apply `flight-deck` and link from that page to the questions. (The author's preference, as an example to replace with your own: "a person talking to Claude".) The owner may share the page like any other; the decisions remain theirs.

### 8. Write the record

**Keep the HTML file as the one durable proposal record.** Use the repository's existing location, else `docs/product/proposal.html`. Read `references/proposal.md` for its sections. Keep key screens in the record and link any large journey prototype beside it. Create no Markdown duplicate, since restating the record elsewhere loses decisions.

**In a public repository, or one that may become public, the proposal stays private.** It names competitors and prices, so this overrides the lines here on where it is kept, converted, published and linked. Keep the file outside the repository and any published page restricted to the owner. The brief says only that a proposal exists, with its date, and carries no link. Moving a committed proposal out leaves it in git's history, so settle before the first commit whether the code may ever become public. A new product's repository starts private either way; making it public is a later step of its own, on the owner's word. A repository whose history holds a proposal isn't made public, or pushed to a public one, until the owner has decided what to do about it.

**Publish from the HTML file and republish it each iteration.** Where the host publishes pages, keep the published page aligned with this file; in Claude, publish a claude.ai artifact.

| Record | Holds |
|---|---|
| The proposal artifact | research with claim kinds and sources, alternatives, segment, value proposition and curve, jobs, screens, decisions, hypotheses and experiments |
| The brief (or the product's refined idea) | the accepted segments, value propositions, personas, competitive position, jobs and use cases; all but the jobs and use cases marked chosen or assumed |
| The decision log, if there is one | the choices made, their reasons, what would reopen them |

**After the owner accepts, copy who it is for and why into the brief.** Segments, value propositions, personas, jobs and the value curve's result (each factor's position and scores) live in the repository, because a published page is out of the next agent's reach. Mark each segment, value proposition, persona and position chosen or assumed, with what would change it: before real use, the first segment is usually a guess. Link the page as evidence for the research and scores. From then on, where the two differ, the brief is current. Update the decision log where needed too. Keep the brief to these; the proposal holds the reasoning, so don't restate it. For a SaaS, apply the `app-lifecycle` skill with the accepted artifact.

**Plan complex changes next, opening with assumptions the owner must review.** After acceptance, the next step for a complex change in any product is a plan. Explain what the ask means in this product, any wrong number or word the owner supplied, and what needs their decision.

**Before a plan builds a mechanism, offer the owner a simpler version that rests on fewer assumptions.** Each layer can protect an untested assumption. A planner making a rule work can miss whether the rule matters. For a scheduler, timer, state machine, throttle, provider webhook or new role, name its assumptions and the evidence for each. Offer one or two simpler versions that still test those assumptions, with each version's size, what it measures and what would bring the mechanism back. Try a person's click, one control where two were planned, scope sized to real data, or a measure read from existing tables. A simpler mechanism can keep the same guarantee, or a rare case can be stated and left out of the build. Recommend one and say why. The owner decides, and their belief that the full version is worth it is enough to choose it. Apply this even when the owner set the rule, since nobody else questions it. The coordinator asks again of every part of a delegate's plan: "Which version rests on fewer assumptions, is simpler to build, and still lets us learn?" The planner may have worked without this skill. For changes without a mechanism, keep § 5's rule on alternatives.

**Put visible changes and open choices on the review page.** Use this page or a new one in the same form. Show key assumptions, high-fidelity clickable prototypes of key journeys that change (§ 6), then choices picked as § 7 describes. Keep phases, files each changes, tests and acceptance criteria in the repository's plan. Name tests touching production, its users or its data. Run them only with the owner's go.

## Running it again, once people have used it

**Rerun the proposal using what real users did and paid for.** Collect what they used, returned to and abandoned, and record its origin: analytics, payments, support or interviews.

- **Update and republish the same HTML file.** Append evidence, update conclusions, and place each dated observation under the hypothesis it bears on, by ID. Update each hypothesis's status: supported, weakened, refuted or untested. Replace the recommendation; keeping old and new together leaves the builder choosing between them.
- **Between reruns, only add dated observations.** A competitor's new price or a customer's remark goes in when it is seen, under its hypothesis or claim. Conclusions and the recommendation change at the next rerun.
- **What people say they did counts; what they say they would do is a hypothesis again.** Test what people say they would do.

Each rule's origin, the case that taught it, is in `receipts.md` beside this file; read it when a rule's edge is unclear.

## How you can tell it worked

The owner can trace every claim, saw key screens before planning, made decisions on the page or in chat, and answered only questions that needed them: a few at most before the research, the rest after it. They know which hypothesis the first users will test and what result changes the plan.

## Files

| File | Holds | Read when |
|---|---|---|
| `references/proposal.md` | the proposal's sections, the hypothesis table and the observation log, as HTML page sections | writing or updating the record |
