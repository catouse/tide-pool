import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { act, createPool, advanceSteps, STEP } from '../src/sim/pool.js'
import { Lens } from '../src/scene/lens.js'
import { Observer } from '../src/scene/observer.js'
import { surface } from '../src/sim/habitat.js'
import { delta } from '../src/sim/math.js'
import { ledges } from '../src/sim/runoff.js'
import { createReef } from '../src/scene/reef.js'

function setup(reduced = false, width = 1280, height = 720) {
  const p = createPool()
  const lens = new Lens(p, { getBoundingClientRect: () => ({ width, height, left: 0, top: 0 }) })
  const watch = new Observer(lens, reduced)
  function frame(rate = 1) {
    advanceSteps(p, rate)
    watch.update(STEP, rate)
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

test('a passing crab is in frame before it tries the shell a larger crab turned down', () => {
  const { p, frame, lens } = setup(false, 390, 844)
  advanceSteps(p, 20000)
  const c = p.crabs[1]
  let sawInspection = false
  while (p.tick < 24000) {
    frame()
    if (c.state === 'inspect') {
      assert.ok(p.shells.find((s) => s.id === c.target).rejected.includes(p.crabs[0].id))
      sawInspection = true
    }
    if (!sawInspection) continue
    assert.equal(lens.follow, c.id)
    assert.ok(!lens.flight)
    if (c.state === 'settle' && c.elapsed > 1) break
  }
  assert.ok(sawInspection)
  assert.equal(c.state, 'settle')
  assert.ok(c.elapsed > 1)
})

test('a camera never chases a last bite that will be gone before arrival', () => {
  for (const [rate, bites, expected] of [
    [1, 1, null],
    [1, 3, 'crab-1'],
    [5, 3, null],
  ]) {
    const { p, lens, watch } = setup()
    const c = p.crabs[0]
    Object.assign(c, { state: 'feed', elapsed: 0.05, meal: 'kelp-3' })
    Object.assign(p.food[0], { id: c.meal, bites, grounded: true })
    watch.update(STEP, rate)
    assert.equal(lens.follow, expected)
  }
})

test('a watcher enters the background, the camera anticipates a catch and lingers for runoff', () => {
  const { p, frame, lens } = setup()
  lens.cover = createReef({}).cover
  const point = new Vector3()
  const framed = (o) => {
    point.copy(o).project(lens.camera)
    return Math.abs(point.x) < 0.81 && Math.abs(point.y) < 0.76 && Math.abs(point.z) < 1
  }
  let together = 0,
    steady = 0,
    caught = false,
    grazing = 0,
    drip = false
  while (p.tick < 6100) {
    frame()
    const [first, next] = p.crabs
    if (first.state === 'inspect' && next.state === 'walk' && framed(next)) {
      assert.ok(framed(first) && framed(p.shells[3]))
      together++
    }
    const a = p.anemones[0]
    if (a.meal && !caught) {
      assert.ok(steady > 30, 'the shot settles before the tentacles close')
      caught = true
    }
    if (a.meal) assert.equal(lens.follow, a.id)
    if (lens.follow === a.id && !lens.flight) steady++
    else steady = 0
    if (lens.follow !== 'snail-1' || lens.flight) continue
    grazing++
    if (p.drips[0].size && p.level < ledges[0].y && framed(p.drips[0]) && framed(p.snails[0])) drip = true
  }
  assert.ok(together > 35 && caught)
  assert.ok(drip && grazing > 12 / STEP)
})

test('early sun crosses the wide shot before the camera settles on a grooming crab', () => {
  const { p, frame, lens } = setup()
  advanceSteps(p, 15192)
  const c = p.crabs[1]
  let seen = 0
  while (p.tick < 15960) {
    frame()
    if (p.hour < 7.15) assert.equal(lens.follow, null)
    if (!c.groom) continue
    assert.equal(c.groom.part, 'antenna')
    assert.equal(lens.follow, c.id)
    assert.equal(lens.flight, null)
    seen++
  }
  assert.ok(seen > 110)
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

test('fast observation slows before contact and holds the same shot through competing inspections', () => {
  for (const [seed, width, height, hz] of [[27, 1280, 720, 60], [3, 390, 844, 120]]) {
    const p = createPool(seed)
    const lens = new Lens(p, { getBoundingClientRect: () => ({ width, height }) })
    const watch = new Observer(lens)
    assert.equal(watch.pace(10), 10)
    watch.start()
    const seen = new Set()
    let debt = 0, fast = false, approaching = false
    while (p.tick < 10500) {
      const rate = watch.pace(10)
      if (rate === 10 && seen.size) fast = true
      if (rate === 1 && !seen.size && p.crabs[0].state === 'approach') approaching = true
      debt += 60 * rate / hz
      advanceSteps(p, Math.floor(debt))
      debt %= 1
      watch.update(1 / hz, rate)
      lens.update(1 / hz)
      for (const c of p.crabs) {
        if (c.state !== 'exchange') continue
        assert.equal(rate, 1)
        assert.equal(lens.follow, c.id)
        assert.equal(lens.flight, null)
        seen.add(c.id)
      }
    }
    assert.ok(approaching && fast)
    assert.equal(seen.size, 3)
    p.crabs[0].state = 'inspect'
    assert.equal(watch.pace(5), 1)
    lens.orbit(0.1, 0)
    assert.equal(watch.pace(5), 5)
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

test('a first school gets one close look, then the same fish cannot keep slowing down the tide', () => {
  const { p, watch, lens } = setup()
  const leaf = act(p, { type: 'feed', x: -1.42, z: -2.47 })
  p.fish[0].chasing = leaf.id
  watch.update(0.15, 10)
  assert.equal(watch.pace(10), 10)
  p.fish[1].chasing = leaf.id
  leaf.bites = 1
  watch.update(0.15, 10)
  assert.equal(watch.pace(10), 10)
  leaf.bites = 2
  watch.update(0.15, 10)
  assert.ok(lens.follow.startsWith('fish-'))
  assert.equal(watch.pace(10), 1)
  assert.equal(watch.pace(0.5), 0.5)
  for (let i = 0; i < 270; i++) {
    p.time += STEP
    p.tick++
    watch.update(STEP, watch.pace(10))
    lens.update(STEP)
  }
  assert.equal(watch.pace(10), 10)
})

test('at tenfold speed the feeding fish and their food stay in shot before the crown closes', () => {
  const { p, watch, lens, frame } = setup()
  lens.cover = createReef({}).cover
  const visible = (o) => {
    const v = new Vector3().copy(o).project(lens.camera)
    return Math.abs(v.x) < 0.86 && v.y < 0.75 && v.y > -0.56 && Math.abs(v.z) < 1
  }
  let pecks = 0, steady = 0, feeding = 0
  while (p.tick < 3100) {
    const speed = watch.pace(10)
    const bites = p.food.map((f) => f.bites)
    frame(speed)
    if (lens.follow?.startsWith('fish-') && !lens.flight) {
      for (const [i, strip] of p.food.entries()) {
        if (strip.bites >= bites[i] || !strip.nibbledBy?.startsWith('fish-')) continue
        if (visible(strip) && visible(p.fish.find((f) => f.id === strip.nibbledBy))) pecks++
      }
    }
    if (pecks && !feeding) assert.equal(speed, 1, 'no burst of fast time between shots')
    const crown = p.anemones[0]
    if (crown.meal) {
      if (!feeding) assert.ok(steady > 0)
      assert.equal(speed, 1)
      assert.equal(lens.follow, crown.id)
      assert.equal(lens.flight, null)
      feeding++
    } else steady = lens.follow === crown.id && !lens.flight ? steady + 1 : 0
  }
  assert.ok(pecks >= 2, 'at least two pecks visible, got ' + pecks)
  assert.ok(feeding > 100)
  assert.equal(watch.pace(10), 10)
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
