import { mix, smooth, TAU } from './math.js'

// The shell skin is shared by the drawn spiral and the grazers' contact
// test. A point stays on its whorl as the shell rolls or changes hands.
export const forms = [
  // Growth rate, spire, inclination and number of ribs.
  [0.85, 0.421, 0.56, 16],
  [0.775, 0.638, 0.63, 12],
  [0.957, 0.4, 0.47, 17],
  [0.72, 0.71, 0.74, 10],
  [0.94, 0.43, 0.48, 20],
].map(([rate, height, lean, ribs], kind) => {
  const norm = Math.hypot(1, 0.23)
  const rise = Math.sqrt(1 - lean * lean)
  const axis = { x: lean / norm, y: rise / norm, z: -0.23 / norm }
  const r = { x: rise, y: -lean }
  const f = { x: -axis.z * lean, y: -axis.z * rise, z: 1 / norm }
  return { rate, height, ribs, axis, r, f, conical: kind === 1 || kind === 3 }
})

export const rimThickness = (kind, u) => 0.014 + 0.004 * Math.cos(u * TAU + kind)

export function whorl(kind, u, t, damage = 0) {
  const { rate, height, ribs, axis, r, f, conical } = forms[kind]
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
  return { x, y, z: z - chip - scallop, light }
}

// Same roll, pitch, yaw order as the shell mesh. Grazers only climb on
// settled shells, so no falling or wave submergence offset is needed.
export function onShell(s, point) {
  const sr = Math.sin(s.roll), cr = Math.cos(s.roll)
  const sp = Math.sin(s.pitch), cp = Math.cos(s.pitch)
  const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw)
  const x = cr * point.x - sr * point.y
  const y = sr * point.x + cr * point.y
  const z = sp * y + cp * point.z
  return {
    x: s.x + (cy * x + sy * z) * s.size,
    y: s.y + (cp * y - sp * point.z) * s.size,
    z: s.z + (cy * z - sy * x) * s.size,
  }
}

export const brushAt = (wipe) => 0.149 + 0.084 * wipe

// Clean enamel slowly recolonises. Structural wear never washes away.
export function growFilm(s, day, wet, dt) {
  const damp = smooth(-0.09, 0.16, wet - s.y)
  const growth = dt * (0.16 + 0.84 * day) * damp * (s.owner ? 0.0036 : 0.0052)
  s.film += (1 - s.film) * growth - s.film * (1 - damp) * dt * 0.00092
  s.brushed = Math.max(0, s.brushed - 1.26 * growth)
  if (s.rasp) {
    s.rasp.amount -= growth * 1.38
    if (s.rasp.amount <= 0) s.rasp = null
  }
}
