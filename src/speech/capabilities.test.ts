import { describe, expect, it, vi } from 'vitest'
import { getCapabilities, onConnectivityChange } from './capabilities'
import { connectivityEnv, FakeRecognition, FakeSynthesis, FakeUtterance } from './fakes'

describe('getCapabilities', () => {
  it('reports a browser that can do everything', () => {
    const env = {
      isSecureContext: true,
      navigator: { onLine: true },
      webkitSpeechRecognition: FakeRecognition,
      speechSynthesis: new FakeSynthesis(),
      SpeechSynthesisUtterance: FakeUtterance,
    }
    expect(getCapabilities(env)).toEqual({ secureContext: true, recognition: true, synthesis: true, online: true })
  })

  it('accepts the unprefixed recognition constructor', () => {
    expect(getCapabilities({ SpeechRecognition: FakeRecognition }).recognition).toBe(true)
  })

  it('reports what is missing: plain http, no speech APIs, no network', () => {
    expect(getCapabilities({ isSecureContext: false, navigator: { onLine: false } })).toEqual({
      secureContext: false,
      recognition: false,
      synthesis: false,
      online: false,
    })
  })

  it('needs both speechSynthesis and the utterance constructor to speak', () => {
    expect(getCapabilities({ speechSynthesis: new FakeSynthesis() }).synthesis).toBe(false)
    expect(getCapabilities({ SpeechSynthesisUtterance: FakeUtterance }).synthesis).toBe(false)
  })

  it('assumes secure and online when the environment does not say', () => {
    expect(getCapabilities({})).toMatchObject({ secureContext: true, online: true })
  })

  it('reads the real globals by default', () => {
    expect(() => getCapabilities()).not.toThrow()
  })
})

describe('onConnectivityChange', () => {
  it('reports online and offline events until unsubscribed', () => {
    const events = new EventTarget()
    const callback = vi.fn()
    const unsubscribe = onConnectivityChange(callback, connectivityEnv(events))
    events.dispatchEvent(new Event('offline'))
    events.dispatchEvent(new Event('online'))
    unsubscribe()
    events.dispatchEvent(new Event('offline'))
    expect(callback.mock.calls).toEqual([[false], [true]])
  })

  it('is a harmless no-op where the environment has no events', () => {
    const unsubscribe = onConnectivityChange(vi.fn(), {})
    expect(unsubscribe).not.toThrow()
  })
})
