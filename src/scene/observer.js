import { byId } from '../sim/pool.js'
import { distance } from '../sim/math.js'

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
    this.delay = 0
    this.quiet = 0
    this.freed = null
    this.shown = null
    this.last = null
  }

  stop() {
    this.enabled = false
    if (this.lens.flight) this.lens.take()
  }

  update(dt) {
    if (!this.enabled) return
    const lens = this.lens,
      p = lens.pool
    if (lens.manual) return this.stop()
    this.age += dt
    this.delay -= dt
    if (this.delay > 0 || lens.flight) return
    this.delay = 0.12
    const subject = byId(p, lens.follow)
    if (subject?.state === 'settle' && !subject.returned && subject.previousShell) {
      this.freed = subject.previousShell
      this.until = p.time + 16
    }
    if (p.time > this.until) this.freed = null
    let choice = null,
      best = 0
    const prefer = (o, priority) => {
      if (!o) return
      const score = priority + (o === subject ? 5 : 0)
      if (score > best) {
        choice = o
        best = score
      }
    }
    for (const c of p.crabs) {
      if (c.state === 'exchange' || c.state === 'trial' || c.returning) prefer(c, 120)
      else if (c.state === 'inspect') prefer(c, 112)
      else if (c.state === 'approach') prefer(c, c.target === this.freed ? 102 : 93)
      else if (c.state === 'feed') prefer(c, 85)
      else if (c.state === 'forage') prefer(c, 68)
      else if (c.state === 'watch') prefer(c, 50)
      else if (c.state === 'settle' && c.elapsed < 1.65) prefer(c, 97)
      else if (c.state === 'decline') prefer(c, 78)
    }
    // The vacated shell, not the identity or order of the crabs, links shots.
    const old = byId(p, this.freed)
    if (old && !old.owner && !old.claimed && old.id !== this.shown) prefer(old, 72)
    for (const s of p.shells) if (s.rolling || s.falling) prefer(s, 91)
    for (const a of p.anemones) {
      if (a.meal) prefer(a, 82)
      else if (
        a.open > 0.69 &&
        p.food.some(
          (f) =>
            f.bites &&
            !f.grounded &&
            !f.heldBy &&
            f.y > a.y &&
            f.y < a.y + a.r + 0.46 &&
            distance(f, a) < a.r * 1.25,
        )
      )
        prefer(a, 66)
    }
    for (const f of p.fish) if (f.chasing) prefer(f, 61)
    const locked =
      subject &&
      (['inspect', 'exchange', 'trial', 'feed'].includes(subject.state) ||
        subject.returning ||
        (subject.state === 'settle' && subject.elapsed < 1.6) ||
        (subject.meal && subject.species === 'anemone'))
    if (locked || choice === subject || this.age < (this.reduced ? 8 : best > 67 ? 3.6 : 5.6)) return
    if (!choice) {
      if (!subject && p.time < 1.5) return
      if ((subject && this.age < 10) || (!subject && this.age < 7.5)) return
      if (!subject) {
        const stills = [
          p.snails.find((s) => s.active > 0.68),
          p.fish[2],
          p.anemones.find((a) => a.open > 0.8),
          p.crabs.find((c) => c.state === 'walk'),
        ].filter((o) => o && o.id !== this.last)
        choice = stills[this.quiet++ % stills.length]
      }
    }
    if (!choice && !subject) return
    if (choice === old) this.shown = old.id
    this.last = subject?.id
    lens.watch(choice?.id ?? null, this.reduced)
    this.age = 0
  }
}
