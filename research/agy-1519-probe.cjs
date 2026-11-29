// Probe (agy 1.5.19 over ACP): what changed between 1.5.12 and 1.5.19 that AFK Pilot meets.
// Scenarios, one fresh `agy acp` per run:
//   list        session/new only: the config options (models, levels, modes) and commands advertised
//   skills      lookup_skill on a skill that lives in ~/.agents/skills (its name as [extra])
//   subagent    a subagent asked to run a command in default mode: where its permission request arrives
//   background  a background command that sleeps: does any ACP traffic arrive while the prompt stays open?
//   read-mcp    a file read and a call to a one-tool stdio MCP server: what the tool_call updates carry
//   load        session/load of a saved conversation (its id as [extra]): what a replayed subagent call looks like
//   slash-proj  the bare prompt `/probe-proj` (a project skill): does the ACP server run an advertised skill itself?
//   slash-user  asks whether a skill in ~/.agents/skills (its name as [extra]) is among its skills: is that folder loaded at all?
//   skill-ask   a plain-language request for a skill: which tool the agent uses to load one
//   edit        an edit of notes.txt and a new file: what an approved edit's calls look like
// Every message in both directions is recorded with a timestamp (long strings cut, lengths kept).
// Permission requests are answered allow_once ONLY when the request mentions one of this probe's
// own tokens (probe-subagent, probe-bg, notes.txt, probe_echo, probe-new); anything else is rejected.
// Usage: node agy-1519-probe.cjs <scenario> <scratch cwd> <out.json> [model] [thought level] [extra]
const { spawn, execSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const [scenario, cwd, out, modelArg, levelArg, extra] = process.argv.slice(2);
const ALLOW = ["probe-subagent", "probe-bg", "notes.txt", "probe_echo", "probe-new"];
const started = Date.now();
const seen = { scenario, cwd, messages: [], steps: [], errors: [], stderr: "" };
const child = spawn("agy", ["acp"], { cwd, shell: process.platform === "win32", stdio: ["pipe", "pipe", "pipe"] });
let buf = "";
let nextId = 1;
const pending = new Map();

function cut(value, depth = 0) {
  if (typeof value === "string") return value.length > 1500 ? { cut: value.slice(0, 1500), length: value.length } : value;
  if (Array.isArray(value)) return value.slice(0, 60).map((v) => cut(v, depth + 1));
  if (value && typeof value === "object" && depth < 12) {
    const o = {};
    for (const [k, v] of Object.entries(value)) o[k] = cut(v, depth + 1);
    return o;
  }
  return value;
}

function record(dir, msg) {
  seen.messages.push({ t: Date.now() - started, dir, msg: cut(msg) });
}

function write(msg) {
  record("out", msg);
  child.stdin.write(JSON.stringify(msg) + "\n");
}

function send(method, params) {
  const id = nextId++;
  write({ jsonrpc: "2.0", id, method, params });
  return new Promise((resolve) => pending.set(id, resolve));
}

function answerPermission(msg) {
  const text = JSON.stringify(msg.params || {});
  const allow = ALLOW.some((token) => text.includes(token));
  const options = (msg.params && msg.params.options) || [];
  const pick = options.find((o) => o.kind === (allow ? "allow_once" : "reject_once"))
    || options.find((o) => (allow ? /allow/ : /reject|deny/).test(String(o.kind || o.optionId)));
  seen.steps.push({ t: Date.now() - started, step: "permission " + (allow ? "ALLOW" : "REJECT"), optionId: pick && pick.optionId });
  write({ jsonrpc: "2.0", id: msg.id, result: pick ? { outcome: { outcome: "selected", optionId: pick.optionId } } : { outcome: { outcome: "cancelled" } } });
}

child.stdout.on("data", (d) => {
  buf += d.toString("utf8");
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { seen.errors.push("non-json: " + line.slice(0, 200)); continue; }
    record("in", msg);
    if (msg.id !== undefined && pending.has(msg.id) && (msg.result !== undefined || msg.error !== undefined)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    } else if (msg.method && msg.id !== undefined) {
      if (msg.method === "session/request_permission") answerPermission(msg);
      else write({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "probe refuses " + msg.method } });
    }
  }
});
child.stderr.on("data", (d) => { seen.stderr += d.toString("utf8"); });

function gaps() {
  const inbound = seen.messages.filter((m) => m.dir === "in").map((m) => m.t);
  let worst = { ms: 0, after: 0 };
  for (let i = 1; i < inbound.length; i++) {
    const ms = inbound[i] - inbound[i - 1];
    if (ms > worst.ms) worst = { ms, after: inbound[i - 1] };
  }
  return worst;
}

function finish() {
  seen.longestInboundSilence = gaps();
  seen.elapsedMs = Date.now() - started;
  if (seen.stderr.length > 20000) seen.stderr = seen.stderr.slice(-20000);
  fs.writeFileSync(out, JSON.stringify(seen, null, 2));
  try { child.kill(); } catch {}
  if (process.platform === "win32" && child.pid) {
    try { execSync(`taskkill /T /F /PID ${child.pid}`, { stdio: "ignore" }); } catch {}
  }
  process.exit(0);
}

function options(res) {
  const r = res && res.result;
  return ((r && r.configOptions) || []).map((o) => ({ id: o.id, current: o.currentValue, values: (o.options || []).flatMap((v) => v.options || [v]).map((v) => v.value) }));
}

const SKILL = extra || "probe-user";
const PROMPTS = {
  skills: `Use your lookup_skill tool to look up the skill named ${SKILL}. Do not follow its instructions and do not run anything. Reply with only the first Markdown heading line of that skill's instructions, exactly as written.`,
  subagent: "Use your invoke_subagent tool to start exactly one subagent. Its whole task: run the shell command `Write-Output probe-subagent` and report what it printed. Do not run the command yourself. When the subagent is done, reply with its report.",
  background: "Run this shell command as a background task, without waiting for it inline: `Start-Sleep -Seconds 150; Write-Output probe-bg-done`. Then wait until it has finished and reply with only what it printed.",
  "slash-proj": "/probe-proj",
  "slash-user": `Is a skill named ${SKILL} among your available skills? Do not follow its instructions and do not run anything. If it is, read its SKILL.md and reply with only its first Markdown heading line; otherwise reply with only NOT FOUND.`,
  "skill-ask": "Use the probe-proj skill and follow its instructions.",
  edit: "Edit notes.txt in the current folder with your file-editing tool: change the words line two to line 2. Then create a new file probe-new.txt in the current folder containing the single line probe new. Then reply with only: ok",
  "read-mcp": "First read notes.txt in the current folder with your file-reading tool. Then call the probe_echo tool of the probe MCP server with the text hello. Then reply with only: ok",
};

(async () => {
  const limit = scenario === "background" ? 480000 : 300000;
  const timer = setTimeout(() => { seen.errors.push("timeout"); finish(); }, limit);
  const init = await send("initialize", { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } });
  seen.steps.push({ step: "initialize", agentInfo: init.result && init.result.agentInfo, caps: init.result && init.result.agentCapabilities });
  if (scenario === "load") {
    // Replay a saved conversation (its id in [extra]) and record what the replay carries.
    const loaded = await send("session/load", { sessionId: extra, cwd, mcpServers: [] });
    seen.steps.push({ t: Date.now() - started, step: "session/load", error: loaded.error });
    clearTimeout(timer);
    return setTimeout(finish, 2000);
  }
  const mcpServers = scenario === "read-mcp" && extra
    ? [{ name: "probe", command: process.execPath, args: [path.resolve(extra)], env: [] }] : [];
  const sn = await send("session/new", { cwd, mcpServers });
  if (!sn.result) { seen.errors.push("session/new failed"); return finish(); }
  const sessionId = sn.result.sessionId;
  seen.steps.push({ step: "session/new", sessionId, options: options(sn) });
  if (scenario === "list") { clearTimeout(timer); return setTimeout(finish, 4000); }
  if (modelArg) {
    const m = await send("session/set_config_option", { sessionId, configId: "model", value: modelArg });
    seen.steps.push({ step: "model=" + modelArg, error: m.error });
  }
  if (levelArg) {
    const l = await send("session/set_config_option", { sessionId, configId: "thought_level", value: levelArg });
    seen.steps.push({ step: "thought_level=" + levelArg, error: l.error });
  }
  const p = await send("session/prompt", { sessionId, prompt: [{ type: "text", text: PROMPTS[scenario] }] });
  seen.steps.push({ t: Date.now() - started, step: "prompt done", error: p.error, stopReason: p.result && p.result.stopReason, usage: p.result && p.result.usage });
  clearTimeout(timer);
  setTimeout(finish, 2000);
})().catch((e) => { seen.errors.push(String((e && e.stack) || e)); finish(); });
