// Size is relative to the recipient. Once in the pool each shell keeps its
// physical dimensions, even if another crab eventually picks it up.
export const offerings = {
  light: { kind: 4, scale: 0.98 },
  roomy: { kind: 1, scale: 1.09 },
  heavy: { kind: 3, scale: 1.16 },
  chipped: { kind: 0, scale: 1.05, chipped: true },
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
export const load = (c, s) => weight[s.kind] * (s.size / c.size) ** 3

export const unwieldy = (c, s) => load(c, s) * balance[c.profile].load > 1.3

export function cost(c, s) {
  const { ideal, load: sensitivity } = balance[c.profile]
  const space = (cavity[s.kind] * s.size) / c.size
  const damage = s.chipped ? 0.26 : s.nicked ? 0.032 : 0
  return Math.abs(space - ideal) + damage + sensitivity * Math.max(0, load(c, s) - 1.3) * 0.12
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
