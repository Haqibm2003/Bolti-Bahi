import { describe, expect, it } from 'vitest'
import type { Entry, LedgerState } from '../contracts'
import { num, rupees, dateHi, dateEn, weekdayHi } from './format'
import {
  cashInBox,
  closeMeeting,
  expectedCash,
  groupTotals,
  LedgerError,
  memberBalance,
  meetingTotals,
  openMeeting,
  putEntry,
  removeEntry,
  startMeeting,
  unrecordedMembers,
} from './ledger'
import { NO_INTEREST } from './loans'

function state(): LedgerState {
  return {
    version: 1,
    group: {
      id: 'g',
      name: 'समूह',
      nameLatin: 'Group',
      village: 'गाँव',
      villageLatin: 'Village',
      usualSavings: 100,
      schedule: 'weekly',
      loanTerms: { ...NO_INTEREST },
      members: [
        { id: 'a', name: 'सविता देवी', nameLatin: 'Savita Devi', aliases: [] },
        { id: 'b', name: 'मीना देवी', nameLatin: 'Meena Devi', aliases: [] },
      ],
      opening: { date: '2026-10-25', cash: 1000, balances: { a: { savings: 500, loan: 2000 }, b: { savings: 500, loan: 0 } } },
    },
    meetings: [],
  }
}

const entry = (memberId: string, p: Partial<Entry> = {}): Entry => ({
  id: `e-${memberId}`,
  memberId,
  present: true,
  savings: 0,
  repayment: 0,
  loanGiven: 0,
  at: '2026-11-29T10:00:00.000Z',
  source: 'voice',
  ...p,
})

describe('ledger', () => {
  it('runs a meeting end to end', () => {
    let s = startMeeting(state(), '2026-11-29', 'm1')
    expect(openMeeting(s)?.openingCash).toBe(1000)
    expect(unrecordedMembers(s)).toEqual(['a', 'b'])

    s = putEntry(s, entry('a', { savings: 100, repayment: 500 }))
    s = putEntry(s, entry('b', { savings: 100, loanGiven: 300 }))
    const m = openMeeting(s)!
    expect(meetingTotals(m)).toEqual({ savings: 200, repayment: 500, loanGiven: 300, present: 2, absent: 0, recorded: 2 })
    expect(expectedCash(m)).toBe(1400)
    expect(cashInBox(s)).toBe(1400)
    expect(memberBalance(s, 'a')).toEqual({ savings: 600, loan: 1500, interestDue: 0 })
    expect(memberBalance(s, 'b')).toEqual({ savings: 600, loan: 300, interestDue: 0 })
    expect(groupTotals(s)).toEqual({ savings: 1200, loans: 1800, interestDue: 0, interestEarned: 0, cash: 1400, members: 2 })

    s = closeMeeting(s, 1400, false, '2026-11-29T11:00:00.000Z')
    expect(openMeeting(s)).toBeUndefined()
    const next = startMeeting(s, '2026-12-06', 'm2')
    expect(openMeeting(next)?.openingCash).toBe(1400)
    expect(openMeeting(next)?.number).toBe(2)
  })

  it('keeps one entry per member and can remove it', () => {
    let s = startMeeting(state(), '2026-11-29', 'm1')
    s = putEntry(s, entry('a', { savings: 100 }))
    s = putEntry(s, entry('a', { savings: 200 }))
    expect(openMeeting(s)!.entries).toHaveLength(1)
    expect(openMeeting(s)!.entries[0].savings).toBe(200)
    s = removeEntry(s, 'a')
    expect(openMeeting(s)!.entries).toHaveLength(0)
  })

  it('uses counted cash as the next opening cash', () => {
    let s = startMeeting(state(), '2026-11-29', 'm1')
    s = putEntry(s, entry('a', { savings: 100 }))
    s = closeMeeting(s, 900, true, '2026-11-29T11:00:00.000Z')
    expect(startMeeting(s, '2026-12-06', 'm2').meetings[1].openingCash).toBe(900)
  })

  it('rejects bad input', () => {
    expect(() => putEntry(state(), entry('a'))).toThrow(LedgerError)
    const s = startMeeting(state(), '2026-11-29', 'm1')
    expect(() => startMeeting(s, '2026-11-29', 'm2')).toThrow(LedgerError)
    expect(() => putEntry(s, entry('zz'))).toThrow(LedgerError)
    expect(() => putEntry(s, entry('a', { savings: -1 }))).toThrow(LedgerError)
    expect(() => putEntry(s, entry('a', { savings: 1.5 }))).toThrow(LedgerError)
  })
})

describe('format', () => {
  it('groups numbers the Indian way', () => {
    expect(num(0)).toBe('0')
    expect(num(999)).toBe('999')
    expect(num(4200)).toBe('4,200')
    expect(num(100000)).toBe('1,00,000')
    expect(num(12345678)).toBe('1,23,45,678')
    expect(rupees(-200)).toBe('-₹200')
    expect(rupees(2080000)).toBe('₹20,80,000')
  })

  it('formats dates in Hindi and English', () => {
    expect(dateHi('2026-11-29')).toBe('29 नवंबर 2026')
    expect(dateEn('2026-11-29')).toBe('29 Nov 2026')
    expect(weekdayHi('2026-11-29')).toBe('रविवार')
  })
})
