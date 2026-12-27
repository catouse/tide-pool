import { clamp, smooth } from './math.js'

// Size is relative to the recipient. Once in the pool each shell keeps its
// physical dimensions, even if another crab eventually picks it up.
export const offerings = {
  light: { kind: 4, scale: 0.98, size: 0.72 },
  roomy: { kind: 1, scale: 1.09, size: 0.92 },
  heavy: { kind: 3, scale: 1.16, size: 1.13 },
  chipped: { kind: 0, scale: 1.05, size: 0.82, chipped: true },
}

const balance = [
  { ideal: 1.055, caution: 0.043, load: 0.74 },
  { ideal: 1.09, caution: 0.026, load: 0.46 },
  { ideal: 1.035, caution: 0.034, load: 1.1 },
]

// Exterior size can be judged before contact. A chipped lip, a narrow opening
// or a poor balance only becomes apparent on turning the shell over.
const cavity = [1, 0.99, 1, 0.955, 1.02]
const weight = [1, 1.03, 0.96, 1.23, 0.82]
// Exposed area and lever arm of the spire. A low whorl catches less water
// than a tall one. A thin shell can still be easy to sweep sideways.
const profile = [0.95, 1.28, 0.75, 1.54, 1.03]
export const load = (c, s) => weight[s.kind] * (s.size / c.size) ** 3
export const leverage = (s) => profile[s.kind] / (weight[s.kind] * s.size)

export const unwieldy = (c, s) => load(c, s) * balance[c.profile].load > 1.3

// Experience travels with the animal, wear with the shell. A single wave
// subsides before the next one unless the animal stays in the wash.
export function weather(c, s, depth, speed, distance, dt) {
  const dry = 1 - smooth(0.01, 0.24, depth / c.size)
  c.haul = clamp(c.haul + distance * dry * 0.21 - dt * (1 - dry) * 0.021)
  c.surge = clamp(c.surge + dt * (Math.max(0, speed - 0.18) * 0.68 - 0.0031))
  s.wear = clamp(s.wear + (distance * (0.64 + dry) + dt * Math.max(0, speed - 0.22)) * 0.0084)
}

function exposure(c, s) {
  const drag = leverage(s) * c.size
  const surf = smooth(0.42, 1, c.surge ?? 0) * drag * 0.19
  const sand = smooth(0.35, 0.97, c.haul ?? 0) * load(c, s) * 0.25
  return surf + sand + 0.18 * smooth(0.27, 1, s.wear ?? 0)
}

export function advantage(c, old, next) {
  return exposure(c, old) - exposure(c, next)
}

export function cost(c, s) {
  const { ideal, load: sensitivity } = balance[c.profile]
  const space = (cavity[s.kind] * s.size) / c.size
  const damage = s.chipped ? 0.26 : s.nicked ? 0.032 : 0
  return (
    Math.abs(space - ideal) + damage + sensitivity * Math.max(0, load(c, s) - 1.3) * 0.12 + exposure(c, s)
  )
}

export function assess(c, old, shell) {
  const { caution } = balance[c.profile]
  const room = (cavity[shell.kind] * shell.size) / c.size
  if (room < 0.91) return 'tight'
  if (room > 1.26) return 'loose'
  if (shell.chipped && !old.chipped) return 'chip'
  if (cost(c, old) - cost(c, shell) < caution) return load(c, shell) > 1.6 ? 'heavy' : 'keep'
  return null
}

export const INSPECT = 3.6

// Set the inspection rhythm once at contact. The verdict still depends
// on the circumstances at release, even if the tide turned in between.
export function inspection(c, old, s) {
  if (c.returning) return 1.84
  const familiar = c.previousShell === s.id || s.rejected?.includes(c.id)
  const pace = [1, 0.89, 1.07][c.profile]
  if (familiar) return pace * (s.chipped ? 2.41 : 2.63)
  if (s.chipped) return pace * INSPECT
  // With a cramped home the first usable opening gets a full, direct
  // inspection. A marginal improvement calls for more comparison.
  if (old.size * cavity[old.kind] < 0.91 * c.size && load(c, s) < 1.6 && !s.nicked) return INSPECT
  const close = Math.abs(cost(c, old) - cost(c, s))
  const compare = 1 - smooth(0.022, 0.1, close)
  const heft = smooth(1.42, 1.94, load(c, s))
  return pace * (INSPECT + compare * 0.79 + 0.4 * heft + (s.nicked ? 0.35 : 0))
}
