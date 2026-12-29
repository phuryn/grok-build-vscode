import assert from "node:assert/strict";
import { hostMsg } from "./desk-stick-to-bottom.mjs";

const settle = page => page.evaluate(() => new Promise(resolve =>
  requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))));

// Exercise actual line wrapping and range ownership. A detached node can have
// the right text and still lose the selection, and a cached height can look
// right until the old message enters the viewport.
export async function assertStreamRendering(page) {
  await page.evaluate(() => {
    document.body.classList.add("desk-rail-collapsed");
    window.__grokFontScale.set(1);
    localStorage.setItem("grok-desktop-theme", "dark");
    window.__grokRefreshDesktopTheme();
  });
  await page.setViewportSize({ width: 900, height: 800 });
  await hostMsg(page, { type: "clearMessages" });
  await hostMsg(page, { type: "promptNav", value: true });
  const messages = [];
  for (let i = 0; i < 36; i++) {
    messages.push(
      { type: "userMessage", text: "Prompt " + i, chips: [] },
      { type: "agentStart" },
      { type: "messageChunk", text: (i ? "" : "Old landmark [link](https://example.com)\n\n") +
        "A line of text that wraps across a narrow chat column. ".repeat(28) },
      { type: "agentEnd" },
    );
  }
  await hostMsg(page, { type: "historyReplay", active: true });
  await hostMsg(page, { type: "historyBatch", messages });
  await hostMsg(page, { type: "historyReplay", active: false });
  await settle(page);
  await page.evaluate(() => window.__grokHistory.expandAll());
  await settle(page);
  const old = page.locator("#messages .msg.agent .body").first();
  assert.equal(await page.locator("#messages .msg.user").count(), 36);
  assert.equal(await old.locator("a").first().getAttribute("href"), "https://example.com");
  const heights = () => page.evaluate(() => {
    const m = document.getElementById("messages");
    const body = m.querySelector(".msg.agent .body");
    return { full: m.scrollHeight, first: body.offsetHeight, width: body.offsetWidth, font: getComputedStyle(body).fontSize };
  });
  const wide = await heights();
  await page.setViewportSize({ width: 450, height: 800 });
  await settle(page);
  const narrow = await heights();
  assert.ok(narrow.full > wide.full && narrow.first > wide.first, "older replies rewrap on width change");
  await page.evaluate(() => document.body.style.setProperty("--vscode-font-size", "17px"));
  await settle(page);
  assert.ok((await heights()).first > narrow.first, "a larger font reflows old content");
  await page.evaluate(() => {
    document.body.style.removeProperty("--vscode-font-size");
    window.__grokFontScale.set(1.25);
    localStorage.setItem("grok-desktop-theme", "light");
    window.__grokRefreshDesktopTheme();
  });
  await settle(page);
  const zoomed = await heights();
  assert.ok(zoomed.first > narrow.first, "zoom reflows the first answer");
  await page.evaluate(() => {
    window.__grokFind.open();
    window.__grokFind.setQuery("Old landmark");
  });
  assert.equal(await page.evaluate(() => window.__grokFind.matchCount()), 1);
  await page.evaluate(() => window.__grokFind.close());
  await old.scrollIntoViewIfNeeded();
  await settle(page);
  assert.deepEqual(await heights(), zoomed, "revealing the first answer must not change its size");
  const top = () => old.evaluate(el => el.getBoundingClientRect().top);
  const y = await top();
  assert.ok(y < 800 && y + (await old.boundingBox()).height > 0, "the old answer entered the viewport");
  await settle(page);
  assert.ok(Math.abs((await top()) - y) < 1, "reading position remains stable");
  await page.evaluate(() => {
    localStorage.setItem("grok-desktop-theme", "dark");
    window.__grokRefreshDesktopTheme();
    window.__grokFontScale.set(1);
  });
  await page.setViewportSize({ width: 900, height: 800 });
  await settle(page);
  assert.deepEqual(await heights(), wide, "original width restores original geometry");

  await hostMsg(page, { type: "userMessage", text: "Last prompt" });
  await hostMsg(page, { type: "agentStart" });
  await hostMsg(page, { type: "messageChunk", text: "Selected words\n\n**A paragraph**\n" });
  await settle(page);
  await page.locator("#input").focus();
  await page.evaluate(() => {
    const start = [...document.querySelectorAll(".msg.agent .body")].at(-1).firstChild;
    window.getSelection().setBaseAndExtent(start, 0, start, 8);
  });
  await hostMsg(page, { type: "messageChunk", text: "The rest of the answer.\n".repeat(90) });
  await settle(page);
  const result = await page.evaluate(() => {
    const m = document.getElementById("messages");
    return [window.getSelection().toString(), document.activeElement.id,
      Math.abs(m.scrollTop + m.clientHeight - m.scrollHeight) < 2];
  });
  assert.deepEqual(result, ["Selected", "input", true]);
  await page.locator("#prompt-prev-btn").click();
  await settle(page);
  assert.equal(await page.evaluate(() => {
    const m = document.getElementById("messages");
    const pin = m.querySelector(".prompt-nav-target");
    return pin?.textContent.includes("Last prompt") &&
      Math.abs(pin.getBoundingClientRect().top - m.getBoundingClientRect().top - parseFloat(getComputedStyle(m).paddingTop)) < 2;
  }), true, "previous prompt lands at the viewport inset");
  await page.locator("#scroll-bottom-btn").click();
  await hostMsg(page, { type: "messageChunk", text: "Still writing.\n".repeat(12) });
  await settle(page);
  assert.ok(await page.evaluate(() => {
    const m = document.getElementById("messages");
    return m.classList.contains("stick-to-bottom") &&
      Math.abs(m.scrollTop + m.clientHeight - m.scrollHeight) < 2;
  }), "jump to bottom follows the next chunk");

  await hostMsg(page, { type: "messageChunk", text: "\n$$x^2$$\n\n```mermaid\ngraph TD\nA-->B\n```" });
  await hostMsg(page, { type: "agentEnd" });
  await page.locator(".math-export svg").first().waitFor({ state: "attached" });
  await page.locator(".mermaid-block[data-mermaid-state=done] svg").first().waitFor({ state: "attached" });
}
