// Run after npm run compile. Pass a browser channel to use an installed Chromium.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { chromium } from "playwright";
import { GrokSidebar } from "../out/sidebar.js";
import { IdleHistory } from "../out/idle-history.js";
import { Session } from "../out/session.js";
import { bracketRemoteSnapshot, transformHostMsgForRemote } from "../out/remote-policy.js";
import { Uri } from "../out/host.js";
import { DESKTOP_THEME_CSS } from "../out/desktop/electron-webview.js";
import { hostMsg } from "../scripts/desk-stick-to-bottom.mjs";

const out = resolve(process.argv[2] || ".screens");
const idleOnly = process.argv.includes("--idle");
const channel = process.argv[3] === "--idle" ? undefined : process.argv[3];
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
const backgroundCommand = (toolCallId, status, elapsedMs, fields = {}) => ({ toolCallId, status, elapsedMs, ...fields });

async function captureBackgroundCommands(page, surface, theme, width, height) {
  const phone = surface === "phone";
  const post = frame => hostMsg(page, frame);
  const snapshot = commands => post({ type: "backgroundCommands", commands });
  const strip = page.locator(".composer > .workflow-pin");
  const summary = strip.locator(".workflow-pin-summary");
  const count = summary.locator(".delegation-kind");
  await post({ type: "clearMessages" });
  await post({ type: "sessionName", sessionId: "fixture", name: "Check the release build", repoLabel: "Example project" });
  await post({ type: "userMessage", text: "Run the checks and keep the development server running.", chips: [] });
  await post({ type: "agentStart" });
  await post(command("server", "npm run dev", "Keep the development server running"));
  const server = backgroundCommand("server", "running", 682000, { stopToken: "fixture-stop" });
  await snapshot([server]);
  await post({ type: "messageChunk", text: "The server is ready. I’ll check the build and tests." });
  await post({ type: "agentEnd" });
  await post(command("build", "npm run build", "Build the release"));
  await post(command("tests", "npm test", "Run the smoke checks"));
  const build = backgroundCommand("build", "running", 35000);
  const tests = backgroundCommand("tests", "running", 12000);
  await snapshot([tests, build, server]);
  await post({ type: "messageChunk", text: "The checks are running in the background." });
  await post({ type: "agentEnd" });
  assert.equal(await page.locator(".background-command-marker").count(), 0);
  assert.equal(await count.innerText(), "3 running");
  assert.equal(await summary.getAttribute("aria-expanded"), "false");
  assert.match(await summary.innerText(), /Keep the development server running/);
  assert.equal(await page.locator(".tool-group-label").innerText(), "2 commands");
  const touchBox = await summary.boundingBox();
  if (phone) assert.ok(touchBox.height >= 44 && touchBox.width >= 44);
  const header = page.locator(".top-bar");
  const headerControls = await header.locator("button:visible").all();
  for (const w of phone ? [320, 360, 390] : [width]) {
    await page.setViewportSize({ width: w, height });
    const headerBox = await header.boundingBox();
    assert.ok(headerBox);
    for (const control of headerControls) {
      const box = await control.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= w + 1, `Header control crosses ${w}px`);
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), w);
  }
  await summary.click();
  assert.equal(await strip.locator(".workflow-pin-task:visible").count(), 3);
  for (const w of phone ? [320, 360, 390] : [width]) {
    await page.setViewportSize({ width: w, height });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), w);
    for (const control of await strip.locator(".workflow-pin-task button:visible").all()) {
      const box = await control.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= w + 1);
      if (phone) assert.ok(box.width >= 44 && box.height >= 44);
    }
    for (const name of await strip.locator(".workflow-pin-jump").all()) {
      assert.ok(await name.evaluate(el => getComputedStyle(el).whiteSpace === "normal" && el.scrollWidth <= el.clientWidth + 1));
    }
  }
  await strip.getByRole("button", { name: "Run the smoke checks", exact: true }).click();
  assert.match(await page.locator(":focus").innerText(), /Run the smoke checks/);
  await page.screenshot({ path: `${out}/background-three-${surface}-${theme}.png` });

  await snapshot([
    { ...tests, status: "failed", exitCode: 1 },
    { ...build, status: "finished", exitCode: 0 },
    server,
  ]);
  await post({ type: "agentStart" });
  await post({ type: "messageChunk", text: "The build finished. A smoke check failed with exit code 1." });
  await post({ type: "agentEnd" });
  assert.equal(await count.innerText(), "1 running");
  assert.equal(await page.locator(".tool-group-label").innerText(), "Ran 2 commands (1 failed)");
  const states = await page.locator(".background-command-state").allInnerTexts();
  assert.equal(states.length, 3);
  assert.deepEqual(states, ["Running in background · live below", "Finished · exit 0 · 35s", "Failed · exit 1 · 12s"]);
  const stop = strip.getByRole("button", { name: "Stop", exact: true });
  assert.equal(await stop.count(), 1);
  if (phone) {
    const box = await stop.boundingBox();
    assert.ok(box.height >= 44 && box.width >= 44);
  }
  await page.screenshot({ path: `${out}/background-one-${surface}-${theme}.png` });
  await post({ type: "clearMessages" });
  assert.equal(await strip.count(), 0);

  // The live workflow row shares the card with a command. An unbroken long
  // title must wrap inside its column, leaving the dots and clock reachable.
  const longName = "Review-" + "long-workflow-name-".repeat(12);
  await post({ type: "runProgress", update: { id: "review", kind: "workflow", title: longName,
    phase: "running", elapsedMs: 125000, displayName: "release-review", controlsAvailable: false,
    phases: [{ title: "Inspect", state: "active" }, { title: "Report", state: "pending" }] } });
  await snapshot([{ ...server, purpose: "Keep the development server running" }]);
  assert.equal(await count.innerText(), "2 running");
  await summary.click();
  const workflow = strip.locator(".workflow-pin-run");
  const name = workflow.locator(".delegation-name");
  for (const w of phone ? [320, 360, 390] : [width]) {
    await page.setViewportSize({ width: w, height });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), w);
    assert.equal(await name.textContent(), longName);
    assert.ok(await name.evaluate(el => getComputedStyle(el).whiteSpace === "normal" && el.scrollWidth <= el.clientWidth + 1));
    const header = await workflow.locator(".workflow-pin-toggle").boundingBox();
    assert.ok(header.x >= 0 && header.x + header.width <= w + 1);
    if (phone) assert.ok(header.height >= 44);
  }
  await workflow.locator(".workflow-pin-toggle").click();
  assert.equal(await workflow.locator(".workflow-phase:visible").count(), 2);
  await post({ type: "runProgress", update: { id: "review", kind: "workflow", title: longName,
    phase: "user_paused", elapsedMs: 125000, displayName: "release-review", controlsAvailable: false,
    phases: [{ title: "Inspect", state: "active" }, { title: "Report", state: "pending" }] } });
  assert.equal(await count.innerText(), "1 running · 1 paused");
  assert.equal(await workflow.locator(".delegation-status").innerText(), "paused");
  assert.ok(await workflow.locator(".delegation-time").isHidden());
  await page.screenshot({ path: `${out}/background-paused-${surface}-${theme}.png` });
  await post({ type: "clearMessages" });
  assert.equal(await strip.count(), 0);
  console.log(`${out}/background-{one,three}-${surface}-${theme}.png`);
}

async function captureStageOne(page, surface, theme, width, height) {
  const phone = surface === "phone";
  const post = frame => hostMsg(page, frame);
  const captureWidth = phone ? 412 : width;
  await page.setViewportSize({ width: captureWidth, height });
  await post({ type: "clearMessages" });
  await post({ type: "initialState", appPurpose: "coding",
    capabilities: { remoteRewind: true, rewindConfirmation: true, rewindKeepFiles: true } });
  await post({ type: "session", sessionId: "rewind-fixture", provider: "grok", currentModelId: "grok-build",
    models: [{ modelId: "grok-build", name: "Grok Build" }] });
  await post({ type: "sessionName", sessionId: "rewind-fixture", name: "Dark mode toggle", cwd: "/example" });
  await post({ type: "providerState", providers: [{ id: "grok", connected: true }] });
  await post({ type: "modeChanged", modeId: "agent", modes: [{ id: "agent", name: "Agent" }] });
  for (const [prompt, reply] of [
    ["Add a dark mode toggle to the settings page.", "Added a Theme switch to Settings → Appearance. It follows the system setting until you change it."],
    ["Make the toggle remember the choice.", "Done. The settings page restores the selected theme on reopen."],
  ]) {
    await post({ type: "userMessage", text: prompt });
    await post({ type: "agentStart" });
    await post({ type: "messageChunk", text: reply });
    await post({ type: "agentEnd" });
  }
  const dialog = page.locator(".confirm-panel");
  const keep = dialog.getByRole("button", { name: "Keep files", exact: true });
  const undo = dialog.getByRole("button", { name: "Undo files", exact: true });
  const cancel = dialog.getByRole("button", { name: "Cancel", exact: true });
  // Older prompts reveal their actions on hover, tap or keyboard focus.
  const rewind = page.locator(".msg-rewind-btn:not([hidden])");
  await rewind.focus();
  await rewind.click();
  assert.equal(await dialog.locator(".confirm-body").innerText(),
    "This also removes one later turn. The prompt returns to the composer. Grok can also undo the file changes it made after that point.");
  assert.ok(await keep.evaluate(el => document.activeElement === el && el.classList.contains("confirm-primary") && getComputedStyle(el).outlineStyle !== "none"));
  assert.ok(await undo.evaluate(el => el.classList.contains("confirm-danger")));
  const buttons = [cancel, undo, keep];
  const boxes = await Promise.all(buttons.map(b => b.boundingBox()));
  assert.ok(boxes.every(box => Math.abs(box.y - boxes[0].y) <= 1));
  if (phone) {
    assert.ok(boxes.every(box => box.height >= 44 && box.x >= 0 && box.x + box.width <= captureWidth));
    await page.setViewportSize({ width: 320, height });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    for (const button of buttons) {
      const box = await button.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= 320 && box.height >= 44);
    }
    await page.setViewportSize({ width: captureWidth, height });
  }
  await page.screenshot({ path: `${out}/rewind-${surface}-${theme}.png` });
  await page.keyboard.press("Enter");
  assert.equal(await dialog.count(), 0);
  assert.equal(await page.evaluate(() => window.__stageOnePosted.filter(m => m.type === "rewindSession").at(-1)?.keepFiles), true);

  await page.locator(".msg-edit-btn:not([hidden])").click();
  assert.ok(await keep.evaluate(el => document.activeElement === el));
  await page.screenshot({ path: `${out}/edit-${surface}-${theme}.png` });
  await undo.click();
  assert.equal(await page.evaluate(() => window.__stageOnePosted.filter(m => m.type === "editLastMessage").at(-1)?.keepFiles), false);

  await post({ type: "clearMessages" });
  await post({ type: "session", sessionId: "codex-fixture", provider: "codex", currentModelId: "gpt-6.2-sol",
    models: [{ modelId: "gpt-6.2-sol", name: "6.2 Sol" }] });
  await post({ type: "sessionName", sessionId: "codex-fixture", name: "Background test", cwd: "/example", turnForkSupported: true });
  await post({ type: "providerState", providers: [{ id: "codex", connected: true }] });
  await post({ type: "modeChanged", modeId: "agent", modes: [{ id: "agent", name: "Agent" }] });
  await post({ type: "userMessage", text: "Run the background test and report its outcome." });
  await post({ type: "agentStart" });
  for (const [agentMessageId, text] of [
    ["commentary", "The timer has logged six ticks "], ["commentary", "and is halfway through."],
    ["final", "Background test passed. "], ["final", "The timer logged all 12 ticks and exited successfully."],
  ]) await post({ type: "messageChunk", text, agentMessageId });
  await post({ type: "agentEnd", forkPoint: "final" });
  const blocks = page.locator(".msg.agent .body");
  assert.deepEqual(await blocks.allInnerTexts(), ["The timer has logged six ticks and is halfway through.",
    "Background test passed. The timer logged all 12 ticks and exited successfully."]);
  const [first, second] = await Promise.all([blocks.nth(0).boundingBox(), blocks.nth(1).boundingBox()]);
  assert.ok(second.y > first.y + first.height);
  await page.screenshot({ path: `${out}/agent-messages-${surface}-${theme}.png` });
  console.log(`Stage 1 dialog and agent blocks checked at ${surface} ${captureWidth}px, ${theme}`);
}

async function captureStageThree(page, surface, theme, width, height) {
  const phone = surface === "phone";
  const post = frame => hostMsg(page, frame);
  await post({ type: "clearMessages" });
  await post({ type: "initialState", appPurpose: "coding", steerByDefault: false,
    capabilities: { remoteSteering: true, queueSendChips: true, ...(phone ? { queueSubmit: true } : {}) } });
  await post({ type: "session", sessionId: "claude-fixture", provider: "claude", currentModelId: "opus",
    models: [{ modelId: "opus", name: "Opus" }] });
  await post({ type: "providerState", providers: [{ id: "claude", connected: true }] });
  await post({ type: "sessionName", sessionId: "claude-fixture", name: "Review the release", cwd: "/example" });
  await post({ type: "steeringState", supported: true, provider: "claude" });
  await post({ type: "userMessage", text: "Check the release procedure and testing docs.", chips: [] });
  await post({ type: "agentStart" });
  await post({ type: "setAllToolDetails", open: false });
  await post(command("procedure", "cat CLAUDE.md", "Read the release procedure"));
  const running = command("headings", "rg '^#' TESTS.md", "List headings of the testing docs");
  running.call.status = "in_progress";
  await post(running);
  const group = page.locator(".tool-group.in-progress");
  const label = group.locator(".tool-group-label");
  assert.equal(await label.innerText(), running.call.rawInput.description);
  assert.ok(await group.locator(".tool-group-body").isHidden());
  await page.screenshot({ path: `${out}/command-header-collapsed-${surface}-${theme}.png` });
  await post({ type: "setAllToolDetails", open: true });
  assert.equal(await group.locator(".tool-item-label").last().innerText(), await label.innerText());
  await page.screenshot({ path: `${out}/command-header-expanded-${surface}-${theme}.png` });

  const long = "Read the release notes " + "and check every documented test ".repeat(12) + "before publishing";
  await post({ type: "toolCallUpdate", call: { toolCallId: "headings", rawInput: { ...running.call.rawInput, description: long } } });
  assert.equal(await label.innerText(), await group.locator(".tool-item-label").last().innerText());
  for (const w of phone ? [320, 360, 390] : [width]) {
    await page.setViewportSize({ width: w, height });
    const header = group.locator(".tool-group-header");
    const geometry = await header.evaluate(el => {
      const bounds = node => { const r = node.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width }; };
      const title = el.querySelector(".tool-group-running-title");
      return { header: bounds(el), title: bounds(title), dots: bounds(el.querySelector(".tool-dots")),
        chevron: bounds(el.querySelector(".tool-chevron")), whiteSpace: getComputedStyle(title).whiteSpace,
        scrollWidth: document.documentElement.scrollWidth };
    });
    assert.ok(geometry.dots.width > 0 && geometry.chevron.width > 0);
    assert.ok(geometry.title.right <= geometry.dots.left + 1);
    assert.ok(geometry.dots.right <= geometry.chevron.left + 1 && geometry.chevron.right <= geometry.header.right + 1);
    assert.equal(geometry.whiteSpace, "nowrap");
    assert.equal(geometry.scrollWidth, w);
  }
  await page.setViewportSize({ width, height });
  await post({ type: "toolCallUpdate", call: { toolCallId: "headings", rawInput: running.call.rawInput } });
  const queue = { type: "queuedSends", queueId: "fixture-queue-revision", items: ["Please check the integration tests too."],
    queued: [{ text: "Please check the integration tests too.", id: "fixture-contribution", admitted: true }] };
  await post(queue);
  const steer = page.locator(".queued-steer");
  if (phone) {
    await steer.scrollIntoViewIfNeeded();
    const box = await steer.boundingBox();
    assert.ok(box.height >= 44);
    const cdp = await page.context().newCDPSession(page);
    try {
      // Real Chromium pointer capture, with a host snapshot between down/up.
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
      await post(queue);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } finally { await cdp.detach(); }
  } else await steer.click();
  assert.equal(await page.evaluate(() => window.__stageOnePosted.filter(m => m.type === "steerQueued" || m.type === "steerSend").length), 1);
  await post({ type: "questionRequest", req: { id: 8, questions: [{ question: "Which test suite should I run first?", multiSelect: false,
    options: [{ label: "Unit tests", description: "Run the quick checks" }, { label: "Integration tests", description: "Start the extension host" }] }] } });
  await post({ type: "hostNotice", level: "warning", text: "Answer Claude's question above. Your message stays queued until the turn ends." });
  assert.equal(await page.locator(".plan-notice").last().innerText(), "Answer Claude's question above. Your message stays queued until the turn ends.");
  assert.equal(await page.locator(".queued-text").innerText(), queue.items[0]);
  await page.screenshot({ path: `${out}/steer-refused-${surface}-${theme}.png` });
  console.log(`Stage 3 running command header and queued Steer checked at ${surface} ${width}px, ${theme}`);
}

await mkdir(out, { recursive: true });
async function captureLiveCommandOutput(page, surface, theme, width, height) {
  const phone = surface === "phone";
  const post = frame => hostMsg(page, frame);
  const ticks = count => Array.from({ length: count }, (_, n) => `PROBE_TICK_${n + 1}\n`).join("");
  for (const provider of ["grok", "codex", "muse", "claude"]) {
    await post({ type: "clearMessages" });
    await post({ type: "providerState", providers: [{ id: provider, connected: true }] });
    const modelName = { grok: "Grok Build", codex: "GPT-6.2 Sol", muse: "Muse Wonder", claude: "Claude Code" }[provider];
    await post({ type: "session", sessionId: `live-${provider}`, provider, currentModelId: provider,
      models: [{ modelId: provider, name: modelName }] });
    await post({ type: "sessionName", sessionId: `live-${provider}`, name: "Watch a command", repoLabel: "Scratch project" });
    await post({ type: "userMessage", text: "Run the ticker for twenty seconds." });
    await post({ type: "agentStart" });
    await post({ type: "setAllToolDetails", open: false });
    const id = `ticker-${provider}`;
    const running = command(id, "node ticker.cjs 10 2000", "Print one line every two seconds");
    running.call.status = "in_progress";
    await post(running);
    const live = (seq, count) => post({ type: "liveCommandOutput", toolCallId: id, seq, output: ticks(count) });
    if (provider !== "claude") await live(1, 2);
    assert.equal(await page.locator(".cmd-out-live").count(), 0);
    const group = page.locator(".tool-group.in-progress");
    await group.locator(".tool-group-header").click();
    assert.equal(await group.locator(".tool-group-label").innerText(), "Print one line every two seconds");
    const pre = page.locator(".cmd-out-live pre");
    if (provider === "claude") assert.equal(await pre.count(), 0);
    else assert.equal(await pre.textContent(), ticks(2));
    await page.screenshot({ path: `${out}/live-output-${provider}-${surface}-${theme}-05s.png` });
    if (provider !== "claude") {
      await live(2, 7);
      assert.equal(await pre.textContent(), ticks(7));
      assert.ok(await pre.evaluate(el => el.scrollTop > 0 && el.scrollHeight - el.clientHeight - el.scrollTop <= 2));
      await page.screenshot({ path: `${out}/live-output-${provider}-${surface}-${theme}-15s.png` });
      // Scrolling inside OUT keeps the reader's place when more output arrives.
      await pre.evaluate(el => { el.scrollTop = 0; el.dispatchEvent(new Event("scroll")); });
      await live(3, 10);
      assert.equal(await pre.evaluate(el => el.scrollTop), 0);
      for (const w of phone ? [320, 360, 390] : [width]) {
        await page.setViewportSize({ width: w, height });
        const box = await pre.boundingBox();
        assert.ok(box && box.x >= 0 && box.x + box.width <= w + 1);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), w);
      }
      if (phone) {
        await page.setViewportSize({ width: 320, height });
        await page.screenshot({ path: `${out}/live-output-${provider}-${theme}-320.png` });
      }
    } else await page.screenshot({ path: `${out}/live-output-${provider}-${surface}-${theme}-15s.png` });
    await page.setViewportSize({ width, height });
    if (provider === "grok") await post({ type: "commandOutput", terminalToolCallId: id, command: running.call.rawInput.command,
      output: ticks(10), exitCode: 0, truncated: false, cancelled: false });
    await post({ type: "toolCallUpdate", call: { toolCallId: id, status: "completed", rawOutput: { output: ticks(10), exit_code: 0 } } });
    await post({ type: "agentEnd" });
    assert.equal(await pre.count(), 0);
    assert.equal(await page.locator(".cmd-out pre").textContent(), ticks(10));
    assert.equal(await page.locator(".cmd-out .command-view-all").count(), 1);
    await page.screenshot({ path: `${out}/live-output-${provider}-${surface}-${theme}-final.png` });
  }
  // The transcript is taller than the viewport and pinned when output begins.
  // A later deliberate scroll into earlier prompts must survive more stdout.
  await post({ type: "clearMessages" });
  for (let n = 0; n < 20; n++) await post({ type: "userMessage", text: `Earlier prompt ${n}.` });
  await post({ type: "agentStart" });
  await post({ type: "setAllToolDetails", open: true });
  const pinned = command("pin-ticker", "node ticker.cjs", "Run the ticker");
  pinned.call.status = "in_progress";
  await post(pinned);
  const messages = page.locator("#messages");
  const nextPaint = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await post({ type: "liveCommandOutput", toolCallId: "pin-ticker", seq: 1, output: ticks(4) });
  await nextPaint();
  assert.ok(await messages.evaluate(el => el.classList.contains("stick-to-bottom") && el.scrollHeight - el.clientHeight - el.scrollTop <= 2));
  await messages.evaluate(el => {
    el.dispatchEvent(new WheelEvent("wheel", { deltaY: -120, bubbles: true }));
    el.scrollTop -= 300;
  });
  await page.locator("#messages:not(.stick-to-bottom)").waitFor({ state: "attached" });
  const before = await messages.evaluate(el => el.scrollTop);
  await post({ type: "liveCommandOutput", toolCallId: "pin-ticker", seq: 2, output: ticks(30) });
  await nextPaint();
  assert.equal(await messages.evaluate(el => el.scrollTop), before);
  console.log(`Live command output and final replacement checked on ${surface} ${width}px, ${theme}`);
}

async function captureCommandStepAndMuseReply(page, surface, theme, width, height) {
  const phone = surface === "phone";
  const post = frame => hostMsg(page, frame);
  await post({ type: "clearMessages" });
  await post({ type: "session", sessionId: "codex-label", provider: "codex", currentModelId: "sol",
    models: [{ modelId: "sol", name: "GPT-6.2 Sol" }] });
  await post({ type: "providerState", providers: [{ id: "codex", connected: true }] });
  await post({ type: "userMessage", text: "Run the integration tests." });
  await post({ type: "agentStart" });
  await post({ type: "setAllToolDetails", open: false });
  const cmd = "npm run test:integration -- --grep smoke";
  const running = command("codex-test", cmd);
  running.call.status = "in_progress";
  await post(running);
  const group = page.locator(".tool-group.in-progress");
  assert.equal(await group.locator(".tool-group-label").innerText(), cmd);
  await group.locator(".tool-group-header").click();
  const step = group.locator(".tool-item-label");
  assert.equal(await step.innerText(), cmd);
  const details = group.locator(".tool-item-details");
  if (await details.isVisible()) await step.click();
  assert.ok(await details.isHidden());
  for (const w of phone ? [320, 360, 390] : [width]) {
    await page.setViewportSize({ width: w, height });
    const box = await step.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= w + 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), w);
  }
  await page.screenshot({ path: `${out}/codex-step-${surface}-${theme}.png` });
  const long = "npm run build-" + "for-release-".repeat(10) + " -- --watch";
  await post({ type: "toolCallUpdate", call: { toolCallId: "codex-test", rawInput: { command: long } } });
  assert.match(await step.innerText(), /^npm run build-.*….* -- --watch$/);
  assert.equal(await step.getAttribute("title"), long);
  await post({ type: "agentEnd" });
  await post({ type: "clearMessages" });
  await post({ type: "providerState", providers: [{ id: "muse", connected: true }] });
  await post({ type: "session", sessionId: "muse-wake", provider: "muse", currentModelId: "muse-wonder-1.0",
    models: [{ modelId: "muse-wonder-1.0", name: "Muse Wonder" }] });
  assert.match(await page.locator("#input").getAttribute("placeholder"), /Muse/);
  await post({ type: "userMessage", text: "Start a ticker that prints every five seconds for one minute." });
  await post({ type: "agentStart" });
  const museCommand = command("muse-ticker", "node ticker.cjs 12 5000", "Start ticker in background");
  museCommand.call.status = "in_progress";
  await post(museCommand);
  const ticker = backgroundCommand("muse-ticker", "running", 18000,
    { command: "node ticker.cjs 12 5000", purpose: "Start ticker in background", stopToken: "fixture-stop" });
  await post({ type: "backgroundCommands", commands: [ticker] });
  await post({ type: "messageChunk", text: "Started it. The ticker is running in the background." });
  await post({ type: "agentEnd" });
  assert.equal(await page.locator(".workflow-pin-summary .delegation-kind").innerText(), "1 running");
  await page.screenshot({ path: `${out}/muse-background-${surface}-${theme}.png` });
  await post({ type: "backgroundCommands", commands: [{ ...ticker, status: "finished", elapsedMs: 60000, stopToken: undefined }] });
  await post({ type: "toolCallUpdate", call: { toolCallId: "muse-ticker", status: "completed", rawOutput: { output: "PROBE_TICK_12\n" } } });
  await post({ type: "agentStart" });
  await post({ type: "messageChunk", text: "Ticker finished — all 12 ticks printed" });
  const working = page.locator(".turn-working:visible, .grokking:visible");
  assert.equal(await working.count(), 1);
  assert.match(await working.innerText(), /Working/);
  await page.screenshot({ path: `${out}/muse-streaming-${surface}-${theme}.png` });
  await post({ type: "messageChunk", text: ", exit code 0." });
  await post({ type: "agentEnd" });
  assert.equal(await working.count(), 0);
  assert.equal(await page.locator(".workflow-pin").count(), 0);
  assert.ok(await page.locator(".msg.agent").last().locator(".msg-timestamp").innerText());
  await page.screenshot({ path: `${out}/muse-finished-${surface}-${theme}.png` });
  console.log(`Codex command step and Muse follow-up checked at ${surface} ${width}px, ${theme}`);
}

async function captureIdleResume(page, surface, theme) {
  const phone = surface === "phone";
  const pinned = theme === "dark";
  const id = "garden";
  const session = new Session();
  const post = frame => hostMsg(page, frame);
  const idleHistory = new IdleHistory();
  const turns = Array.from({ length: 10 }, (_, i) => [
    { type: "userMessage", text: `What should I plant in bed ${i + 1}?` },
    { type: "messageChunk", text: "Plant **carrots** in the loose soil along the sunny edge. Leave room for a row of spring onions and water the seeds gently." },
  ]).flat();
  Object.assign(session, { activeSessionId: id, client: {}, buffer: turns });
  idleHistory.keep(session, "/garden");
  session.buffer = [];
  session.idlePreviewId = id;
  const frames = [];
  const host = Object.assign(Object.create(GrokSidebar.prototype), {
    idleHistory, sessionCwd: () => "/garden", refreshWorkflowCompletions() {},
    emit(s, m) { s.buffer.push(m); if (!phone) frames.push(m); },
    sendRemoteHistorySnapshot(s) { if (phone) frames.push(...bracketRemoteSnapshot(s.buffer)); },
  });
  const clear = host.replayClear(session);
  await post({ type: "sessionName", sessionId: "previous", name: "Previous chat" });
  await post({ type: "sessionOpening", sessionId: id });
  await post(phone ? transformHostMsgForRemote(clear, {}) : clear);
  await post({ type: "setBusy", value: true, locked: true });
  await post({ type: "startupStatus", provider: "grok", stage: "loading", elapsedMs: 200 });
  await post({ type: "session", sessionId: id, provider: "grok", currentModelId: "grok-build",
    models: [{ modelId: "grok-build", name: "Grok Build" }] });
  let release;
  const slowLoad = host.replayLoadedHistory(session, async () => {
    for (const m of turns) host.emit(session, m.type === "userMessage" ? { ...m, type: "userMessageChunk" } : m);
    await new Promise(resolve => { release = resolve; });
    host.emit(session, { type: "messageChunk", text: " Add mulch once the seedlings come up." });
  }, id);
  const flush = async () => { for (const m of frames.splice(0)) await post(m); };
  await flush();
  const messages = page.locator("#messages");
  await messages.evaluate((el, pinned) => {
    if (!pinned) {
      el.dispatchEvent(new WheelEvent("wheel", { deltaY: -120, bubbles: true }));
      el.scrollTop -= 320;
    }
  }, pinned);
  await page.locator(pinned ? "#messages.stick-to-bottom" : "#messages:not(.stick-to-bottom)").waitFor();
  await messages.evaluate(el => {
    window.samples = [];
    function sample() {
      window.samples.push([el.querySelectorAll(".msg.user").length, el.querySelectorAll(".msg.agent").length,
        el.scrollTop, el.scrollHeight - el.scrollTop - el.clientHeight, el.querySelector("#welcome").hidden]);
      window.sampling = requestAnimationFrame(sample);
    }
    sample();
  });
  const shot = phase => page.screenshot({ path: `${out}/idle-${surface}-${pinned ? "bottom" : "reading"}-${phase}.png` });
  assert.ok(!((await page.locator(".top-bar").innerText()).includes("Previous chat")));
  await shot("preview");
  await page.waitForTimeout(350);
  release();
  await slowLoad;
  const end = frames.pop();
  await flush();
  await shot("held");
  await post(end);
  await post({ type: "sessionName", sessionId: id, name: "Planning a kitchen garden", hasHistory: true });
  await post({ type: "setBusy", value: false });
  await shot("loaded");
  assert.match(await messages.innerText(), /Add mulch/);
  const samples = await page.evaluate(() => { cancelAnimationFrame(window.sampling); return window.samples; });
  assert.ok(samples.length > 3);
  for (const [users, replies, top, gap, hidden] of samples) {
    assert.deepEqual([users, replies, hidden], [10, 10, true]);
    assert.ok(pinned ? Math.abs(gap) <= 2 : Math.abs(top - samples[0][2]) <= 1, JSON.stringify([samples[0], top, gap]));
  }
  console.log(`Idle resume ${surface} ${theme} checked ${samples.length} frames`);
}

const browser = await chromium.launch({ channel });
try {
  for (const [surface, width, height] of [["desk", 1280, 800], ["phone", 390, 844]]) {
    for (const theme of ["light", "dark"]) {
      const remote = surface === "phone";
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: remote, isMobile: remote, deviceScaleFactor: 1 });
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.addInitScript(({ remote, theme }) => {
        window.__stageOnePosted = [];
        window.acquireVsCodeApi = () => ({ postMessage(message) { window.__stageOnePosted.push(message); }, getState() {}, setState() {} });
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
      if (idleOnly) {
        await captureIdleResume(page, surface, theme);
        assert.deepEqual(errors, []);
        await page.close();
        continue;
      }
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
      await page.setViewportSize({ width, height });
      await captureBackgroundCommands(page, surface, theme, width, height);
      await captureStageOne(page, surface, theme, width, height);
      await captureStageThree(page, surface, theme, width, height);
      await captureCommandStepAndMuseReply(page, surface, theme, width, height);
      await captureLiveCommandOutput(page, surface, theme, width, height);
      await captureIdleResume(page, surface, theme);
      assert.deepEqual(errors, []);
      await page.close();
    }
  }
} finally {
  await browser.close();
}
