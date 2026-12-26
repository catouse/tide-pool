import test from 'node:test'
import assert from 'node:assert/strict'
import { createPool, byId, act, step, advanceSteps, PERIOD, STEP } from '../src/sim/pool.js'
import { exchanges } from '../src/sim/replay.js'

function offer(style, index = 0) {
  const p = createPool()
  const c = p.crabs[index],
    old = byId(p, c.shell)
  const s = act(p, { type: 'offer', id: c.id, style })
  for (let i = 0; i < 1200 && !['decline', 'settle'].includes(c.state); i++) step(p)
  return { p, c, s, old }
}

test('a chipped lip is inspected before rejection, leaving the shell for others', () => {
  const { p, c, s, old } = offer('chipped')
  assert.deepEqual(
    p.events.filter((e) => e.shell === s.id).map((e) => e.type),
    ['offer', 'land', 'approach', 'contact', 'decline'],
  )
  assert.equal(c.reason, 'chip')
  assert.equal(c.shell, old.id)
  assert.equal(s.claimed, null)
  assert.equal(s.owner, null)
  assert.equal(s.offeredTo, null)
  advanceSteps(p, 600)
  assert.equal(p.events.filter((e) => e.crab === c.id && e.shell === s.id && e.type === 'contact').length, 1)
})

test('a rejected shell must change location and spend a tide away to be noticed again', () => {
  function encounter(age, travel) {
    const p = createPool()
    const c = p.crabs[0],
      s = p.shells[3]
    s.chipped = true
    s.rejected = [c.id]
    s.lastVisit = { x: s.x - travel, z: s.z, time: 0 }
    p.tick = Math.round(age / STEP)
    p.nextBreak = Infinity
    c.wait = 0
    step(p)
    return { p, c, s }
  }
  assert.equal(encounter(3 * PERIOD, 0.16).c.target, null)
  assert.equal(encounter(0.4 * PERIOD, 1.3).c.target, null)
  const { p, c, s } = encounter(2 * PERIOD, 1.3)
  assert.equal(c.target, s.id)
  assert.equal(c.revisiting, true)
  for (let i = 0; i < 750 && c.state !== 'decline'; i++) step(p)
  assert.equal(c.reason, 'chip')
  assert.deepEqual(s.rejected, [c.id])
  assert.equal(s.lastVisit.time, p.time)
  assert.equal(s.owner, null)
})

test('the smallest crab turns down a heavy spire but accepts a light shell', () => {
  const a = offer('heavy', 2),
    b = offer('light', 2)
  assert.equal(a.c.reason, 'heavy')
  assert.equal(a.s.owner, null)
  assert.equal(b.c.shell, b.s.id)
  assert.equal(b.p.inputs[0].style, 'light')
})

test('picking up a shell does not commit ownership and letting go lowers it', () => {
  const p = advanceSteps(createPool(), 325)
  const c = p.crabs[0],
    s = byId(p, c.target)
  const y = s.y
  advanceSteps(p, 96)
  assert.ok(s.y > y)
  assert.equal(s.owner, null)
  act(p, { type: 'splash', x: c.x, z: c.z })
  assert.equal(s.y, y)
  assert.equal(s.claimed, null)
  assert.equal(act(p, { type: 'offer', style: 'not-a-shell', id: p.crabs[1].id }), false)
})

test('a heavy shell is tried on, walked in and returned through a second physical transfer', () => {
  const p = createPool(),
    history = exchanges(p),
    c = p.crabs[0],
    old = byId(p, c.shell)
  const s = act(p, { type: 'offer', id: c.id, style: 'heavy' })
  let start
  for (let i = 0; i < 1250 && c.state !== 'settle'; i++) {
    history.advance()
    assert.equal(p.shells.filter((a) => a.owner === c.id).length, 1)
    if (c.state === 'trial' && !start) {
      assert.equal(s.owner, c.id)
      assert.equal(old.owner, null)
      assert.equal(act(p, { type: 'offer', id: c.id }), false)
      start = { x: c.x, z: c.z, tick: p.tick }
    }
    if (c.returning && c.state === 'approach') assert.ok(Math.hypot(c.x - start.x, c.z - start.z) > 0.1)
  }
  assert.ok(c.returned)
  assert.equal(old.owner, c.id)
  assert.equal(s.owner, null)
  assert.equal(s.claimed, null)
  const clip = history.open(c.id)
  clip.seek(start.tick - clip.start)
  assert.equal(clip.pool.crabs[0].state, 'trial')
  clip.seek(Infinity)
  assert.equal(clip.pool.crabs[0].shell, old.id)
  assert.equal(clip.pool.crabs[0].returned, true)
})

test('a different crab keeps the thick shell and a disturbed trial cannot steal back an old shell', () => {
  const b = offer('heavy', 1)
  assert.equal(b.c.state, 'settle')
  assert.equal(b.s.owner, b.c.id)
  assert.equal(b.c.returned, false)
  const p = createPool(),
    c = p.crabs[0],
    old = byId(p, c.shell)
  const s = act(p, { type: 'offer', id: c.id, style: 'heavy' })
  advanceSteps(p, 588)
  assert.equal(c.state, 'trial')
  act(p, { type: 'splash', x: c.x, z: c.z })
  assert.equal(c.state, 'hide')
  advanceSteps(p, 210)
  assert.equal(c.shell, s.id)
  assert.equal(old.owner, null)
  assert.equal(c.target, null)
})
