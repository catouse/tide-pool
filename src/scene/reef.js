import { BufferAttribute, BufferGeometry, Float32BufferAttribute, Group, Ray, Vector3 } from 'three'
import { surface } from '../sim/habitat.js'
import { inCleft } from '../sim/shrimp.js'
import { clamp, mix, randomStream, smooth, TAU } from '../sim/math.js'
import { Patch } from './geometry.js'
import { aperture, barnacles, crowns, feedingSites, mussels, spineResponse, starPose, stars, urchins } from '../sim/reef-life.js'

export { urchins }

const sectors = 110, rings = 13
const pick = (values, random) => values[Math.floor(random() * values.length)]

// Sample one footprint around the route. The tube feet bridge fine cracks
// instead of stepping straight down a discontinuous rock edge.
function foothold(x, z, stones) {
  const heights = Float32Array.from({ length: 41 * 41 }, (_, i) =>
    surface(x + ((i % 41) - 20) / 20, z + (Math.floor(i / 41) - 20) / 20),
  )
  // Drape the skin over actual pebble tops. Spread each high point over
  // the adjacent feet once, before the moving rays sample this patch.
  if (stones) for (let k = 0; k < stones.count; k++) {
    const u = 20 + 20 * (stones.getX(k) - x)
    if (u < 0 || u > 40) continue
    const v = 20 + 20 * (stones.getZ(k) - z)
    if (v < 0 || v > 40) continue
    const top = stones.getY(k)
    if (top <= heights[Math.round(u) + 41 * Math.round(v)] - 0.024) continue
    for (let j = Math.max(0, Math.ceil(v - 3)); j <= Math.min(40, v + 3); j++)
      for (let i = Math.max(0, Math.ceil(u - 3)); i <= Math.min(40, u + 3); i++) {
        const at = i + j * 41
        heights[at] = Math.max(heights[at], top + 0.015 - 0.036 * Math.hypot(i - u, j - v))
      }
  }
  return (px, pz) => {
    const u = 20 + 20 * (px - x),
      v = 20 + 20 * (pz - z)
    const i = Math.floor(u) + 41 * Math.floor(v)
    return mix(mix(heights[i], heights[i + 1], u % 1), mix(heights[i + 41], heights[i + 42], u % 1), v % 1)
  }
}

// A sea star is a continuous five-lobed disc, draped over the local relief.
// The arms have unequal lengths, curled tips and a line of pale ossicles.
function seaStar(p, site, palette, random, gait, stones) {
  const { x, z, r: size, rotation } = site
  const [orange, rust, cream] = palette
  const footholdAt = foothold(x, z, stones)
  const base = footholdAt(x, z)
  const anchors = []
  const tips = []
  const lobes = Array.from({ length: 5 }, () => [0.87 + random() * 0.19, random() * 0.4 - 0.2])
  function at(u, v, foot = false) {
    const phase = u * 5, k = Math.round(phase), t = phase - k
    const [radius, bend] = lobes[k % 5]
    const length = 0.316 + (radius - 0.316) / (1 + Math.pow(Math.abs(t) * 5.65, 2.1))
    const d = length * size * v
    const a = u * TAU + rotation + bend * v * v * length
    const height = (0.047 + 0.154 * (1 - v ** 2.3) ** 0.67 + 0.034 * Math.cos(t * TAU) * v)
      * (1 - 0.61 * smooth(0.96, 1, v))
    const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d
    const ground = clamp(footholdAt(px, pz), base - d * 0.57, base + d * 0.97)
    const probe = (1 - smooth(0.015, 0.41, Math.abs(t))) * v ** 2
    anchors.push({ start: p.p.length, px, pz, ground, a, d, flex: v * v, arm: (k + 5) % 5, probe, foot })
    return [px, ground + size * height, pz]
  }
  p.grid(
    sectors,
    rings,
    (u, v) => {
      const [px, py, pz] = at(u, v)
      if (v === 1 && Number.isInteger(u * 5)) tips[u * 5] = anchors.at(-1)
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
        p.oval(px, py, pz, w, w * 0.65, w, j % 3 === 0 || row === 0 ? cream : orange, 6, 4)
      }
    }
  }
  // Two ranks of tube feet on each ray. Give each sucker its own
  // attachment to the rock, below the moving line of marginal plates.
  for (let arm = 0; arm < 5; arm++) {
    for (const side of [-1, 1]) {
      for (let j = 0; j < 8; j++) {
        const u = (arm + side * (0.26 - j * 0.031)) / 5
        const [px, py, pz] = at(u, 0.944, true)
        const { ground, a } = anchors.at(-1)
        const dx = size * Math.cos(a) * 0.044, dz = size * Math.sin(a) * 0.044
        p.tube([
          [px, py - size * 0.044, pz, size * 0.019, rust],
          [px + dx * 0.86, ground + size * 0.051, pz + dz * 0.86, size * 0.012, 0xbd5e28],
          [px + dx, ground + size * 0.022, pz + dz, size * 0.015, 0xe89c61],
          [px + dx, ground + size * 0.013, pz + dz, size * 0.019, 0xd6935a],
          [px + dx, ground + size * 0.006, pz + dz, size * 0.01, rust],
        ], 4)
      }
    }
  }
  const end = p.p.length
  for (let i = 0; i < anchors.length; i++) {
    const { start, a, flex, foot } = anchors[i]
    const stop = anchors[i + 1]?.start ?? end
    for (let j = start / 3; j < stop / 3; j++)
      gait.push(a, flex, site.index + size, foot ? p.uv[2 * j + 1] : 0)
  }
  // Bend each ray against the relief, carrying the attached feet and
  // plates with it. Only the leading ray turns to investigate a mussel.
  return ({ x: cx, z: cz, phase, travel, probe, reach, arm }, rest, out, lip) => {
    const h = footholdAt(cx, cz)
    const twist = (a, flex) => travel * (0.23 + 0.16 * flex * Math.sin(3 * phase + 2 * a))
    const leading = tips[arm]
    const direction = probe ? leading.a + twist(leading.a, 1) : 0
    const dx = probe ? probe.x - cx - leading.d * Math.cos(direction) : 0
    const dz = probe ? probe.z - cz - leading.d * Math.sin(direction) : 0
    for (let i = 0; i < anchors.length; i++) {
      const { start, px, pz, ground, a, d, flex } = anchors[i]
      const weight = anchors[i].arm === arm ? anchors[i].probe : 0
      const bend = twist(a, flex)
      const qx = cx + d * Math.cos(a + bend) + dx * weight * reach
      const qz = cz + d * Math.sin(a + bend) + dz * weight * reach
      let level = clamp(footholdAt(qx, qz), h - d * 0.57, h + d * 0.97)
      if (probe && weight > 0) {
        const gap = Math.hypot(qx - probe.x, qz - probe.z)
        level = mix(level, lip - 0.014 * size, reach * (1 - smooth(0, 1.65 * probe.w, gap)))
      }
      const stop = anchors[i + 1]?.start ?? end
      for (let j = start; j < stop; j += 3) {
        out[j] = rest[j] + (qx - px)
        out[j + 1] = rest[j + 1] + (level - ground)
        out[j + 2] = rest[j + 2] + (qz - pz)
      }
    }
  }
}

export function shadeSpines(p, sun, shade) {
  const response = {}
  for (const c of crowns) {
    const { x, z, shade: shadow, alarm } = spineResponse(p, c, sun, response)
    shade[c.index * 3] = x
    shade[c.index * 3 + 1] = z
    shade[c.index * 3 + 2] = shadow + 1.42 * alarm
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

function shellBed(mat) {
  const plates = new Patch(), shells = new Patch(), motion = []
  const up = new Vector3(), tangent = new Vector3(), across = new Vector3()
  for (const item of [...barnacles, ...mussels]) {
    const { x: px, y, z: pz, w, h, tint } = item
    const dx = surface(px - w * 0.6, pz) - surface(px + w * 0.6, pz)
    const dz = surface(px, pz - w * 0.6) - surface(px, pz + w * 0.6)
    up.set(dx, w * 1.2, dz).normalize()
    tangent.set(-up.z, 0, up.x).normalize()
    if (!tangent.lengthSq()) tangent.set(1, 0, 0)
    across.crossVectors(tangent, up)
    if (item.species === 'mussel') {
      const axis = across.clone().applyAxisAngle(up, item.twist)
      const side = tangent.clone().applyAxisAngle(up, item.twist)
      // A shared hinge and two independently shaded halves. Stretch the
      // orange mantle between the lips as they separate at the free end.
      function point(u, v, sign) {
        const a = u * Math.PI
        const width = w * Math.sin(v * Math.PI) ** 0.55 * (0.38 + 0.64 * v)
        const along = (v - 0.5) * w * 3.35
        const span = width * ((sign ? sign * Math.sin(a) : 0) + 0.28 * v)
        const curve = sign ? Math.cos(a) : 1 - 0.16 * Math.sin(a)
        const lift = width * curve * 0.83 + (v - 0.15) * w * 0.57
        const bands = 0.91 + 0.17 * Math.sin(37 * v + 0.7 * curve) + 0.26 * curve
        const hue = sign ? (u === 0 || v > 0.96 ? 0x554a42 : item.hue) : u === 0.5 ? 0x260d0b : 0xf6a45b
        shells.add(
          px + axis.x * along + side.x * span + up.x * lift,
          y + axis.y * along + side.y * span + up.y * lift,
          pz + axis.z * along + side.z * span + up.z * lift,
          hue, sign ? u : 2 + u, v, bands,
        )
        const gap = 0.75 * w * v ** 1.44 * Math.sin(v * Math.PI) ** 0.3 * (sign ? sign * (1 - u) : 2 * u - 1)
        motion.push(side.x * gap, side.y * gap, side.z * gap, item.index)
      }
      for (const sign of [-1, 1]) shells.grid(5, 8, (u, v) => point(u, v, sign))
      shells.grid(2, 8, (u, v) => point(u, v, 0))
      continue
    }
    // Low shells with pale, closed plates instead of deep round openings.
    const layers = [
      [-0.65, 1.02, 0x776e5a],
      [0.25, 0.88, tint],
      [1, 0.53, tint],
      [0.88, 0.34, 0xb6ad95],
      [0.79, 0, 0x928973],
    ]
    plates.grid(
      8,
      4,
      (u, v, i, l) => {
        const [f, r, c] = layers[l]
        const a = u * TAU,
          a1 = w * r * Math.cos(a),
          a2 = w * r * Math.sin(a)
        const lift = h * (f + r * (i % 2 ? 0.06 : -0.08))
        plates.add(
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
  const valves = shells.mesh(mat.mussel)
  valves.geometry.setAttribute('valve', new Float32BufferAttribute(motion, 4))
  valves.userData.excursion = new Vector3(0.062, 0.062, 0.062)
  return { valves, barnacles: plates.mesh(mat.wet) }
}

// Keep the centreline of each blade outside the grazed ring around a
// crown. The edges can still brush the moving spines as the tide turns.
const stations = [0.12, 0.32, 0.51, 0.72, 0.9, 1]
function grazed(x, y, z) {
  if (y < -0.1 && inCleft(x, z)) return true
  // Leave a gap above the valves visited by a star's sweeping arm.
  for (const m of feedingSites) {
    if (y > m.y && y < m.y + 0.58 && (x - m.x) ** 2 + (z - m.z) ** 2 < (0.18 + m.w) ** 2) return true
  }
  for (const c of crowns) {
    const dy = (y - c.y) / c.r
    if (dy < -0.25 || dy > 2.92) continue
    const radius = c.r * (1.02 - 0.14 * smooth(0.52, 2.8, dy))
    if ((x - c.x) ** 2 + (z - c.z) ** 2 < radius * radius) return true
  }
  return false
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
    const rise = (v) => L * (v * (1.53 - spread) - v ** 3 * (0.16 + spread * 0.45))
    if (stations.some((v) => {
      const rad = v * L * spread, yaw = a + v * curl
      return grazed(x + Math.sin(yaw) * rad, y + rise(v), z + Math.cos(yaw) * rad)
    })) continue
    p.grid(6, 10, (u, v, i, k) => {
      const rad = v * L * spread,
        yaw = a + v * curl
      const b = u * 2 - 1,
        folds = Math.sin(v * 16 + u * 2 + a) * 0.21 + Math.sin(v * 32 - a) * 0.11
      const torn = i === (j % 2 ? 6 : 0) && k === 5 + j % 5 && curl > 0.38
      const across = b * w * Math.pow(Math.sin(v * Math.PI * 0.98), 0.53) *
        (0.77 + v * 0.57 + folds) * (torn ? 0.71 : 1)
      const height =
        rise(v) +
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
    const length = (v) => bend * v ** 1.55 + 0.05 * Math.sin(v * 7)
    const rise = (v) => y - 0.038 + len * Math.sin(v * 1.85) * 0.77 + 0.11 * Math.cos(v * 8.1 + a) * v
    if (stations.some((v) => {
      const rad = length(v), yaw = a + v * curl
      return grazed(x + Math.sin(yaw) * rad, rise(v), z + Math.cos(yaw) * rad)
    })) continue
    p.grid(4, 13, (u, v, i, k) => {
      const b = u * 2 - 1,
        yaw = a + curl * v
      const torn = i === (j % 2 ? 0 : 4) && k === 6 + j % 6 && curl > 0.48
      const w = (torn ? 0.033 : 0.058) * len * (0.105 + Math.sin(Math.PI * v * 0.985) * 0.99) *
        (1 + 0.19 * Math.sin(33 * v + u * 2 + a))
      const reach = length(v), py = rise(v)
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

export function createReef(mat, shore) {
  const root = new Group(), raysPatch = new Patch(), spines = new Patch()
  const starRandom = randomStream(7393)
  const colors = [
    [0xea5615, 0xb5360e, 0xffb659],
    [0xf68934, 0xb74616, 0xffdab1],
    [0xae444b, 0x791e39, 0xff9b7e],
    [0xee6734, 0xb93c22, 0xffae55],
  ]
  const gait = []
  const stones = shore?.getObjectByName('shingle').geometry.attributes.position
  const creep = stars.map((s, i) => seaStar(raysPatch, s, colors[i], starRandom, gait, stones))
  const bed = shellBed(mat)
  // Preserve the surveyed crowns and kelp independently of surface detail.
  const random = randomStream(-1061002634)
  for (let i = 0; i < urchins.length; i++) urchin(spines, i, random)
  const weeds = wrack(mat, random)
  const rays = raysPatch.mesh(mat.star)
  rays.geometry.setAttribute('gait', new Float32BufferAttribute(gait, 4))
  rays.userData.excursion = new Vector3(0.68, 0.66, 0.55)
  const urchinBed = spines.mesh(mat.spines)
  urchinBed.userData.excursion = new Vector3(0.11, 0.11, 0.11)
  root.add(rays, bed.barnacles, urchinBed, weeds, bed.valves)
  const points = rays.geometry.attributes.position
  const rest = points.array.slice()
  let last = 0, paths
  const poses = []
  const contacts = mat.star?.uniforms?.contacts?.value
  const heights = new Map()
  const down = new Ray(new Vector3(), new Vector3(0, -1, 0))
  // A tilted mussel can be nearly twice as tall as the next one. Sample
  // the actual closed valve once when a tube foot first reaches for it.
  function lip(m) {
    if (!m) return 0
    if (!heights.has(m)) {
      down.origin.set(m.x, m.y + 1, m.z)
      const d = pick(down, m, true)
      heights.set(m, Number.isFinite(d) ? down.origin.y - d : m.y + m.w)
    }
    return heights.get(m)
  }
  function update(p) {
    // A half-second is enough for the slow crawl. Update a reaching
    // arm at the display cadence without re-uploading the other stars.
    const time = Math.floor(p.time * 2)
    const all = last !== time || paths !== p.starTracks
    last = time
    paths = p.starTracks
    const normal = rays.geometry.attributes.normal
    let changed = false
    for (const site of stars) {
      const i = site.index, before = poses[i]
      if (!all && !before?.reach && paths?.[i].target == null) continue
      const pose = starPose(site, p)
      if (!all && before?.probe === pose.probe && Math.abs(before.reach - pose.reach) < 0.001) continue
      poses[i] = pose
      if (contacts) {
        contacts[3 * i] = pose.probe?.x ?? 0
        contacts[3 * i + 1] = pose.probe?.z ?? 0
        contacts[3 * i + 2] = pose.reach
      }
      creep[i](pose, rest, points.array, lip(pose.probe))
      discs[i].computeVertexNormals()
      const start = i * skin.stride * 3
      points.addUpdateRange(start, skin.stride * 3)
      normal.addUpdateRange(start, sectors * (rings + 1) * 3)
      changed = true
    }
    if (changed) points.needsUpdate = normal.needsUpdate = true
    if (mat.mussel) {
      const gaps = mat.mussel.uniforms.gaps.value
      for (const m of mussels) gaps[m.index] = aperture(p, m, poses)
    }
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
  // Keep one local index pattern per shape before the coast is partitioned.
  // Only test the candidate's skin. Plates, feet and spines need no mesh scan.
  function pattern(mesh, count, length = mesh.geometry.index.count / count) {
    const position = mesh.geometry.attributes.position
    return { position, stride: position.count / count, indices: mesh.geometry.index.array.slice(0, length) }
  }
  const skin = pattern(rays, stars.length, sectors * rings * 6)
  const shell = pattern(bed.valves, mussels.length)
  const discs = stars.map(({ index }) => {
    const disc = new BufferGeometry()
    const start = index * skin.stride * 3
    for (const key of ['position', 'normal']) {
      const data = rays.geometry.attributes[key].array.subarray(start, start + 3 * sectors * (rings + 1))
      disc.setAttribute(key, new BufferAttribute(data, 3))
    }
    disc.setIndex(new BufferAttribute(skin.indices, 1))
    return disc
  })
  const vertex = new Vector3()
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), point = new Vector3()
  function pick(ray, subject, closed = false) {
    const isStar = subject.species === 'star'
    const { position, stride, indices } = isStar ? skin : shell
    const offset = subject.index * stride
    const gap = !isStar && !closed && mat.mussel?.uniforms.gaps.value[subject.index]
    function at(target, i) {
      target.fromBufferAttribute(position, offset + i)
      if (gap) target.addScaledVector(vertex.fromBufferAttribute(bed.valves.geometry.attributes.valve, offset + i), gap)
    }
    let nearest = Infinity
    for (let i = 0; i < indices.length; i += 3) {
      at(a, indices[i])
      at(b, indices[i + 1])
      at(c, indices[i + 2])
      if (ray.intersectTriangle(a, b, c, false, point)) nearest = Math.min(nearest, ray.origin.distanceTo(point))
    }
    return nearest
  }
  return { root, cover, update, pick }
}
