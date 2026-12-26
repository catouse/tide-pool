import test from 'node:test'
import assert from 'node:assert/strict'
import { createPool, advanceSteps, act, step } from '../src/sim/pool.js'
import { foley, spatial, Soundscape } from '../src/ui/sound.js'

function listener(radius = 2) {
  return { center: { x: 0, z: 0 }, camera: { position: { x: 0, y: 2, z: 0 } }, radius, yaw: 0, closeUp: 1 }
}

test('a source changes sides as the camera orbits and fades with range', () => {
  const lens = listener(),
    pos = { x: 1, z: 0 }
  const near = spatial(lens, pos)
  assert.ok(near.pan > 0.5)
  lens.yaw = Math.PI
  assert.equal(spatial(lens, pos).pan, -near.pan)
  assert.ok(spatial(listener(10), pos).gain < 0.3 * near.gain)
  assert.ok(spatial(lens, { x: 4, z: 3 }).gain < 0.2)
})

test('a shell collision produces a single attack while the shells are pressed together', () => {
  const p = createPool()
  const a = p.shells[4],
    b = p.shells[5]
  Object.assign(a, { x: 0, z: -0.25 })
  Object.assign(b, { x: 0.35, z: -0.25 })
  step(p)
  assert.equal(b.knock, p.tick)
  for (let i = 0; i < 35; i++) {
    b.x = a.x + 0.35
    step(p)
    assert.equal(b.knock, 1)
  }
  b.x = a.x + 0.6
  advanceSteps(p, 20)
  b.x = a.x + 0.35
  step(p)
  assert.equal(b.knock, p.tick)
})

test('each procedural effect has a finite envelope and silent edges at common sample rates', () => {
  for (const hz of [44100, 48000]) {
    for (const kind of ['sand', 'shell', 'drip', 'splash']) {
      const data = foley(kind, hz)
      assert.ok(data.length > 0 && data.length < hz * 0.5)
      assert.ok(data.every((s) => Number.isFinite(s) && Math.abs(s) <= 1))
      assert.ok(Math.abs(data[0]) < 0.001 && Math.abs(data.at(-1)) < 0.001)
      assert.ok(data.some((s) => Math.abs(s) > 0.12))
    }
  }
})

// A minimal instrumented audio graph, with a controllable clock and no speakers.
function audioGraph() {
  const sources = []
  const param = () => ({
    value: 0,
    setTargetAtTime(value) {
      this.value = value
    },
  })
  const node = () => ({
    connect(target) {
      return target
    },
  })
  class Context {
    currentTime = 0
    sampleRate = 44100
    destination = node()
    resume() {
      this.state = 'running'
    }
    suspend() {
      this.state = 'suspended'
    }
    createBuffer() {
      return {
        copyToChannel(data) {
          this.data = data
        },
      }
    }
    createMediaElementSource() {
      return node()
    }
    createBiquadFilter() {
      return { ...node(), frequency: param() }
    }
    createGain() {
      return { ...node(), gain: param() }
    }
    createStereoPanner() {
      return { ...node(), pan: param() }
    }
    createBufferSource() {
      const source = {
        ...node(),
        playbackRate: param(),
        start() {
          sources.push(this)
        },
        stop() {
          this.stopped = true
        },
      }
      return source
    }
  }
  class Recording {
    play() {
      this.paused = false
    }
    pause() {
      this.paused = true
    }
  }
  return { sources, Context, Recording }
}

test('effects play only for new contacts, damp underwater and stay silent across pauses and seeks', async () => {
  const { sources, Context, Recording } = audioGraph()
  const originalAudio = globalThis.Audio,
    originalContext = globalThis.AudioContext
  globalThis.Audio = Recording
  globalThis.AudioContext = Context
  try {
    const sound = new Soundscape('shore.mp3'),
      lens = listener()
    const p = advanceSteps(createPool(), 323)
    sound.update(p, lens)
    assert.equal(sound.audio, undefined)
    await sound.play(true)
    sound.update(p, lens)
    assert.equal(sources.length, 0)
    step(p)
    sound.update(p, lens)
    assert.equal(sources.filter((s) => s.buffer === sound.clips.get('shell')).length, 1)
    const first = sources.length
    sound.ctx.currentTime += 1
    sound.update(p, lens)
    assert.equal(sources.length, first)
    const cutoff = sound.filter.frequency.value
    lens.camera.position.y = 0
    sound.ctx.currentTime += 1
    act(p, { type: 'splash', x: -1, z: -1 })
    sound.update(p, lens)
    assert.ok(sound.filter.frequency.value < cutoff * 0.25)
    assert.equal(sources.at(-1).buffer, sound.clips.get('splash'))
    sound.ctx.currentTime += 1
    p.ripples.push({ x: 0, z: 0, kind: 'drip', time: p.time, strength: 0.27 })
    sound.update(p, lens)
    assert.equal(sources.at(-1).buffer, sound.clips.get('drip'))
    step(p)
    p.tracks.push({ x: 0, z: 0, sift: true, time: p.time })
    sound.update(p, lens)
    assert.equal(sources.at(-1).buffer, sound.clips.get('sand'))
    const count = sources.length
    await sound.play(false)
    assert.ok(sources.every((s) => s.stopped))
    assert.equal(sound.voices.size, 0)
    assert.equal(sound.audio.paused, true)
    assert.equal(sound.ctx.state, 'suspended')
    advanceSteps(p, 390)
    sound.update(p, lens)
    await sound.play(true)
    sound.update(p, lens)
    const other = advanceSteps(createPool(), 690)
    sound.update(other, lens)
    assert.equal(sources.length, count)
    assert.equal(sound.ctx.state, 'running')
    assert.equal(sound.audio.paused, false)
  } finally {
    if (originalAudio === undefined) delete globalThis.Audio
    else globalThis.Audio = originalAudio
    if (originalContext === undefined) delete globalThis.AudioContext
    else globalThis.AudioContext = originalContext
  }
})
