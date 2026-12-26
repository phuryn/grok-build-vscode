# Reviewing a built product's look

## Full phase visual checks

**Run the rendered check, screenshot critique and scored audit.** Check screens against `screens.md` § What to verify visually. Critique at 1440, 768 and 390, with three rounds at most. Both critique and the scored Impeccable-style audit run from the `collections.md` checklists without installing the collections.

## The newcomer pass

**Give new or materially changed journeys their own step at phase close.** A newcomer predicts what pressing controls will do, which visual checks can miss. Apply `release-gate` § Stage and phase close for its place after visual checks and before the review series. Also run the pass on screens with new or rewritten first-run or teaching copy before offering any stage preview, even if the owner defers reviews and tests. Those few minutes keep the owner from being the first newcomer.

1. **Pick the journeys.** Trace each changed journey from a fresh test account, at one width and in one theme. Use an anonymous session for screens without sign-in, such as a first sample-data build. Walk at most 30 screens per reader. Past that, walk the journeys a newcomer meets first and list the rest as not walked.
2. **Write the answer key from the code, in a separate session.** For each screen, say what it is for and why the user is there at that point. For each control, say what pressing it does, whether it can be undone and whether anything visible changes in that state. Include six to ten of the product's own terms with their meanings.
3. **Capture the screens.** Use Playwright with a fresh test user and type what a user would, including notes and names, so a stray "No note" doesn't mislead the reader. Name the control pressed in each screen's action as the screen labels it, with its place where the label repeats, so the scorer can tell a wrong turn. Take full-page screenshots at 1280px wide, tile them to at most 1200px high so text stays legible, and save the page text beside them. Mask or revoke any secret a screen shows, such as a one-time token, in the screenshot, the page text and the action alike, before any reaches a reader or scorer (`test-harness`, its rule on traces and videos). For Clerk's test-user sign-in recipe, apply the `clerk-production` skill (`references/authenticated-mile.md`). Use development test sessions for other providers.
4. **Run a blind reader.** Start a fresh session in an empty folder outside the repository and keep the brief, product instructions and code out. Check that the CLI's user instructions, such as `~/.codex/AGENTS.md` or `~/.claude/CLAUDE.md`, say nothing about the product. Use a mid-tier model at medium effort and give it a persona with a goal in that persona's own words. Send one screen per turn in journey order with what the user just did. Ask what the screen is for, what the reader would do next and why, and what pressing each control does, with confidence from 0 to 100. Ask which words it cannot decode or knows only from outside, and why the product asks it to do this now. Ask whether the screen stated that reason or the reader inferred it. Have the reader quote sentences where "you", "your" or "the team" could mean the example or the reader's own work. Ask for a ledger of terms and the screen that taught each. Have the reader flag words or numbers taken for granted without earlier explanation and actions the screen wrongly assumes the reader took. From screen two on, ask whether the screen matched what the reader expected after the action, using the previous turn's predictions where they apply. End each screen turn with "After your chosen press, what do you expect the next screen to show and ask of you?" In the closing turn, ask what the product does, what the reader would do first, second and third, and how it explains the key's terms. Ask where it was most lost and whether it would continue. Run `python <skill dir>/scripts/newcomer_pass.py --help` for the driver; it takes the key's terms as `--terms` and turns off Codex's user config, memories, plugins and hooks. For a Claude installation that lacks its isolation flags, run the reader by hand in an instruction-free session with only file reading allowed.
5. **Run a second reader for a second persona**, when the product names one. Give that persona its own fresh session and goal. If some users read English as a second language, give one persona that trait ("idioms and phrasal verbs slow you down"), since models know idioms.
6. **Read the flow against the product's own doc** where a journey teaches or claims what it defines, such as a method, domain rules, pricing or legal claims. Give the screens and the doc to a separate session. Have it quote every departure in order or wording, missing required step and claim the doc does not make.
7. **Score in a separate session that joins the answers with the key.** Flag wrong predictions and those below about 70 confidence. Press the low-confidence controls on development to check them. Flag screens that did not match expectations, reasons the reader inferred where the key's reason matters, terms explained wrongly and words the reader could not decode. Flag ledger findings and any ambiguity about whose work it is. Flag each screen where the reader's chosen press differs from the journey's next action, a wrong turn the scripted path hides. Flag each screen whose page text omits the purpose or reason the key gives.
8. **Triage by consequence**, as `independent-review` § Triage does. Fix findings above Low before the review series and list the Lows.
9. **The pass tests understanding, not whether the text reads well.** Before publishing a public tutorial or guide, make a wording pass (the `work-humanizer` skill) and have one real person read it. (`2026-12-22`, an evals product's public tutorial passed four blind readers; an outside expert said it read as AI-written, and 74 edits followed.)
10. **The pass never replaces the owner's look.** No blind reader caught a flow that taught the method in the wrong order or omitted why a step mattered. The read against the doc caught one such problem and the owner's click-through caught the rest. Apply `release-gate` § The owner's preview.

(`2026-11-04`, an evals product: a fresh `claude -p` session found no screen said how often each failure happened, a gap three review rounds missed.)

(`2026-12-17`, an evals product: two consecutive phases skipped the walkthrough. The coordinator's checklist omitted it once, and once "visual checks" was read as the rendered pass. It now has its own step. On 22 screens, blind readers with a prediction per control found 23 to 26 problems above Low per run that nine review rounds missed. They took about 8 minutes with no false findings. Eight surfaced only through predictions, such as a header "?" opening the account menu and "Next trace" clearing the user's judgment. Median confidence was 95 for right predictions and 55 for wrong ones. No reader found the 9 problems above Low about the method's order, a step's purpose or its reason.)

(`2026-12-17`, an evals product: the owner found an idiom, an ambiguous "you" and unexplained terms on screens no blind reader had seen. Readers tried the ledger, whose-work and forward-prediction questions on the 11 rebuilt screens. They flagged terms used before they were taught and two steps that assumed a round or notes the reader hadn't seen. Both readers lost track when 100 questions became 228 test queries, 3 runs and 4 failure modes. The questions cost little and seem promising, but no comparison on the same screens measured their effect. The second-language trait has yet to catch an idiom a native persona missed.)

## The owner's look review

When the owner judges what is built — "okay but not stunning", a product they admire, a question about borders, buttons or colour — or before a release's visual pass. **A design review produces decisions, not opinions.**
- Every claim is measured.
- Every recommendation the owner sees comes with a before/after built from the product's real tokens.
- Every change is sorted into one of two kinds:
  - **a fix:** an inconsistency, or a breach of the method or the product's kit. Fixes get built;
  - **the owner's call:** taste, or a change to a written rule. These wait for the owner.

That split is what let an owner answer seven questions in one message rather than in a conversation per adjective (`2026-10-22`).

**Put more than a few changed screens on one page, each before beside its after.** Let the owner switch between phone and desktop, and between light and dark where the product has both. Build it from the pictures the checks took, capture the ones it still lacks from the last version and from this build, and offer it as soon as the changes are on development, before the owner has to ask. (`2026-12-26`, an agent product: 22 fixes reached the owner as contact sheets too tall to judge, then as three pictures of 13 of them at phone size. The page took about 15 minutes once the owner asked for it. The same day an e-signature product's owner approved a set of fixes from such a page.)

## First: does every builder load the method?

Check that **every agent that builds the product's screens loads the method from `app-stack` installed in it** (`SKILL.md § Where the method lives`), never from a link. An older copy inside the product (`.claude/skills/design/` or `ui-design/`, or the method pasted into its design README) is stale: what it says that the pack doesn't is sorted as `SKILL.md § Where the method lives` says, and the copy is deleted.

A monitoring product's design README said the method "applies unchanged" and pointed at it in another repository, which no agent working in the product ever opened. The method already said "Cancel is always the secondary", and the product still shipped borderless Cancels in five places (`2026-10-22`). A rule another product already paid for costs the full price again when this one only points at it.

## The procedure

1. **Answer the owner's questions first, in their words.** Quote each one. Give a verdict in one sentence, the evidence, and the change as `file:line` before → after. Everything else in the review comes after those answers.
2. **Capture every main screen.** That means light and dark, at 1440 and at 390 wide, in the healthy state and in a problem state, plus close-ups of the components in question.
   - Data-dependent states come from the product's real components on a temporary local route with fake data.
   - **Never write to shared test accounts or the owner's workspaces** to stage a screenshot. A reviewer that seeded monitors into the test gate's account failed a gate run mid-review (`2026-10-22`).
3. **Measure, don't describe.**
   - Sample pixels from the owner's reference screenshots.
   - Run `scripts/color.py` on every colour in question, for OKLCH hue, chroma and lightness and WCAG contrast.
   - When the product the owner admires (the reference) is open source, read its theme and component source for the exact recipe. Supabase's UI is: `packages/ui/build/css/themes/light.css`, its card and radio-group components.
   - The session that presents the review recomputes the headline numbers itself, whoever wrote the report.
4. **Count the colours of a healthy day.** List the most saturated things on the main screen when nothing is wrong, and what each one says. If the loudest colours say "press" and "beware", the product can't feel reassuring however good its parts are. This one count explained most of "okay but not stunning" in a dashboard whose healthy overview's loudest colours were its blue button, a lavender nav item, and amber and red icons on tiles counting zero.
5. **Run every rule in `method.md`** against the screenshots and the code, and every check in `screens.md`. The ones past reviews caught:
   - tints that drifted off the accent's hue;
   - the accent on the current nav item;
   - alarm icons at zero;
   - borderless Cancels;
   - a coloured bar down the side of a card;
   - flag emoji;
   - mono URLs;
   - twelve boxes in three styles;
   - summaries of one state computed in several places.
6. **Build a specimen for every recommendation.**
   - Before and after, side by side, in the product's real token values.
   - Each specimen is scoped (one class prefix, its own variables), so a set of them assembles into one page.
   - Publish that page where the owner can open it on a phone, as an artifact. Specimens decide faster than prose.
7. **Sort fixes from owner's calls.** The test: does the change contradict something written, or is it taste? If either, it's the owner's call. Give each one a recommendation (do it / try it / don't) and what it goes against, and ask for the answers in one message, by number.
8. **Build the fixes, and hold each rule with a test** where one can be written: a source scan, as the colour-literal guard is, or a pinned pair in the token test. Write a rule for this product only into its kit README, and a general one as a change for this collection that names the file `SKILL.md § When something is learned` gives it (`method.md`, `screens.md` or `review.md`), each with its receipt; an edit to the installed pack is lost at its next update. A rule that only exists in a review report is gone by the next product.
9. **Review the change independently**, like any other code. Presentation changes misstate state.
   - A new green mark beside an existing all-clear headline showed for a monitor that hadn't been checked yet. Two more rounds each found another sentence on that screen disagreeing with it (`2026-10-22`).
   - When a change touches one sentence about state, the brief asks for an audit of **every** sentence on that screen about the same state.
10. **Record every owner decision, including a no, with its reason**: in the product's decision log, and, when it is a preference rather than a product choice, in the kit README or the owner's user-level agent instructions (`SKILL.md § The owner's standing preferences`). A rejected recommendation without its reason comes back in the next review.

## The report

Write `report.md` in this order:
1. **The short version:** the diagnosis in a paragraph.
2. **The owner's questions,** each with its verdict, evidence, change (before → after with `file:line`) and specimen.
3. **A comparison table:** where the reference does better, where we do, and what doesn't apply to us.
4. **Further recommendations,** ranked by impact on what the owner said, each with effort and its risk to the written rules.
5. **Owner decisions in one table:** the change, what it conflicts with, and the recommendation.
6. **What couldn't be checked, and why.**
7. **Sources,** marking which were verified first-hand.

Put the specimens in `mockups.md`, rendered together in one HTML page. Put the screenshots in `shots/`, named `<screen>-<light|dark>-<desktop|phone>.png`.

## Delegating it

- The reviewer is the strongest model available. This is judgement work.
- Give the reviewer the owner's screenshots, the repository, the product's design README, the questions in the owner's words, the location of a running dev server (read-only), and the no-writes rule for shared data.
- The session agent:
  - verifies the key numbers with `scripts/color.py`;
  - builds the owner-facing page from the specimens;
  - delegates the fixes as a separate build;
  - runs the independent review on that build.
