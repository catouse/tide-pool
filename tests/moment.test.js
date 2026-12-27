import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { Lens } from '../src/scene/lens.js'
import { createFrame } from '../src/sim/frame.js'
import { MAX_STEP, momentLink, readMoment, restoreMoment } from '../src/sim/moment.js'
import { act, byId, createPool, step, STEP } from '../src/sim/pool.js'
import { exchanges } from '../src/sim/replay.js'

const base = 'https://example.org/pool/?stats&observe#unrelated'
const canvas = (width = 1280, height = 720) => ({ getBoundingClientRect: () => ({ width, height }) })
const state = ({ random, inputs, ...world }) => world
function camera(frame, id, screen = canvas()) {
  const lens = new Lens(frame.view, screen)
  lens.select(id)
  lens.update(0, true)
  return lens
}

async function openLink({ href }) {
  const url = new URL(href), params = url.searchParams
  assert.equal(url.origin + url.pathname, 'https://example.org/pool/')
  assert.ok(params.has('pause') && !params.has('stats') && !params.has('observe'))
  const pool = createPool(Number(params.get('seed')))
  const history = exchanges(pool), end = Number(params.get('step'))
  const decoded = readMoment(url.hash, end)
  assert.ok(decoded && !decoded.invalid)
  const result = await restoreMoment(pool, history, end, decoded)
  assert.ok(!result.invalid)
  const frame = result.frame ?? createFrame(pool)
  const lens = camera(frame, params.get('follow'))
  lens.restore(decoded.view)
  return { pool, history, lens, frame }
}

test('share all seven kinds of input, including a paused last drop and a sub-frame manual view', async () => {
  const pool = createPool(27), frame = createFrame(pool)
  const events = [
    [0, { type: 'place', x: -1.46, z: -0.72, style: 'roomy', id: null }],
    [13, { type: 'stroke', x: 0.34712046481435, z: 0.4521881, dx: 0.3765, dz: 0.11 }],
    [13, { type: 'feed', x: 0.25, z: -0.91, sunk: false }],
    [13, { type: 'feed', x: 0.2, z: -1.14, sunk: false, y: -0.22152 }],
    [13, { type: 'splash', x: -2, z: -2 }],
    [20, { type: 'wave' }],
    [28, { type: 'tide', direction: -1 }],
    [30, { type: 'tide', phase: 0.325 }],
    [98, { type: 'offer', id: 'crab-3' }],
  ]
  for (const [tick, event] of events) {
    while (pool.tick < tick) {
      frame.capture()
      step(pool)
    }
    assert.ok(act(pool, event))
  }
  frame.sample(0.385)
  const lens = camera(frame, 'crab-1')
  lens.orbit(14.31, 0.203)
  lens.zoom(-0.157)
  lens.update(0.04)
  const restored = await openLink(momentLink(base, { pool, lens, frame }, pool.inputs))
  assert.deepEqual(state(restored.pool), state(pool))
  assert.equal(restored.pool.inputs.length, events.length)
  assert.equal(restored.frame.fraction, frame.fraction)
  assert.equal(restored.frame.view.time, frame.view.time)
  assert.equal(restored.frame.view.fish[0].x, frame.view.fish[0].x)
  assert.equal(restored.lens.follow, 'crab-1')
  assert.equal(restored.lens.update(STEP), false)
  assert.ok(restored.lens.camera.position.distanceTo(lens.camera.position) < 1e-10)
  restored.lens.orbit(0.3, 0.1)
  assert.ok(restored.lens.update(STEP))
  for (let i = 0; i < 350; i++) {
    step(pool)
    restored.history.advance()
  }
  assert.deepEqual(state(restored.pool), state(pool))
})

test('a step-zero gift and panned camera survive sharing before the clock starts', async () => {
  const pool = createPool(103)
  assert.ok(act(pool, { type: 'offer', style: 'heavy', id: 'crab-1' }))
  const frame = createFrame(pool), lens = camera(frame)
  lens.pan(0.08, 0.13)
  lens.zoom(-0.43)
  lens.update(0, true)
  const restored = await openLink(momentLink(base, { pool, lens, frame }, pool.inputs))
  assert.deepEqual(state(restored.pool), state(pool))
  assert.deepEqual(restored.lens.snapshot(), lens.snapshot())
  assert.equal(restored.pool.shells.at(-1).falling, true)
})

test('sharing a rewound contest includes only played inputs and refits the pair for a portrait screen', async () => {
  const pool = createPool(), history = exchanges(pool)
  assert.ok(act(pool, { type: 'place', x: -1.46, z: -0.72, style: 'roomy' }))
  while (pool.tick < 980) history.advance()
  assert.ok(act(pool, { type: 'splash', x: 1, z: 1 }))
  const replay = history.open('crab-2', false, null, {})
  replay.seek(Infinity)
  replay.seek(185 - replay.start)
  assert.equal(replay.consumed, 1)
  const frame = createFrame(replay.pool), lens = camera(frame, replay.subject)
  const restored = await openLink(momentLink(base, { pool: replay.pool, frame, lens, replay }, pool.inputs))
  assert.equal(restored.pool.inputs.length, 1)
  assert.deepEqual(state(restored.pool), state(replay.pool))
  const portrait = camera(restored.frame, replay.subject, canvas(390, 844))
  portrait.restore(lens.snapshot())
  const c = byId(restored.pool, replay.subject)
  for (const subject of [c, byId(restored.pool, c.shell), byId(restored.pool, c.target)]) {
    const point = new Vector3().copy(subject).project(portrait.camera)
    assert.ok(Math.abs(point.x) < 0.93 && Math.abs(point.y) < 0.93)
  }
  replay.seek(0)
  assert.equal(replay.consumed, 0)
  replay.next()
  assert.equal(replay.consumed, 1)
})

test('retry links include the consumed prefix exactly once and replace unplayed same-tick actions', async () => {
  const pool = createPool(), history = exchanges(pool)
  act(pool, { type: 'place', x: -1.46, z: -0.72, style: 'roomy' })
  while (pool.tick < 185) history.advance()
  act(pool, { type: 'feed', x: 0.16, z: -0.8, sunk: true })
  while (pool.tick < 970) history.advance()
  const viewer = history.open('crab-2', false, null, {})
  viewer.seek(Infinity)
  viewer.seek(185 - viewer.start)
  const branch = viewer.pool, retry = viewer.takeOver()
  assert.deepEqual(branch.inputs, pool.inputs.slice(0, 1))
  assert.notEqual(branch.inputs[0], pool.inputs[0])
  const c = branch.crabs[1]
  act(branch, { type: 'splash', x: c.x, z: c.z })
  act(branch, { type: 'wave' })
  while (branch.tick < 490) retry.advance()
  const frame = createFrame(branch), lens = camera(frame, viewer.subject)
  const restored = await openLink(momentLink(base, { pool: branch, frame, lens }, branch.inputs))
  assert.deepEqual(restored.pool.inputs.map((e) => e.type), ['place', 'splash', 'wave'])
  assert.deepEqual(state(restored.pool), state(branch))
  assert.deepEqual(pool.inputs.map((e) => e.type), ['place', 'feed'])
})

test('invalid, reordered, oversized and impossible actions never masquerade as a restored moment', async () => {
  const pool = createPool(), frame = createFrame(pool), lens = camera(frame)
  const encode = (rows, view = lens.snapshot()) => '#t1.' + btoa(JSON.stringify([1, view, rows]))
  assert.equal(readMoment('#chapter', 0), null)
  for (const hash of [
    '#t1.truncated', '#t1.' + 'a'.repeat(17000), encode([], []),
    encode([[1, 'wave'], [0, 'splash', 0, 0]]), encode([[2, 'wave']]),
    encode([[0, '__proto__']]), encode([[0, 'wave', 1]]), encode([[0, 'feed', 0, 1, 'false']]),
    encode([[0, 'feed', 0, 1, false, 7]]), encode([[0, 'feed', 0, 1, true, 0.2]]),
    encode([[0, 'stroke', 0, null, 1, 1]]), encode([[0, 'splash', 0, 100]]),
    encode([[0, 'tide', 0.11, 1]]), encode([[0, 'tide', 1.1, null]]),
    encode([[0, 'place', 0, 0, 'constructor', null]]), encode([[0, 'offer', 'fish-1', 'light']]),
  ]) assert.equal(readMoment(hash, 1).invalid, true)
  const failed = readMoment(encode([[0, 'place', 24, 24, 'light', null]]), 0)
  assert.ok((await restoreMoment(pool, exchanges(pool), 0, failed)).invalid)
  const many = Array(1200).fill({ type: 'splash', tick: 0, x: 1, z: 1 })
  assert.ok(momentLink(base, { pool, frame, lens }, many).error)
  pool.tick = MAX_STEP + 1
  assert.ok(momentLink(base, { pool, frame, lens }, []).error)
})
