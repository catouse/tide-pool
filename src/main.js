import { coastVisibility } from './scene/coast.js'
import { contacts } from './scene/contact.js'
import { createAnimals } from './scene/animals.js'
import { createReef } from './scene/reef.js'
import { createPool, STEP } from './sim/pool.js'
import { exchanges } from './sim/replay.js'
import { MAX_STEP, momentLink, readMoment, restoreMoment } from './sim/moment.js'
import { createFrame } from './sim/frame.js'
import { clamp } from './sim/math.js'
import { createOcean } from './scene/ocean.js'
import { createShore } from './scene/shore.js'
import { materials } from './scene/materials.js'
import { createShells } from './scene/shells.js'
import { createCrabs } from './scene/crabs.js'
import { Lens } from './scene/lens.js'
import { Observer } from './scene/observer.js'
import { createPanel } from './ui/panel.js'
import { bindInput } from './ui/input.js'

// Long observation links can span several tides. Let the browser paint
// between batches, but record every tick, including earlier shell handoffs.
async function restore(pool, history, ticks, moment) {
  const progress = document.createElement('progress')
  progress.max = ticks
  progress.setAttribute('aria-label', '还原潮池进度')
  const start = performance.now()
  let deadline = start + 13
  const result = await restoreMoment(pool, history, ticks, moment, (tick) => {
    if (performance.now() < deadline) return
    progress.value = tick
    if (!progress.isConnected && performance.now() - start > 140) {
      document.querySelector('#loading').append(progress)
    }
    return (globalThis.scheduler?.yield?.() ?? new Promise((resolve) => setTimeout(resolve, 0))).then(() => {
      deadline = performance.now() + 13
    })
  })
  progress.remove()
  return result
}

async function start() {
  const params = new URLSearchParams(location.search)
  const canvas = document.querySelector('#sea')
  const ocean = createOcean(canvas)
  const seed = Number(params.get('seed') ?? 27) >>> 0
  let pool = createPool(seed), history = exchanges(pool)
  const ticks = clamp(Math.floor(Number(params.get('step')) || 0), 0, MAX_STEP)
  const moment = readMoment(location.hash, ticks)
  const [mat, result] = await Promise.all([materials(ocean.shared), restore(pool, history, ticks, moment)])
  if (result.invalid) {
    // A syntactically valid command can fail in an incompatible simulation.
    // Never show a partially restored pool as the shared scene.
    pool = createPool(seed)
    history = exchanges(pool)
    await restore(pool, history, ticks)
  }
  const shore = createShore(mat)
  const reef = createReef(mat, shore)
  function scene(source, follow, paused, frame = createFrame(source)) {
    const lens = new Lens(frame.view, canvas, reef.cover)
    lens.select(follow)
    lens.update(0, true)
    return { pool: source, frame, lens, paused, debt: 0, rate: 1 }
  }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  let live = scene(pool, params.get('follow'), params.has('pause') || !!moment, result.frame)
  live.history = history
  live.observer = new Observer(live.lens, reduced)
  let original = null
  let originalAt
  if (moment?.view && !result.invalid) {
    live.lens.restore(moment.view)
    if (result.frame) live.debt = moment.fraction * STEP
  }
  const { view } = live.frame
  const shells = createShells(ocean.shared)
  const crabs = createCrabs(view, mat, ocean.shared)
  const pickable = [crabs.root, shells.root]
  const animals = createAnimals(view, mat, ocean.shared)
  ocean.scene.add(animals.root, shore, reef.root, shells.root, crabs.root)
  ocean.scene.onBeforeRender = coastVisibility(shore, reef.root)
  const grounding = contacts(view, ocean.shared, mat.sand)
  ocean.scene.add(grounding.mesh)

  const player = {
    ...live,
    link() {
      return momentLink(location.href, this, live.pool.inputs)
    },
    invalidate() {
      this.frame.sample(this.frame.fraction)
      redraw = true
    },
    reset: true,
    replay: null,
    get retrying() { return !!original },
    review(id, chain = false) {
      const { history } = this
      if (!history.has(id)) return
      Object.assign(live, { debt: this.debt, rate: this.rate, paused: this.paused })
      this.startClip(chain ? history.relay(id) : history.sequence(id), 0, chain)
    },
    startClip(ids, index, relay) {
      const id = ids[index]
      const replay = this.history.open(id, relay, ids[index + 1], { previous: ids[index - 1] })
      replay.ids = ids
      replay.index = index
      const rate = this.replay ? this.rate : 1
      Object.assign(this, scene(replay.pool, replay.subject, false), { replay, rate })
      this.reset = redraw = true
    },
    otherView() {
      if (!this.replay?.also) return
      this.lens.select(this.replay.switchView())
      this.lens.update(0, true)
      this.reset = redraw = true
    },
    seek(tick) {
      this.replay.seek(tick)
      this.frame = createFrame(this.pool)
      this.lens.pool = this.frame.view
      this.lens.update(0, true)
      this.debt = 0
      this.reset = redraw = true
    },
    retry() {
      if (!this.replay || !this.paused || original) return
      original = live
      originalAt = this.replay.originalAt
      this.history = this.replay.takeOver()
      this.replay = null
      this.observer = new Observer(this.lens, reduced)
      const { pool, frame, lens, history, observer } = this
      live = { pool, frame, lens, history, observer }
      this.reset = redraw = true
    },
    compare(held) {
      if (!original || this.replay || held === !!this.comparison) return
      if (held) {
        const source = originalAt(this.pool.tick)
        this.comparison = scene(source, this.lens.follow, true)
        const view = this.lens.snapshot(), lens = this.comparison.lens
        // Keep the viewing angle and scale. Recenter only if the original
        // crab has walked out of this shot. A manual composition stays put.
        if (lens.follow && !this.lens.manual) {
          const point = lens.center.clone().project(this.lens.camera)
          if (Math.abs(point.x) > 0.42 || Math.abs(point.y) > 0.39 || Math.abs(point.z) > 1)
            lens.center.toArray(view)
        }
        lens.restore(view)
      } else this.comparison = null
      this.reset = redraw = true
    },
    resume() {
      if (!this.replay && original) {
        live = original
        original = null
        originalAt = null
      }
      Object.assign(this, live)
      this.replay = null
      this.lens.resize()
      this.reset = redraw = true
    },
  }
  if (!moment && params.has('observe')) player.observer.start()
  const ui = createPanel(player)
  if (result.invalid || moment?.invalid) ui.inform('链接无法完整还原，已打开同一时刻的自然潮池', 4500)
  window.addEventListener('hashchange', () => {
    if (moment || location.hash.startsWith('#t1.')) location.reload()
  })
  const hover = bindInput(player, ui)
  const measure = params.has('stats') ? (await import('./stats.js')).meter(canvas, player, ocean.renderer) : null

  let last = 0,
    lastUi = 0,
    redraw = true,
    still = false
  let budget = 2000000,
    gap = 0,
    samples = 0
  function resize(quality) {
    const dpr = Math.min(devicePixelRatio, Math.sqrt(quality / (innerWidth * innerHeight)))
    ocean.resize(Math.round(innerWidth * dpr), Math.round(innerHeight * dpr))
  }
  function draw() {
    const { lens, frame } = player.comparison ?? player
    const { view } = frame
    shells.update(view, lens.camera)
    crabs.update(view, shells.models)
    lens.pickable = pickable
    lens.reefPick = reef.pick
    animals.update(view, lens.closeUp, lens.follow)
    reef.update(view)
    grounding.update(view, shells.models)
    ocean.draw(view, lens.camera, lens.autofocus(crabs, shells.models), lens.closeUp, still, player.press)
  }
  window.addEventListener('resize', () => {
    player.lens.resize()
    player.comparison?.lens.resize()
    player.reset = redraw = true
    resize(still ? 4900000 : budget)
  })
  document.addEventListener('visibilitychange', () => {
    player.reset = true
  })
  function animate(now) {
    if (player.comparison) {
      if (redraw) draw()
      redraw = false
      return requestAnimationFrame(animate)
    }
    const { lens, frame, pool, replay } = player
    const started = measure ? performance.now() : 0
    const dt = player.reset ? 0 : clamp((now - last) / 1000, 0, 0.1)
    const rate = replay ? player.rate : player.observer.pace(player.rate)
    player.reset = false
    last = now
    if (!player.paused) {
      player.debt += dt * rate
      while (player.debt >= STEP) {
        if (player.debt < STEP * 2) frame.capture()
        if (replay) replay.next()
        else player.history.advance()
        player.debt -= STEP
        if (replay && pool.tick === replay.end) {
          if (replay.index + 1 < replay.ids.length) {
            player.startClip(replay.ids, replay.index + 1, replay.relay)
            ui.sync()
            return requestAnimationFrame(animate)
          }
          frame.sample(1)
          player.debt = 0
          redraw = true
          ui.run('play')
          break
        }
      }
      samples++
      gap += dt
      if (samples >= 90) {
        const average = gap / samples
        if (average > 0.026 || average < 0.0178) {
          const next = clamp(budget * (average > 0.026 ? 0.74 : 1.17), 725000, 2600000)
          if (next !== budget) {
            budget = next
            resize(budget)
          }
        }
        gap = samples = 0
      }
    }
    if (!player.paused || frame.view.shells.length !== pool.shells.length) {
      frame.sample(player.paused ? frame.fraction : player.debt / STEP)
      redraw = true
    }
    if (!replay && !player.paused) player.observer.update(dt, rate)
    const moving = player.paused && lens.flight ? false : lens.update(dt)
    if (ui.audio.active) ui.audio.update(pool, lens)
    const high = player.paused && !moving
    if (high !== still) {
      still = high
      resize(still ? 4900000 : budget)
      redraw = true
    }
    hover(now)
    if (moving || redraw) {
      draw()
      redraw = false
    }
    measure?.(now, player.paused ? 'paused' : moving ? 'moving' : (lens.follow ?? 'wide'), started)
    if (now - lastUi > 94) {
      ui.sync()
      lastUi = now
    }
    requestAnimationFrame(animate)
  }
  resize(player.paused ? 4900000 : budget)
  draw()
  document.querySelector('#loading').remove()
  requestAnimationFrame(animate)
}

start().catch((error) => {
  const loading = document.querySelector('#loading')
  if (loading) loading.textContent = '无法打开潮池，请检查浏览器是否支持 WebGL 2 后重试。'
  console.error(error)
})
