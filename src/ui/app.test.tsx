// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import type { GroupDraft, LedgerState } from '../contracts'
import { draftOf } from '../domain/group'
import { memberBalance, openMeeting } from '../domain/ledger'
import { loanAccount } from '../domain/loans'
import { sampleGroups } from '../domain/sampleGroups'
import { exportLedger, readLedger, type StorageLike } from '../domain/storage'
import { hold } from '../domain/testLedgers'
import { VoiceController } from '../speech'
import { AppStore } from './appStore'

function memory(): StorageLike {
  const data = new Map<string, string>()
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  }
}

/** A phone where Hindi was chosen on first launch. */
function hindi(): StorageLike {
  const storage = memory()
  storage.setItem('bolti-bahi.settings.v1', JSON.stringify({ language: 'hi' }))
  return storage
}

function setup(storage = hindi()) {
  const store = new AppStore({ voice: new VoiceController({ env: {} }), storage, wait: () => Promise.resolve() })
  return { store, storage }
}

const say = (store: AppStore, ...lines: string[]) =>
  lines.reduce<Promise<void>>(
    (done, text) => done.then(() => store.dispatch({ kind: 'utterance', alternatives: [text], source: 'text' })),
    Promise.resolve(),
  )

const settled = () => act(() => new Promise((done) => setTimeout(done, 30)))

afterEach(cleanup)

describe('store', () => {
  it('saves entries, and a reload continues the open meeting', async () => {
    const { store, storage } = setup()
    await say(store, 'बैठक शुरू करो', 'सविता, बचत सौ, किस्त पाँच सौ', 'हाँ')
    const reloaded = setup(storage).store.getSnapshot()
    expect(reloaded.engine.mode.kind).toBe('ready')
    // Interest depends on the days since the last meeting, so check the split adds up rather than a fixed figure.
    const step = loanAccount(reloaded.ledger, 'm01').steps.at(-1)!
    expect(step.interestPaid + step.principalPaid).toBe(500)
    expect(memberBalance(reloaded.ledger, 'm01')).toEqual({ savings: 2100, loan: 4000 - step.principalPaid, interestDue: 0 })
  })

  it('plays the whole demo on practice books and never touches the real ones', async () => {
    const { store, storage } = setup()
    await say(store, 'बैठक शुरू करो', 'मीना बचत सौ', 'हाँ')
    const real = store.getSnapshot().ledger
    store.actions.runDemo()
    await vi.waitFor(() => expect(store.getSnapshot().demoRunning).toBe(false), 20_000)
    expect(store.getSnapshot().practice).toBe(true)
    expect(store.getSnapshot().ledger.meetings.at(-1)).toMatchObject({ status: 'closed', countedCash: 400 })
    expect(readLedger(storage).state).toEqual(real)

    store.actions.exitPractice()
    expect(store.getSnapshot()).toMatchObject({ practice: false, ledger: real })
    expect(openMeeting(store.getSnapshot().ledger)).toBeDefined()
  }, 30_000)

  it('refuses a bad import and restores a good export', async () => {
    const { store } = setup()
    const backup = store.actions.exportData()
    await say(store, 'बैठक शुरू करो')
    expect(store.actions.importData('{"version": 9}')).toMatchObject({ ok: false })
    expect(openMeeting(store.getSnapshot().ledger)).toBeDefined()
    expect(store.actions.importData(backup)).toEqual({ ok: true })
    expect(openMeeting(store.getSnapshot().ledger)).toBeUndefined()
  })
})

describe('app', () => {
  it('runs a meeting by touch alone, down to the cash count', async () => {
    const { store } = setup()
    render(<App store={store} />)
    const tap = async (name: RegExp) => {
      fireEvent.click(screen.getAllByRole('button', { name }).at(-1)!)
      await settled()
    }
    expect(screen.getByText(/लक्ष्मी स्वयं सहायता समूह/)).toBeTruthy()

    await tap(/^बैठक शुरू करो/)
    // No microphone here, so the entry form is already open.
    await tap(/^सविता/)
    fireEvent.change(screen.getByLabelText(/^किस्त/), { target: { value: '500' } })
    await tap(/^आगे बढ़ें/)
    // The read-back splits the instalment: interest for the days since the last meeting, the rest off the loan.
    expect(screen.getAllByText(/किस्त 500 रुपये, जिसमें ब्याज \d+, कर्ज़ बाकी 3,\d{3}। सही है\?/).length).toBeGreaterThan(0)
    expect(memberBalance(store.getSnapshot().ledger, 'm01').loan).toBe(4000)
    await tap(/^हाँ/)
    const step = loanAccount(store.getSnapshot().ledger, 'm01').steps.at(-1)!
    expect(step.interestPaid).toBeGreaterThan(0)
    expect(memberBalance(store.getSnapshot().ledger, 'm01').loan).toBe(4000 - (500 - step.interestPaid))

    await tap(/^बैठक बंद करो/)
    await tap(/^हाँ/)
    for (const key of ['4', '8', '00']) await tap(new RegExp(`^${key}$`))
    await tap(/^ठीक है/)
    expect(store.getSnapshot()).toMatchObject({ view: 'books', engine: { mode: { kind: 'idle' } } })
    expect(store.getSnapshot().ledger.meetings.at(-1)).toMatchObject({ status: 'closed', countedCash: 4800 })
  })

  it('asks for a language on first launch, then runs the meeting in Tamil', async () => {
    const { store } = setup(memory())
    render(<App store={store} />)
    expect(screen.getByText('Choose your language')).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: /தமிழ்/ }))
    expect(store.getSnapshot().settings.language).toBe('ta')

    fireEvent.click(screen.getAllByRole('button', { name: /^கூட்டம் தொடங்கு/ }).at(-1)!)
    await settled()
    expect(screen.getAllByText(/கூட்டம் தொடங்கியது\. பெட்டியில் [\d,]+ ரூபாய் உள்ளது/).length).toBeGreaterThan(0)
    await act(() => say(store, 'சவிதா சேமிப்பு நூறு'))
    expect(screen.getAllByText(/^ஸவிதா தேவி\. சேமிப்பு 100 ரூபாய்.*சரியா\?$/).length).toBeGreaterThan(0)
    await act(() => say(store, 'ஆமாம்'))
    expect(screen.getAllByText('பதிவு செய்யப்பட்டது.').length).toBeGreaterThan(0)
    expect(store.getSnapshot().ledger.meetings.at(-1)?.entries.find((e) => e.memberId === 'm01')).toMatchObject({ savings: 100 })
  })

  it('opens every screen and every report', async () => {
    const { store } = setup()
    render(<App store={store} />)
    act(() => store.actions.setView('books'))
    for (const tab of screen.getAllByRole('tab')) {
      fireEvent.click(tab)
      expect(screen.getByRole('tabpanel').textContent).toMatch(/\d/)
    }
    act(() => store.actions.openPassbook('m03'))
    expect(screen.getAllByText(/मीना देवी/).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /सुनाओ/ })).toBeTruthy()
    act(() => store.actions.setView('settings'))
    fireEvent.click(screen.getByRole('switch', { name: /English captions/ }))
    expect(screen.queryByText('English captions')).toBeNull()
  })
})

describe('groups on one phone', () => {
  const durga = (name = 'दुर्गा स्वयं सहायता समूह'): GroupDraft => ({
    name,
    village: 'सीतापुर',
    usualSavings: 50,
    schedule: 'weekly',
    loanTerms: { monthlyRate: 1, method: 'reducing', months: 12 },
    openingDate: '2026-12-01',
    openingCash: 1500,
    members: [
      { name: 'सुनीता देवी', aliases: '', savings: 600, loan: 2000 },
      { name: 'कविता देवी', aliases: '', savings: 0, loan: 0 },
    ],
  })

  it('sets up a group in place of the untouched sample, and keeps it after a reload', async () => {
    const { store, storage } = setup()
    expect(store.actions.saveGroup('new', durga(' '))).toMatchObject({ ok: false })
    expect(store.actions.saveGroup('new', durga())).toEqual({ ok: true })
    expect(store.getSnapshot().groups.map((g) => g.name)).toEqual(['दुर्गा स्वयं सहायता समूह'])
    await say(store, 'बैठक शुरू करो', 'सुनीता, बचत पचास', 'हाँ')
    const reloaded = setup(storage).store.getSnapshot()
    expect(reloaded.ledger.group.name).toBe('दुर्गा स्वयं सहायता समूह')
    expect(memberBalance(reloaded.ledger, reloaded.ledger.group.members[0].id)).toMatchObject({ savings: 650, loan: 2000 })
  })

  it("switches between groups and keeps each group's books", async () => {
    const { store, storage } = setup()
    store.actions.saveGroup('new', durga())
    const durgaId = store.getSnapshot().ledger.group.id
    store.actions.saveGroup('new', durga('लक्ष्मी महिला मंडल'))
    expect(store.getSnapshot().groups.map((g) => g.name)).toEqual(['लक्ष्मी महिला मंडल', 'दुर्गा स्वयं सहायता समूह'])
    await say(store, 'बैठक शुरू करो')
    store.actions.openGroup(durgaId)
    expect(store.getSnapshot().ledger.group.id).toBe(durgaId)
    expect(openMeeting(store.getSnapshot().ledger)).toBeUndefined()
    const reloaded = setup(storage).store.getSnapshot()
    expect(reloaded.ledger.group.id).toBe(durgaId)
    expect(reloaded.groups.map((g) => g.meetingOpen)).toEqual([false, true])
  })

  it('keeps a sample that was used, edits members, and erases every group on reset', async () => {
    const { store } = setup()
    await say(store, 'नया सदस्य कविता देवी', 'हाँ')
    store.actions.saveGroup('new', durga())
    expect(store.getSnapshot().groups.map((g) => g.id)).toContain('g-lakshmi')
    const edited = draftOf(store.getSnapshot().ledger)
    edited.members.push({ name: 'गीता देवी', aliases: '', savings: 0, loan: 0 })
    expect(store.actions.saveGroup('edit', edited)).toEqual({ ok: true })
    expect(store.getSnapshot().ledger.group.members).toHaveLength(3)
    store.actions.resetData()
    expect(store.getSnapshot().groups.map((g) => g.id)).toEqual(['g-lakshmi'])
  })

  it('restores a backup beside the open group without making a second copy', () => {
    const { store } = setup()
    store.actions.saveGroup('new', durga())
    const backup = store.actions.exportData()
    store.actions.saveGroup('new', durga('दूसरा समूह'))
    expect(store.actions.importData(backup)).toEqual({ ok: true })
    expect(store.getSnapshot().groups.map((g) => g.name)).toEqual(['दुर्गा स्वयं सहायता समूह', 'दूसरा समूह'])
  })

  it('sets up a group on the form, naming what is missing first', async () => {
    const { store } = setup()
    render(<App store={store} />)
    fireEvent.click(screen.getByRole('button', { name: /^अपना समूह बनाएँ/ }))
    fireEvent.click(screen.getByRole('button', { name: /^सहेजें/ }))
    await settled()
    expect(screen.getByRole('alert').textContent).toContain('समूह का नाम लिखिए')
    fireEvent.change(screen.getByLabelText(/^समूह का नाम/), { target: { value: 'दुर्गा समूह' } })
    fireEvent.change(screen.getByLabelText(/^सदस्य 1 का नाम/), { target: { value: 'सुनीता देवी' } })
    fireEvent.click(screen.getByRole('button', { name: /^सदस्य जोड़ें/ }))
    fireEvent.change(screen.getByLabelText(/^सदस्य 2 का नाम/), { target: { value: 'कविता देवी' } })
    fireEvent.click(screen.getByRole('button', { name: /^सहेजें/ }))
    await settled()
    expect(store.getSnapshot().ledger.group.members.map((m) => m.name)).toEqual(['सुनीता देवी', 'कविता देवी'])
    expect(screen.queryByText(/यह नमूना समूह है/)).toBeNull()
    expect(screen.getAllByText(/दुर्गा समूह/).length).toBeGreaterThan(0)
  })

  it('sets the loan rules on the form, and the books grade the month', async () => {
    const { store } = setup()
    render(<App store={store} />)
    act(() => store.actions.editGroup('edit'))
    fireEvent.change(screen.getByLabelText(/^ब्याज \(% हर महीने\)/), { target: { value: '१.५' } })
    fireEvent.click(screen.getByRole('radio', { name: /^फ्लैट/ }))
    fireEvent.click(screen.getByRole('radio', { name: /^हर 15 दिन/ }))
    expect(screen.getByText(/पहले महीने ब्याज ₹150/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^सहेजें/ }))
    await settled()
    expect(store.getSnapshot().ledger.group).toMatchObject({
      schedule: 'fortnightly',
      loanTerms: { monthlyRate: 1.5, method: 'flat', months: 12 },
    })
    act(() => store.actions.setView('books'))
    fireEvent.click(screen.getByRole('tab', { name: /^ग्रेडिंग/ }))
    expect(screen.getByText(/^ग्रेड A\+: उत्कृष्ट/)).toBeTruthy()
    expect(screen.getByRole('tabpanel').textContent).toContain('4 बैठकें हुईं, 2 ज़रूरी')
  })
})

describe('the CRP dashboard', () => {
  const file = (s: LedgerState) => ({ name: `${s.group.id}.json`, text: exportLedger(s) })

  it('adds groups from backup files, takes only new meetings, and refuses older copies', () => {
    const { store, storage } = setup()
    const [, durga, saraswati] = sampleGroups()
    const first = store.actions.collectBackups([file(durga), file(saraswati), { name: 'note.json', text: '{}' }])
    expect(first.map((r) => [r.taken, r.message.en.split(':')[0]])).toEqual([
      [true, 'New group added'],
      [true, 'New group added'],
      [false, 'Not a Bolti Bahi backup, or damaged'],
    ])
    // The untouched sample made way for the real groups.
    expect(store.getSnapshot().groups.map((g) => g.id)).toEqual(['g-sample-durga', 'g-sample-saraswati'])

    const later = hold(durga, '2026-11-22')
    expect(store.actions.collectBackups([file(later)])[0].message.en).toBe('1 new meeting added')
    expect(store.actions.collectBackups([file(durga)])[0]).toMatchObject({
      taken: false,
      message: { en: 'An older copy: this phone has 1 more meeting. Nothing changed.' },
    })
    const reloaded = setup(storage).store
    expect(reloaded.actions.allBooks().map((s) => [s.group.id, s.meetings.length])).toEqual([
      ['g-sample-durga', 3],
      ['g-sample-saraswati', 4],
    ])
  })

  it('shows the practice groups with their grades and alerts, without touching the books', () => {
    const { store, storage } = setup()
    render(<App store={store} />)
    act(() => store.actions.setView('federation'))
    fireEvent.click(screen.getByRole('button', { name: /^नमूना देखें/ }))
    expect(screen.getAllByText(/दुर्गा स्वयं सहायता समूह/).length).toBeGreaterThan(0)
    expect(screen.getByText(/^मुहर टूटी: बैठक 3/)).toBeTruthy()
    expect(screen.getByText(/^ग्रेड C/)).toBeTruthy()
    expect(store.getSnapshot().groups).toHaveLength(1)
    expect(readLedger(storage).status).toBe('empty')
  })
})
