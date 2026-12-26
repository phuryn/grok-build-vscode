# Install from the command line or from source

Most people don't need this page. Install AFK Pilot from the Extensions view of your
editor, open it, and it asks which agent to connect. The
[README](../README.md#install) has the steps. For the app without an editor, see
[Desktop app](desktop.md).

## Install the extension from the command line

```bash
code --install-extension PawelHuryn.grok-vscode-phuryn
```

Use `cursor` instead of `code` for Cursor.

## Install the agents yourself

AFK Pilot installs every agent for you except Claude Code. You can also install them
yourself, for example Grok Build:

macOS, Linux and WSL:

```bash
curl -fsSL https://x.ai/cli/install.sh | bash
grok login
```

Windows (PowerShell):

```powershell
irm https://x.ai/cli/install.ps1 | iex
grok login
```

`grok login` opens your browser. To use an API key instead, get one at
[console.x.ai](https://console.x.ai) and set `XAI_API_KEY` in your environment or in
the project's `.env` file. AFK Pilot reads that key from `.env`.

AFK Pilot looks for each agent on your `PATH` and in the usual install folders. If yours is somewhere else, set its path in VS Code Settings, for example
`grok.cliPath` or `grok.claudeCliPath`. How to sign in to each agent:
[Signing agents in](provider-login.md).

## Build from source

You need Node 20 and Git.

```bash
git clone https://github.com/phuryn/grok-build-vscode.git
cd grok-build-vscode
npm install
./scripts/install.sh        # Windows: pwsh scripts\install.ps1
```

The script builds the extension and installs it into the first editor it finds:
VS Code, VS Code Insiders, Cursor, then Antigravity.

| To | macOS, Linux | Windows |
|---|---|---|
| Choose the editor | `./scripts/install.sh cursor` | `pwsh scripts\install.ps1 -Cli cursor` |
| Install into every editor it finds | `./scripts/install.sh --all` | `pwsh scripts\install.ps1 -All` |

You can also set `CODE_CLI` to the editor's command or its full path. If you keep a
`.env` file in the repository folder, add `--prod` (`-Prod` on Windows), or the script
stops and asks for a test server.

## Uninstall

Remove it in the Extensions view, or run:

```bash
code --uninstall-extension PawelHuryn.grok-vscode-phuryn
./scripts/uninstall.sh      # Windows: pwsh scripts\uninstall.ps1
```

The scripts take the same editor name as above: `./scripts/uninstall.sh cursor`, or
`-Cli cursor` on Windows.
