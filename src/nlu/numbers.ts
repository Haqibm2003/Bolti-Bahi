/** Number grammar (SPEC §4): digits, Hindi and English words, सौ/हज़ार/लाख, and डेढ़ ढाई साढ़े सवा पौने. */
import { MAX_AMOUNT } from '../domain/ledger'
import { tokenize } from './normalize'
import { DIALECT_NUMBERS } from './dialects'
import { INDIC_FRACTIONS, INDIC_NUMBERS } from './indicWords'
import { ENGLISH_ONES, ENGLISH_TENS, FRACTIONS, HINDI_NUMBERS, MULTIPLIERS } from './numberWords'
import { phoneticKey } from './phonetic'

export type NumberWord =
  | { kind: 'value'; value: number; tens?: boolean; ones?: boolean; scale?: number }
  | { kind: 'multiplier'; value: number }
  | { kind: 'fraction'; alone?: number; shift?: number }
  | { kind: 'and' }

export interface NumberSpan {
  value: number
  /** Token index range, end exclusive. */
  start: number
  end: number
}

const BY_SPELLING = new Map<string, NumberWord>()
const BY_KEY = new Map<string, NumberWord>()

/** Words of other languages are found by sound only when their key is long enough not to collide. */
function add(spellings: string, word: NumberWord, minKey = 1): void {
  for (const spelling of spellings.split(' ')) {
    const s = spelling.normalize('NFC')
    if (!BY_SPELLING.has(s)) BY_SPELLING.set(s, word)
    const key = phoneticKey(s)
    if (key.length >= minKey && !BY_KEY.has(key)) BY_KEY.set(key, word)
  }
}

for (const [value, words] of Object.entries(MULTIPLIERS)) add(words, { kind: 'multiplier', value: Number(value) })
for (const { words, ...fraction } of FRACTIONS) add(words, { kind: 'fraction', ...fraction })
HINDI_NUMBERS.forEach((words, value) => add(words, { kind: 'value', value }))
ENGLISH_ONES.forEach((word, value) => add(word, { kind: 'value', value, ones: value >= 1 && value <= 9 }))
ENGLISH_TENS.forEach((word, i) => add(word, { kind: 'value', value: (i + 2) * 10, tens: true }))
BY_SPELLING.set('and', { kind: 'and' })
for (const { words, value, multiplier } of DIALECT_NUMBERS) {
  add(words, multiplier ? { kind: 'multiplier', value } : { kind: 'value', value }, 4)
}
const INDIC_KEY = 4
for (const { words, ...fraction } of INDIC_FRACTIONS) add(words, { kind: 'fraction', ...fraction }, INDIC_KEY)
for (const { words, value, multiplier, ...flags } of INDIC_NUMBERS) {
  add(words, multiplier ? { kind: 'multiplier', value } : { kind: 'value', value, ...flags }, INDIC_KEY)
}

/** An exact spelling such as साठ (60) beats a shared key: सात and साठ sound alike to the key. */
export function exactNumberWord(token: string): NumberWord | undefined {
  if (/^\d+(\.\d+)?$/.test(token)) return { kind: 'value', value: Number(token) }
  return BY_SPELLING.get(token)
}

export function numberWord(token: string): NumberWord | undefined {
  return exactNumberWord(token) ?? BY_KEY.get(phoneticKey(token))
}

type Words = readonly (NumberWord | undefined)[]

interface Group {
  value: number
  /** Size of the last multiplier; 1 when the number had none, which ends the number. */
  magnitude: number
  end: number
}

/** One "coefficient × multiplier" group, e.g. साढ़े तीन + सौ. */
function readGroup(words: Words, start: number): Group | null {
  let i = start
  let value: number | undefined
  let shift = 0
  const first = words[i]
  if (first?.kind === 'fraction') {
    i++
    if (first.alone !== undefined) value = first.alone
    else shift = first.shift ?? 0
  }
  let scale = 1
  const unit = words[i]
  if (value === undefined && unit?.kind === 'value') {
    value = unit.value
    scale = unit.scale ?? 1
    i++
    const ones = words[i]
    if (unit.tens && ones?.kind === 'value' && ones.ones) {
      value += ones.value
      i++
    }
  }
  if (value === undefined && words[i]?.kind !== 'multiplier') return null
  value = (value ?? 1) + shift

  let magnitude = scale
  for (let next = words[i]; next?.kind === 'multiplier' && next.value > magnitude; next = words[++i]) {
    value *= next.value
    magnitude = next.value
  }
  return { value, magnitude, end: i }
}

/** A later group continues the number only when it fits below the last multiplier. */
function readNumber(words: Words, start: number): NumberSpan | null {
  const head = readGroup(words, start)
  if (!head) return null
  let { value, magnitude, end } = head
  while (magnitude > 1) {
    const next = readGroup(words, words[end]?.kind === 'and' ? end + 1 : end)
    if (!next || next.value >= magnitude) break
    value += next.value
    magnitude = next.magnitude
    end = next.end
  }
  return { value, start, end }
}

export function readNumbers(words: Words): NumberSpan[] {
  const spans: NumberSpan[] = []
  for (let i = 0; i < words.length; ) {
    const span = readNumber(words, i)
    if (span && Number.isInteger(span.value) && span.value <= MAX_AMOUNT) spans.push(span)
    i = span ? span.end : i + 1
  }
  return spans
}

export function parseNumbers(tokens: readonly string[]): NumberSpan[] {
  return readNumbers(tokens.map(numberWord))
}

/** The amount in the text, or null unless there is exactly one. */
export function parseAmount(text: string): number | null {
  const spans = parseNumbers(tokenize(text))
  return spans.length === 1 ? spans[0].value : null
}
