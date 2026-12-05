/**
 * Offline-first sync by backup file. A bookkeeper sends her group's backup on WhatsApp; the CRP
 * opens it on her own phone. There is no server, so the rule is simple: closed meetings only ever
 * grow. A copy is taken when it adds meetings on top of exactly the meetings this phone already
 * has; an older copy, or one that differs at a closed meeting, changes nothing and says why.
 * Pure and deterministic.
 */
import type { LedgerState, Say } from '../contracts'
import { dateEn, dateHi } from './format'
import { counted, say } from './reportParts'
import { genesis, sealCode, sealOf } from './seal'

export type SyncOutcome =
  /** A group this phone did not have. */
  | { kind: 'added' }
  /** The same books with `newMeetings` more closed meetings (0: only names or details changed). */
  | { kind: 'updated'; newMeetings: number }
  /** Nothing new. */
  | { kind: 'same' }
  /** This phone already has `missing` meetings the file lacks. */
  | { kind: 'older'; missing: number }
  /** The two copies differ at closed meeting `at` (0: the opening from the paper books). */
  | { kind: 'conflict'; at: number }
  /** A meeting is open on this phone; taking the file now could lose entries being made. */
  | { kind: 'busy'; meeting: number }

/** What taking `incoming` would do to the books this phone has for the same group (`current`). */
export function compareBooks(current: LedgerState | undefined, incoming: LedgerState): SyncOutcome {
  if (!current) return { kind: 'added' }
  const open = current.meetings.find((m) => m.status === 'open')
  if (open) return { kind: 'busy', meeting: open.number }
  if (genesis(current.group) !== genesis(incoming.group)) return { kind: 'conflict', at: 0 }
  const mine = current.meetings
  const theirs = incoming.meetings.filter((m) => m.status === 'closed')
  for (let i = 0; i < Math.min(mine.length, theirs.length); i++) {
    // Compare what was recorded, not the stored seals, so a copy made before seals existed still matches.
    if (sealOf(mine[i], '') !== sealOf(theirs[i], '')) return { kind: 'conflict', at: i + 1 }
  }
  if (mine.length > theirs.length) return { kind: 'older', missing: mine.length - theirs.length }
  const newMeetings = theirs.length - mine.length
  if (newMeetings > 0) return { kind: 'updated', newMeetings }
  return JSON.stringify(current.group) === JSON.stringify(incoming.group) ? { kind: 'same' } : { kind: 'updated', newMeetings: 0 }
}

/** True when the phone should take the file. */
export const takesFile = (outcome: SyncOutcome): boolean => outcome.kind === 'added' || outcome.kind === 'updated'

/**
 * The file as it is taken: an open meeting in it is left out, because the bookkeeper is still
 * recording it and will send it again once it is closed.
 */
export function closedPart(state: LedgerState): LedgerState {
  return { ...state, meetings: state.meetings.filter((m) => m.status === 'closed') }
}

/** What happened, in words, for the list under the import button. */
export function outcomeText(outcome: SyncOutcome): Say {
  switch (outcome.kind) {
    case 'added':
      return say('नया समूह जुड़ गया', 'New group added')
    case 'updated':
      return outcome.newMeetings > 0
        ? say(`${counted(outcome.newMeetings, 'नई बैठक', 'नई बैठकें')} जुड़ीं`, `${counted(outcome.newMeetings, 'new meeting', 'new meetings')} added`)
        : say('नाम और जानकारी अपडेट हुई', 'Names and details updated')
    case 'same':
      return say('पहले से अपडेट है', 'Already up to date')
    case 'older':
      return say(
        `यह पुरानी कॉपी है, इस फ़ोन पर ${counted(outcome.missing, 'बैठक', 'बैठकें')} ज़्यादा हैं। कुछ नहीं बदला।`,
        `An older copy: this phone has ${counted(outcome.missing, 'more meeting', 'more meetings')}. Nothing changed.`,
      )
    case 'conflict':
      return outcome.at === 0
        ? say('शुरुआती रकम इस फ़ोन की बही से अलग है। कुछ नहीं बदला।', 'The opening amounts differ from the books on this phone. Nothing changed.')
        : say(
            `बैठक ${outcome.at} इस फ़ोन की बही से अलग है। कुछ नहीं बदला।`,
            `Meeting ${outcome.at} differs from the books on this phone. Nothing changed.`,
          )
    case 'busy':
      return say(
        `इस फ़ोन पर बैठक ${outcome.meeting} खुली है। पहले उसे बंद करें।`,
        `Meeting ${outcome.meeting} is open on this phone. Close it first.`,
      )
  }
}

/**
 * The message sent with a backup: which books, how far they go, and the newest seal. The chat
 * keeps that code, so the CRP (or anyone) can later check the books against it.
 */
export function backupMessage(state: LedgerState): Say {
  const { group } = state
  const closed = state.meetings.filter((m) => m.status === 'closed')
  const last = closed.at(-1)
  if (!last) return say(`${group.name} की बही — अभी कोई बैठक नहीं।`, `Books of ${group.nameLatin || group.name} — no meetings yet.`)
  const seal = last.seal ? say(` मुहर ${sealCode(last.seal)}।`, ` Seal ${sealCode(last.seal)}.`) : say('', '')
  return say(
    `${group.name} की बही — ${counted(closed.length, 'बैठक', 'बैठकें')}, आखिरी ${dateHi(last.date)}।${seal.hi}`,
    `Books of ${group.nameLatin || group.name} — ${counted(closed.length, 'meeting', 'meetings')}, the last on ${dateEn(last.date)}.${seal.en}`,
  )
}
