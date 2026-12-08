import { attempt, delay, isOnline, synthesisApi } from './env'
import type { SpeechEnv, SynthesisApi, UtteranceLike, VoiceLike } from './env'

const DEFAULT_LANG = 'hi-IN'
/** Chrome cuts long utterances short (about 15 s with network voices), so sentences are chunked. */
const MAX_UTTERANCE_CHARS = 160
const VOICES_TIMEOUT_MS = 1500
/** Chrome can drop an utterance queued right after cancel(), so an interrupting speak waits this long. */
const CANCEL_SETTLE_MS = 80
/** Watchdog for engines that never fire `end`: a generous estimate of the speaking time. */
const WATCHDOG_BASE_MS = 4000
const WATCHDOG_MS_PER_CHAR = 120
const MIN_RATE = 0.5
const MAX_RATE = 2

/** "hi-IN" → matches hi, hi-IN, hi_IN; the exact region scores higher. */
const languageOf = (locale: string): string => locale.split(/[-_]/)[0].toLowerCase()
const sameLanguage = (voiceLang: string, locale: string): boolean => languageOf(voiceLang) === languageOf(locale)
const sameLocale = (voiceLang: string, locale: string): boolean => voiceLang.replace('_', '-').toLowerCase() === locale.toLowerCase()
/** Voice names in order of preference; a voice scores the weights of every name it contains. */
const PREFERRED_NAMES = ['google', 'microsoft', 'swara', 'kalpana', 'hemant', 'lekha']
/** A break after । ॥ ? ! or after a full stop that is not a decimal point. */
const SENTENCE_BREAK = /(?<=[।॥?!]|\.(?!\d))\s*/u
const SPEAKABLE = /[\p{L}\p{N}]/u
const CLAUSE_MARKS = [',', ';', ':', '—']

export interface Synthesizer {
  /**
   * Speaks text in `lang` (Hindi, hi-IN, by default), one utterance per sentence. Resolves when the
   * last sentence ends, on an engine error, when cancelled or superseded by a newer speak(), and at
   * once when there is no voice for the language. Never rejects.
   */
  speak(text: string, rate?: number, lang?: string): Promise<void>
  /** Stops speaking now; a pending speak() resolves. */
  cancel(): void
  /** A voice for `lang` (Hindi by default). */
  hasHindiVoice(lang?: string): boolean
  /** Resolves once the voice list has loaded (`voiceschanged`), or after 1.5 s at most. */
  ready(): Promise<void>
  /** Calls back whenever the voice list changes (voices often load late). Returns the unsubscribe. */
  onVoicesChanged(listener: () => void): () => void
}

interface InFlight {
  readonly utterance: UtteranceLike
  readonly finish: (completed: boolean) => void
}

/** Web Speech synthesis in Hindi, hardened against Chrome's voice-loading and long-utterance quirks. */
export function createSynthesizer(env: SpeechEnv = globalThis): Synthesizer {
  const api = synthesisApi(env)
  /** Bumped by every speak() and cancel(); a speak whose generation is stale stops. */
  let generation = 0
  /** The utterance being spoken. Holding it also stops Chrome garbage-collecting it mid-speech, which loses its `end` event. */
  let inFlight: InFlight | null = null
  let voicesWait: Promise<void> | null = null
  let voicesSettled = false

  function voices(): readonly VoiceLike[] {
    try {
      return api?.synth.getVoices() ?? []
    } catch {
      return []
    }
  }

  /** Supersedes any speech in progress; returns true when the engine had something to cancel. */
  function interrupt(): boolean {
    generation += 1
    const busy = inFlight !== null || (api !== null && (api.synth.speaking || api.synth.pending))
    inFlight?.finish(false)
    if (busy && api) attempt(() => api.synth.cancel())
    return busy
  }

  function ready(): Promise<void> {
    if (!api || voicesSettled || voices().length > 0) return Promise.resolve()
    voicesWait ??= new Promise<void>((resolve) => {
      const done = (): void => {
        clearTimeout(timer)
        attempt(() => api.synth.removeEventListener('voiceschanged', done))
        voicesSettled = true
        resolve()
      }
      const timer = setTimeout(done, VOICES_TIMEOUT_MS)
      attempt(() => api.synth.addEventListener('voiceschanged', done))
    })
    return voicesWait
  }

  function speak(text: string, rate = 1, lang = DEFAULT_LANG): Promise<void> {
    return speakSentences(text, rate, lang).catch(() => undefined)
  }

  async function speakSentences(text: string, rate: number, lang: string): Promise<void> {
    const interrupted = interrupt()
    const mine = generation
    const sentences = splitSentences(text)
    if (!api || sentences.length === 0) return
    await ready()
    const voice = pickVoice(voices(), lang, !isOnline(env))
    if (!voice) return
    if (interrupted) await delay(CANCEL_SETTLE_MS)
    const safeRate = clampRate(rate)
    for (const sentence of sentences) {
      if (mine !== generation) return
      const completed = await utter(api, sentence, voice, safeRate, lang)
      if (!completed) return
    }
  }

  /** Speaks one utterance; resolves true when it ended normally, false on error, cancel or watchdog. */
  function utter({ synth, Utterance }: SynthesisApi, text: string, voice: VoiceLike, rate: number, lang: string): Promise<boolean> {
    return new Promise((resolve) => {
      let utterance: UtteranceLike
      try {
        utterance = new Utterance(text)
        utterance.lang = lang
        utterance.voice = voice
        utterance.rate = rate
      } catch {
        return resolve(false)
      }
      const finish = (completed: boolean): void => {
        if (inFlight?.utterance !== utterance) return
        inFlight = null
        clearTimeout(watchdog)
        utterance.onend = utterance.onerror = null
        resolve(completed)
      }
      const watchdog = setTimeout(() => {
        finish(false)
        // Silence it, so a stuck utterance cannot start sounding later over an open microphone.
        attempt(() => synth.cancel())
      }, WATCHDOG_BASE_MS + (text.length * WATCHDOG_MS_PER_CHAR) / rate)
      utterance.onend = () => finish(true)
      utterance.onerror = () => finish(false)
      inFlight = { utterance, finish }
      if (synth.paused) attempt(() => synth.resume())
      try {
        synth.speak(utterance)
      } catch {
        finish(false)
      }
    })
  }

  return {
    speak,
    cancel() {
      interrupt()
    },
    hasHindiVoice: (lang = DEFAULT_LANG) => pickVoice(voices(), lang) !== null,
    ready,
    onVoicesChanged(listener) {
      if (!api) return () => {}
      const notify = (): void => listener()
      attempt(() => api.synth.addEventListener('voiceschanged', notify))
      return () => attempt(() => api.synth.removeEventListener('voiceschanged', notify))
    },
  }
}

/**
 * Speakable sentences, each keeping its punctuation (it carries the rising tone of "सही है?").
 * Sentences longer than `maxChars` are chunked at clause marks, else at spaces.
 */
export function splitSentences(text: string, maxChars = MAX_UTTERANCE_CHARS): string[] {
  return text
    .split(SENTENCE_BREAK)
    .map((sentence) => sentence.replace(/\s+/g, ' ').trim())
    .filter((sentence) => SPEAKABLE.test(sentence))
    .flatMap((sentence) => chunk(sentence, Math.max(1, maxChars)))
}

/**
 * The best Hindi voice, or null. Preferred names win in order (Google, Microsoft Swara, Kalpana,
 * Hemant, Apple's Lekha); with `preferLocal` (offline) on-device voices beat network ones.
 */
export function pickHindiVoice(voices: readonly VoiceLike[], preferLocal = false): VoiceLike | null {
  return pickVoice(voices, DEFAULT_LANG, preferLocal)
}

/** The best voice for a language (any region of it, the exact one preferred), or null. */
export function pickVoice(voices: readonly VoiceLike[], locale: string, preferLocal = false): VoiceLike | null {
  let best: VoiceLike | null = null
  let bestScore = -1
  for (const voice of voices) {
    const score = sameLanguage(voice.lang, locale) ? voiceScore(voice, locale, preferLocal) : -1
    if (score > bestScore) {
      best = voice
      bestScore = score
    }
  }
  return best
}

/** Lexicographic: on-device when offline, then preferred names, then the exact locale, then the platform default. */
function voiceScore(voice: VoiceLike, locale: string, preferLocal: boolean): number {
  const name = voice.name.toLowerCase()
  const named = PREFERRED_NAMES.reduce(
    (sum, preferred, i) => (name.includes(preferred) ? sum + 2 ** (PREFERRED_NAMES.length - 1 - i) : sum),
    0,
  )
  const local = preferLocal && voice.localService ? 1024 : 0
  return local + named * 4 + (sameLocale(voice.lang, locale) ? 2 : 0) + (voice.default ? 1 : 0)
}

function chunk(sentence: string, max: number): string[] {
  const chunks: string[] = []
  let rest = sentence
  while (rest.length > max) {
    const cut = breakPoint(rest.slice(0, max + 1), max)
    chunks.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  return rest ? [...chunks, rest] : chunks
}

/** Cut after the last clause mark that fits, else at the last space, else hard at `max`. */
function breakPoint(head: string, max: number): number {
  const mark = Math.max(...CLAUSE_MARKS.map((m) => head.lastIndexOf(m, max - 1)))
  if (mark > 0) return mark + 1
  const space = head.lastIndexOf(' ')
  return space > 0 ? space : max
}

function clampRate(rate: number): number {
  return Number.isFinite(rate) ? Math.min(MAX_RATE, Math.max(MIN_RATE, rate)) : 1
}
