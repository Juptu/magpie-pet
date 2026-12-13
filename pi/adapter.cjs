'use strict';

const valid = s => typeof s === 'string' && s.trim().length > 0;
const hasItems = value => Array.isArray(value) ? value.length > 0 : Number.isInteger(value) && value > 0;
const provisional = 'pending-id';

function attach(pi, link, { detail = false, intervalMs = 2000 } = {}) {
  const live = new Map();
  const projects = new Map();
  const titles = new Map();
  const seen = new Map();
  const changed = new Map();
  let revision = 0, poll = 0, timer, closed = false;

  function project(id, path) {
    if (!valid(path)) return;
    const name = path.split(/[\\/]/).filter(Boolean).pop();
    if (name && !/^[a-z]:$/i.test(name)) projects.set(id, name);
  }

  function remember(id, turn) {
    if (!seen.has(id)) seen.set(id, new Set());
    seen.get(id).add(turn);
  }

  function publish(id, turn, state, title) {
    const old = live.get(id);
    if (valid(title)) titles.set(id, title);
    const row = { sessionId: id, turnId: turn, state,
      title: titles.get(id) || id.slice(0, 8) };
    if (projects.has(id)) row.project = projects.get(id);
    if (old?.turnId === turn && old.state === state && old.title === row.title && old.project === row.project) return;
    if (turn !== provisional) remember(id, turn);
    live.set(id, row);
    link.set(row);
  }

  function start({ sessionId: id, turnId: turn } = {}) {
    if (closed || !valid(id) || !valid(turn) || seen.get(id)?.has(turn)) return;
    changed.set(id, ++revision);
    publish(id, turn, 'running');
  }

  function end({ sessionId: id, turnId: turn, reason } = {}) {
    if (closed || !valid(id) || !valid(turn)) return;
    const current = live.get(id);
    if (current?.turnId !== turn && seen.get(id)?.has(turn)) return;
    changed.set(id, ++revision);
    remember(id, turn);
    if (!current) return;
    if (current.turnId === provisional) return publish(id, provisional, 'unknown');
    if (current.turnId !== turn) return;
    const state = reason === 'completed' ? 'completed' : reason === 'aborted' ? 'stopped'
      : reason === 'error' ? 'failed' : 'unknown';
    publish(id, turn, state);
    if (state !== 'unknown') live.delete(id);
  }

  function activate(snapshot, initial = false) {
    const id = snapshot?.sessionId;
    if (closed || !valid(id)) return;
    const turn = snapshot.activeTurn?.turnId;
    const current = live.get(id);
    if (valid(turn) && current?.turnId !== turn && seen.get(id)?.has(turn)) return;
    project(id, snapshot.projectPath);
    if (valid(turn) && turn !== current?.turnId) {
      // A startup snapshot is a fallback. It must not invalidate the first detail poll.
      if (!initial) changed.set(id, ++revision);
      publish(id, turn, 'running');
    } else if (current && turn === current.turnId) publish(id, turn, current.state);
  }

  async function readActive() {
    const before = revision, ticket = ++poll;
    let snapshot;
    try { snapshot = await pi.session.getActive(); } catch { return; }
    if (!detail && ticket !== poll) return;
    if (!(changed.get(snapshot?.sessionId) > before)) activate(snapshot, true);
  }

  async function query(operation, args) {
    try { return await pi.desktop.invoke({ operation, args }); } catch { return null; }
  }

  async function refresh() {
    if (closed) return;
    if (!detail) return readActive();
    const ticket = ++poll, before = revision;
    // An event invalidates only that session's pending results. A newer poll invalidates all.
    const stale = id => closed || ticket !== poll || changed.get(id) > before;
    const list = await query('session/list', []);
    if (closed || ticket !== poll) return;
    const running = new Set(Array.isArray(list?.runningSessionIds) ? list.runningSessionIds.filter(valid) : []);
    const ids = new Set([...running, ...live.keys()]);
    const metadata = new Map();
    if (Array.isArray(list?.sessions)) {
      for (const item of list.sessions) {
        if (ids.has(item?.id) && (item.source === undefined || item.source === 'desktop')) {
          metadata.set(item.id, item);
        }
      }
    }
    await Promise.all([...ids].map(async id => {
      if (stale(id)) return;
      // runningSessionIds can include sessions outside this plugin's project scope.
      const item = metadata.get(id);
      if (!item) {
        const tracked = live.get(id);
        if (tracked) publish(id, tracked.turnId, 'unknown');
        return;
      }
      const [status, pending] = await Promise.all([
        query('agent/getStatus', [id]), query('agent/pendingInteractive', [{ sessionId: id }])
      ]);
      if (stale(id)) return;
      const current = live.get(id);
      const turn = valid(status?.currentTurnId) ? status.currentTurnId : current?.turnId || provisional;
      if (turn !== current?.turnId && seen.get(id)?.has(turn)) return;
      const asking = hasItems(pending?.asks);
      const approving = hasItems(pending?.permissions) || hasItems(status?.pendingToolConfirmations)
        || valid(status?.pendingPlanId);
      const active = status?.isRunning ?? running.has(id);
      if (!active && !asking && !approving && current?.turnId !== turn) return;
      project(id, item.projectPath);
      const state = turn !== provisional && asking ? 'question' : turn !== provisional && approving ? 'approval'
        : active || asking || approving ? 'running' : 'unknown';
      changed.set(id, ++revision);
      publish(id, turn, state, item.title);
    }));
  }

  const handlers = [['session:turnStarted', start], ['session:turnEnded', end], ['session:activated', activate]];
  function close() {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    for (const [event, handler] of handlers) pi.events.off(event, handler);
    live.clear(); projects.clear(); titles.clear(); changed.clear(); seen.clear();
  }
  try {
    for (const [event, handler] of handlers) pi.events.on(event, handler);
    void readActive();
    if (detail) {
      void refresh();
      if (intervalMs > 0) timer = setInterval(refresh, intervalMs);
    }
  } catch (err) {
    close();
    throw err;
  }
  return { close, refresh };
}

module.exports = { attach };
