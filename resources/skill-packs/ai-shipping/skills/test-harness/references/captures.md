# Captures and the exploratory pass

The visual harness and the person who looks at it. A capture is a picture of a screen taken by a spec; the exploratory pass is a person opening the running app and going looking. A release needs both, because each is blind to what the other sees.

What to look *for* — the widths, the states, the themes, the roles, the 320 px floor asserted with geometry, and what a screen may claim — is the `ui-design` skill's `references/screens.md`. This file is how the captures are kept so that the looking is worth something.

## Why both

- **A capture pass finds what no assertion can see, including a state nobody styled.** Before a release, open the rows whose screens it changed, at full size, in every state. A screen changed when any component it renders changed. Full size matters because a contact sheet shows only gross breakage. Look at every row only when something shared changed: tokens, kit primitives, the app frame or a styling dependency. The look hunts for what nobody defined, so the agent judging the release takes it, never a cheaper model with a checklist. When a capture finds a defect, check whether a test is agreeing with it. For example, a test may pin the primary fill on a disabled control that lacks a disabled style.
- **A capture pass is a checklist; a release also needs an exploratory one.** A fixed list cannot reach what it never names, and a capture is not a judgement — some defects require measurement. Before release, explore changed screens and affected shared surfaces, including third-party renders. Sweep the whole product at go-live or after broad UI changes. Use an account for each affected role in one organization (in the individual shape, one account per test user). An admin sweep never sees the second role's screens. Cover applicable lifecycle states, themes and widths, including the signed-out surface where applicable, and feed discoveries back into captures. Apply `release-gate` § The owner's preview for the promotion scope.

## The release set is a budget, not a matrix

- **Screens × widths × themes × states × roles multiplies until nobody can read the gallery, and a gallery nobody reads is not evidence.** Keep the release set to a fixed number of rows, each naming one width and one theme and crossed with nothing, split into standing rows and rotating ones. **Guard the count in the spec**, so a new row has to name the row it displaces. The full sweep stays an instrument run on request, not a release step.
- **A row earns its place with new pixels, not a new assertion.** A page that renders many states at once needs one row; find duplicates by hashing the images, not by reading the scenario names.
- **Say out loud which cell you are not buying.** Write the uncovered cell, and why it was the cheapest to drop, into the coverage map's gaps as the first candidate for the next rotation (`coverage-map.md`).
- **A green capture run proves completion, not coverage.** Read the row names against what the release changed before calling the pass done.

## Reading a capture

- **A capture proves a screen was seen, not that it was compared against the system.** A capture catches a screen that moved, never one that never matched the kit: a single frame cannot say what its spacing was supposed to be, so a defect that is the same in every release reads as that screen's style. When a screen is added to the captures, or a capture is read, **look at it beside its siblings** — the product's other forms, lists, dialogs — because the comparison is the instrument. Fix a mismatch with the kit primitive that already owns the pattern, never with a number invented for the screen (`ui-design`). For example, a caption touching its input may need the kit's field-group primitive.
- **A layout or performance finding is a hypothesis until it is measured on the running build, and the measurement settles it in either direction.** Reading the stylesheet can give correct arithmetic and a false conclusion — a flex item's automatic minimum is its content, so cells wider than their container may shrink rather than overflow — and "obviously it shrinks" is as much a guess as "obviously it overflows". **Measure the copy, not the container**, and compare it with what sits beside it, because matching box edges can be produced by the defect itself. For a performance claim, **measure both builds**: the baseline from `HEAD` in its own worktree with its own `npm ci`, one script against both, the numbers written down before and after. The measurement can retire the fix you proposed.

## Where captures live

- **Artifacts a person is meant to look at must not live inside a runner's output directory.** Playwright empties `outputDir` at the start of every run, even a run of one test (observed `2026-09-17`). Put captures beside it: traces are the runner's scratch space, pictures are a person's evidence.
- **A shell left standing inside that directory stops the runner clearing it.** Windows refuses to remove a process's working directory (`EBUSY`, observed `2026-09-17`), and partial cleanup can mix two builds in one gallery. Reach in by path rather than `cd`, and check where shells stand before starting a tool that empties a directory.
- **Read the gallery the run generated, not the folder.** A directory that accumulates across runs keeps an older image under a current row's name: list by time (newer than the run's start), and when the gallery is the deliverable, re-run the whole suite, never a filter.

## Sweeps and the suite outside the gate

- **A sweep photographs only the states its own script can reach, and its action order can put one out of reach.** When a change adds a state, check that the sweep can still be in it, not merely that it runs.
- **A suite outside the gate rots silently, and "don't touch the tests" is how you break the camera.** A screen's captures are part of its surface: update its visual specs in the same stage, and run the visual suite at the end of every phase that changes a screen.
- **Retiring a suite orphans the coverage that lived only in it.** Before a suite stops running, list the features whose only test at some layer was in it; move what matters into the gate and write the rest into the coverage map's gaps.
- **Read the visual run's result from its log** (have the runner print its exit code as its last line, such as `VISUAL_EXIT=<code>`), with its image count, into the coverage map beneath the gate runs.
