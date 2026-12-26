# Signing agents in

AFK Pilot runs each vendor's own agent, so you sign in to each one with your own
account or key. You can connect one agent or all seven.

## Connect an agent

1. Open Settings → **Providers** and find the agent.
2. If its program is missing, install it from the same place. Claude Code is the
   exception: install Anthropic's `claude` program yourself first.
3. Press **Connect** or **Sign in** and follow the card.

To open Settings, press the gear below the project list. In VS Code, press **+** in
the message box, then **Settings**.

If you already use that agent in a terminal and you are signed in there, AFK Pilot
uses that sign-in and nothing opens.

| Agent | At the computer | From a phone or browser |
|---|---|---|
| Grok Build | A terminal opens and runs `grok login`, which opens your browser | Open the link and confirm the short code |
| Codex | A terminal opens and runs `codex login`, which opens your browser | Open the link and enter the short code. Turn on device codes first, see below |
| Claude Code | A terminal opens and runs `claude auth login`, which opens your browser | Open the link, sign in, and paste the code that Anthropic shows into the card |
| Muse Code | The card shows a link and a code | The same. Muse must already be installed on the computer |
| Antigravity | **Sign in with Google** opens your browser, or paste a Gemini API key | Paste a Gemini API key. On a cloud machine you can also sign in with Google and paste the code back. On your own computer, the phone can use a Google sign-in that is already there |
| DeepSeek | Paste a DeepSeek API key | Paste a DeepSeek API key |
| Mistral Vibe (experimental) | Opens Mistral's page | Open the link and confirm the code |

The agent always runs on the computer, and the sign-in is saved there. Nothing is
saved in the phone's browser. A key that you paste on the phone goes to the
computer's secure storage, and no screen shows it again.

### Codex from a phone: turn on device codes

OpenAI has this off for every account. In ChatGPT, go to Settings →
[Security](https://chatgpt.com/#settings/Security) and turn on the setting for
device codes, at the bottom of the page. In a workspace account, an admin may have
to allow it. OpenAI then shows a security warning during the sign-in. That is
expected when you started the sign-in yourself.

### GitHub

GitHub is a row in Settings → Providers too. AFK Pilot uses it to clone private
repositories and to create pull requests. Connect it with the GitHub CLI (`gh`) or
paste a token, which AFK Pilot hands to `gh` and doesn't keep.

If `GH_TOKEN` or `GITHUB_TOKEN` is set on that computer, `gh` uses it, and pasting
another token is refused.

## Sign in from a terminal without a browser

Use this for a machine that you only reach over SSH.

| Agent | Command | Then |
|---|---|---|
| Grok Build | `grok login --device-auth` | Open the link on any device and enter the code |
| Codex | `codex login --device-auth` | The same. Turn on device codes first, see above |
| Claude Code | `claude auth login` | Open the link on any device, sign in, and paste the code back |

If your version doesn't know the flag, update that agent first. Codex 0.177.3 has
it and 0.149.0 did not.

You can also use an API key:

- **Grok:** set `XAI_API_KEY`. A saved Grok sign-in wins over the key, so run
  `grok logout` first. AFK Pilot tells you when this happens.
- **Codex:** `printenv OPENAI_API_KEY | codex login --with-api-key`.
- **Claude Code:** set `ANTHROPIC_API_KEY`. Anthropic bills it separately from a
  Claude subscription.
- **Mistral Vibe:** set `MISTRAL_API_KEY`. The row in Settings then says that the
  key is in use.

Don't copy a Claude sign-in from one machine to another. Anthropic requires that the
sign-in is completed through its own page, on the machine where Claude Code runs.

## Where the sign-in is saved

Keep these files private. If someone copies them, they can use your account.

| Agent | Place | To move it |
|---|---|---|
| Grok Build | `~/.grok/auth.json` | `GROK_HOME` |
| Codex | `~/.codex/auth.json` | `CODEX_HOME` |
| Claude Code | `~/.claude/` or the system keychain | |
| Muse Code | `~/.config/muse/auth.json` | |
| Antigravity | Google sign-in: with Google's `agy` program. Gemini key: AFK Pilot's secure storage | |
| DeepSeek | AFK Pilot's secure storage | |
| Mistral Vibe | With Vibe itself: the system keychain, or a file on a cloud machine | |

AFK Pilot doesn't send any of these to its own service. It uses the Grok sign-in for
two voice features when you haven't set another key:
[dictation with xAI](voice-setup.md#1-authentication) and shorter spoken replies. See
[Privacy](privacy.md).

## Sign out

- **Settings → Providers → Disconnect** turns the agent off in AFK Pilot. The agent
  stays signed in, so your terminal keeps working and **Connect** turns it back on.
- **AFK Pilot: Log Out**, in the VS Code Command Palette, signs the agent itself
  out. Use it to switch accounts. In a terminal, `grok logout`, `codex logout` and
  `claude auth logout` do the same.
- **On a cloud machine** the button says **Sign out**. It signs the agent out or
  deletes the saved key, because nobody else will clear that machine.

From a phone you can disconnect Antigravity, DeepSeek and Mistral Vibe. Disconnect
the other agents at the computer.

## For contributors

- `device-login.ts` holds the command for each agent and the text for each failure.
  It doesn't check version numbers: it runs the command and reads the answer, so an
  agent that gains the flag works without an update here.
- Grok, Codex and Muse poll until you confirm. Claude Code waits for a pasted code
  (`needsCode`), and so does Antigravity on a cloud machine (`agy acp --login`).
- Antigravity, DeepSeek and Mistral Vibe advertise `remoteSetup` on their
  `providerState` rows. Older hosts don't, and the phone then keeps the instructions
  for the computer.
- Signing in is `"full"` in [`src/remote-policy.ts`](../src/remote-policy.ts), and
  signing out is `host-local` except on a cloud machine. Connecting adds an option.
  Signing out takes one away from every other window and terminal at once.
- `claude setup-token` is a different command. It prints nothing on a pipe, so AFK
  Pilot doesn't use it.
