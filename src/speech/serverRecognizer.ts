/**
 * Optional: speech recognition on the group's own server (speech-server/ in this repo), for
 * browsers without Web Speech, or where audio must not go to the browser's cloud.
 *
 * Records one utterance with MediaRecorder, ends it after a pause (or a fixed window where Web
 * Audio is missing), and posts the audio to `${url}/transcribe?lang=hi-IN`. The server answers
 * `{ "alternatives": ["…"] }`. Audio goes to that server only and is not kept on the phone.
 */
import type { ListenOutcome, RecognitionError } from '../contracts'
import type { SpeechEnv } from './env'
import { DEFAULT_LISTEN_TIMEOUT_MS, type ListenOptions, type Recognizer } from './recognizer'

interface RecorderLike {
  readonly state: string
  readonly mimeType?: string
  ondataavailable: ((event: { data: Blob }) => void) | null
  onstop: (() => void) | null
  start(): void
  stop(): void
}

interface ServerEnv {
  readonly navigator?: { readonly mediaDevices?: { getUserMedia(c: MediaStreamConstraints): Promise<MediaStream> } }
  readonly MediaRecorder?: new (stream: MediaStream) => RecorderLike
  readonly AudioContext?: typeof AudioContext
  readonly webkitAudioContext?: typeof AudioContext
  readonly fetch?: typeof fetch
}

const FRAME_MS = 50
/** RMS above a quiet room's hum: a voice at arm's length. */
const SPEECH_RMS = 0.02
/** A pause this long after speech ends the utterance. */
const END_PAUSE_MS = 900
/** Time for the microphone to open before silence counts. */
const STARTUP_GRACE_MS = 1500
const MAX_LISTEN_MS = 15_000

/** True when this browser can record audio and post it. */
export function serverRecognitionSupported(env: SpeechEnv = globalThis): boolean {
  const media = env as unknown as ServerEnv
  return Boolean(media.navigator?.mediaDevices && media.MediaRecorder && media.fetch)
}

export function createServerRecognizer(url: string, env: SpeechEnv = globalThis): Recognizer {
  let active: { promise: Promise<ListenOutcome>; abort(): void } | null = null
  return {
    listen(options = {}) {
      if (active) return active.promise
      const session = record(url.replace(/\/+$/, ''), env as unknown as ServerEnv, options)
      active = session
      void session.promise.then(() => {
        if (active === session) active = null
      })
      return session.promise
    },
    stop() {
      active?.abort()
    },
  }
}

const stopTracks = (stream: MediaStream): void => stream.getTracks().forEach((track) => track.stop())
const failure = (error: RecognitionError): ListenOutcome => ({ kind: 'error', error })

function record(base: string, media: ServerEnv, options: ListenOptions): { promise: Promise<ListenOutcome>; abort(): void } {
  let settled = false
  let release = (): void => {}
  let resolve: (outcome: ListenOutcome) => void = () => {}
  const promise = new Promise<ListenOutcome>((r) => {
    resolve = r
  })
  const done = (outcome: ListenOutcome): void => {
    if (settled) return
    settled = true
    release()
    options.onHearing?.(false)
    resolve(outcome)
  }

  void (async () => {
    const devices = media.navigator?.mediaDevices
    const Recorder = media.MediaRecorder
    const post = media.fetch
    if (!devices || !Recorder || !post) return done(failure('unsupported'))
    let stream: MediaStream
    try {
      stream = await devices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    } catch (error) {
      return done(failure((error as { name?: string })?.name === 'NotAllowedError' ? 'not-allowed' : 'audio-capture'))
    }
    if (settled) return stopTracks(stream)

    const chunks: Blob[] = []
    const recorder = new Recorder(stream)
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data)
    }
    const stopped = new Promise<void>((r) => {
      recorder.onstop = () => r()
    })
    const Context = media.AudioContext ?? media.webkitAudioContext
    const context = Context ? new Context() : undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const stopClock = (): void => {
      clearInterval(timer)
      clearTimeout(timer)
    }
    release = () => {
      stopClock()
      if (recorder.state !== 'inactive') recorder.stop()
      stopTracks(stream)
      void context?.close().catch(() => {})
    }

    let sent = false
    const transcribe = async (): Promise<void> => {
      if (sent || settled) return
      sent = true
      stopClock()
      options.onHearing?.(false)
      if (recorder.state !== 'inactive') recorder.stop()
      await stopped
      stopTracks(stream)
      const audio = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' })
      if (audio.size === 0) return done({ kind: 'silence' })
      try {
        const lang = encodeURIComponent(options.lang ?? 'hi-IN')
        const response = await post(`${base}/transcribe?lang=${lang}`, {
          method: 'POST',
          body: audio,
          headers: { 'Content-Type': audio.type },
        })
        if (!response.ok) return done(failure('network'))
        const body = (await response.json()) as { alternatives?: unknown }
        const alternatives = (Array.isArray(body.alternatives) ? body.alternatives : [])
          .filter((a): a is string => typeof a === 'string')
          .map((a) => a.trim())
          .filter(Boolean)
        done(alternatives.length > 0 ? { kind: 'result', alternatives } : { kind: 'silence' })
      } catch {
        done(failure('network'))
      }
    }

    const timeout = options.timeoutMs ?? DEFAULT_LISTEN_TIMEOUT_MS
    if (context) {
      // A pause after speech ends the utterance; no speech at all is silence.
      const analyser = context.createAnalyser()
      analyser.fftSize = 1024
      context.createMediaStreamSource(stream).connect(analyser)
      const samples = new Float32Array(analyser.fftSize)
      const started = Date.now()
      let heard = false
      let loud = false
      let quietSince = started
      timer = setInterval(() => {
        analyser.getFloatTimeDomainData(samples)
        const rms = Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length)
        const now = Date.now()
        if (rms > SPEECH_RMS !== loud) {
          loud = !loud
          options.onHearing?.(loud)
        }
        if (loud) {
          heard = true
          quietSince = now
        }
        if ((heard && now - quietSince > END_PAUSE_MS) || now - started > MAX_LISTEN_MS) void transcribe()
        else if (!heard && now - started > STARTUP_GRACE_MS + timeout) done({ kind: 'silence' })
      }, FRAME_MS)
    } else {
      timer = setTimeout(() => void transcribe(), Math.min(STARTUP_GRACE_MS + timeout, MAX_LISTEN_MS))
    }
    recorder.start()
  })()

  return { promise, abort: () => done(failure('aborted')) }
}
