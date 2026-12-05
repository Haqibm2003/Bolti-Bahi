import { describe, expect, it } from 'vitest'
import type { Entry, LedgerState, LoanTerms } from '../contracts'
import { updateGroupInfo } from './group'
import { cashInBox, closeMeeting, groupTotals, memberBalance, putEntry, startMeeting } from './ledger'
import { daysBetween, interestFor, isValidTerms, loanAccount, NO_INTEREST, termsText } from './loans'
import { seed } from './testLedgers'

const ONE_PERCENT: LoanTerms = { monthlyRate: 1, method: 'reducing', months: 10 }

/** One borrower owing ₹10,000 from the paper books on 1 Jan, one saver, ₹2,000 in the box. */
function books(terms: LoanTerms = ONE_PERCENT): LedgerState {
  return {
    version: 1,
    group: {
      id: 'g',
      name: 'समूह',
      nameLatin: 'Group',
      village: '',
      villageLatin: '',
      usualSavings: 100,
      schedule: 'monthly',
      loanTerms: terms,
      members: [
        { id: 'a', name: 'सविता देवी', nameLatin: 'Savita Devi', aliases: [] },
        { id: 'b', name: 'गीता देवी', nameLatin: 'Geeta Devi', aliases: [] },
      ],
      opening: { date: '2027-01-01', cash: 2000, balances: { a: { savings: 0, loan: 10_000 } } },
    },
    meetings: [],
  }
}

/** A closed meeting on `date` where member a pays `repayment` (and may borrow). */
function meet(state: LedgerState, date: string, a: Partial<Entry> = {}): LedgerState {
  const entry = (memberId: string, e: Partial<Entry>): Entry => ({
    id: `${date}-${memberId}`,
    memberId,
    present: true,
    savings: 100,
    repayment: 0,
    loanGiven: 0,
    at: `${date}T05:00:00.000Z`,
    source: 'voice',
    ...e,
  })
  let s = startMeeting(state, date, `meet-${date}`)
  s = putEntry(s, entry('a', a))
  s = putEntry(s, entry('b', {}))
  return closeMeeting(s, cashInBox(s), false, `${date}T06:00:00.000Z`)
}

describe('loan interest', () => {
  it('charges 1% a month on the balance and takes interest out of the instalment first', () => {
    const s = meet(books(), '2027-01-31', { repayment: 1100 })
    const [step] = loanAccount(s, 'a').steps
    expect(step).toMatchObject({ interestCharged: 100, interestPaid: 100, principalPaid: 1000, principal: 9000, interestDue: 0 })
    // Next month the interest is on what is left: ₹9,000 → ₹90.
    const next = loanAccount(meet(s, '2027-03-02', { repayment: 1090 }), 'a').steps[1]
    expect(next).toMatchObject({ interestCharged: 90, principalPaid: 1000, principal: 8000 })
  })

  it('charges flat interest on the amount lent until the loan is cleared', () => {
    const s = meet(meet(books({ ...ONE_PERCENT, method: 'flat' }), '2027-01-31', { repayment: 1100 }), '2027-03-02', { repayment: 1100 })
    expect(loanAccount(s, 'a').steps.map((x) => x.interestCharged)).toEqual([100, 100])
    expect(memberBalance(s, 'a')).toEqual({ savings: 200, loan: 8000, interestDue: 0 })
  })

  it('carries unpaid interest forward without charging interest on it', () => {
    const s = meet(meet(books(), '2027-01-31'), '2027-03-02')
    expect(loanAccount(s, 'a').steps.map((x) => [x.interestCharged, x.interestDue])).toEqual([
      [100, 100],
      [100, 200],
    ])
    expect(memberBalance(s, 'a')).toEqual({ savings: 200, loan: 10_000, interestDue: 200 })
  })

  it('pays interest only when the instalment is small', () => {
    const [step] = loanAccount(meet(books(), '2027-01-31', { repayment: 60 }), 'a').steps
    expect(step).toMatchObject({ interestPaid: 60, principalPaid: 0, principal: 10_000, interestDue: 40 })
  })

  it('accrues by days between meetings, in whole rupees', () => {
    expect(daysBetween('2027-01-01', '2027-01-08')).toBe(7)
    expect(daysBetween('2027-01-08', '2027-01-01')).toBe(0)
    expect(interestFor(10_000, ONE_PERCENT, 7)).toBe(23)
    expect(loanAccount(meet(books(), '2027-01-08'), 'a').steps[0].interestCharged).toBe(23)
  })

  it('starts a new loan the day it is given', () => {
    const lent = meet(books(), '2027-01-31', { repayment: 10_100 })
    expect(memberBalance(lent, 'a')).toEqual({ savings: 100, loan: 0, interestDue: 0 })
    const again = meet(meet(lent, '2027-03-02', { loanGiven: 5000 }), '2027-04-01')
    expect(loanAccount(again, 'a').steps.map((x) => x.interestCharged)).toEqual([100, 0, 50])
  })

  it('lets the payoff include the interest due', () => {
    const s = meet(books(), '2027-01-31', { repayment: 10_100 })
    expect(loanAccount(s, 'a').steps[0]).toMatchObject({ payable: 10_100, principal: 0, interestDue: 0 })
  })

  it('sets a monthly instalment and counts what is left unpaid as overdue', () => {
    // ₹10,000 over 10 months: ₹1,000 principal falls due each month.
    const s = meet(meet(books(), '2027-01-31', { repayment: 600 }), '2027-03-02', { repayment: 1100 })
    expect(loanAccount(s, 'a').steps.map((x) => [x.principalDemand, x.principalPaid, x.principalDue])).toEqual([
      [1000, 500, 500],
      [1000, 1005, 495],
    ])
  })

  it('keeps every rupee: the box and the loans hold what came in, interest included', () => {
    // ₹100 interest on ₹10,000, then ₹94 on the ₹9,400 left.
    const s = meet(meet(books(), '2027-01-31', { repayment: 700 }), '2027-03-02', { repayment: 1500 })
    const t = groupTotals(s)
    expect(t.interestEarned).toBe(194)
    expect(t.cash + t.loans).toBe(2000 + 10_000 + t.savings + t.interestEarned)
  })

  it('keeps past meetings as they were when the rate changes', () => {
    const s = meet(books(), '2027-01-31', { repayment: 1100 })
    const raised = updateGroupInfo(s, { ...s.group, loanTerms: { ...ONE_PERCENT, monthlyRate: 2 } })
    expect(loanAccount(raised, 'a').steps[0]).toEqual(loanAccount(s, 'a').steps[0])
    const next = meet(raised, '2027-03-02')
    expect(next.meetings[1].loanTerms.monthlyRate).toBe(2)
    expect(loanAccount(next, 'a').steps[1].interestCharged).toBe(180)
  })

  it('charges nothing on books kept without interest', () => {
    const s = meet(books(NO_INTEREST), '2027-01-31', { repayment: 1000 })
    expect(memberBalance(s, 'a')).toEqual({ savings: 100, loan: 9000, interestDue: 0 })
  })

  it('gives the seed group a realistic month: Meena falls behind and owes interest', () => {
    expect(memberBalance(seed, 'm03')).toEqual({ savings: 2000, loan: 6031, interestDue: 28 })
    expect(groupTotals(seed)).toMatchObject({ loans: 19_930, interestEarned: 130, interestDue: 28, cash: 4200 })
  })

  it('checks and describes the terms', () => {
    expect(isValidTerms(ONE_PERCENT)).toBe(true)
    expect(isValidTerms({ ...ONE_PERCENT, monthlyRate: 1.5 })).toBe(true)
    expect(isValidTerms({ ...ONE_PERCENT, monthlyRate: 1.555 })).toBe(false)
    expect(isValidTerms({ ...ONE_PERCENT, monthlyRate: 6 })).toBe(false)
    expect(isValidTerms({ ...ONE_PERCENT, monthlyRate: NaN })).toBe(false)
    expect(isValidTerms({ ...ONE_PERCENT, months: 0 })).toBe(false)
    expect(termsText(ONE_PERCENT).hi).toBe('1% महीना, घटते कर्ज़ पर · 10 महीने में वापसी')
    expect(termsText({ ...ONE_PERCENT, method: 'flat' }).en).toBe('1% a month, flat · repaid over 10 months')
    expect(termsText(NO_INTEREST).hi).toBe('कर्ज़ पर ब्याज नहीं')
  })
})
