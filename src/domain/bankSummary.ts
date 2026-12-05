/**
 * The bank summary (बैंक सारांश): the group's standing for a bank visit, with the
 * Panchasutra checklist, NRLM's five habits of a healthy self-help group.
 * Pure and deterministic; all sums come from `ledger.ts`.
 */
import type { Group, LedgerState, Meeting, Member, MemberId, Say } from '../contracts'
import { dateEn, dateHi, rupees } from './format'
import { entryFor, expectedCash, groupTotals, meetingTotals, memberBalance, openMeeting } from './ledger'
import { cashVerdict, counted, names, say, sum, titleLine, toLines, type ReportLines } from './reportParts'

export type PanchasutraId = 'meetings' | 'savings' | 'lending' | 'repayment' | 'books'

export interface PanchasutraCheck {
  id: PanchasutraId
  title: Say
  ok: boolean
  reason: Say
}

/** Thresholds behind the Panchasutra checklist. */
export const PANCHASUTRA_RULES = {
  /** At least a month of weekly meetings. */
  minMeetings: 4,
  /** Weekly meetings may skip one week, no more (between meetings, and since the last one). */
  maxGapDays: 14,
  minAttendancePct: 80,
  /** Present member-meetings that saved the full usual amount. */
  minSavingsPct: 80,
  /** Share of the group's money (cash + loans) out on loan to members. */
  minLentPct: 50,
  /** A borrower with no instalment and no new loan for this many meetings is overdue. */
  overdueAfterMeetings: 4,
} as const

export interface BankSummary {
  /** yyyy-mm-dd; only meetings closed on or before it count. */
  asOf: string
  members: number
  meetingsHeld: number
  /** First and last meeting counted; null before the first. */
  period: { from: string; to: string } | null
  /** Present member-meetings ÷ (members × meetings held), whole %, rounded down. */
  attendancePct: number
  /** Present member-meetings that saved at least the usual amount, whole %, rounded down. */
  savingsRegularityPct: number
  totalSavings: number
  loansOutstanding: number
  /** Members with a loan outstanding. */
  borrowers: number
  loansGiven: number
  repaymentsReceived: number
  /** The part of those repayments that was interest: the group's earnings on its loans. */
  interestEarned: number
  cashInBox: number
  /** loans ÷ (loans + cash), whole %: how much of the group's money is working. */
  lentPct: number
  /** The five Panchasutra checks, in order. */
  checks: PanchasutraCheck[]
  /** How many checks are ok. */
  passed: number
  lines: ReportLines
}

type BankFigures = Omit<BankSummary, 'checks' | 'passed' | 'lines'>

/** The group's standing for a bank visit, from the books as closed on `asOf` (an open meeting is not yet final). */
export function bankSummary(state: LedgerState, asOf: string): BankSummary {
  const { group } = state
  const held = heldMeetings(state, asOf)
  const books: LedgerState = { ...state, meetings: held }
  const totals = groupTotals(books)
  const present = held.flatMap((m) => m.entries.filter((e) => e.present))
  const perMeeting = held.map(meetingTotals)
  const borrowers = group.members.filter((m) => memberBalance(books, m.id).loan > 0)
  const first = held.at(0)
  const last = held.at(-1)
  const figures: BankFigures = {
    asOf,
    members: group.members.length,
    meetingsHeld: held.length,
    period: first && last ? { from: first.date, to: last.date } : null,
    attendancePct: percent(present.length, group.members.length * held.length),
    savingsRegularityPct: percent(present.filter((e) => e.savings >= group.usualSavings).length, present.length),
    totalSavings: totals.savings,
    loansOutstanding: totals.loans,
    borrowers: borrowers.length,
    loansGiven: sum(perMeeting.map((t) => t.loanGiven)),
    repaymentsReceived: sum(perMeeting.map((t) => t.repayment)),
    interestEarned: totals.interestEarned,
    cashInBox: totals.cash,
    lentPct: percent(totals.loans, totals.loans + totals.cash),
  }
  const checks = [
    meetingsCheck(held, asOf, figures.attendancePct),
    savingsCheck(present.length, figures.savingsRegularityPct, group.usualSavings),
    lendingCheck(figures.loansOutstanding, figures.lentPct),
    repaymentCheck(held, borrowers),
    booksCheck(state, held, asOf),
  ]
  const passed = checks.filter((c) => c.ok).length
  return { ...figures, checks, passed, lines: bankLines(group, figures, checks, passed) }
}

/** The books as they stood on `asOf`: closed meetings up to that day (the ledger is chronological). */
function heldMeetings(state: LedgerState, asOf: string): Meeting[] {
  const end = state.meetings.findIndex((m) => m.status !== 'closed' || m.date > asOf)
  return end === -1 ? state.meetings : state.meetings.slice(0, end)
}

/* ───────────────────────────── Panchasutra ───────────────────────────── */

const PANCHASUTRA_TITLES: Readonly<Record<PanchasutraId, Say>> = {
  meetings: say('नियमित बैठक', 'Regular meetings'),
  savings: say('नियमित बचत', 'Regular savings'),
  lending: say('नियमित आंतरिक लेन-देन', 'Regular inter-loaning'),
  repayment: say('समय पर कर्ज़ वापसी', 'Timely repayment'),
  books: say('हिसाब-किताब पूरा', 'Up-to-date books'),
}

function check(id: PanchasutraId, ok: boolean, reason: Say): PanchasutraCheck {
  return { id, title: { ...PANCHASUTRA_TITLES[id] }, ok, reason }
}

function meetingsCheck(held: readonly Meeting[], asOf: string, attendancePct: number): PanchasutraCheck {
  const failed = (reason: Say) => check('meetings', false, reason)
  const last = held.at(-1)
  if (!last) return failed(say('अभी कोई बैठक नहीं हुई', 'No meetings held yet'))
  const gap = Math.max(0, ...held.slice(1).map((m, i) => dayNumber(m.date) - dayNumber(held[i].date)))
  if (gap > PANCHASUTRA_RULES.maxGapDays) {
    return failed(say(`बैठकों के बीच ${gap} दिन का अंतर रहा`, `There was a ${gap}-day gap between meetings`))
  }
  const since = dayNumber(asOf) - dayNumber(last.date)
  if (since > PANCHASUTRA_RULES.maxGapDays) {
    return failed(say(`पिछली बैठक ${since} दिन पहले हुई थी`, `The last meeting was ${since} days ago`))
  }
  if (held.length < PANCHASUTRA_RULES.minMeetings) {
    return failed(
      say(`अभी केवल ${counted(held.length, 'बैठक हुई है', 'बैठकें हुई हैं')}`, `Only ${counted(held.length, 'meeting', 'meetings')} so far`),
    )
  }
  if (attendancePct < PANCHASUTRA_RULES.minAttendancePct) {
    return failed(say(`हाज़िरी केवल ${attendancePct}%`, `Attendance is only ${attendancePct}%`))
  }
  return check(
    'meetings',
    true,
    say(`${held.length} बैठकें समय पर, हाज़िरी ${attendancePct}%`, `${held.length} meetings on schedule, ${attendancePct}% attendance`),
  )
}

function savingsCheck(presentCount: number, pct: number, usual: number): PanchasutraCheck {
  if (presentCount === 0) return check('savings', false, say('अभी कोई बचत दर्ज नहीं', 'No savings recorded yet'))
  const full = rupees(usual)
  return pct >= PANCHASUTRA_RULES.minSavingsPct
    ? check('savings', true, say(`पूरी बचत (${full}) ${pct}% बार जमा हुई`, `Full savings (${full}) paid ${pct}% of the time`))
    : check('savings', false, say(`पूरी बचत (${full}) केवल ${pct}% बार जमा हुई`, `Full savings (${full}) paid only ${pct}% of the time`))
}

function lendingCheck(loans: number, lentPct: number): PanchasutraCheck {
  if (loans <= 0) {
    return check('lending', false, say('किसी सदस्य पर कर्ज़ नहीं, सारा पैसा पेटी में है', 'No member has a loan; all the money sits in the box'))
  }
  return lentPct >= PANCHASUTRA_RULES.minLentPct
    ? check('lending', true, say(`समूह का ${lentPct}% पैसा सदस्यों को कर्ज़ में दिया गया है`, `${lentPct}% of the group's money is lent to members`))
    : check('lending', false, say(`केवल ${lentPct}% पैसा कर्ज़ में, बाकी पेटी में पड़ा है`, `Only ${lentPct}% is lent out; the rest sits in the box`))
}

function repaymentCheck(held: readonly Meeting[], borrowers: readonly Member[]): PanchasutraCheck {
  if (borrowers.length === 0) return check('repayment', true, say('कोई कर्ज़ बाकी नहीं', 'No loans outstanding'))
  const limit = PANCHASUTRA_RULES.overdueAfterMeetings
  const overdue = borrowers.filter((m) => meetingsSinceLoanActivity(held, m.id) >= limit)
  if (overdue.length > 0) {
    const who = names(overdue)
    return check(
      'repayment',
      false,
      say(`${limit} या ज़्यादा बैठकों से किस्त नहीं आई: ${who.hi}`, `No instalment for ${limit} or more meetings: ${who.en}`),
    )
  }
  return check(
    'repayment',
    true,
    say(`कोई किस्त बकाया नहीं (${borrowers.length} कर्ज़दार)`, `No instalment overdue (${counted(borrowers.length, 'borrower', 'borrowers')})`),
  )
}

/** Meetings since the member last repaid or took a loan; all of them if she never did (an opening loan). */
function meetingsSinceLoanActivity(held: readonly Meeting[], memberId: MemberId): number {
  const last = held.findLastIndex((m) => {
    const entry = entryFor(m, memberId)
    return entry !== undefined && (entry.repayment > 0 || entry.loanGiven > 0)
  })
  return held.length - 1 - last
}

function booksCheck(state: LedgerState, held: readonly Meeting[], asOf: string): PanchasutraCheck {
  const failed = (reason: Say) => check('books', false, reason)
  const last = held.at(-1)
  if (!last) return failed(say('अभी कोई बैठक नहीं हुई', 'No meetings held yet'))
  const open = openMeeting(state)
  if (open && open.date < asOf) {
    return failed(
      say(`बैठक ${open.number} (${dateHi(open.date)}) अभी तक बंद नहीं हुई`, `Meeting ${open.number} (${dateEn(open.date)}) was never closed`),
    )
  }
  const size = state.group.members.length
  const incomplete = held.findLast((m) => meetingTotals(m).recorded < size)
  if (incomplete) {
    const missing = size - meetingTotals(incomplete).recorded
    return failed(
      say(
        `बैठक ${incomplete.number} में ${counted(missing, 'सदस्य', 'सदस्यों')} की एंट्री नहीं हुई`,
        `${counted(missing, 'member', 'members')} not recorded in meeting ${incomplete.number}`,
      ),
    )
  }
  if (last.countedCash === null) return failed(say('पिछली बैठक की नकद गिनती दर्ज नहीं', "The last meeting's cash count is missing"))
  const difference = last.countedCash - expectedCash(last)
  if (difference !== 0) {
    const off = cashVerdict(difference)
    return failed(say(`पिछली बैठक में पेटी में ${off.hi} निकले`, `Cash was ${off.en} at the last meeting`))
  }
  return check(
    'books',
    true,
    say(
      `${counted(held.length, 'बैठक', 'बैठकों')} की पूरी एंट्री, नकद हिसाब मिला हुआ`,
      `${counted(held.length, 'meeting', 'meetings')} fully recorded, cash matches`,
    ),
  )
}

/* ───────────────────────────── Text ───────────────────────────── */

function bankLines(group: Group, f: BankFigures, checks: readonly PanchasutraCheck[], passed: number): ReportLines {
  const period = periodText(f.period)
  return toLines([
    titleLine('बैंक सारांश', 'Bank summary', group),
    say(`${dateHi(f.asOf)} तक`, `As of ${dateEn(f.asOf)}`),
    say(`सदस्य: ${f.members}`, `Members: ${f.members}`),
    say(`बैठकें: ${f.meetingsHeld}${period.hi}`, `Meetings held: ${f.meetingsHeld}${period.en}`),
    say(`हाज़िरी: ${f.attendancePct}%`, `Attendance: ${f.attendancePct}%`),
    say(`नियमित बचत: ${f.savingsRegularityPct}%`, `Savings regularity: ${f.savingsRegularityPct}%`),
    say(`कुल बचत: ${rupees(f.totalSavings)}`, `Total savings: ${rupees(f.totalSavings)}`),
    say(
      `कर्ज़ बाकी: ${rupees(f.loansOutstanding)} (${f.borrowers} कर्ज़दार)`,
      `Loans outstanding: ${rupees(f.loansOutstanding)} (${counted(f.borrowers, 'borrower', 'borrowers')})`,
    ),
    say(`नया कर्ज़ दिया: ${rupees(f.loansGiven)}`, `Loans given: ${rupees(f.loansGiven)}`),
    say(`किस्त वापसी: ${rupees(f.repaymentsReceived)}`, `Repayments received: ${rupees(f.repaymentsReceived)}`),
    ...(f.interestEarned > 0
      ? [say(`ब्याज की कमाई: ${rupees(f.interestEarned)}`, `Interest earned: ${rupees(f.interestEarned)}`)]
      : []),
    say(`पेटी में: ${rupees(f.cashInBox)}`, `Cash in box: ${rupees(f.cashInBox)}`),
    say(`पंचसूत्र: ${checks.length} में से ${passed} ठीक`, `Panchasutra: ${passed} of ${checks.length} met`),
    ...checks.map((c) =>
      say(
        `${c.title.hi} — ${c.ok ? 'ठीक' : 'ध्यान दें'}: ${c.reason.hi}`,
        `${c.title.en} — ${c.ok ? 'met' : 'needs attention'}: ${c.reason.en}`,
      ),
    ),
  ])
}

function periodText(period: BankFigures['period']): Say {
  if (!period) return say('', '')
  if (period.from === period.to) return say(` (${dateHi(period.from)})`, ` (${dateEn(period.from)})`)
  return say(` (${dateHi(period.from)} से ${dateHi(period.to)})`, ` (${dateEn(period.from)} to ${dateEn(period.to)})`)
}

/** Whole percent, rounded down so 100% means every single one; 0 when there is nothing to count. */
function percent(part: number, whole: number): number {
  return whole > 0 ? Math.floor((part * 100) / whole) : 0
}

/** Days since the epoch for a yyyy-mm-dd date, for day differences. */
function dayNumber(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86_400_000
}
