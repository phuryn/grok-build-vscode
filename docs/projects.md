# Projects

A project is a folder. It needs no `git init`, no manifest and no marker file. Your
agents work inside it, chats are grouped by it, and a [routine](guides/routines.md)
runs in one.

## Add a project

**Add project** — the `+` above the project list, or the button on an empty
rail — offers the choices below, plus **From recent work** when available.

| | You give it | It makes |
|---|---|---|
| **New project** | A name | `~/AFK Pilot/<Name>` |
| **Import a folder** | A folder | Nothing — it records the one you picked |
| **Clone from GitHub** | A repository URL | `~/AFK Pilot/<repo>` |

Machines set up before this changed keep using `~/Grok Build` as that folder,
and nothing moves — splitting your projects across two places to improve a
folder name would be a poor trade.

Which choices appear depends on where you are. At the computer running AFK
Pilot, **Import a folder** opens the operating system's folder picker.
Naming and cloning work from anywhere, because you supply a name or a URL
and the computer running the extension decides where it goes.

If there is only one choice, the button does it directly.

On the desktop and on a linked phone or browser opened from the device list,
**From recent work** appears at the end of **Add project** when there are
recent projects to add from the desktop, including skipped ones.

## New project

Type a name. The destination appears underneath as you type, and the folder is
created when you press Create.

`~/AFK Pilot` is where it goes — the same folder the desktop app uses for its
first-run project. It sits directly in your home directory on purpose: on macOS
that location is not privacy-protected the way Desktop, Documents and Downloads
are, so creating it raises no consent dialog, and it stays easy to find in Finder
or Explorer.

You can move the folder afterwards. Nothing tracks it by location beyond the
project list, and you can remove and re-add it from wherever you put it.

Some names are refused, and the form says why:

- anything with `\ / : * ? " < > |`, because those cannot be in a folder name;
- a name ending in a space or a dot, because Windows silently strips those and
  you would end up looking at a folder you did not name;
- Windows device names (`CON`, `NUL`, `LPT1`, and the rest), with or without an
  extension;
- a name starting with `.`, which would hide the folder rather than create it.

## Import a folder

Your operating system's picker opens, and the folder you choose joins the project
list.

What happens next differs by app, and deliberately:

- **Desktop** switches to the folder you added and starts a conversation there.
- **VS Code** adds it to Projects and nothing else moves. Adding a
  second folder to a single-folder VS Code window converts it to a multi-root
  workspace, which restarts the extension host and takes running conversations
  with it — so the Explorer, the open folder and every live session stay exactly
  where they were.

## Clone from GitHub

Cloning is available in every mode. The form is one field: type to filter the
repositories this machine can see, or type a URL / `owner/repo` and clone that.
The folder name comes from the repository — `https://github.com/you/project`
becomes `~/AFK Pilot/project` — and is shown before you commit to it. A name
that is already taken asks for a different folder.

**GitHub is a connection**, like Grok or Codex. Settings → Providers shows
whether this machine is signed in and as whom. Connect from that row, or from
the clone form: Connect with the GitHub CLI is the main action, a token is the
quieter advanced path under it. Public URLs still clone without signing in.
When a saved sign-in has stopped working, the form says GitHub is not connected
(or needs reconnecting) and offers the same connect choice, and the list fills
once you have signed in. A listing that fails while GitHub is still signed in
shows its error in place of an empty list.

A pasted token is an advanced option on both the Settings row and the clone
form, not a competing control. It is sent once to `gh auth login --with-token`
and never stored by us; `gh` owns it after that. Do not put a token in the
clone URL.

Closing the clone form cancels an in-flight `gh` login. Reopening starts the
choice again — a `projectSetup` frame naming a waiting login does not reopen
the form.

**Credentials are git's own.** Whatever you already have set up — a credential
helper, an SSH key, `gh auth login` — is what authenticates. Public repositories
need nothing at all.

### When a private repository fails

Prompts are disabled during the clone on purpose: without that, git blocks
waiting for a username at a terminal that is not on screen, and the form would
hang instead of telling you anything. So a private repository you are not signed
in for fails quickly, and the form offers the next step:

- **Sign in to GitHub** runs `gh auth login` **and then `gh auth setup-git`**.
  At the computer that is a terminal: answer the questions, finish in the
  browser it opens, then try the clone again. From a phone or browser it is
  the same two-step device-code flow the agent connect card uses: first a
  choice (CLI, or a token), then a short code and a button that opens
  GitHub in a new tab. The form stays open so you can Clone again when it
  finishes. The second command is the
  one that matters and is easy to miss: `gh auth login` asks whether to
  configure Git and lets you say no, which would leave the clone failing
  exactly as before. `gh auth setup-git` wires the CLI into Git either way,
  and running it twice is harmless. Nothing here writes a token; `gh` owns
  the credential.
- If the GitHub CLI is not installed, the button instead offers to install it
  and names the exact command first — `winget install --id GitHub.cli -e` on
  Windows, `brew install gh` on macOS, `sudo apt install gh` on Debian/Ubuntu.
- If neither the CLI **nor** a package manager to install it with is on the
  machine — a Mac without Homebrew, or Windows without winget — no button is
  offered, because it would run a command that is not there either. The message
  points at [cli.github.com](https://cli.github.com) instead.

### Why signing out of `gh` may not seem to change anything

If you already had credentials, `gh auth logout` will not necessarily stop
clones working, and that is not a bug. On Windows, Git usually authenticates
through **Git Credential Manager**, which keeps its own token in the Windows
Credential Store. Git asks that helper, not `gh` — so signing out of `gh` leaves
Git exactly as it was. The same is true anywhere Git has a credential helper or
an SSH key configured.

Which is worth knowing for the opposite reason too: **you may never need the
GitHub CLI at all.** It is offered as a way out of a failure, not a requirement.

GitHub answers a private repository you cannot see with "not found" rather than
"not allowed", so a repository that exists but is invisible to you and a typo in
the URL look identical from outside. That is why the message mentions both.

For anything that is not github.com, the failure is reported as git described
it — `gh auth login` cannot help a GitLab or Bitbucket sign-in, and offering it
would send you down the wrong path.

## Telling them apart

The `⋯` on a project row offers **Set color** and **Set icon**. The colour tints
the project's mark; the icon is the mark itself — ninety-five to choose from,
grouped by what projects tend to be (Shapes, Build, Work, Talk, People, Play),
with a search over their names and the plain folder at the top to go back to
none. After a pick you are back in the menu, so you can set both in one go.

Both belong to the project rather than to the machine you set them on, so a
project looks the same in VS Code, in the desktop app, on a Cloud machine and on
your phone. The mark is drawn everywhere the project is named: its row in the
rail, the chip above the message box, the project switcher, and the title above
the file panel. The same project always shows the same glyph — that is the
point of it.

## Recent

Use **Recent** for chats across folders ordered by activity and **Projects** to
browse the project tree, including archived projects.
Narrow browser windows start in Recent. Wide screens and
VS Code start in Projects. Your last choice is remembered on the device.

Recent shows up to 50 chats active in the last 30 days across folders the host
can list, newest first. A chat sent through AFK Pilot moves up immediately.
Chats started in a terminal appear after the next 45-second poll and provider
listing. Recent excludes automated runs and shows eligible pinned chats first,
followed by **Recent sessions**, a single newest-first list. With nothing pinned
the list has no heading.
Projects and History, including History search, hide runs marked as automated by
Claude Code, Codex or Grok. You can still open a hidden run from a link. It
appears in those lists while open, or for as long as you keep it pinned or
renamed. Recent skips marked runs even when pinned. If the host cannot read
the marker, the chat stays visible.

**Clear all history** keeps open chats and hidden automated runs. It can delete
older chats, including those outside the 30-day window. Pinning or renaming a
run makes it visible and subject to clearing like any other chat.

The agent leads each row, with its status badge. Below the title are the project's
mark, name and time since last activity. Within a project group the title and
time share one line. Worktree chats show their parent project.

On desktop, phones and browsers, press the Search icon in the rail header to
open the field. Recent searches every eligible chat in the 30-day window by
its displayed name or project name, newest first, with matching eligible pins
first. VS Code and linked devices on older hosts filter the rows they
received. Projects keeps the folder tree and filters its
visible chats. Both tabs share the same search text. Clear it to close the
field and restore the usual list.

On desktop, phones and browsers, **New session** starts in the open
conversation's project. The project button above the message box lets you
switch before the first send. The text you typed moves with you; attachments stay
with the chat you left. On a phone, tap a project in the sheet to switch and
close it. The current project comes first, followed by up to three recent
projects and **All projects** for search. With five or fewer projects, the
sheet lists them all. If the host offers **Where**, choose **Project folder**
or **New worktree** before you pick a project. The sheet stays open after
you choose where to work.

The rail's fallback project picker opens as a page on a phone and as a menu
elsewhere. Once an empty chat shows its project controls, they stay visible and disabled
while it starts on its first message or its first worktree prompt is being prepared.
With no available open project or on an older
host, choose from the project picker. Type a project name or folder path to
filter, and press Enter to start in the first available match.

In the desktop app, **Recent projects to add** and **New work in N projects**
appear above the rail footer in either tab, there and on a phone or browser
opened to that desktop from the device list. X closes the desktop welcome card
or the rail review and keeps the offer; so does Escape inside the card or the
dialog, and browser Back in the dialog. If you start a chat while the welcome card is open, it can appear
again on a later welcome screen. **Add** skips the projects you leave
unticked in the offer, and **Not now** skips them all, until they see new
work. The desktop and linked device share the reviewed list and every
decision; open the review on each device where you want it, and ticks stay on
that device until you press Add. Adding from
a linked device puts the folders in Projects in the background.

## Removing a project

The `⋯` on a project row offers **Remove**, which takes it out of the list and
leaves the folder alone. Nothing on disk is deleted, ever, by removing a project.

Projects you have finished with can be **archived** instead: they drop out of the
main list but keep their conversations, and routines scheduled against them keep
running.

## Where projects come from

A project is a folder you chose. In VS Code that means: the folder VS Code has
open; a folder you created, cloned or added; and any folder you pinned,
coloured, gave an icon or archived. A folder is never a project just because an
agent ran there — benchmark runs, scripts and other tools drive the same agents
and leave the same history behind.

When this arrived, AFK Pilot added once the folders you had sent a message in
through it (from VS Code, the desktop app or your phone) in the previous 30
days. After that a folder joins Projects only when you say so:

- **Add, create or clone** a project as above.
- **"Add notes to Projects?"** — the first time you send a message in a
  conversation whose folder is not a project, a small strip above the message
  box asks. **Add**, **Not now** (for this conversation), or **Never for this
  folder**. You can answer from your phone too. The setting
  `grok.askToAddProjects` stops the question altogether.
- **Recent** — a conversation's `⋯` offers **Add to Projects** when its folder
  is not one (not on a row found through Recent's search).

**AFK Pilot: Rebuild Projects from recent activity** (command palette) forgets
what that one-time pass added and runs it again with the same 30-day rule. It
leaves everything you chose alone — added, created and cloned folders, pins,
colours, icons, archives and your "Never for this folder" answers — and touches
nothing on disk.

The desktop app and Cloud machines already list only the folders they have open.
On first launch the desktop app opens **My First Project**. After chat setup,
**Recent projects to add** lets you choose which projects from your recent
work to open. You can remove the default project whenever you like.
