/**
 * The CRP's view: every group on this phone at a glance, for one month. Grade on the state sheet,
 * money with members, overdue instalments, the last cash count, the seals, and what needs a visit
 * first. Built only from the groups' own books. Pure and deterministic: `today` is passed in.
 */
import type { LedgerState, MeetingSchedule, Say } from '../contracts'
import { monthEn, monthHi, rupees } from './format'
import { grading, latestGradedMonth, type GradeBand, type Grading } from './grading'
import { closingCash, expectedCash, groupTotals } from './ledger'
import { daysBetween, loanAccount } from './loans'
import { counted, say, toLines, type ReportLines } from './reportParts'
import { checkSeals, type SealCheck } from './seal'

export type AlertLevel = 'bad' | 'warn'

export interface Alert {
  level: AlertLevel
  text: Say
}

export interface GroupHealth {
  id: string
  name: Say
  village: Say
  members: number
  /** yyyy-mm-dd of the newest meeting, or null before the first. */
  lastMeeting: string | null
  daysSinceMeeting: number | null
  grading: Grading
  savings: number
  /** Principal out with members. */
  loans: number
  /** Principal that fell due and was not paid. */
  overdue: number
  overdueMembers: number
  interestDue: number
  cash: number
  seals: SealCheck
  alerts: Alert[]
}

export interface Federation {
  month: string
  today: string
  /** Groups needing attention first. */
  groups: GroupHealth[]
  totals: { groups: number; members: number; savings: number; loans: number; overdue: number; interestDue: number }
  /** How many groups got each grade this month. */
  bands: Record<GradeBand, number>
  lines: ReportLines
}

/** Days without a meeting before it is flagged: a week and a half for weekly groups, and so on. */
export const MEETING_GAP_DAYS: Readonly<Record<MeetingSchedule, number>> = { weekly: 10, fortnightly: 18, monthly: 35 }

/** The month to open on: the newest month any group has a closed meeting in. */
export function federationMonth(states: readonly LedgerState[]): string | undefined {
  return states.map(latestGradedMonth).filter((m): m is string => !!m).sort().at(-1)
}

export function groupHealth(state: LedgerState, month: string, today: string): GroupHealth {
  const { group } = state
  const totals = groupTotals(state)
  const sheet = grading(state, month)
  const seals = checkSeals(state)
  const last = state.meetings.at(-1)
  const lastMeeting = last?.date ?? null
  const daysSinceMeeting = lastMeeting ? daysBetween(lastMeeting, today) : null
  let overdue = 0
  let overdueMembers = 0
  for (const m of group.members) {
    const due = loanAccount(state, m.id).principalDue
    overdue += due
    if (due > 0) overdueMembers += 1
  }

  const alerts: Alert[] = []
  if (!seals.ok) {
    alerts.push({
      level: 'bad',
      text: say(`मुहर टूटी: बैठक ${seals.broken.join(', ')} बंद होने के बाद बदली गई`, `Seal broken: meeting ${seals.broken.join(', ')} changed after closing`),
    })
  }
  if (sheet.band === 'C' || sheet.band === 'B') {
    alerts.push({
      level: sheet.band === 'C' ? 'bad' : 'warn',
      text: say(`ग्रेड ${sheet.band}: ${sheet.bandLabel.hi}`, `Grade ${sheet.band}: ${sheet.bandLabel.en.toLowerCase()}`),
    })
  }
  if (overdue > 0) {
    alerts.push({
      level: overdue * 4 > totals.loans ? 'bad' : 'warn',
      text: say(
        `बकाया किस्त ${rupees(overdue)} (${counted(overdueMembers, 'सदस्य', 'सदस्य')})`,
        `Overdue instalments ${rupees(overdue)} (${counted(overdueMembers, 'member', 'members')})`,
      ),
    })
  }
  if (last?.status === 'open' && daysBetween(last.date, today) > 0) {
    alerts.push({
      level: 'warn',
      text: say(`बैठक ${last.number} ${dayCount(daysBetween(last.date, today)).hi} से खुली है`, `Meeting ${last.number} open for ${dayCount(daysBetween(last.date, today)).en}`),
    })
  } else if (daysSinceMeeting === null) {
    alerts.push({ level: 'warn', text: say('अभी कोई बैठक नहीं हुई', 'No meetings yet') })
  } else if (daysSinceMeeting > MEETING_GAP_DAYS[group.schedule]) {
    alerts.push({ level: 'warn', text: say(`${dayCount(daysSinceMeeting).hi} से बैठक नहीं`, `No meeting for ${dayCount(daysSinceMeeting).en}`) })
  }
  const lastClosed = state.meetings.findLast((m) => m.status === 'closed')
  if (lastClosed && lastClosed.countedCash !== null) {
    const difference = closingCash(lastClosed) - expectedCash(lastClosed)
    if (difference !== 0) {
      const amount = rupees(Math.abs(difference))
      alerts.push({
        level: 'warn',
        text:
          difference < 0
            ? say(`बैठक ${lastClosed.number} में पेटी ${amount} कम`, `Meeting ${lastClosed.number}: cash box ${amount} short`)
            : say(`बैठक ${lastClosed.number} में पेटी ${amount} ज़्यादा`, `Meeting ${lastClosed.number}: cash box ${amount} extra`),
      })
    }
  }

  return {
    id: group.id,
    name: say(group.name, group.nameLatin || group.name),
    village: say(group.village, group.villageLatin || group.village),
    members: group.members.length,
    lastMeeting,
    daysSinceMeeting,
    grading: sheet,
    savings: totals.savings,
    loans: totals.loans,
    overdue,
    overdueMembers,
    interestDue: totals.interestDue,
    cash: totals.cash,
    seals,
    alerts,
  }
}

export function federation(states: readonly LedgerState[], month: string, today: string): Federation {
  const weight = (g: GroupHealth) => g.alerts.reduce((n, a) => n + (a.level === 'bad' ? 10 : 1), 0)
  const groups = states
    .map((s) => groupHealth(s, month, today))
    .sort((a, b) => weight(b) - weight(a) || a.grading.total - b.grading.total || a.name.en.localeCompare(b.name.en))
  const sum = (pick: (g: GroupHealth) => number) => groups.reduce((n, g) => n + pick(g), 0)
  const totals = {
    groups: groups.length,
    members: sum((g) => g.members),
    savings: sum((g) => g.savings),
    loans: sum((g) => g.loans),
    overdue: sum((g) => g.overdue),
    interestDue: sum((g) => g.interestDue),
  }
  const bands: Record<GradeBand, number> = { 'A+': 0, A: 0, 'B+': 0, B: 0, C: 0 }
  for (const g of groups) bands[g.grading.band] += 1

  const gradeMix = (Object.keys(bands) as GradeBand[]).filter((b) => bands[b] > 0).map((b) => `${b}: ${bands[b]}`).join(', ')
  const lines = toLines([
    say(`समूहों का हाल — ${monthHi(month)}`, `Groups at a glance — ${monthEn(month)}`),
    say(
      `${counted(totals.groups, 'समूह', 'समूह')}, ${totals.members} सदस्य। बचत ${rupees(totals.savings)}, कर्ज़ बाहर ${rupees(totals.loans)}, बकाया किस्त ${rupees(totals.overdue)}।`,
      `${counted(totals.groups, 'group', 'groups')}, ${totals.members} members. Savings ${rupees(totals.savings)}, loans out ${rupees(totals.loans)}, overdue ${rupees(totals.overdue)}.`,
    ),
    say(`ग्रेड — ${gradeMix}`, `Grades — ${gradeMix}`),
    ...groups.map((g) => {
      const notes = g.alerts.length > 0 ? g.alerts.map((a) => a.text) : [say('सब ठीक', 'All in order')]
      return say(
        `${g.name.hi}: ${g.grading.band} (${g.grading.total}) — ${notes.map((n) => n.hi).join('; ')}`,
        `${g.name.en}: ${g.grading.band} (${g.grading.total}) — ${notes.map((n) => n.en).join('; ')}`,
      )
    }),
  ])
  return { month, today, groups, totals, bands, lines }
}

function dayCount(days: number): Say {
  return say(`${days} दिन`, days === 1 ? '1 day' : `${days} days`)
}
