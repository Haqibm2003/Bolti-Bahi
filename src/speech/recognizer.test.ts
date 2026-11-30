import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RecognitionError } from '../contracts'
import type { SpeechEnv } from './env'
import { FakeRecognition, recognitionClass } from './fakes'
import { createRecognizer, DEFAULT_LISTEN_TIMEOUT_MS } from './recognizer'

function browser(extra: SpeechEnv = {}) {
  const made: FakeRecognition[] = []
  const recognizer = createRecognizer({ isSecureContext: true, webkitSpeechRecognition: recognitionClass(made), ...extra })
  return { recognizer, made, last: (): FakeRecognition => made[made.length - 1] }
}

async function isPending(promise: Promise<unknown>): Promise<boolean> {
  const marker = Symbol('pending')
  return (await Promise.race([promise, Promise.resolve(marker)])) === marker
}

describe('createRecognizer', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('listens for one Hindi utterance with interim results and five alternatives', () => {
    const { recognizer, last } = browser()
    void recognizer.listen()
    expect(last()).toMatchObject({ lang: 'hi-IN', continuous: false, interimResults: true, maxAlternatives: 5, started: true })
  })

  it('resolves the final alternatives, trimmed and deduplicated', async () => {
    const { recognizer, last } = browser()
    const outcome = recognizer.listen()
    last().result({ final: true, alts: [' सविता बचत सौ ', 'सविता  बचत सौ', 'Savita bachat sau', 'SAVITA BACHAT SAU', '  '] })
    last().end()
    await expect(outcome).resolves.toEqual({ kind: 'result', alternatives: ['सविता बचत सौ', 'Savita bachat sau'] })
  })

  it('reports the live transcript only when it changes', () => {
    const onInterim = vi.fn()
    const { recognizer, last } = browser()
    void recognizer.listen({ onInterim })
    last().result({ alts: ['सविता'] })
    last().result({ alts: ['सविता'] })
    last().result({ alts: ['सविता'], final: true }, { alts: [' बचत सौ'] })
    expect(onInterim.mock.calls).toEqual([['सविता'], ['सविता बचत सौ']])
  })

  it('combines alternatives across final segments', async () => {
    const { recognizer, last } = browser()
    const outcome = recognizer.listen()
    last().result({ final: true, alts: ['सविता', 'सरिता'] }, { final: true, alts: [' बचत सौ'] })
    last().end()
    await expect(outcome).resolves.toEqual({ kind: 'result', alternatives: ['सविता बचत सौ', 'सरिता बचत सौ'] })
  })

  it('pairs deeper alternatives with the best guess of a segment that has fewer', async () => {
    const { recognizer, last } = browser()
    const outcome = recognizer.listen()
    last().result({ final: true, alts: ['सविता', 'सरिता', 'सबिता'] }, { final: true, alts: ['बचत सौ', 'बचत सो'] })
    last().end()
    await expect(outcome).resolves.toEqual({
      kind: 'result',
      alternatives: ['सविता बचत सौ', 'सरिता बचत सो', 'सबिता बचत सौ'],
    })
  })

  it('absorbs segments that repeat the text so far (Android cumulative results)', async () => {
    const { recognizer, last } = browser()
    const outcome = recognizer.listen()
    last().result({ final: true, alts: ['सविता'] }, { final: true, alts: ['सविता बचत सौ'] }, { final: true, alts: ['सविता बचत सौ'] })
    last().end()
    await expect(outcome).resolves.toEqual({ kind: 'result', alternatives: ['सविता बचत सौ'] })
  })

  it('treats an end without any result as silence', async () => {
    const { recognizer, last } = browser()
    const outcome = recognizer.listen()
    last().end()
    await expect(outcome).resolves.toEqual({ kind: 'silence' })
  })

  it('falls back to the interim transcript when the engine ends without a final result', async () => {
    const { recognizer, last } = browser()
    const outcome = recognizer.listen()
    last().result({ alts: ['गीता नहीं आई'] })
    last().end()
    await expect(outcome).resolves.toEqual({ kind: 'result', alternatives: ['गीता नहीं आई'] })
  })

  it('resolves silence and aborts the engine when nothing is heard in time', async () => {
    vi.useFakeTimers()
    const { recognizer, last } = browser()
    const outcome = recognizer.listen()
    last().audioStart()
    vi.advanceTimersByTime(DEFAULT_LISTEN_TIMEOUT_MS - 1)
    expect(await isPending(outcome)).toBe(true)
    vi.advanceTimersByTime(1)
    await expect(outcome).resolves.toEqual({ kind: 'silence' })
    expect(last().aborted).toBe(true)
  })

  it('starts the silence window only once the microphone is open', async () => {
    vi.useFakeTimers()
    const { recognizer, last } = browser()
    const outcome = recognizer.listen({ timeoutMs: 1000 })
    vi.advanceTimersByTime(2000) // e.g. the permission prompt is still showing
    expect(await isPending(outcome)).toBe(true)
    last().audioStart()
    vi.advanceTimersByTime(999)
    expect(await isPending(outcome)).toBe(true)
    vi.advanceTimersByTime(1)
    await expect(outcome).resolves.toEqual({ kind: 'silence' })
  })

  it('keeps listening while words arrive, and settles a stalled session with what it heard', async () => {
    vi.useFakeTimers()
    const { recognizer, last } = browser()
    const outcome = recognizer.listen()
    last().audioStart()
    vi.advanceTimersByTime(5000)
    last().result({ alts: ['सविता बचत'] })
    vi.advanceTimersByTime(5000)
    expect(await isPending(outcome)).toBe(true)
    vi.advanceTimersByTime(1000)
    await expect(outcome).resolves.toEqual({ kind: 'result', alternatives: ['सविता बचत'] })
  })

  it('settles soon after a final result even if end never fires', async () => {
    vi.useFakeTimers()
    const { recognizer, last } = browser()
    const outcome = recognizer.listen()
    last().result({ final: true, alts: ['हाँ'] })
    vi.advanceTimersByTime(2000)
    await expect(outcome).resolves.toEqual({ kind: 'result', alternatives: ['हाँ'] })
  })

  it('caps a listen that background chatter keeps alive at 20 s', async () => {
    vi.useFakeTimers()
    const { recognizer, last } = browser()
    const outcome = recognizer.listen()
    for (let second = 4; second <= 16; second += 4) {
      vi.advanceTimersByTime(4000)
      last().result({ alts: [`शोर ${second}`] })
    }
    vi.advanceTimersByTime(3999)
    expect(await isPending(outcome)).toBe(true)
    vi.advanceTimersByTime(1)
    await expect(outcome).resolves.toEqual({ kind: 'result', alternatives: ['शोर 16'] })
  })

  it('treats a no-speech error as silence', async () => {
    const { recognizer, last } = browser()
    const outcome = recognizer.listen()
    last().error('no-speech')
    await expect(outcome).resolves.toEqual({ kind: 'silence' })
  })

  it.each<[string, RecognitionError]>([
    ['not-allowed', 'not-allowed'],
    ['service-not-allowed', 'service-not-allowed'],
    ['network', 'network'],
    ['audio-capture', 'audio-capture'],
    ['language-not-supported', 'language-not-supported'],
    ['aborted', 'aborted'],
    ['bad-grammar', 'unknown'],
    ['phrases-not-supported', 'unknown'],
    ['constructor', 'unknown'],
  ])('maps engine error %s to %s', async (code, error) => {
    const { recognizer, last } = browser()
    const outcome = recognizer.listen()
    last().error(code)
    await expect(outcome).resolves.toEqual({ kind: 'error', error })
  })

  it('settles once when an error is followed by end and late results', async () => {
    const onInterim = vi.fn()
    const { recognizer, last } = browser()
    const outcome = recognizer.listen({ onInterim })
    const engine = last()
    engine.error('network')
    engine.end()
    engine.result({ final: true, alts: ['देर से'] })
    await expect(outcome).resolves.toEqual({ kind: 'error', error: 'network' })
    expect(onInterim).not.toHaveBeenCalled()
  })

  it('keeps a final result when an error arrives after it', async () => {
    const { recognizer, last } = browser()
    const outcome = recognizer.listen()
    last().result({ final: true, alts: ['बचत सौ'] })
    last().error('network')
    await expect(outcome).resolves.toEqual({ kind: 'result', alternatives: ['बचत सौ'] })
  })

  it('stop() aborts at once and ignores the engine afterwards', async () => {
    const onInterim = vi.fn()
    const { recognizer, last } = browser()
    const outcome = recognizer.listen({ onInterim })
    recognizer.stop()
    last().result({ alts: ['देर से'], final: true })
    last().end()
    await expect(outcome).resolves.toEqual({ kind: 'error', error: 'aborted' })
    expect(last().aborted).toBe(true)
    expect(onInterim).not.toHaveBeenCalled()
    recognizer.stop() // idle: a no-op
  })

  it('shares one pending outcome between overlapping listens, then starts afresh', async () => {
    const { recognizer, made } = browser()
    const first = recognizer.listen()
    expect(recognizer.listen()).toBe(first)
    expect(made).toHaveLength(1)
    made[0].end()
    await first
    void recognizer.listen()
    expect(made).toHaveLength(2)
  })

  it('reports unsupported when the browser has no recognition API', async () => {
    await expect(createRecognizer({ isSecureContext: true }).listen()).resolves.toEqual({ kind: 'error', error: 'unsupported' })
  })

  it('reports insecure-context on plain http without touching the microphone', async () => {
    const { recognizer, made } = browser({ isSecureContext: false })
    await expect(recognizer.listen()).resolves.toEqual({ kind: 'error', error: 'insecure-context' })
    expect(made).toHaveLength(0)
  })

  it('prefers the unprefixed SpeechRecognition constructor', () => {
    const standard: FakeRecognition[] = []
    const prefixed: FakeRecognition[] = []
    const recognizer = createRecognizer({
      isSecureContext: true,
      SpeechRecognition: recognitionClass(standard),
      webkitSpeechRecognition: recognitionClass(prefixed),
    })
    void recognizer.listen()
    expect(standard).toHaveLength(1)
    expect(prefixed).toHaveLength(0)
  })

  it('never rejects when the engine throws, and recovers on the next listen', async () => {
    let failing: 'construct' | 'start' | null = 'construct'
    const made: FakeRecognition[] = []
    class Flaky extends FakeRecognition {
      constructor() {
        super()
        if (failing === 'construct') throw new Error('no engine')
        made.push(this)
      }

      start(): void {
        if (failing === 'start') throw new Error('InvalidStateError')
        super.start()
      }
    }
    const recognizer = createRecognizer({ isSecureContext: true, SpeechRecognition: Flaky })
    await expect(recognizer.listen()).resolves.toEqual({ kind: 'error', error: 'unsupported' })
    failing = 'start'
    await expect(recognizer.listen()).resolves.toEqual({ kind: 'error', error: 'unknown' })
    failing = null
    const outcome = recognizer.listen()
    made[made.length - 1].result({ final: true, alts: ['हाँ'] })
    made[made.length - 1].end()
    await expect(outcome).resolves.toEqual({ kind: 'result', alternatives: ['हाँ'] })
  })
})
