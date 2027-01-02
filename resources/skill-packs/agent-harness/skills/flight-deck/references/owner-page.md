# The owner's page: how to run it

`SKILL.md` § The owner's page says what the page is for and its rules. This file is the mechanics: the data, publishing, the loop, and the file to use in a session without the Artifact tool.

## The data

The page (`assets/owner-page.html`) shows one initiative: its status, the owner's items and the saved answers, all from its database and nothing else.

**`status/current`**: one document, written by the agent, a projection of `STATUS.md`.

```json
{
  "percent": 55,
  "milestones": [
    {"name": "Prototype", "state": "done", "duration": "5 h"},
    {"name": "Sign-in and data", "state": "done", "duration": "7 h"},
    {"name": "Version 1", "state": "done", "release": true, "at": "2026-10-24T15:20:00Z"},
    {"name": "Billing", "state": "now", "duration": "4–5 h", "eta": ["2026-10-25T17:00:00Z", "2026-10-25T18:30:00Z"]},
    {"name": "Custom domains", "state": "next", "duration": "3 h", "eta": "2026-10-27T09:00:00Z"},
    {"name": "Version 2", "state": "next", "release": true, "go": true, "duration": "30 min", "eta": "30 min after your go"}
  ],
  "see": [
    {"title": "The pricing page, on dev", "link": "https://dev.example.com/pricing"},
    {"title": "Checkout, on dev for you to try", "eta": "2026-10-25T18:30:00Z"}
  ],
  "done": ["Sign-in with Google works on phones too"],
  "now": ["A failed card gets a clear message"],
  "next": ["The choice of a domain provider"],
  "updated": "2026-10-25T14:10:00Z"
}
```

**The owner sees the short view first**: how many things need them, the phase, when everything is built, what they can see, and their asks. The phases, the three lists and the board open under "More".

- **`milestones`** are the plan's own phases, not tasks. The page counts them itself ("Phase 3 of 4: Billing"), so never write that line. List them in the plan's order. Without any, it shows the text in `phase`, such as "Planning".
- **`go: true`** marks a phase that starts only on the owner's go, such as a release. It isn't counted, nor in the time until everything is built, since only the owner knows when it starts. Its `state` becomes `now` once the go is given.
- **`release: true`** marks a release that changes the app: a phase's, or a follow-up's. Place it after the phases it carries. It isn't counted as a phase. Add `go: true` while it waits for the owner's go. Once it is reviewed, tested and serving in production, set `state` to `done` and `at` to the time it went live: the row then says "In production since" that time, "Reviewed and tested". The page works out each finished phase's words from the release after it: "Released" or "Built, not released yet". A phase that went live without a release of the app, such as new guide pages, takes `at` itself and reads "Live since" that time.
- **`see`** is what the owner can look at: a preview, a before-and-after page, a proposal. With a `link` they can open it now; with an `eta` it is coming. At most three. Remove a line once they have reacted to it or it is out of date.
- **`done`, `now` and `next`** are at most three lines each, in the owner's terms. A line says what the phases and the board don't; leave a list out, or the board, rather than repeat a phase's name. `done` is what landed since the owner last looked, not a changelog: replace its lines, never append.
- **`percent`** draws the bar.

Write the document when a milestone changes or a line stops being true, not on every step. It needs no republish. Write the whole document with `set`, never `merge`, which keeps fields you meant to drop.

**Then check what the owner sees:** save the document you wrote and run `node <skill dir>/scripts/owner_headline.cjs <status.json>` with the `TZ` environment variable set to the owner's zone (`TZ=Europe/Warsaw node …` in bash, `$env:TZ = "Europe/Warsaw"` first in PowerShell). Fix every warning, and read the headline as the owner would. Run it from the installed pack's folder, so it carries the current rules. It speaks for a page published from that pack's template: republish an older page first (below).

**A milestone's `duration` and `eta` are all the timing you write; the page does the rest.** `duration` is a length of time in plain text, never a date, a state or whom it waits on: the plan's estimate while the step is ahead ("1–1.5 h"), how long it took once done ("2 h"), nothing for a wait such as the owner's test. `eta` is when a step will be done, on every step not done yet: one time, or `[earliest, latest]` when unsure. A step without one shows "No ETA yet" to the owner. Write it in ISO 8601 with an offset, as your clock gives it: `Z`, `+01:00`, `+0100` or `+01`, with a `T` or a space before the time and any fraction of a second. `updated` takes the same form. The page shows these times in the viewer's own time zone, with "today" or "tomorrow" where it fits, whatever clock the agent's machine runs on (a cloud machine's is often UTC). It shows "Done" for a finished step (or, with release rows, the words above) and "Late" once a step's latest time passes, kept current while the page stays open. Text that isn't such a time shows as written, so "30 min after your go" works too. Move an ETA before it goes late.

**`board`** is an array on a status document: `[{"title": "…", "column": "next", "note": "…"}]`. Keep 5 to 10 key work items, not every task and not the owner's asks. `title` is required. `column` is `next`, `now`, `blocked` or `done`; an unknown value shows under Next. The page lists at most 10 of them, grouped as Now, Blocked, Next and Done, in the order written; a group with nothing in it is left out. `note` is one line: why blocked and on whom, or the evidence it is done. A card blocked on the owner says so in its note, and the ask itself is an item in `items`, where they can answer it. Rewrite the array in place, like done/now/next; never append a history.

**`items/<id>`**: one per thing that needs the owner. The agent writes it.

| Field | Holds |
|---|---|
| `kind` | `decision`, `task` (something only they can do) or `gate` (a go/no-go on a one-way door) |
| `group` | `now`, `decide`, `gate` or `later` (needed before a later milestone). Anything else shows under `later`. Work that will reach the owner but needs nothing yet is not an item; it is a `next` line in the status |
| `title` | the ask, in a few words |
| `what` | what you need from them, in their terms. Paragraphs split on a blank line; `[label](https://…)`, or an address alone, becomes a link, as in a status line or a board note |
| `steps` | for a task, exact steps: what to open, what to click, which file or setting a value goes into |
| `link` | where: the page or dashboard it happens in |
| `why` | why only they can do or decide it |
| `rec` | your recommendation, in one or two sentences |
| `options` | for a decision: `[{"id", "label", "note", "recommended": true}]`. The recommended one is preselected |
| `after` | what you do once they answer |
| `order`, `updated` | sort order within the group; when it was added ("25 Oct") |

**`answers/<id>`**: written by the page when the owner presses Save. It has the same id as its item and holds `{at, note, choice}` for a decision or `{at, note, done}` for a task. Until you delete it, the item shows the saved answer in its form with "Saved <time>". There is no other state: no "read", no "replied".

**An answer outlives its item unless you delete both.** Deleting an item doesn't delete the answer saved under the same id, and orphaned answers pile up unseen. Delete them in the same write.

## Publishing (where the Artifact tool exists)

1. Copy `assets/owner-page.html`. Change the `<title>` and the `<h1>` to the project and the initiative ("Acme: billing"), so the owner can tell its pages apart. Change nothing else.
2. Publish it with `capabilities: {db: {}}`. By default, everyone signed in who can open the page reads every document, people with Contributor access and up write and delete, and Viewers and Commenters never write (Claude's artifact runtime docs, read `2026-10-25`). So share the page only with people who may read every item on it.
3. Write `status/current` and the first items with the artifact's database tool in one batch, after publishing. With nothing for the owner yet, write the status alone. Never put them in the HTML.
4. Send the owner the link. On first use, ask them to save one answer, then quote it back, so they know Save works.
5. Keep the URL in `STATUS.md`, as the line `Owner's page: <link>`. Put it in every chat message that mentions the page.

**Each initiative has its own page**, so its link always shows the same work. Publish a new one from the current `assets/owner-page.html` when an initiative starts, and leave the shipped one's page as its record. Republish a running page to its own URL when the file here has changed; the database survives.

**Update an older page's data before you republish it.** This page reads only `status/current`, so a status kept in `status/<area>` moves there first. Mark each phase that waits for the owner's go with `go: true`, or its time counts as building time. Mark every release that already shipped with `release: true` and its `at`, or work that is live reads "Built, not released yet". A finished go that wasn't a release, such as a pilot, takes `release: false`.

**A page that still holds several initiatives is split.** Until it is, each session takes only its own initiative's answers from it.

1. Stop the initiative's scheduled check: its prompt names the old page.
2. Consume its saved answers on the old page (§ The loop). Never copy an answer.
3. Publish its own page, with its `status/<area>` as `status/current` and its open items.
4. Put the new link in `STATUS.md` and in the check's prompt. Keep the old link in RESUME until step 5 is done, so a session that takes over still reads the last answers there.
5. Check the old page's answers once more, before deleting anything there. The owner can save answers between the first check and publication, even on items already copied. Consume each as before and make the same change on the new page: an answered item goes, and a gate or an undone task stays, with any condition added to its `what`. Then delete the initiative's items from the old page at once.
6. Start the check again, and send the owner the link.

Never republish the old page from this file: it stays as the record of what shipped. An `OWNER.md` that several initiatives share is split the same way; the initiative whose `STATUS.md` it sits beside goes last, because its new file takes that name.

## The loop

**Check for answers** at the fixed points in `SKILL.md`. Read the whole `answers` collection. An answer leaves it once you have recorded it, so what is there still needs handling. Never filter by `at`: it comes from the owner's own clock, which may run behind yours.

**For each answer, in this order:**

1. **Record it.** Write the decision in the product's decision log (who chose, what, the date, the note's substance). Put whatever work it creates into `STATUS.md`'s QUEUED, and the reasoning into `LOG.md`, with the answer's id and `at`. An answer whose id and `at` `LOG.md` already holds (recorded by an earlier check whose delete didn't land) is not recorded or queued again: go to step 2.
2. **Delete the item and its answer together**, in one batch write, each pinned to the `version` your read returned (the database tool's `if_version`). If the owner saved again after your read, the batch writes nothing, and you read again. **Where the answer doesn't close the item, delete only the answer** (below).
3. **Then act**, from your records, not from the page. On a gate, only once the go is in chat.
4. **Confirm in chat** in one line: what you recorded and what happens next. The page never carries a reply.

**A run with no chat** (a scheduled pass, below) does steps 1 and 2 as written and stops there: step 1 has queued the work, and it does none of it. Its confirmation goes into `STATUS.md`, for the next session to repeat in chat. Nobody can type a go there, so it never passes a gate, and it never builds or publishes a page.

If the answer raises a new question, delete the answered item and add a new one. Don't edit the old one into a conversation.

**A saved answer closes a decision, a tick closes a task, and only a go typed in chat closes a gate.** So a note on a gate, or on a task saved with `done` false, leaves the item on the page. Record the note, answer it in chat and delete only the answer (pinned the same way). A condition they set goes into the gate's `what`, so the go is asked against it.

**An answer in chat closes the item too**, and a gate only when it is the go. Record it the same way and delete the item. An item left open after the owner answered it elsewhere goes stale.

**When an item stops needing them**, delete it, and its answer if there is one: you found a way to do it yourself, it was overtaken, or they did it without saying.

## A scheduled check without a session

Where the harness has a scheduler (cron, the operating system's task scheduler, or the harness's own), schedule a pass in the initiative's folder for the hours no session is running. Keep the page URL, the schedule and the pass's prompt and output files in `STATUS.md`, so a fresh session finds the check and can stop or replace it. One pass at a time, and none while a session is working on the same initiative.

**The pass is a session with no chat.** It loads this skill and runs § The loop as that section says for a run with no chat. Its prompt goes in a file passed on stdin, never as an argument, where a shell would expand its quotes and backticks:

```text
Apply the flight-deck skill. Read STATUS.md first. Then check the owner's page at <page URL>
following its references/owner-page.md, section The loop, for a run with no
chat. Do none of the work an answer creates. Never call the Artifact tool: no page is built,
published or republished from here.
```

**In Claude Code** (observed `2026-11-06`, Claude Code 2.1.319): a headless `claude -p` run has the Artifact tool, and ArtifactData and ArtifactComments as deferred tools it loads through ToolSearch. With `--allowedTools ArtifactData` it can read a page's answers. The default and `dontAsk` permission modes deny every database write, a delete included, allowed or not. A write asks for an approval nobody can give in a headless run. In `auto` mode the write works. With `Skill` in `--tools` the run lists the installed skills, this one among them. This command works end to end with its prompt read from stdin.

```bash
claude -p --permission-mode auto --permission-prompts none --strict-mcp-config --tools "Skill,ToolSearch,Artifact,ArtifactData,Read,Edit" --max-turns 30 --output-format json < <the prompt file> > <the output file STATUS.md names>
```

`--tools` is the run's whole tool set (ArtifactData was missing unless Artifact was listed too, so the prompt forbids it); `--strict-mcp-config` leaves out the account's other connectors; `--permission-prompts none` denies at once whatever would wait on a prompt. Where auto mode isn't available (a model or an organization without it), the run starts in a mode that denies the writes, file edits included, so the pass consumes nothing: don't schedule it there. Judge a pass by its output file, not its exit code: `is_error` true, or any entry in `permission_denials`, means it didn't finish, and the next session checks the page itself. A run stopped by `--max-turns` exits non-zero; don't retry it on failure, since the next scheduled pass continues. The `delegation` skill's Claude Code reference has more on what a `-p` run loads and why its permission mode is always passed.

## Without the Artifact tool: the same page as a file

In a session where the Artifact tool does not exist (Codex, Cursor, a plain repository), keep `OWNER.md` beside the initiative's `STATUS.md`, shaped the same way:

```markdown
# What I need from you
Phase 3 of 5: billing · 55% done · Running: checkout, in review, ETA 25 Oct 18:00–19:30 CET · 2 things wait on you

## Your decisions
### Plan names for the pricing page
What I need: … Why only you: … I recommend: A.
Options: A. Starter / Pro (recommended) · B. Free / Builder
Your answer:
```

A file has no viewer's clock, so write each ETA in the owner's time zone and name the zone. The owner writes under "Your answer:" and saves; you read it at the same fixed points, and the same consume rule applies: record it, delete the ask's section, act, confirm in chat (a run with no chat records and deletes only). Answered asks never stay in the file, with two exceptions where you clear only the answer: a gate stays until the go is typed in chat, and a task until it is done.
