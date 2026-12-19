'use strict';

// Claude Code prefixes a helper's task with its working directory, and pastes come wrapped in tags.
const task = s => String(s || '').replace(/^Working directory:[^\n]*\n+/, '').replace(/<\/?pasted_content[^>]*>/g, '').trim();
const isRunStart = e => e.k === 'user' && !/^\s*(<(task-notification|agent-message|system-reminder)|\[SYSTEM NOTIFICATION)/.test(e.s);

function runsOf(sid, agents, events) {
  const lead = events.get(sid) || [], starts = lead.filter(isRunStart);
  // A helper can finish a call after the lead has received its next prompt.
  const callTimes = new Map();
  for (const a of agents.values()) if (a.engine === 'opencode') {
    const times = new Map();
    for (const e of events.get(a.id) || []) if (e.k === 'tool') times.set(e.id, e.t);
    callTimes.set(a.id, times);
  }
  return starts.map((u, i) => {
    const next = starts[i + 1]?.t ?? Infinity;
    const inRun = (id, evs) => evs.filter(e => {
      const t = e.k === 'tres' || e.k === 'bgend' ? callTimes.get(id)?.get(e.id) ?? e.t : e.t;
      return t >= u.t && t < next;
    });
    const steps = new Map([[sid, inRun(sid, lead)]]), team = [];
    for (const a of agents.values()) {
      if (a.id === sid) continue;
      const evs = events.get(a.id) || [];
      // OpenCode can resume the same helper on another prompt. Claude helpers belong to their starting run.
      const mine = a.engine === 'opencode' ? inRun(a.id, evs) : evs[0]?.t >= u.t && evs[0].t < next ? evs : [];
      if (!mine.length) continue;
      team.push(a.id);
      steps.set(a.id, mine);
    }
    let t1 = u.t + 1000, actions = 0;
    for (const evs of steps.values()) for (const e of evs) {
      t1 = Math.max(t1, e.t);
      if (e.k === 'tool') actions++;
    }
    return { i, t0: u.t, t1, prompt: task(u.s), actions, helpers: team.length, team, steps };
  });
}

async function readHistory(state, sid, getJSON) {
  const keep = state.hist?.sid === sid ? state.hist : null;
  const request = state.hist = { sid, loading: true, runs: keep?.runs || [], agents: keep?.agents || new Map(), events: keep?.events || new Map() };
  try {
    const h = await getJSON(`/api/history/${encodeURIComponent(sid)}`);
    if (state.hist !== request || state.sel !== sid) return;
    const agents = new Map(h.agents.map(a => [a.id, a])), events = new Map(Object.entries(h.events));
    state.hist = { sid, loading: false, at: Date.now(), agents, events, runs: runsOf(sid, agents, events), warning: h.warning };
  } catch (e) {
    if (state.hist !== request || state.sel !== sid) return;
    request.loading = false;
    request.error = e.message;
  }
  return state.hist;
}

async function readLive(state, id, getJSON) {
  const previous = state.events.get(id);
  const events = await getJSON(`/api/agents/${encodeURIComponent(id)}/events`);
  if (!state.agents.has(id) || state.events.get(id) !== previous) return;
  state.events.set(id, events);
  state.full.add(id);
}

if (typeof module !== 'undefined') module.exports = { runsOf, readHistory, readLive };
