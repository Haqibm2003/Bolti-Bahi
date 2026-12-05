/**
 * The dialogue engine (SPEC §5): a pure function from (state, books, input) to the next
 * state, the books and what to say and show. Nothing is saved without a हाँ, every saved
 * change in a meeting can be undone, and no input in any mode throws.
 */
import type {
  Draft,
  EngineContext,
  EngineInput,
  EngineMode,
  EngineOutput,
  EngineState,
  Intent,
  LedgerState,
  MemberId,
  PendingAction,
  RecognitionError,
  Say,
  TapAction,
} from '../contracts'
import { isValidAmount, openMeeting } from '../domain/ledger'
import { proceed } from './entries'
import * as say from './messages'
import { onIntent } from './modes'
import { asksQuestion, baseMode, fail, isBalanceQuery, keypadFor, memberById, type Reply, type Turn } from './turn'

export function initialEngine(ledger: LedgerState): EngineState {
  return { mode: baseMode(ledger), failures: 0, lastSay: [], undoStack: [] }
}

export function step(engine: EngineState, ledger: LedgerState, input: EngineInput, ctx: EngineContext): EngineOutput {
  try {
    return advance(engine, ledger, input, ctx)
  } catch {
    // Last-resort guard: a bug must never freeze a live meeting. The books stay as they were.
    return {
      engine: { ...engine, mode: baseMode(ledger), failures: 0 },
      ledger,
      say: [say.notUnderstood()],
      earcon: 'error',
      expectsReply: false,
      card: null,
      view: null,
      passbookMemberId: null,
      keypad: null,
    }
  }
}

/** `step` without its last-resort guard; exported so tests can show the guard is never needed. */
export function advance(engine: EngineState, ledger: LedgerState, input: EngineInput, ctx: EngineContext): EngineOutput {
  const t: Turn = {
    engine: settle(engine, ledger),
    ledger,
    ctx,
    source: input.kind === 'utterance' ? input.source : 'keypad',
    heard: input.kind === 'utterance' ? input.alternatives : [],
  }
  return finish(t, stayOnKeypad(input, react(t, input)))
}

function react(t: Turn, input: EngineInput): Reply {
  switch (input.kind) {
    case 'utterance':
      return utterance(t, input.alternatives)
    case 'tap':
      return onIntent(t, TAP_INTENTS[input.action])
    case 'silence':
      return silence(t)
    case 'speechError':
      return speechError(t, input.error)
    case 'keypad':
      return onIntent(t, keypadIntent(t, input))
    case 'form':
      return form(t, input.draft)
  }
}

const TAP_INTENTS: Record<TapAction, Intent> = {
  yes: { type: 'yes' },
  no: { type: 'no' },
  cancel: { type: 'cancel' },
  repeat: { type: 'repeat' },
  help: { type: 'help' },
  start: { type: 'startMeeting' },
  close: { type: 'closeMeeting' },
  undo: { type: 'undo' },
}

function utterance(t: Turn, alternatives: string[]): Reply {
  const texts = alternatives.map((text) => text.trim()).filter((text) => text.length > 0)
  return texts.length > 0 ? onIntent(t, understand(t, texts)) : silence(t)
}

/** The parser's best reading; a parser fault counts as not understood. */
function understand(t: Turn, texts: string[]): Intent {
  try {
    return t.ctx.parse(texts, t.ledger.group.members).intent
  } catch {
    return { type: 'unknown' }
  }
}

function silence(t: Turn): Reply {
  const { mode } = t.engine
  if (mode.kind === 'keypad') return { mode, say: [say.silence()], earcon: 'error', failures: 'keep', keepLastSay: true }
  return fail(t, [say.silence()])
}

const SPEECH_ERROR_LINES: Partial<Record<RecognitionError, () => Say>> = {
  'not-allowed': say.micBlocked,
  'service-not-allowed': say.micBlocked,
  'audio-capture': say.micBlocked,
  network: say.speechOffline,
  unsupported: say.speechUnsupported,
  'insecure-context': say.speechUnsupported,
  'language-not-supported': say.speechUnsupported,
}

/** The recognizer failed: explain, and hand any pending field to the keypad. "no-speech" is silence. */
function speechError(t: Turn, error: RecognitionError): Reply {
  const { mode } = t.engine
  if (error === 'aborted') return { mode, say: [], failures: 'keep', expectsReply: false }
  const line = SPEECH_ERROR_LINES[error]
  if (!line) return silence(t)
  const keypad = keypadFor(mode)
  return {
    mode: keypad ?? mode,
    say: [line()],
    earcon: 'error',
    keepLastSay: true,
    // Listening again would only fail again.
    expectsReply: false,
    failures: keypad ? 0 : 'keep',
    keypad: isRecount(mode) ? { field: 'cash' } : null,
  }
}

const isRecount = (mode: EngineMode): boolean => mode.kind === 'closing' && mode.stage === 'mismatch'

/** A keypad answer as the intent it stands for; an invalid value is not understood. */
function keypadIntent(t: Turn, input: { memberId?: MemberId; amount?: number }): Intent {
  const wantsMember = keypadFor(t.engine.mode)?.field === 'member'
  const { memberId, amount } = input
  if (memberId !== undefined && (wantsMember || amount === undefined)) {
    return memberById(t.ledger, memberId)
      ? { type: 'member', member: { kind: 'matched', memberId, heard: '', score: 1 } }
      : { type: 'unknown' }
  }
  return amount !== undefined && isValidAmount(amount) ? { type: 'amount', amount } : { type: 'unknown' }
}

/** The keypad entry form: one complete action, through the same validation and read-back as voice. */
function form(t: Turn, draft: Draft): Reply {
  if (!openMeeting(t.ledger)) return { mode: baseMode(t.ledger), say: [say.noMeeting()], earcon: 'warn' }
  const clean = formDraft(t, draft)
  return clean ? proceed(t, clean, true) : fail(t, [say.notUnderstood()], { kind: 'ready' })
}

/** A form draft with unknown members dropped; undefined when an amount is not whole rupees. */
function formDraft(t: Turn, draft: Draft): Draft | undefined {
  const { savings, repayment, loan } = draft
  if (![savings, repayment, loan].every((n) => n === undefined || isValidAmount(n))) return undefined
  const memberId = memberById(t.ledger, draft.memberId)?.id
  switch (draft.kind) {
    case 'entry':
      // An entry form whose only amount is a loan gives a loan.
      return loan !== undefined && loan > 0 && !savings && !repayment
        ? { kind: 'loan', memberId, loan }
        : { kind: 'entry', memberId, savings, repayment }
    case 'loan':
      return { kind: 'loan', memberId, loan }
    case 'absent':
      return { kind: 'absent', memberId }
    default:
      return undefined
  }
}

/** After a keypad or form answer, the next question stays on the keypad. */
function stayOnKeypad(input: EngineInput, reply: Reply): Reply {
  if (input.kind !== 'keypad' && input.kind !== 'form') return reply
  if (isRecount(reply.mode)) return { ...reply, keypad: { field: 'cash' } }
  const keypad = keypadFor(reply.mode)
  return keypad && keypad !== reply.mode ? { ...reply, mode: keypad } : reply
}

/* ───────────── state repair and output ───────────── */

/** Repairs a state that no longer fits the books (e.g. after a reset or import): back to ready / idle. */
function settle(engine: EngineState, ledger: LedgerState): EngineState {
  const { mode } = engine
  const open = openMeeting(ledger) !== undefined
  if (mode.kind === 'idle') return open ? { ...engine, mode: { kind: 'ready' } } : engine
  const fits = (open || needsNoMeeting(mode)) && modeMembers(mode).every((id) => memberById(ledger, id))
  return fits ? engine : { ...engine, mode: baseMode(ledger), failures: 0 }
}

/** The questions that need no open meeting: whose balance to read, and adding a member. */
function needsNoMeeting(mode: EngineMode): boolean {
  switch (mode.kind) {
    case 'confirm':
      return mode.action.kind === 'addMember'
    case 'askMember':
    case 'chooseMember':
      return isBalanceQuery(mode.draft)
    case 'keypad':
      return mode.field === 'member' && isBalanceQuery(mode.draft)
    default:
      return false
  }
}

function modeMembers(mode: EngineMode): MemberId[] {
  switch (mode.kind) {
    case 'confirm':
      return actionMembers(mode.action)
    case 'chooseMember':
      return [...mode.candidates, ...optional(mode.draft.memberId)]
    case 'askAmount':
    case 'askMember':
    case 'whichSlot':
    case 'whichField':
    case 'editOrAdd':
    case 'keypad':
      return optional(mode.draft.memberId)
    default:
      return []
  }
}

/** Members a pending action names; undo and mark-absent check theirs when carried out. */
function actionMembers(action: PendingAction): MemberId[] {
  switch (action.kind) {
    case 'entry':
      return [action.draft.memberId]
    case 'loan':
    case 'absent':
      return [action.memberId]
    case 'unusual':
      return actionMembers(action.then)
    default:
      return []
  }
}

const optional = (id: MemberId | undefined): MemberId[] => (id === undefined ? [] : [id])

/** Somewhere in an entry or close flow, where the meeting screen holds the card and the buttons. */
const inMeetingFlow = (mode: EngineMode): boolean => mode.kind !== 'idle' && mode.kind !== 'ready' && !needsNoMeeting(mode)

function finish(t: Turn, reply: Reply): EngineOutput {
  const failures = reply.failures === 'keep' ? t.engine.failures : (reply.failures ?? 0)
  const engine: EngineState = {
    mode: reply.mode,
    failures,
    lastSay: reply.keepLastSay || reply.say.length === 0 ? t.engine.lastSay : reply.say,
    undoStack: reply.undoStack ?? t.engine.undoStack,
  }
  const entersFlow = inMeetingFlow(reply.mode) && !inMeetingFlow(t.engine.mode)
  return {
    engine,
    ledger: reply.ledger ?? t.ledger,
    say: reply.say,
    earcon: reply.earcon ?? null,
    expectsReply: reply.expectsReply ?? (asksQuestion(reply.mode) && failures < 2),
    card: reply.card,
    view: reply.view ?? (entersFlow ? 'meeting' : null),
    passbookMemberId: reply.passbookMemberId ?? null,
    keypad: reply.mode.kind === 'keypad' ? { field: reply.mode.field } : (reply.keypad ?? null),
  }
}
