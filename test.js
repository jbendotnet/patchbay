// Self-check for transcript parsing and patterns. Run: npm test
'use strict';
const assert = require('assert');
// Claude Code's list of running sessions is read from a temp folder (set before server.js reads its config).
const regHome = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'pb-reg-'));
process.env.CLAUDE_CONFIG_DIR = regHome;
const { parseClaude, parseCodex, ensureAgent, agents, readRegistry, pickFolder, report, serverLabel, readNew, runTimes } = require('./server');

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
      // Toolbox: an MCP call that took 4 s, a skill, a Stop hook, a cost record, and what was installed.
      L({ type: 'assistant', timestamp: at(b, 310), message: { content: [{ type: 'tool_use', id: 'm' + k, name: 'mcp__4acea282-0849-4f66-88dc-8697d30265aa__ZohoMCP_executeTool', input: {} }, { type: 'tool_use', id: 'k' + k, name: 'Skill', input: { skill: 'plug:review' } }] } }),
      L({ type: 'user', timestamp: at(b, 314), message: { content: [{ type: 'tool_result', tool_use_id: 'm' + k, is_error: k === 0, content: 'x'.repeat(400) }] } }),
      L({ type: 'system', subtype: 'stop_hook_summary', timestamp: at(b, 315), hookInfos: [{ command: 'node /h/notify.js', durationMs: 50 }], hookErrors: [] }),
      L({ type: 'attachment', timestamp: at(b, 0), attachment: { type: 'skill_listing', names: ['plug:review', 'unused-one', 'typed-skill'] } }),
      L({ type: 'attachment', timestamp: at(b, 0), attachment: { type: 'deferred_tools_delta', addedNames: ['mcp__claude_ai_Box__search', 'mcp__4acea282-0849-4f66-88dc-8697d30265aa__ZohoMCP_executeTool'] } }),
      L({ type: 'cost-state', totalCostUSD: 1.5, startTime: 1 }),
      ...(k === 0 ? [user(at(b, 320), '<command-name>/typed-skill</command-name>')] : []),
    ].join('\n') + '\n');
  }
  const r = scan({ root, days: 1 });
  assert.equal(r.scanned.sessions, 3);
  assert.equal(r.relearn.length, 1); assert.equal(r.relearn[0].scans.length, 3); assert.equal(r.relearn[0].scans[0].min, 1);
  assert.equal(r.corrections.length, 1); assert.equal(r.corrections[0].total, 3); assert.equal(r.corrections[0].items[0].prev, 'I used the old API.');
  assert.equal(r.failures.length, 1, 'one repeated error; the permission refusals are not failures');
  assert.equal(r.failures[0].sessions, 3); assert.deepEqual(r.failures[0].cmds, ['grep']);
  const T = r.toolbox;
  assert.equal(T.cost.total, 4.5); assert.equal(T.cost.projects[0].sessions, 3);
  assert.deepEqual(T.mcp.map(m => [m.label, m.calls, m.errors, m.medianMs]), [['ZohoMCP', 3, 1, 4000]]);
  assert.deepEqual(T.skills.map(x => [x.name, x.calls, x.sessions]), [['plug:review', 3, 3]]);
  assert.deepEqual(T.unusedSkills, ['unused-one'], 'a skill you typed as a slash command counts as used'); assert.deepEqual(T.unusedServers, ['Box']);
  assert.deepEqual(T.hooks.map(h => [h.name, h.runs]), [['Stop: notify.js', 3]]);
  fs.rmSync(root, { recursive: true });
}

// Session numbers: tokens counted once per response, costs, compactions, hooks, skills, approvals, and the report built on them.
{
  const fs = require('fs'), path = require('path');
  const dir = path.join(regHome, 'projects', '-proj'); fs.mkdirSync(dir, { recursive: true });
  const T = s => new Date(Date.parse('2026-12-17T10:00:00Z') + s * 1000).toISOString();
  const use = { input_tokens: 10, cache_read_input_tokens: 900, cache_creation_input_tokens: 90, output_tokens: 20, cache_creation: { ephemeral_5m_input_tokens: 90 } };
  const lines = [
    { type: 'attachment', timestamp: T(0), attachment: { type: 'skill_listing', isInitial: true, skillCount: 3, content: 'x'.repeat(400) } },
    { type: 'attachment', timestamp: T(0), attachment: { type: 'hook_success', hookName: 'SessionStart:startup', durationMs: 900, exitCode: 0, command: 'hook.sh' } },
    { type: 'user', timestamp: T(1), cwd: '/tmp/p', message: { role: 'user', content: 'Ship it' } },
    { type: 'assistant', timestamp: T(2), message: { id: 'r1', model: 'claude-x', stop_reason: 'tool_use', usage: use, diagnostics: { cache_miss_reason: { type: 'model_changed', cache_missed_input_tokens: 500 } },
      content: [{ type: 'tool_use', id: 'b1', name: 'Bash', input: { command: 'npm test' } }] } },
    { type: 'assistant', timestamp: T(2), message: { id: 'r1', model: 'claude-x', stop_reason: 'tool_use', usage: use, content: [{ type: 'tool_use', id: 's1', name: 'Skill', input: { skill: 'plug:review' } }] } },
    { type: 'call-started', timestamp: T(7), toolUseId: 'b1', name: 'Bash', input: { command: 'npm test' } },
    { type: 'user', timestamp: T(12), permissionDecision: { decision: 'accept', source: 'user_temporary' }, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'b1', content: 'ok '.repeat(100) }] } },
    { type: 'user', timestamp: T(12), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 's1', content: 'Launching skill: plug:review' }] } },
    { type: 'user', timestamp: T(12), isMeta: true, message: { role: 'user', content: [{ type: 'text', text: 'Base directory for this skill: /x/skills/review\n' + 'y'.repeat(796) }] } },
    { type: 'assistant', timestamp: T(13), message: { id: 'r2', model: 'claude-x', stop_reason: 'tool_use', usage: use, content: [{ type: 'tool_use', id: 'm1', name: 'mcp__0d45919f-baac-42b5-b889-069059b28900__ZohoMail_sendEmail', input: {} }] } },
    { type: 'user', timestamp: T(15), toolDenialKind: 'automode-blocked', permissionDecision: { decision: 'reject', reasonType: 'classifier', classifierCategory: 'unauthorized_access', source: 'config' },
      message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'm1', is_error: true, content: 'Permission denied' }] } },
    { type: 'system', subtype: 'compact_boundary', timestamp: T(16), compactMetadata: { trigger: 'auto', preTokens: 180000, postTokens: 30000, durationMs: 4000 } },
    { type: 'system', subtype: 'api_error', timestamp: T(17), error: { message: 'Connection error.' }, retryAttempt: 1, maxRetries: 10 },
    { type: 'pr-link', timestamp: T(18), prNumber: 7, prUrl: 'https://example.test/pr/7' },
    { type: 'pr-link', timestamp: T(19), prNumber: 7, prUrl: 'https://example.test/pr/7' },
    { type: 'user', timestamp: T(20), message: { role: 'user', content: '<command-name>/slashed</command-name>' } },
    { type: 'user', timestamp: T(20), isMeta: true, message: { role: 'user', content: 'Base directory for this skill: /x/skills/slashed\nbody' } },
    // Without your slash command or a Skill call before it, a skill's text does not say who loaded it: not counted.
    { type: 'user', timestamp: T(20), isMeta: true, message: { role: 'user', content: 'Base directory for this skill: /x/skills/unknown\nbody' } },
    { type: 'assistant', timestamp: T(21), message: { id: 'r3', model: 'claude-x', stop_reason: 'end_turn', usage: { ...use, output_tokens: 40 }, content: [{ type: 'text', text: 'Done' }] } },
    { type: 'system', subtype: 'stop_hook_summary', timestamp: T(22), hookInfos: [{ command: 'notify.sh', durationMs: 300 }], hookErrors: [] },
    { type: 'system', subtype: 'stop_hook_summary', timestamp: T(23), hookInfos: [{ command: 'notify.sh', durationMs: 200 }, { command: 'other.sh', durationMs: 100 }], hookErrors: ['boom'] },
    { type: 'assistant', timestamp: T(24), message: { id: 'r4', model: 'claude-x', stop_reason: 'tool_use', usage: use, content: [{ type: 'tool_use', id: 'q1', name: 'AskUserQuestion', input: { questions: [] } }] } },
    { type: 'user', timestamp: T(30), permissionDecision: { decision: 'accept', source: 'user_temporary' }, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'q1', content: 'A' }] } },
    { type: 'cost-state', totalCostUSD: 2, startTime: 1, modelUsage: { 'claude-x': { costUSD: 2, inputTokens: 30, outputTokens: 80 } } },
  ];
  const f = path.join(dir, 'rep1.jsonl');
  fs.writeFileSync(f, lines.map(l => JSON.stringify({ sessionId: 'rep1', cwd: '/tmp/p', ...l })).join('\n') + '\n');
  readNew(f, true);
  const live = agents.get('c:rep1');
  assert.deepEqual(live.tok, { in: 40, cr: 3600, cw: 360, out: 100 }, 'usage counted once per response');
  assert.equal(live.cost, 2); assert.equal(live.ctxMax, 180000); assert.equal(live.compactions, 1); assert.equal(live.misses, 1);
  assert.equal(live.start.skills, 3);
  assert.ok(!live.events.some(e => e.k === 'use' || e.k === 'hook'), 'history-only kinds stay out of the live window');
  const r = report('c:rep1');
  assert.equal(r.runs.length, 1);
  assert.equal(r.cost.usd, 2); assert.equal(r.cost.responsesSince, 0, 'the record came after the last response');
  assert.equal(r.decisions.you, 1, 'the approved Bash call'); assert.equal(r.decisions.answered, 1, 'an answer is not an approval'); assert.equal(r.decisions.blocked.length, 1); assert.equal(r.decisions.blocked[0].cat, 'unauthorized_access');
  assert.deepEqual(r.extensions.skills.map(s => [s.name, s.calls, s.by]).sort(), [['plug:review', 1, 'agent'], ['slashed', 1, 'you']]);
  assert.equal(r.extensions.mcp[0].label, 'ZohoMail'); assert.equal(r.extensions.mcp[0].errors, 1);
  assert.equal(r.extensions.mcp[0].timedFrom, 'call', 'its start is not recorded, so it is timed from the call');
  assert.deepEqual(r.extensions.hooks.map(h => h.name).sort(), ['SessionStart:startup', 'Stop: notify.sh', 'Stop: other.sh']);
  assert.equal(r.results.prs.length, 1); assert.equal(r.retries, 1); assert.equal(r.cache.tokensMissed, 500);
  // Two Stop hooks and one error: the record does not say which one failed.
  const notify = r.extensions.hooks.find(h => h.name === 'Stop: notify.sh');
  assert.deepEqual([notify.runs, notify.failed, notify.failedUnknown], [2, 0, 1]);
  assert.equal(r.context.compactions[0].post, 30000);
  // Calls open from 2 s to 12 s (Bash, Skill) and 13 s to 15 s (the blocked call): 12 s.
  assert.equal(r.runs[0].time.toolCalls, 12000); assert.equal(r.runs[0].time.answers, 6000, 'the question, from 24 s to 30 s');
  // A run has the session's sections, limited to it: the startup hook ran before the prompt.
  const run = r.runs[0];
  assert.deepEqual(run.extensions.hooks.map(h => h.name).sort(), ['Stop: notify.sh', 'Stop: other.sh']);
  assert.equal(run.extensions.mcp[0].errors, 1); assert.equal(run.decisions.you, 1); assert.equal(run.decisions.blocked.length, 1);
  assert.equal(run.context.compactions.length, 1); assert.equal(run.results.prs.length, 1); assert.equal(run.retries, 1);
  assert.ok(!('cost' in run) && !('startup' in run), 'no cost or startup per run');
  assert.equal(serverLabel('claude_ai_Google_Drive', []), 'Google Drive');
  // A helper started in the background: its call returns at once, its own lines say it worked from 2 s to 5 s.
  assert.equal(runTimes([], 0, 10000, [[2000, 5000], [4000, 6000]]).helpers, 4000);
  assert.equal(serverLabel('4acea282-0849-4f66-88dc-8697d30265aa', ['update', 'guide']), 'Connector 4acea282');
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
