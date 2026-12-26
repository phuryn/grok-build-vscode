const readline = require("node:readline");
const fs = require("node:fs");
const path = require("node:path");
if (process.argv.includes("--version")) {
  process.stdout.write("codex-cli 0.180.0\n");
  return;
}
if (!process.argv.includes("notify=[]")) throw new Error("Review must disable command notifications");
const testCase = fs.readFileSync("scenario.txt", "utf8");
const gitDir = testCase === "linked"
  ? path.resolve(fs.readFileSync(".git", "utf8").trim().slice("gitdir: ".length)) : path.resolve(".git");
const write = payload => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...payload }) + "\n");
const reply = (id, result) => write({ id, result });
const event = (method, params) => write({ method, params: { threadId: "fresh-review", turnId: "turn", ...params } });
const complete = (status, error) => event("turn/completed", { turn: { id: "turn", status, error } });
const tool = (id, name, args) => write({ id, method: "item/tool/call", params: {
  threadId: "fresh-review", turnId: "turn", tool: name, arguments: args,
} });

readline.createInterface({ input: process.stdin }).on("line", line => {
  const { id, method, params, result } = JSON.parse(line);
  switch (method) {
    case "initialize": reply(id, {}); break;
    case "configRequirements/read": reply(id, { requirements: null }); break;
    case "thread/start":
      if (params.approvalPolicy !== "never" || params.sandbox !== "read-only" || !params.ephemeral
        || params.environments.length || params.baseInstructions !== "" || params.developerInstructions !== ""
        || params.dynamicTools.map(tool => tool.name).join() !== "read_file,list_dir") throw new Error("Missing isolation settings");
      reply(id, { isolatedDynamicTools: testCase !== "old", cwd: process.cwd(), model: "actual-model", reasoningEffort: "xhigh",
        instructionSources: [], thread: { id: "fresh-review" }, sandbox: { type: "readOnly" }, approvalPolicy: "never" });
      break;
    case "turn/start":
      if (params.input[0].text !== fs.readFileSync(path.join(gitDir, "prompt.txt"), "utf8")) {
        throw new Error("Review prompt was changed");
      }
      reply(id, { turn: { id: "turn" } });
      event("turn/started", { turn: { id: "turn" } });
      if (testCase === "filter") complete("failed", { codexErrorInfo: "misalignmentPolicyViolation" });
      else if (testCase === "usage") complete("failed", { codexErrorInfo: "usageLimitExceeded" });
      else if (testCase === "empty") {
        event("item/completed", { item: { type: "agentMessage", text: "Found nothing." } });
        complete("completed");
      } else if (testCase === "linked") {
        tool("list", "list_dir", { path: gitDir });
      } else {
        tool("refused", "run_command", { path: "invalid" });
      }
      break;
    default:
      if (id === "list") {
        if (!result?.success || !result.contentItems[0].text.includes("subject.txt")) {
          complete("failed", { message: "Could not list the worktree Git directory." });
        } else {
          tool("outside", "read_file", { path: path.resolve(gitDir, "..", "..", "outside.txt") });
        }
      }
      if (id === "outside" && !result?.success) tool("escape", "list_dir", { path: path.join(gitDir, "escape") });
      if ((id === "outside" || id === "escape") && result?.success) complete("failed", { message: "Read outside the worktree." });
      if ((id === "refused" || id === "escape") && !result?.success) tool("read", "read_file", { path: path.join(gitDir, "subject.txt") });
      if (id === "read" && result?.success && result.contentItems[0].text.includes("Subject evidence")) {
        event("item/completed", { item: { type: "agentMessage", phase: "commentary", text: "Checking." } });
        event("item/completed", { item: { type: "agentMessage", phase: "final_answer", text: "Complete answer.\nFinding." } });
        complete("completed");
      } else if (id === "read") complete("failed", { message: "Could not read the evidence." });
  }
});
