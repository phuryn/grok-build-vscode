import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";

const { readableToolName } = createRequire(import.meta.url)("../media/webview-helpers.js") as {
  readableToolName(raw: unknown): string;
};

describe("readableToolName", () => {
  it.each([
    ["mcp__claude_ai_Slack__slack_read_thread", "Slack: read thread"],
    ["mcp__claude_ai_Slack__slack_search_public_and_private", "Slack: search public and private"],
    ["mcp__claude_ai_Gmail_4bd799cb__create_draft", "Gmail: create draft"],
    ["mcp__claude_ai_Google_Calendar__list_events", "Google Calendar: list events"],
    ["mcp__claude_ai_Microsoft_365__teams_send_chat_message", "Microsoft 365: teams send chat message"],
    ["mcp__plugin_claude-platform_docs__search_docs", "Claude platform docs: search docs"],
    ["mcp__claude-artifacts__db_get", "Claude artifacts: db get"],
    ["mcp.canva.search-designs", "Canva: search designs"],
    ["canva__search-designs", "Canva: search designs"],
    ["mcp__afkpilot__send_message", "AFK Pilot: send message"],
    ["mcp_afkpilot.request_secret", "AFK Pilot: request secret"],
    ["ToolSearch", "Tool search"],
    ["get_goal_state", "Get goal state"],
  ])("%s reads %s", (raw, shown) => expect(readableToolName(raw)).toBe(shown));

  it.each([
    "", undefined, 5, "Read a.ts", "npm test", "src/__tests__/a.ts", "C:\\a__b", "package-lock.json",
    "README", "Bash", "echo", "Slack: read thread", "mcp__", "mcp__server__", "x".repeat(300),
  ])("leaves %s alone", (raw) => expect(readableToolName(raw)).toBe(""));
});
