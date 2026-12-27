import { byId, STEP } from '../sim/pool.js'
import { names } from '../scene/shells.js'

// Offer one continuation in the existing activity strip. A fish or blade
// has a specific fragment. A pooled food slot is never an identity.
export function continuation(pool, subject, history, rate) {
  const age = Math.max(5, 2.5 * rate)
  const since = pool.tick - age / STEP
  if (!subject) {
    const swap = pool.events.findLast((e) => e.tick >= since && (e.type === 'swap' || e.type === 'return'))
    if (swap && history.has(swap.crab) && byId(pool, swap.crab)?.shell === swap.shell) {
      const number = swap.crab.slice(5).padStart(2, '0')
      const change = swap.type === 'return' ? '换回了原壳' : '换上了' + names[byId(pool, swap.shell).kind]
      return { id: swap.crab, text: number + ' 号' + change, label: '回看换壳', review: true }
    }
  }
  if (!subject || subject.species === 'fish' || subject.species === 'kelp') {
    const tip = pool.food.find((f) => f.torn && f.bites && !f.heldBy && pool.time - f.torn.time <= age &&
      (!subject || f.torn.from === subject.id || f.nibbledBy === subject.id))
    if (tip) return { id: tip.id, text: '小鱼撕下了一块碎藻', label: '跟随碎藻' }
  }
  if (subject) return
  const event = pool.events.findLast((e) => e.tick >= since && (e.type === 'wash' || e.type === 'ebb'))
  const shell = byId(pool, event?.shell ?? pool.breaker?.carried)
  if (!shell || shell.owner || shell.claimed || shell.dive || (event?.type === 'ebb' && !shell.outgoing)) return
  const motion = shell.outgoing ? '随回流漂向深沟' : event ? '被浪带进了潮池' : '被浪卷动了'
  return { id: shell.id, text: names[shell.kind] + motion, label: '跟随空壳' }
}

// The thumb centre travels between the insets of #marks. Bound the
// magnetic area in both pixels and time, even for a long, narrow clip.
export function snapToMark(replay, offset, width) {
  const length = replay.end - replay.start
  if (!width || offset <= 0 || offset >= length) return offset
  let best = offset, gap = Math.min(0.36 / STEP, 7 * length / width)
  for (const { tick } of replay.marks) {
    if (tick < replay.start || tick > replay.end) continue
    const d = Math.abs(tick - replay.start - offset)
    if (d <= gap) {
      best = tick - replay.start
      gap = d
    }
  }
  return best
}
