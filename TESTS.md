# Test Design

## Product Engineering skills

`test/skill-packs.test.ts` checks the tagged bundle and its file hash, the delegation guide's reference names, and installation in temporary homes. It covers Claude user scope, marketplace removal, retired caches, an unreadable install result, retry after a timeout, plain-folder ownership after a read failure, skills linked onto another filesystem, older ledger and bundle compatibility, and Settings status across different host connections. The app-purpose DOM test drives the row from a linked page and the remote-policy test checks the fixed-ID message. `npm run check:vsix` verifies each bundled file in the extension's package list.

The VS Code integration runner and desktop screen, lifecycle, smoke and Electron test launchers set `GROK_SKILL_PACKS_TEST_HOME` to an isolated directory. The host uses it for the ledger, Claude and Codex plugin lookups, and plain skills, including DeepSeek. The fixture installer calls no real Claude CLI. To verify Claude's actual command behavior, run the skill reconciler with a temporary home and `CLAUDE_CONFIG_DIR` and an explicit Claude executable. Adding, removing and re-adding, updating, and restarting after an unreadable install result need no model calls.

## Long turns and image steering

Run `npm test -- --maxWorkers=4 backend-steering steer-send queued-steer-delivery remote-queue-draft remote-queue-delivery queue-controls effort-queue image-attach image-delivery steering-replay session-start-retry plan-native-verdict exit-empty-session wait-elapsed turn-progress turn-segments` from the extension. These tests use scripted replies. The image matrix stages the two portrait JPEGs captured from a synthetic browser selection and checks the content blocks byte for byte. It covers plain text, one image, mixed text and image, and two through four images with Send, Queue and Steer. It also checks refusal or queue fallback where appropriate. The queued Steer regression drives Claude and Codex through the live host and renderer with a shell call in progress, including a repeated queue snapshot between touch down and up, requester-specific refusal notices, desk queue and composer Steer, and a queue that flushes after a pending question is answered.

For a separate, authorized Antigravity check use [the keyless scenario](test/fixtures/agy-steering.json). Record the advertised version and image capability first. Start the prompt and use explicit Steer for each correction while the job runs, without waiting for the preceding RPC to finish. Attach the files from the same directory in list order. Record dispatch and confirmation times separately. Compare the transcript, reported colors, tool completion and single footer with the expected values. In a separate run press Stop between corrections and check that undelivered work remains editable. The fixture itself makes no requests.

Run `npm run test:desktop` on an interactive desktop for the Electron suite.
The split-view test opens fixture conversations in the main window and a
native pane, checks both renderer sandbox preferences, and captures the
composited window with the pane's reply.

Three core test layers, plus specialized checks:

1. **Grok-free automated tests** (Vitest) — pure-logic unit tests plus happy-dom DOM tests that drive the real `media/chat.js`, plus a fast TerminalManager suite that spawns real shell children. The per-file list below is **non-exhaustive** and its counts predate several feature releases (voice, ask-question, plan-mode, v1.4.0 media/subagent/logout, v1.4.19 card-collapse/background-task, the Agent Dashboard/session-pool, telemetry, vision input, and the typed host↔webview message contract) — it's indicative, not exact. `npm test` is the source of truth. One suite is worth naming because it replaces clicking: `test/device-login-cloud-fixes.test.ts` enumerates every provider-row configuration a remote can be in — fresh, starting, waiting, verifying, done-with-a-stale-snapshot, connected, lapsed, failed, plus the desk-remote controls — and asserts one row per provider with an unchanging heading. A Playwright twin renders the same cases to a single screenshot when a person wants to look at them. **None of them spawn the `grok` binary**, so the whole suite runs in CI on clean boxes (`.github/workflows/ci.yml`'s `test` job runs `npm ci && npm run compile && npm test` and never installs grok; the VSIX is built once, on Ubuntu). **CI's `test` job runs this exact suite — `npm test` locally ≡ that job, verbatim.** It is a **two-OS matrix (`ubuntu-latest`, `macos-latest`), `fail-fast: false`** — added after six tests sat red on macOS for at least ten days with nothing in the pipeline able to see them.
2. **Real-grok pre-release suite** (`npm run test:live`, `scripts/live-tests.cjs`) — a **pre-release** gate that spawns the real `grok` binary and drives it over ACP end-to-end: handshake, a **capability-drift probe** (`capabilities` — snapshots advertised `promptCapabilities` and asserts the documented baseline, `image:true` since grok 1.0.70 (`false` through 1.0.62); with `vision-prompt` pinning that vision *actually* works, the pair is an advertised-vs-actual drift detector), prompt round-trip, a **mid-turn cancel** (`cancel-mid-turn` — the Stop-button contract: an id-less `session/cancel` settles the in-flight prompt with a cancelled stopReason and the session stays usable, #37), **mid-turn steering** (`interject` — the Steer contract, #52: `_x.ai/interject` reaches the model mid-turn AND the turn still ends uncancelled, so steering never destroys in-flight tool work), **conversation forking** (`session-fork` — #48: a new session id, the parent's history carried into it, loadable), **concurrent sessions** (`parallel-sessions` — two CLI processes on one workspace answer overlapping prompts independently, no cross-talk), session restore, the **native plan-review flows** (`cancelled` keeps the gate raised for revision, then `approved` lowers it inside the response callback for same-turn implementation; `plan-cancel-rewind` uses `abandoned`, with no primer or marker prompts), image gen, video gen, the two **v1.6.1 notification-rail canaries** — `compact-notification` (after `/compact`, an `auto_compact_completed.tokens_after` arrives on `_x.ai/session_notification` and feeds the real `contextUsedFromCompactNotification`; asserts NO `auto_compact_started` on a manual compact, pinning the auto/manual split) and `effort-live` (set_model `_meta.reasoningEffort` applies live and is confirmed **applied** — not just accepted — by a `model_changed` whose `reasoning_effort` equals the target) — and subagent delegation on BOTH agent families — `subagent` (default model / grok-build agent) and `subagent-composer` (Composer family advertised by that session through model ID, name or `_meta.agentType`; otherwise a SKIP lists the offered IDs/families) — each of which now **hard-asserts the LIVE `_x.ai/session_notification` lifecycle** (`subagent_spawned` + a matching `subagent_finished` with a finite `duration_ms`; the CLI transmits these as of grok 0.2.101 and the extension fills the card's duration/output from them, incl. Composer whose tool-channel completion carries none). Each **SKIP**s when grok doesn't delegate or the model isn't available. It **reuses the real compiled modules** (`out/acp-dispatch.js`, `out/plan-gate.js`, `out/rewind.js`, `media/webview-helpers.js`) so it tests shipped logic, not re-implementations. Non-deterministic / entitlement-gated outcomes **SKIP** (don't fail the gate); only a real regression **FAILS**. It is **never run by `npm test` or CI** — it needs an authenticated `grok` + network + subscription. The **`release.*` scripts now run it by default** (`-SkipLive`/`--skip-live` opts out). Flags: `--smoke` (handshake + capability-drift only), `--quick` (skip slow tests incl. plan-mode), `--only=<name>`, `--skip=<name>`, `GROK_BIN=<path>`. See [CLAUDE.md § Test taxonomy](CLAUDE.md).
3. **VS Code integration smoke** (`npm run test:integration`, `@vscode/test-electron`) — boots a real VS Code, activates the extension, asserts the contributed commands are registered, and resolves the webview via the **missing-CLI onboarding path** (needs no grok binary), covering host glue the unit suite can't (activation, `getHtml`/CSP, `localResourceRoots`, command registration). The repo-selection suite then points `grok.cliPath` at `test/fixtures/fake-grok-acp.cjs` (`provisionFakeGrok`) so remote resume / `session/load` and matching-sessionId worktree tests run hermetically on every platform. Compiles in isolation (`integration/tsconfig.json` → `out-integration/`); `.vscode-test.mjs` drives it. Runs in CI as a **required** job under `xvfb` (validated passing against a real VS Code Extension Host). Still grok-binary-free. Not part of `npm test` (needs a headed/`xvfb` VS Code + an Electron download).

4. **Screens checks** (`npm run e2e:screens`, here **and** for the browser client) — a real Chromium / real Electron window driven through chat → file panel → open a file → edit, capturing a frame at each step and asserting what layer 1 structurally cannot. The vitest DOM suites run in happy-dom, which has **no layout engine**: rects are zeros and stylesheets never apply, so an icon with no size, a control pushed off-screen, or a panel overlapping the header all satisfy every assertion they can make. The file panel's action row shipped as three EMPTY BOXES through a green suite, three review rounds and a deploy; a human found it in a screenshot. These assert rendered geometry — every painted icon occupies space, the panel starts below the bar holding its toggle, nothing scrolls sideways — and leave the frames in `.screens/` for a person or a model to look at. Grok-free and deterministic, so safe in a gate — with one step that cannot be deterministic everywhere: *Copy image* is proved by reading the bytes back out of Electron's own clipboard, and a Windows session with no interactive window station (an agent-run gate, a service) has no clipboard at all, so every write resolves into nothing and the read-back fails on a correct product. The run therefore writes a 1x1 canary from the main process first and reads it back; where that fails it still asserts the paste, the preview, the click and the "Image copied" status, prints that the bytes went unasserted, and leaves the round-trip to an interactive desktop session. A gate that fails loudly for a reason nothing in the repo can fix teaches everyone to stop reading it. The desktop one builds the **grok-qa fixture** (`scripts/qa-fixture.mjs`): a fixed project *and* a fixed session store pointed at via `GROK_HOME`, so the rail has real history in it and frames are comparable between runs. **`npm run e2e:changes`** is the same idea aimed at one surface: it mounts the shipped file panel against scripted `GitStatusSnapshot` fixtures — clean, dirty, unpushed, no remote, conflicts, detached HEAD, an unborn branch, behind, 200-character paths, a diff, a branch being named, a failed push, and the tab strip with three files open (in Changes, and viewing one) — at four viewports (desk, tablet, phone and 320px, the last three with real touch emulation) in both themes, with circle-badge, credential-notice and open/closed project-mark frames into `.screens/changes/`. Its assertions are the ones a person makes by looking: nothing scrolls sideways, every visible control clears the 36px touch floor, the headline has both words and a colour, the diff really is chat.css's `--tdiff-*` palette (so a second green invented here fails the build), a failed operation says so on screen, at most ONE enabled primary button exists in any state, every named tab offers its own close, **exactly one thing in the tab strip looks selected**, and every button has a name. It found six real defects the DOM suite could not: `window.prompt` for a branch name (Electron implements it as a no-op, so the desktop app showed nothing at all), two live primaries while naming a branch, a numbered blank row at the foot of every diff, "6 files not committed" painted in the warning colour that conflicts need, three open files rendering as three identical anonymous glyphs on a phone, and a second ✕ sitting a thumb's width from the one that closes the panel. The selected-thing count is written as a COUNT rather than a look, so it still holds when the treatment changes — which it did, from two backgrounds and a top accent to one underline. **`npm run e2e:panel-flow`** asks the question a state-by-state harness cannot: does the panel still make sense after you have done three things in a row? A case is an ordered list of steps and every step is a frame, so the output is a filmstrip rather than a gallery — `.screens/flow/`, 114 frames over six journeys (open a file and edit and save it, markdown's preview/source pair, a dirty tab, a refused save, files that will not open, and the strip driven tree → Changes → close → back → tree → close → back → close). **The assertions run after EVERY step, not at the end**, because an ordinal defect is exactly one a later step tidies away: every strip defect this project has produced was ordinal (two tabs lit because Changes was entered after a file was opened; a tab click coming back unselected because the paint ran before the mode changed; a close pressed from the tree opening an editor over the tree) and not one of them exists in any single state. It checks that the strip AGREES WITH THE BODY (the folder underlined above an editor is the whole closeTab bug), that no tab draws a border while an underline marks selection, and that the close sits near its filename — measured **glyph to glyph with a `Range`, not box to box**, which is the lesson: the boxes were 5px apart the entire time the owner was looking at a 60px gap, because the name's box is as wide as the tab's basis made it and the close centres a 15px mark in a 36px touch target. A box measurement passed throughout. It found the tab-width ratchet (`scrollWidth` feeding the previous pass's answer back in) and a strip that, entering Changes on a docked desk panel, demoted every tab to an anonymous glyph and left no way to close any file at all. **`npm run e2e:turn-diff`** aims the same instrument at the turn-level *Changed N files* card, and differs in one way worth copying: it runs the **real `media/chat.js`** in Chromium — the shell comes from `test/webview-harness.ts`'s own `BODY`, so there is no second copy to drift — and dispatches the host messages a real coding turn produces. Frames go into `.screens/turn-diff/` across three viewports, both themes, and both surfaces (one case boots `window.grokRemoteClient`, so the phone frame is the client a phone actually gets), asserting the 36px touch floor on a file row, no sideways scroll, the shared `--tdiff-*` palette, the summary absent during live edits and hidden in Knowledge or when disabled, correction order, path dedup (four edit/delete calls, three rows), the filename never being the half an ellipsis eats, at most 620px between a filename and the `+A −R` that belongs to it, that every row offers the same thing on every surface (a dead control and a live one are the same pixels), and that the page ground is the theme's — because a themed card floating on an unthemed page is a frame nobody should trust. Panel cases stub a file panel on the page, because the *Open Changes* link out of the card exists only where one is mounted AND answers that it has a repository to talk about: a control that appears under a condition is the kind that quietly stops appearing, so expanded cards prove it is there, named, last in the card, a 36px target on a phone, and that pressing it actually reaches the panel; collapsed cards hide it, and a panel that says no never offers it. It found four defects nothing else could: on a wide desktop window the counts sat ~1100px from their filename; a deep path truncated to `…/handlers/ses…` and hid the file it named; and **twice the harness itself was wrong in the direction of false confidence** — a missing `<meta viewport>` meant the touch assertion passed against a 980px layout viewport, pixels half the size of the real thing, and an undefined `--vscode-sideBar-background` meant every "dark" frame was photographed on a white page while every assertion passed.
5. **Live app smoke** (`npm run smoke:live`) — the desktop app against the **real** grok CLI: start it, send a prompt, wait for the reply, open the file panel on real files, confirm the CLI actually wrote a transcript. Complements (2) rather than repeating it — `test:live` drives the CLI over ACP and proves the *protocol*; this drives the *app* and proves a person can use it. Prints a report and leaves frames to read. **Never in `npm test` or CI** (real CLI, key, network), and it refuses to fall back to the test fixture when no real CLI is present, because a green run against a fake is worse than no run.

6. **Lifecycle host** (`npm run e2e:lifecycle-host`) — a long-lived real desktop host that the lifecycle suite's orchestrator spawns as a child. Not a driver: it provisions the fake ACP CLI, connects the shipped uplink to `GROK_RELAY_URL` with a development-only injected token, prints `GROK_LIFECYCLE_HOST_READY` once the relay admits the host (`clients` frame), clears the ready deadline on that line, and idles until it reads `GROK_LIFECYCLE_HOST_SHUTDOWN` on stdin (then kills Electron, waits for its actual exit, and exits; SIGINT/SIGTERM remain a fallback). Restart is shutdown + spawn against the same `GROK_HOME`. The token gate (`resolveInjectedDeviceToken`) is in the grok-free unit suite; the runner itself is not. A production build never accepts the injected token.

   The Vitest suite exercises the host's E2E v1 wire vectors in `test/remote-e2e.test.ts`, and offer and envelope parsing in `test/remote-frames.test.ts`. `test/remote-uplink.test.ts` uses a fake relay socket and Web Crypto key derivation to check snapshot order, scope filtering, mixed encrypted and legacy recipients, awaited cloud writes, reconnect key rotation, plaintext compatibility, and inbound authentication, replay and metadata checks.

   `test/telemetry.test.ts` drives device linking through the sidebar with current and older relay responses. It checks the opt-in, the poll body on every request, device-key storage, and that error messages and host output omit the poll secret.

7. **Open-timing check** (`npm run e2e:open-timing`) — the real Electron build against the grok-qa fixture, opening conversations from the rail and then reading the `session open:` lines the app *actually wrote to `desktop.log`*. It exists because the unit suite proves the formatter and can prove nothing about the wiring: whether the phases tile a real open, whether the line survives the route to the log file, or whether the clock covers the part of the open the user is waiting through. It asserts every phase is present and that phases + `other` equal the total exactly, and it reports the window between the click and the clock — the measurement that found `resolve`. It writes a synthesised 1.47MB `session-meta.json` on **every** run (the size a heavy real store reaches; contents synthesised, never copied from a real store), because that is what moves `resolve` from ~40ms to ~250ms — and a pre-start window of a couple of hundred milliseconds is what lets the check SEE the clock wiring vanish. It asserts the widest `resolve` is **non-zero**, which is the functional signal: the phase prints `0ms` when no caller owns a clock, so unwiring `openSession` takes it to exactly 0. (A millisecond floor was tried and removed — that is a claim about how fast the machine is, and a fast enough machine would fail a correct build.) `SMALL_META=1` opts out, for comparing the two. Grok-free and deterministic.

   It also carries three instruments the line itself cannot provide, because `total` is WALL time and a spinner and a frozen window print the same number. A **50ms heartbeat installed in the Electron main process** (through Playwright's `app.evaluate`, so no product code ships for it) measures how LATE a timer fires, which is what a freeze actually is; it reports the worst stall AND the **total** unresponsive time, because the worst alone improves when work merely moves out of a measured phase into the gap between two opens. `FAKE_NEW_SESSION_DELAY_MS=3000` makes the fake agent stall only its `session/new` reply, which separates a slow AGENT from a slow HOST — measured: the delay lands in `new` and the main thread is *less* disturbed than at baseline, so an agent that takes three seconds is a spinner and not the reported freeze. `FILLER_SESSIONS=N` writes N synthesised conversations beside the fixture's three, because three is not a load test and the catalog is walked synchronously: at 3000 the main thread was unresponsive for 2.4s in one stall, which is #133 reproduced on demand. `MAIN_STALL_MS=N` turns lateness into an assertion; it is off by default deliberately, because a threshold guessed before a healthy range is known on real hardware is a check nobody trusts. **Quote it only from a matched pair taken back to back.** The number is load-sensitive: the same build measured 10.1s of unresponsiveness while a test suite ran alongside it and 4.7s on an idle machine, which is a bigger spread than most of the improvements being measured. Walk counts do not drift that way and are the safer claim.

   Two blind spots it documents rather than fixes: returning to a conversation whose client is still alive takes the `focusSession` branch and logs **nothing at all**, and `dispose` is structurally 0ms on the rail-open path (a cold open builds a fresh `Session`, so there is no client to replace — the outgoing one is parked before the clock exists).

8. **Real-adapter ACP smoke** (`npm run smoke:acp`) runs **Codex, Claude, Muse and Antigravity** against real installed CLIs. It compiles first and uses the shipped backend spawn specs, locators, client capabilities and normalizers. Muse runs `out/muse-adapter/main.mjs` with `ELECTRON_RUN_AS_NODE`, the located `MUSE_CODE_EXECUTABLE`, and `withMuseCredentialBackend` through `MuseBackend.spawn`. Antigravity speaks native ACP through `agy acp`. No fixture or adapter override is accepted. CLI lookup excludes npm dependency `.bin` paths. **Never in `npm test` or CI** because these runs use live credentials and the network. Read the report before releasing.

   | Provider | Command | Live assertions |
   |---|---|---|
   | Codex | `npm run smoke:acp -- --provider=codex` | Common ACP checks below; steering during a live text chunk returns `injected`; AIR native child events normalize into a subagent card that completes with non-empty output on its correlated child session. Workflows are **N/A**, with a reason. |
   | Claude | `npm run smoke:acp -- --provider=claude` | Common ACP checks; the Claude subagent card receives child text live and after a fresh `session/load`; the desktop render shows each card's live child activity, and its text when the child sent text. A child that answers only through its hand-off sends no text, which makes the live-text check **INCONCLUSIVE**. Foreground cards complete with a non-empty hand-back or child text. Background receipts can settle as **in background**; Workflow/AIR updates pass `parseRunProgressUpdate`, show at least two steps and reach successful `done`. Every step must be present in the first workflow update, seeded from `rawInput.script` metadata by the real normalizer, with no steps discovered later. Steering during a live text chunk returns `injected`, as for Codex. |
   | Muse | `npm run smoke:acp -- --provider=muse` | Checks the initial skill listing, live steering, terminal compaction, and whole and reply-point forks opened in fresh adapters. The fork checks also run via `--scenario=fork`. Workflow snapshots pass the Muse normalizer and `parseRunProgressUpdate`, show at least two agents and reach successful `done`. An overlapping delivery prompt must reach `end_turn` with a reply. The subagent prompt must produce a subagent card that completes with a result; the card may be a native subagent or a workflow agent. Empty skills, compact noop, an unobserved delivery window and a model that does not delegate are **INCONCLUSIVE**. |
   | Antigravity | `npm run smoke:acp -- --provider=agy` | Uses the default Google sign-in with CLI updates disabled. Checks the scratch skill menu, named `read_file` calls and normalized paths, one-time approval for a fixed command, and a separate scratch write with a normalized diff. Desktop covers plain reply and the subagent card, including the child's command approval and tool routing. Checks native steering and `/compact` when supported. Workflow and native ACP fork are **N/A**. |
   | Grok | `npm run test:live -- --only=subagent,subagent-composer,workflow` | Existing subagent and Composer lanes remain; new workflow lane uses the shared real ACP peer, the shipped Grok backend and `parseRunProgressUpdate` on `workflow_updated` notifications, requires at least two steps and successful `done`. Also included in full `test:live`; excluded by `--quick` and `--smoke`. |

   Common ACP checks assert protocol version, session creation, incremental text before the prompt response, completed file-read tool frames with inputs merged by ID, permission IDs/options/metadata surviving normalization plus successful execution of the approved tool, cancellation during a live chunk plus recovery, and conversation replay in a **fresh adapter process** followed by a successful ordinary prompt. Muse does not receive an unsupported mode-switch command. No workflow is attempted after reopening Muse (Muse 1.4.0 limitation).

   Delegation prompts explicitly require a real tool invocation even for the trivial task, and waiting for its result. There is no retry loop when the model declines: **INCONCLUSIVE: model did not delegate** is distinct from FAIL after a launch whose normalized card/progress/result is missing. Failed/cancelled workflows do not count as successful `done`. FAIL and INCONCLUSIVE both exit nonzero, including Grok's delegation/render lanes. N/A denotes an unsupported surface.

   **Render evidence is part of these live runs.** After the protocol checks, `scripts/smoke-render.mjs` launches the real Electron desktop through Playwright for **every provider**, using the installed CLI, real `AcpClient`, provider normalizer, `GrokSidebar`, `ElectronWebview`, and shipped `media/chat.js`. No DOM-harness fallback or fabricated host messages are used in live runs. `scripts/smoke-render.mjs` launches the real `out/desktop/main.js` with an explicit Electron executable and `NODE_ENV` deleted, following the working real-screens driver. It types in `#input`, clicks Send, New conversation, model/effort picker rows and permission controls, and reads the page DOM. There is no main-process evaluation or sidebar action API. A passive `-r scripts/smoke-desktop-trace.cjs` preload records receive/normalize/route/post boundaries and acknowledged client state to `desktop-wire.jsonl`; it forwards originals and never sends commands. Disk records correlate prompts by client/request/session and record scenario offsets in the report. The desktop profile and workspace are temporary; provider homes, logins and shared `~/.grok/client-state` preferences remain real. The skill-pack installer uses a temporary home. The extension-upgrade update stamp is seeded, but normal desktop behavior (including Grok compatibility pinning) is unchanged. An earlier protocol failure does not suppress this independent lane. It spends additional credits on fresh trivial plain-reply, subagent and workflow scenarios; the Muse workflow includes the overlapping delivery-time prompt. Unsupported scenarios explicitly say **N/A**. Grok's `render` lane runs with the full suite and is automatically included when `--only` selects subagent, subagent-composer or workflow; `--quick`, `--smoke`, or explicit `--skip=render` omit it.

   To run only the desktop render scenarios (still live, still paid):

   ```sh
   npm run smoke:render -- --provider=codex
   npm run smoke:render -- --provider=claude
   npm run smoke:render -- --provider=muse
   npm run smoke:render -- --provider=grok
   npm run smoke:render -- --provider=agy
   ```

   For a cheap rerun, append `--scenario=plain-reply`, `--scenario=subagent`, or `--scenario=workflow` to either `smoke:acp` or `smoke:render`. ACP runs only the requested paid scenario plus handshake/model setup and its matching render scenario; Muse workflow retains its delivery probe. Unselected rows say **NOT RUN**, never PASS, so a focused run is not full release validation. Grok accepts `--only=subagent`, `--only=subagent-composer`, or `--only=workflow` and selects the matching render scenario; the three-lane command in the table runs the full render report.

   Setup waits for the page's ready composer and an acknowledged client state matching the displayed session, selects the model first, then reads its post-switch effort menu. Picker matching uses provider, full title and the shipped label helper, so Muse contributor versions with identical descriptions remain distinguishable. There are no mutation retries. The process handle is captured before shutdown so a disposed Playwright dispatcher cannot mask the original error. Scenario failures retain stacks in JSON.

   Each run prints its evidence directory under `.verification/acp-smoke/<run>/`. Within it, `<provider>-render/render-report.json` contains untruncated DOM text and the boundary inventory; `render-report.md` is the compact judge-readable summary (also printed); `desktop-wire.jsonl` contains the real ACP and host-to-webview messages, and scenario PNGs retain the drawn result. Each applicable scenario records the real card **closed** (icon kind, name, dots/state, status, time, chevron) and **opened by clicking its actual disclosure** (activity, steps, agents, result, copy control, token/meta line), assistant replies and visible errors. Muse also retains the settled transcript after the overlapping delivery prompt: its background answer and the probe can share a bubble, so the report does not invent a split. Startup failures leave explicit unexercised FAIL rows for every applicable scenario. The standalone command uses a `render-*` run; Grok's suite uses `grok-live-*` for the render and aggregate audit, with the direct workflow trace separately in its printed `grok-workflow-*` directory.

   **Hard assertions versus the judge:** protocol admission/completion, parsed workflow shape, real rendered card existence/settled state and a non-empty result **when that card has provider result evidence or a subagent claims done**, non-empty plain/delivery reply, no renderer exceptions, and unknown boundary kinds are plumbing gates. The requested words, usefulness/correctness of delegation output, header wording, token/time values, copy-control presentation and visible error wording are reported for the parent/human judge, not matched against model prose. A model refusal remains INCONCLUSIVE; an unobserved Muse delivery turn never passes. A live run still needs the judge to read its report before release. ACP/render/Grok live exit codes are 0 for PASS (or an explicitly selected PARTIAL run), 1 for failures including boundary findings, and 2 for INCONCLUSIVE-only runs; the ACP and render JSON reports include status and exitCode. Claude workflow `outputFilePath` is not result text: when no summary was sent, the card report says **no result reported by the provider**, and Claude may deliver the answer in its own follow-up turn. Per-card evidence comes from wire results and observed host messages; output for a different card cannot satisfy the assertion. Subagent cards without DOM IDs are correlated using the real host card-creation order. Claude background Agent receipts settle as **in background**, with no clock or result from the receipt. Child activity makes the card expandable. Foreground hand-backs and ID-matched task outcomes also pass. Receipt text anywhere fails. The ID-less `_claude/origin: task-notification` usage marker cannot finish a card.

   **The unpredicted net:** an **UNHANDLED** section is the first report heading whenever an unknown ACP update kind, inbound extension method, `_meta` namespace or host-to-webview `type` arrives; unknowns fail the gate. Reviewed product gaps are classified **FINDING**, with their source evidence and reason, and remain in UNHANDLED/fail the gate. Known-but-ignored updates have a separate section. `scripts/smoke-render-report.mjs` derives menus from executable source comparisons/switch cases/aliases/includes/prefix guards in the provider backend, ACP dispatch, host helpers and renderer. Deliberate exclusions with no executable branch are extracted only from explicit source comments (`is deliberately EXCLUDED`); observed empty normalization/no-event routing is also recorded as ignored, never used to bless an unknown. The JSON lists source files and extraction limitations. Dynamic handlers remain conservatively unknown; Grok metadata is audited as individual flat fields with reviewed host references in `scripts/smoke-grok-boundaries.mjs`; other providers use namespace granularity, including catalog/content envelopes, without interpreting arbitrary tool input/output as protocol. Direct ACP checks (including reopen) also write `<provider>-boundaries.json/.md`; Grok records incoming wire for every selected legacy lane and writes `boundaries.json/.md`. Full vocabularies, counts, raw evidence and ignored kinds remain available even when the compact summary clips long result text.

   The boundary audit additionally documents optional metadata/notification omissions beside their source owners in `knownBoundaries`: goal controls, the server AIR menu, command picker actions, and unsolicited account labels. Captured Codex `threadStatus`, `collaboration` and `phase` annotations are known-ignored: this checkout consumes native subagent events, standard tool status and message chunks, and contains no `_meta.codex.subagent` reader. That is a source/evidence discrepancy, not a static-extractor miss. `_meta.quota` for Codex and Claude repeats standard `result.usage`, consumed by their prompt-result normalizers; per-model accounting is not a separate host surface. Their `_meta.permission` envelopes are preserved but the renderer uses standard `toolCall` and `options`, not the optional AIR title/description. Claude `_meta._claude/origin` is known-ignored: usage is consumed without an origin split. Codex `_meta.terminal_info`, `_meta.terminal_output_delta` and `_meta.terminal_exit` are **KNOWN**. `LiveCommandOutput` reads the terminal ID and streamed output, and `BackgroundCommands` reads the terminal exit code when the final background command update lacks `rawOutput.exit_code`. Final `rawOutput.formatted_output` is normalized for the finished OUT. Codex and Claude steering are consumed/KNOWN. An `_auth/status_update` request (with an ID), a new method, or a new namespace remains unknown; an observed drop never blesses one.

   Muse permission is **N/A with reason**: Agent mode leaves approval policy to Muse, so a scratch write need not request permission. The smoke does not force an ask policy and makes no claim to validate that live capability; fake-MSP approval tests continue to cover the adapter mapping.

   Offline validation: `npx tsc -p . --noEmit` and `npx vitest run test/acp-smoke-helpers.test.ts test/smoke-render-report.test.ts test/smoke-page-driver.test.ts test/smoke-cleanup.test.ts`. Coverage includes the three captured real catalogs through the shipped normalizers, post-model effort menus, source-set growth, unknown/ignored classification, direct launch environment, passive trace forwarding/write failures, session/request correlation, DOM picker matching, fresh delivery observation, failed-run report completeness, and closed/opened extraction through **real `chat.js` in `bootWebview`**. These tests do not launch Electron or any live provider, and do not claim the live desktop scenarios have passed.

   Model selection uses the normalized catalog, ranking explicit cheapest/affordable descriptions ahead of name tiers (nano, small/mini/Haiku/Luna/Flash, fast), never a version-pinned ID. The captured Codex catalog selects `gpt-6-luna` with `low`, not its raw effort-suffixed ID. Claude selects `haiku`; the model-switch response removes `effort`, so none is sent. Config option IDs/values come from that response, not the previous model's menu. Muse's captured catalog contains only Spark versions/privacy variants and no cost signals: it preserves the account-selected `muse-spark-1.3-contributor` with `none`, explicitly reporting that cheapest is unproven; it never opts another selected variant into contributor data use. Other ambiguous catalogs fail before prompts. Optional `ACP_SMOKE_CODEX_MODEL`, `ACP_SMOKE_CLAUDE_MODEL`, `ACP_SMOKE_MUSE_MODEL`, and `ACP_SMOKE_GROK_MODEL` overrides must name normalized advertised IDs. Grok's delegation, workflow and render lanes all select economy models/lowest effort; the Composer-specific lane ranks only candidates advertised as Composer by ID, name or agent type and explains a SKIP when absent (the captured session advertises only `grok-build-plan`). Child prompts request the same cost discipline; the provider controls child model selection.

   Grok workflow result checks use an independent contract matching the documented `workflowOutputText` format boundary: absent results need no result body; supported prose or JSON `report`/`summary`/`sentence` fields require one on the matching card. Unsupported structured JSON is recorded as reported-but-not-required, with the known backlog reason, rather than claiming no provider result. The Grok classification, with a code reference for every entry, is [scripts/smoke-grok-boundaries.mjs](scripts/smoke-grok-boundaries.mjs). Unknown new flat fields, methods and update kinds still fail the audit; a notification-only omission never allows the same method as a request.

   Desktop cleanup records quit request, actual process exit, total close duration and budget in the trace and reports. Windows Muse has a provisional 120000ms hard budget; other lanes retain 15000ms. `ACP_SMOKE_CLEANUP_TIMEOUT_MS` overrides the positive finite budget. A successful close taking more than 15000ms is WARNING and does not change scenario verdicts. Missing exit, close failure or exceeding the hard budget is FAIL and triggers bounded process-tree cleanup. The original Muse capture timed out and forced cleanup at 15000ms without exit timestamps; its natural quit duration is unmeasured, so the two-minute budget needs confirmation on the next live run.

   Timeouts: `ACP_SMOKE_RPC_TIMEOUT_MS=90000`, `ACP_SMOKE_TURN_TIMEOUT_MS=180000`, `ACP_SMOKE_WORKFLOW_TIMEOUT_MS=300000`, `ACP_SMOKE_DELIVERY_TIMEOUT_MS=60000`. All waits are bounded and named. Raw wire, stderr, normalized snapshots and reports stay under `.verification/acp-smoke/<unique run>/` (Grok workflow uses a `grok-workflow-*` run). Workspaces are OS-temp directories removed in `finally`, including failures; real provider homes and session history are preserved. CLI overrides: `CODEX_CLI_PATH`, `CLAUDE_CLI_PATH`, `MUSE_CLI_PATH` (or the product's `MUSE_CODE_EXECUTABLE`); Grok retains `GROK_BIN`. The Muse delivery probe pre-fills the composer, then clicks the real Send control upon a fresh unsolicited parent-session text chunk after successful workflow completion; it records observation/click times. It never calls a host send method. The observation uses live ACP text because the adapter does not expose MSP turn IDs over ACP; an absent observation cannot validate the regression. `test/acp-smoke-helpers.test.ts` exercises catalog selection, normalization/correlation, malformed and missing progress, up-front step seeding, and delivery-window classification without spawning a provider.

Separately, **grok-dependent probes** live as standalone scripts under `research/*.cjs`. They exercise the real CLI's ACP behavior (e.g. recording version-specific plan verdict behavior or native-Windows media/subagent wire shapes) and are run **manually** — Vitest's `include` glob is `test/**/*.test.ts`, so it never collects them. Their effects depend on the probe: read its setup and cleanup before running it. They require a real provider CLI; CI does not run them. The probes are the **discovery** tool (capture an undocumented shape once); layer 2 is the **regression** tool (re-verify the shapes still hold before each release).

The goal of layers (1)+(2) is to make the protocol surface and UI logic regression-proof. Layer 1 catches logic regressions on every commit; layer 2 catches CLI-contract drift (a new grok version changing a wire shape) before each release.

## Standing test discipline

- Every branch on `session.provider === …` has explicit coverage for every affected provider among Grok, Codex, Claude and Muse.
- Remote conversation claim: a `resumeSession.claim` transfers the same live `Session` and a non-claim still refuses; the loser gets `error.code: "session-superseded"` without `clearMessages`; a stale session-bound message from a demoted tab is refused rather than adopted; the desk `focused` pointer is untouched. Client: rail/history/Continue here set the bit, reconnect restore does not.
- When a wrapper takes over a function with documented invariants, the wrapper carries the function's contract tests. Mixed history treats Grok consumed-slot pagination as opaque and property-tests exact-once/no-skip output against a full-list oracle across hidden rows, ties, mtime drift, and Codex age mixes.
- Grok context-window selection (#202; `test/context-selection.test.ts`, `-host.test.ts`, `.dom.test.ts`): the client accepts only advertised sizes and confirms through `_x.ai/session/info`; a model change opens nothing, live or on a switch-back replay, and a bare `/context-window` opens the context popup; sizes read 256K/500K; the popup dropdown and `/context-window <size>` both ask before a smaller size the conversation fills past 70% ("will" above the size, "may" above 70%, boundaries pinned); a typed size commits a model still pending in the open picker first, so the host refuses the size during that model change instead of dropping the model change; dictation during a change stays in the composer and anchors fresh on the next utterance.
- Copying a transcript highlight (#223, #225, `test/transcript-copy-focus.dom.test.ts`): VS Code's Ctrl+C and Copy refocus the webview before copying, so a window focus with a highlight in the transcript leaves focus and the highlight alone, and with nothing highlighted still claims the composer. Checked in real VS Code too: without the guard the Ctrl+C route copied the composer's text.
- A custom model's own 401 is not the Grok account (#218, `test/acp-dispatch.test.ts`): grok 1.0.70 reports a custom endpoint's refusal as `-32603` with `Unauthorized (401) from <url>` in the detail. When that host is not xAI's, the failure is neither a credential error nor auth text, so there is no restart-and-resend and no sign-in card, and the message names the host and the `env_key`. Checked in real VS Code with a CLI double replaying the captured envelope: before, two sends raised "Grok needs you to sign in again" and "Models unavailable"; after, neither.
- Long names in tool rows (#226, #220; `test/command-details.dom.test.ts`, `tool-summary.dom.test.ts`, `tool-search-label.dom.test.ts`): a Read link's text splits into a head that ellipsizes and a tail (last 16 characters of the name + the line range) that never shrinks, with chat.css loaded so the flex/ellipsis rules are asserted, not just the spans, including the space after "Read" on a lone settled row and a subagent's row, whose own `nowrap` rules once collapsed it into "ReadREADME.md"; a search narrowed to a folder says "in <folder>", workspace-relative, and a root search (`.` or the workspace path) says nothing extra. Checked in real VS Code with a CLI double replaying the reporter's names: before, every Read row read "Read …"; after, each row shows the distinguishing end, and a maximized panel shows whole names with no seam.
- A tool row's label stays on its icon's line (`media/chat.css`, checked on screen only — jsdom does no layout): the row wraps so a command's details block can break onto its own line, and a wrapping row breaks lines on each item's base size, so a label wider than the row used to drop under its icon. #220's "in <folder>" made that common on search rows in a narrow panel. Checked in real VS Code at the narrow default for lone searches, commands with a chevron, a long Read and an expanded group: every label shares its icon's line and ellipsizes, a short label still sits next to its chevron, and the long Read keeps its end.
- Muse subagent cards (`test/muse-projection.test.ts`, `test/muse-session.test.ts` § Muse child activity, `test/delegation-cards.dom.test.ts`): a native subagent's card settles at `resultReady` or on its `subagentResult` item, and its Stop goes with it; a workflow agent's card never offers Stop; cards are titled by role or objective; reference-envelope results show as text; the launch, wait and `submit_result` rows are hidden while messages to a running subagent stay. The adapter subscribes to a child once its session is known, back-fills from `view/page`, keeps concurrent lanes apart, unsubscribes at the finish or on close, and replays each child before `session/load` resolves. A delegation card ends the agent's bubble above it, so the replies on either side of a card never merge.
- Muse's own tool names (#221's thread; `test/tool-search-label.dom.test.ts`, `test/muse-projection.test.ts`, `test/muse-approvals.test.ts`): `search` (pattern, `glob[]`, `paths[]`) reads "Search <pattern> in <folder>", or the globs when the pattern matches every line (`^`), and an undescribed `powershell` call shows the command on its row, shortened when needed, with the whole command as its approval card's title (a search approval keeps the tool name). Both shapes are covered, kind `search`/`execute` from this adapter and kind `other` from older ones, since the relay serves this renderer to both.
- Messages between conversations (`test/agent-messaging.test.ts`, `test/agent-mcp.test.ts`, `test/agent-messaging.dom.test.ts`): the tools reach only the sender's live client, a message runs as the recipient's next turn behind the person's queued sends, the fourth in a row waits for Run message, and queued and held replies name their target on a `To:` line. In the renderer, a received prompt becomes a closed row with no framing visible and no edit or rewind, a near-miss stays an ordinary prompt, Claude- and Codex-named `send_message` sends become Messaged rows outside any tool group (a receipt-only check stays in its group) (target from the `To:` line or an earlier `list_sessions`), held and failed sends mark the closed row, rows stay closed with tool details expanded, and a held message's Run message / Dismiss post what they always did. A received prompt is recognized with either opener (the current one or the one 4.17.25 wrote), after an LF or a CRLF.
- Messages between connected machines (`test/agent-peer-messaging.test.ts`, `test/remote-uplink.test.ts`, `test/remote-e2e.test.ts`): agent tools stay local until that socket receives a peer roster; `list_sessions` asks peers in parallel, reads every bounded page, hides read-only rows and omits a peer that times out; peer ingress admits only list, deliver and receipt and blocks the browser vocabulary; envelopes between hosts are sealed with directional keys bound to both device IDs; an opaque reply handle round-trips without a listing on the receiver; queued and held receipts come from the recipient's inbox and a retransmission after it ran is deduplicated; a lost acknowledgment returns a checkable receipt without retrying delivery; and a host whose admission gate is closed (a cloud machine applying an update) refuses a peer message rather than acknowledging and losing it.
- Unsent text across a rebuilt VS Code panel (#239, `test/composer-session-drafts.dom.test.ts`): existing conversations keep their own text. Chats marked New recover the first prompt by checkout folder, including after an agent replacement or late binding, while a named fork keeps its own draft and a sent prompt is spent. `test/first-prompt-edit.test.ts` checks that an edited first prompt has its own draft key across an agent replacement and that abandoning the edit returns its unsent text alongside the parked folder draft. The linked picker tests cover a first Send during an agent replacement, including an echo and a refusal. The desktop provider-flow harness checks draft preservation across an agent replacement through the real host and renderer.
- Provider Disconnect (#203, `test/provider-disconnect.test.ts`) drives the same `logout` message: a desk runs no CLI command and turns consent off, asking only while a reply is running; a cloud environment and `AFK Pilot: Log Out` still run the vendor logout; Settings labels Disconnect only from the host's `keepsCliSignIn`.
- Provider sign-out regressions drive the real `onMessage({type:"logout"})` command path and assert pre-persistence atomic disposal (slow + rejected stores), focused/remote/background draft recovery, detached-tab reconnect replacement, focused-cwd rooting while another project is browsed, and other-provider preservation. A background draft is asserted on both sides of a host restart: parked into globalState by the real logout, handed back by a real `resumeSession` on a **second sidebar sharing the same memento** (against the fake Codex adapter), and never handed back twice. Re-connection drives the real `recheckConnection` and asserts every stranded view is adopted, while a detached view keeps META untouched until its same-provider or other-provider logical tab reconnects and has a composer. History authorization drives the real remote `listSessions` ingress; pagination drives the real DOM message/request path without synthetic scroll events.
- Draft lifecycle tests also drive New-session parking, remote detach/reconnect,
  release, failed and successful provider retargeting, the empty-session sweep,
  and the TTL/LRU selector. The invariant is that `needsProvider` or a draft makes
  a session non-empty and non-reapable, while META is cleared only after startup.
- `test/session-removal.test.ts` checks that leaving a named empty chat preserves it on the desk and on a linked page for every provider. Untitled empty chats still go through their provider's cleanup path.
- `test/remote-queue-delivery.test.ts` queues messages with a file, stops the turn and disposes the host. A fresh sidebar restores the messages and attachment as one draft on the desk or linked page. A second restore has nothing to deliver.
- An auth-shaped failure from a background probe is asserted through that probe's own entry point — a gear re-check for the model warm-up, a remote `listSessions` for the history listing — and must change the ACCOUNT's state rather than let a surface degrade silently; Codex uses only `isCodexCredentialError`, so an uncoded `Sign in required` matches while `unauthorized model for project` and billing failures leave it alone.
- Provider-login tests use Codex's uncoded `Sign in required` shape and drive the
  real Re-check and login actions, including a delayed successful probe. Remote
  policy tests prove durable Re-check is refused while retrying an already-connected
  session remains available.
- A first desk Connect adopts an existing sign-in only on positive evidence:
  `deviceLoginCredentialReady(provider, true)`, where `requireProof` keeps a
  non-credential probe failure from clearing `needsLogin` (the device-login call
  omits it and clears it). `test/connect-credential-policy.test.ts` pins that
  policy per agent, including inconclusive probes. `test/auth-renewal-resumes.test.ts`
  drives the press: no terminal, device flow or `launched` panel follows it,
  `providerState` reports the agent as not connected (with `checking`) until the
  check answers, a repeat press is ignored, and an explicit sign-in on a connected
  agent keeps the terminal and ladder.
- **For Grok, Codex and Claude, only a credential the ACCOUNT accepted may lower `needsLogin`.** A started
  ACP process and a listing that came back are not evidence — both complete
  cleanly against a dead token, which is what made the offer flash and vanish on
  a phone. The evidence tests read the source between named anchors and assert
  the weak clears stay absent, because the defect is a line that is *not* there;
  the strong ones (a served turn, a successful resend, the explicit re-probe, a
  verified device login) each have their own test. Muse has no credential-status RPC: its device-login completion observes credential-file presence after the CLI succeeds, without reading the file; a later turn can report an authentication failure. The same rule has a second
  half: clearing the flag re-arms the one-per-failure-streak recovery on every
  session of that provider, since a conversation holding a process built on a
  dead token can never earn a clean turn on its own.
- The mid-turn expiry path asserts the resend is not a DUPLICATE prompt: the
  adapter's `session/load` republishes the user turn while the recovery restarts
  the session, so the recovery re-emits only when the replay did not already
  restore that exact text. An inexact match re-emits on purpose — the failure
  direction has to be a repeated bubble, never a lost prompt.
- Fixtures for external artifacts mirror the real artifact listing and layout, including multi-platform bundles and the Codex package structure; idealized fixture layouts are insufficient.
- Managed Codex tests fake the release endpoint and archive downloads while exercising real verification, atomic publication, pruning, and upgrade markers in temporary storage. `codex-managed-installer.test.ts`, `codex-managed-upgrade.test.ts`, and `codex-cli-locator.test.ts` cover lookup validation and fallback, the fresh install, failed and bounded upgrades, numeric version ordering, and selection of the working binary. `provider-cli-update.test.ts` checks the host's background handoff and Settings target. The existing Settings DOM suite covers the shared update row on local and remote surfaces.
- The operator check for the packaged Codex and adapter is `npm run smoke:acp -- --provider=codex`. Set `CODEX_CLI_PATH` to the SHA-256-verified Codex binary in temporary storage and `CODEX_HOME` to an isolated home with test credentials. Evidence is written under `.verification/acp-smoke/`.
- Every new filesystem or network stream has fault-injection coverage for its asynchronous error paths.
- **A green `tsc --noEmit` says nothing about this directory.** `tsconfig.json` is `include: ["src/**/*"]`, and vitest transpiles with esbuild rather than typechecking — so a type error in a test file passes every gate we run. A duplicate import in a test survived six of them. Read test code as unchecked code.
- **Picker colour** (`npm run e2e:hc-colour`). Chromium renders the shipped CSS in light, dark, VS Code high contrast fixtures and emulated Windows forced colours. It checks selected outlines, distinct bar tones and contrast for the chosen effort and model check. It also renders the Projects webview's Recent and Projects lists and measures row geometry. Frames land in `.screens/`.
- A VS Code colour token is used in the ROLE it was defined for, and `test/theme-token-roles.test.ts` enforces it across `media/*.css`. `button.background` is a surface, legible only under `button.foreground`; Dark High Contrast sets it to pure black, which is how a check mark and the filled effort dots became invisible (#139). A foreground mark takes a foreground token.

---

## What we test

### Scanning chats, picking models and reading files

- `session-pool`, `webview-ui`, `projects-rail`, `vscode-projects-rail` and `provider-logo` cover priority, incremental state changes, agent marks, local draft text, missing timestamps, the accessible Working label and motion rules. `provider-consent-host` and `webview-ui` cover discovery without starting an agent and the local-only installation hint.
- `model-picker`, `model-picker-pages` and `picker-pin-live` check model and agent filtering, phone focus, Enter, arrows, both Escape steps, no matches and keeping one row per pin through host corrections.
- `file-panel` checks source preservation, escaping and bounded markup on a 50,000-line file. `desktop-host-pure` checks File menu accelerators and dispatch on all three platforms.
- Outside `npm test`, run `node scripts/chat-list-screens.mjs` after compilation. The isolated Electron window and touch Chromium use invented conversations. They check state height and contrast, motion, picker focus, selection across wrapped file lines and blank-line numbering. Electron also drives the application menu. Touch Chromium mounts shared components without the linked site's outer shell. Pass an output directory and optionally `--cpu` for two ten-second idle samples each with zero and five working chats.

### First-chat setup

`test/chat-setup.test.ts` covers the disk claim, old-page skips, cohort-specific
outcomes and first-show telemetry. It also connects the shipped renderer to
desktop validation and host admission with an in-memory configuration and an
agent double. `test/chat-setup.dom.test.ts` exercises the changing step count,
the reassurance on both steps, step navigation, focus and selection retention,
the four composer send paths, draft retention, repeated offers in the same
page, and the 4.17.33 host's offers and legacy skip.
`test/settings-surface.dom.test.ts` exercises the Settings overlays and the
separate IDE Settings surface. `test/remote-policy.test.ts` covers the remote
tiers and the worktree data that stays on the host. Run
`node scripts/chat-setup-screens.mjs` to capture both steps in light and dark
at 1280 px on desktop, 300 px in a VS Code sidebar, and 390, 360 and 320 px on
touch phones, plus the single-step Knowledge work path at 320 px in both
themes. It uses Chromium, inert host frames and the shipped renderer and
styles. It checks native arrow-key navigation, draft retention, send ordering,
and the geometry of the rows, previews, reassurance and actions. It also checks
that the footer stays visible at 320 × 568 px. Captures go to a temporary directory.

`test/telemetry.test.ts` covers the rail and setup telemetry allowlists,
desktop and remote frame validation, host routing and opt-out.
`test/new-session-picker.dom.test.ts` and `test/vscode-projects-rail.dom.test.ts`
exercise the rail click signals against the shipped renderers on desk and phone.

### Conversation controls and opening

- `test/chat-feedback.dom.test.ts` checks the message after a direct steer during a decision, file paths on approvals and edit counts on live and replayed turns. `test/chat-times.dom.test.ts` replays a buffered conversation and loads it into a fresh host with matching and mismatched message identities. `test/effort-per-model.test.ts` checks the level announced after a startup model change and the settings kept on reopen.
- `test/conversation-confirm.dom.test.ts` and `test/rewind.test.ts` cover the confirmation before Grok removes turns, the Keep files and Undo files choices, the host's fallback prompt, and the questions before editing or branching into a new chat. `test/fork-in-new-chat.dom.test.ts` also covers **Continue in a new chat** from the menu.
- `test/message-actions.dom.test.ts` drives completed and streaming footers, replay and truncation, touch disclosure, selection, links, code copy, message copy, image preview and keyboard focus. Earlier rows retain their tab stops and layout space. The real desktop and linked-browser screen checks assert full opacity for the latest settled reply and prompt, zero opacity for earlier rows at rest, and full opacity on hover, tap or focus. The touch journey exercises Copy and Rewind after revealing an earlier row and verifies that the new settled footer takes over. The narrow top-level browser screen gate measures both 16px reading margins and the position of a tapped message before and after disclosure.
- `test/new-session-picker.dom.test.ts`, `test/new-session-project.test.ts` and `test/new-session-composer.dom.test.ts` cover the open project's **New session**, the project switch in an empty composer, disabling it during the first worktree send, and keeping model and effort steady during New and effort steady on reconnect.
- `test/send-during-open.dom.test.ts` covers linked Send waiting throughout New, including an expired two-step project switch on an older host, typed text surviving a startup lock lasting over 60 s on desk and phone, the ten-minute cap and ordinary fallback once the lock clears, Send releasing on a correlated reply while another VS Code chat is open, text surviving the unlocked onboarding fallback and the next bind, the legacy 60 s fallback, one local send after New or resume, picker ordering, cancellation, draft recovery on reload and text surviving a refused New. `test/remote-queue-draft.dom.test.ts` covers remote Queue and Steer while a New binds. The browser offline check covers refusing navigation before the host's state is known and keeping a first worktree draft editable after refusal or sleep and across the next bind.
- `test/desktop-boot-layout.dom.test.ts` checks that an unfocused VS Code chat leaves focus alone at boot. `test/tool-summary.dom.test.ts`, `test/command-details.dom.test.ts` and `test/run-progress-card.dom.test.ts` cover the warning marker, the failed-row label and expanded failure details; the neutral colours are a visual check. Browser visual checks cover the phone session menu and full split-pane headers.

### `test/acp-dispatch.test.ts` — protocol primitives (86 tests)

Includes v1.4.0 generated-media extraction: `isMediaGenToolCall` / `extractGeneratedMediaPaths` covering **both** wire forms — the Linux/macOS JSON-in-text (`image_gen`, `image_to_video`) and the **native-Windows prose-in-text** (`Image/Video generated and saved to \\?\C:\…`, tool names `image_gen` / `video_gen`, variants `ImageGen` / `VideoGen`) — with image-vs-video classification, `\\?\` extended-path stripping, the trailing-period-not-swallowed guard, and the collapsed-resume shape. Plus the ACP-standard `extractImageContent`/`collectToolImages` fallback.


The wire format is the highest-value test surface: ACP changes break everything else if we miss them.

- **`parseAcpLine`**
  - Returns `null` for empty / whitespace-only input
  - Flags non-JSON lines as `{kind:"non-json"}` so the host can log them
  - Recognizes responses by `id` + missing `method`
  - Carries `error` through on error responses
  - Recognizes `session/update` notifications by method name
  - Recognizes server→client requests with both `method` and `id`
- **`routeSessionUpdate`** — every documented update tag has an explicit route
  - `agent_message_chunk` → `{event:"messageChunk", text}`
  - `agent_thought_chunk` → `{event:"thoughtChunk", text}`
  - `tool_call` and `tool_call_update`
  - `current_mode_update` → carries `modeId` (drives the mode selection and composer mode label)
  - `available_commands_update` → carries `commands`
  - Unknown tags fall through to `{event:"update"}` (forward-compat)
  - Missing `content.text` defaults to empty string (defensive)
- **`extractPromptMeta`** — pulls token counts out of `_meta` for the donut and handles missing `_meta` gracefully
- **Response builders** — `makePermissionResponse`, `makeExitPlanResponse`, `makeAckResponse`, `makeRequest`. These encode the exact shapes the agent expects. Bugs here are silent.

### `test/chips.test.ts` — file-chip CRUD (6 tests)

- Implicit chips have stable ids (so the active-editor watcher can replace them)
- Explicit chips have unique ids even when created in the same millisecond (regression: original `Date.now()` impl collided)
- `removeChip` / `toggleChip` are pure (don't mutate inputs)
- `clearImplicitChips` leaves explicit chips intact

### `test/prompt-builder.test.ts` — final prompt assembly

- Bare text passes through
- File-only chip → path reference
- Selection chip → fenced code block with the right language tag and line range
- Hidden chips are skipped
- Falls back to a path when the file can't be read
- Implicit selections in protected environment files supply only the path, including on queued delivery. Explicit attachments retain their usual behavior.
- Multiple chips concatenate cleanly
- Files without extensions get an empty fence language

### `test/slash-filter.test.ts` — slash autocomplete + dispatch gate

- `getSlashQuery` activates on `/` at position 0 (`atStart`) or after whitespace (mid-prompt skills); no false positives on `path/foo/bar`
- `isAdvertisedSkill` is true only when `_meta.scope` + `_meta.path` are non-empty strings
- Empty query returns the full command list
- Name filter is case-insensitive substring, prefix matches first then mid-name, stable within each tier (#110)
- `applySlashPick` replaces the slash token at the caret (including mid-prompt skills), preserves trailing text, returns the new caret position
- `matchSlashCommand` recognizes an advertised command only at position 0 (rejects Unix paths / mid-line slashes)
- `filterAdvertisedCommands` drops the config-mutating `/always-approve` from both the autocomplete list and the dispatch gate (#31)

### `test/slash-popover.dom.test.ts` — "/" skill/command popover in a real DOM (#110)

- Typing `ui` finds `ux-ui-promax`; `design` finds `web-design`
- Prefix matches rank above substring matches; non-matches stay out; matching is case-insensitive; no-match hides the popover
- Skills (`_meta.scope`+`_meta.path`) are offered mid-prompt; commands only at position 0 (#110)

### Environment files

`test/env-file.test.ts` exercises names-only previews, raw-read and write refusals, aliases, duplicate rows, stale revisions, permissions, and literal values parsed by Node and dotenv. Use synthetic values in file fixtures and assert values through boolean comparisons so failures do not print them.

`test/env-file-host.test.ts` checks the conversation folder for a chat link in a multi-folder window. `test/env-file.dom.test.ts` checks that an unfinished edit survives reveal and rename on another row, and that an empty replacement stays unsent.

`test/chat-secrets.test.ts` covers credential formats, ambiguous provider names, possible keys, ordinary identifiers, named assignments, both saved-note forms, checkout path validation, exclusive creation, automatic temporary names and retries, Git warnings, and revision-checked replacement. `test/remote-uplink.test.ts` checks that value-bearing chat secret saves require authenticated encrypted ingress. `test/agent-mcp.test.ts` checks the tool list for attended and unattended conversations.

`test/chat-secret-card.dom.test.ts` covers grouped key rows, in-place destination editing, focus and scroll retention, notices, replacement and the save receipt, single-character edits to colliding masks, and the turn position of answers. It checks keyboard and clipboard insertion after a typed name, text drop, autofill, voice, the first and second Send, Queue and Steer, dismissal of a possible key in its draft, and the wire note after a temporary name collision. It checks copies of a hidden value from later edits, distinct assignments sharing one value, recovery of numeric prefixes and longer saved masks, editing a queued message with repeated key references, and limiting bare-key pastes to visible cards in the composer’s conversation. It also checks masked copies for editor and desktop hosts, independent recovery of colliding masks in a saved draft, recovery pastes with surrounding text, recovery of several missing keys, refusing a long paste before changing the draft, retrying after open, conversation-scoped removal, and paste on older hosts. `test/composer-session-drafts.dom.test.ts` covers key recovery in a parked New draft. `test/new-session-picker.dom.test.ts` checks that the composer project picker carries a key and its chosen destination with the draft text. `test/chat-secret-host.test.ts` checks live card replay and discarding requests when their turns are rewound. `test/env-file.dom.test.ts` checks that the environment menu uses the shared touch style on coarse touch pointers.

### `test/mention.test.ts` — "@" file autocomplete, pure halves (24 tests)

- `getMentionQuery` triggers only on `@` at text start / after whitespace (emails like `user@host` never trigger), is caret-anchored, closes on whitespace or a second `@`
- `applyMentionPick` replaces only the `@token` before the caret with `@relPath `, preserves surrounding text, returns the new caret, and is `$`-sequence-safe
- `filterMentionFiles` ranks basename-prefix → basename-substring → path-substring → subsequence, case-insensitive, shorter-path-first within a tier, capped at the limit
- `buildExcludeGlob` merges only `true`-valued patterns from files.exclude/search.exclude and always excludes node_modules/.git
- `orderMentionIndex` sorts shallow-first then alphabetical without mutating its input
- Mention attachment containment rejects parent/absolute escapes, path-prefix siblings, and canonical paths outside the workspace; Windows checks are case-insensitive

### `test/file-upload.test.ts` — remote document upload boundary, pure

- Accepts only `.md`, `.txt`, `.pdf`, `.csv`, `.xlsx`, `.docx`; strips both path separator styles, sanitizes Windows-reserved basenames, and strictly validates base64/empty/20 MiB cases
- Owned staging paths must have exactly `<root>/<uuid>/<filename>` shape
- Session deletion preserves paths still referenced by another session/fork and identifies files safe to remove after the last reference
- `fork-capability.test.ts` drives the ACP client against fake adapters and checks negotiated fork requests, replay point tracking, host refusals and the edit draft. It covers sends before and after the fork releases the source process, draft restoration with file chips on desk and phone, and queue flushing when the source stays live. `fork-in-new-chat.dom.test.ts` drives the shared desktop and phone chat script through the bubble actions and a windowed reopen. The manual `smoke:acp -- --scenario=fork` checks stable reply IDs, a cut at the first replayed reply and the original history on Claude, Codex and Muse. `first-prompt-edit.test.ts` checks that only a first send or first replayed prompt carries the fixed first-prompt point, never on Grok or an agent without turn forks, and that its Edit opens a new chat on the same agent, model and folder, local and remote, without reusing an empty chat and with the prompt as a draft tagged with the new chat's id. `composer-session-drafts.dom.test.ts` pins that such a draft lands under the new chat when it arrives before the composer switches.

- Muse depth coverage uses the real adapter logic with an injected MSP peer in `muse-session.test.ts`. It checks method gaps, exact-turn steering, terminal compaction, bounded skill discovery and dispatch, and fork cuts and writer release. `steer-send.test.ts` exercises the host queue after a late refusal and after an unconfirmed delivery. `muse-provider.dom.test.ts` tests the same Compact control against old and new host frames on desk and phone.

### Cross-agent helpers

Session export tests cover replacement reports across turns, declined requests,
failed and older helper cards, the rewind cut and hidden delivery prompts.
The DOM test downloads Markdown from a linked replay with a follow-up.

`test/background-work-strip.dom.test.ts` checks that the launch line and live
panel row travel together on desk and linked replay. It checks in-place
settlement, saved durations on replay, missing durations on older hosts,
the first helper's permission question and a
foreground child that finishes before either live surface appears. It covers
both Vibe and DeepSeek receipts through the owning turn's settlement.
`test/delegation-cards.dom.test.ts` checks that Find opens live task details in
the panel and that settled cards still disclose their results in the transcript.

`test/agent-helpers.test.ts` covers the helper lifecycle, consent, phone Stop,
scoped helper listings with restored cards, and hidden tool and report rows.
It checks that a restored **done** card retains its `reported` state and duration.
It sends long task files to build, read and correction calls and checks the
card's long-task disclosure and refusal notice. Real Git tests cover
absolute build paths in the first task and a correction, build working
directory containment, and card redaction before project consent. The
lifecycle tests cover Stop during Git inspection or a correction file read,
conversation-wide refusal, editor close, restart, rewind, and keep-awake
status with a helper question open. A three-prompt conversation places an
unread report between prompts two and three and checks Vibe Edit positions and
Grok restore-point mapping on live, reopened, and clipped linked transcripts.
Real Git tests also cover
dependency cleanup on release, conversation close and startup recovery, with
a Windows junction inside installed dependencies and a linked dependency
folder that must block cleanup. `test/agent-mcp.test.ts` checks the connected
agent roster and tool schemas. `test/codex-helper-review.test.ts` runs a local
App Server fixture and verifies isolation confirmation, exact prompt delivery,
and file and directory reads in a linked worktree's own Git directory. It
checks common-directory and link escapes, refusals, and review outcomes.
`test/agent-helpers.test.ts` also exercises an ACP bridge that ends its turn
on permission cancellation. It checks continued reporting after a one-time
denial and after a permission error when the request offers no refusal option.
Its Codex 0.177.3 fixture checks the private thread and native sandbox
parameters, a failed write attempt, a refused approval, uncommitted reads,
follow-up, Stop, and the card's private session marker. The fixture also
rejects a workspace-write response before sending any task, and on Windows it
refuses to run a command when no sandbox is set. A Windows test holds a
finished helper's folder with a live process while the helper is released.
The Antigravity fixture reproduces an ACP Plan-mode write in a trusted folder.
It checks that the headless reader leaves file and shell write targets absent,
reads uncommitted content on both sign-in routes, receives a task larger than a
Windows command line, reports the CLI's default model and effort, and redacts
the key from saved cards. It exercises
follow-ups, empty answers after denials, the hidden conversation ID, and
process-tree Stop. An older CLI is refused before consent for read, and still
offered for build. `test/agent-mcp.test.ts` checks the mode restriction and its
reason in the lead's tool list.

### `test/worktree.test.ts` — worktree helpers, pure (P2-8, 23 tests)

- `parseWorktreeCreate` / `parseWorktreeApply` / `parseWorktreeRemove` / `parseWorktreeList` / `parseWorktreeStatus` pull the worktree path/label/status out of each `_x.ai/git/worktree/*` payload shape (and tolerate the unsupported/malformed forms)
- Path equality is separator- and case-normalized so a worktree cwd matches across slash styles
- `worktreeDisplayName` derives the `WT <label>` badge; `mergeSessionIndexes` / `collectSessionCwds` fold the workspace cwd + known worktree paths into one newest-first history list without dupes

### Managed worktrees

- `test/managed-worktrees.test.ts` uses real Git repositories for checkout names, branch and folder cleanup, copying ignored files, ownership checks, recreation, and moving changes.
- `test/desktop-worktree.test.ts` exercises shared host routing, the desk command, legacy Apply, VS Code handoff and history, and linked worktree creation and recovery. It uses real Git worktrees on simulated desktop and cloud hosts to check that linked Files, edits, diffs and Git writes follow the bound checkout. The cloud ingress journey covers create, first-prompt dispatch, the selected-project list and removal. It rejects a foreign checkout ID, a running chat, an unconfirmed request and untracked changes even with Git configured to hide them. Agent clients and VS Code's window command are substituted.
- The subfolder worktree test puts a different file of the same name at the Git root. It checks the ACP prompt's file paths, open-editor file and typed mentions against the new checkout, that selected lines keep their uncommitted edits, and that a file not committed yet is named by its original path.
- `test/settings-surface.dom.test.ts` checks the remote worktree list, the removal confirmation and refusal, stale responses after a project switch and the older-host path. These assertions run in `npm test`.
- The host test also pauses checkout creation during desktop and phone navigation and verifies that the accepted first prompt reaches the checkout while the view stays on its new chat. The desktop and linked renderers check that a successful background send is spent and a refused one returns to New. The desktop renderer checks that a replaced agent releases the composer. The composer DOM test checks that a dictated send with Where set to New worktree completes first-chat setup before sending the worktree request.
- `test/worktree-clear-history.test.ts` checks that **Clear all history** deletes Grok's and an agent adapter's conversations only in the project folder and keeps those in a managed worktree folder, which may be open in that worktree's own VS Code window.
- `test/worktree-window-handoff.test.ts` uses real files to exercise the exclusive claim, cancellation before and after the destination claims, and cleanup after a late result.
- `test/desktop-worktree.dom.test.ts`, `test/app-purpose.dom.test.ts` and `test/welcome-tips.dom.test.ts` exercise the shipped composer, recovery banner, continuation picker and worktree tip. `test/changes-view.dom.test.ts` drives the linked checkout and project Changes scopes, file links and push draft through the shared renderer. `test/remote-files.test.ts` and `test/remote-policy.test.ts` cover the checkout fence and remote message policy. VS Code Workspace Trust and native branch display require a real VS Code window.

### `test/rewind.test.ts` — rewind helpers and linked actions (P2-9)

- `parseRewindPoints` / `parseRewindExecute` pull the selectable restore targets + execute result out of the `_x.ai/rewind/*` payload shapes (tolerating the unsupported/malformed forms)
- Target selection and the confirm-prompt and label formatters support the host's fallback prompt before reverting files.
- The 12-prompt case drives the linked DOM and host together. It checks Rewind on an earlier prompt, Edit on the latest prompt, the rejected legacy request and that Rewind is disabled after an ambiguous legacy truncation; `test/edit-resend.dom.test.ts` checks both controls there. `test/sidebar-session-replay.test.ts` checks that linked views receive only the surviving transcript and that reopened Grok chats retain plans and permissions by turn.

### `test/run-progress.test.ts` — Deep Research / Workflow / Goal progress, pure (P2-10)

- `isRunProgressUpdate` / `parseRunProgressUpdate` recognize + normalize `workflow_updated` / `goal_updated` off the live `_x.ai/session_notification` rail into the progress-card shape
- `workflowControlCommand` maps an applicable named-workflow pause/resume/stop control to the CLI’s control slash command; Goals have no workflow controls.
- `test/startup-wire.test.ts` pins Grok's `_x.ai/session/setup` envelope before a session id exists and its scoping after binding, and the live `session_info_update` title (foreign and empty titles rejected); `test/session-ui-snapshot.test.ts` carries `startupStatus` in the snapshot; `test/provider-cli-update.test.ts` pins that a Codex or Claude update from Settings marks the conversations it stopped `updating`; `test/startup-status.dom.test.ts` pins the shared running-work line, Send's disabled state and tooltip, the 3 s counter (during an update too) and the 20 s delay message and Show output (never during an update), and duplicate welcome statuses retiring once a frame arrives while an old host feeds the line. `test/new-session-picker.dom.test.ts` and `test/desktop-worktree.dom.test.ts` pin the disabled project and Where controls, worktree progress and Cancel.
- After `npm run compile`, `node test/running-work.screens.mjs` captures startup and worktree progress in the real desktop renderer in light and dark themes. It asserts the line's inset, gap, icon, compact appearance and available actions. Set `RUNNING_WORK_SHOTS` to choose the capture directory. The relay's `e2e:screens` also checks the shared line at phone and desktop widths throughout startup, worktree creation, restore and reconnect.
- `test/composer-session-drafts.dom.test.ts` also drives the host's real replay order and pins that text typed into an empty composer during a load survives it, merged with a saved or parked draft, while text already in the box stays with the conversation being left.
- `test/run-progress-card.dom.test.ts` pins the workflow stepper (rings, folds, inert rings for steps with no group) and the agents grouped under their step, live phase dots and agent rows, collapsed completed reports with outcome/duration/dots, static completed clocks, and controls gated by lifecycle. `test/run-progress-lifecycle.dom.test.ts` covers unattended completion repair of every buffered frame from CLI state, including the real versioned state-file envelope. `test/workflow-replay.dom.test.ts` drives cold load and older-turn hydration through the host into the DOM, keeping one report at its original position.

### Muse and provider capabilities

`test/agy-auth.test.ts` checks that the desk sign-in has nothing to paste into, the `agy acp` argv for each profile with and without `--login`, and the message for a code Google refuses. `test/agy-host.test.ts` checks cloud capability advertisement and remote desk refusal, and signs a cloud machine in through the fake CLI's `--login`: the link on stdout, one code on stdin, token adoption without code echoes, a refused code, and the key-free server profile's folder. `test/provider-remote-setup.dom.test.ts` keeps older hosts' Google choices; `test/remote-device-login.dom.test.ts` checks the ordered paste instructions, inline rejection, restart, field clearing, exclusion from authored-text capture, browser storage and offline replay. The full phone-to-cloud Google sign-in still needs a live check.

`test/provider-enumerations.test.ts` checks all seven identities and provider advertisement across host, desktop validation and renderer capabilities while keeping `ACP_PROVIDERS` at its legacy three ids. `test/muse-backend.test.ts`, `test/muse-session.test.ts` and `test/muse-lifecycle.test.ts` cover the SDK-backed adapter, listing/resume, Windows launchers, teardown and effort changes; `test/muse-effort-request.test.ts` checks the host request path. Fake-MSP session tests cover immediate `ifBusy: "queue"` admission, matching-turn completion (including before the acknowledgement), queued withdrawal via `turn/unqueue`/`turn/unqueued`, exact-ID cancel after a lost reclaim race, and rejection of a second ACP prompt while one is pending. No adapter background-turn wait timer remains. The SDK schema guarantees default queue admission and authoritative disposition/turn ID; it guarantees reclaim prevents launch, but does not explicitly promise plain cancel works on queued turns. The adapter therefore withdraws first and uses exact-ID cancel on a rejected reclaim to cover the inferred launch race, never the delivery turn. `test/muse-provider.dom.test.ts` gates Muse on advertisement and hides unsupported actions. `test/muse-install.test.ts` and `test/muse-install.dom.test.ts` cover the desk-only installer message, capability gate, host confirmation, fixed commands, persistent missing state on sidebar/desktop/remote, and Re-check without consent. `test/muse-clear-history.test.ts` keeps its undeletable history; `test/muse-approvals.test.ts` and `test/command-session-grants.test.ts` preserve Muse-owned choices instead of adding host program grants. Under a confirmed Allow all, `test/muse-approvals.test.ts` and `test/muse-session.test.ts` have a subagent's or workflow child's approval answered with Muse's own once-allow (#221: Muse starts children in On request and does not pass Allow all down), and still ask for the parent's own approvals, a protected write, a judge escalation, an unknown subject kind, an approval with no once-allow, or any mode other than Allow all. Checked against the real Muse 1.4.14 CLI over ACP with a compound PowerShell command: before, a subagent's and a workflow child's command each prompted under Allow all, titled "powershell"; after, neither prompted and both ran; in Prompt unmatched the workflow child still asked, titled with the command. `test/muse-mode.test.ts` and `test/muse-mode.dom.test.ts` cover Agent / Auto accept with no mode command, the once-only Auto accept answer, remembered mode on a new session, and the `modes` field an older host omits. `test/device-login.test.ts`, `test/device-login-cloud-fixes.test.ts` and `test/muse-cli-version.test.ts` pin sign-in on desk/phone and installed-CLI version reporting. `test/cli-path-discovery.test.ts` and `test/cli-process.test.ts` cover Windows discovery and quoted shim invocation; the Muse session tests cover its separate SDK launch path. `test/provider-consent-host.test.ts` keeps an unconnected provider's binary unspawned and stores an empty `grok.providerConnections.v2` instead of importing the old flags. `test/provider-needs-login.test.ts` drives the model warm-up and history listing into account state. `test/muse-browser-login.test.ts` opens the desk browser for Muse only. `test/auth-renewal-resumes.test.ts` asserts that Connect marks the credential unproven before the first frame that says connected, once per terminal provider.

### Antigravity CLI over ACP

The `agy-*.test.ts` suites use fixture processes and throwaway profiles. The real adapter and ACP client exercise tool updates, permissions, cancellation, steering, modes, skill commands, and direct replay from either profile. Auth tests check explicit Google and Gemini API key authentication, unchanged settings during key authentication, the key in the child environment, and the browser handoff when OAuth requires interaction.

`test/agy-cli-lifecycle.test.ts` serves Google's manifest and builds from a fake release server into a temp folder (the Windows `.exe`, the Linux `.tar.gz`, a checksum mismatch), checks that the installer spawns no shell to fetch a script, and uses fake child processes for `agy install`, version verification, cancellation and update deadlines. `test/session-start-retry.test.ts` drives host startup against an in-process ACP stand-in, including shared CLI installation, visible failure, retry, upgrade ordering, reading the saved key for spawn, and reopening saved history after installation. `test/agy-host.test.ts` exercises the phone setup requests and cloud handoff. Renderer tests keep legacy install frames readable. `test/agy-storage-migration.test.ts` checks that cleanup preserves configured paths, Gemini history, unknown content and links. `test/agy-usage.test.ts` pins the print-mode argv, deadline, exit status and four quota rows.

`test/agy-fork.test.ts` checks the 64,000-character handoff, whole-turn selection, cuts and the stripping of editor context and attachments. It also feeds agy's measured command frames, live and reopened, through AFK's own shaping and checks each command's line, exit code, trimmed output and fence, and that a command never costs a turn the words alone would keep. `test/agy-host.test.ts` drives the real host and ACP client against a fake subprocess with disk-backed replay. It checks that live and replayed buttons cut at their displayed turns, a parked parent can fork, and the first send delivers the handoff after a host restart. It also checks that retries reconcile failures on either side of the CLI's save and that the desk, phone and diagnostics receive only the public conversation. `test/fork-in-new-chat.dom.test.ts` exercises the shared renderer with and without the fork capability. The [fork limits](research/antigravity-acp.md#conversation-forks) apply to the live checks.

The release smoke uses the existing Google sign-in and creates its project skill in a temporary workspace. Set `ACP_SMOKE_AGY_MODEL` and `ACP_SMOKE_AGY_EFFORT` to advertised values such as `gemini-3.8-flash` and `low`. Without a model override, prompts require an identifiable economy model. Agy may complete trusted-folder writes without asking, so the write-diff assertion runs independently of command approval. The `/compact` check verifies an `end_turn` without a failure signal and logs context usage before and after. Agy 1.5.19 sends no compaction confirmation over ACP.

The direct and desktop lanes use best-effort cleanup for their own conversations. Evidence includes wire frames, failure details, rendered text and screenshots. It omits CLI stderr, desktop host logs and JSON-RPC error data. Authenticate records contain only the method and outcome, with request IDs for correlation.

After compilation, `node scripts/agy-smoke.mjs` runs the unsigned handshake in a throwaway profile. With `GEMINI_API_KEY` set in that process's environment, `node scripts/agy-smoke.mjs --key` adds an authenticated turn, listing and reopen. `node scripts/agy-smoke.mjs --fork` also checks AFK's second-process handoff, hidden replay and the still-live parent. A real Google code exchange on a cloud machine remains a manual check. Unit tests stub the credential store.

### DeepSeek

The installer suite simulates a Windows file lock at the publish rename. It verifies recovery after the lock clears, cancellation during the wait, staging cleanup after a persistent failure, and preservation of an existing pin. The ACP integration suite verifies that a stack location containing `401` stays an ordinary prompt error and that dsh's missing-key message requests a credential.

DeepSeek runs only against a fake dsh subprocess in the unit suites; no suite spends a key. `test/deepseek-acp-integration.test.ts` drives the shipped client through the official ACP contract: catalog labels and release tags, `session/list` plus `session/resume` with no replay, Stop and a following prompt, one-shot permissions, a rejected key scoped to DeepSeek, skills refreshed through `commandsUpdate`, and `/goal` and skill rewrites at the transport boundary while the typed bubble and title keep what the person wrote. `test/deepseek-commands.test.ts` covers the filesystem skill catalog: ranked roots, duplicate ranks, folded YAML, the nearest git root and symlinked bundles. `test/deepseek-host.test.ts` covers the catalog warm-up on Connect and its single read per panel load, history that hides untitled unprompted harness sessions and keeps user-named sessions, the advertisement on desks and cloud machines, consent before any probe or key read, the environment key first, no key published to a remote, the harness lock after a turn, and the untouched-conversation replacement with its draft. `test/deepseek-managed-installer.test.ts` pins the locked dependency tree, the checksum-verified Node download, `npm ci` before publishing, and the configured root winning without PATH. `test/deepseek-provider.dom.test.ts` gates the renderer on advertisement, the harness row, install progress, the effort order, and Minimal's full-access notice. `test/deepseek-tools.dom.test.ts` covers dsh's generic tool rows: named labels, search queries, full `pwsh` commands in approvals, the subagent card and its launch receipt. Live behaviour was checked by hand against a dev key; see [research/deepseek-acp.md](research/deepseek-acp.md).

Mistral Vibe uses `test/fixtures/fake-vibe-acp.cjs` with sanitized 3.2.9 wire frames. `test/vibe-acp-integration.test.ts` exercises the ACP client and host queue against it, including model-specific thinking, approval modes reported by Vibe and correlated permission details, direct context usage, images, connectors, cancellation, folder history, silent replay, message-level fork/delete, rewind preview and restore, trust decisions, elicitation, helper receipts and account capacity projection. `test/vibe-provider.dom.test.ts` exercises the shared renderer, provider advertisement, delegated code card and Settings install/sign-in states. The fake ACP process also covers exact delegated start/complete metadata, status, cancellation, environment-key status and logout. `test/vibe-managed-installer.test.ts` uses a local HTTP server to verify the digest, interruption, cancellation, unsafe paths, retained versions and offline startup. `research/vibe-managed-probe.cjs` installs a local release archive and checks initialize and status in a temporary Vibe home. `npm run smoke:vibe -- <executable> <disposable folder>` runs the separate real CLI probe in `research/vibe-acp-probe.cjs`. An absent or signed-out binary skips clearly.

`test/deepseek-connectors.test.ts` opens synthetic stdio and local HTTP
servers, checks initial discovery, absolute commands and termination. The ACP
integration suite checks omissions, safe notices and the connector-free retry,
including an apparent authentication error from a connector. The real sidebar
fork journeys in `test/agy-host.test.ts` verify new, resumed, branch and
continuation sessions receive the checked list and cold notices follow replay.
Both compositions are covered. `test/image-attach.dom.test.ts` checks the
composer and linked photo-row gate, including an older host and a retained
image after a model switch. `test/image-delivery.test.ts` drives the real host
and ACP prompt admission on both surfaces. The fake ACP integration test
checks the original default and advertised vision-model prompt shape. An
out-of-gate keyless pinned-dsh probe uses the real Messages serializer with a
loopback stand-in to check image bytes and a connector tool round trip. A keyed
run remains necessary to confirm the service accepts the image.
`scripts/stage-mcp-remote.cjs` stages and loads the connector-check SDK from
the shipped runtime. `npm run check:vsix` checks its resolved modules, all
staged files and the two image negotiation resources against the actual packed
file list. The packaging policy test pins these paths for both hosts.

DeepSeek text forks are exercised in `test/agy-host.test.ts` through the real
sidebar, client and fake subprocess, including branch, later edit, first
prompt edit and whole-chat continuation. The new chat keeps its harness and
model, receives the bounded handoff on its first send, and uses no
`session/fork`, `session/load` or truncate request. The test reopens a handoff
chat, reconciles its pending text and forks it again. The same suite exercises
switching an unsent branch to Antigravity through ACP and checks that the
named branch advertises a conversation to the picker. `test/provider-continuation.test.ts`
checks the earlier turns reach Codex exactly once and that refused or failed
startup preserves an editor draft. `test/desktop-worktree.test.ts` checks New
Worktree Session opens a fresh composer from an unsent branch, and
`test/conversation-editor.test.ts` closes and reopens its parked draft by id.
`test/provider-config-host.test.ts` and `test/provider-needs-login.test.ts`
cover retaining the id on restart and retry before the handoff is sent.
The Antigravity suite also exercises its original fork behavior.
`test/fork-capability.test.ts` keeps native
fork negotiation and stale-point checks on other agents.
`test/fork-in-new-chat.dom.test.ts` drives desk and linked DeepSeek controls
with and without the host's advertised capability.

`test/deepseek-history.test.ts` uses small synthetic transcript fixtures
derived from the pinned harness's actual Default and Minimal JSONL logs
generated using a keyless mock model adapter. It checks concatenated Zstandard
frames, plaintext, prompts, replies, reasoning, shell and launch cards,
root-only identity and version checks, corrupted or missing input, torn tails,
image placeholders, private handoff removal and a hung decoder whose pipes
never close after termination. Node 20 tests use the bundled
Electron runtime in Node mode for the managed-Node decoding path when the
binary is available. The decoding assertions allow the slower test substitute
extra launch time and freeze the host clock during that decode. The separate
hung-child assertion exercises the actual 15-second deadline. `test/session-start-retry.test.ts` checks the real
host cold-reopen branch, missing-history notice and warm replacement without
duplicate transcript frames.

Stop and send coverage uses the real sidebar and ACP client with the fake dsh
subprocess, which rejects a second in-flight prompt and delays cancellation
settlement. It checks desk and remote selection, ordering across a later
append, attachments, duplicate and stale-turn requests, failed cancellation
writes and replies, and rejected replacement prompts that remain paused for
explicit editing (including credential refusals).
`test/deepseek-stop-and-send.dom.test.ts` exercises the shared renderer and
wire parser, missing host capability, Enter with Steer by default, individual
queue edits, and delivery status. `test/deepseek-tools.dom.test.ts` checks UUID
and name-style receipts, ordinary result text, normal turn settlement,
cancelled turns and later unrelated turns. These checks run in `npm test`.

### `test/mention.dom.test.ts` — "@" popover and waiting indicator

- Typing `@`/`@ch` posts `mentionQuery` per keystroke; a mid-word `@` (email) posts nothing
- Chat suggestions appear before matching files. The DOM test selects between
  duplicate titles by keyboard and checks the exact handle on Send and clean
  text in Copy, replay and Edit. `test/chat-mentions.test.ts` covers stale
  handles, legacy queue text and split replay. `test/helper-consent.test.ts`
  checks marker scope and errors. The shared Settings row is exercised in
  `test/settings-surface.dom.test.ts` on both mounts.
- `mentionResults` renders name + dimmed-dir rows and shows the popover; stale replies (query moved on / popover closed) are dropped; an empty list hides the popover but keeps the token querying
- ArrowDown + Enter picks the highlighted file (token rewritten, `addMentionFile` posted, popover hidden) without triggering send/queueSend; clicking a row picks too; Escape closes without touching the text
- `agentStart` shows the shared waiting indicator with provider copy (Grokking / Thinking), and the composer placeholder switches live between Ask Grok and Ask Codex; before any session it says Ask the agent…
- `test/composer-agent.dom.test.ts` pins the composer's agent before the host names one: the startup status's agent, then the agent the desk page was drawn with or the phone's last-named agent on that device, else Ask the agent…, never Ask Grok

### `test/grok-config.test.ts` — config.toml permission-mode reader (24 tests)

- `readUiPermissionMode` reads `permission_mode` from the `[ui]` table only (ignores other tables, the `[[marketplace.sources]]` array table, comments, CRLF)
- `isAlwaysApprovePermission` matches the hyphen/underscore spellings grok writes
- `configForcesAlwaysApprove` applies project-over-global precedence (#31)
- `shouldShowAlwaysApproveNotice` is true only for a global source that has not been shown; `ALWAYS_APPROVE_NOTICE_KEY` is the host-local one-shot key

### `test/terminal-manager.test.ts` — terminal handler

These actually spawn real shell children (the resolved POSIX `$SHELL` or `/bin/sh`, or real PowerShell on Windows) — fast enough to keep in the unit suite.

- Captures stdout from a quick command + exit code
- Captures stderr and nonzero exit (exact code on POSIX; non-zero under Windows PowerShell, which collapses native codes to 1)
- Honors `outputByteLimit` and sets the `truncated` flag
- Returns `exitStatus: null` while still running
- Injects env from ACP-style `[{name, value}]` pairs
- Honors `cwd`
- `waitForExit` resolves on repeated calls after exit
- Throws on unknown terminalId
- `kill` / `release` on missing id is a no-op
- `disposeAll` kills outstanding terminals
- **`resolveTerminalShell` (#46, #140)** — POSIX → `$SHELL` when it is an absolute path in the POSIX-grammar allowlist and a regular executable file (else `/bin/sh`, no PATH probe); Windows → `pwsh.exe`→`powershell.exe`→cmd.exe, in that order
- **`unwrapGrokBashLoginWrapper` / `posixSpawnArgv` (#140)** — peel grok's `/bin/bash -lc` wrapper; POSIX spawn is `[host, '-c', script]` (`shell: false`) so `$SHELL` cannot exec bash 3.2; skipped-on-Windows live test asserts `$0` is the host shell
- **Windows PowerShell host (#46, Windows-only, skipped on CI)** — real PowerShell pipeline (`… | Measure-Object`), a non-builtin cmdlet (`Get-Date`), `$PSVersionTable`, and a `Format-List` pipeline all run through `TerminalManager` (cmd.exe would fail these); the resolved host shell is never cmd.exe

### `test/cli-locator.test.ts` — CLI discovery + upgrade detection (9 tests)

- Configured path wins if it exists
- Returns `undefined` when configured path is missing
- Falls back to PATH lookup; `~/.grok/bin/grok` is also accepted when present
- Returns `undefined` when nothing is found
- **`extensionWasUpgraded`** — true on any version change (incl. a downgrade), false on a fresh install / unchanged version / empty stored version; gates the silent `grok update` the extension runs once when its own version changes

`test/cli-path-discovery.test.ts` covers Windows PATH/PATHEXT discovery without shell processes, including repeated missing-provider lookups on a Grok-only machine (#214), finding a CLI installed after a miss, and installer/bundled fallback locations. It also retains the POSIX shell fallback contract.

### `test/sessions.test.ts` — session listing & naming

- **`capAutoName` / `capSessionMetaAutoNames`** — storage ceiling for `autoName` (`AUTO_NAME_MAX_CHARS` 120): long prompts cut on a nearby word boundary, multi-line whitespace collapsed, already-short and exactly-at-limit names unchanged, empty/undefined → `""`. The map helper caps only `autoName`, leaves `customName` and already-short entries byte-identical, and is a no-op the second time.

- Lists sessions from grok's on-disk layout (`~/.grok/sessions/<urlencoded-cwd>/<id>/`) for the current cwd only
- A row's `cwd` is the project it is listed under, even when `summary.json` records another spelling of it (#224): the remote gate refuses a whole list over one row outside the project
- Resuming a conversation stored under an alias catalog leaf returns that leaf's spelling, not the candidate's: `session/load` finds it only under the cwd string the CLI keyed the leaf by
- Row naming precedence (#96): a manual `customName`, then grok's own title (`cliSessionTitle` — `session_summary`, else `generated_title`), then our first-message `autoName`, then `Untitled (<date>)`. A legacy primer-derived title is rejected in both its summarized and verbatim forms, while a real session that merely mentions a primer is kept
- Sorts by most-recently-updated; tolerates malformed/missing session files without throwing
- Delete removes the right entry and leaves others intact
- **`isEmptySession`** — the predicate the sweep deletes on (#97). Chat history is authoritative: zero real user queries means empty, whatever `num_messages` says, which covers both today's never-typed-into sessions and legacy primer-only ones. Renamed, pinned, worktree-bound and subagent sessions are refused, as is a history file that exists but cannot be read; a directory holding nothing but `summary.json` is the unloadable shape and does qualify
- **`historyIsIntelligible`** — the interlock beneath it: a history in a format we cannot parse is never called empty (one CLI schema change would otherwise make the sweep delete everything), while a truncated final line from a write in progress still leaves the real queries before it visible, and a zero-byte file falls through to the message count rather than to a parse failure

`test/grok-agent-host-history.test.ts` covers unified and mixed disk catalogs, Windows and POSIX folder matching, cold Projects, Recent and pins, the resume gate, malformed metadata, and deletion through a fake CLI. A held ACP reply and a gated CLI delete verify writer exit, transcript reset on desk and phone, and a stopped history row with one error when deletion fails and can be retried.

### `test/plan-mode-transition.test.ts` — Plan chrome follows the RPC outcome

Drives `GrokSidebar.setMode("plan")` against a stub client. A rejected `session/set_mode` must leave `planActive` down and keep the previous Auto-accept badge; a successful one must not raise the host chrome until the RPC returns. The same-chunk race — success reply plus a `terminal/create` in one stdout write — is pinned in `test/acp.test.ts` through the real readline dispatch, not by calling handlers directly. Auto accept → Plan plus a same-chunk `session/request_permission` is pinned here through that same readline path: grok must reject a mutating edit, and Codex/Claude must not auto-select their plan-review `allow_once`/`allow_always` (Codex `implement_plan`, Claude `acceptEdits`) because a stale `session.planActive` read would still see `autoApprove` and grant implementation. Codex must also not apply grok's write/terminal refusal (`usesClientPlanGate` stays false). The inverse click — a pending adapter plan-review card, then a flip to Auto accept — must not write `implement_plan` / `acceptEdits` / `default`, including when the mode-change RPC then fails; the card stays in `pendingPermissions` and a later `permissionAnswer` is still accepted. A sibling pending edit is still auto-approved (#64). A `switch_mode` card that arrives after Auto accept is already on is also left for a human.

### `test/plan-gate.test.ts` — plan-mode policy (69 tests)

The pure heart of client-side plan enforcement. No spawn, no fs — just the classification logic the **three** choke points call (`fs/write_text_file`, `terminal/create`, and — since 2.1.1 — `session/request_permission`, which previously auto-declined every `execute` on tool kind alone).

- **Write containment is allowlist-shaped, not denylist-shaped** — only the canonical grok-owned `~/.grok/sessions/<encoded-cwd>/<id>/plan.md` is permitted; every other write is refused, inside the workspace *or* outside it. The older rule blocked only paths inside the session cwd, which permitted writes into a sibling repository
- **Read-only command allowlist** — `isReadOnlyCommand` passes only when *every* segment is on the read-only head list, with argument-aware rules where the head alone doesn't decide (`git`/`npm` subcommands, `find -delete`/`-exec`, `sed -i`, `sips -g` versus its transforming forms)
- **Commands are tokenized the way a shell would** before classification — quotes removed, escapes normalized, dialect-aware (POSIX / PowerShell / cmd). This is what stops `find . -de\lete` reading as safe while executing `-delete`, and it is why properly quoted arguments (`grep -rn "TODO" src`) are *allowed*: a quoted token is inert, so refusing it was over-blocking rather than caution
- **Metacharacter rejection, by meaning rather than by character** — redirection is judged by its target, so provable null sinks and stream merges (`2>$null`, `2>/dev/null`, `2>&1`) pass while anything naming a path is refused; parentheses, substitution, globbing that could yield an option, and cmd `%VAR%`/`!VAR!` expansion are refused
- **One narrow control-flow grammar** — `if (Test-Path … | $? | $LASTEXITCODE) { … } else { … }` with both branches recursively classified. Script-block braces stay unsafe by default; nested control flow, computed conditions and calculated properties (`@{e={ … }}`) remain refused
- **Regression corpus** — each bypass found during the 2.1.1 review rounds is pinned: a mutating command riding along with a plan write, `$()` inside a quoted payload, a bare-paren subexpression behind an allowlisted head, and escaped dangerous options

### `test/session-start-decision.test.ts` / `test/send-start-race.test.ts` — send vs startSession

`test/desktop-launch-send.dom.test.ts` runs the desktop HTML's inline handler before loading the renderer. It checks early Enter, masked draft saves, pane close, promotion and rebinding, switching away from New before it has an id, picker changes and later typing through worktree startup. `test/conversation-editor.test.ts` switches A → B and A → B → A before the first pane binding and checks a delayed inline append. `test/desktop-worktree.test.ts` checks the launch selection on both sides of checkout creation. `test/reopen-last-conversation.test.ts` checks the desktop launch reply. `test/send-start-race.test.ts` changes the destination during admission. `test/adapter-history-catalog.test.ts` checks that Recent can borrow the starting Codex chat without disposing it.

A concurrent `startSession` used to swallow a send: `handleSend` echoed `userMessage`, then `gen !== session.gen` returned with no turn-failed signal. `decideSessionStart` is the pure gate (`ensure` refuses a live turn and reuses a matching ready client). The sidebar tests drive real `handleSend` / `startSession`: an opportunistic start during a turn leaves `gen` and the client untouched; a replacing start after the echo emits `INTERRUPTED_SEND_TEXT` as `error` with `code: "interrupted-send"` (not `agentError`); a send behind a paused start issues exactly one prompt after startup settles.

### `test/queued-send-commit.test.ts` — queued-send claim lifecycle (4 tests)

The queue is released at `handleSend`'s synchronous commit point, not before it. Covers: a send that bails before committing keeps the text, a send that commits releases it and cannot be re-flushed at turn end, and text appended during the attempt survives.

### `test/optimistic-send-desk.dom.test.ts` / `test/send-start-failure.test.ts` — the desk's send shows at once (7 + 2 tests)

The desk paints a send that carries text the moment Send is pressed, as a remote does. The host's `userMessage` echo replaces it without a duplicate, a `queuedSends` snapshot holding its text turns it into the queued block, and a `restoreComposer` with the same text that is not a draft removes it, takes the waiting indicator down and returns the text once; a draft restore or a restore with different text leaves it. A send of attachments alone paints no placeholder, even after the host clears busy, because the host has no text to hand back if the agent does not start. On the host, a send whose agent does not start (`ensureClient` returns nothing) calls the hand-back once, for Grok and Claude, and echoes no `userMessage`.

### `test/history-prepend-boundary.dom.test.ts` — a page of earlier history keeps what it loaded (4 tests)

A reopened conversation renders its last 30 prompts (#238), so pages of earlier history load in ordinary conversations, on scroll-up and after a rewind. The reply that ends a page draws even when the history marks no turn end, as a Claude load does; a workflow that ran inside the page ends in the state a full replay gives it; a plan and a question answered inside the page arrive answered; and a rewind past every prompt on screen loads the prompts it kept.

### `test/pending-permission.test.ts` — permission option lifecycle (4 tests)

Plan mode hides persistent-grant options on `execute` cards, and the host validates an answer against the options it actually rendered — so a remote client cannot answer with an option id it was never offered. Covers restoring the full set once plan mode exits.

### `test/persisted-state.test.ts` — durable client state

`PersistedState` keeps session names, project and model pins, archives and the install id in `~/.grok/client-state/*.json` instead of VS Code `globalState`, so another client on the same machine reads the same state. Covered: keys it does not own delegate straight to `globalState`; the first-run migration seeds each file from `globalState` **and preserves the existing install id** (a fresh one would read as a new machine at the relay and mint a second device row against the one-device cap); disk beats a stale shadow, and a disk value hydrates the shadow so downgrade still finds it; a synchronous read refreshes when another client changed the file; a write **rebases on the current disk snapshot** — another client's entries survive, and *the writer's own deletions still delete* rather than being resurrected; the install id is created atomically, so of two racing instances one wins and the other adopts it; write-then-rename; corrupt JSON and wrong-shaped JSON (`null`, arrays, unrelated objects) both fall back to the shadow rather than crashing activation on `Object.values`; an unwritable directory degrades to `globalState`; writes stay ordered. A pending background write preserves a newer title in memory and in the shadow copy.

Load-time `autoName` sweep: a fat prompt is capped on the first read (never empty, never gated on the write), a short name stays byte-identical, `customName` is never touched, the file is written only when something changed, a second load is a no-op, and an entry another client added between load and that write survives the rebase.

Injected `StateFs` mirrors node's real `writeFileSync(file, data, options)` signature deliberately: an earlier double read the exclusive-create flag off a fourth positional argument, which node **silently ignores**, so the atomic create was inert in production while the suite stayed green.

### `test/auto-name-write.test.ts` — autoName write sites

The two live `autoName` writers (`sessionTitle` and adapter history refresh) plus `updateSessionMeta` (the setter they share) all persist `capAutoName`'s result, so a later third path through the setter cannot store a raw prompt.

### Composer model pins

`test/model-pins.test.ts` covers record parsing, timestamp ties, clock rollback and re-pinning order. `test/model-pins-host.test.ts` exercises the initial burst, remote join snapshot, device-wide broadcast and catalog admission. `test/model-picker-pages.dom.test.ts` drives both containers, their pages, focus, locks and dismissal. `test/model-picker.dom.test.ts` drives grouped and continued pickers, optimistic toggles and host echoes, focus and scroll retention, reopening, older hosts, signed-out models and locked or placeholder rows. `test/picker-pin-live.dom.test.ts` checks both copies of the active model on each surface through pin, unpin, host correction and external updates. The protocol, remote-frame and remote-policy suites cover input validation and device-wide delivery.

`test/queue-controls.dom.test.ts` checks touch, keyboard, streaming reflow, independent drafts and session-scoped Undo. It drops the Stop reply, checks text and photo on reconnect, and exercises one-step Edit including a stale snapshot. It also inspects the image blocks passed to the next prompt.

Outside the automated suite, verify a Codex restart in an isolated profile with project discovery, account usage and history reads restricted to test data. Send a one-word request on Luna Low, close the process, reopen the chat, check the model button, send again and check both `turn_context` records in that test chat’s rollout.

`test/session-start-retry.test.ts` uses a fake client to exercise startup, Stop, exit, switching and retry. Codex cases cover a rejected or ignored saved pick, draft return on that launch, a second open, an unsent continuation with or without a replacement ID, an effort-only pick after a completed turn, and a pending effort after a different chat changes the same model’s default. The suite also covers the desk and a bound remote client, including conversation-scoped failures and a paused queue that sends in the current mode.

A real ACP client with scripted replies receives Sol X-high on load despite a Luna Low `turn_context`. The test checks both config writes, precedence over a later settings event, a newer pick and recovery when the model disappears. `test/codex-turn.test.ts` checks bounded reads, split records and missing or unreadable history. `test/effort-queue.test.ts` checks cancelled turns and failed metadata writes. `test/fork-capability.test.ts` checks that a new fork inherits an unsent choice or the source’s active settings.

`test/remote-queue-delivery.test.ts` checks that accepted entries and photos can send after disconnect, with session, checkout and mode guards, and that a stopped or waiting queue returns once after a restart, on a cloud machine to the linked page. `test/remote-queue-draft.dom.test.ts` covers unconfirmed drafts and submission receipts received during replay. `test/shared-steer-setting.dom.test.ts` checks the shared default, a saved off choice and older hosts.

`test/effort-next.dom.test.ts`, `test/effort-queue.test.ts` and `test/effort-phone.test.ts` drive the shared picker and host using controlled ACP responses for all six adapters. They check preference scope, an unresolved first prompt, rapid choices, delayed saves, stale targets, refusal and the effective level at manual and automatic prompts, including duplicated phone dispatches and echoes.

`test/sidebar-session-replay.test.ts` checks that desk and linked views get the active provider and steering state on replay. It checks that protected tool payloads stay out of live and replayed transcripts for Claude and Grok, and that ordinary tool rows retain their payloads. `test/turn-file-diff-host.test.ts` covers refusal of protected native turn diffs. `test/remote-file-drafts.dom.test.ts` checks the upgrade notice and zero read requests for a protected path on an older host. `test/restore-scroll-atomic.dom.test.ts` checks that a confirmed transcript, busy state and scroll position appear together, including during touch scrolling.

### Continuing a chat with another agent

`test/provider-continuation.test.ts` builds the handoff from each agent's own session record (Grok's compacted history without ciphertext, Claude's last compact boundary, Codex's response items) and from rendered text where no record is readable, shortens oversized turns, numbers the new chat after the source, links both chats, refuses a switch while a turn runs, a replay is in progress or a permission waits, refuses a send into a chat that continued in another and hands the text back, and spends the handoff only once the new agent shows work (a Stop before that, or a prompt that never reached the CLI, keeps it for the next send). It also moves typed text to the new chat as it stands when the tab moves on, and strips the handoff from replayed user turns. `test/desktop/provider-continuation-flow.test.ts` continues a Grok chat in Codex in the real desktop app and follows the links both ways. `test/model-picker.dom.test.ts` and `test/composer-chip.dom.test.ts` cover the picker's other-agent rows (shown to a phone only when the host advertises them), the footer naming the new chat's agent while it starts, Send held until the continuation binds, and links at the transcript edges, on the desk and on a phone. `test/composer-agent.dom.test.ts` keeps a continued chat to read: its composer gives way to a card that opens the new chat, and returns for a chat that did not continue and for a new chat.

`test/native-auto-mode.dom.test.ts`, `test/muse-mode.dom.test.ts` and `test/session-start-retry.test.ts` pin the Bypass permissions name beside Claude's and Antigravity's own Auto (Auto accept elsewhere), a distinct icon for every mode in a menu, and the start modes: Antigravity keeps its remembered mode where offered. With no available saved choice, it starts in Auto where offered on either sign-in method and in Default (Agent mode) otherwise. `test/mode-prefs.test.ts` covers the default matrix, and `test/session-start-retry.test.ts` checks that the effective mode reaches a new chat without changing remembered choices. The Muse start and adapter tests check Auto-review on Windows and cloud, its cohort fallback when the profile is unavailable, the macOS and Linux desktop defaults, and preservation of a resumed chat's mode. `test/settings-surface.dom.test.ts` checks the host-reported defaults in Providers on desk and linked surfaces, including frames from older hosts.

### `test/webview-helpers.test.ts` — pure webview helpers

Includes the shipped subagent classifier `isSubagentToolCall` / `subagentLabel`, including the guard that `get_command_or_subagent_output` is an output poller rather than a new delegation. Lifecycle and child-stream replay are covered by `test/subagent-replay.dom.test.ts` and `test/subagent-mux.dom.test.ts`; see `research/subagents.md`.


Shared between the shipped webview and the tests (`media/webview-helpers.js`).

- File-ref detection: recognizes `@path` mentions and bare path-looking tokens, ignores prose
- Relative-time formatting: "just now" / "Nm" / "Nh" / "Nd" buckets, singular/plural, far-future and far-past edges

### `test/plan-card.dom.test.ts` — plan card in a real DOM (12 tests)

happy-dom test (see [Webview DOM tests](#webview-dom-tests) below). Drives the shipped `media/chat.js`, dispatches the messages `sidebar.ts` posts, clicks the rendered buttons, asserts on the `postMessage` payload that goes back to the host.

- Renders the card with plan body, feedback textarea, and three buttons: **Approve & implement** / **Reject** / **Cancel**
- All three verdicts carry the trimmed `comment` when the textarea has text, and **omit** the `comment` key when it's empty: "Reject" → `verdict:"rejected"`, "Approve & implement" → `verdict:"approved"`, "Cancel" → `verdict:"abandoned"`
- A click collapses the card immediately into its verdict and optional plan-file link; the action controls and textarea are removed, preventing double-submit
- The plan body's plan-link opens the plan snapshot **without** resolving the approval card (live and restored-plan variants)
- `planNotice` / `planBlocked` (command + write variants) render a `.plan-notice` with the right text
- Read-only plan-history card renders with the persisted verdict label

### `test/acp.test.ts` — ACP client helpers

- **Request timer lifecycle** — a resolved `request()` clears its timeout (no leaked timer).
- **Plan gate same-chunk raise** — a successful `session/set_mode` reply and a mutating `terminal/create` in one stdout write must block the command. The gate is committed in the response hook so readline cannot dispatch the request before `planActive` is up.
- **Advertised `clientCapabilities` (#79)** — `acpClientCapabilities(provider, grokVersion, versionVerified)` withholds `readTextFile` only for a live-verified grok >= 1.0.4 (no upper cap). A live 1.0.3, a cache/unverified 1.x banner, grok 0.2.117, Codex, and an unknown version keep the delegated handshake. The fake-CLI integration lifecycle test asserts the 1.0.4 wire payload; a second case asserts 0.2.117 still advertises `readTextFile`.
- **Spawn argv** — `buildGrokAgentArgs()` returns `["agent", "stdio"]` with no effort, and `["agent", "--reasoning-effort", <value>, "stdio"]` (flag before the subcommand) for a valid effort.

### `test/grok-hooks.test.ts` / `test/display-features.dom.test.ts` — hook activity and thinking collapse

Hook start/result routing across live and replay rails, delayed batches, child isolation, ignored failures versus blocked outcomes, cancellation/disposal, provider isolation and replay deduplication. DOM checks cover the running row, visible escaped diagnostics, SubagentStop child rows, and the thinking footer's collapse, focus and keyboard behavior on live/rebuilt traces.

### `test/acp-integration.test.ts` — ACP wire layer + plan-mode gate (17 tests)

Spawns the fake `grok agent stdio` from `test/fixtures/fake-grok-acp.cjs` (a ~190-line ACP server encoding only what the protocol requires, not grok version quirks), and drives `src/acp.ts` AcpClient against it over real JSON-RPC stdio. Cross-platform: `.cmd` wrapper on Windows, `.sh` wrapper elsewhere; subprocess startup adds ~50–100ms per test (same order as terminal-manager).

- **Lifecycle** — spawn → initialize → session/new succeeds; a basic prompt round-trips with `_meta.totalTokens`.
- **Startup effort forwarding** — with a valid `effort` configured, the fake CLI (which exits 2 on any unexpected argv) accepts `agent --reasoning-effort <value> stdio` and the session starts, proving the forwarded arg shape.
- **Plan-snoop** — grok's plan.md write (outside the workspace) is allowed AND emits `planFileContent` with the snooped text; the host's `exitPlanRequest` event fires with that content; the file actually lands on disk.
- **Workspace-write gate** — with `planActive=true`, `fs/write_text_file` for a path inside the workspace is refused with PLAN_BLOCKED, emits `mutationBlocked`, no file lands.
- **Workspace-write gate (off)** — with `planActive=false`, the same write succeeds end-to-end.
- **Terminal-create gate (mutating)** — with `planActive=true`, `terminal/create` for `rm -rf` is refused; the host's terminal handler is never called.
- **Terminal-create gate (read-only)** — with `planActive=true`, `terminal/create` for `ls -la` is allowed and reaches the terminal handler.

### `test/plan-restore.test.ts` — plan persist + restore decision (15 tests)

Pure helpers extracted into [src/plan-restore.ts](src/plan-restore.ts) specifically for unit testing: no `vscode`, no fs, no ACP client to mock.

- **`appendPlanEntry`** — chronological append; creates a new list from `undefined`; doesn't mutate input; preserves plan text verbatim (regression: `lastPlanText` was being wiped before persist, so saved entries showed `"(empty plan)"`); tolerates legacy entries with no `afterUserMessage`
- **`decideRestoreState`** — given the saved log, returns whether to raise the gate and what mode to set on the CLI. Last verdict `rejected` → restore Plan mode; `approved`/`abandoned` → Agent mode; no log / undefined → Agent mode (legacy session, safe default)
- **End-to-end scenarios** — user rejects then closes VS Code → restore in Plan mode; rejects then approves → Agent mode; rejects then cancels → Agent mode (the regression where Cancel kept restoring into Plan mode); legacy session → Agent mode with no surprise gate

### `test/plan-history-restore.dom.test.ts` — plan-history restore rendering (19 tests)

happy-dom test driving the shipped webview through a `planHistoryQueue` + `session/load` replay sequence. This is the visual side of the state machine — what actually renders, in what order, after the host sends saved plans plus a stream of replayed messages.

- Empty queue → no plan-history cards
- Positioned plan (`afterUserMessage: N`) → interleaved at the right user-message boundary, not dumped at the bottom
- Plan positioned after the last replayed user message → flushed at end of replay
- Legacy plans without `afterUserMessage` → always flushed at end (back-compat with sessions saved before per-plan persistence)
- Multiple plans at distinct positions → each lands at its boundary
- Multiple plans at the *same* position → drain together before the next user message
- Live user message after restore → still drains queued plans inline (no replay required)
- Fresh session edge case (queue arrives without `historyReplay` toggle) → drained on the first live message
- `clearMessages` → queue + counter reset
- All three acknowledged verdicts → produce matching status labels on the resolved card
- `agentReset` removes the in-flight agent bubble
- Subsequent `messageChunk` after `agentReset` creates a fresh bubble (the false-approval text doesn't leak through)

### `test/webview-ui.dom.test.ts` — webview regressions in a real DOM (170 tests)

happy-dom test locking in the native-Windows regressions this build fixed (plus later busy/version/dedup behavior), so they can't silently come back:

- **History popover** — opens on the history button (and requests the session list), toggles closed on re-click, closes on an outside click but stays open on a click inside it
- **Session rows** — whole row resumes (clicking the meta area, not just the label, posts `resumeSession`); the delete and rename action buttons `stopPropagation` so they don't *also* resume
- **Mode picker** — offers Agent / Plan / Auto accept, a page of the model picker, posts `setMode` with the chosen id and stays open (Muse's Auto-review closes it to restart); disabled only during the startup window (`busyLocked`) but **stays live during a running turn** so Auto accept can be picked mid-run (#64). Descriptions name the active provider. Muse's menu is Agent and Auto accept when `modeChanged.modes` says so, and the button stays hidden when an older host omits `modes` (`test/muse-mode.dom.test.ts`)
- **Sound notifications (#59)** — the Settings switch reflects the setting and posts `setSoundNotifications` on toggle
- **Sound when input is needed (#228)** — `input-needed-sound.dom.test.ts` covers live and background waiting transitions, focus/visibility, independent switches, burst deduplication, silent snapshot/replay/reconnect state, and AudioContext suspension. `input-needed-sound.test.ts` checks the separate Settings tab setter, config rebroadcast, and desktop validation; settings-surface and remote-policy tests pin surface parity and host-local disposition.
- **Settings surface** — shared overlay renders every category, search filters across pages, the Coding thinking switch posts `setShowThinking`, and host-local rows stay hidden on remote. `test/app-purpose.dom.test.ts` checks that Knowledge work hides the thinking switch and traces.
- **Claude live context**. The compact-context-reload suite checks a 50,521 to 170,442 first turn against a 2,361,309-token bill, a mid-turn snapshot, a missing stream, post-compact growth and cold reopen. The webview UI suite checks 1M until the host reports another size.
- **Context window before the first reply**. `model-context-windows.test.ts` covers the per-agent defaults, a remembered window over the default, an advertised window over both, the size cap and Antigravity's ignored zero count. `tool-row-failure-fetch.dom.test.ts` checks that a new chat takes its own model's window, and the web-row labels for Claude's web search and Codex's page actions. `session-ui-snapshot.test.ts` pins Antigravity's command list, with its marked `/compact`, in the live snapshot.
- **Daily model lists**. `model-refresh.test.ts` covers the day's age rule, the attempt stamp and what counts as a changed list. `model-refresh-host.test.ts` runs the host against a fake agent for all six providers: one at a time, no read without consent, a failure that keeps the list and the sign-in, Grok's and Antigravity's blank sessions removed and nothing else, Muse read from `initialize`, pickers repainted only on a change, the version check, Settings' Refresh, and the timer.
- **Compaction ceiling**. `auto-compact.test.ts` checks all presets through backend launch specs and exercises the standalone Settings setter and host broadcast. The settings and meter DOM suites use the real renderer with host fixtures, including an old host's percent-only context frame. The remote-policy test covers access and scope. The [operator probe](research/auto-compact-probe.cjs) runs outside the unit suite: it looks for live compaction reports from Grok, Claude, Codex and Muse, and for DeepSeek it checks the composed configuration of both harnesses.
- **Reasoning trace** — with thinking traces enabled in Coding, a thought chunk renders a collapsed thinking block whose header click toggles the body open/closed (chevron ▶/▼)
- **Composer chip** — the busy lock at startup holds both selections. During a reply supported effort levels apply to the next turn. Model switching and Reset stay locked. The chip and Manage providers remain reachable. `composer-chip.dom.test.ts` covers effort words shared with the picker, keyboard navigation, preview and commit, signed-out recovery, reconciliation and both context purposes. In the opt-in narrow layout it covers immediate mode changes, startup and provider restrictions, whole-word effort hiding and restoration, and ordinary picker structure on other surfaces. `composer-collapse-ladder.test.ts` checks that the context figure outlives the model text in the mouse layout. `compact-composer.dom.test.ts` drives activation, dismissal, restored and refused drafts, attachments, menus, voice, the single header context ring and its rounded numeric label, the direct Plan and risky-mode label, and a pressed Stop through a turn transition. The browser client's screens gate measures the resting row, two-row open composer, filled single-line model pill with muted effort, neutral touch border, foreground percentage inside the header ring, title room, 44 px targets and anchored mic and Stop at 320, 360, 390 and 412 px. It checks whole-word effort hiding and restoration by resizing, long model names, maximum chat zoom, the pressed pill through a live effort update, keyboard focus at the breakpoint and the ordinary wide chip separator. The touch journey exercises the pill's padding, the sheet's pages and Back dismissal, immediate mode changes, model and effort commit, Compact and the existing submission, attachment and dictation controls. See [composer-chip.md](research/composer-chip.md).
- **Composer visual states** — `composer-visual-states.dom.test.ts` drives the real renderer through empty Send, text, attachments alone, Queue and Stop, keeping the idle empty button enabled. It tests neutral programmatic focus and interaction-driven focus. The screens gates measure the painted round Send and touch bar targets, and the browser client's screens gate verifies the focus border and quiet, accent and Stop colors in both themes.
- **Effort per model** — `effort-per-model.test.ts` checks the per-model store with the provider fallback, Opus High then Sonnet Low then Opus running at High, a new chat starting at its model's own level, Grok carrying the level inside `set_model`, no extra call when the level is already live or not offered, and a routine's model switch writing no project default or effort memory.
- **Claude plan limits** — `subscription-usage.test.ts` reads every window from a measured `get_usage` reply and merges it with the per-reply window by period; `subscription-usage.dom.test.ts` checks the popover rows.
- **Remote provider parity** — legacy history rows retain their agent and any available state. The minimal frame groups the empty-session picker Grok-first, permits an empty cross-provider pick, scopes a non-empty Codex picker to Codex, withholds host-local account actions on the phone while device-login suites cover headless sign-in for all four providers
- **User-message dedup** — a `user_message_chunk` echoed live (grok ≥0.2.33) never doubles the optimistic bubble; only a `session/load` replay drives user bubbles
- **Welcome version lifecycle** — flips to "Connected · v<version>" only when session start finishes, not at the bare ACP handshake; later busy toggles don't overwrite it
- **Settings → About / Providers** — host-reported CLI versions include Muse; Grok, Codex and Claude have CLI update actions while Muse does not. `test/settings-surface.dom.test.ts`, `test/provider-cli-update.test.ts` and `test/muse-cli-version.test.ts` pin those surfaces and probes

### Conversation editor tabs

- `test/conversation-editor.test.ts` drives the local Projects and editor
  message handlers for binding, send isolation, focus, reveal, renames,
  closing a running conversation, draft recovery, and shared display settings.
  It covers a side gesture from a focused tab followed by the new tab becoming
  ready mid-load, then sending after the transcript appears. It also checks
  project creation, file routing, the active-file chip, idle cleanup, phone
  delete protection, and handoff session ownership.
- The same suite checks all three plain-click destinations, live setting
  changes, and the rail target snapshot after replacing or closing tabs. It
  covers unseen results and errors on covered tabs, clearing on visibility
  without focus, and idle protection for a covered tab.
- The restore tests pass the first host's serialized panel state to a second
  host with the same workspace storage. They check reuse of the native panel,
  saved and never-sent chats, exact draft text and restored chips, lazy startup,
  and visible failures with a recoverable draft. They also reopen a draft
  parked by navigation or close. The composer DOM suite checks that the panel
  saves the host key and keeps draft text when sending is blocked.
- The separate Projects rail DOM tests cover the conversation and project
  menus, mouse gestures, destination selection, open markers, unread state
  coexistence, and the capability check for older hosts. The
  composer, handoff, and star-card DOM tests exercise the shared chat script.
- The VS Code integration suite opens two fake-provider conversations into
  separate native editor groups, checks their replay and live sessions, and
  verifies reveal and file and diff placement while both chats remain visible.
- `test/desk-alerts.test.ts` checks visible splits, covered tabs, and unfocused
  windows. Its linked cases cover the cloud host, overlapping and answered
  requests, deferred completion, Stop, visible pages, reference persistence and
  removal. `test/remote-uplink.test.ts` verifies that the relay must offer alerts
  and that target resolution stays encrypted and project-scoped.
  `test/composer-session-drafts.dom.test.ts` checks that a parked draft and
  its attachments reach only their named chat during a linked restore.
  `test/question-card.dom.test.ts` checks that unfinished answers survive
  replay for the same conversation and question request.
  `test/conversation-editor.test.ts` checks that alert Open reveals and
  focuses the existing tab, and that only one local surface can play a turn
  tone. `test/sound-notifications.dom.test.ts` exercises those tones and silent
  replays through the shared renderer. `test/input-needed-sound.dom.test.ts`
  covers input-needed routing to one local surface while both receive the state.
- The composer draft tests cover accepted and refused navigation, typing during
  a load, and provider identity changes. The host tests check that a rail open
  keeps a tab with a never-sent draft. Conversation editor and rewind tests check
  the sidebar draft handoff, worktree confirmation targeting, and restoring the
  prompt in the asking tab. Provider sign-out and CLI update tests exercise
  closing and retaining tabs through process teardown.

### `test/projects-rail.dom.test.ts` — the browser's projects rail

The rail is the relay page's surface: `#projects-rail` lives in that page, never in the
extension's `getHtml()`, so the harness adds the mount the way the browser does — and the
absence of that element is exactly what keeps VS Code free of it. First assertion in the
file: with the element present but `IS_REMOTE` false, nothing renders and nothing is
posted.

- **Degrade before feature** — a host that never answers `listRepoSessions` still gets a
  usable rail (the selected repo reads the ordinary `sessions` frame), is probed **once**
  rather than once per project, and is never offered controls it would drop: cross-project
  *Clear all history* and *Archive project* are both withheld until the host proves itself
- A phone shows the Projects tree and New session until the host supplies `recentSessions`, even with Recent saved. An empty frame enables the switch.
- Chat rail search covers focus and dismissal, the Projects tree, old-host
  local filtering, debounce, and stale replies in `projects-rail.dom.test.ts`.
  This suite and `vscode-projects-rail.dom.test.ts` also check newest-first Recent,
  a single Pinned group, matching search results, each agent's glyph (Grok when a
  session names none, a neutral mark for one this client does not know), one-line
  project rows and in-place status updates against a fresh row. `webview-ui.dom.test.ts` covers the same session identity in History.

- `test/projects-rail.dom.test.ts` exercises touch menu ordering, current project values, redraw-safe anchors, counted History and project choice pages, and the header rename field's Save, Cancel, Enter, Escape and blur. `test/new-session-picker.dom.test.ts` covers one-tap project switches on phones, recent and unavailable projects, search and Back, capability-gated Where choices, duplicate taps and refusals. It checks that draft text follows the switch and attachments stay behind. `scripts/desk-screens-check.mjs` and `scripts/hc-colour-screens.mjs` capture the compact mouse session and project menus, including current values. The linked browser checks measure the anchored card's viewport bounds and row dimensions at narrow widths and maximum zoom, and exercise the real browser Back entries.
  `recent-strict.test.ts` checks matches past 50, current names and project
  labels, scope revocation, and lazy automation reads. `remote-frames.test.ts`
  and `remote-policy.test.ts` exercise the request and remote row boundary.
- **Ordering is by the newest conversation**, not the catalog's `updatedAt` — that is the
  session directory's mtime, which *clearing a project touches*, so the emptied project
  used to jump to the top. Ties break on the name for the same reason
- **Archiving is derived, never stored as a section** — one timestamped choice per project
  plus a 30-day rule, both read against that project's newest conversation. Covered: a
  choice overridden the moment the project is worked in again, an explicit un-archive
  surviving the age rule, the floor that keeps the three newest projects visible, the
  project you are reading never being filed away, and the age rule refusing to run at all
  on a host that cannot supply real activity. Desktop and remote DOM tests exercise
  archive/restore from the same catalog and conversation actions inside the age-derived
  Archive group; hosts without archive fields retain the earlier rail.
- **Archive leaves projects reachable** — `project-archive.test.ts` sends archive and
  unarchive through remote ingress without a bound session, then checks catalog delivery,
  previews, pins, and transcript delivery for Grok, Codex, and Claude. Shared worktrees
  remain authorized with both owning projects archived. Desktop fallback rows advertise
  archive support, routines retain archived projects/runs, and cloud omits Hide.
- **The project holding the live conversation stays open** — its twisty is disabled, and a
  project folded *before* the conversation moved there springs open — including when that
  conversation lives in a worktree, whose cwd is not a catalog row
- **Disclosure and identity are two controls** — the chevron leads the row and changes with
  the fold; the project's MARK follows it and never does. The tests assert exactly that,
  because it is what makes a rocket or a flask usable where an open/closed folder pair was
  not. `test/repo-icons.test.ts` holds the generated catalogue to its allowlist: the ids
  `media/repo-icons.js` draws and the ids `src/repo-icon-ids.ts` lets the host store are one
  list, written by one script, or a picker offers marks `setRepoIcon` silently drops
- **One mark, everywhere the project is named** — `file-panel.dom.test.ts` pins the panel
  title to the project's mark and hue, and to its OWN folder for a scope that is not a
  project (the provider-config mount) or a host that published no mark at all. The desktop's
  docked tree reaches it over a `window` bridge, so `npm run e2e:screens` compares the two
  drawn paths in the real app rather than trusting the wiring
- **A mark with no size is still the right mark** — which is why comparing drawn paths was
  not enough on its own. `marks.svg()` emits a viewBox-only `<svg>` and every host sizes it
  in CSS, so `test/repo-icons.test.ts` holds each host to having that rule, and both rails
  to the nested indent and the chevron's fixed box. The two rails are separate stylesheets
  implementing one design, and the chip and the switcher row are `display: inline-flex`,
  where an unsized svg resolves a 0 flex-basis and the mark VANISHES instead of overflowing
  — invisible to a path comparison, and to a screenshot of a surface where the host is
  hidden. Measured before the rules existed: chip 0x0, switcher row 0x0, rail 14x14
- **Search** reaches into Archived and forces it open, rather than answering "No matches"
  while the project sits collapsed below
- **Global row identity** — duplicate source rows with one session id render once across
  Pinned/Recent/project groups, while two different ids both named `GPT` select and
  highlight independently. The real-Electron provider journey repeats this through
  Codex create/send/list/rename/re-list using adapter cwd casing drift.
- **Projects are chosen and history has a horizon** —
  `projects-chosen.test.ts` / `projects-chosen.dom.test.ts` (the one-time pass, the
  "Add … to Projects?" strip, Rebuild), `recent-strict.test.ts` (terminal history,
  authorized folders, shared caches, automation markers and new adapter titles on both rails),
  `history-horizon.test.ts` (30 days, cut before anything is read),
  `adapter-history-catalog.test.ts` (one listing per provider, no rebuild for identical results,
  first empty results and the lifetime of Recent-only processes)
  and `session-open-click-wins.test.ts` (a click waits behind another view's load
  instead of being refused).
- **Desktop recent project import** uses `project-import.test.ts` for provider
  markers, file activity, folder eligibility, worktree grouping and ranking.
  `project-import-offer.test.ts` covers the deferred scan, cached review,
  the rail's provider filter, updates on connect and disconnect, add and
  dismiss decisions, freeze release on cancel, recovery of skipped projects,
  root verification, remote message policy and registration without starting
  a chat from a linked device. `remote-uplink.test.ts` covers the snapshot and
  live delivery to eligible linked clients.
  `project-import.dom.test.ts` covers first-chat setup priority, the fixed row
  in both tabs and both rail mounts, X and Escape, focus on cancellation and
  withdrawal, Add project with and without recent work, and draft preservation.
  It also checks that a chat releases the visible or pending welcome review
  and that Escape inside the welcome card behaves like its close button.
  A linked client shows both offer modes and the Add project option after an
  offer arrives. The separate VS Code Projects view has no row.
  The relay's `e2e:touch` checks the drawer, menu, review, Back, swipe handling
  and layout at phone widths. `node scripts/project-import-screens.mjs`
  captures both tabs, the reviews and the menu at two widths and in both themes
  using synthetic offers. It checks row alignment, scroll isolation, keyboard
  entry and focus return, and the rendered rail button shape.
  `test/desktop/project-import.test.ts` checks that a fresh desktop profile
  with existing history opens only the default project and offers other
  projects after chat setup. It also checks that a project imported into an
  empty rail gets a working composer, that closing the first card survives a
  reload, and that Add project can register a selected project after Not now.
  `project-discovery.test.ts` covers
  workspace initialization and the archive capability signal.
- **New session from the rail** uses `new-session-picker.dom.test.ts` for placement,
  recency ordering, filtering, touch focus, keyboard project routing, old-host data
  and the advertised add options on each surface. The checks cover the project's
  icon and colour and the Where row. `new-session-composer.dom.test.ts` verifies
  that a linked tab keeps its hidden transcript while New is pending and retains
  the draft after refusal.
  `clone-and-enter.test.ts` drives the host's create, clone and folder-picker
  handlers and checks that a later chat navigation supersedes a pending open.

### `test/file-ref.test.ts` — open-file refs + inline-read guard (8 tests)

- `parseFileRef` parses `path#L<n>` / `path#L<a>-<b>` open-file refs (single line + range), tolerating a bare path
- `shouldReadFileInline` guards against inlining a too-large file, so a huge file is referenced by `@path` instead of pasted into the prompt

### `test/voice.test.ts` — voice pure helpers (44 tests)

- STT request/response/error shaping for the batch (REST) and streaming (WebSocket) endpoints
- Per-platform `ffmpeg` arg construction (DirectShow/dshow on Windows, others elsewhere) + DirectShow device-list parsing
- API-key resolution order (`grok.voiceApiKey` → `GROK_VOICE_API_KEY` → `XAI_API_KEY`)
- `parseVoiceCommand` / trailing send-phrase detection — the two-word "grok send", tolerant of the "send"→"sent" mishearing, with trailing punctuation kept-not-doubled

### Voice backend coverage (in `npm test`)

- `test/voice-batch.test.ts` checks that xAI and OpenAI batch requests pass `STT_REQUEST_TIMEOUT_MS` (60 seconds) as their deadline and reject on a simulated abort.
- `test/stt-backend.test.ts` covers Auto and strict choices for every provider and backend availability combination, including Muse preference for Muse Code and the last fallback elsewhere. It also checks Google’s credential priority.
- `test/muse-voice.test.ts` injects the CLI child and process-tree kill operations. It checks WAV bytes and the recording cap, stdout and stderr handling, empty output, asynchronous spawn failure, the elapsed deadline, Windows shim and credential environment, and deletion after success, failure, timeout, and cancellation.
- `test/google-voice.test.ts` uses an in-process loopback WebSocket server with a fake key. It exercises the production adapter, setup acknowledgement, redaction, raw PCM, transcript revisions, final-only sending, Stop and Cancel, and HTTP and WebSocket rejection. It also checks WAV decoding for recorded clips.
- `test/voice-routing-host.test.ts` exercises desk and phone routing with fake capture and transcription. It checks availability, saved-key reuse, scoped PCM ownership, setup guidance, and hands-free restarts. It also drives the sidebar and two editor composers with the real renderer. Streaming and batch results stay with the owner, other controls are refused, and close and error release the mic without touching a phone stream.
- `test/voice-settings.dom.test.ts` drives the shared Settings and composer in a simulated DOM. It covers the Google and Muse capability gates, desk-only key entry, free-tier disclosure, phone acknowledgement, and missing-key prompts. It also verifies the cancellable Muse wait on desk and phone. `test/voice-routing-host.test.ts` covers desktop IPC acceptance of `muse`, its legacy projection, and final-only submission from desk and phone.
- The [Google file probe](research/google-voice.md#owner-probe) reaches the real Gemini API with an operator-supplied key and stays outside the automated suite.

### `test/voice-ui.dom.test.ts` — mic button + composer in a real DOM (43 tests)

- The mic-button state machine (idle → connecting → listening → stopped), animated waves, and the brief "connecting…" spinner
- A live partial transcript accumulates into the composer; the trailing send-phrase is highlighted via the backdrop overlay
- "grok send" submits and flushes messages dictated while Grok was responding (hands-free continuous listening)
- Text typed while Muse transcribes survives the words' arrival, which land at the caret without replacing a highlight, and joins a hands-free send; a caret that only moved keeps the selection made before recording

### `test/grok-primer.test.ts` — primer replay detection (6 tests)

- `isPrimerText` matches the marker at the **start** of a message for any primer version (v1, v2, …), tolerates leading whitespace, and rejects normal text / a marker pasted mid-message — used on restore to hide legacy primers and keep it out of the plan-position count

### `test/plan-review.test.ts` — plan-snapshot filenames (5 tests)

- `planReviewFileBaseName` / `sanitizePlanReviewFilePart` generate a safe Markdown filename for the "open plan as an editor tab" action (strips path-hostile chars, bounds length)

### Claude child-stream coverage

`test/claude-subagent-stream.test.ts` drives the real ACP router and shared card renderer with synthetic live frames and local transcripts read by the bundled Claude SDK. It covers separate SubagentHandback delivery, direct reports with tool summaries, quoted lookalikes, Copy, Find, Markdown, foreground and background activity, nested agents, parent reply and usage isolation, and permission replies from desk and phone. `test/acp.test.ts` and `test/claude-workflows.test.ts` pin the negotiated capabilities. `test/acp-smoke-helpers.test.ts` rejects missing, misplaced and leaked child text. The owner-run `npm run smoke:acp -- --provider=claude --scenario=subagent` uses the small-model default (Haiku when advertised) and reopens on a fresh adapter.

### Delegated work Stop

`test/delegated-stop.test.ts` drives the shipped renderer, sidebar message routing and ACP client with local test data. It covers both card kinds, legacy control compatibility, focus across streaming updates, desk and phone routing, session isolation, duplicate presses, terminal and replay states, and parent prompt and queue preservation. `test/muse-session.test.ts` asserts the native command and scoped ID for each card, capability gating, and terminal state ordering against a fake MSP connection.

`test/claude-task-preload.test.ts` compiles the host into a scratch directory and uses the shipped spawn arguments with the bundled Electron running as Node. The adapter's own AIR module must claim and settle the attributed background task. Missing files, a renamed export and an unsupported version still let the entry run. This suite uses no provider CLI or sign-in.

The operator runs `npm run smoke:acp -- --provider=<claude|muse> --scenario=<stop-workflow|stop-subagent>` for each pair: both for Claude and for Muse. Muse's `stop-subagent` needs a native subagent, which Muse spawns only in a trusted workspace, so that scenario starts Muse in Allow all with workspace trust on; a workflow agent's card has no Stop of its own, so a run in which Muse delegates only through a workflow times out and fails. The desktop lane presses Stop in the work panel, checks the matching transcript card settles stopped, then checks normal prompt completion and that the typed draft survives. For Claude it presses while the original prompt is pending and also checks the parent's reply; a Muse parent often ends its turn at launch, so there the press can come after. A model that finishes the prompt without launching the requested kind leaves the scenario inconclusive.

### Transcript command purposes and media

- `test/transcript-readability.dom.test.ts` replays provider-shaped shell frames,
  including Grok's background retitle and Antigravity's `CommandLine`. It checks
  live and replayed row text, running header and command step labels for all six providers (Codex has
  no purpose in the captured shape, so the command appears), a generic fallback, late descriptions, the newest
  running call, late background purposes and capped labels, preserved command details, export, the image strip,
  late image placement, editor opening, and viewer navigation with remote image
  responses. The DeepSeek and desk-alert suites cover the command people approve.
- `test/tool-media-origin.test.ts` checks that the host tags ordinary tool images
  and sends standalone media for image generation and agent-message images.
  `test/remote-policy.test.ts` checks that remote inlining preserves the tool ID
  and full-image handle when inlining a file within the 25 MiB full-image cap. Thumbnail tests also check the 96 KiB thumbnail cap.
- `open-timing`, `delete-session-rehome` and `sidebar-session-replay` hold a
  fake load open and check idle previews, eviction, deletion, switching views,
  a phone reading a chat at the pool cap, reopening a chat still held by a
  linked tab, editor binding, remote filtering, failed loads and the agent's
  counters and fork points. They also check refusals before startup on all
  three surfaces, retry without a copy, detaching during replay and a sweep
  during sign-out. The phone must ask to reopen before changing agents,
  forking or editing, even if the chat was too large to keep.
  `provider-continuation` checks that an empty handover writes no file.
- `stream-paint` checks that a reply's first words show at once, later ones are
  drawn together, and the last ones stay when the answer ends, a tool starts or
  the reader sends the next message.
- `send-during-open` checks that Enter sends once after a successful load
  and that a failed open keeps both drafts through a switch away and back
  on desktop. It also checks a preview of a chat already clicked away from, the
  chat a linked page returns to, and the sign-in panel below a preview. `sidebar-session-replay` gives two
  chats the same request number and checks that late approvals and question
  answers cannot settle the other chat's card. It also checks older pages
  that omit the chat id.
- `history-replay-scroll.dom` checks the preview at each frame, including a
  reader above the bottom, a typed draft, a failed load and an empty result.
  To repeat with jsdom 26 available to Node, set `TEST_JSDOM=1` and run
  `npx vitest run test/history-replay-scroll.dom.test.ts -t "idle history handover"`.
- After `npm run compile`, run `node test/transcript-readability.screens.mjs .verification/idle --idle`
  to sample animation frames during a slow fake load and save the preview,
  held and loaded views at desktop and phone widths in both themes.
- After `npm run compile`, run `node test/transcript-readability.screens.mjs .screens chrome`
  to capture both themes at desk and 390 px touch widths in an installed Chrome.
  The local browser fixture also checks the strip and scroll position before and
  after a delayed image decodes, and drives the viewer through both input methods.
  The Rewind and Edit scenes check the three-button confirmation, visible
  focus, Enter choosing Keep files, Undo files, and separate prose blocks at
  desktop and 412 px phone widths in both themes. The 320 px dialog check
  keeps every action inside the viewport.
  The queued Steer and running command scenes exercise a touch held across a duplicate
  queue snapshot and check the refusal notice and header at phone and desk widths in
  both themes, including long labels and the chevron's geometry at narrow widths.
  The Codex step scene checks the undescribed command label with the details
  collapsed. The Muse scenes check the strip during a background command, one
  visible working row during its self-started reply, and the reply's timestamp.
  After syncing the renderer into a keyless relay checkout and building it, run
  `node test/queued-steer-relay.screens.mjs <relay-checkout> <capture-directory>`
  with Node 24 for the encrypted `/chat` journey. The real browser queues a message,
  holds a touch through a repeated snapshot, sends one Steer, and shows the warning
  alongside the still-queued text. The stub host supplies the scripted refusal.

### Live command output

- `test/live-command-output.test.ts` drives the ACP client with the measured Grok terminal,
  Codex delta and Muse replacement shapes. It checks correlation, ambiguous identical
  commands, output after turn settlement, receipt removal, throttling and the bounded tail.
  The real renderer checks closed/open steps, final replacement, sequence ordering,
  catch-up, old hosts, export and the final cap through a history replay.
- `test/terminal-manager.test.ts` runs a real shell to check the owner's recent tail
  after the original output byte limit. `test/preview-overlay.dom.test.ts` copies
  the finished OUT after live output was shown.
- `test/workflow-replay.dom.test.ts` drives the Muse adapter projection, host routing,
  remote policy and renderers together. A phone attaching mid-command receives the
  latest snapshot, later updates reach it, and a phone bound to another conversation
  of the same project receives none. Partial output never enters the session buffer.
- The transcript screens command above also checks open and closed live OUT, final
  replacement, independent output scrolling and geometry in both themes at desk,
  390, 360 and 320 px. Live agent checks use scratch ticker commands with the real
  desktop app and record partial and final output for Grok, Codex and Muse plus the
  completion-only behavior of Claude Code.

### Background work strip

- `test/run-progress-card.dom.test.ts` checks that Pause or Resume works beside
  Stop with the workflow open or closed and that only closed rows show dots.
- `test/background-work-strip.dom.test.ts` drives the real shared renderer
  with workflow, command and subagent frames. It covers the collapsed summary,
  independent disclosures, ordering, attention, the Stop token and row navigation,
  transcript outcomes, old hosts and removal when work settles.
- `test/provider-delegation.dom.test.ts` drives measured Grok, Claude and Muse
  workflow frames and observed Grok, Claude, Codex and Muse background child
  events through the remote history cut after eleven follow-ups. It checks
  current rosters, controls, paused state, repeated reconnect, exact completion,
  settled and exited work exclusion, and the byte budget including carried state.
  `test/workflow-replay.dom.test.ts` exercises the host's real remote focus path
  and scoped completion. The Rewind/Edit and plan-history DOM tests also carry
  live cards through the cut while checking their original counter positions.
- `test/wait-elapsed.dom.test.ts` checks paused workflow counts, the next turn's
  working row, quiet reasoning on reconnect and preference changes, question and
  subagent boundaries, unsolicited reasoning after a finished turn, and automatic
  compaction. It also checks distinct agent-message blocks and the final reply's
  fork action. `test/claude-workflows.test.ts` exercises the AIR progress frame
  repeating a colon-containing launch summary, on either side of the receipt.
  `test/agent-messaging.dom.test.ts` covers an unrelated held agent message during
  a person's working turn.
  `test/session-export.test.ts` checks that the same agent-message boundaries
  survive Markdown export.
  A clipped remote replay whose workflow launch may be missing keeps the
  current turn's clock once the host supplies elapsed time.
- `test/rewind.test.ts` drives the Rewind and Edit confirmations through both
  remote capability states and the host's actual rewind request handler. It
  checks the focused Keep files choice, legacy file undo and strict boolean
  validation in both host ingress parsers.
- `test/background-commands.test.ts` covers Grok snapshot reconciliation,
  elapsed time across different clocks, one renderer timer, session switching,
  remote project scope, and the ordinary command rail for Antigravity and
  DeepSeek. Cold replay of Codex's captured shell spawn is checked not to revive a running task.
- `test/workflow-replay.dom.test.ts` runs recorded-shape Claude, Grok and Muse frames
  through the host and shared renderer. It checks a linked view opened mid-run,
  duplicate completion signals, and a live reply after the command row with no
  user bubble or active prompt. The Muse case checks a fresh working row, reply timestamp and linked view. `test/muse-session.test.ts` checks native turn boundaries, cancellation of a wake-up turn and Stop of an individually identified shell task.
- `test/delegated-stop.test.ts` exercises native shell-task Stop, failure and
  cancellation alongside the existing workflow and subagent controls.
  Codex's captured `async_task_spawned` and stopped/failed exec pair drive the
  host, phone strip, scoped request, warm snapshot and final OUT. Natural exits
  retain their code. Grok Stop uses the existing terminal attribution and
  rejects another conversation's token and ambiguous command matches.
  `test/terminal-manager.test.ts` checks that the owner-scoped liveness check
  excludes a process that has exited while its final output is draining.
  `test/acp-integration.test.ts` checks loss of the owning process using the
  existing fake. `test/session-pool.test.ts` covers idle reaper protection.
- `test/transcript-readability.screens.mjs` captures the running, finished and
  failed rows with one and three running tasks. It checks the strip, header and command step at
  320, 360 and 390 px, tap target size, and navigation to the selected command row.

### `test/media-subagent.dom.test.ts` — generated media + subagent card in a real DOM

- `addGeneratedMedia` renders an image as `<img>` and a video as `<video controls>` from the host's `media` message, wires the Copy-path / Open-in-VS-Code hover actions, replaced by Show-in-folder for both media kinds on a host that advertises it, and falls back to an open-link button for a remote URL
- The captured Codex image-generation tool sequence reaches that same DOM entry
  point on VS Code, desktop, and remote. The desktop suite also drives the real
  Electron window and asserts the app-resource image plus Copy/Show actions.
- the subagent classifier renders a *Subagent: \<type\>* card when fed a delegation shape

### `test/question-card.dom.test.ts` — `x.ai/ask_user_question` card

- Claude's indexed form fields, descriptions, custom answers, Skip, Stop and
  immediate declines for unsupported forms are covered in `test/acp.test.ts`.
- Rebuilds the card after reconnect and checks that picks and Other text follow the same conversation and request. Covers reused request numbers, older hosts with a turn or tool-call identity, Submit and Skip, and questions resolved while the view was away.

- Renders each question's options (single-question single-select resolves on one click; multi → pick-then-Submit; Skip → cancel), replies `{outcome:"accepted", answers, annotations}` (or cancelled), collapses to the question + a green `✓ <choice>`, and rebuilds a read-only "You answered" card from the resume replay
- A free-text **Other** is added to every question the CLI didn't supply one for, is never duplicated when it did, and the typed text — not the label — is what reaches grok (#85)

### `test/manifest-nls.test.ts` — manifest localization (4 tests)

- Every command title, view and container name, the configuration title and every setting's `description` / `markdownDescription` / `enumDescriptions` in `package.json` is a `%key%` placeholder; every placeholder resolves from `package.nls.json`; `package.nls.zh-cn.json` holds the same keys with no empty value; no translated string drops a link the English one carries (#234)
- It cannot see a changed English text whose Chinese still describes the old one: whoever rewrites a string in `package.nls.json` rewrites its `zh-cn` line in the same change. Tests that pin a manifest label resolve it through `test-support/manifest-nls.ts`

### `test/webview-l10n.test.ts` — panel translations (10 tests)

- Every `l10n("…")` key is a string literal; `l10n/bundle.l10n.json` is exactly the keys the sources use; every other language has every key and nothing else, with the same `{0}` placeholders and links; the rewind and edit dialogs the host writes are covered line by line
- Without a bundle, or without the key, the page gets the English; a translation is escaped for the attribute it lands in and cannot close its script tag; `<html lang>` names the language only when the page is in it
- A reworded English line is a new key, so the suite fails until every language has it. English that was never wrapped is invisible here; the three DOM suites below find it on the surfaces they draw

### `test/webview-l10n-chat.dom.test.ts`, `test/webview-l10n-cards.dom.test.ts`, `test/webview-l10n-settings.dom.test.ts` — drawn in a pseudo-language (23 tests)

- The real chat, its context popover, plan and question cards, tips and connect panels, the projects rail and the Settings page are drawn with a bundle that wraps every key in `⟦ ⟧`, and any visible English outside the marks fails unless it is listed as a name, host text, user content or a status line left in English on purpose
- Values that travel are never translated: a deleted session's name, menu values, the rewind dialog's preview text, a plan's verdict, and a question's answer, whether an option's own label or what the user typed (the painted "Other" is a label only). An agent's own answers, install errors and progress the host words, and the approval result line are drawn as they arrive. Settings search and the icon picker find a row by its translated words and by its English ones, except an English description with a value filled in. Settings search waits for an input method to finish the word

---

## Webview DOM tests

`test/plan-card.dom.test.ts` and `test/webview-ui.dom.test.ts` run the **real shipped** `media/chat.js` inside a [happy-dom](https://github.com/capricorn86/happy-dom) `Window`, via the shared `test/webview-harness.ts`. The trick: happy-dom doesn't execute inline `<script>` text synchronously, but `window.eval(src)` runs in the window's realm and shares its globals — so the harness `eval`s `webview-helpers.js` then `chat.js`, stubs `acquireVsCodeApi` to capture `postMessage` payloads, and dispatches `MessageEvent`s exactly as the extension host would. This tests the webview **logic** (event wiring, payload shapes, and show/hide state) without VS Code; it does **not** replace real GUI click-through, CSS, or the live `acquireVsCodeApi` bridge — the existing `@vscode/test-electron` suite covers host integration, and the real-browser/Electron screens checks cover rendered geometry.

---

## What we deliberately don't unit-test

- **Real provider behavior.** Fake-CLI integration tests already exercise `AcpClient.spawn` and JSON-RPC child process I/O. Live suites and manual probes separately verify real CLI contracts.
- **`sidebar.ts`** end-to-end. It's mostly glue between VS Code APIs and the modules above; the modules carry the logic. A regression-prone area here is the diff editor invocation — that's better tested with `@vscode/test-electron` than with mocks.
- **Real VS Code rendering & CSS.** The happy-dom tests cover webview logic, but pixel/layout regression on the cards is better caught by manual smoke and the existing real-browser/Electron screens checks.

---

## Running

```bash
npm test            # layer 1 — grok-free, what CI runs
npm run test:watch  # TDD loop
npm run test:live   # layer 2 — real grok, pre-release gate (release scripts run it by default)
```

Layer 1 runs with no network or real `grok` binary, using fake-CLI and captured-wire fixtures, so it's suitable for pre-commit hooks and CI. Layer 2 needs an authenticated `grok` on PATH (or `GROK_BIN=<path>`), network, and a subscription for the media tests — it's the **pre-release** checklist, run by the release scripts by default, never on every commit.

---

## Integration and visual checks

1. **`@vscode/test-electron` suite — implemented.** Covers activation, registered commands, missing-CLI onboarding, and fake-CLI remote resume/worktree integration. A rendered permission-button round-trip is a separate check, not a claim of this smoke.
2. ~~**AcpClient integration test** — fixture script pretending to be `grok agent stdio`.~~ **Done** — shipped as `test/acp-integration.test.ts` (driven by `test/fixtures/fake-grok-acp.cjs`) and now runs in layer 1; see its section above.
3. **Rendered webview checks — implemented.** The Playwright/Electron screens scripts described above drive representative messages and inspect rendered geometry and screenshots.
4. **Full rendered permission round-trip — deferred.** A single end-to-end check from fixture request through a real rendered card click back to fixture stdin remains distinct from the existing DOM and protocol tests.


### Long prompts and large diffs

`test/user-preview.dom.test.ts` covers **Show more** and **Show less** for long prompts on live display and replay. `test/webview-helpers.test.ts` checks counts and line numbers on large edits. `test/tool-edit-expand.dom.test.ts` and `test/file-panel.dom.test.ts` cover inline expansion and the large-diff window around the selected change.

### Changes panel and turn diff cards

`test/git-run.test.ts` drives real Git from a subfolder in both a main checkout
and a linked worktree. It checks literal paths, untracked and deleted files,
renames, the turn baseline, Discard and partial and whole-repository commits.
`test/git-status.test.ts` checks refusal of stale displayed branches for all
three commit and push actions. The renderer tests check the branch on the
request, a hidden editor's save shortcut, closing during a pending save and
the waiting strip's retry after a discarded tab.

`test/file-panel.dom.test.ts` checks the single tree refresh beside the filter, absent from the strip and hidden while viewing a file, alongside its existing cache, busy-state and scope-switch behavior. `test/changes-view.dom.test.ts` checks that refresh stays in the tree and never enters Changes, that a successful editor save re-reads git status once (a refusal does not), that exactly one labeled section shows (uncommitted files take priority over unpushed commits), and that Commit and the existing primary share a row without changing their host operations.

The narrow touch file page tests cover the open-files count with one and forty files, the current-file check, draft retention through switching, return to tree and close/reopen, refusing a dirty file close, and reattaching a row's open menu after a refreshed listing while preserving its filter and scroll. The Changes tests drive the branch-name sheet's Cancel, invalid input, Create and layer dismissal. Mouse row actions stay visible in the row at rest, on keyboard focus and with their menu open.

`test/turn-diff-summary.dom.test.ts` covers live and replayed multi-file calls, repeated paths, row and header totals, replacements, failures, mixed edits and deletes, M/A/D letters, per-file reveal and the optional Open Changes action. A codex-acp 1.11.0 fixture puts add, update, move and delete blocks in one edit. The tool, summary and expanded rows cover empty text, CRLF, missing or changed final newlines and a genuine final blank line. `test/permission-card.dom.test.ts` checks the preview counts. `test/webview-helpers.test.ts` compares short repeated-line sequences with and without terminators against an independent subsequence oracle. `test/turn-file-diff.dom.test.ts` checks both paths of a single patch through desk and phone requests and the desk’s Open diff action. Both coding setups show cards at the end of an editing turn by default. Knowledge work keeps them hidden. Header toggles affect one card and survive late updates. The turn boundary, segments and preferences suites cover corrections, busy replay, terminal events and the visibility fallback. The setup storage suite verifies explicit choices per device, including untouched defaults. The separate `expandDiffCard` preference updates all loaded cards and future defaults, with absent-field compatibility, remote storage isolation, and independence from tool expansion and its session latch.

`test/settings-surface.dom.test.ts` checks the coding-only General row immediately after Expand tool details on desktop, remote and IDE surfaces, the host message from a standalone settings page without an apply callback, and local application/persistence on a remote across host reconnects. `test/remote-policy.test.ts` keeps both diff-card preference frames host-local. `test/setup-storage.test.ts` checks that accepting either coding preset saves visibility and expansion, skipping setup or choosing Knowledge work preserves both preferences, and the host default shows the card collapsed.

`test/changes-view.dom.test.ts` also pins what the list may hide. `git status` runs with `-uall`, so a wholly untracked directory arrives as its files rather than one row that counted a folder as a file and asked git for a diff against `docs/null`; the price is a large un-ignored tree, so the renderer caps drawn rows at 200 with an exact remainder while `snapshot.files` stays whole — it is also the operation allowlist and the set `git add -A` commits, so a truncated one would produce files that get committed but cannot be diffed or discarded. The remainder is asserted absent for 0, 1 and exactly 200 files, and the identity of the snapshot array is asserted unchanged.

`test/remote-file-drafts.dom.test.ts` drives the relay message boundary rather than the component, so a response is delivered only after the browser emitted the matching request. Beyond drafts it covers what a cloud machine does to the Changes view. Silence is never taken as evidence of a host too old to echo requestIds — that poisoned the key and left the panel dead after the machine woke, curable only by reloading. A reconnect keeps the view: every remote snapshot carries an `initialState`, and a waking machine re-asserts the cwd it already had, so the panel must not read that as a project switch and drop the person back to the file tree. It must also re-read without waiting out the request that vanished into the frozen socket, which means abandoning what the previous connection was still holding — until a reply proves requestIds are echoed these are serialized per key, so one swallowed read holds up every read behind it. The reconnect case deliberately does not fire the request timeouts, because the reconnect arriving mid-request is the ordinary case now that the relay probes a frozen uplink on the next click.

`test/git-pull-request.test.ts` uses real local Git and a fake gh 2.79 to cover default branches, fork targets, sign-in, offline responses, stale refs, and duplicate creation with a lost reply. It checks all four destination fields against live repository and branch data and verifies both message validators. `test/changes-view.dom.test.ts` presses Create with offers from both new and older hosts. The Changes screenshot suite compares pull request states at desktop and touch widths in both themes. `test/provider-needs-login.dom.test.ts` checks the fallback picker on a fresh linked page using the failed provider carried by the host. The relay screenshot suite checks that the pull request action stays in the lookup slot at desktop and phone widths in both themes. `test/changes-view.dom.test.ts` also covers a missing reply and the fallback.

The Playwright scripts provide geometry that happy-dom cannot: `scripts/changes-view-screens.mjs` photographs both themes through desktop, tablet, phone and 320px, and checks side-by-side commit buttons, unclipped labels, primary width, the lone primary filling its row, tree-only refresh, muted project titles, circle badges and touch targets. `scripts/turn-diff-screens.mjs` checks header-only and expanded cards independently of tool details, chevrons, hidden footers, keyboard toggling, and the existing row geometry and palette. `scripts/panel-flow-screens.mjs` exercises refresh beside the filter and keeps trailing controls pinned inside the strip across mode changes. The Changes harness also photographs the standalone projects rail with open and closed outline marks. All three write reviewable frames under `.screens/`.

`test/git-status.test.ts` pins push credential failures by diagnostic host (GitHub, other hosts and missing-host fallback), inaccessible repositories, protected branches, the push step of a commit-and-push plan, case-insensitive matching, and unrelated failures retaining git's first line. The projects-rail DOM suites and desktop Electron assertion identify open/closed lucide project marks by their paths and outline attributes; tree tests retain chevrons and change dots without folder glyphs.

`test/confirm-stacking.test.ts` reads the CSS rather than the DOM, because the defect it pins is a relationship BETWEEN stylesheets that no page-level suite can see. A confirmation must outrank every layer that can open one: it asserts `.confirm-overlay` holds the strictly highest `z-index` across all four `media/*.css` files, and that no class composed onto it in `chat.js` re-declares one — equal specificity would let a private override drag the dialog back under the phone's full-screen panel, which is how the wizard's old 200 was written. The bug shipped three times before this: the panel's menus under the full-screen panel, the connect wizard behind Settings, and Discard in the Changes view rendering invisibly beneath the panel that asked the question. The relay carries the matching half for its own chrome, since `/chat` layers this webview inside a page this repo cannot see.

The Changes DOM suite names the owner scenarios **GitHub disconnected, GitHub remote**, **Project without GitHub**, and **Origin conflict**. It verifies local commits without GitHub, a spent message after a successful commit with failed push, preserved drafts when committing fails, optional notice actions, and the branch pull link's capability/remote/branch gates. Real chat mounts verify that pull suggestions append to existing composer text with focus and never send or run git, that overlays close while docks stay open, and that GitHub actions open the Providers settings category through the overlay or IDE editor route. The Changes screenshot harness includes the rejected notice with its action at 320px and desk, and a long branch name that yields width to the persistent pull link.

## Pending command approval scrolling (#208)

`test/permission-card.dom.test.ts` covers long and short execute commands on editor,
desktop and remote surfaces, wrapped single-line commands, live answers, pending
replay and buffered resolution. Editor/desktop pending commands keep View all;
remote pending commands have a plain, muted line-count caption below the scroll
box, with no View all or preview overlay. The caption appears only while the
command overflows, follows resize and replay, and disappears on resolution.
Editor/desktop commands get no caption. Remote transcript previews retain inline
expansion. Other card kinds keep their existing behavior.
`test/permission-keyboard.dom.test.ts` checks
that the scroll region is tabbable without stealing default-button focus, leaves
native scroll keys available, and preserves keyboard answering and replay focus.
A second remote approval remains uncovered when it takes default-button focus.

Run `node scripts/permission-command-screens.mjs` for real Chromium layout and
input checks. It saves 40-line and three-line commands at desktop, editor, phone
and short-phone sizes in `.screens/issue-208/`, including the final command line.
It checks that actions remain visible, wheel and emulated touch gestures chain at
both scroll boundaries, editor/desktop View all and keyboard approval still work,
and overflowing remote commands show their non-interactive line-count caption
without exposing a View all or overlay route.

## New-install mode defaults and Windows Muse

`test/default-mode-cohort.test.ts` checks each client-state/globalState signal,
explicit empty user settings, ignored CLI history, exclusive-create races,
read/write failures, activation ordering, and a decision that never flips as
later first-run signals appear. `test/mode-prefs.test.ts` covers cohort ? provider
? remembered choice ? resume and executes Grok plan approval with the resolved
pre-Plan default. `test/session-start-retry.test.ts` checks first mode frames,
Muse's own preference, Windows conversation/catalog launches, current host trust
on launch and reopen, and saved repaired resume posture.
`test/desktop-config-session.test.ts` checks the desktop trust default and opt-out
across a restart. `test/muse-session.test.ts` checks Windows launch flags, trust,
omitted modes, refused direct On request, durable repair on resume/buffered/live
notifications, the once-only explanation and failed repair admission. Platform
choices are mocked. `test/muse-mode.test.ts` checks host refusal and reconnect
menus; `test/settings-surface.dom.test.ts` checks hidden sandbox/network rows,
the trust switch in both host Settings surfaces, and host-gated connector copy.
Windows and cloud Auto-review tests confirm the native reviewer before publishing
the mode and check that the unsandboxed UI omits the network claim. Existing cloud refusal and
macOS/Linux sandbox tests run alongside these, without real provider CLIs.
