import { describe, expect, it } from 'vitest'
import type { LedgerState } from '../contracts'
import { updateGroupInfo } from './group'
import { backupMessage, closedPart, compareBooks, outcomeText, takesFile } from './sync'
import { sealCode } from './seal'
import { fifth, hold, live, seed } from './testLedgers'

const withoutSeals = (s: LedgerState): LedgerState => ({
  ...s,
  meetings: s.meetings.map((m) => {
    const copy = { ...m }
    delete copy.seal
    return copy
  }),
})

describe('taking a backup file', () => {
  it('adds a group the phone does not have', () => {
    expect(compareBooks(undefined, seed)).toEqual({ kind: 'added' })
  })

  it('takes new meetings on top of the same ones, and nothing when there is nothing new', () => {
    const sixth = hold(fifth, '2026-12-06')
    expect(compareBooks(seed, sixth)).toEqual({ kind: 'updated', newMeetings: 2 })
    expect(compareBooks(seed, seed)).toEqual({ kind: 'same' })
    expect(outcomeText({ kind: 'updated', newMeetings: 2 }).en).toBe('2 new meetings added')
  })

  it('takes new names and details even with no new meeting', () => {
    const renamed = updateGroupInfo(seed, { ...seed.group, village: 'दरभंगा' })
    expect(compareBooks(seed, renamed)).toEqual({ kind: 'updated', newMeetings: 0 })
  })

  it('refuses an older copy', () => {
    const outcome = compareBooks(fifth, seed)
    expect(outcome).toEqual({ kind: 'older', missing: 1 })
    expect(takesFile(outcome)).toBe(false)
    expect(outcomeText(outcome).en).toBe('An older copy: this phone has 1 more meeting. Nothing changed.')
  })

  it('refuses a copy that differs at a closed meeting, or at the opening', () => {
    const edited: LedgerState = {
      ...fifth,
      meetings: fifth.meetings.map((m) => (m.number === 3 ? { ...m, countedCash: (m.countedCash ?? 0) + 100 } : m)),
    }
    expect(compareBooks(seed, edited)).toEqual({ kind: 'conflict', at: 3 })
    const opening = { ...seed.group.opening, cash: 9999 }
    expect(compareBooks(seed, { ...seed, group: { ...seed.group, opening } })).toEqual({ kind: 'conflict', at: 0 })
    expect(outcomeText({ kind: 'conflict', at: 3 }).hi).toBe('बैठक 3 इस फ़ोन की बही से अलग है। कुछ नहीं बदला।')
  })

  it('waits while a meeting is open on this phone', () => {
    expect(compareBooks(live, fifth)).toEqual({ kind: 'busy', meeting: 5 })
  })

  it('leaves out a meeting still open in the file', () => {
    expect(closedPart(live).meetings).toHaveLength(4)
    expect(compareBooks(seed, live)).toEqual({ kind: 'same' })
  })

  it('matches books copied before seals existed', () => {
    expect(compareBooks(withoutSeals(seed), fifth)).toEqual({ kind: 'updated', newMeetings: 1 })
  })

  it('says what the backup holds, with the newest seal', () => {
    const code = sealCode(seed.meetings[3].seal ?? '')
    expect(backupMessage(seed)).toEqual({
      hi: `लक्ष्मी स्वयं सहायता समूह की बही — 4 बैठकें, आखिरी 22 नवंबर 2026। मुहर ${code}।`,
      en: `Books of Lakshmi Swayam Sahayata Samooh — 4 meetings, the last on 22 Nov 2026. Seal ${code}.`,
    })
    expect(backupMessage({ ...seed, meetings: [] }).en).toBe('Books of Lakshmi Swayam Sahayata Samooh — no meetings yet.')
  })
})
