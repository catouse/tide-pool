import { basins, rocks, rockRadius, surface } from './habitat.js'
import { smooth } from './math.js'
import { swashAt } from './swash.js'

// Seepage follows the edge of a rock. The low face of each ledge hangs over
// the gully, so a bead can detach even when the sand around it is exposed.
export const ledges = [
  [23, -1.43, 0.9],
  [27, 2.82, 0.94],
  [3, 0, 0.92],
  [5, 0.1, 0.916],
  [26, 2.15, 0.935],
].map(([id, angle, f], i) => {
  const r = rocks[id],
    radius = rockRadius(r, angle)
  const dx = Math.cos(angle) * r.w * radius,
    dz = Math.sin(angle) * r.d * radius
  const x = r.x + dx * f,
    z = r.z + dz * f
  return { x, z, y: surface(x, z), dx: dx * (1.1 - f), dz: dz * (1.1 - f), period: 3.38 + i * 0.78 }
})

export function runoff(p, dt, ripple) {
  for (let i = 0; i < basins.length; i++) {
    const { x, z, d, lip } = basins[i]
    const inlet = p.breaker ? p.level + swashAt(p, x, z - d * 0.86) : p.level
    // Flood to the spill height, then drain slowly through the sand.
    const refill = Math.max(0, inlet - lip) * dt * 1.8
    p.retained[i] = Math.min(lip, Math.max(p.level, p.retained[i] + refill - dt * (0.00028 + p.day * 0.00047)))
  }
  for (let i = 0; i < ledges.length; i++) {
    const a = ledges[i]
    const drop = p.drips[i]
    const t = (p.time + i * 1.735 + (p.seed % 11) * 0.21) % a.period
    if (p.level > a.y - 0.038 || (p.trend > 0 && p.level > 0.12) || t > 1.55) {
      drop.size = 0
      continue
    }
    const falling = Math.max(0, t - 1.15)
    const run = 0.009 + Math.min(1, falling * 3.65)
    drop.x = a.x + a.dx * run
    drop.z = a.z + a.dz * run
    drop.y = a.y - 6.5 * falling * falling
    drop.stretch = 1 + smooth(0.83, 1.23, t) * 0.8
    if (drop.y <= p.level) {
      if (drop.size && surface(drop.x, drop.z) < p.level) ripple(p, drop.x, drop.z, 0.27, 'drip')
      drop.size = 0
    } else {
      drop.size = (0.024 * smooth(0, 0.95, t)) / Math.sqrt(drop.stretch)
    }
  }
}
