import { clamp, mix, smooth } from './math.js'

export const WIDTH = 56,
  HEIGHT = 44
export const MAX_WRACK = 18
// R8, neutral at 128. A grain moves between neighbouring sand cells.
// Even repeated breakers can only shift the loose top two millimetres.
export const GRAIN = 0.0002
const limit = 100

function move(p, from, to, grains) {
  const sand = p.sand
  const n = Math.min(grains, sand[from] - (128 - limit), 128 + limit - sand[to])
  if (n <= 0) return
  sand[from] -= n
  sand[to] += n
  p.sandTick = p.tick
}

function levelSand(p, cells, i, j) {
  if (!cells[j]?.sand || p.level - cells[j].h < 0.24) return
  const difference = p.sand[i] - p.sand[j]
  if (difference > 1) move(p, i, j, 1)
  if (difference < -1) move(p, j, i, 1)
}

// Follow the least obstructed path from the inlet. A cell in the lee of
// a rock gets the crest later, or stays dry if the intervening sill is high.
export function traceShore(cells, travel, normalZ) {
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i],
      j = i - WIDTH
    const straight = cells[j]?.sill ?? -1
    const left = i % WIDTH ? cells[j - 1]?.sill : undefined
    const right = (i + 1) % WIDTH ? cells[j + 1]?.sill : undefined
    const pass = Math.min(straight, (left ?? 4) + 0.018, (right ?? 4) + 0.018)
    c.sill = Math.max(c.h, pass)
    const turn = smooth(0, 0.46, straight - pass)
    const channel = Math.sin(8.1 * c.x - 4.26 * c.z + Math.sin(c.z * 4.2 + c.x))
    c.gully = smooth(-0.7, 1, channel) * (1 - turn)
    c.arrival = (6.5 + normalZ * c.z + c.x * 0.42 + 0.055 * c.x ** 2) / travel + turn * 0.36
    // The same upstream sill that deflects the crest makes a pocket for
    // stranded wrack and fine sediment as water leaves the beach.
    c.lee = smooth(0.04, 0.46, straight - c.h) * (1 - smooth(0.02, 0.42, c.sill - c.h))
    c.shear = turn * Math.sign((left ?? 4) - (right ?? 4))
    c.index = i
  }
}

// Keep the immutable rock survey shared across pools. Only the active
// breaker needs a new spill path when a ridge builds up or gives way.
function spillPath(p, cells) {
  const path = (p.breaker.path ??= new Float32Array(cells.length))
  for (let i = 0; i < cells.length; i++) {
    const j = i - WIDTH
    const pass = j < 0 ? -1 : Math.min(path[j],
      i % WIDTH ? path[j - 1] + 0.018 : 4, (i + 1) % WIDTH ? path[j + 1] + 0.018 : 4)
    path[i] = Math.max(cells[i].h + (p.sand[i] - 128) * GRAIN, pass)
  }
}

// Sand entrained at the shoulders of an exposed whorl settles in the
// sheltered water just behind it. Use the actual, moving wake, not yaw.
function leeBanks(p, cells) {
  for (const e of p.eddies) {
    const n = Math.round(e.force * 12 * smooth(0.245, 0.365, p.breaker.height * Math.sqrt(e.force)))
    if (!n) continue
    for (const side of [-1, 1]) {
      const x = e.x + (0.76 * e.u + side * e.v) * e.r
      const z = e.z + (0.76 * e.v - side * e.u) * e.r
      const col = Math.floor(x * 5 + WIDTH / 2), row = Math.floor(z * 5 + HEIGHT / 2)
      if (col < 1 || row < 1 || col >= WIDTH - 1 || row >= HEIGHT - 1) continue
      const from = row * WIDTH + col
      const to = from + Math.round(0.55 * e.u - 0.73 * side * e.v) + WIDTH * Math.round(0.55 * e.v + 0.73 * side * e.u)
      if (cells[from].sand && cells[to].sand && p.swash[4 * from] && p.swash[4 * to])
        move(p, from, to, n)
    }
  }
}

// Ten samples per second are enough to retain the drainage pattern after
// the moving sheet is gone. Store it in the unused current texture channel.
export function drainShore(p, cells, waterAt) {
  const wave = p.breaker
  if (wave) wave.runoff.fill(0)
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i]
    if (!c.sand) continue
    const depth = p.level - c.h - (p.sand[i] - 128) * GRAIN
    // A deep flood softens sharp edges one grain at a time.
    if (depth > 0.24 && p.sand[i] !== 128) {
      if (i % WIDTH) levelSand(p, cells, i, i - 1)
      if ((i + 1) % WIDTH) levelSand(p, cells, i, i + 1)
      levelSand(p, cells, i, i - WIDTH)
      levelSand(p, cells, i, i + WIDTH)
    }
    if (c.h < -0.06 || c.h > 1.65) continue
    const back = p.swash?.[i * 4 + 2] ?? 0
    if (depth > 0.24) {
      if (p.beach[i]) p.beach[i]--
      continue
    }
    if (wave && (back || p.swash[i * 4 + 3]) && i >= WIDTH && i % WIDTH && (i + 1) % WIDTH) {
      const flank = i - WIDTH + (c.dx > 0 ? -1 : 1)
      const j = cells[flank].gully < cells[i - WIDTH].gully ? flank : i - WIDTH
      // Water spilling over a bank carries its crest inland. Backwash cuts
      // the faster channels and drops their load on the slower shoulder.
      const foam = p.swash[i * 4 + 3]
      if (foam && p.sand[i] > 128 && cells[i + WIDTH]?.sand && p.swash[(i + WIDTH) * 4])
        move(p, i, i + WIDTH, Math.min(p.sand[i] - 128, Math.round(foam / 21)))
      if (back && cells[j].sand && cells[j].h < c.h + 0.03) {
        // Even a weak sheet sorts the fines below. Cutting into packed
        // grains takes appreciable return flow as well as enough head.
        const scour = smooth(0.195, 0.288, wave.height * back / 255)
        move(p, i, j, Math.round(scour * back / 20 * Math.max(0, c.gully - cells[j].gully)))
      }
    }
    if (!back && (p.trend >= 0 || depth < 0 || depth > 0.09)) continue
    const runoff = back ? back / 19 : 0.83
    const deposit = runoff * (0.36 + 1.2 * c.gully + 2.7 * c.lee)
    p.beach[i] = Math.min(255, p.beach[i] + Math.round(deposit))
  }
  if (wave) {
    leeBanks(p, cells)
    // Drain towards the inlet. Carry the pulse out into the deeper
    // channel, losing speed at every row and stopping at exposed rock.
    for (let i = cells.length - 1; i >= WIDTH; i--) {
      if (!wave.runoff[i] && !p.swash[4 * i + 2]) continue
      const c = cells[i]
      const head = p.swash[4 * i] / 510
      if (c.h + (p.sand[i] - 128) * GRAIN >= p.level + head) {
        wave.runoff[i] = 0
        continue
      }
      const cut = Math.max(0, 128 - p.sand[i]) / limit
      const fines = p.beach[i] / 255
      const out = Math.min(1, wave.runoff[i] + p.swash[4 * i + 2] / 255 * (0.1 + 0.7 * cut + 0.14 * fines))
      if (!out) continue
      const j = i - WIDTH
      const side = i % WIDTH ? clamp(0.34 + 8 * (cells[j].h - cells[j - 1].h + GRAIN * (p.sand[j] - p.sand[j - 1])), 0, 0.88) : 0
      wave.runoff[j] += out * (1 - side) * 0.87
      if (side) wave.runoff[j - 1] += out * side * 0.87
    }
  }
  // Old wrack is scenery. A newly torn edible tip keeps its own food slot.
  // A new flood lifts the old wrack. A receding sheet leaves a few pieces.
  for (let i = p.castUp.length - 1; i >= 0; i--) {
    const f = p.castUp[i]
    f.y = f.floor + reliefAt(p, f.x, f.z)
    const rise = waterAt(p, f.x, f.z) - f.y
    f.lift = clamp(rise / 0.19)
    if (rise > 0.19) p.castUp.splice(i, 1)
  }
  if (p.castUp.length >= MAX_WRACK || (p.trend >= 0 && !p.breaker)) return
  const start = (p.tick / 6 * 743 + p.seed * 337) % cells.length
  for (let j = 0; j < 12; j++) {
    const index = (start + j * 71) % cells.length
    const c = cells[index]
    if (!c.sand || c.lee < 0.13 || c.h < 0.09 || c.h > 1.15) continue
    const level = waterAt(p, c.x, c.z)
    const floor = c.h + (p.sand[index] - 128) * GRAIN
    if (Math.abs(level - floor) > 0.034 || (p.trend >= 0 && !p.swash?.[index * 4 + 2])) continue
    if (p.castUp.some((f) => Math.abs(f.x - c.x) + Math.abs(f.z - c.z) < 0.35)) continue
    if (p.food.some((f) => f.bites && f.torn?.stranded != null && Math.abs(f.x - c.x) + Math.abs(f.z - c.z) < 0.35)) continue
    p.castUp.push({ x: c.x, y: floor + 0.006, floor: c.h + 0.006, z: c.z, yaw: Math.atan2(c.dz, -c.dx), size: 0.24 + 0.22 * c.gully, lift: 0 })
    break
  }
}

// RGBA8 holds half-unit head, damp sand, draining water and broken foam.
// These very same samples are uploaded for the water and sand shaders.
export function updateSwash(p, cells) {
  const wave = p.breaker
  const fade = p.tick % 4 === 0
  if (!wave) {
    const map = p.swash
    if (!map || !fade) return
    // After the last sheet, only the wet stain needs to fade.
    let left = false
    for (let k = 0; k < map.length; k += 4) {
      map[k] = map[k + 2] = map[k + 3] = 0
      if (map[k + 1]) map[k + 1]--
      if (map[k + 1]) left = true
    }
    if (!left) p.swash = null
    return
  }
  const map = (p.swash ??= new Uint8Array(cells.length * 4))
  if (p.sandTick && (!wave.path || p.sandTick === p.tick - 1)) spillPath(p, cells)
  const { path, height, start } = wave
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i],
      k = 4 * i
    if (fade && map[k + 1]) map[k + 1]--
    const relief = (p.sand[i] - 128) * GRAIN
    const bank = c.h + relief - p.level
    const sill = path ? path[i] : c.sill
    if (bank <= -0.14 || sill >= p.level + height) {
      map[k] = map[k + 2] = map[k + 3] = 0
      continue
    }
    const t = p.time - start - c.arrival - Math.max(0, bank) * 0.58 + 0.063 * c.gully - 5 * relief
    const load = height * clamp(0.83 + 0.17 * c.gully - 4 * relief)
    const reach = smooth(-0.14, 0.018, bank) * smooth(-0.025, 0.045, p.level + load - sill)
    const retreat = smooth(0.12, 1.43 + 0.8 * c.gully, t)
    const head = reach * load * smooth(-0.38, 0, t) * (1 - retreat)
    const sheet = smooth(0, 0.054, head - bank) * reach
    const back = sheet * smooth(0.16, 0.68, t) * (1 - retreat) * (0.52 + 0.48 * c.gully)
    const foam = sheet * (1 - smooth(0.02, 0.72, t))
    if (head > 0.01 && head > bank) map[k + 1] = 255
    map[k] = Math.round(510 * head)
    map[k + 2] = Math.round(255 * back)
    map[k + 3] = Math.round(255 * foam)
  }
}

// Match LINEAR sampling at texel centres, including clamped borders.
export function swashAt(p, x, z, channel = 0) {
  return p.swash ? sample(p.swash, x, z, 4, channel) / (channel ? 255 : 510) : 0
}

export function reliefAt(p, x, z) {
  return p.sandTick ? (sample(p.sand, x, z, 1, 0) - 128) * GRAIN : 0
}

function sample(data, x, z, stride, channel) {
  const u = clamp(x * 5 + (WIDTH - 1) / 2, 0, WIDTH - 1)
  const v = clamp(z * 5 + (HEIGHT - 1) / 2, 0, HEIGHT - 1)
  const i = Math.min(WIDTH - 2, Math.floor(u)),
    j = Math.min(HEIGHT - 2, Math.floor(v))
  const k = (j * WIDTH + i) * stride + channel,
    l = k + WIDTH * stride
  return mix(mix(data[k], data[k + stride], u - i), mix(data[l], data[l + stride], u - i), v - j)
}
