import type { ListenOutcome, RecognitionError } from '../contracts'
import { attempt, isSecure, recognitionCtor } from './env'
import type { RecognitionCtor, RecognitionLike, RecognitionResultLike, SpeechEnv } from './env'

export const DEFAULT_LISTEN_TIMEOUT_MS = 6000
const DEFAULT_LANG = 'hi-IN'
const MAX_ALTERNATIVES = 5
/** Head start for the microphone to open (and a first-run permission prompt) before silence counts. */
const STARTUP_GRACE_MS = 4000
/** After a final result, how long to wait for `end` before resolving anyway. */
const END_GRACE_MS = 1500
/** Hard cap on one listen, however long background chatter keeps the engine busy. */
const MAX_LISTEN_MS = 20_000

/** Engine error codes passed through unchanged; anything else becomes `unknown`. */
const BROWSER_ERRORS: ReadonlySet<string> = new Set<RecognitionError>([
  'not-allowed',
  'service-not-allowed',
  'network',
  'audio-capture',
  'language-not-supported',
  'aborted',
])

export interface ListenOptions {
  /** The live transcript (final and interim words so far), whenever it changes. */
  readonly onInterim?: (text: string) => void
  /** Resolve with `silence` when nothing new is heard for this long. */
  readonly timeoutMs?: number
  /** BCP 47 language to listen for; Hindi (hi-IN) by default. */
  readonly lang?: string
  /** True while the engine hears sound or speech, false when it stops. */
  readonly onHearing?: (hearing: boolean) => void
}

export interface Recognizer {
  /**
   * Listens for one utterance, Hindi unless `lang` says otherwise (at most 20 s). Resolves exactly once and never rejects.
   * While a listen is in flight, further calls return the same pending outcome and their
   * options are ignored.
   */
  listen(options?: ListenOptions): Promise<ListenOutcome>
  /** Aborts the current listen, which resolves with error `aborted`. A no-op when idle. */
  stop(): void
}

/** Web Speech recognition behind a promise, with a fresh engine object for every listen. */
export function createRecognizer(env: SpeechEnv = globalThis): Recognizer {
  let active: ListenSession | null = null
  return {
    listen(options = {}) {
      if (active) return active.outcome
      const Recognition = recognitionCtor(env)
      if (!Recognition) return Promise.resolve(failure('unsupported'))
      if (!isSecure(env)) return Promise.resolve(failure('insecure-context'))
      const session = new ListenSession(options, () => {
        if (active === session) active = null
      })
      active = session
      session.start(Recognition)
      return session.outcome
    },
    stop() {
      active?.finish(failure('aborted'))
    },
  }
}

/** One listen: owns its engine object and timers, and settles exactly once. */
class ListenSession {
  readonly outcome: Promise<ListenOutcome>
  readonly #onInterim: ((text: string) => void) | undefined
  readonly #onHearing: ((hearing: boolean) => void) | undefined
  readonly #timeoutMs: number
  readonly #lang: string
  readonly #onSettled: () => void
  #resolve: (outcome: ListenOutcome) => void = () => {}
  #recognition: RecognitionLike | null = null
  #finals: string[] = []
  #live = ''
  #idleTimer: ReturnType<typeof setTimeout> | undefined
  #capTimer: ReturnType<typeof setTimeout> | undefined
  #settled = false

  constructor({ onInterim, onHearing, timeoutMs = DEFAULT_LISTEN_TIMEOUT_MS, lang = DEFAULT_LANG }: ListenOptions, onSettled: () => void) {
    this.#onInterim = onInterim
    this.#onHearing = onHearing
    this.#timeoutMs = timeoutMs
    this.#lang = lang
    this.#onSettled = onSettled
    this.outcome = new Promise((resolve) => {
      this.#resolve = resolve
    })
  }

  start(Recognition: RecognitionCtor): void {
    let recognition: RecognitionLike
    try {
      recognition = this.#attach(new Recognition())
    } catch {
      return this.finish(failure('unsupported'))
    }
    this.#recognition = recognition
    this.#armIdle(STARTUP_GRACE_MS + this.#timeoutMs)
    this.#capTimer = setTimeout(() => this.finish(this.#bestEffort()), MAX_LISTEN_MS)
    try {
      recognition.start()
    } catch {
      this.finish(failure('unknown'))
    }
  }

  /** Settles once: stops the timers and the engine, then resolves. Later calls (and late engine events) are ignored. */
  finish(outcome: ListenOutcome): void {
    if (this.#settled) return
    this.#settled = true
    clearTimeout(this.#idleTimer)
    clearTimeout(this.#capTimer)
    const recognition = this.#recognition
    if (recognition) {
      recognition.onaudiostart = recognition.onspeechstart = recognition.onend = null
      recognition.onspeechend = recognition.onsoundstart = recognition.onsoundend = null
      recognition.onresult = null
      recognition.onerror = null
      attempt(() => recognition.abort())
    }
    this.#onSettled()
    this.#resolve(outcome)
  }

  #attach(recognition: RecognitionLike): RecognitionLike {
    recognition.lang = this.#lang
    recognition.continuous = false
    recognition.interimResults = true
    recognition.maxAlternatives = MAX_ALTERNATIVES
    recognition.onaudiostart = () => this.#armIdle()
    recognition.onspeechstart = () => {
      this.#armIdle()
      this.#onHearing?.(true)
    }
    recognition.onsoundstart = () => this.#onHearing?.(true)
    recognition.onspeechend = recognition.onsoundend = () => this.#onHearing?.(false)
    recognition.onresult = (event) => this.#onResult(readResults(event.results))
    recognition.onerror = (event) => this.#onError(event.error)
    // Chrome may end without any result, or with interim words only: both are handled by #bestEffort.
    recognition.onend = () => this.finish(this.#bestEffort())
    return recognition
  }

  #onResult({ finals, live }: Heard): void {
    if (finals.length > 0) this.#finals = finals
    // continuous=false: a final result ends the session, so only wait briefly for `end`.
    this.#armIdle(this.#finals.length > 0 ? END_GRACE_MS : this.#timeoutMs)
    if (live && live !== this.#live) {
      this.#live = live
      this.#onInterim?.(live)
    }
  }

  #onError(code: string): void {
    // no-speech is plain silence, and an error after a final result must not discard it.
    const heard = code === 'no-speech' || this.#finals.length > 0
    this.finish(heard ? this.#bestEffort() : failure(toRecognitionError(code)))
  }

  /** What was heard so far: the final alternatives, else the live transcript, else silence. */
  #bestEffort(): ListenOutcome {
    if (this.#finals.length > 0) return { kind: 'result', alternatives: this.#finals }
    return this.#live ? { kind: 'result', alternatives: [this.#live] } : { kind: 'silence' }
  }

  /** (Re)starts the silence window; every sign of life from the engine pushes it back. */
  #armIdle(ms = this.#timeoutMs): void {
    clearTimeout(this.#idleTimer)
    this.#idleTimer = setTimeout(() => this.finish(this.#bestEffort()), ms)
  }
}

interface Heard {
  /** Final alternatives, best first, combined across segments. */
  readonly finals: string[]
  /** Best guess of everything said so far, final or not. */
  readonly live: string
}

function readResults(results: ArrayLike<RecognitionResultLike>): Heard {
  const segments = Array.from(results).filter((segment) => segment.length > 0)
  return {
    finals: combineAlternatives(segments.filter((segment) => segment.isFinal)),
    live: clean(joinSegments(segments.map((segment) => segment[0].transcript))),
  }
}

/** Alternative k joins every segment's k-th guess, or its best guess when it has fewer. */
function combineAlternatives(segments: readonly RecognitionResultLike[]): string[] {
  const depth = Math.max(0, ...segments.map((segment) => segment.length))
  const combined = Array.from({ length: depth }, (_, k) =>
    joinSegments(segments.map((segment) => segment[k < segment.length ? k : 0].transcript)),
  )
  return dedupe(combined.map(clean))
}

/** Joins segment transcripts in order; a segment that restates the text so far (an Android quirk) replaces it. */
function joinSegments(transcripts: readonly string[]): string {
  let joined = ''
  for (const raw of transcripts) {
    const text = raw.trim()
    if (text) joined = joined && !text.startsWith(joined) ? `${joined} ${text}` : text
  }
  return joined
}

function clean(text: string): string {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim()
}

/** Drops empty and repeated alternatives (ignoring case), keeping the first spelling of each. */
function dedupe(texts: readonly string[]): string[] {
  const seen = new Set<string>()
  return texts.filter((text) => {
    const key = text.toLowerCase()
    if (!text || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function failure(error: RecognitionError): ListenOutcome {
  return { kind: 'error', error }
}

function toRecognitionError(code: string): RecognitionError {
  return isBrowserError(code) ? code : 'unknown'
}

function isBrowserError(code: string): code is RecognitionError {
  return BROWSER_ERRORS.has(code)
}
