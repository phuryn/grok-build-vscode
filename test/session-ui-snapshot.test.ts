import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { INTERNAL_PROVIDERS } from "../src/acp-backend";
import { museCommandSnapshot, Session, sessionSteeringStateMessage, sessionUiSnapshot } from "../src/session";

const platformDescriptor = Object.getOwnPropertyDescriptor(process, "platform")!;
beforeEach(() => Object.defineProperty(process, "platform", { value: "linux" }));
afterEach(() => Object.defineProperty(process, "platform", platformDescriptor));

const OFFERED_MODES = {
  grok: ["agent", "plan", "yolo"],
  claude: ["agent", "auto", "plan", "yolo"],
  codex: ["agent", "askApproval", "plan", "yolo"],
  muse: ["yolo", "agent", "onRequest"],
  agy: ["agent", "yolo"],
  deepseek: ["agent", "yolo"],
  vibe: ["agent", "acceptEdits", "yolo"],
};

describe("sessionUiSnapshot", () => {
  it.each(INTERNAL_PROVIDERS)("rebuilds %s steering from the current connection only", (provider) => {
    const session = new Session();
    session.provider = provider;
    session.activeSessionId = "current";
    const supported = provider !== "deepseek" && provider !== "vibe";
    const ownsQueue = provider === "muse" || provider === "agy";
    const acceptsContent = supported && provider !== "agy";
    session.client = {
      ownsSteeringQueue: provider === "agy",
      supportsInterject: () => supported,
      honorsInterjectContent: () => acceptsContent,
    } as any;
    const identity = { type: "steeringState", sessionId: "current", provider };
    const live = { ...identity, supported, ownsQueue, acceptsContent };
    const disabled = { ...identity, supported: false, ownsQueue: false, acceptsContent: false };
    expect(sessionSteeringStateMessage(session)).toEqual(live);
    expect(sessionUiSnapshot(session, "agent").filter(m => m.type === "steeringState")).toEqual([live]);
    expect(museCommandSnapshot(session)).toEqual(ownsQueue
      ? [{ type: "commandsUpdate", commands: [], steeringOwner: provider }] : []);

    session.client!.supportsInterject = () => false;
    expect(sessionSteeringStateMessage(session)).toEqual(disabled);
    expect(museCommandSnapshot(session)).toEqual(ownsQueue ? [{ type: "commandsUpdate", commands: [] }] : []);
    session.client = undefined;
    expect(sessionUiSnapshot(session, "agent")).toContainEqual(disabled);
  });

  it("restores only the current Muse commands and steering capability after replay", () => {
    const session = new Session();
    session.provider = "muse";
    const commands = [{ name: "compact", _meta: { "afk/compact": true } }];
    session.client = { availableCommands: commands, supportsInterject: () => true } as any;
    expect(sessionUiSnapshot(session, "agent")).toContainEqual({
      type: "commandsUpdate", commands, steeringOwner: "muse",
    });
  });

  it("restores Antigravity's current commands, including the marked /compact, with steeringOwner when queue-owning", () => {
    const session = new Session();
    session.provider = "agy";
    const commands = [{ name: "compact", _meta: { "afk/compact": true } }, { name: "memory" }];
    session.client = { availableCommands: commands, supportsInterject: () => true, ownsSteeringQueue: true } as any;
    expect(sessionUiSnapshot(session, "agent")).toContainEqual({
      type: "commandsUpdate", commands, steeringOwner: "agy",
    });
  });

  it("sends no command list for agents whose list replays from the buffer", () => {
    const session = new Session();
    session.provider = "claude";
    session.client = { availableCommands: [{ name: "compact" }], supportsInterject: () => true } as any;
    expect(sessionUiSnapshot(session, "agent").some((m) => m.type === "commandsUpdate")).toBe(false);
  });

  it("omits sandbox-dependent modes on Windows even before the Muse process starts", () => {
    Object.defineProperty(process, "platform", { value: "win32" });
    const session = new Session();
    session.provider = "muse";
    expect(sessionUiSnapshot(session, "yolo")).toContainEqual({
      type: "modeChanged", modeId: "yolo", modes: ["yolo", "agent"],
    });
    session.museAutoReviewAvailable = true;
    expect(sessionUiSnapshot(session, "agent")).toContainEqual({
      type: "modeChanged", modeId: "agent", modes: ["yolo", "agent", "autoReview"], autoReviewUnsandboxed: true,
    });
  });
  it.each(INTERNAL_PROVIDERS)("advertises %s modes on every modeChanged", (provider) => {
    const session = new Session();
    session.provider = provider;
    session.museShellSandbox = true;
    expect(sessionUiSnapshot(session, "agent")).toContainEqual({
      type: "modeChanged",
      modeId: "agent",
      modes: OFFERED_MODES[provider],
      ...(provider === "deepseek" ? { deepseekHarness: "default", deepseekShellUnsandboxed: false, deepseekHarnessLocked: false } : {}),
    });
  });

  it.each([
    ["win32", "default", true],
    ["win32", "minimal", false],
    ["linux", "default", false],
    ["darwin", "default", false],
  ] as const)("restores DeepSeek's shell notice for %s / %s", (platform, harness, unsandboxed) => {
    Object.defineProperty(process, "platform", { value: platform });
    const session = new Session();
    session.provider = "deepseek";
    session.deepseekHarness = harness;
    session.hasHistory = true;
    expect(sessionUiSnapshot(session, "agent")).toContainEqual({
      type: "modeChanged", modeId: "agent", modes: harness === "minimal" ? [] : ["agent", "yolo"],
      deepseekHarness: harness, deepseekShellUnsandboxed: unsandboxed, deepseekHarnessLocked: true,
    });
  });

  it("restores the focused session's own chips and queued composer state", () => {
    const session = new Session();
    session.chips = [{
      id: "chip-b",
      path: "/repo-b/file.ts",
      relPath: "file.ts",
      hidden: false,
    }];
    session.queuedSends = [{ text: "queued for B", chips: [] }];

    expect(sessionUiSnapshot(session, "plan")).toEqual([
      { type: "startupStatus", provider: "grok", stage: null, elapsedMs: 0 },
      { type: "subscriptionUsage", windows: [] },
      { type: "steeringState", sessionId: "", provider: "grok", supported: false, ownsQueue: false, acceptsContent: false },
      { type: "modeChanged", modeId: "plan", modes: ["agent", "plan", "yolo"] },
      { type: "planModeAvailability", available: true, reason: undefined, recheckable: false },
      { type: "feedbackAvailability", available: false },
      { type: "chips", chips: session.chips },
      { type: "queuedSends", queueId: expect.any(String), items: ["queued for B"], queued: [{ text: "queued for B" }] },
    ]);
  });

  it("keeps an old CLI's Plan restriction attached to that session (not recheckable)", () => {
    const session = new Session();
    session.planModeAvailable = false;
    session.planModeVersionVerified = true;
    session.planModeUnavailableReason = "Plan mode requires a newer CLI.";

    expect(sessionUiSnapshot(session, "agent")).toContainEqual({
      type: "planModeAvailability",
      available: false,
      reason: "Plan mode requires a newer CLI.",
      recheckable: false,
    });
  });

  it("does not mark an available-but-unverified cache substitute as a disabled recheck row", () => {
    const session = new Session();
    session.planModeAvailable = true;
    session.planModeVersionVerified = false;

    expect(sessionUiSnapshot(session, "agent")).toContainEqual({
      type: "planModeAvailability",
      available: true,
      reason: undefined,
      recheckable: false,
    });
  });

  it("marks an unverified Plan probe recheckable so a focus replay keeps the row clickable", () => {
    const session = new Session();
    session.planModeAvailable = false;
    session.planModeVersionVerified = false;
    session.planModeUnavailableReason = "Could not verify the installed Grok CLI version.";

    expect(sessionUiSnapshot(session, "agent")).toContainEqual({
      type: "planModeAvailability",
      available: false,
      reason: "Could not verify the installed Grok CLI version.",
      recheckable: true,
    });
  });

  it("replays thumbs availability and the live-turn rating after a focus swap", () => {
    const session = new Session();
    session.feedbackAvailable = true;
    session.liveFeedbackEligible = true;
    session.turnRating = -1;
    expect(sessionUiSnapshot(session, "agent")).toContainEqual({
      type: "feedbackAvailability",
      available: true,
    });
    expect(sessionUiSnapshot(session, "agent")).toContainEqual({
      type: "turnFeedbackAck",
      rating: -1,
    });
  });

  it("does not restore thumbs for a session that has not completed a live turn", () => {
    const session = new Session();
    session.feedbackAvailable = true;
    session.turnRating = 1;
    expect(sessionUiSnapshot(session, "agent")).not.toContainEqual(
      expect.objectContaining({ type: "turnFeedbackAck" }),
    );
  });

  it("accepts locally staged preview URIs for a warm focus snapshot", () => {
    const session = new Session();
    const localChip = {
      id: "image:/staging/a.png:1:1",
      path: "/staging/a.png",
      relPath: "Image #1",
      hidden: false,
      imageIndex: 1,
      mimeType: "image/png",
      previewSrc: "vscode-webview://preview/a.png",
    };
    session.chips = [{ ...localChip, previewSrc: undefined }];

    expect(sessionUiSnapshot(session, "agent", [localChip])).toContainEqual({
      type: "chips",
      chips: [localChip],
    });
  });
});
