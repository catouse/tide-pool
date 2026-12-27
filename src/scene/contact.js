import { BufferAttribute, BufferGeometry, FrontSide, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from 'three'
import { Instances, Patch } from './geometry.js'
import { material } from './materials.js'
import { bed, surface, waterAt } from '../sim/habitat.js'
import { ledges } from '../sim/runoff.js'
import { dropHeight, MAX_SPILLS } from '../sim/shell-fill.js'
import { MAX_SHELLS, MAX_TRACKS } from '../sim/pool.js'
import { clamp, smooth } from '../sim/math.js'
import { beadOnShell } from './shells.js'
import { suspendedSand } from './silt.js'

// One batch of short banks, curved around each partly buried aperture.
// Their toes sink just below the actual bed, even on a sloping beach.
function sandBanks(sand) {
  const patch = new Patch()
  const columns = 21, rows = 6
  for (let i = 0; i < MAX_SHELLS; i++)
    patch.grid(columns, rows, (u, v) => patch.add(u, 0, v, 0xff00ff, u, v))
  const mesh = patch.mesh(sand)
  mesh.frustumCulled = false
  mesh.layers.set(1)
  const { geometry } = mesh
  const positions = geometry.attributes.position
  function update(p) {
    let count = 0, n = 0
    for (const s of p.shells) {
      if (s.owner || s.falling || s.burial < 0.004) continue
      count++
      for (let j = 0; j <= rows; j++) {
        const v = j / rows
        for (let i = 0; i <= columns; i++) {
          const u = i / columns
          const angle = s.yaw + (u - 0.5) * 4.71
          const irregular = Math.sin(19 * u + s.x * 7) + 0.48 * Math.sin(39 * u - s.z * 9)
          const r = (0.18 + 0.38 * v + 0.026 * irregular) * s.size
          const x = s.x + r * Math.sin(angle), z = s.z + r * Math.cos(angle)
          const ridge = Math.sin(Math.PI * u) * Math.sin(Math.PI * v) ** 2
          const h = ridge * s.size * Math.min(0.14, 1.66 * s.burial) * (1 + 0.19 * irregular)
          positions.setXYZ(n++, x, bed(x, z) + h - 0.006, z)
        }
      }
    }
    mesh.visible = count > 0
    if (!count) return
    positions.needsUpdate = true
    geometry.setDrawRange(0, count * columns * rows * 6)
    geometry.computeVertexNormals()
  }
  return { mesh, update }
}

// Soft ambient contact under a shell complements its sharper sun shadow.
// Drape the footprint over the same sloping sand as the walkers.
export function contacts(pool, shared, sand) {
  const side = 10,
    verts = (side + 1) ** 2
  const count = MAX_SHELLS + pool.crabs.length * 5 + MAX_TRACKS + 3
  const positions = new BufferAttribute(new Float32Array(count * verts * 3), 3)
  const opacity = new BufferAttribute(new Float32Array(count * verts), 1)
  const indices = [],
    kernel = []
  const geometry = new BufferGeometry()
  for (let j = 0; j <= side; j++) {
    for (let i = 0; i <= side; i++) {
      const x = (i * 2) / side - 1,
        z = (j * 2) / side - 1
      const d = Math.hypot(x * (1 + z * 0.31) - z * z * 0.19, z)
      const pit = Math.max(0, 1 - 2.1 * d * d)
      const lip = Math.max(0, 1 - Math.abs(d - 0.71) * 5) * (0.36 - 0.32 * z)
      kernel.push({ x, z, a: Math.max(0, 1 - x * x - z * z) ** 2, mark: pit - lip })
    }
  }
  for (let n = 0; n < count; n++) {
    for (let j = 0; j < side; j++)
      for (let i = 0; i < side; i++) {
        const a = n * verts + j * (side + 1) + i
        indices.push(a, a + side + 1, a + 1, a + 1, a + side + 1, a + side + 2)
      }
  }
  geometry.setIndex(indices)
  geometry.setAttribute('position', positions)
  geometry.setAttribute('opacity', opacity)
  const mesh = new Mesh(
    geometry,
    new ShaderMaterial({
      vertexShader: `
      attribute float opacity;
      varying float shade;
      void main() {
        shade=opacity;
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
      }
    `,
      fragmentShader: `
      varying float shade;
      void main() {
        vec3 color = shade < 0. ? vec3(.97,.88,.7) : vec3(.034,.044,.038);
        gl_FragColor=vec4(color,abs(shade));
      }
    `,
      transparent: true,
      depthWrite: false,
    }),
  )
  mesh.frustumCulled = false
  mesh.layers.set(1)
  const drop = material(
    shared,
    `
    void main() {
      vec3 n = normalize(N), v = normalize(cameraPosition - P);
      float edge = pow(max(0.,1.-dot(n,v)),1.6);
      float glint = smoothstep(.89,.98,dot(n,normalize(sun+v)));
      vec3 sky = mix(vec3(.03,.17,.21),vec3(.91,.99,1.),smoothstep(-.2,.6,n.y));
      gl_FragColor = vec4(mix(sky,vec3(1.),glint)*(.48+.52*day), .19+.66*edge+.74*glint);
    }
  `,
  )
  drop.side = FrontSide
  drop.transparent = true
  drop.depthWrite = false
  const bead = new Vector3()
  const bubbles = 22
  const capacity = 6 * 14 + ledges.length * 3 + MAX_SHELLS * (6 + bubbles) + MAX_SPILLS
  const drops = new Instances(new SphereGeometry(1, 9, 6), drop, capacity)
  drops.layers.set(1)
  const silt = suspendedSand(shared)
  const banks = sandBanks(sand)
  mesh.add(drops, silt.mesh, banks.mesh)
  let index = 0
  function draw(p, x, z, r, strength) {
    for (const q of kernel) {
      const px = x + q.x * r,
        pz = z + q.z * r
      positions.setXYZ(index, px, bed(px, pz, p) + 0.008, pz)
      opacity.setX(index++, q.a * strength)
    }
  }
  function track(p, mark) {
    const { x, z, size, yaw, life } = mark
    const y = bed(x, z, p)
    const sn = Math.sin(yaw),
      cs = Math.cos(yaw)
    const dx = (bed(x + 0.03, z, p) - y) / 0.03,
      dz = (bed(x, z + 0.03, p) - y) / 0.03
    const strength = Math.sqrt(life) * (0.19 + 0.21 * p.day) * (mark.drag ? 0.54 : 1)
    const w = mark.drag ? 0.092 : 0.038,
      h = mark.drag ? 0.135 : 0.068
    for (const q of kernel) {
      const u = (q.x * cs * w + q.z * sn * h) * size
      const v = (q.z * cs * h - q.x * sn * w) * size
      const berm = mark.drag ? Math.max(0, 1 - 5 * Math.abs(Math.abs(q.x) - 0.71)) * (1 - q.z ** 2) : 0
      positions.setXYZ(index, x + u, y + 0.006 + u * dx + v * dz + 0.012 * berm * life * size, z + v)
      opacity.setX(index++, (q.mark - 0.49 * berm) * strength)
    }
  }
  function drainShell(p, s, mesh) {
    if (!mesh || s.rinsed == null || p.time <= s.rinsed || p.time - s.rinsed > 8) return
    mesh.updateMatrix()
    for (let i = 0; i < 6; i++) {
      const phase = 2.4 * i + mesh.material.uniforms.phase.value
      const age = p.time - s.rinsed - (1 + Math.sin(phase)) * 2.6
      if (age < 0 || age >= 2.8) continue
      const t = smooth(0.25, 2.8, age)
      const turn = (i % 2 ? 1 : -1) * (0.07 + 0.38 * t)
      beadOnShell(mesh, 0.049 + 0.073 * i, turn, bead)
      if (bead.y < waterAt(p, bead.x, bead.z) || bead.y < bed(bead.x, bead.z, p)) continue
      const r = (0.016 + 0.005 * Math.cos(phase)) * s.size * smooth(0, 0.3, age) * (1 - smooth(0.79, 1, t))
      drops.place(bead.x, bead.y, bead.z, r, r * (1 + 0.69 * t), r, 0, 0xffffff)
    }
  }
  function update(p, shells) {
    silt.update(p)
    banks.update(p)
    // Each impact throws a few droplets. Derive their flight from the
    // simulation clock so they also freeze and reverse when scrubbing.
    drops.count = 0
    for (const d of p.spills) {
      const t = p.time - d.time
      if (!d.water || t < 0 || (d.landed && p.time >= d.landed)) continue
      const r = (0.026 + 0.005 * Math.sin(d.time * 41)) * d.size * Math.sqrt(d.water)
      drops.place(d.x + t * d.u, dropHeight(d, t), d.z + t * d.v, r, r * (1.1 + 4 * t), r, 0, 0xffffff)
    }
    if (shells) for (const s of p.shells) drainShell(p, s, shells.get(s.id))
    // The two streams round the shoulder, then curl inwards. Time and
    // strength belong to the wave, so rewinding restores the same beads.
    for (const e of p.eddies) {
      for (let i = 0; i < bubbles; i++) {
        const t = (p.time * 0.88 + 0.618 * i + 0.34 * (p.time - e.time)) % 1
        const side = i % 2 ? 1 : -1
        const turn = smooth(0.49, 1, t) * Math.PI
        const across = side * (0.53 + 0.54 * Math.cos(turn) + 0.17 * Math.sin(i * 3.9))
        const along = -0.81 + 2.11 * smooth(0, 0.74, t) + 0.54 * Math.sin(turn)
        const x = e.x + e.r * (along * e.u + across * e.v)
        const z = e.z + e.r * (along * e.v - across * e.u)
        const level = waterAt(p, x, z)
        if (level < surface(x, z, p) + 0.018) continue
        const r = (0.011 + 0.016 * Math.sin(17 * i) ** 2) * Math.sqrt(e.force) * Math.sin(Math.PI * t) ** 0.5
        drops.place(x, level - 0.34 * r, z, r, 0.78 * r, r, 0, 0xffffff)
      }
    }
    for (let i = 0; i < ledges.length; i++) {
      const a = ledges[i],
        b = p.drips[i]
      if (b.size) drops.place(b.x, b.y, b.z, b.size, b.size * b.stretch, b.size, 0, 0xffffff)
      if (p.level > a.y + 0.04) {
        // Two sizes of air bead cling to the uneven submerged lip.
        const r = 0.021 + 0.008 * Math.sin(0.73 * p.time + i * 3.1)
        drops.place(a.x, a.y, a.z, r, r * 1.05, r, 0, 0xffffff)
        drops.place(a.x + a.dz * 0.14, a.y + 0.022, a.z - a.dx * 0.14, r * 0.51, r * 0.51, r * 0.51, 0, 0xffffff)
      }
    }
    for (const hit of p.ripples) {
      const t = p.time - hit.time
      if (t < 0 || t > 0.48) continue
      const level = waterAt(p, hit.x, hit.z)
      for (let i = 0; i < 14; i++) {
        const a = i * 2.4 + hit.time
        const vy = (1.51 + 0.54 * Math.sin(i * 1.7)) * hit.strength
        const h = t * (vy - 5.6 * t)
        if (h < 0.005) continue
        const d = (hit.strength > 1 ? 0.24 : 0.036) + t * (0.81 + 0.52 * Math.cos(i * 2.1))
        const w = (0.01 + 0.006 * Math.sin(i * 3.6)) * hit.strength
        drops.place(
          hit.x + Math.sin(a) * d,
          level + h,
          hit.z + Math.cos(a) * d,
          w,
          w * (1 + 0.41 * Math.abs(vy - 11.2 * t)),
          w,
          0,
          0xffffff,
        )
      }
    }
    drops.visible = drops.count > 0
    if (drops.visible) drops.flush()
    index = 0
    for (const mark of p.tracks) track(p, mark)
    const shrimp = p.shrimp
    if (shrimp && shrimp.state !== 'away') {
      const shadow = 0.34 * (1 - smooth(0.079, 0.22, shrimp.y - bed(shrimp.x, shrimp.z, p)))
      for (let i = -1; i <= 1; i++) {
        const d = i * 0.081
        draw(p, shrimp.x + d * Math.sin(shrimp.yaw), shrimp.z + d * Math.cos(shrimp.yaw), 0.124, shadow)
      }
    }
    for (const s of p.shells) {
      const lift = (s.y - bed(s.x, s.z, p)) / s.size
      draw(p, s.x, s.z, s.size * 0.56, clamp(0.87 - lift, 0, 0.53))
    }
    for (const c of p.crabs) {
      draw(p, c.x, c.z, c.size * 0.49, 0.46)
      for (const foot of c.feet) draw(p, foot.x, foot.z, c.size * 0.094, 0.29 * (1 - c.tuck))
    }
    positions.needsUpdate = opacity.needsUpdate = true
    geometry.setDrawRange(0, (index / verts) * side * side * 6)
  }
  return { mesh, update }
}
