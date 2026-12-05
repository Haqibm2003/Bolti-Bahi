import type { AppApi } from '../contracts'

/** Whether the microphone can work right now; if not, the keypad takes over. */
export function voiceBlocked({ voice, settings }: AppApi): boolean {
  const { caps, lastError } = voice
  const refused = lastError === 'not-allowed' || lastError === 'service-not-allowed' || lastError === 'unsupported'
  return settings.forceKeypad || !caps.secureContext || !caps.recognition || !caps.online || refused
}
