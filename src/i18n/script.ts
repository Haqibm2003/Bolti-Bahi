/**
 * Between Indian scripts. Their Unicode blocks share one layout (from ISCII): a letter's place in
 * its block names the same sound in every script, so क (U+0915), க (U+0B95), క (U+0C15) and
 * ക (U+0D15) all sit at 0x15. Good enough to match a name heard in Tamil against one written in
 * Hindi, and to show a Hindi-written name in Tamil, Telugu or Malayalam letters.
 */
import type { Lang } from '../contracts'

const DEVANAGARI = 0x0900
const BLOCK: Partial<Record<Lang, number>> = { ta: 0x0b80, te: 0x0c00, ml: 0x0d00 }

/** Malayalam chillu letters: a consonant with no vowel, written as one letter. */
const CHILLU: Readonly<Record<string, string>> = { 'ൺ': 'ण्', 'ൻ': 'न्', 'ർ': 'र्', 'ൽ': 'ल्', 'ൾ': 'ळ्', 'ൿ': 'क्' }

/** Bengali to Malayalam letters (and digits), any of the nine scripts, as Devanagari. */
export function toDevanagari(text: string): string {
  return text.replace(/[ঀ-ൿ]/g, (ch) => {
    const chillu = CHILLU[ch]
    if (chillu) return chillu
    const offset = (ch.codePointAt(0) ?? 0) & 0x7f
    // 0x57 is the Tamil and Malayalam au length mark; past 0x6f each script has its own signs.
    if (offset === 0x57 || offset > 0x6f) return ''
    return String.fromCodePoint(DEVANAGARI + offset)
  })
}

const VIRAMA = '्'
const NUKTA = '़'
const CONSONANT = /[क-हक़-य़]/u
const SIGN = /[ऀ-ःऺ-ॏॕ-ॗॢॣ]/u

/** Tamil writes one letter for each row of stops: क ख ग घ are all க. */
const TAMIL_LETTERS: Readonly<Record<string, string>> = {
  'ख': 'க', 'ग': 'க', 'घ': 'க', 'छ': 'ச', 'झ': 'ஜ', 'ठ': 'ட', 'ड': 'ட', 'ढ': 'ட',
  'थ': 'த', 'द': 'த', 'ध': 'த', 'फ': 'ப', 'ब': 'ப', 'भ': 'ப', 'श': 'ஷ', 'ऋ': 'ரு',
  'ऍ': 'எ', 'ऑ': 'ஒ', 'ॅ': 'ெ', 'ॉ': 'ொ', 'ृ': '்ரு', 'ं': 'ம்', 'ँ': 'ம்', 'ः': '',
}

/** Signs a script lacks, by their nearest sound. */
const FIXUPS: Readonly<Record<'te' | 'ml', Readonly<Record<string, string>>>> = {
  te: { 'ऍ': 'ఎ', 'ऑ': 'ఒ', 'ॅ': 'ె', 'ॉ': 'ొ', 'ँ': 'ం', 'ऩ': 'న', 'ऴ': 'ళ' },
  ml: { 'ऍ': 'എ', 'ऑ': 'ഒ', 'ॅ': 'െ', 'ॉ': 'ൊ', 'ँ': 'ം' },
}

/** A word-final consonant in Malayalam is a chillu letter where one exists. */
const ML_FINAL: Readonly<Record<string, string>> = { 'ण': 'ൺ', 'न': 'ൻ', 'र': 'ർ', 'ल': 'ൽ', 'ळ': 'ൾ' }

/**
 * Devanagari text in Tamil, Telugu or Malayalam letters (other languages get it unchanged).
 * A word-final consonant keeps no vowel (सुमन is சுமன், not சுமந), as Hindi says it.
 */
export function fromDevanagari(text: string, lang: Lang): string {
  const base = BLOCK[lang]
  if (base === undefined) return text
  // A name's last long ई is written short, as these scripts spell Hindi names: देवी → தேவி, లక్ష్మి.
  const shortened = text.normalize('NFC').replace(/ी(?=$|[\s,.।])/gu, 'ि')
  const chars = [...shortened.normalize('NFD')].filter((c) => c !== NUKTA)
  let out = ''
  chars.forEach((ch, i) => {
    const next = chars[i + 1]
    const finalConsonant = CONSONANT.test(ch) && (next === undefined || !(SIGN.test(next) || next === VIRAMA || CONSONANT.test(next) || /[ा-ौ]/u.test(next)))
    if (ch === '।' || ch === '॥') {
      out += '.'
      return
    }
    const cp = ch.codePointAt(0) ?? 0
    if (cp < DEVANAGARI || cp > 0x096f) {
      out += ch
      return
    }
    if (lang === 'ml' && finalConsonant && ML_FINAL[ch]) {
      out += ML_FINAL[ch]
      return
    }
    let letter: string
    if (lang === 'ta') {
      const previous = chars[i - 1]
      if (ch === 'न') letter = previous === undefined || /\s/.test(previous) || /[तथदध]/u.test(next ?? '') ? 'ந' : 'ன'
      else letter = TAMIL_LETTERS[ch] ?? String.fromCodePoint(base + (cp - DEVANAGARI))
    } else {
      letter = FIXUPS[lang as 'te' | 'ml'][ch] ?? String.fromCodePoint(base + (cp - DEVANAGARI))
    }
    out += letter
    if (finalConsonant) out += String.fromCodePoint(base + 0x4d)
  })
  return out.normalize('NFC')
}
