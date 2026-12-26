import test from 'node:test'
import assert from 'node:assert/strict'
import { MeshBasicMaterial, Vector3 } from 'three'
import { createCrabs } from '../src/scene/crabs.js'
import { createShells } from '../src/scene/shells.js'
import { createPool, step, byId, INSPECT } from '../src/sim/pool.js'
import { delta } from '../src/sim/math.js'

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
