import { bearing, clamp, delta, distance, smooth } from './math.js'
import { surface, waterPath } from './habitat.js'
import { currentAt, surfaceCurrent } from './current.js'
import { bite } from './food.js'

// The flooded channel passes between the western spur and the urchin.
// Its floor is below low water, even when the tide is reversed by hand.
const channel = [
  { x: -1.46, z: -4.71 },
  { x: -1.7, z: -3.65 },
  { x: -1.39, z: -3.31 },
  { x: -1.36, z: -2.54 },
  { x: -2.21, z: -1.69 },
]
const ledge = channel[1], mouth = channel[4]
const flow = {}
export const SEARCH_TIME = 8, PINCH_TIME = 2.15, CHEW_TIME = 2.65

// The scoured part of the cleft is too narrow for large kelp holdfasts.
export function inCleft(x, z) {
  if (x < -2.16 || x > -1.05 || z < -4.8 || z > -2.73) return false
  for (let i = 1; i <= 3; i++) {
    const a = channel[i - 1], b = channel[i]
    const dx = b.x - a.x, dz = b.z - a.z
    const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz))
    if ((x - a.x - t * dx) ** 2 + (z - a.z - t * dz) ** 2 < 0.24 ** 2) return true
  }
  return false
}

export function shrimp(seed) {
  return {
    id: 'shrimp-1', species: 'shrimp', size: 0.57, ...channel[0], y: -0.54, yaw: 0,
    state: 'away', armed: false, skip: seed % 3 === 0 ? 1 : 0, visits: 0, leg: 0,
    beat: 0, speed: 0, flick: 0, fear: 0, meal: null, pinch: 0, elapsed: 0,
    left: 0, right: 0,
  }
}

function go(s, state, leg) {
  s.state = state
  s.leg = leg
  s.elapsed = 0
  s.meal = null
  s.pinch = 0
}

export function scatter(s) {
  if (s.state === 'away' || s.fear > 0.4) return
  s.fear = 1
  if (s.state === 'search' || s.state === 'pick' || s.state === 'chew') go(s, 'back', 4)
  else if (s.state === 'emerge') go(s, 'back', s.leg - 1)
  else if (s.state === 'shelter') s.elapsed = 0
}

// Only loose scraps on the floor are fair game. A piece in a claw, a
// polyp or the path of an approaching crab still belongs to that animal.
function edible(p, f) {
  return f.bites && !f.heldBy && f.nibbledBy !== p.shrimp.id && f.grounded && (f.bites <= 2 || f.scent) &&
    f.z > -2.18 && f.z < -0.66 && f.x > -2.49 && f.x < -1.35 && f.y < -0.14 &&
    !p.crabs.some((c) => c.meal === f.id || distance(c, f) < 0.59 * c.size) &&
    !p.shells.some((o) => distance(o, f) < o.size * 0.49 + 0.15)
}

function seek(p, s) {
  let best, near = 1.48
  for (const f of p.food) {
    if (!edible(p, f)) continue
    const d = distance(s, f)
    if (d >= near) continue
    near = d
    best = f
  }
  return best
}

// The camera can look ahead to the end of the cleft without reserving a
// piece or changing the visitor's search cadence.
export function waitingScrap(p) {
  return seek(p, p.shrimp.state === 'search' ? p.shrimp : mouth)
}

function advance(s, to, pace, standOff, dt) {
  const d = distance(s, to)
  const turn = delta(s.yaw, bearing(s, to))
  const kick = smooth(0.89, 1, s.fear)
  const stride = clamp(d - standOff, -0.21 * dt, pace * (1 - smooth(0.28, 1.5, Math.abs(turn))) * dt)
  s.yaw += clamp(turn, -dt * 3.4, dt * 3.4) * (1 - kick)
  // In open water the passing front lifts the swimmer off the bed.
  // Keep its purchase in the cleft and when the claws close on a scrap.
  const drift = s.state === 'enter' ? 0.29 : 0.06
  const wash = drift * smooth(0.02, 0.32, d - standOff) + (s.state === 'search' ? 0.38 * flow.crest : 0)
  const ahead = stride - dt * 1.85 * kick
  const x = s.x + ahead * Math.sin(s.yaw) + dt * wash * flow.x
  const z = s.z + ahead * Math.cos(s.yaw) + dt * wash * flow.z
  if (!kick || surface(x - 0.23 * Math.sin(s.yaw), z - 0.23 * Math.cos(s.yaw)) < s.y - 0.058) {
    s.x = x
    s.z = z
  }
  s.speed += (Math.abs(ahead) / dt - s.speed) * 0.2
  return Math.abs(d - standOff) < 0.009 && Math.abs(turn) < 0.08 && !kick
}

export const sweep = (s, side, time) => side * (0.21 + 0.33 * Math.sin(1.86 * time + side) + 0.88 * s.flick)

// Probe just beyond the free end. A filament bends up quickly on rock
// and unfolds more slowly as the animal clears it.
function feel(s, side, time, previous) {
  const a = s.yaw + sweep(s, side, time)
  const x = s.x + (0.045 * side * Math.cos(s.yaw) + 0.174 * Math.sin(s.yaw)) * s.size
  const z = s.z + (0.174 * Math.cos(s.yaw) - 0.045 * side * Math.sin(s.yaw)) * s.size
  const dx = (0.3 * side * Math.cos(a) + 0.51 * Math.sin(a)) * s.size
  const dz = (0.51 * Math.cos(a) - 0.3 * side * Math.sin(a)) * s.size
  const high = Math.max(surface(x + dx, z + dz), surface(x + 1.16 * dx, z + 1.16 * dz))
  const lift = smooth(-0.13, 0.09, high - s.y)
  return previous + (lift - previous) * (lift > previous ? 0.42 : 0.085)
}

export function scavenge(p, dt) {
  const s = p.shrimp
  if (s.state === 'away') {
    if (p.level < 0.21) s.armed = true
    if (!s.armed || p.level < 0.45 || p.trend <= 0) return
    if (p.breaker && p.time - p.breaker.start < 2.5) return
    s.armed = false
    if (s.skip > 0) {
      s.skip--
      return
    }
    s.skip = 1 + (p.seed + ++s.visits) % 2
    Object.assign(s, channel[0], { y: -0.54, yaw: bearing(channel[0], ledge), fear: 0, speed: 0 })
    go(s, 'enter', 1)
  }
  s.elapsed += dt
  if (s.state === 'search') surfaceCurrent(p, s.x, s.z, flow)
  else currentAt(p, s.x, s.z, flow)
  if (s.state !== 'leave' && p.trend < 0 && p.level < 1.44) {
    const previous = s.state === 'back' ? s.leg : s.state === 'emerge' ? s.leg - 1 : s.leg === 4 ? 4 : 0
    go(s, 'leave', previous)
  }
  if (p.strokes.some((a) => p.time - a.time < 0.12 && distance(a, s) < 0.58 && Math.hypot(a.u, a.v) > 0.48 && waterPath(p, a, s)))
    scatter(s)
  s.fear = Math.max(0, s.fear - dt * 0.64)
  s.flick = smooth(0.71, 0.93, s.fear) * (1 - smooth(0.95, 1, s.fear))
  let height = 0.18, food
  if (s.state === 'pick') {
    food = p.food.find((f) => f.id === s.meal)
    if (!food || !edible(p, food) || s.elapsed > 10) {
      // A shell beside an exposed scrap can still block the descent.
      // Break off the sortie instead of picking the same target again.
      go(s, s.elapsed > 10 ? 'back' : 'search', 4)
      food = null
    }
  }
  if (s.state === 'search') {
    if (p.tick % 12 === 0) food = seek(p, s)
    if (food) {
      go(s, 'pick', 4)
      s.meal = food.id
    } else if (s.elapsed > SEARCH_TIME) go(s, 'back', 3)
    else {
      const a = s.elapsed * 0.63
      advance(s, { x: mouth.x + 0.14 * Math.sin(a), z: mouth.z + 0.24 * (1 - Math.cos(a)) }, 0.16, 0.015, dt)
      height = 0.132 + 0.084 * flow.crest
    }
  }
  if (s.state === 'pick') {
    const ready = advance(s, food, 0.33, 0.245 * s.size, dt)
    const lift = food.y + 0.142 * s.size
    height = lift - surface(s.x, s.z) + 0.07 * smooth(0.16, 0.48, distance(s, food))
    if (ready && Math.abs(s.y - lift) < 0.008) {
      s.pinch += dt / PINCH_TIME
      if (s.pinch >= 1) {
        // Peel a single morsel from the edge. The rest of the strip can
        // still move with the next wave and draw a larger scavenger.
        bite(p, food, 'shrimp', s.id)
        go(s, 'chew', 4)
      }
    } else s.pinch = 0
  } else if (s.state === 'chew') {
    height = 0.094
    s.speed *= 0.83
    if (s.elapsed > CHEW_TIME) go(s, 'search', 4)
  } else if (s.state === 'shelter') {
    s.speed *= 0.83
    s.yaw += clamp(delta(s.yaw, bearing(s, channel[2]) + 0.26 * Math.sin(p.time * 1.7)), -2 * dt, 2 * dt)
    height = 0.119
    if (s.elapsed > 4.2 && !s.fear && p.level > 0.56 && p.trend > 0) go(s, 'emerge', 2)
  } else if (s.state !== 'search') {
    const inward = s.state === 'enter' || s.state === 'emerge'
    const arrived = advance(s, channel[s.leg], inward ? 0.41 : 0.54 + s.fear * 0.35, 0.012, dt)
    if (arrived) {
      if (s.state === 'leave' && !s.leg) go(s, 'away', 0)
      else if (s.state === 'enter' || (s.state === 'back' && s.leg === 1)) go(s, 'shelter', 1)
      else if (inward && s.leg === 4) go(s, 'search', 4)
      else s.leg += inward ? 1 : -1
    }
  }
  const floor = surface(s.x, s.z)
  const tail = surface(s.x - 0.27 * Math.sin(s.yaw), s.z - 0.27 * Math.cos(s.yaw))
  const target = floor + height + 0.15 * s.fear + (food ? 0 : 0.014 * Math.sin(p.time * 3.1))
  let depth = Math.max(target, tail + 0.069)
  // Begin climbing before the rostrum reaches a shell. Descend again
  // only once the trailing fan is clear.
  for (const o of p.shells) {
    if (o.falling || o.y < depth - o.size) continue
    const gap = distance(s, o) - 0.44 * o.size
    if (gap > 0.24) continue
    const over = o.y + 0.45 * o.size + 0.094
    depth += Math.max(0, over - depth) * (1 - smooth(0.015, 0.24, gap))
  }
  s.y = clamp(s.y + clamp((depth - s.y) * 0.094, -dt * 0.61, dt * 0.72), floor + 0.068, p.level - 0.096)
  s.left = feel(s, -1, p.time, s.left)
  s.right = feel(s, 1, p.time, s.right)
  s.beat += dt * (6.7 + 18 * s.speed + 12 * s.fear)
}
