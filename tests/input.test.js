import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { bindInput } from '../src/ui/input.js'
import { act, advanceSteps, byId, createPool } from '../src/sim/pool.js'
import { bite, feed, peck } from '../src/sim/food.js'
import { exchanges } from '../src/sim/replay.js'
import { continuation, snapToMark } from '../src/ui/moments.js'

test('the activity strip follows only the torn tip from the selected blade or fish', () => {
  const p = createPool(), history = exchanges(p)
  const blade = feed(p, -0.6, -0.3)
  const [fish, other] = p.fish
  fish.yaw = blade.yaw + Math.PI / 2
  Object.assign(other, { x: blade.x, y: blade.y, z: blade.z, chasing: blade.id })
  peck(p, blade, fish)
  const tip = byId(p, blade.fragment)
  for (const focus of [undefined, blade, fish]) assert.equal(continuation(p, focus, history, 1).id, tip.id)
  for (const focus of [tip, other, p.crabs[0]]) assert.equal(continuation(p, focus, history, 1), undefined)
  tip.heldBy = p.crabs[0].id
  assert.equal(continuation(p, fish, history, 1), undefined)
  bite(p, tip, 'crab', tip.heldBy)
  assert.equal(feed(p, -0.6, -0.3), tip)
  assert.equal(continuation(p, blade, history, 1), undefined)
})

test('a wave offers a rolling vacancy only until it is claimed or the water recedes', () => {
  const p = createPool(), history = exchanges(p)
  p.phase = 0.002
  act(p, { type: 'wave' })
  advanceSteps(p, 100)
  assert.equal(continuation(p, null, history, 1), undefined)
  advanceSteps(p, 115)
  const trace = continuation(p, null, history, 1)
  assert.equal(trace.label, '跟随空壳')
  const s = byId(p, trace.id)
  assert.ok(s.rock.run > 0.05 && !s.owner)
  s.claimed = 'crab-1'
  assert.equal(continuation(p, null, history, 1), undefined)
  s.claimed = null
  advanceSteps(p, 250)
  assert.equal(continuation(p, null, history, 1), undefined)
})

test('a recent swap leads straight to its recording from the panorama and expires', () => {
  const p = createPool(), history = exchanges(p)
  while (p.tick < 700) history.advance()
  const lead = continuation(p, null, history, 1)
  assert.ok(lead.review && lead.text.includes('01 号'))
  assert.equal(history.open(lead.id).subject, 'crab-1')
  assert.equal(continuation(p, p.crabs[1], history, 1), undefined)
  while (p.tick < 1000) history.advance()
  assert.equal(continuation(p, null, history, 1), undefined)
})

test('a compact timeline snaps to the closest real marker without swallowing the ends or distant ticks', () => {
  const replay = { start: 130, end: 900, marks: [129, 137, 431, 450, 870, 901].map((tick) => ({ tick })) }
  for (const [at, expected] of [[0, 0], [5, 7], [309, 301], [313, 320], [348, 348], [762, 762], [770, 770]])
    assert.equal(snapToMark(replay, at, 203), expected)
  assert.equal(snapToMark(replay, 309, 800), 309)
  assert.equal(snapToMark(replay, 309, 0), 309)
})

test('holding the water shows a reversible dimple and records only a real sweep', (t) => {
  const events = {}
  const listen = (type, fn) => (events[type] = fn)
  const canvas = { addEventListener: listen, style: {}, focus() {}, setPointerCapture() {} }
  const prior = globalThis.window
  globalThis.window = { addEventListener: listen }
  t.after(() => {
    if (prior) globalThis.window = prior
    else delete globalThis.window
  })
  let picked = null
  const player = {
    pool: createPool(),
    redraws: 0,
    invalidate() { this.redraws++ },
    observer: { enabled: false },
    lens: { canvas, pick: () => picked, point: (x) => new Vector3(x * 0.01, 0, -0.85) },
  }
  const ui = {
    inform(message) { this.message = message },
    close() {},
    hover() {},
    restore() {},
    select(id) {
      this.chosen = id
    },
  }
  const draw = bindInput(player, ui)
  const fire = (type, timeStamp, clientX = 0, pointerId = 1) =>
    events[type]({
      type,
      timeStamp,
      clientX,
      clientY: 0,
      pointerType: 'touch',
      pointerId,
      button: 0,
      preventDefault() {},
    })

  fire('pointerdown', 0)
  draw(270)
  assert.ok(!player.press)
  draw(400)
  assert.ok(player.press.age > 0)
  fire('pointerup', 402)
  assert.ok(!player.press && !player.pool.inputs.length)
  picked = { id: 'kelp-3' }
  fire('pointerdown', 500)
  fire('pointerup', 540)
  assert.equal(ui.chosen, 'kelp-3')
  fire('pointerdown', 600)
  draw(1000)
  assert.ok(player.press)
  fire('pointermove', 1020, 22)
  fire('pointerup', 1040, 22)
  assert.equal(player.press, null)
  assert.deepEqual(
    player.pool.inputs.map((e) => e.type),
    ['stroke'],
  )
  player.paused = true
  fire('pointerdown', 1200)
  draw(1600)
  draw(1607)
  assert.ok(player.press)
  assert.equal(player.redraws, 1)
  fire('pointercancel', 1610)
  assert.ok(!player.press)
  assert.equal(player.redraws, 2)
  player.paused = false
  fire('pointerdown', 1800)
  draw(2200)
  fire('pointerdown', 2250, 50, 2)
  assert.ok(!player.press)
  events.blur()
  draw(2600)
  assert.ok(!player.press)
  assert.equal(player.pool.inputs.length, 1)

  let aim = null
  ui.placing = true
  ui.preview = () => {}
  ui.placeAt = (at) => { aim = at }
  fire('pointerdown', 2700, 22)
  draw(3200)
  assert.ok(!player.press)
  fire('pointercancel', 3210, 22)
  assert.equal(aim, null)
  player.paused = true
  fire('pointerdown', 3300, 25)
  fire('pointerup', 3350, 25)
  assert.deepEqual(aim, { x: 25, y: 0 })
  assert.equal(player.pool.inputs.length, 1)

  ui.placing = false
  picked = null
  fire('pointerdown', 3500)
  fire('pointerup', 3590)
  assert.match(ui.message, /已点水/)
  fire('pointerdown', 3600)
  draw(3980)
  fire('pointermove', 4010, 25)
  fire('pointerup', 4020, 25)
  assert.match(ui.message, /已拨水/)
  assert.deepEqual(player.pool.inputs.map((e) => e.type), ['stroke', 'splash', 'stroke'])
  assert.equal(player.pool.tick, 0)

  player.replay = true
  fire('pointerdown', 4200)
  draw(4600)
  assert.ok(!player.press)
  fire('pointerup', 4610)
  assert.equal(player.pool.inputs.length, 3)
})
