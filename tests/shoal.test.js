import test from 'node:test'
import assert from 'node:assert/strict'
import { act, createPool, step, advanceSteps, PERIOD, STEP, tideHeight } from '../src/sim/pool.js'
import { swim } from '../src/sim/shoal.js'
import { bed, surface, waterAt } from '../src/sim/habitat.js'
import { delta, distance, smooth } from '../src/sim/math.js'

function centre(p) {
  return {
    x: p.fish.reduce((sum, f) => sum + f.x, 0) / p.fish.length,
    z: p.fish.reduce((sum, f) => sum + f.z, 0) / p.fish.length,
  }
}

test('sub-pixel steering noise cannot change who eats the incoming kelp', () => {
  const a = createPool(27),
    b = createPool(27)
  b.fish[3].yaw += 1e-14
  for (const p of [a, b]) advanceSteps(p, 3100)
  assert.ok(a.meals.fish && a.meals.crab && a.meals.anemone)
  assert.deepEqual(b.fish, a.fish)
  assert.deepEqual(b.meals, a.meals)
  assert.deepEqual(b.crabs, a.crabs)
})

test('tapping exposed rock above the low-water channel leaves the school undisturbed', () => {
  const p = advanceSteps(createPool(), 6670)
  const dry = { x: -3.7656, z: -1.6227 }
  assert.ok(surface(dry.x, dry.z) > waterAt(p, dry.x, dry.z) + 0.45)
  const before = structuredClone(p.fish)
  act(p, { type: 'splash', ...dry })
  assert.deepEqual(p.fish, before)
  advanceSteps(p, 110)
  assert.ok(p.fish.every((f) => !f.fear))
  const snail = p.snails[0]
  act(p, { type: 'splash', x: snail.x, z: snail.z })
  assert.ok(snail.retreat > 0)
})

test('a tap travels to the school, the closest fish banks before accelerating and its neighbours follow', () => {
  const p = createPool()
  const at = { x: -1.78, z: -2.26 }
  const yaw = p.fish.map((f) => f.yaw)
  act(p, { type: 'splash', ...at })
  assert.deepEqual(p.fish.map((f) => f.yaw), yaw)
  const first = new Map()
  let relay = false
  for (let i = 0; i < 95; i++) {
    step(p)
    for (const [j, f] of p.fish.entries()) {
      if (f.fear && !first.has(f.id)) first.set(f.id, i)
      if (f.flight?.relay) relay = true
      if (i < 12) assert.ok(Math.abs(delta(yaw[j], f.yaw)) < 0.32)
      yaw[j] = f.yaw
    }
  }
  assert.ok(first.size >= 5)
  assert.ok(relay)
  assert.ok(new Set(first.values()).size >= 4)
  assert.ok(first.get('fish-0') < first.get('fish-3'))
})

test('a strong stroke splits nearby swimmers to opposite sides of the finger', () => {
  const p = createPool()
  p.fish.length = 2
  const [left, right] = p.fish
  const stroke = { type: 'stroke', x: -1.4, z: -2.5, dx: 0, dz: 0.4 }
  for (const f of p.fish) Object.assign(f, { x: stroke.x + (f === left ? -0.16 : 0.16), z: stroke.z, yaw: 0 })
  act(p, stroke)
  advanceSteps(p, 12)
  assert.ok(left.yaw < -0.8 && right.yaw > 0.8)
  assert.ok(right.x - left.x > 0.54)
})

test('the shoal scatters from a splash and reforms over several seconds', () => {
  for (const seed of [27, 21, 55, 421, 3123]) {
    const p = advanceSteps(createPool(seed), 700)
    const spread = () => {
      const at = centre(p)
      return p.fish.reduce((sum, f) => sum + distance(f, at), 0) / p.fish.length
    }
    const before = spread()
    act(p, { type: 'splash', ...centre(p) })
    advanceSteps(p, 60)
    const alarm = spread()
    assert.ok(alarm > 2 * before)
    advanceSteps(p, 360)
    assert.ok(spread() < 0.55 * alarm)
    assert.ok(p.fish.every((f) => !f.fear))
  }
})

test('three fish take turns at the same flake and must touch it with their snouts', () => {
  const p = advanceSteps(createPool(27), 690)
  const food = act(p, { type: 'feed', ...centre(p) })
  let chasers = 0
  const fed = new Set()
  for (let i = 0; i < 185; i++) {
    const before = food.bites
    step(p)
    chasers = Math.max(chasers, p.fish.filter((f) => f.chasing === food.id).length)
    const eating = p.fish.filter((f) => f.fedUntil === p.time + 6.4 * f.size)
    assert.equal(eating.length, before - food.bites)
    for (const f of eating) {
      const gap = Math.hypot(
        f.x + Math.sin(f.yaw) * 0.17 * f.size - food.x,
        f.z + Math.cos(f.yaw) * 0.17 * f.size - food.z,
        f.y - food.y,
      )
      assert.ok(gap < 0.116)
      fed.add(f.id)
    }
  }
  assert.ok(chasers >= 2)
  assert.equal(fed.size, 3)
  assert.equal(p.meals.fish, 3)
  assert.equal(food.bites, 0)
})

test('a minnow can swim round an advancing occupied shell during a slow ebb', () => {
  const p = createPool(55)
  const f = p.fish[0],
    s = p.shells[3]
  Object.assign(f, { x: 0.36, z: 0.69, y: 0.61, yaw: 3.01, beat: 3750 })
  p.fish = [f]
  p.shells = [s]

  for (let i = 0; i < 380; i++) {
    p.time = (30390 + i) * STEP
    p.level = 0.84 - 0.00055 * i
    p.day = 0
    s.x = 0.02 + Math.min(1, i / 108) * 0.072
    s.z = 0.08 + Math.min(1, i / 108) * 0.299
    s.y = surface(s.x, s.z) + 0.32 * s.size
    swim(p, f, 0, p.level, STEP)
    assert.ok(distance(f, s) > 0.52)
    assert.ok(f.y + 0.06 * f.size <= p.level)
  }
  assert.ok(f.z < 0)
})

test('a minnow skirts a shell on the lip of the east pool before the water cuts it off', () => {
  const p = createPool(55)
  const f = p.fish[3]
  Object.assign(f, { x: 2.0555, z: 0.1429, y: 0.71, yaw: 86.012, beat: 9033.39 })
  p.fish = [f]
  p.shells = [
    { x: 2.247, y: 0.784, z: -0.448, size: 1.089 },
    { x: 1.064, y: 0.731, z: -0.772, size: 1.077 },
  ]
  for (let i = 0; i < 800; i++) {
    p.day = 1
    p.time = (73680 + i) * STEP
    p.level = 0.7895 - 0.000555 * i
    swim(p, f, 3, p.level, STEP)
    assert.ok(f.y + 0.06 * f.size < p.level)
    assert.ok(p.shells.every((s) => distance(s, f) > 0.5 * s.size))
  }
  assert.ok(f.x < 0 && f.z < -1)
})

test('during a rapid ebb the shoal avoids a pocket about to be cut off between two shells', () => {
  const p = createPool(4)
  const f = p.fish[7]
  Object.assign(f, { x: 2.017, z: 0.51, y: 0.751, yaw: 8.774, beat: 4368.86 })
  p.fish = [f]
  p.day = 0
  p.shells = [
    { x: 2.63, z: -0.145, y: 0.586, size: 0.745 },
    { x: 1.629, z: -0.327, y: 0.769, size: 0.797 },
  ]
  const water = (t) => tideHeight(0.6651 + 0.29 * smooth(0, 3.77, t))
  for (let i = 1; i <= 240; i++) {
    const t = (i + 2) * STEP
    p.time = (24728 + i) * STEP
    p.level = water(t)
    const previous = { x: f.x, z: f.z }
    swim(p, f, 7, water(t + 2.3), STEP)
    assert.ok(f.y + 0.06 * f.size < p.level)
    assert.ok(f.y - 0.04 * f.size > surface(f.x, f.z))
    assert.ok(distance(previous, f) < 0.05)
    assert.ok(p.shells.every((s) => distance(f, s) > 0.44 * s.size + 0.14 * f.size))
  }
  assert.ok(f.x < 0 && f.z < -1)
})

test('a fish can clear the southern lip before a fast ebb leaves too little depth above it', () => {
  // Seed 4, mixed actions near step 69740. Even stationary shells can
  // pin the fish if it seeks the future low point while there is still
  // enough water to cross the bank.
  const p = createPool(4), f = p.fish[4]
  Object.assign(f, { x: -1.1855, z: 2.1095, y: 0.7363, yaw: -19.8522, beat: 11078.67 })
  p.fish = [f]
  p.day = 1
  p.shells = [
    { x: -1.369, z: 1.214, size: 1.218 },
    { x: -0.746, z: 2.7026, size: 0.8284 },
  ]
  for (const s of p.shells) s.y = bed(s.x, s.z) + 0.32 * s.size
  const water = (t) => tideHeight(0.62849 + 0.21424 * smooth(0, 2.785, t) + Math.max(0, t - 2.785) / PERIOD)
  for (let i = 1; i <= 300; i++) {
    const previous = { x: f.x, z: f.z }
    p.time = (69740 + i) * STEP
    p.level = water(i * STEP)
    swim(p, f, 4, water(i * STEP + 2.3), STEP)
    assert.ok(f.y + 0.06 * f.size < p.level)
    assert.ok(f.y - 0.04 * f.size > surface(f.x, f.z))
    assert.ok(distance(previous, f) < 0.05)
    assert.ok(p.shells.every((s) => distance(f, s) > 0.44 * s.size + 0.14 * f.size))
  }
  assert.ok(f.z < -1.5)
})

test('squeezing out of a shell pile leaves room under water for the beating tail', () => {
  // A splash and a receding wave push this fish between two vacant shells
  // on the edge of the sand ridge. Its centre stays in deeper water.
  const p = createPool(7732)
  const f = p.fish[4]
  Object.assign(f, { x: 0.176, y: 0.397, z: -0.321, yaw: -2.521, beat: 3863.5, fear: 0.292 })
  p.fish = [f]
  p.shells = [
    { x: 0.162, z: -0.807, size: 0.798 },
    { x: -0.359, z: -0.501, size: 0.8816 },
    { x: 0.408, z: -1.254, size: 0.619 },
  ]
  for (const s of p.shells) s.y = bed(s.x, s.z) + 0.32 * s.size
  for (let i = 0; i < 240; i++) {
    p.day = 0.53 - i * 0.0007
    p.level = 0.48 - 0.000502 * i
    p.time = (23570 + i) * STEP
    swim(p, f, 4, p.level, STEP)
    const across = 0.064 * Math.sin(f.beat - 0.22 * 11.8)
    const x = f.x + f.size * (-0.22 * Math.sin(f.yaw) + across * Math.cos(f.yaw))
    const z = f.z + f.size * (-0.22 * Math.cos(f.yaw) - across * Math.sin(f.yaw))
    assert.ok(f.y + 0.06 * f.size < p.level)
    assert.ok(f.y - 0.04 * f.size > surface(x, z))
    assert.ok(p.shells.every((s) => distance(s, f) > 0.42 * s.size))
  }
  assert.ok(f.z < -1.6)
})
