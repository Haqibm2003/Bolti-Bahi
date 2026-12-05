/**
 * Loan interest and instalments, member by member, meeting by meeting.
 *
 * The group sets a monthly rate (e.g. 1% a month), a method and a term:
 *  - reducing: interest on the loan still owed (घटते मूलधन पर);
 *  - flat: interest on the amount lent, until the loan is fully repaid (फ्लैट).
 * Interest accrues by days between meetings (a month = 30 days) and is charged in whole
 * rupees at each meeting. An instalment pays the interest due first, then the principal.
 * The principal falls due evenly over the term: lent ÷ months each month, the "demand"
 * that the monthly grading checks repayments against.
 *
 * Each meeting carries the terms in force when it started, so changing the rate later
 * never rewrites past meetings. Pure and deterministic: no clocks, no I/O.
 */
import type { LedgerState, LoanTerms, Meeting, MemberId } from '../contracts'

/** Books from before interest existed, and groups that charge none. */
export const NO_INTEREST: LoanTerms = { monthlyRate: 0, method: 'reducing', months: 12 }

/** A new group's starting point: 1% a month on the reducing balance, repaid over a year. */
export const DEFAULT_TERMS: LoanTerms = { monthlyRate: 1, method: 'reducing', months: 12 }

export const MAX_MONTHLY_RATE = 5
export const MAX_LOAN_MONTHS = 60
const DAYS_PER_MONTH = 30

export function isValidTerms(t: LoanTerms): boolean {
  return (
    Number.isFinite(t.monthlyRate) &&
    t.monthlyRate >= 0 &&
    t.monthlyRate <= MAX_MONTHLY_RATE &&
    Math.round(t.monthlyRate * 100) === t.monthlyRate * 100 &&
    (t.method === 'reducing' || t.method === 'flat') &&
    Number.isInteger(t.months) &&
    t.months >= 1 &&
    t.months <= MAX_LOAN_MONTHS
  )
}

/** One member's loan at one meeting. Every meeting has a step, with or without her entry. */
export interface LoanStep {
  meetingId: string
  date: string
  /** Interest added at this meeting for the days since the last one. */
  interestCharged: number
  /** Principal that fell due at this meeting (whole rupees). */
  principalDemand: number
  /** What she could pay at this meeting: principal (with any loan given today) + interest due. */
  payable: number
  repayment: number
  /** The instalment split: interest first, then principal. */
  interestPaid: number
  principalPaid: number
  loanGiven: number
  /** After this meeting. */
  principal: number
  interestDue: number
  /** Principal fallen due and not yet paid (overdue), after this meeting. */
  principalDue: number
}

export interface LoanAccount {
  principal: number
  interestDue: number
  principalDue: number
  /** Interest she has paid since the group moved to the app. */
  interestPaid: number
  /** Oldest first, one per meeting. */
  steps: LoanStep[]
}

/** Whole days from one yyyy-mm-dd to another; never negative. */
export function daysBetween(from: string, to: string): number {
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
  return Number.isFinite(days) && days > 0 ? days : 0
}

/** Interest for `days` on `basis` at the monthly rate, in whole rupees. */
export function interestFor(basis: number, terms: LoanTerms, days: number): number {
  return Math.round((basis * terms.monthlyRate * days) / (100 * DAYS_PER_MONTH))
}

/** One member's loan, replayed through every meeting. */
export function loanAccount(state: LedgerState, memberId: MemberId): LoanAccount {
  const opening = state.group.opening.balances[memberId]?.loan ?? 0
  let principal = opening
  // What the current loan started from: the base for flat interest and for the monthly instalment.
  let lent = opening
  let interestDue = 0
  let principalDue = 0
  let interestPaidTotal = 0
  let last = state.group.opening.date
  const steps: LoanStep[] = []
  for (const meeting of state.meetings) {
    const terms = meeting.loanTerms
    const days = daysBetween(last, meeting.date)
    last = meeting.date > last ? meeting.date : last
    const interestCharged = interestFor(terms.method === 'flat' ? lent : principal, terms, days)
    const principalDemand = Math.min(principal - principalDue, Math.round((lent * days) / (terms.months * DAYS_PER_MONTH)))
    interestDue += interestCharged
    principalDue += Math.max(0, principalDemand)
    const entry = entryOf(meeting, memberId)
    const loanGiven = entry?.loanGiven ?? 0
    if (loanGiven > 0) {
      if (principal === 0) lent = 0
      principal += loanGiven
      lent += loanGiven
    }
    const payable = principal + interestDue
    const repayment = entry?.repayment ?? 0
    const interestPaid = Math.min(repayment, interestDue)
    const principalPaid = Math.min(repayment - interestPaid, principal)
    interestDue -= interestPaid
    interestPaidTotal += interestPaid
    principal -= principalPaid
    principalDue = Math.max(0, principalDue - principalPaid)
    if (principal === 0) {
      lent = 0
      principalDue = 0
    }
    principalDue = Math.min(principalDue, principal)
    steps.push({
      meetingId: meeting.id,
      date: meeting.date,
      interestCharged,
      principalDemand: Math.max(0, principalDemand),
      payable,
      repayment,
      interestPaid,
      principalPaid,
      loanGiven,
      principal,
      interestDue,
      principalDue,
    })
  }
  return { principal, interestDue, principalDue, interestPaid: interestPaidTotal, steps }
}

/** Her step at one meeting. */
export function loanStep(state: LedgerState, memberId: MemberId, meetingId: string): LoanStep | undefined {
  return loanAccount(state, memberId).steps.find((s) => s.meetingId === meetingId)
}

function entryOf(meeting: Meeting, memberId: MemberId) {
  return meeting.entries.find((e) => e.memberId === memberId)
}

/** "1% महीना, घटते कर्ज़ पर": the terms in words, for the group screen and reports. */
export function termsText(t: LoanTerms): { hi: string; en: string } {
  if (t.monthlyRate === 0) return { hi: 'कर्ज़ पर ब्याज नहीं', en: 'No interest on loans' }
  const rate = `${t.monthlyRate}%`
  return t.method === 'flat'
    ? { hi: `${rate} महीना, फ्लैट · ${t.months} महीने में वापसी`, en: `${rate} a month, flat · repaid over ${t.months} months` }
    : {
        hi: `${rate} महीना, घटते कर्ज़ पर · ${t.months} महीने में वापसी`,
        en: `${rate} a month on the reducing balance · repaid over ${t.months} months`,
      }
}
