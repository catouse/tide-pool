import { Color, Group, Vector3 } from 'three'
import { bed, surface, rocks, rockRadius, rockHeight } from '../sim/habitat.js'
import { clamp, mix, randomStream, smooth, TAU } from '../sim/math.js'
import { Patch } from './geometry.js'
import { sites } from '../sim/grazing.js'

const pick = (values, random) => values[Math.floor(random() * values.length)]

// Sample one footprint around the route. The tube feet bridge fine cracks
// instead of stepping straight down a discontinuous rock edge.
function foothold(x, z) {
  const heights = Float32Array.from({ length: 41 * 41 }, (_, i) =>
    surface(x + ((i % 41) - 20) / 20, z + (Math.floor(i / 41) - 20) / 20),
  )
  return (px, pz) => {
    const u = 20 + 20 * (px - x),
      v = 20 + 20 * (pz - z)
    const i = Math.floor(u) + 41 * Math.floor(v)
    return mix(mix(heights[i], heights[i + 1], u % 1), mix(heights[i + 41], heights[i + 42], u % 1), v % 1)
  }
}

// A sea star is a continuous five-lobed disc, draped over the local relief.
// The arms have unequal lengths, curled tips and a line of pale ossicles.
function seaStar(p, x, z, size, rotation, palette, random, [dx, dz, duration]) {
  const [orange, rust, cream] = palette
  const footholdAt = foothold(x, z)
  const base = footholdAt(x, z)
  const anchors = []
  const lobes = Array.from({ length: 5 }, () => [0.87 + random() * 0.19, random() * 0.4 - 0.2])
  function at(u, v) {
    const phase = u * 5,
      k = Math.round(phase),
      t = phase - k
    const [radius, bend] = lobes[k % 5]
    const length = 0.316 + (radius - 0.316) / (1 + Math.pow(Math.abs(t) * 5.65, 2.1))
    const d = length * size * v
    const a = u * TAU + rotation + bend * v * v * length
    const height =
      (0.044 + 0.154 * (1 - v ** 2.3) ** 0.67 + 0.034 * Math.cos(t * TAU) * v) *
      (v < 0.96 ? 1 : 1 - (v - 0.96) * 32)
    const px = x + Math.cos(a) * d,
      pz = z + Math.sin(a) * d
    const ground = clamp(footholdAt(px, pz), base - d * 0.57, base + d * 0.97)
    anchors.push({ start: p.p.length, px, pz, ground, a, d, flex: v * v })
    return [px, ground + size * height, pz]
  }
  p.grid(
    110,
    13,
    (u, v) => {
      const [px, py, pz] = at(u, v)
      p.add(px, py, pz, v > 0.86 ? rust : orange, u, v, 0.65 + 0.43 * random())
    },
    true,
  )
  for (let i = 0; i < 5; i++) {
    for (let row = -2; row <= 2; row++) {
      const n = row === 0 ? 13 : 10
      for (let j = 0; j < n; j++) {
        const d = (j + 0.55 + random() * 0.42) / n,
          v = 0.1 + 0.81 * d
        const [px, py, pz] = at((i + row * 0.068 * (1 - d * 0.71)) / 5, v)
        const w = size * (0.012 + random() * 0.014) * (row === 0 ? 1.3 : 0.87)
        p.oval(px, py, pz, w, w * 0.76, w, j % 3 === 0 || row === 0 ? cream : orange, 5, 3)
      }
    }
  }
  const end = p.p.length
  // Bend the rays against the relief. Each plate rides its own patch of
  // skin, including when a replay seeks backwards through a tide.
  return (time, rest, out) => {
    const phase = (Math.PI * time) / duration
    const travel = (1 - Math.cos(phase)) * 0.5
    const side = 0.22 * Math.sin(phase)
    const cx = x + dx * travel - dz * side,
      cz = z + dz * travel + dx * side
    const h = footholdAt(cx, cz)
    for (let i = 0; i < anchors.length; i++) {
      const { start, px, pz, ground, a, d, flex } = anchors[i]
      const bend = travel * (0.23 + 0.16 * flex * Math.sin(3 * phase + 2 * a))
      const qx = cx + d * Math.cos(a + bend),
        qz = cz + d * Math.sin(a + bend)
      const lift = clamp(footholdAt(qx, qz), h - d * 0.57, h + d * 0.97) - ground
      const stop = anchors[i + 1]?.start ?? end
      for (let j = start; j < stop; j += 3) {
        out[j] = rest[j] + (qx - px)
        out[j + 1] = rest[j + 1] + lift
        out[j + 2] = rest[j + 2] + (qz - pz)
      }
    }
  }
}

export const urchins = [
  [-3.5, -1.28, 0.34],
  [-3.41, -0.97, 0.24],
  [-1.93, -2.95, 0.22],
  [1.71, -1.86, 0.31],
  [2.24, -1.36, 0.21],
  [-2.98, 1.83, 0.35],
  [-3.63, 0.53, 0.29],
  [3.18, -0.86, 0.25],
  [3.74, 2.04, 0.22],
].map(([x, z, r]) => [x, surface(x, z) + r * 0.16, z, r])

// Project a passing shoal onto the crowns using the light that renders the
// shadows. A glancing shadow only recruits the spines on that side.
export function shadeSpines(p, sun, shade) {
  shade.fill(0)
  if (!p.day) return
  for (let i = 0; i < urchins.length; i++) {
    const [x, y, z, r] = urchins[i]
    for (const f of p.fish) {
      const height = f.y - y - r * 0.5
      if (height <= 0) continue
      const dx = f.x - x - (sun.x / sun.y) * height
      const dz = f.z - z - (sun.z / sun.y) * height
      const reach = r + f.size * 0.21
      const d2 = dx * dx + dz * dz
      if (d2 >= reach * reach) continue
      const strength = p.day * smooth(0, 0.2, height) * (1 - smooth(0, reach * reach, d2))
      shade[i * 3] += (dx / reach) * strength
      shade[i * 3 + 1] += (dz / reach) * strength
      shade[i * 3 + 2] += strength
    }
  }
}

function urchin(p, index, random) {
  const [x, origin, z, r] = urchins[index]
  const hues = [0x301831, 0x412047, 0x301732, 0x16111e, 0x51264c]
  p.oval(x, origin + 0.03 * r, z, 0.56 * r, 0.49 * r, 0.56 * r, 0x170e22, 14, 9)
  const first = p.uv.length
  for (let i = 0; i < 255; i++) {
    const a = i * 2.4,
      t = random() * 1.66,
      w = 0.7 + random() * 0.47
    const dx = Math.cos(a) * Math.sin(t) * r,
      dy = Math.cos(t) * r,
      dz = Math.sin(a) * Math.sin(t) * r
    const c = pick(hues, random)
    p.tube(
      [
        [x + 0.34 * dx, origin + 0.35 * dy, z + 0.34 * dz, r * 0.042, 0x17091b],
        [x + 0.66 * dx, origin + 0.66 * dy, z + 0.66 * dz, r * 0.023, c],
        [x + w * dx, origin + w * dy, z + w * dz, r * 0.002, i % 8 ? 0x8c5c86 : 0xac8c83],
      ],
      5,
    )
  }
  // Reserve [0, 1) for the rigid body. V is zero at each spine's pivot.
  for (let k = first; k < p.uv.length; k += 2) p.uv[k] = index + 1
}

function shellBed(p, random) {
  const colors = [0xb4a68e, 0xd5c9ae, 0xb9b09b, 0xc2b495, 0xa59b87, 0xc8c3a9]
  const up = new Vector3(),
    tangent = new Vector3(),
    across = new Vector3()
  for (const rock of rocks.slice(0, 32)) {
    if (rock.h < 0.7) continue
    for (let k = 0; k < 4; k++) {
      const a = TAU * random(),
        frac = 0.45 + 0.49 * random()
      const count = 4 + Math.floor(random() * 22)
      const radius = rockRadius(rock, a) * frac
      const x = rock.x + rock.w * radius * Math.cos(a),
        z = rock.z + rock.d * radius * Math.sin(a)
      const hasMussels = k === 2 && rock.h > 1
      for (let j = 0; j < count; j++) {
        const spread = 0.41 * Math.sqrt(random())
        const px = x + spread * Math.cos(j * 2.4),
          pz = z + spread * Math.sin(j * 2.4)
        const y = surface(px, pz)
        if (y < bed(px, pz) + 0.13 || y > 2.23) continue
        const w = (0.027 + 0.058 * random()) * (hasMussels ? 1.3 : 0.68)
        const tint = pick(colors, random)
        // Sample before thinning so mussels, urchins and kelp stay in place.
        const h = hasMussels ? 0 : w * (0.55 + random() * 0.38)
        const grazed = sites.some((site) => Math.hypot(site.x - px, site.z - pz) < 0.43 + w)
        if (grazed && !hasMussels) continue
        if (!hasMussels && (k !== 0 || j >= 2 || y > 1.75)) continue
        const dx = surface(px - w * 0.6, pz) - surface(px + w * 0.6, pz)
        const dz = surface(px, pz - w * 0.6) - surface(px, pz + w * 0.6)
        up.set(dx, w * 1.2, dz).normalize()
        tangent.set(-up.z, 0, up.x).normalize()
        if (!tangent.lengthSq()) tangent.set(1, 0, 0)
        across.crossVectors(tangent, up)
        if (hasMussels) {
          const hue = new Color(pick([0x14212d, 0x212133, 0x332a29, 0x262739, 0x24283c], random))
          const yaw = random() * 1.2 - 0.6
          if (grazed) continue
          const axis = across.clone().applyAxisAngle(up, yaw)
          const side = tangent.clone().applyAxisAngle(up, yaw)
          // The hinge is narrow and anchored against the stone. Both valves
          // broaden towards the free end, following the local slope.
          p.grid(9, 7, (u, v) => {
            const a = u * TAU
            const width = w * Math.sin(v * Math.PI) ** 0.55 * (0.38 + 0.64 * v)
            const along = (v - 0.5) * w * 3.35
            const span = width * (Math.sin(a) + 0.28 * v)
            const lift = width * Math.cos(a) * 0.83 + (v - 0.15) * w * 0.57
            const bands = 0.93 + 0.19 * Math.sin(37 * v + 0.7 * Math.cos(a)) + 0.22 * Math.cos(a)
            p.add(
              px + axis.x * along + side.x * span + up.x * lift,
              y + axis.y * along + side.y * span + up.y * lift,
              pz + axis.z * along + side.z * span + up.z * lift,
              v > 0.96 ? 0x685c50 : hue, u, v, bands,
            )
          }, true, true)
        } else {
          // Low shells with pale, closed plates instead of deep round openings.
          const layers = [
            [-0.65, 1.02, 0x776e5a],
            [0.25, 0.88, tint],
            [1, 0.53, tint],
            [0.88, 0.34, 0xb6ad95],
            [0.79, 0, 0x928973],
          ]
          p.grid(
            8,
            4,
            (u, v, i, l) => {
              const [f, r, c] = layers[l]
              const a = u * TAU,
                a1 = w * r * Math.cos(a),
                a2 = w * r * Math.sin(a)
              const lift = h * (f + r * (i % 2 ? 0.06 : -0.08))
              p.add(
                px + tangent.x * a1 + across.x * a2 + up.x * lift,
                y + tangent.y * a1 + across.y * a2 + up.y * lift,
                pz + tangent.z * a1 + across.z * a2 + up.z * lift,
                c,
                u,
                v,
                i % 2 ? 0.8 : 1.06,
              )
            },
            true,
          )
        }
      }
    }
  }
}

function lettuce(p, x, z, scale, random, colors) {
  const y = surface(x, z)
  const length = 0.36 * scale
  for (let j = 0; j < 14; j++) {
    const a = j * 2.4 + random() * 0.7
    const spread = 0.24 + random() * 0.84
    const L = length * (0.73 + random() * 0.78)
    const w = (0.07 + 0.103 * random()) * scale
    const curl = random() * 0.68
    const c = pick(colors, random)
    p.grid(6, 10, (u, v, i, k) => {
      const rad = v * L * spread,
        yaw = a + v * curl
      const b = u * 2 - 1,
        folds = Math.sin(v * 16 + u * 2 + a) * 0.21 + Math.sin(v * 32 - a) * 0.11
      const torn = i === (j % 2 ? 6 : 0) && k === 5 + j % 5 && curl > 0.38
      const across = b * w * Math.pow(Math.sin(v * Math.PI * 0.98), 0.53) *
        (0.77 + v * 0.57 + folds) * (torn ? 0.71 : 1)
      const height =
        L * (v * (1.53 - spread) - v * v * v * (0.16 + spread * 0.45)) +
        w * (Math.sin(b * 4 + v * 7 + a) * 0.33 + 0.57 * folds * Math.abs(b) + 0.45 * b * b) * v
      p.add(
        x + Math.sin(yaw) * rad + Math.cos(yaw) * across,
        y - 0.047 + height + (i === 3 ? 0.058 * w * v : 0),
        z + Math.cos(yaw) * rad - Math.sin(yaw) * across,
        c,
        u,
        v * (0.41 + 0.46 * L),
        (0.11 + 1.1 * v) * (torn ? 1.32 : 1),
      )
    })
  }
}

function rockweed(p, x, z, h, random) {
  const y = surface(x, z)
  for (let j = 0; j < 19; j++) {
    const a = TAU * random(),
      c = pick([0x525517, 0x768927, 0x40531c, 0x365f21, 0x939533, 0x747028], random)
    const bend = (0.42 + random() * 0.83) * h,
      len = (0.47 + random() * 0.67) * h,
      curl = random() * 0.68
    p.grid(4, 13, (u, v, i, k) => {
      const b = u * 2 - 1,
        yaw = a + curl * v
      const torn = i === (j % 2 ? 0 : 4) && k === 6 + j % 6 && curl > 0.48
      const w = (torn ? 0.033 : 0.058) * len * (0.105 + Math.sin(Math.PI * v * 0.985) * 0.99) *
        (1 + 0.19 * Math.sin(33 * v + u * 2 + a))
      const reach = bend * v ** 1.55 + 0.05 * Math.sin(v * 7)
      const py = y - 0.038 + len * Math.sin(v * 1.85) * 0.77 + 0.11 * Math.cos(v * 8.1 + a) * v
      p.add(
        x + Math.sin(yaw) * reach + Math.cos(yaw) * b * w,
        py + b * b * w * 0.3 + (i === 2 ? 0.09 * w : 0),
        z + Math.cos(yaw) * reach - Math.sin(yaw) * b * w,
        c,
        u,
        v * Math.min(1, 0.39 + 0.64 * len),
        (0.18 + 0.96 * v) * (torn ? 1.31 : 1),
      )
    })
  }
}

function wrack(mat, random) {
  const p = new Patch()
  const green = [0x556d1f, 0x779b28, 0x85af2e, 0x4e7322, 0x689623, 0x40531d]
  const gold = [0x806022, 0x867825, 0x705420, 0xaaa23f, 0x595614]
  const wine = [0x74343d, 0x8b3b31, 0x59262b, 0x9a483d]
  for (const [x, z, r] of [
    [-3.3, -2.33, 0.74],
    [-2.88, -2.59, 0.92],
    [-3.11, -0.28, 0.69],
    [-3.77, 0.24, 0.82],
    [-2.42, 0.68, 0.68],
    [-2.01, 1.51, 0.45],
    [-1.78, -3.63, 0.69],
    [-0.64, -4.33, 0.79],
    [0.96, -2.75, 1.12],
    [1.44, -2.05, 0.9],
    [1.89, -1.51, 0.72],
    [3.12, -0.53, 0.43],
    [-3.32, 1.89, 0.73],
    [-2.3, 2.38, 0.55],
    [2.73, 2.82, 0.71],
    [3.82, 0.72, 0.69],
  ])
    rockweed(p, x, z, r, random)
  for (const [x, z, r, t] of [
    [-4.62, -1.74, 1.65],
    [-4.08, -2.63, 1.28],
    [-3.76, -2.93, 1.09, 1],
    [-3.42, -0.64, 1.57],
    [-3.62, -0.31, 1.4, 1],
    [-3.97, 0.15, 1.5],
    [-3.24, 0.72, 0.72, 2],
    [-4.03, 1.62, 1.36],
    [-3.44, 2.37, 1.45],
    [-2.42, 2.49, 1],
    [-2.1, 2.67, 0.82, 2],
    [-1.93, 3.1, 1.16],
    [-1.68, 3.53, 1.18],
    [-2.05, 0.96, 0.49],
    [-2.02, -3.46, 0.87, 2],
    [0.74, -3.67, 0.83],
    [1.33, -2.96, 1.46],
    [1.95, -3.29, 1.12],
    [2.23, -1.89, 0.96, 2],
    [2.03, -1.28, 1.01],
    [2.87, -0.73, 0.85],
    [3.54, -1.04, 1.2, 1],
    [3.28, -1.73, 1.28],
    [3.73, 0.54, 0.93],
    [4.45, 0.91, 1.18],
    [3.51, 2.68, 1.16],
    [2.56, 2.91, 1.11, 1],
    [2.15, 3.55, 1.26],
    [0.79, 3.38, 0.78],
    [-0.54, 3.76, 1.15],
  ]) {
    for (let j = 0; j < 3; j++) {
      lettuce(
        p,
        x + (random() - 0.5) * 0.51,
        z + (random() - 0.5) * 0.51,
        r * (0.66 + 0.49 * random()),
        random,
        t === 2 ? wine : t === 1 ? gold : green,
      )
    }
  }
  return p.mesh(mat.plant)
}

export function createReef(mat) {
  const root = new Group(),
    random = randomStream(7393)
  const stars = new Patch(),
    armour = new Patch(),
    spines = new Patch()
  const creep = [
    seaStar(stars, -2.94, 1.15, 0.615, 0.21, [0xea5615, 0xb5360e, 0xffb659], random, [-0.24, -0.065, 1380]),
    seaStar(stars, 2.49, -0.48, 0.49, 0.58, [0xf68934, 0xb74616, 0xffdab1], random, [-0.38, 0.14, 1010]),
    seaStar(stars, 3.45, 2.36, 0.44, -0.26, [0xae444b, 0x791e39, 0xff9b7e], random, [-0.46, -0.21, 1750]),
    seaStar(stars, -2.36, -2.64, 0.46, -0.14, [0xee6734, 0xb93c22, 0xffae55], random, [0.31, 0.26, 1190]),
  ]
  shellBed(armour, random)
  for (let i = 0; i < urchins.length; i++) urchin(spines, i, random)
  const weeds = wrack(mat, random)
  const rays = stars.mesh(mat.wet)
  rays.userData.excursion = new Vector3(0.68, 0.6, 0.55)
  const urchinBed = spines.mesh(mat.spines)
  urchinBed.userData.excursion = new Vector3(0.11, 0.11, 0.11)
  root.add(rays, armour.mesh(mat.wet), urchinBed, weeds)
  const points = rays.geometry.attributes.position
  const rest = points.array.slice()
  let last = 0
  function update(p) {
    // A half-second of travel is under a tenth of a millimetre.
    const time = Math.floor(p.time * 2) / 2
    if (time === last) return
    last = time
    for (const move of creep) move(time, rest, points.array)
    points.needsUpdate = true
    rays.geometry.computeVertexNormals()
  }

  // A small height map of the actual fronds avoids raycasting the entire
  // thicket every frame. It influences camera placement only.
  const canopy = new Float32Array(128 * 128).fill(-2)
  const cell = (x, z) => Math.floor(x * 8 + 64) + 128 * Math.floor(z * 8 + 64)
  const vertices = weeds.geometry.getAttribute('position')
  for (let i = 0; i < vertices.count; i++) {
    const at = cell(vertices.getX(i), vertices.getZ(i))
    canopy[at] = Math.max(canopy[at], vertices.getY(i))
  }
  function cover(x, z) {
    const y = surface(x, z)
    if (Math.abs(x) >= 8 || Math.abs(z) >= 8) return y
    return Math.max(y, canopy[cell(x, z)])
  }
  return { root, cover, update }
}
