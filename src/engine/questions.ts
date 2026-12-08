/** Questions about the books (पूछिए), answered aloud from the ledger alone: nothing is changed. */
import type { LedgerState, Member, Question, Say } from '../contracts'
import { closedMeetings, groupTotals, meetingTotals, memberBalance, openMeeting, unrecordedMembers } from '../domain/ledger'
import * as say from './messages'

export function answerQuestion(ledger: LedgerState, question: Question): Say[] {
  const totals = groupTotals(ledger)
  const members = ledger.group.members
  const named = (ids: readonly string[]): Member[] => members.filter((m) => ids.includes(m.id))
  // The meeting a question means: the one running, else the last one held.
  const meeting = openMeeting(ledger) ?? closedMeetings(ledger).at(-1)
  switch (question) {
    case 'cash':
      return [say.cashAnswer(totals.cash)]
    case 'savings':
      return [say.savingsAnswer(totals.savings)]
    case 'loans':
      return [loans(ledger, members)]
    case 'members':
      return [say.membersAnswer(totals.members)]
    case 'absent':
      return meeting
        ? [say.absentAnswer(meeting.date, named(meeting.entries.filter((e) => !e.present).map((e) => e.memberId)))]
        : [say.noMeetingYet()]
    case 'pending':
      return openMeeting(ledger) ? [say.pendingAnswer(named(unrecordedMembers(ledger)))] : [say.noMeeting()]
    case 'meeting':
      return meeting ? [say.meetingAnswer(meeting.date, meetingTotals(meeting))] : [say.noMeetingYet()]
    case 'summary':
      return [say.savingsAnswer(totals.savings), say.cashAnswer(totals.cash), loans(ledger, members)]
    case 'how':
      return [say.askHow()]
  }
}

/** The total out on loan, and who owes the most. */
function loans(ledger: LedgerState, members: readonly Member[]): Say {
  let total = 0
  let top: { member: Member; loan: number } | undefined
  for (const member of members) {
    const { loan } = memberBalance(ledger, member.id)
    total += loan
    if (loan > (top?.loan ?? 0)) top = { member, loan }
  }
  return top ? say.loansAnswer(total, top.member, top.loan) : say.noLoans()
}
