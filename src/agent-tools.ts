import type { AcpProvider } from "./acp-backend";
import { providerDisplayName } from "./provider-ui";
import { SECRET_REASON_MAX } from "./chat-secret-request";

export const AGENT_MCP_SERVER_NAME = "afkpilot";
export const AGENT_MESSAGE_TEXT_MAX = 8_000;
export const DELEGATION_GUIDE_TOOL = "delegation_guide";
export const HELPER_TOOL_NAMES = ["start_helper", "check_helper", "message_helper", "stop_helper", "finish_helper", DELEGATION_GUIDE_TOOL] as const;
export const HELPER_TOOL_ORDER = "AFK Pilot is the app this conversation runs in and runs several coding agents for one person. Use your own harness's tool if it can start the agent you need, otherwise use start_helper, then a CLI.";

export function helperRoster(agents: readonly AcpProvider[]): string {
  return `Connected agents: ${agents.map(agent => `${providerDisplayName(agent)} (${agent})`).join(", ") || "none"}.`;
}

/** Vibe and Codex keep our tools out of the model's sight until it searches for
 *  them. Vibe shows it only the group's name; Codex adds about the first 250
 *  characters of our server's instructions. Without this note both told a person
 *  offering a key to put it in a file by hand, and never opened the card. */
export function hiddenToolsNote(provider: AcpProvider, helpers: boolean, askSecret: boolean): string | undefined {
  if (provider !== "vibe" && provider !== "codex") return undefined;
  return [`The ${provider === "codex" ? "mcp__" : "mcp_"}${AGENT_MCP_SERVER_NAME} tool group has tools for these jobs. Search it first and use its tools for them.`,
    askSecret ? "request_secret: get a key, token or password from the person, who enters it on a card. Call it right away when they offer one, ask how to give you one, or you need one; never ask for the value in chat." : "",
    "list_sessions and send_message: talk to the other chats.",
    helpers ? "start_helper: give work to another agent such as Codex or Claude; do not run its CLI in the shell." : "",
  ].filter(Boolean).join(" ");
}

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
    description: "Give the recipient's handle and your message text. For an @mention followed by <afk-chat-mention>, use its exact handle even if the chat is absent from list_sessions. Sending can reopen a tagged local chat. If that handle is unavailable, tell the person and do not choose a different chat by title. The message runs as that conversation's next turn, marked as written by an agent rather than the person. After 3 agent messages in a row there with nothing from the person, the next waits until a person presses Run message. Any reply arrives later as a new message in this conversation, so end your turn instead of waiting or polling. A receipt by itself says whether a message is still queued or waiting; once it has run or been dismissed, the answer is no longer pending.",
    inputSchema: {
      type: "object",
      properties: {
        handle: { type: "string", description: "Recipient handle from a chat mention, list_sessions or an incoming message." },
        text: { type: "string", minLength: 1, maxLength: AGENT_MESSAGE_TEXT_MAX },
        receipt: { type: "string", description: "Receipt from an earlier send_message call." },
      },
      additionalProperties: false,
    },
  },
];

export const REQUEST_SECRET_TOOL = {
  name: "request_secret",
  description: "Ask the person for an API key, token or password and save it in an environment file. Use this whenever you need a secret, they tell you to ask for one, or they want to give you one or ask how to do that safely. A question tool or a chat message would show you the value. Call it first, without checking the project or the file: the person can change the name and file on the card, a missing file is created, and an existing value is replaced only if they agree. You learn only whether it was saved. The answer arrives as a later turn, so end your turn rather than waiting or polling.",
  inputSchema: {
    type: "object",
    properties: {
      name: { type: "string", description: "Environment variable name." },
      reason: { type: "string", minLength: 1, maxLength: SECRET_REASON_MAX },
      file: { type: "string", description: "Relative environment file, such as .env.local or packages/api/.env. Defaults to .env.local." },
    },
    required: ["name", "reason"],
    additionalProperties: false,
  },
};

const handle = { type: "string", description: "Handle returned by start_helper for this conversation." };
export const HELPER_INLINE_TASK_MAX = 12_000;
const task = { type: "string", minLength: 1, maxLength: HELPER_INLINE_TASK_MAX };
const taskFile = { type: "string", description: "UTF-8 file in the project or its own Git directory, up to 256,000 bytes. Use instead of task." };

export const REVIEW_TASK_MAX = 256_000;

export function helperTools(agents: readonly AcpProvider[], reviewAvailable: boolean, guide = true, agyReadUnavailable?: string) {
  return [
  ...(guide ? [{
    name: DELEGATION_GUIDE_TOOL,
    description: "Read the delegation guide. It lists references you can request by name.",
    inputSchema: { type: "object", properties: { reference: { type: "string" } }, additionalProperties: false },
  }] : []),
  {
    name: "start_helper",
    description: `${HELPER_TOOL_ORDER} ${helperRoster(agents)} ${agents.includes("vibe") ? "For ‘let Mistral write the tests’, use agent=vibe, mode=build. " : ""}${guide ? "Read delegation_guide before a large handoff. " : ""}Helpers see only their task. Build paths are translated to the helper's worktree. Verify their work and merge build branches. ${reviewAvailable ? "For independent review use a fresh Codex review with the instructions in task or task_file. " : ""}If asked for consent, end your turn.`,
    inputSchema: { type: "object", properties: {
      agent: { type: "string", ...(agents.length ? { enum: agents } : {}) },
      title: { type: "string", minLength: 1, maxLength: 100 },
      task: { ...task, maxLength: REVIEW_TASK_MAX, description: "Up to 12,000 characters for build or read. Review receives the exact text." },
      task_file: taskFile,
      mode: { type: "string", enum: reviewAvailable ? ["build", "read", "review"] : ["build", "read"],
        description: "Build uses a separate worktree. Read inspects in place. Only a Codex reader can run commands, so give the others the diff or output they need in the task." + (reviewAvailable ? " Review uses Codex and high or xhigh effort." : "")
          + (agyReadUnavailable ? ` Antigravity (agy) is available for build only. ${agyReadUnavailable}` : "") },
      model: { type: "string", maxLength: 200 }, effort: { type: "string", maxLength: 40 },
      project: { type: "string", maxLength: 1_000, description: "Exact name or folder of another project already open in AFK Pilot. Omit for your current project." },
    }, required: ["agent", "title", "mode"], additionalProperties: false },
  },
  {
    name: "check_helper",
    description: "Omit handle to list this conversation's helpers. With a handle, read state or report and optionally wait up to 45 seconds. Pass the last revision to skip waiting if it changed. Unread reports start your next turn.",
    inputSchema: { type: "object", properties: { handle,
      wait_seconds: { type: "number", minimum: 0, maximum: 45 },
      revision: { type: "integer", minimum: 0 },
    }, additionalProperties: false },
  },
  {
    name: "message_helper",
    description: "Give a finished build or read helper a correction in the same conversation, using its same model, effort and checkout.",
    inputSchema: { type: "object", properties: { handle, task, task_file: taskFile }, required: ["handle"], additionalProperties: false },
  },
  ...(["stop_helper", "finish_helper"] as const).map(name => ({
    name,
    description: name === "stop_helper" ? "Stop work on this helper." : "Release a finished helper's checkout. The Git branch stays for you to merge.",
    inputSchema: { type: "object", properties: { handle }, required: ["handle"], additionalProperties: false },
  })),
  ];
}
