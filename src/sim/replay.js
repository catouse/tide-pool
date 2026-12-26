import { act, step } from './pool.js'
import { clamp } from './math.js'

function copy({ random, inputs, ...state }) {
  return { ...structuredClone(state), random: random.copy(), inputs: [] }
}

// Keep just the start of each inspection and the inputs up to the swap.
// An interrupted attempt must not replace an earlier successful exchange.
export function exchanges(live) {
  const pending = new Map()
  const saved = new Map()

  function advance() {
    step(live)
    for (const c of live.crabs) {
      if (c.elapsed || c.state === 'exchange' || c.state === 'trial' || c.returning) continue
      if (c.state === 'inspect') {
        pending.set(c.id, { start: copy(live), index: live.inputs.length })
        continue
      }
      const attempt = pending.get(c.id)
      if (attempt && c.state === 'settle') {
        const inputs = live.inputs.slice(attempt.index)
        saved.set(c.id, { start: attempt.start, inputs, end: live.tick, freed: c.previousShell, took: c.shell })
      }
      pending.delete(c.id)
    }
  }

  function open(id) {
    if (!saved.has(id)) return null
    const { start, inputs, end } = saved.get(id)
    const pool = copy(start)
    let index = 0
    function next() {
      if (pool.tick >= end) return
      while (inputs[index]?.tick === pool.tick) act(pool, inputs[index++])
      step(pool)
    }
    function seek(offset) {
      const tick = clamp(start.tick + Math.round(offset), start.tick, end)
      if (tick < pool.tick) {
        Object.assign(pool, copy(start))
        index = 0
      }
      while (pool.tick < tick) next()
    }
    return { pool, next, seek, start: start.tick, end }
  }
  // Connect the latest clips by the actual shell that changed hands, never
  // by crab order. A retry or a replaced clip can break a chain.
  function relay(id) {
    if (!saved.has(id)) return []
    const clips = [...saved.entries()].sort((a, b) => a[1].end - b[1].end)
    const ids = [id]
    for (const [other, clip] of clips.toReversed()) {
      const first = saved.get(ids[0])
      if (clip.end < first.start.tick && clip.freed === first.took) ids.unshift(other)
    }
    for (const [other, clip] of clips) {
      const last = saved.get(ids.at(-1))
      if (last.end < clip.start.tick && last.freed === clip.took) ids.push(other)
    }
    return ids
  }
  return { advance, open, relay, has: (id) => saved.has(id) }
}
