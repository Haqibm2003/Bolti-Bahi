import { describe, expect, it } from 'vitest'
import type { LedgerState, Meeting } from '../contracts'
import { addMember, updateGroupInfo } from './group'
import { checkSeals, sealCode, sealOf, sealSummary } from './seal'
import { sha256 } from './sha256'
import { exportLedger, importLedger } from './storage'
import { hold, live, seed } from './testLedgers'

/** The books with meeting `n` changed by `edit`, its stored seal left as it was. */
function tamper(state: LedgerState, n: number, edit: (m: Meeting) => Meeting): LedgerState {
  return { ...state, meetings: state.meetings.map((m) => (m.number === n ? edit(m) : m)) }
}

const moreSavings = (m: Meeting): Meeting => ({ ...m, entries: m.entries.map((e, i) => (i === 0 ? { ...e, savings: e.savings + 100 } : e)) })

describe('sha256', () => {
  it('matches the FIPS 180-4 test vectors and hashes UTF-8', () => {
    expect(sha256('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(sha256('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    )
    expect(sha256('a'.repeat(1_000_000))).toBe('cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0')
    expect(sha256('हाँ ₹500')).toBe('593b9d5619a95e15c79eb83c91e9b8410ccc5eccf7144d873f8a5b6e157c0a62')
  })
})

describe('meeting seals', () => {
  it('seals every meeting as it closes, and the seed books check out', () => {
    expect(seed.meetings.every((m) => /^[0-9a-f]{64}$/.test(m.seal ?? ''))).toBe(true)
    expect(checkSeals(seed)).toMatchObject({ sealed: 4, unsealed: 0, broken: [], ok: true })
    expect(sealSummary(checkSeals(seed)).en).toBe('All 4 closed meetings match their seals')
    expect(sealCode(seed.meetings[0].seal ?? '')).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}$/)
  })

  it('points at the meeting that was changed after it closed', () => {
    const changed = checkSeals(tamper(seed, 2, moreSavings))
    expect(changed).toMatchObject({ sealed: 3, broken: [2], ok: false })
    expect(changed.states.get('seed-meeting-2')).toBe('broken')
    expect(sealSummary(changed).hi).toBe('मुहर टूटी: बैठक 2 बंद होने के बाद बदली गई')
  })

  it('still breaks when the changed meeting is re-sealed: the next seal no longer chains', () => {
    const resealed = tamper(seed, 2, (m) => {
      const edited = moreSavings(m)
      return { ...edited, seal: sealOf(edited, seed.meetings[0].seal ?? '') }
    })
    expect(checkSeals(resealed).broken).toEqual([3])
  })

  it('breaks on any recorded field: date, attendance, the count, the loan terms', () => {
    const edits: ((m: Meeting) => Meeting)[] = [
      (m) => ({ ...m, date: '2026-11-09' }),
      (m) => ({ ...m, entries: m.entries.map((e, i) => (i === 3 ? { ...e, present: false } : e)) }),
      (m) => ({ ...m, countedCash: (m.countedCash ?? 0) - 100 }),
      (m) => ({ ...m, loanTerms: { ...m.loanTerms, monthlyRate: 2 } }),
      (m) => ({ ...m, entries: m.entries.slice(1) }),
    ]
    for (const edit of edits) expect(checkSeals(tamper(seed, 2, edit)).broken).toEqual([2])
  })

  it('ties the first meeting to the paper-book opening', () => {
    const opening = { ...seed.group.opening, cash: seed.group.opening.cash + 500 }
    expect(checkSeals({ ...seed, group: { ...seed.group, opening } }).broken).toEqual([1])
  })

  it('stays whole when the group is renamed or gains a member', () => {
    const renamed = updateGroupInfo(seed, { ...seed.group, name: 'नया नाम' })
    const grown = addMember(renamed, { id: 'm13', name: 'लता देवी', nameLatin: 'Lata Devi', aliases: [] })
    expect(checkSeals(grown).ok).toBe(true)
  })

  it('survives a backup round trip, and the next meeting chains on', () => {
    const restored = importLedger(exportLedger(seed))
    if (!restored.ok) throw new Error(restored.error)
    const next = hold(restored.state, '2026-11-29')
    expect(checkSeals(next)).toMatchObject({ sealed: 5, ok: true })
  })

  it('reads older books without seals, and seals what closes from now on', () => {
    const older: LedgerState = {
      ...seed,
      meetings: seed.meetings.map((m) => {
        const copy = { ...m }
        delete copy.seal
        return copy
      }),
    }
    expect(checkSeals(older)).toMatchObject({ sealed: 0, unsealed: 4, ok: true })
    expect(sealSummary(checkSeals(older)).en).toBe('No sealed meetings yet')
    expect(checkSeals(hold(older, '2026-11-29'))).toMatchObject({ sealed: 1, unsealed: 4, ok: true })
  })

  it('leaves an open meeting unsealed', () => {
    expect(live.meetings.at(-1)?.seal).toBeUndefined()
    expect(checkSeals(live).states.get('t-2026-11-29')).toBe('open')
  })

  it('refuses a malformed seal, or one on an open meeting, when loading a file', () => {
    const bad = JSON.parse(exportLedger(seed)) as { meetings: { seal?: unknown }[] }
    bad.meetings[1].seal = 'not-a-seal'
    expect(importLedger(JSON.stringify(bad))).toEqual({
      ok: false,
      error: 'meetings[1].seal must be 64 lowercase hex digits (found "not-a-seal")',
    })
    const open = JSON.parse(exportLedger(live)) as { meetings: { seal?: unknown }[] }
    open.meetings[4].seal = seed.meetings[0].seal
    expect(importLedger(JSON.stringify(open))).toMatchObject({ ok: false, error: 'meetings[4].seal must be absent while the meeting is open' })
  })

  it('loads a tampered file and shows the break instead of hiding it', () => {
    const file = JSON.parse(exportLedger(seed)) as { meetings: { entries: { repayment: number }[] }[] }
    file.meetings[3].entries[3].repayment = 300
    const loaded = importLedger(JSON.stringify(file))
    if (!loaded.ok) throw new Error(loaded.error)
    expect(checkSeals(loaded.state).broken).toEqual([4])
  })
})
