import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { permissionOptions } from "../adapters/muse/approvals.mts";
import { GrokSidebar } from "../src/sidebar";
import { createPendingPermission, Session, sessionUiSnapshot } from "../src/session";
import { musePosture, museShellSandboxEnabled, sessionModes } from "../src/mode-prefs";
import { MuseBackend } from "../src/muse-backend";
import { parseWebviewMsg } from "../src/desktop/webview-msg-validate";
import { parseRelayFrame } from "../src/remote-frames";
import { sanitizeSessionStartProps } from "../src/telemetry";
import {
  INBOUND_DISPOSITION,
  OUTBOUND_DISPOSITION,
  OUTBOUND_PROJECT_AUTH,
  transformHostMsgForRemote,
} from "../src/remote-policy";

const platformDescriptor = Object.getOwnPropertyDescriptor(process, "platform")!;
beforeEach(() => Object.defineProperty(process, "platform", { value: "linux" }));
afterEach(() => {
  vi.unstubAllEnvs();
  Object.defineProperty(process, "platform", platformDescriptor);
});

const once = { choiceId: "minted_once", label: "Allow", scope: "once", decision: "approved" };
const sessionChoice = { choiceId: "minted_session", label: "Allow this session", scope: "session", decision: "approvedForSession" };
const persistent = { choiceId: "minted_save", label: "Save rule", scope: "localPersistent", decision: "approvedPolicyAmendment" };
const deny = { choiceId: "minted_deny", label: "Deny", scope: "once", decision: "denied" };

function museOptions(...choices: Array<typeof once>) {
  return permissionOptions(choices);
}

function harness(remembered = "") {
  const session = new Session();
  session.provider = "muse";
  session.cwd = "/repo";
  session.priming = false;
  session.planModeAvailable = false;
  session.planModeVersionVerified = true;
  session.museShellSandbox = true;
  const answered: Array<{ id: number | string; optionId: string }> = [];
  const setMode = vi.fn(async (mode: string) => { session.client!.currentModeId = mode; });
  session.client = {
    sessionId: "s1",
    planActive: false,
    usesClientPlanGate: false,
    setMode,
    dispose: vi.fn(async () => {}),
    setHumanWaitActive: vi.fn(),
    respondPermission: (id: number | string, optionId: string) => {
      answered.push({ id, optionId });
      return true;
    },
  } as any;
  const sidebar = Object.create(GrokSidebar.prototype) as any;
  sidebar.focused = session;
  sidebar.pool = new Set([session]);
  sidebar.pendingConfirms = new Map();
  sidebar.sendRemoteSession = vi.fn();
  sidebar.stopVoiceInput = vi.fn();
  sidebar.setStatus = vi.fn();
  sidebar.touch = vi.fn();
  sidebar.refreshKeepAwake = vi.fn();
  sidebar.openDiffsByRequest = { take: () => undefined };
  const stored: Record<string, unknown> = {};
  sidebar.state = {
    get: (key: string, fallback: unknown) => Object.prototype.hasOwnProperty.call(stored, key) ? stored[key] : fallback,
    update: vi.fn(async (key: string, value: unknown) => { stored[key] = value; }),
  };
  sidebar.confirmRepoForcedAutoApprove = vi.fn(async () => true);
  sidebar.configForcesAutoApprove = vi.fn(() => false);
  sidebar.postProviderState = vi.fn();
  sidebar.connectedProviders = () => ["grok", "muse"];
  sidebar.usableProviders = () => ["grok", "muse"];
  sidebar.locateProvider = () => undefined;
  sidebar.workspaceRoot = () => "/repo";
  const configUpdate = vi.fn(async () => {});
  sidebar.host = {
    canSwitchWorkspaceFolder: false,
    appendLine: vi.fn(),
    showErrorMessage: vi.fn(),
    showWarningMessage: vi.fn(),
    showInformationMessage: vi.fn(),
    getConfiguration: () => ({
      get: (key: string, fallback: unknown) => key === "defaultMode" ? remembered : fallback,
      inspect: () => undefined,
      update: configUpdate,
    }),
  };
  const modeMessages = () => sidebar.sendRemoteSession.mock.calls
    .map((call: any[]) => call[1])
    .filter((message: any) => message?.type === "modeChanged");
  return { session, sidebar, answered, setMode, configUpdate, modeMessages };
}

describe("Muse mode switch", () => {
  it("refuses Windows On request with a Windows reason and preserves remembered choices", async () => {
    const { sidebar, session, setMode, configUpdate } = harness();
    session.museSandboxUnavailable = "windows";
    session.museShellSandbox = false;
    await sidebar.setMode("onRequest", session);
    expect(setMode).not.toHaveBeenCalled();
    expect(configUpdate).not.toHaveBeenCalled();
    expect(sidebar.state.update).not.toHaveBeenCalled();
    expect(sidebar.host.showWarningMessage).toHaveBeenCalledWith(expect.stringContaining("unavailable on Windows"));
    expect(sessionUiSnapshot(session, "agent").find(message => message.type === "modeChanged"))
      .toEqual({ type: "modeChanged", modeId: "agent", modes: ["yolo", "agent"] });
  });
  it("ignores a stale Deny unmatched pick without changing the conversation or default", async () => {
    const { sidebar, session, setMode, configUpdate } = harness();
    session.client!.currentModeId = "agent";
    await sidebar.setMode("denyUnmatched", session);
    expect(setMode).not.toHaveBeenCalled();
    expect(sidebar.displayMode(session)).toBe("agent");
    expect(sidebar.state.update).not.toHaveBeenCalled();
    expect(configUpdate).not.toHaveBeenCalled();
  });
  it("refuses a direct cloud On request pick without recording it or contacting Muse", async () => {
    const { sidebar, session, setMode, configUpdate } = harness();
    session.museSandboxUnavailable = "cloud";
    session.museShellSandbox = false;
    await sidebar.setMode("onRequest", session);
    expect(setMode).not.toHaveBeenCalled();
    expect(configUpdate).not.toHaveBeenCalled();
    expect(sidebar.state.update).not.toHaveBeenCalled();
    expect(sidebar.host.showWarningMessage).toHaveBeenCalledWith(expect.stringContaining("unavailable on cloud machines"));
  });
  it.each(["onRequest"])("remembers %s only for Muse, and shows its effective badge", async mode => {
    const { sidebar, session, configUpdate, setMode, modeMessages } = harness();
    await sidebar.setMode(mode, session);
    expect(setMode).toHaveBeenCalledWith(mode);
    expect(sidebar.displayMode(session)).toBe(mode);
    expect(sidebar.state.get("grok.defaultMuseMode")).toBe(mode);
    expect(configUpdate).not.toHaveBeenCalled();
    expect(modeMessages().at(-1)).toMatchObject({ modeId: mode, modes: sessionModes("muse") });
    expect(session.autoApprove).toBe(false);
  });

  it.each(["agent", "yolo", "denyUnmatched"])("blocks On request in an unsandboxed process currently in %s", async current => {
    const { sidebar, session, setMode, configUpdate } = harness();
    session.museShellSandbox = false;
    session.client!.currentModeId = current;
    await sidebar.setMode("onRequest", session);
    expect(setMode).not.toHaveBeenCalled();
    expect(configUpdate).not.toHaveBeenCalled();
    expect(sidebar.state.update).not.toHaveBeenCalled();
    expect(sidebar.displayMode(session)).toBe(current);
    expect(sidebar.host.showWarningMessage).toHaveBeenCalledWith(expect.stringContaining("requires the shell sandbox"));
  });

  it.each(["grok", "codex", "claude"])("never sends Muse-only ids to %s", async provider => {
    const { sidebar, session, setMode, configUpdate } = harness();
    session.provider = provider as any;
    for (const mode of ["onRequest", "denyUnmatched"]) await sidebar.setMode(mode, session);
    expect(setMode).not.toHaveBeenCalled();
    expect(configUpdate).not.toHaveBeenCalled();
  });

  it.each(["agent", "yolo", "onRequest", "denyUnmatched"])("does not record refused %s", async mode => {
    const { sidebar, session, setMode, configUpdate } = harness();
    session.client!.currentModeId = "denyUnmatched";
    session.musePosture = { mode: "denyUnmatched", shellSandbox: true, sandboxNetwork: "proxy-only", trustWorkspaces: false };
    setMode.mockRejectedValueOnce(new Error("refused"));
    await sidebar.setMode(mode, session);
    expect(sidebar.displayMode(session)).toBe("denyUnmatched");
    expect(session.musePosture.mode).toBe("denyUnmatched");
    expect(configUpdate).not.toHaveBeenCalled();
    expect(sidebar.state.update).not.toHaveBeenCalled();
  });

  it("writes Muse Settings to host config without modifying a live conversation", async () => {
    const { sidebar, session, configUpdate, setMode } = harness();
    for (const [key, value] of [["museShellSandbox", false], ["museSandboxNetwork", "restricted"], ["museTrustWorkspaces", true]]) {
      await sidebar.onSettingsPanelMessage({ type: "setMuseSetting", key, value });
      expect(configUpdate).toHaveBeenLastCalledWith(key, value, "global");
    }
    expect(session.autoApprove).toBe(false);
    expect(setMode).not.toHaveBeenCalled();
  });
  it("switches Agent and Auto accept natively without restarting", async () => {
    const { session, sidebar, setMode, configUpdate, modeMessages } = harness();

    await sidebar.setMode("yolo", session);
    expect(session.autoApprove).toBe(true);
    expect(sidebar.displayMode(session)).toBe("yolo");
    expect(setMode).toHaveBeenLastCalledWith("yolo");
    expect(session.client!.dispose).not.toHaveBeenCalled();
    expect(sidebar.host.showErrorMessage).not.toHaveBeenCalled();
    expect(configUpdate).toHaveBeenCalledWith("defaultMode", "yolo", "global");
    expect(modeMessages()).toEqual([
      { type: "modeChanged", modeId: "yolo", modes: sessionModes("muse") },
    ]);

    await sidebar.setMode("agent", session);
    expect(session.autoApprove).toBe(false);
    expect(sidebar.displayMode(session)).toBe("agent");
    expect(setMode).toHaveBeenLastCalledWith("agent");
    expect(sidebar.host.showErrorMessage).not.toHaveBeenCalled();
    expect(modeMessages().at(-1)).toEqual({
      type: "modeChanged", modeId: "agent", modes: sessionModes("muse"),
    });
  });

  it("refuses Plan and leaves the mode unchanged", async () => {
    const { session, sidebar, setMode, configUpdate, modeMessages } = harness();
    session.autoApprove = true;
    session.client!.currentModeId = "yolo";

    await sidebar.setMode("plan", session);

    expect(session.autoApprove).toBe(true);
    expect(session.planActive).toBe(false);
    expect(sidebar.displayMode(session)).toBe("yolo");
    expect(setMode).not.toHaveBeenCalled();
    expect(configUpdate).not.toHaveBeenCalled();
    expect(modeMessages()).toEqual([]);
    expect(sidebar.host.showErrorMessage).not.toHaveBeenCalled();
    expect(sidebar.host.showWarningMessage).toHaveBeenCalledWith("Muse Code does not offer Plan mode.");
  });

  it("keeps rejected native switches from enabling approval fallback", async () => {
    const { session, sidebar, answered } = harness();
    vi.mocked(session.client!.setMode).mockRejectedValue(new Error("unsupported"));
    await sidebar.setMode("yolo", session);
    expect(session.autoApprove).toBe(false);
    const widestFirst = museOptions(persistent, sessionChoice, once, deny);
    const noOnce = museOptions(persistent, sessionChoice, deny);
    session.pendingPermissions.set(4, createPendingPermission({
      title: "bash",
      toolKind: "execute",
      options: widestFirst,
    }));
    session.pendingPermissions.set(5, createPendingPermission({
      title: "bash",
      toolKind: "execute",
      options: noOnce,
    }));

    sidebar.handlePermissionRequest(session, session.client, {
      id: 6,
      sessionId: "s1",
      toolCall: { toolCallId: "live", kind: "execute", title: "echo hi" },
      options: widestFirst,
    }, "/repo");
    sidebar.handlePermissionRequest(session, session.client, {
      id: 7,
      sessionId: "s1",
      toolCall: { toolCallId: "live-wide", kind: "execute", title: "echo hi" },
      options: noOnce,
    }, "/repo");

    const forbidden = new Set([persistent.choiceId, sessionChoice.choiceId]);
    expect(answered).toEqual([]);
    expect(answered.every((answer) => !forbidden.has(answer.optionId))).toBe(true);
    expect(session.pendingPermissions.has(5)).toBe(true);
    expect(session.pendingPermissions.has(7)).toBe(true);
    expect(answered).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 5 }),
      expect.objectContaining({ id: 7 }),
    ]));
  });

  it("leaves approvals raised in native full access to Muse, including pending cards", async () => {
    const { session, sidebar, answered } = harness();
    session.pendingPermissions.set(4, createPendingPermission({ title: "bash", toolKind: "execute", options: museOptions(once, deny) }));
    await sidebar.setMode("yolo", session);
    sidebar.handlePermissionRequest(session, session.client, {
      id: 6, sessionId: "s1", toolCall: { toolCallId: "live", kind: "execute", title: "echo hi" }, options: museOptions(once, deny),
    }, "/repo");
    expect(answered).toEqual([]);
    expect(session.pendingPermissions.size).toBe(2);
  });

  it("never falls back to host approvals before Muse reports its effective mode", () => {
    const { session, sidebar, answered } = harness();
    session.autoApprove = true;
    session.pendingPermissions.set(4, createPendingPermission({ title: "bash", toolKind: "execute", options: museOptions(once, deny) }));
    sidebar.autoApprovePendingPermissions(session);
    sidebar.handlePermissionRequest(session, session.client, {
      id: 6, sessionId: "s1", toolCall: { toolCallId: "live", kind: "execute", title: "echo hi" }, options: museOptions(once, deny),
    }, "/repo");
    expect(answered).toEqual([]);
    expect(session.pendingPermissions.size).toBe(2);
  });

  it("keeps native Auto accept visible when Muse refuses Agent", async () => {
    const { session, sidebar, setMode } = harness();
    await sidebar.setMode("yolo", session);
    setMode.mockRejectedValueOnce(new Error("refused"));
    await sidebar.setMode("agent", session);
    expect(session.autoApprove).toBe(true);
    expect(sidebar.host.showErrorMessage).toHaveBeenCalled();
  });

  it("still prefers allow_always for Grok", () => {
    const { session, sidebar, answered } = harness();
    session.provider = "grok";
    session.autoApprove = true;
    sidebar.handlePermissionRequest(session, session.client, {
      id: 1,
      sessionId: "s1",
      toolCall: { toolCallId: "edit", kind: "edit", title: "Edit" },
      options: [
        { optionId: "once", kind: "allow_once", name: "Once" },
        { optionId: "always", kind: "allow_always", name: "Always" },
      ],
    }, "/repo");
    expect(answered).toEqual([{ id: 1, optionId: "always" }]);
  });
});

describe("Muse Auto-review selection and preferences", () => {
  it.each([undefined, "cloud"] as const)("keeps the mode on the wire and in the Muse default and saved posture (%s)", async sandboxUnavailable => {
    const { sidebar, session, setMode } = harness("yolo");
    session.museSandboxUnavailable = sandboxUnavailable;
    session.museShellSandbox = !sandboxUnavailable;
    sidebar.museCliPath = sidebar.museAutoReviewCli = "/muse";
    session.museAutoReviewAvailable = true;
    const started = { currentModeId: "autoReview", sessionId: "replacement" };
    sidebar.startSession = vi.fn(async () => { session.client = started as any; return started; });
    await sidebar.setMode("autoReview", session, undefined, { sessionId: "s1" });
    expect(sidebar.startSession).toHaveBeenCalledWith(undefined, session, "replace", undefined, expect.objectContaining({ museMode: "autoReview" }));
    expect(setMode).not.toHaveBeenCalled();
    expect(sidebar.state.get("grok.defaultMuseMode")).toBe("autoReview");
    expect(sidebar.state.get("grok.defaultModeByProvider")).toEqual({ muse: "autoReview" });
    expect(sidebar.newSessionMode("muse")).toBe("autoReview");
    const posture = musePosture(sidebar.newSessionMode("muse"), false, undefined,
      { shellSandbox: false, sandboxNetwork: "enabled", trustWorkspaces: false }, sandboxUnavailable);
    expect(musePosture("yolo", true, JSON.parse(JSON.stringify(posture)), posture)).toEqual(posture);
    expect(musePosture("yolo", true, { ...posture, mode: "onRequest", autoReview: true }, posture).mode).toBe("autoReview");
    expect(museShellSandboxEnabled(posture, !!sandboxUnavailable)).toBe(!sandboxUnavailable);
    expect(new MuseBackend().setMode("s1", "autoReview")).toEqual({ method: "session/set_mode", params: { sessionId: "s1", modeId: "autoReview" } });
    expect(sessionUiSnapshot(session, "autoReview").find(message => message.type === "modeChanged"))
      .toMatchObject({ modeId: "autoReview", modes: ["autoReview"], disabledModes: { autoReview: "Start a new chat to change approval mode." } });
    await sidebar.setMode("yolo", session);
    expect(sidebar.host.showWarningMessage).toHaveBeenCalledWith("Start a new chat to change approval mode.");
    expect(sidebar.state.get("grok.defaultMuseMode")).toBe("autoReview");
  });
  it("requires a live advertised capability, the matching chat, and a blank conversation", async () => {
    const { sidebar, session } = harness();
    sidebar.startSession = vi.fn();
    await sidebar.setMode("autoReview", session, undefined, { sessionId: "s1" });
    session.museAutoReviewAvailable = true;
    await sidebar.setMode("autoReview", session, undefined, { sessionId: "other" });
    session.userMessageCount = 1;
    await sidebar.setMode("autoReview", session, undefined, { sessionId: "s1" });
    expect(sidebar.startSession).not.toHaveBeenCalled();
    const msg = { type: "setMode", modeId: "autoReview", sessionId: "s1" };
    expect(parseWebviewMsg(msg)).toEqual(msg);
    expect(parseRelayFrame(JSON.stringify({ t: "msg", clientId: "phone", msg }))).toMatchObject({ msg });
    expect(parseRelayFrame(JSON.stringify({ t: "msg", clientId: "phone", msg: { type: "setMode", modeId: "autoReview" } }))).toBeNull();
    expect(INBOUND_DISPOSITION.setMode).toBe("propose");
    expect(INBOUND_DISPOSITION.setDefaultMuseMode).toBe("full");
  });
  it("uses the reviewer capability on cloud and Windows in provider Settings", async () => {
    const { sidebar, session } = harness();
    sidebar.museCliPath = "/muse";
    vi.stubEnv("GROK_CLOUD_ENVIRONMENT", "1");
    expect(sidebar.museApprovalSettings()).toEqual({ mode: "agent", modes: ["yolo", "agent"] });
    sidebar.museAutoReviewCli = "/muse";
    await sidebar.setDefaultMuseMode("autoReview");
    expect(sidebar.museApprovalSettings()).toEqual({ mode: "autoReview", modes: ["yolo", "agent", "autoReview"],
      autoReviewUnsandboxed: true });

    vi.stubEnv("GROK_CLOUD_ENVIRONMENT", "0");
    Object.defineProperty(process, "platform", { value: "win32" });
    session.museSandboxUnavailable = "windows";
    session.museAutoReviewAvailable = true;
    expect(sidebar.museApprovalSettings()).toEqual({ mode: "autoReview", modes: ["yolo", "agent", "autoReview"],
      autoReviewUnsandboxed: true });
    sidebar.startSession = vi.fn(async () => undefined);
    await sidebar.setMode("autoReview", session, undefined, { sessionId: session.client!.sessionId! });
    expect(sidebar.startSession).toHaveBeenCalledWith(undefined, session, "replace", undefined,
      expect.objectContaining({ museMode: "autoReview" }));
    expect(sidebar.host.showWarningMessage).not.toHaveBeenCalled();
  });
});

describe("remembered Auto accept on session start", () => {
  it.each([
    ["muse", "yolo", undefined, true, "yolo"],
    ["muse", "yolo", "resume-1", false, "agent"],
    ["muse", "", undefined, false, "agent"],
    ["grok", "yolo", undefined, true, "yolo"],
    ["grok", "yolo", "resume-1", false, "agent"],
  ] as const)("%s remembered %j resume %s starts autoApprove=%s (%s)", async (provider, remembered, resumeId, autoApprove, modeId) => {
    const { session, sidebar, modeMessages } = harness(remembered);
    session.provider = provider;

    await sidebar.startSession(resumeId, session);

    expect(session.autoApprove).toBe(autoApprove);
    expect(modeMessages()[0]).toMatchObject({
      type: "modeChanged",
      modeId,
      modes: sessionModes(provider),
    });
  });
});

describe("modeChanged.modes on the relay", () => {
  it("offers cloud Auto-review only with the host capability and describes its launch", () => {
    const { session } = harness();
    session.museSandboxUnavailable = "cloud";
    session.museShellSandbox = false;
    const message = sessionUiSnapshot(session, "agent").find(msg => msg.type === "modeChanged");
    expect(message).toEqual({ type: "modeChanged", modeId: "agent", modes: ["yolo", "agent"] });
    session.museAutoReviewAvailable = true;
    const advertised = sessionUiSnapshot(session, "agent").find(msg => msg.type === "modeChanged");
    expect(advertised).toEqual({ type: "modeChanged", modeId: "agent", modes: ["yolo", "agent", "autoReview"],
      autoReviewUnsandboxed: true });
    expect(transformHostMsgForRemote(advertised!, {} as never)).toEqual(advertised);
  });
  it.each([false, true])("reconnect snapshots carry the running sandbox availability (%s)", sandbox => {
    const { session } = harness();
    session.museShellSandbox = sandbox;
    const message = sessionUiSnapshot(session, "denyUnmatched").find(msg => msg.type === "modeChanged");
    expect(message).toMatchObject({ modeId: "denyUnmatched", modes: sessionModes("muse") });
    if (sandbox) expect(message).not.toHaveProperty("disabledModes");
    else expect(message).toHaveProperty("disabledModes.onRequest", expect.stringContaining("requires the shell sandbox"));
  });
  it.each(["agent", "yolo", "onRequest", "denyUnmatched"])("accepts %s on desktop and remote and preserves it in telemetry", modeId => {
    const msg = { type: "setMode", modeId };
    expect(parseWebviewMsg(msg)).toEqual(msg);
    expect(parseRelayFrame(JSON.stringify({ t: "msg", clientId: "phone", msg }))).toMatchObject({ msg });
    expect(sanitizeSessionStartProps({ mode: modeId }).mode).toBe(modeId);
  });

  it.each([undefined, null, "allowAll", "future", 4, {}])("drops unrecognized incoming mode %j", modeId => {
    const msg = { type: "setMode", modeId };
    expect(parseWebviewMsg(msg)).toBeNull();
    expect(parseRelayFrame(JSON.stringify({ t: "msg", clientId: "phone", msg }))).toBeNull();
  });

  it("needs no remote-policy change: setMode stays propose and the frame is mirrored whole", () => {
    expect(INBOUND_DISPOSITION.setMode).toBe("propose");
    expect(OUTBOUND_DISPOSITION.modeChanged).toBe("mirror");
    expect(OUTBOUND_PROJECT_AUTH.modeChanged).toBe("scope");
    const message = { type: "modeChanged" as const, modeId: "onRequest", modes: sessionModes("muse"), disabledModes: { onRequest: "Sandbox required" } };
    expect(transformHostMsgForRemote(message, {} as never)).toEqual(message);
  });
});
