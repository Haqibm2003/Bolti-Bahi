/**
 * Practice groups for the CRP dashboard, so it can be tried (and demonstrated) before any real
 * group sends its books. Five groups in November 2026, each built through the same ledger
 * functions the app uses: the Lakshmi seed, a group that has stopped meeting regularly, one whose
 * cash came up short, a monthly group, and one whose closed meeting was edited afterwards.
 * Never stored; the dashboard only shows them.
 */
import type { Entry, LedgerState, Member } from '../contracts'
import { cashInBox, closeMeeting, putEntry, startMeeting } from './ledger'
import { DEFAULT_TERMS } from './loans'
import { createSeed } from './seed'

/** The dashboard's "today" for the practice groups. */
export const SAMPLE_AS_OF = '2026-12-01'

const NAMES: readonly (readonly [string, string])[] = [
  ['सुनीता देवी', 'Sunita Devi'],
  ['कविता देवी', 'Kavita Devi'],
  ['पूनम देवी', 'Poonam Devi'],
  ['ममता देवी', 'Mamta Devi'],
  ['रीना देवी', 'Reena Devi'],
  ['सीमा देवी', 'Seema Devi'],
  ['आशा देवी', 'Asha Devi'],
  ['लीला देवी', 'Leela Devi'],
  ['सरोज देवी', 'Saroj Devi'],
  ['किरण देवी', 'Kiran Devi'],
  ['मंजू देवी', 'Manju Devi'],
  ['बबीता देवी', 'Babita Devi'],
]

interface PlannedMeeting {
  date: string
  /** Member positions (0-based) who did not come. */
  absent?: readonly number[]
  repay?: Readonly<Record<number, number>>
  /** counted − expected at the close (negative = short). */
  difference?: number
}

interface Profile {
  key: string
  name: string
  nameLatin: string
  village: string
  villageLatin: string
  schedule: LedgerState['group']['schedule']
  size: number
  /** Where in the name list this group's members start. */
  offset: number
  openingCash: number
  loans: Readonly<Record<number, number>>
  meetings: readonly PlannedMeeting[]
  /** After it closed, this meeting's entry for `member` was changed to show `repayment`. */
  tamper?: { meeting: number; member: number; repayment: number }
}

const PROFILES: readonly Profile[] = [
  {
    key: 'durga',
    name: 'दुर्गा स्वयं सहायता समूह',
    nameLatin: 'Durga Swayam Sahayata Samooh',
    village: 'सीतापुर',
    villageLatin: 'Sitapur',
    schedule: 'weekly',
    size: 10,
    offset: 0,
    openingCash: 900,
    loans: { 0: 8000, 2: 6000, 5: 5000 },
    meetings: [
      { date: '2026-11-01', absent: [3, 7], repay: { 0: 200 } },
      { date: '2026-11-15', absent: [3, 7, 8] },
    ],
  },
  {
    key: 'saraswati',
    name: 'सरस्वती स्वयं सहायता समूह',
    nameLatin: 'Saraswati Swayam Sahayata Samooh',
    village: 'दरभंगा',
    villageLatin: 'Darbhanga',
    schedule: 'weekly',
    size: 10,
    offset: 3,
    openingCash: 1200,
    loans: { 1: 6000, 4: 4000 },
    meetings: [
      { date: '2026-11-01', repay: { 1: 60, 4: 80 } },
      { date: '2026-11-08', repay: { 1: 60, 4: 80 } },
      { date: '2026-11-22', repay: { 1: 60, 4: 80 }, absent: [6] },
      { date: '2026-11-29', repay: { 1: 60, 4: 80 }, difference: -200 },
    ],
  },
  {
    key: 'ganga',
    name: 'गंगा स्वयं सहायता समूह',
    nameLatin: 'Ganga Swayam Sahayata Samooh',
    village: 'समस्तीपुर',
    villageLatin: 'Samastipur',
    schedule: 'monthly',
    size: 12,
    offset: 6,
    openingCash: 2500,
    loans: { 0: 10_000 },
    meetings: [{ date: '2026-11-28', repay: { 0: 1100 } }],
  },
  {
    key: 'parvati',
    name: 'पार्वती स्वयं सहायता समूह',
    nameLatin: 'Parvati Swayam Sahayata Samooh',
    village: 'सहरसा',
    villageLatin: 'Saharsa',
    schedule: 'weekly',
    size: 10,
    offset: 8,
    openingCash: 1500,
    loans: { 2: 5000 },
    meetings: [
      { date: '2026-11-01', repay: { 2: 150 } },
      { date: '2026-11-08', repay: { 2: 150 } },
      { date: '2026-11-15' },
      { date: '2026-11-22', repay: { 2: 150 } },
    ],
    tamper: { meeting: 3, member: 2, repayment: 150 },
  },
]

function build(p: Profile): LedgerState {
  const members: Member[] = Array.from({ length: p.size }, (_, i) => {
    const [name, nameLatin] = NAMES[(p.offset + i) % NAMES.length]
    return { id: `${p.key}-m${String(i + 1).padStart(2, '0')}`, name, nameLatin, aliases: [] }
  })
  let state: LedgerState = {
    version: 1,
    group: {
      id: `g-sample-${p.key}`,
      name: p.name,
      nameLatin: p.nameLatin,
      village: p.village,
      villageLatin: p.villageLatin,
      usualSavings: 100,
      schedule: p.schedule,
      loanTerms: { ...DEFAULT_TERMS },
      members,
      opening: {
        date: '2026-10-25',
        cash: p.openingCash,
        balances: Object.fromEntries(members.map((m, i) => [m.id, { savings: 1000 + 100 * (i % 4), loan: p.loans[i] ?? 0 }])),
      },
    },
    meetings: [],
  }
  p.meetings.forEach((plan, n) => {
    const id = `${p.key}-meeting-${n + 1}`
    const at = (minutes: number) => new Date(Date.parse(`${plan.date}T10:00:00+05:30`) + minutes * 60_000).toISOString()
    state = startMeeting(state, plan.date, id)
    members.forEach((m, i) => {
      const present = !plan.absent?.includes(i)
      const entry: Entry = {
        id: `${id}-${m.id}`,
        memberId: m.id,
        present,
        savings: present ? 100 : 0,
        repayment: present ? (plan.repay?.[i] ?? 0) : 0,
        loanGiven: 0,
        at: at(i + 1),
        source: 'voice',
      }
      state = putEntry(state, entry)
    })
    const difference = plan.difference ?? 0
    state = closeMeeting(state, cashInBox(state) + difference, difference !== 0, at(30))
  })
  const t = p.tamper
  if (t) {
    const memberId = members[t.member].id
    state = {
      ...state,
      meetings: state.meetings.map((m) =>
        m.number === t.meeting ? { ...m, entries: m.entries.map((e) => (e.memberId === memberId ? { ...e, repayment: t.repayment } : e)) } : m,
      ),
    }
  }
  return state
}

/** A fresh copy of the practice groups, the Lakshmi seed first; identical every time. */
export function sampleGroups(): LedgerState[] {
  return [createSeed(), ...PROFILES.map(build)]
}
