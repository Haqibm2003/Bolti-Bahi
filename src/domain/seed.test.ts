import { describe, expect, it } from 'vitest'
import { cashInBox, closingCash, expectedCash, memberBalance, openMeeting } from './ledger'
import { createSeed } from './seed'

const IDS = ['m01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08', 'm09', 'm10', 'm11', 'm12']

describe('createSeed', () => {
  it('describes the Lakshmi group and its members exactly as the spec lists them', () => {
    const { group } = createSeed()
    expect(group).toMatchObject({
      id: 'g-lakshmi',
      name: 'लक्ष्मी स्वयं सहायता समूह',
      nameLatin: 'Lakshmi Swayam Sahayata Samooh',
      village: 'मधुबनी',
      villageLatin: 'Madhubani',
      usualSavings: 100,
    })
    expect(group.members.map((m) => m.id)).toEqual(IDS)
    expect(group.members[0]).toEqual({ id: 'm01', name: 'सविता देवी', nameLatin: 'Savita Devi', aliases: ['Sabita'] })
    expect(group.members[11]).toEqual({ id: 'm12', name: 'उषा देवी', nameLatin: 'Usha Devi', aliases: [] })
    const aliases = Object.fromEntries(group.members.filter((m) => m.aliases.length > 0).map((m) => [m.id, m.aliases]))
    expect(aliases).toEqual({ m01: ['Sabita'], m03: ['Mina'], m04: ['Kamala'], m06: ['Gita'], m11: ['Santi'] })
  })

  it('carries over the paper books on 25 Oct 2026', () => {
    const { opening } = createSeed().group
    expect(opening.date).toBe('2026-10-25')
    expect(opening.cash).toBe(1400)
    expect(Object.keys(opening.balances)).toEqual(IDS)
    for (const id of IDS) {
      const loan = { m03: 7000, m04: 10_800 }[id] ?? 0
      expect(opening.balances[id]).toEqual({ savings: 1600, loan })
    }
  })

  it('holds four closed weekly meetings where every member saves ₹100 and the count matches', () => {
    const { meetings } = createSeed()
    expect(meetings.map((m) => [m.number, m.date, m.status])).toEqual([
      [1, '2026-11-01', 'closed'],
      [2, '2026-11-08', 'closed'],
      [3, '2026-11-15', 'closed'],
      [4, '2026-11-22', 'closed'],
    ])
    for (const m of meetings) {
      expect(m.entries.map((e) => e.memberId)).toEqual(IDS)
      expect(m.entries.every((e) => e.present && e.savings === 100)).toBe(true)
      expect(m.countedCash).toBe(expectedCash(m))
      expect(m.mismatchAccepted).toBe(false)
    }
    expect(meetings.map((m) => m.openingCash)).toEqual([1400, 3100, 4800, 6500])
    expect(meetings.map(closingCash)).toEqual([3100, 4800, 6500, 4200])
  })

  it('records only the repayments and the loan the spec lists', () => {
    const others = createSeed().meetings.map((m) =>
      m.entries.filter((e) => e.repayment > 0 || e.loanGiven > 0).map((e) => [e.memberId, e.repayment, e.loanGiven]),
    )
    expect(others).toEqual([
      [['m03', 500, 0]],
      [['m03', 500, 0]],
      [['m04', 500, 0]],
      [
        ['m01', 0, 4000],
        ['m04', 500, 0],
      ],
    ])
  })

  it('ends with ₹2,000 saved by everyone, the three loans and ₹4,200 in the box', () => {
    const state = createSeed()
    // 1% a month on the reducing balance: Meena stopped paying after two weeks, so interest is due.
    const loans: Record<string, number> = { m01: 4000, m03: 6031, m04: 9899 }
    for (const id of IDS) {
      expect(memberBalance(state, id)).toEqual({ savings: 2000, loan: loans[id] ?? 0, interestDue: id === 'm03' ? 28 : 0 })
    }
    expect(cashInBox(state)).toBe(4200)
    expect(openMeeting(state)).toBeUndefined()
  })

  it('uses seed sources with deterministic, unique ids and ordered timestamps', () => {
    const { meetings } = createSeed()
    const entries = meetings.flatMap((m) => m.entries)
    expect(meetings.map((m) => m.id)).toEqual(['seed-meeting-1', 'seed-meeting-2', 'seed-meeting-3', 'seed-meeting-4'])
    expect(entries[0]).toMatchObject({ id: 'seed-meeting-1-m01', at: '2026-11-01T04:31:00.000Z', source: 'seed' })
    expect(new Set(entries.map((e) => e.id)).size).toBe(entries.length)
    expect(entries.every((e) => e.source === 'seed')).toBe(true)
    for (const m of meetings) {
      const times = [...m.entries.map((e) => e.at), m.closedAt ?? '']
      expect(times).toEqual([...times].sort())
      expect(times.every((t) => t.startsWith(m.date))).toBe(true)
    }
    expect(meetings[3].closedAt).toBe('2026-11-22T05:00:00.000Z')
  })

  it('is identical on every call but never shared', () => {
    const a = createSeed()
    const b = createSeed()
    expect(a).toEqual(b)
    a.group.members[0].aliases.push('Savitri')
    a.meetings[0].entries[0].savings = 999
    expect(createSeed()).toEqual(b)
  })
})
