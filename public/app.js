'use strict';
// Patchbay: a live picture of your agents. Left: sessions by project. Center: the selected session as a graph of its
// agents, who started whom and what each one is doing. Bottom: every prompt you sent is a run you can replay.

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const base = p => String(p || '').split(/[\\/]/).filter(Boolean).pop() || String(p || '');
const kfmt = n => !n ? '0' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n);
const clock = t => t ? new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }) : '';
const ago = t => { if (!t) return ''; const s = (Date.now() - t) / 1000; return s < 45 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`; };
const agoShort = t => { if (!t) return ''; const s = (Date.now() - t) / 1000; return s < 60 ? 'now' : s < 3600 ? `${Math.round(s / 60)}m` : s < 86400 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86400)}d`; };
const dur = ms => ms < 60e3 ? `${Math.max(1, Math.round(ms / 1000))} s` : ms < 3600e3 ? `${Math.round(ms / 60e3)} min` : `${(ms / 3600e3).toFixed(1)} h`;
const mmss = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const shortModel = m => { const x = /claude-(\w+)-(\d+)-(\d+)/.exec(m || ''); return x ? `${x[1]} ${x[2]}.${x[3]}` : (m || ''); };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const cut = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) + '…' : s; };
const plain = s => String(s || '').replace(/\*\*|__|`/g, '').replace(/^\s*(#+|[-*]|\d+\.)\s+/gm, '');
// Claude Code prefixes a helper's task with its working directory, and pastes come wrapped in tags.
const task = s => String(s || '').replace(/^Working directory:[^\n]*\n+/, '').replace(/<\/?pasted_content[^>]*>/g, '').trim();
const host = s => { try { return new URL(s).hostname; } catch { return cut(s, 40); } };
const STATUS_WORD = { working: 'Working', idle: 'Finished', done: 'Done', error: 'Failed', waiting: 'Needs you', stalled: 'Went quiet' };
const ORIGIN = { cli: 'Started in a terminal', 'claude-desktop': 'Started in the Claude app', 'sdk-cli': 'Started by a script', 't3-code': 'Started in T3 Code', 'claude-vscode': 'Started in VS Code' };
const ICON = {
  lead: '<svg viewBox="0 0 16 16"><rect x="3" y="5" width="10" height="8" rx="2.2"/><path d="M8 2.5V5M6.2 9h.01M9.8 9h.01"/></svg>',
  helper: '<svg viewBox="0 0 16 16"><circle cx="8" cy="5.8" r="2.4"/><path d="M3.5 13c.8-2.4 2.5-3.5 4.5-3.5s3.7 1.1 4.5 3.5"/></svg>',
  you: '<svg viewBox="0 0 16 16"><path d="M3 4h10v6H7l-3 2.5V10H3z"/></svg>',
  play: '<svg viewBox="0 0 16 16"><path d="M5 3.5v9l7.5-4.5z" fill="currentColor"/></svg>',
  term: '<svg viewBox="0 0 16 16"><rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M5 7l2 1.5L5 10M8.5 10.5H11"/></svg>',
  file: '<svg viewBox="0 0 16 16"><path d="M4 2.5h5l3 3v8H4z"/><path d="M9 2.5v3h3"/></svg>',
  pen: '<svg viewBox="0 0 16 16"><path d="M10.5 2.5l3 3L6 13H3v-3z"/></svg>',
  search: '<svg viewBox="0 0 16 16"><circle cx="7" cy="7" r="4"/><path d="M10 10l3.5 3.5"/></svg>',
  globe: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.5"/><path d="M2.5 8h11M8 2.5c2 2.2 2 8.8 0 11M8 2.5c-2 2.2-2 8.8 0 11"/></svg>',
  book: '<svg viewBox="0 0 16 16"><path d="M4 2.5h6l2 2v9H4z"/><path d="M6.5 7h3M6.5 9.5h3"/></svg>',
  ask: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.5"/><path d="M6.5 6.5a1.6 1.6 0 1 1 2.2 1.5c-.5.2-.7.6-.7 1.1M8 11.3h.01"/></svg>',
  list: '<svg viewBox="0 0 16 16"><path d="M5.5 4h7.5M5.5 8h7.5M5.5 12h7.5M2.8 4h.01M2.8 8h.01M2.8 12h.01"/></svg>',
  plug: '<svg viewBox="0 0 16 16"><path d="M6 2v3M10 2v3M4.5 5h7v2.5a3.5 3.5 0 0 1-7 0zM8 11v3"/></svg>',
  clock: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.5"/><path d="M8 5v3l2 1.5"/></svg>',
  eye: '<svg viewBox="0 0 16 16"><path d="M1.8 8s2.3-4.2 6.2-4.2S14.2 8 14.2 8 11.9 12.2 8 12.2 1.8 8 1.8 8z"/><circle cx="8" cy="8" r="1.8"/></svg>',
  tool: '<svg viewBox="0 0 16 16"><path d="M10.5 2.5a3 3 0 0 0-3.3 4l-4.4 4.4a1.3 1.3 0 0 0 1.8 1.8l4.4-4.4a3 3 0 0 0 4-3.3l-1.8 1.8-1.7-.4-.4-1.7z"/></svg>',
  pause: '<svg viewBox="0 0 16 16"><path d="M5.5 3.5v9M10.5 3.5v9"/></svg>',
};
async function getJSON(url) {
  let r;
  try { r = await fetch(url); } catch { throw new Error('Cannot reach Patchbay. Check that it is still running.'); }
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
  return r.json();
}

// ---------- state ----------
const S = {
  // What the server streams: agents, their recent events, and who started whom.
  agents: new Map(), events: new Map(), full: new Set(), kids: new Map(),
  // What you are looking at.
  sel: localStorage.sel || null, node: null, view: null, filter: '', closed: new Set(JSON.parse(localStorage.closed || '[]')), showOlder: false, order: [],
  // Runs and replay of the selected session.
  hist: null, histT: 0, run: null, replay: null, wantRun: null, panelAt: 0,
  // The graph as last drawn.
  graphKey: null, last: null, seen: new Set(), count: 0, fitPending: false, openItems: new Set(),
  // Patterns.
  pat: null, patMore: new Set(),
};
const dirty = {};
let raf = 0, soonT = 0;
const soonKeys = new Set();
function invalidate(...keys) { for (const k of keys) dirty[k] = true; raf ||= requestAnimationFrame(frame); }
// Live events arrive in bursts: coalesce their redraws to about 7 per second.
function soon(...keys) { keys.forEach(k => soonKeys.add(k)); soonT ||= setTimeout(() => { soonT = 0; invalidate(...soonKeys); soonKeys.clear(); }, 150); }
const ALL = ['top', 'side', 'home', 'canvas', 'panel', 'runs', 'patterns'];

const title = a => a?.title || (a?.kind === 'subagent' ? a.agentType || 'Helper' : a?.sid ? `Session ${a.sid.slice(0, 8)}` : 'Agent');
// Helpers run inside their lead's process, so the lead's running state is theirs.
const leadOf = a => { while (a?.kind === 'subagent' && S.agents.has(a.parentId)) a = S.agents.get(a.parentId); return a; };
// term: Claude Code lists the session as running, with its status. closedAt: when it stopped being listed.
const ended = a => { const L = leadOf(a); return !!(L?.closedAt && !L.term); };
function display(a) {
  const L = leadOf(a);
  if (a === L && a.term?.status === 'waiting') return 'waiting';
  if (a.status !== 'working') return a.status;
  if (ended(a)) return 'stalled';
  if (Date.now() - a.lastTs < 10 * 60e3) return 'working';
  // Quiet for 10 min: Claude Code's own status says whether it still works; without it, it was probably closed.
  if (a === L && a.term) return a.term.status === 'idle' ? 'idle' : 'working';
  return 'stalled';
}
const busyHelpers = a => (S.kids.get(a.id) || []).reduce((n, k) => n + (display(k) === 'working' ? 1 : 0) + busyHelpers(k), 0);
// A lead that finished its own turn but still has helpers at work is, for you, still working.
// shortcut: a background command counts as awaited for its first 30 min (a dev server runs for hours; nothing says which is which).
const awaiting = a => Object.values(a.background || {}).filter(b => Date.now() - b.t < 30 * 60e3);
const effective = a => { const st = display(a); return (st === 'idle' || st === 'done') && (busyHelpers(a) || awaiting(a).length) ? 'working' : st; };
const teamOf = a => { const out = []; const walk = x => (S.kids.get(x.id) || []).forEach(k => { out.push(k); walk(k); }); walk(a); return out; };
const isTop = a => a.kind === 'session' && (!a.parentId || !S.agents.has(a.parentId));
const PC = ['#7FA2E8', '#E08FB3', '#8CCB7E', '#66C6DB', '#E39A7B', '#C9B2F5', '#9AB0C9'];
const projColor = cwd => { let h = 0; for (const c of cwd || '') h = (h * 31 + c.charCodeAt(0)) | 0; return PC[Math.abs(h) % PC.length]; };
const isRunStart = e => e.k === 'user' && !/^\s*(<(task-notification|agent-message|system-reminder)|\[SYSTEM NOTIFICATION)/.test(e.s);

// ---------- plain language ----------
function describe(n, s, desc) {
  s = String(s || '');
  if (desc) return cut(s, 90);
  if (/^(Bash|shell|exec_command|local_shell|container\.exec)$/i.test(n)) return `Running ${cut(s.replace(/^cd\s+[^;&]+?\s*(&&|;)\s*/, ''), 64)}`;
  if (n === 'SubagentHandback') return 'Handing its result back to the lead';
  if (n === 'Read' || n === 'NotebookRead') return `Reading ${base(s)}`;
  if (n === 'Edit' || n === 'MultiEdit' || n === 'NotebookEdit') return `Editing ${base(s)}`;
  if (n === 'Write') return `Writing ${base(s)}`;
  if (n === 'Grep') return `Searching the code for “${cut(s, 40)}”`;
  if (n === 'Glob') return `Looking for files named ${cut(s, 40)}`;
  if (n === 'WebFetch') return `Reading ${host(s)}`;
  if (n === 'WebSearch') return `Searching the web for “${cut(s, 50)}”`;
  if (n === 'Agent' || n === 'Task') return `Handing a task to a helper: ${cut(s.replace(/^[\w-]+: /, ''), 60)}`;
  if (/^(TodoWrite|TaskCreate|TaskUpdate|update_plan)$/.test(n)) return 'Updating its to-do list';
  if (n === 'AskUserQuestion') return 'Asking you a question';
  if (n === 'ExitPlanMode') return 'Showing you a plan to approve';
  if (n === 'ToolSearch') return 'Loading more tools';
  if (n === 'Skill') return `Using the ${cut(s, 30)} skill`;
  if (n === 'Monitor') return `Watching in the background: ${cut(s, 60)}`;
  if (/^(BashOutput|TaskOutput)$/.test(n)) return 'Checking on a background command';
  if (/^(TaskStop|KillShell|KillBash)$/.test(n)) return 'Stopping a background command';
  if (n === 'apply_patch') return 'Editing files';
  const mcp = /^mcp__(.+?)__(.+)$/.exec(n);
  if (mcp) return `Using ${mcp[1].replace(/^claude_ai_/, '').replace(/[_-]+/g, ' ')}: ${mcp[2].replace(/[_-]+/g, ' ')}`;
  return `Using ${n}`;
}
function nowText(a) {
  const act = a.activity || '';
  if (!act || act === 'thinking') return 'Thinking…';
  if (act === 'writing') return 'Writing its answer…';
  const i = act.indexOf(': ');
  return i > 0 ? describe(act.slice(0, i), act.slice(i + 2), a.activityDesc) : act;
}
function sentence(a) {
  const st = display(a);
  // A prompt in its terminal (a permission request, for one): the transcript shows the step it wants to take.
  if (st === 'waiting' && a.status !== 'waiting') return a.status === 'working' && /^(?!(Agent|Task): )[^:\s]+: /.test(a.activity || '') ? `Waiting for your OK in its terminal. Next step: ${nowText(a)}` : 'Waiting for you in its terminal';
  const busy = st === 'idle' || st === 'done' || /^(Agent|Task): /.test(a.activity || '') ? busyHelpers(a) : 0;
  if (st === 'working' && !busy) return nowText(a);
  if (busy) return `Waiting for ${plural(busy, 'helper')} to finish`;
  const bg = st === 'idle' || st === 'done' ? awaiting(a) : [];
  if (bg.length) return bg.length > 1 ? `Waiting for ${bg.length} background commands` : `Waiting for its background command: ${cut(bg[0].s, 70)}`;
  if (st === 'waiting') return (a.activity || '').startsWith('ExitPlanMode') ? 'Has a plan ready for you to approve' : 'Is asking you a question';
  if (st === 'stalled') return ended(a) ? `Stopped: Claude Code was closed ${ago(leadOf(a).closedAt)}, in the middle of its work.` : `Went quiet ${ago(a.lastTs)}. It was probably closed.`;
  if (a.kind === 'subagent') return a.lastText ? `Done: ${cut(plain(a.lastText), 200)}` : 'Done';
  return a.lastText ? `Answered: ${cut(plain(a.lastText), 200)}` : 'No answer yet';
}
const origin = a => a.kind === 'subagent' ? 'Started by its lead agent' : ORIGIN[a.origin] || (a.engine === 'codex' ? 'Codex session' : 'Started outside a terminal');
function fmt(s) {
  return String(s).split('```').map((p, i) => i % 2 ? `<pre>${esc(p.replace(/^[\w-]*\n/, ''))}</pre>`
    : esc(p).replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')).join('');
}
// The last few actions in a list of events, up to moment t.
function ticksFrom(evs, n, t = Infinity, live = false) {
  const res = new Map(), out = [];
  for (const e of evs) if (e.k === 'tres' && e.t <= t) res.set(e.id, e);
  let first = true;
  for (let i = evs.length - 1; i >= 0 && out.length < n; i--) {
    const e = evs[i];
    if (e.k !== 'tool' || e.t > t) continue;
    const r = res.get(e.id);
    out.push({ cls: r ? (r.ok ? 'ok' : 'fail') : first && live ? 'run' : 'ok', text: describe(e.n, e.s, e.desc) });
    first = false;
  }
  return out.reverse();
}
const ticksHtml = items => items.length ? `<ul class="ticks">${items.map(i => `<li class="${i.cls}"><span>${esc(i.text)}</span></li>`).join('')}</ul>` : '';
// Tools are grouped the way you think of them: one node per kind of tool, per agent. Helpers are drawn as agents instead.
function toolKind(n) {
  if (n === 'Agent' || n === 'Task' || n === 'SubagentHandback') return null;
  if (/^(Bash|BashOutput|TaskOutput|TaskStop|KillShell|KillBash|Monitor|shell|exec_command|local_shell|container\.exec|PowerShell)$/i.test(n)) return ['term', 'Terminal', ICON.term];
  if (/^(Read|NotebookRead|LS)$/.test(n)) return ['read', 'Read files', ICON.file];
  if (/^(Edit|MultiEdit|Write|NotebookEdit|apply_patch)$/.test(n)) return ['edit', 'Edit files', ICON.pen];
  if (/^(Grep|Glob)$/.test(n)) return ['search', 'Search code', ICON.search];
  if (/^(WebSearch|WebFetch)$/.test(n)) return ['web', 'Web', ICON.globe];
  if (n === 'Skill') return ['skill', 'Skills', ICON.book];
  if (/^(AskUserQuestion|ExitPlanMode)$/.test(n)) return ['ask', 'Asks you', ICON.ask];
  if (/^(TodoWrite|TaskCreate|TaskUpdate|TaskList|update_plan)$/.test(n)) return ['todo', 'To-do list', ICON.list];
  const m = /^mcp__(.+?)__/.exec(n);
  if (m) return [`mcp:${m[1]}`, m[1].replace(/^claude_ai_/, '').replace(/^plugin_/, '').replace(/[_-]+/g, ' '), ICON.plug];
  return [`t:${n}`, n, ICON.tool];
}
function toolGroups(evs, t = Infinity) {
  const res = new Map(), groups = new Map();
  for (const e of evs) if (e.k === 'tres' && e.t <= t) res.set(e.id, e);
  for (const e of evs) {
    if (e.k !== 'tool' || e.t > t) continue;
    const kind = toolKind(e.n);
    if (!kind) continue;
    let g = groups.get(kind[0]);
    if (!g) groups.set(kind[0], g = { key: kind[0], label: kind[1], icon: kind[2], calls: 0, fails: 0, open: 0, last: null, lastRes: null });
    const r = res.get(e.id);
    g.calls++; if (r && !r.ok) g.fails++; if (!r) g.open++;
    g.last = e; g.lastRes = r || null;
  }
  return [...groups.values()];
}
// Processes: background commands and watchers, and shell commands long enough that the agent sits waiting on them.
// As they were at time t. A shell command shows from 5 s on, and for a moment after it ends.
const SHELL = /^(Bash|PowerShell|shell|exec_command|local_shell|container\.exec)$/i;
function procsOf(evs, t, lingerMs) {
  const res = new Map(), ends = new Map(), events = new Map(), stops = new Map();
  for (const e of evs) {
    if (e.t > t) continue;
    if (e.k === 'tres') res.set(e.id, e);
    else if (e.k === 'bgend') ends.set(e.id, e);
    else if (e.k === 'bgev') { if (!events.has(e.id)) events.set(e.id, []); events.get(e.id).push(e); }
    else if (e.k === 'tool' && e.target && /^(TaskStop|KillShell|KillBash)$/.test(e.n)) stops.set(e.target, e);
  }
  const out = [];
  for (const e of evs) {
    if (e.k !== 'tool' || e.t > t) continue;
    const r = res.get(e.id);
    if (e.bg) {
      const end = ends.get(e.id), stop = r?.task && stops.get(r.task), stopped = stop && res.get(stop.id)?.ok ? res.get(stop.id) : null;
      const status = end ? ({ completed: 'done', failed: 'failed' }[end.status] || 'stopped') : stopped ? 'stopped' : r && !r.ok ? 'failed' : 'running';
      out.push({ id: e.id, bg: true, monitor: e.n === 'Monitor', title: e.s, cmd: e.d || e.s, t0: e.t, t1: end?.t ?? stopped?.t ?? (r && !r.ok ? r.t : null),
        status, summary: end ? end.s + (end.ev ? ` ${end.ev}` : '') : r && !r.ok ? r.s : '', events: events.get(e.id) || [] });
    } else if (SHELL.test(e.n)) {
      const end = r ? r.t : null;
      if ((end ?? t) - e.t < 5000 || (end != null && t - end > lingerMs)) continue;
      out.push({ id: e.id, bg: false, title: e.s, cmd: e.d || e.s, t0: e.t, t1: end, status: end == null ? 'running' : r.ok ? 'done' : 'failed', out: r?.s || '', events: [] });
    }
  }
  return out;
}
function attachProcs(nodes, edges, owner, procs, clockNow, flashMs, ownerWorking) {
  for (const p of procs.slice(-6)) {
    const node = { key: `p:${owner.key}:${p.id}`, kind: 'proc', depth: owner.depth + 1, children: [], p, clockNow, owner,
      status: { running: 'working', done: 'done', failed: 'error', stopped: 'stalled' }[p.status] };
    owner.children.push(node);
    nodes.push(node);
    const run = p.status === 'running', back = !run && p.t1 != null && clockNow - p.t1 < flashMs;
    edges.push({ from: owner.key, to: node.key, label: run ? (p.bg && ownerWorking ? 'in the background' : 'waiting for it') : '',
      cls: run ? 'flow' : back ? (p.status === 'failed' ? 'fail' : 'back') : 'done' });
  }
}
// Hangs an agent's tools under it. A call in flight lights the line; a result flashes back, red when it failed.
function attachTools(nodes, edges, owner, evs, t, working, clockNow, flashMs) {
  owner.tools = [];
  for (const g of toolGroups(evs, t).slice(0, 8)) {
    const live = g.open > 0 && working && !g.lastRes, failed = g.lastRes && !g.lastRes.ok;
    const flash = !live && clockNow - (g.lastRes ? g.lastRes.t : g.last.t) < flashMs;
    const node = { key: `t:${owner.key}:${g.key}`, kind: 'tool', owner, g, evs, status: live ? 'working' : failed ? 'error' : 'done', flash };
    owner.tools.push(node);
    nodes.push(node);
    edges.push({ from: owner.key, to: node.key, vertical: true, cls: live ? 'flow' : flash ? (failed ? 'fail' : 'back') : 'tool' });
  }
}
function turnOf(evs) { let i = evs.length - 1; while (i > 0 && !isRunStart(evs[i])) i--; return evs.slice(Math.max(0, i)); }

// ---------- live connection ----------
function connect() {
  const es = new EventSource('/events');
  es.onopen = () => { const l = $('#connLamp'); if (l) { l.classList.remove('off'); l.title = 'Connected'; } };
  es.onerror = () => { const l = $('#connLamp'); if (l) { l.classList.add('off'); l.title = 'Disconnected. Retrying…'; } };
  es.onmessage = e => { for (const op of JSON.parse(e.data)) apply(op); };
}
const inTree = id => { let x = S.agents.get(id); for (let i = 0; x && i < 8; i++) { if (x.id === S.sel) return true; x = S.agents.get(x.parentId); } return false; };
function apply(op) {
  if (op.op === 'snap') {
    S.agents = new Map(op.agents.map(a => [a.id, a]));
    S.events = new Map(Object.entries(op.events));
    S.full.clear();
    if (S.sel && !S.agents.has(S.sel)) S.sel = null;
    if (S.sel) { loadFull(S.sel); loadHistory(S.sel); }
    S.graphKey = null;
    invalidate(...ALL);
  } else if (op.op === 'agent') {
    const before = S.agents.get(op.a.id)?.status;
    S.agents.set(op.a.id, op.a);
    if (op.a.id === S.sel && before === 'working' && op.a.status !== 'working') { clearTimeout(S.histT); S.histT = setTimeout(() => loadHistory(S.sel), 1000); }
    soon('side', 'top', 'home');
    if (S.sel && inTree(op.a.id)) soon('canvas', 'panel', 'runs');
  } else if (op.op === 'ev') {
    const list = S.events.get(op.id) || [];
    list.push(...op.evs);
    if (list.length > 400) list.splice(0, list.length - 400);
    S.events.set(op.id, list);
    if (S.sel && inTree(op.id)) {
      soon('canvas', 'panel');
      // A new prompt is a new run: refresh the history behind the timeline.
      if (op.id === S.sel && op.evs.some(isRunStart)) { clearTimeout(S.histT); S.histT = setTimeout(() => loadHistory(S.sel), 1500); }
    }
  }
}
function computeKids() {
  S.kids = new Map();
  for (const a of S.agents.values()) if (a.parentId && S.agents.has(a.parentId)) { if (!S.kids.has(a.parentId)) S.kids.set(a.parentId, []); S.kids.get(a.parentId).push(a); }
}
function frame() {
  raf = 0;
  computeKids();
  if (dirty.top) renderTop();
  if (dirty.side) renderSide();
  if (dirty.home && !S.sel) renderHome();
  if (dirty.canvas && S.sel) renderCanvas();
  if (dirty.runs && S.sel) renderRuns();
  if (dirty.panel) renderPanel();
  if (dirty.patterns) renderPatterns();
}
const loading = new Set();
async function loadFull(id) {
  if (loading.has(id)) return;
  loading.add(id);
  try { S.events.set(id, await getJSON(`/api/agents/${encodeURIComponent(id)}/events`)); S.full.add(id); soon('canvas', 'panel'); }
  catch {} finally { loading.delete(id); }
}

// ---------- runs: every prompt you sent, from the session's full history ----------
async function loadHistory(sid) {
  const keep = S.hist?.sid === sid ? S.hist : null;
  S.hist = { sid, loading: true, runs: keep?.runs || [], agents: keep?.agents || new Map(), events: keep?.events || new Map() };
  invalidate('runs');
  try {
    const h = await getJSON(`/api/history/${encodeURIComponent(sid)}`);
    if (S.sel !== sid) return;
    const agents = new Map(h.agents.map(a => [a.id, a])), events = new Map(Object.entries(h.events));
    S.hist = { sid, loading: false, at: Date.now(), agents, events, runs: runsOf(sid, agents, events) };
    if (S.wantRun) {
      const t = S.wantRun, runs = S.hist.runs;
      let i = runs.length - 1;
      while (i > 0 && runs[i].t0 > t) i--;
      S.wantRun = null;
      if (runs[i]) { openRun(i); S.replay.t = clamp(t - 1500, runs[i].t0, runs[i].t1); }
    }
  } catch (e) { S.hist.loading = false; S.hist.error = e.message; }
  invalidate('runs', 'canvas');
}
function runsOf(sid, agents, events) {
  const lead = events.get(sid) || [];
  const starts = lead.filter(isRunStart);
  const helpers = [...agents.values()].filter(a => a.id !== sid).map(a => ({ a, evs: events.get(a.id) || [] })).filter(h => h.evs.length);
  return starts.map((u, i) => {
    const next = starts[i + 1]?.t ?? Infinity;
    const mine = lead.filter(e => e.t >= u.t && e.t < next);
    const team = helpers.filter(h => h.evs[0].t >= u.t && h.evs[0].t < next);
    const t1 = Math.max(u.t + 1000, ...mine.map(e => e.t), ...team.map(h => h.evs[h.evs.length - 1].t));
    const actions = mine.filter(e => e.k === 'tool').length + team.reduce((n, h) => n + h.evs.filter(e => e.k === 'tool').length, 0);
    return { i, t0: u.t, t1, prompt: task(u.s), actions, helpers: team.length, team: team.map(h => h.a.id) };
  });
}
function renderRuns() {
  dirty.runs = false;
  const el = $('#runs'), H = S.hist;
  const a = S.agents.get(S.sel);
  const live = `<button class="rchip live${S.run == null ? ' sel' : ''}" data-run="live" title="What is happening now"><span class="lamp" data-status="${a ? effective(a) : ''}"></span><b>Live</b></button>`;
  let html = `<span class="label">Runs</span>`;
  if (!H || (H.loading && !H.runs.length)) html += '<span class="label">Loading the history…</span>';
  else if (!H.runs.length) html += '<span class="label">No runs yet</span>';
  else html += H.runs.map(r => `<button class="rchip${S.run === r.i ? ' sel' : ''}" data-run="${r.i}" title="${esc(cut(r.prompt, 300))}"><b><span>${clock(r.t0)}</span><span>${r.i === H.runs.length - 1 && a && effective(a) === 'working' ? 'running now' : dur(r.t1 - r.t0)}</span>${r.helpers ? `<span>${plural(r.helpers, 'helper')}</span>` : ''}</b><span>${esc(cut(r.prompt, 60) || 'Run')}</span></button>`).join('');
  html += live;
  if (el._html !== html) {
    const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 30;
    el.innerHTML = html; el._html = html;
    const sel = el.querySelector('.rchip.sel');
    if (S.run != null && sel) sel.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    else if (atEnd || !el._scrolled) { el.scrollLeft = el.scrollWidth; el._scrolled = true; }
  }
}
function openRun(i) {
  if (i == null) { S.run = null; S.replay = null; S.node = null; S.graphKey = null; return invalidate(...ALL); }
  const r = S.hist?.runs[i];
  if (!r) return;
  const len = r.t1 - r.t0, speed = [1, 2, 4, 8, 16, 32, 64, 128, 256].find(v => len / v <= 25e3) || 256;
  S.run = i; S.node = null; S.graphKey = null;
  S.replay = { t: r.t0, t0: r.t0, t1: r.t1, playing: true, speed };
  replayLast = 0;
  playRaf ||= requestAnimationFrame(playLoop);
  renderMarks(r);
  invalidate(...ALL);
}
let playRaf = 0, replayLast = 0;
function playLoop(ts) {
  playRaf = 0;
  const R = S.replay;
  if (!R) return;
  if (R.playing) { R.t = Math.min(R.t1, R.t + (replayLast ? ts - replayLast : 0) * R.speed); if (R.t >= R.t1) R.playing = false; }
  replayLast = ts;
  invalidate('canvas');
  if (ts - (S.panelAt || 0) > 300) { S.panelAt = ts; invalidate('panel'); }
  renderPlayer();
  if (R.playing) playRaf = requestAnimationFrame(playLoop);
}
function renderPlayer() {
  const R = S.replay;
  $('#player').hidden = !R;
  if (!R) return;
  $('#rpPlay').innerHTML = R.playing ? ICON.pause : ICON.play;
  if (document.activeElement !== $('#rpScrub')) $('#rpScrub').value = Math.round((R.t - R.t0) / Math.max(1, R.t1 - R.t0) * 1000);
  $('#rpTime').textContent = `${mmss(R.t - R.t0)} / ${mmss(R.t1 - R.t0)}`;
  $('#rpSpeed').value = String(R.speed);
}
// Little ticks above the scrubber: one per action, so you can see where the busy moments are.
function renderMarks(r) {
  const H = S.hist, span = Math.max(1, r.t1 - r.t0), out = [];
  const add = (evs, cls) => { for (const e of evs) if ((e.k === 'tool' || e.k === 'user') && e.t >= r.t0 && e.t <= r.t1) out.push(`<i class="${e.k === 'user' ? 'u' : cls}" style="left:${((e.t - r.t0) / span * 100).toFixed(2)}%"></i>`); };
  add(H.events.get(S.sel) || [], '');
  for (const id of r.team) add(H.events.get(id) || [], 'h');
  $('#marks').innerHTML = out.slice(0, 1500).join('');
}
$('#rpScrub').addEventListener('input', e => { const R = S.replay; if (!R) return; R.playing = false; R.t = R.t0 + (+e.target.value / 1000) * (R.t1 - R.t0); renderPlayer(); invalidate('canvas', 'panel'); });
$('#rpSpeed').addEventListener('change', e => { if (S.replay) S.replay.speed = +e.target.value; });
function togglePlay() {
  const R = S.replay;
  if (!R) return;
  if (R.t >= R.t1) R.t = R.t0;
  R.playing = !R.playing; replayLast = 0;
  if (R.playing) playRaf ||= requestAnimationFrame(playLoop);
  renderPlayer();
}

// ---------- top bar ----------
function renderTop() {
  dirty.top = false;
  const brand = '<button class="brand" data-act="home" title="All agents"><span class="brand-lamp" id="connLamp"></span>Patchbay</button>';
  const a = S.sel && S.agents.get(S.sel);
  const n = S.pat?.data ? ['relearn', 'corrections', 'failures', 'prompts'].reduce((k, x) => k + S.pat.data[x].length, 0) : 0;
  const patBtn = `<button class="ghost" data-act="patterns" title="What your agents keep redoing across sessions (P)">Patterns${n ? ` <span class="n">${n}</span>` : ''}</button>`;
  let html;
  if (S.view === 'patterns') {
    html = `${brand}<span class="crumb">/</span><span class="top-title">Patterns</span><span class="grow"></span><span class="meta">Across your sessions of the last ${S.pat?.data?.days || 60} days</span>`;
  } else if (a) {
    const team = teamOf(a), busy = [a, ...team].filter(x => display(x) === 'working').length, st = effective(a), r = S.run != null && S.hist?.runs[S.run];
    html = `${brand}<span class="crumb">/</span><span class="top-title" title="${esc(title(a))}">${esc(title(a))}</span>
      ${r ? `<span class="pill replaying"><span class="lamp" data-status="waiting"></span>Replaying the run of ${clock(r.t0)}</span>`
        : `<span class="pill" data-status="${st}"><span class="lamp" data-status="${st}"></span>${team.length ? `Team of ${team.length + 1} agents${busy ? `, ${busy} working` : ''}` : st === 'working' ? 'Working alone' : 'Works alone'}</span>`}
      <span class="grow"></span><span class="meta">${esc(base(a.cwd))}, last active ${ago(a.lastTs)}</span>
      ${r ? '<button data-run="live">Back to live</button>' : `${a.term ? termBtn(a) : ''}${patBtn}`}`;
  } else {
    const working = [...S.agents.values()].filter(isTop).filter(x => effective(x) === 'working').length;
    html = `${brand}<span class="crumb">/</span><span class="top-title">All agents</span><span class="grow"></span><span class="meta">${plural(working, 'session')} working right now</span>${patBtn}`;
  }
  const top = $('#top');
  if (top._html !== html) { top.innerHTML = html; top._html = html; }
}

// ---------- sidebar ----------
function renderSide() {
  dirty.side = false;
  const q = S.filter.trim().toLowerCase();
  const sessions = [...S.agents.values()].filter(isTop).filter(a => !q || `${a.title} ${a.cwd} ${a.lastText}`.toLowerCase().includes(q));
  const recent = sessions.filter(a => ['working', 'waiting'].includes(effective(a)) || Date.now() - a.lastTs < 3 * 3600e3);
  const shown = S.showOlder || q ? sessions : recent;
  const needs = shown.filter(a => effective(a) === 'waiting');
  const groups = new Map();
  for (const a of shown) { if (needs.includes(a)) continue; const k = a.cwd || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(a); }
  const row = a => {
    const st = effective(a), team = teamOf(a).length;
    const sub = st === 'working' || st === 'waiting' ? cut(sentence(a), 60) : team ? `Team of ${team + 1} agents` : '';
    return `<button class="srow${S.sel === a.id ? ' sel' : ''}" data-open="${esc(a.id)}" data-status="${st}" aria-label="${esc(`${title(a)}, ${STATUS_WORD[st] || st}`)}"><span class="lamp"></span><span><span class="s-title">${esc(title(a))}</span>${sub ? `<span class="s-sub">${esc(sub)}</span>` : ''}</span><time>${agoShort(a.lastTs)}</time></button>`;
  };
  let html = '';
  if (needs.length) html += `<div class="g-head needs">Needs you <span class="n">${needs.length}</span></div>${needs.map(row).join('')}`;
  const order = [...groups].sort((x, y) => Math.max(...y[1].map(a => a.lastTs)) - Math.max(...x[1].map(a => a.lastTs)));
  for (const [cwd, list] of order) {
    const closed = S.closed.has(cwd) && !q;
    html += `<button class="p-head" data-proj="${esc(cwd)}" aria-expanded="${!closed}" title="${esc(cwd)}"><i class="proj-dot" style="--pc:${projColor(cwd)}"></i>${esc(base(cwd) || 'No folder')}<span class="n">${list.length}</span><span class="chev" aria-hidden="true"></span></button>`;
    if (!closed) html += list.sort((x, y) => y.lastTs - x.lastTs).map(row).join('');
  }
  if (!shown.length) html += `<p class="side-empty">${q ? 'No session matches.' : 'No session in the last 3 hours.'}</p>`;
  if (!q && sessions.length > recent.length) html += `<button class="ghost side-more" data-act="older">${S.showOlder ? 'Hide older sessions' : `Show ${plural(sessions.length - recent.length, 'older session')}`}</button>`;
  S.order = shown.map(a => a.id);
  const el = $('#sideList');
  if (el._html !== html) { const top = el.scrollTop; el.innerHTML = html; el._html = html; el.scrollTop = top; }
}

// ---------- home: everything at a glance ----------
function renderHome() {
  dirty.home = false;
  const tops = [...S.agents.values()].filter(isTop);
  const needs = tops.filter(a => effective(a) === 'waiting'), working = tops.filter(a => effective(a) === 'working');
  const recent = tops.filter(a => !needs.includes(a) && !working.includes(a) && Date.now() - a.lastTs < 3 * 3600e3).sort((x, y) => y.lastTs - x.lastTs).slice(0, 9);
  const tile = a => { const st = effective(a), team = teamOf(a).length; return `<button class="tile" data-open="${esc(a.id)}" data-status="${st}"><h3><span class="lamp" data-status="${st}"></span>${esc(cut(title(a), 60))}</h3><p>${esc(cut(sentence(a), 140))}</p><span class="meta">${esc(base(a.cwd))}${team ? `, team of ${team + 1}` : ''}, ${ago(a.lastTs)}</span></button>`; };
  const html = `<h1>Your agents</h1><p>Every Claude Code and Codex session on this computer, live. Pick one to see its agents as a graph: who started whom, and what each is doing right now. Every prompt you send becomes a run you can replay.</p>
    ${needs.length ? `<h2 class="needs">Needs you</h2><div class="tiles">${needs.map(tile).join('')}</div>` : ''}
    <h2 class="working">Working now</h2>${working.length ? `<div class="tiles">${working.map(tile).join('')}</div>` : '<p class="calm">No agent is working right now.</p>'}
    ${recent.length ? `<h2>Recently</h2><div class="tiles">${recent.map(tile).join('')}</div>` : ''}`;
  const el = $('#home');
  if (el._html !== html) { el.innerHTML = html; el._html = html; }
}

// ---------- patterns: what your agents keep redoing across sessions ----------
const day = t => new Date(t).toLocaleDateString();
function showPatterns() {
  open(null, 'patterns');
  if (!S.pat?.data && !S.pat?.loading) loadPatterns(false);
  $('#patterns').scrollTop = 0;
}
async function loadPatterns(fresh) {
  S.pat = { loading: true, data: S.pat?.data };
  invalidate('patterns', 'top');
  try { S.pat = { data: await getJSON(`/api/patterns${fresh ? '?fresh=1' : ''}`) }; }
  catch (e) { S.pat = { error: e.message, data: S.pat.data }; }
  invalidate('patterns', 'top');
}
// Opens the session behind a piece of evidence and replays the run where it happened.
async function goEvidence(sid, t) {
  if (!S.agents.has(sid)) {
    try { const a = await getJSON(`/api/session/${encodeURIComponent(sid)}`); S.agents.set(a.id, a); }
    catch (e) { S.pat = { ...S.pat, error: e.message }; return invalidate('patterns'); }
  }
  S.wantRun = t;
  open(sid);
}
async function copyCorrections(btn) {
  const c = S.pat?.data?.corrections.find(x => x.cwd === btn.dataset.key);
  if (!c) return;
  try { await navigator.clipboard.writeText(c.items.map(e => `- ${e.text}`).join('\n')); btn.textContent = 'Copied'; }
  catch { btn.textContent = 'Copy failed: your browser blocked the clipboard'; }
  setTimeout(() => { btn.textContent = 'Copy them as a list'; }, 2000);
}
function failFix(err) {
  const m = /command not found: (\S+)/.exec(err);
  if (/no matches found/.test(err)) return 'Your shell is zsh, where a glob that matches nothing is an error. One line in CLAUDE.md fixes it: "Quote globs in shell commands."';
  if (m) return `<code>${esc(m[1])}</code> isn't installed on this computer. Tell the agents what to use instead, in CLAUDE.md.`;
  if (/No module named/.test(err)) return 'A Python package is missing from the environment the agents use. Say in CLAUDE.md how to activate the right one.';
  return 'The agents lack one fact here: the folder, the tool or the flag. Write it once in CLAUDE.md and every session gets it.';
}
function renderPatterns() {
  dirty.patterns = false;
  if (S.view !== 'patterns') return;
  const P = S.pat || {}, d = P.data;
  const evRow = (e, detail) => `<button class="pt-ev" data-ev="${esc(e.sid)}|${e.t}" title="Replay this moment"><time>${day(e.t)} ${clock(e.t)}</time><span class="pt-ev-main"><span class="pt-ev-text">${esc(e.text)}</span>${detail ? `<span class="pt-ev-detail">${esc(detail)}</span>` : ''}</span><span class="pt-ev-sess">${esc(cut(e.title, 48))}</span></button>`;
  const evList = (key, items, detail, n = 3) => {
    const all = S.patMore.has(key), shown = all ? items : items.slice(0, n);
    return `<div class="pt-evs">${shown.map(e => evRow(e, detail(e))).join('')}</div>${items.length > n ? `<button class="ghost pt-more" data-act="pt-more" data-key="${esc(key)}">${all ? 'Show fewer' : `Show ${items.length - n} more`}</button>` : ''}`;
  };
  const art = (cwd, head, body) => `<article class="pt" style="--pc:${cwd ? projColor(cwd) : 'var(--line)'}"><h3>${head}</h3>${body}</article>`;
  const facts = list => `<ul class="pt-facts">${list.filter(Boolean).map(f => `<li>${f}</li>`).join('')}</ul>`;
  const fix = html => `<p class="pt-fix"><b>What to do</b><span>${html}</span></p>`;
  let html = `<header class="pt-head"><div><h1>Patterns</h1><p>What your agents keep redoing from one session to the next. Every line below is evidence: click it to replay that moment. Patchbay only reads, so the fixes are yours to make.</p></div>
    <button data-act="patterns-refresh"${P.loading ? ' disabled' : ''}>${P.loading ? 'Reading…' : 'Read again'}</button></header>`;
  if (P.error) html += `<p class="pt-error">${esc(P.error)}</p>`;
  if (!d) {
    html += P.loading ? '<p class="pt-wait"><span class="lamp" data-status="working"></span>Reading your sessions of the last 60 days. This takes a few seconds.</p>' : '';
  } else {
    html += `<p class="pt-scope">${plural(d.scanned.sessions, 'session')}, ${plural(d.scanned.runs, 'run')} and about ${Math.round(d.scanned.hours)} h of agent work in the last ${d.days} days. Read ${ago(d.at)}, in ${(d.ms / 1000).toFixed(1)} s. Sessions in temporary folders (scripts, tests) are left out.</p>`;
    const relearn = d.relearn.map(p => {
      const md = p.claudeMd, cmp = p.before?.n >= 2 && p.after?.n >= 2 && Math.max(p.before.avg, p.after.avg) >= 5;
      const ev = [...p.scans.map(e => ({ ...e, d: `${e.min} min, ${plural(e.actions, 'action')}` })), ...p.explores.map(e => ({ ...e, d: `${e.reads} reads and searches` }))].sort((a, b) => b.t - a.t);
      return art(p.cwd, `Your agents re-learned ${esc(p.name)} in ${plural(p.sessions, 'session')}`,
        facts([p.scans.length && `You asked for a scan of the project ${plural(p.scans.length, 'time')}: <b>${p.minutes} min</b> of agent work and ${plural(p.actions, 'action')}.`,
          p.explores.length && `${plural(p.explores.length, 'session')} opened with 10 or more reads and searches.`,
          md ? `Its CLAUDE.md last changed on ${day(md)}${p.scansAfter ? `, and you still asked for ${plural(p.scansAfter, 'scan')} after that` : ''}.` : 'This project has no CLAUDE.md, so every session starts from zero.',
          cmp && `Reads and searches in a session's first run: ${p.before.avg} on average before that change, ${p.after.avg} after (${p.before.n} and ${p.after.n} sessions). An indication, not proof: sessions differ.`])
        + (p.files.length ? `<div class="pt-files"><span>Read again in ${p.files[p.files.length - 1][1]}+ sessions</span>${p.files.map(([f, n]) => `<code title="Read in ${n} sessions">${esc(f)}</code>`).join('')}</div>` : '')
        + fix(!md ? 'Run <code>/init</code> once in this project, then add what the agents kept looking up.' : p.scansAfter ? 'Its CLAUDE.md is missing what the agents look for. Add what they kept reading and what each part is for.' : 'Check that its CLAUDE.md covers what the agents keep looking up.')
        + evList('r:' + p.cwd, ev, e => e.d));
    });
    const corr = d.corrections.map(c => art(c.cwd, `You corrected the agents ${plural(c.total, 'time')} in ${esc(c.name)}`,
      facts([`That's ${c.total} of your ${c.followups} follow-up prompts in this project (${Math.round(c.total / c.followups * 100)}%). Each one is something the first prompt didn't say.`])
      + fix(`Read them together: the ones that come back are rules. Put them in this project's CLAUDE.md, or say them in your first prompt. <button class="ghost pt-copy" data-act="pt-copy" data-key="${esc(c.cwd)}">Copy them as a list</button>`)
      + evList('c:' + c.cwd, c.items, e => e.prev ? `It had just said: ${plain(e.prev)}` : '', 4)));
    const fails = d.failures.map(f => art(f.cwd, `The same error came back in ${plural(f.sessions, 'session')} of ${esc(f.name)}`,
      `<pre class="pt-err">${esc(f.error)}</pre>` + facts([`${plural(f.times, 'failed command')}, from ${f.cmds.map(c => `<code>${esc(c)}</code>`).join(', ')}.`])
      + fix(failFix(f.error)) + evList('f:' + f.cwd + f.error, f.items, e => e.error === f.error ? '' : e.error)));
    const prm = d.prompts.map(p => art('', `You sent this ${plural(p.count, 'time')} in ${plural(p.sessions, 'session')}`,
      `<blockquote>${esc(p.text)}</blockquote>` + facts([`In ${p.projects.map(esc).join(', ')}.`])
      + fix('Make it a skill or a slash command: one word, always the same, and it can carry what you usually add afterwards.') + evList('p:' + p.text, p.items, () => '')));
    const sec = (title, why, arts) => arts.length ? `<section class="pt-sec"><h2>${title}<span class="n">${arts.length}</span></h2><p class="pt-why">${why}</p>${arts.join('')}</section>` : '';
    html += sec('Re-learning the project', 'Every new session starts from zero. When agents explore the same project again and again, what they look up belongs in its CLAUDE.md.', relearn)
      + sec('What you keep correcting', 'A follow-up that sets the agent straight. Matched on how it starts ("no", "actually", "instead"…), so some may be false: judge them by reading.', corr)
      + sec('Errors that keep coming back', 'The same error in several sessions usually means the agents lack one fact about this computer or project.', fails)
      + sec('Prompts you keep sending', 'Long requests you type again and again.', prm);
    const none = [[relearn, 'projects being re-learned'], [corr, 'corrections'], [fails, 'repeated errors'], [prm, 'repeated prompts']].filter(([a]) => !a.length).map(([, w]) => w);
    if (none.length) html += `<p class="pt-none">Nothing repeats enough to be a pattern for ${none.join(', ')}.</p>`;
  }
  const el = $('#patterns');
  if (el._html !== html) { el.innerHTML = html; el._html = html; }
}

// ---------- the graph ----------
const canvasEl = $('#canvas'), worldEl = $('#world'), nodesEl = $('#nodes'), edgesEl = $('#edges'), labelsEl = $('#labels');
const nodeEls = new Map();
const PORT_Y = 33;
const cam = (() => {
  const c = { x: 80, y: 80, k: 1 };
  let key = null, t = 0;
  const apply = () => {
    worldEl.style.transform = `translate(${c.x}px,${c.y}px) scale(${c.k})`;
    $('#zoomPct').textContent = `${Math.round(c.k * 100)}%`;
    clearTimeout(t); if (key) t = setTimeout(() => { localStorage[key] = JSON.stringify(c); }, 300);
  };
  const zoomAt = (cx, cy, f) => {
    const r = canvasEl.getBoundingClientRect(), mx = cx - r.left, my = cy - r.top, k = clamp(c.k * f, 0.2, 2);
    c.x = mx - (mx - c.x) * k / c.k; c.y = my - (my - c.y) * k / c.k; c.k = k; apply();
  };
  canvasEl.addEventListener('wheel', e => {
    if (e.target.closest('.dock')) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.01)); else { c.x -= e.deltaX; c.y -= e.deltaY; apply(); }
  }, { passive: false });
  return {
    c, zoomAt,
    load(k) { key = k; const s = localStorage[k]; if (s) { Object.assign(c, JSON.parse(s)); apply(); return true; } return false; },
    fit(boxes) {
      if (!boxes.length) return;
      const r = canvasEl.getBoundingClientRect(), pad = 70;
      const x0 = Math.min(...boxes.map(b => b.x)), y0 = Math.min(...boxes.map(b => b.y)), x1 = Math.max(...boxes.map(b => b.x + b.w)), y1 = Math.max(...boxes.map(b => b.y + b.h));
      c.k = clamp(Math.min((r.width - pad * 2) / (x1 - x0), (r.height - pad * 2 - 110) / (y1 - y0)), 0.3, 1);
      c.x = (r.width - (x1 - x0) * c.k) / 2 - x0 * c.k; c.y = (r.height - 110 - (y1 - y0) * c.k) / 2 - y0 * c.k; apply();
    },
    pan(e, onClick) {
      const sx = e.clientX, sy = e.clientY, cx = c.x, cy = c.y;
      canvasEl.classList.add('panning');
      const move = ev => { c.x = cx + ev.clientX - sx; c.y = cy + ev.clientY - sy; apply(); };
      const up = ev => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); canvasEl.classList.remove('panning'); if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) onClick?.(ev); };
      addEventListener('pointermove', move); addEventListener('pointerup', up);
    },
  };
})();

// Builds the picture: the prompt that started the current run, the lead agent, and its helpers to the right.
// Live: from what is happening now. Replay: as it was at moment t of the chosen run.
function graph(a) {
  const R = S.replay, r = R && S.hist?.runs[S.run], H = S.hist;
  const nodes = [], edges = [];
  if (r) {
    const evs = id => (H.events.get(id) || []).filter(e => e.t >= r.t0 && e.t <= r.t1);
    const you = { key: 'you', kind: 'you', depth: -1, children: [], text: r.prompt, t: r.t0 };
    nodes.push(you);
    const leadEvs = evs(a.id);
    const lead = { key: `a:${a.id}`, kind: 'agent', lead: true, depth: 0, children: [], vm: replayVM(H.agents.get(a.id) || a, leadEvs, R.t, r.t0, r.t1, true) };
    nodes.push(lead);
    edges.push({ from: 'you', to: lead.key, cls: lead.vm.status === 'working' ? 'flow' : 'done' });
    attachTools(nodes, edges, lead, leadEvs, R.t, lead.vm.status === 'working', R.t, 1200 * R.speed);
    const procsAt = (evs, owner) => attachProcs(nodes, edges, owner, procsOf(evs, R.t, 1500 * R.speed).filter(p => p.t0 >= r.t0 || p.status === 'running'), R.t, 1500 * R.speed, owner.vm.status === 'working');
    const byId = new Map([[a.id, lead]]);
    const team = r.team.map(id => ({ id, info: H.agents.get(id), evs: H.events.get(id) || [] })).filter(h => h.evs.length && h.evs[0].t <= R.t);
    for (let pass = 0; pass < 5; pass++) for (const h of team) {
      if (byId.has(h.id)) continue;
      // Wait a pass for a parent that appears later in the list; a parent outside this run means the lead.
      const parent = byId.get(h.info?.parentId) || (pass > 0 ? lead : null);
      if (!parent) continue;
      const first = h.evs[0].t, last = h.evs[h.evs.length - 1].t;
      const node = { key: `a:${h.id}`, kind: 'agent', depth: parent.depth + 1, children: [], vm: replayVM(h.info || { id: h.id }, h.evs, R.t, first, last, false) };
      parent.children.push(node); byId.set(h.id, node); nodes.push(node);
      attachTools(nodes, edges, node, h.evs, R.t, node.vm.status === 'working', R.t, 1200 * R.speed);
      const back = R.t >= last && R.t - last < 1500 * R.speed;
      edges.push({ from: parent.key, to: node.key, label: title(h.info), cls: node.vm.status === 'working' ? 'flow' : back ? 'back' : 'done' });
    }
    // Processes go after the helpers, so each agent's helpers stay together.
    procsAt(H.events.get(a.id) || [], lead);
    for (const h of team) if (byId.has(h.id)) procsAt(h.evs, byId.get(h.id));
    return { nodes, edges, root: lead, you };
  }
  const leadEvs = S.events.get(a.id) || [], start = [...leadEvs].reverse().find(isRunStart);
  const you = start ? { key: 'you', kind: 'you', depth: -1, children: [], text: task(start.s), t: start.t } : null;
  if (you) nodes.push(you);
  const build = (x, depth) => {
    const node = { key: `a:${x.id}`, kind: 'agent', lead: depth === 0, depth, children: [], vm: liveVM(x, depth === 0) };
    nodes.push(node);
    const evs = S.events.get(x.id) || [];
    attachTools(nodes, edges, node, x.kind === 'subagent' ? evs : turnOf(evs), Infinity, display(x) === 'working', Date.now(), 2500);
    if (depth < 5) for (const k of S.kids.get(x.id) || []) {
      const child = build(k, depth + 1);
      node.children.push(child);
      const st = effective(k), back = (st === 'done' || st === 'idle') && Date.now() - k.lastTs < 4000;
      edges.push({ from: node.key, to: child.key, label: title(k), cls: st === 'working' ? 'flow' : back ? 'back' : 'done' });
    }
    const now = Date.now(), t0 = (x.kind === 'subagent' ? evs : turnOf(evs))[0]?.t ?? 0;
    // At a prompt in its terminal, the pending shell call has not started: it waits for your OK, not on a process.
    // shortcut: the prompt is per session, so another agent's running shell command hides too while it is up.
    const held = leadOf(x)?.term?.status === 'waiting';
    const procs = procsOf(evs, now, 4000).filter(p => (p.status === 'running' || p.t0 >= t0) && !(held && !p.bg && p.status === 'running'));
    // Started before the events we hold: the agent's own list of what still runs in the background.
    for (const b of Object.values(x.background || {})) if (!procs.some(p => p.id === b.id)) procs.push({ id: b.id, bg: true, monitor: b.n === 'Monitor', title: b.s, cmd: b.d || b.s, t0: b.t, t1: null, status: 'running', summary: '', events: [] });
    attachProcs(nodes, edges, node, procs, now, 4000, display(x) === 'working');
    return node;
  };
  const root = build(a, 0);
  if (you) edges.push({ from: 'you', to: root.key, cls: effective(a) === 'working' ? 'flow' : 'done' });
  return { nodes, edges, root, you };
}
function liveVM(x, lead) {
  const st = effective(x), evs = S.events.get(x.id) || [], t0 = turnOf(evs)[0]?.t;
  const kids = (S.kids.get(x.id) || []).length;
  return { id: x.id, lead, title: title(x), status: st, role: lead ? (x.kind === 'subagent' ? 'This helper' : 'Lead agent') : 'Helper',
    sub: st === 'working' && t0 ? `working for ${dur(Date.now() - t0)}` : (STATUS_WORD[st] || st).toLowerCase(),
    now: sentence(x), items: ticksFrom(evs, 3, Infinity, st === 'working'),
    meta: [plural(x.tools, 'action'), kids ? plural(kids, 'helper') : '', Object.keys(x.background || {}).length ? `${Object.keys(x.background).length} in the background` : '', shortModel(x.model)].filter(Boolean) };
}
// An agent as it was at moment t of a replay.
function replayVM(info, evs, t, first, last, lead) {
  const st = t < last || (lead && t < S.replay.t1) ? 'working' : 'done';
  const past = evs.filter(e => e.t <= t);
  const lastStep = [...past].reverse().find(e => e.k === 'tool' || e.k === 'text');
  const answer = [...past].reverse().find(e => e.k === 'text');
  const now = st === 'done' ? (answer ? `${lead ? 'Answered' : 'Done'}: ${cut(plain(answer.s), 180)}` : 'Done')
    : !lastStep ? 'Thinking…' : lastStep.k === 'text' ? `Writing: ${cut(plain(lastStep.s), 120)}` : describe(lastStep.n, lastStep.s, lastStep.desc);
  return { id: info.id, lead, title: title(info), status: st, role: lead ? 'Lead agent' : 'Helper', sub: `${st === 'working' ? 'working' : 'done'}, ${mmss(Math.min(t, last) - first)} in`,
    now, items: ticksFrom(past, 3, t, st === 'working'), meta: [plural(past.filter(e => e.k === 'tool').length, 'action') + ' so far', shortModel(info.model)].filter(Boolean) };
}
function nodeHtml(n) {
  if (n.kind === 'proc') {
    const p = n.p, d = dur((p.t1 ?? n.clockNow) - p.t0);
    const what = p.monitor ? 'Watcher' : p.bg ? 'Background command' : 'Shell command';
    const sub = { running: p.bg ? `running for ${d}` : `the agent is waiting, ${d}`, done: `finished in ${d}`, failed: `failed after ${d}`, stopped: `stopped after ${d}` }[p.status];
    const last = p.events[p.events.length - 1];
    return `<span class="port in"></span><div class="n-head"><span class="n-icon">${p.monitor ? ICON.eye : p.bg ? ICON.clock : ICON.term}</span><div style="min-width:0;flex:1"><div class="n-name">${esc(cut(p.title, 60))}</div><div class="n-sub">${what}, ${esc(sub)}</div></div><span class="lamp" data-status="${n.status}"></span></div>
      <div class="n-body">${p.cmd !== p.title ? `<code class="p-cmd">$ ${esc(cut(p.cmd, 120))}</code>` : ''}${p.summary ? `<div class="p-sum">${esc(cut(p.summary, 140))}</div>` : ''}${last ? `<div class="p-sum">${plural(p.events.length, 'event')}, last: ${esc(cut(last.s, 100))}</div>` : ''}</div>`;
  }
  if (n.kind === 'tool') {
    const g = n.g;
    return `<span class="port up"></span><div class="t-head"><span class="t-icon">${g.icon}</span><span class="t-name">${esc(g.label)}</span><span class="t-count">${g.calls}${g.fails ? `<span class="t-fail">${g.fails} failed</span>` : ''}</span></div>
      <div class="t-line">${esc(cut(describe(g.last.n, g.last.s, g.last.desc), 70))}</div>`;
  }
  if (n.kind === 'you') return `<div class="n-head"><span class="n-icon">${ICON.you}</span><div style="min-width:0;flex:1"><div class="n-name">You asked</div><div class="n-sub">at ${clock(n.t)}</div></div></div><div class="n-body"><div class="n-text">${esc(cut(n.text, 220))}</div></div><span class="port out"></span>`;
  const v = n.vm;
  return `<span class="port in"></span><div class="n-head"><span class="n-icon">${v.lead ? ICON.lead : ICON.helper}</span><div style="min-width:0;flex:1"><div class="n-name">${esc(v.title)}</div><div class="n-sub">${v.role}, ${esc(v.sub)}</div></div><span class="lamp" data-status="${v.status}"></span></div>
    <div class="n-body"><div class="n-now"><span>${esc(v.now)}</span></div>${v.items.length || v.meta.length ? `<div class="n-live">${ticksHtml(v.items)}<div class="n-meta">${v.meta.map(m => `<span>${esc(m)}</span>`).join('')}</div></div>` : ''}</div>
    ${n.children.length ? '<span class="port out"></span>' : ''}`;
}
const TOOL_COLS = 2, TOOL_GAP = 10, TOOL_DROP = 34;
function layout(g, H) {
  let y = 0;
  // Wide gaps between columns leave room for the task written on each connection.
  const X = d => d < 0 ? 0 : (g.you ? 300 : 0) + d * 480;
  const toolsH = n => { const ts = n.tools || []; if (!ts.length) return 0; const ph = Math.max(...ts.map(t => H.get(t.key).h)); return TOOL_DROP + Math.ceil(ts.length / TOOL_COLS) * (ph + TOOL_GAP) - TOOL_GAP; };
  const block = n => H.get(n.key).h + toolsH(n);
  const place = t => {
    t.x = X(t.depth);
    if (!t.children.length) { t.y = y; y += block(t) + 30; return; }
    const y0 = y;
    t.children.forEach(place);
    const first = t.children[0], last = t.children[t.children.length - 1];
    t.y = Math.max(y0, (first.y + last.y + H.get(last.key).h) / 2 - H.get(t.key).h / 2);
    y = Math.max(y, t.y + block(t) + 30);
  };
  place(g.root);
  if (g.you) { g.you.x = 0; g.you.y = g.root.y; }
  for (const n of g.nodes) {
    if (!n.tools?.length) continue;
    const ph = Math.max(...n.tools.map(t => H.get(t.key).h));
    n.tools.forEach((t, i) => { t.x = n.x + (i % TOOL_COLS) * (H.get(t.key).w + TOOL_GAP); t.y = n.y + H.get(n.key).h + TOOL_DROP + Math.floor(i / TOOL_COLS) * (ph + TOOL_GAP); });
  }
}
function renderCanvas() {
  dirty.canvas = false;
  const a = S.agents.get(S.sel);
  if (!a) return;
  const g = graph(a), key = `${a.id}|${S.run ?? 'live'}`;
  if (S.graphKey !== key) {
    S.graphKey = key;
    for (const el of nodeEls.values()) el.remove();
    nodeEls.clear(); labelsEl.innerHTML = ''; labelsEl._html = ''; edgesEl._html = ''; S.seen = new Set(); S.count = 0;
    S.fitPending = S.run != null || !cam.load(`cam:${a.id}`);
  }
  const seen = new Set();
  for (const n of g.nodes) {
    seen.add(n.key);
    let el = nodeEls.get(n.key);
    if (!el) {
      el = document.createElement('div'); el.dataset.key = n.key; el.tabIndex = 0; el.setAttribute('role', 'button');
      nodesEl.append(el); nodeEls.set(n.key, el);
      // New agents and tools pop in (the first picture appears at once); the class goes once played, so result flashes still show.
      if (S.seen.size) { el.classList.add('pop'); el.addEventListener('animationend', () => el.classList.remove('pop'), { once: true }); }
    }
    const html = nodeHtml(n);
    if (el._html !== html) { el.innerHTML = html; el._html = html; }
    const cls = `node ${n.kind === 'you' ? 'you' : n.kind === 'tool' ? `tool${n.flash ? ' flash' : ''}` : n.kind === 'proc' ? 'proc' : n.vm.lead ? 'lead' : 'helper'}${S.node === n.key ? ' sel' : ''}${el.classList.contains('pop') ? ' pop' : ''}`;
    if (el.className !== cls) el.className = cls;
    el.style.setProperty('--tc', n.kind === 'you' ? 'var(--t-you)' : n.kind === 'tool' ? 'var(--t-tool)' : n.kind === 'proc' ? 'var(--t-proc)' : n.vm.lead ? 'var(--t-lead)' : 'var(--t-helper)');
    const status = n.vm?.status || n.status;
    if (status) el.dataset.status = status; else delete el.dataset.status;
    el.setAttribute('aria-label', n.kind === 'you' ? 'Your prompt' : n.kind === 'tool' ? `${n.g.label}: ${plural(n.g.calls, 'call')}, last ${describe(n.g.last.n, n.g.last.s, n.g.last.desc)}` : n.kind === 'proc' ? `${n.p.bg ? 'Background command' : 'Shell command'} ${n.p.title}: ${n.p.status}` : `${n.vm.role} ${n.vm.title}: ${n.vm.now}`);
  }
  for (const [k, el] of nodeEls) if (!seen.has(k)) { el.remove(); nodeEls.delete(k); }
  S.seen = seen;
  const H = new Map();
  for (const n of g.nodes) { const el = nodeEls.get(n.key); H.set(n.key, { w: el.offsetWidth, h: el.offsetHeight }); }
  layout(g, H);
  for (const n of g.nodes) { const tr = `translate(${n.x}px,${n.y}px)`, el = nodeEls.get(n.key); if (el.style.transform !== tr) el.style.transform = tr; }
  const pos = new Map(g.nodes.map(n => [n.key, n]));
  let paths = '', labels = '';
  for (const e of g.edges) {
    const p = pos.get(e.from), q = pos.get(e.to);
    if (!p || !q) continue;
    if (e.vertical) {
      const x2 = q.x + H.get(q.key).w / 2, y2 = q.y, x1 = clamp(x2, p.x + 24, p.x + H.get(p.key).w - 24), y1 = p.y + H.get(p.key).h, dy = Math.max(12, (y2 - y1) / 2);
      paths += `<path class="${e.cls}" d="M${x1},${y1} C${x1},${y1 + dy} ${x2},${y2 - dy} ${x2},${y2}"/>`;
      continue;
    }
    const x1 = p.x + H.get(p.key).w, y1 = p.y + PORT_Y, x2 = q.x, y2 = q.y + PORT_Y, dx = Math.max(50, (x2 - x1) * 0.45);
    paths += `<path class="${e.cls}" d="M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}"/>`;
    if (e.label) labels += `<span class="elabel ${e.cls}" style="left:${(x1 + x2) / 2}px;top:${(y1 + y2) / 2}px">${esc(cut(e.label, 34))}</span>`;
  }
  if (edgesEl._html !== paths) { edgesEl.innerHTML = paths; edgesEl._html = paths; }
  if (labelsEl._html !== labels) { labelsEl.innerHTML = labels; labelsEl._html = labels; }
  const boxes = g.nodes.map(n => ({ x: n.x, y: n.y, w: H.get(n.key).w, h: H.get(n.key).h }));
  // New agents, tools or processes that land off-screen bring the camera along.
  const grew = g.nodes.length > (S.count || 0) && !inView(boxes);
  S.count = g.nodes.length;
  if (S.fitPending || grew) { S.fitPending = false; cam.fit(boxes); }
  S.last = { g, H };
  renderPlayer();
}
canvasEl.addEventListener('pointerdown', e => {
  if (e.button !== 0 || e.target.closest('button, input, select, .dock')) return;
  if (!e.target.closest('.node')) cam.pan(e, () => { S.node = null; invalidate('canvas', 'panel'); });
});
canvasEl.addEventListener('click', e => {
  const el = e.target.closest('.node');
  if (el) { S.node = S.node === el.dataset.key ? null : el.dataset.key; invalidate('canvas', 'panel'); }
});
canvasEl.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('node')) { e.preventDefault(); e.target.click(); } });

// ---------- panel: exactly what one agent did ----------
function stepsHtml(evs, t = Infinity, from = 0) {
  const res = new Map();
  for (const e of evs) if (e.k === 'tres') res.set(e.id, e);
  return `<ol class="steps">${evs.filter(e => e.k === 'tool').map(e => {
    const r = res.get(e.id), later = e.t > t, done = r && r.t <= t;
    return `<li class="${later ? 'later' : done ? (r.ok ? 'ok' : 'fail') : 'run'}"><details class="step" data-tid="${esc(e.id)}" ${S.openItems.has(e.id) ? 'open' : ''}><summary>${from ? `<time>+${mmss(e.t - from)}</time>` : ''}${esc(describe(e.n, e.s, e.desc))}</summary><pre>${esc(e.d || e.s)}${r ? `\n\n${esc(r.s || '(no output)')}` : ''}</pre></details></li>`;
  }).join('')}</ol>`;
}
function convo(evs) {
  const out = [];
  let tools = 0;
  const flush = () => { if (tools) out.push(`<div class="work-line">${plural(tools, 'action')}</div>`); tools = 0; };
  for (const e of evs) {
    if (e.k === 'tool') { tools++; continue; }
    if (e.k === 'tres') continue;
    flush();
    if (e.k === 'user') out.push(`<div class="bubble">${fmt(cut(task(e.s), 1500))}</div>`);
    else if (e.k === 'text') out.push(`<div class="reply">${fmt(e.s)}</div>`);
    else out.push(`<p class="notice${e.k === 'err' ? ' err' : ''}">${esc(e.s)}</p>`);
  }
  flush();
  return out.slice(-40).join('');
}
function panelInfo() {
  if (!S.node || !S.sel) return null;
  const r = S.run != null && S.hist?.runs[S.run], R = S.replay;
  if (S.node === 'you') {
    const text = r ? r.prompt : task([...(S.events.get(S.sel) || [])].reverse().find(isRunStart)?.s || '');
    return { title: 'Your prompt', body: `<div class="bubble">${fmt(text)}</div><p class="help">${r ? `Sent at ${clock(r.t0)}. This run took ${dur(r.t1 - r.t0)}, with ${plural(r.actions, 'action')}${r.helpers ? ` and ${plural(r.helpers, 'helper')}` : ''}.` : 'The prompt that started what is happening now.'}</p>` };
  }
  if (S.node.startsWith('p:')) {
    const n = S.last?.g.nodes.find(x => x.key === S.node);
    if (!n) return null;
    const p = n.p, d = dur((p.t1 ?? n.clockNow) - p.t0);
    const state = { running: p.bg ? `Running for ${d}${n.owner.vm.status === 'working' ? '' : '. The agent is waiting for it to finish.'}` : `Running for ${d}. The agent is waiting for it.`, done: `Finished in ${d}`, failed: `Failed after ${d}`, stopped: `Stopped after ${d}` }[p.status];
    return { title: p.title, body: `<dl><dt>What</dt><dd>${p.monitor ? 'A watcher: it runs in the background and tells the agent each time something happens' : p.bg ? 'A command started in the background: the agent is told when it ends' : 'A shell command'}</dd><dt>Started by</dt><dd>${esc(n.owner.vm.title)}, at ${clock(p.t0)}</dd><dt>Status</dt><dd>${esc(state)}</dd></dl>
      <h3>Command</h3><pre class="cmd">${esc(p.cmd)}</pre>
      ${p.summary ? `<h3>How it ended</h3><p class="help">${esc(p.summary)}</p>` : ''}
      ${p.events.length ? `<h3>What it reported</h3><ul class="steps">${p.events.slice(-20).map(e => `<li><time>${clock(e.t)}</time><span>${esc(e.s)}</span></li>`).join('')}</ul>` : ''}
      ${p.out ? `<h3>Output</h3><pre class="cmd">${esc(p.out)}</pre>` : ''}` };
  }
  if (S.node.startsWith('t:')) {
    const n = S.last?.g.nodes.find(x => x.key === S.node);
    if (!n) return null;
    const calls = n.evs.filter(e => (e.k === 'tool' && toolKind(e.n)?.[0] === n.g.key) || e.k === 'tres');
    const who = n.owner.vm.title;
    return { title: n.g.label, body: `<p class="help">Used by ${esc(who)}: ${plural(n.g.calls, 'call')}${n.g.fails ? `, ${n.g.fails} failed` : ''}${r ? ' in this run so far' : ' in its latest turn'}. Click a call to see exactly what ran and what came back.</p>
      ${stepsHtml(calls, r ? R.t : Infinity, r ? r.t0 : 0)}` };
  }
  const id = S.node.slice(2);
  if (r) {
    const info = S.hist.agents.get(id) || S.agents.get(id) || { id }, evs = (S.hist.events.get(id) || []).filter(e => e.t >= r.t0 && e.t <= r.t1);
    const asked = evs.find(e => e.k === 'user'), answer = [...evs].reverse().find(e => e.k === 'text' && e.t <= R.t);
    const shown = evs.filter(e => e.t <= R.t).length;
    return { title: title(info), body: `<p class="help">${id === S.sel ? 'Lead agent' : 'Helper'} in the run of ${clock(r.t0)}. At this point of the replay it has taken ${plural(evs.filter(e => e.k === 'tool' && e.t <= R.t).length, 'action')}.</p>
      ${asked && id !== S.sel ? `<h3>Its task</h3><div class="bubble">${fmt(cut(task(asked.s), 1500))}</div>` : ''}
      <h3>What it did, in order</h3>${evs.some(e => e.k === 'tool') ? stepsHtml(evs, R.t, r.t0) : '<p class="help">No actions in this run.</p>'}
      <h3>Its answer</h3>${answer ? `<div class="reply">${fmt(answer.s)}</div>` : `<p class="help">${shown ? 'Not answered yet at this point of the replay.' : 'Not started yet at this point of the replay.'}</p>`}` };
  }
  const x = S.agents.get(id);
  if (!x) return null;
  if (!S.full.has(id)) loadFull(id);
  const evs = S.events.get(id) || [], st = effective(x);
  return { title: title(x), body: `<div data-status="${st}"><p class="status-line">${esc(sentence(x))}</p></div>${leadOf(x)?.term ? `<p>${termBtn(leadOf(x))}</p>` : ''}
    <dl>${x.model ? `<dt>Model</dt><dd>${esc(shortModel(x.model))}</dd>` : ''}<dt>Actions</dt><dd>${x.tools}</dd><dt>Memory used</dt><dd>${kfmt(x.ctx)} tokens</dd><dt>Started</dt><dd>${esc(origin(x))}</dd><dt>Folder</dt><dd title="${esc(x.cwd)}">${esc(x.cwd || '')}</dd>${x.sid ? `<dt>Session</dt><dd>${esc(x.sid)}</dd>` : ''}</dl>
    <h3>Its latest turn, step by step</h3>${turnOf(evs).some(e => e.k === 'tool') ? stepsHtml(turnOf(evs)) : '<p class="help">No actions in its latest turn.</p>'}
    <hr class="divider"><h3>Conversation</h3>${convo(evs) || '<p class="help">No messages yet.</p>'}` };
}
const termBtn = a => `<button data-act="terminal" data-id="${esc(a.id)}" title="Bring forward the terminal where this session runs">Go to its terminal</button>`;
async function goTerminal(id) {
  let r, body;
  try { r = await fetch(`/api/agents/${encodeURIComponent(id)}/terminal`, { method: 'POST' }); body = await r.json(); }
  catch { return toast('Cannot reach Patchbay. Check that it is still running.'); }
  toast(r.ok ? body.message : body.error);
}
function toast(text) {
  const el = $('#toast');
  el.textContent = text; el.hidden = false;
  clearTimeout(el._t); el._t = setTimeout(() => { el.hidden = true; }, 6000);
}
function renderPanel() {
  dirty.panel = false;
  const info = panelInfo(), panel = $('#panel');
  $('#main').classList.toggle('with-panel', !!info);
  panel.hidden = !info;
  if (!info) return;
  const html = `<div class="p-top"><h2>${esc(info.title)}</h2><button class="icon" data-act="close-panel" aria-label="Close" title="Close (Esc)">×</button></div><div class="p-body">${info.body}</div>`;
  if (panel._html !== html) { const top = panel.querySelector('.p-body')?.scrollTop; panel.innerHTML = html; panel._html = html; if (top) panel.querySelector('.p-body').scrollTop = top; }
}
$('#panel').addEventListener('toggle', e => { const d = e.target; if (d.classList?.contains('step')) d.open ? S.openItems.add(d.dataset.tid) : S.openItems.delete(d.dataset.tid); }, true);

// ---------- navigation, clicks, keys ----------
function open(id, view = null) {
  S.sel = id || null;
  S.view = id ? null : view;
  if (id) localStorage.sel = id; else localStorage.removeItem('sel');
  S.node = null; S.run = null; S.replay = null; S.graphKey = null; S.hist = null;
  $('#home').hidden = !!id || !!S.view;
  $('#patterns').hidden = S.view !== 'patterns';
  $('#canvas').hidden = !id;
  if (id) { if (!S.full.has(id)) loadFull(id); loadHistory(id); }
  invalidate(...ALL);
}
document.addEventListener('click', e => {
  const t = e.target;
  const o = t.closest('[data-open]');
  if (o) return open(o.dataset.open);
  const ev = t.closest('[data-ev]');
  if (ev) { const [sid, ts] = ev.dataset.ev.split('|'); return goEvidence(sid, +ts); }
  const run = t.closest('[data-run]');
  if (run) {
    const i = run.dataset.run === 'live' ? null : +run.dataset.run, r = i != null && S.hist?.runs[i], a = S.agents.get(S.sel);
    // The session moved on since its history was read: read it again, then replay.
    if (r && a && S.hist.at && a.lastTs > S.hist.at) { S.wantRun = r.t0; return loadHistory(S.sel); }
    return openRun(i);
  }
  const proj = t.closest('[data-proj]');
  if (proj) { const c = proj.dataset.proj; S.closed.has(c) ? S.closed.delete(c) : S.closed.add(c); localStorage.closed = JSON.stringify([...S.closed]); return invalidate('side'); }
  const act = t.closest('[data-act]')?.dataset.act;
  if (act === 'home') open(null);
  else if (act === 'patterns') showPatterns();
  else if (act === 'patterns-refresh') loadPatterns(true);
  else if (act === 'pt-more') { const k = t.closest('[data-key]').dataset.key; S.patMore.has(k) ? S.patMore.delete(k) : S.patMore.add(k); invalidate('patterns'); }
  else if (act === 'pt-copy') copyCorrections(t.closest('[data-key]'));
  else if (act === 'terminal') goTerminal(t.closest('[data-id]').dataset.id);
  else if (act === 'older') { S.showOlder = !S.showOlder; invalidate('side'); }
  else if (act === 'close-panel') { S.node = null; invalidate('canvas', 'panel'); }
  else if (act === 'rp-play') togglePlay();
  else if (act === 'fit') fit();
  else if (act === 'zoom-in' || act === 'zoom-out') zoomBy(act === 'zoom-in' ? 1.2 : 1 / 1.2);
});
function inView(boxes) {
  const r = canvasEl.getBoundingClientRect(), c = cam.c;
  return boxes.every(b => b.x * c.k + c.x >= 0 && (b.x + b.w) * c.k + c.x <= r.width && b.y * c.k + c.y >= 0 && (b.y + b.h) * c.k + c.y <= r.height - 110);
}
function fit() { const L = S.last; if (L) cam.fit(L.g.nodes.map(n => ({ x: n.x, y: n.y, w: L.H.get(n.key).w, h: L.H.get(n.key).h }))); }
function zoomBy(f) { const r = canvasEl.getBoundingClientRect(); cam.zoomAt(r.left + r.width / 2, r.top + r.height / 2, f); }
$('#search').addEventListener('input', e => { S.filter = e.target.value; invalidate('side'); });
document.addEventListener('keydown', e => {
  if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.key !== 'Escape') return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key;
  if (k === 'Escape' && S.view) open(null);
  else if ((k === 'p' || k === 'P') && S.view !== 'patterns') showPatterns();
  else if (k === 'Escape') { if (S.node) { S.node = null; invalidate('canvas', 'panel'); } else if (S.run != null) openRun(null); else if (S.sel) open(null); document.activeElement?.blur?.(); }
  else if (k === ' ' && S.replay) { e.preventDefault(); togglePlay(); }
  else if ((k === '[' || k === ']') && S.hist?.runs.length) {
    const n = S.hist.runs.length, cur = S.run ?? n;
    const next = clamp(cur + (k === ']' ? 1 : -1), 0, n);
    openRun(next === n ? null : next);
  }
  else if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'j' || k === 'k') {
    const list = S.order || [], i = list.indexOf(S.sel);
    const next = list[clamp(i + (k === 'ArrowDown' || k === 'j' ? 1 : -1), 0, list.length - 1)] ?? list[0];
    if (next) { e.preventDefault(); open(next); requestAnimationFrame(() => document.querySelector('.srow.sel')?.scrollIntoView({ block: 'nearest' })); }
  }
  else if ((k === 'f' || k === 'F') && S.sel) fit();
  else if ((k === '+' || k === '=') && S.sel) zoomBy(1.2);
  else if (k === '-' && S.sel) zoomBy(1 / 1.2);
});

// Elapsed times move with the clock.
setInterval(() => { const a = S.sel && S.agents.get(S.sel); if (a && !S.replay && effective(a) === 'working') invalidate('canvas'); }, 2000);
setInterval(() => invalidate('side', 'top', 'home'), 30000);
new ResizeObserver(() => { if (S.sel) invalidate('canvas'); }).observe(canvasEl);

open(S.sel);
connect();
