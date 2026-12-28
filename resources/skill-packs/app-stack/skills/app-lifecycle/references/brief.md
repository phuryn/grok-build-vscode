# The product brief

**What it is for:** who the product is for and what it does for them — segments, value propositions, personas, how it competes, jobs to be done and use cases. The product section of the agent instructions keeps the one-paragraph summary, the users in one line each, who can do what, scope and the data invariants; **the brief holds the depth behind them and restates none of them.**

**Read it** before planning a phase or a stage, before writing a use case or a flow, and when judging whether a change serves anyone.

**Written at:** stage 0, with the owner. What the owner's idea does not settle becomes an open entry in the decision log, not an unmarked guess here. Product-discovery skills can sharpen a draft; what they produce is a draft the owner confirms.

**Rules**

- **Use cases are written here and only here.** Number them; other documents (flows, tests, the plan) point to them by number.
- **Mark each segment, value proposition and persona *chosen* or *assumed*.** Before real use, the first segment is usually a guess the product still has to rest on. *Chosen* is the owner's, with its date; *assumed* names what it rests on and what would change it. An accepted proposal keeps the research and sources behind them, and the brief links it. In a repository that is public, or may become so, the brief carries no link and says only that a proposal exists, with its date. Where the two differ, the brief is current.
- **"What would change it" is something a later session can check.** Give a number, where it is read, and the date or sample size from which it counts: "fewer than 30% of active workspaces have a second member, 60 days after launch, from the production totals". Where nothing can be measured, name who is asked. The check runs when a phase is planned (`plan.md`).
- **It stays one file.** Personas and the competitive position are drawn from the value proposition, and separate files drift apart.
- **Competitors go here by kind, and their names and sources stay in the proposal, or the research record when there is none.** A competitor's move is a dated observation there. When it would change a position, *chosen* or *assumed*, ask the owner, then change the row.
- **Shipping a feature doesn't raise its score.** The factors are the segment's needs, scored on what customers say and do (the `value-curve` skill), so mark the row "shipped <date>, score assumed until customers use it".
- **The brief describes the product as it is meant to work now.** Where it is going belongs in the strategy, and only once the owner has confirmed it.

## Skeleton — copy from here

```markdown
# Product brief

Who the product is for and what it does for them: segments, value propositions, personas, how it competes, jobs to be done and use cases. Read it before planning a phase or a stage, before writing a use case or a flow, and when judging whether a change serves anyone. The product section of the agent instructions keeps the one-paragraph summary, the users in one line each, who can do what, scope and the data invariants; this file holds the depth behind them and restates none of them.

## Segments

<The distinct user groups, one bullet each. Name the first customer, and distinguish the payer from any anonymous public. End each with *chosen* (date) or *assumed* (what it rests on, what would change it).>

## Value propositions

<For the first segment's customer, the six parts: who, why, what before, how, what after, alternatives (the `value-proposition` skill). For every other actor, one bullet: the outcome they get, the alternative they use today, and why this product is worth choosing. Mark each *chosen* or *assumed*, as above.>

## Personas

<Two or three, from the value propositions, for the newcomer check (the `newcomer-check` skill). Each: who they are and what they know about the problem, what they do today, the job they come for, how they would know it worked, three to five objections to choosing the product, one or two marked as deal-breakers (whether it can do that job is always one), and *chosen* or *assumed*. All are new to the product, so experience with it is no trait.>

## How we compete

<For the first segment, at most seven factors, from the accepted value curve; name the scale. *Not competing* is a position too. A gap we may close is a backlog entry with its trigger, and the row points to it. Leave the section out until there is a curve.>

| Factor (the customer's need) | Position: lead, parity or not competing | Our score | Alternatives' scores, by kind | Read on | *Chosen* or *assumed*, and what would change it |
|---|---|---|---|---|---|

## Jobs to be done

<The important jobs as "When …, I want …, so …" statements, in the user's voice, each with how the user would measure success.>

## The method

<Only when the product implements a published method: its steps in order, a source for each, which source the owner names as the authority and which as the simplification. The use cases below follow this order; the first is the authority's first step, the first thing a new user does.>

## Use cases

<Numbered end-to-end journeys. Each starts with an actor and an action and ends with an observable result. This is the only place they are written; other documents point here by number.>
```

## A filled example, by kind

For a live Q&A product:

- **Segments:** solo educators and creators running cohorts and webinars (the first customer; chosen, with its date); small teams running all-hands, community calls and conference tracks (assumed; no team has paid yet, and three that decline would change it); the audience — anyone with a phone and a code, never the customer (chosen, with its date).
- **A value proposition (assumed, from the owner's own sessions; fewer than 5 of the first 20 hosts opening a second room within 30 days, from the production totals, would change it):** for the host, every question in one ranked list instead of a chat scroll, moderation before anything reaches the screen, nothing lost when the session ends — against the incumbent tool, the same core for less, with an API the host's agent can use.
- **A row of how we compete (0–100):** find the questions that matter without watching a chat | lead | 80, assumed | the incumbent tool 70, the meeting's own chat 20 | <date> | assumed from reviews; 5 of 10 interviewed hosts calling the chat good enough would change it.
- **A job:** *When I'm presenting, I want questions collected and ranked without watching a chat, so I answer the ones that matter in the time I have.* Success: the top questions answered before the session ends, without a helper.
- **A persona (assumed, from the owner's own webinars; 3 of 5 interviewed hosts having a helper would change it):** a trainer who runs a weekly webinar alone, reads the chat between slides today, and comes to collect questions for Thursday. It worked if nobody writes in to ask how to join. Objections: "Can I collect questions without reading the chat between slides?" (the job) and "What does it cost for 80 people?" (deal-breakers); "Do my attendees need an account?" (minor).
- **A use case:** *1. A host opens a room → the audience joins by code on their phones → asks and upvotes → the projector shows the top questions, ranked.*
