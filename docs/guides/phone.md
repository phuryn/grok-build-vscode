# Follow and steer your agents from your phone

Start a job at your computer, then leave. On your phone you see the same chat, live.
You can read along, answer questions, approve commands, correct the agent and start
new work. The agent keeps running on your computer.

## What you need

- **AFK Pilot on your computer**, in VS Code or as the desktop app, with one
  connected agent.
- **An AFK Pilot account.** You make it when you link the computer.
- **A phone or any browser.** AFK Pilot has a phone app:
  [afkpilot.com/mobile](https://afkpilot.com/mobile). A browser on the phone works
  too.

## Link your computer

You do this once for each computer.

1. Press the **phone button** in the top bar of the chat (its name is **Remote
   control**).
2. Choose **Sign in and link this machine**. Your browser opens a page on
   afkpilot.com.
3. Sign in. Check that the code on the page is the one that your computer shows,
   then press **Approve device**.

## Open a chat on your phone

1. On the computer, open the chat you want and press the phone button again.
2. Scan the code with your phone's camera, and sign in with the same account.

Your phone opens that chat. Later you don't need the code: open
[afkpilot.com/dashboard](https://afkpilot.com/dashboard) on your phone and choose
your computer.

## Follow, answer and approve

<img src="../screenshots/phone_approval.webp" width="280" align="right" alt="A chat on a phone: the agent asks to run npm test, with Yes and No below">

- **Read along.** Replies, commands and changed files appear while the agent works.
- **Approve or refuse.** When the agent wants to run a command or edit a file, the
  card says **Waiting for you**. The buttons are the same as on the computer.
- **See what is running.** The panel above the message box lists commands,
  workflows and subagents that are still working, with **Stop** where the agent
  allows it.
- **Find the chat that needs you.** Open the list with the button at the top left.
  A yellow dot means that a chat waits for you. Blue is working, green is finished,
  red ended with an error. **Projects** and **Chats in this project** hide automated Claude Code,
  Codex and Grok runs unless they’re open, pinned or renamed. A link still opens
  a hidden chat. **Clear all history** keeps hidden automated runs.
- **Check the work.** The button at the top right opens **Files** and, in Coding,
  **Changes**. In Changes you can read each diff, then press
  **Commit and push**. A `.env` file shows no diff, so that its values stay hidden.
  A line above the button says when the commit would include one.

The Android app can alert you when an agent needs you, finishes or fails. It needs
AFK Pilot 5.4.0 or later on your computer. Alerts are
off until you turn them on in the app, in **Settings → Notifications**. A page open in
a browser sends no alerts: open it to see if something waits for you.

## Correct the agent while it works

Type and send. You don't have to stop it first. With **Steer by default** on, which
is how it starts, your message goes into the work that is running. Try:

> Don't change the public API. Fix it inside the function.

The chat shows if the agent took the message, or if it waits for the next turn. To
make a waiting message go in now, press **Steer** on it. DeepSeek and Mistral Vibe
can't take a message while they work: it waits, or you press **Stop and send**.

To let your messages wait until the agent is done, turn **Steer by default** off in
Settings → General. You can close the page after you send. A queued message goes
out without it.

## Start something new

- Open **⋯** and choose **Chats in this project** to search the current project’s chats.
- Choose **New chat** in the same menu to start one. Before the first message
  you can choose the project, the agent and its model.
- **A photo or a file:** the **+** button. Take a picture of a drawing or an error
  on another screen and ask about it.
- **Your voice:** the microphone, when
  [voice is set up](../voice-setup.md) on the computer.
- **More agents:** Settings → Providers. You sign in on your phone and the agent
  runs on the computer.
- **A schedule:** Settings → [Routines](routines.md).

## Keep the computer reachable

- Leave AFK Pilot open. On Windows and Linux the desktop app keeps running in the
  tray when you close its window. On a Mac, closing the window quits it.
- While it is linked, AFK Pilot keeps the computer from going to sleep by itself. A
  laptop can still sleep when you close the lid.
- After you start VS Code, open the AFK Pilot panel once. Until then your phone
  can't reach it.

## What only the computer can do

Linking another computer, adding a folder with the folder picker, signing an agent
out, and starting a [worktree](worktrees.md) chat when VS Code runs the agent. On a
cloud machine you can sign agents out from the phone.

## If it doesn't work

- **The computer says Offline.** See
  [Keep the computer reachable](#keep-the-computer-reachable).
- **"Another window on this computer is connected to AFK Pilot."** Only one window
  at a time holds the link. Use the phone button in that window, or close it.
- **You sent a message while the computer was away.** It waits at the bottom of the
  chat, with **Cancel**, and goes out once when the computer is back. If it comes
  back to the message box with "Delivery wasn't confirmed", check the chat before
  you send it again.
- **An old chat shows only the last messages.** A phone gets the last ten messages
  you sent and everything after them. The computer has the whole chat.
- **A switch in Settings can't be changed.** Update AFK Pilot on the computer.

What the server in between can see, and how messages are encrypted:
[Privacy](../privacy.md#remote-control-afk-pilot).
