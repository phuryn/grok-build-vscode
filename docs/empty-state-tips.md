# Tips on the empty screen

The first empty chat with a connected agent offers a setup card for app purpose
and reveals detail choices after a coding purpose is selected. **Done** or
sending a message saves the selected choices. Sending a message without
choosing a purpose keeps the current preferences and dismisses setup. On an
empty chat after setup, the welcome screen can show one tip about something
you have yet to set up.

There is never more than one, and there is none once nothing is left to say.

## What it can suggest

| | Shown while |
|---|---|
| Connect another agent (names supported agents you have not connected yet) | At least one supported agent is not connected |
| Agents can message each other | Active agent supports messaging. For Muse Code this requires a reported version of 1.4.25 or later and workspace trust. Other machines appear in the tip when linked for Remote control |
| Run another agent as a subagent (names the agents you connected) | Coding mode, and the active agent can use the agent tools. With one agent connected, it asks you to connect another and opens Settings → Providers |
| Add the Product Engineering skills | Coding mode, and none of the packs is added. Opens Settings → General → Coding at the skills |
| Continue a chat with another agent | Two or more agents are connected |
| Set up a routine | You have none |
| Continue on your phone | This machine is not linked |
| Get the phone app. Opens afkpilot.com/mobile in your browser | This machine is linked |
| Read replies out loud | Read aloud is off |
| Voice control | Voice is not set up |
| Mention a file with `@` | Always |
| Turn on worktrees | A new chat for a Git project in Coding mode with Worktrees off. Opens Settings → General → Coding at the Worktrees switch |
| Start it in a worktree | A new chat for a Git project in Coding mode with Worktrees enabled. Selects **New worktree** in the composer |
| Open two conversations side by side | VS Code, the desktop app and computer browsers over Remote control (fine pointer); hidden on phones |
| Hold Shift when dragging from the Explorer | VS Code only |
| Paste a screenshot | Fine-pointer devices |

Tips that open a control or a page link straight to it. The others show the action in bold.

The guides behind these tips: [messages between chats](guides/agent-messages.md),
[another agent as a subagent](guides/run-another-agent.md),
[the skills](guides/product-engineering-skills.md), [routines](guides/routines.md),
[your phone](guides/phone.md) and [worktrees](guides/worktrees.md).

## The rules

**Only what you haven't done.** Each tip states the condition under which it is
worth saying, and every one of those reads something the app already knows. You
will not be told to connect an agent you have connected, or to set up routines
you are already running.

**Once a day, at most.** A tip that has appeared today does not appear again
until tomorrow. The list is short, so without this the same two or three lines
would come round every time a conversation ended.

**✕ means not today.** It hides that tip until tomorrow. It is not a permanent
refusal, and there is nothing to undo.

**Taking it retires it.** Clicking the link is different: you have been where it
pointed, so that one does not come back at all.

**Silence when it would compete.** No tip while the screen is still starting or
loading, and none while an empty state already has something for you to do —
signing an agent in, or adding a project folder.

**It runs out.** When everything applies to you, or you have seen them all
today, the slot is simply empty and the screen is what it always was.

## On a phone

The pool is smaller, because some advice cannot be taken from where you are
standing. Turning on or starting a worktree, continuing on your phone, getting the
phone app and Explorer drags all need the computer running the extension, so a
remote client never offers them. Connecting an agent appears remotely only when the host supports
remote sign-in for it, and screenshot pasting is hidden on touch devices.

What a phone can see: connecting supported agents (when the host permits remote
sign-in), agent messaging, running another agent as a subagent, the Product
Engineering skills, continuing with another agent, routines, read aloud, voice, and
file mentions.

## End-to-end encryption notice (until 2027-01-01)

Separate from the daily tips, an announcement banner in the empty chat tells you
that Remote control messages are end-to-end encrypted (with the lock icon) where
no header **Encrypted** indicator is shown — VS Code, the desktop app, and
encrypted remote phone/narrow layouts where the header hides the indicator.
Dismissing it is permanent (stored in `welcome-tips.json` on the host, or
`localStorage` in a browser) and it expires automatically on 2027-01-01.

## Where the state lives

Two small files under `~/.grok/client-state/`, machine-wide:

- `welcome-tips.json` — tips retired by being taken.
- `welcome-tips-shown.json` — which tip appeared on which day. Only today is
  kept; yesterday has no reader.

Delete either to start over. AFK Pilot doesn’t report which tips you saw. A linked
phone and the desk share one list because they are the same person. One link says
where it came from: **Get it** in the phone app tip opens
`afkpilot.com/mobile?src=desk_tip`, so the site can count the visits that tip brings.
