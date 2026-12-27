import { BufferAttribute, BufferGeometry, Points, ShaderMaterial } from 'three'
import { MAX_PLUMES } from '../sim/silt.js'
import { MAX_SPILLS } from '../sim/shell-fill.js'
import { MAX_TRACKS } from '../sim/pool.js'
import { WAKE_SAMPLES } from '../sim/shoal.js'
import { WAVE_SPEED, waveFront } from '../sim/current.js'
import { bed, surface, waterAt } from '../sim/habitat.js'
import { randomStream, smooth } from '../sim/math.js'

const pulse = (t) => smooth(0, 0.095, t) * (1 - smooth(0.14, 0.91, t))

// One depth-tested batch. Coarser suspended grains fall out before the soft
// cloud dissipates. Derive all motion from the plume to allow scrubbing.
export function suspendedSand(shared) {
  const rng = randomStream(4987)
  const flecks = Array.from({ length: 220 }, () => {
    const x = (rng() - 0.5) * 7.2,
      z = (rng() - 0.5) * 5.8
    return { x, z, y: bed(x, z), phase: rng() * 6.28, size: 0.004 + rng() * 0.009 }
  })
  const total = flecks.length * 2 + MAX_PLUMES * (31 + 4) + 6 * 16 + 8 * WAKE_SAMPLES + MAX_TRACKS * 12 + 2 * 5 + MAX_SPILLS * 4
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
        if(pigment.y < 0.) {
          float core=pow(weight,14.);
          vec3 light=mix(vec3(.018,.34,.88),vec3(.3,.96,1.),core);
          gl_FragColor=vec4(light,pigment.x*(.36*weight*weight+.64*core));
          return;
        }
        if(pigment.y>2.) {
          vec3 grain = mix(vec3(.14,.066,.023),vec3(.94,.69,.36),pigment.y-2.);
          grain += .32*(1.-smoothstep(.0,.26,length(uv-vec2(-.09,.11))));
          gl_FragColor=vec4(grain*(.54+.46*day),pigment.x*smoothstep(.0,.7,weight));
          return;
        }
        vec3 c=pigment.y>1. ? vec3(.38,.54,.11) : mix(vec3(.84,.73,.51),vec3(.98,1.,.91),pigment.y);
        gl_FragColor=vec4(c*(.54+.46*day),pigment.x*weight*weight);
      }`,
    }),
  )
  mesh.frustumCulled = false
  mesh.layers.set(1)
  function update(p) {
    let n = 0
    const dark = 1 - smooth(0.025, 0.32, p.day)
    // A flash is derived only from a disturbance already present in the
    // simulation. Rewinding needs no separate timer or particle history.
    function flash(x, y, z, size, strength) {
      const level = waterAt(p, x, z)
      const floor = surface(x, z)
      if (level - floor < 0.038 || strength < 0.006) return
      pos.setXYZ(n, x, Math.min(level - 0.018, Math.max(floor + 0.014, y)), z)
      style.setXYZ(n++, size, dark * strength, -1)
    }
    for (const grain of flecks) {
      const depth = p.level - grain.y
      if (depth < 0.14) continue
      const a = p.time * 0.36 + grain.phase
      const y = grain.y + depth * (0.45 + 0.34 * Math.sin(a * 0.4 + grain.z))
      pos.setXYZ(n, grain.x + 0.17 * Math.cos(a), y, grain.z + 0.13 * Math.sin(a * 0.88))
      style.setXYZ(n++, grain.size, 0.14 + 0.24 * Math.sin(a * 2.5) ** 4, 1)
      if (dark && p.breaker) {
        const age = (waveFront(p, grain.x) - grain.z) / WAVE_SPEED
        if (age > 0 && age < 0.91) {
          flash(
            grain.x,
            p.level - 0.062 - 0.044 * Math.sin(a),
            grain.z + age * 0.32,
            grain.size * 11,
            0.78 * pulse(age),
          )
        }
      }
    }
    // Loose pieces lift from either side of the mouth on a rasping stroke.
    for (const s of p.snails) {
      if (!s.trip?.feeding) continue
      const { x, y, z } = s.trip.mouth
      const sn = Math.sin(s.yaw), cs = Math.cos(s.yaw)
      for (let i = 0; i < 5; i++) {
        const t = (p.time * 5.4 / (Math.PI * 2) + 0.19 * i) % 1
        const drift = (i % 2 ? -1 : 1) * t * (0.055 + i * 0.032)
        const depth = Math.min(p.level - 0.015, y + 0.077 * t + 0.058 * Math.sin(t * Math.PI))
        if (depth < y) continue
        pos.setXYZ(n, x + cs * drift - 0.09 * t * sn, depth, z - sn * drift - 0.09 * t * cs)
        style.setXYZ(n++, 0.008 + 0.002 * i, 0.84 * Math.sin(t * Math.PI), 2)
      }
    }
    // A claw on exposed sand throws grains, but no suspended cloud.
    for (const mark of p.tracks) {
      const age = p.time - mark.time
      if (!mark.sift || age < 0 || age > 0.38 || waterAt(p, mark.x, mark.z) > mark.y + 0.025) continue
      for (let i = 0; i < 12; i++) {
        const a = mark.yaw + (i % 2 ? 1 : -1) * (1.74 + 0.6 * Math.sin(3.3 * i))
        const d = age * (0.48 + 0.29 * Math.cos(i * 2.4))
        const x = mark.x + d * Math.sin(a), z = mark.z + d * Math.cos(a)
        const y = mark.y + age * (0.64 + 0.23 * Math.sin(i * 7.1) - age * 2.4)
        if (y < bed(x, z)) continue
        pos.setXYZ(n, x, y, z)
        style.setXYZ(n++, 0.017, 0.83 * (1 - smooth(0.21, 0.38, age)), 0.33)
      }
    }
    for (const d of p.spills) {
      const t = p.time - d.time
      if (!d.grit || t < 0) continue
      const fall = Math.min(t, Math.sqrt(Math.max(0, d.y - bed(d.x, d.z)) / 3.2))
      for (let j = 0; j < 4; j++) {
        const a = j * 2.4 + d.time * 53
        const x = d.x + fall * (d.u + 0.22 * Math.cos(a)), z = d.z + fall * (d.v + 0.22 * Math.sin(a))
        const y = d.y + 0.16 * t * Math.sin(2 * a) - 3.2 * t * t
        pos.setXYZ(n, x, Math.max(bed(x, z) + 0.009, y), z)
        style.setXYZ(n++, (0.017 + 0.005 * Math.cos(a)) * d.size,
          Math.sqrt(d.grit) * (1 - smooth(0.54, 0.85, t)), 2.5 + 0.49 * Math.sin(a))
      }
    }
    for (const puff of p.silt) {
      const t = p.time - puff.born
      if (t < 0) continue
      const w = puff.amount
      const age = smooth(0, 1.96, t)
      const r = (0.061 + 0.44 * Math.sqrt(age)) * w
      const level = waterAt(p, puff.x, puff.z)
      for (let j = 0; j < 31; j++) {
        const fine = j < 6
        const spray = !fine && puff.across != null
        const spin = j * 2.399 + puff.born * 13
        const a = spray ? puff.across + (j % 2 ? 1 : -1) * (1.7 + 0.51 * Math.sin(spin)) : spin
        const d = spray ? (0.044 + 0.55 * t) * (0.71 + 0.29 * Math.cos(spin)) : r * (0.44 + 0.52 * Math.sin(j * 31.1))
        const y = puff.y + (fine ? 0.004 : (spray ? 0.57 : 0.24) * (1 + 0.45 * Math.cos(j)) * t * (1 - 1.76 * t) * w)
        if (y > level || (!fine && t > 0.6)) continue
        const opacity = fine ? 0.18 * (1 - age) ** 2 : 0.81 * (1 - smooth(0.19, 0.6, t))
        pos.setXYZ(n, puff.x + Math.sin(a) * d, y, puff.z + Math.cos(a) * d)
        style.setXYZ(n++, fine ? r * 2.1 : 0.009 + 0.011 * w, opacity * w, fine ? 0.08 : 0.56)
      }
      if (dark && w > 0.29 && t < 1.16) {
        for (let i = 0; i < 4; i++) {
          const a = puff.born * 11.43 + i * 2.4
          const d = (0.052 + t * 0.16) * w
          flash(
            puff.x + Math.sin(a) * d,
            puff.y + 0.058 + 0.034 * Math.sin(a * 3.7),
            puff.z + Math.cos(a) * d,
            0.046 + 0.022 * w,
            0.76 * w * pulse(t - 0.08 * i),
          )
        }
      }
    }
    if (dark) {
      for (const f of p.fish) {
        if (!f.wake) continue
        const { trail, strength } = f.wake
        for (let i = 0; i < trail.length; i++) {
          const { x, y, z, u, v, born } = trail[i]
          const age = p.time - born
          const light = pulse(age) * strength * (1 - 0.49 * i / WAKE_SAMPLES)
          if (light <= 0.006) continue
          const size = f.size * (0.086 + 0.053 * Math.cos(i * 2.4 + born) ** 2 + 0.033 * age)
          flash(x + u * age * 0.14, y + 0.044 * age, z + v * age * 0.14, size, light)
        }
      }
      for (const r of p.ripples) {
        const t = p.time - r.time
        if (t < 0 || t > 1.52) continue
        // Match the radial speed of the surface shader. A small drop only
        // excites a few organisms close to its point of impact.
        const count = Math.min(16, Math.ceil(16 * r.strength))
        for (let i = 0; i < count; i++) {
          const a = r.time * 3.83 + 2.399 * i
          const delay = 0.036 + i * 0.035
          const light = pulse(t - delay)
          if (!light) continue
          const d = 1.36 * delay + 0.09 * (t - delay)
          const x = r.x + d * Math.cos(a),
            z = r.z + d * Math.sin(a)
          flash(
            x,
            waterAt(p, x, z) - 0.065 - 0.041 * Math.cos(4 * a),
            z,
            0.098 + 0.049 * Math.sin(3.2 * a),
            0.82 * light * Math.sqrt(r.strength),
          )
        }
      }
    }
    geo.setDrawRange(0, n)
    pos.needsUpdate = style.needsUpdate = true
  }
  return { mesh, update }
}
