# propose: receipts

Each heading is a rule from `SKILL.md` or its references, with the case that taught it.

## Before researching a new idea, ask up to three questions about what only the owner knows.

- `2026-10-27`, the owner had rejected an interview skill: another collection's users found "10+ questions at once" unbearable, and decisions got lost between the interview, the spec and the tickets.
- `2026-12-28`, the owner reopened it: "maybe interviewing user is not about making decisions, it's about understanding his point of view, and decisions are more formal and can happen later". The same day a blind reader in the role of a piano teacher stopped at a proposal that assumed they wanted to sell. So the questions are few, come before the effort, and leave decisions on the page.

## When the product implements a published method, write its steps before the use cases.

- `2026-11-03`, an evals product's accepted proposal, brief and UX replan all began with production traces although the method starts earlier; the owner's article had been read only to check quotes, never compared with the plan.

## Gather what people say when the owner wants it.

- `2026-11-01`, an evals product's market research: these rules made its quotes usable, and had to be written into the brief because no skill held them.

## Handle standalone market research here without building a proposal.

- `2026-11-01`, an evals product: such a request took four skills composed by hand, in an order none of them stated.

## Weigh each part of the first version by what people will see against what it costs.

- `2026-11-03`, an evals product spent ten review rounds on hard logic before it had a landing; the owner: "Seeing app with all those elements that costs a little is wow. Debugging hard logic for hours isn't."

## When users send work to outsiders, the first version offers those outsiders their own.

- `2026-12-07`, an e-signature product launched with one small link on the signer's last screen. Its owner, signing a provider's agreement through the category leader on a phone that day, saw the leader offer itself to the signer only once signing was done, and asked that any product whose users invite outsiders carry that from its first build.

## Map jobs before drawing one high-fidelity screen per key job.

- `2026-11-07`, a static discovery page: a cold reader valued the jobs map most; matching numbers connected its rows to screens.

## Apply the `ui-design` skill.

- `2026-11-03`, an evals product's artifact imitated its kit and invented borderless buttons; the owner caught those and misaligned chips.

- `2026-12-14`, the owner noticed sessions checking their artifacts' renders at several widths and themes, and polishing pages built only to report or ask. A page reporting the work's status, never a product's own status page, only has to be readable; a proposal for a new product or a larger initiative stays polished, since the owner shares those with readers and organizations share them with stakeholders. The Artifacts tool's own guide asks every page to look like a studio's work, which is the push this rule answers.

## Charts follow `dataviz`'s rules in any agent.

- `2026-11-07`, a static discovery page: a scatter was unreadable; a labelled 3×3 grid with a legend read clearly.
- `2026-11-07`, read: Claude Code has a built-in `dataviz` skill.

## Fresh eyes before the owner: a fresh session reads the page first.

- `2026-11-07`, a static discovery page: screenshots alone exposed a reversed label, a band contradicting its chart title and screens disconnected from jobs.

## Ask these questions only here and keep decisions with the owner.

- `2026-09`, a live Q&A product: the agent asked "what if there is a single user and no moderator?", and the answer, moderated by default with a switch to turn it off, went into the build prompt.
- `2026-11-07`, the author's preference: "a person talking to Claude".

## Build one self-contained HTML page with research, decisions and key screens.

- `2026-10-16` to `2026-10-21`, a monitoring product. Competitor and market research over three days led to a first-version spec the owner reviewed (`2026-10-18`), then a prototype of every screen on simulated data, then the build. A pre-order test was dropped for a narrower first version that works. No tickets anywhere: the reviewed artifact was the unit of work.

## Show each key journey as a clickable prototype that the screen's own controls advance.

- `2026-11-07`, the author dropped the separate prototype: "building an app like the first version that works is like what? A few hours." Screens "perhaps with some dynamic elements, perhaps clickable" in one artifact with the research and the decisions are enough, and the plan for a complex change grows the same page.

- `2026-12-17`, an evals product's plan showed journeys as 11 step-by-step pictures in a document. The owner wrote "I'm still not sure what will happen step by step". The owner then said "we cannot simulate interface in the app when planning by default. That's not the right approach. That's what prototype artifacts are for", and "I would rather have a person to click and click to switch screens, not select another option in the menu or in the drop down".

## Show rough builder-hour size and lasting obligations beside every option.

- `2026-11-16`, a live Q&A product: plan options omitted their size. The build then added about 1,500 TypeScript lines, 800 SQL lines and 2,250 test lines. Owner: "that’s too complex". Documents moved to an existing accounting tool while the product kept its page. Asked whether options should show rough sizes, the owner answered "Yes".

## For a new product, optimize the time to learn, not completeness.

- `2026-11-19`, owner: "Overall, with new products we want to optimize time to learn rather than making the product perfect. Still we want to have a product that will convince the first users enough to stay and possibly upgrade. But we don't get there by implementing 50 feature." Said after a seven-stage build of an agent product spent nine review rounds on one stage before anyone used it.

## Mark every requirement by its evidence: seen in use, asked for by a named person, or assumed.

- `2026-11-19`, an agent product (an editor extension, a desktop app and a web relay): a release approval was specified to end up right after every restart, deletion and failed load of its conversation, for a feature nobody outside the build had used. One sentence would have served a first version: restarting a release chat asks for the approval again. The owner, on another new product that validated every automated judge against human labels before real use: "did we really need validated evaluators at this point?"

## Before a plan builds a mechanism, offer the owner a simpler version that rests on fewer assumptions.

- `2026-12-17`, a live Q&A product planned to let people follow a question they asked and get the host's later answers by email. Demand was unproven, and no question had ever been marked answered after its room closed. The owner's rule sent only answers given after closing, with the first email an hour after the first such answer. The plan grew from 20–26 to 26–36 builder hours to capture room state, track a clock per follower, throttle sends and schedule a sender with a lock. Neither planner nor coordinator questioned the mechanism. The owner replaced it with one admin button: "maybe we can simplify the assumptions, and instead of measuring when the room was closed, just give an admin option to send pending answers". The owner continued: "building a complex mechanism that we do not even know works correctly, and if the assumptions are right, maybe it's just easier to give a button for this" and "And let me know if there is anything else we could simplify." That question found six more cuts the owner accepted. The planner had applied `transactional-email` and missed this skill.

## A product charges its first real users unless the owner makes it free.

- `2026-11-19`, owner, asked when first users can upgrade: "Plus real billing from the beginning. 100% free products are an exception". Until then `app-lifecycle` let billing wait until the product was worth it, with no price on a public page, so a first version learned whether people stayed and never whether they paid.

## Support both saved page picks and choices copied into chat.

- `2026-11-07`, read: claude.ai artifacts can save viewer picks.

## Publish from the HTML file and republish it each iteration.

- `2026-11-07`, observed: Claude published the page as a claude.ai artifact.

## After the owner accepts, copy who it is for and why into the brief.

- `2026-12-27`, an e-signature product: its brief first pointed to the published proposal and a data file for segments and value proposition. Weeks later the brief held only the release's scope, the pointer was gone, and no file in the repository said who the product was for beyond one line. The owner: "This shouldn't live just in the artifact. For a startup we may not know best market segment yet / beachhead and those are all assumptions."

## Estimate work in agent-builder hours from measured turns on comparable work.

- `2026-12-03`, an e-signature product's first phase took about 2.5 hours of builder turns against 18 to 28 hours estimated.
