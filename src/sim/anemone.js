import { currentAt } from './current.js'
import { ANEMONE_BITE_INTERVAL, bite, sweptFromGrip } from './food.js'
import { surface, waterAt } from './habitat.js'
import { mix, smooth } from './math.js'

const flow = {}

// Tilt the capture volume and the mouth along the same normal as the mesh.
export function polyp([x, z, r, kind], i, level) {
  const y = surface(x, z),
    d = 0.32 * r
  const nx = surface(x - d, z) - surface(x + d, z),
    nz = surface(x, z - d) - surface(x, z + d)
  const scale = 1 / Math.hypot(nx, 2 * d, nz)
  return {
    id: 'anemone-' + i,
    species: 'anemone',
    size: 1.94 * r,
    yaw: Math.atan2(-x, -z),
    x,
    y,
    z,
    r,
    kind,
    axis: { x: nx * scale, y: 2 * d * scale, z: nz * scale },
    open: smooth(0.02, 0.19, level - y),
    retreat: 0,
    fedUntil: 0,
    meal: null,
  }
}

function catchFood(p, a) {
  const axis = a.axis
  const span = a.r * (0.77 + 0.23 * a.open)
  const height = span * (0.28 + 0.72 * a.open)
  for (const f of p.food) {
    if (!f.bites || f.grounded || f.heldBy) continue
    const x = f.x - a.x,
      y = f.y - a.y,
      z = f.z - a.z
    const h = axis.x * x + axis.y * y + axis.z * z
    if (h < 0.46 * height || h > 1.1 * height + 0.024) continue
    const radial = x * x + y * y + z * z - h * h
    if (radial > (span * 1.04) ** 2) continue
    f.heldBy = a.id
    a.meal = f.id
    a.catchAt = p.time
    a.from = { x: f.x, y: f.y, z: f.z }
    a.biteAt = p.time + 1.3
    break
  }
}

export function pulse(p, a, dt) {
  if (p.breaker && currentAt(p, a.x, a.z, flow).crest > 0.7) a.retreat = 0.9
  a.retreat = Math.max(0, a.retreat - dt)
  const water = waterAt(p, a.x, a.z)
  const extended = a.retreat ? 0 : smooth(0.017, 0.18, water - a.y)
  const fold = a.meal ? smooth(0, 0.91, p.time - a.catchAt) : 0
  const target = extended * (1 - 0.64 * fold)
  a.open += (target - a.open) * (target > a.open ? 0.013 : 0.117)
  if (!a.meal) {
    if (extended && a.open > 0.64 && p.time >= a.fedUntil) catchFood(p, a)
    return
  }
  const f = p.food.find((item) => item.id === a.meal)
  if (sweptFromGrip(p, f)) a.retreat = 1.72
  if (a.retreat || water <= a.y) {
    f.heldBy = null
    a.meal = null
    return
  }
  const gather = smooth(0.06, 1.36, p.time - a.catchAt)
  const height = 0.57 * a.r * (0.77 + 0.23 * a.open) * (0.28 + 0.72 * a.open)
  f.x = mix(a.from.x, a.x + a.axis.x * height, gather)
  f.y = mix(a.from.y, a.y + a.axis.y * height, gather)
  f.z = mix(a.from.z, a.z + a.axis.z * height, gather)
  if (p.time >= a.biteAt) {
    bite(p, f, 'anemone', a.id)
    a.biteAt += ANEMONE_BITE_INTERVAL
    if (!f.bites) {
      a.meal = null
      a.fedUntil = p.time + 9
    }
  }
}
