import { byId, tideHeight, tideLabel, act, dropSize, STEP, HIGH, LOW, MAX_SHELLS } from '../sim/pool.js'
import { names } from '../scene/shells.js'
import { familiar, liftEffort, offerings, transferProgress } from '../sim/choice.js'
import { waterAt } from '../sim/habitat.js'
import { aperture, disturbance, spineResponse } from '../sim/reef-life.js'
import { icon, shellIcon } from './icons.js'
import { Soundscape } from './sound.js'
import { continuation, snapToMark } from './moments.js'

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
const events = {
  compare: '再选', revisit: '回头',
  approach: '靠近', contact: '触壳', pour: '倾壳', turn: '转身', try: '试走',
  swap: '换好', return: '换回', decline: '放下', startle: '受惊',
}
const tideNames = ['低潮', '涨潮', '高潮', '退潮']
const centimeters = (h) => (Math.round(100 * h) / 10).toFixed(1) + ' cm'
const curveY = (t) => 6 + 23 * (1 - (tideHeight(t) - LOW) / (HIGH - LOW))
const phaseOf = (percent) => Math.acos(1 - Number(percent) / 50) / (Math.PI * 2)
const waveD = Array.from(
  { length: 121 },
  (_, i) => (i ? 'L' : 'M') + i * 1.5 + ' ' + curveY(i / 120).toFixed(2),
).join('')

const shellNotes = {
  light: '小巧 · 薄壁',
  roomy: '宽口 · 圆润',
  heavy: '大号 · 厚重',
  chipped: '中号 · 壳口有缺损',
}
const rejections = {
  chip: '壳口有缺损，放下了',
  tight: '壳口太窄，放下了',
  loose: '壳太大，放下了',
  heavy: '新壳太重，留下原壳',
  keep: '转了转，还是原壳合适',
}

function markup() {
  return `
    <header>
      <button data-action="title" id="brand" aria-label="潮池 · Tide Pool，回到全景">
        <img alt="" width="47" height="47" src="${import.meta.env.BASE_URL}mark.svg">
        <span><b>潮池</b><small>TIDE POOL</small></span>
      </button>
      ${button('original', 'left', '结束重试，回到原现场（Esc）', '回到原现场', 'glass')}
      ${button('compare', null, '按住对照原片，松开返回重试', '按住看原片', 'glass')}
      <div class="transport">
        <span id="clock"></span>
        <div class="glass playback">
          ${button('play', 'pause', '暂停（空格）')}<i></i>${button('speed', null, '切换速度', '1×')}
        </div>
        ${button('observe', 'binoculars', '自然观察（A）', '', 'glass circle')}
        ${button('copy', 'link', '复制这一刻的链接（L）', '', 'glass circle')}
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
          <circle id="goal" r="3.5" fill="#173c40" stroke="#aff9e5" stroke-width="1.5" hidden/>
          <g id="dot"><circle r="6" fill="#b1fff0" opacity=".27"/><circle r="3.6" fill="#effffb"/></g>
        </svg>
      </button>
      <section id="phase" class="glass pop" hidden>
        <h2>调节潮位${button('close', 'close', '关闭')}</h2>
        <div class="phases">${tideNames.map((name, i) => button('phase-' + i, null, name, name)).join('')}</div>
        <input id="height" type="range" min="0" max="100" aria-label="潮位">
        <div class="range-label">
          <span>${centimeters(LOW)}</span><span id="target"></span><span>${centimeters(HIGH)}</span>
        </div>
        ${button('wave', null, '掀起一阵浪', '掀起一阵浪')}
      </section>
    </div>
    <div class="center">
      <div id="activity" class="glass" hidden>
        <em></em><span aria-live="polite"></span>
        ${button('trace', null, '跟随碎藻', '跟随碎藻')}
        ${button('review', 'replay', '回看换壳', '回看换壳')}
        ${button('incident', null, '回看受惊', '回看受惊')}
        ${button('relay', null, '接力回看', '接力回看')}
        ${button('old', null, '看旧壳', '看旧壳')}
        ${button('also', null, '同一刻', '同一刻')}
        ${button('cancel-drop', null, '取消投放（Esc）', '取消')}
      </div>
      <nav id="review" class="glass" hidden aria-labelledby="review-title">
        <span id="review-title">换壳回放</span>
        ${button('retry', null, '从这里重试，保留原现场', '从这里重试')}
        <div id="scrub">
          <span id="elapsed" aria-hidden="true"></span>
          <div id="marks" aria-hidden="true"></div>
          <input type="range" min="0" value="0" aria-label="回放进度" title="上下方向键跳到上一个或下一个动作">
        </div>
        ${button('resume', 'close', '返回现场（Esc）', '返回现场')}
      </nav>
      <section id="shells" class="glass pop" aria-label="挑选空壳" hidden>
        <h2>挑选空壳
          <button data-action="aim" aria-pressed="false" title="选好壳后点水面或沙地">选落点</button>
          ${button('close', 'close', '关闭')}
        </h2>
        ${Object.entries(offerings)
          .map(
            ([style, s]) => `<button data-action="drop-${style}" title="点按投放，或直接拖进潮池">
          ${shellIcon(style, s.scale)}
          ${names[s.kind]}<small>${shellNotes[style]}</small>
        </button>`,
          )
          .join('')}
      </section>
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
        <div class="offering">
          ${button('offer', 'shell', '投放空壳（S），长按挑选', '投放空壳')}
          <button data-action="choose" aria-controls="shells" aria-expanded="false" title="挑选空壳（Shift + S）" aria-label="挑选空壳">${icon('up')}</button>
        </div>
        <i></i>
        ${button('feed', 'leaf', '投喂海藻（B），再点投放位置', '投喂')}
      </nav>
    </div>
    <div class="edge">
      <section id="guidebook" class="glass pop" hidden>
        <h2>观察潮池 ${button('close', 'close', '关闭')}</h2>
        <dl>
          <dt>旋转视角</dt><dd>拖动</dd>
          <dt>平移镜头</dt><dd>右键或双指拖动</dd>
          <dt>缩放</dt><dd>滚轮或双指捏合</dd>
          <dt>跟拍</dt><dd>点生物、空壳或藻片</dd>
          <dt>自然观察</dt><dd>按 A，拖动可接管</dd>
          <dt>挑选空壳</dt><dd>长按投放空壳，可拖入池中</dd>
          <dt>投喂海藻</dt><dd>按 B 再点投放位置</dd>
          <dt>惊动寄居蟹</dt><dd>轻点它身旁的水面</dd>
          <dt>切换潮位</dt><dd>点潮汐曲线</dd>
          <dt>拨动水流</dt><dd>按住水面片刻再划动</dd>
          <dt>暂停或继续</dt><dd>空格</dd>
          <dt>隐藏控件</dt><dd>H</dd>
        </dl>
        ${button('share', 'link', '复制这一刻的链接（L）', '复制这一刻的链接（L）')}
      </section>
      ${button('help', 'help', '操作说明', '', 'circle glass')}
      <div class="glass zoom">${button('minus', 'minus', '缩小（−）')}<i></i>${button('plus', 'plus', '放大（+）')}</div>
    </div>
    <p id="hint" hidden></p>
    <div id="landing" aria-hidden="true" hidden></div>
  `
}

function actionText(pool, c) {
  if (c.species === 'shrimp') {
    if (c.fear > 0.44) return '小虾受惊，弹尾后退'
    if (c.state === 'enter') return '一只小虾随涨潮游进深沟'
    if (c.state === 'shelter') return '小虾藏在岩缝里，探出长须'
    if (c.state === 'emerge') return '小虾游出岩缝，贴近沙底'
    if (c.state === 'pick') return c.pinch ? '小虾用前螯撕下碎藻' : '小虾游向沙底的碎藻'
    if (c.state === 'chew') return '小虾把碎藻送到嘴边'
    if (c.state === 'leave') return '潮水退去，小虾游回深沟'
    return c.state === 'back' ? '小虾退回岩缝' : '小虾正在沙底找碎藻'
  }
  if (c.species === 'star') {
    if (c.reach > 0.97) return '海星的腕尖贴上了贻贝'
    if (c.reach > 0.1) return c.withdrawing ? '贻贝合拢，海星收回腕足' : '海星正向贻贝伸出腕足'
    return waterAt(pool, c.x, c.z) < c.y ? '海星紧贴露出的岩面' : '海星用管足沿岩面爬行'
  }
  if (c.species === 'urchin') {
    const { shade, alarm } = spineResponse(pool, c)
    if (alarm > 0.15) return '波纹传来，海胆竖起棘刺'
    if (shade > 0.13) return '阴影掠过，海胆一侧的棘刺立起'
    return waterAt(pool, c.x, c.z) < c.y ? '海胆伏在露出的岩面上' : '海胆的棘刺随水流微微摆动'
  }
  if (c.species === 'mussel') {
    const open = aperture(pool, c)
    if (waterAt(pool, c.x, c.z) <= c.y + c.w * 0.64) return '贻贝合紧双壳，等待涨潮'
    if (disturbance(pool, c) > 0.15) return '波纹传来，贻贝迅速合壳'
    return open > 0.6 ? '贻贝张开一道缝，滤食水中的颗粒' : open > 0 ? '贻贝微微张开双壳' : '海星的腕尖碰到了贻贝'
  }
  if (c.species === 'kelp') {
    if (c.id === pool.shrimp.meal) return pool.shrimp.pinch ? '小虾夹住了藻片边缘' : '小虾正游向藻片'
    if (c.heldBy?.startsWith('anemone-')) return '海葵卷住了藻片'
    if (c.heldBy) return '寄居蟹夹起了藻片'
    if (c.torn) {
      if (c.torn.stranded != null) return c.torn.dry > 0.56 ? '碎藻搁浅，边缘慢慢卷起' : '碎藻搁在退水的沙沿'
      if (pool.crabs.some((crab) => crab.meal === c.id)) return '寄居蟹正在靠近碎藻'
      if (!c.grounded && c.torn.afloat != null) return '水流又托起了搁浅的碎藻'
      if (c.grounded && c.torn.lee) return '碎藻停在螺壳背水的一侧'
      return c.grounded ? '撕下的碎藻落到了沙地上' : '小鱼撕下的碎藻随水漂走'
    }
    if (c.fragment && byId(pool, c.fragment)) return '小鱼争食，把藻片撕成了两块'
    if (c.nibbledBy?.startsWith('fish-'))
      return c.grounded ? '小鱼啄过，剩下的藻片落在池底' : '小鱼啄过，藻片还在漂'
    if (pool.fish.some((fish) => fish.chasing === c.id)) return '小鱼正游向藻片'
    if (pool.crabs.some((crab) => crab.meal === c.id)) return '寄居蟹正在靠近藻片'
    if (c.nibbledBy === pool.shrimp.id) return '小虾撕走了一口，剩下的藻片还在沙底'
    return c.grounded ? '藻片落在池底' : '藻片随水漂动'
  }
  if (c.species === 'fish') {
    if (c.fear > 0.13) return '小鱼受惊，游离鱼群'
    if (c.toreAt && pool.time - c.toreAt < 1.46) return '小鱼撕下了一块碎藻'
    if (c.peck && pool.time - c.peck.time < 1.35) return c.peck.last ? '小鱼吃掉了最后一口' : '小鱼啄下一口藻片'
    if (c.chasing) return '小鱼追逐水中的藻片'
    if (pool.day < 0.36) return '小鱼在深水沟里聚拢'
    return pool.trend > 0 ? '小鱼随潮水游动' : '小鱼在水中结群'
  }
  if (c.species === 'snail') {
    if (c.retreat > 0) return '小螺受惊，收回触角'
    if (c.trip) {
      if (c.active < 0.5) return '小螺停下来等潮水'
      if (c.trip.feeding) return '小螺刮食空壳上的藻膜'
      if (c.trip.returning) return '小螺正往岩面爬'
      return '小螺沿着湿沙爬向空壳'
    }
    return c.active > 0.5 ? '小螺正在刮食岩上的藻膜' : '小螺停在岩面上'
  }
  if (c.species === 'anemone') {
    if (c.meal) return '海葵收拢触手，卷住藻片'
    if (c.retreat || c.open < 0.42) return '海葵缩起触手'
    return c.open > 0.9 ? '海葵随水流舒展' : '海葵慢慢展开触手'
  }
  if (c.outgoing) return names[c.kind] + ' · 随回流滚向深水沟'
  if (c.rasp && pool.snails.some((s) => s.trip?.feeding && s.trip.shell === c.id))
    return names[c.kind] + ' · 小螺正在刮食藻膜'
  if (c.wear > 0.6 && !c.chipped && !c.nicked && !c.owner) return names[c.kind] + ' · 壳沿已磨薄'
  if (c.owner !== undefined)
    return (
      names[c.kind] +
      (c.rolling ? ' · 随浪滚入' : c.burial > 0.012 ? ' · 壳口埋在沙里' : c.chipped ? ' · 壳口有缺损' : c.nicked ? ' · 壳沿有小缺口' : ' · 空壳')
    )
  if (pool.shells.some((s) => s.offeredTo === c.id && s.falling)) return '等待空壳落底'
  const s = byId(pool, c.target)
  if (c.coverUntil > pool.time) return c.coverUntil - pool.time > 0.75 ? '受惊，躲进新壳' : '先伸出触角试探'
  if (c.alarm) return '收起触角，留意水波'
  if (c.returning && c.state !== 'exchange') return '背着太重，回头检查原壳'
  if (c.guard > 0.52 && (c.state === 'watch' || c.state === 'approach')) return '抢上前，伸出大螯护住壳口'
  switch (c.state) {
    case 'watch': {
      const vacancy = byId(pool, c.watching)
      const name = names[vacancy.kind]
      if (c.rival && vacancy.owner && c.speed > 0.02) return '跟在后面，等它换下' + name
      if (c.rival && !vacancy.owner && c.speed > 0.02)
        return vacancy.claimed ? '也看中了这枚' + name : '靠近刚腾出的' + name
      return '等在一旁，留意' + name
    }
    case 'trial':
      return c.comparing ? '再穿上以前的壳，试走几步' : '背起新壳，试走几步'
    case 'approach': {
      if (c.choice) return c.choice.id === s.id ? '回头找刚才的' + names[s.kind] :
        '放下' + names[c.choice.kind] + '，再看' + names[s.kind]
      if (c.revisiting) return '又发现了被水流带走的' + names[s.kind]
      const previous = pool.crabs.findIndex((crab) => crab !== c && crab.previousShell === s.id)
      if (previous >= 0) return '靠近 ' + pad(previous + 1) + ' 号留下的' + names[s.kind]
      return '正向' + names[s.kind] + '靠近'
    }
    case 'dig':
      return '用小螯拨开壳口的沙'
    case 'inspect':
      if (c.choice && c.choice.id !== s.id && c.elapsed > c.wait * 0.69) {
        const first = byId(pool, c.choice.id)
        if (first?.owner || first?.claimed) return '刚才的' + names[c.choice.kind] + '被别的蟹看中了'
        return '再看看刚才放下的' + names[c.choice.kind]
      }
      if (c.heft && c.elapsed > c.wait * 0.18 && c.elapsed < c.wait * 0.83) {
        if (c.elapsed > c.wait * 0.57) return '放稳后，再掂一次'
        if (c.pouring) return c.pouring === 'grit' ? '抖出壳里的细沙' : '把壳口朝下，沥出积水'
        return '撑住前足，抬高壳尾'
      }
      if (liftEffort(c, s) > 0.46) return '放低重壳，撑住前足再抬一次'
      if (familiar(c, s) && c.elapsed < c.wait * 0.44) return '认出了试过的' + names[s.kind]
      if (Math.cos(s.yaw - c.yaw) > -0.45) return '把壳口转向自己'
      if ((s.nicked || s.chipped) && c.elapsed > c.wait * 0.59) return '沿着缺口再探一次'
      if (c.wait > 3.85 && c.elapsed > c.wait * 0.45) return '掂量新壳，再看看原壳'
      return '用螯足试探壳口'
    case 'exchange': {
      const progress = transferProgress(c)
      if (c.reflex?.back) return '受惊，退回原壳'
      if (c.reflex) return c.elapsed - c.reflex.at < c.reflex.pause ? '突然停住，撑紧步足' : '加快动作，钻进' + names[s.kind]
      if (c.brace > 0.36) return progress < 0.4 ? '顶住浪涌，抓紧壳沿' : '压低身体，撑住沙底'
      if (progress < 0.28) return '从旧壳中探出身体'
      if (progress < 0.68) return '转身，腹部对准壳口'
      return '倒退钻进' + names[s.kind]
    }
    case 'settle':
      if (c.lostOld) return '原壳被别的蟹看中，留下了新壳'
      if (c.returned) return '换回了原来的' + names[byId(pool, c.shell).kind]
      if (c.profile === 0 && c.elapsed > 0.36 && c.elapsed < 1.45 && byId(pool, c.previousShell))
        return '探出头，再看一眼刚腾出的旧壳'
      if (c.preference === 'wear') return '换下了壳沿磨薄的旧壳'
      if (c.preference === 'sand') return '换上更轻的' + names[byId(pool, c.shell).kind]
      if (c.preference === 'surf') return '换好新壳，在水流中站稳'
      return '换壳成功 · ' + names[byId(pool, c.shell).kind]
    case 'decline':
      return rejections[c.reason]
    case 'hide':
      if (c.elapsed > c.wait - 0.85) return '小心探出身子'
      if (c.elapsed > c.wait - 1.51) return '伸出触角探了探'
      return '受到惊动，缩进壳里'
    case 'forage':
      return c.tracking ? '循着水流寻找藻片' : '发现了落在沙地上的藻片'
    case 'feed':
      return c.elapsed < 1.43 ? '用小螯夹起藻片' : '把藻片送到口边，一口口吃掉'
    case 'walk':
      return c.y > waterAt(pool, c.x, c.z) ? '爬向浅水' : '在沙地上觅食'
    default:
      if (c.claw.weight > 0.18) return '用小螯翻找沙里的食物'
      if (c.groom?.part === 'eye') return '低下眼柄，用小螯轻轻擦拭'
      if (c.groom?.part === 'antenna') return '用小螯梳理触角'
      if (c.groom?.part === 'rim') return '回身清理壳口的藻膜'
      return '停在' + (c.y > waterAt(pool, c.x, c.z) ? '湿沙上' : '浅水中') + '休息'
  }
}

export function createPanel(player) {
  let { pool, lens } = player
  const ui = document.createElement('div')
  ui.id = 'ui'
  ui.innerHTML = markup()
  document.querySelector('#app').append(ui)
  const $ = (name) => ui.querySelector(name)
  const control = (name) => $('[data-action="' + name + '"]')
  const wave = $('#readout'),
    phases = $('#phase'),
    help = $('#guidebook')
  const tray = $('#shells'), landing = $('#landing')
  let placing = null, gesture = null
  const level = $('#height'),
    status = $('#activity'),
    hint = $('#hint')
  const timeline = $('#review input')
  const compare = control('compare')
  const marks = $('#marks')
  const trace = control('trace')
  let marked, suggested, scrub
  const playback = control('play'),
    clock = $('#clock')
  const audio = new Soundscape(import.meta.env.BASE_URL + 'shore.mp3')
  let sound = false,
    audioRequest = 0,
    reviewId,
    incident,
    feeding = false,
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
    control('aim').setAttribute('aria-pressed', 'false')
    popup.hidden = true
    popup = null
    wave.setAttribute('aria-expanded', 'false')
    control('help').setAttribute('aria-expanded', 'false')
    control('choose').setAttribute('aria-expanded', 'false')
    return true
  }
  function show(panel) {
    const open = popup === panel
    close()
    if (!open) {
      popup = panel
      panel.hidden = false
      const trigger = panel === phases ? wave : control(panel === tray ? 'choose' : 'help')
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
    cancelDrop()
    player.observer.stop()
    feeding = false
    notice = ''
    lens.select(id)
    hint.hidden = true
    sync()
  }
  function feedAt(at) {
    const strip = act(pool, { type: 'feed', ...lens.feedSite(at.x, at.y) })
    if (strip) {
      feeding = false
      player.invalidate()
      if (player.paused) inform(strip.grounded ? '藻片已放在沙上，继续播放看谁来吃' : '藻片已入水，继续播放看谁来吃')
    } else if (pool.food.every((f) => f.bites)) {
      feeding = false
      inform('池里的藻片够多了，等一会儿再投喂')
    } else inform('请在潮池内投喂')
    sync()
  }
  function offer(style) {
    const focused = byId(pool, lens.follow)
    const candidates = focused?.shell ? [focused] : pool.crabs
    const c =
      candidates.find(
        (crab) =>
          !crab.target &&
          crab.state !== 'hide' &&
          crab.state !== 'trial' &&
          !pool.shells.some((s) => s.falling && s.offeredTo === crab.id),
      ) ?? mainCrab()
    select(c.id)
    if (c.target) return inform('它已经找到一枚空壳')
    if (c.state === 'trial') return inform('它正在试穿新壳')
    if (c.state === 'hide') return inform('等它探出身子再投壳')
    if (pool.shells.some((s) => s.falling && s.offeredTo === c.id)) return inform('空壳正在下落')
    if (pool.shells.length >= MAX_SHELLS) return inform('池中螺壳已达上限')
    const s = act(pool, { type: 'offer', id: c.id, style })
    if (!s) return inform('附近没有放壳的空地')
    inform(player.paused ? '继续播放后，空壳会落下' : '已投放' + names[s.kind], 1350)
  }
  function cancelDrop() {
    if (!placing) return false
    placing = gesture = null
    landing.hidden = true
    notice = ''
    return true
  }
  function armDrop(style) {
    close()
    if (pool.shells.length >= MAX_SHELLS) {
      gesture = null
      inform('池中螺壳已达上限')
      sync()
      return
    }
    const subject = byId(pool, lens.follow)
    placing = { type: 'place', style, id: subject?.shell ? subject.id : null }
    notice = ''
    hint.hidden = true
    landing.innerHTML = shellIcon(style, offerings[style].scale)
    sync()
  }
  function site(at) {
    const { x, z } = lens.point(at.x, at.y)
    return { ...placing, x, z }
  }
  function preview(at) {
    if (!placing || !at) {
      landing.hidden = true
      return
    }
    landing.hidden = false
    landing.style.transform = 'translate(' + at.x + 'px,' + at.y + 'px)'
    landing.classList.toggle('blocked', !dropSize(pool, site(at)))
  }
  function placeAt(at) {
    if (!placing || player.replay) return
    const s = act(pool, site(at))
    if (s) {
      cancelDrop()
      player.invalidate()
      inform(player.paused ? '继续播放后，空壳会落下' : '已投放' + names[s.kind], 1350)
    } else {
      if (pool.shells.length >= MAX_SHELLS) {
        cancelDrop()
        inform('池中螺壳已达上限')
      } else inform('这里放不下，换一处空地', 1500)
    }
    sync()
  }
  function togglePlay() {
    const { replay } = player
    if (
      player.paused &&
      player.pool.tick === replay?.end &&
      replay.index > 0 &&
      replay.index === replay.ids.length - 1
    ) {
      player.startClip(replay.ids, 0, replay.relay)
      if (sound) playAudio()
      return
    }
    if (player.paused && player.pool.tick === player.replay?.end) player.seek(0)
    player.paused = !player.paused
    player.reset = true
    notice = ''
    if (sound) playAudio()
  }
  async function playAudio() {
    const request = ++audioRequest
    try {
      await audio.play(sound && !document.hidden && !player.paused && !player.comparison)
    } catch (e) {
      if (request !== audioRequest || e.name === 'AbortError') return
      sound = false
      audio.play(false).catch(() => {})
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
  async function copyMoment() {
    close()
    const { href, error } = player.link()
    if (error) inform(error, 3600)
    else {
      try {
        await navigator.clipboard.writeText(href)
        inform('已复制这一刻的链接', 1600)
      } catch {
        window.prompt('复制这一刻的链接', href)
      }
    }
    sync()
  }
  function run(cmd) {
    if (cmd === 'compare' || player.comparison) return
    if (cmd === 'trace') {
      const next = suggestion()
      if (!next || next.id !== suggested?.id) return sync()
      if (!next.review) return select(next.id)
      reviewId = next.id
      cmd = 'review'
    }
    if (cmd === 'copy' || cmd === 'share') return copyMoment()
    if (player.replay) {
      if (cmd === 'home' || cmd === 'title') cmd = 'resume'
      if (!['play', 'speed', 'audio', 'full', 'plus', 'minus', 'hide', 'resume', 'also', 'retry'].includes(cmd)) return
    }
    if (['review', 'incident', 'relay', 'offer', 'choose', 'feed', 'plus', 'minus'].includes(cmd)) player.observer.stop()
    if (!['feed', 'plus', 'minus', 'play', 'speed', 'audio', 'full'].includes(cmd)) feeding = false
    if (!['plus', 'minus', 'play', 'speed', 'audio', 'full'].includes(cmd)) cancelDrop()
    if (cmd === 'tides') show(phases)
    else if (cmd === 'choose') show(tray)
    else if (cmd === 'aim') {
      const aim = control('aim')
      aim.setAttribute('aria-pressed', aim.getAttribute('aria-pressed') !== 'true')
    } else if (cmd.startsWith('drop-')) {
      if (control('aim').getAttribute('aria-pressed') === 'true') armDrop(cmd.slice(5))
      else offer(cmd.slice(5))
    } else if (cmd === 'help') show(help)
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
        case 'feed':
          notice = ''
          feeding = !feeding
          ui.hidden = false
          hint.hidden = true
          break
        case 'wave':
          if (!act(pool, { type: 'wave' })) inform('上一阵浪还未退去')
          else if (player.paused) inform('继续播放后浪涌会到来')
          break
        case 'old': {
          const old = byId(pool, mainCrab().previousShell)
          if (old) select(old.claimed ?? old.id)
          break
        }
        case 'also':
          player.otherView()
          break
        case 'incident':
        case 'relay':
        case 'review':
        case 'retry':
        case 'original':
        case 'resume':
          notice = ''
          hint.hidden = true
          if (cmd === 'resume' || cmd === 'original') player.resume()
          else if (cmd === 'retry') {
            player.retry()
            inform('试试点水或投壳，再继续播放')
          } else if (cmd === 'incident') player.review(incident.id)
          else player.review(cmd === 'relay' ? lens.follow : reviewId, cmd === 'relay')
          playAudio()
          break
        case 'play':
          togglePlay()
          break
        case 'speed': {
          const rates = player.replay ? { 1: 0.5, 0.5: 2, 2: 1 } : { 0.5: 1, 1: 2, 2: 5, 5: 10, 10: 0.5 }
          player.rate = rates[player.rate]
          break
        }
        case 'audio':
          sound = !sound
          playAudio()
          break
        case 'observe':
          if (player.observer.enabled) {
            player.observer.stop()
            notice = ''
          } else {
            player.observer.start()
            inform(player.paused ? '继续播放后自动跟拍' : '自然观察 · 拖动可接管', 1650)
          }
          break
        case 'full':
          full()
          break
        case 'plus':
          player.lens.zoom(-0.24)
          break
        case 'minus':
          player.lens.zoom(0.24)
          break
        case 'hide':
          ui.hidden = !ui.hidden
          break
      }
    }
    sync()
  }
  // Retain the existing tap action until the pointer actually leaves
  // its slop radius. Capture on the persistent UI when the tray closes.
  tray.addEventListener('pointerdown', (e) => {
    const item = e.target.closest('[data-action^="drop-"]')
    if (!item || e.button !== 0 || !e.isPrimary || player.replay) return
    gesture = { id: e.pointerId, x: e.clientX, y: e.clientY, style: item.dataset.action.slice(5) }
    item.setPointerCapture(e.pointerId)
  })
  tray.addEventListener('contextmenu', (e) => e.preventDefault())
  ui.addEventListener('pointermove', (e) => {
    if (gesture?.id !== e.pointerId) return
    if (!placing) {
      if (Math.hypot(gesture.x - e.clientX, gesture.y - e.clientY) < 9) return
      ui.setPointerCapture(e.pointerId)
      armDrop(gesture.style)
    }
    preview({ x: e.clientX, y: e.clientY })
  })
  ui.addEventListener('pointerup', (e) => {
    if (gesture?.id !== e.pointerId) return
    gesture = null
    if (!placing) return
    const { clientX: x, clientY: y } = e
    if (document.elementFromPoint(x, y) === lens.canvas) placeAt({ x, y })
    else {
      cancelDrop()
      sync()
    }
  })
  function abortDrag() {
    if (!gesture) return
    gesture = null
    if (cancelDrop()) sync()
  }
  window.addEventListener('blur', abortDrag)
  ui.addEventListener('pointercancel', abortDrag)
  const drop = control('offer')
  let press,
    held = false
  drop.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0) return
    held = false
    press = setTimeout(() => {
      held = true
      if (popup !== tray) run('choose')
    }, 420)
  })
  for (const event of ['pointercancel', 'pointerleave', 'pointerup'])
    drop.addEventListener(event, () => clearTimeout(press))
  drop.addEventListener('contextmenu', (e) => e.preventDefault())
  ui.addEventListener('click', (e) => {
    if (held && e.detail && drop.contains(e.target)) {
      held = false
      return
    }
    const item = e.target.closest('[data-action]')
    if (item) run(item.dataset.action)
  })
  timeline.addEventListener('input', () => {
    if (!player.paused) togglePlay()
    player.seek(Number(timeline.value))
    sync()
  })
  timeline.addEventListener('pointerdown', (e) => {
    scrub = e.pointerType !== 'mouse' || window.innerWidth <= 620 ? player.replay : null
  })
  function releaseScrub() {
    const replay = scrub
    scrub = null
    if (!replay || replay !== player.replay) return
    const at = Number(timeline.value)
    const tick = snapToMark(replay, at, marks.clientWidth)
    if (tick === at) return
    if (!player.paused) togglePlay()
    player.seek(tick)
    sync()
  }
  timeline.addEventListener('change', releaseScrub)
  timeline.addEventListener('pointerup', releaseScrub)
  timeline.addEventListener('pointercancel', () => { scrub = null })
  timeline.addEventListener('keydown', (e) => {
    scrub = null
    const up = e.key === 'ArrowUp'
    if (!up && e.key !== 'ArrowDown') return
    e.preventDefault()
    const { replay } = player
    const at = up ? replay.marks.findLast((m) => m.tick < pool.tick) : replay.marks.find((m) => m.tick > pool.tick)
    if (!player.paused) togglePlay()
    player.seek(at ? at.tick - replay.start : up ? 0 : replay.end - replay.start)
    sync()
  })
  function compareWithOriginal(held) {
    if (held === !!player.comparison) return
    player.compare(held)
    if (held !== !!player.comparison) return
    compare.setAttribute('aria-pressed', held)
    ui.classList.toggle('comparing', held)
    write(compare.querySelector('span'), held ? (player.comparison.pool.tick < pool.tick ? '原片结尾' : '原片 · 同一刻') : '按住看原片')
    if (sound) playAudio()
    sync()
  }
  compare.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0) return
    compare.setPointerCapture(e.pointerId)
    compareWithOriginal(true)
  })
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur'])
    compare.addEventListener(type, () => compareWithOriginal(false))
  compare.addEventListener('contextmenu', (e) => e.preventDefault())
  for (const type of ['keydown', 'keyup']) compare.addEventListener(type, (e) => {
    if (e.key !== ' ' && e.key !== 'Enter') return
    e.preventDefault()
    e.stopPropagation()
    compareWithOriginal(type === 'keydown')
  })
  window.addEventListener('blur', () => compareWithOriginal(false))
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !player.comparison) return
    e.stopImmediatePropagation()
    compareWithOriginal(false)
  })
  level.addEventListener('input', () => {
    sliding = true
    syncTarget(pool)
  })
  level.addEventListener('change', () => {
    act(pool, { type: 'tide', phase: phaseOf(level.value) })
    sliding = false
    if (player.paused) inform('继续播放后潮位会变化')
    sync()
  })
  function syncTarget(pool) {
    let phase = pool.change ? pool.change.start + pool.change.span : pool.phase
    if (sliding) {
      phase = phaseOf(level.value)
      if (tideHeight(phase) < pool.level) phase = 1 - phase
    }
    const h = tideHeight(phase)
    const pending = sliding || !!pool.change
    if (!sliding) level.value = (100 * (h - LOW)) / (HIGH - LOW)
    level.setAttribute('aria-valuetext', centimeters(h))
    write($('#target'), pending ? '目标 ' + centimeters(h) : '')
    const goal = $('#goal')
    goal.toggleAttribute('hidden', !pending)
    if (pending) {
      goal.setAttribute('cx', phase * 180)
      goal.setAttribute('cy', curveY(phase))
    }
  }
  function symbol(item, key, label) {
    if (item.dataset.symbol === key && item.title === label) return
    item.dataset.symbol = key
    item.innerHTML = icon(key)
    item.title = label
    item.setAttribute('aria-label', label)
  }
  function write(el, text) {
    if (el.textContent !== text) el.textContent = text
  }
  function suggestion() {
    if (player.replay || player.observer.enabled || popup || notice || feeding || placing ||
      lens.lastBite || lens.flight || (!lens.follow && lens.manual)) return
    return continuation(pool, byId(pool, lens.follow), player.history, player.rate)
  }
  function sync() {
    if (player.comparison) {
      const { pool, lens } = player.comparison
      const subject = byId(pool, lens.follow)
      status.hidden = !subject
      if (subject) write($('#activity span'), actionText(pool, subject))
      return
    }
    const { replay, history, retrying } = player
    pool = player.pool
    lens = player.lens
    const c = byId(pool, lens.follow)
    $('#dock').hidden = $('#tides').hidden = control('help').hidden = !!replay
    suggested = suggestion()
    trace.hidden = !suggested
    if (suggested && trace.title !== suggested.label) {
      trace.title = suggested.label
      trace.setAttribute('aria-label', suggested.label)
      write(trace.querySelector('span'), suggested.label)
    }
    $('#review').hidden = !replay
    control('original').hidden = !retrying || !!replay
    compare.hidden = !retrying || !!replay
    control('title').hidden = !control('original').hidden
    control('title').setAttribute(
      'aria-label',
      replay ? '潮池 · Tide Pool，返回现场' : '潮池 · Tide Pool，回到全景',
    )
    reviewId = c?.state === 'decline' ? c.declined : c?.id
    const available =
      !lens.flight &&
      !lens.lastBite &&
      !feeding &&
      !placing &&
      !replay &&
      !notice &&
      !c?.target &&
      c?.state !== 'trial'
    const ready = available && history.has(reviewId)
    incident = available && c?.shell && history.incident(c.id)
    const chain = ready && c.shell && history.relay(c.id).length > 1
    if (incident) {
      const label = incident.kind === 'alarm' ? '回看受惊' : '回看争壳'
      write(control('incident').querySelector('span'), label)
      control('incident').title = label
      control('incident').setAttribute('aria-label', label)
    }
    control('incident').hidden = !incident
    if (ready) {
      const kind = history.kind(reviewId)
      const label = reviewId.startsWith('shell-')
        ? '回看试壳'
        : kind === 'compare' || history.sequence(reviewId).length > 1
          ? '回看选壳'
          : kind === 'return' ? '回看试穿' : kind === 'contest' && !incident ? '回看争壳' : '回看换壳'
      control('review').title = label
      control('review').setAttribute('aria-label', label)
      write(control('review').querySelector('span'), label)
    }
    control('review').hidden = !ready
    control('relay').hidden = !chain
    control('old').hidden = !ready || chain || !!incident || !byId(pool, c.previousShell) || c.returned || c.state === 'decline'
    const also = control('also')
    also.hidden = !replay?.also
    if (!also.hidden) {
      const number = pool.crabs.findIndex((crab) => crab.id === replay.also.subject) + 1
      const label = '同一刻 · ' + pad(number) + ' 号'
      write(also.querySelector('span'), label)
      also.title = '切换到' + label
      also.setAttribute('aria-label', also.title)
    }
    if (replay) {
      const retry = player.paused && !retrying
      control('retry').hidden = !retry
      $('#review-title').hidden = retry
      const resume = control('resume'), back = retrying ? '返回重试' : '返回现场'
      write(resume.querySelector('span'), back)
      resume.title = back + '（Esc）'
      resume.setAttribute('aria-label', resume.title)
      write(
        $('#review > span'),
        replay.ids.length > 1
          ? (replay.relay ? '接力 ' : '选壳 ') + (replay.index + 1) + ' / ' + replay.ids.length
          : replay.kind === 'alarm' ? '受惊回放'
            : replay.contest ? '争壳回放'
            : replay.declined ? '试壳回放'
            : replay.kind === 'return' ? '换回原壳' : '换壳回放',
      )
      const time = pool.tick - replay.start
      const length = replay.end - replay.start
      timeline.max = length
      timeline.value = time
      if (marked !== replay.marks) {
        marked = replay.marks
        marks.replaceChildren()
        for (const event of marked) {
          if (event.tick < replay.start || event.tick > replay.end) continue
          const tick = document.createElement('i')
          tick.style.left = (100 * (event.tick - replay.start) / length) + '%'
          tick.dataset.tick = event.tick
          marks.append(tick)
        }
      }
      const nearby = marked.findLast((event) => event.tick <= pool.tick && pool.tick - event.tick <= 8)
      for (const mark of marks.children) mark.classList.toggle('here', Number(mark.dataset.tick) === nearby?.tick)
      const label = nearby ? ' · ' + events[nearby.type] : ''
      write($('#elapsed'), (time * STEP).toFixed(1) + ' 秒' + label)
      timeline.setAttribute(
        'aria-valuetext',
        (time * STEP).toFixed(1) + ' 秒，共 ' + (length * STEP).toFixed(1) + ' 秒' + label,
      )
    }
    const observing = player.observer.enabled
    const observe = control('observe')
    observe.hidden = !!replay
    control('copy').hidden = !replay && !player.paused
    observe.setAttribute('aria-pressed', observing)
    symbol(observe, 'binoculars', observing ? '退出自然观察（A）' : '自然观察（A）')
    control('home').classList.toggle('active', !feeding && !placing && !observing && !c && !lens.manual)
    control('feed').classList.toggle('active', feeding)
    control('feed').setAttribute('aria-pressed', feeding)
    control('cancel-drop').hidden = !placing
    lens.canvas.classList.toggle('feeding', !!placing || feeding)
    control('follow').hidden = !!c?.shell
    $('#select').hidden = !c?.shell
    if (c?.shell) write($('.subject b'), '寄居蟹 ' + pad(pool.crabs.indexOf(c) + 1))
    const subject = (replay?.ids.length > 1 || replay?.also) && c ? pad(pool.crabs.indexOf(c) + 1) + ' 号 · ' : ''
    const instruction = lens.feedingLayer === 'water' ? '点水中放开藻片' :
      lens.feedingLayer === 'bed' ? '点沙地放下藻片' : '点水面或沙地投下藻片'
    const eater =
      lens.lastBite && c && (c.shell ? pad(pool.crabs.indexOf(c) + 1) + ' 号' :
        c.species === 'fish' ? '小鱼' : c.species === 'shrimp' ? '小虾' : '海葵')
    const activity = eater ? eater + '吃掉了最后一口藻片' : c ? subject + actionText(pool, c) : ''
    const aim = placing && '点水面或沙地放下' + names[offerings[placing.style].kind]
    const text = notice || aim || (feeding ? instruction : activity || suggested?.text)
    status.hidden = !text || popup === tray
    if (text) write($('#activity span'), text)
    status.classList.toggle('success', c?.state === 'settle' || !!suggested?.review)
    if (replay && pool.tick === replay.end) symbol(playback, 'replay', '重新播放（空格）')
    else symbol(playback, player.paused ? 'play' : 'pause', player.paused ? '继续播放（空格）' : '暂停（空格）')
    const speed = control('speed')
    const pace = replay ? player.rate : player.observer.pace(player.rate)
    const label = pace === player.rate ? '切换速度' : '自然观察暂降至 1×，随后恢复 ' + player.rate + '×，点击切换速度'
    if (speed.title !== label) {
      speed.title = label
      speed.setAttribute('aria-label', label)
    }
    write(speed.querySelector('span'), (pace === player.rate ? '' : '↘') + pace + '×')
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
    syncTarget(pool)
    if (popup === phases) tideNames.forEach((n, i) => control('phase-' + i).classList.toggle('active', n === tide))
  }
  function hover(hit, x, y) {
    const obj = byId(pool, hit?.id)
    if (!obj || ui.hidden || popup || obj.id === lens.follow) {
      hint.hidden = true
      return
    }
    const name = {
      snail: '小螺', anemone: '海葵', fish: '小鱼', shrimp: '小虾', kelp: '跟拍藻片',
      star: '海星', mussel: '贻贝', urchin: '海胆',
    }[obj.species]
    write(hint, name ?? (obj.shell ? '寄居蟹 ' + pad(pool.crabs.indexOf(obj) + 1) : names[obj.kind] + ' · 空壳'))
    hint.hidden = false
    hint.style.transform =
      'translate(' + Math.max(10, Math.min(innerWidth - 136, x + 14)) + 'px,' + Math.max(10, y - 42) + 'px)'
  }
  sync()
  return {
    audio,
    inform,
    run,
    select,
    sync,
    close,
    hover,
    feedAt,
    placeAt,
    preview,
    get placing() {
      return !!placing
    },
    get feeding() {
      return feeding
    },
    restore() {
      if (!ui.hidden) return false
      ui.hidden = false
      return true
    },
  }
}
