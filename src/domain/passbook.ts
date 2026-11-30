/**
 * A member's passbook (पासबुक): her balances, her latest entries, and a short
 * summary for the "सुनाओ" button. `lines` use ₹ amounts for reading and
 * sharing; `say` uses the dialogue's spoken "… रुपये" style, so the passbook
 * sounds like the balance the meeting speaks. Pure and deterministic.
 */
import type { Entry, Group, LedgerState, Member, MemberId, OpeningBalance, Say } from '../contracts'
import { dateEn, dateHi, num, rupees } from './format'
import { memberBalance, memberEntries } from './ledger'
import { joined, meetingRef, openingOf, say, titleLine, toLines, type MeetingRef, type ReportLines } from './reportParts'

export interface PassbookEntry {
  meeting: MeetingRef
  present: boolean
  savings: number
  repayment: number
  loanGiven: number
  /** Her balances right after this entry. */
  savingsAfter: number
  loanAfter: number
}

export interface Passbook {
  member: Member
  /** Current balances, as `memberBalance` gives them. */
  savings: number
  loan: number
  opening: OpeningBalance
  /** Meetings she attended, of those with an entry for her. */
  attendance: { present: number; recorded: number }
  /** Newest first, at most `limit`. */
  entries: PassbookEntry[]
  /** For "सुनाओ": her balance in the dialogue's words, then her latest entry. */
  say: Say[]
  lines: ReportLines
}

/** One member's passbook, or null for an unknown member. */
export function passbook(state: LedgerState, memberId: MemberId, limit = 6): Passbook | null {
  const member = state.group.members.find((m) => m.id === memberId)
  if (!member) return null
  const opening = openingOf(state.group, memberId)
  const history: PassbookEntry[] = []
  let savingsAfter = opening.savings
  let loanAfter = opening.loan
  for (const { meeting, entry } of memberEntries(state, memberId)) {
    savingsAfter += entry.savings
    loanAfter += entry.loanGiven - entry.repayment
    const { present, savings, repayment, loanGiven } = entry
    history.push({ meeting: meetingRef(meeting), present, savings, repayment, loanGiven, savingsAfter, loanAfter })
  }
  const { savings, loan } = memberBalance(state, memberId)
  const entries = history.slice(Math.max(0, history.length - limit)).reverse()
  return {
    member,
    savings,
    loan,
    opening,
    attendance: { present: history.filter((h) => h.present).length, recorded: history.length },
    entries,
    say: passbookSay(member, savings, loan, history.at(-1)),
    lines: passbookLines(state.group, member, savings, loan, entries),
  }
}

function passbookSay(member: Member, savings: number, loan: number, latest: PassbookEntry | undefined): Say[] {
  const saved = spokenMoney(savings)
  const left = spokenMoney(loan)
  const balance =
    loan > 0
      ? say(`${member.name}। कुल बचत ${saved.hi}। कर्ज़ बाकी ${left.hi}।`, `${member.nameLatin}. Total savings ${saved.en}. Loan left ${left.en}.`)
      : say(`${member.name}। कुल बचत ${saved.hi}। कोई कर्ज़ बाकी नहीं।`, `${member.nameLatin}. Total savings ${saved.en}. No loan left.`)
  if (!latest) return [balance]
  const what = entryParts(latest, spokenMoney)
  const { date } = latest.meeting
  return [balance, say(`आख़िरी एंट्री, ${dateHi(date)}: ${what.hi}।`, `Last entry, ${dateEn(date)}: ${what.en}.`)]
}

function passbookLines(group: Group, member: Member, savings: number, loan: number, entries: readonly PassbookEntry[]): ReportLines {
  return toLines([
    titleLine(`पासबुक: ${member.name}`, `Passbook: ${member.nameLatin}`, group),
    say(`कुल बचत: ${rupees(savings)}`, `Total savings: ${rupees(savings)}`),
    loan > 0 ? say(`कर्ज़ बाकी: ${rupees(loan)}`, `Loan left: ${rupees(loan)}`) : say('कोई कर्ज़ बाकी नहीं', 'No loan left'),
    ...entries.map((e) => {
      const what = entryParts(e, writtenMoney)
      return say(`${dateHi(e.meeting.date)}: ${what.hi}`, `${dateEn(e.meeting.date)}: ${what.en}`)
    }),
  ])
}

/** "बचत ₹100, किस्त ₹500": the non-zero parts of one entry; absence and empty entries say so. */
function entryParts(e: Pick<Entry, 'present' | 'savings' | 'repayment' | 'loanGiven'>, money: (n: number) => Say): Say {
  const parts: Say[] = []
  const add = (hi: string, en: string, n: number) => {
    if (n > 0) parts.push(say(`${hi} ${money(n).hi}`, `${en} ${money(n).en}`))
  }
  if (!e.present) parts.push(say('गैरहाज़िर', 'absent'))
  add('बचत', 'savings', e.savings)
  add('किस्त', 'instalment', e.repayment)
  add('नया कर्ज़', 'new loan', e.loanGiven)
  return parts.length > 0 ? joined(parts) : say('कुछ जमा नहीं', 'nothing paid')
}

function writtenMoney(n: number): Say {
  return say(rupees(n), rupees(n))
}

/** The dialogue's spoken style: "4,200 रुपये" / "₹4,200". */
function spokenMoney(n: number): Say {
  return say(`${num(n)} रुपये`, rupees(n))
}
