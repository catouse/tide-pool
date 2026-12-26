import { currentAt } from './current.js'
import { surface, waterAt } from './habitat.js'
import { randomStream, smooth, TAU } from './math.js'

export const MAX_FLAKES = 12
const flow = {}

export function wrack() {
  return {
    food: Array.from({ length: MAX_FLAKES }, () => ({ id: null, x: 0, y: 0, z: 0, yaw: 0, bites: 0 })),
    meals: { supplied: 0, crab: 0, fish: 0, anemone: 0, lost: 0 },
  }
}

// A slot can be reused, but an animal following a washed-out scrap can never
// acquire its replacement by accident. Food never consumes the walkers' RNG.
export function feed(p, x, z, mode = 'float') {
  const incoming = mode === 'wash'
  if (!Number.isFinite(x + z) || Math.abs(x) > 4.9 || z < -4.3 || z > 3.65) return false
  const f = p.food.find((item) => !item.bites)
  if (!f) return false
  const y = surface(x, z)
  const water = waterAt(p, x, z)
  if (incoming && y > water - 0.11) return false
  const random = randomStream(p.seed + 173 * p.meals.supplied)
  const bites = incoming && random() < 0.4 ? 2 : 3
  p.meals.supplied += bites
  Object.assign(f, {
    id: 'kelp-' + p.meals.supplied,
    x,
    z,
    y: mode === 'bed' ? y + 0.013 : Math.max(y + 0.013, water - 0.042),
    yaw: TAU * random(),
    born: p.time,
    heldBy: null,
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
    feed(p, x + (random() - 0.5) * 0.45, -3.75 + random() * 0.57, 'wash')
  }
}

export function bite(p, f, eater) {
  if (!f.bites) return
  p.meals[eater]++
  if (!--f.bites) f.heldBy = null
}

export function driftFood(p, dt) {
  for (const f of p.food) {
    if (!f.bites || f.heldBy) continue
    const age = p.time - f.born
    if (age > 74 || Math.abs(f.x) > 5.35 || Math.abs(f.z) > 4.45) {
      p.meals.lost += f.bites
      f.bites = 0
      continue
    }
    currentAt(p, f.x, f.z, flow)
    const push = f.push * (1 - smooth(0, 5.7, age))
    const strength = Math.hypot(flow.x, flow.z)
    const mobile = !f.grounded || strength > 0.24
    if (mobile) {
      const x = f.x + (flow.x + push * Math.sin(f.yaw) * 0.13) * dt
      const z = f.z + (flow.z + push) * dt
      if (surface(x, z) < f.y + 0.02) {
        f.x = x
        f.z = z
      }
      f.yaw += dt * (0.21 * Math.sin(2.3 * age + f.x) + flow.z * 1.8 - flow.x)
    }
    const level = waterAt(p, f.x, f.z)
    const ground = surface(f.x, f.z) + 0.013
    const lift = smooth(0.24, 1.08, strength)
    const float = age < f.buoyancy ? 1 : lift
    const vy = -0.215 + float * 0.55 + 0.04 * Math.sin(4 * age)
    const top = level - 0.039 + 0.012 * Math.sin(3.66 * p.time + 2 * f.x)
    f.y = Math.max(ground, Math.min(top, f.y + dt * vy))
    f.grounded = f.y <= ground + 0.001
  }
}
