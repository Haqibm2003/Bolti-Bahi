/**
 * Shapes shared by the engine's handlers: one `Turn` in, one `Reply` out.
 * `step` (engine.ts) turns a Reply into the public EngineOutput.
 */
import type {
  CardView,
  Draft,
  Earcon,
  EngineContext,
  EngineMode,
  EngineState,
  EntrySource,
  KeypadField,
  LedgerState,
  Member,
  MemberId,
  MemberMatch,
  Say,
  View,
} from '../contracts'
import { openMeeting } from '../domain/ledger'
import * as say from './messages'

export interface Turn {
  engine: EngineState
  ledger: LedgerState
  ctx: EngineContext
  /** How the input reached the app; stamped on the entries it commits. */
  source: EntrySource
  /** Raw recognition alternatives (utterances only), for words with no intent such as "पहली". */
  heard: string[]
}

/** What a handler decided. Omitted fields take the defaults applied in `step`. */
export interface Reply {
  mode: EngineMode
  say: Say[]
  earcon?: Earcon | null
  /** Set when the books changed. */
  ledger?: LedgerState
  undoStack?: EngineState['undoStack']
  /** undefined = leave the card as it is; null = clear it. */
  card?: CardView | null
  view?: View | null
  passbookMemberId?: MemberId | null
  /** Failed tries after this turn, or 'keep' for neutral input (repeat, help). Default 0: understood. */
  failures?: number | 'keep'
  /** Set by `fail`: the input was not understood. */
  failed?: boolean
  /** Keep lastSay as it was, so "फिर से बोलो" repeats the question rather than a prompt. */
  keepLastSay?: boolean
  /** Overrides the default: true while a question is pending and fewer than two tries failed. */
  expectsReply?: boolean
  /** A keypad to show although the mode is not 'keypad'. */
  keypad?: { field: KeypadField } | null
}

export type KeypadMode = Extract<EngineMode, { kind: 'keypad' }>

const UNDO_LIMIT = 30

export const baseMode = (ledger: LedgerState): EngineMode => (openMeeting(ledger) ? { kind: 'ready' } : { kind: 'idle' })

export const hasAmounts = (draft: Draft): boolean => draft.savings !== undefined || draft.repayment !== undefined

/** While asking for a member, an entry draft with no amounts stands for "whose balance?" (SPEC §5). */
export const isBalanceQuery = (draft: Draft): boolean =>
  draft.kind === 'entry' && !hasAmounts(draft) && draft.loan === undefined

/** Modes waiting for an answer to something the app asked. */
export const asksQuestion = (mode: EngineMode): boolean =>
  mode.kind !== 'idle' && mode.kind !== 'ready' && mode.kind !== 'keypad'

export function memberById(ledger: LedgerState, id: MemberId | undefined): Member | undefined {
  return id === undefined ? undefined : ledger.group.members.find((m) => m.id === id)
}

/** The member to name in a line; a stand-in only if the books changed under a pending question. */
export const speakable = (ledger: LedgerState, id: MemberId): Member =>
  memberById(ledger, id) ?? { id, name: id, nameLatin: id, aliases: [] }

/** A parser's member match, checked against the member list (unknown ids are dropped). */
export type Who = { kind: 'one'; member: Member } | { kind: 'some'; candidates: Member[] } | { kind: 'none' }

export function who(ledger: LedgerState, match: MemberMatch | undefined): Who {
  if (match?.kind === 'matched') {
    const member = memberById(ledger, match.memberId)
    return member ? { kind: 'one', member } : { kind: 'none' }
  }
  if (match?.kind === 'ambiguous') {
    const candidates = [...new Set(match.candidates)].flatMap((id) => memberById(ledger, id) ?? [])
    if (candidates.length === 1) return { kind: 'one', member: candidates[0] }
    if (candidates.length > 1) return { kind: 'some', candidates }
  }
  return { kind: 'none' }
}

export function pushUndo(stack: EngineState['undoStack'], memberId: MemberId | null, before: LedgerState): EngineState['undoStack'] {
  return [...stack, { memberId, ledger: before }].slice(-UNDO_LIMIT)
}

/** The keypad that answers a mode's question, for modes that fall back to one (SPEC §5). */
export function keypadFor(mode: EngineMode): KeypadMode | undefined {
  switch (mode.kind) {
    case 'askAmount':
      return { kind: 'keypad', draft: mode.draft, field: mode.field, resume: 'askAmount' }
    case 'askMember':
    case 'chooseMember':
      return { kind: 'keypad', draft: mode.draft, field: 'member', resume: 'askMember' }
    case 'whichSlot':
      // The number pad cannot pick a slot; it asks for the savings amount instead.
      return { kind: 'keypad', draft: mode.draft, field: 'savings', resume: 'askAmount' }
    case 'closing':
      return mode.stage === 'awaitCash' ? { kind: 'keypad', draft: { kind: 'entry' }, field: 'cash', resume: 'closing' } : undefined
    case 'keypad':
      return mode
    default:
      return undefined
  }
}

/**
 * A not-understood answer: say `retry` and stay in `stay`. On the second failure in a row
 * the keypad takes over where the question has a field; in ready / idle the help hint is given.
 */
export function fail(t: Turn, retry: Say[], stay: EngineMode = t.engine.mode): Reply {
  const failures = t.engine.failures + 1
  const base = { earcon: 'error', failed: true, keepLastSay: true } as const
  if (failures >= 2) {
    const keypad = keypadFor(stay)
    if (keypad && stay.kind !== 'keypad') return { ...base, mode: keypad, say: [say.keypadFallback()] }
    if (stay.kind === 'ready' || stay.kind === 'idle') return { ...base, mode: stay, say: [say.help()], failures }
  }
  return { ...base, mode: stay, say: retry, failures }
}
