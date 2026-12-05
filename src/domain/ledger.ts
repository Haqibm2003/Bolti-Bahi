/**
 * Pure ledger arithmetic. No I/O, no clocks: callers pass ids and timestamps.
 * Model: cash lives in the group's box; every rupee paid in goes into it. A member's loan is
 * worked out in `loans.ts`: an instalment pays interest first, then principal.
 */
import type { Entry, LedgerState, Meeting, MeetingTotals, MemberBalance, MemberId } from '../contracts'
import { loanAccount } from './loans'
import { sealForClosing } from './seal'

export class LedgerError extends Error {}

export const MAX_AMOUNT = 10_00_000

export function isValidAmount(n: number): boolean {
  return Number.isInteger(n) && n >= 0 && n <= MAX_AMOUNT
}

export function openMeeting(state: LedgerState): Meeting | undefined {
  const last = state.meetings.at(-1)
  return last?.status === 'open' ? last : undefined
}

export function closedMeetings(state: LedgerState): Meeting[] {
  return state.meetings.filter((m) => m.status === 'closed')
}

export function meetingTotals(meeting: Meeting): MeetingTotals {
  const t: MeetingTotals = { savings: 0, repayment: 0, loanGiven: 0, present: 0, absent: 0, recorded: 0 }
  for (const e of meeting.entries) {
    t.savings += e.savings
    t.repayment += e.repayment
    t.loanGiven += e.loanGiven
    t.recorded += 1
    if (e.present) t.present += 1
    else t.absent += 1
  }
  return t
}

/** Cash that should be in the box: opening + savings + repayments − loans given. */
export function expectedCash(meeting: Meeting): number {
  const t = meetingTotals(meeting)
  return meeting.openingCash + t.savings + t.repayment - t.loanGiven
}

/** Cash physically in the box after a closed meeting: what was counted, else what was expected. */
export function closingCash(meeting: Meeting): number {
  return meeting.countedCash ?? expectedCash(meeting)
}

/** Opening cash for the next meeting. */
export function nextOpeningCash(state: LedgerState): number {
  const last = closedMeetings(state).at(-1)
  return last ? closingCash(last) : state.group.opening.cash
}

/** Cash in the box right now, including entries already saved in an open meeting. */
export function cashInBox(state: LedgerState): number {
  const open = openMeeting(state)
  return open ? expectedCash(open) : nextOpeningCash(state)
}

export function memberBalance(state: LedgerState, memberId: MemberId): MemberBalance {
  let savings = state.group.opening.balances[memberId]?.savings ?? 0
  for (const m of state.meetings) savings += entryFor(m, memberId)?.savings ?? 0
  const loan = loanAccount(state, memberId)
  return { savings, loan: loan.principal, interestDue: loan.interestDue }
}

export interface GroupTotals {
  savings: number
  /** Principal out with members. */
  loans: number
  /** Interest charged and not yet paid. */
  interestDue: number
  /** Interest members have paid since the group moved to the app: the group's earnings. */
  interestEarned: number
  cash: number
  members: number
}

export function groupTotals(state: LedgerState): GroupTotals {
  const t: GroupTotals = { savings: 0, loans: 0, interestDue: 0, interestEarned: 0, cash: cashInBox(state), members: 0 }
  for (const m of state.group.members) {
    const loan = loanAccount(state, m.id)
    t.savings += memberBalance(state, m.id).savings
    t.loans += loan.principal
    t.interestDue += loan.interestDue
    t.interestEarned += loan.interestPaid
    t.members += 1
  }
  return t
}

export function entryFor(meeting: Meeting, memberId: MemberId): Entry | undefined {
  return meeting.entries.find((e) => e.memberId === memberId)
}

/** Every entry for one member, oldest first. */
export function memberEntries(state: LedgerState, memberId: MemberId): { meeting: Meeting; entry: Entry }[] {
  const out: { meeting: Meeting; entry: Entry }[] = []
  for (const meeting of state.meetings) {
    const entry = entryFor(meeting, memberId)
    if (entry) out.push({ meeting, entry })
  }
  return out
}

/** Members with no entry yet in the open meeting, in member-list order. */
export function unrecordedMembers(state: LedgerState): MemberId[] {
  const open = openMeeting(state)
  if (!open) return []
  return state.group.members.filter((m) => !entryFor(open, m.id)).map((m) => m.id)
}

export function startMeeting(state: LedgerState, date: string, id: string): LedgerState {
  if (openMeeting(state)) throw new LedgerError('A meeting is already open')
  const meeting: Meeting = {
    id,
    number: state.meetings.length + 1,
    date,
    status: 'open',
    openingCash: nextOpeningCash(state),
    loanTerms: { ...state.group.loanTerms },
    entries: [],
    countedCash: null,
    closedAt: null,
    mismatchAccepted: false,
  }
  return { ...state, meetings: [...state.meetings, meeting] }
}

function withOpenMeeting(state: LedgerState, update: (m: Meeting) => Meeting): LedgerState {
  const open = openMeeting(state)
  if (!open) throw new LedgerError('No meeting is open')
  return { ...state, meetings: state.meetings.map((m) => (m.id === open.id ? update(m) : m)) }
}

/** Insert or replace the member's entry in the open meeting (one entry per member). */
export function putEntry(state: LedgerState, entry: Entry): LedgerState {
  if (!state.group.members.some((m) => m.id === entry.memberId)) {
    throw new LedgerError(`Unknown member ${entry.memberId}`)
  }
  for (const n of [entry.savings, entry.repayment, entry.loanGiven]) {
    if (!isValidAmount(n)) throw new LedgerError(`Invalid amount ${n}`)
  }
  return withOpenMeeting(state, (m) => {
    const others = m.entries.filter((e) => e.memberId !== entry.memberId)
    const existing = m.entries.findIndex((e) => e.memberId === entry.memberId)
    const entries = existing === -1 ? [...others, entry] : m.entries.map((e, i) => (i === existing ? entry : e))
    return { ...m, entries }
  })
}

export function removeEntry(state: LedgerState, memberId: MemberId): LedgerState {
  return withOpenMeeting(state, (m) => ({ ...m, entries: m.entries.filter((e) => e.memberId !== memberId) }))
}

export function closeMeeting(state: LedgerState, countedCash: number, mismatchAccepted: boolean, now: string): LedgerState {
  if (!isValidAmount(countedCash)) throw new LedgerError(`Invalid amount ${countedCash}`)
  return withOpenMeeting(state, (m) => {
    const closed: Meeting = { ...m, status: 'closed', countedCash, closedAt: now, mismatchAccepted }
    return { ...closed, seal: sealForClosing(state, closed) }
  })
}
