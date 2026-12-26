# Run a prompt on a schedule

A routine sends the same prompt to one project again and again, at the times you
choose. Use it for a summary every morning, or a check for outdated packages every
week. Each run is a new chat that you can open and continue.

## What you need

- **A connected agent** and **a project** in AFK Pilot.
- **AFK Pilot open and the computer awake** at that time. On a cloud machine
  nothing has to be open: the machine wakes up for the routine.

To open Settings, press the gear below the project list. In VS Code, press **+** in
the message box, then **Settings**.

## Try it

1. Open Settings → **Routines** and press **New routine**.
2. Give it a **Name**, for example "Morning summary".
3. Write the **Prompt**. This one is safe to start with, because it only reads:

   > Read the commits from the last 24 hours. Tell me in five lines what changed
   > and what looks unfinished. Don't edit any files.

4. Choose the **Project** and the **Model**.
5. Under **Cadence**, choose how often: **Every** 1 **days** **at** 09:00.
6. Press **Create routine**.
7. Don't wait until tomorrow. Click the routine to open it and press **Run now**.

   ![A routine opened in Settings: its prompt, project, model and cadence, and the last four runs with links to their chats](../screenshots/routine.webp)

Each run appears under its project with a name that starts with **[Routine]**. You
can also open it from the routine, with **Ran — open session**. The **Recent** tab
leaves routine chats out.

Two more prompts to try:

> Check our packages for security updates. List them with the risk of each. Don't
> install anything.

> Look at the TODO comments that were added in the last seven days. Which ones
> matter before the next release?

## Good to know

- **A run doesn't remember the last one.** Write "in the last 24 hours", not
  "since last time".
- **The first run.** A routine in days waits for its time. A routine in minutes or
  hours runs right after you create it. The shortest interval is 15 minutes.
- **Missed runs.** If the computer was off or asleep, or AFK Pilot was closed, the
  routine runs once when they are back, however many runs it missed.
- **Questions.** The chat starts in the mode you last chose for that agent. If that
  mode asks before a command, the run waits for your answer, and the next runs
  don't start in the meantime. You can answer from your phone.
- **Limits.** Every run uses your agent's limits, like a chat you start yourself.
- **Several windows.** VS Code and the desktop app share your routines. Each run
  still happens only once.

## Change, pause or remove it

Click a routine to open it. **Save changes** keeps your edits. **Pause** stops it
until you press **Resume**. **Remove** asks you to press again: **Remove for
good**. The chats of earlier runs stay.

The bars on each routine are its last 20 runs. A tall green bar ran, a short grey
one was skipped. "3/4" means that three of the last four ran.

You can do all of this from your phone too.

## If it doesn't work

- **"Skipped — Claude was not connected."** Connect that agent again in Settings →
  Providers. The message names the agent.
- **"Skipped — the project is no longer available."** Add the project to AFK Pilot
  again, or choose another one in the routine.
- **"Failed — the turn ended in an error."** Open the chat to see why. A common
  reason is that the agent ran out of usage.
- **"Interrupted — the app closed mid-run."** Press **Run now** to run it again.
- **Nothing ran.** Check that AFK Pilot was open and that the routine doesn't say
  **Paused**.
- **Your agent isn't in the Model list.** Only connected agents are listed.
