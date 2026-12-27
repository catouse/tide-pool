import { byId, groomingStart } from '../sim/pool.js'
import { ANEMONE_BITE_INTERVAL, feedingTimeLeft, withinReach } from '../sim/food.js'
import { CHEW_TIME, PINCH_TIME, SEARCH_TIME, waitingScrap } from '../sim/shrimp.js'
import { currentAt } from '../sim/current.js'
import { surface } from '../sim/habitat.js'
import { distance, smooth } from '../sim/math.js'
import { crowns, mussels, stars, starPose } from '../sim/reef-life.js'

const flow = {}

function reaching(p, c) {
  const shell = c?.state === 'approach' && byId(p, c.target)
  return shell && distance(c, shell) < 1.5 * c.size
}

// Project a sinking strip towards the tilted crown. This is a camera cue
// only. A fish can still get there first or a gust can carry it past.
function incoming(p, a, f) {
  if (!f.bites || f.heldBy || f.grounded || f.y < a.y || distance(f, a) > a.r + 1.23) return 0
  const age = p.time - f.born
  const wait = Math.max(0, f.buoyancy - age)
  const t = wait + Math.max(0, f.y - a.y - a.r * 0.94) / (f.torn ? 0.38 : 0.215)
  if (t > 4.35) return 0
  currentAt(p, f.x, f.z, flow)
  const pulse = Math.hypot(flow.x, flow.z)
  if (pulse > 0.47) return 0
  const push = f.push * (1 - smooth(0, 5.7, age + 0.5 * t))
  const x = f.x + t * (flow.x + push * Math.sin(f.yaw) * 0.13) - a.x - a.axis.x * a.r
  const z = f.z + t * (flow.z + push) - a.z - a.axis.z * a.r
  if (Math.hypot(x, z) > a.r * 1.05 + 0.03) return 0
  return t + 1.3 + ANEMONE_BITE_INTERVAL * (f.bites - 1)
}

// A freshly washed blade can cross a group before a glide finishes. Look
// one tail beat ahead, or wait for two actual pursuers. Aim at the fish
// nearest the blade instead of the first one in the simulation array.
function gathering(p, food) {
  if (food.bites < 2 || food.grounded || food.heldBy) return
  const age = p.time - food.born
  if (age > 5.5) return
  const drifting = food.push && age < 3.5
  if (drifting) currentAt(p, food.x, food.z, flow)
  let pursuing = 0, closing = 0, gap = Infinity, lead
  for (const fish of p.fish) {
    if (fish.fear > 0.08 || p.time < fish.fedUntil) continue
    const chasing = fish.chasing === food.id
    if (chasing) pursuing++
    else {
      if (!drifting || fish.chasing) continue
      const x = food.x + 0.8 * flow.x - fish.x - 0.43 * Math.sin(fish.yaw)
      const z = food.z + 0.8 * (flow.z + food.push) - fish.z - 0.43 * Math.cos(fish.yaw)
      if (Math.hypot(x, z) + 0.33 * Math.abs(food.y - fish.y) > 1.5 * fish.size) continue
      closing++
    }
    const d = Math.hypot(food.x - fish.x, food.y - fish.y, food.z - fish.z) + (chasing ? 0 : 1)
    if (d < gap) {
      gap = d
      lead = fish
    }
  }
  if (pursuing >= 2 || closing + pursuing >= 3) return lead
}

// A shot can end on a change in behaviour, never partway through a transfer.
// Pace cuts in viewing seconds, even when the tide is running at ten times speed.
export class Observer {
  enabled = false

  constructor(lens, reduced = false) {
    this.lens = lens
    this.reduced = reduced
  }

  start() {
    this.enabled = true
    this.lens.manual = false
    this.age = Infinity
    this.since = this.lens.pool.time
    this.delay = 0
    this.quiet = 0
    this.freed = null
    this.shown = null
    this.last = null
    this.slowUntil = 0
    this.nextSchool = 0
    this.visitor = null
  }

  stop() {
    this.enabled = false
    this.lens.scenic = false
    if (this.lens.flight) this.lens.take()
  }

  // Only the observer borrows time. Preserve the requested speed so a
  // manual camera takeover immediately gives the viewer their clock back.
  pace(rate) {
    if (rate <= 1 || !this.enabled || this.lens.manual) return rate
    const p = this.lens.pool
    for (const c of p.crabs) {
      if (
        reaching(p, c) ||
        ['inspect', 'dig', 'exchange', 'trial'].includes(c.state) ||
        c.returning ||
        ((c.state === 'settle' || c.state === 'decline') && c.elapsed < 1.2)
      )
        return 1
    }
    return p.time < this.slowUntil ? 1 : rate
  }

  update(dt, rate = 1) {
    if (!this.enabled) return
    const lens = this.lens,
      p = lens.pool
    if (lens.manual) return this.stop()
    this.age += dt
    this.delay -= dt
    if (this.delay > 0) return
    this.delay = Math.min(0.12, 0.5 / rate)
    const subject = byId(p, lens.follow)
    if (subject?.state === 'settle' && !subject.returned && subject.previousShell) {
      this.freed = subject.previousShell
      this.until = p.time + 16
    }
    if (p.time > this.until) this.freed = null
    let choice = null, best = 0, brief = false
    const prefer = (o, priority, remaining = Infinity, slow = false) => {
      if (!o) return
      if (o !== subject && Number.isFinite(remaining)) {
        // Allow for travel and a moment of stillness. The tide can run
        // faster than the camera, but an animal never waits for a shot.
        const travel = this.reduced ? 0 : 1.5 + 0.19 * distance(lens.center, o)
        if (remaining < (slow ? Math.min(1, rate) : rate) * (travel + 0.52)) return
      }
      const score = priority + (o === subject ? 5 : 0)
      if (score > best) {
        choice = o
        best = score
        brief = slow
      }
    }
    for (const c of p.crabs) {
      if (c.state === 'exchange' || c.state === 'trial' || c.returning) prefer(c, 120)
      else if (c.state === 'dig' || c.state === 'inspect') prefer(c, 112)
      else if (c.state === 'approach') prefer(c, c.target === this.freed ? 102 : 93)
      else if (c.state === 'feed') prefer(c, 85, feedingTimeLeft(p, c))
      else if (c.state === 'forage') prefer(c, 74)
      else if (c.state === 'watch') prefer(c, 50)
      else if (c.state === 'settle' && c.elapsed < 1.65) prefer(c, 97, c.wait - c.elapsed)
      else if (c.state === 'decline') prefer(c, 78, c.wait - c.elapsed)
      else if (c.notice) prefer(c, 87)
      else if (rate <= 2 && p.time >= (c.fedUntil ?? 0) && (c.state === 'rest' || c.state === 'walk')) {
        // An easy reach can turn into a meal before a wide shot has even
        // settled. Notice the strip on its last short descent to the sand.
        for (const f of p.food) {
          if (!f.bites || f.heldBy || f.grounded || f.id === c.avoid || p.time - f.born < f.buoyancy) continue
          const d = distance(c, f)
          if (d > 1.36 * c.size || d < 0.2 * c.size) continue
          const y = surface(f.x, f.z)
          if (f.y - y < 0.44 && withinReach(c, { x: f.x, z: f.z, y }, d)) prefer(c, 71)
        }
      }
    }
    // The vacated shell, not the identity or order of the crabs, links shots.
    const old = byId(p, this.freed)
    if (old && !old.owner && !old.claimed && old.id !== this.shown) prefer(old, 72)
    for (const s of p.shells) {
      if (s.rolling || s.falling) prefer(s, 91)
      // While the pool is quiet, frame a passer-by near a shell another
      // crab just rejected. A claim is often only one short step away.
      if (!s.owner && !s.claimed && s.rejected?.length)
        for (const c of p.crabs) {
          if (
            c.state === 'walk' &&
            !s.rejected.includes(c.id) &&
            distance(s, c) < 1.36 * c.size &&
            Math.abs(s.size / c.size - 1.07) < 0.16
          )
            prefer(c, 59)
        }
    }
    for (const a of p.anemones) {
      if (a.meal) prefer(a, 82, feedingTimeLeft(p, a), true)
      else if (a.open > 0.69 && p.time >= a.fedUntil && !a.retreat) {
        for (const f of p.food) {
          const remaining = incoming(p, a, f)
          if (remaining) prefer(a, 84, remaining, true)
        }
      }
    }
    // One shot per feeding bout. A solitary pursuer or a last mouthful
    // cannot keep asking for slow time as the rest of the shoal peels off.
    if (best < 73 && p.time >= this.nextSchool)
      for (const food of p.food) prefer(gathering(p, food), 73, Infinity, true)
    for (const s of p.snails) {
      if (s.trip && !s.trip.returning && s.active > 0.7 && distance(s, s.trip) < 0.24) prefer(s, 67)
    }
    const shrimp = p.shrimp
    const emerging = shrimp.state === 'emerge'
    const searching = shrimp.state === 'search'
    const eating = shrimp.state === 'pick' || shrimp.state === 'chew'
    const seen = subject === shrimp && this.visitor === shrimp.visits
    const retreat = seen && ((searching && shrimp.elapsed > SEARCH_TIME - 0.65) ||
      ((shrimp.state === 'back' || shrimp.state === 'leave') && shrimp.elapsed < 1.66))
    if (shrimp.state === 'pick') prefer(shrimp, 91, (1 - shrimp.pinch) * PINCH_TIME + CHEW_TIME, true)
    else if (shrimp.state === 'chew') prefer(shrimp, 86, CHEW_TIME - shrimp.elapsed, true)
    else if (retreat) prefer(shrimp, 89, Infinity, true)
    else if (((emerging && shrimp.leg >= 3) || searching) && waitingScrap(p)) prefer(shrimp, 89, Infinity, true)
    else if (emerging || searching) prefer(shrimp, 58)
    const shell = best >= 93 && choice?.shell
    const releasing = subject?.state === 'decline' && subject.elapsed < 1.55
    const locked =
      subject &&
      (['dig', 'inspect', 'exchange', 'trial', 'feed'].includes(subject.state) ||
        (reaching(p, subject) && choice?.state !== 'exchange') ||
        subject.returning ||
        releasing ||
        (subject.state === 'settle' && subject.elapsed < 1.6) ||
        (subject.meal && subject.species === 'anemone' && !shell) ||
        (seen && !shell && (eating || searching || retreat)))
    // At fast tide a shoal can finish a strip before the next shot even
    // lands. Bend the first half of a scenic glide towards the action,
    // retaining the current camera pose and every crab's approach.
    const early = rate > 1 && !subject?.shell && lens.flight?.progress < 0.5
    const redirect = !this.reduced && (
      (brief && (!subject || early)) ||
      (!subject && ['forage', 'feed', 'dig', 'inspect', 'exchange', 'trial'].includes(choice?.state))
    )
    const advanced = p.time - this.since > this.age + 0.6
    const hold = this.reduced ? 8 : brief && advanced ? 2.12 : best >= 72 ? 3.6 : best > 67 ? 4.12 : 5.6
    // Wait for the current glide rather than speeding up the camera. A
    // short renewable lead also covers the last moments of a shell shot.
    const travel = lens.flight ? lens.flight.duration - lens.flight.age : 0
    const delay = redirect || choice === subject ? 0 : Math.max(hold - this.age, travel)
    const ready = choice === subject || (!locked && delay <= 0)
    if (brief && (ready || ((!locked || releasing) && delay < 1.85))) {
      if (ready && choice === shrimp) this.visitor = shrimp.visits
      const school = ready && choice.species === 'fish'
      if (school) this.nextSchool = p.time + 23
      this.slowUntil = Math.max(this.slowUntil, p.time + (school ? 4 : 0.36))
    }
    if (!ready || choice === subject) return
    if (subject?.groom && best < 72) return
    if (subject?.species === 'snail' && this.age < 16 && best < 68) return
    if (!choice) {
      if (!subject && p.time < 1.5) return
      if ((subject && this.age < 12) || (!subject && this.age < 7.5)) return
      if (!subject) {
        // Let the sun cross the sand during an unhurried establishing shot.
        if (p.hour >= 5.95 && p.hour < 7.15) return
        const snail = p.snails.find((s) => s.active > 0.68)
        const resting = p.crabs.find((c) => {
          const until = groomingStart(c) - c.elapsed
          return c.id !== this.last && Number.isFinite(until) && until > 2.6 * rate && c.tuck < 0.05
        })
        const probing = p.starTracks.findIndex((t) => t.hold > 0 && !t.withdrawing)
        const star = starPose(stars[Math.max(0, probing)], p)
        const skimming = mussels.find((m) =>
          Math.abs(m.x) < 3.9 && Math.abs(m.z) < 3.8 && m.w > 0.075 &&
          Math.abs(m.y + m.w * 1.25 - p.level) < 0.085)
        const stills = [
          p.crabs.find((c) => c.state === 'walk'),
          p.fish[2],
          p.anemones.find((a) => a.open > 0.8),
          snail,
          skimming,
          star,
          crowns.find((c) => Math.abs(c.x) > 2 && c.y > 0 && p.level > c.y + c.r),
        ].filter((o) => o && o.id !== this.last)
        if (snail && snail.id !== this.last && p.trend < 0 && p.level < 0.75) choice = snail
        else if (resting) choice = resting
        else if (star.reach > 0.82 && star.id !== this.last && p.level > star.probe.y) choice = star
        else if (stills.length) choice = stills[this.quiet++ % stills.length]
      }
    }
    if (!choice && !subject) return
    if (choice === old) this.shown = old.id
    this.last = subject?.id
    lens.watch(choice?.id ?? null, this.reduced)
    this.age = 0
    this.since = p.time
  }
}
