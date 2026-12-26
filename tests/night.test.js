import test from 'node:test'
import assert from 'node:assert/strict'
import { act, createPool, step, STEP } from '../src/sim/pool.js'
import { surface, waterAt } from '../src/sim/habitat.js'
import { suspendedSand } from '../src/scene/silt.js'
import { graze } from '../src/sim/grazing.js'
import { swim } from '../src/sim/shoal.js'
import { distance } from '../src/sim/math.js'

test('in the same high water, darkness tightens the shoal and speeds up grazing', () => {
  function sample(day) {
    const p = createPool(27)
    Object.assign(p, { day, level: 1.42, wet: 1.46 })
    const start = p.snails.map((s) => s.angle)
    let z = 0,
      radius = 0
    for (let i = 0; i < 1200; i++) {
      p.tick = i
      p.time = i * STEP
      graze(p, STEP)
      p.fish.forEach((f, j) => swim(p, f, j, p.level, STEP))
      if (i < 600) continue
      const centre = { x: 0, z: 0 }
      for (const f of p.fish) {
        centre.x += f.x / p.fish.length
        centre.z += f.z / p.fish.length
      }
      z += centre.z
      for (const f of p.fish) radius += distance(f, centre) / p.fish.length
    }
    return { z: z / 600, radius: radius / 600, travel: p.snails.map((s, i) => s.angle - start[i]) }
  }
  const day = sample(1),
    night = sample(0)
  assert.ok(night.z < day.z - 0.25)
  assert.ok(night.radius < 0.9 * day.radius)
  assert.ok(night.travel.every((d, i) => d > 1.2 * day.travel[i]))
})

test('a resting crab makes a second sand probe at night', () => {
  function probes(tick) {
    const p = createPool(27)
    p.tick = tick
    p.nextBreak = Infinity
    const c = p.crabs[0]
    Object.assign(c, { wait: 6, gait: 0.2 })
    const contacts = []
    for (let i = 0; i < 295; i++) {
      const before = c.claw.weight
      step(p)
      if (before < 0.99 && c.claw.weight >= 0.99) contacts.push({ ...c.claw })
    }
    return contacts
  }
  assert.equal(probes(0).length, 1)
  const night = probes(8500)
  assert.equal(night.length, 2)
  assert.ok(distance(...night) > 0.045)
})

test('night plankton follow disturbed water and vanish again even after a seek', () => {
  const p = createPool(27)
  const sand = suspendedSand({})
  const { attributes, drawRange } = sand.mesh.geometry
  const { position, style } = attributes
  function flashes(time) {
    p.time = time
    sand.update(p)
    assert.ok(drawRange.count <= position.count)
    const points = []
    for (let i = 0; i < drawRange.count; i++) {
      if (style.getZ(i) >= 0) continue
      const x = position.getX(i),
        y = position.getY(i),
        z = position.getZ(i)
      assert.ok(surface(x, z) < y && y < waterAt(p, x, z))
      assert.ok(style.getY(i) > 0 && style.getY(i) <= 1)
      points.push([x, y, z, style.getY(i)])
    }
    return points
  }
  p.day = 0
  assert.equal(flashes(0).length, 0)
  act(p, { type: 'wave' })
  const wave = flashes(2.15)
  assert.ok(wave.length > 8)
  for (let i = 0; i < 32; i++) act(p, { type: 'splash', x: -1.29 + i * 0.026, z: -1.32 })
  const crest = flashes(2.53)
  assert.ok(crest.length > 60)
  assert.equal(flashes(6).length, 0)
  assert.deepEqual(flashes(2.53), crest)
  p.day = 1
  assert.equal(flashes(2.53).length, 0)
})
