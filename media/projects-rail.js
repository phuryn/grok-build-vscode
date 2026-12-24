// VS Code projects rail — dedicated renderer for the primary-side-bar view.
//
// Deliberately NOT media/chat.js: loading that would create a second chat client
// (ready handshake, tab identity, session ownership). This file only consumes
// catalog host messages and posts the same rail actions the host already handles.
(function () {
  "use strict";

  const l10n = window.GrokWebviewHelpers?.l10n || ((key, ...args) =>
    key.replace(/\{(\d+)\}/g, (match, index) => index in args ? String(args[index]) : match));
  const vscode = acquireVsCodeApi();

  const ICON = {
    eyeOff: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/></svg>`,
    columns2: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M12 3v18"/></svg>`,
    palette: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.5" cy="6.5" r="0.5" fill="currentColor"/><circle cx="17.5" cy="10.5" r="0.5" fill="currentColor"/><circle cx="8.5" cy="7.5" r="0.5" fill="currentColor"/><circle cx="6.5" cy="12.5" r="0.5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>`,
    shapes: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.3 10a.7.7 0 0 1-.626-1.079L11.4 3a.7.7 0 0 1 1.198-.043L16.3 8.9a.7.7 0 0 1-.572 1.1Z"/><rect x="3" y="14" width="7" height="7" rx="1"/><circle cx="17.5" cy="17.5" r="3.5"/></svg>`,
    smartphone: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/></svg>`,
    // Lucide project marks. The outline inherits the project tint through
    // currentColor, just like the other rail glyphs.
    folderClosed: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>`,
    folderOpen: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/></svg>`,
    plus: `<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="M5 12h14"/></svg>`,
    // New session. The SAME glyph the chat header's New button uses (ICON.squarePen
    // in media/chat.js) — one action should not have two icons depending on which
    // control you reach it from. The rail's "+" now means only "add a project".
    squarePen: `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z"/></svg>`,
    pin: `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="m5 17 2-7V5l-2-2h14l-2 2v5l2 7Z"/></svg>`,
    pinFilled: `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="m5 17 2-7V5l-2-2h14l-2 2v5l2 7Z" fill="currentColor"/></svg>`,
    ellipsis: `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>`,
    trash: `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg>`,
    pencil: `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/></svg>`,
    archive: `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/></svg>`,
    archiveRestore: `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h4"/><path d="M20 8v11a2 2 0 0 1-2 2h-4"/><path d="m9 15 3-3 3 3"/><path d="M12 12v9"/></svg>`,
    chevronRight: `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>`,
    chevronDown: `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>`,
    gitBranch: `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="6" x2="6" y1="3" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/></svg>`,
  };

  // The host fetches the expanded depth once; rendering starts at three rows.
  // Keep both values in lockstep with src/projects-rail.ts.
  const RAIL_PREVIEW = 3;
  const RAIL_EXPANDED = 20;
  /** Projects are folders you chose, so an empty list says how they get there. */
  const NO_PROJECTS = l10n("Your projects appear here. Open a folder, create one, or add one from Recent.");
  // The same age rule the desktop/browser rail applies (media/chat.js). Without
  // it VS Code showed every project Grok has ever run in, forever — which for
  // anyone with a few years of history is a mess rather than a list.
  const RAIL_ARCHIVE_AFTER_MS = 30 * 24 * 60 * 60 * 1000;
  // A floor, and a requirement rather than a rounding error: however quiet
  // things have been, the newest few stay in view. Coming back from a month away
  // would otherwise archive everything at once and read as broken.
  const RAIL_ALWAYS_VISIBLE = 3;
  // How long the first draw of Projects waits for the projects' own rows. Until
  // they arrive the age rule cannot run, so a quiet project sat in Projects and
  // then jumped to the Archive a moment later. The rows now arrive in a second
  // or two; past this, Projects is drawn with what is known, as before.
  const RAIL_PLACEMENT_HOLD_MS = 4000;

  /** Palette the host accepts — ids match REPO_COLOR_IDS in sessions.ts. */
  const REPO_COLOR_SWATCHES = [
    { id: "", label: l10n("None") },
    { id: "blue", label: l10n("Blue") },
    { id: "teal", label: l10n("Teal") },
    { id: "green", label: l10n("Green") },
    { id: "amber", label: l10n("Amber") },
    { id: "coral", label: l10n("Coral") },
    { id: "purple", label: l10n("Purple") },
  ];

  const savedRailShape = loadRailShape();

  const state = {
    repos: [],
    currentCwd: "",
    /**
     * The folder the EDITOR has open. Since history follows the rail, this is
     * NOT the same as `currentCwd` (the selection): you can be working in
     * grok-build with the window still open on Editor. The "Your IDE" marker and
     * the top slot belong to THIS one — the selection is shown by the active
     * conversation, not by pinning a project.
     */
    workspaceCwd: "",
    activeCwd: "",
    activeSessionId: null,
    /** Sessions for the SELECTED project (from `sessions`) — which is the open
     *  workspace folder until you pick another one in this rail. */
    currentSessions: [],
    currentSessionsKnown: false,
    /** cwd-key → { entries, dots, total } from `repoSessions`. */
    previews: {},
    previewsAsked: {},
    pinnedSessions: [],
    pinnedKnown: false,
    dots: {},
    // Recent comes from the host's authorized history.
    recentSessions: null,
    view: savedRailShape.view,
    filter: "",
    /** cwd-key → true when collapsed. Repositories start expanded. */
    collapsed: savedRailShape.collapsed,
    /** cwd-key / synthetic list key -> true after Show more. */
    expanded: savedRailShape.expanded,
    /** Pinned and the Recent date groups have no collapse state. */
    groupCollapsed: savedRailShape.groupCollapsed,
    /**
     * Whether the host answers `addProjectFolder`. Carried on the `repos` frame
     * because this view is resolved on its own and gets no `initialState`, so it
     * has no `capabilities` to read — field presence, never a version. A host
     * that omits it gets no button, which is the safe way round.
     */
    canAddProject: false,
    /**
     * The other two ways in, on the same `repos` channel and for the same
     * reason. Absent on an older host, which then offers the picker alone.
     */
    canCreateProject: false,
    canCloneProject: false,
    /** Global "Use this app for". Coding gains Clone from GitHub; nothing is
     *  ever taken away by a mode. Absent on an older host = Knowledge work. */
    appPurpose: "knowledge",
    /** Display form of the one directory new projects land in (`~/Grok Build`),
     *  from `projectSetup`. The form shows the destination as you type. */
    projectRoot: "",
    projectGithub: null,
    githubState: null,
    githubRepos: null,
  };

  let menuEl = null;
  let menuAnchorEl = null;
  let colorPickerEl = null;
  let iconPickerEl = null;

  /**
   * Identity key for a project cwd. Mirrors `cwdKey` in media/chat.js and
   * `railRepoKey` in src/projects-rail.ts — this file had it wrong.
   *
   * An absolute POSIX path keeps its case and its characters. `/work/App` and
   * `/work/app` are two directories on Linux, and a backslash is a legal
   * filename character there, so folding either merged real projects: one could
   * vanish as a "duplicate" of Current, and when both rendered their preview
   * caches collided and whichever answer landed last put one project's
   * conversations under the other. Only a Windows-shaped path is folded, where
   * `C:\Repo` and `c:/repo` genuinely are the same place.
   */
  function cwdKey(cwd) {
    const raw = String(cwd || "");
    if (raw.charAt(0) === "/") return raw.replace(/\/+$/, "");
    return raw.replace(/[\\/]+$/, "").replace(/\\/g, "/").toLowerCase();
  }

  function sameCwd(a, b) {
    if (!a || !b) return false;
    return cwdKey(a) === cwdKey(b);
  }

  // Same contract as createPendingOverlay in webview-helpers.js. The VS Code
  // rail is a standalone webview and does not load that file, so the helper
  // is inlined; keep the two in lockstep.
  /** The helpers bundle, or null — see above: this webview may run without it. */
  function railHelpers() {
    return typeof globalThis !== "undefined" ? globalThis.GrokWebviewHelpers || null : null;
  }

  /**
   * Whether a session's provider can really delete history.
   *
   * Standalone there is no capability table, and the answer is the one this
   * rail gave before the table existed: yes. Offering a Delete that cannot run
   * would be the worse failure, but so would hiding it from the three
   * providers that have always had it — and no surface that can reach a Muse
   * conversation runs without the helpers.
   */
  function deleteHistorySupported(provider) {
    const helpers = railHelpers();
    return helpers && typeof helpers.providerSupports === "function"
      ? helpers.providerSupports(provider, "deleteHistory")
      : true;
  }

  function createPendingOverlay(opts) {
    const helpers = typeof globalThis !== "undefined" ? globalThis.GrokWebviewHelpers : null;
    if (helpers && typeof helpers.createPendingOverlay === "function") {
      return helpers.createPendingOverlay(opts);
    }
    const onExpire = opts && typeof opts.onExpire === "function" ? opts.onExpire : null;
    let pending = null;
    let timer = null;
    function resolveTimeout() {
      if (opts && typeof opts.timeoutMs === "function") {
        const n = Number(opts.timeoutMs());
        return n > 0 ? n : 8000;
      }
      if (opts && Number(opts.timeoutMs) > 0) return Number(opts.timeoutMs);
      return 8000;
    }
    function clearTimer() {
      if (timer != null) {
        clearTimeout(timer);
        timer = null;
      }
    }
    function expire() {
      timer = null;
      if (!pending) return;
      pending = null;
      if (onExpire) onExpire();
    }
    return {
      paint(key, value) {
        clearTimer();
        pending = { key: String(key), value };
        timer = setTimeout(expire, resolveTimeout());
      },
      valueFor(key) {
        if (key == null || !pending || pending.key !== String(key)) return undefined;
        return pending.value;
      },
      has(key) {
        return !!(pending && key != null && pending.key === String(key));
      },
      peek() {
        return pending;
      },
      settle(key) {
        if (!pending || key == null || pending.key !== String(key)) return false;
        clearTimer();
        pending = null;
        return true;
      },
      settleAny(keys) {
        if (!pending) return false;
        for (const key of keys || []) {
          if (key != null && pending.key === String(key)) {
            clearTimer();
            pending = null;
            return true;
          }
        }
        return false;
      },
      clear() {
        clearTimer();
        pending = null;
      },
    };
  }

  const pendingRepoColor = createPendingOverlay({
    onExpire() { render(); },
  });
  const pendingRepoIcon = createPendingOverlay({
    onExpire() { render(); },
  });
  const pendingPins = new Map();
  let pinSequence = 0;
  let pinRequests = false;

  function pinnedRows() {
    const rows = new Map(state.pinnedSessions.map((row) => [row.id, row]));
    for (const [id, pending] of pendingPins) {
      if (pending.pinned) rows.set(id, pending.row);
      else rows.delete(id);
    }
    return [...rows.values()].sort((a, b) => (b.pinnedAt || 0) - (a.pinnedAt || 0));
  }

  function sessionIsPinned(row) {
    const pending = pendingPins.get(row.id);
    if (pending) return pending.pinned;
    return state.pinnedKnown
      ? state.pinnedSessions.some((entry) => entry.id === row.id)
      : typeof row.pinnedAt === "number";
  }

  function togglePinnedRow(row, cwd) {
    const pinned = !sessionIsPinned(row);
    const requestId = pinRequests ? `pin-${Date.now()}-${++pinSequence}-${Math.random().toString(36).slice(2)}` : undefined;
    const previous = pendingPins.get(row.id);
    if (previous) clearTimeout(previous.timer);
    const pending = { pinned, requestId, row: { ...row, cwd, pinnedAt: Date.now() } };
    pending.timer = setTimeout(() => {
      if (pendingPins.get(row.id) !== pending) return;
      pendingPins.delete(row.id);
      render();
    }, 30000);
    pendingPins.set(row.id, pending);
    render();
    vscode.postMessage({ type: "toggleSessionPin", id: row.id, cwd, pinned,
      ...(requestId ? { requestId } : {}) });
  }

  function settlePendingPins(msg) {
    pinRequests = msg.pinRequests === true;
    for (const [id, pending] of pendingPins) {
      const settled = pending.requestId
        ? pending.requestId === msg.requestId
        : state.pinnedSessions.some((row) => row.id === id) === pending.pinned;
      if (settled) {
        clearTimeout(pending.timer);
        pendingPins.delete(id);
      }
    }
  }

  const pendingRename = createPendingOverlay({
    onExpire() { render(); },
  });

  function repoColorOf(repo) {
    const painted = pendingRepoColor.valueFor(cwdKey(repo && repo.cwd));
    if (painted !== undefined) return painted;
    return typeof repo?.color === "string" ? repo.color : "";
  }

  function repoIconOf(repo) {
    const painted = pendingRepoIcon.valueFor(cwdKey(repo && repo.cwd));
    if (painted !== undefined) return painted;
    return typeof repo?.icon === "string" ? repo.icon : "";
  }

  /**
   * Markup for a project's mark. The default — and the fallback for an id this
   * build does not ship — is the filled folder, NOT the open/closed pair: the
   * chevron beside it is what says open or closed now, so the mark is free to
   * be an identity rather than a disclosure control. That separation is what
   * makes any of the other 95 usable.
   */
  function repoMarkHTML(repo) {
    const marks = typeof globalThis !== "undefined" ? globalThis.GrokRepoIcons : null;
    if (!marks) return ICON.folderClosed;
    return marks.svg(repoIconOf(repo)) || marks.svg("folder_open");
  }

  function sessionRowName(s) {
    const painted = s && pendingRename.valueFor(s.id);
    if (painted !== undefined) return painted || "Untitled";
    return (s && s.displayName) || "Untitled";
  }

  function paintPendingRepoColor(cwd, color) {
    pendingRepoColor.paint(cwdKey(cwd), color);
    render();
  }

  function paintPendingRepoIcon(cwd, icon) {
    pendingRepoIcon.paint(cwdKey(cwd), icon);
    render();
  }

  function paintPendingRename(id, name) {
    if (!id) return;
    pendingRename.paint(id, name);
    render();
  }

  function settlePendingRepoColor(entries) {
    const keys = (entries || []).map((r) => r && cwdKey(r.cwd)).filter(Boolean);
    pendingRepoColor.settleAny(keys);
    pendingRepoIcon.settleAny(keys);
  }

  function settlePendingRename(entries) {
    pendingRename.settleAny((entries || []).map((e) => e && e.id).filter(Boolean));
  }

  function uniqueSessionRows(entries) {
    const byId = new Map();
    for (const entry of Array.isArray(entries) ? entries : []) {
      if (!entry || !entry.id || byId.has(entry.id)) continue;
      byId.set(entry.id, entry);
    }
    return [...byId.values()];
  }

  function defaultGroupCollapsed() {
    return { projects: false, archived: true };
  }

  function trueMap(value) {
    const out = {};
    if (!value || typeof value !== "object" || Array.isArray(value)) return out;
    for (const key of Object.keys(value)) {
      if (value[key] === true) out[key] = true;
    }
    return out;
  }

  function loadRailShape() {
    const fallback = {
      view: "projects",
      collapsed: {},
      expanded: {},
      groupCollapsed: defaultGroupCollapsed(),
    };
    try {
      if (typeof vscode.getState !== "function") return fallback;
      const saved = vscode.getState();
      const shape = saved && typeof saved === "object" ? saved.railShape : null;
      if (!shape || typeof shape !== "object" || Array.isArray(shape)) return fallback;
      const groupCollapsed = defaultGroupCollapsed();
      if (shape.groupCollapsed && typeof shape.groupCollapsed === "object") {
        for (const key of Object.keys(groupCollapsed)) {
          if (typeof shape.groupCollapsed[key] === "boolean") {
            groupCollapsed[key] = shape.groupCollapsed[key];
          }
        }
      }
      return {
        view: shape.view === "recent" ? "recent" : "projects",
        collapsed: trueMap(shape.collapsed),
        expanded: trueMap(shape.expanded),
        groupCollapsed,
      };
    } catch (_) {
      return fallback;
    }
  }

  function saveRailShape() {
    if (typeof vscode.setState !== "function") return;
    try {
      const previous = typeof vscode.getState === "function" ? vscode.getState() : null;
      vscode.setState(Object.assign({}, previous && typeof previous === "object" ? previous : {}, {
        railShape: {
          view: state.view,
          collapsed: state.collapsed,
          expanded: state.expanded,
          groupCollapsed: state.groupCollapsed,
        },
      }));
    } catch (_) { /* Webview state is a convenience; rendering still works without it. */ }
  }

  function leaf(cwd) {
    const parts = String(cwd || "").replace(/\\/g, "/").split("/").filter(Boolean);
    return parts[parts.length - 1] || cwd || "";
  }

  function matchesFilter(text) {
    const q = state.filter.trim().toLowerCase();
    if (!q) return true;
    return String(text || "").toLowerCase().includes(q);
  }

  function partitionRepos() {
    // No fallback needed when the open folder has no Grok history yet: the host
    // passes it to discoverRepos as a trusted cwd, which adds a catalog row for
    // it (updatedAt 0). The current project is therefore always present here.
    const current = state.repos.find((r) => sameCwd(r.cwd, state.workspaceCwd));
    const other = state.repos
      .filter((r) => !sameCwd(r.cwd, state.workspaceCwd))
      .slice()
      .sort((a, b) => {
        const la = (a.label || leaf(a.cwd)).toLowerCase();
        const lb = (b.label || leaf(b.cwd)).toLowerCase();
        return la < lb ? -1 : la > lb ? 1 : 0;
      });
    return { current, other };
  }

  function applyDot(el, dot) {
    if (!el) return;
    const d = dot || "none";
    el.dataset.dot = d === "none" || !d ? "" : d;
  }

  // Provider marks from Lobe Icons (MIT), adapted to inherit currentColor.
  const PROVIDER_LOGO_PATHS = {
    grok: "M9.27 15.29l7.978-5.897c.391-.29.95-.177 1.137.272.98 2.369.542 5.215-1.41 7.169-1.951 1.954-4.667 2.382-7.149 1.406l-2.711 1.257c3.889 2.661 8.611 2.003 11.562-.953 2.341-2.344 3.066-5.539 2.388-8.42l.006.007c-.983-4.232.242-5.924 2.75-9.383.06-.082.12-.164.179-.248l-3.301 3.305v-.01L9.267 15.292M7.623 16.723c-2.792-2.67-2.31-6.801.071-9.184 1.761-1.763 4.647-2.483 7.166-1.425l2.705-1.25a7.808 7.808 0 00-1.829-1A8.975 8.975 0 005.984 5.83c-2.533 2.536-3.33 6.436-1.962 9.764 1.022 2.487-.653 4.246-2.34 6.022-.599.63-1.199 1.259-1.682 1.925l7.62-6.815",
    codex: "M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z",
    claude: "M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z",
    // Meta's mark, from the same Lobe set as the three above -- Muse Code is
    // Meta's agent, and a bare letter beside three real marks read as a
    // placeholder because it was one. Its two loops are drawn with holes, so
    // this is the mark that actually needs the evenodd rule; Lobe ships all
    // four with it and the other three render the same either way.
    muse: "M6.897 4c1.915 0 3.516.932 5.43 3.376l.282-.373c.19-.246.383-.484.58-.71l.313-.35C14.588 4.788 15.792 4 17.225 4c1.273 0 2.469.557 3.491 1.516l.218.213c1.73 1.765 2.917 4.71 3.053 8.026l.011.392.002.25c0 1.501-.28 2.759-.818 3.7l-.14.23-.108.153c-.301.42-.664.758-1.086 1.009l-.265.142-.087.04a3.493 3.493 0 01-.302.118 4.117 4.117 0 01-1.33.208c-.524 0-.996-.067-1.438-.215-.614-.204-1.163-.56-1.726-1.116l-.227-.235c-.753-.812-1.534-1.976-2.493-3.586l-1.43-2.41-.544-.895-1.766 3.13-.343.592C7.597 19.156 6.227 20 4.356 20c-1.21 0-2.205-.42-2.936-1.182l-.168-.184c-.484-.573-.837-1.311-1.043-2.189l-.067-.32a8.69 8.69 0 01-.136-1.288L0 14.468c.002-.745.06-1.49.174-2.23l.1-.573c.298-1.53.828-2.958 1.536-4.157l.209-.34c1.177-1.83 2.789-3.053 4.615-3.16L6.897 4zm-.033 2.615l-.201.01c-.83.083-1.606.673-2.252 1.577l-.138.199-.01.018c-.67 1.017-1.185 2.378-1.456 3.845l-.004.022a12.591 12.591 0 00-.207 2.254l.002.188c.004.18.017.36.04.54l.043.291c.092.503.257.908.486 1.208l.117.137c.303.323.698.492 1.17.492 1.1 0 1.796-.676 3.696-3.641l2.175-3.4.454-.701-.139-.198C9.11 7.3 8.084 6.616 6.864 6.616zm10.196-.552l-.176.007c-.635.048-1.223.359-1.82.933l-.196.198c-.439.462-.887 1.064-1.367 1.807l.266.398c.18.274.362.56.55.858l.293.475 1.396 2.335.695 1.114c.583.926 1.03 1.6 1.408 2.082l.213.262c.282.326.529.54.777.673l.102.05c.227.1.457.138.718.138.176.002.35-.023.518-.073.338-.104.61-.32.813-.637l.095-.163.077-.162c.194-.459.29-1.06.29-1.785l-.006-.449c-.08-2.871-.938-5.372-2.2-6.798l-.176-.189c-.67-.683-1.444-1.074-2.27-1.074z",
    // Google Antigravity's mark, from the same Lobe set (1.95.1).
    vibe: "M3.428 3.4h3.429v3.428h3.429v3.429h-.002 3.431V6.828h3.427V3.4h3.43v13.714H24v3.429H13.714v-3.428h-3.428v-3.429h-3.43v3.428h3.43v3.429H0v-3.429h3.428V3.4zm10.286 13.715h3.428v-3.429h-3.427v3.429z",
    deepseek: "M23.44099 4.82299C23.19514 4.70016 23.0892 4.9343 22.94554 5.05334C22.89634 5.09179 22.85486 5.14171 22.8131 5.18765C22.45406 5.57952 22.0343 5.83666 21.48586 5.80594C20.6843 5.76 19.99968 6.01709 19.39478 6.6431C19.2661 5.87131 18.83885 5.41056 18.18845 5.11478C17.84813 4.96123 17.50406 4.80749 17.2657 4.47351C17.09928 4.23539 17.05406 3.97055 16.97088 3.70922C16.91789 3.55195 16.86494 3.3907 16.68725 3.36375C16.49438 3.33305 16.41869 3.49805 16.34299 3.63633C16.04064 4.20094 15.92318 4.82299 15.9347 5.45275C15.96115 6.86976 16.54733 7.99877 17.71195 8.80123C17.84438 8.89334 17.87837 8.98546 17.83666 9.12C17.75741 9.39634 17.66275 9.66514 17.57952 9.94171C17.52658 10.11845 17.44733 10.15666 17.26195 10.08C16.62283 9.80741 16.07088 9.40406 15.58291 8.91634C14.75486 8.09861 14.00602 7.19602 13.07203 6.4896C12.85267 6.32438 12.63326 6.17088 12.40642 6.02486C11.45366 5.08032 12.53131 4.30453 12.78096 4.21242C13.04179 4.11633 12.87163 3.7861 12.02837 3.79008C11.18506 3.79383 10.41374 4.08188 9.43056 4.46578C9.2869 4.52344 9.13546 4.56563 8.98056 4.60031C8.08805 4.42734 7.16155 4.3889 6.19358 4.50047C4.37086 4.70766 2.91492 5.58701 1.84476 7.08869C0.55898 8.89334 0.25641 10.9439 0.62719 13.08283C1.01649 15.33701 2.14359 17.2031 3.87539 18.66235C5.67163 20.17546 7.74024 20.91658 10.09968 20.77454C11.53291 20.68992 13.12877 20.49422 14.92877 18.93893C15.38251 19.16928 15.85901 19.26139 16.64928 19.33056C17.25821 19.38821 17.84438 19.29984 18.29813 19.20374C19.00901 19.05024 18.95976 18.37829 18.70267 18.25546C16.61904 17.26454 17.07658 17.66789 16.6608 17.34139C17.71944 16.06267 19.3153 14.73398 19.9392 10.42944C19.98845 10.08773 19.94674 9.87259 19.9392 9.59602C19.93546 9.42701 19.97318 9.36187 20.16235 9.34267C20.6843 9.28123 21.19099 9.13522 21.65602 8.87414C23.00602 8.12155 23.55072 6.88502 23.67912 5.40283C23.69813 5.17618 23.67538 4.94203 23.44099 4.82299ZM11.67658 18.1631C9.65741 16.54267 8.67797 16.00901 8.27318 16.03195C7.89514 16.05514 7.9631 16.49674 8.04634 16.78454C8.13326 17.06885 8.24698 17.26478 8.40562 17.51414C8.5153 17.67936 8.59099 17.92522 8.29594 18.10944C7.64554 18.52032 6.51494 17.97115 6.46195 17.94422C5.14594 17.15318 4.04555 16.10885 3.27047 14.68032C2.52164 13.30546 2.08688 11.83099 2.01492 10.2565C1.99594 9.87634 2.10563 9.74203 2.47617 9.67291C2.96414 9.5808 3.46711 9.56155 3.95484 9.63446C6.0157 9.94171 7.77048 10.88251 9.24139 12.37243C10.08096 13.22107 10.7161 14.23478 11.37048 15.2257C12.0661 16.27781 12.81494 17.28 13.76789 18.10171C14.10446 18.38976 14.37283 18.60869 14.62992 18.76992C13.85486 18.85829 12.56155 18.87749 11.67658 18.1631ZM12.64478 11.80805C12.64478 11.63904 12.77717 11.50454 12.94358 11.50454C12.98131 11.50454 13.0153 11.51227 13.04554 11.52374C13.08725 11.5392 13.12502 11.56219 13.15522 11.5969C13.20821 11.65056 13.23845 11.72741 13.23845 11.80805C13.23845 11.97701 13.10602 12.11131 12.9396 12.11131C12.77318 12.11131 12.64478 11.97701 12.64478 11.80805ZM15.65107 13.38235C15.45821 13.46299 15.2653 13.53211 15.07992 13.53984C14.79259 13.55506 14.47877 13.43626 14.30861 13.29024C14.04398 13.06358 13.85486 12.93701 13.77538 12.54139C13.74139 12.37243 13.7604 12.11131 13.79064 11.96155C13.85861 11.63904 13.78291 11.43163 13.55976 11.24342C13.37837 11.08992 13.14773 11.04773 12.89438 11.04773C12.79968 11.04773 12.71275 11.0053 12.64853 10.97088C12.54259 10.91717 12.45562 10.78267 12.53885 10.61765C12.5653 10.56374 12.69398 10.43318 12.72422 10.41024C13.06829 10.21056 13.4653 10.2757 13.83211 10.42546C14.17243 10.56773 14.42952 10.82885 14.80032 11.19749C15.17837 11.64283 15.24634 11.76562 15.46195 12.09984C15.63211 12.36096 15.78725 12.62976 15.89299 12.93701C15.95741 13.12901 15.87422 13.2865 15.65107 13.38235Z",
    agy: "M21.751 22.607c1.34 1.005 3.35.335 1.508-1.508C17.73 15.74 18.904 1 12.037 1 5.17 1 6.342 15.74.815 21.1c-2.01 2.009.167 2.511 1.507 1.506 5.192-3.517 4.857-9.714 9.715-9.714 4.857 0 4.522 6.197 9.714 9.715z",
  };

  function makeProviderGlyph(provider, dot, sessionId) {
    if (!Object.hasOwn(PROVIDER_LOGO_PATHS, provider)) {
      const mark = document.createElement("span");
      mark.className = "history-row-dot";
      mark.setAttribute("data-session-dot", sessionId);
      applyDot(mark, dot);
      return mark;
    }
    const id = provider;
    const glyph = document.createElement("span");
    glyph.className = "provider-glyph provider-" + id;
    glyph.title = id === "codex" ? "Codex" : id === "claude" ? "Claude" : id === "muse" ? "Muse Code" : id === "agy" ? "Antigravity" : id === "deepseek" ? "DeepSeek" : id === "vibe" ? "Mistral Vibe" : "Grok";
    glyph.setAttribute("aria-label", glyph.title);
    glyph.innerHTML = `<svg class="provider-logo" viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d="${PROVIDER_LOGO_PATHS[id]}"></path></svg>`;
    const badge = document.createElement("span");
    badge.className = "provider-status-badge";
    badge.setAttribute("data-session-dot", sessionId);
    applyDot(badge, dot);
    glyph.appendChild(badge);
    return glyph;
  }

  function closeColorPicker() {
    if (colorPickerEl) {
      colorPickerEl.remove();
      colorPickerEl = null;
    }
     flushDeferredRender();
  }

  function closeIconPicker() {
    if (iconPickerEl) {
      iconPickerEl.remove();
      iconPickerEl = null;
    }
     flushDeferredRender();
  }

  /** Drop the action menu only. Colour picker is separate so "Set color" can
   *  close the menu and open the swatch grid in one click without the second
   *  step immediately dismissing itself. */
  function closeMenuOnly() {
    if (menuEl) {
      menuEl.remove();
      menuEl = null;
    }
    menuAnchorEl = null;
    flushDeferredRender();
  }

  function closeMenu() {
    closeMenuOnly();
    closeColorPicker();
    closeIconPicker();
  }

  /**
   * Hold the rail still while a popover is up.
   *
   * `render()` throws every node in #rail-scroll away and builds it again, so
   * it used to close the menu and both pickers first -- their anchors were
   * about to stop existing. That is fine when a rebuild is a rare event and
   * ruinous when it is not: the host re-sends sessions whenever the files
   * backing them change, and ANOTHER extension writing its own transcripts is
   * enough to drive that every second or two. The owner, in VS Code: "all
   * popups close every 1-3 sec... context menu under ..., color, icon".
   *
   * The chat.js rail answers this by re-anchoring an open menu to the button
   * that replaced its anchor. Here the simpler answer holds, and it removes
   * work rather than adding it: nothing under an open popover needs to move
   * for the few seconds it is up, so the rebuild waits for it. Nothing can be
   * lost, because every close path flushes -- and the frame that lands is the
   * newest state, not the one that was deferred.
   *
   * What this costs, said plainly: the rail is a beat stale while you have a
   * menu open. That is the same beat in which you are looking at the menu.
   */
  let renderDeferred = false;

  function railPopoverOpen() {
    return !!(menuEl || colorPickerEl || iconPickerEl);
  }

  function flushDeferredRender() {
    if (!renderDeferred) return;
    // Out of line, so a close that runs mid-handler -- the menu item that
    // closes itself and then opens a picker -- finishes before the rail is
    // rebuilt under it.
    setTimeout(() => {
      if (!renderDeferred || railPopoverOpen()) return;
      renderDeferred = false;
      render();
    }, 0);
  }

  // A click somewhere else in VS Code never reaches this document, so a menu
  // opened here had no way to learn it had been left behind. Losing focus is
  // that signal; so is the pointer wandering well away from the popup.
  window.addEventListener("blur", closeMenu);
  document.addEventListener("mouseleave", closeMenu);
  // Walking away closes it — but only once you have actually been ON it.
  //
  // Without that condition the rule fires against a popup the pointer has not
  // reached yet, which is how a menu could vanish on the way to it: open one
  // anchored to the ⋯ button at the right of a WIDE rail, and the cursor that
  // clicked further left is already outside the radius. Requiring an entry
  // first means "leaving" is something you can only do after arriving.
  let pointerEnteredPopup = false;
  document.addEventListener("mousemove", (e) => {
    const el = menuEl || colorPickerEl;
    if (!el) {
      pointerEnteredPopup = false;
      return;
    }
    const r = el.getBoundingClientRect();
    const dx = Math.max(r.left - e.clientX, 0, e.clientX - r.right);
    const dy = Math.max(r.top - e.clientY, 0, e.clientY - r.bottom);
    const distance = Math.hypot(dx, dy);
    if (distance === 0) pointerEnteredPopup = true;
    else if (pointerEnteredPopup && distance > 50) closeMenu();
  });

  /**
   * In-page confirm / prompt.
   *
   * `window.confirm` and `window.prompt` DO NOTHING in a VS Code webview — they
   * are disabled outright, return undefined, and take the caller's "cancelled"
   * branch. Rename, Delete, Clear all history and Hide project were all wired to
   * them, so every one of those menu items silently did nothing. That is why the
   * rail looked like it was ignoring the context menu.
   *
   * Resolves to the typed string for a prompt, true/false for a confirm.
   */
  function railDialog(opts) {
    return new Promise((resolve) => {
      closeMenu();
      const scrim = document.createElement("div");
      scrim.className = "rail-dialog-scrim";
      const box = document.createElement("div");
      box.className = "rail-dialog";
      box.setAttribute("role", "dialog");
      box.setAttribute("aria-modal", "true");

      const title = document.createElement("div");
      title.className = "rail-dialog-title";
      title.textContent = opts.title;
      box.appendChild(title);

      if (opts.body) {
        const body = document.createElement("div");
        body.className = "rail-dialog-body";
        body.textContent = opts.body;
        box.appendChild(body);
      }

      let input = null;
      if (opts.input !== undefined) {
        input = document.createElement("input");
        input.type = "text";
        input.className = "rail-dialog-input";
        input.value = opts.input || "";
        box.appendChild(input);
      }

      const actions = document.createElement("div");
      actions.className = "rail-dialog-actions";
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "rail-dialog-btn";
      cancel.textContent = l10n("Cancel");
      const ok = document.createElement("button");
      ok.type = "button";
      ok.className = "rail-dialog-btn rail-dialog-primary" + (opts.danger ? " rail-dialog-danger" : "");
      ok.textContent = opts.confirmLabel || l10n("OK");
      actions.appendChild(cancel);
      actions.appendChild(ok);
      box.appendChild(actions);
      scrim.appendChild(box);
      document.body.appendChild(scrim);

      let done = false;
      const finish = (value) => {
        if (done) return;
        done = true;
        scrim.remove();
        document.removeEventListener("keydown", onKey, true);
        resolve(value);
      };
      const accept = () => finish(input ? input.value : true);
      const dismiss = () => finish(input ? null : false);
      function onKey(e) {
        if (e.key === "Escape") { e.preventDefault(); dismiss(); }
        else if (e.key === "Enter" && input) { e.preventDefault(); accept(); }
      }
      document.addEventListener("keydown", onKey, true);
      cancel.addEventListener("click", dismiss);
      ok.addEventListener("click", accept);
      scrim.addEventListener("mousedown", (e) => { if (e.target === scrim) dismiss(); });
      if (input) { input.focus(); input.select(); } else ok.focus();
    });
  }

  function placePopover(el, anchor, at) {
    const rect = anchor.getBoundingClientRect();
    const mw = el.offsetWidth;
    const mh = el.offsetHeight;
    const anchorTop = at ? at.y : rect.top;
    const anchorBottom = at ? at.y : rect.bottom;
    let left = at ? at.x : rect.right - mw;
    // Prefer below the anchor. Flip above when there is no room — the wide
    // Add project control sits at the bottom of the rail, so opening only
    // downward would put the menu off-screen.
    let top = anchorBottom + 2;
    left = Math.max(4, Math.min(left, window.innerWidth - mw - 4));
    if (top + mh > window.innerHeight - 4) top = Math.max(4, anchorTop - mh - 2);
    if (top + mh > window.innerHeight - 4) top = Math.max(4, window.innerHeight - mh - 4);
    el.style.left = left + "px";
    el.style.top = top + "px";
  }

  /** Where the menu stood when an item was chosen — see the item's onclick. */
  let lastMenuRect = null;

  function openMenu(anchor, items, at) {
    closeMenu();
    const menu = document.createElement("div");
    menu.className = "rail-menu";
    menu.setAttribute("role", "menu");
    for (const item of railHelpers().menuItemsWithDividers(items)) {
      if (item === null) {
        const sep = document.createElement("div");
        sep.className = "rail-menu-sep";
        menu.appendChild(sep);
        continue;
      }
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "rail-menu-item" + (item.danger ? " danger" : "");
      btn.setAttribute("role", "menuitem");
      btn.disabled = !!item.disabled;
      if (item.title) btn.title = item.title;
      // Icon and a second line are optional and only the Add project menu uses
      // them: its three entries differ by a verb, and "New project" against
      // "Import a folder" is not self-explanatory until you have used both.
      if (item.description) {
        btn.classList.add("rail-menu-item-rich");
        btn.innerHTML = `<span class="rail-menu-icon">${item.icon || ""}</span>` +
          `<span class="rail-menu-text"><span class="rail-menu-label"></span><small class="rail-menu-desc"></small></span>`;
        btn.querySelector(".rail-menu-label").textContent = item.label;
        btn.querySelector(".rail-menu-desc").textContent = item.description || "";
      } else {
        btn.innerHTML = `<span class="rail-menu-icon">${item.icon || ""}</span><span class="rail-menu-label"></span>`;
        btn.querySelector(".rail-menu-label").textContent = item.label;
      }
      if (item.value !== undefined) {
        const value = document.createElement("span");
        value.className = "rail-menu-value";
        value.textContent = item.value;
        btn.appendChild(value);
        const chevron = document.createElement("span");
        chevron.className = "rail-menu-chevron";
        chevron.innerHTML = ICON.chevronRight;
        btn.appendChild(chevron);
      }
      btn.onclick = (e) => {
        e.stopPropagation();
        // Where the MENU was, for whatever replaces it. A submenu anchored to
        // the ⋯ button instead reopens at the right edge of the rail, which on
        // a wide one is nowhere near the item just clicked — it reads as the
        // popup jumping away, and then walking after it dismisses it.
        lastMenuRect = menuEl ? menuEl.getBoundingClientRect() : null;
        // Menu only — onSelect may open the colour picker next.
        closeMenuOnly();
        if (!item.disabled && item.onSelect) item.onSelect();
      };
      menu.appendChild(btn);
    }
    document.body.appendChild(menu);
    menuEl = menu;
    menuAnchorEl = anchor;
    placePopover(menu, anchor, at);
  }

  /** A color or icon pick leads back to the project's menu, where it was, with the
   *  new value in it: setting both shouldn't mean opening the menu twice. The rail
   *  is rebuilt first, so the menu belongs to the live row and the folder already
   *  shows the pick behind it. */
  function returnToProjectMenu(cwd, at, apply) {
    closeColorPicker();
    closeIconPicker();
    apply();
    if (renderDeferred) {
      renderDeferred = false;
      render();
    }
    const row = [...document.querySelectorAll("#rail-scroll .rail-repo")].find((el) => el.dataset.cwd === cwd);
    row?.querySelector("[data-project-menu]")?.click();
    // The pointer has not been on this menu yet, so moving it cannot mean leaving.
    pointerEnteredPopup = false;
    if (menuEl && at) placePopover(menuEl, menuAnchorEl, { x: at.left, y: at.top - 2 });
  }

  // Match the desktop rail's second menu route without hijacking touch long-press.
  function wireRowContextMenu(row, getAnchor, getItems) {
    if (!row || !window.matchMedia || !window.matchMedia("(hover: hover)").matches) return;
    row.addEventListener("contextmenu", (e) => {
      const anchor = getAnchor();
      if (!anchor) return;
      e.preventDefault();
      e.stopPropagation();
      openMenu(anchor, getItems(), { x: e.clientX, y: e.clientY });
    });
  }

  /**
   * Six hues + empty "none". Host-persisted via setRepoColor; capability-gated
   * by colorSupported (field presence on catalog rows, never a version check).
   */
  function openColorPicker(anchor, repo, at) {
    closeColorPicker();
    if (!anchor || !repo) return;
    const current = repoColorOf(repo);
    const picker = document.createElement("div");
    picker.className = "rail-color-picker";
    picker.setAttribute("role", "listbox");
    picker.setAttribute("aria-label", l10n("Project color"));
    for (const sw of REPO_COLOR_SWATCHES) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className =
        "rail-color-swatch" +
        (sw.id ? "" : " is-none") +
        (sw.id === current ? " is-selected" : "");
      if (sw.id) btn.dataset.repoColor = sw.id;
      btn.setAttribute("role", "option");
      btn.setAttribute("aria-label", sw.label);
      btn.setAttribute("aria-selected", sw.id === current ? "true" : "false");
      btn.title = sw.label;
      btn.onclick = (e) => {
        e.stopPropagation();
        returnToProjectMenu(repo.cwd, at, () => {
          // Skip a no-op write: re-picking the current colour should not churn the catalog.
          if (sw.id === current) return;
          vscode.postMessage({ type: "setRepoColor", cwd: repo.cwd, color: sw.id });
          // Paint now. The next `repos` frame that names this cwd is the
          // authority — confirm, contradict, or a silent host's expiry.
          paintPendingRepoColor(repo.cwd, sw.id);
        });
      };
      picker.appendChild(btn);
    }
    document.body.appendChild(picker);
    colorPickerEl = picker;
    // Open over the menu it replaced when we know where that was, so the
    // swatches appear under the pointer rather than back at the ⋯ button.
    placePopover(picker, anchor, at ? { x: at.left, y: at.top } : undefined);
  }

  /**
   * Ninety-five marks plus the default folder, in six tabs with a search box.
   * Host-persisted via setRepoIcon; capability-gated by iconSupported. The grid
   * itself is media/repo-icon-picker.js, shared with the desktop/browser rail
   * so both surfaces offer the same marks in the same order.
   */
  function openIconPicker(anchor, repo, at) {
    closeIconPicker();
    if (!anchor || !repo) return;
    const builder = typeof globalThis !== "undefined" ? globalThis.GrokRepoIconPicker : null;
    if (!builder) return;
    const current = repoIconOf(repo);
    const picker = builder.create({
      currentIcon: current,
      onClose() { closeIconPicker(); },
      onPick(id) {
        returnToProjectMenu(repo.cwd, at, () => {
          if (id === current) return;
          vscode.postMessage({ type: "setRepoIcon", cwd: repo.cwd, icon: id });
          // Paint now. The next `repos` frame that names this cwd is the
          // authority — confirm, contradict, or a silent host's expiry.
          paintPendingRepoIcon(repo.cwd, id);
        });
      },
    });
    if (!picker) return;
    document.body.appendChild(picker.el);
    iconPickerEl = picker.el;
    placePopover(picker.el, anchor, at ? { x: at.left, y: at.top } : undefined);
    picker.focus();
  }

  document.addEventListener("click", (e) => {
    if (menuEl) {
      if (menuEl.contains(e.target)) return;
      // The opening click bubbles here. The header + stops it; the wide
      // Add project button did not, so the menu opened and immediately
      // closed — which read as a button that does nothing.
      if (menuAnchorEl && menuAnchorEl.contains(e.target)) return;
      closeMenu();
      return;
    }
    if (colorPickerEl && !colorPickerEl.contains(e.target)) closeColorPicker();
    if (iconPickerEl && !iconPickerEl.contains(e.target)) closeIconPicker();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeMenu();
  });

  function requestPreviews() {
    for (const r of state.repos) {
      if (sameCwd(r.cwd, state.currentCwd)) continue;
      if (!r.available) continue;
      const key = cwdKey(r.cwd);
      if (state.previewsAsked[key]) continue;
      state.previewsAsked[key] = true;
      vscode.postMessage({ type: "listRepoSessions", cwd: r.cwd, limit: RAIL_EXPANDED });
    }
  }

  function sessionsForRepo(repo) {
    if (sameCwd(repo.cwd, state.currentCwd)) {
      return {
        entries: state.currentSessions,
        known: state.currentSessionsKnown,
      };
    }
    const hit = state.previews[cwdKey(repo.cwd)];
    if (!hit) return { entries: [], known: false };
    return { entries: hit.entries || [], known: true };
  }

  /**
   * Whether the host can store a project folder colour. Same capability rule as
   * archive / pinnedSessions: `color` is present (even as `""`) on every row from
   * a host that knows about it, and omitted entirely by one that does not.
   */
  function colorSupported() {
    return state.repos.some((r) => typeof r.color === "string");
  }

  /** Same capability rule for marks — and the glyph data has to be on the page
   *  too, since a picker with no paths would offer 96 empty squares. */
  function iconSupported() {
    const marks = typeof globalThis !== "undefined" ? globalThis.GrokRepoIcons : null;
    return !!marks && state.repos.some((r) => typeof r.icon === "string");
  }

  /**
   * Carry the pointer's hover across a wholesale rebuild.
   *
   * `render()` empties #rail-scroll and builds it again, and one boot does that
   * a dozen times or more as each project's rows arrive. The browser recomputes
   * :hover only AFTER the lifecycle that paints the new nodes, so the row under
   * a cursor that never moved paints WITHOUT its hover fill for one
   * frame, every time — which is the blinking the owner saw while the rail
   * loaded.
   *
   * So find the row the pointer is over in the same task that builds it and mark
   * it, before anything is painted. The mark is dropped on the next real pointer
   * move, which is exactly when :hover becomes authoritative again.
   */
  let railPointer = null;
  let railHoverHeld = null;

  function dropHoverHold() {
    if (railHoverHeld) railHoverHeld.classList.remove("rail-hover-hold");
    railHoverHeld = null;
  }

  function holdHoverAfterRebuild() {
    dropHoverHold();
    if (!railPointer || typeof document.elementFromPoint !== "function") return;
    const at = document.elementFromPoint(railPointer.x, railPointer.y);
    const row = at && at.closest ? at.closest(".rail-session, .rail-repo-head") : null;
    if (!row) return;
    row.classList.add("rail-hover-hold");
    railHoverHeld = row;
  }

  document.addEventListener("pointermove", (e) => {
    railPointer = { x: e.clientX, y: e.clientY };
    dropHoverHold();
  }, true);
  // Leaving the window (or a touch ending) means there is no pointer to carry.
  // documentElement, and NOT capturing: pointerleave does not bubble, but a
  // capturing listener on document would still see the copy fired at every row
  // the pointer crosses, and switch the carry off on the first move.
  document.documentElement.addEventListener("pointerleave", () => { railPointer = null; dropHoverHold(); });
  document.addEventListener("pointercancel", () => { railPointer = null; dropHoverHold(); }, true);

  function reportRailInteraction(action) {
    try {
      vscode.postMessage({ type: "railInteraction", action, view: state.view,
        ...(state.view === "recent" ? { recentFiltered: !!state.filter.trim() } : {}) });
    } catch { /* Analytics must not interrupt the action. */ }
  }

  function render() {
    const root = document.getElementById("rail-scroll");
    if (!root) return;
    // Not while the user is working in one -- see flushDeferredRender.
    if (railPopoverOpen()) { renderDeferred = true; return; }
    root.innerHTML = "";
    const helpers = railHelpers();
    helpers?.paintRailTabs(root, state.view, (view) => {
      if (view === state.view) return;
      state.view = view;
      saveRailShape();
      root.scrollTop = 0;
      render();
    });

    const q = state.filter.trim();
    const recentView = state.view === "recent";
    if (search) {
      search.placeholder = recentView ? l10n("Filter chats…") : l10n("Filter projects…");
      search.setAttribute("aria-label", recentView ? l10n("Filter chats") : l10n("Filter projects"));
    }
    let shown = false;

    const pins = state.pinnedKnown ? uniqueSessionRows(pinnedRows()) : [];
    const groups = recentView ? helpers.recentRailGroups(state.recentSessions, pins,
      (s) => matchesFilter(sessionRowName(s)) || matchesFilter(repoLabelFor(helpers.railProjectCwd(s)))) : null;
    const pinned = groups?.pinned ?? pins.filter(
      (s) => matchesFilter(s.displayName) || matchesFilter(repoLabelFor(s.cwd)));
    if (pinned.length) {
      root.appendChild(staticGroupHead(l10n("Pinned")));
      const list = document.createElement("div");
      list.className = "rail-list rail-pinned";
      for (const s of pinned) {
        const cwd = recentView ? helpers.railProjectCwd(s) : s.cwd;
        list.appendChild(renderSession(s, { cwd, available: true }, { showRepo: true, recent: recentView }));
      }
      root.appendChild(list);
      shown = true;
    }

    if (groups) {
      if (pinned.length && groups.recent.length) root.appendChild(staticGroupHead(l10n("Recent sessions")));
      const list = document.createElement("div");
      list.className = "rail-list rail-recent";
      for (const s of groups.recent) {
        list.appendChild(renderSession(s, { cwd: helpers.railProjectCwd(s), available: true }, { recent: true }));
      }
      root.appendChild(list);
      if (!shown && q && !groups.recent.length) {
        const empty = document.createElement("div");
        empty.className = "rail-note";
        empty.textContent = l10n("No matches.");
        root.appendChild(empty);
      }
    } else {
      renderProjectTree(root, q, shown);
    }

    holdHoverAfterRebuild();
  }

  function renderProjectTree(root, q, shown) {
    const { current, other } = partitionRepos();
    // The open folder goes through the split like everything else. Lifting it
    // out first was a SECOND mechanism holding it in Projects, on top of the
    // guards in repoIsArchived -- so archiving it stored the choice and moved
    // nothing, and fixing only the guards fixed only half of it.
    const { active, archived } = splitByArchive(current ? [current, ...other] : other);

    // Open folder stays first inside Projects; everything else remains
    // alphabetical. If the user archived it, it is not in Projects to lead.
    const ordered = current && active.indexOf(current) > 0
      ? [current, ...active.filter((r) => r !== current)]
      : active;
    const holding = placementHeld(active);
    // While held, the IDE's own folder still shows: its place never depends on age.
    const projectRepos = (holding ? ordered.filter((r) => sameCwd(r.cwd, state.workspaceCwd)) : ordered)
      .filter((r) => !q || repoHasMatch(r));
    // Archiving every project must not take the screen's controls with it. The
    // header, the "+" and the wide add target all live inside this block, so
    // the last archived row used to leave a rail with no way to add anything --
    // and the `!shown` fallback below could not step in, because the archive
    // section had already set `shown`. The archive is a grouping, not a
    // different screen, so Projects stays with an empty state of its own.
    const emptyProjects = !holding && !projectRepos.length && !q && archived.length > 0;
    // No project at all yet while Pinned is showing: Projects still
    // says where they come from. (With nothing showing, the note below does.)
    const noProjects = !holding && !projectRepos.length && !archived.length && !q && shown;
    if (projectRepos.length || emptyProjects || noProjects || holding) {
      const forcedOpen = !!q;
      const open = forcedOpen || !state.groupCollapsed.projects;
      root.appendChild(collapsibleGroupHead({
        title: l10n("Projects"),
        group: "projects",
        open,
        forcedOpenBySearch: forcedOpen,
        openTitle: l10n("Hide projects"),
        closedTitle: l10n("Show projects"),
        searchTitle: l10n("Open while your search matches a project"),
        action: state.canAddProject ? addProjectButton : undefined,
      }));
      if (open) {
        const list = document.createElement("div");
        list.className = "rail-list rail-projects";
        for (const repo of projectRepos) {
          list.appendChild(renderRepo(repo, {
            isCurrent: !!current && sameCwd(repo.cwd, current.cwd),
            inArchive: false,
          }));
        }
        root.appendChild(list);
        if (holding) {
          const note = document.createElement("div");
          note.className = "rail-note";
          note.textContent = "Loading…";
          root.appendChild(note);
        }
        if (emptyProjects) {
          const note = document.createElement("div");
          note.className = "rail-note";
          note.textContent = l10n("Every project is archived.");
          root.appendChild(note);
        }
        if (noProjects) {
          const note = document.createElement("div");
          note.className = "rail-note";
          note.textContent = NO_PROJECTS;
          root.appendChild(note);
        }
        // A full-width target under the list, not only the small "+" beside the
        // group title. The owner's reason, and it is about where the eye goes:
        // with one project or none the rail is mostly empty space, and the only
        // way to add another is a 28px glyph in a header. Same control, said
        // where there is room to say it.
        if (state.canAddProject && !q) root.appendChild(addProjectWideButton());
      }
      shown = true;
    }

    const visibleArchived = holding ? [] : archived.filter((r) => !q || repoHasMatch(r));
    if (visibleArchived.length) {
      const forcedOpen = !!q;
      const open = forcedOpen || !state.groupCollapsed.archived;
      root.appendChild(collapsibleGroupHead({
        title: l10n("Project Archive"),
        group: "archived",
        open,
        forcedOpenBySearch: forcedOpen,
        openTitle: l10n("Hide archived projects"),
        closedTitle: l10n("Show archived projects"),
        searchTitle: l10n("Open while your search matches an archived project"),
      }));
      if (open) {
        const list = document.createElement("div");
        list.className = "rail-list rail-archived";
        for (const repo of visibleArchived) {
          list.appendChild(renderRepo(repo, { isCurrent: false, inArchive: true }));
        }
        root.appendChild(list);
      }
      shown = true;
    }

    if (!shown) {
      const note = document.createElement("div");
      note.className = "rail-note";
      note.textContent = q ? l10n("No matches.") : NO_PROJECTS;
      // An empty rail that only says "No projects yet" is a dead end on the one
      // screen where the user has nothing else to click — and with no group
      // heads rendered, the "+" above has nowhere to be.
      root.appendChild(note);
      if (!q && state.canAddProject) root.appendChild(addProjectWideButton());
    }

  }

  /**
   * "+ Add project", full width, at button height.
   *
   * ONE builder for both places it appears — under the project list and in the
   * empty rail — because two spellings of the same control is how the two drift
   * into different wording, which has happened here before with the clone hint.
   * It replaces the empty state's text link: a link and a button offering the
   * same action in the same rail is a second mechanism, not a second affordance.
   */
  function addProjectWideButton() {
    const add = document.createElement("button");
    add.type = "button";
    add.className = "rail-add-project-wide";
    const plus = document.createElement("span");
    plus.className = "rail-add-project-wide-plus";
    plus.setAttribute("aria-hidden", "true");
    plus.textContent = "+";
    add.appendChild(plus);
    add.appendChild(document.createTextNode(l10n("Add project")));
    add.onclick = (e) => {
      e.stopPropagation();
      openAddProjectMenu(add);
    };
    return add;
  }

  function staticGroupHead(title) {
    const head = document.createElement("div");
    head.className = "rail-head rail-head-quiet";
    const label = document.createElement("span");
    label.className = "rail-head-title";
    label.textContent = title;
    head.appendChild(label);
    return head;
  }

  function collapsibleGroupHead(opts) {
    const head = document.createElement("div");
    head.className = "rail-head rail-head-fold";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "rail-head-btn";
    btn.setAttribute("aria-expanded", String(opts.open));
    if (opts.icon) {
      const icon = document.createElement("span");
      icon.className = "rail-head-icon";
      icon.innerHTML = opts.icon;
      btn.appendChild(icon);
    }
    const titleEl = document.createElement("span");
    titleEl.className = "rail-head-title";
    titleEl.textContent = opts.title;
    btn.appendChild(titleEl);
    const twisty = document.createElement("span");
    twisty.className = "rail-head-twisty";
    twisty.setAttribute("aria-hidden", "true");
    twisty.innerHTML = opts.open ? ICON.chevronDown : ICON.chevronRight;
    btn.appendChild(twisty);
    btn.disabled = !!opts.forcedOpenBySearch;
    btn.title = opts.forcedOpenBySearch
      ? opts.searchTitle
      : (opts.open ? opts.openTitle : opts.closedTitle);
    btn.onclick = (e) => {
      e.stopPropagation();
      state.groupCollapsed[opts.group] = opts.open;
      saveRailShape();
      render();
    };
    head.appendChild(btn);
    // Trailing control, outside the fold button so clicking it never folds the
    // group it sits on. Same arrangement as the desktop rail's head.
    if (opts.action) head.appendChild(opts.action());
    return head;
  }

  /**
   * "Add project" — folder picker on the host.
   *
   * VS Code's answer is not the desktop's: the folder is recorded in the rail's
   * own catalog rather than added to the VS Code workspace, because
   * `updateWorkspaceFolders` on a single-folder window converts it to multi-root
   * and restarts the extension host, taking running conversations with it. See
   * EXTRA_PROJECT_FOLDERS_KEY in src/sidebar.ts.
   */
  function addProjectButton() {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "rail-action-btn rail-add-project";
    btn.innerHTML = ICON.plus;
    btn.title = l10n("Add project");
    btn.setAttribute("aria-label", l10n("Add project"));
    btn.onclick = (e) => {
      e.stopPropagation();
      openAddProjectMenu(btn);
    };
    return btn;
  }

  const ADD_PROJECT_ICON = {
    "new": `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/><path d="M12 10v6M9 13h6"/></svg>`,
    "import": `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/></svg>`,
    clone: `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M6 15V9a3 3 0 0 1 3-3h6"/></svg>`,
  };

  /**
   * Add project, this view's copy.
   *
   * The MENU and the FORM are shared with the chat rail (webview-helpers.js) so
   * the two surfaces cannot drift into different wording or different rules;
   * only the popover primitive differs, because these two views have different
   * ones. A host too old to advertise the new entries falls straight through to
   * the picker, with no menu at all.
   */
  function addProjectCaps() {
    return {
      appPurpose: state.appPurpose === "coding" ? "coding" : "knowledge",
      canImport: state.canAddProject,
      canCreate: state.canCreateProject,
      canClone: state.canCloneProject,
    };
  }

  function openAddProjectMenu(anchor) {
    const helpers = window.GrokWebviewHelpers;
    if (!helpers || typeof helpers.addProjectMenuItems !== "function") {
      vscode.postMessage({ type: "addProjectFolder" });
      return;
    }
    const spec = helpers.addProjectMenuItems(addProjectCaps());
    const run = (id) => {
      // Same hint as the chat rail, and the same rule: it acts rather than
      // instructs. This view has no settings overlay of its own, so it asks the
      // host for the editor tab.
      if (id === "import") vscode.postMessage({ type: "addProjectFolder" });
      else openAddProjectForm(id);
    };
    // One way in is a click, not a menu that asks permission to be a click.
    // NONE at all means the host has not said yet — the no-project onboarding
    // card can be on screen before `initialState` lands, and its button has to
    // do something. Falling through to the picker is what it did before.
    if (spec.length <= 1) { run(spec.length ? spec[0].id : "import"); return; }
    openMenu(
      anchor,
      spec.map((item) => ({
        label: item.label,
        description: item.description,
        icon: ADD_PROJECT_ICON[item.id] || "",
        onSelect: () => run(item.id),
      })),
    );
  }

  let addProjectFormApi = null;
  let addProjectFormScrim = null;
  let addProjectFormKeydown = null;

  function closeAddProjectForm() {
    const wasClone = !!(addProjectFormApi && addProjectFormApi.el && addProjectFormApi.el.dataset.kind === "clone");
    if (wasClone) {
      state.projectGithub = null;
      vscode.postMessage({ type: "cancelDeviceLogin", provider: "github" });
    }
    if (addProjectFormScrim) addProjectFormScrim.remove();
    // Capture-phase listener: leaving it attached would swallow Escape in this
    // view for the rest of the window.
    if (addProjectFormKeydown) document.removeEventListener("keydown", addProjectFormKeydown, true);
    addProjectFormKeydown = null;
    addProjectFormScrim = null;
    addProjectFormApi = null;
  }

  function openAddProjectForm(kind) {
    const helpers = window.GrokWebviewHelpers;
    if (!helpers || typeof helpers.addProjectForm !== "function") return;
    closeAddProjectForm();
    closeMenu();
    if (kind === "clone") {
      state.projectGithub = null;
      vscode.postMessage({ type: "cancelDeviceLogin", provider: "github" });
    }
    const api = helpers.addProjectForm({
      kind,
      root: state.projectRoot,
      onSubmit: (value, extra) => {
        vscode.postMessage(
          kind === "clone"
            ? { type: "cloneProject", url: value, ...(extra && extra.name ? { name: extra.name } : {}) }
            : { type: "createProject", name: value },
        );
      },
      onCancel: closeAddProjectForm,
      onFix: (fix) => vscode.postMessage({
        type: "setupGithubCli",
        action: fix === "install-gh" ? "install" : "auth",
      }),
      onConnect: () => vscode.postMessage({ type: "setupGithubCli", action: "auth" }),
      onLoginWithToken: (token) => vscode.postMessage({ type: "githubLoginWithToken", token }),
      onRequestRepos: () => vscode.postMessage({ type: "listGithubRepos" }),
      githubState: state.githubState || undefined,
      repos: state.githubRepos,
      terminalSignIn: true,
      onRecheck: () => vscode.postMessage({ type: "refreshProviders", credentials: false }),
      touch: typeof window.matchMedia === "function"
        && window.matchMedia("(hover: none), (pointer: coarse)").matches,
    });
    if (!api) return;
    const scrim = document.createElement("div");
    scrim.className = "add-project-scrim";
    scrim.appendChild(api.el);
    scrim.addEventListener("mousedown", (e) => { if (e.target === scrim) closeAddProjectForm(); });
    document.body.appendChild(scrim);
    addProjectFormScrim = scrim;
    addProjectFormApi = api;
    addProjectFormKeydown = (e) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      closeAddProjectForm();
    };
    document.addEventListener("keydown", addProjectFormKeydown, true);
    api.update({
      root: state.projectRoot,
      githubState: state.githubState || undefined,
      repos: state.githubRepos,
    });
    api.focus();
  }

  // Labels deliberately carry no counts: host totals, loaded rows and the cap
  // can disagree, and a lying digit must never strand a reachable conversation.
  function appendSessionSlice(body, entries, expandKey, rowFactory, expandedLimit = RAIL_EXPANDED) {
    const expanded = !!state.expanded[expandKey];
    const visible = expanded ? expandedLimit : RAIL_PREVIEW;
    const shown = entries.slice(0, visible);
    for (const entry of shown) body.appendChild(rowFactory(entry));
    const reachable = Math.min(entries.length, expandedLimit);
    if (!expanded && reachable > shown.length) {
      const more = document.createElement("button");
      more.type = "button";
      more.className = "rail-more";
      more.textContent = l10n("Show more");
      more.onclick = (e) => {
        e.stopPropagation();
        state.expanded[expandKey] = true;
        saveRailShape();
        render();
      };
      body.appendChild(more);
    } else if (expanded && entries.length > RAIL_PREVIEW) {
      const less = document.createElement("button");
      less.type = "button";
      less.className = "rail-more";
      less.textContent = l10n("Show less");
      less.onclick = (e) => {
        e.stopPropagation();
        delete state.expanded[expandKey];
        saveRailShape();
        render();
      };
      body.appendChild(less);
    }
  }

  /** Newest conversation in a project, or the catalog stamp when unknown. */
  function repoActivity(repo) {
    const { entries, known } = sessionsForRepo(repo);
    if (!known) return Number(repo.updatedAt) || 0;
    let newest = 0;
    for (const s of entries) {
      const at = Number(s && s.updatedAt) || 0;
      if (at > newest) newest = at;
    }
    return newest;
  }

  /**
   * Where a project belongs, counting the age rule — not just the stored flag.
   *
   * Mirrors `railRepoArchived` in media/chat.js, including the parts that look
   * like hedging and are not:
   *  - the folder VS Code has OPEN is never archived. Opening an archived
   *    project brings it straight back out, which is what the owner asked for
   *    and needs no bookkeeping;
   *  - a stored choice stands until the project is worked in again;
   *  - the age rule NEVER runs on a guess. `updatedAt` is the session
   *    directory's mtime and does not move when you continue an existing
   *    conversation, so without the project's own rows we leave it in view
   *    rather than hide one that is in daily use;
   *  - and a project with no conversations at all is archived — there is nothing
   *    for it to have been recent about.
   */
  function repoIsArchived(repo, floorKeys, now) {
    const { known } = sessionsForRepo(repo);
    const at = repoActivity(repo);
    const archivedAt = Number(repo.archivedAt) || 0;
    if (archivedAt > 0 && (!known || archivedAt >= at)) return !!repo.archived;
    // Guesses only, below an answer. Standing in a project exempts it from
    // being archived FOR you by the age rule; it must not veto your own click.
    if (sameCwd(repo.cwd, state.workspaceCwd)) return false;
    if (sameCwd(repo.cwd, state.currentCwd)) return false;
    if (!known) return !!repo.archived;
    if (floorKeys.has(cwdKey(repo.cwd))) return false;
    return at > 0 ? now - at > RAIL_ARCHIVE_AFTER_MS : true;
  }

  /**
   * Whether the first draw of Projects is still waiting: some project in it has
   * no rows yet and no stored choice, so the age rule may yet move it to the
   * Archive. Only the first few seconds of the view (RAIL_PLACEMENT_HOLD_MS);
   * a project added later is drawn at once, as before.
   */
  function placementHeld(active) {
    // No archive on this host: nothing can move, so nothing to wait for.
    if (!state.repos.some((r) => typeof r.archived === "boolean")) return false;
    if (state.placementHoldUntil === undefined) {
      // From the catalog's arrival, not the page's: a slow host start must not
      // use up the wait before there is anything to place.
      state.placementHoldUntil = Date.now() + RAIL_PLACEMENT_HOLD_MS;
      setTimeout(render, RAIL_PLACEMENT_HOLD_MS + 50);
    }
    if (Date.now() >= state.placementHoldUntil) return false;
    return active.some((r) => {
      if (!r.available || Number(r.archivedAt) > 0) return false;
      if (sameCwd(r.cwd, state.workspaceCwd) || sameCwd(r.cwd, state.currentCwd)) return false;
      return !sessionsForRepo(r).known;
    });
  }

  /** Split the catalog into what belongs in Projects and what belongs in the Archive. */
  function splitByArchive(repos) {
    if (!state.repos.some((r) => typeof r.archived === "boolean")) {
      return { active: repos, archived: [] };
    }
    const now = Date.now();
    const byActivity = state.repos.slice().sort((a, b) => repoActivity(b) - repoActivity(a));
    const floorKeys = new Set(
      byActivity
        .filter((r) => !sameCwd(r.cwd, state.workspaceCwd))
        .slice(0, RAIL_ALWAYS_VISIBLE)
        .map((r) => cwdKey(r.cwd)),
    );
    const active = [];
    const archived = [];
    for (const repo of repos) (repoIsArchived(repo, floorKeys, now) ? archived : active).push(repo);
    return { active, archived };
  }

  function repoLabelFor(cwd) {
    const hit = state.repos.find((r) => sameCwd(r.cwd, cwd));
    return hit?.label || leaf(cwd);
  }

  function repoHasMatch(repo) {
    if (matchesFilter(repo.label) || matchesFilter(leaf(repo.cwd))) return true;
    const { entries } = sessionsForRepo(repo);
    return entries.some((s) => matchesFilter(s.displayName));
  }

  function renderRepo(repo, opts) {
    const key = cwdKey(repo.cwd);
    // Repositories start open until the user folds them.
    const expanded = !state.collapsed[key];
    const sec = document.createElement("section");
    sec.className = "rail-repo" + (repo.available === false ? " unavailable" : "") + (expanded ? "" : " collapsed");
    sec.dataset.expanded = expanded ? "1" : "0";
    sec.dataset.cwd = repo.cwd;

    const head = document.createElement("div");
    head.className = "rail-repo-head";
    head.title = repo.cwd;
    head.setAttribute("role", "button");
    head.tabIndex = 0;
    head.setAttribute("aria-expanded", String(expanded));
    head.setAttribute(
      "aria-label",
      l10n(expanded ? "Collapse {0}" : "Expand {0}", repo.label || leaf(repo.cwd)),
    );

    // Disclosure first, identity second. The folder used to be both — open when
    // expanded, closed when not — which is exactly why no other glyph could
    // replace it: a rocket has no open variant. Splitting them frees the mark
    // to say WHICH project while the chevron says open or closed, and the
    // chevron states it without being pointed at, which dimming does not.
    const chev = document.createElement("span");
    chev.className = "rail-chevron";
    chev.innerHTML = expanded ? ICON.chevronDown : ICON.chevronRight;
    chev.setAttribute("aria-hidden", "true");
    head.appendChild(chev);

    const twisty = document.createElement("span");
    twisty.className = "rail-twisty";
    twisty.innerHTML = repoMarkHTML(repo);
    twisty.setAttribute("aria-hidden", "true");
    const repoColor = repoColorOf(repo);
    if (repoColor) twisty.dataset.repoColor = repoColor;
    head.appendChild(twisty);

    const name = document.createElement("span");
    name.className = "rail-repo-name";
    const label = document.createElement("span");
    label.className = "rail-repo-label";
    label.textContent = repo.label || leaf(repo.cwd);
    name.appendChild(label);
    if (opts.isCurrent) {
      const currentTag = document.createElement("span");
      currentTag.className = "rail-current-tag";
      currentTag.textContent = l10n("Your IDE");
      // Named for what it IS. "Current" read as "the project you are working
      // in", which is a different thing now that history follows the rail — you
      // can be working in another project entirely while the window stays here.
      currentTag.title = l10n("The folder this {0} window has open", "VS Code");
      name.appendChild(currentTag);
    }
    head.appendChild(name);

    // Head click folds, and folds only — same as the desktop rail. Switching
    // projects is deliberately NOT bound to it: one gesture that means "fold"
    // on the project you are in and "switch" on the one you are not is two
    // gestures wearing one coat. The explicit routes are the row's "+" (start a
    // conversation there, which switches) and "Open project" in its ⋯ menu.
    const toggle = () => {
      if (expanded) state.collapsed[key] = true;
      else delete state.collapsed[key];
      saveRailShape();
      render();
    };
    head.onclick = (e) => {
      if (e.target.closest(".rail-repo-actions")) return;
      toggle();
    };
    head.onkeydown = (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      if (e.target !== head) return;
      e.preventDefault();
      head.click();
    };

    const actions = document.createElement("div");
    actions.className = "rail-repo-actions";
    actions.addEventListener("click", (e) => e.stopPropagation());

    // New session on ANY available project. `newSession` carries the cwd now, so
    // the host starts in the project named on the row and moves the selection
    // with it — one message, no reliance on a selectRepo arriving first and
    // being processed before this one.
    const newBeside = () => {
      reportRailInteraction("new");
      vscode.postMessage({ type: "newConversationBeside", cwd: repo.cwd });
    };
    if (repo.available !== false) {
      const add = document.createElement("button");
      add.type = "button";
      add.className = "rail-action-btn";
      add.innerHTML = ICON.squarePen;
      add.title = l10n("New session");
      add.onclick = (e) => {
        e.stopPropagation();
        if (state.conversationEditorAvailable && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          newBeside();
          return;
        }
        // Whatever resume was still in flight is no longer what the user wants.
        cancelPendingResume();
        reportRailInteraction("new");
        vscode.postMessage({ type: "newSession", cwd: repo.cwd });
      };
      add.addEventListener("auxclick", (e) => {
        if (state.conversationEditorAvailable && e.button === 1) {
          e.preventDefault();
          e.stopPropagation();
          newBeside();
        }
      });
      actions.appendChild(add);
    }

    const archiveSupported = typeof repo.archived === "boolean";
    const menuBtn = document.createElement("button");
    menuBtn.type = "button";
    menuBtn.className = "rail-action-btn";
    menuBtn.dataset.projectMenu = "1";
    menuBtn.innerHTML = ICON.ellipsis;
    menuBtn.title = l10n("Project actions");
    menuBtn.setAttribute("aria-label", menuBtn.title);
    const getMenuItems = () => {
      const items = [];
      if (state.conversationEditorAvailable && repo.available !== false) {
        items.push({ label: l10n("New session to the side"), onSelect: newBeside }, null);
      }
      // "Hide project" — the same name and the same message the desktop rail
      // uses for the same act, and it posts `removeProjectFolder` there too.
      // Nothing is deleted on either surface: the folder leaves the list, and
      // Add project brings it back.
      //
      // Only on rows that exist because the user added the folder. `added` is
      // set by the host and absent everywhere else, so this is capability by
      // field presence like the rest; every other row is listed because Grok has
      // run there, and archive is how those are put away.
      if (repo.added) {
        items.push({
          label: l10n("Hide project"),
          icon: ICON.eyeOff,
          title: l10n("Take this project out of the list. Nothing is deleted — the folder stays on disk, and + adds it back."),
          onSelect: async () => {
            const ok = await railDialog({
              title: l10n("Hide “{0}”?", repo.label || leaf(repo.cwd)),
              // The row vanishes from every linked device at once, and a phone
              // editing a file in it loses the route back to its unsaved text.
              // The desk cannot see whether that is happening, so say it first.
              body:
                l10n("Nothing is deleted — the folder stays on disk and Add project brings it back. Any conversation still working in it ends. If a linked device has this project open, unsaved file edits there are lost."),
              confirmLabel: l10n("Hide"),
              danger: true,
            });
            if (ok) vscode.postMessage({ type: "removeProjectFolder", cwd: repo.cwd });
          },
        });
        items.push(null);
      }
      if (archiveSupported) {
        // The verb follows the SECTION this row is drawn in, not the stored
        // flag. Since the age rule arrived those disagree all the time: a
        // project auto-archived for being quiet has no stored flag, and one held
        // in Projects by the always-visible floor may carry `archived: true`. So
        // the menu offered "Move to Projects" on a row already under Projects.
        const inArchive = !!opts.inArchive;
        items.push({
          label: inArchive ? l10n("Move to Projects") : l10n("Archive project"),
          icon: inArchive ? ICON.archiveRestore : ICON.archive,
          title: inArchive
            ? l10n("Show this project under Projects again")
            : l10n("Move this project out of the way. Its conversations stay, and working here brings it back."),
          onSelect: () =>
            vscode.postMessage({
              type: "setRepoArchived",
              cwd: repo.cwd,
              archived: !inArchive,
            }),
        });
        items.push(null);
      }
      // Folder colour — host-persisted, capability-gated the same way as archive
      // (`color` present on catalog rows). Swatch grid, not nested menu, so six
      // hues + none stay one glance away.
      if (colorSupported()) {
        items.push({
          label: l10n("Set color"),
          icon: ICON.palette,
          value: REPO_COLOR_SWATCHES.find(sw => sw.id === repoColorOf(repo))?.label || l10n("None"),
          title: l10n("Tint this project's icon so it is easy to find"),
          onSelect: () => openColorPicker(menuBtn, repo, lastMenuRect),
        });
      }
      // Under the colour, because they answer the same question in the same
      // place: how do I recognise this project at a glance.
      if (iconSupported()) {
        items.push({
          label: l10n("Set icon"),
          icon: ICON.shapes,
          value: railHelpers()?.projectIconLabel?.(repoIconOf(repo)) || l10n("Default folder"),
          title: l10n("Give this project its own icon instead of a folder"),
          onSelect: () => openIconPicker(menuBtn, repo, lastMenuRect),
        });
      }
      if (colorSupported() || iconSupported()) items.push(null);
      items.push({
        label: l10n("Clear all history"),
        icon: ICON.trash,
        danger: true,
        disabled: repo.available === false,
        onSelect: async () => {
          const ok = await railDialog({
            title: l10n("Clear history for “{0}”?", repo.label || leaf(repo.cwd)),
            // The rail runs standalone — every other helper use in this file
            // guards for the bundle being absent, and so must this one.
            body: railHelpers()?.clearHistoryConfirmation(repo.cwd, state.vibeAdvertised)
              || l10n("Every conversation in this project is deleted. This cannot be undone."),
            confirmLabel: l10n("Clear all"),
            danger: true,
          });
          if (ok) vscode.postMessage({ type: "clearAllSessions", cwd: repo.cwd, ...(state.vibeAdvertised ? { vibe: true } : {}) });
        },
      });
      return items;
    };
    menuBtn.onclick = (e) => {
      e.stopPropagation();
      openMenu(menuBtn, getMenuItems());
    };
    actions.appendChild(menuBtn);
    head.appendChild(actions);
    wireRowContextMenu(head, () => menuBtn, getMenuItems);
    sec.appendChild(head);

    if (expanded) sec.appendChild(renderSessions(repo));
    return sec;
  }

  function renderSessions(repo) {
    const body = document.createElement("div");
    body.className = "rail-sessions";
    if (repo.available === false) {
      body.appendChild(note("Unavailable"));
      return body;
    }
    const rows = sessionsForRepo(repo);
    const known = rows.known;
    if (!known) {
      body.appendChild(note("Loading…"));
      return body;
    }
    const q = state.filter.trim();
    const repoNameMatched = !q || matchesFilter(repo.label || leaf(repo.cwd));
    if (q && !repoNameMatched) {
      const hits = uniqueSessionRows(rows.entries)
        .filter((s) => matchesFilter(s.displayName))
        .slice(0, RAIL_EXPANDED);
      for (const s of hits) body.appendChild(renderSession(s, repo, {}));
      if (!hits.length) body.appendChild(note(l10n("No matches.")));
      return body;
    }
    const entries = uniqueSessionRows(rows.entries);
    if (!entries.length) {
      body.appendChild(note(l10n("No sessions yet")));
      return body;
    }
    appendSessionSlice(body, entries, cwdKey(repo.cwd), (s) => renderSession(s, repo, {}));
    return body;
  }

  function note(text) {
    const el = document.createElement("div");
    el.className = "rail-note";
    el.textContent = text;
    return el;
  }

  /**
   * Optimistic selection.
   *
   * The desktop rail lives in the SAME document as the chat, so a click can
   * move the highlight itself and be right. Here the rail is a separate
   * webview: the click posts `resumeSession`, the host loads the conversation,
   * and only the frame coming back moved the highlight — a visible dead beat
   * on a loaded machine. So paint it now and reconcile when the host answers.
   *
   * While a resume is in flight, an `activeId` naming some OTHER conversation
   * is stale by definition — it was sent before the click — and applying it
   * would flick the highlight back to where it started.
   */
  let pendingResume = null;
  function markResuming(id) {
    if (!id) return;
    // Chained clicks keep the ORIGINAL selection as the thing to fall back to;
    // the one we painted a moment ago was never real.
    const previous = pendingResume ? pendingResume.previous : state.activeSessionId;
    if (pendingResume) clearTimeout(pendingResume.timer);
    state.activeSessionId = id;
    pendingResume = {
      id,
      previous,
      // A resume that dies without a word — host restart, a session file that
      // vanished — must not leave the highlight on a conversation nobody opened.
      timer: setTimeout(() => {
        if (!pendingResume || pendingResume.id !== id) return;
        pendingResume = null;
        state.activeSessionId = previous;
        render();
      }, Number(window.__grokRailResumeTimeoutMs) > 0 ? Number(window.__grokRailResumeTimeoutMs) : 8000),
    };
    render();
  }

  /**
   * The host has the click (`sessionOpening`): it ends the open with the
   * conversation or with `failed`, so the 8s give-up stands down -- a cold load
   * can take a minute, and a click can wait behind another view's load. A
   * long timer remains for a host that dies mid-open.
   */
  function noteSessionOpening(msg) {
    if (!pendingResume || !msg || pendingResume.id !== msg.sessionId) return;
    const pending = pendingResume;
    clearTimeout(pending.timer);
    if (msg.failed) {
      pendingResume = null;
      state.activeSessionId = pending.previous;
      render();
      return;
    }
    pending.timer = setTimeout(() => {
      if (pendingResume !== pending) return;
      pendingResume = null;
      state.activeSessionId = pending.previous;
      render();
    }, 10 * 60_000);
    if (msg.queued && !pending.queued) {
      pending.queued = true;
      render();
    }
  }

  /** Whether a host-sent active id may be written to state. */
  function acceptActiveId(id) {
    if (!pendingResume) return true;
    if (id !== pendingResume.id) return false;
    clearTimeout(pendingResume.timer);
    pendingResume = null;
    return true;
  }

  /**
   * Abandon a pending resume because the user asked for something else.
   *
   * The in-flight rule — ignore any active id that is not the one we are
   * waiting for — is right for a frame that was already on the wire, and wrong
   * the moment a NEW action starts: a conversation created after a resume that
   * failed would have its own identity ignored for the rest of the timeout, and
   * then the timer would put the old highlight back. The newest intent wins.
   */
  function cancelPendingResume() {
    if (!pendingResume) return;
    clearTimeout(pendingResume.timer);
    pendingResume = null;
  }

  function worktreeRowTooltip(s) {
    const info = s && s.worktreeInfo;
    if (info && typeof info === "object") {
      const opensOwnVsCodeWindow = info.managed === true && info.inWindow !== true;
      const helpers = railHelpers();
      if (helpers && typeof helpers.formatWorktreeTooltip === "function") {
        return helpers.formatWorktreeTooltip(info, { opensOwnVsCodeWindow });
      }
      const lines = [l10n("Worktree")];
      if (info.branch) lines.push(String(info.branch));
      if (info.path) lines.push(String(info.path));
      if (info.project && info.projectPath) {
        lines.push(l10n("A separate copy of {0} on its own branch. Your checkout at {1} is untouched.", info.project, info.projectPath));
      }
      if (opensOwnVsCodeWindow) {
        lines.push(l10n("Click to open it in its own VS Code window. If that window is already open, VS Code switches to it."));
      }
      return lines.join("\n");
    }
    return s && s.worktreeLabel ? l10n("Worktree: {0}", s.worktreeLabel) : "";
  }

  function renderSession(s, repo, opts) {
    const row = document.createElement("div");
    const targetId = state.editorTarget || (state.openSessionIds && !pendingResume)
      ? state.chatTargetSessionId : state.activeSessionId;
    const active = s.id === targetId;
    const open = !active && state.openSessionIds?.has(s.id);
    row.className = "rail-session" + (active ? " active" : open ? " open" : "");
    const wtTooltip = worktreeRowTooltip(s);
    row.title = wtTooltip || sessionRowName(s);
    row.setAttribute("role", "button");
    row.tabIndex = 0;
    if (active) row.setAttribute("aria-current", "true");
    if (open) row.setAttribute("aria-description", l10n("Open in another chat"));
    row.dataset.sessionId = s.id || "";

    row.onkeydown = (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      if (e.target !== row) return;
      e.preventDefault();
      row.click();
    };

    const agent = makeProviderGlyph(railHelpers().sessionAgentId(s), state.dots[s.id], s.id);

    let branch;
    if (s.managedWorktree || s.worktreeInfo || s.worktreeLabel) {
      branch = document.createElement("span");
      branch.className = "rail-session-branch";
      branch.innerHTML = ICON.gitBranch;
      branch.setAttribute("aria-hidden", "true");
      if (wtTooltip) branch.title = wtTooltip;
    }

    const label = document.createElement("span");
    label.className = "rail-session-name";
    let name = sessionRowName(s);
    if (s.worktreeLabel && name.startsWith("(WT)")) name = name.slice(4).trim() || l10n("Worktree");
    label.textContent = name;
    const isPinned = sessionIsPinned(s);
    const showProject = opts?.recent || opts?.showRepo;
    const cwd = showProject ? railHelpers().railProjectCwd(s) || repo.cwd : repo.cwd;
    let mark;
    if (showProject) {
      const home = state.repos.find((r) => sameCwd(r.cwd, cwd));
      mark = document.createElement("span");
      mark.className = "rail-twisty";
      mark.setAttribute("aria-hidden", "true");
      mark.innerHTML = repoMarkHTML(home);
      const color = repoColorOf(home);
      if (color) mark.dataset.repoColor = color;
    }
    railHelpers().appendSessionIdentity(row, { mark, label, branch,
      project: showProject ? repoLabelFor(cwd) : undefined, time: s.updatedAt, agent });
    // The click is waiting for a load another view started (sessionOpening).
    if (active && pendingResume && pendingResume.queued && pendingResume.id === s.id) {
      row.classList.add("opening");
      const note = document.createElement("span");
      note.className = "rail-session-opening";
      note.textContent = "opening…";
      row.appendChild(note);
    }

    if (isPinned) row.classList.add("pinned");

    const actions = document.createElement("div");
    actions.className = "rail-session-actions";

    const menuBtn = document.createElement("button");
    menuBtn.type = "button";
    menuBtn.className = "rail-action-btn";
    menuBtn.innerHTML = ICON.ellipsis;
    menuBtn.title = l10n("Session actions");
    menuBtn.setAttribute("aria-label", menuBtn.title);
    const openBeside = () => {
      reportRailInteraction("open");
      vscode.postMessage({ type: "openConversationBeside", id: s.id, cwd: s.cwd || repo.cwd });
    };
    menuBtn.onclick = (e) => {
      e.stopPropagation();
      const cwd = s.cwd || repo.cwd;
      openMenu(menuBtn, [
        ...(state.conversationEditorAvailable ? [{ label: l10n("Open to the side"), icon: ICON.columns2, onSelect: openBeside }] : []),
        {
          label: l10n("Rename"),
          icon: ICON.pencil,
          onSelect: async () => {
            const next = await railDialog({
              title: l10n("Rename conversation"),
              input: s.displayName || "",
              confirmLabel: l10n("Rename"),
            });
            if (next == null) return;
            const name = next.trim();
            if (!name || name === s.displayName) return;
            vscode.postMessage({ type: "renameSession", id: s.id, name, cwd });
            paintPendingRename(s.id, name);
          },
        },
        {
          label: l10n("Continue on phone…"),
          icon: ICON.smartphone,
          onSelect: () => vscode.postMessage({ type: "showRemoteHandoff", source: "projects", sessionId: s.id, repoCwd: repo.cwd }),
        },
        // A Recent conversation in a folder that is not one of your projects;
        // the host names the folder only where it can add it.
        ...(s.addableCwd ? [{
          label: l10n("Add to Projects"),
          icon: ICON.folderClosed,
          onSelect: () => vscode.postMessage({ type: "addToProjects", cwd: s.addableCwd }),
        }] : []),
        {
          label: isPinned ? l10n("Unpin conversation") : l10n("Pin conversation"),
          icon: isPinned ? ICON.pinFilled : ICON.pin,
          disabled: !state.pinnedKnown,
          onSelect: () =>
            togglePinnedRow(s, cwd),
        },
        null,
        // Standalone, the rail has no capability table to consult, so it keeps
        // the behaviour it had before there was one. Every surface that can
        // actually reach a Muse conversation loads the helpers and hides this.
        deleteHistorySupported(s.provider) ? {
          label: l10n("Delete"),
          icon: ICON.trash,
          danger: true,
          onSelect: async () => {
            const ok = await railDialog({
              title: s.displayName ? l10n("Delete “{0}”?", s.displayName) : l10n("Delete “session”?"),
              body: l10n("The conversation and its history are removed. This cannot be undone."),
              confirmLabel: l10n("Delete"),
              danger: true,
            });
            if (ok) vscode.postMessage({ type: "deleteSession", id: s.id, name: s.displayName, cwd });
          },
        } : null,
      ]);
    };
    actions.appendChild(menuBtn);
    row.appendChild(actions);
    if (window.matchMedia && window.matchMedia("(hover: hover)").matches) {
      row.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        menuBtn.click();
      });
    }

    // Plain resume — no selectRepo, no window reload. The host already trusts
    // any discovered catalog cwd for local sessions (localTrustedSessionCwds).
    row.onclick = (e) => {
      if (state.conversationEditorAvailable && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        openBeside();
        return;
      }
      if (active && !state.editorTarget && !state.revealActive) return;
      if (!active && !state.editorTarget) markResuming(s.id);
      reportRailInteraction("open");
      vscode.postMessage({
        type: "resumeSession",
        id: s.id,
        cwd: s.cwd || repo.cwd,
        claim: true,
      });
    };
    row.addEventListener("auxclick", (e) => {
      if (state.conversationEditorAvailable && e.button === 1 && !e.target.closest("button")) {
        e.preventDefault();
        openBeside();
      }
    });

    return row;
  }

  function onMessage(msg) {
    if (!msg || typeof msg !== "object") return;
    switch (msg.type) {
      case "conversationEditorAvailable":
        state.conversationEditorAvailable = true;
        break;
      case "projectsRailChatTarget": {
        const openSessionIds = Array.isArray(msg.openSessionIds) ? new Set(msg.openSessionIds) : undefined;
        const sameOpen = openSessionIds?.size === state.openSessionIds?.size
          && (!openSessionIds || [...openSessionIds].every(id => state.openSessionIds?.has(id)));
        const revealActive = msg.revealActive === true;
        if (state.editorTarget === msg.editor && state.chatTargetSessionId === msg.sessionId
          && state.revealActive === revealActive && sameOpen) break;
        state.editorTarget = msg.editor === true;
        state.chatTargetSessionId = msg.sessionId;
        state.openSessionIds = openSessionIds;
        state.revealActive = revealActive;
        render();
        break;
      }
      case "sessionOpening":
        noteSessionOpening(msg);
        break;
      case "recentSessions":
        state.recentSessions = uniqueSessionRows(msg.entries);
        settlePendingRename(state.recentSessions);
        state.dots = Object.assign({}, state.dots, msg.dots || {});
        render();
        break;
      case "providerState":
        state.vibeAdvertised = (msg.providers || []).some(provider => provider.id === "vibe");
        render();
        break;
      case "appPurpose":
        state.appPurpose = msg.value === "coding" ? "coding" : "knowledge";
        break;
      case "projectSetup":
        if (typeof msg.root === "string" && msg.root) state.projectRoot = msg.root;
        // `done` is the only close signal: a failed attempt also stops being
        // busy, and closing on that would throw away the error to be read.
        if (msg.done) {
          state.projectGithub = null;
          closeAddProjectForm();
          break;
        }
        if (msg.busy) state.projectGithub = null;
        else if (addProjectFormApi && msg.github && typeof msg.github === "object") state.projectGithub = msg.github;
        else if (msg.error) state.projectGithub = null;
        if (addProjectFormApi) addProjectFormApi.update({
          ...msg,
          github: state.projectGithub || msg.github,
          githubState: state.githubState || undefined,
          repos: state.githubRepos,
        });
        break;
      case "githubState":
        state.githubState = msg.github && typeof msg.github === "object" ? msg.github : null;
        if (addProjectFormApi) addProjectFormApi.update({ githubState: state.githubState });
        break;
      case "githubRepos":
        state.githubRepos = Array.isArray(msg.repos) ? msg.repos : [];
        if (addProjectFormApi) {
          addProjectFormApi.update({
            repos: state.githubRepos,
            reposTruncated: msg.truncated === true,
            reposError: typeof msg.error === "string" ? msg.error : "",
          });
        }
        break;
      case "repos": {
        const leaving = state.currentCwd;
        state.repos = Array.isArray(msg.entries) ? msg.entries : [];
        settlePendingRepoColor(state.repos);
        state.currentCwd = msg.selectedCwd || "";
        state.activeCwd = msg.activeCwd || "";
        // Older host: no separate workspace root, so fall back to the selection
        // and behave as before rather than losing the marker entirely.
        state.workspaceCwd = msg.workspaceCwd || msg.selectedCwd || "";
        state.canAddProject = msg.canAddProject === true;
        state.canCreateProject = msg.canCreateProject === true;
        state.canCloneProject = msg.canCloneProject === true;
        // Forget projects that have left the catalog — otherwise their rows keep
        // feeding Recent and the search index after they are gone, and the two
        // maps grow for the life of the window.
        //
        // What this deliberately does NOT do is wipe `previewsAsked` wholesale.
        // It used to, so every catalog push re-asked every other project for its
        // rows: measured on a real store that is 18 `listRepoSessions` round
        // trips, each one a session-index pass on the host (~9-30 ms), and
        // `postRepoCatalog()` has 26 call sites — most of which push an
        // unchanged catalog because a selection or a pin moved. A project that
        // is new to the catalog still gets asked, because it has no entry here.
        //
        // Freshness does not depend on the storm. The host re-pushes the
        // affected project's `repoSessions` itself after a rename or a delete
        // (`sendLocalRepoSessionsPreview`, and its comment says why), leaving a
        // project hands its live rows back below, and the selected project is
        // never drawn from this cache at all. The residue is that a project you
        // never visit can show rows from earlier in the window if it was changed
        // from somewhere else — cosmetic, and a reload cures it.
        {
          const live = new Set(state.repos.map((r) => cwdKey(r.cwd)));
          for (const key of Object.keys(state.previewsAsked)) {
            if (!live.has(key)) delete state.previewsAsked[key];
          }
          for (const key of Object.keys(state.previews)) {
            if (!live.has(key)) delete state.previews[key];
          }
        }
        // The selection moved. `currentSessions` still holds the OLD project's
        // rows and the `sessions` frame carries no cwd of its own, so anything
        // rendered between here and its arrival would file A's conversations
        // under B's heading — and stay that way if that refresh never comes
        // (a catalog-only push, or the selected folder disappearing).
        //
        // The rows are not thrown away: they are handed back to the project
        // they belong to, which is where they were always going to be shown.
        if (leaving && !sameCwd(leaving, state.currentCwd)) {
          if (state.currentSessionsKnown) {
            state.previews[cwdKey(leaving)] = {
              entries: state.currentSessions.slice(0, RAIL_EXPANDED),
            };
            state.previewsAsked[cwdKey(leaving)] = true;
          }
          state.currentSessions = [];
          state.currentSessionsKnown = false;
        }
        render();
        requestPreviews();
        break;
      }
      case "sessionRemoved": {
        if (!msg.id) break;
        state.currentSessions = state.currentSessions.filter((s) => s.id !== msg.id);
        const pendingPin = pendingPins.get(msg.id);
        if (pendingPin) clearTimeout(pendingPin.timer);
        pendingPins.delete(msg.id);
        state.pinnedSessions = state.pinnedSessions.filter((s) => s.id !== msg.id);
        if (Array.isArray(state.recentSessions)) state.recentSessions = state.recentSessions.filter((s) => s.id !== msg.id);
        for (const preview of Object.values(state.previews)) {
          const before = preview.entries.length;
          preview.entries = preview.entries.filter((s) => s.id !== msg.id);
          if (typeof preview.total === "number") {
            preview.total = Math.max(0, preview.total - (before - preview.entries.length));
          }
        }
        delete state.dots[msg.id];
        render();
        break;
      }
      case "sessions": {
        // Local `sessions` is the SELECTED project's list — it used to be the
        // workspace root unconditionally, which is why this frame and
        // `repos.selectedCwd` can be trusted to name the same repo (see
        // historyCwdFor). Rows land under `state.currentCwd` on that basis.
        if (msg.offset === 0 || msg.offset == null) {
          state.currentSessions = uniqueSessionRows(msg.entries);
          state.currentSessionsKnown = true;
          settlePendingRename(state.currentSessions);
          if (msg.activeId != null && acceptActiveId(msg.activeId || null)) {
            state.activeSessionId = msg.activeId || null;
          }
          if (msg.dots && typeof msg.dots === "object") {
            Object.assign(state.dots, msg.dots);
          }
          render();
        }
        break;
      }
      case "repoSessions": {
        const key = cwdKey(msg.cwd);
        state.previews[key] = {
          entries: uniqueSessionRows(msg.entries),
          total: msg.total || 0,
        };
        settlePendingRename(state.previews[key].entries);
        if (msg.dots && typeof msg.dots === "object") {
          Object.assign(state.dots, msg.dots);
        }
        render();
        break;
      }
      case "pinnedSessions": {
        state.pinnedSessions = uniqueSessionRows(msg.entries);
        settlePendingPins(msg);
        state.pinnedKnown = true;
        settlePendingRename(state.pinnedSessions);
        if (msg.dots && typeof msg.dots === "object") {
          Object.assign(state.dots, msg.dots);
        }
        render();
        break;
      }
      case "sessionDot": {
        if (msg.id) {
          state.dots[msg.id] = msg.dot;
          for (const el of document.querySelectorAll(`[data-session-dot="${CSS.escape(msg.id)}"]`)) applyDot(el, msg.dot);
        }
        break;
      }
      case "session":
      case "sessionName": {
        if (msg.sessionId && acceptActiveId(msg.sessionId)) {
          state.activeSessionId = msg.sessionId;
          render();
        }
        break;
      }
      default:
        break;
    }
  }

  window.addEventListener("message", (e) => onMessage(e.data));

  const search = document.getElementById("rail-search");
  if (search) {
    search.addEventListener("input", () => {
      state.filter = search.value || "";
      render();
    });
  }

  // Export for tests (happy-dom harness).
  window.__grokProjectsRail = {
    state,
    render,
    onMessage,
    partitionRepos,
    sameCwd,
    colorSupported,
    RAIL_PREVIEW,
    RAIL_EXPANDED,
  };

  // Coming back to the rail is a refresh. Conversations move up the Recent list
  // whenever a turn finishes — including turns driven from a phone, which this
  // view never sees — so a rail restored after being hidden is showing an order
  // that stopped being true while it was away. `ready` is the same push the view
  // does on boot: catalog, then previews for every project.
  //
  // Only on the way IN. Firing on hide would ask a view nobody is looking at to
  // rescan every project's session directory.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    // THIS is where other projects get re-read, and the only place. Recent ranks
    // by transcript mtime, which moves whenever a turn finishes anywhere —
    // including turns driven from a phone this view never sees — so a rail
    // coming back from hidden is showing a stale order and has earned the
    // rescan. Dropping the asked-set makes the `repos` answer to this `ready`
    // re-probe every project.
    //
    // The catalog handler deliberately does not do this. It runs on every
    // `postRepoCatalog()` — 26 call sites, most of them a selection or a pin
    // moving — and each rescan is one session-index pass per project on the
    // host. Becoming visible is rare and is a real signal; a catalog push is
    // neither.
    state.previewsAsked = {};
    vscode.postMessage({ type: "ready" });
  });

  vscode.postMessage({ type: "ready" });
})();
