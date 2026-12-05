/**
 * Demo books for the Lakshmi group (SPEC §3): balances carried over from the
 * paper books on 25 Oct 2026, then four weekly meetings replayed through the
 * ledger, so every cash figure (and each next opening cash) comes from the
 * same maths the app uses.
 */
import type { Entry, Group, LedgerState, Member, MemberId } from '../contracts'
import { cashInBox, closeMeeting, putEntry, startMeeting } from './ledger'
import { DEFAULT_TERMS } from './loans'

const USUAL_SAVINGS = 100

const MEMBERS: readonly (readonly [id: MemberId, name: string, nameLatin: string, ...aliases: string[]])[] = [
  ['m01', 'सविता देवी', 'Savita Devi', 'Sabita'],
  ['m02', 'सरिता देवी', 'Sarita Devi'],
  ['m03', 'मीना देवी', 'Meena Devi', 'Mina'],
  ['m04', 'कमला देवी', 'Kamla Devi', 'Kamala'],
  ['m05', 'रेखा देवी', 'Rekha Devi'],
  ['m06', 'गीता देवी', 'Geeta Devi', 'Gita'],
  ['m07', 'सुनीता देवी', 'Sunita Devi'],
  ['m08', 'अनीता देवी', 'Anita Devi'],
  ['m09', 'पुष्पा देवी', 'Pushpa Devi'],
  ['m10', 'राधा देवी', 'Radha Devi'],
  ['m11', 'शांति देवी', 'Shanti Devi', 'Santi'],
  ['m12', 'उषा देवी', 'Usha Devi'],
]

const OPENING_LOANS: Partial<Record<MemberId, number>> = { m03: 7000, m04: 10_800 }

interface PlannedMeeting {
  date: string
  repayments?: Partial<Record<MemberId, number>>
  loans?: Partial<Record<MemberId, number>>
}

/** Everyone attends and saves ₹100 at every meeting; these are the other entries. */
const MEETINGS: readonly PlannedMeeting[] = [
  { date: '2026-11-01', repayments: { m03: 500 } },
  { date: '2026-11-08', repayments: { m03: 500 } },
  { date: '2026-11-15', repayments: { m04: 500 } },
  { date: '2026-11-22', repayments: { m04: 500 }, loans: { m01: 4000 } },
]

function seedGroup(): Group {
  const members = MEMBERS.map(([id, name, nameLatin, ...aliases]): Member => ({ id, name, nameLatin, aliases }))
  return {
    id: 'g-lakshmi',
    name: 'लक्ष्मी स्वयं सहायता समूह',
    nameLatin: 'Lakshmi Swayam Sahayata Samooh',
    village: 'मधुबनी',
    villageLatin: 'Madhubani',
    usualSavings: USUAL_SAVINGS,
    schedule: 'weekly',
    loanTerms: { ...DEFAULT_TERMS },
    members,
    opening: {
      date: '2026-10-25',
      cash: 1400,
      balances: Object.fromEntries(members.map((m) => [m.id, { savings: 1600, loan: OPENING_LOANS[m.id] ?? 0 }])),
    },
  }
}

/** Meetings start at 10:00 IST; entries follow a minute apart and the box is counted at 10:30. */
function seedTime(date: string, minutesAfterStart: number): string {
  return new Date(Date.parse(`${date}T10:00:00+05:30`) + minutesAfterStart * 60_000).toISOString()
}

function replayMeeting(state: LedgerState, plan: PlannedMeeting, index: number): LedgerState {
  const meetingId = `seed-meeting-${index + 1}`
  const entry = (member: Member, order: number): Entry => ({
    id: `${meetingId}-${member.id}`,
    memberId: member.id,
    present: true,
    savings: USUAL_SAVINGS,
    repayment: plan.repayments?.[member.id] ?? 0,
    loanGiven: plan.loans?.[member.id] ?? 0,
    at: seedTime(plan.date, order + 1),
    source: 'seed',
  })
  const recorded = state.group.members.reduce(
    (s, member, order) => putEntry(s, entry(member, order)),
    startMeeting(state, plan.date, meetingId),
  )
  // The treasurer's count matched every week: counted cash = expected cash.
  return closeMeeting(recorded, cashInBox(recorded), false, seedTime(plan.date, 30))
}

/** A fresh copy of the demo ledger on every call; identical every time. */
export function createSeed(): LedgerState {
  return MEETINGS.reduce<LedgerState>(replayMeeting, { version: 1, group: seedGroup(), meetings: [] })
}
