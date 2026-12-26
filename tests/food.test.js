import test from 'node:test'
import assert from 'node:assert/strict'
import { act, advanceSteps, createPool, STEP } from '../src/sim/pool.js'
import { bite, driftFood, MAX_FLAKES } from '../src/sim/food.js'
import { createFrame } from '../src/sim/frame.js'
import { surface } from '../src/sim/habitat.js'
import { exchanges } from '../src/sim/replay.js'

function balance(p) {
  const { supplied, lost, crab, fish, anemone } = p.meals
  assert.equal(supplied, lost + crab + fish + anemone + p.food.reduce((sum, f) => sum + f.bites, 0))
}

test('a wave delivers drifting kelp through the inlet, with bounded, balanced portions', () => {
  const p = createPool()
  act(p, { type: 'wave' })
  advanceSteps(p, 72)
  const f = p.food.find((item) => item.bites)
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
