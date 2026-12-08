/** Member matching (SPEC §4): only against the group's own list, spelling- and script-proof. */
import type { Member, MemberId, MemberMatch } from '../contracts'
import { phoneticKey, similarity } from './phonetic'

const MATCH_SCORE = 0.75

/** Tamil writes one letter for k and g, t and d, p and b: a name heard in Tamil is compared without voicing. */
const TAMIL = /[஀-௿]/u
const devoice = (key: string): string => key.replace(/g/g, 'k').replace(/j/g, 'c').replace(/d/g, 't').replace(/b/g, 'p')
const keysOf = (spelling: string, heard: { text: string; key: string }): [string, string] =>
  TAMIL.test(heard.text) ? [devoice(spelling), devoice(heard.key)] : [spelling, heard.key]
const TIE_MARGIN = 0.1

interface Spelling {
  memberId: MemberId
  text: string
  key: string
}

const indexes = new WeakMap<readonly Member[], Spelling[]>()

function spellingsOf(members: readonly Member[]): Spelling[] {
  const cached = indexes.get(members)
  if (cached) return cached
  const index = members.flatMap((m) =>
    [m.name, m.nameLatin, ...m.aliases].flatMap((full) => {
      const text = full.normalize('NFC').toLowerCase().trim().split(/\s+/)[0]
      return text ? [{ memberId: m.id, text, key: phoneticKey(text) }] : []
    }),
  )
  indexes.set(members, index)
  return index
}

/** Spelled, or pronounced, exactly like a member's name. */
export const isName = (text: string, key: string, members: readonly Member[]): boolean =>
  spellingsOf(members).some((s) => {
    const [known, heard] = keysOf(s.key, { text, key })
    return s.text === text || known === heard
  })

export function nameScore(key: string, members: readonly Member[]): number {
  return Math.max(0, ...spellingsOf(members).map((s) => similarity(s.key, key)))
}

/** The member named by any of these words; an exact name always beats a near one. */
export function matchMember(words: readonly { text: string; key: string }[], members: readonly Member[]): MemberMatch {
  const best = new Map<MemberId, { score: number; heard: string }>()
  for (const word of words) {
    for (const s of spellingsOf(members)) {
      const score = similarity(...keysOf(s.key, word))
      if (score >= MATCH_SCORE && score > (best.get(s.memberId)?.score ?? 0)) {
        best.set(s.memberId, { score, heard: word.text })
      }
    }
  }
  const ranked = [...best].sort((a, b) => b[1].score - a[1].score)
  if (ranked.length === 0) return { kind: 'none' }
  const [topId, top] = ranked[0]
  const close = ranked.filter(([, m]) => (top.score === 1 ? m.score === 1 : top.score - m.score <= TIE_MARGIN))
  return close.length > 1
    ? { kind: 'ambiguous', candidates: close.map(([id]) => id), heard: top.heard }
    : { kind: 'matched', memberId: topId, heard: top.heard, score: top.score }
}
