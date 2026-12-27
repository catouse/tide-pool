import test from 'node:test'
import assert from 'node:assert/strict'
import { MeshBasicMaterial, Vector3 } from 'three'
import { createCrabs } from '../src/scene/crabs.js'
import { beadOnShell, createShells } from '../src/scene/shells.js'
import { createPool, step, byId, act } from '../src/sim/pool.js'
import { delta } from '../src/sim/math.js'
import { surface } from '../src/sim/habitat.js'
import { exchanges } from '../src/sim/replay.js'
import { transferProgress } from '../src/sim/choice.js'

test('the pivot keeps a diagonal planted, braces on the rolled lip and threads the tail through the opening', () => {
  const p = createPool(), shells = createShells({}), basic = new MeshBasicMaterial()
  const crabs = createCrabs(p, { matte: basic, soft: basic, wet: basic, gloss: basic }, {})
  const checked = new Set()
  let previous
  for (let i = 0; i < 2000; i++) {
    step(p)
    const c = p.crabs.find((c) => c.state === 'exchange')
    if (!c) {
      previous = null
      continue
    }
    const t = transferProgress(c)
    const [a, b, d, e] = c.feet
    assert.ok((!a.phase && !e.phase) || (!b.phase && !d.phase), 'unbraced at ' + p.tick)
    if (previous) c.feet.forEach((f, k) => {
      assert.ok(Math.hypot(f.x - previous[k].x, f.z - previous[k].z) < 0.15 * c.size, 'skipped at ' + p.tick)
    })
    previous = c.feet.map(({ x, z }) => ({ x, z }))
    shells.update(p)
    crabs.update(p, shells.models)
    const crab = crabs.root.children[c.profile], next = shells.models.get(c.target)
    const { rim, columns, mouth } = next.geometry.userData
    if ((t > 0.09 && t < 0.21) || (t > 0.27 && t < 0.38)) {
      const major = t < 0.21
      const hand = crab.getObjectByName(major ? 'major' : 'minor')
      const tip = next.worldToLocal(hand.localToWorld(new Vector3(major ? 0.078 : -0.078, -0.005, 0.227)))
      const v = new Vector3()
      let gap = Infinity
      for (let j = rim; j < rim + columns; j++)
        gap = Math.min(gap, tip.distanceTo(v.fromBufferAttribute(next.geometry.attributes.position, j)))
      assert.ok(gap < 0.021)
      checked.add(hand)
    }
    if (t > 0.59 && t < 0.71) {
      const tail = crab.getObjectByName('abdomen'), tip = new Vector3(), v = new Vector3()
      for (let j = 36 * 18; j < 37 * 18; j++) tip.add(v.fromBufferAttribute(tail.geometry.attributes.position, j))
      next.worldToLocal(tail.localToWorld(tip.divideScalar(18))).sub(mouth)
      assert.ok(Math.hypot(tip.x, tip.y) < 0.09)
      if (tip.z > 0.02) checked.add('outside-' + c.id)
      if (tip.z < -0.08) checked.add('inside-' + c.id)
    }
  }
  assert.equal(checked.size, 8)
})

test('the rendered tip of the small claw remains on the food all the way to the mouth', () => {
  const p = createPool(),
    c = p.crabs[0]
  const f = act(p, {
    type: 'feed',
    sunk: true,
    x: c.x + Math.sin(c.yaw) * 0.8,
    z: c.z + Math.cos(c.yaw) * 0.8,
  })
  const shells = createShells({}),
    basic = new MeshBasicMaterial()
  const crabs = createCrabs(p, { matte: basic, soft: basic, wet: basic, gloss: basic }, {})
  const hand = crabs.root.children[0].getObjectByName('minor')
  let held = 0
  for (let i = 0; i < 310; i++) {
    step(p)
    if (!f.heldBy) continue
    shells.update(p)
    crabs.update(p, shells.models)
    const tip = hand.localToWorld(new Vector3(-0.078, -0.005, 0.227))
    assert.ok(tip.distanceTo(f) < 0.002)
    held++
  }
  assert.ok(held > 120)
})

test('during a long rest the small claw follows the eye stalk, antenna or worn lip without snapping', () => {
  const p = createPool(27)
  const shells = createShells({})
  const basic = new MeshBasicMaterial()
  const crabs = createCrabs(p, { matte: basic, soft: basic, wet: basic, gloss: basic }, {})
  const checked = new Set()
  let previous
  while (p.tick < 4350) {
    step(p)
    const c = p.crabs.find((c) => c.groom)
    if (!c) {
      previous = null
      continue
    }
    assert.equal(c.state, 'rest')
    assert.equal(c.claw.weight, 0)
    shells.update(p)
    crabs.update(p, shells.models)
    const animal = crabs.root.children[c.profile]
    const tip = animal.getObjectByName('minor').localToWorld(new Vector3(-0.078, -0.005, 0.227))
    if (previous) assert.ok(tip.distanceTo(previous) < c.size * 0.045, 'jump at ' + p.tick)
    previous = tip.clone()
    const age = p.time - c.groom.start
    if (age < 0.51 || age > 1.49) continue
    const part = c.groom.part
    if (part === 'eye') {
      animal.getObjectByName('right-eye').worldToLocal(tip)
      assert.ok(tip.x > 0.04 && tip.x < 0.055 && tip.y > 0.05 && tip.y < 0.11)
      assert.ok(tip.distanceTo(new Vector3(0.023, 0.148, 0.072)) > 0.037)
    } else {
      const target = part === 'rim' ? shells.models.get(c.shell) : animal.getObjectByName('right-antenna')
      target.worldToLocal(tip)
      const { attributes, userData } = target.geometry
      const v = new Vector3()
      let nearest = Infinity
      const end = part === 'rim' ? userData.rim + userData.columns : attributes.position.count
      for (let k = userData.rim || 0; k < end; k++) {
        nearest = Math.min(nearest, tip.distanceTo(v.fromBufferAttribute(attributes.position, k)))
      }
      assert.ok(nearest < 0.023, part + ' at ' + p.tick)
    }
    checked.add(part)
  }
  assert.deepEqual(checked, new Set(['rim', 'eye', 'antenna']))
})

test('a splash interrupts grooming and the free claw folds back into the shell', () => {
  const p = createPool(27)
  const c = p.crabs[2]
  while (p.tick < 428) step(p)
  assert.equal(c.groom.part, 'rim')
  act(p, { type: 'splash', x: c.x, z: c.z })
  step(p)
  assert.equal(c.state, 'hide')
  assert.ok(c.groom.until - p.time < 0.21)
  for (let i = 0; i < 16; i++) step(p)
  assert.equal(c.groom, null)
  assert.ok(c.tuck > 0.95)
})

test('a retry can replace the same shell ID with a different size, glaze and clean surface', () => {
  const models = createShells({})
  for (const style of ['chipped', 'heavy', 'roomy']) {
    const p = createPool()
    const s = act(p, { type: 'offer', id: 'crab-1', style })
    if (style === 'chipped') s.rasp = { x: 0.1, y: 0, z: 0, amount: 0.7 }
    models.update(p)
    const mesh = models.models.get('shell-7')
    assert.equal(mesh.scale.x, s.size)
    assert.equal(mesh.material.uniforms.type.value, s.kind)
    assert.equal(mesh.material.uniforms.rasp.value.w, s.rasp?.amount ?? 0)
    assert.equal(models.root.children.length, p.shells.length)
  }
})

test('same-species shells keep their own glaze and physical notch through a detail change', () => {
  const p = createPool(),
    models = createShells({})
  const item = act(p, { type: 'offer', id: 'crab-1', style: 'chipped' })
  const nick = { ...item, id: 'shell-8', chipped: false, nicked: true }
  p.shells.push(nick)
  const check = () => {
    const whole = models.models.get('shell-1')
    const worn = models.models.get(item.id)
    assert.notEqual(whole.material.uniforms.phase.value, worn.material.uniforms.phase.value)
    const { columns, rim } = worn.geometry.userData
    const j = rim + Math.round(0.23 * columns)
    assert.ok(whole.geometry.attributes.position.getZ(j) - worn.geometry.attributes.position.getZ(j) > 0.07)
    const z = models.models.get(nick.id).geometry.attributes.position.getZ(j)
    const gap = whole.geometry.attributes.position.getZ(j) - z
    assert.ok(gap > 0.02 && gap < 0.06)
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
      if (c.elapsed < 0.12 * c.wait || c.elapsed > 0.88 * c.wait) continue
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

test('the large pincer reaches the physical notch twice with a recoil in between', () => {
  const p = createPool()
  const c = p.crabs[0],
    item = act(p, { type: 'offer', id: c.id, style: 'chipped' })
  const shells = createShells({}),
    basic = new MeshBasicMaterial()
  const crabs = createCrabs(p, { matte: basic, soft: basic, wet: basic, gloss: basic }, {})
  const hand = crabs.root.children[0].getObjectByName('major')
  const distances = []
  let prior,
    jump = 0
  for (let i = 0; i < 600 && c.state !== 'decline'; i++) {
    step(p)
    if (c.state !== 'inspect') continue
    shells.update(p)
    crabs.update(p, shells.models)
    const mesh = shells.models.get(item.id)
    const tip = hand.localToWorld(new Vector3(0.078, -0.005, 0.227))
    if (prior) jump = Math.max(jump, prior.distanceTo(tip) / c.size)
    prior = tip.clone()
    const { columns, rim } = mesh.geometry.userData
    const notch = new Vector3().fromBufferAttribute(
      mesh.geometry.attributes.position,
      rim + Math.round(columns * 0.23),
    )
    distances.push(mesh.worldToLocal(tip).distanceTo(notch))
  }
  const at = (t) => distances[Math.round((distances.length - 1) * t)]
  assert.ok(at(0.65) < 0.024 && at(0.81) < 0.024)
  assert.ok(at(0.73) > 0.085)
  assert.ok(jump < 0.059, 'pincer jumped ' + jump)
  assert.equal(c.reason, 'chip')
})

test('antennae slide around the lip, stay above the bed and bend the same way on rewind', () => {
  const p = createPool(),
    history = exchanges(p)
  for (let i = 0; i < 700; i++) history.advance()
  const clip = history.open('crab-1'),
    live = clip.pool,
    basic = new MeshBasicMaterial()
  const shells = createShells({}),
    crabs = createCrabs(live, { gloss: basic, soft: basic, matte: basic }, {})
  const first = crabs.root.children[0],
    right = first.getObjectByName('right-antenna')
  function pose(tick) {
    clip.seek(tick)
    shells.update(live)
    crabs.update(live, shells.models)
    first.updateMatrixWorld(true)
    return right.geometry.attributes.position.array.slice()
  }
  const initial = pose(48)
  let nearest = Infinity
  for (let t = 0; t < 216; t += 3) {
    pose(t)
    const target = byId(live, live.crabs[0].target)
    for (const side of ['left', 'right']) {
      const mesh = first.getObjectByName(side + '-antenna'),
        positions = mesh.geometry.attributes.position
      const at = new Vector3(),
        seg = new Vector3(),
        prev = new Vector3()
      for (let i = 0; i < positions.count; i += 6) {
        at.set(0, 0, 0)
        for (let j = 0; j < 6; j++) at.add(seg.fromBufferAttribute(positions, i + j))
        at.divideScalar(6).applyMatrix4(mesh.matrixWorld)
        assert.ok(at.y >= surface(at.x, at.z))
        if (i) assert.ok(at.distanceTo(prev) < 0.06)
        nearest = Math.min(nearest, at.distanceTo(target) / target.size)
        prev.copy(at)
      }
    }
  }
  assert.ok(nearest >= 0.3 && nearest < 0.41)
  assert.notDeepEqual(pose(128), initial)
  assert.deepEqual(pose(48), initial)
  assert.notEqual(first.getObjectByName('left-eye').rotation.y, first.getObjectByName('right-eye').rotation.y)
  const before = first.getObjectByName('left-palp').rotation.x
  pose(56)
  assert.notEqual(before, first.getObjectByName('left-palp').rotation.x)
})

test('each sifting furrow starts at a rendered claw tip and a splash interrupts the reach', () => {
  const p = createPool(),
    shells = createShells({}),
    basic = new MeshBasicMaterial()
  const crabs = createCrabs(p, { gloss: basic, soft: basic, matte: basic }, {})
  for (let i = 0; i < 1500; i++) {
    step(p)
    const mark = p.tracks.at(-1)
    if (!mark?.sift || mark.time !== p.time) continue
    const crab = p.crabs.find((c) => c.claw.x === mark.x)
    assert.ok(crab.feet.some((f) => f.sink > 0.004))
    shells.update(p)
    crabs.update(p, shells.models)
    const hand = crabs.root.children[p.crabs.indexOf(crab)].getObjectByName('minor')
    const tip = hand.localToWorld(new Vector3(-0.078, -0.005, 0.227))
    assert.ok(tip.distanceTo(mark) < 0.006)
    assert.ok(p.silt.some((puff) => puff.x === mark.x && puff.z === mark.z))
    act(p, { type: 'splash', x: crab.x, z: crab.z })
    for (let j = 0; j < 24; j++) step(p)
    assert.equal(crab.claw.weight, 0)
    assert.equal(crab.state, 'hide')
    return
  }
  assert.fail('no sift on the submerged sand')
})

test('beads drain down either side of a tipped whorl and gloss fades after emersion', () => {
  const p = createPool(), shells = createShells({})
  const s = p.shells[0]
  s.rinsed = p.time
  s.pitch = 0.78
  s.roll = -0.36
  shells.update(p)
  const mesh = shells.models.get(s.id)
  mesh.updateMatrix()
  assert.equal(mesh.material.uniforms.wetness.value, 1)
  for (const side of [-1, 1]) {
    const bead = new Vector3()
    let y = Infinity
    for (const t of [0.07, 0.17, 0.31, 0.45]) {
      beadOnShell(mesh, 0.23, side * t, bead)
      assert.ok(bead.y < y)
      y = bead.y
    }
  }
  p.time += 20
  shells.update(p)
  assert.equal(mesh.material.uniforms.wetness.value, 0)
})
