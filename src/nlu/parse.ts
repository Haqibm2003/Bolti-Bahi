/** Turns one heard sentence into an intent (SPEC §4), by fixed rules: same words, same answer, every time. */
import type { Intent, Member, MemberMatch, ParseResult, Question, Slot } from '../contracts'
import { newMemberName } from './addMember'
import { NAME_ENDINGS } from './indicWords'
import { conceptByFuzzyKey, conceptByKey, conceptBySpelling, isVerbDo, isWeakSavings, phraseAt, type Concept } from './lexicon'
import { isName, matchMember, nameScore } from './names'
import { tokenize } from './normalize'
import { exactNumberWord, numberWord, readNumbers, type NumberWord } from './numbers'
import { phoneticKey } from './phonetic'

type Token = { text: string; key: string } & (
  | { kind: 'concept'; concept: Concept }
  | { kind: 'number'; word: NumberWord }
  | { kind: 'name' }
  /** stemKey: the key without a case ending, for a near match on a name ("सविताला"). */
  | { kind: 'word'; stemKey?: string }
)

/** Bhojpuri and Awadhi say a name with a fond ending: "सवितवा" is सविता, "लछमिया" is लछमी. */
const FOND_ENDINGS: readonly (readonly [ending: string, vowel: string])[] = [
  ['वा', 'ा'],
  ['िया', 'ी'],
]

/** "सविताला" → "सविता", "ரேகாவுக்கு" → "ரேகா", "सवितवा" → "सविता": a name without its ending, or null. */
function stemOf(text: string): string | null {
  const long = (ending: string) => text.endsWith(ending) && [...text].length - [...ending].length >= 2
  const ending = NAME_ENDINGS.find(long)
  if (ending) return text.slice(0, -ending.length)
  const fond = FOND_ENDINGS.find(([e]) => long(e))
  return fond ? text.slice(0, -fond[0].length) + fond[1] : null
}

type Item = { kind: 'slot'; slot: Slot; weak: boolean } | { kind: 'amount'; value: number }

/** Exact spellings decide first; only then do sound-alikes, so राधा is never रद्द and साठ is never सात. */
function classify(text: string, key: string, previousKey: string | undefined, members: Member[]): Token {
  const base = { text, key }
  if (isVerbDo(key, previousKey)) return { ...base, kind: 'concept', concept: 'filler' }
  const exactConcept = conceptBySpelling(text)
  if (exactConcept) return { ...base, kind: 'concept', concept: exactConcept }
  const exactNumber = exactNumberWord(text)
  if (exactNumber) return { ...base, kind: 'number', word: exactNumber }
  if (isName(text, key, members)) return { ...base, kind: 'name' }
  const stem = stemOf(text)
  const stemKey = stem === null ? undefined : phoneticKey(stem)
  if (stem !== null && stemKey !== undefined && isName(stem, stemKey, members)) return { text: stem, key: stemKey, kind: 'name' }
  const concept = conceptByKey(key)
  if (concept) return { ...base, kind: 'concept', concept }
  const number = numberWord(text)
  if (number) return { ...base, kind: 'number', word: number }
  const fuzzy = conceptByFuzzyKey(key)
  // One typo in a word of n letters scores 1 − 1/n; a name that fits at least as well keeps the word.
  if (fuzzy && nameScore(key, members) < 1 - 1 / key.length) return { ...base, kind: 'concept', concept: fuzzy }
  return stemKey === undefined ? { ...base, kind: 'word' } : { ...base, kind: 'word', stemKey }
}

function read(text: string, members: Member[]): Token[] {
  const texts = tokenize(text)
  const keys = texts.map(phoneticKey)
  const tokens: Token[] = []
  for (let i = 0; i < texts.length; ) {
    const phrase = phraseAt(keys, i)
    if (phrase) {
      const end = i + phrase.length
      tokens.push({ text: texts.slice(i, end).join(' '), key: keys.slice(i, end).join(' '), kind: 'concept', concept: phrase.concept })
      i = end
    } else {
      tokens.push(classify(texts[i], keys[i], keys[i - 1], members))
      i++
    }
  }
  return tokens
}

const isSlot = (concept: Concept): concept is Slot => concept === 'savings' || concept === 'repayment' || concept === 'loan'

/** Money keywords and amounts in spoken order. */
function moneyItems(tokens: Token[]): Item[] {
  const spans = readNumbers(tokens.map((t) => (t.kind === 'number' ? t.word : undefined)))
  const items: Item[] = []
  tokens.forEach((t, i) => {
    const span = spans.find((s) => s.start === i)
    if (span) {
      items.push({ kind: 'amount', value: span.value })
    } else if (t.kind === 'concept' && isSlot(t.concept)) {
      const previous = items.at(-1)
      const weak = isWeakSavings(t.key)
      // "किस्त जमा" and "बचत जमा" are one keyword, not two.
      if (previous?.kind !== 'slot' || (previous.slot !== t.concept && !weak)) {
        items.push({ kind: 'slot', slot: t.concept, weak })
      }
    }
  })
  // "कर्ज़ की किस्त 500" is a repayment.
  const repays = items.some((x) => x.kind === 'slot' && x.slot === 'repayment')
  return repays ? items.filter((x) => x.kind !== 'slot' || x.slot !== 'loan') : items
}

interface Money {
  amounts: Partial<Record<Slot, number>>
  loose: number[]
  missing: Slot[]
}

/** "बचत सौ" (keyword first) is the rule; "सौ जमा पाँच सौ किस्त" (amount first throughout) is the exception. */
function attach(items: Item[]): Money {
  const owner = new Map<number, number>()
  const taken = new Set<number>()
  const slots = items.flatMap((x, i) => (x.kind === 'slot' ? [i] : []))
  const take = (slot: number, amount: number) => {
    if (owner.has(slot) || taken.has(amount) || items[amount]?.kind !== 'amount') return
    owner.set(slot, amount)
    taken.add(amount)
  }
  const amountFirst = items.length === slots.length * 2 && slots.every((i) => i % 2 === 1)
  if (!amountFirst) slots.forEach((i) => take(i, i + 1))
  slots.forEach((i) => take(i, i - 1))

  const money: Money = { amounts: {}, loose: [], missing: [] }
  items.forEach((x, i) => {
    if (x.kind === 'amount') {
      if (!taken.has(i)) money.loose.push(x.value)
      return
    }
    const amount = items[owner.get(i) ?? -1]
    if (amount?.kind === 'amount') money.amounts[x.slot] = amount.value
    else if (!(x.weak && owner.size > 0)) money.missing.push(x.slot)
  })
  money.missing = [...new Set(money.missing)].filter((slot) => money.amounts[slot] === undefined)
  return money
}

/**
 * A question about the whole group (पूछिए), by its words: "कौन नहीं आया", "सबसे ज़्यादा कर्ज़ किसका है",
 * "पेटी में कितने रुपये हैं", "कुल बचत कितनी है". Asked only when no member and no amount is named.
 */
function questionOf(has: (concept: Concept) => boolean): Question | null {
  if (!(has('who') || has('balance') || has('ask') || has('most'))) return null
  if (has('who') && (has('absent') || (has('no') && has('came')))) return 'absent'
  if ((has('who') || has('most') || has('total')) && has('loan')) return 'loans'
  if (has('who') && (has('left') || has('no'))) return 'pending'
  if (has('box')) return 'cash'
  if (has('people')) return 'members'
  if (has('today') || has('meeting')) return 'meeting'
  if (has('total') && has('savings')) return 'savings'
  if (has('total')) return 'summary'
  if (has('ask')) return 'how'
  return null
}

/** Question words carry no command of their own: "पेटी में 3300" is still just an amount. */
const QUESTION_WORDS = new Set<Concept>(['filler', 'who', 'total', 'most', 'box', 'people', 'left', 'today', 'ask'])

function decide(tokens: Token[], members: Member[]): Intent {
  if (tokens.length === 0) return { type: 'unknown' }
  const has = (concept: Concept) => tokens.some((t) => t.kind === 'concept' && t.concept === concept)
  const names = tokens.filter((t) => t.kind === 'name')
  const words = tokens.flatMap((t) => (t.kind !== 'word' ? [] : t.stemKey ? [t, { text: t.text, key: t.stemKey }] : [t]))
  const member: MemberMatch = matchMember(names.length > 0 ? names : words, members)
  const named = member.kind !== 'none'
  const items = moneyItems(tokens)
  const slots = items.flatMap((x) => (x.kind === 'slot' ? [x.slot] : []))
  const spoken = items.flatMap((x) => (x.kind === 'amount' ? [x.value] : []))
  const plain = !named && spoken.length === 0

  if (!named && has('start')) return { type: 'startMeeting' }
  if (!named && has('close')) return { type: 'closeMeeting' }
  if (plain) {
    for (const type of ['undo', 'repeat', 'help', 'cancel'] as const) if (has(type)) return { type }
  }
  const question = plain ? questionOf(has) : null
  if (question) return { type: 'ask', question }
  if (has('absent') || (has('no') && has('came'))) return { type: 'absent', member }
  if (has('balance') && spoken.length === 0) return { type: 'balance', member }

  const meaningful = tokens.filter((t) => t.kind !== 'concept' || !QUESTION_WORDS.has(t.concept)).length
  if (plain && slots.length === 1 && meaningful <= 2) return { type: 'field', field: slots[0] }

  const { amounts, loose, missing } = attach(items)
  if (slots.length > 0 && slots.every((s) => s === 'loan')) {
    return { type: 'loan', member, amount: amounts.loan ?? loose[0] }
  }
  if (slots.length > 0 || (named && spoken.length > 0) || spoken.length > 1) {
    return {
      type: 'entry',
      member,
      ...(amounts.savings !== undefined && { savings: amounts.savings }),
      ...(amounts.repayment !== undefined && { repayment: amounts.repayment }),
      loose,
      missing: missing.filter((s) => s !== 'loan'),
    }
  }
  if (plain && has('replace')) return { type: 'replace' }
  if (plain && has('add')) return { type: 'add' }
  if (plain && has('name') && meaningful <= 2) return { type: 'field', field: 'name' }
  if (plain && meaningful <= 3) {
    // A no anywhere wins: "सही नहीं है" must never save money.
    if (has('no')) return { type: 'no' }
    if (has('yes')) return { type: 'yes' }
  }
  if (spoken.length === 1) return { type: 'amount', amount: spoken[0] }
  if (named) return { type: 'member', member }
  return { type: 'unknown' }
}

function confidenceOf(intent: Intent): number {
  switch (intent.type) {
    case 'unknown':
      return 0
    case 'entry': {
      const attached = intent.savings !== undefined || intent.repayment !== undefined
      return intent.member.kind === 'matched' && attached ? 0.95 : 0.6
    }
    case 'loan':
      return intent.member.kind === 'matched' && intent.amount !== undefined ? 0.9 : 0.6
    case 'absent':
    case 'balance':
      return intent.member.kind === 'matched' ? 0.9 : 0.6
    case 'member':
      return 0.7
    case 'addMember':
      return intent.name ? 0.9 : 0.6
    case 'ask':
      return 0.85
    case 'amount':
    case 'field':
    case 'replace':
    case 'add':
      return 0.8
    default:
      return 0.9
  }
}

export function parseUtterance(text: string, members: Member[]): ParseResult {
  const joining = newMemberName(text)
  const intent: Intent = joining !== null ? { type: 'addMember', name: joining } : decide(read(text, members), members)
  return { text, intent, confidence: confidenceOf(intent) }
}

/** The recogniser offers several hearings; the one that makes most sense wins, ties keep its order. */
export function parseBest(alternatives: string[], members: Member[]): ParseResult {
  const results = alternatives.map((text) => parseUtterance(text, members))
  return results.reduce((best, r) => (r.confidence > best.confidence ? r : best), results[0] ?? parseUtterance('', members))
}
