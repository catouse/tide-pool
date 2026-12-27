import { surfaceCurrent, waveFront } from './current.js'
import { bed, waterAt } from './habitat.js'
import { clamp } from './math.js'

export const MAX_PLUMES = 24
const drift = {}
export function scour(p, x, z, amount, across) {
  const y = bed(x, z, p)
  if (waterAt(p, x, z) - y < 0.025 || amount < 0.05) return
  if (p.silt.length >= MAX_PLUMES) p.silt.shift()
  const v = surfaceCurrent(p, x, z, drift)
  p.silt.push({ x, z, y, amount, across, u: v.x * 0.16, v: v.z * 0.16, born: p.time })
}

export function settle(p, dt) {
  let count = 0
  for (const puff of p.silt) {
    const age = p.time - puff.born
    if (age > 2.35) continue
    const v = surfaceCurrent(p, puff.x, puff.z, drift)
    puff.u += 0.06 * (v.x * 0.34 - puff.u)
    puff.v += 0.06 * (v.z * 0.34 - puff.v)
    puff.x += dt * puff.u
    puff.z += dt * puff.v
    const ground = bed(puff.x, puff.z, p)
    const level = waterAt(p, puff.x, puff.z)
    if (ground >= level) continue
    puff.y = Math.min(level, ground + puff.amount * age * clamp(0.25 - 0.113 * age))
    p.silt[count++] = puff
  }
  p.silt.length = count
  if (p.breaker && p.tick % 7 === 0) {
    const x = Math.sin(p.tick * 2.4) * 2.65
    const z = waveFront(p, x)
    const depth = waterAt(p, x, z) - bed(x, z, p)
    if (z > -2.8 && z < 2.65 && depth < 1.3) scour(p, x, z, 0.7)
    const trail = z - 1.72
    if (trail > -2.8 && trail < 2.65 && bed(x, trail, p) > p.level) scour(p, x, trail, 0.47)
  }
}
