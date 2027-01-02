// Render both steps at desktop, VS Code sidebar and phone widths with no host or network.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { checkOptionCentres } from "./setup-option-centres.mjs";

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const messagesMarkup = /<main id="messages" class="messages">[\s\S]*?<\/main>/;
const welcomeMark = Buffer.from(read("resources/grok-icon.svg")).toString("base64");
const messages = read("src/sidebar.ts").match(messagesMarkup)[0]
  .replace('${resourceUri("grok-icon.svg")}', `data:image/svg+xml;base64,${welcomeMark}`)
  .replace('${isCloudEnvironment() ? "AFK Pilot Cloud" : "AFK Pilot"}', "AFK Pilot");
const body = read("test/webview-harness.ts").match(/export const BODY = `([\s\S]*?)`;/)[1]
  .replace(messagesMarkup, () => messages);
// The desktop palette is shared with the phone shell. Keep the fixture on the
// product's tokens and use real touch emulation with the mobile viewport.
const themeCss = read("src/desktop/electron-webview.ts").match(/export const DESKTOP_THEME_CSS = `([\s\S]*?)`;/)[1];
// Inline CSS needs the file's BOM removed so the first :root rule still matches.
// The Files stylesheet also sets the live changed-file row's touch height.
const css = ["media/chat.css", "media/file-panel.css"].map(file => read(file).replace(/^\uFEFF/, "")).join("\n");
const js = ["webview-helpers", "settings", "syntax-highlight", "file-panel", "chat"]
  .map((name) => read(`media/${name}.js`));
const out = mkdtempSync(join(tmpdir(), "gbv-chat-setup-screens-"));
const reassurance = "Not sure? Don't worry, you can change this anytime in Settings.";
console.log(`First-chat setup captures: ${out}`);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  for (const theme of ["light", "dark"]) {
    for (const [width, surface] of [[1280, "desktop"], [300, "sidebar"], [480, "sidebar"], [390, "phone"], [360, "phone"], [320, "phone"]]) {
      const phone = surface === "phone";
      const height = width === 390 ? 760 : 800;
      const context = await browser.newContext({
        viewport: { width, height }, isMobile: phone, hasTouch: phone, colorScheme: theme, offline: true,
      });
      try {
        await context.route("**/*", (route) => route.abort());
        const page = await context.newPage();
        await page.setContent(`<!doctype html><html data-theme="${theme}"><head>
          <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
          <style>${css}\n${themeCss}</style></head>
          <body class="${surface === "desktop" ? "desk" : ""} vscode-${theme}">${body}</body></html>`);
        await page.evaluate((surface) => {
          window.grokRemoteClient = surface === "phone";
          window.grokDesktopShell = surface === "desktop";
          window.posted = [];
          window.acquireVsCodeApi = () => ({ getState() {}, setState() {}, postMessage: (msg) => window.posted.push(msg) });
        }, surface);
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
        const purpose = card.locator(".chat-setup-purpose");
        const detail = card.locator(".chat-setup-detail");
        const note = card.locator("#chat-setup-required");
        const draft = page.locator("#input");
        const send = page.locator("#send-btn");
        const action = card.locator(".chat-setup-action");
        const back = card.getByRole("button", { name: "Back" });
        const footerNote = card.locator(".chat-setup-footer .question-option-desc");
        const activate = (locator) => phone ? locator.tap() : locator.click();
        const label = (value) => card.locator(`label:has(input[value="${value}"])`);
        const focusId = () => page.evaluate(() => document.activeElement.id);
        const checkPurposeStep = async (total) => {
          assert.equal(await purpose.locator("legend").innerText(), `Step 1 of ${total}: How will you use AFK Pilot?`);
          assert.equal(await detail.isVisible(), false);
          assert.ok(await card.getByRole("group", { name: "How will you use AFK Pilot?", exact: true }).isVisible());
          assert.equal(await action.innerText(), total === 1 ? "Done" : "Next");
        };
        const checkLayout = async (step) => {
          const scene = `${width} ${theme} step ${step}`;
          assert.equal(await footerNote.innerText(), reassurance, `${scene}: reassurance copy`);
          const box = await card.evaluate((card) => {
            const step = card.querySelector("fieldset:not([hidden])");
            const options = step.querySelector(".question-options");
            const rows = [...options.children];
            const column = options.getBoundingClientRect();
            const rects = rows.map((row) => row.getBoundingClientRect());
            const fits = (el) => el.scrollWidth <= el.clientWidth + 1;
            const textRects = (el) => {
              const range = document.createRange();
              range.selectNodeContents(el);
              return [...range.getClientRects()];
            };
            const recommended = step.querySelector(".chat-setup-recommended");
            const recommendation = textRects(recommended);
            const label = textRects(recommended.parentElement.firstChild);
            const previewNodes = [...step.querySelectorAll(".chat-setup-sample *")]
              .filter((el) => el instanceof HTMLElement && el.clientWidth && getComputedStyle(el).display !== "inline");
            const slot = step.querySelector(".chat-setup-preview");
            const visible = [...step.querySelectorAll(".chat-setup-sample")].filter(el => getComputedStyle(el).visibility === "visible");
            const previewBelowChoices = slot && slot.getBoundingClientRect().top >= rects.at(-1).bottom &&
              visible[0]?.getBoundingClientRect().top === slot.getBoundingClientRect().top &&
              getComputedStyle(slot).backgroundColor === "rgba(0, 0, 0, 0)";
            const viewport = document.getElementById("messages").getBoundingClientRect();
            const titleVisible = step.querySelector("legend").getBoundingClientRect().top >= viewport.top;
            const allVisible = titleVisible && card.getBoundingClientRect().bottom <= viewport.bottom + 1;
            // On touch the footer follows the last choice, so a long step scrolls to it.
            if (matchMedia("(pointer: coarse)").matches) card.querySelector(".chat-setup-footer").scrollIntoView({ block: "nearest" });
            const controls = [...card.querySelectorAll(".chat-setup-footer button:not([hidden])")];
            const note = card.querySelector(".chat-setup-footer .question-option-desc");
            const noteBox = note.getBoundingClientRect();
            const noteLines = textRects(note);
            return {
              fits: fits(card) && fits(options) && rows.every(fits)
                && document.documentElement.scrollWidth === document.documentElement.clientWidth,
              stacked: rects.every((rect, i) => Math.abs(rect.left - column.left) < 1
                && Math.abs(rect.right - column.right) < 1 && (!i || rect.top >= rects[i - 1].bottom)),
              rows: rows.length,
              allVisible,
              border: getComputedStyle(card).borderWidth,
              plain: rows.every(row => getComputedStyle(row).borderWidth === "0px"
                && (matchMedia("(hover: hover)").matches || getComputedStyle(row).backgroundColor === "rgba(0, 0, 0, 0)")),
              previews: visible.length,
              previewBelowChoices,
              clippedPreview: previewNodes.find((el) => !fits(el))?.className,
              recommendationOnOneLine: recommendation.length === 1 && label.length === 1
                && recommendation[0].top === label[0].top,
              recommendationWeight: getComputedStyle(recommended).fontWeight === getComputedStyle(recommended.parentElement).fontWeight,
              targets: [...rects, ...controls.map((button) => button.getBoundingClientRect())].map((rect) => rect.height),
              titleVisible,
              reassuranceFits: noteLines.length > 0 && noteBox.right <= controls[0].getBoundingClientRect().left
                && noteLines.every((rect) => rect.left >= noteBox.left && rect.right <= noteBox.right + 1
                  && rect.top >= viewport.top && rect.bottom <= viewport.bottom),
              controlsVisible: controls.every((button) => {
                const rect = button.getBoundingClientRect();
                return rect.width > 0 && rect.top >= viewport.top && rect.bottom <= viewport.bottom
                  && document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === button;
              }),
            };
          });
          assert.ok(box.fits && box.stacked, `${scene}: options overflow or do not fill a single column`);
          assert.equal(box.rows, step === 1 ? 3 : 2, `${scene}: option count`);
          assert.ok(box.plain, `${scene}: choice boxes`);
          assert.equal(box.border, phone ? "0px" : "1px", `${scene}: setup container`);
          assert.equal(box.previews, step === 1 ? 0 : 1, `${scene}: visible preview count`);
          if (step === 2) assert.ok(box.previewBelowChoices, `${scene}: the sample starts below the choices in a clear slot`);
          if (width === 390 && step === 2) assert.ok(box.allVisible, `${scene}: scrolling needed at 390 × 760`);
          assert.equal(box.clippedPreview, undefined, `${scene}: preview content overflows`);
          assert.ok(box.recommendationWeight && box.recommendationOnOneLine,
            `${scene}: Recommended must fit and match the label weight`);
          assert.ok(box.reassuranceFits, `${scene}: the reassurance line is clipped or overlaps an action`);
          assert.ok(box.controlsVisible, `${scene}: an action is out of view or covered`);
          if (step === 2) assert.ok(box.titleVisible, `${scene}: the focused detail heading is out of view`);
          if (phone) assert.ok(box.targets.every((height) => height >= 44), `${scene}: a touch target is shorter than 44 px`);
        };

        await note.waitFor({ state: "visible" });
        await checkPurposeStep(2);
        assert.equal(await note.innerText(), "Choose a purpose before sending.");
        assert.equal(await note.evaluate((note) => {
          const text = document.createRange();
          text.selectNodeContents(note);
          return text.getClientRects().length;
        }), 1, `${width} ${theme}: the required line wraps`);
        assert.equal(await card.locator('input[name="chat-setup-purpose"]:checked').count(), 0);
        assert.equal(await card.locator("#chat-setup-coding").innerText(), "Coding (Recommended)");
        assert.ok(await action.isDisabled());
        await checkLayout(1);
        assert.equal(await card.evaluate((card) => {
          const sizes = new Set();
          const text = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
          while (text.nextNode()) {
            const el = text.currentNode.parentElement;
            if (text.currentNode.data.trim() && el.getClientRects().length) sizes.add(getComputedStyle(el).fontSize);
          }
          return sizes.size;
        }), 2, `${width} ${theme}: the first step uses one main and one secondary text size`);
        await page.screenshot({ path: join(out, `${width}-${theme}-step-1.png`) });
        await checkOptionCentres(card);

        if (phone) {
          // A phone keyboard leaves little room: the footer must follow the choices, not cover them.
          await page.setViewportSize({ width, height: 450 });
          await page.waitForFunction(() => document.getElementById("messages").classList.contains("is-short"));
          assert.ok(await card.evaluate((card) => {
            const last = [...card.querySelectorAll(".chat-setup-purpose .question-option")].at(-1).getBoundingClientRect();
            return card.querySelector(".chat-setup-footer").getBoundingClientRect().top >= last.bottom;
          }), `${width} ${theme}: the footer covers a choice while the keyboard is open`);
          await page.screenshot({ path: join(out, `${width}-${theme}-keyboard.png`) });
          await page.setViewportSize({ width, height });
          await page.waitForFunction(() => !document.getElementById("messages").classList.contains("is-short"));
        }

        await draft.fill("Write a test for this project.");
        await activate(send);
        assert.equal(await draft.inputValue(), "Write a test for this project.");
        assert.equal(await page.evaluate(() => window.posted.filter(({ type }) => type === "send").length), 0);
        const knowledge = card.getByRole("radio", { name: "Knowledge work" });
        if (surface === "sidebar") await knowledge.press("Space");
        else await activate(label("knowledge"));
        await checkPurposeStep(1);
        await checkLayout(1);
        if (width === 320) await page.screenshot({ path: join(out, `${width}-${theme}-knowledge.png`) });

        if (surface === "sidebar") {
          for (const value of ["coding", "worktrees", "knowledge", "coding"]) {
            await page.keyboard.press("ArrowDown");
            const picked = purpose.locator(`input[value="${value}"]`);
            assert.ok(await picked.isChecked());
            assert.ok(await picked.evaluate((el) => document.activeElement === el));
            await checkPurposeStep(value === "knowledge" ? 1 : 2);
          }
          await page.keyboard.press("Tab");
          assert.ok(await action.evaluate((el) => document.activeElement === el));
          await page.keyboard.press("Enter");
        } else {
          await activate(label("coding"));
          await checkPurposeStep(2);
          await activate(action);
        }

        assert.equal(await purpose.isVisible(), false);
        assert.equal(await detail.locator("legend").innerText(), "Step 2 of 2: How much detail?");
        assert.equal(await focusId(), "chat-setup-detail-title");
        assert.equal(await action.innerText(), "Done");
        assert.equal(await card.locator("#chat-setup-summary").innerText(), "Summary (Recommended)");
        assert.equal(await card.locator('input[value="summary"]').isChecked(), true);
        await checkLayout(2);
        await page.screenshot({ path: join(out, `${width}-${theme}-step-2.png`) });
        await checkOptionCentres(card);
        const layout = () => card.evaluate(card =>
          [...card.querySelectorAll(".chat-setup-detail .question-option, .chat-setup-preview, .chat-setup-footer")]
            .map(el => el.getBoundingClientRect().toJSON()));
        const summary = await layout();
        await activate(label("everything"));
        assert.deepEqual(await layout(), summary, "Picking Everything moved the choices, sample or footer");
        const diff = card.locator(".chat-setup-preview .tool-diff-region");
        assert.ok(await diff.isVisible(), "Everything shows the edit");
        await checkLayout(2);
        await page.screenshot({ path: join(out, `${width}-${theme}-everything.png`) });
        await activate(label("summary"));
        assert.deepEqual(await layout(), summary, "Picking Summary moved the choices, sample or footer");
        assert.ok(await diff.isHidden(), "Summary leaves the edit collapsed");
        if (phone) {
          // The phone page keeps space under the chat for its message box. A pinned
          // footer floated above that space, over the choices.
          const overlap = await card.evaluate((card) => {
            const messages = document.getElementById("messages");
            messages.style.paddingBottom = "150px";
            messages.scrollTop = 0;
            const choices = [...card.querySelectorAll(".question-option")].filter((el) => el.offsetParent);
            const top = card.querySelector(".chat-setup-footer").getBoundingClientRect().top;
            const last = choices.at(-1).getBoundingClientRect().bottom;
            messages.style.paddingBottom = "";
            return last - top;
          });
          assert.ok(overlap <= 0, `${width} ${theme}: the footer covers the choices by ${overlap}px`);
        }
        if (width === 320) {
          await page.setViewportSize({ width, height: 568 });
          await checkLayout(2);
        }

        await activate(label("everything"));
        await activate(back);
        const coding = purpose.locator('input[value="coding"]');
        assert.ok(await coding.isChecked());
        assert.ok(await coding.evaluate((el) => document.activeElement === el));
        if (width === 320) await checkLayout(1);
        await activate(action);
        assert.ok(await detail.locator('input[value="everything"]').isChecked());
        if (width === 320) await checkLayout(2);
        await activate(send);
        const messages = await page.evaluate(() => window.posted.filter(({ type }) =>
          ["chatSetupActivity", "completeChatSetup", "send"].includes(type)));
        assert.deepEqual(messages.map(({ type, activity }) => activity ?? type), ["shown", "send_held", "completeChatSetup", "send"]);
        assert.deepEqual(messages[2], {
          type: "completeChatSetup", reason: "sent", purpose: "coding", detail: "everything",
          purposeChanged: false, detailChanged: true, ...(phone ? { applyHostPreferences: true } : {}),
        });
        assert.equal(messages[3].text, "Write a test for this project.");
        // The same app purpose can be changed later from Add on non-rail clients.
        // Read rendered text so CSS capitals can't pass on sentence-case strings.
        const checkHeadings = async (menu, expected) => {
          const headings = page.locator(`${menu} .popover-section:visible`);
          assert.ok((await headings.allInnerTexts()).includes(expected), `${menu}: expected ${expected}`);
          assert.ok(await headings.evaluateAll(rows => rows.every(el => {
            const style = getComputedStyle(el);
            return style.textTransform === "none" && style.fontWeight === "400"
              && style.fontSize === style.getPropertyValue("--rail-meta-font-size").trim()
              && style.borderTopWidth === "0px"
              && (!el.previousElementSibling || parseFloat(style.marginTop) > 0);
          })), `${menu}: headings use secondary text and spacing`);
        };
        if (!phone) {
          await page.locator("#add-btn").click();
          await checkHeadings("#add-popover", "Use this app for");
          await page.keyboard.press("Escape");
        }
        await page.evaluate(() => {
          for (const data of [
            { type: "contextUsage", used: 100, window: 10000 },
            { type: "subscriptionUsage", windows: [] },
          ]) window.dispatchEvent(new MessageEvent("message", { data }));
        });
        await page.locator("#donut").click();
        await checkHeadings("#context-popover", "Subscription usage · account");
        if (surface === "sidebar" && width === 300) {
          await page.locator("#donut").click();
          await page.locator("#context-popover").waitFor({ state: "hidden", timeout: 5000 });
          await page.setViewportSize({ width: 320, height });
          await page.evaluate(() => {
            const projects = ["Atlas Notebook", "Maple Studio", "Paper Bridge", "Lantern Garden", "Cedar Workshop"]
              .map((name, i) => ({ id: "p" + i, name, path: "/work/" + name, chats: 5 - i, days: 2, last: Date.now(), byProvider: { grok: 5 - i } }));
            for (const data of [
              { type: "clearMessages" }, { type: "setBusy", value: false }, { type: "chatSetupComplete" },
              { type: "projectImportOffer", offer: { id: "inline", mode: "first", reviewing: true, projects } },
            ]) window.dispatchEvent(new MessageEvent("message", { data }));
          });
          const review = page.locator("#project-import");
          await review.waitFor({ timeout: 5000 });
          assert.ok(await review.evaluate(card => {
            const choices = card.querySelectorAll(".question-option");
            const footer = card.querySelector(".chat-setup-footer").getBoundingClientRect();
            const path = card.querySelector(".project-import-path");
            return choices.length === 5 && choices[4].getBoundingClientRect().bottom <= footer.top &&
              getComputedStyle(path).color === getComputedStyle(choices[0]).color;
          }), "Inline import leaves every path readable above the actions");
          await review.locator(".project-import-add").scrollIntoViewIfNeeded();
          await review.locator(".project-import-add").click({ trial: true, timeout: 5000 });
        }
        console.log(`${width} ${theme}: setup layout and send passed`);
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
}
