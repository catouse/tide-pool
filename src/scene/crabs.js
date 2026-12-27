import { Color, Group, Matrix4, Quaternion, Vector3 } from 'three'
import { randomStream, TAU, smooth, mix, clamp, bearing, delta, distance } from '../sim/math.js'
import { bed } from '../sim/habitat.js'
import { byId } from '../sim/pool.js'
import { liftEffort, transferProgress, seating } from '../sim/choice.js'
import { raiseAt } from '../sim/shell-fill.js'
import { Instances, Patch } from './geometry.js'
import { localWater, material } from './materials.js'
import { onRim, shellContact } from './shells.js'
import { brushAt } from '../sim/whorl.js'
import { antenna } from './antenna.js'

const palette = [
  [0xd2370d, 0xf35216, 0x8a210b, 0xff742d, 0xfad998],
  [0xb8502b, 0xe17a3b, 0x742913, 0xf0a153, 0xffe1a3],
  [0x803121, 0xb63b1d, 0x661808, 0xdc6738, 0xffcf83],
]

const cuticle = /* glsl */ `
  ${localWater}
  void main() {
    vec3 view = normalize(cameraPosition-P);
    vec3 n = normalize(N);
    if (dot(n,view) < 0.) n = -n;
    vec2 p = local.xz * vec2(3.5,3.2) + local.y * vec2(1.7,-3.45);
    #ifdef USE_INSTANCING
      p = (local.xz + local.y*vec2(1.7,-3.45))*.256;
    #endif
    vec4 tiny = texture2D(grain,p*2.9);
    float detail = 1.-smoothstep(.014,.058,length(fwidth(p)));
    float spot = smoothstep(.742,.854,field(p*3.72+.089*tiny.rg));
    float spot2 = smoothstep(.702,.86,field(p*1.48));
    float stipple = smoothstep(.81,.973,field(p*8.63))*detail;
    n = normalize(n+(tiny.rgb-.5)*(.19+.12*detail));
    vec3 base = mix(C,vec3(1.,.71,.37),spot*.39+.17*spot2+.24*stipple);
    base *= .61+.56*tiny.b+.20*tiny.a;
    #ifdef USE_INSTANCING
      float band = abs(UV.y-.23+.039*(tiny.b-.5));
      float scale = smoothstep(.52,.91,field(p*1.8));
      base = mix(base,vec3(.97,.54,.23),(.24+.51*scale)*(1.-smoothstep(.02,.076,band)));
      base *= .76+.28*smoothstep(.025,.12,min(UV.y,1.-UV.y));
      base = mix(base,vec3(.94,.63,.29),smoothstep(1.05,1.46,length(local.xz)));
    #endif
    vec3 tide = tideAt(P.xz,shoreAt(P.xz).r);
    float film = 1.-smoothstep(-.01,.31,P.y-mix(max(damp,tide.x),tide.y,tide.z));
    float rim = pow(1.-max(0.,dot(n,view)),2.6);
    float spec = (.16+.32*film)*(.77+.43*tiny.g)+.14*rim;
    vec3 lit = shade(base*vec3(1.17,1.04,.93),n,mix(62.,142.,film),spec,1.);
    lit += vec3(.172,.069,.024)*rim*(.44+.56*day)*(.52+.48*max(0.,-dot(n,sun)));
    gl_FragColor=vec4(lit,1.);
  }
`

const membrane = /* glsl */ `
  void main() {
    vec3 n = normalize(N), v = normalize(cameraPosition-P);
    float edge = pow(1.-abs(dot(n,v)),2.);
    float ridge = .5+.5*cos(local.y*19.+sin(local.x*3.)+.47*sin(local.z*4.));
    float fleck = field(local.xz*.57+.19*local.y);
    vec3 base = mix(C,vec3(.91,.394,.128),.1+.17*ridge+.12*fleck);
    float thin = smoothstep(.18,.82,abs(local.y));
    float scatter = (.19+.57*thin+.24*edge)*(.29+.71*max(.0,-dot(n,sun)));
    vec3 color = shade(base,n,78.,.29,.63+.36*ridge);
    color += mix(vec3(.34,.133,.046),vec3(.73,.345,.108),thin)*scatter*(.39+.61*day);
    gl_FragColor=vec4(color,1.);
  }
`

function carapace(mat, skin, colors, rng) {
  const [red, orange, deep, rust, cream] = colors
  const g = new Group(),
    shell = new Patch(),
    stalks = [],
    palps = [],
    detail = new Patch()
  shell.oval(0, 0.004, -0.012, 0.164, 0.114, 0.197, red, 28, 16)
  shell.oval(0, 0.028, 0.069, 0.151, 0.099, 0.131, orange, 22, 14)
  shell.oval(0, -0.042, 0.129, 0.073, 0.072, 0.071, deep, 16, 10)
  for (const s of [-1, 1]) {
    shell.oval(s * 0.1, 0.02, 0.109, 0.066, 0.06, 0.062, rust, 18, 12)
    shell.tube([
      [0.014 * s, 0.094, 0.109, 0.034, red],
      [0.021 * s, 0.108, 0.136, 0.023, rust],
      [0.024 * s, 0.12, 0.18, 0.001, cream],
    ])
    // Ringed, independently supported eyestalks and glossy black corneas.
    const eyes = new Patch()
    eyes.tube(
      [
        [0.076 * s, 0.042, 0.145, 0.042, red],
        [0.085 * s, 0.073, 0.16, 0.034, orange],
        [0.091 * s, 0.084, 0.168, 0.033, cream],
        [0.094 * s, 0.133, 0.189, 0.026, orange],
        [0.098 * s, 0.156, 0.199, 0.027, rust],
        [0.099 * s, 0.171, 0.208, 0.032, cream],
        [0.099 * s, 0.184, 0.212, 0.031, deep],
      ],
      14,
    )
    eyes.oval(0.099 * s, 0.19, 0.217, 0.033, 0.036, 0.032, 0x1e130c, 28, 18)
    const eye = eyes.mesh(mat.gloss)
    eye.name = s < 0 ? 'left-eye' : 'right-eye'
    eye.position.set(0.076 * s, 0.042, 0.145)
    eye.geometry.translate(-eye.position.x, -eye.position.y, -eye.position.z)
    stalks.push(eye)
    g.add(eye)
    const brush = new Patch()
    for (let i = 0; i < 7; i++) {
      const x = s * (0.013 + i * 0.008)
      brush.tube(
        [
          [x, -0.036, 0.166, 0.009, rust],
          [x * 1.37, -0.02, 0.207, 0.007, orange],
          [x * 1.35, -0.039 + rng() * 0.035, 0.24, 0.001, cream],
        ],
        5,
      )
    }
    const palp = brush.mesh(mat.filament ?? mat.soft)
    palp.position.set(0.035 * s, -0.036, 0.166)
    palp.geometry.translate(-palp.position.x, -palp.position.y, -palp.position.z)
    palp.name = s < 0 ? 'left-palp' : 'right-palp'
    g.add(palp)
    palps.push(palp)
    for (let i = 0; i < 40; i++) {
      const a = rng() * Math.PI,
        b = rng() * Math.PI * 0.48,
        w = 0.0025 + 0.004 * rng()
      const x = 0.163 * s * Math.cos(b) * Math.sin(a),
        z = 0.197 * Math.cos(b) * Math.cos(a)
      detail.oval(x, 0.007 + 0.115 * Math.sin(b), z - 0.011, w, w * 0.7, w, cream, 5, 3)
    }
  }
  g.add(shell.mesh(skin), detail.mesh(mat.soft))
  return { face: g, stalks, palps }
}

function abdomen(mat, colors) {
  const [, orange, , rust, cream] = colors
  const patch = new Patch()
  // The flexible abdomen tapers into an asymmetric hook inside the whorl.
  const curve = []
  for (let i = 0; i <= 36; i++) {
    const t = i / 36,
      a = 2.25 * t
    const ridge = Math.sin(Math.PI * 6 * t) ** 2
    curve.push([
      -0.018 + 0.097 * (1 - Math.cos(a)),
      0.012 + 0.083 * (1 - Math.cos(a)),
      -0.081 - 0.25 * Math.sin(a),
      (0.106 - 0.044 * t - 0.035 * t ** 4) * (0.955 + 0.045 * ridge),
      i < 3 ? orange : i < 7 || i > 33 ? rust : cream,
      0.66 + 0.29 * ridge,
    ])
  }
  const sides = 18
  patch.tube(curve, sides)
  for (const s of [-1, 1]) {
    patch.tube([
      [0.133, 0.143, -0.287, 0.023, rust],
      [0.161 + s * 0.014, 0.149, -0.253, 0.019, orange],
      [0.165 + s * 0.02, 0.136, -0.222, 0.002, cream],
    ])
  }
  // Keep every ring round as the soft tip uncoils, probes the moving
  // opening, then hooks back inside. Always sample from the resting mesh
  // so a seek, a reverse scrub and a live turn agree exactly.
  const mesh = patch.mesh(mat.matte)
  mesh.name = 'abdomen'
  const geometry = mesh.geometry
  const position = geometry.attributes.position
  const rest = position.clone()
  const base = curve.map(([x, y, z]) => new Vector3(x, y, z))
  const path = base.map((v) => v.clone())
  const tip = new Vector3(), v = new Vector3(), from = new Vector3(), to = new Vector3()
  const rotation = new Quaternion()
  let bent = false
  function flex(t, shell, relative) {
    const reach = smooth(0.46, 0.604, t) * (1 - smooth(0.69, 0.88, t))
    if (!reach && !bent) return
    bent = !!reach
    if (!reach) position.copyArray(rest.array)
    else {
      tip.copy(shell.geometry.userData.mouth)
      tip.z += 0.048 - 0.21 * smooth(0.57, 0.76, t)
      tip.y -= 0.047
      tip.applyMatrix4(relative).sub(mesh.position).sub(base[0]).clampLength(0, 0.43)
      for (let j = 0; j < path.length; j++) {
        const u = j / (path.length - 1)
        v.copy(base[0]).addScaledVector(tip, u)
        v.y += 0.046 * Math.sin(Math.PI * u)
        path[j].lerpVectors(base[j], v, reach * (0.7 + 0.3 * u))
      }
      for (let j = 0; j < path.length; j++) {
        const a = Math.max(0, j - 1), b = Math.min(path.length - 1, j + 1)
        rotation.setFromUnitVectors(from.subVectors(base[b], base[a]).normalize(),
          to.subVectors(path[b], path[a]).normalize())
        const end = j === path.length - 1 ? position.count : (j + 1) * sides
        for (let i = j * sides; i < end; i++) {
          v.fromBufferAttribute(rest, i).sub(base[j]).applyQuaternion(rotation).add(path[j])
          position.setXYZ(i, v.x, v.y, v.z)
        }
      }
    }
    position.needsUpdate = true
    geometry.computeVertexNormals()
    geometry.computeBoundingSphere()
  }
  return { mesh, flex }
}

function feeler(side, mat, color, small) {
  const p = new Patch()
  const stations = []
  if (small) {
    p.tube(
      [
        [0, 0, 0, 0.012, color],
        [0, 0.01, 0.086, 0.009, color],
        [0.012 * side, 0.038, 0.129, 0.006, 0xf1914b],
        [0.015 * side, 0.064, 0.195, 0.004, 0xffdc91],
        [0.012 * side, 0.07, 0.244, 0.0008, 0xffdfae],
      ],
      7,
    )
    p.tube(
      [
        [0.012 * side, 0.038, 0.129, 0.005, 0xe79960],
        [0.026 * side, 0.017, 0.213, 0.001, 0xf9b456],
      ],
      6,
    )
  } else {
    for (let i = 0; i <= 18; i++) {
      const t = i / 18
      stations.push([
        side * (0.19 * t + 0.082 * Math.sin(t * 2.3)),
        0.08 * Math.sin(t * 3.2) + 0.038 * t,
        0.62 * t,
        (0.008 - 0.0068 * t) * (i < 2 ? 1.38 : 1),
        i < 2 ? color : i % 3 === 0 ? 0xf9bc75 : 0x984321,
      ])
    }
    p.tube(stations, 6)
  }
  const mesh = p.mesh(mat.filament ?? mat.soft)
  mesh.position.set(side * (small ? 0.037 : 0.113), small ? 0.046 : 0.024, small ? 0.185 : 0.126)
  if (!small) mesh.name = side < 0 ? 'left-antenna' : 'right-antenna'
  return { mesh, flex: small ? null : antenna(mesh, stations, side) }
}

function claw(side, skin, colors, rng) {
  const [red, orange, deep, rust, cream] = colors
  const hand = new Group(),
    palm = new Patch(),
    thumb = new Patch()
  palm.oval(0, 0, 0.028, 0.094, 0.087, 0.124, orange, 22, 14)
  palm.oval(0.025 * side, 0.008, 0.056, 0.073, 0.08, 0.1, red, 15, 12)
  // The curved lower finger is fixed, the upper finger closes against it.
  palm.tube(
    [
      [side * 0.032, -0.012, 0.076, 0.065, orange],
      [side * 0.027, -0.024, 0.131, 0.053, orange],
      [side * 0.006, -0.036, 0.179, 0.036, rust],
      [-side * 0.029, -0.033, 0.211, 0.022, cream],
      [-side * 0.063, -0.012, 0.225, 0.014, deep],
      [-side * 0.078, -0.005, 0.227, 0.003, 0x451c12],
    ],
    13,
  )
  thumb.tube(
    [
      [0, 0, 0, 0.043, red],
      [-side * 0.029, 0.016, 0.053, 0.041, orange],
      [-side * 0.042, 0.017, 0.094, 0.034, rust],
      [-side * 0.048, 0.003, 0.13, 0.023, cream],
      [-side * 0.04, -0.02, 0.152, 0.015, deep],
      [-side * 0.032, -0.04, 0.164, 0.003, 0x36180d],
    ],
    12,
  )
  palm.oval(-0.047 * side, 0.035, 0.066, 0.045, 0.054, 0.051, red, 11, 7)
  for (let i = 0; i < 77; i++) {
    const a = rng() * TAU,
      b = rng() * Math.PI * 0.5
    const x = Math.cos(a) * 0.098 * Math.cos(b),
      z = 0.028 + Math.sin(a) * 0.132 * Math.cos(b)
    const y = 0.091 * Math.sin(b),
      w = 0.0028 + 0.005 * rng()
    palm.oval(x, y, z, w, w, w, i % 4 === 0 ? rust : cream, 5, 3)
  }
  for (let i = 0; i < 42; i++) {
    const t = rng(),
      sign = i % 2 ? 1 : -1
    const x = sign * (0.081 - 0.019 * t),
      y = -0.015 + rng() * 0.051,
      z = 0.014 + 0.13 * t
    const len = 0.021 + rng() * 0.044
    const arc = 0.56 + 0.29 * Math.sin(i * 11.93)
    palm.tube(
      [
        [x, y, z, 0.0027, rust],
        [x + sign * len * arc * 0.63, y + len * 0.32, z + len * 0.3, 0.0016, orange],
        [x + sign * len * arc, y + len * (0.46 + arc * 0.57), z + len, 0.0001, cream],
      ],
      4,
    )
  }
  // Very short combs along the biting edges catch the light as the thumb
  // pivots. The tip of the fixed finger remains the contact point.
  for (let i = 0; i < 12; i++) {
    const t = (i + 0.5) / 12,
      l = 0.011 + 0.014 * rng()
    const x = side * (0.023 - 0.056 * t),
      z = 0.152 + 0.062 * t,
      y = -0.023 + 0.017 * t
    palm.tube(
      [
        [x, y, z, 0.0016, rust],
        [x - side * l * 0.39, y + l * 0.73, z + l * 0.22, 0.0009, cream],
        [x - side * l * 0.72, y + l, z + l * 0.57, 0.00014, cream],
      ],
      3,
    )
    const a = -side * (0.032 + 0.013 * t),
      h = 0.048 + t * 0.082
    thumb.tube(
      [
        [a, 0.039, h, 0.0017, orange],
        [a - side * l * 0.37, 0.043 + l * 0.51, h + l * 0.46, 0.0009, rust],
        [a - side * l * 0.76, 0.04 + l, h + l, 0.0001, cream],
      ],
      3,
    )
  }
  const finger = thumb.mesh(skin)
  finger.position.set(-0.045 * side, 0.038, 0.066)
  hand.add(palm.mesh(skin), finger)
  hand.name = side < 0 ? 'major' : 'minor'
  return { hand, finger }
}

function limbShape() {
  const seg = new Patch()
  const stations = [
    [-0.07, 0.27, 0x7a422b],
    [0, 0.74, 0x993e1c],
    [0.094, 0.94, 0xfeb978],
    [0.18, 1.06, 0xfff2c3],
    [0.26, 0.98, 0xffedd2],
    [0.36, 0.93, 0xff823a],
    [0.66, 0.81, 0xffb188],
    [0.77, 0.71, 0xfff6e4],
    [0.89, 0.8, 0xd2643a],
    [1, 0.61, 0x983d2a],
    [1.05, 0.18, 0x6d301d],
  ]
  seg.grid(
    12,
    stations.length - 1,
    (u, v, i, j) => {
      const [h, w, color] = stations[j]
      seg.add(w * Math.cos(u * TAU), h - 0.5, w * Math.sin(u * TAU), color, u, v, 1.27)
    },
    true,
  )
  for (let i = 0; i < 18; i++) {
    const t = (i + 0.5) / 18,
      a = i * 2.4 + 0.41 * Math.sin(i * 3.72),
      x = Math.cos(a),
      z = Math.sin(a),
      r = 0.93 - 0.2 * t,
      hair = 0.52 + 0.32 * Math.sin(i * 5.91) ** 2
    seg.tube(
      [
        [x * r, t - 0.5, z * r, 0.019, 0xdc7c3a],
        [x * (r + hair * 0.65), t - 0.441, z * (r + hair * 0.65), 0.009, 0xfed291],
        [x * (r + hair), t - 0.34, z * (r + hair), 0.001, 0xffedbf],
      ],
      4,
    )
  }
  return seg.geometry()
}

function folds() {
  const patch = new Patch()
  patch.grid(
    12,
    12,
    (u, v) => {
      const a = u * TAU,
        r = (0.45 + 0.55 * Math.sin(Math.PI * v)) * (1 + 0.054 * Math.sin(v * TAU * 3.0))
      patch.add(Math.cos(a) * r, v * 1.84 - 0.92, Math.sin(a) * r, 0xffdbb8, u, v)
    },
    true,
  )
  return patch.geometry()
}

function makeCrab(c, index, mat, skin, geo, hinge) {
  const colors = palette[index],
    [red, orange, deep, rust, cream] = colors
  const rng = randomStream(1326 + index)
  const root = new Group()
  root.userData.id = c.id
  const { face, stalks, palps } = carapace(mat, skin, colors, rng)
  const { mesh: tail, flex: bendTail } = abdomen(mat, colors)
  const limbs = new Instances(geo, skin, 30)
  const joints = new Instances(hinge.shape, hinge.mat, 16)
  const tips = new Instances(geo, mat.matte, 10)
  const hands = [],
    feelers = []
  for (const s of [-1, 1]) {
    const group = claw(s, skin, colors, rng)
    group.hand.scale.setScalar(s < 0 ? 1.14 : 0.83)
    hands.push(group)
    root.add(group.hand)
    for (const small of [true, false]) {
      const a = feeler(s, mat, orange, small)
      feelers.push(a)
      face.add(a.mesh)
    }
  }
  root.add(face, tail, limbs, joints, tips)
  root.scale.setScalar(c.size)
  root.traverse((o) => {
    o.userData.id = c.id
  })
  const p = new Vector3(),
    q = new Vector3(),
    r = new Vector3(),
    foot = new Vector3()
  const pale = new Color(cream).multiplyScalar(1.25)
  const jointAxis = new Vector3(),
    up = new Vector3(0, 1, 0),
    orientation = new Quaternion()
  const vertex = (v, size, tint, start, end) => {
    orientation.setFromUnitVectors(up, jointAxis.subVectors(end, start).normalize())
    joints.place(v.x, v.y, v.z, size, size * 1.1, size * 0.94, orientation, tint)
  }
  const relative = new Matrix4(),
    contact = new Vector3(),
    brush = new Vector3(),
    tip = new Vector3()
  function animate(c, pool, shells) {
    const time = pool.time
    const sn = Math.sin(c.yaw),
      cs = Math.cos(c.yaw)
    const tucked = c.tuck
    const listen = c.alarm ? smooth(0, 0.1, time - c.alarm.time) * smooth(0, 0.2, c.alarm.until - time) :
      c.reflex ? c.brace : 0
    const remaining = c.state === 'hide' ? c.wait - c.elapsed : c.coverUntil > time ? c.coverUntil - time : Infinity
    const peek = 1 - smooth(0.64, 1.13, remaining)
    const progress = c.state === 'inspect' ? clamp(c.elapsed / c.wait) : 0
    const target = byId(pool, c.target)
    const tipWeight = c.heft ? raiseAt(progress) * (0.48 + 0.52 * c.heft) : 0
    const effort = Math.max(liftEffort(c, target), tipWeight)
    const guard = c.guard * (1 - tucked)
    const tired = c.fatigue * c.speed
    const lookBack = c.profile === 0 && c.state === 'settle' && !c.returned && byId(pool, c.previousShell)
    const check = lookBack ? smooth(0.18, 0.68, c.elapsed) * (1 - smooth(1.12, 1.65, c.elapsed)) : 0
    const turnBack = check ? check * clamp(delta(c.yaw, bearing(c, lookBack)), -0.5, 0.5) : 0
    const compare = c.choice && c.choice.id !== c.target && progress > 0.62 ?
      Math.sin(Math.PI * smooth(0.62, 0.98, progress)) * clamp(delta(c.yaw, bearing(c, c.choice)), -1, 1) : 0
    const chip = progress && (target.chipped || target.nicked)
    const probe = chip ? smooth(0.43, 0.65, progress) * (1 - smooth(0.84, 0.985, progress)) : 0
    const flinch = chip ? Math.sin(Math.PI * smooth(0.65, 0.802, progress)) : 0
    const weigh = c.wait > 3.85 ? Math.sin(Math.PI * smooth(0.46, 0.82, progress)) : 0
    const inspect = Math.sin(Math.PI * progress) ** 0.56
    const inspectGrip = smooth(0, 0.112 - 0.035 * guard, progress) * (1 - smooth(0.88, 1, progress))
    const part = c.groom?.part
    const age = part ? time - c.groom.start : 0
    const clean = part
      ? smooth(0, 0.5, age) * (1 - smooth(1.5, 2, age)) * smooth(0, 0.2, c.groom.until - time) * (1 - tucked)
      : 0
    const wipe = part ? 0.5 - 0.5 * Math.cos(TAU * (age - 0.5)) : 0
    const pivot = c.state === 'exchange' ? transferProgress(c) : 0
    const shell = shells.get(inspectGrip || pivot ? c.target : c.shell)
    const exposed = Math.sin(Math.PI * smooth(0.1, 0.88, pivot))
    const weight = seating(c, pivot ? target : byId(pool, c.shell))
    const pulse = time * [2.73, 3.23, 3.75][index] + index
    const bob = 0.012 * c.speed * Math.sin(c.gait * 2) + 0.0035 * Math.sin(pulse)
    const y = 0.211 + bob - tucked * 0.026 + exposed * 0.032 - 0.058 * c.strain -
      0.054 * c.brace - 0.051 * effort - 0.03 * tired - 0.041 * weight
    const nose = -0.015 - 0.148 * tucked + 0.036 * inspect - 0.04 * flinch + 0.04 * check + 0.026 * guard
    root.position.set(c.x, c.y, c.z)
    root.rotation.y = c.yaw
    root.scale.setScalar(c.size)
    root.translateX(0.052 * tucked * c.size)
    if (inspectGrip || pivot || part === 'rim') {
      root.updateMatrix()
      shell.updateMatrix()
      relative.copy(root.matrix).invert().multiply(shell.matrix)
    }
    face.position.set(0, y, nose)
    face.rotation.set(
      0.24 * inspect + 0.22 * tucked - 0.24 * probe + 0.21 * check + 0.23 * effort - 0.103 * weight,
      0.058 * Math.sin(pulse) - probe * 0.21 + weigh * 0.25 + (part === 'rim' ? 0.26 * clean : 0) -
        0.14 * guard + turnBack + 0.38 * compare,
      0.046 * Math.sin(c.gait) * c.speed - Math.sign(c.trialSide || 1) * c.strain * 0.14 + 0.15 * c.lean - 0.18 * effort,
    )
    if (part) face.updateMatrix()
    tail.position.set(0, y, nose)
    bendTail(pivot, shell, relative)
    const disturbance = pool.ripples.at(-1)
    const nearby = disturbance && disturbance.heard == null && time - disturbance.time < 1.5 && distance(c, disturbance) < 2.1
    const wary = c.fright && (peek || c.state === 'rest') && distance(c, c.fright) < 1.65
    const interest =
      c.alarm || (check && lookBack) || (wary && c.fright) ||
      byId(pool, c.target || c.watching || c.notice || c.meal || (c.state === 'trial' && c.previousShell)) ||
      (c.claw.weight > 0.2 ? c.claw : nearby ? disturbance : null)
    const glanceAt = c.notice ? c.elapsed - c.wait + 0.46 : c.elapsed
    const aiming =
      interest && c.state !== 'exchange'
        ? (c.state === 'trial' ? smooth(0.87, 2.2, c.elapsed) : smooth(0, 0.28, glanceAt)) * (1 - tucked)
        : 0
    const glance =
      (aiming ? clamp(delta(c.yaw, bearing(c, interest)), -1, 1) * aiming : 0) + 0.63 * weigh - 0.34 * probe + 0.76 * compare
    for (let i = 0; i < stalks.length; i++) {
      const side = i ? 1 : -1
      const pause = smooth(0.17, 0.77, Math.sin(pulse * 0.82 + i * 3.1))
      const scan =
        (0.18 * Math.sin(time * (i ? 2.3 : 2.84) + i * 2.9) + 0.083 * Math.sin(time * 5.12 + side)) *
        (0.21 + 0.79 * pause) *
        (1 - 0.61 * aiming)
      stalks[i].rotation.set(
        0.16 * inspect + scan * 0.64 - tucked * (0.81 - 0.92 * peek) + 0.047 * pause -
          0.4 * probe - 0.22 * flinch + 0.24 * check,
        scan + glance * 0.63,
        side * (0.16 * inspect - scan * 0.4) - glance * 0.23,
      )
      if (i && part === 'eye') {
        const eye = stalks[i]
        eye.rotation.x += 0.47 * clean
        eye.rotation.z -= 0.14 * clean
        eye.updateMatrix()
        brush
          .set(0.047, 0.052 + 0.055 * wipe, 0.03 + 0.02 * wipe)
          .applyMatrix4(eye.matrix)
          .applyMatrix4(face.matrix)
      }
      const pluck =
        c.state === 'feed' && c.elapsed > 1.32
          ? 1.42 * Math.sin(((c.elapsed - 1.71) * TAU * 3) / 0.68 + side * 0.62)
          : Math.sin(time * 16.8 + side * 1.26 + 2.3 * Math.sin(pulse)) * (0.54 + 0.46 * pause)
      const chew = pluck * (1 - listen)
      palps[i].rotation.set(0.18 * chew, side * (0.16 * chew - 0.11), 0.12 * side * chew)
    }
    // The two long flagella probe the opening in alternating sweeps.
    // Keep their roots fixed and let the same collision pass bend the tips.
    const waiting = c.state === 'watch' && interest
      ? aiming * (1 - smooth(0.94, 2.66, distance(c, interest) / c.size)) * (1 - listen)
      : 0
    for (let i = 0; i < feelers.length; i++) {
      const { mesh, flex } = feelers[i]
      const s = i < 2 ? -1 : 1
      const scan = Math.sin(time * (i % 2 ? 2.68 : 6.3) * (1 + index * 0.09) + i * 2.6)
      mesh.rotation.set(
        (i % 2 ? 0.13 : -0.16) + 0.12 * scan + 0.24 * inspect - flinch * 0.32,
        s * (0.115 + 0.2 * scan + 0.095 * Math.sin(time * 3.2 + i) - 0.275 * inspect) + glance * 0.24,
        -0.16 * s,
        'YXZ',
      )
      const first = i === (index === 1 ? 3 : 1)
      const extend = first ? 1 - smooth(1.03, 1.56, remaining) : peek
      mesh.scale.z = 1 - 0.78 * tucked * (1 - extend * 0.81) - 0.49 * listen
      mesh.rotation.y -= s * (0.36 * listen + 0.28 * extend * tucked)
      if (waiting && i % 2) {
        const sweep = waiting * (0.5 + 0.5 * Math.sin(3.78 * c.elapsed + s * 1.57))
        mesh.rotation.y += sweep * (glance * 0.32 - s * 0.24)
        mesh.rotation.x += sweep * 0.18
        mesh.scale.z += 0.125 * sweep
      }
      if (i === 3 && part) {
        mesh.rotation.x += (part === 'eye' ? 0.34 : 0.18) * clean
        mesh.rotation.y -= 0.23 * clean
      }
      if (flex) {
        const filament = flex(pool, c)
        if (i === 3 && part === 'antenna') {
          const along = 2 + 7 * smooth(0.44, 1.53, age)
          const k = Math.floor(along)
          brush
            .lerpVectors(filament[k], filament[k + 1], along - k)
            .applyMatrix4(mesh.matrix)
            .applyMatrix4(face.matrix)
        }
      }
    }
    limbs.count = joints.count = tips.count = 0
    for (let i = 0; i < 4; i++) {
      const s = i % 2 ? 1 : -1,
        front = i < 2
      const f = c.feet[i],
        dx = (f.x - c.x) / c.size,
        dz = (f.z - c.z) / c.size
      foot.set(dx * cs - dz * sn, (f.y - c.y - f.sink) / c.size + 0.007, dx * sn + dz * cs)
      // Keep the feet planted as pressure on the back drives the body
      // down between the knees. Only a retreat draws them under the lip.
      const fold = c.state === 'settle' && !c.coverUntil ? 0 : Math.max(0, tucked - 0.32 * c.brace)
      foot.x = mix(foot.x, 0.131 * s, fold)
      foot.z = mix(foot.z, 0.016, fold)
      foot.y = mix(foot.y, 0.167, fold)
      const reach = 1 - fold * 0.58 + 0.13 * c.brace
      p.set(s * 0.104, y - 0.037, (front ? 0.053 : -0.019) + nose)
      q.set(s * 0.258 * reach, y + 0.081 - tucked * 0.034, (front ? 0.145 : 0.052) * reach + nose)
      const bend = front ? foot.z * 0.74 : Math.max(0.024, foot.z * 0.58 + 0.089)
      r.set(foot.x * 0.75 + reach * 0.034 * s, y + 0.076 + foot.y * 0.48 - tucked * 0.09, bend + nose * 0.23)
      limbs.bone(p, q, 0.056, orange, 0.84)
      limbs.bone(q, r, 0.046, orange, 0.87)
      vertex(q, 0.039, deep, p, r)
      p.set(mix(r.x, foot.x, 0.78) + s * 0.052 * reach, mix(r.y, foot.y, 0.61), mix(r.z, foot.z, 0.72))
      limbs.bone(r, p, 0.033, orange, 0.71)
      vertex(r, 0.033, deep, q, p)
      vertex(p, 0.026, rust, r, foot)
      q.lerpVectors(p, foot, 0.62)
      q.x += s * 0.012
      tips.bone(p, q, 0.021, pale)
      tips.bone(q, foot, 0.015, deep)
    }
    for (let k = 0; k < 2; k++) {
      const s = k === 0 ? -1 : 1,
        { hand, finger } = hands[k]
      const pick = (0.5 + 0.5 * Math.sin((5.9 + index * 0.86) * time + k * 2.63)) * (1 - 0.76 * tipWeight),
        reach = 1 - tucked * 0.57
      // Let go before the shoulder passes the lip. The far claw takes
      // the last part of the pull as the body swings around the opening.
      const pivotGrip = k ? smooth(0.18, 0.27, pivot) * (1 - smooth(0.38 + 0.045 * c.brace, 0.49, pivot)) :
        smooth(0, 0.084, pivot) * (1 - smooth(0.21 + 0.055 * c.brace, 0.335, pivot))
      const grip = inspectGrip + pivotGrip
      const pinch = k === 1 && !grip ? c.claw.weight * (1 - tucked) : 0
      const shield = k === 0 ? guard * (1 - grip) : 0
      const open = inspectGrip * (0.13 + 0.74 * pick) + 0.09 * pivotGrip + pinch * c.claw.open + 0.58 * shield
      const z = (k ? 0.295 : 0.312) + 0.027 * Math.sin(c.gait + k) * c.speed - 0.047 * exposed
      const across = s * (0.233 + Math.sin(pulse * 0.84 + k) * 0.022 - 0.034 * exposed) * reach
      const base =
        (bed(c.x + (across * cs + z * sn) * c.size, c.z + (z * cs - across * sn) * c.size, pool) - c.y) / c.size
      const h = Math.max(0.128 + base, y - 0.07 + 0.02 * pick)
      hand.position.set(across, h, z * reach + nose)
      hand.rotation.set(0.19, -s * 0.28, -0.42 * s, 'YXZ')
      if (shield) {
        hand.position.x += 0.094 * shield
        hand.position.y += 0.108 * shield
        hand.position.z += 0.07 * shield
        hand.rotation.y += 0.39 * shield
        hand.rotation.z += 0.32 * shield
      }
      if (c.strain && k === 0) {
        hand.rotation.x += 0.32 * c.strain
        hand.position.z += 0.045 * c.strain
      }
      if (tucked) {
        // Fold the large claw across the opening and stack the smaller
        // one above it, keeping the elbows behind the lip.
        hand.position.lerp(contact.set(k ? 0.104 : -0.051, k ? 0.276 : 0.182, 0.009), tucked)
        hand.rotation.y = -s * (0.28 + 0.6 * tucked)
        hand.rotation.x = mix(0.19, k ? 0.24 : -0.13, tucked)
      }
      if (grip) {
        if (pivotGrip) onRim(shell, relative, k ? 0.78 + 0.14 * smooth(0.24, 0.46, pivot) : 0.95, contact)
        else shellContact(shell, relative, s, 2 * pick - 1, contact, k === 0 ? probe : 0)
        if (k === 0) {
          contact.z -= 0.115 * flinch
          contact.y += 0.037 * flinch
        }
        const yaw = Math.atan2(contact.x - s * 0.22, Math.max(0.18, contact.z - 0.13)) + s * 0.31
        const pitch = -Math.atan2(contact.y - h, Math.max(0.18, contact.z - 0.1))
        hand.rotation.y = mix(hand.rotation.y, clamp(yaw, -0.74, 0.74), grip)
        hand.rotation.x = mix(hand.rotation.x, clamp(pitch, -0.76, 0.3), grip)
        tip.set(-0.078 * s, -0.005, 0.227).applyQuaternion(hand.quaternion)
        hand.position.lerp(contact.addScaledVector(tip, -hand.scale.x), grip)
      }
      if (pinch) {
        const dx = (c.claw.x - c.x) / c.size,
          dz = (c.claw.z - c.z) / c.size
        contact.set(dx * cs - dz * sn, (c.claw.y - c.y) / c.size, dx * sn + dz * cs)
        hand.rotation.x = mix(hand.rotation.x, clamp(0.61 - contact.y * 1.15, 0.12, 0.86), pinch)
        const fold = c.state === 'feed' ? 0.79 * smooth(0.72, 1.56, c.elapsed) : 0
        hand.rotation.y = mix(hand.rotation.y, clamp(contact.x - 0.23, -0.55, 0.4) - fold, pinch)
        hand.rotation.z = mix(hand.rotation.z, -0.24, pinch)
        tip.set(-0.078, -0.005, 0.227).applyQuaternion(hand.quaternion)
        hand.position.lerp(contact.addScaledVector(tip, -hand.scale.x), pinch)
      }
      if (k && clean) {
        // Guide the fixed fingertip along the moving stalk, the bent
        // filament or the actual lip of the shell currently being worn.
        if (part === 'rim') onRim(shell, relative, brushAt(wipe), brush)
        const yaw = part === 'rim' ? -2.28 : part === 'eye' ? -1.25 : -0.53
        const pitch = part === 'eye' ? -0.67 : part === 'rim' ? -0.28 : -0.17
        hand.rotation.y = mix(hand.rotation.y, yaw, clean)
        hand.rotation.x = mix(hand.rotation.x, pitch, clean)
        tip.set(-0.078, -0.005, 0.227).applyQuaternion(hand.quaternion)
        hand.position.lerp(brush.addScaledVector(tip, -hand.scale.x), clean)
      }
      finger.rotation.x = -0.078 - 0.13 * pick - 0.42 * open - k * clean * (0.1 + 0.08 * wipe)
      finger.rotation.y = -0.13 * s * open
      p.set(0.086 * s, y - 0.051, nose + 0.064)
      r.set(0, 0, -0.054).applyQuaternion(hand.quaternion).add(hand.position)
      q.lerpVectors(p, r, 0.48)
      const bend = Math.sqrt(Math.max(0.002, 0.046 - 0.25 * p.distanceToSquared(r)))
      q.x += s * bend * (1 - tucked) * 0.76
      q.y += bend * (grip * 0.39 + 0.05) + 0.05 * tucked
      limbs.bone(p, q, 0.056, deep)
      limbs.bone(q, r, 0.063, red)
      vertex(q, 0.053, red, p, r)
      vertex(r, 0.054, rust, q, hand.position)
    }
    limbs.flush()
    joints.flush()
    tips.flush()
  }
  return { root, animate, stalks }
}

export function createCrabs(pool, mat, shared) {
  const root = new Group(),
    skin = material(shared, cuticle),
    limb = limbShape()
  const hinge = { shape: folds(), mat: material(shared, membrane) }
  const crabs = pool.crabs.map((c, i) => makeCrab(c, i, mat, skin, limb, hinge))
  for (const crab of crabs) root.add(crab.root)
  return {
    root,
    eyePoint(index, side, point) {
      const eye = crabs[index].stalks[side > 0 ? 1 : 0]
      return eye.localToWorld(point.set(side * 0.023, 0.148, 0.072))
    },
    update(p, shells) {
      p.crabs.forEach((c, i) => crabs[i].animate(c, p, shells))
    },
  }
}
