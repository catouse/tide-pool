import test from 'node:test'
import assert from 'node:assert/strict'
import { MeshBasicMaterial, Vector3 } from 'three'
import { createCrabs } from '../src/scene/crabs.js'
import { createShells } from '../src/scene/shells.js'
import { createPool, step, byId, INSPECT, act } from '../src/sim/pool.js'
import { delta } from '../src/sim/math.js'

test('same-species shells keep their own glaze and physical notch through a detail change', () => {
  const p = createPool(),
    models = createShells({})
  const item = act(p, { type: 'offer', id: 'crab-1', style: 'chipped' })
  const check = () => {
    const whole = models.models.get('shell-1')
    const worn = models.models.get(item.id)
    assert.notEqual(whole.material.uniforms.phase.value, worn.material.uniforms.phase.value)
    const { columns, rim } = worn.geometry.userData
    const j = rim + Math.round(0.23 * columns)
    assert.ok(whole.geometry.attributes.position.getZ(j) - worn.geometry.attributes.position.getZ(j) > 0.07)
    return worn.material
  }
  models.update(p)
  const original = check()
  models.update(p, { position: new Vector3(0, 20, 0) })
  assert.equal(check(), original)
  models.update(p)
  assert.equal(check(), original)
})

test('both pincers stay on the turning shell lip without snapping across the mouth', () => {
  const p = createPool()
  const shells = createShells({})
  const basic = new MeshBasicMaterial()
  const crabs = createCrabs(p, { matte: basic, soft: basic, wet: basic, gloss: basic }, {})
  const last = new Map()
  const checked = new Set()
  for (let tick = 0; tick < 1823; tick++) {
    step(p)
    const c = p.crabs.find((c) => c.state === 'inspect')
    if (!c) continue
    const target = byId(p, c.target)
    shells.update(p)
    crabs.update(p, shells.models)
    const shell = shells.models.get(c.target)
    const { columns, rim } = shell.geometry.userData
    const crab = crabs.root.children[p.crabs.indexOf(c)]
    for (const side of [-1, 1]) {
      const hand = crab.getObjectByName(side < 0 ? 'major' : 'minor')
      const tip = hand.localToWorld(new Vector3(-0.078 * side, -0.005, 0.227))
      if (last.has(hand)) assert.ok(tip.distanceTo(last.get(hand)) < 0.055 * c.size, 'jump at ' + tick)
      last.set(hand, tip.clone())
      if (c.elapsed < 0.12 * INSPECT || c.elapsed > 0.88 * INSPECT) continue
      if (Math.abs(delta(c.yaw + Math.PI, target.yaw)) > 0.64) continue
      shell.worldToLocal(tip)
      let nearest = Infinity
      const v = new Vector3()
      for (let i = 0; i < columns; i++) {
        v.fromBufferAttribute(shell.geometry.attributes.position, rim + i)
        nearest = Math.min(nearest, tip.distanceTo(v))
      }
      assert.ok(nearest < 0.021, 'missed lip at ' + tick)
      checked.add(hand)
    }
  }
  assert.equal(checked.size, 4)
})
