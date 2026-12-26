import { BufferAttribute, BufferGeometry, Points, ShaderMaterial } from 'three'
import { MAX_PLUMES } from '../sim/silt.js'
import { bed, waterAt } from '../sim/habitat.js'
import { randomStream, smooth } from '../sim/math.js'

// One depth-tested batch. Coarser suspended grains fall out before the soft
// cloud dissipates. Derive all motion from the plume to allow scrubbing.
export function suspendedSand(shared) {
  const rng = randomStream(4987)
  const flecks = Array.from({ length: 220 }, () => {
    const x = (rng() - 0.5) * 7.2,
      z = (rng() - 0.5) * 5.8
    return { x, z, y: bed(x, z), phase: rng() * 6.28, size: 0.004 + rng() * 0.009 }
  })
  const total = flecks.length + MAX_PLUMES * 31
  const geo = new BufferGeometry()
  const pos = new BufferAttribute(new Float32Array(total * 3), 3)
  const style = new BufferAttribute(new Float32Array(total * 3), 3)
  geo.setAttribute('position', pos)
  geo.setAttribute('style', style)
  const mesh = new Points(
    geo,
    new ShaderMaterial({
      uniforms: shared,
      transparent: true,
      depthWrite: false,
      vertexShader: `
      attribute vec3 style;
      uniform float screenHeight;
      varying vec2 pigment;
      void main(){
        vec4 point=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*point;
        gl_PointSize=clamp(.5*screenHeight*projectionMatrix[1][1]*style.x/-point.z,1.1,166.);
        pigment=style.yz;
      }`,
      fragmentShader: `
      varying vec2 pigment;
      uniform float day;
      void main(){
        vec2 uv=gl_PointCoord-.5;
        float weight=max(0.,1.-4.*dot(uv,uv));
        vec3 c=mix(vec3(.84,.73,.51),vec3(.98,1.,.91),pigment.y);
        gl_FragColor=vec4(c*(.54+.46*day),pigment.x*weight*weight);
      }`,
    }),
  )
  mesh.frustumCulled = false
  mesh.layers.set(1)
  function update(p) {
    let n = 0
    for (const grain of flecks) {
      const depth = p.level - grain.y
      if (depth < 0.14) continue
      const a = p.time * 0.36 + grain.phase
      const y = grain.y + depth * (0.45 + 0.34 * Math.sin(a * 0.4 + grain.z))
      pos.setXYZ(n, grain.x + 0.17 * Math.cos(a), y, grain.z + 0.13 * Math.sin(a * 0.88))
      style.setXYZ(n++, grain.size, 0.14 + 0.24 * Math.sin(a * 2.5) ** 4, 1)
    }
    for (const puff of p.silt) {
      const t = p.time - puff.born
      if (t < 0) continue
      const w = puff.amount
      const age = smooth(0, 1.96, t)
      const r = (0.061 + 0.44 * Math.sqrt(age)) * w
      const level = waterAt(p, puff.x, puff.z)
      for (let j = 0; j < 31; j++) {
        const a = j * 2.399 + puff.born * 13
        const fine = j < 6
        const d = r * (0.44 + 0.52 * Math.sin(j * 31.1))
        const y = puff.y + (fine ? 0.004 : (0.24 + 0.13 * Math.cos(j)) * t * (1 - 1.76 * t) * w)
        if (y > level || (!fine && t > 0.6)) continue
        const opacity = fine ? 0.18 * (1 - age) ** 2 : 0.81 * (1 - smooth(0.19, 0.6, t))
        pos.setXYZ(n, puff.x + Math.sin(a) * d, y, puff.z + Math.cos(a) * d)
        style.setXYZ(n++, fine ? r * 2.1 : 0.009 + 0.011 * w, opacity * w, fine ? 0.08 : 0.56)
      }
    }
    geo.setDrawRange(0, n)
    pos.needsUpdate = style.needsUpdate = true
  }
  return { mesh, update }
}
