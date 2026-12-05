/**
 * Engine test fixtures: the SPEC §3 demo books rebuilt with ledger.ts (so engine tests do
 * not depend on the seed module), a fake parser driven by a phrase table, a deterministic
 * context and a `Session` that feeds inputs through the engine the way the app does.
 */
import type {
  Draft,
  EngineContext,
  EngineInput,
  EngineOutput,
  EngineState,
  Group,
  Intent,
  LedgerState,
  MemberId,
  MemberMatch,
  ParseFn,
  RecognitionError,
  Slot,
  TapAction,
} from '../contracts'
import { cashInBox, closeMeeting, putEntry, startMeeting } from '../domain/ledger'
import { NO_INTEREST } from '../domain/loans'
import { advance, initialEngine } from './engine'

const MEMBERS: readonly [MemberId, string, string, string[]][] = [
  ['m01', 'सविता देवी', 'Savita Devi', ['Sabita']],
  ['m02', 'सरिता देवी', 'Sarita Devi', []],
  ['m03', 'मीना देवी', 'Meena Devi', ['Mina']],
  ['m04', 'कमला देवी', 'Kamla Devi', ['Kamala']],
  ['m05', 'रेखा देवी', 'Rekha Devi', []],
  ['m06', 'गीता देवी', 'Geeta Devi', ['Gita']],
  ['m07', 'सुनीता देवी', 'Sunita Devi', []],
  ['m08', 'अनीता देवी', 'Anita Devi', []],
  ['m09', 'पुष्पा देवी', 'Pushpa Devi', []],
  ['m10', 'राधा देवी', 'Radha Devi', []],
  ['m11', 'शांति देवी', 'Shanti Devi', ['Santi']],
  ['m12', 'उषा देवी', 'Usha Devi', []],
]

/** Four weekly meetings: everyone present saving ₹100, plus these instalments and loans. */
const WEEKS: readonly { date: string; repayments: Record<string, number>; loans: Record<string, number> }[] = [
  { date: '2026-11-01', repayments: { m03: 500 }, loans: {} },
  { date: '2026-11-08', repayments: { m03: 500 }, loans: {} },
  { date: '2026-11-15', repayments: { m04: 500 }, loans: {} },
  { date: '2026-11-22', repayments: { m04: 500 }, loans: { m01: 4000 } },
]

function group(): Group {
  const members = MEMBERS.map(([id, name, nameLatin, aliases]) => ({ id, name, nameLatin, aliases }))
  const loans: Record<string, number> = { m03: 7000, m04: 10_800 }
  return {
    id: 'g-lakshmi',
    name: 'लक्ष्मी स्वयं सहायता समूह',
    nameLatin: 'Lakshmi Swayam Sahayata Samooh',
    village: 'मधुबनी',
    villageLatin: 'Madhubani',
    usualSavings: 100,
    schedule: 'weekly',
    loanTerms: { ...NO_INTEREST },
    members,
    opening: {
      date: '2026-10-25',
      cash: 1400,
      balances: Object.fromEntries(members.map((m) => [m.id, { savings: 1600, loan: loans[m.id] ?? 0 }])),
    },
  }
}

/** Today's books: every member saved ₹2,000; loans Savita 4,000, Meena 6,000, Kamla 9,800; ₹4,200 in the box. */
export function fixtureLedger(): LedgerState {
  return WEEKS.reduce<LedgerState>(
    (books, week, i) => {
      const meetingId = `fx-${i + 1}`
      const at = `${week.date}T05:00:00.000Z`
      const recorded = books.group.members.reduce(
        (state, member) =>
          putEntry(state, {
            id: `${meetingId}-${member.id}`,
            memberId: member.id,
            present: true,
            savings: 100,
            repayment: week.repayments[member.id] ?? 0,
            loanGiven: week.loans[member.id] ?? 0,
            at,
            source: 'seed',
          }),
        startMeeting(books, week.date, meetingId),
      )
      return closeMeeting(recorded, cashInBox(recorded), false, at)
    },
    { version: 1, group: group(), meetings: [] },
  )
}

/* ───────────── intents ───────────── */

export const one = (memberId: MemberId): MemberMatch => ({ kind: 'matched', memberId, heard: memberId, score: 1 })
export const either = (...candidates: MemberId[]): MemberMatch => ({ kind: 'ambiguous', candidates, heard: 'sarvita' })
export const nobody: MemberMatch = { kind: 'none' }

export function entry(
  member: MemberMatch,
  parts: { savings?: number; repayment?: number; loose?: number[]; missing?: Slot[] } = {},
): Intent {
  return { type: 'entry', member, savings: parts.savings, repayment: parts.repayment, loose: parts.loose ?? [], missing: parts.missing ?? [] }
}

export const amount = (value: number): Intent => ({ type: 'amount', amount: value })

/** Utterances used across the engine tests, as the real parser would read them. */
export const PHRASES: Record<string, Intent> = {
  'बैठक शुरू करो': { type: 'startMeeting' },
  'बैठक बंद करो': { type: 'closeMeeting' },
  'ऐसे ही बंद करो': { type: 'closeMeeting' },
  हाँ: { type: 'yes' },
  नहीं: { type: 'no' },
  'पिछला हटाओ': { type: 'undo' },
  'फिर से बोलो': { type: 'repeat' },
  मदद: { type: 'help' },
  'रद्द करो': { type: 'cancel' },
  बदलो: { type: 'replace' },
  जोड़ो: { type: 'add' },
  बचत: { type: 'field', field: 'savings' },
  किस्त: { type: 'field', field: 'repayment' },
  कर्ज़: { type: 'field', field: 'loan' },
  नाम: { type: 'field', field: 'name' },
  सविता: { type: 'member', member: one('m01') },
  सरिता: { type: 'member', member: one('m02') },
  सरविता: { type: 'member', member: either('m01', 'm02') },
  रीना: { type: 'member', member: nobody },
  'सविता बचत सौ किस्त पाँच सौ': entry(one('m01'), { savings: 100, repayment: 500 }),
  'सविता बचत सौ': entry(one('m01'), { savings: 100 }),
  'सविता बचत': entry(one('m01'), { missing: ['savings'] }),
  'सविता किस्त पाँच हज़ार': entry(one('m01'), { repayment: 5000 }),
  'सविता बचत दो हज़ार': entry(one('m01'), { savings: 2000 }),
  'सविता 100': entry(one('m01'), { loose: [100] }),
  'सविता 100 500': entry(one('m01'), { loose: [100, 500] }),
  'सरविता बचत सौ': entry(either('m01', 'm02'), { savings: 100 }),
  'सरिता किस्त पाँच सौ': entry(one('m02'), { repayment: 500 }),
  'बचत सौ': entry(nobody, { savings: 100 }),
  'किस्त चार सौ': entry(nobody, { repayment: 400 }),
  'मीना किस्त पाँच सौ': entry(one('m03'), { repayment: 500 }),
  'कमला किस्त पाँच सौ': entry(one('m04'), { repayment: 500 }),
  'रेखा को पाँच हज़ार का कर्ज़': { type: 'loan', member: one('m05'), amount: 5000 },
  'रेखा को कर्ज़': { type: 'loan', member: one('m05') },
  'पाँच हज़ार का कर्ज़': { type: 'loan', member: nobody, amount: 5000 },
  'गीता नहीं आई': { type: 'absent', member: one('m06') },
  'सविता नहीं आई': { type: 'absent', member: one('m01') },
  'सविता का हिसाब बताओ': { type: 'balance', member: one('m01') },
  'सरिता का हिसाब बताओ': { type: 'balance', member: one('m02') },
  'सरविता का हिसाब': { type: 'balance', member: either('m01', 'm02') },
  'मेरा हिसाब बताओ': { type: 'balance', member: nobody },
  सौ: amount(100),
  'दो सौ': amount(200),
  'चार सौ': amount(400),
  'पाँच सौ': amount(500),
  'सात सौ': amount(700),
  'आठ सौ': amount(800),
  'नौ सौ': amount(900),
  'पंद्रह सौ': amount(1500),
  'बड़बड़': { type: 'unknown' },
}

/** Looks each alternative up in `phrases`; anything else is not understood. */
export function fakeParse(phrases: Record<string, Intent>): ParseFn {
  const table = new Map(Object.entries(phrases))
  return (alternatives) => {
    for (const text of alternatives) {
      const intent = table.get(text)
      if (intent) return { text, intent, confidence: 0.9 }
    }
    return { text: alternatives[0] ?? '', intent: { type: 'unknown' }, confidence: 0 }
  }
}

export const NOW = '2026-11-29T10:00:00.000Z'
export const TODAY = '2026-11-29'

/** Fixed clock and counting ids: "id-1", "id-2", … */
export function fixtureContext(parse: ParseFn): EngineContext {
  let issued = 0
  return { now: NOW, today: TODAY, newId: () => `id-${++issued}`, parse }
}

/* ───────────── session ───────────── */

/** Drives the engine turn by turn, keeping its state and books like the app's store does. */
export class Session {
  engine: EngineState
  ledger: LedgerState
  readonly ctx: EngineContext

  constructor(ledger: LedgerState = fixtureLedger(), phrases: Record<string, Intent> = PHRASES) {
    this.ledger = ledger
    this.engine = initialEngine(ledger)
    this.ctx = fixtureContext(fakeParse(phrases))
  }

  send(input: EngineInput): EngineOutput {
    // `advance` is `step` without its last-resort guard, so a bug fails the test.
    const out = advance(this.engine, this.ledger, input, this.ctx)
    this.engine = out.engine
    this.ledger = out.ledger
    return out
  }

  say(text: string, source: 'voice' | 'text' | 'demo' = 'voice'): EngineOutput {
    return this.send({ kind: 'utterance', alternatives: [text], source })
  }

  /** Several lines in a row; returns the last output. */
  script(...texts: string[]): EngineOutput {
    return texts.reduce<EngineOutput | undefined>((_, text) => this.say(text), undefined) ?? this.silence()
  }

  tap(action: TapAction): EngineOutput {
    return this.send({ kind: 'tap', action })
  }

  silence(): EngineOutput {
    return this.send({ kind: 'silence' })
  }

  keypad(answer: { memberId?: MemberId; amount?: number }): EngineOutput {
    return this.send({ kind: 'keypad', ...answer })
  }

  form(draft: Draft): EngineOutput {
    return this.send({ kind: 'form', draft })
  }

  speechError(error: RecognitionError): EngineOutput {
    return this.send({ kind: 'speechError', error })
  }

  get mode(): EngineState['mode'] {
    return this.engine.mode
  }
}

/** The Hindi lines of an output, in order. */
export const hi = (out: EngineOutput): string[] => out.say.map((line) => line.hi)
