import test from 'node:test'
import assert from 'node:assert/strict'
import {
  act,
  advanceSteps,
  byId,
  createPool,
  dropSize,
  HIGH,
  LOW,
  MAX_TRACKS,
  PERIOD,
  step,
  STEP,
  tideHeight,
  tideLabel,
} from '../src/sim/pool.js'
import { createFrame } from '../src/sim/frame.js'
import { bed, surface } from '../src/sim/habitat.js'
import { distance } from '../src/sim/math.js'

function near(a, b, epsilon = 1e-8) {
  assert.ok(Math.abs(a - b) < epsilon, a + ' should be close to ' + b)
}

test('a crab must reach and inspect a shell before exchanging it, leaving the original for another crab', () => {
  const p = createPool(27)
  const [c, second] = p.crabs
  const old = byId(p, c.shell),
    next = byId(p, 'shell-4')
  assert.equal(p.shells.length, 6)
  advanceSteps(p, 100)
  assert.equal(c.state, 'approach')
  assert.equal(next.claimed, c.id)
  const initial = distance(c, next),
    originalYaw = next.yaw
  advanceSteps(p, 300)
  assert.equal(c.state, 'inspect')
  assert.ok(distance(c, next) < initial)
  // Measure to the protruding lip, not the shell's centre.
  assert.ok(distance(c, next) - 0.27 * next.size < 0.57 * c.size)
  assert.notEqual(next.yaw, originalYaw)
  assert.equal(old.owner, c.id)
  assert.equal(next.owner, null)
  advanceSteps(p, 218)
  assert.equal(c.state, 'exchange')
  assert.equal(c.shell, old.id)
  assert.equal(next.claimed, c.id)
  advanceSteps(p, 71)
  assert.equal(c.state, 'settle')
  assert.equal(c.shell, next.id)
  assert.equal(next.owner, c.id)
  assert.equal(next.claimed, null)
  assert.equal(old.owner, null)
  assert.equal(byId(p, old.id), old)
  assert.deepEqual(
    p.events.map((e) => e.type),
    ['approach', 'contact', 'turn', 'swap'],
  )
  advanceSteps(p, 1450)
  assert.equal(second.shell, old.id)
  assert.equal(old.owner, second.id)
  assert.equal(p.shells.length, 6)
})

test('a splash during inspection releases the claim, tucks the crab in, then permits a fresh attempt', () => {
  const p = advanceSteps(createPool(27), 400)
  const [c] = p.crabs
  const old = byId(p, c.shell),
    next = byId(p, c.target)
  const input = { type: 'splash', x: c.x + 0.57, z: c.z }
  act(p, input)
  assert.equal(c.state, 'inspect')
  advanceSteps(p, 10)
  assert.equal(c.state, 'hide')
  assert.equal(c.target, null)
  assert.equal(next.claimed, null)
  assert.equal(act(p, { type: 'offer', id: c.id }), false)
  assert.deepEqual(p.inputs, [{ ...input, tick: 400 }])
  advanceSteps(p, 30)
  assert.ok(c.tuck > 0.99)
  assert.equal(p.ripples.length, 1)
  advanceSteps(p, 240)
  assert.equal(p.ripples.length, 0)
  assert.equal(c.swaps, 0)
  assert.equal(old.owner, c.id)
  assert.equal(next.owner, null)
  assert.equal(c.tuck, 0)
  advanceSteps(p, 420)
  assert.equal(c.shell, next.id)
  assert.equal(old.owner, null)
  assert.deepEqual(
    p.events.map((e) => e.type),
    ['approach', 'contact', 'startle', 'approach', 'contact', 'turn', 'swap'],
  )
})

test('a committed turn finishes exactly once, even when disturbed', () => {
  const p = advanceSteps(createPool(), 602)
  const c = p.crabs[0]
  assert.equal(c.state, 'exchange')
  for (let i = 0; i < 9; i++) act(p, { type: 'splash', x: c.x + 0.25, z: c.z })
  assert.equal(p.ripples.length, 6)
  assert.equal(c.state, 'exchange')
  assert.equal(act(p, { type: 'offer', id: c.id }), false)
  advanceSteps(p, 99)
  assert.equal(c.swaps, 1)
  assert.equal(p.shells.filter((s) => s.owner === c.id).length, 1)
  assert.equal(c.shell, 'shell-4')
})

test('an offered shell crosses the surface once, lands, and is only then available', () => {
  const p = createPool()
  const c = p.crabs[1]
  const s = act(p, { type: 'offer', id: c.id })
  assert.equal(s.id, 'shell-7')
  assert.equal(act(p, { type: 'offer', id: c.id }), false)
  assert.equal(s.falling, true)
  assert.ok(s.y > p.level)
  for (let i = 0; i < 120 && s.falling; i++) {
    assert.equal(s.claimed, null)
    assert.equal(s.owner, null)
    const prev = s.y
    step(p)
    assert.ok(s.y <= prev)
  }
  assert.equal(s.falling, false)
  near(s.y, bed(s.x, s.z) + 0.32 * s.size)
  assert.equal(p.ripples.length, 1)
  const [ripple] = p.ripples
  near(distance(ripple, s), 0)
  assert.ok(ripple.time > 0 && ripple.time < p.time)
  assert.equal(c.target, s.id)
  advanceSteps(p, 540)
  assert.equal(s.owner, c.id)
  assert.equal(c.swaps, 1)
  assert.equal(p.shells.length, 7)
})

test('the tide is periodic, an ebb leaves wet sand and one day contains two cycles', () => {
  const p = createPool(27)
  const first = p.level
  const period = Math.round(PERIOD / STEP)
  const highStep = Math.round((0.5 - p.phase) * period)
  advanceSteps(p, highStep)
  near(p.level, HIGH, 1e-6)
  assert.equal(tideLabel(p), '高潮')
  advanceSteps(p, period / 4)
  assert.equal(tideLabel(p), '退潮')
  assert.ok(p.wet > p.level + 0.1)
  advanceSteps(p, period / 4)
  near(p.level, LOW, 1e-6)
  assert.equal(tideLabel(p), '低潮')
  assert.ok(p.anemones.some((a) => a.open < 0.01))
  assert.ok(p.anemones.some((a) => a.open > 0.99))
  advanceSteps(p, period - p.tick)
  near(p.level, first)
  near(p.hour, 21.4)
  assert.equal(p.day, 0)
  advanceSteps(p, period)
  near(p.level, first)
  near(p.hour, 9.4)
  assert.equal(p.day, 1)
})

test('reversing, interrupting and retargeting the tide changes the water monotonically, independently of daylight', () => {
  const p = createPool()
  function move(input, sign) {
    const before = p.level
    act(p, { type: 'tide', ...input })
    assert.equal(p.level, before)
    for (let i = 0; i < 410 && p.change; i++) {
      const old = p.level
      step(p)
      assert.ok(sign * (p.level - old) >= -1e-10)
    }
    assert.equal(p.change, null)
    assert.ok(sign * (p.level - before) > 0.001)
  }
  move({ direction: -1 }, -1)
  assert.equal(tideLabel(p), '退潮')
  move({ direction: 1 }, 1)
  assert.equal(tideLabel(p), '涨潮')
  act(p, { type: 'tide', phase: 0.5 })
  advanceSteps(p, 60)
  move({ phase: 0 }, -1)
  near(p.level, LOW)
  move({ phase: 0.5 }, 1)
  near(p.level, HIGH)
  move({ phase: 0.26 }, -1)
  near(p.level, tideHeight(0.26))
  near(p.hour, 9.4 + (p.time * 12) / PERIOD)
})

test('a rapid ebb does not strand a large minnow behind the sand ridge', () => {
  const p = createPool(4562)
  const f = p.fish[7]
  Object.assign(f, { x: -0.919, z: -1.044, yaw: 34.73 })
  act(p, { type: 'tide', phase: 0 })
  for (let tick = 0; tick < 300; tick++) {
    step(p)
    assert.ok(f.y + 0.06 * f.size <= p.level)
    assert.ok(f.y - 0.04 * f.size >= surface(f.x, f.z))
  }
  assert.ok(f.z < -1.45)
})

test('only nearby animals respond to a splash and anemones reopen underwater', () => {
  const p = createPool()
  const a = p.anemones.find((a) => a.open > 0.98)
  act(p, { type: 'splash', x: a.x, z: a.z })
  assert.ok(p.anemones.some((other) => other.retreat === 0))
  advanceSteps(p, 30)
  assert.ok(a.open < 0.05)
  const f = p.fish[0]
  act(p, { type: 'splash', x: f.x - 0.2, z: f.z })
  assert.equal(f.fear, 1)
  advanceSteps(p, 500)
  assert.equal(f.fear, 0)
  assert.ok(a.open > 0.97)
  assert.equal(p.ripples.length, 0)
})

test('planted feet stay anchored to the substrate and only swing feet move', () => {
  const p = createPool()
  const c = p.crabs[0]
  let swings = 0,
    planted = 0
  for (let k = 0; k < 700; k++) {
    const before = c.feet.map((f) => ({ ...f }))
    step(p)
    c.feet.forEach((f, i) => {
      const ground = surface(f.x, f.z)
      assert.ok(f.y >= ground - 1e-8)
      if (c.state === 'exchange') {
        for (const id of [c.shell, c.target]) {
          const s = byId(p, id)
          assert.ok(distance(f, s) > 0.4 * s.size)
        }
      }
      if (f.phase) swings++
      else {
        near(f.y, ground)
        if (!before[i].phase) {
          near(distance(f, before[i]), 0)
          planted++
        }
      }
    })
  }
  assert.ok(swings > 0 && planted > swings)
})

test('recording fixed-step inputs reproduces the same world without rendering', () => {
  const p = createPool(993)
  advanceSteps(p, 300)
  act(p, { type: 'offer', id: 'crab-2' })
  act(p, { type: 'tide', direction: -1 })
  advanceSteps(p, 87)
  act(p, { type: 'splash', x: 0.34, z: 0.72 })
  advanceSteps(p, 48)
  act(p, { type: 'tide', phase: 0.48 })
  advanceSteps(p, 2800)
  const replay = createPool(p.seed)
  for (const input of p.inputs) {
    advanceSteps(replay, input.tick - replay.tick)
    act(replay, input)
  }
  advanceSteps(replay, p.tick - replay.tick)
  const snapshot = ({ random, ...world }) => world
  assert.deepEqual(snapshot(replay), snapshot(p))
})

test('display poses interpolate the short arc, follow stable IDs, and cannot move the simulation', () => {
  const p = advanceSteps(createPool(), 163)
  const frames = createFrame(p)
  const [c] = p.crabs
  const x = c.x
  p.fish[0].yaw = Math.PI - 0.1
  frames.capture()
  step(p)
  p.fish[0].yaw = -Math.PI + 0.1
  const after = c.x
  const view = frames.sample(0.5)
  near(view.crabs[0].x, (x + after) / 2)
  near(view.fish[0].yaw, Math.PI)
  assert.notEqual(view.crabs[0].feet[0], c.feet[0])
  assert.equal(view.crabs[0].target, c.target)
  for (const alpha of [0.3, 0.8, 0, 1]) frames.sample(alpha)
  assert.equal(c.x, after)
  const s = act(p, { type: 'offer', id: 'crab-2' })
  frames.sample(0.7)
  near(byId(view, s.id).y, s.y)
  assert.equal(view.tick, p.tick)
})

test('a foot leaves one print on landing, and water washes it out faster than air', () => {
  const p = createPool()
  while (!p.tracks.some(mark=>!mark.drag) && p.tick < 200) step(p)
  const first = p.tracks.find(mark=>!mark.drag)
  assert.ok(first)
  assert.equal(first.time, p.time)
  const foot = p.crabs.flatMap((c) => c.feet).find((f) => f.x === first.x && f.z === first.z)
  assert.equal(foot.phase, 0)
  near(first.y, bed(first.x, first.z))
  const dry = { ...first, y: HIGH + 0.1 }
  p.tracks.push(dry)
  advanceSteps(p, 120)
  assert.ok(!p.tracks.includes(first))
  assert.ok(p.tracks.includes(dry) && dry.life > 0.8)
  let peak = 0
  for (let i = 0; i < 5300; i++) {
    step(p)
    peak = Math.max(peak, p.tracks.length)
  }
  assert.equal(peak, MAX_TRACKS)
  assert.ok(!p.tracks.includes(dry))
})

test('ripples travel, hesitation preserves a claim, and repeated taps raise vigilance until the pool quiets', () => {
  const p = advanceSteps(createPool(), 350)
  const c = p.crabs[0], s = byId(p, c.target)
  const tap = { type: 'splash', x: c.x, z: c.z + 1.2 }
  act(p, tap)
  advanceSteps(p, 35)
  assert.equal(c.alarm, null)
  advanceSteps(p, 3)
  assert.ok(c.alarm)
  const held = c.elapsed
  assert.equal(s.claimed, c.id)
  advanceSteps(p, 21)
  assert.equal(c.elapsed, held)
  act(p, tap)
  advanceSteps(p, 40)
  assert.equal(c.state, 'hide')
  assert.equal(s.claimed, null)
  assert.equal(p.events.filter((e) => e.type === 'startle').length, 1)
  const wait = c.wait
  act(p, { type: 'splash', x: c.x, z: c.z })
  assert.ok(c.wait > wait)
  advanceSteps(p, 1800)
  assert.equal(c.vigilance, 0)
})

test('crabs emerge at different rates and water cannot carry a ripple across exposed sand', () => {
  const p = createPool()
  for (const c of p.crabs) act(p, { type: 'splash', x: c.x, z: c.z })
  const [a, b, c] = p.crabs
  assert.ok(b.wait < a.wait && a.wait < c.wait)
  const low = advanceSteps(createPool(), 6670)
  const dry = low.crabs[1]
  act(low, { type: 'splash', x: dry.x + 0.77, z: dry.z })
  advanceSteps(low, 50)
  assert.equal(dry.vigilance, 0)
})

test('the placement footprint rejects rock, occupied sand and bad coordinates without recording an input', () => {
  const p = createPool()
  const c = p.crabs[0]
  const drop = { type: 'place', style: 'light', x: 0, z: -1.2 }
  for (const change of [
    { x: c.x, z: c.z }, { x: -2.94, z: 1.17 }, { x: 1.24, z: 0.99 },
    { x: NaN }, { z: Infinity }, { style: 'missing' }, { id: 'shell-1' },
  ]) {
    const input = { ...drop, ...change }
    assert.equal(dropSize(p, input), 0)
    assert.equal(act(p, input), false)
  }
  assert.equal(p.inputs.length, 0)
  const size = dropSize(p, drop)
  const s = act(p, drop)
  assert.ok(size && s.falling && !s.owner && !s.offeredTo)
  assert.equal(s.size, size)
  assert.equal(dropSize(p, drop), 0)
  assert.equal(act(p, drop), false)
  assert.equal(p.inputs.length, 1)
  const second = act(p, { ...drop, x: -1.41, id: c.id })
  assert.ok(second.size > s.size && !second.offeredTo)
  assert.equal(c.wait, 1.4)
})

test('a sinking free shell drifts with a hand sweep, including during deterministic playback', () => {
  const p = createPool()
  const input = { type: 'place', x: 0, z: -1.6, style: 'roomy' }
  const s = act(p, input)
  advanceSteps(p, 11)
  act(p, { type: 'stroke', x: 0, z: -1.6, dx: 0.48, dz: 0 })
  while (s.falling && p.tick < 100) step(p)
  assert.ok(s.splashed && !s.falling && s.x > 0.13)
  const replay = createPool()
  while (replay.tick < p.tick) {
    for (const event of p.inputs) if (event.tick === replay.tick) act(replay, event)
    step(replay)
  }
  assert.deepEqual(byId(replay, s.id), s)
  assert.deepEqual(replay.events, p.events)
})

test('moving the drop across the gap changes who reaches it first without assigning an owner', () => {
  for (const [x, z, expected] of [[-1.46, -0.72, ['crab-2']], [-1.1, -0.76, ['crab-1', 'crab-2']]]) {
    const p = createPool()
    const s = act(p, { type: 'place', x, z, style: 'roomy' })
    advanceSteps(p, 100)
    assert.equal(s.owner, null)
    assert.equal(s.claimed, 'crab-1')
    assert.equal(p.crabs[1].watching, s.id)
    advanceSteps(p, 922)
    const touches = p.events.filter((e) => e.type === 'contact' && e.shell === s.id)
    assert.deepEqual(touches.map((e) => e.crab), expected)
    assert.equal(s.owner, 'crab-2')
    assert.equal(s.claimed, null)
  }
})
