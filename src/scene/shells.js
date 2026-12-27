import { Color, Group, Mesh, Vector3 } from 'three'
import { clamp, mix, smooth, TAU } from '../sim/math.js'
import { Patch } from './geometry.js'
import { material } from './materials.js'

// The shell grows out of a continuous spiral. The inner return at the aperture
// has its own shading and remains visible when the animal vacates the shell.
export const names = ['栗纹螺', '象牙螺', '青斑螺', '赤塔螺', '绿纹螺']
const forms = [
  // shell, markings, peristome, growth rate, spire, angle, ribs
  [0xffcb7f, 0x6f2a1c, 0xffcc90, 0.85, 0.421, 0.56, 16],
  [0xfbe1ba, 0x963b18, 0xffb886, 0.775, 0.638, 0.63, 12],
  [0xd1c69d, 0x203144, 0xffe7c0, 0.957, 0.4, 0.47, 17],
  [0xfac285, 0x8a3623, 0xffd69c, 0.72, 0.71, 0.74, 10],
  [0xd5e4bf, 0x3c716a, 0xfce5c7, 0.94, 0.43, 0.48, 20],
]

const glaze = /* glsl */ `
  uniform vec3 ivory, ink, lip;
  uniform float type, ridges, phase, patina, wetness, sandLine;
  void main() {
    vec3 n = normalize(N);
    vec3 view = normalize(cameraPosition-P);
    if (dot(n,view) < 0.) n = -n;
    float a = UV.x * 6.2831853;
    float t = abs(UV.y);
    vec2 tex = vec2(cos(a)+sin(a)*.36, t*4.)+vec2(.62,.31)*phase;
    float grit = texture2D(grain,tex*2.45).a;
    float marbling = field(tex*.58);
    float fine = field(tex*4.82);
    float ring = a * 15. + .45 * marbling + phase;
    float growth = t*720. + 2.3*sin(a) + 1.2*marbling + phase;
    float detail = 1. - smoothstep(.65,3.14,fwidth(growth));
    float turn = t*6.2831853*ridges+1.09*sin(a*2.+phase*.19)+1.4*(fine-.5)+1.13*sin(a+1.)+phase;
    float fleck = smoothstep(.17,.57,sin(turn + .85*sin(4.*a)+marbling*2.));
    float line = smoothstep(.41,.68,.48 + .37*sin(a*6.+.6)+.24*marbling);
    float whorl = .5+.5*cos(a*3.+.6*t);
    float edge = .5+.5*cos(a*19.-.26*sin(t*32.));
    float marking = 0.;
    if(type<.5) marking = .09+.8*fleck*(.68+.32*whorl)+.24*line*edge;
    else if(type<1.5) marking = .92*fleck*smoothstep(.06,.74,.26*marbling+.78*whorl)+.11*line;
    else if(type<2.5) marking = .34+.56*smoothstep(.2,.54,fleck+.43*line+.15*marbling) + .11*cos(ring);
    else if(type<3.5) marking = .18+.76*smoothstep(.06,.4,sin(5.*a+.44*sin(turn*1.5)))+.09*fleck;
    else marking = .8 * smoothstep(.05,.4,sin(4.*a + 2.1*sin(turn*.68))) + .18;
    float spots = smoothstep(.81,.95,.61*edge + .39*sin(turn*2.4));
    marking += .28*spots + .075*sin(a*9.+.18*sin(turn));
    vec3 enamel = mix(ivory,ink,clamp(marking,0.,1.));
    float grooves = sin(ring*2.6+t*.75+marbling)*.055 + sin(turn*4.6)*.047;
    float seam = smoothstep(.5,.98,cos(growth*.33+fine*1.3));
    grooves += detail*(.087*sin(growth) + .047*sin(growth*.61+marbling)-.09*seam);
    float err = (fine - .5)*.39 + (grit-.5)*.26;
    enamel *= 1. + grooves + err + .24*(marbling-.5);
    // Worn bands reveal chalky underlayers along the growth ribs. The older
    // spire shelters small islands of algal film, away from the polished lip.
    vec2 q = local.xz*vec2(5.1,2.8) + local.y*vec2(1.8,4.9) + phase*.57;
    vec4 etch = texture2D(grain,q);
    float scars = smoothstep(.58,.85,etch.b+.32*(fine-.5)) * (.21+.79*detail);
    float scrape = smoothstep(.74,.96,sin(turn*2.+phase+marbling))*scars;
    float wear = min(.76, patina*(.53*scars+.47*scrape+.32*seam*detail));
    enamel = mix(enamel,vec3(.79,.65,.47),wear);
    float algae = smoothstep(.61,.78,.52*marbling+.36*etch.b+.22*fine+.08*(grit-.5))
      * smoothstep(.19,.97,t)*patina;
    enamel = mix(enamel,vec3(.115,.168,.069)*(.55+.79*fine),.78*algae);
    float crust = smoothstep(.56,.79,etch.r*.63+grit*.37)*algae*detail;
    enamel = mix(enamel,vec3(.63,.575,.434)*(.66+.51*grit),crust);
    float rim = 1.-smoothstep(.003,.034,t);
    float grazing = 1.-max(0.,dot(n,view));
    vec3 pearl = .5+.5*cos(8.6*grazing+18.*t+marbling*3.2+vec3(0.,2.08,4.19));
    vec3 nacre = mix(lip, vec3(.98,.91,.76),.34+.29*marbling)*(.84+.27*pearl);
    enamel = mix(enamel,nacre,rim);
    if(UV.y<0.) {
      enamel = mix(nacre,vec3(.37,.154,.103),smoothstep(.026,.283,t));
      float coil = cos(a + 22.*t + .34*sin(a*2.));
      enamel *= exp(-t*6.9) * (.91+.17*fine+.075*sin(112.*t+coil*3.));
      enamel *= 1.+smoothstep(.005,.119,t)*(.27*coil+.19*cos(2.*a-33.*t));
      enamel += vec3(.024,.014,.011)*smoothstep(.06,.19,t);
      algae = 0.;
      wear = 0.;
    }
    vec2 etched = texture2D(grain,tex*1.6).rg-.5;
    float relief = detail*.062*cos(growth) + .023*cos(turn*4.6);
    // Derive the ridge normal from the projected whorl, so it turns with
    // the shell even while the animal is holding it upside down.
    vec3 axis = dFdx(P)*dFdy(UV.x)-dFdy(P)*dFdx(UV.x);
    axis *= inversesqrt(max(1.e-16,dot(axis,axis)));
    n = normalize(n + vec3(etched,.4*grooves)*(.11+.13*wear+.45*crust) + axis*relief);
    float inner = 1.-smoothstep(.0,.225,-UV.y);
    float gloss = (.28+.23*rim+.095*grazing)*inner*(1.-.62*algae-.32*wear);
    float sand = (1. - smoothstep(-.019,.026, P.y - sandLine + .06*(grit-.5))) * inner;
    enamel = mix(enamel*(1.-.13*wetness),vec3(.53,.34,.18)*(.46+grit),sand);
    gloss = (gloss+.32*wetness*inner)*(1.-sand);
    vec3 color = shade(enamel,n,mix(157.,64.,wear)+38.*wetness,gloss,C.r);
    float lustre = max(rim,smoothstep(.0,.041,-UV.y)*inner);
    color += (.038+.094*grazing)*lustre*pearl*(.53+.47*day);
    gl_FragColor = vec4(color,1.);
  }
`

function whorls(kind, close, damage) {
  const [, , , rate, height, lean, ribs] = forms[kind]
  const geo = new Patch()
  const axis = new Vector3(lean, Math.sqrt(1 - lean * lean), -0.23).normalize()
  const r = new Vector3(axis.y, -axis.x, 0).normalize()
  const f = new Vector3().crossVectors(r, axis).normalize()
  const ao = new Color()
  const conical = kind === 1 || kind === 3
  const columns = close ? 60 : 32,
    rows = close ? 212 : 108
  geo.grid(columns, rows, (u, v) => {
    const t = 0.9 * v + 3.9 * v ** 3.7
    const s = Math.exp(-t * rate) * (1 + 0.31 * Math.sin(Math.PI * smooth(0, 0.86, t)))
    const a = 0.18 - TAU * t
    const b = u * TAU
    const mouth = 1 - smooth(0, 0.32, t)
    const flute = Math.max(0, Math.sin((t * ribs + 0.11) * TAU + 0.6 * Math.sin(2 * b)))
    const ridge = Math.exp(-Math.pow((Math.sin(b) - 0.68) * 4.6, 2)) * smooth(0.0, 0.56, Math.cos(b))
    const knob = (conical ? 0.035 : 0.014) * flute ** 4 * ridge
    const lip = (0.019 + 0.005 * Math.cos(b + kind)) * Math.exp(-Math.pow(t * 109, 2))
    const thick =
      0.284 +
      lip +
      knob +
      (conical ? 0.017 : 0.009) * flute ** 3 +
      0.0032 * Math.sin(32 * b) +
      0.0028 * Math.sin(t * ribs * TAU * 3)
    const radius = (0.167 + Math.cos(b) * thick) * s
    const elev = -0.031 + height * (1 - Math.exp(-t * rate * 0.91)) + Math.sin(b) * s * thick * 0.987
    const across = radius * Math.cos(a) - 0.091 * mouth
    const along = radius * Math.sin(a)
    const x = axis.x * elev + r.x * across + f.x * along
    const y = axis.y * elev + r.y * across + f.y * along + 0.004
    const z = mix(
      axis.z * elev + f.z * along,
      0.277 + Math.cos(b) * 0.016 + Math.sin(b) * 0.126 - t * 1.64,
      mouth * 0.99,
    )
    const light = 0.35 + 0.65 * smooth(-0.48, 0.66, Math.cos(b)) - 0.15 * (1 - s)
    const chip = damage * (1 - smooth(0, 0.054, Math.abs(u - 0.23))) * (1 - smooth(0, 0.085, t))
    const scallop = 0.005 * Math.max(0, Math.sin(8 * b + kind)) ** 6 * (1 - smooth(0, 0.029, t))
    geo.add(x, y, z - chip - scallop, ao.setRGB(light, 1, 1), u, t)
  })

  // Turn the lip inwards into a closed, shaded cavity. The deeper whorls
  // sit behind this lining even when looking straight through the opening.
  const start = geo.p.length
  const cx = -0.031 * axis.x + 0.073 * r.x,
    cy = -0.031 * axis.y + 0.073 * r.y + 0.004
  geo.grid(columns, close ? 22 : 12, (u, v, i) => {
    const j = i * 3, b = u * TAU
    const thickness = (conical ? 0.087 : 0.115) + 0.032 * Math.cos(b + 0.61) + 0.013 * Math.sin(3 * b + kind)
    const r = (1 - thickness) * Math.cos(v * Math.PI * 0.5) ** 1.7 * (1 - 0.13 * smooth(0, 0.38, v))
    // Offset the receding bore towards the columella. At v=0 the
    // lining still joins the cast edge used by the crab's fingers.
    const curl = smooth(0, 0.88, v)
    const x = mix(cx, geo.p[j], r) - 0.082 * curl
    const y = mix(cy, geo.p[j + 1], r) + 0.061 * curl
    const z = mix(0.277, geo.p[j + 2], r) - 0.182 * Math.sin(v * Math.PI * 0.5)
    geo.add(x, y, z, ao.setRGB(1 - 0.97 * Math.sqrt(v), 1, 1), u, -0.00001 - 0.38 * v)
  })
  const edge = geo.p.length / 3
  geo.grid(columns, 4, (u, v, i) => {
    const j = i * 3
    const point = (k) => mix(geo.p[j + k], geo.p[start + j + k], v)
    const bead = 0.014 + 0.004 * Math.cos(u * TAU + kind)
    geo.add(point(0), point(1), point(2) + bead * Math.sin(v * Math.PI), 0xffffff, u, 0)
  })
  const geometry = geo.geometry()
  geometry.userData = { columns, rim: edge + 2 * (columns + 1), rows, mouth: new Vector3(cx, cy, 0.291) }
  return geometry
}

// The closed finger follows the rolled lip. While a shell is facing away,
// brace against its near flank until the opening rotates within reach.
const sample = new Vector3()
export function onRim(mesh, relative, u, result) {
  const { columns, rim } = mesh.geometry.userData
  const positions = mesh.geometry.attributes.position
  const k = clamp(u, 0, 0.99999) * columns
  const i = Math.floor(k)
  result
    .fromBufferAttribute(positions, rim + i)
    .lerp(sample.fromBufferAttribute(positions, rim + i + 1), k - i)
    .applyMatrix4(relative)
}

// Anchor a bead to a growth ring. Opposite vertices give the high point
// of this particular ring in world space, even when a crab tips the shell.
export function beadOnShell(mesh, v, turn, result) {
  const { columns, rows } = mesh.geometry.userData
  const first = Math.round(rows * v) * (columns + 1)
  const positions = mesh.geometry.attributes.position
  const height = (i) => sample.fromBufferAttribute(positions, first + i).applyMatrix4(mesh.matrix).y
  const a = height(0) - height(columns / 2)
  const b = height(columns / 4) - height(3 * columns / 4)
  const k = ((Math.atan2(b, a) / TAU + 1 + turn) % 1) * columns
  const i = Math.floor(k)
  result.fromBufferAttribute(positions, first + i)
    .lerp(sample.fromBufferAttribute(positions, first + i + 1), k - i)
    .applyMatrix4(mesh.matrix)
}

export function shellContact(mesh, relative, side, motion, result, trace = 0) {
  const { columns, rows } = mesh.geometry.userData
  const positions = mesh.geometry.attributes.position
  const angle = Math.atan2(-relative.elements[8], -relative.elements[10])
  const at = (side < 0 ? 0.924 : 0.711) - 0.08 * angle + 0.027 * motion
  // Trace the cast rim around to the fracture, going over the UV seam.
  const u = trace ? mix(at, 1.23, trace) % 1 : at
  onRim(mesh, relative, u, result)
  const brace = smooth(0.65, 1.22, Math.abs(angle))
  if (!brace) return
  let total = 0,
    x = 0,
    y = 0,
    z = 0
  // Blend nearby surface samples so the grip glides over the ridges.
  for (let j = 0; j < rows * 0.46; j += 4) {
    for (let i = 0; i < columns; i += 2) {
      sample.fromBufferAttribute(positions, j * (columns + 1) + i).applyMatrix4(relative)
      const d = (sample.x - side * 0.19) ** 2 + (sample.y - 0.32 - 0.054 * motion) ** 2 + (sample.z - 0.32) ** 2
      const w = Math.exp(-d * 98)
      total += w
      x += sample.x * w
      y += sample.y * w
      z += sample.z * w
    }
  }
  if (total > 0) result.lerp(sample.set(x / total, y / total, z / total), brace)
}

export function createShells(shared) {
  const root = new Group(),
    models = new Map(),
    types = new Map()
  function model(s, close) {
    if (!types.has(s.kind)) types.set(s.kind, {})
    const type = types.get(s.kind)
    const damage = s.chipped ? 0.104 : s.nicked ? 0.042 : s.wear > 0.78 ? 0.022 : 0
    const key = (close ? 'near' : 'far') + damage
    const geometry = (type[key] ??= whorls(s.kind, close, damage))
    const mesh = models.get(s.id)
    if (mesh) {
      mesh.geometry = geometry
      return mesh
    }
    const [base, pattern, lip, , , , ridges] = forms[s.kind]
    const number = Number(s.id.split('-')[1])
    const created = new Mesh(
      geometry,
      material(shared, glaze, {
        ivory: new Color(base),
        ink: new Color(pattern),
        lip: new Color(lip),
        type: s.kind,
        ridges,
        phase: (number * 2.39996) % TAU,
        patina: 0,
        wetness: 0,
        sandLine: -10,
      }),
    )
    created.scale.setScalar(s.size)
    created.userData.patina = s.chipped ? 1 : 0.47 + 0.34 * Math.sin(number * 5.2)
    created.name = s.id
    models.set(s.id, created)
    root.add(created)
    return created
  }
  function update(pool, camera) {
    for (const mesh of models.values()) mesh.visible = false
    for (const s of pool.shells) {
      const close = !camera || camera.position.distanceToSquared(s) < (5.4 * s.size) ** 2
      const mesh = model(s, close)
      mesh.visible = true
      const u = mesh.material.uniforms
      u.patina.value = mesh.userData.patina + s.wear * 0.61
      u.wetness.value = s.rinsed == null ? 0 : 1 - smooth(0, 18, pool.time - s.rinsed)
      u.sandLine.value = s.burial ? s.y - (0.31 - s.burial * 1.4) * s.size : -10
      mesh.position.set(s.x, s.y - (s.dive ?? 0) * s.size, s.z)
      mesh.rotation.set(s.pitch, s.yaw, s.roll, 'YXZ')
      mesh.userData.id = s.owner ?? s.id
    }
    for (const [id, mesh] of models) {
      if (mesh.visible) continue
      root.remove(mesh)
      mesh.material.dispose()
      models.delete(id)
    }
  }
  return { root, models, update }
}
