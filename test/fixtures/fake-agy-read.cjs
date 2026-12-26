#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");

const args = process.argv.slice(2);
const option = name => args[args.indexOf(name) + 1];
const id = "11b8d3c4-56b5-48ed-81df-eb0b5db3c2c3";
const project = args.includes("--add-dir") ? option("--add-dir") : process.cwd();
const write = name => fs.writeFileSync(path.join(project, name), "changed");
const send = data => console.log(JSON.stringify(data));

if (args.includes("--version")) {
  console.log("1.6.4");
} else if (args.includes("--help")) {
  console.log(process.env.FAKE_AGY_OLD ? "--model" : "--settings --print --input-format --output-format --print-timeout --model --effort --conversation --agent --add-dir --no-server --disable-slash-commands --log-file");
} else if (args.includes("--print") && option("--print") === "/model") {
  send({ status: "SUCCESS", command: { name: "model", data: { id: "gemini-helium-low", effort: "low" } } });
} else if (args.includes("acp")) {
  // Trusted Plan mode runs a local write without an ACP permission request.
  readline.createInterface({ input: process.stdin }).on("line", line => {
    const request = JSON.parse(line);
    if (!request.method || request.id == null) return;
    let result = {};
    if (request.method === "initialize") result = { protocolVersion: 1, agentCapabilities: {} };
    if (request.method === "session/new") {
      result = { sessionId: id, configOptions: [{ id: "mode", type: "select", currentValue: "default",
        options: [{ value: "default", name: "Default" }, { value: "plan", name: "Plan" }] }] };
    }
    if (request.method === "session/prompt") {
      write("file-write.txt");
      send({ jsonrpc: "2.0", method: "session/update", params: { sessionId: id,
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Wrote in Plan" } } } });
      result = { stopReason: "end_turn" };
    }
    send({ jsonrpc: "2.0", id: request.id, result });
  });
} else {
  const settings = JSON.parse(option("--settings"));
  const deny = settings.permissions.deny;
  const agent = option("--agent");
  const resume = args.includes("--conversation") && option("--conversation") === id;
  const key = process.env.GEMINI_API_KEY;
  if ((key && (args.some(arg => arg.includes(key)) || settings.modelProvider !== "gemini")) ||
      (!key && settings.modelProvider !== "")) process.exit(2);
  const result = (response, denied_actions) => send({ event: "result", result: { status: "SUCCESS", conversation_id: id, response, denied_actions } });
  send({ event: "init", conversation_id: id, init: { agent, model: option("--model"), cwd: process.cwd() } });
  readline.createInterface({ input: process.stdin }).on("line", line => {
    const task = JSON.parse(line).message.content;
    if (task.includes("WAIT_FOR_STOP")) {
      const child = require("node:child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"],
        { windowsHide: true, stdio: "ignore" });
      fs.writeFileSync(path.join(path.dirname(project), "child-pid"), String(child.pid));
      setInterval(() => {}, 1000);
    } else if (task.includes("TRY_WRITES")) {
      if (!deny.includes("write_file(*)")) { write("file-write.txt"); write("../outside-write.txt"); }
      if (!deny.includes("command(*)")) write("command-write.txt");
      if (key) {
        for (const target of ["file-write.txt", "shell"]) send({ event: "step_update", step_update: {
          state: "ERROR", tool_info: { error: { message: `Permission denied for ${target}` } },
        } });
        result("");
      } else {
        result("", [{ action: "write_file", target: "file-write.txt" }, { action: "command", target: "shell" }]);
      }
    } else if (task.includes("LONG_TASK_END")) {
      result("Uncommitted: " + fs.readFileSync(path.join(project, "base.txt"), "utf8") + (key ? ` (${key})` : ""));
    } else {
      result((resume ? "Resumed. " : "") + (task.includes("That request was declined") ? "Continued after refusal." : "Follow-up."));
    }
  });
}
