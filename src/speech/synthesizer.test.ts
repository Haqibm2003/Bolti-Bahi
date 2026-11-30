import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SpeechEnv, VoiceLike } from './env'
import { FakeSynthesis, FakeUtterance, fakeVoice, synthesisEnv } from './fakes'
import type { FakeSynthesisOptions } from './fakes'
import { createSynthesizer, pickHindiVoice, splitSentences } from './synthesizer'

const google = fakeVoice('Google हिन्दी', 'hi-IN', { localService: false })
const swara = fakeVoice('Microsoft Swara Online (Natural) - Hindi (India)', 'hi-IN', { localService: false })
const kalpana = fakeVoice('Microsoft Kalpana - Hindi (India)')
const hemant = fakeVoice('Microsoft Hemant - Hindi (India)')
const lekha = fakeVoice('Lekha')
const androidHindi = fakeVoice('hi-in-x-hia-local')
const indianEnglish = fakeVoice('Google English (India)', 'en-IN', { localService: false })
const samantha = fakeVoice('Samantha', 'en-US')

/** A line far longer than Chrome speaks reliably in one utterance. */
const LONG_LINE = `${Array.from({ length: 30 }, (_, i) => `सदस्य ${i + 1} की बचत सौ`).join(', ')}।`

/** Lets pending promise callbacks run (real timers only). */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

async function isPending(promise: Promise<unknown>): Promise<boolean> {
  const marker = Symbol('pending')
  return (await Promise.race([promise, Promise.resolve(marker)])) === marker
}

describe('pickHindiVoice', () => {
  it('ignores voices that are not Hindi', () => {
    expect(pickHindiVoice([indianEnglish, samantha])).toBeNull()
    expect(pickHindiVoice([])).toBeNull()
  })

  it('takes any Hindi voice over a well-known non-Hindi one', () => {
    expect(pickHindiVoice([indianEnglish, androidHindi])).toBe(androidHindi)
  })

  it('accepts hi, hi-IN and hi_IN language tags, preferring India', () => {
    const bare = fakeVoice('हिन्दी', 'hi')
    const underscored = fakeVoice('हिन्दी भारत', 'hi_IN')
    expect(pickHindiVoice([bare])).toBe(bare)
    expect(pickHindiVoice([bare, underscored])).toBe(underscored)
    expect(pickHindiVoice([fakeVoice('Magyar', 'hu-HU')])).toBeNull()
  })

  it('prefers Google, then Microsoft Swara, Kalpana, Hemant, then Lekha', () => {
    const ranked = [google, swara, kalpana, hemant, lekha]
    ranked.forEach((expected, i) => {
      expect(pickHindiVoice([androidHindi, ...ranked.slice(i).reverse()])).toBe(expected)
    })
  })

  it('breaks ties with the platform default voice', () => {
    const platformDefault = fakeVoice('हिन्दी भारत', 'hi-IN', { default: true })
    expect(pickHindiVoice([fakeVoice('हिन्दी'), platformDefault])).toBe(platformDefault)
  })

  it('prefers on-device voices when asked to (offline)', () => {
    expect(pickHindiVoice([google, kalpana])).toBe(google)
    expect(pickHindiVoice([google, kalpana], true)).toBe(kalpana)
  })
})

describe('splitSentences', () => {
  it('returns each sentence with its punctuation, which carries the question tone', () => {
    expect(splitSentences('सविता देवी। बचत 100 रुपये, किस्त 500 रुपये, कर्ज़ बाकी 3,500। सही है?')).toEqual([
      'सविता देवी।',
      'बचत 100 रुपये, किस्त 500 रुपये, कर्ज़ बाकी 3,500।',
      'सही है?',
    ])
    expect(splitSentences('Saved. Next name! वाह॥ ठीक')).toEqual(['Saved.', 'Next name!', 'वाह॥', 'ठीक'])
  })

  it('does not break at a decimal point', () => {
    expect(splitSentences('डेढ़ यानी 1.5 गुना। ठीक?')).toEqual(['डेढ़ यानी 1.5 गुना।', 'ठीक?'])
  })

  it('collapses whitespace and drops pieces with nothing to say', () => {
    expect(splitSentences('  सही\n  है ?  ।  । — ')).toEqual(['सही है ?'])
    expect(splitSentences(' ।?. ')).toEqual([])
    expect(splitSentences('')).toEqual([])
  })

  it('chunks a long sentence at clause marks, else at spaces, else anywhere', () => {
    expect(splitSentences('एक दो तीन, चार पाँच छह, सात आठ।', 12)).toEqual(['एक दो तीन,', 'चार पाँच छह,', 'सात आठ।'])
    expect(splitSentences('सविता बचत सौ किस्त पाँच सौ', 12)).toEqual(['सविता बचत सौ', 'किस्त पाँच', 'सौ'])
    expect(splitSentences('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij'])
  })

  it('keeps every chunk of a very long line short enough for Chrome, losing nothing', () => {
    const chunks = splitSentences(LONG_LINE)
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.every((chunk) => chunk.length <= 160)).toBe(true)
    expect(chunks.join(' ')).toBe(LONG_LINE)
  })
})

describe('createSynthesizer', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  function setup(options: FakeSynthesisOptions = { voices: [google] }, extra: SpeechEnv = {}) {
    const synth = new FakeSynthesis(options)
    return { synth, synthesizer: createSynthesizer(synthesisEnv(synth, extra)) }
  }

  it('speaks one hi-IN utterance per sentence, in order, resolving after the last', async () => {
    const { synth, synthesizer } = setup()
    const done = synthesizer.speak('सविता देवी। कितनी बचत?', 0.9)
    await flush()
    expect(synth.texts).toEqual(['सविता देवी।'])
    expect(synth.spoken[0]).toMatchObject({ lang: 'hi-IN', voice: google, rate: 0.9 })
    synth.end()
    await flush()
    expect(synth.texts).toEqual(['सविता देवी।', 'कितनी बचत?'])
    expect(await isPending(done)).toBe(true)
    synth.end()
    await expect(done).resolves.toBeUndefined()
  })

  it('resolves at once, saying nothing, when there is no Hindi voice', async () => {
    const { synth, synthesizer } = setup({ voices: [samantha, indianEnglish] })
    expect(synthesizer.hasHindiVoice()).toBe(false)
    await expect(synthesizer.speak('नमस्ते।')).resolves.toBeUndefined()
    expect(synth.spoken).toEqual([])
  })

  it('does nothing, without throwing, when the browser has no speech synthesis', async () => {
    const synthesizer = createSynthesizer({})
    expect(synthesizer.hasHindiVoice()).toBe(false)
    await expect(synthesizer.ready()).resolves.toBeUndefined()
    await expect(synthesizer.speak('नमस्ते।')).resolves.toBeUndefined()
    expect(() => synthesizer.cancel()).not.toThrow()
    expect(synthesizer.onVoicesChanged(() => {})).not.toThrow()
  })

  it('waits for voiceschanged while the voice list is still empty (Chrome)', async () => {
    const { synth, synthesizer } = setup({ voices: [] })
    expect(synthesizer.hasHindiVoice()).toBe(false)
    const done = synthesizer.speak('नमस्ते।')
    await flush()
    expect(synth.spoken).toEqual([])
    synth.loadVoices([samantha, kalpana])
    await flush()
    expect(synth.spoken[0]).toMatchObject({ text: 'नमस्ते।', voice: kalpana })
    expect(synthesizer.hasHindiVoice()).toBe(true)
    expect(synth.voicesListenerCount).toBe(0)
    synth.end()
    await expect(done).resolves.toBeUndefined()
  })

  it('ready() resolves at once when voices are loaded, and gives up waiting after 1.5 s', async () => {
    await expect(setup().synthesizer.ready()).resolves.toBeUndefined()
    vi.useFakeTimers()
    const { synth, synthesizer } = setup({ voices: [] })
    const ready = synthesizer.ready()
    await vi.advanceTimersByTimeAsync(1499)
    expect(await isPending(ready)).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    await expect(ready).resolves.toBeUndefined()
    expect(synth.voicesListenerCount).toBe(0)
    // Settled for good: later calls do not wait again.
    await expect(synthesizer.speak('नमस्ते।')).resolves.toBeUndefined()
    expect(synth.spoken).toEqual([])
  })

  it('lets a newer speak() supersede the one in progress', async () => {
    vi.useFakeTimers()
    const { synth, synthesizer } = setup()
    const first = synthesizer.speak('पहला। दूसरा।')
    await vi.advanceTimersByTimeAsync(0)
    expect(synth.texts).toEqual(['पहला।'])
    const second = synthesizer.speak('नया।')
    await expect(first).resolves.toBeUndefined()
    expect(synth.cancels).toBe(1)
    // Chrome can drop an utterance queued right after cancel(), so the new one waits a moment.
    await vi.advanceTimersByTimeAsync(100)
    expect(synth.texts).toEqual(['पहला।', 'नया।'])
    synth.end()
    await expect(second).resolves.toBeUndefined()
  })

  it('cancel() silences the engine and resolves the pending speak', async () => {
    const { synth, synthesizer } = setup()
    const done = synthesizer.speak('एक। दो।')
    await flush()
    synthesizer.cancel()
    await expect(done).resolves.toBeUndefined()
    expect(synth.cancels).toBe(1)
    expect(synth.texts).toEqual(['एक।'])
  })

  it('says nothing later when cancelled while the voices are still loading', async () => {
    const { synth, synthesizer } = setup({ voices: [] })
    const done = synthesizer.speak('नमस्ते।')
    synthesizer.cancel()
    synth.loadVoices([google])
    await expect(done).resolves.toBeUndefined()
    expect(synth.spoken).toEqual([])
  })

  it('stops at an engine error instead of hanging', async () => {
    const { synth, synthesizer } = setup()
    const done = synthesizer.speak('एक। दो।')
    await flush()
    synth.fail('synthesis-failed')
    await expect(done).resolves.toBeUndefined()
    expect(synth.texts).toEqual(['एक।'])
  })

  it('gives up on an utterance whose end event never comes, and silences it', async () => {
    vi.useFakeTimers()
    const { synth, synthesizer } = setup()
    const done = synthesizer.speak('नमस्ते।')
    await vi.advanceTimersByTimeAsync(3000)
    expect(await isPending(done)).toBe(true)
    await vi.advanceTimersByTimeAsync(30_000)
    await expect(done).resolves.toBeUndefined()
    expect(synth.cancels).toBe(1)
  })

  it('clamps the rate to what engines accept', async () => {
    const { synth, synthesizer } = setup({ voices: [google], autoEnd: true })
    await synthesizer.speak('तेज़।', 9)
    await synthesizer.speak('धीमे।', 0.1)
    await synthesizer.speak('सामान्य।', Number.NaN)
    expect(synth.spoken.map((utterance) => utterance.rate)).toEqual([2, 0.5, 1])
  })

  it('prefers an on-device voice while offline', async () => {
    const { synth, synthesizer } = setup({ voices: [google, kalpana], autoEnd: true }, { navigator: { onLine: false } })
    await synthesizer.speak('नमस्ते।')
    expect(synth.spoken[0].voice).toBe(kalpana)
  })

  it('resumes an engine stuck in the paused state (Chrome quirk)', async () => {
    const { synth, synthesizer } = setup({ voices: [google], autoEnd: true })
    synth.paused = true
    await synthesizer.speak('नमस्ते।')
    expect(synth.resumes).toBe(1)
    expect(synth.texts).toEqual(['नमस्ते।'])
  })

  it('speaks very long text as several utterances Chrome will not cut off', async () => {
    const { synth, synthesizer } = setup({ voices: [google], autoEnd: true })
    await synthesizer.speak(LONG_LINE)
    expect(synth.spoken.length).toBeGreaterThan(1)
    expect(synth.texts.every((text) => text.length <= 160)).toBe(true)
  })

  it('never rejects when the engine throws', async () => {
    class ThrowingSynthesis extends FakeSynthesis {
      speak(): void {
        throw new Error('not-allowed')
      }
    }
    class ThrowingUtterance extends FakeUtterance {
      constructor(text: string) {
        super(text)
        throw new Error('no TTS engine')
      }
    }
    class VoicelessSynthesis extends FakeSynthesis {
      getVoices(): readonly VoiceLike[] {
        throw new Error('busy')
      }
    }
    const throwing = createSynthesizer(synthesisEnv(new ThrowingSynthesis({ voices: [google] })))
    await expect(throwing.speak('नमस्ते।')).resolves.toBeUndefined()
    const noUtterance = createSynthesizer({
      speechSynthesis: new FakeSynthesis({ voices: [google] }),
      SpeechSynthesisUtterance: ThrowingUtterance,
    })
    await expect(noUtterance.speak('नमस्ते।')).resolves.toBeUndefined()
    expect(createSynthesizer(synthesisEnv(new VoicelessSynthesis())).hasHindiVoice()).toBe(false)
  })

  it('reports voice list changes until unsubscribed', () => {
    const { synth, synthesizer } = setup({ voices: [] })
    const listener = vi.fn()
    const unsubscribe = synthesizer.onVoicesChanged(listener)
    synth.loadVoices([google])
    unsubscribe()
    synth.loadVoices([google, kalpana])
    expect(listener).toHaveBeenCalledTimes(1)
  })
})
