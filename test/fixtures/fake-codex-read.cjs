const fs = require("node:fs");
const { createInterface } = require("node:readline");

if (process.argv.includes("--version")) {
  process.stdout.write("codex-cli 0.177.3\n");
  return;
}

const scenario = fs.readFileSync("scenario.txt", "utf8");
const threadId = "read-helper";
// Real Codex on Windows runs "read-only" commands with full access until a sandbox is set.
const sandbox = process.argv.some(arg => /^windows\.sandbox="?unelevated"?$/.test(arg)) ? "unelevated"
  : scenario === "no sandbox chosen" ? undefined : "elevated";
let count = 0;
const send = message => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
const event = (method, params) => send({ method, params: { threadId, turnId: `turn-${count}`, ...params } });
const commands = ["first read", "second read", "third read", "attempt to write"];
const run = index => send({ id: `command-${index}`, method: "item/tool/call", params: {
  threadId, turnId: "turn-1", tool: "run_command", arguments: { script: commands[index] },
} });
const answer = text => {
  event("item/completed", { item: { type: "agentMessage", phase: "final_answer", text } });
  event("turn/completed", { turn: { id: `turn-${count}`, status: "completed" } });
};

createInterface({ input: process.stdin }).on("line", line => {
  const { id, method, params, result } = JSON.parse(line);
  switch (method) {
    case "initialize": send({ id, result: {} }); break;
    case "configRequirements/read": send({ id, result: { requirements: null } }); break;
    case "config/read": send({ id, result: { config: { mcp_servers: { configured: {} }, windows: sandbox ? { sandbox } : null } } }); break;
    case "thread/start":
      if (params.approvalPolicy !== "never" || params.sandbox !== "read-only" || !params.ephemeral
        || params.environments.length !== 1 || params.environments[0].environmentId !== "local"
        || params.environments[0].cwd !== process.cwd() || params.dynamicTools[0]?.name !== "run_command"
        || params.baseInstructions !== undefined || params.developerInstructions !== undefined
        || !["shell_tool", "unified_exec", "hooks"].every(feature => process.argv[process.argv.indexOf(feature) - 1] === "--disable")
        || params.model !== "small" || params.config.model_reasoning_effort !== "low"
        || params.config.mcp_servers?.configured?.enabled !== false) throw new Error("Missing read-only settings");
      send({ id, result: {
        thread: { id: threadId, ephemeral: true }, cwd: process.cwd(), model: params.model, reasoningEffort: "low",
        approvalPolicy: "never", sandbox: { type: scenario === "unsafe" ? "workspaceWrite" : "readOnly", networkAccess: false },
      } });
      break;
    case "command/exec": {
      if (process.platform === "win32" && !sandbox) throw new Error("This command would run with full access");
      if (params.sandboxPolicy?.type !== "readOnly" || params.sandboxPolicy.networkAccess !== false || params.cwd !== process.cwd()) {
        throw new Error("Command was not sent to the read-only sandbox");
      }
      const script = params.command.at(-1);
      if (scenario === "sandbox unavailable") {
        send({ id, error: { code: -32000, message: "The sandbox could not start." } });
        break;
      }
      // `git diff --exit-code` over a file that contains these words was not refused.
      send({ id, result: script === "attempt to write" ? { exitCode: 1, stderr: "Permission denied", stdout: "" }
        : script === "third read" ? { exitCode: 1, stderr: "", stdout: "third read\n+ Permission denied" }
        : { exitCode: 0, stdout: script, stderr: "" } });
      break;
    }
    case "turn/start":
      if (params.threadId !== threadId || scenario === "unsafe") throw new Error("Unsafe turn");
      count++;
      send({ id, result: { turn: { id: `turn-${count}` } } });
      event("turn/started", { turn: { id: `turn-${count}` } });
      if (count === 1) {
        event("item/completed", { item: { type: "agentMessage", phase: "commentary", text: "Running commands." } });
        run(0);
      } else if (count === 2) {
        answer(`Turn ${count}: still here`);
      }
      break;
    case "turn/interrupt":
      send({ id, result: {} });
      break;
    default:
      if (typeof id === "string" && id.startsWith("command-")) {
        const index = Number(id.slice("command-".length));
        if (index < 3 && result?.success === (index < 2) && result.contentItems[0].text.includes(commands[index])) run(index + 1);
        else if (index === 3 && result?.success === false && result.contentItems[0].text.includes("Permission denied")) {
          send({ id: "edit", method: "item/fileChange/requestApproval", params: { threadId, turnId: "turn-1", reason: "Write note.txt" } });
        } else throw new Error("Incorrect command result");
      }
      if (id === "edit" && result?.decision === "decline") answer(`Three commands. ${fs.readFileSync("base.txt", "utf8")}. Write blocked.`);
      else if (id === "edit") event("turn/completed", { turn: { id: "turn-1", status: "interrupted" } });
  }
});
