import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SpeechEnv } from './env'
import { createServerRecognizer, serverRecognitionSupported } from './serverRecognizer'

/** A browser with a microphone and MediaRecorder but no Web Audio, so a listen records a fixed window. */
function fakeEnv(reply: () => Promise<Response>) {
  const track = { stop: vi.fn() }
  const stream = { getTracks: () => [track] } as unknown as MediaStream
  class Recorder {
    state = 'inactive'
    mimeType = 'audio/webm'
    ondataavailable: ((e: { data: Blob }) => void) | null = null
    onstop: (() => void) | null = null
    start() {
      this.state = 'recording'
    }
    stop() {
      this.state = 'inactive'
      this.ondataavailable?.({ data: new Blob(['opus'], { type: 'audio/webm' }) })
      this.onstop?.()
    }
  }
  const fetch = vi.fn((_url: string, _init?: RequestInit) => reply())
  const env = {
    navigator: { mediaDevices: { getUserMedia: vi.fn(async () => stream) } },
    MediaRecorder: Recorder,
    fetch,
  } as unknown as SpeechEnv
  return { env, fetch, track }
}

const json = (body: unknown, ok = true) => Promise.resolve({ ok, json: async () => body } as Response)

describe('server recognizer', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('posts the recorded audio in the chosen language and returns what the server heard', async () => {
    const { env, fetch, track } = fakeEnv(() => json({ alternatives: [' सविता बचत सौ ', '', 'सविता बचत 100'] }))
    expect(serverRecognitionSupported(env)).toBe(true)
    const outcome = createServerRecognizer('http://localhost:8765/', env).listen({ lang: 'ta-IN' })
    await vi.advanceTimersByTimeAsync(8000)
    expect(await outcome).toEqual({ kind: 'result', alternatives: ['सविता बचत सौ', 'सविता बचत 100'] })
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe('http://localhost:8765/transcribe?lang=ta-IN')
    expect(init).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'audio/webm' } })
    expect(track.stop).toHaveBeenCalled()
  })

  it('hears nothing as silence and a failed request as a network error', async () => {
    const quiet = fakeEnv(() => json({ alternatives: [] }))
    const silent = createServerRecognizer('http://a', quiet.env).listen()
    await vi.advanceTimersByTimeAsync(8000)
    expect(await silent).toEqual({ kind: 'silence' })

    const down = fakeEnv(() => Promise.reject(new TypeError('Failed to fetch')))
    const failed = createServerRecognizer('http://a', down.env).listen()
    await vi.advanceTimersByTimeAsync(8000)
    expect(await failed).toEqual({ kind: 'error', error: 'network' })

    const refused = fakeEnv(() => json({}, false))
    const error = createServerRecognizer('http://a', refused.env).listen()
    await vi.advanceTimersByTimeAsync(8000)
    expect(await error).toEqual({ kind: 'error', error: 'network' })
  })

  it('stops on request, posting nothing', async () => {
    const { env, fetch, track } = fakeEnv(() => json({ alternatives: ['x'] }))
    const recognizer = createServerRecognizer('http://a', env)
    const outcome = recognizer.listen()
    await vi.advanceTimersByTimeAsync(100)
    expect(recognizer.listen()).toBe(outcome)
    recognizer.stop()
    expect(await outcome).toEqual({ kind: 'error', error: 'aborted' })
    await vi.advanceTimersByTimeAsync(8000)
    expect(fetch).not.toHaveBeenCalled()
    expect(track.stop).toHaveBeenCalled()
  })

  it('reports a browser that cannot record', async () => {
    const env = { navigator: {} } as unknown as SpeechEnv
    expect(serverRecognitionSupported(env)).toBe(false)
    expect(await createServerRecognizer('http://a', env).listen()).toEqual({ kind: 'error', error: 'unsupported' })
  })
})
