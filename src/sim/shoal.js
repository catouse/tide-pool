import { angle, bearing, clamp, delta, distance, smooth } from './math.js'
import { bed, clearOfRocks, highestLip, hollowAt, waterPath } from './habitat.js'
import { currentAt } from './current.js'
import { peck, peckReach } from './food.js'
const drift = {}

// The fish steer from one another's headings. Tiny differences in native
// trig functions can amplify until a different fish eats the first flake,
// changing a crab's route and the shell relay. Keep sub-micron precision
// at each tick boundary, without rounding the contact calculations.
const stable = (n) => Math.round(n * 1e7) / 1e7

// Only the first few tail beats after a sharp turn stir enough plankton.
// Keep their actual positions in the replay, including turns caused by a tap.
export const WAKE_SAMPLES = 9
function wake(p, f, x, z, dt) {
  const pivot = delta(f.course ?? f.yaw, f.yaw)
  // Bank into the turn and right the body gradually after the tail flick.
  f.bank = stable(f.bank + 0.14 * (clamp(pivot * 5, -0.47, 0.47) - f.bank))
  f.course = f.yaw
  if (p.day >= 0.32) {
    f.wake = null
    return
  }
  if (f.wake && p.time - f.wake.start > 1.35) f.wake = null
  if (!f.wake) {
    const turn = Math.abs(pivot)
    // The tail sweeps a wide arc while the head is still pivoting.
    const sweep = f.flight ? 0.22 * f.size * turn : 0
    if (turn <= 0.2 || Math.hypot(f.x - x, f.z - z, sweep) <= 0.43 * dt) return
    f.wake = { start: p.time, tick: p.tick, strength: 0.74 + 0.25 * smooth(0.2, 0.54, turn), trail: [] }
  }
  const w = f.wake
  if (w.trail.length >= WAKE_SAMPLES || (p.tick - w.tick) % 3) return
  const across = 0.064 * Math.sin(f.beat - 0.22 * 11.8)
  const sn = Math.sin(f.yaw),
    cs = Math.cos(f.yaw)
  const tx = f.x + f.size * (across * cs - 0.22 * sn)
  const tz = f.z - f.size * (across * sn + 0.22 * cs)
  const v = currentAt(p, tx, tz, drift)
  w.trail.push({ x: tx, y: f.y, z: tz, u: v.x, v: v.z, born: p.time })
}

// A fast shell can outrun a minnow. Scatter across its path before it
// arrives. In deep water fish can instead swim above a resting shell.
function avoid(p, f, shallows) {
  let nearest,
    urgency = 0
  for (const s of p.shells) {
    const x = f.x - s.x,
      z = f.z - s.z
    if (
      Math.abs(x) > 2 ||
      Math.abs(z) > 2 ||
      s.y < f.y - 0.58 * s.size ||
      (!s.falling && s.y > f.y + 0.5 * s.size)
    )
      continue
    const room = 0.46 * s.size + 0.19 * f.size
    const d = Math.sqrt(x * x + z * z)
    const danger = (1 - smooth(room, room + (s.rolling ? 1.35 : 0.56), d)) * (s.rolling ? 1.2 : 1)
    if (danger <= urgency || (!s.rolling && !s.falling && shallows > s.y + 0.48 * s.size + 0.17 * f.size)) continue
    urgency = danger
    nearest = s
  }
  if (!nearest) return
  const x = f.x - nearest.x,
    z = f.z - nearest.z
  let heading = Math.atan2(x, z)
  if (nearest.rolling) {
    const across = x * nearest.vz - z * nearest.vx
    if (z * nearest.vz + x * nearest.vx > 0) {
      heading = Math.atan2(nearest.vx, nearest.vz) + Math.sign(across) * 1.24
    }
    f.fear = Math.max(f.fear, Math.min(1, urgency))
  }
  f.yaw = angle(f.yaw, heading, urgency * (nearest.rolling ? 0.39 : 0.19))
}

function clearance(p, f, x, z) {
  let room = 1
  for (const s of p.shells) {
    const dx = x - s.x,
      dz = z - s.z
    if (Math.abs(dx) > 1.2 || Math.abs(dz) > 1.2 || s.y > f.y + 0.56 * s.size) continue
    if (!s.falling && p.level > s.y + 0.45 * s.size + 0.17 * f.size && f.y > s.y + 0.28 * s.size) continue
    room = Math.min(room, Math.sqrt(dx * dx + dz * dz) - 0.44 * s.size - 0.16 * f.size)
  }
  return room
}

// Match the lateral tail stroke and the nose of the shoal mesh. A sloping
// bank can ground either end while the middle is still in deep water.
function endHeight(x, z, sx, sz, beat) {
  const tail = bed(x - 0.22 * sx + beat * sz, z - 0.22 * sz - beat * sx)
  const head = bed(x + 0.16 * sx, z + 0.16 * sz)
  return Math.max(tail, head)
}

function clearShells(p, f, sx, sz, beat) {
  const room = clearance(p, f, f.x, f.z)
  if (room < 0) {
    // Search both sides of a tight gap. A push away from one shell can
    // otherwise wedge a fish against another, especially in a fast ebb.
    const d = Math.min(0.038, -room + 0.003)
    const floor = bed(f.x, f.z)
    // While a body still fits over the lip, clear the shell first. Seeking
    // the local low point too early pins fish inside a draining hollow.
    const depth = (p.level - floor) / f.size
    const bowl = hollowAt(f.x, f.z)
    const leaving = bowl && sx * (f.x - bowl.x) + sz * (f.z - bowl.z) > 0
    const urgent = 1 - (leaving ? smooth(0.18, 0.285, depth) : smooth(0.24, 0.41, depth))
    // The deeper side is attractive on an ebb, but a shell over that
    // slope must steer the fish along its rim before it descends.
    const slope = urgent * (1.3 + 3.7 * smooth(-0.09, -0.03, room / f.size))
    const ceiling = p.level - 0.134 * f.size
    const shallow = p.level - floor < 0.36 * f.size
    const rise = (x, z) => (shallow ? Math.max(0, endHeight(x, z, sx, sz, beat) - ceiling) : 0)
    let best = room - 6 * rise(f.x, f.z),
      x = f.x,
      z = f.z
    for (let i = 0; i < 10; i++) {
      const a = f.yaw + (i * Math.PI) / 5
      const nx = f.x + Math.sin(a) * d,
        nz = f.z + Math.cos(a) * d
      const h = bed(nx, nz)
      if ((p.level < h + 0.215 * f.size && h > floor) || !clearOfRocks(nx, nz, 0.295 * f.size)) continue
      const score = clearance(p, f, nx, nz) + slope * (floor - h) - 6 * rise(nx, nz)
      if (score > best) {
        best = score
        x = nx
        z = nz
      }
    }
    f.x = x
    f.z = z
  }
  let above = -Infinity
  for (const s of p.shells) {
    const top = s.y + 0.45 * s.size + 0.084 * f.size
    if (
      s.falling ||
      (top + 0.086 * f.size >= p.level && f.y < s.y + 0.28 * s.size) ||
      Math.abs(f.x - s.x) > 1.25 ||
      Math.abs(f.z - s.z) > 1.25
    )
      continue
    const r = 0.44 * s.size + 0.16 * f.size
    const lift = top - 1.12 * s.size * smooth(r, r + 0.37, distance(f, s))
    above = Math.max(above, Math.min(lift, f.y + 0.026))
  }
  return above
}

// Pick a clear side of the returning flow before the shelf is cut off.
// A minnow can overtake a rolling shell, but cannot wait behind it.
function exitBearing(p, f, shallows, home) {
  let best = -Infinity,
    heading = home
  const margin = 0.24 * f.size
  const draining = shallows < p.level && shallows < highestLip + margin
  const here = draining && hollowAt(f.x, f.z)
  // A wet lip can already be too shallow for the body. Use the forecast
  // to avoid entering, but the water still over the bank to get out.
  const level = here && here.lip + margin > shallows ? p.level : shallows
  for (const side of [0, -0.52, 0.52, -1.04, 1.04, -1.55, 1.55]) {
    const a = home + side
    const x = f.x + Math.sin(a) * 0.51,
      z = f.z + Math.cos(a) * 0.51
    if (!clearOfRocks(x, z, 0.295 * f.size)) continue
    const hollow = draining && hollowAt(x, z)
    if (hollow && hollow !== here && hollow.lip + margin > shallows) continue
    const h = bed(x, z)
    const clear = Math.min(0.11, clearance(p, f, x, z))
    const score = 0.21 * Math.cos(side) + clear - 1.56 * Math.max(-0.1, h - level + margin)
    if (score > best) {
      best = score
      heading = a
    }
  }
  return heading
}

function spot(p, f, shallows) {
  if (f.fear > 0.08 || p.time < f.fedUntil || p.level - shallows > 0.13) return null
  let food = null,
    best = (1.09 + 0.65 * p.day) * f.size
  for (const m of p.food) {
    if (!m.bites || m.heldBy || m.grounded || m.y > p.level) continue
    const d = distance(f, m) + 0.33 * Math.abs(m.y - f.y)
    if (d >= best || m.y < bed(m.x, m.z) + 0.092 * f.size) continue
    if (!clearOfRocks((m.x + f.x) / 2, (m.z + f.z) / 2, 0.15 * f.size)) continue
    best = d
    food = m
  }
  return food
}

export function flee(p, f, source, force, relay = false) {
  if (force < f.fear || (relay && f.flight)) return
  f.flight = { time: p.time, heading: bearing(source, f), relay }
  f.fear = force
}

export function swim(p, f, i, shallows, dt) {
  const fromX = f.x,
    fromZ = f.z
  if (p.breaker || p.strokes.length) {
    const v = currentAt(p, f.x, f.z, drift)
    f.fear = Math.max(f.fear, 0.68 * smooth(0.37, 1.1, Math.hypot(v.x, v.z)))
    if (!f.flight && f.fear > 0.23) {
      for (const s of p.strokes) {
        if (p.time - s.time > 0.18 || distance(s, f) > 0.64 || !waterPath(p, s, f)) continue
        // Split along the two flanks of the moving finger.
        const side = Math.sign((f.x - s.x) * s.v - (f.z - s.z) * s.u) || (i % 2 ? 1 : -1)
        flee(p, f, { x: f.x - side * s.v, z: f.z + side * s.u }, Math.max(f.fear, 0.76))
        break
      }
    }
  }
  if (f.flight && p.time - f.flight.time > 0.77) f.flight = null
  const t = p.time * 0.33,
    a = t + i * 0.36
  const ebb = 1 - smooth(0.19, 0.75, shallows)
  // In darkness keep a tighter school in the deeper inlet. Startled fish
  // and fish with a flake in sight still respond to the immediate stimulus.
  const light = 0.52 + 0.48 * p.day
  const flood = smooth(0.84, 1.47, shallows) * light
  const food = spot(p, f, shallows)
  f.chasing = food?.id ?? null
  const x =
    -1.1 - 0.25 * ebb + light * ((1.3 - 0.37 * ebb) * Math.sin(t) + 0.49 * Math.cos(a * 2.7)) + 0.43 * flood
  const z = -1.96 - 0.34 * ebb + light * ((0.84 - 0.31 * ebb) * Math.cos(t) + 0.28 * Math.sin(a * 3.76)) + flood
  let dx = (food?.x ?? x) - f.x,
    dz = (food?.z ?? z) - f.z
  const chase = food ? smooth(0.15, 0.58, Math.hypot(dx, dz)) : 0
  for (const other of p.fish) {
    if (other === f) continue
    const d = distance(f, other)
    // A neighbour's burst is a weaker, one-hop cue. Never echo it back
    // through the school or carry it over a dry sandbar.
    if (!f.flight && d < 0.56 && other.flight && !other.flight.relay) {
      const lag = p.time - other.flight.time
      if (lag > 0.07 + 0.16 * d && lag < 0.21 && waterPath(p, other, f))
        flee(p, f, other, 0.51, true)
    }
    const room = food ? 0.23 : 0.26 + 0.06 * p.day
    if (d < room) {
      dx += (f.x - other.x) * (room - d) * 36
      dz += (f.z - other.z) * (room - d) * 36
    } else if (!food && d < 1.86 && !other.chasing) {
      // Turn back into the school gradually after scattering. Neighbours
      // make a stronger reference than the group centre as they come close.
      const align = 0.028 * (1 - other.fear)
      dx += (other.x - f.x) * 0.046 + Math.sin(other.yaw) * align
      dz += (other.z - f.z) * 0.046 + Math.cos(other.yaw) * align
    }
  }
  const floorAhead = bed(f.x, f.z)
  const escape = 1 - smooth(0.27, 0.51, shallows - floorAhead)
  const retreat = escape * smooth(0.01, 0.28, p.level - shallows) * (1 - smooth(0.14, 0.36, shallows - floorAhead))
  const cruise = food ? 0.13 + 0.82 * chase : 0.36 + 0.19 * p.day
  let burst = f.fear * 1.1
  if (f.flight) {
    const age = p.time - f.flight.time
    const turn = delta(f.yaw, f.flight.heading)
    const limit = dt * (f.flight.relay ? 8 : 14.6)
    f.yaw += clamp(turn, -limit, limit) * (1 - smooth(0.24, 0.52, age))
    burst = f.fear * 1.55 * smooth(0, 0.14, age)
  }
  const speed = (cruise + burst + escape * 0.55 + 1.43 * retreat) * (0.84 + 0.16 * Math.sin(2.3 * a))
  f.fear = Math.max(0, f.fear - dt * 0.85)
  f.beat += dt * speed * 18
  f.yaw = angle(f.yaw, Math.atan2(dx, dz), dt * (food ? 6.2 : 2.8) * (1 - f.fear))
  if (escape) {
    const home = Math.atan2(-1.3 - f.x, -2.54 - f.z)
    // A crab walking uphill can cut the school off even on a slow ebb.
    const heading = retreat > 0.04 || escape > 0.2 ? exitBearing(p, f, shallows, home) : home
    f.yaw = angle(f.yaw, heading, dt * (6.4 * escape + 8 * retreat))
  }
  if (escape < 0.72 || (p.breaker && p.shells.some((s) => s.rolling))) avoid(p, f, shallows)
  const nx = f.x + Math.sin(f.yaw) * dt * speed,
    nz = f.z + Math.cos(f.yaw) * dt * speed
  const bottom = bed(nx, nz)
  // During a fast drawdown the destination depth is a forecast. A minnow
  // already retreating can still cross a low ridge before the water leaves.
  const room = escape ? p.level : shallows
  if (clearOfRocks(nx, nz, 0.295 * f.size) && (bottom + 0.285 * f.size < room || bottom < floorAhead)) {
    f.x = nx
    f.z = nz
  } else {
    const home = Math.atan2(-1.3 - f.x, -2.54 - f.z)
    let heading = home
    if (escape) {
      // A straight bearing to the gully can run into a shallow sand ridge.
      // Steer round it by looking a body length ahead on both flanks.
      let deepest = Infinity
      for (const side of [0, -0.66, 0.66, -1.28, 1.28]) {
        const a = home + side
        const x = f.x + 0.33 * Math.sin(a),
          z = f.z + 0.33 * Math.cos(a)
        const depth = bed(x, z)
        if (depth < deepest && clearOfRocks(x, z, 0.295 * f.size)) {
          deepest = depth
          heading = a
        }
      }
    }
    // Slide parallel to a blocking rock face. Turning in place can keep
    // sending the nose into the same convex ledge until it is high and dry.
    let slid = false
    for (const side of [0, -0.52, 0.52, -1.05, 1.05, -1.57, 1.57]) {
      const a = heading + side
      const x = f.x + Math.sin(a) * dt * speed,
        z = f.z + Math.cos(a) * dt * speed
      if (!clearOfRocks(x, z, 0.295 * f.size)) continue
      const y = bed(x, z)
      if (y + 0.24 * f.size > p.level && y > floorAhead) continue
      f.x = x
      f.z = z
      f.yaw = angle(f.yaw, a, 0.34)
      slid = true
      break
    }
    if (!slid) f.yaw = angle(f.yaw, heading, 0.24)
  }
  const sx = Math.sin(f.yaw) * f.size,
    sz = Math.cos(f.yaw) * f.size
  const beat = 0.064 * Math.sin(f.beat - 0.22 * 11.8)
  const above = clearShells(p, f, sx, sz, beat)
  const floor = f.x === nx && f.z === nz ? bottom : bed(f.x, f.z)
  const ends = endHeight(f.x, f.z, sx, sz, beat)
  const depth = (p.level - floor) * (0.4 + 0.16 * Math.sin(i + t))
  const target = food ? food.y : floor + depth
  f.y = Math.max(
    Math.min(p.level - 0.068 * f.size, Math.max(above, f.y + clamp(target - f.y, -dt * 0.72, dt * 0.83))),
    Math.max(ends, floor) + 0.065 * f.size,
  )
  if (food) {
    const gap = Math.hypot(f.x + 0.17 * sx - food.x, f.y - food.y, f.z + 0.17 * sz - food.z)
    if (gap < peckReach(food.bites)) {
      peck(p, food, f)
      f.fedUntil = p.time + 6.4 * f.size
      f.chasing = null
      f.beat += 0.65
    }
  }
  f.x = stable(f.x)
  f.y = stable(f.y)
  f.z = stable(f.z)
  f.yaw = stable(f.yaw)
  f.beat = stable(f.beat)
  f.fear = stable(f.fear)
  wake(p, f, fromX, fromZ, dt)
}
