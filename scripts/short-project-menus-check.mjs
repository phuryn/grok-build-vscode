import assert from "node:assert/strict";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright";

// Real Chromium layout of the two shipped webviews, with fake host messages.
const read = file => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const palette = read("src/desktop/electron-webview.ts").match(/:root \{[\s\S]*?\n\}/)[0];
const composer = read("src/sidebar.ts").match(/  <footer class="composer">[\s\S]*?  <\/footer>/)[0];
const body = read("test/webview-harness.ts").match(/export const BODY = `([\s\S]*?)`;/)[1]
  .replace(/  <footer class="composer">[\s\S]*?  <\/footer>/, composer);
const out = fileURLToPath(new URL("../.screens/short-project-menus/", import.meta.url));
mkdirSync(out, { recursive: true });
const chrome = process.platform === "win32" && existsSync("C:/Program Files/Google/Chrome/Application/chrome.exe")
  ? "C:/Program Files/Google/Chrome/Application/chrome.exe" : undefined;
const browser = await chromium.launch({ executablePath: chrome });
const failures = [];
const repos = ["Alpha", "Beta", "Gamma"].map(label => ({ cwd: `/work/${label}`, label, available: true }));
const catalog = { type: "repos", entries: repos, selectedCwd: repos[0].cwd, activeCwd: repos[0].cwd };
async function boot(page, html, css, scripts, desktop = false) {
  await page.setContent(`<html><head><style>${palette}${read(`media/${css}.css`)}</style></head><body class="${desktop ? "desk has-rail" : ""}">${html}</body></html>`);
  await page.evaluate(desktop => {
    window.grokDesktopShell = desktop;
    window.__posted = [];
    window.acquireVsCodeApi = () => ({ postMessage: m => window.__posted.push(m), getState: () => ({}), setState() {} });
  }, desktop);
  for (const script of scripts) await page.addScriptTag({ content: read(`media/${script}.js`) });
}
async function frames(page, messages) {
  await page.evaluate(messages => messages.forEach(data => window.dispatchEvent(new MessageEvent("message", { data }))), messages);
}
async function check(name, run) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  try { await run(page); console.log(`PASS ${name}`); }
  catch (error) { failures.push(name); console.error(`FAIL ${name}: ${error.message}`); }
  finally { await page.close(); }
}
try {
  await check("combined Project menu with 138px above the button", async page => {
    await boot(page, '<aside id="projects-rail"><button id="rail-toggle"></button><input id="rail-search"><div id="rail-scroll"></div></aside><div class="app-main">' + body + '</div>',
      "chat", ["webview-helpers", "settings", "file-panel", "chat"], true);
    await frames(page, [
      { type: "initialState", appPurpose: "coding", capabilities: { newSessionInProject: true } }, catalog,
      { type: "session", sessionId: "fresh", provider: "grok", models: [] },
      { type: "sessionName", sessionId: "fresh", cwd: repos[0].cwd, newChat: true },
      { type: "desktopWorktreeState", state: "options", sessionId: "fresh", canChoose: true, where: "project" },
      { type: "setBusy", value: false },
    ]);
    const button = page.locator("#new-project-btn");
    await button.waitFor();
    const initial = await button.boundingBox();
    await page.setViewportSize({ width: 1200, height: Math.round(800 + 138 - initial.y) });
    const anchor = await button.boundingBox();
    assert.ok(Math.abs(anchor.y - 138) <= 1, `button top ${anchor.y}`);
    await button.click();
    const menu = page.locator(".rail-menu-project-where");
    const geometry = await menu.evaluate(el => ({ top: el.getBoundingClientRect().top, bottom: el.getBoundingClientRect().bottom,
      scroll: el.scrollHeight, client: el.clientHeight, overflow: getComputedStyle(el).overflowY }));
    assert.ok(geometry.top >= 0 && geometry.bottom <= anchor.y, JSON.stringify(geometry));
    assert.equal(geometry.overflow, "auto");
    assert.ok(geometry.scroll > geometry.client, JSON.stringify(geometry));
    const where = menu.getByRole("button", { name: "New worktree", exact: true });
    await menu.evaluate(el => { el.scrollTop = 0; });
    await page.screenshot({ path: join(out, "combined-menu.png") });
    await where.click({ timeout: 1000 });
    await menu.getByRole("button", { name: /Gamma/ }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(out, "combined-menu-scrolled.png") });
    await menu.getByRole("button", { name: /Gamma/ }).click({ timeout: 1000 });
    assert.ok(await page.evaluate(() => window.__posted.some(m => m.type === "selectRepo" && m.cwd === "/work/Gamma" && m.where === "worktree")));
  });
  await check("Projects row menu in a 100px VS Code view", async page => {
    await page.setViewportSize({ width: 350, height: 100 });
    await boot(page, '<aside id="projects-rail" class="projects-rail"><div class="rail-search-wrap"><input id="rail-search" class="rail-search" type="search"></div><div id="rail-scroll" class="rail-scroll"></div></aside>',
      "projects-rail", ["webview-helpers", "repo-icons", "repo-icon-picker", "projects-rail"]);
    await frames(page, [catalog, { type: "pinnedSessions", entries: [], dots: {}, pinRequests: true }, { type: "sessions", activeId: "chat", entries: [{ id: "chat", cwd: repos[0].cwd, displayName: "Conversation", numMessages: 2, updatedAt: 1 }] }]);
    const row = page.locator('.rail-session[data-session-id="chat"]');
    await row.scrollIntoViewIfNeeded();
    await row.hover();
    await row.locator('[title="Session actions"]').click();
    const menu = page.locator('.rail-menu');
    const geometry = await menu.evaluate(el => ({ top: el.getBoundingClientRect().top, bottom: el.getBoundingClientRect().bottom,
      scroll: el.scrollHeight, client: el.clientHeight, overflow: getComputedStyle(el).overflowY }));
    assert.ok(geometry.top >= 0 && geometry.bottom <= 100, JSON.stringify(geometry));
    assert.equal(geometry.overflow, "auto");
    assert.ok(geometry.scroll > geometry.client, JSON.stringify(geometry));
    await menu.getByRole("menuitem", { name: "Pin conversation", exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(out, "projects-menu-scrolled.png") });
    await menu.getByRole("menuitem", { name: "Pin conversation", exact: true }).click({ timeout: 1000 });
    assert.ok(await page.evaluate(() => window.__posted.some(m => m.type === "toggleSessionPin" && m.id === "chat" && m.pinned)));
  });
} finally { await browser.close(); }
assert.deepEqual(failures, []);
