import test from 'node:test'
import assert from 'node:assert/strict'
import { createPool, act, advanceSteps, byId, step, tideHeight } from '../src/sim/pool.js'
import { breakWave, currentAt, surfaceCurrent, updateCurrent, writeCurrent, WIDTH, HEIGHT } from '../src/sim/current.js'
import { distance } from '../src/sim/math.js'
import { basins, bed, clearOfRocks, dampRefuge, pocket, surface, waterAt, waterPath } from '../src/sim/habitat.js'
import { driftFood, feed } from '../src/sim/food.js'
import { MAX_PLUMES } from '../src/sim/silt.js'
import { reliefAt, swashAt } from '../src/sim/swash.js'

test('a breaker moves sand into shell wakes and changes where the next wave carries a torn tip', () => {
  const p = advanceSteps(createPool(), 6670)
  const clone = ({ random, ...state }) => ({ random: random.copy(), ...structuredClone(state) })
  const bare = clone(p)
  bare.shells.length = 0
  act(p, { type: 'wave' })
  act(bare, { type: 'wave' })
  for (let i = 0; i < 460; i++) {
    step(p)
    // Expose the same stretch of beach to the same wave without shells.
    const { tick, time, level, trend, retained } = p
    Object.assign(bare, { tick, time, level, trend, retained })
    updateCurrent(bare)
  }
  const balanced = (s) => {
    assert.equal(s.sand.reduce((sum, n) => sum + n - 128, 0), 0)
    assert.ok(s.sand.every((n) => Math.abs(n - 128) <= 100))
  }
  balanced(p)
  assert.ok(reliefAt(p, -0.3, 0.7) > reliefAt(bare, -0.3, 0.7) + 0.006)
  assert.ok(bed(-1.3, 1.3, p) < bed(-1.3, 1.3) - 0.005)
  assert.ok(bed(-1.5, 1.5, p) > bed(-1.5, 1.5) + 0.004)
  const imprint = p.sand.slice()
  // Hold the tide still and vary only the relief. The low sill under
  // the new ridge no longer spills until a larger crest overtops it.
  function crossing(flat, strong) {
    const q = clone(p)
    if (flat) q.sand.fill(128)
    q.level = 0.124
    q.trend = q.surge = 0
    const f = feed(q, -1.3, 1.3, 'bed')
    f.bites = 1
    f.torn = { time: q.time - 3, x: 0, z: 0, wear: 0, dry: 0 }
    breakWave(q, strong)
    let open = 0
    for (let j = 0; j < 420; j++) {
      q.time = ++q.tick / 60
      updateCurrent(q)
      driftFood(q, 1 / 60)
      if (!pocket(q, -1.5, 1.5)) open++
    }
    balanced(q)
    return { open, f }
  }
  assert.equal(crossing(false, false).open, 0)
  assert.ok(crossing(true, false).open > 10)
  const crest = crossing(false, true)
  assert.ok(crest.open > 30)
  assert.ok(distance(crest.f, crossing(true, true).f) > 0.055)
  assert.deepEqual(p.sand, imprint)
  advanceSteps(p, 4200)
  balanced(p)
  assert.ok(p.sand.every((n) => Math.abs(n - 128) < 9))
})

test('the packed current matches drifting food across dry banks, isolated pools and moving sand', () => {
  const p = createPool()
  p.level = 0.124
  p.surge = 0
  p.trend = -1
  const bytes = new Uint8Array(WIDTH * HEIGHT * 4)
  breakWave(p, true)
  for (const tick of [1, 198, 252, 460]) {
    while (p.tick < tick) {
      p.time = ++p.tick / 60
      updateCurrent(p)
    }
    writeCurrent(p, bytes)
    for (let i = 0; i < p.sand.length; i++) {
      const x = (i % WIDTH + 0.5 - WIDTH / 2) * 0.2
      const z = (Math.floor(i / WIDTH) + 0.5 - HEIGHT / 2) * 0.2
      const v = surfaceCurrent(p, x, z)
      assert.equal(bytes[4 * i], Math.round(128 + 76 * v.x))
      assert.equal(bytes[4 * i + 1], Math.round(128 + 76 * v.z))
      assert.equal(bytes[4 * i + 2], Math.round(255 * v.crest))
    }
  }
  assert.ok(p.sand.some((n) => n !== 128))
})

test('low tide runup crosses the lowest sill, then drains in streaks without lifting the entire tide', () => {
  const p = advanceSteps(createPool(), 6670)
  const still = advanceSteps(createPool(), 6670)
  const b = basins[2]
  const x = -1.3,
    z = 0.75
  assert.ok(waterAt(p, x, z) < bed(x, z))
  assert.ok(act(p, { type: 'wave' }))
  advanceSteps(p, 198)
  assert.ok(waterAt(p, x, z) > bed(x, z) + 0.1)
  assert.ok(waterAt(p, b.x, b.z) > b.lip)
  assert.ok(currentAt(p, x, z).z > 0.45)
  assert.ok(p.silt.some((a) => a.y > p.level))
  advanceSteps(p, 36)
  assert.ok(currentAt(p, x, z).z < -0.12)
  advanceSteps(p, 255)
  advanceSteps(still, 489)
  assert.equal(p.level, still.level)
  assert.equal(waterAt(p, x, z), still.level)
  assert.ok(swashAt(p, x, z, 1) > 0.66)
  assert.equal(swashAt(p, 0.9, 1.9, 1), 0)
  assert.ok(p.retained[2] > still.retained[2] + 0.009 && p.retained[2] <= b.lip)
  assert.ok(p.banks[2] > still.banks[2])
  assert.deepEqual(p.banks.slice(0, 2), still.banks.slice(0, 2))
  assert.deepEqual(p.retained.slice(0, 2), still.retained.slice(0, 2))
  advanceSteps(p, 860)
  assert.equal(p.swash, null)
})

test('sand hollows drain independently and a second flood joins all three back to the sea', () => {
  const p = advanceSteps(createPool(), 6200)
  const water = p.retained.slice()
  const wet = p.banks.slice()
  advanceSteps(p, 940)
  const loss = water.map((h, i) => h - p.retained[i])
  assert.ok(loss[1] > 2 * loss[2] && loss[2] > loss[0])
  for (const [i, b] of basins.entries()) {
    assert.ok(wet[i] > p.banks[i] && p.banks[i] > p.retained[i])
    assert.equal(waterAt(p, b.x, b.z), p.retained[i])
    assert.ok(dampRefuge(p, b.x, b.z, bed(b.x, b.z)) > 0.78)
  }
  advanceSteps(p, 1850)
  for (const b of basins) {
    assert.equal(dampRefuge(p, b.x, b.z, bed(b.x, b.z)), 0)
    assert.equal(waterAt(p, b.x, b.z), p.level)
  }
})

test('at the same tide the damp margin wins a close choice of food or shells until the sand dries', () => {
  const edge = { x: 1.84, z: -0.14 }, near = { x: 0.74, z: 0.9 }
  const ebb = advanceSteps(createPool(), 6200), flood = advanceSteps(createPool(), 7140)
  assert.ok(Math.abs(ebb.level - flood.level) < 0.001)
  assert.ok(bed(edge.x, edge.z) > ebb.retained[1])
  // Fix the crab and sea level, changing only the history of the bank.
  function choice(history, food) {
    const p = createPool(), c = p.crabs[2]
    p.phase = ebb.phase
    p.level = ebb.level
    p.retained = history.retained.slice()
    p.banks = history.banks.slice()
    Object.assign(c, { x: 0.74, z: -0.14, y: bed(0.74, -0.14), wait: 0 })
    p.crabs = [c]
    p.shells = [byId(p, c.shell)]
    for (const pt of [near, edge]) {
      if (food) feed(p, pt.x, pt.z, 'bed')
      else p.shells.push({
        ...p.shells[0], id: 'shell-' + (p.shells.length + 3), ...pt, y: bed(pt.x, pt.z) + 0.32 * 0.65,
        owner: null, kind: 1, size: 0.65, placed: true,
      })
    }
    step(p)
    return byId(p, food ? c.meal : c.target).x
  }
  for (const food of [true, false]) {
    assert.equal(choice(ebb, food), edge.x)
    assert.equal(choice(flood, food), near.x)
  }
})

test('a crest frees a buried lip, redeposits sand and erases only the low half of a trail', () => {
  const p = advanceSteps(createPool(), 6670)
  act(p, { type: 'wave' })
  advanceSteps(p, 144)
  const shell = p.shells[4]
  shell.burial = 0.13
  shell.y -= shell.burial * shell.size
  const marks = [
    [-1.3, 0.75],
    [-0.9, 0.92],
    [-0.1, 0.2],
    [0.88, 0.9],
  ].map(([x, z]) => ({ x, z, y: bed(x, z), size: 1, life: 1, time: p.time }))
  p.tracks.push(...marks)
  advanceSteps(p, 48)
  assert.equal(shell.burial, 0)
  advanceSteps(p, 60)
  assert.ok(shell.burial > 0.01 && shell.y > bed(shell.x, shell.z))
  assert.deepEqual(marks.map((m) => p.tracks.includes(m)), [false, false, true, true])
  assert.ok(marks[0].life <= 0 && marks[2].life < marks[3].life)
})

test('a chosen shell drifts until contact, then a directed wash cannot pull it through the claws', () => {
  const p = advanceSteps(createPool(), 130),
    c = p.crabs[0],
    s = byId(p, c.target)
  const before = { ...s }
  assert.equal(s.claimed, c.id)
  assert.ok(act(p, { type: 'stroke', x: s.x, z: s.z, dx: 0.4, dz: 0.13 }))
  advanceSteps(p, 46)
  assert.ok(distance(s, before) > 0.02)
  for (let i = 0; i < 400 && c.state === 'approach'; i++) step(p)
  assert.equal(c.state, 'inspect')
  const held = { ...s }
  act(p, { type: 'stroke', x: s.x, z: s.z, dx: -0.48, dz: 0.1 })
  advanceSteps(p, 60)
  assert.equal(distance(s, held), 0)
})

test('the same breaker loads an upstream mouth, tips the flank and leaves a dry shell at rest', () => {
  const { random, ...before } = advanceSteps(createPool(27), 6670)
  for (const turn of [0, Math.PI, Math.PI / 2]) {
    const p = { ...structuredClone(before), random: random.copy() }
    const s = byId(p, 'shell-2'), dry = byId(p, 'shell-6')
    s.yaw += turn
    act(p, { type: 'wave' })
    let fill = 0, roll = 0, brace = 0, split = false
    for (let i = 0; i < 440; i++) {
      const previous = s.roll
      step(p)
      assert.ok(Math.abs(s.roll - previous) < 0.094)
      fill = Math.max(fill, s.rock?.fill ?? 0)
      roll = Math.max(roll, Math.abs(s.roll))
      brace = Math.max(brace, p.crabs[0].brace)
      assert.equal(dry.roll, 0)
      assert.equal(dry.pitch, -0.15)
      assert.ok(p.eddies.length <= p.shells.length)
      split ||= p.eddies.some((e) => e.id === s.id && e.force > 0.75)
    }
    if (turn === 0) assert.ok(fill < 0.05 && roll > 0.12)
    if (turn === Math.PI) assert.ok(fill > 0.8)
    if (turn === Math.PI / 2) assert.ok(roll > 0.29)
    assert.ok(split && brace > 0.7 && s.burial > 0.02)
    assert.ok(s.pooling > 0.25 && s.grit > 0.1)
    assert.equal(dry.grit, 0)
    assert.equal(s.pitch, -0.15)
    assert.equal(s.roll, 0)
    assert.equal(p.crabs[0].brace, 0)
    assert.equal(p.eddies.length, 0)
  }
})

test('a surface wake splits around the whorl and rejoins in the lee without driving the bed', () => {
  const p = createPool()
  const e = { id: 'shell-1', x: 0, z: 0, r: 0.23, u: 0, v: 1, force: 0.9, time: p.time }
  p.eddies.push(e)
  for (const side of [-1, 1]) {
    const x = 0.19 * side
    assert.ok(surfaceCurrent(p, x, -0.17).x * side > 0.36)
    assert.ok(surfaceCurrent(p, x, 0.38).x * side < -0.22)
    assert.equal(currentAt(p, x, -0.17, {}, true).x, 0)
  }
  assert.ok(surfaceCurrent(p, 0, 0.38).z < -0.51)
  const bytes = new Uint8Array(WIDTH * HEIGHT * 4)
  writeCurrent(p, bytes)
  const i = 4 * ((HEIGHT / 2 - 1) * WIDTH + WIDTH / 2)
  assert.ok(Math.abs((bytes[i] - 128) / 76 - surfaceCurrent(p, 0.1, -0.1).x) < 0.01)
  advanceSteps(p, 90)
  assert.equal(p.eddies.length, 0)
})

test('minor drift error does not feed back into the school through a moving obstacle', () => {
  function drift(delta) {
    const pool = advanceSteps(createPool(55), 130)
    const shell = byId(pool, pool.crabs[0].target)
    const { x, z } = shell
    shell.z += delta
    assert.ok(act(pool, { type: 'stroke', x, z, dx: 0.4, dz: 0.13 }))
    advanceSteps(pool, 60)
    assert.ok(distance(shell, { x, z }) > 0.02)
    return [shell.x, shell.z, pool.fish]
  }
  assert.deepEqual(drift(5e-13), drift(-5e-13))
})

test('a crab pinned at the end of a sidestep rests even a fraction short of the stopping distance', () => {
  for (const gap of [0, 5e-13, 0.01]) {
    const pool = createPool(21)
    const c = pool.crabs[0],
      worn = byId(pool, c.shell)
    const obstacle = pool.shells[4]
    Object.assign(c, { x: 0, z: 0, yaw: 0, check: 1, state: 'walk', goal: { x: 0.03 + gap, z: 0 } })
    Object.assign(worn, { x: 0, z: -0.363 * worn.size })
    Object.assign(obstacle, { x: -0.35 * (worn.size + obstacle.size) - 0.003, z: worn.z })
    step(pool)
    assert.equal(c.yaw, 0)
    assert.equal(c.state, gap === 0.01 ? 'walk' : 'rest')
  }
})

test('after a close transfer a crab can step away from a ledge but not deeper into it', () => {
  for (const direction of [-1, 1]) {
    const p = createPool(338)
    const c = p.crabs[0],
      worn = byId(p, c.shell)
    const x = -1.763,
      z = 0.647
    const goal = { x: x + 0.5 * direction, z }
    Object.assign(c, { x, z, yaw: direction * Math.PI / 2, check: 2, state: 'walk', goal })
    Object.assign(worn, { x: x - direction * 0.363 * worn.size, z })
    assert.ok(clearOfRocks(x, z, 0.35 * c.size))
    assert.ok(!clearOfRocks(x, z, 0.55 * c.size))
    advanceSteps(p, 50)
    if (direction < 0) assert.equal(c.x, x)
    else assert.ok(c.x > x + 0.1 && clearOfRocks(c.x, c.z, 0.55 * c.size))
  }
})

test('a crab cannot push a loose shell through another one pinned against the east ledge', () => {
  const p = createPool(1009)
  const c = p.crabs[2],
    worn = byId(p, c.shell),
    front = p.shells[3],
    pinned = p.shells[4]
  const yaw = Math.PI / 4
  const along = (d) => ({ x: 3.586 - d * Math.sin(yaw), z: 2.152 - d * Math.cos(yaw) })
  Object.assign(pinned, along(0), { size: 0.828 })
  Object.assign(front, along(0.57), { size: 0.75 })
  for (const s of [front, pinned]) s.y = bed(s.x, s.z) + 0.32 * s.size
  Object.assign(c, along(1.18), { yaw, check: 5, state: 'walk', detour: true, goal: along(0.81) })
  Object.assign(worn, along(1.18 + 0.363 * worn.size))
  for (let i = 0; i < 150; i++) {
    step(p)
    assert.ok(distance(front, pinned) >= 0.3 * (front.size + pinned.size))
  }
  assert.ok(distance(c, along(1.18)) > 0.05)
  assert.ok(distance(pinned, along(0)) < 0.01)
})

test('a swept shell cannot pass through the old shell while its owner turns away', () => {
  const p = createPool(1298)
  const [, c, neighbour] = p.crabs
  const old = byId(p, c.shell), next = p.shells[3], loose = p.shells[4]
  p.phase = 0.43
  p.level = tideHeight(p.phase)
  Object.assign(c, {
    state: 'exchange', wait: 2.45, elapsed: 0.73, startX: -0.341, startZ: 1.942,
    startYaw: -0.605, arc: -0.265 * c.size, oldY: 0.72, nextY: 0.83, target: next.id,
  })
  Object.assign(old, { x: -0.181, z: 1.71, size: 0.777 })
  Object.assign(next, { x: -0.704, z: 2.467, size: 0.828, claimed: c.id })
  Object.assign(loose, { x: 0.329, z: 1.958, size: 0.798 })
  Object.assign(neighbour, { x: 0.869, z: 1.888, yaw: 0.828, wait: 5 })
  byId(p, neighbour.shell).size = 0.616
  for (const s of [loose, next, old]) s.y = bed(s.x, s.z) + 0.32 * s.size
  for (let i = 0; i < 65; i++) {
    if (i % 14 === 0) act(p, { type: 'stroke', x: loose.x + 0.09, z: loose.z + 0.06, dx: -0.39, dz: -0.17 })
    step(p)
    assert.ok(distance(loose, old) >= 0.35 * (loose.size + old.size))
  }
  assert.equal(c.state, 'exchange')
  assert.equal(old.x, -0.181)
  assert.equal(old.z, 1.71)
})

test('an incoming crest crosses the inlet before the beach, with no tide discontinuity', () => {
  const p = createPool()
  assert.ok(act(p, { type: 'wave' }))
  assert.equal(act(p, { type: 'wave' }), false)
  let first, second
  for (let i = 0; i < 480; i++) {
    step(p)
    if (currentAt(p, -1, -2).crest > 0.75) first ??= i
    if (currentAt(p, 0, 0.6).crest > 0.75) second ??= i
    assert.ok(Math.abs(p.surge) < 0.001)
  }
  assert.ok(first < second)
  assert.equal(p.breaker, null)
  assert.equal(p.inputs.length, 1)
})

test('the animation map matches local current, a dry stroke is ignored and wake history is bounded', () => {
  const p = createPool(),
    bytes = new Uint8Array(WIDTH * HEIGHT * 4)
  assert.equal(act(p, { type: 'stroke', x: 4, z: 3, dx: 0.4, dz: 0 }), false)
  for (let i = 0; i < 12; i++) act(p, { type: 'stroke', x: 0.1, z: 0.1, dx: -0.2, dz: 0.02 })
  assert.equal(p.strokes.length, 8)
  writeCurrent(p, bytes)
  const v = currentAt(p, 0.1, 0.1)
  const i = 4 * ((WIDTH * HEIGHT) / 2 + WIDTH / 2)
  assert.ok(v.x < -0.2)
  assert.ok(Math.abs((bytes[i] - 128) / 76 - v.x) < 0.01)
  assert.ok(Math.abs((bytes[i + 1] - 128) / 76 - v.z) < 0.01)
  advanceSteps(p, 120)
  assert.equal(p.strokes.length, 0)
})

test('a hand sweep cannot wedge a loose shell under the body when the crab withdraws', () => {
  const p = createPool(4562),
    c = p.crabs[0],
    worn = byId(p, c.shell),
    s = p.shells[4]
  s.x = c.x + 0.96
  s.z = c.z
  s.y = 0.32 * s.size + bed(s.x, s.z)
  for (let i = 0; i < 200; i++) {
    if (i % 15 === 0) act(p, { type: 'stroke', x: s.x, z: s.z, dx: -0.4, dz: 0 })
    if (i === 70) act(p, { type: 'splash', x: c.x, z: c.z })
    step(p)
    assert.ok(distance(c, s) > 0.34 * (s.size + c.size))
    assert.ok(distance(worn, s) > 0.3 * (s.size + worn.size))
  }
  assert.ok(distance(c, s) < 0.72)
})

test('sand is raised under water, advected, bounded and redeposited', () => {
  const p = createPool()
  for (let i = 0; i < 80; i++) act(p, { type: 'splash', x: -0.44, z: -0.54 })
  assert.equal(p.silt.length, MAX_PLUMES)
  const puff = p.silt[0],
    before = { ...puff }
  act(p, { type: 'stroke', x: puff.x, z: puff.z, dx: 0.29, dz: 0.05 })
  advanceSteps(p, 35)
  assert.ok(puff.x > before.x + 0.05)
  assert.ok(puff.y > bed(puff.x, puff.z))
  advanceSteps(p, 130)
  assert.ok(!p.silt.includes(puff))
  for (const s of p.silt) assert.ok(s.y <= p.level)
  assert.ok(p.tracks.some((t) => t.drag))
})

test('receding tide leaves isolated, slowly draining water that can still be disturbed', () => {
  const p = createPool()
  act(p, { type: 'tide', phase: 0 })
  while (p.change) step(p)
  for (const b of basins) {
    const { x, z, w, d } = b
    assert.equal(pocket(p, x, z), 1 + basins.indexOf(b))
    assert.ok(waterPath(p, b, { x: x + 0.08, z }))
    assert.ok(!waterPath(p, b, basins[(basins.indexOf(b) + 1) % basins.length]))
    const held = waterAt(p, x, z)
    assert.ok(held <= b.lip && held > bed(x, z) + 0.045)
    assert.ok(held > p.level)
    for (let a = 0; a < 6.29; a += 0.08) assert.ok(bed(x + w * Math.sin(a), z + d * Math.cos(a)) > held)
    assert.equal(waterAt(p, x + w * 1.01, z), p.level)
    assert.equal(currentAt(p, x, z).z, 0)
    assert.ok(act(p, { type: 'stroke', x, z, dx: 0.25, dz: 0 }))
    assert.ok(currentAt(p, x, z).x > 0.1)
    advanceSteps(p, 12)
    assert.ok(waterAt(p, x, z) < held)
    assert.ok(p.silt.some((s) => distance(s, b) < 0.2 && s.y <= held))
  }
  act(p, { type: 'tide', phase: 0.5 })
  while (p.change) step(p)
  for (const b of basins) {
    assert.equal(waterAt(p, b.x, b.z), p.level)
    assert.equal(pocket(p, b.x, b.z), 0)
  }
})

test('runoff beads detach from wet rock and strike open water once', () => {
  const p = createPool()
  act(p, { type: 'tide', phase: 0 })
  let hits = 0,
    falling = false
  for (let i = 0; i < 780; i++) {
    step(p)
    for (const d of p.drips) if (d.size > 0 && d.stretch > 1.6) falling = true
    for (const hit of p.ripples)
      if (hit.kind === 'drip' && hit.time === p.time) {
        assert.ok(surface(hit.x, hit.z) < p.level)
        hits++
      }
  }
  assert.ok(falling && hits >= 2 && hits < 18)
})

test('later floods roll new shells through the inlet, allowing refusal and a second choice', () => {
  const p = createPool(27)
  const original = p.shells.slice()
  const decisions = []
  const [large, small] = p.crabs
  let first, start, settled, declined, switched
  let secondSwell, eaten
  for (let i = 0; i < 34560; i++) {
    step(p)
    if (!secondSwell && p.breaker?.start === p.time && p.trend < 0) {
      assert.ok(p.level > 1.4 && p.arrivals > 0)
      secondSwell = p.time
      eaten = p.meals.anemone
    }
    if (!first && p.arrivals) {
      first = p.shells.at(-1)
      start = { ...first }
      assert.ok(p.breaker && first.rolling && first.z < -3.5)
      assert.ok(first.chipped)
      assert.ok(p.anemones.every((a) => distance(first, a) > a.r + first.size * 0.32))
    }
    if (first?.rolling) {
      assert.equal(first.claimed, null)
      assert.equal(first.owner, null)
      for (const fish of p.fish) {
        const clearance = Math.hypot(fish.y - first.y, distance(fish, first))
        assert.ok(clearance > 0.43 * first.size, 'fish inside the arriving lip at ' + p.tick)
      }
    } else if (first && !settled) {
      settled = true
      assert.ok(distance(first, start) > 1)
    }
    const event = p.events.at(-1)
    if (event?.tick !== p.tick) continue
    const candidate = byId(p, event.shell)
    if (candidate?.nicked && ['contact', 'decline', 'try', 'swap'].includes(event.type)) {
      decisions.push([event.type, event.crab, event.shell])
      if (event.type === 'decline') {
        assert.equal(large.reason, 'tight')
        assert.equal(candidate.claimed, null)
        assert.equal(candidate.owner, null)
      } else if (event.type === 'swap') {
        assert.equal(candidate.owner, small.id)
        assert.equal(byId(p, small.previousShell).owner, null)
      }
    }
    if (event.type === 'decline' && event.shell === first?.id) declined = true
    if (event.type === 'swap' && byId(p, event.shell).washedIn && byId(p, event.crab).swaps > 1) switched = true
  }
  assert.ok(settled && declined && switched)
  assert.ok(secondSwell && p.meals.anemone > eaten)
  assert.ok(first.rejected?.length)
  const second = p.shells[original.length + 1]
  assert.ok(large.size > small.size && second.nicked && !second.chipped)
  assert.deepEqual(decisions, [
    ['contact', large.id, second.id],
    ['decline', large.id, second.id],
    ['contact', small.id, second.id],
    ['try', small.id, second.id],
    ['swap', small.id, second.id],
  ])
  assert.equal(p.arrivals, 3)
  assert.equal(p.shells.length, original.length + 3)
  for (const s of original) assert.equal(byId(p, s.id), s)
  assert.equal(p.inputs.length, 0)
})

test('a fish blocked by the inlet rock escapes along its face before the shelf drains', () => {
  const p = createPool(1298)
  const f = p.fish[4]
  Object.assign(f, { x: 1.79, z: -1.55, y: 0.4, yaw: 3.55 })
  act(p, { type: 'tide', phase: 0 })
  for (let n = 0; n < 350; n++) {
    step(p)
    assert.ok(f.y + 0.06 * f.size < p.level)
    assert.ok(f.y > 0.04 * f.size + surface(f.x, f.z))
  }
  assert.ok(f.x < 0.9)
})

test('a strand line outlasts the ebb on dry sand, then erodes under the next flood', () => {
  const p = advanceSteps(createPool(), 6670)
  const stranded = p.castUp.slice()
  assert.ok(stranded.length > 0)
  assert.ok(stranded.some((f) => f.lift === 0))
  for (const f of stranded) {
    assert.ok(f.y >= surface(f.x, f.z))
    assert.ok(Math.abs(0.19 * f.lift - Math.max(0, waterAt(p, f.x, f.z) - f.y)) < 0.002)
  }
  const sand = p.beach.slice()
  assert.ok(sand.some((n) => n > 0))
  const bytes = new Uint8Array(WIDTH * HEIGHT * 4)
  writeCurrent(p, bytes)
  assert.deepEqual(bytes.filter((_, i) => i % 4 === 3), sand)
  advanceSteps(p, 4300)
  assert.ok(stranded.every((f) => !p.castUp.includes(f)))
  assert.ok(p.beach.reduce((a, b) => a + b) < sand.reduce((a, b) => a + b) / 3)
})

test('a hand sweep frees a buried aperture only where the moving water reaches it', () => {
  const p = advanceSteps(createPool(), 180)
  const s = byId(p, p.crabs[0].target)
  s.burial = 0.14
  s.y -= s.size * s.burial
  assert.ok(act(p, { type: 'stroke', x: s.x - 1.7, z: s.z, dx: -0.4, dz: 0.03 }))
  advanceSteps(p, 22)
  assert.ok(s.burial > 0.13)
  assert.ok(act(p, { type: 'stroke', x: s.x, z: s.z, dx: 0.47, dz: 0.03 }))
  advanceSteps(p, 38)
  assert.equal(s.burial, 0)
})

test('two rakes free the lip before inspection and a startled digger leaves its work unfinished', () => {
  for (const interrupt of [true, false]) {
    const p = advanceSteps(createPool(), 180)
    const c = p.crabs[0], s = byId(p, c.target)
    s.burial = 0.14
    s.y -= s.size * s.burial
    while (c.state === 'approach' && p.tick < 400) step(p)
    assert.equal(c.state, 'dig')
    assert.ok(s.burial > 0.13)
    advanceSteps(p, Math.round(c.wait * 30))
    assert.ok(s.burial > 0.06 && s.burial < 0.08)
    assert.ok(p.tracks.some((m) => m.sift && distance(m, s) < 0.63))
    if (interrupt) act(p, { type: 'splash', x: c.x, z: c.z })
    advanceSteps(p, 65)
    if (interrupt) {
      assert.equal(c.state, 'hide')
      assert.equal(s.claimed, null)
      assert.ok(s.burial > 0.04)
    } else {
      assert.equal(c.state, 'inspect')
      assert.equal(s.burial, 0)
      assert.equal(c.claw.weight, 0)
      assert.equal(s.claimed, c.id)
    }
  }
})

test('a real crest during the grip presses the crab down without releasing either lip', () => {
  const p = advanceSteps(createPool(), 365), c = p.crabs[0]
  const old = c.shell, looking = c.target
  act(p, { type: 'wave' })
  advanceSteps(p, 204)
  assert.equal(c.state, 'exchange')
  assert.ok(c.brace > 0.7 && c.tuck < 0.01)
  assert.equal(byId(p, looking).claimed, c.id)
  assert.equal(byId(p, old).owner, c.id)
  assert.ok(c.feet.filter((f) => !f.phase).length >= 2)
  advanceSteps(p, 145)
  assert.equal(c.swaps, 1)
  assert.equal(c.shell, looking)
})
