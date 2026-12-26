import { clamp } from '../sim/math.js'
import { act } from '../sim/pool.js'
import { surface, waterAt } from '../sim/habitat.js'

export function bindInput(player, ui) {
  const canvas = player.lens.canvas,
    points = new Map()
  let start, drag, pan, dismissed, picked, last, span
  let heldAt, sweeping, lastWater
  let hoverAt,
    lastHover = 0
  const point = (e) => ({ x: e.clientX, y: e.clientY })
  const separation = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

  function pinch() {
    const [a, b] = points.values(),
      d = Math.max(1, separation(a, b))
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    if (span) {
      if (!player.lens.follow) player.lens.pan((mid.x - last.x) / innerHeight, (last.y - mid.y) / innerHeight)
      player.lens.zoom(clamp(Math.log(span / d), -0.22, 0.22), mid.x, mid.y)
    }
    span = d
    last = mid
  }
  function clearHover() {
    hoverAt = null
    ui.hover(null)
    canvas.style.cursor = ''
  }
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    clearHover()
    canvas.focus({ preventScroll: true })
    points.set(e.pointerId, point(e))
    canvas.setPointerCapture(e.pointerId)
    if (points.size > 1) {
      drag = true
      sweeping = false
      pinch()
      return
    }
    start = last = point(e)
    heldAt = e.timeStamp
    sweeping = false
    pan = e.button !== 0 || e.shiftKey
    drag = false
    dismissed = ui.close()
    if (!dismissed && player.observer.enabled) player.observer.stop()
    picked = player.lens.pick(start.x, start.y, e.pointerType !== 'mouse')
  })
  canvas.addEventListener('pointermove', (e) => {
    const now = point(e)
    if (!points.has(e.pointerId)) {
      if (e.pointerType === 'mouse' && !points.size) hoverAt = now
      return
    }
    points.set(e.pointerId, now)
    if (points.size > 1) return pinch()
    if (!drag && separation(now, start) < (e.pointerType === 'mouse' ? 4 : 9)) return
    if (
      !drag &&
      !pan &&
      !picked &&
      !ui.feeding &&
      !dismissed &&
      !player.paused &&
      !player.replay &&
      (e.altKey || e.timeStamp - heldAt > 285)
    ) {
      lastWater = player.lens.point(start.x, start.y).clone()
      sweeping = surface(lastWater.x, lastWater.z) < waterAt(player.pool, lastWater.x, lastWater.z)
    }
    drag = true
    if (sweeping) {
      const hit = player.lens.point(now.x, now.y)
      if (Math.hypot(hit.x - lastWater.x, hit.z - lastWater.z) > 0.085) {
        if (!player.paused && !player.replay)
          act(player.pool, {
            type: 'stroke',
            x: hit.x,
            z: hit.z,
            dx: hit.x - lastWater.x,
            dz: hit.z - lastWater.z,
          })
        lastWater.copy(hit)
      }
      last = now
      return
    }
    const dx = now.x - last.x,
      dy = now.y - last.y
    if (pan && player.replay) return
    if (pan) player.lens.pan(dx / innerHeight, -dy / innerHeight)
    else player.lens.orbit((dx * 3.42) / Math.min(innerWidth, innerHeight), (dy * 2.53) / innerHeight)
    last = now
  })
  function finish(e) {
    if (!points.delete(e.pointerId)) return
    span = 0
    if (points.size) {
      last = points.values().next().value
      return
    }
    if (drag || pan || dismissed || e.type !== 'pointerup' || ui.restore()) return
    if (player.replay) return
    if (ui.feeding) ui.feedAt(start)
    else if (picked) ui.select(picked.id)
    else if (!player.paused) {
      const hit = player.lens.point(start.x, start.y)
      act(player.pool, { type: 'splash', x: hit.x, z: hit.z })
    }
  }
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(event, finish)
  canvas.addEventListener('pointerleave', clearHover)
  canvas.addEventListener('contextmenu', (e) => e.preventDefault())
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      clearHover()
      ui.close()
      if (player.observer.enabled) player.observer.stop()
      const units = e.deltaMode === 0 ? 1 : e.deltaMode === 1 ? 16 : innerHeight
      player.lens.zoom(clamp(e.deltaY * units * (e.ctrlKey ? 0.009 : 0.00194), -0.48, 0.48), e.clientX, e.clientY)
    },
    { passive: false },
  )
  window.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    if (e.target.tagName === 'INPUT' && /^(Arrow|Home|End|Page)/.test(e.key)) return
    if (e.target.tagName === 'BUTTON' && e.key === 'Enter') return
    let cmd = {
      ' ': 'play',
      p: 'play',
      c: 'follow',
      a: 'observe',
      b: 'feed',
      s: e.shiftKey ? 'choose' : 'offer',
      h: 'hide',
      f: 'full',
      0: 'home',
      home: 'home',
      '=': 'plus',
      '+': 'plus',
      '-': 'minus',
      t: 'tides',
      '?': 'help',
      '[': 'prev',
      ']': 'next',
    }[e.key.toLowerCase()]
    if (e.key === 'Escape') {
      if (ui.close() || ui.restore()) return
      cmd = ui.feeding ? 'feed' : player.observer.enabled ? 'observe' : 'home'
    }
    if (cmd) {
      e.preventDefault()
      if (!e.repeat || cmd === 'plus' || cmd === 'minus') ui.run(cmd)
    } else if (e.key.startsWith('Arrow')) {
      e.preventDefault()
      if (player.observer.enabled) player.observer.stop()
      const x = (e.key === 'ArrowLeft') - (e.key === 'ArrowRight')
      const y = (e.key === 'ArrowUp') - (e.key === 'ArrowDown')
      if (e.shiftKey && !player.replay) player.lens.pan(x * 0.064, y * 0.064)
      else player.lens.orbit(x * 0.112, y * 0.095)
    }
  })
  return (now) => {
    if ((player.replay || ui.feeding) && hoverAt) clearHover()
    if (!hoverAt || now - lastHover < 85) return
    lastHover = now
    const { x, y } = hoverAt,
      hit = player.lens.pick(x, y)
    ui.hover(hit, x, y)
    canvas.style.cursor = hit ? 'pointer' : ''
  }
}
