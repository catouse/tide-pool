import { contacts } from './scene/contact.js'
import { createAnimals } from './scene/animals.js'
import { createReef } from './scene/reef.js'
import { advanceSteps, createPool, step, STEP } from './sim/pool.js'
import { createFrame } from './sim/frame.js'
import { clamp } from './sim/math.js'
import { createOcean } from './scene/ocean.js'
import { createShore } from './scene/shore.js'
import { materials } from './scene/materials.js'
import { createShells } from './scene/shells.js'
import { createCrabs } from './scene/crabs.js'
import { Lens } from './scene/lens.js'
import { createPanel } from './ui/panel.js'
import { bindInput } from './ui/input.js'

async function start() {
  const params = new URLSearchParams(location.search)
  const canvas = document.querySelector('#sea')
  const ocean = createOcean(canvas)
  const mat = await materials(ocean.shared)
  const pool = createPool(Number(params.get('seed') ?? 27) >>> 0)
  advanceSteps(pool, clamp(Math.floor(Number(params.get('step')) || 0), 0, 86400))
  const { view, capture, sample } = createFrame(pool)
  const shells = createShells(ocean.shared)
  const crabs = createCrabs(view, mat, ocean.shared)
  const animals = createAnimals(view, mat)
  const reef = createReef(mat)
  ocean.scene.add(animals.root, createShore(mat), reef.root, shells.root, crabs.root)
  const lens = new Lens(view, canvas, reef.cover)
  const grounding = contacts(view, lens.camera)
  ocean.scene.add(grounding.mesh)
  lens.select(params.get('follow'))
  lens.update(0, true)
  const player = { paused: params.has('pause'), rate: 1, reset: true }
  const ui = createPanel(pool, lens, player)
  const hover = bindInput(pool, lens, ui, player)
  const measure = params.has('stats') ? (await import('./stats.js')).meter(canvas, pool, ocean.renderer) : null

  let last = 0,
    debt = 0,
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
    shells.update(view)
    crabs.update(view)
    animals.update(view)
    grounding.update(view)
    ocean.draw(view, lens.camera, lens.radius, lens.closeUp)
  }
  window.addEventListener('resize', () => {
    lens.resize()
    player.reset = redraw = true
    resize(still ? 4900000 : budget)
  })
  document.addEventListener('visibilitychange', () => {
    player.reset = true
  })
  function frame(now) {
    const started = measure ? performance.now() : 0
    const dt = player.reset ? 0 : clamp((now - last) / 1000, 0, 0.1)
    player.reset = false
    last = now
    if (!player.paused) {
      debt += dt * player.rate
      while (debt >= STEP) {
        if (debt < STEP * 2) capture()
        step(pool)
        debt -= STEP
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
    if (!player.paused || view.shells.length !== pool.shells.length) {
      sample(debt / STEP)
      redraw = true
    }
    const moving = lens.update(dt)
    const high = player.paused && !moving
    if (high !== still) {
      still = high
      resize(still ? 4900000 : budget)
      redraw = true
    }
    if (moving || redraw) {
      draw()
      redraw = false
    }
    measure?.(now, player.paused ? 'paused' : moving ? 'moving' : (lens.follow ?? 'wide'), started)
    hover(now)
    if (now - lastUi > 94) {
      ui.sync()
      lastUi = now
    }
    requestAnimationFrame(frame)
  }
  resize(player.paused ? 4900000 : budget)
  draw()
  document.querySelector('#loading').remove()
  requestAnimationFrame(frame)
}

start().catch((error) => {
  const loading = document.querySelector('#loading')
  if (loading) loading.textContent = '无法打开潮池，请检查浏览器是否支持 WebGL 2 后重试。'
  console.error(error)
})
