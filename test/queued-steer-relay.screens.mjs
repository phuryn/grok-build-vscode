// Run with Node 24 after the keyless relay build and sync-ui from this checkout.
// The relay and Chromium are real; the encrypted stub host supplies the same
// queue snapshots and requester warning exercised by remote-queue-draft.dom.test.ts.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

const relayRoot = resolve(process.argv[2]);
const out = resolve(process.argv[3]);
const port = Number(process.argv[4] || 8823);
const base = `http://127.0.0.1:${port}`;
const { openStubHost } = await import(pathToFileURL(resolve(relayRoot, "scripts/stub-host.mjs")));
const cwd = "/work/example";
const sessionId = "release-review";
const session = { id: sessionId, cwd, displayName: "Review the release", numMessages: 2, updatedAt: Date.now() };
const purpose = "List headings of the testing docs";
const command = (id, command, description, status) => ({ type: "toolCall", call: {
  toolCallId: id, title: "Bash", kind: "execute", status, rawInput: { command, description },
} });
const warning = "Answer Claude's question above. Your message stays queued until the turn ends.";
const frames = [
  { type: "clearMessages" },
  { type: "initialState", cwd, hostKind: "desktop", extVersion: "4.17.45", steerByDefault: false,
    capabilities: { remoteSteering: true, queueSubmit: true, queueSendChips: true, composerDraftSessionBound: true } },
  { type: "repos", entries: [{ cwd, label: "Example project", available: true }], selectedCwd: cwd, activeCwd: cwd },
  { type: "sessions", entries: [session], activeId: sessionId, dots: {}, offset: 0, total: 1, hasMore: false, nextOffset: 1, query: "" },
  { type: "recentSessions", entries: [session], dots: {} },
  { type: "sessionName", sessionId, cwd, name: session.displayName, hasHistory: true },
  { type: "session", sessionId, provider: "claude", currentModelId: "opus", models: [{ modelId: "opus", name: "Opus" }] },
  { type: "providerState", providers: [{ id: "claude", connected: true }] },
  { type: "modeChanged", modeId: "agent", modes: [{ id: "agent", name: "Agent" }] },
  { type: "appPurpose", value: "coding" },
  { type: "steeringState", supported: true, provider: "claude" },
  { type: "userMessage", text: "Check the release procedure and testing docs.", chips: [] },
  { type: "agentStart" },
  command("procedure", "cat CLAUDE.md", "Read the release procedure", "completed"),
  command("headings", "rg '^#' TESTS.md", purpose, "in_progress"),
  { type: "setBusy", value: true },
];

await mkdir(out, { recursive: true });
try { await fetch(`${base}/api/health`); throw Error("Relay port is already in use"); }
catch (error) { if (!(error instanceof TypeError)) throw error; }
const osEnv = Object.fromEntries(["PATH", "SystemRoot", "WINDIR", "TEMP", "TMP"].flatMap(name =>
  process.env[name] === undefined ? [] : [[name, process.env[name]]]));
const relay = spawn(process.execPath, ["dist/main.js"], { cwd: relayRoot, windowsHide: true,
  env: { ...osEnv, RELAY_HOST: "127.0.0.1", RELAY_PORT: String(port) }, stdio: "ignore" });
let browser, host;
let clientId, queue, submissions = [], steers = [];
let handlerError;
const emit = msg => host.send(JSON.stringify({ t: "host-to", clientIds: [clientId], msg }));
const post = async (path, body) => (await fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
try {
  for (let i = 0; i < 120; i++) {
    if (relay.exitCode !== null) throw Error(`Keyless relay exited ${relay.exitCode}`);
    try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { /* still starting */ }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  const link = await post("/api/link/start", { name: "queue screen fixture" });
  await post("/api/link/approve", { code: link.code });
  const { token } = await post("/api/link/poll", { code: link.code });
  assert.ok(token);
  host = openStubHost(`${base.replace("http", "ws")}/uplink?token=${encodeURIComponent(token)}`);
  await once(host, "open");
  host.send(JSON.stringify({ t: "hello", proto: 1, device: { name: "Review machine" } }));
  host.on("message", raw => {
    try {
      const frame = JSON.parse(raw.toString());
      if (frame.t === "client-ready") {
        clientId = frame.clientId;
        assert.equal(frame.queueSubmit, true);
        host.send(JSON.stringify({ t: "snapshot", clientId, msgs: frames }));
      } else if (frame.t === "msg" && frame.msg?.type === "queueSubmit") {
        const msg = frame.msg;
        submissions.push(msg);
        assert.equal(msg.sessionId, sessionId);
        queue = { type: "queuedSends", queueId: "fixture-queue-revision", items: [msg.text],
          queued: [{ text: msg.text, id: msg.submissionId, admitted: true }] };
        emit(queue);
      } else if (frame.t === "msg" && frame.msg?.type === "steerQueued") {
        steers.push(frame.msg);
        assert.deepEqual(frame.msg, { type: "steerQueued", queueRevision: queue.queueId, contributionIds: [queue.queued[0].id] });
        emit({ type: "questionRequest", req: { id: 8, questions: [{ question: "Which test suite should I run first?", multiSelect: false,
          options: [{ label: "Unit tests", description: "Run the quick checks" }, { label: "Integration tests", description: "Start the extension host" }] }] } });
        emit({ type: "hostNotice", level: "warning", text: warning });
      }
    } catch (error) { handlerError = error; }
  });
  const { devices } = await (await fetch(`${base}/api/devices`)).json();
  assert.equal(devices.length, 1);
  browser = await chromium.launch({ channel: process.argv[5] || "chrome" });
  for (const [surface, width, height] of [["phone", 390, 844], ["desk", 1280, 800]]) {
    for (const theme of ["light", "dark"]) {
      const touch = surface === "phone";
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, colorScheme: theme });
      await context.addInitScript(value => localStorage.setItem("grok-remote-theme", value), theme);
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      try {
        submissions = []; steers = []; queue = undefined;
        await page.goto(`${base}/chat?device=${encodeURIComponent(devices[0].deviceId)}`);
        await page.waitForFunction(() => window.__grokQueueSubmitAvailable?.() === true);
        const header = page.locator(".tool-group.in-progress .tool-group-label");
        await header.waitFor();
        assert.equal(await header.innerText(), purpose);
        await page.screenshot({ path: `${out}/relay-header-collapsed-${surface}-${theme}.png` });
        emit({ type: "setAllToolDetails", open: true });
        await page.locator(".tool-group.in-progress.expanded").waitFor();
        assert.equal(await page.locator(".tool-item-label").last().innerText(), purpose);
        await page.screenshot({ path: `${out}/relay-header-expanded-${surface}-${theme}.png` });
        const long = "Read the release notes " + "and check every documented test ".repeat(12) + "before publishing";
        emit({ type: "toolCallUpdate", call: { toolCallId: "headings", rawInput: { command: "rg '^#' TESTS.md", description: long } } });
        await page.waitForFunction(() => document.querySelector(".tool-group-running-title")?.textContent?.startsWith("Read the release notes"));
        for (const w of touch ? [320, 360, 390] : [width]) {
          await page.setViewportSize({ width: w, height });
          const fit = await page.locator(".tool-group.in-progress > .tool-group-header").evaluate(el => {
            const title = el.querySelector(".tool-group-running-title");
            const chevron = el.querySelector(".tool-chevron").getBoundingClientRect();
            return { title: title.getBoundingClientRect().right, chevron: chevron.right, chevronWidth: chevron.width,
              header: el.getBoundingClientRect().right, nowrap: getComputedStyle(title).whiteSpace === "nowrap",
              capped: title.textContent.length === window.GrokWebviewHelpers.TOOL_LABEL_MAX,
              scrollWidth: document.documentElement.scrollWidth };
          });
          assert.ok(fit.nowrap && fit.capped && fit.chevronWidth > 0);
          assert.ok(fit.title < fit.chevron && fit.chevron <= fit.header + 1);
          assert.equal(fit.scrollWidth, w);
        }
        await page.setViewportSize({ width, height });
        emit({ type: "toolCallUpdate", call: { toolCallId: "headings", rawInput: { command: "rg '^#' TESTS.md", description: purpose } } });
        await page.waitForFunction(expected => document.querySelector(".tool-group-running-title")?.textContent === expected, purpose);
        await page.locator("#input").fill("Please check the integration tests too.");
        await page.locator("#send-btn").click();
        const steer = page.locator(".queued-steer");
        await steer.waitFor();
        assert.equal(submissions.length, 1);
        assert.equal(await page.locator(".queued-text").innerText(), submissions[0].text);
        if (touch) {
          await steer.scrollIntoViewIfNeeded();
          const box = await steer.boundingBox();
          assert.ok(box.height >= 44);
          await page.evaluate(() => {
            window.__queueReplayed = false;
            addEventListener("message", event => { if (event.data?.type === "queuedSends") window.__queueReplayed = true; }, { once: false });
          });
          const cdp = await context.newCDPSession(page);
          try {
            await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
            emit(queue);
            await page.waitForFunction(() => window.__queueReplayed);
            await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
          } finally { await cdp.detach(); }
        } else await steer.click();
        await page.getByText(warning, { exact: true }).waitFor();
        if (handlerError) throw handlerError;
        assert.equal(steers.length, 1);
        assert.equal(await page.locator(".queued-text").innerText(), submissions[0].text);
        assert.equal(await page.locator('.user[data-steer="1"]').count(), 0);
        await page.screenshot({ path: `${out}/relay-steer-refused-${surface}-${theme}.png` });
        assert.deepEqual(errors, []);
        console.log(`Encrypted relay queue tap and header: ${surface}, ${theme}`);
      } finally { await context.close(); }
    }
  }
} finally {
  await browser?.close();
  host?.terminate();
  if (relay.exitCode === null) { relay.kill(); await once(relay, "exit"); }
}
