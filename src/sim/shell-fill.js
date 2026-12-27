import { bed, waterAt } from './habitat.js'
import { clamp, smooth } from './math.js'
import { forms, onShell, rimThickness, whorl } from './whorl.js'
import { scour } from './silt.js'

// Pressure on a rolling shell is short lived. The water held behind the
// lip and the grains that settle inside go with it when the tide leaves.
export function fillShell(s, level, dt) {
  const depth = (level - s.y) / s.size
  const mouth = -0.29 - 0.18 * Math.sin(s.pitch)
  const flooded = smooth(mouth, 0.17, depth)
  const capacity = clamp(0.19 - 0.98 * s.pitch - 0.23 * Math.abs(s.roll))
  if (flooded > s.pooling) s.pooling += (flooded - s.pooling) * dt * 5
  else {
    const excess = Math.max(0, s.pooling - Math.max(capacity, flooded))
    s.pooling = Math.max(0, s.pooling - dt * (excess * 3.4 + (depth < mouth ? 0.0014 : 0)))
  }
  if (s.grit && flooded > 0.6 && s.rock) s.grit = Math.max(0, s.grit - dt * 0.13 * s.rock.fill)
}

// The water already surrounding the shell does not weigh down the claw.
export function ballast(s, level) {
  const emerged = 1 - smooth(-0.31, -0.09, (level - s.y) / s.size)
  return clamp(1.55 * s.pooling * emerged + 1.6 * s.grit)
}

// Sample the actual asymmetric lip. The lowest point moves from one side
// to the other with the roll. Once detached a drop stays in world space.
const rims = forms.map((_, k) => Array.from({ length: 13 }, (_, i) => {
  const u = 0.72 + 0.02 * i
  const v = whorl(k, u, 0)
  v.z += rimThickness(k, u)
  return v
}))
export const MAX_SPILLS = 30
export const raiseAt = (t) => smooth(0.13, 0.31, t) * (1 - smooth(0.49, 0.62, t))
export const tipAt = (t) => smooth(0.25, 0.39, t) * (1 - smooth(0.47, 0.57, t))
export const dropHeight = (drop, t) => drop.y - 5.6 * t * t

export function pour(p, s, dt) {
  const tip = smooth(0.02, 0.29, s.pitch)
  if (!tip || !(s.pooling || s.grit)) return
  let lip
  for (const point of rims[s.kind]) {
    const v = onShell(s, point)
    if (!lip || v.y < lip.y) lip = v
  }
  const above = lip.y > waterAt(p, lip.x, lip.z)
  const lost = above ? Math.min(s.pooling, dt * 0.8 * tip) : 0
  const grit = Math.min(s.grit, dt * (0.43 + 0.66 * Math.abs(s.roll)) * tip)
  s.pooling -= lost
  s.grit -= grit
  if (p.tick % 4 || tip < 0.15 || (!lost && !grit)) return
  if (grit && !above) scour(p, lip.x, lip.z, 0.13 * tip)
  if (p.spills.length === MAX_SPILLS) p.spills.shift()
  const yaw = s.yaw + s.roll * 0.5
  const speed = (0.42 + (lost ? 0.82 : 0.57) * tip) * s.size
  p.spills.push({ ...lip, time: p.time, u: Math.sin(yaw) * speed, v: Math.cos(yaw) * speed,
    size: s.size, water: lost / dt, grit: grit / dt })
  return grit > lost * 0.08 ? 'grit' : 'water'
}

export function fall(p, ripple) {
  while (p.spills.length && p.time - p.spills[0].time > 0.85) p.spills.shift()
  for (const drop of p.spills) {
    if (!drop.water || drop.landed) continue
    const t = p.time - drop.time, x = drop.x + t * drop.u, z = drop.z + t * drop.v
    const y = dropHeight(drop, t), level = waterAt(p, x, z)
    const floor = bed(x, z, p)
    if (y > Math.max(floor, level)) continue
    drop.landed = p.time
    if (level > floor && !p.ripples.some((r) => p.time - r.time < 0.17)) ripple(p, x, z, 0.18, 'drip')
  }
}
