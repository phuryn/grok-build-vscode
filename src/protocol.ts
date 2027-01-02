import type { ContextWindowSelection } from "./context-selection";
import type { AgentMessageCard } from "./agent-message-inbox";
import type { AutoCompactSettings, AutoCompactThreshold } from "./auto-compact";
import type { ManagedWorktreeSummary } from "./managed-worktrees";
import type { ChatSetupAnswer } from "./chat-setup";
import type { SkillPackStatus } from "./skill-pack-wire";
export type RemoteHandoffSource = "topbar" | "rail" | "projects" | "settings" | "palette";

import type { AcpProvider, SessionGoal } from "./acp-backend";
// Single source of truth for the host <-> webview message contract.
//
// Two directions, two discriminated unions:
//   - HostMsg     — posted by the extension host (sidebar.ts) to the webview.
//   - WebviewMsg  — posted by the webview (chat.js) back to the host.
//
// Why this file exists: the host->webview direction used to be `post(msg: any)`,
// so a typo'd field or a renamed shape only surfaced as a silently mis-rendered
// (or dropped) message in the webview — the "post one shape, handle another"
// class of bug this project has hit around restore, history pagination, and
// media. Typing `post`/`emit` against HostMsg turns those into compile errors.
//
// The exhaustive `Record<Union["type"], true>` maps below force the runtime
// *_MESSAGE_TYPES arrays to list exactly the union's discriminants (a missing or
// extra key is a tsc error). A companion test (test/protocol.test.ts) asserts the
// webview's own copy of those arrays (media/webview-helpers.js) matches these, and
// that chat.js actually handles every HostMsg type — closing the loop across the
// TS/JS boundary that tsc can't see.
//
// Payload-shape imports are `import type` so the wire contract can be imported
// without a VS Code environment.

import type { VibeTrustDecision, VibeTrustOffer } from "./vibe-backend";
import type { ModelInfo, PromptResultMeta, PromptUsage, PermissionRequest, ExitPlanRequest, QuestionRequest } from "./acp";
import type { HelperApprovalStatus } from "./helper-consent";
import type { ChatMentionRow } from "./chat-mentions";
import { MAX_PASTED_TEXT_BYTES, type FileChip } from "./chips";
import type { SttPreference, VoiceBackendState } from "./voice";
import type { RepoListEntry, SessionListEntry, WorktreeDisplayInfo } from "./sessions";
import type { Dot } from "./session-pool";
import type { ModeId, MuseDefaultMode, MuseSettings } from "./mode-prefs";
import type { RunProgressUpdate } from "./run-progress";
import type { McpServerView } from "./mcp";
import type { ConnectorView } from "./mcp-connectors";
import type { RoutineDraft, RoutineModelOption, RoutineProjectOption, RoutineView } from "./routines";
import type { GitStatusSnapshot, PullRequestTarget } from "./git-status";
import type { PullRequestResult } from "./git-pull-request";
import type { SubscriptionWindow } from "./subscription-usage";
import type { ModelPin } from "./model-pins";

/**
 * The Changes snapshot as it crosses the wire.
 *
 * An alias rather than a second copy of the shape: this is one of the few
 * types where a divergence would be silent, because a missing field reads as
 * "no unpushed commits" rather than as a parse error. The relay mirrors
 * `frames.ts`, not this, and every field here is plain JSON.
 */
export type GitStatusSnapshotWire = GitStatusSnapshot;

/** grok's tool-call payload as it comes off the wire (acp emits it untyped). The
 *  webview reads a handful of fields; the index signature keeps assignment from
 *  the raw payload friction-free. */
export interface ToolCallPayload {
  toolCallId?: string;
  title?: string;
  status?: string;
  kind?: string;
  rawInput?: unknown;
  content?: unknown;
  /** File content and arguments were omitted before the transcript was buffered. */
  protectedFile?: true;
  /**
   * Host-normalized MCP argument text (`prepareMcpToolCall`). Always stated
   * on recognized MCP rows: a string shows IN (`{}` is a no-argument call);
   * `null` means pending (do not render an empty IN). Absent on non-MCP
   * rows and older hosts — the client must not invent IN from that absence.
   */
  detailInput?: string | null;
  [k: string]: unknown;
}

/** A single answered plan card replayed on session resume (planHistoryQueue). */
export interface PlanHistoryItem {
  text: string;
  verdict?: "approved" | "rejected" | "abandoned" | undefined;
  afterUserMessage?: number;
  afterInterjection?: number;
  afterHistoryEvent?: number;
  planPath?: string;
  planName?: string;
}

/** host -> webview */
export const HOST_CAPABILITIES = {
  envFiles: true,
  chatSecrets: true,
  museNativeModes: true,
  // A distinct message: old runInstallCmd hosts always install Grok.
  installMuse: true,
  uploadFile: true,
  pasteTextMaxBytes: MAX_PASTED_TEXT_BYTES,
  remoteVoice: true,
  // Whether `deleteSession` can take the conversation the requester is READING.
  // Older hosts refuse it — the live CLI re-persisted the files the moment they
  // went, so the delete did not stick — and a client that offers the control
  // anyway is offering one that answers with a refusal. Capability, not version.
  deleteActiveSession: true,
  // Queued follow-ups carry their attachments. OPT-IN: absent/false = the
  // webview must not post `queueSend.chips` (a v2.0.4 host would ignore them
  // and silently drop the files). Field presence, not a version check.
  queueSendChips: true,
  chatMentions: true,
  imageReceipts: true,
  removeRestoredChip: true,
  nextTurnEffort: true,
  // Read-only project file browse for AFK Pilot (phone/browser). Field presence
  // is the gate — never a version check. Local VS Code / desktop webviews
  // receive the flag but must not draw a second explorer; only IS_REMOTE clients
  // mount the in-page browser. Older hosts omit the field → nothing advertised.
  browseProjectFiles: true,
  // Edit+save existing project files from a remote. Separate from browse so a
  // host can offer list/read without a write path. OPT-IN field presence.
  editProjectFiles: true,
  // Exact provider config files through the shared editor, on every surface.
  editProviderConfigFiles: true,
  // The Changes view: read git status and per-file diffs, and run the four
  // operations in `git-status.ts`'s closed set. OPT-IN field presence, never a
  // version check — an older host classifies `gitStatus` as unknown and DROPS
  // it, so a client that drew the button unconditionally would draw one that
  // never fills in.
  gitChanges: true,
  gitPullRequests: true,
  // Whether this host can run an agent's headless sign-in for a remote and
  // report back the URL and code.
  //
  // OPT-IN, and load-bearing rather than tidy. The relay serves the web client,
  // so the client is always as new as the deploy while the extension is
  // whatever the user installed. Every host built before this shipped
  // classifies `runGrokLogin` as `host-local` and DROPS it — no error, no
  // reply, nothing. A client that offered Connect unconditionally would give
  // every 3.18.0 user a button that does nothing at all, which is worse than
  // the dead end it replaced, because a dead end at least tells you where to
  // go. Field presence, never a version check.
  remoteAgentSignIn: true,
  // Same shape, for GitHub in the clone form. Older hosts classify
  // `setupGithubCli` as `host-local` and drop it silently, so the Sign in
  // button must not be offered as a working control until this is present.
  remoteGithubSignIn: true,
  // And again for the two GitHub affordances added after it: pasting a token,
  // and cancelling with `provider: "github"`. `remoteGithubSignIn` cannot stand
  // in for either — it promises only the device-code flow, and every host that
  // advertises it but predates these two would take a pasted credential across
  // the relay and drop it in silence, while a cancel would be read as `grok`
  // (the old handler maps any unrecognised provider to it) and either do
  // nothing or cancel somebody's Grok sign-in instead. One flag covers both
  // because they shipped together and always will.
  remoteGithubToken: true,
  // Same shape again, for Rewind and Edit on user bubbles. Every host built
  // before 4.1.0 classifies `rewindSession` / `editLastMessage` /
  // `uiConfirmAnswer` as host-local and drops them, so a browser client — which
  // is always as new as the relay deploy — would show two controls that do
  // nothing at all for every user who has not updated yet. That window is not
  // hypothetical: the relay ships first, by release-order rule.
  remoteRewind: true,
  // Backend steering dispatch and its per-session capability. Older hosts
  // route Codex to Grok's method, so remotes must require this field.
  remoteSteering: true,
  steerQueuedWaitsForQuestion: true,
  // `newSession.draftId` is answered with `composerDraftSession`. OPT-IN: an
  // older host opens the conversation but never names the draft back, so a
  // client that keyed a New's text to a private token would strand it there.
  composerDraftSession: true,
  // That reply comes once the New's conversation is bound to this view, so a
  // client may hold Send until it arrives. Hosts that advertise only the field
  // above could answer before the open or not at all; Send does not wait there.
  composerDraftSessionBound: true,
} as const;

/** Device-code GitHub sign-in carried on `projectSetup`. Additive. */
export type ProjectSetupGithub = {
  status: "starting" | "waiting" | "done" | "failed";
  url?: string;
  code?: string;
  message?: string;
};

/**
 * GitHub connection snapshot. Field presence is the capability: an older host
 * never sends `githubState`, and the Settings row / clone picker stay hidden
 * rather than offering controls that host would drop.
 *
 * Never carries a token. `envTokenInForce` is whether this process has
 * `GH_TOKEN` or `GITHUB_TOKEN` set — not a gh credential-source string,
 * which is not portably readable.
 */
export type GithubState = {
  connected: boolean;
  login?: string;
  envTokenInForce?: boolean;
  error?: boolean;
  cliPresent?: boolean;
  message?: string;
  /** Live device-code card, when sign-in was started from Settings. */
  loginFlow?: ProjectSetupGithub;
};

export type GithubRepoView = {
  nameWithOwner: string;
  isPrivate: boolean;
  updatedAt: string;
};

/** Machine-readable `error.code` for a send abandoned after its userMessage echo. */
export const INTERRUPTED_SEND_CODE = "interrupted-send" as const;

/**
 * Machine-readable `error.code` when a remote tab lost a conversation to an
 * explicit claim from another tab, or when a non-claim resume found that
 * conversation already held. Additive: older clients ignore `code` and still
 * see `resumeFailed`.
 */
export const SESSION_SUPERSEDED_CODE = "session-superseded" as const;

export type HostErrorCode =
  | typeof INTERRUPTED_SEND_CODE
  | typeof SESSION_SUPERSEDED_CODE;

/** Host-kind affordances merged into `initialState.capabilities` at post time. */
export type HostUiCapabilities = {
  remoteAlerts?: true;
  envFiles?: boolean;
  chatSecrets?: true;
  rewindConfirmation?: boolean;
  /** Older hosts can ignore keepFiles and undo files, so gate the choice explicitly. */
  rewindKeepFiles?: boolean;
  newSessionInProject?: boolean;
  museNativeModes?: boolean;
  /** Desk-only fixed Muse installer. Absent/false hides the install button. */
  installMuse?: boolean;
  uploadFile: boolean;
  pasteTextMaxBytes?: number;
  remoteVoice: boolean;
  /** Remote Settings can write the host's thinking and tool detail preferences. */
  remoteChatDetailSettings?: true;
  /** The chat rail may send a separate, telemetry-only click signal. */
  railInteractionTelemetry?: true;
  /** Linked Settings can list and remove worktrees in the selected project. */
  remoteWorktreeManagement?: true;
  deleteActiveSession?: boolean;
  /**
   * Read-only project file browse (list dir + read previewable files) for
   * remote clients. OPT-IN: absent/false = hide. Current hosts set true via
   * HOST_CAPABILITIES; the webview still only mounts UI when remote.
   */
  browseProjectFiles?: boolean;
  /**
   * Save edits to existing project text files from a remote client.
   * OPT-IN and independent of {@link browseProjectFiles}: a host may advertise
   * browse without edit. Absent/false = no write UI and no write path.
   * No create/delete/rename in this pass.
   */
  editProjectFiles?: boolean;
  /** Opt-in: absent/false hides provider config files, including on old hosts. */
  editProviderConfigFiles?: boolean;
  /**
   * Whether this host can answer the Changes view: `gitStatus`, `gitFileDiff`
   * and the closed set of `gitRun` operations.
   *
   * OPT-IN and independent of the two above, because it asks a different
   * question of the machine — not "can I read this project" but "is there a
   * git here at all". A host in a directory that is not a repository still
   * advertises the capability and answers with `ok:false`; the client hides
   * the view on that answer rather than on a missing flag, so a person who
   * runs `git init` sees the view appear on the next refresh.
   */
  gitChanges?: boolean;
  gitPullRequests?: boolean;
  /**
   * Whether this host can run an agent's headless sign-in on a remote's behalf.
   * OPT-IN: absent/false = the remote empty state falls back to "connect it at
   * your computer" instead of offering a control an older host would silently
   * drop. See HOST_CAPABILITIES for why silence is the failure mode.
   */
  remoteAgentSignIn?: boolean;
  /**
   * Whether this host can run `gh auth login` headlessly for a remote and
   * report the URL and code in the clone form. OPT-IN: absent/false = the
   * remote clone form keeps the honest dead-end rather than posting
   * `setupGithubCli` at a host that would drop it.
   */
  remoteGithubSignIn?: boolean;
  /**
   * Whether this host accepts a pasted GitHub token (`githubLoginWithToken`)
   * and understands `cancelDeviceLogin` with `provider: "github"`. OPT-IN:
   * absent/false = the remote hides the token path entirely and does not send
   * the GitHub cancel, because an older host drops the first in silence and
   * misreads the second as `grok`.
   */
  remoteGithubToken?: boolean;
  /**
   * Whether this host accepts Rewind and Edit from a remote. OPT-IN:
   * absent/false = the browser hides both controls rather than offering
   * buttons an older host drops in silence. See HOST_CAPABILITIES.
   */
  remoteRewind?: boolean;
  /** Backend steering is wired on this host. Absent/false hides remote Steer. */
  remoteSteering?: boolean;
  /** The host refuses queued Steer while an agent question awaits an answer. */
  steerQueuedWaitsForQuestion?: boolean;
  /** This remote connection can change the host's Steer by default setting. */
  remoteSteerByDefault?: boolean;
  /**
   * `newSession.draftId` is answered with `composerDraftSession`. Absent/false
   * = the client binds a New's composer on the first identity frame instead.
   */
  composerDraftSession?: boolean;
  /**
   * That reply arrives only once the New's conversation is bound to the view.
   * Absent/false = Send does not wait for it.
   */
  composerDraftSessionBound?: boolean;
  /**
   * Whether a remote may sign an agent OUT on this host.
   *
   * OPT-IN, and set only where the host IS a cloud environment. `logout` is
   * host-local everywhere else because it revokes a credential every surface on
   * that machine shares, and a phone must not be able to do that to somebody's
   * desk. A cloud environment has no other surface — the remote is the only way
   * in — so a credential you could grant and never revoke would be the worse
   * answer. Field presence, never a version check: a host that does not send it
   * keeps the read-only row.
   */
  remoteAgentSignOut?: boolean;
  /**
   * Settings → Connectors. OPT-IN: absent/false = hide the nav row and keep
   * the page unreachable. Desktop and VS Code set true; remotes inherit the
   * desk machine's capabilities. The webview still keys on this field so an
   * older host that never sent it keeps the page hidden.
   */
  mcpSettings?: boolean;
  /**
   * Whether generated media is served with honest byte-range responses. This
   * is opt-in: hosts without this capability must keep generated videos lazy.
   */
  servesMediaRanges?: boolean;
  /**
   * Gear → Move view. Opt-out: absent/true = show (older VS Code hosts never
   * sent this flag but always supported the control); false = hide (desktop).
   */
  relocateView?: boolean;
  /**
   * Whether gear → Move view may offer "To Secondary Side Bar". Same opt-out
   * polarity as relocateView, and for the same reason: every extension built
   * before Cursor refused that container sends nothing here and had one.
   * False swaps the two panel destinations for edge-explicit ones.
   */
  secondarySideBar?: boolean;
  /**
   * Show the empty-state hint pointing at the editor's own move-view picker.
   * OPT-IN — absent/false = no hint. Decided entirely by the host: it is true
   * only where the secondary side bar was refused AND the user has not yet
   * opened that picker from anywhere.
   */
  moveViewHint?: boolean;
  /**
   * Gear → Show extension logs. Same opt-out polarity as relocateView —
   * absent/true = show; false = hide (desktop logs to stdout only).
   */
  showOutput?: boolean;
  /**
   * Gear → Toggle Developer Tools. OPT-IN: absent/false = hide. Unpackaged
   * desktop only — never offered on VS Code or packaged builds.
   */
  toggleDevTools?: boolean;
  /**
   * Whether a generated-image click opens a host editor tab (`openFile`).
   * Opt-out: absent/true = yes (older VS Code hosts never sent this flag but
   * always opened editors); false = no editor — the webview uses the in-app
   * lightbox instead (desktop). Remote clients force the lightbox regardless
   * of this flag: the capabilities a phone receives are the desk machine's.
   */
  openInEditor?: boolean;
  /**
   * Whether generated-video hover actions may reveal the file in the host's
   * file manager. OPT-IN: absent/false keeps the existing open-file action.
   */
  showInFolder?: boolean;
  /**
   * Whether this host captures a per-turn git baseline and emits
   * `turnDiffBaseline`, so a turn's merged file diff can be opened from the
   * summary card. OPT-IN: absent/false = the host predates the baseline, and
   * the card keeps its original behaviour of revealing the tool call that made
   * the edit. Present = the host does keep baselines, so a card WITHOUT one is
   * a turn whose baseline is gone (the map is in memory and dies with the
   * window) and the card says so instead of offering a diff it cannot show.
   *
   * A remote is the whole reason this flag exists: it is served the current
   * client against whatever extension its desk has installed, and the two
   * absences — "your host is old" and "your session reloaded" — need
   * different words on screen.
   */
  turnDiffBaselines?: boolean;
  recentSessionSearch?: true;
  /**
   * Open View-all text and proposed diffs in the shared in-app preview
   * overlay instead of a host editor or bare window. OPT-IN: absent/false
   * keeps the current path (VS Code tabs, older desktop windows, remote
   * inline expand). Desktop advertises this; remotes never receive it.
   */
  previewInApp?: boolean;
  /**
   * Gear → Settings opens a VS Code editor-area tab instead of the
   * in-page overlay. OPT-IN: absent/false = overlay (desktop, remote, older
   * hosts). Remotes never receive it — a phone cannot open a desk editor tab.
   */
  settingsEditor?: boolean;
  /**
   * The rail's "add project folder" control. OPT-IN, unlike the two above:
   * absent/false = hide. A host that never sent it cannot open a folder picker,
   * and VS Code deliberately does not — its workspace is VS Code's to manage.
   */
  addProjectFolder?: boolean;
  /** May this surface take a project back OUT of the list?
   *  Separate from addProjectFolder on purpose: that one answers "is the
   *  native picker here", which is false on every remote, and Hide rode on it
   *  until create/clone made it true on remotes and produced a control that
   *  rendered, posted, and was dropped in silence. */
  removeProjectFolder?: boolean;
  /**
   * Add project can also MAKE one: a typed name becomes a folder in the host's
   * project root. OPT-IN — absent/false means the menu offers only the folder
   * picker, which is what every host before this shipped.
   */
  createProject?: boolean;
  /**
   * …and clone one: a repository URL becomes a checkout in the same root.
   * Independent of {@link createProject} so a host can offer one without the
   * other. OPT-IN; absent/false hides the entry entirely.
   */
  cloneProject?: boolean;
  /**
   * `queueSend` / `queuedSends` carry per-item attachments. OPT-IN: absent/false
   * = the webview posts text-only `queueSend` (and refuses to queue when the
   * composer holds a chip — everything or nothing). Older hosts omit the field
   * and would ignore extra `chips` / `queued` keys.
   */
  queueSendChips?: boolean;
  chatMentions?: true;
  queueSubmit?: true;
  /** Paste replies carry preview ids. A submission may require all requested chips. */
  imageReceipts?: boolean;
  /** removeChip can release a private restore without affecting the shared draft. */
  removeRestoredChip?: boolean;
  /** A busy setEffort can be saved without touching the running prompt. */
  nextTurnEffort?: boolean;
};

/** One host-owned queued follow-up. `chips` omitted means none. */
export type QueuedSend = {
  text: string;
  chips?: FileChip[];
  id?: string;
  admitted?: true;
  legacy?: true;
};

type ProjectImportRow = import("./project-import").ProjectImportCandidate & { id: string };

export interface BackgroundCommand {
  toolCallId: string;
  status: "running" | "finished" | "failed" | "stopped" | "unavailable";
  elapsedMs: number;
  command?: string;
  purpose?: string;
  exitCode?: number;
  stopToken?: string;
}

export type HostMsg =
  | { type: "alertResolved"; ref: string; sessionId?: string; cwd?: string; repoCwd?: string }
  | { type: "cloudHostUpdateState"; installed: string | null; latest: string | null;
      state: "current" | "available" | "queued" | "updating" | "failed"; mandatory?: true; error?: string;
      /** Personal servers always wait for idle, including explicit requests. */
      server?: true;
      /** Presence advertises Update now. When actionable, null means idle. */
      busyReason?: string | null }
  | ({ type: "providerConfigContent"; requestId?: string; provider: "grok" | "codex" | "claude"; relPath: string;
      /** On a miss, path presence opts into create-on-save. Older hosts omit it. */
      absPath?: string; text?: string; stamp?: { mtimeMs: number; size: number } }
      & import("./remote-files").RemoteProjectFileWire)
  | ({ type: "providerConfigWriteResult"; requestId?: string; provider: "grok" | "codex" | "claude"; relPath: string }
      & ({ ok: true; stamp: { mtimeMs: number; size: number } } | { ok: false; reason: string }))
  | { type: "initialState"; effort: string; cwd: string; useCtrlEnter: boolean; extVersion: string; showThinking: boolean; expandCommandOutputs: boolean; steerByDefault: boolean; promptNav: boolean; /** Defaults to visible for Coding. */ showTurnDiffSummary?: boolean; /** Absent on older hosts means collapsed. */ expandDiffCard?: boolean; /** Present when this host sends turn durations. */ showTurnDuration?: boolean; soundNotifications: boolean; processingSound: boolean; inputNeededSound: boolean; readRepliesAloud: boolean; /** Global "Use this app for" — absent on older hosts means Knowledge work. */ appPurpose?: "knowledge" | "coding";
      skillPacks?: SkillPackStatus;
      helperApprovals?: HelperApprovalStatus;
      /** Present while this computer still offers first-chat setup. */
      chatSetup?: { worktreesEnabled: boolean; worktreesAvailable: boolean; required?: true; reportActivity?: true };
      restoreSession?: { id: string; cwd?: string; repoCwd: string };
      /** Present on hosts that accept the remote worktree switch. */
      worktreesEnabled?: boolean;
      /** VS Code language id for command View all, from the host shell dialect.
       *  Absent on older hosts — View all then omits language. */
      commandLanguage?: string;
      /** Present when this host can show desk alerts. */
      deskAlerts?: boolean;
      autoCompactSettings?: AutoCompactSettings;
      museSettings?: MuseSettings;
      museSandboxUnavailable?: boolean;
      /** Which GUI is on the other end. A phone is looking at neither the
       *  extension nor the desktop app, so it cannot infer this, and its
       *  About page has to name what it is connected to. Optional and
       *  additive: absent means an older host, and the page keeps the local
       *  panel rather than inventing an answer. */
      hostKind?: "extension" | "desktop";
      /** The desk machine's display name — the same string the device list
       *  shows, so "Connected to" names something the user recognises. */
      hostName?: string;
      /** Product telemetry opt-out. Absent on older hosts; remotes treat that
       *  as unknown and show the explanation without an on/off claim. */
      telemetryEnabled?: boolean;
      /**
       * Settings → General "Thumbs feedback to SpaceXAI" (`grok.thumbsFeedback`).
       * Default off. Absent on older hosts — the webview must not invent thumbs
       * from this field; `feedbackAvailability` remains the affordance gate.
       */
      thumbsFeedback?: boolean;
      /**
       * Whether this machine can keep the app in a tray when the window closes
       * (#174) — desktop app on Windows or Linux, and nothing else. The settings
       * row keys its visibility off this rather than off `isDesktop`, because a
       * macOS desktop already keeps the app alive without one and a cloud
       * machine has no tray at all.
       *
       * Absent on older hosts, which is read as "no": a switch that posts a
       * message the host has never heard of is worse than no switch.
       */
      traySupported?: boolean;
      /** Current value of `grok.desktop.tray`. Only meaningful beside
       *  `traySupported`. */
      desktopTray?: boolean;
      capabilities: HostUiCapabilities }
  /** Live retraction of `capabilities.moveViewHint`, sent the moment the user
   *  opens the host's move-view picker. `initialState` is not re-sent on a
   *  session swap, so without this the webview keeps a stale true and rebuilds
   *  the hint the user has already acted on. */
  | { type: "moveViewHint"; value: boolean }
  /**
   * Facts the empty-state tip pool needs and the client cannot observe itself,
   * plus the tips the user is done with.
   *
   * Everything else the pool reads — connected agents, app purpose, read-aloud,
   * voice, whether this machine is linked — already reaches the chat client on
   * its own. Routines and connectors do NOT: only the settings surface asks for
   * those, so a chat client that has never opened Settings would otherwise
   * advertise routines to someone running twenty of them. Counts, never
   * contents: the tip only needs to know whether the number is zero.
   *
   * Additive. An older host sends no frame at all, and the client suppresses
   * the two count-dependent tips rather than reading an absent count as zero.
   */
  | {
      type: "welcomeTips";
      routineCount: number;
      connectorCount: number;
      dismissed: string[];
      /**
       * Tips that have already had their turn today, in the HOST's timezone.
       * Additive: an older host omits it and the pool behaves as it did before
       * the once-a-day rule existed.
       */
      shownToday?: string[];
    }
  | { type: "starPrompt"; id: string; phase: "check" | "close" }
  | { type: "starPrompt"; id: string; phase: "offer"; login?: string }
  | { type: "starPrompt"; id: string; phase: "thanks"; login: string }
  /**
   * State of the Add project form: where new projects go, and how the last
   * attempt went.
   *
   * One frame for both ways in (a typed name, a cloned URL) because they are
   * the same form with a different field, and splitting them would be two
   * registries to keep in step for no gain.
   *
   * `root` is the DISPLAY form (`~/Grok Build`), never a home path — the client
   * only needs it to show where the folder will land, and a remote has no
   * business learning the desk's home directory. Nothing here carries the
   * created path either: the repo catalog delivers that, already filtered to
   * what the receiving client may reach.
   */
  | {
      type: "projectSetup";
      root: string;
      /** In flight — the form disables and says what it is doing. */
      busy?: "new" | "clone";
      /** Why the last attempt failed. Absent means nothing has gone wrong. */
      error?: string;
      /**
       * A next step we can take FOR them rather than describe. Only ever set
       * for github.com, because `gh auth login` cannot help a GitLab failure.
       */
      fix?: "install-gh" | "auth-gh";
      /** The command `install-gh` would run, so the copy can name it. */
      fixCommand?: string;
      /** A project was actually made — the form closes on this, not on silence. */
      done?: boolean;
      /**
       * Headless GitHub CLI sign-in, shown only inside the clone form.
       * Additive: an older client ignores it and renders the form as before.
       */
      github?: ProjectSetupGithub;
      /**
       * The derived folder name was already taken. Additive: the form then
       * asks for a different name rather than failing the clone as a dead end.
       */
      collision?: string;
    }
  /**
   * GitHub connection for Settings and the clone picker. Additive: an older
   * client ignores it. Never carries a token.
   */
  | { type: "githubState"; github: GithubState }
  /**
   * One page of repositories for the clone combobox. Fetched on form open,
   * filtered on the client — a keystroke must not cross the relay.
   */
  | { type: "githubRepos"; repos: GithubRepoView[]; truncated?: boolean; error?: string }
  /** Connected agents plus host-observed, view-only version facts. Version
   * fields are additive so an older host/client keeps the connection UI.
   * `needsLogin` is the account that is still configured but answered an
   * auth-shaped failure: every affordance that would otherwise imply it works
   * (a selectable model row, a silently empty history) becomes the same sign-in
   * action the connect flow uses.
   * `checking` is a re-observation in flight (Settings → Providers Refresh). It
   * is the ONLY source of that spinner: a client must never latch it locally,
   * or an older host that ignores `refreshProviders` would spin forever.
   * `keepsCliSignIn`: this host's `logout` only disconnects and leaves the
   * agent CLI signed in, so the button reads Disconnect. Absent = the host
   * clears the CLI's credentials (a cloud environment, or a host older than
   * #203), and the button keeps reading Sign out. */
  | { type: "providerState"; providers: { id: AcpProvider; connected: boolean; unavailableReason?: string; needsLogin?: boolean; keepsCliSignIn?: boolean; cliFound?: boolean; cliVersion?: string; adapterVersion?: string; latestCliVersion?: string; updateAvailable?: boolean; cliUpdate?: { status: "idle" | "running" | "succeeded" | "failed"; message?: string };
      /** Antigravity only: how it is signed in, and which ways have something
       *  stored on the machine. Never the key itself. Additive. */
      keySource?: "environment" | "saved"; signInMethod?: "google" | "api-key"; savedSignIns?: ("google" | "api-key")[];
      /** Supports remote managed install and write-only API-key setup. Absent on old hosts. */
      remoteSetup?: boolean;
      /** Antigravity: a local browser sign-in may be started on this host. */
      googleSignIn?: boolean;
      /** Antigravity CLI availability, version and install progress. Absent on older hosts. */
      agyCli?: { installed: boolean; version?: string; installing?: boolean; reason?: string };
      /** Vibe managed installation and ACP sign-in, advertised together. */
      vibeCli?: { installed: boolean; size?: number; progress?: { phase: "downloading" | "verifying" | "installing" | "idle"; receivedBytes?: number; totalBytes?: number; reason?: string } };
      signOutAvailable?: boolean;
      /** Resolved new-chat mode from this host's Antigravity catalog. */
      agyDefaultMode?: "agent" | "auto" | "acceptEdits" | "yolo";
      /** Cloud Antigravity: Google sign-in from a phone through paste-code login (`agy acp --login`). */
      googleSignInPaste?: boolean;
      /** AFK-managed connectors for providers that did not have them on older hosts. */
      clientMcp?: true;
      /** Muse's new-chat default and the choices this host currently offers. */
      museApproval?: { mode: MuseDefaultMode; modes: MuseDefaultMode[]; autoReviewUnsandboxed?: true } }[]; checking?: boolean; providerContinuation?: true; vibeContinuation?: true }
  /** Grok's grok.com + user-level MCP inventory (`_x.ai/mcp/list`; project-file
   *  servers omitted). The desk keeps launch recipes and `configFile`; remotes
   *  receive `projectMcpServerForRemote` (page fields only — no `tag`).
   *  Config-file editing stays desk-only. */
  | { type: "mcpServers"; servers: McpServerView[]; loading?: boolean; error?: string; warning: string }
  /** Machine-global, secret-free inventory. Presence of remoteConnect enables
   *  remote key writes and OAuth; older hosts omit it. */
  | { type: "mcpConnectors"; connectors: ConnectorView[]; remoteConnect?: true }
  /** Device-global consent link, replayed on reconnect. attemptId guards stale completion frames. */
  | { type: "mcpConnectorAuthorization"; id: string; attemptId: string; status: "waiting" | "finished"; url?: string; error?: string }
  /**
   * The Routines page, whole. Carries its own pickers rather than leaning on
   * the chat state, because the VS Code settings TAB loads settings.js and
   * nothing else — and because `projects` is then filtered by the same
   * authorization pass that filters `entries`, so a remote cannot be offered a
   * project it may not reach.
   *
   * `error` is the last save/delete refusal, cleared by the next successful
   * write. Folded in here rather than given its own type, matching `mcpServers`.
   */
  | {
      type: "routines";
      entries: RoutineView[];
      projects: RoutineProjectOption[];
      models: RoutineModelOption[];
      error?: string;
      errorId?: string;
    }
  | { type: "codexInstallProgress"; phase: "downloading" | "verifying" | "installing" | "idle"; receivedBytes?: number; totalBytes?: number; reason?: string }
  /** Shared by current CLI installers and older host builds. */
  | { type: "agyInstallProgress"; provider?: "agy" | "deepseek"; phase: "downloading" | "verifying" | "installing" | "idle"; receivedBytes?: number; totalBytes?: number; reason?: string }
  /** Plan picker gate. `recheckable` means the version probe failed (not a
   *  verified-old CLI) — the row stays clickable so a later pick re-probes. */
  | { type: "planModeAvailability"; available: boolean; reason?: string; recheckable?: boolean }
  | { type: "showThinking"; value: boolean }
  /** Live update of the global app-purpose preference (Knowledge work / Coding). */
  | { type: "appPurpose"; value: "knowledge" | "coding" }
  | { type: "skillPacks"; value: SkillPackStatus }
  | { type: "helperApprovals"; value: HelperApprovalStatus }
  /** Device-wide dismissal. The submitting remote alone can receive its browser-local detail change. */
  | { type: "chatSetupComplete"; expandDiffCard?: boolean }
  | {
      type: "projectImportOffer";
      offer: null | {
        id: string;
        mode: "first" | "later";
        reviewing: boolean;
        firstRunCardClosed?: true;
        projects: ProjectImportRow[];
      };
      recent?: null | { id: string; count: number; projects?: ProjectImportRow[] };
    }
  | { type: "worktreesEnabled"; value: boolean }
  | { type: "managedWorktreeSettings"; enabled: boolean; branchPrefix: string; entries?: ManagedWorktreeSummary[];
      error?: string; workspaceTrust?: "available" | "copied" | "failed" }
  | { type: "remoteManagedWorktreeList"; requestId: number; entries?: { id: string; project: string; branch: string; hasChanges: boolean | null }[];
      error?: "list-failed" | "remove-failed" | "has-changes" | "in-use" }
  | ({ type: "desktopWorktreeState"; sessionId: string } & (
      | { state: "options"; canChoose: boolean; canContinue: boolean; where: "project" | "worktree"; managed: boolean; canEnable?: boolean; worktree?: WorktreeDisplayInfo; remoteOptions?: true; remoteFileCwd?: string | null }
      | { state: "preparing" | "checkingOut" | "copyingFiles" }
      | { state: "starting"; cancellable?: true; waitingForWindow?: true }
      | { state: "done"; sent?: true; windowStatus?: string; targetSessionId?: string }
      | { state: "files"; files: string[] }
      | { state: "missing"; canRecreate: boolean }
      | { state: "failed"; text: string }
    ))
  // grok.soundNotifications — live toggle for the turn-complete/error sound (#59).
  | { type: "soundNotifications"; value: boolean }
  | { type: "processingSound"; value: boolean }
  | { type: "inputNeededSound"; value: boolean }
  | { type: "deskAlerts"; value: boolean }
  // grok.readRepliesAloud — local VS Code speech-synthesis preference.
  | { type: "readRepliesAloud"; value: boolean }
  | { type: "summarizeRepliesAloud"; value: boolean }
  | { type: "speechSummary"; requestId: number; text: string }
  | { type: "moveComposerCaret"; direction: "forward" | "previousLine" }
  // Device linking, handoff readiness and presence for the desk's remote button.
  // Local-webview chrome — never mirrored to remotes.
  | { type: "remoteStatus"; linked: boolean; handoffReady?: boolean; viewerCount?: number; heldElsewhere?: boolean }
  | { type: "showRemoteHandoff"; source: RemoteHandoffSource; sessionId?: string; repoCwd?: string; explain?: boolean }
  | { type: "remoteHandoff"; requestId: number; url?: string; qrSvg?: string; title: string }
  /**
   * The connection carrying this webview's messages ended, and a new one is up.
   *
   * Sent by the RELAY's page shell, which is what plays host on a remote and
   * already speaks `hostNotice` and `error` from that position. A local host
   * never sends it: a desk webview has no socket to lose, and reloading it
   * rebuilds everything anyway. It is declared here because the contract is
   * "what a webview may receive", and a type that arrives undeclared is exactly
   * the drift `isKnownHostMessage` exists to catch.
   *
   * The webview cannot work this out for itself, and used to try: it read a
   * second `initialState` as proof the connection had died, which is wrong in
   * both directions — a session swap produces one with no socket trouble at
   * all, and a suspended cloud machine can be gone a minute before one arrives.
   * Capability by arrival, as everywhere else: no frame, old behaviour.
   */
  | { type: "hostReachable" }
  /**
   * The same shell, reporting the link's STATE rather than commanding a
   * re-read. `hostReachable` above is a command — the webview answers it by
   * abandoning every in-flight file request and re-running `git status` for
   * whatever is on screen — so it may only fire when the connection actually
   * came back from a held state. A page that also wants to say "still waking",
   * "still offline", "back but not restored yet" needs a message that costs
   * nothing to receive, and this is it.
   *
   * `link.connection` counts the shell's sockets. A request posted over an
   * earlier one can never be answered: replies are addressed to the client id
   * that asked, and a reconnect is issued a new one.
   */
  | {
    type: "hostLink";
    link: { reachable: boolean; phase: string; since: number; restored: boolean; connection: number };
  }
  | { type: "fontScale"; value: number }
  | { type: "grokUpdateStatus"; current?: string | null; latest?: string | null; updateAvailable?: boolean; policy?: unknown; error?: string }
  /** Desktop app update notice (manual download page). Host-local; VS Code
   *  never sends this. Capability = frame arrived; no host flag. Fallback when
   *  the in-app updater cannot check or download. */
  | { type: "updateAvailable"; version: string; url: string }
  /** Desktop in-app update is downloaded and waiting for restart. Host-local. */
  | { type: "updateReady"; version: string }
  | { type: "initialized"; info: { cliPath: string; cwd: string; version: string | null; provider?: AcpProvider; steeringSupported?: boolean; init: { protocolVersion?: unknown } } }
  | { type: "cliUpdating" }
  | { type: "startupStatus"; provider: AcpProvider; stage: "updating" | "starting" | "opening" | "loading" | null; elapsedMs: number; detail?: string; messageCount?: number;
      /** Rising per host (clock-seeded). A client drops a frame older than one it handled; snapshots omit it. */
      seq?: number }
  // `worktree` gates the gear's Apply/Remove worktree items to worktree sessions.
  | { type: "session"; sessionId: string; models: ModelInfo[]; currentModelId: string | undefined; worktree?: boolean; provider?: AcpProvider; museAgentMessaging?: true; deepseekAgentMessaging?: true; imageAttachments?: true; vibeTrust?: VibeTrustOffer; vibeRewind?: true }
  // A new chat's agent, model and effort before its agent has started, so the
  // composer shows the chat being opened. `session` replaces it once the agent is up.
  // A client that does not know it keeps the previous chat's footer until then.
  | { type: "sessionTarget"; provider: AcpProvider; modelId?: string; effort?: string }
  // An empty chat whose agent could not start has no `session` frame. This
  // carries what the other connected agents offer, so one can still be picked.
  | { type: "otherAgentModels"; models: ModelInfo[]; provider?: AcpProvider }
  // The focused conversation's display name, using the same precedence as a
  // history row. It is separate from `sessions` because VS Code does not keep
  // that browser-only list populated while the history popover is closed.
  // `repoCwd` is the PROJECT this conversation belongs to, which is not always
  // its `cwd`: a worktree session runs in an isolated checkout that is
  // deliberately not a catalog row, so a client resolving the label from `cwd`
  // alone falls back to that directory's leaf — and if the leaf happens to match
  // another project's name, it presents one project's conversation as another's.
  // Optional and additive: a client that never sees it keeps its old fallback.
  // `newChat`: a conversation not started yet (no turns, no name of its own,
  // no inherited conversation context). Only such a chat offers to start in another
  // project; an Antigravity fork is empty too but named and carries its context.
  | { type: "sessionName"; sessionId: string; name: string; cwd: string; repoCwd?: string; turnForkSupported?: boolean; wholeForkSupported?: true;
      hasHistory?: true; newChat?: boolean; draftKey?: string; provider?: AcpProvider; continuedFrom?: { id: string; title: string };
      continuedIn?: { id: string; title: string; latestId?: string } }
  | { type: "sessionGoal"; sessionId: string; goal: SessionGoal | null }
  | { type: "composerDraftSession"; draftId: string; sessionId: string }
  | { type: "contextWindowSelection"; selection: ContextWindowSelection }
  // `effort`: the level the session runs at after the switch ("" when the
  // agent reports none). Older hosts send no effort.
  | { type: "modelChanged"; modelId: string; effort?: string; nextEffort?: string; imageAttachments?: true }
  | { type: "modelPins"; pins: readonly ModelPin[] }
  // `modes` is the set this session offers. Absent on an older host: the page
  // keeps its previous rule (Muse's button hidden, Codex without Plan).
  // Muse's native-id advertisement (three on cloud, four on desk) gates its names and new setMode values;
  // disabledModes adds launch restrictions without removing the choices.
  | { type: "modeChanged"; deepseekHarness?: "default" | "minimal"; deepseekShellUnsandboxed?: boolean; deepseekHarnessLocked?: boolean; deepseekHarnessContext?: { sessionId: string; modelId?: string; generation: number }; modeId: string; modes?: ModeId[]; disabledModes?: Partial<Record<ModeId, string>>; autoReviewUnsandboxed?: true }
  | { type: "openModePopover" }
  | { type: "voiceState"; status: "listening" | "transcribing" | "idle"; backend?: "muse" }
  | { type: "voiceConfigured"; value: boolean; sendPhrase?: string; keyterms?: string[]; backendState?: VoiceBackendState }
  /** Live `grok.telemetry.enabled` so the settings surface stays in sync. */
  | { type: "telemetryEnabled"; value: boolean }
  /** Live `grok.thumbsFeedback` so the settings surface stays in sync. */
  | { type: "thumbsFeedback"; value: boolean }
  | { type: "voicePartial"; text: string }
  | { type: "voiceSubmit"; text: string }
  | { type: "voiceTranscript"; text: string; send?: boolean }
  | { type: "voiceError" }
  | { type: "chips"; chips: FileChip[]; attachmentWarning?: string; failedPreviewId?: string }
  | { type: "pasteTextSettled"; pasteId: string; attached?: true }
  | { type: "commandsUpdate"; commands: unknown[]; steeringOwner?: "muse" | "agy" }
  // Reply to the webview's `mentionQuery` (the composer's `@` file popover):
  // workspace-relative paths (forward slashes), ranked by src/mention.ts. The
  // echoed `query` lets the webview drop stale replies after further typing.
  | { type: "mentionResults"; query: string; files: string[]; chats?: ChatMentionRow[]; chatQueryId?: number; historyPending?: true }
  /**
   * Answer to `listProjectDir` (remote file browse). `cwd` echoes the scoped
   * root; `relPath` is the listed directory ("" = repo root). No absolute host
   * paths — only workspace-relative entry paths.
   */
  | {
      type: "projectDirListing";
      requestId?: string;
      cwd: string;
      relPath: string;
      ok: true;
      entries: Array<{ name: string; kind: "file" | "dir"; relPath: string }>;
      truncated: boolean;
    }
  | { type: "projectDirListing"; requestId?: string; cwd: string; relPath: string; ok: false; reason: string }
  /**
   * Answer to `readProjectFile`. Preview kinds match desktop `classifyFilePreview`
   * (markdown/json/image/text); binary / external / oversize fail with `ok:false`.
   * Caps: {@link FILE_PREVIEW_MAX_BYTES} / {@link FILE_PREVIEW_MAX_IMAGE_BYTES}
   * in `src/file-tree.ts`.
   *
   * When the host advertises `editProjectFiles`, text kinds also carry `stamp`
   * + `absPath` so a later save can prove identity (same file) and version
   * (mtime+size). Image previews never include those fields.
   */
  | {
      type: "projectFileContent";
      requestId?: string;
      cwd: string;
      relPath: string;
      ok: true;
      kind: "markdown" | "json" | "image" | "text" | "env";
      env?: import("./env-file-request").EnvListing;
      text?: string;
      dataUrl?: string;
      pretty?: boolean;
      /** The JSON pretty-printer actually CHANGED the text, so line numbers
       *  here do not describe the file on disk. `pretty` only says it ran. */
      reformatted?: boolean;
      /** Present for editable text when host advertises edit — mtime+size. */
      stamp?: { mtimeMs: number; size: number };
      /**
       * Absolute path this content was read at. Sent only with edit capability
       * so the save can refuse a cross-project relPath collision (see
       * `writeTreeFile` expectedAbsPath). Round-trip only — never displayed.
       */
      absPath?: string;
    }
  | { type: "projectFileContent"; requestId?: string; cwd: string; relPath: string; ok: false; reason: string }
  | ({ type: "envEntryChanged"; requestId: string; cwd: string; relPath: string } & (
      { ok: true; env: import("./env-file-request").EnvListing } | { ok: false; reason: string }))
  | ({ type: "envEntryValue"; requestId: string; cwd: string; relPath: string } & (
      { ok: true; value: string } | { ok: false; reason: string }))
  /**
   * Answer to `writeProjectFile`. Success returns the new stamp so the client
   * can keep editing without re-reading. Failure reasons mirror `writeTreeFile`
   * (`changed`, `workspace changed`, containment, etc.).
   */
  | {
      type: "projectFileWriteResult";
      requestId?: string;
      cwd: string;
      relPath: string;
      ok: true;
      stamp: { mtimeMs: number; size: number };
    }
  | {
      type: "projectFileWriteResult";
      requestId?: string;
      cwd: string;
      relPath: string;
      ok: false;
      reason: string;
    }
  /**
   * Answer to `gitStatus` — everything the Changes view needs to say whether
   * the work is safe. `cwd` echoes the scoped root so a client with two tabs
   * can drop an answer meant for the other one.
   *
   * `ok:false` is an ORDINARY answer, not an error: a directory with no git in
   * it, or no repository, is a perfectly normal project. `kind` says which, so
   * the client can hide the view rather than paint a failure.
   */
  | {
      type: "gitStatusResult";
      requestId?: string;
      cwd: string;
      ok: true;
      snapshot: GitStatusSnapshotWire;
      /** A run is in flight for this repository; controls stay disabled. */
      busy?: boolean;
    }
  | {
      type: "gitStatusResult";
      requestId?: string;
      cwd: string;
      ok: false;
      kind: "no-git" | "not-a-repo" | "failed";
      reason: string;
    }
  | ({ type: "gitPullRequestResult"; action: "read" | "create"; requestId: string; cwd: string } & PullRequestResult)
  /**
   * Answer to `gitFileDiff` — one file's unified patch, rendered by the client.
   * `truncated` means the patch was cut at the host's cap and the view says so
   * rather than showing a silently short diff.
   */
  | {
      type: "gitFileDiffResult";
      requestId?: string;
      cwd: string;
      path: string;
      ok: true;
      patch: string;
      truncated: boolean;
      untracked: boolean;
    }
  | { type: "gitFileDiffResult"; requestId?: string; cwd: string; path: string; ok: false; reason: string }
  /** Host-owned turn identity, emitted immediately after agentStart. No ref on the wire. */
  | { type: "turnDiffBaseline"; turnId: string; cwd: string; repoRoot?: string }
  | { type: "turnFileDiffResult"; requestId: string; turnId: string; cwd: string; path: string; ok: true; patch: string; truncated: boolean }
  | { type: "turnFileDiffResult"; requestId: string; turnId: string; cwd: string; path: string; ok: false; reason: string }
  /**
   * Answer to `gitRun`. On success the fresh snapshot comes back in the same
   * message, so the list cannot briefly show the state that was just committed.
   *
   * On failure `reason` is a sentence with a next move in it and `detail` is
   * git's own stderr, shown underneath. Both, never one: the sentence alone
   * hides what happened, and stderr alone tells a person nothing to do.
   */
  | {
      type: "gitRunResult";
      requestId?: string;
      cwd: string;
      op: "commit" | "push" | "newBranch" | "revertFile";
      ok: true;
      snapshot: GitStatusSnapshotWire;
    }
  | {
      type: "gitRunResult";
      requestId?: string;
      cwd: string;
      op: "commit" | "push" | "newBranch" | "revertFile";
      ok: false;
      reason: string;
      detail?: string;
      /** The snapshot after the failure, when it could still be read. */
      snapshot?: GitStatusSnapshotWire;
    }
  /** `steer` marks a mid-turn interjection (#52). It paints a user bubble but is
   *  NOT a prompt and gets no rewind point, so the bubble must not consume a
   *  rewind index — see refreshUserRewindButtons. */
  | { type: "userMessage"; text: string; timestampMs?: number; chips?: FileChip[]; steer?: boolean; submissionId?: string; contributionIds?: string[]; forkBefore?: string; vibeMessageId?: string;
      correctionId?: string; steerUncertain?: true; stopAndSend?: true }
  | ({ type: "steerPreview"; correctionId: string } & ({ text: string; chips: FileChip[]; contributionIds?: string[]; remove?: never } | { remove: true }))
  | { type: "agentStart" }
  | { type: "thoughtChunk"; text: string }
  /** agentMessageId groups prose chunks independently of the fork-point messageId. */
  | { type: "messageChunk"; text: string; agentMessageId?: string; messageId?: string; forkPoint?: string; timestampMs?: number; promptTimestampMs?: number }
  | { type: "forkPointsCleared" }
  | { type: "media"; media: string; src?: string; url?: string; mimeType?: string; path?: string; fullId?: string; toolCallId?: string }
  | {
      type: "userMessageChunk";
      vibeMessageId?: string;
      text: string;
      startsMessage?: true;
      forkBefore?: string;
      timestampMs?: number;
      images?: Array<{ imageIndex: number; path?: string; previewSrc?: string; fullId?: string }>;
    }
  /** Answer to {@link WebviewMsg} `requestImageFull`. Sent only to the tab that
   *  asked; `src` absent means the source is gone (swept, or deleted). */
  | { type: "imageFull"; fullId: string; src?: string }
  /** Original file bytes for device-local clipboard conversion. Unlike imageFull,
   *  these are never resized. An absent src means unavailable, never a thumbnail. */
  | { type: "imageOriginal"; fullId: string; requestId: number; src?: string }
  | { type: "historyReplay"; active: boolean; failed?: true }
  /** Remote reconnect snapshot delivered as one browser event. Updated clients
   *  render every nested message synchronously; older per-message frames remain
   *  valid and continue through their existing handlers. */
  | { type: "historyBatch"; messages: HostMsg[]; droppedUserBubbles?: number }
  | { type: "permissionHistoryQueue"; permissions: unknown[] }
  | { type: "planHistoryQueue"; plans: PlanHistoryItem[] }
  | { type: "toolCall"; call: ToolCallPayload }
  | { type: "toolCallUpdate"; call: ToolCallPayload }
  | { type: "permissionRequest"; req: PermissionRequest }
  | { type: "permissionOptions"; requestId: number | string; options: PermissionRequest["options"] }
  | ({ type: "permissionResolved"; requestId: number | string } & (
      | { optionId: string; outcome?: never }
      | { outcome: "closed"; optionId?: never }
    ))
  | { type: "questionResolved"; requestId: number | string; outcome: "accepted" | "stale" | "closed";
      answers?: Record<string, string>; skipped?: true }
  | { type: "subscriptionUsage"; windows: SubscriptionWindow[]; accountConfirmed?: true; hideWhenEmpty?: true }
  // The host spreads the plan-review snapshot (planPath/planName) into the bare
  // ExitPlanRequest before posting, so the wire shape is wider than acp's type.
  | { type: "exitPlanRequest"; req: ExitPlanRequest & { planPath?: string; planName?: string } }
  | { type: "planResolved"; requestId: number | string; verdict: "approved" | "abandoned" | "rejected" }
  | { type: "questionRequest"; req: QuestionRequest; questionKey?: string }
  | { type: "planNotice"; text: string }
  | { type: "autoCompactNotice"; text: string }
  | { type: "planBlocked"; kind: string; target: string }
  | { type: "promptComplete"; meta: PromptResultMeta }
  // Context occupancy for the donut. `used` is optional so an adapter can
  // deliver `usage_update.size` (the real window) before any occupancy exists.
  // The structured fields are only populated by Grok's `_x.ai/session/info`.
  | {
      type: "contextUsage";
      /** Effective threshold for this run. Null clears a previous prediction. */
      autoCompact?: AutoCompactThreshold | null;
      used?: number;
      window?: number;
      categories?: { label: string; tokens: number; detail?: string }[];
      systemPromptTokens?: number;
      toolDefinitionsTokens?: number;
      toolDefinitionsCount?: number;
      messageTokens?: number;
      freeTokens?: number;
      autoCompactThresholdPercent?: number;
    }
  | { type: "agentReset" }
  // suppressTurnSound is only attached when delivering a live outcome to the other local view.
  | { type: "agentError"; text: string; suppressTurnSound?: true }
  | { type: "agentEnd"; meta?: PromptResultMeta; timestampMs?: number; forkPoint?: string; durationMs?: number; stopped?: boolean; suppressTurnSound?: true; deepseekSubagentsSettled?: true; vibeSubagentsSettled?: true; stopAndSendConfirmed?: true }
  | { type: "exit"; code: number | null }
  | { type: "setBusy"; value: boolean; locked?: boolean }
  | { type: "backgroundCommands"; commands: BackgroundCommand[] }
  | { type: "summarizing" }
  | { type: "sessionContext" }
  // A page unaware of idle previews just clears and waits for the real replay.
  | { type: "clearMessages"; resumeId?: string; preview?: { sessionId: string; messages: HostMsg[]; droppedUserBubbles?: number } }
  // "provider-connected" is the one SUCCESS state here: a re-check that worked
  // used to leave a bare empty session, indistinguishable from nothing having
  // happened. It clears itself when the first message paints.
  // "no-project" is the desktop empty-open-set state: chat cannot start until
  // the user adds a folder. It replaces the baked "Starting" spinner that
  // otherwise never clears (startSession used to return without unlocking).
  // `launched` says the HOST already opened the login terminal, so the panel can
  // show it as done. Without it an automatically opened terminal leaves the
  // button looking untouched, which reads as "press it again".
  // `device` is the headless sign-in, and it is additive on purpose: a remote
  // gets the same `onboarding` panel it always got, plus a URL and a code when
  // the host is running a device-code flow for it. A client that predates the
  // field ignores it and shows the panel exactly as before, which is the right
  // fallback — it still says which agent needs connecting.
  //
  // Only the REMOTE path ever carries it. At a desk the CLI opens the browser
  // itself and a terminal is the better affordance, so nothing changes there.
  | {
      type: "onboarding";
      state: "connect-agent" | "missing-cli" | "auth-required" | "missing-codex" | "codex-login" | "missing-claude" | "claude-login" | "missing-muse" | "muse-login" | "missing-agy" | "agy-login" | "missing-deepseek" | "deepseek-login" | "missing-vibe" | "vibe-login" | "provider-connected" | "no-project";
      platform?: string;
      reason?: string;
      provider?: AcpProvider;
      launched?: boolean;
      deviceWide?: true;
      /** Antigravity: this frame answers a Connect press with the choice of how
       *  to sign in, so the connect dialog opens on it. Additive. */
      agyChoice?: true;
      device?: {
        /** starting: spawned, nothing printed yet. waiting: URL and code are on
         *  screen and the CLI is polling (or, with needsCode, waiting for a
         *  paste). done/failed: terminal. unavailable: this provider has no
         *  flow that works without a terminal. */
        status: "starting" | "waiting" | "verifying" | "done" | "failed" | "unavailable";
        url?: string;
        code?: string;
        /** Paste-code flow: the person pastes back a code. Set from
         *  the plan, not inferred from a missing printed code. Additive. */
        needsCode?: boolean;
        /** The paste was accepted by the sign-in runner; stop offering input. */
        submitted?: boolean;
        /** Said to the person, not logged — a failure or an explanation. */
        message?: string;
        /**
         * Shown BEFORE the sign-in starts, when it is likely to fail for a
         * reason the person can fix in seconds. Codex device-code login is off
         * by default on every account; telling somebody that after a wait and a
         * failure is telling them too late.
         *
         * Cloud environments only — at a desk the browser flow works and this
         * setting never comes up.
         */
        preflight?: { title?: string; reason: string; steps: string[]; url?: string; continueLabel?: string };
        /** Said BESIDE the code: the vendor page carries a phishing warning and
         *  the reader needs to know it is expected before they meet it. */
        note?: string;
      };
    }
  // resumeFailed is additive: a remote resume refusal names the requested id so
  // the browser outbox can fail closed. Older clients ignore the extra field.
  // code is additive too — a harness must not match user-facing `text`.
  // "interrupted-send" is a send abandoned after its userMessage echo.
  // "session-superseded" is a tab that lost (or failed to restore) a
  // conversation another tab now holds — see resumeSession.claim.
  | { type: "error"; text: string; sessionId?: string; resumeFailed?: { id: string }; code?: HostErrorCode; submissionId?: string; deliveryRefused?: true }
  | { type: "hostNotice"; level: "info" | "warning"; text: string }
  // The command palette's Pick Model continues the sidebar's chat in another agent: the sidebar carries
  // its typed text into the new chat, as its own picker does. Local only.
  | { type: "continuationCarry" }
  | { type: "xaiNotification"; update?: unknown }
  // Persisted xAI lifecycle (method _x.ai/session/update): subagent spawn/finish
  // plus replayed turn_completed, whose timestamp finalizes the agent footer.
  // The host can also supply a live background card outside the remote history
  // window. Its tool identity is view state, not a counted transcript event.
  | { type: "subagentUpdate"; update?: unknown; timestampMs?: number; snapshot?: ToolCallPayload; sessionId?: string; liveConfirmation?: true }
  /**
   * Live child-session stream demuxed off the parent ACP stdout (#62).
   * Additive: an older webview that ignores this type loses nothing it has today.
   * Codex also replays child transcripts on cold session/load; Grok does not.
   */
  | { type: "childStream"; childSessionId: string; event: "messageChunk"; text: string }
  | { type: "childStream"; childSessionId: string; event: "thoughtChunk"; text: string }
  | { type: "childStream"; childSessionId: string; event: "userMessageChunk"; text: string }
  | { type: "childStream"; childSessionId: string; event: "toolCall"; call: ToolCallPayload }
  | { type: "childStream"; childSessionId: string; event: "toolCallUpdate"; call: ToolCallPayload }
  // Deep Research / Workflow / Goal progress (P2-10) — normalized from the
  // Grok lifecycle rails and provider-normalized workflow rollups.
  // Cards update in place by `id`; terminal phases stop the live dots.
  // replaceOnly is a live repair hint: never create a card outside the window.
  // Buffered/snapshot frames omit it; older receivers ignore the optional field.
  | { type: "runProgress"; update: RunProgressUpdate; replaceOnly?: boolean }
  // A finished shell command's full text + captured output (#41). Live grok
  // snapshots at terminal/release; session/load hydrates the same message from
  // the replayed tool_call (`commandOutputForToolCall`). This host always
  // states `cancelled` (true = live `commandDone` with no exit; false = not a
  // kill, including hydrated / Claude "exit not reported"). The field stays
  // optional on the wire because older hosts omit it; the client treats
  // absence as that older rule (`exitCode == null` → [Cancelled]), which was
  // correct then — those hosts never emitted replay-hydrated commandOutput.
  // `toolCallId` is always stated on MCP commandOutput (the ACP id the
  // webview joins IN to OUT by). Shell output uses command, with the optional
  // terminalToolCallId for confidently attributed Grok terminals. Older pages
  // ignore that field and keep joining by command.
  // `agentSawCut` is always stated by this host. `true` is a cut the agent
  // already saw (terminal byte cap / CLI `truncated` on a replayed execute).
  // `false` is this host's 100K display cap on an MCP result the provider
  // returned in full. Older hosts omit the field; the client must not
  // attribute that cut either way (do not claim the agent saw it, and do
  // not claim this is display-only).
  | { type: "commandOutput"; command: string; output: string; exitCode: number | null; truncated: boolean; cancelled?: boolean; toolCallId?: string; terminalToolCallId?: string; agentSawCut?: boolean }
  /** Ephemeral replacement tail of a running shell command. Final output uses commandOutput or toolCallUpdate. */
  | { type: "liveCommandOutput"; toolCallId: string; seq: number; output: string }
  // grok.expandCommandOutputs — pre-expand every command's IN/OUT detail.
  | { type: "expandCommandOutputs"; value: boolean }
  // grok.steerByDefault — send-while-busy skips the queue and steers (#52).
  | { type: "steerByDefault"; value: boolean }
  // grok.promptNav — the Previous-prompt button (#150). Desk
  // only: a remote keeps its own per-device preference, so this frame is
  // `host-local` outbound and never crosses the relay.
  | { type: "promptNav"; value: boolean }
  | { type: "autoCompactSettings"; value: AutoCompactSettings }
  | { type: "museSettings"; value: MuseSettings }
  // Host-backed on desk; a remote keeps its own default (host-local outbound).
  | { type: "showTurnDiffSummary"; value: boolean }
  | { type: "expandDiffCard"; value: boolean }
  | { type: "showTurnDuration"; value: boolean }
  // On-demand audit: expand (open:true) / collapse (open:false) EVERY tool group
  // and command IN/OUT box in the focused session at once. Ephemeral (not
  // persisted) — the Command Palette "Grok: Expand/Collapse All Tool Details".
  | { type: "setAllToolDetails"; open: boolean }
  // Move keyboard focus into the composer input (#43) — posted after Send
  // Selection / Send File / @-mention so the user can type a prompt right away.
  // Ephemeral UI action, not session-scoped (goes via `post`, never buffered).
  | { type: "focusInput"; closeSettings?: true }
  /** Open the in-webview find bar (#99). Command Palette + Ctrl/Cmd+F fallback
   *  when the workbench swallows the keystroke inside a WebviewView. Ephemeral
   *  (`post`, never buffered). Host-local — remotes open find from their own ⋯. */
  | { type: "findInSession" }
  /** Put text back in the composer (Edit-and-resend, #56). Posted after the
   *  rewind + reload so it survives the clearMessages/replay that follows.
   *  `draft` marks an automatic restore: existing composer text takes priority. */
  | { type: "restoreComposer"; text: string; chips?: FileChip[]; sessionId?: string; draft?: boolean }
  /** Drop everything after the Nth visible user message (rewind/edit, P2-9).
   *  Replaces the old clearMessages + full reload, which blanked the panel to
   *  the welcome logo and re-rendered the whole conversation. */
  | { type: "truncateMessages"; surviving: number; discardedHelpers?: string[] }
  /** Ask the webview to run its own in-chat confirm dialog and report back.
   *  Used where only the HOST knows whether a confirm is warranted (rewind/edit
   *  reverting files), so the webview can't decide to show `uiConfirm` itself.
   *  `id` correlates the answer; the host awaits a promise keyed on it. */
  | { type: "uiConfirmRequest"; id: string; title: string; body?: string; confirmLabel: string; danger?: boolean }
  | { type: "uiConfirmResolved"; requestId: string }
  | { type: "vibeRewindPreview"; sessionId: string; userBubbleIndex: number; totalUserBubbles: number; text: string; edit: boolean; messageId: string; paths: string[] }
  // Use nextOffset with providerCursor as returned. Grok-only offsets count
  // disk slots, including hidden rows. Total counts confirmed visible rows
  // and can grow as pages load.
  | { type: "sessions"; historyPending?: true; entries: SessionListEntry[]; activeId?: string | null; dots: Record<string, Dot>; offset: number; total: number; hasMore: boolean; nextOffset: number; providerCursor?: { grokOffset: number; codexHighWater?: { updatedAt: number; id: string } }; query: string }
  /** A known conversation was removed. Drop it from every catalog view without
   *  changing the client's active conversation or requesting a fresh list. */
  | { type: "sessionRemoved"; id: string; cwd: string }
  /** The host has a click on conversation `sessionId` and is opening it, so a
   *  renderer stops waiting on its unanswered-click timer. `queued`: it waits
   *  for a load another view started (the row says "opening…"). `failed`: the
   *  open ended without this conversation. An older renderer ignores it. */
  | { type: "sessionOpening"; sessionId: string; queued?: boolean; failed?: boolean }
  /** "Add <label> to Projects?" -- the first send in conversation `sessionId`
   *  whose folder `cwd` is not a project (VS Code hosts). `done` takes it down,
   *  on every view, once anyone answered. An older renderer ignores it. */
  | { type: "projectPrompt"; sessionId: string; cwd: string; label: string; done?: boolean }
  // A preview page for ONE repo, answering `listRepoSessions`. Deliberately a
  // separate frame from `sessions`: that one is the focused history list and
  // owns paging/search/auto-open state, so a sibling repo's rows arriving on it
  // would clobber the list the user is actually reading. `cwd` echoes the scope
  // the host resolved, which is also the capability signal — a client that
  // never sees this frame keeps its single-repo fallback.
  | {
      type: "repoSessions";
      cwd: string;
      entries: SessionListEntry[];
      dots: Record<string, Dot>;
      total: number;
      /** Additive refusal detail. Older clients ignore it and render the empty page. */
      error?: "project-unavailable" | "sessions-unavailable";
    }
  // Every pinned conversation, across ALL repos — the projects rail's Pinned
  // group. Deliberately not per-repo: a pin is only worth anything if it lifts a
  // conversation OUT of the project you would otherwise have to open first, so
  // no repo-scoped frame can answer it. Entries carry their own `cwd`, which is
  // what lets a row name its repo and reopen in the right checkout.
  | { type: "pinnedSessions"; entries: SessionListEntry[]; dots: Record<string, Dot>; pinRequests?: boolean; requestId?: string }
  /** Recent across every folder this host lists: conversations the person sent
   *  something in here, or opened here lately, minus automation, newest first
   *  (buildRecentSessions). Its arrival is what tells a renderer to show this
   *  list as Recent instead of composing one from the project previews; an
   *  older host never sends it. */
  | { type: "recentSessions"; historyPending?: true; entries: SessionListEntry[]; dots: Record<string, Dot> }
  | { type: "recentSessionSearch"; requestId: number; entries: SessionListEntry[]; dots: Record<string, Dot>; done: boolean }
  // `canAddProject` is how the VS Code projects rail learns it may offer "Add
  // project": that view is resolved on its own and gets no `initialState`, so it
  // has no `capabilities` to read. Optional and additive — a client that never
  // sees the field paints no control, which is the safe way round.
  | {
      type: "repos";
      entries: RepoListEntry[];
      selectedCwd: string;
      activeCwd: string;
      canAddProject?: boolean;
      /**
       * The other two ways in, on the same channel and for the same reason.
       * Optional and additive: a rail that never sees them offers the picker
       * alone, which is what it did before there was anything else.
       */
      canCreateProject?: boolean;
      canCloneProject?: boolean;
      /**
       * The folder the EDITOR has open, which since history started following
       * the rail is no longer the same thing as `selectedCwd`. The VS Code rail
       * marks this one "Your IDE" and pins it to the top: you can be working in
       * another project while the window stays where it was, and the rail has to
       * be able to say which is which. Optional and additive — a client that
       * never sees it falls back to the selection, as it did before.
       */
      workspaceCwd?: string;
    }
  // suppressInputNeededSound is only attached to the other local view's copy.
  | { type: "sessionDot"; id: string; dot: Dot; suppressInputNeededSound?: true }
  // Full snapshot of the focused session's host-owned send queue (#37) — the
  // webview renders pending user blocks from this; replay rebuilds them.
  // `items` stays string[] so an older webview still renders text. `queued` is
  // additive: same contributions plus per-item chips. A client that never sees
  // it keeps today's text-only block.
  | { type: "queuedSends"; items: string[]; queued?: QueuedSend[]; queueId?: string; paused?: true; canResume?: true; pendingCorrections?: number; turnElapsedMs?: number; refusedClearId?: string; stopAndSend?: true; stopAndSendPending?: "stopping" | "sending"; stopAndSendId?: string; stopAndSendError?: string }
  | { type: "agentMessageInbox"; cards: AgentMessageCard[] }
  | { type: "secretCards"; sessionId: string; cards: import("./chat-secret-request").SecretCard[] }
  | ({ type: "chatSecretResult"; requestId: string } & (
      import("./env-file").SaveSecretResult | { status: "files"; files: string[] } | { status: "declined" }))
  // A remote queued prompt is ready to run. The browser echoes this as an
  // ordinary send carrying the same host-issued id, so relay quota/rate metering
  // applies at dequeue time and replayed/outbox copies are recognisably one send.
  | { type: "submitQueuedSend"; id: string; text: string }
  // Steer (#52) is unavailable on this backend. Latches
  // the button off for the session; the queue stays as the fallback.
  | { type: "steerUnavailable" }
  // Live connection state, including any capability loss since initialization.
  | {
      type: "steeringState";
      sessionId: string;
      provider: AcpProvider;
      supported: boolean;
      ownsQueue: boolean;
      acceptsContent: boolean;
    }
  /**
   * Grok-only thumbs (#114). Off until the host has a positive signal
   * (`session/new` `_meta.feedbackEnabled` or an advertised `feedback` command)
   * and not latched off by `-32601` / "Feedback is disabled." Older hosts omit
   * the frame — the webview must not invent buttons.
   */
  | { type: "feedbackAvailability"; available: boolean }
  /**
   * Host-confirmed rating for the live-process turn that just finished.
   * `0` clears. Also restores the thumbs affordance after a focus-swap
   * (the only turn that can be rated). Nothing is read back from the agent.
   */
  | { type: "turnFeedbackAck"; rating: -1 | 0 | 1 }
  // Session-cumulative billing (#53), summed by the host across the session's
  // turns. `turn` is the last prompt's own usage. Both omitted when the CLI sent
  // no `_meta.usage` — the popover then shows only the context row, never zeros.
  | { type: "usage"; turn?: PromptUsage; session?: PromptUsage; afterUserMessage?: number; afterHistoryEvent?: number };

/** webview -> host */
export type RailInteraction = { view: "projects" } | { view: "recent"; recentFiltered: boolean };
export type RailAction = "open" | "new";
export type ChatSetupActivity = "shown" | "send_held";

type AlertAction = { type: "alertView"; visible: boolean } | { type: "resolveAlert"; ref: string };

export function parseAlertAction(value: Record<string, unknown>): AlertAction | null {
  if (Object.keys(value).length !== 2) return null;
  if (value.type === "alertView" && typeof value.visible === "boolean") return { type: value.type, visible: value.visible };
  if (value.type === "resolveAlert" && typeof value.ref === "string" && /^[0-9a-f]{32}$/.test(value.ref)) {
    return { type: value.type, ref: value.ref };
  }
  return null;
}

export type WebviewMsg =
  | AlertAction
  | import("./chat-secret-request").SecretViewMessage
  | { type: "setContextWindow"; sessionId: string; modelId: string; generation: number; size: number }
  | { type: "cloudHostUpdate" }
  | { type: "ready"; tabToken?: string; projectImport?: true }
  // Browser-owned remote preferences reported for session_start telemetry.
  | { type: "remotePreferences"; fontScale: number; readRepliesAloud: boolean; summarizeRepliesAloud?: boolean; usesTouch: boolean }
  | { type: "send"; text: string; chips?: FileChip[]; requireChips?: true; bare?: boolean; queuedSendId?: string; submissionId?: string; sessionId?: string; firstPrompt?: boolean; launchSelection?: string }
  // `cwd` names the project to start in, for a client that can SEE which project
  // it is asking for — the VS Code rail's per-project "+". Optional and additive:
  // omitted, the host starts in its own scope exactly as before. The host
  // resolves it through the catalog and ignores anything unknown, and a remote's
  // value is discarded outright (`newRemoteSession` starts in that tab's repo).
  | { type: "newSession"; cwd?: string; draftId?: string }
  | { type: "cancel" }
  | { type: "pickModel" }
  | { type: "setMode"; modeId: ModeId; sessionId?: string; draftId?: string }
  | { type: "removeChip"; id: string; restoredOnly?: true }
  | { type: "toggleChip"; id: string }
  | { type: "openFile"; path: string }
  | { type: "showInFolder"; path: string }
  | { type: "openUrl"; url: string }
  // `language` is optional. Command View all may send the host shell language
  // (`initialState.commandLanguage`: powershell / shellscript / bat). Output
  // omits it so the untitled editor can detect file-shaped content. An absent
  // field must not be rewritten to plaintext.
  //
  // `filename` is an additive save-as hint (basename or a host-joined default
  // path). Absent: untitled / viewer, as before. Present: each host chooses
  // delivery — VS Code still opens an untitled tab; desktop opens the OS save
  // dialog (session Markdown export and the preview overlay's Save As). An
  // older host ignores the field and keeps the untitled/viewer path.
  | { type: "openText"; content: string; language?: string; filename?: string }
  | {
      type: "openDiff";
      path: string;
      oldText: string;
      newText: string;
      requestId?: number | string;
      replaceAll?: boolean;
      sites?: { oldText: string; newText: string; oldLine?: number; newLine?: number }[];
    }
  | { type: "exportExpr"; action: string; kind: string; current?: string; svg?: string; png?: string; svgDark?: string; svgLight?: string }
  | { type: "setEffort"; level: string; sessionId?: string; nextTurn?: { sessionId: string; provider: string; modelId: string } }
  | { type: "addProjectFolder"; openSession?: boolean }
  | { type: "openProjectImport"; offerId: string }
  | { type: "addImportedProjects"; offerId: string; projectIds: string[] }
  | { type: "dismissProjectImport"; offerId: string }
  | { type: "cancelProjectImport"; offerId: string; firstRunCard?: true }
  /** Add a folder this host offered (the Add-to-Projects prompt, Recent's
   *  "Add to Projects") to the host's project list, from any view. */
  | { type: "addToProjects"; cwd: string }
  /** The other two answers to the prompt: "Not now" (this conversation) and
   *  "Never for this folder" (remembered by the host). */
  | { type: "answerProjectPrompt"; cwd: string; choice: "notNow" | "never" }
  /** Close one project folder. It leaves the rail; nothing leaves the disk. */
  | { type: "removeProjectFolder"; cwd?: string }
  | { type: "openGlobalConfig" }
  | { type: "openProviderConfig"; provider: "grok" | "codex" | "claude" }
  | { type: "openProjectConfig" }
  | { type: "listMcpServers" }
  /** Open the Routines page — the host answers with a `routines` frame. */
  | { type: "listRoutines" }
  /** Create when `id` is absent, replace when it is present. The host
   *  validates: a draft that cannot run is refused rather than stored. */
  | { type: "saveRoutine"; id?: string; draft: RoutineDraft }
  | { type: "deleteRoutine"; id: string }
  | { type: "setRoutinePaused"; id: string; paused: boolean }
  /** Fire once, now. Deliberately takes no window key — a manual run must not
   *  consume the scheduled one. */
  | { type: "runRoutineNow"; id: string }
  /** Key is write-only. OAuth publishes a device-global sign-in link. */
  | { type: "connectMcpConnector"; id: string; key?: string; readOnly?: boolean }
  /** Drop the id from our list and any HostSecrets key. Does not revoke OAuth,
   * clear ~/.mcp-auth, or remove tools from already running sessions. */
  | { type: "disconnectMcpConnector"; id: string }
  | { type: "showLogs" }
  /** Unpackaged desktop only — toggle Chromium DevTools (gear / F12). */
  | { type: "toggleDevTools" }
  /** Open the host settings UI (VS Code: workbench settings focused on grok). */
  | { type: "openSettings"; section?: string }
  /** Open the shared Grok settings surface as a VS Code editor tab. */
  | { type: "openSettingsSurface"; category?: string }
  /** Close the Grok settings editor tab (Escape / Close on that page). */
  | { type: "closeSettingsSurface" }
  /**
   * Retire one empty-state tip, for good, on this machine.
   *
   * Sent when the reader either acts on a tip or dismisses it — both mean the
   * same thing, which is why there is one message and not two. Most tips retire
   * on their own when the thing they advertise gets set up; this covers the ones
   * that never would (Plan mode, `@` mentions) and the reader who has decided
   * twice that they are not interested.
   */
  | { type: "dismissWelcomeTip"; id: string }
  | { type: "starPromptAction"; id: string; action: "ready" | "shown" | "star" | "open" | "dismiss" }
  /**
   * One tip appeared. Recorded against the local day so it does not come round
   * again before tomorrow — the pool is small, and a line seen three times in
   * an afternoon has stopped being advice.
   *
   * Sent at most once per tip per day by the client, which keeps its own copy
   * of the list; the host writes only when the day actually changes.
   */
  | { type: "welcomeTipShown"; id: string }
  /**
   * Make a project folder called `name` inside the host's one project root.
   *
   * A NAME, never a path — which is the entire reason this can be reachable
   * from a phone when `addProjectFolder` never could. The client says what to
   * call it; the host decides where it goes and refuses anything that resolves
   * outside the root. See src/project-create.ts.
   */
  | { type: "createProject"; name: string; openSession?: boolean }
  /**
   * Clone `url` into the same root, under the folder name the URL implies.
   *
   * Same containment: a URL is not a destination. Git's own credential helper
   * does the authenticating — nothing here mints, stores or forwards a token.
   */
  | { type: "cloneProject"; url: string; name?: string; openSession?: boolean }
  /**
   * Install or sign in to the GitHub CLI.
   *
   * Offered after a clone failed in a way `gh` would fix, and from the
   * Settings GitHub row / the clone picker's connect row. A local webview
   * still opens a terminal. A remote `auth` runs the headless device-code flow
   * and reports the URL and code on `projectSetup.github` and `githubState`.
   */
  | { type: "setupGithubCli"; action: "install" | "auth"; surface?: "settings" }
  /**
   * List this account's repositories for the clone combobox. Host runs
   * `gh repo list --limit 200` once; the client filters. A remote may send
   * this: the picker is how a phone clones, and it reveals nothing a clone
   * of those URLs would not already reach.
   */
  | { type: "listGithubRepos" }
  /**
   * Sign out of GitHub on this machine. Same class as agent `logout`: desk
   * remotes must not revoke a credential every surface shares; a cloud
   * machine has no other surface, so CLOUD_DISPOSITION admits it there.
   */
  | { type: "githubSignOut" }
  /**
   * Store a pasted GitHub token via `gh auth login --with-token`. The token
   * is a secret: the host must never echo it, log it, or put it in state the
   * webview can read. A remote may send this — a cloud machine is exactly
   * where a fine-grained token is the narrower credential to be holding.
   */
  | { type: "githubLoginWithToken"; token: string }
  // `panel-right` / `panel-bottom` dock the panel on that edge before revealing;
  // plain `panel` leaves the layout alone (view-move.ts § panelPositionFor).
  //
  // `pick` maps to no container on purpose, so the host falls through to its own
  // destination picker. That picker targets a LOCATION rather than a container,
  // which is the only way into a dock a host renders for itself — in Cursor it
  // is the difference between reaching the secondary side bar and not.
  | { type: "moveView"; location: "panel" | "panel-right" | "panel-bottom" | "sidebar" | "auxiliarybar" | "pick" }
  | { type: "setShowThinking"; value: boolean }
  /** Persist the global "Use this app for" preference (Knowledge work / Coding). */
  | { type: "setAppPurpose"; value: "knowledge" | "coding" }
  | { type: "getSkillPacks" }
  | { type: "setSkillPacks"; packIds: string[] }
  | { type: "resetHelperApprovals" }
  | ({ type: "completeChatSetup" } & ChatSetupAnswer)
  | { type: "chatSetupActivity"; activity: ChatSetupActivity }
  | ({ type: "railInteraction"; action: RailAction } & RailInteraction)
  | { type: "listManagedWorktrees"; requestId?: number }
  | { type: "setManagedWorktrees"; key: "enabled"; value: boolean }
  | { type: "setManagedWorktrees"; key: "branchPrefix"; value: string }
  | { type: "removeManagedWorktree"; id: string; confirmed?: true; requestId?: number }
  | { type: "openWorktreeTrust" }
  | ({ type: "desktopWorktree"; sessionId: string } & (
      | { action: "where"; where: "project" | "worktree" }
      | { action: "send"; text: string; chips?: FileChip[]; submissionId?: string; launchSelection?: string }
      | { action: "continue"; moveChanges: boolean }
      | { action: "cancel" | "preview" | "recreate" | "useProject" }
    ))
  // grok.soundNotifications gear switch (#59) — persisted globally by the host.
  | { type: "setSoundNotifications"; value: boolean }
  | { type: "setProcessingSound"; value: boolean }
  | { type: "setInputNeededSound"; value: boolean }
  | { type: "setDeskAlerts"; value: boolean }
  | { type: "setReadRepliesAloud"; value: boolean }
  | { type: "setSummarizeRepliesAloud"; value: boolean }
  | { type: "summarizeSpeech"; requestId: number; text: string }
  /** Ask the host to render a full-size version of an image it already sent a
   *  thumbnail for. `fullId` is an opaque handle the HOST issued — deliberately
   *  not a path, so a remote can only ask for pictures it was already shown. */
  | { type: "requestImageFull"; fullId: string }
  /** Separate type: older hosts may return a resized imageFull, which cannot
   *  fulfil a full-resolution clipboard request. */
  | { type: "requestImageOriginal"; fullId: string; requestId: number }
  | { type: "composerFocus"; focused: boolean }
  | { type: "setExpandCommandOutputs"; value: boolean }
  | { type: "setSteerByDefault"; value: boolean }
  | { type: "setPromptNav"; value: boolean }
  | { type: "setAutoCompact"; key: "enabled"; value: boolean }
  | { type: "setAutoCompact"; key: "tokens"; value: number }
  | { type: "setMuseSetting"; key: "museShellSandbox" | "museTrustWorkspaces"; value: boolean }
  | { type: "setMuseSetting"; key: "museSandboxNetwork"; value: MuseSettings["sandboxNetwork"] }
  | { type: "setDefaultMuseMode"; modeId: MuseDefaultMode }
  | { type: "setShowTurnDiffSummary"; value: boolean }
  | { type: "setExpandDiffCard"; value: boolean }
  | { type: "setShowTurnDuration"; value: boolean }
  /** Persist `grok.voiceSendPhrase`. Empty disables hands-free send. */
  | { type: "setVoiceSendPhrase"; value: string }
  /** Persist `grok.voiceKeyterms` (user dictionary terms only). */
  | { type: "setVoiceKeyterms"; value: string[] }
  | { type: "setVoiceBackend"; value: SttPreference }
  | { type: "configureOpenAiVoice" }
  | { type: "configureGoogleVoice" }
  /** Persist `grok.telemetry.enabled`. Desktop toggle; remotes do not send this. */
  | { type: "setTelemetryEnabled"; value: boolean }
  /** Persist `grok.thumbsFeedback`. Host-owned; remotes honour the desk value. */
  | { type: "setThumbsFeedback"; value: boolean }
  /** Desktop only: keep running in the tray when the window is closed.
   *  A tray belongs to the machine the window is on, so a remote never
   *  sends this and VS Code has no tray to configure (#174). */
  | { type: "setDesktopTray"; value: boolean }
  /**
   * Attach a user-selected file. VS Code posts a `path` (file URI or absolute)
   * from the webview drag-drop surface. Desktop posts only a host-minted
   * `handle` (see file-selection-registry) — a renderer-invented path is refused.
   */
  // `types`/`via` are diagnostics: the transfer types the drop actually carried
  // and the one we read a path out of. Sent once per drop, with no path, so a
  // drop that yields nothing still says so in the Output channel (#136).
  | { type: "dropFile"; path?: string; handle?: string; shift: boolean; types?: string[]; via?: string }
  | { type: "permissionAnswer"; sessionId?: string; requestId: number | string; optionId: string }
  | { type: "runAgentMessage"; id: string }
  | { type: "dismissAgentMessage"; id: string }
  | { type: "exitPlanAnswer"; sessionId?: string; requestId: number | string; verdict: "approved" | "abandoned" | "rejected"; comment?: string }
  | { type: "questionAnswer"; sessionId?: string; requestId: number | string; answers?: Record<string, string>; annotations?: Record<string, { notes?: string; preview?: string }>; vibeAnswers?: Record<string, string | string[]> }
  | { type: "questionCancel"; sessionId?: string; requestId: number | string }
  | { type: "vibeTrustDecision"; sessionId: string; decision: VibeTrustDecision }
  // `effort` rides along when one close of the picker changed both. Sending it
  // as a second `setEffort` would race: the host does not serialize its async
  // message handlers, so an effort restart could read the remembered model back
  // before the switch beside it had written one. A host too old to read the
  // field applies the model and ignores the level — the picker then reconciles
  // to what the session runs at, and changing effort alone still works.
  | { type: "setModel"; modelId: string; provider?: AcpProvider; effort?: string; sessionId?: string }
  | { type: "installCodex" }
  | { type: "cancelCodexInstall" }
  | { type: "installAgy" }
  | { type: "cancelAgyInstall" }
  /** Sign Antigravity in the chosen way. `key` is a freshly pasted Gemini API
   *  key, stored in HostSecrets; absent means the saved one. Remote setup is
   *  capability-gated. Cloud Google uses a pasted callback; a remote desk can
   *  only adopt an existing Google sign-in. */
  | { type: "agySignIn"; method: "google" | "api-key"; key?: string }
  /** Retired controls accepted as no-ops for older clients. */
  | { type: "setExperimentalAntigravity"; value: boolean }
  | { type: "setExperimentalDeepSeek"; value: boolean }
  | { type: "installDeepSeek" }
  | { type: "cancelDeepSeekInstall" }
  | { type: "installVibe" }
  | { type: "cancelVibeInstall" }
  | { type: "deepseekConnect"; key?: string }
  /** Remote account action: desk Disconnect, cloud Sign out. */
  | { type: "disconnectProvider"; provider: "agy" | "deepseek" | "vibe" }
  | { type: "setDeepSeekHarness"; harness: "default" | "minimal"; sessionId: string; modelId?: string; generation: number; draftId?: string }
  | { type: "runInstallCmd" }
  | { type: "runMuseInstallCmd" }
  | { type: "runGrokLogin"; provider?: AcpProvider }
  // Stop a headless sign-in the host is running. Only reachable while one is in
  // flight, and it kills a child process this same user started moments ago.
  // `github` is the clone-form / Settings `gh auth login --web` child, not an
  // agent; an older host that does not know the value no-ops rather than
  // cancelling Grok.
  | { type: "cancelDeviceLogin"; provider?: AcpProvider | "github" }
  // Paste-code half of a headless sign-in: the person typed the vendor's code
  // into the card and we write it to the CLI's stdin. Additive — an older host
  // simply has no handler, and an older client never posts it.
  | { type: "submitDeviceLoginCode"; provider?: AcpProvider; code: string }
  | { type: "logout"; provider?: AcpProvider }
  | { type: "checkGrokUpdate" }
  | { type: "updateGrok" }
  | { type: "updateCodex" }
  | { type: "updateClaude" }
  | { type: "recheckConnection"; provider?: AcpProvider }
  /** Re-observe every account without asserting anything about it. Unlike
   *  `recheckConnection` this never marks a provider connected — it re-runs the
   *  CLI locators and re-probes the credentials of accounts already connected,
   *  so Settings → Providers can be made to tell the truth on demand.
   *
   *  The picker sets `missingModels` to request only uncached catalogs for
   *  usable agents. It sends `credentials: false` for older hosts.
   *  Otherwise `credentials: false` asks for the LOCAL half only: re-run the locators and
   *  re-read `--version`, and contact nobody. Proving an account means starting
   *  the agent's ACP adapter and creating a session against its vendor, which
   *  is real network traffic to an account the person may never have connected
   *  to this extension — #171, where opening the page did it unasked.
   *
   *  Absent means false. Refresh never grants connection consent; only Connect
   *  may do that. Even an explicit credential refresh skips disconnected agents. */
  | { type: "refreshProviders"; credentials?: boolean; missingModels?: true }
  | { type: "retryProviderSession"; provider?: AcpProvider }
  | { type: "listSessions"; offset?: number; limit?: number; providerCursor?: { grokOffset: number; codexHighWater?: { updatedAt: number; id: string } }; query?: string }
  // Preview rows for a repo the client is NOT currently in — the projects rail
  // shows a few sessions per repo without switching to it. `cwd` is matched
  // against the repo catalog and dropped when it isn't a row, so this never
  // widens what a remote can read beyond the repos it is already shown.
  | { type: "listRepoSessions"; cwd: string; limit?: number }
  | { type: "searchRecentSessions"; requestId: number; query: string }
  // `cwd` names the session's own checkout so the host can find it without
  // assuming it lives in the repo the tab happens to be in — pinning is offered
  // on every rail row, including other projects' conversations.
  | { type: "toggleSessionPin"; id: string; cwd?: string; pinned: boolean; requestId?: string }
  | { type: "selectRepo"; cwd: string; newSession?: true; draftId?: string; where?: WorktreeWhere }
  | { type: "toggleRepoPin"; cwd: string; pinned: boolean }
  | { type: "toggleModelPin"; provider: AcpProvider; modelId: string; pinned: boolean }
  // Where a project sits in the remote client's rail. Both answers are sent:
  // `archived: false` means "hold this one in view", which is a different claim
  // from never having said anything (see RepoArchiveChoice). Purely a remote
  // affordance — the VS Code repo picker neither offers it nor reads it.
  | { type: "setRepoArchived"; cwd: string; archived: boolean }
  // Folder-icon colour for a project in the conversation rail. `color` is one of
  // the host's palette ids, or "" for none (the default). Host-persisted and
  // pushed on every `repos` row — same capability pattern as setRepoArchived —
  // so the choice follows the user to a phone rather than living in browser
  // localStorage. Purely a rail affordance; the VS Code repo picker ignores it.
  | { type: "setRepoColor"; cwd: string; color: string }
  // Project mark for the conversation rail. `icon` is one of the host's mark
  // ids (media/repo-icons.js / src/repo-icon-ids.ts), or "" for the default
  // folder. Same capability pattern, persistence and reach as setRepoColor —
  // a NEW message type rather than a new field on that one, so an older host
  // drops it instead of half-handling it.
  | { type: "setRepoIcon"; cwd: string; icon: string }
  // cwd is required to reopen a worktree-isolated session (sessions are keyed
  // by cwd on disk). Omitted → host resolves from meta / workspace root.
  //
  // `claim` is additive: only an explicit user action (rail row, history pick,
  // pinned row, Continue here) sets it. A reconnect restore MUST omit it —
  // without that distinction a thawing background tab steals the conversation
  // back from the tab in the user's hand. Absent/false = today's refusal when
  // another tab already holds the session.
  | { type: "resumeSession"; id: string; cwd?: string; claim?: boolean }
  // cwd names the PROJECT the row belongs to, so a client listing several of
  // them (the browser rail) can act on a conversation without first switching
  // to its repo. Optional and additive: omitted → the host authorizes against
  // the client's selected repo, exactly as before.
  | { type: "renameSession"; id: string; name: string; cwd?: string }
  | { type: "deleteSession"; id: string; name?: string; cwd?: string }
  // `vibe` says the confirmation named Mistral Vibe; without it Vibe's chats are kept.
  | { type: "clearAllSessions"; cwd: string; vibe?: true }
  | { type: "pickFile" }
  // The composer's `@` file popover: the current token after `@`, posted on
  // every keystroke; answered by `mentionResults`.
  | { type: "mentionQuery"; query: string; chatQueryId?: number }
  // A popover pick: attach this workspace-relative file as an explicit chip
  // (same pipeline as drop / the + picker). The `@rel/path` text stays in the
  // composer, so the prompt carries both the prose reference and the chip.
  | { type: "addMentionFile"; relPath: string }
  /** Provider config files use new types so older hosts drop them, never
   *  interpret a new selector as an existing project-root request. */
  | { type: "readProviderConfig"; requestId?: string; provider: "grok" | "codex" | "claude" }
  | {
      type: "writeProviderConfig";
      requestId?: string;
      provider: "grok" | "codex" | "claude";
      text: string;
      /** A missing read supplies {mtimeMs: 0, size: -1}; save may create only that config. */
      stamp: { mtimeMs: number; size: number };
      expectedAbsPath: string;
    }
  | { type: "restartProviderSession"; provider: AcpProvider; sessionId: string }
  /**
   * Remote file browse: list one directory under the tab's selected repo
   * (`cwd` must be that scope — see `resolveRemoteFileRoot`). `relPath`
   * optional ("" / omit = repo root). Answered by `projectDirListing`.
   */
  | { type: "listProjectDir"; requestId?: string; cwd: string; relPath?: string }
  /**
   * Remote file open: read one previewable file under the tab's selected repo.
   * Answered by `projectFileContent`. Same fence as list.
   */
  | { type: "readProjectFile"; requestId?: string; cwd: string; relPath: string }
  | ({ type: "changeEnvEntry"; requestId: string; cwd: string; relPath: string; revision: string } & import("./env-file-request").EnvChange)
  | { type: "revealEnvEntry"; requestId: string; cwd: string; relPath: string; revision: string; id: number; action: "reveal" }
  /**
   * Remote save of an EXISTING text file under the tab's selected repo.
   * No create / delete / rename in this pass — only rewrite content of a file
   * that already exists and was read with stamp + absPath.
   *
   * Both guards are mandatory (same as desktop `writeTreeFile`):
   * - `stamp` — "did this file change under me?" (mtime + size from the read)
   * - `expectedAbsPath` — "is this still the SAME file?" (absolute path at read;
   *   catches a tab that went stale after the desk switched projects)
   *
   * Answered by `projectFileWriteResult`. Capability: `editProjectFiles`.
   */
  | {
      type: "writeProjectFile";
      requestId?: string;
      cwd: string;
      relPath: string;
      text: string;
      stamp: { mtimeMs: number; size: number };
      expectedAbsPath: string;
    }
  /**
   * Changes view: read `git status` for the tab's selected repo. Same fence as
   * the file browse — `cwd` must be the scope `resolveRemoteFileRoot` allows.
   * Answered by `gitStatusResult`. Capability: `gitChanges`.
   */
  | { type: "gitStatus"; requestId?: string; cwd: string }
  | ({ type: "gitPullRequestStatus" | "gitCreatePullRequest"; requestId: string; cwd: string } & PullRequestTarget)
  /**
   * Changes view: read one changed file's patch. `path` is repository-relative
   * and is checked against the snapshot the host computes fresh — a path the
   * repository is not reporting as changed is refused, which is a stronger
   * fence than any string test could be.
   */
  | { type: "gitFileDiff"; requestId?: string; cwd: string; path: string }
  /** The host resolves turnId to its captured base; clients cannot supply a ref. */
  | { type: "turnFileDiff"; requestId: string; turnId: string; cwd: string; path: string }
  | { type: "turnFileOpenDiff"; turnId: string; cwd: string; path: string }
  /**
   * Changes view: run one of the four operations in the closed set.
   *
   * The host re-plans from its OWN fresh snapshot rather than trusting anything
   * in this message beyond the operation and its inputs, so a stale client
   * cannot commit a file that stopped being changed, and the argv that runs is
   * built by the same function that produced the text on the confirmation card.
   */
  | {
      type: "gitRun";
      requestId?: string;
      cwd: string;
      op: "commit" | "push" | "newBranch" | "revertFile";
      expectedBranch?: string | null;
      message?: string;
      push?: boolean;
      paths?: string[];
      branch?: string;
      path?: string;
    }
  | { type: "pasteImage"; mimeType: string; data: string; previewId?: string; sessionId?: string }
  // Remote browser upload: an untrusted basename plus base64 bytes. The host
  // allowlists/sanitizes/stages it, then routes it through addDroppedFile.
  | { type: "uploadFile"; name: string; data: string; sessionId?: string }
  | { type: "pasteText"; text: string; pasteId: string; sessionId?: string }
  | { type: "voiceStart" }
  /** Stop voice input. Manual Send/Queue sets discard so late transcription
   * cannot refill the composer that was just sent. */
  | { type: "voiceStop"; discard?: boolean }
  // AFK Pilot microphone input. Audio remains raw PCM16 LE / 16 kHz / mono;
  // the relay treats these opaque messages like every other WebviewMsg.
  | { type: "remoteVoiceStart" }
  | { type: "remoteVoiceChunk"; data: string }
  | { type: "remoteVoiceStop"; cancel?: boolean }
  // Host-owned send queue mutations (#37): the webview never mutates its local
  // mirror — it posts these and re-renders from the queuedSends snapshot.
  // `chips` is additive (capabilities.queueSendChips). `text` stays required so
  // an image-only queue is `{ text: "", chips }` — a v2.0.4 host still accepts
  // the type and no-ops on empty text rather than dropping an unknown message.
  | { type: "queueSend"; text: string; chips?: FileChip[]; requireChips?: true; undoRemovalId?: string }
  | { type: "queueSubmit"; text: string; chipIds: string[]; submissionId: string; sessionId: string; steerNow?: true }
  | { type: "steerQueued"; queueRevision: string; contributionIds: string[] }
  | { type: "stopAndSendQueued"; queueRevision: string; contributionId: string }
  | { type: "clearQueuedContribution"; queueRevision: string; contributionId: string; restore?: true }
  | { type: "resumeQueuedSends"; queueId: string }
  // Old webviews: `index: 0` is the pending block (every host entry). Chip-aware
  // clients use `clearQueuedSends` for that block; a live host therefore treats
  // this message as the pre-split meaning.
  | { type: "dequeueSend"; index: number }
  // Edit copies the text before clearing this snapshot. Only Edit requests
  // the chips back. Older clients may also clear before Stop.
  | { type: "clearQueuedSends"; restore?: boolean; queueId?: string }
  // Steer (#52): inject the composed text (and, additively, attachments) into
  // the RUNNING turn instead of waiting. Host-owned like the queue — the
  // webview never sends the prompt itself, so a capability gap can re-queue
  // the whole item without losing it. `chips` is additive (same as queueSend).
  // `fromQueue` claims the displayed block by joined text and ordered chip
  // ids. Only the host consumes it. Direct composer sends omit the flag.
  | { type: "steerSend"; text: string; chips?: FileChip[]; requireChips?: true; fromQueue?: boolean }
  /**
   * Rate the agent turn that just finished in this process. `rating` 0 clears.
   * No bubble index: the host does not reconstruct CLI `turn_number`.
   */
  | { type: "turnFeedback"; rating: -1 | 0 | 1 }
  // Fork (#48): branch this session's conversation into a new one and focus it.
  // `sessionId` is additive: old clients omit it and keep today's path; a
  // present id that is not the dispatch-resolved session is refused.
  | { type: "forkSession"; sessionId?: string }
  | { type: "forkAtReply"; sessionId: string; messageId: string; draft?: string }
  // Worktree UI (P2-8): new isolated session / merge back / remove worktree.
  | { type: "newWorktreeSession" }
  | { type: "applyWorktree"; sessionId?: string }
  | { type: "removeWorktree"; sessionId?: string }
  // Rewind UI (P2-9): truncate chat + restore files.
  // `userBubbleIndex` (0-based across the full conversation) comes from the
  // per-message Rewind button; omit it for the gear QuickPick path.
  /** `text` is the bubble's own cleaned text, sent so the host can hand it back
   *  to the composer — rewind DISCARDS the message it targets, so without this
   *  the user silently loses what they wrote. Absent for the QuickPick path,
   *  which has no bubble to read. */
  | { type: "rewindSession"; userBubbleIndex?: number; text?: string; totalUserBubbles?: number; confirmed?: true; sessionId?: string; keepFiles?: boolean; vibeMessageId?: string }
  /** Edit-and-resend (#56): rewind past this (latest) user message and hand its
   *  text back to the composer. `text` is the bubble's own cleaned copy text. */
  | { type: "editLastMessage"; userBubbleIndex: number; text: string; chips?: FileChip[]; totalUserBubbles?: number; confirmed?: true; sessionId?: string; keepFiles?: boolean; vibeMessageId?: string }
  /** Reply to `uiConfirmRequest`. Answerable by whichever client was shown the
   *  dialog, remote included, since 2026-09-01: the confirm moved in-chat in
   *  2.0.0, so `host-local` here did not buy a more careful check — it meant a
   *  remote could be shown a dialog it could never answer, leaving the rewind
   *  pending forever. See remote-policy.ts on rewindSession. */
  | { type: "uiConfirmAnswer"; id: string; ok: boolean }
  // Workflow card controls (P2-10): pause / resume / stop by display name.
  | { type: "workflowControl"; action: "pause" | "resume" | "stop"; displayName: string }
  | { type: "stopDelegatedWork"; kind: "workflow" | "subagent" | "backgroundCommand"; id: string; stopToken: string }
  /** Read-only Grok context snapshot for the open donut popover. */
  | { type: "refreshContextDetails" }
  | { type: "refreshSubscriptionUsage" }
  // Relay account (remote popover / Settings, local webview only): start the
  // device-link flow / drop the device token / open the relay web portal.
  | { type: "remoteSignIn"; source?: RemoteHandoffSource }
  | { type: "showRemoteHandoff"; source: RemoteHandoffSource; sessionId?: string; repoCwd?: string; explain?: boolean }
  | { type: "remoteHandoff"; requestId: number; source: RemoteHandoffSource; sessionId?: string; repoCwd?: string; action?: "show" | "refresh" | "open" }
  | { type: "remoteSignOut" }
  /** Desktop Settings "Unlink this device…" — host confirms natively, then unlinks. */
  | { type: "unlinkRemoteDevice" }
  | { type: "openRemotePortal"; withHint?: boolean; source?: RemoteHandoffSource }
  /** Open the desktop release page from the update notice. Host-local — a phone
   *  cannot update the desk. */
  | { type: "openUpdateRelease"; url: string }
  /** Quit and install a downloaded desktop update. Host-local. */
  | { type: "restartToUpdate" };

// Exhaustive maps: `Record<Union["type"], true>` forces every discriminant to be
// a key (missing -> tsc error) and forbids any extra (excess-property -> tsc
// error). The runtime arrays are just the keys, so they can never drift from the
// union without failing the build.
const HOST_MESSAGE_TYPE_MAP: Record<HostMsg["type"], true> = {
  managedWorktreeSettings: true,
  chatSetupComplete: true,
  projectImportOffer: true,
  worktreesEnabled: true,
  remoteManagedWorktreeList: true,
  desktopWorktreeState: true,
  museSettings: true,
  starPrompt: true,
  cloudHostUpdateState: true, initialState: true, moveViewHint: true, welcomeTips: true, modelPins: true, projectSetup: true, githubState: true, githubRepos: true, providerState: true, mcpServers: true, mcpConnectors: true, mcpConnectorAuthorization: true, routines: true, codexInstallProgress: true, agyInstallProgress: true, planModeAvailability: true, showThinking: true, appPurpose: true, skillPacks: true, helperApprovals: true, fontScale: true, grokUpdateStatus: true, updateAvailable: true, updateReady: true, telemetryEnabled: true, thumbsFeedback: true,
  contextWindowSelection: true, initialized: true, cliUpdating: true, startupStatus: true, session: true, sessionTarget: true, otherAgentModels: true, sessionName: true, sessionGoal: true, composerDraftSession: true, modelChanged: true,
  modeChanged: true, openModePopover: true, voiceState: true, voiceConfigured: true,
  voicePartial: true, voiceSubmit: true, voiceTranscript: true, voiceError: true,
  envEntryChanged: true, envEntryValue: true,
  chips: true, pasteTextSettled: true, commandsUpdate: true, mentionResults: true, projectDirListing: true, projectFileContent: true, projectFileWriteResult: true, gitStatusResult: true, gitPullRequestResult: true, gitFileDiffResult: true, turnFileDiffResult: true, turnDiffBaseline: true, gitRunResult: true, userMessage: true, steerPreview: true, agentStart: true,
  providerConfigContent: true, providerConfigWriteResult: true,
  thoughtChunk: true, messageChunk: true, forkPointsCleared: true, media: true, userMessageChunk: true,
  historyReplay: true, historyBatch: true, permissionHistoryQueue: true, planHistoryQueue: true,
  toolCall: true, toolCallUpdate: true, permissionRequest: true, permissionOptions: true,
  permissionResolved: true, exitPlanRequest: true, planResolved: true, questionRequest: true, questionResolved: true,
  subscriptionUsage: true,
  planNotice: true, autoCompactNotice: true, planBlocked: true, promptComplete: true, contextUsage: true, agentReset: true,
  agentError: true, agentEnd: true, exit: true, setBusy: true, backgroundCommands: true, summarizing: true,
  sessionContext: true, clearMessages: true, onboarding: true, error: true, hostNotice: true, continuationCarry: true,
  xaiNotification: true, subagentUpdate: true, childStream: true, runProgress: true, commandOutput: true, liveCommandOutput: true, expandCommandOutputs: true, steerByDefault: true, promptNav: true, autoCompactSettings: true, showTurnDiffSummary: true, expandDiffCard: true, showTurnDuration: true,
  soundNotifications: true, processingSound: true, inputNeededSound: true, deskAlerts: true, readRepliesAloud: true, summarizeRepliesAloud: true, speechSummary: true, imageFull: true, imageOriginal: true, moveComposerCaret: true, remoteStatus: true, showRemoteHandoff: true, remoteHandoff: true, hostReachable: true, hostLink: true,
  setAllToolDetails: true, focusInput: true, findInSession: true, restoreComposer: true, truncateMessages: true, uiConfirmRequest: true, uiConfirmResolved: true, vibeRewindPreview: true,
  sessions: true, sessionRemoved: true, sessionOpening: true, projectPrompt: true, repoSessions: true, pinnedSessions: true, recentSessions: true, recentSessionSearch: true, repos: true, sessionDot: true, queuedSends: true, agentMessageInbox: true, submitQueuedSend: true,
  secretCards: true, chatSecretResult: true, alertResolved: true,
  steerUnavailable: true, steeringState: true, feedbackAvailability: true, turnFeedbackAck: true, usage: true,
};

const WEBVIEW_MESSAGE_TYPE_MAP: Record<WebviewMsg["type"], true> = {
  setMuseSetting: true, setDefaultMuseMode: true,
  setAutoCompact: true,
  setContextWindow: true, ready: true, remotePreferences: true, send: true, newSession: true, cancel: true, pickModel: true,
  setMode: true, removeChip: true, toggleChip: true, openFile: true, showInFolder: true, openUrl: true,
  openText: true, openDiff: true, exportExpr: true, setEffort: true, openGlobalConfig: true, openProviderConfig: true,
  addProjectFolder: true, addToProjects: true, answerProjectPrompt: true, removeProjectFolder: true, createProject: true, cloneProject: true, setupGithubCli: true, listGithubRepos: true, githubSignOut: true, githubLoginWithToken: true,
  openProjectConfig: true, listMcpServers: true, connectMcpConnector: true, disconnectMcpConnector: true,
  starPromptAction: true,
  listRoutines: true, saveRoutine: true, deleteRoutine: true, setRoutinePaused: true, runRoutineNow: true, showLogs: true, toggleDevTools: true, openSettings: true, openSettingsSurface: true, closeSettingsSurface: true, dismissWelcomeTip: true, welcomeTipShown: true, moveView: true,
  setShowThinking: true, setAppPurpose: true, getSkillPacks: true, setSkillPacks: true, resetHelperApprovals: true, setExpandCommandOutputs: true, setSteerByDefault: true, setPromptNav: true, setShowTurnDiffSummary: true, setExpandDiffCard: true, setShowTurnDuration: true,
  completeChatSetup: true,
  chatSetupActivity: true,
  openProjectImport: true, addImportedProjects: true, dismissProjectImport: true, cancelProjectImport: true,
  railInteraction: true,
  setSoundNotifications: true, setProcessingSound: true, setInputNeededSound: true, setDeskAlerts: true, setReadRepliesAloud: true, setSummarizeRepliesAloud: true, setVoiceSendPhrase: true, setVoiceKeyterms: true, setTelemetryEnabled: true, setThumbsFeedback: true, setDesktopTray: true, summarizeSpeech: true, requestImageFull: true, requestImageOriginal: true, composerFocus: true,
  dropFile: true, permissionAnswer: true, exitPlanAnswer: true, questionAnswer: true,
  runAgentMessage: true, dismissAgentMessage: true,
  questionCancel: true, vibeTrustDecision: true, setModel: true, installCodex: true, cancelCodexInstall: true, installAgy: true, cancelAgyInstall: true, agySignIn: true, setExperimentalAntigravity: true, setExperimentalDeepSeek: true, installDeepSeek: true, cancelDeepSeekInstall: true, installVibe: true, cancelVibeInstall: true, deepseekConnect: true, disconnectProvider: true, setDeepSeekHarness: true, runInstallCmd: true, runMuseInstallCmd: true, runGrokLogin: true,
  cancelDeviceLogin: true, submitDeviceLoginCode: true,
  logout: true, checkGrokUpdate: true, updateGrok: true, updateCodex: true, updateClaude: true, recheckConnection: true, refreshProviders: true, retryProviderSession: true,
  listSessions: true, listRepoSessions: true, searchRecentSessions: true, selectRepo: true, toggleRepoPin: true, toggleModelPin: true, toggleSessionPin: true,
  setRepoArchived: true, setRepoColor: true, setRepoIcon: true,
  resumeSession: true, renameSession: true, deleteSession: true,
  clearAllSessions: true, pickFile: true, mentionQuery: true, addMentionFile: true,
  listProjectDir: true, readProjectFile: true, writeProjectFile: true, changeEnvEntry: true, revealEnvEntry: true,
  secretViewReady: true, chatSecretAction: true, alertView: true, resolveAlert: true,
  readProviderConfig: true, writeProviderConfig: true, restartProviderSession: true,
  gitStatus: true, gitPullRequestStatus: true, gitCreatePullRequest: true, gitFileDiff: true, turnFileDiff: true, turnFileOpenDiff: true, gitRun: true,
  pasteImage: true, pasteText: true, uploadFile: true, voiceStart: true,
  voiceStop: true, setVoiceBackend: true, configureOpenAiVoice: true, remoteVoiceStart: true, remoteVoiceChunk: true,
  configureGoogleVoice: true,
  remoteVoiceStop: true, queueSend: true, queueSubmit: true, steerQueued: true, stopAndSendQueued: true, clearQueuedContribution: true, resumeQueuedSends: true, dequeueSend: true, clearQueuedSends: true,
  steerSend: true, turnFeedback: true, forkSession: true, forkAtReply: true,
  newWorktreeSession: true, applyWorktree: true, removeWorktree: true,
  listManagedWorktrees: true, setManagedWorktrees: true, removeManagedWorktree: true, openWorktreeTrust: true,
  desktopWorktree: true,
  rewindSession: true, editLastMessage: true, uiConfirmAnswer: true, workflowControl: true,
  stopDelegatedWork: true,
  refreshContextDetails: true,
  refreshSubscriptionUsage: true,
  remoteSignIn: true, showRemoteHandoff: true, remoteHandoff: true, remoteSignOut: true, unlinkRemoteDevice: true, openRemotePortal: true,
  cloudHostUpdate: true, openUpdateRelease: true, restartToUpdate: true,
};

export const HOST_MESSAGE_TYPES: readonly HostMsg["type"][] = Object.keys(HOST_MESSAGE_TYPE_MAP) as HostMsg["type"][];
export const WEBVIEW_MESSAGE_TYPES: readonly WebviewMsg["type"][] = Object.keys(WEBVIEW_MESSAGE_TYPE_MAP) as WebviewMsg["type"][];

export type ProjectImportAction = Extract<WebviewMsg, {
  type: "openProjectImport" | "addImportedProjects" | "dismissProjectImport" | "cancelProjectImport";
}>;

const PROJECT_IMPORT_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function isProjectImportId(value: unknown): value is string {
  return typeof value === "string" && PROJECT_IMPORT_ID.test(value);
}

export function parseProjectImportAction(value: Record<string, unknown>, local = false): ProjectImportAction | null {
  const { type, offerId, projectIds, firstRunCard } = value;
  if (!isProjectImportId(offerId)) return null;
  const fields = Object.keys(value).length;
  switch (type) {
    case "openProjectImport":
    case "dismissProjectImport":
      return fields === 2 ? { type, offerId } : null;
    case "cancelProjectImport":
      if (fields === 2) return { type, offerId };
      return local && fields === 3 && firstRunCard === true ? { type, offerId, firstRunCard } : null;
    case "addImportedProjects":
      return fields === 3 && Array.isArray(projectIds) && projectIds.length > 0 && projectIds.every(isProjectImportId)
        ? { type, offerId, projectIds } : null;
    default:
      return null;
  }
}

export function parseRailInteraction(value: Record<string, unknown>): Extract<WebviewMsg, { type: "railInteraction" }> | null {
  const { action, view, recentFiltered } = value;
  if (action !== "open" && action !== "new") return null;
  if (view === "projects") return { type: "railInteraction", action, view };
  if (view === "recent" && typeof recentFiltered === "boolean") {
    return { type: "railInteraction", action, view, recentFiltered };
  }
  return null;
}

export function parseChatSetupActivity(value: Record<string, unknown>): Extract<WebviewMsg, { type: "chatSetupActivity" }> | null {
  const { activity } = value;
  return activity === "shown" || activity === "send_held" ? { type: "chatSetupActivity", activity } : null;
}

export function parseRecentSessionSearch(value: Record<string, unknown>): Extract<WebviewMsg, { type: "searchRecentSessions" }> | null {
  const { requestId, query } = value;
  return typeof requestId === "number" && Number.isSafeInteger(requestId) && requestId > 0
    && typeof query === "string" && query.length <= 512 && query.trim()
    ? { type: "searchRecentSessions", requestId, query } : null;
}

export type WorktreeWhere = "project" | "worktree";

export function isWorktreeWhere(value: unknown): value is WorktreeWhere {
  return value === "project" || value === "worktree";
}
