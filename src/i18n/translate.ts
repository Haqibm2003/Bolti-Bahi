/**
 * Every line is written in Hindi with an English caption (a `Say`). Other languages translate the
 * Hindi line through a dictionary keyed by the Hindi text. Keys with {0}, {1} are templates: the
 * gaps hold numbers, names and dates, and are themselves translated where the dictionary knows
 * them, or else (names) written in the language's own letters. A line the dictionary does not
 * know falls back: to Hindi for Marathi readers, to English in the south.
 */
import type { Lang, Say } from '../contracts'
import { LANG } from './langs'
import { fromDevanagari } from './script'
import { DICTIONARIES, type Dictionary } from './dictionaries'

interface Template {
  pattern: RegExp
  target: string
  literal: number
}

interface Compiled {
  exact: Map<string, string>
  templates: Template[]
}

const DEVANAGARI = /[ऀ-ॿ]/u
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function compile(dictionary: Dictionary): Compiled {
  const exact = new Map<string, string>()
  const templates: Template[] = []
  for (const [hi, target] of Object.entries(dictionary)) {
    if (!/\{\d\}/.test(hi)) {
      exact.set(hi.normalize('NFC'), target)
      continue
    }
    const parts = hi.normalize('NFC').split(/\{\d\}/)
    const order = [...hi.matchAll(/\{(\d)\}/g)].map((m) => Number(m[1]))
    // Captures come back in the order the gaps appear; the target names them by number.
    const renumbered = target.replace(/\{(\d)\}/g, (_, n: string) => `{${order.indexOf(Number(n))}}`)
    templates.push({
      pattern: new RegExp(`^${parts.map(escape).join('(.+?)')}$`, 'u'),
      target: renumbered,
      literal: parts.join('').length,
    })
  }
  // The most specific template wins: "बचत {0} रुपये" before "{0} रुपये".
  templates.sort((a, b) => b.literal - a.literal)
  return { exact, templates }
}

const compiled = new Map<Lang, Compiled>()
const cache = new Map<string, string | null>()
const MAX_CACHE = 4000

function dictionaryFor(lang: Lang): Compiled | null {
  const dictionary = DICTIONARIES[lang]
  if (!dictionary) return null
  let c = compiled.get(lang)
  if (!c) {
    c = compile(dictionary)
    compiled.set(lang, c)
  }
  return c
}

/** A gap's text in the target language: translated if known, a name in its letters, else null. */
function fill(capture: string, lang: Lang, d: Compiled): string | null {
  if (!DEVANAGARI.test(capture)) return capture
  const known = find(capture, lang, d)
  if (known !== null) return known
  const short = (text: string) => !/\d/.test(text) && text.trim().split(/\s+/).length <= 4
  // A list of names: "सविता देवी, सरिता देवी, मीना देवी".
  const names = capture.split(/,\s+/u)
  if (names.length > 1 && names.every(short)) return names.map((name) => fill(name, lang, d)).join(', ')
  if (!short(capture)) return null
  return fromDevanagari(capture, lang)
}

function find(text: string, lang: Lang, d: Compiled): string | null {
  const exact = d.exact.get(text)
  if (exact !== undefined) return exact
  for (const t of d.templates) {
    const m = t.pattern.exec(text)
    if (!m) continue
    const gaps = m.slice(1).map((capture) => fill(capture, lang, d))
    if (gaps.some((g) => g === null)) continue
    return t.target.replace(/\{(\d)\}/g, (_, n: string) => gaps[Number(n)] ?? '')
  }
  // A line made of known sentences, or a list of known parts.
  for (const splitter of [/(?<=[।?!:])\s+/u, /,\s+/u]) {
    const pieces = text.split(splitter)
    if (pieces.length < 2) continue
    const done = pieces.map((p) => find(p, lang, d))
    if (done.every((p) => p !== null)) return done.join(splitter.source.startsWith(',') ? ', ' : ' ')
  }
  return null
}

/** The Hindi line in `lang`, or null when the dictionary does not know it. */
export function translate(hi: string, lang: Lang): string | null {
  if (lang === 'hi' || !DEVANAGARI.test(hi)) return hi
  const d = dictionaryFor(lang)
  if (!d) return null
  const key = `${lang}\u0000${hi}`
  const hit = cache.get(key)
  if (hit !== undefined) return hit
  const result = find(hi.normalize('NFC').trim(), lang, d)
  if (cache.size > MAX_CACHE) cache.clear()
  cache.set(key, result)
  return result
}

export interface Shown {
  /** What to show (and speak). */
  text: string
  /** The English caption, or '' when the text is already English. */
  caption: string
  /** The language `text` is in. */
  lang: Lang
}

/** A line as the chosen language shows it. */
export function shown(say: Pick<Say, 'hi' | 'en'>, lang: Lang): Shown {
  const { hi, en } = say
  if (lang === 'hi') return { text: hi, caption: en, lang: 'hi' }
  if (lang === 'en') return en ? { text: en, caption: '', lang: 'en' } : { text: hi, caption: '', lang: 'hi' }
  const text = translate(hi, lang)
  if (text !== null) return { text, caption: text === en ? '' : en, lang }
  if (LANG[lang].fallback === 'hi' || !en) return { text: hi, caption: en, lang: 'hi' }
  return { text: en, caption: '', lang: 'en' }
}

/**
 * A person's or a group's name as shown: as written for Hindi and Marathi, in the language's own
 * script for Tamil, Telugu and Malayalam, in Latin letters for English; the Latin spelling is the caption.
 */
export function shownName(name: Pick<Say, 'hi' | 'en'>, lang: Lang): Shown {
  if (lang === 'hi' || lang === 'mr') return { text: name.hi, caption: name.en, lang }
  if (lang === 'en') return { text: name.en || name.hi, caption: '', lang: name.en ? 'en' : 'hi' }
  return { text: fromDevanagari(name.hi, lang), caption: name.en, lang }
}

/** A line as spoken: its text and the voice (locale) to say it in. */
export function spoken(say: Pick<Say, 'hi' | 'en'>, lang: Lang): { text: string; locale: string } {
  const s = shown(say, lang)
  return { text: s.text, locale: LANG[s.lang].locale }
}
