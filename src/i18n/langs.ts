/** The languages the app offers, in the order the first-launch picker shows them. */
import type { Lang } from '../contracts'

export interface LangInfo {
  code: Lang
  /** Its own name, in its own script. */
  native: string
  english: string
  /** BCP 47 tag for speech and for the lang attribute. */
  locale: string
  /** Main screens, spoken lines, core commands and amounts only; the rest falls back. */
  beta: boolean
  /** What a line with no translation shows: Marathi readers read Hindi, the south reads English. */
  fallback: 'hi' | 'en'
}

export const LANGS: readonly LangInfo[] = [
  { code: 'hi', native: 'हिन्दी', english: 'Hindi', locale: 'hi-IN', beta: false, fallback: 'hi' },
  { code: 'mr', native: 'मराठी', english: 'Marathi', locale: 'mr-IN', beta: true, fallback: 'hi' },
  { code: 'ta', native: 'தமிழ்', english: 'Tamil', locale: 'ta-IN', beta: true, fallback: 'en' },
  { code: 'te', native: 'తెలుగు', english: 'Telugu', locale: 'te-IN', beta: true, fallback: 'en' },
  { code: 'ml', native: 'മലയാളം', english: 'Malayalam', locale: 'ml-IN', beta: true, fallback: 'en' },
  { code: 'en', native: 'English', english: 'English', locale: 'en-IN', beta: false, fallback: 'en' },
]

export const LANG: Readonly<Record<Lang, LangInfo>> = Object.fromEntries(LANGS.map((l) => [l.code, l])) as Record<
  Lang,
  LangInfo
>
