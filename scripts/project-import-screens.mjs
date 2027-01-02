// Run after npm run compile. Uses the desktop frame with a disposable profile.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import electronExe from "electron";
import { _electron as electron } from "playwright";
import { buildQaFixture } from "./qa-fixture.mjs";
import { hostMsg } from "./desk-stick-to-bottom.mjs";
import { checkOptionCentres } from "./setup-option-centres.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const verification = join(root, ".verification", "project-import");
const out = join(verification, "screens");
mkdirSync(out, { recursive: true });
const fixture = mkdtempSync(join(verification, "desktop-fixture-"));
const userData = join(fixture, "profile");
const temp = join(fixture, "tmp");
mkdirSync(userData);
mkdirSync(temp);
const qa = buildQaFixture(join(fixture, "workspace"));
const config = join(fixture, "overrides.json");
const cli = join(root, "test", "fixtures", process.platform === "win32" ? "fake-grok-acp.cmd" : "fake-grok-acp.sh");
writeFileSync(config, JSON.stringify({ "grok.cliPath": cli, "grok.telemetry.enabled": false }));
writeFileSync(join(userData, "globalState.json"), JSON.stringify({
  "grok.providerConnections.v2": { grok: true },
}));

const env = {
  ...process.env,
  NODE_ENV: "test",
  GROK_DESKTOP_TEST_ALLOW_MULTIPLE: "1",
  GROK_HOME: qa.grokHome,
  GROK_SKILL_PACKS_TEST_HOME: join(fixture, "skills-home"),
  CLAUDE_CONFIG_DIR: join(fixture, "claude"),
  CODEX_HOME: join(fixture, "codex"),
  GEMINI_HOME: join(fixture, "gemini"),
  GIT_CEILING_DIRECTORIES: fixture,
  TEMP: temp,
  TMP: temp,
  TMPDIR: temp,
};
delete env.ELECTRON_RUN_AS_NODE;

const app = await electron.launch({
  executablePath: electronExe,
  args: [
    "--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4",
    join(root, "out", "desktop", "main.js"),
    `--workspace=${qa.project}`,
    `--user-data-dir=${userData}`,
    `--config-json=${config}`,
  ],
  env,
  timeout: 60_000,
});

try {
  const page = await app.firstWindow({ timeout: 60_000 });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  const projectsTab = page.locator('[role="tab"][data-view="projects"]');
  await projectsTab.waitFor();
  if (await projectsTab.getAttribute("aria-selected") !== "true") await projectsTab.click();
  await page.locator(".rail-repo-label", { hasText: qa.projectName }).first().waitFor({ timeout: 30_000 });
  await page.locator("#welcome-version", { hasText: /Connected/ }).waitFor({ state: "attached" });
  // Let the real scan settle before the rendered fixture takes its place.
  await page.evaluate(() => new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      window.removeEventListener("message", onOffer);
      reject(new Error("Timed out waiting for the empty fixture scan"));
    }, 15_000);
    function onOffer({ data }) {
      if (data?.type !== "projectImportOffer") return;
      window.removeEventListener("message", onOffer);
      clearTimeout(timer);
      if (data.offer !== null || data.recent !== null) reject(new Error("The isolated stores should contain no import candidates"));
      else resolve();
    }
    window.addEventListener("message", onOffer);
    window.acquireVsCodeApi().postMessage({ type: "ready", projectImport: true });
  }));
  const frame = (msg) => hostMsg(page, msg);
  assert.equal(await page.evaluate(() => matchMedia("(hover: hover) and (pointer: fine)").matches), true);
  const rail = page.locator("#projects-rail");
  const drawerOpen = page.locator("#desk-rail-open-btn");
  const drawerClose = page.locator("#desk-rail-toggle");
  const showProjects = async () => {
    if (!(await rail.isVisible())) await drawerOpen.click();
    if (await projectsTab.getAttribute("aria-selected") !== "true") await projectsTab.click();
  };

  const rows = [
    ["Atlas Notebook", 25, 5, 1, { claude: 25 }],
    ["Maple Studio", 3, 3, 2, { claude: 2, codex: 1 }],
    ["Paper Bridge", 3, 2, 4, { claude: 1, grok: 1, codex: 1 }],
    ["Lantern Garden", 2, 2, 8, { codex: 2 }],
    ["Cedar Workshop", 4, 1, 21 * 60, { claude: 4 }],
    ["Print Lab", 3, 1, 23 * 60, { claude: 3 }],
    ["Calendar Tools", 1, 1, 28 * 60, { agy: 1 }],
    ["Trail Notes", 1, 1, 31 * 60, { claude: 1 }],
    ["Field Guide", 1, 1, 4 * 24 * 60, { grok: 1 }],
  ].map(([name, chats, days, minutes, byProvider], i) => ({
    id: `fixture-project-${i}`, name, path: `C:\\Workspaces\\${name}`, chats, days, byProvider,
    last: Date.now() - minutes * 60_000,
  }));
  const laterRows = [rows[5], rows[7]].map((row, i) => ({
    ...row, chats: 2 - i, byProvider: { claude: 2 - i }, last: Date.now() - (20 + i * 40) * 60_000,
  }));
  const postOffer = (offer, recent = null) => frame({ type: "projectImportOffer", offer, recent });
  const card = page.locator("#project-import");
  const row = page.locator("#project-import-row");
  const recentTab = page.locator('[role="tab"][data-view="recent"]');
  const addProject = rail.locator("#rail-scroll .rail-add-project-wide");
  const newSession = rail.locator(".rail-new-session");
  const add = card.locator(".project-import-add");
  const checkboxCount = () => card.locator('input:checked').count();
  const visibleChoices = () => card.locator(".question-option:visible").count();
  const capture = async (scene, hover) => {
    if (hover) await hover.hover();
    else await page.mouse.move(0, 0);
    await page.screenshot({ path: join(out, `${scene}.png`), animations: "disabled" });
    console.log(`Captured ${scene}.png`);
  };
  const checkRailLayout = async (theme) => {
    const shape = (button) => button.evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        height: el.getBoundingClientRect().height, radius: style.borderRadius, size: style.fontSize,
        weight: style.fontWeight, padding: style.paddingInlineStart, fill: style.backgroundColor,
      };
    });
    await page.mouse.move(0, 0);
    for (const button of [addProject, newSession]) {
      assert.deepEqual(await shape(button), {
        height: 28, radius: "8px", size: "12px", weight: "400", padding: "12px",
        fill: theme === "dark" ? "rgb(61, 61, 61)" : "rgb(237, 237, 237)",
      });
      await button.hover();
      assert.equal((await shape(button)).fill, theme === "dark" ? "rgb(73, 73, 73)" : "rgb(224, 224, 224)");
    }
    const edges = (el) => el.evaluate((el) => {
      const { left, right } = el.getBoundingClientRect();
      return [left, right];
    });
    assert.deepEqual(await edges(row), await edges(addProject));
    assert.ok(await rail.locator(".rail-foot").evaluate((foot) => foot.getBoundingClientRect().bottom <= innerHeight + 1),
      "The fixed import row leaves the entire footer inside the viewport");
    await page.mouse.move(0, 0);
    const idleFill = await row.evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.equal(idleFill, "rgba(0, 0, 0, 0)");
    await row.hover();
    const { hover, ...layout } = await row.evaluate((el) => {
      const slot = el.parentElement;
      const style = getComputedStyle(el);
      return {
        radius: style.borderRadius, hover: style.backgroundColor,
        slotBorder: getComputedStyle(slot).borderTopWidth,
        footBorder: getComputedStyle(slot.nextElementSibling).borderTopWidth,
        previous: slot.previousElementSibling.id,
      };
    });
    assert.notEqual(hover, idleFill);
    assert.deepEqual(layout, { radius: "6px", slotBorder: "1px", footBorder: "0px", previous: "rail-scroll" });
  };
  const checkCardLayout = async (overlay) => {
    const geometry = await card.evaluate((card) => {
      const rect = card.getBoundingClientRect();
      const column = document.getElementById("messages").getBoundingClientRect();
      const primary = card.querySelector(".project-import-add");
      const button = primary.getBoundingClientRect();
      const footer = primary.closest(".chat-setup-footer").getBoundingClientRect();
      return {
        fits: rect.left >= column.left && rect.right <= column.right + 1
          && card.scrollWidth <= card.clientWidth + 1,
        titleVisible: card.querySelector("h2").getBoundingClientRect().top >= column.top,
        contentVisible: footer.top >= primary.closest(".chat-setup-footer").previousElementSibling.getBoundingClientRect().bottom,
        primaryVisible: button.bottom <= (card.closest("dialog") ? innerHeight : column.bottom),
        radius: getComputedStyle(primary).borderRadius,
        pathsMono: getComputedStyle(card.querySelector("code")).fontFamily.includes("monospace"),
        plain: [...card.querySelectorAll(".question-option:not([hidden])")].every(row =>
          getComputedStyle(row).borderWidth === "0px" && (row.matches(":hover") ||
            getComputedStyle(row).backgroundColor === "rgba(0, 0, 0, 0)")),
      };
    });
    assert.ok(geometry.fits, "The review fits inside the main column");
    await checkOptionCentres(card);
    assert.ok(geometry.titleVisible, "The review title fits in the visible area");
    assert.ok(geometry.contentVisible, "The review footer leaves the last line visible");
    assert.ok(geometry.primaryVisible, "The primary action fits in the visible area");
    assert.equal(geometry.radius, "8px");
    assert.ok(geometry.pathsMono);
    assert.ok(geometry.plain, "Import choices are plain checkbox rows");
    assert.equal(await page.locator(".project-import-dialog[open]").count(), overlay ? 1 : 0);
  };

  for (const width of [1440, 720]) {
    await page.setViewportSize({ width, height: 900 });
    if (width === 720) {
      // The desktop renderer opens the drawer layout only while a split chat exists.
      await page.evaluate(() => window.__grokConversationLayout(1));
      await page.locator("body.desk-split-compact").waitFor();
    }
    for (const theme of ["light", "dark"]) {
      await showProjects();
      await page.evaluate((theme) => {
        if (document.documentElement.dataset.theme !== theme) window.__toggleDesktopTheme();
      }, theme);
      const scene = `${width}x900-${theme}`;
      await frame({ type: "clearMessages" });
      await frame({ type: "initialized", info: { provider: "grok" } });
      await frame({
        type: "session", sessionId: "fixture-empty", provider: "grok",
        currentModelId: "grok-build", models: [{ modelId: "grok-build", name: "Grok Build" }],
      });
      await frame({ type: "setBusy", value: false });
      await frame({ type: "chatSetupComplete" });
      await page.locator("#welcome").waitFor({ state: "visible" });
      const firstOffer = { id: `first-${scene}`, mode: "first", projects: rows };
      await postOffer({ ...firstOffer, reviewing: false });
      await postOffer({ ...firstOffer, reviewing: true });
      await card.waitFor();
      assert.equal(await checkboxCount(), 5);
      assert.equal(await visibleChoices(), 5);
      assert.equal(await add.innerText(), "Add 5 projects");
      assert.match(await row.innerText(), /Recent projects to add\s+9/);
      if (width === 720) await drawerClose.click();
      await checkCardLayout(false);
      await capture(`first-${scene}`);
      const more = card.locator(".project-import-more");
      assert.equal(await more.innerText(), "Show 4 more from this week");
      await more.click();
      assert.equal(await visibleChoices(), 9);
      assert.equal(await checkboxCount(), 5);
      await checkCardLayout(false);
      await capture(`first-expanded-${scene}`);
      await card.getByRole("button", { name: "Not now" }).click();

      await frame({ type: "userMessage", text: "Which garden plants can share a planter?" });
      await frame({ type: "agentStart" });
      await frame({ type: "messageChunk", text: "Basil and parsley both prefer moist soil and can share a sunny planter." });
      await frame({ type: "agentEnd" });
      await frame({ type: "sessionName", sessionId: "fixture-empty", name: "Check the planting calendar", cwd: qa.project });
      const input = page.locator("#input");
      await input.fill("What about thyme?");
      await showProjects();
      const laterOffer = { id: `later-${scene}`, mode: "later", projects: laterRows };
      await postOffer({ ...laterOffer, reviewing: false });
      assert.equal((await row.innerText()).trim(), "New work in 2 projects");
      await checkRailLayout(theme);
      await capture(`later-row-${scene}`, row);

      const now = new Date();
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime();
      const chat = (id, displayName, updatedAt) => ({
        id, cwd: qa.project, provider: "grok", displayName, updatedAt, numMessages: 2,
      });
      const pinned = { ...chat("pin", "Plan the garden beds", yesterday), pinnedAt: now.getTime(), recentEligible: true };
      await frame({ type: "pinnedSessions", entries: [pinned], dots: {} });
      await frame({ type: "recentSessions", dots: {}, entries: [
        pinned, chat("fixture-empty", "Check the planting calendar", now.getTime()),
        chat("today", "Map the sunny spots", midnight),
        chat("yesterday", "List the spring seeds", yesterday),
        ...Array.from({ length: 20 }, (_, i) => chat(`older-${i}`, `Garden notes ${i + 1}`, yesterday - (i + 1) * 60_000)),
      ] });
      await recentTab.click();
      const scroll = rail.locator("#rail-scroll");
      assert.deepEqual(await scroll.locator(".rail-head-title").allTextContents(), ["Pinned", "Recent sessions"]);
      assert.deepEqual(await scroll.locator(".rail-recent [data-session-id]").evaluateAll(rows => rows.map(row => row.dataset.sessionId)),
        ["fixture-empty", "today", "yesterday", ...Array.from({ length: 20 }, (_, i) => `older-${i}`)]);
      assert.equal(await scroll.locator(".rail-pinned").evaluate((el) => getComputedStyle(el).borderBottomWidth), "0px");
      assert.equal(await scroll.locator('.rail-recent [data-session-id="fixture-empty"]').getAttribute("aria-current"), "true");
      const beforeScroll = await row.boundingBox();
      assert.ok(await scroll.evaluate((el) => { el.scrollTop = el.scrollHeight; return el.scrollTop > 0; }));
      assert.deepEqual(await row.boundingBox(), beforeScroll);
      await scroll.evaluate((el) => { el.scrollTop = 0; });
      await capture(`later-row-recent-${scene}`, row);
      const chatScroll = await page.locator("#messages").evaluate((messages) => messages.scrollTop);
      await row.focus();
      await page.keyboard.press("Enter");
      await postOffer({ ...laterOffer, reviewing: true });
      await card.waitFor();
      assert.equal(await checkboxCount(), 2);
      await checkCardLayout(true);
      await capture(`later-${scene}`);
      await page.keyboard.press("Escape");
      await card.waitFor({ state: "detached" });
      assert.equal(await row.evaluate((el) => el === document.activeElement), true);
      assert.equal((await row.innerText()).trim(), "New work in 2 projects");
      assert.equal(await input.inputValue(), "What about thyme?");
      assert.equal(await page.locator("#messages").evaluate((messages) => messages.scrollTop), chatScroll);
      assert.equal(await page.getByText("Which garden plants can share a planter?").isVisible(), true);
      await input.fill("");

      await showProjects();
      const recent = { id: `recent-${scene}`, count: rows.length };
      await postOffer(null, recent);
      assert.equal(await row.count(), 0);
      await addProject.click();
      const menu = page.getByRole("menu", { name: "Add project" });
      await menu.waitFor();
      assert.deepEqual(await menu.getByRole("menuitem").evaluateAll((buttons) => buttons.map((button) => [
        (button.querySelector(".rail-menu-label") || button).textContent.trim(),
        button.querySelector(".rail-menu-desc")?.textContent ?? null,
      ])), [
        ["Clone from GitHub", "Pick a repository, or type a URL."],
        ["New project", "Name it. We make the folder."],
        ["Import a folder", "Choose one you already have."],
        ["From recent work · 9", null],
      ]);
      const menuLayout = await menu.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return {
          withinWindow: box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight,
          radius: getComputedStyle(el).borderRadius,
          clipped: [...el.querySelectorAll("button")].some((button) => button.scrollWidth > button.clientWidth),
        };
      });
      assert.deepEqual(menuLayout, { withinWindow: true, radius: "8px", clipped: false });
      await page.keyboard.press("ArrowUp");
      const fromRecent = menu.getByRole("menuitem", { name: "From recent work · 9" });
      assert.equal(await fromRecent.evaluate((el) => el.getBoundingClientRect().height), 32);
      assert.equal(await fromRecent.evaluate((el) => el === document.activeElement), true);
      await capture(`add-project-menu-${scene}`);
      await page.keyboard.press("Enter");
      await postOffer(null, { ...recent, projects: rows });
      await card.getByRole("heading", { name: "Add from recent work" }).waitFor();
      assert.equal(await visibleChoices(), 9);
      assert.equal(await checkboxCount(), 0);
      assert.equal(await add.isDisabled(), true);
      assert.equal(await card.getByRole("button", { name: "Not now" }).count(), 0);
      await checkCardLayout(true);
      await capture(`add-project-recent-${scene}`);
      await card.getByRole("button", { name: "Close" }).click();
      assert.equal(await card.count(), 0);
      assert.equal(await addProject.evaluate((el) => el === document.activeElement), true);
    }
  }
  await page.evaluate(() => window.__grokConversationLayout(0));
  await frame({ type: "clearMessages" });
  await frame({ type: "onboarding", state: "no-project" });
  const addFolder = page.getByRole("button", { name: "Add project folder", exact: true });
  await addFolder.waitFor();
  assert.equal(await addFolder.evaluate((el) => getComputedStyle(el).borderRadius), "8px");
  assert.deepEqual(errors, []);
} finally {
  await app.close();
}
