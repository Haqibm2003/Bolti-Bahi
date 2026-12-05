/**
 * Setting up a group and keeping its member list. Every function returns a new LedgerState;
 * meetings that already happened are never rewritten, so opening balances lock after the first meeting.
 */
import type { Group, GroupDraft, GroupSummary, LedgerState, Member, MemberId, OpeningBalance, Problem } from '../contracts'
import { transliterate } from '../nlu/transliterate'
import { isValidAmount } from './ledger'
import { DEFAULT_TERMS, isValidTerms, MAX_LOAN_MONTHS, MAX_MONTHLY_RATE } from './loans'
import { createSeed } from './seed'

/** The built-in sample group (see seed.ts); the home screen offers to replace it with the user's own. */
export const SAMPLE_GROUP_ID = 'g-lakshmi'

export const isSampleGroup = (state: LedgerState): boolean => state.group.id === SAMPLE_GROUP_ID

/** The sample exactly as shipped: no meeting or member added, so nothing is lost when it makes way for a real group. */
export function isPristineSample(state: LedgerState): boolean {
  const seed = createSeed()
  return isSampleGroup(state) && state.meetings.length === seed.meetings.length && state.group.members.length === seed.group.members.length
}

const DEVANAGARI = /[ऀ-ॿ]/

/** Trims, collapses spaces and drops punctuation a recognizer or keyboard may add: "सुनीता देवी।" → "सुनीता देवी". */
export function cleanName(text: string): string {
  return text
    .replace(/[।॥,.?!"'“”‘’()[\]{}:;]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** ं sounds m before p, ph, b, bh, m and at the end of a word (स्वयं, अंबिका). */
const ANUSVARA_M = /ं(?=[पफबभम]|$|\s)/g
/** व after these half letters is said, and usually written, w: स्व sw, श्व shw, द्व dw, ज्व jw. */
const W_CLUSTER = /(?<=[सशदजतकधख]्)(?=व)/

/**
 * How names are usually written in Latin letters: स्वयं → swayam, अंबिका → ambika, अश्विनी → ashwini.
 * Display only; voice matching keeps the plain transliteration.
 */
function displayLatin(text: string): string {
  return text
    .replace(ANUSVARA_M, 'म्')
    .split(' ')
    .map((word) =>
      word
        .split(W_CLUSTER)
        .map((part, i) => {
          const latin = transliterate(part)
          return i > 0 && latin.startsWith('v') ? `w${latin.slice(1)}` : latin
        })
        .join(''),
    )
    .join(' ')
}

/** "सुनीता देवी" → "Sunita Devi"; a Latin name is tidied and kept as typed. */
export function latinOf(name: string): string {
  const clean = cleanName(name)
  const latin = DEVANAGARI.test(clean) ? displayLatin(clean) : clean
  return latin
    .split(' ')
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase())
    .join(' ')
}

/** Several names said or typed in one go: "सुनीता देवी, कविता और गीता" → three names. */
export function splitNames(text: string): string[] {
  return text
    .split(/\s*[,،।|/]\s*|\s+(?:और|तथा|एवं|and)\s+/i)
    .map(cleanName)
    .filter(Boolean)
}

/** Comma- or slash-separated other names, e.g. "मुन्नी, Sunita" → ["मुन्नी", "Sunita"]. */
export function splitAliases(text: string): string[] {
  return [...new Set(text.split(/[,/|]/).map(cleanName).filter(Boolean))]
}

export function makeMember(id: MemberId, name: string, aliases: readonly string[] = []): Member {
  const clean = cleanName(name)
  return { id, name: clean, nameLatin: latinOf(clean), aliases: aliases.map(cleanName).filter(Boolean) }
}

/** Same name ignoring spaces, punctuation and case, in either script. */
export function sameName(a: string, b: string): boolean {
  const key = (s: string) => latinOf(s).toLowerCase().replace(/\s+/g, '')
  return key(a) === key(b)
}

/** The member already in the group with this name, if any. */
export function memberNamed(state: LedgerState, name: string): Member | undefined {
  return state.group.members.find((m) => sameName(m.name, name) || sameName(m.nameLatin, name))
}

/* ───────────── a new group ───────────── */

export type { GroupDraft, MemberDraft, Problem } from '../contracts'

export const MAX_MEMBERS = 40

export function emptyDraft(today: string): GroupDraft {
  return {
    name: '',
    village: '',
    usualSavings: 100,
    schedule: 'weekly',
    loanTerms: { ...DEFAULT_TERMS },
    openingDate: today,
    openingCash: 0,
    members: [{ name: '', aliases: '', savings: 0, loan: 0 }],
  }
}

/** Everything that would stop the draft becoming a group, first problem first. */
export function checkDraft(d: GroupDraft): Problem[] {
  const problems: Problem[] = []
  const add = (field: string, hi: string, en: string) => problems.push({ field, hi, en })
  if (!cleanName(d.name)) add('name', 'समूह का नाम लिखिए।', "Enter the group's name.")
  if (!isValidAmount(d.usualSavings)) add('usualSavings', 'सामान्य बचत सही रकम नहीं है।', 'Usual savings is not a valid amount.')
  const { months } = d.loanTerms
  if (!isValidTerms({ ...d.loanTerms, months: 1 })) {
    add(
      'monthlyRate',
      `ब्याज 0 से ${MAX_MONTHLY_RATE}% महीना तक लिखिए, जैसे 1 या 1.5।`,
      `Enter interest from 0 to ${MAX_MONTHLY_RATE}% a month, such as 1 or 1.5.`,
    )
  }
  if (!Number.isInteger(months) || months < 1 || months > MAX_LOAN_MONTHS) {
    add('loanMonths', `कर्ज़ वापसी 1 से ${MAX_LOAN_MONTHS} महीने में।`, `Loans are repaid over 1 to ${MAX_LOAN_MONTHS} months.`)
  }
  if (!isValidAmount(d.openingCash)) add('openingCash', 'पेटी की रकम सही नहीं है।', 'Cash in the box is not a valid amount.')
  const named = d.members.filter((m) => cleanName(m.name))
  if (named.length === 0) add('members', 'कम से कम एक सदस्य जोड़िए।', 'Add at least one member.')
  if (named.length > MAX_MEMBERS) add('members', `ज़्यादा से ज़्यादा ${MAX_MEMBERS} सदस्य।`, `At most ${MAX_MEMBERS} members.`)
  d.members.forEach((m, i) => {
    if (!cleanName(m.name)) return
    const twin = d.members.findIndex((o, j) => j < i && cleanName(o.name) && sameName(o.name, m.name))
    if (twin !== -1) {
      add(
        `members[${i}].name`,
        `"${cleanName(m.name)}" दो बार है। पहचान के लिए कुछ जोड़िए, जैसे "बड़ी"।`,
        `"${cleanName(m.name)}" appears twice. Add something to tell them apart.`,
      )
    }
    if (!isValidAmount(m.savings) || !isValidAmount(m.loan)) {
      add(`members[${i}].amount`, `${cleanName(m.name)}: रकम सही नहीं है।`, `${cleanName(m.name)}: an amount is not valid.`)
    }
  })
  return problems
}

/** A ready-to-save ledger for the draft, or the problems that stop it. */
export function createGroup(
  d: GroupDraft,
  newId: () => string,
): { ok: true; state: LedgerState } | { ok: false; problems: Problem[] } {
  const problems = checkDraft(d)
  if (problems.length > 0) return { ok: false, problems }
  const rows = d.members.filter((m) => cleanName(m.name))
  const members = rows.map((m) => makeMember(m.id ?? newMemberId(newId), m.name, splitAliases(m.aliases)))
  const balances: Record<MemberId, OpeningBalance> = {}
  rows.forEach((m, i) => {
    if (m.savings > 0 || m.loan > 0) balances[members[i].id] = { savings: m.savings, loan: m.loan }
  })
  const group: Group = {
    id: `g-${newId()}`,
    name: cleanName(d.name),
    nameLatin: latinOf(d.name),
    village: cleanName(d.village),
    villageLatin: latinOf(d.village),
    usualSavings: d.usualSavings,
    schedule: d.schedule,
    loanTerms: { ...d.loanTerms },
    members,
    opening: { date: d.openingDate, cash: d.openingCash, balances },
  }
  return { ok: true, state: { version: 1, group, meetings: [] } }
}

/** Ids stay short and can never collide with built-in object keys such as "constructor". */
export function newMemberId(newId: () => string): MemberId {
  return `m-${newId().replace(/-/g, '').slice(0, 12)}`
}

/* ───────────── changing an existing group ───────────── */

type GroupInfo = Pick<GroupDraft, 'name' | 'village' | 'usualSavings'> & Partial<Pick<GroupDraft, 'schedule' | 'loanTerms'>>

/** Name, village and rules. New loan terms apply from the next meeting; past meetings keep theirs. */
export function updateGroupInfo(state: LedgerState, info: GroupInfo): LedgerState {
  return {
    ...state,
    group: {
      ...state.group,
      name: cleanName(info.name) || state.group.name,
      nameLatin: cleanName(info.name) ? latinOf(info.name) : state.group.nameLatin,
      village: cleanName(info.village),
      villageLatin: latinOf(info.village),
      usualSavings: isValidAmount(info.usualSavings) ? info.usualSavings : state.group.usualSavings,
      schedule: info.schedule ?? state.group.schedule,
      loanTerms: info.loanTerms && isValidTerms(info.loanTerms) ? { ...info.loanTerms } : state.group.loanTerms,
    },
  }
}

/** A new member joins with nothing saved and nothing owed. */
export function addMember(state: LedgerState, member: Member): LedgerState {
  return { ...state, group: { ...state.group, members: [...state.group.members, member] } }
}

export function renameMember(state: LedgerState, id: MemberId, name: string, aliases: readonly string[]): LedgerState {
  if (!cleanName(name)) return state
  const members = state.group.members.map((m) => (m.id === id ? makeMember(id, name, aliases) : m))
  return { ...state, group: { ...state.group, members } }
}

/** Only a member added by mistake can go: no entry in any meeting and nothing carried over from paper. */
export function canRemoveMember(state: LedgerState, id: MemberId): boolean {
  const opening = state.group.opening.balances[id]
  const carried = opening !== undefined && (opening.savings > 0 || opening.loan > 0)
  const recorded = state.meetings.some((m) => m.entries.some((e) => e.memberId === id))
  return state.group.members.length > 1 && !carried && !recorded
}

export function removeMember(state: LedgerState, id: MemberId): LedgerState {
  if (!canRemoveMember(state, id)) return state
  const balances = Object.fromEntries(Object.entries(state.group.opening.balances).filter(([memberId]) => memberId !== id))
  return {
    ...state,
    group: {
      ...state.group,
      members: state.group.members.filter((m) => m.id !== id),
      opening: { ...state.group.opening, balances },
    },
  }
}

/** Opening balances describe the paper books, so they can change only until the first meeting. */
export const openingLocked = (state: LedgerState): boolean => state.meetings.length > 0

/** The current group as a draft, for the edit screen. */
export function draftOf(state: LedgerState): GroupDraft {
  const { group } = state
  return {
    name: group.name,
    village: group.village,
    usualSavings: group.usualSavings,
    schedule: group.schedule,
    loanTerms: { ...group.loanTerms },
    openingDate: group.opening.date,
    openingCash: group.opening.cash,
    members: group.members.map((m) => ({
      id: m.id,
      name: m.name,
      aliases: m.aliases.join(', '),
      savings: group.opening.balances[m.id]?.savings ?? 0,
      loan: group.opening.balances[m.id]?.loan ?? 0,
    })),
  }
}

/**
 * Applies an edited draft to an existing group: names and details always; opening balances only
 * while no meeting has happened; members with history are never dropped.
 */
export function applyDraft(
  state: LedgerState,
  d: GroupDraft,
  newId: () => string,
): { ok: true; state: LedgerState } | { ok: false; problems: Problem[] } {
  const problems = checkDraft(d)
  const rows = d.members.filter((m) => cleanName(m.name))
  for (const m of state.group.members) {
    if (!rows.some((r) => r.id === m.id) && !canRemoveMember(state, m.id)) {
      problems.push({
        field: 'members',
        hi: `${m.name} को हटा नहीं सकते: उनका हिसाब है।`,
        en: `${m.nameLatin || m.name} cannot be removed: she has records.`,
      })
    }
  }
  if (problems.length > 0) return { ok: false, problems }
  const locked = openingLocked(state)
  const members = rows.map((r) => {
    const id = r.id && state.group.members.some((m) => m.id === r.id) ? r.id : newMemberId(newId)
    return { row: r, member: makeMember(id, r.name, splitAliases(r.aliases)) }
  })
  // Locked: keep each remaining member's carried balance as it was. Open: take the draft's.
  const balances: Record<MemberId, OpeningBalance> = {}
  for (const { row, member } of members) {
    const old = state.group.opening.balances[member.id]
    const next = locked ? old : row.savings > 0 || row.loan > 0 ? { savings: row.savings, loan: row.loan } : undefined
    if (next) balances[member.id] = next
  }
  const opening = locked
    ? { ...state.group.opening, balances }
    : { date: d.openingDate, cash: d.openingCash, balances }
  return {
    ok: true,
    state: { ...state, group: { ...updateGroupInfo(state, d).group, members: members.map((x) => x.member), opening } },
  }
}

/** The group as the group list shows it. */
export function summarize(state: LedgerState): GroupSummary {
  const { group, meetings } = state
  const last = meetings.at(-1)
  return {
    id: group.id,
    name: group.name,
    nameLatin: group.nameLatin,
    village: group.village,
    villageLatin: group.villageLatin,
    members: group.members.length,
    lastMeeting: last?.date ?? null,
    meetingOpen: last?.status === 'open',
  }
}
