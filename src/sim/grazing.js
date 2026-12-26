import { rocks, surface, waterAt } from './habitat.js'
import { clamp, smooth } from './math.js'

// One small texture tile per grazed rock. The same depletion field drives
// the walkers' grazing rate and the amount of algae left on the stone.
export const sites = [rocks[24], rocks[27]]
export const TILE = 96,
  SPAN = 1.38
const width = sites.length * TILE
const u = (i, x) => (i + 0.5 + (x - sites[i].x) / SPAN) * TILE
const v = (i, z) => (0.5 + (z - sites[i].z) / SPAN) * TILE
const pixel = (x, z) => Math.floor(x) + Math.floor(z) * width

function pose(s, i) {
  const rock = sites[i],
    a = s.angle
  const radius = 0.41 + 0.084 * Math.sin(2.35 * a) + 0.047 * Math.cos(4.72 * a + 0.76)
  const change = 0.084 * 2.35 * Math.cos(2.35 * a) - 0.047 * 4.72 * Math.sin(4.72 * a + 0.76)
  const sn = Math.sin(a),
    cs = Math.cos(a)
  s.x = rock.x + (i ? -0.05 : 0.064) + rock.w * cs * radius * 0.78
  s.z = rock.z + rock.d * sn * radius * 0.78
  s.y = surface(s.x, s.z)
  s.yaw = Math.atan2(rock.w * (cs * change - sn * radius), rock.d * (sn * change + cs * radius))
}

export function grazing() {
  const snails = sites.map((_, i) => {
    const s = {
      id: 'snail-' + (i + 1),
      species: 'snail',
      angle: i ? 2.91 : 0.15,
      active: 0,
      retreat: 0,
      size: i ? 0.36 : 0.41,
    }
    pose(s, i)
    return s
  })
  return { snails, grazed: new Uint8Array(width * TILE) }
}

function rasp(map, x, z) {
  // Rows of fine tooth marks fade from the middle to the edges of the foot.
  for (let j = Math.floor(z) - 4; j <= z + 4; j++)
    for (let k = Math.floor(x) - 4; k <= x + 4; k++) {
      const d = (k + 0.5 - x) ** 2 + (j + 0.5 - z) ** 2
      if (d > 16) continue
      const at = pixel(k, j)
      map[at] = Math.max(map[at], Math.round(246 * (1 - smooth(0.35, 11.7, d))))
    }
}

export function graze(p, dt) {
  const map = p.grazed
  // One full day is 288 seconds. A clean track grows over in about two minutes.
  if (p.tick % 30 === 0) for (let j = 0; j < map.length; j++) if (map[j]) map[j]--
  for (let i = 0; i < p.snails.length; i++) {
    const s = p.snails[i]
    s.retreat = Math.max(0, s.retreat - dt)
    const wet = Math.max(waterAt(p, s.x, s.z), p.wet)
    const active = s.retreat ? 0 : smooth(-0.06, 0.08, wet - s.y)
    s.active += (active - s.active) * (active > s.active ? 0.021 : 0.21)
    if (s.active < 0.005) continue
    const x = u(i, s.x + Math.sin(s.yaw) * s.size * 0.28),
      z = v(i, s.z + Math.cos(s.yaw) * s.size * 0.28)
    const eaten = map[pixel(x, z)] / 255
    const pace = clamp(0.71 + 0.31 * Math.sin(p.time * 0.64 + i) + 0.18 * Math.sin(p.time * 1.72 + i), 0.05, 1)
    s.angle += dt * s.active * (0.039 + 0.036 * eaten) * pace * (1.34 - 0.34 * p.day)
    pose(s, i)
    if (s.active > 0.78 && p.tick % 15 === 0) rasp(map, x, z)
  }
}
