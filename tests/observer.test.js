import test from 'node:test'
import assert from 'node:assert/strict'
import { createPool, advanceSteps, STEP } from '../src/sim/pool.js'
import { Lens } from '../src/scene/lens.js'
import { Observer } from '../src/scene/observer.js'
import { surface } from '../src/sim/habitat.js'
import { delta } from '../src/sim/math.js'

function setup(reduced = false, width = 1280, height = 720) {
  const p = createPool()
  const lens = new Lens(p, { getBoundingClientRect: () => ({ width, height, left: 0, top: 0 }) })
  const watch = new Observer(lens, reduced)
  function frame(rate = 1) {
    advanceSteps(p, rate)
    watch.update(STEP)
    lens.update(STEP)
  }
  watch.start()
  return { watch, p, lens, frame }
}

test('the camera shows the handoff and stays through all three natural exchanges', () => {
  const { p, frame, lens } = setup()
  const shots = []
  let subject = null,
    at = 0
  const position = lens.camera.position.clone()
  while (p.tick < 10000) {
    frame()
    const turning = p.crabs.find((c) => c.state === 'exchange')
    if (turning) assert.equal(lens.follow, turning.id)
    if (subject !== lens.follow) {
      if (at) assert.ok(p.tick - at > 200)
      at = p.tick
      subject = lens.follow
      shots.push(subject)
    }
    assert.ok(position.distanceTo(lens.camera.position) < 0.22)
    position.copy(lens.camera.position)
    assert.ok(position.y > surface(position.x, position.z))
  }
  assert.deepEqual(shots.slice(0, 4), ['crab-1', 'shell-1', 'crab-2', 'shell-2'])
  assert.ok(shots.includes('crab-3'))
  assert.ok(shots.some((s) => s?.startsWith('fish-')))
  assert.ok(shots.some((s) => s?.startsWith('snail-')))
  assert.ok(shots.some((s) => s?.startsWith('anemone-')))
})

test('tenfold time does not accelerate camera travel or carry it underground', () => {
  const { frame, lens } = setup(false, 390, 844)
  const position = lens.camera.position.clone()
  for (let i = 0; i < 1200; i++) {
    const yaw = lens.yaw
    frame(10)
    assert.ok(position.distanceTo(lens.camera.position) < 0.4)
    assert.ok(Math.abs(delta(yaw, lens.yaw)) < 0.043)
    position.copy(lens.camera.position)
    assert.ok(position.y > surface(position.x, position.z))
  }
})

test('stopping during a glide hands off the exact view and cannot steal it back', () => {
  const { frame, lens, watch } = setup()
  for (let i = 0; i < 138; i++) frame()
  assert.ok(lens.flight)
  const before = lens.camera.position.clone()
  watch.stop()
  assert.equal(lens.flight, null)
  assert.equal(lens.follow, null)
  lens.update(0)
  assert.ok(lens.camera.position.distanceTo(before) < 1e-8)
  lens.pan(0.03, 0.01)
  for (let i = 0; i < 750; i++) frame()
  assert.equal(lens.follow, null)
  assert.ok(lens.manual)
  assert.equal(watch.enabled, false)
})

test('reduced motion selects a steady shot with no sweeping transition', () => {
  const { p, frame, lens, watch } = setup(true)
  advanceSteps(p, 406)
  frame()
  assert.equal(lens.follow, 'crab-1')
  assert.equal(lens.flight, null)
  lens.orbit(0.06, 0)
  frame()
  assert.equal(watch.enabled, false)
})
