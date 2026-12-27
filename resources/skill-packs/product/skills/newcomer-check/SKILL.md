---
name: newcomer-check
description: "'Review our landing', 'is onboarding clear', 'would a stranger get this': before the owner sees new or rewritten landing, pricing, onboarding or teaching screens or copy, a plan or mock included, and at phase close for changed journeys. Blind readers play the product's personas."
---

# Newcomer check

**Whoever built a screen can't read it as a stranger.** They know what every word means and where every button goes. This check puts fresh readers in front of the screens, one persona each, and compares what they understood with what is true. It works on a public page, a mock, or a walk through the running product.

## When to run it

- **Check new copy before the owner sees it, while it is still a plan or a mock.** Wrong copy costs least to fix there, and the owner shouldn't be the first newcomer. This covers a new or rewritten landing page, pricing page, onboarding step or teaching text. On a landing or pricing page a changed sentence doesn't need it; a rewritten instruction on an onboarding or teaching step does.
- **Check new or materially changed journeys at phase close**, after the visual checks and before the review series, as a step of its own. Run it before any earlier preview of a stage with new onboarding or teaching copy too, even when reviews and tests are deferred.
- **Run it whenever the owner asks** whether a page or a flow is clear.

## Who reads

**Every reader is new to the product, so experience with it is never a persona trait.** The check asks how fast a new person sees the value and gets their job done. What a persona does bring is their trade, what they already know about the problem, and the words they use for it.

**Take two or three personas from the value proposition, not from your imagination.** Its Who, Why and What before give the person, the problem and what they use today. Read them in the product's brief. Where the brief has none, draft them with the `value-proposition` skill, and with `market-segments` while the segment is open.

**Each persona arrives with a job, a question and their own measure of success.**

| Part | Example, for a tool that signs agreements |
|---|---|
| Who, and what they know | runs a four-person agency; has signed online, never sent anything to sign |
| What they do today | emails a PDF, then chases a scan |
| Job, by name | get a client's contract signed |
| Question they arrive with | "Does my client need an account?" |
| Success, by their measure | the signed contract is back today, without a phone call |

**Write the personas before anyone reads the page, and never from its known faults.** A persona built around a gap you already suspect confirms the suspicion and finds nothing. If you have read the page, give a fresh session the value proposition alone and let it write them.

**The owner confirms the personas once per product.** Keep them in the brief beside the value proposition, each marked chosen or assumed, with what would change it. An unconfirmed persona doesn't hold a run: use it, call it a draft, and show it with the result. Where some users read English as a second language, one persona does too.

## Run it

**Follow `references/run.md` for the captures, the answer key, the blind reader and the scoring.** `scripts/newcomer_check.py` runs the reader. In short:

1. **Choose the screens.** A page check takes the pages in the order a visitor meets them. A flow check takes one job from its first screen to the result the persona came for.
2. **Write the answer key from the code and docs in a separate session**, before any reader starts.
3. **Give one fresh reader each persona and one screen at a time.** Readers get no brief, docs or code.
4. **Read today's version too when copy is rewritten**: the same persona, the same screens. Only a problem the new version fixed counts as fixed, and a new one shows.
5. **Score in another separate session.** Whoever wrote the copy, the fix or the personas doesn't score.

**List the secondary jobs a flow needs on the way, and check each has a way.** The scripted path hides them, and builders miss them: creating the thing a list has you pick from when it's empty, opening an object from the place that shows its name, correcting what someone else entered, coming back to finish later. Walk the ones the main job depends on. Every reader is also asked what they wanted to open, create, change or undo and couldn't. A missing one is above Low when many people meet it or the main job can't finish without it. It is a Low for a later version only when few meet it and there is a reasonable way around.

**Judge a page by the persona's own question, never by "would you continue?"** A model reader is polite and nearly always continues. Ask it to answer the question and quote the words that told it, or to say that nothing did.

**On a page, success is the decision the persona can now make.** A page can't return a signed contract, so score whether they know if it would, and what they'd do next.

**Judge a flow by the job.** Did the reader reach the result by their own measure of success, on which screen did they first see what the product is worth to them, where did they take a wrong turn, and which secondary job had no way?

## What you hand over

**Record every finding in one table, with who confirmed that it is real.** Keep it with the product's docs, so each run adds to the last.

| # | Screen | Persona | The reader's words | What they couldn't tell or got wrong | Severity | Confirmed real by | Fixed |
|---|---|---|---|---|---|---|---|

- **Triage by consequence**, as `independent-review` § Triage does. Fix findings above Low before the owner's look or the review series, and list the Lows. Then run a fresh reader for that persona on the changed screens.
- **State a result as "N found, M confirmed", and say by whom.** The owner or a real user confirms; a scoring model's agreement is not confirmation. Give no share of all issues, since nobody knows the total.
- **A fix that answers one question for one reader proves only that.** It says nothing about how often the check finds such gaps.

## What it can't tell you

**It finds what the screens fail to explain, not whether people will buy or stay.** Model readers know idioms, forgive clutter and read every word. They miss steps taught in the wrong order, reasons a method needs and matters of taste. So it never replaces the owner's look or real users: a few of them on the same screens, with the same questions, show what it missed.

Each rule's origin, the case that taught it, is in `receipts.md` beside this file; read it when a rule's edge is unclear.

## How you can tell it worked

Every persona's question has an answer quoted from the screens, each persona could make their decision from the page or finish their job in the flow, and the findings table says who confirmed each finding and what was fixed.
