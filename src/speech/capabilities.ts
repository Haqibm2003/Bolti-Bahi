import type { Capabilities } from '../contracts'
import { isOnline, isSecure, recognitionCtor, synthesisApi } from './env'
import type { SpeechEnv } from './env'

/** What this browser can do right now; the UI derives its banners from it. */
export function getCapabilities(env: SpeechEnv = globalThis): Capabilities {
  return {
    secureContext: isSecure(env),
    recognition: recognitionCtor(env) !== null,
    synthesis: synthesisApi(env) !== null,
    online: isOnline(env),
  }
}

/** Calls back with the new state on every `online` / `offline` event. Returns the unsubscribe. */
export function onConnectivityChange(callback: (online: boolean) => void, env: SpeechEnv = globalThis): () => void {
  if (!env.addEventListener) return () => {}
  const online = (): void => callback(true)
  const offline = (): void => callback(false)
  env.addEventListener('online', online)
  env.addEventListener('offline', offline)
  return () => {
    env.removeEventListener?.('online', online)
    env.removeEventListener?.('offline', offline)
  }
}
