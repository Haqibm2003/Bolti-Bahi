import { describe, expect, it } from 'vitest'
import type { Earcon } from '../contracts'
import { createEarconPlayer, playEarcon } from './earcons'
import type { AudioContextLike, AudioNodeLike, AudioParamLike, GainLike, Listener, OscillatorLike } from './env'

const silentNode: AudioNodeLike = { connect: (destination) => destination, disconnect: () => undefined }

class FakeOscillator implements OscillatorLike {
  type: OscillatorType = 'sine'
  hz = 0
  startAt = Number.NaN
  stopAt = Number.NaN
  output: AudioNodeLike | null = null
  disconnected = false
  onended: Listener<unknown> | null = null
  readonly frequency: AudioParamLike = {
    setValueAtTime: (value: number) => {
      this.hz = value
    },
    exponentialRampToValueAtTime: () => undefined,
  }

  connect(destination: AudioNodeLike): AudioNodeLike {
    this.output = destination
    return destination
  }

  disconnect(): void {
    this.disconnected = true
  }

  start(when = 0): void {
    this.startAt = when
  }

  stop(when = 0): void {
    this.stopAt = when
  }
}

class FakeGain implements GainLike {
  output: AudioNodeLike | null = null
  readonly gain: AudioParamLike = { setValueAtTime: () => undefined, exponentialRampToValueAtTime: () => undefined }

  connect(destination: AudioNodeLike): AudioNodeLike {
    this.output = destination
    return destination
  }

  disconnect(): void {}
}

class FakeAudioContext implements AudioContextLike {
  state = 'running'
  readonly currentTime = 5
  readonly destination = silentNode
  readonly oscillators: FakeOscillator[] = []
  readonly gains: FakeGain[] = []
  resumes = 0

  createOscillator(): FakeOscillator {
    const oscillator = new FakeOscillator()
    this.oscillators.push(oscillator)
    return oscillator
  }

  createGain(): FakeGain {
    const gain = new FakeGain()
    this.gains.push(gain)
    return gain
  }

  resume(): Promise<void> {
    this.resumes += 1
    this.state = 'running'
    return Promise.resolve()
  }
}

/** An env whose AudioContext constructor records every context it makes. */
function audioEnv(configure: (context: FakeAudioContext) => void = () => {}) {
  const contexts: FakeAudioContext[] = []
  class Context extends FakeAudioContext {
    constructor() {
      super()
      configure(this)
      contexts.push(this)
    }
  }
  return { env: { AudioContext: Context }, contexts }
}

/** The pitches of the notes one cue scheduled, in order. */
function pitches(kind: Earcon): number[] {
  const { env, contexts } = audioEnv()
  createEarconPlayer(env).play(kind)
  return contexts[0].oscillators.map((oscillator) => oscillator.hz)
}

const isRising = (hz: number[]): boolean => hz.every((value, i) => i === 0 || value > hz[i - 1])
const isFalling = (hz: number[]): boolean => hz.every((value, i) => i === 0 || value < hz[i - 1])

describe('createEarconPlayer', () => {
  it('opens no AudioContext until the first cue, then keeps using the same one', () => {
    const { env, contexts } = audioEnv()
    const player = createEarconPlayer(env)
    expect(contexts).toHaveLength(0)
    player.play('listen')
    player.play('saved')
    expect(contexts).toHaveLength(1)
    expect(contexts[0].oscillators).toHaveLength(3)
  })

  it('gives every state its own recognisable cue', () => {
    const listen = pitches('listen')
    const saved = pitches('saved')
    const error = pitches('error')
    const close = pitches('close')
    const warn = pitches('warn')
    expect(listen).toHaveLength(1)
    expect(listen[0]).toBeGreaterThan(1000)
    expect(saved).toHaveLength(2)
    expect(isRising(saved)).toBe(true)
    expect(error).toHaveLength(1)
    expect(error[0]).toBeLessThan(200)
    expect(close).toHaveLength(3)
    expect(isRising(close)).toBe(true)
    expect(warn).toHaveLength(2)
    expect(isFalling(warn)).toBe(true)
    const all: Earcon[] = ['listen', 'saved', 'error', 'start', 'close', 'warn']
    expect(new Set(all.map((kind) => pitches(kind).join(','))).size).toBe(all.length)
  })

  it('schedules each note through its own envelope and releases it when done', () => {
    const { env, contexts } = audioEnv()
    createEarconPlayer(env).play('start')
    const [context] = contexts
    context.oscillators.forEach((oscillator, i) => {
      expect(oscillator.output).toBe(context.gains[i])
      expect(context.gains[i].output).toBe(context.destination)
      expect(oscillator.startAt).toBeGreaterThanOrEqual(context.currentTime)
      expect(oscillator.stopAt).toBeGreaterThan(oscillator.startAt)
      expect(oscillator.stopAt - context.currentTime).toBeLessThan(1)
      oscillator.onended?.({})
      expect(oscillator.disconnected).toBe(true)
    })
  })

  it('resumes a context that autoplay rules left suspended', () => {
    const { env, contexts } = audioEnv((context) => {
      context.state = 'suspended'
    })
    createEarconPlayer(env).play('saved')
    expect(contexts[0].resumes).toBe(1)
    expect(contexts[0].oscillators).toHaveLength(2)
  })

  it('still plays when resume() fails', async () => {
    const { env, contexts } = audioEnv((context) => {
      context.state = 'suspended'
      context.resume = () => Promise.reject(new Error('not allowed'))
    })
    createEarconPlayer(env).play('saved')
    await Promise.resolve()
    expect(contexts[0].oscillators).toHaveLength(2)
  })

  it('opens a fresh context when the old one was closed', () => {
    const { env, contexts } = audioEnv()
    const player = createEarconPlayer(env)
    player.play('listen')
    contexts[0].state = 'closed'
    player.play('listen')
    expect(contexts).toHaveLength(2)
  })

  it('stays silent, never throwing, when Web Audio is missing or broken', () => {
    expect(() => createEarconPlayer({}).play('saved')).not.toThrow()

    let attempts = 0
    class Unavailable extends FakeAudioContext {
      constructor() {
        super()
        attempts += 1
        throw new Error('too many contexts')
      }
    }
    const unavailable = createEarconPlayer({ AudioContext: Unavailable })
    expect(() => unavailable.play('saved')).not.toThrow()
    unavailable.play('error')
    expect(attempts).toBe(1)

    const { env } = audioEnv((context) => {
      context.createOscillator = () => {
        throw new Error('closed')
      }
    })
    expect(() => createEarconPlayer(env).play('warn')).not.toThrow()
  })

  it('falls back to the prefixed webkitAudioContext', () => {
    const { contexts, env } = audioEnv()
    createEarconPlayer({ webkitAudioContext: env.AudioContext }).play('close')
    expect(contexts).toHaveLength(1)
  })
})

describe('playEarcon', () => {
  it('is a silent no-op where the platform has no Web Audio', () => {
    expect(() => playEarcon('start')).not.toThrow()
  })
})
