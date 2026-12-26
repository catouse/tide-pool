import { act, byId, PERIOD, step, STEP } from './pool.js'
import { clamp } from './math.js'

function copy({ random, inputs, ...state }) {
  return { ...structuredClone(state), random: random.copy(), inputs: [] }
}

// Keep just the start of each inspection and its position in the input log.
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
    const before = live.departures
    step(live)
    if (before !== live.departures) {
      const id = live.events.findLast((event) => event.type === 'depart').shell
      vacancies.delete(id)
      saved.delete(id)
    }
    for (const c of live.crabs) {
      if (c.elapsed || c.state === 'exchange' || c.state === 'trial' || c.returning) continue
      if (c.state === 'inspect') {
        pending.set(c.id, { start: copy(live), index: live.inputs.length })
        continue
      }
      const attempt = pending.get(c.id)
      if (attempt && (c.state === 'settle' || c.state === 'decline')) {
        const clip = { ...attempt, subject: c.id, end: live.tick }
        if (c.state === 'decline') {
          // The empty shell owns this clip. Keep the crab's last successful
          // exchange available independently, even after a refusal.
          saved.set(c.declined, clip)
        } else {
          saved.set(c.id, clip)
          if (!c.returned) {
            clip.freed = c.previousShell
            clip.took = c.shell
            link(c.id, clip)
          }
        }
      }
      pending.delete(c.id)
    }
  }

  // Only pair two decisions about the same vacancy. A previous owner or
  // an old rejection from a different tide does not belong to this story.
  function sequence(id) {
    const clip = saved.get(id)
    if (!clip) return []
    const prior = saved.get(clip.took)
    if (
      prior &&
      prior.subject !== id &&
      prior.end < clip.start.tick &&
      clip.start.tick - prior.end <= PERIOD / STEP &&
      byId(clip.start, clip.took).rejected?.includes(prior.subject)
    )
      return [clip.took, id]
    return [id]
  }

  // Two decisions can overlap without belonging to the same handoff.
  // Keep the existing clips independent and offer the nearest other view.
  function simultaneous(clip) {
    let closest = 2.4 / STEP,
      other = null
    for (const [id, candidate] of saved) {
      if (candidate.subject === clip.subject) continue
      if (candidate.start.tick >= clip.end || clip.start.tick >= candidate.end) continue
      const gap = Math.abs(candidate.end - clip.end)
      if (gap > closest) continue
      closest = gap
      other = { id, subject: candidate.subject }
    }
    return other
  }

  function open(id, relay = false, nextId) {
    const source = relay ? chain : saved
    const clip = source.get(id)
    if (!clip) return null
    const { start, subject } = clip
    // Keep the decision visible before a cut, using the real moments that
    // followed it. Never play into the next inspection or past the live tick.
    const cut = source.get(nextId)?.start.tick ?? clip.end
    const end = Math.max(clip.end, Math.min(cut, clip.end + Math.round(1.5 / STEP)))
    const pool = copy(start)
    let index = clip.index
    function next() {
      if (pool.tick >= end) return
      while (live.inputs[index]?.tick === pool.tick) act(pool, live.inputs[index++])
      step(pool)
    }
    function seek(offset) {
      const tick = clamp(start.tick + Math.round(offset), start.tick, end)
      if (tick < pool.tick) {
        Object.assign(pool, copy(start))
        index = clip.index
      }
      while (pool.tick < tick) next()
    }
    const also = nextId ? null : simultaneous(clip)
    return { pool, next, seek, start: start.tick, end, subject, relay, declined: id !== subject, also }
  }
  function relay(id) {
    return chain.has(id) ? [...chain.keys()] : saved.has(id) ? [id] : []
  }
  return { advance, open, relay, sequence, has: (id) => saved.has(id) }
}
