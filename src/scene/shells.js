import { Color, Group, Mesh, Vector3 } from 'three'
import { mix, smooth, TAU } from '../sim/math.js'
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
  uniform float type, ridges;
  void main() {
    vec3 n = normalize(N);
    if (dot(n,cameraPosition - P) < 0.) n = -n;
    float a = UV.x * 6.2831853;
    float t = abs(UV.y);
    vec2 tex = vec2(cos(a)+sin(a)*.36, t*4.);
    float grit = texture2D(grain,tex*2.45).a;
    float marbling = field(tex*.58);
    float fine = field(tex*4.82);
    float ring = a * 15. + .45 * marbling;
    float turn = t*6.2831853*ridges+1.09*sin(a*2.)+1.4*(fine-.5)+1.13*sin(a+1.);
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
    float grooves = sin(ring*2.65+t*.75+marbling)*.055+sin(turn*4.6)*.059;
    float err = (fine - .5)*.39 + (grit-.5)*.26;
    enamel *= 1. + grooves + err + .24*(marbling-.5);
    enamel = mix(lip,enamel,smoothstep(.007,.038,t));
    if(UV.y<0.) {
      enamel = mix(lip,vec3(.32,.075,.024),smoothstep(.015,.17,t));
      enamel *= exp(-t*12.5);
    }
    vec2 etched = texture2D(grain,tex*1.6).rg-.5;
    n = normalize(n + vec3(etched,.4*grooves)*.124);
    gl_FragColor = vec4(shade(enamel,n,98.,UV.y<-.018?.09:.28,C.r),1.);
  }
`

function whorls(kind) {
  const [, , , rate, height, lean, ribs] = forms[kind]
  const geo = new Patch()
  const axis = new Vector3(lean, Math.sqrt(1 - lean * lean), -0.23).normalize()
  const r = new Vector3(axis.y, -axis.x, 0).normalize()
  const f = new Vector3().crossVectors(r, axis).normalize()
  const ao = new Color()
  const conical = kind === 1 || kind === 3
  const tube = (inner, rows) =>
    geo.grid(52, rows, (u, v, i, j) => {
      const t = inner ? v * 0.32 : 0.004 * j + 3.9 * v ** 3.7
      const s = Math.exp(-t * rate) * (1 + 0.31 * Math.sin(Math.PI * smooth(0, 0.86, t)))
      const a = 0.18 - TAU * t
      const b = u * TAU
      const mouth = 1 - smooth(0, 0.32, t)
      const flute = Math.max(0, Math.sin((t * ribs + 0.11) * TAU + 0.6 * Math.sin(2 * b)))
      const ridge = Math.exp(-Math.pow((Math.sin(b) - 0.68) * 4.6, 2)) * smooth(0.0, 0.56, Math.cos(b))
      const knob = (conical ? 0.035 : 0.014) * flute ** 4 * ridge
      const lip = 0.019 * Math.exp(-Math.pow(t * 109, 2))
      const thick =
        0.284 +
        lip +
        knob +
        (conical ? 0.017 : 0.009) * flute ** 3 +
        0.0032 * Math.sin(32 * b) +
        0.0028 * Math.sin(t * ribs * TAU * 3) -
        (inner ? 0.027 : 0)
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
      const light = inner ? 0.8 - 0.74 * v : 0.35 + 0.65 * smooth(-0.48, 0.66, Math.cos(b)) - 0.15 * (1 - s)
      geo.add(x, y, z, ao.setRGB(light, 1, 1), u, inner ? -t - 0.00001 : t)
    })
  tube(false, 225)
  tube(true, 42)
  // Rolled edge closing the outer and inner whorls.
  const a = 226 * 53 * 3
  geo.grid(52, 4, (u, v, i) => {
    const j = i * 3
    const point = (k) => mix(geo.p[j + k], geo.p[a + j + k], v)
    geo.add(point(0), point(1), point(2) + 0.012 * Math.sin(v * Math.PI), 0xffffff, u, 0)
  })
  return geo.geometry()
}

export function createShells(shared) {
  const root = new Group(),
    models = new Map(),
    types = new Map()
  function model(s) {
    if (!types.has(s.kind)) {
      const [base, pattern, lip, , , , ridges] = forms[s.kind]
      types.set(
        s.kind,
        new Mesh(
          whorls(s.kind),
          material(shared, glaze, {
            ivory: new Color(base),
            ink: new Color(pattern),
            lip: new Color(lip),
            type: s.kind,
            ridges,
          }),
        ),
      )
    }
    const mesh = types.get(s.kind).clone()
    mesh.scale.setScalar(s.size)
    mesh.name = s.id
    models.set(s.id, mesh)
    root.add(mesh)
    return mesh
  }
  function update(pool) {
    for (const s of pool.shells) {
      const mesh = models.get(s.id) ?? model(s)
      mesh.position.set(s.x, s.y, s.z)
      mesh.rotation.set(s.pitch, s.yaw, 0, 'YXZ')
      mesh.userData.id = s.owner ?? s.id
    }
  }
  return { root, models, update }
}
