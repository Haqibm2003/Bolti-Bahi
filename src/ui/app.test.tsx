// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { memberBalance, openMeeting } from '../domain/ledger'
import { readLedger, type StorageLike } from '../domain/storage'
import { VoiceController } from '../speech'
import { AppStore } from './appStore'

function memory(): StorageLike {
  const data = new Map<string, string>()
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  }
}

function setup(storage = memory()) {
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
    expect(memberBalance(reloaded.ledger, 'm01')).toEqual({ savings: 2100, loan: 3500 })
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
    expect(screen.getAllByText(/कर्ज़ बाकी 3,500। सही है\?/).length).toBeGreaterThan(0)
    expect(memberBalance(store.getSnapshot().ledger, 'm01').loan).toBe(4000)
    await tap(/^हाँ/)
    expect(memberBalance(store.getSnapshot().ledger, 'm01').loan).toBe(3500)

    await tap(/^बैठक बंद करो/)
    await tap(/^हाँ/)
    for (const key of ['4', '8', '00']) await tap(new RegExp(`^${key}$`))
    await tap(/^ठीक है/)
    expect(store.getSnapshot()).toMatchObject({ view: 'books', engine: { mode: { kind: 'idle' } } })
    expect(store.getSnapshot().ledger.meetings.at(-1)).toMatchObject({ status: 'closed', countedCash: 4800 })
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
