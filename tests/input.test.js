import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { bindInput } from '../src/ui/input.js'
import { createPool } from '../src/sim/pool.js'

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
    observer: { enabled: false },
    lens: { canvas, pick: () => picked, point: (x) => new Vector3(x * 0.01, 0, -0.85) },
  }
  const ui = {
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
  for (const key of ['paused', 'replay']) {
    player[key] = true
    fire('pointerdown', 1200)
    draw(1600)
    assert.ok(!player.press)
    fire('pointercancel', 1610)
    player[key] = false
  }
  fire('pointerdown', 1800)
  draw(2200)
  fire('pointerdown', 2250, 50, 2)
  assert.ok(!player.press)
  events.blur()
  draw(2600)
  assert.ok(!player.press)
  assert.equal(player.pool.inputs.length, 1)
})
