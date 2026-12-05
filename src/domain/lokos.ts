/**
 * The LokOS entry sheet: one row per member per closed meeting in a month, with the figures a
 * bookkeeper or CRP types into a meeting on LokOS (attendance, compulsory and voluntary savings,
 * principal and interest repaid, loan given), plus what is left after the meeting and the seal.
 *
 * It is a CSV to copy from, not an official LokOS import format: LokOS has no public import.
 * UTF-8 with a byte-order mark and CRLF line ends, so Excel on a block-office PC shows the Hindi names.
 * Pure and deterministic.
 */
import type { LedgerState } from '../contracts'
import { loanAccount } from './loans'
import { sealCode } from './seal'

export const LOKOS_COLUMNS = [
  'Group',
  'Group (Hindi)',
  'Village',
  'Meeting no',
  'Meeting date',
  'Member',
  'Member (Hindi)',
  'Attendance (P/A)',
  'Compulsory savings',
  'Voluntary savings',
  'Principal repaid',
  'Interest paid',
  'Loan given',
  'Loan outstanding after',
  'Interest due after',
  'Seal',
] as const

export interface LokosSheet {
  csv: string
  /** Member rows, without the header. */
  rows: number
  meetings: number
  groups: number
}

/** The sheet for `month` (yyyy-mm) across the given groups' books, in the order given. */
export function lokosSheet(states: readonly LedgerState[], month: string): LokosSheet {
  const lines: string[][] = [[...LOKOS_COLUMNS]]
  let meetings = 0
  let groups = 0
  for (const state of states) {
    const { group } = state
    const held = state.meetings.filter((m) => m.status === 'closed' && m.date.slice(0, 7) === month)
    if (held.length === 0) continue
    groups += 1
    meetings += held.length
    const accounts = new Map(group.members.map((m) => [m.id, loanAccount(state, m.id)]))
    for (const meeting of held) {
      for (const member of group.members) {
        const entry = meeting.entries.find((e) => e.memberId === member.id)
        const step = accounts.get(member.id)?.steps.find((s) => s.meetingId === meeting.id)
        const savings = entry?.savings ?? 0
        const compulsory = Math.min(savings, group.usualSavings)
        lines.push([
          group.nameLatin || group.name,
          group.name,
          group.villageLatin || group.village,
          String(meeting.number),
          meeting.date,
          member.nameLatin || member.name,
          member.name,
          entry?.present ? 'P' : 'A',
          String(compulsory),
          String(savings - compulsory),
          String(step?.principalPaid ?? 0),
          String(step?.interestPaid ?? 0),
          String(entry?.loanGiven ?? 0),
          String(step?.principal ?? 0),
          String(step?.interestDue ?? 0),
          meeting.seal ? sealCode(meeting.seal) : '',
        ])
      }
    }
  }
  const csv = '﻿' + lines.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n'
  return { csv, rows: lines.length - 1, meetings, groups }
}

/** e.g. "lokos-entry-sheet-2026-11-lakshmi-swayam-sahayata-samooh.csv"; several groups get "all-groups". */
export function lokosFileName(month: string, states: readonly LedgerState[]): string {
  const slug =
    states.length === 1
      ? states[0].group.nameLatin
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
      : 'all-groups'
  return `${['lokos-entry-sheet', month, slug].filter(Boolean).join('-')}.csv`
}

/**
 * One CSV field. Quoted when it holds a comma, quote or line break. A name that starts like a
 * formula (= + - @) gets a leading apostrophe, so a spreadsheet shows it instead of running it.
 */
function cell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}
