// After tsc -p . Run with node scripts/chat-list-screens.mjs [output directory].
// Real desktop window and touch Chromium, invented host frames. The phone
// mounts the shared rail directly, without the linked site's drawer chrome.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium, _electron as electron } from "playwright";
import { buildQaFixture } from "./qa-fixture.mjs";

const out = resolve(process.argv[2] || ".screens/chat-list");
mkdirSync(out, { recursive: true });
const read = file => readFileSync(file, "utf8");
const source = [
  'import { send } from "./mail";',
  "",
  "export async function confirmOrder(order: Order) {",
  '  const subject = "Your order is confirmed";',
  "  // Include delivery details so the customer knows when the order will arrive and where to find their tracking number. The warehouse may send separate shipments for products that are on back order.",
  "  await send({",
  "    to: order.email,",
  "    subject,",
  "    body: order.summary,",
  "  });",
  "}",
  "",
].join("\n");
const titles = [
  "Order confirmation emails", "Upgrade the payments SDK", "Plan saved carts",
  "Add CSV export to orders", "Add French to the checkout", "Invoice PDF layout",
  "Offline mode plan", "Retry failed webhooks", "Find slow queries in reports", "Push notification settings",
];
const ids = ["claude", "codex", "agy", "grok", "vibe", "agy", "muse", "deepseek", "muse", "claude"];
const providers = [...new Set(ids)].map(id => ({ id, connected: true }));
const models = [
  ["grok", "Grok Build"], ["grok", "Grok Fast"], ["codex", "GPT-5.5"], ["codex", "GPT-5.4"],
  ["claude", "Opus 5.6"], ["claude", "Sonnet 5"], ["claude", "Haiku 4.5"],
  ["agy", "Claude Opus 5.5"], ["agy", "Gemini 4 Neon"], ["muse", "Muse Spark"],
].map(([provider, name]) => ({ provider, name, modelId: name.toLowerCase().replaceAll(" ", "-") }));
const dots = { c1: "working", c3: "working", c5: "needs-you", c6: "unread", c9: "error" };
const frames = (page, ...messages) => page.evaluate(batch => {
  for (const data of batch) window.dispatchEvent(new MessageEvent("message", { data }));
}, messages);
const tick = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
let shots = 0;
async function shot(page, name) {
  await tick(page);
  await page.screenshot({ path: join(out, name + ".png") });
  ++shots;
}

async function checkContrast(page, surface) {
  const values = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const luminance = () => ctx.getImageData(0, 0, 1, 1).data.slice(0, 3).reduce((sum, channel, i) => {
      const n = channel / 255;
      return sum + [0.2126, 0.7152, 0.0722][i] * (n < 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4);
    }, 0.05);
    const paint = color => {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
    };
    return [...document.querySelectorAll("#projects-rail .session-row-state")].map(slot => {
      const layers = [];
      for (let el = slot; el; el = el.parentElement) layers.unshift(getComputedStyle(el).backgroundColor);
      layers.forEach(paint);
      const bg = luminance();
      paint(getComputedStyle(slot).color);
      const fg = luminance();
      return [slot.dataset.dot, Math.max(bg / fg, fg / bg)];
    });
  });
  const min = Math.min(...values.map(v => v[1]));
  console.log(surface, "minimum row contrast", min.toFixed(2));
  assert.ok(min >= 4.5, JSON.stringify(values));
}

async function measureIdle(app, page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  const counters = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map(m => [m.name, m.value]));
  for (const working of [0, 5, 5, 0]) {
    await frames(page, ...titles.map((_, i) => ({ type: "sessionDot", id: "c" + i, dot: i < working ? "working" : "none" })));
    await page.waitForTimeout(1000);
    const rings = page.locator("#projects-rail .session-working.visible");
    assert.equal(await rings.count(), working);
    assert.equal(await rings.evaluateAll(els => els.filter(el => el.getAnimations().some(a => a.playState === "running")).length), working);
    const before = await counters();
    const cpu = await app.evaluate(async ({ app }) => {
      const start = performance.now();
      const sample = () => app.getAppMetrics().map(m => ({ type: m.type, pid: m.pid, cpu: m.cpu.cumulativeCPUUsage }));
      const first = sample();
      await new Promise(resolve => setTimeout(resolve, 10000));
      return sample().map(m => ({ type: m.type, percent: 100000 * (m.cpu - first.find(x => x.pid === m.pid)?.cpu) / (performance.now() - start) }));
    });
    const after = await counters();
    console.log("10s idle", JSON.stringify({ working, cpu, layouts: after.LayoutCount - before.LayoutCount,
      taskMs: (after.TaskDuration - before.TaskDuration) * 1000 }));
  }
  await cdp.detach();
}

async function scene(page, phone, cwd, app) {
  page.setDefaultTimeout(6000);
  const surface = phone ? "phone" : "desktop";
  const theme = name => page.evaluate(name => {
    document.documentElement.dataset.theme = name;
    document.body.classList.toggle("vscode-light", name === "light");
  }, name);
  const both = async name => {
    if (phone) {
      for (const width of [320, 360, 390]) {
        await page.setViewportSize({ width, height: 844 });
        await tick(page);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth === document.documentElement.clientWidth),
          name + " overflows at " + width);
        const field = page.locator(".model-filter input:visible");
        if (await field.count()) {
          const box = await field.boundingBox();
          assert.ok(box.height >= 44 && box.x >= 0 && box.x + box.width <= width);
        }
      }
    }
    if (phone && name === "history") await rail.evaluate(el => { el.hidden = true; });
    for (const mode of ["light", "dark"]) {
      await theme(mode);
      await shot(page, surface + "-" + name + "-" + mode);
    }
  };
  const entries = titles.map((displayName, i) => ({
    id: "c" + i, displayName, cwd, provider: ids[i], numMessages: 2, updatedAt: Date.now() - i * 60000,
  }));
  const session = id => ({ type: "sessionName", sessionId: id, name: titles[+id.slice(1)], cwd });
  const recent = { type: "recentSessions", entries, dots };
  const list = { type: "sessions", activeId: "c0", entries, dots };
  await frames(page,
    { type: "initialState", cwd, appPurpose: "coding", capabilities: { newSessionInProject: true } },
    { type: "providerState", providers: providers.map(p => ({ id: p.id, connected: false, cliFound: p.id === "codex" })) },
    { type: "onboarding", state: "connect-agent" });
  if (phone) assert.equal(await page.getByText("Found on this computer").count(), 0);
  else await page.getByText("Found on this computer").waitFor();
  await both("connect");
  await frames(page,
    { type: "providerState", providers, providerContinuation: true },
    { type: "initialized", info: { provider: "claude", version: "1.0", cwd } },
    { type: "repos", selectedCwd: cwd, activeCwd: cwd, entries: [{ cwd, label: "storefront", available: true, icon: "store", color: "teal" }] },
    { type: "session", sessionId: "c4", provider: "claude", models, currentModelId: "opus-5.6" },
    { type: "setBusy", value: false }, session("c4"));
  await page.locator("#input").fill("Finish the translation");
  await frames(page, session("c0"),
    { type: "session", sessionId: "c0", provider: "claude", models, currentModelId: "opus-5.6" },
    { type: "modelPins", pins: [{ provider: "claude", modelId: "opus-5.6", pinnedAt: 1 }] },
    { type: "userMessage", text: "When does the customer get an order confirmation?", chips: [] },
    { type: "agentStart" }, { type: "messageChunk", text: "The store sends a confirmation once payment succeeds." }, { type: "agentEnd" },
    list, { type: "pinnedSessions", entries: [], dots: {} }, recent);
  const rail = page.locator("#projects-rail");
  if (phone) await rail.evaluate(el => { el.hidden = false; });
  await page.locator("#rail-tab-recent").click();
  await frames(page, recent);
  const states = rail.locator(".session-row-state");
  await rail.getByText("Draft", { exact: true }).waitFor();
  assert.deepEqual(await states.evaluateAll(els => els.map(el => el.dataset.dot)),
    ["none", "working", "none", "working", "draft", "needs-you", "unread", "none", "none", "error"]);
  const row = rail.locator('[data-session-id="c1"]');
  const height = (await row.boundingBox()).height;
  for (const dot of ["needs-you", "unread", "none", "working"]) {
    await frames(page, { type: "sessionDot", id: "c1", dot });
    assert.equal((await row.boundingBox()).height, height);
  }
  await row.locator(".session-working.visible").waitFor();
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(await row.locator(".session-working").evaluate(el => el.getAnimations().length), 0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  if (app && process.argv.includes("--cpu")) {
    await measureIdle(app, page);
    await frames(page, recent);
  }
  await both("recent");
  for (const mode of ["light", "dark"]) {
    await theme(mode);
    await checkContrast(page, surface + " " + mode);
    const hc = mode === "light" ? "vscode-high-contrast-light" : "vscode-high-contrast";
    await page.evaluate(name => document.body.classList.add(name), hc);
    await checkContrast(page, surface + " " + hc);
    await page.evaluate(name => document.body.classList.remove(name), hc);
  }
  if (!phone) {
    await theme("light");
    await rail.getByText("Needs you", { exact: true }).hover();
    await checkContrast(page, "light hover");
    await page.mouse.move(900, 200);
  }
  const longList = Array.from({ length: 40 }, (_, i) => ({ ...entries[0], id: "c" + i, displayName: "Chat " + i }));
  await frames(page, { ...recent, entries: longList, dots: { c39: "working" } });
  const last = rail.locator('[data-session-id="c39"] .session-working');
  await last.waitFor({ state: "attached" });
  await tick(page);
  assert.equal(await last.evaluate(el => el.getAnimations().length), 0);
  await last.scrollIntoViewIfNeeded();
  await rail.locator('[data-session-id="c39"] .session-working.visible').waitFor();
  await rail.locator('[data-session-id="c0"]').scrollIntoViewIfNeeded();
  await tick(page);
  assert.equal(await last.evaluate(el => el.getAnimations().length), 0);
  await frames(page, recent);
  await page.locator("#rail-tab-projects").click();
  await frames(page, list, { type: "repoSessions", cwd, entries, dots, total: entries.length });
  await rail.getByText("Show more", { exact: true }).click();
  await rail.getByText("Needs you", { exact: true }).waitFor();
  await both("projects");
  await page.locator("#rail-tab-recent").click();
  if (phone) await rail.evaluate(el => { el.hidden = true; });
  await page.locator("#history-btn").click();
  if (!phone) {
    // Wait for the QA project's real list before substituting the sample chats.
    await page.locator("#history-popover .history-row").filter({ hasText: "Browse project files" }).waitFor();
  }
  const history = page.locator("#history-popover");
  await frames(page, { ...list, entries: [0, 5, 1, 9, 6, 4].map(i => entries[i]) });
  await history.getByText("Draft", { exact: true }).waitFor();
  await both("history");
  if (phone) await page.keyboard.press("Escape");
  else await page.locator("#history-btn").click();
  await history.waitFor({ state: "hidden" });
  if (phone) {
    await rail.evaluate(el => { el.hidden = true; });
    await page.locator("#input").tap();
  }
  await page.locator("#gear-btn").click();
  await page.locator('[data-picker-page="more"]').click();
  const field = page.getByPlaceholder("Find a model");
  await field.waitFor();
  assert.equal(await field.evaluate(el => document.activeElement === el), !phone);
  await both("picker");
  if (phone) await field.tap();
  await page.keyboard.type("opus");
  assert.equal(await page.locator(".model-picker-row").count(), 2);
  assert.equal(await page.locator("[data-pinned] .model-picker-row").count(), 1);
  await both("filter");
  await field.fill("xyznone");
  await both("empty");
  await page.keyboard.press("Escape");
  assert.equal(await field.inputValue(), "");
  await page.keyboard.press("Escape");
  await field.waitFor({ state: "hidden" });
  if (phone) {
    await page.evaluate(async text => {
      window.GrokFilePanel.createFilePanel({
        mount: { panelHost: document.body, presentation: "overlay", id: "phone-files" },
        access: {
          currentScope: async () => ({ id: "/work", label: "storefront", title: "/work" }),
          list: async () => ({ ok: true, entries: [{ kind: "file", relPath: "confirm.ts", name: "confirm.ts" }], cwd: "/work", relPath: "" }),
          read: async (_, relPath) => ({ ok: true, kind: "text", relPath, text, stamp: { mtimeMs: 1, size: text.length } }),
        },
        ui: {}, initialOpen: true,
      });
    }, source);
    await page.locator(".gfp-row", { hasText: "confirm.ts" }).tap();
  } else {
    if (!await page.locator("#desk-ft-panel").isVisible()) await page.locator("#desk-ft-top-toggle").click();
    await page.locator(".gfp-row", { hasText: "confirm.ts" }).first().click();
    await page.locator(".gfp-maximize").click();
  }
  await page.locator('.gfp-line-numbers [data-line="11"]').waitFor();
  const code = page.locator(".gfp-source pre");
  assert.equal(await code.evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el.parentElement);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    const text = selection.toString();
    selection.removeAllRanges();
    return text;
  }), source.trimEnd()); // Chromium selection ends at the last painted glyph.
  assert.equal(await code.textContent(), source);
  await tick(page);
  await tick(page);
  const positions = await code.evaluate(pre => [...pre.previousSibling.children].map(el => [el.dataset.line, el.getBoundingClientRect().top]));
  assert.deepEqual(positions.map(([n]) => +n), Array.from({ length: 11 }, (_, i) => i + 1));
  for (let i = 1; i < positions.length; i++) {
    assert.ok(positions[i][1] - positions[i-1][1] >= 16, JSON.stringify(positions));
  }
  assert.ok(positions[5][1] - positions[4][1] > 30, "long line wraps before line six");

  await both("file");
}

async function desktop() {
  const temp = mkdtempSync(resolve(".screens/chat-test-"));
  const { project, grokHome } = buildQaFixture(temp);
  const profile = join(temp, "profile");
  mkdirSync(profile);
  writeFileSync(join(project, "confirm.ts"), source);
  const config = join(profile, "test-config.json");
  const fixture = resolve("test/fixtures/fake-grok-acp." + (process.platform === "win32" ? "cmd" : "sh"));
  writeFileSync(config, JSON.stringify({ "grok.cliPath": fixture }));
  const env = { GIT_CEILING_DIRECTORIES: temp, NODE_ENV: "test", GROK_HOME: grokHome, GROK_DESKTOP_USER_DATA: profile,
    GROK_DESKTOP_TEST_ALLOW_MULTIPLE: "1", GROK_SKILL_PACKS_TEST_HOME: join(temp, "skills"),
    HOME: temp, USERPROFILE: temp, APPDATA: profile, LOCALAPPDATA: profile };
  for (const key of ["PATH", "SystemRoot", "TEMP", "TMP", "ComSpec", "PATHEXT", "DISPLAY", "XAUTHORITY"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const app = await electron.launch({
    args: ["--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4",
      resolve("out/desktop/main.js"), "--workspace=" + project, "--user-data-dir=" + profile, "--config-json=" + config],
    env, timeout: 45000,
  });
  const page = await app.firstWindow();
  try {
    page.on("pageerror", e => console.error(e.message));
    await page.waitForSelector("#desk-ft-top-toggle");
    await page.waitForSelector(".onb-agent-tile");
    await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      win.setContentSize(1280, 840);
      win.focus();
    });
    await scene(page, false, project, app);
    await page.locator(".gfp-maximize").click();
    await page.locator("#desk-ft-top-toggle").click();
    const menu = id => app.evaluate(({ Menu }, id) => Menu.getApplicationMenu().getMenuItemById(id).click(), id);
    await page.locator("#desk-rail-toggle").click();
    await menu("desktop-search-chats");
    await page.locator("#rail-search:focus").waitFor();
    await page.keyboard.press("Escape");
    await page.locator("#messages .msg.user").waitFor();
    await menu("desktop-new-chat");
    await page.locator("#messages .msg.user").waitFor({ state: "hidden" });
  } catch (e) {
    await shot(page, "desktop-failure");
    throw e;
  } finally { await app.close(); }
}

mkdirSync(".screens", { recursive: true });

async function mobile() {
  const sidebar = read("src/sidebar.ts");
  const rail = sidebar.match(/<aside id="projects-rail" class="projects-rail" aria-label="Projects">[\s\S]*?<\/aside>/)[0]
    .replace('id="projects-rail"', 'id="projects-rail" hidden').replace('id="desk-rail-toggle"', 'id="rail-toggle"')
    .replace("url('" + "$" + "{railMark}')", "url(data:image/svg+xml;base64," + Buffer.from(read("resources/grok-icon.svg")).toString("base64") + ")");
  const body = read("test/webview-harness.ts").match(/export const BODY = `([\s\S]*?)`;/)[1];
  const palette = read("src/desktop/electron-webview.ts").match(/export const DESKTOP_THEME_CSS = `([\s\S]*?)`;/)[1];
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, offline: true });
  try {
    page.on("pageerror", e => console.error(e.message));
    await page.setContent('<!doctype html><html data-compact-composer data-theme="dark"><head>' +
      '<meta name="viewport" content="width=device-width, initial-scale=1"><style>' +
      read("media/chat.css").replace(/^\uFEFF/, "") + read("media/file-panel.css") + palette +
      '#projects-rail { position:fixed; inset:0 auto 0 0; width: min(90vw, 340px); z-index:1100; }' +
      '</style></head><body>' + rail + '<div class="app-main">' + body + '</div></body></html>');
    await page.evaluate(() => {
      window.grokRemoteClient = true;
      window.acquireVsCodeApi = () => ({ getState() {}, setState() {}, postMessage() {} });
    });
    for (const name of ["webview-helpers", "settings", "syntax-highlight", "file-panel", "chat"]) {
      await page.addScriptTag({ content: read("media/" + name + ".js") });
    }
    await scene(page, true, "/work/storefront");
  } catch (e) {
    await shot(page, "phone-failure");
    throw e;
  } finally { await browser.close(); }
}

if (!process.argv.includes("--phone")) await desktop();
if (!process.argv.includes("--desktop")) await mobile();
console.log(shots + " screenshots");
