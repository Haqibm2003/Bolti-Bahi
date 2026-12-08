/**
 * The browser surface of the speech layer, as local structural types read from an injectable
 * `env`: globalThis in the app, plain fakes in tests. lib.dom has no SpeechRecognition (Chrome
 * ships it webkit-prefixed), and declaring globals could clash with future lib versions.
 */

/**
 * Type of an `on…` handler property. A method signature makes the event parameter bivariant,
 * so lib.dom handlers (which expect full DOM events) stay assignable to these minimal shapes
 * and `env = globalThis` type-checks without casts.
 */
export type Listener<E> = { bivarianceHack(event: E): void }['bivarianceHack']

/* ── Speech recognition ── */

export interface RecognitionAlternativeLike {
  readonly transcript: string
}

/** One recognised segment: its alternatives, best first. */
export interface RecognitionResultLike extends ArrayLike<RecognitionAlternativeLike> {
  readonly isFinal: boolean
}

export interface RecognitionResultEventLike {
  /** Every segment of the session so far. */
  readonly results: ArrayLike<RecognitionResultLike>
}

export interface RecognitionErrorEventLike {
  readonly error: string
}

export interface RecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onaudiostart: Listener<unknown> | null
  onspeechstart: Listener<unknown> | null
  /** Speech stopped; with sound start and end, these drive the "hearing you" state. */
  onspeechend?: Listener<unknown> | null
  onsoundstart?: Listener<unknown> | null
  onsoundend?: Listener<unknown> | null
  onresult: Listener<RecognitionResultEventLike> | null
  onerror: Listener<RecognitionErrorEventLike> | null
  onend: Listener<unknown> | null
  start(): void
  abort(): void
}

export type RecognitionCtor = new () => RecognitionLike

/* ── Speech synthesis ── */

export interface VoiceLike {
  readonly name: string
  readonly lang: string
  /** False for network voices (e.g. desktop "Google हिन्दी"), which fail offline. */
  readonly localService: boolean
  readonly default: boolean
}

export interface UtteranceLike {
  text: string
  lang: string
  voice: VoiceLike | null
  rate: number
  onend: Listener<unknown> | null
  onerror: Listener<{ readonly error: string }> | null
}

export type UtteranceCtor = new (text: string) => UtteranceLike

export interface SynthesisLike {
  readonly speaking: boolean
  readonly pending: boolean
  readonly paused: boolean
  getVoices(): readonly VoiceLike[]
  speak(utterance: UtteranceLike): void
  cancel(): void
  resume(): void
  addEventListener(type: 'voiceschanged', listener: () => void): void
  removeEventListener(type: 'voiceschanged', listener: () => void): void
}

export interface SynthesisApi {
  readonly synth: SynthesisLike
  readonly Utterance: UtteranceCtor
}

/* ── Web Audio ── */

export interface AudioParamLike {
  setValueAtTime(value: number, time: number): unknown
  exponentialRampToValueAtTime(value: number, time: number): unknown
}

export interface AudioNodeLike {
  connect(destination: AudioNodeLike): unknown
  disconnect(): void
}

export interface OscillatorLike extends AudioNodeLike {
  type: OscillatorType
  readonly frequency: AudioParamLike
  onended: Listener<unknown> | null
  start(when?: number): void
  stop(when?: number): void
}

export interface GainLike extends AudioNodeLike {
  readonly gain: AudioParamLike
}

export interface AudioContextLike {
  readonly state: string
  readonly currentTime: number
  readonly destination: AudioNodeLike
  createOscillator(): OscillatorLike
  createGain(): GainLike
  resume(): Promise<void>
}

export type AudioContextCtor = new () => AudioContextLike

/** Everything the speech layer reads from the browser. All optional: any of it may be missing. */
export interface SpeechEnv {
  readonly isSecureContext?: boolean
  readonly navigator?: { readonly onLine?: boolean }
  readonly SpeechRecognition?: RecognitionCtor
  readonly webkitSpeechRecognition?: RecognitionCtor
  readonly speechSynthesis?: SynthesisLike
  readonly SpeechSynthesisUtterance?: UtteranceCtor
  readonly AudioContext?: AudioContextCtor
  readonly webkitAudioContext?: AudioContextCtor
  addEventListener?(type: 'online' | 'offline', listener: () => void): void
  removeEventListener?(type: 'online' | 'offline', listener: () => void): void
}

export function recognitionCtor(env: SpeechEnv): RecognitionCtor | null {
  const ctor = env.SpeechRecognition ?? env.webkitSpeechRecognition
  return typeof ctor === 'function' ? ctor : null
}

export function synthesisApi(env: SpeechEnv): SynthesisApi | null {
  const { speechSynthesis: synth, SpeechSynthesisUtterance: Utterance } = env
  return synth && typeof Utterance === 'function' ? { synth, Utterance } : null
}

export function audioContextCtor(env: SpeechEnv): AudioContextCtor | null {
  const ctor = env.AudioContext ?? env.webkitAudioContext
  return typeof ctor === 'function' ? ctor : null
}

/** Browsers block the microphone outside HTTPS and localhost. Only an explicit `false` counts. */
export function isSecure(env: SpeechEnv): boolean {
  return env.isSecureContext !== false
}

export function isOnline(env: SpeechEnv): boolean {
  return env.navigator?.onLine !== false
}

/** Runs a platform call that quirky engines may throw from; speech is best-effort and must never break the app. */
export function attempt(call: () => unknown): void {
  try {
    call()
  } catch {
    // Deliberately ignored, see above.
  }
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
