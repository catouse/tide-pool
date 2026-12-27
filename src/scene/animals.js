import { Color, Euler, Group, Quaternion, Vector3 } from 'three'
import { randomStream, TAU } from '../sim/math.js'
import { Instances, Patch, pigment } from './geometry.js'
import { surface } from '../sim/habitat.js'
import { createSnails } from './snails.js'
import { MAX_WRACK } from '../sim/swash.js'

// A folded strip of kelp, with a lighter midrib and a torn margin.
function blade() {
  const patch = new Patch()
  patch.grid(10, 18, (u, v, i, j) => {
    const across = u * 2 - 1
    const nick = i === 10 && (j === 8 || j === 15) ? 0.48 : 1
    const width = (0.017 + 0.056 * Math.sin(v * 2.96)) * (0.91 + 0.09 * Math.sin(v * 33 + u))
    const x = width * across * nick + 0.015 * Math.sin(v * 6)
    const y = 0.006 + 0.01 * Math.cos(v * 9) + across * across * (0.018 + 0.021 * Math.sin(v * 12 + u))
    const z = (v - 0.5) * 0.285 + 0.014 * Math.cos(u * 13) * v
    const color = i === 5 ? 0xe3df62 : i === 0 || i === 10 ? 0xb5ce46 : 0x77a62e
    patch.add(x, y, z, color, u, v, 0.87 + 0.13 * Math.sin(v * 48 - across * 4))
  })
  return patch.geometry()
}

function minnow() {
  const p = new Patch()
  const rings = [
    [-0.17, 0.011, 0.009],
    [-0.133, 0.016, 0.017],
    [-0.087, 0.027, 0.03],
    [-0.025, 0.037, 0.043],
    [0.049, 0.041, 0.048],
    [0.089, 0.034, 0.042],
    [0.124, 0.028, 0.032],
    [0.151, 0.02, 0.021],
    [0.174, 0.005, 0.006],
  ]
  const scale = new Color()
  p.grid(
    16,
    rings.length - 1,
    (u, v, i, j) => {
      const [z, w, h] = rings[j],
        a = u * TAU
      const y = Math.sin(a)
      const tint = y > 0.51 ? 0x43606a : y > 0.13 ? 0x86aab4 : y > -0.11 ? 0x173644 : 0xe9edce
      p.add(w * Math.cos(a), h * y, z, scale.copy(pigment(tint)), u, v)
    },
    true,
  )
  for (const s of [-1, 1]) {
    p.oval(0.027 * s, 0.009, 0.113, 0.009, 0.013, 0.013, 0xe6bc53, 8, 5)
    p.oval(0.032 * s, 0.009, 0.115, 0.008, 0.009, 0.01, 0x10181b, 8, 5)
    p.grid(3, 5, (u, v) => {
      const width = 0.004 + 0.047 * v
      p.add(
        0.003 * Math.sin(u * 3),
        s * (0.004 + width * u),
        -0.153 - (0.041 + 0.038 * u) * v,
        v > 0.72 ? 0xe4b25c : 0xac9e66,
        u,
        v,
      )
    })
    p.grid(3, 4, (u, v) =>
      p.add(s * (0.029 + 0.023 * v), -0.006 - 0.026 * u * v, 0.06 - v * (0.064 + 0.023 * u), 0xaaad7d, u, v),
    )
  }
  p.grid(5, 3, (u, v) =>
    p.add(
      0.003 * Math.sin(u * 3),
      0.028 + 0.033 * v * Math.sin(Math.PI * u),
      0.018 - u * 0.085 - v * 0.021,
      0x819279,
      u,
      v,
    ),
  )
  return p.geometry()
}

function polyp(kind) {
  const rand = randomStream(741 + kind),
    p = new Patch()
  const [column, middle, tip, rim] = [
    [0x385338, 0x99c952, 0xe9ed95, 0x408a63],
    [0x7d3446, 0xe27a91, 0xffebc2, 0xd45373],
    [0x8a371d, 0xdc4e19, 0xfeb689, 0xc13914],
  ][kind]
  p.oval(0, 0.13, 0, 0.578, 0.31, 0.578, column, 19, 8)
  p.oval(0, 0.42, 0, 0.441, 0.13, 0.441, rim, 23, 7)
  p.oval(0, 0.56, 0, 0.147, 0.031, 0.105, 0x561a19, 16, 5)
  for (let i = 0; i < 113; i++) {
    const a = i * 2.4,
      d = Math.sqrt((i + 1) / 114),
      x = Math.cos(a),
      z = Math.sin(a)
    const r = 0.14 + 0.42 * d
    const len = 0.44 + rand() * 0.38,
      lean = d * (0.33 + rand() * 0.25)
    const w = rand() * 0.026 + 0.034
    const tint = i % 4 === 0 ? rim : middle
    const points = []
    for (let j = 0; j < 7; j++) {
      const t = j / 6
      const radius = r + lean * t * t
      const bend = 0.06 * Math.sin(t * 4 + i) * t
      const y = 0.34 + len * t * (1 - d * 0.34)
      const width = j === 6 ? 0.15 : j === 5 ? 0.73 : 1 - t * 0.53
      points.push([
        radius * x - z * bend,
        y,
        radius * z + x * bend,
        w * width,
        j >= 5 ? tip : j < 2 ? column : tint,
        0.56 + 0.58 * t,
      ])
    }
    p.tube(points, 5)
  }
  return p.geometry()
}

const up = new Vector3(0, 1, 0),
  normal = new Vector3()
function tiltAt(x, z, r, out = new Quaternion()) {
  normal.set(surface(x - r, z) - surface(x + r, z), r * 2, surface(x, z - r) - surface(x, z + r))
  return out.setFromUnitVectors(up, normal.normalize())
}

export function createAnimals(pool, mat) {
  const root = new Group()
  const snails = createSnails(mat)
  const fish = new Instances(minnow(), mat.fish, pool.fish.length)
  const scraps = new Instances(blade(), mat.wet, pool.food.length + MAX_WRACK)
  const tilt = new Euler(0, 0, 0, 'YXZ')
  const slope = new Quaternion(),
    turn = new Quaternion()
  const colonies = [0, 1, 2].map((kind) => new Instances(polyp(kind), mat.anemone, pool.anemones.length))
  const normals = pool.anemones.map((a) => new Quaternion().setFromUnitVectors(up, normal.copy(a.axis)))
  root.add(fish, scraps, snails.root, ...colonies)
  function update(p) {
    snails.update(p)
    scraps.count = 0
    for (const f of p.food) {
      if (!f.bites) continue
      const flutter = f.heldBy ? 0.65 : f.grounded ? 0 : 0.39 * Math.sin(4.2 * p.time + f.x)
      const size = 0.25 + 0.25 * f.bites
      turn.setFromEuler(tilt.set(flutter, f.yaw, flutter * 0.64))
      if (f.grounded && !f.heldBy) turn.premultiply(tiltAt(f.x, f.z, 0.096 * size, slope))
      scraps.place(f.x, f.y, f.z, size, size, size, turn, f.push > 0.63 ? 0xffd490 : 0xffffff)
    }
    for (const f of p.castUp) {
      const lift = f.lift
      turn.setFromEuler(tilt.set(0.16 * lift, f.yaw + lift * 0.6, 0))
      turn.premultiply(tiltAt(f.x, f.z, 0.05, slope))
      scraps.place(f.x, f.y + 0.17 * lift, f.z, f.size * 0.64, f.size, f.size, turn, 0xb18846)
    }
    scraps.visible = !!scraps.count
    scraps.flush()
    fish.count = 0
    for (let i = 0; i < p.fish.length; i++) {
      const f = p.fish[i]
      fish.place(f.x, f.y, f.z, f.size, f.size, f.size, f.yaw, 0xffffff)
      mat.fish.uniforms.beats.value[i] = f.beat
    }
    fish.flush()
    for (const group of colonies) group.count = 0
    p.anemones.forEach((a, i) => {
      const radius = a.r * (0.77 + 0.23 * a.open)
      colonies[a.kind].place(a.x, a.y, a.z, radius, radius * (0.28 + 0.72 * a.open), radius, normals[i], 0xffffff)
    })
    for (const group of colonies) group.flush()
  }
  return { root, update }
}
