import { mix, noise, randomStream, smooth, TAU } from './math.js'
import { reliefAt, swashAt } from './swash.js'

export const RIPPLE_SPEED = 1.36

// Sand hollows and their lowest lip. Local coordinates also delimit the
// retained water in the renderer and the pointer hit test.
export const basins = [
  { x: 0.35, z: 2.36, w: 0.93, d: 0.61, lip: 0.59, seep: 0.00028 },
  { x: 2.39, z: -0.14, w: 0.71, d: 0.48, lip: 0.446, seep: 0.00148 },
  { x: -1.33, z: 1.58, w: 0.56, d: 0.42, lip: 0.29, seep: 0.00055 },
]

const radius2 = (b, x, z) => ((x - b.x) / b.w) ** 2 + ((z - b.z) / b.d) ** 2
export const hollowAt = (x, z) => basins.find((b) => radius2(b, x, z) < 1)
export const highestLip = Math.max(...basins.map((b) => b.lip))

// A wet margin offers cover to a forager even after the water itself
// recedes. Match the feathered edge of the sand shader. Once connected
// to the sea the patch has no advantage over the surrounding sand.
export function dampRefuge(p, x, z, height) {
  if (p.level >= highestLip) return 0
  for (let i = 0; i < basins.length; i++) {
    const r2 = radius2(basins[i], x, z)
    if (r2 >= 1.6) continue
    const bank = (1 - smooth(0.65, 1.6, r2)) * smooth(0, 0.085, p.retained[i] - p.level)
    const wet = 1 - smooth(-0.06, 0.084, height - p.banks[i])
    return bank * wet * (0.57 + 0.43 * smooth(0, 0.076, p.retained[i] - height))
  }
  return 0
}

export function waterAt(p, x, z) {
  const level = p.breaker ? p.level + swashAt(p, x, z) : p.level
  if (level < highestLip) {
    for (let i = 0; i < basins.length; i++) {
      if (p.retained[i] > level && radius2(basins[i], x, z) < 1) return p.retained[i]
    }
  }
  return level
}

// Zero denotes the open pool. A wave can reconnect an otherwise
// isolated basin as soon as the sheet covers its retained water.
export function pocket(p, x, z) {
  if (p.level >= highestLip) return 0
  const level = p.breaker ? p.level + swashAt(p, x, z) : p.level
  for (let i = 0; i < basins.length; i++)
    if (p.retained[i] > level && radius2(basins[i], x, z) < 1) return i + 1
  return 0
}

// Trace a single crest only when it reaches the animal. Two points at
// the same water level may still be separated by an exposed ridge.
export function waterPath(p, from, to) {
  if (pocket(p, from.x, from.z) !== pocket(p, to.x, to.z)) return false
  const steps = Math.max(1, Math.ceil(Math.hypot(from.x - to.x, from.z - to.z) / 0.135))
  for (let i = 1; i <= steps; i++) {
    const x = mix(from.x, to.x, i / steps), z = mix(from.z, to.z, i / steps)
    if (surface(x, z, p) >= waterAt(p, x, z)) return false
  }
  return true
}

// One world unit is 10 cm. The gully to the north-west holds water at low tide.
export function bed(x, z, p) {
  const shelf = x * 0.61 + z * 0.86 + Math.sin(z * 1.4 + x * 0.6) * 0.33
  const dune = Math.sin(z * 10.4 + x * 3.1 + 2 * Math.sin(x * 1.6 + z)) * 0.014
  const height =
    -0.85 +
    1.38 * smooth(-4.7, 1.4, shelf) +
    0.61 * smooth(1, 4.6, shelf) +
    (noise(x * 0.79 + 7, z * 0.74 + 3) - 0.5) * 0.19 +
    (noise(x * 2.6, z * 2.6) - 0.5) * 0.061 +
    dune
  for (const b of basins) {
    if (Math.abs(x - b.x) >= b.w || Math.abs(z - b.z) >= b.d) continue
    const r2 = radius2(b, x, z)
    if (r2 >= 1) continue
    const shape = r2 + 0.087 * Math.sin(12 * z + 5 * x) + 0.16 * (noise(6 * x, 5 * z) - 0.5)
    const bowl = b.lip + (0.265 * shape - 0.137) * b.w + dune
    return mix(Math.min(bowl, height), height, smooth(0.55, 1, r2)) + (p ? reliefAt(p, x, z) : 0)
  }
  return height + (p ? reliefAt(p, x, z) : 0)
}

// The same footprints are used by the mesh builder, the walkers and the fish.
const outcrops = [
  [-6.3, -3.5, 2.5, 2.1, 3.4],
  [-4.74, -4.65, 1.55, 1.68, 3.4],
  [-3.44, -3.7, 1.24, 0.96, 2.19],
  [-4.75, -2.12, 1.23, 1.76, 2.54],
  [-6.28, -0.51, 2.05, 1.68, 2.87],
  [-4.72, 0.3, 1.14, 0.92, 1.95],
  [-5.92, 1.56, 1.65, 1.2, 2.37],
  [-5.1, 2.72, 1.41, 1.65, 1.39],
  [-3.71, 3.45, 1.65, 1.12, 1.59],
  [-2.31, 4.21, 1.39, 1.16, 1.26],
  [-0.49, 4.79, 2.1, 0.99, 1.03],
  [2.35, 4.94, 1.9, 1.43, 1.25],
  [3.82, 3.86, 1.16, 1.31, 0.91],
  [5.48, 3.3, 1.62, 1.51, 1.29],
  [6.02, 1.42, 1.21, 1.36, 1.19],
  [5.51, -0.04, 1.9, 1.36, 1.69],
  [4.55, -1.43, 1.48, 1.6, 2.46],
  [3.07, -2.42, 1.3, 1.09, 1.7],
  [4.56, -3.66, 2.04, 1.76, 2.8],
  [6.97, -3.78, 1.94, 2.2, 3.15],
  [2.44, -4.06, 1.29, 1.22, 2.74],
  [1.31, -4.8, 1.44, 1.08, 1.9],
  [-1.8, -5.85, 1.64, 1.06, 1.65],
  [-2.94, 1.17, 0.76, 0.55, 0.84],
  [-2.47, 1.72, 0.51, 0.43, 0.68],
  [-3.55, 0.91, 0.5, 0.51, 1.17],
  [2.69, -1.34, 0.55, 0.52, 1.11],
  [1.86, -2.55, 0.54, 0.57, 1.43],
  [3.89, -0.18, 0.74, 0.68, 1.05],
  [-2.49, -3.29, 0.54, 0.45, 1.23],
  [0.87, 3.93, 0.89, 0.52, 0.68],
  [-1.64, 3.14, 0.59, 0.56, 0.54],
]

const rand = randomStream(428)
for (let i = 0; i < 54; i++) {
  const a = (TAU * (i + rand())) / 54,
    r = 1 + rand() * 0.47
  outcrops.push([Math.sin(a) * 8.5 * r, Math.cos(a) * 6.8 * r, 1.5 + rand(), 1 + rand(), 1.1 + rand() * 1.6])
}
export const rocks = outcrops.map(([x, z, w, d, h], id) => ({
  id,
  x,
  z,
  w,
  d,
  h,
  y: bed(x, z),
  seed: rand() * 100,
}))

export function rockRadius(r, a) {
  const x = Math.cos(a),
    z = Math.sin(a)
  return (
    0.92 +
    Math.sin(3 * a + r.seed) * 0.074 +
    Math.sin(5 * a + r.seed * 3) * 0.043 +
    noise(8 * x + r.seed, 8 * z) * 0.08
  )
}

// Height on a weathered, broken rock cap. The radial mesh also extends below the substrate.
export function rockHeight(r, x, z, radius) {
  const u = (x - r.x) / r.w,
    v = (z - r.z) / r.d
  const f = radius ?? Math.hypot(u, v) / rockRadius(r, Math.atan2(v, u))
  const a = x * 1.28 + z * 0.93 + r.seed,
    b = z * 1.1 - x * 0.78
  const stratum = noise(a * 2.2, b * 2.72)
  return (
    r.y +
    r.h *
      (Math.pow(Math.max(0, 1 - f ** 2.6), 0.48) +
        0.3 * (noise(a, b) - 0.52) +
        0.096 * (stratum - 0.5) +
        0.048 * (noise(a * 8, b * 9) - 0.5) -
        0.061 * smooth(0.53, 0.62, stratum) -
        0.08 * Math.sin(u * 2.3 + v * 0.66 + r.seed))
  )
}

// The rock outlines never move. For each square keep every rock that
// could touch it, including the largest walking clearance. The final
// height and collision tests still use the exact coordinates and radius.
const reach = 0.8
const cells = Array.from({ length: 12 * 12 }, (_, i) => {
  const x = (i % 12) - 5.5,
    z = Math.floor(i / 12) - 5.5
  return rocks.filter(
    (r) => Math.abs(x - r.x) <= 0.5 + 1.15 * r.w + reach && Math.abs(z - r.z) <= 0.5 + 1.15 * r.d + reach,
  )
})

function nearby(x, z) {
  if (x < -6 || x >= 6 || z < -6 || z >= 6) return rocks
  return cells[6 + Math.floor(x) + 12 * (6 + Math.floor(z))]
}

export function surface(x, z, p) {
  let y = bed(x, z, p)
  for (const r of nearby(x, z)) {
    if (Math.abs(x - r.x) > r.w * 1.15 || Math.abs(z - r.z) > r.d * 1.15) continue
    const u = (x - r.x) / r.w,
      v = (z - r.z) / r.d
    const f = Math.hypot(u, v) / rockRadius(r, Math.atan2(v, u))
    if (f <= 1) y = Math.max(y, rockHeight(r, x, z, f))
  }
  return y
}

export function clearOfRocks(x, z, margin, from) {
  for (const r of margin > reach ? rocks : nearby(x, z)) {
    if (Math.abs(x - r.x) > r.w * 1.1 + margin || Math.abs(z - r.z) > r.d * 1.1 + margin) continue
    const w = r.w * 1.065 + margin,
      d = r.d * 1.065 + margin
    const radius = ((x - r.x) / w) ** 2 + ((z - r.z) / d) ** 2
    if (radius >= 1) continue
    // A transfer can end within the walking margin. Allow steps that
    // increase clearance from every ledge still within reach.
    if (!from || radius <= ((from.x - r.x) / w) ** 2 + ((from.z - r.z) / d) ** 2) return false
  }
  return true
}
