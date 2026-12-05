/**
 * Adding a member by voice: "नया सदस्य कविता देवी" → "कविता देवी को नया सदस्य जोड़ें?" → हाँ.
 * Works with or without an open meeting; she starts with nothing saved and nothing owed.
 * A name already in the group is refused, as on the setup screen, so voice matching stays unambiguous.
 */
import type { LedgerState, Member, Say } from '../contracts'
import { addMember, makeMember, MAX_MEMBERS, memberNamed, newMemberId } from '../domain/group'
import * as say from './messages'
import { baseMode, pushUndo, type Reply, type Turn } from './turn'

/** Why this member cannot join now, if anything stops her. */
function refusal(ledger: LedgerState, member: Member): Say | undefined {
  if (ledger.group.members.length >= MAX_MEMBERS) return say.groupFull(MAX_MEMBERS)
  const twin = memberNamed(ledger, member.name)
  return twin ? say.memberExists(twin.name, twin.nameLatin) : undefined
}

/** "नया सदस्य …": read the name back for हाँ / नहीं. */
export function proposeMember(t: Turn, name: string): Reply {
  const member = makeMember(newMemberId(t.ctx.newId), name)
  if (!member.name) return { mode: baseMode(t.ledger), say: [say.addMemberHow()], earcon: 'warn' }
  const refused = refusal(t.ledger, member)
  if (refused) return { mode: baseMode(t.ledger), say: [refused], earcon: 'warn', card: null }
  return { mode: { kind: 'confirm', action: { kind: 'addMember', member } }, say: memberQuestion(member), card: null }
}

export const memberQuestion = (member: Member): Say[] => [say.addMemberConfirm(member.name, member.nameLatin)]

/** हाँ: she joins. Undo ("पिछला हटाओ") takes her out again while the meeting is open. */
export function joinMember(t: Turn, member: Member): Reply {
  const refused = refusal(t.ledger, member)
  if (refused) return { mode: baseMode(t.ledger), say: [refused], earcon: 'warn', card: null }
  const ledger = addMember(t.ledger, member)
  return {
    mode: baseMode(ledger),
    say: [say.memberAdded(member.name, member.nameLatin, ledger.group.members.length)],
    earcon: 'saved',
    ledger,
    undoStack: pushUndo(t.engine.undoStack, null, t.ledger),
    card: null,
  }
}
