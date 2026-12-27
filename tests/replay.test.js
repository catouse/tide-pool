import assert from 'node:assert/strict'
import test from 'node:test'
import { act, createPool, PERIOD, STEP } from '../src/sim/pool.js'
import { exchanges } from '../src/sim/replay.js'
import { transferProgress } from '../src/sim/choice.js'

const state = ({ inputs, random, ...world }) => world

test('a near tap follows the part of the body still in reach of shelter, including on rewind', () => {
  for (const at of [540, 541, 564, 602, 676]) {
    const pool = createPool(), history = exchanges(pool), c = pool.crabs[0]
    while (pool.tick < at) history.advance()
    const old = c.shell, next = c.target
    const progress = transferProgress(c)
    act(pool, { type: 'splash', x: c.x + 0.22, z: c.z })
    const frames = new Map()
    while (pool.tick < 743) {
      history.advance()
      if (pool.tick === at + 6 || pool.tick === 719) frames.set(pool.tick, structuredClone(state(pool)))
      if (at === 602 && pool.tick <= at + 10) {
        assert.equal(transferProgress(c), progress)
        assert.equal(c.shell, old)
      }
      if (at === 564 && pool.tick === at + 6) {
        assert.ok(transferProgress(c) < progress && transferProgress(c) > 0)
        assert.equal(pool.shells.find((s) => s.id === next).claimed, c.id)
      }
    }
    const retreat = at < 600
    assert.equal(c.shell, retreat ? old : next)
    assert.equal(c.swaps, retreat ? 0 : 1)
    assert.equal(pool.shells.filter((s) => s.owner === c.id).length, 1)
    assert.equal(pool.shells.find((s) => s.id === next).claimed, null)
    if (at === 602) assert.ok(pool.events.find((e) => e.type === 'swap').tick < 689 && c.tuck < 0.5)
    if (at === 676) assert.ok(c.tuck > 0.98 && c.coverUntil > pool.time)
    const clip = history.open(retreat ? history.incident(c.id).id : c.id, false, null, {})
    assert.ok(clip.marks.some((e) => e.tick === at && e.type === 'startle'))
    for (const tick of [719, at + 6, 719]) {
      clip.seek(tick - clip.start)
      assert.deepEqual(state(clip.pool), frames.get(tick))
    }
  }
})

test('concurrent decisions offer the other view only after it ends, independently of a relay', () => {
  const p = createPool()
  const history = exchanges(p)
  while (p.tick < 8448) history.advance()
  const overlap = structuredClone(state(p))
  while (p.tick < 8556) history.advance()
  assert.equal(history.open('shell-7').also, null)
  while (p.tick < 8564) history.advance()
  const before = structuredClone(state(p))
  const third = history.open('crab-3')
  assert.deepEqual(third.also, { id: 'shell-7', subject: 'crab-1' })
  const first = history.open(third.also.id)
  assert.deepEqual(first.also, { id: 'crab-3', subject: 'crab-3' })
  assert.equal(first.end + 8, third.end)
  assert.equal(history.open('crab-1', true, 'crab-2').also, null)
  assert.deepEqual(history.sequence('crab-3'), ['crab-3'])
  third.seek(Infinity)
  first.seek(Infinity)
  first.seek(8430 - first.start)
  third.seek(8430 - third.start)
  assert.deepEqual(state(first.pool), state(third.pool))
  const viewer = history.open('crab-3', false, null, {})
  const timeline = viewer.pool
  assert.ok(viewer.start < Math.min(first.start, third.start))
  for (const tick of [8448, viewer.end, viewer.start, 8448]) {
    viewer.seek(tick - viewer.start)
    if (tick === 8448) assert.deepEqual(state(timeline), overlap)
    assert.equal(viewer.switchView(), 'crab-1')
    assert.equal(viewer.kind, 'decline')
    assert.equal(viewer.pool, timeline)
    assert.equal(viewer.pool.tick, tick)
    assert.equal(viewer.switchView(), 'crab-3')
    assert.equal(viewer.kind, 'exchange')
    assert.equal(viewer.pool.tick, tick)
  }
  assert.deepEqual(state(p), before)
  while (p.tick < 22600) history.advance()
  assert.equal(history.open('crab-2').also, null)
  assert.deepEqual(history.sequence('crab-2'), ['shell-8', 'crab-2'])
})

test('replaying, rewinding and scrubbing reproduce tide, splash and shell inputs without touching the live pool', () => {
  const p = createPool()
  const recorder = exchanges(p)
  const frames = new Map()
  while (!p.crabs[0].swaps && p.tick < 750) {
    if (p.tick === 376) {
      act(p, { type: 'tide', phase: 0.49 })
      act(p, { type: 'splash', x: -2, z: -2 })
    }
    if (p.tick === 496) assert.ok(act(p, { type: 'offer', id: 'crab-3' }))
    recorder.advance()
    if ([324, 411, 497, 610, 689].includes(p.tick)) frames.set(p.tick, structuredClone(state(p)))
  }
  assert.equal(p.crabs[0].swaps, 1)
  const clip = recorder.open('crab-1')
  assert.equal(clip.start, 324)
  assert.equal(clip.end, 689)
  const live = JSON.stringify(p)
  const random = p.random.copy()
  for (const tick of [411, 497, 689, 324, 610, 411, 689]) {
    clip.seek(tick - clip.start)
    assert.deepEqual(state(clip.pool), frames.get(tick))
  }
  clip.next()
  assert.equal(clip.pool.tick, clip.end)
  assert.equal(JSON.stringify(p), live)
  assert.equal(p.random(), random())
})

test('an interrupted inspection has its own replay, separate from successful exchanges', () => {
  const p = createPool()
  const recorder = exchanges(p)
  for (let i = 0; i < 340; i++) recorder.advance()
  const c = p.crabs[0]
  act(p, { type: 'splash', x: c.x, z: c.z })
  recorder.advance()
  const alarm = structuredClone(state(p))
  for (let i = 0; i < 279; i++) recorder.advance()
  assert.equal(recorder.open(c.id), null)
  const caught = recorder.incident(c.id)
  assert.equal(caught.kind, 'alarm')
  const interrupted = recorder.open(caught.id, false, null, {})
  assert.ok(interrupted.start < 324 && interrupted.end > 500)
  interrupted.seek(Infinity)
  interrupted.seek(341 - interrupted.start)
  assert.deepEqual(state(interrupted.pool), alarm)
  assert.equal(interrupted.pool.crabs[0].state, 'hide')
  assert.equal(interrupted.consumed, 1)
  for (let i = 0; i < 3500; i++) recorder.advance()
  assert.equal(recorder.incident(c.id), null)
  for (const crab of p.crabs.slice(0, 2)) {
    const clip = recorder.open(crab.id)
    assert.ok(clip)
    assert.ok(clip.start > 340)
    clip.seek(Infinity)
    const subject = clip.pool.crabs.find((item) => item.id === crab.id)
    assert.equal(subject.state, 'settle')
    assert.equal(subject.shell, crab.shell)
    clip.seek(-1)
    assert.equal(clip.pool.tick, clip.start)
    assert.notEqual(recorder.open(crab.id).pool, clip.pool)
  }
})

test('watching never takes ownership and the relay follows physical shell IDs', () => {
  const pool = createPool(27),
    rec = exchanges(pool)
  const [first, second, third] = pool.crabs
  while (pool.tick < 600) rec.advance()
  assert.deepEqual(rec.sequence(first.id), [])
  assert.equal(second.watching, first.shell)
  assert.equal(second.target, null)
  assert.equal(pool.shells[0].owner, first.id)
  while (pool.tick < 710) rec.advance()
  assert.deepEqual(rec.relay(first.id), [first.id])
  while (pool.tick < 2400) rec.advance()
  assert.deepEqual(rec.relay(second.id), [first.id, second.id])
  while (pool.tick < 11000) rec.advance()
  for (const c of pool.crabs) assert.deepEqual(rec.relay(c.id), [first.id, second.id, third.id])
  const a = rec.open(first.id),
    b = rec.open(second.id)
  assert.deepEqual(rec.sequence(second.id), [second.id])
  a.seek(Infinity)
  assert.equal(a.pool.crabs[0].previousShell, b.pool.crabs[1].target)
  assert.equal(pool.tick, 11000)
  const refusal = rec.open('shell-7')
  assert.equal(refusal.subject, first.id)
  assert.ok(refusal.declined)
  refusal.seek(Infinity)
  assert.equal(refusal.pool.crabs[0].state, 'decline')
  assert.equal(rec.open(first.id).end, a.end)
  // A later wave brings the next candidate. Its route depends on the school
  // and on where the crab went for food during the night.
  while (second.swaps < 2 && pool.tick < (3 * PERIOD) / STEP) rec.advance()
  assert.equal(second.swaps, 2)
  assert.equal(second.state, 'trial')
  assert.equal(rec.open(second.id).end, b.end)
  while (second.state === 'trial' && pool.tick < (3 * PERIOD) / STEP) rec.advance()
  const liveTick = pool.tick
  assert.equal(second.state, 'settle')
  assert.equal(rec.open(second.id).end, liveTick)
  assert.ok(liveTick > b.end)
  const selected = rec.sequence(second.id)
  assert.deepEqual(selected, [second.shell, second.id])
  const declined = rec.open(selected[0], false, selected[1])
  assert.equal(declined.subject, first.id)
  assert.equal(declined.pool.crabs[0].target, rec.open(second.id).pool.crabs[1].target)
  declined.seek(Infinity)
  assert.equal(declined.pool.crabs[0].reason, 'tight')
  assert.equal(declined.pool.crabs[0].state, 'decline')
  assert.ok(declined.pool.crabs[0].elapsed > 1)
  assert.ok(declined.end < rec.open(second.id).start)
  assert.equal(declined.relay, false)
  assert.deepEqual(rec.relay(second.id), [first.id, second.id, third.id])
  const archived = rec.open(second.id, true)
  assert.equal(archived.start, b.start)
  archived.seek(Infinity)
  assert.equal(archived.pool.crabs[1].previousShell, rec.open(third.id, true).pool.crabs[2].target)
  assert.equal(pool.tick, liveTick)
})

test('a cut keeps real input after a handoff without changing the standalone clip', () => {
  const pool = createPool(27)
  const rec = exchanges(pool)
  const [a, b] = pool.crabs
  while (pool.tick < 730) rec.advance()
  act(pool, { type: 'splash', x: 0.4, z: 0.5 })
  while (pool.tick < 779) rec.advance()
  const expected = structuredClone(state(pool))
  while (pool.tick < 2400) rec.advance()
  const tail = rec.open(a.id, true, b.id)
  assert.ok(tail.relay)
  assert.equal(rec.open(a.id).end, 689)
  for (let i = 0; i < 2; i++) {
    tail.seek(0)
    tail.seek(Infinity)
    assert.deepEqual(state(tail.pool), expected)
  }
  assert.equal(pool.tick, 2400)
})

test('a contested shell can be revisited from either animal with the same approach and trial', () => {
  const pool = createPool(), history = exchanges(pool)
  const shell = act(pool, { type: 'place', x: -1.46, z: -0.72, style: 'roomy' })
  const frames = new Map()
  while (pool.tick < 980) {
    history.advance()
    if ([100, 165, 185, 527, 688, 740].includes(pool.tick)) frames.set(pool.tick, structuredClone(state(pool)))
  }
  const other = history.incident('crab-1')
  assert.equal(other.kind, 'contest')
  assert.equal(history.kind('crab-2'), 'contest')
  const winner = history.open('crab-2', false, null, {})
  const rival = history.open(other.id, false, null, {})
  assert.equal(rival.subject, 'crab-1')
  assert.equal(winner.subject, 'crab-2')
  assert.equal(winner.start, rival.start)
  assert.equal(winner.end, rival.end)
  assert.ok(winner.end > 740)
  assert.equal(rival.also.subject, winner.subject)
  for (const tick of [185, 688, 100, 740, 527, 165]) {
    for (const clip of [winner, rival]) {
      clip.seek(tick - clip.start)
      clip.switchView()
      assert.deepEqual(state(clip.pool), frames.get(tick))
    }
  }
  winner.seek(Infinity)
  assert.equal(winner.pool.crabs[1].shell, shell.id)
  assert.equal(shell.owner, 'crab-2')
  assert.equal(pool.tick, 980)
})

test('returning to the original shell keeps both transfers and the intervening trial in one clip', () => {
  const pool = createPool(), history = exchanges(pool)
  const original = pool.crabs[0].shell
  const gift = act(pool, { type: 'offer', id: 'crab-1', style: 'heavy' })
  while (pool.tick < 1250) history.advance()
  const clip = history.open('crab-1', false, null, {})
  assert.equal(clip.kind, 'return')
  assert.deepEqual(clip.marks.filter((e) => ['turn', 'try', 'return'].includes(e.type)).map((e) => e.type),
    ['turn', 'try', 'turn', 'return'])
  for (const mark of clip.marks) {
    clip.seek(mark.tick - clip.start)
    assert.ok(clip.pool.events.some((e) => e.tick === mark.tick && e.type === mark.type))
  }
  clip.seek(0)
  const changes = [original]
  while (clip.pool.tick < clip.end) {
    clip.next()
    const c = clip.pool.crabs[0]
    if (c.shell !== changes.at(-1)) changes.push(c.shell)
  }
  assert.deepEqual(changes, [original, gift.id, original])
  assert.ok(clip.pool.crabs[0].returned)
  assert.ok(clip.end > history.open('crab-1').end)
})

test('a paused contest can change hands without rewriting the original or revealing a future winner', () => {
  const pool = createPool(51), history = exchanges(pool)
  while (pool.tick < 24150) history.advance()
  const before = structuredClone(state(pool))
  const viewer = history.open('crab-2', false, null, {})
  viewer.seek(Infinity)
  viewer.seek(23667 - viewer.start)
  assert.equal(viewer.switchView(), 'crab-1')
  const retry = viewer.takeOver(), other = viewer.pool
  assert.deepEqual(state(viewer.originalAt(other.tick)), state(other))
  assert.ok(!retry.has('crab-2'))
  assert.equal(retry.kind('shell-7'), 'decline')
  assert.equal(other.crabs[1].state, 'watch')
  act(other, { type: 'splash', x: -1.75, z: -0.7 })
  while (other.tick < pool.tick) retry.advance()
  assert.equal(other.crabs[0].reason, 'tight')
  assert.equal(other.crabs[0].declined, 'shell-8')
  const changed = structuredClone(state(other))
  assert.deepEqual(state(viewer.originalAt(other.tick + 600)), before)
  const earlier = viewer.originalAt(23667)
  assert.equal(earlier.tick, 23667)
  assert.equal(earlier.crabs[1].state, 'watch')
  assert.deepEqual(state(other), changed)
  assert.ok(other.events.some((e) => e.type === 'startle' && e.crab === 'crab-2'))
  const again = retry.open('shell-8', false, null, {})
  assert.ok(again.start < 23667 && again.declined)
  again.seek(Infinity)
  assert.deepEqual(state(again.pool), state(other))
  assert.equal(pool.crabs[1].shell, 'shell-8')
  assert.deepEqual(state(pool), before)
  assert.equal(pool.inputs.length, 0)
  const original = history.open('crab-2', false, null, {})
  original.seek(Infinity)
  assert.deepEqual(state(original.pool), before)
})

test('taking over during a trial keeps the first turn, trial walk and return in its new replay', () => {
  const pool = createPool(), history = exchanges(pool)
  act(pool, { type: 'offer', id: 'crab-1', style: 'heavy' })
  while (pool.tick < 1250) history.advance()
  const viewer = history.open('crab-1', false, null, {})
  while (viewer.pool.crabs[0].state !== 'trial' && viewer.pool.tick < viewer.end) viewer.next()
  assert.equal(viewer.pool.crabs[0].state, 'trial')
  const retry = viewer.takeOver()
  assert.equal(retry.has('crab-1'), false)
  while (viewer.pool.tick < pool.tick) retry.advance()
  assert.deepEqual(state(viewer.pool), state(pool))
  const second = retry.open('crab-1', false, null, {})
  assert.equal(second.kind, 'return')
  assert.equal(second.start, viewer.start)
  second.seek(Infinity)
  const original = history.open('crab-1', false, null, {})
  original.seek(Infinity)
  assert.deepEqual(state(second.pool), state(original.pool))
})
