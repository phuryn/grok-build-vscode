#!/usr/bin/env node
// Owner-run with a signed-in Claude CLI: npm run compile, then node research/claude-question-smoke.cjs
const assert = require("node:assert/strict");
const { mkdtempSync, rmdirSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { AcpClient } = require("../out/acp.js");
const { ClaudeBackend } = require("../out/claude-backend.js");
const { locateClaudeCli } = require("../out/claude-cli-locator.js");

async function main() {
  const cliPath = locateClaudeCli();
  assert.ok(cliPath, "Claude Code must be installed and signed in.");
  const cwd = mkdtempSync(join(tmpdir(), "afk-claude-questions-"));
  const client = new AcpClient({
    cliPath, cwd, backend: new ClaudeBackend(), log: () => {},
    initializeTimeoutMs: 30_000,
    timeouts: { promptIdleTimeoutMs: 45_000, promptAbsoluteTimeoutMs: 75_000 },
  });
  let questions = [];
  let answered = false;
  let reply = "";
  client.on("error", () => {});
  client.on("permissionRequest", request => client.respondPermissionCancelled(request.id));
  client.on("messageChunk", text => { reply += text; });
  client.on("questionRequest", request => {
    questions = request.questions;
    const multi = questions.find(question => question.multiSelect);
    const single = questions.find(question => !question.multiSelect);
    if (!multi || !single) {
      client.respondQuestionCancelled(request.id, true);
      return;
    }
    answered = client.respondQuestion(request.id, {}, {}, {
      [multi.key]: multi.options.slice(0, 2).map(option => option.label),
      [single.key + "_custom"]: "PROMOCODE-CHECK",
    });
  });
  try {
    await client.start();
    await client.newSession();
    const haiku = client.availableModels.find(model => /haiku/i.test(model.modelId));
    assert.ok(haiku, "The adapter did not offer Haiku.");
    await client.setModel(haiku.modelId);
    assert.equal(client.currentModelId, haiku.modelId);
    await client.prompt(
      "Use the built-in AskUserQuestion tool once to ask two questions. First, ask for a theme with single choices Light and Dark. "
      + "Second, ask which checkout pages to show, with Cart and Payment as multi-select choices. Give each option a sentence of description. "
      + "After I answer, repeat both answers. Do not edit files or use other tools.",
    );
    assert.equal(questions.length, 2);
    assert.ok(questions.every(question => question.options.every(option => option.description)));
    assert.equal(answered, true);
    assert.match(reply, /PROMOCODE-CHECK/);
    assert.match(reply, /Cart/i);
    assert.match(reply, /Payment/i);
    console.log(`PASS ${haiku.modelId}: option descriptions, multi-select and Other round-tripped.`);
  } finally {
    await client.dispose();
    // Keep an unexpected file for diagnosis instead of clearing the directory.
    try { rmdirSync(cwd); } catch {}
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
