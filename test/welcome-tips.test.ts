/**
 * Empty-state advice — the two pure halves.
 *
 *  - `src/welcome-tips.ts`: the host's bounded store of retired ids. Knows
 *    nothing about which tips exist, on purpose.
 *  - `media/webview-helpers.js`: the catalogue and the eligibility rule, which
 *    is where every fact a tip reads actually lives.
 *
 * The seam between them is that an unknown id is harmless in both directions —
 * the host stores anything id-shaped, the client skips anything it does not
 * recognise — so the two never need a version check.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  WELCOME_TIPS_DISMISS_LIMIT,
  WELCOME_TIPS_KEY,
  WELCOME_TIPS_SHOWN_KEY,
  isWelcomeTipId,
  localDayKey,
  parseDismissedTips,
  parseShownTips,
  shownOn,
  withDismissedTip,
  withShownTip,
} from "../src/welcome-tips";
import {
  E2E_NOTICE_ID,
  WELCOME_TIPS,
  e2eNoticeCopy,
  isBeforeE2eNoticeExpiry,
  shouldShowE2eNotice,
  splitWelcomeTipCopy,
  welcomeTipById,
  welcomeTipCopy,
  welcomeTipTarget,
  welcomeTipsFor,
} from "../media/webview-helpers.js";

it("offers the alerts tip only on a linked screen that can turn it on", () => {
  const offered = (isRemote: boolean, canEnableAlerts: boolean) =>
    welcomeTipsFor({ isRemote, canEnableAlerts }).some((tip: { id: string }) => tip.id === "screenAlerts");
  expect(offered(false, true)).toBe(false);
  expect(offered(true, false)).toBe(false);
  expect(offered(true, true)).toBe(true);
  expect(welcomeTipById("screenAlerts")?.target).toBe("settings:notifications");
});

/** A fully set-up desk user: every tip that CAN retire itself, has. */
const SETTLED = {
  appPurpose: "knowledge",
  isRemote: false,
  unconnectedProviders: [] as string[],
  connectedProviderCount: 6,
  providerContinuation: true,
  agentMessagingSupported: true,
  routineCount: 3,
  readRepliesAloud: true,
  voiceConfigured: true,
  remoteLinked: true,
  dismissed: [] as string[],
};

/** A first-run desk user: nothing set up, everything eligible. */
const FRESH = {
  appPurpose: "knowledge",
  isRemote: false,
  unconnectedProviders: ["codex", "claude", "agy", "deepseek", "muse"],
  connectedProviderCount: 1,
  providerContinuation: true,
  agentMessagingSupported: true,
  routineCount: 0,
  readRepliesAloud: false,
  voiceConfigured: false,
  remoteLinked: false,
  dismissed: [] as string[],
};

const ids = (facts: unknown) =>
  (welcomeTipsFor(facts) as { id: string }[]).map((t) => t.id);

describe("host store (src/welcome-tips.ts)", () => {
  it("keys off client-state, not a VS Code-only globalState bucket", () => {
    expect(WELCOME_TIPS_KEY).toBe("grok.welcomeTips");
  });

  it("accepts id-shaped strings and refuses anything path-like", () => {
    expect(isWelcomeTipId("routines")).toBe(true);
    expect(isWelcomeTipId("read_aloud-2")).toBe(true);
    expect(isWelcomeTipId("")).toBe(false);
    expect(isWelcomeTipId("../../etc/passwd")).toBe(false);
    expect(isWelcomeTipId("a.b")).toBe(false);
    expect(isWelcomeTipId("has space")).toBe(false);
    expect(isWelcomeTipId("x".repeat(65))).toBe(false);
    expect(isWelcomeTipId(42)).toBe(false);
  });

  it("reads a record map and ignores everything that is not id -> true", () => {
    expect(parseDismissedTips({ plan: true, mentions: true })).toEqual(["mentions", "plan"]);
    expect(parseDismissedTips({ plan: false })).toEqual([]);
    expect(parseDismissedTips({ "../x": true })).toEqual([]);
  });

  it("degrades a legacy array (or junk) to nothing retired rather than throwing", () => {
    // An array is exactly what PersistedState.validValue rejects, so this is the
    // shape a hand-edited or pre-migration file would hold.
    expect(parseDismissedTips(["plan"])).toEqual([]);
    expect(parseDismissedTips(null)).toEqual([]);
    expect(parseDismissedTips("plan")).toEqual([]);
    expect(parseDismissedTips(undefined)).toEqual([]);
  });

  it("adds an id and carries the existing entries through verbatim", () => {
    expect(withDismissedTip({ plan: true }, "mentions")).toEqual({ plan: true, mentions: true });
  });

  it("keeps an id a NEWER client wrote that this host has never heard of", () => {
    // The whole reason the host holds no catalogue: a client one version ahead
    // must not have its retirement dropped on the next write.
    expect(withDismissedTip({ somethingNewer: true }, "plan")).toEqual({
      somethingNewer: true,
      plan: true,
    });
  });

  it("answers null for a no-op write so the caller does not re-broadcast", () => {
    expect(withDismissedTip({ plan: true }, "plan")).toBeNull();
    expect(withDismissedTip({}, "../etc")).toBeNull();
    expect(withDismissedTip({}, "")).toBeNull();
    expect(withDismissedTip({}, undefined)).toBeNull();
  });

  it("refuses to grow past the ceiling", () => {
    const full: Record<string, true> = {};
    for (let i = 0; i < WELCOME_TIPS_DISMISS_LIMIT; i++) full[`tip${i}`] = true;
    expect(withDismissedTip(full, "onemore")).toBeNull();
    // One under the limit still writes.
    delete full.tip0;
    expect(withDismissedTip(full, "onemore")).not.toBeNull();
  });
});

describe("the registries a device-global frame has to be named in", () => {
  // SIX of them now, and TypeScript enforces none. The one that bit here is the
  // last: DEVICE_GLOBAL_REMOTE_TYPES decides how a frame is ROUTED once
  // something posts it, while buildRemoteSnapshot decides whether a browser
  // that just connected receives it AT ALL. A frame can be in the first and
  // missing from the second, which is exactly what happened: a phone came up
  // with no tip facts, so every count read as unknown and the dismissed list
  // read as empty — a tip the user had retired came back on every empty screen
  // and the once-a-day rule never applied.
  const sidebarSrc = readFileSync(
    fileURLToPath(new URL("../src/sidebar.ts", import.meta.url)),
    "utf8",
  );

  function block(marker: string, terminator: string): string {
    const start = sidebarSrc.indexOf(marker);
    expect(start, marker).toBeGreaterThan(-1);
    const end = sidebarSrc.indexOf(terminator, start);
    expect(end, marker).toBeGreaterThan(start);
    return sidebarSrc.slice(start, end);
  }

  it("routes the tip facts device-wide rather than down the focused conversation", () => {
    expect(block("private static readonly DEVICE_GLOBAL_REMOTE_TYPES", "]);"))
      .toContain('"welcomeTips"');
  });

  it("puts the tip facts in the catch-up a newly connected remote receives", () => {
    const snapshot = block("private buildRemoteSnapshot(", "\n  }");
    expect(snapshot).toContain("this.welcomeTipsMessage()");
  });

  it("puts the project root there too, for the same reason", () => {
    // Same miss, same frame set: without it the Add project form on a phone had
    // no destination to preview until an attempt had already been made.
    const snapshot = block("private buildRemoteSnapshot(", "\n  }");
    expect(snapshot).toContain("this.projectSetupMessage(this.githubProjectSetupExtra(clientId))");
  });
});

describe("the once-a-day store", () => {
  it("keys off client-state, beside the retirement list", () => {
    expect(WELCOME_TIPS_SHOWN_KEY).toBe("grok.welcomeTipsShown");
  });

  it("reads the day from LOCAL parts, not from UTC", () => {
    // toISOString is UTC: 23:30 on the 5th in Warsaw is already the 6th there,
    // and anyone west of Greenwich would roll over mid-afternoon and see the
    // whole pool again before dinner.
    expect(localDayKey(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05");
    expect(localDayKey(new Date(2026, 11, 31, 0, 1))).toBe("2026-12-31");
    // Zero-padded, so string comparison and the regex both hold.
    expect(localDayKey(new Date(2026, 8, 9, 12, 0))).toBe("2026-09-09");
  });

  it("reads a record of id -> day and ignores anything else", () => {
    expect(parseShownTips({ routines: "2026-08-25" })).toEqual({ routines: "2026-08-25" });
    expect(parseShownTips({ routines: true })).toEqual({});
    expect(parseShownTips({ routines: "yesterday" })).toEqual({});
    expect(parseShownTips({ "../x": "2026-08-25" })).toEqual({});
    expect(parseShownTips(["routines"])).toEqual({});
    expect(parseShownTips(null)).toEqual({});
  });

  it("answers which ids have already had their turn today", () => {
    const store = { routines: "2026-08-25", voice: "2026-08-24", remote: "2026-08-25" };
    expect(shownOn(store, "2026-08-25")).toEqual(["remote", "routines"]);
    expect(shownOn(store, "2026-08-26")).toEqual([]);
  });

  it("records a tip and drops every other day on the way through", () => {
    // No eviction policy needed: the only question ever asked of this store is
    // "did this one already appear today", so yesterday has no reader.
    expect(withShownTip({ voice: "2026-08-24" }, "routines", "2026-08-25")).toEqual({
      routines: "2026-08-25",
    });
    expect(withShownTip({ voice: "2026-08-25" }, "routines", "2026-08-25")).toEqual({
      voice: "2026-08-25",
      routines: "2026-08-25",
    });
  });

  it("answers null for a no-op write, so nothing touches the disk", () => {
    expect(withShownTip({ routines: "2026-08-25" }, "routines", "2026-08-25")).toBeNull();
    expect(withShownTip({}, "../etc", "2026-08-25")).toBeNull();
    expect(withShownTip({}, "routines", "nonsense")).toBeNull();
  });
});

describe("tip catalogue (media/webview-helpers.js)", () => {
  it("has unique ids and exactly one actionable span per line", () => {
    const seen = new Set<string>();
    for (const tip of WELCOME_TIPS as { id: string; copy: string }[]) {
      expect(seen.has(tip.id), `duplicate id ${tip.id}`).toBe(false);
      seen.add(tip.id);
      expect(tip.copy.match(/\{/g)?.length, `${tip.id} braces`).toBe(1);
      expect(tip.copy.match(/\}/g)?.length, `${tip.id} braces`).toBe(1);
      expect(splitWelcomeTipCopy(tip.copy).action.length, `${tip.id} action`).toBeGreaterThan(0);
    }
  });

  it("points every settings target at a category the settings page actually has", () => {
    // The nav ids in media/settings.js. A tip linking to a category that does
    // not exist opens the page on nothing, which is the failure this pins.
    const CATEGORIES = new Set([
      "general", "voice", "notifications", "providers",
      "routines", "connectors", "account", "advanced", "about",
    ]);
    for (const tip of WELCOME_TIPS as { id: string; target: string | null }[]) {
      if (!tip.target || tip.target.indexOf("settings:") !== 0) continue;
      const category = tip.target.slice("settings:".length).split("#")[0];
      expect(CATEGORIES.has(category), `${tip.id} -> ${category}`).toBe(true);
    }
  });

  it("uses only targets the renderer knows how to open", () => {
    const KNOWN = new Set(["mention", "worktree"]);
    for (const tip of WELCOME_TIPS as { id: string; target: string | null }[]) {
      if (tip.target === null) continue;
      if (tip.target.indexOf("settings:") === 0) continue;
      if (tip.target.indexOf("url:") === 0) {
        // Fixed text on our own site, never an address that came from outside.
        expect(new URL(tip.target.slice("url:".length)).origin, tip.id).toBe("https://afkpilot.com");
        continue;
      }
      expect(KNOWN.has(tip.target), `${tip.id} -> ${tip.target}`).toBe(true);
    }
  });

  it("returns undefined for an id from a newer host rather than throwing", () => {
    expect(welcomeTipById("routines")).toBeTruthy();
    expect(welcomeTipById("tip-from-the-future")).toBeUndefined();
  });

  it("splits copy into text, action, text", () => {
    expect(splitWelcomeTipCopy("a {b} c")).toEqual({ before: "a ", action: "b", after: " c" });
    // Copy with no braced span renders as a plain sentence rather than throwing.
    expect(splitWelcomeTipCopy("no action here")).toEqual({
      before: "no action here", action: "", after: "",
    });
    expect(splitWelcomeTipCopy(undefined)).toEqual({ before: "", action: "", after: "" });
  });
});

describe("eligibility", () => {
  it("offers the full desk pool to a first-run user and retires connectors", () => {
    expect(welcomeTipById("connectors")).toBeUndefined();
    expect(ids(FRESH)).toEqual([
      "providers", "agentMessaging", "routines", "remote", "readAloud", "voice", "mentions",
      "splitView", "dragShift", "pasteScreenshot",
    ]);
    // Stored dismissed/shown records for the retired connectors id never break anything.
    expect(() => welcomeTipsFor({ ...FRESH, dismissed: ["connectors"], shownToday: ["connectors"] })).not.toThrow();
    expect(ids({ ...FRESH, dismissed: ["connectors"], shownToday: ["connectors"] })).not.toContain("connectors");
  });

  it("keeps only the tips nothing can retire once everything is set up", () => {
    // Mentions, agent messaging, continue-with-agent, split view, Explorer-drag
    // and paste are workflow/gesture habits with no setting to flip; being
    // shown for the day or dismissed are what retire them. The phone app has
    // no setting either: the desk cannot know whether it is installed.
    expect(ids(SETTLED)).toEqual([
      "agentMessaging", "continueWithAgent", "phoneApp", "mentions", "splitView", "dragShift", "pasteScreenshot",
    ]);
  });

  it("names missing supported agents and stays eligible until every supported agent is connected", () => {
    const tip = welcomeTipById("providers");
    expect(ids({ ...FRESH, unconnectedProviders: ["deepseek"] })).toContain("providers");
    expect(welcomeTipCopy(tip, { unconnectedProviders: ["deepseek"] }))
      .toBe("AFK Pilot works with more agents. {Connect DeepSeek} and pick one per chat.");
    expect(welcomeTipCopy(tip, { unconnectedProviders: ["codex", "claude"] }))
      .toBe("AFK Pilot works with more agents. {Connect Codex or Claude Code} and pick one per chat.");
    expect(welcomeTipCopy(tip, { unconnectedProviders: ["codex", "claude", "agy"] }))
      .toBe("AFK Pilot works with more agents. {Connect Codex, Claude Code or Antigravity} and pick one per chat.");
    expect(welcomeTipCopy(tip, { unconnectedProviders: ["codex", "claude", "agy", "deepseek", "muse"] }))
      .toBe("AFK Pilot works with more agents. {Connect Codex, Claude Code, Antigravity and more} and pick one per chat.");
    expect(ids({ ...FRESH, unconnectedProviders: [] })).not.toContain("providers");
  });

  it("offers agentMessaging except on Muse and mentions other machines only when linked", () => {
    const tip = welcomeTipById("agentMessaging") as { target: string | null };
    expect(tip.target).toBeNull();
    expect(ids({ ...FRESH, agentMessagingSupported: true })).toContain("agentMessaging");
    expect(ids({ ...FRESH, agentMessagingSupported: false })).not.toContain("agentMessaging");
    const unlinked = welcomeTipCopy(tip, { remoteLinked: false, isRemote: false });
    expect(unlinked).not.toContain("machines");
    expect(welcomeTipCopy(tip, { remoteLinked: null, isRemote: false })).not.toContain("machines");
    expect(welcomeTipCopy(tip, { remoteLinked: true, isRemote: false })).toContain("Agents can message each other across machines.");
    expect(welcomeTipCopy(tip, { remoteLinked: false, isRemote: true })).toContain("Agents can message each other across machines.");
  });

  it("offers continueWithAgent only when two or more agents are connected and the host supports it", () => {
    const tip = welcomeTipById("continueWithAgent") as { target: string | null };
    expect(tip.target).toBeNull();
    expect(ids({ ...FRESH, connectedProviderCount: 1 })).not.toContain("continueWithAgent");
    expect(ids({ ...FRESH, connectedProviderCount: 2, providerContinuation: false })).not.toContain("continueWithAgent");
    expect(ids({ ...FRESH, connectedProviderCount: 2, providerContinuation: true })).toContain("continueWithAgent");
    expect(ids({ ...FRESH, connectedProviderCount: 2, providerContinuation: true, isRemote: true }))
      .toContain("continueWithAgent");
  });

  it("never offers worktrees or worktreesEnable in Knowledge work", () => {
    expect(ids({ ...FRESH, canChooseWorktree: true, appPurpose: "knowledge" })).not.toContain("worktrees");
    expect(ids({ ...FRESH, canEnableWorktree: true, appPurpose: "knowledge" })).not.toContain("worktreesEnable");
    expect(ids({ ...FRESH, canChooseWorktree: true, appPurpose: "coding" })).toContain("worktrees");
    expect(ids({ ...FRESH, canEnableWorktree: true, appPurpose: "coding" })).toContain("worktreesEnable");
  });

  it("offers worktreesEnable when off and worktrees when on, never both at once", () => {
    const coding = { ...FRESH, appPurpose: "coding" };
    expect(ids(coding)).not.toContain("worktrees");
    expect(ids(coding)).not.toContain("worktreesEnable");
    // Off in coding mode on a git project -> worktreesEnable only.
    const off = ids({ ...coding, canEnableWorktree: true, canChooseWorktree: false });
    expect(off).toContain("worktreesEnable");
    expect(off).not.toContain("worktrees");
    // On -> worktrees only (even if both flags were somehow set, only one is eligible).
    const on = ids({ ...coding, canEnableWorktree: true, canChooseWorktree: true });
    expect(on).toContain("worktrees");
    expect(on).not.toContain("worktreesEnable");
    // Neither is offered remotely.
    expect(ids({ ...coding, canChooseWorktree: true, isRemote: true })).not.toContain("worktrees");
    expect(ids({ ...coding, canEnableWorktree: true, isRemote: true })).not.toContain("worktreesEnable");
  });

  it("gives both worktree tips real destinations", () => {
    const onTip = welcomeTipById("worktrees") as { target: string | null };
    const offTip = welcomeTipById("worktreesEnable") as { target: string | null };
    expect(onTip.target).toBe("worktree");
    expect(offTip.target).toBe("settings:general#worktreesEnabled");
  });

  it("names the agents this one can run, in Coding mode on a host that can", () => {
    const facts = { ...SETTLED, appPurpose: "coding", skillPacksOffered: true, skillPacksAdded: true,
      activeProvider: "claude", helperProviders: ["codex", "agy"] };
    expect(ids(facts)).toContain("helpers");
    const copy = (helperProviders: string[]) => welcomeTipCopy(welcomeTipById("helpers"), { ...facts, helperProviders });
    expect(copy(["codex"])).toBe("{Ask Claude Code to run Codex as a subagent}, to build something or review your code.");
    expect(copy(["codex", "agy"])).toContain("run Codex or Antigravity as");
    expect(copy(["grok", "codex", "vibe"])).toContain("run Grok, Codex or Mistral Vibe as");
    expect(copy(["grok", "codex", "agy", "vibe"])).toContain("run Grok, Codex, Antigravity or another agent as");
    expect(welcomeTipTarget(welcomeTipById("helpers"), facts)).toBeNull();
    for (const without of [{ appPurpose: "knowledge" }, { skillPacksOffered: false }, { helperProviders: [] }, { agentMessagingSupported: false }]) {
      expect(ids({ ...facts, ...without }), JSON.stringify(without)).not.toContain("helpers");
    }
  });

  it("asks someone with one agent to connect another, where they can", () => {
    const facts = { ...SETTLED, appPurpose: "coding", skillPacksOffered: true, skillPacksAdded: true, connectedProviderCount: 1,
      activeProvider: "claude", helperProviders: [] as string[], unconnectedProviders: ["grok", "codex", "agy"] };
    const tip = welcomeTipById("helpers");
    expect(ids(facts)).toContain("helpers");
    expect(welcomeTipCopy(tip, facts))
      .toBe("Claude Code can run other agents as subagents, to build something or review your code. {Connect Grok or Codex.}");
    expect(welcomeTipCopy(tip, { ...facts, unconnectedProviders: ["codex"] })).toContain("{Connect Codex.}");
    expect(welcomeTipTarget(tip, facts)).toBe("settings:providers");
    expect(ids({ ...facts, connectedProviderCount: 0 })).not.toContain("helpers");
    expect(ids({ ...facts, isRemote: true })).not.toContain("helpers");
    expect(ids({ ...facts, isRemote: true, remoteCanConnectAgents: true })).toContain("helpers");
  });

  it("offers the skill packs in Coding mode until some are added", () => {
    const facts = { ...SETTLED, appPurpose: "coding", skillPacksOffered: true };
    expect(ids(facts)).toContain("skillPacks");
    for (const without of [{ appPurpose: "knowledge" }, { skillPacksOffered: false }, { skillPacksAdded: true }]) {
      expect(ids({ ...facts, ...without }), JSON.stringify(without)).not.toContain("skillPacks");
    }
  });

  it("hides from a phone what a phone cannot do", () => {
    const remote = ids({ ...FRESH, isRemote: true });
    for (const withheld of ["providers", "remote", "worktrees", "worktreesEnable"]) {
      expect(remote, withheld).not.toContain(withheld);
    }
    expect(remote).toEqual([
      "agentMessaging", "routines", "readAloud", "voice", "mentions", "pasteScreenshot",
    ]);
  });

  it("offers a phone what its host says it can do", () => {
    const capable = ids({ ...FRESH, isRemote: true, remoteCanConnectAgents: true });
    expect(capable).toContain("providers");
    expect(capable).not.toContain("worktrees");
    expect(capable).not.toContain("worktreesEnable");
    expect(capable).not.toContain("remote");
    expect(ids({ ...FRESH, isRemote: true, remoteCanConnectAgents: false })).not.toContain("providers");
  });

  it("asks the paste tip about the pointer, not about the surface", () => {
    // The owner's correction, twice over. First: the relay's policy table
    // permits an image send, but a phone cannot get one onto a textarea, so
    // "the policy allows it" was never the same as "a person can do this".
    // Then: gating it requiresLocalSurface over-corrected — a laptop browser
    // pastes screenshots exactly like the desk. The honest fact is the pointer.
    expect(ids({ ...FRESH, coarsePointer: true })).not.toContain("pasteScreenshot");
    expect(ids({ ...FRESH, isRemote: true, coarsePointer: false })).toContain("pasteScreenshot");
    // A host too old to report it, or a DOM with no matchMedia, must not lose
    // the tip on the desk where it has always been true.
    expect(ids({ ...FRESH, coarsePointer: undefined })).toContain("pasteScreenshot");
  });

  it("offers the Explorer-drag tip only where an Explorer drag exists", () => {
    // It is not "drag and drop is broken". Only a VS Code-INTERNAL drag is
    // blocked: a dragstart in the workbench blanks pointer events on every
    // webview and Shift is the only thing that lifts it. An OS file-manager
    // drag fires no dragstart, is never blocked, and there Shift is OUR
    // modifier for inlining the file's text (#136) — so the advice is wrong
    // anywhere but the Explorer.
    expect(ids(FRESH)).toContain("dragShift");
    expect(ids({ ...FRESH, desktopShell: true })).not.toContain("dragShift");
    expect(ids({ ...FRESH, isRemote: true })).not.toContain("dragShift");
  });

  it("offers splitView only on the desktop app and desktop browsers over Remote control, and VS Code, never on phones", () => {
    const tip = welcomeTipById("splitView") as { target: string | null };
    expect(tip.target).toBeNull();
    // VS Code: eligible with a fine pointer (Ctrl-click and Open to the side in its Projects view).
    expect(ids({ ...FRESH, coarsePointer: false })).toContain("splitView");
    // Desktop app: eligible with fine pointer, never with coarse pointer.
    expect(ids({ ...FRESH, desktopShell: true, coarsePointer: false })).toContain("splitView");
    expect(ids({ ...FRESH, desktopShell: true, coarsePointer: true })).not.toContain("splitView");
    // Remote browser: eligible only when split view is available AND pointer is fine.
    expect(ids({ ...FRESH, isRemote: true, canSplitView: true, coarsePointer: false })).toContain("splitView");
    expect(ids({ ...FRESH, isRemote: true, canSplitView: false, coarsePointer: false })).not.toContain("splitView");
    expect(ids({ ...FRESH, isRemote: true, canSplitView: true, coarsePointer: true })).not.toContain("splitView");
    // Platform-aware gesture wording.
    expect(welcomeTipCopy(tip, { isMac: false })).toContain("{Ctrl-click one in Projects}");
    expect(welcomeTipCopy(tip, { isMac: true })).toContain("{Cmd-click one in Projects}");
  });

  it("gives advice-only tips no target, so none render a dead link", () => {
    for (const id of ["agentMessaging", "continueWithAgent", "splitView", "dragShift", "pasteScreenshot"]) {
      const tip = (WELCOME_TIPS as { id: string; target: string | null }[]).find((t) => t.id === id)!;
      expect(tip.target, id).toBeNull();
      // The braced span still has to be there — it renders bold rather than as
      // a link, which is the advice-only path splitWelcomeTipCopy supports.
      expect(splitWelcomeTipCopy((tip as unknown as { copy: string }).copy).action.length).toBeGreaterThan(0);
    }
  });

  it("suppresses count-dependent tips when the host never sent the counts", () => {
    // An older host posts no welcomeTips frame at all. Reading that absence as
    // "zero routines" would advertise routines to someone running twenty.
    const noCounts = { ...FRESH, routineCount: undefined };
    expect(ids(noCounts)).not.toContain("routines");
    expect(ids(noCounts)).toContain("providers");
  });

  it("treats an unread device token (null) as no invitation to link", () => {
    // remoteLinked is tri-state: null means the host has not answered yet, and
    // inviting an already-linked machine to link again is the confusion that
    // tri-state exists to prevent.
    expect(ids({ ...FRESH, remoteLinked: null })).not.toContain("remote");
    expect(ids({ ...FRESH, remoteLinked: false })).toContain("remote");
    expect(ids({ ...FRESH, remoteLinked: true })).not.toContain("remote");
  });

  it("offers the phone app only at a linked computer, never on the phone itself", () => {
    expect(ids({ ...FRESH, remoteLinked: true })).toContain("phoneApp");
    expect(ids({ ...FRESH, remoteLinked: false })).not.toContain("phoneApp");
    expect(ids({ ...FRESH, remoteLinked: null })).not.toContain("phoneApp");
    expect(ids({ ...FRESH, remoteLinked: true, isRemote: true })).not.toContain("phoneApp");
  });

  it("honours retirement, from either an array or a record map", () => {
    expect(ids({ ...FRESH, dismissed: ["providers"] })).not.toContain("providers");
    expect(ids({ ...FRESH, dismissed: { providers: true } })).not.toContain("providers");
  });

  it("does not offer a tip twice in the same day", () => {
    // The pool is small. Without this the same two or three lines come round
    // again every time a conversation ends, which is how advice becomes
    // wallpaper.
    expect(ids({ ...FRESH, shownToday: ["providers", "agentMessaging", "routines"] })).toEqual([
      "remote", "readAloud", "voice", "mentions", "splitView", "dragShift", "pasteScreenshot",
    ]);
  });

  it("exempts the tip currently on screen from the day filter", () => {
    // It joined that list the moment it rendered. A repaint must not make the
    // line the reader is halfway through vanish from under them.
    const shown = { ...FRESH, shownToday: ["providers", "routines"] };
    expect(ids(shown)).not.toContain("providers");
    expect(ids({ ...shown, keepId: "providers" })[0]).toBe("providers");
    // The pin exempts it from the DAY filter only — never from eligibility.
    expect(ids({ ...shown, keepId: "providers", unconnectedProviders: [] }))
      .not.toContain("providers");
  });

  it("empties for the day once every tip has had its turn", () => {
    const all = [
      "providers", "agentMessaging", "routines", "remote", "readAloud", "voice", "mentions",
      "splitView", "dragShift", "pasteScreenshot",
    ];
    expect(ids({ ...FRESH, shownToday: all })).toEqual([]);
  });

  it("ignores a shownToday an older host never sent", () => {
    expect(ids({ ...FRESH, shownToday: undefined }).length).toBeGreaterThan(0);
  });

  it("can empty completely, which is what puts the screen back as it is today", () => {
    const done = {
      ...SETTLED,
      dismissed: ["agentMessaging", "continueWithAgent", "phoneApp", "mentions", "splitView", "dragShift", "pasteScreenshot"],
    };
    expect(ids(done)).toEqual([]);
  });

  it("survives being handed nothing at all", () => {
    expect(() => welcomeTipsFor(undefined)).not.toThrow();
    expect(() => welcomeTipsFor({})).not.toThrow();
  });
});

describe("end-to-end encryption announcement (until 2027-01-01)", () => {
  const beforeExpiry = new Date(2026, 11, 31, 23, 59, 59, 999);
  const atExpiry = new Date(2027, 0, 1, 0, 0, 0, 0);

  it("expires hard on 2027-01-01 (local date) on both sides of the boundary", () => {
    expect(isBeforeE2eNoticeExpiry(beforeExpiry)).toBe(true);
    expect(isBeforeE2eNoticeExpiry(atExpiry)).toBe(false);
    expect(shouldShowE2eNotice({ now: beforeExpiry, isRemote: false, hostReady: true, dismissed: false })).toBe(true);
    expect(shouldShowE2eNotice({ now: atExpiry, isRemote: false, hostReady: true, dismissed: false })).toBe(false);
    expect(shouldShowE2eNotice({
      now: beforeExpiry, isRemote: true, remoteEncrypted: true, headerIndicatorHidden: true, dismissed: false,
    })).toBe(true);
    expect(shouldShowE2eNotice({
      now: atExpiry, isRemote: true, remoteEncrypted: true, headerIndicatorHidden: true, dismissed: false,
    })).toBe(false);
  });

  it("is not part of the rotating daily tip catalogue", () => {
    expect(E2E_NOTICE_ID).toBe("e2eNotice2026");
    expect(welcomeTipById(E2E_NOTICE_ID)).toBeUndefined();
  });

  it("respects permanent dismissal and waits for host dismissal state on desk", () => {
    expect(shouldShowE2eNotice({ now: beforeExpiry, isRemote: false, hostReady: false, dismissed: false })).toBe(false);
    expect(shouldShowE2eNotice({ now: beforeExpiry, isRemote: false, hostReady: true, dismissed: true })).toBe(false);
    expect(shouldShowE2eNotice({
      now: beforeExpiry, isRemote: true, remoteEncrypted: true, headerIndicatorHidden: true, dismissed: true,
    })).toBe(false);
  });

  it("shows on remote and cloud surfaces only when encrypted AND the header indicator is hidden", () => {
    for (const surface of [{ isRemote: true, isCloud: false }, { isRemote: false, isCloud: true }]) {
      expect(shouldShowE2eNotice({ ...surface, now: beforeExpiry, remoteEncrypted: false, headerIndicatorHidden: true })).toBe(false);
      expect(shouldShowE2eNotice({ ...surface, now: beforeExpiry, remoteEncrypted: true, headerIndicatorHidden: false })).toBe(false);
      expect(shouldShowE2eNotice({ ...surface, now: beforeExpiry, remoteEncrypted: true, headerIndicatorHidden: true })).toBe(true);
    }
  });

  it("uses the owner's wording, points a desk at the lock on the phone or browser, and makes no overclaiming promises", () => {
    // A desk has no lock of its own; a phone shows the notice only where its lock is hidden, so it names none.
    expect(e2eNoticeCopy({ isRemote: false })).toContain("lock in the chat header on your phone or browser");
    expect(e2eNoticeCopy({ isRemote: true })).toBe("Your messages are end-to-end encrypted when using Remote control.");
    for (const copy of [e2eNoticeCopy({ isRemote: false }), e2eNoticeCopy({ isRemote: true })]) {
      expect(copy.startsWith("Your messages are end-to-end encrypted when using Remote control")).toBe(true);
      expect(copy.toLowerCase()).not.toContain("nobody can read");
      expect(copy.toLowerCase()).not.toContain("relay cannot read");
    }
  });
});
