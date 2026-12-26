import { byId } from '../sim/pool.js'
import { clamp, randomStream, smooth, TAU } from '../sim/math.js'
import { waterAt } from '../sim/habitat.js'

// Short, unpitched Foley. The quiet shore recording is the only long loop.
// Use a separate random stream so switching audio never changes the animals.
export function foley(kind, sampleRate) {
  const duration = { sand: 0.19, shell: 0.132, drip: 0.164, splash: 0.43 }[kind]
  const data = new Float32Array(Math.ceil(duration * sampleRate))
  const rand = randomStream(317 + data.length)
  let slow = 0,
    grain = 0
  for (let i = 0; i < data.length; i++) {
    const t = i / sampleRate,
      n = rand() * 2 - 1
    slow += 0.18 * (n - slow)
    let value
    if (kind === 'shell') {
      const click = Math.exp(-t * 145) * (n - slow) * 0.52
      const ring =
        0.54 * Math.sin(TAU * 1068 * t) * Math.exp(-t * 66) +
        0.32 * Math.sin(TAU * 2437 * t) * Math.exp(-t * 91) +
        0.17 * Math.sin(TAU * 4052 * t) * Math.exp(-t * 112)
      value = click + ring
    } else if (kind === 'drip') {
      const chirp = Math.sin(TAU * (654 * t + 4780 * t * t)) * Math.exp(-t * 41)
      value = chirp + 0.26 * slow * Math.exp(-t * 38)
    } else if (kind === 'sand') {
      grain = rand() < 0.003 ? rand() : grain * 0.985
      value = (slow + 0.38 * n) * (0.17 + grain) * Math.sin((Math.PI * i) / data.length) ** 1.43
    } else {
      value = (slow + 0.075 * n) * Math.exp(-t * 8.2) * (1 + 0.29 * Math.cos(t * 59))
    }
    data[i] =
      clamp(value, -1, 1) *
      smooth(0, kind === 'shell' ? 0.0008 : 0.005, t) *
      (1 - smooth(0.78, 1, i / data.length))
  }
  return data
}

// Listener right is the camera's local X axis. Attenuation is measured
// from the observed patch, so zooming into a quiet rock reveals its drips.
export function spatial(lens, source) {
  const x = source.x - lens.center.x,
    z = source.z - lens.center.z
  const right = x * Math.cos(lens.yaw) - z * Math.sin(lens.yaw)
  return {
    pan: clamp(right / (0.41 + 0.46 * lens.radius), -0.87, 0.87),
    gain: 1 / (1 + 0.37 * (x * x + z * z) + 0.071 * Math.max(0, lens.radius - 2.5) ** 2),
  }
}

export class Soundscape {
  active = false
  clips = new Map()
  voices = new Set()
  next = {}

  constructor(url) {
    this.url = url
  }

  init() {
    const audio = (this.audio = new Audio(this.url))
    audio.loop = true
    if (!globalThis.AudioContext) return
    const ctx = (this.ctx = new AudioContext())
    this.bed = ctx.createGain()
    this.bed.gain.value = 0
    this.filter = ctx.createBiquadFilter()
    this.filter.type = 'lowpass'
    this.filter.frequency.value = 12000
    ctx.createMediaElementSource(audio).connect(this.bed).connect(this.filter).connect(ctx.destination)
  }

  async play(active) {
    this.active = active
    this.pool = null
    if (!active) {
      this.audio?.pause()
      this.silence()
      await this.ctx?.suspend()
      return
    }
    if (!this.audio) this.init()
    await Promise.all([this.ctx?.resume(), this.audio.play()])
  }

  silence() {
    for (const voice of this.voices) voice.stop()
    this.voices.clear()
    this.next = {}
  }

  emit(kind, lens, source, power = 1) {
    const ctx = this.ctx,
      now = ctx.currentTime
    if (this.voices.size >= 7 || this.next[kind] > now) return
    const { pan, gain } = spatial(lens, source)
    const level = power * gain * { sand: 0.19, shell: 0.27, drip: 0.28, splash: 0.39 }[kind]
    if (level < 0.009) return
    if (!this.clips.has(kind)) {
      const data = foley(kind, ctx.sampleRate)
      const buffer = ctx.createBuffer(1, data.length, ctx.sampleRate)
      buffer.copyToChannel(data, 0)
      this.clips.set(kind, buffer)
    }
    this.next[kind] = now + (kind === 'sand' ? 0.108 : 0.071)
    const voice = ctx.createBufferSource()
    voice.buffer = this.clips.get(kind)
    voice.playbackRate.value = clamp(
      1.13 - 0.23 * (source.size ?? 0.68) + 0.1 * Math.sin(source.x * 91 + source.z * 19),
      0.75,
      1.24,
    )
    const volume = ctx.createGain()
    volume.gain.value = level
    const stereo = ctx.createStereoPanner()
    stereo.pan.value = pan
    voice.connect(volume).connect(stereo).connect(this.filter)
    voice.onended = () => this.voices.delete(voice)
    this.voices.add(voice)
    voice.start()
  }

  update(p, lens) {
    if (!this.active) return
    const wave = p.breaker
      ? smooth(0, 1.7, p.time - p.breaker.start) * (1 - smooth(2.7, 7.4, p.time - p.breaker.start))
      : 0
    const level = (0.39 + 0.25 * p.level + 0.2 * wave) * (1 - 0.26 * lens.closeUp)
    if (!this.ctx) {
      this.audio.volume = clamp(level)
      return
    }
    const now = this.ctx.currentTime
    if (this.pool !== p || this.tick > p.tick || p.tick - this.tick > 100) {
      this.silence()
      this.pool = p
      this.tick = p.tick
      this.time = p.time
      this.ripple = p.ripples.at(-1)
      this.refresh = 0
    }
    if (now >= this.refresh) {
      const cam = lens.camera.position
      const submerged = smooth(-0.27, 0.32, waterAt(p, cam.x, cam.z) - cam.y)
      this.bed.gain.setTargetAtTime(level, now, 0.21)
      this.filter.frequency.setTargetAtTime(13800 - 3350 * lens.closeUp - 9150 * submerged, now, 0.09)
      this.refresh = now + 0.06
    }
    const r = p.ripples.at(-1)
    if (r && this.ripple !== r) {
      this.emit(r.kind === 'drip' ? 'drip' : 'splash', lens, r, r.kind === 'drip' ? 1.22 : r.strength)
      this.ripple = r
    }
    if (this.tick === p.tick) return
    for (const s of p.shells) if (s.knock > this.tick) this.emit('shell', lens, s)
    for (let i = p.events.length - 1; i >= 0 && p.events[i].tick > this.tick; i--) {
      const e = p.events[i]
      if (['land', 'contact', 'turn', 'decline', 'try', 'swap', 'return'].includes(e.type))
        this.emit('shell', lens, byId(p, e.shell), e.type === 'land' ? 1 : 0.62)
    }
    if (lens.closeUp > 0.12) {
      let nearest,
        power = 0
      for (let i = p.tracks.length - 1; i >= 0 && p.tracks[i].time > this.time; i--) {
        const m = p.tracks[i],
          gain = spatial(lens, m).gain * (m.sift || m.drag ? 1 : 0.45)
        if (gain > power) {
          power = gain
          nearest = m
        }
      }
      if (nearest) this.emit('sand', lens, nearest, nearest.sift || nearest.drag ? 1 : 0.45)
    }
    this.tick = p.tick
    this.time = p.time
  }
}
