import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { bootWebview, click, dispatch, type Harness, type Posted } from "./webview-harness";

const alpha = { cwd: "/work/alpha", label: "Alpha", available: true };
const beta = { cwd: "/work/beta", label: "Beta", available: true, icon: "cloud", color: "blue" };
const offline = { cwd: "/work/offline", label: "Offline", available: false };
const capabilities = { cloneProject: true, createProject: true, addProjectFolder: true };
const controlTypes = ["selectRepo", "newSession", "createProject", "cloneProject", "addProjectFolder"];

function boot(opts: {
  surface?: "desktop" | "phone" | "browser" | "vscode";
  split?: boolean;
  coarse?: boolean;
  entries?: typeof alpha[];
  selected?: string;
  active?: string;
  caps?: Record<string, boolean>;
  secrets?: boolean;
  reload?: Harness;
} = {}) {
  const { surface = "phone", entries = [alpha, beta, offline], selected = beta.cwd, active = selected, caps = capabilities } = opts;
  const remote = surface === "phone" || surface === "browser";
  const bridgeIntents: string[] = [];
  const h: Harness = bootWebview({
    remote,
    vscode: surface === "vscode",
    beforeScripts(window) {
      if (opts.reload) {
        const previous = opts.reload.window.sessionStorage;
        const tokenKey = "grok.remote.tabToken:default";
        const token = previous.getItem(tokenKey)!;
        const key = "grok.remote.composerDrafts:" + token + ":default";
        window.sessionStorage.setItem(tokenKey, token);
        window.sessionStorage.setItem(key, previous.getItem(key) || "{}");
      }
      if (opts.secrets) {
        for (const script of ["chat-secret-formats.js", "chat-secrets.js"]) {
          window.eval(readFileSync(new URL("../media/" + script, import.meta.url), "utf8"));
        }
      }
      Object.defineProperty(window, "innerWidth", { value: surface === "phone" ? 390 : 1280 });
      if (surface === "phone" || opts.coarse) Object.defineProperty(window, "matchMedia", {
        value: (query: string) => ({ matches: /hover: none|pointer: coarse/.test(query) && (surface === "phone" || !query.includes("max-width")) }),
      });
      if (opts.split) window.document.documentElement.setAttribute("data-browser-pane", "");
      if (surface === "vscode") return;
      if (surface === "desktop") {
        (window as any).grokDesktopShell = true;
        window.document.body.classList.add("desk");
      }
      window.document.body.insertAdjacentHTML("afterbegin", '<aside id="projects-rail"><button id="rail-toggle"></button><input id="rail-search"><div id="rail-scroll"></div></aside>');
      if (surface === "phone") {
        window.document.body.classList.add("rail-open");
        window.document.getElementById("rail-toggle")!.onclick = () => window.document.body.classList.remove("rail-open");
      }
    },
    postMessage(message: Posted) {
      if (remote && message.type === "selectRepo") {
        const w = h.window as any;
        bridgeIntents.push(w.__grokRailNewIntent);
        w.__grokRailNewIntent = null;
      }
    },
  });
  dispatch(h.window, { type: "initialState", capabilities: caps, appPurpose: "coding" });
  const catalog = (cwd = selected) => dispatch(h.window, { type: "repos", entries, selectedCwd: cwd, activeCwd: active });
  catalog();
  h.posted.length = 0;
  return { ...h, catalog, bridgeIntents };
}

const trigger = (doc: Document) => doc.querySelector<HTMLButtonElement>(".rail-new-session")!;
const items = (doc: Document) => [...doc.querySelectorAll<HTMLButtonElement>(".rail-menu-item")];
const labels = (doc: Document) => items(doc).map((button) => button.querySelector(".rail-menu-label")?.textContent);
const controls = (h: Harness) => h.posted.filter(({ type }) => controlTypes.includes(type));

function press(h: Harness, key: string) {
  h.doc.activeElement!.dispatchEvent(new h.window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

function freshProject(h: Harness, id = "fresh", cwd = beta.cwd) {
  dispatch(h.window, { type: "session", sessionId: id, provider: "grok", models: [] });
  dispatch(h.window, { type: "sessionName", sessionId: id, cwd, newChat: true });
  dispatch(h.window, { type: "sessions", activeId: id, entries: [{ id, cwd }], dots: {} });
  dispatch(h.window, { type: "setBusy", value: false });
}

function whereOptions(h: Harness, id = "fresh", canChoose = true, where = "project") {
  dispatch(h.window, { type: "desktopWorktreeState", state: "options", sessionId: id, canChoose, where, remoteOptions: true });
}

/** The phone row marks the place with an icon; the desktop button with a dot. */
const entryText = (surface: string, label: string, place: string) => label + (surface === "phone" ? "" : " · ") + place;
const sheetRows = (h: Harness) => [...h.doc.querySelectorAll<HTMLButtonElement>(".project-sheet .project-choice-row")];
const sheetLabels = (h: Harness) => sheetRows(h).map(row => row.querySelector(".project-choice-label")!.textContent);
const sheetRow = (h: Harness, label: string) => sheetRows(h).find(row => row.querySelector(".project-choice-label")!.textContent === label)!;
const sheetDepth = (h: Harness) => (h.window as any).afkpilotLayers.depth;
const phoneEntry = (h: Harness) => h.doc.querySelector<HTMLButtonElement>("#project-entry")!;
function expectSheetClosed(h: Harness) {
  expect(h.doc.querySelector(".project-sheet")).toBeNull();
  expect(sheetDepth(h)).toBe(0);
  expect(phoneEntry(h).getAttribute("aria-expanded")).toBe("false");
}

describe("Composer Project menu", () => {
  it.each([
    ["New", false, beta],
    ["switch", false, beta],
    ["another New", false, beta],
    ["bound before name", true, alpha],
    ["bound after name", true, alpha],
    ["worktree before name", true, beta],
  ] as const)("recovers one copy of the latest text after a reload during %s", async (stage, bind, owner) => {
    const caps = { newSessionInProject: true, composerDraftSession: true, composerDraftSessionBound: true };
    const h = boot({ caps });
    freshProject(h);
    whereOptions(h);
    const input = h.doc.querySelector<HTMLTextAreaElement>("#input")!;
    function type(text: string) {
      input.value = text;
      input.dispatchEvent(new h.window.Event("input", { bubbles: true }));
    }
    if (stage === "New") click(h.window, h.doc.getElementById("new-btn")!);
    else {
      type("First");
      click(h.window, phoneEntry(h));
      if (stage === "worktree before name") click(h.window, sheetRow(h, "New worktree"));
      click(h.window, sheetRow(h, "Alpha"));
      expect(input.value).toBe("First");
    }
    const { draftId } = controls(h).at(-1)!;
    expect(draftId).toBeTruthy();
    type("First and latest");
    if (stage === "another New") {
      click(h.window, h.doc.getElementById("new-btn")!);
      expect(input.value).toBe("");
    }
    if (stage === "bound after name") freshProject(h, "destination", alpha.cwd);
    if (bind) dispatch(h.window, { type: "composerDraftSession", sessionId: "destination", draftId });
    const storage = h.window.sessionStorage;
    const token = storage.getItem("grok.remote.tabToken:default");
    const saved = storage.getItem("grok.remote.composerDrafts:" + token + ":default");
    expect(Object.values(JSON.parse(saved || "{}"))).toEqual(["First and latest"]);
    h.window.dispatchEvent(new h.window.Event("pagehide"));
    const next = boot({ caps, reload: h });
    try {
      const restored = next.doc.querySelector<HTMLTextAreaElement>("#input")!;
      freshProject(next, "another-alpha", alpha.cwd);
      expect(restored.value).toBe(owner === alpha ? "First and latest" : "");
      freshProject(next, "another-beta", beta.cwd);
      expect(restored.value).toBe(owner === beta ? "First and latest" : "");
      expect([...h.posted, ...next.posted].filter(m => m.type === "send")).toEqual([]);
    } finally { await h.window.happyDOM.close(); await next.window.happyDOM.close(); }
  });

  it.each(["desktop", "browser"] as const)("offers both choices in one mouse menu on %s", surface => {
    const h = boot({ surface, caps: { newSessionInProject: true } });
    freshProject(h);
    whereOptions(h);
    const button = h.doc.querySelector<HTMLButtonElement>("#new-project-btn")!;
    expect(button.textContent).toBe("Beta · Project folder");
    expect(h.doc.querySelector<HTMLButtonElement>("#where-btn")!.hidden).toBe(true);
    click(h.window, button);
    const menu = h.doc.querySelector(".rail-menu-project-picker")!;
    expect([...menu.querySelectorAll(".rail-menu-heading")].map(el => el.textContent)).toEqual(["Where", "Project"]);
    expect(labels(h.doc)).toEqual(["Project folder", "New worktree", "Beta", "Alpha"]);
    expect([...menu.querySelectorAll('[aria-pressed="true"] .rail-menu-label')].map(el => el.textContent)).toEqual(["Project folder", "Beta"]);
    const filter = menu.querySelector<HTMLInputElement>(".rail-project-filter")!;
    expect(h.doc.activeElement).toBe(filter);
    press(h, "ArrowUp");
    expect(h.doc.activeElement).toBe(items(h.doc)[1]);
    press(h, "Enter");
    expect(menu.isConnected).toBe(true);
    expect(button.textContent).toBe("Beta · New worktree");
    expect([...menu.querySelectorAll('[aria-pressed="true"] .rail-menu-label')].map(el => el.textContent)).toEqual(["New worktree", "Beta"]);
    expect(h.posted).toContainEqual({ type: "desktopWorktree", action: "where", sessionId: "fresh", where: "worktree" });
    filter.focus();
    filter.value = "alpha";
    filter.dispatchEvent(new h.window.Event("input"));
    expect(items(h.doc).filter(el => !el.hidden).map(el => el.querySelector(".rail-menu-label")?.textContent)).toEqual(["Project folder", "New worktree", "Alpha"]);
    filter.value = "no matching project";
    filter.dispatchEvent(new h.window.Event("input"));
    const beforeEnter = h.posted.length;
    press(h, "Enter");
    expect(menu.isConnected).toBe(true);
    expect(h.posted.slice(beforeEnter).filter(m => m.type === "desktopWorktree")).toEqual([]);
    expect(controls(h)).toEqual([]);
    press(h, "Escape");
    expect(menu.isConnected).toBe(false);
    expect(h.doc.activeElement).toBe(button);
    click(h.window, button);
    expect((h.window as any).afkpilotLayers.depth).toBe(1);
    expect((h.window as any).afkpilotLayers.dismissTop()).toBe(true);
    expect((h.window as any).afkpilotLayers.depth).toBe(0);
    click(h.window, button);
    click(h.window, h.doc.getElementById("input")!);
    expect(h.doc.querySelector(".rail-menu-project-picker")).toBeNull();
  });

  it.each([
    ["desktop", true, false], ["phone", true, false], ["desktop", false, false], ["phone", false, false],
    ["desktop", undefined, false], ["phone", undefined, false], ["phone", true, true],
  ] as const)("carries Where across a project switch on %s with destination availability %s, reused %s", (surface, offered, reused) => {
    const h = boot({ surface, caps: { newSessionInProject: true, composerDraftSession: true, composerDraftSessionBound: true } });
    freshProject(h);
    whereOptions(h, "fresh", true);
    const entry = () => h.doc.getElementById(surface === "phone" ? "project-entry" : "new-project-btn")!;
    click(h.window, entry());
    if (surface === "phone") {
      click(h.window, sheetRow(h, "New worktree"));
    } else {
      click(h.window, h.doc.querySelector('[data-where="worktree"]')!);
      press(h, "Escape");
    }
    expect(entry().textContent).toBe(entryText(surface, "Beta", "New worktree"));
    if (surface === "phone") expect(entry().querySelector(".project-entry-location svg")).not.toBeNull();
    if (surface === "phone") {
      click(h.window, sheetRow(h, "Alpha"));
      expectSheetClosed(h);
    } else {
      click(h.window, entry());
      const filter = h.doc.querySelector<HTMLInputElement>(".rail-project-filter")!;
      filter.focus();
      filter.value = "Alpha";
      filter.dispatchEvent(new h.window.Event("input"));
      press(h, "Enter");
    }
    const request = controls(h).at(-1)!;
    expect(h.doc.querySelector(".rail-menu-project-picker")).toBeNull();
    // New starts the session (name, options, idle) before binding the draft;
    // its final catalog can arrive later. The host applies the request to its
    // project preference before starting the session.
    h.catalog(alpha.cwd);
    dispatch(h.window, { type: "clearMessages" });
    if (!reused) dispatch(h.window, { type: "setBusy", value: true, locked: true });
    dispatch(h.window, { type: "session", sessionId: "alpha-new", provider: "grok", models: [] });
    // focusRemoteSession replays and lists the unused conversation before its name.
    if (reused) dispatch(h.window, { type: "sessions", activeId: "alpha-new", entries: [{ id: "alpha-new", cwd: alpha.cwd }] });
    dispatch(h.window, { type: "sessionName", sessionId: "alpha-new", cwd: alpha.cwd, newChat: true });
    if (offered !== undefined) whereOptions(h, "alpha-new", offered, request.where ?? "project");
    dispatch(h.window, { type: "setBusy", value: false });
    dispatch(h.window, { type: "composerDraftSession", sessionId: "alpha-new", draftId: request.draftId });
    if (surface === "desktop") expect((entry() as HTMLButtonElement).hidden).toBe(true);
    else expect(entry().textContent).toBe(offered ? entryText(surface, "Alpha", "New worktree") : "Alpha");
    if (surface === "phone") {
      dispatch(h.window, { type: "sessions", activeId: "alpha-new", entries: [{ id: "alpha-new", cwd: alpha.cwd }] });
      expectSheetClosed(h);
      click(h.window, entry());
      expect(sheetLabels(h)).toEqual(["Alpha", "Beta", "Offline", ...(offered ? ["Project folder", "New worktree"] : [])]);
      expect(sheetRow(h, "Alpha").getAttribute("aria-pressed")).toBe("true");
      if (offered) expect(sheetRow(h, "New worktree").getAttribute("aria-pressed")).toBe("true");
      expect((h.window as any).afkpilotLayers.dismissTop()).toBe(true);
      expectSheetClosed(h);
    }
    dispatch(h.window, { type: "voiceSubmit", text: "Run the task" });
    expect(h.posted).toContainEqual(expect.objectContaining(offered
      ? { type: "desktopWorktree", action: "send", sessionId: "alpha-new", text: "Run the task" }
      : { type: "send", text: "Run the task" }));
    expect(request.where).toBe("worktree");
    expect(h.posted.filter(m => m.type === "desktopWorktree" && m.action === "where" && m.sessionId === "alpha-new")).toEqual([]);
  });

  it("keeps a picked Where when changing agents replaces the empty session id", () => {
    const h = boot({ surface: "desktop", caps: { newSessionInProject: true } });
    freshProject(h);
    whereOptions(h);
    const entry = () => h.doc.getElementById("new-project-btn")!;
    click(h.window, entry());
    click(h.window, h.doc.querySelector('[data-where="worktree"]')!);
    press(h, "Escape");
    // switchModel restarts the same Session without a clearMessages frame.
    dispatch(h.window, { type: "sessionTarget", provider: "codex" });
    dispatch(h.window, { type: "setBusy", value: true, locked: true });
    dispatch(h.window, { type: "session", sessionId: "codex-new", provider: "codex", models: [] });
    dispatch(h.window, { type: "sessionName", sessionId: "codex-new", cwd: beta.cwd, newChat: true });
    whereOptions(h, "codex-new", true, "worktree");
    dispatch(h.window, { type: "setBusy", value: false });
    dispatch(h.window, { type: "sessions", activeId: "codex-new", entries: [{ id: "codex-new", cwd: beta.cwd }] });
    click(h.window, entry());
    click(h.window, [...h.doc.querySelectorAll(".rail-menu-project")].find(el => el.textContent?.includes("Alpha"))!);
    expect(controls(h).at(-1)).toMatchObject({ type: "selectRepo", cwd: alpha.cwd, newSession: true, where: "worktree" });
  });

  it.each(["desktop", "phone"] as const)("uses the host's remembered Where when it ignores the request field on %s", surface => {
    const h = boot({ surface, caps: { newSessionInProject: true, composerDraftSession: true, composerDraftSessionBound: true } });
    freshProject(h);
    whereOptions(h);
    const entry = () => surface === "phone" ? phoneEntry(h) : h.doc.getElementById("new-project-btn")!;
    click(h.window, entry());
    click(h.window, surface === "phone" ? sheetRow(h, "New worktree") : h.doc.querySelector('[data-where="worktree"]')!);
    click(h.window, surface === "phone" ? sheetRow(h, "Alpha") : [...h.doc.querySelectorAll(".rail-menu-project")].find(el => el.textContent?.includes("Alpha"))!);
    const request = controls(h).at(-1)!;
    expect(request.where).toBe("worktree");
    h.catalog(alpha.cwd);
    dispatch(h.window, { type: "clearMessages" });
    dispatch(h.window, { type: "setBusy", value: true, locked: true });
    dispatch(h.window, { type: "session", sessionId: "alpha-new", provider: "grok", models: [] });
    dispatch(h.window, { type: "sessionName", sessionId: "alpha-new", cwd: alpha.cwd, newChat: true });
    whereOptions(h, "alpha-new", true, "project");
    dispatch(h.window, { type: "setBusy", value: false });
    dispatch(h.window, { type: "composerDraftSession", sessionId: "alpha-new", draftId: request.draftId });
    dispatch(h.window, { type: "sessions", activeId: "alpha-new", entries: [{ id: "alpha-new", cwd: alpha.cwd }] });
    expect(entry().textContent).toBe(entryText(surface, "Alpha", "Project folder"));
    dispatch(h.window, { type: "voiceSubmit", text: "Run here" });
    expect(h.posted).toContainEqual(expect.objectContaining({ type: "send", text: "Run here" }));
    expect(h.posted.filter(m => m.type === "desktopWorktree" && m.sessionId === "alpha-new")).toEqual([]);
  });

  it("retains the pick during a replay of the same empty conversation", () => {
    const h = boot({ surface: "desktop", caps: { newSessionInProject: true } });
    freshProject(h);
    whereOptions(h);
    const entry = () => h.doc.getElementById("new-project-btn")!;
    click(h.window, entry());
    click(h.window, h.doc.querySelector('[data-where="worktree"]')!);
    press(h, "Escape");
    dispatch(h.window, { type: "clearMessages" });
    freshProject(h);
    whereOptions(h, "fresh", true, "worktree");
    click(h.window, entry());
    click(h.window, [...h.doc.querySelectorAll(".rail-menu-project")].find(el => el.textContent?.includes("Alpha"))!);
    expect(controls(h).at(-1)).toMatchObject({ where: "worktree" });
  });

  it("drops the pick when the host opens a different conversation", () => {
    const h = boot({ surface: "desktop", caps: { newSessionInProject: true } });
    freshProject(h);
    whereOptions(h);
    const entry = () => h.doc.getElementById("new-project-btn")!;
    click(h.window, entry());
    click(h.window, h.doc.querySelector('[data-where="worktree"]')!);
    press(h, "Escape");
    dispatch(h.window, { type: "clearMessages" });
    freshProject(h, "another-chat");
    whereOptions(h, "another-chat", true, "worktree");
    click(h.window, entry());
    click(h.window, [...h.doc.querySelectorAll(".rail-menu-project")].find(el => el.textContent?.includes("Alpha"))!);
    expect(controls(h).at(-1)).not.toHaveProperty("where");
  });

  it.each(["desktop", "phone"] as const)("leaves the next project's own Where alone when none was picked here on %s", surface => {
    // The host remembers Where per project, and setting it overwrites that.
    const h = boot({ surface, caps: { newSessionInProject: true, composerDraftSession: true, composerDraftSessionBound: true } });
    freshProject(h);
    whereOptions(h, "fresh", true);
    const entry = () => h.doc.getElementById(surface === "phone" ? "project-entry" : "new-project-btn")!;
    click(h.window, entry());
    click(h.window, surface === "phone" ? sheetRow(h, "Alpha") : [...h.doc.querySelectorAll(".rail-menu-project")].find(el => el.textContent?.includes("Alpha"))!);
    expect(controls(h).at(-1)).not.toHaveProperty("where");
    h.catalog(alpha.cwd);
    dispatch(h.window, { type: "clearMessages" });
    freshProject(h, "alpha-new", alpha.cwd);
    dispatch(h.window, { type: "composerDraftSession", sessionId: "alpha-new", draftId: controls(h).at(-1)!.draftId });
    whereOptions(h, "alpha-new", true, "worktree");
    expect(entry().textContent).toBe(entryText(surface, "Alpha", "New worktree"));
    expect(h.posted.filter(m => m.type === "desktopWorktree" && m.action === "where")).toEqual([]);
  });

  it("opens Where even with just the current project, and retains the project-only control when off", () => {
    const h = boot({ surface: "desktop", entries: [beta], caps: { newSessionInProject: true } });
    freshProject(h);
    const entry = h.doc.querySelector<HTMLButtonElement>("#new-project-btn")!;
    expect(entry.textContent).toBe("Beta");
    expect(entry.disabled).toBe(true);
    whereOptions(h);
    expect(entry.disabled).toBe(false);
    click(h.window, entry);
    expect(labels(h.doc)).toEqual(["Project folder", "New worktree", "Beta"]);
    whereOptions(h, "fresh", false);
    expect(entry.textContent).toBe("Beta");
    expect(entry.disabled).toBe(true);
    expect(h.doc.querySelector(".rail-menu-project-picker")).toBeNull();
  });

  it.each(["vscode", "browser"] as const)("keeps the existing separate Where control in %s", surface => {
    const h = boot({ surface, split: surface === "browser", caps: { newSessionInProject: true } });
    freshProject(h);
    whereOptions(h);
    const where = h.doc.querySelector<HTMLButtonElement>("#where-btn")!;
    expect(where.hidden).toBe(false);
    expect(where.textContent).toBe("Project folder");
    click(h.window, where);
    expect(h.doc.getElementById("where-popover")!.hidden).toBe(false);
    expect(h.doc.querySelector(".rail-menu-project-picker")).toBeNull();
  });

  it("keeps the existing controls on a wide coarse-pointer browser", () => {
    const h = boot({ surface: "browser", coarse: true, caps: { newSessionInProject: true } });
    freshProject(h);
    whereOptions(h);
    expect(h.doc.getElementById("new-project-btn")?.textContent).toBe("Beta");
    expect(h.doc.getElementById("where-btn")?.hidden).toBe(false);
    expect(h.doc.getElementById("project-entry")).toBeNull();
  });
});

describe("Phone Project sheet", () => {
  const gamma = { cwd: "/work/gamma", label: "Gamma", available: true, icon: "rocket", color: "purple" };
  const delta = { cwd: "/work/delta", label: "Delta", available: true };
  const extra = { cwd: "/work/extra", label: "Extra", available: true };
  const entries = [alpha, beta, gamma, offline, delta, extra];
  function withActivity(count: number) {
    const h = boot({ entries: entries.slice(0, count), caps: { newSessionInProject: true } });
    freshProject(h);
    const activity = [[alpha, 100], [gamma, 300], [offline, 500], [delta, 400], [extra, 200]] as const;
    for (const [repo, updatedAt] of activity.slice(0, count - 1)) {
      dispatch(h.window, { type: "repoSessions", cwd: repo.cwd, dots: {}, entries: [{ id: repo.label, cwd: repo.cwd, updatedAt }] });
    }
    return h;
  }

  it("keeps a single project static unless Where is offered", () => {
    const h = boot({ entries: [beta], caps: { newSessionInProject: true } });
    freshProject(h);
    const entry = phoneEntry(h);
    expect(entry.textContent).toBe("Beta");
    expect(entry.disabled).toBe(true);
    click(h.window, entry);
    expectSheetClosed(h);
    whereOptions(h);
    click(h.window, entry);
    expect(sheetLabels(h)).toEqual(["Project folder", "New worktree"]);
    whereOptions(h, "fresh", false);
    expectSheetClosed(h);
    expect(entry.disabled).toBe(true);
  });

  it("shows all five in activity order without search or Where, and closes on the current project", () => {
    const h = withActivity(5);
    const entry = phoneEntry(h);
    expect(h.doc.getElementById("new-chat-top-row")!.classList.contains("combined-project")).toBe(true);
    click(h.window, entry);
    expect(sheetLabels(h)).toEqual(["Beta", "Delta", "Gamma", "Alpha", "Offline"]);
    expect(h.doc.querySelector(".project-sheet input, .project-sheet .rail-menu-heading")).toBeNull();
    expect(sheetRow(h, "Offline").disabled).toBe(true);
    expect(sheetRow(h, "Beta").getAttribute("aria-pressed")).toBe("true");
    expect(sheetRow(h, "Beta").querySelector(".popover-check")?.textContent).toBe("✓");
    expect(sheetRow(h, "Delta").getAttribute("aria-pressed")).toBe("false");
    for (const repo of [beta, gamma]) {
      const mark = sheetRow(h, repo.label).querySelector<HTMLElement>(".project-choice-mark")!;
      const expected = h.doc.createElement("span");
      expected.innerHTML = (h.window as any).GrokRepoIcons.svg(repo.icon);
      expect(expected.querySelector("svg")).not.toBeNull();
      expect(mark.innerHTML).toBe(expected.innerHTML);
      expect(mark.dataset.repoColor).toBe(repo.color);
    }
    click(h.window, sheetRow(h, "Beta"));
    expectSheetClosed(h);
    expect(h.doc.activeElement).toBe(entry);
    expect(controls(h)).toEqual([]);
  });

  it("offers three available recents at six, with search, Back and a one-tap switch from All projects", () => {
    const h = withActivity(6);
    whereOptions(h);
    click(h.window, phoneEntry(h));
    const first = ["Beta", "Delta", "Gamma", "Extra", "All projects", "Project folder", "New worktree"];
    expect(sheetLabels(h)).toEqual(first);
    const all = sheetRow(h, "All projects");
    expect(all.querySelector(".picker-value")?.textContent).toBe("6");
    expect(all.querySelector(":scope > svg")).not.toBeNull();
    expect(all.hasAttribute("aria-pressed")).toBe(false);
    click(h.window, sheetRow(h, "New worktree"));
    click(h.window, sheetRow(h, "All projects"));
    expect(sheetDepth(h)).toBe(1);
    expect(sheetLabels(h)).toEqual(["Beta", "Alpha", "Delta", "Extra", "Gamma", "Offline"]);
    expect(sheetRow(h, "Offline").disabled).toBe(true);
    expect(sheetRow(h, "Beta").getAttribute("aria-pressed")).toBe("true");
    const back = h.doc.querySelector('.project-sheet button[aria-label="Back"]')!;
    expect(h.doc.activeElement).toBe(back);
    click(h.window, back);
    expect(sheetDepth(h)).toBe(1);
    expect(sheetLabels(h)).toEqual(first);
    expect(h.doc.activeElement).toBe(sheetRow(h, "All projects"));
    expect(sheetRow(h, "New worktree").getAttribute("aria-pressed")).toBe("true");
    click(h.window, sheetRow(h, "All projects"));
    const filter = h.doc.querySelector<HTMLInputElement>(".project-sheet .rail-project-filter")!;
    filter.focus();
    filter.value = "offline";
    filter.dispatchEvent(new h.window.Event("input"));
    press(h, "Enter");
    expect(controls(h)).toEqual([]);
    filter.value = "/work/ALP";
    filter.dispatchEvent(new h.window.Event("input"));
    expect(sheetRows(h).filter(r => !r.hidden)).toEqual([sheetRow(h, "Alpha")]);
    click(h.window, sheetRow(h, "Alpha"));
    expectSheetClosed(h);
    expect(controls(h)).toEqual([{ type: "selectRepo", cwd: alpha.cwd, newSession: true, draftId: expect.any(String), where: "worktree" }]);
  });

  it("keeps keyboard focus across catalog echoes and closes on the current match from search", () => {
    const h = withActivity(6);
    click(h.window, phoneEntry(h));
    const all = sheetRow(h, "All projects");
    all.focus();
    dispatch(h.window, { type: "repos", entries: entries.map(repo => ({ ...repo })), selectedCwd: beta.cwd, activeCwd: beta.cwd });
    expect(h.doc.activeElement).toBe(sheetRow(h, "All projects"));
    click(h.window, sheetRow(h, "All projects"));
    const filter = h.doc.querySelector<HTMLInputElement>(".project-sheet .rail-project-filter")!;
    filter.focus();
    filter.value = "beta";
    filter.dispatchEvent(new h.window.Event("input"));
    h.catalog();
    expect(h.doc.activeElement).toBe(filter);
    press(h, "Enter");
    expectSheetClosed(h);
    expect(controls(h)).toEqual([]);
  });

  it("keeps the rows where they were when the projects' activity changes while the sheet is open", () => {
    const h = withActivity(6);
    click(h.window, phoneEntry(h));
    const before = sheetLabels(h);
    dispatch(h.window, { type: "repoSessions", cwd: extra.cwd, dots: {}, entries: [{ id: "newest", cwd: extra.cwd, updatedAt: 900 }] });
    dispatch(h.window, { type: "repos", entries: entries.map(repo => ({ ...repo })), selectedCwd: beta.cwd, activeCwd: beta.cwd });
    expect(sheetLabels(h)).toEqual(before);
    (h.window as any).afkpilotLayers.dismissTop();
    click(h.window, phoneEntry(h));
    expect(sheetLabels(h)[1]).toBe("Extra");
  });

  it("names the groups in order and keeps Where in place with its descriptions and pressed state", () => {
    const h = boot({ caps: { newSessionInProject: true } });
    freshProject(h);
    whereOptions(h);
    click(h.window, phoneEntry(h));
    const sheet = h.doc.querySelector(".project-sheet")!;
    const groups = [...sheet.querySelectorAll('.picker-group[role="group"]')];
    expect(groups.map(group => group.getAttribute("aria-label"))).toEqual(["Project", "Where"]);
    expect(groups[0].contains(sheetRow(h, "Alpha"))).toBe(true);
    expect(groups[1].previousElementSibling?.textContent).toBe("Where");
    expect(groups[1].contains(sheetRow(h, "Project folder"))).toBe(true);
    expect(sheetRow(h, "Project folder").textContent).toMatch(/^Project folderThe agent edits files and runs commands in this project\.✓$/);
    expect(sheetRow(h, "New worktree").querySelector(".rail-menu-desc")?.textContent).toBe("This chat works in its own copy of the project.");
    click(h.window, sheetRow(h, "New worktree"));
    expect(h.posted.filter(message => message.type === "desktopWorktree")).toEqual([{ type: "desktopWorktree", action: "where", sessionId: "fresh", where: "worktree" }]);
    expect(phoneEntry(h).textContent).toContain("New worktree");
    expect(h.doc.querySelector(".project-sheet")).toBe(sheet);
    expect(sheetRow(h, "New worktree").getAttribute("aria-pressed")).toBe("true");
    expect(sheetRow(h, "Project folder").getAttribute("aria-pressed")).toBe("false");
    expect(h.doc.activeElement).toBe(sheetRow(h, "New worktree"));
    expect(sheetDepth(h)).toBe(1);
    expect((h.window as any).afkpilotLayers.dismissTop()).toBe(true);
    expectSheetClosed(h);
  });

  it("closes immediately and blocks a second switch through draft binding, even before the catalog arrives", () => {
    const h = boot({ caps: { newSessionInProject: true, composerDraftSession: true, composerDraftSessionBound: true } });
    freshProject(h);
    whereOptions(h);
    const input = h.doc.querySelector<HTMLTextAreaElement>("#input")!;
    input.value = "Carry this draft";
    input.dispatchEvent(new h.window.Event("input", { bubbles: true }));
    const entry = phoneEntry(h);
    click(h.window, entry);
    const alphaRow = sheetRow(h, "Alpha");
    click(h.window, alphaRow);
    const request = controls(h).at(-1)!;
    expect(request).toMatchObject({ type: "selectRepo", cwd: alpha.cwd, newSession: true });
    const pending = () => {
      expectSheetClosed(h);
      expect(entry.disabled).toBe(true);
      click(h.window, entry);
      click(h.window, alphaRow);
      expectSheetClosed(h);
      expect(controls(h)).toHaveLength(1);
    };
    pending();
    h.catalog(alpha.cwd);
    dispatch(h.window, { type: "clearMessages" });
    dispatch(h.window, { type: "setBusy", value: true, locked: true });
    dispatch(h.window, { type: "session", sessionId: "alpha-new", provider: "grok", models: [] });
    dispatch(h.window, { type: "sessionName", sessionId: "alpha-new", cwd: alpha.cwd, newChat: true });
    whereOptions(h, "alpha-new", true, "worktree");
    dispatch(h.window, { type: "setBusy", value: false });
    pending();
    dispatch(h.window, { type: "composerDraftSession", sessionId: "alpha-new", draftId: request.draftId });
    expectSheetClosed(h);
    expect(entry.disabled).toBe(false);
    expect(entry.textContent).toBe("AlphaNew worktree");
    dispatch(h.window, { type: "sessions", activeId: "alpha-new", entries: [{ id: "alpha-new", cwd: alpha.cwd }] });
    expect(input.value).toBe("Carry this draft");
    click(h.window, entry);
    expect(sheetRow(h, "New worktree").textContent).toMatch(/^New worktree.+✓$/);
    click(h.window, sheetRow(h, "Project folder"));
    expect(entry.textContent).toBe("AlphaProject folder");
    expect(h.doc.activeElement).toBe(sheetRow(h, "Project folder"));
    expect(sheetDepth(h)).toBe(1);
    (h.window as any).afkpilotLayers.dismissTop();
    expectSheetClosed(h);
  });

  it.each(["bridge refusal", "host error"])("restores the actual project and draft after %s and allows another pick", failure => {
    const h = boot({ caps: { newSessionInProject: true, composerDraftSession: true, composerDraftSessionBound: true } });
    freshProject(h);
    whereOptions(h);
    const input = h.doc.querySelector<HTMLTextAreaElement>("#input")!;
    input.value = "Keep this draft";
    input.dispatchEvent(new h.window.Event("input", { bubbles: true }));
    const entry = phoneEntry(h);
    click(h.window, entry);
    click(h.window, sheetRow(h, "Alpha"));
    expectSheetClosed(h);
    if (failure === "bridge refusal") (h.window as any).__grokConversationOpenRefused(controls(h).at(-1));
    else dispatch(h.window, { type: "error", text: "Project is unavailable" });
    expectSheetClosed(h);
    expect(entry.textContent).toBe("BetaProject folder");
    expect(entry.disabled).toBe(false);
    expect(input.value).toBe("Keep this draft");
    click(h.window, entry);
    expect(sheetRow(h, "Beta").getAttribute("aria-pressed")).toBe("true");
    click(h.window, sheetRow(h, "Alpha"));
    expect(controls(h)).toHaveLength(2);
  });

  it("keeps the sheet closed if a different chat opens during the switch", () => {
    const h = boot({ caps: { newSessionInProject: true, composerDraftSession: true, composerDraftSessionBound: true } });
    freshProject(h);
    whereOptions(h);
    click(h.window, phoneEntry(h));
    const where = sheetRow(h, "New worktree");
    click(h.window, sheetRow(h, "Alpha"));
    dispatch(h.window, { type: "clearMessages" });
    freshProject(h, "unrelated", beta.cwd);
    whereOptions(h, "unrelated");
    expectSheetClosed(h);
    click(h.window, where);
    expect(h.posted.filter(m => m.type === "desktopWorktree")).toEqual([]);
    expect(controls(h)).toHaveLength(1);
  });

  it.each(["clear", "other chat", "first prompt"])("rejects stale project and Where taps after an unrelated %s", change => {
    const h = boot({ caps: { newSessionInProject: true } });
    freshProject(h);
    whereOptions(h);
    click(h.window, phoneEntry(h));
    const project = sheetRow(h, "Alpha");
    const where = sheetRow(h, "New worktree");
    if (change === "clear") dispatch(h.window, { type: "clearMessages" });
    else if (change === "other chat") {
      freshProject(h, "another", alpha.cwd);
      whereOptions(h, "another");
    } else dispatch(h.window, { type: "userMessage", text: "A first prompt" });
    expectSheetClosed(h);
    click(h.window, project);
    click(h.window, where);
    expect(controls(h)).toEqual([]);
    expect(h.posted.filter(m => m.type === "desktopWorktree")).toEqual([]);
  });
  it("keeps a plain project entry on an older host and adds only an advertised Where choice", () => {
    const h = boot({ surface: "phone", caps: {} });
    dispatch(h.window, { type: "session", sessionId: "fresh", provider: "grok", models: [] });
    dispatch(h.window, { type: "sessionName", sessionId: "fresh", name: "New session", cwd: beta.cwd, newChat: true });
    dispatch(h.window, { type: "sessions", activeId: "fresh", entries: [], dots: {} });
    dispatch(h.window, { type: "setBusy", value: false });
    const entry = h.doc.querySelector<HTMLButtonElement>("#project-entry")!;
    expect(entry.disabled).toBe(true);
    expect(entry.classList.contains("project-entry-static")).toBe(true);
    dispatch(h.window, { type: "desktopWorktreeState", state: "options", sessionId: "fresh", canChoose: true, where: "project", remoteOptions: true });
    expect(entry.disabled).toBe(false);
    click(h.window, entry);
    expect(sheetLabels(h)).toEqual(["Project folder", "New worktree"]);
    h.window.happyDOM.abort();
  });
  it("keeps an empty named fork in its project even when Where is advertised", () => {
    const h = boot({ surface: "phone", caps: { newSessionInProject: true } });
    dispatch(h.window, { type: "session", sessionId: "fork", provider: "grok", models: [] });
    dispatch(h.window, { type: "sessionName", sessionId: "fork", name: "Fork of a conversation", cwd: beta.cwd, newChat: false });
    dispatch(h.window, { type: "sessions", activeId: "fork", entries: [], dots: {} });
    dispatch(h.window, { type: "setBusy", value: false });
    dispatch(h.window, { type: "desktopWorktreeState", state: "options", sessionId: "fork", canChoose: true, where: "project", remoteOptions: true });
    click(h.window, h.doc.getElementById("project-entry")!);
    expect(sheetLabels(h)).toEqual(["Project folder", "New worktree"]);
    h.window.happyDOM.abort();
  });
});

describe("New session in the rail", () => {
  it("disables the combined Project switch while a worktree first prompt is starting", () => {
    const h = boot({ surface: "desktop", selected: beta.cwd, active: beta.cwd,
      caps: { newSessionInProject: true, composerDraftSession: true, composerDraftSessionBound: true } });
    dispatch(h.window, { type: "session", sessionId: "empty-beta", provider: "grok", models: [] });
    dispatch(h.window, { type: "sessionName", sessionId: "empty-beta", name: "New session", cwd: beta.cwd, newChat: true });
    dispatch(h.window, { type: "sessions", activeId: "empty-beta", entries: [{ id: "empty-beta", cwd: beta.cwd }], dots: {} });
    dispatch(h.window, { type: "setBusy", value: false });
    dispatch(h.window, { type: "desktopWorktreeState", state: "options", sessionId: "empty-beta",
      canChoose: true, canContinue: false, where: "worktree", managed: false });
    const switcher = h.doc.getElementById("new-project-btn")!;
    expect(switcher.hidden).toBe(false);
    const where = h.doc.getElementById("where-btn")!;
    expect(switcher.parentElement?.id).toBe("new-chat-top-row");
    expect(where.hidden).toBe(true);
    expect(h.doc.querySelector(".toolbar-left #where-btn")).toBeNull();
    click(h.window, switcher);
    expect(items(h.doc).length).toBeGreaterThan(0);
    const alphaItem = items(h.doc).find(button => button.textContent?.includes("Alpha"))!;
    dispatch(h.window, { type: "voiceSubmit", text: "First prompt" });
    expect(h.posted).toContainEqual(expect.objectContaining({ type: "desktopWorktree", action: "send", text: "First prompt" }));
    // The prompt is on its way in Beta, so it cannot also be carried to another project.
    expect(switcher.hidden).toBe(false);
    expect(where.hidden).toBe(true);
    expect((switcher as HTMLButtonElement).disabled).toBe(true);
    expect((where as HTMLButtonElement).disabled).toBe(true);
    alphaItem.click();
    expect(controls(h)).toEqual([]);
    dispatch(h.window, { type: "desktopWorktreeState", state: "failed", sessionId: "empty-beta" });
    expect(switcher.hidden).toBe(false);
  });

  it.each(["desktop", "phone"] as const)("keeps project controls visible and inert through a slow opening on %s", surface => {
    const h = boot({ surface, caps: { newSessionInProject: true } });
    dispatch(h.window, { type: "session", sessionId: "fresh", provider: "grok", models: [] });
    dispatch(h.window, { type: "sessionName", sessionId: "fresh", cwd: beta.cwd, newChat: true });
    dispatch(h.window, { type: "sessions", activeId: "fresh", entries: [], dots: {} });
    dispatch(h.window, { type: "setBusy", value: false });
    dispatch(h.window, { type: "desktopWorktreeState", state: "options", sessionId: "fresh", canChoose: true, where: "project", remoteOptions: true });
      const project = h.doc.querySelector<HTMLButtonElement>("#new-project-btn")!;
    const where = h.doc.querySelector<HTMLButtonElement>("#where-btn")!;
    dispatch(h.window, { type: "setBusy", value: true, locked: true });
    dispatch(h.window, { type: "startupStatus", provider: "grok", stage: "opening", elapsedMs: 20000 });
    const buttons = surface === "phone" ? [h.doc.querySelector<HTMLButtonElement>("#project-entry")!] : [project];
    for (const button of buttons) {
      expect(button.hidden).toBe(false);
      expect(button.disabled).toBe(true);
      expect(button.title).toBe("Available once the conversation has finished opening");
      click(h.window, button);
    }
    expect(items(h.doc)).toHaveLength(0);
    expect(h.doc.querySelector(".project-sheet")).toBeNull();
    expect(h.doc.getElementById("where-popover")?.hidden).toBe(true);
    dispatch(h.window, { type: "startupStatus", provider: "grok", stage: null });
    dispatch(h.window, { type: "setBusy", value: false });
    for (const button of buttons) expect(button.disabled).toBe(false);
  });

  it.each(["desktop", "phone"] as const)("unlocks both selectors when the host hands a first send back on %s", surface => {
    const h = boot({ surface, caps: { newSessionInProject: true } });
    dispatch(h.window, { type: "session", sessionId: "fresh", provider: "grok", models: [] });
    dispatch(h.window, { type: "sessionName", sessionId: "fresh", cwd: beta.cwd, newChat: true });
    dispatch(h.window, { type: "sessions", activeId: "fresh", entries: [], dots: {} });
    dispatch(h.window, { type: "setBusy", value: false });
    dispatch(h.window, { type: "desktopWorktreeState", state: "options", sessionId: "fresh", canChoose: true, where: "project", remoteOptions: true });
    const project = h.doc.querySelector<HTMLButtonElement>("#new-project-btn")!;
    const where = h.doc.querySelector<HTMLButtonElement>("#where-btn")!;
    dispatch(h.window, { type: "voiceSubmit", text: "First prompt" });
    expect(h.posted).toContainEqual(expect.objectContaining({ type: "send", text: "First prompt" }));
    expect(project.disabled).toBe(true);
    expect(where.disabled).toBe(true);
    // The turn never started (an attachment could not be read): the text comes back and no setBusy follows.
    dispatch(h.window, { type: "restoreComposer", text: "First prompt", sessionId: "fresh" });
    expect(h.doc.querySelector<HTMLTextAreaElement>("#input")!.value).toBe("First prompt");
    expect(project.hidden).toBe(false);
    expect(where.hidden).toBe(surface === "desktop");
    expect(project.disabled).toBe(false);
    expect(where.disabled).toBe(false);
  });

  it("carries pasted instructions and a key's chosen destination through the composer project picker", () => {
    const h = boot({ surface: "desktop", secrets: true,
      caps: { newSessionInProject: true, composerDraftSession: true, composerDraftSessionBound: true, chatSecrets: true } });
    freshProject(h);
    const input = h.doc.querySelector<HTMLTextAreaElement>("#input")!;
    const value = ["K7nP4f9RvSaW2q", "rL2gK73PaE06Nv", "j9TQ"].join("");
    const event = Object.assign(new h.window.Event("paste", { cancelable: true }), {
      clipboardData: { getData: () => "Keep these instructions.\nAPP_TOKEN=" + value },
    });
    input.dispatchEvent(event as any);
    click(h.window, h.doc.querySelector(".secret-strip-row button")!);
    const file = h.doc.querySelectorAll<HTMLInputElement>(".secret-strip-fields input")[1];
    file.value = "sub/.env.local";
    file.dispatchEvent(new h.window.Event("input"));
    click(h.window, h.doc.querySelector(".secret-strip-fields button")!);
    click(h.window, h.doc.getElementById("new-project-btn")!);
    click(h.window, items(h.doc).find(button => button.textContent?.includes("Alpha"))!);
    expect(input.value).toBe("Keep these instructions.\nAPP_TOKEN=Key••••");
    const request = controls(h).at(-1)!;
    expect(request).toMatchObject({ type: "selectRepo", cwd: alpha.cwd, newSession: true });
    h.catalog(alpha.cwd);
    dispatch(h.window, { type: "clearMessages" });
    dispatch(h.window, { type: "session", sessionId: "empty-alpha", provider: "grok", models: [] });
    dispatch(h.window, { type: "sessionName", sessionId: "empty-alpha", cwd: alpha.cwd, newChat: true });
    dispatch(h.window, { type: "sessions", activeId: "empty-alpha", entries: [{ id: "empty-alpha", cwd: alpha.cwd }] });
    dispatch(h.window, { type: "composerDraftSession", sessionId: "empty-alpha", draftId: request.draftId });
    dispatch(h.window, { type: "setBusy", value: false });
    expect(h.doc.querySelector(".secret-strip h3")?.textContent).toBe("sub/.env.local");
    click(h.window, h.doc.getElementById("send-btn")!);
    const save = h.posted.find(message => message.type === "chatSecretAction" && message.action === "save");
    expect(save?.sessionId === "empty-alpha" && save.value === value).toBe(true);
    dispatch(h.window, { type: "chatSecretResult", requestId: save?.requestId, status: "saved" });
  });

  it.each(["desktop", "phone", "browser"] as const)("starts in the open project and switches before sending on %s", (surface) => {
    const h = boot({ surface, selected: alpha.cwd, active: beta.cwd,
      caps: { newSessionInProject: true, composerDraftSession: true, composerDraftSessionBound: true, imageReceipts: true } });
    dispatch(h.window, { type: "sessionName", sessionId: "open", name: "Open", cwd: beta.cwd, hasHistory: true });
    click(h.window, trigger(h.doc));
    expect(items(h.doc)).toHaveLength(0);
    expect(controls(h)).toEqual([{ type: "selectRepo", cwd: beta.cwd, newSession: true, draftId: expect.any(String) }]);
    h.catalog(beta.cwd);
    dispatch(h.window, { type: "sessionTarget", provider: "grok" });
    dispatch(h.window, { type: "session", sessionId: "empty-beta", provider: "grok", models: [] });
    dispatch(h.window, { type: "sessionName", sessionId: "empty-beta", name: "New session", cwd: beta.cwd, newChat: true });
    dispatch(h.window, { type: "sessions", activeId: "empty-beta", entries: [{ id: "empty-beta", cwd: beta.cwd }], dots: {} });
    dispatch(h.window, { type: "composerDraftSession", sessionId: "empty-beta", draftId: controls(h)[0].draftId });
    dispatch(h.window, { type: "setBusy", value: false });
    expect(controls(h)).toHaveLength(1);
    const switcher = h.doc.getElementById(surface === "phone" ? "project-entry" : "new-project-btn")!;
    expect(switcher.hidden).toBe(false);
    expect(switcher.textContent).toBe("Beta");
    // The project's own mark and colour, as the rail draws them, not a generic folder.
    const mark = (id: string) => { const el = h.doc.createElement("span"); el.innerHTML = (h.window as any).GrokRepoIcons.svg(id); return el.innerHTML; };
    expect(switcher.querySelector(".new-project-mark")!.innerHTML).toBe(mark("cloud"));
    expect((surface === "phone" ? switcher.querySelector<HTMLElement>(".new-project-mark")! : switcher).dataset.repoColor).toBe("blue");
    const input = h.doc.getElementById("input") as HTMLTextAreaElement;
    input.value = "First prompt";
    input.dispatchEvent(new h.window.Event("input", { bubbles: true }));
    dispatch(h.window, { type: "restoreComposer", sessionId: "empty-beta", text: "", chips: [
      { id: "file", path: "/work/beta/notes.txt", relPath: "notes.txt", kind: "file", hidden: false },
    ] });
    dispatch(h.window, { type: "chips", chips: [{ id: "photo", path: "/work/beta/photo.png", relPath: "photo.png", imageIndex: 1 }] });
    expect(h.doc.getElementById("attachments")!.textContent).toContain("notes.txt");
    click(h.window, switcher);
    if (surface === "phone") {
      expect(h.doc.querySelector(".project-sheet[open]")).not.toBeNull();
      expect(h.doc.querySelector('.project-sheet .project-choice-row[aria-pressed="true"]')?.textContent).toContain("Beta");
      click(h.window, sheetRow(h, "Alpha"));
      expectSheetClosed(h);
    } else click(h.window, items(h.doc).find(button => button.textContent?.includes("Alpha"))!);
    expect(controls(h).slice(1)).toEqual([{ type: "selectRepo", cwd: alpha.cwd, newSession: true, draftId: expect.any(String) }]);
    expect((h.doc.getElementById("send-btn") as HTMLButtonElement).disabled).toBe(true);
    h.catalog(alpha.cwd);
    dispatch(h.window, { type: "clearMessages" });
    dispatch(h.window, { type: "sessionTarget", provider: "grok" });
    dispatch(h.window, { type: "session", sessionId: "empty-alpha", provider: "grok", models: [] });
    dispatch(h.window, { type: "sessionName", sessionId: "empty-alpha", name: "New session", cwd: alpha.cwd, newChat: true });
    dispatch(h.window, { type: "sessions", activeId: "empty-alpha", entries: [{ id: "empty-alpha", cwd: alpha.cwd }], dots: {} });
    dispatch(h.window, { type: "composerDraftSession", sessionId: "empty-alpha", draftId: controls(h)[1].draftId });
    dispatch(h.window, { type: "chips", chips: [] });
    dispatch(h.window, { type: "setBusy", value: false });
    expect(switcher.textContent).toBe("Alpha");
    expect(switcher.querySelector(".new-project-mark")!.innerHTML).toBe(mark("folder_open"));
    expect(switcher.dataset.repoColor).toBeUndefined();
    expect(input.value).toBe("First prompt");
    // The other project's chat does not hold these files, so showing them would promise a send it refuses.
    expect(h.doc.getElementById("attachments")!.textContent).not.toMatch(/notes\.txt|photo\.png/);
    click(h.window, h.doc.getElementById("send-btn")!);
    const sent = h.posted.filter(message => message.type === "send");
    expect(sent).toEqual([expect.objectContaining({ text: "First prompt" })]);
    expect(JSON.stringify(sent)).not.toMatch(/notes\.txt|photo\.png/);
  });

  it("keeps the project switch off a named empty conversation, such as an Antigravity fork", () => {
    const h = boot({ surface: "phone", selected: beta.cwd, active: beta.cwd,
      caps: { newSessionInProject: true, composerDraftSession: true, composerDraftSessionBound: true } });
    dispatch(h.window, { type: "session", sessionId: "fork", provider: "agy", models: [] });
    // A fork has no turns until its first prompt carries the earlier conversation.
    dispatch(h.window, { type: "sessionName", sessionId: "fork", name: "(Fork) Greeting", cwd: beta.cwd, turnForkSupported: true });
    dispatch(h.window, { type: "sessions", activeId: "fork", entries: [{ id: "fork", cwd: beta.cwd, displayName: "(Fork) Greeting" }], dots: {} });
    dispatch(h.window, { type: "setBusy", value: false });
    expect(h.doc.getElementById("new-project-btn")?.hidden ?? true).toBe(true);
    dispatch(h.window, { type: "session", sessionId: "fresh", provider: "agy", models: [] });
    dispatch(h.window, { type: "sessionName", sessionId: "fresh", name: "New session", cwd: beta.cwd, newChat: true });
    dispatch(h.window, { type: "sessions", activeId: "fresh", entries: [{ id: "fresh", cwd: beta.cwd }], dots: {} });
    expect(h.doc.getElementById("new-project-btn")!.hidden).toBe(false);
  });

  it("keeps the picker without an open conversation on a capable host", () => {
    const h = boot({ caps: { newSessionInProject: true } });
    click(h.window, trigger(h.doc));
    expect(labels(h.doc)).toEqual(["Beta", "Alpha", "Offline"]);
    expect(controls(h)).toEqual([]);
  });

  it.each(["desktop", "phone", "browser"] as const)("signals row opens and New picker selections in both views on %s", (surface) => {
    for (const view of ["projects", "recent"] as const) {
      const h = boot({ surface, caps: { ...capabilities, railInteractionTelemetry: true, recentSessionSearch: true } });
      const entry = { id: "history", cwd: beta.cwd, displayName: "Matching conversation", updatedAt: Date.now() };
      dispatch(h.window, { type: "sessions", entries: [entry], dots: {} });
      dispatch(h.window, { type: "recentSessions", entries: [entry], dots: {} });
      click(h.window, h.doc.getElementById(`rail-tab-${view}`)!);
      const reports = () => h.posted.filter(({ type }) => type === "railInteraction");
      expect(reports()).toEqual([]);
      click(h.window, h.doc.querySelector(".rail-session[data-session-id='history']")!);
      const context = view === "recent" ? { view, recentFiltered: false } : { view };
      expect(reports()).toEqual([{ type: "railInteraction", action: "open", ...context }]);
      expect(h.posted.some((m) => m.type === "resumeSession" && m.id === entry.id)).toBe(true);

      const search = h.doc.getElementById("rail-search") as HTMLInputElement;
      search.value = "private search";
      search.dispatchEvent(new h.window.Event("input", { bubbles: true }));
      click(h.window, trigger(h.doc));
      expect(reports()).toHaveLength(1);
      click(h.window, items(h.doc).find((item) => item.querySelector(".rail-menu-label")?.textContent === "Alpha")!);
      expect(controls(h).some((m) => m.type === "selectRepo" && m.cwd === alpha.cwd)).toBe(true);
      h.catalog(alpha.cwd);
      expect(reports()).toEqual([
        { type: "railInteraction", action: "open", ...context },
        { type: "railInteraction", action: "new", ...(view === "recent" ? { view, recentFiltered: true } : { view }) },
      ]);
    }
  });

  it("uses the same New pickup with an older host and never sends it an unknown analytics frame", () => {
    const h = boot({ surface: "phone", entries: [beta] });
    click(h.window, trigger(h.doc));
    expect(controls(h)).toEqual([expect.objectContaining({ type: "newSession" })]);
    expect(h.posted.some(({ type }) => type === "railInteraction")).toBe(false);
  });

  it("keeps the active project first, then orders by chat activity and starts in the first match", () => {
    const gamma = { cwd: "/work/gamma", label: "Gamma", available: true };
    const h = boot({ surface: "desktop", entries: [alpha, beta, gamma] });
    for (const [repo, updatedAt] of [[alpha, 100], [gamma, 200]] as const) {
      dispatch(h.window, { type: "repoSessions", cwd: repo.cwd, dots: {}, entries: [{
        id: repo.label, cwd: repo.cwd, displayName: "Latest chat", updatedAt,
      }] });
    }
    click(h.window, trigger(h.doc));
    expect(labels(h.doc).slice(0, 3)).toEqual(["Beta", "Gamma", "Alpha"]);
    const input = h.doc.querySelector<HTMLInputElement>('.rail-project-filter')!;
    expect(h.doc.activeElement).toBe(input);
    input.value = "  GA  ";
    input.dispatchEvent(new h.window.Event("input", { bubbles: true }));
    expect(items(h.doc).filter((button) => !button.hidden).map((button) => button.querySelector(".rail-menu-label")?.textContent)).toEqual(["Gamma"]);
    press(h, "Enter");
    expect(controls(h)).toEqual([{ type: "selectRepo", cwd: gamma.cwd }]);
    h.catalog(gamma.cwd);
    expect(controls(h).map(({ type }) => type)).toEqual(["selectRepo", "newSession"]);
  });

  it.each(["desktop", "phone", "browser"] as const)("shows the button above both tabs on %s", (surface) => {
    const h = boot({ surface });
    dispatch(h.window, { type: "recentSessions", entries: [], dots: {} });
    expect(h.doc.querySelector(".rail-new-session + [role=tablist]")).not.toBeNull();
    for (const view of ["projects", "recent"]) {
      click(h.window, h.doc.getElementById(`rail-tab-${view}`)!);
      expect(h.doc.querySelectorAll(".rail-new-session")).toHaveLength(1);
      expect(trigger(h.doc).textContent).toBe("New session");
    }
  });

  it("keeps the VS Code chat's existing New", () => {
    const h = boot({ surface: "vscode" });
    expect(trigger(h.doc)).toBeNull();
    expect(h.doc.getElementById("new-btn")).not.toBeNull();
  });

  it("focuses the last-used project, shows its mark, and starts there on Enter", () => {
    const h = boot({ active: beta.cwd, selected: alpha.cwd });
    click(h.window, trigger(h.doc));
    expect(labels(h.doc).slice(0, 3)).toEqual(["Beta", "Alpha", "Offline"]);
    const [first, , unavailable] = items(h.doc);
    expect(first.querySelector('.rail-twisty[data-repo-color="blue"] svg')).not.toBeNull();
    expect(first.querySelector(".rail-menu-enter")?.textContent).toBe("Enter");
    expect(h.doc.activeElement).toBe(first);
    expect(unavailable.disabled).toBe(true);
    press(h, "Enter");
    expect(h.doc.body.classList.contains("rail-open")).toBe(false);
    expect(controls(h)).toEqual([{ type: "selectRepo", cwd: beta.cwd }]);
    expect(h.bridgeIntents).toEqual([beta.cwd]);
    h.catalog(beta.cwd);
    expect(controls(h)).toHaveLength(1); // The relay owns the second leg on a linked page.
  });

  it("closes the phone drawer from a project's own new-session button, like the top button", () => {
    const h = boot({ active: beta.cwd, selected: beta.cwd });
    const own = (title: string) => h.doc.querySelector<HTMLButtonElement>(`.rail-action-btn[title="${title}"]`)!;
    click(h.window, own("New session here"));
    expect(h.doc.body.classList.contains("rail-open")).toBe(false);
    expect(controls(h).map(({ type }) => type)).toEqual(["newSession"]);
    h.doc.body.classList.add("rail-open");
    h.posted.length = 0;
    click(h.window, own("Switch to this project and start a new session"));
    expect(h.doc.body.classList.contains("rail-open")).toBe(false);
    expect(controls(h)).toEqual([{ type: "selectRepo", cwd: alpha.cwd }]);
    expect(h.bridgeIntents).toEqual([alpha.cwd]);
  });

  it("moves with arrows and returns to the live trigger on Escape", () => {
    const h = boot();
    click(h.window, trigger(h.doc));
    expect(trigger(h.doc).getAttribute("aria-expanded")).toBe("true");
    press(h, "ArrowDown");
    expect(h.doc.activeElement).toBe(items(h.doc)[1]);
    press(h, "ArrowDown");
    expect(h.doc.activeElement).toBe(items(h.doc)[3]);
    h.catalog();
    press(h, "ArrowUp");
    expect(h.doc.activeElement).toBe(items(h.doc)[1]);
    press(h, "Escape");
    expect(h.doc.body.classList.contains("rail-open")).toBe(true);
    expect(h.doc.activeElement).toBe(trigger(h.doc));
    expect(trigger(h.doc).getAttribute("aria-expanded")).toBe("false");
    expect(items(h.doc)).toEqual([]);
    expect(controls(h)).toEqual([]);
  });

  it("skips the picker with one project", () => {
    const h = boot({ entries: [alpha], selected: alpha.cwd });
    click(h.window, trigger(h.doc));
    expect(items(h.doc)).toEqual([]);
    expect(controls(h)).toEqual([expect.objectContaining({ type: "newSession" })]);
  });

  it("keeps the existing Where chip in a chat started from the picker", () => {
    const h = boot({ surface: "desktop" });
    click(h.window, trigger(h.doc));
    press(h, "Enter");
    expect(controls(h).map(({ type }) => type)).toEqual(["newSession"]);
    dispatch(h.window, { type: "clearMessages" });
    dispatch(h.window, { type: "session", sessionId: "fresh", provider: "codex", models: [] });
    dispatch(h.window, { type: "sessionName", sessionId: "fresh", name: "New session", cwd: beta.cwd });
    dispatch(h.window, { type: "sessions", activeId: "fresh", entries: [{ id: "fresh", cwd: beta.cwd }], dots: {} });
    dispatch(h.window, { type: "setBusy", value: false });
    dispatch(h.window, { type: "desktopWorktreeState", state: "options", sessionId: "fresh", canChoose: true, where: "project" });
    const chip = h.doc.querySelector<HTMLButtonElement>("#where-btn")!;
    expect(chip.hidden).toBe(false);
    expect(chip.textContent).toBe("Project folder");
  });

  it("starts in another desktop project through the same handshake as row New", () => {
    const from = (picker: boolean) => {
      const h = boot({ surface: "desktop" });
      if (picker) {
        click(h.window, trigger(h.doc));
        click(h.window, items(h.doc)[1]);
      } else {
        click(h.window, h.doc.querySelector('.rail-repo-head[title="/work/alpha"] button[title^="Switch to"]')!);
      }
      expect(controls(h)).toEqual([{ type: "selectRepo", cwd: alpha.cwd }]);
      h.catalog(alpha.cwd);
      h.catalog(alpha.cwd);
      expect(controls(h).map(({ type }) => type)).toEqual(["selectRepo", "newSession"]);
    };
    from(true);
    from(false);
  });

  it.each(["desktop", "phone", "browser"] as const)("offers the advertised add options on %s", (surface) => {
    const h = boot({ surface });
    click(h.window, trigger(h.doc));
    expect([...h.doc.querySelectorAll(".rail-menu-heading")].map((el) => el.textContent)).toEqual(["Start in", "Or add a project"]);
    expect(h.doc.querySelector(surface === "phone" ? '.rail-touch-page [role="separator"]' : '.rail-menu [role="separator"]')).not.toBeNull();
    expect(labels(h.doc).slice(3)).toEqual(surface === "desktop"
      ? ["Clone from GitHub", "New project", "Import a folder"]
      : ["Clone from GitHub", "New project"]);
  });

  it("uses only existing project messages against an older host", () => {
    const h = boot({ caps: { addProjectFolder: true } });
    click(h.window, trigger(h.doc));
    expect(labels(h.doc)).toEqual(["Beta", "Alpha", "Offline"]);
    expect(h.doc.querySelector('.rail-menu [role="separator"]')).toBeNull();
    press(h, "Enter");
    expect(controls(h)).toEqual([{ type: "newSession", draftId: expect.any(String) }]);
  });

  it("lets a phone filter an older host's projects without focusing the input on open", () => {
    const h = boot({ caps: {} });
    click(h.window, trigger(h.doc));
    const input = h.doc.querySelector<HTMLInputElement>(".rail-project-filter")!;
    expect(h.doc.activeElement).not.toBe(input);
    input.focus();
    input.value = "missing";
    input.dispatchEvent(new h.window.Event("input", { bubbles: true }));
    h.window.dispatchEvent(new h.window.Event("resize"));
    expect(h.doc.activeElement).toBe(input);
    expect(h.doc.querySelector(".rail-project-choices [role=status]:not([hidden])")?.textContent).toBe("No matches.");
    press(h, "Enter");
    expect(controls(h)).toEqual([]);
    input.value = "/work/alpha";
    input.dispatchEvent(new h.window.Event("input", { bubbles: true }));
    press(h, "Enter");
    expect(controls(h)).toEqual([{ type: "selectRepo", cwd: alpha.cwd }]);
  });

  it("can add a first project and never starts a projectless chat", () => {
    const h = boot({ entries: [], selected: "" });
    click(h.window, trigger(h.doc));
    expect(labels(h.doc)).toEqual(["Clone from GitHub", "New project"]);
    expect(h.doc.querySelector(".rail-menu-heading")?.textContent).toBe("Or add a project");
    expect(controls(h)).toEqual([]);
  });

  it.each(["desktop", "phone"] as const)("opens the existing forms on %s and scopes the desktop request to New", (surface) => {
    const h = boot({ surface });
    click(h.window, trigger(h.doc));
    click(h.window, items(h.doc)[3]);
    expect(h.doc.querySelector<HTMLFormElement>(".add-project-form")?.dataset.kind).toBe("clone");
    expect(h.doc.querySelector(".add-project-form")?.textContent).toContain("Sign in to list private repositories");
    press(h, "Escape");
    click(h.window, trigger(h.doc));
    click(h.window, items(h.doc)[4]);
    const input = h.doc.querySelector<HTMLInputElement>(".add-project-input")!;
    input.value = "New folder";
    input.dispatchEvent(new h.window.Event("input", { bubbles: true }));
    click(h.window, h.doc.querySelector(".add-project-primary")!);
    expect(controls(h)).toEqual([surface === "desktop"
      ? { type: "createProject", name: "New folder", openSession: true }
      : { type: "createProject", name: "New folder" }]);
    if (surface === "phone") expect(h.doc.body.classList.contains("rail-open")).toBe(true);
    dispatch(h.window, { type: "projectSetup", done: true });
    expect(h.doc.querySelector(".add-project-form")).toBeNull();
    expect(h.doc.body.classList.contains("rail-open")).toBe(false);
  });

  it("scopes the desktop native picker request to New", () => {
    const h = boot({ surface: "desktop" });
    click(h.window, trigger(h.doc));
    click(h.window, items(h.doc)[5]);
    expect(controls(h)).toEqual([{ type: "addProjectFolder", openSession: true }]);
    click(h.window, h.doc.querySelector(".rail-add-project-wide:not(.rail-new-session)")!);
    click(h.window, items(h.doc)[2]);
    expect(controls(h)[1]).toEqual({ type: "addProjectFolder" });
  });
});
