/**
 * Ledgers for the report tests: the seed plus one more meeting, built with the
 * same ledger functions the app uses. Test support only; the app never imports it.
 */
import type { Entry, LedgerState, MemberId } from '../contracts'
import { cashInBox, closeMeeting, putEntry, startMeeting } from './ledger'
import { createSeed } from './seed'

/** Per-member overrides for one meeting. */
export type Plan = Partial<Record<MemberId, Partial<Pick<Entry, 'present' | 'savings' | 'repayment' | 'loanGiven'>>>>

export interface HoldOptions {
  /** Leave the meeting open. */
  open?: boolean
  /** Members with no entry at all. */
  skip?: readonly MemberId[]
  /** counted − expected at the close (negative = short); any difference is accepted. */
  difference?: number
}

/** One more meeting on `date`: every recorded member is present and saves ₹100 unless `plan` says otherwise. */
export function hold(state: LedgerState, date: string, plan: Plan = {}, options: HoldOptions = {}): LedgerState {
  const id = `t-${date}`
  let s = startMeeting(state, date, id)
  for (const { id: memberId } of state.group.members) {
    if (options.skip?.includes(memberId)) continue
    const p = plan[memberId] ?? {}
    const present = p.present ?? true
    s = putEntry(s, {
      id: `${id}-${memberId}`,
      memberId,
      present,
      savings: p.savings ?? (present ? 100 : 0),
      repayment: p.repayment ?? 0,
      loanGiven: p.loanGiven ?? 0,
      at: `${date}T05:00:00.000Z`,
      source: 'voice',
    })
  }
  if (options.open) return s
  const difference = options.difference ?? 0
  return closeMeeting(s, cashInBox(s) + difference, difference !== 0, `${date}T06:00:00.000Z`)
}

export const seed = createSeed()

/** Meeting 5: Savita repays ₹500, Rekha gets a ₹5,000 loan, Geeta is absent, the box is ₹100 short. */
export const fifth = hold(
  seed,
  '2026-11-29',
  { m01: { repayment: 500 }, m05: { loanGiven: 5000 }, m06: { present: false } },
  { difference: -100 },
)

/** Meeting 5 in progress: only Savita (saved and repaid) and Geeta (absent) recorded so far. */
export const live = hold(
  seed,
  '2026-11-29',
  { m01: { repayment: 500 }, m06: { present: false } },
  { open: true, skip: seed.group.members.map((m) => m.id).filter((id) => id !== 'm01' && id !== 'm06') },
)

/** Meeting 5 closed without entries for Shanti and Usha; Meena and Kamla both repay. */
export const gappy = hold(seed, '2026-11-29', { m03: { repayment: 500 }, m04: { repayment: 500 } }, { skip: ['m11', 'm12'] })

/** Meeting 5 with ₹200 more in the box than expected. */
export const extra = hold(seed, '2026-11-29', {}, { difference: 200 })

/** The seed with meeting 4 closed but its count never recorded. */
export const uncounted: LedgerState = {
  ...seed,
  meetings: seed.meetings.map((m) => (m.number === 4 ? { ...m, countedCash: null } : m)),
}
