'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { attach } = require('./adapter.cjs');

const tick = () => new Promise(resolve => setImmediate(resolve));
const a = { sessionId: 'abcdefgh-123', turnId: 'first' };
const b = { sessionId: a.sessionId, turnId: 'second' };
const active = { sessionId: a.sessionId, projectPath: 'C:\\private\\demo\\',
  activeTurn: { turnId: a.turnId, startedAt: 123 } };

function setup(t, { getActive = () => null, invoke, detail = false } = {}) {
  const events = new EventEmitter();
  const sent = [];
  const adapter = attach({ events, session: { getActive }, desktop: { invoke } },
    { set: row => sent.push(row) }, { detail, intervalMs: 0 });
  t.after(() => adapter.close());
  return { ...adapter, events, sent, emit: (name, data) => events.emit('session:' + name, data) };
}

test('basic mode recovers an active turn with basename only and no desktop calls', async t => {
  let reads = 0;
  const { sent, emit } = setup(t, { getActive: async () => ({ ...active,
    get title() { reads++; }, get messages() { reads++; } }), invoke() { reads++; } });
  await tick();
  emit('activated', null);
  emit('activated', { sessionId: 'idle', activeTurn: null, projectPath: '/private/x' });
  emit('turnEnded', { sessionId: 'idle', turnId: 'past', reason: 'completed' });
  assert.equal(reads, 0);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], { ...a, project: 'demo', title: 'abcdefgh', state: 'running' });
});

test('only a matching end finishes a turn and repeated starts cannot resurrect it', t => {
  const { sent, emit } = setup(t);
  emit('turnStarted', { ...a, turnId: '' });
  emit('turnStarted', a);
  emit('turnStarted', a);
  emit('turnStarted', b);
  emit('turnEnded', { ...a, reason: 'completed' });
  emit('turnStarted', a);
  emit('activated', active);
  emit('turnEnded', { ...b, reason: 'aborted' });
  emit('turnEnded', { ...b, reason: 'error' });
  emit('turnStarted', b);
  assert.deepEqual(sent.map(x => [x.turnId, x.state]),
    [['first', 'running'], ['second', 'running'], ['second', 'stopped']]);
});

test('two sessions can share turn IDs and an uncertain outcome can be corrected', t => {
  const { sent, emit } = setup(t);
  const other = { sessionId: 'other', turnId: 'first' };
  emit('turnStarted', a);
  emit('turnStarted', other);
  emit('turnEnded', { ...a, reason: 'unexpected' });
  emit('turnEnded', { ...other, reason: 'error' });
  emit('turnEnded', { ...a, reason: 'completed' });
  assert.deepEqual(sent.map(x => x.state), ['running', 'running', 'unknown', 'failed', 'completed']);
});

test('a late startup snapshot cannot supersede an event or revive an ended turn', async t => {
  const pending = Promise.withResolvers();
  const { sent, emit } = setup(t, { getActive: () => pending.promise });
  emit('turnStarted', b);
  emit('turnEnded', { ...b, reason: 'completed' });
  pending.resolve(active);
  await tick();
  assert.deepEqual(sent.map(x => x.state), ['running', 'completed']);
});

test('a newer basic refresh invalidates the earlier snapshot even without events', async t => {
  const first = Promise.withResolvers();
  const snapshots = [first.promise, { ...active, activeTurn: { turnId: b.turnId, startedAt: 456 } }];
  const { sent, refresh } = setup(t, { getActive: () => snapshots.shift() });
  await refresh();
  first.resolve(active);
  await tick();
  assert.deepEqual(sent.map(row => row.turnId), ['second']);
});

const list = { runningSessionIds: [a.sessionId], sessions: [
  { id: a.sessionId, projectPath: '/home/user/app/', title: 'Test', source: 'desktop' },
  { id: 'history', projectPath: '/private/old', title: 'Old', source: 'desktop' }
] };
const running = { isRunning: true, currentTurnId: 'first', pendingToolConfirmations: [] };

test('only local sessions explicitly in scope receive detail queries, even after a scope change', async t => {
  const calls = [];
  let scope = { runningSessionIds: [a.sessionId, 'outside', 'native', 'remote'], sessions: [
    list.sessions[0], { id: 'native', source: 'pi-native' }, { id: 'remote', source: 'remote' }
  ] };
  const { sent, refresh } = setup(t, { detail: true, invoke({ operation, args }) {
    if (operation === 'session/list') return scope;
    calls.push(args[0]?.sessionId || args[0]);
    return operation === 'agent/getStatus' ? running : { asks: [], permissions: [] };
  } });
  await tick();
  scope = { runningSessionIds: [a.sessionId], sessions: [] };
  await refresh();
  assert.deepEqual(calls, [a.sessionId, a.sessionId]);
  assert.deepEqual(sent.map(x => x.sessionId), [a.sessionId, a.sessionId]);
  assert.equal(sent.at(-1).state, 'unknown');
});

test('an old getActive response cannot replace a newer turn discovered by polling', async t => {
  const startup = Promise.withResolvers();
  const { sent } = setup(t, { detail: true, getActive: () => startup.promise, invoke({ operation }) {
    if (operation === 'session/list') return list;
    if (operation === 'agent/getStatus') return { ...running, currentTurnId: b.turnId };
    return { asks: [{}], permissions: [] };
  } });
  await tick();
  startup.resolve(active);
  await tick();
  assert.deepEqual(sent.map(row => [row.turnId, row.state]), [['second', 'question']]);
});

test('an active startup snapshot receives wait details on the first poll', async t => {
  const { sent } = setup(t, { detail: true, getActive: () => active, invoke({ operation }) {
    if (operation === 'session/list') return list;
    if (operation === 'agent/getStatus') return running;
    return { asks: [{}], permissions: [] };
  } });
  await tick();
  assert.equal(sent.at(-1).state, 'question');
});

test('detail mode queries only live sessions and gives waits priority over running or idle', async t => {
  const calls = [];
  let status = running;
  let pending = { asks: [{ text: 'secret' }], permissions: [] };
  const { sent, refresh, emit } = setup(t, { detail: true, invoke: async request => {
    calls.push(request);
    return { 'session/list': list, 'agent/getStatus': status, 'agent/pendingInteractive': pending }[request.operation];
  } });
  await tick();
  assert.deepEqual(calls, [{ operation: 'session/list', args: [] },
    { operation: 'agent/getStatus', args: [a.sessionId] },
    { operation: 'agent/pendingInteractive', args: [{ sessionId: a.sessionId }] }]);
  assert.deepEqual(sent.at(-1), { ...a, title: 'Test', project: 'app', state: 'question' });
  emit('turnStarted', a);
  assert.equal(sent.at(-1).state, 'question');
  pending = { asks: [], permissions: [{ token: 'secret' }] };
  status = { ...running, isRunning: false };
  await refresh();
  assert.equal(sent.at(-1).state, 'approval');
  pending = { asks: [], permissions: [] };
  status = running;
  await refresh();
  assert.equal(sent.at(-1).state, 'running');
  for (const extra of [{ pendingPlanId: 'p' }, { pendingToolConfirmations: [{}] }, { pendingToolConfirmations: 1 }]) {
    status = { ...running, ...extra };
    await refresh();
    assert.equal(sent.at(-1).state, 'approval');
    status = running;
    await refresh();
  }
  status = { isRunning: false, pendingToolConfirmations: [] };
  await refresh();
  assert.equal(sent.at(-1).state, 'unknown');
  emit('turnEnded', { ...a, reason: 'completed' });
  assert.equal(sent.at(-1).state, 'completed');
});

test('a confirmed running session with no turn ID uses a provisional ID until an event', async t => {
  const { sent, emit } = setup(t, { detail: true, invoke({ operation }) {
    if (operation === 'session/list') return list;
    if (operation === 'agent/getStatus') return { isRunning: true, pendingToolConfirmations: [] };
    return { asks: [], permissions: [] };
  } });
  await tick();
  assert.deepEqual(sent.map(x => [x.turnId, x.state]), [['pending-id', 'running']]);
  emit('turnEnded', { ...a, reason: 'completed' });
  assert.ok(!sent.some(row => row.state === 'completed'));
  emit('turnStarted', b);
  assert.equal(sent.at(-1).turnId, b.turnId);
});

test('denied or missing status never invents a result or a new turn', async t => {
  const { sent, emit, refresh } = setup(t, { detail: true, getActive: () => Promise.reject(Error('offline')),
    invoke() { throw Error('denied'); } });
  await tick();
  assert.deepEqual(sent, []);
  emit('turnStarted', a);
  await refresh();
  assert.equal(sent.at(-1).state, 'unknown');
  emit('turnEnded', { ...a, reason: 'error' });
  await refresh();
  assert.equal(sent.at(-1).state, 'failed');
});

test('delayed detail results cannot replace newer events or leak after unload', async t => {
  let pending = Promise.withResolvers();
  const { emit, sent, close, refresh, events } = setup(t, { detail: true, invoke({ operation }) {
    if (operation === 'session/list') return list;
    if (operation === 'agent/getStatus') return running;
    return pending.promise;
  } });
  await tick();
  emit('turnStarted', b);
  pending.resolve({ asks: [{}], permissions: [] });
  await tick();
  assert.deepEqual(sent.map(x => x.turnId), ['second']);
  pending = Promise.withResolvers();
  const poll = refresh();
  await tick();
  close();
  assert.deepEqual(events.eventNames(), []);
  pending.resolve({ asks: [], permissions: [{}] });
  await poll;
  emit('turnEnded', { ...b, reason: 'completed' });
  assert.equal(sent.length, 1);
});
