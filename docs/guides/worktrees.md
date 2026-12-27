# Give a chat its own copy of the project

A worktree is a second folder of your project, on its own Git branch. A chat that
works in one edits its own files and leaves yours alone. Use it for a risky change,
or to let two agents work on the same project at the same time.

## What you need

- **AFK Pilot 4.17.33 or later**, with **Coding** turned on: Settings → General →
  **Use this app for** → **Coding**.
- **A Git project with at least one commit.**
- To start one from a phone or browser: the desktop app or a cloud machine must run
  the agent. With VS Code, start the chat in VS Code.

To open Settings, press the gear below the project list. In VS Code, press **+** in
the message box, then **Settings**.

## Try it

1. Turn on **Worktrees** in Settings → General, under **Coding**. You do this once.
2. Start a **new chat** in a Git project.
3. Press the project button above the message box. Under **Where**, choose **New
   worktree**. In VS Code, **Where** is a button of its own. On a phone it is in
   the **Project** entry.

   <img src="../screenshots/worktree_where.webp" width="420" alt="The project button's menu in a new chat, with Project folder and New worktree under Where">

4. Send your first message. For example:

   > Replace the date picker on the booking page with a simpler one. Run the tests
   > and commit when they pass.

5. AFK Pilot makes the copy and the chat starts in it. The branch name comes from
   your message and starts with `afk/`. In the project list the chat has a branch
   icon.

AFK Pilot remembers your choice for this project. To go back, choose **Project
folder** in the next new chat.

### In VS Code, trust the new window

VS Code opens the copy in a new window, and may show **Restricted Mode** there.
AFK Pilot is off until you trust the folder. Click **Manage** in the banner, then
**Trust**. The chat starts by itself.

To trust all future worktrees at once, press **Trust the worktrees folder** in
Settings → General. AFK Pilot copies the path and opens **Manage Workspace Trust**,
where you click **Add Folder** and paste it.

## What the copy has

- The files from your last commit. Changes you haven't committed stay in your
  project folder.
- Your `.env` files, if Git ignores them. To copy other ignored files, list them in a file
  called `.worktreeinclude` at the top of the project, with the same patterns as
  `.gitignore`. Once that file exists, only what it lists is copied, so add your
  `.env` files to it too.
- No `node_modules` and no build output. Ask the agent to install what it needs.

In the desktop app and on a phone, **Files** and **Changes** show the copy while
you are in that chat.

## Bring the work back

The work is on a normal Git branch. Pick one way:

- **With a pull request.** Open **Changes**, describe the change and press **Commit
  and push**. Then press **Create pull request**. It opens as a draft on GitHub.
  GitHub must be connected in Settings → Providers.
- **Without one.** Open a chat in **Project folder** and paste, with your branch
  name:

  > Merge the branch afk/replace-the-date-picker into main and run the tests.

## Move a chat you already have

Open the chat's **⋯** menu → **Continue in a new chat** → **Continue in a new
worktree**. The new chat knows the earlier conversation, and you can move your
uncommitted changes with it. This is on the computer only.

## Remove a worktree

Settings → General → **Existing worktrees** lists them. Close the chat that uses
one, then press **Remove**. The branch stays. The folder can only go when
everything in it is committed.

## If it doesn't work

- **You don't see Where.** Check that Coding and Worktrees are on, that the project
  is a Git project, and that the chat has no messages yet.
- **Your message came back in VS Code.** The new window was not trusted in time.
  Trust the worktrees folder as above, then send the message again.
- **"Commit or move the uncommitted changes before removing this worktree."**
  Commit them in that chat first.
- **"The worktree folder is missing."** Choose **Recreate the folder from the
  branch**, or continue in the project folder.
- **You also see branches that start with `afk/helper-`.** Those come from
  [subagents that build](run-another-agent.md).
