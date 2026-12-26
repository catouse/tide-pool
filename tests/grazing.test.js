import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { createPool, act, step, STEP, advanceSteps } from '../src/sim/pool.js'
import { graze, sites, TILE } from '../src/sim/grazing.js'
import { surface } from '../src/sim/habitat.js'
import { distance } from '../src/sim/math.js'
import { Lens } from '../src/scene/lens.js'
import { createReef } from '../src/scene/reef.js'
import { exchanges } from '../src/sim/replay.js'

test('two small snails graze damp stone, withdraw from a splash and leave a narrow, recoverable trail', () => {
  const p = createPool()
  const start = structuredClone(p.snails)
  advanceSteps(p, 2900)
  for (const [i, s] of p.snails.entries()) {
    assert.ok(s.active > 0.74)
    assert.ok(distance(s, start[i]) > 0.13)
    assert.equal(s.y, surface(s.x, s.z))
    assert.ok(distance(s, sites[i]) < 0.4)
    const stain = p.grazed.filter((n, j) => Math.floor(j / TILE) % sites.length === i && n > 0)
    assert.ok(stain.length > 40 && stain.length < (TILE * TILE) / 6)
  }
  const [a, b] = p.snails
  act(p, { type: 'splash', x: a.x, z: a.z })
  advanceSteps(p, 30)
  assert.ok(a.active < 0.01 && b.active > 0.88)
  const at = a.angle
  advanceSteps(p, 90)
  assert.equal(a.angle, at)
  p.level = p.wet = 0
  for (let i = 0; i < 7600; i++) {
    p.time = ++p.tick * STEP
    graze(p, STEP)
  }
  assert.ok(p.grazed.every((n) => !n))
})

test('replaying the second exchange restores and regrows its own copy of the algae', () => {
  const p = createPool(),
    clips = exchanges(p)
  while (p.tick < 2000) clips.advance()
  const clip = clips.open('crab-2')
  clip.seek(0)
  const start = clip.pool.grazed.slice()
  clip.seek(Infinity)
  const end = clip.pool.grazed.slice()
  assert.notDeepEqual(start, end)
  assert.notEqual(p.grazed, clip.pool.grazed)
  clip.seek(0)
  assert.deepEqual(clip.pool.grazed, start)
  clip.seek(Infinity)
  assert.deepEqual(clip.pool.grazed, end)
})

test('tapping a snail or anemone follows it with finite macro focus and a clear view', () => {
  const p = createPool(),
    { cover } = createReef({})
  const lens = new Lens(p, { getBoundingClientRect: () => ({ width: 1280, height: 720, left: 0, top: 0 }) }, cover)
  for (let tick = 0; tick <= 6100; tick++) {
    step(p)
    if (tick % 500) continue
    for (const o of [...p.snails, p.anemones[0]]) {
      lens.select(o.id)
      lens.update(0, true)
      assert.ok(lens.autofocus().toArray().every(Number.isFinite))
      const point = new Vector3(o.x, o.y + (o.r ? o.r * (0.14 + 0.42 * o.open) : 0.21 * o.size), o.z)
      const screen = point.clone().project(lens.camera)
      assert.ok(Math.abs(screen.x) < 0.5 && Math.abs(screen.y) < 0.5)
      assert.equal(lens.pick((screen.x + 1) * 640, (1 - screen.y) * 360)?.id, o.id)
    }
  }
})
