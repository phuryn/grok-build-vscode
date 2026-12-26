# AFK Pilot documentation

New here? [Install AFK Pilot and connect an agent](../README.md#install), then pick a
guide by what you want to do.

## Guides

**Get more from your agents**

- [Let one agent review or build for another](guides/run-another-agent.md). Codex
  reviews what Claude wrote, or Mistral writes the tests, in the same chat.
- [Teach your agents to research, review, test and ship](guides/product-engineering-skills.md)
  with the Product Engineering skills.
- [Pass a message from one chat to another](guides/agent-messages.md), also to a
  chat on another computer.
- [Give a chat its own copy of the project](guides/worktrees.md), so that a risky
  change can't touch your files.
- [Run a prompt every morning, or every hour](guides/routines.md).

**Work from anywhere**

- [Follow and steer your agents from your phone](guides/phone.md).
- [Talk instead of typing](voice-setup.md).

**Set things up**

- [Sign in to each agent](provider-login.md), at the computer, from a phone, or on a
  machine without a browser.
- [Add, clone and organize projects](projects.md).
- [Get the desktop app](desktop.md), for working without an editor.
- [Install from the command line or from source](INSTALL.md).

## Look something up

- [Features, settings and commands](../README.md#features--capabilities)
- [Slash commands in Grok Build](SLASH-COMMANDS.md)
- [Tips on the empty screen](empty-state-tips.md): what the app suggests, and when
- [Privacy](privacy.md): what leaves your computer, and what never does
- [Changelog](../CHANGELOG.md), and the [archive](CHANGELOG-ARCHIVE.md) before 2.0.0
- [Licence and third-party notices](attribution.md)

## For contributors

- [Development](development.md): build, test and repo conventions
- [Architecture](architecture.md): how the VS Code and desktop clients are put
  together
- [Subagents and workflows](subagents-and-workflows.md): what each agent sends, and
  why the cards look the way they do
- [Cloud environments](cloud-environments.md): what the host does differently on a
  cloud machine
- [Desktop update spec](desktop-update-spec.md): the update and feed contract

`internal/` is about our work with the Grok CLI and the release machinery. It is
public, but not written for users.

- [ACP feedback](internal/ACP-feedback.md): open friction, sent upstream
- [ACP feedback archive](internal/ACP-feedback-through-0.2.112.md): the 0.2.x record
- [ACP next steps](internal/ACP-next-steps.md): what checking again would unlock
