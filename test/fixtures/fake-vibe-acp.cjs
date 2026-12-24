// ACP frames from Vibe 3.2.9, with fixture-local session state and workspace paths.
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const frames = require('./vibe-acp-3.2.9.json');
const root = process.argv[2];
const file = path.join(root, 'vibe-fixture-sessions.json');
const requests = path.join(root, 'vibe-fixture-requests.jsonl');
let sessions = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
let running;
let permission;
let question;
const trustFile = path.join(root, 'vibe-fixture-trust.json');
const trust = fs.existsSync(trustFile) ? JSON.parse(fs.readFileSync(trustFile, 'utf8')) : {};

let nextId = 0;
let delegated = false;
let attempt;
const authFile = path.join(root, 'vibe-fixture-auth.json');
let signedIn = fs.existsSync(authFile) ? JSON.parse(fs.readFileSync(authFile, 'utf8')) : process.env.FAKE_VIBE_SIGNED_OUT !== '1';
const apiKey = !!process.env.FAKE_VIBE_API_KEY;
const status = () => ({ authenticated: signedIn || apiKey, authState: apiKey ? 'process_env' : signedIn ? 'os_keyring' : 'signed_out',
  signOutAvailable: signedIn && !apiKey, customDomain: null, customDomainLocked: false, configError: null });
const write = value => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...value }) + '\n');
const reply = (id, result) => write({ id, result });
const error = (id, code, message) => write({ id, error: { code, message, data: null } });
const update = (sessionId, update) => write({ method: 'session/update', params: { sessionId, update } });
const save = () => fs.writeFileSync(file, JSON.stringify(sessions));
function instantiate(value, cwd) { return JSON.parse(JSON.stringify(value).replaceAll('<cwd>', cwd.replaceAll('\\', '\\\\'))); }
function makeSession(cwd) {
  const sessionId = `vibe-${Object.keys(sessions).length + 1}-${++nextId}`;
  sessions[sessionId] = { sessionId, cwd, configOptions: structuredClone(frames.configOptions), title: 'Untitled', updatedAt: '2026-12-23T22:36:06.774000+00:00', history: [] };
  if (process.env.FAKE_VIBE_NO_FLASH === '1') sessions[sessionId].configOptions.find(o => o.id === 'model').options = sessions[sessionId].configOptions.find(o => o.id === 'model').options.filter(o => o.value !== 'mistral-5-0-flash');
  save();
  return sessions[sessionId];
}
function info(session) { return { sessionId: session.sessionId, configOptions: session.configOptions,
  _meta: { workspace_trust: { status: trust[session.cwd]?.startsWith('trust_') ? 'trusted' : 'untrusted', details: process.env.FAKE_VIBE_TRUST && !trust[session.cwd]
    ? { detectedFiles: ['AGENTS.md'], repoDetectedFiles: ['.vibe/config.toml'], availableDecisions: ['trust_cwd', 'decline'] } : null } } }; }
function record(session, event) {
  session.history.push(event);
  update(session.sessionId, event);
}
function assistant(session, text) {
  record(session, { sessionUpdate: 'agent_message_chunk', messageId: 'assistant-' + session.history.length, content: { type: 'text', text } });
}
function sendCommands(sessionId) { update(sessionId, frames.commands); }
function finish(reason = 'end_turn') {
  if (!running) return;
  const { id, sessionId } = running;
  running = undefined; permission = undefined; question = undefined;
  reply(id, { ...frames.promptResult, stopReason: reason });
  save();
}
function grant() {
  const { sessionId, call } = permission;
  permission = undefined;
  record(sessions[sessionId], { ...call, sessionUpdate: 'tool_call_update', status: 'completed' });
  assistant(sessions[sessionId], 'Done.');
  update(sessionId, frames.usage);
  if (call.kind === 'edit') fs.writeFileSync(path.join(sessions[sessionId].cwd, 'note.txt'), 'hi');
  finish();
}
readline.createInterface({ input: process.stdin }).on('line', line => {
  const msg = JSON.parse(line);
  const { id, method, params = {} } = msg;
  // Every recorded field is test-owned, including connector values.
  fs.appendFileSync(requests, JSON.stringify(msg) + '\n');
  if (!method && question && id === question.id) {
    const session = sessions[question.sessionId];
    const accepted = msg.result?.action === 'accept';
    const answers = accepted ? frames.questionCall.rawInput.questions.map(({ question }, i) => {
      const value = msg.result?.content?.[`q${i}`];
      return { question, answer: Array.isArray(value) ? value.join(', ') : value, isOther: false };
    }) : [];
    record(session, { ...frames.questionAnswered, rawOutput: { answers, cancelled: !accepted } });
    assistant(session, accepted ? 'Answered.' : 'Skipped.');
    finish(); return;
  }
  if (!method && permission && id === permission.id) {
    if (msg.result?.outcome?.optionId === 'allow_once') grant(); else finish();
    return;
  }
  const session = sessions[params.sessionId];
  switch (method) {
    case 'initialize': {
      delegated = params.clientCapabilities?._meta?.['browser-auth-delegated'] === true;
      return reply(id, { ...frames.initialize, authMethods: frames.initialize.authMethods.filter(m => m.id !== 'browser-auth-delegated' || delegated) });
    }
    case '_auth/status': return reply(id, status());
    case 'authenticate': {
      if (!delegated || params.methodId !== 'browser-auth-delegated') return error(id, -32602, 'Unsupported method');
      if (params._meta?.action === 'start') {
        attempt = 'fixture-attempt';
        const flow = process.env.VIBE_CLI_OIDC_FLOW === 'device' ? 'device' : 'browser';
        return reply(id, { _meta: { 'browser-auth-delegated': { attemptId: attempt, flow, expiresAt: new Date(Date.now() + 600000).toISOString(), signInUrl: 'https://example.test/sign-in', ...(flow === 'device' ? { userCode: 'TEST-CODE', verificationUri: 'https://example.test/device', verificationUriComplete: 'https://example.test/device?user_code=TEST-CODE' } : {}) } } });
      }
      if (params._meta?.action !== 'complete' || !attempt || params._meta.attemptId !== attempt) return error(id, -32602, 'Invalid attempt');
      if (process.env.FAKE_VIBE_HOLD_AUTH === '1') return;
      signedIn = true; fs.writeFileSync(authFile, JSON.stringify(true)); attempt = undefined;
      return reply(id, { _meta: { 'browser-auth-delegated': { attemptId: 'fixture-attempt', status: 'completed' } } });
    }
    case 'logout': {
      if (apiKey) return error(id, -32602, 'Environment key');
      signedIn = false; fs.writeFileSync(authFile, JSON.stringify(false)); return reply(id, {});
    }
    case '_account/read': return reply(id, { budget: { usagePercentage: 100, resetAt: '2027-01-07T00:00:00Z', paygEnabled: true },
      plan: { name: 'Vibe plan' }, organization: { name: 'PRIVATE ORG' }, workspace: { name: 'PRIVATE WORKSPACE' }, upgradeUrl: 'https://example.test/private' });
    case '_trust/status': return reply(id, { trust_status: trust[params.cwd]?.startsWith('trust_') ? 'trusted' : 'untrusted', details: null });
    case '_trust/decision':
      if (!session || params.cwd !== session.cwd) return error(id, -32602, 'Invalid session');
      trust[session.cwd] = params.decision;
      fs.writeFileSync(trustFile, JSON.stringify(trust));
      return reply(id, { trust_status: params.decision === 'decline' ? 'untrusted' : 'trusted', details: null });
    case '_rewind/preview': {
      if (!session.history.some(e => e.sessionUpdate === 'user_message_chunk' && e.messageId === params.messageId)) return error(id, -32602, 'Unknown message');
      return reply(id, { paths: fs.existsSync(path.join(session.cwd, 'note.txt')) ? [path.join(session.cwd, 'note.txt')] : [] });
    }
    case '_rewind/to': {
      const index = session.history.findIndex(e => e.sessionUpdate === 'user_message_chunk' && e.messageId === params.messageId);
      if (index < 0) return error(id, -32602, 'Unknown message');
      const messageContent = session.history[index].content.text;
      session.history.splice(index); save();
      const note = path.join(session.cwd, 'note.txt');
      const restoredPaths = params.restoreFiles && fs.existsSync(note) ? [note] : [];
      if (restoredPaths.length) fs.writeFileSync(note, 'before');
      return reply(id, { messageContent, restoredPaths, restoreErrors: [] });
    }
    case 'session/new': {
      if (!signedIn && !apiKey) return error(id, -32000, 'Sign in to Mistral to continue.');
      const created = makeSession(params.cwd);
      reply(id, info(created)); sendCommands(created.sessionId); return;
    }
    case 'session/set_config_option': {
      const option = session.configOptions.find(o => o.id === params.configId);
      const selected = option?.options.find(o => o.value === params.value);
      if (!selected) return error(id, -32602, 'Invalid configuration option');
      option.currentValue = params.value;
      if (option.id === 'model') {
        const thinking = session.configOptions.find(o => o.id === 'thinking');
        thinking.options = selected._meta.thinking_levels.map(value => ({ value, name: value }));
        if (!thinking.options.some(o => o.value === thinking.currentValue)) thinking.currentValue = thinking.options[0].value;
      }
      save();
      update(session.sessionId, { sessionUpdate: 'config_option_update', configOptions: session.configOptions });
      return reply(id, { configOptions: session.configOptions });
    }
    case 'session/prompt': {
      if (running) return error(id, -31010, 'A prompt is already running in this session. Wait for it to finish or cancel it, then send your message again.');
      running = { id, sessionId: params.sessionId };
      const text = params.prompt[0]?.text;
      if (text && !text.startsWith('/')) session.history.push({ sessionUpdate: 'user_message_chunk',
        messageId: 'user-' + session.history.length, content: { type: 'text', text } });
      if (text === 'hold') return;
      if (text === 'question') {
        record(session, frames.questionCall);
        question = { id: 0, sessionId: session.sessionId };
        write({ id: 0, method: 'elicitation/create', params: { ...frames.elicitation, sessionId: session.sessionId } });
        return;
      }
      if (text === 'helper') {
        record(session, frames.helperStart); record(session, frames.helperStarted);
        assistant(session, 'Helper reported.'); finish(); return;
      }
      if (text === 'edit' || text === 'command') {
        const call = instantiate(frames[text], session.cwd);
        permission = { id: 0, sessionId: session.sessionId, call };
        record(session, call);
        write({ id: 0, method: 'session/request_permission', params: { sessionId: session.sessionId, ...frames[`${text}Permission`] } });
        return;
      }
      session.title = 'calc.py addition bug';
      update(session.sessionId, { sessionUpdate: 'session_info_update', title: session.title, updatedAt: session.updatedAt });
      update(session.sessionId, text === '/compact' ? { ...frames.usage, used: 100 } : frames.usage);
      record(session, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Thinking.' } });
      assistant(session, text === '/compact' ? 'Compacted.' : '42');
      finish(); return;
    }
    case 'session/cancel': return finish('cancelled');
    case 'session/list': return reply(id, { sessions: Object.values(sessions).filter(s => s.cwd === params.cwd).map(({ sessionId, cwd, title, updatedAt }) => ({ sessionId, cwd, title, updatedAt })) });
    case 'session/load': {
      if (!session || session.cwd !== params.cwd) return error(id, -32602, 'Session not found');
      for (const event of session.history) update(session.sessionId, event);
      update(session.sessionId, frames.usage);
      reply(id, info(session)); sendCommands(session.sessionId); return;
    }
    case 'session/fork': {
      const messageId = params._meta?.messageId;
      const index = messageId ? session.history.findIndex(e => e.sessionUpdate === 'user_message_chunk' && e.messageId === messageId) : -1;
      if (messageId && index < 0) return error(id, -32602, 'Cannot find user entry');
      const copy = makeSession(params.cwd);
      copy.configOptions = structuredClone(session.configOptions);
      if (messageId) {
        const next = session.history.findIndex((e, i) => i > index && e.sessionUpdate === 'user_message_chunk');
        copy.history = structuredClone(session.history.slice(0, next < 0 ? undefined : next));
      } else copy.history = structuredClone(session.history);
      save(); return reply(id, info(copy));
    }
    case 'session/close': return reply(id, {});
    case 'session/delete': delete sessions[params.sessionId]; save(); return reply(id, {});
    default: if (id !== undefined) error(id, -32601, 'Method not found');
  }
});
