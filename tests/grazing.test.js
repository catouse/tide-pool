import assert from 'node:assert/strict'
import test from 'node:test'
import { Matrix4, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { createPool, byId, act, step, STEP, advanceSteps } from '../src/sim/pool.js'
import { graze, sites, TILE } from '../src/sim/grazing.js'
import { growFilm } from '../src/sim/whorl.js'
import { surface } from '../src/sim/habitat.js'
import { distance } from '../src/sim/math.js'
import { Lens } from '../src/scene/lens.js'
import { createReef } from '../src/scene/reef.js'
import { createShells } from '../src/scene/shells.js'
import { createSnails } from '../src/scene/snails.js'
import { exchanges } from '../src/sim/replay.js'

test('a snail lifts its mouth onto a real outer rib, stops on a splash and returns on the next flood', () => {
  const p = advanceSteps(createPool(27), 12160)
  const s = p.snails[0], shell = byId(p, s.trip.shell)
  assert.equal(shell.rasp, null)
  assert.ok(shell.film > 0.45 && !shell.owner)
  const snails = createSnails({ basalt: { uniforms: { grazed: {} } }, wet: new MeshBasicMaterial() })
  const shells = createShells({})
  const matrix = new Matrix4()
  const { cover } = createReef({})
  advanceSteps(p, 240)
  assert.ok(s.trip.feeding && shell.rasp.amount > 0.4)
  snails.update(p)
  shells.update(p)
  const mesh = shells.models.get(shell.id)
  snails.root.children[1].getMatrixAt(0, matrix)
  const tip = new Vector3(0, 0.034, 0.405).applyMatrix4(matrix)
  const mark = mesh.localToWorld(new Vector3().copy(shell.rasp))
  assert.ok(tip.distanceTo(mark) < 0.002)
  assert.ok(mark.distanceTo(s.trip.mouth) < 1e-6)
  const { position } = mesh.geometry.attributes
  const vertex = new Vector3()
  let nearest = Infinity
  for (let i = 0; i < position.count; i++)
    nearest = Math.min(nearest, vertex.fromBufferAttribute(position, i).distanceTo(shell.rasp))
  assert.ok(nearest < 1e-6)
  for (const [width, height] of [[1280, 720], [390, 844]]) {
    const lens = new Lens(p, { getBoundingClientRect: () => ({ width, height, left: 0, top: 0 }) }, cover)
    lens.select(s.id)
    lens.update(0, true)
    const eye = lens.camera.position
    const ray = new Raycaster(eye, mark.clone().sub(eye).normalize(), 0, eye.distanceTo(mark) - 0.002)
    assert.equal(ray.intersectObject(mesh).length, 0)
    for (const v of [s, shell, mark]) {
      const pt = new Vector3().copy(v).project(lens.camera)
      assert.ok(Math.abs(pt.x) < 0.83 && Math.abs(pt.y) < 0.83)
    }
  }
  const amount = shell.rasp.amount
  act(p, { type: 'splash', x: s.x, z: s.z })
  advanceSteps(p, 50)
  assert.equal(s.reach, 0)
  assert.ok(!s.trip.feeding && shell.rasp.amount <= amount)
  advanceSteps(p, 300)
  assert.ok(shell.rasp.amount > amount)
  advanceSteps(p, 16200 - p.tick)
  assert.ok(s.trip.returning && s.active < 0.01)
  advanceSteps(p, 2100)
  assert.ok(!s.trip && distance(s, sites[0]) < 0.42)
})

test('lifting a grazed shell ends the visit without smearing the mark across the sand', () => {
  const p = advanceSteps(createPool(), 12350)
  const s = p.snails[0], shell = byId(p, s.trip.shell)
  const mark = { ...shell.rasp }
  shell.claimed = p.crabs[1].id
  for (let i = 0; i < 24; i++) graze(p, STEP)
  assert.ok(s.trip.returning && !s.trip.feeding && !s.reach)
  assert.deepEqual(shell.rasp, mark)
})

test('the claw cleans only after contact and wet daylight regrows film without resetting wear', () => {
  const p = advanceSteps(createPool(), 392)
  const c = p.crabs[2], shell = byId(p, c.shell)
  assert.equal(c.groom.part, 'rim')
  assert.equal(shell.brushed, 0)
  advanceSteps(p, 26)
  assert.ok(shell.brushed > 0.5 && shell.brushed < 0.9)
  advanceSteps(p, 12)
  assert.equal(shell.brushed, 1)
  const recover = (day, water) => {
    const s = { ...shell, rasp: { amount: 0.42 }, wear: 0.61 }
    for (let i = 0; i < 200; i++) growFilm(s, day, water, 0.5)
    assert.equal(s.wear, 0.61)
    return s
  }
  const sun = recover(1, 1.6), shade = recover(0, 1.6), dry = recover(1, 0)
  assert.ok(sun.film > shade.film && shade.film > dry.film)
  assert.ok(sun.brushed < shade.brushed && shade.brushed < dry.brushed)
  assert.equal(sun.rasp, null)
  assert.ok(shade.rasp.amount < dry.rasp.amount)
})

test('two small snails graze damp stone, withdraw from a splash and leave a narrow, recoverable trail', () => {
  const p = createPool()
  const start = structuredClone(p.snails)
  advanceSteps(p, 2900)
  for (const [i, s] of p.snails.entries()) {
    assert.ok(s.active > 0.74)
    assert.ok(distance(s, start[i]) > 0.13)
    assert.equal(s.y, surface(s.x, s.z))
    assert.ok(distance(s, sites[i]) < 0.4)
    const stain = p.grazed.filter((n, j) => Math.floor(j / TILE) % sites.length === i && n > 0)
    assert.ok(stain.length > 40 && stain.length < (TILE * TILE) / 6)
  }
  const [a, b] = p.snails
  act(p, { type: 'splash', x: a.x, z: a.z })
  advanceSteps(p, 30)
  assert.ok(a.active < 0.01 && b.active > 0.88)
  const at = a.angle
  advanceSteps(p, 90)
  assert.equal(a.angle, at)
  p.level = p.wet = 0
  for (let i = 0; i < 7600; i++) {
    p.time = ++p.tick * STEP
    graze(p, STEP)
  }
  assert.ok(p.grazed.every((n) => !n))
})

test('sunlit wet pores grow over a rasp sooner than shaded or exposed stone', () => {
  const p = advanceSteps(createPool(27), 2520)
  function recover(day, wet) {
    const q = { tick: p.tick, snails: [], grazed: p.grazed.slice(), day, wet }
    for (let i = 0; i < 120; i++) {
      q.tick += 30
      graze(q, 30 * STEP)
    }
    return q.grazed
  }
  const bright = recover(1, 1.59),
    dim = recover(0, 1.59),
    dry = recover(1, 0)
  const bare = (map) => map.reduce((total, n) => total + n, 0)
  assert.ok(bare(bright) < bare(dim) && bare(dim) < bare(dry))
  assert.ok(bright.some((n, i) => n === 0 && dry[i] > 50))
  assert.ok(bright.some((n) => n > 90))
})

test('replaying the second exchange restores and regrows its own copy of the algae', () => {
  const p = createPool(),
    clips = exchanges(p)
  while (p.tick < 2000) clips.advance()
  const clip = clips.open('crab-2')
  clip.seek(0)
  const start = clip.pool.grazed.slice()
  clip.seek(Infinity)
  const end = clip.pool.grazed.slice()
  assert.notDeepEqual(start, end)
  assert.notEqual(p.grazed, clip.pool.grazed)
  clip.seek(0)
  assert.deepEqual(clip.pool.grazed, start)
  clip.seek(Infinity)
  assert.deepEqual(clip.pool.grazed, end)
})

test('tapping a snail or anemone follows it with finite macro focus and a clear view', () => {
  const p = createPool(),
    { cover } = createReef({})
  const lens = new Lens(p, { getBoundingClientRect: () => ({ width: 1280, height: 720, left: 0, top: 0 }) }, cover)
  for (let tick = 0; tick <= 6100; tick++) {
    step(p)
    if (tick % 500) continue
    for (const o of [...p.snails, p.anemones[0]]) {
      lens.select(o.id)
      lens.update(0, true)
      assert.ok(lens.autofocus().toArray().every(Number.isFinite))
      const point = new Vector3(o.x, o.y + (o.r ? o.r * (0.14 + 0.42 * o.open) : 0.21 * o.size), o.z)
      const screen = point.clone().project(lens.camera)
      assert.ok(Math.abs(screen.x) < 0.5 && Math.abs(screen.y) < 0.5)
      assert.equal(lens.pick((screen.x + 1) * 640, (1 - screen.y) * 360)?.id, o.id)
    }
  }
})
