// Run after npm run compile. Pass a browser channel to use an installed Chromium.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { chromium } from "playwright";
import { GrokSidebar } from "../out/sidebar.js";
import { Uri } from "../out/host.js";
import { DESKTOP_THEME_CSS } from "../out/desktop/electron-webview.js";
import { hostMsg } from "../scripts/desk-stick-to-bottom.mjs";

const out = resolve(process.argv[2] || ".screens");
const channel = process.argv[3];
const origin = "https://transcript.test";
const sidebar = Object.assign(Object.create(GrokSidebar.prototype), {
  host: { language: "en" },
  context: { extensionUri: Uri.file(process.cwd()) },
  showThinking: () => false,
  chatFontScale: () => 1,
});
const html = sidebar.getHtml({
  cspSource: "'self'",
  asWebviewUri: uri => `${origin}/${relative(process.cwd(), uri.fsPath).replaceAll("\\", "/")}`,
}, false, "grok").replace("</head>", `<style>${DESKTOP_THEME_CSS}</style></head>`);

const command = (id, command, description) => ({
  type: "toolCall", call: { toolCallId: id, kind: "execute", title: command, status: "completed", rawInput: { command, description } },
});
const tool = (id, kind, title, rawInput) => ({ type: "toolCall", call: { toolCallId: id, kind, title, rawInput, status: "completed" } });
const image = (toolCallId, src) => ({ type: "media", media: "image", toolCallId, src });

await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel });
try {
  for (const [surface, width, height] of [["desk", 1280, 800], ["phone", 390, 844]]) {
    for (const theme of ["light", "dark"]) {
      const remote = surface === "phone";
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: remote, isMobile: remote, deviceScaleFactor: 1 });
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.addInitScript(({ remote, theme }) => {
        window.acquireVsCodeApi = () => ({ postMessage() {}, getState() {}, setState() {} });
        window.grokRemoteClient = remote;
        addEventListener("DOMContentLoaded", () => {
          document.documentElement.dataset.theme = theme;
          document.body.classList.toggle("vscode-light", theme === "light");
        });
      }, { remote, theme });

      let finishImage;
      const waitForPixels = new Promise(resolve => { finishImage = resolve; });
      let pixels;
      await page.route("**/*", async route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: html.replace("<head>", '<head><meta name="viewport" content="width=device-width, initial-scale=1">') });
        if (url.pathname === "/late.png") {
          await waitForPixels;
          return route.fulfill({ contentType: "image/png", body: pixels });
        }
        if (["/media/", "/resources/"].some(prefix => url.pathname.startsWith(prefix))) {
          return route.fulfill({ path: resolve(`.${url.pathname}`) });
        }
        return route.abort();
      });
      await page.goto(origin);
      await hostMsg(page, { type: "initialState", appPurpose: "coding", capabilities: { openInEditor: false } });
      await hostMsg(page, { type: "session", sessionId: "fixture", provider: "grok", currentModelId: "grok-build",
        models: [{ modelId: "grok-build", name: "Grok Build" }] });
      await hostMsg(page, { type: "modeChanged", modeId: "agent", modes: [{ id: "agent", name: "Agent" }] });
      await hostMsg(page, { type: "setBusy", value: false });
      const images = await page.evaluate(() => ["#126a66", "#314d82", "#634584"].map((color, i) => {
        const canvas = document.createElement("canvas");
        canvas.width = 480;
        canvas.height = 330;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#eee";
        ctx.fillRect(0, 0, 480, 330);
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 480, 94);
        ctx.fillRect(24, 126, 128, 178);
        ctx.fillStyle = "#fff";
        ctx.font = "27px sans-serif";
        ctx.fillText(["Build overview", "Test results", "Diff preview"][i], 24, 61);
        ctx.fillRect(180, 126, 273, 178);
        ctx.fillStyle = color;
        for (const [index, length] of [190, 145, 210, 165, 195].entries()) ctx.fillRect(204, 148 + index * 29, length, 8);
        return canvas.toDataURL();
      }));
      pixels = Buffer.from(images[2].split(",")[1], "base64");
      for (const frame of [
        { type: "userMessage", text: "Review the build and compare the screenshots.", chips: [] },
        tool("guide", "read", "Read", { path: "/workspace/README.md" }),
        tool("search", "search", "grep", { pattern: "build output" }),
        command("status", "git status --short", "Show the changed files"),
        { type: "messageChunk", text: "I’ll check the build result and compare it with the test and diff views." },
        command("build", "npm run build", "Read the build exit code and log tail"),
        command("tests", "npm test", "Show the test results and changed files"),
        tool("screens", "read", "Read", { path: "/workspace/review.png" }),
        image("screens", images[0]), image("screens", images[1]), image("screens", `${origin}/late.png`),
        { type: "messageChunk", text: "The build passed. The test and diff views match the changes." },
      ]) await hostMsg(page, frame);

      const step = page.locator(".tool-group").nth(1);
      const header = step.locator(".tool-group-header");
      if (await step.locator(".tool-group-body").isHidden()) await header.click();
      assert.equal(await header.innerText(), "Explored 1 item, ran 2 commands");
      assert.equal(await step.locator(".tool-item-label").first().innerText(), "Read the build exit code and log tail");
      const strip = step.locator(".tool-image-strip");
      const tiles = strip.locator("button");
      const lateTile = tiles.nth(2);
      const messages = page.locator("#messages");
      assert.equal(await tiles.count(), 3);
      assert.equal(await lateTile.locator("img").evaluate(img => img.naturalWidth), 0);
      assert.ok((await lateTile.boundingBox()).height >= 44);
      const geometryBefore = await strip.boundingBox();
      const scrollBefore = await messages.evaluate(el => el.scrollTop);
      finishImage();
      await lateTile.locator("img").evaluate(img => img.decode());
      assert.deepEqual(await strip.boundingBox(), geometryBefore);
      assert.equal(await messages.evaluate(el => el.scrollTop), scrollBefore);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      const shot = `${out}/transcript-${surface}-${theme}.png`;
      await page.screenshot({ path: shot });

      await tiles.first().click();
      const preview = page.locator(".image-preview-overlay");
      const next = preview.getByRole("button", { name: "Next image" });
      const previous = preview.getByRole("button", { name: "Previous image" });
      assert.equal(await preview.locator("img").getAttribute("src"), images[0]);
      if (remote) {
        const target = await next.boundingBox();
        assert.ok(target.width >= 44 && target.height >= 44);
        await next.tap();
      }
      else await page.keyboard.press("ArrowRight");
      assert.equal(await preview.locator("img").getAttribute("src"), images[1]);
      if (remote) await previous.tap();
      else await page.keyboard.press("ArrowLeft");
      assert.equal(await preview.locator("img").getAttribute("src"), images[0]);
      await page.keyboard.press("Escape");
      assert.ok(await preview.isHidden());

      await hostMsg(page, tool("late-owner", "read", "Read", { path: "/workspace/another.png" }));
      await page.evaluate(() => {
        for (let i = 1; i <= 25; i++) {
          window.dispatchEvent(new MessageEvent("message", { data: { type: "userMessage", text: `Review note ${i}.`, chips: [] } }));
        }
      });
      const anchor = page.getByText("Review note 14.", { exact: true });
      await anchor.waitFor({ state: "attached" });
      await messages.evaluate(el => {
        el.dispatchEvent(new WheelEvent("wheel", { deltaY: -120, bubbles: true }));
        el.scrollTop -= 250;
      });
      await page.locator("#messages:not(.stick-to-bottom)").waitFor({ state: "attached" });
      await anchor.evaluate(el => el.scrollIntoView({ block: "center" }));
      const anchorBefore = (await anchor.boundingBox()).y;
      await hostMsg(page, image("late-owner", images[2]));
      await page.locator(".tool-flat .tool-image-tile img").evaluate(img => img.decode());
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.ok(Math.abs((await anchor.boundingBox()).y - anchorBefore) <= 1, "A late media frame moved the reading position");
      if (remote) {
        for (const narrowWidth of [320, 360]) {
          await page.setViewportSize({ width: narrowWidth, height });
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), narrowWidth);
        }
      }
      assert.deepEqual(errors, []);
      console.log(shot);
      await page.close();
    }
  }
} finally {
  await browser.close();
}
