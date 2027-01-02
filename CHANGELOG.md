# Changelog

## 5.8.0 — 2027-01-02

**Calmer phone screens, and one word for a chat.**

### Changed

- On a phone, your chats fill the screen: start one from the box at the bottom, go back with the arrow, and find Projects, Machines and Settings in the ⋯ menu.
- Menus, questions and the setup steps have fewer lines and boxes, and what you selected is grey in every theme.
- The ring shows your weekly limit where the agent reports one. Tap it for the context and the other limits.
- The app says "chat" everywhere instead of session or conversation, and History is now **Chats in this project**.

### Fixed

- A photo you add while a new chat opens goes into that chat.
- After you sign in to an agent again from your phone, the waiting chat starts that agent by itself.

## 5.7.0 — 2027-01-02

**Update AFK Pilot on your own server from your phone, and a calmer phone.**

### Added

- When AFK Pilot runs on your own Ubuntu server, update it from your phone: tap **Update now** above the message box or in **Settings → About**. It waits for running work to finish, then restarts and reconnects.

### Changed

- Your first chat opens before other agents refresh their models and history. After an AFK upgrade, Antigravity updates in the background on all platforms, as does Grok on Linux and macOS.
- On a phone, New session shows the new chat at once and keeps the previous one hidden. The message box opens at its final height.
- A question you skip in a Grok chat shows as skipped, not as text meant for the agent.

### Fixed

- Your computer or server notices when its connection for remote control has silently died, and reconnects.
- Text you type while a new chat opens survives a reload, and it can't reach the chat you were leaving.
- Connecting an agent for the first time no longer says that your sign-in expired. After a cancelled or failed sign-in you can try again.
- On a phone, the setup questions' **Back** and **Done** no longer cover the choices.

## 5.6.9 — 2027-01-01

### Fixed

- When you sign in to an agent from a phone, the sign-in dialog closes by itself after you come back from the sign-in page. A sign-in that failed meanwhile says so.

## 5.6.8 — 2026-12-31

### Fixed

- On a phone, a new chat shows its model and mode in the message box right away. Before, you had to tap the box first.
- Opening a chat no longer flickers. The previous chat's messages go away at once, no start screen or changing status line appears in between, and on a phone the keyboard stays closed.
- A message sent to Grok while it was working no longer shows Grok's own instructions around your text after you reopen the chat.
- In the phone's Project sheet, projects keep their places while the sheet is open.
- After installing Codex from AFK Pilot, changing `grok.codexCliPath` takes effect right away.

## 5.6.7 — 2026-12-31

**Your chat opens before the background work, and a phone switches project in one tap.**

### Changed

- On a phone, switch to a recent project with one tap in the Project sheet. Use **All projects** to search the full list.
- When AFK Pilot starts or a chat reopens, that chat goes first. Reading other agents' history, cleanup and usage checks wait for it, for a few seconds at most.
- AFK Pilot spends less time looking for installed agents when it starts or opens a chat.
- Claude chats without subagents skip loading subagent history.

### Fixed

- On a phone, the project row above the message box shows the full project name and where the chat runs, with a folder or branch icon. Only a name too long for the screen is shortened.
- If you switch chats while one is loading, finishing the earlier load no longer switches you back.

## 5.6.6 — 2026-12-31

**Less CPU while an answer streams.**

### Changed

- While an answer streams, AFK Pilot uses about 40% less CPU in our test. New text appears about eight times a second instead of with every block, and the first words still show at once. The icon beside the working label turns in small steps.

### Fixed

- If an agent writes after its turn ended, its last words no longer disappear when you send the next message at that moment.

## 5.6.5 — 2026-12-31

**Closed chats open with their messages in place, and one set of grays in light mode.**

### Changed

- Open a chat whose agent was stopped after an idle hour and read its messages right away, while the agent starts. The latest history then replaces them in place. The copy stays in memory, up to 12 MB for all chats, and goes when AFK Pilot closes.
- Light mode uses one light gray for round buttons on touch screens and a lighter gray for secondary buttons.

### Fixed

- If a chat fails to reopen, its messages and draft stay together. Send retries that chat. A late approval or answer stays with the chat that asked.
- On a phone, a stopped chat asks you to reopen it before switching agents, forking or editing. Changing agent settings during a load no longer freezes the transcript.
- **Ask agent to pull** stands out from its card on a phone.
- In a light VS Code theme, the cards under Connect an agent are outlined, as in dark.
- After you update a cloud machine from its chat, the notice stays until the machine is back and says the page reconnects by itself.

## 5.6.4 — 2026-12-31

**Tag any chat with `@`, and clearer tool names.**

### Added

- **Closed chats in the `@` list.** Type `@` for your eight most recent chats, open or closed, or part of a title to search this computer's history. A closed chat reopens in the background when your agent sends it a message; tagging it alone starts nothing. On other linked computers, only open chats are listed.

### Changed

- Tool names from connectors and MCP servers read as words, such as **Gmail: search threads**. Point at one to see its exact name.
- While a tool runs, the line at the bottom shows only the total time, such as **19s total**.
- Selected rows, panels and chosen answers use neutral grays in the light and dark themes. Links, main buttons, tags and file names keep their color.

### Fixed

- An `@` typed while a chat is still opening shows its list once the chat is ready.
- A chat with agent messages waiting for **Run message** stays loaded, so the messages are no longer lost when you open other chats.

## 5.6.3 — 2026-12-30

**Press Enter while a chat opens, and a shorter skill menu.**

### Changed

- The skill and command menu shows one line per entry, with the best match first. Point at an entry to read its full description.

### Fixed

- In VS Code and the desktop app, a message you send while a new or reopened chat is still opening goes out by itself when the chat is ready. Before, Enter did nothing until then. Edit the message or press Escape to cancel. If the chat opens with a different agent, model or permission mode than you saw, the message stays in the box.

## 5.6.2 — 2026-12-30

**Artifacts for Claude, skills anywhere in a message, and chat lists without the automated runs.**

### Added

- **Skills inside a sentence.** Type `/` anywhere in a message to Claude Code, Codex, Antigravity, Muse Code or Mistral Vibe and pick a skill, as in Grok Build. Commands such as `/compact` are still offered only at the start.
- **Artifacts in Claude Code chats.** Claude can create and update artifacts on your Claude account, as it does in the terminal. It asks before it publishes, unless you turned approvals off. If you turned artifacts off in Claude's settings, they stay off.

### Changed

- Projects and History hide automated Claude Code, Codex and Grok runs, such as `claude -p` and `codex exec`. Recent already did. Runs you pin, rename or have open still show. Nothing is deleted, and **Clear all history** keeps the hidden runs.

### Fixed

- **Keep computer awake** also covers work that keeps running after the agent's reply, such as background commands, subagents and workflows, for up to 8 hours after the chat was last active.
- **Clear all history** keeps every chat that is open when you confirm, including one open on your phone or one whose agent has stopped.

## 5.6.1 — 2026-12-30

**Quieter workflow and subagent cards.**

### Changed

- Workflow and subagent cards use a neutral background. Finished helpers show **done** and their duration when known. Pause or Resume sits beside Stop in the workflow row.

### Fixed

- An effort level picked while the agent is replying now shows on your other open screens too.

## 5.6.0 — 2026-12-30

**The chat list tells you which chats need you.**

### Added

- Recent, Projects and History show which chats need you, failed, finished or have a draft. A small ring beside the time means the agent is working. In VS Code, drafts show in History only. A linked phone sees these changes at once for every project in Recent.
- Filter **More models** by model or agent. Pinned models appear once. The first screen tells you which agents it found on your computer.
- Plain files show line numbers. In the desktop app, use Ctrl/Cmd+N for a new chat and Ctrl/Cmd+K to search chats.

### Fixed

- Codex chats reopen on the last turn’s model and effort, or on your newer choice. Before, a reopened chat could switch to the default model in your Codex settings.
- Change a chat’s effort between replies and every open view of that chat shows it.
- **Changed files** marks deletions in mixed Codex patches with D and includes their removed lines. A final newline no longer adds a phantom line to a diff.

## 5.5.0 — 2026-12-29

**Long desktop chats stay light, and you can press Enter as soon as the app opens.**

### Changed

- **Long desktop chats use less memory and scroll more smoothly.** In our Windows test after 80 turns, streaming the next answer took about a quarter of the CPU time and chat page memory it used before.
- The desktop app can use the Codex process for your chat to list past conversations, saving memory at startup.

### Fixed

- On desktop, press Enter as soon as you can type. Your message waits for the chat to open. If it can’t open, the text goes back in the box. If you switch chats first, the message stays in the original chat as a draft.
- When you steer a message into a running turn during an approval, question or plan review, the card tells you the agent will read it after you answer.
- Chats keep message times when you switch away and back. After a restart, you’ll see times we can match to the original messages.
- New Codex chats use the effort you picked for that model. Codex remembers a model you picked before restarting, with its effort. If that model is unavailable, the chat opens on its own model.
- The changed-files card counts completed edits and deletions and shows each file’s line counts when one edit changes several files. You can still preview a proposed edit.
- Claude’s models load after you connect, without having to pick Claude first.
- Command output no longer shows a terminal's colour codes as text.
- File approval cards shorten paths inside the chat folder. Hover for the full path. Paths outside the folder stay in full.
- The file tree skips `.git` and keeps files such as `.gitignore`.

## 5.4.1 — 2026-12-29

**Links in a command's output work.**

### Added

- **Open or copy a web link from a command's output.** Tap or click it in the command's card. Long-press or right-click it to copy only the link. With Grok, Codex and Muse Code it also works while the command runs. An address AFK Pilot can't read in full stays plain text, and so do links after the first 128 in one output.

### Fixed

- **An image an agent puts in its answer shows as a clean link.** It had a stray "!" in front. AFK Pilot doesn't load the image by itself.
- **The usage popup shows both limits** without scrolling when the chat is tall enough, and it stays inside its own chat.

## 5.4.0 — 2026-12-28

**Your phone can tell you when an agent needs you.**

### Added

- **Alerts on your Android phone.** The AFK Pilot [phone app](https://afkpilot.com/mobile) can tell you when an agent waits for your answer or approval, when a chat has finished, background work it tracks included, and when it fails. Alerts are off until you turn them on in Settings → Notifications in the app, and each kind has its own switch. An alert names the agent and what it needs, never your project, your chat or your code. Tap it to open the chat. This needs the next update of the Android app, and 5.4.0 on your computer.

### Fixed

- **A question shows once when you reopen its chat,** with the answer you gave. With Grok and Mistral Vibe it could show twice.
- **Text you typed for a question isn't lost** when the question closes while your phone is away, as long as the page stays open. You can move it to the message box.
- **The first-run screen has more room,** and its buttons no longer cover the choices when a phone keyboard is open.
- **Agents on a cloud machine are no longer told to avoid your API key.** The machine's own instructions sent them to a gateway you have no access to. That text is removed at start, and instructions you wrote yourself stay.
- **A prompt you were editing isn't lost** when the page reconnects while another chat is open.

## 5.3.1 — 2026-12-27

**Codex asks for your key on a card, and a reconnecting page says so.**

### Fixed

- **Codex opens the key card when you offer it a key** or ask how to give it one. It didn't know it could, so it explained other ways instead.
- **A page that is reconnecting says "Reconnecting".** The `.env` list, the key card and the row for a pasted key asked you to encrypt a chat that was already encrypted.

## 5.3.0 — 2026-12-27

**Keep your keys out of the chat, and mention another chat with @.**

### Added

- **Your agent can ask you for a key.** A card opens in the chat. You type the key there, it goes to the environment file, and the agent is told only its name and file.
- **A key you paste into a message is hidden before you send it,** when the app recognises it. You see its name, its file and a masked value, and you can change the name or the file. Send saves the key to `.env.local` or the file you chose, and the agent gets its name and file, not the value. This works for [many known key formats](docs/chat-secret-formats.md). Anything that only looks like a key is marked **Possible key**, and **Not a key** puts your text back.
- **`.env` files open as a list of keys.** At your computer you can show or copy one value at a time. From a phone or browser you see only the names, and you can add or replace a value over an encrypted connection.
- **Mention another chat.** Type `@` and pick a chat by its title, so your agent knows which one to write to.
- **Reset subagent approvals.** One button in Settings → General clears every "Yes, in this project", in Coding.

### Changed

- **Claude's questions are cards,** with the options to choose from, like the questions of Grok and Mistral Vibe.
- **An agent's reads and edits of an environment file no longer show its values in the chat.** The output of a command it runs, such as `cat .env`, or of a search over a whole folder can still show them.
- **Changes warns you when a commit would include a `.env` file,** and shows no diff for it.

### Fixed

- **Mistral Vibe finds the app's own tools.** It asked for keys in the chat, and started other agents in the shell.
- **A narrow browser window with a mouse keeps desktop sizes.** Phone and desktop sizes were mixed.

## 5.2.2 — 2026-12-27

**Reviewers on Antigravity can't change your files, and Claude's context meter counts from the first step.**

### Added

- **Two tips on the empty screen, in Coding.** One says that your agent can run another one as a subagent, and names the agents you connected. With one agent, it offers to connect another. The other one leads to the Product Engineering skills until you add some.
- **[Guides](docs/README.md)** to running another agent, the Product Engineering skills, messages between chats, worktrees, routines and your phone.

### Fixed

- **An Antigravity helper that only reads can't change files, run commands or use the network.** In a folder Antigravity trusts, only its instructions stopped it. This needs Antigravity 1.6.4 or later. With an older version it can still build.
- **Claude's context meter works during the first turn.** It showed 0 of 200K until the turn ended. It now shows how full the context is after each step, against the model's real size.
- **The card of a Claude subagent shows its answer,** not an internal note about where the answer went.
- **An exported chat includes what the helpers reported,** with their agent, model and declined requests.
- **Less work in the background with a long Codex history.** While the list of chats was open, the app had Codex read all of it every 45 seconds. With 1,200 chats that was several seconds of work each time. It now waits longer after a slow refresh: with that history, about 90 seconds.

## 5.2.1 — 2026-12-26

**Helpers, repaired after their first day.**

### Changed

- **A running helper shows once.** While it works, the chat has one line where it started, and the panel above the message box has its model, time, task and Stop. When it ends, the line becomes the card, with the result first. An agent's own subagents work the same way.

### Fixed

- **A Codex helper that only reads can't change your files.** In 5.2.0 only its instructions stopped it. It now runs in Codex's read-only sandbox, also on a Windows PC where Codex has none set up.
- **A helper goes on after a declined request.** It stopped there, often with "The agent ended the turn with cancelled."
- **A finished helper leaves no folder behind on Windows.** Your agent also got an error when it released the helper.
- **A helper's copy of the project stays while it holds a commit that is on no branch.**
- **DeepSeek can ask your other agents for help on a busy PC.** Its chats could start without the helper tools.
- **Search scrolls to a match inside a long card.**

## 5.2.0 — 2026-12-26

**Your agents can help each other.** Ask the agent you are talking to for help from another one you connected: "let Codex review this", "have Mistral write the tests". You keep one chat, and each helper shows as a card in it.

### Added

- **Helpers.** In Coding, an agent can start another connected agent on part of the task. A helper that builds starts from your last commit, in its own copy of the project on a separate Git branch, and your agent is told to check the result before using it. The chat asks first, and a yes counts for the whole project. A chat in Auto accept doesn't ask. What runs shows above the message box, with Stop.
- **Independent reviews.** A current Codex can review a change as a helper that only reads.
- **Product Engineering skills.** In Coding, Settings → General gives your agents skills for planning, building, reviewing and shipping. Add all the packs or choose some. The row says if an agent couldn't get them. They update with the app.
- **Create pull request** in Changes, for a branch you pushed to GitHub, other than the default one, with nothing left to commit. It opens as a draft. Once there is one, the button is **View pull request**.

### Changed

- **Clearer screens.** Each way to connect an agent says what it needs. A question with one choice no longer shows a Submit it doesn't need. Changes says what a commit takes. On a phone, names of tasks and devices get more room, and a switch in Settings answers on its whole row.
- **Cards and changed lines have no coloured left edge.** Words and signs say what they are.
- **A running workflow has Stop on its row.** Pause, where the agent supports it, is in its details.

### Fixed

- **A new chat whose agent can't start offers your other agents.** The model list was empty.
- **Enter no longer allows a command while you are doing something else.** An approval that arrives while you type in another field, have Stop selected or have just pasted leaves the keyboard alone.
- **Save and Commit on a phone say when they couldn't be sent** because your computer is reconnecting. They could stay busy.
- **Enter that picks a Chinese or Japanese word** in your own answer to a question no longer sends it.

## 5.1.1 — 2026-12-24

### Fixed

- **A first message sent while your phone reconnects goes to the agent you picked.** If that agent isn't available, the message comes back to the message box with the reason.
- **Auto accept stays with the agent you gave it to.** Picked while the phone was offline, it could carry over to the next agent you chose. A first message you sent under another mode never runs in a chat that is in Auto accept.
- **An access token you type in Settings stays there.** On a phone or in a browser, it could come back into the message box after a reconnect.
- **Answers to an agent's question behave after a reconnect.** One you are still typing is kept, and one already sent no longer returns to the message box.
- **Queued messages survive a restart.** Quit the app or reload VS Code, and they are back in the message box with their attachments.
- **Updating the Grok CLI stops only Grok's chats**, and they continue where they were. After a Grok, Codex or Claude update, a queued message waits until you send it.
- **A worktree chat names the right files** when your project is a folder inside its repository. A file you haven't committed yet reaches the agent too.
- **An empty chat you named is kept** when you open another one.
- **A new chat can switch agents** after its agent has stopped.
- **Muse Code connects on a computer that is still starting up.**

## 5.1.0 — 2026-12-24

**Mistral Vibe is the seventh agent (experimental).** Use Mistral 5 Flash and the other models in Vibe with the same chat, approvals and Remote control as the rest.

### Added

- **Install and sign in from Settings → Providers**, on the computer, from a phone or on a cloud machine. AFK Pilot downloads Mistral's own program from its releases and checks it before the first run. The computer opens Mistral's page; a phone or a cloud machine shows a link and a short code. If you already have `vibe-acp`, it uses yours.
- **Approvals with the diff.** Ask for approval, Accept edits or Auto approve, and a thinking level per model.
- **Trust this folder?** Vibe ignores a project's `AGENTS.md` and settings until you trust the folder. The chat asks when it finds them, once per project: its worktrees follow the same answer.
- **Questions and helpers.** Answer Vibe's questions in the chat, and see each helper it starts and what it was asked to do.
- **Go back.** Edit or rewind a prompt in the same chat, branch from a reply, or fork the chat. Before you rewind, it lists the file changes Vibe can still undo, and you choose.
- **Move a chat to or from Mistral Vibe** with the model picker, like the other agents.
- **Plan use in the context popup**, with a note when further use is billed.
- A message you send while Vibe works waits its turn, or use **Stop and send**. Vibe has no Plan mode.

### Fixed

- **An answered question no longer looks open.** Its card loses the colored edge once you answer, for every agent.
- **Muse Code keeps steering, skills, Compact and Fork on a slow computer.** Checking what the installed version supports could run out of time, and the chat went without them.

## 5.0.2 — 2026-12-23

### Added

- **A tip about the phone app.** A computer linked for Remote control can show it in an empty chat. **Get it** opens afkpilot.com/mobile in your browser.

## 5.0.1 — 2026-12-23

### Changed

- **Set a project's color and icon in one go.** After you pick one, you are back in the project's menu, in the desktop app, in a browser and in VS Code. A phone already worked this way.

### Fixed

- **Text you haven't sent stays put.** What you typed in a new chat is still there after you change the agent, open another conversation or reload the page.
- **A model, effort or mode stays with the chat you picked it in.** With the picker still open, clicking another conversation moved the choice there.
- **Choices you make while your computer is away count.** The phone or browser page shows the model, effort or mode you picked, and your waiting message runs with it.
- **Plan mode stays on when you reset the effort** before the first message.
- **Changes works when the project is a subfolder of its repository.** Diffs came up empty, and Discard failed or restored a file with the same name in another folder.
- **Commit, Push and Discard stop if another branch was checked out in the meantime**, and tell you which one.
- **Back closes what is open.** On a phone or in a browser, it closes the + menu, a dialog or a preview, and on a phone the context details, instead of leaving the conversation.
- **Copy works right after a reload and while your computer is away.** It no longer says copied when there was nothing to copy.
- **A file never lands in another chat.** If you switch conversation while it is still being read, it isn't attached, and you choose it again.
- **Saving in Files.** Ctrl+S saves only the file you see, closing a file during a save asks first, and Try again no longer brings back text you discarded.
- **A conversation's actions come back after New or another conversation could not open.** Find, Export and Continue could stay off until you reloaded.

## 5.0.0 — 2026-12-23

**A new AFK Pilot on your phone.** The message box, model picker, rail, menus, History and Files are redesigned for touch. VS Code and the desktop app keep their layout, with one model picker, a simpler conversation list and a calmer message box.

### On a phone or a narrow touch screen

- **The message box is one line until you use it.** Tap it for the model picker and the full toolbar. It closes again after you send, or when you tap outside while it is empty.
- **Context usage is a ring in the header**, with the percentage inside. Tap it for the breakdown and **Compact**.
- **Menus open where you tap.** History, project colors and icons open as full pages, and Back closes the page or menu first instead of leaving the conversation.
- **One Project entry in a new chat** opens a sheet with the project and, with worktrees on, **Where**.
- **Files, Changes and an open file are pages of their own**, with named tabs, larger rows and one button to close.
- **Larger touch targets** in the header, the rail, menus and the message box.

### Changed

- **One model picker everywhere.** It lists your pinned models and the current one, then **Effort**, **Mode** and **More models**. The separate mode button is gone. Plan mode and the approve-everything mode keep a label above the message box that opens Mode.
- **Recent is one list.** Pinned chats come first, then the rest, newest first, without day headings. Each row starts with its agent's icon and status.
- **The latest reply and your last prompt keep their actions visible.** On earlier messages they appear when you hover, tap or use Tab.
- **One button for project and Where** in a new chat in the desktop app and in a browser with a mouse. A **Where** you picked stays when you switch project. VS Code and split panes keep a separate **Where** button.
- **Pin and Unpin are in a chat's ⋯ menu.** The hover button covered part of the title.
- **The usage popup opens at its ring.**

### Fixed

- **Discard restores only the file you chose.** Discarding `a[1].txt` also restored `a1.txt`.
- **Discard, Push and Clear all history never act on another project.** If you switch project while the question is open, Discard and Push stop, and Clear all history keeps to the project it named. Push also stops if the branch changed.
- **A file attached in another chat no longer shows in a new one.** After you switched project on a phone or browser it stayed visible, but the first message went without it.

## 4.18.0 — 2026-12-21

### Added

- **DeepSeek: Stop and send.** Queue a message while DeepSeek works, then choose **Stop and send** on it to stop the running turn and send it next. The other queued messages keep their order.
- **DeepSeek: edit, branch and fork.** Edit a prompt, branch from a reply or continue in a new chat on the same harness and model. The new chat receives the earlier turns with its first message.
- **DeepSeek: earlier messages after a restart.** Reopen a conversation after the editor or app restarts to see earlier prompts, replies and tool calls when DeepSeek's saved conversation is readable. If it is unavailable, the chat tells you.
- **DeepSeek: images.** Attach or paste an image on your computer or a linked phone or browser when the model reads images. If you switch to one that cannot, the image stays in the composer until you switch back or remove it.
- **DeepSeek: connectors.** Your connectors now reach DeepSeek in both harnesses. It starts with the ones that pass a short check when you start or reopen a chat, including a branch or continuation, and tells you which were left out and why.

### Changed

- **New DeepSeek chats start on V4.1 Flash**, which reads images, unless you pick another model. Its name no longer carries a "1017" tag: DeepSeek now serves a newer release under the same model.

### Fixed

- **Text typed while a new chat opens stays there.** When a new conversation took over a minute to start, what you typed meanwhile could move to the previous chat, and the new one opened empty. It now waits while the agent is still starting the chat, for up to ten minutes.
- **DeepSeek's launched subagent cards show finished** when the turn that launched them finishes normally.

## 4.17.47 — 2026-12-19

### Fixed

- **Running workflows and background subagents stay visible on reconnect.** A linked phone or browser keeps their current cards and available controls even when their launch is outside the recent conversation window. Paused workflows stay paused.
- **Long background work is no longer cut off after an hour.** A conversation you switched away from kept its agent running only for an hour; a workflow or background subagent still running in it was stopped with it. It now stays loaded until that work ends.
- **A Grok background subagent no longer reads done while it still runs.** When Grok checked on it and was told it was still running, its card showed done.

## 4.17.46 — 2026-12-19

### Added

- **Watch a command while it runs.** Open a command step on Grok Build, Codex or Muse Code to see its recent output as it prints, on the desk or a linked phone or browser.
- **Stop background commands on Codex and Grok.** Codex lists the commands it leaves running in the strip above the composer, with Stop, and Grok's background commands get Stop too (not when two identical commands run at once). A stopped command keeps its output and reads Stopped, on the desk and linked devices.

### Fixed

- **Command steps name the command.** Where an agent gives no description, the step shows the command itself, shortened to fit, with the full command one tap away.
- **Muse background commands and follow-up replies stay visible.** Running background commands appear in the strip above the composer, with Stop where supported. A reply Muse starts on its own shows a working indicator as it streams and a timestamp when it finishes.

## 4.17.45 — 2026-12-18

### Added

- **Keep Grok's file changes when you rewind or edit.** Rewind and Edit in a Grok chat now ask what to do with the files: **Keep files** (the default) leaves them as they are and only rolls the conversation back; **Undo files** also rolls back Grok's file changes from that point, as before (files it created may remain on disk). Phones and browsers linked to an updated host offer the same choice.

### Changed

- **One place for "please wait".** Opening a conversation, preparing a new worktree (with **Cancel** while it can still be stopped), and on a phone or browser restoring the conversation or reconnecting, all show on one line just above the message box. The transcript keeps that space free, so nothing jumps when the line appears. While a new chat starts on its first message or prepares its worktree, the project and **Where** buttons stay visible but dimmed.

### Fixed

- **Steer on a queued message works from a phone.** A tap is no longer lost when the queue refreshes during a running turn. When the message can't be steered yet, for example while the agent waits for your answer, it says why and keeps the message queued.
- **A running group of commands says which command is running.** Its header shows the agent's description of the command, such as "Read the release procedure", or the command itself when the agent gives none, instead of "Running command", even while the group is collapsed. It keeps showing the last one while the next command starts.
- **Separate agent messages stay separate.** When Codex, Claude Code or Muse Code sends a reply as several messages, each shows as its own block instead of running together. Export keeps the break too.
- **Claude Code workflows no longer show an extra step** that only repeated the workflow's launch summary.
- **Paused workflows read as paused.** The strip above the message box counts running and paused work separately, and a paused workflow's clock is hidden until you resume it. A workflow still running from an earlier turn no longer hides the working indicator of the current one.
- **The working indicator stays accurate through a turn.** A finished reasoning step no longer stays marked as in progress after a question, a subagent hand-off, a tool call or the start of the reply. The indicator is set right again after a reload, an answered question or approval, and when the agent stops.

## 4.17.44 — 2026-12-18

### Added

- **See background work until it ends.** When Claude Code or Grok leaves a shell command running, its step says **Running in background · live below** instead of looking finished. A **N running** strip above the message box lists running workflows, background commands and subagents still working after their turn, with elapsed times and **Stop** where the agent supports it. Tap a command's name to jump to its step. When it ends, the step shows the outcome, duration and any exit code the agent reports, and if the agent follows up on its own, the reply streams into the chat.
- **Commands say what they are for.** Shell command rows show the purpose the agent gave, where it gives one; tap for the full command and output.
- **Tool images as thumbnails.** Images a tool returns sit in a strip under the step that produced them. Tap one to open it: in VS Code an image saved as a file opens in an editor tab; otherwise the chat viewer opens, with arrows to the others in the strip.

### Changed

- **Workflows that report their progress move into the strip above the message box**, next to background commands; the conversation keeps a one-line trace where the run started.
- **One working indicator at a time.** The row that shows the agent is still working keeps the same icon, the agent's verb and the turn's clock after the reply starts. With thinking traces hidden, the agent's reasoning shows in that same row instead of a second Thinking row.

## 4.17.43 — 2026-12-17

### Changed

- **A new chat's project and Where choices sit above the message box.** The project button shows the project's own icon and colour, as the project list does. **Where** (Project folder or New worktree) moved up from the bar below, beside the project button where there is one, and both go away once the chat starts. A managed worktree chat keeps its branch icon in the project list.

### Fixed

- **Rewind and Edit from a phone or browser in a chat with more than 10 prompts.** On an updated host, Rewind acts on the earlier prompt you tap and Edit acts on the latest prompt. The Rewind confirmation says how many later turns it removes. After a rewind, linked views reload the conversation as it stands after the rewind.
- **New session on a phone or browser no longer wipes the open conversation before the host takes it.** If the host refuses it or is offline, the conversation comes back, with anything you typed.
- **DeepSeek setup on Windows waits for files Windows still holds.** Setup could fail at its last step with "operation not permitted" while another program still had one of the new files open. It now waits up to about 30 seconds and tries again.
- **DeepSeek distinguishes rejected API keys from unrelated prompt errors.** A bare "401" in an error's details, such as a line number, no longer triggers the rejected-key message.
- **Batch voice transcription and linking a phone time out (#242).** A stalled xAI or OpenAI batch transcription request stops after 60 seconds. Each request to start a link or check for approval times out after 15 seconds. Thanks to ofri-peretz.

## 4.17.42 — 2026-12-17

### Changed

- **New session starts in the open conversation's project.** In a chat not started yet, switch projects above the message box before the first send. On phones, find **New session**, **History** and **Rename** under **⋯**. Browser split panes keep the full header. On supported hosts, Edit, Rewind and branching from a reply ask before removing turns or opening a new chat.

- **Fewer repeated lines.** A model switch no longer adds a line naming its effort; the model button shows the level when the model has one. "Signed in again" appears only in a chat with messages, not beside an empty chat's Connected.

### Fixed

- **Send waits for the right conversation.** On supported hosts, Send waits for a new chat to open. Remote Queue and Steer wait during any conversation switch. The model and effort stay steady while New opens, and the displayed effort stays steady while a linked chat reconnects. A failed New keeps what you typed. The browser explains when it can't reopen the last chat and refuses navigation when the machine is offline and its state is unknown.
- **Keep your place when something goes wrong.** A first worktree prompt attempted from a phone or browser stays editable through reconnect if the machine is asleep or refuses it, so you can send it when the machine is ready. Tools the agent reports as failed use neutral colours and keep the reason it gave. VS Code leaves focus in the terminal or editor on reload (#245).

## 4.17.41 — 2026-12-16

### Added

- **Long prompts and diffs are easier to scan.** **Show more** expands long prompts and inline diffs, and **View all** expands long tool output in the browser. Large file diffs keep the changes in view. **Show changed files** starts on for every coding setup.

### Changed

- **Steer by default is shared by the desk and linked devices.** It starts on wherever you haven't set it. Chat shows whether a correction was taken or queued and pins it when the agent takes it. Antigravity pins it at handoff. If you stop after handoff before delivery is confirmed, the bubble says “Gemini may not have seen this correction.” and offers **Use in composer**. Queued messages and photos can send after you leave, and **Stop** keeps unsent work available to edit or send. Reasoning effort follows the selected model in a simpler picker. New Antigravity chats use Auto where offered, otherwise Default, which asks before running commands. Your saved mode still takes priority.

### Fixed

- **Pick up the right chat on your phone or in a browser.** A fresh tab opens the machine's latest chat. A returning tab restores its own chat without flashing another, follows it if it continued elsewhere, and waits for the host to confirm the conversation before sending. If restore fails, the page shows the current chat and returns your draft. Provider usage returns on reconnect, and the phone keyboard keeps the composer controls in reach.

## 4.17.40 — 2026-12-13

### Added

- **Recent projects to add on a linked phone or browser.** Open your desktop app from the device list and the rail shows the same **Recent projects to add** and **New work in N projects** offer, and **Add project → From recent work**. X, Escape or Back closes the review and keeps the offer. A choice made on either device counts on both, and a project you add from the phone or browser joins Projects without starting a chat. A link to one project or conversation, VS Code and cloud machines don't show the offer.

### Fixed

- **The recent-projects offer keeps updating after you start a chat while the desktop's welcome card is open**; the card can come back on a later welcome screen. **Escape** inside the welcome card closes it like X.

## 4.17.39 — 2026-12-13

### Added

- **The desktop app offers the projects you worked in this week.** **Recent projects to add** in the rail lists the Git projects you chatted in over the last seven days that aren't in your rail yet (from Grok's history, from Claude Code and Codex once they're connected, and from Antigravity chats started in AFK Pilot), and you pick the ones to add. When a project you skipped sees new work, **New work in N projects** offers it again. X closes the review and keeps the offer (so does Escape in the review dialog); **Add** skips the projects you leave unticked and **Not now** skips them all, until they see new work. **Add project → From recent work** lists every recent project outside your rail, skipped ones included. Nothing is added unless you choose it, and the list stays on your computer; a linked phone or browser can open a project once you add it.

### Changed

- **A new desktop profile starts with just My First Project.** It no longer opens folders found in Grok history on first launch.
- **Recent groups chats under Pinned, Today, Yesterday and Older**, and a chat more than a day old counts calendar days rather than hours. Search results are one list.
- **New session and Add project in the rail use the app's secondary button style.**
- **4.17.37's macOS installers stay available** for Macs older than macOS 13.

### Fixed

- **Opening an older Claude Code or Codex chat no longer shows the current time under its last reply.**

## 4.17.38 — 2026-12-12

### Changed

- **A device link belongs to the machine that started it.** Linking from VS Code or the desktop app now also sends a secret that only that machine holds, and the relay hands the new device key only to a request carrying it; the link code alone is no longer enough. The approval page shows when the request was made and from which app and platform, asks you to approve only a request you just started, and enables **Approve device** a moment after it appears.
- **The desktop app runs on Electron 45**, with its chats, conversation panes, dialogs and file previews in sandboxed windows. Open dialogs start in the folder you used last.
- **The macOS desktop app needs macOS 13 Ventura or later.** 4.17.37 is the last release that runs on older versions; Macs there keep the version they have, and automatic updates skip releases they could not open.
- **For contributors:** `npm install` and `npm ci` download the Electron binary, as Electron's own package used to; set `ELECTRON_SKIP_BINARY_DOWNLOAD=1` to skip it. When Electron can't be loaded or downloaded (no dev dependencies, an older Node, no network), the install finishes with a warning instead.

## 4.17.37 — 2026-12-12

### Changed

- **Connectors start without npx.** AFK Pilot now ships the bridge its connectors use (mcp-remote 0.1.37) and runs it with its own runtime, so connected apps no longer need Node.js on your PATH or a package download from npm when a chat starts. Existing connections and sign-ins carry over.
- **A project's `.env` supplies API keys only.** Grok and voice still read `XAI_API_KEY`, `GROK_CODE_XAI_API_KEY`, `GROK_VOICE_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` and `GOOGLE_API_KEY` from it. Other variables there, `GROK_HOME` included, no longer reach the agent; set Grok's home in your environment, or in VS Code with the `grok.homeDirectory` setting.
- **Desktop updates come only from AFK Pilot's GitHub releases.** The desktop app checks where an update's files are hosted before it downloads them.

## 4.17.36 — 2026-12-12

### Changed

- **New chats start in the agent's own reviewer where it has one.** On Windows and on cloud machines, a new Muse Code chat starts in Auto-review when your Muse Code offers it. Antigravity signed in with Google starts in its own Auto mode. A mode you pick is still remembered for later chats, and on macOS and Linux desktops Muse Code keeps its current default. **Settings → Providers** shows Antigravity's default once its CLI has reported its modes.

### Fixed

- **Grok keeps the effort you pick for a custom model (#243).** With several custom models, choosing an effort level that the CLI's default model lacks snapped back to another level. The level now goes to the model you chose. Thanks to pdobrokhotov for the diagnosis.

## 4.17.35 — 2026-12-11

### Fixed

- **No false effort notice after a reload.** A phone or browser that reconnected to a chat could say "uses Low effort" while the chat ran at the level you chose. A reconnect now carries the running level, and the notice appears only when you switch models yourself.
- **Antigravity's Claude & GPT limits show before you use them.** With a Google sign-in, a Claude or GPT chat in Antigravity showed no plan meter until that quota had been touched.

## 4.17.34 — 2026-12-11

### Added

- **Connectors in Antigravity and Muse Code.** Apps you connect in **Settings** are available in their new and reopened chats. Muse Code can now also message your other conversations, as the other agents already could. On Muse both need a trusted workspace and Muse Code 1.4.25 or later.
- **Muse Code's Auto-review.** Choose it before a chat's first message: Muse reviews eligible actions and asks you about the rest. It works in VS Code, the desktop app (Windows included) and on cloud machines. Set the default for new chats in **Settings → Providers → Muse Code**.

### Changed

- **Muse Code trusts the workspace by default**, so it loads the project's instructions, skills and hooks and can use your connectors. Turn it off under **Settings → Providers → Muse Code (Meta) settings** on the computer that runs Muse.
- **First-chat setup in two short steps, readable on a phone.** Step 1 asks how you'll use AFK Pilot; for coding, step 2 shows the two levels of detail with previews. Coding and Summary are marked Recommended, and you can change either later in **Settings**. On a new install, pick a purpose before your first message. Your text stays in the composer until you do, and new chats keep asking until you choose. Existing installs can still skip it.
- **Anonymous usage events for the chat rail and first-chat setup**: opening or starting a chat from the rail, by view, and whether setup was shown, chosen or skipped, with the choice. No chat titles, paths or search text. The full list is in [docs/privacy.md](docs/privacy.md), and **Settings** turns telemetry off.

### Fixed

- **Deleting a Grok Build 2.x chat while it was replying** left a blank chat holding the deleted chat's text under a "session restarted" banner. AFK Pilot now stops the reply first. The main chat and every linked phone or browser showing it move to a fresh empty chat, and an editor tab or split pane showing it closes. If the delete fails, the chat stays listed and stopped, with one plain error.

## 4.17.33 — 2026-12-10

### Added

- **Recent and Projects in the chat rail.** **Recent** lists up to 50 chats from the last 30 days across your projects, newest first, including chats started in a terminal and leaving out automated runs. Each row shows its project's icon and colour. **Projects** keeps the folder tree. Phones open on Recent; wide windows and VS Code open on Projects, and each device remembers your last choice.
- **Search from the rail's header.** In the desktop app and on a linked phone or browser, the magnifier opens a search field. In Recent it searches every chat from the last 30 days by title or project, not only the rows on screen. In Projects it filters the tree.
- **New session asks which project.** In the desktop app and on a linked phone or browser, **New session** at the top of the rail opens a project picker (with a single project, it starts there). The project you were last in comes first, so New then Enter starts where you were. Other projects follow by their newest chat, and typing filters the list. You can add a project from the same picker, including the first one on a new cloud machine, with GitHub sign-in for a private repository.
- **First-chat setup.** On the first empty chat with a connected agent, AFK Pilot asks how you'll use it: **Knowledge work**, **Coding** or **Coding with worktrees**. For coding, it also asks how much detail to show. **Done** or your first message saves the choice, and **Settings** changes it later, at the desk or from your phone.
- **Worktree chats from your phone, and on cloud machines.** With the desktop app or a cloud machine as the host, a linked phone or browser can start a chat in a new worktree from **Where**. Files, Changes and their Git actions then work in that chat's checkout. Linked **Settings** lists the project's AFK Pilot worktrees and removes one, keeping its branch. With VS Code as the host, start worktree chats in VS Code, because their new window needs you to trust it.

### Changed

- **The composer's folder menu shows its icons**, with a check on the current choice.
- **Recent stays quick with a long history.** It refreshes in the background without holding up the chat.

### Fixed

- **On a linked phone, a worktree chat's Files and Changes showed the project folder**, so Commit or Discard there could act on your uncommitted work in that folder. For worktrees AFK Pilot made, they now follow the chat's own checkout.
- **Opening another chat while a new worktree was being made lost the first message.** In the desktop app and from a linked phone, the chat now finishes in its checkout in the background and appears in the list.
- **Dictating the first message with Where set to New worktree sent it to the project folder.** It now starts the worktree, as typing does.

## 4.17.32 — 2026-12-09

### Changed

- **New pictures on the extension's page:** a Grok Build chat with the model picker open, and a split view with Antigravity on Gemini 4 Neon beside Codex on GPT-6.2 Sol.
- **Three icons the extension never uses are no longer packaged** (they belong to the desktop app, or to nothing), and the repository drops nine old pictures no page shows.

## 4.17.31 — 2026-12-09

### Fixed

- **Conversations from Grok Build CLI 2.x stay in your history (#241).** Grok's new 2.x CLI (from `grok update --channel unified` or its new install script) saves conversations in a different folder, so after a restart they were missing from Recent and Projects, and reopening one was refused. They now show, reopen and delete like before, next to conversations from earlier Grok versions.

## 4.17.30 — 2026-12-09

### Added

- **Worktrees on the desk.** Turn on **Worktrees** in **Settings → General → Coding**, then pick **New worktree** under **Where** in a new chat for a Git project. The conversation works in a separate copy of the project on its own `afk/` branch, and your checkout stays untouched. In the desktop app the conversation runs in that copy and **Changes** shows its branch, with **Ask agent to push branch** while the branch is not on the remote yet. In VS Code the copy opens in its own window, or VS Code switches to that window when it is already open. Settings lists your worktrees and removes them.
- **A worktree conversation says so.** In Projects and history it carries a branch icon beside its title, and the tooltip gives the branch and the folder, and in VS Code what a click does. In the composer a **Worktree** marker takes the place of **Where**; when the bar is narrow it shows the icon alone.
- **New tips on an empty chat:** agents messaging each other, continuing a chat with another agent, split view, and turning on worktrees. A one-time note says your messages are end-to-end encrypted when using Remote control.

### Changed

- **New installs start in Coding.** Existing installs keep their mode.
- **Anonymous usage stats count a little more:** how far a new install gets before its first message, switching between Knowledge and Coding, and how a device-link attempt ended, with one optional question after a cancelled or expired attempt. Never prompts, code, file paths or names; the full list is in `docs/privacy.md`, and **Anonymous usage stats** in Settings turns them off.

### Fixed

- **A message sent from your phone or browser while the machine is away** waits on one line at the bottom of the chat, with **Cancel**, and is sent once when the machine is back. Every "Sending your message" line now ends: a send that was not confirmed comes back to the composer marked "Delivery wasn't confirmed", and is never sent again on its own.
- **A message sent from a new chat while the machine restarted** stays in the composer instead of disappearing, and a follow-up held while the page reconnected joins the queue behind the running turn.

## 4.17.29 — 2026-12-06

### Changed

- **Update now on a cloud machine updates now.** Pressing **Update now** above the composer or in Settings > About restarts AFK Pilot on the cloud machine at once to install the update. While an agent is working or waiting for your answer, a command is running or a sign-in is in progress, the banner names it and says that updating now interrupts it. A required update still installs by itself only once nothing is running. A message queued behind a running turn is kept as that conversation's draft and comes back in the composer when the conversation opens again. A machine still on 4.17.28 keeps its old behaviour: the button reads **Request update** and the update installs once the machine is idle.

### Fixed

- **Claude Code and Codex no longer start updating themselves on a cloud machine while you are signing in to one of them.**
- **Two messages sent while a machine wakes** show "Sending your message" once in the waiting line at the bottom of the chat, not twice.

## 4.17.28 — 2026-12-06

### Added

- **Cloud machines keep Claude Code and Codex current by themselves.** When AFK Pilot starts on a cloud machine, as it does after each update, an agent below the version AFK Pilot is built against updates in the background, never in the middle of that agent's turn. This includes machines built from newer base images, where updating Claude Code reported success but stayed on the old version and Codex answered "Could not detect the Codex installation method".

### Fixed

- **CLI updates in Settings answer in the row you tapped.** On a phone the keyboard no longer opens after Update; progress and failures show in that row, and an update that did not take effect says so instead of "Update completed". The "Updated to…" notice above a cloud machine's composer now clears itself.
- **Clone from GitHub with a broken sign-in** says GitHub is not connected and offers to sign in again, instead of an empty repository list; the list fills once you have signed in.

## 4.17.27 — 2026-12-04

### Added

- **Voice through Muse.** The microphone can transcribe with the Muse CLI and its own sign-in, so a Muse Code user with no Grok sign-in or speech-to-text API key still has voice. In a Muse Code chat, Auto uses Muse first when its CLI is installed; in other chats Muse is the last fallback, after xAI, OpenAI and Google. You can also pick Muse under Settings > Voice. Muse transcribes after you press Stop, on the desk and from your phone: the composer shows **Transcribing with Muse…** with **Cancel**, and the wait is about as long as the recording. A trailing "grok send" is checked against the finished text and sends it once. The recording goes to a temporary file that is deleted when transcription ends. If you open another conversation before the words arrive, they are discarded; the desk's main chat shows a notice. Text you type in the composer during the wait stays, and the words land at the caret.

## 4.17.26 — 2026-12-02

### Added

- **Agents can message conversations on your other machines.** On a machine linked for Remote control, an agent's list of live conversations also includes the ones on your other machines that are linked to the same account, connected right now and running this version or later, such as another PC, a Mac or a cloud machine, each labelled with that machine's name. A message sent to one runs there as that chat's next turn, behind anything you queued, with the same stop after three in a row, and the receiving agent can reply the same way (a Muse Code chat receives but cannot send). Messages between machines are encrypted between the two machines the same way your phone's traffic is, and a machine accepts only three requests from another: list conversations, deliver a message, and check a receipt. A cloud machine refuses messages while it applies an update, and accepts them again if the update fails.

### Changed

- **An agent that sends a message is told to end its turn instead of waiting for the answer.** The tool tells the agent that any reply arrives later as a new message, so it says it will pass the answer on and stops; the reply then runs as its next turn. Before, agents could sleep and poll for the reply inside their own turn, where it could never arrive, and a message that had already run came back as a red error. Checking a message that has run or been dismissed now answers "no longer pending".
- **A message to another machine that cannot be confirmed says so.** If the other machine does not answer within three seconds, the agent is told delivery is unknown, given a receipt to check, and told not to send it again, because the message may already have run. In your chat it shows as an ordinary "Messaged …" row.
- **A received message starts "Message from another conversation."** Messages written by 4.17.25 still show as a received row.

## 4.17.25 — 2026-12-01

### Added

- **Agents can message your other live conversations.** A Grok, Codex, Claude Code, Antigravity or DeepSeek chat's agent can list your live conversations in the same VS Code window, desktop app or cloud machine, and send one a message. The message runs there as that chat's next turn, after anything you queued. The receiving agent is told another agent wrote it, not you, and that chat's own mode and permission prompts decide what it may do. After three agent messages in a row with nothing from you, the next waits until you press **Run message** or **Dismiss**. Muse Code chats can receive messages but not send them.
- **A message between conversations shows as one closed row**: "Messaged …" in the sender's chat and "Received a message from …" in the receiver's, with the agent's logo and the conversation's name. Click it to read the message; the sender's row also says whether it was queued, is waiting for Run message, or was not delivered. A clock marks a message waiting for someone to press Run message, and a red ✕ one that was not delivered.

### Fixed

- **Unsent text survives VS Code restarting its extension host (#239).** When VS Code restarted a stuck extension host and rebuilt the chat panel, the message you were typing was gone. It now comes back when the rebuilt panel opens that conversation again, for the last ten conversations with unsent text. Attachments are not kept.

## 4.17.24 — 2026-12-01

### Fixed

- **Muse's effort picker offers only the levels each model supports.** It offered all eight levels for every model, and a level a model lacks failed every prompt: Max on Muse Spark 1.2 answered "reasoning_effort 'max' is not supported". Switching to a model that lacks the level you were using now moves to that model's own default, and a new chat no longer applies a remembered level its model lacks. A Muse version that does not list its levels still gets all eight.
- **A Muse model you pick is selected the way the Muse CLI selects it (#237).** The selection now carries the provider and profile Muse lists the model under, and the AFK Pilot log records each selection and Muse's answer, so a model Muse refuses can be traced.

## 4.17.23 — 2026-12-01

### Fixed

- **Antigravity signs in on a cloud machine.** Connecting Antigravity with Google from a phone stopped at "Starting Antigravity…" and never showed a link, because the agy CLI refuses its usual sign-in on a machine with no browser. The card now shows Google's link: sign in, copy the code Google's page shows, and paste it into the card. If Google refuses the code, the card says so and you can start again. Starting a chat on a cloud machine that is signed out of Google opens the same card instead of telling you to run a command in a terminal.
- **The mode picker describes Claude's and Antigravity's modes as they behave.** Agent mode said they act directly. By default Claude asks before editing files or running commands; Antigravity asks before running commands and may edit files without asking. Accept edits now names the agent like the other rows, and Antigravity's Plan mode says what agy says of it: it proposes a plan for you to review.

## 4.17.22 — 2026-11-30

### Fixed

- **Resizing the chat no longer stalls on a long conversation (#238).** A reopened conversation now shows its last 30 prompts instead of 80, and earlier ones load as you scroll up, as before. Every shown message is laid out again while you drag the panel's edge, so a long history of long answers made the drag freeze.
- **Scrolling back through a long conversation shows all of it.** With some agents, Claude among them, the reply at the edge of each page of earlier messages came back blank. A finished workflow on such a page showed as still running, and a plan or question you had answered offered its buttons again. A rewind to a prompt above the part on screen left the chat empty until you reopened it.

## 4.17.21 — 2026-11-30

### Fixed

- **A message you send in VS Code shows in the chat at once.** It used to appear only when the agent was ready to take it, often a second or two after the composer had cleared, so the send looked lost. Sending while a turn runs works as before, and a message of attachments alone still appears when its turn starts.
- **When the agent does not start, the text you sent comes back to the composer you sent it from.** Only an editor tab or an Antigravity chat got it back before, so after a declined trust prompt the sidebar's text was gone.

## 4.17.20 — 2026-11-30

**End-to-end encryption for Remote Control in a browser.**

### Added

- **End-to-end encryption between a browser tab and this host.** Over Remote Control, what you send and what the agent answers are encrypted in the browser and on the host, and the relay in between passes them on as ciphertext. The chat's header says **Encrypted**. Devices do not yet verify each other's keys, so a relay that swapped them while you connect could still read the messages. A host from before this release still connects, unencrypted, and the header says **Not encrypted** and why; a browser tab opened before the update shows no lock until you reload it.

### Changed

- **A conversation that continued with another agent stays open to read.** In place of its composer, a card opens the new chat, and its rewind, edit and fork buttons are off, so nothing you send can land in the old chat by mistake.

### Fixed

- **The composer no longer says "Ask Grok…" before it knows the agent.** While a chat starts it names the agent being started, or the agent you used last there, and otherwise says "Ask the agent…".

## 4.17.19 — 2026-11-30

**Continue a conversation with another agent.**

### Added

- **Continue a chat with another agent.** In an idle conversation, pick another connected agent's model in the model picker and the conversation continues in a new chat with that agent, in the same project and worktree, on the desk or from your phone. Your next message gives the new agent the earlier conversation, and **Continued from** and **Continued in** take you between the two chats. Text you had typed moves with you. In an empty chat, picking another agent still switches it in place.

### Changed

- **Bypass permissions.** For Claude and Antigravity, which have their own Auto mode, Auto accept is now called Bypass permissions, so the two are never confused. Antigravity offers it beside its own Auto again.
- **Claude, and Antigravity where its CLI offers Auto, start in Bypass permissions only when you picked it in that agent.** Where Auto accept would otherwise apply (picked in another agent such as Grok, or Antigravity's default on a new install), they start in their own Auto. A mode you picked in the agent itself still wins. Auto accept picked in Grok used to start Claude chats in Bypass permissions.
- **Accept edits has its own icon** in the mode menu instead of sharing Auto's shield.

## 4.17.18 — 2026-11-29

**Chats side by side in a browser, and Antigravity on agy 1.5.19.**

### Added

- **Conversations side by side in a browser.** In a browser on a computer, **Open to the side** in a Projects row's menu, Ctrl/Cmd-click or middle-click opens a conversation in a chat beside the page's own, as in the desktop app. Each chat keeps its own draft, queue and Files panel; a plain click goes to the chat you used last, and reloading the tab brings the chats back. A conversation already open is focused instead of opened twice. VS Code and the desktop app are unchanged.

### Changed

- **New pictures in the README and on the Marketplace page:** Antigravity, Grok Build and Claude Code side by side in VS Code, a phone going through all six agents, and fresh shots of steering, the context popover, subagents, split view and tool calls. The extension package no longer carries the README's pictures, so it is about a quarter smaller.

### Fixed

- **Antigravity subagents on agy 1.5.19.** A subagent gets its card again, with the commands it ran inside it. On 1.5.19 the card was missing and the subagent's work landed among the main agent's.
- **Antigravity file rows on agy 1.5.19** name their file ("Read notes.txt", "Edit notes.txt"), and on Windows an edit's diff opens the file again.
- **Antigravity's / menu lists the skills agy loads**, `~/.agents/skills` among them, and a picked skill goes to agy as you typed it. The menu used to list skills from folders agy does not read, such as a project's `.gemini/skills`, and sent a picked one as a request agy could no longer follow.
- **A project's icon and colour pickers stay open on a phone.** When the project list refreshed while a project's menu was open, the picker opened from it closed again as soon as the keyboard came up.
- **Compact on a DeepSeek conversation** now says DeepSeek compacts on its own, instead of pointing at a `/compact` command DeepSeek does not have.

## 4.17.17 — 2026-11-28

**Split view, and the desktop app is called AFK Pilot.**

### Added

- **Conversations side by side in VS Code.** **Open to the side** in a Projects row's menu, Ctrl/Cmd-click or middle-click opens a conversation in an editor tab beside your files; each tab is a full chat with its own draft. A plain click goes to the chat you used last, and when that is a tab, to the tab already showing the conversation if there is one, and never into a tab holding the unsent draft of a new conversation; the new `grok.openConversationIn` setting makes it always the sidebar or always a tab. Projects gives the conversation in that chat the stronger highlight and conversations open in other chats a lighter one. While tabs are open, a reply that finishes in a conversation that no chat here is showing and no connected phone or browser has open gets the green dot. Tabs come back after a window reload, and closing a tab never stops its agent. Dictation works in one chat at a time.
- **Several chats in the desktop app's window.** Open a chat beside the others the same ways. Chats fill columns from left to right, up to three rows per column, each with its own Files panel; on a narrow chat, Files opens over part of the transcript. Drag the lines between columns, between stacked chats, and between a chat and its Files to resize them. Double-click a line between columns to reset the column widths, a line between stacked chats to reset that column's heights, or the line beside Files to set Files to 280 px, or less where the chat is narrow. Closing a chat keeps its agent running and its draft, and the window brings its chats back after a restart.

### Changed

- **The desktop app is called AFK Pilot.** Its window, menus, About, dialogs, Start menu and desktop shortcuts and Linux launcher say AFK Pilot, and it updates itself as before. Saved keys, settings and history stay as they are. The installer files, the program file and install folder, and the macOS menu bar, Dock and Finder keep the name Grok Build Desktop, so updates find the app.

### Fixed

- **Quit → Discard in the desktop app** now quits. With an unsaved file edit open, it used to stop the agents and leave the window open.
- **Restart to update in the desktop app** asks about unsaved file edits before it closes the app. On Windows the app used to close a moment later whatever you answered.

## 4.17.16 — 2026-11-26

**How long each reply took, and a GitHub star.**

### Added

- **How long each reply took.** Turn on **Show turn duration** in Settings → General, and a finished reply's footer reads "Worked for 2m 5s", or "Stopped after 4s" when you stopped it. Time spent waiting for your approval or answer is left out, and the line is not kept when a conversation is reopened from history. A phone or browser keeps its own choice. Contributed by @funkpopo (#142).
- **A star on GitHub.** Once you have sent messages in five conversations, a card above the message box asks for a star, 30 seconds after a reply finishes and while nothing waits on you. With `gh` signed in, one click stars the repository as that account; otherwise it opens the page. **Not now** asks again in 30 days; starring or opening the page ends it. Never on a phone, in a browser or on a cloud machine. Settings → About now reads **Star on GitHub**.

## 4.17.15 — 2026-11-25

**Pinned models, and model lists that refresh themselves.**

### Added

- **Pin the models you use.** Each row of the model picker has a pin. Pinned models come first the next time the picker opens: in a *Pinned* group across connected agents in a new chat, and above the rest of the agent's models in a conversation. Pins belong to the machine, so every window, the phone and the browser show the same ones.

### Changed

- **Model lists are re-read once a day.** While AFK Pilot is open in a window or on a phone, each connected agent whose list is over a day old is asked for it again, one at a time; an agent that does not answer keeps its list and is left alone for a day. A new version of Grok, Codex, Claude or Muse re-reads its list too, which for Grok and Muse saved nothing before. A new model now shows up without opening a chat with its agent.

## 4.17.14 — 2026-11-24

**Context usage, plan and question cards, tips and the connect panels in Simplified Chinese.**

### Added

- **More of the panel follows VS Code's display language.** In Simplified Chinese, the context and usage panel, the frames and buttons of plan and question cards, the welcome tips, the Codex update offer, and the panels that install, connect and sign in to an agent show in Chinese. The answers an agent offers, approval cards and what they record, errors and status lines stay as they are, and other languages keep English.

## 4.17.13 — 2026-11-24

**The chat's controls, the projects rail and Settings in Simplified Chinese.**

### Added

- **The panel follows VS Code's display language.** When VS Code runs in Simplified Chinese, the model picker, effort levels, modes, message box, `+` menu, session menus, history, rename, find, rewind and edit dialogs, the projects rail and the whole Settings page show in Chinese. Any other language, Traditional Chinese included, keeps English. Agent replies, errors, approval and question cards, tool rows, diffs and the names of providers, models and Muse Code's own modes stay as they are, and so do the desktop app, the phone and the browser. Another language is one new file in `l10n/`.

### Changed

- **The Chinese setting descriptions name the translated controls**: 4.17.12 pointed at modes and settings by their English names.

### Fixed

- **Settings search takes Chinese, Japanese and Korean input.** Each keystroke restarted the input method, so the unfinished letters stayed in the field.

## 4.17.12 — 2026-11-24

**AFK Pilot's commands and settings in Simplified Chinese.**

### Added

- **Simplified Chinese in the Command Palette and Settings.** When VS Code's display language is Simplified Chinese, AFK Pilot's commands, its view names and every setting's description show in Chinese; any other language, Traditional Chinese included, keeps English. The chat stays in English. Contributed by @dingzhencoding (#234).

## 4.17.11 — 2026-11-24

**Each agent starts its new chats in the mode you last picked for it.**

### Fixed

- **Each agent remembers its own mode.** Picking Auto in an Antigravity chat left the next one in Agent mode, because Antigravity's Auto was not remembered. And Agent, Auto and Auto accept were one choice shared by every agent, so picking Agent in an Antigravity chat started the next Claude chat in Agent instead of Auto. Each agent's new chats now start in the mode last picked for it, Antigravity's Auto and Accept edits included. Plan is still never remembered, and an agent you have not set yet still starts from your last Agent, Auto accept or Claude's Auto pick, as before.
- **A remembered Ultra is no longer sent.** 4.17.10 took Ultra off the picker, but a Codex or Muse chat could still start at an Ultra picked before the upgrade while the chip said Default. It now falls back to the agent's level or the default.
- **Antigravity's context meter no longer jumps at the end of a turn.** agy reports the turn's total across its model calls there, about double after one file read. The meter now follows only the per-call reading.

## 4.17.10 — 2026-11-23

**The model picker names every effort level, and Antigravity's usage rows fill in.**

### Changed

- **Effort levels are labelled.** The picker shows every level the model offers as a segment with bars over its name, so you can see the levels before you pick one. Windows contrast themes now show them too; the old slider disappeared there. The selected model has a border and a filled check, and a divider separates effort from the model list.
- **The chip shows the level as bars**, and keeps them on a phone, where the level used to be hidden. At 250px or narrower the bars give way so the model name stays readable.
- **Ultra is no longer offered.** Codex and Muse list Ultra, which is Max plus automatic task delegation rather than a reasoning level. No model shows it, and a remembered Ultra is not applied.

### Fixed

- **The chip shows the level the agent actually runs at after a model switch.** Opus at Extra high, then Haiku, then Sonnet showed Extra high while Claude ran Sonnet at its default.
- **Antigravity: Input, Cache read and Output** in the usage popup stayed empty, because agy 1.5.15 reports usage in a field AFK Pilot did not read.

## 4.17.9 — 2026-11-22

**Each model keeps its own effort level, a first prompt can be edited, and Claude's popup shows every limit.**

### Added

- **Edit on the first prompt.** Claude Code, Codex, Muse Code and Antigravity edit a later prompt by continuing in a new chat from the reply before it, so the first prompt had no Edit. It now has the same pencil: it opens a new chat on the same agent, model and folder with the prompt in the composer, ready to change and send. The original conversation is unchanged. Grok Build keeps its Rewind.
- **Claude Code: every limit in the meter's popup.** A reply reports one window, usually Weekly, so a plan's per-model weekly limit never showed. Opening the popup now asks Claude Code for all of them, Weekly · Fable included, at most every five minutes. The read sends no prompt and saves no session.

### Fixed

- **Effort is remembered per model.** Opus at High, then Sonnet at Low, then back to Opus ran Opus at Low, because the level was remembered per agent and followed the chat. Each model now keeps its last level: switching back to a model, or starting a new chat on it, uses that level when the model offers it. A model you never set keeps the current level, and the agent's last level is still the fallback for a new chat.
- **A routine no longer picks the next chat's agent.** A scheduled Codex routine saved Codex as the project's agent, so the next New chat opened on Codex. A routine's chat now changes no project default, model default or effort memory until its own turn has run.

## 4.17.8 — 2026-11-22

**The context meter knows each model's window before the first reply, and tool rows say what they did.**

### Fixed

- **Context window before the first reply.** Claude Code chats showed 200K until Claude reported 1M. The meter now assumes Claude's 1M and Codex's 258K, and remembers the window each model actually reports, for the next chat on it. A new chat no longer keeps the previous chat's window when its model names none.
- **Antigravity: a reopened chat shows its last context count** instead of 0 until the next prompt.
- **Antigravity: Compact conversation** appears in the meter's popup, as it does for the other agents; `/compact` already worked.
- **Web rows.** Claude's web searches read "Web search …" and its page fetches "Fetch …", where both read "Generate …" and counted as generated items. Codex's "Open page" and "Find in page" rows show their own titles and count as web, not as file searches.
- **A failed command keeps its output behind the row.** The row shows a two-line reason; the full output is in OUT, as for any command.
- **Scroll to bottom disappears when you reach the bottom**, including after collapsing a long list of tool rows.
- **README:** setup says the sidebar guides sign-in or key setup; Claude Code users install the CLI, then sign in from its card if asked; permission cards and mode pickers are described by what each agent offers.

## 4.17.7 — 2026-11-22

**The listing names all six agents, and 4.17.3 to 4.17.6 reach the VS Code Marketplace.**

### Fixed

- **4.17.3 to 4.17.6 never reached the VS Code Marketplace.** Its virus check refused each of them, so VS Code stayed on 4.17.2. They were on GitHub and Open VSX. The likely cause was how the Antigravity CLI was installed: AFK fetched Google's install script and ran it in a hidden PowerShell window. AFK now downloads Google's build itself, from the same release server the script uses, checks its SHA-512 against Google's manifest, and puts it where the script would. VS Code users get everything from 4.17.3 to 4.17.6 with this release.

### Changed

- **The extension is now "AFK Pilot: Grok Build, Muse Code, Antigravity, Claude Code, Codex, DeepSeek & more"**, and its description names Gemini 4 Neon for Google Antigravity.
- **A shorter README.** The introduction no longer repeats the agents section, Install and Requirements. Each agent's modes are described once, in its own section, and the agents appear in the same order throughout. The non-affiliation and trademark notice moved to the end, under Trademarks. The comparison table now shows Muse Code's `/plan` skill in the Plan mode row.
- **Install comes first.** Requirements, Install and Quick start now follow the introduction, on GitHub and on the store page, and setup says the sidebar asks which agent to connect, not only Grok.

## 4.17.6 — 2026-11-22

**Muse Code's subagents show their work live, come back when you reopen the chat, and can be stopped one at a time.**

### Added

- **Live activity in Muse Code subagent cards.** Each subagent Muse spawns on its own, and each agent of a Muse workflow, now shows its replies, its thinking and its tool calls in its card as it works, and they come back when you reopen the conversation. Tested on Muse 1.4.25; a Muse without the session view this needs shows the card without its activity.
- **Stop on a Muse Code subagent.** Muse spawns subagents on its own in a trusted workspace; a conversation started or reopened in Allow all is one. While such a subagent runs, its card has **Stop**: it ends that subagent and the main turn keeps going. A workflow agent's card has no Stop of its own; the workflow card's Stop ends the run and its agents.

### Fixed

- **A Muse Code subagent's card settles when its result is ready.** It used to keep running after the subagent had answered. The result reads like a reply, with a copy button, the time it took and the tokens it used; those tokens stay out of the main context meter.
- **Muse Code subagent cards are titled by the subagent's role or task**, and the rows that only launch a subagent, wait for it or hand its result back are hidden: the card is the record. Messages Muse sends to a running subagent stay in the chat.
- **Text written after a subagent or workflow card now appears below the card**, instead of joining the reply above it.

## 4.17.5 — 2026-11-22

**An Antigravity fork now carries the commands agy ran.**

### Changed

- **Editing an earlier prompt, branching from a reply and Continue in a new chat on Antigravity keep the commands.** The earlier turns sent to the new chat now include each command agy ran, at the point it ran, with its exit code (or how it ended) and the last 2,000 characters of its output, from a running chat or one reopened from history. Your prompts and its replies still come first: when they do not all fit in 64,000 characters, the same turns as before are kept, and the commands fill the room the words leave, newest turn first, lines before output. Commands a subagent ran, other tool output and images still stay behind.

## 4.17.4 — 2026-11-22

**Every Antigravity chat runs on Google's agy CLI, and Antigravity can edit an earlier prompt, branch from a reply and continue in a new chat.**

### Added

- **Edit an earlier prompt, branch from a reply, or continue in a new chat, on Antigravity.** The new `(Fork) …` chat opens with your edited text in the message box, and the original stays as it was. agy cannot copy a conversation, so the new chat sends the turns before that point to Antigravity as text with your first message: your prompts and its replies, without tool output or images, up to 64,000 characters of whole turns. A notice says so when the new chat opens, and the earlier turns do not appear in the new chat's transcript or title.
- **Plan mode, Steer and `/compact` with a Gemini API key.** A key chat now runs on the agy CLI too, with the modes it offers: Agent mode, Accept edits, Plan mode and Auto accept. A Google sign-in adds the CLI's own Auto mode.
- **The Gemini API key card links to AI Studio** and says what a free key means.

### Changed

- **AFK Pilot no longer downloads the Antigravity server.** Google sign-in and key chats both run on the agy CLI, and a key chat keeps its own CLI settings, so the key never changes your Google chats' settings. The key reaches agy as `GEMINI_API_KEY`, so commands the agent runs can read it, as they could in your terminal; a `GEMINI_API_KEY` from your environment is no longer passed on. Chats the server started reopen on the CLI, history lists both, and AFK Pilot removes the server copy it installed, only where its folder holds nothing else.
- **A phone linked to a desk finds the agy CLI's Google sign-in** in the operating system's credential store as well as in its token files.
- **The usage meter reads the CLI's `/usage`** for Google chats on agy 1.5.8 and later, and the context meter starts at the CLI's 1,048,576-token window until the first usage update.

## 4.17.3 — 2026-11-22

**Google as a third voice option, Google's agy CLI installed and kept current with Auto accept, and AFK Pilot's own Codex follows the latest release.**

### Added

- **Dictate with Google.** Settings → Voice offers Google beside xAI and OpenAI, with a Gemini API key: the one already saved for Antigravity, one set in **Google voice API key**, or `GEMINI_API_KEY` / `GOOGLE_API_KEY` in the `.env` of the chat's working folder or the host environment. Auto picks Google for Antigravity chats, OpenAI for Codex and xAI for the rest; when that one has no credential, it tries xAI, OpenAI, then Google. A Google sign-in or a Google AI subscription is not a key; the row links to AI Studio and explains which key to use: a free key works, but on Google's free tier Google may use your audio to improve its products. When Google refuses a key, the mic says why: a key Google does not accept, or a project out of credits or over its spending cap. Dictation works on the desk and from a phone. The Google voice key is set on the desk; an Antigravity key can also be pasted from a phone when you connect Antigravity.
- **AFK Pilot installs Google's agy CLI and keeps it current.** With a Google sign-in, Google setup in Settings → Providers or your next new Antigravity chat installs the CLI with Google's own installer, with progress in Settings → Providers, which also shows its version. From the next AFK Pilot update on, it runs `agy update` once after each update.
- **Auto accept on the agy CLI.** It approves each tool request once and never saves an allow rule; plan reviews still wait for you. A remembered Auto accept applies to new CLI chats.

### Changed

- **AFK Pilot's own copy of Codex follows Codex's latest release**, checked against the release's SHA-256 and never moved to an older version. A new install takes the latest release, or the release AFK Pilot ships with when GitHub cannot be reached; after each AFK Pilot update it checks once for a newer one and fetches it in the background while your chats keep running. A Codex you installed yourself is never updated in the background; Providers offers an update when it is older than the newest release AFK Pilot knows of.
- **The README leads with the six agents**, with a comparison and a section for each.

## 4.17.2 — 2026-11-21

**Compact at a token limit for every agent but Antigravity, and the chat drops the previous name.**

### Added

- **Compact at a token limit** in Settings → General. Turn it on and choose 200K, 300K, 400K, 500K or 750K (300K to start): Grok Build, Muse Code, DeepSeek, Codex and Claude Code are set through their own compaction settings to compact by that point, or at their own threshold if it comes first. Two exceptions: Grok Build takes the limit as a share of the model's context window, so it applies when Grok Build starts once AFK Pilot has seen that window, and moves if you widen the window later, and Claude Code keeps automatic compaction off if you turned it off there. An agent picks the setting up when its process starts, so a new conversation or one reopened from history gets it, while a conversation that is still running keeps the setting it started with. You can set it from a linked phone too. When the host can work the threshold out, the context popover marks it and says whose it is. Antigravity keeps its own compaction.

### Changed

- **The chat no longer says "previously Grok Build".** About now names the licence correctly (Fair Source, FSL-1.1-MIT) and lists every agent AFK Pilot works with.

## 4.17.1 — 2026-11-21

**Two fixes: Antigravity's usage meter shows only your model's quota, and a message sent while a Codex chat forks is kept.**

### Fixed

- **Antigravity's usage meter shows the quota your model uses.** Antigravity counts Gemini models in one quota and Claude and GPT models in another. The context popover listed both, so a Gemini chat showed a "Claude & GPT" line that had nothing to do with it. It now shows only the quota of the model you picked, and switches when you move between a Gemini model and a Claude or GPT model.
- **A message sent while a Codex chat opens in a new chat is no longer lost.** If you pressed Send while *Go back to here in a new chat* or *Edit in a new chat* was opening on Codex, the message disappeared. It now waits in the new chat's box, with its attached files, for you to send. On the desk and on a phone.

## 4.17.0 — 2026-11-20

**Google's agy CLI with Plan mode and steering, Antigravity's usage meter, Stop for one subagent or workflow, live subagent activity on Claude Code, and steer, compact, skills and fork on Muse Code.**

### Added

- **Antigravity runs on Google's agy CLI when you have it installed.** With a Google sign-in, new Antigravity chats then use the CLI and its own sign-in, which brings Agent mode, Accept edits, Auto mode and Plan mode, its effort option, **Steer** into a running turn, `/compact` and `/goal` in the slash menu, and its Claude and GPT models. In Plan mode the CLI plans without changing your project; its plan comes back as a reply or as a file you see as an edit card, and you carry on by replying. A conversation reopens with the program that started it, and the CLI's conversations appear in History. With a Gemini API key, or without the CLI, Antigravity runs on the server AFK Pilot installs, as before. **Log Out** of a Google sign-in signs out both.
- **Antigravity's usage meter.** With a Google sign-in, the context popover shows your 5-hour and weekly limits for Gemini models and for Claude and GPT models, read from Antigravity's own `/usage`. It keeps one hidden conversation for this, so reading it leaves nothing new in your history.
- **Stop one subagent or workflow.** While a Claude Code subagent runs in the background, or a Claude Code or Muse Code workflow runs, its card has **Stop**. It ends that piece of work and the main turn keeps going. On a Muse workflow, the workflow card's Stop covers its agents.
- **Watch a Claude Code subagent work.** A subagent's activity shows in its card as it happens, and comes back when you reopen the conversation.
- **Muse Code: Steer, `/compact`, your skills, and Go back, Edit and Continue in a new chat.** A message sent while Muse works can go straight into the running turn. `/compact` works. Your Muse skills appear in the slash menu. The branch icon, the pencil and **Continue in a new chat** now work on Muse too. Each appears only when your Muse Code CLI offers it.
- **Antigravity: Accept edits, and your skills in the slash menu.** The mode picker offers Antigravity's own Accept edits mode next to Agent and Auto accept. Skills from your user and project skill folders appear in the slash menu.

Stop on a card is on the desk, in VS Code and the desktop app. A phone or browser keeps working with this release and gets it in a later update.

### Changed

- **The Antigravity server AFK Pilot installs is now 1.5.2.** An older copy AFK Pilot installed is upgraded the next time you start an Antigravity chat; the model list follows what that server offers. A message you send while it works waits in the queue until the turn ends, because this server cannot be steered (the agy CLI can).

## 4.16.0 — 2026-11-20

**Go back, edit and continue in a new chat on Claude and Codex, desk alerts, Plan mode for Codex, and Auto accept that does what it says.**

### Added

- **Go back, edit, or continue in a new chat, on Claude Code and Codex.** Hover a reply and click the branch icon beside copy to open a new chat that ends at that reply. Hover one of your prompts, from the second on, and click the pencil to open a new chat that stops just before it, with its text in the message box for you to change and send; a file or image attached to it stays with the original message. **Continue in a new chat** in the conversation's menu copies the whole conversation. The original stays unchanged in your history. The icons appear only around replies that finished in this version of AFK Pilot, and they work once the running turn has finished. Grok Build keeps its own Rewind and Edit.
- **Desk alerts.** When a turn finishes, fails, or waits for your answer while you are not looking at it, AFK Pilot tells you: a toast in VS Code when its window is in the background or another conversation is showing, and a notification from the desktop app on Windows and macOS when its window is in the background or minimized. Click it to open that conversation. In VS Code, a short, plain shell command waiting for approval can be approved from the toast with **Approve once**. A command that is chained, runs in the background, or asks for more than running it (network access, a wider sandbox) offers **Open** instead, so you see the whole request first. Turn alerts off in Settings → **Desk alerts**.
- **Steer works with Claude Code.** A message you send while Claude works can go straight into the running turn with the **Steer** button, attachments included, as on Grok and Codex. Muse Code still queues.
- **`/context` works with Claude Code.** It shows Claude's breakdown of what fills the context window, in the chat. It was hidden for every agent because Grok's renders only in its own terminal, and it stays hidden there.
- **Plan mode and Ask for approval for Codex.** Plan mode has Codex explore and propose a plan for you to review before it changes anything, with the same review card as `/plan`. Ask for approval keeps Codex in its sandbox and asks you about every request to act outside it, such as editing a file elsewhere or using the internet. AFK Pilot remembers Ask for approval for your next Codex chats and when you reopen one. While Codex waits for your answer to a plan, you cannot switch it to Agent or Ask for approval, because Codex carries out an approved plan with the access it had when planning began; Auto accept can still be picked. To carry a plan out with approvals, choose No on the plan, switch to Ask for approval, then ask Codex to implement it.
- **Up arrow brings back your earlier prompts.** In an empty message box, Up fills in your last prompt in this conversation, and Up and Down step through the others. Change the text and the arrows move the cursor again.
- **A large paste becomes a file.** Pasting more than 32 KiB of text, such as a long log, adds a **Pasted text.txt** attachment instead of filling the message box. The agent gets the full text. One paste can be up to 1 MiB.
- **Coloured code in replies.** A code block in a language AFK Pilot recognizes is coloured like the file preview and labelled with its language. Copy copies the original text, and Find in the conversation finds text inside it.
- **Goals are shown.** When you set a goal with `/goal` in Claude Code or Codex, it shows above the message box with its status (Active, Paused, Complete and so on) while the agent works on it. `/goal clear` removes it.

The new screens in this release are on the desk, in VS Code and the desktop app. A phone or browser keeps working with it as before and gets them in a later update.

### Changed

- **The Codex CLI that AFK Pilot installs is now 0.166.0 (was 0.153.4)**, because the newest models refuse older Codex builds on a ChatGPT account. A Codex you installed earlier keeps working, and Settings offers the update.
- **Auto accept on Claude answers "Yes" once, never "Yes, and don't ask again".** Before, each answer could save a rule in the project's `.claude/settings.local.json`. Those rules stayed after you turned Auto accept off, and Claude Code in a terminal used them too. If you used Auto accept with Claude before, open that file and remove any rules you did not mean to keep.
- **A new Codex chat started with Auto accept runs in full access, the same as picking Auto accept in a chat already does.** Auto accept is remembered once for every agent except Muse Code, so this applies even if you last picked it in another agent's chat, unless Codex's own Ask for approval is remembered. Before, the badge said Auto accept while Codex still worked in its sandbox with no network, so commands like `git ls-remote` or a package install failed the first time. Full access is Codex's own mode: unrestricted access to the internet and to any file on your computer, with no prompts. If you want Codex to ask you before it reaches outside the project, start the chat in Ask for approval instead. If Codex refuses the switch, the chat starts in Agent and Auto accept turns off.

### Fixed

- **"Continue in a new chat" appears only where it works.** It now works on Claude Code and Codex too. Muse Code, Antigravity and DeepSeek cannot copy a conversation, and the menu item failed there with "unsupported", so VS Code and the desktop app no longer show it for them.
- **A link in the chat opens once, and Cancel opens nothing (#231).** VS Code asked "Do you want Code to open the external website?" and opened the page anyway. It now waits for your answer. Thanks to padixa.
- **The command waiting for your approval shows up to ten lines (#208).** In a narrow panel at 150% scaling it showed five or six. The approval card still fits above the message box. Thanks to padixa.
- **A reload brings back the conversation you were in (#233).** After Reload Window, an extension-host restart or a new window, the panel started a blank new session, and you had to find your conversation in history. It now reopens the last conversation for that folder, when its agent is available. If you were in a new, empty chat, you stay in a new chat. Thanks to AllenChildress.
- **AFK Pilot's own lines in its output channel start with the time (#233)**, in UTC like the desktop app's log, so a pasted log lines up with the agent's own files. An agent's error output is written as it arrives.
- **A reply stays under its own prompt when you switch back to a conversation.** In a conversation opened from History or the projects rail, sending a prompt, switching to another conversation and coming back joined the new reply onto the previous one, and your prompt sat below it with no answer. Nothing was lost; reopening the conversation showed it correctly.

## 4.15.9 — 2026-11-12

**Antigravity and DeepSeek for everyone, on every machine, set up from your phone.**

### Changed

- **Antigravity and DeepSeek are no longer experimental.** Both appear in **Connect an agent** and **Settings → Providers** on your computer, in the desktop app and on cloud machines, with no switch to turn on first. The two Experimental settings are gone. Signing a cloud machine out also removes the Antigravity and DeepSeek keys saved there.

### Added

- **Set them up from your phone.** From a phone or browser you can install Antigravity or DeepSeek on the machine and paste a Gemini or DeepSeek API key (it is kept on that machine and never shown again). On a cloud machine you can also sign Antigravity in with your Google account: Google's sign-in ends on an address your phone cannot open, so paste that address back into the page and the sign-in finishes on the machine. On your own computer a Google sign-in still happens at the computer; the phone can use one that is already there.
- **Effort for Antigravity on a Gemini API key.** Gemini models that think, such as Gemini 4 Carbon and Argon, offer Low, Medium and High, and a change applies to your next message without a restart. With a Google sign-in, Antigravity keeps the levels Google offers.

### Fixed

- **An API key can be saved on a cloud machine.** It failed with "The key could not be saved on this machine", because a cloud machine has no system keychain. The desktop app now keeps keys there under Electron's built-in key. A desktop without a keychain still refuses, as before.
- **DeepSeek installs from Grok Build Desktop.** The install stopped on a missing file on Windows, macOS and Linux, and so on every cloud machine. VS Code was not affected.

## 4.15.8 — 2026-11-03

**DeepSeek in the extension's name and description.**

### Changed

- **The listing names DeepSeek.** The extension is now "AFK Pilot: Grok Build, Muse Code, DeepSeek, Claude, Codex & more in one place", and its description and README introduction name DeepSeek (V4 Pro, experimental) next to Grok Build and Muse Code. Nothing in the extension itself changed since 4.15.7.

## 4.15.7 — 2026-11-03

**DeepSeek joins as an experimental agent, a sound when a conversation needs you, and search rows that say what they searched.**

### Added

- **DeepSeek, experimentally, through DeepSeek's own harness.** Turn on **Settings → Advanced → Experimental: DeepSeek**, then connect it in **Settings → Providers** with a DeepSeek API key. It runs on your own computer, not on cloud machines; the app installs a pinned copy of DeepSeek's official dsh harness with its own Node. Choose the harness in the context popup before the first message: **Default** asks before the actions dsh flags, and **Minimal** has full access and no approval prompts. In Default, **/** offers `/goal` shortcuts and the skills dsh loads from the project's `.dsh/skills` and `.agents/skills`, then `~/.agents/skills`. DeepSeek has no manual compaction or image attachments yet. How it works: [research/deepseek-acp.md](research/deepseek-acp.md).
- **A sound when a conversation needs your input (#228).** A new switch under **Settings → Notifications**, *Sound when input is needed*, plays a short chime when a conversation stops to ask for a permission, an answer or a plan approval while the panel is not focused. It is off by default and separate from the other two sounds. On a phone or in a browser it is that device's own choice. Thanks to ttetlov.
- **A Grok home per VS Code window (#219).** The new `grok.homeDirectory` setting gives a window its own Grok home, so a repository can use a different Grok account from the others. Its sign-in, conversations and routines stay in that home. VS Code only; the desktop app and cloud machines keep the default home. Thanks to JamesFieldist.

### Fixed

- **Search rows say what they searched (#229),** for every agent. A Grok web search read "Searching the web" with no subject, and some rows changed to "Running tool" after they finished. Thanks to padixa.
- **Effort levels are listed in one order** (Off, None, Minimal, Low, Medium, High, Extra high, Max, Ultra), whatever order a model sends them in, and Codex shows "Thinking…" while it works.
- **An unanswered approval card closes when you press Stop or its agent restarts,** instead of staying clickable for a request that no longer exists.

## 4.15.6 — 2026-10-29

**A Debian package that launches on Ubuntu 24.04, and long commands you can read before you approve them.**

### Added

- **Grok Build Desktop ships a `.deb` for Debian and Ubuntu (#213).** On Ubuntu 24.04 and later the AppImage does not start: the system blocks the user namespaces Chromium's sandbox relies on, and an AppImage cannot carry the root-owned helper that replaces them. Download the `.deb` from GitHub Releases and run `sudo apt install ./Grok-Build-Desktop-4.15.6-linux-amd64.deb`; it sets up the sandbox helper Ubuntu requires, so the app starts without `--no-sandbox`. It does not update itself: **Update available** opens the next `.deb`. The AppImage is unchanged. Thanks to mateolafalce for the package, and to ajkessel for the report.

### Fixed

- **A long command waiting for approval can be read in full (#208).** The approval card cut a long command off; it now scrolls inside the card, with Allow and Reject still in reach. On a phone or in a browser the card also says how many lines the command has. Thanks to padixa.

## 4.15.5 — 2026-10-29

**A project's history loads on the web again, new installs start with fewer prompts, and Muse runs commands on Windows.**

### Changed

- **New installs start with fewer approval prompts.** Grok and Antigravity start in Auto accept, Muse in Allow all. Claude stays in Auto and Codex in Agent (auto-review). Existing installs keep their defaults; remembered choices and resumed conversations are preserved.

### Fixed

- **A project's conversations load on the web and phone again (#224).** A project could stay on "Loading…" for good on the web while the desktop listed all its conversations. One conversation whose `summary.json` spelled the project's path differently was enough to hold back the whole list. Thanks to ajkessel for the logs.
- **Muse can run commands on Windows.** Muse's shell sandbox is disabled there because it fails in serve mode. On request is hidden; existing On request conversations reopen in Prompt unmatched with an explanation. Sandbox settings are hidden on Windows, while workspace trust stays configurable.

## 4.15.4 — 2026-10-28

**Copy from the chat again, Muse's Allow all reaches its subagents, and tool rows say which file.**

### Fixed

- **Copying a highlight from the chat works again in VS Code (#223, #225).** Selecting text in a message after typing in the composer and pressing Ctrl+C (or right-click Copy) copied the composer's text, or nothing, and jumped the cursor back to the composer. Thanks to youpJiang, padixa, and FireInWinter for the steps to reproduce.
- **Muse Code's Allow all no longer asks about a subagent's commands (#221).** Muse starts each subagent and workflow agent in its own stricter mode, so under Allow all their commands could still stop for approval, one by one. While a conversation is in Allow all, those approvals are now answered for you. A protected write, or a request Muse itself escalates, still asks. Thanks to zpanos74 for the detailed report.
- **A custom model's 401 no longer asks you to sign in to Grok (#218).** When your own endpoint refuses its API key, the message names that endpoint and where its key is set, and the model picker stays usable; signing in to Grok again could never have fixed it. Thanks to FireInWinter.
- **Tool rows keep the end of a long file name visible (#226).** On a narrow panel every Read row could read "Read …"; now the start of the name shortens and its end and line range stay, so similar files can be told apart. Thanks to padixa.
- **A search narrowed to a folder says so (#220),** e.g. "Search useState in src/components". Searches of the whole project read as before. Thanks to padixa.
- **Muse Code's search and PowerShell rows say what they did.** They read a bare "search" and "powershell"; now a search reads "Search <pattern> in <folder>" (or the file patterns, for a search by file name), and a PowerShell row reads "Run Get-ChildItem" like any other command, with the whole command on its approval card.
- **A long tool row stays on one line beside its icon** instead of dropping below it in a narrow panel.

### Changed

- **Settings → About's contact address is contact@afkpilot.com,** matching afkpilot.com.

## 4.15.3 — 2026-10-19

**See a Grok Stop hook run, and fold long thinking from the bottom.**

### Added

- **A running Grok Stop hook shows at the end of the turn (#215).** While a Stop hook runs after Grok's reply (for example one that reads the reply aloud), the chat shows "Running Stop hook". If it succeeds the line disappears; if it fails, a "Stop hook failed" row stays with Grok's own message, e.g. `stop hook (name) failed, ignored: exit code 1: …`, listing only the hooks that failed ("Stop hook blocked" when a hook stopped the turn). A subagent's hook stays inside its subagent card. Thanks to FireInWinter.
- **Show Less at the bottom of an expanded thinking block (#216).** After reading a long trace to the end, fold it from there; its header stays in view. The header also works with Enter and Space. Thanks to FireInWinter.

## 4.15.2 — 2026-10-18

**A faster start on Windows when only some agents are installed.**

### Fixed

- **VS Code no longer freezes for half a minute on start when an agent isn't installed (#214).** On Windows, looking for an agent that isn't installed (Codex, Claude Code or Muse Code on a Grok-only machine) ran a slow system search every time, and AFK Pilot looks once per project, so VS Code reported the extension host as unresponsive and the panel sat on "Starting" for 30–60 seconds. Measured in VS Code with the same projects: the first conversation opened after 37 seconds before, 7 seconds now. Thanks to FireInWinter for the timed report.
- **In VS Code, View all on a command opens in a tab named "# Command"** ("REM Command" when your shell is cmd) instead of a cut-off start of the command (#175). Tool arguments, file reads and command output open unchanged. Thanks to padixa.
- **Dismissed tips stay dismissed on your other devices.** A tip you closed on your computer could come back on your phone; the start-up log no longer reports the tip settings as unreadable.
- **Settings → Remote control → Device manager** opens your device list again on a phone or browser.
- **An empty subscription usage popup now says why in the log (#202).** When Grok's usage reply can't be read, the AFK Pilot output channel shows one `[billing]` line naming the reply's fields and your plan, never your numbers. Thanks to padixa.

## 4.15.1 — 2026-10-16

**Muse Code sees pictures and shows its reasoning.**

### Added

- **Muse Code's reasoning shows with Show thinking traces (#207).** When Muse summarises its reasoning, the summary now appears as thinking, like the other agents', both live and when you reopen the conversation. Muse writes these summaries on harder work at higher effort; nothing needs to change in Muse's own settings. Thanks to zpanos74 for the request.

### Changed

- **A command you are asked to approve shows up to 10 lines** instead of 4, so most commands can be read before you answer (#208). The rest is still one click away under View all, and the card still doesn't scroll inside the chat. Thanks to padixa.

### Fixed

- **Muse Code sees an attached picture (#211).** Sending an image to a Muse conversation failed with a red "Internal error" before Muse was even asked; the picture now reaches Muse, and a model that reads images (Muse Wonder) answers about it. Thanks to zpanos74 for the report.
- **The desktop app no longer crashes when the terminal it was started from closes (#212).** On Linux, starting the app from a terminal and then closing that terminal showed "A JavaScript error occurred in the main process" (`write EIO`) at the next log line. The log file still records everything. Thanks to ajkessel.

## 4.15.0 — 2026-10-16

**AFK Pilot is the name, Antigravity joins as a fifth agent, and Projects is the folders you chose.**

### Added

- **Google Antigravity, experimental, on your own computer.** Turn it on in Settings → Advanced, then connect with your Google account or a Gemini API key. With a key you get every Gemini chat model the key can reach, Gemini 4 Argon included, and a new conversation starts on Argon unless its project remembers another model; the key stays inside AFK Pilot and never reaches the agent. Commands show what ran and its output, and a subagent's work sits inside its own card. Not available on cloud machines, and Gemini 2 models are not offered.

### Changed

- **The extension is now called AFK Pilot** (previously Grok Build (Community)). It runs Grok Build, Muse Code, Codex, Claude Code and, experimentally, Antigravity. Your settings, keybindings and conversations are unchanged.
- **Messages about the agent name the one you are using.** "Sends when Codex finishes", "Claude is thinking", "Antigravity is mid-turn", and the diff tab "Codex proposed: …" follow the conversation's agent instead of always saying Grok. (The banner when an agent's process exits still says "Grok exited".)
- **Claude Code starts new conversations in its own Auto mode**, unless you picked a mode. "YOLO" now names only Grok Build's auto-accept: Claude's is "Bypass permissions", Codex's "Full access" and Muse's "Allow all".
- **Claude's default model says which model it is**, for example "Default (Opus 5.5)".
- **Muse Code's settings sit in their own group** under Muse in Settings → Providers, folded by default.
- **Projects are the folders you chose.** In VS Code the Projects list used to include every folder any agent had run in, and benchmark runs and scripts had filled it with folders you never worked in. It now holds the folder VS Code has open, the folders you added, created or cloned, and any folder you pinned, coloured, gave an icon or archived. Once, on upgrade, it adds the folders you sent a message in through AFK Pilot in the last 30 days. After that, the first time you send in a conversation whose folder is not a project, a small strip offers **Add**, **Not now** or **Never for this folder** (on your phone too, and the `grok.askToAddProjects` setting turns it off), and Recent's `⋯` offers **Add to Projects**. **AFK Pilot: Rebuild Projects from recent activity** runs the one-time pass again without touching anything you chose. The desktop app and Cloud machines already listed only the folders they open.
- **Recent shows what you actually did.** It lists the conversations you sent a message in through AFK Pilot, plus those you opened here in the last three days, across every folder, newest first. Conversations that only appear in an agent's own history no longer fill it, and neither do automated runs (headless Grok, `codex exec`, Claude Code SDK scripts, routines).
- **Conversations older than 30 days are no longer listed.** Recent, each project's conversations and history search show the last 30 days of activity, for every agent. Older conversations stay on disk exactly as they were, a pinned one still opens from Pinned, and continuing one in its CLI brings it back. Skipping them before anything is read also makes long histories list faster.
- **The context meter shows large windows in millions** ("1.05M", "1M"), and an Antigravity conversation starts at its real window instead of the previous conversation's.

### Fixed

- **Projects fill at once.** On a computer with many projects and a long history, each project's conversations took about a second to list, one project after another, so the rail filled over a minute. They now arrive together in a second or two, and VS Code waits a few seconds for them before drawing Projects, so a quiet project normally goes straight to Project Archive instead of appearing under Projects first.
- **The rail on the phone and in the desktop app files projects the way VS Code does.** It lists every project's conversations, folded or not, so Project Archive matches across your devices; a project you fold stays folded.
- **A new conversation shows in the rail while it starts.** Its "New session" row stays while the agent starts, for up to a minute, and an empty project you start one in no longer disappears meanwhile.
- **A project's conversations no longer flash "Couldn't load"** when the computer answers slowly or a browser tab reconnects; the rail waits one more round before saying so.
- **The model chip waits for the models.** While a conversation is starting, and its agent has not yet said which models it offers (Antigravity can take over a minute on Windows), the model and effort chip reads "Loading models…" and does not open, instead of opening on the previous conversation's models or a placeholder. It opens as soon as the models arrive, and also when the start fails or the agent needs signing in, so recovery stays one click away. Applies on every surface, including the phone and the Pick Model command.
- **A click on a conversation always opens it.** Clicking a conversation that a phone or browser tab was still loading was refused with "already being opened in another tab or view", and the selection jumped back. The click now waits for that load and lands on the conversation, with the row reading "opening…" meanwhile. A slow open (Antigravity can take over a minute) no longer snaps the selection back after a few seconds either.
- **Muse Code says why a turn failed**, for example when your subscription's limit is reached, instead of "Internal error".

## 4.14.3 — 2026-10-14

**Choose how much context Grok keeps.**

### Added

- **Grok's context window (#202).** In a Grok conversation, the context popup has a **Context window** dropdown with the sizes the Grok CLI offers — 256K or 500K for Grok 4.7 — and `/context-window 500k` does the same (`/context-window` alone opens the popup). Switching to a smaller size the conversation already fills past 70% asks first: Grok will auto-compact the conversation on your next message if it no longer fits, and may if it is close. It appears when the model offers more than one size, with Grok CLI 1.0.46 or newer. Thanks to [@zfzfg](https://github.com/zfzfg) ([#205](https://github.com/phuryn/grok-build-vscode/pull/205)), and to [@FireInWinter](https://github.com/FireInWinter) for finding the CLI feature.

### Changed

- **Compact conversation** in the context popup is a primary button, so it reads as the popup's action in every theme.

## 4.14.2 — 2026-10-13

**Disconnect an agent without signing its CLI out, and a context meter that remembers a compaction.**

### Changed

- **Settings → Providers → Disconnect (#203).** On your own machine, the button for a connected agent now turns it off in this app and leaves its CLI signed in, so Connect brings it back without signing in again. It asks first only while that agent is replying. To sign a CLI out, for example to switch accounts, use **Grok: Log Out** in VS Code or the CLI's own logout command. On a cloud environment the button still reads **Sign out** and clears the CLI's sign-in, because nothing else on that machine will.

### Fixed

- **The context meter after `/compact` (#195).** In Codex and Claude Code conversations the meter drops to the compacted size when the compaction finishes and keeps it after a reload; before, it stayed at the old figure until the next turn. A Grok conversation no longer shows its pre-compact figure first when it reopens.
- **Quotes, dividers and more heading levels render (#198).** `>` quote lines (nested ones too), `---` dividers, headings underlined with `===` or `---`, and `#####` / `######` headings render in replies, plans and workflow output and in the desktop file preview, instead of showing their raw characters. Thanks to [@wayneadams](https://github.com/wayneadams) and [@zfzfg](https://github.com/zfzfg) ([#201](https://github.com/phuryn/grok-build-vscode/pull/201)).
- **Linux: "OS secure storage is unavailable" says why (#209).** In Grok Build Desktop the error now names the password store Electron picked and your `XDG_CURRENT_DESKTOP`, and suggests starting the app with `--password-store=gnome-libsecret` (GNOME) or `--password-store=kwallet6` / `kwallet5` (KDE).

## 4.14.1 — 2026-09-29

**See what a starting conversation is waiting for, and read a workflow as a process.**

### Added

- **Startup status above the composer.** While a conversation starts, a line above the composer says what it is waiting for: updating the CLI, starting the agent, opening the conversation, or loading its messages. Past 20 seconds it says the start is taking longer than usual and, in VS Code, offers Show output; a CLI update, which can take minutes, only counts its seconds. Send stays disabled until the conversation is ready, and its tooltip says why. The welcome panel no longer repeats the same status.
- **Workflow steps as a process.** An open workflow card draws its steps as rings on a track across the full width of the card, with each agent grouped under its step. Tap a step's ring to open its agents; a step that has not started and has no agents is only a marker. A long run folds to five slots so it fits a phone.

### Changed

- **Grok's own conversation names appear as soon as Grok sets them**, in the rail and the header, without waiting for a reload.
- **Listing a folder that does not exist yet is a grey row**, like a read of a missing file. Other failures stay red.
- **On phones**, the composer's menus keep a gap from the screen edge, a long message's Show more chip shows without hover, and the file tabs' overflow chip shows how many tabs it holds, so it no longer looks like the file's own menu.

### Fixed

- **Text typed while a conversation loads** is no longer wiped when the load finishes. Typed into an empty composer, it is kept, after any draft that conversation already had; text that was already in the box stays with the conversation you left.

## 4.14.0 — 2026-09-28

**Hand the conversation to your phone in one scan, and Muse Code in its own modes.**

### Added

- **Remote control, one button.** A phone button in the top bar. On a linked machine it shows a QR code that opens the conversation on screen on your phone; on one that is not linked yet it offers to sign in and link it. The desktop rail's and VS Code Projects view's session menus have **Continue on phone** for any conversation. After linking, the browser page that approved it shows the same kind of code. If another window of the app already holds the link, the popover says so instead of waiting.
- **Muse Code in its own approval modes (#192).** A Muse conversation offers Muse's modes under Muse's names: **Allow all** (Muse's full access, the same as `muse --yolo`), **Prompt unmatched** (Muse asks for anything no rule matches) and, on the desk, **On request** (tools run in Muse's sandbox, and it asks only when a tool requests it). Settings → Providers → Muse Code adds Shell sandbox, Sandbox network and Trust workspaces for new conversations. Approval changes apply at once; sandbox and trust change when the conversation reopens or a new one starts. Deny unmatched is held back until Muse fixes a bug that keeps every turn open for about a minute in that mode ([meta-models/muse-code-sdk#63](https://github.com/meta-models/muse-code-sdk/issues/63)).
- **Unsent text stays with its conversation (#187).** Switching conversations keeps each one's draft, including on a phone and in a new conversation. Thanks to [@mateolafalce](https://github.com/mateolafalce) ([#188](https://github.com/phuryn/grok-build-vscode/pull/188)).
- **Editing a sent message brings back its files.** Thanks to [@fiko942](https://github.com/fiko942) ([#157](https://github.com/phuryn/grok-build-vscode/pull/157)).

### Changed

- **Claude Code's background subagents** show as running in the background, instead of taking Claude's launch receipt for their result.
- **Every mode has its own icon**, so the mode button alone shows which is on, and Auto accept's lightning is no longer orange.
- **Mode descriptions show on phones too.**
- **A read of a file that does not exist yet is a grey "doesn't exist yet" row**, not a red failure. Agents check before they create a file. Other read failures stay red.

### Fixed

- **Muse Code on cloud machines can run shell commands.** Muse's sandbox cannot start inside a cloud machine, and Muse then refused every command in every mode but full access. The machine is already an isolated VM, so there Muse now runs without its own sandbox; its approvals still apply.
- **Switching an empty conversation to another agent** no longer shows the previous agent's modes and models under the new one's name while it starts.
- **A reopened Codex subagent that was cut off by a disconnect** shows as stopped, instead of running forever.
- **A Muse Code workflow's JSON result** no longer carries Muse's internal "Returned value:" label.

## 4.13.3 — 2026-09-28

**One card for a running workflow, and steps you can read at a glance.**

### Changed

- **One card for a running workflow.** It is pinned above the message box, and the place where it started keeps a one-line trace instead of a second copy. When the run finishes, the card lands where it started.
- **Unpin a workflow.** The pin button at the end of an opened workflow card puts the card back where the workflow started, with its controls, and the choice is remembered. A phone keeps its own choice.
- **Colours and words that mean something.** A workflow's header dots, steps and agents share one marker: green done, blue in progress, grey next, red failed. The steps run across with arrows, and the one in progress is bold. Every agent's rows use the same status words (done, running, failed, stopped), whichever agent reports them.

### Fixed

- **A reopened Grok workflow sits after the row that launched it**, not above it.
- **A Grok workflow that returns JSON shows it in the card**, instead of no result.
- **"Sending your message" clears once the message has gone through.** On a phone or browser it could stay up, "waiting for confirmation", after the message had already been sent and answered, until the next one.

## 4.13.2 — 2026-09-27

**Subagents and workflows show up for every agent, and cloud machines can update themselves.**

### Added

- **Subagents and workflows for every agent.** Claude Code workflows show their progress live, with the steps a workflow declares listed from the start. Muse Code workflows get a card with a dot for each agent and what the run returned. Codex subagents get a card with what the subagent answered. A reopened Claude Code conversation shows a finished background task as a short notice instead of raw XML.
- **Update a cloud machine from your phone.** When a newer release is out, a phone connected to a cloud machine offers **Update now**; an update marked as required applies by itself. Either way the machine waits until no agent is working — a workflow still running in the background counts — then updates and reconnects. If the new version can't be installed, it comes back on the version it had and says so.

### Changed

- **One quiet card for subagents and workflows.** Both kinds share one header: icon, kind, name, step dots for a workflow, status and time. Cards start closed. Open one for what it did (a subagent's activity, a workflow's steps and agents), the tokens where the agent reports them, and the result, which reads like a reply and has a copy button. A long workflow shows three dots around where the run is instead of every dot.
- **Cloud machines keep Claude Code, Codex and Muse Code current**, as they already did Grok.

### Fixed

- **A paused workflow's message keeps its formatting** (#189).
- **Messages sent while Muse Code posts a workflow's result go through.** They used to fail with "Internal error". Muse now queues them behind its own reply and runs them next.
- **Reopening a Muse Code conversation no longer fails with "already in use"** when another Muse window touched it a moment before.
- **Find opens a closed subagent or workflow card** when the match is inside it.
- **Muse Code's history no longer lists blank "Untitled" conversations** that were never used.

## 4.13.1 — 2026-09-26

**Connect uses the sign-in your agent's CLI already has.**

### Fixed

- **Connecting an agent no longer makes you sign in again** (#171). At the computer, Connect, in the agent chooser or in Settings → Providers, now checks whether Grok, Codex, Claude Code or Muse Code is already signed in on this machine, and if it is, connects with that sign-in. Before, it started a fresh sign-in anyway (for Grok, Codex and Claude Code, a terminal running the CLI's login, which opens your browser) and showed a sign-in panel even when the CLI was signed in. It shows "Checking…" while it looks. If the CLI isn't signed in, you get that agent's sign-in panel, and nothing opens until you press its sign-in button.
- **Muse Code's sign-in page opens only when you click it.** At the desk it used to open in your browser by itself, and clicking the link on its card did nothing. The link now opens it, and nothing else does.

## 4.13.0 — 2026-09-26

**Muse Code works properly now.** Muse arrived in 4.11, but much of it didn't work: the mode button did nothing, usage never showed, and a failed tool never said why. This release fixes those.

### Added

- **Agent and Auto accept for Muse Code.** The mode button on a Muse session now works. It offers **Agent** and **Auto accept**, the same two Codex offers. Plan isn't offered on Muse, because this app can't make Muse hold back file edits.
  - **Agent** leaves Muse's own approval settings in charge of what it asks you.
  - **Auto accept** approves each request Muse makes with a one-time allow. If Muse offers only a lasting allow, you're asked instead. It never gives Muse a lasting "always allow", so switching back to Agent leaves no permission behind.
  - A new Muse session starts in the mode you last chose, like the other agents. A reopened one starts in Agent.
- **Muse Code subscription usage.** The usage popover now shows Muse's current usage window and its weekly window. They appear once Muse reports them, usually after your first reply.

### Fixed

- **A failed Muse tool says why.** The row used to say only "Muse tool ended with status: failed". It now shows the reason Muse gave. If Muse gave none, it shows Muse's summary, or else the last lines the command printed.
- **Muse commands show their output.** A command that completes shows what it printed. When you reopen a conversation, every command shows its output, including failed ones.
- **Links to files in folders with spaces.** A link to a full path containing spaces is now a link instead of raw text, in paragraphs, lists and headings. That covers `[README.md](/home/me/My Project/README.md)` and the `[README.md](</home/me/My Project/README.md>)` form. A relative path with spaces stays plain text. From a phone or a browser, links to files on your machine still show as plain text, because they can't be opened from there. In VS Code and the desktop app, they open the file.
- **`####` headings** now render as headings instead of showing the hashes.

### Changed

- **Contributor models in the Muse model picker.** Where you can hover, with a mouse or trackpad, Meta's data-use notice is now in the tooltip. On a touch screen with no hover, it stays under the model name.

## 4.12.1 — 2026-09-25

**A workaround for Muse Code 1.4.0 failing to save a sign-in.**

### Fixed

- **Connecting Muse Code on Windows and Linux no longer fails because Muse can't store the sign-in.** Muse Code 1.4.0 can fail right after you approve the sign-in code, with `keychain write failed`, and Connect then ended in "sign-in did not complete". We've seen it on Windows 11 and on headless Linux, both from this app and from a plain terminal. On Windows and Linux, when this app signs you in to Muse or starts it, it now asks Muse to keep the sign-in in its own file, `~/.config/muse/auth.json` (where Muse 1.3.0 kept it), instead of the system keychain. It doesn't do this if you've set `TBH_CREDENTIAL_BACKEND` yourself. We've confirmed on Windows and on Linux that this lets 1.4.0 save the sign-in normally. macOS is unchanged. We've reported the bug to Meta ([meta-models/muse-code-sdk#38](https://github.com/meta-models/muse-code-sdk/issues/38)). Until it's fixed, `muse login` in your own terminal may still fail. Connect from the app instead, or run `TBH_CREDENTIAL_BACKEND=file muse login` (PowerShell: `$env:TBH_CREDENTIAL_BACKEND='file'; muse login`).

## 4.12.0 — 2026-09-25

**Links you can click, and Muse Code you can install.** Pull request and web addresses in a reply's text open from the chat, and a machine without Muse Code now offers to install it instead of doing nothing when you press Connect. The extension is also listed under a new name, **GUI for Grok Build & Muse Code**, because it is not only for VS Code and it drives four agents.

### Added

- **A pull request address is a button, and other web addresses are links.** A GitHub pull URL renders as a chip with the PR number and the repository, whether it stands alone or sits in a sentence (`abierto: https://github.com/owner/repo/pull/17`). Any other bare `http` or `https` address in the text is a link. Clicking either opens it in the browser. An address inside a code span or a code block stays literal; one in bold, or written as `<https://…>`, becomes a clean link without the markup leaking into it; and a Markdown link whose label contains an address stays one link, to its target. Thanks to [@mateolafalce](https://github.com/mateolafalce) ([#185](https://github.com/phuryn/grok-build-vscode/pull/185)), who also reported it (#184).
- **Install Muse Code from the app.** In VS Code, Cursor and the desktop app, when Muse is not installed its panel shows Meta's install command and an **Install Muse Code** button that runs Meta's official installer in a terminal after you confirm — on macOS and Linux, and on Windows too, where Meta's PowerShell installer puts `muse` on your PATH. Then click **Re-check** and **Connect**. From a phone or browser, the panel says Muse is not installed on that machine, since the install has to run there. On every surface, pressing Connect on a machine without Muse now says so, instead of briefly showing something and leaving you where you were.

### Changed

- **Listed as "GUI for Grok Build & Muse Code".** The two agents it names are the ones with no graphical interface of their own; the listing now names Codex and Claude Code as well, since all four run in the same window. The extension's ID is unchanged, so it keeps updating in place.

### Fixed

- **Ctrl/Cmd + mouse wheel no longer resizes the desktop chat** — including in the installed app, not only in development builds. Ctrl/Cmd + / − / 0 still zoom, and pinch-to-zoom in a browser is untouched. Thanks to [@fiko942](https://github.com/fiko942) ([#155](https://github.com/phuryn/grok-build-vscode/pull/155)).
- **Desktop updater: CVE-2026-54673.** The updater's HTTP library could forward credentials across a redirect; it is now on the patched `builder-util-runtime` 9.7.0. This app's update feed sends no credentials, so exposure was minimal, but the component is no longer the vulnerable version. Thanks to [@anupamme](https://github.com/anupamme) ([#182](https://github.com/phuryn/grok-build-vscode/pull/182)).
- **The GitHub Re-check in the Projects panel works** (#186). It did nothing at all; it now refreshes your GitHub sign-in the way the same button in the chat does, and still cannot start an agent you have not connected.
- **An agent that fails to start is reported, not thrown.** If the short check that reads Codex's or Claude Code's model list could not launch the agent at all, the failure surfaced as an unhandled error in the editor's log instead of a one-line message.

## 4.11.1 — 2026-09-25

**An agent you have not connected is never run.** Connecting an agent is now something you say, not something the extension works out by starting your CLI and seeing what happens.

### Fixed

- **An agent you never connected is never started (#171).** Being "connected" used to be inferred: a credential check that succeeded marked the agent connected and saved that permanently, and everything afterwards followed from that flag — reading conversation history when a window opened, re-reading the model list when a CLI's version changed, housekeeping and cleanup. For Claude Code and Codex, "checking" means opening a full session, which is why opening a settings page produced requests to a vendor nobody had signed up for. 4.10.0 closed the first of those doors and we believed it was the last one; it was not.

  Connecting is now a fact you state by pressing **Connect**, read from storage and never guessed. Nothing the extension does on its own runs an agent's binary without it: not history, not model catalogs, not version reads, not credential checks, not cleanup, not login retries. Detecting that a CLI is *installed* is still a look at the disk and still works, because otherwise there would be nothing to offer Connect for.

  **Existing connections start clean.** The saved flags cannot tell a deliberate Connect from one the extension assigned itself, so they are all cleared once. Any agent you actually use is one press to reconnect, and **your sign-ins are untouched** — nothing logs you out of anything.

- **"Open Muse sign-in" opens the browser.** Grok, Codex and Claude Code open one themselves; Muse's CLI prints a sign-in address and waits, so at the desk the button opened a terminal and left the address sitting in it. Muse now uses the same headless flow the phone does, and the computer opens that address for you. The link and short code stay on screen either way, and signing in from a phone is unchanged.

### Changed

- **Grok 4.7.** The README, the Marketplace listing and the project description name the current model (#183).

## 4.11.0 — 2026-09-23

**A fourth agent to talk to, and a workflow that knows when it is finished.** Muse Code joins Grok, Codex and Claude Code. A running workflow stays within reach; a finished one leaves a report where it happened, including when nobody was watching it finish.

### Added

- **Muse Code is a fourth provider.** Connect Meta's coding agent in **Settings → Providers**, then pick its model and reasoning effort, follow streaming replies, approve tools and resume conversations from history. Sign-in works from the editor, a browser or your phone: the computer running Muse starts its own login, and your screen shows Meta's link and short code. macOS and Linux install it with Meta's own script; on Windows that script does not run, so the CLI has to be put on PATH by hand — the extension no longer treats Windows as impossible, and starts Muse normally once it is there. About shows the installed CLI version once it has been read. Approval choices belong to Muse. Mode switching, steering, compaction, history deletion and the connectors managed here are not offered for it.

  Some of the models Muse offers are marked as contributing your data, including one of its own defaults. Meta's description is passed to the picker exactly as Meta writes it — “Your content, including inter-session messages, may be used for product improvement.” Worth reading before you pick one.

### Changed

- **A workflow stays in reach while it runs, and gets out of the way when it finishes (#163).** The live card pins above the composer, collapsed by default: its name, reported phase dots, current phase, elapsed time and when an update last arrived. Pause, Resume and Stop stay reachable. Open it for the phase strip and one row per agent; while it is closed, agents that have failed or are waiting on a permission prompt are COUNTED by state — “1 agent failed” — which is the smallest thing that distinguishes a stuck run from a quiet one without putting the roster back on the card. An arriving update is not proof that an agent is making progress, so the card keeps those two facts separate.

  When the run ends, the pin goes and its transcript marker becomes a **collapsed report**. The header shows the outcome, reported duration and phase dots without asking you to open it. Open it for the result and agent detail. A finish missed while nobody was watching is recovered from the saved workflow state; reopening an older conversation puts the report where the run happened, without reviving the pin or appending a second copy at the bottom.

- **The conversation list no longer starts a process for every project.** Codex, Claude and Muse each reuse one history connection across repositories. Opening several projects no longer multiplies the same background work, and the shared process starts outside the project folders so closing one releases it on Windows.

- **Counts read as counts.** Large counts use separators in the workflow card, file panel, settings routines and turn summary.

### Fixed

- **A Windows install path with spaces can start an agent again.** A command shim installed under a name such as `C:\Users\Jane Smith\…` was split at the space before the CLI could start. Signing in now preserves that path across all four providers, and Muse’s Windows launcher can start the agent from it too.

- **Clear all history says what it can clear.** The confirmation names the providers it can actually clear and says open conversations are kept; Muse is reported separately afterwards, as history that was not cleared. Muse rows no longer offer a Delete that cannot work.

## 4.10.0 — 2026-09-21

**This release is mostly about things the app was doing without being asked.** Closing the desktop window killed the agent you had left running. Opening Settings opened a real session with every agent you had connected, to learn something the page already knew. And in two places the app had the information you wanted and showed you something else — a document in a code fence you had to scroll sideways to read, and a context meter that threw away the number first.

### Added

- **Close the desktop window without quitting (#174).** On Windows and Linux the window now hides to a tray icon instead of ending the process. Closing used to mean "get this off my screen" and "stop being reachable from my phone" at the same time, with only the destructive reading available; now your agent keeps working and a linked phone keeps reaching it. The first time it happens you are told once, so the app does not simply vanish. **Quit** in the tray menu ends it, and **Settings → General** turns the behaviour off. **macOS is not covered.** Closing the window still quits the app there. The answer on macOS is its own convention — the app outliving its last window, with the dock icon bringing it back — rather than a menu-bar item, and that is a separate change from this one.

  If the tray icon cannot be created — a Linux session with no status-notifier host, for instance — closing quits exactly as it used to. Hiding a window that nothing can bring back would be worse than the problem being solved.

### Changed

- **Opening Settings no longer signs in to your agents (#171).** The Providers page proved every connected account the moment you opened it, which meant opening a settings page made around twenty network connections, started your MCP connectors, and built a throwaway session for each provider. Nothing was billed and no account was at risk — but nothing was learned either, because the page already knew what it was showing you. Detection is now local: it re-runs the CLI locators, and re-reads the Codex and Claude Code versions, so a CLI you installed or upgraded since launch still shows up and an available update is still offered. None of that contacts anybody. Proving an account now happens only where you ask for it: **Refresh**, or the **Re-check connection** a row offers once you have signed that provider in from a terminal.

- **Long lines wrap in a prose code fence (#181).** A fenced block with no language, or one marked `md`, `markdown`, `text` or `txt`, now wraps instead of scrolling sideways. Those fences are how an agent shows you a document rather than a program — an `AGENTS.md` it is proposing, a commit message it has drafted — and a document you have to scroll horizontally to read is not really being shown to you. Real code still scrolls, because wrapping breaks the indentation you read it by. Every block keeps a toggle, so where the guess is wrong you can overrule it per block.

- **The context number is the last thing a narrow composer gives up (#172).** As the composer narrowed it dropped the token count first — at the widest breakpoint of all — so the one number two people independently asked to be able to see was the first thing to go, while the model name and the effort level survived it. That order is now inverted: the effort chip goes first, then the mode label, then the model name is trimmed, and the count is last to be given up. Hovering it now shows the exact figures and the percentage, which previously meant opening the popover.

### Fixed

- **The "always-approve is set in your grok config.toml" dialog no longer appears every time you open the app (#177).** It was meant to explain, once, why the mode button says Auto accept when that setting lives in `~/.grok/config.toml` rather than in this session. The flag lived only in memory, so a desktop launch (and a new VS Code window) showed the same dialog again. It is now remembered, and a project that ships its own always-approve config does not get this notice on top of the consent dialog it already has. Thanks to [@mateolafalce](https://github.com/mateolafalce) ([#173](https://github.com/phuryn/grok-build-vscode/pull/173)).

- **Closing to the tray no longer holds up a Windows shutdown or sign-out.** Windows does not tell an app to quit the way the tray's own **Quit** does, so the window hid instead of closing and the machine waited on an app you thought you had already closed. It now recognises the session ending and gets out of the way.

- **The desktop log no longer fills with worktree capability lines.** Every time the conversation list was rebuilt, the app re-asked a CLI that had already said no whether it supported listing worktrees — a round trip and a log line each time, several per millisecond in bursts. It asks once per run now. A CLI cannot grow the feature while it is running.

## 4.9.0 — 2026-09-18

**This release is about being asked less and being told more.** A turn that edited five files made you open five tool rows to see what happened to one of them; a permission card asked the same question forty times a session because answering "don't ask again" granted almost nothing; and a workflow reported its progress as a percentage that was really a count of agents spent. Each of those is a place where the app had the information and handed you something else.

### Added

- **See a whole turn's changes to one file, in one diff (#168).** The Changes summary on a finished turn now expands each file into a single diff covering everything the turn did to it, instead of one diff per edit spread across the tool rows. The baseline is taken the moment the turn starts, so it is what the file looked like before the agent touched it — not before its last edit. It works wherever the card does: the VS Code side bar, the desktop app, a browser and your phone.

  Where a diff cannot be taken honestly, it is not taken at all. A folder that is not a git repository, a turn from a conversation you have reloaded, a project you switched away from between sending and clicking, a repository busy with another command — each of those falls back to the per-edit tool rows exactly as before, rather than showing you a diff of the wrong state.

- **Stop being asked about a command you have already approved (#61, #123).** A terminal permission card now offers **"Yes, and allow this program this session"**, naming the program it would allow. Grant `npm` once and `npm test`, `npm run build` and `npm ci` stop asking for the rest of the conversation.

  This is the part that was actually broken. The agent's own "don't ask again" remembers the **exact command string**, so approving `npm test -- users` does nothing for `npm test -- orders`; in a session where nearly every command differs by a path or a flag, nearly every one is a fresh question. That is why the setting felt like it was not working — it was working, on one string at a time.

  The grant is deliberately narrow. It lasts for the conversation and is gone when it ends; nothing is granted until you grant it; a chained command is judged one segment at a time, so `npm test && rm -rf build` does not ride in on an `npm` grant; a command we cannot take apart with confidence still asks; and while you are in Plan mode nothing is auto-approved at all. Every command allowed this way still appears in the transcript as an answered card, because "it stopped asking" must never mean "I could not see what it did".

  For a grant that outlives the conversation, the agent's own `[permission]` rules in `.grok/config.toml` take glob patterns and are enforced before the request ever reaches us.

### Fixed

- **The permission card asks one question with three answers, not four (#154).** It offered four rows of equal weight, two of which remembered your answer in ways that mostly did not help. Now: yes, yes-and-allow-this-program, no. The row that was removed is the one the two reports above are about — it promised to remember and remembered one exact string.

- **Agent edits stop closing your open editor tabs (#167).** Opening the diff for a proposed change took VS Code's preview slot — the italic tab a single click in the Explorer produces — and whatever was sitting there was gone at that instant. It read as the agent closing your files; it never closed anything, it took the seat. The diff now opens as its own tab and never asks for that slot. (3.19.2 fixed the same report's other half, which is why it came back.)

  One consequence worth knowing: a turn with many edits now leaves a diff tab each rather than reusing one. They close as you answer each card, so they only accumulate where cards go unanswered — which is the case where you wanted the tabs anyway.

- **A workflow no longer reports how much of its budget it has spent as though it were progress (#163).** A deep-research or workflow run drew `agents used / agent budget` as a percentage, in the same place a Goal card draws real completion — so "2%" meant "one agent of fifty gone", and a run doing an hour of useful work inside a single agent sat at the same number the whole time. It now reads `3/50 agents`: the same fact, in a form that cannot be mistaken for a finish line. The card also shows elapsed time while a run is working, so a long quiet stretch is visibly *working* rather than possibly wedged.

- **Pausing or stopping a workflow now changes the card that reports it.** Pause printed its confirmation and the card carried on as though nothing had happened: the button still said Pause, the phase still named the step it had stopped in, and the three dots kept pulsing beside a run that was no longer running. A run reports its lifecycle (`active`, paused, cancelled) separately from its position within that lifecycle, and the card was reading only the position — which a pause never changes. It now says **paused**, offers **Resume**, stops the dots, and keeps the step name on the line below, because where a paused run will resume from is worth knowing. A stopped run is marked ended and its controls are taken away.

- **The run card says words, not the machine's vocabulary.** Labels like `phase_entered` and `user_paused` reached the card exactly as the CLI spells them internally. Anything it sends is now shown as ordinary English, including names we have never seen, and an event that only repeats what the card already says is dropped instead of printed twice. The liveness dots also moved off the end of the run's name, where they were indistinguishable from the "…" of a name too long to fit.

- **Controls that could not work are no longer offered on a phone.** An "open diff" on a tool row posted a request only a desk machine can answer, so on a phone or in a browser it did nothing at all — while the diff it would have opened was already on screen directly above it.

- **A turn from a reloaded conversation explains itself instead of opening the wrong edit.** The per-turn diff baseline lives in memory and does not survive reloading the window, and those rows were quietly falling back to whichever single edit touched the file last — so a file the turn changed three times offered you the third change while the row's own `+/−` counts described all three. Those rows are now plain text, with a line at the bottom of the card saying the diffs are kept only while the session stays open. Hosts without per-turn baselines keep the behaviour they have always had, and say nothing.

- **Waking your machine no longer strands the Changes view on a phone.** A reconnect snapshot that arrives before the machine has rebound its project reached the panel as "no project", which it read as a project *switch*: it left Changes for Folders, and the file diff you were reading was left saying "Reading the diff…" for a request that had died with the old connection and would never be asked again. The panel now keeps the project it had until a real one replaces it, and entering Changes re-reads the open diff the same way it already re-reads the file list.

## 4.8.0 — 2026-09-17

**A project can now wear an icon, so you can find it without reading.** Colour told two projects apart; it could not say which was which, and a rail of six tinted folders is still six folders. Each project now carries a mark you choose, drawn everywhere the project is named.

### Added

- **Give a project an icon (#165).** **Set icon**, on a project's ⋯ menu or its right-click menu, opens a grid of ninety-five marks in six groups — Shapes, Build, Work, Talk, People, Play — with a search over their names and the plain folder at the top to go back to none. What you pick is drawn on the project's row in the rail, on the chip above the message box, in the project switcher and above the file panel, and it is the same glyph in every one of them. It belongs to the project rather than to the machine you set it on, so it follows you from VS Code to the desktop app to a Cloud machine to your phone.

### Fixed

- **Menus on a project row stop closing themselves.** In VS Code every popover on a project row — the ⋯ menu, the colour swatches, the new icon grid — closed itself every second or two. The rail rebuilds whenever the conversation files behind it change, and another extension writing its own transcripts is enough to drive that indefinitely; the rebuild now waits until you are finished with the menu. It was always this way — a menu you dismiss in two seconds tolerates it, a grid of marks you are reading does not.

- **Conversations sit under their project on your phone and in the desktop app.** A project's row indents for its fold arrow and its conversations did not, so a conversation sat to the left of the project it belongs to and the rail read as a flat list. The VS Code side bar had already been fixed for this; the phone, which is where it was reported, had not.

## 4.7.0 — 2026-09-16

**Linux is a platform we offer, not just one we use.** The desktop app has built a Linux AppImage on every release since 4.5.2 — it is what Cloud machines run — but it was never offered to anyone, and the few people who found it got no updates. Both halves are fixed. Nothing changes in the VS Code extension itself; this release is the desktop app and the download page.

### Added

- **Grok Build Desktop for Linux, offered properly.** The download page recognises a Linux machine and gives you the AppImage, with the two things you actually need to run one: make it executable, and have FUSE installed (`libfuse2` on Debian and Ubuntu). A phone gets told an AppImage will not run there rather than being handed one — every Android browser calls itself Linux, and Chrome OS cannot run one either.

- **Linux desktop builds keep themselves up to date.** Packaged Linux builds now use the same update feed Windows and macOS have had since the feature shipped: a new version downloads quietly in the background and installs when you quit, or when you click **Restart to update**. Before this there was no Linux feed at all, so the app fell back to a notice that sent you to a page which did not recognise the operating system it had sent you from — a dead end that looked like a download link.

  **If you are already running it, one manual replace gets you onto that.** A build can only update itself if it carries the feed, and no release before this one did. So on 4.6.1 or earlier: download the AppImage once more and replace the file you have. After that it stays current on its own. **Windows and macOS are unaffected** — they have had a real feed all along.

  If you run the AppImage **extracted** rather than as a file — what you do when your distro has no `libfuse2` — nothing can install itself in place, so the app tells you a new version is out and you replace it by hand, exactly as before.

## 4.6.1 — 2026-09-16

Four fixes, each one the same shape: something the app recorded once and kept trusting after it had stopped being true.

### Fixed

- **The reasoning effort you pick is the one you get (#162, #164).** If your `~/.grok/config.toml` sets `models.default_reasoning_effort`, that value quietly won over the level you chose — every new conversation started at the config's level whatever the picker showed, and the strip snapped back a second later. Your choice is now applied to the session itself before the picker ever reads it. (4.5.2 fixed a different cause of this same symptom — a workspace setting outranking a global one. This is the one that was left, and it is why the report reopened.)

- **AFK Pilot can open a conversation again after you close a project at the desk.** A browser connecting after the folder it had been using was closed inherited that closed folder and was refused — including when it asked for a conversation in a project that was still open. New tabs now follow the folders that are actually open, reconnecting tabs recheck what they restored before using it, and asking for a specific conversation in an open project gets you there from a stale tab. A refusal now says so, instead of leaving the page waiting on a conversation it would never receive.

- **An old conversation with nothing in it lets you change agent.** Opening a saved conversation assumed it had history, and history is what pins it to the agent that made it. One that turns out to be empty now offers your other connected agents; one that fails to load keeps the lock rather than guessing.

- **Pinning and unpinning answer the click.** The row waited for the desk to write the change and report back, which read as a dead control and invited a second click that undid the first. It now moves when you click it and reconciles with the host's answer afterwards, so a slow reply cannot undo a newer click, and a change that fails to save puts the row back where it was.

## 4.6.0 — 2026-09-14

**When an agent's sign-in expires in the middle of a conversation, the app now helps you fix it where it broke.** Until now the vendor simply started refusing turns, and every way back to a sign-in was somewhere else — the onboarding card deliberately refuses to paint over a live conversation, so the one screen that explains how to connect an agent was the one screen you could not get to. Alongside that: voice typing no longer needs an xAI key if you already pay OpenAI, and the context donut now shows how much of your subscription window is left.

### Added

- **A way back in, above the message box.** When the agent you are talking to needs signing in again, a card appears directly above the composer — on the conversation that is failing, not in a settings page you have to go and find. It says the account is still linked and only its sign-in expired, and it offers the same sign-in the accounts row does. Your conversation stays usable; being locked out of your own transcript over somebody else's expired token would be worse than one more refused send. On a phone it runs the device-code flow; where the host is too old to sign in remotely it says so plainly instead of showing a button that does nothing.

- **Voice typing with the account you already pay for (#124).** Speech-to-text was xAI-only, so without an xAI subscription you had to supply an xAI API key at $0.08 a minute to dictate a prompt. OpenAI is now a second backend, at a fraction of that, using a key you may already hold. Pick one in Settings, or leave it to follow the agent you are using. (Anthropic publishes no speech-to-text API at all, so there is no Claude-native option to offer — that is the vendor's boundary, not a gap here.)

- **How much of your subscription window is left (#159).** The context donut has always answered "how full is this conversation". It now also answers "how much of my plan have I used this week", as labelled windows with a meter, a reset time, and when the reading was taken. Grok asks its account, Codex reads the file Codex itself writes, and Claude's arrives with your next reply — which the panel says, rather than showing a blank that reads like a broken screen.

### Changed

- **Claude's model picker names models.** It was listing policy names and context sizes; it now says which model you are choosing.

- **Opening Projects on a phone closes what it slides over.** The drawer used to come across an open model, mode or context popover and leave it underneath.

- **Section headers in popovers have air on both sides of their divider**, and the subscription note's reset and observation times are two lines of one remark rather than two remarks with a gap between them.

### Fixed

- **Signing in actually fixes the conversation you signed in for.** Renewing an account used to leave the failing conversation exactly as it was: it still held a process built on the dead token, and that process had already spent its one automatic retry, so the very next message was refused again and the card came back. Completing a sign-in now re-arms that retry everywhere, and the next message restarts the conversation's agent behind the scenes and sends what you typed.

- **The offer stops appearing and disappearing on its own.** The card blinked and then vanished, most visibly on a phone. Two separate things were quietly deciding the account was fine again — starting a fresh agent process, and a history listing that came back — and neither is evidence: both complete perfectly against a dead token. Only something the account itself accepted clears it now: a turn that was answered, a message that went through on the second try, an explicit re-check, or a sign-in the vendor confirmed.

- **A prompt sent during an expiry is not sent twice.** When the app restarted the conversation to retry your message, the agent's own replay put that message back on screen and the retry added a second copy. It now recognises the one the replay restored.

- **On a desktop, signing in again keeps you in the conversation.** Renewing an expired account used to park the transcript you were in and open a new empty one — from a card whose whole purpose was to save you that trip. Connecting an additional account still starts fresh, because that genuinely is a different errand.

- **The sign-in you are already doing is not offered again.** After you pasted the device code, the entry field closed while verification ran and the card underneath went straight back to "Sign in" for a second or two — which reads as a failure at the exact moment it is working, and a second tap restarts the flow. It now says "Signing in…" until the flow actually ends.

- **A sign-in that worked says so.** The agent's refusal used to stay the last thing on screen, so a wizard closing in silence read as another failure. A short line now appears under it. It is deliberately temporary and does not come back when you reopen the conversation.

- **Codex account usage reads the newest observation, not the newest file.** Codex does not always write to the file with the latest name, so the panel could report an older reading as current.

- **A phone's microphone says why it cannot record.** It failed silently — no message, no error, nothing. It now names the reason.

- **The desktop app stops dropping messages nothing had registered for**, which is what made some controls do nothing at all there while working everywhere else.

- **A question card closes when the agent stops waiting for an answer**, instead of sitting there after the moment has passed — on every surface, not just the one you answered it on.

- **The subscription panel does not promise numbers your computer cannot send.** Opened from a phone against an extension older than this release, it painted the section anyway — telling a Claude user to wait for a reply that could never fill it. It now appears only once the reading it needs has actually arrived.

## 4.5.2 — 2026-09-13

**If your project had its own setting for reasoning effort, the picker could not move it.** You dragged the strip, the new level showed while the popover was open, and about a second after you closed it the level went back — to the same one every time, whatever you picked. Reported as "can't set effort level; goes back to 'low'" (#162), and invisible to anyone without such a setting, which is why it took a screen recording to see.

### Fixed

- **The effort you pick is the effort the conversation runs at.** Your choice was written to your user settings while the next session read the value that actually applies here — and a project-level setting outranks a user one. So every change was recorded faithfully somewhere nothing would ever read, the conversation restarted at the project's level, and the strip reconciled to that. The picker now moves the setting wherever it lives, so what you pick is what the conversation gets. The model and mode pickers were written the same way and are fixed with it.

- **One level is called one thing.** The effort strip's header said "Extra high" while the tip directly beneath it said "XHigh", because the tips were spelled out separately from the name. They share it now, and the descriptions in Settings match.

## 4.5.1 — 2026-09-13

**The control under the message box stops being an anonymous cog.** It says which model is answering and how hard it is thinking, right there on the button, and opens the picker rather than a menu you then navigate. Effort became a strip you can drag instead of five dots with no scale attached. The picker now stays open while you change your mind — pick a model, then pick an effort, one visit — and both changes leave together when you close it. Alongside that, three things that were plainly wrong on a phone: effort changes that appeared not to save, a picker that went half-transparent for the length of a turn, and a context breakdown that broke numbers in half.

### Added

- **A composer chip that names what it holds.** Which model is answering and what effort it is running at, on the face of the button, where it used to take a click and a menu to find out. Clicking it opens the model picker directly. The mode button beside it is unchanged.

- **Effort is a strip, and you can drag it.** Five dots are a quantity with no scale attached; this is a rail with a gradient and a knob, and the stops come from what the model you are on actually advertises — so the ladder matches the model rather than a fixed list. Drag it with a finger or a mouse, or tap a stop. One effort is one colour on every surface: the same four anchors are declared in the extension, the desktop app and the web client.

- **The microphone moved out of the message box.** It sat inside the text area, so every line of a long prompt was indented around a button that only matters at the start. It is in the toolbar now, and the text takes the full width.

### Changed

- **The picker stays open when you pick a model.** Choosing one used to close it, so "this model at that effort" cost two visits — and the second could not start until the first had finished restarting the conversation. Now the chip and the strip update the moment you tap, the popover stays up, and the change is committed once when you close it. Reopen it before it has landed and you see what you picked, not the value being replaced.

- **Model and effort leave as one message, and cost at most one restart.** When a single visit changes both, they travel together rather than racing each other, and if the model change has to restart the conversation the effort rides that restart instead of asking for a second one. Pressing **Send** with the picker still open commits it first, so the prompt runs on the model you just chose and not the one you replaced — and a send waits for the change to land. If applying it needs a restart and the app asks you about it, the send stops waiting and goes to the conversation you are in, because a question on screen must never quietly swallow what you typed.

- **The context ledger says thousands as thousands.** `1.48K`, `10.28K`, `499K`, `1.2M` — two decimals below a hundred thousand and none above it, with the exact figure still in the donut's own tooltip. Numbers under a thousand are short enough to say outright and are left alone.

### Fixed

- **An effort change sticks instead of silently snapping back.** Reported on a phone as "starts saving, refreshes, then nothing happens", with the control unmovable a second time. Two causes under one symptom: on a conversation with no history the app restarts the session to change effort, which locked the control mid-gesture and swallowed every correction after the first — the strip now previews while it is open and commits once, at the end, on the level you actually landed on, which is also one restart rather than one per stop your finger crossed. And on Codex the conversation announced the CLI's own configured default a moment before the requested level applied, so the strip redrew at whatever `~/.codex/config.toml` says and stayed there.

- **The picker stops going half-transparent while an answer streams.** Selection is locked for the length of a turn, and that was being said with opacity — over a transcript on a phone it read as a half-erased panel rather than a locked one, and it washed out the effort gradient, whose colour is the whole readout. Locked is a text colour now.

- **The context breakdown stops breaking numbers in half on a phone.** `10,284` was arriving as "10,28" and then "4" on the next line. The popover is shrink-to-fit, and the rule that lets long version strings wrap in the same rows had collapsed it toward the width of a single character; it now asks for the width its contents want, and a figure is one word whatever its label does.

## 4.5.0 — 2026-09-11

**Steer stops being a Grok feature, and every installer starts aiming at the version this app tells you to be on.** Codex hears a mid-turn correction now, attachments and all. Both ACP adapters moved — Codex ten minors, Claude seven — behind a new gate that drives the real adapters against your own CLIs instead of a stand-in. And a chain of small dishonesty around CLI versions is gone: the Providers row named a version, every installer fetched whatever was newest instead, and pressing **Update** stopped every session on that provider to install something already on disk.

### Added

- **Steer works with OpenAI Codex.** A message sent while an agent is working has always had two outcomes — queue it, or **Steer** it into the running turn without cancelling anything or losing the tool work in flight. That second one was Grok-only, and not because Codex could not do it: its adapter registers mid-turn steering and advertises it at startup, and the button was being drawn off a provider name instead. Your correction now reaches the turn you are watching, with attached files and images along with it. Claude Code has no mid-turn interject at any version, so there the button stays absent and a message you send while it works queues, which is what it always did.

- **Edit the config file each CLI actually reads.** Gear → **Provider config files** opens `~/.grok/config.toml`, `~/.codex/config.toml` and `~/.claude/settings.json` in the same editor the file panel already uses — from a phone as readily as at the desk. Those three files are the whole list; the credentials that sit beside them are not reachable from here. A CLI reads its config at startup, so the panel offers to restart the conversation you have open once you save, and says plainly that other running sessions keep the settings they started with.

- **Changes wherever there is a repository.** The Changes view was gated on Coding purpose. It now appears whenever the conversation has a repository, because cloning one and reading what changed in it is not a coding-only thing to do. The Changed-files card at the end of a turn stays Coding-only — it belongs to the turn that made the edits, not to the repository.

### Changed

- **The Codex and Claude adapters moved to the versions people actually run** — `@agentclientprotocol/codex-acp` to 1.11.0 (ten minors) and `claude-agent-acp` to 0.76.0 (seven). An adapter bump moves streaming shape, tool-call framing, permission parameters and session resume at once, and until now nothing in the test suite drove a real one. `npm run smoke:acp` does: it takes both real adapters against your own Codex and Claude CLIs and reports pass or fail per capability — initialize, session, streaming, a tool call, a permission request, mid-turn cancellation, resume, and steering — so a bump that breaks one provider is dropped alone instead of shipping.

- **Update installs the version the app names.** The Providers row reports the version this release is built against and offers to move you to it, and then every installer fetched "latest" instead — so a machine that had just been updated could still be told it was behind. npm installs, the CLIs' own updaters and the cloud machines' boot script now all take the exact version. Codex's own updater is the one deliberate exception: we never measured a version-capable form of it, and guessing one turns a working update into a failing one.

- **Update stops tearing your sessions down for nothing.** The row that enables the button can be minutes old, and you may have updated in a terminal since — or another window may have done it already. The version is re-read at the moment you press, and a CLI that is already current simply says so, instead of stopping every conversation on that provider for a few minutes to install what was already there. A version that cannot be read is not treated as current: that is not evidence of anything, and refusing on it would strand you on a broken binary.

### Fixed

- **A returning machine reconnects in seconds instead of half a minute.** A laptop or cloud machine that suspends leaves its connection frozen open at the relay, so the same host coming back was told the device was taken — and then doubled its own retry delay on every refusal: 2, 4, 8, 16, 30 seconds. Measured on a real machine rather than reasoned about, eight of those ladders over three days. The service now asks the connection it is holding whether it is still alive the moment somebody knocks, and the returning host waits that check out instead of spending a full backoff step on it.

- **Waking a cloud machine from a phone says what is happening, and offers something to press.** The page used to infer the machine's state from how long it had been quiet, which is how a machine that was already awake could look asleep, and one that would never answer could look busy indefinitely. It now reports what is actually known — checking, waking, waiting for the host, reachable, failed — and a wake that fails ends in a **Retry** rather than a spinner.

- **A correction Codex refuses no longer takes the answer you were reading with it.** Codex can refuse a steer in-band, as a perfectly successful response that carries a failure inside it, and the first version of this feature read that as a dead connection — dropping the reply that was streaming at the time. A refusal now queues your text, tells you it did, and leaves the running answer and the Steer button alone. A refused correction sent from a phone is no longer billed twice, either.

- **Copy image works for pictures the agent generated, in the desktop app.** Copying at original resolution needs a handle to the file on disk, and generated images never got one, so the button was disabled with an honest message and no way forward. It works now, and a phone keeps the picture it already has rather than fetching it again.

- **A connector whose server we watched fail is no longer handed to the agent.** A connector with a valid token whose proxy cannot reach its server used to go to the agent anyway: the agent called a tool on it and the call hung, which on a phone is a dead end. That outcome is now remembered, and only a proxy that exited with a terminal connection error counts — a timeout, a spawn failure, a registry lookup or a successful transport fallback all withhold nothing, because a false positive silently removes a connector that works.

## 4.4.0 - 2026-09-09

**Is my work safe to walk away from?** The panel now answers that without leaving the conversation: a **Changes** view that says where things stand in one sentence and carries one button for the whole promise, a **Changed N files** card at the end of every coding turn, and a refused push that names the next move instead of quoting git at you. Alongside it, a design pass over the file panel's strip: one selected thing, one palette for "changed", and a folder icon that means "project" and nothing else.

### Added

- **A Changes view, reachable from a phone.** The file panel's branch button carries a badge of not-committed files and opens a view that answers the question you actually have — conflicts, then uncommitted work, then unpushed commits, then clean — in one sentence, with the size of the change beside it. **Commit** and **Commit and push** share one row, unpushed commits get **Push N commits**, and **Move to a new branch…** takes the whole batch aside. It is every changed file or none: to leave one out, discard it from inside its diff, because an irreversible action should require having looked. Each file opens into the same diff the chat renders under a tool call. It never runs `git fetch`, so *behind* is as of your last one and the line says so. Coding purpose only, and it reads and works the same from a phone as at the desk.

- **A refused push says what to do next.** When GitHub will not let you push, the notice reads **Push needs GitHub. Connect it in Settings.** with a **Connect GitHub** button that takes you there. When the remote has commits you do not have, it says so and offers **Ask the agent to pull**. A protected branch, a repository that is not there, a remote that cannot be reached and hosts other than GitHub each get one plain sentence, with git's own line underneath for those who want it. **Ask agent to pull** also sits on the branch line at all times; it puts the request into the message box and leaves sending to you.

- **A "Changed N files" card at the end of every coding turn** ([#82](https://github.com/phuryn/grok-build-vscode/issues/82), [PR #83](https://github.com/phuryn/grok-build-vscode/pull/83)). Every path the turn touched with its `+N −M`, git's own M / A / D letters in front, and **Open Changes** one tap away. Tap a row for that file's diff, or the header to fold and unfold the card. **Expand diff card** (Settings → General) chooses whether cards start open; on a phone the choice is per device. Built by @datvm.

### Changed

- **One selected thing in the file panel's strip.** The project folder, the file tabs and the Changes button used to mark "where am I" three different ways, and entering Changes lit two at once. Now one underline, on whichever of the three is showing. Every named tab closes itself, and so does every row of the overflow menu, so shutting five files on a phone no longer means opening five files first.

- **One palette for "changed".** The yellow that means "modified, not committed" marks the dot on a tab, the M beside a file, the count badges, and a small dot on every changed file and every folder above it — so a closed folder that hides a change now says so. Added is teal and deleted is coral on the tree, the card and the diff alike, with darker relatives on a light theme.

- **A folder icon means a project.** Tree rows lost their folder glyphs; the strip title wears the open-folder outline and stays muted until it is the selected thing; the projects rail draws its folders in outline too. The count badge is a circle. Refresh lives beside the tree's filter and only there — Changes re-reads on its own.

## 4.3.0 - 2026-09-08

**A long conversation stops paying twice for the context it already sent.** An outside contributor benchmarked multi-turn conversations and found prompt caching never engaging at all — input climbing turn after turn while nothing was ever read back from cache. Five separate causes, each fixed where it started. Alongside that: copying a picture out of a conversation, an experimental button that walks back through your own prompts, and dragging files in from the Explorer finally doing what it looks like it does.

### Added

- **Copy a picture out of a conversation** ([#150](https://github.com/phuryn/grok-build-vscode/issues/150)). Click an image in the transcript to enlarge it, and **Copy image** puts it on your clipboard at its original resolution — not the preview you are looking at, which is scaled to fit. It works from a phone or a browser as well as at the desk. A host older than this release cannot supply the original, and there the button is simply absent rather than quietly handing you a smaller picture than you asked for. Requested by @Emma-Walker.

- **A button that jumps back to your previous prompt** ([#150](https://github.com/phuryn/grok-build-vscode/issues/150)). Off by default, under **Settings → Advanced → "Experimental: Previous prompt button"**. A circle sits above the message box and walks backwards through your own prompts, marking the one it lands on so you can see which it means — including while an answer is still streaming, which is exactly when "what did I ask?" comes up. Pressed from inside an answer it takes you to the prompt that answer started from, and it stops at the first prompt rather than wrapping. The setting is per device, so a phone and a desk can disagree. Experimental because the shape of it is still an open question with the person who asked for it. Requested by @Emma-Walker.

- **The Explorer's context menu attaches everything you selected.** **Add to Grok chat** attached only the file you right-clicked, so highlighting five files and choosing it attached one. It now attaches the whole selection, and a file outside the conversation's project is refused once rather than once per file.

- **Two more tips on an empty conversation**, both about gestures that already worked and that nothing told you about: how to drag files in from the Explorer, and pasting a screenshot straight into the message box. The paste tip is withheld on a phone, which cannot do it.

### Fixed

- **A conversation stops re-sending context it has already sent** ([#151](https://github.com/phuryn/grok-build-vscode/issues/151)). Prompt caching never engaged, so every turn re-paid for the whole conversation: input grew 6.6k → 21.5k → 28.5k tokens over three turns with nothing read from cache. Reported with measurements and tested diffs by @zfzfg.

- **A large editor selection is sent as a reference instead of a copy of the file.** A big selection re-injected around 102,000 characters into every single turn. Over 400 lines or 20,000 characters it now becomes the file's path and the line range. Older conversations still restore correctly.

- **Steering an agent no longer re-sends whatever files happen to be open.** An interjection was quietly appending the ambient editor chips, so each one re-sent the current editor on top of what you typed.

- **Each agent remembers its own effort level.** A single Grok-scoped setting was being used as the default for Codex and Claude Code too, so choosing an effort for one agent leaked to the others.

- **An exhausted quota costs one turn instead of two.** A 403 that was not a credential problem re-sent the whole prompt against the same ceiling before giving up, and reported the second failure rather than the real one.

- **No more command windows flashing on Windows.** Finding an agent's CLI shelled out to `where`; it now reads `PATH` directly, and falls back to a shell only when it has to — with the window suppressed.

- **Dragging files out of the Explorer works** ([#136](https://github.com/phuryn/grok-build-vscode/issues/136)). It read as doing nothing, and was two bugs stacked. VS Code blocks its own drags from reaching any panel unless Shift is held, so the Explorer — the drag everyone tries first — never arrived. Shift was also *our* modifier for pasting a file's text inline, so the drops that did land silently became whole-file inline attachments and dragged images skipped image import entirely. Shift now means "inline" only for a drag that came from outside the editor. Reported by @rj-au.

- **The context popover opens on the figure you clicked it for.** Reading one number unrolled two full ledgers and a list of restatements over it. Those fold now, each remembering whether you left it open, and the marker sits next to the word it opens instead of adrift at the far edge of the row.

## 4.2.0 — 2026-09-07

**Keep an agent's CLI current without leaving the app, and connect an app from your phone.** Two things that used to need a terminal — updating the CLI an agent runs on, and finishing a connector's sign-in — now work from wherever you are, including a cloud machine where there is no terminal to reach.

### Added

- **Update Codex's and Claude Code's CLI from Settings → Providers.** When the CLI on your machine is older than the version this release is built against, its row offers to update it — installed the way *you* installed it (npm, Homebrew, or the vendor's own installer), never quietly switching you to a different one. The row names the version you have and the one available, and appears only when there is actually something to take. Running sessions stop while it happens and the conversations you had open reopen when it finishes. **Refresh** re-reads the installed version, so a CLI you changed in a terminal is noticed without restarting anything — which is the only way to notice it on a cloud machine, where there is no window to reload. Codex also says so on an empty conversation, because an old CLI there costs you the newer models.

- **Connect an app from a phone, and from a cloud machine.** A connector's sign-in used to end with a failed `http://127.0.0.1:…` address you had to copy out of your phone's browser and paste back into the app. The sign-in now lands on a real page that tells you to return to AFK Pilot, and the app collects the code over the network and finishes the exchange itself — there is nothing left to copy. (GitHub is unchanged: it takes a token you paste, because that is what GitHub issues.) Connectors are offered on cloud machines too, which previously had no way to reach them at all.

- **Archive a project.** Projects you are done with fold away on every surface — desk, browser and phone — including the one you are currently standing in. Archived is a property of the project rather than of the window you happen to be looking at, so it no longer differs between surfaces.

### Fixed

- **Plumbing that lost a race is not an error in your conversation.** A connector whose server was slow to answer left a red `mcp__…__startup` row sitting in the transcript, with nothing you could do about it. Those rows never enter the conversation now; a genuine failure is written to the host log where it belongs.

- **An empty conversation is no longer "could not be reopened" after a CLI update.** Reopening a conversation you never typed in asked the CLI for a session it had never saved, so the update finished by reporting a failure that had not happened. An untouched conversation simply starts fresh.

- **"Update completed" stops greeting every new conversation.** The result of an update stayed on screen indefinitely and reappeared on each new conversation. It is cleared when you start one.

- **An update is not reported as completed over a red conversation**, and a session start you did not ask for no longer announces itself in your transcript.

- **A connector keeps the registration that owns its tokens.** A refresh could pair a connector's tokens with a different registration, after which the connector could not be used until it was signed in again.

- **A provider's models are re-read when its CLI changes underneath the app**, instead of offering the list the old CLI had.

- **A connector sign-in belongs to the workspace, not to the tab that opened it** — so closing that tab, or switching to another, no longer strands a sign-in half-finished.

- **Archiving every project no longer takes the controls with it**, leaving a page with nothing on it and no way back.

- **A connector waiting for your consent no longer spends the session's startup budget**, which could make the whole conversation fail to start rather than just that connector.

### Changed

- **Anonymous usage telemetry can now tell remote and cloud use apart.** Cloud machines reported as the desktop app, and a conversation started at a desk and continued from a phone counted as a desk conversation, so remote use was undercounted by an unknown amount. Two small events — opening the remote portal, and the first remote message of a conversation — and a third value for the host kind fix both. No content is involved, the opt-out is unchanged, and every field is listed in [docs/privacy.md](docs/privacy.md).

## 4.1.8 — 2026-09-05

**Opening a conversation no longer freezes the app when you have a lot of them.** One shortcut on the way *out* of an untouched conversation was doing two expensive things nobody asked for, and both got worse the more conversations you had on disk.

### Fixed

- **The window stops locking up when you open or switch conversations** ([#131](https://github.com/phuryn/grok-build-vscode/issues/131), [#133](https://github.com/phuryn/grok-build-vscode/issues/133)). Opening an existing conversation first leaves the untouched **New session** you were on, and leaving it rebuilt the entire history list by reading every conversation directory in the project, then started a second agent process purely to delete that one empty conversation. With 3000 conversations present the app stopped responding for most of a second on every open, and the cost grew with the store. The abandoned conversation is now announced on its own, and the delete reuses the process already attached to it — no directory walk at all, and no second process. Reported by @RudyParengal and @leriksen71LJR.

## 4.1.7 — 2026-09-05

**A new cloud machine offers to connect an agent straight away, and the composer's menus close each other.** Two visible papercuts, and two quieter fixes: the buttons of a sign-in started from Settings did nothing, and approving an Edit or a Rewind long after asking for it could discard work done in the meantime.

### Fixed

- **One menu at a time in the composer** ([#148](https://github.com/phuryn/grok-build-vscode/issues/148)). Opening Settings left the context-usage popover on screen underneath it, and the same held for every pair among the add, settings, context-usage and mode menus. Each now closes the others, and still closes on its own button. Reported by @HubKing.

- **A brand-new cloud machine shows "Connect an agent" without a refresh.** On the first look at a machine that had just been created, the panel offering the three agents was painted and then hidden again a moment later, leaving an empty page with the model picker locked until you reloaded. An account that is configured but signed out no longer counts as one that has answered the offer.

- **"Re-check connection" and "Cancel" do something in Settings.** Both buttons of an agent sign-in started from the settings page were dead, and said nothing when pressed. GitHub's Re-check happened to work, which made the difference impossible to spot.

- **Approving an Edit or a Rewind late no longer reverts newer work.** With the confirmation waiting on one device, you could start and finish another turn somewhere else; approving afterwards rewound that newer turn's files too. An approval is now refused if the conversation moved on while it waited.

## 4.1.6 — 2026-09-04

**Connect GitHub from anywhere, and clone by picking a repository.** Private repositories were out of reach on a cloud machine, because signing in needed a terminal that machine does not have. GitHub is now a connection with a home in Settings, and cloning starts from a list of your repositories instead of a URL you have to remember.

### Added

- **GitHub in Settings, beside the agents.** It says whether you are connected and as whom, connects, and signs out — which had no home at all before, so a machine handed on or a wrong account connected could not be undone from a browser. Connecting is two steps: choose how, then a code and a button that opens the sign-in page. A fine-grained token is offered as the advanced path, scoped to one repository rather than everything the account can reach.

- **Clone by choosing a repository.** One field: type to filter the repositories that account can see, or type any URL or `owner/repo`. Cloning is offered in Knowledge work too, not only Coding.

### Fixed

- **Claude Code now reaches Connected on Windows** ([#146](https://github.com/phuryn/grok-build-vscode/issues/146)). Its model-cache warm-up doubles as the credential check, and cleaning up a temporary directory afterwards could fail on Windows and take the whole check down with it — so a working account read as a broken one, on every attempt. Reported with a diagnosis that was essentially correct, by @zfzfg.

- **Code spans keep their asterisks** ([#143](https://github.com/phuryn/grok-build-vscode/issues/143)). `` `1*2` and `3*4` `` rendered as one italic run. Reported by @SimonEast.

- **More room to write** ([#144](https://github.com/phuryn/grok-build-vscode/issues/144)). The composer grows to ten lines instead of five — six on a phone, where the keyboard already owns half the screen — and a question's "Other" answer takes more than one line. Reported by @SimonEast.

- **A running search says what it is looking for** ([#145](https://github.com/phuryn/grok-build-vscode/issues/145)) rather than a bare "Searching". Reported by @padixa.

## 4.1.5 — 2026-09-03

**Deleting a conversation now deletes it.** The one you are looking at used to disappear and come straight back as an identical empty row, so it looked as though nothing had happened. Along with it: the small print in a message footer is readable on a phone, and the Delete button's label is white instead of near-black on red.

### Fixed

- **Deleting the conversation you have open removes it and moves you to the next one.** It used to be replaced immediately by a fresh empty conversation, which looked identical to the one just deleted — and because the new one sorted to the top, the list appeared to jump under your selection. You now land on the neighbouring row, and a new conversation is created only when the project has none left. If you had typed a follow-up while the agent was working, deleting no longer leaves the conversation behind as a row that returns.

- **Two identical “New session” rows stop appearing.** Creating a blank conversation now reuses an unused empty one in that project instead of adding a second, which is where the duplicates came from.

- **A machine that keeps losing its connection settles down instead of hammering.** Reconnect delay was reset the moment a socket opened, so a host that connected and immediately dropped retried once a second indefinitely. It now waits for a connection that lasted. Most visible on cloud machines, which lose their connection every time they suspend.

- **Two browser tabs can no longer end up in one conversation.** Deleting from one tab could move it onto the conversation another tab was already using, and returning from a disconnect could do the same — in both cases the next message went into somebody else's tab. Each tab now gets a conversation of its own.

- **A conversation that will not open says so in plain words** rather than repeating the agent's wording and an internal identifier.

### Readability

- **The Delete button's label is white.** It was near-black on red — about 2.3:1 against the darker reds light themes use, under the 4.5:1 needed to read comfortably.

- **The timestamp and icons under a message are legible on a phone.** They rested at 40% of an already-muted colour, which compounds to roughly 1.7:1; on touch there is no hover, so that faint state was the permanent one. The row is still quiet, just no longer twice-quietened. The copy icon also stopped reading darker than the time beside it.

## 4.1.4 — 2026-09-03

**A machine that could not settle, and an error message that blamed you for it.** One fix stops a host retrying a failed connection every second for ever; the other stops a conversation that simply would not open from reading like a fault in your installation.

### Fixed

- **A host that keeps losing its connection now backs off instead of hammering.** The retry delay was reset the moment a socket opened, which sounds right and is not: it meant the delay could only grow while connections FAILED, and never against one that connected and immediately dropped — which is the situation it exists for. A machine in that state retried once a second indefinitely. It now waits for a connection that actually lasted before treating the way as clear, so a flapping machine settles down while a healthy one still reconnects immediately. Most visible on cloud machines, which suspend when idle and lose their connection every time they do.

- **A conversation that will not open says so in plain words.** It used to answer with the agent's own wording and an internal identifier — “Failed to start Claude: Resource not found: 85730a78-9918-43d7-a6c6-91a058348d89” — for something that is often entirely ordinary: a conversation whose first message never finished recording. The message now names what may have happened and what to do about it, and deliberately claims nothing more, because that same signal is also raised when the agent simply did not finish starting.

## 4.1.3 — 2026-09-03

**Two ways a conversation could get stuck, both of them on the way out.** Deleting one you had just started could kill it instead, and on a cloud machine the app could insist somebody else was looking at it — on a machine nobody is ever sitting at.

### Fixed

- **Deleting a conversation you have not used yet no longer breaks it.** On Codex and Claude, starting a session and deleting it while open answered “Internal error” — and left that conversation permanently unable to send, so the failed delete was how it died. Both providers write a conversation down only once a turn has actually run, so there was nothing there to delete and the refusal was right; the damage was the host abandoning its own cleanup after hearing it. The row now goes either way, and “there was nothing there” is no longer reported to you as a failure of your system. Grok never showed this, because it removes a folder and a missing folder is harmless — that difference is what named the cause.

- **A conversation on a cloud machine is no longer “open in another tab or the VS Code view”.** There is no tab and no editor on a cloud machine, but the host still kept a pointer at whatever it had opened last and counted that pointer as a person. Once you moved elsewhere the conversation stayed locked to it for good, naming two surfaces that do not exist there. The giveaway was the missing button to take it back: that appears whenever a real second device holds a conversation, and there was no second device. A second phone or browser tab still protects a conversation, exactly as before.

## 4.1.2 — 2026-09-02

**Things that quietly did nothing now do something, or say why.** A click on a sleeping cloud machine, a Clone that vanished, a Hide that was never going to work, a project telling you to update software that was already current — four different silences, one release.

### Fixed

- **A click wakes a sleeping cloud machine.** Two things woke one: attaching a browser, and the connection dropping while you were marked present. Presence lapses while you READ — reading is not interacting — so if you came back to the page and clicked, nothing was going to wake anything, and the click bounced into silence. Refreshing cured it only because attaching is a wake trigger and clicking was not. A send that finds no machine now wakes it: the send is the strongest evidence there is that somebody wants it.

- **A control action that cannot be delivered says so.** Clone, Hide, rename, delete, new session and the rest were posted and, if the connection was between sockets, discarded without a word — no progress, no error, nothing. They now either reach your machine or tell you they did not, once, with nothing changed. They are deliberately not queued for later: a clone that lands minutes afterwards moves the tab of somebody who has since gone elsewhere.

- **A project's conversations stop accusing your installation of being out of date.** One project could show “Sessions need a newer Grok Build” on a host running the newest release; reloading did not help and opening the project cured it. The message was never a version check — it was an eight-second silence being turned into a claim about your software. Underneath were two real faults: on a page with a remembered conversation the request never left the browser at all, and a preview whose entries included a worktree was thrown away whole on the way back. Both are fixed, the request always gets an answer, and silence now reads as “couldn't load these” with a Retry.

- **“Hide project” is no longer offered where it cannot work.** On a phone or a cloud machine the menu item drew, posted, and was refused by the host in silence. It was gated on the capability for ADDING a project, which stopped meaning what it said once creating and cloning became things a browser could do. It now asks for the capability it actually needs, and confirms before it acts — the editor's rail always did, the chat rail did not.

- **Host names in error messages.** Four places said “open VS Code on that machine” for a host that may be Cursor, Antigravity, Grok Build Desktop, or a cloud machine with no editor anywhere near it.

## 4.1.1 — 2026-09-02

**A clone that lands where you are standing, and one icon scale you can read.** Cloning a private repository from a phone worked and then left the tab looking at the project it started from — the files were there, just not on the screen that had asked for them. And the icons on that screen came in several sizes depending on which panel they happened to belong to. Both are settled here, along with the rail's own small dishonesties.

### Fixed

- **A clone now enters the project for the tab that asked.** Cloning onto a cloud machine from a phone cloned the repository and put it in the rail, and then the file explorer was empty and New Session did nothing — two symptoms with one cause: a browser tab carries its own selected repository, and the clone only ever told the host. Creating a project had the identical defect and no report against it, because nobody had made one from a browser yet. A network change mid-clone no longer turns a successful clone into a reported failure, and a brand-new user's very first clone — the case with no project open at all — is no longer skipped by the guard meant to protect it.

- **The context donut did nothing in knowledge work,** which is the default mode. Hiding the technical breakdown there also skipped the two lines that open the popover, so clicking the number opened nothing at all: no usage, no Compact. The breakdown stays hidden in that mode on purpose — somebody writing a document is not asking what the tool definitions cost — and the popover opens.

- **Switching project no longer reports your message as failed.** Leaving a conversation on purpose — switching repository, starting a new session, opening a row in another project — cleared the same remembered identity that a genuine loss clears, so the app announced "1 queued action was not sent" for something you had just chosen to do. The text still returns to the composer; the sentence now says where it went instead of announcing a failure.

### Icons and spacing

- **Two scales, split by panel, instead of one scale and an outlier.** The file explorer's controls were 20px while the rail's were 12–13px on the same screen, which is what made the rail read as a lesser control. Chat chrome stays at 20; the rail, the row above the messages and the file panel meet at 16, all in the same 28px box, so nothing reflows. VS Code's sidebar rail is deliberately its own denser tier — a 24px box with a 14px glyph — because nothing sits beside it to disagree with. On touch every one of them is a 20px glyph in a 36px target.

- **The row above the messages was missed twice.** Three surfaces build that header with three different sets of ids, so scoping the first fix to one of them left the desktop app and the browser at 20px glyphs with a 2px gap. All three are sized now, per surface, with no JavaScript deciding it.

- **Two controls leave the row on touch rather than shrink:** the per-session pin, which the row's ⋯ menu already carries, and the "+" beside PROJECTS, where the full-width Add project under the list is the better target by every measure.

### The rail

- **"Add project" is visible without hovering it.** VS Code's default theme paints secondary buttons fully transparent and keeps them readable with a border this control does not draw, so the button existed only under the pointer.

- **Rail rows stopped blinking while the rail loads.** One boot rebuilds the rail a dozen times or more as each project's rows arrive, and the row under a stationary cursor lost its hover — fill and buttons both — for a frame on every one of them.

- **One action, one icon.** The rail's new-session button wore a "+" while the New button above the messages wore the square-pen; "+" now means only "add a project". That button also sits under the project list at full width, which is where it earns its keep when the list is short or empty.

- **Small things found on a phone.** "Signed in to GitHub. Clone again." became "Try to clone again" — you only ever see that sentence after a clone has failed. The Cloning button carries the same blinking dots every other progress indicator here uses. And slash-command rows were set in the editor's monospace font while the @-mention rows beside them used the UI font; a menu item is being read, not edited, so the two popovers now agree.

## 4.1.0 — 2026-09-01

**The browser stops being the lesser half.** Rewinding a message, connecting Claude Code, signing in to GitHub and cloning a private repository were all things you had to walk to a desk to do — which on a cloud machine means walking to a computer that does not exist. All four now work from a phone. And a conversation no longer belongs to whichever tab opened it first: the tab you are holding wins.

### From a browser

- **Rewind and Edit, from whichever screen you are driving.** They were gated to the desk on the assumption that a remote could not be trusted with them — but there is no desk on a cloud machine, so the feature was simply missing there. An unsent message now belongs to its conversation and comes back to the surface that asked for it: edit from a phone and the text arrives on the phone, not in a draft at a laptop nobody is sitting at. If you switch conversations while the rewind is still running, the message parks on the conversation it was written for and comes back the next time that conversation loads. Nothing is lost.

- **Claude Code connects from a browser.** It never could, because Claude's CLI does not print a device code and poll — it prints a link and waits for you to paste the result back. That is a different shape from Grok and Codex, and probing the wrong command is what kept it desk-only. The card now reads in the order you act: what you are about to do, the link that does it, then the field for what it gives back.

- **Sign in to GitHub, and clone a private repository.** A cloud machine could only ever clone public repositories, which is most of the promise missing for most people's code. The old fix button opened a terminal on the host — on a hosted machine that is a screen with nobody at it. Signing in now happens where you are: a link and a short code, the same shape as connecting an agent. We never handle the token; `gh` stores its own credential, and git is wired to use it before the flow reports success, because a sign-in that leaves cloning broken is worse than no sign-in at all.

- **When something genuinely cannot happen in a browser, it says so.** Installing the GitHub CLI needs elevation, so it stays a desk action — and rather than silently opening an invisible terminal, it tells you where to do it. On a cloud machine the message says the truth instead: `gh` ships with the image, so its absence is a broken machine, not a missing step.

### One conversation, several tabs

- **The tab you are holding wins.** A conversation used to belong to the tab that opened it for as long as that tab's connection lasted, and nothing ever expired — so a forgotten tab on a laptop could make a conversation unreachable from your phone, with a refusal that named "another tab" without being able to say which. Now an explicit ask takes it: tapping a session in the rail, picking one from history, or choosing Continue here. No timer, no idle threshold, nothing to configure.

- **A tab that loses a conversation is told what happened, once.** It keeps its transcript, its controls freeze, and one button takes the conversation back. Reconnecting after a network change does not count as asking, so a phone waking from your pocket cannot silently steal a conversation back from the screen in your hand.

### Fixed

- **Re-focusing a live conversation showed the wrong agent.** Joining from a phone a conversation the desk already held left the model picker and the chrome describing whatever was there before — and on a session whose models had not arrived yet, the same path threw and wiped the transcript to an error.

- **A machine that is waking now says so.** Opening a page for a sleeping cloud machine showed nothing at all while it came up, which reads as a broken link rather than a machine getting out of bed.

- **Knowledge work says where cloning went.** Clone from GitHub is a coding affordance and is absent in knowledge-work mode, where an absent thing explains nothing. The menu now says it is one setting away, and selecting the hint opens that setting.

- **A rewind while another rewind was still parked no longer replaces it.** Narrow to trigger, and fixed anyway: the outcome was a message you wrote disappearing from the transcript and the composer at once.

- **Cloud machines with no SVG decoder no longer die on a missing icon.** New machines carry the fix; existing ones are upgraded in place.

## 4.0.0 — 2026-08-31

**Cloud machines.** A hosted environment you reach from a browser, with Grok Build and the agents already on it — no laptop to leave running, nothing to install. This release is the one that makes connecting an agent there work end to end, because a cloud machine has no desk: there is no second screen to answer a dialog, no terminal to read, and no one sitting at it. Every fix below came out of using one for real.

### Connecting an agent

- **One dialog, not two implementations.** The sign-in used to report into the transcript's welcome card, which refuses to draw over a conversation — so on a machine with any history the code, the progress and the failure were invisible, and Settings had grown a second copy of the whole flow to work around it. There is now one renderer, in a dialog, and both places open it. Closing it puts you back exactly where you were.

- **A sign-in finishes the job.** Connecting an account proved the credential and then stopped: the model picker stayed empty and the card still offered to connect the agent you had just connected, until you reloaded the page. Signing in now does what the Providers "Check again" button has always done — start the conversation that was waiting for an agent, fill the picker, and put the card away.

- **The agents are named as products.** Grok Build by SpaceXAI, Codex by OpenAI, Claude Code by Anthropic — in Settings, in the sign-in dialog, and on the buttons, with each vendor's mark beside it. The heading used to say "Connect Grok" while the button under it said "Connect Grok Build", because there were two lists of names.

- **Step one of the Codex sign-in is a link again**, and the security warning OpenAI is about to show you is named in bold before you meet it. Signing out puts the next sign-in back at step one, instead of dropping you at the code with the setting still off.

- **Disconnecting says it is disconnecting.** A sign-out from a browser crosses the network, wakes a machine that may have gone to sleep, and runs the vendor's own CLI — ten to fifteen seconds during which the button said "Sign out" and nothing happened, so people clicked it again. It now reads "Disconnecting…" and refuses the second click.

### Cloud machines

- **The projects rail is there from the first frame.** It used to wait for the machine to answer before drawing, which on a machine that was asleep meant the pre-rail layout — no rail, no file explorer — was the whole screen until it woke. Measured at four seconds of waiting; now a third of a second. A linked laptop still waits, because its Grok Build may be older than the answer.

- **A machine that is asleep is not a machine that is broken.** Sleeping is what a cloud machine does when you stop typing, and it wakes on your next message — so the page no longer announces it as a fault while you are reading. If a message is waiting to send, it says so, calmly, and sends it when the machine comes back.

- **The empty conversation calls itself AFK Pilot Cloud** there, rather than naming an extension nobody installed.

### Fixed

- **"Could not restore this tab's previous conversation."** An empty conversation was remembered as worth restoring whenever anything at all had been drawn in the transcript — including the notice saying an account had signed out. The machine then cleared that empty conversation away, so the next refresh asked for something that no longer existed, drew the error, and armed itself to do it again. Refreshing made it worse; only "New session" escaped. A conversation now counts as empty when it has no turns in it, and a refused restore forgets what it was refused.

- **"Sessions need a newer Grok Build"** was not a version check at all — it was an eight-second timeout, latched for as long as the page stayed open. A machine that was waking, or busy signing an account out, got labelled as an old install and never asked again. Reconnecting now asks again.

- **Signing out cleans up after itself.** Each sign-out replaced its conversations and left the empty ones behind, so a few connect/disconnect cycles put untitled sessions in the rail that nobody could account for.

- **The slash menu starts where your text starts.** In a browser it was drawn against the outside edge of the composer rather than the centred text inside it, so it hung further to the left the wider the window — which made it look like it depended on zoom.

- **The code and the buttons in the sign-in dialog are centred** by construction rather than by arithmetic that happened to work at one font size.

## 3.19.8 — 2026-08-31

Almost everything here is about **cloud machines** — the hosted environment you reach from a browser — because that is where a week of real use found the gaps. At a desk, the one change you will notice is the model picker.

### Fixed — connecting an agent from a browser

- **A sign-in that did not survive a refresh.** Connect Grok, connect Codex, reload the page, and both accounts offered Connect again. Two things were wrong and both had to go: the sign-in verified the credential but never recorded the account as connected — only the Providers refresh and the Check button ever did that — and the refresh itself was withheld from remotes, which is right for a laptop that has a desk behind it and wrong for a cloud machine, where the browser is the only surface there is. Signing in now records what it proved, and a cloud machine can re-observe its own accounts.

- **A machine that went to sleep in the middle of a sign-in.** Start a connection on a phone, switch to the vendor's page to approve it, and nothing on the machine is talking any more — so it was allowed to pause, which killed the connection the CLI was waiting on. Codex approvals that "worked" produced no credential. A sign-in now counts as work for as long as it runs, including while the credential is being checked afterwards.

- **"Codex approved the sign-in, but no usable credential landed."** It had landed. The check that looks for it opens a throwaway session, reads the models, and deletes it — and Codex cannot delete a session that never wrote anything, so a working sign-in was declared a failure one step after it succeeded. Cleaning up can no longer fail the check that comes before it.

- **Connecting Codex is now two numbered steps, and the security warning is not a surprise.** Codex needs one setting turned on in your OpenAI account before any code is accepted, and OpenAI's page then warns — correctly — that device codes are used in phishing and to continue only if a CLI started the sign-in. Step 1 gets you to the setting, with the link and the exact place it hides. Step 2 shows the code beside a note saying that warning is coming, that this machine's Codex CLI is what started this, and never to use a code you did not start yourself.

- **Connecting from Settings looked like a button that did nothing.** The sign-in reported into the transcript's welcome card, which refuses to draw over a conversation — so on a machine with any history, the code, the progress and the failure were all invisible. Settings → Providers now shows the whole flow itself: the code, a Copy button, the sign-in link, and Cancel. Tapping Connect again while one is running repeats the current code to the tab you are holding instead of answering with silence.

- **Success is announced only when it is true.** The CLI exiting cleanly means the vendor approved; it does not mean this machine can use the account. "Connected" now waits for the credential to answer, and when it does not, the message says which of the two failed — a sign-in that never landed, or a sign-in that landed and needs another moment.

### Fixed — cloud machines

- **A machine being built is no longer reported as broken.** A brand-new environment can take up to twenty-five minutes to install from scratch, and the page called it a failure after ninety seconds — advising a reset for a machine that was working perfectly. It now explains at ninety seconds, blames only after twenty-five minutes, and shows progress in the calm blue of a notice rather than the red of an error. Reopening the page for a machine that has worked for days no longer mistakes it for a first boot.

- **Claude Code says so up front.** It cannot be connected on a cloud machine yet — its sign-in needs a terminal — so instead of a Connect button that always ends in a wall, the row and the start screen say we are working on adding it. Grok is marked as the recommended agent there, and a fresh machine offers all three rather than whichever one happened to be asked for.

- **Anonymous usage stats and Thumbs feedback can be changed.** Both were read-only on any remote. A cloud machine has no desk to change them from, so read-only meant never.

- **Settings stopped talking about "the desk"** on a machine that does not have one, and the tips stopped suggesting things a browser cannot do — dropping a file onto the composer works in the app's own window, not in a browser. The tip that suggests connecting a second agent now appears on remotes at all, which is where it matters most: on a cloud machine that is the only way to do it.

### Fixed

- **A newly connected agent appears in the model picker straight away.** Connect Codex from a conversation that already has messages in it and it was missing from the picker until you reloaded — the catalogue was refreshed only for conversations that had not started yet. A first-time agent is purely additive, so it now reaches the picker you are actually looking at.

- **"Update Grok Build to preview"** read as an instruction to install a version called "preview". The rail now says the sessions it cannot list need a newer Grok Build, and when the chat reports that a project folder is no longer open, it adds that the machine is running an older build — the two halves of the same fact, previously on opposite sides of the screen.

- **A sign-out that could not run now logs why.** The message said only that it "could not be observed"; the log now carries the path and the error, which is what the diagnosis actually needs.

## 3.19.7 — 2026-08-30

### Fixed

- **Less of the freeze when you have a lot of conversations.** Reported as a hard lock with a white title bar (#133, #131) and as session switching going wrong (#138). We reproduced it here rather than guessing: with 3000 conversations on disk the app's main thread — the one that paints the window — stopped responding for about a second at a time. The cause was not the agent being slow. A test that stalled the agent by three seconds left the window perfectly responsive; that is a spinner, not a freeze. It was us, walking your entire conversation folder to sort it by date, **up to four times for every click**, on the thread that draws the app — and nothing on screen changed as a result of any of those walks. Opening a conversation no longer rebuilds the list at all, because the set of conversations does not change when you open one, and the periodic tidy-up of abandoned empty conversations no longer runs on every click, because it ignores anything under 30 minutes old and so could never have found something a run half an hour earlier had missed. Measured on one machine at 3000 conversations, before and after, back to back: catalog walks over three conversation opens **from 11 down to 4**, total time the window spent unresponsive **roughly halved** (4.8s to 2.3s), and the worst single stall from about 1.1s to 0.8s. **This is an improvement, not a cure** — a stall you can still notice remains, one walk per open is still there, and the change that removes it is written down and waiting. If you have a large history, this release should feel better; please say so on #133 if it does not.

- **Dark High Contrast made the effort dots and the check mark invisible.** They were painted in VS Code's button colour, which that theme defines as pure black, so they vanished into the popover behind them (#139, thanks @HubKing). They now use the link colour, which every theme guarantees is readable as text. A test now enforces the rule across the whole UI, and it immediately found a third place with the same bug that nobody had reported: the settings toggle switch, which could have rendered "on" identically to "off".

- **One-word commands run in your shell too.** 3.19.6 unwrapped the agent's `bash -lc` wrapper only when the command inside was quoted — and the tool that builds those wrappers leaves anything simple unquoted. So `ls`, `pwd`, `make` and `pytest` kept the old path and stayed on macOS's bash 3.2, which is most of what anyone actually types (#140, thanks @russwyte). A bare command built only from characters no shell treats specially is now unwrapped too; anything with whitespace, a variable, a glob, a tilde, a pipe or a redirect still keeps the wrapper, because those are where the two readings could differ.

- **"Connect Codex" opened a terminal that could not start.** Installing Codex with npm leaves two files side by side: one for Git Bash and one for Windows. We were finding the Git Bash one first, and Windows cannot execute it at all — so the sign-in terminal failed to launch with nothing to click, and the same unusable path was handed to the agent process. We now look for the Windows one first, which is what the Grok CLI lookup has always done.

- **Connectors stop asking you to sign in again out of nowhere.** A connector whose stored credential has gone missing cannot refresh it, so the proxy starts a fresh sign-in and opens a browser — unprompted, on every new conversation, for ever, because nothing recorded that it failed. One connector in that state reads as the app demanding sign-ins at random. Those connectors are now left out until you reconnect them: the row says so and offers a Connect button, and no browser opens unless you press it. This is deliberately not about expiry — credentials expire every few hours by design and are renewed silently; only a credential that is actually gone counts.

### Fixed — cloud environments

- **Providers can be connected and disconnected from the page that lists them.** Settings → Providers was read-only for a remote, which was true when it was written and stopped being true when headless sign-in shipped — leaving the onboarding card as the only way to connect an agent from a phone or a cloud machine. Signing **out** now works too, but only on a cloud environment, where the remote is the machine's only surface: a credential you can grant and never revoke is the worse answer there. At a desk it stays local, because signing out revokes a credential every window on that machine shares.

- **The Codex sign-in card's own button did nothing.** The card that explains the one account setting Codex needs was shown unconditionally, so pressing "I've turned it on — connect" re-drew the same card. It could never be got past. The advice is still shown first — it saves a wait for a failure almost every account hits — but it is advice, not a gate, and the second attempt now runs for real. The step naming the setting also says **at the very bottom**, because that is where it is on the page.

- **A new machine no longer says it is broken while it is still starting.** Opening a cloud environment straight after creating or resetting it announced that it was not responding — a message written for a machine that went away, shown to one that had not arrived yet, which is the first thing a new user sees. Starting up and having gone offline are now separate states with separate words, and a first boot that genuinely never finishes still says so after 90 seconds rather than reassuring you for ever.

- **A provider that cannot be signed in from a cloud machine no longer tells you to go and do it at your computer.** There is no computer to walk to. It now says what does work there.

## 3.19.6 — 2026-08-30

### Fixed

- **Agent commands really do run in your own shell now.** 3.19.5 switched the shell on macOS and Linux and that was not enough: Grok sends every command already wrapped as `/bin/bash -lc …`, so running it under zsh just meant zsh handed it straight back to bash — the same bash 3.2 from 2007, sourcing the same profile, printing the same sdkman error. Verified against the real CLI: **every** command it issues arrives inside that wrapper. The wrapper is now unwrapped and the command is given to your shell as an explicit argument, so it cannot bounce back into bash — when that shell can stand in for bash (zsh, bash). On `/bin/sh`, dash or ksh the wrapper is deliberately left alone, because Grok wrote the script for bash and a smaller shell would fail on syntax it is entitled to use. A command the model itself wrote as `bash -lc …` is left alone. Found, diagnosed and fixed by **@russwyte** in #141 — including the part 3.19.5 missed. A `$SHELL` we cannot drive (fish, nushell) or that is not a runnable file still falls back to `/bin/sh`. **If a project's `.env` sets `SHELL`,** the agent reads that while your commands still run under the shell VS Code itself was started with — so bash-only syntax could now fail where it previously worked. Rare, and on the list to fix. **One behaviour change worth knowing:** that wrapper was also making every command run through a *login* shell, so your profile was being sourced. It no longer is. If a tool is on a `PATH` that only `~/.zprofile` or `~/.bash_profile` sets, the agent may stop finding it — tell us if that happens to you, it is the kind of trade-off worth revisiting with real cases.

## 3.19.5 — 2026-08-30

### Fixed

- **Agent commands run in your own shell on macOS and Linux.** Every command the agent ran went through `/bin/sh`, which on macOS is bash 3.2 from 2007 — not the shell you actually use. Anything that branches on which shell is running took the wrong branch: sdkman printed a `bad substitution` error at the top of every command's output, because seeing bash 3.2 sends it down a path that needs bash 4. Commands now run under the shell `$SHELL` names, when it is one the agent can drive (sh, bash, zsh, ksh, dash, ash), and fall back to `/bin/sh` otherwise. That also lines the two halves up: the agent decides which dialect to write from `$SHELL`, so running the shell `$SHELL` names means the shell it describes and the shell it gets are the same one. **This changes which shell runs your command, not what your profile sets up:** as before, commands are not run through a login shell, so `~/.zshrc` and `~/.bash_profile` are still not read and a tool that only exists on a `PATH` set there is still not found. Setting **Terminal shell** to `cmd` forces `/bin/sh` exactly as before, and Windows is unchanged. Thanks to @russwyte (#140), whose report named the cause precisely.

- **A slow conversation open now says where the time went.** The `session open:` line in the log listed phases that could add up to a small fraction of the time the open really took, with nothing admitting the gap — one report showed 5.2 seconds against 379ms of named work, and every phase on it looked fast. The line now accounts for its whole total: whatever the named phases do not claim is printed as `other`, and the clock starts when you click rather than partway through, so finding the conversation and reading its stored details are on the line too. That last part is not small — on a machine with a lot of history it was the largest single piece of the open, and it was invisible. Starting a new conversation is now timed too — in one reporter's log that step took between 2.2 and 4.8 seconds every single time, and nothing on the line said so. Chasing #131, #133 and #138; if you have been hit by one of those, a fresh log now says considerably more.

## 3.19.4 — 2026-08-28

### Added

- **The file panel can be told to look again.** It read each folder once and kept that listing for as long as the project stayed open, so anything changing files behind its back — the agent writing them, a build, a branch switch, another editor — left it quietly wrong with no way to ask for a fresh look. There is now a **Refresh** control in the panel header, **Refresh this folder** on a folder's right-click menu, and the same button inside an empty folder, which is where it is easiest to conclude the panel is simply broken. Refreshing keeps your place: folders you had open stay open, and your filter text, scroll position and open file tabs all survive. Thanks to @leriksen71LJR (#134).

### Fixed

- **A folder too big to list in full appeared to be empty.** Past the listing cap, the "Folder truncated" note replaced the very entries it was meant to sit under, so a large folder showed the warning and none of its files. The note now sits below them.

## 3.19.3 — 2026-08-28

### Fixed

- **The desktop app writes its log again.** 3.19.2 added a log file so anyone chasing a problem would have something to send, and the code that started it could not run — the app threw on every launch before writing a line, so the release whose whole purpose was to produce logs produced none. It writes from the first line now, and rotation measures what it actually wrote rather than guessing at startup, so a long session no longer grows one file without end. Still under **Settings → Advanced → Show logs**.
- **A long turn survives you putting your phone down.** On a cloud environment the machine is suspended when nothing has touched it for about a minute, and suspended means frozen — so a turn that spent four minutes running tests or an install was stopped in the middle of the work you had walked away from. That is the one thing remote control exists to prevent. The machine now says it is still working while the agent is working and for as long as any command it started is still running, however long that takes; if it stops to ask you something and you do not come back, it goes to sleep after twenty minutes and wakes when you open the page, with the question still there. **Nothing changes on your own computer**, where the wake lock already covered this.

### Changed

- **A new install no longer files your work under the name of the tool.** New projects went into `~/Grok Build`, and on the desktop app that folder was also your first project — the product's name on a folder that is yours. New installs now get an **AFK Pilot** folder holding a first project called **My First Project**, so the container and the project are no longer the same thing. If you already have a `~/Grok Build` folder it keeps being used and nothing moves; that decision is made once and remembered, so an upgrade never scatters your projects across two roots. In a cloud environment the welcome screen now reads **AFK Pilot (Cloud)**, which is the product you are actually in.

## 3.19.2 — 2026-08-27

### Fixed

- **You can get the logs off the desktop app.** *Settings → Advanced → Show logs* did nothing: it was wired to an empty function, DevTools is disabled in packaged builds, and the log went to stdout — which is discarded when the app starts from an icon rather than a terminal. Anyone asked for a log went looking and correctly found none. The app now writes a log file under its own data folder, keeps one previous copy, and **Show logs** opens the folder with it selected. Lines are written as they happen, so the ones just before a freeze survive. Reported while chasing #131 and #133 by @RudyParengal, who was right that the button did nothing.
- **A proposed-change diff you closed stays closed.** Returning to a conversation reopened the `Grok proposed:` tab and pushed the files you were working in off the screen. Auto-open now happens once when the change is proposed, not every time the conversation is redrawn — a new edit still opens, and **open diff** reopens it whenever you want. Thanks to @tarekmaalouf (#132) for pinning down exactly what was happening.

## 3.19.1 — 2026-08-27

### Fixed

- **Cloud environments can start.** The Linux build published in 3.19.0 could install itself on a hosted machine and then never come up: a packaged build refuses to take its relay or its device token from the environment, which is right for an app on your desk and impossible for a machine with no keyboard. That one build is now marked as a cloud build at package time and accepts an identity only when the machine also declares itself a cloud environment. **Nothing changes for the Mac and Windows apps** — they still refuse the environment exactly as before, and the Linux AppImage remains a cloud-only artifact rather than a desktop download.

## 3.19.0 — 2026-08-27

### Added

- **Connect an agent from your phone.** The remote empty state used to say sign-in could only happen at your computer, and stop there — true of how it worked, and a dead end at the moment you most wanted a next step. Pressing **Connect** from a phone or browser now runs the agent CLI's headless sign-in and shows you the link and the short code it prints; you confirm it in your own browser and the page finishes on its own. The credential still lands on the computer running the extension, the same as before — nothing is kept in the browser and the relay never sees it. **Nothing changes at your computer**, where Connect still opens a terminal, because there the CLI opens your browser for you. Grok works this way today; Codex needs both a recent CLI and "Allow device code login" enabled on the account; **Claude has to be connected at your computer**, because its sign-in is a terminal interface that prints nothing when it is not attached to one. The app finds this out by asking the CLI rather than by checking a version, so an agent that gains the ability starts working without an update here. Signing *out* stays at your computer. See [Signing agents in](https://github.com/phuryn/grok-build-vscode/blob/main/docs/provider-login.md).

## 3.18.0 — 2026-08-26

### Added

- **Add project can make one, not just find one.** It used to be a single control that opened your operating system's folder picker — right for a folder that already exists, and wrong for everything else. There are three ways in now. **New project** takes a name and creates `~/Grok Build/<name>`: one folder, no `git init`, and nothing to choose in a file dialog. **Import a folder** is the picker, unchanged. **Clone from GitHub** takes a repository URL and checks it out beside the others; it appears in Coding mode, because that is where it belongs. A host that offers only one of the three shows no menu at all.
- **Naming a project and cloning one work from your phone.** They send a name or a URL and let the computer running the extension decide where it goes, which is why they can travel when the folder picker never could — a native dialog is not something a browser can show or answer. Importing stays at the desk for that reason.
- **Cloning uses the Git credentials you already have.** No token to paste, nothing stored, and public repositories need nothing at all — on most machines the GitHub CLI is never needed at all. When a private repository does fail, the form says so and offers the next step rather than printing what Git said. **Sign in to GitHub** runs `gh auth login` *and* `gh auth setup-git`, because login alone asks whether to configure Git and lets you say no — which would leave the clone failing exactly as before. If the CLI is not installed, the button offers to install it and names the exact command first; if there is no package manager to install it with either — a Mac without Homebrew, Windows without winget — it points at cli.github.com rather than offering a button that would run a command which is also missing.
- **A tip on the empty screen.** Once an agent is connected the welcome screen had nothing to say; it now carries one quiet line naming something you have not set up yet — another agent, a routine, connectors, read aloud, `@` file mentions, a worktree. Each links to the exact place it names. You are never shown advice about something you have already done, no tip appears twice in a day, and **✕** means *not today* rather than never. When it all applies to you, the line is simply gone. See [Tips on the empty screen](https://github.com/phuryn/grok-build-vscode/blob/main/docs/empty-state-tips.md).

### Fixed

- **The Settings link on a tip opens the right page.** Every tip that points at Settings now lands on its own category rather than the top of the page.

### Documentation

- [Projects](https://github.com/phuryn/grok-build-vscode/blob/main/docs/projects.md) — the three ways to add one, where new folders go, name rules, and what happens when a clone needs credentials.
- [Signing agents in](https://github.com/phuryn/grok-build-vscode/blob/main/docs/provider-login.md) — how Grok, Codex and Claude authenticate, including the headless paths for a machine you only ever reach remotely.
- [Tips on the empty screen](https://github.com/phuryn/grok-build-vscode/blob/main/docs/empty-state-tips.md) — what can be suggested, the rules it follows, and where the state lives.

## 3.17.2 — 2026-08-25

### Fixed

- **The routine model picker lists each agent once.** It was showing every provider twice — three headings holding a single "use this agent's default" row, then three more holding the real models. The default row is now offered only where it means something: when an agent has no other model to show yet, or when a routine is already set to it. New routines start on a real model, the way the composer does.

## 3.17.1 — 2026-08-25

### Fixed

- **Routines now load in the VS Code Settings tab.** Opening Settings as a tab (rather than through the chat panel) left the Routines page saying "Loading routines…" and never finishing. The tab listens for its own updates and had never been told about routines, so the answer arrived and was dropped. The chat panel and the desktop app were unaffected.

## 3.17.0 — 2026-08-24

### Added

- **Routines.** A prompt, a project, a model, and a cadence — saved once and run on a schedule. Settings → Routines. Each firing opens its own session named after the routine (`[Routine] Morning brief`), so the answer is waiting in the rail rather than needing you to be there when it arrives. The last twenty runs are kept per routine, as a strip you can read at a glance: a run that worked opens its session, one that was skipped says which model was missing, one that failed says why. A daily cadence takes a time of day and holds it through daylight saving; anything shorter runs at most once every fifteen minutes. Routines run while any Grok window is open — this extension, or the desktop app — and nothing runs once they are all closed, which the page says rather than leaving you to discover. On a phone you can create, edit, pause and remove them for any project that phone can already reach.
- **Zapier connector.** Reaches whatever apps you have added to your own Zapier MCP server — Gmail, Calendar, Slack and thousands more. Sign in through the browser like the other connectors; there is nothing to paste. Build the server and pick its apps in Zapier first, since one with no apps added exposes no tools.

### Fixed

- **A connector that fails to start now says what went wrong.** The report took the last line of the failure, and for anything Node itself throws that line is the version banner — so a broken install surfaced as `Could not connect: Node.js v20.19.0`, which named nothing. It now reports the error.
- **Every connector's "get a token" link pointed at GitHub.** The address came from the connector; the words next to it were hardcoded, so any connector but GitHub sent you to the wrong place.
- **Settings no longer jumps back to the top while you are using it.** Anything that refreshed the page — connecting a connector, saving a change — scrolled it to the beginning and moved the row out from under you.

## 3.16.0 — 2026-08-24

### Added

- **The waiting indicator says how long it has been waiting.** *Grokking* now carries a running count from the moment it appears — `Grokking · 4m 12s`. A turn has no deadline you can see (the extension tolerates 30 minutes of CLI silence before giving up, deliberately, so a long healthy turn is never killed as if it were stuck), which meant "working" and "wedged" looked identical. The count says nothing about whether anything is wrong, only how long the wait has lasted.

### Fixed

- **A slow network no longer holds up every session start.** The silent CLI update that runs once after an extension upgrade could block the composer for up to three minutes, and a failure left it to be retried on the *next* window — so where `x.ai` is unreachable, every new window paid that stall again, indefinitely. It now gets 20 seconds and one attempt per extension version. The update is optional; if it can't finish quickly the session starts on the CLI you already have. Thanks to [@funkpopo](https://github.com/funkpopo), whose measurements from a network that can't reach `x.ai` found this ([#129](https://github.com/phuryn/grok-build-vscode/pull/129)).
- **A local connector that reports no health status is no longer shown as unavailable.** Servers declared in your Grok config files often report that they are enabled without a health field, and only an explicit `ready` earned the green dot — so a working server looked exactly like a broken one, on a row with nothing to click. Thanks to [@funkpopo](https://github.com/funkpopo) ([#128](https://github.com/phuryn/grok-build-vscode/pull/128)).
- **A connector that recovered stops showing as failed.** A server's error message was never cleared once reported, so a connector that failed once kept that error for the rest of the session and its row stayed red even after it came back. A later status report now supersedes it. Connector status is also honest on the phone now: the error text deliberately stays on your machine (it can quote a launch command), but the fact of a failure travels, so a broken server no longer reads as ready there.
- **The Windows desktop installer builds again.** The telemetry identity added in 3.15.0 was passed to the packager as a bare argument, and PowerShell split it in two — so the Windows leg of the release failed while macOS succeeded, and v3.15.0 shipped without a `.exe` until it was rebuilt.

## 3.15.0 — 2026-08-23

### Added

- **A file read is now a link to the file, and clicking it shows you the file.** A `Read` row reads `Read chat.js lines 8400-8459`, with the path and range themselves clickable and no excerpt underneath — the six lines it used to print were the ones you could already see, and they cost the row the space the path needed ([#122](https://github.com/phuryn/grok-build-vscode/issues/122)). In an editor the link opens the real file with those lines selected. In the desktop app it opens a preview showing the **whole file** with line numbers and the agent's lines marked in blue, scrolled to them — the surrounding context is the reason to click, and until now that surface showed only the excerpt. Both previews gained **Open in file panel**, beside Copy and Save As, for when a glance turns into reading.

### Fixed

- **Connectors stop asking you to sign in again when more than one window is open.** `mcp-remote` pins its sign-in port to the one recorded in its own registration, and on Windows it cannot see that another window already holds it. The extension answered that collision by retrying on a different port — which is `mcp-remote`'s signal to discard its registration and enrol afresh, so a browser tab opened, and because the credential store is shared, every other window was pushed into signing in too. One collision re-authorised the machine. The collision is now reported instead of worked around: it means the connector is already signed in and running, which is the good case.
- **Links to files under `~` open ([#125](https://github.com/phuryn/grok-build-vscode/issues/125)).** `~/Downloads/notes.md` was treated as a relative name and looked for inside the project, so clicking it said the file was missing. `~` is now expanded to your home directory. `~someone/…` is deliberately left alone — resolving another account's home needs more than a guess.
- **Reading a whole file no longer invents a line range.** A read with no offset or limit showed `lines 1-812`, which was not a range the agent chose but simply the length of the file. The row shows the path alone, and the link opens the file with nothing selected.
- **Expanded tool details appear while the agent is still working.** With *Expand tool details* on, a group settled its expansion only once the batch had finished, so reads and searches stayed collapsed until the end — commands too. They open as the rows arrive now.
- **The desktop app was reporting no usage data at all.** Packaging rewrote the app's name, so its identity check could never match and telemetry disabled itself silently — which is correct behaviour for a fork and wrong for our own app. Every figure we had was therefore "of editor users" without saying so.
- **Usage data stopped discarding editors it did not recognise.** The host name was checked against a fixed list of seven products, so anything else — Antigravity IDE, code-server, Kiro, Devin, Windsurf — was dropped on the floor rather than recorded. It is now validated for shape, the same way the model name always has been.

### Changed

- **The anonymous usage event records four more things**, all documented in [docs/privacy.md](docs/privacy.md): which CLI the session runs on, how many connectors are set up on the machine, whether the session started in a git worktree, and whether this install has been seen before. Values only, never content — the CLI is one of three names, and the connector figure is a count, never the list.
- **`install.sh` and `release.sh` do what their PowerShell counterparts do.** The shell versions were about half the size, and the gaps were not cosmetic: `install.sh` could not build against a staging relay at all, `release.sh` skipped the screens gate, the wait for CI, the Open VSX publish and the local install, and was committed without its execute bit — so the command its own usage text documents could never have run. `install.sh --all` also found no editors on macOS, exited non-zero, and looked successful.

## 3.14.1 — 2026-08-22

### Fixed

- **Connectors stop asking you to sign in again.** `mcp-remote` stores its authorisation tokens in a folder named after its own version, and the extension was letting npm resolve whichever version was newest at the moment a session started — so every upstream release silently emptied your credentials and opened a browser tab for each connected service. Three versions shipped in twenty-four hours. The version is pinned now: the desktop app and the editors share one set of tokens, and changing it becomes a deliberate decision instead of a surprise.
- **View all on a Read row opens the file, not a copy of it ([#122](https://github.com/phuryn/grok-build-vscode/issues/122)).** It opened an untitled document holding just the lines the agent had read; it now opens the real file with those lines selected.
- **A long-running conversation stops growing its stored cost ledger without limit.** One entry per turn was kept forever; past 400 turns the older ones now fold into a running total.

## 3.14.0 — 2026-08-21

### Added

- **Three more connectors, and connectors that take a key.** **GitHub**, **Calendly** and **Airtable** join Settings → Connectors. GitHub is the first that authorises with a personal access token you paste on the row itself (fine-grained recommended) rather than a browser round trip — the token goes to the platform secret store, never into `grok.mcpConnectors` and never into a settings file you might share. Connecting it in one editor now takes effect in the others instead of disconnecting them.
- **A long conversation opens in a fifth of a second ([#102](https://github.com/phuryn/grok-build-vscode/issues/102)).** Opening a conversation with hundreds of turns took the better part of a minute and left the panel unusable while it worked. It now renders the most recent turns first and fills in the rest as you scroll back: 46 seconds became 191 milliseconds on the conversation that prompted the report, and resizing the panel went from a quarter of a second to ten milliseconds.

### Fixed

- **A reconnect feels like nothing happened.** Switching apps on a phone, locking the screen, or losing signal all drop the socket, and the reconnect used to be loud: the conversation was torn down before its replacement existed, the welcome screen flashed over a chat that was still coming back, the title blanked, the composer stole focus, and "Starting" appeared over a conversation that was merely being restored. The conversation now stays on screen throughout, and the panel says *Restoring conversation* rather than pretending to start a new one.
- **Your place in the conversation survives a reconnect.** A reader scrolled up was yanked back to the bottom when the transcript was replayed — twice over, and from more than one direction. If you had scrolled up you stay where you were; if you were at the bottom you keep following, as before.
- **A conversation name is a name, not the prompt that started it.** Whole first prompts were being stored as the conversation's automatic name — one had grown to 27,813 characters — which bloated the stored session index and slowed every read of it. Names are capped, and existing oversized ones are trimmed on load: the index on the machine that surfaced this went from 4.4 MB to 1.4 MB.
- **File-panel row actions stop sticking.** After clicking a row, its actions stayed visible and highlighted once the pointer had moved away.
- **The desktop app focuses the composer when it opens**, so you can type straight away.
- **Plan and permission cards stay with their turn** when a long conversation fills in earlier history, instead of draining to the wrong place.

## 3.13.1 — 2026-08-20

### Added

- **Connectors — sign in to the apps you already work in.** **Settings → Connectors** ships in release builds now; it was development-only in 3.13.0. Connect Linear, Notion, Atlassian, Canva, Stripe, Sentry or Cloudflare once on this computer and every agent can use them — Grok, Codex and Claude alike. You authorise in your browser and the tokens are cached by `mcp-remote` under `~/.mcp-auth`, so the extension never handles one. The page has three sections: apps you connect here, the grok.com connectors that follow your Grok account, and local Grok connectors declared in this machine's config files. Project-file servers stay off it.
- **Copy path and Copy relative path ([#120](https://github.com/phuryn/grok-build-vscode/issues/120)).** Every row in the file panel offers both, on files and folders, on the desk and on a phone.
- **Rate a Grok turn ([#114](https://github.com/phuryn/grok-build-vscode/issues/114)).** Thumbs on a finished turn send a rating to SpaceXAI. Off by default — turn on **Thumbs feedback to SpaceXAI** in Settings → General — and they appear only where the Grok session actually supports feedback, never on Codex or Claude.

### Fixed

- **Connectors could not start at all on macOS.** A desktop app launched from Finder inherits a PATH with no Homebrew in it, so `npx` was missing. Finding it was not enough either: `npx` is a script whose `#!/usr/bin/env node` line needs `node` findable as well, so the child's environment is fixed alongside the lookup. Windows keeps its PATH exactly as you wrote it.
- **Queueing a message with images keeps the images.** Attachments were dropped when a message went to the queue — everything you attached is queued with it, or nothing is. Steer carries them too, and an image's number is stamped when you attach it and never moves afterwards.
- **The context breakdown adds up, and stays put.** The rows in the popover did not sum to the figure above them, and a breakdown could be shown against numbers from a different reading. Each one now belongs to the measurement that produced it. Settings also stopped rebuilding itself over and over while open.
- **Queued messages look like sent ones.** Images in a queued message sit below the text, where they sit in a message you have already sent, and the first message in a conversation gets a little room above it.

## 3.13.0 — 2026-08-19

### Added

- **Find in a conversation.** Long conversations were navigable only by scrolling. There is now a find bar — in the **⋯** menu on every surface, and on **Ctrl/Cmd+F** in VS Code and the desktop app (the browser keeps its own find, and on a phone the menu is the only door there was). Next and previous, a live match count, case sensitivity, and regular expressions, with `^` and `$` matching per line. It searches what you wrote and what the agent replied, plus the label on each tool row — the command that ran, the file that was read — but not the contents of those rows: searching a common word used to bury the handful of hits in your conversation under dozens from command output and diffs. Matches are highlighted without touching the page, so nothing in the transcript stops working while you search.
- **The context donut shows where the window went.** Clicking it now breaks the used space into System, Tools, Messages, Skills, MCP and Free, with the auto-compact threshold. Grok only, and it costs nothing to look: the number comes from a control-plane reading rather than a question put to the model, so opening the popover does not consume the window it is describing. Contributed by @funkpopo.
- **Icons in the gear menu and Settings.** Knowledge work and Coding carry marks, as do Report a bug, Request a feature, Contact and the repository link.

### Fixed

- **A larger chat font no longer cuts the panel in half ([#119](https://github.com/phuryn/grok-build-vscode/issues/119)).** At 200% only a fraction of the chat was visible. The stylesheet was correcting for zoom in a way browsers used to require and no longer do, so the correction became the error — and it was wrong at every setting except 100%, overflowing below it as well as clipping above. Reported by @FireInWinter.
- **Slash autocomplete stops offering commands that would not run ([#110](https://github.com/phuryn/grok-build-vscode/issues/110)).** Skills work anywhere in a message; commands only run when they start it. The popover treated both the same, so a command typed on a second line was suggested, accepted, and then quietly sent as ordinary text. Now skills are offered wherever you are typing and commands only at the start, which is exactly where each one works. Reported by @ryukenshin546-a11y and @SimonEast.
- **A file the agent reads says which file, and which lines ([#122](https://github.com/phuryn/grok-build-vscode/issues/122)).** Read rows now carry the path and the line range, and open the whole file the same way command output does. Where the range is not reported, the path shows without one rather than a guess. Requested by @padixa.
- **Settings is clearer about what it can act on.** The **Account** page is now **Remote control**, which is what it does — linking this desk to a phone or browser. Version rows for the two ACP adapters are gone: they ship inside the extension and move only when it does, so there was nothing to act on. The Codex updates row is gone for the opposite reason — it said updates were handled elsewhere, which was untrue whenever the extension had installed Codex itself.
- **A fresh clone no longer produces a file the tests cannot parse.** The repository never declared its line-ending convention, so a new checkout on Windows could rewrite a script's first line into something Node refused to read.

### Internal

- MCP server inventory, read from the agent's own rails rather than a command that cannot see managed connectors. Contributed by @funkpopo. Together with the connector work it is visible in development builds only, until a failed sign-in stops leaving a process behind.
- The unit suite stopped reporting the machine's mood: bounds that were measuring how fast a subprocess starts, rather than detecting one that had hung, made three or four unrelated tests fail per run.

## 3.12.4 — 2026-08-18

### Fixed

- **MCP tool calls show what went in and what came back.** An MCP call was a single line with no way to see the arguments or the result. It now gets the same expandable IN/OUT block shell commands have, on all three agents — which took measuring each one, because they agree on nothing: the tool name, the arguments and the result each live somewhere different, and two of the three send no `content` at all on completion. Grok's internal tool-search rows fold into the explore group instead of cluttering the transcript, and a Codex server that genuinely fails to start still says so.
- **Long tool names stay readable.** A name like `mcp.codex_apps.codex_document_control.list_documents` was cut at the end — exactly where the useful part is, leaving a column of rows that all read the same. Long names now elide in the middle, keeping both ends, and hovering shows the complete name.
- **Skill search looks at descriptions, not just names.** A skill you remembered by what it does rather than what it is called was unfindable. Matching now covers descriptions, name matches still rank first, and the matched words are highlighted wherever they landed so a description-only hit makes sense.
- **Opening a long conversation no longer scrolls endlessly.** Loading a big conversation replayed every message while forcing the view to the bottom after each one — roughly fifteen hundred times on the largest conversations here, which read as an infinite scroll that only stopped when you switched away. The view now settles once, at the end, and loading is quicker for it. Opening the same conversation twice at once can no longer interleave two copies of its history either.
- **Grok conversations stop jumping in Recents when you open them.** A `session/load` rewrites `events.jsonl`, so ranking by that file promoted whatever you had just opened — and, because the previously-opened one carried a fresh stamp too, it often looked like the *previous* conversation jumping. Grok now ranks by `updates.jsonl`, which a load leaves alone and a real turn advances, so work done in the terminal still promotes a row. **Claude conversations can still jump** — its listing time is restamped on open and the pinning that should hold it does not yet survive in practice; Codex was never affected.
- **A live turn no longer dies at 30 minutes with `ACP request timed out: session/prompt` ([#117](https://github.com/phuryn/grok-build-vscode/issues/117)).** `session/prompt` stays open for the whole turn, but the client armed a one-shot 30-minute timer that streaming `session/update` traffic never reset — so a healthy long job (training, a long tool loop, many slow steps) was cut while the agent was still working. The timer is now idle-based: any ACP traffic re-arms it (default 30 minutes of silence). A 24-hour absolute cap remains as a safety net. Tune `grok.acp.promptIdleTimeoutMs`, `grok.acp.promptAbsoluteTimeoutMs` (`0` disables), and `grok.acp.requestTimeoutMs` on newly started sessions.
- **MCP tool results show the whole payload.** Codex rows that only printed a terse `Action completed.` were dropping `structuredContent` — where Gmail and similar servers put the actual messages. OUT now carries the text and the structured JSON, and a failed Codex call shows its error instead of an empty box. Pretty-printing that JSON stops at the 100K display cap so a nested result cannot expand into megabytes first, and a Claude JSON string is shown as the adapter sent it so 64-bit identifiers are not rounded.
- **Stopping a command still shows [Cancelled] when the browser is newer than the desk.** An older host that never sent a cancellation flag was being read as "not cancelled", so a genuine Stop lost its marker. The host now always says whether it was a kill.
- **Reopened conversations show shell command output again (#44).** Switching away from a live Claude conversation and back no longer drops the command's output.

## 3.12.3 — 2026-08-18

### Fixed

- **The desktop app no longer dies when a phone or browser connects.** Opening a remote client while the app happened to be refreshing its voice settings could crash it outright — a Windows error dialog and a dead window, not a degraded feature. A background file watcher was asking a client that had connected but not yet finished its handshake which project it was on, and treating "not ready yet" as a fatal error. It now waits for that client instead, and the same assumption has been corrected everywhere else it was made.
- **Dragging a panel edge follows your cursor when the UI is zoomed.** The rail and the file panel both jumped on grab and then drifted further from the pointer the further you dragged, because the drag was measured in screen pixels while the layout was in zoomed ones. Both now agree. At the default zoom nothing changes.
- **Codex shows which MCP tool it ran.** Calls to MCP servers appeared as a bare `Run`, so a row of them told you nothing — the name was on the wire, but a generic label was taking precedence over it. They now read as `mcp.<server>.<tool>`, matching how the same calls already appeared for Grok and Claude.

## 3.12.2 — 2026-08-18

### Fixed

- **Stray "New session" conversations stop piling up.** Checking whether an agent is signed in quietly started a real conversation and then tried to end it — but that particular cleanup never worked, so every check left an empty conversation behind. They showed up as identical "New session" rows you could not open (the CLI cannot load a conversation with no messages) and that survived **Clear all**. The check now runs somewhere harmless and removes after itself, so nothing new accumulates. Anything already on your disk stays where it is and is inert; it was never taking part in your work.
- **Clear all history finishes the job.** It deleted the files while the agent processes were still shutting down, so on Windows the delete could fail — or the CLI would write the conversation back — and the rows returned. It now waits for those processes to exit first, and refreshes the project list for projects other than the one you are looking at.

## 3.12.1 — 2026-08-17

### Fixed

- **The desktop app opens on a fresh install instead of hanging (#116).** Launching with no project configured sat on "Starting" forever. The app asked itself to open a conversation, found no folder to open it in, and returned without ever telling the window it had stopped working — so the loading state had nothing to clear it. Reported by @ffgrep, who also found the workaround: adding a project, or setting `workspaceRoots` by hand.
- **A first run now has somewhere to work.** Rather than asking you to understand projects before you can send a message, the app creates a **Grok Build** folder in your home directory and starts there. It happens once, only when you have no projects at all, and it is an ordinary project you can remove — adding your own stops it being offered again. Plenty of people want this for chat or knowledge work and have no reason to think about project organisation.
- **Removing every project gives you an empty state, not a spinner.** It names what is needed and offers **Add project folder**, and starting a conversation stays blocked until you add one — the same dead end was reachable that way too.

## 3.12.0 — 2026-08-17

### Added

- **Colour, rename and opening a conversation happen the moment you do them.** Picking a project colour, renaming a conversation, or opening one from the rail or history used to sit still for a second or two while the host was asked and answered — longest in the browser, where every confirmation makes a round trip to your desk. All three now apply immediately. Renaming anywhere updates every surface at once, so the top bar no longer shows the old name after you renamed it in the history list. Opening a conversation switches the title and holds the messages panel on a loading state instead of leaving the previous transcript sitting under the new name. Your desk stays the authority throughout: if it disagrees, or never answers, the display returns to what it actually says.
- **Maximize the file panel in the browser.** afkpilot.com on a monitor docks the panel beside the chat, exactly like the desktop app — but had no way to give it the whole window. It does now, with Escape to restore. On a phone nothing changes: the panel already fills the screen there.
- **Provider marks on Settings → Providers.** Each row carries its agent's mark, so Grok, Codex and Claude Code are identifiable at a glance rather than by reading down a column of names.

### Fixed

- **Opening a Grok conversation no longer runs it on a different agent.** With Grok disconnected, opening a Grok conversation from the rail reported "Failed to start Codex" — and it meant it: the conversation had been quietly handed to whichever agent could answer, because a freshly opened session looked empty before its history loaded. A conversation now keeps the agent it belongs to, and if that agent cannot answer you are told so by name. The wrong error text was the visible symptom; running your conversation on an agent you did not choose was the actual bug.
- **Refresh finds an agent you signed into somewhere else.** Approving Grok in a browser and pressing Refresh in Settings → Providers did nothing, because it only re-checked accounts already marked connected — which is precisely the case you press it to fix. Every installed agent is re-checked now.
- **The ⋯ menu stops closing itself while projects load.** Opening it during the first seconds after a window opens had it vanish every few seconds until the project list settled.
- **The browser matches the editor's text size.** afkpilot.com on a desktop rendered a size larger than the same UI in VS Code or the desktop app, because the browser has no editor font setting to inherit and fell back to its own default. It now matches at 13px. Phones and tablets are unchanged — text stays at the larger size the touch layout was designed around.

## 3.11.0 — 2026-08-17

### Added

- **Settings → Providers can be made to tell the truth.** The page said whether Grok, Codex and Claude were connected, but nothing ever re-checked: sign out inside a terminal, install a CLI, let a token lapse, and it kept repeating whatever it last heard. There's now a **Refresh** button above the list, and opening the page runs the same check on its own. It re-looks for each CLI and re-tests the accounts that are actually connected — it never marks an account connected on your behalf, so a refresh can only ever tell you what is true. The button says "Checking…" while it works. On the phone the list stays read-only, as it was, but it updates the moment your desk re-checks.

### Fixed

- **The VS Code settings tab keeps up with your accounts.** Opened as an editor tab, Settings → Providers only ever showed the state it started with — connect or sign out anywhere else and that tab never heard about it, so it could sit there contradicting the sidebar until you closed and reopened it. It now receives the same live updates every other surface gets.

## 3.10.1 — 2026-08-16

### Fixed

- **Grok can see the images it opens (#79).** Asking Grok to read a `.png` or `.jpg` came back `Cannot read binary file`, while the same CLI in a terminal described pictures happily. The cause was on this side: the extension told the CLI it could resolve files on its behalf, and that routed *every* read — images included — down a text-only path with no image branch. It no longer does, so reading a picture reaches the CLI's own image-aware path and the model actually sees it. Generated images, screenshots a subagent produced, anything Grok opens by path. Pasting and attaching images were never affected — those always sent the pixels, and still do. Applies to grok CLI 1.0.4 and newer, where that image-aware read exists; older CLIs keep their previous behaviour, and Codex sessions are unchanged.
- **Codex Auto accept stays Auto accept.** Codex reports Plan/Default and Agent/full-access as two options on every snapshot. Treating collaboration `default` as the host mode discarded `agent-full-access`, so picking Auto accept snapped back to Agent and approving a plan from full-access implemented under an Agent badge.
- **A rejected Plan switch no longer leaves the Plan badge up.** The toolbar followed the click, not `session/set_mode`. When that RPC failed, Claude and Codex stayed writable (no client gate) while the UI claimed Plan.
- **Plan mode blocks a command that arrives in the same stdout chunk as the switch.** Raising the client gate after `await setMode` left a window: readline can deliver the success reply and a `terminal/create` in one turn, and the handler still saw the gate down. A successful Plan reply now commits the gate in the response hook, before the next line is dispatched. A refused switch still leaves the badge and gate unchanged.

## 3.10.0 — 2026-08-15

### Added

- **Touch sizes for real fingers.** On phones and tablets the whole UI steps up: 15–16px text in the rail, file tree and panel (reading prose goes 12 → 15px), every row you tap is at least 36px tall — including the project headers and tree rows that quietly sat under the floor — and every tap target meets one universal 36px minimum with zero exceptions. Text inputs go 16px on touch, which stops iOS Safari's zoom-lurch when you focus the search or the composer. The code viewer deliberately keeps its smaller type: columns beat point size on a phone. Desktop and mouse layouts are pixel-identical to before.
- **File tabs that behave like tabs.** The file panel's strip stops scrolling: named tabs shrink to icon-only, then overflow into one "…" chip styled like a tab — and whatever fits shows its whole name, extension included, so `.env` and `CLAUDE.md` read fully instead of becoming `…`. The active tab always keeps its ✕ and its name; maximize/minimize sits pinned at the right and can never silently disappear; on desktop, maximize gives the panel the whole window until Escape.
- **A real mode switcher in the file viewer.** Reader and Source are a proper segmented control with a filled selected state; Cancel, Save and ⋯ sit at the right end; and both "…" menus now close when you tap their button again.
- **One icon scale everywhere.** Every top-bar icon rides the same 20px glyph in an invisible touch-sized hit box with color-only hover — chat header, file panel and rail now measure identical on the phone.

### Fixed

- **Refreshing the phone lands in your conversation, directly.** The page holds a quiet "Restoring conversation…" instead of flashing a blank New session (title bar included) and then swapping. Restores survive a just-reloaded desk (the host waits out its own cold start instead of refusing), a genuinely failed restore says so once and hands any queued text back to the composer — including text queued mid-turn, which used to vanish — and a brand-new empty session refreshes clean instead of announcing "could not restore" over phantom "queued actions".
- **Transient agent hiccups stop painting terminal errors.** A failed provider start retries quietly before surfacing; a process that dies mid-startup can no longer be treated as running (which could silently swallow an automatic sign-in retry); and "exited (code 0)" on an empty conversation — a clean exit with nothing to say — no longer renders as a red must-restart banner.
- **Worktree dialogs answer the conversation they were opened for.** Fork, apply and remove name their session on the wire and the host refuses a mismatch, so a confirmation answered after switching conversations can never land on the wrong one.
- **Just the conversation name.** The repository suffix under session names is gone on every surface — the rail already says which project you're in.
- **The `/` command popover hugs its content** instead of spanning the whole composer.

## 3.9.0 — 2026-08-14

### Added

- **Parallel subagents stop scrambling the chat.** The CLI streams every agent's words onto one wire, interleaved mid-sentence — and the transcript used to paint them that way (#62). Each subagent now gets its own card in the conversation: collapsed with a live one-line status while it works, expandable to its own transcript of prose and tool calls, with the parent's narration staying coherent above it all. Old CLI versions that never interleaved behave exactly as before.
- **All settings, one place.** A full settings surface — search with `/`, categories with icons, one row per setting with a sentence that says what it does. On desktop and the phone it opens over the app with **← Back to app** as the exit; in VS Code it's an editor tab plus a native gear icon on the Grok view's title bar. The gear popover slims down to quick actions and one Settings entry. **About** lives at the bottom of Settings now — versions, update check, report-a-bug and feature-request links, and a support contact. Restore defaults confirms first with a concrete list, and never touches things you wrote yourself (voice dictionary, send phrase).
- **Voice's fiddly bits are editable** — the spoken send phrase and the recognition dictionary, from any client including the phone, saved to the config scope that actually wins.
- **The telemetry switch is visible.** The existing anonymous-usage setting has a real toggle on desktop and a row everywhere, with the honest description: one anonymous session-start event, never prompts, code, paths, or identity; the IP address is discarded, never stored.
- **Devices tell afkpilot.com what they are.** Linking (and every reconnect) now reports the client kind and OS, so the device list can show "DESKTOP-X (VS Code extension, Windows 11)" with the right OS mark — existing devices label themselves on their next connect, no re-linking needed.
- **Unlink from the desktop app** — gear → Your account → "Unlink this device…", with a native confirmation naming the machine. The palette-less desktop finally has the deliberate path (#112's side-finding).

### Fixed

- **Desktop opens in its real layout.** The brief flash of the old panel-less UI before the rail and file panel arrived is gone — the full three-column chrome paints from the first frame.
- **Rail menus stop growing sideways.** Context menus cap at a sane width with ellipsis instead of stretching as wide as their longest entry.
- **The gray idle dot next to provider logos is gone** — the logo already says which agent owns the session; the dot only returns for states that mean something (working, needs you, unread, error).
- **"How it works" tells desktop users the truth** — "Keep this app open," not a list of editors you're not using.

## 3.8.0 — 2026-08-14

### Added

- **The desktop app updates itself.** Windows and macOS builds check quietly in the background, download the new version while you keep working, and the rail button becomes **Restart to update** when it's staged — one click installs silently and brings the app right back. A normal quit installs it too. No wizard, no SmartScreen detour, no download page: that whole trip now exists only as the fallback when the feed is unreachable. An in-flight reply is never interrupted — the update waits for your click or your next quit.
- **Typing part of a command's name finds it.** `/rev` matches `/code-review` now, not just commands that start with those letters — commands beginning with what you typed still list first (#110).
- **Anonymous usage telemetry knows the app from the editor.** The one existing session-start event now says whether it came from the desktop app or VS Code, and which settings shape the session (mode, model, effort, thinking traces, voice on/off, which agents are connected). Strictly enums and booleans — a new test proves no path, filename, or free text can enter the payload, and any value the app hasn't actually measured is omitted rather than guessed. The full field list is in docs/privacy.md.

### Fixed

- **The projects rail no longer vanishes on desktop startup.** Opening the app with a restored conversation could boot into a chat with no left rail at all — every time, on some machines — until a hard reload brought it back. The startup handshake was mistaking its own just-started session for a window reload and skipping the project list on the strength of it.
- **The desktop window can no longer open scrambled.** An occasional first paint had the content shifted and cropped at both edges, panels pushed off-screen, zoom applied twice. The window now shows only once the page can measure it, the app's zoom is the only zoom, and a boot-time focus can no longer scroll the layout into a stuck state.
- **Your history is there before the agent is.** With the CLI still starting — or not installed at all — conversations on disk now list and open read-only instead of showing an empty rail behind a blank onboarding screen.
- **Grok 4.6** replaces Grok 4.5 across the listing and manifest, and packaging keeps the Codex adapter's dependencies out of the shipped artifacts (5.2 MB vsix, 17 MB desktop asar — with the ~350 MB Codex platform binary provably excluded from both).

## 3.7.0 — 2026-08-13

### Added

- **OpenAI Codex can run alongside Grok.** Connect it from the gear in VS Code or Settings on the desktop; models from both providers share one picker, every conversation keeps the provider it started with, and both providers' sessions sit side by side in the rail. No Codex CLI installed? The app offers to install a pinned, checksummed copy for you. A phone sees which providers are connected; signing in and out stays at the desk.
- **Export a conversation as Markdown.** In the conversation's ⋯ menu on every surface — VS Code opens it as an untitled document, the desktop asks where to save, the browser downloads the file. Rewound turns and hidden bookkeeping never leak into it, and an export of a partial phone history says so instead of passing as the whole conversation.
- **The VS Code chat grew its own ⋯ menu.** Continue in a new chat moved there from the gear, alongside the new export — per-conversation actions live with the conversation now.
- **"View all" and proposed diffs open inside the desktop app.** A themed, syntax-highlighted overlay with Copy and Save As replaces the bare read-only window that knew a file's language but couldn't paint it.
- **Copy Link.** Right-click — or long-press on a phone — a link in the transcript to copy its real address; file references copy their path.
- **Shell scripts can be saved from the file panel.** Editing `deploy.sh` or a `.ps1` was refused with "executable path refused" — a check written to stop the operating system *launching* a file, reused to decide whether you were allowed to *write* one. It stopped only the person: ask grok to edit the same file and it always could. The refusal stays exactly where it belongs, on Open in default app and Reveal. `.bat` and `.cmd` also open in the panel now, which `.sh` and `.ps1` already did.
- **Opening a conversation logs where the time went.** One line in Output → Grok splits the open into its phases, so a "sometimes slow" report can carry numbers instead of an impression.

### Fixed

- **The chat no longer scrolls away from the bottom on its own.** With the UI zoomed and tool details expanded, answering a permission card — or just a growing reply — could unpin the view and bring the "Scroll to bottom" button back every turn. Only a real gesture (wheel, touch, scrollbar, paging keys) unpins now; a reader who scrolled up to read history stays exactly where they are.
- **"View all" opens with a language.** A command opens in your shell's language, and output is no longer forced to Plain Text, so the editor can recognize JSON, logs and generated code.
- **Copy and the timestamp under a message are readable without hovering.** They rest dimmed instead of invisible — and on a phone they take a direct tap, no gesture first.
- **Plan mode is no longer lost to a slow version check.** A first `grok --version` after install can time out (Windows antivirus is the usual cause). The last verified version for that binary is remembered, so a failed probe keeps Plan when the file has not changed. That memory is only a stand-in — picking Plan checks again — so a later update is not stuck behind a stale reading, and a live check still replaces the stand-in either way. A live reading of an old CLI is still refused. The disabled message now says the check failed and that picking Plan again or reloading retries it.
- **Windows machines can sleep with the chat panel open.** The first click created an audio session and never released it, even with every sound setting off. The session is created only when a sound is actually on, and it is suspended again once the tone finishes.
- **Everything you tap on a phone is at least 36px.** The rename pencil was 22px — below the accessibility minimum — and the file-panel toggle, the one you use to reach files at all, was 28. Save and Cancel were 26 tall. Mouse-driven windows keep their compact controls; the larger targets appear only where the pointer is a finger.

## 3.6.0 — 2026-08-12

### Added

- **Code in the file panel is syntax-highlighted — while you read it and while you type.** Every file that was not Markdown or JSON opened as flat grey text: fine for a glance, tiring for anything longer. Around sixty file types now colour their comments, strings and keywords, and the colours stay when you switch to editing rather than vanishing the moment you tap Edit. It is our own highlighter rather than a library — the panel runs under a strict content policy that cannot load one, and the alternative was ~200KB of parser in every page load for something you mostly skim.
- **`.sql` and about twenty more file types open in the panel at all.** They used to be handed to the operating system, which on the desk is a detour and from a phone means they could not be opened. `.scss`, `.ini`, `.conf`, `.rb`, `.php`, `.kt`, `.swift`, `.cs` and `.diff` are among the rest.
- **A link in a README opens the file it points at.** Tapping `_shared/auth.ts` in a rendered Markdown file was treated as a web address, so from a phone it navigated away from the app entirely. It now opens that file as a tab. Links that really do point at the web still go to the browser.

### Fixed

- **Referring to an image the agent could not find.** Attach a picture, attach another in a later message, and asking about the second failed with *"does not match any attached image"*. The tag said `#2` because it was the conversation's second image; grok counts the images on the message it is reading, where it was the first. Images are now numbered from 1 in every message — in the tag and in what you see — so the number you read is the number the agent was told. Two pictures in one conversation are both "Image #1" now, each in its own message, which is the trade that makes the reference work at all.
- **Deleting the last empty line of a file, and having it come back.** The editor said "Saved." while the file on disk kept the newline you had just removed. Saving a formatted `.json` had the mirror-image problem: it quietly *removed* the final newline every time, so `package.json` came back with a spurious change after any edit.
- **The file panel is the whole screen on a phone and a third column on a desktop — never something in between.** At tablet widths it floated over the middle of the chat with the projects rail showing behind it. Below the width where it can sit beside the conversation it now takes the screen, and the panel's own close button brings you back. Files no longer carry individual close buttons there — two small targets side by side, and a project tab that looked closable but was not.
- **A file that cannot be previewed opens as a tab, with the reason inside it.** The message used to be painted over the file tree with no tab at all, so nothing told you which file had failed, and the tree's search box stayed on screen above it. On the desk the file was also handed straight to your operating system before you could see what it applied to; *Open in default app* is now offered inside that tab instead of taken on your behalf.
- **"More actions" in the file viewer opens.** On Grok Build Desktop the button did nothing, silently — the click that opened the menu was also the click that closed it.
- **A conversation you send to rises up its project in the rail.** Sending in one project never told a connected browser that a *different* project had just become active, so its position there went stale.

## 3.5.0 — 2026-08-11

### Added

- **The browser gets the desktop's file panel — the same one.** Browsing files from your phone was a different piece of software from the panel in Grok Build Desktop: a flat list you stepped through, one file at a time, floating over the chat. It is now literally the same panel — a tree you expand in place, several files open at once as tabs, and on a wide screen it docks beside the conversation instead of covering it. On a phone it still opens as a drawer, because a phone has no room for a third column. There is one renderer now instead of two that drifted apart every time either was touched.
- **Version & about describes the machine you are driving.** On a phone the page said "This extension" over a "Checking for updates…" that never finished — the desk machine's own panel, shown to a device that is neither the extension nor able to update anything. It now says what you are holding, what it is connected to, and the two versions installed over there. No update button: the binaries live on the desk machine and only the desk can replace them.
- **Opening a conversation from GROK: PROJECTS brings the chat forward.** The rail has its own icon in the activity bar, so a click could load the conversation behind whatever view you were looking at and read as having done nothing.

### Fixed

- **Saving no longer throws you out of the file, or moves your cursor.** A successful save dropped you back to the read view, so carrying on meant clicking Edit again — for the ordinary habit of saving as you work. It also rebuilt the editor, which sent the caret to the top and lost your selection and scroll position. You now stay exactly where you were.
- **The right-click menu in the file panel respects zoom.** It was placed at raw pointer coordinates while the chat scales, so the further from the top-left you clicked, the further away the menu appeared. It also could not flip up and had no bottom clamp, so it could open off the screen.
- **The file panel's toolbar buttons are visible.** Every icon on the open-file row rendered as an empty box.
- **Markdown reads like every other file type again.** It had become the only kind with a worded toggle while everything else got an icon, so one toolbar looked like two designs.
- **Conversations sit at one spacing everywhere in the rail** — including under a section label, which used to sit noticeably further from its first row than the rows sat from each other.
- **The project name is no longer truncated when nothing sits beside it**, and the shading behind a row's hover actions matches the row rather than the panel.
- **The VS Code rail stopped re-reading every project on every refresh.** Each refresh asked every other project for its conversations again — a full pass over its history — even when nothing about it had changed.
- **A phone can no longer start a CLI update on your desk machine.** The status still travels, so you can see the CLI is behind; acting on it belongs to the machine it is installed on.

## 3.4.0 — 2026-08-10

### Added

- **Archived projects stay on the desk.** A project you have filed away no longer appears on your phone, and its conversations, files and pinned rows go with it. Working in it again at the desk brings it back. Opening it in VS Code keeps it visible throughout — filing something away was never meant to hide the thing you are looking at.
- **Opening a conversation now says where its time went.** The log records each phase of an open — waiting for the previous CLI to exit, checking its version, starting it, loading the transcript — so a slow one can be explained instead of guessed at. Measured first: ordering 1,786 conversations takes 190ms, so the wait was never the history list.

### Fixed

- **Renaming a conversation no longer makes the top bar jump.** The rename pencil is a fixed-height button and the tallest thing in that row, so hiding it collapsed the row and took 7px off the whole bar, dragging the project line and the separator up with it.
- **The top-bar icons sit level.** They were 2px from the top edge and 15px from the rule underneath, left behind when the conversation name grew a second line.
- **A file type is no longer linked as a file.** "The main `.md` files" turned `.md` into a link to nothing; a bare extension names a kind of file, not one you can open. `.env` and `.gitignore` still link, being real filenames.
- **A crashed CLI no longer keeps a worktree slot forever.** If it died while a worktree was still being copied, the dead process stayed referenced until the window closed.
- **The extension's own docs name SpaceXAI** where they describe who makes Grok. The trademark line still reads xAI, which is what the rights holder's own brand guidelines ask for.

## 3.3.1 — 2026-08-10

### Fixed

- **Menus in the projects rail stop running away from the pointer.** On a wide rail a menu opens at the right-hand edge, next to the ⋯ button — far enough from the click that the "you have walked away" rule closed it before you could reach it. Walking away is now something you can only do after arriving.
- **"Set color" opens its swatches where the menu was.** Right-clicking a project opens the menu under the pointer, but choosing Set color threw the colours back across the rail to the ⋯ button, out from under the cursor that was following them.

## 3.3.0 — 2026-08-10

### Added

- **A projects rail in VS Code**, with its own icon in the activity bar. Every project Grok has worked in, side by side: pinned conversations, the ten most recent across all of them, and each project's own list underneath. Until now VS Code showed you one project — whichever folder the window had open — and everything else was invisible unless you reopened the window somewhere else.
- **Open a conversation from any project without leaving the one you are in.** Nothing reloads. The chat follows the conversation, and so do New Session, worktrees, and the file chips — a conversation in another project no longer quietly attaches a file from the folder VS Code happens to have open.
- **Browse your project's files from a browser, and edit them.** Open a text file on your phone, change it, save it. Images preview but cannot be edited; nothing else can be read or written, and every path is checked against the repository that tab has selected.
- **Projects can be added to the rail and hidden from it.** Adding one records it rather than reopening the window — VS Code turns a single-folder window into a multi-root one and restarts the extension host, which is not a reasonable price for putting a folder in a list.
- **Projects file themselves away when they go quiet.** Anything untouched for a month, and anything with no conversations at all, moves to an archive group; working in one brings it straight back. Opening a project in VS Code always lifts it to the top, marked **Your IDE**.
- **Projects can have a colour in VS Code**, as they already could on desktop and the phone.

### Fixed

- **Worktrees work again, and the reason they didn't is worth stating.** Not every worktree the Grok CLI makes is a `git worktree` — for some repositories it makes a full copy instead, which the original repository's worktree list will never mention. So a perfectly good checkout was created and then rejected as unrecognised, and the retry that appeared to succeed had actually been waved through on the CLI's own say-so, sometimes onto an empty folder where the agent then failed to start. Both halves are fixed: git is asked first and always, and a copied checkout is verified from a file on disk rather than taken on trust.
- **"Remove worktree failed: Internal error."** The CLI deletes the checkout and *then* fails to deregister it, so what was left was an empty folder and an error you could do nothing about. That leftover is now removed for you. A creation that *is* rejected also tells you where the checkout was left, instead of leaving orphans behind silently.
- **The rail's menu did nothing.** Rename, Delete, Clear all history and Hide project were all silent — VS Code disables the browser prompts they relied on, and every one of them read that as "cancelled". They ask properly now, which is also why the lists had looked frozen: nothing had happened to refresh them.
- **Recent updates when you send a message.** It ranks by when a conversation last changed, and that clock is written by the agent, not by the extension — so there was no moment on our side to notice. The end of a turn is now that moment.
- **Menus close when you look away.** A click anywhere else in VS Code never reaches the rail, so an open menu had no way to know it had been left behind. Moving the pointer well away from it closes it too.
- **"Move to Projects" appeared on projects already in Projects**, because the menu read a stored flag while the rail places rows by how recently you worked in them. The action follows the group the project is actually shown in.
- **A conversation's project is named under its title**, not beside it, and the rename pencil stayed where it belongs instead of dropping to a line of its own.
- **Deleting a conversation no longer fails with a directory-not-empty error on Windows**, which happened when anything still had the folder open for a moment.
- **Plan mode stops disappearing because a version check was slow.** Only a CLI actually verified as too old turns it off now, and the message says the version could not be checked rather than implying the CLI is out of date.
- **Grok Build Desktop's prompts look like dialogs.** The worktree prompt in particular was a window with rules across the top and bottom, no padding, the stock Electron icon, and a maximise button — a small web page rather than a question.

### Changed

- **Clicking a conversation in the VS Code rail highlights it immediately**, instead of waiting for the conversation to load. It has always worked that way on desktop, where the rail and the chat share a window.
- **"Current" is now "Your IDE"**, and it means the folder VS Code has open — not whichever project you were last looking at in the rail.
- **Section labels in the VS Code rail scroll with their conversations** rather than staying pinned at the top of the panel.
- **xAI is named SpaceXAI** where the non-affiliation notice says who we are not affiliated with. The trademark line still reads "of xAI", which is what their own brand guidelines ask for.

## 3.2.11 — 2026-08-09

### Added

- **Projects can have a colour.** Give each project a coloured folder in the conversation rail — *Set color* in its ⋯ menu, six colours or none. The choice is stored with your projects rather than in one browser, so it follows you to your phone. Desktop and browser.
- **Right-click works wherever ⋯ does.** Projects and conversations in the rail, files and folders in Grok Build Desktop's file panel — right-clicking opens the same menu the ⋯ button does. Not on touch, where a long press already means something.
- **Folders can be revealed in Finder or Explorer**, not only files, and the file panel's row actions now live in a ⋯ menu like the conversation list's do.

### Fixed

- **Conversations stop jumping to the top of the list for being opened.** Opening one rewrites its record on disk, and the list read that as activity — so merely looking at an old conversation promoted it above ones you had actually been working in. The list now follows the conversation itself. Measured against a real store of 1,592 conversations: 46 were sitting higher than they had earned.
- **Closing a project takes one click.** Clicking an unselected project used to switch into it and force it open, so the first click on an already-open one appeared to do nothing. It also left the chat on one project while the rail claimed another; switching now follows from opening a conversation, which is what made that state coherent in the first place.
- **The conversation list stops flickering while a conversation opens.** The row buttons blinked under a stationary cursor, and an open ⋯ menu was closed again on every refresh — so it could not be used at the moment you most wanted it.
- **The store listing printed "Install" and "Quick start" twice.** It is generated from the project README, and the generator was adding its own copy on top of the one already there.

### Changed

- **Clicking a conversation highlights it immediately** instead of waiting for it to load, so a click never looks dropped. The few actions that act on "whichever conversation is open" — continue in a new chat, and worktree apply/remove — grey out for that moment, because until the load finishes there is genuinely no safe answer to which conversation they would act on.
- **One waiting animation everywhere.** The status line's growing ellipsis is gone; everything that is working now shows the same three blinking dots, and they hold still if your system asks for reduced motion.

## 3.2.10 — 2026-08-09

### Fixed

- **Generated videos play, and 3.2.9 was wrong about why they didn't.** That release said the browser engine ran out of video decoders and stopped reserving one per clip. It wasn't the decoders, and it didn't work. The real cause: Grok Build Desktop served every file whole, ignoring the "send me this part of it" requests a video player makes as it plays. Playback would start, run about a second, and die. The app answers those requests properly now. Measured against the clips that failed: 4 failures in 45 attempts before, none in 45 after. *This is Desktop only — in VS Code the editor serves the file itself, and that path is not ours to fix.*
- **A video shows its first frame again, instead of an empty box that jumps.** The preview 3.2.9 traded away comes back now the byte-range problem is actually fixed, and the clip is the right shape before you press play rather than snapping to it afterwards.
- **The chat scrollbar sits against the edge of the pane.** At a small chat font on a wide window it floated well inland — the further in, the smaller the font. The text column is still a comfortable reading width; it just no longer drags the scrollbar with it. Desktop only.
- **Clicking a conversation moves the file panel to its project.** Clicking a *project* always did, and so did starting a new conversation, which is what made it look arbitrary. Desktop only.
- **Links to a plan open the plan.** Plans are written outside your project, so clicking one did nothing at all — no window, no error.

### Changed

- **A generated image or video now offers "Show in folder" in Grok Build Desktop.** Opening the file gave you nothing you couldn't already see: clips play in the chat, and pictures enlarge in place. Finding the file is the useful thing. In VS Code the button still opens an editor tab, which is what an editor is for.
- **The composer drops the words beside its two icons when it is narrow.** "Agent mode" and the token count give way to the icon and the ring; the tooltips carry what the labels stopped saying, including which mode is active.
- **Recent lists ten conversations, not twenty**, and the file panel's title and tabs line up with the rows beneath them.

## 3.2.9 — 2026-08-08

### Fixed

- **Links to generated images open.** When Grok makes a picture it usually links to it in its reply as well, and it writes that link relative to the conversation rather than to your project — so clicking it went looking in your repository for a file that was never there. Grok Build Desktop answered *"File not found … It is not under the open project"*; VS Code simply opened nothing. Those links now find the picture that was actually generated. The image in the transcript was always right; it was only the link beneath it that missed.
- **The open-file button on a generated image works in Grok Build Desktop.** Generated pictures live in Grok's own conversation folder, which sits outside your project, so the button was refused every time it was pressed. It is now allowed for that one kind of file — a picture or video Grok generated for one of this project's conversations — and for nothing else. Everything the app opens on your behalf is still held to the same containment checks as before.
- **Generated videos play after the first few.** Every video in a conversation reserved a decoder the moment it appeared, whether or not anyone watched it, and enough of them in one chat exhausted the browser engine's pool — after which pressing play on some clips did nothing, and which clips varied. A video now reserves nothing until you press play. The trade is that a clip shows an empty frame rather than a preview until it starts.
- **A clearer answer when video generation is blocked by your account settings.** xAI refuses video generation on accounts with zero data retention, and says so by naming an API field you cannot supply. Grok Build now adds where the setting actually lives: the Grok CLI's `/settings` → Privacy → Coding data, retention, and training.

### Changed

- **Clicking a generated image enlarges it where there is no editor to open it in.** In Grok Build Desktop and in the browser client the picture now opens full-size in place. Previously the browser left it inert, and Desktop handed the file to whichever program your system uses for images — leaving the app to show you something already on screen. In VS Code the click still opens an editor tab, which is what an editor is for.

## 3.2.8 — 2026-08-08

### Fixed

- **The chat opens in Cursor.** Cursor reserves the secondary side bar for its own agent UI and refuses to place an extension there, so the panel Grok Build asks for was never created — the view was dropped into Explorer and every way of opening it answered "command not found". It now opens the view wherever the editor actually put it.
- **A fresh install lands somewhere you can see it.** On the very first run — and only then — a chat the editor has stashed somewhere unusable is moved into its own view. It has to happen without you opening anything, because someone whose chat is buried in an Explorer section has no way to open it. After that first run the placement is yours and nothing touches it again: there is no way for an extension to ask where its own view sits, so we cannot tell someone who deliberately moved it from someone who never did, and guessing would mean dragging your layout back after every update.

### Changed

- **Move view now appears only where the editor needs it**, as a single **Move view…** that opens the editor's own destination picker; **Grok: Move Chat View** does the same from the command palette. The three fixed destinations are gone. In an editor with a secondary side bar they duplicated a **Move To** it already offers, and in one without, all three led to the same place — because a container is not a location, and an editor is free to draw our containers wherever it likes. Its own picker moves by location, which is how it reaches docks we cannot name.
- **Move view is hidden in the browser client.** Where the chat sits is a property of the machine running the extension, so those entries could never do anything from a phone.

## 3.2.7 — 2026-08-08

### Changed

- **Grok Build Desktop for macOS is signed and notarised by Apple.** It opens on first double-click — no *unidentified developer* warning, no trip through Privacy & Security, and no *"damaged and can't be opened"* on Apple silicon. Installers on this release are the first signed ones.

### Fixed

- **Voice finds ffmpeg where it is actually installed.** The desktop app only searched the `PATH` it inherits, which on macOS leaves out Homebrew's directory — so `brew install ffmpeg` looked like it had done nothing, and voice kept reporting ffmpeg missing until you pointed a setting at the binary by hand. It now checks the standard install locations too.
- **A useful answer when ffmpeg is missing.** The error offered only *Open Settings*, which cannot help when the program isn't installed at all — it sent you to a text field to name a file you don't have. It now shows the install command, and on macOS offers to open a terminal with it typed ready to run. Pointing the setting at a folder instead of the program is also named as such, rather than failing as a permissions error.

## 3.2.6 — 2026-08-08

### Fixed

- **The extension loads again.** 3.2.0 through 3.2.5 failed to start: a module the sidebar needs at runtime was left out of the published package, so activation threw before a single command was registered — every `Grok:` command answered "command not found" and the sidebar never appeared. Update from any 3.2.x; the downgrade to 3.1.0 is no longer needed. Grok Build Desktop was never affected. Found and diagnosed in #101.
- **Packaging refuses to build a package that cannot load.** Every `require` in the packed code is now resolved against the files actually being shipped, so a missing module fails the build instead of reaching a marketplace.

## 3.2.5 — 2026-08-07

### Changed

- **"Update available" opens a page that just gives you the download.** It used to open the GitHub release, which lists ten files — installers for three platforms, their checksums, and the VS Code extension — with nothing saying which one is yours. Now it detects your platform, offers one button, and shows how to get past the first-launch warning.

## 3.2.4 — 2026-08-07

### Added

- **Hide a project from the desktop rail** — in a project's `⋯` menu. It leaves the list; nothing leaves your disk, and **+** adds it back.

### Changed

- **Projects are listed by name**, in the rail and the repository picker. They used to reorder by recent activity, so starting a conversation moved the project you were in to the top and shifted everything under your cursor.

### Fixed

- **A new conversation appears in the rail straight away.** The project moved to the top but gained no row, and only closing and reopening it made the conversation show up.
- **New session is never disabled.** While the app was switching projects, every **+** in the rail greyed out at once — and on a switch that opens no conversation it stayed that way.
- **"+" on another project starts the conversation there**, rather than switching and leaving you on whatever was already open.

## 3.2.3 — 2026-08-07

### Fixed

- **Grok Build Desktop opens on macOS.** Earlier builds were refused outright — *"Grok Build Desktop is damaged and can't be opened"* — because the app carried no signature at all, which Apple silicon will not load. It is now ad-hoc signed, so macOS asks whether to open it (*right-click → Open*, or *Privacy & Security → Open Anyway*) instead of telling you to bin it. Still not notarised; a certificate is on the way. If you already downloaded an earlier build, `xattr -dr com.apple.quarantine "/Applications/Grok Build Desktop.app"` recovers it.

## 3.2.2 — 2026-08-07

### Fixed

- **The Marketplace and Open VSX listing shows its screenshot again.** A screenshot removed in 3.2.1 was still referenced by the store page, which renders from its own copy of the README, so the listing showed alt text where the picture should be.

## 3.2.1 — 2026-08-07

### Fixed

- **The projects rail lists other projects' conversations from a phone again.** It said *"Update Grok Build to preview"* against a host that was fully up to date and had already answered — the reply was dropped on the way out because it described a project other than the one that browser tab was working in, which is exactly what the rail asks about.
- **Grok Build Desktop wears its own icon on Windows.** The Start menu, the taskbar and Task Manager showed Electron's default: the packaging step that stamps the icon and version details onto the app had been switched off. The installer wizard carries the mark now too.

## 3.2.0 — 2026-08-07

### Added

- **Grok Build Desktop (Community) — a standalone app for Windows and macOS.** The same coding agent, without an editor or a terminal in front of it: open a folder and start. Projects on the left, the conversation in the middle, your files on the right. The builds are **not code-signed yet** — Windows SmartScreen and macOS Gatekeeper will warn you the first time. [Download](https://afkpilot.com/desktop).
- **The desktop file panel edits text files, in tabs.** Several files open at once, each with its own unsaved-changes dot. Markdown opens as a preview with a source toggle, `Ctrl`/`Cmd+S` saves, **Cancel changes** reverts, and closing a tab with unsaved edits asks first. If the agent changed the file underneath you, the save is refused and you choose: reload its version, or keep yours. Silently winning that race in either direction is how people lose work.
- **The app tells you when a new version exists.** It checks on start and every twelve hours, and shows how to update. It does not install anything behind your back — and it cannot on macOS anyway, since an unsigned app can't be replaced automatically.
- **Add project folders from the rail.** A `+` on the PROJECTS heading, and the empty rail offers it too.
- **A project that turns off permission prompts now asks you first.** A repository can ship a `.grok/config.toml` setting `permission_mode = "always-approve"`, and it overrides your own setting — so cloning someone's code was enough to remove every prompt between the agent and your machine. Opening such a project now says so and waits for you. Your own global setting is unaffected and stays silent.

### Changed

- **"Continue in a new chat" moved to the conversation's `⋯` menu**, beside Rename and Delete — the things you do *to* a conversation. The composer's settings keep model and effort, which is what they are for. Worktree apply and remove moved with it.
- **The file tree and the projects rail can be resized** by dragging their edge, on desktop and in the browser.

### Fixed

- **File icons are visible in dark themes.** Around thirty file types drew almost black on a dark background, so `.dockerignore` and friends were nearly invisible.
- **Markdown files render properly in the desktop panel** — lists, tables and the rest, using the same renderer the conversation uses, rather than a reduced one that handled only links and headings.
- **The settings button under the composer opens settings on the first click** when the gear menu is already open, instead of only focusing the composer.
- **A phone's project drawer is full width again.** It had collapsed to about 150px in AFK Pilot.
- **Closing a project folder asks first when something is still running.** It ends every conversation in that folder and stops the agent, which discarded a turn in progress with no warning.
- **`--config-json` applies to one run.** It was merged into your real configuration and left there, so a throwaway setting passed once kept applying on every later launch, with nothing on screen explaining why.
- **Files in one project can no longer be opened from a conversation in another.** Having both projects open was treated as permission to reach either from either.
- **Markdown with Windows line endings renders properly.** Headings kept their `#` and bullets kept their `-`, while tables and links worked — so it looked like the renderer was mostly fine when the document's structure was actually gone. Affected chat messages too, not just the file panel.
- **A file saved after you switch projects goes to the file you opened**, not to a same-named file in the project you switched to.
- **Selecting a project no longer opens a conversation in it.** It shows you what is there; you choose what to open.
- **The `⋯` menus close when you click them again.**

## 3.1.0 — 2026-08-06

### Added

- **The panel says which conversation you are in.** The name sits at the top, the same one the history list shows, with the full text in a tooltip when it is too long to fit. Renaming happens there too: hover it and a pencil appears, or tap the name on a phone. Enter or clicking away saves, Escape cancels — no trip through the history list or the `⋯` menu.

### Changed

- **Conversation names, pinned and archived projects now live in `~/.grok/client-state/`** instead of inside VS Code. Nothing changes for you — your existing names, pins and archives move across on first launch and keep working — but they are now readable files rather than editor-private storage, so they can follow you to other Grok clients on the same machine. One visible consequence if you use **multiple VS Code profiles**: those profiles previously kept separate names and pins, and now share one set.

### Fixed

- **A question from Grok always offers a free-text answer** ([#85](https://github.com/phuryn/grok-build-vscode/issues/85)). "Other" only appeared when Grok itself supplied that choice, which it usually doesn't — so there was no way to answer anything the listed options didn't cover.
- **A long command no longer swallows the chat** ([#71](https://github.com/phuryn/grok-build-vscode/issues/71), [#92](https://github.com/phuryn/grok-build-vscode/issues/92)). The six-line limit counted line breaks rather than the lines you actually see, so a few very long lines filled the bubble regardless — and the permission card showed the whole command with no limit at all. Both are bounded by what is drawn now, with **View all** for the rest, and nothing gained a scrollbar of its own.
- **"View all" opens a command in its own language** ([#71](https://github.com/phuryn/grok-build-vscode/issues/71)). A Python command was always opened as a shell script; VS Code detects it now.
- **"Scroll to bottom" stops reappearing while you are already at the bottom** ([#92](https://github.com/phuryn/grok-build-vscode/issues/92)). Tool details growing above the view made the browser adjust the scroll position itself, which read as though you had scrolled away — the more the UI is scaled up, the more often it happened.
- **An unsent draft no longer gains a copy of itself** every time you leave a conversation and come back. Pulling a message back to the composer with **Edit** was recorded as part of the conversation, so re-opening it did the same thing again — and again.
- **The project you are working in can be folded** in AFK Pilot's project rail. It was held open so a fold could never hide where you are; now it re-opens only when a conversation actually moves into it, so folding the one you are in sticks.
- **Rewind no longer states a file count it can't stand behind.** The CLI can report a file it created but left on disk, so the message says what was rolled back and warns that anything created after that point may remain.
- **The panel wastes less width in VS Code.** The gutter that suits a browser tab is a visible slice of a narrow sidebar, so the desk gets its own — and the conversation's name lines up with the messages under it.
- **"Scroll to bottom" stops going see-through when you hover it.** It borrowed a colour themes intend as a tint over a toolbar, not as a background of its own, so on many themes the conversation showed through the button.
- **`Expand tool details` is documented as it behaves.** It has opened tool groups since 1.5.10; the README and the setting description still described the older behaviour.

## 3.0.1 — 2026-08-05

### Fixed

- **History filled up with "Untitled" conversations that would not open.** Sessions you never typed into were being left on disk — one for every window you opened on a project and closed again without asking anything. Nothing removed them, and some the CLI cannot load at all, so clicking one appeared to do nothing. They are cleaned up now, at startup and whenever you start or open a conversation. Anything you renamed, pinned, or actually used is left alone. ([#97](https://github.com/phuryn/grok-build-vscode/issues/97))
- **A conversation you have not renamed now shows the title Grok gave it** — the same one `grok sessions list` shows — instead of the first 50 characters of whatever you happened to type first. Your own renames still win, and names you have already given are untouched. ([#96](https://github.com/phuryn/grok-build-vscode/issues/96))

## 3.0.0 — 2026-08-05

### Added

- **A projects rail in AFK Pilot.** Every project with Grok history down the left, each showing its newest conversations, with your pinned conversations lifted above them across all projects and a search that filters both. You can start a new session in any project without switching to it first, and rename, delete or clear history from the row itself. On a phone it is a drawer behind the handle in the header.
- **Archived projects.** Put a project away from its `⋯` menu, and anything untouched for 30 days goes there on its own — into a folded section that stays out of your way. Nothing is lost: an archived project still works, and starting or continuing a conversation in one brings it back. The three most recent projects are never archived automatically, so the list can't empty itself out.
- **You can delete the conversation you have open**, in VS Code and in AFK Pilot. It closes and a new one starts in the same project.

### Changed

- **AFK Pilot's toolbar moved into the conversation.** The header names the conversation and its project, with Session history and New session beside it; the project controls live in the rail instead. Projects are ordered by their newest conversation rather than by when their folder was last written to, so clearing a project's history no longer moves it to the top.

### Fixed

- **A conversation could be wedged shut by a Stop that never landed.** If the CLI ignored a stop request, the turn never ended, and from then on every message you sent turned into a queued message that could never be sent — only reloading the window cured it. A stop that goes unanswered for ten seconds now restarts the CLI, keeping the conversation, rather than leaving it stuck.
- **A message sent while Grok was working appeared twice**, once as your bubble and once as the queued block.
- **Renaming, deleting and clearing history now work in a project you have not switched to**, instead of being refused — and clearing another project's history shows the result there rather than writing a line into whatever conversation you happen to be reading.

---

## 2.3.1 — 2026-08-02

### Changed

- **Dictation inserts where your cursor is** instead of always appending to the end, and replaces the text you had selected — so you can pause, correct a sentence in the middle, and carry on in place. Authored by [@tarcisiomiranda](https://github.com/tarcisiomiranda) in [#72](https://github.com/phuryn/grok-build-vscode/pull/72), co-authored here; it was ported onto the current voice transport rather than merged, because the branch predated the shared-PCM rewrite.
- **Clicking Send or Queue now turns the microphone off** and sends exactly the text you can see. A transcript still in flight can no longer refill the composer you just cleared. Saying **"grok send"** still submits hands-free and keeps listening — that flow is unchanged on purpose.

### Fixed

- **Dictation could wipe a draft you had already typed.** The composer position was only remembered when the extension believed voice was configured, but recording is the host's call — so when the two disagreed, the first words transcribed replaced everything in the box.

---

## 2.3.0 — 2026-08-01

### Added

- **You can see what you attached** ([#88](https://github.com/phuryn/grok-build-vscode/issues/88)). Images preview as thumbnails in the composer and in the conversation itself, in VS Code and in AFK Pilot, live and after a restore. Click or tap one to open it full size — on a phone that version is fetched on demand, so it arrives a moment after the preview instead of being carried around with every conversation. Photos work, not just screenshots: JPEG is decoded and downscaled on your own machine.
- **What a conversation cost.** A running total per conversation, taken from what the CLI reports and shown only when the whole conversation can be accounted for — a partial figure is worse than none.
- **AFK Pilot can read a shorter, speech-friendly version of each reply** ([#94](https://github.com/phuryn/grok-build-vscode/issues/94)), matching the switch VS Code already had. Each browser keeps its own preference.

### Changed

- **"Summarize before speaking" is now "Read simplified summaries", and defaults on.** The setting key is unchanged. If the summary fails or never arrives, the original reply is spoken rather than nothing.
- **Switching repository lands somewhere predictable** — that repository's newest conversation, or a new one if it has none — and says "Loading conversation" while it does, with the switcher held until it finishes.

### Fixed

- **Opening an older conversation from history no longer re-types itself** ([#93](https://github.com/phuryn/grok-build-vscode/issues/93)). It arrives in one update, as a reconnect already did.
- **The scrollbar reaches the bottom with "Expand tool detail" on** ([#92](https://github.com/phuryn/grok-build-vscode/issues/92)), and a clipped command can be revealed by tapping on a touch screen.
- **A phone no longer bounces between two repositories.** Reconnecting — which happens every time a phone tab goes to the background — re-asserted a repository that disagreed with the conversation it then restored, so the view flipped back and forth.
- **An attachment can no longer arrive in the wrong conversation.** If a phone reconnected while an image was still being written to disk, that image could land in whichever conversation VS Code happened to be showing.
- **Reading replies aloud no longer stops after switching conversation** on a phone.

---

## 2.2.0 — 2026-07-31

### Changed

- **Plan mode now uses the CLI's own approve/reject, instead of a workaround.** Older Grok Build CLIs treated *any* answer to a plan card as approval, so the extension shipped a hidden instruction message teaching the model to read your real verdict from a follow-up, and cancelled the planning turn to re-drive the work itself. The CLI fixed that, so all of it is gone. **Approve & implement** now continues straight into the work in the same turn rather than starting a second one, and **Keep planning** leaves Grok planning — sometimes it revises immediately, sometimes it waits for you to say what to change. A comment you attach to a verdict still reaches Grok *before* it starts implementing.
- **Plan mode needs Grok Build CLI 0.2.117 or newer.** Updating the extension updates the CLI on your next session. If it can't be updated — or its version can't be read — Plan is shown disabled with the reason, while Agent and Auto-accept carry on working. That's deliberate: the verdict handling above isn't safe on an older CLI.

### Fixed

- **A conversation opened on your phone no longer re-types itself.** Mobile browsers discard a backgrounded tab, so coming back to AFK Pilot rebuilt the conversation one message at a time. It now arrives in a single update, showing your recent exchanges. Opening an *older* session from the history list still streams — that one is next.
- **Grok Build CLI installs that resolve to a `grok.cmd` shim** (common on Windows) failed the version read, which in turn disabled Plan mode.
- **Conversations recorded by earlier versions still restore cleanly.** They contain the old hidden instruction message; it stays hidden, and plan cards stay where they belong.

---

## 2.1.1 — 2026-07-31

### Added

- **Custom voice keyterms** ([#73](https://github.com/phuryn/grok-build-vscode/issues/73)). `grok.voiceKeyterms` biases dictation toward your own vocabulary — cmdlets, hooks, internal package names — with User and Workspace scope. `grok.voiceLanguage` additionally formats spoken numbers, currencies and units.

### Fixed

- **Plan mode no longer refuses harmless exploration** ([#89](https://github.com/phuryn/grok-build-vscode/issues/89), [#91](https://github.com/phuryn/grok-build-vscode/issues/91)). Inspection commands — `file`, `ls`, `sips -g`, `git log … 2>$null`, read-only PowerShell conditionals — run while planning again, and answering a question card no longer reports "approve the plan first".
- **Security: plan mode could be bypassed, letting an agent change your workspace before you approved a plan.** Three routes: a parenthesised subexpression behind an allowlisted command (`echo (Set-Content …)`), agent-supplied environment overrides (`NODE_OPTIONS` on the allowlisted `node --version`), and a plan-file exemption that let any mutating command ride along with a plan write. Affects earlier releases — update when convenient.
- **Resumed conversations showed the time you opened them** ([#87](https://github.com/phuryn/grok-build-vscode/issues/87)) rather than when the messages were written.
- **A device revoked from the web left VS Code claiming it was still linked**, with no route out of the state. It now unlinks itself and offers to link again.
- **A prompt queued from a phone could be lost** when the send that consumed it failed — it is now kept and retried once the problem is cleared.

### Changed

- The device commands are now **AFK Pilot: Link this device** and **AFK Pilot: Unlink this device**, matching the product name.
- "Summarize before speaking" follows "Read replies aloud": switched off and disabled while replies aren't being spoken, so it can't silently bill an API call later.

---

## 2.1.0 — 2026-07-30

### Added

- **Voice input from AFK Pilot.** Dictate on your phone: the audio streams to your machine, which transcribes it with xAI speech-to-text and puts the text in the composer. End with "grok send" to submit hands-free.
- **Every browser tab is its own conversation, with its own repository.** Open several tabs against one linked machine, pick a different repo in each, and they stay independent across reloads, reconnects and phone tab-discards.
- **The same conversation can be open in VS Code and the browser at once**, live in both — start at the desk, carry on from the phone, switch back whenever. A tab that arrives with nothing of its own now continues what the desk is showing, instead of opening an empty session.
- **"Continue remotely" is one tap** from the chat toolbar on a linked machine, and *Add document*/*Add photo* now sit behind a phone-friendly picker.
- **"Other" answers take free text** ([#85](https://github.com/phuryn/grok-build-vscode/issues/85)), macOS gets Emacs-style `Ctrl+F`/`Ctrl+P` composer navigation ([#84](https://github.com/phuryn/grok-build-vscode/issues/84)), and a still-processing sound cue plus an opt-in "summarize before speaking" join the audio settings ([#78](https://github.com/phuryn/grok-build-vscode/issues/78)).

### Fixed

- **Security: a linked remote device could delete directories outside the session store.** A crafted session id (e.g. `../..`) passed through `deleteSession` without validation, so a remote client could recursively remove paths outside `~/.grok`. Session ids are now validated at the wire boundary *and* again before any filesystem operation. Affects earlier releases with Remote Control linked — update when convenient.
- **Expanding a Thinking block could land your click on "No, and tell Grok…"** ([#76](https://github.com/phuryn/grok-build-vscode/issues/76)) — the permission card's scroll no longer moves the buttons out from under the pointer.
- **Messages sent from a phone appear immediately** instead of vanishing until the round trip completes, which on a weak connection made a send look lost.
- **The gear no longer offers "Sign in (link this device)" before it knows the answer** — an already-linked machine could be invited to re-link itself during startup.

---

## 2.0.10 — 2026-07-27

### Added

- **Read completed replies aloud.** A new toggle (gear → Config & debug) speaks each finished reply via speech synthesis, skipping code blocks — separate on/off state for VS Code and for AFK Pilot.

### Fixed

- **AFK Pilot's text size no longer follows VS Code's own chat zoom.** The two are meant to be fully independent; changing the desktop zoom while a device was linked could silently affect AFK Pilot's own scale too.
- **Picking a different repository from AFK Pilot could get stuck showing the old one.** A live, not-yet-saved-to-disk session from whichever repository you'd been in could leak into the newly selected repository's history and be mistaken for "already open," so the screen sometimes never switched over.

---

## 2.0.9 — 2026-07-27

### Added

- **Attach documents from AFK Pilot.** The remote **+** picker gains *Add document* next to *Add photo* — `.md`, `.txt`, `.pdf`, `.csv`, `.xlsx`, and `.docx` (up to 20 MiB) attach as an explicit path chip, exactly like a local drag-and-drop, so Grok reads the file with its own tools. Linked devices on an older release simply don't see the option.

### Fixed

- **Security: a linked remote device could reference files outside your workspace via an `@`-mention.** Selecting a mention result resolved the picked path by joining it to the workspace root with no containment check, so a crafted path from a remote client could point outside the workspace and have its contents attached to the next message. Remote mentions are now resolved exclusively against the host's own indexed file catalog — the same list the autocomplete popup offered — never against an arbitrary path. Present since `@`-mention shipped (v1.7.5); if you use Remote Control (AFK Pilot), update when convenient.

---

## 2.0.8 — 2026-07-26

### Fixed

- **Long command output and diffs no longer scroll inside a small box** ([#71](https://github.com/phuryn/grok-build-vscode/issues/71)). A command's captured output and an edit's inline diff now show a short preview that grows **inline** — *View all* / *Show more* — so the page scrolls normally instead of trapping you in a nested scrollbar. On a linked device, where there's no editor to open the full text, both expand in place.
- **Permission-card keyboard polish** ([#68](https://github.com/phuryn/grok-build-vscode/issues/68)): the option with keyboard focus now shows a clear outline, and answering a card returns focus to the composer.

---

## 2.0.7 — 2026-07-26

### Fixed

- **Switching repository from your phone no longer changes what VS Code shows.** The choice is shared across your remote devices on purpose — that's the point of it — but VS Code has no repository picker, so it now stays on the workspace you have open: its history list keeps showing that project's sessions, and *New session* starts there. Previously a phone switching projects silently re-scoped the list and pointed *New session* at a different checkout.

---

## 2.0.6 — 2026-07-26

### Fixed

- **Worktree sessions are back in their repository's history** ([2.0.5](#205--2026-07-26) regression). They were matched to their parent by comparing the repository's *git root* against the folder open in VS Code — the same path in the usual case, but not when you open a *subdirectory* of a repository, and then those sessions vanished from the list. The parent repository now lists every worktree session again, as it did before 2.0.5.
- **A worktree opened directly as your workspace is now a repository in its own right.** It was excluded from the picker as "not a repository you choose between", which left *Clear all history* pointing at an entry that wasn't in the list — so it silently did nothing after you confirmed it.

---

## 2.0.5 — 2026-07-26

### Added

- **Switch repositories from a linked AFK Pilot device.** The chat header on the web client gains a repo chip listing every project Grok has sessions for — pick one to browse its history, pin the ones you reach for, then *New session* to start Grok there. A project's worktrees come with it instead of appearing as separate entries. The chip is remote-only: in VS Code the window already *is* the repository.

### Fixed

- **Re-linking a machine no longer costs you a device slot.** Linking was tracked per link rather than per machine, so re-pairing after a reinstall or a failed connection added a *second* device and could push you past your device limit — for hardware you already had. A re-link now supersedes that machine's previous entry.

---

## 2.0.4 — 2026-07-26

### Fixed

- **The native diff editor shows the whole file**, opened on the first changed line, instead of a context-free preview of only the replaced lines ([#66](https://github.com/phuryn/grok-build-vscode/issues/66)). Grok never sends the file itself, so both sides are reconstructed from the copy on disk plus its per-site line metadata — anchored per site, so a repeated token can't become a phantom change. An unreadable, oversized, or since-modified file falls back to the previous region-only diff. Thanks to [@padixa](https://github.com/padixa) for the report and the follow-up that scoped it.

---

## 2.0.3 — 2026-07-26

### Added

- **Edit a sent message** — hover your latest message → *Edit*. It removes that turn (restoring any files it changed) and puts the text back in the composer so you can fix it and send again. The exact complement of Rewind, which is offered on every earlier message. ([#56](https://github.com/phuryn/grok-build-vscode/issues/56))
- **Rewind now returns the message's text to the composer** too — it always deleted that message, so it no longer discards what you wrote.
- **Keyboard on permission cards** ([#68](https://github.com/phuryn/grok-build-vscode/issues/68)): *Allow once* is ordered first and takes focus when the composer is idle, so Enter approves. Arrows move between options, Escape returns to the composer without answering, and typing any character jumps to the composer instead of pressing a button. A keystroke never selects *Allow always*.

### Fixed

- **Turning off the active-file context chip is now remembered** ([#67](https://github.com/phuryn/grok-build-vscode/issues/67)). The chip is rebuilt whenever you switch files, which silently re-enabled it — so dismissing it was futile. The eye-off choice now persists across file switches and restarts.
- **Rewind discarded one turn too many.** Grok's rewind removes the message it targets, not just what follows; the confirmation said the opposite. Both the wording and the targeting are corrected, so Rewind and Edit now remove exactly the turns they name.
- **Rewind left stale plan and permission cards behind.** Those cards are stored by the extension, not by Grok, so rewinding the conversation stranded the ones belonging to deleted turns — they reappeared at the bottom of the restored chat. Both actions now drop them.
- **Plan snapshot files no longer pile up.** Reopening a session re-wrote a fresh copy of every saved plan, so one session accumulated 13 identical files. Snapshots are now named by their content and reused, and a session's snapshots are deleted with the session.
- **Rewinding now refunds the discarded turns' tokens.** The session billing total counted turns that no longer exist. Usage is recorded per turn, so the total is recomputed from what survives. (Sessions from before this change keep their existing total — there's nothing stored to subtract.)
- **Rewind and Edit no longer reload the conversation.** They deleted the whole chat, showed the welcome screen and re-rendered every message; now only the removed turns disappear.
- **Confirmations for Rewind/Edit are now in-chat**, like every other destructive confirm — no native VS Code modal.
- **No confirmation dialog unless code will be reverted.** A conversation-only rewind or edit just happens — the message goes straight back to the composer. Turns that changed files on disk still ask, since that part cannot be undone.
- **Steered messages no longer break Rewind and Edit.** A message sent mid-turn isn't a separate prompt and has no restore point; counting it shifted every later message by one, so Rewind targeted the wrong turn (reverting the wrong files) and Edit failed. Steered messages are now excluded and offer neither action.

### Changed

- Gear → Remote Control: *Your AFK Pilot account* → *Your account*.

---

## 2.0.2 — 2026-07-25

### Fixed

- **Files missing from the composer's `@` autocomplete** in large workspaces ([#69](https://github.com/phuryn/grok-build-vscode/issues/69)). The file index was capped at 5000 entries, and past that cap VS Code returns an arbitrary subset — so real source files could be absent while less relevant ones still showed. Any file open as a tab is now always mentionable, and the new `grok.mentionIndexLimit` setting raises the cap for big repos. Thanks to [@datvm](https://github.com/datvm) for the diagnosis and the fix ([#70](https://github.com/phuryn/grok-build-vscode/pull/70)).

---

## 2.0.1 — 2026-07-25

### Added

- **Keep this machine awake while an [AFK Pilot](https://afkpilot.com) device is linked**, so a turn you started from your phone isn't cut off by idle sleep — `caffeinate` on macOS, `SetThreadExecutionState` on Windows, `systemd-inhibit` on Linux. Only system sleep is blocked (the display still sleeps), the lock is released the moment you sign out, and it never survives closing VS Code. Turn it off with `grok.remote.keepAwake`. A closed laptop lid still suspends on every OS.

---

## 2.0.0 — 2026-07-25

The extension pairs with **[AFK Pilot](https://afkpilot.com)** — a companion web client that brings your Grok sessions to your phone or any browser — and moves to a Fair Source license.

### Added

- **Remote control via [AFK Pilot](https://afkpilot.com)** — gear → *Remote Control* → **Sign in (link this device)** pairs this machine with the AFK Pilot web client: follow running turns, approve permissions, answer questions, and send or steer messages from a phone or any browser while away from your desk. The extension dials out to the service (no inbound port); **Sign out** unlinks the device here and revokes it on your account. The experimental `grok.remoteControl.relayUrl` setting is gone — pairing is one click now.
- **Touch-ready chat UI** — real tap targets on touch screens, always-visible actions on history rows / images / equations / diagrams (previously hover-only), roomier question and permission cards, and in-browser PNG download for generated images, math, and Mermaid diagrams. A resize (e.g. the mobile keyboard collapsing) no longer yanks the chat to the bottom.
- ` ```math ` / ` ```latex ` / ` ```tex ` code fences render as display equations, like ` ```mermaid ` already did for diagrams.

### Changed

- **License: MIT → FSL-1.1-MIT (Fair Source).** Free to use, modify, and redistribute for any purpose except a competing commercial product or service; each release automatically becomes plain **MIT two years after publication**. Versions up to and including 1.8.1 were published under MIT and remain MIT. ([LICENSE](LICENSE))
- **Destructive confirmations are now in-chat dialogs** (delete session, clear all history, apply/remove worktree, remote sign-out) instead of native VS Code modals, so they behave identically in the sidebar and the AFK Pilot browser client.
- Card titles render in the UI font instead of the editor's monospace.

---

Older releases (before 2.0.0): see [docs/CHANGELOG-ARCHIVE.md](docs/CHANGELOG-ARCHIVE.md).
