import { Box3, Frustum, Matrix4, Vector3 } from 'three'

// The reef and shore are built in world space. Sort only their triangle
// indices, once. Neighbouring cells keep the same vertices and normals.
function partition(mesh) {
  const { geometry, material } = mesh
  const position = geometry.attributes.position
  const indices = geometry.index.array
  const point = new Vector3()
  const cells = Array.from({ length: 12 * 12 }, () => ({ box: new Box3(), count: 0, start: 0 }))
  const cell = (v) => Math.max(0, Math.min(11, Math.floor(v / 1.5) + 6))
  const keys = new Uint8Array(indices.length / 3)
  for (let i = 0; i < indices.length; i += 3) {
    point.fromBufferAttribute(position, indices[i])
    const x = cell(point.x),
      z = cell(point.z)
    // Reverse alternate rows so the two ends meet in the index buffer.
    const id = z * 12 + (z % 2 ? 11 - x : x)
    keys[i / 3] = id
    const tile = cells[id]
    tile.count += 3
    tile.box.expandByPoint(point)
    tile.box.expandByPoint(point.fromBufferAttribute(position, indices[i + 1]))
    tile.box.expandByPoint(point.fromBufferAttribute(position, indices[i + 2]))
  }
  const tiles = cells.filter((t) => t.count)
  let start = 0
  // Include the free ends of blades bent by both water and passing crabs.
  const sway = material.defines?.FRONDS ? new Vector3(0.72, 0.84, 0.64) : mesh.userData.excursion
  if (sway) geometry.boundingSphere.radius += sway.length()
  for (const tile of tiles) {
    if (sway) tile.box.expandByVector(sway)
    tile.start = start
    start += tile.count
    tile.count = 0
  }
  const source = indices.slice()
  for (let i = 0; i < indices.length; i += 3) {
    const tile = cells[keys[i / 3]]
    const dest = tile.start + tile.count
    indices[dest] = source[i]
    indices[dest + 1] = source[i + 1]
    indices[dest + 2] = source[i + 2]
    tile.count += 3
  }
  mesh.material = [material]
  return { geometry, tiles }
}

export function coastVisibility(shore, reef) {
  const batches = [...shore.children, ...reef.children].map(partition)
  const frustum = new Frustum()
  const pv = new Matrix4()
  return (_renderer, _scene, camera) => {
    const shadow = camera.isOrthographicCamera
    if (!shadow)
      frustum.setFromProjectionMatrix(pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    for (const { geometry, tiles } of batches) {
      geometry.clearGroups()
      // Offscreen plants and rocks can still cast shadows into the frame.
      if (shadow) {
        geometry.addGroup(0, geometry.index.count, 0)
        continue
      }
      let run
      for (const { box, start, count } of tiles) {
        if (!frustum.intersectsBox(box)) continue
        // Draw across small gaps to keep the number of calls low.
        if (run && start - run.start - run.count < 6000) run.count = start + count - run.start
        else {
          geometry.addGroup(start, count, 0)
          run = geometry.groups.at(-1)
        }
      }
    }
  }
}
