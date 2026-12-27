import { clamp, mix, smooth } from './math.js'

export const WIDTH = 56,
  HEIGHT = 44
export const MAX_WRACK = 18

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
  }
}

// Ten samples per second are enough to retain the drainage pattern after
// the moving sheet is gone. Store it in the unused current texture channel.
export function drainShore(p, cells, waterAt) {
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i]
    if (!c.sand || c.h < -0.06 || c.h > 1.65) continue
    const depth = p.level - c.h
    const back = p.swash?.[i * 4 + 2] ?? 0
    if (depth > 0.24) {
      if (p.beach[i]) p.beach[i]--
      continue
    }
    if (!back && (p.trend >= 0 || depth < 0 || depth > 0.09)) continue
    const runoff = back ? back / 19 : 0.83
    const deposit = runoff * (0.36 + 1.2 * c.gully + 2.7 * c.lee)
    p.beach[i] = Math.min(255, p.beach[i] + Math.round(deposit))
  }
  // Old wrack is scenery. A newly torn edible tip keeps its own food slot.
  // A new flood lifts the old wrack. A receding sheet leaves a few pieces.
  for (let i = p.castUp.length - 1; i >= 0; i--) {
    const f = p.castUp[i]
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
    if (Math.abs(level - c.h) > 0.034 || (p.trend >= 0 && !p.swash?.[index * 4 + 2])) continue
    if (p.castUp.some((f) => Math.abs(f.x - c.x) + Math.abs(f.z - c.z) < 0.35)) continue
    if (p.food.some((f) => f.bites && f.torn?.stranded != null && Math.abs(f.x - c.x) + Math.abs(f.z - c.z) < 0.35)) continue
    p.castUp.push({ x: c.x, y: c.h + 0.006, z: c.z, yaw: Math.atan2(c.dz, -c.dx), size: 0.24 + 0.22 * c.gully, lift: 0 })
    break
  }
}

// RGBA8 holds half-unit head, damp sand, draining water and broken foam.
// These very same samples are uploaded for the water and sand shaders.
export function updateSwash(p, cells) {
  const wave = p.breaker
  if (!wave && !p.swash) return
  const fade = p.tick % 4 === 0
  if (!wave && !fade) return
  const map = (p.swash ??= new Uint8Array(cells.length * 4))
  let left = false
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i],
      k = 4 * i
    let head = 0,
      back = 0,
      foam = 0
    const bank = c.h - p.level
    if (wave && bank > -0.14 && c.sill < p.level + wave.height) {
      const t = p.time - wave.start - c.arrival - Math.max(0, bank) * 0.58 + 0.063 * c.gully
      const load = wave.height * (0.83 + 0.17 * c.gully)
      const reach = smooth(-0.14, 0.018, bank) * smooth(-0.025, 0.045, p.level + load - c.sill)
      const retreat = smooth(0.12, 1.43 + 0.8 * c.gully, t)
      head = reach * load * smooth(-0.38, 0, t) * (1 - retreat)
      const sheet = smooth(0, 0.054, head - bank) * reach
      back = sheet * smooth(0.16, 0.68, t) * (1 - retreat) * (0.52 + 0.48 * c.gully)
      foam = sheet * (1 - smooth(0.02, 0.72, t))
    }
    if (fade && map[k + 1]) map[k + 1]--
    if (head > 0.01 && head > bank) map[k + 1] = 255
    map[k] = Math.round(510 * head)
    map[k + 2] = Math.round(255 * back)
    map[k + 3] = Math.round(255 * foam)
    if (map[k] || map[k + 1]) left = true
  }
  if (!wave && !left) p.swash = null
}

// Match LINEAR sampling at texel centres, including clamped borders.
export function swashAt(p, x, z, channel = 0) {
  const data = p.swash
  if (!data) return 0
  const u = clamp(x * 5 + (WIDTH - 1) / 2, 0, WIDTH - 1)
  const v = clamp(z * 5 + (HEIGHT - 1) / 2, 0, HEIGHT - 1)
  const i = Math.min(WIDTH - 2, Math.floor(u)),
    j = Math.min(HEIGHT - 2, Math.floor(v))
  const k = (j * WIDTH + i) * 4 + channel,
    l = k + WIDTH * 4
  return mix(mix(data[k], data[k + 4], u - i), mix(data[l], data[l + 4], u - i), v - j) / (channel ? 255 : 510)
}
