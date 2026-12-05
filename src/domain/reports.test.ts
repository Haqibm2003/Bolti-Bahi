import { describe, expect, it } from 'vitest'
import type { LedgerState } from '../contracts'
import { cashInBox, closingCash, expectedCash, groupTotals, meetingTotals, memberBalance } from './ledger'
import {
  bankSummary,
  cashBook,
  joinLines,
  linesToSay,
  loanLedger,
  meetingTitle,
  minutes,
  passbook,
  savingsLedger,
  shareText,
} from './reports'
import { extra, fifth, gappy, live, seed, uncounted } from './testLedgers'
import { sealCode } from './seal'

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

/** The short seal code of meeting `n`. */
const code = (state: LedgerState, n: number) => sealCode(state.meetings[n - 1].seal ?? '')

describe('minutes', () => {
  it('records a meeting with an absent member, an instalment, a loan and a short count', () => {
    expect(minutes(fifth, 't-2026-11-29')).toEqual({
      hi: [
        'लक्ष्मी स्वयं सहायता समूह, मधुबनी',
        'बैठक 5 — रविवार, 29 नवंबर 2026',
        'हाज़िरी: 11/12। गैरहाज़िर: गीता देवी।',
        'बचत: 11 सदस्यों से कुल ₹1,100।',
        'किस्त: सविता देवी ₹500 (ब्याज ₹9)।',
        'समूह की मंज़ूरी से रेखा देवी को ₹5,000 का कर्ज़ दिया गया।',
        'पेटी: शुरू में ₹4,200, होने चाहिए ₹800, गिने गए ₹700 — ₹100 कम।',
        'अंतर दर्ज करके बैठक बंद की गई।',
        `मुहर: ${code(fifth, 5)}`,
      ],
      en: [
        'Lakshmi Swayam Sahayata Samooh, Madhubani',
        'Meeting 5 — Sunday, 29 Nov 2026',
        'Attendance: 11/12. Absent: Geeta Devi.',
        'Savings: ₹1,100 from 11 members.',
        'Instalments: Savita Devi ₹500 (interest ₹9).',
        "With the group's approval, Rekha Devi was given a loan of ₹5,000.",
        'Cash box: opening ₹4,200, expected ₹800, counted ₹700 — ₹100 short.',
        'Closed with the difference noted.',
        `Seal: ${code(fifth, 5)}`,
      ],
    })
  })

  it('records a seed meeting where the count matched', () => {
    expect(minutes(seed, 'seed-meeting-4')).toEqual({
      hi: [
        'लक्ष्मी स्वयं सहायता समूह, मधुबनी',
        'बैठक 4 — रविवार, 22 नवंबर 2026',
        'हाज़िरी: 12/12। सभी हाज़िर।',
        'बचत: 12 सदस्यों से कुल ₹1,200।',
        'किस्त: कमला देवी ₹500 (ब्याज ₹24)।',
        'समूह की मंज़ूरी से सविता देवी को ₹4,000 का कर्ज़ दिया गया।',
        'पेटी: शुरू में ₹6,500, होने चाहिए ₹4,200, गिने गए ₹4,200 — हिसाब मिल गया।',
        `मुहर: ${code(seed, 4)}`,
      ],
      en: [
        'Lakshmi Swayam Sahayata Samooh, Madhubani',
        'Meeting 4 — Sunday, 22 Nov 2026',
        'Attendance: 12/12. Everyone present.',
        'Savings: ₹1,200 from 12 members.',
        'Instalments: Kamla Devi ₹500 (interest ₹24).',
        "With the group's approval, Savita Devi was given a loan of ₹4,000.",
        'Cash box: opening ₹6,500, expected ₹4,200, counted ₹4,200 — accounts match.',
        `Seal: ${code(seed, 4)}`,
      ],
    })
    expect(minutes(seed, 'seed-meeting-1').hi[5]).toBe('नया कर्ज़: कोई नहीं।')
  })

  it('shows a meeting in progress with the members still to record', () => {
    const { hi, en } = minutes(live, 't-2026-11-29')
    expect(hi.slice(1)).toEqual([
      'बैठक 5 — रविवार, 29 नवंबर 2026 (चल रही है)',
      'हाज़िरी: 1/12। गैरहाज़िर: गीता देवी। एंट्री बाकी: सरिता देवी, मीना देवी, कमला देवी, रेखा देवी, सुनीता देवी, अनीता देवी, पुष्पा देवी, राधा देवी, शांति देवी, उषा देवी।',
      'बचत: 1 सदस्य से कुल ₹100।',
      'किस्त: सविता देवी ₹500 (ब्याज ₹9)।',
      'नया कर्ज़: कोई नहीं।',
      'पेटी: शुरू में ₹4,200, अभी होने चाहिए ₹4,800 — गिनती बाकी।',
    ])
    expect(en[2]).toBe(
      'Attendance: 1/12. Absent: Geeta Devi. Not yet recorded: Sarita Devi, Meena Devi, Kamla Devi, Rekha Devi, Sunita Devi, Anita Devi, Pushpa Devi, Radha Devi, Shanti Devi, Usha Devi.',
    )
    expect(en[3]).toBe('Savings: ₹100 from 1 member.')
    expect(en[6]).toBe('Cash box: opening ₹4,200, expected now ₹4,800 — not counted yet.')
    expect(meetingTitle(live.meetings[4]).en).toBe('Meeting 5 — Sunday, 29 Nov 2026 (in progress)')
  })

  it('counts members left unrecorded at the close as absent and totals several instalments', () => {
    const { hi, en } = minutes(gappy, 't-2026-11-29')
    expect(hi[2]).toBe('हाज़िरी: 10/12। गैरहाज़िर: शांति देवी, उषा देवी।')
    expect(en[2]).toBe('Attendance: 10/12. Absent: Shanti Devi, Usha Devi.')
    expect(hi[4]).toBe('किस्त: मीना देवी ₹500 (ब्याज ₹42), कमला देवी ₹500 (ब्याज ₹23)। कुल ₹1,000, जिसमें ब्याज ₹65।')
    expect(en[4]).toBe('Instalments: Meena Devi ₹500 (interest ₹42), Kamla Devi ₹500 (interest ₹23). Total ₹1,000, of which interest ₹65.')
  })

  it('notes extra cash, and a count that was never recorded', () => {
    expect(minutes(extra, 't-2026-11-29').hi.slice(-3, -1)).toEqual([
      'पेटी: शुरू में ₹4,200, होने चाहिए ₹5,400, गिने गए ₹5,600 — ₹200 ज़्यादा।',
      'अंतर दर्ज करके बैठक बंद की गई।',
    ])
    expect(minutes(extra, 't-2026-11-29').en.at(-3)).toBe('Cash box: opening ₹4,200, expected ₹5,400, counted ₹5,600 — ₹200 extra.')
    expect(minutes(uncounted, 'seed-meeting-4').hi.at(-2)).toBe('पेटी: शुरू में ₹6,500, होने चाहिए ₹4,200 — गिनती दर्ज नहीं।')
    expect(minutes(uncounted, 'seed-meeting-4').en.at(-2)).toBe('Cash box: opening ₹6,500, expected ₹4,200 — count not recorded.')
    // Clearing the count after the meeting closed is exactly what the seal is for.
    expect(minutes(uncounted, 'seed-meeting-4').en.at(-1)).toBe(`Seal ${code(seed, 4)} broken: this meeting was changed after it closed`)
  })

  it('is empty for an unknown meeting', () => {
    expect(minutes(seed, 'nope')).toEqual({ hi: [], en: [] })
  })
})

describe('books agree with the ledger', () => {
  it.each([
    ['the seed', seed],
    ['a short fifth meeting', fifth],
    ['a meeting in progress', live],
    ['a meeting closed with gaps', gappy],
    ['a meeting with extra cash', extra],
    ['a meeting never counted', uncounted],
  ])('for %s', (_name, state) => {
    const savings = savingsLedger(state)
    for (const row of savings.rows) {
      expect(row.total).toBe(memberBalance(state, row.member.id).savings)
      expect(row.opening + sum(row.perMeeting.map((c) => c?.amount ?? 0))).toBe(row.total)
    }
    expect(savings.totals.perMeeting).toEqual(state.meetings.map((m) => meetingTotals(m).savings))
    expect(savings.totals.total).toBe(groupTotals(state).savings)

    const loans = loanLedger(state)
    for (const row of loans.rows) {
      expect(row.outstanding).toBe(memberBalance(state, row.member.id).loan)
      expect(row.opening + row.given - (row.repaid - row.interestPaid)).toBe(row.outstanding)
    }
    expect(loans.totals.outstanding).toBe(groupTotals(state).loans)

    const cash = cashBook(state)
    expect(cash.rows.map((r) => r.expected)).toEqual(state.meetings.map(expectedCash))
    expect(cash.rows.map((r) => r.closing)).toEqual(state.meetings.map(closingCash))
    expect(cash.cashInBox).toBe(cashInBox(state))
    cash.rows.forEach((row, i) => {
      expect(row.opening + row.cashIn - row.cashOut).toBe(row.expected)
      expect(row.opening).toBe(i === 0 ? cash.broughtForward.cash : cash.rows[i - 1].closing)
    })
  })
})

describe('savingsLedger', () => {
  it('has a column per meeting and a row per member', () => {
    const book = savingsLedger(seed)
    expect(book.meetings[0]).toEqual({ id: 'seed-meeting-1', number: 1, date: '2026-11-01', status: 'closed' })
    expect(book.rows).toHaveLength(12)
    expect(book.rows[0]).toEqual({
      member: seed.group.members[0],
      opening: 1600,
      perMeeting: Array.from({ length: 4 }, () => ({ amount: 100, present: true })),
      total: 2000,
    })
    expect(book.totals).toEqual({ opening: 19_200, perMeeting: [1200, 1200, 1200, 1200], total: 24_000 })
    expect(book.lines.hi[0]).toBe('बचत खाता — लक्ष्मी स्वयं सहायता समूह, मधुबनी')
    expect(book.lines.hi[1]).toBe('सविता देवी: ₹2,000 (शुरू ₹1,600 + बैठकों में ₹400)')
    expect(book.lines.en[1]).toBe('Savita Devi: ₹2,000 (opening ₹1,600 + ₹400 at meetings)')
    expect(book.lines.hi.at(-1)).toBe('कुल बचत: ₹24,000')
  })

  it('marks absent members and members not yet recorded', () => {
    const geeta = savingsLedger(fifth).rows[5]
    expect(geeta.perMeeting[4]).toEqual({ amount: 0, present: false })
    const book = savingsLedger(live)
    expect(book.meetings[4].status).toBe('open')
    expect(book.rows[0].perMeeting[4]).toEqual({ amount: 100, present: true })
    expect(book.rows[1].perMeeting[4]).toBeNull()
  })
})

describe('loanLedger', () => {
  it('lists only members who ever had a loan', () => {
    const book = loanLedger(seed)
    expect(book.rows.map((r) => [r.member.id, r.opening, r.given, r.repaid, r.outstanding])).toEqual([
      ['m01', 0, 4000, 0, 4000],
      ['m03', 7000, 0, 1000, 6031],
      ['m04', 10_800, 0, 1000, 9899],
    ])
    expect(book.totals).toEqual({ opening: 17_800, given: 4000, repaid: 2000, interestPaid: 130, outstanding: 19_930, interestDue: 28 })
    expect(book.lines.hi.slice(1, 4)).toEqual([
      'नियम: 1% महीना, घटते कर्ज़ पर · 12 महीने में वापसी',
      'सविता देवी: बाकी ₹4,000 (पुराना ₹0 + नया ₹4,000 − चुकाया ₹0)',
      'मीना देवी: बाकी ₹6,031, ब्याज बाकी ₹28 (पुराना ₹7,000 + नया ₹0 − चुकाया ₹969); ब्याज दिया ₹31',
    ])
    expect(book.lines.en[3]).toBe('Meena Devi: ₹6,031 left, interest due ₹28 (opening ₹7,000 + new ₹0 − repaid ₹969); interest paid ₹31')
    expect(book.lines.hi.slice(-2)).toEqual(['कुल कर्ज़ बाकी: ₹19,930', 'ब्याज की कमाई: ₹130 · ब्याज बाकी: ₹28'])
    expect(loanLedger(fifth).rows.map((r) => [r.member.id, r.outstanding])).toEqual([
      ['m01', 3509],
      ['m03', 6031],
      ['m04', 9899],
      ['m05', 5000],
    ])
  })

  it('says so when nobody ever borrowed', () => {
    const balances = Object.fromEntries(seed.group.members.map((m) => [m.id, { savings: 1600, loan: 0 }]))
    const debtFree: LedgerState = { ...seed, group: { ...seed.group, opening: { ...seed.group.opening, balances } }, meetings: [] }
    expect(loanLedger(debtFree).rows).toEqual([])
    expect(loanLedger(debtFree).lines.en).toEqual([
      'Loan ledger — Lakshmi Swayam Sahayata Samooh, Madhubani',
      'Terms: 1% a month on the reducing balance · repaid over 12 months',
      'No member has a loan.',
      'Total loans outstanding: ₹0',
    ])
  })
})

describe('cashBook', () => {
  it('walks the seed cash from ₹1,400 to ₹4,200', () => {
    const book = cashBook(seed)
    expect(book.broughtForward).toEqual({ date: '2026-10-25', cash: 1400 })
    expect(book.rows.map((r) => [r.opening, r.cashIn, r.cashOut, r.expected, r.counted, r.difference, r.closing])).toEqual([
      [1400, 1700, 0, 3100, 3100, 0, 3100],
      [3100, 1700, 0, 4800, 4800, 0, 4800],
      [4800, 1700, 0, 6500, 6500, 0, 6500],
      [6500, 1700, 4000, 4200, 4200, 0, 4200],
    ])
    expect(book.totals).toEqual({ savings: 4800, repayments: 2000, cashIn: 6800, cashOut: 4000, difference: 0 })
    expect(book.cashInBox).toBe(4200)
    expect(book.lines.hi.slice(0, 3)).toEqual([
      'रोकड़ बही — लक्ष्मी स्वयं सहायता समूह, मधुबनी',
      '25 अक्टूबर 2026: पुरानी बही से ₹1,400',
      'बैठक 1, 1 नवंबर 2026: शुरू ₹1,400 + आए ₹1,700 − गए ₹0 = ₹3,100; गिने ₹3,100, हिसाब मिल गया',
    ])
    expect(book.lines.en[5]).toBe('Meeting 4, 22 Nov 2026: opening ₹6,500 + in ₹1,700 − out ₹4,000 = ₹4,200; counted ₹4,200, accounts match')
    expect(book.lines.hi.at(-1)).toBe('पेटी में अभी: ₹4,200')
  })

  it('shows differences and meetings not yet counted', () => {
    const short = cashBook(fifth)
    expect(short.rows[4]).toMatchObject({ savings: 1100, repayments: 500, cashOut: 5000, expected: 800, counted: 700, difference: -100, closing: 700 })
    expect(short.totals.difference).toBe(-100)
    expect(short.lines.hi[6]).toBe('बैठक 5, 29 नवंबर 2026: शुरू ₹4,200 + आए ₹1,600 − गए ₹5,000 = ₹800; गिने ₹700, ₹100 कम')
    const over = cashBook(extra)
    expect(over.rows[4]).toMatchObject({ expected: 5400, counted: 5600, difference: 200, closing: 5600 })
    expect(over.lines.en[6]).toMatch(/; counted ₹5,600, ₹200 extra$/)
    const open = cashBook(live)
    expect(open.rows[4]).toMatchObject({ expected: 4800, counted: null, difference: null, closing: 4800 })
    expect(open.lines.en[6]).toMatch(/; not counted yet$/)
    expect(open.cashInBox).toBe(4800)
    const missing = cashBook(uncounted)
    expect(missing.rows[3]).toMatchObject({ counted: null, difference: null, closing: 4200 })
    expect(missing.lines.hi[5]).toMatch(/; गिनती दर्ज नहीं$/)
  })
})

describe('sharing', () => {
  const lines = { hi: ['पहली', 'दूसरी'], en: ['First', 'Second'] }

  it('joins lines for Web Share in either or both languages', () => {
    expect(shareText(lines)).toBe('पहली\nदूसरी\n\nFirst\nSecond')
    expect(shareText(lines, 'hi')).toBe('पहली\nदूसरी')
    expect(shareText(lines, 'en')).toBe('First\nSecond')
    expect(shareText({ hi: ['केवल'], en: [] })).toBe('केवल')
  })

  it('combines reports and pairs lines for speaking', () => {
    expect(joinLines(lines, { hi: ['तीसरी'], en: ['Third'] })).toEqual({
      hi: ['पहली', 'दूसरी', '', 'तीसरी'],
      en: ['First', 'Second', '', 'Third'],
    })
    expect(linesToSay(lines)).toEqual([
      { hi: 'पहली', en: 'First' },
      { hi: 'दूसरी', en: 'Second' },
    ])
    expect(shareText(minutes(seed, 'seed-meeting-1'), 'en').split('\n')[1]).toBe('Meeting 1 — Sunday, 1 Nov 2026')
  })
})

describe('purity', () => {
  function deepFreeze<T>(value: T): T {
    if (typeof value === 'object' && value !== null) {
      for (const inner of Object.values(value)) deepFreeze(inner)
      Object.freeze(value)
    }
    return value
  }

  it('never changes the ledger it reads and repeats itself exactly', () => {
    const state = deepFreeze(structuredClone(fifth))
    const run = () => [
      ...state.meetings.map((m) => minutes(state, m.id)),
      savingsLedger(state),
      loanLedger(state),
      cashBook(state),
      bankSummary(state, '2026-11-29'),
      ...state.group.members.map((m) => passbook(state, m.id)),
    ]
    expect(run()).toEqual(run())
    expect(state).toEqual(fifth)
  })
})
