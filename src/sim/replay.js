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
  const vacancies = new Map()
  let chain = new Map()

  // A later exchange can replace the most recent individual clip without
  // erasing a handoff. Only unclaimed vacancies retain a possible prefix.
  function link(id, clip) {
    const prior = vacancies.get(clip.took)
    vacancies.delete(clip.took)
    const sequence = new Map(prior?.has(id) ? undefined : prior)
    sequence.set(id, clip)
    vacancies.set(clip.freed, sequence)
    if (sequence.size >= 2 && sequence.size >= chain.size) chain = sequence
  }

  function advance() {
    step(live)
    for (const c of live.crabs) {
      if (c.elapsed || c.state === 'exchange' || c.state === 'trial' || c.returning) continue
      if (c.state === 'inspect') {
        pending.set(c.id, { start: copy(live), index: live.inputs.length })
        continue
      }
      const attempt = pending.get(c.id)
      if (attempt && (c.state === 'settle' || c.state === 'decline')) {
        const clip = {
          subject: c.id,
          start: attempt.start,
          inputs: live.inputs.slice(attempt.index),
          end: live.tick,
        }
        if (c.state === 'decline') {
          // The empty shell owns this clip. Keep the crab's last successful
          // exchange available independently, even after a refusal.
          saved.set(c.declined, clip)
        } else {
          clip.freed = c.previousShell
          clip.took = c.shell
          saved.set(c.id, clip)
          if (!c.returned) link(c.id, clip)
        }
      }
      pending.delete(c.id)
    }
  }

  function open(id, relay = false) {
    const clip = (relay ? chain : saved).get(id)
    if (!clip) return null
    const { start, inputs, end, subject } = clip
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
    return { pool, next, seek, start: start.tick, end, subject, declined: id !== subject }
  }
  function relay(id) {
    return chain.has(id) ? [...chain.keys()] : saved.has(id) ? [id] : []
  }
  return { advance, open, relay, has: (id) => saved.has(id) }
}
