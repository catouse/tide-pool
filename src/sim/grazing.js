import { rocks, surface, waterAt } from './habitat.js'
import { clamp, noise, smooth } from './math.js'

// One small texture tile per grazed rock. The same depletion field drives
// the walkers' grazing rate and the amount of algae left on the stone.
export const sites = [rocks[24], rocks[27]]
export const TILE = 96,
  SPAN = 1.38
const width = sites.length * TILE
const u = (i, x) => (i + 0.5 + (x - sites[i].x) / SPAN) * TILE
const v = (i, z) => (0.5 + (z - sites[i].z) / SPAN) * TILE
const pixel = (x, z) => Math.floor(x) + Math.floor(z) * width

// Pores on the same patch of stone stay favourable through successive
// visits. Only the middle of each tile is within reach of the snails.
const height = new Float32Array(width * TILE)
const pores = new Float32Array(width * TILE)
for (let j = 0; j < height.length; j++) {
  const x = j % width,
    z = Math.floor(j / width)
  const site = sites[Math.floor(x / TILE)]
  const dx = ((x % TILE) + 0.5 - TILE / 2) * (SPAN / TILE),
    dz = (z + 0.5 - TILE / 2) * (SPAN / TILE)
  if (dx * dx + dz * dz > 0.44 ** 2) continue
  height[j] = surface(site.x + dx, site.z + dz)
  pores[j] = smooth(0.15, 0.85, noise(x * 0.27, z * 0.27))
}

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

function rasp(map, x, z, yaw) {
  const sn = Math.sin(yaw),
    cs = Math.cos(yaw)
  for (let j = Math.floor(z) - 4; j <= z + 4; j++)
    for (let k = Math.floor(x) - 4; k <= x + 4; k++) {
      const dx = k + 0.5 - x,
        dz = j + 0.5 - z
      const d = dx * dx + dz * dz
      if (d > 16) continue
      const at = pixel(k, j)
      const across = dx * cs - dz * sn
      const tooth = 0.74 + 0.26 * smooth(0, 1.1, Math.abs(across))
      map[at] = Math.max(map[at], Math.round(246 * tooth * (1 - smooth(1.2, 11.7, d))))
    }
}

export function graze(p, dt) {
  const map = p.grazed
  // Over one to two minutes the wet, sunlit patches close first. Recovery
  // changes the next grazing pass as well as the colour in the renderer.
  if (p.tick % 30 === 0) {
    const phase = ((p.tick / 30) % 8 + 0.5) / 8
    for (let j = 0; j < map.length; j++) {
      if (!map[j]) continue
      const growth = pores[j] * (0.26 + 0.74 * p.day) * smooth(-0.04, 0.07, p.wet - height[j])
      map[j] = Math.max(0, map[j] - (growth > phase ? 2 : 1))
    }
  }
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
    if (s.active > 0.78 && p.tick % 15 === 0) rasp(map, x, z, s.yaw)
  }
}
