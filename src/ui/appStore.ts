/**
 * The app's state and its one pipeline: input → engine → books → speech → (maybe) listen.
 * Plain TypeScript, so the whole app can be tested without React or a browser.
 */
import type {
  AppApi,
  BackupResult,
  Draft,
  EngineInput,
  GroupSummary,
  LedgerState,
  MemberId,
  Say,
  Settings,
  TapAction,
  TranscriptLine,
  View,
} from '../contracts'
import { num, todayISO } from '../domain/format'
import { applyDraft, cleanName, createGroup, isPristineSample, summarize } from '../domain/group'
import { say } from '../domain/reportParts'
import { createSeed } from '../domain/seed'
import { closedPart, compareBooks, outcomeText, takesFile } from '../domain/sync'
import {
  exportLedger,
  importLedger,
  loadSettings,
  normalizeSettings,
  readLedger,
  readShelf,
  saveLedger,
  saveSettings,
  saveShelf,
  type StorageLike,
} from '../domain/storage'
import { initialEngine, step } from '../engine'
import { parseBest } from '../nlu'
import { playEarcon, VoiceController } from '../speech'
import { DEMO_SCRIPT } from './demoScript'

type ActionName = {
  [K in keyof AppApi]: AppApi[K] extends (...args: never[]) => unknown ? K : never
}[keyof AppApi]

export type AppActions = Pick<AppApi, ActionName>
export type AppState = Omit<AppApi, ActionName | 'voice'>

export interface AppStoreDeps {
  voice?: VoiceController
  storage?: StorageLike | null
  wait?: (ms: number) => Promise<void>
}

const MAX_TRANSCRIPT = 80
/** After this many failed tries the app stops re-opening the microphone by itself. */
const MAX_AUTO_RETRIES = 2

const TAP_WORDS: Record<TapAction, string> = {
  yes: 'हाँ',
  no: 'नहीं',
  cancel: 'रद्द करो',
  repeat: 'फिर से बोलो',
  help: 'मदद',
  start: 'बैठक शुरू करो',
  close: 'बैठक बंद करो',
  undo: 'पिछला हटाओ',
}

/** randomUUID needs a secure context; a phone on a plain http address still needs ids. */
function newId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  )
}

export class AppStore {
  readonly voice: VoiceController
  readonly actions: AppActions
  readonly #storage: StorageLike | null | undefined
  readonly #wait: (ms: number) => Promise<void>
  readonly #listeners = new Set<() => void>()
  #state: AppState
  /** The group's own books while the practice books are on screen. */
  #realLedger: LedgerState | null = null
  /** The other groups kept on this phone. */
  #shelf: LedgerState[] = []
  /** Bumped by every new turn, so a finished older turn never opens the microphone. */
  #turn = 0
  #demoId = 0

  constructor({ voice, storage, wait }: AppStoreDeps = {}) {
    this.voice = voice ?? new VoiceController()
    this.#storage = storage
    this.#wait = wait ?? ((ms) => new Promise((done) => setTimeout(done, ms)))
    const loaded = readLedger(storage)
    this.#shelf = readShelf(loaded.state.group.id, storage)
    this.#state = {
      ledger: loaded.state,
      engine: initialEngine(loaded.state),
      view: 'home',
      passbookMemberId: null,
      transcript: [],
      card: null,
      keypad: null,
      settings: loadSettings(storage),
      demoRunning: false,
      demoNote: null,
      practice: false,
      groups: this.#groupList(loaded.state),
      groupForm: 'edit',
      storageNotice: loaded.status === 'unavailable' ? 'unsaved' : loaded.status === 'unreadable' ? 'unreadable' : null,
    }
    this.voice.setLanguage(this.#state.settings.language ?? 'hi')
    this.voice.setSpeechServer(this.#state.settings.speechServer)
    this.actions = this.#createActions()
  }

  readonly getSnapshot = (): AppState => this.#state

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  /** Runs one input through the engine; resolves when the reply has been spoken. */
  async dispatch(input: EngineInput): Promise<void> {
    const turn = ++this.#turn
    const before = this.#state
    const now = new Date()
    const out = step(before.engine, before.ledger, input, {
      now: now.toISOString(),
      today: todayISO(now),
      newId,
      parse: parseBest,
    })
    const started = out.ledger.meetings.length > before.ledger.meetings.length
    this.#update({
      engine: out.engine,
      ledger: out.ledger,
      card: out.card === undefined ? before.card : out.card,
      keypad: out.keypad,
      view: out.view ?? (out.card ? 'meeting' : before.view),
      passbookMemberId: out.passbookMemberId ?? before.passbookMemberId,
      groups: out.ledger !== before.ledger && !before.practice ? this.#groupList(out.ledger) : before.groups,
      transcript: [
        ...(started ? [] : before.transcript),
        ...this.#heard(input, now),
        ...out.say.map((line): TranscriptLine => ({ who: 'app', ...line, at: now.toISOString() })),
      ].slice(-MAX_TRANSCRIPT),
    })
    if (out.ledger !== before.ledger) this.#save()
    if (out.earcon) playEarcon(out.earcon)

    await this.voice.speak(out.say, this.#state.settings.speechRate)
    if (turn === this.#turn && this.#shouldListen(input, out.expectsReply)) void this.#listen()
  }

  #shouldListen(input: EngineInput, expectsReply: boolean): boolean {
    const { settings, engine, keypad } = this.#state
    const { caps } = this.voice.getSnapshot()
    const ready = caps.recognition && caps.secureContext && caps.online && !settings.forceKeypad && !keypad
    if (!ready || engine.failures >= MAX_AUTO_RETRIES || input.kind === 'speechError') return false
    if (input.kind === 'utterance' && input.source === 'demo') return false
    const byVoice = input.kind === 'silence' || (input.kind === 'utterance' && input.source === 'voice')
    if (expectsReply) return byVoice || settings.handsFree
    return settings.handsFree && input.kind !== 'silence' && engine.mode.kind !== 'idle'
  }

  async #listen(): Promise<void> {
    const turn = ++this.#turn
    const outcome = await this.voice.listen()
    if (turn !== this.#turn) return
    if (outcome.kind === 'result') {
      await this.dispatch({ kind: 'utterance', alternatives: outcome.alternatives, source: 'voice' })
    } else if (outcome.kind === 'silence') {
      await this.dispatch({ kind: 'silence' })
    } else if (outcome.error !== 'aborted') {
      await this.dispatch({ kind: 'speechError', error: outcome.error })
    }
  }

  /** What the member said or tapped, as a transcript line. */
  #heard(input: EngineInput, now: Date): TranscriptLine[] {
    let hi = ''
    if (input.kind === 'utterance') hi = input.alternatives[0] ?? ''
    else if (input.kind === 'tap') hi = TAP_WORDS[input.action]
    else if (input.kind === 'keypad') hi = input.amount !== undefined ? num(input.amount) : this.#nameOf(input.memberId)
    else if (input.kind === 'form') hi = `${this.#nameOf(input.draft.memberId)} (कीपैड)`
    return hi ? [{ who: 'member', hi, en: '', at: now.toISOString() }] : []
  }

  #nameOf(id: MemberId | undefined): string {
    return this.#state.ledger.group.members.find((m) => m.id === id)?.name ?? ''
  }

  #save(): void {
    if (this.#state.practice) return
    const saved = saveLedger(this.#state.ledger, this.#storage)
    if (!saved) this.#update({ storageNotice: 'unsaved' })
    else if (this.#state.storageNotice === 'unsaved') this.#update({ storageNotice: null })
  }

  /** Swaps in other books and starts a fresh conversation. */
  #open(ledger: LedgerState, patch: Partial<AppState> = {}): void {
    this.#turn++
    this.voice.stopListening()
    this.voice.cancelSpeech()
    this.#update({ ledger, engine: initialEngine(ledger), transcript: [], card: null, keypad: null, passbookMemberId: null, ...patch })
  }

  /** The open group first, then the shelf. */
  #groupList(open: LedgerState, shelf: readonly LedgerState[] = this.#shelf): GroupSummary[] {
    return [summarize(open), ...shelf.map(summarize)]
  }

  /**
   * Opens other books. The open group goes onto the shelf unless it is the untouched sample or
   * `next` is a newer copy of it. Both copies are stored before one is dropped, so a failed write never loses a group.
   */
  #switchTo(next: LedgerState, patch: Partial<AppState> = {}): void {
    const current = this.#state.ledger
    const others = this.#shelf.filter((s) => s.group.id !== next.group.id && s.group.id !== current.group.id)
    const shelf = !isPristineSample(current) && current.group.id !== next.group.id ? [current, ...others] : others
    const stored = saveShelf([...shelf, next], this.#storage) && saveLedger(next, this.#storage) && saveShelf(shelf, this.#storage)
    this.#shelf = shelf
    this.#open(next, { ...patch, groups: this.#groupList(next, shelf), storageNotice: stored ? null : 'unsaved' })
  }

  /** See `AppApi.collectBackups`. The shelf is stored once, after every file has been looked at. */
  #collect(files: readonly { name: string; text: string }[]): BackupResult[] {
    this.actions.exitPractice()
    const results: BackupResult[] = []
    let shelfChanged = false
    for (const { name, text } of files) {
      const read = importLedger(text)
      if (!read.ok) {
        results.push({
          file: name,
          group: null,
          taken: false,
          message: say('यह बोलती बही का बैकअप नहीं है, या फ़ाइल खराब है। कुछ नहीं बदला।', `Not a Bolti Bahi backup, or damaged: ${read.error}`),
        })
        continue
      }
      const incoming = closedPart(read.state)
      const open = this.#state.ledger
      const isOpen = open.group.id === incoming.group.id
      const outcome = compareBooks(isOpen ? open : this.#shelf.find((s) => s.group.id === incoming.group.id), incoming)
      const taken = takesFile(outcome)
      if (taken && isOpen) {
        this.#open(incoming, { view: this.#state.view })
        this.#save()
      } else if (taken) {
        this.#shelf = [...this.#shelf.filter((s) => s.group.id !== incoming.group.id), incoming]
        shelfChanged = true
      }
      results.push({ file: name, group: say(incoming.group.name, incoming.group.nameLatin), taken, message: outcomeText(outcome) })
    }
    if (shelfChanged) {
      const [first] = this.#shelf
      // A CRP's phone starts on the untouched sample: the first real group takes its place.
      if (isPristineSample(this.#state.ledger) && first) {
        this.#switchTo(first, { view: this.#state.view })
      } else {
        const stored = saveShelf(this.#shelf, this.#storage)
        this.#update({ groups: this.#groupList(this.#state.ledger), storageNotice: stored ? this.#state.storageNotice : 'unsaved' })
      }
    } else {
      this.#update({ groups: this.#groupList(this.#state.ledger) })
    }
    return results
  }

  async #playDemo(): Promise<void> {
    const id = ++this.#demoId
    this.#realLedger ??= this.#state.ledger
    this.#open(createSeed(), { practice: true, demoRunning: true, view: 'meeting' })
    for (const line of DEMO_SCRIPT) {
      this.#update({ demoNote: line.note, view: 'meeting' })
      await this.#wait(900)
      if (id !== this.#demoId) return
      const shown = this.#state.transcript.length
      const reply = this.dispatch({ kind: 'utterance', alternatives: [line.say], source: 'demo' })
      const words = this.#state.transcript.slice(shown).reduce((n, l) => n + l.hi.length, 0)
      // Without a Hindi voice, leave the captions up long enough to read.
      await Promise.all([reply, this.#wait(Math.min(900 + words * 35, 6000))])
      if (id !== this.#demoId) return
    }
    this.#update({ demoRunning: false, demoNote: null })
  }

  #stopDemo(): void {
    if (!this.#state.demoRunning) return
    this.#demoId++
    this.voice.cancelSpeech()
    this.#update({ demoRunning: false, demoNote: null })
  }

  #createActions(): AppActions {
    /** A person took over: stop the demo and anything being said or heard, then act. */
    const act = (input: EngineInput) => {
      this.#stopDemo()
      this.voice.stopListening()
      this.voice.cancelSpeech()
      void this.dispatch(input)
    }
    return {
      setView: (view: View) => this.#update({ view }),
      openPassbook: (memberId) => this.#update({ view: 'passbook', passbookMemberId: memberId }),
      micTap: () => {
        this.#stopDemo()
        const { status } = this.voice
        if (status === 'listening') {
          this.#turn++
          this.voice.stopListening()
        } else if (status !== 'thinking') {
          this.voice.cancelSpeech()
          void this.#listen()
        }
      },
      submitText: (text) => {
        if (text.trim()) act({ kind: 'utterance', alternatives: [text.trim()], source: 'text' })
      },
      tap: (action) => act({ kind: 'tap', action }),
      keypadSubmit: (input) => act({ kind: 'keypad', ...input }),
      submitForm: (draft: Draft) => act({ kind: 'form', draft }),
      speakLines: (lines: Say[]) => {
        this.#turn++
        void this.voice.speak(lines, this.#state.settings.speechRate)
      },
      updateSettings: (patch: Partial<Settings>) => {
        const settings = normalizeSettings({ ...this.#state.settings, ...patch })
        saveSettings(settings, this.#storage)
        this.voice.setLanguage(settings.language ?? 'hi')
        this.voice.setSpeechServer(settings.speechServer)
        this.#update({ settings })
      },
      runDemo: () => void this.#playDemo(),
      stopDemo: () => this.#stopDemo(),
      exitPractice: () => {
        this.#stopDemo()
        if (!this.#realLedger) return
        const real = this.#realLedger
        this.#realLedger = null
        this.#open(real, { practice: false, view: 'home' })
      },
      editGroup: (groupForm) => {
        this.actions.exitPractice()
        this.#update({ view: 'group', groupForm })
      },
      saveGroup: (form, draft) => {
        this.actions.exitPractice()
        const result = form === 'new' ? createGroup(draft, newId) : applyDraft(this.#state.ledger, draft, newId)
        if (!result.ok) return result
        if (form === 'new') {
          this.#switchTo(result.state, { view: 'home' })
        } else {
          // Edited books: the conversation so far stays, the engine starts afresh on the new member list.
          this.#open(result.state, { view: 'home', transcript: this.#state.transcript, groups: this.#groupList(result.state) })
          this.#save()
        }
        return { ok: true }
      },
      openGroup: (groupId, view = 'home') => {
        this.actions.exitPractice()
        const next = this.#shelf.find((s) => s.group.id === groupId)
        if (next) this.#switchTo(next, { view })
        else this.#update({ view })
      },
      allBooks: () => [this.#realLedger ?? this.#state.ledger, ...this.#shelf],
      collectBackups: (files) => this.#collect(files),
      dictate: async () => {
        this.#stopDemo()
        this.#turn++
        this.voice.cancelSpeech()
        this.voice.stopListening()
        const outcome = await this.voice.listen()
        return outcome.kind === 'result' ? cleanName(outcome.alternatives[0] ?? '') || null : null
      },
      resetData: () => {
        this.actions.exitPractice()
        this.#shelf = []
        saveShelf([], this.#storage)
        const seed = createSeed()
        this.#open(seed, { view: 'home', groups: this.#groupList(seed) })
        this.#save()
      },
      exportData: () => exportLedger(this.#realLedger ?? this.#state.ledger),
      importData: (json) => {
        const result = importLedger(json)
        if (!result.ok) return result
        this.actions.exitPractice()
        this.#switchTo(result.state, { view: 'home' })
        return { ok: true }
      },
    }
  }

  #update(patch: Partial<AppState>): void {
    this.#state = { ...this.#state, ...patch }
    for (const listener of this.#listeners) listener()
  }
}
