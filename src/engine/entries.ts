/**
 * Entry, loan, absent and balance flows: turn what was heard into a draft, ask for what
 * is missing, validate it (SPEC §5) and read the result back for हाँ / नहीं.
 * Nothing here changes the books; commit.ts does that after हाँ.
 */
import type { CardView, Draft, Entry, Intent, LedgerState, Member, MemberId, PendingAction, Say, Slot } from '../contracts'
import { cashInBox, entryFor, isValidAmount, memberBalance, openMeeting, putEntry } from '../domain/ledger'
import { loanStep } from '../domain/loans'
import { memberQuestion } from './members'
import * as say from './messages'
import { baseMode, hasAmounts, memberById, type Reply, speakable, type Turn, type Who } from './turn'

export type EntryIntent = Extract<Intent, { type: 'entry' }>
export type EntryAction = Extract<PendingAction, { kind: 'entry' }>
export type EntryDraft = EntryAction['draft']
export type SaveAction = Extract<PendingAction, { kind: 'entry' | 'loan' | 'absent' }>
export type EntrySlot = 'savings' | 'repayment'

/** Savings above this many times the usual weekly amount are double-checked. */
const UNUSUAL_FACTOR = 10

export const isEntrySlot = (slot: string): slot is EntrySlot => slot === 'savings' || slot === 'repayment'

/** A whole-rupee amount the ledger accepts, else undefined. */
export const validAmount = (n: number | undefined): number | undefined =>
  n !== undefined && isValidAmount(n) ? n : undefined

export function todaysEntry(ledger: LedgerState, memberId: MemberId): Entry | undefined {
  const open = openMeeting(ledger)
  return open ? entryFor(open, memberId) : undefined
}

export function withSlot(draft: Draft, slot: Slot, value: number): Draft {
  switch (slot) {
    case 'savings':
      return { ...draft, savings: value }
    case 'repayment':
      return { ...draft, repayment: value }
    case 'loan':
      return { ...draft, loan: value }
  }
}

/** What an entry utterance says about amounts once loose amounts are placed (SPEC §5). */
export interface HeardAmounts {
  savings?: number
  repayment?: number
  /** One amount with no keyword at all: ask "बचत या किस्त?". */
  unplaced?: number
  /** A keyword heard with no amount, still unanswered: ask for it. */
  ask?: EntrySlot
}

export function readAmounts(intent: EntryIntent): HeardAmounts {
  const heard: HeardAmounts = { savings: validAmount(intent.savings), repayment: validAmount(intent.repayment) }
  const keyed = heard.savings !== undefined || heard.repayment !== undefined
  const named = intent.missing.filter(isEntrySlot)
  const loose = intent.loose.filter(isValidAmount)
  if (loose.length === 1 && !keyed && named.length === 0) return { unplaced: loose[0] }
  // Loose amounts answer bare keywords first, then fill savings and repayment in spoken order.
  for (const slot of [...named, 'savings', 'repayment'] as const) {
    if (heard[slot] === undefined && loose.length > 0) heard[slot] = loose.shift()
  }
  heard.ask = named.find((slot) => heard[slot] === undefined)
  return heard
}

/** True when an entry utterance carries any amount (keyed or loose). */
export const saysAmount = (intent: EntryIntent): boolean =>
  intent.savings !== undefined || intent.repayment !== undefined || intent.loose.length > 0

/** A draft updated with what a later utterance said: its amounts and, if named, its member. */
export function revised(draft: Draft, heard: HeardAmounts, person: Who): Draft {
  return {
    ...draft,
    memberId: person.kind === 'one' ? person.member.id : draft.memberId,
    savings: heard.savings ?? draft.savings,
    repayment: heard.repayment ?? draft.repayment,
  }
}

/* ───────────── questions ───────────── */

export function askAmount(draft: Draft, field: Slot, lines: Say[] = [say.askFor(field)]): Reply {
  return { mode: { kind: 'askAmount', draft, field }, say: lines }
}

export function askMember(draft: Draft): Reply {
  return { mode: { kind: 'askMember', draft }, say: [say.askMember()] }
}

export function chooseMember(draft: Draft, candidates: Member[]): Reply {
  return { mode: { kind: 'chooseMember', draft, candidates: candidates.map((m) => m.id) }, say: [say.chooseMember(candidates)] }
}

export function whichSlot(draft: Draft, amount: number): Reply {
  return { mode: { kind: 'whichSlot', draft, amount }, say: [say.whichSlot(amount)] }
}

/**
 * The next step for a draft: ask for what is missing (amount before member, so an
 * amount-less entry never waits on "किसका?"), or validate and read it back.
 * `fromForm`: the keypad form states the whole entry, so an existing one is replaced.
 */
export function proceed(t: Turn, draft: Draft, fromForm = false): Reply {
  const member = memberById(t.ledger, draft.memberId)
  const known: Draft = { ...draft, memberId: member?.id }
  switch (draft.kind) {
    case 'entry':
      if (!hasAmounts(draft)) return askAmount(known, 'savings', [member ? say.askMemberFor(member) : say.askSavings()])
      return member ? completeEntry(t, { ...known, kind: 'entry', memberId: member.id }, member, fromForm) : askMember(known)
    case 'loan':
      if (!member) return askMember(known)
      return draft.loan === undefined ? askAmount(known, 'loan') : confirm(t, { kind: 'loan', memberId: member.id, amount: draft.loan })
    case 'absent':
      return member ? markAbsent(t, member) : askMember(known)
  }
}

function completeEntry(t: Turn, draft: EntryDraft, member: Member, fromForm: boolean): Reply {
  const existing = todaysEntry(t.ledger, draft.memberId)
  // Only a real present entry is worth asking about; an absent or loan-only entry is just filled in.
  if (existing && !fromForm && existing.present && existing.savings + existing.repayment > 0) {
    return { mode: { kind: 'editOrAdd', draft }, say: [say.editOrAdd(member)] }
  }
  return validateEntry(t, { kind: 'entry', draft, mode: existing ? 'replace' : 'new' })
}

/**
 * SPEC §5 validation, then the read-back. An instalment larger than the loan is asked again;
 * unusual savings are confirmed first unless they equal `accepted` (already read back).
 */
export function validateEntry(t: Turn, action: EntryAction, accepted?: number): Reply {
  const { draft } = action
  const outstanding = repayableLoan(t.ledger, action)
  if (draft.repayment !== undefined && draft.repayment > outstanding) {
    const retry: Draft = { ...draft, repayment: undefined }
    const lines =
      outstanding === 0
        ? [say.noLoan(speakable(t.ledger, draft.memberId)), say.askRepayment()]
        : [say.overRepay(outstanding)]
    return { ...askAmount(retry, 'repayment', lines), earcon: 'warn' }
  }
  const savings = draft.savings
  if (savings !== undefined && savings !== accepted && savings > UNUSUAL_FACTOR * t.ledger.group.usualSavings) {
    return confirm(t, { kind: 'unusual', amount: savings, then: action })
  }
  return confirm(t, action)
}

/**
 * What an instalment can pay today: the loan plus interest due, as it stood before today's
 * instalment. In 'add' mode today's instalment so far is already spent against it.
 */
function repayableLoan(ledger: LedgerState, action: EntryAction): number {
  const { memberId } = action.draft
  const open = openMeeting(ledger)
  const payable = open ? (loanStep(ledger, memberId, open.id)?.payable ?? 0) : memberBalance(ledger, memberId).loan
  const existing = todaysEntry(ledger, memberId)
  return existing && action.mode === 'add' ? payable - existing.repayment : payable
}

function markAbsent(t: Turn, member: Member): Reply {
  if (todaysEntry(t.ledger, member.id)?.present) {
    return { mode: baseMode(t.ledger), say: [say.alreadyRecorded(member)], earcon: 'warn' }
  }
  return confirm(t, { kind: 'absent', memberId: member.id })
}

export function balanceReply(t: Turn, member: Member): Reply {
  return {
    mode: baseMode(t.ledger),
    say: [say.balanceLine(member, memberBalance(t.ledger, member.id))],
    view: 'passbook',
    passbookMemberId: member.id,
  }
}

/* ───────────── confirm and card ───────────── */

/** Ask हाँ / नहीं for an action, showing the entry it would save as a pending card. */
export function confirm(t: Turn, action: PendingAction, card: CardView | null = cardFor(t.ledger, action, 'pending')): Reply {
  const warn = action.kind === 'unusual' || (action.kind === 'loan' && action.amount > cashInBox(t.ledger))
  return { mode: { kind: 'confirm', action }, say: question(t, action), card, earcon: warn ? 'warn' : null }
}

function question(t: Turn, action: PendingAction): Say[] {
  const { ledger } = t
  switch (action.kind) {
    case 'entry': {
      const card = actionCard(ledger, action, 'pending')
      return [say.readback(speakable(ledger, card.memberId), card.savings, card.repayment, card.loanLeft, card.interest)]
    }
    case 'loan': {
      const ask = say.loanConfirm(speakable(ledger, action.memberId), action.amount)
      const cash = cashInBox(ledger)
      return action.amount > cash ? [say.lowCash(cash), ask] : [ask]
    }
    case 'absent':
      return [say.absentConfirm(speakable(ledger, action.memberId))]
    case 'unusual':
      return [say.unusual(action.amount)]
    case 'undo': {
      const memberId = t.engine.undoStack.at(-1)?.memberId
      return [memberId ? say.undoConfirm(speakable(ledger, memberId)) : say.undoConfirmLast()]
    }
    case 'markMissingAbsent':
      return [say.closeMissing(action.memberIds.map((id) => speakable(ledger, id)))]
    case 'addMember':
      return memberQuestion(action.member)
  }
}

/** The card for an action, or null when it is not about one member's entry. */
export function cardFor(ledger: LedgerState, action: PendingAction, status: CardView['status']): CardView | null {
  switch (action.kind) {
    case 'entry':
    case 'loan':
    case 'absent':
      return actionCard(ledger, action, status)
    case 'unusual':
      return cardFor(ledger, action.then, status)
    default:
      return null
  }
}

/** The member's entry as it will be after the action: the single source for read-back, card and save. */
export function actionCard(ledger: LedgerState, action: SaveAction, status: CardView['status']): CardView {
  const memberId = action.kind === 'entry' ? action.draft.memberId : action.memberId
  const existing = todaysEntry(ledger, memberId)
  const before = { savings: existing?.savings ?? 0, repayment: existing?.repayment ?? 0, loanGiven: existing?.loanGiven ?? 0 }
  // Try the entry on a copy of the books: the split into interest and principal comes from the same maths as saving it.
  const card = (present: boolean, savings: number, repayment: number, loanGiven: number): CardView => {
    const step = trialStep(ledger, { memberId, present, savings, repayment, loanGiven })
    return { memberId, present, savings, repayment, loanGiven, interest: step.interest, loanLeft: step.loanLeft, status }
  }
  switch (action.kind) {
    case 'entry': {
      const { draft, mode } = action
      return mode === 'add'
        ? card(true, before.savings + (draft.savings ?? 0), before.repayment + (draft.repayment ?? 0), before.loanGiven)
        : card(true, draft.savings ?? before.savings, draft.repayment ?? before.repayment, before.loanGiven)
    }
    case 'loan':
      return card(true, before.savings, before.repayment, before.loanGiven + action.amount)
    case 'absent':
      return card(false, 0, 0, 0)
  }
}

type Amounts = Pick<Entry, 'memberId' | 'present' | 'savings' | 'repayment' | 'loanGiven'>

/** Interest paid and principal left if this entry were saved in the open meeting. */
function trialStep(ledger: LedgerState, amounts: Amounts): { interest: number; loanLeft: number } {
  const open = openMeeting(ledger)
  if (!open) return { interest: 0, loanLeft: memberBalance(ledger, amounts.memberId).loan }
  const trial = putEntry(ledger, { ...amounts, id: 'trial', at: '', source: 'voice' })
  const step = loanStep(trial, amounts.memberId, open.id)
  return { interest: step?.interestPaid ?? 0, loanLeft: step?.principal ?? 0 }
}

/** A card for an entry already in the books (shown while undoing it). */
export function entryCardOf(ledger: LedgerState, entry: Entry, status: CardView['status']): CardView {
  const { memberId, present, savings, repayment, loanGiven } = entry
  const open = openMeeting(ledger)
  const step = open ? loanStep(ledger, memberId, open.id) : undefined
  const interest = step?.interestPaid ?? 0
  return { memberId, present, savings, repayment, loanGiven, interest, loanLeft: memberBalance(ledger, memberId).loan, status }
}
