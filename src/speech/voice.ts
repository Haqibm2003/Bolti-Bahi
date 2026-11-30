import type { AppApi, Earcon, ListenOutcome, Say, VoiceStatus } from '../contracts'
import { getCapabilities, onConnectivityChange } from './capabilities'
import { createEarconPlayer, playEarcon } from './earcons'
import { delay } from './env'
import type { SpeechEnv } from './env'
import { createRecognizer } from './recognizer'
import type { ListenOptions, Recognizer } from './recognizer'
import { createSynthesizer } from './synthesizer'
import type { Synthesizer } from './synthesizer'

/**
 * Status stays 'speaking' this long after the last line ends: a cheap phone speaker is still
 * ringing, and a microphone opened any sooner can hear the app's own "सही है?" as a "हाँ".
 */
export const SPEECH_TAIL_MS = 250

/** What the UI renders: exactly `AppApi['voice']`. Replaced, never mutated, on every change. */
export type VoiceSnapshot = AppApi['voice']

export interface VoiceControllerDeps {
  /** Browser globals; defaults to globalThis. */
  readonly env?: SpeechEnv
  readonly recognizer?: Recognizer
  readonly synthesizer?: Synthesizer
  /** Plays 'listen' when the microphone opens and 'error' when recognition fails. Defaults to Web Audio earcons. */
  readonly earcon?: (kind: Earcon) => void
}

/**
 * Strict half-duplex voice I/O for the app. It never listens while speaking, cancels listening
 * before it speaks, speaks lines in order, and publishes a snapshot the UI can subscribe to.
 *
 * Status: idle → listening → thinking (something was heard; the app is deciding) → speaking → idle.
 * Call speak() after every outcome, even with no lines: speak([]) ends 'thinking'.
 */
export class VoiceController {
  readonly #recognizer: Recognizer
  readonly #synthesizer: Synthesizer
  readonly #earcon: (kind: Earcon) => void
  readonly #listeners = new Set<() => void>()
  readonly #teardown: (() => void)[]
  #snapshot: VoiceSnapshot
  #pendingListen: Promise<ListenOutcome> | null = null
  /** Bumped to orphan the current listen or speak, so its late completion cannot touch the status. */
  #listenId = 0
  #speakId = 0
  #disposed = false

  constructor({ env = globalThis, recognizer, synthesizer, earcon }: VoiceControllerDeps = {}) {
    this.#recognizer = recognizer ?? createRecognizer(env)
    this.#synthesizer = synthesizer ?? createSynthesizer(env)
    this.#earcon = earcon ?? defaultEarcon(env)
    const caps = getCapabilities(env)
    this.#snapshot = {
      status: 'idle',
      interim: '',
      caps,
      lastError: null,
      // Voices load late; assume one until ready() settles, so no "no Hindi voice" warning flashes at startup.
      hasHindiVoice: caps.synthesis || this.#synthesizer.hasHindiVoice(),
    }
    this.#teardown = [
      onConnectivityChange((online) => this.#setOnline(online), env),
      this.#synthesizer.onVoicesChanged(() => this.#refreshVoices()),
    ]
    void this.#synthesizer.ready().then(() => this.#refreshVoices())
  }

  get status(): VoiceStatus {
    return this.#snapshot.status
  }

  /** Live transcript while listening; what was heard while thinking; otherwise empty. */
  get interim(): string {
    return this.#snapshot.interim
  }

  /** Bound, so `useSyncExternalStore(voice.subscribe, voice.getSnapshot)` works as is. */
  readonly getSnapshot = (): VoiceSnapshot => this.#snapshot

  /** Registers a change listener; returns its unsubscribe. Bound, like getSnapshot. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  /**
   * Listens for one utterance. Refused (resolves error 'aborted') while speaking or after
   * dispose: to barge in, call cancelSpeech() first. While already listening, returns the
   * pending outcome. Never rejects.
   */
  listen(options: Omit<ListenOptions, 'onInterim'> = {}): Promise<ListenOutcome> {
    if (this.#disposed || this.status === 'speaking') return Promise.resolve(aborted())
    if (this.#pendingListen) return this.#pendingListen
    const id = ++this.#listenId
    this.#update({ status: 'listening', interim: '' })
    this.#earcon('listen')
    const pending = this.#recognizer
      .listen({
        ...options,
        onInterim: (text) => {
          if (id === this.#listenId) this.#update({ interim: text })
        },
      })
      .catch((): ListenOutcome => ({ kind: 'error', error: 'unknown' }))
      .then((outcome) => {
        this.#settleListen(id, outcome)
        return outcome
      })
    this.#pendingListen = pending
    return pending
  }

  /** Aborts listening; the pending listen() resolves with error 'aborted'. */
  stopListening(): void {
    if (!this.#pendingListen) return
    this.#abortListening()
    this.#update({ status: 'idle', interim: '' })
  }

  /**
   * Speaks each line's Hindi text in order, cancelling any listening first, and resolves
   * SPEECH_TAIL_MS after the last line. A newer speak() or cancelSpeech() supersedes this one,
   * which then resolves early. With no lines it only ends 'thinking' and leaves current speech
   * alone. Never rejects.
   */
  async speak(lines: readonly Say[], rate = 1): Promise<void> {
    const texts = lines.map((line) => line.hi).filter((hi) => hi.trim() !== '')
    if (this.#disposed) return
    if (texts.length === 0) {
      if (this.status === 'thinking') this.#update({ status: 'idle', interim: '' })
      return
    }
    const id = ++this.#speakId
    this.#abortListening()
    this.#update({ status: 'speaking', interim: '' })
    for (const text of texts) {
      await this.#synthesizer.speak(text, rate).catch(() => undefined)
      if (id !== this.#speakId) return
    }
    await delay(SPEECH_TAIL_MS)
    if (id === this.#speakId) this.#update({ status: 'idle' })
  }

  /** Stops speaking now; the pending speak() resolves. */
  cancelSpeech(): void {
    this.#speakId += 1
    this.#synthesizer.cancel()
    if (this.status === 'speaking') this.#update({ status: 'idle' })
  }

  /** Stops all I/O and releases every listener. The controller is inert afterwards. */
  dispose(): void {
    if (this.#disposed) return
    this.stopListening()
    this.cancelSpeech()
    this.#disposed = true
    for (const release of this.#teardown) release()
    this.#listeners.clear()
  }

  #abortListening(): void {
    if (!this.#pendingListen) return
    this.#listenId += 1
    this.#pendingListen = null
    this.#recognizer.stop()
  }

  #settleListen(id: number, outcome: ListenOutcome): void {
    if (id !== this.#listenId) return
    this.#pendingListen = null
    if (outcome.kind === 'result') {
      this.#update({ status: 'thinking', interim: outcome.alternatives[0] ?? '', lastError: null })
    } else if (outcome.kind === 'silence') {
      this.#update({ status: 'idle', interim: '', lastError: null })
    } else if (outcome.error === 'aborted') {
      this.#update({ status: 'idle', interim: '' })
    } else {
      this.#update({ status: 'idle', interim: '', lastError: outcome.error })
      this.#earcon('error')
    }
  }

  #setOnline(online: boolean): void {
    const { caps, lastError } = this.#snapshot
    if (online === caps.online) return
    // A network failure is stale once the connection is back.
    const clearsError = online && lastError === 'network'
    this.#update({ caps: { ...caps, online }, ...(clearsError ? { lastError: null } : {}) })
  }

  #refreshVoices(): void {
    this.#update({ hasHindiVoice: this.#synthesizer.hasHindiVoice() })
  }

  #update(patch: Partial<VoiceSnapshot>): void {
    if (this.#disposed) return
    const current = this.#snapshot
    const keys = Object.keys(patch) as (keyof VoiceSnapshot)[]
    if (keys.every((key) => patch[key] === current[key])) return
    this.#snapshot = { ...current, ...patch }
    for (const listener of [...this.#listeners]) listener()
  }
}

/** The app-wide player in the real browser; a private one for an injected env. */
function defaultEarcon(env: SpeechEnv): (kind: Earcon) => void {
  if (env === globalThis) return playEarcon
  const player = createEarconPlayer(env)
  return (kind) => player.play(kind)
}

function aborted(): ListenOutcome {
  return { kind: 'error', error: 'aborted' }
}
