---
name: ui-design
description: "Mandatory for any product's screens, a builder's too, any mock, prototype or artifact that shows them, and any change to a product's copy (a screen, landing, pricing or guide page), even one sentence: its design system, color, type, components, wording; judging the look."
---

# UI design

**Load this skill for the whole of a product's look.** It holds the rules, which outside skill leads when, and how to judge the result. Reading only part of the method leaves already documented mistakes open to repetition.

## What binds, in order

1. **Keep taste and changes to written rules with the owner.** Apply the `agent-instructions` skill to record choices and their precedence. Put each visual question to them as specimens built in the product's real tokens, side by side, never described in words. `references/review.md` says how to sort a fix from an owner's call.
2. **Apply the method to every kit and every screen.** Read `references/method.md`. A mock, prototype or artifact of a screen is high fidelity too: read the method; where the product has a kit, load its CSS and compose it rather than imitate it (a new product's artifact keeps its values in tokens, and the design stage builds the kit); and check a screenshot against the method before the owner sees it. A page that reports the work's status, such as `flight-deck`'s owner page, or only collects the owner's decisions about the work needs to be readable, not designed; a proposal that also collects picks is not one. It gets no visual pass and no restyle unless the owner asks, though the Artifacts tool's own guide asks for a designed page. A product screen shown in it keeps its check. A product departs from a rule only by the owner's decision, recorded in its kit README with the reason.
3. **Keep the product's kit in three files and compose every screen from it.** Put them wherever the product keeps design, often a `design/` folder: `tokens.css`, every raw value (color, type, space, radius, duration); `kit.css`, the primitives, built from tokens only; and the kit README, the product's own design document: its direction, palette, type, layout and button roles, each with its reason, and every departure from the method. With no provided design system, start the kit at the design stage, before the first app screen (an artifact before it keeps its values in tokens); maintain it and extend its primitives for each later need so buttons, fields and dialogs remain one set. Screens compose the kit; a screen never invents a style.
4. **Take collection suggestions only through the kit's tokens or primitives.** Record them in the kit README; read `references/collections.md`. Where a collection disagrees with the method, the method wins.

**A change to words alone takes the copy rules, not the kit or the visual pass.** Read § Before any screen, what `references/method.md` says to cut on each kind of page, and `references/screens.md` on what a screen may claim. Look at the changed text where it renders. Legal text goes through the `legal-pages` skill.

**Every screen builder loads this skill from the installed `app-stack` pack.** Keep no product copy. A copy freezes the method at its copied version, and Claude Code loads it twice beside the pack. Builders need to be able to load the rule to read it.

**A builder that isn't Claude Code has the pack installed in it too.** Codex reads the same marketplace (`codex plugin add app-stack@product-engineering`), and a brief names the skill there as `$app-stack:ui-design`: headless `codex exec` loads it with the pack installed. An agent with no plugin installer takes the folder through `npx skills add`, into its own skills folder only. Whatever a collection taught that the next screen needs goes into the kit README, not just the session that used it.

## Before any screen: the jobs map

**Map the user's jobs before drawing any screen, a builder's included.** Work out what people come to do, with one row per job: the job in the user's words → its screen → the screen's one question → its primary action. Put the map in the proposal artifact and every stage brief adding screens. A screen with no job is cut; a job with no screen is a gap.

**Give each job the secondary jobs it needs on the way.** They are the ones builders miss: creating the thing a list has you pick from when it is empty, opening an object from the place that shows its name, correcting what someone else entered (a signer whose name the sender misspelled), coming back to finish. Write each under its main job with the control that does it, and keep the person's place on the way back. **A secondary job is in the first version when many people meet it or the main job can't finish without it.** One that few people meet and that has a reasonable way around, such as asking the sender to resend, is listed for later with that way named on the screen.

- **The product's data rules stay out of the copy.** The brief lists them (how records are split, sampled, versioned or locked), and a screen shows each only as an outcome in plain words: "12 traces wait for your review", never the table or the method's own vocabulary.
- **A control names what pressing it does, and looks pressable only when it can act now.** A control that can't act now is hidden, or disabled with the sentence that says why where `references/method.md` keeps one. "Check my answer" names the action that "Show saved review" hides. A "?" opening the account menu, a static example list styled as clickable, and a "Show as sent" switch with no effect all break the rule. "Read the guide" or "Docs" hides whether it leads to setup, reference or a sales page. "Set it up step by step" names the destination. A page for one product or job serves customers setting it up as well as visitors deciding. So it links every guide for the jobs it presents, held by a test reading the guide list. The main landing page leaves guides to the header and footer, so it never turns into a list of links. A utility guide, such as resetting a password, stays in the index and the flow that needs it.
- **Default to the familiar tool's structure when replacing one the owner knows.** Generalize that structure and justify every departure in the kit README.
- **The example data fills every screen.** Fill every tab too. Show empty states on purpose beside it, so a click-through never meets an empty screen.

## Before a visible change is built

**Show the owner a picture first when a visible change leaves a choice.** The choice is about layout, controls or what is shown. Agreeing to an idea in words doesn't settle it, and a picture costs minutes where a wrong build costs hours. Draw the changed screen on the real page with the product's kit before building it or sending the builder's brief. One picture is enough; add options only where there is a real choice between them. Work that isn't visual continues meanwhile.

- **An obvious change needs no picture.** Examples are a renamed label, a fix that restores the agreed look, and a screen the owner already approved in a proposal.
- **Check the picture against the kit before the owner sees it.** Where they differ, change the picture or show the kit change with it. An approved kit change lands in the same change as the screen.

**When the kit gains or changes a pattern, check every component of that kind against it.** Once the kit defines how a menu looks on a phone, open every other menu at phone width, in each theme, in the same phase. Move each one that differs, or list it for the owner. The critique and audit this change owes cover that kind too, not the whole app. A component that opens on a press keeps its old style unnoticed, because no screenshot of the page shows it.

**A redesign updates the kit first, then reviews the whole app against it.** That is a new look, or a shared primitive replaced. Search the code for every use of the old style and look at every surface, including what opens on an action: context menus, dialogs, popovers, tooltips, toasts, empty and error states. Move each, or list it for the owner. Delete the old style once nothing uses it, listed surfaces included, with a test that refuses it where one can be written.

## Complete phase visual checks

**The coordinator checks running screens briefly at the end of each stage.** Look at phone and desktop widths and both themes when two exist. The builder never substitutes for this exploratory look.

**Finish phase visual checks before its independent review series and closing preview.** The coordinator explores changed journeys and their affected shared surfaces. For routine edits, check the rendered screens at phone and desktop widths and in both themes when they exist. Check affected roles and states, accessibility, and any claims about data or payment against `references/screens.md`.

**Run the screenshot critique and scored audit for new or materially changed journeys and kit changes.** Run the rendered pass as part of those checks. Repeat the full visual checks before releasing those changes and whenever the owner asks. Fix P0 and P1 findings. Open `references/review.md` when the full checks are due.

**Give new landing, pricing, onboarding or teaching screens to a newcomer before the owner sees them.** Any other public page counts, a user guide or a comparison page included. A rewritten instruction on an existing guide, onboarding or teaching screen counts as new. A plan or a mock counts too, since wrong copy costs least to fix there; so does a stage preview with reviews and tests deferred. Run it for new or materially changed journeys too, as their own phase-close step after the visual checks. A tool only its owner uses needs no newcomer. Apply the `newcomer-check` skill (the `product` pack). Without it, give a fresh session only the ordered screenshots, every credential in them masked or revoked first, with a persona and the job they came to do, and ask what each screen is for and what they would press. Fix findings above Low before the owner looks or the review series starts.

**Show running screens once their tests pass.** Apply `release-gate` § The owner's preview for the agreed test site update. Keep building while the owner decides whether to look.

## Which collection leads, stage by stage

**Use the collection that fits the work, within the product's kit.** Open `references/collections.md` for direction, candidate choices, app screens, charts, pre-ship checks or published artifacts. Its matrix routes each task to a collection and includes checklists usable without installing third-party collections.

## The owner's standing preferences

**Record your preferences in the kit README or user-level agent instructions.** For one product, use the kit README with a pointer from the product's entry file. For every product, use your user-level agent instructions. Use your own words and the date of each choice; edits to the installed pack vanish at its next update. The entries below are the author's worked examples: a taste call and its scope, with the author's words and dates in `receipts.md`. Until you write your own, treat them as one owner's taste, not rules.

- **Weight doesn't mark state.** Color already says it, and saying the same thing twice is unnecessary.
  - Don't propose bold, size or weight as a second signal for what color, shape and word already carry.
  - This is separate from the method's *state is form as well as text*. That rule exists so color is never the only signal: it's accessibility, not emphasis, and it stays.
  - It covers bold that's already there, not only new proposals: a problem's badge, value, row and name wear the weight of their healthy counterparts. A title stays bold because every title is, whatever state it describes.
- **Use 8 px corners on an app's buttons.**
  - Inside the app, buttons and segmented controls take a corner between an input's and a panel's, so a control reads as part of the form around it.
  - Tags stay pills everywhere, so inside the app a pill means a label, not something to press. The marketing site and public pages may keep pill buttons.
  - Start the next product's app this way. If its brand points elsewhere, show the owner both before choosing.
- **Calm and reassuring is the target for monitoring and status products.** Supabase is the reference the owner named. A healthy screen says so in its own color, and nothing on it says *press* or *beware* louder than that.

Each rule's origin, the case that taught it, is in `receipts.md` beside this file; read it when a rule's edge is unclear.

## How you can tell it worked

Visible changes that left a choice were approved as a picture first. Screens answer mapped jobs, use token values, pass their rendered checks and have the owner's approval at phone and desktop widths. New or materially changed journeys have no open newcomer findings above Low, and their visual checks and kit changes' checks have no open P0 or P1.

## When something is learned

- **Record lessons true for any product in the product's feedback file.** Draft an upstream issue only when the owner requests one. For the session workflow, type `/agent-harness:retro` (Codex: `$agent-harness:retro`). Name the file the lesson belongs in:
  - a rule for the kit or for building screens goes in `method.md`;
  - a rule about what screens claim, or how they're checked, goes in `screens.md`;
  - a change to the review procedure goes in `review.md`.

  Give each its receipt: the date, and what happened, in a product named by kind, not by name. Hold it with a test where one can be written: a rule only in a report is gone by the next product.
- **Keep lessons true only for this product in its kit README.**
- **Record owner preferences in their own words.** Use the kit README or their user-level agent instructions (§ The owner's standing preferences).

## Where the method lives

- **Replace `design` with `ui-design` in product agent instructions.** Change any "apply `design`" instruction there.

- **Install `app-stack` in every agent that builds screens.** Use Claude Code for the user, or with `--scope project` so every checkout of the product asks for it; Codex from the same marketplace; any other agent through `npx skills`. Each keeps it current with its own update command (the collection's README, § Install).
- **Delete a product's skill copy once the pack is installed.** This includes `.claude/skills/design/` or `ui-design/`, and `.agents/skills/` equivalents. Before that, `diff -r` against the pack's installed folder shows what the copy says that the pack doesn't: this product's lessons go to the kit README, the owner's preferences as above, and a lesson for any product to this collection (§ When something is learned).
- **Nobody edits the installed pack and hopes it travels.** A product's lesson goes into its own docs the day it is learned, and the general one goes to this collection as above.

## Files

| File | Holds | Read when |
|---|---|---|
| `references/method.md` | the rules every kit and screen satisfies | writing or changing a kit; building any screen |
| `references/collections.md` | each design skill collection: what to take, what to keep out, how to install it, its checklist distilled | choosing or running a collection, or working without one |
| `references/screens.md` | what a screen may claim; what to verify visually | changing what a screen says; before a release |
| `references/review.md` | phase visual checks and the owner's look review | changed journeys, a release's visual checks or the owner judging the look |
| `scripts/color.py` | OKLCH lightness, chroma and hue, and WCAG contrast (standard library only) | any question about a color: measure it, don't describe it |
| `scripts/text_sizes.js` | the text sizes a screen renders, and those less than 1 px apart | the rendered check of a main screen |
