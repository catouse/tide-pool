import { bed, surface, waterAt } from './habitat.js'
import { clamp, smooth } from './math.js'
import { WIDTH, HEIGHT, swashAt, traceShore, updateSwash, drainShore } from './swash.js'

// A coarse, fixed map of the channels. Each cell stores the flood direction
// along the bed slope, local shelter from the rock faces and ground height.
// Velocity is evaluated at simulation time, independently of rendering.
export { WIDTH, HEIGHT }
const travel = 2.22,
  normalZ = 0.91
export const WAVE_SPEED = travel / normalZ
const cells = []
for (let j = 0; j < HEIGHT; j++)
  for (let i = 0; i < WIDTH; i++) {
    const x = (i + 0.5 - WIDTH / 2) * 0.2,
      z = (j + 0.5 - HEIGHT / 2) * 0.2
    const h = surface(x, z)
    let dx = 0.32 + 1.7 * (bed(x + 0.21, z) - bed(x - 0.21, z))
    let dz = 0.59 + 1.7 * (bed(x, z + 0.21) - bed(x, z - 0.21))
    const nx = surface(x + 0.27, z) - surface(x - 0.27, z)
    const nz = surface(x, z + 0.27) - surface(x, z - 0.27)
    const k = (smooth(0.3, 0.95, Math.hypot(nx, nz)) * (dx * nx + dz * nz)) / (0.01 + nx * nx + nz * nz)
    dx -= nx * k
    dz -= nz * k
    cells.push({ x, z, h, dx, dz, sand: h <= bed(x, z) + 0.002 })
  }
traceShore(cells, travel, normalZ)

export function makeCurrent(seed) {
  return {
    strokes: [], breaker: null, swash: null, nextBreak: 28 + (seed % 19), waves: 0,
    beach: new Uint8Array(cells.length), castUp: [],
  }
}

export function breakWave(p, strong = false) {
  if (p.breaker) return false
  p.breaker = { start: p.time, height: strong ? 0.44 : 0.25 }
  p.waves++
  p.nextBreak = p.time + 56 + ((p.seed * 17 + p.waves * 29) % 42)
  return true
}

export function updateCurrent(p) {
  if (p.breaker && p.time - p.breaker.start > 7.4) p.breaker = null
  // Near high tide the inlet is still deep enough for a second swell to
  // cross the shelf against a weak ebb. Waiting solely for a rising tide
  // makes every later wave break at the same depth on the next flood.
  if (!p.breaker && p.time >= p.nextBreak && p.level > 0.4 && (p.trend > 0 || p.level > 1.4)) breakWave(p)
  updateSwash(p, cells)
  if (p.tick % 6 === 0) drainShore(p, cells, waterAt)
  while (p.strokes.length && p.time - p.strokes[0].time > 1.65) p.strokes.shift()
}

export function stroke(p, { x, z, dx, dz }) {
  const length = Math.hypot(dx, dz)
  if (!Number.isFinite(x + z + length) || length < 0.012 || surface(x, z) >= waterAt(p, x, z)) return false
  if (p.strokes.length >= 8) p.strokes.shift()
  const speed = clamp(length * 3.5, 0.22, 1.3)
  p.strokes.push({ x, z, u: (dx * speed) / length, v: (dz * speed) / length, time: p.time })
  return true
}

export function waveFront(p, x) {
  return ((p.time - p.breaker.start) * travel - 6.5 - x * 0.42 - 0.055 * x * x) / normalZ
}

function sample(p, cell, x, z, out, bottom) {
  const level = waterAt(p, x, z)
  const wet = smooth(-0.03, 0.1, level - cell.h)
  // A crest enters through the north inlet, fans out over the sand and
  // recedes more slowly. Opposing wash is weaker than the leading edge.
  let crest = 0,
    back = 0
  const shore = level > p.level && p.breaker && p.level + swashAt(p, x, z) >= level
  const isolated = level > p.level && !shore
  if (p.breaker && !isolated) {
    const d = (z - waveFront(p, x)) * normalZ
    crest = 1 - smooth(0.03, 1.15, Math.abs(d))
    back = 1 - smooth(0, 2.55, Math.abs(d + 2.38))
    if (shore) {
      crest = Math.max(crest, swashAt(p, x, z, 3))
      back += 1.76 * swashAt(p, x, z, 2)
    }
  }
  const running = isolated ? 0 : clamp((p.surge || 0) * 60, -0.5, 0.5)
  const speed = running * 2.7 + crest * 1.14 - back * 0.31
  let u = cell.dx * speed,
    v = cell.dz * speed
  if (!bottom && shore && cell.shear && cell.h > p.level) {
    // Part the sheet at a sill, then curl the lee current back into the
    // draining channel. The thin surface curl carries flecks and foam,
    // while a heavy shell on the bottom rolls with the bulk of the surge.
    const eddy = cell.shear * smooth(0.025, 0.14, level - p.level) * (0.46 * crest - 0.37 * back)
    u += cell.dz * eddy
    v -= cell.dx * eddy
  }
  for (const s of p.strokes) {
    const t = p.time - s.time
    const r2 = (x - s.x - s.u * t * 0.38) ** 2 + (z - s.z - s.v * t * 0.38) ** 2
    const force = (1 - smooth(0.01, 0.49 + t * 0.4, r2)) * (1 - smooth(0.02, 1.65, t))
    u += s.u * force
    v += s.v * force
  }
  out.x = clamp(u, -1.65, 1.65) * wet
  out.z = clamp(v, -1.65, 1.65) * wet
  out.crest = crest * wet
  return out
}

export function currentAt(p, x, z, out = {}, bottom = false) {
  const i = clamp(Math.floor(x * 5 + WIDTH / 2), 0, WIDTH - 1)
  const j = clamp(Math.floor(z * 5 + HEIGHT / 2), 0, HEIGHT - 1)
  return sample(p, cells[i + j * WIDTH], x, z, out, bottom)
}

// Pack the same velocities for the surface, soft corals and kelp.
export function writeCurrent(p, bytes) {
  const v = {}
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i]
    sample(p, c, c.x, c.z, v)
    bytes[i * 4] = Math.round(128 + 76 * v.x)
    bytes[i * 4 + 1] = Math.round(128 + 76 * v.z)
    bytes[i * 4 + 2] = Math.round(255 * v.crest)
    bytes[i * 4 + 3] = p.beach[i]
  }
}
