/**
 * The live microphone level while listening, for the ring around the mic button: 0 (quiet) to 1.
 *
 * Desktop only. On phones the recogniser holds the microphone itself, and a second reader
 * (getUserMedia) can make recognition fail, so there the button shows the recogniser's own
 * "hearing speech" events instead of a level.
 */
import type { SpeechEnv } from './env'

export interface LevelMeter {
  /** Opens the microphone and starts reporting. A no-op where unsupported or on a phone. */
  start(): void
  /** Closes the microphone and reports 0. */
  stop(): void
  /** Every new level, about 20 times a second; returns the unsubscribe. */
  onLevel(listener: (level: number) => void): () => void
}

interface MediaEnv {
  readonly navigator?: {
    readonly userAgent?: string
    readonly mediaDevices?: { getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStream> }
  }
  readonly AudioContext?: typeof AudioContext
  readonly webkitAudioContext?: typeof AudioContext
}

const PHONE = /Android|iPhone|iPad|iPod|Mobile/i
const FRAME_MS = 50
/** Speech RMS rarely passes 0.25; this maps a normal voice to most of the ring. */
const GAIN = 4
/** Rises fast, falls slowly, like a VU meter. */
const RELEASE = 0.75

export function createLevelMeter(env: SpeechEnv = globalThis): LevelMeter {
  const media = env as unknown as MediaEnv
  const listeners = new Set<(level: number) => void>()
  const Context = media.AudioContext ?? media.webkitAudioContext
  const devices = media.navigator?.mediaDevices
  const supported = Boolean(Context && devices && !PHONE.test(media.navigator?.userAgent ?? ''))
  let generation = 0
  let teardown: (() => void) | null = null

  const emit = (level: number) => listeners.forEach((l) => l(level))

  async function open(mine: number): Promise<void> {
    if (!Context || !devices) return
    const stream = await devices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    if (mine !== generation) {
      stream.getTracks().forEach((t) => t.stop())
      return
    }
    const context = new Context()
    const analyser = context.createAnalyser()
    analyser.fftSize = 512
    context.createMediaStreamSource(stream).connect(analyser)
    const samples = new Float32Array(analyser.fftSize)
    let level = 0
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(samples)
      let sum = 0
      for (const s of samples) sum += s * s
      const target = Math.min(1, Math.sqrt(sum / samples.length) * GAIN)
      level = target > level ? target : level * RELEASE + target * (1 - RELEASE)
      emit(level)
    }, FRAME_MS)
    teardown = () => {
      clearInterval(timer)
      stream.getTracks().forEach((t) => t.stop())
      void context.close().catch(() => undefined)
    }
  }

  return {
    start() {
      if (!supported) return
      const mine = ++generation
      teardown?.()
      teardown = null
      // A refused or missing microphone only means no ring; recognition reports its own errors.
      void open(mine).catch(() => undefined)
    },
    stop() {
      generation++
      teardown?.()
      teardown = null
      emit(0)
    },
    onLevel(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
