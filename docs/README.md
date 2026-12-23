# Documentation

Product documentation lives here. Build, test and repo conventions are in
[development.md](development.md), and the architecture of the extension is in
[architecture.md](architecture.md).

## Using it

- [Install](INSTALL.md) — manual, build-from-source and multi-IDE paths.
- [AFK Pilot desktop app](desktop.md) (formerly Grok Build Desktop) — the standalone app: download, install warnings, packaging.
- [Slash commands](SLASH-COMMANDS.md) — what the running CLI exposes and how commands dispatch.
- [Projects](projects.md) — the three ways to add one, where new folders go, and cloning from GitHub.
- [Tips on the empty screen](empty-state-tips.md) — what the welcome screen suggests, and the rules it follows.
- [Signing agents in](provider-login.md) — how each of the seven agents signs in, including supported headless paths for a machine you only reach remotely.
- [Running in a cloud environment](cloud-environments.md) — what the host does differently when the machine is one we run: waking for routines, which capabilities re-home to the browser, and what stays exactly the same.
- [Voice setup](voice-setup.md) — dictation, transcription and the hands-free send phrase.
- [Privacy](privacy.md) — what leaves your machine, and what never does.
- [Attribution](attribution.md) — licence and third-party notices.
- [Changelog archive](CHANGELOG-ARCHIVE.md) — releases before 2.0.0.

## Working on it

- [Development](development.md) — build, test and repo conventions for this repository.
- [Architecture](architecture.md) — how the VS Code and desktop clients are put together.
- [Desktop update spec](desktop-update-spec.md) — the current-state update and feed contract.

## Maintainer and upstream notes

`internal/` documents our relationship with the grok CLI and the release
machinery rather than the product. Public, but not written for users.

- [ACP feedback](internal/ACP-feedback.md) — open CLI/ACP friction, sent upstream.
- [ACP feedback archive](internal/ACP-feedback-through-0.2.112.md) — the 0.2.x record.
- [ACP next steps](internal/ACP-next-steps.md) — what re-verification unlocks.
- [macOS code signing](internal/macos-code-signing.md) — certificate and notarisation wiring.
