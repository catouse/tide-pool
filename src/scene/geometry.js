import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
} from 'three'
import { TAU } from '../sim/math.js'

const colors = new Map()
export function pigment(hex) {
  if (hex?.isColor) return hex
  if (!colors.has(hex)) colors.set(hex, new Color(hex))
  return colors.get(hex)
}

// Assemble an entire patch of small surfaces into one indexed draw.
export class Patch {
  p = []
  c = []
  uv = []
  index = []

  add(x, y, z, tint, u = 0, v = 0, shade = 1) {
    const color = pigment(tint)
    this.p.push(x, y, z)
    this.c.push(color.r * shade, color.g * shade, color.b * shade)
    this.uv.push(u, v)
  }

  grid(cols, rows, vertex, wrap = false, poles = false) {
    const offset = this.p.length / 3,
      width = wrap ? cols : cols + 1
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i < width; i++) {
        vertex(i / cols, j / rows, i, j)
        if (j === rows || i === cols) continue
        const a = offset + j * width + i,
          b = a + 1 === offset + (j + 1) * width ? a + 1 - width : a + 1
        // At a pole, adjacent vertices of the same ring coincide.
        if (!poles || j > 0) this.index.push(a, a + width, b)
        if (!poles || j < rows - 1) this.index.push(b, a + width, b + width)
      }
    }
  }

  oval(x, y, z, rx, ry, rz, tint, columns = 10, rows = 6, yaw = 0, tilt = 0) {
    const s = Math.sin(yaw),
      c = Math.cos(yaw),
      st = Math.sin(tilt),
      ct = Math.cos(tilt)
    this.grid(
      columns,
      rows,
      (u, v) => {
        const f = Math.sin(Math.PI * v),
          a = rx * f * Math.cos(u * TAU)
        const b = ry * Math.cos(Math.PI * v),
          d = rz * f * Math.sin(u * TAU)
        const h = b * ct - d * st,
          l = b * st + d * ct
        this.add(x + a * c + l * s, y + h, z + l * c - a * s, tint, u, v, 1 - 0.52 * v * v)
      },
      true,
      true,
    )
  }

  // Each station is [x, y, z, radius, colour, intensity, optional v]. Transport the ring basis
  // along the centreline so tight bends do not flip the cross section.
  tube(points, sides = 7) {
    const along = new Vector3(),
      right = new Vector3(),
      up = new Vector3()
    this.grid(
      sides,
      points.length - 1,
      (u, v, i, j) => {
        if (!i) {
          const p = points[Math.max(0, j - 1)],
            q = points[Math.min(points.length - 1, j + 1)]
          along.set(q[0] - p[0], q[1] - p[1], q[2] - p[2]).normalize()
          if (!j) up.set(0, Math.abs(along.y) > 0.93 ? 0 : 1, Math.abs(along.y) > 0.93 ? 1 : 0)
          right.crossVectors(along, up).normalize()
          up.crossVectors(right, along).normalize()
        }
        const [x, y, z, r, tint, shade, station = v] = points[j]
        const a = r * Math.cos(u * TAU),
          b = r * Math.sin(u * TAU)
        this.add(
          x + a * right.x + b * up.x,
          y + a * right.y + b * up.y,
          z + a * right.z + b * up.z,
          tint,
          u,
          station,
          shade,
        )
      },
      true,
    )
  }

  geometry() {
    const geo = new BufferGeometry()
    geo.setAttribute('position', new Float32BufferAttribute(this.p, 3))
    geo.setAttribute('color', new Float32BufferAttribute(this.c, 3))
    geo.setAttribute('uv', new Float32BufferAttribute(this.uv, 2))
    geo.setIndex(this.index)
    geo.computeVertexNormals()
    geo.computeBoundingSphere()
    return geo
  }

  mesh(material) {
    return new Mesh(this.geometry(), material)
  }
}

const axis = new Vector3(0, 1, 0),
  scale = new Vector3(),
  pos = new Vector3()
const quat = new Quaternion(),
  matrix = new Matrix4(),
  dir = new Vector3()

export class Instances extends InstancedMesh {
  constructor(geo, mat, count) {
    super(geo, mat, count)
    this.count = 0
  }
  place(x, y, z, w, h, d, rotation, color) {
    pos.set(x, y, z)
    scale.set(w, h, d)
    if (rotation?.isEuler) quat.setFromEuler(rotation)
    else if (rotation?.isQuaternion) quat.copy(rotation)
    else quat.setFromAxisAngle(axis, rotation || 0)
    this.setMatrixAt(this.count, matrix.compose(pos, quat, scale))
    this.setColorAt(this.count++, pigment(color))
  }
  bone(a, b, r, tint, flat = 1) {
    dir.subVectors(b, a)
    const length = dir.length()
    quat.setFromUnitVectors(axis, dir.normalize())
    this.place((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, r, length, r * flat, quat, tint)
  }
  flush() {
    this.instanceMatrix.needsUpdate = true
    if (this.instanceColor) this.instanceColor.needsUpdate = true
    this.boundingSphere = null
  }
}
