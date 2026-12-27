import { Euler, PerspectiveCamera, Ray, Raycaster, Vector3 } from 'three'
import { bearing, clamp, delta, distance, mix, smooth } from '../sim/math.js'
import { byId, groomingStart } from '../sim/pool.js'
import { transferProgress } from '../sim/choice.js'
import { ballast, raiseAt } from '../sim/shell-fill.js'
import { bed, surface, waterAt } from '../sim/habitat.js'
import { ledges } from '../sim/runoff.js'
import { crowns, mussels, starPose, stars } from '../sim/reef-life.js'

const origin = new Vector3(0, 0.34, 0)
const world = new Vector3()
const eye = new Vector3()
const aim = new Vector3()
const front = new Vector3()
const ray = new Raycaster()
const sight = new Ray()
const shellRotation = new Euler()
const tail = new Vector3()
const nose = new Vector3()

// A low swimmer can disappear behind the near edge of a shell even
// when the ray to its centre clears the spire.
function overShell(p, s, x, z, margin = 0) {
  const dx = s.x - p.x, dz = s.z - p.z
  const along = dx * x + dz * z, across = dx * z - dz * x
  const radius = 0.49 * s.size + margin
  if (along <= 0 || Math.abs(across) >= radius) return 0
  const near = along - Math.sqrt(radius * radius - across * across)
  return (s.y + 0.39 * s.size - p.y) / Math.max(0.015, near)
}

function rivalAt(pool, crab, shell) {
  if (!shell || crab.returning || crab.state === 'exchange') return
  return byId(pool, crab.rival) ?? pool.crabs.find((o) => o.rival === crab.id && o.watching === shell.id)
}

export class Lens {
  camera = new PerspectiveCamera(43, 1, 0.035, 54)
  center = origin.clone()
  target = origin.clone()
  focus = new Vector3()
  follow = null
  yaw = 0
  tilt = 0.984
  radius = 10.18
  heading = 0
  elevation = 0.984
  range = 10.18
  factor = 1
  manual = false

  constructor(pool, canvas, cover = surface) {
    this.pool = pool
    this.canvas = canvas
    this.cover = cover
    this.camera.layers.enable(1)
    this.resize()
    this.home()
    this.update(0, true)
  }

  resize() {
    const { width, height } = this.canvas.getBoundingClientRect()
    if (this.camera.aspect !== width / height) this.heldTick = null
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.wide = clamp(14.35 / this.camera.aspect, 7.84, 11.52)
    this.compact = 1 - smooth(305, 635, height)
    if (!this.manual && !this.follow) this.range = this.wide
  }

  home() {
    this.heldTick = null
    this.scenic = false
    this.lastBite = null
    this.flight = null
    this.follow = this.exchange = null
    this.manual = false
    this.factor = 1
    this.target.copy(origin)
    this.heading = 0
    this.elevation = 0.984
    this.range = this.wide
  }

  select(id) {
    this.heldTick = null
    this.scenic = false
    this.lastBite = null
    this.flight = null
    const obj = byId(this.pool, id)
    if (!obj) return this.home()
    if (obj.owner) return this.select(obj.owner)
    this.follow = id
    this.probe = obj.probe?.id
    this.manual = false
    this.exchange = null
    this.factor = 1
    this.elevation = obj.species === 'fish' ? 0.65 : obj.species ? 0.94 : 0.71
    if (obj.species === 'shrimp') this.elevation = 0.66
    if (obj.species === 'star') this.elevation = 1.05
    if (obj.species === 'mussel') this.elevation = 0.77
    this.heading = obj.species === 'kelp' ? this.yaw : this.clearAngle(obj.yaw, obj)
  }

  watch(id, reduced) {
    this.select(id)
    if (id) {
      this.scenic = true
      this.factor = 1.12
      const subject = byId(this.pool, id)
      if (subject?.species === 'snail' && !subject.trip) {
        const edge = ledges.find((r) => distance(r, subject) < 1.68)
        if (edge) {
          // Look across the ridge from the open side. Looking along it
          // would hide the lower ledge behind the grazing snail.
          const side = bearing(subject, edge) + Math.PI / 2
          this.heading = Math.cos(side - bearing(subject, origin)) > 0 ? side : side + Math.PI
        }
      }
      this.compose()
    }
    if (reduced) return this.update(0, true)
    const travel = this.center.distanceTo(this.target)
    this.flight = {
      tilt: this.tilt,
      progress: 0,
      arch: 0,
      age: 0,
      duration: clamp(1.28 + travel * 0.19 + Math.abs(this.range - this.radius) * 0.092, 1.5, 3.14),
      lift: Math.min(4.25, travel * 0.92) * (1 - smooth(4, 9, Math.max(this.radius, this.range))),
    }
  }

  // Pick a side once, when the subject or the intended shell changes.
  // Check sight lines to both the crab and the shell at its landing point.
  clearAngle(direction, c, shell) {
    // Look across the small claw when a long rest leaves time for grooming.
    const start = groomingStart(c)
    const side = c.groom || (Number.isFinite(start) && c.elapsed < start) ? 1 : -1
    // Predict the side the lip will pass through once the crab raises it.
    // Pick it on the approach so the view never flips during a pour.
    const heavy = shell && c.shell && !c.returning && (c.heft || ballast(shell, waterAt(this.pool, shell.x, shell.z)) >= 0.12)
    const fromLip = heavy ? delta(direction, c.state === 'inspect' ? c.targetYaw : shell.yaw) > 0 : shell?.burial > 0.012
    const offsets = shell
      ? c.species === 'snail'
        ? [2.35, -2.35, 2.16, -2.16]
        : fromLip
          ? [1.55, 1.87, 1.27, -1.69, -1.38, -1.91] // Keep the raking claw on the near side.
          : [-1.69, -1.38, -1.91, 1.55, 1.87, 1.27]
      : c.shell
        ? [side * 0.72, -side * 0.72, 0, side * 1.38, -side * 1.38]
        : c.species === 'snail'
          ? [-1.09, 1.09, -0.52, 0.52, 0]
          : [-0.41, 0.41, 0]
    const points = [{ x: c.x, y: c.y + (c.shell ? 0.22 * c.size : 0), z: c.z }]
    if (c.species === 'star' && c.probe) {
      offsets.push(-0.93, 0.93, -1.6, 1.6, -2.2, 2.2)
      points.push({ x: c.probe.x, y: c.probe.y + c.probe.w, z: c.probe.z })
    }
    if (c.species === 'mussel' || c.species === 'urchin') {
      offsets.reverse()
      offsets.push(-0.96, 0.96, -1.4, 1.4)
    }
    // A gap down the centre alone can still hide the head and tail.
    const loose = !c.shell && !c.species
    if (loose) offsets.push(-1.25, 1.25, -2.2, 2.2, Math.PI)
    const shrimp = c.species === 'shrimp'
    const swimmer = c.species === 'fish' || shrimp
    if (swimmer) {
      offsets.unshift(-1.36, 1.36, -2.25, 2.25)
      const length = shrimp ? 0.35 : 0.12
      for (const d of [-length * c.size, length * c.size])
        points.push({ x: c.x + d * Math.sin(c.yaw), y: c.y, z: c.z + d * Math.cos(c.yaw) })
      const scrap = byId(this.pool, c.meal)
      if (scrap) points.push(scrap)
    }
    if (shell) points.push({ x: shell.x, y: bed(shell.x, shell.z) + 0.22 * shell.size, z: shell.z })
    if (heavy) offsets.splice(3, 0, fromLip ? 2.13 : -2.13)
    let best = Infinity,
      heading = direction
    for (const offset of offsets) {
      const yaw = direction + offset
      const x = Math.sin(yaw),
        z = Math.cos(yaw)
      let slope = Math.tan(0.67)
      for (const p of points) {
        for (let d = 0.26 * c.size; d < 3.5 * c.size; d += 0.095) {
          slope = Math.max(slope, (this.cover(p.x + x * d, p.z + z * d) + 0.095 - p.y) / d)
        }
        if (swimmer) {
          for (const f of this.pool.fish) {
            if (f === c) continue
            const dx = f.x - p.x, dz = f.z - p.z
            const along = dx * x + dz * z
            if (along < 0.035 || Math.abs(dx * z - dz * x) > 0.15 * f.size) continue
            slope = Math.max(slope, (f.y + 0.13 * f.size - p.y) / along)
          }
        }
        // Treat neighbouring spires as foreground, but keep the shells
        // involved in this exchange in the composition.
        if (shrimp || loose) {
          for (const s of this.pool.shells) if (s !== c) slope = Math.max(slope, overShell(p, s, x, z))
        }
        if (!shell) continue
        for (const s of this.pool.shells) {
          if (s.owner === c.id || s === shell || s.falling) continue
          const dx = s.x - p.x,
            dz = s.z - p.z
          const along = dx * x + dz * z
          if (along < 0.12 || Math.abs(dx * z - dz * x) > 0.46 * s.size) continue
          slope = Math.max(slope, (s.y + 0.39 * s.size - p.y) / along)
        }
      }
      const deviation = swimmer ? Math.abs(Math.abs(offset) - 1.36) : Math.abs(delta(offset, offsets[0]))
      const score = Math.atan(slope) + (shrimp ? 0.12 : 0.052) * deviation
      if (score < best) {
        best = score
        heading = yaw
      }
      if (best < 0.68) break
    }
    return heading
  }

  // The large pincer traces the upper lip. Look ahead about a tail beat
  // along each minnow's course, including its full length. Choose a clear
  // sight line just once, so successive fish don't rock the camera.
  protectLip(s) {
    if (this.lipTilt) {
      this.elevation = this.lipTilt
      return
    }
    const chipped = s.chipped || s.nicked
    sight.origin.set(0.23, chipped ? 0.16 : 0.07, 0.31)
      .applyEuler(shellRotation.set(s.pitch, s.yaw, s.roll, 'YXZ'))
      .multiplyScalar(s.size).add(s)
    const gap = (tilt) => {
      const r = this.range * Math.cos(tilt)
      sight.direction.set(Math.sin(this.heading) * r, Math.sin(tilt) * this.range, Math.cos(this.heading) * r)
        .add(this.target).sub(sight.origin).normalize()
      let clear = 1
      for (const f of this.pool.fish) {
        if (f.y < sight.origin.y - 0.1 * f.size || distance(f, sight.origin) > this.range) continue
        front.set(Math.sin(f.yaw), 0, Math.cos(f.yaw))
        tail.copy(f).addScaledVector(front, -0.17 * f.size)
        nose.copy(f).addScaledVector(front, 0.18 * f.size + 0.14)
        // A fish about to swim across the spire rises to clear it.
        const top = s.y + 0.45 * s.size + 0.084 * f.size
        if (top + 0.086 * f.size < this.pool.level && distance(nose, s) < 0.44 * s.size + 0.16 * f.size)
          nose.y = tail.y = Math.max(top, f.y)
        clear = Math.min(clear, sight.distanceSqToSegment(tail, nose) / (f.size * f.size))
      }
      return clear
    }
    const blocked = gap(this.elevation)
    if (blocked >= 0.13 ** 2) return
    // Looking lower can expose the lip to a foreground rock. Rise on
    // the same side of the action and let the normal orbit damping apply.
    const above = this.elevation + 0.5
    if (gap(above) > Math.max(blocked, 0.105 ** 2)) this.elevation = this.lipTilt = above
  }

  // Keep the empty lip between the crab leaving it and a neighbour on
  // the far side. Use visible positions, never the eventual winner.
  handoff(s) {
    const visit = s.lastVisit
    const left = byId(this.pool, visit.owner)
    if (left?.previousShell !== s.id || s.rolling) return 0
    const near = 1 - smooth(1.55, 2.65, distance(left, s) / left.size)
    const hold = near * (1 - smooth(9, 13, this.pool.time - visit.time))
    if (!hold) return 0
    let other, gap = 3.65 * s.size
    for (const crab of this.pool.crabs) {
      if (crab === left || (crab.x - s.x) * (left.x - s.x) + (crab.z - s.z) * (left.z - s.z) > 0) continue
      const d = distance(s, crab)
      if (d < gap) {
        other = crab
        gap = d
      }
    }
    const a = byId(this.pool, left.shell)
    const b = other ? byId(this.pool, other.shell) : s
    const portrait = this.camera.aspect < 1.04
    if (!this.manual) {
      const axis = portrait ? bearing(b, left) : bearing(s, left) - Math.PI / 2
      this.heading = axis + (Math.cos(axis - this.heading) < 0 ? Math.PI : 0)
      this.elevation = mix(0.8, portrait ? 1.34 : 1.03, hold)
    }
    this.target.lerp(aim.copy(a).lerp(b, 0.5), (portrait ? 0.84 : 0.55) * hold)
    const width = distance(a, b) + 0.61 * (a.size + b.size)
    if (portrait) {
      const inset = 0.112 * width * hold
      this.target.x += Math.sin(this.heading) * inset
      this.target.z += Math.cos(this.heading) * inset
    }
    return width * (portrait ? 1.56 : Math.max(0.92, 1.34 / this.camera.aspect)) * hold
  }

  compose() {
    const c = byId(this.pool, this.follow)
    if (!c && this.follow?.startsWith('kelp-')) {
      const meal = this.pool.finished.find((m) => m.id === this.follow)
      // The untouched half can wash out while the tip is still ashore.
      const sibling = meal?.fragment ?? this.pool.food.find((f) => f.bites &&
        (f.torn?.from === this.follow || f.fragment === this.follow))?.id
      if (sibling && byId(this.pool, sibling)) {
        this.follow = sibling
        return this.compose()
      }
      if (!meal?.eater) return this.home()
      this.follow = meal.eater
      this.lastBite = { remaining: 2.6, tick: this.pool.tick }
      return this.compose()
    }
    if (!c) return this.home()
    const worn = byId(this.pool, c.shell)
    const target = byId(this.pool, c.target ?? c.watching) ??
      this.pool.shells.find((s) => s.offeredTo === c.id && s.falling)
    const lift = target?.falling ? Math.max(0, target.y - bed(target.x, target.z) - 0.32 * target.size) : 0
    if (c.owner) {
      this.select(c.owner)
      return this.compose()
    }
    const minnow = c.species === 'fish' && !this.scenic
    const shrimp = c.species === 'shrimp'
    let handoff = 0,
      span = (minnow ? 0.84 : 1.77) * c.size,
      context = 0
    if (!worn) {
      const raised = c.species === 'snail' || c.species === 'anemone' || c.species === 'urchin'
      this.target.set(c.x, c.y + (raised ? 0.238 * c.size : c.w ? 0.64 * c.w : 0), c.z)
      if (this.scenic && c.chasing) {
        const food = byId(this.pool, c.chasing)
        if (food) {
          const gap = this.target.distanceTo(food)
          const near = 1 - smooth(0.73, 1.84, gap)
          this.target.lerp(food, 0.36 * near)
          span = Math.max(span, (0.66 * c.size + gap) * near)
        }
      }
      if (c.lastVisit) handoff = this.handoff(c)
      if (shrimp) {
        // Include both ends of the long antennae without chasing a
        // reversing tail. Reframe once for the pinch at the food.
        const strip = byId(this.pool, c.meal)
        if (!this.manual && strip && this.probe !== strip.id) {
          this.probe = strip.id
          this.heading = this.clearAngle(bearing(c, strip), c)
        }
        if (strip) this.target.lerp(strip, 0.19)
        span = 1.39 * c.size
      }
      if (c.species === 'star' && c.probe) {
        if (!this.manual && c.probe.id !== this.probe) {
          this.probe = c.probe.id
          this.heading = this.clearAngle(c.yaw, c)
        }
        this.target.lerp(c.probe, 0.18 * c.reach)
      }
      if (c.species === 'snail' && c.trip) {
        const shell = byId(this.pool, c.trip.shell)
        const near = 1 - smooth(0.14, 0.6, distance(c, c.trip))
        if (near && shell && !shell.owner && distance(c.trip, shell) < 0.7) {
          if (!this.manual && this.probe !== shell.id) {
            this.probe = shell.id
            this.heading = this.clearAngle(bearing(c.trip, c.trip.mouth), c, shell)
            this.elevation = 0.5
          }
          this.target.lerp(shell, 0.39 * near)
          span = Math.max(span, near * (distance(c, shell) + 0.56 * (c.size + shell.size)))
        }
      } else if (this.scenic && c.species === 'snail') {
        // The camera rests on a patch of reef. Let the snail wander within
        // it and leave the neighbouring ledge and its drips in the shot.
        const edge = ledges.find((r) => distance(r, c) < 1.68)
        if (edge) {
          this.target.lerp(edge, 0.36)
          span = Math.max(span, distance(c, edge) + 0.62)
        }
      }
      if (c.species === 'kelp') {
        const holder = byId(this.pool, c.heldBy)
        if (holder) {
          this.target.x = mix(c.x, holder.x, 0.32)
          this.target.z = mix(c.z, holder.z, 0.32)
        } else if (!this.manual) {
          // Start turning before the blade sinks behind a spire. Stop on
          // the first clear side instead of orbiting with the current.
          aim.set(c.x, Math.max(surface(c.x, c.z), c.y - 0.71), c.z)
          const x = Math.sin(this.heading), z = Math.cos(this.heading)
          for (const s of this.pool.shells) {
            if (overShell(aim, s, x, z, 0.08) < 1.12) continue
            const turn = delta(this.heading, bearing(s, c))
            this.heading += turn - Math.sign(turn) * 1.05
            break
          }
        }
      }
      span *= 0.84
    } else {
      // Retain both shells through the instant ownership changes, then
      // ease back to a single subject as the crab settles in.
      this.target.set(mix(c.x, worn.x, 0.15), c.y + 0.24 * c.size, mix(c.z, worn.z, 0.15))
      const trial = c.state === 'trial'
      const old =
        !target && (trial || (c.state === 'settle' && c.elapsed < 1.6)) ? byId(this.pool, c.previousShell) : null
      if (target || old) {
        const left = old ?? worn,
          right = target ?? worn
        const hold = trial
          ? 1 - smooth(1.75, 2.5, distance(left, right) / c.size)
          : old
            ? 1 - smooth(0.25, 1.6, c.elapsed)
            : 1
        // Keep the original screen direction even when the crab doubles
        // back. Crossing this axis puts the empty shell in front of its face.
        const reversed = c.returning || (old && c.returned)
        const pair = reversed ? left.id : right.id
        if (pair !== this.exchange) {
          this.exchange = pair
          this.lipTilt = 0
          if (!this.manual) {
            const dir = old || c.state === 'exchange' ? c.startYaw : bearing(c, target)
            this.heading = this.clearAngle(reversed ? dir + Math.PI : dir, c, target ?? old)
          }
        }
        if (!this.manual) {
          const raised = c.heft ? raiseAt(c.elapsed / c.wait) : 0
          this.elevation = 0.79 + 0.22 * smooth(0, 1, lift) - 0.22 * raised
          if (trial || reversed) {
            const axis = reversed ? bearing(right, left) : bearing(left, right)
            const side = delta(axis, this.heading) < 0 ? -1 : 1
            this.heading = axis + (side * Math.PI) / 2
            this.elevation = reversed ? 0.96 : 0.89
          }
        }
        const width = distance(left, right) + 0.54 * (left.size + right.size)
        span = mix(span, Math.max(span, width), hold)
        const height = Math.min(right.y, bed(right.x, right.z) + 0.37 * c.size)
        this.target.x = mix(this.target.x, (left.x + right.x) * 0.5, hold)
        this.target.y = mix(this.target.y, (left.y + height + c.y + 0.13 * c.size) / 3, hold)
        this.target.y += 0.42 * lift
        this.target.z = mix(this.target.z, (left.z + right.z) * 0.5, hold)
        const rival = !this.manual && rivalAt(this.pool, c, target)
        if (rival) {
          // Keep both approaches visible. In portrait the two crabs read
          // better along the long axis of the screen than side by side.
          const back = byId(this.pool, rival.shell)
          const line = bearing(worn, back)
          const portrait = this.camera.aspect < 0.8
          const axis = line + (portrait ? 0 : Math.PI / 2)
          this.heading = axis + (Math.cos(axis - this.heading) < 0 ? Math.PI : 0)
          this.elevation = portrait ? 1.15 : 0.94
          this.target.set(
            (worn.x + back.x + 0.52 * right.x) / 2.52,
            (worn.y + back.y + right.y) / 3,
            (worn.z + back.z + 0.52 * right.z) / 2.52,
          )
          const extent = distance(worn, back) + 0.6 * (worn.size + back.size)
          span = Math.max(span, extent * (portrait ? 0.69 : 1.08), 2 * distance(this.target, right) + right.size)
          context = 1
        } else if (!this.manual && c.choice && c.state !== 'exchange') {
          const first = byId(this.pool, c.choice.id === c.target ? c.choice.other : c.choice.id)
          // Keep the shell that was set down in the same view, then
          // close in on the working claws. Don't chase a departing rival.
          if (first && distance(first, right) < 2.85 * c.size) {
            context = c.state === 'inspect' ? 1 - smooth(0, 1.36, c.elapsed) : 1
            this.target.lerp(first, 0.31 * context)
            this.elevation += 0.33 * context
            const extent = Math.max(distance(this.target, first) + 0.55 * first.size,
              distance(this.target, left) + 0.55 * left.size, distance(this.target, right) + 0.55 * right.size)
            span = mix(span, Math.max(span, 2 * extent), context)
          }
        } else if (this.scenic && c.state === 'inspect') {
          const neighbour = this.pool.crabs.find((other) => {
            if (other === c || distance(other, c) > 3.7 * c.size) return false
            if (other.watching === worn.id || other.watching === target.id) return true
            return other.state === 'walk' && other.goal && distance(other.goal, worn) + 0.15 < distance(other, worn)
          })
          if (neighbour) {
            const dx = neighbour.x - this.target.x,
              dz = neighbour.z - this.target.z
            const behind = -dx * Math.sin(this.heading) - dz * Math.cos(this.heading)
            const walking = neighbour.state === 'walk' ? smooth(0, 0.63, neighbour.elapsed) : 1
            context = walking * smooth(0, 0.63, behind) * (1 - smooth(0.6, 0.96, c.elapsed / c.wait))
            this.target.x += dx * 0.16 * context
            this.target.z += dz * 0.16 * context
            span *= 1 + context * 0.31
          }
        }
      } else {
        this.exchange = null
        if (!this.manual && c.state !== 'settle') {
          const diff = delta(this.heading, c.yaw)
          if (Math.abs(diff) > 1.46) this.heading = c.yaw - Math.sign(diff) * 1.21
        }
      }
    }
    const turn = c.state === 'exchange' ? Math.sin(Math.PI * transferProgress(c)) : 0
    // Leave room below the feet for the observation toolbar. As the
    // animal comes clear of its shell, its claws reach towards the camera.
    const lead = (0.077 + 0.154 * turn + 0.076 * this.compact) * c.size
    this.target.x += Math.sin(this.heading) * lead
    this.target.z += Math.cos(this.heading) * lead
    this.target.y -= (0.023 + 0.047 * this.compact) * c.size
    const tangent = Math.tan((this.camera.fov * Math.PI) / 360)
    const ridge = this.scenic && c.species === 'snail' && !c.trip ? 1.69 : 0
    const height = ((minnow ? 1.37 : shrimp ? 1.66 : 2.84) + ridge + 0.24 * turn + 0.79 * context + 1.04 * this.compact) * c.size + lift
    let framing = Math.max(height, handoff, span / (1.7 * tangent * this.camera.aspect) + 0.74 * lift, span * 0.85)
    if (lift) {
      // Fit the raised shell against the top of the frustum, including a
      // margin for the spire. The far bank can force a steeper side view.
      const along =
        (target.x - this.target.x) * Math.sin(this.heading) + (target.z - this.target.z) * Math.cos(this.heading)
      const above = target.y - this.target.y
      const sn = Math.sin(this.elevation),
        cs = Math.cos(this.elevation)
      const depth = above * sn + along * cs
      const top = above * cs - along * sn + 0.61 * target.size
      const fit = depth + top / (tangent * 0.78)
      framing = mix(framing, Math.max(fit, framing), smooth(0, 0.28, lift))
    }
    this.range = Math.min(this.wide * 1.12, this.factor * framing)
    if (!this.manual && target && !context && !c.returning && !target.falling) {
      if (c.state === 'inspect' || c.state === 'dig' || c.state === 'exchange') this.protectLip(target)
    }
  }

  snapshot() {
    const yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw))
    return [...this.center.toArray(), yaw, this.tilt, this.radius, this.factor, this.camera.aspect, this.manual]
  }

  restore([x, y, z, yaw, tilt, radius, factor, aspect, manual]) {
    this.manual = manual
    this.factor = factor
    this.heading = this.yaw = yaw
    this.elevation = this.tilt = tilt
    if (Math.abs(this.camera.aspect - aspect) > 0.001 && (this.follow || !manual)) {
      // A portrait viewer should still see both shells and the crab.
      if (!this.follow) this.home()
      return this.update(0, true)
    }
    this.center.set(x, y, z)
    this.target.copy(this.center)
    this.range = this.radius = radius
    this.heldTick = this.pool.tick
    this.projectView()
  }

  update(dt, snap = false) {
    if (this.heldTick === this.pool.tick) return false
    this.heldTick = null
    if (this.lastBite && this.pool.tick !== this.lastBite.tick) {
      this.lastBite.tick = this.pool.tick
      this.lastBite.remaining -= dt
      if (this.lastBite.remaining <= 0) {
        if (this.manual) this.lastBite = null
        else this.home()
      }
    }
    if (this.follow) this.compose()
    const shrimp = this.follow === this.pool.shrimp?.id
    const swimming = (this.follow?.startsWith('fish-') || shrimp) && !this.scenic && !this.manual
    const damping = snap ? 1 : 1 - Math.exp(-dt * (this.manual ? 17 : swimming ? 12 : 6.9))
    const flight = this.flight
    let elevation = this.elevation
    if (flight && !snap) {
      flight.age += dt
      const t = smooth(0, flight.duration, flight.age)
      // Integrate only the remaining fraction. A moving target can change
      // course during the approach, especially at accelerated tide speeds.
      const approach = Math.min(damping, (t - flight.progress) / (1 - flight.progress))
      this.center.lerp(this.target, approach)
      this.yaw += clamp(delta(this.yaw, this.heading) * approach, -1.8 * dt, 1.8 * dt)
      const arch = 4 * t * (1 - t) * flight.lift
      this.radius = mix(this.radius - flight.arch, this.range, approach) + arch
      flight.arch = arch
      flight.progress = t
      elevation = mix(flight.tilt, this.elevation, t)
      if (t >= 1) this.flight = null
    } else {
      // A crab can spot a shell several body lengths away in a single
      // tick. Pull back and reframe together, especially on narrow screens.
      const tracking = this.follow && !this.manual && !snap
      const gap = Math.max(0.001, Math.abs(this.range - this.radius), this.center.distanceTo(this.target) * 2)
      const speed = swimming ? 7.2 : Math.min(7.2, this.radius * 1.55)
      const follow = tracking ? Math.min(damping, dt * speed / gap) : damping
      this.center.lerp(this.target, follow)
      const limit = this.manual || snap ? Math.PI : (tracking ? 1.8 : 2.5) * dt
      this.yaw += clamp(delta(this.yaw, this.heading) * follow, -limit, limit)
      this.radius = mix(this.radius, this.range, follow)
    }
    let tilt = clamp(elevation, 0.495 + 0.285 * smooth(3.4, 9, this.radius), 1.49)
    const c = this.center
    const x = Math.sin(this.yaw),
      z = Math.cos(this.yaw)
    // Keep the original side of the shot as the shrimp swims past a
    // rolling shell. Reserve a little width for its trailing fan.
    if ((shrimp || this.follow?.startsWith('kelp-')) && !this.manual) {
      let slope = 0
      for (const s of this.pool.shells) slope = Math.max(slope, overShell(c, s, x, z, shrimp ? 0.14 : 0.03))
      tilt = Math.max(tilt, Math.min(1.49, Math.atan(slope)))
    }
    // Lift over the edge of the pool if the line of sight runs into a rock.
    if (this.follow || this.manual) {
      const heightAt = this.manual ? surface : this.cover
      for (let i = 0; i < 8; i++) {
        const reach = Math.cos(tilt) * this.radius
        let blocked = false
        for (let d = 0.32; d <= reach + 0.06; d += 0.145) {
          if (heightAt(c.x + x * d, c.z + z * d) > c.y + Math.tan(tilt) * d - 0.11) {
            blocked = true
            break
          }
        }
        if (!blocked) break
        tilt = Math.min(1.52, tilt + 0.13)
      }
    }
    // The sight line can clear a steep rock in one frame.
    const lift = this.manual || snap ? Math.PI : 1.02 * dt
    this.tilt += clamp((tilt - this.tilt) * damping, -lift, lift)
    const moving =
      !!this.flight ||
      Math.abs(this.radius - this.range) +
        this.center.distanceTo(this.target) +
        Math.abs(delta(this.yaw, this.heading)) +
        Math.abs(this.tilt - tilt) >
        0.0002
    if (!moving) {
      this.center.copy(this.target)
      this.yaw = this.heading
      this.radius = this.range
      this.tilt = tilt
    }
    this.projectView()
    return moving
  }

  projectView() {
    const c = this.center,
      cam = this.camera
    const r = this.radius * Math.cos(this.tilt)
    cam.position.set(
      c.x + Math.sin(this.yaw) * r,
      c.y + this.radius * Math.sin(this.tilt),
      c.z + Math.cos(this.yaw) * r,
    )
    cam.lookAt(c)
    cam.updateMatrixWorld()
    this.closeUp = 1 - smooth(3.5, 8.4, this.radius * Math.min(1, this.camera.aspect * 1.42))
  }

  // Axial depths from the actual rendered pose. Avoid a time-based focus
  // filter: a still frame must look the same after scrubbing in either direction.
  autofocus(crabs, shells) {
    const object = byId(this.pool, this.follow)
    if (!object || this.closeUp < 0.01 || this.flight) return this.focus.set(this.radius, 0.42, 1.36)
    const view = this.camera.matrixWorldInverse
    const size = object.size
    if (object.species === 'snail' && object.reach) {
      const tip = -eye.copy(object.trip.mouth).applyMatrix4(view).z
      return this.focus.set(mix(this.radius, tip, object.reach), 0.32 * size, 1.28 * size)
    }
    if (this.scenic && object.species === 'snail') {
      eye.copy(object).y += 0.23 * size
      return this.focus.set(-eye.applyMatrix4(view).z, 0.39 * size, 1.58 * size)
    }
    if (object.species) return this.focus.set(this.radius - 0.09 * size, 0.22 * size, 1.19 * size)
    const aperture = (id) => {
      const mesh = shells.get(id)
      return -mesh.localToWorld(eye.copy(mesh.geometry.userData.mouth)).applyMatrix4(view).z
    }
    if (!object.shell) {
      return this.focus.set(mix(this.radius, aperture(object.id), 0.78), 0.22 * size, 1.1 * size)
    }
    const index = this.pool.crabs.indexOf(object)
    const left = -crabs.eyePoint(index, -1, eye).applyMatrix4(view).z
    const right = -crabs.eyePoint(index, 1, eye).applyMatrix4(view).z
    const eyes = (left + right) * 0.5
    const prize = byId(this.pool, object.target || object.watching)
    const rival = !this.manual && rivalAt(this.pool, object, prize)
    if (rival) {
      // In a portrait shot the animals often stand at opposite depths.
      // Include both sets of eyes and the contested opening in the sharp band.
      const other = this.pool.crabs.indexOf(rival)
      const a = -crabs.eyePoint(other, -1, eye).applyMatrix4(view).z
      const b = -crabs.eyePoint(other, 1, eye).applyMatrix4(view).z
      const lip = aperture(prize.id)
      const near = Math.min(left, right, a, b, lip), far = Math.max(left, right, a, b, lip)
      return this.focus.set((near + far) / 2, (far - near) / 2 + 0.21 * size, 1.04 * size)
    }
    let weight = 0,
      target = eyes
    if (object.state === 'inspect' || object.state === 'exchange') {
      weight =
        object.state === 'inspect'
          ? smooth(0.045, 0.65, object.elapsed / object.wait)
          : 1 - smooth(0.31, 1, transferProgress(object))
      target = aperture(object.target)
    } else if (object.state === 'decline' && object.elapsed < 0.67 && object.declined) {
      weight = 1 - smooth(0, 0.67, object.elapsed)
      target = aperture(object.declined)
    } else if (object.claw.weight > 0) {
      weight = object.claw.weight * 0.68
      target = -eye.copy(object.claw).applyMatrix4(view).z
    }
    const band =
      0.145 * size +
      0.49 * Math.abs(right - left) +
      (0.24 + 0.36 * (1 - weight)) * weight * Math.abs(eyes - target)
    return this.focus.set(mix(eyes, target, weight), band, 1.04 * size)
  }

  take() {
    this.heldTick = null
    this.scenic = false
    this.lastBite = null
    if (this.manual) return
    if (this.flight) {
      this.flight = null
      this.follow = null
    }
    this.manual = true
    this.heading = this.yaw
    this.elevation = this.tilt
    this.range = this.radius
    this.target.copy(this.center)
  }

  orbit(x, y) {
    this.take()
    this.heading -= x
    this.elevation = clamp(this.elevation + y, 0.495, 1.48)
  }

  pan(x, y) {
    this.take()
    this.follow = null
    const k = this.radius * 0.79,
      a = this.yaw
    this.target.x -= (x * Math.cos(a) + (y * Math.sin(a)) / Math.sin(this.tilt)) * k
    this.target.z += (x * Math.sin(a) - (y * Math.cos(a)) / Math.sin(this.tilt)) * k
    this.limit()
  }

  limit() {
    this.target.x = clamp(this.target.x, -4.84, 4.84)
    this.target.z = clamp(this.target.z, -3.66, 3.32)
    this.target.y = Math.min(1.7, surface(this.target.x, this.target.z, this.pool) + 0.21)
  }

  zoom(amount, x, y) {
    this.take()
    const factor = Math.exp(amount)
    if (this.follow) {
      this.factor = clamp(this.factor * factor, 0.49, 2.45)
    } else {
      const range = clamp(this.range * factor, 1.14, this.wide * 1.12)
      if (x != null && factor < 1) {
        const pt = this.point(x, y, false)
        this.target.lerp(pt, 1 - range / this.range)
        this.limit()
      } else if (factor > 1 && range > this.wide * 0.65) {
        this.target.lerp(origin, smooth(this.wide * 0.65, this.wide, range))
      }
      this.range = range
    }
  }

  get feedingLayer() {
    if (this.closeUp <= 0.55) return 'surface'
    const subject = byId(this.pool, this.follow)
    return subject?.species === 'fish' || subject?.species === 'anemone' ? 'water' : 'bed'
  }

  feedSite(x, y) {
    const layer = this.feedingLayer
    if (layer === 'water') {
      // A submerged camera cannot see a flake dropped on the surface
      // above it. Release it into the water just above the subject instead.
      const o = byId(this.pool, this.follow)
      const level = o.y + (o.r ? 1.34 * o.r : 0.1 * o.size)
      const point = this.point(x, y, true, Math.min(level, this.camera.position.y - 0.085))
      return { x: point.x, y: point.y, z: point.z, sunk: false }
    }
    const point = this.point(x, y, layer === 'surface')
    return { x: point.x, z: point.z, sunk: layer === 'bed' }
  }

  point(x, y, water = true, plane = Infinity) {
    const b = this.canvas.getBoundingClientRect(),
      cam = this.camera
    aim
      .set(((x - b.left) * 2) / b.width - 1, 1 - ((y - b.top) * 2) / b.height, 0.5)
      .unproject(cam)
      .sub(cam.position)
      .normalize()
    // Once the lens is submerged, project the tap onto the bed. A water
    // plane behind the camera would otherwise catch every tap at the lens.
    let lo = 0.01,
      hi = 28
    for (let i = 0; i < 16; i++) {
      const d = (lo + hi) / 2
      world.copy(cam.position).addScaledVector(aim, d)
      const level = water ? Math.min(plane, waterAt(this.pool, world.x, world.z)) : -Infinity
      if (world.y < Math.max(level < cam.position.y ? level : -Infinity, surface(world.x, world.z, this.pool))) hi = d
      else lo = d
    }
    return world
  }

  pick(x, y, touch = false) {
    const b = this.canvas.getBoundingClientRect(),
      cam = this.camera
    let closest = 1.01,
      chosen = null
    // The space between two legs is water, even inside the picking disc.
    // Raycast only close subjects on pointer input. Keep distant animals
    // and small shells easy to tap, especially on narrow screens.
    let detail = null
    if (this.pickable && this.closeUp > 0.5) {
      ray.setFromCamera({ x: 2 * (x - b.left) / b.width - 1, y: 1 - 2 * (y - b.top) / b.height }, cam)
      const hit = ray.intersectObjects(this.pickable, true).find((h) => h.object.visible)
      if (hit) {
        let obj = hit.object
        while (obj && !obj.userData.id) obj = obj.parent
        if (obj) detail = { id: obj.userData.id, distance: hit.distance }
      }
    }
    let reefDepth = Infinity
    const check = (id, px, py, pz, size, solid = false, resident = null) => {
      eye.set(px, py, pz)
      const d = eye.distanceTo(cam.position)
      const projected = (size * b.height * cam.projectionMatrix.elements[5]) / (d * 2)
      const minimum = resident?.species === 'mussel' ? (touch ? 15 : 7) : (touch ? 23 : 13)
      const radius = Math.max(minimum, projected)
      front.copy(eye).project(cam)
      if (front.z < 0 || front.z > 1) return
      const atX = b.left + (front.x + 1) * b.width * 0.5,
        atY = b.top + (1 - front.y) * b.height * 0.5
      const exact = solid && this.pickable && this.closeUp > 0.5 && radius > (touch ? 55 : 32)
      if (exact && detail?.id !== id) return
      if (!solid && detail && d - size > detail.distance) return
      let score = exact ? 0.96 : Math.hypot(x - atX, y - atY) / radius
      let depth = Infinity
      if (resident && score < 1.34 && projected > minimum && this.reefPick) {
        ray.setFromCamera({ x: 2 * (x - b.left) / b.width - 1, y: 1 - 2 * (y - b.top) / b.height }, cam)
        depth = this.reefPick(ray.ray, resident)
        if (depth < Infinity) {
          if (depth >= reefDepth) return
          score = Math.min(0.88, score * 0.73)
        } else if (resident.species === 'star' || !touch || score > 0.72) return
      }
      if (score > closest && !(depth < reefDepth && reefDepth < Infinity)) return
      for (let i = 0.1; i < d - 0.1; i += 0.12) {
        world.lerpVectors(eye, cam.position, i / d)
        if (surface(world.x, world.z, this.pool) > world.y + 0.03) return
      }
      reefDepth = depth
      closest = score
      chosen = { id, x: atX, y: atY, radius }
    }
    for (const c of this.pool.crabs) check(c.id, c.x, c.y + 0.21 * c.size, c.z, 0.57 * c.size, true)
    for (const s of this.pool.shells) check(s.owner ?? s.id, s.x, s.y, s.z, 0.48 * s.size, true)
    for (const f of this.pool.fish) check(f.id, f.x, f.y, f.z, 0.14 * f.size)
    const shrimp = this.pool.shrimp
    if (shrimp && shrimp.state !== 'away') {
      for (const d of [-0.26, -0.08, 0.11])
        check(shrimp.id, shrimp.x + d * shrimp.size * Math.sin(shrimp.yaw), shrimp.y,
          shrimp.z + d * shrimp.size * Math.cos(shrimp.yaw), shrimp.size * 0.14)
    }
    for (const s of this.pool.snails) check(s.id, s.x, s.y + 0.21 * s.size, s.z, 0.345 * s.size)
    for (const a of this.pool.anemones)
      check(a.id, a.x, a.y + a.r * (0.14 + 0.42 * a.open), a.z, a.r * (0.53 + 0.52 * a.open))
    for (const f of this.pool.food) {
      if (f.bites) check(f.id, f.x, f.y, f.z, 0.068 + 0.028 * f.bites)
    }
    for (const site of stars) {
      const s = starPose(site, this.pool)
      check(s.id, s.x, s.y, s.z, s.r, false, s)
    }
    for (const c of crowns) check(c.id, c.x, c.y + c.r * 0.24, c.z, c.r)
    for (const m of mussels) check(m.id, m.x, m.y + m.w * 0.67, m.z, m.w * 1.56, false, m)
    return chosen
  }
}
