import test from 'node:test'
import assert from 'node:assert/strict'
import { act, advanceSteps, byId, createPool, PERIOD, step, STEP } from '../src/sim/pool.js'
import { assess, weather } from '../src/sim/choice.js'
import { createFrame } from '../src/sim/frame.js'
import { bed } from '../src/sim/habitat.js'
import { exchanges } from '../src/sim/replay.js'
import { createShells } from '../src/scene/shells.js'

test('a crab turns clear of a vacancy wedged at the foot of the west ledge', () => {
  const p = createPool(4562)
  const c = p.crabs[0],
    s = p.shells[3]
  Object.assign(c, { x: -1.584134, z: 0.535598, yaw: -11.848, wait: 0, detour: true })
  Object.assign(p.shells[0], { size: 1.029, kind: 4 })
  Object.assign(s, { x: -1.65998, z: 1.25971, size: 1.029, washedIn: true, rejected: [c.id] })
  s.y = bed(s.x, s.z) + s.size * 0.32
  const start = { x: c.x, z: c.z }
  for (let i = 0; i < 600; i++) {
    step(p)
    assert.ok(Math.hypot(s.x - c.x, s.z - c.z) >= 0.727)
  }
  assert.ok(Math.hypot(start.x - c.x, start.z - c.z) > 0.8)
})

test('a crab wedged between two shells steps clear before pivoting', () => {
  // Seed 4562, fourth day under repeated changes of tide and shell offerings.
  const p = createPool(4562), c = p.crabs[1], worn = byId(p, c.shell)
  const [left, right] = p.shells.slice(3, 5)
  Object.assign(c, { x: -2.69157, z: -0.52785, yaw: 1.44151, detour: true, wait: 0 })
  Object.assign(worn, { x: -2.98977, z: -0.56662, yaw: c.yaw, size: 0.8284 })
  Object.assign(left, { x: -3.28492, z: -1.06889, size: 0.88 })
  Object.assign(right, { x: -3.0424, z: 0.08696, size: 1.06698 })
  for (const s of [left, right]) {
    s.rejected = [c.id]
    s.y = bed(s.x, s.z) + s.size * 0.32
  }
  const start = { x: c.x, z: c.z }
  for (let i = 0; i < 600; i++) {
    const x = c.x, z = c.z
    step(p)
    assert.ok(Math.hypot(x - c.x, z - c.z) < 0.005)
    for (const s of [left, right])
      assert.ok(Math.hypot(worn.x - s.x, worn.z - s.z) >= 0.34 * (worn.size + s.size))
  }
  assert.ok(Math.hypot(start.x - c.x, start.z - c.z) > 0.3)
})

test('the same crab weighs exposure, dry travel and wear without ignoring a broken lip', () => {
  const p = createPool()
  const c = p.crabs[0],
    ivory = p.shells[3]
  const thin = { ...ivory, size: c.size * 0.98, kind: 4 }
  const squat = { ...ivory, size: c.size * 1.045, kind: 2 }
  assert.equal(assess(c, ivory, thin), 'keep')
  assert.equal(assess(c, ivory, squat), 'keep')
  weather(c, ivory, 0.6, 1.2, 0, 0.5)
  assert.equal(assess(c, ivory, squat), 'keep')
  for (let i = 0; i < 120; i++) weather(c, ivory, 0.6, 1.2, 0, STEP)
  assert.equal(assess(c, ivory, squat), null)
  assert.equal(assess(c, ivory, thin), 'keep')
  weather(c, ivory, 0.6, 0, 0, 380)
  weather(c, ivory, -0.1, 0, 5, 28)
  assert.equal(assess(c, ivory, thin), null)
  weather(c, ivory, 0.6, 0, 0, 80)
  assert.equal(assess(c, ivory, thin), 'keep')
  weather(c, ivory, 0.6, 0, 171, 920)
  assert.equal(assess(c, ivory, thin), null)
  assert.equal(assess(c, ivory, { ...thin, chipped: true }), 'chip')
  assert.equal(thin.wear, 0)
})

test('ebb releases a real slot, live poses and old replays never adopt the next arrival', () => {
  const p = createPool(27)
  const rec = exchanges(p)
  const frame = createFrame(p)
  const shells = createShells({})
  const freed = new Set()
  let previous = p.shells.length
  let later = 0
  for (let i = 0; i < (10 * PERIOD) / STEP; i++) {
    if (i % 60 === 0) frame.capture()
    rec.advance()
    if (p.shells.length !== previous) {
      const view = frame.sample(0.5)
      assert.deepEqual(
        view.shells.map((s) => s.id),
        p.shells.map((s) => s.id),
      )
      shells.update(view)
      assert.equal(shells.models.size, p.shells.length)
      for (const id of freed) assert.ok(!byId(p, id) && !shells.models.has(id))
      previous = p.shells.length
    }
    for (let j = p.events.length - 1; j >= 0 && p.events[j].tick === p.tick; j--) {
      const e = p.events[j]
      if (e.type === 'depart') {
        assert.equal(byId(p, e.shell), undefined)
        freed.add(e.shell)
      }
      if (e.type === 'swap' && p.time > 6 * PERIOD) later++
    }
    assert.equal(p.shells.length, 6 + p.arrivals - p.departures)
    assert.ok(p.shells.length <= 9)
  }
  assert.ok(freed.size >= 2 && p.arrivals > 3)
  assert.ok(later > 0)
  const old = rec.open('crab-1', true)
  old.seek(Infinity)
  assert.equal(old.pool.crabs[0].shell, 'shell-4')
  assert.equal(old.pool.departures, 0)
  assert.equal(p.inputs.length, 0)
})

test('a reversed tide leaves the vacancy in place and a claimed shell cannot be swept out', () => {
  const p = createPool()
  p.phase = 0.58
  p.level = 1.56
  p.tick = (2 * PERIOD) / STEP
  p.nextEbb = p.time
  p.nextBreak = Infinity
  const claimed = p.shells[4]
  p.crabs[1].target = claimed.id
  claimed.claimed = p.crabs[1].id
  const free = p.shells[3]
  Object.assign(free, { x: 0.36, z: 0.02, y: bed(0.36, 0.02) + 0.32 * free.size })
  step(p)
  assert.ok(!claimed.rolling)
  assert.ok(free.outgoing)
  act(p, { type: 'tide', direction: 1 })
  advanceSteps(p, 40)
  assert.ok(!free.rolling && !free.outgoing)
  assert.equal(p.departures, 0)
})
