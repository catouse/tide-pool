export const TAU = Math.PI * 2
export const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v))
export const mix = (a, b, t) => a + (b - a) * t
export const ease = (t) => t * t * (3 - 2 * t)
export const smooth = (a, b, x) => ease(clamp((x - a) / (b - a)))
export const delta = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
export const angle = (a, b, t) => a + delta(a, b) * t
export const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
export const bearing = (a, b) => Math.atan2(b.x - a.x, b.z - a.z)

export function randomStream(seed) {
  function next() {
    let n = (seed = (seed + 0x6d2b79f5) | 0)
    n = Math.imul(n ^ (n >>> 15), n | 1)
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61)
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296
  }
  next.copy = () => randomStream(seed)
  return next
}

function hash(x, y) {
  let n = Math.imul(x, 1597334677) ^ Math.imul(y, 3812015801)
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295
}

export function noise(x, z) {
  const i = Math.floor(x),
    j = Math.floor(z)
  const a = ease(x - i),
    b = ease(z - j)
  return mix(mix(hash(i, j), hash(i + 1, j), a), mix(hash(i, j + 1), hash(i + 1, j + 1), a), b)
}
