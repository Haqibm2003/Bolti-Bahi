/**
 * Everything that changes the books: saving a confirmed action (after an undo snapshot),
 * undo, starting a meeting, and the close flow (mark the rest absent, count the cash,
 * match it or explain the difference).
 */
import type { Entry, LedgerState, Meeting, Member, MemberId, PendingAction, Say } from '../contracts'
import {
  cashInBox,
  closeMeeting,
  entryFor,
  expectedCash,
  isValidAmount,
  meetingTotals,
  openMeeting,
  putEntry,
  startMeeting,
  unrecordedMembers,
} from '../domain/ledger'
import { actionCard, confirm, entryCardOf, type SaveAction, todaysEntry } from './entries'
import { joinMember } from './members'
import * as say from './messages'
import { baseMode, pushUndo, type Reply, type Turn } from './turn'

/** हाँ to a pending action. */
export function commit(t: Turn, action: PendingAction): Reply {
  switch (action.kind) {
    case 'unusual':
      return confirm(t, action.then)
    case 'undo':
      return undo(t)
    case 'markMissingAbsent':
      return markMissingAbsent(t, action.memberIds)
    case 'addMember':
      return joinMember(t, action.member)
    default:
      return save(t, action)
  }
}

function save(t: Turn, action: SaveAction): Reply {
  const card = actionCard(t.ledger, action, 'saved')
  const entry: Entry = {
    id: todaysEntry(t.ledger, card.memberId)?.id ?? t.ctx.newId(),
    memberId: card.memberId,
    present: card.present,
    savings: card.savings,
    repayment: card.repayment,
    loanGiven: card.loanGiven,
    at: t.ctx.now,
    source: t.source,
  }
  if (![entry.savings, entry.repayment, entry.loanGiven].every(isValidAmount)) {
    return { mode: baseMode(t.ledger), say: [say.notUnderstood()], earcon: 'error', card: null }
  }
  return {
    mode: { kind: 'ready' },
    say: [say.saved()],
    earcon: 'saved',
    ledger: putEntry(t.ledger, entry),
    undoStack: pushUndo(t.engine.undoStack, entry.memberId, t.ledger),
    card,
  }
}

/* ───────────── undo ───────────── */

/** The newest undo snapshot, if it was taken in the meeting that is open now. */
function undoTop(t: Turn): Turn['engine']['undoStack'][number] | undefined {
  const top = t.engine.undoStack.at(-1)
  const open = openMeeting(t.ledger)
  return top && open && openMeeting(top.ledger)?.id === open.id ? top : undefined
}

const nothingToUndo = (t: Turn): Reply => ({
  mode: baseMode(t.ledger),
  say: [say.nothingToUndo()],
  earcon: 'warn',
  undoStack: [],
})

/** "पिछला हटाओ": confirm removing the newest change, shown on the card. */
export function askUndo(t: Turn): Reply {
  const top = undoTop(t)
  if (!top) return nothingToUndo(t)
  const entry = top.memberId ? todaysEntry(t.ledger, top.memberId) : undefined
  return confirm(t, { kind: 'undo' }, entry ? entryCardOf(t.ledger, entry, 'pending') : null)
}

/** Restores the exact books from before the newest change. */
function undo(t: Turn): Reply {
  const top = undoTop(t)
  if (!top) return nothingToUndo(t)
  const removed = top.memberId ? todaysEntry(t.ledger, top.memberId) : undefined
  return {
    mode: { kind: 'ready' },
    say: [say.undone()],
    earcon: 'saved',
    ledger: top.ledger,
    undoStack: t.engine.undoStack.slice(0, -1),
    card: removed ? entryCardOf(t.ledger, removed, 'removed') : null,
  }
}

/* ───────────── meeting start and close ───────────── */

export function start(t: Turn): Reply {
  const ledger = startMeeting(t.ledger, t.ctx.today, t.ctx.newId())
  return {
    mode: { kind: 'ready' },
    say: [say.start(cashInBox(ledger))],
    earcon: 'start',
    ledger,
    undoStack: [],
    card: null,
    view: 'meeting',
  }
}

/** "बैठक बंद करो": first offer to mark unrecorded members absent, then ask for the count. */
export function beginClose(t: Turn): Reply {
  const memberIds = unrecordedMembers(t.ledger)
  return memberIds.length > 0 ? confirm(t, { kind: 'markMissingAbsent', memberIds }) : awaitCash(t)
}

function markMissingAbsent(t: Turn, memberIds: MemberId[]): Reply {
  const missing = new Set(unrecordedMembers(t.ledger))
  const ledger = memberIds
    .filter((id) => missing.has(id))
    .reduce<LedgerState>((books, memberId) => putEntry(books, absentEntry(t, memberId)), t.ledger)
  if (ledger === t.ledger) return awaitCash(t)
  return { ...awaitCash({ ...t, ledger }), ledger, undoStack: pushUndo(t.engine.undoStack, null, t.ledger), earcon: 'saved' }
}

const absentEntry = (t: Turn, memberId: MemberId): Entry => ({
  id: t.ctx.newId(),
  memberId,
  present: false,
  savings: 0,
  repayment: 0,
  loanGiven: 0,
  at: t.ctx.now,
  source: t.source,
})

/** The totals and the cash that should be in the box; waits for the treasurer's count. */
export function awaitCash(t: Turn): Reply {
  const open = openMeeting(t.ledger)
  if (!open) return { mode: baseMode(t.ledger), say: [say.noMeeting()], earcon: 'warn' }
  const expected = expectedCash(open)
  return {
    mode: { kind: 'closing', stage: 'awaitCash', expected, counted: null },
    say: [say.closeTotals(meetingTotals(open), expected)],
    card: null,
  }
}

/** The treasurer's count: close on a match, else state the difference and replay every entry. */
export function checkCash(t: Turn, counted: number): Reply {
  const open = openMeeting(t.ledger)
  if (!open) return { mode: baseMode(t.ledger), say: [say.noMeeting()], earcon: 'warn' }
  const expected = expectedCash(open)
  if (counted === expected) return close(t, counted, false, say.cashMatch())
  return {
    mode: { kind: 'closing', stage: 'mismatch', expected, counted },
    say: [say.cashDifference(counted, expected), ...replay(t.ledger, open), say.mismatchNext()],
    earcon: 'warn',
  }
}

/** Closes the open meeting with the counted cash (mismatchAccepted: closed despite a difference). */
export function close(t: Turn, counted: number, mismatchAccepted: boolean, line: Say): Reply {
  return {
    mode: { kind: 'idle' },
    say: [line],
    earcon: 'close',
    ledger: closeMeeting(t.ledger, counted, mismatchAccepted, t.ctx.now),
    undoStack: [],
    card: null,
    view: 'books',
  }
}

/** One line per money entry, in member-list order, so the group can find the mistake; then who was absent. */
function replay(ledger: LedgerState, meeting: Meeting): Say[] {
  const lines: Say[] = []
  const absent: Member[] = []
  for (const member of ledger.group.members) {
    const entry = entryFor(meeting, member.id)
    if (entry?.present) lines.push(say.replayLine(member, entry))
    else if (entry) absent.push(member)
  }
  return absent.length > 0 ? [...lines, say.replayAbsent(absent)] : lines
}
