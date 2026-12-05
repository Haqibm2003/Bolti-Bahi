import { describe, expect, it } from 'vitest'
import type { LedgerState } from '../contracts'
import { grading, gradingMonths, latestGradedMonth } from './grading'
import { hold, live, seed, type Plan } from './testLedgers'

const marks = (state: LedgerState, month: string) => grading(state, month).rows.map((r) => [r.id, r.marks, r.max])

describe('monthly grading', () => {
  it('grades the seed month A+: four meetings, full attendance and savings, most interest paid', () => {
    const sheet = grading(seed, '2026-11')
    expect(marks(seed, '2026-11')).toEqual([
      ['meetings', 10, 10],
      ['attendance', 10, 10],
      ['savings', 10, 10],
      ['books', 10, 10],
      ['principal', 30, 30],
      // Meena paid ₹31 of the ₹59 interest charged on her loan; Kamla paid all ₹99.
      ['interest', 24.6, 30],
    ])
    expect(sheet).toMatchObject({ month: '2026-11', meetingsHeld: 4, meetingsScheduled: 4, total: 94.6, band: 'A+' })
    expect(sheet.bandLabel).toEqual({ hi: 'उत्कृष्ट', en: 'Excellent' })
    expect(sheet.rows[5].basis.en).toBe('₹130 of ₹158 interest due was paid')
    expect(sheet.lines.hi.slice(0, 3)).toEqual([
      'मासिक ग्रेडिंग — लक्ष्मी स्वयं सहायता समूह, मधुबनी',
      'नवंबर 2026',
      '1. नियमित बैठक: 4 बैठकें हुईं, 4 ज़रूरी — 10/10',
    ])
    expect(sheet.lines.en).toContain('Total: 94.6/100 — grade A+ (Excellent)')
  })

  it('grades a bad month C: one meeting, two absent, no instalments', () => {
    const plan: Plan = { m11: { present: false }, m12: { present: false } }
    const december = hold(seed, '2026-12-06', plan)
    expect(marks(december, '2026-12')).toEqual([
      ['meetings', 2.5, 10],
      ['attendance', 8.3, 10],
      ['savings', 8.3, 10],
      ['books', 10, 10],
      ['principal', 0, 30],
      ['interest', 0, 30],
    ])
    const sheet = grading(december, '2026-12')
    expect(sheet).toMatchObject({ total: 29.1, band: 'C' })
    // What fell due: Meena's ₹272 overdue from November, plus two weeks of every loan's instalment.
    expect(sheet.rows[4].basis.en).toBe('₹0 of ₹1,120 principal due was paid')
    expect(sheet.rows[5].basis.en).toBe('₹0 of ₹121 interest due was paid')
  })

  it('does not count an open meeting until it is closed', () => {
    const sheet = grading(live, '2026-11')
    expect(sheet.meetingsHeld).toBe(4)
    expect(sheet.rows[3]).toMatchObject({ id: 'books', marks: 0 })
    expect(sheet.notes.at(-1)?.en).toBe('Meeting 5 is still open; it counts once closed.')
  })

  it('gives full repayment marks when nothing was due', () => {
    const debtFree: LedgerState = {
      ...seed,
      group: { ...seed.group, opening: { ...seed.group.opening, balances: {} } },
      meetings: [],
    }
    const month = hold(debtFree, '2026-11-01')
    const sheet = grading(month, '2026-11')
    expect(sheet.rows.slice(4).map((r) => [r.pct, r.basis.en])).toEqual([
      [100, 'No principal was due this month'],
      [100, 'No interest was due this month'],
    ])
  })

  it('counts meetings against the group schedule', () => {
    const monthly: LedgerState = { ...seed, group: { ...seed.group, schedule: 'monthly' } }
    expect(grading(monthly, '2026-11').rows[0]).toMatchObject({ pct: 100, basis: { en: '4 meetings held, 1 due' } })
    const fortnightly: LedgerState = { ...seed, group: { ...seed.group, schedule: 'fortnightly' } }
    expect(grading(fortnightly, '2026-11').meetingsScheduled).toBe(2)
  })

  it('lists the months with meetings, newest first', () => {
    expect(gradingMonths(seed)).toEqual(['2026-11'])
    expect(gradingMonths(hold(seed, '2026-12-06'))).toEqual(['2026-12', '2026-11'])
    expect(gradingMonths({ ...seed, meetings: [] })).toEqual([])
  })

  it('opens on the newest month with a closed meeting', () => {
    expect(latestGradedMonth(seed)).toBe('2026-11')
    expect(latestGradedMonth(hold(seed, '2026-12-06', {}, { open: true }))).toBe('2026-11')
    expect(latestGradedMonth(hold(seed, '2026-12-06'))).toBe('2026-12')
    expect(latestGradedMonth({ ...seed, meetings: [] })).toBeUndefined()
  })
})
