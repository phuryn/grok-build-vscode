// Real desktop renderer, with the fake ACP fixture and an isolated profile.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { _electron as electron } from "playwright";
import electronPath from "electron";

const root = process.cwd();
const out = process.env.RUNNING_WORK_SHOTS || path.join(root, ".screens", "running-work");
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(path.join(root, ".screens"), { recursive: true });
const fixtureRoot = fs.mkdtempSync(path.join(root, ".screens", "running-work-fixture-"));
const profile = path.join(fixtureRoot, "profile");
const workspace = path.join(fixtureRoot, "acme-store");
const other = path.join(fixtureRoot, "acme-admin");
for (const dir of [profile, workspace, other]) fs.mkdirSync(dir);
const config = path.join(profile, "test-config.json");
const fakeCli = path.join(root, "test", "fixtures", process.platform === "win32" ? "fake-grok-acp.cmd" : "fake-grok-acp.sh");
fs.writeFileSync(config, JSON.stringify({ "grok.cliPath": fakeCli, "grok.telemetry.enabled": false }));
fs.writeFileSync(path.join(profile, "globalState.json"), JSON.stringify({ "grok.providerConnections.v2": { grok: true } }));
const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (/^(ELECTRON_RUN_AS_NODE|CLAUDECODE|CLAUDE_CODE_.*|ANTHROPIC_.*|OPENAI_API_KEY|OPENROUTER_API_KEY|XAI_API_KEY|DEEPSEEK_API_KEY|GEMINI_API_KEY|GOOGLE_API_KEY|VSCODE_.*)$/.test(key)) delete env[key];
}
env.GROK_HOME = path.join(fixtureRoot, "grok-home");
env.GROK_SKILL_PACKS_TEST_HOME = path.join(fixtureRoot, "skills-home");
fs.mkdirSync(env.GROK_HOME);
const sessionId = "running-work-chat";
const send = (page, frames) => page.evaluate(items => {
  for (const data of items) window.dispatchEvent(new MessageEvent("message", { data }));
}, frames);
let app;
try {
  app = await electron.launch({ executablePath: electronPath, args: [path.join(root, "out/desktop/main.js"), `--workspace=${workspace}`, `--user-data-dir=${profile}`, `--config-json=${config}`], env, timeout: 60000 });
  const page = await app.firstWindow({ timeout: 60000 });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator("#input").waitFor({ timeout: 60000 });
  await page.locator("#welcome-version:not(.welcome-status-busy)").waitFor({ state: "attached", timeout: 60000 });
  for (const theme of ["light", "dark"]) {
    await page.evaluate(value => { localStorage.setItem("grok-desktop-theme", value); window.__grokRefreshDesktopTheme?.(); }, theme);
    await send(page, [
      { type: "clearMessages" },
      { type: "initialState", cwd: workspace, appPurpose: "coding", capabilities: { newSessionInProject: true, showOutput: true } },
      { type: "repos", entries: [{ cwd: workspace, label: "acme-store", available: true }, { cwd: other, label: "acme-admin", available: true }], selectedCwd: workspace, activeCwd: workspace },
      { type: "sessionTarget", provider: "grok" },
      { type: "session", sessionId, provider: "grok", currentModelId: "grok-build", models: [{ modelId: "grok-build", name: "Grok Build" }] },
      { type: "sessionName", sessionId, cwd: workspace, newChat: true, hasHistory: false },
      { type: "sessions", entries: [], activeId: sessionId, dots: {} },
      { type: "appPurpose", value: "coding" },
      { type: "desktopWorktreeState", state: "options", sessionId, canChoose: true, canEnable: true, where: "worktree" },
      { type: "setBusy", value: true, locked: true },
      { type: "startupStatus", provider: "grok", stage: "opening", elapsedMs: 80000 },
    ]);
    const otherProject = page.locator('.rail-repo-head[aria-expanded="true"]', { hasText: "acme-admin" });
    if (await otherProject.count()) await otherProject.click();
    await page.locator("#messages .msg.user").waitFor({ state: "detached" });
    const checkLine = async (id, name) => {
      const line = page.locator(`#running-work #${id}`);
      await line.waitFor();
      await line.locator(".running-work-clock").filter({ hasText: /· \d/ }).waitFor();
      const dimensions = await line.evaluate(el => {
        const row = el.getBoundingClientRect();
        const card = document.querySelector(".composer-card").getBoundingClientRect();
        const messages = document.getElementById("messages");
        return { gap: Math.round(card.top - row.bottom), alignment: Math.round(row.left - messages.getBoundingClientRect().left - parseFloat(getComputedStyle(messages).paddingLeft)), icon: !!el.querySelector(".grokking-icon svg"), background: getComputedStyle(el).backgroundColor, height: row.height };
      });
      assert.ok(dimensions.gap >= 6 && dimensions.gap <= 8 && Math.abs(dimensions.alignment) <= 1, JSON.stringify(dimensions));
      assert.equal(dimensions.icon, true);
      assert.equal(dimensions.background, "rgba(0, 0, 0, 0)");
      await page.screenshot({ path: path.join(out, `${name}-webview-${theme}.png`) });
      console.log(`[desk running-work] ${name}-${theme}: ${JSON.stringify(dimensions)}`);
    };
    await checkLine("startup-strip", "startup");
    for (const id of ["new-project-btn", "where-btn"]) assert.ok(await page.locator(`#${id}`).isVisible() && await page.locator(`#${id}`).isDisabled());
    assert.ok(await page.locator("#startup-strip button", { hasText: "Show output" }).isVisible());
    await send(page, [
      { type: "startupStatus", provider: "grok", stage: null },
      { type: "setBusy", value: false },
      { type: "sessionName", sessionId, cwd: workspace, name: "Checkout copy", hasHistory: true },
      { type: "userMessage", text: "Rewrite the checkout copy in a new worktree." },
      { type: "desktopWorktreeState", state: "copyingFiles", sessionId },
    ]);
    await checkLine("worktree-progress", "worktree");
    assert.ok(await page.locator("#worktree-progress button", { hasText: "Cancel" }).isVisible());
    await send(page, [{ type: "desktopWorktreeState", state: "done", sessionId }]);
  }
} finally {
  await app?.close();
  // Only the profile and projects created above, inside the checkout.
  assert.ok(path.resolve(fixtureRoot).startsWith(path.resolve(root, ".screens") + path.sep));
  fs.rmSync(fixtureRoot, { recursive: true, force: true });
}
