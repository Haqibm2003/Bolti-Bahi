/**
 * Spelling-proof keys (SPEC §4): सविता, Savita, Sabita and सबिता all become "sabit",
 * so lookups survive both scripts and the usual spelling variants of romanised Hindi.
 */
import { toDevanagari } from '../i18n/script'
import { transliterate } from './transliterate'

/** How closely a heard word matches a known spelling: 3 same spelling, 2 same key, 1 close, 0 no match. */
export type MatchStrength = 0 | 1 | 2 | 3

/** Aspirates lose their "h": kh gh ch jh th dh ph bh → k g c j t d f b (chh → c too). */
const UNASPIRATED: Readonly<Record<string, string>> = { k: 'k', g: 'g', c: 'c', j: 'j', t: 't', d: 'd', p: 'f', b: 'b' }

/** Key of one Latin word. */
export function latinKey(word: string): string {
  const key = word
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/aa/g, 'a')
    .replace(/ee|ii/g, 'i')
    .replace(/oo|uu/g, 'u')
    .replace(/sh+/g, 's')
    .replace(/([kgcjtdpb])h+/g, (_, consonant: string) => UNASPIRATED[consonant])
    .replace(/w/g, 'v')
    .replace(/v/g, 'b')
    .replace(/z/g, 'j')
    .replace(/q/g, 'k')
    .replace(/([a-z])\1+/g, '$1')
  return key.length > 3 && key.endsWith('a') ? key.slice(0, -1) : key
}

/** Key of any text, Devanagari or Latin; words stay separated by single spaces. */
export function phoneticKey(text: string): string {
  // Tamil, Telugu, Malayalam (any Indian script) → Devanagari first, so one key fits every script.
  return transliterate(toDevanagari(text.normalize('NFC')))
    .split(/\s+/)
    .filter(Boolean)
    .map(latinKey)
    .join(' ')
}

/** Levenshtein distance. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const current = [i]
    for (let j = 1; j <= b.length; j++) {
      const substitution = previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      current.push(Math.min(previous[j] + 1, current[j - 1] + 1, substitution))
    }
    previous = current
  }
  return previous[b.length]
}

/** Normalised edit-distance score: 1 for identical keys, 0 when nothing matches. */
export function similarity(a: string, b: string): number {
  const longer = Math.max(a.length, b.length)
  return longer === 0 ? 1 : 1 - editDistance(a, b) / longer
}
