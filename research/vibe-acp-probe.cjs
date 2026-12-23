#!/usr/bin/env node
// Build: npm run compile
// Run with an existing VIBE_HOME, explicit executable and a disposable workspace.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { AcpClient } = require('../out/acp.js');
const { VibeBackend } = require('../out/vibe-backend.js');

async function main() {
  const [cliPath, cwdArg] = process.argv.slice(2);
  assert.ok(cliPath && cwdArg && process.env.VIBE_HOME, 'Supply executable, disposable workspace and VIBE_HOME.');
  const cwd = path.resolve(cwdArg);
  assert.ok(fs.statSync(cwd).isDirectory());
  const note = path.join(cwd, 'vibe-probe-note.txt');
  fs.writeFileSync(note, 'before\n', { flag: 'wx' });
  const clients = [];
  function open() {
    const client = new AcpClient({ cliPath, cwd, backend: new VibeBackend(), log: () => {},
      timeouts: { requestTimeoutMs: 30_000, promptIdleTimeoutMs: 60_000, promptAbsoluteTimeoutMs: 90_000 } });
    clients.push(client);
    client.on('error', () => {});
    return client;
  }
  let approvals = 0, diffs = 0, used, window;
  const client = open();
  let stopStarted;
  const stopReady = new Promise(resolve => { stopStarted = resolve; });
  client.on('toolCall', call => {
    if (call.content?.some(item => item.type === 'diff')) diffs++;
    if (call.kind === 'execute' && /sleep|Start-Sleep/.test(call.rawInput?.command ?? call.title ?? '')) stopStarted();
  });
  client.on('contextUsage', (count, size) => { used = count; window = size; });
  client.on('permissionRequest', req => {
    const call = req.toolCall;
    const target = call.rawInput?.file_path ?? call.rawInput?.filePath;
    const sleep = call.kind === 'execute' && /^(?:python(?:\.exe)?\s+-c\s+["']import time; time\.sleep\(40\)["']|sleep 40|Start-Sleep -Seconds 40)$/.test(call.rawInput?.command ?? '');
    const file = (call.kind === 'edit' || call.kind === 'read') && target && path.resolve(cwd, target) === note;
    const allowed = file || sleep;
    const option = req.options.find(option => option.kind === (allowed ? 'allow_once' : 'reject_once'));
    if (allowed && call.kind === 'edit') approvals++;
    if (option) client.respondPermission(req.id, option.optionId);
    if (sleep) stopStarted();
  });
  try {
    await client.start();
    const { sessionId } = await client.newSession('mistral-5-0-flash');
    assert.equal(client.currentModelId, 'mistral-5-0-flash');
    assert.equal(await client.setReasoningEffort('low'), true);
    let answer = '';
    client.on('messageChunk', text => { answer += text; });
    await client.prompt('Without tools, reply with only the result of 19 + 23.');
    assert.match(answer, /42/);
    assert.ok(used > 0 && window === 400000);
    console.log('PASS prompt and reported context', { used, window });
    await client.setMode('agent');
    await client.prompt('Edit vibe-probe-note.txt in this workspace from before to after. Use the edit or write-file tool. Do not run any other command.');
    assert.equal(fs.readFileSync(note, 'utf8').trim(), 'after');
    assert.ok(approvals > 0 && diffs > 0, 'Expected a correlated edit approval and diff');
    console.log('PASS edit with approval', { approvals, diffs });
    await client.setMode('yolo');
    const pending = client.prompt('Run exactly this command and wait for it: python -c "import time; time.sleep(40)"');
    let timer;
    try {
      await Promise.race([stopReady, new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Sleep tool did not start')), 35_000); })]);
      assert.equal(await client.cancel(), true);
      await pending;
      assert.equal(client.lastPromptStopReason, 'cancelled');
    } finally { clearTimeout(timer); }
    console.log('PASS stop');
    const exited = new Promise(resolve => client.once('exit', resolve));
    await client.dispose(10_000);
    assert.equal(await exited, 0);
    const reopened = open();
    let replayed = 0;
    reopened.on('userMessageChunk', () => replayed++);
    await reopened.start();
    assert.ok((await reopened.listSessions(cwd)).sessions.some(row => row.sessionId === sessionId));
    await reopened.loadSession(sessionId);
    assert.ok(replayed >= 2);
    assert.equal(reopened.currentModelId, 'mistral-5-0-flash');
    assert.equal(reopened.currentReasoningEffort, 'low');
    assert.equal(reopened.currentModeId, 'yolo');
    console.log('PASS reopen', { replayed });
  } finally { await Promise.all(clients.map(client => client.dispose(10_000))); }
}
main().catch(error => { console.error('FAIL:', error.message); process.exitCode = 1; });
