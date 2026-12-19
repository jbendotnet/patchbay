'use strict';

// Claude Code prefixes a helper's task with its working directory, and pastes come wrapped in tags.
const task = s => String(s || '').replace(/^Working directory:[^\n]*\n+/, '').replace(/<\/?pasted_content[^>]*>/g, '').trim();
const isRunStart = e => e.k === 'user' && !/^\s*(<(task-notification|agent-message|system-reminder)|\[SYSTEM NOTIFICATION)/.test(e.s);

function runsOf(sid, agents, events) {
  const lead = events.get(sid) || [], starts = lead.filter(isRunStart);
  return starts.map((u, i) => {
    const next = starts[i + 1]?.t ?? Infinity;
    const inRun = e => e.t >= u.t && e.t < next;
    const steps = new Map([[sid, lead.filter(inRun)]]), team = [];
    for (const a of agents.values()) {
      if (a.id === sid) continue;
      const evs = events.get(a.id) || [];
      // OpenCode can resume the same helper on another prompt. Claude helpers belong to their starting run.
      const mine = a.engine === 'opencode' ? evs.filter(inRun) : evs.length && inRun(evs[0]) ? evs : [];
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

if (typeof module !== 'undefined') module.exports = { runsOf, readHistory };
