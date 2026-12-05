import { describe, expect, it } from 'vitest'
import type { LedgerState } from '../contracts'
import { bankSummary, type PanchasutraId } from './bankSummary'
import { cashInBox, groupTotals } from './ledger'
import { extra, fifth, gappy, hold, live, seed, uncounted, type Plan } from './testLedgers'

/** Each check's verdict: 'ok', or the English reason it failed. */
const reasons = (state: LedgerState, asOf: string) =>
  Object.fromEntries(bankSummary(state, asOf).checks.map((c) => [c.id, c.ok ? 'ok' : c.reason.en])) as Record<PanchasutraId, string>

describe('bankSummary', () => {
  it('summarises the seed books and passes all five Panchasutra checks', () => {
    const summary = bankSummary(seed, '2026-11-29')
    expect(summary).toMatchObject({
      asOf: '2026-11-29',
      members: 12,
      meetingsHeld: 4,
      period: { from: '2026-11-01', to: '2026-11-22' },
      attendancePct: 100,
      savingsRegularityPct: 100,
      totalSavings: 24_000,
      loansOutstanding: 19_930,
      interestEarned: 130,
      borrowers: 3,
      loansGiven: 4000,
      repaymentsReceived: 2000,
      cashInBox: 4200,
      lentPct: 82,
      passed: 5,
    })
    expect(summary.totalSavings).toBe(groupTotals(seed).savings)
    expect(summary.loansOutstanding).toBe(groupTotals(seed).loans)
    expect(summary.cashInBox).toBe(cashInBox(seed))
    expect(summary.checks.map((c) => [c.id, c.ok, c.title.hi, c.reason.hi])).toEqual([
      ['meetings', true, 'नियमित बैठक', '4 बैठकें समय पर, हाज़िरी 100%'],
      ['savings', true, 'नियमित बचत', 'पूरी बचत (₹100) 100% बार जमा हुई'],
      ['lending', true, 'नियमित आंतरिक लेन-देन', 'समूह का 82% पैसा सदस्यों को कर्ज़ में दिया गया है'],
      ['repayment', true, 'समय पर कर्ज़ वापसी', 'कोई किस्त बकाया नहीं (3 कर्ज़दार)'],
      ['books', true, 'हिसाब-किताब पूरा', '4 बैठकों की पूरी एंट्री, नकद हिसाब मिला हुआ'],
    ])
    expect(summary.lines.hi).toEqual([
      'बैंक सारांश — लक्ष्मी स्वयं सहायता समूह, मधुबनी',
      '29 नवंबर 2026 तक',
      'सदस्य: 12',
      'बैठकें: 4 (1 नवंबर 2026 से 22 नवंबर 2026)',
      'हाज़िरी: 100%',
      'नियमित बचत: 100%',
      'कुल बचत: ₹24,000',
      'कर्ज़ बाकी: ₹19,930 (3 कर्ज़दार)',
      'नया कर्ज़ दिया: ₹4,000',
      'किस्त वापसी: ₹2,000',
      'ब्याज की कमाई: ₹130',
      'पेटी में: ₹4,200',
      'पंचसूत्र: 5 में से 5 ठीक',
      'नियमित बैठक — ठीक: 4 बैठकें समय पर, हाज़िरी 100%',
      'नियमित बचत — ठीक: पूरी बचत (₹100) 100% बार जमा हुई',
      'नियमित आंतरिक लेन-देन — ठीक: समूह का 82% पैसा सदस्यों को कर्ज़ में दिया गया है',
      'समय पर कर्ज़ वापसी — ठीक: कोई किस्त बकाया नहीं (3 कर्ज़दार)',
      'हिसाब-किताब पूरा — ठीक: 4 बैठकों की पूरी एंट्री, नकद हिसाब मिला हुआ',
    ])
    expect(summary.lines.en).toEqual([
      'Bank summary — Lakshmi Swayam Sahayata Samooh, Madhubani',
      'As of 29 Nov 2026',
      'Members: 12',
      'Meetings held: 4 (1 Nov 2026 to 22 Nov 2026)',
      'Attendance: 100%',
      'Savings regularity: 100%',
      'Total savings: ₹24,000',
      'Loans outstanding: ₹19,930 (3 borrowers)',
      'Loans given: ₹4,000',
      'Repayments received: ₹2,000',
      'Interest earned: ₹130',
      'Cash in box: ₹4,200',
      'Panchasutra: 5 of 5 met',
      'Regular meetings — met: 4 meetings on schedule, 100% attendance',
      'Regular savings — met: Full savings (₹100) paid 100% of the time',
      "Regular inter-loaning — met: 82% of the group's money is lent to members",
      'Timely repayment — met: No instalment overdue (3 borrowers)',
      'Up-to-date books — met: 4 meetings fully recorded, cash matches',
    ])
  })

  it('counts an absent member and a short box', () => {
    const summary = bankSummary(fifth, '2026-11-29')
    expect(summary).toMatchObject({
      meetingsHeld: 5,
      attendancePct: 98,
      totalSavings: 25_100,
      loansOutstanding: 24_439,
      borrowers: 4,
      loansGiven: 9000,
      repaymentsReceived: 2500,
      cashInBox: 700,
      passed: 4,
    })
    expect(summary.totalSavings).toBe(groupTotals(fifth).savings)
    expect(summary.loansOutstanding).toBe(groupTotals(fifth).loans)
    expect(summary.cashInBox).toBe(cashInBox(fifth))
    expect(reasons(fifth, '2026-11-29').books).toBe('Cash was ₹100 short at the last meeting')
    expect(summary.checks[4].reason.hi).toBe('पिछली बैठक में पेटी में ₹100 कम निकले')
  })

  it('flags extra cash and a count that was never recorded', () => {
    expect(bankSummary(extra, '2026-11-29').checks[4].reason).toEqual({
      hi: 'पिछली बैठक में पेटी में ₹200 ज़्यादा निकले',
      en: 'Cash was ₹200 extra at the last meeting',
    })
    expect(bankSummary(uncounted, '2026-11-29').checks[4].reason).toEqual({
      hi: 'पिछली बैठक की नकद गिनती दर्ज नहीं',
      en: "The last meeting's cash count is missing",
    })
  })

  it('reads the books as they stood on an earlier day', () => {
    const summary = bankSummary(seed, '2026-11-10')
    expect(summary).toMatchObject({ meetingsHeld: 2, totalSavings: 21_600, loansOutstanding: 16_831, borrowers: 2, cashInBox: 4800 })
    expect(summary.checks[0].reason).toEqual({ hi: 'अभी केवल 2 बैठकें हुई हैं', en: 'Only 2 meetings so far' })
  })

  it('leaves an open meeting out until it is closed, unless it was left open', () => {
    expect(bankSummary(live, '2026-11-29')).toMatchObject({ meetingsHeld: 4, cashInBox: 4200, passed: 5 })
    expect(bankSummary(live, '2026-12-01').checks[4].reason).toEqual({
      hi: 'बैठक 5 (29 नवंबर 2026) अभी तक बंद नहीं हुई',
      en: 'Meeting 5 (29 Nov 2026) was never closed',
    })
  })

  it('flags irregular meetings', () => {
    expect(reasons(seed, '2026-12-31').meetings).toBe('The last meeting was 39 days ago')
    expect(bankSummary(seed, '2026-12-31').checks[0].reason.hi).toBe('पिछली बैठक 39 दिन पहले हुई थी')
    expect(reasons(hold(seed, '2026-12-20'), '2026-12-20').meetings).toBe('There was a 28-day gap between meetings')
    const thin: Plan = Object.fromEntries(seed.group.members.slice(2).map((m) => [m.id, { present: false }]))
    const sparse = hold(hold(seed, '2026-11-29', thin), '2026-12-06', thin)
    expect(bankSummary(sparse, '2026-12-06').attendancePct).toBe(72)
    expect(reasons(sparse, '2026-12-06').meetings).toBe('Attendance is only 72%')
  })

  it('flags savings below the usual amount', () => {
    const half: Plan = Object.fromEntries(seed.group.members.map((m) => [m.id, { savings: 50 }]))
    const state = hold(hold(seed, '2026-11-29', half), '2026-12-06', half)
    expect(bankSummary(state, '2026-12-06').savingsRegularityPct).toBe(66)
    expect(reasons(state, '2026-12-06').savings).toBe('Full savings (₹100) paid only 66% of the time')
  })

  it('flags money sitting idle in the box', () => {
    const repaid = hold(seed, '2026-11-29', { m04: { repayment: 9922 } })
    expect(bankSummary(repaid, '2026-11-29').lentPct).toBe(39)
    expect(reasons(repaid, '2026-11-29').lending).toBe('Only 39% is lent out; the rest sits in the box')
    const cleared = hold(seed, '2026-11-29', { m01: { repayment: 4009 }, m03: { repayment: 6073 }, m04: { repayment: 9922 } })
    expect(reasons(cleared, '2026-11-29')).toMatchObject({
      lending: 'No member has a loan; all the money sits in the box',
      repayment: 'ok',
    })
    expect(bankSummary(cleared, '2026-11-29').checks[3].reason.en).toBe('No loans outstanding')
  })

  it('flags a borrower with no instalment for four meetings', () => {
    const state = hold(hold(seed, '2026-11-29', { m04: { repayment: 500 } }), '2026-12-06', { m04: { repayment: 500 } })
    expect(reasons(state, '2026-12-06').repayment).toBe('No instalment for 4 or more meetings: Meena Devi')
    expect(bankSummary(state, '2026-12-06').checks[3].reason.hi).toBe('4 या ज़्यादा बैठकों से किस्त नहीं आई: मीना देवी')
  })

  it('flags members missing from a closed meeting', () => {
    expect(bankSummary(gappy, '2026-11-29').checks[4].reason).toEqual({
      hi: 'बैठक 5 में 2 सदस्यों की एंट्री नहीं हुई',
      en: '2 members not recorded in meeting 5',
    })
  })

  it('handles a group with no meetings yet', () => {
    const summary = bankSummary({ ...seed, meetings: [] }, '2026-10-25')
    expect(summary).toMatchObject({ meetingsHeld: 0, period: null, attendancePct: 0, savingsRegularityPct: 0, cashInBox: 1400, passed: 2 })
    expect(reasons({ ...seed, meetings: [] }, '2026-10-25')).toEqual({
      meetings: 'No meetings held yet',
      savings: 'No savings recorded yet',
      lending: 'ok',
      repayment: 'ok',
      books: 'No meetings held yet',
    })
    expect(summary.lines.hi[3]).toBe('बैठकें: 0')
  })
})
