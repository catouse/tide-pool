import assert from 'node:assert/strict'
import test from 'node:test'
import { act, advanceSteps, byId, createPool, STEP, step } from '../src/sim/pool.js'
import { ballast, fillShell, fall, pour } from '../src/sim/shell-fill.js'
import { load } from '../src/sim/choice.js'
import { exchanges } from '../src/sim/replay.js'
import { bed, waterAt } from '../src/sim/habitat.js'
import { onShell, whorl } from '../src/sim/whorl.js'

test('a raised lip traps water after ebb, a lowered one drains and neither weighs extra underwater', () => {
  const up = { y: 1, size: 1, pitch: -0.24, roll: 0, pooling: 0, grit: 0 }
  for (let i = 0; i < 60; i++) fillShell(up, 1.4, STEP)
  assert.ok(up.pooling > 0.97)
  const down = { ...up, pitch: 0.29 }
  for (let i = 0; i < 180; i++) {
    fillShell(up, 0.35, STEP)
    fillShell(down, 0.35, STEP)
  }
  assert.ok(up.pooling > 0.38 && down.pooling < 0.01)
  assert.ok(ballast(up, 0.35) > 0.5)
  assert.equal(ballast(up, 1.4), 0)
})

test('drops leave the lowest edge in world space and land on the water, never inside it', () => {
  const p = createPool(), s = p.shells[3]
  Object.assign(s, { x: 0, z: 0, y: p.level, pooling: 0.47, pitch: 0.34, roll: 0.17 })
  assert.equal(pour(p, s, STEP), undefined)
  assert.equal(s.pooling, 0.47)
  assert.equal(p.spills.length, 0)
  s.y += 0.5 * s.size
  assert.equal(pour(p, s, STEP), 'water')
  const d = p.spills[0]
  assert.ok(d.y > waterAt(p, d.x, d.z) && d.water > 0 && !d.grit)
  for (let j = 0; j < 128; j++) assert.ok(d.y <= onShell(s, whorl(s.kind, j / 128, 0)).y + 0.004)
  s.x += 1
  const hits = []
  for (let i = 0; i < 55; i++) {
    p.time += STEP
    fall(p, (_, x, z, strength, kind) => hits.push({ x, z, kind }))
  }
  assert.equal(hits.length, 1)
  assert.equal(hits[0].kind, 'drip')
  assert.ok(Math.abs(hits[0].x - d.x) < 0.2 && bed(hits[0].x, hits[0].z) < p.level)
  assert.equal(p.spills.length, 0)
})

function ladenShell() {
  const p = advanceSteps(createPool(), 310)
  const c = p.crabs[0], s = byId(p, c.target)
  const apparent = load(c, s)
  s.grit = 0.76
  assert.equal(load(c, s), apparent)
  return { p, c, s, apparent }
}

test('hidden sediment changes the second lift and trial, including when replayed from the lip', () => {
  const { p, c, s, apparent } = ladenShell()
  const record = exchanges(p)
  while (p.tick < 340) record.advance()
  const heavy = load(c, s)
  assert.ok(heavy > apparent && c.heft > 0)
  while (p.tick < 450) record.advance()
  const first = s.y, mid = structuredClone(p.spills)
  // The lip clears the surface briefly. Water runs out before the sand.
  assert.ok(mid[0].water > 0 && mid.every((d) => d.grit) && !mid.at(-1).water)
  while (p.tick < 510) record.advance()
  const rest = s.y
  assert.ok(s.grit > 0 && load(c, s) < heavy)
  while (p.tick < 550) record.advance()
  assert.ok(first > s.y && s.y > rest + 0.025)
  while (p.tick < 1050) record.advance()
  assert.equal(s.owner, c.id)
  assert.equal(s.pooling, 0)
  const clip = record.open(c.id)
  assert.deepEqual(clip.marks.map((m) => m.type), ['contact', 'pour', 'turn', 'try', 'swap'])
  clip.seek(Infinity)
  clip.seek(450 - clip.start)
  assert.deepEqual(clip.pool.spills, mid)
})

test('an interruption releases the shell with only the remaining grains inside', () => {
  const { p, c, s } = ladenShell()
  advanceSteps(p, 140)
  const remaining = s.grit
  assert.ok(remaining > 0 && remaining < 0.76 && p.spills.length)
  act(p, { type: 'splash', x: c.x, z: c.z })
  assert.equal(s.claimed, null)
  assert.equal(c.heft, 0)
  for (let i = 0; i < 64; i++) step(p)
  assert.equal(s.grit, remaining)
  assert.equal(p.spills.length, 0)
})
