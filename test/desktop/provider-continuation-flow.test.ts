/**
 * Switching agents mid-conversation, through the real Electron renderer and host:
 * picking another provider's model opens a linked continuation in a new chat.
 * Both agents are protocol fixtures; no real CLI or network is involved.
 * Set CONTINUATION_SCREENSHOTS=<dir> to keep light and dark screenshots.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { _electron as electron, type ElectronApplication, type Locator, type Page } from "playwright";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mainJs = path.join(root, "out", "desktop", "main.js");
const electronExe = path.join(root, "node_modules", "electron", "dist",
  process.platform === "win32" ? "electron.exe" : "electron");
const fixtureDir = path.join(root, "test", "fixtures");
const grokCli = process.platform === "win32"
  ? path.join(fixtureDir, "fake-grok-acp.cmd")
  : path.join(fixtureDir, "fake-grok-acp.sh");
const codexCli = path.join(fixtureDir, "fake-codex-acp.cjs");
const screenshots = process.env.CONTINUATION_SCREENSHOTS;

async function eventually<T>(page: Page, read: () => Promise<T>, accepts: (value: T) => boolean, description: string, timeout = 30_000): Promise<T> {
  const deadline = Date.now() + timeout;
  let value = await read();
  while (!accepts(value) && Date.now() < deadline) {
    await page.waitForTimeout(100);
    value = await read();
  }
  if (!accepts(value)) throw new Error(`Timed out waiting for ${description}; last value: ${String(value)}`);
  return value;
}

async function waitText(page: Page, locator: Locator, text: string | RegExp, timeout = 30_000): Promise<string> {
  return eventually(page, () => locator.innerText().catch(() => ""),
    (value) => typeof text === "string" ? value.includes(text) : text.test(value), `text ${String(text)}`, timeout);
}

async function waitComposerReady(page: Page): Promise<void> {
  await page.locator("body:not(.busy-locked) #input:not([disabled])").waitFor({ timeout: 45_000 });
}

async function openModelPicker(page: Page): Promise<void> {
  if (await page.locator("#gear-popover").isVisible()) {
    await page.locator("#gear-btn").click();
    await page.locator("#gear-popover").waitFor({ state: "hidden" });
  }
  await page.locator("#gear-btn").click();
  await page.locator("#gear-popover .model-provider-heading").first().waitFor({ state: "visible" });
}

async function setTheme(page: Page, theme: "light" | "dark"): Promise<void> {
  if (await page.locator("html").getAttribute("data-theme") !== theme) await page.locator("#desk-theme-toggle").click();
  await eventually(page, () => page.locator("html").getAttribute("data-theme"), (value) => value === theme, `theme ${theme}`);
}

/** The theme toggle closes popovers, so `reopen` restores one before each shot. */
async function capture(page: Page, name: string, reopen?: () => Promise<void>): Promise<void> {
  if (!screenshots) return;
  fs.mkdirSync(screenshots, { recursive: true });
  for (const theme of ["light", "dark"] as const) {
    await setTheme(page, theme);
    if (reopen) await reopen();
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(screenshots, `${name}-${theme}.png`) });
  }
}

describe("provider continuation in real Electron", () => {
  let app: ElectronApplication;
  let page: Page;
  const dirs: string[] = [];
  const grokPrompt = "continuation-flow-grok-turn";
  const codexPrompt = "continuation-flow-codex-turn";

  beforeAll(async () => {
    if (!fs.existsSync(mainJs)) throw new Error(`Missing ${mainJs}; run npm run compile first`);
    if (process.platform !== "win32") fs.chmodSync(grokCli, 0o755);
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "grok-continuation-ws-"));
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), "grok-continuation-ud-"));
    const grokHome = fs.mkdtempSync(path.join(os.tmpdir(), "grok-continuation-home-"));
    dirs.push(workspace, userData, grokHome);
    const configJson = path.join(userData, "flow-config.json");
    fs.writeFileSync(path.join(workspace, "readme.md"), "# Continuation fixture\n");
    fs.writeFileSync(configJson, JSON.stringify({ "grok.cliPath": grokCli, "grok.codexCliPath": codexCli }));
    fs.writeFileSync(path.join(userData, "globalState.json"), JSON.stringify({ "grok.providerConnections.v2": { grok: true, codex: true } }));
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    app = await electron.launch({
      executablePath: electronExe,
      args: [mainJs, `--workspace=${workspace}`, `--user-data-dir=${userData}`, `--config-json=${configJson}`],
      env: {
        ...env,
        NODE_ENV: "test",
        GROK_DESKTOP_TEST_ALLOW_MULTIPLE: "1",
        GROK_HOME: grokHome,
        GROK_SKILL_PACKS_TEST_HOME: path.join(userData, "skills-home"),
        CODEX_HOME: path.join(userData, "codex-home"),
        GROK_TEST_CODEX_ACP_ADAPTER_PATH: codexCli,
        FAKE_CODEX_SPAWN_SINK: path.join(userData, "codex-events.jsonl"),
        FAKE_SESSION_ID_FROM_PID: "1",
        FAKE_WORKSPACE_ROOT: workspace,
      },
      timeout: 60_000,
    });
    page = await app.firstWindow({ timeout: 60_000 });
    await page.waitForSelector("#input", { timeout: 45_000 });
  }, 90_000);

  afterAll(async () => {
    const child = app?.process();
    try { await Promise.race([app?.close(), new Promise<void>((resolve) => setTimeout(resolve, 5_000))]); } catch { /* closed */ }
    if (child && child.exitCode === null) child.kill();
    for (const dir of dirs) {
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
    }
  });

  it("continues a Grok chat in Codex and links the two chats both ways", async () => {
    await waitComposerReady(page);
    await page.locator("#input").fill(grokPrompt);
    await page.locator("#send-btn").click();
    await waitText(page, page.locator("#messages"), /\bok\b/);
    await page.locator("body:not(.turn-busy)").waitFor({ timeout: 30_000 });

    // Typed first, then the agent picked: the text is meant for the new agent and goes with it.
    await page.locator("#input").fill(codexPrompt);
    await openModelPicker(page);
    expect((await page.locator(".model-provider-heading").allInnerTexts()).map((text) => text.toLowerCase()))
      .toEqual(["grok", "codex"]);
    // Codex may still be warming its model list; its default row is enough.
    const sol = page.locator("#gear-popover .toolbar-popover-item").filter({ has: page.locator(".provider-codex") }).first();
    await capture(page, "1-picker", () => openModelPicker(page));
    // Another agent's row asks before it opens a new chat; Grok's rows switch in place.
    const confirm = page.locator(".confirm-overlay");
    const openConfirm = async () => {
      await openModelPicker(page);
      await sol.click();
      await confirm.waitFor({ state: "visible", timeout: 10_000 });
    };
    // The dialog covers the theme toggle, so each theme gets its own dialog, cancelled with Escape.
    for (const theme of screenshots ? ["light", "dark"] as const : []) {
      await setTheme(page, theme);
      await openConfirm();
      await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(screenshots!, `1b-confirm-${theme}.png`) });
      await page.keyboard.press("Escape");
      await confirm.waitFor({ state: "hidden" });
    }
    await openConfirm();
    // The row may be Codex's stand-in while its list loads ("Codex default"): the dialog names the agent.
    expect(await confirm.locator(".confirm-title").innerText()).not.toContain(" default?");
    expect(await confirm.locator(".confirm-body").innerText())
      .toBe("Codex picks up this conversation in a new chat. This one stays in your history.");
    await confirm.locator(".confirm-btn").filter({ hasText: /^Continue$/ }).click();

    const from = page.locator("#messages .continuation-link.from");
    await from.waitFor({ state: "visible", timeout: 30_000 });
    await waitComposerReady(page);
    const title = (await from.innerText()).replace(/^Continued from /, "");
    expect(title).not.toBe("");
    await page.locator(".rail-session.active .provider-codex").first().waitFor({ timeout: 30_000 });
    // The link names the source chat, whose title is its first prompt; no turn of it is copied.
    expect(await page.locator("#messages .msg").count()).toBe(0);
    expect(await page.locator("#input").inputValue()).toBe(codexPrompt);
    await capture(page, "2-new-chat");

    await page.locator("#send-btn").click();
    await page.locator(".msg.user").filter({ hasText: codexPrompt }).last().waitFor({ timeout: 30_000 });
    for (const answer of [/Allow once/i, /Revise/i]) {
      const card = page.locator(".card.permission:not(.resolved)").last();
      await card.waitFor({ state: "visible", timeout: 30_000 });
      await card.locator("button").filter({ hasText: answer }).click();
    }
    await waitText(page, page.locator("#messages"), /codex ok/i);
    await page.locator("body:not(.turn-busy)").waitFor({ timeout: 30_000 });
    const transcript = await page.locator("#messages").innerText();
    expect(transcript).not.toContain("AFK Pilot");
    expect(transcript).not.toContain("Read the following transcript");
    expect(await page.locator(".msg.user").count()).toBe(1);
    expect(await page.locator(".rail-session.active").innerText()).toMatch(/ 2\b/);
    await capture(page, "3-continued");

    await from.click();
    const into = page.locator("#messages .continuation-link.in");
    await into.waitFor({ state: "visible", timeout: 30_000 });
    await waitText(page, page.locator("#messages"), grokPrompt);
    expect(await into.innerText()).toMatch(/^Continued in .+ 2$/);
    await page.locator(".rail-session.active .provider-grok").first().waitFor({ timeout: 30_000 });
    expect(await page.locator("#input").inputValue()).toBe("");
    await capture(page, "4-source");

    await into.click();
    await waitText(page, page.locator("#messages"), codexPrompt);
    await from.waitFor({ state: "visible", timeout: 30_000 });
    expect(await page.locator(".msg.user").allInnerTexts()).toEqual([expect.stringContaining(codexPrompt)]);
  }, 180_000);
});
