/**
 * Tamper-evident seals (मुहर) on closed meetings.
 *
 * When a meeting closes, its seal is the SHA-256 of everything recorded in it plus the seal of the
 * meeting before (the first meeting links to the group's paper-book opening, which locks then).
 * Change one rupee in a closed meeting, or its date, or who was present, and that meeting's seal no
 * longer matches. Rewrite the seal too, and the next meeting's no longer does. The minutes carry
 * each seal's short code, so the copy shared on WhatsApp the same day is an outside witness.
 *
 * Nothing here blocks an edit: the books still open, and the break is shown. Pure and deterministic.
 */
import type { Group, LedgerState, Meeting, Say } from '../contracts'
import { say } from './reportParts'
import { sha256 } from './sha256'

const VERSION = 'bolti-bahi-seal-v1'

/** The start of the chain: the group and its opening from the paper books. Zero balances are left out, so adding a member later changes nothing. */
export function genesis(group: Group): string {
  const balances = Object.entries(group.opening.balances)
    .filter(([, b]) => b.savings > 0 || b.loan > 0)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([id, b]) => [id, b.savings, b.loan])
  return sha256(JSON.stringify([VERSION, group.id, group.opening.date, group.opening.cash, balances]))
}

/** The seal of a closed meeting that follows `previous`. Fields are listed one by one, so key order in a file never matters. */
export function sealOf(meeting: Meeting, previous: string): string {
  const t = meeting.loanTerms
  return sha256(
    JSON.stringify([
      previous,
      meeting.id,
      meeting.number,
      meeting.date,
      meeting.openingCash,
      [t.monthlyRate, t.method, t.months],
      meeting.entries.map((e) => [e.id, e.memberId, e.present, e.savings, e.repayment, e.loanGiven, e.at, e.source]),
      meeting.countedCash,
      meeting.closedAt,
      meeting.mismatchAccepted,
    ]),
  )
}

/**
 * Walks the closed meetings in order. Each is checked against the seal stored on the meeting before
 * it, so a break points at the meeting that changed. Returns the link a newly closed meeting chains from.
 */
function walk(state: LedgerState, visit: (meeting: Meeting, expected: string) => void = () => {}): string {
  let link = genesis(state.group)
  for (const meeting of state.meetings) {
    if (meeting.status !== 'closed') break
    const expected = sealOf(meeting, link)
    visit(meeting, expected)
    link = meeting.seal ?? expected
  }
  return link
}

/** The seal for the open meeting as it closes now (`meeting` already carries its closing fields). */
export function sealForClosing(state: LedgerState, meeting: Meeting): string {
  return sealOf(meeting, walk(state))
}

export type SealState = 'sealed' | 'broken' | 'unsealed' | 'open'

export interface SealCheck {
  /** By meeting id. */
  states: ReadonlyMap<string, SealState>
  sealed: number
  /** Closed before seals existed. */
  unsealed: number
  /** Numbers of the meetings whose seal no longer matches, oldest first. */
  broken: number[]
  ok: boolean
}

export function checkSeals(state: LedgerState): SealCheck {
  const states = new Map<string, SealState>(state.meetings.map((m) => [m.id, m.status === 'open' ? 'open' : 'unsealed']))
  const broken: number[] = []
  let sealed = 0
  walk(state, (meeting, expected) => {
    if (!meeting.seal) return
    if (meeting.seal === expected) {
      sealed += 1
      states.set(meeting.id, 'sealed')
    } else {
      broken.push(meeting.number)
      states.set(meeting.id, 'broken')
    }
  })
  const unsealed = [...states.values()].filter((s) => s === 'unsealed').length
  return { states, sealed, unsealed, broken, ok: broken.length === 0 }
}

/** The seal's short code, as read out and shared: "3F9A-0C21". */
export function sealCode(seal: string): string {
  return `${seal.slice(0, 4)}-${seal.slice(4, 8)}`.toUpperCase()
}

/** The minutes' last line for a meeting. Null while it is open. */
export function sealLine(meeting: Meeting, sealState: SealState | undefined): Say | null {
  if (sealState === 'open' || meeting.status === 'open') return null
  if (!meeting.seal || sealState === 'unsealed') return say('मुहर: नहीं (सील से पहले बंद हुई)', 'Seal: none (closed before seals)')
  const code = sealCode(meeting.seal)
  return sealState === 'broken'
    ? say(`मुहर ${code} टूटी: बंद होने के बाद यह बैठक बदली गई`, `Seal ${code} broken: this meeting was changed after it closed`)
    : say(`मुहर: ${code}`, `Seal: ${code}`)
}

/** One line for the books and the dashboard. */
export function sealSummary(check: SealCheck): Say {
  if (check.broken.length > 0) {
    const list = check.broken.join(', ')
    return say(`मुहर टूटी: बैठक ${list} बंद होने के बाद बदली गई`, `Seal broken: meeting ${list} changed after closing`)
  }
  if (check.sealed === 0) return say('अभी कोई मुहर नहीं', 'No sealed meetings yet')
  return say(`सभी ${check.sealed} बंद बैठकों की मुहर सही है`, `All ${check.sealed} closed meetings match their seals`)
}
