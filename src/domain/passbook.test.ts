import { describe, expect, it } from 'vitest'
import { memberBalance } from './ledger'
import { passbook } from './passbook'
import { fifth, hold, seed } from './testLedgers'

describe('passbook', () => {
  it("gives a member's balances and her entries, newest first", () => {
    const book = passbook(seed, 'm01')
    expect(book).toMatchObject({
      member: seed.group.members[0],
      savings: 2000,
      loan: 4000,
      opening: { savings: 1600, loan: 0 },
      attendance: { present: 4, recorded: 4 },
    })
    expect(book?.entries.map((e) => [e.meeting.number, e.savings, e.repayment, e.loanGiven, e.savingsAfter, e.loanAfter])).toEqual([
      [4, 100, 0, 4000, 2000, 4000],
      [3, 100, 0, 0, 1900, 0],
      [2, 100, 0, 0, 1800, 0],
      [1, 100, 0, 0, 1700, 0],
    ])
    expect(book?.say).toEqual([
      { hi: 'सविता देवी। कुल बचत 2,000 रुपये। कर्ज़ बाकी 4,000 रुपये।', en: 'Savita Devi. Total savings ₹2,000. Loan left ₹4,000.' },
      { hi: 'आख़िरी एंट्री, 22 नवंबर 2026: बचत 100 रुपये, नया कर्ज़ 4,000 रुपये।', en: 'Last entry, 22 Nov 2026: savings ₹100, new loan ₹4,000.' },
    ])
    expect(book?.lines.hi).toEqual([
      'पासबुक: सविता देवी — लक्ष्मी स्वयं सहायता समूह, मधुबनी',
      'कुल बचत: ₹2,000',
      'कर्ज़ बाकी: ₹4,000',
      '22 नवंबर 2026: बचत ₹100, नया कर्ज़ ₹4,000',
      '15 नवंबर 2026: बचत ₹100',
      '8 नवंबर 2026: बचत ₹100',
      '1 नवंबर 2026: बचत ₹100',
    ])
  })

  it('agrees with the ledger for every member', () => {
    for (const state of [seed, fifth]) {
      for (const { id } of state.group.members) {
        const book = passbook(state, id)
        expect([book?.savings, book?.loan]).toEqual([memberBalance(state, id).savings, memberBalance(state, id).loan])
        expect(book?.entries[0]?.savingsAfter).toBe(book?.savings)
        expect(book?.entries[0]?.loanAfter).toBe(book?.loan)
      }
    }
  })

  it('matches the balance the dialogue speaks after Savita repays', () => {
    const book = passbook(fifth, 'm01')
    expect([book?.savings, book?.loan]).toEqual([2100, 3509])
    expect(book?.say).toEqual([
      { hi: 'सविता देवी। कुल बचत 2,100 रुपये। कर्ज़ बाकी 3,509 रुपये।', en: 'Savita Devi. Total savings ₹2,100. Loan left ₹3,509.' },
      {
        hi: 'आख़िरी एंट्री, 29 नवंबर 2026: बचत 100 रुपये, किस्त 500 रुपये, जिसमें ब्याज 9 रुपये।',
        en: 'Last entry, 29 Nov 2026: savings ₹100, instalment ₹500, of which interest ₹9.',
      },
    ])
  })

  it('speaks absence, no loan and empty entries plainly', () => {
    const geeta = passbook(fifth, 'm06')
    expect(geeta?.attendance).toEqual({ present: 4, recorded: 5 })
    expect(geeta?.say).toEqual([
      { hi: 'गीता देवी। कुल बचत 2,000 रुपये। कोई कर्ज़ बाकी नहीं।', en: 'Geeta Devi. Total savings ₹2,000. No loan left.' },
      { hi: 'आख़िरी एंट्री, 29 नवंबर 2026: गैरहाज़िर।', en: 'Last entry, 29 Nov 2026: absent.' },
    ])
    expect(geeta?.lines.en.slice(2, 4)).toEqual(['No loan left', '29 Nov 2026: absent'])
    const nothing = passbook(hold(seed, '2026-11-29', { m02: { savings: 0 } }), 'm02')
    expect(nothing?.say[1]).toEqual({ hi: 'आख़िरी एंट्री, 29 नवंबर 2026: कुछ जमा नहीं।', en: 'Last entry, 29 Nov 2026: nothing paid.' })
    expect(passbook({ ...seed, meetings: [] }, 'm02')?.say).toEqual([
      { hi: 'सरिता देवी। कुल बचत 1,600 रुपये। कोई कर्ज़ बाकी नहीं।', en: 'Sarita Devi. Total savings ₹1,600. No loan left.' },
    ])
  })

  it('limits the entries but not the balances', () => {
    expect(passbook(seed, 'm03', 2)?.entries.map((e) => e.meeting.number)).toEqual([4, 3])
    const none = passbook(seed, 'm03', 0)
    expect(none?.entries).toEqual([])
    expect(none?.loan).toBe(6031)
    expect(none?.interestDue).toBe(28)
    expect(none?.say[0].hi).toBe('मीना देवी। कुल बचत 2,000 रुपये। कर्ज़ बाकी 6,031 रुपये, ब्याज बाकी 28 रुपये।')
    expect(none?.say).toHaveLength(2)
  })

  it('shows the last six entries by default', () => {
    const later = ['2026-11-29', '2026-12-06', '2026-12-13'].reduce((s, date) => hold(s, date), seed)
    const book = passbook(later, 'm01')
    expect(book?.entries.map((e) => e.meeting.number)).toEqual([7, 6, 5, 4, 3, 2])
    expect(book?.attendance).toEqual({ present: 7, recorded: 7 })
  })

  it('is null for an unknown member', () => {
    expect(passbook(seed, 'm99')).toBeNull()
  })
})
