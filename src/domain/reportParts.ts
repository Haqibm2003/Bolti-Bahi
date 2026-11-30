/**
 * Building blocks shared by the reports in `reports.ts`, `bankSummary.ts` and
 * `passbook.ts`: parallel Hindi/English lines, the phrases they have in common,
 * and small lookups. Screens import the reports themselves from `reports.ts`.
 */
import type { Group, Meeting, Member, MemberId, OpeningBalance, Say } from '../contracts'
import { rupees } from './format'

/** Parallel lines: `hi[i]` and `en[i]` say the same thing. */
export interface ReportLines {
  hi: string[]
  en: string[]
}

/** A meeting as a report column or row heading. */
export interface MeetingRef {
  id: string
  number: number
  date: string
  status: Meeting['status']
}

export function meetingRef({ id, number, date, status }: Meeting): MeetingRef {
  return { id, number, date, status }
}

/** Balances carried over from the paper books; zero for a member without any. */
export function openingOf(group: Group, memberId: MemberId): OpeningBalance {
  return group.opening.balances[memberId] ?? { savings: 0, loan: 0 }
}

export function sum(values: readonly number[]): number {
  return values.reduce((a, b) => a + b, 0)
}

/* ───────────────────────────── Bilingual text ───────────────────────────── */

export function say(hi: string, en: string): Say {
  return { hi, en }
}

export function toLines(lines: readonly Say[]): ReportLines {
  return { hi: lines.map((l) => l.hi), en: lines.map((l) => l.en) }
}

/** Clauses as sentences: "क। ख।" / "A. B." */
export function sentences(clauses: readonly Say[]): Say {
  return say(clauses.map((c) => `${c.hi}।`).join(' '), clauses.map((c) => `${c.en}.`).join(' '))
}

/** "गैरहाज़िर: गीता देवी" / "Absent: Geeta Devi" */
export function labelled(hi: string, en: string, value: Say): Say {
  return say(`${hi}: ${value.hi}`, `${en}: ${value.en}`)
}

/** "क, ख" / "A, B" */
export function joined(items: readonly Say[]): Say {
  return say(items.map((i) => i.hi).join(', '), items.map((i) => i.en).join(', '))
}

/** Full names, in Devanagari and in Latin letters. */
export function names(members: readonly Member[]): Say {
  return joined(members.map((m) => say(m.name, m.nameLatin)))
}

/** "लक्ष्मी स्वयं सहायता समूह, मधुबनी" */
export function groupLine(group: Group): Say {
  return say(`${group.name}, ${group.village}`, `${group.nameLatin}, ${group.villageLatin}`)
}

/** "बचत खाता — लक्ष्मी स्वयं सहायता समूह, मधुबनी" */
export function titleLine(hi: string, en: string, group: Group): Say {
  const g = groupLine(group)
  return say(`${hi} — ${g.hi}`, `${en} — ${g.en}`)
}

/** "1 meeting" / "4 meetings" */
export function counted(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

/** counted − expected → "हिसाब मिल गया" / "₹200 कम" / "₹200 ज़्यादा". */
export function cashVerdict(difference: number): Say {
  if (difference === 0) return say('हिसाब मिल गया', 'accounts match')
  const off = rupees(Math.abs(difference))
  return difference < 0 ? say(`${off} कम`, `${off} short`) : say(`${off} ज़्यादा`, `${off} extra`)
}
