/**
 * Read-only reports over the ledger for the Books screen: meeting minutes
 * (कार्यवाही), the savings ledger (बचत खाता), the loan ledger (कर्ज़ खाता) and the
 * cash book (रोकड़ बही), plus helpers to share or speak any report. The bank
 * summary and the member passbook live in their own modules and are
 * re-exported here, so every report comes from this one import.
 *
 * Pure and deterministic; all sums come from `ledger.ts`. Text comes as
 * parallel Hindi/English lines with ₹ amounts, for reading, printing and Web Share.
 */
import type { Entry, Group, LedgerState, Meeting, Member, MemberId, Say } from '../contracts'
import { dateEn, dateHi, rupees, weekdayEn, weekdayHi } from './format'
import { cashInBox, closingCash, entryFor, expectedCash, meetingTotals, memberBalance, memberEntries } from './ledger'
import { loanAccount, loanStep, termsText } from './loans'
import { checkSeals, sealLine, type SealCheck } from './seal'
import {
  cashVerdict,
  counted,
  groupLine,
  joined,
  labelled,
  meetingRef,
  names,
  openingOf,
  say,
  sentences,
  sum,
  titleLine,
  toLines,
  type MeetingRef,
  type ReportLines,
} from './reportParts'

export { bankSummary, PANCHASUTRA_RULES, type BankSummary, type PanchasutraCheck, type PanchasutraId } from './bankSummary'
export { passbook, type Passbook, type PassbookEntry } from './passbook'
export type { MeetingRef, ReportLines } from './reportParts'

/* ───────────────────────────── Minutes (कार्यवाही) ───────────────────────────── */

/** "बैठक 4 — रविवार, 22 नवंबर 2026" / "Meeting 4 — Sunday, 22 Nov 2026", marked while the meeting is open. */
export function meetingTitle(meeting: Meeting): Say {
  const hi = `बैठक ${meeting.number} — ${weekdayHi(meeting.date)}, ${dateHi(meeting.date)}`
  const en = `Meeting ${meeting.number} — ${weekdayEn(meeting.date)}, ${dateEn(meeting.date)}`
  return meeting.status === 'open' ? say(`${hi} (चल रही है)`, `${en} (in progress)`) : say(hi, en)
}

/**
 * The minutes of one meeting: group, date, attendance, savings, instalments,
 * each new loan as a group resolution, and the cash count. Empty for an unknown meeting.
 */
export function minutes(state: LedgerState, meetingId: string, seals: SealCheck = checkSeals(state)): ReportLines {
  const meeting = state.meetings.find((m) => m.id === meetingId)
  if (!meeting) return toLines([])
  const recorded = roster(state.group, meeting)
  const seal = sealLine(meeting, seals.states.get(meeting.id))
  return toLines([
    groupLine(state.group),
    meetingTitle(meeting),
    attendanceLine(state.group, meeting),
    savingsLine(recorded),
    repaymentLine(state, meeting, recorded),
    ...loanLines(recorded),
    ...cashLines(meeting),
    ...(seal ? [seal] : []),
  ])
}

interface MemberEntry {
  member: Member
  entry: Entry
}

/** The meeting's entries in member-list order, each with its member. */
function roster(group: Group, meeting: Meeting): MemberEntry[] {
  return group.members.flatMap((member) => {
    const entry = entryFor(meeting, member.id)
    return entry ? [{ member, entry }] : []
  })
}

type Presence = 'present' | 'absent' | 'unrecorded'

function presence(meeting: Meeting, memberId: MemberId): Presence {
  const entry = entryFor(meeting, memberId)
  if (!entry) return 'unrecorded'
  return entry.present ? 'present' : 'absent'
}

function attendanceLine(group: Group, meeting: Meeting): Say {
  const closed = meeting.status === 'closed'
  const statusOf = (m: Member) => presence(meeting, m.id)
  const present = group.members.filter((m) => statusOf(m) === 'present').length
  // Once a meeting is closed a member with no entry was not there; while it is open she may still come.
  const absent = group.members.filter((m) => statusOf(m) === 'absent' || (closed && statusOf(m) === 'unrecorded'))
  const pending = closed ? [] : group.members.filter((m) => statusOf(m) === 'unrecorded')
  const clauses = [say(`हाज़िरी: ${present}/${group.members.length}`, `Attendance: ${present}/${group.members.length}`)]
  if (absent.length > 0) clauses.push(labelled('गैरहाज़िर', 'Absent', names(absent)))
  if (pending.length > 0) clauses.push(labelled('एंट्री बाकी', 'Not yet recorded', names(pending)))
  if (absent.length + pending.length === 0) clauses.push(say('सभी हाज़िर', 'Everyone present'))
  return sentences(clauses)
}

function savingsLine(recorded: readonly MemberEntry[]): Say {
  const savers = recorded.filter(({ entry }) => entry.savings > 0)
  if (savers.length === 0) return say('बचत: कोई नहीं।', 'Savings: none.')
  const total = rupees(sum(savers.map(({ entry }) => entry.savings)))
  return say(
    `बचत: ${counted(savers.length, 'सदस्य', 'सदस्यों')} से कुल ${total}।`,
    `Savings: ${total} from ${counted(savers.length, 'member', 'members')}.`,
  )
}

/** "किस्त: मीना देवी ₹500 (ब्याज ₹16)…": each instalment, with the part that paid interest. */
function repaymentLine(state: LedgerState, meeting: Meeting, recorded: readonly MemberEntry[]): Say {
  const payers = recorded.filter(({ entry }) => entry.repayment > 0)
  if (payers.length === 0) return say('किस्त: कोई नहीं।', 'Instalments: none.')
  const interest = payers.map(({ member }) => loanStep(state, member.id, meeting.id)?.interestPaid ?? 0)
  const each = payers.map(({ member, entry }, i) => {
    const paid = rupees(entry.repayment)
    const part = interest[i] > 0 ? say(` (ब्याज ${rupees(interest[i])})`, ` (interest ${rupees(interest[i])})`) : say('', '')
    return say(`${member.name} ${paid}${part.hi}`, `${member.nameLatin} ${paid}${part.en}`)
  })
  const clauses = [labelled('किस्त', 'Instalments', joined(each))]
  const totalInterest = sum(interest)
  if (payers.length > 1) {
    const total = rupees(sum(payers.map(({ entry }) => entry.repayment)))
    clauses.push(
      totalInterest > 0
        ? say(`कुल ${total}, जिसमें ब्याज ${rupees(totalInterest)}`, `Total ${total}, of which interest ${rupees(totalInterest)}`)
        : say(`कुल ${total}`, `Total ${total}`),
    )
  }
  return sentences(clauses)
}

function loanLines(recorded: readonly MemberEntry[]): Say[] {
  const loans = recorded.filter(({ entry }) => entry.loanGiven > 0)
  if (loans.length === 0) return [say('नया कर्ज़: कोई नहीं।', 'New loans: none.')]
  return loans.map(({ member, entry }) =>
    say(
      `समूह की मंज़ूरी से ${member.name} को ${rupees(entry.loanGiven)} का कर्ज़ दिया गया।`,
      `With the group's approval, ${member.nameLatin} was given a loan of ${rupees(entry.loanGiven)}.`,
    ),
  )
}

function cashLines(meeting: Meeting): Say[] {
  const opening = rupees(meeting.openingCash)
  const expected = expectedCash(meeting)
  const { countedCash } = meeting
  if (meeting.status === 'open') {
    return [
      say(
        `पेटी: शुरू में ${opening}, अभी होने चाहिए ${rupees(expected)} — गिनती बाकी।`,
        `Cash box: opening ${opening}, expected now ${rupees(expected)} — not counted yet.`,
      ),
    ]
  }
  if (countedCash === null) {
    return [
      say(
        `पेटी: शुरू में ${opening}, होने चाहिए ${rupees(expected)} — गिनती दर्ज नहीं।`,
        `Cash box: opening ${opening}, expected ${rupees(expected)} — count not recorded.`,
      ),
    ]
  }
  const verdict = cashVerdict(countedCash - expected)
  const lines = [
    say(
      `पेटी: शुरू में ${opening}, होने चाहिए ${rupees(expected)}, गिने गए ${rupees(countedCash)} — ${verdict.hi}।`,
      `Cash box: opening ${opening}, expected ${rupees(expected)}, counted ${rupees(countedCash)} — ${verdict.en}.`,
    ),
  ]
  if (meeting.mismatchAccepted && countedCash !== expected) {
    lines.push(say('अंतर दर्ज करके बैठक बंद की गई।', 'Closed with the difference noted.'))
  }
  return lines
}

/* ───────────────────────────── Savings ledger (बचत खाता) ───────────────────────────── */

/** One member in one meeting; the row holds null where she has no entry. */
export interface SavingsCell {
  amount: number
  present: boolean
}

export interface SavingsRow {
  member: Member
  opening: number
  /** Aligned with `SavingsLedger.meetings`. */
  perMeeting: (SavingsCell | null)[]
  /** Her savings balance: opening plus every meeting. */
  total: number
}

export interface SavingsLedger {
  /** The columns, oldest first, an open meeting included. */
  meetings: MeetingRef[]
  /** One per member, in member-list order. */
  rows: SavingsRow[]
  totals: { opening: number; perMeeting: number[]; total: number }
  lines: ReportLines
}

export function savingsLedger(state: LedgerState): SavingsLedger {
  const { group, meetings } = state
  const rows = group.members.map(
    (member): SavingsRow => ({
      member,
      opening: openingOf(group, member.id).savings,
      perMeeting: meetings.map((meeting) => {
        const entry = entryFor(meeting, member.id)
        return entry ? { amount: entry.savings, present: entry.present } : null
      }),
      total: memberBalance(state, member.id).savings,
    }),
  )
  const totals = {
    opening: sum(rows.map((r) => r.opening)),
    perMeeting: meetings.map((m) => meetingTotals(m).savings),
    total: sum(rows.map((r) => r.total)),
  }
  const lines = toLines([
    titleLine('बचत खाता', 'Savings ledger', group),
    ...rows.map(({ member, opening, total }) =>
      say(
        `${member.name}: ${rupees(total)} (शुरू ${rupees(opening)} + बैठकों में ${rupees(total - opening)})`,
        `${member.nameLatin}: ${rupees(total)} (opening ${rupees(opening)} + ${rupees(total - opening)} at meetings)`,
      ),
    ),
    say(`कुल बचत: ${rupees(totals.total)}`, `Total savings: ${rupees(totals.total)}`),
  ])
  return { meetings: meetings.map(meetingRef), rows, totals, lines }
}

/* ───────────────────────────── Loan ledger (कर्ज़ खाता) ───────────────────────────── */

export interface LoanRow {
  member: Member
  /** Loan carried over from the paper books. */
  opening: number
  given: number
  /** All instalments paid: interest first, the rest against the loan. */
  repaid: number
  interestPaid: number
  /** opening + given − (repaid − interestPaid) */
  outstanding: number
  /** Interest charged and not yet paid. */
  interestDue: number
}

type LoanTotals = Omit<LoanRow, 'member'>

export interface LoanLedger {
  /** Members who ever had a loan, in member-list order. */
  rows: LoanRow[]
  totals: LoanTotals
  lines: ReportLines
}

export function loanLedger(state: LedgerState): LoanLedger {
  const { group } = state
  const rows = group.members.flatMap((member): LoanRow[] => {
    const entries = memberEntries(state, member.id).map(({ entry }) => entry)
    const account = loanAccount(state, member.id)
    const row: LoanRow = {
      member,
      opening: openingOf(group, member.id).loan,
      given: sum(entries.map((e) => e.loanGiven)),
      repaid: sum(entries.map((e) => e.repayment)),
      interestPaid: account.interestPaid,
      outstanding: account.principal,
      interestDue: account.interestDue,
    }
    // A repayment without a loan cannot happen in the app, but must not vanish from the books if imported.
    return row.opening > 0 || row.given > 0 || row.repaid > 0 ? [row] : []
  })
  const total = (key: keyof LoanTotals) => sum(rows.map((r) => r[key]))
  const totals: LoanTotals = {
    opening: total('opening'),
    given: total('given'),
    repaid: total('repaid'),
    interestPaid: total('interestPaid'),
    outstanding: total('outstanding'),
    interestDue: total('interestDue'),
  }
  const terms = termsText(group.loanTerms)
  const body =
    rows.length === 0
      ? [say('किसी सदस्य पर कर्ज़ नहीं।', 'No member has a loan.')]
      : rows.map(({ member, opening, given, repaid, interestPaid, outstanding, interestDue }) => {
          const principal = repaid - interestPaid
          const due = interestDue > 0 ? say(`, ब्याज बाकी ${rupees(interestDue)}`, `, interest due ${rupees(interestDue)}`) : say('', '')
          const paid = interestPaid > 0 ? say(`; ब्याज दिया ${rupees(interestPaid)}`, `; interest paid ${rupees(interestPaid)}`) : say('', '')
          return say(
            `${member.name}: बाकी ${rupees(outstanding)}${due.hi} (पुराना ${rupees(opening)} + नया ${rupees(given)} − चुकाया ${rupees(principal)})${paid.hi}`,
            `${member.nameLatin}: ${rupees(outstanding)} left${due.en} (opening ${rupees(opening)} + new ${rupees(given)} − repaid ${rupees(principal)})${paid.en}`,
          )
        })
  const lines = toLines([
    titleLine('कर्ज़ खाता', 'Loan ledger', group),
    say(`नियम: ${terms.hi}`, `Terms: ${terms.en}`),
    ...body,
    say(`कुल कर्ज़ बाकी: ${rupees(totals.outstanding)}`, `Total loans outstanding: ${rupees(totals.outstanding)}`),
    ...(totals.interestPaid > 0 || totals.interestDue > 0
      ? [
          say(
            `ब्याज की कमाई: ${rupees(totals.interestPaid)} · ब्याज बाकी: ${rupees(totals.interestDue)}`,
            `Interest earned: ${rupees(totals.interestPaid)} · Interest due: ${rupees(totals.interestDue)}`,
          ),
        ]
      : []),
  ])
  return { rows, totals, lines }
}

/* ───────────────────────────── Cash book (रोकड़ बही) ───────────────────────────── */

export interface CashBookRow {
  meeting: MeetingRef
  opening: number
  savings: number
  repayments: number
  /** savings + repayments */
  cashIn: number
  /** Loans given. */
  cashOut: number
  /** opening + cashIn − cashOut */
  expected: number
  counted: number | null
  /** counted − expected (negative = short); null until counted. */
  difference: number | null
  /** What carries to the next meeting: counted, else expected. */
  closing: number
}

export interface CashBook {
  /** Cash carried over from the paper books. */
  broughtForward: { date: string; cash: number }
  /** One per meeting, oldest first, an open meeting included. */
  rows: CashBookRow[]
  totals: { savings: number; repayments: number; cashIn: number; cashOut: number; difference: number }
  /** Cash in the box right now, saved entries of an open meeting included. */
  cashInBox: number
  lines: ReportLines
}

export function cashBook(state: LedgerState): CashBook {
  const { group } = state
  const rows = state.meetings.map((meeting): CashBookRow => {
    const t = meetingTotals(meeting)
    const expected = expectedCash(meeting)
    return {
      meeting: meetingRef(meeting),
      opening: meeting.openingCash,
      savings: t.savings,
      repayments: t.repayment,
      cashIn: t.savings + t.repayment,
      cashOut: t.loanGiven,
      expected,
      counted: meeting.countedCash,
      difference: meeting.countedCash === null ? null : meeting.countedCash - expected,
      closing: closingCash(meeting),
    }
  })
  const totals = {
    savings: sum(rows.map((r) => r.savings)),
    repayments: sum(rows.map((r) => r.repayments)),
    cashIn: sum(rows.map((r) => r.cashIn)),
    cashOut: sum(rows.map((r) => r.cashOut)),
    difference: sum(rows.map((r) => r.difference ?? 0)),
  }
  const broughtForward = { date: group.opening.date, cash: group.opening.cash }
  const box = cashInBox(state)
  const lines = toLines([
    titleLine('रोकड़ बही', 'Cash book', group),
    say(
      `${dateHi(broughtForward.date)}: पुरानी बही से ${rupees(broughtForward.cash)}`,
      `${dateEn(broughtForward.date)}: ${rupees(broughtForward.cash)} brought forward from the paper books`,
    ),
    ...rows.map(cashBookLine),
    say(`पेटी में अभी: ${rupees(box)}`, `Cash in box now: ${rupees(box)}`),
  ])
  return { broughtForward, rows, totals, cashInBox: box, lines }
}

/** "बैठक 1, 1 नवंबर 2026: शुरू ₹1,400 + आए ₹1,700 − गए ₹0 = ₹3,100; गिने ₹3,100, हिसाब मिल गया" */
function cashBookLine(row: CashBookRow): Say {
  const { meeting, opening, cashIn, cashOut, expected } = row
  const count = countText(row)
  return say(
    `बैठक ${meeting.number}, ${dateHi(meeting.date)}: शुरू ${rupees(opening)} + आए ${rupees(cashIn)} − गए ${rupees(cashOut)} = ${rupees(expected)}; ${count.hi}`,
    `Meeting ${meeting.number}, ${dateEn(meeting.date)}: opening ${rupees(opening)} + in ${rupees(cashIn)} − out ${rupees(cashOut)} = ${rupees(expected)}; ${count.en}`,
  )
}

function countText(row: CashBookRow): Say {
  if (row.meeting.status === 'open') return say('गिनती बाकी', 'not counted yet')
  if (row.counted === null) return say('गिनती दर्ज नहीं', 'count not recorded')
  const verdict = cashVerdict(row.counted - row.expected)
  return say(`गिने ${rupees(row.counted)}, ${verdict.hi}`, `counted ${rupees(row.counted)}, ${verdict.en}`)
}

/* ───────────────────────────── Sharing ───────────────────────────── */

export type ShareLanguage = 'hi' | 'en' | 'both'

/** Text for Web Share or the clipboard: Hindi, English, or Hindi then English after a blank line. */
export function shareText(lines: ReportLines, language: ShareLanguage = 'both'): string {
  const hi = lines.hi.join('\n')
  const en = lines.en.join('\n')
  if (language === 'hi') return hi
  if (language === 'en') return en
  return [hi, en].filter(Boolean).join('\n\n')
}

/** Several reports as one, with a blank line between them, e.g. every meeting's minutes for sharing or print. */
export function joinLines(...reports: ReportLines[]): ReportLines {
  return toLines(reports.flatMap((r, i) => (i === 0 ? linesToSay(r) : [say('', ''), ...linesToSay(r)])))
}

/** Pairs the lines up for `speakLines`, e.g. to read minutes aloud to members who cannot read. */
export function linesToSay(lines: ReportLines): Say[] {
  return lines.hi.map((hi, i) => say(hi, lines.en[i] ?? ''))
}
