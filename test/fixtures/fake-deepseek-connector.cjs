// A synthetic connector that speaks the startup handshake and exposes one tool.
const readline = require('node:readline');
const fs = require('node:fs');
const mode = process.argv[2];
if (mode === 'fail') process.exit(1);
if (process.argv[3]) fs.writeFileSync(process.argv[3], String(process.pid));
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', line => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) return;
  if (mode === 'slow') return;
  let result;
  if (method === 'initialize') result = { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'synthetic', version: '1' } };
  else if (method === 'tools/list') result = { tools: [{ name: 'list_sessions', description: 'List synthetic conversations', inputSchema: { type: 'object', properties: {} } }] };
  else if (method === 'tools/call') result = { content: [{ type: 'text', text: 'synthetic connector result' }] };
  if (result) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
  else process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } }) + '\n');
});
rl.on('close', () => process.exit(0));
