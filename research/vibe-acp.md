# Mistral Vibe ACP

The installed `vibe-acp` program speaks ACP over stdio. The 3.2.9 release was measured on Windows. The transport fixture in `test/fixtures/vibe-acp-3.2.9.json` preserves the shapes of the observed initialize response, configuration options, tool updates, bare permission reference, usage and history replay. The fixture removes machine-local skills and replaces the project path.

- `VibeBackend` launches the executable directly with inherited environment and no shell. The CLI manages its own authentication. Sign in by running `vibe-acp --setup` in a terminal. `session/new` reports an authentication error when signed out.
- `session/set_config_option` changes `model`, `thinking` and `mode`. The model options list `_meta.thinking_levels`, and the selected model has its own current thinking option. The reply is authoritative. New chats pick Flash if offered, and the vendor's starting approval mode is kept. Reopen restores the session's configuration.
- The native mode values are `ask`, `accept-edits` and `auto-approve`. A permission request names a tool call by ID only. The backend attaches the preceding tool title, kind, input and diff so the existing card can display the request. The vendor applies approval choices.
- `usage_update.used` and `size` measure current context; the prompt response usage counts billed tokens. Flash reports a 400,000-token window. `/compact` is a native command.
- A concurrent prompt is refused with JSON-RPC `-31010`. Queue and Stop and send wait for a cancelled turn before sending another prompt. Vibe closes on stdin EOF.
- History comes from folder-scoped `session/list`, `session/load` replays the transcript, and `session/fork` copies the whole conversation. `session/delete` deletes one conversation. The image capability and both stdio and HTTP MCP are available. SSE was not advertised.
- Available commands include skills plus native commands. The autocomplete omits `data-retention`, `help`, `log`, `proxy-setup`, `teleport`, `leanstall` and `unleanstall`. These are informational or CLI administration commands, and teleport leaves the local conversation. `compact`, `usage`, `mcp`, `reload`, `retry` and skills are offered.

Provider setup, question cards, helper-agent detail, reply-level branching and rewind with file restoration are outside the experimental chat integration. The live smoke probe is separate from the fixture tests and requires an installed, signed-in Vibe executable and disposable folder.
