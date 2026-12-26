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
  Vector3,
} from 'three'
import { coastVisibility } from '../src/scene/coast.js'
import { Patch } from '../src/scene/geometry.js'
import { Lens } from '../src/scene/lens.js'
import { createReef } from '../src/scene/reef.js'
import { createShore } from '../src/scene/shore.js'
import { createPool } from '../src/sim/pool.js'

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
