import type { AcpProvider } from "./acp-backend";

export const AGENT_MCP_SERVER_NAME = "afkpilot";
export const AGENT_MESSAGE_TEXT_MAX = 8_000;
export const HELPER_TOOL_NAMES = ["start_helper", "check_helper", "message_helper", "stop_helper", "finish_helper"] as const;
export const HELPER_TOOL_ORDER = "Provided by AFK Pilot, the app this conversation runs in, not part of your own harness. Use your own subagent tool for more of the same agent. Use AFK Pilot's start_helper for a different agent. Do not start another agent's CLI from the shell while this tool is available.";

export interface AgentToolReply {
  text: string;
  isError?: boolean;
}

/** Muse starts the messaging server when the CLI grants its sessionMcp capability. */
export function supportsAgentMessagingMcp(_provider: AcpProvider): boolean {
  return true;
}

export function isAgentMessageId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
}

export function isAgentMessageText(value: unknown): value is string {
  return typeof value === "string" && value.length <= AGENT_MESSAGE_TEXT_MAX && !!value.trim();
}

export const AGENT_TOOLS = [
  {
    name: "list_sessions",
    description: "List live conversations on this machine and other connected AFK Pilot machines on the same account, including their handles, titles, harnesses, projects, machines and states.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "send_message",
    description: "Give a live conversation's handle and your message text. The message runs as that conversation's next turn, marked as written by an agent rather than the person. After 3 agent messages in a row there with nothing from the person, the next waits until a person presses Run message. Any reply arrives later as a new message in this conversation, so end your turn instead of waiting or polling. A receipt by itself says whether a message is still queued or waiting; once it has run or been dismissed, the answer is no longer pending.",
    inputSchema: {
      type: "object",
      properties: {
        handle: { type: "string", description: "Recipient handle from list_sessions or an incoming message." },
        text: { type: "string", minLength: 1, maxLength: AGENT_MESSAGE_TEXT_MAX },
        receipt: { type: "string", description: "Receipt from an earlier send_message call." },
      },
      additionalProperties: false,
    },
  },
];

const handle = { type: "string", description: "Handle returned by start_helper for this conversation." };
const task = { type: "string", minLength: 1, maxLength: 12_000 };

export const HELPER_TOOLS = [
  {
    name: "start_helper",
    description: HELPER_TOOL_ORDER + " When the person says ‘let Mistral write the tests’, call this tool with agent=vibe and mode=build. Use it the same way when the person names Grok, Claude, Codex or another connected agent for part of the task. For a large job, split independent work with clear file ownership. Keep small jobs with one agent. Brief the goal, constraints, owned files and how to verify the result. A helper sees nothing of this conversation and cannot ask the person. Check its result yourself. The agent that wrote something never reviews it. Merge a reported build helper's branch with Git yourself. If AFK Pilot asks the person, end your turn and wait for the outcome to arrive automatically.",
    inputSchema: { type: "object", properties: {
      agent: { type: "string", enum: ["grok", "vibe", "codex", "claude", "muse", "agy", "deepseek"],
        description: "grok = Grok Build, vibe = Mistral Vibe, codex = OpenAI Codex, claude = Claude Code, muse = Muse Code, agy = Antigravity, deepseek = DeepSeek." },
      title: { type: "string", minLength: 1, maxLength: 100 }, task,
      mode: { type: "string", enum: ["build", "read"], description: "Build starts from the committed version in its own worktree. Read inspects the project in place." },
      model: { type: "string", maxLength: 200 }, effort: { type: "string", maxLength: 40 },
      project: { type: "string", maxLength: 1_000, description: "Exact name or folder of another project already open in AFK Pilot. Omit for your current project." },
    }, required: ["agent", "title", "task", "mode"], additionalProperties: false },
  },
  {
    name: "check_helper",
    description: "Read a helper's state or final report. Optionally wait for a change for up to 45 seconds. Pass the last revision to skip the wait if it already changed. Results also start your next turn if you end this turn before checking them.",
    inputSchema: { type: "object", properties: { handle,
      wait_seconds: { type: "number", minimum: 0, maximum: 45 },
      revision: { type: "integer", minimum: 0 },
    }, required: ["handle"], additionalProperties: false },
  },
  {
    name: "message_helper",
    description: "Give a finished helper a correction in the same conversation, using its same model, effort and checkout.",
    inputSchema: { type: "object", properties: { handle, task }, required: ["handle", "task"], additionalProperties: false },
  },
  ...(["stop_helper", "finish_helper"] as const).map(name => ({
    name,
    description: name === "stop_helper" ? "Stop work on this helper." : "Release a finished helper's checkout. The Git branch stays for you to merge.",
    inputSchema: { type: "object", properties: { handle }, required: ["handle"], additionalProperties: false },
  })),
];
