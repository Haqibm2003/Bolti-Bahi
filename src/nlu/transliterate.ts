/**
 * Devanagari → simple Latin, the way Hindi is usually typed in Latin script:
 * inherent "a", no long-vowel marks (आ ई ऊ → a i u), anusvara and chandrabindu → "n",
 * nukta letters → their Urdu sounds (क़ q, ज़ z, फ़ f, ड़ d, ढ़ dh), and schwa deletion:
 * the inherent "a" is silent at the end of a word (बचत → bachat) and between a
 * vowel + consonant and a consonant + vowel (कमला → kamla, रुपये → rupye).
 * Anything that is not Devanagari passes through unchanged.
 */

type Phoneme = { kind: 'consonant' | 'vowel' | 'schwa' | 'mark'; latin: string }

const CONSONANTS: Readonly<Record<string, string>> = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n',
  च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n',
  त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm',
  य: 'y', र: 'r', ल: 'l', ळ: 'l', व: 'v',
  श: 'sh', ष: 'sh', स: 's', ह: 'h',
}

/** Consonant + nukta (words are decomposed first, so ज़ arrives as ज + ़). */
const NUKTA_SOUNDS: Readonly<Record<string, string>> = { क: 'q', ख: 'kh', ग: 'g', ज: 'z', ड: 'd', ढ: 'dh', फ: 'f' }

const VOWELS: Readonly<Record<string, string>> = {
  अ: 'a', आ: 'a', इ: 'i', ई: 'i', उ: 'u', ऊ: 'u', ऋ: 'ri', ॠ: 'ri', ऌ: 'li',
  ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऍ: 'e', ऎ: 'e', ऑ: 'o', ऒ: 'o', ॲ: 'a', ॐ: 'om',
}

const MATRAS: Readonly<Record<string, string>> = {
  'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'ृ': 'ri', 'ॄ': 'ri', 'ॢ': 'li', 'ॣ': 'li',
  'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॅ': 'e', 'ॆ': 'e', 'ॉ': 'o', 'ॊ': 'o',
}

/** Anusvara, chandrabindu (also inverted) and visarga. */
const MARKS: Readonly<Record<string, string>> = { 'ं': 'n', 'ँ': 'n', 'ऀ': 'n', 'ः': 'h' }

const NUKTA = '़'
const VIRAMA = '्'
/** Devanagari letters and signs; dandas (।॥) and digits are not part of words. */
const DEVANAGARI_WORD = /[ऀ-ॣॱ-ॿ]+/g
const DEVANAGARI_DIGIT = /[०-९]/g
const ZERO_WIDTH = /[‌‍]/g

export function transliterate(text: string): string {
  return text
    .replace(ZERO_WIDTH, '')
    .replace(DEVANAGARI_WORD, (word) => render(dropSchwas(phonemes(word.normalize('NFD')))))
    .replace(DEVANAGARI_DIGIT, (digit) => String(digit.charCodeAt(0) - 0x966))
}

function phonemes(word: string): Phoneme[] {
  const out: Phoneme[] = []
  for (let i = 0; i < word.length; i++) {
    const ch = word[i]
    const consonant = CONSONANTS[ch]
    if (consonant === undefined) {
      const vowel = VOWELS[ch] ?? MATRAS[ch]
      if (vowel !== undefined) out.push({ kind: 'vowel', latin: vowel })
      else if (MARKS[ch] !== undefined) out.push({ kind: 'mark', latin: MARKS[ch] })
      continue
    }
    const nukta = word[i + 1] === NUKTA
    if (nukta) i++
    out.push({ kind: 'consonant', latin: (nukta && NUKTA_SOUNDS[ch]) || consonant })
    const next = word[i + 1]
    if (next === VIRAMA) {
      i++
    } else if (next !== undefined && MATRAS[next] !== undefined) {
      out.push({ kind: 'vowel', latin: MATRAS[next] })
      i++
    } else {
      out.push({ kind: 'schwa', latin: 'a' })
    }
  }
  return out
}

const isVowel = (p: Phoneme | undefined): boolean => p?.kind === 'vowel' || p?.kind === 'schwa'

function dropSchwas(word: Phoneme[]): Phoneme[] {
  const out = finalSchwaSilent(word) ? word.slice(0, -1) : [...word]
  // Right to left, so each decision sees the deletions already made after it (समझना → samajhna).
  for (let i = out.length - 2; i >= 2; i--) {
    const medial =
      out[i].kind === 'schwa' &&
      out[i - 1].kind === 'consonant' &&
      isVowel(out[i - 2]) &&
      out[i + 1].kind === 'consonant' &&
      isVowel(out[i + 2])
    if (medial) out.splice(i, 1)
  }
  return out
}

/**
 * The final inherent "a" is silent (बचत → bachat) unless it is the word's only vowel
 * (न → na) or follows a cluster ending in y, r, l or v (सत्य → satya, मित्र → mitra).
 */
function finalSchwaSilent(word: readonly Phoneme[]): boolean {
  const n = word.length
  if (n < 2 || word[n - 1].kind !== 'schwa') return false
  if (!word.slice(0, n - 1).some(isVowel)) return false
  const afterCluster = word[n - 3]?.kind === 'consonant'
  return !(afterCluster && 'yrlv'.includes(word[n - 2].latin))
}

function render(word: readonly Phoneme[]): string {
  return word.map((p) => p.latin).join('')
}
