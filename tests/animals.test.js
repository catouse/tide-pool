import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4, MeshBasicMaterial, Vector3 } from 'three'
import { createAnimals } from '../src/scene/animals.js'
import { createFrame } from '../src/sim/frame.js'
import { mix, smooth } from '../src/sim/math.js'
import { act, advanceSteps, byId, createPool, step } from '../src/sim/pool.js'

function inhabitants(pool) {
  const wet = new MeshBasicMaterial()
  const fish = new MeshBasicMaterial()
  fish.uniforms = { beats: { value: [] }, banks: { value: [] } }
  const basalt = { uniforms: { grazed: {} } }
  return createAnimals(pool, { wet, basalt, fish, anemone: wet })
}

test('the moving crown closes on the actual drifting leaf and releases it on a splash', () => {
  const p = advanceSteps(createPool(), 2846)
  const a = p.anemones[0]
  const animals = inhabitants(p)
  const group = animals.root.children.find((mesh) => mesh.geometry?.attributes.strike)
  const { armTip, position, strike } = group.geometry.attributes
  assert.equal(armTip.count, position.count)
  const matrix = new Matrix4()
  for (let i = 0; i < 64; i++) {
    animals.update(p)
    const leaf = byId(p, a.meal)
    assert.equal(leaf.heldBy, a.id)
    group.getMatrixAt(0, matrix)
    const t = smooth(0.06, 1.36, strike.getW(0))
    const target = new Vector3().fromBufferAttribute(strike, 0)
      .lerp(new Vector3(0, 0.57, 0), t).applyMatrix4(matrix)
    assert.ok(target.distanceTo(leaf) < 0.00001)
    step(p)
  }
  const leaf = byId(p, a.meal)
  act(p, { type: 'splash', x: a.x, z: a.z })
  step(p)
  animals.update(p)
  assert.equal(leaf.heldBy, null)
  assert.equal(strike.getW(0), -1)
})

test('flank roll follows both turns, interpolates with the tail and stays bounded', () => {
  const p = createPool()
  const frame = createFrame(p), animals = inhabitants(p)
  const fish = animals.root.children.find((m) => m.material?.uniforms?.banks)
  let left = 0, right = 0
  for (let i = 0; i < 240; i++) {
    const before = p.fish.map((f) => f.bank)
    frame.capture()
    step(p)
    frame.sample(0.25)
    animals.update(frame.view)
    p.fish.forEach((f, j) => {
      assert.ok(Math.abs(f.bank) <= 0.47)
      assert.equal(fish.material.uniforms.banks.value[j], mix(before[j], f.bank, 0.25))
      left = Math.min(left, f.bank)
      right = Math.max(right, f.bank)
    })
  }
  assert.ok(left < -0.1 && right > 0.1)
})
