import test from 'node:test'
import assert from 'node:assert/strict'
import { createPool, act, advanceSteps, byId, step } from '../src/sim/pool.js'
import { currentAt, writeCurrent, WIDTH, HEIGHT } from '../src/sim/current.js'
import { distance } from '../src/sim/math.js'
import { bed } from '../src/sim/habitat.js'
import { MAX_PLUMES } from '../src/sim/silt.js'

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
  assert.ok(p.tracks.some(t => t.drag))
})
