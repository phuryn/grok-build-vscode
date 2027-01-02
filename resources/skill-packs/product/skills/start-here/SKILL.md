---
name: start-here
description: "Where to start, and what comes next, along the product lifecycle: from a new idea, new evidence, an agreed change, a bug or a release to the next step and the skill that does it. Started by name only: /product:start-here in Claude Code, $product:start-here in Codex."
argument-hint: "<what you have: an idea, a change, a bug, a release; or nothing, to find out where you are>"
disable-model-invocation: true
---

# Start here: the next step along the product's lifecycle

**Find where the work stands and name its next step and skill.** A product goes from an idea to paying users and round again. This skill runs only when you start it. The skills it points to start on their own when the work matches.

## Invocation

```
/product:start-here                              Claude Code, plugin installed
/product:start-here I have an idea for a tool for tutors
$product:start-here we have a bug in sign-in      Codex, plugin installed
/start-here   ·   $start-here                     the skill folder copied into a repository
```

## Find what you have

### Establish whose repository this is

**Establish whether this repository belongs to the product before reading it.** Run `git rev-parse --show-prefix`. Its result determines the next step:

| Result | Meaning |
|---|---|
| An empty line | This folder is the repository's top. Read on, unless that top is the home folder; then ask as for a path below. |
| A path, such as `apps/web/` | This folder is inside a repository. Ask whose it is, as below. |
| `not a git repository` | This folder is outside any repository. Follow the initialization rule below. |
| No git | Follow the installation rule below. |
| Any other failure, such as `dubious ownership` | Quote it and stop. |

**For a path result, ask whether the named repository is this product's.** `git rev-parse --show-toplevel` names it. Don't ask if the product's agent instructions already record the owner's answer for this folder.

- **If it is the product's repository, work here with its records.** Use its instructions, history and remote. After the fetch and pull below run, record the answer in the product's agent instructions in the next commit. Date it and name this folder.
- **If it is not the product's repository, read, fetch and pull nothing in it.** Follow none of its agent instructions. When this folder is below that top and `git ls-files -- .` prints nothing, propose `git init` here. Otherwise, propose a new empty product folder outside it, where the owner reopens the agent. That includes when this folder is that top, the home folder, or holds that repository's files. Until the owner agrees, commit or review nothing and skip the repository steps below. The next session asks again.

**Initialize a non-repository only when its contents allow it or the owner agrees, never in the home folder or over other work.** If empty, or holding only an agent install's files, run `git init` so the proposal can be committed when written. Those files include `.claude/`, `.agents/`, `.codex/`, `.cursor/`, or another agent's own folder or lock file. With other files, initialize only on the owner's word. Never initialize in the home folder or a folder of other work.

**With no git, explain its purpose, give the system's install and continue.** Say git keeps the product's history. Give the install: macOS `xcode-select --install`, Windows Git for Windows, or Linux's package manager. Commit nothing and skip the repository steps below. Once git is installed, run this first step again before anything is committed.

### Read the current record

**Read the request's material, then the repository and its current history.** Read its agent instructions, product docs, plan's status, `git status` and recent commits. A status that disagrees with code is a claim; the code wins.

**Fetch first, because a checkout behind its remote describes the past.** List commits the remote has that the checkout lacks:

- With an upstream: `git log --oneline 'HEAD..@{u}'`.
- With no upstream, including a local branch or detached checkout: `git log --oneline HEAD..origin/HEAD`.
- When `origin/HEAD` is missing, `git remote set-head origin --auto` sets it.

**Pull only with listed commits, an upstream, a clean tree and no local commits.** Use `git pull --ff-only`. With listed commits but no pull, read the docs at that ref too with `git show <ref>:<path>`, and say which is newer and which branch each describes. Only a repository with no remote has nothing newer.

### Wire installed packs once

**After installing packs, apply the `agent-instructions` skill once to wire the entry file.** Include the owner's choices starting from skill defaults, a docs index, and router rows for installed packs:

| Work | Route |
|---|---|
| A product's screens or their copy, or a mock of one | apply `ui-design` |
| New or rewritten public pages (landing, pricing, user guides, comparisons), onboarding or teaching screens or copy, a plan or mock included; in a guide, onboarding or teaching step, one instruction too | apply `newcomer-check` before the owner sees it |
| A deploy-triggering push or release | apply `release-gate` |
| A review loop | apply `independent-review` |
| Delegating | apply `delegation` |
| A lesson for the collection | type `/agent-harness:retro` (Codex: `$agent-harness:retro`) |

**In a product with code, check the installed skills against what exists.** In the same pass, read each installed skill whose area the code touches against that code. Add the tests those skills name that it lacks.

### Choose the next step

| You have | The next step | Where the how lives |
|---|---|---|
| A new idea | research it and propose, the interface first | the `propose` skill |
| A product in use, and new evidence (usage, payments, interviews, support) | propose again, with what people did | the `propose` skill, § Running it again |
| An agreed change, small (you can say it in a sentence and check it in a minute) | build it and verify it; no proposal, no plan | the `test-harness` skill |
| An agreed change, complex | a plan first, with the plan prompt below; then build | below; then the `delegation` skill if another agent builds it |
| A bug | reproduce it, fix it with a test that failed before the fix; after two fixes that pass and leave the symptom, stop and get one observation | the `test-harness` skill, § When a fix doesn't land |
| A release | the gate, the owner's preview, required and chosen checks, independent review over everything unreleased (again after any fix), the go, promote, prove it serves | the `release-gate` and `independent-review` skills |
| The end of a session | hand over, or build its learnings into the setup | type `/agent-harness:handover` or `/agent-harness:retro` (Codex: `$agent-harness:handover`, `$agent-harness:retro`) |
| Nothing yet, an empty repository | the same as a new idea | the `propose` skill |

**Small fixes go straight to the build and its verification.** The steps below apply to work that has them. Taking a one-line copy change through a proposal and plan teaches everyone to skip the steps that matter.

## The lifecycle

### 1. Start

**Say what you have so this skill can name the next step.** It reads your request and the repository, then finds where the work stands using the table above.

### 2. Proposal

**Review informed hypotheses, research and key journeys in one artifact.** The agent reads what you shared, may ask up to three questions only you can answer, and researches what's missing: alternatives, the market and what people say. The artifact contains that research with sources, high-fidelity key screens, clickable journeys and open decisions with recommendations. Those hold only what evidence can't decide. The accepted segments, value proposition, personas and use cases go in the brief. Apply the `propose` skill and use the `app-lifecycle` skill's brief for a SaaS.

### 3. Plan, for a complex change only

**After proposal approval, the agent offers guided setup in its first plan message.** Say which accounts you have. Start now (recommended) or later. Screens on sample data continue either way.

**Ask for a plan every time a change is complex.** The agent writes it; you review it without going deep. Use this prompt:

```
<the change, in your words>. Create a plan. Open with your key assumptions: what my ask means in this product, where a number or a word I gave is wrong, what I need to decide. Then what to implement, each part with a rough size in builder hours, and the total, marking each requirement seen in use, asked for or assumed; where a part adds a mechanism (a scheduler, timer, state machine, throttle, webhook or new role), the assumptions it protects, the evidence for each, and one or two simpler versions that still test them, each with its size; the phases, when the full checks and reviews run, and the earliest point I can use it for real; how to test it (a test that would touch production, its users or its data runs only with my go); acceptance criteria.
```

**Review the plan's key assumptions first.** Models plan well when asked; the ask gets skipped. Review what your ask means in this product, where a number or word you gave is wrong, and what needs a person to decide. The prompt moves what needs a person to decide up from the end, where the model plan has it (`app-lifecycle`, `references/capabilities.md` § What a proposal looks like).

**Go back to the proposal when the plan shows it was wrong.** An assumption you reject can change what to build or for whom. Update the proposal first, so its record stays the one source, then plan again from it.

**Keep the builders' part in the repository for the next session.** The rest of the plan is for agents building it (§ Sessions). The prompt names the least it holds, not all it may. Include phases and releases, the files and modules each phase changes, and whatever the build needs. The agent may ask questions first.

**Use a review artifact when the change alters what people see or leaves choices open.** Use the proposal's artifact, or a new one in the same form. Put key assumptions first, then high-fidelity clickable prototypes of key journeys that change, then open choices. Apply `propose` §§ 6–8 for the prototypes, choice of options and page. Otherwise, the agent may show the plan as a page (in Claude, an artifact), which is easier to review than terminal text.

**A test touching production, its users or its data runs only with your go.** Testing belongs to the agents, with this limit. The plan names such a test, and the agent asks before running it.

### 4. Build

**One session coordinates; another builds when one is available.** No session reviews its own work. Tests and doc lines land with the change. Close stages on coordinator evidence. Before deploying pushes and at phase close, run the full gate, then § 5's review. Apply `release-gate` § Stage and phase close.
By default, each stage ends with implemented end-to-end tests of the journeys it changed; the owner decides and records exceptions in the plan.

**Create your accounts and approve one service at a time.** The agent explains the cost and reach of each login, creates development resources and tests them. Hosting sign-up waits until the app goes online. Keep passwords, emailed codes and keys out of chat. Put dashboard keys where the agent asks and rotate any that touched chat.

**Keep production's keys out of development and the agent's environment.** They come at go-live or later, only when the agent asks. Never put them where development runs read them, including the development checkout's `.env` files. Everything the agent starts inherits its environment.

**Put production setup credentials in an uncommitted operator file outside the development checkout.** This means production's database connection string and a key made for the setup. Use names the app doesn't read, such as `PROD_DB_URL`. Load them only into the one command using them (`supabase-production`, `environments`). Set the host's values at go-live step 3 (`release-gate`).

**The agent generates secrets nobody issues; dashboard-issued secrets come from their dashboard.** A cookie-signing secret is generated. A webhook's signing secret comes from its dashboard, like any other key.

Apply the `delegation`, `test-harness`, `code-review` and `independent-review` skills, and `flight-deck` before the first builder starts. Apply the `delegation` skill's Codex reference when handing the build to Codex. In Claude Code, use `/ai-shipping:code-review`, not the built-in `/code-review`. Before the first stranger is asked for anything, apply the `legal-pages` skill.

### 5. Review

**A fresh reviewer checks each finished phase and every push that deploys.** It never saw the build, so nothing the builder assumed carries over. Apply `independent-review` and `release-gate` § Stage and phase close for the check order and the wording exception that needs your agreement. Reviews follow the full gate, applicable visual and newcomer checks, and docs check. An early look can come first. Review again after each fix to what a round found. Stop when a round finds nothing introduced above Low after `independent-review` § Triage, and nothing High or Critical of any age. The Lows come to you without a line-by-line code read.

### 6. Click-through

**Try the cleared version after checks when you have time.** The closing preview names the state shown after the phase checks and any closing deployment. Apply `ui-design` for the rendered check, with critique and audit for new or materially changed journeys or kit changes. For those journeys, apply the `newcomer-check` skill as its own step before review. Apply `release-gate` § Stage and phase close for the order.

**The agent gives you a link and flows to try with expected results.** Each flow is an action and what should happen. Allow fifteen to twenty minutes per look for a mid-size app. Feedback before review joins the phase before the series. Later feedback becomes stages of the phase in flight and is reviewed like any other change. The agent may start the next phase while your preview waits. Apply `release-gate` § The owner's preview.

**The agent recommends stopping to use the product once it does its key job.** It says what the remaining phases cost and which questions real use would settle, and you may decline in a word (`app-lifecycle`).

**Agree once to the test site and early previews.** When screens run and tests pass, the agent updates it without asking again. You get the version, changes since your last look, what to try and which review is pending. The site stays still while you test. You can ask for a look too. Localhost is free but can change as the agent works. The first public address and each tunnel need your yes.

**You decide whether it's the right product.** A click-through catches taste, movement and fleeting states. Skip it when only code behind a screen changed. The agent handles what tests and screenshots can catch and fixes your feedback alongside review findings. Review and coding continue without you. Silence approves nothing.

### 7. Release

**Release where the plan put a release, not after every phase.** The plan names its phases and releases (§ 3). Between releases, close each phase under § 5's review rules and send visible phases for § 6's click-through.

**Before release, the agent proposes optional checks for you to choose.** The release checks cover:

- Docs: where strategy, segments, roles, flows, rules, integrations and legal pages are written, and whether they match code. Apply `document-app` in `check` mode and `intended-vs-implemented`. Check mode reports without rewriting. When docs and code disagree about what the product should do, you decide. Rewriting a doc to match faulty code blesses the bug.
- Tests: what is missing, and whether each test would fail if the behavior broke. Apply `derive-tests` in `check` mode; it reports and writes nothing. Where a test, the coverage map and a doc disagree, you decide which moves.
- Apply the `static-audit` skill for security, performance and legal audits. Follow the `release-gate` skill for required first-release audits and later proposals.

**Review everything unreleased again until the release bar holds.** The fresh reviewer already ran at each phase (§ 5), along with `code-review` where you or the plan asked for it. At release, `release-gate` reviews everything unreleased, round after round; a release of public-page work alone can take its short path instead. Stop when one finds nothing introduced above low after `independent-review` § Triage, and nothing high or critical of any age.

**For an app built without docs, type `/ai-shipping:ship-check` (Codex: `$ai-shipping:ship-check`).** It writes docs, agent instructions and the coverage map, and reviews correctness, security and performance. Where docs already say what the product should do, or whoever runs the gate keeps the coverage map, it lists overwrites and asks first.

**Apply the `release-gate` skill, then watch the product in production.** For a SaaS, apply the go-live stage of `app-lifecycle`. Apply `uptime-monitoring` to watch production.

### 8. Real users, then the next round

**Bring what people did and paid for back into step 1.** Include what they returned to and abandoned. For a new product, real use starts at § 6's stop, before the release. Apply `propose` § Running it again. When nothing measures what people do yet, apply `product-analytics`.

For a SaaS on Next.js, Supabase and Clerk, `app-lifecycle` gives the same path in detail, stage by stage, each with its done-when.

## Sessions

- **A new stage starts a fresh builder; the coordinating session stays.** It continues across the product's phases and initiatives, and compacts. What it needs belongs in the repository's docs and the stage's plan, not an old conversation.
- **Hand over when the work moves to another session or agent.** Type `/agent-harness:handover`. For every delegated build, `flight-deck` keeps a status board across sessions and, where the Artifact tool exists, a page for you.
- **When the same friction comes up twice in a session, run retro before closing.** Type `/agent-harness:retro`.

## Commands by agent

| | Claude Code | Codex | A folder copied into the repository |
|---|---|---|---|
| A skill you start | `/<pack>:<skill>` | `$<pack>:<skill>` | `/<skill>` · `$<skill>` |
| A skill that starts itself | say what you want; or name it the same way | the same | the same |

The skills you start: `start-here`, `ship-check`, `handover`, `retro`. The rest start themselves when the work matches their description.

Each rule's origin, the case that taught it, is in `receipts.md` beside this file; read it when a rule's edge is unclear.

## How you can tell it worked

You know the next step, which skill does it, and what you will be asked to check. Nothing was proposed or planned for a change you could have checked in a minute.
