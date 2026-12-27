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
// A crab cannot judge trapped sediment by the silhouette. Once a shell
// is lifted or worn, the remaining grains contribute to the real load.
export function load(c, s) {
  const lifted = s.owner === c.id || (s.claimed === c.id && c.state === 'inspect')
  return (weight[s.kind] + (lifted ? 0.46 * (s.grit ?? 0) : 0)) * (s.size / c.size) ** 3
}
export const leverage = (s) => profile[s.kind] / (weight[s.kind] * s.size)

export const unwieldy = (c, s) => load(c, s) * balance[c.profile].load > 1.3

// Experience travels with the animal, wear with the shell. A single wave
// subsides before the next one unless the animal stays in the wash.
export function weather(c, s, depth, speed, distance, dt) {
  const dry = 1 - smooth(0.01, 0.24, depth / c.size)
  c.haul = clamp(c.haul + distance * dry * 0.21 - dt * (1 - dry) * 0.021)
  // A heavy spire costs effort even under water. A stationary animal
  // recovers, while each stride with an awkward load adds to the next.
  const heavy = smooth(1.24, 1.91, load(c, s))
  c.fatigue = clamp((c.fatigue ?? 0) + distance * heavy * (0.086 + dry * 0.079) - dt * (distance ? 0.005 : 0.027))
  c.surge = clamp(c.surge + dt * (Math.max(0, speed - 0.18) * 0.68 - 0.0031))
  s.wear = clamp(s.wear + (distance * (0.64 + dry) + dt * Math.max(0, speed - 0.22)) * 0.0084)
}

function exposure(c, s, mass = load(c, s)) {
  const drag = leverage(s) * c.size
  const surf = smooth(0.42, 1, c.surge ?? 0) * drag * 0.19
  const sand = smooth(0.35, 0.97, c.haul ?? 0) * mass * 0.25
  const fatigue = 0.13 * smooth(0.64, 1, c.fatigue ?? 0) * smooth(1.32, 1.91, mass)
  return surf + sand + fatigue + 0.18 * smooth(0.27, 1, s.wear ?? 0)
}

export function advantage(c, old, next) {
  return exposure(c, old) - exposure(c, next)
}

export function cost(c, s, mass = load(c, s)) {
  const { ideal, load: sensitivity } = balance[c.profile]
  const space = (cavity[s.kind] * s.size) / c.size
  const damage = s.chipped ? 0.26 : s.nicked ? 0.032 : 0
  return (
    Math.abs(space - ideal) + damage + sensitivity * Math.max(0, mass - 1.3) * 0.12 + exposure(c, s, mass)
  )
}

// Both openings have now been handled. Charge for carrying the measured
// weight over exposed sand, and a little extra for retracing the route.
export function prefersFirst(c, first, second, depth) {
  const dry = 1 - smooth(0.015, 0.29, depth / c.size)
  const extra = (first.mass - load(c, second)) * dry * 0.19 * balance[c.profile].load
  return cost(c, first, first.mass) + extra + 0.009 < cost(c, second)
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
export const EXCHANGE = 2.45

export function familiar(c, s) {
  return c.choice?.id === s.id || c.previousShell === s.id || s.rejected?.includes(c.id) || c.fright?.shell === s.id
}

// The undisturbed rhythm is fixed at contact. A tap can change the
// remaining travel without moving either end of the path.
export function transferTime(c, s) {
  const heft = smooth(1.57, 1.96, load(c, s))
  const hurry = c.profile === 1 && !s.nicked && !c.comparing ? 0.25 + 0.09 * c.guard : 0
  const caution = c.profile === 2 ? 0.41 * heft : 0.11 * heft
  return EXCHANGE + caution + 0.18 * c.vigilance - hurry - (c.returning ? 0.22 : 0)
}

export function transferProgress(c) {
  let elapsed = c.elapsed
  const r = c.reflex
  if (r && elapsed >= r.at) {
    const age = elapsed - r.at
    elapsed = r.back ? r.at * (1 - smooth(0, r.back, age)) :
      r.at + Math.max(0, age - r.pause) * (1 + 0.42 * r.force)
  }
  const t = clamp(elapsed / (c.wait || EXCHANGE))
  if (c.profile === 0) return t
  // A quick pivot with a longer last pull, or a short pause to plant
  // the back feet. Both curves are monotone with fixed endpoints.
  if (c.profile === 1) return t + 0.071 * Math.sin(Math.PI * t)
  return t - 0.083 * smooth(0.13, 0.3, t) + 0.083 * smooth(0.37, 0.79, t)
}

// The smallest animal sets a heavy shell down once to find a better
// purchase. This single effort drives the lip, feet, shoulders and gaze.
export function liftEffort(c, s) {
  if (!s || c.profile !== 2 || c.state !== 'inspect') return 0
  const t = c.elapsed / c.wait
  return smooth(1.04, 1.73, load(c, s)) * smooth(0.29, 0.45, t) * (1 - smooth(0.53, 0.72, t))
}

// The new load comes onto the legs before the old shell changes hands.
// Keep the same compression across the exchange -> trial/settle boundary.
export function seating(c, s) {
  const force = c.state === 'exchange' ? smooth(0.77, 0.97, transferProgress(c)) :
    c.state === 'trial' || c.state === 'settle' ? 1 - smooth(0.06, 0.63, c.elapsed) : 0
  return force && force * (0.46 + 0.54 * smooth(0.78, 1.93, load(c, s)))
}

// Set the inspection rhythm once at contact. The verdict still depends
// on the circumstances at release, even if the tide turned in between.
export function inspection(c, old, s) {
  if (c.returning) return 1.84
  const pace = [1, 0.89, 1.07][c.profile]
  if (familiar(c, s)) return pace * (s.chipped ? 2.41 : 2.63)
  if (s.chipped) return pace * INSPECT
  // With a cramped home the first usable opening gets a full, direct
  // inspection. A marginal improvement calls for more comparison.
  if (old.size * cavity[old.kind] < 0.91 * c.size && load(c, s) < 1.6 && !s.nicked) return INSPECT
  const close = Math.abs(cost(c, old) - cost(c, s))
  const compare = 1 - smooth(0.022, 0.1, close)
  const heft = smooth(1.42, 1.94, load(c, s))
  return pace * (INSPECT + compare * 0.79 + 0.4 * heft + (s.nicked ? 0.35 : 0))
}
