import { offerings } from './choice.js'
import { act } from './pool.js'
import { createFrame } from './frame.js'

// Only user actions and the camera go in the link. Retain full precision:
// rounding a stroke can change which crab takes the next shell.
export const MAX_STEP = 86400
const LIMIT = 16384
const fields = {
  splash: ['x', 'z'],
  stroke: ['x', 'z', 'dx', 'dz'],
  feed: ['x', 'z', 'sunk'],
  offer: ['id', 'style'],
  place: ['x', 'z', 'style', 'id'],
  wave: [],
  tide: ['phase', 'direction'],
}

const between = (n, a, b) => Number.isFinite(n) && n >= a && n <= b
const crab = (id) => typeof id === 'string' && /^crab-[123]$/.test(id)
const style = (s) => typeof s === 'string' && Object.hasOwn(offerings, s)

function inputAt(row, after, end) {
  if (!Array.isArray(row)) return null
  const [tick, type, ...values] = row
  if (!Number.isInteger(tick) || !between(tick, after, end)) return null
  // Underwater placement appends a depth. Ordinary surface/bed drops
  // and existing shared moments keep their original three fields.
  const y = type === 'feed' && values.length === 4 ? values.pop() : undefined
  if (y !== undefined && (!between(y, -4, 6) || values[2] !== false)) return null
  if (typeof type !== 'string' || !Object.hasOwn(fields, type) || values.length !== fields[type].length) return null
  const input = { tick, type }
  if (y !== undefined) input.y = y
  for (const [i, key] of fields[type].entries()) {
    const value = values[i]
    if (['x', 'z', 'dx', 'dz'].includes(key) && !between(value, -32, 32)) return null
    if (value !== null) input[key] = value
  }
  if (type === 'feed' && input.sunk != null && typeof input.sunk !== 'boolean') return null
  if (type === 'offer' && (!crab(input.id) || (input.style != null && !style(input.style)))) return null
  if (type === 'place' && (!style(input.style) || (input.id != null && !crab(input.id)))) return null
  if (type === 'tide') {
    const phase = between(input.phase, 0, 1) && input.direction == null
    const direction = (input.direction === -1 || input.direction === 1) && input.phase == null
    if (!phase && !direction) return null
  }
  return input
}

function validView(view) {
  if (!Array.isArray(view) || view.length !== 9) return false
  const [x, y, z, yaw, tilt, radius, factor, aspect, manual] = view
  return between(x, -10, 10) && between(y, -4, 6) && between(z, -10, 10) &&
    between(yaw, -Math.PI, Math.PI) && between(tilt, 0.48, 1.53) && between(radius, 0.06, 20) &&
    between(factor, 0.48, 2.46) && between(aspect, 0.05, 20) && typeof manual === 'boolean'
}

export function readMoment(hash, tick) {
  if (!hash.startsWith('#t1.')) return null
  if (hash.length > LIMIT || !Number.isInteger(tick) || !between(tick, 0, MAX_STEP)) return { invalid: true }
  try {
    const data = JSON.parse(atob(hash.slice(4).replaceAll('-', '+').replaceAll('_', '/')))
    if (!Array.isArray(data) || data.length !== 3) return { invalid: true }
    const [fraction, view, rows] = data
    if (!between(fraction, 0, 1) || !validView(view) || !Array.isArray(rows)) return { invalid: true }
    const inputs = []
    for (const row of rows) {
      const input = inputAt(row, inputs.at(-1)?.tick ?? 0, tick)
      if (!input) return { invalid: true }
      inputs.push(input)
    }
    return { fraction, view, inputs }
  } catch {
    return { invalid: true }
  }
}

export function momentLink(base, player, log) {
  const { pool, replay, lens, frame } = player
  if (pool.tick > MAX_STEP) return { error: '只能保存潮池开始后 24 分钟内的画面' }
  const link = new URL(base)
  link.username = link.password = link.search = ''
  link.searchParams.set('seed', pool.seed)
  link.searchParams.set('step', pool.tick)
  if (lens.follow) link.searchParams.set('follow', lens.follow)
  link.searchParams.set('pause', '')
  const rows = []
  const count = replay?.consumed ?? log.length
  if (count > LIMIT / 10) return { error: '这段操作记录太长，无法完整放进链接' }
  for (let i = 0; i < count; i++) {
    const input = log[i]
    if (!input || !Object.hasOwn(fields, input.type)) return { error: '当前画面无法完整还原' }
    const row = [input.tick, input.type, ...fields[input.type].map((k) => input[k])]
    if (input.type === 'feed' && input.y != null) row.push(input.y)
    rows.push(row)
  }
  const data = JSON.stringify([frame.fraction, lens.snapshot(), rows])
  link.hash = 't1.' + btoa(data).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
  if (link.href.length > LIMIT) return { error: '这段操作记录太长，无法完整放进链接' }
  if (readMoment(link.hash, pool.tick).invalid) return { error: '当前画面无法完整还原' }
  return { href: link.href }
}

// Apply the actions in their original order, including inputs made while
// paused at the final step. Retain the same sub-frame pose for a moving view.
export async function restoreMoment(pool, history, ticks, moment, progress) {
  if (!Number.isInteger(ticks) || !between(ticks, pool.tick, MAX_STEP)) return { invalid: true }
  const inputs = moment?.inputs ?? []
  let cursor = 0, frame
  for (;;) {
    while (inputs[cursor]?.tick === pool.tick) {
      if (!act(pool, inputs[cursor++])) return { invalid: true }
    }
    if (pool.tick === ticks) break
    if (pool.tick + 1 === ticks && moment?.fraction < 1) frame = createFrame(pool)
    history.advance()
    if (progress && pool.tick % 64 === 0) {
      const wait = progress(pool.tick)
      if (wait) await wait
    }
  }
  if (frame) frame.sample(moment.fraction)
  return { frame }
}
