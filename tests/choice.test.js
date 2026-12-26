import test from 'node:test'
import assert from 'node:assert/strict'
import { createPool, byId, act, step, advanceSteps } from '../src/sim/pool.js'

function offer(style, index = 0) {
  const p = createPool()
  const c = p.crabs[index],
    old = byId(p, c.shell)
  const s = act(p, { type: 'offer', id: c.id, style })
  for (let i = 0; i < 640 && !['decline', 'settle'].includes(c.state); i++) step(p)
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
