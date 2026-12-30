import { expect, it, vi } from "vitest";
import { MODEL_EFFORT_PREFS_KEY, rememberedModelEffort } from "../src/mode-prefs";
import { backends, effortHost } from "./effort-harness";

it.each([false, true])("applies a model, effort and mode received during a cold start before the prompt behind them (combined=%s)", async combined => {
  const h = effortHost(backends.find(b => b.provider === "grok")!, false);
  const { sidebar, session, client, events } = h;
  delete sidebar.waitForSessionStart;
  const nextModel = "new-model";
  client.availableModels.push({ ...client.availableModels[0], modelId: nextModel });
  vi.spyOn(client, "setModel").mockImplementation(async modelId => {
    events.push("model:" + modelId);
    client.currentModelId = modelId;
  });
  vi.spyOn(client, "setReasoningEffort").mockImplementation(async level => {
    events.push("effort:" + level);
    client.currentReasoningEffort = level;
    return true;
  });
  vi.spyOn(client, "setMode").mockImplementation(async mode => {
    events.push("mode:" + mode);
  });
  session.priming = true;
  session.client = undefined;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const start = sidebar.runExclusiveSessionStart(session, async () => {
    await gate;
    session.client = client;
    session.priming = false;
  });
  const model = h.receive({ type: "setModel", modelId: nextModel, sessionId: h.sessionId, ...(combined ? { effort: "low" } : {}) });
  const effort = combined ? Promise.resolve() : h.receive({ type: "setEffort", level: "low", sessionId: h.sessionId });
  const mode = h.receive({ type: "setMode", modeId: "yolo", sessionId: h.sessionId });
  const send = h.receive({ type: "send", text: "prompt after waking" });
  expect(events).toEqual([]);
  release();
  await Promise.all([start, model, effort, mode, send]);
  expect(events).toEqual(["model:new-model", "effort:low", "mode:default", "prompt"]);
  expect(h.prompts).toEqual(["low"]);
  expect(client.currentModelId).toBe(nextModel);
  expect(session.autoApprove).toBe(true);
});

it("keeps an ordinary remote mode pick after the held agent change replaces New's id", async () => {
  const h = effortHost(backends.find(b => b.provider === "grok")!, false);
  const replacement = effortHost(backends.find(b => b.provider === "claude")!, false).client;
  const mode = vi.spyOn(replacement, "setMode").mockResolvedValue(undefined);
  h.session.hasHistory = false;
  h.sidebar.connectedProviders = () => ["grok", "claude"];
  h.sidebar.rememberProjectProvider = vi.fn();
  h.sidebar.discardRestartedEmptySession = vi.fn();
  h.sidebar.pendingConfirms = new Map();
  vi.spyOn(h.client, "dispose").mockResolvedValue(undefined);
  h.sidebar.startSession.mockImplementation(async (_id: unknown, target: typeof h.session) => {
    target.activeSessionId = "replacement";
    replacement.sessionId = "replacement";
    target.client = replacement;
    return replacement;
  });
  // The actual remote ingress parser is part of receive(). Deliver the mode
  // only after the agent replacement has already changed the source id.
  await h.receive({ type: "setModel", provider: "claude", modelId: "probe-model", sessionId: h.sessionId });
  expect(h.session.activeSessionId).toBe("replacement");
  expect(h.session.provider).toBe("claude");
  await h.receive({ type: "setMode", modeId: "yolo", sessionId: h.sessionId });
  expect(mode).toHaveBeenCalledWith("yolo");
  expect(h.session.autoApprove).toBe(true);
});

it("does not run a remote prompt that still names the previously displayed conversation", async () => {
  const h = effortHost(backends.find(b => b.provider === "grok")!, false);
  const submissionId = "a".repeat(48);
  await h.receive({ type: "send", text: "belongs to A", sessionId: "previous", submissionId });
  expect(h.client.prompt).not.toHaveBeenCalled();
  expect(h.remote).toContainEqual(expect.objectContaining({ type: "error", submissionId, deliveryRefused: true }));
});

it.each(["grok", "codex", "claude", "agy"])("keeps Plan on an empty %s chat when effort Reset restarts it before Send", async provider => {
  const h = effortHost(backends.find(b => b.provider === provider)!, false);
  const { session, client, sidebar } = h;
  session.hasHistory = false;
  session.planModeAvailable = true;
  sidebar.modelsForSession = () => client.availableModels;
  if (provider === "agy") Object.defineProperty(client, "pickerModes", { value: ["agent", "plan"] });
  vi.spyOn(client, "setMode").mockImplementation(async mode => {
    client.currentModeId = mode;
    client.planActive = mode === "plan";
    if (provider === "codex") sidebar.setPlanActive(session, client.planActive);
  });
  await h.receive({ type: "setMode", modeId: "plan" });
  expect(session.planActive).toBe(true);
  sidebar.startSession.mockImplementation(async () => {
    session.planActive = false;
    client.planActive = false;
    client.currentModeId = "default";
    client.currentReasoningEffort = "";
    return client;
  });
  let planAtPrompt: boolean[] | undefined;
  vi.mocked(client.prompt).mockImplementation(async () => {
    planAtPrompt = [session.planActive, client.planActive];
    return {};
  });
  await Promise.all([h.receive({ type: "setEffort", level: "" }), h.receive({ type: "send", text: "Plan first" })]);
  expect(client.prompt).toHaveBeenCalledOnce();
  expect(planAtPrompt).toEqual([true, true]);
});

it.each([false, true])("runs a remote first prompt only in an empty chat (history=%s)", async hasHistory => {
  const h = effortHost(backends.find(b => b.provider === "grok")!, false);
  const submissionId = "a".repeat(48);
  h.session.hasHistory = hasHistory;
  h.sidebar.modelsForSession = () => h.client.availableModels;
  await h.receive({ type: "send", text: "belongs to New", firstPrompt: true, submissionId });
  if (hasHistory) {
    expect(h.client.prompt).not.toHaveBeenCalled();
    expect(h.remote).toContainEqual(expect.objectContaining({ type: "error", submissionId, deliveryRefused: true }));
  } else expect(h.client.prompt).toHaveBeenCalledOnce();
});

it.each(["local", "remote"] as const)("settles a %s image receipt when its session no longer matches", async origin => {
  const h = effortHost(backends.find(b => b.provider === "grok")!, false);
  const previewId = "a".repeat(48);
  const stage = vi.spyOn(h.sidebar, "addPastedImage").mockResolvedValue(undefined);
  const message = { type: "pasteImage", sessionId: "previous", mimeType: "image/png", data: "iVBORw==", previewId };
  if (origin === "remote") await h.receive(message);
  else await h.sidebar.onMessage(message, "local");
  expect(stage).not.toHaveBeenCalled();
  expect(origin === "remote" ? h.remote : h.local).toContainEqual(expect.objectContaining({ type: "chips", failedPreviewId: previewId, attachmentWarning: expect.any(String) }));
});

it.each([["local", "pasteText"], ["local", "uploadFile"], ["remote", "pasteText"], ["remote", "uploadFile"]] as const)(
  "refuses a %s %s receipt for a chat that was left", async (origin, type) => {
    const h = effortHost(backends.find(b => b.provider === "grok")!, false);
    const stage = vi.spyOn(h.sidebar, type === "pasteText" ? "addPastedText" : "addUploadedFile").mockResolvedValue(undefined);
    const pasteId = "a".repeat(48);
    const message = type === "pasteText"
      ? { type, sessionId: "previous", text: "x".repeat(32769), pasteId }
      : { type, sessionId: "previous", name: "notes.txt", data: "aGk=" };
    if (origin === "remote") await h.receive(message);
    else await h.sidebar.onMessage(message, "local");
    expect(stage).not.toHaveBeenCalled();
    const frames = origin === "remote" ? h.remote : h.local;
    expect(frames).toContainEqual(expect.objectContaining({ type: "chips", attachmentWarning: expect.any(String) }));
    if (type === "pasteText") expect(frames).toContainEqual({ type: "pasteTextSettled", pasteId });
  });

for (const backend of backends) {
  it(backend.provider + " announces an accepted phone effort once to each view of the chat", async () => {
    const h = effortHost(backend, false);
    await h.receive({ type: "setEffort", level: "low" });
    for (const frames of [h.local, h.editor, h.remote]) {
      expect(frames.filter(m => m.type === "modelChanged")).toEqual([
        expect.objectContaining({ modelId: h.modelId, effort: "low" }),
      ]);
      expect(frames.some(m => m.type === "initialState")).toBe(false);
    }
  });

  it.each([false, true])(backend.provider + " saves immediately and applies before the next prompt (busy=%s)", async busy => {
    const h = effortHost(backend, busy);
    const { session, modelId, sessionId, events, request } = h;
    if (busy) session.queuedSends = [{ text: "next", chips: [] }];
    await h.receive({ type: "setEffort", level: "low" });
    expect(rememberedModelEffort(h.values[MODEL_EFFORT_PREFS_KEY], backend.provider, modelId)).toBe("low");
    if (busy) {
      expect(events).toEqual([]);
      h.finish();
      await h.sidebar.maybeFlushQueuedSends(session);
      expect(events).toEqual(["after:low", "prompt"]);
      expect(h.prompts).toEqual(["low"]);
    } else expect(events).toEqual(["after:low"]);
    expect(h.values["grok.sessionMeta"]?.[sessionId]?.pendingCodexModel).toEqual(
      backend.provider === "codex" && !busy ? { modelId, effort: "low" } : undefined,
    );
    if (backend.provider === "grok") {
      expect(request).toHaveBeenCalledWith("session/set_model", { sessionId, modelId, _meta: { reasoningEffort: "low" } });
    } else {
      const configId = backend.provider === "agy" ? "thought_level" : backend.provider === "claude" ? "effort" : "reasoning_effort";
      expect(request).toHaveBeenCalledWith("session/set_config_option", { sessionId, configId, value: "low" });
    }
    h.uninterrupted();
  });
}

it("keeps an accepted Codex effort when the queued turn is cancelled", async () => {
  const h = effortHost();
  await h.receive({ type: "setEffort", level: "low" });
  expect(h.values["grok.sessionMeta"]?.[h.sessionId]?.pendingCodexModel).toEqual({ modelId: h.modelId, effort: "low" });
  h.finish();
  h.client.lastPromptStopReason = "cancelled";
  await h.receive({ type: "send", text: "next" });
  expect(h.prompts).toEqual(["low"]);
  expect(h.values["grok.sessionMeta"][h.sessionId].pendingCodexModel).toEqual({ modelId: h.modelId, effort: "low" });
});

it("keeps the newest busy Codex pick across a slow chat save before the next send", async () => {
  const h = effortHost();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const update = h.sidebar.state.update;
  h.sidebar.state.update = async (key: string, value: any) => {
    if (key === "grok.sessionMeta" && value[h.sessionId].pendingCodexModel.effort === "low") await gate;
    await update(key, value);
  };
  const low = h.receive({ type: "setEffort", level: "low" });
  const high = h.receive({ type: "setEffort", level: "high" });
  await new Promise(resolve => setImmediate(resolve));
  release();
  await Promise.all([low, high]);
  expect(h.values["grok.sessionMeta"]?.[h.sessionId]?.pendingCodexModel).toEqual({ modelId: h.modelId, effort: "high" });
});

it("still sends at the accepted effort when the Codex pick cannot be saved", async () => {
  const h = effortHost();
  const update = h.sidebar.state.update;
  h.sidebar.state.update = async (key: string, value: unknown) => {
    if (key === "grok.sessionMeta") throw Error("disk full");
    await update(key, value);
  };
  await h.receive({ type: "setEffort", level: "low" });
  h.finish();
  await h.receive({ type: "send", text: "next" });
  expect(h.prompts).toEqual(["low"]);
  expect(h.sidebar.host.appendLine).toHaveBeenCalledWith(expect.stringContaining("could not save"));
});

it.each([["low"], ["low", "high"]].map(levels => ({ levels })))("serializes delayed saves and automatic drain for $levels", async ({ levels }) => {
  const h = effortHost();
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  const update = h.sidebar.state.update;
  h.sidebar.state.update = vi.fn(async (key, value) => {
    if (key === MODEL_EFFORT_PREFS_KEY) await blocked;
    await update(key, value);
  });
  await h.sidebar.onMessage({ type: "queueSend", text: "next" }, "local");
  const selections = levels.map(level => h.receive({ type: "setEffort", level }));
  h.finish();
  const drain = h.sidebar.maybeFlushQueuedSends(h.session);
  await Promise.resolve();
  expect(h.sidebar.state.update).toHaveBeenCalled();
  expect(h.events).toEqual([]);
  release();
  await Promise.all([...selections, drain]);
  expect(h.events).toEqual(["after:" + levels.at(-1), "prompt"]);
  expect(h.prompts).toEqual([levels.at(-1)]);
  expect(rememberedModelEffort(h.values[MODEL_EFFORT_PREFS_KEY], "codex", h.modelId)).toBe(levels.at(-1));
  h.uninterrupted();
});

it.each(["session", "client", "model", "provider", "generation", "idle pick"])("discards deferred effort after a %s change", async change => {
  const h = effortHost();
  await h.receive({ type: "setEffort", level: "low" });
  h.finish();
  if (change === "session") h.client.sessionId = h.session.activeSessionId = "other";
  if (change === "client") h.session.client = Object.assign(Object.create(h.client), { sessionId: h.sessionId });
  if (change === "model") h.client.currentModelId = "other";
  if (change === "provider") h.session.provider = "claude";
  if (change === "generation") h.session.gen++;
  if (change === "idle pick") await h.receive({ type: "setEffort", level: "high" });
  await h.receive({ type: "send", text: "manual" });
  expect(h.events).toEqual(change === "idle pick" ? ["after:high", "prompt"] : ["prompt"]);
  expect(h.prompts).toEqual(["high"]);
  expect(h.session.nextEffort).toBeUndefined();
  h.uninterrupted();
});

it("keeps Grok's command palette switch from restarting an active turn", async () => {
  const h = effortHost(backends.find(b => b.provider === "grok")!);
  const switchRpc = vi.spyOn(h.client, "setModel");
  await h.sidebar.switchModel("another", h.session);
  expect(switchRpc).not.toHaveBeenCalled();
  h.uninterrupted();
});

it("shows an effort picked during a turn on every open view", async () => {
  const h = effortHost();
  const emit = vi.spyOn(h.sidebar, "emit");
  await h.receive({ type: "setEffort", level: "low" });
  expect(emit).toHaveBeenCalledWith(h.session, expect.objectContaining({
    type: "modelChanged", modelId: h.modelId, effort: h.client.currentReasoningEffort ?? "", nextEffort: "low",
  }));
  // Another pick after the turn drops the waiting one, on every view too.
  h.finish();
  emit.mockClear();
  await h.receive({ type: "setEffort", level: "" });
  expect(emit).toHaveBeenCalledWith(h.session, expect.objectContaining({ type: "modelChanged", nextEffort: "" }));
});

it("keeps the queued effort if a model switch cannot run during the turn", async () => {
  const h = effortHost();
  await h.receive({ type: "setEffort", level: "low" });
  await h.sidebar.switchModel("another", h.session);
  await h.sidebar.onMessage({ type: "setModel", provider: "codex", modelId: "another", effort: "high" }, "local");
  expect(h.request).not.toHaveBeenCalled();
  h.finish();
  await h.receive({ type: "send", text: "manual" });
  expect(h.prompts).toEqual(["low"]);
  h.uninterrupted();
});

it("keeps the active model's deferred effort when the requested model fails", async () => {
  const h = effortHost();
  await h.receive({ type: "setEffort", level: "low" });
  h.finish();
  vi.spyOn(h.client, "setModel").mockRejectedValueOnce(new Error("model unavailable"));
  await h.sidebar.onMessage({ type: "setModel", provider: "codex", modelId: "another", effort: "high" }, "local");
  expect(h.client.setModel).toHaveBeenCalledOnce();
  expect(h.request).not.toHaveBeenCalled();
  expect(rememberedModelEffort(h.values[MODEL_EFFORT_PREFS_KEY], "codex", h.modelId)).toBe("low");
  await h.receive({ type: "send", text: "next" });
  expect(h.prompts).toEqual(["low"]);
  h.uninterrupted();
});

it("keeps a queued turn's effort when the next prompt wins a model switch", async () => {
  const h = effortHost();
  await h.sidebar.onMessage({ type: "queueSend", text: "next" }, "local");
  await h.receive({ type: "setEffort", level: "low" });
  h.finish();
  let release!: () => void;
  const applying = new Promise<void>(resolve => { release = resolve; });
  const request = h.request.getMockImplementation()!;
  h.request.mockImplementationOnce(async (method, params) => {
    await applying;
    return request(method, params);
  });
  const drain = h.sidebar.maybeFlushQueuedSends(h.session);
  await vi.waitFor(() => expect(h.request).toHaveBeenCalledOnce());
  const switching = vi.spyOn(h.sidebar, "switchModel");
  const change = h.sidebar.onMessage({ type: "setModel", provider: "codex", modelId: "another", effort: "high" }, "local");
  await vi.waitFor(() => expect(switching).toHaveBeenCalledOnce());
  release();
  await Promise.all([change, drain]);
  expect(h.client.currentModelId).toBe(h.modelId);
  expect(h.prompts).toEqual(["low"]);
  expect(h.session.nextEffort).toBeUndefined();
  expect(rememberedModelEffort(h.values[MODEL_EFFORT_PREFS_KEY], "codex", h.modelId)).toBe("low");
  h.uninterrupted();
});

it("does not overwrite a newer choice when a model switch aborts during a save", async () => {
  const h = effortHost();
  await h.receive({ type: "setEffort", level: "low" });
  h.finish();
  let release!: () => void;
  h.session.nextEffort!.saved = new Promise<void>(resolve => { release = resolve; });
  const switching = vi.spyOn(h.sidebar, "switchModel");
  const change = h.sidebar.onMessage({ type: "setModel", provider: "codex", modelId: "another", effort: "low" }, "local");
  await vi.waitFor(() => expect(switching).toHaveBeenCalledOnce());
  await h.receive({ type: "setEffort", level: "high",
    nextTurn: { provider: "codex", modelId: h.modelId, sessionId: h.sessionId } });
  release();
  await change;
  expect(h.request).not.toHaveBeenCalled();
  expect(rememberedModelEffort(h.values[MODEL_EFFORT_PREFS_KEY], "codex", h.modelId)).toBe("high");
  await h.receive({ type: "send", text: "next" });
  expect(h.prompts).toEqual(["high"]);
  expect(h.events).toEqual(["after:high", "prompt"]);
  h.uninterrupted();
});

it("keeps a late busy choice saved when the adapter refuses, without a restart", async () => {
  const h = effortHost();
  const nextTurn = { provider: "codex", sessionId: h.sessionId, modelId: h.modelId };
  h.finish();
  await h.receive({ type: "setEffort", level: "low", nextTurn });
  expect(h.request).not.toHaveBeenCalled();
  h.request.mockRejectedValueOnce(new Error("unsupported"));
  await h.receive({ type: "send", text: "next" });
  expect(h.request).toHaveBeenCalledTimes(1);
  expect(h.prompts).toEqual(["high"]);
  expect(h.remote).toContainEqual(expect.objectContaining({ type: "hostNotice", level: "warning" }));
  expect(h.values["grok.sessionMeta"]?.[h.sessionId]?.pendingCodexModel).toBeUndefined();
  expect(rememberedModelEffort(h.values[MODEL_EFFORT_PREFS_KEY], "codex", h.modelId)).toBe("low");
  h.uninterrupted();
});

it("ignores resets, unadvertised levels and a stale target during a prompt", async () => {
  const h = effortHost();
  for (const level of ["", "ultra", "medium"]) await h.receive({ type: "setEffort", level });
  await h.receive({ type: "setEffort", level: "low", nextTurn: { provider: "codex", sessionId: "other", modelId: h.modelId } });
  expect(h.values).toEqual({});
  expect(h.session.nextEffort).toBeUndefined();
  expect(h.events).toEqual([]);
  h.uninterrupted();
});

it("leaves an unresolved prompt alone, then automatically drains at the chosen effort", async () => {
  const h = effortHost(undefined, false);
  let release!: () => void;
  const running = new Promise<void>(resolve => { release = resolve; });
  vi.mocked(h.client.prompt).mockImplementationOnce(async () => {
    h.prompts.push(String(h.client.currentReasoningEffort));
    await running;
    return {} as any;
  });
  const first = h.receive({ type: "send", text: "first" });
  await vi.waitFor(() => expect(h.prompts).toEqual(["high"]));
  const token = h.session.turnToken;
  expect(token).toBeDefined();
  await h.sidebar.onMessage({ type: "queueSend", text: "second" }, "local");
  await h.receive({ type: "setEffort", level: "low" });
  expect(h.session.turnToken).toBe(token);
  expect(h.request).not.toHaveBeenCalled();
  expect(h.client.currentReasoningEffort).toBe("high");
  release();
  await first;
  await vi.waitFor(() => expect(h.prompts).toEqual(["high", "low"]));
  expect(h.events).toEqual(["after:low", "prompt"]);
  expect(h.session.queuedSends).toEqual([]);
  h.uninterrupted();
});

it("catches a busy tap delivered after automatic send preflight started", async () => {
  const h = effortHost();
  await h.sidebar.onMessage({ type: "queueSend", text: "next" }, "local");
  h.finish();
  let release!: () => void;
  const staging = new Promise<void>(resolve => { release = resolve; });
  h.sidebar.retainUploadedFilesForSession.mockReturnValueOnce(staging);
  const drain = h.sidebar.maybeFlushQueuedSends(h.session);
  await vi.waitFor(() => expect(h.sidebar.retainUploadedFilesForSession).toHaveBeenCalled());
  await h.receive({ type: "setEffort", level: "low",
    nextTurn: { sessionId: h.sessionId, provider: "codex", modelId: h.modelId } });
  expect(h.events).toEqual([]);
  release();
  await drain;
  expect(h.events).toEqual(["after:low", "prompt"]);
  expect(h.prompts).toEqual(["low"]);
  h.uninterrupted();
});

it("waits for a later idle choice that supersedes a queued turn's saved effort", async () => {
  const h = effortHost();
  await h.sidebar.onMessage({ type: "queueSend", text: "next" }, "local");
  await h.receive({ type: "setEffort", level: "high" });
  h.finish();
  let releaseStage!: () => void, releaseSetter!: () => void;
  h.sidebar.retainUploadedFilesForSession.mockReturnValueOnce(new Promise<void>(resolve => { releaseStage = resolve; }));
  const drain = h.sidebar.maybeFlushQueuedSends(h.session);
  await vi.waitFor(() => expect(h.sidebar.retainUploadedFilesForSession).toHaveBeenCalled());
  const applying = new Promise<void>(resolve => { releaseSetter = resolve; });
  h.request.mockImplementationOnce(async () => {
    await applying;
    return { _meta: { model: { Ok: true } } };
  });
  const idle = h.receive({ type: "setEffort", level: "low" });
  await vi.waitFor(() => expect(h.request).toHaveBeenCalledOnce());
  releaseStage();
  await new Promise(resolve => setImmediate(resolve));
  const beforeSetterFinished = h.prompts.slice();
  releaseSetter();
  await Promise.all([idle, drain]);
  expect(beforeSetterFinished).toEqual([]);
  expect(h.prompts).toEqual(["low"]);
  expect(h.request).toHaveBeenCalledOnce();
  h.uninterrupted();
});
