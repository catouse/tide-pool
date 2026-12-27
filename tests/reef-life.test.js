import test from 'node:test'
import assert from 'node:assert/strict'
import { DoubleSide, Group, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { coastVisibility } from '../src/scene/coast.js'
import { Lens } from '../src/scene/lens.js'
import { createReef } from '../src/scene/reef.js'
import { act, advanceSteps, byId, createPool, HIGH, LOW } from '../src/sim/pool.js'
import { aperture, crowns, mussels, spineResponse, stars } from '../src/sim/reef-life.js'

function site() {
  const plant = new MeshBasicMaterial({ side: DoubleSide })
  const mussel = new MeshBasicMaterial({ side: DoubleSide })
  const gaps = new Float32Array(mussels.length)
  mussel.uniforms = { gaps: { value: gaps } }
  const reef = createReef({ plant, mussel })
  return { reef, gaps, leaves: reef.root.getObjectByProperty('material', plant) }
}

test('the western ray reaches the real bed, closes only its contact and withdraws on rewind', () => {
  const { reef, gaps } = site()
  const p = createPool()
  p.level = HIGH
  const { position, gait } = reef.root.children[0].geometry.attributes
  assert.equal(gait.count, position.count)
  const tip = 13 * 110 + 44
  const at = () => new Vector3().fromBufferAttribute(position, tip)
  reef.update(p)
  const rest = at(), before = gaps.slice()
  assert.equal(byId(p, 'star-0').probe, null)
  p.time = 903
  reef.update(p)
  const s = byId(p, 'star-0')
  const m = s.probe
  assert.equal(m, byId(p, m.id))
  assert.equal(s.reach, 1)
  assert.ok(before[m.index] > 0.7)
  assert.equal(gaps[m.index], 0)
  assert.ok(gaps[m.index + 4] > 0.7)
  assert.ok(Math.hypot(at().x - m.x, at().z - m.z) < 0.001)
  assert.ok(at().y > m.y && at().y - m.y < 1.4 * m.w)
  p.time = 0
  reef.update(p)
  assert.deepEqual(at(), rest)
  assert.deepEqual(gaps, before)
})

test('a wavefront closes the near valves before the far ones, then the ebb keeps the lips shut', () => {
  const p = createPool()
  p.level = HIGH
  const m = byId(p, 'mussel-218')
  assert.ok(aperture(p, m) > 0.7)
  act(p, { type: 'splash', x: m.x, z: m.z + 0.43 })
  assert.ok(p.ripples.length)
  p.time = 0.2
  assert.equal(aperture(p, byId(p, 'mussel-215')), 0)
  assert.ok(aperture(p, m) > 0.7)
  p.time = 0.45
  assert.equal(aperture(p, m), 0)
  p.time = 2.24
  assert.ok(aperture(p, m) > 0.7)
  p.level = LOW
  assert.equal(aperture(p, m), 0)
})

test('an early closure deflects a searching sea star, and exposed tube feet stay planted', () => {
  const a = advanceSteps(createPool(27), 1640), b = advanceSteps(createPool(27), 1640)
  const before = byId(b, 'star-0'), m = before.probe
  assert.ok(before.reach > 0.8 && before.reach < 1)
  act(b, { type: 'splash', x: m.x, z: m.z })
  advanceSteps(b, 60)
  assert.ok(byId(b, 'star-0').withdrawing)
  assert.equal(aperture(b, m), 0)
  advanceSteps(b, 360)
  advanceSteps(a, 420)
  const held = byId(a, 'star-0'), turned = byId(b, 'star-0')
  assert.equal(held.reach, 1)
  assert.equal(aperture(a, m), 0)
  assert.ok(!turned.probe && aperture(b, m) > 0.6)
  assert.ok(Math.hypot(held.x - turned.x, held.z - turned.z) > 0.009)
  advanceSteps(b, 3500)
  const dry = byId(b, 'star-0')
  assert.ok(b.level < dry.y)
  advanceSteps(b, 720)
  const still = byId(b, 'star-0')
  assert.ok(Math.hypot(dry.x - still.x, dry.z - still.z) < 1e-8)
})

test('different rays reach the closed shell surface in clear view from both screen shapes', () => {
  const { reef, leaves, gaps } = site(), p = createPool()
  const points = reef.root.children[0].geometry.attributes.position
  const stride = points.count / stars.length
  const tip = new Vector3(), target = new Vector3()
  const visited = new Set(), arms = new Set()
  for (const [tick, id] of [[2010, 0], [15072, 3], [20440, 0]]) {
    advanceSteps(p, tick - p.tick)
    const s = byId(p, 'star-' + id), m = s.probe
    assert.equal(s.reach, 1)
    reef.update(p)
    visited.add(m.id)
    if (!id) arms.add(s.arm)
    assert.equal(gaps[m.index], 0)
    tip.fromBufferAttribute(points, id * stride + 13 * 110 + s.arm * 22)
    assert.ok(Math.hypot(tip.x - m.x, tip.z - m.z) < 0.001)
    const down = new Raycaster(tip, new Vector3(0, -1, 0))
    assert.ok(reef.pick(down.ray, m) < 0.013)
    for (const [width, height] of [[1280, 720], [390, 844]]) {
      const lens = new Lens(p, { getBoundingClientRect: () => ({ width, height, left: 0, top: 0 }) }, reef.cover)
      lens.select(s.id)
      lens.update(0, true)
      const line = target.copy(tip).sub(lens.camera.position)
      const view = new Raycaster(lens.camera.position, line.clone().normalize(), 0, line.length())
      assert.equal(view.intersectObject(leaves).length, 0)
      target.copy(tip).project(lens.camera)
      assert.ok(Math.max(Math.abs(target.x), Math.abs(target.y)) < 0.87)
    }
  }
  assert.equal(visited.size, 3)
  assert.equal(arms.size, 2)
})

test('spines sense a moving shell in daylight and a local disturbance even at night', () => {
  const p = createPool(), c = crowns[3]
  const sun = { x: 0, y: 1, z: 0 }
  p.day = 1
  p.level = HIGH
  p.shells.push({ x: c.x + 0.15, y: c.y + 0.42, z: c.z, falling: true, size: 0.6 })
  const crossed = spineResponse(p, c, sun)
  assert.ok(crossed.x > 0 && crossed.shade > 0.5)
  p.day = 0
  assert.equal(spineResponse(p, c, sun).shade, 0)
  act(p, { type: 'splash', x: c.x, z: c.z })
  p.time = 0.2
  assert.ok(spineResponse(p, c).alarm > 0.9)
  assert.equal(spineResponse(p, crowns[8]).alarm, 0)
  p.time = 2.4
  assert.equal(spineResponse(p, c).alarm, 0)
})

test('reef residents remain pickable after triangle culling and a close lens clears all nine crowns', () => {
  const { reef, leaves } = site()
  const p = advanceSteps(createPool(), 2950)
  const draw = coastVisibility(new Group(), reef.root)
  reef.update(p)
  for (const [width, height] of [[1280, 720], [390, 844], [655, 320]]) {
    const lens = new Lens(p, { getBoundingClientRect: () => ({ width, height, left: 0, top: 0 }) }, reef.cover)
    lens.reefPick = reef.pick
    for (const c of [...crowns, byId(p, stars[0].id), mussels[218], mussels[258]]) {
      lens.select(c.id)
      lens.update(0, true)
      draw(null, null, lens.camera)
      const target = new Vector3().copy(c)
      if (c.species === 'urchin') {
        target.y += c.r * 0.36
        const ray = target.clone().sub(lens.camera.position)
        const sight = new Raycaster(lens.camera.position, ray.clone().normalize(), 0, ray.length())
        assert.equal(sight.intersectObject(leaves).length, 0, c.id + ' at ' + width)
      } else if (c.species === 'mussel') target.y += c.w * 0.67
      target.project(lens.camera)
      assert.ok(Math.max(Math.abs(target.x), Math.abs(target.y)) < 0.43)
      const hit = lens.pick((target.x + 1) * width / 2, (1 - target.y) * height / 2, width < 700)
      assert.equal(hit?.id, c.id, c.id + ' at ' + width)
    }
  }
})
