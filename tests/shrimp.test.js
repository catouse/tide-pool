import test from 'node:test'
import assert from 'node:assert/strict'
import { Raycaster, Vector3 } from 'three'
import { createShrimp } from '../src/scene/shrimp.js'
import { createReef } from '../src/scene/reef.js'
import { createShells } from '../src/scene/shells.js'
import { Lens } from '../src/scene/lens.js'
import { Observer } from '../src/scene/observer.js'
import { act, advanceSteps, byId, createPool, step, STEP } from '../src/sim/pool.js'
import { surface } from '../src/sim/habitat.js'
import { scavenge } from '../src/sim/shrimp.js'
import { feed } from '../src/sim/food.js'
import { distance } from '../src/sim/math.js'
import { createFrame } from '../src/sim/frame.js'
import { exchanges } from '../src/sim/replay.js'
import { momentLink, readMoment, restoreMoment } from '../src/sim/moment.js'

const canvas = (width, height) => ({ getBoundingClientRect: () => ({ width, height, left: 0, top: 0 }) })
const { cover } = createReef({})
const { random, ...beforeFlood } = advanceSteps(createPool(27), 16600)
function visit(tick) {
  const p = { ...structuredClone(beforeFlood), random: random.copy() }
  return advanceSteps(p, tick - p.tick)
}

test('the shrimp can pick up the actual piece torn loose by a fish', () => {
  const p = visit(17060)
  const blade = act(p, { type: 'feed', x: -2.2412, y: -0.1703, z: -0.9872 })
  advanceSteps(p, 16)
  const scrap = byId(p, blade.fragment)
  assert.ok(scrap.torn && scrap.nibbledBy.startsWith('fish-'))
  advanceSteps(p, 18140 - p.tick)
  assert.equal(p.shrimp.meal, scrap.id)
  assert.ok(p.shrimp.pinch > 0 && scrap.grounded && scrap.bites === 1)
  const before = p.meals.shrimp
  advanceSteps(p, 60)
  assert.equal(p.shrimp.state, 'chew')
  assert.equal(p.meals.shrimp, before + 1)
  assert.equal(p.finished.find((m) => m.id === scrap.id).eater, p.shrimp.id)
})

test('a crest lifts a searching shrimp, carries it towards the bank and releases it underwater', () => {
  const still = visit(17560), wave = visit(17560)
  for (const p of [still, wave]) {
    p.food.length = 0
    Object.assign(p.shrimp, { state: 'search', meal: null, pinch: 0, elapsed: 0 })
  }
  assert.ok(act(wave, { type: 'wave' }))
  let lift = 0, drift = 0
  for (let i = 0; i < 295; i++) {
    step(wave)
    step(still)
    const a = wave.shrimp, b = still.shrimp
    assert.ok(a.y > surface(a.x, a.z) + 0.04 && a.y < wave.level - 0.055)
    lift = Math.max(lift, a.y - b.y)
    drift = Math.max(drift, a.z - b.z)
  }
  assert.ok(lift > 0.045 && drift > 0.019, JSON.stringify({ lift, drift }))
  assert.ok(Math.abs(wave.shrimp.y - still.shrimp.y) < 0.025)
})

test('a visitor comes through a submerged cleft, takes one bite and leaves before the ebb', () => {
  const p = visit(16600), s = p.shrimp
  const states = new Set()
  assert.equal(byId(p, s.id), undefined)
  const lens = new Lens(p, canvas(1280, 720), cover)
  const observer = new Observer(lens)
  observer.start()
  const animal = createShrimp({})
  const point = new Vector3()
  for (; p.tick < 20800;) {
    step(p)
    observer.update(STEP)
    lens.update(STEP)
    if (s.state === 'away') continue
    assert.equal(byId(p, s.id), s)
    states.add(s.state)
    assert.ok(s.y < p.level - 0.07)
    assert.ok(s.y > surface(s.x, s.z) + 0.06)
    if (s.state === 'shelter') assert.ok(s.z < -3.5)
    if (s.state === 'leave') assert.ok(p.trend < 0 && p.level > 1.2)
    if (s.pinch > 0.5) {
      assert.equal(lens.follow, s.id)
      assert.ok(!lens.flight)
    }
    if (p.tick % 10 && s.pinch < 0.96) continue
    animal.update(p)
    animal.root.updateMatrixWorld()
    const joints = animal.root.children[0].material.uniforms.joints.value
    for (const side of [-1, 0, 1]) {
      point.set(side * 0.092, 0, -0.11).applyMatrix4(joints[7]).applyMatrix4(animal.root.matrixWorld)
      assert.ok(point.y > surface(point.x, point.z) - 0.002, 'tail through ledge at ' + p.tick)
    }
    if (s.pinch >= 0.96) {
      const food = byId(p, s.meal)
      assert.ok(food.grounded && !food.heldBy && food.bites === 2)
      for (const joint of [21, 22]) {
        point.set(0, 0, 0.18).applyMatrix4(joints[joint]).applyMatrix4(animal.root.matrixWorld)
        assert.ok(point.distanceTo(food) < 0.005)
      }
    }
  }
  assert.deepEqual([...states], ['enter', 'shelter', 'emerge', 'search', 'pick', 'chew', 'back', 'leave'])
  assert.equal(p.meals.shrimp, 1)
  assert.equal(byId(p, 'kelp-26').bites, 1)
  assert.equal(s.state, 'away')
  assert.equal(s.visits, 1)
})

test('both screen shapes can pick the shrimp and see the feeding site before the pinch', () => {
  const p = visit(17812), s = p.shrimp
  const food = byId(p, s.meal)
  const shells = createShells({})
  shells.update(p)
  shells.root.updateMatrixWorld()
  for (const [width, height] of [[1280, 720], [390, 844]]) {
    const lens = new Lens(p, canvas(width, height), cover)
    lens.pickable = [shells.root]
    lens.select(s.id)
    lens.update(0, true)
    for (const [d, v] of [[0, s], [-0.43, s], [0, food]]) {
      const pt = new Vector3(v.x + d * s.size * Math.sin(s.yaw), v.y, v.z + d * s.size * Math.cos(s.yaw))
      assertVisible(lens, shells, pt)
      pt.project(lens.camera)
      assert.ok(Math.abs(pt.x) < 0.94 && Math.abs(pt.y) < 0.76)
      if (d === 0 && v === s) assert.equal(lens.pick((pt.x + 1) * width / 2, (1 - pt.y) * height / 2)?.id, s.id)
    }
    assert.equal(lens.feedingLayer, 'bed')
    assert.ok(lens.autofocus().toArray().every(Number.isFinite))
  }
})

test('a tenfold visitor is in focus before the pinch and through chewing and the first retreat', () => {
  const p = visit(16600), s = p.shrimp
  const lens = new Lens(p, canvas(390, 844), cover)
  const observer = new Observer(lens)
  observer.start()
  let pinch = 0, chewing = 0, retreat = 0, fast = 0
  while (p.tick < 18750) {
    const rate = observer.pace(10)
    advanceSteps(p, rate)
    observer.update(STEP, rate)
    lens.update(STEP)
    if (s.pinch || s.state === 'chew' || (s.state === 'back' && s.elapsed > 0.4 && s.elapsed < 1.4)) {
      assert.equal(rate, 1, 'missed ' + s.state + ' at ' + p.tick)
      assert.equal(lens.follow, s.id)
      assert.equal(lens.flight, null)
      if (s.pinch) pinch++
      else if (s.state === 'chew') chewing++
      else retreat++
    }
    if (s.state === 'search' && rate === 10) fast++
  }
  assert.ok(pinch > 110 && chewing > 150 && retreat > 48 && fast > 15)
  assert.equal(observer.pace(10), 10)
})

test('an empty cleft or manual takeover does not hold fast observation at real time', () => {
  const p = visit(17480), s = p.shrimp
  const lens = new Lens(p, canvas(1280, 720), cover)
  const observer = new Observer(lens)
  observer.start()
  const food = p.food
  p.food = []
  observer.update(0.14, 10)
  assert.equal(observer.pace(10), 10)
  p.food = food
  lens.watch(s.id, true)
  observer.update(0.14, 10)
  assert.equal(observer.pace(10), 1)
  lens.orbit(0.03, 0.03)
  assert.equal(observer.pace(10), 10)
  observer.update(STEP, 10)
  assert.equal(observer.enabled, false)
})

function assertVisible(lens, shells, target) {
  const eye = lens.camera.position
  const direction = new Vector3().subVectors(target, eye)
  const reach = direction.length()
  const sight = new Raycaster(eye, direction.normalize(), 0, reach)
  assert.equal(sight.intersectObject(shells.root)[0]?.object.name, undefined, 'obstruction at ' + lens.pool.tick)
}

test('the camera clears the near rim of the rolling shell on the way out and back', () => {
  const p = visit(16850), s = p.shrimp
  const shells = createShells({})
  const lens = new Lens(p, canvas(390, 844), cover)
  lens.select(s.id)
  lens.update(0, true)
  for (; p.tick < 20100;) {
    step(p)
    lens.update(STEP)
    if (p.tick % 36) continue
    shells.update(p)
    shells.root.updateMatrixWorld()
    assertVisible(lens, shells, s)
    if (s.meal) assertVisible(lens, shells, byId(p, s.meal))
  }
})

test('a splash or a strong stroke triggers a backwards tail kick and interrupts the pinch', () => {
  for (const type of ['splash', 'stroke']) {
    const p = visit(17830), s = p.shrimp
    const start = { ...s }, strip = byId(p, s.meal)
    assert.ok(s.pinch > 0.8)
    assert.ok(act(p, { type, x: s.x, z: s.z, dx: 0.37, dz: 0.18 }))
    advanceSteps(p, 7)
    assert.ok(s.flick > 0.92 && !s.meal && !s.pinch)
    assert.ok((s.x - start.x) * Math.sin(start.yaw) + (s.z - start.z) * Math.cos(start.yaw) < -0.08)
    assert.ok(distance(s, strip) > 0.21)
    advanceSteps(p, 110)
    assert.equal(p.meals.shrimp, 0)
  }
})

test('a shell blocking the descent sends the shrimp back to shelter without taking the scrap', () => {
  const p = createPool(5), s = p.shrimp
  p.level = 0.78
  p.trend = 1
  const f = feed(p, -2.01, -1.69, 'bed')
  Object.assign(s, { state: 'search', leg: 4, x: f.x - 0.14, z: f.z, y: f.y + 0.08, yaw: Math.PI / 2 })
  p.shells = [{ size: 0.75, x: -2.55, z: f.z, y: surface(-2.55, f.z) + 0.22 }]
  p.crabs = []
  for (; p.tick < 1500 && s.state !== 'shelter'; p.tick++) {
    p.time = p.tick * STEP
    scavenge(p, STEP)
    if (p.tick === 240) assert.equal(s.meal, f.id)
  }
  assert.equal(s.state, 'shelter')
  assert.equal(f.bites, 3)
  assert.equal(p.meals.shrimp, 0)
})

test('a rapid ebb sends the visitor back to the deep channel and ends the close-up', () => {
  const p = visit(17800), s = p.shrimp
  const lens = new Lens(p, canvas(390, 844), cover)
  lens.select(s.id)
  act(p, { type: 'tide', phase: 0 })
  for (let i = 0; i < 940; i++) {
    step(p)
    lens.update(STEP)
    assert.ok(s.y + 0.06 < p.level && s.y > surface(s.x, s.z))
  }
  assert.equal(s.state, 'away')
  assert.equal(lens.follow, null)
  assert.equal(p.meals.shrimp, 0)
})

test('sharing a tail kick restores the same fraction, remaining scrap and subsequent course', async () => {
  const p = visit(17800), s = p.shrimp
  const frame = createFrame(p)
  act(p, { type: 'splash', x: s.x, z: s.z })
  advanceSteps(p, 5)
  frame.capture()
  step(p)
  const lens = new Lens(frame.sample(0.36), canvas(1280, 720), cover)
  lens.select(s.id)
  lens.update(0, true)
  const url = new URL(momentLink('https://tide.catou.se/', { pool: p, lens, frame }, p.inputs).href)
  const q = visit(17780)
  const restored = await restoreMoment(q, exchanges(q), p.tick, readMoment(url.hash, p.tick))
  assert.equal(url.searchParams.get('follow'), s.id)
  assert.equal(restored.frame.view.shrimp.flick, frame.view.shrimp.flick)
  advanceSteps(p, 400)
  advanceSteps(q, 400)
  assert.deepEqual(q.shrimp, s)
  assert.deepEqual(q.food, p.food)
})
