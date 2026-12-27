// Run the same terrain, collisions and behaviour as the WebGL app, without drawing.
import { act, byId, createPool, HIGH, LOW, MAX_SHELLS, PERIOD, step, STEP } from '../src/sim/pool.js'
import { basins, clearOfRocks, surface } from '../src/sim/habitat.js'
import { distance, randomStream } from '../src/sim/math.js'

const days = process.argv.includes('--long') ? 6 : 2
const ticks = Math.round((days * 2 * PERIOD) / STEP)

function check(seed, mode) {
  const interact = mode !== 'natural'
  const p = createPool(seed)
  const random = randomStream(seed)
  const start = p.shells.length
  let received = 0,
    longestStop = 0
  const moved = p.crabs.map((c) => ({ x: c.x, z: c.z, time: 0 }))
  function fail(what, obj) {
    throw new Error(
      `mode=${mode} seed=${seed} step=${p.tick} ${what} ${obj?.id ?? ''} (shells ${p.shells.length}/${start + received + p.arrivals - p.departures})`,
    )
  }
  function position(o) {
    if (!Number.isFinite(o.x + o.y + o.z) || Math.abs(o.x) > 7 || Math.abs(o.z) > 7)
      fail('invalid position', o)
  }
  for (let t = 0; t < ticks; t++) {
    if (interact) {
      if (mode === 'mixed') {
        if (t % 987 === 510) act(p, { type: 'wave' })
        if (t % 347 === 24) {
          const c = p.crabs[Math.floor(t / 347) % p.crabs.length]
          act(p, {
            type: 'feed',
            x: c.x + 0.65 * Math.sin(c.yaw),
            z: c.z + 0.65 * Math.cos(c.yaw),
            sunk: t % 2 === 0,
          })
        }
        if (t % 643 < 60 && t % 6 === 0) {
          const a = t / 257
          act(p, {
            type: 'stroke',
            x: -1.21 + 1.73 * Math.cos(a),
            z: -1.46 + 1.5 * Math.sin(a),
            dx: Math.sin(a),
            dz: Math.cos(a),
          })
        }
      }
      if (t % 1379 === 10) {
        const crab = p.crabs[Math.floor(t / 1379) % p.crabs.length]
        if (act(p, { type: 'offer', id: crab.id })) received++
      }
      if (t % 317 === 0) act(p, { type: 'tide', phase: random() })
      if (t % 480 === 0) {
        const crab = p.crabs[(t / 480) % p.crabs.length]
        act(p, { type: 'splash', x: crab.x + 0.56, z: crab.z + 0.21 })
      }
    }
    step(p)
    if (!(p.level >= LOW && p.level <= HIGH && p.wet >= p.level)) fail('water level')
    if (p.sandTick === p.tick) {
      let mass = 0
      for (const value of p.sand) {
        if (Math.abs(value - 128) > 100) fail('unbounded sand relief')
        mass += value - 128
      }
      if (mass) fail('lost sediment')
    }
    for (let i = 0; i < basins.length; i++) {
      const { lip } = basins[i]
      if (!(p.retained[i] <= lip && p.retained[i] >= Math.min(lip, p.level))) fail('isolated water level')
      if (!(p.banks[i] >= p.retained[i] && p.banks[i] <= lip + 0.18)) fail('wet sand')
    }
    if (p.crabs.length !== 3 || p.fish.length !== 8 || p.anemones.length !== 12 || p.snails.length !== 2)
      fail('population')
    for (const s of p.snails) {
      position(s)
      if (s.y !== surface(s.x, s.z) || !(s.active >= 0 && s.active <= 1)) fail('snail detached', s)
      if (s.trip?.feeding) {
        const shell = byId(p, s.trip.shell)
        if (!shell?.rasp || shell.owner || shell.claimed || s.reach !== 1) fail('missed grazing contact', s)
      }
    }
    if (p.shells.length + p.departures !== start + received + p.arrivals || p.shells.length > MAX_SHELLS)
      fail('shell balance')
    if (p.arrivals > 3 + p.departures || new Set(p.shells.map((s) => s.id)).size !== p.shells.length)
      fail('shell supply')
    const visitor = p.shrimp
    if (visitor.state !== 'away') {
      position(visitor)
      if (visitor.y + 0.055 > p.level || visitor.y < surface(visitor.x, visitor.z) + 0.043)
        fail('shrimp outside the water', visitor)
      if (visitor.pinch && !byId(p, visitor.meal)) fail('missing scrap', visitor)
    }
    const { supplied, lost, crab, fish, anemone, shrimp } = p.meals
    let remaining = 0
    for (const f of p.food) {
      if (f.bites < 0 || f.bites > 3 || !Number.isInteger(f.bites)) fail('invalid portion', f)
      if (!f.bites && !f.heldBy) continue
      position(f)
      remaining += f.bites
      if (f.torn && (f.bites !== 1 || !(f.torn.wear >= 0 && f.torn.wear <= 1 && f.torn.dry >= 0 && f.torn.dry <= 1)))
        fail('invalid torn tip', f)
      if (f.heldBy) {
        const eater = byId(p, f.heldBy) ?? p.anemones.find((a) => a.id === f.heldBy)
        if (!f.bites || eater?.meal !== f.id) fail('lost food holder', f)
      }
    }
    if (remaining + lost + crab + fish + anemone + shrimp !== supplied) fail('food balance')
    for (const a of p.anemones) {
      if (!(a.open >= 0 && a.open <= 1)) fail('anemone response', a)
    }
    for (const f of p.fish) {
      position(f)
      if (f.y + 0.06 * f.size > p.level) fail('fish exposed', f)
      // Include the moving tail, head and centreline in terrain checks.
      for (const d of [-0.22, 0, 0.16]) {
        const across = d < 0 ? 0.064 * Math.sin(f.beat + d * 11.8) : 0
        const x = f.x + f.size * (Math.sin(f.yaw) * d + Math.cos(f.yaw) * across)
        const z = f.z + f.size * (Math.cos(f.yaw) * d - Math.sin(f.yaw) * across)
        if (f.y - 0.04 * f.size < surface(x, z)) fail('fish below the bed', f)
      }
    }
    for (const s of p.shells) {
      position(s)
      if (!(s.pooling >= 0 && s.pooling <= 1 && s.grit >= 0 && s.grit <= 1) || (s.owner && s.pooling))
        fail('invalid water or sediment inside shell', s)
      if (!(s.wear >= 0 && s.wear <= 1) || (s.outgoing && (s.owner || s.claimed))) fail('invalid vacancy', s)
      if (!(s.film >= 0 && s.film <= 1 && s.brushed >= 0 && s.brushed <= 1)) fail('shell film', s)
      if (s.owner && (s.claimed || byId(p, s.owner)?.shell !== s.id)) fail('invalid owner', s)
      if (s.claimed && (s.falling || byId(p, s.claimed)?.target !== s.id)) fail('invalid claim', s)
      if (s.y < surface(s.x, s.z, p)) fail('shell buried', s)
    }
    for (let i = 0; i < p.crabs.length; i++) {
      const c = p.crabs[i]
      position(c)
      if (!clearOfRocks(c.x, c.z, 0.35 * c.size)) fail('crab inside rock', c)
      if (!Number.isFinite(c.yaw + c.gait + c.tuck)) fail('invalid pose', c)
      const s = byId(p, c.shell)
      if (s?.owner !== c.id || (c.target && byId(p, c.target)?.claimed !== c.id))
        fail('lost shell or claim', c)
      for (const b of p.shells) {
        if (b !== s && !b.falling && distance(s, b) < 0.3 * (s.size + b.size)) fail('overlap with ' + b.id, s)
      }
      for (const other of p.crabs) {
        if (other !== c && distance(c, other) < 0.46 * (c.size + other.size)) fail('crab overlap', c)
      }
      for (const f of c.feet) {
        position(f)
        if (f.y < surface(f.x, f.z, p) - 0.005) fail('buried leg', c)
      }
      const last = moved[i]
      if (distance(last, c) > 0.12 * c.size) Object.assign(last, { x: c.x, z: c.z, time: p.time })
      longestStop = Math.max(longestStop, p.time - last.time)
      if (p.time - last.time > 60) fail('movement stalled', c)
    }
  }
  if (!interact && p.crabs.some((c) => c.swaps === 0)) fail('incomplete natural exchange chain')
  if (mode === 'mixed') {
    for (const type of ['wave', 'feed', 'stroke', 'offer', 'splash', 'tide']) {
      if (!p.inputs.some((input) => input.type === type)) fail('missing input ' + type)
    }
  }
  return {
    seed,
    mode,
    ticks,
    received,
    arrivals: p.arrivals,
    departures: p.departures,
    shells: p.shells.length,
    swaps: p.crabs.map((c) => c.swaps).join('/'),
    bites: [p.meals.crab, p.meals.fish, p.meals.anemone, p.meals.shrimp].join('/'),
    visits: p.shrimp.visits,
    longestStop: longestStop.toFixed(1) + ' s',
  }
}

const report = []
for (const seed of [27, 21, 55, 421, 3123]) report.push(check(seed, 'natural'))
for (const seed of [1298, 338, 4, 7732, 4562]) report.push(check(seed, 'interactive'))
for (const seed of [7732, 27, 3123, 1298, 4]) report.push(check(seed, 'mixed'))
console.table(report)
console.log(`${report.length * ticks} ticks, ${report.length * days} simulated days`)
