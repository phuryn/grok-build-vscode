# ship-check: receipts

Each heading is a rule from `SKILL.md`, with the case that taught it.

## Unset an exported `ANTHROPIC_API_KEY` before a round that Claude may run.

- `2026-12-25`, observed on Claude Code 2.1.357, Windows 11: with the key exported, `claude -p` used it instead of the signed-in subscription.
