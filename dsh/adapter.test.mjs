import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as flush } from 'node:timers/promises'
import { attach } from './adapter.mjs'

const session = { id: 'main', header: { id: 'main', cwd: 'C:\\private\\demo\\' } }
const idle = { cursor: 40, active: true, running: false, pendingInput: [], queue: [] }

function fixture(t, items = [], intervalMs = 0) {
  const listeners = new Map(), sent = [], checks = [], removed = []
  const f = { state: { ...idle, running: true }, closed: 0, listeners, sent, checks, removed }
  const ctx = {
    on(key, fn, { global }) {
      if (global) listeners.set(key, fn)
      return () => listeners.delete(key)
    },
    agents: { get: id => id === session.id ? { session } : undefined },
    sessionTitle: { get: () => f.title },
    sessionController: {
      async list() { return { items } },
      async state({ sessionId }, signal) {
        checks.push({ sessionId, signal })
        if (f.state instanceof Error) throw f.state
        return f.state
      },
    },
  }
  const api = attach(ctx, { set: row => sent.push(row), remove: id => removed.push(id), async close() { f.closed++ } }, { intervalMs })
  t.after(() => api.close())
  return Object.assign(f, api, {
    last: () => sent.at(-1),
    status: (status, s = session) => listeners.get('agent/status')({ agent: { id: s.id, session: s }, status }),
    event: (type, data, s = session, seq = 2) => listeners.get('session/event')(s, { type, seq, data }),
    start(turn) { this.event('turn/start', { turn }, session, turn * 2) },
    end(turn, kind = 'completed') { this.event('turn/end', { turn, reason: { kind } }, session, turn * 2 + 1) },
  })
}

test('startup includes only active ordinary sessions and sends a minimal record', async t => {
  const f = fixture(t, [
    { sessionId: 'main', running: true, cwd: 'C:\\private\\demo', projections: { raw: 'secret' } },
    { sessionId: 'old', running: false },
    { sessionId: 'child', running: true, origin: 'subagent' },
  ])
  await flush()
  assert.deepEqual([...new Set(f.checks.map(x => x.sessionId))], ['main'])
  assert.deepEqual(f.last(), { sessionId: 'main', turnId: assertString(f.last().turnId), project: 'demo', state: 'running' })
  f.state = idle
  f.end(8)
  await flush()
  assert.deepEqual(f.last(), { sessionId: 'main', turnId: '8', project: 'demo', state: 'completed' })
})

function assertString(value) {
  assert.equal(typeof value, 'string')
  assert.ok(value.length)
  return value
}

test('allows user/provider labels only, not fallback prompts, paths or key-like strings', async t => {
  const f = fixture(t)
  for (const [turn, [kind, title, expected]] of [
    ['user', 'Review', 'Review'], ['provider', '写测试', '写测试'],
    ['fallback', 'First prompt', undefined], [undefined, 'Unknown origin', undefined],
    ['user', 'api_key=abc123', undefined], ['provider', 'C:\\private\\demo', undefined],
  ].entries()) {
    f.title = { title, source: { kind } }
    f.start(turn)
    await flush()
    assert.equal(f.last().title, expected)
  }
})

test('ignores child agents, message bodies, and unrelated idle notifications', async t => {
  const f = fixture(t)
  const child = { id: 'child', header: { origin: 'subagent' } }
  f.status('running', child)
  f.event('turn/start', { turn: 0 }, child)
  f.event('turn/end', { turn: 0, reason: { kind: 'completed' } }, child)
  f.event('assistant/message', { get message() { throw Error('must not read content') } })
  f.status('idle')
  await f.refresh()
  assert.deepEqual(f.sent, [])
  assert.deepEqual(f.checks, [])
})

test('idle alone cannot complete a turn, pending input takes priority and queue must be known empty', async t => {
  const f = fixture(t)
  f.start(0)
  f.state = idle
  f.status('idle')
  await flush()
  assert.ok(!f.sent.some(x => x.state === 'completed'))
  f.state = { ...idle, running: true, pendingInput: ['question'] }
  f.end(0)
  await flush()
  assert.equal(f.last().state, 'question')
  for (const [patch, expected] of [
    [{ pendingInput: ['approval'] }, 'approval'], [{ pendingInput: ['other'] }, 'unknown'],
    [{ running: true }, 'running'], [{ queue: [{ content: ['secret'] }] }, 'running'],
    [{ queue: null }, 'unknown'], [{ cursor: 0 }, 'unknown'],
  ]) {
    f.state = { ...idle, ...patch }
    await f.refresh()
    assert.equal(f.last().state, expected)
    assert.ok(!f.sent.some(x => x.state === 'completed'))
  }
  f.state = idle
  await f.refresh()
  assert.equal(f.last().state, 'completed')
  const count = f.checks.length
  await f.refresh()
  assert.equal(f.checks.length, count)
})

test('next run clears green immediately and old turns cannot turn it back on', async t => {
  const f = fixture(t)
  f.start(1)
  f.state = idle
  f.end(1)
  await flush()
  assert.equal(f.last().state, 'completed')
  f.status('running')
  assert.equal(f.last().state, 'running')
  f.end(1)
  await flush()
  assert.notEqual(f.last().state, 'completed')
  f.state = { ...idle, running: true }
  f.start(2)
  f.start(1)
  f.end(1)
  await flush()
  assert.deepEqual(f.last(), { sessionId: 'main', turnId: '2', project: 'demo', state: 'running' })
})

test('removed sessions are deleted from the published snapshot and stop being polled', async t => {
  const f = fixture(t)
  f.start(4)
  await flush()
  assert.equal(f.last().state, 'running')
  f.listeners.get('api-session/removed')('main')
  assert.deepEqual(f.removed, ['main'])
  const count = f.checks.length
  await f.refresh()
  assert.equal(f.checks.length, count)
})

test('a passive status read already in flight cannot republish a removed session', async t => {
  const f = fixture(t)
  const pending = Promise.withResolvers()
  f.state = pending.promise
  f.start(5)
  await flush()
  const count = f.sent.length
  f.listeners.get('api-session/removed')('main')
  pending.resolve(idle)
  await flush()
  assert.deepEqual(f.removed, ['main'])
  assert.equal(f.sent.length, count)
})

test('a cold session with an unavailable queue stops polling without going green', async t => {
  const f = fixture(t)
  f.start(1)
  f.state = { ...idle, active: false, queue: null }
  f.end(1)
  await flush()
  assert.equal(f.last().state, 'unknown')
  const count = f.checks.length
  await f.refresh()
  assert.equal(f.checks.length, count)
})

test('periodic reads pick up newly generated titles while a session runs', async t => {
  const f = fixture(t)
  f.start(1)
  await flush()
  f.title = { source: { kind: 'provider' }, title: 'Update docs' }
  await f.refresh()
  assert.equal(f.last().title, 'Update docs')
  f.title = { source: { kind: 'fallback' }, title: 'Private question' }
  await f.refresh()
  assert.ok(!('title' in f.last()))
})

test('old passive read cannot complete a newer turn or write after teardown', async t => {
  const f = fixture(t)
  const delayed = Promise.withResolvers()
  f.state = delayed.promise
  f.start(1)
  f.end(1)
  await flush()
  f.start(2)
  delayed.resolve(idle)
  await flush()
  assert.ok(!f.sent.some(x => x.state === 'completed'))
  const pending = Promise.withResolvers()
  f.state = pending.promise
  f.end(2)
  await flush()
  const count = f.sent.length
  await f.close()
  pending.resolve(idle)
  await flush()
  await f.close()
  assert.ok(f.checks.at(-1).signal.aborted)
  assert.equal(f.listeners.size, 0)
  assert.equal(f.closed, 1)
  assert.equal(f.sent.length, count)
})

test('non-success endings and failed passive reads never go green', async t => {
  const f = fixture(t)
  f.state = idle
  for (const [i, [kind, expected]] of [
    ['error', 'failed'], ['max-tokens', 'failed'], ['blocked', 'failed'],
    ['aborted', 'stopped'], ['interrupted', 'stopped'], ['forked', 'stopped'], ['future', 'unknown'],
  ].entries()) {
    f.start(i)
    f.end(i, kind)
    await flush()
    assert.equal(f.last().state, expected)
  }
  f.state = Error('private error')
  f.start(9)
  f.end(9)
  await flush()
  assert.equal(f.last().state, 'unknown')
  assert.ok(!f.sent.some(x => x.state === 'completed'))
  f.state = idle
  await f.refresh()
  assert.equal(f.last().state, 'completed')
})

test('periodic checks pick up pending input with no new event', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const f = fixture(t, [], 2000)
  f.start(1)
  await flush()
  f.state = { ...idle, running: true, pendingInput: ['approval'] }
  t.mock.timers.tick(2000)
  await flush()
  assert.equal(f.last().state, 'approval')
  await f.close()
  const count = f.checks.length
  t.mock.timers.tick(4000)
  await flush()
  assert.equal(f.checks.length, count)
})
