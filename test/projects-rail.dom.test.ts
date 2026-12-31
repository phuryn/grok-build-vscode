import { afterEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { bootWebview, click, dispatch } from "./webview-harness";

// The rail is the relay page's surface: `#projects-rail` lives in web/chat.html,
// never in the extension's getHtml(). So the harness has to add the mount the way
// the browser client does — and the absence of that element is exactly what keeps
// VS Code free of it.
const withRail = (window: any) => {
  const el = window.document.createElement("aside");
  el.id = "projects-rail";
  el.hidden = true;
  window.document.body.appendChild(el);
  // The relay page's search box lives in the same shell, and the rail's filter
  // reads it directly — so the mount is only faithful with it.
  const search = window.document.createElement("input");
  search.id = "rail-search";
  el.innerHTML = '<div class="rail-top"><button id="rail-toggle"></button></div><div class="rail-search-wrap"><span class="rail-search-icon"><svg></svg></span></div>';
  el.querySelector(".rail-search-wrap")!.appendChild(search);
  const scroll = window.document.createElement("div");
  scroll.id = "rail-scroll";
  el.appendChild(scroll);
};

// Two available repos besides the selected one, so a fan-out is actually
// observable — with a single eligible repo the probe and the fan-out look alike.
const repos = [
  { cwd: "/work/alpha", label: "alpha", available: true, pinned: false, updatedAt: 30 },
  { cwd: "/work/beta", label: "beta", available: true, pinned: true, pinnedAt: 5, updatedAt: 10 },
  { cwd: "/work/gamma", label: "gamma", available: true, pinned: false, updatedAt: 20 },
  { cwd: "/mnt/offline", label: "offline", available: false, pinned: false, updatedAt: 0 },
];

const sessionsFrame = (entries: unknown[], total = entries.length) => ({
  type: "sessions",
  entries,
  activeId: null,
  dots: {},
  offset: 0,
  total,
  hasMore: false,
  nextOffset: entries.length,
  query: "",
});

const row = (id: string, cwd: string, name: string, updatedAt = 1) =>
  ({ id, cwd, displayName: name, rawSummary: "", updatedAt, createdAt: 1, numMessages: 2 });

function boot(selectedCwd = "/work/alpha") {
  const h = bootWebview({ remote: true, beforeScripts: withRail });
  dispatch(h.window, { type: "repos", entries: repos, selectedCwd, activeCwd: selectedCwd });
  return h;
}

const rail = (doc: Document) => doc.getElementById("projects-rail") as HTMLElement;
const repoNames = (doc: Document) =>
  [...doc.querySelectorAll(".rail-repo-label")].map((e) => e.textContent);
const sessionNames = (doc: Document, repoIndex: number) =>
  [...doc.querySelectorAll(".rail-repo")[repoIndex].querySelectorAll(".rail-session-name")]
    .map((e) => e.textContent);

// Row actions live behind a ⋯ menu now, parented to <body> (the rail scrolls, so
// a menu inside it would be clipped) — hence the document-level lookup.
const openMenu = (window: any, host: Element) => {
  if (window.document.querySelector(".rail-menu")) {
    window.document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  }
  click(window, host.querySelector(".rail-menu-btn") as HTMLElement);
  return window.document.querySelector(".rail-menu") as HTMLElement;
};
const menuItem = (menu: Element, label: string) =>
  [...menu.querySelectorAll(".rail-menu-item")]
    .find((b) => (b.textContent || "").includes(label)) as HTMLElement | undefined;
/** Present in the menu but not clickable — the "still opening" state. */
const disabledItem = (menu: Element, label: string) =>
  !!(menuItem(menu, label) as HTMLButtonElement | undefined)?.disabled;
/** Present AND clickable. False covers both "absent" and "greyed out". */
const usableItem = (menu: Element, label: string) => {
  const el = menuItem(menu, label) as HTMLButtonElement | undefined;
  return !!el && !el.disabled;
};

// The rail probe times out on a real timer (5 ms here) and repaints after it. A fixed
// 40 ms sleep was not enough under a loaded parallel suite; wait for the note itself.
async function untilRailNote(doc: Document, text: string, ms = 2000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if ([...doc.querySelectorAll(".rail-note")].some((e) => e.textContent === text)) return;
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe("projects rail", () => {
  describe("touch menu layers", () => {
    function setup() {
      const h = bootWebview({ remote: true, beforeScripts(window) {
        withRail(window);
        Object.defineProperty(window, "matchMedia", { value: (query: string) => ({ matches: /hover: none|pointer: coarse/.test(query) }) });
        const head = window.document.getElementById("session-head")!;
        head.style.setProperty("--session-head-compact-actions", "1");
        head.appendChild(window.document.getElementById("session-head-actions")!);
      } });
      const entries = [{ ...repos[0], color: "teal", icon: "cloud", archived: false }, repos[1]];
      dispatch(h.window, { type: "initialState", capabilities: { deleteActiveSession: true, removeProjectFolder: true } });
      dispatch(h.window, { type: "repos", entries, selectedCwd: repos[0].cwd, activeCwd: repos[0].cwd });
      dispatch(h.window, { type: "sessionName", sessionId: "s1", name: "Alpha one", cwd: repos[0].cwd });
      dispatch(h.window, { ...sessionsFrame([row("s1", repos[0].cwd, "Alpha one"), row("s2", repos[0].cwd, "Alpha two")]), activeId: "s1" });
      dispatch(h.window, { type: "pinnedSessions", entries: [], dots: {} });
      const api = (h.window as any).afkpilotLayers;
      const dots = () => h.doc.querySelector<HTMLElement>("#session-head-actions .rail-menu-btn")!;
      const open = () => click(h.window, dots());
      const pick = (label: string) => click(h.window, menuItem(h.doc.querySelector(".rail-menu")!, label)!);
      const key = (value: string) => h.doc.activeElement!.dispatchEvent(new h.window.KeyboardEvent("keydown", { key: value, bubbles: true, cancelable: true }));
      return { ...h, api, dots, open, pick, key, entries };
    }

    it("keeps the conversation card through redraw, replaces it with History, and dismisses a row card first", () => {
      const h = setup();
      h.open();
      const card = h.doc.querySelector(".rail-menu-card")!;
      expect(card).not.toBeNull();
      expect([...card.querySelectorAll(".rail-menu-label")].map(el => el.textContent)).toEqual([
        "New session", "History", "Rename", "Continue in a new chat", "Export as Markdown", "Find in conversation", "Pin conversation", "Delete",
      ]);
      expect(h.api.depth).toBe(1);
      dispatch(h.window, { type: "repos", entries: h.entries, selectedCwd: repos[0].cwd, activeCwd: repos[0].cwd });
      expect(h.doc.querySelector(".rail-menu-card")).toBe(card);
      h.pick("History");
      expect(h.api.depth).toBe(1);
      expect(h.doc.querySelector('.rail-touch-page[aria-label="History"] .history-row.active .history-current-check')).not.toBeNull();
      click(h.window, h.doc.querySelector('.history-row[data-session-id="s2"] .rail-menu-btn')!);
      expect(h.api.depth).toBe(2);
      h.api.dismissTop();
      expect(h.api.depth).toBe(1);
      expect(h.doc.querySelector(".rail-touch-page")).not.toBeNull();
      h.api.dismissTop();
      expect(h.api.depth).toBe(0);
      expect(h.doc.activeElement).toBe(h.dots());
      h.window.happyDOM.abort();
    });

    it("offers current project values and replaces the card with a persistent color or icon page", () => {
      const h = setup();
      const menu = () => openMenu(h.window, h.doc.querySelector('.rail-repo-head[title="/work/alpha"]')!);
      expect(menuItem(menu(), "Set color")?.querySelector(".rail-menu-value")?.textContent).toBe("Teal");
      expect(menuItem(h.doc.querySelector(".rail-menu")!, "Set icon")?.querySelector(".rail-menu-value")?.textContent).toBe("Cloud");
      h.pick("Set color");
      expect(h.api.depth).toBe(1);
      expect(h.doc.querySelector('.rail-touch-page .rail-color-swatch[data-repo-color="teal"][aria-selected="true"]')).not.toBeNull();
      h.key("Escape");
      expect(h.api.depth).toBe(0);
      menu();
      h.pick("Set icon");
      expect(h.api.depth).toBe(1);
      expect(h.doc.querySelector(".rail-touch-page .repo-icon-search")).not.toBeNull();
      dispatch(h.window, { type: "repos", entries: h.entries, selectedCwd: repos[0].cwd, activeCwd: repos[0].cwd });
      expect(h.doc.querySelector(".rail-touch-page .repo-icon-search")).not.toBeNull();
      h.api.dismissTop();
      expect(h.api.depth).toBe(0);
      h.window.happyDOM.abort();
    });

    it.each([false, true])("returns from a color or icon to the project's menu, with the pick in it (host link: %s)", linked => {
      const h = setup();
      // A linked tab holds the write until the host confirms it.
      if (linked) (h.window as any).afkpilotHostLink = { phase: "up", reachable: true, restored: true, connection: 1, since: 1 };
      const value = (label: string) => menuItem(h.doc.querySelector(".rail-menu-card")!, label)?.querySelector(".rail-menu-value")?.textContent;
      openMenu(h.window, h.doc.querySelector('.rail-repo-head[title="/work/alpha"]')!);
      h.pick("Set color");
      click(h.window, h.doc.querySelector('.rail-touch-page [data-repo-color="purple"]')!);
      expect(h.doc.querySelector(".rail-touch-page")).toBeNull();
      expect(value("Set color")).toBe("Purple");
      expect(h.api.depth).toBe(1);
      expect(h.posted).toContainEqual({ type: "setRepoColor", cwd: "/work/alpha", color: "purple" });
      // The same open menu can take the pick back once the host has confirmed it.
      dispatch(h.window, { type: "repos", entries: h.entries.map(repo => repo.cwd === "/work/alpha" ? { ...repo, color: "purple" } : repo), selectedCwd: repos[0].cwd, activeCwd: repos[0].cwd });
      h.pick("Set color");
      click(h.window, h.doc.querySelector('.rail-touch-page [data-repo-color="teal"]')!);
      expect(value("Set color")).toBe("Teal");
      expect(h.posted.filter(message => message.type === "setRepoColor").map(message => message.color)).toEqual(["purple", "teal"]);
      // Tapping the current icon writes nothing and leads back too.
      h.pick("Set icon");
      click(h.window, h.doc.querySelector('.rail-touch-page .repo-icon-cell[data-icon="cloud"]')!);
      expect(value("Set icon")).toBe("Cloud");
      expect(h.posted.some(message => message.type === "setRepoIcon")).toBe(false);
      h.pick("Set icon");
      click(h.window, h.doc.querySelector(".rail-touch-page .picker-page-back")!);
      expect(value("Set icon")).toBe("Cloud");
      h.pick("Set icon");
      const mark = [...h.doc.querySelectorAll<HTMLElement>(".rail-touch-page .repo-icon-cell")].find(el => !el.classList.contains("is-selected") && el.getAttribute("aria-selected") !== "true")!;
      click(h.window, mark);
      expect(h.doc.querySelector(".rail-touch-page")).toBeNull();
      expect(value("Set icon")).not.toBe("Cloud");
      expect(h.api.depth).toBe(1);
      h.api.dismissTop();
      expect(h.api.depth).toBe(0);
      h.window.happyDOM.abort();
    });

    it("disables live-transcript actions when the conversation changes underneath the card", () => {
      const h = setup();
      h.open();
      const card = h.doc.querySelector(".rail-menu-card")!;
      dispatch(h.window, { type: "sessionName", sessionId: "s2", name: "Alpha two", cwd: repos[0].cwd });
      dispatch(h.window, { ...sessionsFrame([row("s1", repos[0].cwd, "Alpha one"), row("s2", repos[0].cwd, "Alpha two")]), activeId: "s2" });
      expect(h.doc.querySelector(".rail-menu-card")).toBe(card);
      for (const label of ["Rename", "Continue in a new chat", "Export as Markdown", "Find in conversation"]) expect(disabledItem(card, label)).toBe(true);
      click(h.window, h.doc.querySelector(".rail-menu-backdrop")!);
      expect(h.api.depth).toBe(0);
      expect(h.doc.activeElement).toBe(h.dots());
      h.open();
      h.open();
      expect(h.api.depth).toBe(0);
      h.window.happyDOM.abort();
    });

    const historyMenu = (h: ReturnType<typeof setup>, id: string) => {
      h.open();
      h.pick("History");
      click(h.window, h.doc.querySelector(`.history-row[data-session-id="${id}"] .rail-menu-btn`)!);
    };

    it("leaves History before Find opens in the conversation behind it", () => {
      const h = setup();
      historyMenu(h, "s1");
      h.pick("Find in conversation");
      expect(h.doc.querySelector(".rail-touch-page")).toBeNull();
      expect((h.doc.activeElement as HTMLElement).closest(".find-bar, #find-bar")).not.toBeNull();
      h.window.happyDOM.abort();
    });

    it("cancels a rename in History with Escape and keeps the page open", () => {
      const h = setup();
      historyMenu(h, "s2");
      h.pick("Rename");
      const field = h.doc.querySelector<HTMLInputElement>(".history-rename")!;
      field.focus();
      field.value = "Unwanted";
      h.key("Escape");
      expect(h.doc.querySelector(".history-rename")).toBeNull();
      expect(h.doc.querySelector(".rail-touch-page")).not.toBeNull();
      expect(h.posted.filter(message => message.type === "renameSession")).toEqual([]);
      h.window.happyDOM.abort();
    });

    it("keeps New session and History while another conversation opens, but not Rename or Delete", () => {
      const h = setup();
      h.open();
      h.pick("History");
      click(h.window, h.doc.querySelector('.history-row[data-session-id="s2"]')!);
      h.open();
      const card = h.doc.querySelector(".rail-menu-card")!;
      for (const label of ["New session", "History"]) expect(disabledItem(card, label)).toBe(false);
      for (const label of ["Rename", "Pin conversation", "Delete"]) expect(disabledItem(card, label)).toBe(true);
      dispatch(h.window, { type: "error", text: "Not found", resumeFailed: { id: "s2" } });
      dispatch(h.window, { ...sessionsFrame([row("s1", repos[0].cwd, "Alpha one")]), activeId: "s1" });
      h.api.dismissTop();
      h.open();
      const after = h.doc.querySelector(".rail-menu-card")!;
      for (const label of ["New session", "History", "Rename", "Delete"]) expect(disabledItem(after, label)).toBe(false);
      h.window.happyDOM.abort();
    });

    it.each(["Cancel", "Save changes", "Enter", "Escape", "blur"])("edits the captured header title with %s", async action => {
      const h = setup();
      h.open();
      h.pick("Rename");
      const field = h.doc.querySelector<HTMLInputElement>(".session-name-input")!;
      expect(field).not.toBeNull();
      expect(h.doc.querySelectorAll(".session-rename-controls button")).toHaveLength(2);
      field.focus();
      field.value = "Changed title";
      if (action === "Cancel" || action === "Save changes") {
        const button = h.doc.querySelector<HTMLButtonElement>(`.session-rename-controls [aria-label="${action}"]`)!;
        button.focus();
        click(h.window, button);
      } else if (action === "blur") h.doc.getElementById("input")!.focus();
      else h.key(action);
      expect(h.posted.filter(message => message.type === "renameSession")).toEqual(action === "Cancel" || action === "Escape" ? [] : [
        { type: "renameSession", id: "s1", name: "Changed title", cwd: repos[0].cwd },
      ]);
      expect(h.doc.querySelector(".session-name-input")).toBeNull();
      h.window.happyDOM.abort();
    });
  });
  it("paints browser pane destinations in place and routes Enter after trying an existing pane", () => {
    const split = {
      renderer: undefined as unknown as {
        setRailTarget: (target: { sessionId: string; openIds: Set<string> } | null) => void;
      },
      focusOpen: vi.fn(() => false),
      openInLastUsed: vi.fn(() => true),
    };
    const { doc, window, posted } = bootWebview({
      remote: true,
      beforeScripts: (w: any) => {
        withRail(w);
        w.grokBrowserChat = split;
      },
    });
    const cwd = repos[0].cwd;
    dispatch(window, { type: "repos", entries: repos, selectedCwd: cwd, activeCwd: cwd });
    dispatch(window, {
      ...sessionsFrame([row("main", cwd, "Main"), row("side", cwd, "Side"), row("next", cwd, "Next")]),
      activeId: "main",
    });
    const main = doc.querySelector<HTMLElement>('.rail-session[data-session-id="main"]')!;
    const side = doc.querySelector<HTMLElement>('.rail-session[data-session-id="side"]')!;
    const next = doc.querySelector<HTMLElement>('.rail-session[data-session-id="next"]')!;
    next.focus();
    split.renderer.setRailTarget({ sessionId: "side", openIds: new Set(["main", "side"]) });
    expect(main.classList.contains("open")).toBe(true);
    expect(main.getAttribute("aria-description")).toBe("Open in another chat");
    expect(main.hasAttribute("aria-current")).toBe(false);
    expect(side.classList.contains("active")).toBe(true);
    expect(side.getAttribute("aria-current")).toBe("true");
    expect(doc.activeElement).toBe(next);

    split.focusOpen.mockReturnValueOnce(true);
    click(window, main);
    expect(split.openInLastUsed).not.toHaveBeenCalled();
    next.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(split.openInLastUsed).toHaveBeenCalledWith({ id: "next", cwd, repoCwd: cwd, displayName: "Next" });
    expect(posted.some(msg => msg.type === "resumeSession")).toBe(false);

    split.renderer.setRailTarget(null);
    expect(doc.querySelector('.rail-session[data-session-id="main"]')?.getAttribute("aria-current")).toBe("true");
    expect(doc.querySelector('.rail-session[data-session-id="side"]')?.hasAttribute("aria-description")).toBe(false);
  });

  it("delegates beside gestures and uses the ordinary open path at capacity", () => {
    const split = {
      splitEnabled: () => true,
      canOpenBeside: vi.fn(() => true),
      openBeside: vi.fn(() => true),
      focusOpen: vi.fn(() => false),
    };
    const { doc, window, posted } = bootWebview({
      remote: true,
      beforeScripts: (w: any) => {
        withRail(w);
        w.grokBrowserChat = split;
      },
    });
    const cwd = repos[0].cwd;
    const target = row("beside", "/work/alpha-tree", "Beside");
    dispatch(window, { type: "repos", entries: repos, selectedCwd: cwd, activeCwd: cwd });
    dispatch(window, sessionsFrame([target]));
    const el = doc.querySelector('.rail-session[data-session-id="beside"]')!;
    click(window, menuItem(openMenu(window, el), "Open to the side")!);
    for (const modifiers of [{ ctrlKey: true }, { metaKey: true }]) {
      el.dispatchEvent(new window.MouseEvent("click", { ...modifiers, bubbles: true, cancelable: true }));
    }
    const middle = () => el.dispatchEvent(new window.MouseEvent("auxclick", {
      button: 1, bubbles: true, cancelable: true,
    }));
    middle();
    expect(split.openBeside).toHaveBeenCalledTimes(4);
    expect(split.openBeside).toHaveBeenLastCalledWith({
      id: target.id, cwd: target.cwd, repoCwd: cwd, displayName: "Beside",
    });
    expect(posted.some(m => m.type === "resumeSession")).toBe(false);

    split.canOpenBeside.mockReturnValue(false);
    split.openBeside.mockReturnValue(false);
    expect(menuItem(openMenu(window, el), "Open to the side")).toBeUndefined();
    split.focusOpen.mockReturnValueOnce(true);
    click(window, el);
    expect(posted.some(m => m.type === "resumeSession")).toBe(false);
    middle();
    expect(posted).toContainEqual({ type: "resumeSession", id: target.id, cwd: target.cwd, claim: true });

    // A middle press would start the browser's autoscroll in a scrollable rail,
    // which then never fires auxclick; the row cancels it.
    const press = new window.MouseEvent("mousedown", { button: 1, bubbles: true, cancelable: true });
    el.querySelector(".rail-session-name")!.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
  });

  it("offers phone handoff for a nonfocused desktop worktree row, never for remotes", () => {
    for (const remote of [false, true]) {
      const { window, doc, posted } = bootWebview({ remote, beforeScripts: withRail });
      dispatch(window, { type: "initialState", capabilities: { relocateView: false, showOutput: false } });
      dispatch(window, { type: "repos", entries: repos, selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });
      dispatch(window, { type: "remoteStatus", linked: true, handoffReady: true });
      dispatch(window, { ...sessionsFrame([row("focused", "/work/alpha", "Focused"), row("other", "/work/alpha-tree", "Other")]), activeId: "focused" });
      const el = doc.querySelector('.rail-session[data-session-id="other"]')!;
      const menu = openMenu(window, el);
      const action = menuItem(menu, "Continue on phone…");
      if (remote) expect(action).toBeUndefined();
      else {
        expect(action).toBeTruthy();
        click(window, action!);
        expect(posted).toContainEqual(expect.objectContaining({ type: "remoteHandoff", source: "rail", sessionId: "other", repoCwd: "/work/alpha" }));
        expect(posted.some((m) => m.type === "resumeSession")).toBe(false);
      }
    }
  });
  it("removes a known session from history, selected rows, previews and pins without requesting a list", () => {
    const { doc, window, posted } = boot();
    const empty = { ...row("empty", "/work/alpha", "Abandoned empty"), numMessages: 0, pinned: true };
    const kept = row("kept", "/work/alpha", "Keep this conversation");
    dispatch(window, { ...sessionsFrame([empty, kept]), activeId: "kept" });
    dispatch(window, { type: "sessionName", sessionId: "kept", name: kept.displayName, cwd: kept.cwd });
    dispatch(window, { type: "repoSessions", cwd: empty.cwd, entries: [empty, kept], dots: {}, total: 2 });
    dispatch(window, { type: "pinnedSessions", entries: [empty], dots: { empty: "idle" } });
    click(window, doc.getElementById("history-btn")!);
    dispatch(window, { ...sessionsFrame([empty, kept]), activeId: "kept", hasMore: true, total: 100, nextOffset: 50 });
    // Clearing the request's loading state could trigger automatic pagination;
    // the removal itself must not issue any new catalog request.
    posted.length = 0;
    dispatch(window, { type: "sessionRemoved", id: "empty", cwd: empty.cwd });
    dispatch(window, { type: "sessionRemoved", id: "empty", cwd: empty.cwd });
    expect(doc.querySelectorAll('[data-session-id="empty"]')).toHaveLength(0);
    expect(doc.querySelector('#history-popover [data-session-id="kept"]')).not.toBeNull();
    expect(doc.querySelector('.rail-session.active')?.getAttribute("data-session-id")).toBe("kept");
    expect(posted).toEqual([]);
    // Switching projects hands selected rows back to previews. The removed row
    // must not reappear from either the old preview or the selected snapshot.
    dispatch(window, { type: "repos", entries: repos, selectedCwd: "/work/beta", activeCwd: "/work/alpha" });
    expect(doc.querySelectorAll('[data-session-id="empty"]')).toHaveLength(0);
    expect(doc.getElementById("session-head-title")?.textContent).toBe(kept.displayName);
  });

  it("keeps Stop live during a switch and queues again after a refused resume", () => {
    const { doc, window, posted } = boot();
    const current = { ...sessionsFrame([row("a", "/work/alpha", "A"), row("b", "/work/alpha", "B")]), activeId: "a" };
    dispatch(window, { type: "initialState", capabilities: { queueSubmit: true } });
    dispatch(window, current);
    dispatch(window, { type: "agentStart" });
    click(window, doc.querySelector('#projects-rail [data-session-id="b"]')!);
    const stop = doc.getElementById("send-btn") as HTMLButtonElement;
    expect(stop.disabled).toBe(false);
    expect(stop.classList.contains("stop")).toBe(true);
    click(window, stop);
    expect(posted.filter(m => m.type === "cancel")).toHaveLength(1);
    dispatch(window, { type: "error", text: "Could not restore", resumeFailed: { id: "b" } });
    dispatch(window, current);
    dispatch(window, { type: "agentStart" });
    const input = doc.getElementById("input") as HTMLTextAreaElement;
    input.value = "still here";
    input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(posted).toContainEqual(expect.objectContaining({ type: "queueSubmit", sessionId: "a", text: "still here" }));
    window.close();
  });

  it.each([{ resumeFailed: { id: "b" } }, { sessionId: "b" }])("keeps a New draft when the previous open is refused (%j)", scope => {
    const { doc, window, posted } = boot();
    const cwd = "/work/alpha";
    dispatch(window, { ...sessionsFrame([row("a", cwd, "A"), row("b", cwd, "B")]), activeId: "a" });
    dispatch(window, { type: "session", sessionId: "a", models: [] });
    dispatch(window, { type: "setBusy", value: false });
    click(window, doc.querySelector('#projects-rail [data-session-id="b"]')!);
    expect(posted).toContainEqual(expect.objectContaining({ type: "resumeSession", id: "b" }));
    click(window, doc.querySelector(".rail-repo .rail-action-btn")!);
    expect(posted).toContainEqual(expect.objectContaining({ type: "newSession" }));

    const input = doc.getElementById("input") as HTMLTextAreaElement;
    input.value = "for my new chat";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    dispatch(window, { type: "error", text: "Could not restore B", ...scope });
    expect(input.value).toBe("for my new chat");
    dispatch(window, { type: "sessionName", sessionId: "new", name: "New chat", cwd });
    dispatch(window, { ...sessionsFrame([row("new", cwd, "New chat")]), activeId: "new" });
    expect(input.value).toBe("for my new chat");
    window.close();
  });

  it.each([
    [{ resumeFailed: { id: "b" } }, true],
    [{ sessionId: "b" }, true],
    [{ resumeFailed: { id: "c" } }, false],
    [{}, false],
  ] as const)("keeps Send blocked for a newer rail click only when the error is for another conversation (%j)", (scope, stillOpening) => {
    const { doc, window, posted } = boot();
    const cwd = "/work/alpha";
    dispatch(window, { ...sessionsFrame(["a", "b", "c"].map(id => row(id, cwd, id.toUpperCase()))), activeId: "a" });
    dispatch(window, { type: "session", sessionId: "a", models: [] });
    dispatch(window, { type: "setBusy", value: false });
    click(window, doc.querySelector('#projects-rail [data-session-id="b"]')!);
    click(window, doc.querySelector('#projects-rail [data-session-id="c"]')!);
    expect(posted).toContainEqual(expect.objectContaining({ type: "resumeSession", id: "c" }));
    dispatch(window, { type: "error", text: "Could not open conversation", ...scope });
    const input = doc.querySelector<HTMLTextAreaElement>("#input")!;
    input.value = "Wait for the conversation to open";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    expect(doc.querySelector<HTMLButtonElement>("#send-btn")!.disabled).toBe(stillOpening);
    if (stillOpening) {
      input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      expect(posted.filter(m => m.type === "send")).toEqual([]);
      dispatch(window, { type: "sessionName", sessionId: "c", name: "C", cwd });
      expect(doc.querySelector<HTMLButtonElement>("#send-btn")!.disabled).toBe(false);
    }
    window.close();
  });

  it.each([true, false])("holds Enter in the target draft during a busy rail switch (queueSubmit %s)", upgraded => {
    const { doc, window, posted } = boot();
    dispatch(window, { type: "initialState", capabilities: { queueSendChips: true, ...(upgraded ? { queueSubmit: true } : {}) } });
    dispatch(window, { ...sessionsFrame([row("a", "/work/alpha", "A"), row("b", "/work/alpha", "B")]), activeId: "a" });
    dispatch(window, { type: "agentStart" });
    click(window, doc.querySelector('#projects-rail [data-session-id="b"]')!);
    const input = doc.getElementById("input") as HTMLTextAreaElement;
    input.value = "for B";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    const enter = () => input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    enter();
    expect(posted.filter(m => ["queueSubmit", "queueSend", "steerSend", "send"].includes(m.type))).toEqual([]);
    expect(input.value).toBe("for B");
    dispatch(window, { type: "sessionName", sessionId: "b", name: "B", cwd: "/work/alpha" });
    enter();
    expect(posted).toContainEqual(expect.objectContaining(upgraded
      ? { type: "queueSubmit", sessionId: "b", text: "for B" } : { type: "queueSend", text: "for B" }));
    window.close();
  });

  it("keeps the pending rail target while the empty session being left is removed", () => {
    const { doc, window } = boot();
    dispatch(window, { ...sessionsFrame([
      row("empty", "/work/alpha", "Empty"), row("target", "/work/alpha", "Target"),
    ]), activeId: "empty" });
    click(window, doc.querySelector('#projects-rail [data-session-id="target"]')!);
    dispatch(window, { type: "sessionRemoved", id: "empty", cwd: "/work/alpha" });
    expect(doc.querySelector('.rail-session.active')?.getAttribute("data-session-id")).toBe("target");
    dispatch(window, { type: "sessionName", sessionId: "target", name: "Target", cwd: "/work/alpha" });
    expect(doc.querySelector('.rail-session.active')?.getAttribute("data-session-id")).toBe("target");
    expect(doc.querySelectorAll('[data-session-id="empty"]')).toHaveLength(0);
  });

  it("does not mount without a #projects-rail element, even when repos arrives", () => {
    // Regression guard for VS Code: getHtml never includes the mount, so a
    // `repos` frame (sent for clear-all naming) must not light a rail column.
    const { doc, window, posted } = bootWebview({});
    dispatch(window, { type: "repos", entries: repos, selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });
    expect(doc.body.classList.contains("has-rail")).toBe(false);
    expect(doc.querySelectorAll(".rail-repo")).toHaveLength(0);
    expect(posted.filter((p) => p.type === "listRepoSessions")).toEqual([]);
  });

  it("mounts for a non-remote host when the rail element exists and repos arrives", () => {
    // A rail mount without body.desk still waits for `repos`. Desktop first-frame
    // chrome is the body.desk test below.
    const { doc, window } = bootWebview({ beforeScripts: withRail });
    expect(rail(doc).hidden).toBe(true);
    dispatch(window, { type: "repos", entries: repos, selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });
    expect(rail(doc).hidden).toBe(false);
    expect(doc.body.classList.contains("has-rail")).toBe(true);
    expect(repoNames(doc)).toContain("alpha");
  });

  it("stays hidden until the host proves it speaks `repos`", () => {
    const { doc, posted } = bootWebview({ remote: true, beforeScripts: withRail });
    expect(rail(doc).hidden).toBe(true);
    // No catalog means no probe: an older host must not be sent a dead frame
    // before it has even shown that it knows about repos.
    expect(posted.filter((p) => p.type === "listRepoSessions")).toEqual([]);
  });

  it("paints desktop rail chrome from the first frame, before repos arrive", () => {
    const { doc, window } = bootWebview({
      beforeScripts: (w) => {
        w.document.body.classList.add("desk");
        withRail(w);
      },
    });
    expect(doc.body.classList.contains("has-rail")).toBe(true);
    expect(rail(doc).hidden).toBe(false);
    expect(rail(doc).textContent).toContain("Loading…");

    dispatch(window, { type: "repos", entries: repos, selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });
    expect(repoNames(doc)).toContain("alpha");
    expect(rail(doc).hidden).toBe(false);
  });

  it("empty first repos frame says where projects come from, not a stuck Loading…", () => {
    // Desktop paints "Loading…" until the first `repos` frame. An empty
    // catalog after that frame is a real empty state, not an unfinished boot.
    const { doc, window, posted } = bootWebview({
      beforeScripts: (w) => {
        w.document.body.classList.add("desk");
        withRail(w);
      },
    });
    dispatch(window, {
      type: "initialState",
      effort: "", cwd: "", useCtrlEnter: false, extVersion: "0",
      showThinking: false, expandCommandOutputs: false, steerByDefault: false,
      soundNotifications: false, processingSound: false, inputNeededSound: false, readRepliesAloud: false,
      capabilities: { addProjectFolder: true },
    });
    expect(rail(doc).textContent).toContain("Loading…");
    dispatch(window, { type: "repos", entries: [], selectedCwd: "", activeCwd: "" });
    expect(rail(doc).textContent).toContain("Your projects appear here. Open a folder, create one, or add one from Recent.");
    expect(rail(doc).textContent).not.toContain("Loading…");
    // The wide button is also present under a NON-empty list, which is the case
    // the owner raised: with one project the rail is mostly empty space and a
    // 28px "+" in the group header is easy to miss and hard to hit on a phone.
    dispatch(window, {
      type: "repos",
      entries: [{ cwd: "/w/one", name: "one", sessions: [] }],
      selectedCwd: "/w/one",
      activeCwd: "/w/one",
    } as never);
    const wide = doc.querySelector(".rail-add-project-wide") as HTMLButtonElement;
    expect(wide).toBeTruthy();
    expect(wide.textContent).toContain("Add project");
    // And it is the same control, not a second mechanism: the old text link is gone.
    expect(doc.querySelector(".rail-empty-action")).toBeNull();
    dispatch(window, { type: "repos", entries: [], selectedCwd: "", activeCwd: "" });
    const add = doc.querySelector(".rail-add-project-wide") as HTMLButtonElement;
    expect(add).toBeTruthy();
    // One control for both places it appears — under the project list and
      // here. A link and a button offering the same action in one rail is a
      // second mechanism, not a second affordance.
      expect(add.textContent).toContain("Add project");
    posted.length = 0;
    add.click();
    expect(posted).toEqual([{ type: "addProjectFolder" }]);
  });

  // By name, and nothing else. Recency was the first answer and the wrong one:
  // the rail is navigated by memory, so a list that reorders itself as you work
  // moves the row you were reaching for. `beta` carries pinned:true in the
  // fixture on purpose — the rail ignores repo pins too (the VS Code picker
  // still offers them); a second ordering rule only costs the eye.
  it("lists projects by name, ignoring activity and repo pins", () => {
    const { doc } = boot();
    expect(rail(doc).hidden).toBe(false);
    expect(repoNames(doc)).toEqual(["alpha", "beta", "gamma", "offline"]);
  });

  // Ordering is now a property of the NAME, so nothing a project's history does
  // can move it — which is the whole point. This used to be a specific bug
  // (clearing a project's history touched its session directory and shot it to
  // the top); it is now structurally impossible, and this asserts the general
  // rule rather than that one instance: the row order before and after every
  // frame that once reordered the rail is identical.
  it("never reorders projects, whatever happens to their history", () => {
    const catalog = [
      // gamma's directory was touched by the clear itself, so its catalog stamp
      // is the freshest number in the rail.
      { cwd: "/work/gamma", label: "gamma", available: true, pinned: false, updatedAt: 900 },
      { cwd: "/work/alpha", label: "alpha", available: true, pinned: false, updatedAt: 100 },
      { cwd: "/work/beta", label: "beta", available: true, pinned: false, updatedAt: 90 },
    ];
    const h = bootWebview({ remote: true, beforeScripts: withRail });
    dispatch(h.window, { type: "repos", entries: catalog, selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });
    const before = repoNames(h.doc);
    expect(before).toEqual(["alpha", "beta", "gamma"]);

    dispatch(h.window, sessionsFrame([row("a1", "/work/alpha", "alpha one", 500)]));
    dispatch(h.window, {
      type: "repoSessions", cwd: "/work/beta", entries: [row("b1", "/work/beta", "beta one", 400)], dots: {}, total: 1,
    });
    // The host's answer for the emptied project: no rows.
    dispatch(h.window, { type: "repoSessions", cwd: "/work/gamma", entries: [], dots: {}, total: 0 });

    expect(repoNames(h.doc)).toEqual(before);
  });

  // The project you are working in must not sink while its list is in flight:
  // an empty holder is the state before the first `sessions` frame, not proof of
  // an empty project.
  it("keeps the selected project in place until its own list arrives", () => {
    const { doc } = boot("/work/alpha");
    expect(repoNames(doc)[0]).toBe("alpha");
  });

  // Cold start used to leave the selected project on "No sessions yet" while
  // sibling `repoSessions` previews filled in — because `railSelectedRows`
  // starts empty and was treated as a known-empty list. Empty + unknown must
  // read as loading; empty only after an unfiltered `sessions` frame is real.
  it("shows Loading for the selected project until sessions arrives, not No sessions yet", () => {
    const { doc, window } = boot("/work/alpha");
    const notes = () => {
      const alpha = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
      return [...alpha.querySelectorAll(".rail-note")].map((e) => e.textContent);
    };
    expect(notes()).toContain("Loading…");
    expect(notes()).not.toContain("No sessions yet");

    dispatch(window, sessionsFrame([]));
    expect(notes()).toContain("No sessions yet");

    dispatch(window, sessionsFrame([row("a1", "/work/alpha", "real history", 9)]));
    expect(sessionNames(doc, repoNames(doc).indexOf("alpha"))).toEqual(["real history"]);
  });

  it("shows known provider glyphs and project ages before provider connection state arrives", () => {
    const h = boot("/work/alpha");
    dispatch(h.window, { ...sessionsFrame([
      { ...row("g1", "/work/alpha", "Grok session", 9), provider: "grok" },
      { ...row("c1", "/work/alpha", "Codex session", 8), provider: "codex" },
    ]), dots: { g1: "working", c1: "needs-you" } });
    expect(h.doc.querySelectorAll(".rail-session .provider-glyph")).toHaveLength(2);
    expect(h.doc.querySelectorAll(".rail-session > .history-row-dot")).toHaveLength(0);
    expect(h.doc.querySelectorAll(".rail-session .provider-status-badge")).toHaveLength(0);
    expect(h.doc.querySelectorAll(".rail-session .session-row-state")).toHaveLength(2);
    expect(h.doc.querySelectorAll(".rail-session-in-project .session-row-time")).toHaveLength(1);
    expect(h.doc.querySelector('[data-session-id="c1"] .session-row-state')?.textContent).toBe("Needs you");;
    expect(h.doc.querySelector(".rail-session-in-project .rail-twisty")).toBeNull();

    dispatch(h.window, {
      type: "providerState",
      providers: [
        { id: "grok", connected: true },
        { id: "codex", connected: true },
      ],
    });
    const glyphs = [...h.doc.querySelectorAll(".rail-session .provider-glyph")];
    expect(glyphs).toHaveLength(2); // One rendered row per globally unique session id.
    expect(glyphs.every((el) => !!el.querySelector("svg.provider-logo path"))).toBe(true);
    expect(h.doc.querySelectorAll(".rail-session > .history-row-dot")).toHaveLength(0);
    expect([...h.doc.querySelectorAll(".rail-session .session-row-state")].map((el) => (el as HTMLElement).dataset.dot))
      .toEqual(["working", "needs-you"]);

    dispatch(h.window, { type: "sessionDot", id: "g1", dot: "error" });
    expect((h.doc.querySelector('[data-session-dot="g1"]') as HTMLElement).dataset.dot).toBe("error");

    dispatch(h.window, { type: "sessionDot", id: "g1", dot: "none" });
    dispatch(h.window, { type: "sessionDot", id: "c1", dot: "none" });
    expect([...h.doc.querySelectorAll(".rail-session .session-row-state")].map((el) => el.className))
      .toEqual(["session-row-state dot-none", "session-row-state dot-none"]);
  });

  it("names the advertised DeepSeek glyph in its tooltip and accessible label", () => {
    const h = boot("/work/alpha");
    dispatch(h.window, { type: "providerState", providers: [{ id: "grok", connected: true }, { id: "deepseek", connected: true }] });
    dispatch(h.window, sessionsFrame([{ ...row("d1", "/work/alpha", "DeepSeek session", 9), provider: "deepseek" }]));
    const glyph = h.doc.querySelector(".rail-session .provider-deepseek") as HTMLElement;
    expect(glyph).not.toBeNull();
    expect(glyph.title).toBe("DeepSeek");
    expect(glyph.getAttribute("aria-label")).toBe("DeepSeek");
  });

  it("renders duplicate ids once and selects equal GPT names by id", () => {
    const { doc, window, posted } = boot();
    dispatch(window, {
      ...sessionsFrame([
        row("a1", "/work/alpha", "GPT", 9),
        row("a1", "/work/ALPHA", "GPT", 8),
        row("a2", "/work/alpha", "GPT", 7),
      ]),
      activeId: "a1",
    });

    expect(doc.querySelectorAll('[data-session-id="a1"]')).toHaveLength(1);
    expect(doc.querySelectorAll('[data-session-id="a2"]')).toHaveLength(1);
    expect([...doc.querySelectorAll(".rail-session-name")].map((el) => el.textContent))
      .toEqual(["GPT", "GPT"]);
    expect(doc.querySelectorAll(".rail-session.active")).toHaveLength(1);
    expect((doc.querySelector(".rail-session.active") as HTMLElement).dataset.sessionId).toBe("a1");

    click(window, doc.getElementById("history-btn") as HTMLElement);
    expect(doc.querySelectorAll('#history-popover [data-session-id="a1"]')).toHaveLength(1);
    expect(doc.querySelectorAll('#history-popover [data-session-id="a2"]')).toHaveLength(1);
    window.document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

    click(window, doc.querySelector('#projects-rail [data-session-id="a2"]') as HTMLElement);
    expect(posted.filter((message) => message.type === "resumeSession").at(-1)).toMatchObject({ id: "a2" });
    expect(doc.querySelectorAll(".rail-session.active")).toHaveLength(1);
    expect((doc.querySelector(".rail-session.active") as HTMLElement).dataset.sessionId).toBe("a2");
  });

  // With one chat nothing else is open, so only the active row is highlighted.
  // A render that marked every other row "open in another chat" shaded the
  // whole rail on every surface.
  it("marks no row open in another chat when only one chat is showing", () => {
    const { doc, window } = boot();
    dispatch(window, {
      ...sessionsFrame([row("a1", "/work/alpha", "One", 9), row("a2", "/work/alpha", "Two", 8)]),
      activeId: "a1",
    });

    expect(doc.querySelectorAll(".rail-session.active")).toHaveLength(1);
    expect(doc.querySelectorAll(".rail-session.open")).toHaveLength(0);
    expect(doc.querySelectorAll(".rail-session[aria-description]")).toHaveLength(0);
  });

  // Two empty projects tie on activity, and the tie used to break on the
  // catalog's own stamp — the session directory's mtime, which CLEARING a
  // project touches. So the just-emptied one still climbed above its equally
  // empty neighbours: the same bug, one rank smaller.
  it("does not let the cleared project win the tie between empty ones", () => {
    const catalog = [
      { cwd: "/work/zed", label: "zed", available: true, pinned: false, updatedAt: 10 },
      // Freshly cleared: nothing in it, and the newest directory stamp in the rail.
      { cwd: "/work/acme", label: "acme", available: true, pinned: false, updatedAt: 999 },
    ];
    const h = bootWebview({ remote: true, beforeScripts: withRail });
    dispatch(h.window, { type: "repos", entries: catalog, selectedCwd: "/work/zed", activeCwd: "/work/zed" });
    dispatch(h.window, sessionsFrame([]));
    dispatch(h.window, { type: "repoSessions", cwd: "/work/acme", entries: [], dots: {}, total: 0 });

    expect(repoNames(h.doc)).toEqual(["acme", "zed"]); // by name, not by mtime
  });

  // A project we have looked at and found empty has nothing to clear, so the
  // menu says so on its face rather than taking the click and answering with a
  // notice in whatever conversation happens to be open elsewhere.
  it("disables Clear all history for a project known to be empty", () => {
    const { doc, window, posted } = boot();
    dispatch(window, { type: "repoSessions", cwd: "/work/beta", entries: [], dots: {}, total: 0 });

    const beta = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("beta")];
    const clear = menuItem(openMenu(window, beta), "Clear all history");
    expect((clear as HTMLButtonElement).disabled).toBe(true);
    click(window, clear as HTMLElement);
    expect(posted.filter((p) => p.type === "clearAllSessions")).toEqual([]);

    // …and stays available where rows are merely unknown: "not loaded" is not
    // "empty", and disabling there would strand a project behind a dead control.
    const gamma = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("gamma")];
    const gammaClear = menuItem(openMenu(window, gamma), "Clear all history");
    expect((gammaClear as HTMLButtonElement).disabled).toBe(false);
  });

  // Clearing a project the host has not SELECTED is a repo-addressed act, and an
  // extension that predates that drops the message without a word — no error, no
  // deletion. The rail appears against those hosts (they send `repos`), so the
  // control has to wait for proof that the cwd on these messages is read at all.
  // Where you already are is never gated: that always worked.
  it("withholds cross-project Clear all until the host proves it reads the cwd", () => {
    const { doc, window, posted } = boot();

    const beta = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("beta")];
    const dead = menuItem(openMenu(window, beta), "Clear all history") as HTMLButtonElement;
    expect(dead.disabled).toBe(true);
    // Host-neutral: this page drives the VS Code extension OR the desktop app,
    // and cannot tell which, so it must not name one of them.
    expect(dead.title).toContain("Update AFK Pilot on your computer");
    expect(dead.title).not.toContain("the Grok extension");
    click(window, dead);
    expect(posted.filter((p) => p.type === "clearAllSessions")).toEqual([]);

    // The project you are in is offered regardless — no probe is even sent for
    // it, so gating it on one would disable it forever on a single-project box.
    // It is also offered before its own list has arrived: an empty row-holder is
    // the state before the first frame, not proof of an empty project.
    const alpha = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
    expect((menuItem(openMenu(window, alpha), "Clear all history") as HTMLButtonElement).disabled)
      .toBe(false);

    // One answered probe is the proof.
    dispatch(window, {
      type: "repoSessions", cwd: "/work/beta", entries: [row("b1", "/work/beta", "beta one", 4)], dots: {}, total: 1,
    });
    const live = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("beta")];
    expect((menuItem(openMenu(window, live), "Clear all history") as HTMLButtonElement).disabled)
      .toBe(false);
  });

  // The degrade path — the whole reason the rail reads the selected repo from
  // `sessions` instead of demanding its own frame. A host that never answers
  // `listRepoSessions` must still produce a usable rail.
  it("works against a host that never answers listRepoSessions", () => {
    const { doc, window, posted } = boot();
    dispatch(window, sessionsFrame([
      row("a1", "/work/alpha", "alpha newest", 9),
      row("a2", "/work/alpha", "alpha older", 8),
    ]));

    // The selected repo has rows without any preview frame ever arriving.
    const alphaIndex = repoNames(doc).indexOf("alpha");
    expect(sessionNames(doc, alphaIndex)).toEqual(["alpha newest", "alpha older"]);

    // And the client probed ONCE, not once per repo — an unanswered probe is one
    // dead frame, not a fan-out repeated on every catalog push.
    expect(posted.filter((p) => p.type === "listRepoSessions")).toHaveLength(1);

    // A second catalog must not re-probe repos already asked about.
    dispatch(window, { type: "repos", entries: repos, selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });
    expect(posted.filter((p) => p.type === "listRepoSessions")).toHaveLength(1);
    expect(rail(doc).hidden).toBe(false);
  });

  it("reports the timed-out project truthfully and offers a retry", async () => {
    const h = bootWebview({
      remote: true,
      beforeScripts: (w: any) => { withRail(w); w.__grokRailProbeTimeoutMs = 5; },
    });
    dispatch(h.window, { type: "repos", entries: repos, selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });
    dispatch(h.window, sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]));

    await untilRailNote(h.doc, "Couldn't load these conversations. Retry");

    const notes = [...h.doc.querySelectorAll(".rail-note")].map((e) => e.textContent);
    expect(notes.filter((t) => t === "Couldn't load these conversations. Retry")).toHaveLength(1);
    expect(notes).not.toContain("Sessions need a newer Grok Build");
    // The repo we ARE in still shows its sessions: that list needs no new frame.
    expect(sessionNames(h.doc, repoNames(h.doc).indexOf("alpha"))).toEqual(["alpha one"]);
  });

  it("paints the rail before any catalog on a cloud machine, and not on a laptop", () => {
    // The rail waits for `repos` because an extension older than v2.0.5 never
    // sends one. A cloud machine cannot be that: the relay provisions it and
    // installs the host. Without this the old single-column layout — the one
    // this product had before it had a rail — was the whole screen for as long
    // as a sleeping machine took to wake (owner, 2026-08-31; measured at 4.2s
    // against a host that answered in four seconds).
    const cloud = bootWebview({
      remote: true,
      beforeScripts: (w: any) => { withRail(w); w.grokCloudHost = true; },
    });
    expect(cloud.doc.body.classList.contains("has-rail")).toBe(true);
    expect((cloud.doc.getElementById("projects-rail") as HTMLElement).hidden).toBe(false);

    // A linked laptop still waits: its host may predate the frame.
    const laptop = bootWebview({ remote: true, beforeScripts: (w: any) => withRail(w) });
    expect(laptop.doc.body.classList.contains("has-rail")).toBe(false);
    expect((laptop.doc.getElementById("projects-rail") as HTMLElement).hidden).toBe(true);
  });

  it("fills the cloud rail from the catalog when it finally arrives", () => {
    const h = bootWebview({
      remote: true,
      beforeScripts: (w: any) => { withRail(w); w.grokCloudHost = true; },
    });
    dispatch(h.window, { type: "repos", entries: repos, selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });
    dispatch(h.window, sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]));
    expect(repoNames(h.doc)).toContain("alpha");
    expect(sessionNames(h.doc, repoNames(h.doc).indexOf("alpha"))).toEqual(["alpha one"]);
  });

  it("re-probes after a reconnect and clears the old request state", async () => {
    const h = bootWebview({
      remote: true,
      beforeScripts: (w: any) => { withRail(w); w.__grokRailProbeTimeoutMs = 5; },
    });
    dispatch(h.window, { type: "repos", entries: repos, selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });
    dispatch(h.window, sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]));
    await untilRailNote(h.doc, "Couldn't load these conversations. Retry");
    expect([...h.doc.querySelectorAll(".rail-note")].map((e) => e.textContent))
      .toContain("Couldn't load these conversations. Retry");

    // A reconnect: every remote snapshot opens with initialState.
    h.posted.length = 0;
    dispatch(h.window, {
      type: "initialState", effort: "", cwd: "/work/alpha", useCtrlEnter: false, extVersion: "3.19.9",
      showThinking: false, expandCommandOutputs: false, steerByDefault: false, soundNotifications: false,
      processingSound: false, inputNeededSound: false, readRepliesAloud: false, appPurpose: "coding", capabilities: {},
    });
    dispatch(h.window, { type: "repos", entries: repos, selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });

    // It asks again rather than repeating a verdict about a host that is gone.
    expect(h.posted.some((m: any) => m.type === "listRepoSessions")).toBe(true);
    expect([...h.doc.querySelectorAll(".rail-note")].map((e) => e.textContent))
      .not.toContain("Couldn't load these conversations. Retry");
  });

  it("never shows that hint to a host that does answer", async () => {
    const h = bootWebview({
      remote: true,
      beforeScripts: (w: any) => { withRail(w); w.__grokRailProbeTimeoutMs = 5; },
    });
    dispatch(h.window, { type: "repos", entries: repos, selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });
    dispatch(h.window, {
      type: "repoSessions", cwd: "/work/beta", entries: [row("b1", "/work/beta", "beta one", 4)], dots: {}, total: 1,
    });
    dispatch(h.window, { type: "repoSessions", cwd: "/work/gamma", entries: [], dots: {}, total: 0 });

    await new Promise((r) => setTimeout(r, 40));

    const notes = [...h.doc.querySelectorAll(".rail-note")].map((e) => e.textContent);
    expect(notes).not.toContain("Couldn't load these conversations. Retry");
  });

  it("does not mark a transport-refused preview in flight and retries only on request", () => {
    let accept = false;
    const h = bootWebview({
      remote: true,
      beforeScripts: withRail,
      postMessage: (message) => message.type === "listRepoSessions" ? accept : undefined,
    });
    dispatch(h.window, { type: "repos", entries: repos, selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });

    expect(h.posted.filter((m) => m.type === "listRepoSessions")).toHaveLength(1);
    expect([...h.doc.querySelectorAll(".rail-note")].map((e) => e.textContent))
      .toContain("Couldn't load these conversations. Retry");

    // A catalog repaint is not a background retry.
    dispatch(h.window, { type: "repos", entries: repos, selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });
    expect(h.posted.filter((m) => m.type === "listRepoSessions")).toHaveLength(1);

    accept = true;
    click(h.window, h.doc.querySelector(".rail-note-retry") as HTMLElement);
    expect(h.posted.filter((m) => m.type === "listRepoSessions")).toHaveLength(2);
    expect([...h.doc.querySelectorAll(".rail-note")].map((e) => e.textContent))
      .not.toContain("Couldn't load these conversations. Retry");
  });

  it("fans out to the remaining repos only once a preview comes back", () => {
    const { doc, window, posted } = boot();
    const probes = () => posted.filter((p) => p.type === "listRepoSessions").map((p) => p.cwd);
    expect(probes()).toHaveLength(1);

    // Whichever repo the probe picked — asserting on the probe rather than on a
    // hardcoded name keeps this independent of the rail's ordering rule.
    const probed = probes()[0];
    dispatch(window, {
      type: "repoSessions",
      cwd: probed,
      entries: [row("p1", probed, "first preview", 4)],
      dots: {},
      total: 1,
    });

    // The answer proves the capability; the rest of the catalog is now worth asking.
    expect(probes().length).toBeGreaterThan(1);
    const probedLabel = repos.find((r) => r.cwd === probed)!.label;
    expect(sessionNames(doc, repoNames(doc).indexOf(probedLabel))).toEqual(["first preview"]);
  });

  it("previews three sessions per repo and expands in place", () => {
    const { doc, window } = boot();
    dispatch(window, sessionsFrame([
      row("a1", "/work/alpha", "one", 9),
      row("a2", "/work/alpha", "two", 8),
      row("a3", "/work/alpha", "three", 7),
      row("a4", "/work/alpha", "four", 6),
    ]));
    const alphaIndex = repoNames(doc).indexOf("alpha");
    expect(sessionNames(doc, alphaIndex)).toEqual(["one", "two", "three"]);

    const more = doc.querySelectorAll(".rail-repo")[alphaIndex].querySelector(".rail-more") as HTMLElement;
    // One step, no counters — never "Show N more" (three disagreeing totals).
    expect(more.textContent).toBe("Show more");
    expect(more.textContent).not.toMatch(/\d/);
    click(window, more);
    expect(sessionNames(doc, repoNames(doc).indexOf("alpha"))).toEqual(["one", "two", "three", "four"]);
    const less = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")]
      .querySelector(".rail-more") as HTMLElement;
    expect(less.textContent).toBe("Show less");
    expect(less.textContent).not.toMatch(/\d/);
  });

  it("reopens a session in its own repo, carrying that session's cwd", () => {
    const { doc, window, posted } = boot();
    dispatch(window, {
      type: "repoSessions",
      cwd: "/work/beta",
      entries: [row("b1", "/work/beta/sub", "beta one", 4)],
      dots: {},
      total: 1,
    });
    const betaIndex = repoNames(doc).indexOf("beta");
    const session = doc.querySelectorAll(".rail-repo")[betaIndex].querySelector(".rail-session") as HTMLElement;
    click(window, session);
    expect(posted.filter((p) => p.type === "resumeSession")).toEqual([
      // The session's OWN cwd, not the repo row's — a worktree session lives in a
      // deeper checkout and the host resolves sessions by cwd.
      { type: "resumeSession", id: "b1", cwd: "/work/beta/sub", claim: true },
    ]);
  });

  // The catalog naming the new repo arrives before that repo's session list, so
  // without a guard the rail paints the previous project's conversations under
  // the new project's name.
  it("never shows the previous repo's sessions under the repo just switched to", () => {
    const { doc, window } = boot("/work/alpha");
    dispatch(window, sessionsFrame([row("a1", "/work/alpha", "alpha secret", 9)]));
    expect(sessionNames(doc, repoNames(doc).indexOf("alpha"))).toEqual(["alpha secret"]);

    dispatch(window, { type: "repos", entries: repos, selectedCwd: "/work/beta", activeCwd: "/work/beta" });
    // Beta has no preview of its own here, so it shows nothing — and crucially
    // NOT alpha's conversation, which is the bleed this guards.
    expect(sessionNames(doc, repoNames(doc).indexOf("beta"))).toEqual([]);
    // Alpha keeps its own rows as a sibling rather than dropping to a spinner:
    // we already hold them, and walking away is not a reason to forget them.
    expect(sessionNames(doc, repoNames(doc).indexOf("alpha"))).toEqual(["alpha secret"]);

    // ...and the real list restores rows.
    dispatch(window, sessionsFrame([row("b1", "/work/beta", "beta one", 4)]));
    expect(sessionNames(doc, repoNames(doc).indexOf("beta"))).toEqual(["beta one"]);
  });

  // With the history popover searching, the host's unfiltered first page is
  // rejected by the popover (it wants its filtered view back). That page is the
  // only unfiltered one the rail will see, so dropping it wholesale left the rail
  // pinned on "Loading…" until the search was cleared or the page refreshed.
  it("still fills after a repo switch made with a history search open", () => {
    const { doc, window } = boot("/work/alpha");
    dispatch(window, sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]));

    // Open history and type a query.
    click(window, doc.getElementById("history-btn") as HTMLElement);
    const search = doc.querySelector(".history-search") as HTMLInputElement;
    search.value = "beta";
    search.dispatchEvent(new (window as any).Event("input", { bubbles: true }));

    dispatch(window, { type: "repos", entries: repos, selectedCwd: "/work/beta", activeCwd: "/work/beta" });
    // The host's unfiltered list for the new repo — what the popover rejects.
    dispatch(window, sessionsFrame([row("b1", "/work/beta", "beta one", 4)]));

    expect(sessionNames(doc, repoNames(doc).indexOf("beta"))).toEqual(["beta one"]);
  });

  // Switching INTO a repo we already previewed must show what we know at once —
  // the rows are in hand, so a spinner there would be theatre.
  it("keeps the repo you switch into showing the sessions already known", () => {
    const { doc, window } = boot("/work/alpha");
    dispatch(window, sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]));
    dispatch(window, {
      type: "repoSessions", cwd: "/work/beta", entries: [row("b1", "/work/beta", "beta one", 4)], dots: {}, total: 1,
    });

    dispatch(window, { type: "repos", entries: repos, selectedCwd: "/work/beta", activeCwd: "/work/beta" });
    const beta = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("beta")];
    expect([...beta.querySelectorAll(".rail-session-name")].map((e) => e.textContent)).toEqual(["beta one"]);
    // No spinner in the section we switched INTO. (Repos we have never previewed
    // still show one — they really have nothing yet.)
    expect(beta.querySelector(".rail-note")).toBe(null);
  });

  // Two caps deep: the host's `total` counts hidden subagent rows, and expansion
  // itself stops at RAIL_EXPANDED. The control never prints a count (scar: a
  // "Show 25 more" once revealed 17 and stranded 8).
  it("reveals up to the expand cap with an unnumbered Show more", () => {
    const { doc, window } = boot();
    dispatch(window, sessionsFrame(
      Array.from({ length: 28 }, (_, i) => row(`a${i}`, "/work/alpha", `s${i}`, 100 - i)),
    ));
    const more = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")]
      .querySelector(".rail-more") as HTMLElement;
    expect(more.textContent).toBe("Show more");
    expect(more.textContent).not.toMatch(/\d/);
    click(window, more);
    expect(sessionNames(doc, repoNames(doc).indexOf("alpha"))).toHaveLength(20);
  });

  // `total` counts index slots including subagent sessions the host hides, so a
  // count-derived button can promise rows that do not exist.
  it("never offers a Show-more that reveals nothing", () => {
    const { doc, window } = boot();
    dispatch(window, {
      type: "repoSessions",
      cwd: "/work/beta",
      // The host counted 7 index slots but only 2 are user sessions — the rest
      // are hidden subagent rows. Expanding could never produce a third.
      entries: [row("b1", "/work/beta", "one", 4), row("b2", "/work/beta", "two", 3)],
      dots: {},
      total: 7,
    });
    const section = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("beta")];
    expect([...section.querySelectorAll(".rail-session-name")].map((e) => e.textContent))
      .toEqual(["one", "two"]);
    expect(section.querySelector(".rail-more")).toBe(null);
  });

  // The host folds path case only on Windows, because only there is it
  // insignificant. A client that folded everywhere merged two real Linux
  // checkouts into one identity — so one project rendered the other's
  // conversations, and clicking a row acted on the wrong checkout.
  it("keeps POSIX repos that differ only by case apart", () => {
    const cased = [
      { cwd: "/work/Foo", label: "Foo", available: true, pinned: false, updatedAt: 30 },
      { cwd: "/work/foo", label: "foo", available: true, pinned: false, updatedAt: 20 },
    ];
    const h = bootWebview({ remote: true, beforeScripts: withRail });
    dispatch(h.window, { type: "repos", entries: cased, selectedCwd: "/work/Foo", activeCwd: "/work/Foo" });
    // Newer than the sibling's stamp: the rail orders projects by their newest
    // CONVERSATION, and a fixture whose session predates the sibling's catalog
    // entry would be asserting an order the sort no longer promises.
    dispatch(h.window, sessionsFrame([row("f1", "/work/Foo", "upper only", 30)]));

    expect(repoNames(h.doc)).toEqual(["Foo", "foo"]);
    expect(sessionNames(h.doc, 0)).toEqual(["upper only"]);
    // The lower-case sibling is a different repo and must not borrow those rows.
    expect(sessionNames(h.doc, 1)).toEqual([]);
  });

  // A backslash is an ordinary filename character on POSIX, so it must not be
  // read as Windows syntax and normalised away.
  it("keeps POSIX repos apart when their names contain a backslash", () => {
    const odd = [
      { cwd: "/srv/Foo\\bar", label: "Foo-bar", available: true, pinned: false, updatedAt: 30 },
      { cwd: "/srv/foo\\bar", label: "foo-bar", available: true, pinned: false, updatedAt: 20 },
    ];
    const h = bootWebview({ remote: true, beforeScripts: withRail });
    dispatch(h.window, { type: "repos", entries: odd, selectedCwd: "/srv/Foo\\bar", activeCwd: "/srv/Foo\\bar" });
    dispatch(h.window, sessionsFrame([row("o1", "/srv/Foo\\bar", "upper only", 30)]));

    expect(sessionNames(h.doc, 0)).toEqual(["upper only"]);
    expect(sessionNames(h.doc, 1)).toEqual([]);
  });

  it("still treats Windows repos spelled differently as one", () => {
    const cased = [
      { cwd: "C:\\Work\\Alpha\\", label: "Alpha", available: true, pinned: false, updatedAt: 30 },
    ];
    const h = bootWebview({ remote: true, beforeScripts: withRail });
    // The host's own frames vary drive-letter case and slash direction freely.
    dispatch(h.window, { type: "repos", entries: cased, selectedCwd: "c:/work/alpha", activeCwd: "c:/work/alpha" });
    dispatch(h.window, sessionsFrame([row("w1", "C:\\Work\\Alpha", "windows row", 9)]));
    expect(sessionNames(h.doc, 0)).toEqual(["windows row"]);
  });

  // Projects are not pinnable here at all: no marker, no menu item. The menu
  // carries only the destructive act, which is the one thing worth hiding behind
  // an extra click.
  it("offers no way to pin a project, and no marker for one", () => {
    const { doc, window } = boot();
    const section = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("beta")];
    expect(section.querySelector(".rail-pin-mark")).toBe(null);
    const menu = openMenu(window, section.querySelector(".rail-repo-head") as HTMLElement);
    expect(menuItem(menu, "Pin project")).toBe(undefined);
    expect(menuItem(menu, "Clear all history")).not.toBe(undefined);
  });

  // Nothing marks the live or the selected project — the highlighted
  // conversation locates it, and the header names it.
  it("marks neither the live nor the selected project", () => {
    const { doc } = boot();
    expect(doc.querySelector(".rail-repo-live")).toBe(null);
    expect(doc.querySelector(".rail-repo.selected")).toBe(null);
  });

  describe("pinned conversations", () => {
    const pinnedFrame = (entries: unknown[]) => ({ type: "pinnedSessions", entries, dots: {} });
    const pinned = (id: string, cwd: string, name: string, at: number) =>
      ({ ...row(id, cwd, name), pinnedAt: at });

    it("pins immediately, preserves a newer unpin through stale replies, and fixes cached row controls", () => {
      const { doc, window, posted } = boot("/work/alpha");
      const a = row("a1", "/work/alpha", "alpha one", 9);
      dispatch(window, { ...pinnedFrame([]), pinRequests: true });
      dispatch(window, sessionsFrame([a]));
      click(window, menuItem(openMenu(window, doc.querySelector('.rail-repo [data-session-id="a1"]')!), "Pin conversation")!);
      expect(doc.querySelector('.rail-pinned [data-session-id="a1"]')).not.toBeNull();
      expect(menuItem(openMenu(window, doc.querySelector('.rail-repo [data-session-id="a1"]')!), "Unpin conversation")).toBeTruthy();
      const pin = posted.find((m) => m.type === "toggleSessionPin")!;
      expect(pin.requestId).toEqual(expect.any(String));
      click(window, menuItem(openMenu(window, doc.querySelector('.rail-pinned [data-session-id="a1"]')!), "Unpin conversation")!);
      const unpin = posted.filter((m) => m.type === "toggleSessionPin")[1];
      expect(unpin.pinned).toBe(false);
      expect(doc.querySelector(".rail-pinned")).toBeNull();
      dispatch(window, { ...pinnedFrame([{ ...a, pinnedAt: 10 }]), pinRequests: true, requestId: pin.requestId });
      expect(doc.querySelector(".rail-pinned")).toBeNull();
      dispatch(window, { ...pinnedFrame([]), pinRequests: true, requestId: unpin.requestId });
      dispatch(window, sessionsFrame([{ ...a, pinnedAt: 10 }]));
      expect(menuItem(openMenu(window, doc.querySelector('.rail-repo [data-session-id="a1"]')!), "Pin conversation")).toBeTruthy();
    });

    it("does not resurrect a deleted conversation from a pending pin", () => {
      const { doc, window } = boot("/work/alpha");
      dispatch(window, { ...pinnedFrame([]), pinRequests: true });
      dispatch(window, sessionsFrame([row("a1", "/work/alpha", "one", 9)]));
      click(window, menuItem(openMenu(window, doc.querySelector('.rail-repo [data-session-id="a1"]')!), "Pin conversation")!);
      dispatch(window, { type: "sessionRemoved", id: "a1" });
      expect(doc.querySelector('[data-session-id="a1"]')).toBeNull();
    });

    it("rolls back a refused pin and leaves another pending pin visible", () => {
      const { doc, window, posted } = boot("/work/alpha");
      dispatch(window, { ...pinnedFrame([]), pinRequests: true });
      dispatch(window, sessionsFrame([row("a1", "/work/alpha", "one", 9), row("a2", "/work/alpha", "two", 8)]));
      for (const id of ["a1", "a2"]) click(window, menuItem(openMenu(window, doc.querySelector(`.rail-repo [data-session-id="${id}"]`)!), "Pin conversation")!);
      const requests = posted.filter((m) => m.type === "toggleSessionPin");
      dispatch(window, { ...pinnedFrame([]), pinRequests: true, requestId: requests[0].requestId });
      expect(doc.querySelector('.rail-pinned [data-session-id="a1"]')).toBeNull();
      expect(doc.querySelector('.rail-pinned [data-session-id="a2"]')).not.toBeNull();
    });

    it("shows no Pinned group until something is pinned", () => {
      const { doc } = boot();
      expect([...doc.querySelectorAll(".rail-head-title")].map((e) => e.textContent)).toEqual(["Projects"]);
    });

    it("lifts pinned conversations above Projects, newest pin first", () => {
      const { doc, window } = boot();
      dispatch(window, pinnedFrame([
        pinned("b1", "/work/beta", "beta thing", 20),
        pinned("a1", "/work/alpha", "alpha thing", 10),
      ]));
      const heads = [...doc.querySelectorAll(".rail-head-title")].map((e) => e.textContent);
      expect(heads[0]).toBe("Pinned");
      expect(heads).toContain("Projects");
      expect(heads).not.toContain("Recent");
    });

    // Out of its project, a row has to say where it came from — two "Untitled"
    // conversations are otherwise identical, and opening the wrong one moves the tab.
    it("names each pinned row's repo", () => {
      const { doc, window } = boot();
      dispatch(window, pinnedFrame([pinned("b1", "/work/beta", "beta thing", 20)]));
      expect(doc.querySelector(".rail-pinned .rail-session-repo")?.textContent).toBe("beta");
    });

    // Two checkouts can share a leaf name; the host already disambiguates them
    // in the catalog, so the pinned row must use that label rather than
    // recomputing a leaf and showing "project" twice.
    it("uses the catalog's disambiguated repo label", () => {
      const { doc, window } = boot();
      const dupes = [
        { cwd: "/work/client/proj", label: "client/proj", available: true, pinned: false, updatedAt: 30 },
        { cwd: "/work/archive/proj", label: "archive/proj", available: true, pinned: false, updatedAt: 20 },
      ];
      dispatch(window, { type: "repos", entries: dupes, selectedCwd: "/work/client/proj", activeCwd: "/work/client/proj" });
      dispatch(window, pinnedFrame([
        pinned("p1", "/work/client/proj", "one", 20),
        pinned("p2", "/work/archive/proj", "two", 10),
      ]));
      expect([...doc.querySelectorAll(".rail-pinned .rail-session-repo")].map((e) => e.textContent))
        .toEqual(["client/proj", "archive/proj"]);
    });

    it("reopens a pinned conversation in its own repo", () => {
      const { doc, window, posted } = boot("/work/alpha");
      dispatch(window, pinnedFrame([pinned("b1", "/work/beta/sub", "beta thing", 20)]));
      click(window, doc.querySelector(".rail-pinned .rail-session") as HTMLElement);
      expect(posted.filter((p) => p.type === "resumeSession")).toEqual([
        { type: "resumeSession", id: "b1", cwd: "/work/beta/sub", claim: true },
      ]);
    });

    // A host that never sends `pinnedSessions` drops `toggleSessionPin`, so a
    // pin offered there is a control that does nothing. Capability, not version.
    // The menu itself still exists — rename and delete do not depend on pinning.
    it("offers no pin control against a host that never mentions pinning", () => {
      const { doc, window } = boot("/work/alpha");
      dispatch(window, sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]));
      const menu = openMenu(window, doc.querySelector(".rail-session") as HTMLElement);
      expect(menuItem(menu, "Pin conversation")).toBe(undefined);
      expect(menuItem(menu, "Rename")).not.toBe(undefined);
      // The rows themselves still work — only the one affordance is withheld.
      expect(sessionNames(doc, repoNames(doc).indexOf("alpha"))).toEqual(["alpha one"]);
    });

    it("offers the pin once the host has proved it handles pinning", () => {
      const { doc, window } = boot("/work/alpha");
      // An EMPTY frame is proof enough — that is what a capable host with no
      // pins yet sends, and it must not be mistaken for silence.
      dispatch(window, pinnedFrame([]));
      dispatch(window, sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]));
      const menu = openMenu(window, doc.querySelector(".rail-session") as HTMLElement);
      expect(menuItem(menu, "Pin conversation")).not.toBe(undefined);
    });

    it("pins from an ordinary project row, naming that row's own repo", () => {
      const { doc, window, posted } = boot("/work/alpha");
      dispatch(window, pinnedFrame([]));
      dispatch(window, sessionsFrame([row("a1", "/work/alpha/wt", "alpha one", 9)]));
      const section = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
      const menu = openMenu(window, section.querySelector(".rail-session") as HTMLElement);
      click(window, menuItem(menu, "Pin conversation")!);
      expect(posted.filter((p) => p.type === "toggleSessionPin")).toEqual([
        { type: "toggleSessionPin", id: "a1", cwd: "/work/alpha/wt", pinned: true },
      ]);
    });

    // The Pinned group is where a pinned conversation is unpinned — there is no
    // pin glyph on the row any more, so the group IS the statement that it is
    // pinned, and its menu is where that is undone.
    it("unpins from the Pinned group", () => {
      const { doc, window, posted } = boot();
      dispatch(window, pinnedFrame([pinned("b1", "/work/beta", "beta thing", 20)]));
      const menu = openMenu(window, doc.querySelector(".rail-pinned .rail-session") as HTMLElement);
      click(window, menuItem(menu, "Unpin conversation")!);
      expect(posted.filter((p) => p.type === "toggleSessionPin")).toEqual([
        { type: "toggleSessionPin", id: "b1", cwd: "/work/beta", pinned: false },
      ]);
    });

    it("offers Pin only in the row's menu, and pins from there without opening the row", () => {
      const { doc, window, posted } = boot("/work/alpha");
      dispatch(window, pinnedFrame([pinned("b1", "/work/beta", "beta thing", 20)]));
      dispatch(window, sessionsFrame([row("a1", "/work/alpha/wt", "alpha one", 9)]));
      for (const actions of doc.querySelectorAll(".rail-session-actions")) expect(actions.querySelectorAll("button")).toHaveLength(1);
      click(window, menuItem(openMenu(window, doc.querySelector('.rail-repo [data-session-id="a1"]')!), "Pin conversation")!);
      expect(posted.filter((p) => p.type === "toggleSessionPin")).toEqual([
        { type: "toggleSessionPin", id: "a1", cwd: "/work/alpha/wt", pinned: true },
      ]);
      expect(posted.filter((p) => p.type === "resumeSession")).toEqual([]);
    });

    // The menu button is a real <button> inside a row that also answers
    // Enter/Space. Without a target check the key bubbles and does both — opening
    // the menu AND opening a conversation that may live in another project,
    // moving the whole tab.
    it("opens the menu by keyboard without also opening the conversation", () => {
      const { doc, window, posted } = boot("/work/alpha");
      dispatch(window, pinnedFrame([]));
      dispatch(window, sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]));
      const btn = doc.querySelector(".rail-session-actions .rail-menu-btn") as HTMLElement;

      // A real button fires click on Enter; the keydown bubbles to the row too.
      btn.dispatchEvent(new (window as any).KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      click(window, btn);

      expect(doc.querySelector(".rail-menu")).not.toBe(null);
      expect(posted.filter((p) => p.type === "resumeSession")).toEqual([]);
    });

    // Opening the menu must not also open the conversation.
    it("does not resume when the menu is opened", () => {
      const { doc, window, posted } = boot("/work/alpha");
      dispatch(window, pinnedFrame([]));
      dispatch(window, sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]));
      const section = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
      openMenu(window, section.querySelector(".rail-session") as HTMLElement);
      expect(posted.filter((p) => p.type === "resumeSession")).toEqual([]);
    });

    // Rename and delete are authorized by the host against a REPO, and the host
    // only knows which one from this field — without it every row the rail draws
    // from a project it has not selected is refused.
    it("names the row's own repo when deleting", async () => {
      const { doc, window, posted } = boot("/work/alpha");
      dispatch(window, pinnedFrame([]));
      dispatch(window, sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]));
      const menu = openMenu(window, doc.querySelector(".rail-session") as HTMLElement);
      click(window, menuItem(menu, "Delete")!);
      click(window, doc.querySelector(".confirm-btn.confirm-danger") as HTMLElement);
      // uiConfirm resolves a promise, so the post lands a microtask later.
      await Promise.resolve();
      expect(posted.filter((p) => p.type === "deleteSession")).toEqual([
        { type: "deleteSession", id: "a1", name: "alpha one", cwd: "/work/alpha" },
      ]);
    });
  });

  // The conversations are the point of the rail, and they were the one thing a
  // keyboard could not reach — repo names and pin buttons are real <button>s,
  // the rows were bare divs with an onclick.
  it("lets a keyboard reach and open a conversation", () => {
    const { doc, window, posted } = boot("/work/alpha");
    dispatch(window, sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]));
    const first = doc.querySelector(".rail-session") as HTMLElement;
    expect(first.getAttribute("role")).toBe("button");
    expect(first.tabIndex).toBe(0);

    first.dispatchEvent(new (window as any).KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(posted.filter((p) => p.type === "resumeSession")).toEqual([
      { type: "resumeSession", id: "a1", cwd: "/work/alpha", claim: true },
    ]);
  });

  it("offers no session rows for an unavailable checkout", () => {
    const { doc } = boot();
    const offlineIndex = repoNames(doc).indexOf("offline");
    const section = doc.querySelectorAll(".rail-repo")[offlineIndex];
    expect(section.classList.contains("unavailable")).toBe(true);
    expect(section.querySelector(".rail-note")?.textContent).toBe("Unavailable");
  });

  describe("new session", () => {
    const addFor = (doc: Document, label: string) =>
      doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf(label)]
        .querySelector('.rail-action-btn[title="New session here"]');

    it("starts directly in the repo already selected", () => {
      const { doc, window, posted } = boot("/work/alpha");
      click(window, addFor(doc, "alpha") as HTMLElement);
      expect(posted.filter((p) => p.type === "newSession")).toEqual([{ type: "newSession", draftId: expect.any(String) }]);
      expect(posted.filter((p) => p.type === "selectRepo")).toEqual([]);
    });

    // The browser page arms an "open this repo's newest session" bridge on every
    // outbound selectRepo. A cross-repo New would race that bridge and could land
    // on an existing conversation, so the control is not offered where it cannot
    // keep its promise.
    it("is not offered for a project that is not selected", () => {
      const { doc } = boot("/work/alpha");
      expect(addFor(doc, "alpha")).not.toBe(null);
      expect(addFor(doc, "beta")).toBe(null);
      expect(addFor(doc, "gamma")).toBe(null);
    });
  });

  // Archiving exists so the rail can be a list of what you are working on rather
  // than everything you have ever opened. It is DERIVED, never a stored section:
  // one timestamped choice per project plus an age rule, both measured against
  // that project's newest conversation. Which is what makes "work in it and it
  // comes back" free — activity newer than the choice simply outranks it, and
  // there is no second flag to fall out of step.
  describe("archived projects", () => {
    const DAY = 24 * 60 * 60 * 1000;
    const ago = (days: number) => Date.now() - days * DAY;

    /** A catalog whose stamps are real clock time, so the 30-day rule means
     *  something. `archived`/`archivedAt` present = a host that can record the
     *  choice; the fixtures above deliberately omit them. */
    const repo = (
      label: string,
      updatedAt: number,
      extra: Record<string, unknown> = {},
    ) => ({
      cwd: `/work/${label}`,
      label,
      available: true,
      pinned: false,
      updatedAt,
      archived: false,
      archivedAt: 0,
      ...extra,
    });

    const heads = (doc: Document) =>
      [...doc.querySelectorAll(".rail-head-title")].map((e) => e.textContent);
    const sectionRepos = (doc: Document, which: "projects" | "archived") =>
      [...(doc.querySelector(`.rail-list.rail-${which}`)?.querySelectorAll(".rail-repo-label") ?? [])]
        .map((e) => e.textContent);

    /** Five projects: one selected, three recent (which the floor would protect
     *  anyway), and two long-idle ones past the floor. */
    function bootArchive(overrides: Record<string, Record<string, unknown>> = {}, remote = true) {
      const catalog = [
        repo("home", ago(0), overrides.home),
        repo("one", ago(1), overrides.one),
        repo("two", ago(2), overrides.two),
        repo("three", ago(3), overrides.three),
        repo("stale", ago(80), overrides.stale),
        repo("ancient", ago(400), overrides.ancient),
      ];
      const h = bootWebview({ remote, beforeScripts: withRail });
      dispatch(h.window, { type: "repos", entries: catalog, selectedCwd: "/work/home", activeCwd: "/work/home" });
      // Give every project rows, so activity is read from conversations rather
      // than from the catalog's directory mtime.
      dispatch(h.window, sessionsFrame([row("h1", "/work/home", "home one", ago(0))]));
      for (const r of catalog.slice(1)) {
        dispatch(h.window, {
          type: "repoSessions",
          cwd: r.cwd,
          entries: [row(`${r.label}1`, r.cwd, `${r.label} one`, r.updatedAt)],
          dots: {},
          total: 1,
        });
      }
      return h;
    }

    it("archives the project you are standing in", () => {
      // Owner, 2026-09-06: "we can stay inside.... now in the archive. archive
      // is just a way we group projects." The rail used to refuse to file the
      // open project under Archived, so Archive on the project a machine boots
      // into stored the choice and changed nothing on screen -- indistinguishable
      // from a dead button. An explicit choice outranks the heuristic.
      const h = bootArchive({}, true);
      const head = (name: string) => [...h.doc.querySelectorAll(".rail-repo-head")]
        .find((el) => el.querySelector(".rail-repo-label")?.textContent === name)!;
      click(h.window, menuItem(openMenu(h.window, head("home")), "Archive project")!);
      expect(h.posted).toContainEqual({ type: "setRepoArchived", cwd: "/work/home", archived: true });
      const catalog = ["home", "one", "two", "three", "stale", "ancient"].map((name) =>
        repo(name, ago(0), name === "home" ? { archived: true, archivedAt: Date.now() } : {}));
      dispatch(h.window, { type: "repos", entries: catalog, selectedCwd: "/work/home", activeCwd: "/work/home" });
      expect(sectionRepos(h.doc, "projects")).not.toContain("home");
      const archiveButton = [...h.doc.querySelectorAll(".rail-head-btn")]
        .find((el) => el.textContent?.includes("Project Archive"))!;
      click(h.window, archiveButton);
      expect(sectionRepos(h.doc, "archived")).toContain("home");
    });

    it.each([false, true])("archives and restores through the catalog on desktop/remote=%s", (remote) => {
      const h = bootArchive({}, remote);
      const head = (name: string) => [...h.doc.querySelectorAll(".rail-repo-head")]
        .find((el) => el.querySelector(".rail-repo-label")?.textContent === name)!;
      click(h.window, menuItem(openMenu(h.window, head("one")), "Archive project")!);
      expect(h.posted).toContainEqual({ type: "setRepoArchived", cwd: "/work/one", archived: true });
      const catalog = ["home", "one", "two", "three", "stale", "ancient"].map((name) =>
        repo(name, ago(0), name === "one" ? { archived: true, archivedAt: Date.now() } : {}));
      dispatch(h.window, { type: "repos", entries: catalog, selectedCwd: "/work/home", activeCwd: "/work/home" });
      expect(sectionRepos(h.doc, "projects")).not.toContain("one");
      const archiveButton = [...h.doc.querySelectorAll(".rail-head-btn")]
        .find((el) => el.textContent?.includes("Project Archive"))!;
      click(h.window, archiveButton);
      expect(sectionRepos(h.doc, "archived")).toContain("one");
      click(h.window, menuItem(openMenu(h.window, head("one")), "Move to Projects")!);
      expect(h.posted).toContainEqual({ type: "setRepoArchived", cwd: "/work/one", archived: false });
      dispatch(h.window, {
        type: "repos", selectedCwd: "/work/home", activeCwd: "/work/home",
        entries: catalog.map((r) => r.label === "one" ? { ...r, archived: false } : r),
      });
      expect(sectionRepos(h.doc, "projects")).toContain("one");
      h.window.close();
    });

    it.each([false, true])("age grouping keeps conversation actions usable on desktop/remote=%s", (remote) => {
      const h = bootArchive({}, remote);
      click(h.window, [...h.doc.querySelectorAll(".rail-head-btn")]
        .find((el) => el.textContent?.includes("Project Archive"))!);
      const stale = [...h.doc.querySelectorAll(".rail-archived .rail-repo")]
        .find((el) => el.querySelector(".rail-repo-label")?.textContent === "stale")!;
      expect(stale).toBeTruthy();
      const menu = openMenu(h.window, stale.querySelector(".rail-repo-head")!);
      expect(usableItem(menu, "Move to Projects")).toBe(true);
      expect(usableItem(menu, "Clear all history")).toBe(true);
      h.doc.dispatchEvent(new h.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      h.posted.length = 0;
      click(h.window, stale.querySelector('[data-session-id="stale1"]')!);
      expect(h.posted).toContainEqual(expect.objectContaining({ type: "resumeSession", id: "stale1", cwd: "/work/stale" }));
      expect(h.posted.some((m) => m.type === "setRepoArchived")).toBe(false);
      h.window.close();
    });

    it("drops long-idle projects into a folded Project Archive section", () => {
      const { doc } = bootArchive();
      // Project Archive starts folded.
      expect(heads(doc)).toContain("Projects");
      expect(heads(doc)).toContain("Project Archive");
      expect(heads(doc)).not.toContain("Recent");
      expect(sectionRepos(doc, "projects")).toEqual(["home", "one", "three", "two"]);
      expect(doc.querySelector(".rail-list.rail-archived")).toBe(null);
      // No count badge on the group header (styled like the others).
      expect(doc.querySelector(".rail-head-count")).toBe(null);
    });

    it("opens and remembers the Project Archive section", () => {
      const { doc, window } = bootArchive();
      const archivedBtn = [...doc.querySelectorAll(".rail-head-btn")]
        .find((b) => (b.textContent || "").includes("Project Archive")) as HTMLElement;
      click(window, archivedBtn);
      expect(sectionRepos(doc, "archived")).toEqual(["ancient", "stale"]);
      // Whether it is open is the same kind of answer as a project fold, so it
      // keeps the same company and survives a reload.
      const key = Object.keys(window.localStorage).find((k) => k.startsWith("grok.remote.railShape"));
      const saved = JSON.parse(window.localStorage.getItem(key as string));
      expect(saved.groupCollapsed.archived).toBe(false);
      expect(saved.archiveOpen).toBe(true);
    });

    // Coming back from three weeks away must not archive everything at once and
    // leave a rail that reads as broken.
    it("never lets the age rule empty the Projects section", () => {
      const catalog = [
        repo("home", ago(200)),
        repo("a", ago(210)),
        repo("b", ago(220)),
        repo("c", ago(230)),
        repo("d", ago(240)),
      ];
      const h = bootWebview({ remote: true, beforeScripts: withRail });
      dispatch(h.window, { type: "repos", entries: catalog, selectedCwd: "/work/home", activeCwd: "/work/home" });
      // Every project's rows, because the age rule only ever runs on rows it
      // actually has — see the guess test above.
      dispatch(h.window, sessionsFrame([row("h1", "/work/home", "home one", ago(200))]));
      for (const r of catalog.slice(1)) {
        dispatch(h.window, {
          type: "repoSessions",
          cwd: r.cwd,
          entries: [row(`${r.label}1`, r.cwd, `${r.label} one`, r.updatedAt)],
          dots: {},
          total: 1,
        });
      }
      // The three newest besides the one you are in, plus the one you are in.
      expect(sectionRepos(h.doc, "projects")).toEqual(["a", "b", "c", "home"]);
      expect(h.doc.querySelector(".rail-list.rail-archived")).toBe(null);
      // One age-archived project remains folded under Project Archive.
      const archivedBtn = [...h.doc.querySelectorAll(".rail-head-btn")]
        .find((b) => (b.textContent || "").includes("Project Archive"));
      expect(archivedBtn).toBeTruthy();
    });

    // The age rule needs to know when a project was last worked in, and the only
    // honest source for that is the project's own conversations. The catalog's
    // stamp is the session DIRECTORY's mtime, which does not move when you
    // continue an existing conversation — so against an extension too old to
    // list another project's sessions (v2.3.1 has no `listRepoSessions` at all)
    // it would file a project you use every day under Archived, silently.
    it("never archives on a guess when the host cannot list the project's rows", () => {
      const catalog = [
        { cwd: "/work/home", label: "home", available: true, pinned: false, updatedAt: Date.now() },
        // Used daily, in one long-running conversation — so its directory has
        // not been written to in a year, and its catalog stamp says so.
        { cwd: "/work/daily", label: "daily", available: true, pinned: false, updatedAt: ago(400) },
        { cwd: "/work/other", label: "other", available: true, pinned: false, updatedAt: ago(401) },
        { cwd: "/work/third", label: "third", available: true, pinned: false, updatedAt: ago(402) },
        { cwd: "/work/fourth", label: "fourth", available: true, pinned: false, updatedAt: ago(403) },
      ];
      const h = bootWebview({ remote: true, beforeScripts: withRail });
      dispatch(h.window, { type: "repos", entries: catalog, selectedCwd: "/work/home", activeCwd: "/work/home" });

      // No `repoSessions` ever answers — the whole point. Not even the projects
      // past the floor may be archived.
      expect([...h.doc.querySelectorAll(".rail-head-title")].map((e) => e.textContent))
        .not.toContain("Project Archive");
      expect(sectionRepos(h.doc, "projects")).toHaveLength(5);
    });

    // A rail that files the conversation on screen under "Archived" is
    // describing the screen wrongly, whatever the dates say.
    it("never archives the project you are reading", () => {
      const { doc } = bootArchive({ home: { archived: true, archivedAt: Date.now() } });
      expect(sectionRepos(doc, "projects")).toContain("home");
    });

    it("archives on request, and asks the host to remember it", () => {
      const { doc, window, posted } = bootArchive();
      const one = doc.querySelectorAll(".rail-repo")[1];
      const menu = openMenu(window, one.querySelector(".rail-repo-head") as HTMLElement);
      // First in the menu: putting a project away is the everyday act, and it
      // must be reachable without passing the delete.
      expect((menu.querySelector(".rail-menu-item") as HTMLElement).textContent).toContain("Archive project");
      click(window, menuItem(menu, "Archive project") as HTMLElement);
      expect(posted.filter((p) => p.type === "setRepoArchived")).toEqual([
        { type: "setRepoArchived", cwd: "/work/one", archived: true },
      ]);
    });

    // The floor holds back the AGE rule only. An explicit Archive on a project
    // you use every day has to take effect, or the control silently does nothing
    // exactly where it is most likely to be used.
    it("honours an explicit archive on a project the floor protects", () => {
      const { doc } = bootArchive({ one: { archived: true, archivedAt: Date.now() } });
      expect(sectionRepos(doc, "projects")).toEqual(["home", "three", "two"]);
      expect(doc.querySelector(".rail-list.rail-archived")).toBe(null);
      expect(heads(doc)).toContain("Project Archive");
    });

    // The whole reason the choice is a timestamp rather than a flag.
    it("brings a project back the moment it is worked in again", () => {
      const { doc, window } = bootArchive({ stale: { archived: true, archivedAt: ago(10) } });
      expect(sectionRepos(doc, "projects")).not.toContain("stale");

      dispatch(window, {
        type: "repoSessions",
        cwd: "/work/stale",
        entries: [row("s2", "/work/stale", "back at it", Date.now())],
        dots: {},
        total: 1,
      });
      expect(sectionRepos(doc, "projects")).toContain("stale");
    });

    // "Keep showing me this one" is a real, stored answer — not the absence of
    // one. Without it the age rule would undo the unarchive on the next render.
    it("keeps an unarchived project visible however idle it is", () => {
      const { doc } = bootArchive({ ancient: { archived: false, archivedAt: Date.now() } });
      expect(sectionRepos(doc, "projects")).toContain("ancient");
    });

    it("moves an archived project back from its own menu", () => {
      const { doc, window, posted } = bootArchive();
      const archivedBtn = [...doc.querySelectorAll(".rail-head-btn")]
        .find((b) => (b.textContent || "").includes("Project Archive")) as HTMLElement;
      click(window, archivedBtn);
      const archivedSection = doc.querySelector(".rail-list.rail-archived") as HTMLElement;
      // By name, not by position: the section is ordered alphabetically, and a
      // test that takes "the first row" asserts the ordering by accident and
      // breaks whenever it changes.
      const staleHead = [...archivedSection.querySelectorAll(".rail-repo-head")]
        .find((h) => (h.querySelector(".rail-repo-label")?.textContent || "") === "stale") as HTMLElement;
      const menu = openMenu(window, staleHead);
      // The verb follows the SECTION, not the stored flag: these two were
      // archived by age and carry no flag at all, so reading the flag would
      // offer "Archive" on a row already sitting under Project Archive.
      expect(menuItem(menu, "Archive project")).toBe(undefined);
      click(window, menuItem(menu, "Move to Projects") as HTMLElement);
      expect(posted.filter((p) => p.type === "setRepoArchived")).toEqual([
        { type: "setRepoArchived", cwd: "/work/stale", archived: false },
      ]);
    });

    // A query answered with "No matches." while the project sits collapsed two
    // inches below is simply wrong.
    it("reaches into Project Archive when searching, and opens it", () => {
      const { doc, window } = bootArchive();
      const search = doc.getElementById("rail-search") as HTMLInputElement;
      click(window, doc.getElementById("rail-search-toggle")!);
      search.value = "ancient";
      search.dispatchEvent(new (window as any).Event("input", { bubbles: true }));

      expect(heads(doc)).toEqual(["Project Archive"]);
      expect(sectionRepos(doc, "archived")).toEqual(["ancient"]);
      // …and says why it cannot be folded while the search is holding it open,
      // rather than offering a button whose click the next render undoes.
      const archivedBtn = [...doc.querySelectorAll(".rail-head-btn")]
        .find((b) => (b.textContent || "").includes("Project Archive")) as HTMLButtonElement;
      expect(archivedBtn.disabled).toBe(true);
    });

    // Capability, never a version: a host that cannot record the choice must not
    // be offered a control that does nothing. The age rule still applies — it
    // needs nothing from the host.
    it("hides the archive control against a host that cannot record it", () => {
      const { doc, window } = boot();
      const beta = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("beta")];
      const menu = openMenu(window, beta.querySelector(".rail-repo-head") as HTMLElement);
      expect(menuItem(menu, "Archive project")).toBe(undefined);
      expect(menuItem(menu, "Clear all history")).not.toBe(undefined);
    });
  });

  // Folder colours: host-persisted, capability-gated the same way as archive
  // (`color` present — even as "" — on every row from a supporting host).
  describe("project folder colours", () => {
    const withColors = (entries = repos) =>
      entries.map((r) => ({ ...r, color: r.cwd === "/work/beta" ? "teal" : "" }));

    it("hides Set color against a host that never sends color", () => {
      // The default `repos` fixture omits `color` entirely — that is an older
      // host, and the control must not appear (capability, never a version).
      const { doc, window } = boot();
      const beta = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("beta")];
      const menu = openMenu(window, beta.querySelector(".rail-repo-head") as HTMLElement);
      expect(menuItem(menu, "Set color")).toBe(undefined);
      expect(menuItem(menu, "Clear all history")).not.toBe(undefined);
      // No tint either — data-repo-color is only set for a non-empty colour.
      expect(beta.querySelector(".rail-twisty")?.getAttribute("data-repo-color")).toBe(null);
    });

    it("offers Set color, opens a swatch picker, and posts setRepoColor", () => {
      const h = bootWebview({ remote: true, beforeScripts: withRail });
      dispatch(h.window, {
        type: "repos",
        entries: withColors(),
        selectedCwd: "/work/alpha",
        activeCwd: "/work/alpha",
      });
      const alpha = h.doc.querySelectorAll(".rail-repo")[repoNames(h.doc).indexOf("alpha")];
      const menu = openMenu(h.window, alpha.querySelector(".rail-repo-head") as HTMLElement);
      expect(menuItem(menu, "Set color")).not.toBe(undefined);
      click(h.window, menuItem(menu, "Set color") as HTMLElement);
      // Menu closes; swatch picker replaces it.
      expect(h.doc.querySelector(".rail-menu")).toBe(null);
      const picker = h.doc.querySelector(".rail-color-picker") as HTMLElement;
      expect(picker).not.toBe(null);
      // Seven options: six hues + none, each with an accessible name.
      const swatches = [...picker.querySelectorAll(".rail-color-swatch")] as HTMLButtonElement[];
      expect(swatches).toHaveLength(7);
      expect(swatches.map((s) => s.getAttribute("aria-label"))).toEqual([
        "None", "Blue", "Teal", "Green", "Amber", "Coral", "Purple",
      ]);
      const blue = swatches.find((s) => s.getAttribute("aria-label") === "Blue")!;
      click(h.window, blue);
      expect(h.posted.filter((p) => p.type === "setRepoColor")).toEqual([
        { type: "setRepoColor", cwd: "/work/alpha", color: "blue" },
      ]);
      expect(h.doc.querySelector(".rail-color-picker")).toBe(null);
      // Optimistic: the folder tints before any repos frame.
      const alphaAfter = h.doc.querySelectorAll(".rail-repo")[repoNames(h.doc).indexOf("alpha")];
      expect(alphaAfter.querySelector(".rail-twisty")?.getAttribute("data-repo-color")).toBe("blue");
    });

    // Two rare settings behind one menu: opening it again for the second is what
    // makes people give up on them.
    it.each([false, true])("leads back to the project's menu after a color or icon, with a mouse too (remote: %s)", (remote) => {
      const h = bootWebview({ remote, beforeScripts: withRail });
      const entries = withColors().map((r) => ({ ...r, icon: "" }));
      dispatch(h.window, { type: "repos", entries, selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });
      const alpha = () => h.doc.querySelectorAll(".rail-repo")[repoNames(h.doc).indexOf("alpha")];
      const menu = () => h.doc.querySelector(".rail-menu") as HTMLElement;
      const value = (label: string) => menuItem(menu(), label)?.querySelector(".rail-menu-value")?.textContent;
      const sent = () => h.posted.filter((p) => p.type === "setRepoColor" || p.type === "setRepoIcon");
      openMenu(h.window, alpha().querySelector(".rail-repo-head") as HTMLElement);

      click(h.window, menuItem(menu(), "Set color")!);
      click(h.window, h.doc.querySelector('.rail-color-picker [data-repo-color="blue"]') as HTMLElement);
      expect(h.doc.querySelector(".rail-color-picker")).toBe(null);
      expect(value("Set color")).toBe("Blue");
      expect(alpha().querySelector(".rail-twisty")?.getAttribute("data-repo-color")).toBe("blue");

      click(h.window, menuItem(menu(), "Set icon")!);
      click(h.window, h.doc.querySelector('.repo-icon-cell[data-icon="cloud"]') as HTMLElement);
      expect(h.doc.querySelector(".repo-icon-picker")).toBe(null);
      expect(value("Set icon")).toBe("Cloud");
      const both = [
        { type: "setRepoColor", cwd: "/work/alpha", color: "blue" },
        { type: "setRepoIcon", cwd: "/work/alpha", icon: "cloud" },
      ];
      expect(sent()).toEqual(both);

      // The current choice writes nothing and leads back as well.
      click(h.window, menuItem(menu(), "Set icon")!);
      click(h.window, h.doc.querySelector('.repo-icon-cell[data-icon="cloud"]') as HTMLElement);
      click(h.window, menuItem(menu(), "Set color")!);
      click(h.window, h.doc.querySelector('.rail-color-picker [data-repo-color="blue"]') as HTMLElement);
      expect(value("Set color")).toBe("Blue");
      expect(sent()).toEqual(both);

      // Escape in a picker is still the way out, and the dots still close their menu.
      click(h.window, menuItem(menu(), "Set color")!);
      h.doc.dispatchEvent(new h.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as any);
      expect(menu()).toBe(null);
      const dots = alpha().querySelector(".rail-menu-btn") as HTMLElement;
      click(h.window, dots);
      click(h.window, menuItem(menu(), "Set color")!);
      click(h.window, h.doc.querySelector('.rail-color-picker [data-repo-color="teal"]') as HTMLElement);
      expect(menu()).not.toBe(null);
      click(h.window, alpha().querySelector(".rail-menu-btn") as HTMLElement);
      expect(menu()).toBe(null);
    });

    it("keeps a confirming color frame and yields to a contradicting one", () => {
      const h = bootWebview({ remote: true, beforeScripts: withRail });
      dispatch(h.window, {
        type: "repos",
        entries: withColors(),
        selectedCwd: "/work/alpha",
        activeCwd: "/work/alpha",
      });
      const alpha = h.doc.querySelectorAll(".rail-repo")[repoNames(h.doc).indexOf("alpha")];
      click(h.window, menuItem(openMenu(h.window, alpha.querySelector(".rail-repo-head") as HTMLElement), "Set color") as HTMLElement);
      click(h.window, [...h.doc.querySelectorAll(".rail-color-swatch")].find((s) => s.getAttribute("aria-label") === "Blue") as HTMLElement);
      expect(h.doc.querySelectorAll(".rail-repo")[repoNames(h.doc).indexOf("alpha")]
        .querySelector(".rail-twisty")?.getAttribute("data-repo-color")).toBe("blue");

      dispatch(h.window, {
        type: "repos",
        entries: withColors().map((r) => r.cwd === "/work/alpha" ? { ...r, color: "blue" } : r),
        selectedCwd: "/work/alpha",
        activeCwd: "/work/alpha",
      });
      expect(h.doc.querySelectorAll(".rail-repo")[repoNames(h.doc).indexOf("alpha")]
        .querySelector(".rail-twisty")?.getAttribute("data-repo-color")).toBe("blue");

      const alpha2 = h.doc.querySelectorAll(".rail-repo")[repoNames(h.doc).indexOf("alpha")];
      click(h.window, menuItem(openMenu(h.window, alpha2.querySelector(".rail-repo-head") as HTMLElement), "Set color") as HTMLElement);
      click(h.window, [...h.doc.querySelectorAll(".rail-color-swatch")].find((s) => s.getAttribute("aria-label") === "Coral") as HTMLElement);
      expect(h.doc.querySelectorAll(".rail-repo")[repoNames(h.doc).indexOf("alpha")]
        .querySelector(".rail-twisty")?.getAttribute("data-repo-color")).toBe("coral");

      dispatch(h.window, {
        type: "repos",
        entries: withColors(),
        selectedCwd: "/work/alpha",
        activeCwd: "/work/alpha",
      });
      expect(h.doc.querySelectorAll(".rail-repo")[repoNames(h.doc).indexOf("alpha")]
        .querySelector(".rail-twisty")?.getAttribute("data-repo-color")).toBe(null);
    });

    it("tints the folder stroke when the catalog carries a colour", () => {
      const h = bootWebview({ remote: true, beforeScripts: withRail });
      dispatch(h.window, {
        type: "repos",
        entries: withColors(),
        selectedCwd: "/work/alpha",
        activeCwd: "/work/alpha",
      });
      const beta = h.doc.querySelectorAll(".rail-repo")[repoNames(h.doc).indexOf("beta")];
      expect(beta.querySelector(".rail-twisty")?.getAttribute("data-repo-color")).toBe("teal");
      // Empty colour does not set the attribute (CSS falls back to default).
      const alpha = h.doc.querySelectorAll(".rail-repo")[repoNames(h.doc).indexOf("alpha")];
      expect(alpha.querySelector(".rail-twisty")?.getAttribute("data-repo-color")).toBe(null);
    });
  });

  // A fold is a preference set at some earlier moment, and the one thing it must
  // never do is hide where you are NOW — corrected when the conversation ARRIVES,
  // rather than by refusing the fold outright.
  describe("the project holding the live conversation", () => {
    it("can still be folded, and stays folded", () => {
      const { doc, window } = boot("/work/alpha");
      dispatch(window, { ...sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]), activeId: "a1" });

      const alpha = () => doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
      const head = alpha().querySelector(".rail-repo-head") as HTMLElement;
      expect(head.getAttribute("aria-expanded")).toBe("true");
      click(window, head);
      expect(alpha().querySelector(".rail-sessions")).toBe(null);

      // Holding the current project open forever made the one section you most
      // often want out of the way the one section you could not fold.
      dispatch(window, { ...sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]), activeId: "a1" });
      expect(alpha().querySelector(".rail-sessions")).toBe(null);
    });

    // A worktree conversation reports the WORKTREE as its cwd, and a worktree is
    // deliberately not a catalog row — so comparing the project's path with the
    // live session's said "not mine", and the project actually holding the open
    // conversation neither highlighted it nor re-opened for it.
    it("recognises its own conversation when that conversation is in a worktree", () => {
      const { doc, window } = boot("/work/alpha");
      const alpha = () => doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
      dispatch(window, sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]));
      click(window, alpha().querySelector(".rail-repo-head") as HTMLElement);
      expect(alpha().querySelector(".rail-sessions")).toBe(null);

      // The host names the worktree, not the checkout — and it lands BEFORE the
      // conversation goes live, so the active cwd is already the worktree at the
      // moment that matters. Sent the other way round, keying the re-open on the
      // active cwd alone still happens to work, and this test proves nothing.
      dispatch(window, { type: "repos", entries: repos, selectedCwd: "/work/alpha", activeCwd: "/work/alpha/.wt" });
      dispatch(window, {
        ...sessionsFrame([{ ...row("w1", "/work/alpha/.wt", "worktree work", 9), worktreeLabel: "feature" }]),
        activeId: "w1",
      });

      expect(alpha().querySelector(".rail-session.active")).not.toBe(null);
      // Keying the re-open on the active cwd alone would miss this entirely: the
      // conversation's cwd is the worktree, the section's is the checkout.
      expect(alpha().querySelector(".rail-sessions")).not.toBe(null);
    });

    it("re-opens a project that was folded before the conversation moved there", () => {
      const { doc, window } = boot("/work/alpha");
      dispatch(window, sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]));
      const alpha = () => doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
      click(window, alpha().querySelector(".rail-repo-head") as HTMLElement);
      expect(alpha().querySelector(".rail-sessions")).toBe(null);

      // The conversation is opened from somewhere else — a phone, the desk, the
      // Pinned group. The fold that was fine a moment ago now hides the answer.
      dispatch(window, { ...sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]), activeId: "a1" });
      expect(alpha().querySelector(".rail-sessions")).not.toBe(null);
    });
  });

  // ---- Rail redesign: four groups, chevron-after, folder icons, collapse ----
  describe("Projects groups", () => {
    const pinnedFrame = (entries: unknown[]) => ({ type: "pinnedSessions", entries, dots: {} });
    const pinned = (id: string, cwd: string, name: string, at: number, updatedAt = at) =>
      ({ ...row(id, cwd, name, updatedAt), pinnedAt: at });

    it("renders PINNED, PROJECTS, PROJECT ARCHIVE in that order when all apply", () => {
      // Explicit archive (not age): the always-visible floor keeps a lone
      // idle project in Projects, so age alone cannot produce archive here.
      const catalog = [
        { cwd: "/work/home", label: "home", available: true, pinned: false, updatedAt: Date.now(), archived: false, archivedAt: 0 },
        { cwd: "/work/old", label: "old", available: true, pinned: false, updatedAt: Date.now(), archived: true, archivedAt: Date.now() - 1000 },
      ];
      const h = bootWebview({ remote: true, beforeScripts: withRail });
      dispatch(h.window, { type: "repos", entries: catalog, selectedCwd: "/work/home", activeCwd: "/work/home" });
      dispatch(h.window, sessionsFrame([row("h1", "/work/home", "home one", Date.now())]));
      dispatch(h.window, {
        type: "repoSessions",
        cwd: "/work/old",
        entries: [row("o1", "/work/old", "old one", Date.now() - 5000)],
        dots: {},
        total: 1,
      });
      dispatch(h.window, pinnedFrame([pinned("h1", "/work/home", "home one", 50, Date.now())]));

      const titles = [...h.doc.querySelectorAll(".rail-head-title")].map((e) => e.textContent);
      expect(titles).toEqual(["Pinned", "Projects", "Project Archive"]);
    });

    it("all group labels use .rail-head and share bold uppercase CSS treatment", async () => {
      const catalog = [
        { cwd: "/work/home", label: "home", available: true, pinned: false, updatedAt: Date.now(), archived: false, archivedAt: 0 },
        { cwd: "/work/old", label: "old", available: true, pinned: false, updatedAt: Date.now(), archived: true, archivedAt: Date.now() - 1000 },
      ];
      const h = bootWebview({ remote: true, beforeScripts: withRail });
      dispatch(h.window, { type: "repos", entries: catalog, selectedCwd: "/work/home", activeCwd: "/work/home" });
      dispatch(h.window, sessionsFrame([row("h1", "/work/home", "home one", Date.now())]));
      dispatch(h.window, {
        type: "repoSessions",
        cwd: "/work/old",
        entries: [row("o1", "/work/old", "old one", Date.now() - 5000)],
        dots: {},
        total: 1,
      });
      dispatch(h.window, pinnedFrame([pinned("h1", "/work/home", "home one", 50, Date.now())]));

      const groupHeads = [...h.doc.querySelectorAll(".rail-head")] as HTMLElement[];
      expect(groupHeads).toHaveLength(3);
      for (const head of groupHeads) {
        // Static PINNED is .rail-head alone; the others are .rail-head.rail-head-fold.
        expect(head.classList.contains("rail-head")).toBe(true);
        const title = head.querySelector(".rail-head-title") as HTMLElement;
        expect(title).toBeTruthy();
        // Applied styles live on the shared class (and .rail-head-title / btn).
        // happy-dom may not load chat.css, so assert the class contract + source.
        expect(title.className).toBe("rail-head-title");
      }
      // Source-level: chat.css forces uppercase + 700 on every group path.
      // (happy-dom may not apply the stylesheet; this still fails if the rule is removed.)
      const { readFileSync } = await import("node:fs");
      const { join } = await import("node:path");
      const css = readFileSync(join(__dirname, "..", "media", "chat.css"), "utf8");
      expect(css).toMatch(/\.rail-head-title,\s*\.rail-view-tab\s*\{[^}]*font-weight:\s*700/s);
      expect(css).toMatch(/\.rail-head-title,\s*\.rail-view-tab\s*\{[^}]*text-transform:\s*uppercase/s);
      expect(css).toMatch(/\.rail-head-btn\s*\{[^}]*font-weight:\s*700/s);
      expect(css).toMatch(/\.rail-head-btn\s*\{[^}]*text-transform:\s*uppercase/s);
    });

    it("omits Project Archive and archive actions when the host omits archive fields (older desktop)", () => {
      // Capability = presence of `archived` on rows. Older desktop hosts strip the fields;
      // age rule and Archive menu must not run.
      const day = 24 * 60 * 60 * 1000;
      const t = (days: number) => Date.now() - days * day;
      const catalog = [
        { cwd: "/work/home", label: "home", available: true, pinned: false, updatedAt: t(0) },
        { cwd: "/work/stale", label: "stale", available: true, pinned: false, updatedAt: t(80) },
        { cwd: "/work/ancient", label: "ancient", available: true, pinned: false, updatedAt: t(400) },
      ];
      const h = bootWebview({ remote: true, beforeScripts: withRail });
      dispatch(h.window, { type: "repos", entries: catalog, selectedCwd: "/work/home", activeCwd: "/work/home" });
      dispatch(h.window, sessionsFrame([row("h1", "/work/home", "home one", t(0))]));
      for (const r of catalog.slice(1)) {
        dispatch(h.window, {
          type: "repoSessions",
          cwd: r.cwd,
          entries: [row(`${r.label}1`, r.cwd, `${r.label} one`, r.updatedAt)],
          dots: {},
          total: 1,
        });
      }
      const { doc, window } = h;
      expect(doc.querySelector(".rail-list.rail-archived")).toBe(null);
      expect([...doc.querySelectorAll(".rail-head-title")].map((e) => e.textContent)).not.toContain(
        "Project Archive",
      );
      // All three stay under Projects (age rule disabled).
      const projectLabels = [
        ...(doc.querySelector(".rail-list.rail-projects")?.querySelectorAll(".rail-repo-label") ?? []),
      ].map((e) => e.textContent).sort();
      expect(projectLabels).toEqual(["ancient", "home", "stale"]);
      const menu = openMenu(window, doc.querySelector(".rail-repo-head") as HTMLElement);
      const labels = [...menu.querySelectorAll("button")].map((b) => (b.textContent || "").trim());
      expect(labels.some((l) => /archive/i.test(l))).toBe(false);
    });

    it("omits Project Archive when no project is archived (deliberate, not a bug)", () => {
      // All projects active — no empty archive band.
      const { doc } = boot();
      const titles = [...doc.querySelectorAll(".rail-head-title")].map((e) => e.textContent);
      expect(titles).not.toContain("Project Archive");
      expect(doc.querySelector(".rail-list.rail-archived")).toBe(null);
    });

    it("PINNED is not collapsible — no head button, no chevron", () => {
      const { doc, window } = boot();
      dispatch(window, pinnedFrame([pinned("b1", "/work/beta", "beta thing", 20)]));
      const pinnedHead = [...doc.querySelectorAll(".rail-head")]
        .find((h) => h.querySelector(".rail-head-title")?.textContent === "Pinned") as HTMLElement;
      expect(pinnedHead).toBeTruthy();
      expect(pinnedHead.querySelector(".rail-head-btn")).toBe(null);
      expect(pinnedHead.querySelector(".rail-head-twisty")).toBe(null);
      expect(doc.querySelector(".rail-list.rail-pinned")).toBeTruthy();
    });

    it("keeps the Projects group chevron after the label and remembers its fold", () => {
      const { doc, window } = boot();
      dispatch(window, sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]));
      const button = doc.querySelector(".rail-head-btn") as HTMLElement;
      expect(button.querySelector(".rail-head-title")?.textContent).toBe("Projects");
      const indicator = button.querySelector(".rail-head-twisty")!;
      expect(indicator.previousElementSibling?.className).toBe("rail-head-title");
      expect(indicator.querySelector("svg path")).not.toBeNull();
      expect(indicator.getAttribute("aria-hidden")).toBe("true");
      click(window, button);
      expect(doc.querySelector(".rail-list.rail-projects")).toBeNull();
      const saved = JSON.parse(window.localStorage.getItem("grok.remote.railShape:default")!);
      expect(saved.groupCollapsed.projects).toBe(true);
    });

    /**
     * The chevron says open or closed; the mark says which project. The folder
     * used to do both, and that is exactly why nothing else could replace it —
     * a rocket has no open variant.
     */
    it("folds on a chevron and leaves the project mark alone", () => {
      const { doc, window } = boot("/work/alpha");
      dispatch(window, sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]));
      const alpha = () => doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
      const twisty = () => alpha().querySelector(".rail-twisty") as HTMLElement;
      const chevron = () => alpha().querySelector(".rail-chevron") as HTMLElement;
      const markPath = () => twisty().querySelector("path")?.getAttribute("d");
      const chevPath = () => chevron().querySelector("path")?.getAttribute("d");
      expect(alpha().getAttribute("data-expanded")).toBe("1");
      // Filled Material Symbols on their own grid, not the old 24px outline.
      expect(twisty().querySelector("svg")?.getAttribute("fill")).toBe("currentColor");
      expect(twisty().querySelector("svg")?.getAttribute("viewBox")).toBe("0 -960 960 960");
      expect(alpha().querySelector(".rail-sessions")).not.toBe(null);
      // The chevron precedes the mark: disclosure first, identity second.
      const kids = [...alpha().querySelector(".rail-repo-head")!.children].map((e) => e.className);
      expect(kids.indexOf("rail-chevron")).toBeLessThan(kids.indexOf("rail-twisty"));
      // Both are indicators, not buttons; the whole head toggles.
      expect(twisty().tagName).toBe("SPAN");
      expect(chevron().tagName).toBe("SPAN");
      expect(chevron().querySelector("svg path")).not.toBeNull();
      expect(chevron().textContent).toBe("");
      const openMark = markPath();
      const openChev = chevPath();
      click(window, alpha().querySelector(".rail-repo-head") as HTMLElement);
      expect(alpha().getAttribute("data-expanded")).toBe("0");
      expect(alpha().querySelector(".rail-sessions")).toBe(null);
      // Only the chevron answers the fold. The mark is the project's identity.
      expect(chevPath()).not.toBe(openChev);
      expect(chevron().textContent).toBe("");
      expect(markPath()).toBe(openMark);
    });

    it("uses the existing 36px touch floor for whole disclosure targets", () => {
      const css = fs.readFileSync(new URL("../media/chat.css", import.meta.url), "utf8");
      expect(css).toMatch(/@media \(hover: none\), \(pointer: coarse\) \{\s*\.rail-head-btn \{ min-height: 36px; \}\s*\.rail-repo-head \{ min-height: max\(36px, var\(--rail-repo-min-height\)\); \}/);
    });

    it("the whole project header toggles expand; hover actions do not", () => {
      const { doc, window, posted } = boot("/work/alpha");
      dispatch(window, sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]));
      const alpha = () => doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
      const head = () => alpha().querySelector(".rail-repo-head") as HTMLElement;
      expect(alpha().getAttribute("data-expanded")).toBe("1");
      // Click the label area (not the folder alone) — whole head is the control.
      click(window, alpha().querySelector(".rail-repo-label") as HTMLElement);
      expect(alpha().getAttribute("data-expanded")).toBe("0");
      expect(alpha().querySelector(".rail-sessions")).toBe(null);
      click(window, head());
      expect(alpha().getAttribute("data-expanded")).toBe("1");
      // Hover action (+ New) must not toggle.
      const before = posted.length;
      const add = alpha().querySelector(".rail-repo-actions .rail-action-btn") as HTMLElement;
      click(window, add);
      expect(alpha().getAttribute("data-expanded")).toBe("1");
      // Selected project's + posts newSession (does not fold).
      expect(posted.slice(before).some((p) => p.type === "newSession")).toBe(true);
    });

    it.each(["chat.css", "projects-rail.css"])("keeps the row menu visible, with nothing hidden beside it (%s)", (file) => {
      const css = fs.readFileSync(new URL("../media/" + file, import.meta.url), "utf8").replace(/\r\n/g, "\n");
      const actions = css.match(/\.rail-repo-actions,\s*\n\s*\.rail-session-actions\s*\{[^}]+\}/)?.[0];
      expect(actions).toMatch(/flex:\s*none/);
      expect(actions).not.toMatch(/opacity|pointer-events/);
      expect(css).not.toContain("rail-pin-btn");
    });

    it("leaves no divider first, last or doubled when a host offers nothing in a group", () => {
      const h = boot("/work/alpha");
      const tidy = (h.window as any).GrokWebviewHelpers.menuItemsWithDividers;
      expect(tidy([null, "a", null, null, "b", null])).toEqual(["a", null, "b"]);
      expect(tidy(["a", null, "b", null, "c"])).toEqual(["a", null, "b", null, "c"]);
      expect(tidy([null, null])).toEqual([]);
    });

    it("names Grok when a session arrives without an agent, and waits on one still being created", () => {
      const h = boot("/work/alpha");
      dispatch(h.window, sessionsFrame([
        row("saved", "/work/alpha", "Saved session", 9),
        { ...row("newer", "/work/alpha", "Session from a newer agent", 8), provider: "future" },
        row("pending-new:1", "/work/alpha", "New session", 7),
      ]));
      const lead = (id: string) => h.doc.querySelector(`.rail-session[data-session-id="${id}"]`)!.firstElementChild!;
      expect(lead("saved").classList.contains("provider-grok")).toBe(true);
      expect(lead("newer").matches(".session-agent-placeholder")).toBe(true);
      expect(lead("pending-new:1").matches(".session-agent-placeholder")).toBe(true);
    });

    it("hover action buttons sit flat on the row hover surface (no darker chip)", () => {
      const cssPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "media", "chat.css");
      const css = fs.readFileSync(cssPath, "utf8");
      const hoverRule = css.match(
        /\.rail-action-btn:hover\s*,\s*\.rail-action-btn\.active\s*\{[^}]+\}/,
      );
      expect(hoverRule?.[0]).toMatch(/background:\s*transparent/);
      expect(hoverRule?.[0]).not.toContain("toolbar-hoverBackground");
      // In-flow actions have no scrim or background of their own.
      expect(css.match(/\.rail-repo-actions,\s*\n\s*\.rail-session-actions\s*\{[^}]+\}/)?.[0]).not.toMatch(/background:/);
    });

    it("a host that never mounts #projects-rail never renders the rail (VS Code property)", () => {
      // Same guard as the top-level test — kept next to the redesign so a
      // regression that lights the rail without a mount fails this suite hard.
      const { doc, window } = bootWebview({});
      dispatch(window, {
        type: "repos",
        entries: repos,
        selectedCwd: "/work/alpha",
        activeCwd: "/work/alpha",
      });
      dispatch(window, sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]));
      expect(doc.getElementById("projects-rail")).toBe(null);
      expect(doc.body.classList.contains("has-rail")).toBe(false);
      expect(doc.querySelectorAll(".rail-head-title")).toHaveLength(0);
      expect(doc.querySelectorAll(".rail-session")).toHaveLength(0);
    });
  });
});

// "Continue in a new chat" used to sit in the composer's settings popover
// beside model and effort. Those two say how the agent ANSWERS; forking makes a
// different conversation — which is what the ⋯ menu is already for (Rename,
// Pin, Delete). Moving it leaves the composer popover holding model and effort
// alone. Owner, 2026-08-07.
describe("continue-in-a-new-chat lives in the session ⋯ menu", () => {
  const pinnedFrame = (entries: unknown[]) => ({ type: "pinnedSessions", entries, dots: {} });
  it("offers it on the conversation you are actually in", () => {
    const { doc, window, posted } = boot("/work/alpha");
    dispatch(window, pinnedFrame([]));
    dispatch(window, {
      ...sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]),
      activeId: "a1",
    });
    const section = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
    const menu = openMenu(window, section.querySelector(".rail-session") as HTMLElement);
    const item = menuItem(menu, "Continue in a new chat");
    expect(item).toBeTruthy();
    click(window, item!);
    // Knowledge work is the default, so there is one destination and no popup.
    expect(posted.find((p) => p.type === "forkSession")).toBeTruthy();
  });

  it("withholds it from other rows — a fork continues from the LIVE transcript", () => {
    const { doc, window } = boot("/work/alpha");
    dispatch(window, pinnedFrame([]));
    dispatch(window, {
      ...sessionsFrame([
        row("a1", "/work/alpha", "alpha one", 9),
        row("a2", "/work/alpha", "alpha two", 8),
      ]),
      activeId: "a1",
    });
    const section = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
    const rows = section.querySelectorAll(".rail-session");
    // Second row is not the live conversation — offering a fork there would
    // promise to continue from a transcript this client does not have.
    const menu = openMenu(window, rows[1] as HTMLElement);
    expect(menuItem(menu, "Continue in a new chat")).toBeUndefined();
    expect(menuItem(menu, "Delete")).toBeTruthy();
  });

  // Regression, found in two directions. Fork and apply/remove worktree carry
  // NO session id — the host runs them against its own `focused` session, and
  // `openSessionReserved` reassigns `focused` BEFORE it starts the session or
  // emits sessionName/sessions.activeId.
  //
  // So while a rail click is in flight neither row is safe: the clicked row is
  // not confirmed yet (its menu would act on the one being left), and the
  // previously active row may already have been left (its menu would act on the
  // one being opened). Removing a worktree discards unapplied edits, so a wrong
  // guess here is work loss. Withhold from BOTH until identity is confirmed.
  it("withholds it from every row while a rail click is in flight", () => {
    const { doc, window } = boot("/work/alpha");
    dispatch(window, pinnedFrame([]));
    dispatch(window, {
      ...sessionsFrame([
        row("a1", "/work/alpha", "alpha one", 9),
        row("a2", "/work/alpha", "alpha two", 8),
      ]),
      activeId: "a1",
    });
    // The rail re-renders on every state change, so every lookup has to go back
    // to the document — a NodeList captured before the click is detached.
    const railRows = () => {
      const section = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
      return section.querySelectorAll(".rail-session");
    };
    const activeLabel = () =>
      doc.querySelector(".rail-session.active .rail-session-name")?.textContent;

    // Click a2 — it paints as active immediately, but the host is still on a1.
    click(window, railRows()[1] as HTMLElement);
    expect(activeLabel()).toBe("alpha two");

    const pendingMenu = openMenu(window, railRows()[1] as HTMLElement);
    // Present but not usable — the row owns it, the host just has not confirmed.
    expect(disabledItem(pendingMenu, "Continue in a new chat")).toBe(true);
    // Still a real conversation — the id-carrying actions stay available.
    expect(menuItem(pendingMenu, "Delete")).toBeTruthy();

    // ...and a1 does not offer it at all: it is no longer the painted target.
    const leavingMenu = openMenu(window, railRows()[0] as HTMLElement);
    expect(menuItem(leavingMenu, "Continue in a new chat")).toBeUndefined();

    // Identity confirmed — the group comes back, on the confirmed row only.
    dispatch(window, {
      ...sessionsFrame([
        row("a1", "/work/alpha", "alpha one", 9),
        row("a2", "/work/alpha", "alpha two", 8),
      ]),
      activeId: "a2",
    });
    expect(menuItem(openMenu(window, railRows()[1] as HTMLElement), "Continue in a new chat"))
      .toBeTruthy();
    expect(menuItem(openMenu(window, railRows()[0] as HTMLElement), "Continue in a new chat"))
      .toBeUndefined();
  });

  // The watchdog and a stray error tear down the optimistic transition without
  // learning anything about the host — and a cold resume can outlive the
  // watchdog, with `focused` already reassigned. So "the transition is gone" is
  // NOT proof that identities agree; only an identity frame is. Fail closed.
  it("keeps them withheld after the watchdog gives up, until an identity frame lands", async () => {
    const { doc, window } = bootWebview({
      remote: true,
      beforeScripts: (w: any) => {
        withRail(w);
        w.__grokRailTransitionTimeoutMs = 5;
      },
    });
    dispatch(window, {
      type: "repos",
      entries: repos,
      selectedCwd: "/work/alpha",
      activeCwd: "/work/alpha",
    });
    dispatch(window, pinnedFrame([]));
    dispatch(window, {
      ...sessionsFrame([
        row("a1", "/work/alpha", "alpha one", 9),
        row("a2", "/work/alpha", "alpha two", 8),
      ]),
      activeId: "a1",
    });
    const railRows = () => {
      const section = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
      return section.querySelectorAll(".rail-session");
    };

    click(window, railRows()[1] as HTMLElement);
    // Watchdog fires: the optimistic highlight backs out to the host-confirmed
    // row, which is the intended visual behaviour...
    await vi.waitFor(() =>
      expect(doc.querySelector(".rail-session.active .rail-session-name")?.textContent)
        .toBe("alpha one"),
    );

    // ...but the host was never heard from, so the id-less actions stay shut.
    expect(usableItem(openMenu(window, railRows()[0] as HTMLElement), "Continue in a new chat"))
      .toBe(false);

    // A frame naming some OTHER conversation does not settle it either. The
    // resume we asked for is serialised host-side and may still land, so "the
    // host is on a1 right now" is not "the host has finished moving".
    dispatch(window, {
      ...sessionsFrame([
        row("a1", "/work/alpha", "alpha one", 9),
        row("a2", "/work/alpha", "alpha two", 8),
      ]),
      activeId: "a1",
    });
    expect(usableItem(openMenu(window, railRows()[0] as HTMLElement), "Continue in a new chat"))
      .toBe(false);

    // Only an answer to what we actually asked for re-opens them.
    dispatch(window, {
      ...sessionsFrame([
        row("a1", "/work/alpha", "alpha one", 9),
        row("a2", "/work/alpha", "alpha two", 8),
      ]),
      activeId: "a2",
    });
    expect(menuItem(openMenu(window, railRows()[1] as HTMLElement), "Continue in a new chat"))
      .toBeTruthy();
  });

  // The sharper version of the same trap: a NON-matching identity frame arriving
  // mid-transition. On rapid A→B→C, B's delayed activeId says where the host
  // WAS, not where it is — disarming the latch on it and then letting C outlive
  // the watchdog would reopen the actions with the renderer still showing B.
  it("a non-matching identity frame mid-flight does not disarm the latch", async () => {
    const { doc, window } = bootWebview({
      remote: true,
      beforeScripts: (w: any) => {
        withRail(w);
        w.__grokRailTransitionTimeoutMs = 5;
      },
    });
    dispatch(window, {
      type: "repos",
      entries: repos,
      selectedCwd: "/work/alpha",
      activeCwd: "/work/alpha",
    });
    dispatch(window, pinnedFrame([]));
    const three = () =>
      sessionsFrame([
        row("a1", "/work/alpha", "alpha one", 9),
        row("a2", "/work/alpha", "alpha two", 8),
        row("a3", "/work/alpha", "alpha three", 7),
      ]);
    dispatch(window, { ...three(), activeId: "a1" });
    const railRows = () => {
      const section = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
      return section.querySelectorAll(".rail-session");
    };

    // Click a2, then immediately a3 — a3's transition supersedes a2's.
    click(window, railRows()[1] as HTMLElement);
    click(window, railRows()[2] as HTMLElement);

    // a2's echo finally lands. It names a real conversation, but not the one we
    // are waiting on, so it must not be taken as "we know where the host is".
    dispatch(window, { ...three(), activeId: "a2" });

    // a3 never confirms; the watchdog gives up on the highlight.
    await vi.waitFor(() =>
      expect(doc.querySelector(".rail-session.active .rail-session-name")?.textContent)
        .toBe("alpha two"),
    );

    // Latch must still be closed — the host may already be on a3.
    for (const i of [0, 1, 2]) {
      expect(usableItem(openMenu(window, railRows()[i] as HTMLElement), "Continue in a new chat"))
        .toBe(false);
    }

    // Only an answer to the LAST thing we asked for settles it.
    dispatch(window, { ...three(), activeId: "a3" });
    expect(menuItem(openMenu(window, railRows()[2] as HTMLElement), "Continue in a new chat"))
      .toBeTruthy();
  });

  // The nastiest ordering: the superseded resume confirms AFTER the newest one
  // has already been abandoned by the watchdog. Resumes are serialised
  // host-side, so B genuinely can land late while C is still queued and about
  // to become focused. Forgetting what we asked for the moment the paint is
  // abandoned is what made that stale B frame look authoritative.
  it("a superseded confirmation arriving after the watchdog does not settle identity", async () => {
    const { doc, window } = bootWebview({
      remote: true,
      beforeScripts: (w: any) => {
        withRail(w);
        w.__grokRailTransitionTimeoutMs = 5;
      },
    });
    dispatch(window, {
      type: "repos",
      entries: repos,
      selectedCwd: "/work/alpha",
      activeCwd: "/work/alpha",
    });
    dispatch(window, pinnedFrame([]));
    const three = () =>
      sessionsFrame([
        row("a1", "/work/alpha", "alpha one", 9),
        row("a2", "/work/alpha", "alpha two", 8),
        row("a3", "/work/alpha", "alpha three", 7),
      ]);
    dispatch(window, { ...three(), activeId: "a1" });
    const railRows = () => {
      const section = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
      return section.querySelectorAll(".rail-session");
    };

    click(window, railRows()[1] as HTMLElement); // ask for a2
    click(window, railRows()[2] as HTMLElement); // supersede: ask for a3

    // a3 never confirms; the watchdog abandons the optimistic paint.
    await vi.waitFor(() =>
      expect(doc.querySelector(".rail-session.active .rail-session-name")?.textContent)
        .toBe("alpha one"),
    );

    // NOW a2's slow load finally confirms — after the paint was abandoned.
    dispatch(window, { ...three(), activeId: "a2" });

    // a3 is still queued host-side and may already be focused. The gate must
    // stay shut: acting here could fork or remove against a3.
    for (const i of [0, 1, 2]) {
      expect(usableItem(openMenu(window, railRows()[i] as HTMLElement), "Continue in a new chat"))
        .toBe(false);
    }

    // a3 landing is what actually settles it.
    dispatch(window, { ...three(), activeId: "a3" });
    expect(menuItem(openMenu(window, railRows()[2] as HTMLElement), "Continue in a new chat"))
      .toBeTruthy();
  });

  it("posts forkSession with the confirmed-active session id", () => {
    const { doc, window, posted } = boot("/work/alpha");
    dispatch(window, pinnedFrame([]));
    dispatch(window, {
      ...sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]),
      activeId: "a1",
    });
    const section = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
    const menu = openMenu(window, section.querySelector(".rail-session") as HTMLElement);
    click(window, menuItem(menu, "Continue in a new chat")!);
    expect(posted.find((p) => p.type === "forkSession")).toEqual({
      type: "forkSession",
      sessionId: "a1",
    });
  });

  it("offers nothing to continue on an agent that cannot fork", () => {
    const { doc, window, posted } = boot("/work/alpha");
    dispatch(window, pinnedFrame([]));
    dispatch(window, {
      ...sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]),
      activeId: "a1",
    });
    dispatch(window, { type: "session", sessionId: "a1", provider: "claude", models: [], currentModelId: "m" });
    const section = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
    const menu = openMenu(window, section.querySelector(".rail-session") as HTMLElement);
    expect(menuItem(menu, "Continue in a new chat")).toBeUndefined();
    expect(menuItem(menu, "Export as Markdown")).toBeTruthy();
    expect(posted.some((p) => p.type === "forkSession")).toBe(false);
  });

  it("posts applyWorktree/removeWorktree with the confirmed-active session id", async () => {
    const { doc, window, posted } = bootWebview({
      beforeScripts: withRail,
    });
    dispatch(window, {
      type: "repos",
      entries: repos,
      selectedCwd: "/work/alpha",
      activeCwd: "/work/alpha",
    });
    dispatch(window, pinnedFrame([]));
    dispatch(window, {
      type: "session",
      sessionId: "a1",
      models: [],
      currentModelId: "grok-build",
      worktree: { label: "feature", path: "/work/alpha/.worktrees/feature" },
    } as never);
    dispatch(window, {
      ...sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]),
      activeId: "a1",
    });
    dispatch(window, { type: "sessionName", sessionId: "a1", name: "alpha one", cwd: "/work/alpha" });
    const openRowMenu = () => {
      const section = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
      return openMenu(window, section.querySelector(".rail-session") as HTMLElement);
    };

    click(window, menuItem(openRowMenu(), "Apply worktree")!);
    click(window, doc.querySelector(".confirm-overlay .confirm-primary") as HTMLElement);
    await Promise.resolve();
    expect(posted.find((p) => p.type === "applyWorktree")).toEqual({
      type: "applyWorktree",
      sessionId: "a1",
    });

    posted.length = 0;
    click(window, menuItem(openRowMenu(), "Remove worktree")!);
    click(window, doc.querySelector(".confirm-overlay .confirm-danger") as HTMLElement);
    await Promise.resolve();
    expect(posted.find((p) => p.type === "removeWorktree")).toEqual({
      type: "removeWorktree",
      sessionId: "a1",
    });
  });
});

// Optimistic rail transition: a click must paint the highlight (and the loading
// veil) before any host reply. state.activeSessionId stays host-confirmed — the
// display target is renderer-local. See railTransition / railDisplayTarget in
// media/chat.js.
describe("rail transition (optimistic highlight)", () => {
  const activeName = (doc: Document, repoLabel: string) => {
    const section = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf(repoLabel)];
    const active = section?.querySelector(".rail-session.active .rail-session-name");
    return active?.textContent || null;
  };
  const welcomeStatus = (doc: Document) => {
    const ver = doc.getElementById("welcome-version");
    return (ver as HTMLElement | null)?.dataset?.status || ver?.textContent || "";
  };

  it("highlights a clicked row before any host reply", () => {
    const { doc, window, posted } = boot("/work/alpha");
    dispatch(window, {
      ...sessionsFrame([
        row("a1", "/work/alpha", "alpha one", 9),
        row("a2", "/work/alpha", "alpha two", 8),
      ]),
      activeId: "a1",
    });
    expect(activeName(doc, "alpha")).toBe("alpha one");

    const section = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
    const rows = section.querySelectorAll(".rail-session");
    click(window, rows[1] as HTMLElement);

    // Before sessionName / sessions — highlight moved, host only got resume.
    expect(posted.filter((p) => p.type === "resumeSession")).toEqual([
      { type: "resumeSession", id: "a2", cwd: "/work/alpha", claim: true },
    ]);
    expect(activeName(doc, "alpha")).toBe("alpha two");
    expect(welcomeStatus(doc)).toBe("Loading conversation");
  });

  it("opens a chat on a phone without the keyboard, the start screen or a changing status line", () => {
    const { doc, window } = boot("/work/alpha");
    const real = window.matchMedia.bind(window);
    (window as any).matchMedia = (query: string) => /hover: none/.test(query)
      ? { matches: true, addEventListener() {}, removeEventListener() {} } : real(query);
    dispatch(window, {
      ...sessionsFrame([row("a1", "/work/alpha", "alpha one", 9), row("a2", "/work/alpha", "alpha two", 8)]),
      activeId: "a1",
    });
    dispatch(window, { type: "sessionName", sessionId: "a1", name: "alpha one", cwd: "/work/alpha" });
    dispatch(window, { type: "userMessage", text: "old transcript" });
    const input = doc.getElementById("input")!;
    input.blur();
    const section = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
    click(window, section.querySelectorAll(".rail-session")[1] as HTMLElement);
    expect(doc.body.classList.contains("chat-opening")).toBe(true);

    dispatch(window, { type: "clearMessages", resumeId: "a2" });
    const strip = () => doc.getElementById("startup-strip")!;
    for (const stage of ["starting", "opening", "loading"]) {
      dispatch(window, { type: "startupStatus", stage, provider: "grok", elapsedMs: 0 });
      expect(strip().hidden).toBe(true);
    }
    dispatch(window, { type: "startupStatus", stage: "loading", provider: "grok", elapsedMs: 3500 });
    expect(strip().hidden).toBe(false);
    dispatch(window, { type: "sessionName", sessionId: "a2", name: "alpha two", cwd: "/work/alpha", hasHistory: true });
    expect(doc.activeElement).not.toBe(input);
    dispatch(window, { type: "setBusy", value: false });
    expect(doc.body.classList.contains("chat-opening")).toBe(false);

    // A new chat still takes the cursor.
    dispatch(window, { type: "sessionName", sessionId: "a3", name: "New session", cwd: "/work/alpha", newChat: true });
    expect(doc.activeElement).toBe(input);
  });

  it("switches the header and hides the old transcript before any host reply", () => {
    const { doc, window } = boot("/work/alpha");
    dispatch(window, {
      ...sessionsFrame([
        row("a1", "/work/alpha", "alpha one", 9),
        row("a2", "/work/alpha", "alpha two", 8),
      ]),
      activeId: "a1",
    });
    dispatch(window, { type: "sessionName", sessionId: "a1", name: "alpha one", cwd: "/work/alpha" });
    dispatch(window, { type: "userMessage", text: "old transcript" });
    expect(doc.getElementById("session-head-title")!.textContent).toBe("alpha one");
    expect(doc.querySelector(".msg.user")?.textContent).toContain("old transcript");

    const section = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
    click(window, section.querySelectorAll(".rail-session")[1] as HTMLElement);

    expect(doc.getElementById("session-head-title")!.textContent).toBe("alpha two");
    expect((doc.querySelector(".msg.user") as HTMLElement).hidden).toBe(true);
    expect([...doc.querySelectorAll(".scroll-bottom-btn.visible, .prompt-prev-btn.visible")]).toEqual([]);
    expect(welcomeStatus(doc)).toBe("Loading conversation");

    dispatch(window, { type: "sessionName", sessionId: "a2", name: "alpha two", cwd: "/work/alpha" });
    expect(doc.getElementById("session-head-title")!.textContent).toBe("alpha two");

    dispatch(window, { type: "clearMessages" });
    dispatch(window, { type: "historyReplay", active: true });
    dispatch(window, { type: "userMessage", text: "new transcript" });
    dispatch(window, { type: "historyReplay", active: false });
    expect(doc.getElementById("session-head-title")!.textContent).toBe("alpha two");
    expect(doc.querySelector(".msg.user")?.textContent).toContain("new transcript");
  });

  it("a contradicting identity frame after a rail open does not keep the pending title", () => {
    const { doc, window } = boot("/work/alpha");
    dispatch(window, {
      ...sessionsFrame([
        row("a1", "/work/alpha", "alpha one", 9),
        row("a2", "/work/alpha", "alpha two", 8),
      ]),
      activeId: "a1",
    });
    dispatch(window, { type: "sessionName", sessionId: "a1", name: "alpha one", cwd: "/work/alpha" });

    const section = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
    click(window, section.querySelectorAll(".rail-session")[1] as HTMLElement);
    expect(doc.getElementById("session-head-title")!.textContent).toBe("alpha two");

    dispatch(window, { type: "error", text: "not found", resumeFailed: { id: "a2" } });
    expect(doc.getElementById("session-head-title")!.textContent).toBe("alpha one");
    expect(activeName(doc, "alpha")).toBe("alpha one");
  });

  it.each(["New", "History entry"])("gives the conversation's actions back after a refused %s", (opened) => {
    const h = boot("/work/alpha");
    const here = () => {
      dispatch(h.window, { ...sessionsFrame([row("a1", "/work/alpha", "alpha one", 9), row("a2", "/work/alpha", "alpha two", 8)]), activeId: "a1" });
      dispatch(h.window, { type: "sessionName", sessionId: "a1", name: "alpha one", cwd: "/work/alpha", hasHistory: true });
    };
    here();
    const actions = () => {
      click(h.window, h.doc.querySelector("#session-head-actions .rail-menu-btn")!);
      const menu = h.doc.querySelector(".rail-menu")!;
      const off = disabledItem(menu, "Export");
      h.doc.dispatchEvent(new h.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      return off ? "disabled" : "enabled";
    };
    expect(actions()).toBe("enabled");
    if (opened === "New") {
      click(h.window, h.doc.getElementById("new-btn")!);
      const request = h.posted.findLast((message) => message.type === "newSession");
      expect(request).toBeTruthy();
      (h.window as any).__grokConversationOpenRefused(request);
    } else {
      const section = h.doc.querySelectorAll(".rail-repo")[repoNames(h.doc).indexOf("alpha")];
      click(h.window, section.querySelectorAll(".rail-session")[1] as HTMLElement);
      dispatch(h.window, { type: "error", text: "not found", resumeFailed: { id: "a2" } });
    }
    here();
    expect(actions()).toBe("enabled");
  });

  it.each(["Escape", "input Escape", "Enter", "Cancel", "Rename", "backdrop", "Back"])("releases the rename prompt's modal marker through %s", async (exit) => {
    const h = boot("/work/alpha");
    dispatch(h.window, { ...sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]), activeId: "a1" });
    (h.window as any).__grokFilePanelOpenSettings();
    const layers = (h.window as any).afkpilotLayers;
    expect(layers.depth).toBe(1);
    const changes: number[] = [];
    h.window.addEventListener("afkpilot-layers", () => changes.push(layers.historyDepth));
    const section = h.doc.querySelectorAll(".rail-repo")[repoNames(h.doc).indexOf("alpha")];
    click(h.window, menuItem(openMenu(h.window, section.querySelector(".rail-session")!), "Rename")!);
    const input = h.doc.querySelector(".confirm-input") as HTMLInputElement;
    input.value = "A new name";
    expect(h.doc.body.dataset.modalAbove).toBe("prompt");
    expect(layers.depth).toBe(0);
    expect(layers.historyDepth).toBe(2);
    if (exit === "Back") expect(layers.dismissTop()).toBe(true);
    else if (exit === "Escape") h.doc.dispatchEvent(new h.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    else if (exit === "input Escape" || exit === "Enter") input.dispatchEvent(new h.window.KeyboardEvent("keydown", { key: exit === "Enter" ? "Enter" : "Escape", bubbles: true }));
    else click(h.window, h.doc.querySelector(exit === "backdrop" ? ".confirm-overlay"
      : exit === "Rename" ? ".confirm-primary" : ".confirm-btn:not(.confirm-primary)")!);
    await Promise.resolve();
    expect(h.doc.querySelector(".confirm-overlay")).toBeNull();
    expect(h.doc.body.dataset.modalAbove).toBeUndefined();
    expect(layers.depth).toBe(1);
    expect(changes).toEqual([2, 1]);
    expect(h.posted.filter((msg) => msg.type === "renameSession")).toHaveLength(exit === "Enter" || exit === "Rename" ? 1 : 0);
  });

  it("paints a rail rename on the header and row before any host frame", async () => {
    const { doc, window } = boot("/work/alpha");
    dispatch(window, {
      ...sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]),
      activeId: "a1",
    });
    dispatch(window, { type: "sessionName", sessionId: "a1", name: "alpha one", cwd: "/work/alpha" });

    const section = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
    click(window, menuItem(openMenu(window, section.querySelector(".rail-session") as HTMLElement), "Rename")!);
    const input = doc.querySelector(".confirm-input") as HTMLInputElement;
    expect(input).toBeTruthy();
    input.value = "Renamed on rail";
    click(window, doc.querySelector(".confirm-primary") as HTMLElement);
    await Promise.resolve();

    expect(doc.getElementById("session-head-title")!.textContent).toBe("Renamed on rail");
    expect(sessionNames(doc, repoNames(doc).indexOf("alpha"))[0]).toBe("Renamed on rail");

    dispatch(window, {
      ...sessionsFrame([row("a1", "/work/alpha", "Catalog title", 9)]),
      activeId: "a1",
    });
    expect(doc.getElementById("session-head-title")!.textContent).toBe("Catalog title");
    expect(sessionNames(doc, repoNames(doc).indexOf("alpha"))[0]).toBe("Catalog title");
  });

  it("does not confirm a resume on a non-matching activeId (multi-tab echo)", () => {
    const { doc, window } = boot("/work/alpha");
    dispatch(window, {
      ...sessionsFrame([
        row("a1", "/work/alpha", "alpha one", 9),
        row("a2", "/work/alpha", "alpha two", 8),
      ]),
      activeId: "a1",
    });
    const section = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
    click(window, section.querySelectorAll(".rail-session")[1] as HTMLElement);
    expect(activeName(doc, "alpha")).toBe("alpha two");

    // Another tab's catalog refresh: same rows, but this tab's activeId is still
    // a1. Must not clear or re-home the pending a2 highlight.
    dispatch(window, {
      ...sessionsFrame([
        row("a1", "/work/alpha", "alpha one", 9),
        row("a2", "/work/alpha", "alpha two", 8),
      ]),
      activeId: "a1",
    });
    expect(activeName(doc, "alpha")).toBe("alpha two");
    expect(welcomeStatus(doc)).toBe("Loading conversation");

    // Matching activeId confirms; highlight remains (now host-owned).
    dispatch(window, {
      ...sessionsFrame([
        row("a1", "/work/alpha", "alpha one", 9),
        row("a2", "/work/alpha", "alpha two", 8),
      ]),
      activeId: "a2",
    });
    expect(activeName(doc, "alpha")).toBe("alpha two");
  });

  it("backs the highlight out on error", () => {
    const { doc, window } = boot("/work/alpha");
    dispatch(window, {
      ...sessionsFrame([
        row("a1", "/work/alpha", "alpha one", 9),
        row("a2", "/work/alpha", "alpha two", 8),
      ]),
      activeId: "a1",
    });
    const section = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
    click(window, section.querySelectorAll(".rail-session")[1] as HTMLElement);
    expect(activeName(doc, "alpha")).toBe("alpha two");

    dispatch(window, { type: "error", text: "Session is owned by another client." });
    // Falls back to the last host-confirmed id (a1) — never stranded on a2.
    expect(activeName(doc, "alpha")).toBe("alpha one");
  });

  it("selects duplicate-titled rows by id, and drops a row that has none", () => {
    // "I can't select the other New session as titles are not unique" is the
    // reported symptom. Selection has been id-keyed for a while; this pins that
    // two "New session" rows with distinct ids are independently openable, and
    // that a host entry with an empty id never becomes a clickable row (every
    // such row would share dataset.sessionId === "" and steal each other's click).
    const { doc, window, posted } = boot("/work/alpha");
    dispatch(window, {
      ...sessionsFrame([
        { ...row("", "/work/alpha", "New session", 12) },
        row("live-a", "/work/alpha", "New session", 11),
        row("live-b", "/work/alpha", "New session", 10),
        row("real", "/work/alpha", "Untitled (2026-08-17)", 9),
      ]),
      activeId: "live-a",
    });
    const names = sessionNames(doc, repoNames(doc).indexOf("alpha"));
    expect(names.filter((n) => n === "New session")).toHaveLength(2);
    expect(names).toContain("Untitled (2026-08-17)");
    const rows = [...doc.querySelectorAll(".rail-session")] as HTMLElement[];
    expect(rows.map((el) => el.dataset.sessionId)).toEqual(["live-a", "live-b", "real"]);

    click(window, rows[1]);
    expect(posted.filter((p) => p.type === "resumeSession")).toEqual([
      { type: "resumeSession", id: "live-b", cwd: "/work/alpha", claim: true },
    ]);
  });

  it("shows a new-conversation placeholder and replaces it without duplicating", () => {
    const { doc, window, posted } = boot("/work/alpha");
    dispatch(window, {
      ...sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]),
      activeId: "a1",
    });

    const alpha = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
    // Project "+" on the selected repo → beginNewSession path.
    const add = alpha.querySelector(".rail-repo-actions .rail-action-btn") as HTMLElement;
    click(window, add);
    expect(posted.some((p) => p.type === "newSession")).toBe(true);

    const namesBefore = sessionNames(doc, repoNames(doc).indexOf("alpha"));
    expect(namesBefore[0]).toBe("New session");
    expect(namesBefore).toContain("alpha one");
    expect(activeName(doc, "alpha")).toBe("New session");
    // Synthetic only — never inserted into the host-owned sessions list payload.
    expect(namesBefore.filter((n) => n === "New session")).toHaveLength(1);

    // Identity binds the real id; placeholder keeps the synthetic row until the
    // catalog actually lists that id (no double paint).
    dispatch(window, {
      type: "sessionName",
      sessionId: "a-new",
      name: "New session",
      cwd: "/work/alpha",
    });
    // Still one row for the pending conversation (id resolved, not yet in catalog).
    expect(sessionNames(doc, repoNames(doc).indexOf("alpha")).filter((n) => n === "New session"))
      .toHaveLength(1);

    // Catalog carries the real row — placeholder drops, no duplicate.
    dispatch(window, {
      ...sessionsFrame([
        row("a-new", "/work/alpha", "Fresh chat", 10),
        row("a1", "/work/alpha", "alpha one", 9),
      ]),
      activeId: "a-new",
    });
    const namesAfter = sessionNames(doc, repoNames(doc).indexOf("alpha"));
    expect(namesAfter).toEqual(["Fresh chat", "alpha one"]);
    expect(activeName(doc, "alpha")).toBe("Fresh chat");
    expect(namesAfter.filter((n) => n === "New session")).toHaveLength(0);
  });

  it("gives a pending New-session row the project's remembered provider glyph immediately", () => {
    const { doc, window } = boot("/work/alpha");
    dispatch(window, {
      type: "providerState",
      providers: [
        { id: "grok", connected: true },
        { id: "codex", connected: true },
      ],
    });
    dispatch(window, {
      type: "repos",
      entries: repos.map((repo) => ({
        ...repo,
        defaultProvider: repo.cwd === "/work/alpha" ? "codex" : "grok",
      })),
      selectedCwd: "/work/alpha",
      activeCwd: "/work/alpha",
    });
    dispatch(window, {
      ...sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]),
      activeId: "a1",
    });

    let alpha = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
    click(window, alpha.querySelector(".rail-repo-actions .rail-action-btn") as HTMLElement);
    alpha = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("alpha")];
    const fresh = alpha.querySelector('.rail-session[data-session-id^="pending-new:"]') as HTMLElement;
    expect(fresh.querySelector(".provider-glyph")?.getAttribute("aria-label")).toBe("Codex");
  });

  it("highlights a cross-repo row before activeRepoCwd has moved", () => {
    // The wrong shortcut (pendingId || activeId with ownership over confirmed
    // globals) fails here: railRepoOwnsActive returned false for beta while
    // activeRepoCwd was still alpha, so no highlight.
    const { doc, window } = boot("/work/alpha");
    dispatch(window, {
      ...sessionsFrame([row("a1", "/work/alpha", "alpha one", 9)]),
      activeId: "a1",
    });
    dispatch(window, {
      type: "repoSessions",
      cwd: "/work/beta",
      entries: [row("b1", "/work/beta", "beta one", 4)],
      dots: {},
      total: 1,
    });
    const beta = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("beta")];
    click(window, beta.querySelector(".rail-session") as HTMLElement);
    expect(activeName(doc, "beta")).toBe("beta one");
    // Alpha must not keep the active paint for the conversation we just left.
    expect(activeName(doc, "alpha")).toBe(null);
  });
});

describe("rail overflow menus toggle", () => {
  // The dots opened but never closed on a second click. openRailMenu already had
  // toggle logic; it compared an id stamped on the BUTTON, and the rail
  // re-renders and recreates those buttons — so by the second click the element
  // was new, carried no id, and the "is this already my menu?" test could not
  // match. It closed and immediately reopened, which looks like nothing
  // happening, and only clicking elsewhere dismissed it.
  it("closes on a second click of the same button", () => {
    const h = boot();
    const dots = h.doc.querySelector(".rail-menu-btn") as HTMLElement | null;
    expect(dots).toBeTruthy();

    click(h.window, dots!);
    expect(h.doc.querySelector(".rail-menu")).toBeTruthy();

    // Same button again. Re-query rather than reusing the node, because the
    // rail may have re-rendered — which is the whole point.
    const again = h.doc.querySelector(".rail-menu-btn") as HTMLElement;
    click(h.window, again);
    expect(h.doc.querySelector(".rail-menu")).toBeFalsy();
  });

  it("keeps the top-right session ⋯ open across catalog refreshes", () => {
    // The header overflow is parented to <body> but its button lives in
    // #session-head-actions, outside the rail. renderRail used to look for
    // that button only inside the rail, miss it, and closeRailMenu() on every
    // repos / repoSessions / pinnedSessions frame — so Export as Markdown
    // vanished every few seconds while projects were still loading.
    const { window, doc } = boot();
    dispatch(window, {
      type: "sessionName",
      sessionId: "s-alpha-1",
      name: "Alpha one",
      cwd: "/work/alpha",
    });
    const btn = doc.querySelector("#session-head-actions .rail-menu-btn") as HTMLButtonElement | null;
    expect(btn, "session-head ⋯").toBeTruthy();
    click(window, btn!);
    const open = doc.querySelector(".rail-menu");
    expect(open?.textContent).toContain("Export as Markdown");

    dispatch(window, { type: "repoSessions", cwd: "/work/beta", entries: [row("s-beta-1", "/work/beta", "Beta")], dots: {}, total: 1 });
    dispatch(window, { type: "pinnedSessions", entries: [], dots: {} });
    dispatch(window, { type: "repos", entries: repos, selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });

    const still = doc.querySelector(".rail-menu");
    expect(still, "menu must survive catalog frames").toBeTruthy();
    expect(still).toBe(open);
    expect(still!.textContent).toContain("Export as Markdown");
  });

  it("keys the menu to what it acts on, not to the element", () => {
    // A key derived from the project/conversation survives a re-render; an
    // incrementing counter on a recreated node does not.
    const src = fs.readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "media", "chat.js"),
      "utf8",
    );
    expect(src).toContain('"session-head"');
    expect(src).toContain('"session:"');
    expect(src).toContain('"repo:"');
  });

  it("caps rail popover max-width at 280px and never past the viewport", () => {
    const h = boot();
    const host = h.doc.querySelector(".rail-repo") as HTMLElement;
    expect(host).toBeTruthy();

    h.window.innerWidth = 1200;
    const wide = openMenu(h.window, host);
    expect(parseInt(wide.style.maxWidth, 10)).toBe(280);

    h.window.innerWidth = 150;
    const narrow = openMenu(h.window, h.doc.querySelector(".rail-repo") as HTMLElement);
    expect(parseInt(narrow.style.maxWidth, 10)).toBe(134);
  });
  // --- new session must never be unreachable -------------------------------

  it("keeps New session clickable in every project while a switch is in flight", () => {
    // The lock was released only by the frames a session START produces — a
    // replay, setBusy, or an error. Selecting a project stopped opening a
    // conversation, so on that path none of them arrive, and every "+" in the
    // rail stayed disabled in every project. Starting a conversation is the one
    // thing that must always be available.
    const { doc, window, posted } = boot();
    const plus = (name: string) =>
      doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf(name)]
        .querySelector(".rail-action-btn") as HTMLButtonElement;

    click(window, plus("beta")); // switch in flight, nothing released it
    expect(posted.filter((p) => p.type === "selectRepo")).toHaveLength(1);

    // Force a rail re-render while the lock is still held — that is when the
    // buttons are recomputed, and the reason the symptom appears only after
    // some unrelated frame arrives rather than on the click itself. (Verified
    // by re-gating the button on the lock: without this the mutation survives.)
    dispatch(window, { type: "repoSessions", cwd: "/work/gamma", entries: [], dots: {}, total: 0 });

    expect(plus("alpha").disabled).toBe(false);
    expect(plus("gamma").disabled).toBe(false);
    // A second click supersedes the first rather than being swallowed.
    click(window, plus("gamma"));
    expect(posted.filter((p) => p.type === "selectRepo").map((p: any) => p.cwd))
      .toEqual(["/work/beta", "/work/gamma"]);

    // A folder the host cannot reach is still refused — that one is real.
    expect(plus("offline").disabled).toBe(true);
  });

  it("releases the switch lock when the catalog confirms the selection", () => {
    // Without this the repo chip and popover stay locked forever on a selection
    // that opens no conversation.
    const { doc, window } = boot();
    const beta = doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf("beta")];
    click(window, beta.querySelector(".rail-action-btn") as HTMLElement);

    // The lock is observable through the repo chip, which disables while a
    // switch is in flight.
    const chip = () => doc.getElementById("repo-btn") as HTMLButtonElement;
    expect(chip().disabled).toBe(true);

    // A catalog for some OTHER selection must not unlock a transition in flight.
    dispatch(window, { type: "repos", entries: repos, selectedCwd: "/work/gamma", activeCwd: "/work/gamma" });
    expect(chip().disabled).toBe(true);

    dispatch(window, { type: "repos", entries: repos, selectedCwd: "/work/beta", activeCwd: "/work/beta" });
    expect(chip().disabled).toBe(false);
  });

  it("offers Hide project only where the host can close folders", async () => {
    // Desktop's rail IS the open-folder set, so putting a project away means
    // closing it.
    //
    // It gates on its OWN capability since 4.1.2, not on the "+" that adds
    // projects. Those agreed only while "+" meant the native picker, which no
    // remote has; once create and clone shipped as remote-capable ways in, the
    // shared gate started answering true on a phone and Hide came with it —
    // drawn, posted, and dropped by remote-policy without a word.
    const h = bootWebview({ beforeScripts: withRail });
    dispatch(h.window, {
      type: "initialState",
      effort: "medium", cwd: "/work/alpha", useCtrlEnter: false, extVersion: "0",
      showThinking: true, expandCommandOutputs: false, steerByDefault: false,
      soundNotifications: false, processingSound: false, inputNeededSound: false, readRepliesAloud: false,
      capabilities: {
        uploadFile: true, remoteVoice: false,
        addProjectFolder: true, removeProjectFolder: true,
      },
    });
    dispatch(h.window, { type: "repos", entries: repos, selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });

    const beta = h.doc.querySelectorAll(".rail-repo")[repoNames(h.doc).indexOf("beta")];
    const hide = menuItem(openMenu(h.window, beta), "Hide project");
    expect(hide).toBeTruthy();
    click(h.window, hide as HTMLElement);
    // It ASKS now, like the VS Code rail always has. Nothing is posted on the
    // click alone — the row leaves every linked device at once, and one
    // surface guarding that gesture while the other did not was the drift.
    expect(h.posted.filter((p) => p.type === "removeProjectFolder")).toEqual([]);
    click(h.window, h.doc.querySelector(".confirm-btn.confirm-primary") as HTMLElement);
    await Promise.resolve();
    expect(h.posted.filter((p) => p.type === "removeProjectFolder"))
      .toEqual([{ type: "removeProjectFolder", cwd: "/work/beta" }]);

    // The browser client never grows it, whatever the rest of the frame says.
    const r = boot();
    const rBeta = r.doc.querySelectorAll(".rail-repo")[repoNames(r.doc).indexOf("beta")];
    expect(menuItem(openMenu(r.window, rBeta), "Hide project")).toBeFalsy();
  });
  it("starts the new session in the project whose + was clicked", () => {
    // "+" on a project the host is not in means switch, THEN start — `newSession`
    // names no repo, so it has to wait for the switch to land. The desktop had
    // only the first half: it switched and left whatever conversation was open
    // on screen, which with an empty session already around looks like nothing
    // happened, and otherwise like it started one in the wrong project.
    //
    // (The harness has no relay page, so the intent flag survives the post the
    // way it does on the desktop. In a real browser the page consumes it as it
    // forwards the selectRepo, which is what stops this firing twice there.)
    const { doc, window, posted } = boot();
    const plus = (name: string) =>
      doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf(name)]
        .querySelector(".rail-action-btn") as HTMLButtonElement;

    click(window, plus("gamma"));
    expect(posted.filter((p) => p.type === "newSession")).toEqual([]); // not yet

    dispatch(window, { type: "repos", entries: repos, selectedCwd: "/work/gamma", activeCwd: "/work/gamma" });
    expect(posted.filter((p) => p.type === "newSession")).toHaveLength(1);

    // Single-shot: a later catalog push for the same repo must not start another.
    dispatch(window, { type: "repos", entries: repos, selectedCwd: "/work/gamma", activeCwd: "/work/gamma" });
    expect(posted.filter((p) => p.type === "newSession")).toHaveLength(1);
  });

  it("drops the new-session intent when a different project supersedes it", () => {
    const { doc, window, posted } = boot();
    const repoAt = (name: string) => doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf(name)];

    click(window, repoAt("gamma").querySelector(".rail-action-btn") as HTMLElement);
    // Then just BROWSE to another project — no "+" this time.
    click(window, repoAt("beta").querySelector(".rail-repo-label") as HTMLElement);
    dispatch(window, { type: "repos", entries: repos, selectedCwd: "/work/beta", activeCwd: "/work/beta" });

    expect(posted.filter((p) => p.type === "newSession")).toEqual([]);
  });
});

// The project header used to ALSO switch into an unselected project, forcing
// the section open and returning early. Two problems: it selected a repo
// without opening anything in it (chat still on the old conversation while the
// rail claimed another project — the state the chip explains as "Browsing X;
// live session is in Y"), and clicking an already-expanded unselected project
// did nothing visible, which is why closing one "sometimes" needed two clicks.
describe("project header is a fold control, not a repo switch", () => {
  const headFor = (doc: Document, name: string) =>
    doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf(name)]
      .querySelector(".rail-repo-head") as HTMLElement;
  const sessionCount = (doc: Document, name: string) =>
    doc.querySelectorAll(".rail-repo")[repoNames(doc).indexOf(name)]
      .querySelectorAll(".rail-session").length;

  it("collapses an expanded unselected project on the FIRST click", () => {
    const { doc, window, posted } = boot("/work/alpha");
    // Give beta (not the selected project) some rows, so it renders expanded.
    dispatch(window, {
      type: "repoSessions",
      cwd: "/work/beta",
      entries: [row("b1", "/work/beta", "beta one", 5)],
      dots: {},
      total: 1,
    });
    expect(sessionCount(doc, "beta")).toBe(1);

    click(window, headFor(doc, "beta"));

    // One click, actually folded — and no repo switch rode along with it.
    expect(sessionCount(doc, "beta")).toBe(0);
    expect(posted.filter((p) => p.type === "selectRepo")).toEqual([]);

    // ...and it reopens, still without switching.
    click(window, headFor(doc, "beta"));
    expect(sessionCount(doc, "beta")).toBe(1);
    expect(posted.filter((p) => p.type === "selectRepo")).toEqual([]);
  });
});

// The phone's projects drawer opens OVER the conversation, and the model, mode
// and context popovers are anchored to the composer it covers. web/chat.html
// owns the drawer (see `withRail` above: the mount is the relay page's), so the
// renderer cannot see it open — it exposes the close instead.
describe("the shell can close the renderer's toolbar popovers", () => {
  const openers = [
    ["context", "donut", "context-popover"],
    ["model / gear", "gear-btn", "gear-popover"],
  ] as const;

  it.each(openers)("closes the %s popover", (_label, button, popover) => {
    const h = bootWebview();
    withRail(h.window);
    dispatch(h.window, { type: "session", provider: "grok", models: [], currentModelId: "m" } as any);
    click(h.window, h.doc.getElementById(button)!);
    expect(h.doc.getElementById(popover)!.hidden).toBe(false);

    (h.window as any).afkpilotLayers.closePopovers();
    expect(h.doc.getElementById(popover)!.hidden).toBe(true);
  });

  it("closes the picker's Mode page through the same shell entry", () => {
    const h = bootWebview();
    withRail(h.window);
    dispatch(h.window, { type: "modeChanged", modeId: "agent" });
    dispatch(h.window, { type: "openModePopover" });
    expect(h.doc.getElementById("gear-popover")!.dataset.page).toBe("mode");
    (h.window as any).afkpilotLayers.closePopovers();
    expect(h.doc.getElementById("gear-popover")!.hidden).toBe(true);
  });

  // It is not a Back closer: a popover dismisses on the next tap anywhere, so
  // giving it a history entry would spend the gesture that belongs to the
  // drawer under it.
  it("is not counted as a layer", () => {
    const h = bootWebview();
    withRail(h.window);
    const layers = (h.window as any).afkpilotLayers;
    click(h.window, h.doc.getElementById("donut")!);
    expect(layers.depth).toBe(0);
    expect(layers.dismissTop()).toBe(false);
  });
});

/**
 * The icon picker has to survive the keyboard it raises.
 *
 * A resize closes the rail's menus, which is right for a MENU -- it hangs under
 * a row that has probably moved. It was wrong for a picker the user is working
 * in, because on a phone the on-screen keyboard IS a resize: the picker focused
 * its search box, the keyboard opened, the resize fired, and the picker removed
 * itself the frame after it appeared. The owner saw "something flashes and
 * disappears", and only for icons -- the colour picker focuses a swatch button,
 * raises no keyboard, and never hit it.
 *
 * No browser gate could catch this. `e2e:screens` drives real Chromium and
 * opens this very picker, but a headless browser has no software keyboard, so
 * the resize never fires there. The event is the whole mechanism, so a test
 * that dispatches it is the honest gate.
 */
describe("the project icon picker", () => {
  const withMarks = (entries = repos) =>
    entries.map((r) => ({ ...r, color: "", icon: r.cwd === "/work/beta" ? "rocket" : "" }));

  const openPicker = (h: any) => {
    dispatch(h.window, {
      type: "repos",
      entries: withMarks(),
      selectedCwd: "/work/alpha",
      activeCwd: "/work/alpha",
    });
    const alpha = h.doc.querySelectorAll(".rail-repo")[repoNames(h.doc).indexOf("alpha")];
    const menu = openMenu(h.window, alpha.querySelector(".rail-repo-head") as HTMLElement);
    const item = menuItem(menu, "Set icon");
    expect(item, "the project menu offers no Set icon").not.toBe(undefined);
    click(h.window, item as HTMLElement);
    return h.doc.querySelector(".repo-icon-picker") as HTMLElement;
  };

  it("stays open when the on-screen keyboard resizes the window", () => {
    const h = bootWebview({ remote: true, beforeScripts: withRail });
    expect(openPicker(h)).not.toBe(null);
    h.window.dispatchEvent(new h.window.Event("resize"));
    expect(
      h.doc.querySelector(".repo-icon-picker"),
      "the picker closed itself on a resize -- the keyboard is a resize",
    ).not.toBe(null);
  });

  it("narrows the grid to one category when a category is clicked", () => {
    // Half the contract. The other half is CSS -- setting `hidden` on a cell
    // whose stylesheet declares `display: grid` hides nothing at all -- and no
    // DOM test can see that, because this harness applies no stylesheet. The
    // companion assertion lives in repo-icons.test.ts.
    const h = bootWebview({ remote: true, beforeScripts: withRail });
    const picker = openPicker(h);
    const cells = () => Array.from(picker.querySelectorAll(".repo-icon-cell")) as HTMLElement[];
    const shown = () => cells().filter((c) => !c.hidden).length;
    const all = shown();
    expect(all, "the picker drew no marks").toBeGreaterThan(20);
    const tab = Array.from(picker.querySelectorAll(".repo-icon-tab"))
      .find((t) => t.textContent === "Build") as HTMLElement | undefined;
    expect(tab, "the picker offers no Build category").not.toBe(undefined);
    click(h.window, tab as HTMLElement);
    expect(shown(), "clicking a category did not narrow the grid").toBeLessThan(all);
    // The default is groupless on purpose: "put it back" must not hide behind
    // a tab you would have to guess.
    expect(
      (picker.querySelector(".repo-icon-cell.is-default") as HTMLElement).hidden,
      "the default folder hid itself behind a category",
    ).toBe(false);
  });

  it("keeps the focus in its search box, so the keyboard it raised can be typed into", () => {
    // The keyboard IS the resize, so the element that raised it is exactly the
    // element a resize must not blur. The first version of this fix took the
    // picker out of the document and put it straight back: the markup after is
    // identical, and the focus is gone. Dispatching a resize at an UNFOCUSED
    // picker -- which is what the test above does -- is the one state where
    // that cannot show, so this asserts on focus and not on the node.
    const h = bootWebview({ remote: true, beforeScripts: withRail });
    const picker = openPicker(h);
    const search = picker.querySelector(".repo-icon-search") as HTMLElement;
    expect(search, "the picker has no search box").not.toBe(null);
    search.focus();
    expect(h.doc.activeElement, "the search box would not take focus").toBe(search);
    h.window.dispatchEvent(new h.window.Event("resize"));
    expect(
      h.doc.activeElement,
      "the resize blurred the search box -- so tapping it raises a keyboard that closes again",
    ).toBe(search);
  });

  it("still lets a resize close a menu, which is what that listener is for", () => {
    const h = bootWebview({ remote: true, beforeScripts: withRail });
    dispatch(h.window, {
      type: "repos",
      entries: withMarks(),
      selectedCwd: "/work/alpha",
      activeCwd: "/work/alpha",
    });
    const alpha = h.doc.querySelectorAll(".rail-repo")[repoNames(h.doc).indexOf("alpha")];
    openMenu(h.window, alpha.querySelector(".rail-repo-head") as HTMLElement);
    expect(h.doc.querySelector(".rail-menu")).not.toBe(null);
    h.window.dispatchEvent(new h.window.Event("resize"));
    expect(h.doc.querySelector(".rail-menu")).toBe(null);
  });

  it("survives the catalog refresh the host sends whenever a file changes", () => {
    // The rebuild used to close both pickers outright, so on a phone and in
    // the desktop app the grid vanished while you were reading it -- the same
    // report the VS Code side bar got, from the same producer: the host
    // re-sends the catalog whenever the files behind it change, and another
    // agent writing transcripts drives that every second or two.
    //
    // The rebuild here is a repo RENAME, not a sessions frame, for the reason
    // the VS Code suite records: sessions do not render under a collapsed
    // project, so "still there" would pass for the wrong reason. A project row
    // is always drawn, so the renamed label proves the rail really did rebuild
    // under the open picker.
    const h = bootWebview({ remote: true, beforeScripts: withRail });
    const picker = openPicker(h);
    expect(picker).not.toBe(null);
    const search = picker.querySelector(".repo-icon-search") as HTMLElement;
    search.focus();
    dispatch(h.window, {
      type: "repos",
      entries: withMarks(repos).map((r) =>
        r.cwd === "/work/gamma" ? { ...r, label: "renamed" } : r),
      selectedCwd: "/work/alpha",
      activeCwd: "/work/alpha",
    });
    expect(repoNames(h.doc), "the rail did not rebuild, so this proves nothing")
      .toContain("renamed");
    expect(
      h.doc.querySelector(".repo-icon-picker"),
      "the rail rebuild closed the picker the user was reading",
    ).toBe(picker);
    expect(
      h.doc.activeElement,
      "the picker survived but lost its focus -- it was taken out and put back",
    ).toBe(search);
  });

  it("opens on the live row when the rail rebuilt while its menu was open", () => {
    // The host re-sends the catalog whenever files change, so the rail can
    // rebuild between opening a project's menu and choosing an item. The item
    // still held the menu button the row was built with; a picker opened on
    // that detached node was placed against nothing, and the next resize --
    // the keyboard its own search box raises on a phone -- closed it as if its
    // row were gone. Both pickers take their anchor from the same menu.
    for (const [label, selector] of [["Set icon", ".repo-icon-picker"], ["Set color", ".rail-color-picker"]]) {
      const h = bootWebview({ remote: true, beforeScripts: withRail });
      dispatch(h.window, {
        type: "repos",
        entries: withMarks(),
        selectedCwd: "/work/alpha",
        activeCwd: "/work/alpha",
      });
      const alpha = h.doc.querySelectorAll(".rail-repo")[repoNames(h.doc).indexOf("alpha")];
      const menu = openMenu(h.window, alpha.querySelector(".rail-repo-head") as HTMLElement);
      dispatch(h.window, {
        type: "repos",
        entries: withMarks(repos).map((r) =>
          r.cwd === "/work/gamma" ? { ...r, label: "renamed" } : r),
        selectedCwd: "/work/alpha",
        activeCwd: "/work/alpha",
      });
      expect(repoNames(h.doc), "the rail did not rebuild, so this proves nothing").toContain("renamed");
      const item = menuItem(menu, label);
      expect(item, `the menu that survived the rebuild offers no ${label}`).not.toBe(undefined);
      click(h.window, item as HTMLElement);
      expect(h.doc.querySelector(selector), `${label} opened nothing`).not.toBe(null);
      h.window.dispatchEvent(new h.window.Event("resize"));
      expect(
        h.doc.querySelector(selector),
        `${label}: a resize closed the picker opened after a rebuild -- it was anchored to the replaced row`,
      ).not.toBe(null);
    }
  });

  it("closes rather than strands itself when its anchor is gone", () => {
    // The other half of the rule: follow the anchor while it exists, and give
    // up when a rebuild has taken the row away, rather than leaving a fixed
    // popover pointing at nothing.
    const h = bootWebview({ remote: true, beforeScripts: withRail });
    expect(openPicker(h)).not.toBe(null);
    dispatch(h.window, {
      type: "repos",
      entries: withMarks(repos.filter((r) => r.cwd !== "/work/alpha")),
      selectedCwd: "/work/beta",
      activeCwd: "/work/beta",
    });
    h.window.dispatchEvent(new h.window.Event("resize"));
    expect(h.doc.querySelector(".repo-icon-picker")).toBe(null);
  });
});

// A click the host has acknowledged (`sessionOpening`) is not given up on after
// ten seconds: a cold load can take a minute, and a click can wait behind a load
// another view started. The highlight stays, says "opening…" while it waits, and
// only an identity frame or the host's `failed` ends it.
describe("a click the host is opening", () => {
  const bootClick = (named = false) => {
    const h = bootWebview({
      remote: true,
      beforeScripts: (w: any) => {
        withRail(w);
        w.__grokRailTransitionTimeoutMs = 5;
      },
    });
    dispatch(h.window, { type: "repos", entries: repos, selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });
    dispatch(h.window, {
      ...sessionsFrame([row("a1", "/work/alpha", "alpha one", 9), row("a2", "/work/alpha", "alpha two", 8)]),
      activeId: "a1",
    });
    if (named) dispatch(h.window, { type: "session", sessionId: "a1", models: [] });
    const rows = () => h.doc.querySelectorAll(".rail-repo")[repoNames(h.doc).indexOf("alpha")].querySelectorAll(".rail-session");
    click(h.window, rows()[1] as HTMLElement);
    return { ...h, rows };
  };
  const activeName = (doc: Document) => doc.querySelector(".rail-session.active .rail-session-name")?.textContent;
  const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  it("shows a start error for the requested conversation and ignores a late error from the old one", () => {
    const { doc, window } = bootClick(true);
    dispatch(window, { type: "sessionOpening", sessionId: "a2", queued: true });
    dispatch(window, { type: "clearMessages" });
    dispatch(window, { type: "error", sessionId: "a1", text: "Old conversation failed" });
    expect.soft(doc.querySelector(".msg.error")).toBeNull();
    dispatch(window, { type: "error", sessionId: "a2", text: "Antigravity sign-in is already in progress." });
    expect.soft(doc.querySelector(".msg.error")?.textContent).toContain("Antigravity sign-in is already in progress.");
    expect.soft(doc.querySelector(".rail-session-opening")).toBeNull();
    window.close();
  });

  it("keeps the highlight past the give-up timer, says opening while queued, and lands", async () => {
    const { doc, window, posted } = bootClick();
    expect(posted).toContainEqual(expect.objectContaining({ type: "resumeSession", id: "a2" }));
    dispatch(window, { type: "sessionOpening", sessionId: "a2" });
    dispatch(window, { type: "sessionOpening", sessionId: "a2", queued: true });
    await later(30);
    expect(activeName(doc)).toBe("alpha two");
    expect(doc.querySelector(".rail-session.active .rail-session-opening")?.textContent).toBe("opening\u2026");
    dispatch(window, {
      ...sessionsFrame([row("a1", "/work/alpha", "alpha one", 9), row("a2", "/work/alpha", "alpha two", 8)]),
      activeId: "a2",
    });
    expect(activeName(doc)).toBe("alpha two");
    expect(doc.querySelector(".rail-session-opening")).toBeNull();
  });

  it("an unanswered click still gives up; a failed one gives up at once", async () => {
    const unanswered = bootClick();
    await vi.waitFor(() => expect(activeName(unanswered.doc)).toBe("alpha one"), { timeout: 10_000 });

    const failed = bootClick();
    dispatch(failed.window, { type: "sessionOpening", sessionId: "a2", queued: true });
    expect(activeName(failed.doc)).toBe("alpha two");
    dispatch(failed.window, { type: "sessionOpening", sessionId: "a2", failed: true });
    expect(activeName(failed.doc)).toBe("alpha one");
    // An acknowledgement for a conversation this view did not click changes nothing.
    const other = bootClick();
    dispatch(other.window, { type: "sessionOpening", sessionId: "zzz", queued: true });
    expect(other.doc.querySelector(".rail-session-opening")).toBeNull();
    await vi.waitFor(() => expect(activeName(other.doc)).toBe("alpha one"), { timeout: 10_000 });
  });
});

describe("desk conversation open failures", () => {
  it.each(["startup reopen", "Projects rail", "editor tab", "split pane", "Antigravity retry"])(
    "shows the scoped error after a %s", surface => {
      const { doc, window } = bootWebview({ vscode: surface !== "split pane", beforeScripts(win) {
        if (surface === "editor tab" || surface === "split pane") win.document.body.dataset.editorChat = "true";
        if (surface === "split pane") Object.assign(win, { grokDesktopShell: true });
      } });
      try {
        if (surface !== "startup reopen") {
          dispatch(window, { type: "session", sessionId: "previous", models: [] });
          dispatch(window, { ...sessionsFrame([]), activeId: "previous" });
        }
        if (surface === "startup reopen" || surface === "Projects rail") {
          dispatch(window, { type: "sessionOpening", sessionId: "requested" });
        }
        dispatch(window, { type: "clearMessages" });
        if (surface === "editor tab" || surface === "Antigravity retry") {
          dispatch(window, { type: "sessionName", sessionId: "requested", name: "Requested" });
        }
        const text = "Could not open the requested conversation.";
        dispatch(window, { type: "error", sessionId: "requested", text });
        expect(doc.querySelector(".msg.error")?.textContent).toContain(text);
      } finally {
        window.close();
      }
    },
  );
});

// Recent uses the host?s authorized rows, including folders outside Projects.
describe("Recent from the host", () => {
  afterEach(() => { vi.useRealTimers(); });
  const openRecent = (doc: Document, window: Window) => {
    const btn = doc.querySelector("#rail-tab-recent") as HTMLElement;
    click(window, btn);
  };
  const recentNames = (doc: Document) =>
    [...doc.querySelectorAll(".rail-list.rail-recent .rail-session-name")].map((e) => e.textContent);

  it.each(["desktop", "browser", "phone"])("keeps one newest-first Recent list below Pinned on %s", (surface) => {
    const now = new Date(2026, 2, 30, 12).getTime();
    const today = new Date(2026, 2, 30).getTime();
    const yesterday = new Date(2026, 2, 29).getTime();
    const { doc, window } = bootWebview({ remote: surface !== "desktop", beforeScripts: (w) => {
      withRail(w);
      Object.defineProperty(w, "innerWidth", { value: surface === "phone" ? 390 : 1280 });
      Object.assign(w, { grokDesktopShell: surface === "desktop", Date: class extends Date {
        static now() { return now; }
      } });
    } });
    const cwd = repos[0].cwd;
    dispatch(window, { type: "repos", entries: repos, selectedCwd: cwd, activeCwd: cwd });
    const pinned = { ...row("pin", cwd, "Pinned chat", today), pinnedAt: now, recentEligible: true };
    const entries = [
      row("older", cwd, "Before yesterday", yesterday - 1),
      row("today", cwd, "Start of today", today),
      row("yesterday-start", cwd, "Start of yesterday", yesterday),
      row("latest", cwd, "Latest chat", today + 60_000),
      row("yesterday-end", cwd, "End of yesterday", today - 1),
      pinned,
    ];
    dispatch(window, { ...sessionsFrame(entries), activeId: "latest" });
    dispatch(window, { type: "pinnedSessions", entries: [pinned], dots: {} });
    dispatch(window, { type: "recentSessions", entries, dots: {} });
    openRecent(doc, window);
    const sections = () => [...doc.querySelectorAll("#rail-scroll .rail-head")].map((head) => {
      expect(head.querySelector("button, .rail-head-twisty")).toBeNull();
      return [head.querySelector(".rail-head-title")?.textContent,
        ...[...head.nextElementSibling!.querySelectorAll(".rail-session-name")].map((entry) => entry.textContent)];
    });
    expect(sections()).toEqual([
      ["Pinned", "Pinned chat"],
      ["Recent sessions", "Latest chat", "Start of today", "End of yesterday", "Start of yesterday", "Before yesterday"],
    ]);
    expect(recentNames(doc)).toEqual(["Latest chat", "Start of today", "End of yesterday", "Start of yesterday", "Before yesterday"]);
    expect(doc.querySelectorAll('[data-session-id="pin"]')).toHaveLength(1);
    const subtitle = (id: string) => doc.querySelector(`[data-session-id="${id}"] .rail-recent-meta`)?.textContent;
    expect([subtitle("yesterday-end"), subtitle("yesterday-start"), subtitle("older")])
      .toEqual(["alpha · 12h", "alpha · 1d", "alpha · 2d"]);
    expect(doc.querySelector('[data-session-id="latest"]')?.getAttribute("aria-current")).toBe("true");
    expect(doc.querySelector(".rail-recent-pinned")).toBeNull();
    dispatch(window, { type: "pinnedSessions", entries: [], dots: {} });
    dispatch(window, { type: "recentSessions", entries: [entries[1]], dots: {} });
    expect(sections()).toEqual([]);
    expect(recentNames(doc)).toEqual(["Start of today"]);
    dispatch(window, { type: "recentSessions", entries: [], dots: {} });
    expect(sections()).toEqual([]);
  });

  it("defaults to Recent on a phone and remembers a selection across widths", () => {
    const bootWidth = (width: number, saved?: string) => {
      const h = bootWebview({ remote: true, beforeScripts: (w) => {
        Object.defineProperty(w, "innerWidth", { value: width });
        if (saved) w.localStorage.setItem("grok.railView", saved);
        withRail(w);
      } });
      dispatch(h.window, { type: "repos", entries: repos, selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });
      dispatch(h.window, { type: "recentSessions", entries: [], dots: {} });
      return h;
    };
    const phone = bootWidth(390);
    const wide = bootWidth(1280);
    expect(phone.doc.querySelector("#rail-tab-recent")?.getAttribute("aria-selected")).toBe("true");
    expect(wide.doc.querySelector("#rail-tab-projects")?.getAttribute("aria-selected")).toBe("true");
    expect(phone.doc.querySelector(".rail-new-session + [role=tablist]")).not.toBeNull();
    const tab = phone.doc.querySelector("#rail-tab-recent") as HTMLElement;
    tab.dispatchEvent(new phone.window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(phone.doc.activeElement?.id).toBe("rail-tab-projects");
    const saved = phone.window.localStorage.getItem("grok.railView")!;
    expect(saved).toBe("projects");
    expect(bootWidth(390, saved).doc.querySelector("#rail-tab-projects")?.getAttribute("aria-selected")).toBe("true");
    openRecent(wide.doc, wide.window);
    expect(bootWidth(1280, wide.window.localStorage.getItem("grok.railView")!)
      .doc.querySelector("#rail-tab-recent")?.getAttribute("aria-selected")).toBe("true");
  });

  it("shows a parent's mark and the agent status and keeps ineligible pins in Projects", () => {
    const { doc, window } = boot();
    const t = Date.now();
    const project = "/work/alpha";
    const worktree = { ...row("wt", "/worktrees/task", "Fix the scheduler", t - 120_000),
      projectCwd: project, managedWorktree: true, provider: "claude" };
    const human = { ...row("human", "/work/beta", "Pinned chat", t - 86_400_000), pinnedAt: t, recentEligible: true };
    const terminal = { ...row("cli", project, "Automated run", t - 2), pinnedAt: t - 1, recentEligible: false };
    dispatch(window, { type: "repos", entries: repos.map((repo) => repo.cwd === project
      ? { ...repo, icon: "cloud", color: "blue" } : repo), selectedCwd: project, activeCwd: project });
    const treeMark = doc.querySelector('.rail-repo-head[title="/work/alpha"] .rail-twisty')!;
    dispatch(window, { ...sessionsFrame([worktree]), activeId: "wt" });
    dispatch(window, { type: "pinnedSessions", entries: [human, terminal], dots: {} });
    dispatch(window, { type: "recentSessions", entries: [human, worktree], dots: { wt: "working" } });
    openRecent(doc, window);
    expect(recentNames(doc)).toEqual(["Fix the scheduler"]);
    expect(doc.querySelector(".rail-pinned")?.textContent).toContain("Pinned chat");
    expect(doc.querySelector('[data-session-id="cli"]')).toBeNull();
    const active = doc.querySelector('.rail-recent [data-session-id="wt"]')!;
    expect(active.classList.contains("active")).toBe(true);
    expect(active.querySelector(".rail-twisty")?.innerHTML).toBe(treeMark.innerHTML);
    expect(active.querySelector(".rail-twisty")?.getAttribute("data-repo-color")).toBe("blue");
    expect(active.querySelector(".rail-recent-title")?.firstElementChild?.className).toBe("rail-session-branch");
    expect(active.querySelector(".rail-recent-meta")?.textContent).toBe("alpha · 2m");
    expect(active.querySelector(".rail-recent-meta .session-row-state")?.getAttribute("data-dot")).toBe("working");
    expect(active.firstElementChild?.classList.contains("provider-claude")).toBe(true);
    expect(active.querySelector(".rail-recent-meta .rail-twisty")).not.toBeNull();
    dispatch(window, { type: "sessionDot", id: "wt", dot: "needs-you" });
    expect(doc.querySelector('.rail-recent [data-session-id="wt"]')).toBe(active);
    const patched = active.outerHTML;
    dispatch(window, { type: "recentSessions", entries: [human, worktree], dots: { wt: "needs-you" } });
    expect(doc.querySelector('.rail-recent [data-session-id="wt"]')?.outerHTML).toBe(patched);
    const search = doc.querySelector("#rail-search") as HTMLInputElement;
    click(window, doc.getElementById("rail-search-toggle")!);
    search.value = "scheduler";
    search.dispatchEvent(new window.Event("input"));
    expect(recentNames(doc)).toEqual(["Fix the scheduler"]);
    expect(doc.querySelector("#rail-scroll .rail-head")).toBeNull();
    expect(doc.querySelector(".rail-recent-note")).toBeNull();
    search.value = "";
    click(window, doc.querySelector("#rail-tab-projects") as HTMLElement);
    expect(doc.querySelector('.rail-projects [data-session-id="wt"]')).toBeTruthy();
    expect(doc.querySelector('.rail-pinned [data-session-id="cli"]')).toBeTruthy();
  });

  it("renders all ten rows from an older host and groups eligible old pins once", () => {
    const { doc, window, posted } = boot();
    const entries = Array.from({ length: 10 }, (_, i) =>
      row(`old${i}`, "/work/alpha", `Chat ${i}`, Date.now() - i * 60_000));
    dispatch(window, { type: "pinnedSessions", entries: [{ ...entries[2], pinnedAt: Date.now() }], dots: {} });
    dispatch(window, { type: "recentSessions", entries, dots: {} });
    openRecent(doc, window);
    expect(doc.querySelector(".rail-pinned .rail-session-name")?.textContent).toBe("Chat 2");
    expect(recentNames(doc)).toEqual(["Chat 0", "Chat 1", "Chat 3", "Chat 4", "Chat 5", "Chat 6", "Chat 7", "Chat 8", "Chat 9"]);
    click(window, doc.getElementById("rail-search-toggle")!);
    const input = doc.querySelector<HTMLInputElement>("#rail-search")!;
    input.value = "chat 9";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    expect(recentNames(doc)).toEqual(["Chat 9"]);
    expect(doc.querySelector("#rail-scroll .rail-head")).toBeNull();
    expect(posted.some((msg) => msg.type === "searchRecentSessions")).toBe(false);
  });

  it("keeps a matching eligible pin outside the loaded Recent page and deduplicates search replies", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { doc, window, posted } = bootWebview({ remote: true, beforeScripts: (window) => {
      withRail(window);
      Object.assign(window, { setTimeout, clearTimeout });
    } });
    const now = Date.now();
    const pin = { ...row("pin", "/work/beta", "Match pinned", now - 60_000), pinnedAt: now, recentEligible: true };
    const recent = row("other", "/work/alpha", "Match recent", now);
    dispatch(window, { type: "repos", entries: repos, selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });
    dispatch(window, { type: "initialState", capabilities: { recentSessionSearch: true } });
    dispatch(window, { type: "pinnedSessions", entries: [pin], dots: {} });
    dispatch(window, { type: "recentSessions", entries: [recent], dots: {} });
    openRecent(doc, window);
    expect(doc.querySelector(".rail-pinned .rail-session-name")?.textContent).toBe("Match pinned");
    click(window, doc.getElementById("rail-search-toggle")!);
    const input = doc.querySelector<HTMLInputElement>("#rail-search")!;
    input.value = "match";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    expect(doc.querySelector(".rail-pinned .rail-session-name")?.textContent).toBe("Match pinned");
    vi.advanceTimersByTime(200);
    const request = posted.find(msg => msg.type === "searchRecentSessions")!;
    dispatch(window, { type: "recentSessionSearch", requestId: request.requestId, done: true, dots: {}, entries: [recent, pin] });
    expect([...doc.querySelectorAll(".rail-head-title")].map((el) => el.textContent)).toEqual(["Pinned", "Recent sessions"]);
    // A label, not a control: the group does not fold.
    expect(doc.querySelectorAll(".rail-head-quiet button")).toHaveLength(0);
    expect(doc.querySelectorAll('[data-session-id="pin"]')).toHaveLength(1);
    expect(recentNames(doc)).toEqual(["Match recent"]);
    dispatch(window, { type: "pinnedSessions", entries: [], dots: {} });
    expect(doc.querySelector(".rail-head-title")).toBeNull();
    expect(recentNames(doc)).toEqual(["Match recent", "Match pinned"]);
  });

  it("only focuses search on demand and dismisses an empty field or an explicit clear", () => {
    const { doc, window } = boot();
    const toggle = doc.getElementById("rail-search-toggle")!;
    const input = doc.querySelector<HTMLInputElement>("#rail-search")!;
    const wrap = input.closest<HTMLElement>(".rail-search-wrap")!;
    const escape = () => input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(wrap.hidden).toBe(true);
    expect(doc.activeElement).not.toBe(input);
    click(window, toggle);
    expect(wrap.hidden).toBe(false);
    expect(doc.activeElement).toBe(input);
    escape();
    expect(wrap.hidden).toBe(true);
    expect(doc.activeElement).toBe(toggle);
    click(window, toggle);
    doc.body.dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true }));
    expect(wrap.hidden).toBe(true);
    click(window, toggle);
    input.value = "alpha";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    escape();
    doc.body.dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true }));
    expect(wrap.hidden).toBe(false);
    expect(input.value).toBe("alpha");
    click(window, doc.querySelector<HTMLElement>(".rail-search-clear")!);
    expect(wrap.hidden).toBe(true);
    expect(input.value).toBe("");
  });

  it("debounces Recent search and ignores replies after edits, tab changes and reconnect", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { doc, window, posted } = bootWebview({ remote: true, beforeScripts: (window) => {
      withRail(window);
      Object.assign(window, { setTimeout, clearTimeout });
    } });
    dispatch(window, { type: "repos", entries: repos, selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });
    dispatch(window, { type: "initialState", capabilities: { recentSessionSearch: true } });
    const entries = Array.from({ length: 50 }, (_, i) =>
      row(`latest-${i}`, "/work/alpha", `Chat ${i}`, Date.now() - i * 60_000));
    dispatch(window, { type: "recentSessions", entries, dots: {} });
    dispatch(window, sessionsFrame([
      row("project-hit", "/work/alpha", "Scheduler change"),
      row("project-other", "/work/alpha", "Other chat"),
    ]));
    openRecent(doc, window);
    click(window, doc.getElementById("rail-search-toggle")!);
    const input = doc.querySelector<HTMLInputElement>("#rail-search")!;
    const enter = (value: string) => {
      input.value = value;
      input.dispatchEvent(new window.Event("input", { bubbles: true }));
    };
    const requests = () => posted.filter((msg) => msg.type === "searchRecentSessions");
    const reply = (requestId: number, title: string) => dispatch(window, {
      type: "recentSessionSearch", requestId, done: true, dots: {},
      entries: [{ ...row("older", "/work/beta", title, Date.now() - 70 * 60_000), provider: "claude" }],
    });
    enter("s");
    vi.advanceTimersByTime(100);
    enter("sch");
    vi.advanceTimersByTime(100);
    enter("scheduler");
    expect(requests()).toHaveLength(0);
    vi.advanceTimersByTime(200);
    expect(requests()).toHaveLength(1);
    const first = requests()[0].requestId;
    expect(requests()[0].query).toBe("scheduler");
    enter("schedule");
    reply(first, "Stale chat");
    expect(recentNames(doc)).toEqual([]);
    vi.advanceTimersByTime(200);
    expect(requests()).toHaveLength(2);
    reply(requests()[1].requestId, "Scheduler from last week");
    expect(recentNames(doc)).toEqual(["Scheduler from last week"]);
    expect(doc.querySelector("#rail-scroll .rail-head")).toBeNull();
    expect(doc.querySelector(".rail-recent .provider-claude")).not.toBeNull();
    const result = doc.querySelector('.rail-recent [data-session-id="older"]')!;
    expect(result.firstElementChild?.classList.contains("provider-claude")).toBe(true);
    expect(result.querySelector(".rail-recent-meta .session-project-mark")).not.toBeNull();
    expect(result.querySelector(".session-row-time")?.textContent).toBe("1h");
    click(window, doc.querySelector<HTMLElement>("#rail-tab-projects")!);
    expect(input.value).toBe("schedule");
    expect(repoNames(doc)).toEqual(["alpha"]);
    expect(sessionNames(doc, 0)).toEqual(["Scheduler change"]);
    openRecent(doc, window);
    vi.advanceTimersByTime(200);
    expect(requests()).toHaveLength(3);
    const beforeReconnect = requests()[2].requestId;
    dispatch(window, { type: "initialState", capabilities: { recentSessionSearch: true } });
    reply(beforeReconnect, "Stale connection");
    expect(recentNames(doc)).toEqual([]);
    vi.advanceTimersByTime(200);
    expect(requests()).toHaveLength(4);
    const beforeSwitch = requests()[3].requestId;
    dispatch(window, { type: "repos", entries: repos, selectedCwd: "/work/beta", activeCwd: "/work/beta" });
    reply(beforeSwitch, "Stale selection");
    expect(recentNames(doc)).toEqual([]);
    click(window, doc.querySelector<HTMLElement>(".rail-search-clear")!);
    expect(recentNames(doc)).toHaveLength(50);
  });

  it("shows exactly the host's list, and drops a removed conversation from it", () => {
    const { doc, window } = boot();
    dispatch(window, sessionsFrame([row("a1", "/work/alpha", "listed only", 9), row("a2", "/work/alpha", "sent in", 8)]));
    dispatch(window, { type: "recentSessions", dots: {}, entries: [
      row("x1", "/scratch/notes", "outside any project", 10),
      row("a2", "/work/alpha", "sent in", 8),
    ] });
    openRecent(doc, window);
    expect(recentNames(doc)).toEqual(["outside any project", "sent in"]);
    // A folder that is not a project still says where the conversation lives.
    expect(doc.querySelector(".rail-list.rail-recent .rail-recent-meta")?.textContent).toMatch(/^notes · /);
    dispatch(window, { type: "sessionRemoved", id: "x1", cwd: "/scratch/notes" });
    expect(recentNames(doc)).toEqual(["sent in"]);
  });

  it("shows Projects on a phone until the host provides Recent, even with Recent saved", () => {
    const { doc, window } = bootWebview({ remote: true, beforeScripts: (w) => {
      Object.defineProperty(w, "innerWidth", { value: 390 });
      w.localStorage.setItem("grok.railView", "recent");
      withRail(w);
    } });
    dispatch(window, { type: "repos", entries: repos, selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });
    dispatch(window, sessionsFrame([row("a1", "/work/alpha", "Listed in the project", Date.now())]));
    expect(doc.querySelector(".rail-projects .rail-session-name")?.textContent).toBe("Listed in the project");
    expect(doc.querySelector("#rail-tab-recent")).toBeNull();
    expect(doc.querySelector(".rail-new-session")?.textContent).toBe("New session");

    dispatch(window, { type: "recentSessions", entries: [], dots: {} });
    expect(doc.querySelector("#rail-tab-recent")?.getAttribute("aria-selected")).toBe("true");
    expect(recentNames(doc)).toEqual([]);
  });
});

// The first few projects start open, the rest folded, and your own open/fold
// choice is remembered per viewer. Folding is display only: every project's
// list is fetched (after the one probe), because the Archive's age rule needs
// a project's own rows -- fetching folded ones only on opening left a quiet
// project in Projects here while the VS Code rail had archived it.
describe("folded project lists", () => {
  const many = ["alpha", "beta", "delta", "epsilon", "gamma", "zeta"].map((name, i) =>
    ({ cwd: `/work/${name}`, label: name, available: true, pinned: false, updatedAt: 10 + i }));
  const asked = (posted: any[]) => posted.filter((m) => m.type === "listRepoSessions").map((m) => m.cwd);
  const answer = (window: Window, cwd: string) =>
    dispatch(window, { type: "repoSessions", cwd, entries: [row(`${cwd}-1`, cwd, `${cwd} chat`, Date.now())], dots: {}, total: 1 });
  const head = (doc: Document, label: string) =>
    [...doc.querySelectorAll(".rail-repo")].find((s) => s.querySelector(".rail-repo-label")?.textContent === label)!;
  function bootMany(seed?: string) {
    const h = bootWebview({ remote: true, beforeScripts: (w: any) => {
      withRail(w);
      if (seed) w.localStorage.setItem("grok.remote.railShape:default", seed);
    } });
    dispatch(h.window, { type: "repos", entries: many, selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });
    return h;
  }

  it("asks for every project after the probe, and keeps the folded ones folded", () => {
    const { doc, window, posted } = bootMany();
    // One probe before the host has shown it answers previews...
    expect(asked(posted)).toEqual(["/work/beta"]);
    answer(window, "/work/beta");
    // ...then every other project, open or folded (alpha is the selected
    // project and lists through `sessions`).
    expect([...asked(posted)].sort()).toEqual(["/work/beta", "/work/delta", "/work/epsilon", "/work/gamma", "/work/zeta"]);
    for (const name of ["epsilon", "gamma", "zeta"]) {
      expect(head(doc, name).getAttribute("data-expanded")).toBe("0");
      expect(head(doc, name).textContent).not.toContain("Loading…");
    }
    // Opening a folded project shows what is already there, without asking again.
    answer(window, "/work/gamma");
    click(window, head(doc, "gamma").querySelector(".rail-repo-head") as HTMLElement);
    expect(asked(posted).filter((c) => c === "/work/gamma")).toHaveLength(1);
    expect(head(doc, "gamma").getAttribute("data-expanded")).toBe("1");
    expect(head(doc, "gamma").textContent).toContain("/work/gamma chat");
  });

  it("keeps an empty project in view while a new conversation is being made there", () => {
    const h = bootWebview({ remote: true, beforeScripts: withRail });
    const archivable = many.map((r) => ({ ...r, archived: false }));
    dispatch(h.window, { type: "repos", entries: archivable, selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });
    const projects = () => [...h.doc.querySelectorAll(".rail-list.rail-projects .rail-repo-label")].map((e) => e.textContent);
    // Not answered yet, so the age rule has nothing to go on and leaves it in view.
    expect(projects()).toContain("zeta");
    const add = head(h.doc, "zeta").querySelector(".rail-action-btn") as HTMLElement;
    click(h.window, add);
    // Its list comes back empty before the host has switched to it: with no
    // conversations the age rule would archive it, placeholder and all.
    dispatch(h.window, { type: "repoSessions", cwd: "/work/zeta", entries: [], dots: {}, total: 0 });
    expect(projects()).toContain("zeta");
    expect(head(h.doc, "zeta").textContent).toContain("New session");
  });

  it("archives a quiet folded project, as the VS Code rail does", () => {
    const old = Date.now() - 60 * 24 * 60 * 60 * 1000;
    const h = bootWebview({ remote: true, beforeScripts: withRail });
    const archivable = many.map((r) => ({ ...r, archived: false }));
    dispatch(h.window, { type: "repos", entries: archivable, selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });
    answer(h.window, "/work/beta");
    for (const name of ["delta", "epsilon", "gamma"]) answer(h.window, `/work/${name}`);
    dispatch(h.window, { type: "repoSessions", cwd: "/work/zeta", entries: [row("z1", "/work/zeta", "old chat", old)], dots: {}, total: 1 });
    const projects = [...h.doc.querySelectorAll(".rail-list.rail-projects .rail-repo-label")].map((e) => e.textContent);
    expect(projects).not.toContain("zeta");
  });

  it("remembers what you opened and folded on this device", () => {
    const first = bootMany();
    answer(first.window, "/work/beta");
    click(first.window, head(first.doc, "gamma").querySelector(".rail-repo-head") as HTMLElement);
    click(first.window, head(first.doc, "beta").querySelector(".rail-repo-head") as HTMLElement);
    const saved = first.window.localStorage.getItem("grok.remote.railShape:default")!;
    expect(JSON.parse(saved).collapsed).toMatchObject({ "/work/gamma": false, "/work/beta": true });

    const again = bootMany(saved);
    // The probe goes to the first open project, then the rest fan out.
    answer(again.window, asked(again.posted)[0]);
    expect(head(again.doc, "gamma").getAttribute("data-expanded")).toBe("1");
    expect(head(again.doc, "beta").getAttribute("data-expanded")).toBe("0");
    expect(asked(again.posted)).toContain("/work/gamma");
  });

  it("keeps a project you opened out of Project Archive's age rule", () => {
    const old = Date.now() - 60 * 24 * 60 * 60 * 1000;
    const { doc, window } = bootMany();
    answer(window, "/work/beta");
    click(window, head(doc, "zeta").querySelector(".rail-repo-head") as HTMLElement);
    dispatch(window, { type: "repoSessions", cwd: "/work/zeta", entries: [row("z1", "/work/zeta", "old chat", old)], dots: {}, total: 1 });
    const projects = [...doc.querySelectorAll(".rail-list.rail-projects .rail-repo-label")].map((e) => e.textContent);
    expect(projects).toContain("zeta");
  });
});

describe("desktop Projects rail", () => {
  function desktop() {
    const open = vi.fn();
    const openBeside = vi.fn();
    const h = bootWebview({ vscode: true, beforeScripts(window) {
      withRail(window);
      Object.assign(window, { grokDesktopShell: true, grokDesktopConversations: { open, openBeside } });
      window.document.body.dataset.localChatFocus = "true";
    } });
    dispatch(h.window, { type: "repos", entries: repos.slice(0, 1), selectedCwd: "/work/alpha", activeCwd: "/work/alpha" });
    dispatch(h.window, { ...sessionsFrame([row("main", "/work/alpha", "Main chat"), row("pane", "/work/alpha", "Pane chat")]), activeId: "main" });
    const session = (id: string) => h.doc.querySelector<HTMLElement>(`.rail-session[data-session-id="${id}"]`)!;
    return { ...h, open, openBeside, session };
  }

  it("opens beside on Ctrl or Cmd click and middle-click, and routes Enter as a plain click", () => {
    const { window, session, open, openBeside } = desktop();
    for (const event of [
      new window.MouseEvent("click", { ctrlKey: true, bubbles: true, cancelable: true }),
      new window.MouseEvent("click", { metaKey: true, bubbles: true, cancelable: true }),
      new window.MouseEvent("auxclick", { button: 1, bubbles: true, cancelable: true }),
    ]) session("pane").dispatchEvent(event);
    expect(openBeside.mock.calls).toEqual(Array(3).fill(["pane", "/work/alpha"]));
    expect(open).not.toHaveBeenCalled();
    session("pane").dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    expect(open).toHaveBeenCalledWith("pane", "/work/alpha");
  });

  it("paints the host's target and leaves rail input out of main-chat focus tracking", () => {
    const { window, doc, session, posted } = desktop();
    dispatch(window, { type: "trackLocalChatFocus" });
    dispatch(window, { type: "projectsRailChatTarget", editor: true, sessionId: "pane", hasPanes: true,
      openSessionIds: ["main", "pane"] });
    expect(session("pane").classList.contains("active")).toBe(true);
    expect(session("main").classList.contains("open")).toBe(true);
    expect(!!menuItem(openMenu(window, session("pane")), "Find in conversation")).toBe(false);
    expect(!!menuItem(openMenu(window, session("main")), "Find in conversation")).toBe(true);
    session("pane").dispatchEvent(new window.Event("pointerdown", { bubbles: true }));
    session("pane").dispatchEvent(new window.KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
    expect(posted.some(frame => frame.type === "localChatFocus")).toBe(false);
    doc.getElementById("input")!.dispatchEvent(new window.KeyboardEvent("keydown", { key: "a", bubbles: true }));
    expect(posted.some(frame => frame.type === "localChatFocus")).toBe(true);
    dispatch(window, { type: "projectsRailChatTarget", editor: false, sessionId: "main", hasPanes: true,
      openSessionIds: ["main", "pane"] });
    expect(session("main").classList.contains("active")).toBe(true);
    expect(session("pane").classList.contains("open")).toBe(true);
  });

  it("marks managed worktree rows with the branch glyph and desktop tooltip without VS Code window text", () => {
    const { window, session } = desktop();
    const worktreeInfo = {
      branch: "afk/fix-login",
      path: "/Users/me/.afk-pilot/worktrees/abc/alpha",
      project: "alpha",
      projectPath: "/work/alpha",
      managed: true,
    };
    dispatch(window, {
      ...sessionsFrame([
        { ...row("wt1", worktreeInfo.path, "Worktree chat", 10), worktreeInfo },
        row("main", "/work/alpha", "Main chat", 9),
      ]),
      dots: { wt1: "needs-you" },
      activeId: "main",
    });
    const wtRow = session("wt1");
    expect(wtRow.querySelector('[data-session-dot="wt1"]')?.getAttribute("data-dot")).toBe("needs-you");
    expect(wtRow.querySelector(".rail-session-branch svg")).not.toBeNull();
    expect(wtRow.title).toBe([
      "Worktree",
      "afk/fix-login",
      worktreeInfo.path,
      "A separate copy of alpha on its own branch. Your checkout at /work/alpha is untouched.",
    ].join("\n"));
    expect(wtRow.title).not.toContain("VS Code");
    expect(session("main").querySelector(".rail-session-branch")).toBeNull();
  });
});
