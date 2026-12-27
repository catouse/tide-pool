import test from 'node:test'
import assert from 'node:assert/strict'
import {
  Box3,
  Frustum,
  Group,
  Matrix4,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Ray,
  Vector3,
} from 'three'
import { coastVisibility } from '../src/scene/coast.js'
import { Patch } from '../src/scene/geometry.js'
import { Lens } from '../src/scene/lens.js'
import { createReef, shadeSpines, urchins } from '../src/scene/reef.js'
import { createShore } from '../src/scene/shore.js'
import { advanceSteps, byId, createPool } from '../src/sim/pool.js'
import { surface } from '../src/sim/habitat.js'

test('arms rest above the actual shingle at the edge of the eastern hollow', () => {
  const shore = createShore({})
  const reef = createReef({}, shore)
  const p = advanceSteps(createPool(), 6200), star = byId(p, 'star-1')
  reef.update(p)
  const stones = shore.getObjectByName('shingle').geometry.attributes.position
  const ray = new Ray(new Vector3(), new Vector3(0, -1, 0))
  let covered = 0
  for (let i = 0; i < stones.count; i++) {
    const x = stones.getX(i), z = stones.getZ(i), y = stones.getY(i)
    if (Math.hypot(x - star.x, z - star.z) > star.r || y < surface(x, z) + 0.008) continue
    ray.origin.set(x, 4, z)
    const d = reef.pick(ray, star)
    if (!Number.isFinite(d)) continue
    assert.ok(4 - d >= y - 0.001, 'stone through arm at ' + [x, y, z])
    covered++
  }
  assert.ok(covered > 100)
})

test('sea stars creep across the relief and rewind without drifting or moving the mussel beds', () => {
  const reef = createReef({})
  const [stars, bed] = reef.root.children
  const points = stars.geometry.attributes.position
  const rest = points.array.slice()
  const stride = points.count / 4
  const at = (i) => new Vector3().fromBufferAttribute(points, i)
  const centres = [0, 1, 2, 3].map((i) => at(i * stride))
  reef.update({ time: 1200 })
  const moved = points.array.slice()
  for (const [i, centre] of centres.entries()) {
    const next = at(i * stride)
    const shift = next.clone().sub(centre)
    assert.ok(shift.length() > 0.2 && shift.length() < 0.6)
    const height = next.y - surface(next.x, next.z)
    assert.ok(height > 0.05 && height < 0.16)
    const tip = i * stride + 13 * 110
    const oldTip = new Vector3().fromArray(rest, 3 * tip)
    assert.ok(at(tip).sub(oldTip).distanceTo(shift) > 0.025)
  }
  reef.update({ time: 1200.5 })
  assert.ok(points.array.every((value, i) => Math.abs(value - moved[i]) < 0.012))
  reef.update({ time: 0 })
  assert.deepEqual(points.array, rest)
  assert.equal(bed.geometry.attributes.position.version, 0)
})

test('only a passing daylight shadow above the crown raises the nearby spines', () => {
  const [x, y, z, r] = urchins[2]
  const light = new Vector3(0.8, 1, -0.5).normalize()
  const shade = new Float32Array(3 * urchins.length)
  const fish = { x: x + 0.9, y: y + 0.5 * r + 1, z: z - 0.5, size: 1 }
  const p = { fish: [fish], day: 1 }
  shadeSpines(p, light, shade)
  assert.ok(shade[6] > 0 && Math.abs(shade[7]) < 1e-6 && shade[8] > 0.8)
  assert.ok(shade.every((v, i) => (i >= 6 && i < 9) || !v))
  shadeSpines({ ...p, day: 0 }, light, shade)
  assert.ok(shade.every((v) => !v))
  fish.x = x
  fish.z = z
  fish.y = y
  shadeSpines(p, light, shade)
  assert.equal(shade[8], 0)
})

test('a swaying frond can enter the frame even when its rest pose is outside', () => {
  const patch = new Patch()
  patch.oval(1.45, 0, -1, 0.04, 0.03, 0.04, 0xffffff)
  const material = new MeshBasicMaterial()
  material.defines = { FRONDS: 1 }
  const reef = new Group()
  const leaf = patch.mesh(material)
  reef.add(leaf)
  const draw = coastVisibility(new Group(), reef)
  const camera = new PerspectiveCamera(90, 1, 0.1, 10)
  draw(null, null, camera)
  assert.equal(leaf.geometry.groups.length, 1)
  camera.position.x = -1
  camera.updateMatrixWorld()
  draw(null, null, camera)
  assert.equal(leaf.geometry.groups.length, 0)
  draw(null, null, new OrthographicCamera())
  assert.equal(leaf.geometry.groups[0].count, leaf.geometry.index.count)
})

test('close views skip unseen triangles and keep the entire coast for the light', () => {
  const shore = createShore({})
  const reef = createReef({})
  const geometries = [...shore.children, ...reef.root.children].map((mesh) => mesh.geometry)
  const total = geometries.reduce((sum, g) => sum + g.index.count, 0)
  const draw = coastVisibility(shore, reef.root)
  const vertex = new Vector3()
  const box = new Box3()
  const pool = createPool()
  for (const [width, height, id] of [
    [1280, 720, 'crab-1'],
    [390, 844, 'snail-1'],
  ]) {
    const lens = new Lens(pool, { getBoundingClientRect: () => ({ width, height }) }, reef.cover)
    lens.select(id)
    lens.update(0, true)
    const { camera } = lens
    draw(null, null, camera)
    const frustum = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    )
    let submitted = 0
    for (const { groups, index, attributes } of geometries) {
      let cursor = 0
      for (const { start, count } of [...groups, { start: index.count, count: 0 }]) {
        assert.ok(start >= cursor && start + count <= index.count)
        for (let i = cursor; i < start; i += 3) {
          box.makeEmpty()
          for (let j = i; j < i + 3; j++)
            box.expandByPoint(vertex.fromBufferAttribute(attributes.position, index.array[j]))
          if (frustum.intersectsBox(box)) assert.fail('visible triangle was skipped')
        }
        submitted += count
        cursor = start + count
      }
    }
    assert.ok(submitted > 0 && submitted < 0.65 * total)
    draw(null, null, new OrthographicCamera())
    for (const g of geometries) {
      assert.deepEqual(g.groups, [{ start: 0, count: g.index.count, materialIndex: 0 }])
    }
  }
})
