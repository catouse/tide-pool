import { byId, tideHeight, tideLabel, act, HIGH, LOW, MAX_SHELLS } from '../sim/pool.js'
import { names } from '../scene/shells.js'
import { icon } from './icons.js'

const button = (id, symbol, label, text = '', style = '') =>
  '<button type="button" data-action="' +
  id +
  '" aria-label="' +
  label +
  '" title="' +
  label +
  '" class="' +
  style +
  '">' +
  (symbol ? icon(symbol) : '') +
  (text ? '<span>' + text + '</span>' : '') +
  '</button>'

const pad = (n) => String(n).padStart(2, '0')
const tideNames = ['低潮', '涨潮', '高潮', '退潮']
const centimeters = (h) => (Math.round(100 * h) / 10).toFixed(1) + ' cm'
const curveY = (t) => 6 + 23 * (1 - (tideHeight(t) - LOW) / (HIGH - LOW))
const waveD = Array.from(
  { length: 121 },
  (_, i) => (i ? 'L' : 'M') + i * 1.5 + ' ' + curveY(i / 120).toFixed(2),
).join('')

function markup() {
  return `
    <header>
      <button data-action="title" id="brand" aria-label="潮池 · Tide Pool，回到全景">
        <img alt="" width="47" height="47" src="${import.meta.env.BASE_URL}mark.svg">
        <span><b>潮池</b><small>TIDE POOL</small></span>
      </button>
      <div class="transport">
        <span id="clock"></span>
        <div class="glass playback">
          ${button('play', 'pause', '暂停（空格）')}<i></i>${button('speed', null, '切换速度', '1×')}
        </div>
        ${button('audio', 'mute', '开启水声', '', 'glass circle')}
        ${button('full', 'full', '全屏（F）', '', 'glass circle')}
      </div>
    </header>
    <div id="tides">
      <button data-action="tides" id="readout" aria-expanded="false" aria-controls="phase">
        <span class="measurement">${icon('wave')}<b></b><span id="cm"></span>${icon('up')}</span>
        <svg id="chart" viewBox="-5 0 191 37" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="current" x1="0" x2="0" y1="0" y2="1">
              <stop stop-color="#79eedb" stop-opacity=".48"/><stop offset="1" stop-color="#96eadd" stop-opacity=".02"/>
            </linearGradient>
            <clipPath id="progress"><rect width="0" height="37"/></clipPath>
          </defs>
          <path d="${waveD}V37H0Z" fill="url(#current)"/>
          <path d="${waveD}" stroke="#ffffff9c" stroke-width="1.45" fill="none"/>
          <path d="${waveD}" stroke="#a5f6dc" stroke-width="2" fill="none" clip-path="url(#progress)"/>
          <path id="guide" stroke="#fff" stroke-dasharray="2 2" opacity=".88"/>
          <g id="dot"><circle r="6" fill="#b1fff0" opacity=".27"/><circle r="3.6" fill="#effffb"/></g>
        </svg>
      </button>
      <section id="phase" class="glass pop" hidden>
        <h2>调节潮位${button('close', 'close', '关闭')}</h2>
        <div class="phases">${tideNames.map((name, i) => button('phase-' + i, null, name, name)).join('')}</div>
        <input id="height" type="range" min="0" max="100" aria-label="潮位">
        <div class="range-label"><span>${centimeters(LOW)}</span><span>${centimeters(HIGH)}</span></div>
      </section>
    </div>
    <div class="center">
      <div id="activity" class="glass" aria-live="polite" hidden><em></em><span></span></div>
      <nav id="dock" class="glass" aria-label="观察与互动">
        ${button('home', 'home', '全景（0）', '全景')}
        <i></i>
        ${button('follow', 'crab', '观察寄居蟹（C）', '观察寄居蟹')}
        <div id="select" hidden>
          ${button('prev', 'left', '上一只寄居蟹')}
          <span class="subject">${icon('crab')}<b></b></span>
          ${button('next', 'right', '下一只寄居蟹')}
        </div>
        <i></i>
        ${button('offer', 'shell', '在寄居蟹附近放一枚空壳（S）', '投放空壳')}
      </nav>
    </div>
    <div class="edge">
      <section id="guidebook" class="glass pop" hidden>
        <h2>观察潮池 ${button('close', 'close', '关闭')}</h2>
        <dl>
          <dt>旋转视角</dt><dd>拖动</dd>
          <dt>平移镜头</dt><dd>右键或双指拖动</dd>
          <dt>缩放</dt><dd>滚轮或双指捏合</dd>
          <dt>跟拍</dt><dd>点寄居蟹或空壳</dd>
          <dt>惊动寄居蟹</dt><dd>轻点它身旁的水面</dd>
          <dt>切换潮位</dt><dd>点潮汐曲线</dd>
          <dt>暂停或继续</dt><dd>空格</dd>
          <dt>隐藏控件</dt><dd>H</dd>
        </dl>
      </section>
      ${button('help', 'help', '操作说明', '', 'circle glass')}
      <div class="glass zoom">${button('minus', 'minus', '缩小（−）')}<i></i>${button('plus', 'plus', '放大（+）')}</div>
    </div>
    <p id="hint" hidden></p>
  `
}

function actionText(pool, c) {
  if (c.owner !== undefined) return names[c.kind] + ' · 空壳'
  const s = byId(pool, c.target)
  switch (c.state) {
    case 'approach':
      return '正向' + names[s.kind] + '靠近'
    case 'inspect':
      return '用螯足试探壳口'
    case 'exchange':
      return '转身，钻入新壳'
    case 'settle':
      return '换壳成功 · ' + names[byId(pool, c.shell).kind]
    case 'hide':
      return '受到惊动，缩进壳里'
    case 'walk':
      return c.y > pool.level ? '爬向浅水' : '在沙地上觅食'
    default:
      return '停在' + (c.y > pool.level ? '湿沙上' : '浅水中') + '休息'
  }
}

export function createPanel(pool, lens, player) {
  const ui = document.createElement('div')
  ui.id = 'ui'
  ui.innerHTML = markup()
  document.querySelector('#app').append(ui)
  const $ = (name) => ui.querySelector(name)
  const control = (name) => $('[data-action="' + name + '"]')
  const wave = $('#readout'),
    phases = $('#phase'),
    help = $('#guidebook')
  const level = $('#height'),
    status = $('#activity'),
    hint = $('#hint')
  const playback = control('play'),
    clock = $('#clock')
  const audio = new Audio()
  audio.loop = true
  audio.preload = 'none'
  audio.src = import.meta.env.BASE_URL + 'shore.mp3'
  let sound = false,
    notice = '',
    popup = null,
    timeout,
    sliding = false

  function inform(text, ms = 2300) {
    notice = text
    clearTimeout(timeout)
    timeout = setTimeout(() => {
      notice = ''
      sync()
    }, ms)
  }
  function close() {
    if (!popup) return false
    popup.hidden = true
    popup = null
    wave.setAttribute('aria-expanded', 'false')
    control('help').setAttribute('aria-expanded', 'false')
    return true
  }
  function show(panel) {
    const open = popup === panel
    close()
    if (!open) {
      popup = panel
      panel.hidden = false
      const trigger = panel === phases ? wave : control('help')
      trigger.setAttribute('aria-expanded', 'true')
    }
  }
  function mainCrab() {
    const selected = byId(pool, lens.follow)
    if (selected?.shell) return selected
    return pool.crabs.find((c) => c.target) ?? pool.crabs.find((c) => c.state === 'settle') ?? pool.crabs[0]
  }
  function select(id) {
    close()
    notice = ''
    lens.select(id)
    hint.hidden = true
    sync()
  }
  function offer() {
    const focused = byId(pool, lens.follow)
    const candidates = focused?.shell ? [focused] : pool.crabs
    const c =
      candidates.find(
        (crab) =>
          !crab.target && crab.state !== 'hide' && !pool.shells.some((s) => s.falling && s.offeredTo === crab.id),
      ) ?? mainCrab()
    select(c.id)
    if (c.target) return inform('它已经找到一枚空壳')
    if (c.state === 'hide') return inform('等它探出身子再投壳')
    if (pool.shells.some((s) => s.falling && s.offeredTo === c.id)) return inform('空壳正在下落')
    if (pool.shells.length >= MAX_SHELLS) return inform('池中螺壳已达上限')
    const s = act(pool, { type: 'offer', id: c.id })
    if (!s) return inform('附近没有放壳的空地')
    inform(player.paused ? '继续播放后，空壳会落下' : '已投放' + names[s.kind], 1350)
  }
  function togglePlay() {
    player.paused = !player.paused
    player.reset = true
    notice = ''
    if (sound) playAudio()
  }
  async function playAudio() {
    if (!sound || document.hidden || player.paused) {
      audio.pause()
      return
    }
    try {
      await audio.play()
    } catch (e) {
      if (e.name === 'AbortError') return
      sound = false
      inform('当前浏览器无法播放水声')
      sync()
    }
  }
  document.addEventListener('visibilitychange', playAudio)
  document.addEventListener('fullscreenchange', sync)
  async function full() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      inform('当前窗口不支持全屏')
    }
  }
  function run(cmd) {
    if (cmd === 'tides') show(phases)
    else if (cmd === 'help') show(help)
    else if (cmd === 'close') close()
    else if (cmd.startsWith('phase-')) {
      const i = Number(cmd.at(-1))
      act(pool, i % 2 ? { type: 'tide', direction: i === 1 ? 1 : -1 } : { type: 'tide', phase: i / 4 })
      close()
      if (player.paused) inform('继续播放后潮位会变化')
    } else {
      close()
      switch (cmd) {
        case 'home':
        case 'title':
          select(null)
          break
        case 'follow':
          select(mainCrab().id)
          break
        case 'prev':
        case 'next': {
          const i = pool.crabs.indexOf(mainCrab())
          select(pool.crabs[(i + (cmd === 'next' ? 1 : pool.crabs.length - 1)) % pool.crabs.length].id)
          break
        }
        case 'offer':
          offer()
          break
        case 'play':
          togglePlay()
          break
        case 'speed':
          player.rate = { 1: 2, 2: 5, 5: 10, 10: 1 }[player.rate]
          break
        case 'audio':
          sound = !sound
          playAudio()
          break
        case 'full':
          full()
          break
        case 'plus':
          lens.zoom(-0.24)
          break
        case 'minus':
          lens.zoom(0.24)
          break
        case 'hide':
          ui.hidden = !ui.hidden
          break
      }
    }
    sync()
  }
  ui.addEventListener('click', (e) => {
    const item = e.target.closest('[data-action]')
    if (item) run(item.dataset.action)
  })
  level.addEventListener('input', () => {
    sliding = true
    level.setAttribute('aria-valuetext', centimeters(LOW + ((HIGH - LOW) * level.value) / 100))
  })
  level.addEventListener('change', () => {
    const h = Math.acos(1 - Number(level.value) / 50) / (Math.PI * 2)
    act(pool, { type: 'tide', phase: h })
    sliding = false
    if (player.paused) inform('继续播放后潮位会变化')
  })
  function symbol(item, key, label) {
    if (item.dataset.symbol === key) return
    item.dataset.symbol = key
    item.innerHTML = icon(key)
    item.title = label
    item.setAttribute('aria-label', label)
  }
  function write(el, text) {
    if (el.textContent !== text) el.textContent = text
  }
  function sync() {
    const c = byId(pool, lens.follow)
    control('home').classList.toggle('active', !c && !lens.manual)
    control('follow').hidden = !!c?.shell
    $('#select').hidden = !c?.shell
    if (c?.shell) write($('.subject b'), '寄居蟹 ' + pad(pool.crabs.indexOf(c) + 1))
    const text = notice || (c ? actionText(pool, c) : '')
    status.hidden = !text
    if (text) write($('#activity span'), text)
    status.classList.toggle('success', c?.state === 'settle')
    symbol(playback, player.paused ? 'play' : 'pause', player.paused ? '继续播放（空格）' : '暂停（空格）')
    write(control('speed').querySelector('span'), player.rate + '×')
    symbol(control('audio'), sound ? 'sound' : 'mute', sound ? '关闭水声' : '开启水声')
    symbol(
      control('full'),
      document.fullscreenElement ? 'small' : 'full',
      document.fullscreenElement ? '退出全屏（F）' : '全屏（F）',
    )
    if (!document.fullscreenEnabled) control('full').hidden = true
    const hour = pad(Math.floor(pool.hour)) + ':' + pad(Math.floor(pool.hour * 60) % 60)
    if (clock.textContent !== hour)
      clock.innerHTML = icon(pool.day > 0.47 ? 'sun' : 'moon') + '<span>' + hour + '</span>'
    const tide = tideLabel(pool),
      cm = centimeters(pool.level)
    write($('.measurement b'), tide)
    write($('#cm'), cm)
    wave.setAttribute('aria-label', tide + ' ' + cm + '，调节潮位')
    const x = pool.phase * 180,
      y = curveY(pool.phase)
    $('#dot').setAttribute('transform', 'translate(' + x + ' ' + y + ')')
    $('#guide').setAttribute('d', 'M' + x + ' ' + y + 'V36')
    $('#progress rect').setAttribute('width', x)
    if (!sliding) {
      const h = pool.change ? tideHeight(pool.change.start + pool.change.span) : pool.level
      level.value = (100 * (h - LOW)) / (HIGH - LOW)
      level.setAttribute('aria-valuetext', centimeters(h))
    }
    if (popup === phases) tideNames.forEach((n, i) => control('phase-' + i).classList.toggle('active', n === tide))
    audio.volume = (0.44 + 0.26 * pool.level) * (1 - 0.18 * lens.closeUp)
  }
  function hover(hit, x, y) {
    const obj = byId(pool, hit?.id)
    if (!obj || ui.hidden || popup || obj.id === lens.follow) {
      hint.hidden = true
      return
    }
    write(hint, obj.shell ? '寄居蟹 ' + pad(pool.crabs.indexOf(obj) + 1) : names[obj.kind] + ' · 空壳')
    hint.hidden = false
    hint.style.transform =
      'translate(' + Math.max(10, Math.min(innerWidth - 136, x + 14)) + 'px,' + Math.max(10, y - 42) + 'px)'
  }
  sync()
  return {
    run,
    select,
    sync,
    close,
    hover,
    restore() {
      if (!ui.hidden) return false
      ui.hidden = false
      return true
    },
  }
}
