import test from 'node:test'
import assert from 'node:assert/strict'
import { act, createPool, step, advanceSteps, STEP } from '../src/sim/pool.js'
import { swim } from '../src/sim/shoal.js'
import { surface } from '../src/sim/habitat.js'
import { distance } from '../src/sim/math.js'

function centre(p) {
  return {
    x: p.fish.reduce((sum, f) => sum + f.x, 0) / p.fish.length,
    z: p.fish.reduce((sum, f) => sum + f.z, 0) / p.fish.length,
  }
}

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
