import { act, byId, PERIOD, step, STEP } from './pool.js'
import { clamp } from './math.js'

function copy({ random, inputs, ...state }) {
  return { ...structuredClone(state), random: random.copy(), inputs: [] }
}

// Archive decisions by actor and vacancy. Two rolling checkpoints give each
// approach a short lead-in without retaining the whole tide.
export function exchanges(live, past) {
  const pending = new Map()
  const completed = (records) => new Map(records && [...records].filter(([, clip]) => clip.end <= live.tick))
  const saved = completed(past?.saved)
  const vacancies = new Map()
  const trails = new Map(), incidents = completed(past?.incidents)
  const lookup = (id) => saved.get(id) ?? incidents.get(id)
  const snapshot = () => ({ start: copy(live), index: live.inputs.length })
  let recent = snapshot(), previous = past?.lead ?? recent
  let chain = new Map()

  // A later exchange can replace the most recent individual clip without
  // erasing a handoff. Only unclaimed vacancies retain a possible prefix.
  function link(id, clip) {
    const prior = vacancies.get(clip.took)
    vacancies.delete(clip.took)
    const sequence = new Map(prior?.has(id) ? undefined : prior)
    sequence.set(id, clip)
    vacancies.set(clip.freed, sequence)
    if (sequence.size >= 2 && sequence.size >= chain.size) chain = sequence
  }

  function remember(c) {
    const trying = c.returning || c.state === 'trial'
    const id = trying ? c.shell : c.target ?? (c.rival && c.watching)
    let trail = trails.get(c.id)
    if (trail && c.choice) {
      // A change of candidate continues the same decision. Keep the
      // first inspection and both walks, including a possible return.
      trail.shell = id
    } else if (!trail || trail.shell !== id) {
      trail = { shell: id, lead: previous, noticed: live.tick }
      trails.set(c.id, trail)
    }
    // The crab that arrived second can reach the lip first. Keep the
    // discovery by the other animal when the reservation changes hands.
    const rival = live.crabs.find((o) => o.rival === c.id && o.watching === id) ?? byId(live, c.rival)
    if (rival) {
      trail.contender = rival.id
      const other = trails.get(rival.id)
      // A rival may only arrive after the first crab has begun probing.
      if (other?.shell === id) other.contender = c.id
      const inspection = pending.get(rival.id)
      if (inspection?.shell === id) inspection.contender = c.id
      if (other?.shell === id && other.noticed < trail.noticed) {
        trail.lead = other.lead
        trail.noticed = other.noticed
      }
    }
    if (c.choice && pending.has(c.id)) Object.assign(pending.get(c.id), trail)
    else if (trying || c.state === 'inspect' || c.state === 'exchange')
      pending.set(c.id, { ...trail, ...snapshot() })
  }

  if (past) {
    // Clip snapshots are immutable. Rebuild the vacancy chain only from
    // completed decisions and seed any inspection already in progress.
    const earlier = new Set([...completed(past.chain).values(), ...saved.values()])
    for (const clip of [...earlier].sort((a, b) => a.end - b.end)) {
      if (clip.freed) link(clip.subject, clip)
    }
    for (const c of live.crabs) {
      if (c.target || c.state === 'trial' || (c.state === 'watch' && c.rival)) remember(c)
    }
  }

  function record(clip) {
    // Store real contacts, including a failed lift or a second turn.
    // The live event ring can have advanced by the time we open the clip.
    const marks = new Map()
    for (const e of live.events) {
      if (e.crab !== clip.subject || e.tick < clip.lead.start.tick) continue
      if (['approach', 'contact', 'pour', 'compare', 'revisit', 'turn', 'try', 'swap', 'return', 'decline', 'startle'].includes(e.type))
        marks.set(e.tick, e)
    }
    clip.marks = [...marks.values()]
    return clip
  }

  function advance() {
    const before = live.departures
    step(live)
    if (live.tick % 48 === 0) {
      previous = recent
      recent = snapshot()
    }
    if (before !== live.departures) {
      const id = live.events.findLast((event) => event.type === 'depart').shell
      vacancies.delete(id)
      saved.delete(id)
    }
    for (const c of live.crabs) {
      if (c.returning || c.state === 'trial' || c.state === 'exchange') continue
      if (c.target || (c.state === 'watch' && c.rival)) {
        if (!c.elapsed) remember(c)
        continue
      }
      const trail = trails.get(c.id)
      if (!trail) continue
      const attempt = pending.get(c.id)
      const end = live.tick, subject = c.id
      if (c.state === 'hide') {
        // A tap can interrupt between steps, even before the first inspection.
        incidents.set('incident-' + subject, record({
          ...(attempt ?? { ...trail, ...trail.lead }), subject, end, kind: 'alarm',
        }))
      } else if (attempt && (c.state === 'settle' || c.state === 'decline')) {
        const declined = c.state === 'decline'
        const kind = declined ? 'decline' : c.returned ? 'return' : 'exchange'
        const clip = record({ ...attempt, subject, end, kind })
        if (clip.contender) incidents.set('incident-' + clip.contender, clip)
        // Refusals belong to the vacant shell. Keep the previous upgrade
        // and its vacancy chain available to the crab independently.
        saved.set(declined ? c.declined : subject, clip)
        if (!declined && !c.returned) {
          clip.freed = c.previousShell
          clip.took = c.shell
          link(subject, clip)
        }
      }
      trails.delete(c.id)
      pending.delete(c.id)
    }
  }

  // Only pair two decisions about the same vacancy. A previous owner or
  // an old rejection from a different tide does not belong to this story.
  function sequence(id) {
    const clip = lookup(id)
    if (!clip) return []
    if (incidents.has(id)) return [id]
    const prior = saved.get(clip.took)
    if (
      prior &&
      prior.subject !== id &&
      prior.end < clip.start.tick &&
      clip.start.tick - prior.end <= PERIOD / STEP &&
      byId(clip.start, clip.took).rejected?.includes(prior.subject)
    )
      return [clip.took, id]
    return [id]
  }

  // Two decisions can overlap without belonging to the same handoff.
  // Keep the existing clips independent and offer the nearest other view.
  function simultaneous(clip) {
    let closest = 2.4 / STEP,
      other = null
    for (const [id, candidate] of saved) {
      if (candidate.subject === clip.subject) continue
      if (candidate.start.tick >= clip.end || clip.start.tick >= candidate.end) continue
      const gap = Math.abs(candidate.end - clip.end)
      if (gap > closest) continue
      closest = gap
      other = { id, subject: candidate.subject }
    }
    return other
  }

  // Opening just the decision remains useful for frame-accurate checks.
  // The viewer also includes discovery, a real tail and a shared time axis.
  function open(id, relay = false, nextId, context) {
    const find = relay ? (id) => chain.get(id) : lookup
    const clip = find(id)
    if (!clip) return null
    const previousId = context?.previous
    const pair = !nextId && !previousId && !relay ? simultaneous(clip) : null
    const partner = context && pair && !clip.contender ? lookup(pair.id) : null
    const lead = context ? (partner?.lead.start.tick < clip.lead.start.tick ? partner.lead : clip.lead) : clip
    const before = find(previousId), after = find(nextId)
    const earliest = before && before.end < clip.start.tick ? before.end : 0
    const first = Math.max(earliest, lead.start.tick)
    const decision = Math.max(clip.end, partner?.end ?? 0)
    const cut = context ? (after?.lead.start.tick ?? live.tick) : (after?.start.tick ?? decision)
    const tail = context ? (clip.kind === 'alarm' ? 3.65 : 2.35) : 1.5
    const end = Math.max(decision, Math.min(cut, live.tick, decision + Math.round(tail / STEP)))
    const pool = copy(lead.start)
    let cursor = lead.index
    // Reuse the real inspection checkpoints. Build at most eight more
    // while travelling long approaches, scoped to the open viewer.
    const anchors = [lead, clip]
    if (partner) anchors.push(partner)
    const stride = Math.max(96, Math.ceil((end - first) / 8))
    let furthest = first
    function next() {
      if (pool.tick >= end) return
      while (live.inputs[cursor]?.tick === pool.tick) act(pool, live.inputs[cursor++])
      step(pool)
      if (context && pool.tick > furthest && (pool.tick - first) % stride === 0) {
        anchors.push({ start: copy(pool), index: cursor })
        furthest = pool.tick
      }
    }
    function seek(offset) {
      const tick = clamp(first + Math.round(offset), first, end)
      let anchor = lead
      for (const item of anchors) {
        if (item.start.tick > anchor.start.tick && item.start.tick <= tick) anchor = item
      }
      if (tick < pool.tick || pool.tick < anchor.start.tick) {
        for (const key of Object.keys(pool)) if (!Object.hasOwn(anchor.start, key)) delete pool[key]
        Object.assign(pool, copy(anchor.start))
        cursor = anchor.index
      }
      while (pool.tick < tick) next()
    }
    if (first > pool.tick) seek(0)
    const alternate = context && clip.contender
      ? { id, subject: clip.contender } : pair
    let reference
    const replay = {
      pool, next, seek, start: first, end, relay, also: alternate, subject: clip.subject,
      get consumed() { return cursor },
      get marks() { return find(this.current).marks },
      originalAt(tick) {
        // Seek only on demand. The retry owns the old viewer's pool and
        // the original live world remains untouched, even while rewinding.
        reference ??= open(id, relay, nextId, context)
        reference.seek(tick - first)
        return reference.pool
      },
      takeOver() {
        // The viewer already owns a separate world, random stream and
        // interpolated poses. Keep those, retiring this viewer. An action
        // at the selected tick may still be ahead of the playhead.
        pool.inputs = live.inputs.slice(0, cursor).map((input) => ({ ...input }))
        return exchanges(pool, { lead, saved, incidents, chain })
      },
      kind: clip.kind, declined: clip.kind === 'decline', contest: !!clip.contender,
      switchView() {
        if (!this.also) return this.subject
        // Only the lens changes. The step, interpolation, selected rate and
        // pause state remain exactly as they were, including at either end.
        const other = this.also
        this.also = { id: this.current, subject: this.subject }
        this.current = other.id
        this.subject = other.subject
        this.kind = find(other.id).kind
        this.declined = this.kind === 'decline'
        return this.subject
      },
      current: id,
    }
    if (alternate && id === 'incident-' + clip.contender) replay.switchView()
    return replay
  }

  function incident(id) {
    const key = 'incident-' + id, clip = incidents.get(key)
    if (!clip || live.tick - clip.end > PERIOD / STEP || clip.end <= (saved.get(id)?.end ?? 0)) return null
    return { id: key, kind: clip.kind === 'alarm' ? 'alarm' : 'contest' }
  }

  function relay(id) {
    return chain.has(id) ? [...chain.keys()] : saved.has(id) ? [id] : []
  }
  return {
    advance, open, relay, sequence, incident, has: (id) => !!lookup(id),
    kind(id) {
      const clip = lookup(id)
      if (clip?.contender) return 'contest'
      if (clip?.kind === 'exchange' && clip.marks.some((e) => e.type === 'compare')) return 'compare'
      return clip?.kind
    },
  }
}
