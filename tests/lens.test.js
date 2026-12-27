import test from 'node:test'
import assert from 'node:assert/strict'
import { DoubleSide, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { createCrabs } from '../src/scene/crabs.js'
import { createShells } from '../src/scene/shells.js'
import { Lens } from '../src/scene/lens.js'
import { createReef } from '../src/scene/reef.js'
import { act, advanceSteps, byId, createPool, step, STEP } from '../src/sim/pool.js'
import { delta } from '../src/sim/math.js'
import { bite } from '../src/sim/food.js'

const canvas = (width, height) => ({ getBoundingClientRect: () => ({ width, height, top: 0, left: 0 }) })
const { cover } = createReef({})

test('the camera keeps both candidates and the worn shell visible while walking between them', () => {
  const pool = createPool(27)
  act(pool, { type: 'place', id: 'crab-1', x: -0.19, z: 1.52, style: 'light' })
  advanceSteps(pool, 382)
  const c = pool.crabs[0]
  const lenses = [canvas(1280, 720), canvas(390, 844)].map((screen) => new Lens(pool, screen, cover))
  for (const lens of lenses) {
    lens.select(c.id)
    lens.update(0, true)
  }
  while (pool.tick < 780) {
    step(pool)
    for (const lens of lenses) {
      lens.update(STEP)
      for (const id of [c.target, c.shell, c.choice.id]) {
        const at = new Vector3().copy(byId(pool, id)).project(lens.camera)
        assert.ok(Math.abs(at.x) < 0.88 && Math.abs(at.y) < 0.74, id + ' at ' + pool.tick)
      }
    }
  }
})

function unobstructed(shells, lens, point, except) {
  const from = lens.camera.position
  const to = new Vector3().copy(point)
  const ray = new Raycaster(from, to.clone().sub(from).normalize(), 0, from.distanceTo(to))
  for (const [id, model] of shells.models) {
    if (id === except) continue
    model.material.side = DoubleSide
    assert.equal(ray.intersectObject(model).length, 0, id + ' blocks ' + lens.follow)
  }
}

test('the vacated shell stays visible between the departing crab and its neighbour', () => {
  const p = advanceSteps(createPool(), 800)
  const shells = createShells({})
  const lenses = [canvas(1280, 720), canvas(390, 844), canvas(900, 800)].map((screen) => new Lens(p, screen, cover))
  for (const lens of lenses) {
    lens.select('shell-1')
    lens.update(0, true)
  }
  while (p.tick < 1150) {
    step(p)
    for (const lens of lenses) lens.update(STEP)
    if (p.tick % 10 && p.tick !== 1067) continue
    shells.update(p)
    shells.root.updateMatrixWorld()
    const old = byId(p, 'shell-1')
    for (const lens of lenses) {
      unobstructed(shells, lens, old, old.id)
      for (const item of [old, ...p.crabs.slice(0, 2), byId(p, 'shell-4'), byId(p, 'shell-2')]) {
        const v = new Vector3().copy(item).project(lens.camera)
        assert.ok(Math.abs(v.x) < 0.9 && v.y > -0.66 && v.y < 0.83, [p.tick, item.id, v.x, v.y].join(' '))
      }
    }
  }
})

test('the lens looks past a spiral as a torn tip sinks, then respects a manual orbit', () => {
  const p = advanceSteps(createPool(), 2950)
  act(p, { type: 'feed', x: -0.6, z: -0.3 })
  advanceSteps(p, 165)
  const shells = createShells({})
  const lens = new Lens(p, canvas(1280, 720), cover)
  lens.select('kelp-15')
  lens.update(0, true)
  while (p.tick < 3330) {
    step(p)
    lens.update(STEP)
    if (p.tick < 3200 || p.tick % 5) continue
    assert.equal(lens.follow, 'kelp-15-tip')
    shells.update(p)
    shells.root.updateMatrixWorld()
    unobstructed(shells, lens, byId(p, lens.follow))
  }
  const yaw = lens.yaw
  lens.orbit(0.53, 0)
  lens.update(0, true)
  assert.ok(Math.abs(delta(lens.yaw, yaw) - 0.53) < 1e-5)
})

test('releasing kelp by a submerged fish lets a shoal tear it and pursue both pieces independently', () => {
  const p = advanceSteps(createPool(27), 2950)
  const lens = new Lens(p, canvas(1280, 720), cover)
  assert.equal(lens.feedingLayer, 'surface')
  lens.select('fish-1')
  lens.update(0, true)
  assert.equal(lens.feedingLayer, 'water')
  const before = p.meals.fish
  const f = act(p, { type: 'feed', ...lens.feedSite(390, 278) })
  const point = new Vector3().copy(f).project(lens.camera)
  assert.ok(Math.abs((1 + point.x) * 640 - 390) < 1 && Math.abs((1 - point.y) * 360 - 278) < 1)
  assert.ok(!f.grounded && f.y < p.level - 0.25)
  advanceSteps(p, 30)
  const tip = byId(p, f.fragment)
  assert.equal(f.nibbledBy, 'fish-1')
  assert.ok(tip?.torn && tip.bites === 1 && f.bites === 1)
  assert.notEqual(f.scent, tip.scent)
  assert.ok(Math.hypot(tip.x - f.x, tip.z - f.z) > 0.16)
  assert.ok(tip.y < f.y)
  lens.select(tip.id)
  lens.update(0, true)
  for (let i = 0; i < 100 && (f.bites || tip.bites); i++) {
    step(p)
    lens.update(STEP)
    if (!tip.bites && f.bites) assert.equal(lens.follow, f.id)
  }
  assert.equal(p.meals.fish - before, 3)
  assert.equal(f.bites + tip.bites, 0)
  assert.notEqual(f.nibbledBy, tip.nibbledBy)
  assert.equal(lens.follow, p.finished.at(-1).eater)
  lens.select('crab-1')
  lens.update(0, true)
  assert.equal(lens.feedingLayer, 'bed')
  assert.ok(lens.feedSite(640, 360).sunk)
})

test('tap a moving strip, follow its last bite across slot reuse, then yield to the viewer', () => {
  for (const manual of [false, true]) {
    const p = createPool()
    const lens = new Lens(p, canvas(390, 844), cover)
    const f = act(p, { type: 'feed', x: 0.25, z: -0.91 })
    const id = f.id
    const point = new Vector3().copy(f).project(lens.camera)
    const hit = lens.pick((point.x + 1) * 195, (1 - point.y) * 422, true)
    assert.equal(hit.id, id)
    lens.select(id)
    lens.update(0, true)
    act(p, { type: 'stroke', x: f.x, z: f.z, dx: 0.38, dz: 0.06 })
    for (let i = 0; i < 45; i++) {
      step(p)
      lens.update(STEP)
      point.copy(f).project(lens.camera)
      assert.ok(Math.abs(point.x) < 0.64 && Math.abs(point.y) < 0.64)
    }
    bite(p, f, 'fish', 'fish-0')
    lens.update(STEP)
    assert.equal(lens.follow, id)
    bite(p, f, 'fish', 'fish-1')
    bite(p, f, 'fish', 'fish-2')
    assert.equal(act(p, { type: 'feed', x: -1, z: 1 }), f)
    assert.ok(!byId(p, id) && f.id !== id)
    lens.update(STEP)
    assert.equal(lens.follow, 'fish-2')
    for (let i = 0; i < 190; i++) lens.update(STEP)
    assert.ok(lens.lastBite)
    if (manual) lens.orbit(0.05, 0.05)
    for (let i = 0; i < 180; i++) {
      step(p)
      lens.update(STEP)
    }
    assert.equal(lens.follow, manual ? 'fish-2' : null)
    assert.ok(!lens.lastBite)
  }
})

test('a washed-out strip never hands the camera to an earlier nibbler', () => {
  const p = createPool()
  const lens = new Lens(p, canvas(1280, 720))
  const f = act(p, { type: 'feed', x: 0.33, z: 0.17 })
  lens.select(f.id)
  bite(p, f, 'fish', 'fish-0')
  f.born -= 75
  step(p)
  lens.update(STEP)
  assert.ok(!lens.follow && !lens.lastBite)
})

test('macro focus travels from both eyes to the lip and back without jumping at transfer', () => {
  const p = createPool()
  const lens = new Lens(p, canvas(1280, 720), cover)
  const shells = createShells({}), base = new MeshBasicMaterial()
  const crabs = createCrabs(p, { matte: base, gloss: base, soft: base }, {})
  const point = new Vector3()
  lens.select('crab-1')
  lens.update(0, true)
  let previous
  while (p.tick < 700) {
    step(p)
    lens.update(STEP)
    if (p.tick < 319) continue
    shells.update(p)
    crabs.update(p, shells.models)
    const { x: depth, y: band } = lens.autofocus(crabs, shells.models)
    const view = lens.camera.matrixWorldInverse
    if (previous) assert.ok(Math.abs(depth - previous) < .028, 'jump on tick ' + p.tick)
    if (p.tick < 330 || p.tick >= 689) {
      const left = -crabs.eyePoint(0, -1, point).applyMatrix4(view).z
      const right = -crabs.eyePoint(0, 1, point).applyMatrix4(view).z
      assert.ok(Math.abs((left + right) / 2 - depth) < 1e-6)
      assert.ok(Math.abs(left - depth) <= band && Math.abs(right - depth) <= band)
    }
    if (p.tick > 470 && p.tick < 575) {
      const next = shells.models.get('shell-4')
      const lip = next.localToWorld(point.copy(next.geometry.userData.mouth)).applyMatrix4(view)
      assert.ok(Math.abs(lip.z + depth) < 1e-6)
    }
    previous = depth
  }
})

for (const [width, height] of [
  [1280, 720],
  [390, 844],
  [320, 568],
  [844, 390],
  [653, 344],
  [800, 780],
]) {
  test('automatic follow keeps the eyes, claws and shell lips in view at ' + width + '×' + height, () => {
    const p = createPool(27)
    const lens = new Lens(p, canvas(width, height), cover)
    const c = p.crabs[0]
    lens.select(c.id)
    lens.update(0, true)
    const point = new Vector3()
    function visible(x, y, z) {
      point.set(x, y, z).project(lens.camera)
      const px = (1 + point.x) * width * 0.5,
        py = (1 - point.y) * height * 0.5
      const reserved = height <= 540 ? 111 : width <= 500 ? 171 : 136
      assert.ok(
        px > 12 && px < width - 12 && py > 47 && py < height - reserved && point.z < 1,
        'step ' + p.tick + ' projected to ' + px + ', ' + py,
      )
      return [px, py]
    }
    function part(across, h, along) {
      const sn = Math.sin(c.yaw),
        cs = Math.cos(c.yaw)
      return visible(
        c.x + c.size * (cs * across + sn * along),
        c.y + h * c.size,
        c.z + c.size * (cs * along - sn * across),
      )
    }
    for (let i = 0; i < 850; i++) {
      step(p)
      lens.update(STEP)
      // Allow the camera to finish the initial move into the two-shell shot.
      if (i < 125) continue
      const eyes = part(0, 0.4, 0.2)
      assert.equal(lens.pick(...eyes)?.id, c.id)
      for (const side of [-1, 1]) part(0.2 * side, 0.16, c.state === 'inspect' ? 0.655 : 0.515)
      for (const id of [c.shell, c.target]) {
        if (!id) continue
        const s = byId(p, id)
        visible(s.x + 0.28 * Math.sin(s.yaw) * s.size, s.y, s.z + 0.28 * Math.cos(s.yaw) * s.size)
      }
    }
  })
}

test('a minnow crossing the spire leaves the probing pincer visible in motion and on direct entry', () => {
  const p = createPool(27)
  const shells = createShells({})
  const mat = new MeshBasicMaterial()
  const crabs = createCrabs(p, { matte: mat, soft: mat, wet: mat, gloss: mat }, {})
  advanceSteps(p, 8370)
  const lenses = [canvas(1280, 720), canvas(390, 844)].map((screen) => new Lens(p, screen, cover))
  for (const lens of lenses) {
    lens.select('crab-1')
    lens.update(0, true)
  }
  while (p.tick < 8481) {
    step(p)
    for (const lens of lenses) {
      const tilt = lens.tilt
      lens.update(STEP)
      assert.ok(Math.abs(lens.tilt - tilt) < 1.03 * STEP)
    }
  }
  shells.update(p)
  crabs.update(p, shells.models)
  const tip = crabs.root.children[0].getObjectByName('major').localToWorld(new Vector3(0.078, -0.005, 0.227))
  const f = byId(p, 'fish-7')
  const axis = new Vector3(Math.sin(f.yaw), 0, Math.cos(f.yaw))
  const tail = new Vector3().copy(f).addScaledVector(axis, -0.16 * f.size)
  const nose = new Vector3().copy(f).addScaledVector(axis, 0.16 * f.size)
  for (const lens of lenses) {
    for (const snap of [false, true]) {
      if (snap) {
        lens.select('crab-1')
        lens.update(0, true)
      }
      const { ray } = new Raycaster(tip, lens.camera.position.clone().sub(tip).normalize())
      assert.ok(ray.distanceSqToSegment(tail, nose) > (0.1 * f.size) ** 2)
    }
  }
})

test('selecting a minnow looks past the larger fish in the foreground', () => {
  const p = advanceSteps(createPool(), 5295)
  const lens = new Lens(p, canvas(1280, 720), cover)
  const fish = p.fish[1]
  lens.select(fish.id)
  lens.update(0, true)
  const centre = new Vector3().copy(fish).project(lens.camera)
  for (const other of p.fish) {
    const q = new Vector3().copy(other).project(lens.camera)
    if (q.z < centre.z) assert.ok(Math.abs(q.x - centre.x) > 0.23 || Math.abs(q.y - centre.y) > 0.18)
  }
})

test('a fish entering the northern weed bed is visible through a gap when first selected', () => {
  const p = advanceSteps(createPool(), 7989)
  const fish = p.fish[7]
  const plant = new MeshBasicMaterial({ side: DoubleSide })
  const reef = createReef({ plant })
  const leaves = reef.root.getObjectByProperty('material', plant)
  for (const size of [canvas(1280, 720), canvas(653, 344), canvas(390, 844)]) {
    const lens = new Lens(p, size, reef.cover)
    lens.select(fish.id)
    lens.update(0, true)
    const eye = lens.camera.position
    for (const d of [-0.12 * fish.size, 0, 0.12 * fish.size]) {
      const ray = new Vector3(fish.x + d * Math.sin(fish.yaw), fish.y, fish.z + d * Math.cos(fish.yaw)).sub(eye)
      const sight = new Raycaster(eye, ray.clone().normalize(), 0, ray.length())
      assert.equal(sight.intersectObject(leaves).length, 0)
    }
  }
})

test('the second crab and the new shell stay clear of foreground fronds in portrait mode', () => {
  const p = advanceSteps(createPool(), 330)
  const lens = new Lens(p, canvas(390, 844), cover)
  const c = p.crabs[1]
  const shell = act(p, { type: 'offer', id: c.id })
  lens.select(c.id)
  for (let n = 0; n < 570; n++) {
    step(p)
    lens.update(STEP)
    if (c.state !== 'inspect' && c.state !== 'exchange') continue
    for (const obj of [c, shell]) {
      const point = new Vector3(obj.x, obj.y + (obj === c ? 0.24 * c.size : 0), obj.z)
      const eye = lens.camera.position
      const direction = eye.clone().sub(point).normalize()
      for (let d = 0.17; d < point.distanceTo(eye); d += 0.08) {
        const v = point.clone().addScaledVector(direction, d)
        assert.ok(cover(v.x, v.z) < v.y, 'blocked ' + obj.id + ' at step ' + p.tick)
      }
    }
  }
  assert.equal(c.shell, shell.id)
})

test('a trial and a return keep the two shells on opposite sides of the shot', () => {
  const p = createPool()
  const c = p.crabs[0], old = byId(p, c.shell)
  const next = act(p, { type: 'offer', id: c.id, style: 'heavy' })
  const views = [canvas(1280, 720), canvas(390, 844)].map((size) => {
    const lens = new Lens(p, size, cover)
    lens.select(c.id)
    lens.update(0, true)
    return lens
  })
  const point = new Vector3()
  for (let i = 0; i < 1200 && !c.returned; i++) {
    step(p)
    for (const lens of views) {
      lens.update(STEP)
      if (c.state !== 'trial' && !c.returning && !c.returned) continue
      const left = point.copy(old).project(lens.camera).x
      const right = point.copy(next).project(lens.camera).x
      assert.ok(left > -0.89 && right < 0.89)
      assert.ok(right - left > 0.35, 'overlapping shells at ' + p.tick)
    }
  }
  assert.ok(c.returned)
})

test('a distant discovery eases out of a portrait close-up before the crab reaches the shell', () => {
  // Follow the third leg of the relay from the shallows to the old home.
  const p = advanceSteps(createPool(27), 7110)
  const c = p.crabs[2]
  const lens = new Lens(p, canvas(390, 844), cover)
  lens.select(c.id)
  lens.update(0, true)
  const previous = lens.camera.position.clone()
  const close = lens.radius
  let widest = close
  const point = new Vector3()
  for (let i = 0; i < 1200; i++) {
    step(p)
    const radius = lens.radius
    lens.update(STEP)
    assert.ok(Math.abs(lens.radius - radius) < 0.03 * radius)
    assert.ok(previous.distanceTo(lens.camera.position) < 0.23)
    previous.copy(lens.camera.position)
    widest = Math.max(widest, lens.radius)
    assert.ok(Math.abs(point.copy(c).project(lens.camera).x) < 0.78)
    if (i > 100 && c.target) {
      for (const id of [c.shell, c.target]) {
        assert.ok(Math.abs(point.copy(byId(p, id)).project(lens.camera).x) < 0.82)
      }
    }
  }
  assert.ok(widest > close * 2)
  assert.equal(c.state, 'inspect')
})

test('switching from a loose shell to its occupant keeps the same subject in view', () => {
  const p = advanceSteps(createPool(), 640)
  const lens = new Lens(p, canvas(1024, 768))
  lens.select('shell-4')
  lens.update(0, true)
  assert.equal(lens.follow, 'shell-4')
  for (let i = 0; i < 124; i++) {
    step(p)
    lens.update(STEP)
  }
  assert.equal(lens.follow, 'crab-1')
  assert.equal(byId(p, lens.follow).shell, 'shell-4')
})

test('manual orbit and zoom while paused do not affect the simulation, and home restores the wide view', () => {
  const p = advanceSteps(createPool(), 401)
  const lens = new Lens(p, canvas(1280, 720))
  const home = lens.camera.position.clone(),
    initial = JSON.stringify(p)
  lens.select(p.crabs[0].id)
  lens.update(0, true)
  const distance = lens.radius,
    yaw = lens.yaw
  lens.orbit(0.47, 0.2)
  lens.zoom(-0.25)
  for (let i = 0; i < 60; i++) lens.update(STEP)
  assert.ok(lens.radius < distance)
  assert.ok(Math.abs(delta(yaw, lens.yaw) + 0.47) < 1e-5)
  assert.equal(JSON.stringify(p), initial)
  lens.home()
  for (let i = 0; i < 130; i++) lens.update(STEP)
  assert.equal(lens.follow, null)
  assert.ok(lens.camera.position.distanceTo(home) < 1e-5)
  assert.equal(JSON.stringify(p), initial)
})

test('a tap on nearby water interrupts an approach in the actual wide camera', () => {
  const p = advanceSteps(createPool(27), 95)
  const lens = new Lens(p, canvas(1280, 720))
  const c = p.crabs[0]
  assert.equal(c.state, 'approach')
  assert.equal(lens.pick(640, 360), null)
  const hit = lens.point(640, 360)
  act(p, { type: 'splash', x: hit.x, z: hit.z })
  assert.equal(c.state, 'approach')
  advanceSteps(p, 26)
  assert.equal(c.state, 'hide')
  assert.equal(p.shells[3].claimed, null)
})

test('underwater taps land on the seabed near the subject, away from the camera', () => {
  const p = advanceSteps(createPool(), 2300)
  const lens = new Lens(p, canvas(1280, 720), cover)
  lens.select('crab-2')
  lens.zoom(-1)
  lens.update(0, true)
  assert.ok(lens.camera.position.y < p.level)
  const hit = lens.point(640, 360)
  assert.ok(hit.distanceTo(lens.camera.position) > 0.5)
  act(p, { type: 'splash', x: hit.x, z: hit.z })
  assert.equal(p.crabs[1].state, 'hide')
})

test('a paused shell drop fits above its recipient, including high water on a narrow display', () => {
  for (const [width, height] of [[1280, 720], [320, 568], [568, 320]]) {
    for (const tick of [0, 2287]) {
      const p = advanceSteps(createPool(), tick)
      const lens = new Lens(p, canvas(width, height), cover)
      for (const crab of p.crabs) {
        const shell = act(p, { type: 'offer', id: crab.id })
        assert.ok(shell)
        lens.select(crab.id)
        lens.update(0, true)
        const top = new Vector3(shell.x, shell.y + 0.43 * shell.size, shell.z).project(lens.camera)
        const feet = new Vector3(crab.x, crab.y, crab.z).project(lens.camera)
        assert.ok(Math.abs(top.x) < 0.86 && (1 - top.y) * height / 2 > 36)
        assert.ok(Math.abs(feet.x) < 0.86 && (1 + feet.y) * height / 2 > 108)
      }
    }
  }
})

test('a close tap between the legs reaches sand, but a claw, shell and eye still select the animal', () => {
  const p = advanceSteps(createPool(), 350)
  const lens = new Lens(p, canvas(1280, 720), cover)
  lens.select('crab-1')
  lens.update(0, true)
  const shells = createShells({}), base = new MeshBasicMaterial()
  const crabs = createCrabs(p, { matte: base, gloss: base, soft: base }, {})
  shells.update(p, lens.camera)
  crabs.update(p, shells.models)
  lens.pickable = [crabs.root, shells.root]
  for (const model of lens.pickable) model.updateMatrixWorld(true)
  for (const touch of [false, true]) {
    assert.equal(lens.pick(675, 476, touch), null)
    assert.equal(lens.pick(602, 481, touch), null)
    for (const [x, y] of [[615, 376], [711, 411], [443, 336]]) assert.equal(lens.pick(x, y, touch)?.id, 'crab-1')
    assert.equal(lens.pick(892, 235, touch)?.id, 'shell-4')
  }
})

test('both crabs and the contested lip fit in a side view or a portrait frame until one backs off', () => {
  const p = advanceSteps(createPool(51), 23741)
  const [a, b] = p.crabs
  assert.equal(b.rival, a.id)
  assert.equal(a.target, b.watching)
  const s = byId(p, a.target)
  const shells = createShells({}), basic = new MeshBasicMaterial()
  const crabs = createCrabs(p, { matte: basic, gloss: basic, soft: basic, wet: basic }, {})
  shells.update(p)
  crabs.update(p, shells.models)
  for (const [width, height] of [[1280, 720], [390, 844]]) {
    for (const c of [a, b]) {
      const lens = new Lens(p, canvas(width, height), cover)
      lens.select(c.id)
      lens.update(0, true)
      const { x: focus, y: band } = lens.autofocus(crabs, shells.models)
      for (const i of [0, 1]) for (const side of [-1, 1]) {
        const eye = crabs.eyePoint(i, side, new Vector3()).applyMatrix4(lens.camera.matrixWorldInverse)
        assert.ok(Math.abs(eye.z + focus) <= band)
      }
      for (const object of [a, b, s, byId(p, a.shell), byId(p, b.shell)]) {
        const point = new Vector3().copy(object).project(lens.camera)
        assert.ok(Math.abs(point.x) < 0.79 && Math.abs(point.y) < 0.66)
      }
    }
  }
  advanceSteps(p, 76)
  assert.equal(s.claimed, b.id)
  assert.equal(a.watching, s.id)
  assert.equal(b.state, 'inspect')
})
