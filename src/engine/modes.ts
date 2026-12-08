/**
 * Intent handling per engine mode (SPEC §5 transitions). cancel / repeat / help work in
 * every mode; anything else a mode does not expect is a failure that asks again.
 */
import type { Draft, EngineMode, Intent, Member, MemberMatch, PendingAction, Question, Slot } from '../contracts'
import { expectedCash, isValidAmount, openMeeting } from '../domain/ledger'
import { askUndo, awaitCash, beginClose, checkCash, close, commit, start } from './commit'
import {
  askAmount,
  askMember,
  balanceReply,
  chooseMember,
  type EntryAction,
  type EntryIntent,
  isEntrySlot,
  proceed,
  readAmounts,
  revised,
  saysAmount,
  validAmount,
  validateEntry,
  whichSlot,
  withSlot,
} from './entries'
import { proposeMember } from './members'
import * as say from './messages'
import { answerQuestion } from './questions'
import { ordinalIn } from './ordinal'
import {
  asksQuestion,
  baseMode,
  fail,
  hasAmounts,
  isBalanceQuery,
  type KeypadMode,
  memberById,
  type Reply,
  speakable,
  type Turn,
  who,
} from './turn'

type Mode<K extends EngineMode['kind']> = Extract<EngineMode, { kind: K }>

export function onIntent(t: Turn, intent: Intent): Reply {
  switch (intent.type) {
    case 'cancel':
      return cancelled(t)
    case 'repeat':
      return repeat(t)
    case 'help':
      return help(t)
    case 'ask':
      return ask(t, intent.question)
  }
  const { mode } = t.engine
  switch (mode.kind) {
    case 'idle':
      return idle(t, intent)
    case 'ready':
      return ready(t, intent)
    case 'confirm':
      return confirming(t, mode.action, intent)
    case 'askAmount':
      return askingAmount(t, mode, intent)
    case 'askMember':
      return askingMember(t, mode.draft, intent)
    case 'chooseMember':
      return choosingMember(t, mode, intent)
    case 'whichSlot':
      return choosingSlot(t, mode, intent)
    case 'whichField':
      return choosingField(t, mode.draft, intent)
    case 'editOrAdd':
      return choosingEditOrAdd(t, mode.draft, intent)
    case 'closing':
      return closing(t, mode, intent)
    case 'keypad':
      return onKeypad(t, mode, intent)
  }
}

/* ───────────── any mode ───────────── */

const cancelled = (t: Turn): Reply => ({ mode: baseMode(t.ledger), say: [say.cancelled()], card: null })

function repeat(t: Turn): Reply {
  const { mode, lastSay } = t.engine
  return { mode, say: lastSay.length > 0 ? lastSay : [say.nothingToRepeat()], failures: 'keep', keepLastSay: true }
}

/** The help line; while a question is pending it is asked again after the help. */
function help(t: Turn): Reply {
  const { mode, lastSay } = t.engine
  return asksQuestion(mode)
    ? { mode, say: [say.help(), ...lastSay], failures: 'keep', keepLastSay: true }
    : { mode, say: [say.help()], failures: 'keep' }
}

/** A question about the books, answered in any mode; a pending question is asked again after it. */
function ask(t: Turn, question: Question): Reply {
  const { mode, lastSay } = t.engine
  const answer = answerQuestion(t.ledger, question)
  return asksQuestion(mode)
    ? { mode, say: [...answer, ...lastSay], failures: 'keep', keepLastSay: true }
    : { mode, say: answer, failures: 'keep' }
}

/* ───────────── idle and ready ───────────── */

function idle(t: Turn, intent: Intent): Reply {
  switch (intent.type) {
    case 'startMeeting':
      return start(t)
    case 'balance':
      return askBalance(t, intent.member)
    case 'addMember':
      return proposeMember(t, intent.name)
    case 'undo':
      return { mode: t.engine.mode, say: [say.nothingToUndo()], earcon: 'warn' }
    case 'entry':
    case 'loan':
    case 'absent':
    case 'member':
    case 'closeMeeting':
      return { mode: t.engine.mode, say: [say.noMeeting()], earcon: 'warn' }
    default:
      return fail(t, [say.notUnderstood()])
  }
}

function ready(t: Turn, intent: Intent): Reply {
  switch (intent.type) {
    case 'startMeeting':
      return { mode: t.engine.mode, say: [say.alreadyOpen()], earcon: 'warn' }
    case 'closeMeeting':
      return beginClose(t)
    case 'entry':
      return startEntry(t, intent)
    case 'loan':
      return startLoan(t, intent.member, intent.amount)
    case 'absent':
      return startAbsent(t, intent.member)
    case 'balance':
      return askBalance(t, intent.member)
    case 'addMember':
      return proposeMember(t, intent.name)
    case 'undo':
      return askUndo(t)
    case 'member':
      return startWithName(t, intent.member)
    default:
      return fail(t, [say.notUnderstood()])
  }
}

function startEntry(t: Turn, intent: EntryIntent): Reply {
  const heard = readAmounts(intent)
  const person = who(t.ledger, intent.member)
  const draft = revised({ kind: 'entry' }, heard, person)
  if (heard.unplaced !== undefined) return whichSlot(draft, heard.unplaced)
  if (heard.ask) return askAmount(draft, heard.ask)
  if (person.kind === 'some') return hasAmounts(draft) ? chooseMember(draft, person.candidates) : nameChoice(person.candidates)
  if (person.kind === 'none' && !hasAmounts(draft)) return fail(t, [say.notUnderstood()])
  return proceed(t, draft)
}

/** A name on its own starts that member's entry: "सविता देवी। कितनी बचत?". */
function startWithName(t: Turn, match: MemberMatch): Reply {
  const person = who(t.ledger, match)
  if (person.kind === 'one') return proceed(t, { kind: 'entry', memberId: person.member.id })
  if (person.kind === 'some') return nameChoice(person.candidates)
  return fail(t, [say.unknownMember()])
}

/**
 * "सविता देवी या सरिता देवी?" for a name said without amounts. The answer is a name, which
 * `ready` handles as above; a chooseMember mode with an amount-less draft is a balance query.
 */
const nameChoice = (candidates: Member[]): Reply => ({
  mode: { kind: 'ready' },
  say: [say.chooseMember(candidates)],
  expectsReply: true,
})

function startLoan(t: Turn, match: MemberMatch, amount: number | undefined): Reply {
  const person = who(t.ledger, match)
  const draft: Draft = { kind: 'loan', memberId: person.kind === 'one' ? person.member.id : undefined, loan: validAmount(amount) }
  return person.kind === 'some' ? chooseMember(draft, person.candidates) : proceed(t, draft)
}

function startAbsent(t: Turn, match: MemberMatch): Reply {
  const person = who(t.ledger, match)
  const draft: Draft = { kind: 'absent', memberId: person.kind === 'one' ? person.member.id : undefined }
  return person.kind === 'some' ? chooseMember(draft, person.candidates) : proceed(t, draft)
}

function askBalance(t: Turn, match: MemberMatch): Reply {
  const person = who(t.ledger, match)
  if (person.kind === 'one') return balanceReply(t, person.member)
  const query: Draft = { kind: 'entry' }
  return person.kind === 'some' ? chooseMember(query, person.candidates) : askMember(query)
}

/* ───────────── confirm and its follow-ups ───────────── */

function confirming(t: Turn, action: PendingAction, intent: Intent): Reply {
  if (intent.type === 'yes') return commit(t, action)
  if (intent.type === 'no') {
    return action.kind === 'entry' ? { mode: { kind: 'whichField', draft: action.draft }, say: [say.whichField()] } : cancelled(t)
  }
  const entry = action.kind === 'entry' ? action : action.kind === 'unusual' && action.then.kind === 'entry' ? action.then : undefined
  if (entry && intent.type === 'entry' && saysAmount(intent)) {
    // Savings that were read back are accepted; savings still waiting on "पक्का?" are not.
    return correct(t, entry, intent, action.kind === 'entry' ? entry.draft.savings : undefined)
  }
  return fail(t, [say.yesNo()])
}

/** "किस्त चार सौ" while confirming an entry: merge it and read back again. */
function correct(t: Turn, action: EntryAction, intent: EntryIntent, accepted: number | undefined): Reply {
  const { memberId } = action.draft
  return revise(t, action.draft, intent, (draft) =>
    draft.memberId === memberId
      ? validateEntry(t, { ...action, draft: { ...draft, kind: 'entry', memberId } }, accepted)
      : proceed(t, draft),
  )
}

/** Merges a later entry utterance into a draft and asks whatever it leaves open; `next` carries on. */
function revise(t: Turn, draft: Draft, intent: EntryIntent, next: (draft: Draft) => Reply): Reply {
  const heard = readAmounts(intent)
  const person = who(t.ledger, intent.member)
  const merged = revised(draft, heard, person)
  if (heard.unplaced !== undefined) return whichSlot(merged, heard.unplaced)
  if (heard.ask) return askAmount(merged, heard.ask)
  if (person.kind === 'some') return chooseMember({ ...merged, memberId: undefined }, person.candidates)
  return next(merged)
}

/** After "नहीं": "क्या बदलना है: नाम, बचत या किस्त?". */
function choosingField(t: Turn, draft: Draft, intent: Intent): Reply {
  switch (intent.type) {
    case 'field':
      if (intent.field === 'name') return askMember({ ...draft, memberId: undefined })
      if (isEntrySlot(intent.field)) return askAmount(draft, intent.field)
      break
    case 'member': {
      const person = who(t.ledger, intent.member)
      if (person.kind === 'one') return proceed(t, { ...draft, memberId: person.member.id })
      if (person.kind === 'some') return chooseMember({ ...draft, memberId: undefined }, person.candidates)
      break
    }
    case 'entry':
      if (saysAmount(intent)) return revise(t, draft, intent, (merged) => proceed(t, merged))
      break
  }
  return fail(t, [say.whichField()])
}

function choosingEditOrAdd(t: Turn, draft: Mode<'editOrAdd'>['draft'], intent: Intent): Reply {
  if (intent.type === 'replace' || intent.type === 'add') {
    return validateEntry(t, { kind: 'entry', draft: { ...draft, kind: 'entry' }, mode: intent.type })
  }
  return fail(t, [say.editOrAdd(speakable(t.ledger, draft.memberId))])
}

/* ───────────── questions for one value ───────────── */

function askingAmount(t: Turn, { draft, field }: Mode<'askAmount'>, intent: Intent): Reply {
  const amount = amountFor(intent, field)
  if (amount === undefined) return fail(t, [say.askFor(field)])
  const filled = withSlot(draft, field, amount)
  const person = intent.type === 'entry' ? who(t.ledger, intent.member) : undefined
  // "सविता सौ" answers the amount and, if nobody was named yet, the member too.
  return proceed(t, person?.kind === 'one' && !draft.memberId ? { ...filled, memberId: person.member.id } : filled)
}

/** The amount an answer gives for `field`: a bare amount, or an entry / loan utterance stating it. */
function amountFor(intent: Intent, field: Slot): number | undefined {
  switch (intent.type) {
    case 'amount':
      return validAmount(intent.amount)
    case 'entry':
      return (isEntrySlot(field) ? validAmount(intent[field]) : undefined) ?? loneAmount(intent)
    case 'loan':
      return field === 'loan' ? validAmount(intent.amount) : undefined
    default:
      return undefined
  }
}

/** An entry utterance that is just one amount with no keyword, e.g. "सविता, सौ". */
function loneAmount(intent: EntryIntent): number | undefined {
  const keyed = intent.savings !== undefined || intent.repayment !== undefined
  return !keyed && intent.loose.length === 1 ? validAmount(intent.loose[0]) : undefined
}

function askingMember(t: Turn, draft: Draft, intent: Intent): Reply {
  const person = who(t.ledger, memberOf(intent))
  if (person.kind === 'one') return withMember(t, draft, person.member, intent)
  if (person.kind === 'some') return chooseMember(draft, person.candidates)
  return fail(t, [say.unknownMember()])
}

/** "सविता देवी या सरिता देवी?": a name, or "पहली / दूसरी". */
function choosingMember(t: Turn, mode: Mode<'chooseMember'>, intent: Intent): Reply {
  const person = who(t.ledger, memberOf(intent))
  if (person.kind === 'one') return withMember(t, mode.draft, person.member, intent)
  const index = ordinalIn(t.heard)
  const picked = index === undefined ? undefined : memberById(t.ledger, mode.candidates[index])
  if (picked) return withMember(t, mode.draft, picked)
  if (person.kind === 'some') {
    const candidates = person.candidates.map((m) => m.id)
    return fail(t, [say.chooseMember(person.candidates)], { ...mode, candidates })
  }
  return fail(t, [say.chooseMember(mode.candidates.map((id) => speakable(t.ledger, id)))])
}

/** The member match an utterance carries, whatever its intent. */
function memberOf(intent: Intent): MemberMatch | undefined {
  switch (intent.type) {
    case 'entry':
    case 'loan':
    case 'absent':
    case 'balance':
    case 'member':
      return intent.member
    default:
      return undefined
  }
}

/** A member given in answer to "किसका?": speak their balance, or carry on with the draft. */
function withMember(t: Turn, draft: Draft, member: Member, intent?: Intent): Reply {
  if (isBalanceQuery(draft)) return balanceReply(t, member)
  const named: Draft = { ...draft, memberId: member.id }
  if (intent?.type === 'entry' && draft.kind === 'entry') {
    return proceed(t, revised(named, readAmounts(intent), { kind: 'one', member }))
  }
  if (intent?.type === 'loan' && draft.kind === 'loan') return proceed(t, { ...named, loan: draft.loan ?? validAmount(intent.amount) })
  return proceed(t, named)
}

/** "100 रुपये — बचत या किस्त?". */
function choosingSlot(t: Turn, { draft, amount }: Mode<'whichSlot'>, intent: Intent): Reply {
  if (intent.type === 'field' && isEntrySlot(intent.field)) return proceed(t, withSlot(draft, intent.field, amount))
  if (intent.type === 'entry') {
    const heard = readAmounts(intent)
    if (heard.savings !== undefined || heard.repayment !== undefined) return proceed(t, revised(draft, heard, { kind: 'none' }))
    const slot = intent.missing.find(isEntrySlot)
    if (slot) return proceed(t, withSlot(draft, slot, amount))
  }
  return fail(t, [say.whichSlot(amount)])
}

/* ───────────── closing ───────────── */

function closing(t: Turn, mode: Mode<'closing'>, intent: Intent): Reply {
  const counted = cashFor(intent)
  if (counted !== undefined) return checkCash(t, counted)
  if (intent.type === 'undo') return askUndo(t)
  if (intent.type === 'closeMeeting') {
    if (mode.stage === 'mismatch' && mode.counted !== null && isValidAmount(mode.counted)) {
      return close(t, mode.counted, true, say.closedWithDiff())
    }
    // Nothing counted yet: the count is still needed.
    return { ...awaitCash(t), failures: 'keep' }
  }
  return fail(t, mode.stage === 'awaitCash' ? awaitCash(t).say : [say.mismatchNext()])
}

/** A counted cash figure: "पेटी में 3300" is an amount; a lone number without a name also counts. */
function cashFor(intent: Intent): number | undefined {
  if (intent.type === 'amount') return validAmount(intent.amount)
  if (intent.type === 'entry' && intent.member.kind === 'none') return loneAmount(intent)
  return undefined
}

/* ───────────── keypad ───────────── */

/** Answers (typed or spoken) go to the question the keypad replaced; misses point back to the keypad. */
function onKeypad(t: Turn, mode: KeypadMode, intent: Intent): Reply {
  const reply = onIntent({ ...t, engine: { ...t.engine, mode: resumed(t, mode), failures: 0 } }, intent)
  if (!reply.failed) return reply
  return { mode, say: [say.keypadFallback()], earcon: 'error', failed: true, failures: 'keep', keepLastSay: true }
}

function resumed(t: Turn, mode: KeypadMode): EngineMode {
  switch (mode.resume) {
    case 'askMember':
      return { kind: 'askMember', draft: mode.draft }
    case 'closing': {
      const open = openMeeting(t.ledger)
      return open ? { kind: 'closing', stage: 'awaitCash', expected: expectedCash(open), counted: null } : baseMode(t.ledger)
    }
    case 'askAmount':
      return { kind: 'askAmount', draft: mode.draft, field: mode.field === 'member' || mode.field === 'cash' ? 'savings' : mode.field }
  }
}
