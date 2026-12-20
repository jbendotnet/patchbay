// Patterns: work your agents keep redoing from one session to the next.
// Read-only. Runs in a worker thread so scanning weeks of history never stalls the live view.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { isMainThread, parentPort, workerData } = require('worker_threads');

// A request to (re)discover the project: "scan the project", "understand the codebase", "explore this repo"… typos included.
const SCAN_RE = /\b(scan|explor|unders|analy|familiar|get to know|compren|parcour|d[ée]couvr)\w*[^.?!\n]{0,40}?\b(pro\w*ct|projet|repo\w*|code ?base|folder|dossier)\b/i;
// A follow-up that corrects the agent. Crude on purpose: every match is shown with its evidence so you can judge it.
const CORRECTION_RE = /^(no\b|nope\b|not that\b|that'?s not\b|that is not\b|it'?s not\b|don'?t\b|do not\b|stop\b|actually\b|instead\b|wrong\b|you (should|shouldn'?t|forgot|missed|didn'?t)\b|why did you\b|i said\b|i told you\b|i meant\b|i asked\b|revert\b|undo\b|non\b|pas (ça|ca)\b|arr[eê]te\b|en fait\b|plut[ôo]t\b|ce n'?est pas\b|tu (dois|aurais|as oubli)|j'?ai dit\b)/i;
const READS = new Set(['Read', 'Grep', 'Glob', 'LS', 'NotebookRead']);

const { oneLine } = require('./format');
const blockText = c => typeof c === 'string' ? c : Array.isArray(c) ? c.map(b => b?.text ?? '').join('\n') : '';
const isNoise = s => /^\s*(<|\[|Caveat: |This session is being continued)/.test(s);
// A short question ("that's not going to affect SEO, right?") asks; it doesn't correct.
const isCorrection = s => { s = s.trim().replace(/[’‘]/g, "'"); return CORRECTION_RE.test(s) && !(s.endsWith('?') && s.length < 120); };
const isScan = s => SCAN_RE.test(s.slice(0, 300));
// The line of a failed command's output that says what went wrong; empty when it printed nothing (grep with no match, a false test).
function errorLine(s) {
  const lines = String(s || '').split('\n').map(l => l.trim()).filter(l => l && !/^Exit code \d+$/.test(l));
  return oneLine(lines.find(l => /error|not found|no such|denied|failed|cannot|can't|invalid|exception|refused|fatal|no matches|unknown|missing/i.test(l)) || lines[lines.length - 1] || '', 160);
}
// Paths, globs, names and numbers vary from run to run; the rest of an error is its signature.
const errorSig = e => e.toLowerCase().replace(/\S*\*\S*/g, '<glob>').replace(/(\/[\w.@~+-]+)+\/?/g, '<path>').replace(/'[^']*'|"[^"]*"/g, '<name>').replace(/\d+/g, 'n').slice(0, 100);
// Refused by your permissions or by you, not a command that went wrong.
const BLOCKED = /Permission for this (action|command) was denied|auto mode classifier|gave no verdict|doesn't want to proceed|next message may contain|blocked by a hook/i;
const rel = (cwd, f) => { const r = cwd && path.relative(cwd, f); return r && !r.startsWith('..') && !path.isAbsolute(r) ? r : path.basename(f); };

// The part of a shell command that says what it is: "npm test", "git push", "python3 build.py".
function cmdKey(c) {
  c = String(c || '').trim().replace(/^cd\s+[^;&|]+?\s*(&&|;)\s*/, '').replace(/^(\w+=\S*\s+)+/, '');
  const w = c.split(/\s+/).filter(Boolean);
  if (!w.length) return '';
  const arg = w.slice(1).find(x => !x.startsWith('-'));
  const a = arg && /^[\w./:@-]+$/.test(arg) ? ' ' + path.basename(arg).slice(0, 30) : '';
  return path.basename(w[0]) + a;
}

// One session, boiled down to its runs (one per prompt you sent) and its failed shell commands.
function readSession(file) {
  let text; try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const s = { engine: 'claude', source: file, sid: path.basename(file, '.jsonl'), cwd: '', title: '', runs: [], fails: [] };
  const pending = new Map();
  let run = null, lastText = '';
  for (const line of text.split('\n')) {
    const isUser = line.includes('"type":"user"'), isAsst = line.includes('"type":"assistant"');
    const isTitle = line.includes('"ai-title"') || line.includes('"custom-title"');
    if (!isUser && !isAsst && !isTitle) continue;
    // Successful tool results are most of a transcript's bytes and say nothing here.
    if (isUser && line.includes('"tool_result"') && !line.includes('"is_error":true')) continue;
    let d; try { d = JSON.parse(line); } catch { continue; }
    if (!s.cwd && d.cwd) s.cwd = d.cwd;
    if (d.type === 'ai-title' || d.type === 'custom-title') { s.title = d.customTitle || d.aiTitle || s.title; continue; }
    const t = d.timestamp ? Date.parse(d.timestamp) : 0;
    const c = d.message?.content;
    if (d.type === 'user' && !d.isMeta) {
      for (const b of typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c : []) {
        if (b.type === 'tool_result' && b.is_error && pending.has(b.tool_use_id)) { const error = errorLine(blockText(b.content)); if (error && !BLOCKED.test(error)) s.fails.push({ t, cmd: pending.get(b.tool_use_id), error }); }
        else if (b.type === 'text' && b.text?.trim() && !isNoise(b.text)) s.runs.push(run = { t0: t, t1: t, busy: 0, prompt: b.text.trim().slice(0, 800), prev: lastText, reads: 0, actions: 0, files: new Set() });
      }
    } else if (d.type === 'assistant') {
      // A run ends with the agent's last move, not when you come back days later.
      // Time at work: gaps of 10 min or more are you away, or a scheduled wake-up, not work.
      if (run && t > run.t1) { if (t - run.t1 < 600e3) run.busy += t - run.t1; run.t1 = t; }
      for (const b of Array.isArray(c) ? c : []) {
        if (b.type === 'text' && b.text?.trim()) lastText = b.text.trim().slice(0, 400);
        if (b.type !== 'tool_use' || !run) continue;
        const i = b.input || {};
        run.actions++;
        if (b.name === 'Bash') pending.set(b.id, String(i.command || ''));
        if ((b.name === 'Agent' || b.name === 'Task') && /explore/i.test(i.subagent_type || '')) run.reads++;
        if (READS.has(b.name)) { run.reads++; const f = i.file_path || i.notebook_path; if (f) run.files.add(rel(s.cwd, String(f))); }
      }
    }
  }
  if (!s.title && s.runs[0]) s.title = oneLine(s.runs[0].prompt, 80);
  helperReads(s);
  return s;
}

// Exploring is often handed to helpers: count what they read during a session's first run and its scan runs.
function helperReads(s) {
  const dir = path.join(s.source.slice(0, -6), 'subagents');
  let list = [];
  try { list = fs.readdirSync(dir).filter(f => f.endsWith('.jsonl')); } catch { return; }
  for (const f of list) {
    const file = path.join(dir, f);
    const ts = firstTs(file);
    const i = s.runs.findIndex((r, k) => ts >= r.t0 && ts < (s.runs[k + 1]?.t0 ?? Infinity));
    const run = s.runs[i];
    if (!run || (i > 0 && !isScan(run.prompt))) continue;
    let text; try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
    for (const line of text.split('\n')) {
      if (!line.includes('"type":"assistant"') || !line.includes('"tool_use"')) continue;
      let d; try { d = JSON.parse(line); } catch { continue; }
      for (const b of d.message?.content || []) if (b.type === 'tool_use' && READS.has(b.name)) {
        run.reads++;
        const p = b.input?.file_path || b.input?.notebook_path;
        if (p) run.files.add(rel(s.cwd, String(p)));
      }
    }
  }
}
function firstTs(file) {
  const buf = Buffer.alloc(16384);
  let n = 0;
  try { const fd = fs.openSync(file, 'r'); try { n = fs.readSync(fd, buf, 0, buf.length, 0); } finally { fs.closeSync(fd); } } catch { return NaN; }
  const m = /"timestamp":"([^"]+)"/.exec(buf.subarray(0, n).toString('utf8'));
  return m ? Date.parse(m[1]) : NaN;
}

function instructionTime(cwd, list) {
  let m = 0;
  const files = ['CLAUDE.md', '.claude/CLAUDE.md'];
  if (list.some(s => s.engine === 'opencode')) files.push('AGENTS.md');
  for (const f of files) { try { m = Math.max(m, fs.statSync(path.join(cwd, f)).mtimeMs); } catch {} }
  return m || null;
}
const avg = xs => xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0;
const newest = list => list.sort((a, b) => b.t - a.t).slice(0, 40);
const grams = s => { const g = new Set(); for (let i = 0; i < s.length - 2; i++) g.add(s.slice(i, i + 3)); return g; };
const dice = (a, b) => { let n = 0; for (const x of a) if (b.has(x)) n++; return 2 * n / ((a.size + b.size) || 1); };
const norm = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 120);

const sessionId = s => (s.engine === 'opencode' ? 'o:' : 'c:') + s.sid;
function analyze(sessions, mdTime = instructionTime) {
  const ref = (s, t, extra) => ({ sid: sessionId(s), t, title: s.title, project: path.basename(s.cwd), ...extra });
  const byProj = new Map();
  for (const s of sessions) { if (!byProj.has(s.cwd)) byProj.set(s.cwd, []); byProj.get(s.cwd).push(s); }
  const relearn = [], corrections = [], failures = [];
  for (const [cwd, list] of byProj) {
    const name = path.basename(cwd) || cwd;

    // Re-learning: scans you asked for, and sessions that opened with a burst of reading.
    const scans = [], explores = [], seen = new Map();
    for (const s of list) {
      const first = s.runs[0], scanRuns = s.runs.filter(r => isScan(r.prompt));
      for (const r of scanRuns) scans.push(ref(s, r.t0, { text: oneLine(r.prompt, 160), min: +(r.busy / 60e3).toFixed(1), actions: r.actions }));
      if (!scanRuns.includes(first) && first.reads >= 10) explores.push(ref(s, first.t0, { text: oneLine(first.prompt, 160), reads: first.reads }));
      for (const f of new Set([...first.files, ...scanRuns.flatMap(r => [...r.files])])) seen.set(f, (seen.get(f) || 0) + 1);
    }
    const files = [...seen].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 8);
    if (scans.length >= 2 || (explores.length >= 3 && files.length)) {
      const md = mdTime(cwd, list);
      const p = { cwd, name, sessions: new Set([...scans, ...explores].map(e => e.sid)).size, minutes: Math.round(scans.reduce((n, e) => n + e.min, 0)),
        actions: scans.reduce((n, e) => n + e.actions, 0), scans: newest(scans), explores: newest(explores), files, instructionsMtime: md };
      if (md) {
        const side = after => list.filter(s => (s.runs[0].t0 >= md) === after).map(s => s.runs[0].reads);
        const b = side(false), a = side(true);
        p.before = { n: b.length, avg: avg(b) }; p.after = { n: a.length, avg: avg(a) };
        p.scansAfter = scans.filter(e => e.t >= md).length;
      }
      relearn.push(p);
    }

    // Corrections: follow-ups that tell the agent it went the wrong way.
    const items = [];
    let followups = 0;
    for (const s of list) {
      let last = null;
      s.runs.forEach((r, i) => {
        if (i === 0) return;
        followups++;
        if (!isCorrection(r.prompt)) return;
        const item = ref(s, r.t0, { text: oneLine(r.prompt, 240), prev: oneLine(r.prev, 180) });
        // A correction re-sent within 2 min (after an interruption, often reworded) counts once: keep the last wording.
        if (last && r.t0 - last.t < 120e3) Object.assign(last, item, { prev: last.prev }); else items.push(last = item);
      });
    }
    if (items.length >= 3) corrections.push({ cwd, name, total: items.length, followups, items: newest(items) });

    // Failures: the same error coming back in several sessions, whatever command hit it (compound commands hide which part failed).
    const groups = new Map();
    for (const s of list) for (const f of s.fails) {
      const cmd = cmdKey(f.cmd);
      if (!cmd) continue;
      const key = errorSig(f.error);
      let g = groups.get(key);
      if (!g) groups.set(key, g = { sids: new Set(), items: [] });
      g.sids.add(s.sid);
      g.items.push(ref(s, f.t, { runT: f.runT, text: oneLine(f.cmd, 200), cmd, error: f.error }));
    }
    for (const g of groups.values()) if (g.sids.size >= 3 || (g.sids.size >= 2 && g.items.length >= 5)) {
      const items = newest(g.items);
      failures.push({ cwd, name, cmds: [...new Set(items.map(x => x.cmd.split(' ')[0]))].slice(0, 4), error: items[0].error, sessions: g.sids.size, times: g.items.length, items });
    }
  }

  // Repeated prompts. Openings are matched loosely (typos and small edits), later prompts exactly.
  // shortcut: loose matching only for a session's first prompt keeps this fast, extend it if repeated mid-session requests get missed.
  const clusters = [], exact = new Map();
  for (const s of sessions) s.runs.forEach((r, i) => {
    if (isScan(r.prompt) || isCorrection(r.prompt)) return;
    const k = norm(r.prompt);
    // Short ones ("okay commit and push") are already one line: nothing to gain.
    if (k.length < 30 || k.split(' ').length < 6) return;
    let c = exact.get(k);
    if (!c && i === 0) { const g = grams(k); c = clusters.find(x => x.g && Math.abs(x.key.length - k.length) < k.length / 2 && dice(g, x.g) >= 0.7); }
    if (!c) clusters.push(c = { key: k, g: i === 0 ? grams(k) : null, items: [] });
    exact.set(k, c);
    c.items.push(ref(s, r.t0, { text: oneLine(r.prompt, 220) }));
  });
  const prompts = clusters.filter(c => c.items.length >= 3 && new Set(c.items.map(x => x.sid)).size >= 2).map(c => ({
    text: c.items[c.items.length - 1].text, count: c.items.length, sessions: new Set(c.items.map(x => x.sid)).size,
    projects: [...new Set(c.items.map(x => x.project))], items: newest(c.items) }));

  return {
    relearn: relearn.sort((a, b) => b.minutes - a.minutes || b.sessions - a.sessions),
    corrections: corrections.sort((a, b) => b.total - a.total),
    failures: failures.sort((a, b) => b.sessions - a.sessions || b.times - a.times),
    prompts: prompts.sort((a, b) => b.count - a.count),
  };
}

function openCodeSession(team, events) {
  const lead = team[0], cwd = lead.location.directory;
  const s = { engine: 'opencode', source: team, sid: lead.id, cwd, title: lead.title, runs: [], fails: [] };
  const calls = new Map();
  let run, prev = '';
  for (const e of events) {
    if (e.k === 'user') {
      s.runs.push(run = { t0: e.t, t1: e.t, busy: 0, prompt: e.s.slice(0, 800), prev, reads: 0, actions: 0, files: new Set() });
      continue;
    }
    if (!run) continue;
    const call = e.k === 'tres' || e.k === 'bgend' ? calls.get(e.id) : null;
    const owner = call?.run ?? run;
    if (e.t - owner.t1 < 600e3) owner.busy += e.t - owner.t1;
    owner.t1 = e.t;
    if (e.k === 'text') prev = e.s.slice(0, 400);
    if (e.k === 'tool') {
      run.actions++;
      calls.set(e.id, { run, cmd: e.n === 'Bash' ? e.d || e.s : null });
      if (READS.has(e.n)) run.reads++;
      if (e.n === 'Read') run.files.add(rel(cwd, e.path || e.s));
    }
    if (e.k === 'tres' && !e.ok && call?.cmd) {
      const error = errorLine(e.s);
      if (error && !BLOCKED.test(error)) s.fails.push({ t: e.t, cmd: call.cmd, runT: owner.t0, error });
    }
  }
  return s;
}

// Throwaway sessions in temporary folders (scripts, tests) say nothing about how you work.
const tmp = [os.tmpdir(), '/tmp', '/private/tmp', '/var/folders', '/private/var/folders'];
const includeFolder = cwd => cwd && !tmp.some(p => cwd === p || cwd.startsWith(p + path.sep));

async function scanOpenCode(days, oc = require('./opencode')) {
  const list = (await oc.sessions(Date.now() - days * 86400e3)).filter(s => includeFolder(s.location.directory));
  const children = new Map(), sessions = [];
  let skipped = 0;
  for (const s of list) if (s.parentID && !s.fork) {
    if (!children.has(s.parentID)) children.set(s.parentID, []);
    children.get(s.parentID).push(s);
  }
  async function read(s) {
    try { return await oc.events(s.id); }
    catch { skipped++; return []; }
  }
  for (const lead of list) {
    if (lead.parentID && !lead.fork) continue;
    const events = await read(lead);
    if (!events.some(e => e.k === 'user')) continue;
    const team = [lead];
    for (const parent of team) team.push(...children.get(parent.id) || []);
    for (const child of team.slice(1)) {
      const reads = (await read(child)).filter(e => e.k === 'tool' && READS.has(e.n));
      events.push(...reads);
    }
    sessions.push(openCodeSession(team, events.sort((a, b) => a.t - b.t)));
  }
  return { sessions, skipped };
}

function scan({ root, days = 60 }, extra = [], start = Date.now()) {
  const since = start - days * 86400e3, sessions = [];
  const include = s => s && s.runs.length && includeFolder(s.cwd);
  sessions.push(...extra);
  let dirs = [];
  try { dirs = fs.readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory()); } catch {}
  for (const d of dirs) {
    let ents = [];
    try { ents = fs.readdirSync(path.join(root, d.name)); } catch {}
    for (const f of ents) {
      if (!f.endsWith('.jsonl')) continue;
      const file = path.join(root, d.name, f);
      try { if (fs.statSync(file).mtimeMs < since) continue; } catch { continue; }
      const s = readSession(file);
      if (include(s)) sessions.push(s);
    }
  }
  const res = summarize(sessions, days, start);
  if (extra.length) res.claudeOnly = summarize(sessions.slice(extra.length), days, start);
  return res;
}

function summarize(sessions, days, start) {
  const res = analyze(sessions);
  res.days = days; res.at = Date.now(); res.ms = res.at - start;
  res.scanned = { sessions: sessions.length, runs: sessions.reduce((n, s) => n + s.runs.length, 0), hours: +(sessions.reduce((n, s) => n + s.runs.reduce((m, r) => m + r.busy, 0), 0) / 3600e3).toFixed(1) };
  res.sources = Object.fromEntries(sessions.map(s => [sessionId(s), s.source]));
  return res;
}

async function runScan() {
  const start = Date.now();
  let extra = [], warning;
  if (workerData.openCode) {
    try {
      const { sessions, skipped } = await scanOpenCode(workerData.days);
      extra = sessions;
      if (skipped) warning = `Skipped ${skipped} unreadable OpenCode session${skipped === 1 ? '' : 's'}.`;
    }
    catch { warning = 'Could not read OpenCode history. Showing Claude Code only.'; }
  }
  parentPort.postMessage({ ...scan(workerData, extra, start), warning });
}
if (!isMainThread && workerData?.root) runScan();
module.exports = { scan, analyze, readSession, openCodeSession, scanOpenCode, cmdKey, isScan, isCorrection };
