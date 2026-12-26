# Subagents and workflows

> To have one agent start another, for a review or a build, read the guide:
> [Run another agent as a subagent](guides/run-another-agent.md). This page is the
> reference behind it. It is about the subagents and workflows that each agent
> starts by itself.

How the extension shows work that an agent hands to other agents, for each
CLI it drives, and why the cards look the way they do. For the
message flow around it see [architecture.md](architecture.md); the raw wire
captures behind this page are in
[research/subagent-workflow-shapes.md](../research/subagent-workflow-shapes.md).

## Two kinds of delegated work

- **A subagent** is one child agent that the main agent starts, usually with a
  short task, and waits on. It returns one result.
- **A workflow** is a named run with steps (phases) and several agents. It
  usually runs in the background after the prompt has ended, and reports back
  when it finishes.

Grok, Codex, Claude Code and Muse Code each expose these differently: some
send a tool call, some send their own events, some stream the child's words
and some send nothing until the end. The UI does not mirror those
differences: the host maps every provider onto one of two card shapes, a
**Subagent card** and a **Workflow card**, and both share one header. The same
messages reach VS Code, the desktop app and a phone or browser connected
remotely, so all of them use the same presentation. A running workflow,
helper or subagent leaves one launch line in the conversation. The work panel
shows the live row and offers Stop where the host supplies it. Agent rows let
you jump to the launch and open the available task or child activity in the
panel. The result card takes the launch line's place when the run ends.
Across all seven agents and on every view, a helper or subagent is running
while its host confirms an active helper or child lifecycle, or its owning turn
is live and the provider has an open call or a launch receipt for it, until a
result, failure, stop or process exit ends that work, or the turn ends for work
with only turn evidence.
If the launch is outside the visible history, the panel still shows the work
and its row takes you to the launch or the earliest available step.

A running AFK Pilot helper's row names its model and effort, and opens to its
full task. Its finished card shows the result first and the task last.

In Coding mode, AFK Pilot also lets a conversation start a different connected
agent as a helper. A finished helper card includes its agent, task and report.
Markdown export keeps one entry at the card’s position, with the latest
report or reason and any declined requests. It includes the agent, model
when known, task title and state. The long task stays in the card.
It reads **reported** when the helper hands its work back to the lead for
review. The permission or question card stands on its own while the helper
waits for you. See
[Cross-agent helpers](architecture.md#cross-agent-helpers).

Antigravity, DeepSeek and Mistral Vibe came later and are not in the measurements
below. Antigravity's subagents use the Subagent card with their tool calls, and the
card settles when the turn ends because Antigravity reports no result of its
own. DeepSeek's card shows the launch and settles when dsh confirms normal
completion of the owning turn. Cold replay marks the launches finished when the root's completed turn and recorded child-settlement notices establish that outcome. Dsh delivers child results to the parent agent.
The card directs the person to the reply for any result. After cancellation
or failure, a launch card still says "started", without live tracking.
Mistral Vibe's card also shows the launch and settles with the turn that started
it. The result goes to Vibe, which reports it in its reply. Details:
[Antigravity ACP](../research/antigravity-acp.md),
[DeepSeek ACP](../research/deepseek-acp.md) and
[Vibe ACP](../research/vibe-acp.md).

## What each CLI sends

The behaviour below was measured on 2026-09-26–27 with these versions. Newer
releases can change it; the probe under [How to verify](#how-to-verify)
re-measures it.

| Provider | CLI measured | ACP layer measured |
|---|---|---|
| Grok | 1.0.41 | native (`grok agent stdio`) |
| Codex | codex-cli 0.157.0 | `@agentclientprotocol/codex-acp` 1.11.0 |
| Claude Code | 2.1.299 | `@agentclientprotocol/claude-agent-acp` 0.76.0 |
| Muse Code | 1.4.0 | the bundled adapter in `adapters/muse/`, on `@muse-code/sdk` 1.3.0 |

### What the extension asks for at `initialize`

Two adapters report delegation in detail only when the client opts in. The
extension opts in where it gains something and stays out where it would lose
more than it gains. The choice per provider is in `acpClientCapabilities`
([src/acp.ts](../src/acp.ts)).

| Provider | Opt-in sent | Why |
|---|---|---|
| Grok | none needed | Grok reports subagents and workflows on its own `_x.ai/session_notification` rail, and replays them on `_x.ai/session/update`. |
| Codex | `subagents: {}` plus the AIR metadata capabilities `nativeSubagentSessions` and `asyncTasks` (`_meta.jetbrains.air`) | The native subagent capability streams child activity live and on reopen. The adapter's `initialize` parser drops the plain `subagents` field. `asyncTasks` identifies detached shell commands and supplies their Stop handles. |
| Claude Code | `_meta["subagent-transcript"]` and the AIR capability `asyncTasks` | Claude sends child activity with the launching tool call ID. The host keeps the `Agent` tool card and uses AIR task events for workflow progress. |
| Muse Code | none | The bundled adapter reads Muse's own workflow and subagent items, and subscribes to each subagent's session for its activity (see below). |

### Subagents

Muse Code delegates in two ways, and which one runs is Muse's choice. In a
trusted workspace 1.4.25 spawns subagents natively, with `subagent_spawn` and
`subagent_wait`. The **Trust workspaces** setting decides the trust in every mode
(`grok.museTrustWorkspaces`, on by default). The adapter reads it when it starts or
reopens a conversation and passes `--trust-workspace`. Otherwise, and sometimes
in a trusted workspace too, its model runs a one-agent workflow, which gets a
Workflow card; the workflow's agents also arrive as subagent items, each with
its own card. A workflow agent's card has no Stop: stopping one agent ended its
whole workflow, so the Workflow card's Stop is the control. A native
subagent's card has Stop until its result is ready.

The rows that only launch, await or hand back a delegation are hidden, since
the card is the record: `subagent_spawn`, `subagent_wait`, `subagent_list`,
`subagent_stop`, `subagent_read_result`, and a workflow agent's
`submit_result`. Messages sent to a running subagent (`subagent_send_message`,
`subagent_followup_task`) stay as rows.

Muse streams only the parent session. When a card learns its subagent's
session ID, the bundled adapter subscribes to that session (`view/subscribe`),
fills in what the subagent did before then from `view/page`, and unsubscribes
when it finishes. The subagent's messages and tool calls reach the card tagged
with the card's tool call ID, the route Claude uses; they never enter the
transcript or the context meter. On reopen the adapter reads each subagent's
history with `view/page` before the conversation finishes loading. A subagent's
approvals arrive on the parent session: in Allow all the adapter answers the
ones that mode covers, and the rest show as ordinary permission cards.
A Muse CLI without `view/subscribe` gives cards without activity.

| | Grok | Codex | Claude Code | Muse Code |
|---|---|---|---|---|
| **Starts with** | a `spawn_subagent` tool call (`Task` on Grok's Composer agent), in the foreground or the background | `subagent_spawned` on the parent session | an `Agent` tool call marked `_meta.claudeCode.subagent: true`, foreground or background | a `subagent` item, native or one per workflow agent |
| **Lifecycle** | `subagent_spawned` and `subagent_finished` on `_x.ai/session_notification` | `subagent_state_update`; disconnected children show stopped | foreground tool updates; a background receipt settles as “in background”; ID-correlated task events or notifications supply any later outcome | native: `controlStatus`, settled at a terminal status, `resultReady` or a `subagentResult` item; workflow agents: their own terminal update, or the workflow's end |
| **Child's own output, live** | yes, on the child's own `sessionId`: thinking, tool calls, prose | yes, on the child's own `sessionId` | yes, on the parent session with `parentToolUseId` | yes, from a subscription to the child's session |
| **Card name** | the task description | the agent's name (the adapter's task text is a placeholder, not the child's prompt) | the task description | the agent's role, or the first line of its objective when the role is generic |
| **Open while running** | Activity: the child's thinking, tool rows and prose | Activity | Activity | Activity |
| **Result** | from `subagent_finished`, the tool's completion, or for a background run the `get_command_or_subagent_output` result | the child's last message | cleaned foreground hand-back, or the background task's summary/result when supplied; never the launch receipt | the result text or summary Muse reports |
| **Time** | reported (`duration_ms`) | not reported; the app measures it while it watches live | reported, or measured while observing live work; no clock for “in background” | reported (`durationMs`) |
| **Tokens** | `tokens_used`, at the finish only | not reported | reported, at the finish only | reported (`usage`) |
| **Controls** | none | none | Stop, while a background task the host has observed is running | Stop on a native subagent until its result is ready; none on a workflow agent |
| **After reopening** | the card, result and time rebuild from the replayed tool call and lifecycle; the child's activity is not replayed | everything comes back, including the child's activity; no time | the host restores linked child transcripts. Foreground hand-backs and correlated background outcomes restore the results and usage Claude reported | everything comes back, including the child's activity |

Notes:

- A Grok **background** subagent's spawn call completes at once with
  "Subagent started in background". The card ignores that acknowledgement and
  keeps running until the real result arrives.
- Grok saves every child as a conversation of its own. The history list hides
  them.
- Codex's `wait` call shows as an ordinary tool row while it runs and is not
  replayed. The Codex adapter (1.11.0) gives up waiting on subagents after ten
  minutes and marks those still running as failed; that deadline is the
  adapter's, not ours.
- Claude uses the original `Agent` tool call ID for the stream. A nested
  agent contributes to the outer card. A child's file edits stay in the
  transcript with their diffs, as before, and so do a forked skill's tools.
  On reopen the host reads the bundled SDK's separately stored child
  transcripts alongside the owning cards. A foreground result may contain
  the answer directly or point to a separate SubagentHandback call. The host
  uses the Agent response’s handbackReport.text or the child call’s
  rawInput.message. The report feeds the card, Copy, Find and Markdown.
  The delivery tool has no activity row. The footer keeps the measured time
  and token count.
- The bundled adapter's AIR registry tracks attributed background Agent
  tasks through the host preload. An observed task exposes Stop on its card
  and reports its final state by task and tool ID. A receipt alone settles
  as **in background**. The wake-up usage marker has no task identity.
  Foreground hand-backs and replayed task notifications can still supply
  output and measured usage.

### Workflows

Codex has no workflow mechanism: asked for one, the model reports none, and
no command offers one. (`/goal` exists in Codex and is a different feature.)

| | Grok | Claude Code | Muse Code |
|---|---|---|---|
| **Starts with** | the model's `workflow` tool, `/workflow`, or `/deep-research` | the `Workflow` tool, through the ordinary permission prompt | the model's `workflow` tool, also used for a single delegated task |
| **Progress on the wire** | a `workflow_updated` rollup per revision on `_x.ai/session_notification`: phases, current phase, agents with tokens, elapsed time, result, pause message | with the opt-in, `async_task_spawned`, `async_task_progress` and `async_task_state_update`: the current `<phase>: <agent>`, a duration and the run's state | Muse's own `workflow` item snapshots (children with state and usage, a final summary), which the bundled adapter forwards as `session_info_update._meta["muse/workflow"]` |
| **Steps** | named phases with their states | every phase declared in the script's literal `meta` block, from launch; the current one from progress | none reported; one dot per agent instead |
| **Agents** | one row per agent, with state and tokens | one row per agent seen in progress; no tokens, because usage is only a run total | `Agent 1`, `Agent 2` and so on, with state, and tokens when reported |
| **Time** | reported; the card counts on between frames and hides the clock while paused | reported | not reported; the app measures it while it watches live |
| **Result in the card** | `result_summary`: prose, or the `report`, `summary` or `sentence` field of a JSON object; any other JSON shows as a JSON code block | the task's terminal `summary`, when Claude sends one, as sanitized Markdown; the `outputFilePath` is not shown, and Claude's own reply usually carries the answer too | Muse's final summary: the text or summaries of a `result` or `results` envelope as prose, any other JSON as a code block |
| **Controls** | Pause or Resume, and Stop | Stop, while the run is live | Stop, while the run is live; its agents stop with it |
| **Finish** | a terminal `workflow_updated`; the host also checks the run's own state file | a terminal task state; on reopen, the replayed `<task-notification>` | a terminal `workflow` item |
| **After reopening** | the frames replay and the card is rebuilt where the run happened, with steps, agents, time and result | task events are not replayed; the card comes back from the launch acknowledgement and the task notification, with its name, the declared steps and the outcome | Muse's history carries the finished item: agent dots, agents and result; no time |

Notes:

- **Grok controls** send `/workflow pause|resume|stop <name>` as a real turn,
  as if it were typed, from the desk or a phone. They need the run's display
  name; a run id is never used as a handle, and a run without a usable name
  shows no Pause or Stop.
- **Grok completion** does not rely on the last notification alone. For every
  unfinished run the host reads the run's `state.json` in the CLI's session
  folder (on arrival, before every snapshot and every two seconds), so a run
  that ended while nobody watched does not stay live. A missing or
  half-written file changes nothing; a finish is never guessed.
- **Grok workflow agents** are subagents on the wire too (`subagent_spawned`
  with a `workflow_run_id`) but have no tool call, so they get no card and
  their words are not shown. Their roster row carries state and tokens.
- **Claude steps.** Claude's progress names only the running phase, so the
  card used to grow one step at a time. The host now reads the phase titles
  from the `meta` block at the top of the `Workflow` tool's script; the script
  is tokenized, never run, and at most 64 titles of 200 characters are kept.
  The launch summary repeated in a progress description is ignored, including
  when the progress arrives before the launch receipt.
  When a later phase starts the earlier ones turn done, every agent seen in the
  current phase stays active, and a stopped run marks the running step
  cancelled.
- **Claude reopen.** While the host still holds the conversation (switching
  back to it, or a phone reconnecting), the observed progress is kept. When
  the conversation is loaded again from Claude's own history, only the launch
  acknowledgement and the task notification come back; if that notification
  is outside the loaded part of the history, the card cannot show that the run
  finished. The `Workflow` permission row stays in the transcript either way,
  since it records a decision.
- **Muse results** come wrapped in a reference envelope
  (`{"result": {"ref", "summary", "text"}}`, or `results` for several); the
  card shows the text, and any other structured result as JSON. The `workflow`
  tool row that launched the run is hidden; the card is the record.
- **Claude and Muse cards offer Stop only.** Claude stops a workflow or a
  background Agent task through `_session/async_task/stop`; Muse cancels a
  workflow with `workflow/cancel` and stops a natively spawned subagent with
  `subagent/stop`. Neither offers Pause or Resume here. A card reopened from
  history has no Stop.

### Results that arrive in a turn nobody started

Grok workflows, Claude's `Workflow` and Muse's `workflow` all end the prompt
first and deliver their answer later, in a turn the client never started.
Codex's `wait` and Claude's foreground `Agent` hold the turn open instead.
Claude's background `Agent` can also deliver a later follow-up.

The host keeps routing session updates after a prompt has returned, so the
late answer appears once, as an ordinary reply, with no busy indicator and no
new turn footer. On reopen:

- Grok replays a hidden wake message before the answer (marked
  `hideFromScrollback`); it is not shown.
- Claude replays a raw `<task-notification>` as a user message. The host turns
  it into a small notice, such as "Background task completed.", and never a
  user bubble.
- Muse opens a turn of its own to post the answer. A prompt sent during that
  turn is queued behind it through Muse's own queue rather than refused.

## How the extension normalizes it

Every provider is mapped onto one of the two cards in the host, before
anything reaches the webview. No provider adds a host-to-webview message type,
so a phone shows the same cards as the desk. **Stop** on a card needs a
renderer that reads `stopToken`, so a phone or browser shows it only once the
relay serves that client.

| Card | Fed by | Provider mapping |
|---|---|---|
| Subagent card | a `toolCall` that `isSubagentToolCall` recognizes, then `toolCallUpdate`, `subagentUpdate` (lifecycle) and `childStream` (the child's output) | Grok is native. `normalizeCodexUpdate` turns Codex's `subagent_spawned` and `subagent_state_update` into a synthetic tool call `codex-subagent:<child id>`, tagged with the child's session. `normalizeClaudeUpdate` tags Claude cards, routes child activity, cleans hand-backs, hides async receipts and maps ID-correlated outcomes to the original tool call. |
| Workflow card | `runProgress`, whose payload is the `RunProgressUpdate` from `parseRunProgressUpdate` | Grok's `workflow_updated` is parsed directly. Claude's receipts and task events (`ClaudeWorkflows`) and Muse's snapshots are rewritten as Grok-shaped `workflow_updated` frames in `BackendUpdate.workflowUpdate` and go through the same parser. |

The only provider-specific flags on a workflow are additive:
`controlsAvailable: false` (no Pause/Resume controls, and no handle an older renderer could
send; Stop comes from a separate `stopToken`), `agentProgressDots` (one dot per agent, for Muse) and `launchOnly` (a
Claude launch receipt with no live progress, never pinned).

On a phone or browser reconnect, the host keeps up to ten user messages and carries
current running or paused workflows across the history cut as one `runProgress`
rollup per missing run. It also restores observed background subagents (Grok,
Claude, Codex and Muse) as compact `subagentUpdate.snapshot` cards with their
existing identities and Stop handles where available. Prior child activity
outside the retained transcript is omitted. Exact-ID lifecycle events and later
tool updates still reach the restored cards. A process exit or terminal outcome
retires the work from this live snapshot. Older renderers understand the workflow
rollup; the subagent snapshot is an additive field interpreted when supplied by
the host.

Child output is routed by session ID. While a conversation is being reopened,
only IDs announced by an explicit spawn count as children; without that rule,
Codex's own parent replay was read as child output and a reopened Codex
conversation stopped showing its history.

## The card, and why it looks like this

- **One header for both kinds:** icon (a robot or the workflow glyph), kind
  ("Subagent" or "Workflow"), name, step dots (workflows only), status, time,
  and a chevron. The two cards used to be built separately, and each dropped a
  different part of its header depending on state and provider. Both now use
  one blue accent, with a warning triangle on failure; a separate colour for subagents was one more
  meaning to learn and carried no information.
  The live workflow row in the shared strip shows its icon, full name, dots
  and clock. The count above conveys ordinary running state, while the row
  shows a pause, attention or stale status when applicable. Needs attention
  takes precedence over the two-minute stale label.
- **Closed by default, with a chevron only when there is something to open.**
  The earlier workflow card said everything it knew, all the time: on a phone
  the same run was drawn three times and the pinned copy took half the
  screen. Nothing appears under a header until it is opened, and a card with
  nothing inside yet (a Claude subagent in background) has no chevron.
- **The same status words everywhere:** running, paused, done, failed,
  stopped, in background. “In background” means a launch was reported but no
  task outcome was observed. Internal labels such as "final workflow update" and "No agents
  reported" are gone.
- **Tokens inside the card, and only when there is something to count.** The
  header says what the run is, whether it is running and for how long. A workflow
  leaves a zero count out; a subagent card shows the count the agent
  reported, even zero. Counts use the same compact form as the context
  popover's ledger (1.48K, 288K).
- **The result reads like a reply.** It uses the message renderer and
  sanitizer and the conversation's copy button. The CLI sends the result, the
  last event and the pause message as separate fields, and the card keeps
  them apart: an event line is never shown as output. An older host that
  merged those fields gets no output block rather than a guess.
- **Time is the only live signal.** Nothing blinks or pulses. The wire cannot
  prove an agent is alive (one captured run kept every agent at zero tokens
  throughout and sent one revision twice), so a pulse on a local timer would
  show motion that did not happen. The clock uses the provider's time when
  there is one, and the app's own measurement only while it watches the run
  live; a reopened conversation shows the provider's time or none, never an
  invented one. A running workflow with no new frame for two minutes says "no
  update for 2 min" when it does not need attention. A settled “in background” subagent has neither a clock
  nor a staleness warning; it makes no claim that work is still running.
- **At most three dots in a long workflow's header.** Eight dots crowded the
  header, most of all on a phone. Up to four steps, every dot shows. Past
  four, it shows three: the current step (else a failed one, else the first
  unfinished one) and its neighbours, shifted so a step at either end still
  shows three, or the last three once every step is finished. An ellipsis
  marks each side where steps are hidden. The dots never wrap. The name wraps
  in an open strip row and is shortened in a closed transcript report. The full
  list stays inside the card.
- **Find opens a closed transcript card, and only one that can open.** With every card
  closed, a Find hit inside a result was hidden again by the card's
  one-second refresh. Find now opens the card through the card's own open
  state, as it does for a collapsed tool row, and only when the header is
  expandable, so it can never force open a card that then cannot close.
- **A workflow's card stays where the run started.** Replay parses workflow
  frames on the replay rail too, so the card is rebuilt at its original place,
  and a completion repair updates that entry instead of appending a new one.
  Before this, finished runs piled up above the message box on every reload.
- **Controls only where the CLI offers them.** Grok's workflow commands offer
  Pause, Resume and Stop. The native Stop button appears on a workflow or
  subagent card when the host has confirmed a live control target. A workflow
  roster or an activity row inside a subagent has no separate Stop button.
- **A live workflow is listed above the message box.** A workflow keeps
  running after the turn ends, and a card in the transcript scrolls away with
  its controls. The pin sits inside the composer, so the scroll-to-bottom and
  previous-prompt buttons move up with it instead of covering it. A run that a
  view learned about from a replay, which is how a phone joins a
  conversation, is listed too.

### The live workflow card

- **One live strip.** The composer has a single card for workflows, running
  background commands and subagents with a confirmed live task or child lifecycle
  after their parent turn ends. The card starts closed with a count and
  the names of the work. A workflow waiting for the person gets an attention label
  and priority in the summary. Opening shows a row for each in start order.
  The workflow row opens its own steps, agents and supported controls. A
  command's name takes the person to the step in the conversation. Stop for
  background commands and eligible subagents lives in the strip when the host supplies a token. Codex and Claude Code use native AIR shell tasks, Muse uses its native shell tasks, and Grok can stop commands whose host terminals are confidently attributed.
- **One transcript trace.** While a workflow runs, the transcript shows the
  workflow icon and “Workflow *name* started · live below”. The line does
  not open. When a workflow finishes, its strip entry disappears and the
  original transcript card becomes a closed report. The strip disappears
  when all its work has settled.
- **One marker, one colour vocabulary.** The header dots and agent rows use
  9 px markers, and the stepper uses 14 px rings. **Green** means done, **blue** means
  the current step, a **grey** ring for what comes next (dashed when the
  state is unknown), a warning triangle means failed, and a **grey** ring with a stroke means
  stopped. Before, the steps used text glyphs of different widths and no
  colour, so they did not visibly match the coloured dots in the header.
- **The process on top, as rings on a track.** An open card draws its steps
  in their own band under the header: a ring per step, green filled for done,
  a blue ring for the step in progress, a hollow grey ring for what comes
  next and a neutral warning triangle for a failed one, with the track green up to the step
  in progress. The step in progress is bold, a stopped one struck through.
  Drawn as a row, the steps read as the first item of the agent list rather
  than a picture of the run. A long run folds like the header dots: the step
  in progress and one either side, the rest in a "+N done" ring before them
  and a "+N" ring after, so at most five slots share a phone's width. A ring
  whose step has a group below is a button that opens it and brings it into
  view; a step not started with no agents has no group, so its ring is only a
  marker. The closed header keeps its small dots.
- **Agents grouped under their step.** Below the stepper each step is a
  heading with its marker and agent count. A step that finished successfully
  folds to one line with its count, state, time and tokens (each when known);
  a failed, stopped or cancelled step with agents stays open, as does the step
  in progress; a step not
  started with no agents appears only on the stepper, so a long run does not
  fill a phone with empty headings. A row shows only what its label adds to
  the step above it (`verifier-1`, not "Verify / verifier-1"), because a label
  alone does not always say which step it ran in. An agent whose phase names
  no single declared step goes in a last "Other" group, never a guessed one.
  A step's time is shown only when the card saw the step start and finish,
  measured on the run's own clock. A provider that declares no steps (Muse)
  gets no stepper and no groups, just the agents. Agent names are in regular
  weight, with state and tokens muted on the right; an agent that is blocked
  or waiting on a permission stays orange, because that one needs the person.
- **A Grok JSON result** that has no known human-facing field now shows as a
  JSON code block instead of no Output at all.
- **A reopened Grok workflow sits after the row that launched it.** Grok's
  replay can report the run before the "Creating workflow" row, so in 4.13.2
  the finished card could land above it. The card is now placed after the
  launch row whose run id matches; names are not used, because a later launch
  can reuse one.


## Where the code lives

| File | What it does here |
|---|---|
| [src/acp.ts](../src/acp.ts) | `acpClientCapabilities` (the opt-ins above); `handleSessionUpdate` routes child sessions to `childStream` and a backend's `workflowUpdate` to the lifecycle listener |
| [src/acp-dispatch.ts](../src/acp-dispatch.ts) | `isForeignSessionUpdate`, `childStreamFromRoute`, `isSubagentLifecycleUpdate`, and the hidden-wake check |
| [src/acp-backend.ts](../src/acp-backend.ts) | `BackendUpdate`, including `workflowUpdate` and `notice` |
| [src/codex-backend.ts](../src/codex-backend.ts) | `normalizeCodexUpdate`: native subagent events to a synthetic tool call |
| [src/claude-backend.ts](../src/claude-backend.ts) | `normalizeClaudeUpdate`: subagent hand-back, `Workflow` launch receipt, task-notification notice |
| [src/claude-workflows.ts](../src/claude-workflows.ts) | `ClaudeWorkflows`: matches task events to the launch, seeds steps from the script, infers step states |
| [adapters/muse/projection.mts](../adapters/muse/projection.mts) | projects Muse's `workflow` items into `session_info_update._meta["muse/workflow"]`, and `subagent` items into subagent cards; hides the launch and hand-back rows |
| [adapters/muse/child-activity.mts](../adapters/muse/child-activity.mts) | subscribes to each subagent's session and pages its history, live and on reopen, tagging what it relays with the card's tool call ID |
| [src/muse-backend.ts](../src/muse-backend.ts) | lifts that metadata into `workflowUpdate`, and routes tagged child activity to its card |
| [src/run-progress.ts](../src/run-progress.ts) | `parseRunProgressUpdate`, `workflowControlCommand` |
| [src/workflow-state.ts](../src/workflow-state.ts) | `readWorkflowCompletion`: a Grok run's finish from its state file |
| [src/sidebar.ts](../src/sidebar.ts) | the live and replay listeners that emit `subagentUpdate`, `runProgress` and `childStream`; `controlWorkflow`; `refreshWorkflowCompletions` |
| [media/webview-helpers.js](../media/webview-helpers.js) | `isSubagentToolCall`, `subagentLabel`, `cleanSubagentOutput`, `parseSubagentTaskResult` |
| [media/chat.js](../media/chat.js) | `makeDelegationHeader`, `addSubagentCard`, `applyChildStream`, `renderDelegationResult`, `applyWorkflowProgress`, `renderWorkflowSurface`, `renderWorkflowTranscript`, `syncWorkflowPin`, `windowWorkflowDots`, `windowWorkflowSteps`, `renderWorkflowGroups`, `workflowPhaseStates`, `workflowOutputText`, and Find's `revealFindMatch` |
| [media/chat.css](../media/chat.css) | `.delegation-*`, `.subagent-card`, `.workflow-*` |

## How to verify

**Offline, in `npm test`:**

| Test | Covers |
|---|---|
| `test/delegation-cards.dom.test.ts` | the shared header, chevrons, clocks, two-minute staleness, the dot window, Find, Muse's hidden tool row |
| `test/provider-delegation.test.ts` | each provider's captured frames through its normalizer; the Codex handshake through the installed adapter's parser |
| `test/provider-delegation.dom.test.ts` | the same captures drawn on desk, phone and after a reopen |
| `test/claude-workflows.test.ts` | reading the script's `meta` block without running it, ID matching, step states |
| `test/run-progress.test.ts` | the workflow parser |
| `test/run-progress-card.dom.test.ts` | workflow steps, agents, reports and controls |
| `test/run-progress-lifecycle.dom.test.ts` | a real Grok capture, and completion repair from the CLI's state file |
| `test/workflow-replay.dom.test.ts` | a cold reopen keeps one card at the run's place |
| `test/subagent-mux.dom.test.ts`, `test/subagent-replay.dom.test.ts` | Grok child output routing, and a Composer-agent replay |

**Live, before a release.** These start the real CLIs with real sign-ins,
spend model usage, and are never part of `npm test` or CI:

```sh
npm run smoke:acp                                         # Codex, Claude Code, Muse Code
npm run test:live -- --only=subagent,subagent-composer,workflow   # Grok
```

Among their other checks, these runs ask for a trivial subagent (Grok, Codex,
Claude, Muse) and a trivial workflow (Grok, Claude, Muse), check the wire and the
parsed progress, then drive the real desktop app and record what it drew. The evidence lands in
`.verification/acp-smoke/<run>/`. There,
`<provider>-render/render-report.md` (Grok: `grok-render/render-report.md`)
shows every card closed and opened, with its header, steps, agents, result,
copy control and token line; `render-report.json` has the untruncated text,
and `desktop-wire.jsonl` the real messages. A model that declines to delegate
is reported as INCONCLUSIVE, not as a pass. A person reads the render report
before shipping: the scripts check that a card exists and finished, or that
Claude's background launch settled honestly without claiming an outcome.
A person still judges whether it reads well. See [TESTS.md](../TESTS.md) for every assertion and for
`npm run smoke:render`, which reruns only the desktop part.

**When a CLI changes,** rerun the capture probe and compare with
[research/subagent-workflow-shapes.md](../research/subagent-workflow-shapes.md):

```sh
npm run compile
node research/subagent-workflow-shape-per-provider-probe.cjs <provider> <subagent|workflow>
```

Its logs are written under `research/subagent-workflow-shape-logs/`, which is
gitignored because the frames carry machine paths and account details.
