import { Float32BufferAttribute, Group, Matrix4, Quaternion, Vector3 } from 'three'
import { mix, smooth, TAU } from '../sim/math.js'
import { sweep } from '../sim/shrimp.js'
import { Patch } from './geometry.js'
import { material } from './materials.js'

const skin = /* glsl */ `
  uniform bool glass, shadowPass;
  void main() {
    if(shadowPass) { gl_FragColor=vec4(0.); return; }
    vec3 v = normalize(cameraPosition-P), n=normalize(N);
    if(dot(n,v)<0.) n=-n;
    float edge=pow(1.-dot(n,v),1.8);
    vec3 color=C;
    float alpha=1.;
    if(glass) {
      vec2 q=local.xz*vec2(3.7,5.3) + local.y*vec2(-3.1,4.7);
      vec3 grainy=texture2D(grain,q).rgb;
      float fleck=smoothstep(.59,.73,grainy.r*.49+grainy.g*.64);
      float scale=smoothstep(.43,.71,field(q*.76));
      color=mix(color,vec3(.59,.069,.008),.58*fleck+.27*scale);
      color+=vec3(.17,.28,.39)*edge;
      n=normalize(n+.064*(grainy-.5));
      alpha=.55+.27*edge+.14*fleck;
    } else {
      vec3 dust=texture2D(grain,local.xz*4.87+local.y*3.54).rgb;
      color*=.67+.59*dust.b+.18*dust.g;
      n=normalize(n+.09*(dust-.5));
    }
    vec3 lit=shade(color,n,glass?153.:94.,glass?.71:.22,.94);
    if(!glass && C.r<.028) {
      float shine=smoothstep(.948,.99,dot(n,normalize(.74*v+vec3(-.36,.49,.19))));
      lit+=vec3(.8,.94,1.)*(shine+.12*edge);
    }
    gl_FragColor=vec4(lit,alpha);
  }
`

const ivory = 0xffedc2, ochre = 0xfa8c37, rust = 0x9e3318, mint = 0x99ccb3
const lengths = [0.053, 0.057, 0.057, 0.049, 0.054, 0.07]
const widths = [0.074, 0.079, 0.075, 0.065, 0.054, 0.044]

// Two draws share one skeleton. The transparent plates lie over a
// narrow opaque gut, joint stripes and moving pairs of swimming legs.
export function createShrimp(shared) {
  const root = new Group()
  const joints = Array.from({ length: 24 }, () => new Matrix4())
  const body = new Patch(), shell = new Patch()
  const bones = new Map([[body, []], [shell, []]])
  function bind(index) {
    for (const [patch, labels] of bones)
      while (labels.length < patch.p.length / 3) labels.push(index)
  }
  // Cephalothorax, toothed rostrum and the amber patch behind the eyes.
  shell.grid(32, 24, (u, v) => {
    const a = u * TAU, side = Math.sin(a), up = Math.cos(a)
    const w = 0.082 * (0.91 + 0.14 * Math.sin(Math.PI * v)) *
      (1 - 0.84 * smooth(0.69, 1, v)) * (0.67 + 0.33 * smooth(0, 0.12, v))
    const y = 0.032 + up * w + v * 0.012 - 0.013 * side ** 2
    const z = -0.111 + v * 0.316 + 0.019 * up * v + 0.013 * Math.sin(3 * a) * (1 - v)
    const stripe = Math.abs(v - 0.53 - 0.24 * up)
    const tint = stripe < 0.045 || v < 0.08 ? rust : stripe < 0.085 ? ivory : 0xeab073
    shell.add(w * side, y, z, tint, u, v)
  }, true)
  body.tube([
    [0, 0.027, -0.102, 0.031, rust], [0, 0.026, -0.048, 0.048, 0x9c361f],
    [0, 0.02, 0.027, 0.062, 0xc45022], [0, 0.034, 0.112, 0.041, ochre],
    [0, 0.035, 0.166, 0.024, 0xc0683c],
  ], 18)
  body.tube([
    [0, 0.109, -0.082, 0.003, rust], [0, 0.119, 0.009, 0.005, ochre],
    [0, 0.124, 0.056, 0.004, ivory], [0, 0.106, 0.136, 0.005, rust],
  ], 6)
  body.tube([
    [0, 0.112, 0.072, 0.01, ivory],
    [0, 0.11, 0.14, 0.012, ochre],
    [0, 0.087, 0.214, 0.009, rust],
    [0, 0.104, 0.308, 0.0016, ivory],
  ], 7)
  for (let i = 0; i < 6; i++) {
    const z = 0.158 + i * 0.021, y = 0.092 + 0.008 * Math.cos(i)
    body.tube([[0, y, z, 0.006, ochre], [0, y + 0.017, z + 0.012, 0.0008, ivory]], 5)
  }
  for (const side of [-1, 1]) {
    for (let k = 0; k < 12; k++) {
      const t = k / 11
      const x = side * (0.07 + 0.01 * Math.sin(3.4 * t))
      const y = 0.024 + 0.046 * Math.sin(4.3 * t + side * 0.16)
      const z = -0.066 + 0.201 * t
      const r = k % 4 ? 0.0034 : 0.0056
      body.oval(x, y, z, r, r, r, k % 3 ? rust : ivory, 6, 4)
    }
    body.tube([
      [0.028 * side, 0.033, 0.151, 0.019, rust],
      [0.053 * side, 0.054, 0.182, 0.014, ivory],
      [0.064 * side, 0.083, 0.19, 0.017, ochre],
    ], 10)
    body.oval(0.065 * side, 0.084, 0.192, 0.025, 0.028, 0.026, 0x142125, 18, 12)
    body.tube([
      [0.061 * side, 0, -0.077, 0.009, ivory],
      [0.082 * side, 0.023, 0.037, 0.006, ochre],
      [0.068 * side, 0.027, 0.141, 0.004, ivory],
      [0.02 * side, 0.016, 0.173, 0.003, ochre],
    ])
    body.tube([
      [0.031 * side, 0.047, 0.176, 0.007, rust],
      [0.045 * side, 0.057, 0.259, 0.004, ivory],
      [0.09 * side, 0.064, 0.348, 0.002, ochre],
      [0.108 * side, 0.045, 0.411, 0.001, ivory],
    ], 5)
  }
  bind(0)
  for (let i = 0; i < lengths.length; i++) {
    const d = lengths[i], r = widths[i]
    const rear = widths[i + 1] ?? 0.03
    // Each plate overlaps the start of the next. A rounded skirt hangs
    // over the swimming legs, leaving their tips free below the abdomen.
    shell.grid(28, 14, (u, v) => {
      const a = u * TAU, side = Math.sin(a), up = Math.cos(a)
      const w = mix(r, rear, v) * (1.02 + 0.052 * Math.sin(v * Math.PI) - 0.17 * smooth(0.84, 1, v))
      const y = w * (0.92 * up - 0.21 * side * side)
      const z = -d * (1.39 * v - 0.18) - 0.014 * side ** 2 * v
      const stripe = Math.abs(v - 0.71 + 0.12 * Math.cos(3 * a))
      const tint = stripe < 0.094 ? rust : v > 0.82 || stripe < 0.13 ? ivory : i % 2 ? 0xf09e4a : 0xfecd86
      shell.add(side * w, y, z, tint, u, v)
    }, true)
    body.tube([
      [0, 0.003, 0.01, 0.62 * r, 0xb6522b], [0, 0.006, -0.63 * d, 0.66 * r, 0xe69a62],
      [0, 0, -1.21 * d, 0.59 * rear, 0xb85825],
    ], 12)
    body.tube([[0, r * 0.89, 0.006, 0.004, ivory], [0, rear * 0.86, -d, 0.0045, rust]], 6)
    const band = []
    for (let n = 0; n <= 16; n++) {
      const a = (n / 16 - 0.5) * 3.48
      band.push([r * Math.sin(a) * 0.91, r * Math.cos(a) * 0.86, -d * (0.94 - 0.19 * Math.abs(a)),
        0.0035 + 0.0015 * Math.cos(7 * a), n % 4 === 0 ? ivory : rust])
    }
    body.tube(band, 5)
    for (const side of [-1, 1]) for (let j = 0; j < 5; j++) {
      const a = 0.51 + 0.27 * j
      const size = j === 2 ? 0.006 : 0.003
      body.oval(side * r * Math.sin(a), r * (Math.cos(a) - 0.13), -d * (0.18 + 0.074 * j),
        size, size, size, j % 2 ? rust : ivory, 6, 4)
    }
    bind(i + 1)
  }
  // Five flattened, veined blades spread as the abdomen curls under.
  for (let j = -2; j <= 2; j++) {
    const yaw = j * 0.42, x = -Math.sin(yaw), z = -Math.cos(yaw)
    shell.oval(x * 0.055, 0, z * 0.055, 0.034, 0.009, 0.084, j ? mint : ochre, 12, 8, yaw)
    body.tube([
      [0, 0.003, 0, 0.005, rust],
      [x * 0.081, 0.009, z * 0.081, 0.003, ochre],
      [x * 0.13, 0.003, z * 0.13, 0.002, ivory],
    ], 5)
  }
  bind(7)
  for (let i = 0; i < 5; i++) {
    for (const side of [-1, 1])
      body.tube([
        [side * 0.024, 0, 0, 0.007, ochre],
        [side * 0.036, -0.047, -0.01, 0.009, 0xdfaa6f],
        [side * 0.042, -0.071, -0.057, 0.002, ivory],
      ], 6)
    bind(8 + i)
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      body.tube([
        [0, 0, 0, 0.01, rust], [side * 0.067, -0.058, -0.056, 0.007, ivory],
        [side * 0.113, -0.042, 0, 0.006, ochre], [side * 0.132, -0.112, 0.024, 0.004, ivory],
        [side * 0.146, -0.134, 0.043, 0.002, rust],
      ], 6)
      bind(13 + (side === 1 ? 3 : 0) + i)
    }
    const whisker = []
    for (let i = 0; i <= 22; i++) {
      const t = i / 22
      whisker.push([side * (0.09 * t + 0.21 * t * t), 0.083 * Math.sin(t * 3.9),
        t * 0.51, mix(0.0041, 0.0011, t), i % 5 === 1 ? ochre : ivory])
    }
    body.tube(whisker, 5)
    bind(side < 0 ? 19 : 20)
    body.tube([
      [0, 0, 0, 0.011, rust], [side * 0.043, -0.025, 0.038, 0.009, ivory],
      [side * 0.052, 0.012, 0.082, 0.007, ochre], [0, 0, 0.139, 0.009, ivory],
      [side * 0.012, 0.005, 0.162, 0.005, ochre], [0, 0, 0.18, 0.002, ivory],
    ], 7)
    body.tube([[0, 0, 0.14, 0.005, rust], [-side * 0.009, 0, 0.161, 0.004, ochre],
      [0, 0, 0.177, 0.002, ivory]], 5)
    bind(side < 0 ? 21 : 22)
  }
  body.oval(0, 0, 0, 0.028, 0.009, 0.039, 0x9bb734, 8, 5)
  bind(23)
  for (const [patch, labels] of bones) {
    const glass = patch === shell
    const mat = material(shared, skin, { joints, glass }, { SHRIMP: joints.length })
    mat.transparent = glass
    mat.forceSinglePass = true
    const mesh = patch.mesh(mat)
    mesh.geometry.setAttribute('joint', new Float32BufferAttribute(labels, 1))
    root.add(mesh)
  }
  return { root, update: animate(root, joints) }
}

function animate(root, joints) {
  const axis = new Vector3(0, 0, 1), start = new Vector3(), end = new Vector3(), scale = new Vector3()
  const aim = new Quaternion(), turn = new Matrix4()
  const fork = new Vector3()
  return (p) => {
    const s = p.shrimp
    root.visible = s.state !== 'away'
    if (!root.visible) return
    root.position.copy(s)
    root.scale.setScalar(s.size)
    root.rotation.y = s.yaw
    const swim = smooth(0.05, 0.44, s.speed)
    const beat = s.beat
    for (let i = 0; i < lengths.length; i++) {
      const bend = (i === 0 ? 0.32 : i === 5 ? 0.11 : -0.217) * (1 - swim * 0.56)
      const tail = bend + 0.024 * Math.sin(beat * 0.52 - 0.67 * i) - s.flick * 0.51
      const joint = joints[i + 1].makeRotationX(tail)
      joint.setPosition(0, i ? 0 : 0.032, i ? -lengths[i - 1] : -0.077)
      joint.premultiply(joints[i])
      if (i < 5) joints[8 + i].makeRotationX((0.27 + 0.57 * swim) * Math.sin(beat - i * 1.23))
        .setPosition(0, -0.029, -0.022).premultiply(joint)
    }
    joints[7].makeRotationX(0.25 + 0.16 * Math.sin(beat * 0.5) + 0.18 * s.flick)
      .scale(scale.set(1 + 0.46 * s.flick, 1, 1)).setPosition(0, 0, -lengths[5]).premultiply(joints[6])

    const chewing = s.state === 'chew'
    const carry = chewing ? 1 - smooth(0, 0.78, s.elapsed) : 0
    const reach = chewing ? carry : smooth(0, 0.46, s.pinch)
    fork.set(0, -0.142, 0.245)
    if (s.meal && reach) {
      const f = p.food.find((item) => item.id === s.meal)
      if (f) fork.copy(f).sub(s).applyMatrix4(turn.makeRotationY(-s.yaw)).divideScalar(s.size)
    }
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const step = beat - i * 2.17 + side * 1.55
        joints[13 + (side === 1 ? 3 : 0) + i].makeRotationX(swim * 0.75 + 0.22 * Math.sin(step))
          .premultiply(turn.makeRotationY(side * (0.6 - 0.49 * i)))
          .setPosition(side * 0.035, -0.022 + 0.016 * Math.max(0, Math.cos(step)), -0.045 + i * 0.049)
      }
      const lift = side < 0 ? s.left : s.right
      joints[side < 0 ? 19 : 20].makeRotationX(-0.06 + 0.135 * Math.sin(2.31 * p.time + side) - 1.1 * lift)
        .scale(scale.set(1 - lift * 0.71, 1, 1))
        .premultiply(turn.makeRotationY(sweep(s, side, p.time)))
        .setPosition(side * 0.045, 0.031, 0.174)
      start.set(side * 0.04, -0.018, 0.105)
      const wave = 0.018 * Math.sin(beat * 1.46 + side)
      end.set(side * (chewing ? 0.013 : 0.052), (chewing ? -0.047 : -0.097) + wave, chewing ? 0.16 : 0.224)
      end.lerp(fork, reach)
      end.x += side * reach * (0.005 + 0.023 * (1 - smooth(0.73, 1, s.pinch)) * (chewing ? 0 : 1))
      end.sub(start)
      scale.set(1, 1, end.length() / 0.18)
      aim.setFromUnitVectors(axis, end.normalize())
      joints[side < 0 ? 21 : 22].compose(start, aim, scale)
    }
    const portion = chewing ? 1 - smooth(0.76, 2.29, s.elapsed) : 0
    end.set(0, -0.044, 0.157).lerp(fork, carry)
    joints[23].makeRotationX(Math.sin(beat) * 0.48).scale(scale.setScalar(Math.max(0.0001, portion))).setPosition(end)
  }
}
