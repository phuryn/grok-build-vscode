---
name: newcomer-check
description: "'Review our landing', 'is onboarding clear', 'would a stranger get this': before the owner sees new or rewritten public pages, onboarding or teaching screens or copy, a plan or mock included, and at phase close for changed journeys. Blind readers play the product's personas."
---

# Newcomer check

**Whoever built a screen can't read it as a stranger.** They know what every word means and where every button goes. This check puts fresh readers in front of the screens, one persona each, and compares what they understood with what is true. It works on a public page, a mock, or a walk through the running product.

## When to run it

- **Check new copy before the owner sees it, while it is still a plan or a mock.** Wrong copy costs least to fix there, and the owner shouldn't be the first newcomer. This covers a new or rewritten public page (landing, pricing, user guide, comparison), onboarding step or teaching text. On a public page a changed sentence or a replaced image doesn't need it; a rewritten instruction in a guide, onboarding or teaching step does. A comparison page is a landing page for someone weighing an alternative, so its readers get objections too.
- **Check new or materially changed journeys at phase close**, after the visual checks and before the review series, as a step of its own. Run it before any earlier preview of a stage with new onboarding or teaching copy too, even when reviews and tests are deferred.
- **Run it whenever the owner asks** whether a page or a flow is clear.
- **Skip it for a tool only its owner will use**, unless they ask, wherever a rule or a routing table calls for it: nobody new will read its screens.

## Who reads

**Every reader is new to the product, so experience with it is never a persona trait.** The check asks how fast a new person sees the value and gets their job done. What a persona does bring is their trade, what they already know about the problem, and the words they use for it.

**Take two or three personas from the value proposition, not from your imagination.** Its Who, Why and What before give the person, the problem and what they use today. Read them in the product's brief. Where the brief has none, draft them with the `value-proposition` skill, and with `market-segments` while the segment is open.

**Each persona arrives with a job and their own measure of success; on a page, with objections too.**

| Part | Example, for a tool that signs agreements |
|---|---|
| Who, and what they know | runs a four-person agency; has signed online, never sent anything to sign |
| What they do today | emails a PDF, then chases a scan |
| Job, by name | get a client's contract signed |
| Success, by their measure | the signed contract is back today, without a phone call |
| Objections, for a page check | "Can my client sign it today without printing anything?" (deal-breaker: the job); "What does it cost for a few contracts a month?" (deal-breaker); "Can I send the Word file I already have?" (minor) |

**Write three to five objections for each persona on a page, and mark one or two as deal-breakers.** They are the doubts this person has before choosing the product: what it costs, what could go wrong, what they use today. Take them from real sales calls, support messages and reviews where they exist. A deal-breaker makes them leave. **Whether the product can do the job they came for is always a deal-breaker**, even when only a trial would prove it for their own case: the page has to say whether it can, and what they would have to do. For someone who pays, the price is often the other. Any other doubt they would settle by trying the product is minor. One doubt per question, and one a page could answer: "what do we pay for five moderators?", not "will it be cheaper than our contract?". A flow inside the product needs none: the job and the measure of success carry it, and the reader says at each screen what they need next. Give a flow objections only when its job is itself a decision, such as choosing a plan.

**The reader sees the objections only after the last screen.** Shown earlier, they tell the reader what to look for, and the check becomes a search. First the reader says unprompted what would still stop them. Keep both turns, since each finds gaps the other misses.

**Write the personas and their objections before anyone reads the page, and never from its known faults.** A persona built around a gap you already suspect confirms the suspicion and finds nothing. If you have read the page, give a fresh session the value proposition alone and let it write them.

**The owner confirms the personas once per product.** Keep them in the brief beside the value proposition, each marked chosen or assumed, with what would change it. Before a page check, see that each has objections and that its job is marked as a deal-breaker; have a fresh session add what's missing. An unconfirmed persona doesn't hold a run: use it, call it a draft, and show it with the result. Where some users read English as a second language, one persona does too.

## Run it

**Follow `references/run.md` for the captures, the answer key, the blind reader and the scoring.** `scripts/newcomer_check.py` runs the reader. In short:

1. **Choose the screens.** A page check takes the pages in the order a visitor meets them. A flow check takes one job from its first screen to the result the persona came for. On a product that had screens before its first check, also walk the main signed-in journey from its empty first screen that first time, as a flow check of its own with fresh readers, since a check of changed screens alone never reaches it.
2. **Write the answer key from the code and docs in a separate session**, before any reader starts.
3. **Give one fresh reader each persona and one screen at a time.** Readers get no brief, docs or code.
4. **Read today's version too when copy is rewritten**: the same persona, the same screens. Only a problem the new version fixed counts as fixed, and a new one shows.
5. **Score in another separate session.** Whoever wrote the copy, the fix or the personas doesn't score.

**List the secondary jobs a flow needs on the way, and check each has a way.** The scripted path hides them, and builders miss them: creating the thing a list has you pick from when it's empty, opening an object from the place that shows its name, correcting what someone else entered, coming back to finish later. Walk the ones the main job depends on. Every reader is also asked what they wanted to open, create, change or undo and couldn't. A missing one is above Low when many people meet it or the main job can't finish without it. It is a Low for a later version only when few meet it and there is a reasonable way around.

**Judge a page by the persona's deal-breakers, never by "would you continue?"** A model reader is polite and nearly always continues. Ask it to answer each objection and quote the words that told it, or to say that nothing did. The page passes when every deal-breaker is answered right, there or one obvious click away on a page that does answer it. Where the full answer needs a fact only the visitor holds, giving the product's side of it is enough. The objections are a test, not a list of copy to add: a doubt only use can settle, such as whether their audience will take to it, is no finding. A doubt the reader raised unprompted can be one even when every objection is answered.

**On a page, success is the decision the persona can now make.** A page can't return a signed contract, so score whether they know if it would, and what they'd do next.

**Judge a flow by the job.** Did the reader reach the result by their own measure of success, on which screen did they first see what the product is worth to them, where did they take a wrong turn, and which secondary job had no way?

## What you hand over

**Record every finding in one table, with who confirmed that it is real.** Keep it with the product's docs, in `docs/product/newcomer-findings.md` by default, so each run adds to the last.

| # | Screen | Persona | The reader's words | What they couldn't tell or got wrong | Severity | Confirmed real by | Fixed |
|---|---|---|---|---|---|---|---|

- **Triage by consequence**, as `independent-review` § Triage does. Fix findings above Low before the owner's look or the review series, and list the Lows. Write a fix to the words under the `ui-design` skill's copy rules, where it is installed. Then run a fresh reader for that persona on the changed screens.
- **State a result as "N found, M confirmed", and say by whom.** The owner or a real user confirms; a scoring model's agreement is not confirmation. Give no share of all issues, since nobody knows the total.
- **A fix that answers one objection for one reader proves only that.** It says nothing about how often the check finds such gaps.

## What it can't tell you

**It finds what the screens fail to explain, not whether people will buy or stay.** Model readers know idioms, forgive clutter and read every word. They take the product's own objects as given, so whether one of them is needed at all stays the owner's question. They miss steps taught in the wrong order, reasons a method needs and matters of taste. So it never replaces the owner's look or real users: a few of them on the same screens, with the same jobs and objections, show what it missed.

Each rule's origin, the case that taught it, is in `receipts.md` beside this file; read it when a rule's edge is unclear.

## How you can tell it worked

On a page, every deal-breaker has a right answer quoted from the screens or one obvious click away, and each persona could decide. In a flow, each persona finished their job. In both, the findings table says who confirmed each finding and what was fixed.
