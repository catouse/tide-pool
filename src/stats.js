// On-demand readout for repeatable checks on the production build.
export function meter(canvas, player, renderer) {
  const el = document.createElement('output')
  el.style.cssText =
    'position:fixed;top:88px;left:20px;pointer-events:none;z-index:10;padding:7px 10px;color:white;background:#071d21cc;border-radius:6px;font:12px/1.5 monospace;white-space:pre'
  document.body.append(el)
  const times = [],
    costs = []
  let last = 0,
    updated = 0
  return (now, state, started) => {
    if (last && now - last < 500) {
      times.push(now - last)
      costs.push(performance.now() - started)
      if (times.length > 120) {
        times.shift()
        costs.shift()
      }
    }
    last = now
    if (now - updated < 500 || !times.length) return
    updated = now
    const p95 = (samples) => [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * 0.95) - 1].toFixed(1)
    const { calls, triangles } = renderer.info.render
    el.textContent = [
      innerWidth + '×' + innerHeight + ' → ' + canvas.width + '×' + canvas.height,
      'P95 ' + p95(times) + ' ms  CPU ' + p95(costs) + ' ms  n=' + times.length,
      calls + ' draws  ' + Math.round(triangles / 1000) + 'k triangles',
      'step ' + player.pool.tick + ' · ' + state,
    ].join('\n')
  }
}
