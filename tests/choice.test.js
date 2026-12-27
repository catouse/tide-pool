import test from 'node:test'
import assert from 'node:assert/strict'
import { createPool, byId, act, step, advanceSteps, PERIOD, STEP, tideHeight } from '../src/sim/pool.js'
import { exchanges } from '../src/sim/replay.js'
import { cost, inspection, liftEffort, transferProgress, transferTime, weather } from '../src/sim/choice.js'
import { bed } from '../src/sim/habitat.js'
import { distance } from '../src/sim/math.js'

test('noticing a shell does not reserve it, and familiarity and a close choice change the rhythm', () => {
  const p = advanceSteps(createPool(), 70)
  const c = p.crabs[0],
    s = byId(p, c.notice)
  assert.equal(s.id, 'shell-4')
  assert.equal(s.claimed, null)
  const old = byId(p, c.shell)
  const first = inspection(c, old, s)
  const similar = { ...old, size: s.size, kind: s.kind }
  assert.ok(inspection(c, similar, s) > first)
  assert.ok(inspection({ ...c, profile: 1 }, similar, s) < inspection({ ...c, profile: 2 }, similar, s))
  assert.ok(inspection({ ...c, previousShell: s.id }, similar, s) < first)
  assert.ok(inspection({ ...c, returning: true }, similar, s) < 2)
  act(p, { type: 'splash', x: c.x, z: c.z })
  assert.equal(c.notice, null)
})

function offer(style, index = 0) {
  const p = createPool()
  const c = p.crabs[index],
    old = byId(p, c.shell)
  const s = act(p, { type: 'offer', id: c.id, style })
  for (let i = 0; i < 1200 && !['decline', 'settle'].includes(c.state); i++) step(p)
  return { p, c, s, old }
}

test('two nearby vacancies are weighed before a single transfer, and an ebb can reverse the verdict', () => {
  for (const ebb of [false, true]) {
    const p = createPool(27), history = exchanges(p), c = p.crabs[0]
    const green = act(p, { type: 'place', id: c.id, x: -0.19, z: 1.52, style: 'light' })
    const ivory = byId(p, 'shell-4')
    while (p.tick < 500) history.advance()
    assert.equal(c.choice.id, green.id)
    assert.equal(c.target, ivory.id)
    assert.equal(green.claimed, null)
    assert.equal(green.owner, null)
    assert.equal(c.swaps, 0)
    const mass = c.choice.mass
    if (ebb) act(p, { type: 'tide', phase: 1 })
    while (!c.swaps && p.tick < 1700) {
      history.advance()
      if (c.choice) assert.equal(c.choice.mass, mass)
      assert.equal(p.shells.filter((s) => s.claimed === c.id).length, c.target ? 1 : 0)
    }
    const visits = p.events.filter((e) => e.crab === c.id && e.type === 'contact').map((e) => e.shell)
    assert.deepEqual(visits, ebb ? [green.id, ivory.id, green.id] : [green.id, ivory.id])
    assert.equal(c.swaps, 1)
    assert.equal(c.shell, ebb ? green.id : ivory.id)
    assert.equal(c.choice, null)
    const clip = history.open(c.id, false, null, {})
    assert.equal(history.kind(c.id), 'compare')
    assert.ok(clip.marks.some((m) => m.type === 'compare'))
    assert.equal(clip.marks.some((m) => m.type === 'revisit'), ebb)
    clip.seek(230 - clip.start)
    assert.equal(clip.pool.crabs[0].target, green.id)
    clip.seek(500 - clip.start)
    assert.equal(clip.pool.crabs[0].choice.id, green.id)
    clip.seek(Infinity)
    assert.equal(clip.pool.crabs[0].shell, c.shell)
  }
})

test('the cautious crab weighs twice, the quick one guards a contested lip and the smallest braces to lift', () => {
  const a = advanceSteps(createPool(), 403)
  const ivory = byId(a, a.crabs[0].target)
  const first = ivory.y
  advanceSteps(a, 31)
  const lowered = ivory.y
  assert.ok(ivory.roll > 0.11)
  advanceSteps(a, 31)
  assert.ok(lowered < first - 0.006 && ivory.y > lowered + 0.015)

  const b = createPool()
  const contested = act(b, { type: 'place', x: -1.46, z: -0.72, style: 'roomy' })
  advanceSteps(b, 130)
  assert.ok(b.crabs[1].guard > 0.8)
  assert.equal(b.crabs[0].guard, 0)
  assert.equal(contested.claimed, 'crab-1')
  assert.equal(contested.owner, null)
  advanceSteps(b, 35)
  assert.equal(contested.claimed, 'crab-2')
  assert.equal(contested.owner, null)

  const p = createPool(), c = p.crabs[2]
  const tower = act(p, { type: 'offer', id: c.id, style: 'heavy' })
  advanceSteps(p, 310)
  assert.ok(liftEffort(c, tower) > 0.95 && tower.roll < -0.15)
  const low = tower.y
  advanceSteps(p, 62)
  assert.ok(tower.y > low + 0.003)
  advanceSteps(p, 100)
  assert.equal(c.reason, 'heavy')
  assert.equal(tower.owner, null)
})

test('transfer timing varies without reversing the pivot or leaving a half-complete turn', () => {
  const p = createPool()
  const durations = p.crabs.map((c) => {
    const candidate = { kind: 3, size: 1.16 * c.size }
    c.wait = transferTime(c, candidate)
    let last = 0
    for (let i = 0; i <= 180; i++) {
      c.elapsed = i * STEP
      const t = transferProgress(c)
      assert.ok(t >= last && t <= 1)
      last = t
    }
    assert.equal(last, 1)
    return c.wait
  })
  assert.ok(durations[1] < durations[0] && durations[0] < durations[2])
})

test('a remembered fright belongs to the touched shell and sustained load fades at rest', () => {
  const p = advanceSteps(createPool(), 400)
  const c = p.crabs[0], s = byId(p, c.target), old = byId(p, c.shell)
  const first = c.wait
  act(p, { type: 'splash', x: c.x, z: c.z })
  assert.equal(c.fright.shell, s.id)
  assert.ok(inspection(c, old, s) < first)
  assert.equal(inspection(c, old, { ...s, id: 'other' }), first)
  advanceSteps(p, 2900)
  assert.equal(c.fright, null)

  const heavy = { size: c.size * 1.19, kind: 3, wear: 0 }
  const light = { size: c.size, kind: 4, wear: 0 }
  for (let i = 0; i < 1200; i++) weather(c, heavy, 1, 0, 0.012, STEP)
  const rested = { ...c, fatigue: 0 }
  assert.ok(cost(c, heavy) > cost(rested, heavy) + 0.08)
  assert.equal(cost(c, light), cost(rested, light))
  for (let i = 0; i < 2400; i++) weather(c, heavy, 1, 0, 0, STEP)
  assert.equal(c.fatigue, 0)
})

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

test('a familiar shell in deep water can be tried, kept or returned without a new offering', () => {
  function compare(size, phase) {
    const p = createPool(27)
    const c = p.crabs[0],
      s = p.shells[3],
      old = p.shells[0]
    Object.assign(old, { size, kind: 4 })
    s.lastVisit = { x: -1, z: 0, time: 0 }
    c.previousShell = s.id
    p.tick = (2 * PERIOD) / STEP
    p.phase = phase
    p.level = tideHeight(phase)
    p.nextBreak = Infinity
    const rec = exchanges(p)
    let tried = false
    for (let i = 0; i < 1300; i++) {
      rec.advance()
      if (c.state === 'trial') {
        assert.ok(c.comparing)
        assert.equal(s.owner, c.id)
        tried = true
      }
      if (c.state === 'settle' || c.state === 'decline') break
    }
    assert.equal(p.inputs.length, 0)
    return { c, s, old, rec, tried }
  }
  const low = compare(1.085, 0.94)
  assert.ok(!low.tried)
  assert.equal(low.c.state, 'decline')
  const keep = compare(1.11, 0.415)
  assert.ok(keep.tried)
  assert.equal(keep.c.state, 'settle')
  assert.equal(keep.c.shell, keep.s.id)
  const back = compare(1.085, 0.415)
  assert.ok(back.tried && back.c.returned)
  assert.equal(back.c.shell, back.old.id)
  const replay = back.rec.open(back.c.id)
  replay.seek(Infinity)
  assert.deepEqual(replay.pool.crabs[0], back.c)
})

test('the same light offering is worth carrying after walking over exposed sand', () => {
  function offerAt(tick) {
    const p = advanceSteps(createPool(27), tick)
    const c = p.crabs[0]
    assert.equal(c.shell, 'shell-4')
    const light = act(p, { type: 'offer', style: 'light', id: c.id })
    assert.ok(light)
    for (let i = 0; i < 850 && c.state !== 'settle' && c.state !== 'decline'; i++) step(p)
    return { c, light }
  }
  const early = offerAt(700)
  const low = offerAt(6670)
  assert.equal(early.light.size, low.light.size)
  assert.equal(early.c.reason, 'keep')
  assert.equal(early.light.owner, null)
  assert.equal(low.c.preference, 'sand')
  assert.equal(low.light.owner, low.c.id)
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
  let start,
    peak = 0,
    lean = 0
  for (let i = 0; i < 1250 && c.state !== 'settle'; i++) {
    history.advance()
    assert.equal(p.shells.filter((a) => a.owner === c.id).length, 1)
    if (c.state === 'trial' && !start) {
      assert.equal(s.owner, c.id)
      assert.equal(old.owner, null)
      assert.equal(act(p, { type: 'offer', id: c.id }), false)
      start = { x: c.x, z: c.z, tick: p.tick }
    }
    if (c.state === 'trial') {
      peak = Math.max(peak, c.strain)
      lean = Math.max(lean, Math.abs(s.roll))
    }
    if (c.returning && c.state === 'approach') assert.ok(Math.hypot(c.x - start.x, c.z - start.z) > 0.1)
  }
  assert.ok(c.returned)
  assert.ok(peak > 0.9 && lean > 0.16)
  assert.equal(c.strain, 0)
  assert.equal(old.owner, c.id)
  assert.equal(s.owner, null)
  assert.equal(s.claimed, null)
  const clip = history.open(c.id)
  clip.seek(start.tick - clip.start)
  assert.equal(clip.pool.crabs[0].state, 'trial')
  clip.seek(Infinity)
  assert.equal(clip.pool.crabs[0].shell, old.id)
  assert.equal(clip.pool.crabs[0].returned, true)
  assert.deepEqual(history.sequence(c.id), [c.id])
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

// Same sand patch and shells, with only the initial approach changed.
function meeting(a, b, size = 0.9) {
  const p = createPool()
  const [first, second] = p.crabs
  for (const [c, x] of [[first, a], [second, b]]) {
    const yaw = -Math.sign(x) * Math.PI / 2
    Object.assign(c, { x, z: 0, yaw, y: bed(x, 0), wait: 30 })
    const s = byId(p, c.shell)
    s.x = x - Math.sin(yaw) * s.size * 0.363
    Object.assign(s, { z: 0, yaw, y: bed(s.x, 0) + 0.32 * s.size })
  }
  const shell = p.shells[3]
  Object.assign(shell, {
    x: 0, z: 0, y: bed(0, 0) + 0.32 * size, size,
    offeredTo: first.id, kind: size > 1 ? 3 : 1,
  })
  first.wait = 0
  step(p)
  return { p, first, second, shell }
}

test('the waiting neighbour can take the unguarded first shell during the second inspection', () => {
  const { p, first, second, shell } = meeting(-1.14, 1.54, 0.938)
  Object.assign(shell, { offeredTo: null, kind: 4, placed: true, born: 0 })
  const next = act(p, { type: 'place', id: first.id, x: -1.35, z: 1.26, style: 'roomy' })
  advanceSteps(p, 465)
  assert.equal(first.choice.id, shell.id)
  assert.equal(shell.claimed, second.id)
  assert.equal(next.claimed, first.id)
  advanceSteps(p, 360)
  assert.equal(shell.owner, second.id)
  assert.equal(next.owner, first.id)
  assert.equal(first.swaps, 1)
  assert.equal(second.swaps, 1)
})

test('the nearer challenger can arrive first, but cannot dislodge braced claws', () => {
  for (const late of [true, false]) {
    const { p, first, second, shell } = late ? meeting(-1.14, 1.54) : meeting(-2.14, 1.04)
    assert.equal(shell.claimed, first.id)
    assert.equal(second.watching, shell.id)
    assert.equal(second.target, null)
    const from = distance(second, shell)
    let waited = 0
    for (let i = 0; i < 800; i++) {
      step(p)
      assert.ok(distance(first, second) > 0.98)
      assert.equal(p.crabs.filter((c) => c.target === shell.id).length, shell.claimed ? 1 : 0)
      if (first.state === 'inspect') {
        assert.equal(shell.claimed, first.id)
        assert.equal(second.state, 'watch')
        assert.ok(distance(second, shell) < from)
        waited++
      }
      if (second.state === 'settle') break
    }
    assert.equal(waited > 150, late)
    const contacts = p.events.filter((e) => e.type === 'contact' && e.shell === shell.id)
    assert.deepEqual(contacts.map((e) => e.crab), late ? [first.id, second.id] : [second.id])
    assert.equal(shell.owner, second.id)
    assert.equal(shell.claimed, null)
  }
})

test('a smaller follower tests the vacated home during a trial before the first can turn back', () => {
  const { p, first, second, shell } = meeting(-1.14, -2.68, 1.218)
  const old = byId(p, first.shell)
  assert.equal(second.watching, old.id)
  assert.equal(old.claimed, null)
  let overlap = 0
  for (let i = 0; i < 960; i++) {
    step(p)
    if (old.owner === first.id) assert.equal(old.claimed, null)
    if (first.state === 'trial' && second.state === 'inspect') {
      assert.equal(old.owner, null)
      assert.equal(old.claimed, second.id)
      overlap++
    }
  }
  assert.ok(overlap > 30)
  assert.ok(first.lostOld && !first.returned)
  assert.equal(shell.owner, first.id)
  assert.equal(old.owner, second.id)
  assert.equal(first.swaps, 1)
  assert.equal(second.swaps, 1)
})

test('an interrupted watcher gives up its interest without releasing the other crab’s shell', () => {
  const { p, first, second, shell } = meeting(-1.14, 1.54)
  advanceSteps(p, 92)
  act(p, { type: 'splash', x: second.x, z: second.z })
  assert.equal(second.state, 'hide')
  assert.equal(second.watching, null)
  assert.equal(second.rival, null)
  assert.equal(shell.claimed, first.id)
  assert.equal(first.state, 'inspect')
})
