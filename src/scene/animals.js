import { Color, Euler, Float32BufferAttribute, Group, InstancedBufferAttribute, Quaternion, Vector3 } from 'three'
import { clamp, randomStream, smooth, TAU } from '../sim/math.js'
import { Instances, Patch, pigment } from './geometry.js'
import { surface } from '../sim/habitat.js'
import { peckReach } from '../sim/food.js'
import { createSnails } from './snails.js'
import { createShrimp } from './shrimp.js'
import { MAX_WRACK } from '../sim/swash.js'

// A folded strip of kelp, with a lighter midrib and a torn margin.
function bladePoint(out, u, v) {
  const across = u * 2 - 1
  const width = (0.017 + 0.056 * Math.sin(v * 2.96)) * (0.91 + 0.09 * Math.sin(v * 33 + u))
  return out.set(
    width * across + 0.015 * Math.sin(v * 6),
    0.006 + 0.01 * Math.cos(v * 9) + across * across * (0.018 + 0.021 * Math.sin(v * 12 + u)),
    (v - 0.5) * 0.285 + 0.014 * Math.cos(u * 13) * v,
  )
}

function blade() {
  const patch = new Patch(), point = new Vector3()
  patch.grid(10, 18, (u, v, i) => {
    const across = u * 2 - 1
    const { x, y, z } = bladePoint(point, u, v)
    const color = i === 5 ? 0xe3df62 : i === 0 || i === 10 ? 0xb5ce46 : 0x77a62e
    patch.add(x, y, z, color, u, v, 0.87 + 0.13 * Math.sin(v * 48 - across * 4))
  })
  return patch.geometry()
}

function minnow(close) {
  const p = new Patch()
  const rings = [
    [-0.175, 0, 0],
    [-0.163, 0.01, 0.009],
    [-0.133, 0.016, 0.017],
    [-0.087, 0.027, 0.03],
    [-0.025, 0.037, 0.043],
    [0.049, 0.041, 0.048],
    [0.089, 0.034, 0.042],
    [0.124, 0.028, 0.032],
    [0.151, 0.02, 0.021],
    [0.167, 0.012, 0.011],
    [0.174, 0.007, 0.005],
    [0.176, 0, 0],
  ]
  const scale = new Color()
  p.grid(
    close ? 24 : 16,
    rings.length - 1,
    (u, v, i, j) => {
      const [z, w, h] = rings[j],
        a = u * TAU
      const y = Math.sin(a)
      const tint = y > 0.51 ? 0x43606a : y > 0.13 ? 0x86aab4 : y > -0.11 ? 0x173644 : 0xe9edce
      p.add(w * Math.cos(a), h * y, z, scale.copy(pigment(tint)), u, v)
    },
    true,
    true,
  )
  p.oval(0, -0.0031, 0.171, 0.0097, 0.0035, 0.0058, 0xeccda4, 12, 6)
  p.oval(0, -0.0005, 0.172, 0.0091, 0.0012, 0.0058, 0x422933, 12, 6)
  for (const s of [-1, 1]) {
    p.oval(0.0186 * s, 0.0068, 0.152, 0.0018, 0.0022, 0.0028, 0x404045, 6, 4)
    p.oval(0.027 * s, 0.009, 0.113, 0.009, 0.013, 0.013, 0xe6bc53, close ? 14 : 8, close ? 8 : 5)
    p.oval(0.032 * s, 0.009, 0.115, 0.008, 0.009, 0.01, 0x10181b, close ? 14 : 8, close ? 8 : 5)
    p.grid(close ? 12 : 6, close ? 6 : 3, (u, v, i) => {
      const width = 0.007 + 0.043 * v
      const tine = (0.037 + 0.039 * u ** 1.52) * v
      p.add(
        0.002 * Math.sin(u * 3),
        s * width * (u + 0.06 * v * Math.sin(u * Math.PI)),
        -0.156 - tine,
        v > 0.72 ? 0xe4b25c : 0xa79767,
        u, v, i % 2 ? 0.69 : 1.13,
      )
    })
    // Keep fin and operculum in the same draw as the body. The two UV
    // bands identify the moving parts, v measures distance from the hinge.
    p.grid(close ? 10 : 6, close ? 5 : 3, (u, v, i) => {
      const fan = (0.61 + 0.35 * Math.sin(u * 2.9 + 0.41)) * v
      p.add(s * (0.038 + 0.024 * fan), -0.004 - (0.009 + 0.032 * u) * fan - 0.008 * u,
        0.048 - fan * (0.081 - 0.022 * u), i % 2 ? 0x908965 : 0xdcc279, u + 2, v)
    })
    p.grid(close ? 12 : 6, close ? 7 : 4, (u, v) => {
      const y = (u - 0.5) * 0.064 - 0.002
      const z = 0.096 - 0.043 * v * (0.62 + 0.38 * Math.sin(Math.PI * u))
      const x = (0.034 + 0.008 * v) * Math.sqrt(1 - (y / 0.046) ** 2)
      const tint = v === 1 ? 0x703c38 : u < 0.41 ? 0xf2d49a : u < 0.75 ? 0x9fc1c4 : 0x557a86
      p.add(x * s, y, z, tint, u + 4, v)
    })
  }
  p.grid(12, 4, (u, v, i) =>
    p.add(
      0.003 * Math.sin(u * 3),
      0.03 + 0.035 * v * Math.sin(Math.PI * u ** 0.74),
      0.018 - u * 0.085 - v * 0.021,
      0x819279,
      u, v, i % 2 ? 0.69 : 1.13,
    ),
  )
  return p.geometry()
}

function polyp(kind, count, close) {
  const rand = randomStream(741 + kind),
    p = new Patch()
  const [column, middle, tip, rim] = [
    [0x385338, 0x99c952, 0xe9ed95, 0x408a63],
    [0x7d3446, 0xe27a91, 0xffebc2, 0xd45373],
    [0x8a371d, 0xdc4e19, 0xfeb689, 0xc13914],
  ][kind]
  p.grid(54, 10, (u, v) => {
    const a = u * TAU
    const furrow = Math.cos(17 * a + v + 0.4 * Math.sin(5 * a))
    const r = (0.584 + 0.018 * furrow) * Math.sin(Math.PI * v)
    p.add(r * Math.cos(a), 0.13 + 0.31 * Math.cos(Math.PI * v), r * Math.sin(a),
      column, u, v, 0.91 + 0.16 * furrow - 0.44 * v * v)
  }, true, true)
  p.oval(0, 0.42, 0, 0.441, 0.13, 0.441, rim, 23, 7)
  p.oval(0, 0.56, 0, 0.147, 0.031, 0.105, 0x561a19, 16, 5)
  // Keep a constant tip and phase across each tube. A bend must move the
  // whole cross section together, including the rounded cap.
  const tips = new Array((p.p.length / 3) * 4).fill(0)
  const arms = [84, 73, 78][kind]
  const stations = [0, 0.21, 0.41, 0.6, 0.76, 0.89, 0.95, 0.986, 1]
  for (let i = 0; i < arms; i++) {
    const a = i * 2.4 + 0.15 * rand(), d = Math.sqrt((i + 1) / arms)
    const x = Math.cos(a), z = Math.sin(a), r = 0.115 + 0.38 * d
    const len = 0.51 + rand() * 0.34, lean = d * (0.31 + rand() * 0.26)
    const w = (0.044 + rand() * 0.029) * (kind === 1 ? 0.86 : 1)
    const phase = rand() * TAU + 0.01
    const tint = i % 6 === 0 ? rim : middle
    const points = stations.map((t, j) => {
      const radius = r + lean * t ** 1.4 + 0.052 * Math.sin(4.9 * t + phase) * t
      const bend = 0.086 * Math.sin(t * 4.8 + i) * t
      const y = 0.335 + len * t * (1 - d * 0.28) + 0.043 * Math.sin(t * 3.7)
      const width = [1, 0.88, 0.72, 0.61, 0.56, 0.63, 0.68, 0.49, 0.035][j]
      return [radius * x - z * bend, y, radius * z + x * bend, w * width,
        j >= 6 ? tip : j === 0 ? column : tint, 0.55 + 0.57 * t, t]
    })
    const end = points.at(-1)
    if (close) p.tube(points, 6)
    else p.tube(points.filter((_, j) => j % 2 === 0), 4)
    while (tips.length < (p.p.length / 3) * 4) tips.push(end[0], end[1], end[2], phase)
  }
  const geometry = p.geometry()
  geometry.setAttribute('armTip', new Float32BufferAttribute(tips, 4))
  geometry.setAttribute('strike', new InstancedBufferAttribute(new Float32Array(count * 4), 4))
  return geometry
}

const up = new Vector3(0, 1, 0),
  normal = new Vector3()
function tiltAt(x, z, r, out = new Quaternion()) {
  normal.set(surface(x - r, z) - surface(x + r, z), r * 2, surface(x, z - r) - surface(x, z + r))
  return out.setFromUnitVectors(up, normal.normalize())
}

export function createAnimals(pool, mat, shared = {}) {
  const root = new Group()
  const snails = createSnails(mat)
  const shrimp = createShrimp(shared)
  // Keep the same centres, tip locations and beat phases in the panorama.
  // Only the number of rings and faces changes on the way into a close-up.
  const detail = []
  function animals(shape, material, count) {
    const near = shape(true), far = shape(false)
    const mesh = new Instances(near, material, count)
    detail.push({ mesh, near, far })
    return mesh
  }
  const fish = animals(minnow, mat.fish, pool.fish.length)
  const capacity = pool.food.length + MAX_WRACK
  const scraps = new Instances(blade(), mat.wrack, capacity)
  const tear = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
  scraps.geometry.setAttribute('tear', tear)
  const tilt = new Euler(0, 0, 0, 'YXZ')
  const slope = new Quaternion(),
    turn = new Quaternion()
  const colonies = [0, 1, 2].map((kind) => {
    const count = pool.anemones.filter((a) => a.kind === kind).length
    return animals((close) => polyp(kind, count, close), mat.anemone, count)
  })
  const origin = new Vector3(), inverse = new Quaternion()
  const lip = new Vector3(), point = new Vector3(), center = new Vector3(), forward = new Vector3()
  const gapes = mat.fish.uniforms.gapes.value
  // Suction draws the near fold to the mouth. Once the jaws close, the
  // uneaten part springs back to its current without moving its drift path.
  function drawIn(p, strip, size, eater, age) {
    const grip = strip.bites ? 1 - smooth(0.022, 0.16, age) : 1
    center.set(0, 0, 0)
    let total = 0
    for (let i = 0; i < p.fish.length; i++) {
      const f = p.fish[i]
      if (f !== eater && (!strip.bites || f.chasing !== strip.id)) continue
      forward.set(Math.sin(f.yaw), 0, Math.cos(f.yaw))
      const side = 0.008 * Math.sin(f.beat + 0.18 * 11.8)
      lip.set(side * forward.z, -0.003, -side * forward.x).addScaledVector(forward, 0.18).multiplyScalar(f.size).add(f)
      const gap = lip.distanceTo(strip)
      const reach = peckReach(strip.bites)
      const pull = f === eater ? grip : (1 - grip) * (1 - smooth(reach, reach + 0.086, gap))
      if (!pull) continue
      gapes[i] = f === eater ? 1 - smooth(0, 0.11, age) : pull
      // Keep the broad face ahead of the snout. Two approaching fish
      // share the pull until one closes its mouth.
      point.subVectors(lip, strip).addScaledVector(forward, -0.063 * size)
        .applyQuaternion(inverse.copy(turn).invert()).divideScalar(size)
      const u = clamp(0.5 + point.x / 0.13, 0.16, 0.84)
      const v = clamp(0.5 + point.z / 0.285, 0.04, 0.96)
      bladePoint(point, u, v).multiplyScalar(size).applyQuaternion(turn)
      const weight = pull * pull
      center.addScaledVector(lip.sub(point).sub(strip), weight)
      total += weight
    }
    center.divideScalar(Math.max(1, total)).add(strip)
  }
  const normals = pool.anemones.map((a) => new Quaternion().setFromUnitVectors(up, normal.copy(a.axis)))
  root.add(fish, scraps, snails.root, ...colonies, shrimp.root)
  function update(p, closeUp = 1) {
    for (const { mesh, near, far } of detail) mesh.geometry = closeUp > 0.26 ? near : far
    snails.update(p)
    shrimp.update(p)
    scraps.count = 0
    gapes.fill(0)
    for (const f of p.food) {
      const eater = f.nibbledBy && p.fish.find((a) =>
        a.id === f.nibbledBy && a.peck?.id === f.id && p.time - a.peck.time < 0.16)
      const elapsed = eater ? Math.max(0, p.time - eater.peck.time) : 0.16
      const closing = 1 - smooth(0, 0.13, elapsed)
      if (!f.bites && (!eater?.peck.last || closing < 0.01)) continue
      const tip = f.torn, part = tip ? 1 : f.fragment ? -1 : 0
      const age = tip ? p.time - (tip.afloat ?? tip.time) : 0
      const flight = tip && !f.grounded && !f.heldBy ? 1 - smooth(0, 1.64, age) : 0
      const flutter = f.heldBy ? 0.65 : f.grounded ? 0 :
        tip ? 0.65 * Math.sin(7.4 * age) : 0.39 * Math.sin(4.2 * p.time + f.x)
      const fold = tip ? 0.24 + 0.79 * tip.dry + 0.21 * Math.cos(age * 8) * flight : 0
      const scale = f.bites ? 0.25 * (1 + f.bites + (f.fragment ? 0 : closing)) : 0.5 * closing
      const size = scale * (tip ? 1 - 0.86 * smooth(0.76, 1, tip.wear) : 1)
      tear.setXYZW(scraps.count, f.nick, part, fold, tip ? Math.min(1, tip.wear + 0.87 * tip.dry) : 0)
      turn.setFromEuler(tilt.set(flutter, f.yaw, flutter * 0.64 + f.nick * TAU * flight))
      if (f.grounded && !f.heldBy) turn.premultiply(tiltAt(f.x, f.z, 0.096 * size, slope))
      if (f.grounded || f.heldBy) center.copy(f)
      else drawIn(p, f, size, eater, elapsed)
      scraps.place(center.x, center.y, center.z, size, size, size, turn, f.push > 0.63 ? 0xffd490 : 0xffffff)
    }
    for (const f of p.castUp) {
      const lift = f.lift
      tear.setXYZW(scraps.count, 0, 0, 0.36 * (1 - lift), 0)
      turn.setFromEuler(tilt.set(0.16 * lift, f.yaw + lift * 0.6, 0))
      turn.premultiply(tiltAt(f.x, f.z, 0.05, slope))
      scraps.place(f.x, f.y + 0.17 * lift, f.z, f.size * 0.64, f.size, f.size, turn, 0xb18846)
    }
    scraps.visible = !!scraps.count
    tear.needsUpdate = true
    scraps.flush()
    fish.count = 0
    for (let i = 0; i < p.fish.length; i++) {
      const f = p.fish[i]
      fish.place(f.x, f.y, f.z, f.size, f.size, f.size, f.yaw, 0xffffff)
      mat.fish.uniforms.beats.value[i] = f.beat
      mat.fish.uniforms.banks.value[i] = f.bank
    }
    fish.flush()
    for (const group of colonies) group.count = 0
    p.anemones.forEach((a, i) => {
      const radius = a.r * (0.77 + 0.23 * a.open)
      const height = radius * (0.28 + 0.72 * a.open)
      const group = colonies[a.kind], strike = group.geometry.attributes.strike
      if (a.from && (a.meal || (a.fedUntil > p.time && a.open < 0.98 && !a.retreat))) {
        origin.copy(a.from).sub(a).applyQuaternion(inverse.copy(normals[i]).invert())
        strike.setXYZW(group.count, origin.x / radius, origin.y / height, origin.z / radius, Math.max(0, p.time - a.catchAt))
      } else strike.setXYZW(group.count, 0, 0, 0, -1)
      group.place(a.x, a.y, a.z, radius, height, radius, normals[i], 0xffffff)
    })
    for (const group of colonies) {
      group.geometry.attributes.strike.needsUpdate = true
      group.flush()
    }
  }
  return { root, update }
}
