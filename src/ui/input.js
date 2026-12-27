import { clamp } from '../sim/math.js'
import { act, byId } from '../sim/pool.js'
import { surface, waterAt } from '../sim/habitat.js'

export function bindInput(player, ui) {
  const canvas = player.lens.canvas,
    points = new Map()
  let start, drag, pan, dismissed, picked, last, span
  let heldAt, sweeping, lastWater, onWater, offsetX, offsetZ, stirred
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
    if (ui.placing) ui.preview(null)
    canvas.style.cursor = ''
  }
  function clearPress() {
    if (player.press && player.paused) player.invalidate()
    player.press = null
  }
  // A held finger can rest on the water without sending a splash or an
  // input to the replay. Only displacement applies momentum to the pool.
  function ready(now, force = false) {
    if (points.size !== 1 || drag || pan || dismissed || (!onWater && !force) || ui.feeding || ui.placing || player.replay)
      return false
    // A paused dimple needs a single still frame, not a render loop.
    if (player.paused && player.press) return true
    const age = now - heldAt - 285
    if (!force && age < 0) return false
    const hit = player.lens.point(start.x, start.y)
    if (surface(hit.x, hit.z, player.pool) >= waterAt(player.pool, hit.x, hit.z)) return false
    // Seen obliquely, the surface above a sinking blade can be a long
    // way from the screen hit. Start the sweep in the blade's column.
    const strip = picked?.id.startsWith('kelp-') && byId(player.pool, picked.id)
    offsetX = strip ? strip.x - hit.x : 0
    offsetZ = strip ? strip.z - hit.z : 0
    if (lastWater) lastWater.copy(hit)
    else lastWater = hit.clone()
    player.press ??= {}
    player.press.x = hit.x
    player.press.z = hit.z
    player.press.age = player.paused ? 0.24 : Math.max(0, age / 1000)
    if (player.paused) player.invalidate()
    return true
  }
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    if (player.comparison) return
    clearHover()
    clearPress()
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
    stirred = false
    pan = e.button !== 0 || e.shiftKey
    drag = false
    dismissed = ui.close()
    if (!dismissed && player.observer.enabled) player.observer.stop()
    picked = player.lens.pick(start.x, start.y, e.pointerType !== 'mouse')
    onWater = !picked || picked.id.startsWith('kelp-')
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
    if (!drag) sweeping = ready(e.timeStamp, e.altKey)
    clearPress()
    drag = true
    if (sweeping) {
      const hit = player.lens.point(now.x, now.y)
      const dx = hit.x - lastWater.x,
        dz = hit.z - lastWater.z
      const run = Math.hypot(dx, dz)
      if (run > 0.085) {
        if (!player.replay) {
          const count = Math.min(8, Math.ceil(run / 0.28))
          for (let i = 0; i < count; i++) {
            const x = lastWater.x + offsetX + dx * ((i + 0.5) / count)
            const z = lastWater.z + offsetZ + dz * ((i + 0.5) / count)
            if (act(player.pool, { type: 'stroke', x, z, dx, dz })) stirred = true
          }
          if (stirred && player.paused) player.invalidate()
        }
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
    const held = !!player.press
    clearPress()
    span = 0
    if (points.size) {
      last = points.values().next().value
      return
    }
    if (stirred && player.paused && !player.replay && e.type === 'pointerup') ui.inform('已拨水，继续播放看水流')
    if (held || drag || pan || dismissed || e.type !== 'pointerup' || ui.restore()) return
    if (player.replay) return
    if (ui.placing) ui.placeAt(start)
    else if (ui.feeding) ui.feedAt(start)
    else if (picked) ui.select(picked.id)
    else {
      const hit = player.lens.point(start.x, start.y)
      act(player.pool, { type: 'splash', x: hit.x, z: hit.z })
      if (player.paused) {
        player.invalidate()
        const wet = surface(hit.x, hit.z, player.pool) < waterAt(player.pool, hit.x, hit.z)
        ui.inform((wet ? '已点水' : '轻敲了沙地') + '，继续播放看反应')
      }
    }
  }
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(event, finish)
  window.addEventListener('blur', () => {
    points.clear()
    clearPress()
    span = 0
    clearHover()
  })
  canvas.addEventListener('pointerleave', clearHover)
  canvas.addEventListener('contextmenu', (e) => e.preventDefault())
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      if (player.comparison) return
      clearHover()
      if (points.size) {
        drag = true
        sweeping = false
        clearPress()
      }
      ui.close()
      if (player.observer.enabled) player.observer.stop()
      const units = e.deltaMode === 0 ? 1 : e.deltaMode === 1 ? 16 : innerHeight
      player.lens.zoom(clamp(e.deltaY * units * (e.ctrlKey ? 0.009 : 0.00194), -0.48, 0.48), e.clientX, e.clientY)
    },
    { passive: false },
  )
  window.addEventListener('keydown', (e) => {
    if (player.comparison) return
    if (e.altKey || e.ctrlKey || e.metaKey) return
    if (e.target.tagName === 'INPUT' && /^(Arrow|Home|End|Page)/.test(e.key)) return
    if (e.target.tagName === 'BUTTON' && e.key === 'Enter') return
    let cmd = {
      ' ': 'play',
      p: 'play',
      c: 'follow',
      a: 'observe',
      b: 'feed',
      l: 'copy',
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
      cmd = ui.placing ? 'cancel-drop' : ui.feeding ? 'feed' : player.observer.enabled ? 'observe' :
        player.retrying && !player.replay ? 'original' : 'home'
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
    if (points.size && !ready(now)) clearPress()
    if ((player.replay || ui.feeding) && hoverAt) clearHover()
    if (!hoverAt || now - lastHover < 85) return
    lastHover = now
    if (ui.placing) return ui.preview(hoverAt)
    const { x, y } = hoverAt,
      hit = player.lens.pick(x, y)
    ui.hover(hit, x, y)
    canvas.style.cursor = hit ? 'pointer' : ''
  }
}
