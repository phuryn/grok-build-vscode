# Run another agent as a subagent

The agent you are talking to can give part of the work to another agent you
connected. Codex reviews what Claude wrote. Mistral writes the tests while Grok
fixes the bug. You stay in one chat, and the other agent reports back there.

The app sometimes calls them *helpers*, which means the same thing.

## What you need

- **AFK Pilot 5.2.2 or later.** Subagents from other agents arrived in 5.2.0.
- **Coding turned on.** Settings → General → **Use this app for** → **Coding**.
- **Two connected agents.** Connect them in Settings → Providers.
- **To build something:** a Git project with at least one commit.
- **For an independent review:** Codex 0.180.0 or later.

Any of the seven agents can start the others. Muse Code needs version 1.4.25 or
later, with **Trust workspaces** on, which is its default.

To open Settings, press the gear below the project list. In VS Code, press **+** in
the message box, then **Settings**.

## Try it

1. Open a **new chat** in your project. A chat that you started in Knowledge
   work can't do this.
2. Ask for what you want and name the other agent. Paste one of these:

   > Let Codex review the change you just made. Fix what it gets right, and tell
   > me where you disagree.

   > Have Mistral write the tests for src/checkout.ts. Check them before you
   > merge them.

3. The first time in a project, the chat asks a question such as **Let Claude
   use your other agents as helpers?** Choose **Yes, in this project**.
4. Watch the panel above the message box. It says how many are running. Open it
   to see the agent, its model and the time. **Stop** ends that one only.

   ![The chat with two subagents running: Codex reviewing and Mistral writing tests, each with its model, time and a Stop button](../screenshots/subagents_running.webp)

5. When one is done, its line in the chat becomes a card that says
   **reported**. Open the card for the result, the changed files and the task.
   Your agent reads the report and carries on without you.

   ![A finished Codex review: the card shows the problem it found, and below it Claude says what it fixed](../screenshots/subagent_reported.webp)

You can do all of this from your phone too, including the question and **Stop**.

## What your answer covers

- **Yes, in this project** covers every subagent in this project, in this chat
  and in later ones, on this computer.
- **No, Claude does it alone** covers the rest of this chat. A new chat can ask
  again.
- A chat where you turned all questions off doesn't ask. That mode is called
  Auto accept, Bypass permissions, Allow all or Auto approve, depending on the
  agent. Claude's Auto mode and Muse Code's Auto-review still ask.

## What the other agent can do

| You ask it to | It works in | It can |
|---|---|---|
| **Build**: write, fix, change | Its own copy of the project, on its own Git branch, from your last commit | Edit files and run any command there without asking you |
| **Read**: find, check, explain | Your project folder, with your uncommitted changes | Read and search. It can't change your project |
| **Review independently** (Codex only) | Your project folder, with your uncommitted changes | Open files, nothing else. It sees the task and not your chat |

### When it builds

Nothing reaches your project until your agent merges the branch, and your agent is
told to check the work first. The card shows the branch name, which starts with
`afk/helper-`. The branch stays in your repository after the merge, so you can
look at it, or delete it when you no longer need it.

The separate copy protects your project files, but it isn't a sandbox. The commands
run on your computer.

### When it reads

Codex can also run commands, inside its own read-only sandbox. Claude, Grok,
Mistral Vibe, Muse Code and DeepSeek can read and search files, but they can't run
commands. Antigravity gets a list of the project's files and can read them. None of
these can run `git diff`, so your agent is told to send them the changes they should
look at.

Antigravity needs version 1.6.4 or later of its own program to read. An older one
can only build.

### When it reviews

Only Codex can do a review that starts fresh, without your chat. A Codex chat can
ask for one too. If you ask another agent for a review, it works as a reader.

## Which one do you want?

| You want to | Use |
|---|---|
| Get one task done by another agent, with the result in this chat | This guide |
| Tell something to a chat you already have open | [Messages between chats](agent-messages.md) |
| Move the whole chat to another agent | Pick that agent's model in the model picker when the chat is idle |
| Use more of the same agent | Ask it for its own subagents: "Use two subagents for this". They show as cards too |

## If it doesn't work

- **Your agent says helpers are available in Coding mode, or that it has no such
  tool.** Turn on Coding, then start a new chat.
- **Your agent does the work itself.** Name the other agent and the task. If it
  still doesn't, add: "Use AFK Pilot's start_helper tool."
- **It says you asked it to work alone.** You answered **No** earlier in this
  chat. Start a new chat.
- **It says review needs a newer Codex.** Update Codex in Settings → Providers.
- **It refuses to start a build.** In Plan mode an agent can only start readers
  and reviews. Leave Plan mode first. A build also needs a Git project with a
  commit.
- **The other agent doesn't see your latest changes.** A build starts from your
  last commit. Commit first, then ask again.
- **Tests fail in the build because packages or keys are missing.** The copy has
  only the files in Git. It has no `node_modules` and no `.env`. Tell your agent
  how to install what the tests need.
- **The card says Declined requests.** The subagent asked for something nobody
  can approve there, such as a sign-in or an answer from you. Open the card, then
  give your agent what was missing.
- **It stopped when you closed the chat.** Subagents belong to the chat that
  started them. They stop when you close that chat's tab or pane, press Stop in
  that chat, or quit the app. What a build had done stays on its branch.
- **Your agent says it reached a limit.** Four can run at the same time, and an
  agent can start 20 between two of your messages. Send a message to go on.
- **You want to be asked again.** There is no button for this yet. Delete the
  folder `.afk-pilot/helpers/consent` in your home folder, and every project asks
  again.

How the cards work for each agent's own subagents and workflows:
[Subagents and workflows](../subagents-and-workflows.md).
