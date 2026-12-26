import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron, type Page } from "playwright";
import { expect, it, vi } from "vitest";
import { preferredDefaultProjectPath } from "../../src/desktop/paths";
import { encodeSessionCatalogLeaf } from "../../src/sessions";

const root = fileURLToPath(new URL("../../", import.meta.url));
const electronExe = createRequire(import.meta.url)("electron") as string;

async function withProjectImportDesktop(
  fresh: boolean,
  run: (fixture: {
    page: Page; config: string; first: string; second: string; home: string;
    sessionCount: (cwd: string) => number;
  }) => Promise<void>,
) {
  const fixture = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "desktop-project-import-")));
  const profile = path.join(fixture, "profile");
  const temp = path.join(fixture, "tmp");
  const home = path.join(fixture, "home");
  const grok = path.join(fixture, "grok");
  const catalog = path.join(grok, "sessions");
  const first = path.join(fixture, "Example Workspace A");
  const second = path.join(fixture, "Example Workspace B");
  const config = path.join(profile, "config.json");
  const cli = path.join(root, "test", "fixtures", process.platform === "win32" ? "fake-grok-acp.cmd" : "fake-grok-acp.sh");
  try {
    fs.mkdirSync(profile);
    fs.mkdirSync(temp);
    fs.mkdirSync(home);
    fs.writeFileSync(config, JSON.stringify({
      ...(fresh ? {} : { discoverySeedCompleted: true, workspaceRoots: [] }),
      config: { "grok.cliPath": cli, "grok.telemetry.enabled": false },
    }));
    fs.writeFileSync(path.join(profile, "globalState.json"), JSON.stringify({
      "grok.providerConnections.v2": { grok: true },
      ...(fresh ? {} : { "grok.chatSetup": "done" }),
    }));
    const now = Date.now();
    for (const [cwd, count] of [[first, fresh ? 10 : 1], [second, 1]] as const) {
      fs.mkdirSync(path.join(cwd, ".git"), { recursive: true });
      for (let i = 0; i < count; i++) {
        const sessionId = `0000000${cwd === first ? 0 : 1}-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
        const dir = path.join(catalog, encodeSessionCatalogLeaf(cwd), sessionId);
        fs.mkdirSync(dir, { recursive: true });
        const last = new Date(now - (i + (cwd === first ? 1 : 2)) * 60_000);
        const summary = path.join(dir, "summary.json");
        fs.writeFileSync(summary, JSON.stringify({ info: { id: sessionId, cwd }, updated_at: last.toISOString() }));
        const context = path.join(dir, "prompt_context.json");
        fs.writeFileSync(context, JSON.stringify({ audience: "primary", working_directory: cwd }));
        const transcript = path.join(dir, "chat_history.jsonl");
        fs.writeFileSync(transcript, JSON.stringify({
          role: "user", content: [{ text: "<user_query>Example prompt.</user_query>" }],
        }) + "\n");
        for (const file of [summary, context, transcript]) fs.utimesSync(file, last, last);
      }
    }

    const env: NodeJS.ProcessEnv = {
      ...process.env, NODE_ENV: "test", GROK_DESKTOP_TEST_ALLOW_MULTIPLE: "1",
      USERPROFILE: home, HOME: home, GIT_CEILING_DIRECTORIES: fixture,
      GROK_HOME: grok, CLAUDE_CONFIG_DIR: path.join(fixture, "claude"),
      GROK_SKILL_PACKS_TEST_HOME: path.join(fixture, "skills-home"),
      CODEX_HOME: path.join(fixture, "codex"), GEMINI_HOME: path.join(fixture, "gemini"),
      TEMP: temp, TMP: temp, TMPDIR: temp, LOCALAPPDATA: path.join(fixture, "local"),
    };
    delete env.ELECTRON_RUN_AS_NODE;
    const app = await electron.launch({
      executablePath: electronExe, env,
      args: [
        "--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4",
        path.join(root, "out", "desktop", "main.js"),
        `--user-data-dir=${profile}`,
      ],
    });
    try {
      const page = await app.firstWindow();
      const sessionCount = (cwd: string) => fs.readdirSync(path.join(catalog, encodeSessionCatalogLeaf(cwd))).length;
      await run({ page, config, first, second, home, sessionCount });
    } finally {
      await app.close();
    }
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true, maxRetries: 5 });
  }
}

it("opens only the default project on first launch and offers existing work after setup", async () => {
  await withProjectImportDesktop(true, async ({ page, config, first, second, home }) => {
    const setup = page.locator("#chat-setup");
    const card = page.locator("#project-import");
    await setup.locator(".chat-setup-purpose").waitFor();
    const defaultProject = preferredDefaultProjectPath(home);
    const openedProjects = () => (JSON.parse(fs.readFileSync(config, "utf8")).workspaceRoots as string[]).map((cwd) => path.basename(cwd));
    expect(openedProjects()).toEqual([path.basename(defaultProject)]);
    expect(fs.existsSync(defaultProject)).toBe(true);
    expect(await card.isVisible()).toBe(false);

    await setup.locator('label:has(input[value="coding"])').click();
    await setup.getByRole("button", { name: "Next" }).click();
    await setup.locator('label:has(input[value="summary"])').click();
    await setup.getByRole("button", { name: "Done" }).click();
    await card.getByRole("heading", { name: "Add the projects you're working on" }).waitFor();
    expect(await setup.isVisible()).toBe(false);
    expect(await card.getByRole("checkbox", { name: path.basename(first) }).isChecked()).toBe(true);
    expect(await card.getByRole("checkbox", { name: path.basename(second) }).isChecked()).toBe(true);

    const projectsTab = page.getByRole("tab", { name: "Projects" });
    await projectsTab.click();
    expect(await page.locator("#projects-rail .rail-repo-label").allTextContents()).toEqual([path.basename(defaultProject)]);
    expect(openedProjects()).toEqual([path.basename(defaultProject)]);
  });
});

it("starts a usable composer in the first of two projects imported into an empty rail", async () => {
  await withProjectImportDesktop(false, async ({ page, config, first, second, sessionCount }) => {
    await page.locator("#welcome-version", { hasText: "No project folder" }).waitFor();
    const card = page.locator("#project-import");
    expect(await card.getByRole("checkbox", { name: path.basename(first) }).isChecked()).toBe(true);
    expect(await card.getByRole("checkbox", { name: path.basename(second) }).isChecked()).toBe(true);
    await card.getByRole("button", { name: "Add 2 projects" }).click();
    await vi.waitFor(() => {
      const roots = JSON.parse(fs.readFileSync(config, "utf8")).workspaceRoots;
      expect(JSON.stringify(roots) === JSON.stringify([first, second])).toBe(true);
    }, { timeout: 10_000 });

    await vi.waitFor(() => expect(sessionCount(first)).toBe(2), { timeout: 10_000 });
    expect(sessionCount(second)).toBe(1);
    await page.locator("#input").fill("Send from the first imported project.", { timeout: 10_000 });
    await page.locator("#send-btn").click({ timeout: 10_000 });
    await page.locator("#messages .msg.user", { hasText: "Send from the first imported project." }).waitFor();
    await page.locator("#messages .msg.agent", { hasText: "ok" }).waitFor();
  });
});

it("keeps the first offer after X and Escape and remembers closing the welcome card", async () => {
  await withProjectImportDesktop(false, async ({ page, config }) => {
    const card = page.locator("#project-import");
    const row = page.locator("#project-import-row");
    const dialog = page.locator(".project-import-dialog[open]");
    await card.getByRole("button", { name: "Close" }).click();
    expect(await card.count()).toBe(0);
    expect(await row.count()).toBe(1);
    expect(await row.innerText()).toMatch(/Recent projects to add\s+2/);
    await vi.waitFor(() => {
      expect(JSON.parse(fs.readFileSync(config, "utf8")).config["grok.desktop.projectImport"]).toEqual({
        firstRunDecided: false, firstRunCardClosed: true, decidedAt: {},
      });
    });

    await page.reload();
    await row.waitFor();
    expect(await card.count()).toBe(0);
    await row.click();
    await dialog.waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    expect(await row.innerText()).toMatch(/Recent projects to add\s+2/);
    expect(await row.evaluate((el) => el === document.activeElement)).toBe(true);
    await row.click();
    await dialog.getByRole("button", { name: "Close" }).click();
    expect(await row.innerText()).toMatch(/Recent projects to add\s+2/);
    expect(await row.evaluate((el) => el === document.activeElement)).toBe(true);
  });
});

it("retrieves skipped work from Add project and starts a chat in the only selected folder", async () => {
  await withProjectImportDesktop(false, async ({ page, config, first, second, sessionCount }) => {
    const card = page.locator("#project-import");
    await card.getByRole("button", { name: "Not now" }).click();
    expect(await page.locator("#project-import-row").count()).toBe(0);
    await page.getByRole("tab", { name: "Projects" }).click();
    const trigger = page.locator("#rail-scroll .rail-add-project-wide");
    await trigger.click();
    expect(await page.getByRole("menuitem").evaluateAll((buttons) =>
      buttons.map((button) => (button.querySelector(".rail-menu-label") || button).textContent?.trim()),
    )).toEqual(["Clone from GitHub", "New project", "Import a folder", "From recent work · 2"]);
    await page.getByRole("menuitem", { name: "From recent work · 2" }).click();
    const dialog = page.locator(".project-import-dialog[open]");
    await dialog.waitFor();
    expect(await dialog.getByRole("checkbox", { name: path.basename(first) }).isChecked()).toBe(false);
    expect(await dialog.getByRole("checkbox", { name: path.basename(second) }).isChecked()).toBe(false);
    await dialog.getByRole("checkbox", { name: path.basename(second) }).check();
    await dialog.getByRole("button", { name: "Add 1 project" }).click();
    await vi.waitFor(() => {
      const roots = JSON.parse(fs.readFileSync(config, "utf8")).workspaceRoots;
      expect(JSON.stringify(roots) === JSON.stringify([second])).toBe(true);
    });
    await vi.waitFor(() => expect(sessionCount(second)).toBe(2));
    expect(sessionCount(first)).toBe(1);
    await page.locator("#input").fill("Send from the selected project.");
    await page.locator("#send-btn").click();
    await page.locator("#messages .msg.agent", { hasText: "ok" }).waitFor();
  });
});
