import { Color, Group } from 'three'
import { bed, rocks, rockHeight, rockRadius } from '../sim/habitat.js'
import { noise, randomStream, smooth, TAU } from '../sim/math.js'
import { Patch } from './geometry.js'

function shoreDistance(x, z) {
  let dist = 10
  for (const r of rocks) {
    if (Math.abs(x - r.x) > r.w + 2.1 || Math.abs(z - r.z) > r.d + 2.1) continue
    const u = (x - r.x) / r.w,
      v = (z - r.z) / r.d
    dist = Math.min(dist, (Math.sqrt(u * u + v * v) - 1) * Math.min(r.w, r.d))
  }
  return dist
}

function sand(mat) {
  const patch = new Patch()
  const c = new Color()
  // Stretch only the outermost rings of sand, beyond the rocks, for grazing views.
  const coord = (u) => (u - 0.5) * (12 + 53 * Math.abs(u - 0.5) ** 3.6 + 60 * (2 * u - 1) ** 18)
  patch.grid(248, 224, (u, v) => {
    const x = coord(u) * 1.47,
      z = coord(v) * 1.42
    const openness = smooth(-0.25, 0.78, shoreDistance(x, z))
    patch.add(x, bed(x, z), z, c.setRGB(0.06 + 0.94 * openness, 1, 1), u, v)
  })
  const ground = patch.mesh(mat.sand)
  ground.layers.set(1) // Receives shadows, below all casters.
  return ground
}

function shoals(mat) {
  const patch = new Patch(),
    c = new Color()
  const rng = randomStream(22)
  for (const r of rocks) {
    const near = r.id < 32,
      w = near ? Math.round(35 + 18 * r.w) : 20,
      depth = near ? 34 : 10
    const warmth = rng(),
      moss = rng()
    patch.grid(
      w,
      depth,
      (u, v, i, j) => {
        const a = u * TAU
        const f = Math.sin(Math.min(1, j / (depth - 2)) * Math.PI * 0.5)
        const t = f * rockRadius(r, a) * (j > depth - 2 ? 0.93 : 1)
        const x = r.x + Math.cos(a) * r.w * t
        const z = r.z + Math.sin(a) * r.d * t
        const y = j > depth - 2 ? r.y - (j === depth ? 1.9 : 0.54) : rockHeight(r, x, z, f)
        const ao = 0.16 + 0.84 * smooth(-0.07, 0.64, (y - bed(x, z)) / Math.min(1, r.h))
        patch.add(x, y, z, c.setRGB(moss, ao, warmth), u, v)
      },
      true,
    )
  }
  return patch.mesh(mat.basalt)
}

function shingle(mat) {
  const rng = randomStream(7801)
  const patch = new Patch()
  const swatches = [
    0xa49a83, 0x715d4e, 0xc2ae8e, 0x665f54, 0xe4dcc6, 0x545051, 0x635044, 0x483d36, 0x655946, 0xab8267, 0x9d8b76,
  ]
  for (let i = 0; i < 9000; i++) {
    const x = (rng() - 0.5) * 15.7,
      z = (rng() - 0.5) * 10.5
    const dist = shoreDistance(x, z)
    if (dist < -0.13) continue
    const cluster = noise(x * 1.9, z * 1.9)
    if (rng() > 0.08 + 0.48 * (1 - smooth(0, 1, dist)) + 0.51 * smooth(0.47, 0.91, cluster)) continue
    const r = 0.008 + (0.045 + 0.138 * (1 - smooth(0.0, 0.52, dist))) * rng() ** 3.1
    const h = (0.4 + 0.47 * rng()) * r
    const y = bed(x, z) + h * 0.1
    const tint = swatches[Math.floor(rng() * swatches.length)]
    patch.oval(
      x,
      y,
      z,
      r,
      h,
      r * (0.5 + rng() * 0.46),
      tint,
      r > 0.083 ? 10 : 6,
      r > 0.083 ? 6 : 4,
      rng() * Math.PI,
      rng() * 0.65,
    )
  }
  const stones = patch.mesh(mat.wet)
  stones.name = 'shingle'
  return stones
}

export function createShore(mat) {
  const group = new Group()
  group.add(sand(mat), shoals(mat), shingle(mat))
  return group
}
