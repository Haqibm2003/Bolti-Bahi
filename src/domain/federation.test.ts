import { describe, expect, it } from 'vitest'
import { federation, federationMonth, groupHealth } from './federation'
import { SAMPLE_AS_OF, sampleGroups } from './sampleGroups'
import { checkSeals } from './seal'
import { exportLedger, importLedger } from './storage'
import { fifth, hold, live, seed } from './testLedgers'

const alerts = (s: Parameters<typeof groupHealth>[0], today: string, month = '2026-11') => groupHealth(s, month, today).alerts.map((a) => [a.level, a.text.en])

describe('the CRP dashboard', () => {
  it('lists the practice groups, the ones needing a visit first', () => {
    const view = federation(sampleGroups(), '2026-11', SAMPLE_AS_OF)
    expect(view.groups.map((g) => [g.name.en.split(' ')[0], g.grading.band, g.grading.total])).toEqual([
      ['Durga', 'C', 39],
      ['Parvati', 'A+', 100],
      ['Saraswati', 'A', 82.9],
      ['Lakshmi', 'A+', 94.6],
      ['Ganga', 'A+', 100],
    ])
    expect(view.totals).toMatchObject({ groups: 5, members: 54 })
    expect(view.bands).toEqual({ 'A+': 3, A: 1, 'B+': 0, B: 0, C: 1 })
    expect(view.lines.en[0]).toBe('Groups at a glance — Nov 2026')
    expect(view.lines.en.at(-1)).toBe('Ganga Swayam Sahayata Samooh: A+ (100) — All in order')
  })

  it('names what needs attention in each practice group', () => {
    const [durga, parvati, saraswati] = federation(sampleGroups(), '2026-11', SAMPLE_AS_OF).groups
    expect(durga.alerts.map((a) => a.text.en)).toEqual([
      'Grade C: needs urgent attention',
      'Overdue instalments ₹952 (3 members)',
      'No meeting for 16 days',
    ])
    expect(parvati.alerts.map((a) => [a.level, a.text.en])).toEqual([['bad', 'Seal broken: meeting 3 changed after closing']])
    expect(saraswati.alerts.map((a) => a.text.en)).toContain('Meeting 4: cash box ₹200 short')
  })

  it('builds valid books for every practice group', () => {
    for (const group of sampleGroups()) {
      expect(importLedger(exportLedger(group)).ok).toBe(true)
      expect(checkSeals(group).ok).toBe(group.group.id !== 'g-sample-parvati')
    }
  })

  it('flags a group that has stopped meeting, by its schedule', () => {
    expect(alerts(seed, '2026-12-02').some(([, t]) => t.startsWith('No meeting'))).toBe(false)
    expect(alerts(seed, '2026-12-03')).toContainEqual(['warn', 'No meeting for 11 days'])
    const monthly = { ...seed, group: { ...seed.group, schedule: 'monthly' as const } }
    expect(alerts(monthly, '2026-12-03').some(([, t]) => t.startsWith('No meeting'))).toBe(false)
    expect(alerts({ ...seed, meetings: [] }, '2026-12-03')).toContainEqual(['warn', 'No meetings yet'])
  })

  it('flags a meeting left open, and a cash count that did not match', () => {
    expect(alerts(live, '2026-12-01')).toContainEqual(['warn', 'Meeting 5 open for 2 days'])
    expect(alerts(fifth, '2026-11-30')).toContainEqual(['warn', 'Meeting 5: cash box ₹100 short'])
  })

  it('opens on the newest month with a closed meeting', () => {
    expect(federationMonth(sampleGroups())).toBe('2026-11')
    expect(federationMonth([seed, hold(seed, '2026-12-06')])).toBe('2026-12')
    expect(federationMonth([])).toBeUndefined()
  })
})
