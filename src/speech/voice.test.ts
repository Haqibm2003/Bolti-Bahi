import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Earcon, ListenOutcome, Say, VoiceStatus } from '../contracts'
import type { SpeechEnv, UtteranceLike } from './env'
import { connectivityEnv, FakeRecognition, FakeSynthesis, fakeVoice, synthesisEnv } from './fakes'
import type { ListenOptions, Recognizer } from './recognizer'
import type { Synthesizer } from './synthesizer'
import { SPEECH_TAIL_MS, VoiceController } from './voice'

const ABORTED: ListenOutcome = { kind: 'error', error: 'aborted' }

function say(hi: string, en = ''): Say {
  return { hi, en }
}

/** A recognizer whose listens the test settles. Logs 'listen' and 'stop'. */
class ScriptedRecognizer implements Recognizer {
  readonly calls: ListenOptions[] = []
  readonly #log: string[]
  #settle: ((outcome: ListenOutcome) => void) | null = null

  constructor(log: string[]) {
    this.#log = log
  }

  listen(options: ListenOptions = {}): Promise<ListenOutcome> {
    this.#log.push('listen')
    this.calls.push(options)
    return new Promise((resolve) => {
      this.#settle = resolve
    })
  }

  stop(): void {
    this.#log.push('stop')
    this.hear(ABORTED)
  }

  /** Settles the pending listen with what the engine heard. */
  hear(outcome: ListenOutcome): void {
    const settle = this.#settle
    this.#settle = null
    settle?.(outcome)
  }

  /** Sends a live partial transcript to the latest listen. */
  interim(text: string): void {
    this.calls.at(-1)?.onInterim?.(text)
  }
}

/** A synthesizer the test finishes line by line. Logs 'speak:<text>' and 'cancel'. */
class ScriptedSynthesizer implements Synthesizer {
  hindi: boolean
  readonly rates: (number | undefined)[] = []
  readonly #log: string[]
  readonly #voicesListeners = new Set<() => void>()
  #finish: (() => void) | null = null

  constructor(log: string[], hindi = true) {
    this.#log = log
    this.hindi = hindi
  }

  get voicesListenerCount(): number {
    return this.#voicesListeners.size
  }

  speak(text: string, rate?: number): Promise<void> {
    this.#log.push(`speak:${text}`)
    this.rates.push(rate)
    this.done() // like the real one, a newer speak supersedes the line in progress
    return new Promise((resolve) => {
      this.#finish = resolve
    })
  }

  cancel(): void {
    this.#log.push('cancel')
    this.done()
  }

  /** Ends the line being spoken. */
  done(): void {
    const finish = this.#finish
    this.#finish = null
    finish?.()
  }

  hasHindiVoice(): boolean {
    return this.hindi
  }

  ready(): Promise<void> {
    return Promise.resolve()
  }

  onVoicesChanged(listener: () => void): () => void {
    this.#voicesListeners.add(listener)
    return () => {
      this.#voicesListeners.delete(listener)
    }
  }

  voicesChanged(hindi: boolean): void {
    this.hindi = hindi
    for (const listener of [...this.#voicesListeners]) listener()
  }
}

function setup({ env = { isSecureContext: true }, hindi = true }: { env?: SpeechEnv; hindi?: boolean } = {}) {
  const log: string[] = []
  const recognizer = new ScriptedRecognizer(log)
  const synthesizer = new ScriptedSynthesizer(log, hindi)
  const earcon = vi.fn((kind: Earcon) => {
    log.push(`earcon:${kind}`)
  })
  const voice = new VoiceController({ env, recognizer, synthesizer, earcon })
  /** Every distinct status the UI was told about, in order. */
  const statuses: VoiceStatus[] = []
  voice.subscribe(() => {
    if (statuses.at(-1) !== voice.status) statuses.push(voice.status)
  })
  return { voice, recognizer, synthesizer, earcon, log, statuses }
}

/** Runs due timers and pending promise callbacks. */
async function settle(ms = 0): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms)
}

describe('VoiceController', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('starts idle with the browser capabilities and voice availability', () => {
    const { voice } = setup({
      env: { isSecureContext: false, navigator: { onLine: false }, webkitSpeechRecognition: FakeRecognition },
      hindi: false,
    })
    expect(voice.getSnapshot()).toEqual({
      status: 'idle',
      interim: '',
      hearing: false,
      caps: { secureContext: false, recognition: true, synthesis: false, online: false },
      lastError: null,
      hasHindiVoice: false,
    })
  })

  it('listens with a blip, shows live words, then thinks over what was heard', async () => {
    const { voice, recognizer, earcon } = setup()
    const heard = voice.listen({ timeoutMs: 4000 })
    expect(voice.status).toBe('listening')
    expect(earcon).toHaveBeenCalledWith('listen')
    expect(recognizer.calls[0].timeoutMs).toBe(4000)
    recognizer.interim('सविता')
    expect(voice.interim).toBe('सविता')
    const result: ListenOutcome = { kind: 'result', alternatives: ['सविता बचत सौ', 'सरिता बचत सौ'] }
    recognizer.hear(result)
    await expect(heard).resolves.toEqual(result)
    expect(voice.getSnapshot()).toMatchObject({ status: 'thinking', interim: 'सविता बचत सौ' })
    await voice.speak([])
    expect(voice.getSnapshot()).toMatchObject({ status: 'idle', interim: '' })
  })

  it('returns to idle on silence and errors, recording only real errors', async () => {
    const { voice, recognizer, earcon } = setup()
    const silence = voice.listen()
    recognizer.hear({ kind: 'silence' })
    await expect(silence).resolves.toEqual({ kind: 'silence' })
    expect(voice.getSnapshot()).toMatchObject({ status: 'idle', lastError: null })

    const blocked = voice.listen()
    recognizer.hear({ kind: 'error', error: 'not-allowed' })
    await blocked
    expect(voice.getSnapshot()).toMatchObject({ status: 'idle', lastError: 'not-allowed' })
    expect(earcon).toHaveBeenLastCalledWith('error')

    const aborted = voice.listen()
    recognizer.hear(ABORTED)
    await aborted
    expect(voice.getSnapshot()).toMatchObject({ status: 'idle', lastError: 'not-allowed' })
    expect(earcon).toHaveBeenLastCalledWith('listen')

    const heard = voice.listen()
    recognizer.hear({ kind: 'result', alternatives: ['हाँ'] })
    await heard
    expect(voice.getSnapshot().lastError).toBeNull()
  })

  it('refuses to listen while speaking, speaker tail included (strict half-duplex)', async () => {
    const { voice, recognizer, synthesizer } = setup()
    const speaking = voice.speak([say('सही है?')])
    await expect(voice.listen()).resolves.toEqual(ABORTED)
    synthesizer.done()
    await settle(SPEECH_TAIL_MS - 1)
    expect(voice.status).toBe('speaking')
    await expect(voice.listen()).resolves.toEqual(ABORTED)
    expect(recognizer.calls).toHaveLength(0)
    await settle(1)
    await expect(speaking).resolves.toBeUndefined()
    expect(voice.status).toBe('idle')
    void voice.listen()
    expect(recognizer.calls).toHaveLength(1)
  })

  it('turns listening off before it speaks, and ignores the cancelled listen', async () => {
    const { voice, recognizer, synthesizer, log } = setup()
    const heard = voice.listen()
    recognizer.interim('सवि')
    const speaking = voice.speak([say('सविता देवी। कितनी बचत?')])
    expect(log).toEqual(['earcon:listen', 'listen', 'stop', 'speak:सविता देवी। कितनी बचत?'])
    await expect(heard).resolves.toEqual(ABORTED)
    recognizer.interim('देर से')
    expect(voice.getSnapshot()).toMatchObject({ status: 'speaking', interim: '', lastError: null })
    synthesizer.done()
    await settle(SPEECH_TAIL_MS)
    await expect(speaking).resolves.toBeUndefined()
  })

  it('speaks the Hindi text of each line in order, one line at a time', async () => {
    const { voice, synthesizer, log } = setup()
    const lines = [say('दर्ज हो गया।', 'Saved.'), say('  ', 'blank'), say('पेटी में 4,200 रुपये हैं।')]
    const speaking = voice.speak(lines, 1.2)
    await settle()
    expect(log).toEqual(['speak:दर्ज हो गया।'])
    synthesizer.done()
    await settle()
    expect(log).toEqual(['speak:दर्ज हो गया।', 'speak:पेटी में 4,200 रुपये हैं।'])
    expect(synthesizer.rates).toEqual([1.2, 1.2])
    synthesizer.done()
    await settle(SPEECH_TAIL_MS)
    await expect(speaking).resolves.toBeUndefined()
    expect(voice.status).toBe('idle')
  })

  it('lets a newer speak() supersede the one in progress', async () => {
    const { voice, synthesizer, log } = setup()
    const first = voice.speak([say('पहला।'), say('दूसरा।')])
    const second = voice.speak([say('नया।')])
    await expect(first).resolves.toBeUndefined()
    expect(voice.status).toBe('speaking')
    synthesizer.done()
    await settle(SPEECH_TAIL_MS)
    await expect(second).resolves.toBeUndefined()
    expect(log).toEqual(['speak:पहला।', 'speak:नया।'])
    expect(voice.status).toBe('idle')
  })

  it('speak([]) ends thinking but leaves speech in progress alone', async () => {
    const { voice, synthesizer } = setup()
    const speaking = voice.speak([say('एक।')])
    await voice.speak([])
    expect(voice.status).toBe('speaking')
    synthesizer.done()
    await settle(SPEECH_TAIL_MS)
    await speaking
    expect(voice.status).toBe('idle')
  })

  it('cancelSpeech() stops at once and resolves the pending speak', async () => {
    const { voice, log } = setup()
    const speaking = voice.speak([say('एक।'), say('दो।')])
    voice.cancelSpeech()
    expect(voice.status).toBe('idle')
    await expect(speaking).resolves.toBeUndefined()
    expect(log).toEqual(['speak:एक।', 'cancel'])
  })

  it('stopListening() turns the microphone off and returns to idle', async () => {
    const { voice, log } = setup()
    const heard = voice.listen()
    voice.stopListening()
    expect(voice.status).toBe('idle')
    await expect(heard).resolves.toEqual(ABORTED)
    voice.stopListening()
    expect(log).toEqual(['earcon:listen', 'listen', 'stop'])
  })

  it('shares one pending listen between overlapping calls', () => {
    const { voice, recognizer, earcon } = setup()
    const first = voice.listen()
    expect(voice.listen()).toBe(first)
    expect(recognizer.calls).toHaveLength(1)
    expect(earcon).toHaveBeenCalledTimes(1)
  })

  it('walks idle → listening → thinking → speaking → idle over one turn', async () => {
    const { voice, recognizer, synthesizer, statuses } = setup()
    const heard = voice.listen()
    recognizer.interim('हाँ')
    recognizer.hear({ kind: 'result', alternatives: ['हाँ'] })
    await heard
    const speaking = voice.speak([say('दर्ज हो गया।')])
    synthesizer.done()
    await settle(SPEECH_TAIL_MS)
    await speaking
    expect(statuses).toEqual(['listening', 'thinking', 'speaking', 'idle'])
  })

  it('notifies subscribers only on real changes, with a stable snapshot in between', async () => {
    const { voice } = setup()
    const listener = vi.fn()
    const unsubscribe = voice.subscribe(listener)
    const before = voice.getSnapshot()
    voice.stopListening()
    voice.cancelSpeech()
    await voice.speak([])
    expect(listener).not.toHaveBeenCalled()
    expect(voice.getSnapshot()).toBe(before)
    void voice.listen()
    expect(listener).toHaveBeenCalledTimes(1)
    expect(voice.getSnapshot()).not.toBe(before)
    unsubscribe()
    voice.stopListening()
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('tracks connectivity, and drops a network error once back online', async () => {
    const events = new EventTarget()
    const { voice, recognizer } = setup({ env: connectivityEnv(events, { navigator: { onLine: true } }) })
    const heard = voice.listen()
    recognizer.hear({ kind: 'error', error: 'network' })
    await heard
    const listener = vi.fn()
    voice.subscribe(listener)
    events.dispatchEvent(new Event('offline'))
    events.dispatchEvent(new Event('offline'))
    expect(listener).toHaveBeenCalledTimes(1)
    expect(voice.getSnapshot()).toMatchObject({ caps: { online: false }, lastError: 'network' })
    events.dispatchEvent(new Event('online'))
    expect(voice.getSnapshot()).toMatchObject({ caps: { online: true }, lastError: null })
  })

  it('keeps a microphone error when the connection comes back', async () => {
    const events = new EventTarget()
    const { voice, recognizer } = setup({ env: connectivityEnv(events, { navigator: { onLine: false } }) })
    const heard = voice.listen()
    recognizer.hear({ kind: 'error', error: 'not-allowed' })
    await heard
    events.dispatchEvent(new Event('online'))
    expect(voice.getSnapshot()).toMatchObject({ caps: { online: true }, lastError: 'not-allowed' })
  })

  it('follows the Hindi voice as the voice list loads', async () => {
    const { voice, synthesizer } = setup({ hindi: false })
    synthesizer.hindi = true // loaded by the time ready() settles
    await settle()
    expect(voice.getSnapshot().hasHindiVoice).toBe(true)
    synthesizer.voicesChanged(false)
    expect(voice.getSnapshot().hasHindiVoice).toBe(false)
  })

  it('assumes a Hindi voice until the voice list has loaded, so no warning flashes at startup', async () => {
    const loading = new FakeSynthesis({ voices: [] })
    const voice = new VoiceController({ env: synthesisEnv(loading), earcon: () => {} })
    expect(voice.getSnapshot().hasHindiVoice).toBe(true)
    await settle(1500)
    expect(voice.getSnapshot().hasHindiVoice).toBe(false)
    loading.loadVoices([fakeVoice('Google हिन्दी')])
    expect(voice.getSnapshot().hasHindiVoice).toBe(true)

    const englishOnly = new FakeSynthesis({ voices: [fakeVoice('Samantha', 'en-US')] })
    const other = new VoiceController({ env: synthesisEnv(englishOnly), earcon: () => {} })
    await settle()
    expect(other.getSnapshot().hasHindiVoice).toBe(false)
  })

  it('dispose() stops all I/O, releases its listeners and goes quiet', async () => {
    const events = new EventTarget()
    const { voice, recognizer, synthesizer, log } = setup({ env: connectivityEnv(events) })
    const listener = vi.fn()
    voice.subscribe(listener)
    const heard = voice.listen()
    voice.dispose()
    await expect(heard).resolves.toEqual(ABORTED)
    expect(log).toEqual(['earcon:listen', 'listen', 'stop', 'cancel'])
    listener.mockClear()
    await expect(voice.listen()).resolves.toEqual(ABORTED)
    await voice.speak([say('नमस्ते।')])
    events.dispatchEvent(new Event('offline'))
    synthesizer.voicesChanged(false)
    voice.dispose()
    expect(listener).not.toHaveBeenCalled()
    expect(recognizer.calls).toHaveLength(1)
    expect(log).toHaveLength(4)
    expect(synthesizer.voicesListenerCount).toBe(0)
  })

  it('never rejects, even when injected engines do', async () => {
    const failing: Recognizer = { listen: () => Promise.reject(new Error('boom')), stop: () => {} }
    const synthesizer = new ScriptedSynthesizer([])
    synthesizer.speak = () => Promise.reject(new Error('boom'))
    const voice = new VoiceController({ env: {}, recognizer: failing, synthesizer, earcon: () => {} })
    await expect(voice.listen()).resolves.toEqual({ kind: 'error', error: 'unknown' })
    expect(voice.getSnapshot()).toMatchObject({ status: 'idle', lastError: 'unknown' })
    const speaking = voice.speak([say('नमस्ते।')])
    await settle(SPEECH_TAIL_MS)
    await expect(speaking).resolves.toBeUndefined()
    expect(voice.status).toBe('idle')
  })

  it('over the real engines, turns the microphone off before the first word is spoken', async () => {
    const order: string[] = []
    const made: FakeRecognition[] = []
    class LoggedRecognition extends FakeRecognition {
      constructor() {
        super()
        made.push(this)
      }

      abort(): void {
        super.abort()
        order.push('mic off')
      }
    }
    class LoggedSynthesis extends FakeSynthesis {
      speak(utterance: UtteranceLike): void {
        order.push(`say ${utterance.text}`)
        super.speak(utterance)
      }
    }
    const synth = new LoggedSynthesis({ voices: [fakeVoice('Google हिन्दी')] })
    const voice = new VoiceController({
      env: synthesisEnv(synth, { isSecureContext: true, webkitSpeechRecognition: LoggedRecognition }),
    })
    const heard = voice.listen()
    made[0].result({ alts: ['सविता'] })
    expect(voice.interim).toBe('सविता')
    const speaking = voice.speak([say('सविता देवी। कितनी बचत?')])
    await expect(heard).resolves.toEqual(ABORTED)
    await settle()
    expect(order).toEqual(['mic off', 'say सविता देवी।'])
    await expect(voice.listen()).resolves.toEqual(ABORTED)
    expect(made).toHaveLength(1)
    synth.end()
    await settle()
    expect(order.at(-1)).toBe('say कितनी बचत?')
    synth.end()
    await settle(SPEECH_TAIL_MS)
    await expect(speaking).resolves.toBeUndefined()
    expect(voice.status).toBe('idle')
  })
})

describe('language', () => {
  it('listens and speaks in the chosen language, falling back to English in its own voice', async () => {
    const asked: ListenOptions[] = []
    const recognizer = {
      listen: (options: ListenOptions = {}) => {
        asked.push(options)
        options.onHearing?.(true)
        return Promise.resolve<ListenOutcome>({ kind: 'silence' })
      },
      stop: () => {},
    }
    const said: [string, string | undefined][] = []
    const synthesizer = {
      speak: (text: string, _rate?: number, lang?: string) => {
        said.push([text, lang])
        return Promise.resolve()
      },
      cancel: () => {},
      hasHindiVoice: (lang?: string) => lang === 'ta-IN',
      ready: () => Promise.resolve(),
      onVoicesChanged: () => () => {},
    }
    const voice = new VoiceController({ env: {}, recognizer, synthesizer, earcon: () => {} })
    voice.setLanguage('ta')
    expect(voice.getSnapshot().hasHindiVoice).toBe(true)
    await voice.listen()
    expect(asked[0].lang).toBe('ta-IN')
    expect(voice.getSnapshot().hearing).toBe(false)
    await voice.speak([
      { hi: 'दर्ज हो गया।', en: 'Saved.' },
      { hi: 'यह पंक्ति शब्दकोश में नहीं है', en: 'Not in the dictionary' },
    ])
    expect(said).toEqual([
      ['பதிவு செய்யப்பட்டது.', 'ta-IN'],
      ['Not in the dictionary', 'en-IN'],
    ])
  })
})

describe('speech server', () => {
  it('listens through the server when one is set, even where the browser has no recogniser', () => {
    const env = {
      navigator: { onLine: false, mediaDevices: { getUserMedia: () => Promise.reject(new Error('no mic in tests')) } },
      MediaRecorder: class {},
      fetch: () => Promise.reject(new Error('offline')),
    } as unknown as SpeechEnv
    const voice = new VoiceController({ env, earcon: () => {} })
    expect(voice.getSnapshot().caps).toMatchObject({ recognition: false, online: false })
    voice.setSpeechServer('http://192.168.1.20:8765')
    expect(voice.getSnapshot().caps).toMatchObject({ recognition: true, online: true })
    voice.setSpeechServer('')
    expect(voice.getSnapshot().caps).toMatchObject({ recognition: false, online: false })
  })
})
