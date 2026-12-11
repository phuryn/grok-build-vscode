// Render the shipped card at desk and phone widths with no host or network.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const body = read("test/webview-harness.ts").match(/export const BODY = `([\s\S]*?)`;/)[1];
// The desktop palette is shared with the phone shell. Keep the fixture on the
// product's tokens and use real touch emulation with the mobile viewport.
const themeCss = read("src/desktop/electron-webview.ts").match(/export const DESKTOP_THEME_CSS = `([\s\S]*?)`;/)[1];
// Inline CSS needs the file's BOM removed so the first :root rule still matches.
const css = read("media/chat.css").replace(/^\uFEFF/, "");
const js = ["webview-helpers", "settings", "syntax-highlight", "file-panel", "chat"]
  .map((name) => read(`media/${name}.js`));
const out = mkdtempSync(join(tmpdir(), "gbv-chat-setup-screens-"));
console.log(`First-chat setup captures: ${out}`);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  for (const theme of ["light", "dark"]) {
    for (const width of [1280, 390, 360, 320]) {
      const phone = width < 900;
      const context = await browser.newContext({
        viewport: { width, height: 800 }, isMobile: phone, hasTouch: phone, colorScheme: theme,
      });
      try {
        await context.route("**/*", (route) => route.abort());
        const page = await context.newPage();
        await page.setContent(`<!doctype html><html data-theme="${theme}"><head>
          <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
          <style>${css}\n${themeCss}</style></head>
          <body class="${phone ? "" : "desk"} ${theme === "light" ? "vscode-light" : ""}">${body}</body></html>`);
        await page.evaluate((remote) => {
          window.grokRemoteClient = remote;
          window.grokDesktopShell = !remote;
          window.posted = [];
          window.acquireVsCodeApi = () => ({ getState() {}, setState() {}, postMessage: (msg) => window.posted.push(msg) });
        }, phone);
        for (const content of js) await page.addScriptTag({ content });
        await page.evaluate(() => {
          for (const data of [
            { type: "initialState", appPurpose: "coding", capabilities: { remoteChatDetailSettings: true },
              worktreesEnabled: false, chatSetup: { required: true, reportActivity: true, worktreesEnabled: false, worktreesAvailable: true } },
            { type: "providerState", providers: [{ id: "grok", connected: true }] },
            { type: "initialized", info: { provider: "grok", version: "1.0.5" } },
            { type: "session", sessionId: "empty", provider: "grok",
              currentModelId: "grok-build", models: [{ modelId: "grok-build", name: "Grok Build" }] },
            { type: "setBusy", value: false },
          ]) window.dispatchEvent(new MessageEvent("message", { data }));
        });

        const card = page.locator("#chat-setup");
        const note = card.locator("#chat-setup-required");
        const draft = page.locator("#input");
        const send = page.locator("#send-btn");
        await note.waitFor({ state: "visible" });
        assert.equal(await note.innerText(), "Choose a purpose before sending.");
        assert.equal(await note.evaluate((note) => {
          const text = document.createRange();
          text.selectNodeContents(note);
          return text.getClientRects().length;
        }), 1, `${width} ${theme}: the required line wraps`);
        assert.equal(await card.locator('input[name="chat-setup-purpose"]:checked').count(), 0);
        assert.equal(await card.locator("#chat-setup-coding").innerText(), "Coding (Recommended)");
        await draft.fill("Write a test for this project.");
        await send.click();
        assert.equal(await draft.inputValue(), "Write a test for this project.");
        assert.equal(await page.evaluate(() => window.posted.filter(({ type }) => type === "send").length), 0);
        const layout = () => card.evaluate((card) => ({
          cardFits: card.scrollWidth <= card.clientWidth + 1,
          pageFits: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          targets: [...card.querySelectorAll(".question-option")]
            .filter((option) => option.getClientRects().length).map((option) => option.getBoundingClientRect().height),
        }));
        const checkLayout = async () => {
          const box = await layout();
          assert.ok(box.cardFits && box.pageFits, `${width} ${theme}: the setup card overflows horizontally`);
          if (phone) assert.ok(box.targets.every((height) => height >= 44), `${width} ${theme}: a choice is shorter than 44 px`);
        };
        await checkLayout();
        await page.screenshot({ path: join(out, `${width}-${theme}-required.png`) });

        await card.locator('label:has(input[value="coding"])').click();
        assert.equal(await card.locator("#chat-setup-summary").innerText(), "Summary (Recommended)");
        assert.equal(await card.locator('input[value="summary"]').isChecked(), true);
        await checkLayout();
        await page.screenshot({ path: join(out, `${width}-${theme}-coding.png`) });
        await send.click();
        assert.deepEqual(await page.evaluate(() => window.posted.filter(({ type }) =>
          ["chatSetupActivity", "completeChatSetup", "send"].includes(type)).map(({ type, activity }) => activity ?? type)),
        ["shown", "send_held", "completeChatSetup", "send"]);
        console.log(`${width} ${theme}: setup layout and send passed`);
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
}
