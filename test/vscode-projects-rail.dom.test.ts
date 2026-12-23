/**
 * DOM tests for the VS Code primary-side-bar projects rail (media/projects-rail.js).
 * Separate from test/projects-rail.dom.test.ts, which drives the chat.js rail mount.
 */
import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { Window } from "happy-dom";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { INTERNAL_PROVIDERS, supportsHistoryDeletion } from "../src/acp-backend";

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
const railSrc = read("../media/projects-rail.js");
// The rail webview loads these before projects-rail.js (see sidebar.ts). Eval
// them here too, or every test would exercise the no-marks fallback path
// instead of what ships.
const marksSrc = read("../media/repo-icons.js");
const pickerSrc = read("../media/repo-icon-picker.js");

interface Posted {
  type: string;
  [k: string]: unknown;
}

function bootRail() {
  const posted: Posted[] = [];
  const window = new Window({ url: "https://example.test/" });
  const doc = window.document;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (window as any).acquireVsCodeApi = () => ({
    postMessage: (m: Posted) => {
      posted.push(m);
    },
    getState: () => ({}),
    setState: () => {},
  });
  // confirm for destructive menu items in tests that do not exercise them
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (window as any).confirm = () => true;
  doc.body.innerHTML = `
    <aside id="projects-rail" class="projects-rail" aria-label="Projects">
      <div class="rail-search-wrap">
        <input id="rail-search" class="rail-search" type="search" />
      </div>
      <div id="rail-scroll" class="rail-scroll"></div>
    </aside>
  `;
  window.eval(marksSrc);
  window.eval(read("../media/webview-helpers.js"));
  window.eval(pickerSrc);
  window.eval(railSrc);
  return { window, doc, posted };
}

const repos = [
  { cwd: "/work/alpha", label: "alpha", available: true, updatedAt: 30 },
  { cwd: "/work/beta", label: "beta", available: true, updatedAt: 10 },
  { cwd: "/work/gamma", label: "gamma", available: true, updatedAt: 20 },
];

const row = (id: string, cwd: string, name: string, updatedAt = 1) =>
  ({ id, cwd, displayName: name, rawSummary: "", updatedAt, createdAt: 1, numMessages: 2 });

describe("phone handoff from the separate Projects webview", () => {
  it("names the selected worktree conversation and its project without resuming it", () => {
    const { window, doc, posted } = bootRail();
    const api = railApi(window);
    loadCatalog(api);
    api.onMessage({ type: "sessions", entries: [row("other", "/work/tree", "Other chat")], activeId: null, dots: {}, offset: 0, total: 1, hasMore: false, query: "" });
    const target = doc.querySelector('.rail-session[data-session-id="other"]')!;
    const actionButton = target.querySelector('[title="Session actions"]') as any;
    actionButton.click();
    const action = [...doc.querySelectorAll("button")].find((el) => el.textContent === "Continue on phone…") as any;
    expect(action).toBeTruthy();
    action.click();
    expect(posted).toContainEqual({ type: "showRemoteHandoff", source: "projects", sessionId: "other", repoCwd: "/work/alpha" });
    expect(posted.some((m) => m.type === "resumeSession")).toBe(false);
  });
});

function sectionTitles(doc: Document): string[] {
  return [...doc.querySelectorAll(".rail-head")].map((e) => (e.textContent || "").trim());
}

function repoLabels(doc: Document): string[] {
  return [...doc.querySelectorAll(".rail-repo-label")].map((e) => e.textContent || "");
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function railApi(window: any) {
  return window.__grokProjectsRail as {
    state: Record<string, unknown>;
    onMessage: (msg: unknown) => void;
    colorSupported: () => boolean;
  };
}

function loadCatalog(
  api: ReturnType<typeof railApi>,
  selectedCwd = "/work/alpha",
  catalog: typeof repos = repos,
) {
  api.onMessage({
    type: "repos",
    entries: catalog,
    selectedCwd,
    activeCwd: selectedCwd,
  });
}

function loadSessions(
  api: ReturnType<typeof railApi>,
  entries: ReturnType<typeof row>[],
  activeId: string | null = null,
) {
  api.onMessage({
    type: "sessions",
    entries,
    activeId,
    dots: {},
    offset: 0,
    total: entries.length,
    hasMore: false,
    nextOffset: entries.length,
    query: "",
  });
}

describe("Open to the side", () => {
  it("shows one current destination and marks other open conversations without changing their dots", () => {
    const { window, doc } = bootRail();
    const api = railApi(window);
    loadCatalog(api);
    api.onMessage({ type: "conversationEditorAvailable" });
    loadSessions(api, ["sidebar", "editor", "covered", "closed"].map(id => row(id, "/work/alpha", id)), "sidebar");
    api.onMessage({ type: "sessionDot", id: "covered", dot: "unread" });
    api.onMessage({
      type: "projectsRailChatTarget", editor: true, sessionId: "editor",
      openSessionIds: ["sidebar", "editor", "covered"],
    });

    const ids = (selector: string) => [...doc.querySelectorAll(`.rail-session${selector}`)].map(row => row.getAttribute("data-session-id"));
    expect(ids('.active[aria-current="true"]')).toEqual(["editor"]);
    expect(ids('.open[aria-description="Open in another chat"]').sort()).toEqual(["covered", "sidebar"]);
    expect(doc.querySelector('[data-session-dot="covered"]')?.getAttribute("data-dot")).toBe("unread");

    api.onMessage({
      type: "projectsRailChatTarget", editor: false, sessionId: "sidebar", openSessionIds: ["sidebar", "editor"],
    });
    expect(ids(".active")).toEqual(["sidebar"]);
    expect(ids(".open")).toEqual(["editor"]);
  });

  it("lets an explicit sidebar destination reveal its already-selected conversation", () => {
    const { window, doc, posted } = bootRail();
    const api = railApi(window);
    loadCatalog(api);
    loadSessions(api, [row("a", "/work/alpha", "Conversation A")], "a");
    api.onMessage({ type: "projectsRailChatTarget", editor: false, sessionId: "a", openSessionIds: ["a"], revealActive: true });
    doc.querySelector<HTMLElement>('.rail-session[data-session-id="a"]')!.click();
    expect(posted).toContainEqual({ type: "resumeSession", id: "a", cwd: "/work/alpha", claim: true });
  });

  it.each(["click", "Ctrl-click", "Cmd-click", "middle-click", "project menu"])("routes a project's New action via %s", (gesture) => {
    const { window, doc, posted } = bootRail();
    const api = railApi(window);
    loadCatalog(api);
    api.onMessage({ type: "conversationEditorAvailable" });
    loadSessions(api, [row("a", "/work/alpha", "Conversation A")]);
    const project = doc.querySelector('section[data-cwd="/work/alpha"]')!;
    const add = project.querySelector<HTMLButtonElement>('[title="New session"]')!;
    if (gesture === "project menu") {
      project.querySelector<HTMLButtonElement>('[title="Project actions"]')!.click();
      const item = [...doc.querySelectorAll("button")].find(button => button.textContent === "New session to the side");
      expect(item).toBeDefined();
      item!.click();
    } else {
      add.dispatchEvent(new window.MouseEvent(gesture === "middle-click" ? "auxclick" : "click", {
        bubbles: true, cancelable: true, button: gesture === "middle-click" ? 1 : 0,
        ctrlKey: gesture === "Ctrl-click", metaKey: gesture === "Cmd-click",
      }));
    }
    const type = gesture === "click" ? "newSession" : "newConversationBeside";
    expect(posted.filter(message => message.type === "newSession" || message.type === "newConversationBeside"))
      .toEqual([{ type, cwd: "/work/alpha" }]);
  });

  it.each(["menu", "context menu", "Ctrl-click", "Cmd-click", "middle-click"])("opens the active row using %s", (gesture) => {
    const { window, doc, posted } = bootRail();
    window.matchMedia = (() => ({ matches: true })) as typeof window.matchMedia;
    const api = railApi(window);
    loadCatalog(api);
    api.onMessage({ type: "conversationEditorAvailable" });
    loadSessions(api, [row("a", "/work/alpha", "Conversation A")], "a");
    const target = doc.querySelector('.rail-session[data-session-id="a"]')!;
    const mouse = (type: string, init: { button?: number; ctrlKey?: boolean; metaKey?: boolean } = {}) =>
      target.dispatchEvent(new window.MouseEvent(type, { bubbles: true, cancelable: true, ...init }));
    switch (gesture) {
      case "menu":
      case "context menu": {
        if (gesture === "menu") target.querySelector<HTMLButtonElement>('[title="Session actions"]')!.click();
        else mouse("contextmenu", { button: 2 });
        const item = [...doc.querySelectorAll("button")].find(button => button.textContent === "Open to the side");
        expect(item).toBeDefined();
        item!.click();
        break;
      }
      case "Ctrl-click": mouse("click", { ctrlKey: true }); break;
      case "Cmd-click": mouse("click", { metaKey: true }); break;
      case "middle-click": mouse("auxclick", { button: 1 }); break;
    }
    expect(posted.filter(message => message.type === "openConversationBeside")).toEqual([
      { type: "openConversationBeside", id: "a", cwd: "/work/alpha" },
    ]);
    expect(posted.some(message => message.type === "resumeSession")).toBe(false);
  });

  it("keeps an older or desktop host's plain click and has no side entry", () => {
    const { window, doc, posted } = bootRail();
    const api = railApi(window);
    loadCatalog(api);
    loadSessions(api, [row("a", "/work/alpha", "Conversation A")]);
    const target = doc.querySelector('.rail-session[data-session-id="a"]')!;
    target.querySelector<HTMLButtonElement>('[title="Session actions"]')!.click();
    expect([...doc.querySelectorAll("button")].some(button => button.textContent === "Open to the side")).toBe(false);
    target.dispatchEvent(new window.MouseEvent("auxclick", { button: 1, bubbles: true }));
    target.dispatchEvent(new window.MouseEvent("click", { ctrlKey: true, bubbles: true }));
    expect(posted.some(message => message.type === "openConversationBeside")).toBe(false);
    expect(posted).toContainEqual({ type: "resumeSession", id: "a", cwd: "/work/alpha", claim: true });
  });
});

it.each(INTERNAL_PROVIDERS)("offers row deletion only when implemented for %s", provider => {
  const { window, doc, posted } = bootRail();
  const api = railApi(window);
  api.onMessage({ type: "providerState", providers: INTERNAL_PROVIDERS.map(id => ({ id, connected: true })) });
  loadCatalog(api);
  loadSessions(api, [{ ...row("s", "/work/alpha", "Conversation"), provider } as any]);
  expect(doc.querySelector(`.rail-session .provider-${provider}`)).not.toBeNull();
  (doc.querySelector('.rail-session .rail-action-btn[title="Session actions"]') as HTMLElement).click();
  const labels = [...doc.querySelectorAll(".rail-menu-item")].map(el => el.textContent?.trim());
  expect(labels.includes("Delete")).toBe(supportsHistoryDeletion(provider));
  expect(posted.some(m => m.type === "deleteSession")).toBe(false);
  window.happyDOM.abort();
});

it.each([false, true])("scopes the rail clear-history confirmation to supported providers (Vibe advertised=%s)", vibe => {
  const { window, doc } = bootRail();
  if (vibe) railApi(window).onMessage({ type: "providerState", providers: [{ id: "vibe", connected: true }] });
  loadCatalog(railApi(window));
  (doc.querySelector('.rail-action-btn[title="Project actions"]') as HTMLElement).click();
  ([...doc.querySelectorAll(".rail-menu-item")].find(el => el.textContent?.trim() === "Clear all history") as HTMLElement).click();
  expect(doc.body.textContent).toContain(vibe ? "Deletes Grok, Codex, Claude, Mistral Vibe conversations for:" : "Deletes Grok, Codex, Claude conversations for:");
  expect(doc.body.textContent).not.toContain("Every conversation in this project is deleted");
  window.happyDOM.abort();
});

/**
 * The contract that makes 95 icons possible: the CHEVRON is the disclosure and
 * the MARK is the identity. Before this the folder was both — open when
 * expanded, closed when not — which is precisely why no other glyph could take
 * its place, since a rocket has no open variant.
 */
it("hides decorative group disclosure icons from assistive technology", () => {
  const { window, doc } = bootRail();
  loadCatalog(railApi(window));
  for (const indicator of doc.querySelectorAll(".rail-head-twisty")) {
    expect.soft(indicator.getAttribute("aria-hidden")).toBe("true");
  }
  window.happyDOM.abort();
});

it("separates the disclosure chevron from the project mark", () => {
  const { window, doc } = bootRail();
  const api = railApi(window);
  loadCatalog(api);
  loadSessions(api, [row("a1", "/work/alpha", "First conversation")]);
  const alpha = () => [...doc.querySelectorAll(".rail-repo")].find(
    (el) => el.querySelector(".rail-repo-label")?.textContent === "alpha",
  )!;
  const mark = () => alpha().querySelector(".rail-twisty svg")!;
  const chevron = () => alpha().querySelector(".rail-chevron svg")!;
  // Filled Material Symbols on their own grid, not the old 24px outline: the
  // fill is what carries enough colour to tell six projects apart.
  expect(mark().getAttribute("viewBox")).toBe("0 -960 960 960");
  expect(mark().getAttribute("fill")).toBe("currentColor");
  const expanded = mark().querySelector("path")?.getAttribute("d");
  // The chevron precedes the mark, and only the chevron changes with the fold.
  const kids = [...alpha().querySelector(".rail-repo-head")!.children].map((e) => e.className);
  expect(kids.indexOf("rail-chevron")).toBeLessThan(kids.indexOf("rail-twisty"));
  const down = chevron().querySelector("path")?.getAttribute("d");
  (alpha().querySelector(".rail-repo-head") as HTMLElement).click();
  expect(alpha().querySelector(".rail-sessions")).toBeNull();
  expect(mark().querySelector("path")?.getAttribute("d")).toBe(expanded);
  expect(chevron().querySelector("path")?.getAttribute("d")).not.toBe(down);
  window.happyDOM.abort();
});

it("draws the project's chosen mark, and falls back to the folder for an id it cannot draw", () => {
  const { window, doc } = bootRail();
  const api = railApi(window);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const marks = (window as any).GrokRepoIcons;
  api.onMessage({
    type: "repos",
    entries: [
      { cwd: "/work/alpha", label: "alpha", available: true, updatedAt: 30, icon: "rocket" },
      { cwd: "/work/beta", label: "beta", available: true, updatedAt: 20, icon: "" },
      // A newer client's id, or one dropped from the curated set. Never an
      // empty box.
      { cwd: "/work/gamma", label: "gamma", available: true, updatedAt: 10, icon: "no_such_mark" },
    ],
    cwd: "/work/alpha",
  });
  const markOf = (label: string) => [...doc.querySelectorAll(".rail-repo")]
    .find((el) => el.querySelector(".rail-repo-label")?.textContent === label)!
    .querySelector(".rail-twisty path")!.getAttribute("d");
  const pathOf = (id: string) => /\sd="([^"]+)"/.exec(marks.svg(id))![1];
  expect(markOf("alpha")).toBe(pathOf("rocket"));
  expect(markOf("beta")).toBe(pathOf(marks.DEFAULT_ID));
  expect(markOf("gamma")).toBe(pathOf(marks.DEFAULT_ID));
  window.happyDOM.abort();
});

it("offers Set icon under Set color, and posts the chosen id", () => {
  const { window, doc, posted } = bootRail();
  const api = railApi(window);
  api.onMessage({
    type: "repos",
    entries: [{ cwd: "/work/alpha", label: "alpha", available: true, updatedAt: 30, color: "", icon: "" }],
    cwd: "/work/alpha",
  });
  const head = doc.querySelector(".rail-repo-head") as HTMLElement;
  (head.querySelector(".rail-menu-btn, .rail-action-btn:last-child") as HTMLElement).click();
  const labels = [...doc.querySelectorAll(".rail-menu-label")].map((e) => (e.textContent || "").trim());
  expect(labels.indexOf("Set icon")).toBe(labels.indexOf("Set color") + 1);
  (([...doc.querySelectorAll(".rail-menu-item")]
    .find((e) => e.querySelector(".rail-menu-label")?.textContent === "Set icon")) as HTMLElement).click();
  const cell = doc.querySelector('.repo-icon-cell[data-icon="rocket"]') as HTMLElement;
  expect(cell).toBeTruthy();
  cell.click();
  expect(posted.filter((m) => m.type === "setRepoIcon")).toEqual([
    { type: "setRepoIcon", cwd: "/work/alpha", icon: "rocket" },
  ]);
  window.happyDOM.abort();
});

it("removes abandoned sessions from selected rows, previews, pins and Recent without changing focus", () => {
  const { window, doc, posted } = bootRail();
  const api = railApi(window);
  loadCatalog(api);
  const empty = { ...row("empty", "/work/alpha", "Abandoned empty"), pinned: true };
  const kept = row("kept", "/work/alpha", "Keep this conversation");
  loadSessions(api, [empty, kept], "kept");
  api.onMessage({ type: "repoSessions", cwd: empty.cwd, entries: [empty, kept], total: 2, dots: {} });
  api.onMessage({ type: "pinnedSessions", entries: [empty], dots: { empty: "idle" } });
  api.onMessage({ type: "recentSessions", entries: [empty, kept], dots: {} });
  posted.length = 0;
  api.onMessage({ type: "sessionRemoved", id: "empty", cwd: empty.cwd });
  api.onMessage({ type: "sessionRemoved", id: "empty", cwd: empty.cwd });
  expect(api.state.currentSessions).toEqual([kept]);
  expect(api.state.pinnedSessions).toEqual([]);
  expect(Object.values(api.state.previews as Record<string, unknown>)).toEqual([{ entries: [kept], total: 1 }]);
  expect(api.state.dots).toEqual({});
  expect(api.state.activeSessionId).toBe("kept");
  expect(api.state.recentSessions).toEqual([kept]);
  expect(doc.querySelectorAll('[data-session-id="empty"]')).toHaveLength(0);
  expect(posted).toEqual([]);
  loadCatalog(api, "/work/beta");
  expect(api.state.recentSessions).toEqual([kept]);
  window.close();
});

describe("a rail rebuild under an open popover", () => {
  const marked = [{ cwd: "/work/alpha", label: "alpha", available: true, updatedAt: 30, color: "", icon: "" }];

  const tick = () => new Promise((r) => setTimeout(r, 0));

  it("leaves the menu alone when the host re-sends sessions", () => {
    // The trigger is not rare and not the rail's own doing: the host re-sends
    // sessions whenever their files change, and another extension writing its
    // transcripts drives that every second or two.
    const { window, doc } = bootRail();
    const api = railApi(window);
    api.onMessage({ type: "repos", entries: marked, cwd: "/work/alpha" });
    expect(openProjectMenu(doc, window, "alpha")).not.toBe(null);
    loadSessions(api, [row("s1", "/work/alpha", "one")]);
    expect(
      doc.querySelector(".rail-menu"),
      "a session refresh closed the menu -- it does that every second or two",
    ).not.toBe(null);
  });

  it("leads back to the project's menu after a color or icon, over a rail that already shows it", async () => {
    const { window, doc, posted } = bootRail();
    const api = railApi(window);
    api.onMessage({ type: "repos", entries: marked, cwd: "/work/alpha" });
    const menu = () => doc.querySelector(".rail-menu") as HTMLElement;
    const value = (label: string) => menuItem(menu(), label)?.querySelector(".rail-menu-value")?.textContent;
    const swatch = (id: string) => doc.querySelector(`.rail-color-picker [data-repo-color="${id}"]`) as HTMLElement;
    const sent = () => posted.filter((p) => p.type === "setRepoColor" || p.type === "setRepoIcon");
    openProjectMenu(doc, window, "alpha");

    menuItem(menu(), "Set color")!.click();
    // A frame held back by the open picker must not wait for the menu as well.
    api.onMessage({ type: "repos", entries: [{ ...marked[0], label: "renamed" }], cwd: "/work/alpha" });
    swatch("blue").click();
    expect(doc.querySelector(".rail-color-picker")).toBe(null);
    expect(value("Set color")).toBe("Blue");
    expect(repoLabels(doc)).toEqual(["renamed"]);
    expect(doc.querySelector(".rail-twisty")?.getAttribute("data-repo-color")).toBe("blue");

    menuItem(menu(), "Set icon")!.click();
    (doc.querySelector('.repo-icon-cell[data-icon="cloud"]') as HTMLElement).click();
    expect(doc.querySelector(".repo-icon-picker")).toBe(null);
    expect(value("Set icon")).toBe("Cloud");
    const both = [
      { type: "setRepoColor", cwd: "/work/alpha", color: "blue" },
      { type: "setRepoIcon", cwd: "/work/alpha", icon: "cloud" },
    ];
    expect(sent()).toEqual(both);

    // The current choice writes nothing and leads back as well.
    menuItem(menu(), "Set color")!.click();
    swatch("blue").click();
    expect(value("Set color")).toBe("Blue");
    menuItem(menu(), "Set icon")!.click();
    (doc.querySelector('.repo-icon-cell[data-icon="cloud"]') as HTMLElement).click();
    expect(value("Set icon")).toBe("Cloud");
    expect(sent()).toEqual(both);

    // Escape in a picker is still the way out.
    menuItem(menu(), "Set color")!.click();
    doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as any);
    await tick();
    expect(menu()).toBe(null);
    expect(doc.querySelector(".rail-color-picker")).toBe(null);
    window.happyDOM.abort();
  });

  it("holds the icon picker up, then lands the frame it deferred", async () => {
    // A rename is the observable here because it is unconditional: a project
    // row is always drawn, where a session row needs its project expanded and
    // would make "nothing changed" pass for the wrong reason.
    const { window, doc } = bootRail();
    const api = railApi(window);
    api.onMessage({ type: "repos", entries: marked, cwd: "/work/alpha" });
    const menu = openProjectMenu(doc, window, "alpha");
    (menuItem(menu, "Set icon") as HTMLElement).click();
    expect(doc.querySelector(".repo-icon-picker")).not.toBe(null);

    api.onMessage({
      type: "repos",
      entries: [{ ...marked[0], label: "renamed" }],
      cwd: "/work/alpha",
    });
    expect(doc.querySelector(".repo-icon-picker"), "a refresh closed the picker").not.toBe(null);
    // Deferred, not dropped.
    expect(repoLabels(doc)).toEqual(["alpha"]);

    // Closing it is what lets the frame through, and the frame that lands is
    // the newest state rather than the one that was held.
    (doc.querySelector('.repo-icon-cell[data-icon="rocket"]') as HTMLElement).click();
    await tick();
    expect(doc.querySelector(".repo-icon-picker")).toBe(null);
    expect(
      repoLabels(doc),
      "the deferred frame never landed -- the rail is frozen",
    ).toEqual(["renamed"]);
  });
});

function openProjectMenu(doc: Document, window: Window, repoLabel: string) {
  const labels = [...doc.querySelectorAll(".rail-repo-label")];
  const labelEl = labels.find((e) => e.textContent === repoLabel);
  expect(labelEl).toBeTruthy();
  const head = labelEl!.closest(".rail-repo-head") as HTMLElement;
  const btns = [...head.querySelectorAll(".rail-action-btn")] as HTMLElement[];
  // Last action is the ⋯ menu (current project may also have +).
  const menuBtn = btns[btns.length - 1];
  menuBtn.click();
  return doc.querySelector(".rail-menu") as HTMLElement;
}

function menuItem(menu: Element, label: string) {
  return [...menu.querySelectorAll(".rail-menu-item")].find(
    (b) => (b.textContent || "").includes(label),
  ) as HTMLElement | undefined;
}

it("keeps old hosts without archive fields in Projects even after previews arrive", () => {
  const { window, doc } = bootRail();
  const api = railApi(window);
  const catalog = ["alpha", "beta", "gamma", "delta", "epsilon"].map((label) => ({
    cwd: `/work/${label}`, label, available: true, updatedAt: 1,
  }));
  loadCatalog(api, "/work/alpha", catalog);
  for (const repo of catalog) {
    api.onMessage({ type: "repoSessions", cwd: repo.cwd, entries: [row(repo.label, repo.cwd, repo.label)], total: 1, dots: {} });
  }
  expect(sectionTitles(doc)).not.toContain("Project Archive");
  expect(repoLabels(doc)).toEqual(expect.arrayContaining(catalog.map((r) => r.label)));
  expect(menuItem(openProjectMenu(doc, window, "epsilon"), "Archive project")).toBeUndefined();
  window.close();
});

describe("VS Code projects rail renderer", () => {
  let h: ReturnType<typeof bootRail>;

  beforeEach(() => {
    h = bootRail();
  });

  afterEach(() => {
    h.window.close();
  });

  it("posts ready on boot", () => {
    expect(h.posted.some((p) => p.type === "ready")).toBe(true);
  });

  it("renders one Projects group with the open folder first", () => {
    const { window, doc } = h;
    const api = railApi(window);
    loadCatalog(api, "/work/beta");
    loadSessions(api, [row("b1", "/work/beta", "beta chat")]);
    api.onMessage({
      type: "repoSessions",
      cwd: "/work/alpha",
      entries: [row("a1", "/work/alpha", "alpha chat")],
      dots: {},
      total: 1,
    });
    api.onMessage({
      type: "repoSessions",
      cwd: "/work/gamma",
      entries: [row("g1", "/work/gamma", "gamma chat")],
      dots: {},
      total: 1,
    });

    expect(sectionTitles(doc)).toEqual(["Projects"]);
    const projects = doc.querySelector(".rail-projects");
    expect(
      [...(projects?.querySelectorAll(".rail-repo-label") || [])].map((e) => e.textContent),
    ).toEqual(["beta", "alpha", "gamma"]);
    expect(projects?.querySelector(".rail-current-tag")?.textContent).toBe("Your IDE");
    expect(repoLabels(doc)).toEqual(["beta", "alpha", "gamma"]);
  });

  it("clicking a conversation in another project posts resumeSession directly and reports the Projects click", () => {
    const { window, doc, posted } = h;
    const api = railApi(window);
    loadCatalog(api, "/work/alpha");
    loadSessions(api, [row("a1", "/work/alpha", "here")]);
    api.onMessage({
      type: "repoSessions",
      cwd: "/work/gamma",
      entries: [row("g1", "/work/gamma", "other chat")],
      dots: {},
      total: 1,
    });

    posted.length = 0;

    const otherName = [...doc.querySelectorAll(".rail-session-name")].find(
      (e) => e.textContent === "other chat",
    ) as HTMLElement | undefined;
    expect(otherName).toBeTruthy();
    const rowEl = otherName!.closest(".rail-session") as HTMLElement;
    rowEl.click();

    expect(posted).toEqual([
      { type: "railInteraction", action: "open", view: "projects" },
      { type: "resumeSession", id: "g1", cwd: "/work/gamma", claim: true },
    ]);
    expect(posted.some((p) => p.type === "selectRepo")).toBe(false);
  });

  it("selects duplicate-titled New session rows by id and drops an empty-id entry", () => {
    const { window, doc, posted } = h;
    const api = railApi(window);
    loadCatalog(api, "/work/alpha");
    loadSessions(api, [
      row("", "/work/alpha", "New session", 12),
      row("live-a", "/work/alpha", "New session", 11),
      row("live-b", "/work/alpha", "New session", 10),
    ], "live-a");
    const projectRows = [...doc.querySelectorAll(".rail-projects .rail-session")] as HTMLElement[];
    expect(projectRows.map((el) => el.dataset.sessionId)).toEqual(["live-a", "live-b"]);
    posted.length = 0;
    projectRows[1].click();
    expect(posted).toEqual([
      { type: "railInteraction", action: "open", view: "projects" },
      { type: "resumeSession", id: "live-b", cwd: "/work/alpha", claim: true },
    ]);
  });

  it("highlights the clicked conversation immediately, before the host answers", () => {
    // The desktop rail shares a document with the chat, so its click can move
    // the highlight and be right. Here the rail is a separate webview and the
    // highlight waited on a round-trip through the extension host, which reads
    // as a dead click.
    const { window, doc } = h;
    const api = railApi(window);
    loadCatalog(api, "/work/alpha");
    loadSessions(api, [row("a1", "/work/alpha", "here"), row("a2", "/work/alpha", "there")], "a1");

    const target = [...doc.querySelectorAll(".rail-session")].find(
      (e) => e.querySelector(".rail-session-name")?.textContent === "there",
    ) as HTMLElement;
    target.click();

    const active = [...doc.querySelectorAll(".rail-session.active")];
    expect(active.length).toBeGreaterThan(0);
    expect(
      active.every((e) => e.querySelector(".rail-session-name")?.textContent === "there"),
      "the clicked row is the highlighted one",
    ).toBe(true);
  });

  it("ignores an activeId for a different conversation while a resume is in flight", () => {
    // A `sessions` frame already on the wire when the click happened names the
    // OLD conversation. Applying it would snap the highlight back and read as
    // the click being undone.
    const { window, doc } = h;
    const api = railApi(window);
    loadCatalog(api, "/work/alpha");
    loadSessions(api, [row("a1", "/work/alpha", "here"), row("a2", "/work/alpha", "there")], "a1");

    const target = [...doc.querySelectorAll(".rail-session")].find(
      (e) => e.querySelector(".rail-session-name")?.textContent === "there",
    ) as HTMLElement;
    target.click();

    loadSessions(api, [row("a1", "/work/alpha", "here"), row("a2", "/work/alpha", "there")], "a1");
    expect(
      doc.querySelector(".rail-session.active .rail-session-name")?.textContent,
      "stale frame must not undo the click",
    ).toBe("there");

    // The host's real answer lands and is applied.
    api.onMessage({ type: "session", sessionId: "a2" });
    expect(doc.querySelector(".rail-session.active .rail-session-name")?.textContent).toBe("there");
  });

  it("lets a NEW session identify itself even while a resume is pending", () => {
    // The in-flight rule is right for a frame already on the wire and wrong the
    // moment the user asks for something else: a resume that never lands would
    // otherwise silence the identity of a conversation created after it, and
    // then the timer would put the old highlight back.
    const { window, doc } = h;
    const api = railApi(window);
    loadCatalog(api, "/work/alpha");
    loadSessions(api, [row("a1", "/work/alpha", "here"), row("a2", "/work/alpha", "there")], "a1");

    const target = [...doc.querySelectorAll(".rail-session")].find(
      (e) => e.querySelector(".rail-session-name")?.textContent === "there",
    ) as HTMLElement;
    target.click(); // resume a2 — suppose the host never answers

    const plus = [...doc.querySelectorAll('.rail-action-btn[title="New session"]')][0] as HTMLButtonElement;
    expect(plus, "the rail offers New session per project").toBeTruthy();
    plus.click();

    // The host's answer for the BRAND NEW conversation must be applied.
    api.onMessage({
      type: "sessions",
      entries: [
        row("a1", "/work/alpha", "here"),
        row("a2", "/work/alpha", "there"),
        row("a3", "/work/alpha", "brand new"),
      ],
      activeId: "a3",
      dots: {},
      offset: 0,
      total: 3,
      hasMore: false,
    });
    expect(doc.querySelector(".rail-session.active .rail-session-name")?.textContent).toBe(
      "brand new",
    );
  });

  it("re-asks the host for everything when the rail becomes visible again", () => {
    // Recent ranks by the session file's mtime, which moves whenever a turn
    // finishes anywhere — including turns driven from a phone this view never
    // sees. A rail restored after being hidden is showing a stale order.
    const { window, doc, posted } = h;
    const api = railApi(window);
    loadCatalog(api, "/work/alpha");

    posted.length = 0;
    Object.defineProperty(doc, "visibilityState", { value: "visible", configurable: true });
    doc.dispatchEvent(new window.Event("visibilitychange"));
    expect(posted.some((p) => p.type === "ready")).toBe(true);

    posted.length = 0;
    Object.defineProperty(doc, "visibilityState", { value: "hidden", configurable: true });
    doc.dispatchEvent(new window.Event("visibilitychange"));
    expect(posted, "a hidden view must not ask every project to rescan").toEqual([]);
  });

  it("requests listRepoSessions for other projects only", () => {
    const { window, posted } = h;
    const api = railApi(window);
    loadCatalog(api, "/work/alpha");
    const previews = posted.filter((p) => p.type === "listRepoSessions");
    expect(previews.map((p) => p.cwd).sort()).toEqual(["/work/beta", "/work/gamma"]);
    expect(previews.every((p) => p.cwd !== "/work/alpha")).toBe(true);
  });

  it("does not re-read every project on a repeated catalog push", () => {
    // `postRepoCatalog()` has 26 call sites and most push an UNCHANGED catalog
    // because a selection or a pin moved. Each preview is a session-index pass
    // per project on the host, so re-asking on every push is the whole cost.
    const { window, posted } = h;
    const api = railApi(window);
    loadCatalog(api, "/work/alpha");
    expect(posted.filter((p) => p.type === "listRepoSessions")).toHaveLength(2);

    posted.length = 0;
    loadCatalog(api, "/work/alpha");
    loadCatalog(api, "/work/alpha");
    expect(
      posted.filter((p) => p.type === "listRepoSessions"),
      "an unchanged catalog must not make every other project rescan",
    ).toEqual([]);
  });

  it("asks a project that is new to the catalog, without re-asking the rest", () => {
    const { window, posted } = h;
    const api = railApi(window);
    loadCatalog(api, "/work/alpha");

    posted.length = 0;
    loadCatalog(api, "/work/alpha", [
      ...repos,
      { cwd: "/work/delta", label: "delta", available: true, updatedAt: 5 },
    ]);
    expect(posted.filter((p) => p.type === "listRepoSessions").map((p) => p.cwd)).toEqual([
      "/work/delta",
    ]);
  });

  it("re-reads every project when the rail comes back into view", () => {
    // The counterweight to the two tests above: caching must not defeat the
    // refresh that exists because Recent's order moves when a phone drives a
    // turn this view never sees.
    const { window, doc, posted } = h;
    const api = railApi(window);
    loadCatalog(api, "/work/alpha");

    posted.length = 0;
    Object.defineProperty(doc, "visibilityState", { value: "visible", configurable: true });
    doc.dispatchEvent(new window.Event("visibilitychange"));
    // `ready` makes the host re-push the catalog; that push must now re-probe.
    loadCatalog(api, "/work/alpha");
    expect(
      posted.filter((p) => p.type === "listRepoSessions").map((p) => p.cwd).sort(),
    ).toEqual(["/work/beta", "/work/gamma"]);
  });

  it("forgets a project that has left the catalog", () => {
    const { window, doc, posted } = h;
    const api = railApi(window);
    loadCatalog(api, "/work/alpha");
    api.onMessage({
      type: "repoSessions",
      cwd: "/work/gamma",
      entries: [row("g1", "/work/gamma", "gone with it", 99)],
      total: 1,
    });
    expect(doc.querySelector('[data-session-id="g1"]')).toBeTruthy();

    posted.length = 0;
    loadCatalog(api, "/work/alpha", repos.filter((r) => r.cwd !== "/work/gamma"));
    expect(doc.querySelector('[data-session-id="g1"]')).toBeNull();
  });

  describe("Pinned", () => {
    it("updates pinning immediately and ignores acknowledgements of superseded clicks", () => {
      const { window, doc, posted } = h;
      const api = railApi(window);
      loadCatalog(api, "/work/alpha");
      const a = row("a1", "/work/alpha", "here", 10);
      loadSessions(api, [a]);
      api.onMessage({ type: "pinnedSessions", entries: [], dots: {}, pinRequests: true });
      const pinFromMenu = (selector: string, label: string) => {
        (doc.querySelector(selector + " .rail-session-actions button") as HTMLElement).click();
        return menuItem(doc.querySelector(".rail-menu")!, label) as HTMLElement;
      };
      pinFromMenu('.rail-repo [data-session-id="a1"]', "Pin conversation").click();
      expect(doc.querySelector('.rail-pinned [data-session-id="a1"]')).not.toBeNull();
      const pin = posted.find((m) => m.type === "toggleSessionPin")!;
      pinFromMenu(".rail-pinned .rail-session", "Unpin conversation").click();
      const unpin = posted.filter((m) => m.type === "toggleSessionPin")[1];
      api.onMessage({ type: "pinnedSessions", entries: [{ ...a, pinnedAt: 10 }], dots: {}, pinRequests: true, requestId: pin.requestId });
      expect(doc.querySelector('.rail-pinned')).toBeNull();
      api.onMessage({ type: "pinnedSessions", entries: [], dots: {}, pinRequests: true, requestId: unpin.requestId });
      loadSessions(api, [{ ...a, pinnedAt: 10 } as typeof a]);
      expect(pinFromMenu('.rail-repo [data-session-id="a1"]', "Pin conversation")).toBeTruthy();
    });

    it("shows no Pinned group until the pinnedSessions frame arrives", () => {
      const { window, doc } = h;
      const api = railApi(window);
      loadCatalog(api, "/work/alpha");
      loadSessions(api, [row("a1", "/work/alpha", "here", 10)]);
      // Sessions alone must not invent a Pinned section — capability is the frame.
      expect(sectionTitles(doc)).not.toContain("Pinned");
      expect(doc.querySelector(".rail-pinned")).toBeNull();
    });

    it("shows no Pinned group for an empty pinnedSessions frame", () => {
      const { window, doc } = h;
      const api = railApi(window);
      loadCatalog(api, "/work/alpha");
      api.onMessage({ type: "pinnedSessions", entries: [], dots: {} });
      expect(sectionTitles(doc)).not.toContain("Pinned");
      expect(doc.querySelector(".rail-pinned")).toBeNull();
    });

    it("lifts pinned rows above Projects and labels each with its project", () => {
      const { window, doc } = h;
      const api = railApi(window);
      loadCatalog(api, "/work/alpha");
      loadSessions(api, [row("a1", "/work/alpha", "alpha chat", 5)]);
      api.onMessage({
        type: "pinnedSessions",
        entries: [
          { ...row("b1", "/work/beta", "beta thing", 20), pinnedAt: 20 },
          { ...row("a2", "/work/alpha", "alpha thing", 15), pinnedAt: 10 },
        ],
        dots: {},
      });
      const heads = sectionTitles(doc);
      expect(heads[0]).toBe("Pinned");
      expect(heads).toEqual(["Pinned", "Projects"]);
      expect([...doc.querySelectorAll(".rail-pinned .rail-session-name")].map((e) => e.textContent))
        .toEqual(["beta thing", "alpha thing"]);
      expect([...doc.querySelectorAll(".rail-pinned .rail-session-repo")].map((e) => e.textContent))
        .toEqual(["beta", "alpha"]);
    });
  });

  describe("Recent", () => {
    it("keeps one newest-first list below Pinned and matching search rows in order", () => {
      const { window, doc } = h;
      const api = railApi(window);
      loadCatalog(api);
      const cwd = repos[0].cwd;
      const today = new Date(2026, 2, 30).getTime();
      const yesterday = new Date(2026, 2, 29).getTime();
      const now = new Date(2026, 2, 30, 12).getTime();
      Object.assign(window, { Date: class extends Date { static now() { return now; } } });
      const pinned = { ...row("pin", cwd, "Pinned chat", today), pinnedAt: today, recentEligible: true };
      const entries = [
        row("older", cwd, "Older chat", yesterday - 1), row("today", cwd, "Today chat", today),
        row("early", cwd, "Early chat", yesterday), row("late", cwd, "Late chat", today - 1), pinned,
      ];
      api.onMessage({ type: "pinnedSessions", entries: [pinned], dots: {} });
      api.onMessage({ type: "recentSessions", entries, dots: {} });
      (doc.getElementById("rail-tab-recent") as HTMLElement).click();
      const names = (root: Element | Document) => [...root.querySelectorAll(".rail-session-name")].map((el) => el.textContent);
      const sections = () => [...doc.querySelectorAll("#rail-scroll .rail-head")].map((head) => {
        expect(head.querySelector("button, .rail-head-twisty")).toBeNull();
        return [head.querySelector(".rail-head-title")?.textContent, ...names(head.nextElementSibling!)];
      });
      expect(sections()).toEqual([
        ["Pinned", "Pinned chat"],
        ["Recent sessions", "Today chat", "Late chat", "Early chat", "Older chat"],
      ]);
      expect(names(doc)).toEqual(["Pinned chat", "Today chat", "Late chat", "Early chat", "Older chat"]);
      expect(doc.querySelectorAll('[data-session-id="pin"]')).toHaveLength(1);
      expect(doc.querySelector(".rail-recent-pinned")).toBeNull();
      const search = doc.querySelector<HTMLInputElement>("#rail-search")!;
      search.value = "chat";
      search.dispatchEvent(new window.Event("input"));
      expect(sections().map(([title]) => title)).toEqual(["Pinned", "Recent sessions"]);
      expect(names(doc)).toEqual(["Pinned chat", "Today chat", "Late chat", "Early chat", "Older chat"]);
      search.value = "";
      search.dispatchEvent(new window.Event("input"));
      api.onMessage({ type: "pinnedSessions", entries: [], dots: {} });
      api.onMessage({ type: "recentSessions", entries: [entries[1]], dots: {} });
      expect(sections()).toEqual([]);
      expect(names(doc)).toEqual(["Today chat"]);
    });

    it("renders all known agents with one connected, keeps unknown time empty and patches status in place", () => {
      const { window, doc } = h;
      const api = railApi(window);
      loadCatalog(api);
      const cwd = repos[0].cwd;
      const providers = ["grok", "codex", "claude", "muse", "agy", "deepseek"];
      const entries = providers.map((provider, i) => ({ ...row(provider, cwd, provider, Date.now() - i * 60_000), provider }));
      const legacy = { id: "legacy", cwd, displayName: "Legacy" };
      const newer = { ...row("newer", cwd, "Newer agent", 1), provider: "future" };
      api.onMessage({ type: "providerState", providers: [{ id: "grok", connected: true }] });
      const frame = { type: "recentSessions", entries: [...entries, legacy, newer], dots: {} };
      api.onMessage(frame);
      (doc.getElementById("rail-tab-recent") as HTMLElement).click();
      for (const provider of providers) {
        expect(doc.querySelector(`[data-session-id="${provider}"]`)?.firstElementChild?.classList.contains("provider-" + provider)).toBe(true);
      }
      const unknown = doc.querySelector('[data-session-id="legacy"]')!;
      expect(unknown.firstElementChild?.classList.contains("provider-grok")).toBe(true);
      expect(doc.querySelector('[data-session-id="newer"]')!.firstElementChild?.matches(".history-row-dot")).toBe(true);
      expect(unknown.querySelector(".session-row-time")).toBeNull();
      const before = doc.querySelector('[data-session-id="grok"]')!;
      api.onMessage({ type: "sessionDot", id: "grok", dot: "working" });
      expect(doc.querySelector('[data-session-id="grok"]')).toBe(before);
      const patched = before.outerHTML;
      api.onMessage({ ...frame, dots: { grok: "working" } });
      expect(doc.querySelector('[data-session-id="grok"]')?.outerHTML).toBe(patched);
    });

    it("has no import row in either tab", () => {
      const { window, doc } = h;
      const api = railApi(window);
      loadCatalog(api);
      api.onMessage({ type: "recentSessions", entries: [], dots: {} });
      api.onMessage({ type: "projectImportOffer", offer: { id: "fixture", mode: "later", projects: [{}] } });
      expect(doc.querySelector("#project-import-row")).toBeNull();
      (doc.getElementById("rail-tab-recent") as HTMLElement).click();
      expect(doc.querySelector("#project-import-row")).toBeNull();
    });

    it("labels Projects opens and starts, then labels a filtered Recent open without sending the search", () => {
      const { window, doc, posted } = h;
      const api = railApi(window);
      loadCatalog(api, "/work/alpha", repos);
      const entry = row("used", "/work/alpha", "Matching chat", Date.now());
      loadSessions(api, [entry], "");
      api.onMessage({ type: "recentSessions", entries: [row("recent-only", "/work/beta", "Matching recent chat", Date.now())], dots: {} });
      (doc.querySelector(".rail-session[data-session-id='used']") as HTMLElement).click();
      (doc.querySelector('.rail-repo[data-cwd="/work/alpha"] button[title="New session"]') as HTMLElement).click();
      (doc.getElementById("rail-tab-recent") as HTMLElement).click();
      const search = doc.getElementById("rail-search") as HTMLInputElement;
      search.value = "Matching";
      search.dispatchEvent(new window.Event("input"));
      (doc.querySelector(".rail-recent .rail-session") as HTMLElement).click();
      expect(posted.filter(({ type }) => type === "railInteraction")).toEqual([
        { type: "railInteraction", action: "open", view: "projects" },
        { type: "railInteraction", action: "new", view: "projects" },
        { type: "railInteraction", action: "open", view: "recent", recentFiltered: true },
      ]);
    });

    it("renders all 50 host rows with the project mark, branch, status and filter", () => {
      const { window, doc } = h;
      const api = railApi(window);
      loadCatalog(api, "/work/alpha", repos.map((repo) => repo.cwd === "/work/beta"
        ? { ...repo, icon: "cloud", color: "blue" } : repo));
      const treeMark = doc.querySelector('.rail-repo[data-cwd="/work/beta"] .rail-twisty')!;
      const t = Date.now();
      const checkout = "/worktrees/task";
      const many = Array.from({ length: 49 }, (_, i) =>
        row(`s${i}`, "/work/alpha", `chat ${i}`, t - (i + 2) * 60_000));
      const worktree = { ...row("worktree", checkout, "Fix the scheduler", t - 60_000),
        provider: "claude", managedWorktree: true, projectCwd: "/work/beta" };
      loadSessions(api, [worktree], "worktree");
      api.onMessage({ type: "recentSessions", entries: [...many, worktree], dots: { worktree: "working" } });
      api.onMessage({ type: "pinnedSessions", entries: [
        { ...row("pin", "/work/beta", "Pinned chat", t), pinnedAt: t, recentEligible: true },
      ], dots: {} });
      expect(doc.querySelector("#rail-tab-projects")?.getAttribute("aria-selected")).toBe("true");
      (doc.querySelector("#rail-tab-recent") as HTMLElement).click();
      expect(doc.querySelector(".rail-projects")).toBeNull();
      expect(doc.querySelectorAll(".rail-recent .rail-session")).toHaveLength(50);
      expect(doc.querySelectorAll(".rail-recent .rail-more")).toHaveLength(0);
      expect(doc.querySelector(".rail-pinned")?.nextElementSibling?.textContent).toBe("Recent sessions");
      expect(doc.querySelector(".rail-pinned")?.nextElementSibling?.nextElementSibling?.classList).toContain("rail-recent");
      const first = doc.querySelector<HTMLElement>(".rail-recent .rail-session")!;
      expect(first.dataset.sessionId).toBe("worktree");
      expect(first.getAttribute("aria-current")).toBe("true");
      expect(first.querySelector(".rail-recent-meta .rail-twisty")?.innerHTML).toBe(treeMark.innerHTML);
      expect(first.querySelector(".rail-twisty")?.getAttribute("data-repo-color")).toBe("blue");
      expect(first.querySelector(".rail-recent-title")?.firstElementChild?.className).toBe("rail-session-branch");
      expect(first.querySelector(".rail-recent-meta")?.textContent).toBe("beta · 1m");
      expect(first.querySelector(".provider-claude .provider-status-badge")?.getAttribute("data-dot")).toBe("working");
      const search = doc.querySelector("#rail-search") as HTMLInputElement;
      expect(search.placeholder).toBe("Filter chats…");
      search.value = "beta";
      search.dispatchEvent(new window.Event("input"));
      expect(doc.querySelectorAll(".rail-recent .rail-session")).toHaveLength(1);
      expect(doc.querySelector(".rail-recent-note")).toBeNull();
    });
  });

  describe("section order", () => {
    it("is Pinned → Projects → Project Archive", () => {
      const { window, doc } = h;
      const api = railApi(window);
      const catalog = [
        { cwd: "/work/alpha", label: "alpha", available: true, updatedAt: 30, color: "" },
        { cwd: "/work/beta", label: "beta", available: true, updatedAt: 10, color: "" },
        {
          cwd: "/work/old",
          label: "old",
          available: true,
          updatedAt: 1,
          archived: true,
          color: "",
        },
      ];
      loadCatalog(api, "/work/alpha", catalog);
      loadSessions(api, [row("a1", "/work/alpha", "here", 10)]);
      api.onMessage({
        type: "repoSessions",
        cwd: "/work/beta",
        entries: [row("b1", "/work/beta", "there", 20)],
        dots: {},
        total: 1,
      });
      api.onMessage({
        type: "pinnedSessions",
        entries: [{ ...row("b1", "/work/beta", "there", 20), pinnedAt: 1 }],
        dots: {},
      });

      expect(sectionTitles(doc)).toEqual([
        "Pinned",
        "Projects",
        "Project Archive",
      ]);
    });
  });

  describe("archiving the open project", () => {
    it("files the current project under Project Archive when the user asks", () => {
      // The two guards here (workspaceCwd, currentCwd) exempt the project you
      // are standing in from being archived FOR you by the age rule. They used
      // to run before the stored choice was read, which silently vetoed the
      // menu item on the one project every fresh machine opens with.
      const { window, doc } = h;
      const api = railApi(window);
      const catalog = [
        { cwd: "/work/alpha", label: "alpha", available: true, updatedAt: 30, archived: true, archivedAt: Date.now(), color: "" },
        { cwd: "/work/beta", label: "beta", available: true, updatedAt: 10, archived: false, archivedAt: 0, color: "" },
      ];
      loadCatalog(api, "/work/alpha", catalog);
      loadSessions(api, [row("a1", "/work/alpha", "here", 10)]);
      api.onMessage({ type: "repoSessions", cwd: "/work/beta", entries: [row("b1", "/work/beta", "there", 20)], dots: {}, total: 1 });
      expect(api.state.currentCwd).toBe("/work/alpha");
      expect(sectionTitles(doc)).toContain("Project Archive");
    });
  });

  describe("project colour picker", () => {
    const withColors = () =>
      repos.map((r) => ({ ...r, color: r.cwd === "/work/beta" ? "teal" : "" }));

    it("hides Set color when the host never sends color", () => {
      const { window, doc } = h;
      const api = railApi(window);
      // Default catalog omits `color` entirely — older host, no control.
      loadCatalog(api, "/work/alpha");
      expect(api.colorSupported()).toBe(false);
      const menu = openProjectMenu(doc, window, "beta");
      expect(menuItem(menu, "Set color")).toBeUndefined();
      expect(menuItem(menu, "Clear all history")).toBeTruthy();
    });

    it("tints the folder stroke when the catalog carries a colour", () => {
      const { window, doc } = h;
      const api = railApi(window);
      loadCatalog(api, "/work/alpha", withColors());
      const betaLabel = [...doc.querySelectorAll(".rail-repo-label")].find(
        (e) => e.textContent === "beta",
      )!;
      const beta = betaLabel.closest(".rail-repo")!;
      expect(beta.querySelector(".rail-twisty")?.getAttribute("data-repo-color")).toBe("teal");
      const alphaLabel = [...doc.querySelectorAll(".rail-repo-label")].find(
        (e) => e.textContent === "alpha",
      )!;
      const alpha = alphaLabel.closest(".rail-repo")!;
      expect(alpha.querySelector(".rail-twisty")?.getAttribute("data-repo-color")).toBe(null);
    });

    it("offers Set color, opens a swatch picker, and posts setRepoColor with the right cwd", () => {
      const { window, doc, posted } = h;
      const api = railApi(window);
      loadCatalog(api, "/work/alpha", withColors());
      expect(api.colorSupported()).toBe(true);

      const menu = openProjectMenu(doc, window, "alpha");
      expect(menuItem(menu, "Set color")).toBeTruthy();
      menuItem(menu, "Set color")!.click();

      expect(doc.querySelector(".rail-menu")).toBeNull();
      const picker = doc.querySelector(".rail-color-picker") as HTMLElement;
      expect(picker).not.toBeNull();
      const swatches = [...picker.querySelectorAll(".rail-color-swatch")] as HTMLElement[];
      expect(swatches).toHaveLength(7);
      expect(swatches.map((s) => s.getAttribute("aria-label"))).toEqual([
        "None",
        "Blue",
        "Teal",
        "Green",
        "Amber",
        "Coral",
        "Purple",
      ]);
      expect(swatches[0].classList.contains("is-none")).toBe(true);

      posted.length = 0;
      const blue = swatches.find((s) => s.getAttribute("aria-label") === "Blue")!;
      blue.click();
      expect(posted.filter((p) => p.type === "setRepoColor")).toEqual([
        { type: "setRepoColor", cwd: "/work/alpha", color: "blue" },
      ]);
      expect(doc.querySelector(".rail-color-picker")).toBeNull();
      const alphaTwisty = [...doc.querySelectorAll(".rail-repo-label")]
        .find((e) => e.textContent === "alpha")!
        .closest(".rail-repo")!
        .querySelector(".rail-twisty");
      expect(alphaTwisty?.getAttribute("data-repo-color")).toBe("blue");
    });

    it("keeps a confirming color frame and yields to a contradicting one", async () => {
      const { window, doc } = h;
      // The pick leads back to the menu, and an open menu holds the next frame.
      const closeMenu = () => {
        doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as any);
        return new Promise((resolve) => setTimeout(resolve, 0));
      };
      const api = railApi(window);
      loadCatalog(api, "/work/alpha", withColors());
      const menu = openProjectMenu(doc, window, "alpha");
      menuItem(menu, "Set color")!.click();
      const coral = [...doc.querySelectorAll(".rail-color-swatch")]
        .find((s) => s.getAttribute("aria-label") === "Coral") as HTMLElement;
      coral.click();
      const twisty = () => [...doc.querySelectorAll(".rail-repo-label")]
        .find((e) => e.textContent === "alpha")!
        .closest(".rail-repo")!
        .querySelector(".rail-twisty");
      expect(twisty()?.getAttribute("data-repo-color")).toBe("coral");

      loadCatalog(api, "/work/alpha", withColors().map((r) => r.cwd === "/work/alpha" ? { ...r, color: "coral" } : r));
      await closeMenu();
      expect(twisty()?.getAttribute("data-repo-color")).toBe("coral");

      const menu2 = openProjectMenu(doc, window, "alpha");
      menuItem(menu2, "Set color")!.click();
      const blue = [...doc.querySelectorAll(".rail-color-swatch")]
        .find((s) => s.getAttribute("aria-label") === "Blue") as HTMLElement;
      blue.click();
      expect(twisty()?.getAttribute("data-repo-color")).toBe("blue");

      loadCatalog(api, "/work/alpha", withColors());
      await closeMenu();
      expect(twisty()?.getAttribute("data-repo-color")).toBe(null);
    });
  });

  describe("optimistic session rename", () => {
    it("paints the row before any host frame, keeps a confirm, yields to a contradict", async () => {
      const { window, doc } = h;
      const api = railApi(window);
      loadCatalog(api);
      loadSessions(api, [row("a1", "/work/alpha", "alpha one")], "a1");

      const sessionRow = [...doc.querySelectorAll(".rail-session")].find(
        (e) => e.querySelector(".rail-session-name")?.textContent === "alpha one",
      ) as HTMLElement;
      const menuBtn = sessionRow.querySelector(".rail-action-btn:last-of-type") as HTMLElement;
      menuBtn.click();
      const rename = [...doc.querySelectorAll(".rail-menu-item")]
        .find((b) => (b.textContent || "").includes("Rename")) as HTMLElement;
      rename.click();
      await Promise.resolve();
      const input = doc.querySelector(".rail-dialog-input") as HTMLInputElement;
      expect(input).toBeTruthy();
      input.value = "Renamed on vscode rail";
      (doc.querySelector(".rail-dialog-primary") as HTMLElement).click();
      await Promise.resolve();

      expect(doc.querySelector(".rail-session-name")!.textContent).toBe("Renamed on vscode rail");

      loadSessions(api, [row("a1", "/work/alpha", "Renamed on vscode rail")], "a1");
      expect(doc.querySelector(".rail-session-name")!.textContent).toBe("Renamed on vscode rail");

      loadSessions(api, [row("a1", "/work/alpha", "Catalog title")], "a1");
      expect(doc.querySelector(".rail-session-name")!.textContent).toBe("Catalog title");
    });
  });
  describe("add project", () => {
    it("GitHub Re-check requests a refresh without agent credential probes (#186)", () => {
      const { doc, window, posted } = bootRail();
      const api = railApi(window);
      api.onMessage({
        type: "repos", entries: repos, selectedCwd: "/work/alpha", activeCwd: "/work/alpha",
        canAddProject: true, canCloneProject: true,
      });
      (doc.querySelector(".rail-add-project-wide") as HTMLButtonElement).click();
      ([...doc.querySelectorAll(".rail-menu-item")].find(el =>
        el.textContent?.includes("Clone from GitHub")) as HTMLButtonElement).click();
      api.onMessage({ type: "githubState", github: {
        connected: false, cliPresent: true, loginFlow: { status: "starting" },
      } });
      (doc.querySelector(".add-project-github-connect") as HTMLButtonElement).click();
      const recheck = doc.querySelector(".add-project-github-recheck") as HTMLButtonElement;
      expect(recheck.hidden).toBe(false);
      posted.length = 0;
      recheck.click();
      expect(posted).toEqual([{ type: "refreshProviders", credentials: false }]);
      window.happyDOM.abort();
    });

    it("shows no control until the host says it answers addProjectFolder", () => {
      // Capability by field presence. An older host sends `repos` without the
      // flag and must not get a button whose message it would ignore.
      const { doc, window } = bootRail();
      loadCatalog(railApi(window));
      expect(doc.querySelector(".rail-add-project")).toBeNull();
    });

    it("puts a + on the Projects head and posts addProjectFolder", () => {
      const { doc, window, posted } = bootRail();
      railApi(window).onMessage({
        type: "repos",
        entries: repos,
        selectedCwd: "/work/alpha",
        activeCwd: "/work/alpha",
        canAddProject: true,
      });
      const btn = doc.querySelector(".rail-add-project") as HTMLButtonElement;
      expect(btn).toBeTruthy();
      // On the Projects head, not Recent or Archive.
      expect((btn.closest(".rail-head")!.textContent || "")).toContain("Projects");

      posted.length = 0;
      btn.click();
      expect(posted).toEqual([{ type: "addProjectFolder" }]);
    });

    it("does not fold the group it sits on", () => {
      // The head's fold button fills the head, so the action overlays it. A
      // click that both adds a project and collapses the list is a bug.
      const { doc, window } = bootRail();
      railApi(window).onMessage({
        type: "repos",
        entries: repos,
        selectedCwd: "/work/alpha",
        activeCwd: "/work/alpha",
        canAddProject: true,
      });
      expect(doc.querySelectorAll(".rail-repo").length).toBeGreaterThan(0);
      (doc.querySelector(".rail-add-project") as HTMLButtonElement).click();
      expect(doc.querySelectorAll(".rail-repo").length).toBeGreaterThan(0);
    });

    it("the wide Add project button opens a menu that stays on screen", () => {
      // The header + stops the opening click from bubbling; the wide button
      // did not, so the document listener closed the menu on the same click
      // and the button looked dead. Helpers must be loaded so there is a
      // menu to open rather than a one-item fallthrough to the picker.
      const helpers = read("../media/webview-helpers.js");
      const { doc, window, posted } = bootRail();
      window.eval(helpers);
      railApi(window).onMessage({
        type: "repos",
        entries: repos,
        selectedCwd: "/work/alpha",
        activeCwd: "/work/alpha",
        canAddProject: true,
        canCreateProject: true,
        canCloneProject: true,
      });
      posted.length = 0;
      const wide = doc.querySelector(".rail-add-project-wide") as HTMLButtonElement;
      expect(wide).toBeTruthy();
      wide.click();
      const menu = doc.querySelector(".rail-menu") as HTMLElement;
      expect(menu).toBeTruthy();
      expect(menu.textContent).toMatch(/Clone from GitHub/);
      expect(posted.some((m) => m.type === "addProjectFolder")).toBe(false);
    });

    it("offers a way out of an empty rail, where no head is rendered", () => {
      const { doc, window, posted } = bootRail();
      railApi(window).onMessage({
        type: "repos",
        entries: [],
        selectedCwd: "",
        activeCwd: "",
        canAddProject: true,
      });
      const link = doc.querySelector(".rail-add-project-wide") as HTMLButtonElement;
      expect(link).toBeTruthy();
      // One control for both places it appears — under the project list and
      // here. A link and a button offering the same action in one rail is a
      // second mechanism, not a second affordance.
      expect(link.textContent).toContain("Add project");
      posted.length = 0;
      link.click();
      expect(posted).toEqual([{ type: "addProjectFolder" }]);
    });

    it("keeps the empty-state action out of a no-matches search result", () => {
      // "No matches." is a filter outcome, not an empty rail; the projects are
      // there and adding one would not answer what the user asked.
      const { doc, window } = bootRail();
      railApi(window).onMessage({
        type: "repos",
        entries: repos,
        selectedCwd: "/work/alpha",
        activeCwd: "/work/alpha",
        canAddProject: true,
      });
      const search = doc.getElementById("rail-search") as HTMLInputElement;
      search.value = "zzzznomatch";
      search.dispatchEvent(new window.Event("input", { bubbles: true }));
      expect((doc.querySelector(".rail-note")!.textContent || "")).toContain("No matches.");
      expect(doc.querySelector(".rail-empty-action")).toBeNull();
    });
  });
  describe("working in another project", () => {
    it("offers New session on every available project, naming its cwd", () => {
      // `+` used to appear on the current project only, because local
      // newSession always started in the workspace root. It carries a cwd now,
      // so the host starts where the row says and moves the selection with it —
      // one message, no reliance on a selectRepo landing first.
      const { doc, window, posted } = bootRail();
      loadCatalog(railApi(window));
      const plus = [...doc.querySelectorAll(".rail-repo")].map((r) =>
        r.querySelector('.rail-action-btn[title="New session"]'),
      );
      expect(plus.every(Boolean)).toBe(true);

      posted.length = 0;
      (plus[1] as HTMLButtonElement).click();
      expect(posted).toEqual([
        { type: "railInteraction", action: "new", view: "projects" },
        { type: "newSession", cwd: "/work/beta" },
      ]);
    });

    it("still folds on a head click rather than switching, same as desktop", () => {
      // One gesture meaning "fold" here and "switch" there is two gestures
      // wearing one coat.
      const { doc, window, posted } = bootRail();
      loadCatalog(railApi(window), "/work/alpha");
      const beta = [...doc.querySelectorAll(".rail-repo")][1];
      posted.length = 0;
      (beta.querySelector(".rail-repo-head") as HTMLElement).click();
      expect(posted.filter((p) => p.type === "selectRepo")).toEqual([]);
      expect(
        [...doc.querySelectorAll(".rail-repo")][1].classList.contains("collapsed"),
      ).toBe(true);
    });
  });
  describe("switching projects", () => {
    it("does not file the old project's conversations under the new one", () => {
      // The `sessions` frame carries no cwd, so between the catalog arriving and
      // the list arriving there is nothing to tell A's rows apart from B's. They
      // used to simply stay put under whatever heading was now current — and
      // stick there if the list refresh never came.
      const { doc, window } = bootRail();
      const api = railApi(window);
      loadCatalog(api, "/work/alpha");
      loadSessions(api, [row("a1", "/work/alpha", "ALPHA CONVERSATION")]);
      expect(doc.body.textContent).toContain("ALPHA CONVERSATION");

      loadCatalog(api, "/work/beta"); // catalog only — no sessions frame yet
      const beta = [...doc.querySelectorAll(".rail-repo")].find(
        (r) => (r.querySelector(".rail-repo-label")?.textContent || "") === "beta",
      )!;
      expect(beta.textContent).not.toContain("ALPHA CONVERSATION");
    });

    it("hands the rows back to the project they belong to", () => {
      // Not thrown away — parked as that project's own preview, which is where
      // they were always going to be shown.
      const { doc, window } = bootRail();
      const api = railApi(window);
      loadCatalog(api, "/work/alpha");
      loadSessions(api, [row("a1", "/work/alpha", "ALPHA CONVERSATION")]);
      loadCatalog(api, "/work/beta");

      const alpha = [...doc.querySelectorAll(".rail-repo")].find(
        (r) => (r.querySelector(".rail-repo-label")?.textContent || "") === "alpha",
      )!;
      expect(alpha.textContent).toContain("ALPHA CONVERSATION");
    });
  });
  describe("removing a hand-added project", () => {
    const withAdded = (api: ReturnType<typeof railApi>) =>
      api.onMessage({
        type: "repos",
        entries: [
          { cwd: "/work/alpha", label: "alpha", available: true, updatedAt: 30 },
          { cwd: "/work/added", label: "added", available: true, updatedAt: 0, added: true },
        ],
        selectedCwd: "/work/alpha",
        activeCwd: "/work/alpha",
      });

    const menuLabels = (doc: Document) =>
      [...doc.querySelectorAll(".rail-menu-item")].map((i) => i.textContent);

    it("offers Hide project only on the row that came from Add project", () => {
      // A hand-added folder is the one catalog row with no expiry: every other
      // one is listed because Grok ran there and stops being listed when that
      // stops being true. It is remotely browsable like any project, so it has
      // to be revocable.
      const { doc, window } = bootRail();
      withAdded(railApi(window));
      const rows = [...doc.querySelectorAll(".rail-repo")];
      const menuOf = (el: Element) =>
        el.querySelector('.rail-action-btn[title="Project actions"]') as HTMLButtonElement;

      menuOf(rows[0]).click(); // alpha — discovered, not added
      expect(menuLabels(doc)).not.toContain("Hide project");
      doc.body.click();

      menuOf(rows[1]).click(); // the added one
      expect(menuLabels(doc)).toContain("Hide project");
    });

    it("asks first, then posts removeProjectFolder for that cwd", async () => {
      // The question is an IN-PAGE dialog: `window.confirm` does nothing at all
      // in a VS Code webview, which is why every menu item wired to it silently
      // failed. Clicking Hide must raise the dialog, not act.
      const { doc, window, posted } = bootRail();
      withAdded(railApi(window));
      const added = [...doc.querySelectorAll(".rail-repo")][1];
      (added.querySelector('.rail-action-btn[title="Project actions"]') as HTMLButtonElement).click();
      const remove = [...doc.querySelectorAll(".rail-menu-item")].find(
        (i) => i.textContent === "Hide project",
      ) as HTMLButtonElement;

      posted.length = 0;
      remove.click();
      expect(posted, "asking is not doing").toEqual([]);
      const dialog = doc.querySelector(".rail-dialog");
      expect(dialog, "Hide must raise a dialog").toBeTruthy();

      (dialog!.querySelector(".rail-dialog-primary") as HTMLButtonElement).click();
      await Promise.resolve();
      expect(posted).toEqual([{ type: "removeProjectFolder", cwd: "/work/added" }]);
    });
  });

  describe("case-sensitive project paths", () => {
    it("keeps two POSIX projects that differ only in case apart", () => {
      // Lowercasing every path merged them: one could vanish as a duplicate of
      // Current, and when both rendered their preview caches collided so one
      // project's conversations landed under the other. A refresh does not cure
      // it. media/chat.js has always had the right rule; this file did not.
      const { doc, window } = bootRail();
      const api = railApi(window);
      api.onMessage({
        type: "repos",
        entries: [
          { cwd: "/work/App", label: "App", available: true, updatedAt: 2 },
          { cwd: "/work/app", label: "app", available: true, updatedAt: 1 },
        ],
        selectedCwd: "/work/App",
        activeCwd: "/work/App",
      });
      expect(repoLabels(doc).sort()).toEqual(["App", "app"]);
      // …and exactly one of them is Current.
      expect(doc.querySelectorAll(".rail-current-tag").length).toBe(1);
    });

    it("still folds Windows drive-letter and separator differences together", () => {
      const { window } = bootRail();
      const api = railApi(window);
      api.onMessage({
        type: "repos",
        entries: [{ cwd: "C:\\Work\\App", label: "App", available: true, updatedAt: 1 }],
        selectedCwd: "c:/work/app",
        activeCwd: "c:/work/app",
      });
      expect(api.state.currentCwd).toBe("c:/work/app");
      // Matched despite the case and separators, so it is the current project.
      expect((window as any).document.querySelectorAll(".rail-current-tag").length).toBe(1);
    });
  });
});

// The Projects view gives up on an unanswered click after 8s. A click the host
// has acknowledged (`sessionOpening`) keeps its highlight until the host
// confirms it or says it failed, and says "opening…" while it waits behind a load
// another view started.
describe("a click the host is opening", () => {
  const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  function clickAlphaTwo() {
    const booted = bootRail();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (booted.window as any).__grokRailResumeTimeoutMs = 5;
    const api = railApi(booted.window);
    loadCatalog(api);
    loadSessions(api, [row("a1", "/work/alpha", "alpha one", 9), row("a2", "/work/alpha", "alpha two", 8)], "a1");
    (booted.doc.querySelector('.rail-session[data-session-id="a2"]') as HTMLElement).click();
    return { ...booted, api };
  }
  const active = (doc: Document) => doc.querySelector(".rail-session.active")?.getAttribute("data-session-id");

  it("keeps the highlight while the host opens it, and shows opening while queued", async () => {
    const { doc, api, posted } = clickAlphaTwo();
    expect(posted).toContainEqual({ type: "resumeSession", id: "a2", cwd: "/work/alpha", claim: true });
    api.onMessage({ type: "sessionOpening", sessionId: "a2", queued: true });
    await later(30);
    expect(active(doc)).toBe("a2");
    expect(doc.querySelector(".rail-session.active .rail-session-opening")?.textContent).toBe("opening\u2026");
    loadSessions(api, [row("a1", "/work/alpha", "alpha one", 9), row("a2", "/work/alpha", "alpha two", 8)], "a2");
    expect(active(doc)).toBe("a2");
    expect(doc.querySelector(".rail-session-opening")).toBeNull();
  });

  it("goes back to the previous conversation on failed, and on silence", async () => {
    const failed = clickAlphaTwo();
    failed.api.onMessage({ type: "sessionOpening", sessionId: "a2", failed: true });
    expect(active(failed.doc)).toBe("a1");
    const silent = clickAlphaTwo();
    await later(30);
    expect(active(silent.doc)).toBe("a1");
  });
});

describe("Recent from an older host in the Projects view", () => {
  it("uses the supplied ten rows and never derives Recent from project history", () => {
    const { window, doc } = bootRail();
    const api = railApi(window);
    loadCatalog(api);
    const entries = Array.from({ length: 10 }, (_, i) =>
      row(`s${i}`, "/scratch/notes", `chat ${i}`, Date.now() - i * 86_400_000));
    loadSessions(api, [row("cli", "/work/alpha", "listed only", 9)]);
    (doc.querySelector("#rail-tab-recent") as HTMLElement).click();
    expect(doc.querySelectorAll(".rail-recent .rail-session")).toHaveLength(0);
    api.onMessage({ type: "recentSessions", dots: {}, entries });
    expect(doc.querySelectorAll(".rail-recent .rail-session")).toHaveLength(10);
    expect(doc.querySelector(".rail-recent .rail-twisty svg")).toBeTruthy();
    expect(doc.querySelector(".rail-recent-meta")?.textContent).toBe("notes · Now");
    api.onMessage({ type: "sessionRemoved", id: "s0", cwd: "/scratch/notes" });
    expect(doc.querySelectorAll(".rail-recent .rail-session")).toHaveLength(9);
    expect(doc.querySelector('[data-session-id="s0"]')).toBeNull();
    window.close();
  });
});

describe("chosen projects in the Projects view", () => {
  const LINE = "Your projects appear here. Open a folder, create one, or add one from Recent.";
  it("offers Add to Projects on a Recent row whose folder the host can add, and says where projects come from", () => {
    const { window, doc, posted } = bootRail();
    const api = railApi(window);
    api.onMessage({ type: "repos", entries: [], selectedCwd: "", activeCwd: "", canAddProject: true });
    expect(doc.getElementById("rail-scroll")!.textContent).toContain(LINE);
    api.onMessage({ type: "recentSessions", dots: {}, entries: [{ ...row("x1", "/scratch/notes", "outside", 9), addableCwd: "/scratch/notes" }] });
    expect(doc.getElementById("rail-scroll")!.textContent).toContain(LINE);
    (doc.querySelector("#rail-tab-recent") as HTMLElement).click();
    const target = doc.querySelector('.rail-session[data-session-id="x1"]')!;
    (target.querySelector('[title="Session actions"]') as any).click();
    const add = [...doc.querySelectorAll("button")].find((el) => el.textContent === "Add to Projects") as any;
    expect(add).toBeTruthy();
    add.click();
    expect(posted).toContainEqual({ type: "addToProjects", cwd: "/scratch/notes" });
  });
});

describe("worktree markers and tooltips in the VS Code Projects rail", () => {
  const worktreeInfo = {
    branch: "afk/fix-login",
    path: "/Users/me/.afk-pilot/worktrees/abc/alpha",
    project: "alpha",
    projectPath: "/work/alpha",
    managed: true,
  };

  it("marks managed worktree rows beside the title without hiding status dots or provider badges, with surface-true tooltips", () => {
    const { window, doc } = bootRail();
    const api = railApi(window);
    loadCatalog(api);
    api.onMessage({
      type: "sessions",
      entries: [
        { ...row("wt-other", worktreeInfo.path, "Fix login", 10), worktreeInfo, provider: "grok" },
        { ...row("wt-here", worktreeInfo.path, "Here now", 9), worktreeInfo: { ...worktreeInfo, inWindow: true } },
        { ...row("wt-legacy", "/work/alpha/.wt", "(WT) Old worktree", 8), worktreeLabel: "old-wt", worktreeInfo: { ...worktreeInfo, managed: false, branch: "old-wt", path: "/work/alpha/.wt" } },
        row("plain", "/work/alpha", "Normal chat", 7),
      ],
      activeId: "plain",
      dots: { "wt-other": "working", "wt-here": "needs-you" },
      offset: 0,
      total: 4,
      hasMore: false,
      query: "",
    });
    // Expand to see all 4 rows.
    (doc.querySelector(".rail-more") as HTMLElement)?.click();

    const otherRow = doc.querySelector<HTMLElement>('.rail-session[data-session-id="wt-other"]')!;
    expect(otherRow.querySelector(".provider-status-badge")?.getAttribute("data-dot")).toBe("working");
    expect(otherRow.querySelector(".rail-session-branch svg")).not.toBeNull();
    expect(otherRow.querySelector(".rail-session-name")?.textContent).toBe("Fix login");
    expect(otherRow.title).toBe([
      "Worktree",
      "afk/fix-login",
      worktreeInfo.path,
      "A separate copy of alpha on its own branch. Your checkout at /work/alpha is untouched.",
      "Click to open it in its own VS Code window. If that window is already open, VS Code switches to it.",
    ].join("\n"));
    expect(otherRow.title).not.toContain("Explorer, Source Control");

    const hereRow = doc.querySelector<HTMLElement>('.rail-session[data-session-id="wt-here"]')!;
    expect(hereRow.querySelector(".provider-grok .provider-status-badge")?.getAttribute("data-dot")).toBe("needs-you");
    expect(hereRow.querySelector(".rail-session-branch svg")).not.toBeNull();
    expect(hereRow.title).not.toContain("Click to open it in its own VS Code window");

    const legacyRow = doc.querySelector<HTMLElement>('.rail-session[data-session-id="wt-legacy"]')!;
    expect(legacyRow.querySelector(".rail-session-branch svg")).not.toBeNull();
    expect(legacyRow.querySelector(".rail-session-name")?.textContent).toBe("Old worktree");
    expect(legacyRow.title).not.toContain("Click to open it in its own VS Code window");

    const plainRow = doc.querySelector<HTMLElement>('.rail-session[data-session-id="plain"]')!;
    expect(plainRow.querySelector(".rail-session-branch")).toBeNull();
    expect(plainRow.title).toBe("Normal chat");

    // Multi-provider mode keeps provider glyph + status badge alongside the branch marker.
    api.onMessage({
      type: "providerState",
      providers: [{ id: "grok", connected: true }, { id: "codex", connected: true }],
    });
    const otherMulti = doc.querySelector<HTMLElement>('.rail-session[data-session-id="wt-other"]')!;
    expect(otherMulti.querySelector(".provider-glyph .provider-status-badge")?.getAttribute("data-dot")).toBe("working");
    expect(otherMulti.querySelector(".rail-session-branch svg")).not.toBeNull();
    expect(doc.querySelector('[data-session-id="wt-here"] .provider-glyph.provider-grok')).not.toBeNull();
    expect(otherMulti.querySelector(".session-row-time")?.getAttribute("title")).toBe(new Date(10).toLocaleString());
  });
});
