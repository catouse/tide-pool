import { basins, bed, hollowAt, pocket, surface, waterAt } from './habitat.js'
import { clamp, smooth } from './math.js'
import { WIDTH, HEIGHT, GRAIN, swashAt, traceShore, updateSwash, drainShore } from './swash.js'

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
    const basin = basins.indexOf(hollowAt(x, z))
    cells.push({ x, z, h, dx, dz, basin, sand: h <= bed(x, z) + 0.002 })
  }
traceShore(cells, travel, normalZ)

export function makeCurrent(seed) {
  return {
    strokes: [], breaker: null, swash: null, nextBreak: 28 + (seed % 19), waves: 0,
    beach: new Uint8Array(cells.length), sand: new Uint8Array(cells.length).fill(128), sandTick: 0,
    castUp: [], eddies: [],
  }
}

export function breakWave(p, strong = false) {
  if (p.breaker) return false
  p.breaker = { start: p.time, height: strong ? 0.44 : 0.25, runoff: new Float32Array(cells.length) }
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
  if (p.breaker || p.eddies.length) shellWakes(p)
  if (p.tick % 6 === 0) drainShore(p, cells, waterAt)
  while (p.strokes.length && p.time - p.strokes[0].time > 1.65) p.strokes.shift()
}

export function stroke(p, { x, z, dx, dz }) {
  const length = Math.hypot(dx, dz)
  if (!Number.isFinite(x + z + length) || length < 0.012 || surface(x, z, p) >= waterAt(p, x, z)) return false
  if (p.strokes.length >= 8) p.strokes.shift()
  const speed = clamp(length * 3.5, 0.22, 1.3)
  p.strokes.push({ x, z, u: (dx * speed) / length, v: (dz * speed) / length, time: p.time })
  return true
}

export function waveFront(p, x) {
  return ((p.time - p.breaker.start) * travel - 6.5 - x * 0.42 - 0.055 * x * x) / normalZ
}

function sample(p, cell, x, z, out, bottom, level = waterAt(p, x, z)) {
  const ground = cell.h + (p.sand[cell.index] - 128) * GRAIN
  const wet = smooth(-0.03, 0.1, level - ground)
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
  if (!bottom && shore && cell.shear && ground > p.level) {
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
    if (!force || pocket(p, s.x, s.z) !== pocket(p, x, z)) continue
    u += s.u * force
    v += s.v * force
  }
  out.x = clamp(u, -1.65, 1.65) * wet
  out.z = clamp(v, -1.65, 1.65) * wet
  out.crest = crest * wet
  return out
}

function cellAt(x, z) {
  const i = clamp(Math.floor(x * 5 + WIDTH / 2), 0, WIDTH - 1)
  const j = clamp(Math.floor(z * 5 + HEIGHT / 2), 0, HEIGHT - 1)
  return cells[i + j * WIDTH]
}

export function currentAt(p, x, z, out = {}, bottom = false) {
  return sample(p, cellAt(x, z), x, z, out, bottom)
}

const incoming = {}

// Only a shell breaking the sheet splits it. The weaker return flow
// drains through the gap left by the crest instead of flipping the wake.
function shellWakes(p) {
  for (let i = p.eddies.length - 1; i >= 0; i--) {
    const e = p.eddies[i]
    e.force *= 0.954
    if (e.force < 0.024 || !p.shells.some((s) => s.id === e.id)) p.eddies.splice(i, 1)
  }
  if (!p.breaker) return
  for (const s of p.shells) {
    if (s.falling || s.dive) continue
    const depth = (waterAt(p, s.x, s.z) - bed(s.x, s.z, p)) / s.size
    if (depth < 0.024 || depth > 0.94) continue
    const v = currentAt(p, s.x, s.z, incoming, true)
    const speed = Math.hypot(v.x, v.z)
    const force = v.crest * smooth(0.024, 0.23, depth) * (1 - smooth(0.48, 0.94, depth)) * Math.min(1, speed)
    if (force < 0.024) continue
    let e = p.eddies.find((a) => a.id === s.id)
    if (!e) {
      e = { id: s.id, force: 0, r: 0.42 * s.size }
      p.eddies.push(e)
    }
    if (force < e.force) continue
    e.x = s.x
    e.z = s.z
    e.u = v.x / speed
    e.v = v.z / speed
    e.force = force
    e.time = p.time
  }
}

// Resolve the thin surface sheet separately from the bulk current that
// pushes the shell. Split the head, then curl both streams back into its lee.
function deflect(p, x, z, v, cell, depth) {
  let wet
  // Only the thin surface outflow carries drifting tips. A strip that
  // has settled in deep water and the school below it feel the bulk flow.
  if (p.breaker) {
    const out = p.breaker.runoff[cell.index]
    if (out && !pocket(p, x, z)) {
      wet = smooth(0, 0.045, depth ?? (waterAt(p, x, z) - surface(x, z, p)))
      const force = 0.41 * Math.min(1, out) * wet
      v.x = clamp(v.x - cell.dx * force, -1.65, 1.65)
      v.z = clamp(v.z - cell.dz * force, -1.65, 1.65)
    }
  }
  for (const e of p.eddies) {
    const dx = (x - e.x) / e.r, dz = (z - e.z) / e.r
    if (dx * dx + dz * dz > 11) continue
    const along = dx * e.u + dz * e.v, side = dx * e.v - dz * e.u
    const flank = Math.abs(side)
    wet ??= smooth(0, 0.045, depth ?? (waterAt(p, x, z) - surface(x, z, p)))
    const push = e.force * wet * (1 - smooth(0.92, 1.97, flank))
    const bow = 1 - smooth(0, 1.32, Math.abs(along + 0.66))
    const lee = 1 - smooth(0, 1.51, Math.abs(along - 1.54))
    const across = push * side * (0.85 * bow - 0.54 * lee)
    const centre = 1 - smooth(0.14, 1.22, flank)
    const forward = push * ((0.37 - 1.29 * centre) * lee + (0.23 - 0.9 * centre) * bow)
    v.x = clamp(v.x + e.u * forward + e.v * across, -1.65, 1.65)
    v.z = clamp(v.z + e.v * forward - e.u * across, -1.65, 1.65)
    v.crest = clamp(v.crest + push * (0.34 * (1 - centre) * (bow + lee) - 0.85 * centre * lee))
  }
  return v
}

export function surfaceCurrent(p, x, z, out = {}) {
  const cell = cellAt(x, z)
  return deflect(p, x, z, sample(p, cell, x, z, out, false), cell)
}

// Pack the same velocities for the surface, soft corals and kelp.
export function writeCurrent(p, bytes) {
  const v = {}
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i]
    // Each texel has a fixed basin and rock survey. Revisit the exact
    // rock/sand boundary only where the sand has actually moved.
    const inlet = p.breaker ? p.level + swashAt(p, c.x, c.z) : p.level
    const level = c.basin < 0 ? inlet : Math.max(inlet, p.retained[c.basin])
    const depth = level - c.h
    const undisturbed = p.sand[i] === 128
    if (undisturbed && depth <= -0.03) {
      v.x = v.z = v.crest = 0
    } else {
      sample(p, c, c.x, c.z, v, false, level)
      if (p.eddies.length || p.breaker?.runoff[i])
        deflect(p, c.x, c.z, v, c, undisturbed ? depth : undefined)
    }
    bytes[i * 4] = Math.round(128 + 76 * v.x)
    bytes[i * 4 + 1] = Math.round(128 + 76 * v.z)
    bytes[i * 4 + 2] = Math.round(255 * v.crest)
    bytes[i * 4 + 3] = p.beach[i]
  }
}
