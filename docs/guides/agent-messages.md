# Let your agents message each other

You have two chats open, and one agent changed something that the other one needs
to know. Ask it to tell the other chat. The chats can use different agents, and they
can be on different computers.

If you want an agent to do a task and bring the result back to this chat, use
[a subagent](run-another-agent.md) instead.

## What you need

- **Two chats that are loaded.** A chat is loaded while it is open or working,
  and for up to an hour after you last used it. AFK Pilot keeps about eight chats
  loaded. Open an older chat once to load it again.
- **For another computer:** both computers linked to the same AFK Pilot account
  ([how to link](phone.md#link-your-computer)), switched on, connected, and on
  AFK Pilot 4.17.26 or later. A cloud machine counts as a computer.
- **For Muse Code:** version 1.4.25 or later, with **Trust workspaces** on, which
  is its default.

It works in Knowledge work and in Coding.

## Try it

1. Open both chats. Give them clear names, so that the agent finds the right one.
2. In the first chat, say what to pass on, and to which chat:

   > Tell the Codex chat "Checkout totals" that the discount field is now called
   > promoCode.

   If you aren't sure what is loaded, ask: "List my live conversations."
3. The first chat shows a line that starts with **Messaged**. Open it to read
   what the agent wrote and to see if it arrived.

   ![A Claude chat with the line Messaged Checkout totals, opened to show the text it sent to Codex](../screenshots/agent_message_sent.webp)

4. The other chat shows **Received a message from** and starts to work on it. If
   it is busy, the message waits for its turn, after anything you queued there.

An answer comes back to the first chat as a new message, and that agent carries on
by itself.

Another one to try, for a review between two chats that know different things:

> Ask the Claude chat "Payments" how it handles a failed card, then use the same
> wording here.

## What a message can and can't do

- The other agent is told that an agent wrote it, not you.
- That chat keeps its own mode. If it asks you before it runs a command, it still
  asks.
- A message can't answer a question or approve anything for you.
- It is text, up to 8,000 characters. An agent on another computer can't see your
  files, so push them with Git first.
- After three messages in a row with nothing from you, the next one waits. The
  chat says **Waiting for you**. Press **Run message** or **Dismiss**. Sending
  your own message also starts the count again. Without this, two agents could go on
  answering each other and use up your limits.

Messages between computers are encrypted from one computer to the other. The
[privacy page](../privacy.md#remote-control-afk-pilot) says what the server in
between can see.

## If it doesn't work

- **The agent can't find the chat.** Open that chat once, then ask again. In VS
  Code, an agent sees the chats of its own window, not those of another VS Code
  window on the same computer.
- **Chats on the other computer are missing.** Look in
  [your dashboard](https://afkpilot.com/dashboard). If the computer is marked
  **Offline**, open AFK Pilot there. In VS Code, open the AFK Pilot panel once
  after you start VS Code.
- **The line has a clock.** The message waits for you in the other chat. Open it
  and press **Run message**.
- **The line has a red ✕.** The message was not delivered. The chat was closed, or
  it already has five messages waiting. A chat that you continued with another
  agent can't receive messages: use the newer chat.
- **The agent says delivery is unknown.** The other computer didn't answer in time.
  Look at that chat before you send it again, because it may have arrived.
- **A cloud machine refuses messages** while it installs an update. Try again a
  few minutes later.
