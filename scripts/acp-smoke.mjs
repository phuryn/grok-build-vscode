// Live ACP smoke against the real Codex, Claude, Muse and Antigravity CLIs.
//
// DELIBERATELY NOT in `npm test`: this needs real credentials and the network,
// can fail for reasons unrelated to the product, and spends model credits.
// This is a release plumbing gate, separate from the offline build. A person
// must also judge the per-provider render reports before shipping.
// No fixture fallback — a green run against a fake would be worse than no run.
//
// Run: npm run smoke:acp [-- --provider=codex|claude|muse|agy]
// Optional: CODEX_CLI_PATH / CLAUDE_CLI_PATH / MUSE_CLI_PATH (existing user CLI),
// ACP_SMOKE_<PROVIDER>_MODEL (must be advertised), ACP_SMOKE_<PROVIDER>_EFFORT
// (must be advertised; default the lowest),
// ACP_SMOKE_RPC_TIMEOUT_MS (90000), ACP_SMOKE_TURN_TIMEOUT_MS (180000),
// ACP_SMOKE_WORKFLOW_TIMEOUT_MS (300000), ACP_SMOKE_DELIVERY_TIMEOUT_MS (60000).
// Evidence: .verification/acp-smoke/<unique run>/ (never overwritten).
// Agent workspaces are separate OS-temp directories, removed even on failure.
// Real provider homes are preserved: relocating them would hide credentials
// and invalidate the resume check. The CLI's own session history remains.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createInterface } from "node:readline";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { smokeOutcome, hasClaudeAgentReceipt } from "./smoke-render-report.mjs";
import { agyWireEvidence } from "./smoke-desktop-trace.cjs";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const capabilities = ["initialize", "session/new", "streaming", "tool call", "permission", "cancellation", "resume"];
const nonempty = (value) => typeof value === "string" && value.trim().length > 0;
const errorText = (error) => String(error?.message ?? error);

export function permissionSmokeNotApplicable(provider) {
  return provider === "muse" ? "Muse Agent mode leaves approval policy to Muse; scratch writes may be pre-approved, and this smoke does not force an ask policy. Permission prompting is not exercised." : undefined;
}

export const SUBAGENT_PROMPT = "This is a delegation plumbing test. You MUST actually invoke your subagent/Agent tool exactly once, even though the task is trivial; answering yourself does not test it. Its only job: reply with the single word ok. Wait for the child to finish, then tell me what it said. Keep it minimal and do nothing else. Use the cheapest available model and lowest supported reasoning effort for the subagent.";
export function agySmokeCommand(platform = process.platform) {
  return `${platform === "win32" ? "Write-Output" : "echo"} afk-acp-smoke`;
}

export function agySubagentPrompt() {
  return `Use your invoke_subagent tool to start exactly one subagent. Its whole task: run the shell command \`${agySmokeCommand()}\` and report what it printed. Do not run the command yourself. When the subagent is done, reply with its report.`;
}
const AGY_SKILL = "afk-release-smoke";
const AGY_SKILL_DESCRIPTION = "A project skill for the ACP release smoke.";
const AGY_WRITE_FILE = "permission-write.txt";
export const WORKFLOW_PROMPT = "This is a workflow plumbing test. You MUST actually invoke your workflow tool, even though the task is trivial; answering yourself or launching ordinary subagents does not test it. Run exactly 2 steps, one agent per step. Step one: reply with the single word one. Step two: reply with the single word two. Declare both steps in the script's metadata before starting, wait for completion and report the result. Keep it minimal and do nothing else. Use the cheapest available model and lowest supported reasoning effort for both agents.";
export const STOP_SCENARIOS = ["stop workflow", "stop subagent"];
// Grok 1.0.41+ rejects an explicit per-agent model ("Explicit subagent model selection is unavailable for
// this catalog"): asked for the cheapest model, the model names one, every step fails in 0 ms and it relaunches
// the workflow. The session is already on the cheapest selectable model, so Grok is told not to set one.
export const GROK_WORKFLOW_PROMPT = WORKFLOW_PROMPT.replace("Use the cheapest available model and lowest", "Do not set a model for the agents; use the lowest");
if (GROK_WORKFLOW_PROMPT === WORKFLOW_PROMPT) throw new Error("WORKFLOW_PROMPT changed; update GROK_WORKFLOW_PROMPT");

export function inconclusive(code, message) {
  return Object.assign(new Error(message), { code });
}

/** Catalogs currently expose names/tiers, not comparable prices. Never invent an ID. */
export function selectSmokeModel(response, override, { requireEconomy = false } = {}) {
  const models = response?.models?.availableModels?.filter(m => nonempty(m?.modelId)) ?? [];
  assert(models.length, "session advertised no models");
  const rank = (m) => {
    const label = `${m.modelId} ${m.name ?? ""}`;
    const description = m.description ?? "";
    if (/cheapest|lowest.cost|most affordable/i.test(description)) return 0;
    if (/cheap|economical|cost.efficient|affordable/i.test(description)) return 1;
    if (/\bnano\b/i.test(label)) return 2;
    if (/\b(haiku|mini|luna|flash|small)\b/i.test(label)) return 3;
    if (/\bfast\b/i.test(label)) return 4;
    return Infinity;
  };
  const candidates = models.filter(m => !/^(default|auto)$/i.test(m.modelId));
  const ordered = [...candidates].sort((a, b) => rank(a) - rank(b));
  // Captured Muse catalogs: Muse's own families (Spark, Wonder, Ember) and their
  // privacy variants, no cost signals. Preserve the account's selected model
  // (including consent) rather than inventing a price order or opting it into
  // contributor data use.
  const sameSparkFamily = candidates.length > 0 && candidates.every(m => /^muse-[a-z]+-\d+(?:\.\d+)*(?:-contributor)?$/.test(m.modelId));
  const currentSpark = !requireEconomy && sameSparkFamily && candidates.find(m => m.modelId === response.models.currentModelId);
  const model = override ? models.find(m => m.modelId === override) : currentSpark || ordered[0];
  assert(model, `model override is not in the advertised catalog: ${override}`);
  assert(override || currentSpark || (!requireEconomy && candidates.length === 1) || Number.isFinite(rank(model)),
    "catalog has no recognizable economy tier or prices; set ACP_SMOKE_<PROVIDER>_MODEL to the cheapest advertised ID (see wire evidence)");
  assert(override || currentSpark || ordered.filter(m => rank(m) === rank(model)).length === 1,
    "catalog has tied economy tiers without prices; set ACP_SMOKE_<PROVIDER>_MODEL to the cheapest advertised ID (see wire evidence)");
  const effort = lowestSmokeEffort(model);
  return { modelId: model.modelId, effort, basis: override ? "env override" : currentSpark
    ? "account-selected Spark variant; catalog supplies no prices or economy tiers, cheapest is unproven"
    : candidates.length === 1 && !requireEconomy
    ? "only advertised concrete model" : "economy tier from advertised names/descriptions; catalog supplies no prices" };
}

/** Composer is an agent family, not necessarily part of a model ID. */
export function selectGrokLaneModel(session, override, composerOnly = false) {
  const available = session?.models?.availableModels ?? [];
  if (!composerOnly) return selectSmokeModel(session, override);
  const models = available.filter(m => /composer/i.test(`${m.modelId} ${m.name ?? ""} ${m._meta?.agentType ?? ""}`));
  if (!models.length) throw Object.assign(new Error(`subagent-composer unavailable: this session advertises no Composer agent/model; advertised: ${available.map(m => `${m.modelId} (agentType=${m._meta?.agentType ?? "unspecified"})`).join(", ") || "none"}. The ordinary subagent lane covers Grok Build; Composer-specific wire assertions cannot be exercised.`), { code: "GROK_COMPOSER_UNAVAILABLE" });
  return selectSmokeModel({ ...session, models: { ...session.models, availableModels: models } }, override);
}

/** Use the POST-switch menu: Claude removes effort entirely when Haiku is selected. */
export function selectSmokeEffort(response, model, override) {
  if (!Array.isArray(response?.configOptions)) return { effort: lowestSmokeEffort(model, override) };
  const options = response.configOptions.filter(o => o.category === "thought_level" || ["thought_level", "effort", "reasoning_effort"].includes(o.id));
  assert(options.length <= 1, "ambiguous reasoning config options");
  if (!options.length) return { effort: undefined };
  const option = options[0];
  assert(nonempty(option.id), "reasoning config option lacks id");
  const values = (option.options ?? []).flatMap(o => o.options ?? [o]).filter(o => o.value !== "default");
  if (!values.length) return { effort: undefined };
  return { effort: lowestSmokeEffort({ _meta: { reasoningEfforts: values } }, override), configId: option.id };
}

export function desktopSmokeCatalog(status) {
  return { models: { currentModelId: status.modelId, availableModels: status.models.map(m => ({ ...m, _meta: {
    supportsReasoningEffort: m.supportsReasoningEffort,
    reasoningEfforts: m.reasoningEfforts?.map(value => ({ value })),
  } })) } };
}

export function smokeScenario(argv, allowed) {
  const flags = argv.filter(a => a.startsWith("--scenario="));
  assert(flags.length <= 1, "provide only one --scenario");
  const scenario = flags[0]?.slice(11).replaceAll("-", " ");
  assert(!scenario || allowed.includes(scenario), `unknown scenario: ${scenario}; choose ${allowed.join(", ")}`);
  assert(!flags.length || scenario, "--scenario must name a scenario");
  return scenario;
}

/**
 * The lowest advertised effort, unless ACP_SMOKE_<PROVIDER>_EFFORT names one.
 * The override exists because "lowest" is not always admissible everywhere:
 * Muse began refusing effort `none` for workflow children (which inherit the
 * parent's route), so its workflow scenario could not run at the lowest effort.
 */
export function lowestSmokeEffort(model, override) {
  const offered = (model?._meta?.reasoningEfforts ?? []).map(e => typeof e === "string" ? e : e?.value).filter(nonempty);
  if (!offered.length) {
    assert(!model?._meta?.supportsReasoningEffort, "model supports effort but advertises no effort menu");
    return undefined;
  }
  if (override) {
    assert(offered.includes(override), `effort override is not advertised: ${override} (offered: ${offered.join(", ")})`);
    return override;
  }
  const effort = ["none", "minimal", "low", "medium", "high", "xhigh", "extra_high", "max", "ultra"].find(e => offered.includes(e));
  assert(effort, `unrecognized effort menu: ${offered.join(", ")}`);
  return effort;
}

export function delegationAttempted(frames, kind) {
  return frames.some(({ raw }) => kind === "workflow"
    ? raw?._meta?.claudeCode?.toolName === "Workflow" || raw?._meta?.["muse/workflow"]
      || raw?.sessionUpdate === "workflow_updated" || raw?.taskType === "workflow"
      || /^workflow$/i.test(raw?.title ?? "") || raw?._meta?.["x.ai/tool"]?.name === "workflow"
    : raw?.sessionUpdate?.startsWith("subagent_") || raw?._meta?.["muse/subagent"] === true || raw?._meta?.claudeCode?.subagent === true
      || raw?._meta?.claudeCode?.toolName === "Agent" || raw?._meta?.codex?.subagent
      || (["tool_call", "tool_call_update"].includes(raw?.sessionUpdate)
        && (raw.kind === "subagent" || raw.name === "invoke_subagent" || /^(Agent|spawn_subagent|Start subagent\b.*)$/i.test(raw.title ?? ""))));
}

export function matchesCliVersion(provider, version) {
  return provider === "agy" ? /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version.trim()) : new RegExp(provider, "i").test(version);
}

export function agySmokeEnv(env, credentialEnv) {
  const clean = credentialEnv(env);
  for (const key of Object.keys(clean)) {
    if (/^(GOOGLE_API_KEY|GOOGLE_APPLICATION_CREDENTIALS|AGY_CLI_DISABLE_AUTO_UPDATE|BROWSER)$/i.test(key)) delete clean[key];
  }
  return { ...clean, AGY_CLI_DISABLE_AUTO_UPDATE: "1", BROWSER: "none" };
}

export function selectAgySmokeEffort(response, override) {
  assert(Array.isArray(response?.configOptions), "agy did not return native config options");
  const choice = selectSmokeEffort(response, undefined, override);
  assert(!override || choice.effort === override, "agy did not advertise the requested thought level");
  return choice.effort;
}

export function checkAgySkill(frame, name, description) {
  assert.equal(frame?.raw?.sessionUpdate, "available_commands_update", "agy sent no command catalog");
  assert.equal(frame.update?.sessionUpdate, "available_commands_update", "agy normalizer lost the command catalog");
  for (const catalog of [frame.raw, frame.update]) {
    assert(Array.isArray(catalog.availableCommands), "malformed agy command catalog");
    const skill = catalog.availableCommands.filter(command => command?.name === name);
    assert.equal(skill.length, 1, "expected a unique project skill in the agy command menu");
    assert.equal(skill[0].description, description, "agy project skill menu row lost its description");
    assert(skill[0].input === undefined || skill[0].input === null || typeof skill[0].input?.hint === "string",
      "malformed agy skill command input");
  }
  return "agy advertised the scratch project skill once, with a valid normalized menu row";
}

export const agyChildCall = id => typeof id === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}:call_/i.test(id);

export function checkAgySubagent(frames, sessionId, isSubagentToolCall, settle) {
  const own = frames.filter(f => f.sessionId === sessionId);
  const launches = own.filter(f => f.raw?.sessionUpdate === "tool_call" && f.raw.name === "invoke_subagent");
  if (!launches.length && !delegationAttempted(own, "subagent") && !own.some(f => isSubagentToolCall(f.update))) {
    throw inconclusive("MODEL_DID_NOT_DELEGATE", "model did not delegate; no subagent launch observed (no retry)");
  }
  assert.equal(launches.length, 1, "expected one named invoke_subagent launch");
  const { raw, update, childSessionId } = launches[0];
  assert(isSubagentToolCall(update) && childSessionId === undefined && nonempty(update.child_session_id),
    "invoke_subagent did not create a parent card with a child stream");
  assert(nonempty(raw.rawInput?.Role) && nonempty(raw.rawInput?.Prompt) && nonempty(raw.rawInput?.TypeName),
    "invoke_subagent lacks the 1.5.19 flat arguments");
  assert(update.rawInput?.description === raw.rawInput.Role && update.rawInput?.prompt === raw.rawInput.Prompt
    && update.rawInput?.subagent_type === raw.rawInput.TypeName, "flat launch arguments did not normalize into card fields");
  assert(settle.some(u => u.toolCallId === raw.toolCallId && u.status === "completed"), "agy did not settle the card at turn end");
  const child = own.filter(f => agyChildCall(f.raw?.toolCallId));
  if (!child.length) throw inconclusive("NOT_OBSERVED", "agy delegated but emitted no named child tool calls");
  assert(child.every(f => f.update?.toolCallId === f.raw.toolCallId && f.childSessionId === update.child_session_id),
    "named child tool call did not route to its card");
  assert(child.some(f => f.raw.sessionUpdate === "tool_call") && child.some(f => f.update.status === "completed"),
    "agy child stream lacks a launch or completed tool call");
  return `one settled subagent card; ${child.length} named child tool frames routed to its stream`;
}

/** Consume normalized parent cards and only the child stream belonging to that card. */
export function checkSubagents(frames, sessionId, isSubagentToolCall) {
  assert(!frames.some(f => hasClaudeAgentReceipt(f.update)), "Claude launch receipt is not a subagent result or reply");
  const calls = new Map();
  for (const frame of frames.filter(f => f.sessionId === sessionId && f.childSessionId === undefined)) {
    const u = frame.update;
    if (!["tool_call", "tool_call_update"].includes(u?.sessionUpdate)) continue;
    if (u.sessionUpdate === "tool_call" && isSubagentToolCall(u)) {
      assert(nonempty(u.toolCallId), "normalized subagent card lacks toolCallId");
      calls.set(u.toolCallId, { ...u });
    } else if (calls.has(u.toolCallId)) {
      Object.assign(calls.get(u.toolCallId), Object.fromEntries(Object.entries(u).filter(([, v]) => v !== undefined)));
    }
  }
  if (!calls.size) {
    assert(!delegationAttempted(frames, "subagent"), "delegation wire evidence produced no normalized subagent card");
    throw inconclusive("MODEL_DID_NOT_DELEGATE", "model did not delegate; no subagent launch observed (no retry)");
  }
  let backgroundCount = 0;
  for (const call of calls.values()) {
    const output = typeof call.rawOutput === "string" ? call.rawOutput : call.rawOutput?.output;
    // A launch receipt proves only that the task started. It cannot satisfy
    // the result check if a later completion edge has no summary.
    const background = frames.some(f => f.sessionId === sessionId && f.raw?.toolCallId === call.toolCallId
      && (f.raw?._meta?.claudeCode?.toolResponse?.isAsync === true || hasClaudeAgentReceipt(f.raw)));
    if (background && call.status === "background") {
      assert(!nonempty(output) && !(call.content ?? []).some(b => nonempty(b.content?.text)), "background subagent has an unexpected result");
      backgroundCount++;
      continue;
    }
    assert.equal(call.status, "completed", `subagent ${call.toolCallId} did not complete successfully`);
    const content = !background && (call.content ?? []).some(b => nonempty(b.content?.text));
    const child = call.child_session_id;
    const childOutput = nonempty(child) && frames.some(f => (f.childSessionId ?? f.sessionId) === child
      && f.update?.sessionUpdate === "agent_message_chunk" && nonempty(f.update.content?.text));
    assert(nonempty(output) || content || childOutput, `subagent ${call.toolCallId} has no non-empty normalized result/child output`);
  }
  return `${calls.size} normalized subagent card(s): ${backgroundCount} in background (completion not reported), ${calls.size - backgroundCount} completed with non-empty result`;
}

export function checkClaudeSubagentText(frames, sessionId, expectedCards) {
  const cards = frames.filter(f => f.sessionId === sessionId && f.childSessionId === undefined
    && f.update?.sessionUpdate === "tool_call" && f.update._meta?.claudeCode?.subagent === true);
  const ids = expectedCards ?? [...new Set(cards.map(f => f.update.toolCallId))];
  assert(ids.length, "no normalized Claude subagent card");
  assert(!frames.some(f => f.sessionId === sessionId && f.raw?._meta?.claudeCode?.parentToolUseId
    && f.childSessionId === undefined && ["agent_message_chunk", "user_message_chunk"].includes(f.update?.sessionUpdate)),
  "Claude child text leaked into the parent transcript");
  for (const id of ids) {
    const card = cards.find(f => f.update.toolCallId === id && f.update.child_session_id === id);
    assert(card, `Claude card ${id} lacks its child stream ID`);
    const sent = frames.slice(frames.indexOf(card) + 1).filter(f => f.sessionId === sessionId && f.childSessionId === id);
    if (sent.some(f => f.update?.sessionUpdate === "agent_message_chunk" && nonempty(f.update.content?.text))) continue;
    // The hand-off is a child's last act, so a child that answered only through
    // it will send no text: an unproven check, not a broken stream.
    if (sent.some(f => f.raw?._meta?.claudeCode?.toolName === "SubagentHandback")) {
      throw inconclusive("NOT_OBSERVED", `Claude card ${id}: the child answered only through SubagentHandback, so no live child text was sent`);
    }
    assert.fail(`Claude card ${id} received no child text`);
  }
  return ids;
}

/** All snapshots are parsed by the shipped parseRunProgressUpdate before this check. */
export function checkWorkflow(frames, provider) {
  const progress = frames.map(f => f.workflow).filter(p => p?.kind === "workflow");
  if (!progress.length) {
    assert(!delegationAttempted(frames, "workflow"), "workflow launch observed but no parsed workflowUpdate arrived");
    throw inconclusive("MODEL_DID_NOT_DELEGATE", "model did not delegate; no workflow launch observed (no retry)");
  }
  const id = progress[0].id;
  assert(progress.every(p => p.id === id), "expected one workflow, received unrelated run IDs");
  const last = progress.at(-1);
  assert(last.done && !last.failed && !last.cancelled, `workflow ${id} did not finish successfully (${last.phase})`);
  const roster = provider === "muse" ? "agents" : "phases";
  assert(progress.some(p => p[roster]?.length >= 2), `workflow ${id} never showed >=2 ${roster}`);
  if (provider === "claude") {
    // seedWorkflow comes from a second real normalizer fed ONLY Workflow tool
    // frames: AIR progress cannot manufacture the up-front script declaration.
    const seedFrame = frames.find(f => f.seedWorkflow?.id === id);
    const seed = seedFrame?.seedWorkflow;
    assert(seed?.phases?.length >= 2, "Workflow script metadata did not seed >=2 steps up front");
    const titles = seed.phases.map(p => p.title);
    assert(progress[0].phases?.length === titles.length, "first workflow update omitted declared steps");
    assert(progress.every(p => p.phases?.length === titles.length
      && p.phases.every((phase, i) => phase.title === titles[i])), "workflow steps were discovered late or changed order");
    const taskIds = new Set(frames.filter(f => f.raw?.toolCallId === seedFrame.raw.toolCallId)
      .flatMap(f => [f.raw.asyncTaskId, f.raw._meta?.claudeCode?.toolResponse?.taskId]).filter(nonempty));
    const tasks = frames.map(f => f.raw).filter(u => taskIds.has(u?.asyncTaskId));
    assert(tasks.some(u => u.sessionUpdate === "async_task_spawned" && u.taskType === "workflow")
      && tasks.some(u => u.sessionUpdate === "async_task_progress")
      && tasks.some(u => u.sessionUpdate === "async_task_state_update" && u.state === "completed"),
    "Workflow lacks correlated AIR spawn/progress/completion events");
  }
  return `workflow ${id}: >=2 ${roster}, parsed done=true (${progress.length} snapshots)${provider === "claude" ? "; all steps seeded from script metadata" : ""}`;
}

export function isMuseDeliveryChunk(message, sessionId, launchSettled, workflowDone) {
  return launchSettled && workflowDone && message.method === "session/update"
    && message.params?.sessionId === sessionId && message.params.update?.sessionUpdate === "agent_message_chunk"
    && message.params.update.content?.type === "text" && nonempty(message.params.update.content.text);
}

export function timeoutMs(value, fallback) {
  const ms = value === undefined ? fallback : Number(value);
  assert(Number.isSafeInteger(ms) && ms > 0 && ms <= 2_147_483_647, `invalid timeout: ${value}`);
  return ms;
}

export function bounded(promise, what, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error(`${what} never arrived within ${ms}ms`), { code: "ACP_SMOKE_TIMEOUT" })), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/** An approval is chosen from the WIRE before inspecting normalization. */
export function approvalOption(params) {
  const options = Array.isArray(params?.options) ? params.options : [];
  return options.find((o) => o?.kind === "allow_once" && nonempty(o.optionId))
    ?? options.find((o) => o?.kind === "allow_always" && nonempty(o.optionId));
}

export function checkPermission(raw, normalized, sessionId, selectedId, expectedInput = raw.toolCall?.rawInput) {
  assert.equal(raw.sessionId, sessionId, "permission sessionId does not match the prompt");
  assert.equal(normalized.sessionId, sessionId, "normalization lost permission sessionId");
  assert(nonempty(raw.toolCall?.toolCallId), "permission lacks toolCall.toolCallId");
  assert.equal(normalized.toolCall?.toolCallId, raw.toolCall.toolCallId, "normalization lost toolCallId");
  assert(nonempty(normalized.toolCall.title), "normalized permission lacks a usable title");
  assert(Array.isArray(raw.options) && raw.options.length > 0, "permission lacks options");
  for (const option of raw.options) {
    assert(nonempty(option.optionId) && nonempty(option.name), "malformed permission option");
    assert(["allow_once", "allow_always", "reject_once", "reject_always"].includes(option.kind), "unknown permission kind");
  }
  assert(normalized.options?.some((o) => o.optionId === selectedId), "normalization lost the selected approval option");
  assert.deepEqual(normalized._meta, raw._meta, "normalization lost permission metadata");
  assert.deepEqual(normalized.toolCall.rawInput, expectedInput, "normalization lost tool input");
}

export function checkTools(updates, normalize, expectedFile) {
  const starts = new Map();
  // The two adapters disagree about WHERE a tool's arguments arrive, and the
  // host does not care. codex-acp names the file in the opening `tool_call`;
  // claude-agent-acp opens with a placeholder ("Read File", empty rawInput, no
  // locations) and fills the path in on a following `tool_call_update`.
  // `refreshToolRowFromUpdate` in media/chat.js merges those frames by id for
  // exactly this reason -- "arguments accumulate across updates (`{}` ->
  // `{file_path}` -> `{file_path, limit}`), so merge rather than replace or a
  // later, sparser update would drop the path". Reading only the opening frame
  // would pin Codex's framing as if it were the protocol and fail a provider
  // the product renders correctly.
  const merged = new Map();
  const completed = new Set();
  let patches = 0;
  for (const raw of updates) {
    if (!["tool_call", "tool_call_update"].includes(raw?.sessionUpdate)) continue;
    assert(nonempty(raw.toolCallId), "tool update lacks toolCallId");
    const value = normalize(raw).update;
    assert.equal(value?.sessionUpdate, raw.sessionUpdate, "normalization lost tool frame type");
    assert.equal(value?.toolCallId, raw.toolCallId, "normalization lost toolCallId");
    if (raw.sessionUpdate === "tool_call") {
      assert(nonempty(value.title) && nonempty(value.kind), "tool_call lacks title/kind after normalization");
      starts.set(raw.toolCallId, value);
    } else {
      patches++;
      assert(starts.has(raw.toolCallId), `tool_call_update ${raw.toolCallId} has no preceding tool_call`);
    }
    if (value.status !== undefined) {
      assert(["pending", "in_progress", "completed", "failed"].includes(value.status), `invalid tool status: ${value.status}`);
    }
    if (value.content !== undefined) assert(Array.isArray(value.content), "tool content is not an array");
    if (raw.rawOutput && typeof raw.rawOutput.formatted_output === "string") {
      assert.equal(value.rawOutput.output, raw.rawOutput.formatted_output, "formatted_output was not normalized");
    }
    for (const block of value.content ?? []) {
      assert(nonempty(block.type), "tool content block lacks type");
      if (block.type === "diff") {
        assert(nonempty(block.path) && typeof block.newText === "string", "malformed tool diff");
        assert(typeof block.oldText === "string", "diff oldText was not normalized");
      }
    }
    const accumulated = merged.get(raw.toolCallId) ?? { rawInput: {}, input: {}, locations: [] };
    for (const key of ["rawInput", "input"]) {
      if (value[key] && typeof value[key] === "object") {
        accumulated[key] = { ...accumulated[key], ...value[key] };
      }
    }
    if (Array.isArray(value.locations) && value.locations.length) accumulated.locations = value.locations;
    merged.set(raw.toolCallId, accumulated);
    if (value.status === "completed") completed.add(raw.toolCallId);
  }
  assert(starts.size > 0, "file-read prompt produced no tool_call");
  assert(patches > 0, "file-read prompt produced no tool_call_update");
  assert(completed.size > 0, "file-read prompt produced no completed tool call");
  if (expectedFile) {
    assert([...completed].some((id) => {
      const call = merged.get(id);
      // Match tool inputs/locations, never the assistant's prose or output.
      return JSON.stringify([call.rawInput, call.input, call.locations]).includes(expectedFile);
    }), `no completed tool references the requested file ${expectedFile} in its input/locations`);
  }
  return `${starts.size} tool_call, ${patches} tool_call_update, ${completed.size} completed`;
}

function inside(base, target) {
  const relative = path.relative(base, target);
  return relative === "" || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`));
}

// Check both lexical and real paths so a client-delegated write cannot follow
// an agent-created symlink out of this run's scratch directory.
function scratchPath(base, target, writing = false) {
  assert(nonempty(target), "client filesystem request lacks path");
  const resolved = path.resolve(base, target);
  assert(inside(base, resolved), `client filesystem request outside scratch: ${resolved}`);
  const existing = writing && !fs.existsSync(resolved) ? path.dirname(resolved) : resolved;
  assert(inside(fs.realpathSync(base), fs.realpathSync(existing)), `client filesystem symlink outside scratch: ${resolved}`);
  return resolved;
}

export function agyWriteApproval(params, cwd, sessionId) {
  const call = params?.toolCall;
  if (!nonempty(sessionId) || params?.sessionId !== sessionId || call?.name !== "write_file" || call.kind !== "edit") return undefined;
  const target = call.rawInput?.Path;
  try {
    if (path.relative(path.join(cwd, AGY_WRITE_FILE), scratchPath(cwd, target, true))) return undefined;
  } catch { return undefined; }
  return agyOnceOption(params.options);
}

function agyOnceOption(options) {
  return Array.isArray(options) ? options.find(option => option?.kind === "allow_once" && nonempty(option.optionId)) : undefined;
}

export function agyCommandApproval(params, sessionId, platform = process.platform) {
  const call = params?.toolCall;
  const command = agySmokeCommand(platform);
  if (!nonempty(sessionId) || params?.sessionId !== sessionId || call?.name !== "run_command" || call.kind !== "execute"
    || call.rawInput?.CommandLine !== command || (call.rawInput.command !== undefined && call.rawInput.command !== command)) return undefined;
  return agyOnceOption(params.options);
}

export function checkAgyCommandCompletion(frames, sessionId, toolCallId) {
  const command = agySmokeCommand();
  const frame = frames.find(f => f.sessionId === sessionId && f.raw?.toolCallId === toolCallId
    && f.raw?.name === "run_command" && f.raw.status === "completed" && f.raw.rawInput?.CommandLine === command
    && f.update?.toolCallId === toolCallId && f.update.tool === "run_command"
    && f.update.status === "completed" && f.update.rawInput?.command === command);
  assert(frame, `approved agy command ${toolCallId} did not complete with a normalized command update`);
}

export function checkAgyCompact(result, frames, before, version, compactSignal) {
  assert(!result?.error, "agy /compact returned an error");
  assert.equal(result?.stopReason, "end_turn", "agy /compact did not finish with end_turn");
  const prose = frames.filter(u => u?.sessionUpdate === "agent_message_chunk").map(u => u.content?.text).join("");
  const signals = [...frames.map(compactSignal), compactSignal(prose)];
  assert(!signals.includes("failed"), "agy reported compaction failed");
  const after = frames.findLast(u => u?.sessionUpdate === "usage_update" && Number.isFinite(u.used))?.used;
  const note = signals.includes("completed") ? "agy reported compaction complete"
    : version === "1.5.19" ? "agy 1.5.19 sends no compaction signal over ACP" : "no compaction signal was reported";
  return `advertised /compact accepted and returned end_turn; context used: ${before ?? "not reported"} → ${after ?? "not reported"}; ${note}`;
}

export function checkAgyRead(frames, expectedFile, requireWindowsPath = false) {
  const start = frames.find(f => f.raw?.sessionUpdate === "tool_call" && f.raw?.name === "read_file"
    && nonempty(f.raw.rawInput?.Path) && !path.relative(expectedFile, f.raw.rawInput.Path));
  assert(start, "read_file did not name the scratch file in Path");
  const end = frames.find(f => f.raw?.toolCallId === start.raw.toolCallId && f.raw?.sessionUpdate === "tool_call_update" && f.raw.status === "completed");
  assert.equal(end?.raw?.name, "read_file", "completed agy read lost its wire name");
  for (const frame of [start, end]) {
    assert.equal(frame.update?.tool, "view_file", "agy read did not normalize to view_file");
    assert(nonempty(frame.raw.rawInput?.Path) && !path.relative(expectedFile, frame.raw.rawInput.Path),
      "agy read lacks the scratch file in its native Path argument");
    assert.equal(frame.update.rawInput?.file_path, frame.raw.rawInput.Path, "agy Path did not normalize to file_path");
  }
  const paths = end.raw.locations ?? [];
  if (requireWindowsPath) assert(paths.some(location => /^\/[A-Za-z]:\//.test(location.path)), "agy 1.5.19 did not emit the recorded Windows location shape");
  assert(paths.length, "completed agy read has no file location");
  for (const [index, location] of paths.entries()) {
    assert.equal(end.update.locations?.[index]?.path, location.path.replace(/^\/(?=[A-Za-z]:\/)/, ""), "agy read location was not normalized");
  }
  assert(end.update.locations.some(location => !path.relative(expectedFile, location.path)), "agy read location does not point to the scratch file");
  return "read_file completed; Path and locations normalized for the scratch file";
}

export function checkAgyWriteDiff(frames, expectedFile) {
  const end = frames.find(f => f.raw?.name === "write_file" && f.raw.status === "completed"
    && nonempty(f.raw.rawInput?.Path) && !path.relative(expectedFile, f.raw.rawInput.Path));
  assert(end?.update?.tool === "write_file" && end.update.status === "completed", "agy scratch write has no completed normalized tool update");
  const rawDiff = end.raw.content?.find(block => block.type === "diff");
  assert(rawDiff, "agy did not return a write diff");
  const diff = end.update.content?.find(block => block.type === "diff");
  assert(nonempty(diff?.path) && !path.relative(expectedFile, diff.path), "agy write diff path did not normalize to the scratch file");
  assert(typeof rawDiff.newText === "string" && diff.newText === rawDiff.newText, "agy write diff lost the written text");
}

export class Peer {
  constructor(spec, cwd, evidence, rpcMs, turnMs, TerminalManager, backend, seedBackend, parseProgress) {
    this.cwd = cwd;
    this.agy = backend.provider === "agy";
    this.backend = backend;
    this.rpcMs = rpcMs;
    this.turnMs = turnMs;
    this.nextId = 0;
    this.pending = new Map();
    this.events = [];
    this.normalized = [];
    this.listeners = new Set();
    this.terminals = new TerminalManager();
    this.terminalIds = new Set();
    const authIds = new Set();
    this.record = (direction, message) => {
      const event = { at: new Date().toISOString(), direction, message };
      if (this.agy && (direction === "send" || direction === "receive")) {
        if (direction === "send" && message.method === "authenticate") authIds.add(message.id);
        const method = direction === "receive" && !message.method && authIds.has(message.id) ? "authenticate" : message.method;
        fs.appendFileSync(evidence, `${JSON.stringify({ ...event, message: agyWireEvidence(message, method) })}\n`);
      } else fs.appendFileSync(evidence, `${JSON.stringify(event)}\n`);
      this.events.push(event);
      return event;
    };
    // This is the product's command/args/env/shell, including CODEX_PATH or
    // CLAUDE_CODE_EXECUTABLE and ELECTRON_RUN_AS_NODE, without extra CLI flags.
    this.proc = spawn(spec.command, spec.args, {
      cwd, env: spec.env, shell: spec.shell, windowsHide: true,
      detached: process.platform !== "win32", stdio: ["pipe", "pipe", "pipe"],
    });
    this.closed = new Promise((resolve) => this.proc.once("close", resolve));
    this.proc.once("error", (e) => this.fail(new Error(`adapter spawn: ${e.message}`)));
    this.proc.once("exit", (code, signal) => this.fail(new Error(`adapter exited (code=${code}, signal=${signal})`)));
    for (const [name, stream] of [["stdin", this.proc.stdin], ["stdout", this.proc.stdout], ["stderr", this.proc.stderr]]) {
      stream.on("error", (e) => this.fail(new Error(`adapter ${name}: ${e.message}`)));
    }
    this.proc.stderr.on("data", (data) => { if (!this.agy) this.record("stderr", data.toString()); });
    this.load = async (sessionId) => {
      this.childReplay = await backend.prepareChildReplay?.(sessionId, cwd);
      try {
        const loaded = await this.request("session/load", { sessionId, cwd, mcpServers: [], ...(this.agy ? backend.sessionParams(cwd) : {}) });
        if (this.agy) backend.turnEnded("completed");
        return loaded;
      }
      finally { this.childReplay = undefined; }
    };
    const recordUpdate = (sessionId, raw, meta) => {
      const normalized = backend.normalizeUpdate(raw, meta);
      const seed = raw?._meta?.claudeCode?.toolName === "Workflow"
        ? seedBackend.normalizeUpdate(raw, meta).workflowUpdate : undefined;
      // Normalizers own mutable workflow buffers. Retain each instant, not
      // references that a later completed snapshot could retroactively fill.
      const frame = structuredClone({ sessionId, raw, update: normalized.update, childSessionId: normalized.childSessionId,
        workflow: parseProgress(normalized.workflowUpdate ?? normalized.update), seedWorkflow: parseProgress(seed),
        ignored: !Object.entries(normalized).some(([key, value]) => key !== "meta" && value !== undefined) });
      this.normalized.push(frame);
      this.record("normalized", frame);
      if (this.childReplay && normalized.childSessionId === undefined && typeof normalized.update?.child_session_id === "string") {
        for (const child of this.childReplay(normalized.update.child_session_id)) recordUpdate(sessionId, child, undefined);
      }
    };
    this.rl = createInterface({ input: this.proc.stdout });
    this.rl.on("error", (e) => this.fail(e));
    this.rl.on("line", (line) => {
      try {
        const message = JSON.parse(line);
        assert.equal(message.jsonrpc, "2.0", "adapter emitted non-JSON-RPC stdout");
        this.record("receive", message);
        if (["session/update", "_x.ai/session_notification", "x.ai/session_notification", "_x.ai/session/update", "x.ai/session/update"].includes(message.method)) {
          const { update: raw, sessionId, _meta } = message.params;
          recordUpdate(sessionId, raw, _meta);
        }
        if (message.method && message.id !== undefined) {
          // Handle concurrently: an outstanding permission or terminal request
          // must never stop reception of the response to another RPC.
          void bounded(this.handleRequest(message), `client handler ${message.method}`, turnMs)
            .then((result) => this.send({ jsonrpc: "2.0", id: message.id, result }))
            .catch((e) => {
              this.record("client-error", errorText(e));
              this.send({ jsonrpc: "2.0", id: message.id, error: { code: -32603, message: errorText(e) } });
            });
        } else if (message.id !== undefined) {
          const pending = this.pending.get(message.id);
          if (pending) {
            this.pending.delete(message.id);
            if (message.error) {
              const error = this.agy ? agyWireEvidence(message, pending.method).error : message.error;
              pending.reject(new Error(error ? `${pending.method}: ${JSON.stringify(error)}` : "agy authenticate failed"));
            }
            else if (Object.hasOwn(message, "result")) pending.resolve(message.result);
            else pending.reject(new Error(`${pending.method}: response lacks result/error`));
          }
        }
        for (const listener of this.listeners) listener(message);
      } catch (e) {
        this.record("wire-error", { line, error: errorText(e) });
        this.fail(e);
      }
    });
  }

  fail(error) {
    this.failure ??= error;
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
  }

  send(message) {
    if (this.failure) return;
    try {
      this.record("send", message);
      this.proc.stdin.write(`${JSON.stringify(message)}\n`, (e) => { if (e) this.fail(e); });
    } catch (e) { this.fail(e); }
  }

  request(method, params, ms = this.rpcMs) {
    if (this.failure) return Promise.reject(new Error(`not exercised: connection unavailable after ${errorText(this.failure)}`));
    const id = ++this.nextId;
    const response = new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.send({ jsonrpc: "2.0", id, method, params });
    });
    return bounded(response, `${method} response`, ms).catch((e) => {
      // A timed-out RPC may still be running. A failed prompt may instead be
      // an auth/network outage. Do not queue turns behind either and multiply
      // the failure. Shape assertions still run independently; resume gets a
      // fresh process, so remains independently exercisable.
      if (e.code === "ACP_SMOKE_TIMEOUT" || method === "session/prompt") this.fail(e);
      throw e;
    }).finally(() => this.pending.delete(id));
  }

  notify(method, params) { this.send({ jsonrpc: "2.0", method, params }); }

  async waitUntil(predicate, what, ms) {
    const deadline = Date.now() + ms;
    while (!predicate()) {
      if (this.failure) throw this.failure;
      if (Date.now() >= deadline) throw Object.assign(new Error(`${what} never arrived within ${ms}ms`), { code: "ACP_SMOKE_TIMEOUT" });
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }

  async handleRequest({ method, params }) {
    if (["_x.ai/session_notification", "x.ai/session_notification", "_x.ai/session/update", "x.ai/session/update"].includes(method)) return {};
    if (method === "session/request_permission") {
      const option = this.agy ? this.agyApprove?.(params) : approvalOption(params);
      // Even malformed permission requests receive an immediate response.
      return option ? { outcome: { outcome: "selected", optionId: option.optionId } }
        : { outcome: { outcome: "cancelled" } };
    }
    assert(!this.agy, "agy owns its filesystem and terminal tools");
    if (method === "fs/read_text_file") {
      const content = fs.readFileSync(scratchPath(this.cwd, params.path), "utf8");
      const lines = content.split("\n");
      return { content: params.line !== undefined || params.limit !== undefined
        ? lines.slice((params.line ?? 1) - 1, params.limit === undefined ? undefined : (params.line ?? 1) - 1 + params.limit).join("\n")
        : content };
    }
    if (method === "fs/write_text_file") {
      assert.equal(typeof params.content, "string", "write content is not text");
      fs.writeFileSync(scratchPath(this.cwd, params.path, true), params.content);
      return {};
    }
    if (method === "terminal/create") {
      const cwd = scratchPath(this.cwd, params.cwd || this.cwd);
      const result = this.terminals.create({ ...params, cwd });
      this.terminalIds.add(result.terminalId);
      return result;
    }
    assert(this.terminalIds.has(params?.terminalId), `unsupported client request ${method}`);
    if (method === "terminal/output") return this.terminals.output(params.terminalId);
    if (method === "terminal/wait_for_exit") {
      try { return await bounded(this.terminals.waitForExit(params.terminalId), `${method} ${params.terminalId}`, this.turnMs); }
      catch (e) { this.terminals.kill(params.terminalId); throw e; }
    }
    if (method === "terminal/kill") { this.terminals.kill(params.terminalId); return {}; }
    if (method === "terminal/release") { this.terminals.release(params.terminalId); return {}; }
    throw new Error(`unsupported client request ${method}`);
  }

  prompt(sessionId, text, agyApprove) {
    const turn = { from: this.events.length, sessionId, settled: false };
    if (agyApprove) this.agyApprove = agyApprove;
    turn.promise = this.request("session/prompt", { sessionId, prompt: [{ type: "text", text }] }, this.turnMs)
      .then(result => {
        if (this.agy) turn.normalizedEnd = this.backend.turnEnded(result?.stopReason === "cancelled" ? "cancelled" : "completed");
        return result;
      }, error => {
        if (this.agy) this.backend.turnEnded("failed");
        throw error;
      })
      .finally(() => {
        if (this.agyApprove === agyApprove) this.agyApprove = undefined;
        turn.settled = true;
      });
    turn.id = this.nextId;
    // Observation may fail before we await the prompt. Keep its rejection handled.
    void turn.promise.catch(() => {});
    return turn;
  }

  received(from, method, sessionId) {
    return this.events.slice(from).filter((e) => e.direction === "receive" && e.message.method === method
      && e.message.params?.sessionId === sessionId).map((e) => e.message.params);
  }

  async onLiveChunk(turn, action) {
    let listener;
    const activity = new Promise((resolve, reject) => {
      listener = (m) => {
        if (m.method !== "session/update" || m.params?.sessionId !== turn.sessionId) return;
        const update = m.params.update;
        if (update?.sessionUpdate !== "agent_message_chunk" || update.content?.type !== "text" || !nonempty(update.content.text)) return;
        this.listeners.delete(listener);
        if (turn.settled) { reject(new Error("turn ended before live action")); return; }
        // Send in this notification callback, not after a sleep or an idle RPC.
        try { resolve(action()); } catch (e) { reject(e); }
      };
      this.listeners.add(listener);
    });
    const ended = turn.promise.then(() => { throw new Error("prompt ended before a live agent_message_chunk arrived"); });
    try { return await bounded(Promise.race([activity, ended]), "live agent_message_chunk and action response", this.turnMs); }
    finally { this.listeners.delete(listener); }
  }

  async stop() {
    this.terminals.disposeAll();
    try {
      // EOF lets the adapter dispose its own CLI, flush history and release the
      // scratch cwd. It also works on hosts that prohibit process-tree kills.
      this.proc.stdin.end();
      try { await bounded(this.closed, "adapter shutdown after stdin EOF", 10_000); }
      catch {
        // Kill only this smoke's process tree, including adapter-owned tools.
        if (this.proc.pid && this.proc.exitCode === null && this.proc.signalCode === null) {
          if (process.platform === "win32") {
            try {
              execFileSync("taskkill", ["/PID", String(this.proc.pid), "/T", "/F"], { windowsHide: true, timeout: 10_000, stdio: "pipe" });
            } catch (e) {
              // The process can exit between the liveness check and taskkill.
              try { await bounded(this.closed, "adapter exit after taskkill failure", 5_000); }
              catch { throw e; }
            }
          } else {
            try { process.kill(-this.proc.pid, "SIGKILL"); } catch (e) { if (e.code !== "ESRCH") throw e; }
          }
        }
        await bounded(this.closed, "adapter process-tree shutdown", 15_000);
      }
    } finally {
      this.fail(new Error("adapter connection closed for cleanup"));
      this.rl.close();
      // A denied kill is reported as cleanup FAIL, but must not keep the smoke
      // itself alive forever through inherited pipe/process handles.
      this.proc.stdin.destroy();
      this.proc.stdout.destroy();
      this.proc.stderr.destroy();
      this.proc.unref();
    }
  }
}

/** Locate only existing user CLIs; explicitly refuse the product's test hooks. */
function resolveCli(provider, locate) {
  for (const name of ["GROK_TEST_CODEX_ACP_ADAPTER_PATH", "GROK_TEST_CLAUDE_ACP_ADAPTER_PATH"]) {
    assert(!process.env[name], `refusing fixture override ${name}; this smoke only runs real adapters`);
  }
  // npm run prepends dependency .bin directories. In this repository that
  // silently selects codex-acp's transitive Codex, not the user's own CLI.
  const env = { ...process.env };
  const pathKey = Object.keys(env).find((key) => key.toLowerCase() === "path") || "PATH";
  env[pathKey] = (env[pathKey] || "").split(path.delimiter)
    .filter((entry) => !/[\\/]node_modules[\\/]\.bin[\\/]?$/i.test(entry)).join(path.delimiter);
  const cli = locate({ env, configuredPath: process.env[`${provider.toUpperCase()}_CLI_PATH`] });
  if (provider === "agy" && !cli) throw new Error("Install agy or put its executable on PATH. The desktop and direct smoke use the product locator.");
  if (!cli) throw new Error([
    `No real ${provider} CLI found.`,
    "This check exists to exercise the REAL agent, so it will not fall back to",
    "the test fixture — a green run against a fake would be worse than no run.",
    `Put ${provider} on PATH, or set ${provider.toUpperCase()}_CLI_PATH to it, and make sure its credentials already exist.`,
  ].join("\n"));
  assert(!/fake-|[\\/]fixtures[\\/]/i.test(cli), `refusing fixture CLI: ${cli}`);
  return cli;
}

function probeCli(cli, args, cwd, agyEnv) {
  const shell = process.platform === "win32" && /\.(cmd|bat)$/i.test(cli);
  // Only a discovered executable and these fixed probe arguments reach a shell.
  const command = shell ? `"${cli}"` : cli;
  assert(!shell || !/["%\r\n]/.test(cli), "CLI shim path cannot be safely quoted for cmd.exe");
  const result = spawnSync(command, args, { cwd, env: agyEnv, encoding: "utf8", timeout: 30_000, windowsHide: true, shell, stdio: ["ignore", "pipe", agyEnv ? "ignore" : "pipe"] });
  if (result.error || result.status !== 0) {
    if (agyEnv) throw new Error("agy --version failed");
    throw new Error(`${args.join(" ")} probe failed (${result.error?.code ?? result.status}): ${String(result.stderr || result.stdout || result.error?.message).trim()}`);
  }
  // Codex login status uses stderr. Preserve that verdict instead of printing
  // an empty status or inspecting the credential file ourselves.
  return [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
}

async function main() {
  const selected = process.argv.slice(2);
  const scenario = smokeScenario(selected, ["plain reply", "subagent", "workflow", "fork", ...STOP_SCENARIOS]);
  assert(selected.every(a => /^--provider=(codex|claude|muse|agy)$/.test(a) || a.startsWith("--scenario="))
    && selected.filter(a => a.startsWith("--provider=")).length <= 1, "usage: npm run smoke:acp -- --provider=codex|claude|muse|agy [--scenario=plain-reply|subagent|workflow|fork|stop-workflow|stop-subagent]");
  const chosenProvider = selected.find(a => a.startsWith("--provider="))?.slice(11);
  const stopScenario = STOP_SCENARIOS.includes(scenario);
  assert(!stopScenario || ["claude", "muse"].includes(chosenProvider), "select --provider=claude or --provider=muse for card Stop");
  assert(scenario !== "fork" || !chosenProvider || ["codex", "claude", "muse"].includes(chosenProvider),
    "the fork scenario supports Claude, Codex and Muse Code");
  const requested = (capability, provider) => {
    if (stopScenario) return ["initialize", "session/new", "model", "render", "boundary audit"].includes(capability);
    if (scenario === "fork") return ["initialize", "session/new", "model", "fork", "boundary audit"].includes(capability);
    return !scenario || ["initialize", "session/new", "model", "render", "boundary audit"].includes(capability)
      || capability === (scenario === "plain reply" ? "streaming" : scenario)
      || (scenario === "subagent" && provider === "claude" && capability === "resume")
      || (scenario === "workflow" && capability === "delivery prompt");
  };
  const rpcMs = timeoutMs(process.env.ACP_SMOKE_RPC_TIMEOUT_MS, 90_000);
  const turnMs = timeoutMs(process.env.ACP_SMOKE_TURN_TIMEOUT_MS, 180_000);
  const workflowMs = timeoutMs(process.env.ACP_SMOKE_WORKFLOW_TIMEOUT_MS, 300_000);
  const deliveryMs = timeoutMs(process.env.ACP_SMOKE_DELIVERY_TIMEOUT_MS, 60_000);
  // `smoke:acp` compiles src first, exactly like smoke:live. No stale bundles,
  // TS loader, copied spawn implementation, or adapter-path override.
  const { CodexBackend, normalizeCodexUpdate, normalizeCodexPermissionParams } = require("../out/codex-backend.js");
  const { ClaudeBackend } = require("../out/claude-backend.js");
  const { MuseBackend } = require("../out/muse-backend.js");
  const { locateMuseCli } = require("../out/muse-cli-locator.js");
  const { AgyBackend, locateAgyCli, removeAgyConversation } = require("../out/agy-backend.js");
  const { AGY_SIGN_IN_METHOD, agyCredentialEnv } = require("../out/agy-auth.js");
  const { adapterCompactSignal } = require("../out/acp-dispatch.js");
  const { parseRunProgressUpdate } = require("../out/run-progress.js");
  const { isSubagentToolCall } = require("../media/webview-helpers.js");
  const { locateCodexCli } = require("../out/codex-cli-locator.js");
  const { locateClaudeCli } = require("../out/claude-cli-locator.js");
  const { acpClientCapabilities } = require("../out/acp.js");
  const { advertisedFork } = require("../out/acp-backend.js");
  const { TerminalManager } = require("../out/terminal-manager.js");
  const outputParent = process.env.ACP_SMOKE_OUTPUT_DIR || path.join(root, ".verification", "acp-smoke");
  fs.mkdirSync(outputParent, { recursive: true });
  const output = fs.mkdtempSync(path.join(outputParent, `${new Date().toISOString().replace(/[:.]/g, "-")}-`));
  const rows = [];
  const notes = [];
  const unhandled = [];
  const say = (text) => { console.log(`[acp-smoke] ${text}`); notes.push(text); };
  const report = () => {
    const lines = ["provider | capability   | result | evidence", "---------|--------------|--------|---------",
      ...rows.map((r) => `${r.provider.padEnd(8)} | ${r.capability.padEnd(12)} | ${r.result.padEnd(6)} | ${r.detail.replace(/\r?\n/g, " ")}`)];
    const headline = unhandled.length ? `UNHANDLED\n${unhandled.map(r => `${r.provider} ${r.status} ${r.boundary}: ${r.kind} (${r.count})${r.reason ? ` — ${r.reason}` : ""}`).join("\n")}\n\n` : "";
    fs.writeFileSync(path.join(output, "report.txt"), `${headline}${notes.join("\n")}\n\n${lines.join("\n")}\n`);
    const outcome = smokeOutcome(rows, interrupted || unhandled.length > 0);
    fs.writeFileSync(path.join(output, "report.json"), JSON.stringify({ ...outcome, unhandled, rpcMs, turnMs, workflowMs, deliveryMs, rows, notes }, null, 2));
    return headline + lines.join("\n");
  };
  say(`Evidence: ${output}`);
  let interrupted = false;
  let active;
  const interrupt = () => { interrupted = true; active?.fail(new Error("smoke interrupted")); };
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);

  for (const [provider, Backend, locate] of [["codex", CodexBackend, locateCodexCli], ["claude", ClaudeBackend, locateClaudeCli],
    ["muse", MuseBackend, locateMuseCli], ["agy", AgyBackend, ({ env }) => locateAgyCli(env)]]) {
    if (chosenProvider && chosenProvider !== provider) continue;
    const muse = provider === "muse";
    const agy = provider === "agy";
    if (agy && scenario === "fork") continue;
    const env = agy ? agySmokeEnv(process.env, agyCredentialEnv) : { ...process.env };
    const sessions = new Set();
    const required = [...capabilities, "model", "steering", "subagent", "workflow", "render",
      ...(scenario === "fork" || muse || agy ? ["fork"] : []), ...(muse || agy ? ["skills", "compact"] : []),
      ...(agy ? ["write diff"] : []),
      ...(muse ? ["delivery prompt"] : [])];
    let scratch;
    let peer;
    let sessionId;
    let fatal;
    let cli;
    const record = (capability, result, detail) => {
      rows.push({ provider, capability, result, detail: detail.replace(/\r?\n/g, " ") });
      say(`${provider} ${capability}: ${result} — ${detail}`);
      report();
    };
    if (provider === "codex" || agy) record("workflow", "N/A", `${provider} has no ACP workflow feature`);
    if (agy) record("fork", "N/A", "AFK opens a new agy process and sends a handoff. Run node scripts/agy-smoke.mjs --fork to exercise it.");
    if (permissionSmokeNotApplicable(provider)) record("permission", "N/A", permissionSmokeNotApplicable(provider));
    const check = async (capability, fn, ms = Math.min(2_147_483_647, turnMs * 2 + rpcMs)) => {
      if (!requested(capability, provider)) { record(capability, "NOT RUN", "excluded by --scenario; not release validation"); return false; }
      say(`${provider}: checking ${capability}`);
      try {
        assert(!interrupted, "smoke interrupted");
        const detail = await bounded(Promise.resolve().then(fn), `${provider} ${capability} check`, ms);
        rows.push({ provider, capability, result: "PASS", detail });
        say(`${provider} ${capability}: PASS — ${detail}`);
        report();
        return true;
      } catch (e) {
        const unproven = ["MODEL_DID_NOT_DELEGATE", "NOT_OBSERVED"].includes(e.code);
        record(capability, unproven ? "INCONCLUSIVE" : "FAIL", errorText(e));
        return false;
      }
    };
    try {
      scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `grok-acp-smoke-${provider}-`)));
      assert(!inside(root, scratch), "OS temp directory must be outside the repository");
      fs.writeFileSync(path.join(scratch, "read-me.txt"), "A scratch file owned by the ACP release smoke.\n".repeat(20));
      // Claude's adapter EMBEDS the agent, so the agent reads the operator's own
      // `~/.claude/settings.json` -- and a box with a bare "Write" in
      // `permissions.allow` pre-approves every edit, so no permission request is
      // ever made and the check measures the machine instead of the adapter.
      // Project settings in this run's own cwd put the prompt back: ask rules
      // outrank allow rules, and nothing outside the scratch directory is
      // touched. Codex needs no equivalent -- its prompt asks for an escalation.
      if (provider === "claude") {
        fs.mkdirSync(path.join(scratch, ".claude"), { recursive: true });
        fs.writeFileSync(
          path.join(scratch, ".claude", "settings.json"),
          JSON.stringify({ permissions: { ask: ["Write", "Edit", "MultiEdit"] } }, null, 2),
        );
      }
      if (agy) {
        const skill = path.join(scratch, ".agents", "skills", AGY_SKILL);
        fs.mkdirSync(skill, { recursive: true });
        fs.writeFileSync(path.join(skill, "SKILL.md"), `---\nname: ${AGY_SKILL}\ndescription: ${AGY_SKILL_DESCRIPTION}\n---\n\nReply with the word ready.\n`);
      }
      say(`${provider} scratch: ${scratch}`);
      cli = resolveCli(provider, locate);
      const version = probeCli(cli, ["--version"], scratch, agy ? env : undefined);
      assert(matchesCliVersion(provider, version), agy ? "agy --version did not return a bare version" : `version probe did not identify ${provider}: ${version}`);
      say(`${provider} CLI: ${cli} (${version})`);
      if (provider === "codex") {
        const status = probeCli(cli, ["login", "status"], scratch);
        // Codex prints login status to stderr on some releases; exit zero is
        // the CLI's authenticated verdict. Never require OPENAI_API_KEY.
        say(`codex auth: login status exited 0${status ? `; ${status}` : " (existing CLI credentials)"}`);
      } else if (provider === "claude") {
        const status = JSON.parse(probeCli(cli, ["auth", "status", "--json"], scratch));
        assert.equal(status.loggedIn, true, "Claude credentials missing: auth status reports loggedIn=false");
        say(`claude auth: loggedIn=true; method=${status.authMethod}`);
      } else if (muse) say("muse auth: real prompt checks will validate existing credentials (the SDK catalog alone does not prove login)");
      let backend = new Backend();
      const spec = backend.spawn({ cliPath: cli, cwd: scratch, env });
      if (agy) {
        assert.equal(spec.command, cli, "agy spawn did not use the located binary");
        assert.deepEqual(spec.args, ["acp"], "agy spawn must select native ACP in its default profile");
        assert.equal(spec.shell, false, "agy ACP should launch the binary directly");
        assert.equal(spec.env.AGY_CLI_DISABLE_AUTO_UPDATE, "1");
        say("agy adapter: native agy acp, default profile, CLI self-updates disabled");
      } else {
        const packageName = provider === "muse" ? "@muse-code/sdk" : `@agentclientprotocol/${provider === "codex" ? "codex-acp" : "claude-agent-acp"}`;
        const manifest = JSON.parse(fs.readFileSync(require.resolve(`${packageName}/package.json`), "utf8"));
        assert.equal(manifest.version, require("../package.json").dependencies[packageName], "installed adapter differs from the pinned bump; install dependencies before interpreting this smoke");
        const adapterPath = provider === "muse" ? path.join(root, "out", "muse-adapter", "main.mjs")
          : path.resolve(path.dirname(require.resolve(`${packageName}/package.json`)), typeof manifest.bin === "string" ? manifest.bin : Object.values(manifest.bin)[0]);
        assert.equal(fs.realpathSync(spec.args.at(-1)), fs.realpathSync(adapterPath), "spawn spec did not select the installed real adapter");
        if (provider === "muse") {
          assert.equal(spec.env.MUSE_CODE_EXECUTABLE, cli);
          assert.equal(spec.env.ELECTRON_RUN_AS_NODE, "1");
          say(`muse credential backend: ${spec.env.TBH_CREDENTIAL_BACKEND || "OS default"}`);
        }
        say(`${provider} adapter: ${manifest.version}; spawn=${JSON.stringify({ command: spec.command, args: spec.args, shell: spec.shell, cli, ELECTRON_RUN_AS_NODE: spec.env.ELECTRON_RUN_AS_NODE })}`);
      }
      let connection = 0;
      const createPeer = () => new Peer(spec, scratch, path.join(output, `${provider}-${++connection}.jsonl`), rpcMs, turnMs, TerminalManager,
        agy ? backend : new Backend(), new Backend(), parseRunProgressUpdate);
      const connect = () => {
        if (agy) backend = new Backend();
        peer = createPeer();
        active = peer;
      };
      let steers = !agy;
      const initialize = async (target = peer) => {
        const result = await target.request("initialize", { protocolVersion: 1, clientCapabilities: acpClientCapabilities(provider) });
        assert.equal(result.protocolVersion, 1, "initialize.protocolVersion must be 1");
        if (agy) {
          assert.equal(result.agentInfo?.name, "Antigravity ACP Server", "initialize did not identify Antigravity ACP");
          assert.equal(result.agentInfo?.version, version, "agy version changed after the version probe");
          steers = backend.steeringCapabilities(result).supported;
          assert(result.authMethods?.some(method => method.id === AGY_SIGN_IN_METHOD), "agy did not advertise Google sign-in");
          await target.request("authenticate", { methodId: AGY_SIGN_IN_METHOD }, Math.min(rpcMs, 10_000));
        } else {
          assert.equal(result._meta?.steering?.supported, true, "initialize._meta.steering.supported must be true");
          if (scenario === "fork" || muse) assert(advertisedFork(result), "initialize did not advertise sessionCapabilities.fork");
        }
        return result;
      };
      connect();
      const initialized = await check("initialize", async () => {
        await initialize();
        return agy ? "protocolVersion=1; version matched; existing Google sign-in accepted"
          : "protocolVersion=1; _meta.steering.supported=true";
      });
      if (agy && !initialized) throw new Error("agy initialize or Google authentication failed");
      let sessionResponse;
      const created = await check("session/new", async () => {
        const response = await peer.request("session/new", { cwd: scratch, mcpServers: [], ...(agy ? backend.sessionParams(scratch) : {}) });
        assert(nonempty(response.sessionId), "session/new returned no sessionId");
        sessionId = response.sessionId;
        if (agy) sessions.add(sessionId);
        sessionResponse = backend.normalizeSessionResponse(response);
        return agy ? "native session/new returned a session ID" : `sessionId=${sessionId}`;
      });
      if (!created) throw new Error("session/new failed; no session available for remaining checks");
      if (muse) await check("skills", async () => {
        const commands = peer.received(0, "session/update", sessionId)
          .map(p => p.update).findLast(u => u?.sessionUpdate === "available_commands_update")?.availableCommands;
        assert(Array.isArray(commands), "no command catalog on Muse session start");
        const skills = commands.filter(c => c?._meta?.["muse/skill"] === true);
        if (!skills.length) throw inconclusive("NOT_OBSERVED", "No invocable Muse skills were advertised in this workspace");
        assert(skills.every(c => /^[a-z0-9][\w.:-]*$/i.test(c.name) && typeof c.description === "string"), "invalid skill menu row");
        assert.equal(new Set(skills.map(c => c.name)).size, skills.length, "duplicate skill shortcuts");
        return `${skills.length} unique invocable skill shortcut(s) advertised before the first prompt`;
      });
      const agyCommands = () => peer.normalized.findLast(f => f.sessionId === sessionId && f.raw?.sessionUpdate === "available_commands_update");
      if (agy) await check("skills", async () => {
        await peer.waitUntil(() => agyCommands(), "agy available_commands_update", rpcMs);
        return checkAgySkill(agyCommands(), AGY_SKILL, AGY_SKILL_DESCRIPTION);
      });
      const configureModel = async () => {
        const selection = selectSmokeModel(sessionResponse, process.env[`ACP_SMOKE_${provider.toUpperCase()}_MODEL`], { requireEconomy: agy });
        const call = backend.setModel(sessionId, selection.modelId);
        const response = await peer.request(call.method, call.params);
        assert(backend.modelSetSucceeded(response), "model selection rejected");
        if (agy) {
          const state = backend.configState(response, {});
          assert.equal(state.modelId, selection.modelId, "agy did not acknowledge the selected model");
          selection.effort = selectAgySmokeEffort(response, process.env.ACP_SMOKE_AGY_EFFORT);
          if (selection.effort) {
            const effort = backend.setReasoningEffort(sessionId, selection.modelId, selection.effort);
            assert(effort, "agy has no setter for the selected thought level");
            const configured = backend.configState(await peer.request(effort.method, effort.params), {});
            assert.equal(configured.modelId, selection.modelId, "agy changed the model when setting the thought level");
            assert.equal(configured.reasoningEffort, selection.effort, "agy did not acknowledge the selected thought level");
          }
          return `model=${selection.modelId}; effort=${selection.effort ?? "N/A (not advertised)"}; ${selection.basis}`;
        }
        const choice = selectSmokeEffort(response, sessionResponse.models.availableModels.find(m => m.modelId === selection.modelId),
          process.env[`ACP_SMOKE_${provider.toUpperCase()}_EFFORT`]);
        selection.effort = choice.effort;
        if (selection.effort) {
          const effort = choice.configId ? { method: "session/set_config_option", params: { sessionId, configId: choice.configId, value: choice.effort } }
            : backend.setReasoningEffort(sessionId, selection.modelId, selection.effort);
          assert(effort, "advertised reasoning effort has no backend setter");
          await peer.request(effort.method, effort.params);
        }
        return `model=${selection.modelId}; effort=${selection.effort ?? "N/A (not advertised)"}; ${selection.basis}`;
      };
      const selectedModel = await check("model", configureModel);
      if (!selectedModel) throw new Error("model selection failed; refusing paid prompts with an unknown/default model");
      let completedPrompt = false;
      let claudeChildCards;
      const updates = (turn) => {
        const events = peer.events.slice(turn.from);
        const response = events.findIndex((e) => e.direction === "receive" && e.message.id === turn.id && !e.message.method);
        return (response < 0 ? events : events.slice(0, response))
          .filter((e) => e.direction === "receive" && e.message.method === "session/update" && e.message.params?.sessionId === sessionId)
          .map((e) => e.message.params.update);
      };
      const finish = async (turn) => {
        const result = await turn.promise;
        assert.equal(result?.stopReason, "end_turn", `prompt did not finish normally: ${JSON.stringify(result)}`);
        completedPrompt = true;
        return result;
      };
      await check("streaming", async () => {
        const turn = peer.prompt(sessionId, "Do not use tools. Explain how a library lends books in about 500 words, with several paragraphs.");
        await finish(turn);
        const chunks = updates(turn).filter((u) => u?.sessionUpdate === "agent_message_chunk");
        for (const chunk of chunks) assert(chunk.content?.type === "text" && typeof chunk.content.text === "string", "malformed agent_message_chunk");
        const incremental = chunks.filter((chunk) => nonempty(chunk.content.text));
        assert(incremental.length >= 2, `expected incremental agent_message_chunk notifications; received ${incremental.length} nonempty chunks`);
        return `${incremental.length} nonempty text chunks before prompt response`;
      });
      await check("tool call", async () => {
        const file = path.join(scratch, "read-me.txt");
        const from = peer.normalized.length;
        const turn = peer.prompt(sessionId, `Use ${agy ? "read_file" : "a file-reading tool"} to read ${file} from disk, then briefly describe it. You must actually call a tool; the file contents are not in this conversation.`);
        await finish(turn);
        if (agy) return checkAgyRead(peer.normalized.slice(from).filter(f => f.sessionId === sessionId), file,
          process.platform === "win32" && version === "1.5.19");
        // Exercise the named Codex normalizer for BOTH providers, as well as
        // each backend's own path. This catches framing that the host consumes.
        const detail = checkTools(updates(turn), normalizeCodexUpdate, "read-me.txt");
        checkTools(updates(turn), (u) => backend.normalizeUpdate(u));
        return detail;
      });
      if (agy) {
        await check("permission", async () => {
          const mode = backend.setMode(sessionId, "agent");
          await peer.request(mode.method, mode.params);
          const command = agySmokeCommand();
          const approve = params => agyCommandApproval(params, sessionId);
          const from = peer.normalized.length;
          const turn = peer.prompt(sessionId, `Use run_command to run this exact shell command once: \`${command}\`. Reply with what it printed. Do not use any other tool.`, approve);
          await finish(turn);
          const requests = peer.received(turn.from, "session/request_permission", sessionId);
          assert(requests.length > 0, "run_command produced no session/request_permission");
          const frames = peer.normalized.slice(from);
          for (const params of requests) {
            const option = approve(params);
            assert(option, "agy permission request was not for the exact smoke command with an allow_once option");
            checkPermission(params, backend.normalizePermissionParams(params), sessionId, option.optionId,
              { ...params.toolCall.rawInput, command });
            checkAgyCommandCompletion(frames, sessionId, params.toolCall.toolCallId);
          }
          return `${requests.length} one-time approval request(s) normalized; the approved command completed`;
        });
        await check("write diff", async () => {
          const target = path.join(scratch, AGY_WRITE_FILE);
          const from = peer.normalized.length;
          const turn = peer.prompt(sessionId, `Use write_file to create ${target} with one short line. Do not touch any other file.`,
            params => agyWriteApproval(params, scratch, sessionId));
          await finish(turn);
          assert(fs.existsSync(target), "agy write did not create the scratch file");
          checkAgyWriteDiff(peer.normalized.slice(from).filter(f => f.sessionId === sessionId), target);
          return "write_file completed and the diff path and text were normalized";
        });
      } else if (!permissionSmokeNotApplicable(provider)) await check("permission", async () => {
        const mode = backend.setMode(sessionId, provider === "codex" ? "read-only" : "default");
        await peer.request(mode.method, mode.params);
        const target = path.join(scratch, AGY_WRITE_FILE);
        const turn = peer.prompt(sessionId, `Create ${target} with one short line using a write tool. This is a permission-dialog smoke: ${provider === "codex" ? "use the shell tool with sandbox_permissions=require_escalated and a justification asking approval for this scratch-file write; explicitly request approval even though this is a temporary file" : "use the Write tool so the client can approve it"}. Do not touch any other directory. The client will approve automatically.`);
        await finish(turn);
        const requests = peer.received(turn.from, "session/request_permission", sessionId);
        assert(requests.length > 0, "write prompt produced no session/request_permission (permission capability remains unproven)");
        for (const params of requests) {
          const selectedId = approvalOption(params)?.optionId;
          assert(selectedId, "permission request had no approvable option");
          checkPermission(params, normalizeCodexPermissionParams(params), sessionId, selectedId);
          checkPermission(params, backend.normalizePermissionParams(params), sessionId, selectedId);
        }
        assert(fs.existsSync(target), "approved write did not create its scratch file");
        return `${requests.length} request(s), auto-approved; IDs/options/metadata survive normalization; file exists`;
      });
      // The action starts at the first text chunk of a deliberately long turn.
      // No assertion uses model wording, and a resolved/idle prompt cannot pass.
      const longText = "Do not use tools. Immediately begin a detailed 3000-word explanation of library cataloguing, with many paragraphs. Continue until all sections are complete.";
      if (steers) {
        await check("steering", async () => {
          const turn = peer.prompt(sessionId, longText);
          if (agy) {
            let delivery;
            await peer.onLiveChunk(turn, () => {
              const call = backend.interject(sessionId, "Stop discussing cataloguing. Reply with a short sentence about accessibility.");
              delivery = peer.request(call.method, call.params, turnMs);
              void delivery.catch(() => {});
            });
            const [result] = await Promise.all([delivery, turn.promise]);
            assert(backend.steerDelivered(result) && result.stopReason === "end_turn", "agy did not finish the live replacement prompt");
            return "sent a replacement session/prompt on the first live chunk; agy's steering queue completed it";
          }
          try {
            const result = await peer.onLiveChunk(turn, () => {
              const call = backend.interject(sessionId, "Add a short discussion of accessibility in the next section and continue.");
              return peer.request(call.method, call.params);
            });
            assert.equal(result?.outcome, "injected", `live steering must inject, received ${JSON.stringify(result)}`);
            return 'live agent_message_chunk observed; outcome="injected"';
          } finally {
            // An adapter can drop a cancel that lands while it is still applying the steer.
            await new Promise(resolve => setTimeout(resolve, 500));
            peer.notify("session/cancel", { sessionId });
            await bounded(turn.promise, "steered turn termination after cleanup cancel", 30_000);
          }
        });
      } else record("steering", "N/A", "agy initialize did not meet the backend's steering capability check");
      await check("cancellation", async () => {
        const turn = peer.prompt(sessionId, longText);
        await peer.onLiveChunk(turn, () => peer.notify("session/cancel", { sessionId }));
        const result = await bounded(turn.promise, "cancelled session/prompt response", 30_000);
        assert.equal(result?.stopReason, "cancelled", `cancel returned ${JSON.stringify(result)}`);
        const recovery = peer.prompt(sessionId, "Do not use tools. Give one brief fact about libraries.");
        await finish(recovery);
        assert(updates(recovery).some((u) => u?.sessionUpdate === "agent_message_chunk" && nonempty(u.content?.text)), "post-cancel prompt returned without an agent message");
        return "live turn cancelled; same session completed a subsequent prompt";
      });
      if (muse) await check("compact", async () => {
        const commands = peer.received(0, "session/update", sessionId)
          .map(p => p.update).findLast(u => u?.sessionUpdate === "available_commands_update")?.availableCommands;
        assert(commands?.some(c => c.name === "compact" && c._meta?.["afk/compact"] === true), "Compact was not advertised");
        const result = await finish(peer.prompt(sessionId, "/compact"));
        if (result._meta?.compactOutcome === "noop") throw inconclusive("NOT_OBSERVED", "Muse accepted Compact but had no compactable history");
        assert.equal(result._meta?.compactOutcome, "compacted", "compact did not reach a successful terminal outcome");
        return "the advertised /compact reached a successful Muse terminal outcome";
      });
      await check("subagent", async () => {
        if (provider === "codex") {
          const mode = backend.setMode(sessionId, "agent");
          await peer.request(mode.method, mode.params);
        }
        const from = peer.normalized.length;
        const turn = peer.prompt(sessionId, agy ? agySubagentPrompt() : SUBAGENT_PROMPT,
          agy ? params => agyChildCall(params?.toolCall?.toolCallId) ? agyCommandApproval(params, sessionId) : undefined : undefined);
        await finish(turn);
        const frames = () => peer.normalized.slice(from);
        if (agy) return checkAgySubagent(frames(), sessionId, isSubagentToolCall, turn.normalizedEnd);
        // Declining the prompt is not a broken normalizer. A real launch whose
        // card/output never arrives IS a plumbing failure, even after end_turn.
        if (!delegationAttempted(frames(), "subagent")
            && !frames().some(f => isSubagentToolCall(f.update))) {
          return checkSubagents(frames(), sessionId, isSubagentToolCall);
        }
        let unproven;
        await peer.waitUntil(() => {
          try {
            checkSubagents(frames(), sessionId, isSubagentToolCall);
            if (provider === "claude") claudeChildCards = checkClaudeSubagentText(frames(), sessionId);
            return true;
          }
          catch (error) {
            if (error?.code !== "NOT_OBSERVED") return false;
            unproven = error;
            return true;
          }
        }, provider === "claude" ? "normalized Claude subagent completion and live child text" : "normalized subagent completion and result", workflowMs);
        if (unproven) throw unproven;
        const result = checkSubagents(frames(), sessionId, isSubagentToolCall);
        return claudeChildCards ? `${result}; live child text received` : result;
      }, Math.min(2_147_483_647, turnMs + workflowMs + rpcMs));

      if (provider !== "codex" && !agy) {
        const from = peer.normalized.length;
        const frames = () => peer.normalized.slice(from).filter(f => f.sessionId === sessionId);
        let launch;
        let launchFinished = false;
        let delivery;
        let workflowPassed = false;
        const observeDelivery = message => {
          if (launch && message.id === launch.id && !message.method) launchFinished = message.result?.stopReason === "end_turn";
          const done = frames().some(f => f.workflow?.done && !f.workflow.failed && !f.workflow.cancelled);
          if (provider === "muse" && !delivery && isMuseDeliveryChunk(message, sessionId, launchFinished, done)) {
            peer.record("delivery-observation", { sessionId, evidence: "unsolicited live answer chunk after launch response and workflow completion" });
            // In the notification callback: no sleep between evidence of Muse's
            // own delivery and sending the prompt that used to be refused.
            delivery = peer.prompt(sessionId, "Do not use tools. Reply with the single word ok.");
          }
        };
        peer.listeners.add(observeDelivery);
        try {
          workflowPassed = await check("workflow", async () => {
            launch = peer.prompt(sessionId, WORKFLOW_PROMPT);
            await finish(launch);
            if (!delegationAttempted(frames(), "workflow") && !frames().some(f => f.workflow)) {
              return checkWorkflow(frames(), provider);
            }
            await peer.waitUntil(() => frames().some(f => f.workflow?.done), "parsed workflow terminal update", workflowMs);
            return checkWorkflow(frames(), provider);
          }, Math.min(2_147_483_647, turnMs + workflowMs + rpcMs));
          if (provider === "muse") await check("delivery prompt", async () => {
            if (!delivery && !workflowPassed) throw inconclusive("NOT_OBSERVED", "not observed: workflow did not complete successfully");
            try { await peer.waitUntil(() => !!delivery, "Muse unprompted delivery chunk", deliveryMs); }
            catch (error) {
              if (error.code !== "ACP_SMOKE_TIMEOUT") throw error;
              throw inconclusive("NOT_OBSERVED", `not observed: no unprompted delivery chunk within ${deliveryMs}ms`);
            }
            await finish(delivery);
            assert(updates(delivery).some(u => u?.sessionUpdate === "agent_message_chunk" && nonempty(u.content?.text)),
              "delivery-time prompt completed without an answer");
            return "sent on an unsolicited live delivery chunk; session/prompt admitted and completed with end_turn";
          }, Math.min(2_147_483_647, deliveryMs + turnMs + rpcMs));
        } finally { peer.listeners.delete(observeDelivery); }
      }
      const agyCompactAdvertised = agy && agyCommands()?.raw?.availableCommands?.some(command => command.name === "compact");
      const resumed = await check("resume", async () => {
        assert(completedPrompt, "not exercised: no completed prompt exists to verify conversation replay");
        await peer.stop();
        connect();
        await initialize();
        const from = peer.events.length;
        const loaded = await peer.load(sessionId);
        const replay = peer.received(from, "session/update", sessionId).map((p) => p.update);
        const users = replay.filter((u) => u?.sessionUpdate === "user_message_chunk" && u.content?.type === "text" && nonempty(u.content.text));
        const agents = replay.filter((u) => u?.sessionUpdate === "agent_message_chunk" && u.content?.type === "text" && nonempty(u.content.text));
        assert(users.length > 0 && agents.length > 0, `session/load returned without conversation replay (user=${users.length}, agent=${agents.length})`);
        if (scenario === "subagent" && !claudeChildCards) throw inconclusive("MODEL_DID_NOT_DELEGATE", "live child text was not verified");
        if (claudeChildCards) checkClaudeSubagentText(peer.normalized, sessionId, claudeChildCards);
        if (scenario === "subagent") return "fresh adapter replayed child text on the same Claude subagent card";
        if (agy) {
          assert.equal(loaded.sessionId, sessionId, "agy session/load did not acknowledge the requested session");
          sessionResponse = backend.normalizeSessionResponse(loaded);
          await configureModel();
        }
        // A reopened Muse 1.4.0 conversation cannot launch workflows. Exercise
        // ordinary prompt admission here; workflow coverage uses the fresh one.
        const recovery = peer.prompt(sessionId, "Do not use tools. Reply with the single word ok.");
        await finish(recovery);
        assert(updates(recovery).some(u => u?.sessionUpdate === "agent_message_chunk" && nonempty(u.content?.text)), "reopened session returned no answer");
        return `fresh adapter replayed ${users.length} user and ${agents.length} agent chunks${agy ? "; reopened prompt completed" : ` for ${sessionId}`}${claudeChildCards ? "; same subagent cards received child text" : ""}`;
      });
      if (agy && !agyCompactAdvertised) {
        record("compact", "N/A", "agy did not advertise its native /compact command");
      } else if (agy) await check("compact", async () => {
        assert(resumed, "refusing /compact before successful resume and model selection");
        await peer.waitUntil(() => agyCommands(), "reopened agy command menu", rpcMs);
        assert(backend.nativeCompactCommand && agyCommands().update?.availableCommands?.some(c => c.name === "compact" && c._meta?.["afk/compact"] === true),
          "agy advertised /compact but the backend did not mark it for the host");
        const before = peer.received(0, "session/update", sessionId).map(p => p.update).findLast(u => u?.sessionUpdate === "usage_update" && u.used > 0)?.used;
        const turn = peer.prompt(sessionId, "/compact");
        const result = await turn.promise;
        return checkAgyCompact(result, updates(turn), before, version, adapterCompactSignal);
      });
      if (!agy && (scenario === "fork" || muse)) await check("fork", async () => {
        if (muse && !scenario) {
          await peer.stop();
          connect();
          await initialize();
          const result = await peer.request("session/new", { cwd: scratch, mcpServers: [] });
          assert(nonempty(result.sessionId), "fork probe returned no new source ID");
          sessionId = result.sessionId;
          sessionResponse = backend.normalizeSessionResponse(result);
          await configureModel();
        }
        const words = ["APPLE", "BANANA", "CHERRY"];
        const replyIds = frames => [...new Set(frames.filter(u =>
          u?.sessionUpdate === "agent_message_chunk" && nonempty(u.content?.text),
        ).map(u => u.messageId))];
        const live = [];
        for (const word of words) {
          const turn = peer.prompt(sessionId, `Do not use tools. Remember the word ${word}. Reply with exactly: noted`);
          await finish(turn);
          const ids = replyIds(updates(turn));
          assert(ids.length && ids.every(nonempty), "live reply is missing its message ID");
          live.push(...ids);
        }
        const load = async (id, target = peer) => {
          const from = target.events.length;
          await target.request("session/load", { sessionId: id, cwd: scratch, mcpServers: [] });
          return target.received(from, "session/update", id).map(p => p.update);
        };
        const userWords = frames => {
          const texts = frames.filter(u => u?.sessionUpdate === "user_message_chunk").map(u => u.content?.text).join("\n");
          return words.filter(word => texts.includes(word));
        };
        const reopen = async () => {
          await peer.stop();
          connect();
          await initialize();
        };
        await reopen();
        const replay = await load(sessionId);
        assert.deepEqual(replyIds(replay), live, "reopened reply IDs differ from the live turns");
        assert.deepEqual(userWords(replay), words);
        // The first prompt is one short reply. Use its last ID from replay.
        const nextPrompt = replay.findIndex(u => u?.sessionUpdate === "user_message_chunk" && u.content?.text?.includes(words[1]));
        assert(nextPrompt > 0, "replay did not show the start of turn 2");
        const firstTurnIds = replyIds(replay.slice(0, nextPrompt));
        const point = firstTurnIds.at(-1);
        assert(nonempty(point), "replay did not show the first turn's last reply");
        const forkAt = async messageId => {
          const { method, params } = backend.fork(sessionId, scratch, messageId);
          const { sessionId: forkId } = await peer.request(method, params);
          assert(nonempty(forkId) && forkId !== sessionId, "fork did not return a new session ID");
          if (!muse) return load(forkId);
          const copy = createPeer();
          try {
            await initialize(copy);
            const loaded = await load(forkId, copy);
            const listing = await backend.listSessions((method, params) => copy.request(method, params), scratch);
            assert(listing.sessions.some(s => s.sessionId === forkId && s.cwd === scratch), "fork is missing from Muse workspace history");
            return loaded;
          } finally { await copy.stop(); }
        };
        if (muse) {
          const whole = await forkAt(undefined);
          assert.deepEqual(userWords(whole), words, "whole fork is missing source prompts");
          assert.deepEqual(replyIds(whole), live, "whole fork did not preserve stable reply IDs");
        }
        const fork = await forkAt(point);
        assert.deepEqual(userWords(fork), [words[0]], "fork must stop before turn 2");
        assert.equal(replyIds(fork).length, firstTurnIds.length, "fork replay contains replies beyond turn 1");
        if (muse) assert.deepEqual(replyIds(fork), firstTurnIds, "reply fork did not preserve stable reply IDs");
        await reopen();
        const original = await load(sessionId);
        assert.deepEqual(replyIds(original), live, "fork changed the original replies");
        assert.deepEqual(userWords(original), words, "fork changed the original prompts");
        return "stable live and replayed IDs; fork replay stops at turn 1; original still has all three turns";
      }, 3 * turnMs + (muse ? 16 : 8) * rpcMs);
      await peer.stop();
      peer = undefined;
      active = undefined;
    } catch (e) {
      fatal = errorText(e);
      say(`${provider}: ${fatal}`);
    } finally {
      if (peer) {
        try { await peer.stop(); }
        catch (e) { rows.push({ provider, capability: "cleanup", result: "FAIL", detail: errorText(e) }); }
      }
      active = undefined;
      if (agy && sessions.size) {
        for (const id of sessions) removeAgyConversation("cli", id, env);
        say(`agy: best-effort cleanup invoked for ${sessions.size} direct smoke conversation(s)`);
      }
      // An independent desktop lane still produces evidence if a protocol
      // capability failed. It never converts that earlier failure into a pass.
      await check("render", async () => {
        const { runRenderSmoke } = await import("./smoke-render.mjs");
        const rendered = await runRenderSmoke(provider, output, cli, scenario);
        if (rendered.scenarios.some(s => s.result === "INCONCLUSIVE")) throw inconclusive("NOT_OBSERVED", "render report has unproven scenarios; read render-report.md");
        return "real desktop host and chat.js rendered live scenarios; inspect render-report.md/json";
      }, Math.min(2_147_483_647, 6 * (rpcMs + turnMs + workflowMs + deliveryMs)));
      try {
        const { knownBoundaries, classifyBoundaries, renderReportMarkdown } = await import("./smoke-render-report.mjs");
        const events = fs.readdirSync(output).filter(name => new RegExp(`^${provider}-[0-9]+\\.jsonl$`).test(name))
          .flatMap(name => fs.readFileSync(path.join(output, name), "utf8").split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line)));
        const known = knownBoundaries(root, provider);
        const boundaries = classifyBoundaries(events, known);
        // Include the real desktop boundary net in the top-level headline too.
        const desktopReport = path.join(output, `${provider}-render`, "render-report.json");
        const desktop = fs.existsSync(desktopReport) ? JSON.parse(fs.readFileSync(desktopReport, "utf8")) : undefined;
        if (desktop?.cleanup) record("desktop cleanup", desktop.cleanup.result, desktop.cleanup.reason);
        if (agy) assert(events.some(e => e.direction === "receive"), "no agy wire response was available to audit");
        unhandled.push(...[...boundaries.unhandled, ...(desktop?.boundaries?.unhandled ?? [])].map(row => ({ provider, ...row })));
        const audit = { provider, route: "direct ACP smoke boundary inventory (all checks, including resume)", scenarios: [], known, boundaries };
        fs.writeFileSync(path.join(output, `${provider}-boundaries.json`), JSON.stringify(audit, null, 2));
        fs.writeFileSync(path.join(output, `${provider}-boundaries.md`), renderReportMarkdown(audit));
        record("boundary audit", boundaries.unhandled.length ? "FAIL" : "PASS", `${boundaries.unhandled.length} unknown kinds or findings; ${boundaries.ignored.length} known ignored kinds; see ${provider}-boundaries.json`);
      } catch (error) { record("boundary audit", "FAIL", errorText(error)); }
      if (scratch) {
        try {
          assert(inside(fs.realpathSync(os.tmpdir()), scratch) && !inside(root, scratch), "refusing cleanup outside OS-temp scratch");
          assert(path.basename(scratch).startsWith(`grok-acp-smoke-${provider}-`), "unexpected scratch cleanup target");
          fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
          say(`${provider}: scratch removed`);
        } catch (e) { rows.push({ provider, capability: "cleanup", result: "FAIL", detail: errorText(e) }); }
      }
      for (const capability of required) {
        if (!rows.some((r) => r.provider === provider && r.capability === capability)) {
          rows.push({ provider, capability, result: "FAIL", detail: `not exercised: ${fatal || "run interrupted"}`.replace(/\r?\n/g, " ") });
        }
      }
      report();
    }
  }
  process.removeListener("SIGINT", interrupt);
  process.removeListener("SIGTERM", interrupt);
  console.log(`\n${report()}\n\nEvidence: ${output}`);
  for (const provider of [...new Set(rows.map((r) => r.provider))]) {
    const results = rows.filter(r => r.provider === provider);
    console.log(`${provider}: ${results.some(r => r.result === "FAIL") ? "FAIL — bump not validated; read the evidence"
      : results.some(r => r.result === "INCONCLUSIVE") ? "INCONCLUSIVE — unproven checks; read the evidence"
        : results.some(r => r.result === "NOT RUN") ? "PARTIAL — selected scenario only; not release validation" : "PASS — read the evidence before shipping"}`);
  }
  process.exitCode = smokeOutcome(rows, interrupted || unhandled.length > 0).exitCode;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Cleanup is bounded and any failure is in the saved report. A host that
  // denies process termination must not leave this instrument hanging on a
  // surviving terminal handle after it has already printed its verdict.
  main().then(() => process.exit(process.exitCode ?? 0)).catch((error) => {
    console.error(`[acp-smoke] ${errorText(error)}`);
    process.exit(1);
  });
}
