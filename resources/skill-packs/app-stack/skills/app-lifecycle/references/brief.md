# The product brief

**What it is for:** who the product is for and what it does for them — segments, value propositions, personas, jobs to be done and use cases. The product section of the agent instructions keeps the one-paragraph summary, the users in one line each, who can do what, scope and the data invariants; **the brief holds the depth behind them and restates none of them.**

**Read it** before planning a phase or a stage, before writing a use case or a flow, and when judging whether a change serves anyone.

**Written at:** stage 0, with the owner. What the owner's idea does not settle becomes an open entry in the decision log, not an unmarked guess here. Product-discovery skills can sharpen a draft; what they produce is a draft the owner confirms.

**Rules**

- **Use cases are written here and only here.** Number them; other documents (flows, tests, the plan) point to them by number.
- **Mark each segment, value proposition and persona *chosen* or *assumed*.** Before real use, the first segment is usually a guess the product still has to rest on. *Chosen* is the owner's, with its date; *assumed* names what it rests on and what would change it. An accepted proposal keeps the research and scores behind them, and the brief links it.
- **The brief describes the product as it is meant to work now.** Where it is going belongs in the strategy, and only once the owner has confirmed it.

## Skeleton — copy from here

```markdown
# Product brief

Who the product is for and what it does for them: segments, value propositions, personas, jobs to be done and use cases. Read it before planning a phase or a stage, before writing a use case or a flow, and when judging whether a change serves anyone. The product section of the agent instructions keeps the one-paragraph summary, the users in one line each, who can do what, scope and the data invariants; this file holds the depth behind them and restates none of them.

## Segments

<The distinct user groups, one bullet each. Name the first customer, and distinguish the payer from any anonymous public. End each with *chosen* (date) or *assumed* (what it rests on, what would change it).>

## Value propositions

<One bullet per actor: the outcome they get, the alternative they use today, and why this product is worth choosing. Mark each *chosen* or *assumed*, as above.>

## Personas

<Two or three, from the value propositions, for the newcomer check (the `newcomer-check` skill). Each: who they are and what they know about the problem, what they do today, the job they come for, the question they arrive with, how they would know it worked, and *chosen* or *assumed*. All are new to the product, so experience with it is no trait.>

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
- **A value proposition (assumed, from the owner's own sessions; hosts who stay with the chat would change it):** for the host, every question in one ranked list instead of a chat scroll, moderation before anything reaches the screen, nothing lost when the session ends — against the incumbent tool, the same core for less, with an API the host's agent can use.
- **A job:** *When I'm presenting, I want questions collected and ranked without watching a chat, so I answer the ones that matter in the time I have.* Success: the top questions answered before the session ends, without a helper.
- **A persona (assumed; five interviews with hosts would change it):** a trainer who runs a weekly webinar alone, reads the chat between slides today, comes to collect questions for Thursday, and arrives asking "Do my attendees need an account?" It worked if nobody writes in to ask how to join.
- **A use case:** *1. A host opens a room → the audience joins by code on their phones → asks and upvotes → the projector shows the top questions, ranked.*
