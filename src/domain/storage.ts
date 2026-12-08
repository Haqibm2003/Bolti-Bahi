/**
 * On-device persistence (localStorage) for the ledger and the settings, plus
 * JSON export and import. Every public function is total: storage that is
 * missing, blocked, full or corrupt degrades to the seed or the defaults and
 * never throws. Stored and imported ledgers pass the same strict validator.
 */
import type {
  Entry,
  EntrySource,
  Group,
  InterestMethod,
  LedgerState,
  LoanTerms,
  Meeting,
  MeetingSchedule,
  Member,
  MemberId,
  OpeningBalance,
  Lang,
  Settings,
} from '../contracts'
import { num } from './format'
import { closingCash, expectedCash, isValidAmount, MAX_AMOUNT } from './ledger'
import { isValidTerms, loanAccount, MAX_LOAN_MONTHS, MAX_MONTHLY_RATE, NO_INTEREST } from './loans'
import { createSeed } from './seed'

/** The part of the Web Storage API used here: `window.localStorage` fits, and so does a test fake. */
export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** Keys carry the schema version, so a future format gets its own key and can migrate from this one. */
export const STORAGE_KEYS = {
  ledger: 'bolti-bahi.ledger.v1',
  /** The last stored ledger that failed validation, kept so a group's books are never silently lost. */
  unreadableLedger: 'bolti-bahi.ledger.v1.unreadable',
  /** The other groups' books on this phone; the open group's are under `ledger`. */
  shelf: 'bolti-bahi.shelf.v1',
  /** Shelf entries that failed validation, kept for the same reason. */
  unreadableShelf: 'bolti-bahi.shelf.v1.unreadable',
  settings: 'bolti-bahi.settings.v1',
} as const

/* ───────────────────────────── Settings ───────────────────────────── */

export const SPEECH_RATE = { min: 0.7, max: 1.3 } as const

export const LANGUAGES: readonly Lang[] = ['hi', 'mr', 'ta', 'te', 'ml', 'en']

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  language: null,
  captionsEn: true,
  speechRate: 1,
  handsFree: false,
  forceKeypad: false,
  speechServer: '',
})

/** An http(s) address with no trailing slash, or '' when the value is anything else. */
function serverUrl(value: unknown): string {
  if (typeof value !== 'string') return ''
  const url = value.trim().replace(/\/+$/, '')
  return /^https?:\/\/[^\s/]+(\/\S*)?$/i.test(url) ? url : ''
}

/** Any value (stored JSON, a merged UI patch) → valid settings, field by field; a bad field takes its default. */
export function normalizeSettings(value: unknown): Settings {
  const v: Record<string, unknown> = isRecord(value) ? value : {}
  const flag = (x: unknown, fallback: boolean) => (typeof x === 'boolean' ? x : fallback)
  const rate = typeof v.speechRate === 'number' && Number.isFinite(v.speechRate) ? v.speechRate : DEFAULT_SETTINGS.speechRate
  return {
    language: LANGUAGES.includes(v.language as Lang) ? (v.language as Lang) : null,
    captionsEn: flag(v.captionsEn, DEFAULT_SETTINGS.captionsEn),
    speechRate: Math.min(SPEECH_RATE.max, Math.max(SPEECH_RATE.min, rate)),
    handsFree: flag(v.handsFree, DEFAULT_SETTINGS.handsFree),
    forceKeypad: flag(v.forceKeypad, DEFAULT_SETTINGS.forceKeypad),
    speechServer: serverUrl(v.speechServer),
  }
}

export function loadSettings(storage: StorageLike | null = browserStorage()): Settings {
  const raw = storage ? getItem(storage, STORAGE_KEYS.settings) : undefined
  return normalizeSettings(typeof raw === 'string' ? parseJson(raw) : undefined)
}

/** False when the settings could not be stored (no storage, blocked, or full). */
export function saveSettings(settings: Settings, storage: StorageLike | null = browserStorage()): boolean {
  return setItem(storage, STORAGE_KEYS.settings, () => JSON.stringify(normalizeSettings(settings)))
}

/* ───────────────────────────── Ledger ───────────────────────────── */

export type LoadResult =
  | { status: 'stored'; state: LedgerState }
  /** Nothing saved yet (`empty`) or no usable storage (`unavailable`): the demo seed. */
  | { status: 'empty' | 'unavailable'; state: LedgerState }
  /** Saved data failed validation: the seed, with the raw text kept under `STORAGE_KEYS.unreadableLedger`. */
  | { status: 'unreadable'; state: LedgerState; error: string }

/** Loads the saved ledger and says where it came from, so the UI can warn about unusable storage. */
export function readLedger(storage: StorageLike | null = browserStorage()): LoadResult {
  const raw = storage ? getItem(storage, STORAGE_KEYS.ledger) : undefined
  if (raw === undefined) return { status: 'unavailable', state: createSeed() }
  if (raw === null) return { status: 'empty', state: createSeed() }
  const result = importLedger(raw)
  if (result.ok) return { status: 'stored', state: result.state }
  setItem(storage, STORAGE_KEYS.unreadableLedger, () => raw)
  return { status: 'unreadable', state: createSeed(), error: result.error }
}

/** The saved ledger, or the demo seed when nothing usable is stored. */
export function loadLedger(storage: StorageLike | null = browserStorage()): LedgerState {
  return readLedger(storage).state
}

/** False when the ledger could not be stored (no storage, blocked, full) or would not load back; the last good copy stays. */
export function saveLedger(state: LedgerState, storage: StorageLike | null = browserStorage()): boolean {
  return setItem(storage, STORAGE_KEYS.ledger, () => {
    const json = JSON.stringify(state)
    decodeLedger(JSON.parse(json))
    return json
  })
}

/* ───────────────────────────── Shelf: the other groups ───────────────────────────── */

/**
 * The other groups kept on this phone, each validated on its own so one damaged book never
 * hides the rest. A copy of the open group (`openId`), left by an interrupted switch, is dropped.
 */
export function readShelf(openId: string, storage: StorageLike | null = browserStorage()): LedgerState[] {
  const raw = storage ? getItem(storage, STORAGE_KEYS.shelf) : undefined
  const list = raw ? parseJson(raw) : undefined
  if (!Array.isArray(list)) return []
  const shelf: LedgerState[] = []
  const damaged: unknown[] = []
  for (const item of list) {
    try {
      const state = decodeLedger(item)
      if (state.group.id !== openId && !shelf.some((s) => s.group.id === state.group.id)) shelf.push(state)
    } catch {
      damaged.push(item)
    }
  }
  if (damaged.length > 0) setItem(storage, STORAGE_KEYS.unreadableShelf, () => JSON.stringify(damaged))
  return shelf
}

/** False when the shelf could not be stored, or a book on it would not load back. */
export function saveShelf(shelf: readonly LedgerState[], storage: StorageLike | null = browserStorage()): boolean {
  return setItem(storage, STORAGE_KEYS.shelf, () => {
    const json = JSON.stringify(shelf)
    for (const item of JSON.parse(json) as unknown[]) decodeLedger(item)
    return json
  })
}

/* ───────────────────────────── Export / import ───────────────────────────── */

/** Pretty JSON of the whole ledger for a backup file; `importLedger` reads it back. */
export function exportLedger(state: LedgerState): string {
  return JSON.stringify(state, null, 2)
}

/** e.g. "bolti-bahi-lakshmi-swayam-sahayata-samooh-2026-11-29.json" for `date` "2026-11-29". */
export function exportFileName(state: LedgerState, date: string): string {
  const slug = state.group.nameLatin
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `${['bolti-bahi', slug, date].filter(Boolean).join('-')}.json`
}

export type ImportResult = { ok: true; state: LedgerState } | { ok: false; error: string }

/**
 * Parses and validates a ledger file into a fresh state (unknown fields dropped). The error names
 * the first bad field, e.g. `meetings[1].entries[2].memberId "m99" is not a member of the group`.
 */
export function importLedger(json: string): ImportResult {
  try {
    return { ok: true, state: decodeLedger(parseLedgerJson(json)) }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

function parseLedgerJson(json: string): unknown {
  // Windows editors may prepend a byte-order mark.
  const text = json.replace(/^\uFEFF/, '').trim()
  if (text === '') throw new Error('The file is empty')
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error(`Not valid JSON (${error instanceof Error ? error.message : 'unreadable'})`)
  }
}

/* ───────────────────────────── Validation ───────────────────────────── */
// Decoders rebuild a typed LedgerState from untrusted JSON and throw at the first bad field.

type Fields = Record<string, unknown>

const STATUSES: Record<Meeting['status'], true> = { open: true, closed: true }
const SCHEDULES: Record<MeetingSchedule, true> = { weekly: true, fortnightly: true, monthly: true }
const METHODS: Record<InterestMethod, true> = { reducing: true, flat: true }

/** Books saved before loan terms existed charged no interest, and keep charging none. */
function decodeTerms(value: unknown, path: string): LoanTerms {
  if (value === undefined) return { ...NO_INTEREST }
  const t = fields(value, path)
  const terms: LoanTerms = {
    monthlyRate: typeof t.monthlyRate === 'number' ? t.monthlyRate : NaN,
    method: oneOf(t.method, `${path}.method`, METHODS),
    months: typeof t.months === 'number' ? t.months : NaN,
  }
  if (!isValidTerms({ ...terms, months: 1 })) {
    fail(`${path}.monthlyRate`, `must be a percentage from 0 to ${MAX_MONTHLY_RATE} (found ${shown(t.monthlyRate)})`)
  }
  if (!isValidTerms(terms)) fail(`${path}.months`, `must be whole months from 1 to ${MAX_LOAN_MONTHS} (found ${shown(t.months)})`)
  return terms
}
const SOURCES: Record<EntrySource, true> = { voice: true, text: true, keypad: true, demo: true, seed: true }

function decodeLedger(value: unknown): LedgerState {
  const root = fields(value, 'ledger')
  if (root.version !== 1) fail('version', `must be 1 (found ${shown(root.version)})`)
  const group = decodeGroup(fields(root.group, 'group'))
  return { version: 1, group, meetings: decodeMeetings(list(root.meetings, 'meetings'), group) }
}

function decodeGroup(g: Fields): Group {
  const members = list(g.members, 'group.members').map((m, i) => decodeMember(m, `group.members[${i}]`))
  if (members.length === 0) fail('group.members', 'must have at least one member')
  const repeat = firstRepeat(members.map((m) => m.id))
  if (repeat !== -1) fail(`group.members[${repeat}].id`, `"${members[repeat].id}" is used by another member`)
  return {
    id: nonEmpty(g.id, 'group.id'),
    name: nonEmpty(g.name, 'group.name'),
    nameLatin: text(g.nameLatin, 'group.nameLatin'),
    village: text(g.village, 'group.village'),
    villageLatin: text(g.villageLatin, 'group.villageLatin'),
    usualSavings: amount(g.usualSavings, 'group.usualSavings'),
    schedule: g.schedule === undefined ? 'weekly' : oneOf(g.schedule, 'group.schedule', SCHEDULES),
    loanTerms: decodeTerms(g.loanTerms, 'group.loanTerms'),
    members,
    opening: decodeOpening(fields(g.opening, 'group.opening'), new Set(members.map((m) => m.id))),
  }
}

function decodeMember(value: unknown, path: string): Member {
  const m = fields(value, path)
  const id = nonEmpty(m.id, `${path}.id`)
  // Balances are looked up by member id, so an id like "constructor" would find a built-in instead.
  if (id in {}) fail(`${path}.id`, `"${id}" is reserved and cannot be a member id`)
  return {
    id,
    name: nonEmpty(m.name, `${path}.name`),
    nameLatin: text(m.nameLatin, `${path}.nameLatin`),
    aliases: list(m.aliases, `${path}.aliases`).map((a, i) => text(a, `${path}.aliases[${i}]`)),
  }
}

function decodeOpening(o: Fields, memberIds: ReadonlySet<MemberId>): Group['opening'] {
  const date = calendarDate(o.date, 'group.opening.date')
  const cash = amount(o.cash, 'group.opening.cash')
  const balances = Object.entries(fields(o.balances, 'group.opening.balances')).map(
    ([memberId, raw]): [MemberId, OpeningBalance] => {
      const path = `group.opening.balances.${memberId}`
      if (!memberIds.has(memberId)) fail(path, 'is not a member of the group')
      const b = fields(raw, path)
      return [memberId, { savings: amount(b.savings, `${path}.savings`), loan: amount(b.loan, `${path}.loan`) }]
    },
  )
  // fromEntries defines own properties, so even a "__proto__" key cannot reach the prototype.
  return { date, cash, balances: Object.fromEntries(balances) }
}

function decodeMeetings(items: unknown[], group: Group): Meeting[] {
  const memberIds = new Set(group.members.map((m) => m.id))
  const meetings = items.map((raw, i) => decodeMeeting(fields(raw, `meetings[${i}]`), `meetings[${i}]`, i + 1, memberIds))
  const repeat = firstRepeat(meetings.map((m) => m.id))
  if (repeat !== -1) fail(`meetings[${repeat}].id`, `"${meetings[repeat].id}" is used by another meeting`)
  meetings.forEach((meeting, i) => {
    const path = `meetings[${i}]`
    if (meeting.status === 'open' && i < meetings.length - 1) {
      fail(`${path}.status`, 'is open, but only the last meeting may be open')
    }
    if (meeting.status === 'open') checkUnfinished(meeting, path)
    const carried = i === 0 ? group.opening.cash : closingCash(meetings[i - 1])
    if (meeting.openingCash !== carried) {
      const source = i === 0 ? 'carried over from the paper books' : 'the previous meeting closed with'
      fail(`${path}.openingCash`, `must be ${num(carried)}, the cash ${source} (found ${num(meeting.openingCash)})`)
    }
    if (meeting.status === 'closed' && meeting.countedCash === null && expectedCash(meeting) < 0) {
      fail(`${path}.countedCash`, `is missing, and the entries alone would leave ${num(expectedCash(meeting))} in the box`)
    }
  })
  checkRepayments(meetings, group)
  return meetings
}

/** An open meeting cannot already carry the results of closing it. */
function checkUnfinished({ countedCash, closedAt, mismatchAccepted, seal }: Meeting, path: string): void {
  if (countedCash !== null) fail(`${path}.countedCash`, `must be null while the meeting is open (found ${countedCash})`)
  if (closedAt !== null) fail(`${path}.closedAt`, `must be null while the meeting is open (found ${shown(closedAt)})`)
  if (mismatchAccepted) fail(`${path}.mismatchAccepted`, 'must be false while the meeting is open')
  if (seal !== undefined) fail(`${path}.seal`, 'must be absent while the meeting is open')
}

/** Nobody can pay back more than she owes (loan and interest), counting a loan given in the same meeting. */
function checkRepayments(meetings: Meeting[], group: Group): void {
  const state: LedgerState = { version: 1, group, meetings }
  for (const member of group.members) {
    loanAccount(state, member.id).steps.forEach((step, i) => {
      if (step.repayment <= step.payable) return
      const j = meetings[i].entries.findIndex((e) => e.memberId === member.id)
      const problem = `must be at most ${num(step.payable)}, the loan and interest "${member.id}" owes (found ${num(step.repayment)})`
      fail(`meetings[${i}].entries[${j}].repayment`, problem)
    })
  }
}

function decodeMeeting(m: Fields, path: string, number: number, memberIds: ReadonlySet<MemberId>): Meeting {
  const id = nonEmpty(m.id, `${path}.id`)
  if (m.number !== number) {
    fail(`${path}.number`, `must be ${number}: meetings are numbered 1, 2, 3… in order (found ${shown(m.number)})`)
  }
  const date = calendarDate(m.date, `${path}.date`)
  const status = oneOf(m.status, `${path}.status`, STATUSES)
  const openingCash = amount(m.openingCash, `${path}.openingCash`)
  const loanTerms = decodeTerms(m.loanTerms, `${path}.loanTerms`)
  const entries = list(m.entries, `${path}.entries`).map((e, i) => decodeEntry(e, `${path}.entries[${i}]`, memberIds))
  const repeat = firstRepeat(entries.map((e) => e.memberId))
  if (repeat !== -1) {
    fail(`${path}.entries[${repeat}].memberId`, `"${entries[repeat].memberId}" already has an entry in this meeting`)
  }
  const countedCash = m.countedCash === null ? null : amount(m.countedCash, `${path}.countedCash`)
  const closedAt = m.closedAt === null ? null : timestamp(m.closedAt, `${path}.closedAt`)
  const mismatchAccepted = bool(m.mismatchAccepted, `${path}.mismatchAccepted`)
  // A seal that does not match is kept and shown as broken; only its form is checked here.
  if (m.seal !== undefined && (typeof m.seal !== 'string' || !/^[0-9a-f]{64}$/.test(m.seal))) {
    fail(`${path}.seal`, `must be 64 lowercase hex digits (found ${shown(m.seal)})`)
  }
  const seal = m.seal as string | undefined
  return { id, number, date, status, openingCash, loanTerms, entries, countedCash, closedAt, mismatchAccepted, ...(seal ? { seal } : {}) }
}

function decodeEntry(value: unknown, path: string, memberIds: ReadonlySet<MemberId>): Entry {
  const e = fields(value, path)
  const id = nonEmpty(e.id, `${path}.id`)
  const memberId = nonEmpty(e.memberId, `${path}.memberId`)
  if (!memberIds.has(memberId)) fail(`${path}.memberId`, `"${memberId}" is not a member of the group`)
  return {
    id,
    memberId,
    present: bool(e.present, `${path}.present`),
    savings: amount(e.savings, `${path}.savings`),
    repayment: amount(e.repayment, `${path}.repayment`),
    loanGiven: amount(e.loanGiven, `${path}.loanGiven`),
    at: timestamp(e.at, `${path}.at`),
    source: oneOf(e.source, `${path}.source`, SOURCES),
  }
}

/* Field decoders: each returns the typed value or throws "<path> <problem>". */

function fail(path: string, problem: string): never {
  throw new Error(`${path} ${problem}`)
}

/** A short description of a bad value for an error message. */
function shown(value: unknown): string {
  if (value === undefined) return 'nothing'
  // JSON would print Infinity as null.
  if (typeof value === 'number') return String(value)
  if (Array.isArray(value)) return 'a list'
  if (isRecord(value)) return 'an object'
  const json = JSON.stringify(value)
  return json.length > 40 ? `${json.slice(0, 40)}…` : json
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function fields(value: unknown, path: string): Fields {
  if (!isRecord(value)) fail(path, `must be an object (found ${shown(value)})`)
  return value
}

function list(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) fail(path, `must be a list (found ${shown(value)})`)
  return value
}

function text(value: unknown, path: string): string {
  if (typeof value !== 'string') fail(path, `must be text (found ${shown(value)})`)
  return value
}

function nonEmpty(value: unknown, path: string): string {
  const s = text(value, path)
  if (s.trim() === '') fail(path, 'must not be empty')
  return s
}

function amount(value: unknown, path: string): number {
  if (typeof value !== 'number' || !isValidAmount(value)) {
    fail(path, `must be whole rupees from 0 to ${num(MAX_AMOUNT)} (found ${shown(value)})`)
  }
  return value
}

function bool(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') fail(path, `must be true or false (found ${shown(value)})`)
  return value
}

function oneOf<T extends string>(value: unknown, path: string, allowed: Record<T, true>): T {
  if (typeof value !== 'string' || !Object.hasOwn(allowed, value)) {
    fail(path, `must be one of ${Object.keys(allowed).join(', ')} (found ${shown(value)})`)
  }
  return value as T
}

function calendarDate(value: unknown, path: string): string {
  if (typeof value !== 'string' || !isCalendarDate(value)) fail(path, `must be a date like 2026-11-29 (found ${shown(value)})`)
  return value
}

/** yyyy-mm-dd naming a real day (no 2026-02-30). */
function isCalendarDate(s: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!match) return false
  const [y, m, d] = match.slice(1).map(Number)
  const day = new Date(Date.UTC(y, m - 1, d))
  return day.getUTCFullYear() === y && day.getUTCMonth() === m - 1 && day.getUTCDate() === d
}

function timestamp(value: unknown, path: string): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) || Number.isNaN(Date.parse(value))) {
    fail(path, `must be a time like 2026-11-29T10:00:00.000Z (found ${shown(value)})`)
  }
  return value
}

/** Index of the first key already seen earlier in the list, or -1. */
function firstRepeat(keys: readonly string[]): number {
  const seen = new Set<string>()
  for (const [i, key] of keys.entries()) {
    if (seen.has(key)) return i
    seen.add(key)
  }
  return -1
}

/* ───────────────────────────── Storage access ───────────────────────────── */

/** `localStorage` when the browser allows it; merely reading the property throws when storage is blocked. */
function browserStorage(): StorageLike | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

/** The stored text, null when absent, undefined when the storage refuses to be read. */
function getItem(storage: StorageLike, key: string): string | null | undefined {
  try {
    return storage.getItem(key)
  } catch {
    return undefined
  }
}

/** Serialises lazily so that both serialising and storing (quota, blocked storage) fail inside one guard. */
function setItem(storage: StorageLike | null, key: string, value: () => string): boolean {
  if (!storage) return false
  try {
    storage.setItem(key, value())
    return true
  } catch {
    return false
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}
