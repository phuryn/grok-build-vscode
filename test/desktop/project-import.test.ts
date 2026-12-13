import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright";
import { expect, it, vi } from "vitest";
import { encodeSessionCatalogLeaf } from "../../src/sessions";

const root = fileURLToPath(new URL("../../", import.meta.url));
const electronExe = createRequire(import.meta.url)("electron") as string;

it("starts a usable composer in the first of two projects imported into an empty rail", async () => {
  const fixture = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "desktop-project-import-")));
  const profile = path.join(fixture, "profile");
  const temp = path.join(fixture, "tmp");
  const grok = path.join(fixture, "grok");
  const catalog = path.join(grok, "sessions");
  const first = path.join(fixture, "Example Workspace A");
  const second = path.join(fixture, "Example Workspace B");
  const config = path.join(profile, "config.json");
  const cli = path.join(root, "test", "fixtures", process.platform === "win32" ? "fake-grok-acp.cmd" : "fake-grok-acp.sh");
  try {
    fs.mkdirSync(profile);
    fs.mkdirSync(temp);
    fs.writeFileSync(config, JSON.stringify({
      discoverySeedCompleted: true, workspaceRoots: [],
      config: { "grok.cliPath": cli, "grok.telemetry.enabled": false },
    }));
    fs.writeFileSync(path.join(profile, "globalState.json"), JSON.stringify({
      "grok.providerConnections.v2": { grok: true }, "grok.chatSetup": "done",
    }));
    const now = Date.now();
    for (const [i, cwd] of [first, second].entries()) {
      fs.mkdirSync(path.join(cwd, ".git"), { recursive: true });
      const sessionId = `0000000${i}-0000-4000-8000-000000000001`;
      const dir = path.join(catalog, encodeSessionCatalogLeaf(cwd), sessionId);
      fs.mkdirSync(dir, { recursive: true });
      const context = path.join(dir, "prompt_context.json");
      fs.writeFileSync(context, JSON.stringify({ audience: "primary", working_directory: cwd }));
      const transcript = path.join(dir, "chat_history.jsonl");
      fs.writeFileSync(transcript, JSON.stringify({
        role: "user", content: [{ text: "<user_query>Example prompt.</user_query>" }],
      }) + "\n");
      const last = new Date(now - (i + 1) * 60_000);
      fs.utimesSync(context, last, last);
      fs.utimesSync(transcript, last, last);
    }

    const env: NodeJS.ProcessEnv = {
      ...process.env, NODE_ENV: "test", GROK_DESKTOP_TEST_ALLOW_MULTIPLE: "1",
      GROK_HOME: grok, CLAUDE_CONFIG_DIR: path.join(fixture, "claude"),
      CODEX_HOME: path.join(fixture, "codex"), GEMINI_HOME: path.join(fixture, "gemini"),
      TEMP: temp, TMP: temp, TMPDIR: temp, LOCALAPPDATA: path.join(fixture, "local"),
    };
    delete env.ELECTRON_RUN_AS_NODE;
    const app = await electron.launch({
      executablePath: electronExe, env,
      args: [path.join(root, "out", "desktop", "main.js"), `--user-data-dir=${profile}`],
    });
    try {
      const page = await app.firstWindow();
      await page.locator("#welcome-version", { hasText: "No project folder" }).waitFor();
      const card = page.locator("#project-import");
      expect(await card.getByRole("checkbox", { name: path.basename(first) }).isChecked()).toBe(true);
      expect(await card.getByRole("checkbox", { name: path.basename(second) }).isChecked()).toBe(true);
      await card.getByRole("button", { name: "Add 2 projects" }).click();
      await vi.waitFor(() => {
        expect(JSON.parse(fs.readFileSync(config, "utf8")).workspaceRoots).toEqual([first, second]);
      }, { timeout: 10_000 });

      const sessionCount = (cwd: string) => fs.readdirSync(path.join(catalog, encodeSessionCatalogLeaf(cwd))).length;
      await vi.waitFor(() => expect(sessionCount(first)).toBe(2), { timeout: 10_000 });
      expect(sessionCount(second)).toBe(1);
      await page.locator("#input").fill("Send from the first imported project.", { timeout: 10_000 });
      await page.locator("#send-btn").click({ timeout: 10_000 });
      await page.locator("#messages .msg.user", { hasText: "Send from the first imported project." }).waitFor();
      await page.locator("#messages .msg.agent", { hasText: "ok" }).waitFor();
    } finally {
      await app.close();
    }
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});
