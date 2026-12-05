import { describe, expect, it } from 'vitest'
import type { LedgerState } from '../contracts'
import { LOKOS_COLUMNS, lokosFileName, lokosSheet } from './lokos'
import { sealCode } from './seal'
import { fifth, hold, live, seed } from './testLedgers'

const rows = (csv: string) => csv.replace(/^﻿/, '').trimEnd().split('\r\n')

describe('LokOS entry sheet', () => {
  it('has one row per member per closed meeting in the month', () => {
    const sheet = lokosSheet([seed], '2026-11')
    expect(sheet).toMatchObject({ rows: 48, meetings: 4, groups: 1 })
    expect(sheet.csv.startsWith('﻿')).toBe(true)
    const lines = rows(sheet.csv)
    expect(lines[0]).toBe(LOKOS_COLUMNS.join(','))
    expect(lines).toHaveLength(49)
  })

  it('splits the instalment into principal and interest, and savings into compulsory and voluntary', () => {
    const richer = hold(seed, '2026-11-29', { m01: { savings: 250, repayment: 500 }, m05: { loanGiven: 5000 }, m06: { present: false } })
    const lines = rows(lokosSheet([richer], '2026-11').csv)
    const meeting5 = lines.filter((l) => l.includes(',5,2026-11-29,'))
    expect(meeting5).toHaveLength(12)
    const seal = sealCode(richer.meetings[4].seal ?? '')
    expect(meeting5[0]).toBe(
      `Lakshmi Swayam Sahayata Samooh,लक्ष्मी स्वयं सहायता समूह,Madhubani,5,2026-11-29,Savita Devi,सविता देवी,P,100,150,491,9,0,3509,0,${seal}`,
    )
    expect(meeting5[4]).toContain(',Rekha Devi,रेखा देवी,P,100,0,0,0,5000,5000,0,')
    expect(meeting5[5]).toContain(',Geeta Devi,गीता देवी,A,0,0,0,0,0,0,0,')
  })

  it('leaves out open meetings and other months, and joins several groups', () => {
    expect(lokosSheet([live], '2026-11').meetings).toBe(4)
    expect(lokosSheet([seed], '2026-12')).toMatchObject({ rows: 0, meetings: 0, groups: 0 })
    const december = hold(seed, '2026-12-06')
    const other: LedgerState = { ...december, group: { ...december.group, id: 'g-2', nameLatin: 'Durga' } }
    expect(lokosSheet([december, other, seed], '2026-12')).toMatchObject({ rows: 24, meetings: 2, groups: 2 })
    expect(lokosSheet([fifth], '2026-11').meetings).toBe(5)
  })

  it('quotes awkward names and keeps a spreadsheet from running them as formulas', () => {
    const tricky: LedgerState = {
      ...seed,
      group: {
        ...seed.group,
        nameLatin: 'Durga, "Sitapur"',
        members: seed.group.members.map((m, i) => (i === 0 ? { ...m, nameLatin: '=HYPERLINK("x")' } : m)),
      },
    }
    const first = rows(lokosSheet([tricky], '2026-11').csv)[1]
    expect(first.startsWith('"Durga, ""Sitapur""",')).toBe(true)
    expect(first).toContain(`,"'=HYPERLINK(""x"")",`)
  })

  it('names the file by month and group', () => {
    expect(lokosFileName('2026-11', [seed])).toBe('lokos-entry-sheet-2026-11-lakshmi-swayam-sahayata-samooh.csv')
    expect(lokosFileName('2026-11', [seed, fifth])).toBe('lokos-entry-sheet-2026-11-all-groups.csv')
  })
})
