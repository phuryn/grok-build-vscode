import { describe, it, expect, vi } from "vitest";
import { hasNativeAutoMode, isModeId, modeToRemember, rememberedMode, withRememberedMode, rememberedEffort, rememberedModelEffort, sessionModes, startsInNativeAuto, startsInYolo, musePosture, museShellSandboxEnabled, usesClientAutoAccept, resolvedDefaultMode, museSandboxUnavailable, resolvedMuseDefaultMode, resolvedAgyDefaultMode, type ModeId } from "../src/mode-prefs";
import { GrokSidebar } from "../src/sidebar";
import { Session } from "../src/session";

describe("remembered mode preference (#25)", () => {
  const defaults = { shellSandbox: true, sandboxNetwork: "proxy-only" as const, trustWorkspaces: true };
  for (const cohort of ["new", "existing"] as const) {
    for (const provider of ["grok", "codex", "claude", "muse", "agy", "deepseek"]) {
      it.each([undefined, "", "agent", "yolo", "auto"])(`${cohort} ${provider} resolves remembered %s for new sessions and resumes`, remembered => {
        const mode = resolvedDefaultMode(provider, remembered, cohort);
        const expected = remembered || (provider === "claude" ? "auto"
          : cohort === "new" && ["grok", "muse", "agy"].includes(provider) ? "yolo" : "agent");
        expect(mode).toBe(expected);
        for (const resume of [false, true]) {
          expect(startsInYolo(mode, resume)).toBe(!resume && expected === "yolo");
          expect(startsInNativeAuto(provider, mode, resume)).toBe(!resume && provider === "claude" && expected === "auto");
          if (provider === "muse") {
            const saved = { ...defaults, mode: "onRequest" as const };
            expect(musePosture(mode, resume, saved, defaults).mode).toBe(resume ? "onRequest" : expected === "yolo" ? "yolo" : "agent");
          }
        }
      });
    }
  }

  for (const cohort of ["new", "existing"] as const) {
    const fallback = cohort === "new" ? "yolo" : "agent";
    for (const [platform, cloud] of [["win32", false], ["linux", true], ["darwin", false], ["linux", false]] as const) {
      const sandbox = museSandboxUnavailable(cloud, platform);
      it.each([true, false])(`resolves Muse defaults on ${platform} (cloud ${cloud}, ${cohort}, offered %s)`, offered => {
        const cases = [
          [undefined, sandbox && offered ? "autoReview" : fallback],
          ["agent", "agent"], ["yolo", "yolo"],
          ["onRequest", sandbox ? "agent" : "onRequest"],
          ["autoReview", offered ? "autoReview" : "agent"],
        ] as const;
        for (const [remembered, expected] of cases) {
          const mode = resolvedMuseDefaultMode(remembered, cohort, sandbox, offered);
          expect(mode).toBe(expected);
          const saved = { ...defaults, mode: "agent" as const };
          expect(musePosture(mode, true, saved, defaults, sandbox)).toEqual(saved);
        }
      });
    }
    it.each(["google with Auto", "google without Auto", "api-key"])(`resolves Antigravity defaults for %s (${cohort})`, signIn => {
      const auto = signIn === "google with Auto";
      const offered = ["agent", "acceptEdits", "plan", "yolo", ...(auto ? ["auto"] : [])];
      const cases: [ModeId | undefined, string][] = [
        [undefined, auto ? "auto" : "agent"], ["agent", "agent"], ["yolo", "yolo"],
        ["acceptEdits", "acceptEdits"], ["auto", auto ? "auto" : "agent"],
      ];
      for (const [remembered, expected] of cases) {
        expect(resolvedAgyDefaultMode(remembered, signIn !== "api-key", offered)).toBe(expected);
      }
    });
  }

  it("uses the offered Antigravity modes when the live list arrives", () => {
    expect(resolvedAgyDefaultMode(undefined, false, ["agent", "yolo"])).toBe("agent");
    expect(resolvedAgyDefaultMode(undefined, false, ["agent", "auto"])).toBe("auto");
    expect(resolvedAgyDefaultMode("yolo", true, ["agent", "auto", "yolo"])).toBe("yolo");
  });

  it("keeps one mode per agent and never keeps Plan", () => {
    let prefs = withRememberedMode(undefined, "agy", "auto");
    prefs = withRememberedMode(prefs, "grok", "agent");
    expect(prefs).toEqual({ agy: "auto", grok: "agent" });
    expect(rememberedMode(prefs, "agy")).toBe("auto");
    expect(rememberedMode(prefs, "claude")).toBeUndefined();
    expect(rememberedMode({ agy: "plan" }, "agy")).toBeUndefined();
    expect(rememberedMode({ agy: "bogus" as any }, "agy")).toBeUndefined();
    expect(rememberedMode({ codex: "askApproval", agy: "acceptEdits" }, "agy")).toBe("acceptEdits");
  });

  it.each(["win32", "linux", "darwin"] as const)("resolves Muse's host restriction on %s", platform => {
    expect(museSandboxUnavailable(false, platform)).toBe(platform === "win32" ? "windows" : undefined);
    expect(museSandboxUnavailable(true, platform)).toBe("cloud");
  });

  it.each(["new", "existing", "own"] as const)("approving a Grok plan restores the %s mode before the verdict", cohort => {
    const sidebar = Object.create(GrokSidebar.prototype) as any;
    // "own": Grok's own pick wins over a shared Agent another agent left.
    const own = cohort === "own" ? { grok: "yolo", claude: "agent" } : undefined;
    sidebar.state = { get: (key: string, fallback: unknown) => key === "grok.defaultModeByProvider" ? own : fallback };
    const session = new Session();
    session.planActive = true;
    session.pendingExitPlans.set(1, { planText: "Implement it" } as any);
    session.client = { respondExitPlan: vi.fn(() => {
      expect(session.planActive).toBe(false);
      expect(session.autoApprove).toBe(cohort !== "existing");
      return true;
    }) } as any;
    sidebar.defaultModeCohort = cohort === "own" ? "existing" : cohort;
    sidebar.host = { getConfiguration: () => ({ get: () => cohort === "own" ? "agent" : "" }) };
    sidebar.setPlanActive = (_session: Session, active: boolean) => { session.planActive = active; };
    for (const method of ["emit", "syncHumanWait", "persistPlanVerdict", "noteAnswered", "autoApprovePendingPermissions"]) sidebar[method] = vi.fn();
    sidebar.handleExitPlan(1, "approved", undefined, session);
    expect(session.client!.respondExitPlan).toHaveBeenCalledWith(1, "approved");
  });
  it.each([undefined, "cloud", "windows"] as const)("replaces saved and default Deny unmatched with Prompt unmatched (%s)", host => {
    expect(musePosture("denyUnmatched", false, undefined, defaults, host)).toEqual({ ...defaults, mode: "agent" });
    const saved = { ...defaults, mode: "denyUnmatched" as const, trustWorkspaces: true };
    expect(musePosture("yolo", true, saved, defaults, host)).toEqual({ ...saved, mode: "agent" });
    expect(saved.mode).toBe("denyUnmatched");
  });
  it.each(["agent", "yolo", "onRequest", "denyUnmatched"] as const)("uses the VM rather than the Muse sandbox for cloud %s", mode => {
    expect(museShellSandboxEnabled({ ...defaults, mode }, true)).toBe(false);
    expect(museShellSandboxEnabled({ ...defaults, mode })).toBe(mode !== "yolo");
  });

  it("uses Prompt unmatched for a remembered cloud On request default, preserving existing histories for explicit refusal", () => {
    expect(musePosture("onRequest", false, undefined, defaults, "cloud").mode).toBe("agent");
    expect(musePosture("onRequest", false, undefined, defaults).mode).toBe("onRequest");
    const saved = { ...defaults, mode: "onRequest" as const };
    expect(musePosture("agent", true, saved, defaults, "cloud")).toEqual(saved);
  });
  it.each(["cloud", "windows"] as const)("uses the remembered Auto-review default on %s", host => {
    const posture = musePosture("autoReview", false, undefined, defaults, host);
    expect(posture.mode).toBe("autoReview");
    expect(museShellSandboxEnabled(posture, true)).toBe(false);
    expect(musePosture("agent", true, posture, defaults, host)).toEqual(posture);
  });
  it("seeds new Muse sessions from the shared mode and Agent settings", () => {
    expect(musePosture("yolo", false, undefined, defaults)).toEqual({ ...defaults, mode: "yolo" });
    const configured = { ...defaults, shellSandbox: false, trustWorkspaces: false };
    expect(musePosture("agent", false, undefined, configured)).toEqual({ ...configured, mode: "agent" });
  });

  it.each([true, false])("refreshes trust on reopen (%s) and keeps the conversation's saved mode and sandbox", trustWorkspaces => {
    const saved = { shellSandbox: false, sandboxNetwork: "restricted" as const, mode: "agent" as const, trustWorkspaces: !trustWorkspaces };
    const settings = { ...defaults, trustWorkspaces };
    expect(musePosture("yolo", true, saved, settings)).toEqual({ ...saved, trustWorkspaces });
    expect(musePosture("yolo", true, undefined, settings)).toEqual({ ...settings, mode: "agent" });
  });

  it("leaves all Muse approvals to its native mode, including before replay", () => {
    expect(usesClientAutoAccept("muse")).toBe(false);
    for (const provider of ["grok", "codex", "claude"]) expect(usesClientAutoAccept(provider)).toBe(true);
  });
  it("remembers a switch to Agent, Auto or Auto accept, but never Plan", () => {
    expect(modeToRemember("agent")).toBe("agent");
    expect(modeToRemember("yolo")).toBe("yolo");
    expect(modeToRemember("auto")).toBe("auto");
    // Plan is a transient per-task choice — leave the remembered preference alone.
    expect(modeToRemember("plan")).toBeNull();
    expect(modeToRemember("onRequest")).toBeNull();
    expect(modeToRemember("denyUnmatched")).toBeNull();
    expect(modeToRemember("askApproval")).toBeNull(); // Codex remembers it in provider state.
  });

  it("starts a NEW session in Auto accept only when that's the remembered mode", () => {
    expect(startsInYolo("yolo", false)).toBe(true);
    expect(startsInYolo("agent", false)).toBe(false);
    expect(startsInYolo("", false)).toBe(false); // unset = Agent
    expect(startsInYolo(undefined, false)).toBe(false);
  });

  it("never pre-applies the remembered mode on a resume (those are verdict-driven)", () => {
    expect(startsInYolo("yolo", true)).toBe(false);
    expect(startsInYolo("agent", true)).toBe(false);
  });

  // Claude Code's `auto` is the one unambiguous native Auto (claude-agent-acp
  // 0.76.0: "Claude handles permission decisions"). Codex already starts in its
  // auto-review mode; Grok, Muse and Antigravity's ACP server have none.
  it("offers a native Auto only where the agent has one, and starts new sessions in it unless something else was chosen", () => {
    expect(["claude", "codex", "grok", "muse", "agy"].filter(hasNativeAutoMode)).toEqual(["claude"]);
    expect(isModeId("auto")).toBe(true);
    expect(startsInNativeAuto("claude", undefined, false)).toBe(true);
    expect(startsInNativeAuto("claude", "", false)).toBe(true);
    expect(startsInNativeAuto("claude", "auto", false)).toBe(true);
    // An explicit choice is kept, a resume keeps its own mode, and others have no Auto.
    expect(startsInNativeAuto("claude", "agent", false)).toBe(false);
    expect(startsInNativeAuto("claude", "yolo", false)).toBe(false);
    expect(startsInNativeAuto("claude", undefined, true)).toBe(false);
    for (const provider of ["codex", "grok", "muse", "agy"]) expect(startsInNativeAuto(provider, undefined, false)).toBe(false);
    expect(startsInYolo("auto", false)).toBe(false);
  });

  it("offers the native picker choices for each provider", () => {
    expect(sessionModes("grok")).toEqual(["agent", "plan", "yolo"]);
    expect(sessionModes("claude")).toEqual(["agent", "auto", "plan", "yolo"]);
    expect(sessionModes("codex")).toEqual(["agent", "askApproval", "plan", "yolo"]);
    expect(sessionModes("muse")).toEqual(["yolo", "agent", "onRequest"]);
    expect(sessionModes("muse", true)).toEqual(["yolo", "agent"]);
    for (const provider of ["grok", "codex", "claude"]) expect(sessionModes(provider, true)).toEqual(sessionModes(provider));
  });
});

describe("remembered effort by provider (#151)", () => {
  it("uses only the provider's own preference, with the legacy fallback for Grok", () => {
    const prefs = { claude: "low", codex: "medium" };
    expect(rememberedEffort(prefs, "claude", "high")).toBe("low");
    expect(rememberedEffort(prefs, "codex", "high")).toBe("medium");
    expect(rememberedEffort(prefs, "grok", "high")).toBe("high");
    expect(rememberedEffort(undefined, "claude", "high")).toBe("");
    expect(rememberedEffort(undefined, "codex", "high")).toBe("");
    expect(rememberedEffort(undefined, "grok", undefined)).toBe("");
  });

  it("keeps a cleared adapter preference at the provider default", () => {
    expect(rememberedEffort({ claude: "" }, "claude", "high")).toBe("");
  });

  // 4.17.10 took Ultra off every ladder, but a level picked before the upgrade
  // was still sent to Codex on every new chat while the chip said Default.
  it("never hands back an Ultra saved before it left the picker", () => {
    expect(rememberedEffort({ codex: "ultra" }, "codex", undefined)).toBe("");
    expect(rememberedEffort({ muse: "ultra" }, "muse", undefined)).toBe("");
    expect(rememberedEffort(undefined, "grok", "ultra")).toBe("");
    const byModel = { codex: { "gpt-6-astra": "ultra", "gpt-6.2-sol": "max" } };
    expect(rememberedModelEffort(byModel, "codex", "gpt-6-astra")).toBeUndefined();
    expect(rememberedModelEffort(byModel, "codex", "gpt-6.2-sol")).toBe("max");
  });
});

describe("effort picker persistence", () => {
  function picker(provider: "grok" | "claude" | "codex" | "muse") {
    const sidebar = Object.create(GrokSidebar.prototype) as any;
    const session = new Session();
    session.provider = provider;
    session.cwd = "/project";
    session.hasHistory = true;
    session.client = {
      currentReasoningEffort: "high",
      currentModelSupportsEffort: () => true,
      setReasoningEffort: vi.fn(async (level) => { session.client!.currentReasoningEffort = level; return true; }),
    } as any;
    const values: Record<string, unknown> = {};
    // VS Code's real semantics: `update` writes ONE scope, `get` returns the
    // EFFECTIVE value. This fake used to be `{ get: () => "high", update:
    // vi.fn() }` — a `get` that ignored every write — so a write landing in a
    // scope nothing reads back was invisible here by construction. That is how
    // #162 shipped; test/effort-scope.test.ts covers the scopes themselves.
    const scopes: { global: string; workspace?: string } = { global: "high" };
    const cfg = {
      get: (_key: string, fallback = "") =>
        scopes.workspace !== undefined ? scopes.workspace : (scopes.global || fallback),
      inspect: (key: string) => ({ key, globalValue: scopes.global, workspaceValue: scopes.workspace }),
      update: vi.fn(async (_key: string, value: string, target: string) => {
        if (target === "global") scopes.global = value;
        else scopes.workspace = value;
      }),
    };
    sidebar.focused = session;
    sidebar.host = { getConfiguration: () => cfg };
    sidebar.state = {
      get: (key: string, fallback: unknown) => values[key] ?? fallback,
      update: vi.fn(async (key: string, value: unknown) => { values[key] = value; }),
    };
    sidebar.workspaceRoot = () => "/project";
    sidebar.context = { extensionVersion: "test" };
    sidebar.emit = vi.fn();
    sidebar.startSession = vi.fn();
    sidebar.restartSession = vi.fn();
    sidebar.discardAdapterEmptySession = vi.fn();
    sidebar.discardRestartedEmptySession = vi.fn();
    sidebar.pickRestartMode = vi.fn(async () => "clear");
    return { sidebar, session, cfg, values };
  }

  it.each(["grok", "claude", "codex", "muse"] as const)("remembers a successful live %s change without changing another provider", async (provider) => {
    const { sidebar, session, cfg, values } = picker(provider);
    await sidebar.onMessage({ type: "setEffort", level: "low" }, "local");
    expect(session.client!.setReasoningEffort).toHaveBeenCalledWith("low");
    if (provider === "grok") {
      expect(cfg.update).toHaveBeenCalledWith("defaultEffort", "low", "global");
    } else {
      expect(cfg.update).not.toHaveBeenCalled();
      expect(values["grok.defaultEffortByProvider"]).toEqual({ [provider]: "low" });
    }
    expect(sidebar.restartSession).not.toHaveBeenCalled();
    // Nothing is emitted back. `emit` buffers into the session replay and fans
    // to every remote holder, and `initialState` is action-shaped there — a
    // phone reads it as "restore the remembered conversation" and reloads its
    // own transcript. The chip is optimistic and reconciles on the next real
    // `initialState`, which is what the effort dots did before it.
    expect(sidebar.emit).not.toHaveBeenCalled();
  });

  it("applies a Muse picker change live and reads back its own saved effort", async () => {
    const { sidebar, session, cfg, values } = picker("muse");
    values["grok.defaultEffortByProvider"] = { codex: "medium", claude: "low" };
    await sidebar.onMessage({ type: "setEffort", level: "max" }, "local");
    expect(session.client!.setReasoningEffort).toHaveBeenCalledWith("max");
    expect(values["grok.defaultEffortByProvider"]).toEqual({ codex: "medium", claude: "low", muse: "max" });
    expect(sidebar.defaultEffortForProvider("muse")).toBe("max");
    expect(cfg.update).not.toHaveBeenCalled();
    expect(sidebar.startSession).not.toHaveBeenCalled();
    expect(sidebar.restartSession).not.toHaveBeenCalled();
    expect(sidebar.pickRestartMode).not.toHaveBeenCalled();
  });

  it("remembers a Muse picker change before restarting an empty session", async () => {
    const { sidebar, session } = picker("muse");
    session.hasHistory = false;
    (session.client as any).currentModelSupportsEffort = () => false;
    sidebar.startSession.mockImplementation(async () => {
      expect(sidebar.defaultEffortForProvider("muse")).toBe("max");
    });
    await sidebar.onMessage({ type: "setEffort", level: "max" }, "local");
    expect(sidebar.startSession).toHaveBeenCalledWith(undefined, session);
    expect(session.client!.setReasoningEffort).not.toHaveBeenCalled();
  });

  // A restart starts in the default mode, so restarting an empty Codex chat
  // dropped a Plan picked before its first prompt to the remembered Auto accept.
  it("switches an empty chat's effort live when the agent can, keeping its mode", async () => {
    const { sidebar, session, values } = picker("codex");
    session.hasHistory = false;
    await sidebar.onMessage({ type: "setEffort", level: "low" }, "local");
    expect(session.client!.setReasoningEffort).toHaveBeenCalledWith("low");
    expect(values["grok.defaultEffortByProvider"]).toEqual({ codex: "low" });
    expect(sidebar.startSession).not.toHaveBeenCalled();
    expect(sidebar.restartSession).not.toHaveBeenCalled();
    expect(sidebar.discardAdapterEmptySession).not.toHaveBeenCalled();
  });

  it("restarts an empty chat when the live switch is refused", async () => {
    const { sidebar, session } = picker("codex");
    session.hasHistory = false;
    (session.client as any).setReasoningEffort = vi.fn(async () => false);
    await sidebar.onMessage({ type: "setEffort", level: "low" }, "local");
    expect(sidebar.startSession).toHaveBeenCalledWith(undefined, session);
    expect(sidebar.pickRestartMode).not.toHaveBeenCalled();
  });

  it.each([false, true])("remembers an adapter reset for the restart path (empty=%s)", async (empty) => {
    const { sidebar, session, cfg, values } = picker("claude");
    session.hasHistory = !empty;
    values["grok.defaultEffortByProvider"] = { claude: "low", codex: "medium" };
    await sidebar.onMessage({ type: "setEffort", level: "" }, "local");
    expect(values["grok.defaultEffortByProvider"]).toEqual({ claude: "", codex: "medium" });
    expect(cfg.update).not.toHaveBeenCalled();
    expect(empty ? sidebar.startSession : sidebar.restartSession).toHaveBeenCalled();
  });

  it("does not remember a rejected live change when restart is dismissed", async () => {
    const { sidebar, session, cfg } = picker("claude");
    vi.mocked(session.client!.setReasoningEffort).mockResolvedValue(false);
    sidebar.pickRestartMode.mockResolvedValue(undefined);
    await sidebar.onMessage({ type: "setEffort", level: "low" }, "local");
    expect(sidebar.state.update).not.toHaveBeenCalled();
    expect(cfg.update).not.toHaveBeenCalled();
    expect(sidebar.emit).not.toHaveBeenCalled();
  });

  it.each(["grok", "claude", "codex"] as const)("warns a remote %s effort change and sends it no session frame", async (provider) => {
    const { sidebar, session } = picker(provider);
    session.client!.currentModelSupportsEffort = () => false;
    sidebar.remoteClients = { active: () => session, cwd: () => "/project" };
    sidebar.captureRemoteRequester = () => ({ clientId: "phone", session });
    sidebar.reportRequester = vi.fn();
    await sidebar.onMessage({ type: "setEffort", level: "low" }, "remote", "phone");
    expect(sidebar.reportRequester).toHaveBeenCalled();
    expect(sidebar.restartSession).not.toHaveBeenCalled();
    // The refusal is a warning, not a frame. Anything sent through `emit` here
    // reaches the phone AND its replay buffer; `initialState` in particular
    // makes the phone re-resume, clearing and replaying its own transcript.
    expect(sidebar.emit).not.toHaveBeenCalled();
  });

  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("applies the model BEFORE the effort when one close of the picker changed both", async () => {
    const { sidebar, session, values } = picker("codex");
    const order: string[] = [];
    sidebar.switchModel = vi.fn(async (modelId: string) => {
      order.push("model");
      session.client!.currentModelId = modelId;
    });
    vi.mocked(session.client!.setReasoningEffort)
      .mockImplementation(async () => { order.push("effort"); return true; });

    await sidebar.onMessage(
      { type: "setModel", modelId: "gpt-6-astra", provider: "codex", effort: "high" },
      "local",
    );

    // A switch carries a live effort override through when the target offers
    // it, so the level has to be applied after the model, not before.
    expect(order).toEqual(["model", "effort"]);
    expect(values["grok.defaultEffortByProvider"]).toEqual({ codex: "high" });
  });

  it("changes nothing about effort when setModel carries no level", async () => {
    const { sidebar, session } = picker("codex");
    sidebar.switchModel = vi.fn(async () => {});
    await sidebar.onMessage({ type: "setModel", modelId: "gpt-6-astra", provider: "codex" }, "local");
    expect(session.client!.setReasoningEffort).not.toHaveBeenCalled();
  });

  it("drops a picker close from a different conversation before applying any preferences", async () => {
    const { sidebar, session } = picker("codex");
    session.activeSessionId = "current";
    sidebar.switchModel = vi.fn();
    sidebar.setMode = vi.fn();
    await sidebar.onMessage({ type: "setModel", modelId: "new", provider: "codex", effort: "low", sessionId: "departed" }, "local");
    await sidebar.onMessage({ type: "setEffort", level: "low", sessionId: "departed" }, "local");
    await sidebar.onMessage({ type: "setMode", modeId: "yolo", sessionId: "departed" }, "local");
    expect(sidebar.switchModel).not.toHaveBeenCalled();
    expect(sidebar.setMode).not.toHaveBeenCalled();
    expect(session.client!.setReasoningEffort).not.toHaveBeenCalled();
    expect(sidebar.state.update).not.toHaveBeenCalled();
  });

  it("holds a send until the picker's commit has landed", async () => {
    const { sidebar } = picker("codex");
    let land!: () => void;
    sidebar.switchModel = vi.fn(() => new Promise<void>((resolve) => { land = resolve; }));
    const reached: string[] = [];
    // The first thing handleSend does after settling the picker.
    sidebar.waitForSessionStart = vi.fn(async () => { reached.push("send"); throw new Error("far enough"); });

    void sidebar.onMessage({ type: "setModel", modelId: "gpt-6-astra", provider: "codex" }, "local");
    await tick();
    const send = sidebar.handleSend("hello").catch(() => {});
    await tick();
    expect(reached).toEqual([]); // "This must happen before the message is sent."

    land();
    await send;
    expect(reached).toEqual(["send"]);
  });

  it("leaves a summarized restart alone instead of finishing it off as an empty session", async () => {
    const { sidebar, session, cfg } = picker("grok");
    session.activeSessionId = "before";
    // What Summarize & Restart leaves behind: a session that HOLDS the summary,
    // and whose `hasHistory` the restart's own startSession has just cleared.
    sidebar.switchModel = vi.fn(async () => {
      session.activeSessionId = "holds-the-summary";
      session.hasHistory = false;
    });

    await sidebar.onMessage(
      { type: "setModel", modelId: "grok-composer-2.5", effort: "low" },
      "local",
    );

    // Read as empty, that session was restarted again and deleted on disk --
    // the person asked to keep the thread and got a blank one.
    expect(sidebar.startSession).not.toHaveBeenCalled();
    expect(sidebar.discardRestartedEmptySession).not.toHaveBeenCalled();
    expect(session.client!.setReasoningEffort).not.toHaveBeenCalled();
    expect(session.activeSessionId).toBe("holds-the-summary");
    // The restart still spawned at the level the picker was showing, because
    // it is remembered BEFORE the switch rather than applied after it.
    expect(cfg.update).toHaveBeenCalledWith("defaultEffort", "low", "global");
  });

  it("does not let a restart prompt nobody answers swallow the send behind it", async () => {
    const { sidebar, session } = picker("claude");
    vi.mocked(session.client!.setReasoningEffort).mockResolvedValue(false);
    delete sidebar.pickRestartMode; // the real one, which releases the wait
    sidebar.host.showInformationMessage = vi.fn(() => new Promise(() => {}));
    const reached: string[] = [];
    sidebar.waitForSessionStart = vi.fn(async () => { reached.push("send"); throw new Error("far enough"); });

    void sidebar.onMessage({ type: "setEffort", level: "low" }, "local");
    await tick();
    expect(sidebar.host.showInformationMessage).toHaveBeenCalled();

    await sidebar.handleSend("hello").catch(() => {});
    expect(reached).toEqual(["send"]);
  });

  it("ignores a change fired mid-session-start, and a dismissed reset persists nothing", async () => {
    const { sidebar, session, cfg } = picker("grok");
    session.priming = true;
    await sidebar.onMessage({ type: "setEffort", level: "low" }, "local");
    expect(session.client!.setReasoningEffort).not.toHaveBeenCalled();
    session.priming = false;
    sidebar.pickRestartMode.mockResolvedValue(undefined);
    await sidebar.onMessage({ type: "setEffort", level: "" }, "local");
    expect(sidebar.restartSession).not.toHaveBeenCalled();
    expect(cfg.update).not.toHaveBeenCalled();
    expect(sidebar.emit).not.toHaveBeenCalled();
  });
});
