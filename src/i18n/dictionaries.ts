/** Per-language dictionaries, keyed by the Hindi line, built from the shared phrase table. */
import type { Lang } from '../contracts'
import { MONTHS, PHRASES } from './phrases'

export type Dictionary = Readonly<Record<string, string>>

const COLUMN = { mr: 1, ta: 2, te: 3, ml: 4 } as const
type Translated = keyof typeof COLUMN

function build(lang: Translated): Dictionary {
  const d: Record<string, string> = {}
  for (const row of PHRASES) if (row[COLUMN[lang]]) d[row[0]] = row[COLUMN[lang]]
  // Dates: "5 दिसंबर 2026" (day, month, year).
  MONTHS.hi.forEach((month, i) => {
    d[`{0} ${month} {1}`] = `{0} ${MONTHS[lang][i]} {1}`
  })
  return d
}

export const DICTIONARIES: Partial<Record<Lang, Dictionary>> = {
  mr: build('mr'),
  ta: build('ta'),
  te: build('te'),
  ml: build('ml'),
}
