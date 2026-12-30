import { supportsCompaction, type AcpProvider } from "./acp-backend";

export interface SlashCmd {
  name: string;
  description?: string;
  input?: { hint?: string } | null;
  /**
   * ACP `AvailableCommand._meta`. Skills are advertised with `scope` + `path`
   * (grok shell `available_commands()`); builtins omit those keys.
   */
  _meta?: { path?: unknown; scope?: unknown; [k: string]: unknown };
  meta?: { path?: unknown; scope?: unknown; [k: string]: unknown };
}

/**
 * A skill on the `available_commands_update` wire: `_meta.scope` + `_meta.path`
 * both present as non-empty strings. Builtins have no such meta. Name shape
 * (`user:commit`, `frontend-design:frontend-design`) is only the collision/
 * plugin qualifier — a skill with no collision is advertised as a bare name
 * (`imagine`, `commit`), so a colon is not the distinguisher.
 *
 * Source: grok-build-CLI `slash_commands.rs` `available_commands` and pager
 * `AcpSlashCommand::from` (`meta.path` + `meta.scope`).
 */
export function isAdvertisedSkill(cmd: SlashCmd | null | undefined): boolean {
  if (!cmd || typeof cmd !== "object") return false;
  const meta = cmd._meta || cmd.meta;
  if (!meta || typeof meta !== "object") return false;
  const path = meta.path;
  const scope = meta.scope;
  return typeof path === "string" && path.length > 0 && typeof scope === "string" && scope.length > 0;
}

// Keep in step with media/webview-helpers.js.
// Claude ACP drops the CLI's builtin flag, which also covers bundled skills.
// Exclude known commands and MCP prompts, leaving new and plugin skills visible.
const CLAUDE_COMMANDS = new Set([
  "add-dir", "agents", "artifacts", "auto-mode-setup", "autocompact", "clear", "color", "compact",
  "config", "context", "cost", "design", "design-consent", "design-revoke", "doctor", "effort",
  "exit", "export", "extra-usage", "fast", "feedback", "fork", "goal", "heapdump", "help", "hooks",
  "import", "list-agents", "login", "logout", "mcp", "memory", "model", "output-style", "pause-memory",
  "permissions", "plan", "plugin", "plugin-types", "recap", "reload-plugins", "reload-skills",
  "rename", "resume", "rewind", "skill-doctor", "skills", "stats", "status", "stop", "tasks", "theme",
  "ultrareview", "usage", "usage-credits", "version",
]);

// Antigravity marks nothing, so its own commands (measured on its ACP catalog, 2026-12-30) are listed.
const AGY_COMMANDS = new Set([
  "boost", "browser", "compact", "goal", "grill-me", "learn", "logout", "plan", "schedule", "swarm", "teamwork", "usage",
]);

export function isInlineSkill(cmd: SlashCmd, provider: string): boolean {
  if (!cmd || typeof cmd.name !== "string" || !cmd.name) return false;
  if (provider === "claude") return !CLAUDE_COMMANDS.has(cmd.name) && !cmd.name.startsWith("mcp:");
  if (provider === "codex") return cmd.name.startsWith("$") && cmd.name.length > 1;
  if (provider === "muse") return (cmd._meta || cmd.meta)?.["muse/skill"] === true;
  if (provider === "vibe") return cmd.input?.hint === "instructions for the skill";
  if (provider === "agy") return !AGY_COMMANDS.has(cmd.name);
  return isAdvertisedSkill(cmd);
}

// codex-acp passes text through verbatim, including a leading slash.
export function slashPickToken(name: string, provider?: string): string {
  return provider === "codex" && name.startsWith("$") ? name : "/" + name;
}

function isAsciiWhitespace(ch: string): boolean {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f" || ch === "\v";
}

export type SlashQuery = { query: string; atStart: boolean };

/**
 * Slash commands the extension hides from both the autocomplete list and the
 * dispatch gate. `/always-approve` (#31) only mutates grok's *global*
 * config.toml — a surprising, sticky side effect that then silences permission
 * cards in every grok session — and is a no-op over ACP anyway. Grok's
 * `/context` (#39) renders only in the CLI's own TUI: over ACP stdio it streams
 * nothing back, so selecting it silently does nothing (`/session-info` is the
 * working equivalent). Filtered at ingestion (see `filterAdvertisedCommands`).
 */
export const HIDDEN_SLASH_COMMANDS: ReadonlySet<string> = new Set(["always-approve", "context"]);

/**
 * Agents whose adapter answers a hidden command in the chat, so it stays.
 * Claude's adapter runs `/context` locally and sends its table back as reply text.
 */
const VIBE_HIDDEN = new Set(["data-retention", "help", "leanstall", "unleanstall", "log", "proxy-setup", "teleport"]);

const SHOWN_FOR: Readonly<Record<string, ReadonlySet<string>>> = { claude: new Set(["context"]) };

/** Drop hidden commands from an advertised `available_commands_update` list. */
export function filterAdvertisedCommands<T extends { name: string }>(commands: T[], provider?: string): T[] {
  const shown = (provider && SHOWN_FOR[provider]) || undefined;
  return commands.filter(c => (provider !== "vibe" || !VIBE_HIDDEN.has(c.name)) && (!HIDDEN_SLASH_COMMANDS.has(c.name) || shown?.has(c.name) === true));
}

/**
 * Given the current composer text and cursor position, return the slash-token
 * query (chars after `/` up to the caret) or `null` if no popover is active.
 *
 * A `/` token is at position 0 of the whole message, or preceded by ASCII
 * whitespace (the same boundary grok's `parse_skill_references` uses). File
 * paths like `foo/bar` are not tokens. `atStart` is true only when `/` is
 * byte 0 — commands dispatch only there; skills load anywhere.
 */
export function getSlashQuery(text: string, caret: number): SlashQuery | null {
  const before = text.slice(0, caret);
  const m = before.match(/\/(\S*)$/);
  if (!m) return null;
  const slashIndex = before.length - m[0].length;
  if (slashIndex > 0 && !isAsciiWhitespace(before.charAt(slashIndex - 1))) return null;
  return { query: m[1], atStart: slashIndex === 0 };
}

export function filterCommands(commands: SlashCmd[], query: string): SlashCmd[] {
  // Codex names start with "$"; it counts neither in the name nor in the query.
  const q = query.toLowerCase().replace(/^\$/, "");
  if (!q) return commands;
  // Name prefix, then the skill's own name after its pack ("app-stack:ui-design"),
  // then a later word, then mid-word, then description-only. Walk once so each
  // tier keeps advertised order (#110).
  // KEEP IN STEP with media/webview-helpers.js filterCommands.
  const prefix: SlashCmd[] = [];
  const ownName: SlashCmd[] = [];
  const word: SlashCmd[] = [];
  const substring: SlashCmd[] = [];
  const description: SlashCmd[] = [];
  for (const c of commands) {
    const name = c.name.toLowerCase().replace(/^\$/, "");
    if (name.startsWith(q)) prefix.push(c);
    else if (name.includes(":" + q)) ownName.push(c);
    else if (name.includes("-" + q) || name.includes("_" + q)) word.push(c);
    else if (name.includes(q)) substring.push(c);
    else if ((c.description || "").toLowerCase().includes(q)) description.push(c);
  }
  return prefix.concat(ownName, word, substring, description);
}

/**
 * The partial `/q` token the popover is completing, or null.
 *
 * Matches a `/token` at position 0 **or** after whitespace — skills load
 * mid-prompt, so the completer must be able to rewrite that token. Commands
 * are still only *offered* when {@link getSlashQuery} reports `atStart`
 * (they only dispatch at position 0 of the text block; #110).
 */
export const SLASH_TOKEN_RE = /\/(\S*)$/;

/** Replace the partial `/q` with the provider's invocation and a space. */
export function applySlashPick(
  text: string,
  caret: number,
  name: string,
  provider?: string,
): { text: string; caret: number } {
  const before = text.slice(0, caret);
  const after = text.slice(caret);
  const hit = getSlashQuery(text, caret);
  if (!hit) return { text, caret };
  const m = before.match(SLASH_TOKEN_RE);
  if (!m) return { text, caret };
  const slashIndex = before.length - m[0].length;
  const newBefore = before.slice(0, slashIndex) + slashPickToken(name, provider) + " ";
  return { text: newBefore + after, caret: newBefore.length };
}

/**
 * The slash command a typed message dispatches, or `null` for ordinary prose.
 *
 * The CLI only recognizes a slash command when it sits at position 0 of the
 * prompt's text block — editor-injected context in front of it silently turns
 * `/compact` into a normal LLM turn (verified against grok 0.2.87 in
 * research/compact-probe.cjs). The caller uses a match to move that context
 * BEHIND the command text instead (see buildPrompt), so this must never match
 * prose: the token boundary rejects Unix paths (`/tmp/foo` — `tmp` is followed
 * by `/`, not whitespace/end), and a known-commands check rejects things shaped
 * like commands that grok never advertised. An empty `commandNames` means the
 * `available_commands_update` hasn't arrived yet — fall back to shape alone,
 * since a wrongly-trailing envelope (broken dispatch) costs far more than a
 * wrongly-leading one (grok just reads the context first).
 */
export function matchSlashCommand(text: string, commandNames: string[]): string | null {
  const m = text.match(/^\/([A-Za-z0-9][\w.:-]*)(?:\s|$)/);
  if (!m) return null;
  if (commandNames.length === 0) return m[1];
  return commandNames.includes(m[1]) ? m[1] : null;
}

export function matchProviderSlashCommand(provider: AcpProvider, text: string, commandNames: string[], nativeCompact = false): string | null {
  const command = matchSlashCommand(text, commandNames);
  if (provider === "muse" && command === "compact" && !commandNames.includes(command)) return null;
  return command === "compact" && !supportsCompaction(provider) && !(nativeCompact && commandNames.includes(command)) ? null : command;
}
