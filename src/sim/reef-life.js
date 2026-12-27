import { bed, surface, rocks, rockRadius, waterAt, waterPath, RIPPLE_SPEED } from './habitat.js'
import { clamp, distance, mix, randomStream, smooth, TAU } from './math.js'
import { sites } from './grazing.js'

const pick = (values, random) => values[Math.floor(random() * values.length)]

// The shell bed has its own stream at the original survey's seed. Adding
// a plate to a sea star must not relocate a mussel, a snail or the kelp.
export const barnacles = [], mussels = []

function survey(random) {
  const colors = [0xb4a68e, 0xd5c9ae, 0xb9b09b, 0xc2b495, 0xa59b87, 0xc8c3a9]
  for (const rock of rocks.slice(0, 32)) {
    if (rock.h < 0.7) continue
    for (let k = 0; k < 4; k++) {
      const a = TAU * random(),
        frac = 0.45 + 0.49 * random()
      const count = 4 + Math.floor(random() * 22)
      const radius = rockRadius(rock, a) * frac
      const x = rock.x + rock.w * radius * Math.cos(a),
        z = rock.z + rock.d * radius * Math.sin(a)
      const hasMussels = k === 2 && rock.h > 1
      for (let j = 0; j < count; j++) {
        const spread = 0.41 * Math.sqrt(random())
        const px = x + spread * Math.cos(j * 2.4),
          pz = z + spread * Math.sin(j * 2.4)
        const y = surface(px, pz)
        if (y < bed(px, pz) + 0.13 || y > 2.23) continue
        const w = (0.027 + 0.058 * random()) * (hasMussels ? 1.3 : 0.68)
        const tint = pick(colors, random)
        // Sample before thinning so mussels, urchins and kelp stay in place.
        const h = hasMussels ? 0 : w * (0.55 + random() * 0.38)
        const grazed = sites.some((site) => Math.hypot(site.x - px, site.z - pz) < 0.43 + w)
        if (!hasMussels) {
          if (grazed || k !== 0 || j >= 2 || y > 1.75) continue
          barnacles.push({ x: px, y, z: pz, w, h, tint })
          continue
        }
        const hue = pick([0x14212d, 0x212133, 0x332a29, 0x262739, 0x24283c], random)
        const yaw = random() * 1.2 - 0.6
        if (grazed) continue
        const index = mussels.length
        mussels.push({
          id: 'mussel-' + index, species: 'mussel', index, x: px, y, z: pz, w, hue,
          twist: yaw, yaw: Math.atan2(-px, -pz), size: Math.max(0.25, w * 5.1),
        })
      }
    }
  }
}

survey(randomStream(83605345))

export const urchins = [
  [-3.5, -1.28, 0.34],
  [-3.41, -0.97, 0.24],
  [-1.93, -2.95, 0.22],
  [1.71, -1.86, 0.31],
  [2.24, -1.36, 0.21],
  [-2.98, 1.83, 0.35],
  [-3.63, 0.53, 0.29],
  [3.18, -0.86, 0.25],
  [3.74, 2.04, 0.22],
].map(([x, z, r]) => [x, surface(x, z) + r * 0.16, z, r])

export const crowns = urchins.map(([x, y, z, r], i) => ({
  id: 'urchin-' + i, species: 'urchin', index: i, x, y, z, r, size: 1.96 * r, yaw: Math.atan2(-x, -z),
}))

export const stars = [
  [-2.94, 1.15, 0.615, 0.21, -0.24, -0.065, 1380],
  [2.49, -0.48, 0.49, 0.58, -0.38, 0.14, 1010],
  [3.45, 2.36, 0.44, -0.26, -0.46, -0.21, 1750],
  [-2.36, -2.64, 0.46, -0.14, 0.31, 0.26, 1190],
].map(([x, z, r, rotation, dx, dz, duration], i) => ({
  id: 'star-' + i, species: 'star', index: i, x, z, r, rotation, dx, dz, duration,
  size: 1.53 * r, yaw: Math.atan2(-x, -z),
}))

// Only valves on the same shelf can be reached. Store indices, not a
// second copy of the surveyed mussel bed in every rewind checkpoint.
const beds = stars.map((s) => mussels.filter((m) =>
  distance(s, m) < Math.hypot(s.dx, s.dz) + 1.19 * s.r &&
  Math.abs(surface(s.x, s.z) - m.y) < 0.63 * s.r)
  .sort((a, b) => distance(s, a) - distance(s, b)))
const nearby = new Map()
for (const s of stars) for (const m of beds[s.index]) {
  // Measure from the middle of the patrol. Keep one arm for the entire
  // reach even if the body turns through the bisector between two rays.
  const a = Math.atan2(m.z - s.z - 0.5 * s.dz, m.x - s.x - 0.5 * s.dx)
  const arm = (5 + Math.round((a - s.rotation - 0.115) * 5 / TAU)) % 5
  nearby.set(m, { site: s, arm })
}
export const feedingSites = [...nearby.keys()]

export function starTracks() {
  return stars.map((s) => ({
    offset: 0, dx: 0, dz: 0, speed: 1, vx: 0, vz: 0, target: beds[s.index][0]?.index, extension: 1,
    hold: 0, withdrawing: false, last: null, avoidUntil: 0,
  }))
}

export function starPose(s, p) {
  const track = p.starTracks?.[s.index]
  const phase = (Math.PI * (p.time + (track?.offset ?? 0))) / s.duration
  const travel = (1 - Math.cos(phase)) * 0.5
  const side = 0.22 * Math.sin(phase)
  const x = s.x + s.dx * travel - s.dz * side + (track?.dx ?? 0)
  const z = s.z + s.dz * travel + s.dx * side + (track?.dz ?? 0)
  const m = mussels[track?.target]
  const gap = m ? Math.hypot(x - m.x, z - m.z) / s.r : 0
  const reach = m ? track.extension * smooth(0.62, 0.74, gap) * (1 - smooth(1.05, 1.095, gap)) : 0
  return {
    ...s, x, z, y: surface(x, z) + 0.18 * s.r,
    phase, travel, reach, probe: reach ? m : null, arm: nearby.get(m)?.arm, withdrawing: track?.withdrawing,
  }
}

// Water sets the pace along a bounded strip of reef. An open valve pulls
// the animal off that route. If the lips shut early, or the arm meets
// sustained resistance, the feet turn towards another part of the bed.
export function creep(p, dt) {
  for (const site of stars) {
    const t = p.starTracks[site.index]
    t.offset += dt * (t.speed - 1)
    t.dx += dt * t.vx
    t.dz += dt * t.vz
    if (t.target != null) t.extension = clamp(t.extension + (t.withdrawing ? -dt / 4.6 : dt / 8))
    if (p.tick % 12) continue
    const s = starPose(site, p)
    const wet = smooth(-0.08, 0.1, waterAt(p, s.x, s.z) - s.y)
    t.speed = wet * (1 - 0.94 * smooth(0.87, 1, s.reach)) * 3.55
    if (!beds[site.index].length) continue
    let m = mussels[t.target]
    if (m) {
      const resistance = openWater(p, m) < 0.32
      if (s.reach === 1 && !t.withdrawing) t.hold += 12 * dt
      if (!t.withdrawing && (resistance || !wet || t.hold >= 9 + m.w * 140)) {
        if (s.reach > 0.12) {
          t.last = t.target
          t.avoidUntil = p.time + (t.hold ? 116 : 48)
        }
        t.withdrawing = true
      }
      if (t.withdrawing && !s.reach) {
        t.target = m = undefined
        t.hold = t.extension = 0
        t.withdrawing = false
      }
    }
    if (wet && (!m || (!s.reach && !t.withdrawing && t.extension === 1))) {
      let best = m ? Math.abs(0.91 - distance(s, m) / s.r) - 0.18 * openWater(p, m) - 0.068 : Infinity
      for (const valve of beds[site.index]) {
        if (valve.index === t.last && p.time < t.avoidUntil) continue
        const gap = distance(s, valve) / s.r
        if (gap > 1.24 || gap < 0.67 || Math.abs(valve.y - s.y) > s.r * 0.49) continue
        const open = openWater(p, valve)
        const cost = Math.abs(0.91 - gap) - 0.18 * open
        if (open < 0.46 || cost >= best) continue
        best = cost
        m = valve
      }
      if (m && m.index !== t.target) {
        t.target = m.index
        t.extension = 0
      }
    }
    const pull = m && !t.withdrawing
    t.vx = ((pull ? 0.17 * (m.x - s.x) : 0) - t.dx) * wet * 0.016
    t.vz = ((pull ? 0.17 * (m.z - s.z) : 0) - t.dz) * wet * 0.016
  }
}

const residents = new Map([...mussels, ...stars, ...crowns].map((s) => [s.id, s]))
export function reefSubject(id, p) {
  const s = residents.get(id)
  return s?.species === 'star' ? starPose(s, p) : s
}

// Derive the response from the same advancing ring as the crab's alarm.
// Relax before the ring is removed, also when scrubbing backwards.
export function disturbance(p, animal) {
  let response = 0
  for (const hit of p.ripples) {
    const dx = hit.x - animal.x, dz = hit.z - animal.z
    if (Math.abs(dx) > 0.94 || Math.abs(dz) > 0.94) continue
    const gap = Math.hypot(dx, dz)
    const age = p.time - hit.time - Math.max(0, gap - (animal.w ?? animal.r)) / RIPPLE_SPEED
    if (age < 0 || age > 1.7 || gap > 0.94 || (gap > (animal.w ?? animal.r) && !waterPath(p, hit, animal))) continue
    const force = hit.strength * (1 - smooth(0.29, 0.94, gap))
    response = Math.max(response, force * smooth(0, 0.11, age) * (1 - smooth(0.66, 1.7, age)))
  }
  return response
}

// No per-tick list of animals to copy into every replay. Apertures depend
// only on the local water, the incoming disturbance and the approaching ray.
function openWater(p, m) {
  const submerged = waterAt(p, m.x, m.z) - m.y - m.w * 0.64
  if (submerged <= 0) return 0
  const pulse = 0.86 + 0.14 * Math.sin(p.time * (0.67 + 0.013 * (m.index % 17)) + m.index * 1.73)
  const startle = p.ripples.length ? Math.min(1, disturbance(p, m) * 1.65) : 0
  return smooth(0, 0.13, submerged) * pulse * (1 - startle)
}

export function aperture(p, m, poses) {
  const open = openWater(p, m)
  const site = nearby.get(m)?.site
  if (!open || !site) return open
  const star = poses?.[site.index] ?? starPose(site, p)
  return star.probe === m ? open * (1 - smooth(0.86, 1, star.reach)) : open
}

// A low grazing angle at first light lets the actual ridge cast a long
// shadow. Keep the higher fill angle through the rest of the night.
export function sunlight(hour) {
  const arc = ((hour - 12) * Math.PI) / 12
  const height = Math.cos(arc) ** 2
  const low = smooth(3.65, 5.11, hour) * (1 - smooth(7.8, 8.65, hour))
  const rise = 0.135 + 0.57 * smooth(5.55, 8.45, hour)
  return { x: 0.86 * Math.sin(arc), y: mix(0.59 + 0.45 * height, rise, low), z: -0.38 - 0.1 * height }
}

// Project fish and shell shadows with the same grazing angle as the light.
function shadow(p, sun, c, source, radius, height, out) {
  const above = source.y + height - c.y - c.r * 0.5
  if (above <= 0) return
  const dx = source.x - c.x - (sun.x / sun.y) * above
  const dz = source.z - c.z - (sun.z / sun.y) * above
  const reach = c.r + radius, d2 = dx * dx + dz * dz
  if (d2 >= reach * reach) return
  const strength = p.day * smooth(0, 0.2, above) * (1 - smooth(0, reach * reach, d2))
  out.x += (dx / reach) * strength
  out.z += (dz / reach) * strength
  out.shade += strength
}

export function spineResponse(p, c, sun = sunlight(p.hour), out = {}) {
  out.x = out.z = out.shade = 0
  out.alarm = p.ripples?.length ? disturbance(p, c) : 0
  if (p.day) {
    for (const f of p.fish) shadow(p, sun, c, f, f.size * 0.21, 0, out)
    if (p.shells) for (const s of p.shells) {
      if (s.owner || s.falling || s.rolling) shadow(p, sun, c, s, s.size * 0.36, s.size * 0.23, out)
    }
  }
  return out
}
