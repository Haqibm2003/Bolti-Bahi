import { describe, expect, it } from 'vitest'
import type { LedgerState } from '../contracts'
import {
  addMember,
  applyDraft,
  canRemoveMember,
  checkDraft,
  cleanName,
  createGroup,
  draftOf,
  emptyDraft,
  isPristineSample,
  isSampleGroup,
  latinOf,
  makeMember,
  memberNamed,
  removeMember,
  renameMember,
  splitAliases,
  splitNames,
  summarize,
  type GroupDraft,
} from './group'
import { memberBalance } from './ledger'
import { createSeed } from './seed'
import { exportLedger, importLedger } from './storage'

let n = 0
const newId = () => `id-${++n}-abcdef123456`

/** Saving would refuse anything that does not load back, so every result must survive a round trip. */
function roundTrips(state: LedgerState): void {
  const back = importLedger(exportLedger(state))
  if (!back.ok) throw new Error(back.error)
  expect(back.state).toEqual(state)
}

const draft = (patch: Partial<GroupDraft> = {}): GroupDraft => ({
  ...emptyDraft('2026-12-04'),
  name: 'दुर्गा स्वयं सहायता समूह।',
  village: 'सीतापुर',
  openingCash: 2500,
  members: [
    { name: 'सुनीता देवी', aliases: 'मुन्नी, Sunita', savings: 1200, loan: 3000 },
    { name: 'Priya', aliases: '', savings: 0, loan: 0 },
    { name: '  ', aliases: '', savings: 0, loan: 0 },
  ],
  ...patch,
})

describe('names', () => {
  it('cleans what a recognizer or keyboard adds', () => {
    expect(cleanName('  सुनीता   देवी। ')).toBe('सुनीता देवी')
    expect(splitAliases('मुन्नी, Sunita / मुन्नी')).toEqual(['मुन्नी', 'Sunita'])
  })

  it('writes Devanagari names in Latin letters and keeps Latin names', () => {
    expect(latinOf('सुनीता देवी')).toBe('Sunita Devi')
    expect(latinOf('priya SHARMA')).toBe('Priya Sharma')
    expect(['अंबिका', 'अश्विनी', 'पार्वती', 'चंपा देवी', 'हिंदी'].map(latinOf)).toEqual(['Ambika', 'Ashwini', 'Parvati', 'Champa Devi', 'Hindi'])
    expect(makeMember('m-1', 'रेखा देवी।', ['रेखा '])).toEqual({ id: 'm-1', name: 'रेखा देवी', nameLatin: 'Rekha Devi', aliases: ['रेखा'] })
  })

  it('finds an existing member by name in either script', () => {
    const seed = createSeed()
    expect(memberNamed(seed, 'Savita Devi')?.id).toBe('m01')
    expect(memberNamed(seed, 'सविता देवी')?.id).toBe('m01')
    expect(memberNamed(seed, 'कोई और')).toBeUndefined()
  })
})

describe('a new group', () => {
  it('becomes a valid ledger with no meetings', () => {
    const result = createGroup(draft(), newId)
    if (!result.ok) throw new Error(JSON.stringify(result.problems))
    const { group, meetings } = result.state
    expect(meetings).toEqual([])
    expect(group.name).toBe('दुर्गा स्वयं सहायता समूह')
    expect(group.nameLatin).toBe('Durga Swayam Sahayta Samuh')
    expect(group.members.map((m) => m.name)).toEqual(['सुनीता देवी', 'Priya'])
    expect(group.members[0].aliases).toEqual(['मुन्नी', 'Sunita'])
    expect(new Set(group.members.map((m) => m.id)).size).toBe(2)
    // Only balances carried over from paper are stored.
    expect(Object.keys(group.opening.balances)).toEqual([group.members[0].id])
    expect(memberBalance(result.state, group.members[0].id)).toEqual({ savings: 1200, loan: 3000, interestDue: 0 })
    expect(isSampleGroup(result.state)).toBe(false)
    roundTrips(result.state)
  })

  it('names every problem in both languages', () => {
    const problems = checkDraft(
      draft({
        name: ' ',
        usualSavings: -5,
        members: [
          { name: 'सुनीता देवी', aliases: '', savings: 0, loan: 0 },
          { name: 'Sunita Devi', aliases: '', savings: 1.5, loan: 0 },
        ],
      }),
    )
    expect(problems.map((p) => p.field)).toEqual(['name', 'usualSavings', 'members[1].name', 'members[1].amount'])
    expect(problems.every((p) => p.hi && p.en)).toBe(true)
    expect(checkDraft(draft({ members: [] }))[0].field).toBe('members')
    expect(createGroup(draft({ name: '' }), newId).ok).toBe(false)
  })
})

describe('changing members', () => {
  it('adds a member who starts at zero', () => {
    const seed = createSeed()
    const next = addMember(seed, makeMember('m-new', 'कविता देवी'))
    expect(next.group.members).toHaveLength(seed.group.members.length + 1)
    expect(memberBalance(next, 'm-new')).toEqual({ savings: 0, loan: 0, interestDue: 0 })
    roundTrips(next)
  })

  it('renames without touching history', () => {
    const seed = createSeed()
    const next = renameMember(seed, 'm01', 'सविता कुमारी', ['सविता'])
    expect(next.group.members[0]).toMatchObject({ name: 'सविता कुमारी', nameLatin: 'Savita Kumari', aliases: ['सविता'] })
    expect(memberBalance(next, 'm01')).toEqual(memberBalance(seed, 'm01'))
    expect(renameMember(seed, 'm01', '  ', [])).toBe(seed)
  })

  it('removes only a member added by mistake', () => {
    const seed = addMember(createSeed(), makeMember('m-new', 'कविता देवी'))
    expect(canRemoveMember(seed, 'm01')).toBe(false)
    expect(removeMember(seed, 'm01')).toBe(seed)
    expect(canRemoveMember(seed, 'm-new')).toBe(true)
    const next = removeMember(seed, 'm-new')
    expect(next.group.members.some((m) => m.id === 'm-new')).toBe(false)
    roundTrips(next)
  })

  it('clears the opening record of a removed member', () => {
    const made = createGroup(draft(), newId)
    if (!made.ok) throw new Error('setup failed')
    const priya = made.state.group.members[1].id
    const withZero = { ...made.state, group: { ...made.state.group, opening: { ...made.state.group.opening, balances: { ...made.state.group.opening.balances, [priya]: { savings: 0, loan: 0 } } } } }
    const next = removeMember(withZero, priya)
    expect(next.group.opening.balances[priya]).toBeUndefined()
    roundTrips(next)
  })
})

describe('editing a group as a draft', () => {
  it('locks opening balances once a meeting has happened', () => {
    const seed = createSeed()
    const d = draftOf(seed)
    d.name = 'लक्ष्मी महिला समूह'
    d.openingCash = 999
    d.members[0] = { ...d.members[0], name: 'सविता कुमारी', savings: 1 }
    d.members.push({ name: 'नई सदस्य', aliases: '', savings: 500, loan: 0 })
    const result = applyDraft(seed, d, newId)
    if (!result.ok) throw new Error(JSON.stringify(result.problems))
    expect(result.state.group.name).toBe('लक्ष्मी महिला समूह')
    expect(result.state.group.opening).toEqual(seed.group.opening)
    expect(result.state.group.members[0]).toMatchObject({ id: 'm01', name: 'सविता कुमारी' })
    const added = result.state.group.members.at(-1)!
    expect(memberBalance(result.state, added.id)).toEqual({ savings: 0, loan: 0, interestDue: 0 })
    expect(result.state.meetings).toBe(seed.meetings)
    roundTrips(result.state)
  })

  it('refuses to drop a member with records', () => {
    const seed = createSeed()
    const d = draftOf(seed)
    d.members = d.members.slice(1)
    const result = applyDraft(seed, d, newId)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.problems[0].en).toContain('cannot be removed')
  })

  it('takes new opening balances before the first meeting', () => {
    const made = createGroup(draft(), newId)
    if (!made.ok) throw new Error('setup failed')
    const d = draftOf(made.state)
    d.openingCash = 3000
    d.members[1] = { ...d.members[1], savings: 400 }
    const result = applyDraft(made.state, d, newId)
    if (!result.ok) throw new Error(JSON.stringify(result.problems))
    expect(result.state.group.opening.cash).toBe(3000)
    expect(memberBalance(result.state, d.members[1].id!)).toEqual({ savings: 400, loan: 0, interestDue: 0 })
    roundTrips(result.state)
  })
})

describe('several groups on one phone', () => {
  it('splits names said in one go', () => {
    expect(splitNames('सुनीता देवी, कविता और गीता')).toEqual(['सुनीता देवी', 'कविता', 'गीता'])
    expect(splitNames('Sunita and Kavita / Geeta।')).toEqual(['Sunita', 'Kavita', 'Geeta'])
    expect(splitNames('Anand Devi')).toEqual(['Anand Devi'])
  })

  it('lets only the untouched sample make way for a real group', () => {
    const seed = createSeed()
    expect(isPristineSample(seed)).toBe(true)
    expect(isPristineSample(addMember(seed, makeMember('m-new', 'कविता देवी')))).toBe(false)
    const made = createGroup(draft(), newId)
    if (!made.ok) throw new Error('setup failed')
    expect(isPristineSample(made.state)).toBe(false)
  })

  it('summarizes a group for the list', () => {
    const seed = createSeed()
    expect(summarize(seed)).toEqual({
      id: 'g-lakshmi',
      name: seed.group.name,
      nameLatin: seed.group.nameLatin,
      village: seed.group.village,
      villageLatin: seed.group.villageLatin,
      members: 12,
      lastMeeting: seed.meetings.at(-1)!.date,
      meetingOpen: false,
    })
  })
})

describe('meeting and loan rules', () => {
  it('starts a new group at 1% a month on the reducing balance, meeting weekly', () => {
    expect(emptyDraft('2026-12-04')).toMatchObject({ schedule: 'weekly', loanTerms: { monthlyRate: 1, method: 'reducing', months: 12 } })
    const made = createGroup(draft({ schedule: 'monthly', loanTerms: { monthlyRate: 2, method: 'flat', months: 10 } }), newId)
    if (!made.ok) throw new Error('should be valid')
    expect(made.state.group).toMatchObject({ schedule: 'monthly', loanTerms: { monthlyRate: 2, method: 'flat', months: 10 } })
  })

  it('names the rate or term that is wrong', () => {
    const rules = (monthlyRate: number, months: number) =>
      checkDraft(draft({ loanTerms: { monthlyRate, method: 'reducing', months } })).map((p) => p.field)
    expect(rules(1.5, 12)).toEqual([])
    expect(rules(0, 12)).toEqual([])
    expect(rules(NaN, 12)).toEqual(['monthlyRate'])
    expect(rules(7, 12)).toEqual(['monthlyRate'])
    expect(rules(1, 0)).toEqual(['loanMonths'])
    expect(checkDraft(draft({ loanTerms: { monthlyRate: 9, method: 'reducing', months: 12 } }))[0].en).toBe(
      'Enter interest from 0 to 5% a month, such as 1 or 1.5.',
    )
  })

  it('changes the rules for later meetings only', () => {
    const seed = createSeed()
    const edited = applyDraft(seed, { ...draftOf(seed), schedule: 'fortnightly', loanTerms: { monthlyRate: 2, method: 'reducing', months: 12 } }, newId)
    if (!edited.ok) throw new Error('should be valid')
    expect(edited.state.group).toMatchObject({ schedule: 'fortnightly', loanTerms: { monthlyRate: 2 } })
    expect(edited.state.meetings.map((m) => m.loanTerms.monthlyRate)).toEqual([1, 1, 1, 1])
    expect(memberBalance(edited.state, 'm03')).toEqual(memberBalance(seed, 'm03'))
  })
})
