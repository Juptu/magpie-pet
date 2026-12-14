// Keep only display labels. In particular a fallback title may be the first prompt.
function label(value) {
  if (typeof value !== 'string') return
  const text = value.trim()
  if (!text || text.length > 100 || /[\p{Cc}\p{Cf}\\/:=@]/u.test(text)) return
  if (/bearer\s|api[ _-]?key|password|secret|token\b|密码|密钥|凭证|sk-|gh[pousr]_|[\w-]{32}/i.test(text)) return
  return text
}

function ordinary(header) {
  return !header?.delegationDepth && [undefined, 'side', 'rewind'].includes(header?.origin)
}

function classify(row, snapshot) {
  const { running, queue, pendingInput, cursor } = snapshot
  if (!Array.isArray(pendingInput)) return 'unknown'
  if (pendingInput.includes('approval')) return 'approval'
  if (pendingInput.includes('question')) return 'question'
  if (pendingInput.length) return 'unknown'
  if (running === true || (Array.isArray(queue) && queue.length)) return 'running'
  if (running !== false || !Array.isArray(queue)) return 'unknown'
  if (row.seq !== undefined && !(cursor >= row.seq)) return 'unknown'
  switch (row.reason) {
    case 'completed': return 'completed'
    case 'error': case 'max-tokens': case 'blocked': return 'failed'
    case 'aborted': case 'interrupted': case 'forked': return 'stopped'
    default: return 'unknown'
  }
}

export function attach(ctx, link, { intervalMs = 2000 } = {}) {
  const controller = new AbortController()
  const { signal } = controller
  const rows = new Map()
  const active = new Set()
  const disposers = []
  let timer, closing, placeholder = 0

  function track(sessionId, session, cwd) {
    if (signal.aborted || typeof sessionId !== 'string' || !sessionId || !ordinary(session?.header)) return
    let row = rows.get(sessionId)
    if (!row) {
      row = { sessionId, high: -1, revision: 0, turnId: `active-${++placeholder}` }
      rows.set(sessionId, row)
    }
    const path = session?.header?.cwd ?? cwd
    if (typeof path === 'string') row.project = label(path.split(/[\\/]/).filter(Boolean).at(-1))
    if (session) updateTitle(row, session)
    return row
  }

  function updateTitle(row, session) {
    row.title = undefined
    try {
      const info = ctx.sessionTitle?.get(session)
      if (['user', 'provider'].includes(info?.source?.kind)) row.title = label(info.title)
    } catch {
      // Missing projection data must not prevent status updates.
    }
  }

  function publish(row, state) {
    const { sessionId, turnId, project, title } = row
    const value = { sessionId, turnId, state }
    if (project) value.project = project
    if (title) value.title = title
    const key = JSON.stringify(value)
    if (key === row.last || signal.aborted) return
    link.set(value)
    row.last = key
  }

  async function check(row) {
    // Events invalidate in-flight reads, even within one turn. A periodic tick
    // can share the current read without making a slow response obsolete.
    if (row.read) return row.read
    const revision = row.revision
    row.read = (async () => {
      let state = 'unknown'
      try {
        const snapshot = await ctx.sessionController.state({ sessionId: row.sessionId }, signal)
        if (signal.aborted || revision !== row.revision) return
        state = classify(row, snapshot)
        if (snapshot.active === false && snapshot.running === false && !snapshot.pendingInput?.length) {
          active.delete(row)
        }
      } catch {
        // Don't forward errors (they can contain private provider information).
        if (signal.aborted || revision !== row.revision) return
      }
      const session = ctx.agents.get(row.sessionId)?.session
      if (session) updateTitle(row, session)
      publish(row, state)
      if (['completed', 'failed', 'stopped'].includes(state)) active.delete(row)
    })().finally(() => {
      if (revision === row.revision) row.read = undefined
    })
    return row.read
  }

  function changed(row, started) {
    row.revision++
    row.read = undefined
    active.add(row)
    if (started) publish(row, 'running')
    void check(row)
  }

  function onEvent(session, event) {
    if (event.type !== 'turn/start' && event.type !== 'turn/end') return
    const turn = event.data?.turn
    if (!Number.isSafeInteger(turn) || turn < 0) return
    const start = event.type === 'turn/start'
    const row = track(session.id, session)
    if (!row || turn < row.high || (turn === row.high && (start || row.ended))) return
    row.high = turn
    row.turnId = String(turn)
    row.seq = event.seq
    row.ended = !start
    row.reason = start ? undefined : event.data.reason?.kind
    changed(row, start)
  }

  function onStatus({ agent, status }) {
    const id = agent.id ?? agent.session?.id
    if (status === 'idle') {
      const row = rows.get(id)
      if (active.has(row)) changed(row, false)
      return
    }
    if (status !== 'running') return
    const session = agent.session ?? ctx.agents.get(id)?.session
    if (!session && !rows.has(id)) return
    const row = track(id, session)
    if (!row) return
    if (row.ended) {
      // Retain high/ended so a delayed duplicate end cannot restore green.
      row.reason = undefined
      row.turnId = `active-${++placeholder}`
    }
    changed(row, true)
  }

  function onRemoved(sessionId) {
    const row = rows.get(sessionId)
    if (!row) return
    // Invalidate any passive status read already in flight before removing the
    // row, so its late response cannot publish the deleted session again.
    row.revision++
    row.read = undefined
    active.delete(row)
    rows.delete(sessionId)
    link.remove(sessionId)
  }

  async function bootstrap() {
    const { items } = await ctx.sessionController.list({}, signal)
    if (signal.aborted) return
    for (const item of items) {
      const id = item.sessionId
      if (!item.running || !ordinary(item) || rows.has(id)) continue
      const row = track(id, ctx.agents.get(id)?.session, item.cwd)
      if (row) changed(row, true)
    }
  }

  function close() {
    if (signal.aborted) return closing
    controller.abort()
    clearInterval(timer)
    for (const dispose of disposers) dispose?.()
    active.clear()
    rows.clear()
    closing = link.close()
    return closing
  }

  try {
    disposers.push(ctx.on('session/event', onEvent, { global: true }))
    disposers.push(ctx.on('agent/status', onStatus, { global: true }))
    disposers.push(ctx.on('api-session/removed', onRemoved, { global: true }))
    // Subscribe first. A late startup list must not resurrect a finished session.
    let initial = bootstrap().catch(() => { initial = undefined })
    async function refresh() {
      if (signal.aborted) return
      initial ??= bootstrap().catch(() => { initial = undefined })
      await initial
      await Promise.all(Array.from(active, check))
    }
    if (intervalMs > 0) {
      timer = setInterval(refresh, intervalMs)
      timer.unref?.()
    }
    return { close, refresh }
  } catch (error) {
    void close()
    throw error
  }
}
