import type { Earcon } from '../contracts'
import { attempt, audioContextCtor } from './env'
import type { AudioContextLike, SpeechEnv } from './env'

interface Note {
  readonly hz: number
  /** Offset from the start of the cue, in seconds. */
  readonly at: number
  /** In seconds. */
  readonly length: number
  readonly wave?: OscillatorType
  /** Peak gain; square waves sound louder, so they get less. */
  readonly peak?: number
}

/** Short, distinct cues, so every state is heard as well as seen. */
const CUES: Readonly<Record<Earcon, readonly Note[]>> = {
  listen: [{ hz: 1318.5, at: 0, length: 0.09 }],
  saved: [
    { hz: 659.25, at: 0, length: 0.11 },
    { hz: 987.77, at: 0.12, length: 0.2 },
  ],
  error: [{ hz: 155.56, at: 0, length: 0.32, wave: 'square', peak: 0.06 }],
  start: [
    { hz: 523.25, at: 0, length: 0.1 },
    { hz: 659.25, at: 0.1, length: 0.1 },
    { hz: 783.99, at: 0.2, length: 0.18 },
  ],
  close: [
    { hz: 392, at: 0, length: 0.14 },
    { hz: 523.25, at: 0.15, length: 0.14 },
    { hz: 1046.5, at: 0.3, length: 0.34 },
  ],
  warn: [
    { hz: 698.46, at: 0, length: 0.16, wave: 'triangle' },
    { hz: 523.25, at: 0.18, length: 0.24, wave: 'triangle' },
  ],
}

const PEAK_GAIN = 0.2
const ATTACK_S = 0.01
/** Exponential ramps cannot reach zero. */
const SILENT = 0.0001

export interface EarconPlayer {
  /** Plays a cue. Silently does nothing when Web Audio is missing or fails. */
  play(kind: Earcon): void
}

/**
 * Web Audio earcons, no sound files. The AudioContext is created on the first play, which the
 * app triggers from a tap (the mic button), so browser autoplay rules let it sound.
 */
export function createEarconPlayer(env: SpeechEnv = globalThis): EarconPlayer {
  let context: AudioContextLike | null = null
  let unavailable = false

  function audio(): AudioContextLike | null {
    if (!unavailable && (!context || context.state === 'closed')) {
      context = openContext(env)
      unavailable = context === null
    }
    const ctx = context
    // Autoplay rules can start a context suspended; resuming from a tap lets it sound.
    if (ctx && ctx.state !== 'running') attempt(() => ctx.resume().catch(() => undefined))
    return ctx
  }

  return {
    play(kind) {
      try {
        const ctx = audio()
        if (ctx) for (const note of CUES[kind]) playNote(ctx, note)
      } catch {
        // Earcons are a nicety: a broken audio stack must never break the app.
      }
    },
  }
}

let shared: EarconPlayer | null = null

/** Plays an earcon through one shared player, created on first use. */
export function playEarcon(kind: Earcon): void {
  shared ??= createEarconPlayer()
  shared.play(kind)
}

function openContext(env: SpeechEnv): AudioContextLike | null {
  const Ctor = audioContextCtor(env)
  try {
    return Ctor ? new Ctor() : null
  } catch {
    return null
  }
}

function playNote(ctx: AudioContextLike, { hz, at, length, wave = 'sine', peak = PEAK_GAIN }: Note): void {
  const start = ctx.currentTime + at
  const end = start + length
  const oscillator = ctx.createOscillator()
  const envelope = ctx.createGain()
  oscillator.type = wave
  oscillator.frequency.setValueAtTime(hz, start)
  envelope.gain.setValueAtTime(SILENT, start)
  envelope.gain.exponentialRampToValueAtTime(peak, start + ATTACK_S)
  envelope.gain.exponentialRampToValueAtTime(SILENT, end)
  oscillator.connect(envelope)
  envelope.connect(ctx.destination)
  oscillator.onended = () => {
    oscillator.disconnect()
    envelope.disconnect()
  }
  oscillator.start(start)
  oscillator.stop(end)
}
