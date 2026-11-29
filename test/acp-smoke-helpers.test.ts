import { describe, expect, it } from "vitest";
import { normalizeCodexPermissionParams, normalizeCodexUpdate } from "../src/codex-backend";
import { CodexBackend } from "../src/codex-backend";
import { ClaudeBackend } from "../src/claude-backend";
import { MuseBackend } from "../src/muse-backend";
import { AgyBackend } from "../src/agy-backend";
import { adapterCompactSignal } from "../src/acp-dispatch";
import { agyCredentialEnv } from "../src/agy-auth";
import { join } from "node:path";
import { grokBackend } from "../src/grok-backend";
import { parseRunProgressUpdate } from "../src/run-progress";
import claudeWorkflow from "./fixtures/claude-async-workflow.json";
import claudeBackground from "./fixtures/claude-background-subagent.json";
import liveCatalogs from "./fixtures/smoke-live-catalogs.json";
import grokCapture from "./fixtures/smoke-grok-capture.json";
import agyCapture from "./fixtures/smoke-agy-1519.json";
// @ts-expect-error Standalone release script intentionally has no declaration file.
import { selectGrokLaneModel } from "../scripts/acp-smoke.mjs";
// @ts-expect-error Standalone release script intentionally has no declaration file.
import { agySmokeEnv, agySmokeCommand, agyCommandApproval, agyWriteApproval, matchesCliVersion, selectAgySmokeEffort, checkAgySkill, checkAgyRead, checkAgyWriteDiff, checkAgySubagent, checkAgyCommandCompletion, checkAgyCompact } from "../scripts/acp-smoke.mjs";
const { isSubagentToolCall } = require("../media/webview-helpers.js");
// The entry guard makes this import pure: npm test never starts a real CLI.
// @ts-expect-error Standalone release script intentionally has no declaration file.
import { permissionSmokeNotApplicable, approvalOption, bounded, checkPermission, checkTools, timeoutMs, selectSmokeModel, selectSmokeEffort, desktopSmokeCatalog, smokeScenario, lowestSmokeEffort, checkSubagents, checkClaudeSubagentText, checkWorkflow, delegationAttempted, isMuseDeliveryChunk, inconclusive } from "../scripts/acp-smoke.mjs";

describe("ACP smoke evidence checks (no adapter or model)", () => {
  it("explains an unavailable Composer lane using its session catalog", () => {
    expect(() => selectGrokLaneModel(grokCapture.session, undefined, true)).toThrow(/grok-4.7 \(agentType=grok-build-plan\)/);
    try { selectGrokLaneModel(grokCapture.session, undefined, true); }
    catch (error: any) { expect(error.code).toBe("GROK_COMPOSER_UNAVAILABLE"); }
    expect(selectGrokLaneModel(grokCapture.session).modelId).toBeTruthy();
  });
  it("selects Composer by advertised family/name/ID and rejects an off-lane override", () => {
    for (const composer of [
      { modelId: "family-model", _meta: { agentType: "composer" } },
      { modelId: "named-model", name: "Composer" },
      { modelId: "composer-model" },
    ]) {
      const session = { models: { availableModels: [...grokCapture.session.models.availableModels, composer] } };
      expect(selectGrokLaneModel(session, undefined, true).modelId).toBe(composer.modelId);
      expect(() => selectGrokLaneModel(session, "grok-4.7", true)).toThrow(/not in the advertised catalog/);
    }
  });
  const permission = {
    sessionId: "s",
    toolCall: { toolCallId: "t", kind: "execute", rawInput: { command: "write scratch" } },
    options: [
      { optionId: "policy", name: "Always", kind: "allow_always" },
      { optionId: "once", name: "Once", kind: "allow_once" },
    ],
    _meta: { provider: "retained" },
  };
  const start = { sessionUpdate: "tool_call", toolCallId: "t", title: "Read", kind: "read", rawInput: { path: "read-me.txt" } };
  const end = { sessionUpdate: "tool_call_update", toolCallId: "t", status: "completed", rawOutput: { formatted_output: "arbitrary content" } };

  it("prefers one-time approval and handles missing/malformed options without hanging", () => {
    expect(approvalOption(permission).optionId).toBe("once");
    expect(approvalOption({ options: [permission.options[0]] }).optionId).toBe("policy");
    expect(approvalOption({ options: [null, { kind: "allow_once" }] })).toBeUndefined();
    expect(approvalOption({})).toBeUndefined();
  });

  it("accepts real normalization and rejects loss of selected option, metadata or identity", () => {
    const normalized = normalizeCodexPermissionParams(permission);
    expect(() => checkPermission(permission, normalized, "s", "once")).not.toThrow();
    for (const changed of [
      { ...normalized, options: [] },
      { ...normalized, _meta: undefined },
      { ...normalized, sessionId: "other" },
      { ...normalized, toolCall: { ...normalized.toolCall, toolCallId: undefined } },
    ]) expect(() => checkPermission(permission, changed, "s", "once")).toThrow();
  });

  it("requires connected tool frames for the requested read, independent of output wording", () => {
    expect(checkTools([start, end], normalizeCodexUpdate, "read-me.txt")).toContain("1 completed");
    expect(() => checkTools([start, end], normalizeCodexUpdate, "different.txt")).toThrow(/requested file/);
    expect(() => checkTools([end], normalizeCodexUpdate)).toThrow(/preceding tool_call/);
    expect(() => checkTools([start], normalizeCodexUpdate)).toThrow(/no tool_call_update/);
    expect(() => checkTools([start, { ...end, status: "failed" }], normalizeCodexUpdate)).toThrow(/no completed/);
    expect(() => checkTools([start, end], (update: unknown) => ({ update }))).toThrow(/formatted_output/);
  });

  it("rejects disabled/infinite timers and names a missing response", async () => {
    expect(timeoutMs(undefined, 50)).toBe(50);
    for (const value of ["0", "-1", "NaN", "Infinity", "0.1", "2147483648"]) {
      expect(() => timeoutMs(value, 50)).toThrow(/invalid timeout/);
    }
    await expect(bounded(Promise.resolve("ok"), "initialize", 50)).resolves.toBe("ok");
    await expect(bounded(Promise.reject(new Error("EPIPE")), "stdin", 50)).rejects.toThrow("EPIPE");
    await expect(bounded(new Promise(() => {}), "session/load replay", 5)).rejects.toThrow("session/load replay never arrived within 5ms");
  });
});

// Same chronological projection as Peer; no compiled bundles or real CLIs.
function framesFor(backend: any, updates: any[], seedBackend: any = backend) {
  return updates.map(entry => {
    const { raw, sessionId = "parent" } = entry;
    const normalized = backend.normalizeUpdate(raw, undefined);
    const seed = raw?._meta?.claudeCode?.toolName === "Workflow"
      ? seedBackend.normalizeUpdate(raw, undefined).workflowUpdate : undefined;
    return structuredClone({ sessionId, raw, update: normalized.update, childSessionId: normalized.childSessionId,
      workflow: parseRunProgressUpdate(normalized.workflowUpdate ?? normalized.update),
      seedWorkflow: parseRunProgressUpdate(seed) });
  });
}

describe("Antigravity release smoke on 1.5.19 frames", () => {
  it("recognizes the native bare version and launches ACP with the default profile", () => {
    expect(matchesCliVersion("agy", agyCapture.initialize.agentInfo.version + "\r\n")).toBe(true);
    for (const invalid of ["agy 1.5.19", "1.5", "1.5.19\nmore output"]) expect(matchesCliVersion("agy", invalid)).toBe(false);
    expect(matchesCliVersion("codex", "codex-cli 1.5.19")).toBe(true);
    expect(matchesCliVersion("codex", "1.5.19")).toBe(false);
    const env = agySmokeEnv({ HOME: "/real-home", GEMINI_HOME: "/real-profile", GemINi_Api_KEY: "fake-key",
      GOOGLE_API_KEY: "another-fake-key", AGY_CLI_DISABLE_AUTO_UPDATE: "0" }, agyCredentialEnv);
    const cliPath = join(process.cwd(), "agy.exe");
    expect(new AgyBackend().spawn({ cliPath, cwd: process.cwd(), env })).toEqual({
      command: cliPath, args: ["acp"], shell: false,
      env: { HOME: "/real-home", GEMINI_HOME: "/real-profile", AGY_CLI_DISABLE_AUTO_UPDATE: "1", BROWSER: "none" },
    });
  });

  it("chooses the advertised economy family and uses the post-switch thought-level menu", () => {
    const backend = new AgyBackend();
    const session = backend.normalizeSessionResponse(agyCapture.session);
    expect(selectSmokeModel(session, undefined, { requireEconomy: true })).toMatchObject({ modelId: "gemini-3.8-flash" });
    expect(selectSmokeModel(session, "gemini-4-neon", { requireEconomy: true })).toMatchObject({ modelId: "gemini-4-neon" });
    expect(() => selectSmokeModel(session, "gemini-3.8-flash-low", { requireEconomy: true })).toThrow(/not in the advertised/);
    const costly = { models: { availableModels: [{ modelId: "gemini-pro" }] } };
    expect(() => selectSmokeModel(costly, undefined, { requireEconomy: true })).toThrow(/no recognizable economy/);
    expect(backend.configState(agyCapture.afterModel, {})).toMatchObject({ modelId: "gemini-3.8-flash", reasoningEffort: "high" });
    expect(selectAgySmokeEffort(agyCapture.afterModel)).toBe("low");
    expect(selectAgySmokeEffort(agyCapture.afterModel, "low")).toBe("low");
    expect(() => selectAgySmokeEffort(agyCapture.afterModel, "ultra")).toThrow(/not advertised/);
    expect(() => selectAgySmokeEffort({ configOptions: [] }, "low")).toThrow(/did not advertise/);
    expect(backend.setModel("scratch", "gemini-3.8-flash")).toMatchObject({
      method: "session/set_config_option", params: { configId: "model", value: "gemini-3.8-flash" },
    });
    expect(backend.setReasoningEffort("scratch", "gemini-3.8-flash", "low")).toMatchObject({
      method: "session/set_config_option", params: { configId: "thought_level", value: "low" },
    });
  });

  it("requires the project skill on the wire and once in the backend's normalized menu", () => {
    const name = "probe-proj", description = "Probe project skill for discovery checks.";
    const raw = agyCapture.commands;
    const { update } = new AgyBackend().normalizeUpdate(raw, undefined);
    expect(checkAgySkill({ raw, update }, name, description)).toContain("valid normalized menu row");
    expect(update.availableCommands.find((c: any) => c.name === "compact")._meta).toEqual({ "afk/compact": true });
    const skill = update.availableCommands.find((c: any) => c.name === name);
    for (const availableCommands of [[], [skill, skill], [{ ...skill, description: "" }], [{ ...skill, input: { hint: 1 } }]]) {
      expect(() => checkAgySkill({ raw, update: { ...update, availableCommands } }, name, description)).toThrow();
    }
    expect(() => checkAgySkill({ raw: { ...raw, availableCommands: [] }, update }, name, description)).toThrow();
  });

  it("checks a named read, Path, and the completed Windows location against the normalizer", () => {
    const frames = framesFor(new AgyBackend(), agyCapture.readUpdates.map(raw => ({ raw })));
    expect(checkAgyRead(frames, "C:/scratch/notes.txt", true)).toContain("Path and locations normalized");
    frames[1].update.locations[0].path = frames[1].raw.locations[0].path;
    expect(() => checkAgyRead(frames, "C:/scratch/notes.txt", true)).toThrow(/not normalized/);
    const write = framesFor(new AgyBackend(), [{ raw: agyCapture.completedWrite }]);
    expect(() => checkAgyWriteDiff(write, "C:/scratch/permission-write.txt")).not.toThrow();
    write[0].update.content[0].path = "C:/another-file.txt";
    expect(() => checkAgyWriteDiff(write, "C:/scratch/permission-write.txt")).toThrow(/diff path/);
  });

  it.each([
    ["win32", "Write-Output afk-acp-smoke"],
    ["linux", "echo afk-acp-smoke"],
  ])("only approves the fixed %s command once in the prompt's session", (platform, command) => {
    expect(agySmokeCommand(platform)).toBe(command);
    const child = agyCapture.calls.find(c => c.name === "run_command")!;
    const toolCall = { ...child, rawInput: { CommandLine: command } };
    const once = { kind: "allow_once", optionId: "allow", name: "Allow" };
    const always = { kind: "allow_always", optionId: "always", name: "Always allow" };
    const params = { toolCall, sessionId: "parent", options: [always, once] };
    expect(agyCommandApproval(params, "parent", platform)).toBe(once);
    expect(agyCommandApproval(new AgyBackend().normalizePermissionParams(params), "parent", platform)).toBe(once);
    expect(agyCommandApproval(params, "other", platform)).toBeUndefined();
    expect(agyCommandApproval(params, undefined, platform)).toBeUndefined();
    expect(agyCommandApproval({ ...params, options: [always] }, "parent", platform)).toBeUndefined();
    for (const invalid of [
      { ...toolCall, kind: "edit" },
      { ...toolCall, name: "other_command" },
      { ...toolCall, rawInput: { CommandLine: command + " && echo extra" } },
      { ...toolCall, rawInput: { CommandLine: command, command: "echo extra" } },
    ]) expect(agyCommandApproval({ ...params, toolCall: invalid }, "parent", platform)).toBeUndefined();
  });

  it("requires a completed normalized command on the approved call ID", () => {
    const command = agySmokeCommand();
    const rawFrames = agyCapture.calls.filter(c => c.name === "run_command")
      .map(raw => ({ raw: { ...raw, rawInput: { CommandLine: command } } }));
    const frames = framesFor(new AgyBackend(), rawFrames);
    const id = rawFrames[0].raw.toolCallId;
    expect(() => checkAgyCommandCompletion(frames, "parent", id)).not.toThrow();
    expect(() => checkAgyCommandCompletion(frames, "parent", id + "-other")).toThrow(/did not complete/);
    expect(() => checkAgyCommandCompletion(frames.slice(0, -1), "parent", id)).toThrow(/did not complete/);
  });

  it("passes agy 1.5.19 compact admission with increasing usage and no completion signal", () => {
    const result = { stopReason: "end_turn" };
    const usage = { sessionUpdate: "usage_update", used: 18071 };
    const detail = checkAgyCompact(result, [usage], 16534, "1.5.19", adapterCompactSignal);
    expect(detail).toContain("16534 → 18071");
    expect(detail).toContain("agy 1.5.19 sends no compaction signal over ACP");
    expect(checkAgyCompact(result, [], undefined, "1.5.19", adapterCompactSignal)).toContain("not reported → not reported");
    expect(() => checkAgyCompact({ stopReason: "cancelled" }, [], 16534, "1.5.19", adapterCompactSignal)).toThrow(/end_turn/);
    expect(() => checkAgyCompact({ ...result, error: { message: "rejected" } }, [], 16534, "1.5.19", adapterCompactSignal)).toThrow(/error/);
    const chunks = ["Compacting ", "failed"].map(text => ({ sessionUpdate: "agent_message_chunk", content: { text } }));
    expect(() => checkAgyCompact(result, [usage, ...chunks], 16534, "1.5.19", adapterCompactSignal)).toThrow(/compaction failed/);
    const failed = { sessionUpdate: "tool_call_update", status: "failed", _meta: { contextCompaction: true } };
    expect(() => checkAgyCompact(result, [failed], 16534, "1.5.19", adapterCompactSignal)).toThrow(/compaction failed/);
  });

  it("only allows one-shot writes to the designated scratch file in the smoke's permission turn", () => {
    const raw = agyCapture.writeRequest.params;
    const path = join(process.cwd(), "permission-write.txt");
    const params = { ...raw, sessionId: "scratch", toolCall: { ...raw.toolCall, rawInput: { Path: path } } };
    expect(agyWriteApproval(params, process.cwd(), "scratch")).toMatchObject({ kind: "allow_once" });
    expect(agyWriteApproval(params, process.cwd(), undefined)).toBeUndefined();
    expect(agyWriteApproval({ ...params, options: [{ kind: "allow_always", optionId: "always" }] }, process.cwd(), "scratch")).toBeUndefined();
    expect(agyWriteApproval({ ...params, toolCall: { ...params.toolCall, rawInput: { Path: "../permission-write.txt" } } },
      process.cwd(), "scratch")).toBeUndefined();
  });

  it("requires the named child tool stream on the normalized parent card", () => {
    const backend = new AgyBackend();
    const frames = framesFor(backend, agyCapture.calls.map(raw => ({ raw })));
    const settled = backend.turnEnded("completed");
    expect(checkAgySubagent(frames, "parent", isSubagentToolCall, settled)).toContain("named child tool frames");
    expect(() => checkAgySubagent([], "parent", isSubagentToolCall, [])).toThrow(/model did not delegate/);
    expect(() => checkAgySubagent(frames.slice(0, 2), "parent", isSubagentToolCall, settled)).toThrow(/no named child tool calls/);
    expect(() => checkAgySubagent(frames, "parent", isSubagentToolCall, [])).toThrow(/did not settle/);
    frames[2].childSessionId = undefined;
    expect(() => checkAgySubagent(frames, "parent", isSubagentToolCall, settled)).toThrow(/did not route/);
  });
});

it("Claude smoke accepts settled background, but requires a result when the card claims done", () => {
  const backend = new ClaudeBackend();
  const frames = framesFor(backend, claudeBackground.launch.map(raw => ({ raw })));
  expect(checkSubagents(frames, "parent", isSubagentToolCall)).toContain("1 in background");
  const append = (raw: any) => frames.push(...framesFor(backend, [{ raw }]));
  append({ sessionUpdate: "async_task_state_update", asyncTaskId: "unrelated", state: "completed", summary: "ok" });
  append(claudeBackground.wake);
  expect(checkSubagents(frames, "parent", isSubagentToolCall)).toContain("1 in background");
  append({ sessionUpdate: "async_task_state_update", asyncTaskId: "agent-task", state: "completed" });
  expect(() => checkSubagents(frames, "parent", isSubagentToolCall)).toThrow(/no non-empty/);
  append({ sessionUpdate: "async_task_state_update", asyncTaskId: "agent-task", state: "completed", summary: "ok" });
  expect(checkSubagents(frames, "parent", isSubagentToolCall)).toContain("completed with non-empty result");
  // Catch regression even if a broken normalizer forwards the receipt again.
  const receipt = claudeBackground.launch.at(-1)!;
  append({ ...receipt, rawOutput: { output: receipt.content?.[0]?.content.text } });
  frames.at(-1)!.update = { ...receipt, rawOutput: { output: receipt.content?.[0]?.content.text } };
  expect(() => checkSubagents(frames, "parent", isSubagentToolCall)).toThrow(/receipt is not/);
});

it("Claude smoke rejects a running receipt and receipt text leaked into a reply", () => {
  const frames = framesFor(new ClaudeBackend(), claudeBackground.launch.map(raw => ({ raw })));
  frames.at(-1)!.update.status = "in_progress";
  expect(() => checkSubagents(frames, "parent", isSubagentToolCall)).toThrow(/did not complete/);
  frames.at(-1)!.update.status = "background";
  frames.push({ sessionId: "parent", update: { sessionUpdate: "agent_message_chunk", content: {
    type: "text", text: claudeBackground.launch.at(-1)!.content?.[0]?.content.text,
  } } } as any);
  expect(() => checkSubagents(frames, "parent", isSubagentToolCall)).toThrow(/receipt is not/);
});

describe("live smoke catalog selection", () => {
  it.each([
    ["codex", new CodexBackend(), "gpt-6-luna", "low"],
    ["claude", new ClaudeBackend(), "haiku", "low"],
    ["muse", new MuseBackend(), "muse-spark-1.3-contributor", "none"],
  ] as const)("ranks the captured %s catalog AFTER the real app normalizer", (provider, backend, modelId, effort) => {
    const normalized = backend.normalizeSessionResponse(structuredClone(liveCatalogs[provider].session));
    expect(selectSmokeModel(normalized)).toMatchObject({ modelId, effort });
    const desktop = desktopSmokeCatalog({ modelId: normalized.models.currentModelId,
      models: normalized.models.availableModels.map((m: any) => ({ ...m,
        supportsReasoningEffort: m._meta?.supportsReasoningEffort, reasoningEfforts: m._meta?.reasoningEfforts?.map((e: any) => e.value) })) });
    expect(selectSmokeModel(desktop)).toMatchObject({ modelId, effort });
    if (provider === "codex") expect(() => selectSmokeModel(normalized, "gpt-6-luna[low]")).toThrow(/not in the advertised/);
  });

  it("uses Claude's post-Haiku config menu, which removes effort, rather than stale per-model metadata", () => {
    const initial = new ClaudeBackend().normalizeSessionResponse(liveCatalogs.claude.session);
    const haiku = initial.models.availableModels.find((m: any) => m.modelId === "haiku");
    expect(selectSmokeEffort(liveCatalogs.claude.session, haiku)).toEqual({ configId: "effort", effort: "low" });
    expect(selectSmokeEffort(liveCatalogs.claude.afterModel, haiku)).toEqual({ effort: undefined });
    expect(selectSmokeEffort(liveCatalogs.codex.session, {})).toEqual({ configId: "reasoning_effort", effort: "low" });
    expect(selectSmokeEffort(liveCatalogs.muse.session, liveCatalogs.muse.session.models.availableModels[0])).toEqual({ effort: "none" });
  });

  it("honors advertised thought-level ids and refuses ambiguous/unrecognized options", () => {
    const option = { id: "thinking", category: "thought_level", options: [{ value: "high" }, { value: "minimal" }] };
    expect(selectSmokeEffort({ configOptions: [option] }, {})).toEqual({ configId: "thinking", effort: "minimal" });
    expect(() => selectSmokeEffort({ configOptions: [option, { ...option, id: "effort" }] }, {})).toThrow(/ambiguous/);
    expect(() => selectSmokeEffort({ configOptions: [{ ...option, options: [{ value: "turbo" }] }] }, {})).toThrow(/unrecognized/);
  });

  it("preserves Muse's current privacy variant without pretending the catalog proves prices", () => {
    const response = structuredClone(liveCatalogs.muse.session);
    expect(selectSmokeModel(response).basis).toContain("cheapest is unproven");
    response.models.currentModelId = "muse-spark-1.2";
    expect(selectSmokeModel(response).modelId).toBe("muse-spark-1.2");
    response.models.currentModelId = "missing";
    expect(() => selectSmokeModel(response)).toThrow(/no recognizable/);
    // Muse 1.4.25's catalog mixes families; the account's own choice still wins.
    response.models.availableModels = ["muse-wonder-1.0", "muse-ember-1.0", "muse-spark-1.2", "muse-spark-1.3"]
      .map(modelId => ({ modelId, name: modelId }));
    response.models.currentModelId = "muse-wonder-1.0";
    expect(selectSmokeModel(response).modelId).toBe("muse-wonder-1.0");
  });

  it("validates one cheap scenario before launching a provider", () => {
    const allowed = ["plain reply", "subagent", "workflow"];
    expect(smokeScenario(["--provider=codex", "--scenario=plain-reply"], allowed)).toBe("plain reply");
    expect(smokeScenario([], allowed)).toBeUndefined();
    for (const args of [["--scenario="], ["--scenario=typo"], ["--scenario=subagent", "--scenario=workflow"]]) {
      expect(() => smokeScenario(args, allowed)).toThrow();
    }
  });
  const model = (modelId: string, efforts?: string[]) => ({ modelId, name: modelId,
    _meta: { supportsReasoningEffort: !!efforts, reasoningEfforts: efforts?.map(value => ({ value })) } });
  const catalog = (models: any[]) => ({ models: { availableModels: models } });

  it.each([
    ["codex", ["gpt-future", "gpt-future-mini"]],
    ["claude", ["opus-next", "haiku-next"]],
    ["grok", ["grok-future", "grok-future-fast"]],
    ["muse", ["muse-large", "muse-small"]],
  ])("selects %s economy tiers from the advertised catalog, not pinned IDs", (_, ids) => {
    const result = selectSmokeModel(catalog(ids.map(id => model(id, ["high", "low", "medium"]))));
    expect(result).toMatchObject({ modelId: ids[1], effort: "low" });
    expect(result.basis).toContain("catalog supplies no prices");
  });

  it("honors an exact advertised override and rejects stale overrides and ambiguous menus", () => {
    const response = catalog([model("unknown-a"), model("unknown-b")]);
    expect(selectSmokeModel(response, "unknown-b")).toMatchObject({ modelId: "unknown-b", basis: "env override" });
    expect(() => selectSmokeModel(response, "old-model")).toThrow(/not in the advertised/);
    expect(() => selectSmokeModel(response)).toThrow(/no recognizable economy tier/);
    expect(() => selectSmokeModel(catalog([model("future-mini-a"), model("future-mini-b")]))).toThrow(/tied economy tiers/);
    expect(() => selectSmokeModel({})).toThrow(/no models/);
    expect(selectSmokeModel(catalog([model("only-model")])).modelId).toBe("only-model");
  });

  it("does not select a default alias, and honors the catalog's explicit cheapest description", () => {
    expect(selectSmokeModel(catalog([model("default"), model("muse")] )).modelId).toBe("muse");
    expect(selectSmokeModel(catalog([model("nano-future"), { ...model("new-tier"), description: "Our cheapest model" }])).modelId).toBe("new-tier");
  });

  it("only chooses advertised efforts; absent support is N/A, unknown menus fail", () => {
    expect(lowestSmokeEffort(model("a", ["low", "none", "minimal"]))).toBe("none");
    expect(lowestSmokeEffort(model("a", ["high"]))).toBe("high");
    expect(lowestSmokeEffort(model("a"))).toBeUndefined();
    expect(() => lowestSmokeEffort(model("a", ["new-effort"]))).toThrow(/unrecognized effort/);
    expect(() => lowestSmokeEffort(model("a", []))).toThrow(/no effort menu/);
  });

  it("an effort override must be advertised, and replaces the lowest", () => {
    expect(lowestSmokeEffort(model("a", ["none", "low", "high"]), "low")).toBe("low");
    expect(() => lowestSmokeEffort(model("a", ["none", "low"]), "ultra")).toThrow(/not advertised/);
    expect(lowestSmokeEffort(model("a"), "low")).toBeUndefined();
    expect(selectSmokeEffort(liveCatalogs.muse.session, liveCatalogs.muse.session.models.availableModels[0], "low")).toEqual({ effort: "low" });
  });

  it("uses the providers' actual catalog normalizers", () => {
    const codex = new CodexBackend().normalizeSessionResponse(catalog([
      model("future-mini[high]"), model("future-mini[low]"),
    ]));
    expect(selectSmokeModel(codex)).toMatchObject({ modelId: "future-mini", effort: "low" });
    const claude = new ClaudeBackend().normalizeSessionResponse({ configOptions: [
      { id: "model", currentValue: "opus-future", options: [{ value: "opus-future", name: "Opus" }, { value: "haiku-future", name: "Haiku" }] },
      { id: "effort", currentValue: "high", options: [{ value: "default" }, { value: "low" }, { value: "high" }] },
    ] });
    expect(selectSmokeModel(claude)).toMatchObject({ modelId: "haiku-future", effort: "low" });
    const muse = new MuseBackend().normalizeSessionResponse({ _meta: catalog([model("muse", ["none", "ultra"])]) });
    expect(selectSmokeModel(muse)).toMatchObject({ modelId: "muse", effort: "none" });
  });
});

describe("normalized delegation evidence", () => {
  const codex = [
    { raw: { sessionUpdate: "subagent_spawned", subagentSessionId: "child", task: "ok" } },
    { sessionId: "child", raw: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "ok" } } },
    { raw: { sessionUpdate: "subagent_state_update", subagentSessionId: "child", state: "completed" } },
  ];
  it("correlates the real Codex synthetic card with its own child stream", () => {
    expect(checkSubagents(framesFor(new CodexBackend(), codex), "parent", isSubagentToolCall)).toContain("completed with non-empty result");
    for (const sessionId of ["parent", "unrelated-child"]) {
      const wrong = codex.map((f, i) => i === 1 ? { ...f, sessionId } : f);
      expect(() => checkSubagents(framesFor(new CodexBackend(), wrong), "parent", isSubagentToolCall)).toThrow(/no non-empty/);
    }
  });
  it.each(["running", "failed", "cancelled"])("rejects a Codex child in %s state", state => {
    const updates = [...codex.slice(0, 2), { raw: { ...codex[2].raw, state } }];
    expect(() => checkSubagents(framesFor(new CodexBackend(), updates), "parent", isSubagentToolCall)).toThrow(/did not complete/);
  });
  it("checks Claude's normalized hand-back and merges metadata across sparse updates", () => {
    const updates = [
      { raw: { sessionUpdate: "tool_call", toolCallId: "agent", kind: "think", _meta: { claudeCode: { toolName: "Agent", subagent: true } } } },
      { raw: { sessionUpdate: "tool_call_update", toolCallId: "agent", status: "completed",
        _meta: { claudeCode: { toolName: "Agent", subagent: true } },
        rawOutput: "[Subagent hand-back]\nThe report follows:\n  ok\nagentId: child" } },
    ];
    expect(checkSubagents(framesFor(new ClaudeBackend(), updates), "parent", isSubagentToolCall)).toContain("1 normalized");
    expect(() => checkSubagents(framesFor(new ClaudeBackend(), updates.map((f, i) => i ? { raw: { ...f.raw, rawOutput: "" } } : f)), "parent", isSubagentToolCall)).toThrow(/no non-empty/);
  });
  it("requires Claude child text after the matching card was created on both live and replay", () => {
    const launch = claudeBackground.launch[0];
    const childText = { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "child report" },
      _meta: { claudeCode: { parentToolUseId: launch.toolCallId } } };
    const live = framesFor(new ClaudeBackend(), [launch, childText, ...claudeBackground.launch.slice(1)].map(raw => ({ raw })));
    const ids = checkClaudeSubagentText(live, "parent");
    expect(ids).toEqual([launch.toolCallId]);
    const replay = framesFor(new ClaudeBackend(), [launch, childText].map(raw => ({ raw })));
    expect(checkClaudeSubagentText(replay, "parent", ids)).toEqual(ids);
    expect(() => checkClaudeSubagentText(replay.slice(0, 1), "parent", ids)).toThrow(/received no child text/);
    expect(() => checkClaudeSubagentText(replay.toReversed(), "parent", ids)).toThrow(/received no child text/);
    expect(() => checkClaudeSubagentText([replay[0], { ...replay[1], childSessionId: undefined }], "parent", ids)).toThrow(/leaked/);
    const handback = { sessionUpdate: "tool_call", toolCallId: "handback", title: "SubagentHandback", kind: "other", status: "pending",
      rawInput: { message: "ok" }, _meta: { claudeCode: { toolName: "SubagentHandback", parentToolUseId: launch.toolCallId } } };
    const handbackOnly = framesFor(new ClaudeBackend(), [launch, handback].map(raw => ({ raw })));
    expect(() => checkClaudeSubagentText(handbackOnly, "parent", ids)).toThrow(expect.objectContaining({ code: "NOT_OBSERVED" }));
  });
  it("distinguishes model refusal from a lost normalized delegation", () => {
    expect(() => checkSubagents([], "parent", isSubagentToolCall)).toThrow(/model did not delegate/);
    expect(() => checkSubagents(codex.map(f => ({ ...f, update: undefined })), "parent", isSubagentToolCall)).toThrow(/no normalized subagent card/);
    expect(inconclusive("NOT_OBSERVED", "not observed")).toMatchObject({ code: "NOT_OBSERVED", message: "not observed" });
  });

  const script = { sessionUpdate: "tool_call", toolCallId: "launch-live", _meta: { claudeCode: { toolName: "Workflow" } },
    rawInput: { script: "export const meta = { phases: [{ title: 'One' }, { title: 'Two' }] };" } };
  const claudeFrames = (updates: any[]) => framesFor(new ClaudeBackend(), updates.map(raw => ({ raw })), new ClaudeBackend());
  it("requires Claude's complete up-front step roster from the Workflow script meta", () => {
    const frames = claudeFrames([script, ...claudeWorkflow]);
    expect(checkWorkflow(frames, "claude")).toContain("all steps seeded");
    expect(frames.find(f => f.workflow)?.workflow?.phases?.map(p => p.state)).toEqual(["pending", "pending"]);
    expect(() => checkWorkflow(claudeFrames(claudeWorkflow), "claude")).toThrow(/script metadata/);
    const lateStep = structuredClone(frames);
    lateStep.at(-1)!.workflow!.phases!.push({ title: "Surprise" });
    expect(() => checkWorkflow(lateStep, "claude")).toThrow(/discovered late/);
    const noAir = frames.map(f => ({ ...f, raw: f.raw.sessionUpdate.startsWith("async_task_") ? {} : f.raw }));
    expect(() => checkWorkflow(noAir, "claude")).toThrow(/correlated AIR/);
    const unrelatedAir = frames.map(f => ({ ...f, raw: f.raw.sessionUpdate === "async_task_spawned" ? { ...f.raw, asyncTaskId: "unrelated" } : f.raw }));
    expect(() => checkWorkflow(unrelatedAir, "claude")).toThrow(/correlated AIR/);
  });
  it.each(["muse", "grok"])("parses %s snapshots and rejects failed, cancelled, single-child and missing completion", provider => {
    const progress = (status: string, count = 2) => ({ sessionUpdate: "workflow_updated", run_id: "run", status,
      phases: Array.from({ length: count }, (_, i) => ({ title: String(i) })),
      agents: Array.from({ length: count }, (_, i) => ({ agent_id: String(i), label: String(i) })) });
    const frames = (status: string, count = 2) => framesFor(provider === "muse" ? new MuseBackend() : grokBackend,
      [progress(status, count)].map(raw => ({ raw: provider === "muse" ? { sessionUpdate: "session_info_update", _meta: { "muse/workflow": raw } } : raw })));
    expect(checkWorkflow(frames("completed"), provider)).toContain("parsed done=true");
    for (const status of ["failed", "cancelled", "running"]) expect(() => checkWorkflow(frames(status), provider)).toThrow(/did not finish successfully/);
    expect(() => checkWorkflow(frames("completed", 1), provider)).toThrow(/never showed >=2/);
    expect(() => checkWorkflow([...frames("completed"), { workflow: { ...frames("completed")[0].workflow, id: "unrelated" } }], provider)).toThrow(/unrelated run IDs/);
  });
  it("never labels a lost workflow projection as model refusal", () => {
    expect(() => checkWorkflow([], "muse")).toThrow(/model did not delegate/);
    for (const raw of [script, { sessionUpdate: "tool_call", title: "workflow" }, { sessionUpdate: "async_task_spawned", taskType: "workflow" }]) {
      expect(delegationAttempted([{ raw }], "workflow")).toBe(true);
      expect(() => checkWorkflow([{ raw }], "claude")).toThrow(/no parsed workflowUpdate/);
    }
    expect(delegationAttempted([{ raw: { sessionUpdate: "agent_message_chunk", content: { text: "I ran a workflow" } } }], "workflow")).toBe(false);
  });
});

describe("Muse delivery-window evidence", () => {
  const chunk = { method: "session/update", params: { sessionId: "s", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "result" } } } };
  it("requires an unsolicited parent answer after the launch RPC and workflow completion", () => {
    expect(isMuseDeliveryChunk(chunk, "s", true, true)).toBe(true);
    expect(isMuseDeliveryChunk(chunk, "s", false, true)).toBe(false);
    expect(isMuseDeliveryChunk(chunk, "s", true, false)).toBe(false);
    expect(isMuseDeliveryChunk(chunk, "other", true, true)).toBe(false);
    expect(isMuseDeliveryChunk({ ...chunk, method: "replay" }, "s", true, true)).toBe(false);
    expect(isMuseDeliveryChunk({ ...chunk, params: { ...chunk.params, update: { sessionUpdate: "session_info_update" } } }, "s", true, true)).toBe(false);
  });
});


it("does not claim Muse's provider-controlled permission policy must ask", () => {
  expect(permissionSmokeNotApplicable("muse")).toContain("approval policy to Muse");
  expect(permissionSmokeNotApplicable("muse")).toContain("not exercised");
  expect(permissionSmokeNotApplicable("codex")).toBeUndefined();
  expect(permissionSmokeNotApplicable("claude")).toBeUndefined();
});
