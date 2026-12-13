import * as path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProjectImportOffers } from "../src/project-import-offer";
import type { ProjectImportDecisions, ProjectImportScan } from "../src/project-import";
import type { HostMsg, ProjectImportAction } from "../src/protocol";
import { bootWebview, click, dispatch, type Harness, type Posted } from "./webview-harness";

type Offer = NonNullable<Extract<HostMsg, { type: "projectImportOffer" }>["offer"]>;
const projects = Array.from({ length: 9 }, (_, i) => ({
  id: `opaque-${i}`, name: `Example ${i + 1}`, path: `C:\\Workspaces\\Example ${i + 1}`,
  chats: i === 0 ? 3 : 1, days: i === 0 ? 2 : 1, last: Date.now() - 20 * 60_000,
  byProvider: i === 0 ? { claude: 1, grok: 1, codex: 1 } : { claude: 1 },
}));
const first: Offer = { id: "first-offer", mode: "first", reviewing: false, projects };
const later: Offer = { id: "later-offer", mode: "later", reviewing: false, projects: projects.slice(0, 2) };
const cwd = "/work/current";
const catalog = { type: "repos", entries: [{ cwd, label: "Current", available: true }], selectedCwd: cwd, activeCwd: cwd };
const send = (h: Harness, msg: Posted) => dispatch(h.window, msg);
const offer = (h: Harness, current: Offer | null) => send(h, { type: "projectImportOffer", offer: current });
const review = (h: Harness, current: Offer) => offer(h, { ...current, reviewing: true });
const card = (h: Harness) => h.doc.getElementById("project-import");
const row = (h: Harness) => h.doc.querySelector<HTMLButtonElement>("#project-import-row");
const inputs = (h: Harness) => [...card(h)!.querySelectorAll<HTMLInputElement>("input")];
const button = (h: Harness, name: string) => card(h)!.querySelector<HTMLButtonElement>(`.project-import-${name}`)!;
const actions = (h: Harness) => h.posted.filter((m) =>
  ["openProjectImport", "addImportedProjects", "dismissProjectImport", "cancelProjectImport"].includes(m.type));

const windows: Harness[] = [];
afterEach(async () => {
  for (const h of windows.splice(0)) await h.window.happyDOM.abort();
});

function boot(surface: "desktop" | "panel" | "editor" | "linked" = "desktop", postMessage?: (message: Posted) => void) {
  const h = bootWebview({
    vscode: surface === "editor", remote: surface === "linked", postMessage,
    beforeScripts(window) {
      if (surface === "editor") return;
      if (surface === "desktop" || surface === "panel") Object.assign(window, { grokDesktopShell: true });
      const contents = surface === "panel" ? "" : '<div id="rail-scroll"></div><div class="rail-foot"></div>';
      window.document.body.insertAdjacentHTML("afterbegin", `<aside id="projects-rail" hidden>${contents}</aside>`);
    },
  });
  windows.push(h);
  send(h, catalog);
  return h;
}

describe("recent project import", () => {
  it("requests one first-run review and gives first-chat setup priority", () => {
    const h = boot();
    send(h, { type: "initialState", appPurpose: "coding", chatSetup: { required: true } });
    send(h, { type: "providerState", providers: [{ id: "grok", connected: true }] });
    send(h, { type: "initialized", info: { provider: "grok" } });
    offer(h, first);
    expect(actions(h)).toEqual([]);
    send(h, { type: "session", sessionId: "empty", provider: "grok", models: [] });
    send(h, { type: "setBusy", value: false });
    expect(h.doc.getElementById("chat-setup")).not.toBeNull();
    expect(card(h)).toBeNull();
    expect(actions(h)).toEqual([]);
    send(h, { type: "chatSetupComplete" });
    expect(actions(h)).toEqual([{ type: "openProjectImport", offerId: first.id }]);
    expect(card(h)).toBeNull();

    review(h, first);
    const initialCard = card(h)!;
    expect(initialCard.parentElement?.id).toBe("welcome");
    expect(initialCard.querySelector("h2")?.textContent).toBe("Add the projects you're working on");
    expect(h.doc.getElementById("chat-setup")).toBeNull();
    review(h, first);
    send(h, { type: "setBusy", value: false });
    expect(card(h)).toBe(initialCard);
    expect(actions(h)).toHaveLength(1);
  });

  it("expands the first list, tracks changes and submits only the chosen offer IDs", () => {
    const h = boot();
    offer(h, first);
    expect(row(h)?.textContent).toMatch(/Recent projects to add\s+9/);
    review(h, first);
    const boxes = inputs(h);
    expect(boxes.filter((box) => box.closest("[hidden]") === null)).toHaveLength(5);
    expect(boxes.filter((box) => box.checked)).toHaveLength(5);
    const add = button(h, "add");
    expect(add.textContent).toBe("Add 5 projects");
    expect(button(h, "more").textContent).toBe("Show 4 more from this week");
    button(h, "more").click();
    expect(boxes.every((box) => !box.closest("[hidden]"))).toBe(true);
    expect(h.doc.activeElement).toBe(boxes[5]);
    expect(card(h)!.querySelector(".project-import-path")?.textContent).toBe(projects[0].path);
    expect(card(h)!.querySelector("#project-import-option-0-meta")?.textContent)
      .toBe("3 chats in Claude Code, Grok and Codex · worked on 2 of the last 7 days · 20m ago");
    expect(card(h)!.querySelector("#project-import-option-1-meta")?.textContent).toBe("1 chat in Claude Code · 20m ago");

    for (const box of boxes.slice(0, 5)) box.click();
    expect(add.disabled).toBe(true);
    expect(add.textContent).toBe("Add 0 projects");
    boxes[6].click();
    expect(add.disabled).toBe(false);
    expect(add.textContent).toBe("Add 1 project");
    boxes[8].click();
    expect(add.textContent).toBe("Add 2 projects");
    add.click();
    expect(actions(h).at(-1)).toEqual({
      type: "addImportedProjects", offerId: first.id, projectIds: [projects[6].id, projects[8].id],
    });
    expect(card(h)).toBeNull();
    expect(row(h)).toBeNull();
  });

  it("keeps the first card's choices, expansion and focus through a timed scan", async () => {
    vi.useFakeTimers();
    const now = Date.now();
    const activity: ProjectImportScan["activity"] = projects.map(({ name }, i) => {
      const cwd = path.resolve("fixture-projects", name);
      return { cwd, project: cwd, last: now - 60_000 - i, provider: "claude" };
    });
    const scan = vi.fn(async () => ({ activity, excluded: {} }));
    const addFolder = vi.fn(async (_cwd: string) => {});
    let decisions: ProjectImportDecisions | undefined;
    let pending = Promise.resolve();
    const h = boot("desktop", (msg) => {
      if (msg.type === "openProjectImport" || msg.type === "addImportedProjects") {
        pending = controller.handle(structuredClone(msg) as ProjectImportAction);
      }
    });
    let current: Offer | null = null;
    const controller = new ProjectImportOffers({
      now: Date.now, scan, addFolder,
      openFolders: () => [cwd],
      listableProviders: () => ["claude"],
      readDecisions: () => decisions,
      writeDecisions: async (value) => { decisions = value; },
      verifyRoot: async () => true,
      post: (msg) => {
        current = structuredClone(msg.offer);
        offer(h, current);
      },
      reportError: vi.fn(),
    });
    try {
      controller.viewReady(true);
      await vi.advanceTimersByTimeAsync(1_000);
      const shown = current!;
      expect(card(h)?.parentElement?.id).toBe("welcome");
      button(h, "more").click();
      inputs(h)[0].click();
      inputs(h)[0].focus();
      expect(inputs(h)[0].checked).toBe(false);

      activity.push({ ...activity[0], last: Date.now() });
      await vi.advanceTimersByTimeAsync(180_000);
      expect(scan).toHaveBeenCalledTimes(2);
      expect(inputs(h)[0].checked).toBe(false);
      expect(inputs(h).every((box) => !box.closest("[hidden]"))).toBe(true);
      expect(h.doc.activeElement).toBe(inputs(h)[0]);
      button(h, "add").click();
      expect(actions(h).at(-1)).toEqual({
        type: "addImportedProjects", offerId: shown.id,
        projectIds: shown.projects.slice(1, 5).map(({ id }) => id),
      });
      await pending;
      expect(addFolder.mock.calls.map(([folder]) => folder)).toEqual(shown.projects.slice(1, 5).map(({ path }) => path));
    } finally {
      controller.dispose();
      vi.useRealTimers();
    }
  });

  it("uses Not now to skip the projects on the first card", () => {
    const h = boot();
    offer(h, first);
    review(h, first);
    button(h, "dismiss").click();
    expect(actions(h)).toEqual([
      { type: "openProjectImport", offerId: first.id },
      { type: "dismissProjectImport", offerId: first.id },
    ]);
    offer(h, null);
    expect(card(h)).toBeNull();
    expect(row(h)).toBeNull();
  });

  it.each(["visible", "requested"])("releases a %s welcome review when a chat starts", async (phase) => {
    const h = boot();
    send(h, { type: "initialState", appPurpose: "coding" });
    send(h, { type: "providerState", providers: [{ id: "grok", connected: true }] });
    send(h, { type: "initialized", info: { provider: "grok" } });
    send(h, { type: "session", sessionId: "empty", provider: "grok", models: [] });
    send(h, { type: "setBusy", value: false });
    offer(h, first);
    if (phase === "visible") review(h, first);
    expect(!!card(h)).toBe(phase === "visible");
    expect(actions(h)).toEqual([{ type: "openProjectImport", offerId: first.id }]);

    const input = h.doc.getElementById("input") as HTMLTextAreaElement;
    input.value = "Start a chat";
    click(h.window, h.doc.getElementById("send-btn")!);
    expect(h.posted).toContainEqual(expect.objectContaining({ type: "send", text: "Start a chat" }));
    send(h, { type: "userMessage", text: "Start a chat" });
    expect(h.doc.getElementById("welcome")?.hidden).toBe(true);
    expect(actions(h)).toEqual([
      { type: "openProjectImport", offerId: first.id },
      { type: "cancelProjectImport", offerId: first.id },
    ]);
    if (phase === "requested") {
      review(h, first);
      expect(card(h)).toBeNull();
      expect(actions(h)).toHaveLength(2);
    }

    const refreshed = { ...first, id: "refreshed", projects: first.projects.slice(0, 3) };
    offer(h, refreshed);
    expect(card(h)).toBeNull();
    expect(row(h)?.textContent).toMatch(/Recent projects to add\s+3/);

    send(h, { type: "clearMessages" });
    send(h, { type: "session", sessionId: "next", provider: "grok", models: [] });
    send(h, { type: "setBusy", value: false });
    await vi.waitFor(() => expect(actions(h).at(-1)).toEqual({
      type: "openProjectImport", offerId: refreshed.id,
    }));
    review(h, refreshed);
    expect(card(h)?.parentElement?.id).toBe("welcome");
  });

  it.each(["X", "Esc"])("%s closes the rail dialog and keeps its row, count and focus", (control) => {
    const h = boot();
    offer(h, later);
    const trigger = row(h)!;
    trigger.click();
    review(h, later);
    if (control === "X") button(h, "close").click();
    else card(h)!.closest("dialog")!.dispatchEvent(new h.window.Event("cancel", { cancelable: true }));
    expect(card(h)).toBeNull();
    expect(row(h)).toBe(trigger);
    expect(trigger.textContent?.trim()).toBe("New work in 2 projects");
    expect(h.doc.activeElement).toBe(trigger);
    expect(actions(h).at(-1)).toEqual({ type: "cancelProjectImport", offerId: later.id });
  });

  it.each(["X", "Escape"])("%s closes the welcome card once and leaves the first offer reachable", (control) => {
    const h = boot();
    offer(h, first);
    review(h, first);
    if (control === "X") button(h, "close").click();
    else {
      const escape = () => new h.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
      const input = h.doc.getElementById("input")!;
      input.focus();
      input.dispatchEvent(escape());
      expect(card(h)).not.toBeNull();
      const checkbox = inputs(h)[0];
      checkbox.focus();
      checkbox.dispatchEvent(escape());
    }
    expect(card(h)).toBeNull();
    expect(row(h)?.textContent).toMatch(/Recent projects to add\s+9/);
    expect(actions(h).at(-1)).toEqual({ type: "cancelProjectImport", offerId: first.id, firstRunCard: true });
    offer(h, { ...first, firstRunCardClosed: true });
    send(h, { type: "setBusy", value: false });
    expect(card(h)).toBeNull();
    expect(h.doc.activeElement).toBe(row(h));
    row(h)!.click();
    review(h, { ...first, firstRunCardClosed: true });
    expect(card(h)?.closest("dialog")?.open).toBe(true);
  });

  it("focuses visible Add project when the heading plus is hidden", () => {
    const h = boot();
    send(h, { type: "initialState", capabilities: { addProjectFolder: true } });
    send(h, catalog);
    const style = h.doc.createElement("style");
    style.textContent = ".rail-add-project { display: none; }";
    h.doc.head.appendChild(style);
    offer(h, later);
    row(h)!.focus();
    offer(h, null);
    const wide = h.doc.querySelector("#rail-scroll .rail-add-project-wide");
    expect(wide).not.toBeNull();
    expect(h.doc.activeElement).toBe(wide);
  });

  const projectCaps = { addProjectFolder: true, createProject: true, cloneProject: true };
  const recent = { id: "recent-work", count: 2 };
  const menuItems = (h: Harness) => [...h.doc.querySelectorAll<HTMLButtonElement>(".rail-menu-item")];
  const addProjectChoices = [
    ["Clone from GitHub", "Pick a repository, or type a URL."],
    ["New project", "Name it. We make the folder."],
    ["Import a folder", "Choose one you already have."],
  ];
  const menuContent = (h: Harness) => menuItems(h).map((item) => [
    item.querySelector(".rail-menu-label")?.textContent ?? item.textContent?.trim(),
    item.querySelector(".rail-menu-desc")?.textContent ?? null,
  ]);
  const addProjectControls = ["#rail-scroll .rail-add-project-wide", ".rail-add-project"];

  it.each(addProjectControls)(
    "appends recent work to %s and submits only the ticked project",
    (selector) => {
      const h = boot();
      send(h, { type: "initialState", hostKind: "desktop", capabilities: projectCaps });
      send(h, catalog);
      send(h, { type: "projectImportOffer", offer: null, recent });
      expect(row(h)).toBeNull();
      h.doc.querySelector<HTMLButtonElement>(selector)!.click();
      expect(menuContent(h)).toEqual([...addProjectChoices, ["From recent work · 2", null]]);
      menuItems(h)[2].click();
      expect(h.posted).toContainEqual({ type: "addProjectFolder" });
      h.doc.querySelector<HTMLButtonElement>(selector)!.click();
      menuItems(h)[3].click();
      expect(actions(h).at(-1)).toEqual({ type: "openProjectImport", offerId: recent.id });
      send(h, { type: "projectImportOffer", offer: null, recent: { ...recent, projects: later.projects } });
      expect(card(h)?.closest("dialog")?.open).toBe(true);
      expect(inputs(h).map((box) => box.checked)).toEqual([false, false]);
      expect(button(h, "add").disabled).toBe(true);
      inputs(h)[1].click();
      button(h, "add").click();
      expect(actions(h).at(-1)).toEqual({
        type: "addImportedProjects", offerId: recent.id, projectIds: [later.projects[1].id],
      });
    },
  );

  it.each(addProjectControls)("keeps all three Add project choices on %s with no recent work", (selector) => {
    const h = boot();
    send(h, { type: "initialState", hostKind: "desktop", capabilities: projectCaps });
    send(h, catalog);
    send(h, { type: "projectImportOffer", offer: null, recent: null });
    h.doc.querySelector<HTMLButtonElement>(selector)!.click();
    expect(menuContent(h)).toEqual(addProjectChoices);
    expect(h.posted).not.toContainEqual({ type: "addProjectFolder" });
  });

  it("opens the sole folder picker directly with no recent work", () => {
    const h = boot();
    send(h, { type: "initialState", hostKind: "desktop", capabilities: { addProjectFolder: true } });
    send(h, catalog);
    send(h, { type: "projectImportOffer", offer: null, recent: null });
    h.doc.querySelector<HTMLButtonElement>("#rail-scroll .rail-add-project-wide")!.click();
    expect(menuItems(h)).toHaveLength(0);
    expect(h.posted).toContainEqual({ type: "addProjectFolder" });
  });

  it("keeps the matched Add project choices on a linked client", () => {
    const h = boot("linked");
    send(h, { type: "initialState", hostKind: "desktop", capabilities: projectCaps });
    send(h, catalog);
    expect(row(h)).toBeNull();
    h.doc.querySelector<HTMLButtonElement>("#rail-scroll .rail-add-project-wide")!.click();
    expect(menuItems(h).map((item) => item.querySelector(".rail-menu-label")?.textContent))
      .toEqual(["Clone from GitHub", "New project"]);
    expect(actions(h)).toEqual([]);
  });

  it("shows both offer modes and appends recent work to Add project on a linked client", () => {
    const h = boot("linked");
    send(h, { type: "initialState", hostKind: "desktop", capabilities: projectCaps });
    send(h, catalog);
    send(h, { type: "projectImportOffer", offer: first, recent });
    expect(row(h)?.textContent).toMatch(/Recent projects to add\s+9/);
    expect(row(h)?.parentElement?.nextElementSibling).toBe(h.doc.querySelector(".rail-foot"));
    expect(card(h)).toBeNull();
    expect(actions(h)).toEqual([]);
    offer(h, later);
    expect(row(h)?.textContent?.trim()).toBe("New work in 2 projects");
    row(h)!.click();
    review(h, later);
    expect(inputs(h).map((box) => box.checked)).toEqual([true, true]);
    card(h)!.closest("dialog")!.dispatchEvent(new h.window.Event("cancel", { cancelable: true }));
    expect(actions(h).at(-1)).toEqual({ type: "cancelProjectImport", offerId: later.id });
    expect(row(h)?.textContent?.trim()).toBe("New work in 2 projects");
    row(h)!.click();
    review(h, later);
    button(h, "dismiss").click();
    expect(actions(h).at(-1)).toEqual({ type: "dismissProjectImport", offerId: later.id });
    send(h, { type: "projectImportOffer", offer: null, recent });
    h.doc.querySelector<HTMLButtonElement>("#rail-scroll .rail-add-project-wide")!.click();
    expect(menuContent(h)).toEqual([...addProjectChoices.slice(0, 2), ["From recent work · 2", null]]);
    menuItems(h).at(-1)!.click();
    expect(actions(h).at(-1)).toEqual({ type: "openProjectImport", offerId: recent.id });
    send(h, { type: "projectImportOffer", offer: null, recent: { ...recent, projects: later.projects } });
    expect(inputs(h).map((box) => box.checked)).toEqual([false, false]);
    inputs(h)[1].click();
    button(h, "add").click();
    expect(actions(h).at(-1)).toEqual({
      type: "addImportedProjects", offerId: recent.id, projectIds: [later.projects[1].id],
    });
  });

  it("opens later work from Recent over the current conversation and draft", () => {
    const h = boot();
    send(h, { type: "userMessage", text: "An existing turn" });
    send(h, { type: "restoreComposer", text: "A draft to keep", draft: true });
    send(h, { type: "recentSessions", entries: [] });
    const transcript = h.doc.querySelector("#messages .msg.user")!;
    const draft = h.doc.getElementById("input") as HTMLTextAreaElement;
    expect(transcript.textContent).toContain("An existing turn");
    draft.setSelectionRange(2, 9);
    const start = h.posted.length;
    offer(h, later);
    expect(card(h)).toBeNull();
    expect(row(h)?.textContent?.trim().replace(/\s+/g, " ")).toBe("New work in 2 projects");
    expect(row(h)?.querySelector(".project-import-count")).toBeNull();
    h.doc.querySelector<HTMLButtonElement>('[role="tab"][data-view="recent"]')!.click();
    row(h)!.click();
    review(h, later);
    expect(card(h)?.closest("dialog")?.open).toBe(true);
    expect(card(h)?.querySelector("h2")?.textContent).toBe("2 projects you left out have new work");
    expect(inputs(h).every((box) => box.checked)).toBe(true);
    expect(card(h)?.querySelector("#project-import-option-1-meta")?.textContent).toBe("1 new chat in Claude Code · 20m ago");
    expect(transcript.closest("[hidden]")).toBeNull();
    expect(draft.value).toBe("A draft to keep");
    button(h, "close").click();
    expect(h.doc.querySelector("#messages .msg.user")).toBe(transcript);
    expect(h.doc.getElementById("input")).toBe(draft);
    expect([draft.value, draft.selectionStart, draft.selectionEnd]).toEqual(["A draft to keep", 2, 9]);
    expect(h.posted.slice(start).filter((m) => /session|repo|folder/i.test(m.type))).toEqual([]);
  });

  it.each(["desktop", "panel"] as const)("keeps one import row outside the scrolling list in both tabs on %s", (surface) => {
    const h = boot(surface);
    send(h, { type: "recentSessions", entries: [] });
    offer(h, later);
    const scroll = h.doc.getElementById("rail-scroll")!;
    const trigger = row(h)!;
    const slot = trigger.parentElement;
    expect(slot).toBe(scroll.nextElementSibling);
    expect(slot?.parentElement?.id).toBe("projects-rail");
    expect(slot?.nextElementSibling).toBe(h.doc.querySelector(".rail-foot"));
    h.doc.getElementById("rail-tab-recent")!.click();
    expect(h.doc.getElementById("rail-tab-recent")?.getAttribute("aria-selected")).toBe("true");
    expect(row(h)).toBe(trigger);
    expect(h.doc.querySelectorAll("#project-import-row")).toHaveLength(1);
    trigger.focus();
    send(h, { type: "recentSessions", entries: [] });
    expect(h.doc.activeElement).toBe(trigger);
    h.doc.getElementById("rail-tab-projects")!.click();
    expect(row(h)).toBe(trigger);
    offer(h, null);
    expect(slot?.isConnected).toBe(false);
  });

  it("returns keyboard focus to Add project when a focused offer disappears", () => {
    const h = boot();
    send(h, { type: "initialState", capabilities: { addProjectFolder: true } });
    send(h, { ...catalog, entries: [], selectedCwd: "", activeCwd: "" });
    offer(h, later);
    row(h)!.focus();
    expect(h.doc.activeElement).toBe(row(h));
    offer(h, null);
    const add = h.doc.querySelector("#rail-scroll .rail-add-project-wide");
    expect(add).not.toBeNull();
    expect(h.doc.activeElement).toBe(add);
  });

  it("uses singular later labels and withdraws a review if the host retracts the offer", () => {
    const h = boot();
    const single = { ...later, projects: later.projects.slice(1) };
    offer(h, single);
    expect(row(h)?.textContent?.trim()).toBe("New work in 1 project");
    row(h)!.click();
    review(h, single);
    expect(card(h)?.querySelector("h2")?.textContent).toBe("1 project you left out has new work");
    offer(h, null);
    expect(card(h)).toBeNull();
    expect(h.doc.querySelector(".project-import-dialog")).toBeNull();
    expect(row(h)).toBeNull();
  });

  it.each(["desktop", "editor", "linked"] as const)("shows no import controls without an offer on %s", (surface) => {
    const h = boot(surface);
    expect(card(h)).toBeNull();
    expect(row(h)).toBeNull();
    expect(actions(h)).toEqual([]);
    if (surface === "linked") {
      send(h, { type: "recentSessions", entries: [] });
      h.doc.getElementById("rail-tab-recent")!.click();
      expect(row(h)).toBeNull();
    }
  });
});
