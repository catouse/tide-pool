import { DataTexture, Group, LinearFilter, Quaternion, RedFormat, Vector3 } from 'three'
import { sites, TILE } from '../sim/grazing.js'
import { surface } from '../sim/habitat.js'
import { mix, noise, smooth, TAU } from '../sim/math.js'
import { Instances, Patch } from './geometry.js'

function topShell() {
  const p = new Patch()
  // Fine spiral sutures on a squat, worn spire, with a checked lip.
  p.grid(
    84,
    66,
    (u, v) => {
      const a = TAU * u
      const t = 4.8 * v - u
      const ridge = Math.cos(t * TAU)
      const groove = smooth(0.58, 1, ridge)
      const rim = smooth(0.84, 1, v)
      const r = 0.254 * v ** 0.87 * (1 - 0.078 * groove - 0.067 * rim + 0.009 * Math.sin(t * TAU * 7))
      const h = 0.115 + 0.365 * (1 - v ** 1.28) - 0.02 * groove * smooth(0, 0.12, v) - 0.052 * rim
      const speck = noise(7.85 * Math.cos(a) + v * 13, 7.85 * Math.sin(a) - v * 8)
      const fleck = Math.sin(a * 15 + v * 9 + Math.sin(a * 5) * 0.82 + 2.25 * speck) + 0.42 * Math.sin(t * TAU * 3)
      const tint =
        v < 0.1 ? 0xd9ac72 : rim > 0.78 ? 0xe8c994 : fleck > 0.2 ? 0xf2c683 : fleck > -0.08 ? 0xa45c32 : 0x522f29
      p.add(
        r * Math.cos(a),
        h,
        r * Math.sin(a) - 0.26 * h + 0.009,
        tint,
        u,
        v,
        (1 - 0.48 * groove) * (0.69 + 0.36 * speck + 0.13 * Math.cos(43 * a + v * 11)),
      )
    },
    true,
  )
  p.oval(0, 0.089, -0.019, 0.219, 0.084, 0.225, 0x773d21, 26, 9)
  return p.geometry()
}

function foot() {
  const p = new Patch()
  p.oval(0, 0.022, 0.017, 0.131, 0.054, 0.333, 0xb89b64, 24, 10)
  p.grid(
    28,
    24,
    (u, v) => {
      const a = u * TAU,
        sn = Math.sin(a),
        cs = Math.cos(a)
      const taper = 1 - 0.34 * smooth(0.64, 1, v)
      const skin = noise(9.6 * cs + v * 5, 9.3 * sn + v * 14)
      const width = (0.105 + 0.013 * Math.sin(v * 14)) * taper
      const x = cs * width,
        z = 0.053 + v * 0.338
      const y = (0.069 + 0.081 * sn + 0.004 * Math.sin(33 * v)) * taper
      const tint = v > 0.93 ? 0xba9350 : skin > 0.73 ? 0xd4b981 : skin < 0.36 ? 0x342c1d : 0x7f6e43
      p.add(x, y, z, tint, u, v, 0.71 + 0.29 * sn)
    },
    true,
  )
  p.oval(0, 0.034, 0.387, 0.067, 0.06, 0.023, 0x99733d, 18, 8)
  for (const side of [-1, 1]) {
    p.oval(0.083 * side, 0.098, 0.301, 0.025, 0.032, 0.025, 0xe2c07a)
    p.oval(0.091 * side, 0.113, 0.315, 0.014, 0.014, 0.014, 0x201e18)
    p.oval(0.088 * side, 0.121, 0.324, 0.004, 0.004, 0.004, 0xfaf2cf, 7, 5)
    for (let i = 0; i < 9; i++)
      p.oval(
        side * (0.081 + 0.029 * Math.sin(i * 0.4)),
        0.058,
        0.27 - i * 0.052,
        0.013,
        0.014,
        0.022,
        0xe2cb8b,
        7,
        5,
      )
  }
  return p.geometry()
}

function palp() {
  const p = new Patch()
  p.tube([
    [0, 0, 0, 0.019, 0x726843],
    [0, 0.031, 0.091, 0.015, 0x998357],
    [0, 0.044, 0.139, 0.009, 0xffda8c],
    [0, 0.039, 0.208, 0.004, 0xe0c091],
  ])
  return p.geometry()
}

export function createSnails(mat) {
  const texture = new DataTexture(null, TILE * sites.length, TILE, RedFormat)
  texture.magFilter = texture.minFilter = LinearFilter
  mat.basalt.uniforms.grazed.value = texture
  const root = new Group()
  const shells = new Instances(topShell(), mat.wet, sites.length)
  const bodies = new Instances(foot(), mat.wet, sites.length)
  const antennae = new Instances(palp(), mat.wet, 2 * sites.length)
  root.add(shells, bodies, antennae)
  const up = new Vector3(0, 1, 0),
    normal = new Vector3(),
    base = new Vector3(),
    toward = new Vector3(),
    tip = new Vector3()
  const pose = new Quaternion(),
    tilt = new Quaternion(),
    rotation = new Quaternion()
  let stamp
  function update(p) {
    const t = Math.floor(p.tick / 15)
    if (t !== stamp || texture.image.data !== p.grazed) {
      texture.image.data = p.grazed
      texture.needsUpdate = true
      stamp = t
    }
    shells.count = bodies.count = antennae.count = 0
    for (let i = 0; i < p.snails.length; i++) {
      const s = p.snails[i],
        r = s.size,
        d = r * 0.19
      normal
        .set(surface(s.x - d, s.z) - surface(s.x + d, s.z), 2 * d, surface(s.x, s.z - d) - surface(s.x, s.z + d))
        .normalize()
      pose.setFromUnitVectors(up, normal).multiply(rotation.setFromAxisAngle(up, s.yaw))
      let stretch = 0.5 + s.active * (0.48 + 0.052 * Math.sin(p.time * 3.4 + i))
      shells.place(s.x, s.y - 0.012 * (1 - s.active), s.z, r, r, r, pose, i ? 0xc2d3e8 : 0xffffff)
      if (s.reach && s.trip) {
        // Keep the shell on the slope. Only the head lifts to the rib.
        toward.copy(s.trip.mouth).sub(s)
        tip.set(0, 0.034, 0.405).applyQuaternion(pose)
        const length = toward.length() / (tip.length() * r)
        tilt.setFromUnitVectors(tip.normalize(), toward.normalize()).multiply(pose)
        pose.slerp(tilt, s.reach)
        stretch = mix(stretch, length + 0.008 * Math.sin(5.4 * p.time), s.reach)
      }
      bodies.place(s.x, s.y, s.z, r, r * stretch, r * stretch, pose, 0xffffff)
      for (const side of [-1, 1]) {
        base.set(r * side * 0.06, r * stretch * 0.101, r * stretch * 0.292).applyQuaternion(pose)
        const yaw = side * (0.61 + 0.51 * s.reach + 0.29 * Math.sin(p.time * 1.85 + i + side))
        rotation.setFromAxisAngle(up, yaw).premultiply(pose)
        antennae.place(s.x + base.x, s.y + base.y, s.z + base.z, r, r, r * stretch, rotation, 0xffffff)
      }
    }
    shells.flush()
    bodies.flush()
    antennae.flush()
  }
  return { root, update }
}
