// Self-check for transcript parsing and patterns. Run: npm test
'use strict';
const assert = require('assert');
// Claude Code's list of running sessions is read from a temp folder (set before server.js reads its config).
const regHome = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'pb-reg-'));
process.env.CLAUDE_CONFIG_DIR = regHome;
const { parseClaude, parseCodex, ensureAgent, agents, readRegistry, pickFolder } = require('./server');

// Claude transcript: prompt -> tool call -> result -> final answer
const a = ensureAgent('c:s1', { sid: 's1' });
const ts = '2026-12-17T10:00:00.000Z';
parseClaude(a, { type: 'user', timestamp: ts, cwd: '/tmp/p', entrypoint: 'cli', message: { role: 'user', content: 'Fix the tests' } });
assert.equal(a.status, 'working');
assert.equal(a.title, 'Fix the tests');
assert.equal(a.cwd, '/tmp/p');
assert.equal(a.origin, 'cli');
parseClaude(a, { type: 'assistant', timestamp: ts, message: { id: 'm1', model: 'claude-opus-5-5', stop_reason: 'tool_use', usage: { input_tokens: 10, cache_read_input_tokens: 90, output_tokens: 5 },
  content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm test' } }] } });
assert.equal(a.activity, 'Bash: npm test');
assert.equal(a.tools, 1);
assert.equal(a.ctx, 100);
parseClaude(a, { type: 'assistant', timestamp: ts, message: { id: 'm1', usage: { output_tokens: 8 }, content: [] } });
assert.equal(a.out, 8, 'output tokens of one message are not double counted');
parseClaude(a, { type: 'user', timestamp: ts, message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok', is_error: false }] } });
parseClaude(a, { type: 'assistant', timestamp: ts, message: { id: 'm2', stop_reason: 'end_turn', content: [{ type: 'text', text: 'All green.' }] } });
assert.equal(a.status, 'idle');
assert.equal(a.lastText, 'All green.');
assert.deepEqual(a.events.map(e => e.k), ['user', 'tool', 'tres', 'text']);
parseClaude(a, { type: 'ai-title', aiTitle: 'Test fixing' });
assert.equal(a.title, 'Test fixing');

// Shell calls show the agent's own description, the command stays as detail
parseClaude(a, { type: 'assistant', timestamp: ts, message: { id: 'm4', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'npm run lint', description: 'Check code style' } }] } });
assert.equal(a.activity, 'Bash: Check code style');
assert.equal(a.activityDesc, true);
assert.equal(a.events.at(-1).d, 'npm run lint');

// A question to the user means the agent is waiting on you; a refusal still ends the turn
parseClaude(a, { type: 'assistant', timestamp: ts, message: { id: 'm5', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't3', name: 'AskUserQuestion', input: {} }] } });
assert.equal(a.status, 'waiting');
parseClaude(a, { type: 'assistant', timestamp: ts, message: { id: 'm6', stop_reason: 'refusal', content: [{ type: 'text', text: 'No.' }] } });
assert.equal(a.status, 'idle');

// Helpers finish as "done", and nest under the agent whose tool call started them
const sub = ensureAgent('c:s1/x', { kind: 'subagent', parentId: 'c:s1', status: 'working' });
parseClaude(sub, { type: 'assistant', timestamp: ts, message: { id: 'm3', stop_reason: 'end_turn', content: [{ type: 'text', text: 'done' }] } });
assert.equal(sub.status, 'done');

// A helper that handed its result back is done, even if lines follow
const sub2 = ensureAgent('c:s1/y', { kind: 'subagent', parentId: 'c:s1', status: 'working' });
parseClaude(sub2, { type: 'assistant', timestamp: ts, message: { id: 'm7', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't9', name: 'SubagentHandback', input: {} }] } });
parseClaude(sub2, { type: 'user', timestamp: ts, message: { content: [{ type: 'tool_result', tool_use_id: 't9', content: 'ok' }] } });
assert.equal(sub2.status, 'done');

// Codex rollout
const x = ensureAgent('x:c1', { engine: 'codex' });
parseCodex(x, { type: 'session_meta', timestamp: ts, payload: { id: 'c1', cwd: '/tmp/q' } });
parseCodex(x, { type: 'event_msg', timestamp: ts, payload: { type: 'user_message', message: 'List files' } });
parseCodex(x, { type: 'response_item', timestamp: ts, payload: { type: 'function_call', name: 'shell', call_id: 'k1', arguments: '{"command":["ls","-la"]}' } });
assert.equal(x.activity, 'shell: ls -la');
parseCodex(x, { type: 'event_msg', timestamp: ts, payload: { type: 'task_complete', last_agent_message: 'Here.' } });
assert.equal(x.status, 'idle');

// Background commands: tracked from launch to their notice (written twice, counted once); a stopped one is over
{
  const b = ensureAgent('c:bg', {});
  parseClaude(b, { type: 'assistant', timestamp: ts, message: { id: 'b1', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'u1', name: 'Bash', input: { command: 'npm test', description: 'Run the tests', run_in_background: true } }] } });
  parseClaude(b, { type: 'user', timestamp: ts, toolUseResult: { backgroundTaskId: 'k1' }, message: { content: [{ type: 'tool_result', tool_use_id: 'u1', content: 'Command running in background with ID: k1.' }] } });
  assert.equal(b.background.u1.task, 'k1');
  const notice = '<task-notification>\n<task-id>k1</task-id>\n<tool-use-id>u1</tool-use-id>\n<status>completed</status>\n<summary>done (exit code 0)</summary>\n</task-notification>';
  parseClaude(b, { type: 'queue-operation', operation: 'enqueue', timestamp: ts, content: notice });
  parseClaude(b, { type: 'user', timestamp: ts, message: { content: notice } });
  assert.deepEqual(b.background, {});
  assert.equal(b.events.filter(e => e.k === 'bgend').length, 1);
  parseClaude(b, { type: 'assistant', timestamp: ts, message: { id: 'b2', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'u2', name: 'Monitor', input: { command: 'tail -f log', description: 'Watch the log' } }] } });
  parseClaude(b, { type: 'user', timestamp: ts, toolUseResult: { taskId: 'k2' }, message: { content: [{ type: 'tool_result', tool_use_id: 'u2', content: 'Monitor started (task k2, expires in 25m)' }] } });
  parseClaude(b, { type: 'assistant', timestamp: ts, message: { id: 'b3', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'u3', name: 'TaskStop', input: { task_id: 'k2' } }] } });
  assert.equal(b.background.u2.s, 'Watch the log');
  parseClaude(b, { type: 'user', timestamp: ts, message: { content: [{ type: 'tool_result', tool_use_id: 'u3', content: 'Stopped' }] } });
  assert.deepEqual(b.background, {});
}

// Patterns across sessions: re-learning, corrections, repeated errors (permission refusals don't count)
{
  const fs = require('fs'), os = require('os'), path = require('path');
  const { scan, cmdKey } = require('./patterns.js');
  assert.equal(cmdKey('cd /x && FOO=1 npm test -- --watch'), 'npm test');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-')), dir = path.join(root, '-proj');
  fs.mkdirSync(dir);
  const at = (base, s) => new Date(base + s * 1000).toISOString();
  const L = o => JSON.stringify({ cwd: '/Users/x/proj', ...o });
  const user = (t, text) => L({ type: 'user', timestamp: t, message: { content: text } });
  const tool = (t, id, command) => L({ type: 'assistant', timestamp: t, message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } });
  const fail = (t, id, out) => L({ type: 'user', timestamp: t, message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true, content: out }] } });
  const say = (t, text) => L({ type: 'assistant', timestamp: t, message: { content: [{ type: 'text', text }] } });
  for (let k = 0; k < 3; k++) {
    const b = Date.now() - (k + 1) * 3600e3;
    fs.writeFileSync(path.join(dir, `s${k}.jsonl`), [
      user(at(b, 0), 'I want you to scan the project and understand it'), say(at(b, 60), 'Done.'),
      user(at(b, 100), 'grep for the handler'), tool(at(b, 101), 'g' + k, `grep -rn foo --include=*.ts${k}`), fail(at(b, 102), 'g' + k, `Exit code 1\n(eval):1: no matches found: --include=*.ts${k}`),
      tool(at(b, 103), 'p' + k, 'git push'), fail(at(b, 104), 'p' + k, 'Permission for this action was denied by the Claude Code auto mode classifier.'),
      say(at(b, 105), 'I used the old API.'), user(at(b, 200), 'no, use the v2 API'), user(at(b, 300), "that's not right?"),
    ].join('\n') + '\n');
  }
  const r = scan({ root, days: 1 });
  assert.equal(r.scanned.sessions, 3);
  assert.equal(r.relearn.length, 1); assert.equal(r.relearn[0].scans.length, 3); assert.equal(r.relearn[0].scans[0].min, 1);
  assert.equal(r.corrections.length, 1); assert.equal(r.corrections[0].total, 3); assert.equal(r.corrections[0].items[0].prev, 'I used the old API.');
  assert.equal(r.failures.length, 1, 'one repeated error; the permission refusals are not failures');
  assert.equal(r.failures[0].sessions, 3); assert.deepEqual(r.failures[0].cmds, ['grep']);
  fs.rmSync(root, { recursive: true });
}

// Running sessions: a live entry sets the status; a file caught mid-write is not a close; a vanished entry is.
{
  const fs = require('fs'), path = require('path');
  const reg = path.join(regHome, 'sessions'); fs.mkdirSync(reg);
  const s = ensureAgent('c:live1', { sid: 'live1', status: 'working' }), f = path.join(reg, `${process.pid}.json`);
  fs.writeFileSync(f, JSON.stringify({ pid: process.pid, sessionId: 'live1', status: 'waiting' }));
  readRegistry();
  assert.deepEqual(s.term, { status: 'waiting' });
  fs.writeFileSync(f, '{"pid": ');
  readRegistry();
  assert.deepEqual(s.term, { status: 'waiting' }, 'a half-written file must not close the session');
  fs.writeFileSync(path.join(reg, '999999.json'), JSON.stringify({ pid: 999999, sessionId: 'gone', status: 'busy' }));
  fs.writeFileSync(f, JSON.stringify({ pid: process.pid, sessionId: 'live1', status: 'busy' }));
  readRegistry();
  assert.equal(s.term.status, 'busy');
  fs.rmSync(f);
  readRegistry();
  assert.equal(s.term, null);
  assert.ok(s.closedAt > 0);
  assert.equal(pickFolder(new Set(['main.js', 'a', 'b']), '/a/b/c'), '/a/b');
  assert.equal(pickFolder(new Set(['bc']), '/a/b'), null);
  fs.rmSync(regHome, { recursive: true });
}

console.log(`ok (${agents.size} agents parsed)`);
process.exit(0);
