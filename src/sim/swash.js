import { clamp, mix, smooth } from './math.js'

export const WIDTH = 56,
  HEIGHT = 44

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
