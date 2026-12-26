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
        saved.set(c.id, { start: attempt.start, inputs, end: live.tick })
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
  return { advance, open, has: (id) => saved.has(id) }
}
