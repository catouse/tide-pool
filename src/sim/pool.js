import { angle, bearing, clamp, delta, distance, mix, randomStream, smooth, TAU } from './math.js'
import { basins, bed, clearOfRocks, dampRefuge, surface, waterAt, waterPath, RIPPLE_SPEED } from './habitat.js'
import { creep, reefSubject, starTracks } from './reef-life.js'
import { ledges, runoff } from './runoff.js'
import {
  offerings, assess, cost, load, leverage, unwieldy, weather, advantage, inspection,
  EXCHANGE, transferTime, transferProgress, liftEffort, seating, prefersFirst,
} from './choice.js'
import { makeCurrent, currentAt, updateCurrent, stroke, breakWave } from './current.js'
import { swashAt } from './swash.js'
import { scour, settle } from './silt.js'
import { flee, swim } from './shoal.js'
import { polyp, pulse } from './anemone.js'
import { graze, grazing } from './grazing.js'
import { growFilm } from './whorl.js'
import { ballast, fall, fillShell, pour, raiseAt, tipAt } from './shell-fill.js'
import { scavenge, scatter, shrimp } from './shrimp.js'
import { driftFood, dropMeal, feed, feedingReach, gather, smells, sweptFromGrip, washFood, withinReach, wrack } from './food.js'

export const STEP = 1 / 60
export const PERIOD = 144
export const LOW = 0.045,
  HIGH = 1.59
export { INSPECT, EXCHANGE } from './choice.js'
export const MAX_SHELLS = 20
export const MAX_TRACKS = 48
export const tideHeight = (phase) => mix(LOW, HIGH, 0.5 - 0.5 * Math.cos(phase * TAU))
export function tideLabel(p) {
  if (p.level < LOW + 0.023) return '低潮'
  if (p.level > HIGH - 0.023) return '高潮'
  return p.trend < 0 ? '退潮' : '涨潮'
}
const shellLift = (size) => 0.32 * size
const carryDistance = (size) => 0.363 * size
const reach = (c, s) => 0.36 * s.size + 0.432 * c.size
const anemones = [
  [-3.21, -1.87, 0.35, 0],
  [-3.12, -1.42, 0.205, 1],
  [-2.9, -2.06, 0.175, 0],
  [-2.56, 0.49, 0.255, 2],
  [-2.9, 0.37, 0.18, 2],
  [1.32, -2.28, 0.33, 1],
  [1.15, -1.94, 0.2, 0],
  [2.83, -0.91, 0.23, 1],
  [3.39, 0.31, 0.29, 2],
  [-2.47, 2.17, 0.31, 0],
  [-2.86, 2.29, 0.18, 2],
  [-0.88, -3.96, 0.24, 0],
]

const walkers = [
  [-0.83, 0.41, 1.12, 1.05, 0.88, 0],
  [-2.26, -1.33, 0.25, 0.76, 0.66, 2],
  [3.09, 1.57, -1.25, 0.61, 0.55, 3],
]

function addShell(pool, x, z, yaw, size, kind, owner = null) {
  const shell = {
    id: 'shell-' + (pool.shells.length + pool.departures + 1),
    wear: 0,
    film: pool.time ? 0.025 : 0.065 + 0.025 * kind,
    brushed: 0,
    rasp: null,
    burial: 0,
    pooling: 0,
    grit: 0,
    born: pool.time,
    x,
    z,
    yaw,
    size,
    kind,
    y: bed(x, z, pool) + shellLift(size),
    owner,
    claimed: null,
    falling: false,
    pitch: -0.15,
    roll: 0,
  }
  pool.shells.push(shell)
  return shell
}

export function createPool(seed = 27) {
  const pool = {
    seed,
    random: randomStream(seed),
    tick: 0,
    time: 0,
    phase: 0.228,
    level: tideHeight(0.228),
    wet: tideHeight(0.228) + 0.04,
    hour: 9.4,
    day: 1,
    trend: 1,
    change: null,
    shells: [],
    arrivals: 0,
    departures: 0,
    nextArrival: PERIOD * 0.8,
    crabs: [],
    ripples: [],
    starTracks: starTracks(),
    retained: basins.map((b) => b.lip),
    banks: basins.map((b) => b.lip + 0.18),
    drips: ledges.map(() => ({ size: 0 })),
    spills: [],
    tracks: [],
    silt: [],
    events: [],
    inputs: [],
    ...makeCurrent(seed),
    ...wrack(),
    ...grazing(),
    shrimp: shrimp(seed),
    fish: [],
  }
  pool.anemones = anemones.map((site, i) => polyp(site, i, pool.level))
  for (const [x, z, yaw, size, scale, kind] of walkers) {
    const id = 'crab-' + (pool.crabs.length + 1)
    const shell = addShell(pool, x, z, yaw, scale, kind, id)
    const c = {
      id,
      size,
      profile: pool.crabs.length,
      haul: 0,
      fatigue: 0,
      guard: 0,
      fright: null,
      surge: 0,
      x,
      z,
      y: bed(x, z, pool),
      yaw,
      shell: shell.id,
      target: null,
      goal: null,
      state: 'rest',
      notice: null,
      elapsed: 0,
      wait: 1.4 + pool.crabs.length * 5,
      check: 0,
      gait: 0,
      speed: 0,
      strain: 0,
      brace: 0,
      lean: 0,
      vigilance: 0,
      alarm: null,
      groom: null,
      claw: { x, y: bed(x, z, pool), z, weight: 0, open: 0 },
      tuck: 0,
      swaps: 0,
      returning: false,
      returned: false,
      feet: [],
    }
    pool.crabs.push(c)
    carry(pool, c, shell)
    feet(pool, c, 0)
  }
  addShell(pool, 1.24, 0.99, -1.04, 1.105, 1)
  addShell(pool, 1.34, -0.94, 0.31, 0.49, 3)
  addShell(pool, -1.05, 2.19, 1.34, 0.53, 4)
  for (let i = 0; i < 8; i++) {
    const x = -1.1 + ((i % 4) - 1.5) * 0.34,
      z = -2.6 + (Math.floor(i / 4) + pool.random()) * 0.28
    pool.fish.push({
      id: 'fish-' + i,
      species: 'fish',
      x,
      z,
      y: bed(x, z, pool) + 0.19,
      yaw: -0.62,
      fear: 0,
      wake: null,
      bank: 0,
      beat: i,
      size: 0.7 + pool.random() * 0.55,
    })
  }
  return pool
}

export function byId(pool, id) {
  if (typeof id !== 'string') return
  if (id === pool.shrimp?.id) return pool.shrimp.state !== 'away' ? pool.shrimp : undefined
  if (id.startsWith('kelp-')) return pool.food.find((f) => f.id === id && f.bites)
  if (id.startsWith('fish-')) return pool.fish.find((f) => f.id === id)
  if (id.startsWith('snail-')) return pool.snails.find((s) => s.id === id)
  if (id.startsWith('anemone-')) return pool.anemones.find((s) => s.id === id)
  return pool.crabs.find((c) => c.id === id) ?? pool.shells.find((s) => s.id === id) ?? reefSubject(id, pool)
}

function log(p, type, c, s) {
  p.events.push({ tick: p.tick, type, crab: c?.id, shell: s?.id })
  if (p.events.length > 40) p.events.shift()
}

function setState(c, state, wait = 0) {
  if (c.state === 'exchange') c.reflex = null
  c.coverUntil = 0
  if (c.state === 'inspect') {
    c.heft = 0
    c.pouring = false
  }
  if (c.state === 'watch') {
    c.watching = null
    c.rival = null
  }
  c.state = state
  c.notice = null
  c.elapsed = 0
  c.wait = wait
  c.speed = 0
}

function release(p, c) {
  c.choice = null
  if (c.meal) dropMeal(p, c)
  const shell = byId(p, c.target)
  if (shell?.claimed === c.id) {
    shell.claimed = null
    if (!shell.rock) {
      shell.pitch = -0.15
      shell.roll = 0
    }
    if (!shell.owner) shell.y = bed(shell.x, shell.z, p) + shellLift(shell.size) - shell.burial * shell.size
  }
  c.target = null
  c.goal = null
  c.watching = null
  c.returning = false
}

function ripple(p, x, z, strength, kind = 'splash') {
  if (p.ripples.length === 6) p.ripples.shift()
  const hit = { x, z, strength, time: p.time, kind }
  p.ripples.push(hit)
  return hit
}

export { RIPPLE_SPEED }

// The front reaches the near legs before the centre of the carapace.
// Each animal senses a given crest at most once, including on a rewind.
function sense(p, c, hit) {
  const bit = 1 << c.profile
  if (hit.heard & bit) return
  const gap = Math.max(0, distance(c, hit) - 0.36 * c.size)
  if (gap > (p.time - hit.time) * RIPPLE_SPEED) return
  hit.heard |= bit
  if (gap >= 1.48 || c.reflex) return
  if (gap > 0 && !waterPath(p, hit, c)) return
  const force = 1 - smooth(0.05, 1.48, gap)
  if (force < 0.045) return
  const sensitivity = [0.53, 0.64, 0.39][c.profile]
  const alarm = force + 0.36 * c.vigilance
  c.vigilance = clamp(c.vigilance + force * 0.68)
  if (alarm < sensitivity) {
    if (c.state !== 'hide') c.alarm = { x: hit.x, z: hit.z, time: p.time, until: p.time + 0.25 + alarm * 0.86 }
    return
  }
  if (c.state !== 'hide') log(p, 'startle', c, byId(p, c.target))
  const touched = c.state === 'inspect' || c.state === 'dig' || c.state === 'exchange'
  c.fright = {
    x: hit.x, z: hit.z, shell: touched ? c.target : c.fright?.shell,
    until: p.time + 26 + 18 * c.vigilance,
  }
  c.alarm = null
  if (c.state === 'exchange') {
    // Until the abdomen clears the old lip the crab can retrace its
    // steps. Beyond it, stop briefly, then hurry toward the new opening.
    const t = transferProgress(c)
    c.reflex = {
      at: c.elapsed, force, alarm,
      back: t < 0.12 + 0.16 * force ? 0.08 + 0.88 * t : 0,
      pause: (0.08 + 0.12 * force) * (1 - smooth(0.59, 0.82, t)),
      cover: smooth(0.59, 0.87, t) * (1.1 + 0.95 * force),
    }
    return
  }
  hide(p, c, alarm)
}

function hide(p, c, alarm) {
  release(p, c)
  setState(c, 'hide', 1.38 + 1.28 * alarm + 0.95 * c.vigilance + [0, -0.28, 0.47][c.profile])
}

function alarmFront(p, hit) {
  const front = (p.time - hit.time) * RIPPLE_SPEED
  if (front > 2.3) return
  function reached(animal, radius, range) {
    if (hit.touched[animal.id]) return false
    const gap = distance(animal, hit)
    if (gap > front + radius) return false
    hit.touched[animal.id] = true
    return gap < range && waterPath(p, hit, animal)
  }
  for (const a of p.anemones) if (reached(a, a.r, 0.93)) a.retreat = 2.2
  for (const s of p.snails) if (reached(s, 0.22 * s.size, 0.66)) s.retreat = 3.3
  if (p.shrimp.state !== 'away' && reached(p.shrimp, 0.12, 0.78)) scatter(p.shrimp)
  for (const f of p.fish) {
    if (reached(f, 0.16 + 0.21 * f.size, 2.3)) flee(p, f, hit, 1 - 0.81 * smooth(0.42, 2.3, distance(f, hit)))
  }
}

function disturb(p, x, z) {
  const wet = surface(x, z, p) < waterAt(p, x, z)
  const hit = wet ? ripple(p, x, z, 1) : { x, z, time: p.time }
  hit.heard = 0
  for (const c of p.crabs) sense(p, c, hit)
  if (!wet) {
    for (const s of p.snails) if (distance(s, hit) < 0.38) s.retreat = 1.8
    return
  }
  scour(p, x, z, 0.62)
  hit.touched = {}
  alarmFront(p, hit)
}

// Test the swept path, allowing neighbours that start close together to separate.
function clearance(p, a, b) {
  const shells = byId(p, a.shell).size + byId(p, b.shell).size
  return Math.max(0.665 * (a.size + b.size), 0.705 * shells)
}

// The rear of the carried shell sweeps a wider arc when the crab pivots.
function turnRadius(p, c) {
  return Math.max(0.51 * c.size, 0.714 * byId(p, c.shell).size)
}

const pushLimit = (c, s) => 0.37 * c.size + 0.33 * s.size

function clearPath(p, a, b, stop = 0) {
  const length = Math.max(0, distance(a, b) - stop)
  const count = Math.ceil(length * 5)
  const yaw = bearing(a, b)
  const dx = Math.sin(yaw),
    dz = Math.cos(yaw)
  function crosses(obstacle, radius) {
    const x = obstacle.x - a.x,
      z = obstacle.z - a.z
    const d = Math.min(x * dx + z * dz, length)
    return d > 0 && (x - d * dx) ** 2 + (z - d * dz) ** 2 < radius * radius
  }
  for (const c of p.crabs) {
    if (c !== a && crosses(c, clearance(p, a, c) + 0.015)) return false
  }
  const radius = turnRadius(p, a)
  const back = a.detour && !b.id && byId(p, a.shell)
  for (const s of p.shells) {
    if (s.owner || s === b) continue
    // A loose shell jammed against rock can no longer give way. Pick a
    // tangent or a way out before trying to push in the same direction.
    if (back && !s.claimed && distance(a, s) > pushLimit(a, s) + 0.008) {
      // A pinned whorl cannot pivot yet. A sidestep must open the gap
      // behind the crab as well as clear a path for its feet.
      if (distance(back, s) < 0.35 * (back.size + s.size) && (s.x - back.x) * dx + (s.z - back.z) * dz > 0)
        return false
      continue
    }
    if (crosses(s, radius + 0.38 * s.size)) return false
  }
  for (let i = 1; i <= count; i++) {
    const d = (length * i) / count
    if (!clearOfRocks(a.x + dx * d, a.z + dz * d, 0.61 * a.size)) return false
  }
  return true
}

function freeSpot(p, pos, c, radius, canPush = false) {
  return (
    Math.abs(pos.x) < 3.62 &&
    pos.z > -2.93 &&
    pos.z < 2.77 &&
    clearOfRocks(pos.x, pos.z, radius) &&
    clearPath(p, c, pos) &&
    p.crabs.every((other) => other === c || distance(other, pos) > radius + turnRadius(p, other)) &&
    p.shells.every(
      (s) => s.owner || (canPush && !s.claimed && !s.falling) || distance(s, pos) > radius + 0.35 * s.size,
    )
  )
}

function offer(p, c, style) {
  if (!c?.shell || c.target || p.shells.length >= MAX_SHELLS || c.state === 'hide' || c.state === 'trial')
    return false
  if (p.shells.some((s) => s.falling && s.offeredTo === c.id)) return false
  if (style && !Object.hasOwn(offerings, style)) return false
  const count = p.shells.length + p.departures - 6 - p.arrivals
  const type = offerings[style] ?? offerings[['roomy', 'light', 'heavy', 'chipped'][count % 4]]
  const newSize = c.size * type.scale
  for (let i = 0; i < 32; i++) {
    const yaw = c.yaw + i * 2.4,
      radius = (1.56 - 0.4 * (i / 32)) * c.size
    const x = c.x + radius * Math.sin(yaw),
      z = c.z + radius * Math.cos(yaw)
    if (!freeSpot(p, { x, z }, c, newSize * 0.52)) continue
    const s = dropShell(p, type, x, z, yaw, newSize, c)
    if (c.meal) dropMeal(p, c)
    c.goal = null
    c.detour = false
    setState(c, 'rest', 1)
    return s
  }
  return false
}

function dropShell(p, type, x, z, yaw, size, c) {
  const s = addShell(p, x, z, yaw + Math.PI - 0.85, size, type.kind)
  if (p.shells.length === MAX_SHELLS) p.nextEbb ??= p.time + PERIOD
  s.chipped = !!type.chipped
  s.y = Math.max(s.y, waterAt(p, x, z)) + 1.3
  s.falling = true
  s.landingYaw = s.yaw
  s.yaw -= 0.64
  s.pitch = 0.23
  s.velocity = 0
  if (c) s.offeredTo = c.id
  else s.placed = true
  log(p, 'offer', c, s)
  return s
}

// Use one footprint for the preview, splash and underwater drift.
// A neutral vacancy need not be reachable by any particular crab.
function openBed(p, x, z, size, except) {
  if (!(Math.abs(x) < 3.72 && z > -3.21 && z < 2.88) || !clearOfRocks(x, z, 0.44 * size)) return false
  const site = { x, z }
  return (
    p.shells.every((s) => s === except || distance(s, site) > 0.405 * (size + s.size)) &&
    p.crabs.every((c) => distance(c, site) > 0.39 * size + 0.55 * c.size) &&
    p.anemones.every((a) => distance(a, site) > 0.39 * size + a.r)
  )
}

export function dropSize(p, { x, z, style, id }) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 0
  if (p.shells.length >= MAX_SHELLS || !Object.hasOwn(offerings, style)) return 0
  const c = id && p.crabs.find((crab) => crab.id === id)
  if (id && !c) return 0
  const type = offerings[style]
  const size = c ? c.size * type.scale : type.size
  return openBed(p, x, z, size) ? size : 0
}

function place(p, input) {
  const size = dropSize(p, input)
  if (!size) return false
  const { x, z, style } = input
  const yaw = Math.atan2(x, z) + 0.37 * p.shells.length
  return dropShell(p, offerings[style], x, z, yaw, size)
}

// All environmental input goes through the same step-stamped, replayable interface.
export function act(p, input) {
  let result = true
  if (input.type === 'splash') disturb(p, input.x, input.z)
  else if (input.type === 'feed') result = feed(p, input.x, input.z, input.sunk ? 'bed' : 'float', input.y)
  else if (input.type === 'wave') result = breakWave(p, true)
  else if (input.type === 'stroke') {
    result = stroke(p, input)
    const last = p.ripples.at(-1)
    if (result && (!last || p.time - last.time > 0.13)) {
      ripple(p, input.x, input.z, 0.47)
      scour(p, input.x, input.z, 0.73)
    }
  } else if (input.type === 'offer') result = offer(p, byId(p, input.id), input.style)
  else if (input.type === 'place') result = place(p, input)
  else if (input.type === 'tide') {
    // Reflect the phase around high tide to reverse the current without
    // jumping the water line or winding through the opposite extreme.
    const goingUp = input.direction ? input.direction > 0 : tideHeight(input.phase) > p.level
    const start = goingUp === p.phase < 0.5 ? p.phase : 1 - p.phase
    const phase = input.direction ? mix(start, goingUp ? 0.5 : 1, 0.5) : input.phase
    const end = goingUp === phase < 0.5 ? phase : 1 - phase
    const span = end - start
    p.change = { start, span, age: 0, duration: Math.max(1, Math.abs(span) * 13) }
  } else return false
  if (result) p.inputs.push({ ...input, tick: p.tick })
  return result
}

function environment(p) {
  const old = p.level
  if (p.change) {
    const d = p.change
    d.age += STEP
    p.phase = (1 + d.start + d.span * smooth(0, d.duration, d.age)) % 1
    if (d.age >= d.duration) p.change = null
  } else p.phase = (p.phase + STEP / PERIOD) % 1
  p.level = tideHeight(p.phase)
  p.surge = p.level - old
  p.trend = Math.sign(p.level - old)
  updateCurrent(p)
  if (p.breaker && !p.breaker.passed && p.time - p.breaker.start >= 1.1) {
    p.breaker.passed = true
    washIn(p)
    washFood(p)
  }
  runoff(p, STEP, ripple)
  if (p.spills.length) fall(p, ripple)
  settle(p, STEP)
  p.wet = Math.max(p.level + 0.04, p.wet - STEP * 0.014)
  p.hour = (9.4 + (p.time * 12) / PERIOD) % 24
  p.day = smooth(5.2, 8, p.hour) * (1 - smooth(16.9, 19.7, p.hour))
  while (p.ripples.length && p.time - p.ripples[0].time > 2.4) p.ripples.shift()
  let remaining = 0
  for (const mark of p.tracks) {
    const wash = smooth(-0.015, 0.064, waterAt(p, mark.x, mark.z) - mark.y)
    const foam = p.breaker ? swashAt(p, mark.x, mark.z, 3) : 0
    mark.life -= STEP * (0.072 + wash * (0.53 + 0.88 * foam + Math.min(2, Math.abs(p.surge) * 230)))
    if (mark.life > 0) p.tracks[remaining++] = mark
  }
  p.tracks.length = remaining
  for (const s of p.shells) {
    if (!s.falling) continue
    const before = s.y - shellLift(s.size)
    const level = waterAt(p, s.x, s.z)
    s.velocity += (before < level ? 4 : 13) * STEP
    if (before < level) s.velocity *= 0.937
    s.y -= s.velocity * STEP
    if (!s.splashed && s.y - shellLift(s.size) <= level && bed(s.x, s.z, p) < level) {
      s.splashed = true
      ripple(p, s.x, s.z, 1.2, 'shell')
    }
    if (s.placed && s.splashed) {
      const flow = currentAt(p, s.x, s.z, drift)
      const drag = STEP * 0.76 * smooth(0, 0.24, level - before) / Math.max(0.64, s.size)
      const x = s.x + flow.x * drag, z = s.z + flow.z * drag
      if (drag && openBed(p, x, z, s.size, s)) {
        s.x = x
        s.z = z
        s.landingYaw += (flow.x - flow.z) * drag
      }
    }
    const ground = bed(s.x, s.z, p) + shellLift(s.size)
    const tilt = smooth(0, 1.29, s.y - ground)
    s.yaw = s.landingYaw - 0.64 * tilt
    s.pitch = -0.15 + 0.38 * tilt
    if (s.y <= ground) {
      s.falling = false
      s.y = ground
      scour(p, s.x, s.z, s.size)
      const c = byId(p, s.offeredTo)
      if (c?.state === 'rest') c.wait = 0
      if (s.placed) {
        for (const nearby of p.crabs) {
          if (distance(nearby, s) > 3.4) continue
          if (nearby.state === 'rest') nearby.wait = Math.min(nearby.wait, nearby.elapsed + 0.72)
          if (nearby.state === 'walk') nearby.check = Math.min(nearby.check, 0.46)
        }
      }
      log(p, 'land', c, s)
    }
  }
}

// Vacant shells roll with the wash at the water line. A claw bracing an aperture
// takes it out of the current. Keep every shell and its ID when it moves.
function roll(p, s, dx, dz) {
  if (!clearOfRocks(s.x + dx, s.z + dz, 0.4 * s.size)) {
    // A loose shell can slide along the base of a rock, even if the
    // perpendicular component of the push would wedge it in the rock.
    if (clearOfRocks(s.x + dx, s.z, 0.4 * s.size)) dz = 0
    else if (clearOfRocks(s.x, s.z + dz, 0.4 * s.size)) dx = 0
    else return
  }
  // Leave the contact solver some give at the lip, but never push the
  // solid whorl through a neighbour that cannot roll away from a rock.
  const blocks = (x, z, r) => (x + dx) ** 2 + (z + dz) ** 2 < Math.min(r * r, x * x + z * z)
  for (const other of p.shells) {
    if (other === s || other.owner || other.falling) continue
    if (blocks(s.x - other.x, s.z - other.z, 0.32 * (s.size + other.size))) return
  }
  for (const c of p.crabs) {
    const worn = byId(p, c.shell)
    if (blocks(s.x - c.x, s.z - c.z, 0.42 * c.size + 0.35 * s.size)) return
    // Ownership changes at the end of the transfer, but the old shell
    // has already stopped following the crab's back through the turn.
    if (c.state === 'exchange') {
      if (blocks(s.x - worn.x, s.z - worn.z, 0.35 * (worn.size + s.size))) return
      continue
    }
    const d = carryDistance(worn.size)
    if (blocks(s.x - c.x + Math.sin(c.yaw) * d, s.z - c.z + Math.cos(c.yaw) * d, 0.35 * (worn.size + s.size)))
      return
  }
  // A drifting shell integrates thousands of tiny surge differences. Keep
  // the obstacle shared by all fish stable well below the contact tolerance.
  s.x = Math.round((s.x + dx) * 1e10) / 1e10
  s.z = Math.round((s.z + dz) * 1e10) / 1e10
  s.burial = Math.max(0, s.burial - Math.hypot(dx, dz) * 0.36)
  s.y = bed(s.x, s.z, p) + shellLift(s.size) - s.burial * s.size
  scrape(p, s, dx, dz)
  s.yaw += (dx * Math.cos(s.yaw) - dz * Math.sin(s.yaw)) / (0.44 * s.size)
}

function scrape(p, s, dx, dz) {
  s.run = (s.run ?? 0) + Math.hypot(dx, dz)
  if (s.run < 0.064 * s.size) return
  s.run = 0
  const { x, z, size } = s
  if (p.tracks.length >= MAX_TRACKS) p.tracks.shift()
  p.tracks.push({ x, z, y: bed(x, z, p), size, yaw: Math.atan2(dx, dz), life: 1, time: p.time, drag: true })
  scour(p, x, z, 0.48 * size, Math.atan2(dx, dz))
}

// A flood striking the aperture fills it before the rest of the shell
// submerges. The extra weight pulls the lip down and damps the next roll.
// A blocked shell can tip under pressure but only travel excites the bumps.
function rockShell(s, flow, depth, travel) {
  const speed = flow ? Math.hypot(flow.x, flow.z) : 0
  const push = smooth(0.13, 0.86, speed) * smooth(0.01, 0.23, depth) * (1 - smooth(0.84, 1.8, depth))
  if (!push && !s.rock) return
  const r = (s.rock ??= { pitch: 0, roll: 0, fill: 0, run: 0 })
  const sn = Math.sin(s.yaw), cs = Math.cos(s.yaw)
  const along = speed ? (flow.x * sn + flow.z * cs) / speed : 0
  const side = speed ? (flow.x * cs - flow.z * sn) / speed : 0
  const intake = push * smooth(-0.2, 0.78, -along) * smooth(0.05, 0.34, depth + s.burial)
  r.fill += (intake - r.fill) * (intake > r.fill ? 0.16 : 0.046)
  r.run += travel / s.size
  const force = Math.min(1.24, leverage(s) * push) * (1 - 3.4 * s.burial) / (1 + 0.85 * r.fill)
  const bump = Math.min(1, travel / (STEP * s.size)) * Math.sin(26 * r.run + 7 * s.x)
  const pitch = -0.15 + 0.21 * r.fill + force * (0.16 * along + 0.09 * bump)
  const roll = force * (0.33 * side + 0.16 * Math.max(0, along) + 0.08 * bump)
  r.pitch += STEP * (178 * (pitch - s.pitch) - 15 * r.pitch)
  r.roll += STEP * (155 * (roll - s.roll) - 12 * r.roll)
  s.pitch += STEP * r.pitch
  s.roll += STEP * r.roll
  if (!push && r.fill + Math.abs(s.pitch + 0.15) + Math.abs(s.roll) + Math.abs(r.pitch) + Math.abs(r.roll) < 0.001) {
    s.rock = null
    s.pitch = -0.15
    s.roll = 0
  }
}

const drift = {}
const mobile = (p, s) => !s.owner && !s.falling && (!s.claimed || byId(p, s.claimed).state === 'approach')

// A small supply of shells outside the inlet. One crest can lift one shell.
// It must clear the mouth of the channel before it can be inspected.
const offshore = [
  { size: 1.01, spread: 0.13, kind: 0, damage: 0.72 },
  { size: 0.748, spread: 0.09, kind: 4, damage: 0.18 },
  { size: 0.589, spread: 0.049, kind: 2, damage: 0.08 },
]
function washIn(p) {
  if (
    p.arrivals - p.departures >= offshore.length ||
    p.time < p.nextArrival ||
    p.trend < 0 ||
    p.level < 0.35 ||
    p.shells.length >= MAX_SHELLS
  )
    return
  const rng = randomStream(p.seed + (p.arrivals + 1) * 4903)
  // Later floods sample a different shape in each size band. Nothing is
  // sized to fit a particular crab, or added until the ebb frees space.
  const type = offshore[p.arrivals] ?? {
    size: [1.03, 0.706, 0.59, 0.886][(p.arrivals - offshore.length) % 4],
    spread: 0.103,
    kind: Math.floor(rng() * 5),
    damage: 0.12,
  }
  const size = type.size + type.spread * rng()
  const mouth = [
    { x: -1.62, z: -4.1 },
    { x: -0.21, z: -3.72 },
  ].find(
    (pt) =>
      clearOfRocks(pt.x, pt.z, size * 0.44) &&
      p.shells.every((s) => distance(s, pt) > 0.43 * (s.size + size)),
  )
  if (!mouth) return
  const { x, z } = mouth
  const s = addShell(p, x, z, (p.time * 1.71) % TAU, size, type.kind)
  s.chipped = rng() < type.damage
  // Thin-walled shells can lose a little of the outer flare without a
  // fracture through the mouth. The usable opening is still worth testing.
  s.nicked = !s.chipped && s.kind === 4 && rng() < 0.5
  s.washedIn = p.time
  s.rolling = true
  p.nextArrival = p.time + PERIOD * 0.77
  p.arrivals++
  if (p.arrivals === offshore.length) p.nextEbb ??= p.time + PERIOD * 1.24
  log(p, 'wash', null, s)
}

// Only a long-idle vacancy can be picked up by the ebb. Guide it through
// the deep channel with the same collision solver as an incoming shell.
const inlet = { x: -0.84, z: -4.28 }
function undertow(p) {
  if (p.nextEbb == null || p.time < p.nextEbb || p.trend >= 0 || p.level < 0.99 || p.phase < 0.56) return
  p.nextEbb = p.time + 0.86 * PERIOD
  let best,
    near = 5.3
  for (const s of p.shells) {
    if (s.owner || s.claimed || s.falling || s.rolling || p.time - (s.lastVisit?.time ?? s.born) < PERIOD)
      continue
    if (p.crabs.some((c) => c.watching === s.id || (c.state === 'trial' && c.previousShell === s.id)))
      continue
    const d = distance(inlet, s)
    if (d >= near || p.level < s.y + 0.18 || Math.abs(s.x) > 2.9) continue
    best = s
    near = d
  }
  if (!best) return
  best.rolling = best.outgoing = true
  log(p, 'ebb', null, best)
}

function recede(p, s) {
  const d = distance(inlet, s)
  if (s.dive || d < 0.12) {
    s.dive = Math.min(1, (s.dive ?? 0) + STEP * 0.82)
    if (s.dive === 1) {
      log(p, 'depart', null, s)
      p.departures++
      p.shells.splice(p.shells.indexOf(s), 1)
    }
    return
  }
  if (p.trend >= 0 || p.level < s.y + 0.05 || p.phase > 0.78) {
    s.outgoing = s.rolling = false
    s.pitch = -0.15
    return
  }
  const run = (STEP * (0.4 + 0.15 * Math.sin(p.time * 3.5))) / Math.max(0.7, s.size)
  const dx = ((inlet.x - s.x) * run) / d,
    dz = ((inlet.z - s.z) * run) / d
  const x = s.x,
    z = s.z
  roll(p, s, dx, dz)
  s.vx = (s.x - x) / STEP
  s.vz = (s.z - z) / STEP
  s.pitch = -0.15 + 0.11 * Math.sin(d * 14)
}

function rideCrest(p, s) {
  const age = p.time - s.washedIn
  const speed = (1 - smooth(0.42, 3.4, age)) * smooth(0.01, 0.16, p.level - bed(s.x, s.z, p))
  const v = currentAt(p, s.x, s.z, drift)
  // The inlet widens towards the pool. As friction slows the rolling
  // shell, its orientation deflects it from the centre of the wash.
  const spread = Math.sin(s.washedIn * 2.1 + p.seed) * smooth(0.24, 1.21, age)
  const dx = STEP * speed * (0.52 + v.x * 0.41 + spread * 0.87)
  const dz = STEP * speed * (1.54 + v.z * 0.62)
  const x = s.x,
    z = s.z
  roll(p, s, dx, dz)
  s.vx = (s.x - x) / STEP
  s.vz = (s.z - z) / STEP
  s.pitch = -0.15 + speed * 0.25 * Math.sin(age * 9)
  if (speed === 0 || (s.x === x && s.z === z)) {
    s.rolling = false
    s.pitch = -0.15
    scour(p, s.x, s.z, 0.64 * s.size)
  }
}

function looseShells(p) {
  undertow(p)
  for (let i = 0; i < p.shells.length; i++) {
    const s = p.shells[i]
    const water = waterAt(p, s.x, s.z)
    if (water > s.y + 0.06 * s.size) s.rinsed = p.time
    if (p.tick % 30 === 0 && !s.falling) growFilm(s, p.day, Math.max(p.wet, water), 30 * STEP)
    if (!mobile(p, s)) continue
    fillShell(s, water, STEP)
    if (s.outgoing) {
      recede(p, s)
      if (s.dive === 1) i--
      continue
    }
    if (s.rolling) {
      rideCrest(p, s)
      continue
    }
    if (p.sandTick === p.tick) s.y = bed(s.x, s.z, p) + shellLift(s.size) - s.burial * s.size
    const depth = (water - s.y) / s.size + 0.32 - s.burial
    // The crest scours the lip. Slow backwash lets stirred grains settle
    // around the lower whorl until a claw or the next wave frees it.
    if (s.burial || (s.grit && depth > 0 && p.strokes.length) || (p.breaker && depth > 0 && depth < 0.95)) {
      const back = swashAt(p, s.x, s.z, 2)
      const front = swashAt(p, s.x, s.z, 3)
      let scourByHand = 0
      if ((s.burial || s.grit) && depth > 0 && p.strokes.some((st) => distance(st, s) < 0.95)) {
        currentAt(p, s.x, s.z, drift)
        scourByHand = smooth(0.18, 0.86, Math.hypot(drift.x, drift.z))
      }
      const settling = 0.31 + 0.22 * smooth(0.25, 0.44, p.breaker?.height ?? 0)
      // Some grains sink past the rim. Clearing the bank does not clean
      // the inside, though a stroke across the mouth can rinse it out.
      const trap = 1 - smooth(-0.18, 0.18, s.pitch)
      s.grit = clamp(s.grit + STEP * (2.8 * settling * back * trap - 0.41 * scourByHand))
      s.burial = clamp(s.burial + STEP * (settling * back - 0.46 * front - 0.35 * scourByHand), 0, 0.18)
      s.y = bed(s.x, s.z, p) + shellLift(s.size) - s.burial * s.size
    }
    if (depth > 0.01 && depth < 1.8) {
      currentAt(p, s.x, s.z, drift, true)
      const x = s.x, z = s.z
      const motion = Math.hypot(drift.x, drift.z)
      // The exposed toe of a heavy shell catches in sand. A flooded shell
      // on the deep bed only moves under a passing breaker or a hand sweep.
      const wash = smooth(0.085, 0.35, depth) * (1 - smooth(0.39, 0.72, depth))
      const pulse = smooth(0.14, 0.74, motion) * smooth(0.01, 0.26, depth)
      const drag = (STEP * (wash * 0.19 + pulse * 0.36) * (1 - 2.7 * s.burial)) / Math.max(0.5, s.size)
      if (drag) roll(p, s, drift.x * drag, drift.z * drag)
      const travel = Math.hypot(s.x - x, s.z - z)
      rockShell(s, drift, depth, travel)
      // Keep the first vacancy actually carried by this crest. A shell
      // wedged against a rock may pitch just as far without going anywhere.
      if (p.breaker && !p.breaker.carried && !s.claimed && drift.crest > 0.32 &&
        travel > 0.1 * STEP * s.size && s.rock?.run > 0.05) p.breaker.carried = s.id
    } else if (s.rock) rockShell(s, null, depth, 0)
    for (const c of p.crabs) {
      if (s.claimed || !c.detour || c.state !== 'walk') continue
      const d = distance(s, c),
        near = 0.49 * c.size + 0.39 * s.size
      if (d >= near || d < 0.0001) continue
      const shift = Math.min(0.012, near - d) / d
      roll(p, s, (s.x - c.x) * shift, (s.z - c.z) * shift)
    }
  }
  // Solve contacts after the whole bed has moved. Push through a pile of
  // loose shells rather than letting the last one overlap a worn shell.
  for (let pass = 0; pass < 4; pass++) {
    let crowded = false
    for (let i = 0; i < p.shells.length; i++) {
      const a = p.shells[i]
      if (a.falling) continue
      for (let j = 0; j < i; j++) {
        const b = p.shells[j]
        const min = 0.36 * (a.size + b.size)
        if (b.falling || Math.abs(a.x - b.x) > min + 0.23 || Math.abs(a.z - b.z) > min + 0.23) continue
        const canA = mobile(p, a),
          canB = mobile(p, b)
        if (!canA && !canB) continue
        const s = canA ? a : b,
          other = canA ? b : a
        let dx = s.x - other.x,
          dz = s.z - other.z
        if (other.owner) {
          const c = byId(p, other.owner)
          if (c.tuck) {
            // Keep room for the full extension of a startled crab.
            const x = s.x - c.x + Math.sin(c.yaw) * carryDistance(other.size)
            const z = s.z - c.z + Math.cos(c.yaw) * carryDistance(other.size)
            if (x * x + z * z < dx * dx + dz * dz) {
              dx = x
              dz = z
            }
          }
        }
        const d = Math.hypot(dx, dz)
        if (d >= min - 0.00001 || d < 0.00001) continue
        const push = (min - d) / d
        if (pass === 0 && d < min - 0.0008) {
          // Resting pressure in a pile is not a series of fresh impacts.
          if (p.tick - (s.lastPush ?? -60) > 9) s.knock = p.tick
          s.lastPush = p.tick
        }
        if (d < min - 0.002) crowded = true
        if (canA && canB) {
          const split = other.size / (s.size + other.size)
          roll(p, other, -dx * push * (1 - split), -dz * push * (1 - split))
          roll(p, s, dx * push * split, dz * push * split)
        } else roll(p, s, dx * push, dz * push)
      }
    }
    if (!crowded) break
  }
}

function carry(p, c, s) {
  const d = carryDistance(s.size) - (0.105 + 0.065 * c.tuck) * c.tuck * c.size
  s.x = c.x - Math.sin(c.yaw) * d
  s.z = c.z - Math.cos(c.yaw) * d
  s.y =
    Math.max(bed(s.x, s.z, p) + shellLift(s.size), c.y + shellLift(s.size) + (1 - c.tuck) * 0.046 * c.size) +
    0.014 * Math.sin(c.gait * 2) * c.speed
  s.yaw = c.yaw
  s.pitch = 0.24 * (1 - c.tuck) + 0.034 * c.speed * Math.sin(c.gait)
  s.roll = c.strain * 0.19 * Math.sign(c.trialSide || 1) + 0.11 * c.lean
  s.pitch -= 0.07 * c.brace
  const seat = seating(c, s)
  if (seat) s.y = Math.max(bed(s.x, s.z, p) + shellLift(s.size), s.y - 0.037 * c.size * seat)
  if (c.state === 'trial') {
    s.pitch += 0.1 * Math.sin(c.gait) * c.speed - 0.16 * c.strain
    s.y = Math.max(bed(s.x, s.z, p) + shellLift(s.size), s.y - c.strain * 0.066 * c.size)
  } else if (c.state === 'settle') {
    const adjust = Math.sin(Math.PI * smooth(0.1, 1.83, c.elapsed))
    s.roll += 0.093 * Math.sin(c.elapsed * 7.1) * adjust
    s.pitch -= 0.125 * adjust
  }
}

// A known shell can wash into a different feeding area. Passing time alone,
// or rocking back and forth at one spot, never resets the crab's decision.
function movedSinceVisit(p, s) {
  const at = s.lastVisit
  return at && p.time - at.time > PERIOD * 1.25 && distance(at, s) > 0.76 * s.size
}

function findShell(p, c, lookOnly = false) {
  let best = null,
    score = 0,
    watch = null
  const worn = byId(p, c.shell)
  const oldFit = Math.abs(worn.size / c.size - 1.07)
  for (const s of p.shells) {
    if (s.falling || s.rolling || (c.avoid === s.id && p.time < c.retryAt)) continue
    // A deliberate trial may reverse immediately. Otherwise leave a freshly
    // vacated shell to the neighbours until conditions have had time to change.
    if (s.lastVisit?.owner === c.id && p.time - s.lastVisit.time < PERIOD * 0.5) continue
    const moved = movedSinceVisit(p, s)
    const ratio = s.size / c.size
    const better = ratio >= 0.93 && ratio <= 1.24 && !s.owner && !s.claimed && advantage(c, worn, s) > 0.057
    if (
      !moved &&
      s.rejected?.includes(c.id) &&
      (!better || !s.lastVisit || p.time - s.lastVisit.time < PERIOD || s.chipped)
    )
      continue
    const d = distance(s, c),
      offered = s.offeredTo === c.id
    const fit = Math.abs(ratio - 1.07)
    // A rival can keep an eye on either side of an exchange. Only the
    // first crab to approach holds a claim. Watching never reserves a shell.
    if (s.owner || s.claimed) {
      const other = byId(p, s.owner || s.claimed)
      if (
        other !== c &&
        (other.state === 'dig' ||
          other.state === 'inspect' ||
          other.state === 'exchange' ||
          (s.claimed && other.state === 'approach')) &&
        d < 2.85 &&
        d > c.size &&
        ratio >= 0.91 &&
        ratio <= 1.25 &&
        fit < oldFit + 0.01 &&
        p.time >= (c.watchAfter ?? 0) &&
        clearPath(p, c, s, 1.2 * c.size)
      )
        watch = s
      continue
    }
    const novel = (s.washedIn || (s.placed && !s.lastVisit) || moved || better) && d < 3.4
    // Up close, an unfamiliar flared lip invites a probe even if the
    // cavity inside turns out to be too small for this crab.
    const probe = novel && !s.lastVisit && d < 1.55 * c.size && ratio >= 0.76
    if (!offered && ((!probe && ratio < 0.93) || ratio > 1.24 || (!novel && fit + 0.055 > oldFit) || d > 3.6))
      continue
    if (p.crabs.some((other) => other !== c && distance(s, other) < turnRadius(p, other) + 0.36 * s.size))
      continue
    if (
      !clearPath(p, c, s, novel ? reach(c, s) : carryDistance(s.size)) ||
      !clearOfRocks(s.x, s.z, 0.49 * s.size)
    )
      continue
    // The impact draws both neighbours, but it cannot change the verdict.
    const splash = s.placed && !s.lastVisit ? 0.88 * (1 - smooth(1, 5, p.time - s.born)) : 0
    const shelter = offered ? 0 : dampRefuge(p, s.x, s.z, s.y - shellLift(s.size))
    const value = (offered ? 16 : 10) + splash - fit * 8 - d + 0.46 * shelter
    if (value > score) {
      best = s
      score = value
    }
  }
  if (lookOnly) return best?.id ?? watch?.id
  if (!best) {
    if (!watch) return false
    if (watch.placed && watch.claimed) return joinApproach(p, c, watch, watch.claimed)
    c.watching = watch.id
    setState(c, 'watch', 7.2)
    return true
  }
  beginApproach(p, c, best)
  return true
}

// A moving shell draws attention from further away than a quiet one.
// At this distance a crab can judge the silhouette but not the cavity.
function spotRival(p, c, worn) {
  if (p.time < (c.watchAfter ?? 0) || c.claw.weight || c.groom || c.notice) return
  if (p.shells.some((s) => s.offeredTo === c.id)) return
  for (const other of p.crabs) {
    if (other === c || (!other.target && other.state !== 'trial')) continue
    const trial = other.state === 'trial'
    const next = byId(p, trial ? other.previousShell : other.target)
    if (!next || next.rolling) continue
    const old = byId(p, other.shell)
    const trail =
      !trial &&
      other.size > c.size &&
      next.size > 1.26 * c.size &&
      old.size < c.size * 1.36 &&
      (next.offeredTo || next.placed || worn.wear > 0.29) &&
      old.wear < worn.wear + 0.18
    const s = trail ? old : next
    const d = distance(c, s)
    const ratio = s.size / c.size
    if (d > 3.35 || d < 0.69 * c.size || ratio < 0.82 || ratio > 1.36) continue
    if (s.rejected?.includes(c.id) || (s.lastVisit?.owner === c.id && p.time - s.lastVisit.time < PERIOD)) continue
    const attractive = Math.abs(ratio - 1.07) < 0.17 || advantage(c, worn, s) > 0.055
    if (!trail && !attractive && !(worn.wear > 0.42 && d < 2.55)) continue
    if (!trial && !trail && !s.washedIn && !s.offeredTo && !s.placed && worn.wear < 0.35) continue
    if (!clearPath(p, c, s, 1.55 * c.size)) continue
    return joinApproach(p, c, s, other.id)
  }
}

function joinApproach(p, c, s, rival) {
  c.goal = null
  c.detour = false
  c.rival = rival
  c.watching = s.id
  c.watchAfter = p.time + 14
  setState(c, 'watch', 6.3 + 2.6 * clamp(distance(c, s) - 1))
  return true
}

function waitForShell(p, c, s) {
  const other = byId(p, c.rival)
  const claimed = byId(p, s.claimed)
  const occupied = s.owner && (!other.target || s.owner !== other.id)
  if (s.owner === other.id && other.state === 'exchange') c.wait = Math.max(c.wait, c.elapsed + 3.1)
  const fit = s.size / c.size
  const close = distance(c, s) < 1.48 * c.size
  const poorFit = close && (fit < 0.9 || fit > 1.26)
  if (s.rolling || occupied || c.elapsed >= c.wait || (poorFit && c.elapsed > 1.2)) {
    c.watchAfter = p.time + 12
    setState(c, 'rest', 1.45)
    return
  }
  // Both can walk to the same shell. Only a real touch wins an open
  // race. Braced claws and an animal still wearing it are never displaced.
  const free = !s.owner && (!claimed || (claimed.state === 'approach' && !claimed.returning))
  // With two sets of legs on either side there is only room to lean
  // in and hook the rim with the large claw, not to take the last stride.
  const stop = free
    ? reach(c, s) + (claimed ? 0.09 * c.size : 0)
    : Math.max(1.38 * c.size, 0.62 * (s.size + c.size))
  c.speed = 0
  const open = clearPath(p, c, s, stop)
  if (!open && other.state === 'trial' && s.id === other.previousShell) {
    // Leave room for the trial walk. If a head-on approach would cut
    // across it, stay back until the present occupant has stepped aside.
    faceShell(p, c, s)
    return
  }
  if (!open) {
    // Watch the opening from the side if the other animal is in the way.
    // Test both shoulders before giving up, without nudging a third shell.
    if (!c.goal && p.tick % 23 === c.profile) {
      for (const offset of [0.98, -0.98]) {
        const a = bearing(c, s) + offset
        const point = { x: c.x + Math.sin(a) * 0.46 * c.size, z: c.z + Math.cos(a) * 0.46 * c.size }
        if (!freeSpot(p, point, c, 0.56 * c.size) || distance(point, s) < stop) continue
        c.goal = point
        break
      }
      if (!c.goal && c.elapsed > 1.8) setState(c, 'rest', 1.6)
    }
    if (c.goal && advance(p, c, c.goal, 0.03, false)) c.goal = null
    return
  }
  c.goal = null
  if (!advance(p, c, s, stop, true) || !free || poorFit) return
  if (claimed) {
    release(p, claimed)
    claimed.watching = s.id
    claimed.rival = c.id
    claimed.watchAfter = p.time + 12
    setState(claimed, 'watch', 5.4)
  }
  c.watchAfter = p.time + 12
  beginApproach(p, c, s)
  touchShell(p, c, byId(p, c.shell), s)
}

function faceShell(p, c, s) {
  const shell = byId(p, c.shell)
  const turn = clamp(delta(c.yaw, bearing(c, s)), -STEP * 1.5, STEP * 1.5)
  const rear = {
    x: c.x - Math.sin(c.yaw + turn) * carryDistance(shell.size),
    z: c.z - Math.cos(c.yaw + turn) * carryDistance(shell.size),
  }
  if (p.shells.every((o) => o === shell || distance(rear, o) > 0.39 * (o.size + shell.size)))
    c.yaw += turn
}

function findMeal(p, c) {
  if (p.time < c.fedUntil || p.shells.some((s) => s.falling && s.offeredTo === c.id)) return false
  let best = null,
    near = 1.46 + c.size * 0.68 + (1 - p.day) * (c.profile === 1 ? 0.58 : 0.29)
  for (const f of p.food) {
    if (!f.bites || f.heldBy || (c.avoid === f.id && p.time < c.retryAt)) continue
    const d = distance(f, c)
    const scented = smells(p, c, f)
    if (!f.grounded && !scented) continue
    const refuge = f.grounded ? dampRefuge(p, f.x, f.z, f.y) : 0
    const score = d * (scented ? 0.62 : 1) * (1 - 0.25 * refuge)
    if (d < 0.19 * c.size || score >= near || !clearOfRocks(f.x, f.z, 0.08 * c.size)) continue
    if ((f.grounded && !withinReach(c, f, d, p)) || !clearPath(p, c, f, feedingReach(c))) continue
    best = f
    near = score
  }
  if (!best) return false
  c.goal = null
  c.detour = false
  c.meal = best.id
  c.tracking = smells(p, c, best)
  setState(c, 'forage')
  return true
}

function chooseGoal(p, c) {
  let best = -Infinity
  // A crab circling a recently uncovered shell may not yet have a clear
  // approach. Favour an open vantage point, without reserving the shell.
  const prospect = p.shells.find(
    (s) =>
      ((s.washedIn && !s.rejected?.includes(c.id)) || movedSinceVisit(p, s)) &&
      !s.claimed &&
      !s.owner &&
      !s.rolling &&
      Math.abs(s.size / c.size - 1.07) < 0.14 &&
      distance(c, s) < 4.8,
  )
  if (prospect) c.detour = true
  const exposed = c.y > waterAt(p, c.x, c.z) + 0.11
  for (let i = 0; i < 13; i++) {
    const a = c.yaw + (p.random() - 0.5) * TAU,
      d = (0.48 + p.random() * 1.65) * c.size
    const pos = { x: c.x + Math.sin(a) * d, z: c.z + Math.cos(a) * d }
    if (!freeSpot(p, pos, c, 0.55 * c.size, c.detour)) continue
    const level = waterAt(p, pos.x, pos.z)
    const depth = level - bed(pos.x, pos.z, p)
    const refuge = level > p.level && depth > 0.035 ? 0.44 : 0
    const explore = prospect ? (distance(c, prospect) - distance(pos, prospect)) * 1.6 : 0
    const score =
      explore +
      refuge -
      Math.abs(depth - 0.24) * (exposed ? 3.8 : 1.2) +
      p.random() * 0.57 -
      Math.abs(pos.x) * 0.08
    if (score > best) {
      c.goal = pos
      best = score
    }
  }
  if (c.goal) setState(c, 'walk')
  else {
    // In a crowded patch the next walk can nudge an unclaimed shell aside.
    c.detour = true
    setState(c, 'rest', 1.25)
  }
}

function advance(p, c, to, stop, seeking) {
  const d = distance(c, to)
  const direction = bearing(c, to)
  const turn = delta(c.yaw, direction)
  const yaw = c.yaw + clamp(turn, -STEP * 2.6, STEP * 2.6)
  // With a shell pinned against a neighbour, sidestep until there is room
  // to pivot. A clear path for the head alone does not guarantee this.
  const worn = byId(p, c.shell)
  const pivot = {
    x: c.x - Math.sin(yaw) * carryDistance(worn.size),
    z: c.z - Math.cos(yaw) * carryDistance(worn.size),
  }
  const sidestep = p.shells.some(
    (s) =>
      s !== worn &&
      !s.falling &&
      distance(pivot, s) < 0.35 * (worn.size + s.size) &&
      distance(pivot, s) < distance(worn, s),
  )
  if (!sidestep) c.yaw = yaw
  if (d < stop + 0.013 && Math.abs(turn) < 0.065) return true
  const flow = currentAt(p, c.x, c.z, drift)
  const against = clamp(-flow.x * Math.sin(c.yaw) - flow.z * Math.cos(c.yaw), 0, 1)
  const wary = c.fright && distance(to, c.fright) < distance(c, c.fright)
    ? (1 - smooth(0.3, 1.7, distance(c, c.fright))) * smooth(0, 12, c.fright.until - p.time)
    : 0
  const urgency = 1 + 0.21 * c.guard - (c.profile === 2 ? 0.33 : 0.16) * wary - 0.18 * smooth(0.67, 1, c.fatigue)
  const speed = (seeking ? 0.31 : 0.2) * c.size * (0.8 + p.day * 0.2) * (1 - 0.47 * smooth(0.15, 1, against)) * urgency
  const stride = Math.min(
    Math.max(0, d - stop),
    speed * STEP * (sidestep ? 0.8 : 1 - smooth(0.04, 0.38, Math.abs(turn))),
  )
  const heading = sidestep ? direction : c.yaw
  const next = { x: c.x + Math.sin(heading) * stride, z: c.z + Math.cos(heading) * stride }
  const back = {
    x: next.x - Math.sin(c.yaw) * carryDistance(worn.size),
    z: next.z - Math.cos(c.yaw) * carryDistance(worn.size),
  }
  const radius = turnRadius(p, c)
  const blocked =
    !clearOfRocks(next.x, next.z, 0.55 * c.size, c) ||
    p.crabs.some(
      (other) =>
        other !== c &&
        distance(next, other) < clearance(p, c, other) &&
        distance(next, other) < distance(c, other),
    ) ||
    p.shells.some((s) => {
      if (s.owner || s === to) return false
      const push = c.detour && !seeking && !s.claimed && !s.falling
      const room = push ? pushLimit(c, s) : radius + 0.37 * s.size
      return (
        (distance(s, next) < room && distance(s, next) < distance(s, c)) ||
        (distance(s, back) < 0.341 * (worn.size + s.size) && distance(s, back) < distance(s, worn))
      )
    })
  // Let the feet finish turning towards that tangent before stepping.
  if (blocked && ((c.detour && !seeking) || c.choice) && !sidestep && Math.abs(turn) > STEP * 2.6) {
    c.speed = 0
    return false
  }
  // A final sidestep can end a few ulps short of the goal. Treat that
  // as stopped even when the shell prevents turning to face the target.
  if (blocked || (sidestep && stride < 1e-10) || c.elapsed > 21) {
    if (seeking) {
      c.avoid = to.id
      c.retryAt = p.time + 6
    }
    release(p, c)
    setState(c, 'rest', 1.8 + p.random() * 2)
    return false
  }
  Object.assign(c, next)
  c.speed = stride / (STEP * speed)
  return false
}

function beginApproach(p, c, s, event = 'approach') {
  c.revisiting = !!movedSinceVisit(p, s)
  c.goal = null
  c.detour = false
  s.claimed = c.id
  c.target = s.id
  setState(c, 'approach')
  log(p, event, c, s)
}

// Move tangentially out of the first opening if the other shell is off
// to one side. No shell changes hands or gets pushed through a neighbour.
function stepAside(p, c, here, there) {
  if (clearPath(p, c, there, reach(c, there))) return null
  const a = bearing(here, c)
  const side = Math.sign(delta(a, bearing(here, there)))
  const x = c.x + c.size * (0.09 * Math.sin(a) + side * 0.84 * Math.cos(a))
  const z = c.z + c.size * (0.09 * Math.cos(a) - side * 0.84 * Math.sin(a))
  const corner = { x, z }
  return freeSpot(p, corner, c, 0.52 * c.size) ? corner : false
}

function compareShells(p, c, here, reason) {
  if (c.returning || here.offeredTo || c.choice?.id === here.id) return false
  const memory = c.choice
  let there
  if (!memory) {
    if (reason || here.lastVisit || c.guard > 0.3) return false
    // Judge only the silhouettes. A hidden fracture, grit or poor balance
    // can still reverse this choice on contact with the second shell.
    let best = Infinity
    for (const s of p.shells) {
      if (s === here || s.owner || s.claimed || s.offeredTo || s.lastVisit || s.outgoing || s.falling || s.rolling) continue
      if (!here.placed && !s.placed && !here.washedIn && !s.washedIn) continue
      const fit = Math.abs(s.size / c.size - 1.06)
      const gap = distance(c, s) / c.size
      if (fit > 0.135 || gap > 2.32 || distance(here, s) > 2.25 * c.size) continue
      const score = gap + 5 * fit
      if (score < best) {
        best = score
        there = s
      }
    }
  } else {
    there = byId(p, memory.id)
    if (!there || there.owner || there.claimed || there.rolling || there.outgoing ||
        distance(there, memory) > 0.61 * c.size) return false
    const depth = waterAt(p, c.x, c.z) - c.y
    if (!reason && !prefersFirst(c, memory, here, depth)) return false
  }
  if (!there || p.crabs.some((other) => other !== c && distance(other, there) < turnRadius(p, other) + 0.36 * there.size))
    return false
  const corner = stepAside(p, c, here, there)
  if (corner === false) return false
  const { id, x, z, kind, size, wear, chipped, nicked } = here
  const choice = memory ?? { id, x, z, kind, size, wear, chipped, nicked, mass: load(c, here), other: there.id }
  here.lastVisit = { x, z, time: p.time }
  release(p, c)
  beginApproach(p, c, there, memory ? 'revisit' : 'compare')
  c.choice = choice
  c.goal = corner
  c.detour = !!corner
  return true
}

function touchShell(p, c, shell, target) {
  target.rock = null
  if (target.burial > 0.012) {
    c.digDepth = target.burial
    setState(c, 'dig', 1.15 + target.burial * 4)
  } else inspectShell(p, c, shell, target)
}

function inspectShell(p, c, shell, target) {
  setState(c, 'inspect', inspection(c, shell, target))
  const extra = ballast(target, waterAt(p, target.x, target.z))
  c.heft = c.returning || extra < 0.12 ? 0 : extra
  if (c.heft) c.wait += 0.74 + 0.64 * c.heft
  c.targetYaw = target.yaw
  log(p, 'contact', c, target)
}

function steadyShell(s, elapsed) {
  const ease = 0.83 * (1 - smooth(0.08, 0.27, elapsed))
  s.pitch = mix(-0.15, s.pitch, ease)
  s.roll *= ease
}

// Rake sand back from the near side of the lip. The second stroke reaches
// across the first furrow. A startle leaves the half-cleared shell in place.
function dig(p, c, s) {
  steadyShell(s, c.elapsed)
  const t = clamp(c.elapsed / c.wait) * 2
  const pass = t >= 1 ? 1 : 0
  const phase = t - pass
  const pull = smooth(0.27, 0.76, phase)
  const side = (0.165 - 0.11 * pass + 0.062 * pull) * c.size
  const forward = distance(c, s) - 0.31 * s.size - 0.127 * pull * c.size
  const sn = Math.sin(c.yaw), cs = Math.cos(c.yaw)
  const claw = c.claw
  claw.x = c.x + cs * side + sn * forward
  claw.z = c.z + cs * forward - sn * side
  claw.y = bed(claw.x, claw.z, p) + (0.07 * (1 - smooth(0.01, 0.27, phase) + smooth(0.76, 1, phase)) - 0.006) * c.size
  claw.weight = smooth(0, 0.25, t) * (1 - smooth(1.78, 2, t))
  claw.open = 0.83 * (1 - pull)
  const depth = c.digDepth * (1 - (pass + pull) / 2)
  if (depth < s.burial && p.tick % 6 === 0) rake(p, c, claw.x, claw.y, claw.z)
  s.burial = depth
  s.y = bed(s.x, s.z, p) + shellLift(s.size) - s.size * depth
  return t >= 2
}

function transfer(p, c, current, next) {
  const t = transferProgress(c)
  // Brace between the two lips, pivot quickly while exposed, then pull
  // the last segment of abdomen inside before lifting the new shell.
  const turn = 0.11 * smooth(0.07, 0.35, t) + 0.89 * smooth(0.31, 0.755, t),
    back = 0.16 * smooth(0.18, 0.47, t) + 0.84 * smooth(0.435, 0.865, t)
  const d = carryDistance(next.size)
  const a = c.startYaw
  const side = c.arc * Math.sin(Math.PI * smooth(0.06, 0.96, t))
  c.yaw = a - Math.PI * turn
  c.x = mix(c.startX, next.x - Math.sin(a) * d, back) + Math.cos(a) * side
  c.z = mix(c.startZ, next.z - Math.cos(a) * d, back) - Math.sin(a) * side
  current.y = mix(c.oldY, bed(current.x, current.z, p) + shellLift(current.size), smooth(0, 0.32, t))
  current.pitch = mix(0.24, -0.15, smooth(0, 0.32, t))
  next.pitch = mix(-0.15, 0.24, smooth(0.72, 1, t))
  next.y = mix(
    c.nextY,
    Math.max(c.nextY, bed(c.x, c.z, p) + shellLift(next.size) + (0.046 - 0.037 * seating(c, next)) * c.size),
    smooth(0.72, 1, t),
  )
  if (c.reflex?.back && t === 0) {
    hide(p, c, c.reflex.alarm)
    return
  }
  if (t >= 1) {
    const cover = c.reflex?.cover ?? 0
    // A hurried transfer leaves the animal adjusting the fit for longer.
    c.recovery = Math.max(0, EXCHANGE - c.wait)
    current.owner = null
    current.lastVisit = { x: current.x, z: current.z, time: p.time, owner: c.id }
    c.previousShell = current.id
    next.owner = c.id
    next.pooling = 0
    next.offeredTo = null
    next.rejected = null
    next.lastVisit = null
    c.shell = next.id
    c.swaps++
    const returning = c.returning
    release(p, c)
    c.returned = returning
    if (returning) current.rejected = [c.id]
    if (!returning && (c.comparing || next.nicked || next.grit > 0.16 || load(c, next) > 1.74)) {
      // Walk across the line between the shells. The discarded shell stays
      // free to roll or be taken until the crab actually turns back for it.
      log(p, 'try', c, next)
      setState(c, 'trial', 2.6)
      if (cover) c.coverUntil = p.time + cover
      chooseTrialSide(p, c)
      return
    }
    log(p, returning ? 'return' : 'swap', c, next)
    setState(c, 'settle', 3.3 + c.recovery)
    if (cover) c.coverUntil = p.time + cover
  }
}

function chooseTrialSide(p, c) {
  c.trialX = c.x
  c.trialZ = c.z
  c.trialSide = 0
  for (const sign of [-1, 1]) {
    const side = 0.27 * c.size * sign
    const pos = { x: c.x + Math.cos(c.yaw) * side, z: c.z - Math.sin(c.yaw) * side }
    if (
      clearOfRocks(pos.x, pos.z, 0.6 * c.size) &&
      p.crabs.every((other) => other === c || distance(pos, other) > clearance(p, c, other))
    ) {
      c.trialSide = side
      break
    }
  }
}

function tryShell(p, c, shell) {
  const t = c.elapsed / c.wait
  const weight = smooth(1.2, 1.9, load(c, shell))
  const stumble = weight * Math.sin(Math.PI * smooth(0.31, 0.63, t))
  const d =
    c.trialSide *
    (0.5 * smooth(0.08, 0.38, t) -
      0.138 * stumble +
      (0.5 - weight * 0.16) * smooth(0.45 + weight * 0.14, 0.8 + weight * 0.07, t))
  c.strain = 0.61 * stumble + 0.38 * weight * Math.sin(Math.PI * clamp(t))
  const x = c.trialX + Math.cos(c.yaw) * d,
    z = c.trialZ - Math.sin(c.yaw) * d
  const back = {
    x: x - Math.sin(c.yaw) * carryDistance(shell.size),
    z: z - Math.cos(c.yaw) * carryDistance(shell.size),
  }
  const free =
    p.shells.every((s) => s === shell || s.falling || distance(back, s) > 0.36 * (s.size + shell.size)) &&
    p.crabs.every((o) => o === c || distance({ x, z }, o) > clearance(p, c, o))
  c.speed = free ? clamp((distance(c, { x, z }) / STEP / c.size) * 4) : 0
  if (free) {
    c.x = x
    c.z = z
  }
  if (t < 1) return
  const old = byId(p, c.previousShell)
  const wantsOld = old && (unwieldy(c, shell) || (c.comparing && cost(c, shell) > cost(c, old)))
  c.lostOld = !!(wantsOld && (old.owner || old.claimed))
  if (
    wantsOld &&
    !old.rolling &&
    !old.owner &&
    !old.claimed &&
    distance(c, old) < 1.6 * c.size &&
    clearPath(p, c, old, carryDistance(old.size))
  ) {
    c.returning = true
    beginApproach(p, c, old)
  } else {
    log(p, 'swap', c, shell)
    setState(c, 'settle', 3.3 + c.recovery)
  }
}

function updateCrab(p, c) {
  c.vigilance = Math.max(0, c.vigilance - STEP * 0.036)
  if (c.fright && p.time >= c.fright.until) c.fright = null
  for (const hit of p.ripples) if (hit.heard != null) sense(p, c, hit)
  if (c.alarm && c.alarm.until <= p.time) c.alarm = null
  const shell = byId(p, c.shell),
    target = byId(p, c.target)
  if (c.profile === 1) {
    const prize = target || byId(p, c.watching)
    const challenged = prize && !prize.owner && !c.returning && c.state !== 'exchange' &&
      (c.rival || p.crabs.some((o) => o.rival === c.id && o.watching === prize.id))
    const guard = challenged ? 1 - smooth(1.31, 2.82, distance(c, prize) / c.size) : 0
    c.guard += 0.16 * (guard - c.guard)
    if (c.guard < 0.001) c.guard = 0
  }
  // A zero elapsed time marks an entry in the replay recorder only once.
  if (c.coverUntil && c.coverUntil <= p.time) c.coverUntil = 0
  const sheltered = c.coverUntil > p.time
  if ((!c.alarm && !sheltered) || c.elapsed === 0) c.elapsed += STEP
  c.check -= STEP
  const wasX = c.x,
    wasZ = c.z,
    wasYaw = c.yaw
  switch (c.alarm || sheltered ? 'listen' : c.state) {
    case 'listen':
      c.speed = 0
      break
    case 'watch': {
      const s = byId(p, c.watching)
      if (c.rival) {
        waitForShell(p, c, s)
        break
      }
      const other = byId(p, s.owner || s.claimed)
      // Finish the step to a nearby vantage point rather than braking in
      // the middle of a stride or walking into the inspecting crab.
      if (c.goal && distance(c, c.goal) > 0.03 && distance(c, s) > 1.65 * c.size) {
        if (advance(p, c, c.goal, 0.03, false)) c.goal = null
        if (c.state !== 'watch') break
      } else {
        c.speed = 0
        faceShell(p, c, s)
      }
      if (!other || (s.owner && !other.target) || c.elapsed >= c.wait) {
        c.watching = null
        c.watchAfter = p.time + 10
        if (c.goal) setState(c, 'walk')
        else setState(c, 'rest', other ? 1.2 : 0.32)
      }
      break
    }
    case 'trial':
      tryShell(p, c, shell)
      break
    case 'decline':
    case 'hide':
    case 'settle':
      if (c.elapsed >= c.wait) setState(c, 'rest', 1.2)
      break
    case 'rest':
      if (p.tick % 23 === c.profile && spotRival(p, c, shell)) break
      if (c.wait > 0.7 && c.elapsed >= c.wait - 0.46 && c.notice === null) {
        c.notice = findShell(p, c, true)
      }
      if (c.elapsed > c.wait || (c.elapsed > 2 && c.y > waterAt(p, c.x, c.z) + 0.21)) {
        if (!findShell(p, c) && !findMeal(p, c)) chooseGoal(p, c)
      } else if (c.elapsed > 0.45 && p.tick % 31 === c.profile && c.claw.weight === 0) {
        findMeal(p, c)
      }
      break
    case 'walk':
      if (p.tick % 23 === c.profile && spotRival(p, c, shell)) break
      if (c.check < 0) {
        c.check = 1.5
        if (findShell(p, c) || findMeal(p, c)) break
      }
      if (advance(p, c, c.goal, 0.03, false)) {
        c.goal = null
        c.detour = false
        setState(c, 'rest', 3 + p.random() * 6)
      }
      break
    case 'forage':
    case 'feed': {
      const f = p.food.find((item) => item.id === c.meal && item.bites)
      if (f?.heldBy === c.id && sweptFromGrip(p, f)) {
        release(p, c)
        setState(c, 'hide', 1.46 + c.vigilance + 0.17 * c.profile)
        break
      }
      const swept = p.breaker && currentAt(p, c.x, c.z, drift).crest > 0.12
      if (f && !swept && (!f.heldBy || f.heldBy === c.id)) {
        if (c.state === 'forage' && (f.grounded || (c.tracking && smells(p, c, f)))) {
          if (advance(p, c, f, feedingReach(c), true)) {
            if (f.grounded) setState(c, 'feed')
            else c.speed = 0
          }
          break
        }
        if (c.state === 'feed' && gather(p, c, f)) break
      }
      dropMeal(p, c)
      setState(c, 'rest', 1.75)
      break
    }
    case 'approach':
      if (c.choice && c.goal) {
        if (advance(p, c, c.goal, 0.035, false)) {
          c.goal = null
          c.detour = false
        }
        break
      }
      if (advance(p, c, target, reach(c, target), true)) touchShell(p, c, shell, target)
      break
    case 'dig':
      if (dig(p, c, target)) inspectShell(p, c, shell, target)
      break
    case 'inspect': {
      const progress = clamp(c.elapsed / c.wait)
      const secondLook = target.nicked || target.chipped || c.wait > 3.85
      const hesitate = secondLook ? Math.sin(Math.PI * smooth(0.52, 0.95, progress)) : 0
      const compare = c.profile === 0 && !c.returning && !target.chipped && !target.nicked
        ? Math.sin(Math.PI * smooth(0.38, 0.67, progress)) : 0
      const effort = liftEffort(c, target)
      const tip = c.heft ? tipAt(progress) : 0
      const again = c.heft ? Math.sin(Math.PI * smooth(0.62, 0.96, progress)) : 0
      target.yaw =
        angle(c.targetYaw, c.yaw - Math.PI, smooth(0.12, secondLook ? 0.55 : 0.78, progress)) +
        hesitate * 0.14 - compare * 0.19
      // Lever the lip off the sand before turning over the shell.
      const lift = Math.sin(Math.PI * smooth(0.15, 0.94, progress)) *
        (1 - 0.46 * hesitate) * (1 - 0.87 * effort - 0.62 * compare)
      target.burial = Math.max(0, target.burial - STEP * 0.32)
      target.y =
        bed(target.x, target.z, p) +
        shellLift(target.size) - target.burial * target.size +
        (0.067 * c.size * lift) / Math.max(1, load(c, target))
      steadyShell(target, c.elapsed)
      target.pitch += 0.14 * Math.sin(smooth(0.19, 0.98, progress) * TAU) + 0.11 * hesitate
      if (progress > 0.28) target.roll = 0.13 * compare - 0.17 * effort
      if (c.heft) {
        target.y += (0.29 * raiseAt(progress) + 0.095 * again) * Math.min(target.size, c.size)
        target.pitch = mix(target.pitch, 0.29, tip) - 0.085 * again
        target.roll += tip * (0.22 + 0.092 * Math.sin(c.elapsed * 24))
        const spill = tip && pour(p, target, STEP)
        if (spill && !c.pouring) {
          c.pouring = spill
          log(p, 'pour', c, target)
        }
      }
      if (progress >= 1) {
        const reason = c.returning ? null : assess(c, shell, target)
        if (compareShells(p, c, target, reason)) break
        // A familiar, intact shell is worth trying again under water.
        // Its extra load is easier to judge after a few steps. A cracked
        // lip or a poor opening still rules it out before either transfer.
        c.comparing =
          reason === 'keep' &&
          c.revisiting &&
          c.previousShell === target.id &&
          !target.rejected?.includes(c.id) &&
          !target.chipped &&
          waterAt(p, target.x, target.z) > target.y + 0.24 * target.size &&
          load(c, target) > 1.1 * load(c, shell)
        if (reason && !c.comparing) {
          c.reason = reason
          c.declined = target.id
          target.lastVisit = { x: target.x, z: target.z, time: p.time }
          target.rejected ??= []
          if (!target.rejected.includes(c.id)) target.rejected.push(c.id)
          if (target.offeredTo === c.id) target.offeredTo = null
          log(p, 'decline', c, target)
          release(p, c)
          setState(c, 'decline', 2.4)
          break
        }
        c.lostOld = false
        c.preference = null
        if (!c.returning && advantage(c, shell, target) > 0.057) {
          if (shell.wear - target.wear > 0.45) c.preference = 'wear'
          else if (c.haul > c.surge && load(c, target) < load(c, shell)) c.preference = 'sand'
          else if (c.surge > 0.42) c.preference = 'surf'
        }
        c.startYaw = c.yaw
        c.arc = -0.265 * c.size
        const x = mix(c.x, target.x, 0.25),
          z = mix(c.z, target.z, 0.25)
        if (!clearOfRocks(x + Math.cos(c.yaw) * c.arc, z - Math.sin(c.yaw) * c.arc, 0.56 * c.size)) c.arc = 0
        c.startX = c.x
        c.startZ = c.z
        c.oldY = shell.y
        c.nextY = target.y
        setState(c, 'exchange', transferTime(c, target))
        log(p, 'turn', c, target)
      }
      break
    }
    case 'exchange':
      transfer(p, c, shell, target)
      break
  }
  const flow = p.breaker || p.strokes.length ? currentAt(p, c.x, c.z, drift) : null
  if (c.state !== 'trial') c.strain = Math.max(0, c.strain - 5 * STEP)
  const brace = flow && !c.target ? flow.crest * 0.32 : 0
  const wash = flow && (!c.target || c.state === 'exchange') && !c.meal && c.state !== 'hide'
    ? smooth(0.14, 0.84, Math.hypot(flow.x, flow.z)) * flow.crest : 0
  const flinch = c.reflex ? c.reflex.force * (1 - smooth(0.1, 0.44, c.elapsed - c.reflex.at)) : 0
  const push = Math.max(wash, flinch)
  const side = wash ? clamp(flow.x * Math.cos(c.yaw) - flow.z * Math.sin(c.yaw), -1, 1) : 0
  c.brace += (push - c.brace) * (push > c.brace ? 0.23 : 0.089)
  c.lean += (push * side - c.lean) * 0.15
  if (c.brace < 0.0001) c.brace = c.lean = 0
  const settle = c.state === 'settle' ? 0.34 * Math.sin(Math.PI * smooth(0, 1.72, c.elapsed)) : 0
  const covered = c.coverUntil ? smooth(0, 0.64, c.coverUntil - p.time) : 0
  const hidden = c.state === 'hide' ? 1 - smooth(c.wait - 0.85, c.wait - 0.09, c.elapsed) : Math.max(brace, settle, covered)
  c.tuck += (hidden - c.tuck) * 0.25
  if (c.tuck < 0.0001) c.tuck = 0
  c.y = bed(c.x, c.z, p)
  const travelled = Math.hypot(c.x - wasX, c.z - wasZ) / c.size + 0.31 * Math.abs(delta(wasYaw, c.yaw))
  c.gait += travelled * 15.4
  feet(p, c, travelled, byId(p, c.shell), target, delta(wasYaw, c.yaw))
  if (c.state !== 'feed' && c.state !== 'dig' && !c.alarm) sift(p, c)
  groom(p, c)
  if (c.state !== 'exchange') {
    const worn = byId(p, c.shell)
    weather(c, worn, waterAt(p, c.x, c.z) - c.y, flow ? Math.hypot(flow.x, flow.z) : 0, travelled, STEP)
    const x = worn.x,
      z = worn.z
    carry(p, c, worn)
    if (c.speed && load(c, worn) > 1.45) scrape(p, worn, worn.x - x, worn.z - z)
  }
}

export function groomingStart(c) {
  return c.state === 'rest' && c.wait > 7.1 ? 4.62 + 0.35 * (c.wait - 7.1) : Infinity
}

// Leave the first part of a rest free for sifting (twice at night), and
// the last glance for noticing a shell. Reuse the individual rest duration
// instead of advancing the random stream for a cosmetic decision.
function groom(p, c) {
  const quiet = !c.alarm && c.state === 'rest' && c.tuck < 0.05 && !c.claw.weight && !c.notice
  if (c.groom) {
    if (!quiet) c.groom.until = Math.min(c.groom.until, p.time + 0.2)
    if (quiet && c.groom.part === 'rim') {
      const age = p.time - c.groom.start
      if (age >= 0.5 && age <= 1.5) {
        const s = byId(p, c.shell)
        s.brushed = Math.max(s.brushed, 0.5 - 0.5 * Math.cos(TAU * (age - 0.5)))
      }
    }
    if (p.time >= c.groom.until) c.groom = null
  } else if (quiet) {
    const start = groomingStart(c)
    if (c.elapsed < start || c.elapsed - STEP >= start) return
    const part = ['eye', 'antenna', 'rim'][(Math.floor(c.wait * 5) + c.profile) % 3]
    c.groom = { part, start: p.time, until: p.time + 2 }
  }
}

// The tip, the scrape in the sand and the puff all follow the same short
// inward stroke. An interrupted reach folds back into the normal gait.
function sift(p, c) {
  const claw = c.claw
  // In a long night rest, probe a second patch rather than holding still.
  const again = c.wait > 4.8 && p.day < 0.36 && c.elapsed > 2.86
  const t = c.elapsed - (again ? 2.86 : 0.31)
  if (c.state !== 'rest' || c.wait < 2.65 || !c.gait || t < 0 || t > 1.61 || c.tuck > 0.05) {
    claw.weight = Math.max(0, claw.weight - STEP * 7)
    return
  }
  const sn = Math.sin(c.yaw),
    cs = Math.cos(c.yaw)
  const pull = smooth(0.49, 1.03, t)
  const side = ((again ? 0.265 : 0.181) - 0.087 * pull) * c.size,
    forward = (0.56 - 0.121 * pull) * c.size
  const x = c.x + cs * side + sn * forward,
    z = c.z + cs * forward - sn * side
  const y = bed(x, z, p)
  if (
    !clearOfRocks(x, z, 0.045 * c.size) ||
    Math.abs(y - c.y) > 0.236 * c.size ||
    p.shells.some((s) => !s.owner && distance(s, { x, z }) < 0.41 * s.size + 0.04 * c.size)
  ) {
    claw.weight = Math.max(0, claw.weight - STEP * 7)
    return
  }
  claw.x = x
  claw.y = y - 0.004 * c.size
  claw.z = z
  claw.weight = Math.min(claw.weight + STEP * 6, smooth(0, 0.48, t) * (1 - smooth(1.05, 1.61, t)))
  claw.open = (1 - pull) * 0.78
  if (claw.weight < 0.999 || t < 0.51 || t > 1.04 || p.tick % 8 !== 0) return
  rake(p, c, x, y, z)
}

function rake(p, c, x, y, z) {
  if (p.tracks.length >= MAX_TRACKS) p.tracks.shift()
  p.tracks.push({ x, y, z, yaw: c.yaw + 0.61, size: c.size * 0.72, time: p.time, life: 1, sift: true })
  scour(p, x, z, 0.43 * c.size, c.yaw)
}

// Keep a swinging leg on the near side of either lip while the body
// rotates between the two shells. Planted feet keep their world position.
function skirt(f, shell, crab) {
  if (!shell) return
  const dx = f.x - shell.x,
    dz = f.z - shell.z
  const d = Math.hypot(dx, dz),
    radius = 0.385 * shell.size + 0.041 * crab.size
  if (d >= radius) return
  const near = 1 - d / radius
  const x = dx + (crab.x - shell.x) * near * near
  const z = dz + (crab.z - shell.z) * near * near
  const scale = radius / Math.max(0.001, Math.hypot(x, z))
  f.x = shell.x + x * scale
  f.z = shell.z + z * scale
}

const landing = {}
function feet(pool, c, travelled, shell, target, spin = 0) {
  // Aim a short stride ahead of the pivot. Choose the most stretched
  // diagonal as a pair, leaving both feet of the other diagonal planted.
  const turning = c.state === 'exchange'
  const heading = c.yaw + (turning ? 5 * spin : 0)
  const sn = Math.sin(heading),
    cs = Math.cos(heading)
  const effort = liftEffort(c, target)
  const weight = seating(c, turning ? target : shell)
  let lift = -1, farthest = 0
  const busy = c.feet.some((f) => f.phase)
  const rhythm = Math.sin(c.gait)
  for (let i = 0; i < 4; i++) {
    const side = i % 2 ? 1 : -1,
      front = i < 2
    const across = side * (front ? 0.535 : 0.502) * c.size,
      along = (front ? 0.245 : -0.114) * c.size
    const x = c.x + across * cs + along * sn,
      z = c.z - across * sn + along * cs
    if (!c.feet[i]) {
      c.feet.push({ x, z, y: surface(x, z, pool), phase: 0, sink: 0 })
      continue
    }
    const f = c.feet[i]
    if (busy) continue
    const pair = i === 0 || i === 3 ? 0 : 1
    const advance = turning ? 0 : 0.084 * c.size
    landing.x = x + sn * advance
    landing.z = z + cs * advance
    if (turning) {
      skirt(landing, shell, c)
      skirt(landing, target, c)
    }
    const gap = turning ? distance(f, landing) : Math.hypot(x - f.x, z - f.z)
    const threshold = turning ? 0.136 : travelled && (pair ? -rhythm : rhythm) > 0.1 ? 0.081 : 0.23
    if (gap > threshold * c.size && gap > farthest) {
      lift = pair
      farthest = gap
    }
    f.tx = landing.x
    f.tz = landing.z
  }
  if (!shell) return
  for (let i = 0; i < 4; i++) {
    const f = c.feet[i], side = i % 2 ? 1 : -1, front = i < 2
    if (lift === (i === 0 || i === 3 ? 0 : 1) && Math.hypot(f.tx - f.x, f.tz - f.z) > 0.058 * c.size) {
      const stride = Math.min(1, ((turning ? 0.48 : 0.315) * c.size) / Math.hypot(f.tx - f.x, f.tz - f.z))
      Object.assign(f, {
        phase: 0.001,
        x0: f.x,
        z0: f.z,
        tx: mix(f.x, f.tx, stride),
        tz: mix(f.z, f.tz, stride),
      })
    }
    if (!f.phase) {
      if (pool.sandTick === pool.tick) f.y = surface(f.x, f.z, pool)
      const soft = f.y <= bed(f.x, f.z, pool) + 0.002
      const pressure = soft
        ? (clamp(load(c, shell), 0.74, 1.85) + (c.trialSide * side > 0 ? c.strain : 0) +
          c.brace + 0.52 * side * c.lean + (front ? effort : 1.18 * weight)) * c.size * 0.012
        : 0
      f.sink += 0.29 * (pressure - f.sink)
      continue
    }
    f.sink *= 0.48
    f.phase = Math.min(1, f.phase + STEP * (turning ? 12 : 5.5 + 4 * c.speed))
    const t = smooth(0, 1, f.phase)
    const lastX = f.x, lastZ = f.z
    f.x = mix(f.x0, f.tx, t)
    f.z = mix(f.z0, f.tz, t)
    if (turning) {
      skirt(f, shell, c)
      skirt(f, target, c)
      // A chord across the whorl can project onto a much longer arc.
      // Take a shorter step around it and replant before reaching again.
      const span = Math.hypot(f.x - lastX, f.z - lastZ)
      if (span > 0.137 * c.size) {
        f.x = mix(lastX, f.x, 0.137 * c.size / span)
        f.z = mix(lastZ, f.z, 0.137 * c.size / span)
        skirt(f, shell, c)
        skirt(f, target, c)
      }
    }
    f.y = surface(f.x, f.z, pool) + Math.sin(f.phase * Math.PI) * 0.07 * c.size
    if (f.phase === 1) {
      f.phase = 0
      if (c.tuck || f.y > bed(f.x, f.z, pool) + 0.002) continue
      scour(pool, f.x, f.z, (turning ? 0.35 : 0.17) * c.size)
      const marks = pool.tracks
      if (marks.length === MAX_TRACKS) marks.shift()
      const yaw = Math.atan2(f.x - f.x0, f.z - f.z0) + side * 0.54
      marks.push({ x: f.x, y: f.y, z: f.z, yaw, size: c.size, time: pool.time, life: 1 })
    }
  }
}

export function step(p) {
  p.time = ++p.tick * STEP
  environment(p)
  for (const hit of p.ripples) if (hit.touched) alarmFront(p, hit)
  creep(p, STEP)
  driftFood(p, STEP)
  for (const a of p.anemones) pulse(p, a, STEP)
  for (const c of p.crabs) updateCrab(p, c)
  looseShells(p)
  graze(p, STEP)
  scavenge(p, STEP)
  // Allow a short swimming distance to reach the gully during a rapid ebb.
  const d = p.change
  const shallows = d
    ? Math.min(p.level, tideHeight(d.start + d.span * smooth(0, d.duration, d.age + 2.3)))
    : p.level
  for (let i = 0; i < p.fish.length; i++) swim(p, p.fish[i], i, shallows, STEP)
  return p
}

export function advanceSteps(pool, count) {
  for (let i = 0; i < count; i++) step(pool)
  return pool
}
