import { DynamicDrawUsage, Matrix4, Vector3 } from 'three'
import { surface, waterAt } from '../sim/habitat.js'
import { currentAt } from '../sim/current.js'
import { smooth } from '../sim/math.js'

// A stateless chain of short flexible segments. Rebuilding it from the pose
// keeps contact identical when the user reverses or scrubs a replay.
export function antenna(mesh, stations, side) {
  const rest = stations.map((v) => new Vector3(v[0], v[1], v[2]))
  const curve = rest.map((p) => p.clone())
  const { position, normal } = mesh.geometry.attributes
  position.setUsage(DynamicDrawUsage)
  normal.setUsage(DynamicDrawUsage)
  const inverse = new Matrix4(),
    v = {},
    near = []
  const tangent = new Vector3(),
    across = new Vector3(),
    up = new Vector3(),
    radial = new Vector3()
  const desired = new Vector3(),
    delta = new Vector3(),
    outward = new Vector3()
  const ring = Array.from({ length: 6 }, (_, i) => [Math.cos((i * Math.PI) / 3), Math.sin((i * Math.PI) / 3)])
  mesh.frustumCulled = false
  return (p, c) => {
    mesh.updateWorldMatrix(true, false)
    const transform = mesh.matrixWorld
    inverse.copy(transform).invert()
    const base = curve[0].copy(rest[0]).applyMatrix4(transform)
    const flow = currentAt(p, base.x, base.z, v)
    const wet = smooth(-0.09, 0.17, waterAt(p, base.x, base.z) - base.y)
    near.length = 0
    for (const s of p.shells) {
      if (s.owner === c.id) continue
      const radius = 0.85 * c.size + 0.49 * s.size
      if ((s.x - base.x) ** 2 + (s.z - base.z) ** 2 < radius * radius) near.push(s)
    }
    for (let i = 1; i < curve.length; i++) {
      const k = i / (curve.length - 1),
        at = curve[i],
        last = curve[i - 1]
      const length = rest[i].distanceTo(rest[i - 1]) * c.size * (1 - 0.64 * c.tuck)
      desired.copy(rest[i]).applyMatrix4(transform)
      desired.x +=
        k * k * c.size * (0.147 * wet * flow.x + 0.021 * side * Math.sin(p.time * 4.73 - k * 5.2 + side))
      desired.z += k * k * c.size * 0.147 * wet * flow.z
      desired.y += k * k * c.size * 0.028 * Math.cos(3.23 * p.time - k * 4.6 + side)
      delta.subVectors(desired, last).setLength(length)
      at.copy(last).add(delta)
      for (const s of near) {
        // The tip may probe the mouth but slides outwards over the shoulder.
        outward.subVectors(at, s)
        const along = outward.x * Math.sin(s.yaw) + outward.z * Math.cos(s.yaw)
        const radius = (0.404 - 0.096 * smooth(0.11, 0.29, along / s.size)) * s.size
        if (outward.lengthSq() >= radius * radius) continue
        outward.normalize()
        const push = outward.dot(delta)
        delta.addScaledVector(outward, -Math.min(push, 0))
        // Prefer an upward tangent when probing straight into the side.
        delta.y += 0.17 * length
        at.copy(last).add(delta.setLength(length))
        outward.subVectors(at, s)
        if (outward.lengthSq() < radius * radius) at.copy(s).add(outward.setLength(radius))
      }
      const ground = surface(at.x, at.z) + 0.006 * c.size
      // Turn up a vertical face rather than stretching to the top of it.
      if (ground > at.y && ground - last.y > length * 0.8) {
        at.copy(last)
        at.y += length
      } else at.y = Math.max(at.y, ground)
    }
    // Transport the cross sections without twisting the filament.
    for (const a of curve) a.applyMatrix4(inverse)
    up.set(0, 1, 0)
    for (let i = 0; i < curve.length; i++) {
      tangent.subVectors(curve[Math.min(i + 1, curve.length - 1)], curve[Math.max(0, i - 1)]).normalize()
      if (Math.abs(tangent.dot(up)) > 0.995) up.set(1, 0, 0)
      across.crossVectors(tangent, up).normalize()
      up.crossVectors(across, tangent).normalize()
      const at = curve[i],
        r = stations[i][3]
      for (let j = 0; j < ring.length; j++) {
        radial.copy(across).multiplyScalar(ring[j][0]).addScaledVector(up, ring[j][1])
        position.setXYZ(i * 6 + j, at.x + r * radial.x, at.y + r * radial.y, at.z + r * radial.z)
        normal.setXYZ(i * 6 + j, radial.x, radial.y, radial.z)
      }
    }
    position.needsUpdate = normal.needsUpdate = true
    return curve
  }
}
