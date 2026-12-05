/**
 * The monthly SHG grading sheet (मासिक ग्रेडिंग), in the state format: DAY-NRLM's
 * "SHG Grading Format: Monthly Grading" as the Tripura SRLM guiding note lays it out.
 * Cadres still fill it by hand in places until LokOS runs; here it fills itself from the books.
 *
 * The state sheet has 8 indicators. Bolti Bahi keeps the group's own books, not its bank
 * or federation loans, so indicators 7 (repayment to the federation) and 8 (bank loan
 * repayment) are left out. The sheet itself gives the weights for that case: indicators
 * 5 and 6 carry 30 marks each, so the total stays 100.
 *
 * Marks = percentage × maximum ÷ 100. Grades on the total: 90–100 A+, 80–89 A, 70–79 B+,
 * 60–69 B, 59 and below C. Pure and deterministic.
 */
import type { LedgerState, MeetingSchedule, MemberId, Say } from '../contracts'
import { monthEn, monthHi, rupees } from './format'
import { loanAccount, type LoanStep } from './loans'
import { say, titleLine, toLines, type ReportLines } from './reportParts'

export type GradingId = 'meetings' | 'attendance' | 'savings' | 'books' | 'principal' | 'interest'
export type GradeBand = 'A+' | 'A' | 'B+' | 'B' | 'C'

export interface GradingRow {
  id: GradingId
  /** The indicator's number on the state sheet. */
  no: number
  title: Say
  max: number
  /** 0–100, rounded down. */
  pct: number
  /** pct × max ÷ 100, to one decimal. */
  marks: number
  /** The figures behind the percentage, in words. */
  basis: Say
}

export interface Grading {
  /** yyyy-mm */
  month: string
  meetingsHeld: number
  meetingsScheduled: number
  rows: GradingRow[]
  /** Out of 100, to one decimal. */
  total: number
  band: GradeBand
  bandLabel: Say
  notes: Say[]
  lines: ReportLines
}

/** Meetings a month should have, by the group's schedule (NRLM counts four for weekly groups). */
export const SCHEDULED_PER_MONTH: Readonly<Record<MeetingSchedule, number>> = { weekly: 4, fortnightly: 2, monthly: 1 }

const BANDS: readonly { min: number; band: GradeBand; label: Say }[] = [
  { min: 90, band: 'A+', label: say('उत्कृष्ट', 'Excellent') },
  { min: 80, band: 'A', label: say('अच्छा', 'Good') },
  { min: 70, band: 'B+', label: say('संतोषजनक', 'Satisfactory') },
  { min: 60, band: 'B', label: say('ध्यान देना है', 'Needs attention') },
  { min: 0, band: 'C', label: say('तुरंत ध्यान देना है', 'Needs urgent attention') },
]

/** Months with at least one meeting, newest first. */
export function gradingMonths(state: LedgerState): string[] {
  return [...new Set(state.meetings.map((m) => m.date.slice(0, 7)))].reverse()
}

/** The month to show first: the newest with a closed meeting (a month with only an open meeting has nothing to grade yet). */
export function latestGradedMonth(state: LedgerState): string | undefined {
  return state.meetings.findLast((m) => m.status === 'closed')?.date.slice(0, 7) ?? gradingMonths(state)[0]
}

export function grading(state: LedgerState, month: string): Grading {
  const { group } = state
  const inMonth = state.meetings.filter((m) => m.date.slice(0, 7) === month)
  const held = inMonth.filter((m) => m.status === 'closed')
  const open = inMonth.filter((m) => m.status === 'open')
  const scheduled = SCHEDULED_PER_MONTH[group.schedule]
  const members = group.members.length
  const heldIds = new Set(held.map((m) => m.id))

  const present = held.reduce((n, m) => n + m.entries.filter((e) => e.present).length, 0)
  const deposited = held.reduce((n, m) => n + m.entries.reduce((a, e) => a + Math.min(e.savings, group.usualSavings), 0), 0)
  const required = group.usualSavings * members * held.length
  const repaid = repayments(state, month, heldIds)

  const rows: GradingRow[] = [
    row('meetings', 1, say('नियमित बैठक', 'Regularity of meetings'), 10, ratio(held.length, scheduled), say(
      `${held.length} बैठकें हुईं, ${scheduled} ज़रूरी`,
      `${held.length} meetings held, ${scheduled} due`,
    )),
    row('attendance', 2, say('सदस्यों की नियमित हाज़िरी', "Regularity of members' attendance"), 10, ratio(present, members * held.length), say(
      `${present}/${members * held.length} हाज़िरी`,
      `${present} of ${members * held.length} attendances`,
    )),
    row('savings', 3, say('नियमित बचत', 'Regularity of savings'), 10, required === 0 ? (held.length > 0 ? 100 : 0) : ratio(deposited, required), say(
      `${rupees(deposited)}/${rupees(required)} ज़रूरी बचत जमा`,
      `${rupees(deposited)} of ${rupees(required)} compulsory savings deposited`,
    )),
    row('books', 4, say('हिसाब समय पर दर्ज', 'Books updated for the month'), 10, held.length > 0 && open.length === 0 ? 100 : 0,
      held.length === 0
        ? say('इस महीने कोई बैठक बंद नहीं हुई', 'No meeting was closed this month')
        : open.length > 0
          ? say('एक बैठक अभी खुली है', 'A meeting is still open')
          : say('हर बैठक की पूरी एंट्री, बैठक बंद', 'Every meeting fully recorded and closed'),
    ),
    row('principal', 5, say('सदस्यों से मूलधन वापसी', 'Principal repayment by members'), 30, repaid.principal.pct,
      repaid.principal.demand === 0
        ? say('इस महीने कोई किस्त बाकी नहीं थी', 'No principal was due this month')
        : say(`${rupees(repaid.principal.paid)}/${rupees(repaid.principal.demand)} बकाया मूलधन चुकाया`, `${rupees(repaid.principal.paid)} of ${rupees(repaid.principal.demand)} principal due was paid`),
    ),
    row('interest', 6, say('सदस्यों से ब्याज वापसी', 'Interest repayment by members'), 30, repaid.interest.pct,
      repaid.interest.demand === 0
        ? say('इस महीने कोई ब्याज बाकी नहीं था', 'No interest was due this month')
        : say(`${rupees(repaid.interest.paid)}/${rupees(repaid.interest.demand)} बकाया ब्याज चुकाया`, `${rupees(repaid.interest.paid)} of ${rupees(repaid.interest.demand)} interest due was paid`),
    ),
  ]
  const total = round1(rows.reduce((n, r) => n + r.marks, 0))
  const { band, label } = BANDS.find((b) => Math.floor(total) >= b.min) ?? BANDS[BANDS.length - 1]
  const notes: Say[] = [
    say(
      'बैंक और संघ (VO/CLF) के कर्ज़ इस ऐप में नहीं हैं, इसलिए सूचक 7 और 8 छोड़े गए; राज्य के प्रारूप के अनुसार तब सूचक 5 और 6 को 30-30 अंक मिलते हैं।',
      'Bank and federation (VO/CLF) loans are not kept in this app, so indicators 7 and 8 are left out; the state format then gives indicators 5 and 6 30 marks each.',
    ),
  ]
  for (const m of open) {
    notes.push(say(`बैठक ${m.number} अभी खुली है; बंद होने पर गिनी जाएगी।`, `Meeting ${m.number} is still open; it counts once closed.`))
  }
  const month_ = say(monthHi(month), monthEn(month))
  const grade = say(`${band} (${label.hi})`, `${band} (${label.en})`)
  const lines = toLines([
    titleLine('मासिक ग्रेडिंग', 'Monthly grading', group),
    month_,
    ...rows.map((r) =>
      say(`${r.no}. ${r.title.hi}: ${r.basis.hi} — ${r.marks}/${r.max}`, `${r.no}. ${r.title.en}: ${r.basis.en} — ${r.marks}/${r.max}`),
    ),
    say(`कुल: ${total}/100 — ग्रेड ${grade.hi}`, `Total: ${total}/100 — grade ${grade.en}`),
    ...notes,
  ])
  return { month, meetingsHeld: held.length, meetingsScheduled: scheduled, rows, total, band, bandLabel: label, notes, lines }
}

function row(id: GradingId, no: number, title: Say, max: number, pct: number, basis: Say): GradingRow {
  return { id, no, title, max, pct, marks: round1((pct * max) / 100), basis }
}

/** Whole percent, rounded down, at most 100; 0 when there is nothing to divide by. */
function ratio(part: number, whole: number): number {
  return whole > 0 ? Math.min(100, Math.floor((part * 100) / whole)) : 0
}

const round1 = (n: number) => Math.round(n * 10) / 10

interface Collection {
  /** What fell due: overdue at the month's start plus what fell due at its meetings. */
  demand: number
  /** Paid against it; paying ahead does not count, as on the state sheet. */
  paid: number
  pct: number
}

/** Principal and interest due and collected in the month, member by member. */
function repayments(state: LedgerState, month: string, heldIds: ReadonlySet<string>) {
  const principal = { demand: 0, paid: 0 }
  const interest = { demand: 0, paid: 0 }
  for (const { id } of state.group.members) {
    const { start, steps } = monthSteps(state, id, month, heldIds)
    const p = { demand: start?.principalDue ?? 0, paid: 0 }
    const i = { demand: start?.interestDue ?? 0, paid: 0 }
    for (const s of steps) {
      p.demand += s.principalDemand
      p.paid += s.principalPaid
      i.demand += s.interestCharged
      i.paid += s.interestPaid
    }
    principal.demand += p.demand
    principal.paid += Math.min(p.paid, p.demand)
    interest.demand += i.demand
    interest.paid += Math.min(i.paid, i.demand)
  }
  const done = (c: { demand: number; paid: number }): Collection => ({ ...c, pct: c.demand === 0 ? 100 : ratio(c.paid, c.demand) })
  return { principal: done(principal), interest: done(interest) }
}

/** Her loan step just before the month (what was overdue going in), and her steps at the month's closed meetings. */
function monthSteps(state: LedgerState, memberId: MemberId, month: string, heldIds: ReadonlySet<string>) {
  const all = loanAccount(state, memberId).steps
  const before = all.filter((s) => s.date.slice(0, 7) < month)
  const steps: LoanStep[] = all.filter((s) => heldIds.has(s.meetingId))
  return { start: before.at(-1), steps }
}
