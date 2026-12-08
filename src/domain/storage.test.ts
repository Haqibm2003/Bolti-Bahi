import { describe, expect, it } from 'vitest'
import type { LedgerState } from '../contracts'
import { memberBalance, putEntry, startMeeting } from './ledger'
import { NO_INTEREST } from './loans'
import { createSeed } from './seed'
import {
  DEFAULT_SETTINGS,
  exportFileName,
  exportLedger,
  importLedger,
  loadLedger,
  loadSettings,
  normalizeSettings,
  readLedger,
  readShelf,
  saveLedger,
  saveSettings,
  saveShelf,
  STORAGE_KEYS,
  type StorageLike,
} from './storage'

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  const storage: StorageLike = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  }
  return { storage, data }
}

/** Storage that refuses everything, like a blocked or full localStorage. */
const hostile: StorageLike = {
  getItem: () => {
    throw new Error('SecurityError')
  },
  setItem: () => {
    throw new Error('QuotaExceededError')
  },
}

/** The seed with a meeting in progress: Savita saved and repaid, Geeta absent. */
function inProgress(): LedgerState {
  const at = '2026-11-29T05:00:00.000Z'
  let s = startMeeting(createSeed(), '2026-11-29', 'live-5')
  s = putEntry(s, { id: 'e1', memberId: 'm01', present: true, savings: 100, repayment: 500, loanGiven: 0, at, source: 'voice' })
  return putEntry(s, { id: 'e2', memberId: 'm06', present: false, savings: 0, repayment: 0, loanGiven: 0, at, source: 'text' })
}

/** The seed's export with one value replaced (`undefined` removes the field). */
function tampered(path: (string | number)[], value: unknown): string {
  const root: unknown = JSON.parse(exportLedger(createSeed()))
  let node = root as Record<string | number, unknown>
  for (const key of path.slice(0, -1)) node = node[key] as Record<string | number, unknown>
  node[path[path.length - 1]] = value
  return JSON.stringify(root)
}

/** The seed's export after `change` has edited several fields, as a hand-edited file would arrive. */
function edited(change: (root: LedgerState) => void): string {
  const root = JSON.parse(exportLedger(createSeed())) as LedgerState
  change(root)
  return JSON.stringify(root)
}

describe('ledger persistence', () => {
  it('starts from the seed when nothing is stored', () => {
    const { storage } = memoryStorage()
    expect(readLedger(storage)).toEqual({ status: 'empty', state: createSeed() })
  })

  it('round-trips a ledger with an open meeting', () => {
    const { storage, data } = memoryStorage()
    const state = inProgress()
    expect(saveLedger(state, storage)).toBe(true)
    expect(JSON.parse(data.get(STORAGE_KEYS.ledger) ?? '')).toEqual(state)
    expect(readLedger(storage)).toEqual({ status: 'stored', state })
    expect(loadLedger(storage)).toEqual(state)
  })

  it('falls back to the seed on corrupt data and keeps the unreadable copy', () => {
    const raw = '{"version":1,"group":{"id":"g-lak'
    const { storage, data } = memoryStorage({ [STORAGE_KEYS.ledger]: raw })
    const result = readLedger(storage)
    expect(result.status).toBe('unreadable')
    expect(result.state).toEqual(createSeed())
    expect(result.status === 'unreadable' && result.error).toMatch(/^Not valid JSON/)
    expect(data.get(STORAGE_KEYS.unreadableLedger)).toBe(raw)
    expect(data.get(STORAGE_KEYS.ledger)).toBe(raw)
  })

  it('treats well-formed JSON that breaks the rules as unreadable too', () => {
    const { storage } = memoryStorage({ [STORAGE_KEYS.ledger]: tampered(['version'], 2) })
    expect(readLedger(storage)).toEqual({ status: 'unreadable', state: createSeed(), error: 'version must be 1 (found 2)' })
  })

  it('never throws when storage is missing, blocked or full', () => {
    expect(readLedger(null)).toEqual({ status: 'unavailable', state: createSeed() })
    expect(readLedger(hostile)).toEqual({ status: 'unavailable', state: createSeed() })
    expect(loadLedger(hostile)).toEqual(createSeed())
    expect(saveLedger(createSeed(), hostile)).toBe(false)
    expect(saveLedger(createSeed(), null)).toBe(false)
  })

  it('reports a failed save when the state cannot be serialised', () => {
    const { storage } = memoryStorage()
    const circular = createSeed() as LedgerState & { self?: unknown }
    circular.self = circular
    expect(saveLedger(circular, storage)).toBe(false)
  })

  it('refuses to save a ledger that would not load back, keeping the last good copy', () => {
    const { storage, data } = memoryStorage()
    expect(saveLedger(inProgress(), storage)).toBe(true)
    const good = data.get(STORAGE_KEYS.ledger)
    // A reused meeting id (say, a restarted id counter): ledger.ts would then write entries into both meetings.
    const reused = startMeeting(createSeed(), '2026-11-29', 'seed-meeting-1')
    expect(saveLedger(reused, storage)).toBe(false)
    expect(data.get(STORAGE_KEYS.ledger)).toBe(good)
    expect(readLedger(storage)).toEqual({ status: 'stored', state: inProgress() })
  })

  it.each([
    '',
    'null',
    '0',
    'true',
    '"ledger"',
    '[]',
    '{}',
    '{"version":1}',
    'undefined',
    'NaN',
    '\u0000',
    '}{',
    '{"version":1,"group":{"__proto__":{"id":"g"}}}',
  ])('loads the seed instead of the garbage %j and keeps the garbage', (raw) => {
    const { storage, data } = memoryStorage({ [STORAGE_KEYS.ledger]: raw })
    const result = readLedger(storage)
    expect(result.status).toBe('unreadable')
    expect(result.state).toEqual(createSeed())
    expect(data.get(STORAGE_KEYS.unreadableLedger)).toBe(raw)
  })

  it('still loads the seed when the unreadable copy cannot be kept', () => {
    const full: StorageLike = {
      getItem: () => '{"version":',
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
    }
    expect(readLedger(full)).toMatchObject({ status: 'unreadable', state: createSeed() })
    expect(loadLedger(full)).toEqual(createSeed())
  })
})

describe('settings persistence', () => {
  it('uses the defaults until something is saved', () => {
    expect(loadSettings(memoryStorage().storage)).toEqual({ language: null, captionsEn: true, speechRate: 1, handsFree: false, forceKeypad: false, speechServer: '' })
    expect(loadSettings(null)).toEqual(DEFAULT_SETTINGS)
    expect(Object.isFrozen(DEFAULT_SETTINGS)).toBe(true)
  })

  it('round-trips saved settings', () => {
    const { storage } = memoryStorage()
    const settings = { language: 'ta' as const, captionsEn: false, speechRate: 0.9, handsFree: true, forceKeypad: true, speechServer: 'http://192.168.1.20:8765' }
    expect(saveSettings(settings, storage)).toBe(true)
    expect(loadSettings(storage)).toEqual(settings)
    expect(loadSettings(memoryStorage({ [STORAGE_KEYS.settings]: '{"language":"fr"}' }).storage).language).toBeNull()
  })

  it('repairs corrupt or partial settings field by field', () => {
    const corrupt = memoryStorage({ [STORAGE_KEYS.settings]: 'not json' })
    expect(loadSettings(corrupt.storage)).toEqual(DEFAULT_SETTINGS)
    const partial = memoryStorage({ [STORAGE_KEYS.settings]: '{"handsFree":true,"captionsEn":"yes","speechRate":"fast"}' })
    expect(loadSettings(partial.storage)).toEqual({ ...DEFAULT_SETTINGS, handsFree: true })
  })

  it('keeps only an http(s) speech server address, without a trailing slash', () => {
    expect(normalizeSettings({ speechServer: ' http://localhost:8765/ ' }).speechServer).toBe('http://localhost:8765')
    expect(normalizeSettings({ speechServer: 'https://asr.example.org/bolti' }).speechServer).toBe('https://asr.example.org/bolti')
    expect(normalizeSettings({ speechServer: 'javascript:alert(1)' }).speechServer).toBe('')
    expect(normalizeSettings({ speechServer: 42 }).speechServer).toBe('')
  })

  it('clamps the speech rate to 0.7–1.3', () => {
    expect(normalizeSettings({ speechRate: 5 }).speechRate).toBe(1.3)
    expect(normalizeSettings({ speechRate: 0.1 }).speechRate).toBe(0.7)
    expect(normalizeSettings({ speechRate: 1.1 }).speechRate).toBe(1.1)
    expect(normalizeSettings([true]).speechRate).toBe(1)
  })

  it('never throws on blocked storage', () => {
    expect(loadSettings(hostile)).toEqual(DEFAULT_SETTINGS)
    expect(saveSettings(DEFAULT_SETTINGS, hostile)).toBe(false)
  })
})

describe('export and import', () => {
  it('exports pretty JSON that imports back to the same ledger', () => {
    const json = exportLedger(createSeed())
    expect(json.startsWith('{\n  "version": 1,\n  "group": {')).toBe(true)
    expect(importLedger(json)).toEqual({ ok: true, state: createSeed() })
    expect(importLedger(exportLedger(inProgress()))).toEqual({ ok: true, state: inProgress() })
  })

  it('accepts a byte-order mark and drops unknown fields', () => {
    const root = JSON.parse(exportLedger(createSeed())) as Record<string, unknown>
    root.exportedAt = '2026-11-29'
    expect(importLedger(`\uFEFF${JSON.stringify(root)}`)).toEqual({ ok: true, state: createSeed() })
    expect(importLedger(tampered(['meetings', 0, 'entries', 0, 'note'], 'hello'))).toEqual({ ok: true, state: createSeed() })
  })

  it.each([
    ['empty text', '  \n', 'The file is empty'],
    ['a list instead of a ledger', '[]', 'ledger must be an object (found a list)'],
    ['another version', tampered(['version'], 2), 'version must be 1 (found 2)'],
    ['a missing group name', tampered(['group', 'name'], undefined), 'group.name must be text (found nothing)'],
    ['no members', tampered(['group', 'members'], []), 'group.members must have at least one member'],
    ['a repeated member id', tampered(['group', 'members', 1, 'id'], 'm01'), 'group.members[1].id "m01" is used by another member'],
    [
      'an opening balance for a stranger',
      tampered(['group', 'opening', 'balances', 'm99'], { savings: 0, loan: 0 }),
      'group.opening.balances.m99 is not a member of the group',
    ],
    [
      'a negative amount',
      tampered(['meetings', 0, 'entries', 0, 'savings'], -5),
      'meetings[0].entries[0].savings must be whole rupees from 0 to 10,00,000 (found -5)',
    ],
    ['paise', tampered(['meetings', 0, 'entries', 3, 'repayment'], 1.5), 'meetings[0].entries[3].repayment must be whole rupees from 0 to 10,00,000 (found 1.5)'],
    ['an amount over ₹10,00,000', tampered(['group', 'opening', 'cash'], 1_000_001), 'group.opening.cash must be whole rupees from 0 to 10,00,000 (found 1000001)'],
    ['an amount written as text', tampered(['meetings', 2, 'countedCash'], '6500'), 'meetings[2].countedCash must be whole rupees from 0 to 10,00,000 (found "6500")'],
    ['an open meeting before the last', tampered(['meetings', 0, 'status'], 'open'), 'meetings[0].status is open, but only the last meeting may be open'],
    ['an unknown status', tampered(['meetings', 3, 'status'], 'paused'), 'meetings[3].status must be one of open, closed (found "paused")'],
    [
      'an entry for a stranger',
      tampered(['meetings', 1, 'entries', 2, 'memberId'], 'm99'),
      'meetings[1].entries[2].memberId "m99" is not a member of the group',
    ],
    [
      'two entries for one member',
      tampered(['meetings', 0, 'entries', 1, 'memberId'], 'm01'),
      'meetings[0].entries[1].memberId "m01" already has an entry in this meeting',
    ],
    ['a repeated meeting id', tampered(['meetings', 1, 'id'], 'seed-meeting-1'), 'meetings[1].id "seed-meeting-1" is used by another meeting'],
    ['meetings out of order', tampered(['meetings', 2, 'number'], 7), 'meetings[2].number must be 3: meetings are numbered 1, 2, 3… in order (found 7)'],
    [
      'cash that does not carry over',
      tampered(['meetings', 2, 'openingCash'], 4000),
      'meetings[2].openingCash must be 4,800, the cash the previous meeting closed with (found 4,000)',
    ],
    ['an impossible date', tampered(['meetings', 1, 'date'], '2026-02-30'), 'meetings[1].date must be a date like 2026-11-29 (found "2026-02-30")'],
    ['a broken timestamp', tampered(['meetings', 0, 'entries', 0, 'at'], 'yesterday'), 'meetings[0].entries[0].at must be a time like 2026-11-29T10:00:00.000Z (found "yesterday")'],
    ['an unknown source', tampered(['meetings', 0, 'entries', 0, 'source'], 'fax'), 'meetings[0].entries[0].source must be one of voice, text, keypad, demo, seed (found "fax")'],
    ['entries that are not a list', tampered(['meetings', 0, 'entries'], {}), 'meetings[0].entries must be a list (found an object)'],
    [
      'an amount too big for a number',
      exportLedger(createSeed()).replace('"cash": 1400', '"cash": 1e400'),
      'group.opening.cash must be whole rupees from 0 to 10,00,000 (found Infinity)',
    ],
    [
      'a member id that is a built-in object key',
      tampered(['group', 'members', 11, 'id'], 'constructor'),
      'group.members[11].id "constructor" is reserved and cannot be a member id',
    ],
    [
      'the prototype key as a member id',
      tampered(['group', 'members', 11, 'id'], '__proto__'),
      'group.members[11].id "__proto__" is reserved and cannot be a member id',
    ],
    [
      'an open meeting that was already counted',
      tampered(['meetings', 3, 'status'], 'open'),
      'meetings[3].countedCash must be null while the meeting is open (found 4200)',
    ],
    [
      'an open meeting with a closing time',
      edited((r) => {
        r.meetings[3].status = 'open'
        r.meetings[3].countedCash = null
      }),
      'meetings[3].closedAt must be null while the meeting is open (found "2026-11-22T05:00:00.000Z")',
    ],
    [
      'an open meeting that accepted a cash difference',
      edited((r) => {
        Object.assign(r.meetings[3], { status: 'open', countedCash: null, closedAt: null, mismatchAccepted: true })
      }),
      'meetings[3].mismatchAccepted must be false while the meeting is open',
    ],
    [
      'an instalment from a member without a loan',
      tampered(['meetings', 0, 'entries', 1, 'repayment'], 500),
      'meetings[0].entries[1].repayment must be at most 0, the loan and interest "m02" owes (found 500)',
    ],
    [
      'an instalment larger than the loan left',
      tampered(['meetings', 2, 'entries', 2, 'repayment'], 6500),
      'meetings[2].entries[2].repayment must be at most 6,045, the loan and interest "m03" owes (found 6,500)',
    ],
    [
      'a closed meeting left uncounted with less than nothing in the box',
      edited((r) => {
        r.meetings[3].countedCash = null
        r.meetings[3].entries[0].loanGiven = 11_000
      }),
      'meetings[3].countedCash is missing, and the entries alone would leave -2,800 in the box',
    ],
  ])('rejects %s with a precise error', (_case, json, error) => {
    expect(importLedger(json)).toEqual({ ok: false, error })
  })

  it('opens books saved before loan rules existed: no interest, weekly meetings', () => {
    const json = edited((r) => {
      const legacy = r as unknown as { group: Record<string, unknown>; meetings: Record<string, unknown>[] }
      delete legacy.group.loanTerms
      delete legacy.group.schedule
      for (const m of legacy.meetings) delete m.loanTerms
    })
    const result = importLedger(json)
    if (!result.ok) throw new Error(result.error)
    expect(result.state.group).toMatchObject({ schedule: 'weekly', loanTerms: NO_INTEREST })
    expect(result.state.meetings.every((m) => m.loanTerms.monthlyRate === 0)).toBe(true)
    expect(memberBalance(result.state, 'm03')).toEqual({ savings: 2000, loan: 6000, interestDue: 0 })
  })

  it('keeps loan rules through a backup, and refuses a rate out of range', () => {
    const seed = createSeed()
    expect(importLedger(exportLedger(seed))).toEqual({ ok: true, state: seed })
    expect(importLedger(edited((r) => void (r.group.loanTerms.monthlyRate = 9)))).toEqual({
      ok: false,
      error: 'group.loanTerms.monthlyRate must be a percentage from 0 to 5 (found 9)',
    })
    expect(importLedger(edited((r) => void (r.meetings[0].loanTerms.months = 0)))).toEqual({
      ok: false,
      error: 'meetings[0].loanTerms.months must be whole months from 1 to 60 (found 0)',
    })
  })

  it('accepts an instalment paid from a loan given at the same meeting, and a missing count', () => {
    const json = edited((r) => {
      Object.assign(r.meetings[3].entries[1], { loanGiven: 1000, repayment: 1000 })
      r.meetings[3].countedCash = null
    })
    const result = importLedger(json)
    expect(result.ok).toBe(true)
    expect(result.ok && result.state.meetings[3].countedCash).toBeNull()
  })

  it('ignores "__proto__" keys and never pollutes Object.prototype', () => {
    const json = exportLedger(createSeed())
      .replace('"version": 1,', '"version": 1, "__proto__": { "polluted": true },')
      .replace('"present": true,', '"present": true, "__proto__": { "savings": 5000 },')
    expect(importLedger(json)).toEqual({ ok: true, state: createSeed() })
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    const balances = exportLedger(createSeed()).replace('"balances": {', '"balances": { "__proto__": { "savings": 0, "loan": 0 },')
    expect(importLedger(balances)).toEqual({ ok: false, error: 'group.opening.balances.__proto__ is not a member of the group' })
  })

  it('explains text that is not JSON', () => {
    const result = importLedger('{oops')
    expect(result.ok).toBe(false)
    expect(!result.ok && result.error).toMatch(/^Not valid JSON \(.+\)$/)
  })

  it('names export files after the group and date', () => {
    expect(exportFileName(createSeed(), '2026-11-29')).toBe('bolti-bahi-lakshmi-swayam-sahayata-samooh-2026-11-29.json')
  })
})

describe('the shelf of other groups', () => {
  const other = (id: string): LedgerState => {
    const seed = createSeed()
    return { ...seed, group: { ...seed.group, id } }
  }

  it('reads each group on its own and keeps a damaged one aside', () => {
    const { storage, data } = memoryStorage()
    expect(saveShelf([other('g-a'), other('g-b')], storage)).toBe(true)
    const [a, b] = JSON.parse(data.get(STORAGE_KEYS.shelf)!) as unknown[]
    data.set(STORAGE_KEYS.shelf, JSON.stringify([a, { version: 1, group: 'broken' }, b]))
    expect(readShelf('g-open', storage).map((s) => s.group.id)).toEqual(['g-a', 'g-b'])
    expect(data.get(STORAGE_KEYS.unreadableShelf)).toContain('broken')
  })

  it('drops copies of the open group and repeats left by an interrupted switch', () => {
    const { storage } = memoryStorage()
    saveShelf([other('g-a'), other('g-b'), other('g-a')], storage)
    expect(readShelf('g-b', storage).map((s) => s.group.id)).toEqual(['g-a'])
  })

  it('reads nothing from empty, blocked or garbled storage', () => {
    expect(readShelf('g', memoryStorage().storage)).toEqual([])
    expect(readShelf('g', hostile)).toEqual([])
    expect(readShelf('g', memoryStorage({ [STORAGE_KEYS.shelf]: '{oops' }).storage)).toEqual([])
    expect(saveShelf([], hostile)).toBe(false)
  })
})
