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
  return createAnimals(pool, { wet, basalt, fish, anemone: wet, wrack: wet })
}

test('one batch shows matching torn edges and clears old cuts when a slot is reused', () => {
  const p = advanceSteps(createPool(), 2950)
  const leaf = act(p, { type: 'feed', x: -0.6, z: -0.3 })
  const animals = inhabitants(p)
  advanceSteps(p, 170)
  animals.update(p)
  const { tear } = animals.root.children.find((m) => m.geometry?.attributes.tear).geometry.attributes
  const live = p.food.filter((f) => f.bites)
  const base = live.indexOf(leaf), tip = live.findIndex((f) => f.id === leaf.fragment)
  assert.ok(base >= 0 && tip >= 0)
  assert.equal(tear.getY(base), -1)
  assert.equal(tear.getY(tip), 1)
  assert.equal(tear.getX(tip), tear.getX(base))
  assert.ok(tear.getZ(tip) > 0)
  for (const f of live) f.bites = 0
  act(p, { type: 'feed', x: 0, z: 0 })
  animals.update(p)
  assert.deepEqual(Array.from(tear.array.slice(0, 4)), [0, 0, 0, 0])
})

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

test('wide and close views preserve the same anemone tips and strike while changing detail', () => {
  const p = advanceSteps(createPool(), 2882)
  const animals = inhabitants(p)
  const colony = animals.root.children.find((mesh) => mesh.geometry?.attributes.strike)
  function pose(zoom) {
    animals.update(p, zoom)
    const { armTip, strike } = colony.geometry.attributes
    const tips = new Map()
    for (let i = 0; i < armTip.count; i++) {
      const phase = armTip.getW(i)
      if (phase) tips.set(phase, [armTip.getX(i), armTip.getY(i), armTip.getZ(i)])
    }
    const faces = animals.root.children.reduce((n, mesh) =>
      n + (mesh.geometry ? mesh.geometry.index.count / 3 * mesh.count : 0), 0)
    return { tips, faces, contact: strike.array.slice(0, 4) }
  }
  const close = pose(1), wide = pose(0)
  assert.ok(close.tips.size > 70 && close.contact[3] > 0)
  assert.deepEqual(wide.tips, close.tips)
  assert.deepEqual(wide.contact, close.contact)
  assert.ok(wide.faces < 0.65 * close.faces)
  assert.deepEqual(pose(1), close)
})
