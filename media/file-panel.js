(function (root) {
  "use strict";

  const DEFAULT_WIDTH = 280;
  const MIN_WIDTH = 200;
  const MIN_CHAT_WIDTH = 280;
  const MOBILE_BREAKPOINT = 640;
  const EDITABLE_KINDS = new Set(["markdown", "json", "text"]);
  const PULL_AGENT_MESSAGE = "Pull the latest changes for this branch from the remote, resolve any conflicts, and tell me what changed.";
  const PULL_REQUEST_AGENT_MESSAGE = "Open a draft pull request for this branch using its commits for the title and description.";
  const PUSH_BRANCH_AGENT_MESSAGE = "Push this branch to the remote and set its upstream.";
  function l10n(key, ...args) {
    const fn = root.GrokWebviewHelpers && root.GrokWebviewHelpers.l10n;
    if (typeof fn === "function") return fn(key, ...args);
    return args.length
      ? key.replace(/\{(\d+)\}/g, (match, index) => (index in args ? String(args[index]) : match))
      : key;
  }
  // Shared Seti lookup data. Hosts provide only a URL rooted in their own
  // scheme; the component chooses the asset and the browser lazily loads icons
  // that actually appear on screen. This keeps Node work and SVG/data-URL
  // payloads out of both the Electron injection and the phone round trip.
  const FILE_ICON_BY_NAME = {
    "package.json": "npm", "package-lock.json": "npm", "yarn.lock": "yarn",
    "pnpm-lock.yaml": "yarn", "cargo.toml": "rust", "cargo.lock": "lock",
    "go.mod": "go", "go.sum": "go", gemfile: "ruby", "gemfile.lock": "lock",
    dockerfile: "docker", "docker-compose.yml": "docker", "docker-compose.yaml": "docker",
    "compose.yml": "docker", "compose.yaml": "docker", makefile: "config",
    "cmakelists.txt": "config", "tsconfig.json": "typescript", "jsconfig.json": "javascript",
    ".gitignore": "git_ignore", ".gitattributes": "git", ".gitmodules": "git",
    ".editorconfig": "editorconfig", ".eslintrc": "config", ".eslintrc.js": "javascript",
    ".eslintrc.cjs": "javascript", ".eslintrc.json": "json", ".prettierrc": "config",
    ".prettierrc.js": "javascript", ".prettierrc.json": "json", ".env": "config",
    ".env.local": "config", ".env.development": "config", ".env.production": "config",
    license: "license", "license.md": "license", "license.txt": "license",
    "readme.md": "markdown", readme: "markdown", "changelog.md": "markdown",
  };
  const FILE_ICON_BY_SUFFIX = {
    ".d.ts": "typescript", ".test.ts": "typescript", ".spec.ts": "typescript",
    ".test.tsx": "react", ".spec.tsx": "react", ".test.js": "javascript",
    ".spec.js": "javascript", ".test.jsx": "react", ".spec.jsx": "react",
    ".module.css": "css", ".module.scss": "sass", ".module.sass": "sass",
  };
  const FILE_ICON_BY_EXTENSION = {
    js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "react",
    ts: "typescript", tsx: "react", json: "json", jsonc: "json", css: "css",
    scss: "sass", sass: "sass", less: "less", styl: "stylus", html: "html",
    htm: "html", xhtml: "html", vue: "vue", svelte: "svelte", md: "markdown",
    mdx: "markdown", markdown: "markdown", yml: "yml", yaml: "yml", xml: "xml",
    svg: "svg", png: "image", jpg: "image", jpeg: "image", gif: "image",
    webp: "image", ico: "image", bmp: "image", avif: "image", py: "python",
    pyi: "python", pyw: "python", go: "go", rs: "rust", java: "java", jar: "java",
    kt: "kotlin", kts: "kotlin", c: "c", h: "c", cpp: "cpp", cc: "cpp",
    cxx: "cpp", hpp: "cpp", hh: "cpp", cs: "c-sharp", fs: "f-sharp",
    fsx: "f-sharp", rb: "ruby", erb: "ruby", php: "php", swift: "swift",
    lua: "lua", ps1: "powershell", psm1: "powershell", psd1: "powershell",
    sh: "shell", bash: "shell", zsh: "shell", fish: "shell", bat: "shell",
    cmd: "shell", pdf: "pdf", zip: "zip", gz: "zip", tgz: "zip", "7z": "zip",
    rar: "zip", tar: "zip", mp4: "video", webm: "video", mov: "video",
    avi: "video", mkv: "video", mp3: "audio", wav: "audio", ogg: "audio",
    flac: "audio", ttf: "font", otf: "font", woff: "font", woff2: "font",
    eot: "font", graphql: "graphql", gql: "graphql", prisma: "prisma", sql: "db",
    db: "db", sqlite: "db", sqlite3: "db", toml: "config", ini: "config",
    cfg: "config", conf: "config", env: "config", lock: "lock", ipynb: "notebook",
    hex: "hex", ex: "elixir", exs: "elixir", clj: "clojure", cljs: "clojure",
    cljc: "clojure", dart: "dart", elm: "elm", hs: "haskell", lhs: "haskell",
    ml: "ocaml", mli: "ocaml", asm: "asm", s: "asm", nim: "nim", zig: "zig",
    cr: "crystal", vala: "vala", d: "d", tf: "terraform", tfvars: "terraform",
    hcl: "terraform", bicep: "bicep", res: "rescript", resi: "rescript",
    re: "reasonml", rei: "reasonml", ejs: "ejs", pug: "pug", jade: "pug",
    hbs: "mustache", mustache: "mustache", docx: "word", doc: "word", rtf: "word",
    babelrc: "babel", gitignore: "git_ignore",
  };
  const MONOCHROME_FILE_ICONS = new Set([
    "asm", "audio", "babel", "c", "clock", "clojure", "d", "dart", "db", "default",
    "editorconfig", "f-sharp", "font", "haskell", "lock", "lua", "ocaml", "pdf", "pug",
    "reasonml", "rust", "settings", "svelte", "svg", "swift", "vala", "video", "vue",
    "word", "yarn",
  ]);

  function defaultFileIconId(kind, name) {
    if (kind === "dir") return "folder";
    const lower = String(name || "").replace(/\\/g, "/").split("/").pop().toLowerCase();
    if (FILE_ICON_BY_NAME[lower]) return FILE_ICON_BY_NAME[lower];
    for (const suffix of Object.keys(FILE_ICON_BY_SUFFIX)) {
      if (lower.endsWith(suffix)) return FILE_ICON_BY_SUFFIX[suffix];
    }
    const dot = lower.lastIndexOf(".");
    const extension = dot >= 0 ? lower.slice(dot + 1) : "";
    if (extension && FILE_ICON_BY_EXTENSION[extension]) return FILE_ICON_BY_EXTENSION[extension];
    if (lower.startsWith(".") && dot === 0) return "config";
    return "default";
  }

  function fileName(relPath) {
    const parts = String(relPath || "").replace(/\\/g, "/").split("/").filter(Boolean);
    return parts.length ? parts[parts.length - 1] : String(relPath || "") || "untitled";
  }

  /**
   * Workspace-relative form for "Copy relative path". Listings always use `/`
   * (`file-tree` `childRel`); keep that, including on a Windows desk — it is
   * what the composer and grok accept, and it is what the tree already shows.
   */
  function relativeCopyPath(relPath) {
    return String(relPath || "").replace(/\\/g, "/");
  }

  /**
   * Filesystem root of a panel scope. Production mounts put the host cwd in
   * `id` (desktop `value.root`, remote `cwd`) and the same path in `title`.
   * Tests may use a synthetic id and keep the real root in `title`.
   */
  function scopeCwd(scope) {
    if (!scope) return "";
    const id = String(scope.id || "");
    const title = String(scope.title || "");
    if (/[\\/]/.test(id)) return id;
    if (/[\\/]/.test(title)) return title;
    return id || title;
  }

  /**
   * Join a host cwd to a workspace-relative path using the **desk's** separator.
   * A phone client must not invent `/` just because it is POSIX: a backslash
   * anywhere in `cwd` means the desk is Windows (`C:\repo\src\foo.ts`, never
   * `C:\repo/src/foo.ts`).
   */
  function joinHostPath(root, relPath) {
    const cwd = String(root || "");
    const parts = String(relPath || "").replace(/\\/g, "/").split("/").filter(Boolean);
    if (!parts.length) return cwd;
    const sep = cwd.includes("\\") ? "\\" : "/";
    const base = cwd.replace(/[\\/]+$/, "");
    const tail = parts.join(sep);
    if (!base) return sep + tail;
    return base + sep + tail;
  }

  function scopeKey(scopeId, relPath) {
    return String(scopeId || "") + "\0" + String(relPath || "");
  }

  function makeScopeState(scope) {
    return {
      scope,
      tabs: new Map(),
      order: [],
      activeRelPath: null,
      tree: null,
      rootLoad: null,
      // Per-scope, because the panel element is shared: a refresh left running
      // on the project you just left must not dim or freeze the one you
      // switched to.
      refreshing: false,
      filter: "",
      // The Changes view, per scope for the same reason the tree is: the panel
      // element is shared, and a commit message typed against one project must
      // not appear over another.
      changes: {
        snapshot: null,
        pullRequests: new Map(),
        creatingPullRequest: null,
        loading: false,
        loadSeq: 0,
        error: "",
        /** "no-git" and "not-a-repo" hide the view; "failed" shows the reason. */
        errorKind: "",
        message: "",
        /** null when not naming a branch; a string while the field is open. */
        branchDraft: null,
        /** The path whose diff is open, or null for the list. */
        diffPath: null,
        diffPatch: "",
        diffTruncated: false,
        diffLoading: false,
        diffError: "",
        /**
         * Fences a superseded diff read, exactly as `loadSeq` does for the
         * list. A reconnect re-asks for the open diff while the previous
         * connection's request is still unresolved; without this the older
         * one's late answer lands on top of the newer one's.
         */
        diffSeq: 0,
        /** Outcome of the last run, shown until the next one starts. */
        notice: null,
        running: false,
      },
    };
  }

  function makeTab(scopeId, result) {
    const text = result.kind !== "env" && typeof result.text === "string" ? result.text : "";
    return {
      key: scopeKey(scopeId, result.relPath),
      scopeId,
      relPath: result.relPath,
      kind: result.kind,
      env: result.kind === "env" ? result.env : undefined,
      dataUrl: result.dataUrl,
      pretty: !!result.pretty,
      baselineText: text,
      draftText: text,
      stamp: result.stamp,
      // The identity belongs to the file that was opened. Overwrite may refresh
      // its version stamp, but never adopts a different absolute target.
      expectedAbsPath: result.absPath,
      mode: result.kind === "markdown" ? "preview" : "read",
      missing: !!result.missing,
      editing: !!result.missing,
      dirty: false,
      saving: false,
      sentText: null,
      conflict: false,
      notice: "",
      readSeq: 0,
      saveSeq: 0,
      error: "",
    };
  }

  function applyDraft(tab, text) {
    tab.draftText = String(text);
    tab.dirty = tab.draftText !== tab.baselineText
      || (tab.saving && tab.sentText !== null && tab.draftText !== tab.sentText);
    return tab;
  }

  /**
   * Is there anything for Save to do?
   *
   * `dirty` answers "has this been EDITED", and everything that asks the person
   * a question reads it: the close prompt, the tab dot, the page's own unload
   * guard. A file that does not exist yet has been edited by nobody, so it must
   * not claim so — open one on a phone and an untouched buffer would otherwise
   * make a reload say "changes you made may not be saved". But it still has
   * something to save: the buffer IS the file, and saving is what creates it.
   * Those are two different questions, so they get two different functions.
   */
  function savable(tab) {
    return !!(tab.dirty || tab.missing);
  }

  function applySaveSuccess(tab, sentText, result) {
    // The remote editor learned this the hard way: the textarea remains live
    // while Save is in flight. Only the captured payload reached the host.
    tab.baselineText = sentText;
    tab.missing = false;
    tab.stamp = result.stamp;
    tab.sentText = null;
    tab.saving = false;
    tab.conflict = false;
    tab.dirty = tab.draftText !== sentText;
    // Saving does not mean "I am finished with this file". Dropping out of edit
    // mode on every successful save meant a save mid-thought threw you back to
    // the read view and you had to click Edit again to carry on — for the very
    // common case of saving as you work. You leave editing by asking to.
    tab.editing = true;
    tab.notice = tab.dirty ? "Saved — you have typed more since." : "Saved.";
    return tab;
  }

  function anyDirty(scopes) {
    for (const state of scopes.values()) {
      for (const tab of state.tabs.values()) if (tab.dirty) return true;
    }
    return false;
  }

  function defaultConfirm(request) {
    const primary = request.actions && request.actions[0];
    const ok = typeof root.confirm === "function"
      ? root.confirm(request.title + "\n\n" + request.body)
      : false;
    return Promise.resolve(ok && primary ? primary.id : "cancel");
  }

  function panelIcon(side) {
    const x = side === "left" ? 9 : 15;
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M' + x + ' 3v18"/></svg>';
  }

  // Title-strip shrink. Named states (not raw widths) so CSS and tests share
  // one decision. Compact / extreme only shrink the PROJECT TITLE now — tabs
  // are planned by `planStrip` (A named / B icon-only inactive / C chip).
  // Breakpoints are against the panel's own width. No tabs → neither class.
  const STRIP_COMPACT_MAX = 360;
  const STRIP_EXTREME_MAX = 240;
  const STRIP_CHIP_WIDTH = 36;

  function stripShrinkState(panelWidth, tabCount) {
    const width = Number(panelWidth) || 0;
    const tabs = Number(tabCount) || 0;
    if (tabs <= 0 || width <= 0) return { compact: false, extreme: false };
    return {
      compact: width <= STRIP_COMPACT_MAX,
      extreme: width <= STRIP_EXTREME_MAX,
    };
  }

  function stripRange(n) {
    const out = [];
    for (let i = 0; i < n; i++) out.push(i);
    return out;
  }

  function stripSum(values) {
    let total = 0;
    for (const value of values) total += Number(value) || 0;
    return total;
  }

  /**
   * Pure layout planner for the file-panel tab strip.
   *
   * State A (fits): folder+name title, every tab is icon+name and its own X.
   * State B (tight): inactive tabs demote to icon-only (dirty dot kept) BEFORE
   *   any tab is hidden; active keeps icon+name+X; title may drop to icon-only.
   * State C (minimal): folder icon + the active tab + one chip ("2" and a chevron) holding the rest.
   *
   * `preferChip` SKIPS B. On a touch screen an icon-only tab is an anonymous
   * square — three open files became three identical glyphs, and the strip
   * grew a second ✕ a thumb's width from the one that closes the whole panel.
   * A phone gets the named tab it is on and a menu for the rest, which is also
   * the only place the other files can be closed from. On a desk B still earns
   * its keep: a mouse has hover titles and the row has room for real names.
   *
   * No layout: stripWidth<=0 (happy-dom) always returns A so DOM tests see every
   * tab. The renderer measures real widths and applies this plan in at most two
   * passes — it never scrolls the strip.
   */
  function planStrip(input) {
    const src = input || {};
    const stripWidth = Number(src.stripWidth) || 0;
    const titleWidth = Math.max(0, Number(src.titleWidth) || 0);
    const titleIconWidth = Math.max(0, Number(src.titleIconWidth) || 0);
    const trailingWidth = Math.max(0, Number(src.trailingWidth) || 0);
    const tabCount = Math.max(0, Math.floor(Number(src.tabCount) || 0));
    const activeIndex = Number.isInteger(src.activeIndex) ? src.activeIndex : -1;
    const tabFullWidths = Array.isArray(src.tabFullWidths) ? src.tabFullWidths : [];
    const tabIconWidths = Array.isArray(src.tabIconWidths) ? src.tabIconWidths : [];
    const chipWidth = Math.max(0, Number(src.chipWidth) || STRIP_CHIP_WIDTH);
    const slack = Math.max(0, Number(src.slack) || 0);
    const preferChip = !!src.preferChip;
    const all = stripRange(tabCount);
    const fullModes = all.map(() => "full");

    function result(state, title, visible, overflow, tabModes) {
      return { state: state, title: title, visible: visible, overflow: overflow, tabModes: tabModes };
    }

    if (tabCount <= 0 || stripWidth <= 0) {
      return result("a", "full", all, [], fullModes);
    }

    const avail = Math.max(0, stripWidth - trailingWidth - slack);
    const fullAt = (i) => Number(tabFullWidths[i]) || 0;
    const iconAt = (i) => Number(tabIconWidths[i]) || 0;
    const allFull = stripSum(all.map(fullAt));

    if (titleWidth + allFull <= avail) {
      return result("a", "full", all, [], fullModes);
    }

    const bModes = all.map((i) => (i === activeIndex ? "full" : "icon"));
    const bTabs = stripSum(all.map((i) => (i === activeIndex ? fullAt(i) : iconAt(i))));
    // Leftover space names MORE tabs, most-recently-opened first (owner: with
    // room, show 2-3 names including the current one; icons for the rest).
    const promoteIdles = (modes, budget) => {
      let leftover = budget;
      const out = modes.slice();
      for (let k = all.length - 1; k >= 0; k--) {
        if (k === activeIndex || out[k] !== "icon") continue;
        const gain = fullAt(k) - iconAt(k);
        if (gain <= leftover) {
          out[k] = "full";
          leftover -= Math.max(0, gain);
        }
      }
      return out;
    };
    // B has nothing to say when NOTHING is selected. Its whole idea is "keep
    // the current file named, demote the rest to icons" — with no current file
    // (the Changes list or the tree is what you are looking at) every tab
    // demotes, and the strip becomes a row of anonymous glyphs: no name to
    // read, and no X either, since an icon-only tab hides its close. Three
    // files open and no way to shut any of them, which is exactly the strip
    // the owner photographed. C answers the same width honestly — one … chip
    // that lists every file by name with its own close beside it.
    if (!preferChip && activeIndex >= 0) {
      if (titleWidth + bTabs <= avail) {
        return result("b", "full", all, [], promoteIdles(bModes, avail - titleWidth - bTabs));
      }
      if (titleIconWidth + bTabs <= avail) {
        return result("b", "icon", all, [], promoteIdles(bModes, avail - titleIconWidth - bTabs));
      }
    }

    const visible = activeIndex >= 0 && activeIndex < tabCount ? [activeIndex] : [];
    const overflow = all.filter((i) => i !== activeIndex);
    const cModes = all.map((i) => (i === activeIndex ? "full" : "icon"));
    // C used to give up the project name unconditionally, which was right when
    // C only ever happened under real pressure. `preferChip` reaches it with
    // room to spare — one tab and a chip on a phone — and dropping the name
    // there left a folder glyph beside an empty strip. Ask instead.
    const cTabs = (visible.length ? fullAt(activeIndex) : 0) + (overflow.length ? chipWidth : 0);
    const cTitle = titleWidth + cTabs <= avail ? "full" : "icon";
    return result("c", cTitle, visible, overflow, cModes);
  }

  /* ------------------------------------------------------------------ *
   * The Changes view — pure helpers
   *
   * Everything here answers ONE question: is it safe to walk away? The
   * wording rules follow from that. Say the answer, not the inputs to it;
   * say each fact once; and never make somebody add two numbers together to
   * find out whether their work is somewhere safe.
   * ------------------------------------------------------------------ */

  /** How one row reads. Short, because the row also carries the path. */
  const CHANGE_WORD = { M: "Modified", A: "Added", D: "Deleted", R: "Renamed", U: "Conflict", "?": "Added" };

  function changeWord(status) {
    return CHANGE_WORD[status] || "Changed";
  }

  /**
   * The one line at the top of the view.
   *
   * Ordered by what would hurt: a conflict blocks everything, uncommitted work
   * is the thing that gets lost, unpushed work is safe on this machine but not
   * anywhere else, and only when none of those apply is there good news.
   *
   * "on this machine" is deliberate on the unpushed line. On a cloud machine
   * the person may never see that disk again, and "committed" alone reads as
   * finished when it is not.
   */
  function changesHeadline(snapshot) {
    const snap = snapshot || {};
    const files = Array.isArray(snap.files) ? snap.files : [];
    const conflicts = files.filter((file) => file && file.status === "U").length;
    if (conflicts) {
      return { tone: "warn", text: conflicts === 1 ? "1 file has conflicts" : conflicts.toLocaleString("en-US") + " files have conflicts" };
    }
    if (files.length) {
      // Deliberately NOT the warning tone — see the note on .gfp-changes-warn.
      return { tone: "note", text: files.length === 1 ? "1 file not committed" : files.length.toLocaleString("en-US") + " files not committed" };
    }
    const ahead = Number(snap.ahead) || 0;
    if (ahead > 0) {
      const noun = ahead === 1 ? "1 commit" : ahead.toLocaleString("en-US") + " commits";
      return { tone: "note", text: noun + " saved here but not pushed" };
    }
    if (snap.unborn) return { tone: "ok", text: "Nothing committed yet" };
    return { tone: "ok", text: "Everything is committed and pushed" };
  }

  /**
   * The branch chip's text, and whether to say anything about the remote.
   *
   * `behind` is only ever as fresh as the last fetch, and the view does not
   * fetch — so it is phrased as a fact about what was last seen rather than as
   * a live count, and it is dropped entirely when it is zero.
   */
  function changesBranchLine(snapshot) {
    const snap = snapshot || {};
    if (snap.detached) return { branch: "Detached HEAD", note: "Not on a branch" };
    const branch = snap.branch || "";
    if (!branch) return { branch: "No branch", note: "" };
    if (!snap.hasRemote) return { branch: branch, note: "No remote" };
    if (!snap.hasUpstream) return { branch: branch, note: "Not on the remote yet" };
    const behind = Number(snap.behind) || 0;
    if (behind > 0) {
      return { branch: branch, note: (behind === 1 ? "1 commit" : behind + " commits") + " on the remote you do not have" };
    }
    return { branch: branch, note: "" };
  }

  /**
   * The agent action paired with the branch state.
   *
   * A branch with an upstream can always be pulled (the panel does not auto-
   * fetch, so behind === 0 does not mean the remote is still at HEAD). A local
   * branch that is not on the remote yet has nothing to pull; once it has a
   * commit, pushing it to the remote is the matching action.
   */
  function changesBranchAction(snapshot) {
    const snap = snapshot || {};
    if (!snap.hasRemote || snap.detached || !snap.branch) return null;
    if (snap.hasUpstream) {
      return {
        kind: "pull",
        label: l10n("Ask agent to pull"),
        title: l10n("Drafts a message asking the agent to pull the latest commits for this branch"),
        message: PULL_AGENT_MESSAGE,
      };
    }
    if (snap.unborn) return null;
    return {
      kind: "push",
      label: l10n("Ask agent to push branch"),
      title: l10n("Drafts a message asking the agent to push this branch to the remote"),
      message: PUSH_BRANCH_AGENT_MESSAGE,
    };
  }

  /** Insert `<wbr>` after `/` and `-` so long slugs wrap cleanly there first
   *  while preserving exact `textContent` and clipboard copy. */
  function appendWrappedBranchName(el, name, doc) {
    const text = String(name || "");
    const parts = text.split(/(?<=[/-])/);
    for (let i = 0; i < parts.length; i++) {
      if (parts[i]) el.appendChild(doc.createTextNode(parts[i]));
      if (i < parts.length - 1) el.appendChild(doc.createElement("wbr"));
    }
  }

  /**
   * Whether this file's diff offers "Discard these changes".
   *
   * The host's `canRevertFile` in `src/git-status.ts` is the authority and
   * refuses the same set; a webview cannot import it, so the predicate is
   * carried twice and `test/changes-view.dom.test.ts` pins them together. Only
   * `M` and `D` are in HEAD under this path, and only for those can
   * `git checkout HEAD -- <path>` keep the promise the confirmation makes.
   */
  function canDiscard(file) {
    if (!file) return false;
    return file.status === "M" || file.status === "D";
  }

  /**
   * What the primary button does and says.
   *
   * Its label is the whole promise — which is why there is no confirmation
   * dialog repeating it back. The cases that DO get a dialog are the ones the
   * label cannot make safe: discarding a file, and pushing the branch everyone
   * else builds on.
   */
  function changesPrimaryAction(snapshot, opts) {
    const snap = snapshot || {};
    const message = String((opts && opts.message) || "").trim();
    const files = Array.isArray(snap.files) ? snap.files : [];
    const conflicted = files.some((file) => file && file.status === "U");
    const canPush = !!snap.hasRemote && !snap.detached && !!snap.branch;
    if (files.length) {
      if (conflicted) {
        return { op: null, label: "Commit", disabled: true, hint: "Resolve the conflicts first." };
      }
      return {
        op: "commit",
        push: canPush,
        label: canPush ? "Commit and push" : "Commit",
        disabled: !message,
        hint: !snap.hasRemote ? "This project has no remote. Commit saves your work here."
          : message ? "" : "Describe what changed, then commit.",
      };
    }
    const ahead = Number(snap.ahead) || 0;
    if (ahead > 0 && canPush) {
      return { op: "push", label: ahead === 1 ? "Push 1 commit" : "Push " + ahead.toLocaleString("en-US") + " commits", disabled: false, hint: "" };
    }
    if (ahead > 0) {
      const hint = !snap.hasRemote
        ? "This project has no remote to push to."
        : "You are not on a branch, so there is nothing to push to.";
      return { op: null, label: "Push", disabled: true, hint: hint };
    }
    const pr = opts && opts.pullRequest;
    const hint = pullRequestHint(pr?.notice);
    if (pr?.kind === "create") return { op: "createPr", label: l10n("Create pull request"), disabled: false, hint: "" };
    if (pr?.kind === "view") return { op: "viewPr", label: l10n("View pull request"), disabled: false, hint: "" };
    if (pr?.kind === "ask") return { op: "askPr", label: l10n("Ask the agent to open a pull request"), disabled: false, hint };
    return { op: null, label: "Commit", disabled: true, hint };
  }

  function pullRequestHint(notice) {
    if (notice === "Try again when GitHub is reachable.") return l10n("Try again when GitHub is reachable.");
    if (notice === "Connect GitHub in Settings to create pull requests here.") return l10n("Connect GitHub in Settings to create pull requests here.");
    if (notice === "Ask the agent to check which upstream repository should receive the pull request.") {
      return l10n("Ask the agent to check which upstream repository should receive the pull request.");
    }
    if (notice === "Update your branch and push it before opening a pull request.") {
      return l10n("Update your branch and push it before opening a pull request.");
    }
    return notice || "";
  }

  function pullRequestKey(snapshot) {
    if (!snapshot?.branch || !snapshot.head || !snapshot.hasRemote
      || snapshot.detached || snapshot.ahead !== 0 || snapshot.files?.length) return null;
    return JSON.stringify([snapshot.branch, snapshot.head, snapshot.upstream]);
  }

  function pullRequestStateLabel(state) {
    if (state === "Draft") return l10n("Draft");
    if (state === "Open") return l10n("Open");
    if (state === "Merged") return l10n("Merged");
    return l10n("Closed");
  }

  /**
   * The second commit button.
   *
   * The primary promises the safe thing — recorded AND somewhere other than
   * this machine — and on a cloud box that is the right default nearly every
   * time. But "write this down, I am not ready to publish it" is a real
   * intention, and until now the only way to express it was to press nothing.
   *
   * It appears ONLY when the primary would also push. Where there is no remote
   * or no branch the primary already says just "Commit", and a second button
   * saying the same thing is a choice with one outcome.
   *
   * Side by side, "Commit" and "Commit and push" name the two outcomes
   * directly. The short caption keeps both choices readable on a phone.
   */
  function changesCommitOnlyAction(snapshot, opts) {
    const primary = changesPrimaryAction(snapshot, opts);
    if (primary.op !== "commit" || !primary.push) {
      return { show: false, label: "Commit", disabled: true };
    }
    return { show: true, label: "Commit", disabled: primary.disabled };
  }

  /**
   * Split a unified patch into rows to paint.
   *
   * Only the parts a reader uses: the hunk headers as separators, and the
   * added/removed/context lines with their real line numbers. `diff --git`,
   * index lines and mode bits are dropped — they are true and nobody reads
   * them, which is the definition of the noise this view is trying not to be.
   */
  function parseUnifiedDiff(patch) {
    const rows = [];
    const text = typeof patch === "string" ? patch : "";
    if (!text) return rows;
    let oldNo = 0;
    let newNo = 0;
    let inHunk = false;
    const lines = text.split(/\r?\n/);
    if (lines.length && lines[lines.length - 1] === "") lines.pop();
    for (const raw of lines) {
      if (raw.slice(0, 2) === "@@") {
        const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(raw);
        if (match) {
          oldNo = Number(match[1]) || 0;
          newNo = Number(match[2]) || 0;
          inHunk = true;
          rows.push({ kind: "hunk", text: String(match[3] || "").trim(), oldNo: null, newNo: null });
          continue;
        }
      }
      if (!inHunk) continue;
      const marker = raw.charAt(0);
      if (marker === "+") {
        rows.push({ kind: "add", text: raw.slice(1), oldNo: null, newNo: newNo });
        newNo += 1;
      } else if (marker === "-") {
        rows.push({ kind: "del", text: raw.slice(1), oldNo: oldNo, newNo: null });
        oldNo += 1;
      } else if (marker === "\\") {
        // "\ No newline at end of file" — real, and not a line of anybody's file.
        rows.push({ kind: "meta", text: raw.slice(2), oldNo: null, newNo: null });
      } else if (marker === " " || raw === "") {
        rows.push({ kind: "ctx", text: raw.slice(1), oldNo: oldNo, newNo: newNo });
        oldNo += 1;
        newNo += 1;
      }
    }
    return rows;
  }

  /** Adapt parsed patch rows to chat.js's shared inline diff renderer. */
  function patchRowsToDiffHunks(rows) {
    const hunks = [];
    let hunk = null;
    for (const row of rows) {
      if (row.kind === "hunk") { hunk = null; continue; }
      if (row.kind !== "add" && row.kind !== "del" && row.kind !== "ctx") continue;
      if (!hunk) {
        hunk = { site: {}, result: { lines: [] } };
        hunks.push(hunk);
      }
      if (hunk.site.oldLine == null && row.oldNo != null) hunk.site.oldLine = row.oldNo;
      if (hunk.site.newLine == null && row.newNo != null) hunk.site.newLine = row.newNo;
      hunk.result.lines.push({ type: row.kind, text: row.text });
    }
    return hunks;
  }

  /**
   * The +N −M pair as DOM, in the product's diff palette.
   *
   * Three places print this pair now — the file row, the total on the headline
   * and the open file's own diff header — and a fourth (the turn card) prints
   * it in chat.js. Colour is not decoration on these two numbers: green and
   * red are what say WHICH is which without reading the sign, and a grey pair
   * reads as a measurement of something else entirely.
   */
  function appendCountLabel(host, label, doc) {
    if (!label) return host;
    for (const part of label.split(" ")) {
      const span = doc.createElement("span");
      span.className = part.charAt(0) === "+" ? "gfp-change-add" : "gfp-change-del";
      span.textContent = part;
      host.appendChild(span);
    }
    return host;
  }

  /** "+12 −3" summed over every file, or "" when no file carries counts. */
  function changeTotalLabel(files) {
    const list = Array.isArray(files) ? files : [];
    let added = 0;
    let deleted = 0;
    let known = false;
    for (const file of list) {
      if (!file) continue;
      if (typeof file.added === "number") { added += file.added; known = true; }
      if (typeof file.deleted === "number") { deleted += file.deleted; known = true; }
    }
    if (!known) return "";
    return changeCountLabel({ added: added, deleted: deleted });
  }

  /** "+12 −3", or "" when there is nothing knowable to say. */
  function changeCountLabel(file) {
    const entry = file || {};
    const added = typeof entry.added === "number" ? entry.added : null;
    const deleted = typeof entry.deleted === "number" ? entry.deleted : null;
    if (added === null && deleted === null) return "";
    const parts = [];
    if (added) parts.push("+" + added.toLocaleString("en-US"));
    if (deleted) parts.push("\u2212" + deleted.toLocaleString("en-US"));
    return parts.join(" ");
  }

  const ICON = {
    warning: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.1 2.8a1 1 0 0 1 1.8 0l5.2 9a1 1 0 0 1-.9 1.5H2.8a1 1 0 0 1-.9-1.5zM8 6v2.8m0 2v.1"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
    chevronRight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>',
    chevronDown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
    file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>',
    folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>',
    // lucide `folder-open` — the current project. Outline like its
    // closed twin; the open state is the shape, never a fill.
    folderOpen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/></svg>',
    // lucide maximize-2 / minimize-2 — expand the panel over chat, then restore.
    // lucide `maximize` / `minimize` (corner brackets) — the owner's explicit
    // pick over the -2 diagonal-arrow variants.
    maximize: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></svg>',
    restore: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/></svg>',
    // lucide `refresh-cw` — re-list from disk. A listing is cached for the
    // lifetime of the scope and nothing invalidates it, so a file the agent
    // wrote a moment ago is invisible until somebody asks again (#134).
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    // book-open-text / code — the two Markdown modes, kept as the icon pair the
    // desktop panel has always used rather than a worded toggle. A worded
    // button made Markdown the odd one out beside the pencil every other text
    // file gets.
    preview: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 7v14"/><path d="M16 12h2"/><path d="M16 8h2"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/><path d="M6 12h2"/><path d="M6 8h2"/></svg>',
    code: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/></svg>',
    // lucide `git-branch` — the Changes view. A branch, not a diff glyph:
    // the question the view answers is "where is my work", and a branch is the
    // shape people already read that way.
    branch: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="6" x2="6" y1="3" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/></svg>',
    // lucide `undo-2` — restore a file to the last commit.
    undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/></svg>',
    // lucide `arrow-up-from-line` — push. Up and away from here.
    push: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m18 9-6-6-6 6"/><path d="M12 3v14"/><path d="M5 21h14"/></svg>',
    pencil: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 19-7-7 7-7M5 12h14"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg>',
    external: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 5h6v6m0-6-9 9M19 13v6H5V5h6"/></svg>',
  };

  /**
   * Every panel this module has made, so it can answer what is on screen.
   *
   * The page's Back handling has to know which overlays are open, and it used to
   * know by NAMING the panels that existed when it was written. A panel added
   * afterwards is then invisible to it: the provider-config editor shipped in the
   * same release as that API, was never added, and Back therefore walked off the
   * page with an unsaved config file on screen. Answering the question here --
   * where panels are made -- is the only version of it that cannot go stale.
   */
  const livePanels = new Set();

  /**
   * Told whenever the answer to {@link openOverlayPanels} may have changed.
   *
   * ONE listener for every panel, present and future, because the alternative
   * is per-panel wiring -- and per-panel wiring is exactly what let the
   * provider-config editor open with nobody being told. Counting it correctly
   * would not have been enough on its own: the page holds a history entry per
   * open layer and takes one when it HEARS about the layer, so a panel that
   * opens silently has no entry and Back walks off the page regardless.
   */
  const overlayListeners = new Set();

  function onOverlaysChanged(fn) {
    if (typeof fn === "function") overlayListeners.add(fn);
  }

  function notifyOverlays() {
    for (const fn of [...overlayListeners]) {
      try { fn(); } catch (_) { /* one bad listener must not strand the rest */ }
    }
  }

  /**
   * The overlay panels and their touch cards/forms on screen, topmost first.
   *
   * Docked panels are deliberately absent: they sit beside the conversation
   * rather than over it, so nothing is covered and there is nothing for Back to
   * close. A panel can move between the two while it is open -- narrowing to
   * narrow width raises a docked panel to an overlay -- so this reads the class
   * every time rather than remembering what it was. A dock's open touch card
   * still covers the page and has its own layer.
   */
  function openOverlayPanels() {
    const open = [];
    for (const panel of [...livePanels]) {
      // A panel whose element has left the document is gone for good; drop it
      // rather than let the set grow for the life of the page.
      if (!panel.element.isConnected) { livePanels.delete(panel); continue; }
      if (!panel.isOpen() || panel.element.hidden) continue;
      if (panel.isOverlay()) open.push(panel);
      const layer = panel.openChildLayer();
      if (layer) open.push(layer);
    }
    return open.sort((a, b) => {
      const za = Number(getComputedStyle(a.element).zIndex) || 0;
      const zb = Number(getComputedStyle(b.element).zIndex) || 0;
      if (za !== zb) return zb - za;
      // Same layer: whichever is later in the document paints over the other.
      return (a.element.compareDocumentPosition(b.element)
        & Node.DOCUMENT_POSITION_FOLLOWING) ? 1 : -1;
    });
  }

  function createFilePanel(options) {
    if (!options || !options.access) throw new Error("file panel requires an access adapter");
    const access = options.access;
    const ui = options.ui || {};
    let envView;
    let envTab;
    const confirmChoice = typeof ui.confirm === "function" ? ui.confirm : defaultConfirm;
    const renderMarkdown = typeof ui.renderMarkdown === "function"
      ? ui.renderMarkdown
      : (source) => "<pre>" + escapeHtml(source) + "</pre>";
    const doc = options.document || root.document;
    const win = options.window || root;
    const waiting = win.GrokHostWait && win.GrokHostWait.get();
    const operations = new Set();
    const pathLabel = (path) => typeof ui.pathLabel === "function" ? ui.pathLabel(path) : path;
    function beginOperation(label, success, failure) {
      if (!waiting || !waiting.snapshot()) return null;
      for (const old of operations) if (old.cancelled || (old.until && old.until < Date.now())) operations.delete(old);
      const op = waiting.begin({ label, success, failure });
      operations.add(op);
      return op;
    }
    function finishOperation(op, result, retry) {
      if (!op) return;
      if (result && result.cancelled) op.cancel();
      else if (result && result.ok) op.succeed();
      else op.fail(result && result.reason, retry);
    }
    function cancelOperations() {
      for (const op of operations) op.cancel();
      operations.clear();
    }
    const mount = options.mount || {};
    const elementIds = mount.elementIds || {};
    const panelHost = mount.panelHost || doc.body;
    const scopes = new Map();
    const pendingControllers = new Set();
    const directorySeq = new Map();
    let currentScope = null;
    let currentState = null;
    let destroyed = false;
    let open = false;
    let treeMode = true;
    /**
     * The Changes view is a third body mode alongside tree and viewer.
     *
     * Kept as its own flag rather than folded into `treeMode` because
     * `treeMode` already means something specific to the tab strip — "no file
     * is open" — and overloading it would have quietly changed which tab looks
     * active while the Changes list is on screen.
     */
    let changesMode = false;
    let changesPollTimer = null;
    let gitWritesInFlight = 0;
    let renderedChangesState = null;
    /** Which tab the live textarea belongs to, so a repaint only restores a
     *  caret into the same file it came from. */
    let editingTabKey = null;
    let renderedTreeState = null;
    let unsubscribeScope = null;
    let menu = null;
    /** The control that opened `menu` (a button). Used so a second click on
     *  that same control toggles closed instead of close-and-reopen. */
    let menuAnchor = null;
    let menuScrim = null;
    let branchSheet = null;
    let branchSheetState = null;
    let overflowRelPaths = [];
    let copyFlashTimer = null;
    let lastStripPlan = null;
    let forcedStripPlan = null;
    let stripBusy = false;
    let cachedTitleWidth = 0;

    const rootEl = doc.createElement("aside");
    rootEl.id = mount.id || "grok-file-panel";
    rootEl.className = "gfp-panel desk-ft-panel";
    rootEl.setAttribute("aria-label", mount.label || "Workspace files");
    rootEl.hidden = true;

    const resizer = doc.createElement("div");
    resizer.className = "gfp-resizer desk-ft-resizer";
    resizer.setAttribute("role", "separator");
    resizer.setAttribute("aria-orientation", "vertical");
    resizer.setAttribute("aria-label", "Resize file panel");
    resizer.hidden = true;

    const header = doc.createElement("div");
    header.className = "gfp-header desk-ft-header";
    const title = doc.createElement("button");
    title.type = "button";
    title.className = "gfp-title desk-ft-title";
    title.title = "Show file tree";
    /**
     * The Changes button.
     *
     * Beside the project title because it is the same KIND of thing — a mode
     * for the whole project, not an action on the open file. It is hidden
     * unless three things are true at once: the mount can answer git at all,
     * the person is in Coding mode, and the directory really is a repository.
     * A button that opens an empty explanation is worse than no button.
     */
    const canGit = typeof access.gitStatus === "function";
    const changesBtn = doc.createElement("button");
    changesBtn.type = "button";
    changesBtn.className = "gfp-icon-button gfp-changes-btn";
    changesBtn.title = "Changes";
    changesBtn.setAttribute("aria-label", "Changes");
    changesBtn.hidden = true;
    const changesCount = doc.createElement("span");
    changesCount.className = "gfp-changes-count";
    changesCount.hidden = true;
    changesBtn.innerHTML = ICON.branch;
    // "Changes", not just a glyph, whenever the strip has room for it. The
    // prototype made this a named tab beside the folder and the open file, and
    // the strip reads better for it: a row of anonymous glyphs asks you to
    // remember what each one was. The word hides under .gfp-strip-compact,
    // which is the same ladder the project title already climbs down — and
    // collectStripMeasurements reads this button as trailing width, so the
    // A/B/C planner absorbs the extra automatically.
    const changesLabel = doc.createElement("span");
    changesLabel.className = "gfp-changes-label";
    changesLabel.textContent = "Changes";
    changesBtn.appendChild(changesLabel);
    changesBtn.appendChild(changesCount);

    const tabsEl = doc.createElement("div");
    tabsEl.className = "gfp-tabs desk-ft-tabs";
    tabsEl.setAttribute("role", "tablist");
    tabsEl.setAttribute("aria-label", "Open files");
    const closePanel = doc.createElement("button");
    closePanel.type = "button";
    closePanel.className = "gfp-close files-browse-close";
    closePanel.title = mount.closeLabel || "Close";
    closePanel.setAttribute("aria-label", mount.closeLabel || "Close file panel");
    closePanel.innerHTML = ICON.close;

    // Re-list the tree. Present on every mount — the phone needs it most, since
    // it is the surface watching an agent write files it did not open itself.
    // The control lives beside the tree filter for its entire lifetime.
    const refreshBtn = doc.createElement("button");
    refreshBtn.type = "button";
    refreshBtn.className = "gfp-icon-button gfp-refresh desk-ft-refresh";
    refreshBtn.innerHTML = ICON.refresh;
    refreshBtn.title = "Refresh";
    refreshBtn.setAttribute("aria-label", "Refresh file tree");
    refreshBtn.addEventListener("click", () => {
      void refreshTree(true);
    });

    // Content-area maximize. The mount opts in (desktop and the wide browser);
    // the phone overlay already goes full-viewport at the 899 dock breakpoint,
    // so applyPresentation hides the control there rather than fighting that
    // layout. Remote used to omit the flag entirely, which also hid it on a
    // desktop monitor where the panel docks beside the chat.
    const canMaximize = !!mount.maximize;
    let maximized = false;
    const maximizeBtn = canMaximize ? doc.createElement("button") : null;
    if (maximizeBtn) {
      maximizeBtn.type = "button";
      maximizeBtn.className = "gfp-icon-button gfp-maximize desk-ft-maximize";
      maximizeBtn.setAttribute("aria-pressed", "false");
      header.append(title, changesBtn, tabsEl, maximizeBtn, closePanel);
    } else {
      header.append(title, changesBtn, tabsEl, closePanel);
    }

    const narrowButton = (className, label, icon, action) => {
      const button = doc.createElement("button");
      button.type = "button";
      button.className = className;
      button.setAttribute("aria-label", label);
      button.innerHTML = icon;
      button.addEventListener("click", action);
      return button;
    };
    const narrowBack = narrowButton("gfp-page-back", l10n("Show file tree"), ICON.back, showTree);
    const narrowName = doc.createElement("div");
    narrowName.className = "gfp-page-name";
    const openFiles = narrowButton("gfp-page-count", l10n("Open files"), "", () => openOverflowMenu(openFiles, true));
    openFiles.setAttribute("aria-haspopup", "menu");
    openFiles.setAttribute("aria-expanded", "false");
    header.prepend(narrowBack, narrowName, openFiles);

    const panelTabs = doc.createElement("div");
    panelTabs.className = "gfp-page-tabs";
    panelTabs.setAttribute("role", "tablist");
    const filesTab = narrowButton("gfp-page-tab", l10n("Files"), "", showTree);
    filesTab.textContent = l10n("Files");
    const gitTab = narrowButton("gfp-page-tab", l10n("Changes"), "", () => { if (!changesMode) showChanges(); });
    gitTab.textContent = l10n("Changes");
    const gitCount = doc.createElement("span");
    gitCount.className = "gfp-page-tab-count";
    gitTab.appendChild(gitCount);
    for (const button of [filesTab, gitTab]) button.setAttribute("role", "tab");
    panelTabs.append(filesTab, gitTab);

    const filter = doc.createElement("input");
    filter.type = "search";
    filter.className = "gfp-filter desk-ft-filter";
    filter.placeholder = "Filter…";
    filter.autocomplete = "off";
    filter.spellcheck = false;
    const filterRow = doc.createElement("div");
    filterRow.className = "gfp-filter-row";
    filterRow.append(filter, refreshBtn);

    const tree = doc.createElement("div");
    tree.className = "gfp-tree desk-ft-body files-browse-body";
    const viewer = doc.createElement("div");
    viewer.className = "gfp-viewer desk-ft-viewer files-browse-viewer";
    viewer.hidden = true;
    const changesEl = doc.createElement("div");
    changesEl.className = "gfp-changes";
    changesEl.hidden = true;

    if (elementIds.resizer) resizer.id = elementIds.resizer;
    if (elementIds.title) title.id = elementIds.title;
    if (elementIds.tabs) tabsEl.id = elementIds.tabs;
    if (elementIds.tree) tree.id = elementIds.tree;
    if (elementIds.viewer) viewer.id = elementIds.viewer;
    if (maximizeBtn && elementIds.maximize) maximizeBtn.id = elementIds.maximize;

    rootEl.append(header, panelTabs, filterRow, tree, changesEl, viewer);
    panelHost.appendChild(resizer);
    panelHost.appendChild(rootEl);

    const toggle = doc.createElement("button");
    toggle.type = "button";
    toggle.className = "gfp-toggle desk-ft-top-toggle";
    toggle.setAttribute("aria-label", "Toggle file panel");
    toggle.innerHTML = panelIcon("right");
    // The uncommitted count, on the button that opens the panel. The Changes
    // button carries the same number, but that one is inside the panel and
    // this is the only copy readable while the panel is closed.
    const toggleCount = doc.createElement("span");
    toggleCount.className = "gfp-toggle-count";
    toggleCount.hidden = true;
    toggleCount.setAttribute("aria-hidden", "true");
    toggle.appendChild(toggleCount);
    toggle.addEventListener("click", () => setOpen(!open));
    closePanel.addEventListener("click", () => {
      setOpen(false);
      mount.onCloseButton?.();
    });
    title.addEventListener("click", showTree);
    changesBtn.addEventListener("click", () => {
      if (changesMode) showTree();
      else showChanges();
    });
    if (maximizeBtn) maximizeBtn.addEventListener("click", () => setMaximized(!maximized));
    filter.addEventListener("input", () => {
      if (!currentState) return;
      currentState.filter = filter.value;
      applyTreeFilter();
    });

    if (mount.toggleHost) mount.toggleHost.appendChild(toggle);

    function isOverlay() {
      if (mount.presentation === "overlay") return true;
      if (mount.presentation !== "responsive") return false;
      if (mount.dockLayout?.()) return false;
      if (!dockHostIsDisplayed()) return true;
      const breakpoint = Number(mount.breakpointPx) || MOBILE_BREAKPOINT;
      return typeof win.matchMedia === "function" && win.matchMedia("(max-width: " + breakpoint + "px)").matches;
    }

    function dockHostIsDisplayed() {
      if (!mount.dockHost) return false;
      for (let element = mount.dockHost; element; element = element.parentElement) {
        if (element.hidden) return false;
        const style = typeof win.getComputedStyle === "function" ? win.getComputedStyle(element) : null;
        if (style && style.display === "none") return false;
      }
      return true;
    }

    function applyPresentation() {
      const wasOverlay = rootEl.classList.contains("gfp-overlay");
      const overlay = isOverlay();
      const dock = mount.dockLayout?.();
      // The host places a compact dock inside its tile. It shares the overlay
      // controls without moving into the viewport overlay used by phones.
      const overChat = overlay || dock?.overlay === true;
      const narrowTouch = overlay && touchPointer()
        && win.matchMedia("(max-width: 899px)").matches;
      if (rootEl.classList.contains("gfp-narrow-touch") !== narrowTouch) {
        closeMenu();
        closeBranchSheet();
        rootEl.classList.toggle("gfp-narrow-touch", narrowTouch);
      }
      rootEl.classList.toggle("gfp-overlay", overlay);
      rootEl.classList.toggle("gfp-docked", !overlay);
      // An overlay starts below the host's own bar, so it occupies the same band
      // the docked panel does instead of painting over the chrome — including,
      // on a phone, the button that just opened it. Measured rather than
      // hardcoded because the bar wraps to two rows on a narrow screen, and
      // re-measured here because this runs on every resize.
      // Its BOTTOM edge, not its height: the relay page has a second header
      // above this bar, and a height alone would start the panel that much too
      // high. Clamped at zero so a scrolled-away bar cannot push it off-screen.
      //
      // Resolved on every call rather than captured at mount, because WHICH bar
      // is on screen changes at runtime: the relay hides `.top-bar` and shows
      // `#session-head` the moment the host sends a project catalog. A captured
      // reference measured a hidden element, got zero, and left the overlay
      // covering the conversation header — the exact thing this offset exists to
      // prevent. Defaulting to the toggle's own container keeps it honest: the
      // panel starts below whichever bar its button lives in.
      const from = typeof mount.overlayTopFrom === "function"
        ? mount.overlayTopFrom()
        : mount.overlayTopFrom;
      const bar = overlay && (from || toggle.parentElement);
      const top = bar ? Math.max(0, Math.round(bar.getBoundingClientRect().bottom)) : 0;
      rootEl.style.setProperty("--gfp-overlay-top", top + "px");
      resizer.hidden = !open || overChat || maximized;
      closePanel.hidden = !overlay && !dock;
      if (dock?.overlay) rootEl.style.setProperty("--gfp-min-width", dock.minWidth + "px");
      else rootEl.style.removeProperty("--gfp-min-width");
      if (overChat && maximized) {
        maximized = false;
        rootEl.classList.toggle("gfp-maximized", false);
        paintMaximize();
        applyMaximizedBodyClass();
        if (typeof options.onMaximizedChanged === "function") options.onMaximizedChanged(false);
      }
      if (maximizeBtn) maximizeBtn.hidden = overChat;
      if (!overlay && mount.dockHost && rootEl.parentElement !== mount.dockHost) {
        mount.dockHost.appendChild(resizer);
        mount.dockHost.appendChild(rootEl);
      } else if (overlay && rootEl.parentElement !== panelHost) {
        panelHost.appendChild(resizer);
        panelHost.appendChild(rootEl);
      }
      paintPageHeader();
      applyStripShrink();
      if (menu && menuAnchor?.isConnected) positionMenu(menuAnchor);
      if (overlay !== wasOverlay) {
        if (typeof options.onPresentationChanged === "function") options.onPresentationChanged(overlay);
        notifyOverlays();
      }
    }

    function setOpen(next) {
      const wasOpen = open;
      if (!next) {
        closeMenu();
        closeBranchSheet();
        envView?.clear();
      }
      open = !!next;
      rootEl.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
      toggle.title = open ? "Hide file panel" : "Show file panel";
      if (!open) setMaximized(false);
      if (!open && wasOpen) { cancelOperations(); abortPending(); }
      applyPresentation();
      if (open && currentState && !currentState.tree) void loadRootTree();
      syncChangesPolling();
      if (open && !wasOpen && changesMode) void loadChanges({});
      if (typeof options.onOpenChanged === "function") options.onOpenChanged(open);
      if (open !== wasOpen) notifyOverlays();
    }

    function paintMaximize() {
      if (!maximizeBtn) return;
      maximizeBtn.innerHTML = maximized ? ICON.restore : ICON.maximize;
      maximizeBtn.title = maximized ? "Restore" : "Maximize";
      maximizeBtn.setAttribute("aria-label", maximized ? "Restore file panel" : "Maximize file panel");
      maximizeBtn.setAttribute("aria-pressed", String(maximized));
    }

    /**
     * The refresh control is a property of the TREE, so it goes away with the
     * tree. In the viewer there is no listing on screen to re-list, and the
     * viewer's own Reload already covers the open file — a second button there
     * would either do nothing visible or reload something you cannot see.
     *
     * Its home is inside the body it refreshes; the strip budgets only its
     * own controls, regardless of which body is showing.
     */
    function paintRefresh() {
      refreshBtn.hidden = !treeMode;
      // A first listing and a refresh both own the tree until they finish.
      refreshBtn.disabled = !currentState || !!currentState.rootLoad;
      refreshBtn.classList.toggle("gfp-busy", !!(currentState && currentState.rootLoad));
      // Read from the scope on screen, never left behind by the one that
      // started it. `rootEl` is shared, and a refresh whose requests are still
      // outstanding on a project you have left would otherwise dim — and, via
      // pointer-events, freeze — the project you moved to. The adapters ignore
      // the abort signal, so that wait is 30s on a remote and open-ended on
      // the desk.
      rootEl.classList.toggle("gfp-refreshing", !!(currentState && currentState.refreshing));
    }

    function applyMaximizedBodyClass() {
      // Shared key for desktop (.desk-ft-chat) and the browser (#chat-stack).
      // Owned here so chat.js never has to mention a desk-ft- class.
      if (doc.body) doc.body.classList.toggle("desk-ft-maximized", maximized);
    }

    function setMaximized(next) {
      if (!canMaximize) return false;
      const overChat = isOverlay() || mount.dockLayout?.()?.overlay === true;
      const value = !!next && open && !overChat;
      if (maximized === value) {
        paintMaximize();
        if (maximizeBtn) maximizeBtn.hidden = overChat;
        return maximized;
      }
      maximized = value;
      rootEl.classList.toggle("gfp-maximized", maximized);
      paintMaximize();
      applyMaximizedBodyClass();
      applyPresentation();
      applyStripShrink();
      if (typeof options.onMaximizedChanged === "function") options.onMaximizedChanged(maximized);
      return maximized;
    }

    function paintTitle() {
      const label = currentScope ? currentScope.label : "Files";
      title.textContent = "";
      const icon = doc.createElement("span");
      icon.className = "gfp-title-icon";
      // The project's own mark when the mount can name one, so the folder above
      // the files and the project's row in the rail are the same glyph in the
      // same colour. A mount that supplies no hook — the provider-config panel,
      // whose scope is a config directory rather than a project — keeps the
      // folder, and so does a project with no mark of its own.
      const cwd = scopeCwd(currentScope);
      const mark = typeof ui.projectMark === "function" && cwd ? ui.projectMark(cwd) : "";
      if (mark) {
        icon.innerHTML = mark;
        icon.classList.add("gfp-title-icon-mark");
        const tint = typeof ui.projectMarkColor === "function" ? ui.projectMarkColor(cwd) : "";
        if (tint) icon.dataset.repoColor = tint;
      } else {
        renderFileIcon(icon, label, "dir");
      }
      const name = doc.createElement("span");
      name.className = "gfp-title-label";
      name.textContent = label;
      title.append(icon, name);
      paintPageHeader();
    }

    function paintPageHeader() {
      if (!rootEl.classList.contains("gfp-narrow-touch")) {
        narrowName.replaceChildren();
        return;
      }
      const tab = !treeMode && !changesMode ? currentTab() : null;
      narrowBack.hidden = !tab;
      narrowName.replaceChildren();
      if (tab) {
        const icon = doc.createElement("span");
        icon.className = "gfp-tab-icon";
        renderFileIcon(icon, fileName(tab.relPath), "file");
        const label = doc.createElement("span");
        label.className = "gfp-page-label";
        label.textContent = tab.diff?.title || fileName(tab.relPath);
        narrowName.title = tab.relPath;
        narrowName.append(icon, label);
        if (tab.dirty) {
          const dirty = doc.createElement("span");
          dirty.className = "gfp-page-dirty";
          dirty.textContent = "•";
          narrowName.appendChild(dirty);
        }
      } else {
        for (const child of title.childNodes) narrowName.appendChild(child.cloneNode(true));
        narrowName.title = title.title;
      }
      // From the tree, an unsaved file stays one tap away even if its row is gone.
      openFiles.hidden = !tab && ![...(currentState?.tabs.values() || [])].some(open => open.dirty);
      const count = currentState?.order.length || 0;
      openFiles.textContent = String(count);
      openFiles.insertAdjacentHTML("beforeend", ICON.chevronDown);
      openFiles.classList.toggle("gfp-page-count-dirty", !!currentState &&
        currentState.order.some(path => path !== tab?.relPath && currentState.tabs.get(path)?.dirty));
      panelTabs.hidden = !!tab || !changesAvailable();
      filesTab.setAttribute("aria-selected", String(!changesMode));
      gitTab.setAttribute("aria-selected", String(changesMode));
      gitCount.textContent = changesCount.textContent;
      gitCount.hidden = changesCount.hidden;
    }

    function applyStripShrink() {
      applyStripPlan();
    }

    function collectStripMeasurements() {
      const stripWidth = header.getBoundingClientRect().width || 0;
      // No layout engine (happy-dom) or hidden panel: the plan is A by
      // definition, so skip the per-tab getComputedStyle sweep — it is the
      // expensive part, and a test opening N files pays it N times.
      if (stripWidth <= 0) {
        return { stripWidth: 0, titleWidth: 0, titleIconWidth: 0, trailingWidth: 0, tabCount: 0, activeIndex: -1, tabFullWidths: [], tabIconWidths: [] };
      }
      const titleIconEl = title.querySelector(".gfp-title-icon");
      const titleCs = typeof win.getComputedStyle === "function" ? win.getComputedStyle(title) : null;
      const titlePad = titleCs
        ? (parseFloat(titleCs.paddingLeft) || 0) + (parseFloat(titleCs.paddingRight) || 0)
        : 20;
      const titleIconWidth = (titleIconEl ? titleIconEl.getBoundingClientRect().width : 16) + titlePad;
      if (!title.classList.contains("gfp-title-icon-only")) {
        const live = title.getBoundingClientRect().width || title.scrollWidth || 0;
        if (live > 0) cachedTitleWidth = live;
      }
      const titleWidth = cachedTitleWidth || titleIconWidth;

      let trailingWidth = 0;
      function addTrailing(el) {
        if (!el || el.hidden) return;
        const box = el.getBoundingClientRect();
        const cs = typeof win.getComputedStyle === "function" ? win.getComputedStyle(el) : null;
        trailingWidth += box.width
          + (cs ? (parseFloat(cs.marginLeft) || 0) + (parseFloat(cs.marginRight) || 0) : 0);
      }
      addTrailing(changesBtn);
      addTrailing(maximizeBtn);
      addTrailing(closePanel);
      // Gap floor on the tab row (padding-right on .gfp-tabs) is measured
      // here so A/B/C still plan against the width the last tab may use.
      const tabsCs = typeof win.getComputedStyle === "function" ? win.getComputedStyle(tabsEl) : null;
      if (tabsCs) {
        trailingWidth += (parseFloat(tabsCs.paddingLeft) || 0) + (parseFloat(tabsCs.paddingRight) || 0);
      }

      const tabs = [...tabsEl.querySelectorAll(".gfp-tab")];
      const tabFullWidths = [];
      const tabIconWidths = [];
      let activeIndex = -1;
      tabs.forEach((el, i) => {
        if (el.classList.contains("gfp-tab-active")) activeIndex = i;
        const cachedFull = Number(el.dataset.fullW) || 0;
        const cachedIcon = Number(el.dataset.iconW) || 0;
        if (el.hidden) {
          tabFullWidths.push(cachedFull);
          tabIconWidths.push(cachedIcon);
          return;
        }
        const cs = typeof win.getComputedStyle === "function" ? win.getComputedStyle(el) : null;
        const pad = cs ? (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) : 11;
        const gap = cs ? parseFloat(cs.columnGap || cs.gap) || 0 : 5;
        const iconEl = el.querySelector(".gfp-tab-icon");
        const dirtyEl = el.querySelector(".gfp-tab-dirty");
        const iconW = iconEl ? iconEl.getBoundingClientRect().width : 16;
        // The dot costs width only when there IS a dot. It used to be a slot
        // held open on every tab, empty or not, and the planner had to budget
        // it that way to match; both are gone, because a permanent 10px
        // between a filename and the X that closes it is 10px of the wrong
        // message. Two names remain only because the icon-only branch below
        // reads the same number under its own rule.
        const dirtyOn = dirtyEl && dirtyEl.textContent;
        const dirtyDotW = dirtyOn ? Math.max(dirtyEl.getBoundingClientRect().width, 10) : 0;
        const dirtySlotW = dirtyDotW;
        // Floor so an unloaded img (0×0) cannot convince the planner that
        // icon-only tabs are free. 28px is pad+icon in the icon-only rule.
        const iconOnly = Math.max(28, pad + Math.max(iconW, 16) + (dirtyDotW ? gap + dirtyDotW : 0));
        const wasIconOnly = el.classList.contains("gfp-tab-icon-only");
        const box = el.getBoundingClientRect().width || 0;
        // Measure the TEXT, not the box that holds it.
        //
        // Both of the box's numbers are the previous pass's answer coming
        // back: the name is a flex item that fills whatever the tab's basis
        // gave it, and the basis is the number computed here. Feeding either
        // one in latched the first pass's figure forever — measured at 148px
        // for a run of glyphs 109px wide, and the surplus is dead space inside
        // the name, which is what pushed the close button a thumb's width away
        // from the filename it closes (owner: "closing file closer to the
        // filename"). Same ratchet the note below this one describes for the
        // tab box, one element down, and it survived because scrollWidth
        // sounds like a content measurement.
        //
        // A Range over the text nodes reports the laid-out glyph run and
        // nothing else, so it cannot ratchet. It also still sees through the
        // ellipsis, which is why scrollWidth was reached for in the first
        // place: text-overflow clips at paint, so the run is laid out at full
        // width even when the box shows three dots. scrollWidth remains the
        // fallback for engines with no Range (happy-dom's tests measure zero
        // either way, and take the A-plan short-circuit above).
        const nameEl = el.querySelector(".gfp-tab-name");
        let nameW = 0;
        if (nameEl) {
          if (typeof doc.createRange === "function") {
            const range = doc.createRange();
            range.selectNodeContents(nameEl);
            nameW = range.getBoundingClientRect().width || 0;
          }
          if (!nameW) nameW = nameEl.scrollWidth || 0;
        }
        const closeEl = el.querySelector(".gfp-tab-close");
        const closeW = closeEl && !closeEl.hidden ? Math.max(closeEl.getBoundingClientRect().width, 22) : 0;
        // +2 on the name: integer scrollWidth under-reports fractional text
        // widths at mobile DPRs (measured: CLAUDE.md needed 69, got 68 at
        // dpr 2.625) and the shortfall ellipsized the last glyph.
        const parts = pad + 1 + Math.max(iconW, 16)
          + (nameW ? gap + nameW + 2 : 0)
          + (dirtySlotW ? gap + dirtySlotW : 0)
          + (closeW ? gap + closeW : 0);
        // Parts-FIRST, never max(box, parts): the rendered box is the previous
        // ceiled basis, so feeding it back ratchets every named tab +1px per
        // apply pass — tabs slowly grew across resizes and never shrank back
        // to content size (owner: "never longer than needed").
        const liveFull = parts > (pad + 17) ? parts : box;
        const full = wasIconOnly ? (cachedFull || liveFull) : (liveFull || cachedFull);
        el.dataset.fullW = String(full);
        el.dataset.iconW = String(iconOnly);
        tabFullWidths.push(full);
        tabIconWidths.push(iconOnly);
      });

      let chipWidth = STRIP_CHIP_WIDTH;
      const chip = tabsEl.querySelector(".gfp-overflow-chip");
      if (chip && !chip.hidden) {
        const w = chip.getBoundingClientRect().width;
        if (w > 0) chipWidth = w;
      }

      return {
        stripWidth,
        titleWidth,
        titleIconWidth,
        trailingWidth,
        tabCount: tabs.length,
        activeIndex,
        tabFullWidths,
        tabIconWidths,
        chipWidth,
      };
    }

    function applyPlanToDom(plan) {
      lastStripPlan = plan;
      rootEl.dataset.stripState = plan.state;
      rootEl.classList.toggle("gfp-strip-a", plan.state === "a");
      rootEl.classList.toggle("gfp-strip-b", plan.state === "b");
      rootEl.classList.toggle("gfp-strip-c", plan.state === "c");
      title.classList.toggle("gfp-title-icon-only", plan.title === "icon");
      title.classList.toggle("gfp-title-selected", !!treeMode && !changesMode);

      const tabs = [...tabsEl.querySelectorAll(".gfp-tab")];
      overflowRelPaths = [];
      tabs.forEach((el, i) => {
        const hidden = plan.overflow.indexOf(i) !== -1;
        el.hidden = hidden;
        const mode = plan.tabModes[i];
        el.classList.toggle("gfp-tab-icon-only", mode === "icon");
        // Named tabs get their measured full width as an explicit basis:
        // Chromium's intrinsic sizing contributes the name below its real
        // max-content (the CLAUDE…-beside-free-space bug), so "auto" cannot
        // be trusted to show the full name. The planner already budgeted
        // exactly this number; flex-shrink still yields under true pressure.
        const fullW = Number(el.dataset.fullW) || 0;
        el.style.flexBasis = !hidden && mode === "full" && fullW > 0
          ? Math.ceil(fullW) + "px"
          : "";
        if (hidden && el.dataset.rel) overflowRelPaths.push(el.dataset.rel);
      });

      let chip = tabsEl.querySelector(".gfp-overflow-chip");
      if (plan.state === "c" && overflowRelPaths.length) {
        if (!chip) {
          chip = doc.createElement("button");
          chip.type = "button";
          chip.className = "gfp-overflow-chip";
          chip.setAttribute("aria-haspopup", "menu");
          chip.addEventListener("click", () => openOverflowMenu(chip));
          tabsEl.appendChild(chip);
        }
        // A count and a drop-down chevron, never a bare "…": on a phone the
        // file viewer's own action menu is a "⋯" a thumb's reach away, and the
        // two do different things.
        const count = String(overflowRelPaths.length);
        if (chip.dataset.count !== count) {
          chip.dataset.count = count;
          chip.innerHTML = '<span class="gfp-overflow-count"></span>' + ICON.chevronDown;
          chip.querySelector(".gfp-overflow-count").textContent = count;
        }
        chip.setAttribute("aria-label", count + " more open " + (count === "1" ? "file" : "files"));
        // On a phone the chip IS the rest of the strip, so anything unsaved in
        // there has no other way to say so — the dot lives on the menu ROW,
        // which is one tap past the point of noticing. Nothing is lost either
        // way (a dirty close still asks), but "you have unsaved work" is not a
        // thing to make somebody go looking for.
        const dirtyBehind = !!currentState && overflowRelPaths.some((rel) => {
          const t = currentState.tabs.get(rel);
          return !!(t && t.dirty);
        });
        chip.classList.toggle("gfp-overflow-chip-dirty", dirtyBehind);
        const names = overflowRelPaths.map((rel) => fileName(rel)).join(", ");
        chip.title = dirtyBehind ? names + " — unsaved changes" : names;
        chip.setAttribute("aria-expanded", menu && menu.classList.contains("gfp-overflow-menu") ? "true" : "false");
        chip.hidden = false;
      } else if (chip) {
        chip.remove();
        if (menu && menu.classList.contains("gfp-overflow-menu")) closeMenu();
      }
    }

    function tabsRowOverflows() {
      const client = tabsEl.clientWidth;
      const scroll = tabsEl.scrollWidth;
      if (client <= 0 || scroll <= 0) return false;
      return scroll > client + 1;
    }

    /**
     * The truth the plan math cannot see: flex-shrink absorbs an over-packed
     * row silently (no scroll overflow), ellipsizing names the plan promised.
     * Post-apply, ask the DOM whether any visible NAMED tab actually shows
     * its whole name — measurement drift then demotes instead of truncating.
     */
    function namesTruncated() {
      for (const el of tabsEl.querySelectorAll(".gfp-tab:not([hidden]):not(.gfp-tab-icon-only)")) {
        const name = el.querySelector(".gfp-tab-name");
        if (name && name.clientWidth > 0 && name.scrollWidth > name.clientWidth + 1) return true;
      }
      return false;
    }

    /** Strip B-state promotions back to the base plan (icons for every idle). */
    function withoutPromotions(plan) {
      if (plan.state !== "b") return plan;
      const tabs = [...tabsEl.querySelectorAll(".gfp-tab")];
      const activeIndex = tabs.findIndex((el) => el.classList.contains("gfp-tab-active"));
      return {
        ...plan,
        tabModes: plan.tabModes.map((m, i) => (i === activeIndex ? "full" : "icon")),
      };
    }

    /** A finger, not a mouse. Asked at plan time, not cached: a tablet with a
     *  keyboard attached can change its answer, and the query is free. */
    function coarsePointer() {
      try {
        return !!(win.matchMedia && win.matchMedia("(pointer: coarse)").matches);
      } catch {
        return false;
      }
    }

    function touchPointer() {
      return !!win.matchMedia?.("(hover: none) and (pointer: coarse)").matches;
    }

    function forceTighterPlan(plan) {
      const tabs = [...tabsEl.querySelectorAll(".gfp-tab")];
      const n = tabs.length;
      const activeIndex = tabs.findIndex((el) => el.classList.contains("gfp-tab-active"));
      const all = stripRange(n);
      const bModes = all.map((i) => (i === activeIndex ? "full" : "icon"));
      if (plan.state === "a") {
        return { state: "b", title: plan.title, visible: all, overflow: [], tabModes: bModes };
      }
      return {
        state: "c",
        title: "icon",
        visible: activeIndex >= 0 ? [activeIndex] : [],
        overflow: all.filter((i) => i !== activeIndex),
        tabModes: bModes,
      };
    }

    function applyStripPlan() {
      if (rootEl.classList.contains("gfp-narrow-touch")) return;
      // Bound the measure→plan→apply cycle: ResizeObserver can fire when we
      // hide tabs / add the chip, and a nested pass would thrash. At most two
      // applies — the second only if the first still overflows the row.
      if (stripBusy) return;
      stripBusy = true;
      try {
        const width = rootEl.getBoundingClientRect().width || 0;
        const tabCount = currentState ? currentState.order.length : 0;
        const shrink = stripShrinkState(width, tabCount);
        rootEl.classList.toggle("gfp-strip-compact", shrink.compact);
        rootEl.classList.toggle("gfp-strip-extreme", shrink.extreme);
        let plan = forcedStripPlan || planStrip({
          ...collectStripMeasurements(),
          slack: 12,
          preferChip: coarsePointer() || mount.dockLayout?.()?.overlay === true,
        });
        applyPlanToDom(plan);
        // Promotions are speculative: verify against the RENDERED truth and
        // back them out before ever letting a promised name ellipsize.
        if (!forcedStripPlan && plan.state === "b" && namesTruncated()) {
          plan = withoutPromotions(plan);
          applyPlanToDom(plan);
        }
        if (!forcedStripPlan && (tabsRowOverflows() || namesTruncated()) && plan.state !== "c") {
          plan = forceTighterPlan(plan);
          applyPlanToDom(plan);
          if ((tabsRowOverflows() || namesTruncated()) && plan.state !== "c") {
            applyPlanToDom(forceTighterPlan(plan));
          }
        }
        // A project name cut to a letter or two ("g.") reads as a fault, not
        // a name: show the folder alone; the full name stays in its tooltip.
        const titleLabel = title.querySelector(".gfp-title-label");
        if (titleLabel && !title.classList.contains("gfp-title-icon-only")
            && titleLabel.scrollWidth > titleLabel.clientWidth + 1 && titleLabel.clientWidth < 40) {
          title.classList.add("gfp-title-icon-only");
        }
      } finally {
        stripBusy = false;
      }
    }

    function defaultMaxPanelWidth() {
      // What a drag may eat into is the ROW the panel shares with the chat, not
      // the panel's own column.
      //
      // Those are the same element on the desktop and different on the relay,
      // where the dock host is shrink-wrapped around the panel (`flex: 0 0
      // auto`). Measuring the column there returns the panel's own width, so
      // `hostWidth - MIN_CHAT_WIDTH` falls below MIN_WIDTH and the first drag
      // pins the panel at 200px with no way to enlarge it again.
      //
      // The host names the row instead of the component guessing: any
      // climb-until-an-ancestor-looks-wider rule is a heuristic that breaks the
      // next time either layout moves. `win.innerWidth` is not a substitute
      // either — on the relay the rail lives inside that width, so the chat
      // would be squeezed below its own minimum.
      // `widthPeer` is the element the panel must not starve — the chat column.
      // Available space is that column plus whatever the panel already occupies,
      // which is exactly the width the two of them share and nothing else.
      //
      // A whole-row basis is wrong for the same reason the panel's own column
      // was: on the relay the row also contains the project rail, so reserving
      // MIN_CHAT_WIDTH from the row let a drag squeeze the chat to ~150px on a
      // 1366px window and persist it.
      const peer = mount.widthPeer && mount.widthPeer.getBoundingClientRect().width;
      const hostWidth = mount.availableWidth?.() || (peer ? peer + rootEl.getBoundingClientRect().width : 0)
        || (mount.widthBasis && mount.widthBasis.getBoundingClientRect().width)
        || (rootEl.parentElement && rootEl.parentElement.getBoundingClientRect().width)
        || win.innerWidth || 800;
      return Math.max(MIN_WIDTH, Math.min(hostWidth * 0.7, hostWidth - MIN_CHAT_WIDTH));
    }

    function setPanelWidth(px, persist) {
      const dock = mount.dockLayout?.();
      const min = dock?.minWidth ?? MIN_WIDTH;
      const max = dock?.maxWidth ?? defaultMaxPanelWidth();
      const value = Math.max(min, Math.min(max, Math.round(Number(px) || DEFAULT_WIDTH)));
      rootEl.style.setProperty("--gfp-width", value + "px");
      if (persist !== false && options.preferences && options.preferences.setWidth) {
        options.preferences.setWidth(value);
      }
      applyStripShrink();
      return value;
    }

    (function wireResize() {
      let dragging = false;
      let startX = 0;
      let startWidth = 0;
      const desktop = mount.desktopResize === true;
      // Body `--chat-zoom` scales VISUAL rects and clientX, while --gfp-width
      // is layout px. Convert both ends of the gesture so the edge tracks the
      // cursor (a no-op at zoom 1). Converting only the delta jumps on grab.
      // Helper lookup matches positionMenu: an older embedding without the
      // helpers degrades to today's uncorrected drag instead of throwing.
      const layoutPx = (clientPx) => {
        const helpers = (win.GrokWebviewHelpers || root.GrokWebviewHelpers || {});
        const zoomOf = typeof helpers.chatZoomFactor === "function" ? helpers.chatZoomFactor : () => 1;
        const unzoom = typeof helpers.unzoomClientPx === "function" ? helpers.unzoomClientPx : (px) => px;
        return unzoom(clientPx, zoomOf(doc));
      };
      const stop = (event) => {
        if (!dragging) return;
        dragging = false;
        rootEl.classList.remove("gfp-resizing");
        if (desktop) doc.body.classList.remove("desk-ft-resizing");
        try { resizer.releasePointerCapture(event.pointerId); } catch (_) { /* noop */ }
      };
      resizer.addEventListener("pointerdown", (event) => {
        if (!open || isOverlay() || mount.dockLayout?.()?.overlay || (desktop && resizer.hidden)) return;
        dragging = true;
        startX = layoutPx(event.clientX);
        startWidth = layoutPx(rootEl.getBoundingClientRect().width);
        rootEl.classList.add("gfp-resizing");
        if (desktop) doc.body.classList.add("desk-ft-resizing");
        try { resizer.setPointerCapture(event.pointerId); } catch (_) { if (desktop) stop(event); }
        event.preventDefault();
      });
      resizer.addEventListener("pointermove", (event) => {
        if (desktop && !event.buttons) return stop(event);
        if (dragging && !mount.dockLayout?.()?.overlay) setPanelWidth(startWidth + startX - layoutPx(event.clientX));
      });
      resizer.addEventListener("pointerup", stop);
      resizer.addEventListener("pointercancel", stop);
      if (desktop) {
        resizer.addEventListener("lostpointercapture", stop);
        resizer.addEventListener("dblclick", () => {
          if (resizer.hidden || isOverlay() || mount.dockLayout?.()?.overlay) return;
          setPanelWidth(DEFAULT_WIDTH, false);
          options.preferences?.setWidth?.(DEFAULT_WIDTH);
        });
      }
    })();

    function abortPending() {
      for (const controller of pendingControllers) controller.abort();
      pendingControllers.clear();
    }

    async function callAccess(method, scopeId, value, owner) {
      const controller = typeof AbortController === "function" ? new AbortController() : null;
      if (owner) owner.readController = controller;
      if (controller) pendingControllers.add(controller);
      try {
        const result = await access[method](scopeId, value, controller ? { signal: controller.signal } : undefined);
        if (method === "read" && root.GrokEnvFile?.isEnvPath(value) && result?.kind !== "env" &&
            (ui.env?.available?.() === false || result?.ok)) return { ok: true, kind: "env", relPath: value };
        return result;
      } catch (error) {
        return { ok: false, reason: String(error && error.message || error || "Request failed") };
      } finally {
        if (controller) pendingControllers.delete(controller);
      }
    }

    function scopeState(scope) {
      let state = scopes.get(scope.id);
      if (!state) {
        state = makeScopeState(scope);
        scopes.set(scope.id, state);
      } else {
        state.scope = scope;
      }
      return state;
    }

    /**
     * Point the panel at a project — or hear the SAME project asserted again.
     *
     * The second case is not a lesser version of the first, and treating it as
     * one is what this function got wrong. A host re-asserts its scope whenever
     * it hands over a fresh snapshot, which on a remote means every reconnect:
     * a cloud machine that suspended and woke sends `initialState` carrying the
     * cwd it already had. Nothing about the person's project changed. Only the
     * socket did.
     *
     * So `switched` gates everything that belongs to a project SWITCH — the
     * abort, leaving Changes, and resetting which of tree or viewer is showing.
     * A re-assert keeps all of it and re-reads in place, which is the whole
     * promise the Changes view makes when it says it fills in on reconnect.
     *
     * What this function no longer does is decide that a re-assert means the
     * connection died. It cannot know that — only something watching a socket
     * can — and the caller that used to tell it was itself guessing, from the
     * arrival of a second snapshot. `refreshDisplayed` below is that job, asked
     * for explicitly by whoever actually knows.
     */
    async function setScope(scope, { clearMissing = false } = {}) {
      if (destroyed) return;
      // "The host did not say which project is current" is not "there is no
      // project". A remote's wake snapshot can arrive before the host has
      // rebound its workspace, and every field the scope is built from
      // coerces absent to "" on the way here (chat.js: `msg.cwd || ""`,
      // `msg.activeCwd || ""`), so a momentary silence used to arrive as a
      // null scope indistinguishable from a closed folder.
      //
      // Below, that read as a project SWITCH, which leaves Changes and resets
      // to Folders; and the switch replaced the scope-state object, which
      // fenced the answer to any read in flight. The owner hit exactly that on
      // a phone while his machine woke: thrown out of Changes, and an open
      // diff stuck on "Reading the diff..." that nothing would ever finish.
      //
      // Keeping the last scope is the honest degradation: the panel has
      // nothing better to show, and the cwd arrives a frame later. The price,
      // stated plainly: close the last project and the panel keeps listing it
      // until a real scope replaces it or the page is refreshed.
      if (!scope && currentScope && !clearMissing && !options.clearScopeOnMissing) return;
      const nextState = scope ? scopeState(scope) : null;
      const switched = currentState !== nextState;
      if (switched) { closeMenu(); closeBranchSheet(); cancelOperations(); abortPending(); }
      currentState = nextState;
      currentScope = nextState ? nextState.scope : null;
      title.title = scope && (scope.title || scope.label) || "Show file tree";
      paintTitle();
      filter.value = currentState ? currentState.filter : "";
      // A project switch always lands on that project's own tree. Staying in
      // Changes would show one project's branch under another's title for as
      // long as the read takes, which is exactly the kind of cross-project
      // confusion the per-scope state exists to prevent.
      if (switched) leaveChanges();
      paintChangesButton();
      // Never forced from here. Hosts reassert one scope from adjacent state
      // and catalog events too, and forcing on those would turn each into a
      // duplicate `git status` — the same waste `rootLoad` sharing exists to
      // avoid one function below. The one case that must force is a connection
      // that ended, and that arrives at `refreshDisplayed`.
      if (canGit && currentState && gitEnabledNow()) void loadChanges();
      if (switched) treeMode = !(currentState && currentState.activeRelPath);
      renderTabs();
      if (!currentState) {
        renderedTreeState = null;
        paintRefresh();
        tree.textContent = "No repository selected.";
        viewer.textContent = "";
        viewer.hidden = true;
        tree.hidden = false;
        return;
      }
      // A re-assert that kept Changes stops here: showTree and renderViewer
      // both belong to the other two views, and renderViewer would undo the
      // line above by leaving Changes itself.
      if (changesMode) return;
      if (treeMode) {
        showTree();
        if (open && !currentState.tree) await loadRootTree();
      } else {
        renderViewer();
      }
    }

    /**
     * The connection these reads were riding is gone and a new one is up. Ask
     * again for what is ON SCREEN — and for nothing that somebody is part way
     * through writing.
     *
     * The view owns what it wants to display, which is why this recreates a
     * handful of reads rather than replaying the requests that were in flight.
     * Those belonged to clicks made minutes ago against a socket that no longer
     * exists; re-sending them would answer a question nobody is still asking
     * and, in the tree's case, would answer it about a folder that has since
     * been collapsed.
     *
     * `force` is what gets past the in-flight guard, and it is safe for exactly
     * the reason the guard exists: the request being guarded went down with the
     * previous connection and no answer to it is ever coming. `loadSeq` and
     * `diffSeq` fence the late answer if one somehow does.
     *
     * What is deliberately NOT re-read: a dirty tab, a tab mid-save, and the
     * commit message and branch draft, which `loadChanges` never touches. A
     * reload replaces a tab wholesale, so doing it to a file somebody has typed
     * into would take their words away to fix a connection problem they did not
     * cause.
     */
    async function refreshDisplayed(opts) {
      if (destroyed || !currentScope || !currentState) return;
      if (opts && opts.preservePending && !open) return;
      const state = currentState;
      if (canGit && gitEnabledNow()) {
        // The list re-reads itself here; the OPEN DIFF has to be asked for
        // separately or it keeps whatever the dead connection left on it.
        // That is what the owner hit: a diff subview pinned to "The connection
        // dropped before that finished." with nothing that would ever replace
        // it, because only the list was ever refreshed. Asked for even when the
        // tree is showing, because leaving Changes keeps the open diff and
        // going back lands straight on it. Status and diff are different
        // request keys, so this does not queue behind the read above.
        const openDiff = state.changes.diffPath;
        void loadChanges({ force: !(opts && opts.preservePending) });
        if (openDiff && !(opts && opts.preservePending && state.changes.diffLoading)) void openChangeDiff(openDiff, false);
      }
      if (changesMode) return;
      if (treeMode) { void refreshTree(); return; }
      const tab = state.activeRelPath ? state.tabs.get(state.activeRelPath) : null;
      if (tab && !tab.dirty && !tab.saving && !tab.reloading && !tab.loading && !envView?.editing()) void reloadTab(tab, false);
    }

    async function loadRootTree() {
      if (!currentScope || !currentState) return;
      const state = currentState;
      const scopeId = state.scope.id;
      // Hosts may reassert one scope from adjacent state/catalog events. Share
      // its in-flight root load so that one transition produces one request.
      // A late result is cached only on the scope that requested it and is
      // never rendered into whichever scope happens to be current by then.
      if (state.rootLoad) return state.rootLoad;
      tree.textContent = "";
      appendStatus(tree, "Loading…");
      state.rootLoad = (async () => {
        const result = await callAccess("list", scopeId, "");
        if (result && result.ok) state.tree = result;
        if (destroyed || currentState !== state) return { ok: false, cancelled: true };
        tree.textContent = "";
        if (!result || !result.ok) {
          appendStatus(tree, result && result.reason || "Could not list folder.", true);
          return result;
        }
        renderRootTree(state);
        return result;
      })();
      paintRefresh();
      try {
        await state.rootLoad;
      } finally {
        state.rootLoad = null;
        paintRefresh();
      }
    }

    /**
     * Re-list the whole tree, keeping the place you were in.
     *
     * The old tree stays on screen, dimmed, until the replacement is complete:
     * the root AND every folder you had expanded are fetched together, then the
     * DOM is rebuilt once. Wiping to "Loading…" first would make a fast refresh
     * flash and a slow one look broken, and rebuilding level by level would
     * collapse the tree in front of you and grow it back.
     *
     * Everything else is deliberately untouched — open tabs, the filter text,
     * scroll position. A refresh that cost you your place is not worth pressing.
     */
    async function refreshTree(intent) {
      if (destroyed || !currentScope || !currentState) return;
      const state = currentState;
      const operation = intent ? beginOperation("Reading project files", "Project files refreshed.", "Couldn't read project files.") : null;
      // A first listing already in flight is as fresh as anything we would ask
      // for, so join it rather than racing a second request against it.
      if (state.rootLoad) {
        const result = await state.rootLoad;
        finishOperation(operation, result, () => refreshTree(true));
        return;
      }
      const scopeId = state.scope.id;
      const remembered = expandedPaths();
      const scrollTop = tree.scrollTop;
      state.refreshing = true;
      state.rootLoad = (async () => {
        const [rootResult, ...folderResults] = await Promise.all([
          callAccess("list", scopeId, ""),
          ...remembered.map((relPath) => callAccess("list", scopeId, relPath)),
        ]);
        finishOperation(operation, rootResult && rootResult.ok ? folderResults.find((r) => !r || !r.ok) || rootResult : rootResult, () => refreshTree(true));
        if (destroyed || currentState !== state) return;
        if (!rootResult || !rootResult.ok) {
          // Keep the tree you had. A refresh that failed is a failed refresh,
          // not a reason to lose the listing that was working — so the message
          // goes under the rows rather than over them, replacing only the
          // message a previous failed refresh left there.
          const previous = tree.querySelector(":scope > .gfp-refresh-error");
          if (previous) previous.remove();
          const status = statusLine(rootResult && rootResult.reason || "Could not list folder.", true);
          status.classList.add("gfp-refresh-error");
          tree.appendChild(status);
          return rootResult;
        }
        const listings = new Map();
        remembered.forEach((relPath, index) => {
          const result = folderResults[index];
          if (result && result.ok) listings.set(relPath, result);
        });
        state.tree = rootResult;
        renderRootTree(state, listings);
        tree.scrollTop = scrollTop;
        if (menu && menuAnchor?.isConnected) positionMenu(menuAnchor);
        return rootResult;
      })();
      paintRefresh();
      try {
        await state.rootLoad;
      } finally {
        state.rootLoad = null;
        state.refreshing = false;
        paintRefresh();
      }
    }

    /**
     * The folders open ON SCREEN, deepest path last, read from the tree itself.
     *
     * Deliberately not a remembered Set. Bookkeeping kept alongside the DOM has
     * to be corrected at every point the two can diverge — collapsing a parent,
     * a folder deleted on disk, a listing that failed, a listing truncated
     * before the folder appeared — and each correction was its own defect. The
     * tree already knows which folders are open, so ask it: descending only
     * into expanded nodes means a folder inside a collapsed parent is never
     * reached, and one no longer on disk is not there to find.
     */
    function expandedPaths() {
      const out = [];
      (function walk(container) {
        for (const node of container.querySelectorAll(":scope > .gfp-node")) {
          if (node.dataset.kind !== "dir") continue;
          if (!node.classList.contains("gfp-expanded")) continue;
          out.push(node.dataset.rel);
          const children = node.querySelector(":scope > .gfp-children");
          if (children) walk(children);
        }
      })(tree);
      return out;
    }

    /**
     * Re-list one folder in place, from the row's ⋯ menu or its empty state.
     * Dropping `data-loaded` is what makes the expand re-fetch; clearing the
     * expanded class hands the work to `toggleDirectory`, which re-sets it
     * synchronously, so the folder never visibly closes.
     */
    async function refreshFolder(relPath) {
      if (destroyed || !currentScope || !currentState) return;
      const node = findNode(relPath);
      if (!node || node.dataset.kind !== "dir") return;
      const lead = node.querySelector(":scope > .gfp-row > .gfp-lead");
      const children = node.querySelector(":scope > .gfp-children");
      if (!lead || !children) return;
      children.removeAttribute("data-loaded");
      node.classList.remove("gfp-expanded", "desk-ft-open");
      await toggleDirectory(node, { name: node.dataset.name, relPath, kind: "dir" }, lead);
    }

    function findNode(relPath) {
      for (const node of tree.querySelectorAll(".gfp-node")) {
        if (node.dataset.rel === relPath) return node;
      }
      return null;
    }

    function renderRootTree(state, listings) {
      const anchorNode = menuAnchor?.closest(".gfp-node");
      const anchorPath = anchorNode?.dataset.rel;
      const rowAnchor = menuAnchor === anchorNode?.querySelector(":scope > .gfp-row");
      renderDirectory(tree, state.tree, "", listings);
      renderedTreeState = state;
      applyTreeFilter();
      if (anchorPath && menu) {
        const next = findNode(anchorPath);
        const anchor = next?.querySelector(rowAnchor ? ":scope > .gfp-row" : ":scope > .gfp-row .gfp-row-actions button");
        if (anchor && !next.hidden && next.dataset.kind === anchorNode.dataset.kind) {
          menuAnchor = anchor;
          setRowMenuOpen(anchor, true);
          positionMenu(anchor);
        } else closeMenu();
      }
    }

    function renderDirectory(container, result, parentRelPath, listings) {
      container.textContent = "";
      const entries = result.entries?.filter(entry => entry.name !== ".git");
      if (!entries?.length) {
        appendStatus(container, "Empty folder");
        // An empty folder is exactly where somebody suspects the panel is
        // wrong, so the cure is offered where the doubt is rather than up in
        // the header.
        const actions = doc.createElement("div");
        actions.className = "gfp-status-actions";
        const rel = String(parentRelPath || "");
        actions.appendChild(actionButton("Refresh", "", () => {
          void (rel ? refreshFolder(rel) : refreshTree());
        }));
        container.appendChild(actions);
        return;
      }
      for (const entry of entries) container.appendChild(makeTreeNode(entry, parentRelPath, listings));
      // Below the rows, not instead of them: appendStatus clears its host, so
      // this used to throw away every entry of a folder big enough to be cut.
      if (result.truncated) container.appendChild(statusLine("Folder truncated — more entries exist."));
      paintTreeDirty();
    }

    /**
     * The dot on a tree row: this file, or something under this folder, is
     * not committed. Read off the same snapshot the Changes badge counts, so
     * the tree and the badge cannot disagree about what is dirty. Painted
     * over the rendered rows rather than by rebuilding them — a snapshot
     * arrives after every turn, and the tree must not flicker for it.
     *
     * Every folder above a changed file is marked too; a closed folder that
     * hides a change would otherwise look exactly like one that does not.
     */
    function projectChangePath(snapshot, path) {
      if (typeof path !== "string" || !path) return "";
      const prefix = snapshot?.projectPrefix ? snapshot.projectPrefix + "/" : "";
      const windows = /^[A-Za-z]:[\\/]|^\\\\/.test(scopeCwd(currentScope));
      const inside = windows ? path.toLowerCase().startsWith(prefix.toLowerCase()) : path.startsWith(prefix);
      return inside ? path.slice(prefix.length) : "";
    }

    function paintTreeDirty() {
      const snapshot = currentState && currentState.changes.snapshot;
      const files = snapshot && Array.isArray(snapshot.files) ? snapshot.files : [];
      const changed = new Set();
      for (const file of files) {
        const path = projectChangePath(snapshot, file?.path);
        if (!path) continue;
        changed.add(path);
        let cut = path.lastIndexOf("/");
        while (cut > 0) {
          changed.add(path.slice(0, cut));
          cut = path.lastIndexOf("/", cut - 1);
        }
      }
      for (const node of tree.querySelectorAll(".gfp-node")) {
        node.classList.toggle("gfp-node-changed", changed.has(node.dataset.rel));
      }
    }

    function makeTreeNode(entry, parentRelPath, listings) {
      const node = doc.createElement("div");
      node.className = "gfp-node desk-ft-node";
      node.dataset.name = entry.name;
      node.dataset.rel = entry.relPath;
      node.dataset.kind = entry.kind;
      const row = doc.createElement("div");
      row.className = "gfp-row desk-ft-row files-browse-row";
      row.setAttribute("role", "button");
      row.tabIndex = 0;
      row.title = entry.relPath;
      const depth = String(entry.relPath).split("/").length - 1;
      row.style.setProperty("--gfp-depth", String(depth));
      const lead = doc.createElement("span");
      lead.className = "gfp-lead desk-ft-lead files-browse-row-icon";
      // Directory rows use a chevron; the folder mark belongs to the project.
      if (entry.kind === "dir") {
        lead.classList.add("desk-ft-twist");
        lead.innerHTML = ICON.chevronRight;
      }
      else renderFileIcon(lead, entry.name, entry.kind);
      const name = doc.createElement("span");
      name.className = "gfp-name desk-ft-name files-browse-row-name";
      name.textContent = entry.name;
      // The uncommitted mark; paintTreeDirty decides whether it shows.
      const dot = doc.createElement("span");
      dot.className = "gfp-node-dot";
      dot.setAttribute("aria-hidden", "true");
      const actions = doc.createElement("div");
      actions.className = "gfp-row-actions desk-ft-row-actions";
      // Copy path is host-free, so every row has a menu — including remote,
      // which has no openExternal/reveal, and directories, which have a path.
      const more = doc.createElement("button");
      more.type = "button";
      more.className = "gfp-icon-button desk-ft-action-btn";
      more.innerHTML = ICON.more;
      more.title = "More actions";
      more.setAttribute("aria-label", "More actions");
      more.setAttribute("aria-haspopup", "menu");
      more.setAttribute("aria-expanded", "false");
      more.addEventListener("click", (event) => {
        event.stopPropagation();
        openRowMenu(more, entry);
      });
      actions.appendChild(more);
      row.append(lead, name, dot, actions);
      node.appendChild(row);
      if (entry.kind === "dir") {
        const children = doc.createElement("div");
        children.className = "gfp-children desk-ft-children";
        node.appendChild(children);
        // A refresh hands the whole tree over at once: this folder was open
        // before, and its new listing came back with the root's, so it is
        // rebuilt already open rather than re-fetched on the way past.
        const reopened = listings && listings.get(entry.relPath);
        if (reopened) {
          node.classList.add("gfp-expanded", "desk-ft-open");
          lead.innerHTML = ICON.chevronDown;
          children.dataset.loaded = "1";
          renderDirectory(children, reopened, entry.relPath, listings);
        }
      }
      const activate = () => entry.kind === "dir" ? toggleDirectory(node, entry, lead) : openFile(entry.relPath);
      row.addEventListener("click", (event) => {
        if (event.target && event.target.closest && event.target.closest(".gfp-row-actions")) return;
        void activate();
      });
      row.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        openRowMenu(row, entry, event);
      });
      row.addEventListener("keydown", (event) => {
        if (event.target === row && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          void activate();
        }
      });
      return node;
    }

    async function toggleDirectory(node, entry, lead) {
      if (!currentScope || !currentState) return;
      const children = node.querySelector(":scope > .gfp-children");
      const opening = !node.classList.contains("gfp-expanded");
      node.classList.toggle("gfp-expanded", opening);
      node.classList.toggle("desk-ft-open", opening);
      lead.innerHTML = opening ? ICON.chevronDown : ICON.chevronRight;
      if (!opening) {
        if (node.readController) node.readController.abort();
        if (node.operation) node.operation.cancel();
        return;
      }
      if (children.dataset.loaded === "1") return;
      appendStatus(children, "Loading…");
      const state = currentState;
      const scopeId = state.scope.id;
      const seq = (directorySeq.get(scopeKey(scopeId, entry.relPath)) || 0) + 1;
      directorySeq.set(scopeKey(scopeId, entry.relPath), seq);
      node.operation = beginOperation("Reading " + entry.relPath, "Loaded " + entry.relPath + ".", "Couldn't read " + entry.relPath + ".");
      const result = await callAccess("list", scopeId, entry.relPath, node);
      if (
        destroyed || currentState !== state
        || !node.classList.contains("gfp-expanded")
        || directorySeq.get(scopeKey(scopeId, entry.relPath)) !== seq
      ) return;
      finishOperation(node.operation, result, () => {
        if (open && currentState === state && node.isConnected) {
          node.classList.remove("gfp-expanded");
          void toggleDirectory(node, entry, lead);
        }
      });
      children.textContent = "";
      if (!result || !result.ok) {
        appendStatus(children, result && result.reason || "Could not list folder.", true);
        return;
      }
      children.dataset.loaded = "1";
      renderDirectory(children, result, entry.relPath);
      applyTreeFilter();
    }

    function renderFileIcon(host, name, kind) {
      // The current project uses the open outline folder across icon themes.
      if (kind === "dir") {
        host.innerHTML = ICON.folderOpen;
        return;
      }
      const icons = ui.fileIcons;
      if (!icons || !icons.baseUrl) {
        host.innerHTML = ICON.file;
        return;
      }
      const id = typeof icons.idFor === "function"
        ? icons.idFor(kind, name)
        : icons.extensionToId
          ? iconIdFromTable(name, icons.extensionToId, icons.defaultId)
          : defaultFileIconId(kind, name);
      const src = joinUrl(icons.baseUrl, id + ".svg");
      const monochrome = Array.isArray(icons.monochromeIds)
        ? icons.monochromeIds.indexOf(id) >= 0
        : MONOCHROME_FILE_ICONS.has(id);
      if (monochrome) {
        // An external SVG with no fill defaults to black. Use it as a mask so
        // the same lazy-loaded asset follows the active host theme instead.
        const glyph = doc.createElement("span");
        glyph.className = "gfp-file-icon-mono desk-ft-icon-mono";
        glyph.style.setProperty("--gfp-icon-url", 'url("' + src.replace(/"/g, "%22") + '")');
        host.appendChild(glyph);
      } else {
        const img = doc.createElement("img");
        img.alt = "";
        img.draggable = false;
        img.src = src;
        host.appendChild(img);
      }
    }

    function applyTreeFilter() {
      if (!currentState) return;
      const query = String(currentState.filter || "").trim().toLowerCase();
      function visit(container) {
        let visible = 0;
        for (const node of container.querySelectorAll(":scope > .gfp-node")) {
          const children = node.querySelector(":scope > .gfp-children");
          const childVisible = children ? visit(children) : 0;
          const matches = !query || String(node.dataset.name || "").toLowerCase().includes(query) || childVisible > 0;
          node.hidden = !matches;
          if (matches) visible++;
        }
        return visible;
      }
      visit(tree);
    }

    async function openFile(relPath, force, expectedRoot) {
      if (!currentScope || !currentState || !relPath) return { ok: false, reason: "no repository scope" };
      if (expectedRoot && currentScope.id !== expectedRoot) return { ok: false, reason: "workspace changed" };
      const state = currentState;
      const scopeId = state.scope.id;
      let tab = state.tabs.get(relPath);
      if (!force && tab && tab.kind !== "pending" && tab.kind !== "error") {
        activateTab(relPath);
        return { ok: true };
      }
      if (tab && (tab.dirty || tab.saving)) { activateTab(relPath); return { ok: false, reason: "File has edits." }; }
      if (tab && tab.loading && !force) { activateTab(relPath); return { ok: false, reason: "Opening file." }; }
      if (tab && tab.readController) tab.readController.abort();
      if (tab && tab.operation) tab.operation.cancel();
      tab = makeTab(scopeId, { relPath, kind: "pending" });
      tab.loading = true;
      tab.operation = beginOperation("Opening " + pathLabel(relPath), "Opened " + pathLabel(relPath) + ".", "Couldn't open " + pathLabel(relPath) + ".");
      state.tabs.set(relPath, tab);
      if (!state.order.includes(relPath)) state.order.push(relPath);
      state.activeRelPath = relPath;
      treeMode = false;
      leaveChanges();
      renderTabs();
      renderViewer();
      setOpen(true);
      const result = await callAccess("read", scopeId, relPath, tab);
      tab.loading = false;
      if (destroyed || currentState !== state || state.tabs.get(relPath) !== tab || tab.dirty) {
        if (tab.operation) tab.operation.cancel();
        return { ok: false, reason: "superseded" };
      }
      finishOperation(tab.operation, result, () => {
        if (open && currentState === state && state.tabs.get(relPath) === tab && !tab.dirty) void openFile(relPath, true);
      });
      if (!result || !result.ok) {
        // The failure stays in the tab it was opened in.
        //
        // It used to be painted over the tree instead: no tab, so nothing named
        // the file that had failed, and the tree's filter box stayed on screen
        // above a message about a file you could no longer see. A tab makes the
        // failure behave like every other open file — it says which file, it
        // can be left open while you look at something else, it closes the same
        // way, and now it is the same tab that was already on screen saying
        // "Opening…", so nothing about the view jumps when the answer lands.
        tab.error = result && result.reason || "Could not open file.";
        tab.canOpenExternally = !!(result && result.openExternal && access.openExternal);
        if (open) {
          renderTabs();
          if (state.activeRelPath === relPath && !treeMode && !changesMode) renderViewer();
        }
        return result || { ok: false, reason: "read failed" };
      }
      const fresh = makeTab(scopeId, result);
      state.tabs.set(relPath, fresh);
      // Another tab may have been selected while this one was opening.
      if (state.activeRelPath === relPath && !treeMode && !changesMode && open) {
        renderTabs(); renderViewer();
      }
      return { ok: true, kind: result.kind };
    }

    function openDiff(snapshot, expectedRoot) {
      if (!currentState || currentScope?.id !== expectedRoot) return { ok: false, reason: "workspace changed" };
      const compute = (win.GrokWebviewHelpers || root.GrokWebviewHelpers || {}).computeLineDiff;
      if (!compute) return { ok: false, reason: "diff renderer unavailable" };
      const { id, title, before, after, line, truncated } = snapshot;
      // Diff the full (already host-capped) snapshot first — computeLineDiff
      // trims shared prefix/suffix in O(N) before any LCS budget check — then
      // window the rendered rows to 1,600 lines around `line` so DOM stays
      // bounded without slicing raw inputs at mismatched offsets.
      const diff = compute(before, after);
      const maxRows = 1600;
      const target = Math.max(0, line || 0);
      let oldNo = 0;
      let newNo = 0;
      const numbered = diff.lines.map(({ type, text }) => ({
        kind: type,
        text,
        oldNo: type === "add" ? null : ++oldNo,
        newNo: type === "del" ? null : ++newNo,
      }));
      let startIdx = 0;
      if (numbered.length > maxRows && target > 0) {
        // Locate the target row first, then back up 300 rendered rows so large
        // preceding replacements or deletions never push `line` past the window.
        let anchorIdx = numbered.findIndex((row) => row.newNo !== null && row.newNo > target);
        if (anchorIdx > 0 && numbered[anchorIdx - 1].kind === "del") {
          let runStart = anchorIdx - 1;
          while (runStart > 0 && numbered[runStart - 1].kind === "del") runStart--;
          if (numbered[runStart].oldNo === target + 1) anchorIdx = runStart;
        }
        if (anchorIdx < 0) anchorIdx = numbered.findIndex((row) => row.oldNo !== null && row.oldNo > target);
        startIdx = anchorIdx < 0 ? Math.max(0, numbered.length - maxRows) : Math.max(0, anchorIdx - 300);
      }
      const rows = numbered.slice(startIdx, startIdx + maxRows);
      const tab = makeTab(expectedRoot, { relPath: id, kind: "diff" });
      tab.diff = { title, rows };
      if (truncated || startIdx > 0 || startIdx + rows.length < numbered.length || diff.truncated) {
        tab.notice = "Showing part of this diff.";
      }
      currentState.tabs.set(id, tab);
      if (!currentState.order.includes(id)) currentState.order.push(id);
      activateTab(id);
      setOpen(true);
      viewer.querySelector(".tdl-add, .tdl-del")?.scrollIntoView({ block: "nearest" });
      return { ok: true };
    }

    function activateTab(relPath) {
      if (!currentState || !currentState.tabs.has(relPath)) return;
      currentState.activeRelPath = relPath;
      treeMode = false;
      // Before renderTabs, not after: the strip asks whether the Changes list
      // is showing when it decides which tab is selected, and renderViewer's
      // own call comes too late to answer it.
      leaveChanges();
      renderTabs();
      renderViewer();
    }

    async function closeTab(relPath) {
      if (!currentState) return false;
      // Capture the scope before the await: switching projects while
      // "Discard changes?" is open swaps currentState, and the same relPath
      // can exist in both scopes — mutating the module variable afterwards
      // would discard the OTHER scope's draft. (The identifier-stale-after-
      // await class; review find, 2026-08-14.)
      const state = currentState;
      const tab = state.tabs.get(relPath);
      if (!tab) return false;
      if (tab.dirty || tab.saving) {
        const answer = await confirmChoice({
          title: "Discard changes?",
          body: tab.saving
            ? l10n("A save is in progress. Closing will not cancel it. Unsaved edits will be discarded.")
            : "Your edits have not been saved.",
          actions: [{ id: "discard", label: "Discard", danger: true }],
        });
        if (answer !== "discard") return false;
      }
      // Was the tab being CLOSED the one on screen? Only that answer decides
      // whether the body needs a new subject, and it has to be read before the
      // bookkeeping below moves activeRelPath onto a survivor.
      const wasOnScreen = !treeMode && !changesMode && state.activeRelPath === relPath;
      if (tab.readController) tab.readController.abort();
      if (tab.operation) tab.operation.cancel();
      state.tabs.delete(relPath);
      state.order = state.order.filter((item) => item !== relPath);
      if (state.activeRelPath === relPath) {
        state.activeRelPath = state.order.length
          ? state.order[state.order.length - 1]
          : null;
      }
      // Repaint only if this scope is still the one on screen — the close
      // took effect in its own scope either way.
      if (state !== currentState) return true;
      renderTabs();
      // Closing a file is tidying, not navigation. Every named tab now carries
      // an X and so does every row of the … menu, so a close can be pressed
      // while the tree or the Changes list is what you are looking at — and
      // this used to open an editor over it, leaving the folder or the Changes
      // button still underlined above somebody else's file. Stay put; the
      // strip repaint is the whole of the change you asked for.
      if (!wasOnScreen) return true;
      if (state.activeRelPath) renderViewer();
      else showTree();
      return true;
    }

    function renderTabs() {
      tabsEl.textContent = "";
      overflowRelPaths = [];
      paintPageHeader();
      if (!currentState) {
        applyStripPlan();
        return;
      }
      for (const relPath of currentState.order) {
        const tab = currentState.tabs.get(relPath);
        if (!tab) continue;
        // `changesMode` counts as "no file is being viewed". Leaving it out
        // drew TWO selected tabs at once — the Changes button underlined and
        // the last-opened file still wearing the active treatment and its X.
        // The flag was kept separate from `treeMode` for exactly this reason
        // (see its declaration) and then never consulted here.
        const isActive = !treeMode && !changesMode && currentState.activeRelPath === relPath;
        const item = doc.createElement("div");
        item.className = "gfp-tab desk-ft-tab" + (isActive ? " gfp-tab-active desk-ft-tab-active" : "");
        item.setAttribute("role", "tab");
        item.dataset.rel = relPath;
        item.title = tab.diff?.title || relPath;
        item.tabIndex = 0;
        const icon = doc.createElement("span");
        icon.className = "gfp-tab-icon";
        renderFileIcon(icon, fileName(relPath), tab.kind === "dir" ? "dir" : "file");
        const name = doc.createElement("span");
        name.className = "gfp-tab-name desk-ft-tab-name";
        name.textContent = tab.diff?.title || fileName(relPath);
        const dirty = doc.createElement("span");
        dirty.className = "gfp-tab-dirty desk-ft-tab-dirty";
        dirty.textContent = tab.dirty ? "•" : "";
        // icon · dot · name · X — the prototype's order, and it is better than
        // the one we shipped for a reason worth naming: with the dot AFTER the
        // name it is the one thing entitled to sit between a filename and the
        // X that closes it, so a dirty tab pushes its own close away exactly
        // when you are most likely to reach for it. In front of the name the
        // dot costs the same width and never separates the pair.
        item.append(icon, dirty, name);
        // Every tab that shows a name carries its own X, active or not.
        // Closing used to require opening the file first, which is worst
        // exactly where tabs are scarcest: in State C a phone shows one tab,
        // so shutting five files meant activating five files.
        // Icon-only tabs hide the X along with the name in CSS, and the
        // planner budgets that mode from icon + dirty dot alone, so a hidden
        // X costs no width. The active tab is never icon-only, so its close
        // is still effectively structural.
        const close = doc.createElement("button");
        close.type = "button";
        close.className = "gfp-tab-close desk-ft-tab-close";
        close.innerHTML = ICON.close;
        close.title = "Close";
        close.setAttribute("aria-label", "Close " + name.textContent);
        close.addEventListener("click", (event) => {
          event.stopPropagation();
          void closeTab(relPath);
        });
        item.appendChild(close);
        item.addEventListener("click", () => activateTab(relPath));
        tabsEl.appendChild(item);
      }
      applyStripPlan();
    }

    /* ---------------------------------------------------------------- *
     * The Changes view
     * ---------------------------------------------------------------- */

    /**
     * Whether to offer the view at all.
     *
     * Three conditions, and each removes a different bad outcome. No adapter
     * call means an older host that would drop the message in silence. A
     * false `gitEnabled` is an embedder saying this mount has no business
     * showing git at all. Not a repository means a button whose only content
     * would be an explanation of why it is empty.
     */
    function gitEnabledNow() {
      if (typeof options.gitEnabled !== "function") return true;
      return !!options.gitEnabled();
    }

    function changesAvailable() {
      if (destroyed || !canGit || !currentState) return false;
      if (!gitEnabledNow()) return false;
      const state = currentState.changes;
      return state.errorKind !== "no-git" && state.errorKind !== "not-a-repo";
    }

    function paintChangesButton() {
      const available = changesAvailable();
      const wasHidden = changesBtn.hidden;
      changesBtn.hidden = !available;
      // Turn cards are painted before the first status read can finish. One
      // live hook retires every existing link when that read says no git,
      // and restores them when a different project does offer Changes.
      doc.body.classList.toggle("changes-unavailable", !available);
      changesBtn.classList.toggle("gfp-changes-selected", !!changesMode);
      changesBtn.setAttribute("aria-pressed", String(!!changesMode));
      const snapshot = currentState && currentState.changes.snapshot;
      const count = snapshot && Array.isArray(snapshot.files) ? snapshot.files.length : 0;
      // The badge counts UNCOMMITTED files only. Unpushed commits are named in
      // words inside the view; a badge that silently added two different things
      // together would be a number nobody could act on.
      changesCount.hidden = !count;
      changesCount.textContent = count > 99 ? "99+" : String(count);
      changesBtn.title = count
        ? (count === 1 ? "Changes — 1 file not committed" : "Changes — " + count.toLocaleString("en-US") + " files not committed")
        : "Changes";
      // Same number, same rule, on the panel toggle — and gone with the
      // Changes button when there is no repository to count.
      toggleCount.hidden = !available || !count;
      toggleCount.textContent = changesCount.textContent;
      paintPageHeader();
      paintTreeDirty();
      if (changesBtn.hidden !== wasHidden) applyStripShrink();
      syncChangesPolling();
    }

    function canPollChanges() {
      return !destroyed && open && changesMode && doc.visibilityState === "visible"
        && changesAvailable() && !gitWritesInFlight
        && typeof options.pollChanges === "function" && options.pollChanges();
    }

    /**
     * Remote status replies are already host frames, which keep a Sprite awake.
     * Thirty seconds stays inside the relay's 90s silence window without a new
     * keepalive protocol. Visibility is a billing boundary: a forgotten tab or
     * a closed view must stop holding the machine, even if a timer was queued.
     * Desktop mounts do not opt in; their host already announces file writes.
     */
    function syncChangesPolling() {
      if (!canPollChanges()) {
        if (changesPollTimer !== null) win.clearInterval(changesPollTimer);
        changesPollTimer = null;
      } else if (changesPollTimer === null) {
        changesPollTimer = win.setInterval(() => {
          if (!canPollChanges()) { syncChangesPolling(); return; }
          void loadChanges({ quiet: true });
        }, 30000);
      }
    }

    function changesVisibilityChanged() {
      syncChangesPolling();
      if (canPollChanges()) void loadChanges({ quiet: true });
    }

    function showChanges() {
      if (!canGit || !currentState) return;
      closeMenu();
      if (currentState.changes.operation) currentState.changes.operation.cancel();
      currentState.changes.operation = beginOperation("Reading what changed", "Changes loaded.", "Couldn't read what changed.");
      changesMode = true;
      treeMode = false;
      rootEl.classList.remove("gfp-viewing");
      if (mount.viewingBodyClass) doc.body.classList.remove(mount.viewingBodyClass);
      tree.hidden = true;
      viewer.hidden = true;
      changesEl.hidden = false;
      rootEl.classList.add("gfp-changes-mode");
      renderTabs();
      paintChangesButton();
      paintRefresh();
      // Before drawing: the badge often has a list already, and its button
      // would say Commit for a moment and then change its mind.
      void loadPullRequest();
      renderChanges();
      // A snapshot older than this visit is a snapshot of somebody else's
      // moment — the agent has very likely written files since. Always re-read
      // on entry; it is two cheap commands and the whole point of the view is
      // that the number is true.
      void loadChanges({});
      // And the same argument for the file you were reading when you left. It
      // was only ever applied to the list, so re-entering Changes on an open
      // diff showed whatever the last connection left there — including a
      // "Reading the diff..." belonging to a read that died with that socket.
      // This is the whole of the owner's workaround: he had to go back to all
      // changes and open the file a second time to make this request happen.
      // Status and diff are different request keys, so neither waits on the
      // other.
      if (currentState.changes.diffPath) void openChangeDiff(currentState.changes.diffPath, false);
    }

    async function loadChanges(opts) {
      if (destroyed || !canGit || !currentScope || !currentState || gitWritesInFlight) return;
      const state = currentState;
      const scopeId = currentScope.id;
      const quiet = !!(opts && opts.quiet);
      if (state.changes.loading && !(opts && opts.force)) return;
      const seq = ++state.changes.loadSeq;
      state.changes.loading = true;
      if (changesMode && !quiet) {
        paintRefresh();
        renderChanges();
      }
      let result;
      try {
        result = await callAccess("gitStatus", scopeId);
      } catch (err) {
        result = { ok: false, kind: "failed", reason: String((err && err.message) || err || "Could not read git status.") };
      }
      if (seq !== state.changes.loadSeq) return;
      state.changes.loading = false;
      if (destroyed || currentState !== state) return;
      // A background failure cannot replace good data, hide a working tab, or
      // erase a notice. The next tick may succeed; explicit reads still explain
      // failures to the person who asked for them.
      finishOperation(state.changes.operation, result, () => showChanges());
      state.changes.operation = null;
      if (quiet && (!result || !result.ok)) return;
      if (result && result.ok) {
        state.changes.snapshot = result.snapshot;
        state.changes.error = "";
        state.changes.errorKind = "";
        // A path that stopped being changed cannot still have its diff on
        // screen — the host would refuse it, and a stale patch is worse than
        // none because it looks current.
        if (state.changes.diffPath && !(result.snapshot.files || []).some((f) => f.path === state.changes.diffPath)) {
          state.changes.diffPath = null;
          state.changes.diffPatch = "";
        }
      } else {
        state.changes.snapshot = null;
        state.changes.errorKind = (result && result.kind) || "failed";
        state.changes.error = (result && result.reason) || "Could not read git status.";
        // The two "there is no git here" answers retire the button entirely
        // rather than parking an explanation behind it.
        if (state.changes.errorKind === "no-git" || state.changes.errorKind === "not-a-repo") {
          if (changesMode) showTree();
        }
      }
      paintChangesButton();
      if (changesMode) {
        paintRefresh();
        void loadPullRequest();
        renderChanges();
      }
    }

    function pullRequestsAvailable() {
      return typeof access.gitPullRequest === "function" && access.gitPullRequestsAvailable?.() !== false;
    }

    async function loadPullRequest() {
      if (!open || destroyed || !currentScope || !currentState || !pullRequestsAvailable()) return;
      const state = currentState.changes;
      const snapshot = state.snapshot;
      const key = pullRequestKey(snapshot);
      if (!key || state.creatingPullRequest === key) return;
      const old = state.pullRequests.get(key);
      if (old?.pending || (old && old.expires > Date.now())) return;
      const entry = { pending: true, result: old?.result, expires: 0 };
      state.pullRequests.delete(key);
      state.pullRequests.set(key, entry);
      if (state.pullRequests.size > 32) state.pullRequests.delete(state.pullRequests.keys().next().value);
      let timeout;
      try {
        const answer = await Promise.race([
          access.gitPullRequest(currentScope.id, {
            expectedBranch: snapshot.branch, expectedHead: snapshot.head,
          }),
          new Promise(resolve => { timeout = win.setTimeout(resolve, 65_000); }),
        ]);
        if (answer?.ok) entry.result = answer.pullRequest;
      } catch (_) {
        // A dropped read keeps the last answer until a later refresh succeeds.
      } finally {
        win.clearTimeout(timeout);
        entry.pending = false;
        entry.expires = Date.now() + (entry.result ? 60_000 : 5_000);
      }
      if (!destroyed && currentState?.changes === state && pullRequestKey(state.snapshot) === key
        && state.pullRequests.get(key) === entry && (!old?.result || entry.result !== old.result)) renderChanges();
    }

    async function createPullRequest(state, key, snapshot, destination) {
      if (!currentScope || currentState?.changes !== state || state.running || state.creatingPullRequest
        || pullRequestKey(state.snapshot) !== key || !pullRequestsAvailable()) return;
      state.creatingPullRequest = key;
      state.notice = null;
      renderChanges();
      let result;
      try {
        result = await access.gitCreatePullRequest(currentScope.id, {
          expectedBranch: snapshot.branch, expectedHead: snapshot.head,
          ...(destination ? { expectedDestination: destination } : {}),
        });
      } catch (_) {
        result = { ok: false };
      } finally {
        state.creatingPullRequest = null;
      }
      if (result?.ok) {
        state.pullRequests.set(key, { result: result.pullRequest, expires: Date.now() + 60_000 });
      }
      if (destroyed || currentState?.changes !== state || pullRequestKey(state.snapshot) !== key) return;
      if (!result?.ok) {
        const cached = state.pullRequests.get(key);
        if (cached) cached.expires = 0;
        const detail = result?.reason;
        const branchChanged = /^The checked-out branch is now (.+), so review Changes and try again\.$/.exec(detail || "");
        const destinationChanged = "Review Changes and try again because the pull request destination changed.";
        const reason = branchChanged
          ? l10n("The checked-out branch is now {0}, so review Changes and try again.", branchChanged[1])
          : detail === destinationChanged ? l10n("Review Changes and try again because the pull request destination changed.")
          : detail || l10n("Try again to check whether GitHub opened the pull request.");
        state.notice = { tone: "warn", text: reason };
        void loadChanges({ quiet: true, force: true });
      }
      renderChanges();
    }

    async function openChangeDiff(path, intent = true) {
      if (!currentScope || !currentState) return;
      const state = currentState;
      const scopeId = currentScope.id;
      if (state.changes.readController) state.changes.readController.abort();
      if (state.changes.diffOperation) state.changes.diffOperation.cancel();
      const operation = state.changes.diffOperation = intent ? beginOperation("Reading changes in " + path, "Changes loaded for " + path + ".", "Couldn't read changes in " + path + ".") : null;
      const seq = ++state.changes.diffSeq;
      state.changes.diffPath = path;
      state.changes.diffPatch = "";
      state.changes.diffTruncated = false;
      state.changes.diffError = "";
      state.changes.diffLoading = true;
      renderChanges();
      let result;
      try {
        const original = state.changes.snapshot?.files.find(file => file.path === path)?.origPath;
        result = root.GrokEnvFile?.isEnvPath(path) || root.GrokEnvFile?.isEnvPath(original)
          ? { ok: false, reason: l10n("Open this file in Files to manage its keys.") }
          : await callAccess("gitDiff", scopeId, path, state.changes);
      } catch (err) {
        result = { ok: false, reason: String((err && err.message) || err || "Could not read the diff.") };
      }
      // `diffSeq` still ours means no NEWER read has taken the flag over, so
      // whatever happens next this read is the one that owns it and must put
      // it down. Returning with it raised is what made the subview say
      // "Reading the diff..." with nothing in flight behind it, and the
      // suppression in refreshDisplayed then read that flag as proof a request
      // was still coming.
      if (seq === state.changes.diffSeq) state.changes.diffLoading = false;
      if (destroyed || seq !== state.changes.diffSeq || currentState !== state || state.changes.diffPath !== path) return;
      finishOperation(operation, result, () => openChangeDiff(path));
      if (result && result.ok) {
        state.changes.diffPatch = result.patch || "";
        state.changes.diffBranch = state.changes.snapshot?.branch;
        state.changes.diffTruncated = !!result.truncated;
      } else {
        state.changes.diffError = (result && result.reason) || "Could not read the diff.";
      }
      renderChanges();
    }

    function closeChangeDiff() {
      if (!currentState) return;
      if (currentState.changes.readController) currentState.changes.readController.abort();
      if (currentState.changes.diffOperation) currentState.changes.diffOperation.cancel();
      currentState.changes.diffPath = null;
      currentState.changes.diffPatch = "";
      currentState.changes.diffError = "";
      renderChanges();
    }

    async function runChangesOp(request) {
      if (!currentScope || !currentState || typeof access.gitRun !== "function") return;
      const state = currentState;
      const scopeId = currentScope.id;
      if (state.changes.running) return;
      const operation = beginOperation("Running Git " + request.op, "Git " + request.op + " finished.", "Couldn't finish Git " + request.op + ".");
      const before = state.changes.snapshot;
      state.changes.running = true;
      gitWritesInFlight += 1;
      // A read started before this write may arrive after its newer snapshot.
      // Invalidate it now, including its loading flag, so it cannot undo a
      // successful commit or strand polling when it eventually returns.
      state.changes.loadSeq += 1;
      state.changes.loading = false;
      syncChangesPolling();
      state.changes.notice = null;
      renderChanges();
      let result;
      try {
        result = await access.gitRun(scopeId, request);
      } catch (err) {
        result = { ok: false, reason: String((err && err.message) || err || "That git command failed.") };
      }
      state.changes.running = false;
      gitWritesInFlight -= 1;
      syncChangesPolling();
      if (destroyed || currentState !== state) return;
      if (result && result.snapshot) state.changes.snapshot = result.snapshot;
      // A failed compound command may have committed before its push failed.
      // Return to the updated Changes controls so retry is replanned from that
      // outcome, rather than replaying the old command and its message.
      finishOperation(operation, result, () => { if (open && currentState === state) showChanges(); });
      // A push can fail after its commit succeeded. An advanced local history
      // with no remaining files proves the message was spent in that case too.
      if (request.op === "commit" && result && (result.ok || (request.push && result.snapshot
        && result.snapshot.branch === request.expectedBranch
        && result.snapshot.ahead > ((before && before.ahead) || 0)
        && Array.isArray(result.snapshot.files) && !result.snapshot.files.length))
        // The box stays open during a slow push: keep what was typed since.
        && state.changes.message === request.message) {
        state.changes.message = "";
      }
      if (result && result.ok) {
        state.changes.notice = { tone: "ok", text: successLine(request, result.snapshot) };
        state.changes.diffPath = null;
        state.changes.diffPatch = "";
      } else {
        let reason = (result && result.reason) || "That git command failed.";
        const branchChanged = /^The checked-out branch is now (.+)\. Check it and try again\.$/.exec(reason);
        if (branchChanged) reason = l10n("The checked-out branch is now {0}. Check it and try again.", branchChanged[1]);
        else if (reason === "HEAD is now detached. Check out a branch and try again.") reason = l10n("HEAD is now detached. Check out a branch and try again.");
        else if (reason === "Could not read the current branch.") reason = l10n("Could not read the current branch.");
        state.changes.notice = {
          tone: "warn",
          text: reason,
          detail: (result && result.detail) || "",
        };
        if (state.changes.notice.text === "The remote has commits you do not have. Pull before pushing."
          && typeof ui.askAgent === "function") {
          state.changes.notice.action = { label: "Ask the agent to pull", run: askAgentToPull };
        } else if (state.changes.notice.text === "Push needs GitHub. Connect it in Settings."
          && typeof ui.openSettings === "function") {
          state.changes.notice.action = { label: "Connect GitHub", run: () => leavePanelFor(ui.openSettings) };
        }
      }
      paintChangesButton();
      const moved = result && !result.ok && result.snapshot && request.expectedBranch !== undefined
        && result.snapshot.branch !== request.expectedBranch;
      if (changesMode) void loadPullRequest();
      if (moved) showBranchNotice(); else renderChanges();
    }

    function leavePanelFor(run) {
      // Reveal the destination before it takes focus. Docked panels stay open.
      if (isOverlay()) setOpen(false);
      run();
    }

    function askAgentWith(message) {
      leavePanelFor(() => ui.askAgent(message));
    }

    function askAgentToPull() {
      askAgentWith(PULL_AGENT_MESSAGE);
    }

    /** What happened, in the person's terms rather than git's. */
    function successLine(request, snapshot) {
      const ahead = snapshot ? Number(snapshot.ahead) || 0 : 0;
      if (request.op === "commit") {
        if (request.push) return "Committed and pushed.";
        return ahead > 0
          ? "Committed. " + (ahead === 1 ? "1 commit is" : ahead.toLocaleString("en-US") + " commits are") + " still only on this machine."
          : "Committed.";
      }
      if (request.op === "push") return "Pushed.";
      if (request.op === "newBranch") return "Now on " + request.branch + ".";
      if (request.op === "revertFile") return "Restored " + request.path + " to the last commit.";
      return "Done.";
    }

    function renderChanges() {
      if (!changesMode) return;
      if (envView) { envView.clear(); envView = undefined; }
      // Like renderViewer, this rebuilds textareas. Keep the caret, selection
      // direction and scroll for this scope only; input listeners already keep
      // the draft text in state. A poll must not interrupt a half-written commit
      // message (or the branch name being entered beside it).
      const live = changesEl.querySelector(".gfp-changes-message, .gfp-changes-branch-input");
      const focused = changesEl.contains(doc.activeElement) ? doc.activeElement : null;
      const editor = focused && focused.matches("textarea, input") ? focused : live;
      const carry = editor && currentState && renderedChangesState === currentState.changes
        ? { selector: editor.classList.contains("gfp-changes-message") ? ".gfp-changes-message" : ".gfp-changes-branch-input",
            start: editor.selectionStart, end: editor.selectionEnd, direction: editor.selectionDirection,
            scrollTop: editor.scrollTop, scrollLeft: editor.scrollLeft, focused: doc.activeElement === editor }
        : null;
      const scrollTop = changesEl.scrollTop;
      renderedChangesState = currentState && currentState.changes;
      changesEl.textContent = "";
      if (!currentState) {
        changesEl.appendChild(changesEmpty("No repository selected."));
        return;
      }
      const state = currentState.changes;
      if (state.diffPath) {
        renderChangeDiff(state);
        return;
      }
      if (state.error) {
        changesEl.appendChild(changesEmpty(state.error));
        return;
      }
      if (!state.snapshot) {
        changesEl.appendChild(changesEmpty(state.loading ? "Reading git status\u2026" : "No status yet."));
        return;
      }
      renderChangesList(state);
      const next = carry && changesEl.querySelector(carry.selector);
      if (next) {
        if (carry.focused && open && doc.visibilityState === "visible") next.focus({ preventScroll: true });
        next.setSelectionRange(carry.start, carry.end, carry.direction);
        next.scrollTop = carry.scrollTop;
        next.scrollLeft = carry.scrollLeft;
      }
      changesEl.scrollTop = scrollTop;
    }

    /**
     * The diff, in the product's one diff style.
     *
     * Same markup as chat.js's `buildInlineDiffRegion`: a sign column, a
     * right-aligned line-number gutter sized to the widest number actually
     * shown, and the code. A hunk boundary becomes the same dashed rule that
     * separates two non-contiguous edits in a tool call, because it means the
     * same thing — the file jumps here.
     */
    function diffRegion(rows) {
      const wrap = doc.createElement("div");
      wrap.className = "tool-diff-region gfp-diff-region";
      let widest = 0;
      for (const row of rows) {
        const shown = row.kind === "del" ? row.oldNo : row.newNo;
        if (shown && shown > widest) widest = shown;
      }
      // Floored at 4ch so everything up to 999 looks exactly like the inline
      // diff; only a four-digit file widens the track.
      const digits = String(widest || 0).length;
      wrap.style.setProperty("--tdl-num-w", Math.max(4, digits + 1) + "ch");
      for (const row of rows) {
        if (row.kind === "hunk") {
          const sep = doc.createElement("div");
          sep.className = "tdl-sep";
          wrap.appendChild(sep);
          continue;
        }
        const line = doc.createElement("div");
        line.className = "tdl" + (row.kind === "add" ? " tdl-add" : row.kind === "del" ? " tdl-del" : "");
        const sign = doc.createElement("span");
        sign.className = "tdl-sign";
        sign.textContent = row.kind === "add" ? "+" : row.kind === "del" ? "\u2212" : "";
        sign.setAttribute("aria-hidden", "true");
        const num = doc.createElement("span");
        num.className = "tdl-num";
        const shown = row.kind === "del" ? row.oldNo : row.newNo;
        num.textContent = shown ? String(shown) : "";
        const code = doc.createElement("span");
        code.className = "tdl-code";
        code.textContent = row.kind === "meta" ? "\u2026 " + row.text : row.text;
        line.append(sign, num, code);
        wrap.appendChild(line);
      }
      return wrap;
    }

    function changesEmpty(text) {
      const el = doc.createElement("p");
      el.className = "gfp-changes-empty";
      el.textContent = text;
      return el;
    }

    function renderChangesList(state) {
      const snapshot = state.snapshot;
      const files = Array.isArray(snapshot.files) ? snapshot.files : [];

      // 1. Where the work is. Branch name wraps so long worktree slugs stay
      //    readable at narrow widths; the agent action takes its own row below.
      const branchInfo = changesBranchLine(snapshot);
      const branchRow = doc.createElement("div");
      branchRow.className = "gfp-changes-branch";
      const branchHead = doc.createElement("div");
      branchHead.className = "gfp-changes-branch-head";
      const branchIcon = doc.createElement("span");
      branchIcon.className = "gfp-changes-branch-icon";
      branchIcon.innerHTML = ICON.branch;
      const branchText = doc.createElement("div");
      branchText.className = "gfp-changes-branch-text";
      const branchName = doc.createElement("span");
      branchName.className = "gfp-changes-branch-name";
      appendWrappedBranchName(branchName, branchInfo.branch, doc);
      branchText.appendChild(branchName);
      if (branchInfo.note) {
        const note = doc.createElement("span");
        note.className = "gfp-changes-branch-note";
        note.textContent = branchInfo.note;
        branchText.appendChild(note);
      }
      branchHead.append(branchIcon, branchText);
      branchRow.appendChild(branchHead);
      const branchAction = typeof ui.askAgent === "function" ? changesBranchAction(snapshot) : null;
      if (branchAction) {
        const actions = doc.createElement("div");
        actions.className = "gfp-changes-branch-actions";
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.className = "gfp-changes-secondary gfp-changes-branch-action "
          + (branchAction.kind === "pull" ? "gfp-changes-ask-pull" : "gfp-changes-ask-push");
        btn.textContent = branchAction.label;
        btn.title = branchAction.title;
        btn.addEventListener("click", () => askAgentWith(branchAction.message));
        actions.appendChild(btn);
        branchRow.appendChild(actions);
      }
      changesEl.appendChild(branchRow);

      // 2. The answer to "is it safe to walk away", in one line.
      const headline = changesHeadline(snapshot);
      const headlineEl = doc.createElement("p");
      headlineEl.className = "gfp-changes-headline gfp-changes-" + headline.tone;
      headlineEl.textContent = headline.text;
      // The size of it, beside the count of it. "8 files not committed" says
      // how many places changed and nothing about how much — which is the
      // difference between a rename sweep and a rewrite, and it is the number
      // the turn card has been showing all along.
      // snapshot.files, not the `files` binding below — that one is declared
      // further down this function and reading it here is a dead-zone throw.
      const total = changeTotalLabel(snapshot.files);
      if (total) {
        const totalEl = doc.createElement("span");
        totalEl.className = "gfp-change-stat gfp-changes-total";
        appendCountLabel(totalEl, total, doc);
        headlineEl.appendChild(doc.createTextNode(" "));
        headlineEl.appendChild(totalEl);
      }
      changesEl.appendChild(headlineEl);

      // 3. The outcome of the last run, if there was one. Above the list,
      //    because it is about to be contradicted by the list otherwise.
      if (state.notice) {
        const notice = doc.createElement("div");
        notice.className = "gfp-changes-notice gfp-changes-" + state.notice.tone;
        const line = doc.createElement("p");
        line.className = "gfp-changes-notice-text";
        if (state.notice.tone === "warn") line.innerHTML = ICON.warning;
        line.append(state.notice.text);
        notice.appendChild(line);
        if (state.notice.detail) {
          const detail = doc.createElement("pre");
          detail.className = "gfp-changes-notice-detail";
          detail.textContent = state.notice.detail.trim();
          notice.appendChild(detail);
        }
        if (state.notice.action) {
          const action = doc.createElement("button");
          action.type = "button";
          action.className = "gfp-changes-secondary gfp-changes-notice-action";
          action.textContent = state.notice.action.label;
          action.addEventListener("click", state.notice.action.run);
          notice.appendChild(action);
        }
        changesEl.appendChild(notice);
      }

      // 4. The files. Each row is a link to its own diff and nothing else —
      //    the destructive action lives one level in, behind having looked.
      if (files.length) {
        changesEl.appendChild(changesSectionHeader("Not committed"));
        const list = doc.createElement("div");
        list.className = "gfp-changes-list";
        // A beginner's unignored node_modules can contain thousands of files.
        // Cap DOM work only: the full snapshot drives counts, validation and
        // commit scope, including files below this fold.
        const rowLimit = 200;
        for (const file of files.slice(0, rowLimit)) {
          list.appendChild(changeRow(file));
        }
        if (files.length > rowLimit) {
          const more = doc.createElement("p");
          more.className = "gfp-changes-more";
          more.textContent = "and " + (files.length - rowLimit).toLocaleString("en-US") + " more";
          list.appendChild(more);
        }
        changesEl.appendChild(list);
      }

      // 5. Unpushed commits, only when there are some and nothing uncommitted
      //    is shouting louder. Two lists at once is the noise the owner
      //    specifically asked not to have.
      const unpushed = Array.isArray(snapshot.unpushed) ? snapshot.unpushed : [];
      if (unpushed.length && !files.length) {
        changesEl.appendChild(changesSectionHeader("Not pushed"));
        const list = doc.createElement("div");
        list.className = "gfp-changes-commits";
        for (const commit of unpushed.slice(0, 8)) {
          const row = doc.createElement("div");
          row.className = "gfp-changes-commit";
          const sha = doc.createElement("code");
          sha.className = "gfp-changes-sha";
          sha.textContent = commit.sha;
          const subject = doc.createElement("span");
          subject.className = "gfp-changes-subject";
          subject.textContent = commit.subject;
          row.append(sha, subject);
          list.appendChild(row);
        }
        if (unpushed.length > 8) {
          const more = doc.createElement("p");
          more.className = "gfp-changes-more";
          more.textContent = snapshot.unpushedTruncated
            ? "and more"
            : "and " + (unpushed.length - 8) + " more";
          list.appendChild(more);
        }
        changesEl.appendChild(list);
      }

      changesEl.appendChild(changesActions(state, snapshot, files));
    }

    function changesSectionHeader(label) {
      const heading = doc.createElement("div");
      heading.className = "gfp-changes-section";
      heading.textContent = label;
      return heading;
    }

    function changeRow(file) {
      const row = doc.createElement("button");
      row.type = "button";
      row.className = "gfp-change-row gfp-change-" + (file.status === "?" ? "new" : file.status.toLowerCase());
      row.dataset.path = file.path;
      row.title = changeWord(file.status) + " \u2014 " + file.path;

      const badge = doc.createElement("span");
      badge.className = "gfp-change-badge";
      // An untracked file is an ADDED file, and it says so with the same
      // letter the turn card prints. The panel used to say "+" here and the
      // word "new" at the other end of the row -- two vocabularies for one
      // fact, on the two surfaces a person compares side by side.
      badge.textContent = file.status === "?" ? "A" : file.status;
      badge.setAttribute("aria-hidden", "true");

      const name = doc.createElement("span");
      name.className = "gfp-change-name";
      const base = fileName(file.path);
      const dir = file.path.slice(0, Math.max(0, file.path.length - base.length - 1));
      const baseEl = doc.createElement("span");
      baseEl.className = "gfp-change-base";
      baseEl.textContent = base;
      name.appendChild(baseEl);
      if (dir) {
        const dirEl = doc.createElement("span");
        dirEl.className = "gfp-change-dir";
        dirEl.textContent = dir;
        name.appendChild(dirEl);
      }

      row.append(badge, name);

      const counts = changeCountLabel(file);
      if (counts) {
        const stat = doc.createElement("span");
        stat.className = "gfp-change-stat";
        appendCountLabel(stat, counts, doc);
        row.appendChild(stat);
      }
      // Nothing takes the stat column's place for an untracked file. Counting
      // its lines needs a host-side read per file (no `git diff` entry exists),
      // and the turn card already summarises what changed in the round.

      row.addEventListener("click", () => void openChangeDiff(file.path));
      return row;
    }

    /**
     * The commit box and its buttons.
     *
     * The common case — "put this somewhere I will not lose it" — stays one
     * press on the primary, and everything else is deliberately quieter than
     * it: a second commit that does not push, and the branch escape hatch.
     * The hint precedes the message; both commit choices share the row below it.
     */
    function changesActions(state, snapshot, files) {
      const wrap = doc.createElement("div");
      wrap.className = "gfp-changes-actions";
      const key = pullRequestKey(snapshot);
      const lookup = key && pullRequestsAvailable() ? state.pullRequests.get(key) : null;
      let pullRequest = lookup?.result;
      const checking = lookup?.pending && !pullRequest;
      if (pullRequest?.kind === "ask" && typeof ui.askAgent !== "function") pullRequest = null;
      if (pullRequest?.kind === "create" && typeof access.gitCreatePullRequest !== "function") pullRequest = null;
      const primary = changesPrimaryAction(snapshot, { message: state.message, pullRequest });
      // Declared up here because the message box's listener, built below,
      // has to keep it in step and closes over the binding.
      let onlyBtn = null;

      const hint = doc.createElement("p");
      hint.className = "gfp-changes-hint";
      hint.textContent = primary.hint;
      wrap.appendChild(hint);

      if (files.length) {
        const box = doc.createElement("textarea");
        box.className = "gfp-changes-message";
        box.rows = 2;
        box.placeholder = "What changed?";
        box.value = state.message;
        box.setAttribute("aria-label", "Commit message");
        box.addEventListener("input", () => {
          state.message = box.value;
          const next = changesPrimaryAction(snapshot, { message: state.message });
          runBtn.disabled = next.disabled || state.running || typeof state.branchDraft === "string";
          hint.textContent = next.hint;
          if (onlyBtn) {
            onlyBtn.disabled = changesCommitOnlyAction(snapshot, { message: state.message }).disabled
              || state.running || typeof state.branchDraft === "string";
          }
        });
        wrap.appendChild(box);
      }

      const runBtn = doc.createElement("button");
      runBtn.type = "button";
      runBtn.className = "gfp-changes-primary";
      runBtn.textContent = state.running ? "Working\u2026" : checking ? l10n("Checking for a pull request…") : primary.label;
      if (checking) runBtn.setAttribute("aria-busy", "true");
      if (primary.op === "viewPr") {
        const badge = doc.createElement("span");
        badge.className = "gfp-changes-pr-state";
        badge.textContent = pullRequestStateLabel(pullRequest.state);
        runBtn.append(" ", badge);
      }
      // Naming a branch takes over: one enabled primary at a time is the whole
      // design of this block.
      runBtn.disabled = primary.disabled || state.running || !!state.creatingPullRequest || typeof state.branchDraft === "string";
      runBtn.addEventListener("click", () => {
        if (!primary.op) return;
        if (primary.op === "commit") {
          void runChangesOp({ op: "commit", message: state.message, push: !!primary.push, expectedBranch: snapshot.branch });
          return;
        }
        if (primary.op === "push") void confirmedPush(snapshot);
        if (primary.op === "createPr") void createPullRequest(state, key, snapshot, pullRequest.destination);
        if (primary.op === "askPr") askAgentWith(PULL_REQUEST_AGENT_MESSAGE);
        if (primary.op === "viewPr" && /^https:\/\/github\.com\/[a-z\d-]+\/[a-z\d_.-]+\/pull\/[1-9]\d*$/i.test(pullRequest.url)) {
          root.open(pullRequest.url, "_blank", "noopener,noreferrer");
        }
      });
      const actionRow = doc.createElement("div");
      actionRow.className = "gfp-changes-action-row";
      actionRow.appendChild(runBtn);
      if (files.length) {
        const rule = doc.createElement("p");
        rule.className = "gfp-changes-rule";
        rule.textContent = l10n("Commits every changed file. To commit only some of them, use your editor or Git.");
        wrap.appendChild(rule);
        // Their diff is hidden, so say it here: a pushed key can't be taken back.
        const env = files.filter(file => file.status !== "D" && root.GrokEnvFile?.isEnvPath(file.path)).map(file => file.path);
        if (env.length) {
          const warning = doc.createElement("p");
          warning.className = "gfp-changes-rule gfp-changes-env";
          warning.textContent = l10n("This includes {0}. Its keys would be saved in Git, and a push shares them.", env.join(", "));
          wrap.appendChild(warning);
        }
      }
      wrap.appendChild(actionRow);

      const commitOnly = changesCommitOnlyAction(snapshot, { message: state.message });
      if (commitOnly.show) {
        onlyBtn = doc.createElement("button");
        onlyBtn.type = "button";
        onlyBtn.className = "gfp-changes-secondary gfp-changes-commit-only";
        onlyBtn.textContent = commitOnly.label;
        onlyBtn.disabled = commitOnly.disabled || state.running || typeof state.branchDraft === "string";
        onlyBtn.addEventListener("click", () => {
          void runChangesOp({ op: "commit", message: state.message, push: false, expectedBranch: snapshot.branch });
        });
        actionRow.classList.add("has-commit-only");
        actionRow.prepend(onlyBtn);
      }

      // The escape hatch, and the reason the primary button can stay a single
      // promise: anybody who does not want to commit onto this branch can move
      // the work first, and that is one line rather than a second mode.
      if (files.length && snapshot.isDefaultBranch && !snapshot.detached) {
        if (typeof state.branchDraft === "string") {
          if (!branchSheet) wrap.appendChild(branchNameRow(state));
        } else {
          const move = doc.createElement("button");
          move.type = "button";
          move.className = "gfp-changes-secondary gfp-changes-move-branch";
          move.textContent = "Move to a new branch\u2026";
          move.disabled = state.running;
          move.addEventListener("click", () => {
            state.branchDraft = "";
            if (rootEl.classList.contains("gfp-narrow-touch")) {
              openBranchSheet(state);
              renderChanges();
              return;
            }
            renderChanges();
            const input = changesEl.querySelector(".gfp-changes-branch-input");
            if (input) input.focus();
          });
          wrap.appendChild(move);
        }
      }
      return wrap;
    }

    /**
     * Naming the branch, in the panel rather than in a dialog.
     *
     * The host is the authority on what git will accept — it re-plans every
     * operation from its own snapshot and refuses names git would reject — so
     * this checks only enough to keep the button from being pressable while it
     * obviously cannot work. A second copy of the real rule here would be one
     * more thing to keep in step with isValidBranchName.
     */
    function openBranchSheet(state) {
      closeMenu();
      branchSheetState = state;
      branchSheet = doc.createElement("div");
      branchSheet.className = "gfp-branch-sheet-layer";
      const sheet = doc.createElement("section");
      sheet.className = "gfp-branch-sheet";
      sheet.setAttribute("role", "dialog");
      sheet.setAttribute("aria-modal", "true");
      sheet.setAttribute("aria-label", l10n("Move to a new branch"));
      const head = doc.createElement("div");
      head.className = "gfp-branch-sheet-header";
      const heading = doc.createElement("h2");
      heading.textContent = l10n("Move to a new branch");
      const close = doc.createElement("button");
      close.type = "button";
      close.className = "gfp-icon-button";
      close.innerHTML = ICON.close;
      close.setAttribute("aria-label", l10n("Cancel"));
      close.addEventListener("click", () => { closeBranchSheet(); renderChanges(); });
      head.append(close, heading);
      sheet.append(head, branchNameRow(state, true));
      branchSheet.appendChild(sheet);
      branchSheet.addEventListener("click", event => {
        if (event.target === branchSheet) { closeBranchSheet(); renderChanges(); }
      });
      doc.body.appendChild(branchSheet);
      notifyOverlays();
      sheet.querySelector("input").focus();
    }

    function closeBranchSheet() {
      if (!branchSheet) return;
      branchSheet.remove();
      branchSheet = null;
      branchSheetState.branchDraft = null;
      branchSheetState = null;
      notifyOverlays();
    }

    function branchNameRow(state, inSheet = false) {
      const row = doc.createElement("div");
      row.className = "gfp-changes-branch-row";

      const input = doc.createElement("input");
      input.type = "text";
      input.className = "gfp-changes-branch-input";
      input.placeholder = "new-branch-name";
      input.value = state.branchDraft;
      input.setAttribute("aria-label", l10n("Name for the new branch"));
      input.autocomplete = "off";
      input.spellcheck = false;

      const create = doc.createElement("button");
      create.type = "button";
      create.className = "gfp-changes-primary gfp-changes-branch-create";
      create.textContent = l10n("Create branch");

      const cancel = doc.createElement("button");
      cancel.type = "button";
      cancel.className = "gfp-changes-secondary gfp-changes-branch-cancel";
      cancel.textContent = l10n("Cancel");

      const usable = () => {
        const name = input.value.trim();
        return !!name && !/\s/.test(name) && !state.running;
      };
      const sync = () => { create.disabled = !usable(); };
      const submit = () => {
        if (!usable()) return;
        const name = input.value.trim();
        state.branchDraft = null;
        closeBranchSheet();
        void runChangesOp({ op: "newBranch", branch: name });
      };

      input.addEventListener("input", () => { state.branchDraft = input.value; sync(); });
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") { event.preventDefault(); submit(); }
        // Escape leaves the naming state without touching the repository. It
        // stops there rather than bubbling, because the panel's own Escape
        // closes the whole thing and losing the view is not what "never mind
        // about the branch name" should mean.
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          state.branchDraft = null;
          closeBranchSheet();
          renderChanges();
        }
      });
      create.addEventListener("click", submit);
      cancel.addEventListener("click", () => { state.branchDraft = null; closeBranchSheet(); renderChanges(); });
      sync();

      if (inSheet) {
        const label = doc.createElement("label");
        label.className = "gfp-branch-sheet-label";
        label.textContent = l10n("Branch name");
        label.appendChild(input);
        row.append(label, cancel, create);
      } else row.append(input, create, cancel);
      return row;
    }

    /** Polling can show another branch while a question about this one is open.
     *  An updated host refuses the old branch; an older one would act on the new. */
    function branchMoved(branch) {
      const now = currentState.changes.snapshot;
      if (branch === undefined || !now || now.branch === branch) return false;
      currentState.changes.notice = { tone: "warn", text: now.branch === null
        ? l10n("HEAD is now detached. Check out a branch and try again.")
        : l10n("The checked-out branch is now {0}. Check it and try again.", now.branch), detail: "" };
      showBranchNotice();
      return true;
    }

    /** The diff on screen was read on the other branch, and the notice sits at
     *  the top of the list, above whatever could be pressed next. */
    function showBranchNotice() {
      currentState.changes.diffPath = null;
      currentState.changes.diffPatch = "";
      renderChanges();
      changesEl.scrollTop = 0;
    }

    /**
     * Pushing the default branch is the one push worth interrupting.
     *
     * Not because it is destructive — it is not — but because on `main` it is
     * the one that other people see immediately, and a phone in a pocket is an
     * easy place to press a button by accident.
     */
    async function confirmedPush(snapshot) {
      const scopeId = currentScope?.id;
      if (snapshot.isDefaultBranch) {
        const answer = await confirmChoice({
          title: "Push to " + snapshot.branch + "?",
          body: "This is the default branch, so anyone working from it will see these commits.",
          actions: [{ id: "push", label: "Push" }],
        });
        if (answer !== "push" || currentScope?.id !== scopeId || branchMoved(snapshot.branch)) return;
      }
      await runChangesOp({ op: "push", expectedBranch: snapshot.branch });
    }

    function renderChangeDiff(state) {
      const path = state.diffPath;
      const file = (state.snapshot && (state.snapshot.files || []).find((f) => f.path === path)) || null;

      const head = doc.createElement("div");
      head.className = "gfp-changes-diff-head";
      const back = doc.createElement("button");
      back.type = "button";
      back.className = "gfp-changes-back";
      back.title = "Back to changes";
      back.setAttribute("aria-label", "Back to changes");
      back.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';
      back.addEventListener("click", closeChangeDiff);
      const name = doc.createElement("span");
      name.className = "gfp-changes-diff-name";
      name.textContent = path;
      name.title = path;
      head.append(back, name);
      if (file) {
        const word = doc.createElement("span");
        word.className = "gfp-changes-diff-word";
        word.textContent = changeWord(file.status);
        head.appendChild(word);
        // The row you pressed to get here showed these two numbers; the header
        // that replaced it did not, so the size of what you are reading
        // disappeared at the moment you started reading it.
        const counts = changeCountLabel(file);
        if (counts) {
          const stat = doc.createElement("span");
          stat.className = "gfp-change-stat";
          appendCountLabel(stat, counts, doc);
          head.appendChild(stat);
        }
      }
      changesEl.appendChild(head);

      if (state.diffLoading) {
        changesEl.appendChild(changesEmpty("Reading the diff\u2026"));
        return;
      }
      if (state.diffError) {
        changesEl.appendChild(changesEmpty(state.diffError));
        return;
      }

      const rows = parseUnifiedDiff(state.diffPatch);
      if (!rows.length) {
        // A real and confusing case: a file git reports as changed whose
        // content is identical, which is what a mode change or a line-ending
        // rewrite looks like. Saying so beats an empty box.
        changesEl.appendChild(changesEmpty("No line changes to show \u2014 the file's permissions or line endings changed."));
      } else {
        changesEl.appendChild(diffRegion(rows));
        if (state.diffTruncated) {
          changesEl.appendChild(changesEmpty("This diff is too large to show in full."));
        }
      }

      // Revert lives HERE and nowhere else: after the person has seen exactly
      // what they would be throwing away. A discard button in the file list
      // would be one mis-tap from losing work with no undo.
      const foot = doc.createElement("div");
      foot.className = "gfp-changes-diff-foot";
      // Older hosts did not tell the renderer how the repository relates to
      // the project. Its file reads still use the project as their fence.
      const projectPath = typeof state.snapshot?.projectPrefix === "string" && projectChangePath(state.snapshot, path);
      if (projectPath && file && file.status !== "D" && file.status !== "U") {
        const scopeId = currentScope?.id;
        const open = doc.createElement("button");
        open.type = "button";
        open.className = "gfp-changes-secondary gfp-changes-open";
        open.textContent = l10n("Open");
        open.addEventListener("click", () => void openFile(projectPath, false, scopeId));
        foot.appendChild(open);
      }
      if (canDiscard(file) && typeof access.gitRun === "function") {
        const discard = doc.createElement("button");
        discard.type = "button";
        discard.className = "gfp-changes-discard";
        discard.innerHTML = ICON.undo;
        const label = doc.createElement("span");
        label.textContent = "Discard these changes";
        discard.appendChild(label);
        discard.disabled = !!state.running;
        discard.addEventListener("click", async () => {
          const scopeId = currentScope?.id;
          const branch = state.diffBranch;
          const answer = await confirmChoice({
            title: "Discard changes to " + fileName(path) + "?",
            body: "This restores the file to the last commit. It cannot be undone.",
            actions: [{ id: "discard", label: "Discard", danger: true }],
          });
          // The project can change while the question is open, and another project
          // can hold a file with the same path.
          if (answer !== "discard" || currentScope?.id !== scopeId || currentState?.changes !== state || branchMoved(branch)) return;
          await runChangesOp({ op: "revertFile", path: path, expectedBranch: branch });
        });
        foot.appendChild(discard);
      }
      if (foot.childNodes.length) changesEl.appendChild(foot);
    }

    function currentTab() {
      return currentState && currentState.activeRelPath
        ? currentState.tabs.get(currentState.activeRelPath) || null
        : null;
    }

    function showTree() {
      if (envView) { envView.clear(); envView = undefined; }
      if (!treeMode || changesMode) closeMenu();
      closeBranchSheet();
      treeMode = true;
      changesMode = false;
      changesEl.hidden = true;
      rootEl.classList.remove("gfp-changes-mode");
      paintChangesButton();
      rootEl.classList.remove("gfp-viewing");
      if (mount.viewingBodyClass) doc.body.classList.remove(mount.viewingBodyClass);
      tree.hidden = false;
      viewer.hidden = true;
      renderTabs();
      paintRefresh();
      if (currentState && currentState.tree && renderedTreeState !== currentState) {
        renderRootTree(currentState);
      } else if (currentState && !currentState.tree && open) {
        void loadRootTree();
      }
    }


    /**
     * The open file's action row. No back chevron and no filename: both were
     * saying something the panel already says. The tab strip above names the
     * file and marks it dirty, and the project title beside it is the way back
     * to the tree — so the breadcrumb row was a third copy of the same two
     * facts, costing a row of height on a phone.
     */
    function viewerHead() {
      const head = doc.createElement("div");
      head.className = "gfp-viewer-head desk-ft-toolbar files-browse-viewer-head";
      return head;
    }

    /** The highlighter, or null where it was not loaded (VS Code does not ship
     *  the panel at all, and a stale relay page may predate this script). Every
     *  use is guarded: no highlighter means plain text, never a broken viewer. */
    function highlighter() {
      const api = root.GrokSyntaxHighlight;
      return api && typeof api.highlightCode === "function" ? api : null;
    }

    /** Paint `text` into `el` as code — highlighted when we recognise the
     *  language, plain otherwise. The ONLY place file contents become markup;
     *  the highlighter escapes everything it emits, and the fallback assigns
     *  textContent so raw source can never reach innerHTML. */
    function paintCode(el, text, relPath) {
      const api = highlighter();
      const lang = api ? api.languageForPath(relPath || "") : "";
      if (!api || !lang) {
        el.textContent = text;
        return;
      }
      el.innerHTML = api.highlightCode(text, lang);
    }

    /**
     * The editable surface.
     *
     * With a known language this is the textarea-over-`<pre>` overlay: the
     * textarea keeps its real text but paints it transparent (caret and
     * selection stay visible), and an aria-hidden `<pre>` behind it shows the
     * highlighted copy. The textarea remains the single source of truth for the
     * bytes — the underlay is decoration and never feeds a save, so the worst
     * failure this can produce is misaligned colour, never a wrong file.
     *
     * Alignment is the whole trick: both layers must agree on font, size,
     * line-height, padding AND wrapping, which is why the CSS pins
     * `white-space: pre-wrap` + `overflow-wrap: break-word` on both rather than
     * leaving the textarea on its default soft wrap.
     *
     * Without a language (or without the highlighter) it degrades to exactly
     * the plain textarea this replaced — the deliberate escape hatch, since a
     * mobile keyboard's IME over transparent text is the one risk here that
     * cannot be settled by reading the code.
     */
    function buildEditor(tab) {
      const editor = doc.createElement("textarea");
      editor.className = "gfp-editor desk-ft-editor files-browse-editor";
      editor.value = tab.draftText;
      editor.spellcheck = false;
      // Held, not hidden, while a Reload is in flight — see reloadTab.
      editor.readOnly = !!tab.reloading;
      editor.setAttribute("aria-label", "Edit " + tab.relPath);

      const api = highlighter();
      const lang = api ? api.languageForPath(tab.relPath || "") : "";
      if (!api || !lang) {
        editor.addEventListener("input", () => {
          applyDraft(tab, editor.value);
          patchDirtyUi(tab);
        });
        return editor;
      }

      const wrap = doc.createElement("div");
      wrap.className = "gfp-code-edit";
      const under = doc.createElement("pre");
      under.className = "gfp-code-underlay";
      under.setAttribute("aria-hidden", "true");
      editor.classList.add("gfp-editor-overlaid");

      // A textarea shows a final empty line for a trailing newline; a `<pre>`
      // does not. Without this sentinel the two drift apart by one line the
      // moment the file ends in a newline — which is nearly every file.
      const repaint = () => {
        const text = editor.value;
        under.innerHTML = api.highlightCode(text.endsWith("\n") ? text + " " : text, lang);
      };
      repaint();

      // Small files repaint SYNCHRONOUSLY — highlighting a few KB costs well
      // under a millisecond, and deferring it puts a visible frame of stale
      // colour behind the caret for no gain. Only past the threshold is it
      // worth coalescing to one repaint per frame, where the cost is real and a
      // fast typist can outrun it.
      //
      // Scheduled THROUGH the view, not by pulling the function off it —
      // `requestAnimationFrame` called detached from its window throws
      // "Illegal invocation" in a browser, which a happy-dom test would never
      // have shown because it falls through to the setTimeout branch there.
      const COALESCE_ABOVE_BYTES = 32 * 1024;
      const view = doc.defaultView || root;
      let queued = false;
      const schedule = () => {
        if (editor.value.length <= COALESCE_ABOVE_BYTES) return repaint();
        if (queued) return;
        queued = true;
        const run = () => {
          queued = false;
          repaint();
        };
        if (typeof view.requestAnimationFrame === "function") view.requestAnimationFrame(run);
        else view.setTimeout(run, 16);
      };
      editor.addEventListener("input", () => {
        applyDraft(tab, editor.value);
        patchDirtyUi(tab);
        schedule();
      });
      // Both layers scroll as one. Vertical is what matters (wrapping is
      // identical, so there is no horizontal scroll), but syncing both costs
      // nothing and survives a future change to the wrap mode.
      editor.addEventListener("scroll", () => {
        under.scrollTop = editor.scrollTop;
        under.scrollLeft = editor.scrollLeft;
      });

      wrap.appendChild(under);
      wrap.appendChild(editor);
      return wrap;
    }

    function leaveChanges() {
      if (!changesMode) return;
      closeBranchSheet();
      changesMode = false;
      changesEl.hidden = true;
      rootEl.classList.remove("gfp-changes-mode");
      paintChangesButton();
      paintRefresh();
    }

    /**
     * Re-read the status because something outside the panel changed the tree.
     *
     * The whole value of the count on the button is that it is true without
     * anybody asking, and the agent writing files is precisely when it stops
     * being true. Cheap enough to call freely: two git commands with
     * GIT_OPTIONAL_LOCKS=0, and it no-ops when the view was never available.
     */
    function refreshChangesQuietly() {
      if (!canGit || !currentState || !gitEnabledNow()) return;
      void loadChanges({});
    }

    let stopLineNumbers;

    // Keep the highlighted source intact for selection and multiline tokens.
    // Index offsets once, then measure only a viewport of line starts.
    function numberSource(body, pre) {
      const starts = [0];
      const runs = [];
      const walker = doc.createTreeWalker(pre, 4 /* SHOW_TEXT */);
      let offset = 0;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.data;
        if (!text) continue;
        runs.push({ node, offset });
        const newline = /\r\n?|\n/g;
        while (newline.exec(text)) starts.push(offset + newline.lastIndex);
        offset += text.length;
      }
      if (starts.length > 1 && starts.at(-1) === offset) starts.pop();
      // Chromium scans a text node's layout fragments for each range. Bound
      // that scan on large unhighlighted files without adding line elements.
      if (runs.length === 1 && !pre.childElementCount && starts.length > 1024) {
        const text = runs[0].node.data;
        const chunk = 512;
        const pieces = doc.createDocumentFragment();
        runs.length = 0;
        for (let i = 0; i < starts.length; i += chunk) {
          const node = doc.createTextNode(text.slice(starts[i], starts[i + chunk]));
          runs.push({ node, offset: starts[i] });
          const part = doc.createElement("span");
          part.className = "gfp-source-part";
          part.appendChild(node);
          pieces.appendChild(part);
        }
        pre.replaceChildren(pieces);
      }
      const gutter = doc.createElement("div");
      gutter.className = "gfp-line-numbers tdl-num";
      gutter.setAttribute("aria-hidden", "true");
      gutter.style.width = Math.max(4, String(starts.length).length + 1) + "ch";
      const source = doc.createElement("div");
      source.className = "gfp-source";
      source.style.setProperty("--tdl-num-w", gutter.style.width);
      source.append(gutter, pre);
      body.appendChild(source);
      if (!runs.length || !win.ResizeObserver) return;

      const range = doc.createRange();
      function lineTop(index) {
        const position = starts[index];
        let lo = 0, hi = runs.length;
        while (lo + 1 < hi) {
          const mid = (lo + hi) >>> 1;
          if (runs[mid].offset <= position) lo = mid;
          else hi = mid;
        }
        const { node, offset } = runs[lo];
        range.setStart(node, position - offset);
        // A collapsed range at a newline can return the previous line or
        // an empty rectangle. Measure the first character, including a blank line.
        range.setEnd(node, position - offset + 1);
        return range.getBoundingClientRect().top;
      }
      let frame = 0;
      function paint() {
        frame = 0;
        if (!body.clientHeight) return;
        const bounds = body.getBoundingClientRect();
        const origin = lineTop(0);
        const zoom = pre.currentCSSZoom || 1;
        let lo = 0, hi = starts.length;
        while (lo + 1 < hi) {
          const mid = (lo + hi) >>> 1;
          if (lineTop(mid) < bounds.top) lo = mid;
          else hi = mid;
        }
        const rows = doc.createDocumentFragment();
        for (let i = lo; i < starts.length; ++i) {
          const top = lineTop(i);
          if (top > bounds.bottom) break;
          const number = doc.createElement("span");
          number.dataset.line = String(i + 1);
          number.style.top = (top - origin) / zoom + "px";
          rows.appendChild(number);
        }
        gutter.replaceChildren(rows);
      }
      function schedule() {
        if (!frame) frame = win.requestAnimationFrame(paint);
      }
      const resize = new win.ResizeObserver(schedule);
      resize.observe(body);
      resize.observe(pre);
      body.addEventListener("scroll", schedule);
      stopLineNumbers = () => {
        resize.disconnect();
        win.cancelAnimationFrame(frame);
        body.removeEventListener("scroll", schedule);
        stopLineNumbers = undefined;
      };
      schedule();
    }

    function renderViewer() {
      stopLineNumbers?.();
      leaveChanges();
      const tab = currentTab();
      if (!tab) return showTree();
      // The host can reassert this scope during reconnect. Keep the mounted
      // form so that reassertion doesn't discard what the person is typing.
      if (envTab === tab && envView?.editing() && !viewer.hidden) return;
      envView = undefined;
      envTab = undefined;
      // Where the caret was, so a repaint does not throw it away.
      //
      // This function rebuilds the viewer from scratch, textarea included, and a
      // save repaints — so saving mid-sentence moved the cursor to the start and
      // lost the selection and the scroll position. Captured for THIS tab only;
      // a repaint that swaps files should not move a caret into someone else's
      // text.
      const live = viewer.querySelector(".gfp-editor");
      const carry = live && editingTabKey === tab.key
        ? {
            start: live.selectionStart,
            end: live.selectionEnd,
            scrollTop: live.scrollTop,
            focused: doc.activeElement === live,
          }
        : null;
      editingTabKey = tab.editing ? tab.key : null;
      treeMode = false;
      paintRefresh();
      paintPageHeader();
      rootEl.classList.add("gfp-viewing");
      if (mount.viewingBodyClass) doc.body.classList.add(mount.viewingBodyClass);
      tree.hidden = true;
      viewer.hidden = false;
      viewer.textContent = "";
      const head = viewerHead();
      if (tab.diff) {
        const title = doc.createElement("span");
        title.className = "gfp-changes-diff-name";
        title.textContent = tab.diff.title;
        head.appendChild(title);
      } else {
        renderViewerActions(head, tab);
      }
      if (tab.kind !== "env" || access.openExternal) viewer.appendChild(head);
      if (typeof ui.fileNotice === "function") {
        const slot = doc.createElement("div");
        slot.className = "gfp-file-notice";
        viewer.appendChild(slot);
        refreshFileNotice();
      }
      if (tab.notice) {
        const notice = doc.createElement("div");
        notice.className = "gfp-notice desk-ft-notice files-browse-notice" + (tab.conflict ? " gfp-notice-warning files-browse-notice-warn" : "");
        notice.textContent = tab.notice;
        viewer.appendChild(notice);
      }
      if (tab.conflict) renderConflictActions(tab);
      const body = doc.createElement("div");
      body.className = "gfp-viewer-body desk-ft-viewer-body files-browse-viewer-body";
      if (elementIds.viewerBody) body.id = elementIds.viewerBody;
      if (tab.diff) {
        body.appendChild(tab.diff.rows.length ? diffRegion(tab.diff.rows) : changesEmpty("No line changes to show."));
      } else if (tab.loading) {
        body.setAttribute("aria-busy", "true");
        appendStatus(body, "Opening " + pathLabel(tab.relPath) + "…", false);
      } else if (tab.error) {
        // Inside the tab's own body, under its own tab. The message is the
        // content of this file as far as the panel is concerned.
        //
        // The action row above is dropped when it would be EMPTY. Copy path
        // is always in the ⋯ menu, so a failed open still keeps the bar (you
        // can copy the path of a file you could not preview). An older
        // client with nothing at all in the menu still drops it.
        if (!head.childNodes.length) head.remove();
        appendStatus(body, tab.error, true);
        body.appendChild(actionButton("Try again", "", () => void openFile(tab.relPath, true)));
        // The desktop can still hand it to the OS — offered here, not done for
        // you, so the same click means the same thing on every client.
        if (tab.canOpenExternally && access.openExternal) {
          const open = actionButton("Open in default app", "", () => {
            void access.openExternal(tab.scopeId, tab.relPath);
          });
          open.classList.add("gfp-open-external");
          const row = doc.createElement("div");
          row.className = "gfp-status-actions";
          row.appendChild(open);
          body.appendChild(row);
        }
      } else if (tab.kind === "env") {
        envTab = tab;
        envView = root.GrokEnvFile?.render(body, {
          ...ui.env, local: !ui.env?.remote, relPath: tab.relPath, listing: tab.env,
          confirm: confirmChoice,
          refresh: () => void reloadTab(tab),
          request: access.envEntry && (request => access.envEntry(tab.scopeId, request)),
          onListing: env => { tab.env = env; refreshChangesQuietly(); },
        });
      } else if (tab.editing) {
        body.appendChild(buildEditor(tab));
      } else if (tab.kind === "image" && tab.dataUrl) {
        const image = doc.createElement("img");
        image.src = tab.dataUrl;
        image.alt = tab.relPath;
        body.appendChild(image);
      } else if (tab.kind === "markdown" && tab.mode === "preview") {
        const markdown = doc.createElement("div");
        markdown.className = "gfp-markdown desk-ft-md files-browse-md";
        markdown.innerHTML = renderMarkdown(tab.draftText);
        // A relative link in a rendered README points at a file in this
        // workspace, not at a URL. Left alone the browser navigates away from
        // the app entirely — on a remote client, to the relay's 404. Open it
        // here instead; links that are genuinely external fall through to the
        // browser untouched (see resolveMarkdownLink).
        markdown.addEventListener("click", (event) => {
          const node = event.target;
          const anchor = node && node.closest ? node.closest("a[href]") : null;
          if (!anchor || !markdown.contains(anchor)) return;
          const target = resolveMarkdownLink(tab.relPath, anchor.getAttribute("href"));
          if (!target) return;
          event.preventDefault();
          void openFile(target);
        });
        body.appendChild(markdown);
      } else {
        const pre = doc.createElement("pre");
        paintCode(pre, tab.draftText, tab.relPath);
        numberSource(body, pre);
      }
      viewer.appendChild(body);
      // Put the caret back where the repaint found it.
      if (carry) {
        const next = viewer.querySelector(".gfp-editor");
        if (next) {
          try {
            next.setSelectionRange(carry.start, carry.end);
            next.scrollTop = carry.scrollTop;
          } catch (_) { /* a non-text control has no selection range */ }
          if (carry.focused) next.focus({ preventScroll: true });
        }
      }
    }

    function renderViewerActions(head, tab) {
      // Right-end group: Cancel / Save (text buttons) and ⋯ (bar-icon).
      // margin-left:auto on this node parks them at the toolbar's trailing edge.
      const end = doc.createElement("div");
      end.className = "gfp-viewer-end";
      if (EDITABLE_KINDS.has(tab.kind) && access.write && tab.stamp && tab.expectedAbsPath) {
        if (tab.kind === "markdown") {
          // Modes are a segmented control (`.gfp-seg`), not bar-icons. A
          // worded toggle made Markdown the odd one out beside the pencil
          // every other text file gets; an accent-underline on a bar-icon
          // pair read as two actions rather than one chosen mode.
          const seg = doc.createElement("div");
          seg.className = "gfp-seg";
          seg.setAttribute("role", "group");
          seg.setAttribute("aria-label", "View mode");
          const modeButton = (icon, label, mode) => {
            const button = doc.createElement("button");
            button.type = "button";
            button.className = "gfp-seg-btn gfp-mode files-browse-action";
            // "Edit source" IS Markdown's edit control, so it keeps the class
            // every other text file's pencil carries. One selector means
            // "the control that puts this file into edit mode", whatever the
            // file type — which is what callers and tests actually want.
            if (mode === "code") button.classList.add("gfp-edit");
            if (tab.mode === mode) button.classList.add("gfp-seg-on");
            button.innerHTML = icon;
            const word = doc.createElement("span");
            word.className = "gfp-mode-label";
            word.textContent = mode === "code" ? l10n("Code") : l10n("Preview");
            button.appendChild(word);
            button.title = label;
            button.setAttribute("aria-label", label);
            button.setAttribute("aria-pressed", String(tab.mode === mode));
            button.addEventListener("click", () => {
              tab.mode = mode;
              tab.editing = mode === "code";
              if (mode === "code") {
                tab.notice = "";
                tab.conflict = false;
              }
              renderViewer();
              const editor = viewer.querySelector(".gfp-editor");
              if (editor) editor.focus();
            });
            return button;
          };
          seg.appendChild(modeButton(ICON.preview, "Preview", "preview"));
          seg.appendChild(modeButton(ICON.code, "Edit source", "code"));
          head.appendChild(seg);
        } else if (!tab.editing) {
          const edit = actionButton("", "", () => {
            tab.editing = true;
            tab.notice = "";
            tab.conflict = false;
            renderViewer();
            const editor = viewer.querySelector(".gfp-editor");
            if (editor) editor.focus();
          });
          edit.classList.add("gfp-edit", "files-browse-action");
          edit.innerHTML = ICON.pencil;
          const word = doc.createElement("span");
          word.className = "gfp-mode-label";
          word.textContent = l10n("Edit");
          edit.appendChild(word);
          edit.title = "Edit file";
          edit.setAttribute("aria-label", "Edit file");
          head.appendChild(edit);
        }
        if (tab.editing) {
          const cancel = actionButton("Cancel", "", () => void cancelChanges(tab));
          cancel.classList.add("gfp-cancel", "files-browse-action");
          cancel.disabled = tab.saving;
          const save = actionButton(tab.saving ? "Saving…" : "Save", "primary", () => void saveTab(tab));
          save.classList.add("gfp-save", "files-browse-action", "files-browse-action-primary");
          save.disabled = tab.saving || !savable(tab);
          end.append(cancel, save);
        }
      }
      const more = actionButton("", "", () => openRowMenu(more, { relPath: tab.relPath, kind: "file", name: fileName(tab.relPath) }));
      more.classList.add("gfp-more");
      more.classList.add("desk-ft-open-ext");
      more.innerHTML = ICON.more;
      more.title = "More actions";
      more.setAttribute("aria-label", "More actions");
      more.setAttribute("aria-haspopup", "menu");
      more.setAttribute("aria-expanded", "false");
      end.appendChild(more);
      if (end.childNodes.length) head.appendChild(end);
    }

    function patchDirtyUi(tab) {
      refreshFileNotice();
      const save = viewer.querySelector(".gfp-save");
      if (save) save.disabled = tab.saving || !savable(tab);
      const item = tabsEl.querySelector('[data-rel="' + cssEscape(tab.relPath) + '"] .gfp-tab-dirty');
      if (item) item.textContent = tab.dirty ? "•" : "";
      paintPageHeader();
      applyStripPlan();
    }

    async function cancelChanges(tab) {
      if (tab.dirty) {
        const answer = await confirmChoice({
          title: "Cancel changes?",
          body: "This discards your unsaved edits and restores the last loaded version.",
          actions: [{ id: "discard", label: "Discard", danger: true }],
        });
        if (answer !== "discard") return false;
      }
      if (tab.operation) tab.operation.cancel();
      tab.saveSeq += 1;
      if (tab.missing) {
        tab.dirty = false;
        return closeTab(tab.relPath);
      }
      tab.draftText = tab.baselineText;
      tab.dirty = false;
      tab.editing = false;
      tab.conflict = false;
      tab.notice = "";
      renderTabs();
      renderViewer();
      return true;
    }

    /**
     * Whether `tab` is the one actually painted right now.
     *
     * Async work must not repaint the viewer for a tab nobody is looking at:
     * `renderViewer()` rebuilds the live textarea, and takes the caret, the
     * selection and any in-progress IME composition with it. Save A, switch to
     * B, start typing, and A's answer landing would disturb what you are typing
     * in B. `reloadTab` learned this the hard way; keeping the rule in one
     * place is what stops the next awaiting path from having to.
     */
    function isOnScreen(tab) {
      const state = scopes.get(tab.scopeId);
      return !!state
        && !treeMode && !changesMode
        && currentState === state
        && state.activeRelPath === tab.relPath
        && state.tabs.get(tab.relPath) === tab;
    }

    /** Repaint only what `tab` actually owns on screen. */
    function repaintFor(tab) {
      if (scopes.get(tab.scopeId) === currentState) renderTabs();
      if (isOnScreen(tab)) renderViewer();
    }

    function refreshFileNotice() {
      const slot = viewer.querySelector(".gfp-file-notice");
      const tab = currentTab();
      if (!slot || !tab || typeof ui.fileNotice !== "function") return;
      slot.textContent = "";
      const content = ui.fileNotice(tab);
      if (content) slot.appendChild(content);
    }

    async function saveTab(tab) {
      if (scopes.get(tab.scopeId)?.tabs.get(tab.relPath) !== tab
          || !access.write || !savable(tab) || tab.saving || !tab.stamp || !tab.expectedAbsPath) return false;
      const sentText = tab.draftText;
      if (tab.operation) tab.operation.cancel();
      const operation = beginOperation("Saving " + pathLabel(tab.relPath), "Saved " + pathLabel(tab.relPath) + ".", "Couldn't save " + pathLabel(tab.relPath) + ".");
      tab.operation = operation;
      const seq = ++tab.saveSeq;
      tab.saving = true;
      tab.sentText = sentText;
      tab.notice = "";
      repaintFor(tab);
      const result = await access.write(tab.scopeId, {
        relPath: tab.relPath,
        text: sentText,
        stamp: tab.stamp,
        expectedAbsPath: tab.expectedAbsPath,
      });
      if (destroyed || tab.saveSeq !== seq) return false;
      finishOperation(operation, result, () => {
        if (open && currentScope && currentScope.id === tab.scopeId && tab.saveSeq === seq && tab.editing) void saveTab(tab);
      });
      if (result && result.ok) {
        applySaveSuccess(tab, sentText, result);
        // Editor writes bypass agentEnd and git operations. Keep the current
        // project's badge and next Changes list in step with this save too.
        if (currentScope && currentScope.id === tab.scopeId) refreshChangesQuietly();
        repaintFor(tab);
        return true;
      }
      tab.saving = false;
      tab.sentText = null;
      applyDraft(tab, tab.draftText);
      if (result && result.reason === "changed") {
        tab.conflict = true;
        tab.notice = "File changed on disk. Reload the host's version, or keep your edits and overwrite.";
      } else if (result && result.reason === "workspace changed") {
        tab.conflict = false;
        tab.notice = "This file is no longer the one you opened. Re-open it from the tree.";
      } else {
        tab.conflict = false;
        tab.notice = result && result.reason || "Save refused.";
      }
      repaintFor(tab);
      return false;
    }

    function renderConflictActions(tab) {
      const actions = doc.createElement("div");
      actions.className = "gfp-conflict-actions files-browse-conflict-actions";
      const reload = actionButton("Reload", "", () => void reloadTab(tab));
      const overwrite = actionButton("Overwrite", "danger", () => void overwriteTab(tab));
      // Reload and Overwrite resolve the SAME conflict in opposite directions,
      // so running both is not a faster way to decide — it is a way to end up
      // with a panel that misreports the file. Click Reload, then Overwrite
      // while the first read is still out, and the write lands while the reload
      // replaces the tab: the panel then shows the host's version, clean, over a
      // file that actually holds the draft, and closing it warns about nothing.
      // Whichever is chosen first owns the conflict until it finishes.
      reload.disabled = overwrite.disabled = !!(tab.reloading || tab.saving);
      actions.append(reload, overwrite);
      viewer.appendChild(actions);
    }

    async function reloadTab(tab, intent = true) {
      const state = scopes.get(tab.scopeId);
      if (!state || state.tabs.get(tab.relPath) !== tab || tab.reloading) return false;
      // Reload replaces the whole tab with the host's version, so anything typed
      // while the read is in flight would vanish without a word — and on a phone
      // that flight is long enough to type into. The editor is held read-only
      // for the duration instead: Reload means "take the file's version", and
      // the honest way to say that is to stop accepting edits, not to accept
      // them and then drop them.
      tab.reloading = true;
      const operation = intent ? beginOperation("Opening " + pathLabel(tab.relPath), "Opened " + pathLabel(tab.relPath) + ".", "Couldn't open " + pathLabel(tab.relPath) + ".") : tab.operation;
      tab.operation = operation;
      if (operation) operation.resume();
      tab.notice = "Reloading…";
      repaintFor(tab);
      const result = await callAccess("read", tab.scopeId, tab.relPath, tab);
      tab.reloading = false;
      if (destroyed || state.tabs.get(tab.relPath) !== tab) return false;
      finishOperation(operation, result, () => { if (open && !tab.dirty) void reloadTab(tab); });
      if (!result || !result.ok) {
        tab.conflict = false;
        tab.notice = result && result.reason || "Could not reload the current file version.";
        repaintFor(tab);
        return false;
      }
      const fresh = makeTab(tab.scopeId, result);
      state.tabs.set(tab.relPath, fresh);
      repaintFor(fresh);
      return true;
    }

    async function overwriteTab(tab) {
      if (!access.write || tab.saving) return false;
      const state = scopes.get(tab.scopeId);
      if (!state || state.tabs.get(tab.relPath) !== tab) return false;
      tab.saving = true;
      tab.conflict = false;
      tab.notice = "Refreshing version…";
      renderViewer();
      const fresh = await access.read(tab.scopeId, tab.relPath);
      if (destroyed || state.tabs.get(tab.relPath) !== tab) return false;
      if (!fresh || !fresh.ok || !fresh.stamp || !fresh.absPath) {
        tab.saving = false;
        tab.notice = fresh && fresh.reason || "Could not reload the current file version.";
        return renderViewer();
      }
      // Overwrite means “replace the newer bytes of the file I opened.” It may
      // refresh a stamp; it never adopts a different file identity.
      if (fresh.absPath !== tab.expectedAbsPath) {
        tab.saving = false;
        tab.notice = "This file is no longer the one you opened. Re-open it from the tree.";
        return renderViewer();
      }
      tab.stamp = fresh.stamp;
      tab.missing = !!fresh.missing;
      tab.saving = false;
      // Dirty against what is ON DISK NOW, not against the version this tab was
      // opened at. Overwrite exists precisely because the file moved underneath
      // us, so the opened baseline is the one value that is certainly stale.
      // Comparing against it meant that typing your way back to the opened text
      // during the refresh made the tab read "clean", `saveTab` then refused to
      // run, and the panel showed the older content as saved while the disk kept
      // the newer bytes — and closing it would not have warned.
      if (typeof fresh.text === "string") tab.baselineText = fresh.text;
      tab.dirty = tab.draftText !== tab.baselineText;
      if (!savable(tab)) {
        // The refresh proved the file already holds exactly this text, so there
        // is nothing to overwrite. `saveTab` refuses a clean tab and returns
        // silently, which left "Refreshing version…" on screen forever — an
        // operation that never finished, for the one case where it was already
        // done.
        tab.notice = "Already matches the file on disk.";
        tab.editing = false;
        repaintFor(tab);
        return true;
      }
      return saveTab(tab);
    }

    function actionButton(label, tone, listener) {
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "gfp-action" + (tone ? " gfp-action-" + tone : "");
      if (!label) button.classList.add("gfp-icon-only");
      button.textContent = label;
      button.addEventListener("click", listener);
      return button;
    }

    function positionMenu(anchor, pointerEvent) {
      if (menu.classList.contains("gfp-touch-menu")) {
        const box = (anchor.closest(".gfp-row") || anchor).getBoundingClientRect();
        const gap = parseFloat(win.getComputedStyle(menu).getPropertyValue("--menu-card-gap")) || 8;
        const viewport = win.visualViewport;
        const topEdge = viewport?.offsetTop || 0;
        const leftEdge = viewport?.offsetLeft || 0;
        const bottom = topEdge + (viewport?.height || win.innerHeight);
        const width = viewport?.width || win.innerWidth;
        const below = bottom - box.bottom - gap - 8;
        const above = box.top - gap - 8 - topEdge;
        menu.style.maxWidth = "min(var(--menu-card-max, 300px), " + Math.max(0, width - 16) + "px)";
        menu.style.maxHeight = Math.max(0, Math.max(above, below)) + "px";
        const height = menu.getBoundingClientRect().height;
        const flip = height > below && above > below;
        menu.style.maxHeight = Math.max(0, flip ? above : below) + "px";
        const size = menu.getBoundingClientRect();
        menu.style.top = Math.max(topEdge + 8, flip ? box.top - gap - size.height : box.bottom + gap) + "px";
        menu.style.left = Math.max(leftEdge + 8, Math.min(box.right - size.width, leftEdge + width - size.width - 8)) + "px";
        menu.style.right = "auto";
        return;
      }
      // Zoom-corrected and clamped to the viewport.
      //
      // The chat scales with `--chat-zoom`, and body zoom scales VISUAL rects
      // while `position: fixed` top/left are LAYOUT pixels — so a menu placed at
      // a raw `clientX/clientY` lands further off the further you are from the
      // origin, which is what "appears randomly" looks like. `unzoomClientPx`
      // converts between the two and is a no-op at zoom 1.
      //
      // This is the same maths the released desktop panel used and `openRailMenu`
      // in chat.js still uses; the extraction dropped it, along with the flip-up
      // and the bottom clamp, so the menu could also run off the screen.
      const helpers = (win.GrokWebviewHelpers || root.GrokWebviewHelpers || {});
      const zoomOf = typeof helpers.chatZoomFactor === "function" ? helpers.chatZoomFactor : () => 1;
      const unzoom = typeof helpers.unzoomClientPx === "function" ? helpers.unzoomClientPx : (px) => px;
      const z = zoomOf();
      const vh = unzoom(win.innerHeight, z);
      const vw = unzoom(win.innerWidth, z);
      const gap = 4;
      menu.style.maxHeight = Math.max(0, vh - 16) + "px";
      menu.style.maxWidth = Math.max(0, vw - 16) + "px";
      const size = menu.getBoundingClientRect();
      const menuH = unzoom(size.height, z);
      const menuW = unzoom(size.width, z);
      let top;
      let left;
      if (pointerEvent) {
        top = unzoom(pointerEvent.clientY, z);
        left = unzoom(pointerEvent.clientX, z);
        if (top + menuH > vh - 8) top = Math.max(8, vh - menuH - 8);
        if (left + menuW > vw - 8) left = Math.max(8, vw - menuW - 8);
      } else {
        const box = anchor.getBoundingClientRect();
        top = unzoom(box.bottom, z) + gap;
        const below = vh - 8 - top;
        const above = unzoom(box.top, z) - gap - 8;
        // A long open-files list scrolls in the space on its chosen side.
        // The small menus retain their normal downwards/flip-up placement.
        if (menuH > below) {
          if (above > below) {
            menu.style.maxHeight = Math.max(0, above) + "px";
            top = Math.max(8, unzoom(box.top, z) - gap - Math.min(menuH, above));
          } else menu.style.maxHeight = Math.max(0, below) + "px";
        }
        left = unzoom(box.right, z) - menuW;
        left = Math.max(8, Math.min(left, vw - menuW - 8));
      }
      menu.style.top = Math.round(top) + "px";
      menu.style.left = Math.round(left) + "px";
      menu.style.right = "auto";
    }

    function setMenuAnchorExpanded(anchor, open) {
      if (!anchor || typeof anchor.setAttribute !== "function") return;
      if (String(anchor.tagName || "").toLowerCase() !== "button") return;
      anchor.setAttribute("aria-expanded", open ? "true" : "false");
    }

    function setRowMenuOpen(anchor, open) {
      setMenuAnchorExpanded(anchor, open);
      if (!anchor || typeof anchor.closest !== "function") return;
      const row = anchor.closest(".gfp-row");
      // A context-menu on the row itself uses the row as the anchor — do not
      // pin the ⋯. The ⋯ button is a descendant, so closest is the row and
      // not the row-as-anchor.
      if (!row || row === anchor) return;
      row.classList.toggle("gfp-menu-open", !!open);
    }

    /** True when this click should toggle the open menu rather than dismiss
     *  it from outside. Only a BUTTON (or the chip) counts — a tree row used
     *  as a context-menu origin is too large to treat as the opener. */
    function isOpenMenuAnchor(target) {
      if (!menu || !menuAnchor || !target) return false;
      if (menuAnchor === target) return true;
      if (!menuAnchor.contains || !menuAnchor.contains(target)) return false;
      const tag = String(menuAnchor.tagName || "").toLowerCase();
      return tag === "button";
    }

    /** Shared by every gfp-menu opener: a second click on the same anchor
     *  closes and does not reopen. Returns false when the caller should stop. */
    function beginMenu(anchor) {
      if (menu && menuAnchor === anchor) {
        closeMenu();
        return false;
      }
      closeMenu();
      return true;
    }

    function mountMenu(anchor, pointerEvent) {
      menuAnchor = anchor;
      setRowMenuOpen(anchor, true);
      if (touchPointer()) {
        menu.classList.add("gfp-touch-menu");
        menuScrim = doc.createElement("div");
        menuScrim.className = "gfp-menu-scrim";
        doc.body.appendChild(menuScrim);
      }
      doc.body.appendChild(menu);
      positionMenu(anchor, pointerEvent);
      if (menuScrim) notifyOverlays();
    }

    function openRowMenu(anchor, entry, pointerEvent) {
      if (!beginMenu(anchor)) return;
      menu = doc.createElement("div");
      menu.className = "gfp-menu desk-ft-overflow-menu desk-ft-open";
      menu.setAttribute("role", "menu");
      // Folders only: it is the folder's own listing being re-read, and a file
      // row has none. The header control covers the whole tree.
      if (entry.kind === "dir") {
        menu.appendChild(menuItem("Refresh this folder", ICON.refresh, () => refreshFolder(entry.relPath)));
      }
      if (entry.kind !== "dir" && access.openExternal) {
        menu.appendChild(menuItem("Open in default app", ICON.external, () => access.openExternal(currentScope.id, entry.relPath)));
      }
      if (access.reveal) {
        menu.appendChild(menuItem(ui.revealLabel || "Reveal in file manager", ICON.folderOpen, () => access.reveal(currentScope.id, entry.relPath)));
      }
      const rel = relativeCopyPath(entry && entry.relPath);
      if (rel) {
        menu.appendChild(menuItem("Copy relative path", ICON.folder, opener => copyEntryPath(opener, rel)));
      }
      const cwd = scopeCwd(currentScope);
      if (cwd) {
        menu.appendChild(menuItem("Copy path", ICON.copy, opener => copyEntryPath(opener, joinHostPath(cwd, entry && entry.relPath))));
      }
      if (!menu.childNodes.length) return closeMenu();
      mountMenu(anchor, pointerEvent);
    }

    function writeClipboard(text) {
      const clip = win.navigator && win.navigator.clipboard;
      if (!clip || typeof clip.writeText !== "function") return Promise.resolve(false);
      return Promise.resolve(clip.writeText(String(text == null ? "" : text)))
        .then(() => true)
        .catch(() => false);
    }

    function flashCopied(anchor) {
      if (!anchor) return;
      const isButton = anchor.classList
        && (anchor.classList.contains("gfp-icon-button") || anchor.classList.contains("gfp-more"));
      const btn = isButton
        ? anchor
        : (anchor.querySelector && anchor.querySelector(".gfp-icon-button, .gfp-more"));
      if (!btn) return;
      const prev = btn.innerHTML;
      btn.innerHTML = ICON.check;
      btn.classList.add("copied");
      btn.dataset.gfpCopied = "1";
      if (copyFlashTimer) win.clearTimeout(copyFlashTimer);
      copyFlashTimer = win.setTimeout(() => {
        copyFlashTimer = null;
        if (btn.dataset.gfpCopied) {
          delete btn.dataset.gfpCopied;
          btn.innerHTML = prev;
        }
        btn.classList.remove("copied");
      }, 1500);
    }

    async function copyEntryPath(anchor, text) {
      const ok = await writeClipboard(text);
      if (ok) flashCopied(anchor);
    }

    function openOverflowMenu(anchor, all = false) {
      if (!currentState) return;
      const paths = all
        ? [currentState.activeRelPath, ...currentState.order.filter(path => path !== currentState.activeRelPath)].filter(path => currentState.tabs.has(path))
        : overflowRelPaths;
      if (!paths.length) return;
      if (!beginMenu(anchor)) return;
      menu = doc.createElement("div");
      menu.className = "gfp-menu gfp-overflow-menu desk-ft-overflow-menu desk-ft-open";
      menu.setAttribute("role", "menu");
      for (const relPath of paths) {
        const tab = currentState.tabs.get(relPath);
        if (!tab) continue;
        menu.appendChild(overflowMenuItem(relPath, tab, all && relPath === currentState.activeRelPath));
      }
      if (!menu.childNodes.length) return closeMenu();
      mountMenu(anchor);
    }

    function overflowMenuItem(relPath, tab, selected) {
      // A row rather than a bare button, because the X is its own control and
      // interactive content cannot nest inside a <button>. This menu IS the
      // tab strip on a phone (State C lists every file but the active one
      // here), so a close that exists only on tabs is a close a phone cannot
      // reach.
      const row = doc.createElement("div");
      row.className = "gfp-overflow-row";
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "gfp-menu-item gfp-overflow-item desk-ft-overflow-item";
      button.setAttribute("role", "menuitem");
      const icon = doc.createElement("span");
      icon.className = "gfp-tab-icon";
      renderFileIcon(icon, fileName(relPath), tab.kind === "dir" ? "dir" : "file");
      const name = doc.createElement("span");
      name.className = "gfp-overflow-name";
      name.textContent = tab.diff?.title || fileName(relPath);
      button.append(icon, name);
      if (selected) {
        button.setAttribute("aria-current", "true");
        const check = doc.createElement("span");
        check.className = "gfp-menu-check";
        check.innerHTML = ICON.check;
        button.appendChild(check);
      }
      if (tab.dirty) {
        const dirty = doc.createElement("span");
        dirty.className = "gfp-overflow-dirty";
        dirty.textContent = "•";
        button.appendChild(dirty);
      }
      button.addEventListener("click", () => {
        closeMenu();
        activateTab(relPath);
      });

      const close = doc.createElement("button");
      close.type = "button";
      close.className = "gfp-tab-close gfp-overflow-close";
      close.innerHTML = ICON.close;
      close.title = "Close";
      close.setAttribute("aria-label", "Close " + fileName(relPath));
      close.addEventListener("click", (event) => {
        event.stopPropagation();
        // Await, then dismiss: a dirty file asks before it closes, and the
        // menu lists tabs, so it is stale the moment one goes. Cancelling
        // leaves the menu as it was.
        void closeTab(relPath).then((closed) => {
          if (closed) closeMenu();
        });
      });
      row.append(button, close);
      return row;
    }

    function menuItem(label, icon, listener) {
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "gfp-menu-item desk-ft-overflow-item";
      button.innerHTML = icon;
      const text = doc.createElement("span");
      text.textContent = label;
      button.appendChild(text);
      button.setAttribute("role", "menuitem");
      button.addEventListener("click", async () => {
        const opener = menuAnchor;
        closeMenu();
        await listener(opener);
      });
      return button;
    }

    function closeMenu() {
      setRowMenuOpen(menuAnchor, false);
      if (menu) menu.remove();
      const counted = !!menuScrim;
      if (menuScrim) menuScrim.remove();
      menuScrim = null;
      menu = null;
      menuAnchor = null;
      const chip = tabsEl.querySelector(".gfp-overflow-chip");
      if (chip) chip.setAttribute("aria-expanded", "false");
      if (counted) notifyOverlays();
    }

    function statusLine(message, error) {
      const status = doc.createElement("div");
      status.className = "gfp-status desk-ft-empty" + (error ? " gfp-error desk-ft-error" : "");
      status.textContent = message;
      return status;
    }

    /** Replaces whatever the host was showing. Use `statusLine` directly for a
     *  note that belongs BESIDE the content rather than instead of it. */
    function appendStatus(host, message, error) {
      host.textContent = "";
      host.appendChild(statusLine(message, error));
    }

    function confirmClose(anotherPanelIsDirty) {
      if (anotherPanelIsDirty !== true && !anyDirty(scopes)) return Promise.resolve(true);
      return confirmChoice({
        title: "Discard changes?",
        body: "Your edits have not been saved.",
        actions: [{ id: "discard", label: "Discard", danger: true }],
      }).then((answer) => answer === "discard");
    }

    function clearMemory() {
      closeMenu();
      closeBranchSheet();
      abortPending();
      scopes.clear();
      currentState = currentScope ? scopeState(currentScope) : null;
      renderedTreeState = null;
      treeMode = true;
      changesMode = false;
      renderTabs();
      showTree();
      if (open && currentState) void loadRootTree();
    }

    // A desktop chat can move to the window renderer when the first chat
    // closes. Copy editor state, leaving requests and directory caches behind.
    function snapshotTabs() {
      return [...scopes.values()].map(state => ({
        scope: state.scope,
        tabs: state.order.map(key => state.tabs.get(key)).filter(tab => tab && tab.kind !== "pending"),
        activeRelPath: state.activeRelPath,
        filter: state.filter,
        message: state.changes.message,
        branchDraft: state.changes.branchDraft,
      }));
    }

    function restoreTabs(records) {
      closeMenu();
      cancelOperations();
      abortPending();
      leaveChanges();
      scopes.clear();
      currentScope = currentState = renderedTreeState = null;
      treeMode = true;
      viewer.textContent = "";
      for (const record of Array.isArray(records) ? records : []) {
        if (typeof record?.scope?.id !== "string" || !Array.isArray(record.tabs)) continue;
        const state = scopeState(record.scope);
        for (const tab of record.tabs) {
          if (typeof tab?.relPath !== "string" || tab.scopeId !== state.scope.id) continue;
          state.tabs.set(tab.relPath, { ...tab, saving: false, sentText: null, readSeq: 0, saveSeq: 0 });
        }
        state.order = [...state.tabs.keys()];
        state.activeRelPath = state.tabs.has(record.activeRelPath) ? record.activeRelPath : null;
        state.filter = typeof record.filter === "string" ? record.filter : "";
        if (typeof record.message === "string") state.changes.message = record.message;
        if (typeof record.branchDraft === "string") state.changes.branchDraft = record.branchDraft;
      }
    }

    function destroy() {
      stopLineNumbers?.();
      destroyed = true;
      if (mount.desktopResize) doc.body.classList.remove("desk-ft-resizing");
      cancelOperations();
      syncChangesPolling();
      doc.body.classList.add("changes-unavailable");
      abortPending();
      closeMenu();
      closeBranchSheet();
      if (copyFlashTimer) {
        win.clearTimeout(copyFlashTimer);
        copyFlashTimer = null;
      }
      setMaximized(false);
      if (stripObserver) {
        try { stripObserver.disconnect(); } catch (_) { /* noop */ }
        stripObserver = null;
      }
      if (typeof unsubscribeScope === "function") unsubscribeScope();
      win.removeEventListener("beforeunload", beforeUnload);
      win.removeEventListener("resize", applyPresentation);
      win.removeEventListener("keydown", onChromeKey);
      // The `true` must match the registration, or this removes nothing and the
      // listener outlives the panel.
      doc.removeEventListener("click", closeMenuFromOutside, true);
      doc.removeEventListener("visibilitychange", changesVisibilityChanged);
      toggle.remove();
      resizer.remove();
      rootEl.remove();
    }

    function closeMenuFromOutside(event) {
      if (!menu) return;
      if (menu.contains(event.target)) return;
      // The dirty-file confirmation sits above the open-files card. Its
      // Cancel and Discard buttons own their clicks; the card survives Cancel.
      if (event.target.closest?.(".confirm-overlay")) return;
      // The open menu's own button must not be an "outside" click — the
      // opener's handler is about to run and is what toggles. Closing here
      // first made every second click close-and-reopen.
      if (isOpenMenuAnchor(event.target)) return;
      if (menuScrim) {
        event.preventDefault();
        event.stopPropagation();
      }
      closeMenu();
    }
    // CAPTURE phase. On the bubble phase this ran AFTER the button that opened
    // the menu, saw a click outside the (brand new) menu, and closed it again
    // — so the viewer's "More actions" button did nothing at all on the
    // desktop, silently. The tree's own more-button had been papered over with
    // `stopPropagation`, which fixes one button and leaves the trap set for
    // the next one. On capture, this runs BEFORE any opener: `menu` is still
    // null on the opening click (so it cannot close what has not opened), and
    // on a second click of the same button it skips so `beginMenu` can toggle.
    doc.addEventListener("click", closeMenuFromOutside, true);
    doc.addEventListener("visibilitychange", changesVisibilityChanged);
    win.addEventListener("resize", applyPresentation);
    function onChromeKey(event) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (branchSheet) {
        closeBranchSheet();
        renderChanges();
        event.preventDefault();
        return;
      }
      if (menu) {
        const anchor = menuAnchor;
        closeMenu();
        if (anchor?.isConnected) anchor.focus({ preventScroll: true });
        event.preventDefault();
        return;
      }
      if (!canMaximize || !maximized || !open) return;
      if (doc.getElementById("preview-overlay")) return;
      setMaximized(false);
      event.preventDefault();
    }
    win.addEventListener("keydown", onChromeKey);
    let stripObserver = typeof win.ResizeObserver === "function"
      ? new win.ResizeObserver(() => applyStripShrink())
      : null;
    if (stripObserver) stripObserver.observe(rootEl);
    rootEl.addEventListener("keydown", (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        const tab = currentTab();
        if (open && tab && tab.editing && isOnScreen(tab)) {
          event.preventDefault();
          void saveTab(tab);
        }
      }
    });

    function beforeUnload(event) {
      if (!anyDirty(scopes)) return;
      event.preventDefault();
      event.returnValue = "";
    }
    win.addEventListener("beforeunload", beforeUnload);

    paintTitle();
    paintMaximize();
    paintRefresh();
    // A desktop tile may already be narrow at mount. Keep the drag preference.
    setPanelWidth(options.preferences && options.preferences.getWidth
      ? options.preferences.getWidth() : DEFAULT_WIDTH, !mount.dockLayout);
    if (typeof access.onScopeChanged === "function") {
      unsubscribeScope = access.onScopeChanged((scope) => void setScope(scope));
    }
    if (access.currentScope) Promise.resolve(access.currentScope()).then((scope) => setScope(scope));

    if (options.initialOpen) setOpen(true);
    else {
      applyPresentation();
      if (typeof options.onOpenChanged === "function") options.onOpenChanged(false);
    }

    const panel = {
      element: rootEl,
      resizer,
      toggleElement: toggle,
      setOpen,
      isOpen: () => open,
      isOverlay: () => rootEl.classList.contains("gfp-overlay"),
      openChildLayer: () => {
        if (branchSheet) return {
          element: branchSheet,
          setOpen: () => { closeBranchSheet(); renderChanges(); },
        };
        if (menuScrim) return { element: menu, setOpen: closeMenu };
        return null;
      },
      setScope,
      /** Redraw the title. The host calls this when the project's mark or tint
       *  changed underneath us — the scope did not, so setScope would be a
       *  full reload for a one-glyph change. */
      repaintTitle() {
        if (destroyed) return;
        paintTitle();
        applyStripShrink();
      },
      /**
       * A connection ended and a new one is up. The caller is the only thing
       * that can know that, which is the whole reason this is a call and not
       * an inference drawn in here.
       */
      refreshDisplayed,
      refreshFileNotice,
      setWidth: setPanelWidth,
      refreshPresentation: applyPresentation,
      setMaximized,
      isMaximized: () => maximized,
      openPath: openFile,
      openDiff,
      hasDirty: () => anyDirty(scopes),
      /**
       * Re-read git status. The host calls this when a turn ends, because that
       * is exactly when the count on the button stopped being true.
       */
      refreshChanges: refreshChangesQuietly,
      /** Repaint the button — the Coding/Knowledge toggle changes its answer. */
      refreshChangesAvailability: paintChangesButton,
      /**
       * Is the Changes view offered at all right now? Anything outside the
       * panel that wants to link INTO it has to ask, rather than assume: a
       * knowledge-work session, a folder that is not a repository and a host
       * too old to answer git at all each make the link a dead control, and
       * they are all ordinary situations rather than edge cases.
       */
      canShowChanges: () => changesAvailable(),
      /** Open the panel, on the Changes list. The link from the turn card. */
      showChanges: () => {
        if (!changesAvailable()) return false;
        setOpen(true);
        showChanges();
        return true;
      },
      confirmClose,
      snapshotTabs,
      restoreTabs,
      clearMemory,
      destroy,
      envEncryptionChanged: () => envView?.encryptionChanged(),
      _scopes: scopes,
      _applyStripShrink: applyStripPlan,
      _forceStripPlan: (plan) => {
        forcedStripPlan = plan || null;
        applyStripPlan();
      },
      _lastStripPlan: () => lastStripPlan,
    };
    livePanels.add(panel);
    return panel;
  }

  function iconIdFromTable(name, table, fallback) {
    const lower = String(name || "").toLowerCase();
    const dot = lower.lastIndexOf(".");
    const ext = dot >= 0 ? lower.slice(dot + 1) : lower;
    return table && (table[lower] || table[ext]) || fallback || "default";
  }

  function joinUrl(base, leaf) {
    return String(base || "").replace(/\/?$/, "/") + leaf;
  }

  function cssEscape(value) {
    if (root.CSS && typeof root.CSS.escape === "function") return root.CSS.escape(value);
    return String(value).replace(/["\\]/g, "\\$&");
  }

  function escapeHtml(value) {
    return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  /**
   * Resolve a link written inside a Markdown file to a workspace-relative path,
   * or null when it is not ours to open.
   *
   * A rendered `[auth](_shared/auth.ts)` is a plain `<a href>`, so the browser
   * resolves it against the PAGE — which on a remote client is the relay, and
   * the user lands on `https://<relay>/_shared/auth.ts` instead of the file.
   * That is not a remote-only bug (a webview would resolve it against its own
   * origin too), it is just most visible there.
   *
   * Returns null for anything that is not a workspace file — a scheme
   * (`https:`, `mailto:`), a protocol-relative `//host`, a bare `#fragment` —
   * so the browser keeps handling those normally. A `..` that would climb above
   * the workspace root also returns null rather than a path outside it: the
   * host re-checks containment anyway, but a link should not be the thing that
   * asks.
   */
  function resolveMarkdownLink(fromRelPath, href) {
    if (typeof href !== "string") return null;
    const raw = href.trim();
    if (!raw || raw.startsWith("#") || raw.startsWith("//") || /^[a-z][a-z0-9+.-]*:/i.test(raw)) {
      return null;
    }
    const clean = raw.split(/[?#]/)[0];
    if (!clean) return null;
    let decoded = clean;
    try {
      decoded = decodeURIComponent(clean);
    } catch (_) {
      /* a malformed escape is still a path we can try verbatim */
    }
    // A leading slash means workspace root, not filesystem root.
    const rooted = decoded.charAt(0) === "/" || decoded.charAt(0) === "\\";
    const base = rooted ? [] : String(fromRelPath || "").split(/[\\/]/).slice(0, -1);
    const out = [];
    for (const part of base.concat(decoded.split(/[\\/]/))) {
      if (!part || part === ".") continue;
      if (part === "..") {
        if (!out.length) return null;
        out.pop();
        continue;
      }
      out.push(part);
    }
    return out.length ? out.join("/") : null;
  }

  const api = {
    createFilePanel,
    openOverlayPanels,
    onOverlaysChanged,
    resolveMarkdownLink,
    fileName,
    relativeCopyPath,
    scopeCwd,
    joinHostPath,
    scopeKey,
    defaultFileIconId,
    stripShrinkState,
    planStrip,
    STRIP_COMPACT_MAX,
    STRIP_EXTREME_MAX,
    STRIP_CHIP_WIDTH,
    makeTab,
    applyDraft,
    applySaveSuccess,
    anyDirty,
    panelIcon,
    changeWord,
    changesHeadline,
    changesBranchLine,
    changesBranchAction,
    changesPrimaryAction,
    changesCommitOnlyAction,
    changeCountLabel,
    changeTotalLabel,
    parseUnifiedDiff,
    patchRowsToDiffHunks,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.GrokFilePanel = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
