import { BufferAttribute, BufferGeometry, Mesh, ShaderMaterial } from 'three'
import { bed } from '../sim/habitat.js'
import { MAX_SHELLS } from '../sim/pool.js'
import { clamp } from '../sim/math.js'

// Soft ambient contact under a shell complements its sharper sun shadow.
// Drape the footprint over the same sloping sand as the walkers.
export function contacts(pool, camera) {
  const side = 10,
    verts = (side + 1) ** 2
  const count = MAX_SHELLS + pool.crabs.length * 5
  const positions = new BufferAttribute(new Float32Array(count * verts * 3), 3)
  const opacity = new BufferAttribute(new Float32Array(count * verts), 1)
  const indices = [],
    kernel = []
  const geometry = new BufferGeometry()
  for (let j = 0; j <= side; j++) {
    for (let i = 0; i <= side; i++) {
      const x = (i * 2) / side - 1,
        z = (j * 2) / side - 1
      kernel.push({ x, z, a: Math.max(0, 1 - x * x - z * z) ** 2 })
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
      void main() { gl_FragColor=vec4(.034,.044,.038,shade); }
    `,
      transparent: true,
      depthWrite: false,
    }),
  )
  mesh.frustumCulled = false
  mesh.layers.set(1)
  camera.layers.enable(1)
  let index = 0
  function draw(x, z, r, strength) {
    for (const q of kernel) {
      const px = x + q.x * r,
        pz = z + q.z * r
      positions.setXYZ(index, px, bed(px, pz) + 0.008, pz)
      opacity.setX(index++, q.a * strength)
    }
  }
  function update(p) {
    index = 0
    for (const s of p.shells) {
      const lift = (s.y - bed(s.x, s.z)) / s.size
      draw(s.x, s.z, s.size * 0.56, clamp(0.87 - lift, 0, 0.53))
    }
    for (const c of p.crabs) {
      draw(c.x, c.z, c.size * 0.49, 0.46)
      for (const foot of c.feet) draw(foot.x, foot.z, c.size * 0.094, 0.29 * (1 - c.tuck))
    }
    positions.needsUpdate = opacity.needsUpdate = true
    geometry.setDrawRange(0, (index / verts) * side * side * 6)
  }
  return { mesh, update }
}
