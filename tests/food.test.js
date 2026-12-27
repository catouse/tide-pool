import test from 'node:test'
import assert from 'node:assert/strict'
import { act, advanceSteps, byId, createPool, step, STEP } from '../src/sim/pool.js'
import { bite, driftFood, MAX_FLAKES, peck, washFood } from '../src/sim/food.js'
import { createFrame } from '../src/sim/frame.js'
import { surface } from '../src/sim/habitat.js'
import { exchanges } from '../src/sim/replay.js'

function balance(p) {
  const { supplied, lost, crab, fish, anemone, shrimp } = p.meals
  assert.equal(supplied, lost + crab + fish + anemone + shrimp + p.food.reduce((sum, f) => sum + f.bites, 0))
}

function serve(p, c) {
  return act(p, {
    type: 'feed',
    sunk: true,
    x: c.x + Math.sin(c.yaw) * 0.76 * c.size,
    z: c.z + Math.cos(c.yaw) * 0.76 * c.size,
  })
}

test('each crab can reach a grounded strip, pinch before lifting and eat it in three bites', () => {
  for (let i = 0; i < 3; i++) {
    const p = createPool(),
      c = p.crabs[i],
      f = serve(p, c)
    const states = new Set(),
      portions = new Set()
    for (let t = 0; t < 290; t++) {
      step(p)
      states.add(c.state)
      portions.add(f.bites)
      if (f.heldBy) {
        assert.equal(f.heldBy, c.id)
        assert.equal(c.claw.weight, 1)
        assert.equal(c.claw.open, 0)
        for (const k of ['x', 'y', 'z']) assert.equal(f[k], c.claw[k])
        if (c.elapsed < 1.7) assert.equal(f.bites, 3)
        else assert.ok(f.y > c.y + 0.13 * c.size)
      }
      balance(p)
    }
    assert.deepEqual([...states], ['rest', 'forage', 'feed'])
    assert.deepEqual([...portions], [3, 2, 1, 0])
    assert.equal(p.meals.crab, 3)
    assert.equal(c.meal, null)
    assert.equal(f.heldBy, null)
    assert.ok(c.fedUntil > p.time)
  }
})

test('a small crab does not keep reaching for an inaccessible strip above its stance on the slope', () => {
  const p = createPool(3123),
    c = p.crabs[2]
  Object.assign(c, { x: 1.253, z: -1.329, y: surface(1.253, -1.329), yaw: 0.69 })
  const f = act(p, { type: 'feed', x: 1.458, z: -1.083, sunk: true })
  assert.ok(f.y - c.y > 0.245 * c.size)
  for (let t = 0; t < 200; t++) {
    step(p)
    assert.notEqual(c.meal, f.id)
  }
})

test('only the downstream crab pursues a fresh strip before it sinks and waits for contact to eat', () => {
  for (const sign of [1, -1]) {
    const p = createPool(),
      c = p.crabs[0]
    const f = act(p, { type: 'feed', x: c.x - 1.28, z: c.z - 0.85 })
    const id = f.id
    act(p, { type: 'stroke', x: f.x, z: f.z, dx: 0.18 * sign, dz: 0.13 * sign })
    advanceSteps(p, 60)
    assert.equal(f.grounded, false)
    assert.equal(c.meal === id, sign > 0)
    if (sign < 0) continue
    assert.equal(c.state, 'forage')
    assert.ok(c.tracking)
    while (!f.grounded && p.tick < 325) {
      assert.ok(!f.heldBy && f.bites === 3)
      step(p)
    }
    assert.ok(f.grounded)
    advanceSteps(p, 220)
    assert.deepEqual(p.finished.find((m) => m.id === id), { id, eater: c.id })
    balance(p)
  }
})

test('a splash or an offered shell interrupts feeding without losing the unconsumed strip', () => {
  for (const type of ['splash', 'offer']) {
    const p = createPool(),
      c = p.crabs[0],
      f = serve(p, c)
    advanceSteps(p, 200)
    assert.equal(f.heldBy, c.id)
    assert.equal(f.bites, 2)
    assert.ok(act(p, { type, x: c.x, z: c.z, id: c.id }))
    assert.equal(c.meal, null)
    assert.equal(f.heldBy, null)
    advanceSteps(p, 41)
    assert.equal(f.bites, 2)
    balance(p)
  }
})

test('a drifting strip reaches open tentacles, folds into the mouth and is digested before reopening', () => {
  const p = createPool(27)
  let a
  while (!a && p.tick < 3600) {
    step(p)
    a = p.anemones.find((o) => o.meal)
  }
  assert.ok(a)
  const f = p.food.find((o) => o.id === a.meal)
  const gap = () => Math.hypot(f.x - a.x, f.y - a.y, f.z - a.z)
  const reach = gap(),
    portions = f.bites
  assert.ok(a.open > 0.64 && reach < 1.58 * a.r)
  advanceSteps(p, 68)
  assert.equal(f.heldBy, a.id)
  assert.ok(a.open < 0.5 && gap() < reach * 0.6)
  assert.equal(f.bites, portions)
  advanceSteps(p, 68)
  assert.equal(p.meals.anemone, portions)
  assert.ok(p.finished.some((m) => m.id === f.id && m.eater === a.id))
  assert.equal(f.bites, 0)
  assert.equal(a.meal, null)
  advanceSteps(p, 300)
  assert.ok(a.open > 0.97)
  balance(p)
})

test('a startled anemone drops its catch, and retracted tentacles cannot reach for it', () => {
  const p = createPool(),
    a = p.anemones[0]
  const f = act(p, { type: 'feed', x: a.x, z: a.z })
  f.y = a.y + a.r * 0.86
  f.buoyancy = 0
  step(p)
  assert.equal(f.heldBy, a.id)
  act(p, { type: 'splash', x: a.x, z: a.z })
  advanceSteps(p, 30)
  assert.equal(f.heldBy, null)
  assert.equal(a.meal, null)
  assert.ok(a.open < 0.05)
  assert.equal(p.meals.anemone, 0)
  balance(p)
})

test('a strong stroke across the held morsel frees only the remaining portions', () => {
  for (const animal of ['crab', 'anemone']) {
    const p = createPool()
    const o = animal === 'crab' ? p.crabs[0] : p.anemones[0]
    const f = o.shell ? serve(p, o) : act(p, { type: 'feed', x: o.x, z: o.z, y: o.y + o.r * 0.86 })
    advanceSteps(p, o.shell ? 200 : 87)
    assert.equal(f.heldBy, o.id)
    assert.equal(f.bites, 2)
    const stir = (dx) => act(p, { type: 'stroke', x: f.x, z: f.z, dx, dz: 0 })
    assert.ok(stir(0.1))
    step(p)
    assert.equal(f.heldBy, o.id)
    assert.ok(stir(0.45))
    step(p)
    assert.equal(f.heldBy, null)
    assert.equal(o.meal, null)
    assert.ok(o.shell ? o.state === 'hide' : o.retreat > 0)
    assert.equal(f.bites, 2)
    balance(p)
  }
})

test('a crowded peck with no free slot keeps both remaining portions on the same blade', () => {
  const p = createPool()
  for (let i = 0; i < MAX_FLAKES; i++) act(p, { type: 'feed', x: 0, z: -1.2 })
  const f = p.food[0]
  Object.assign(p.fish[1], { x: f.x, y: f.y, z: f.z, chasing: f.id })
  p.fish[0].yaw = f.yaw + Math.PI / 2
  peck(p, f, p.fish[0])
  assert.equal(f.bites, 2)
  assert.equal(f.fragment, null)
  balance(p)
})

test('the same torn tip shelters, strands and feeds a different crab after a wave or a stroke', () => {
  const p = advanceSteps(createPool(), 2950)
  const leaf = act(p, { type: 'feed', x: -0.6, z: -0.3 })
  const supplied = p.meals.supplied
  advanceSteps(p, 170)
  const tip = byId(p, leaf.fragment)
  assert.ok(tip.torn && tip.torn.from === leaf.id && tip.nick === leaf.nick && leaf.nick)
  assert.equal(tip.bites + leaf.bites, 2)
  assert.equal(p.meals.supplied, supplied)
  advanceSteps(p, 200)
  assert.equal(tip.torn.lee, 'shell-2')
  assert.equal(tip.grounded, true)
  advanceSteps(p, 6580 - p.tick)
  assert.ok(tip.torn.stranded && tip.torn.dry > 0)
  advanceSteps(p, 7130 - p.tick)
  const { random, ...state } = p
  const wave = { ...structuredClone(state), random: random.copy() }
  const other = byId(wave, tip.id)
  assert.ok(act(wave, { type: 'wave' }))
  advanceSteps(wave, 150)
  assert.ok(other.torn.afloat && !tip.torn.afloat)
  advanceSteps(p, 190)
  assert.ok(!tip.grounded && tip.torn.afloat > other.torn.afloat)
  assert.ok(act(p, { type: 'stroke', x: tip.x, z: tip.z, dx: 0.24, dz: -0.26 }))
  for (const [pool, f, eater] of [[p, tip, 'crab-1'], [wave, other, 'crab-3']]) {
    advanceSteps(pool, 7440 - pool.tick)
    assert.equal(byId(pool, f.id), f)
    assert.ok(pool.time - f.born > 74)
    let held = false
    while (pool.tick < 9100 && f.bites) {
      step(pool)
      held ||= f.heldBy === eater
    }
    assert.ok(held)
    assert.equal(pool.finished.find((m) => m.id === f.id)?.eater, eater)
    balance(pool)
  }
})

test('a dry, uneaten handout cannot redraw the food delivered by the next tide', () => {
  const natural = createPool(), branch = createPool()
  const hand = { type: 'feed', x: 4.2, z: 0.2 }
  const dropped = act(branch, hand)
  assert.ok(dropped.grounded)
  branch.time = natural.time = 75
  driftFood(branch, STEP)
  assert.equal(branch.meals.lost, 3)
  const arrivals = (p) => p.food.filter((f) => f.bites).map(({ id, ...rest }) => rest)
  for (const p of [natural, branch]) washFood(p)
  assert.ok(arrivals(natural).length)
  assert.deepEqual(arrivals(branch), arrivals(natural))
  const quiet = createPool()
  assert.equal(act(natural, hand).yaw, act(quiet, hand).yaw)
  for (const p of [natural, branch, quiet]) balance(p)
})

test('a wave delivers drifting kelp through the inlet, with bounded, balanced portions', () => {
  const p = createPool()
  act(p, { type: 'wave' })
  advanceSteps(p, 72)
  const f = p.food.find((item) => item.bites && item.z < -3)
  assert.ok(f && f.z < -2.5)
  const z = f.z
  advanceSteps(p, 30)
  assert.ok(f.z > z)
  balance(p)
  p.time += 75
  driftFood(p, STEP)
  assert.ok(p.meals.lost > 0)
  balance(p)
})

test('a tap places one flake at once, carried by the local current and settling onto the substrate', () => {
  const p = createPool()
  const frame = createFrame(p)
  frame.capture()
  const f = act(p, { type: 'feed', x: 0.6, z: -1.38 })
  assert.ok(f && !f.grounded)
  assert.equal(frame.sample(0).food[0].x, f.x)
  act(p, { type: 'stroke', x: f.x, z: f.z, dx: 0.46, dz: 0 })
  const x = f.x
  advanceSteps(p, 18)
  assert.ok(f.x > x + 0.18)
  advanceSteps(p, 420)
  assert.ok(f.grounded)
  assert.ok(f.y >= surface(f.x, f.z))
  balance(p)
})

test('feeding in macro mode places a strip directly on the chosen patch of sand', () => {
  const p = createPool()
  const f = act(p, { type: 'feed', x: -2.07, z: -1.31, sunk: true })
  advanceSteps(p, 6)
  assert.ok(f.grounded)
  assert.equal(f.y, surface(f.x, f.z) + 0.013)
})

test('only accepted placements are logged, and reusing a slot changes its identity', () => {
  const p = createPool()
  const input = { type: 'feed', x: 0.8, z: 1.42 }
  assert.equal(act(p, { ...input, x: Infinity }), false)
  assert.equal(act(p, { ...input, z: -8 }), false)
  for (let i = 0; i < MAX_FLAKES; i++) assert.ok(act(p, input))
  assert.equal(act(p, input), false)
  assert.equal(p.inputs.length, MAX_FLAKES)
  const f = p.food[0],
    id = f.id
  while (f.bites) bite(p, f, 'crab')
  bite(p, f, 'fish')
  assert.equal(p.meals.fish, 0)
  assert.notEqual(act(p, input).id, id)
  balance(p)
})

test('food added while inspecting a shell rewinds and replays with the tide', () => {
  const p = createPool()
  const history = exchanges(p)
  while (p.tick < 400) history.advance()
  act(p, { type: 'feed', x: -0.7, z: -1.21 })
  while (p.tick < 689) history.advance()
  const replay = history.open('crab-1')
  replay.seek(replay.end)
  assert.deepEqual(replay.pool.food, p.food)
  replay.seek(0)
  assert.equal(replay.pool.meals.supplied, 0)
  replay.seek(replay.end)
  assert.deepEqual(replay.pool.food, p.food)
  balance(replay.pool)
})
