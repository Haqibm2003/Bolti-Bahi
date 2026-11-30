/** Scriptable stand-ins for the browser speech APIs, shared by the speech tests. Not used by the app. */
import type {
  Listener,
  RecognitionErrorEventLike,
  RecognitionLike,
  RecognitionResultEventLike,
  SpeechEnv,
  SynthesisLike,
  UtteranceLike,
  VoiceLike,
} from './env'

/* ── Recognition ── */

export interface Segment {
  readonly alts: readonly string[]
  readonly final?: boolean
}

/** Chrome's webkitSpeechRecognition; the test fires its events one by one. */
export class FakeRecognition implements RecognitionLike {
  lang = ''
  continuous = true
  interimResults = false
  maxAlternatives = 1
  onaudiostart: Listener<unknown> | null = null
  onspeechstart: Listener<unknown> | null = null
  onresult: Listener<RecognitionResultEventLike> | null = null
  onerror: Listener<RecognitionErrorEventLike> | null = null
  onend: Listener<unknown> | null = null
  started = false
  aborted = false

  start(): void {
    this.started = true
  }

  abort(): void {
    this.aborted = true
  }

  audioStart(): void {
    this.onaudiostart?.({})
  }

  /** Fires `result` with every segment of the session so far. */
  result(...segments: Segment[]): void {
    const results = segments.map(({ alts, final = false }) =>
      Object.assign(
        alts.map((transcript) => ({ transcript })),
        { isFinal: final },
      ),
    )
    this.onresult?.({ results })
  }

  error(code: string): void {
    this.onerror?.({ error: code })
  }

  end(): void {
    this.onend?.({})
  }
}

/** A recognition constructor that records every engine object it makes. */
export function recognitionClass(made: FakeRecognition[]): new () => FakeRecognition {
  return class extends FakeRecognition {
    constructor() {
      super()
      made.push(this)
    }
  }
}

/* ── Synthesis ── */

export function fakeVoice(name: string, lang = 'hi-IN', extra: Partial<VoiceLike> = {}): VoiceLike {
  return { name, lang, localService: true, default: false, ...extra }
}

export class FakeUtterance implements UtteranceLike {
  text: string
  lang = ''
  voice: VoiceLike | null = null
  rate = 1
  onend: Listener<unknown> | null = null
  onerror: Listener<{ readonly error: string }> | null = null

  constructor(text: string) {
    this.text = text
  }
}

export interface FakeSynthesisOptions {
  readonly voices?: readonly VoiceLike[]
  /** Finish every utterance on the next microtask instead of waiting for end(). */
  readonly autoEnd?: boolean
}

/** window.speechSynthesis: queues utterances like Chrome; the test ends them with end() or fail(). */
export class FakeSynthesis implements SynthesisLike {
  voices: readonly VoiceLike[]
  /** Every utterance passed to speak(), in order. */
  readonly spoken: UtteranceLike[] = []
  /** Utterances not yet finished; the first one is sounding. */
  readonly queue: UtteranceLike[] = []
  paused = false
  cancels = 0
  resumes = 0
  readonly #autoEnd: boolean
  readonly #voicesListeners = new Set<() => void>()

  constructor({ voices = [], autoEnd = false }: FakeSynthesisOptions = {}) {
    this.voices = voices
    this.#autoEnd = autoEnd
  }

  get speaking(): boolean {
    return this.queue.length > 0
  }

  get pending(): boolean {
    return this.queue.length > 1
  }

  get texts(): string[] {
    return this.spoken.map((utterance) => utterance.text)
  }

  get voicesListenerCount(): number {
    return this.#voicesListeners.size
  }

  getVoices(): readonly VoiceLike[] {
    return this.voices
  }

  speak(utterance: UtteranceLike): void {
    this.spoken.push(utterance)
    this.queue.push(utterance)
    if (this.#autoEnd) queueMicrotask(() => this.#finish(utterance, (u) => u.onend?.({})))
  }

  /** Ends the sounding utterance normally. */
  end(): void {
    const [sounding] = this.queue
    if (sounding) this.#finish(sounding, (u) => u.onend?.({}))
  }

  /** Fails the sounding utterance, as Chrome does with 'synthesis-failed' or 'not-allowed'. */
  fail(error = 'synthesis-failed'): void {
    const [sounding] = this.queue
    if (sounding) this.#finish(sounding, (u) => u.onerror?.({ error }))
  }

  /** Drops the queue; Chrome reports each dropped utterance as interrupted. */
  cancel(): void {
    this.cancels += 1
    for (const utterance of this.queue.splice(0)) utterance.onerror?.({ error: 'interrupted' })
  }

  resume(): void {
    this.resumes += 1
    this.paused = false
  }

  addEventListener(_type: 'voiceschanged', listener: () => void): void {
    this.#voicesListeners.add(listener)
  }

  removeEventListener(_type: 'voiceschanged', listener: () => void): void {
    this.#voicesListeners.delete(listener)
  }

  /** Voices arrive late, as in Chrome: replaces the list and fires voiceschanged. */
  loadVoices(voices: readonly VoiceLike[]): void {
    this.voices = voices
    for (const listener of [...this.#voicesListeners]) listener()
  }

  #finish(utterance: UtteranceLike, report: (utterance: UtteranceLike) => void): void {
    const index = this.queue.indexOf(utterance)
    if (index < 0) return
    this.queue.splice(index, 1)
    report(utterance)
  }
}

export function synthesisEnv(synth: FakeSynthesis, extra: SpeechEnv = {}): SpeechEnv {
  return { speechSynthesis: synth, SpeechSynthesisUtterance: FakeUtterance, ...extra }
}

/* ── Connectivity ── */

/** A window-like env whose online / offline events the test dispatches on `events`. */
export function connectivityEnv(events: EventTarget, extra: SpeechEnv = {}): SpeechEnv {
  return {
    ...extra,
    addEventListener: (type, listener) => events.addEventListener(type, listener),
    removeEventListener: (type, listener) => events.removeEventListener(type, listener),
  }
}
