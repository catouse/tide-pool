import { currentAt, surfaceCurrent } from './current.js'
import { bed, surface, waterAt, waterPath } from './habitat.js'
import { angle, distance, mix, randomStream, smooth, TAU } from './math.js'

export const MAX_FLAKES = 12
export const ANEMONE_BITE_INTERVAL = 0.37
export const peckReach = (bites) => 0.064 + 0.017 * bites
const firstBite = 1.71,
  chewTime = 0.68
const flow = {}

// Only the remaining portions matter if a fish has already bitten this strip.
export function feedingTimeLeft(p, animal) {
  const food = p.food.find((f) => f.id === animal.meal)
  if (!food?.bites) return 0
  const more = food.bites - 1
  if (animal.species === 'anemone') return animal.biteAt + more * ANEMONE_BITE_INTERVAL - p.time
  return (food.heldBy ? animal.biteAt : firstBite) + more * chewTime - animal.elapsed
}

export function wrack() {
  return {
    food: Array.from({ length: MAX_FLAKES }, () => ({ id: null, x: 0, y: 0, z: 0, yaw: 0, bites: 0 })),
    finished: [],
    washPortions: 0,
    handPortions: 0,
    meals: { supplied: 0, crab: 0, fish: 0, anemone: 0, shrimp: 0, lost: 0 },
  }
}

// A slot can be reused, but an animal following a washed-out scrap can never
// acquire its replacement by accident. Food never consumes the walkers' RNG.
export function feed(p, x, z, mode = 'float', release) {
  const incoming = mode === 'wash'
  if (!Number.isFinite(x + z) || Math.abs(x) > 4.9 || z < -4.3 || z > 3.65) return false
  const y = surface(x, z, p)
  const water = waterAt(p, x, z)
  if (incoming && y > water - 0.11) return false
  // The sea draws its own strips, even if a full pool cannot admit one.
  // Rejected handouts never advance the player's sequence. IDs remain
  // unique across both sources and count only food that actually enters.
  const random = randomStream(p.seed + 173 * (incoming ? p.washPortions : p.handPortions))
  const bites = incoming && random() < 0.4 ? 2 : 3
  if (incoming) p.washPortions += bites
  const f = p.food.find((item) => !item.bites)
  if (!f) return false
  if (!incoming) p.handPortions += bites
  p.meals.supplied += bites
  Object.assign(f, {
    id: 'kelp-' + p.meals.supplied,
    species: 'kelp',
    size: 0.74,
    nibbledBy: null,
    scent: incoming ? null : { x: 0, z: 0 },
    x,
    z,
    y: mode === 'bed' ? y + 0.013 : Math.max(y + 0.013, Math.min(release ?? Infinity, water - 0.042)),
    yaw: TAU * random(),
    born: p.time,
    heldBy: null,
    nick: 0,
    fragment: null,
    torn: null,
    bites,
    grounded: mode === 'bed' || y + 0.06 >= water,
    buoyancy: incoming ? 2 + random() * 4 : mode === 'bed' ? 0 : 0.65,
    push: incoming ? 0.46 + random() * 0.44 : 0,
  })
  return f
}

export function washFood(p) {
  const random = randomStream(p.seed + p.waves * 2029)
  for (const x of [-2.04, -0.97, -0.05, 1.04]) {
    const dx = (random() - 0.5) * 0.45,
      z = -3.75 + random() * 0.57
    // The western cleft sheds a strip into the lee of the rock. It loses
    // most of its forward momentum and can sink among the polyps.
    if (x === -2.04 && p.level > 1.15) {
      const f = feed(p, -3.32 + dx * 0.68, -2.68, 'wash')
      if (f) f.push = 0.22 + f.push * 0.12
    } else feed(p, x + dx, z, 'wash')
  }
}

export function bite(p, f, eater, id) {
  if (!f.bites) return
  p.meals[eater]++
  f.nibbledBy = id
  if (!--f.bites) {
    f.heldBy = null
    // Several simulation steps can pass between renders. Preserve the last
    // mouthful even if a new strip has already filled the same slot.
    if (p.finished.length === MAX_FLAKES) p.finished.shift()
    const meal = { id: f.id, eater: id }
    if (f.fragment || f.torn) meal.fragment = f.fragment ?? f.torn.from
    p.finished.push(meal)
  }
}

// An intact blade can tear across the midrib during a crowded peck.
// Split the two remaining mouthfuls, without minting a new food supply.
// Washed-in strips are already torn and keep their original drift.
export function peck(p, blade, fish) {
  const across = Math.sin(fish.yaw - blade.yaw)
  fish.peck = { id: blade.id, time: p.time, last: blade.bites === 1 }
  if (!blade.nick) blade.nick = across < 0 ? 1 : -1
  bite(p, blade, 'fish', fish.id)
  if (blade.bites !== 2 || blade.push || Math.abs(across) < 0.56) return
  const crowd = p.fish.some((other) => other !== fish && other.chasing === blade.id &&
    Math.hypot(other.x - blade.x, other.y - blade.y, other.z - blade.z) < 0.64)
  if (!crowd) return
  const tip = p.food.find((f) => !f.bites)
  if (!tip) return
  blade.bites--
  const yaw = fish.yaw + 0.56 * Math.sign(Math.sin(blade.yaw - fish.yaw))
  Object.assign(tip, {
    ...blade,
    id: blade.id + '-tip',
    size: 0.57,
    yaw,
    buoyancy: 0,
    scent: { x: 0, z: 0 },
    torn: {
      from: blade.id, time: p.time, x: Math.sin(yaw), z: Math.cos(yaw),
      lee: null, stranded: null, afloat: null, dry: 0, wear: 0,
    },
  })
  blade.fragment = tip.id
  fish.toreAt = p.time
}

// The disturbance must reach the actual meal. A passing current or a
// gentle nudge alone cannot take food out of a closed pincer or crown.
export function sweptFromGrip(p, f) {
  return f.heldBy && p.strokes.some((s) =>
    p.time - s.time < 0.16 && Math.hypot(s.u, s.v) > 0.67 && distance(s, f) < 0.47 && waterPath(p, s, f))
}

export function dropMeal(p, c) {
  const f = p.food.find((item) => item.heldBy === c.id)
  if (f) {
    f.heldBy = null
    f.buoyancy = 0
  }
  c.meal = null
  c.tracking = false
}

export const feedingReach = (c) => 0.505 * c.size

// A torn strip sends a narrow plume downstream. Its direction integrates
// the last few seconds of flow, so a passing stroke outlasts the finger.
export function smells(p, c, f) {
  if (!f.scent || f.heldBy || !f.bites || f.torn?.stranded != null || c.y > waterAt(p, c.x, c.z)) return false
  const { x, z } = f.scent
  const length = Math.hypot(x, z)
  if (length < 0.025) return false
  const dx = c.x - f.x,
    dz = c.z - f.z
  const along = (x * dx + z * dz) / length
  if (along < 0 || along > Math.min(3.25, 0.55 + length * 6)) return false
  const across = Math.abs(dx * z - dz * x) / length
  if (across > 0.25 * c.size + along * 0.25) return false
  for (let t = 0; t < 1; t += 0.2) {
    const px = f.x + t * dx,
      pz = f.z + t * dz
    if (surface(px, pz, p) >= waterAt(p, px, pz)) return false
  }
  return true
}

export function withinReach(c, f, d = 0, p) {
  // Estimate the standing height at the end of the approach. Check again
  // from the actual stance before the pincer closes on a sloping shelf.
  const t = d > feedingReach(c) + 0.013 ? 1 - feedingReach(c) / d : 0
  const y = t ? bed(mix(c.x, f.x, t), mix(c.z, f.z, t), p) : c.y
  return Math.abs(f.y - y) <= 0.245 * c.size
}

// Close the minor chela on the actual strip, then carry the same strip to
// the palps. A fish can still take it while the pincer is opening.
export function gather(p, c, f) {
  const t = c.elapsed
  const claw = c.claw
  if (!f.heldBy) {
    if (!f.grounded || distance(f, c) > 0.59 * c.size || !withinReach(c, f)) return false
    claw.weight = smooth(0, 0.51, t)
    claw.open = 0.94 * (1 - smooth(0.47, 0.73, t))
    claw.x = f.x
    claw.y = f.y
    claw.z = f.z
    if (t < 0.73) return true
    f.heldBy = c.id
    f.grounded = false
    c.pickup = { x: f.x, y: f.y, z: f.z, yaw: f.yaw }
    c.biteAt = firstBite
  }
  const lift = smooth(0.73, 1.54, t)
  const chew = Math.sin(((t - firstBite) * TAU) / chewTime)
  const sn = Math.sin(c.yaw),
    cs = Math.cos(c.yaw)
  const reach = (0.258 - 0.016 * chew) * c.size,
    side = 0.065 * c.size
  f.x = claw.x = mix(c.pickup.x, c.x + sn * reach + cs * side, lift)
  f.z = claw.z = mix(c.pickup.z, c.z + cs * reach - sn * side, lift)
  f.y = claw.y =
    mix(c.pickup.y, c.y + (0.165 + 0.013 * chew) * c.size, lift) + Math.sin(lift * Math.PI) * c.size * 0.044
  f.yaw = angle(c.pickup.yaw, c.yaw + 0.28 + 0.05 * chew, lift)
  if (t >= c.biteAt) {
    bite(p, f, 'crab', c.id)
    c.biteAt += chewTime
    c.fedUntil = p.time + 21 + c.profile * 4
  }
  return !!f.bites
}

// A sinking tip can settle against a whorl. Let the shell sweep it aside
// when it moves, and let a strong enough current peel it off the lee.
function pastShell(p, f, dt) {
  const tip = f.torn
  tip.lee = null
  for (const s of p.shells) {
    if (s.falling || s.outgoing || f.y > s.y + 0.34 * s.size || f.y < s.y - 0.54 * s.size) continue
    const radius = 0.46 * s.size + 0.042
    const dx = f.x - s.x, dz = f.z - s.z
    if (Math.abs(dx) > radius + 0.17 || Math.abs(dz) > radius + 0.17) continue
    const d = Math.hypot(dx, dz)
    if (d > radius + 0.17) continue
    const nx = d ? dx / d : Math.sin(s.yaw), nz = d ? dz / d : Math.cos(s.yaw)
    const along = flow.x * nx + flow.z * nz
    if (d < radius) {
      const shift = Math.min(dt * 0.86, radius - d)
      f.x += nx * shift
      f.z += nz * shift
    }
    if (along < 0) {
      const block = 1 - smooth(radius, radius + 0.052, d)
      flow.x -= block * along * nx
      flow.z -= block * along * nz
    } else if (f.grounded && Math.hypot(flow.x, flow.z) < 0.35) {
      tip.lee = s.id
      flow.x *= 0.26
      flow.z *= 0.26
    }
  }
}

// Re-wetting needs both water over the curled edge and a moving sheet.
// A tiny isolated puddle neither relaunches a tip nor carries a scent.
function strand(p, f, ground, level, strength, age, dt) {
  const tip = f.torn, depth = level - ground
  // The edge of this folded strip protrudes about 3 mm above its midrib.
  if (f.grounded && depth < 0.033 && tip.stranded == null) tip.stranded = p.time
  const dry = tip.stranded == null ? 0 : 1 - smooth(-0.012, 0.04, depth)
  tip.dry += dt * (dry - tip.dry) * (dry > tip.dry ? 0.22 : 1.47)
  if (tip.stranded == null || depth < 0.062) return
  const shove = flow.crest > 0.09 || strength > 0.25
  if (!shove && !(p.trend > 0 && p.level >= level && depth > 0.105)) return
  tip.afloat = p.time
  tip.stranded = tip.lee = null
  f.buoyancy = age + 1.3 + 1.75 * Math.min(1, strength + tip.dry)
}

export function driftFood(p, dt) {
  for (const f of p.food) {
    if (!f.bites || f.heldBy) continue
    const age = p.time - f.born
    // The separated tip can survive an entire tide. It frays faster when
    // dry, and gradually disintegrates if no scavenger gets to it.
    if (f.torn) f.torn.wear += dt * (1 + 1.1 * f.torn.dry) / 211
    const spent = f.torn ? f.torn.wear >= 1 : age > 74
    if (spent || Math.abs(f.x) > 5.35 || Math.abs(f.z) > 4.45) {
      p.meals.lost += f.bites
      f.bites = 0
      continue
    }
    if (f.torn) {
      surfaceCurrent(p, f.x, f.z, flow)
      const kick = 0.82 * (1 - smooth(0, 0.57, p.time - f.torn.time))
      flow.x += f.torn.x * kick
      flow.z += f.torn.z * kick
      pastShell(p, f, dt)
    } else currentAt(p, f.x, f.z, flow)
    const push = f.push * (1 - smooth(0, 5.7, age))
    const strength = Math.hypot(flow.x, flow.z)
    if (!f.scent && strength > 0.24 && p.strokes.some((s) => distance(s, f) < 0.82)) f.scent = { x: 0, z: 0 }
    if (f.scent) {
      f.scent.x += dt * (flow.x - 0.49 * f.scent.x)
      f.scent.z += dt * (flow.z - 0.49 * f.scent.z)
    }
    const mobile = !f.grounded || strength > 0.24
    let floor
    if (mobile) {
      const x = f.x + (flow.x + push * Math.sin(f.yaw) * 0.13) * dt
      const z = f.z + (flow.z + push) * dt
      const height = surface(x, z, p)
      if (height < f.y + 0.02) {
        f.x = x
        f.z = z
        floor = height
      }
      f.yaw += dt * (0.21 * Math.sin(2.3 * age + f.x) + flow.z * 1.8 - flow.x)
    }
    const level = waterAt(p, f.x, f.z)
    const ground = (floor ?? surface(f.x, f.z, p)) + 0.013
    if (f.torn) strand(p, f, ground, level, strength, age, dt)
    const lift = smooth(0.24, 1.08, strength)
    const float = age < f.buoyancy ? 1 : lift
    const vy = (f.torn ? -0.38 : -0.215) + float * 0.55 + 0.04 * Math.sin(4 * age)
    const top = level - 0.039 + 0.012 * Math.sin(3.66 * p.time + 2 * f.x)
    f.y = Math.max(ground, Math.min(top, f.y + dt * vy))
    f.grounded = f.y <= ground + 0.001
  }
}
