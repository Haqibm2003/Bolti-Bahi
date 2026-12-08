/**
 * Shared contracts for Bolti Bahi. Every module codes against these types.
 * Changing a type here is a cross-module change: update docs/SPEC.md too.
 */

/* ───────────────────────────── Domain ───────────────────────────── */

export type MemberId = string

export interface Member {
  id: MemberId
  /** Display name in Devanagari, e.g. "सविता देवी". */
  name: string
  /** Latin spelling for captions and matching, e.g. "Savita Devi". */
  nameLatin: string
  /** Extra spellings to match, Latin or Devanagari, e.g. ["Sabita"]. */
  aliases: string[]
}

export interface OpeningBalance {
  savings: number
  loan: number
}

/** How interest is worked out: on the loan still owed, or on the amount lent. */
export type InterestMethod = 'reducing' | 'flat'

/** The group's rules for internal loans. */
export interface LoanTerms {
  /** Interest per month, in percent, e.g. 1 or 1.5; 0 = no interest. */
  monthlyRate: number
  method: InterestMethod
  /** Months to repay a loan; sets how much principal falls due each month. */
  months: number
}

/** How often the group meets; the monthly grading counts meetings against it. */
export type MeetingSchedule = 'weekly' | 'fortnightly' | 'monthly'

export interface Group {
  id: string
  /** e.g. "लक्ष्मी स्वयं सहायता समूह" */
  name: string
  nameLatin: string
  village: string
  villageLatin: string
  /** Normal savings per member at each meeting, in rupees. */
  usualSavings: number
  schedule: MeetingSchedule
  /** Applies to meetings started from now on; each meeting keeps its own copy. */
  loanTerms: LoanTerms
  members: Member[]
  /** Balances carried over from the paper books when the group moved to the app. */
  opening: { date: string; cash: number; balances: Record<MemberId, OpeningBalance> }
}

export type EntrySource = 'voice' | 'text' | 'keypad' | 'demo' | 'seed'

/** One member's record for one meeting. Amounts are whole rupees, never negative. */
export interface Entry {
  id: string
  memberId: MemberId
  present: boolean
  savings: number
  /** Loan instalment paid back; reduces the member's loan. */
  repayment: number
  /** New loan given to the member, approved by the group. */
  loanGiven: number
  /** ISO timestamp of the last change. */
  at: string
  source: EntrySource
}

export interface Meeting {
  id: string
  /** 1-based sequence number. */
  number: number
  /** yyyy-mm-dd */
  date: string
  status: 'open' | 'closed'
  /** Cash in the box when the meeting started. */
  openingCash: number
  /** The group's loan terms when this meeting started. */
  loanTerms: LoanTerms
  /** At most one entry per member. */
  entries: Entry[]
  /** Cash counted aloud by the treasurer at close. */
  countedCash: number | null
  closedAt: string | null
  /** True when the group closed despite a cash difference. */
  mismatchAccepted: boolean
  /**
   * Set when the meeting closes: a SHA-256 over the meeting and the seal before it (see `seal.ts`).
   * Any later change to a closed meeting no longer matches. Absent on meetings closed before seals existed.
   */
  seal?: string
}

export interface LedgerState {
  version: 1
  group: Group
  /** Chronological. At most one meeting is open, and it is always the last. */
  meetings: Meeting[]
}

export interface MemberBalance {
  savings: number
  /** Principal still owed. */
  loan: number
  /** Interest charged and not yet paid. */
  interestDue: number
}

/* ───────────────────────────── Group setup ───────────────────────────── */

/** One row of the group screen. */
export interface MemberDraft {
  /** Kept when editing an existing member; absent for a new one. */
  id?: MemberId
  name: string
  /** Comma-separated other names. */
  aliases: string
  /** Opening balances from the paper books. */
  savings: number
  loan: number
}

/** The group screen's form: a new group, or edits to the open one. */
export interface GroupDraft {
  name: string
  village: string
  usualSavings: number
  schedule: MeetingSchedule
  /** Loan terms; a percentage such as 1.5 is kept as typed. */
  loanTerms: LoanTerms
  /** yyyy-mm-dd: when the group moved from paper to the app. */
  openingDate: string
  /** Cash in the box on that date. */
  openingCash: number
  members: MemberDraft[]
}

/** One thing wrong with a draft, in both languages; `field` is "name", "members[2].name" and so on. */
export interface Problem {
  field: string
  hi: string
  en: string
}

/** One group kept on this phone, as the group list shows it. */
export interface GroupSummary {
  id: string
  name: string
  nameLatin: string
  village: string
  villageLatin: string
  members: number
  /** yyyy-mm-dd of the newest meeting, or null before the first. */
  lastMeeting: string | null
  meetingOpen: boolean
}

export type GroupForm = 'edit' | 'new'

/** What happened to one backup file the CRP added. */
export interface BackupResult {
  file: string
  /** The group named in the file, when it could be read. */
  group: Say | null
  /** True when this phone took the file. */
  taken: boolean
  /** What happened, or why nothing changed. */
  message: Say
}

export interface MeetingTotals {
  savings: number
  repayment: number
  loanGiven: number
  present: number
  absent: number
  /** Members with any entry (present or absent). */
  recorded: number
}

/* ───────────────────────────── Language understanding ───────────────────────────── */

/**
 * What the books can be asked (पूछिए): cash in the box, total savings, loans out (and who owes most),
 * who was absent, who is still to record, this meeting's totals, the member count, or all of it.
 */
export type Question = 'cash' | 'savings' | 'loans' | 'absent' | 'pending' | 'meeting' | 'members' | 'summary' | 'how'

/** The three money fields a member can speak about. */
export type Slot = 'savings' | 'repayment' | 'loan'

export type MemberMatch =
  | { kind: 'matched'; memberId: MemberId; heard: string; score: number }
  | { kind: 'ambiguous'; candidates: MemberId[]; heard: string }
  | { kind: 'none' }

export type Intent =
  | { type: 'startMeeting' }
  | { type: 'closeMeeting' }
  | {
      type: 'entry'
      member: MemberMatch
      savings?: number
      repayment?: number
      /** Amounts heard with no keyword next to them, in spoken order. */
      loose: number[]
      /** Keywords heard with no amount, e.g. "सविता बचत" → ['savings']. */
      missing: Slot[]
    }
  | { type: 'loan'; member: MemberMatch; amount?: number }
  | { type: 'absent'; member: MemberMatch }
  | { type: 'balance'; member: MemberMatch }
  | { type: 'undo' }
  | { type: 'repeat' }
  | { type: 'help' }
  | { type: 'cancel' }
  | { type: 'yes' }
  | { type: 'no' }
  /** "बदलो" — replace the member's existing entry. */
  | { type: 'replace' }
  /** "जोड़ो" — add to the member's existing entry. */
  | { type: 'add' }
  /** A field named on its own, e.g. "बचत" or "नाम" (answers "क्या बदलना है?"). */
  | { type: 'field'; field: 'name' | Slot }
  /** A bare amount, e.g. "तीन हज़ार तीन सौ" or "पेटी में 3300". */
  | { type: 'amount'; amount: number }
  /** A bare member name, e.g. "सविता". */
  | { type: 'member'; member: MemberMatch }
  /** "नया सदस्य सुनीता देवी": someone joins the group. */
  | { type: 'addMember'; name: string }
  /** "पेटी में कितने रुपये हैं?": a question about the books, answered aloud. */
  | { type: 'ask'; question: Question }
  | { type: 'unknown' }

export interface ParseResult {
  /** The text that produced this parse (one of the alternatives). */
  text: string
  intent: Intent
  /** 0..1, used to pick the best of several recognition alternatives. */
  confidence: number
}

export type ParseFn = (alternatives: string[], members: Member[]) => ParseResult

/* ───────────────────────────── Dialogue engine ───────────────────────────── */

/** One line the app says: `hi` is spoken and shown, `en` is the optional caption. */
export interface Say {
  hi: string
  en: string
}

export type Earcon = 'listen' | 'saved' | 'error' | 'start' | 'close' | 'warn'

export type View = 'home' | 'meeting' | 'books' | 'passbook' | 'settings' | 'group' | 'groups' | 'federation'

export type DraftKind = 'entry' | 'loan' | 'absent'

/** A partly heard action, filled in over one or more turns. */
export interface Draft {
  kind: DraftKind
  memberId?: MemberId
  savings?: number
  repayment?: number
  loan?: number
}

export type PendingAction =
  | {
      kind: 'entry'
      draft: Draft & { kind: 'entry'; memberId: MemberId }
      /** new: first entry today; replace / add: member already has one. */
      mode: 'new' | 'replace' | 'add'
    }
  | { kind: 'loan'; memberId: MemberId; amount: number }
  | { kind: 'absent'; memberId: MemberId }
  | { kind: 'undo' }
  /** "5,000 रुपये, पक्का?" — asked before the normal read-back for an unusual amount. */
  | { kind: 'unusual'; amount: number; then: PendingAction }
  /** Close with members still unrecorded: mark them absent first. */
  | { kind: 'markMissingAbsent'; memberIds: MemberId[] }
  /** A new member, read back before she is added. */
  | { kind: 'addMember'; member: Member }

export type KeypadField = 'member' | Slot | 'cash'

export type EngineMode =
  /** No meeting is open. */
  | { kind: 'idle' }
  /** A meeting is open and waiting for the next command. */
  | { kind: 'ready' }
  /** Waiting for हाँ / नहीं. */
  | { kind: 'confirm'; action: PendingAction }
  /** Asking for one missing amount, e.g. "कितनी बचत?". */
  | { kind: 'askAmount'; draft: Draft; field: Slot }
  /** Asking whose entry this is. */
  | { kind: 'askMember'; draft: Draft }
  /** Two names were equally close: "सविता देवी या सरिता देवी?". */
  | { kind: 'chooseMember'; draft: Draft; candidates: MemberId[] }
  /** One amount with no keyword: "100 रुपये — बचत या किस्त?". */
  | { kind: 'whichSlot'; draft: Draft; amount: number }
  /** After "नहीं": "क्या बदलना है: नाम, बचत या किस्त?". */
  | { kind: 'whichField'; draft: Draft }
  /** Member already has an entry today: "बदलें या जोड़ें?". */
  | { kind: 'editOrAdd'; draft: Draft & { memberId: MemberId } }
  /** Closing the meeting: waiting for the counted cash, or after a mismatch. */
  | { kind: 'closing'; stage: 'awaitCash' | 'mismatch'; expected: number; counted: number | null }
  /** Two failed tries: the UI shows a keypad for this field. */
  | { kind: 'keypad'; draft: Draft; field: KeypadField; resume: 'askAmount' | 'askMember' | 'closing' }

export interface EngineState {
  mode: EngineMode
  /** Failed tries for the current question; resets on any understood answer. */
  failures: number
  /** Last thing the app said, for "फिर से बोलो". */
  lastSay: Say[]
  /** Ledger snapshots taken before each change in the open meeting, newest last. */
  undoStack: { memberId: MemberId | null; ledger: LedgerState }[]
}

export type TapAction = 'yes' | 'no' | 'cancel' | 'repeat' | 'help' | 'start' | 'close' | 'undo'

export type RecognitionError =
  | 'not-allowed'
  | 'no-speech'
  | 'network'
  | 'audio-capture'
  | 'language-not-supported'
  | 'service-not-allowed'
  | 'aborted'
  | 'unsupported'
  | 'insecure-context'
  | 'unknown'

export type EngineInput =
  /** What the recognizer (or the type box, or the demo) heard. */
  | { kind: 'utterance'; alternatives: string[]; source: 'voice' | 'text' | 'demo' }
  /** The recognizer heard nothing for 6 seconds. */
  | { kind: 'silence' }
  | { kind: 'tap'; action: TapAction }
  /** Keypad answer to the current question (member picker or number pad). */
  | { kind: 'keypad'; memberId?: MemberId; amount?: number }
  /** A complete action from the keypad entry form (no voice at all). */
  | { kind: 'form'; draft: Draft }
  /** The recognizer failed; the engine explains and falls back to the keypad. */
  | { kind: 'speechError'; error: RecognitionError }

/** What the entry card on the meeting screen shows. */
export interface CardView {
  memberId: MemberId
  present: boolean
  savings: number
  repayment: number
  loanGiven: number
  /** The part of the instalment that pays interest; the rest pays the loan. */
  interest: number
  /** Principal outstanding after this entry. */
  loanLeft: number
  status: 'pending' | 'saved' | 'removed'
}

export interface EngineOutput {
  engine: EngineState
  ledger: LedgerState
  /** Lines to speak in order and show as captions. */
  say: Say[]
  earcon: Earcon | null
  /** True when the app asked a question and expects an answer (the UI may auto-listen). */
  expectsReply: boolean
  /** undefined = leave the card as it is; null = clear it. */
  card: CardView | null | undefined
  /** Navigation hint, or null to stay. */
  view: View | null
  /** Set with view 'passbook'. */
  passbookMemberId: MemberId | null
  /** Show the keypad for this field, or null to hide it. */
  keypad: { field: KeypadField } | null
}

export interface EngineContext {
  /** ISO timestamp for this turn. */
  now: string
  /** yyyy-mm-dd for a new meeting. */
  today: string
  newId: () => string
  /** Language understanding, injected so the engine can be tested with a fake. */
  parse: ParseFn
}

/* ───────────────────────────── Speech ───────────────────────────── */

export interface Capabilities {
  /** HTTPS or localhost; browsers block the microphone otherwise. */
  secureContext: boolean
  recognition: boolean
  synthesis: boolean
  online: boolean
}

export type ListenOutcome =
  | { kind: 'result'; alternatives: string[] }
  | { kind: 'silence' }
  | { kind: 'error'; error: RecognitionError }

export type VoiceStatus = 'idle' | 'listening' | 'thinking' | 'speaking'

/* ───────────────────────────── App (UI store) ───────────────────────────── */

/**
 * The language the app speaks, shows and listens in. Hindi is the full version; Marathi, Tamil,
 * Telugu and Malayalam are beta (main screens, spoken lines, core commands and amounts).
 */
export type Lang = 'hi' | 'mr' | 'ta' | 'te' | 'ml' | 'en'

export interface Settings {
  /** Chosen on first launch; null until then. */
  language: Lang | null
  /** Show English captions under the Hindi lines. */
  captionsEn: boolean
  /** Speech rate for the Hindi voice, 0.7–1.3. */
  speechRate: number
  /** Keep listening after every reply in a meeting, not only after a question. */
  handsFree: boolean
  /** Use the keypad form instead of the microphone. */
  forceKeypad: boolean
  /** A self-hosted speech server (speech-server/) to listen through; '' for the browser's own. */
  speechServer: string
}

export interface TranscriptLine {
  who: 'member' | 'app'
  hi: string
  en: string
  at: string
}

export interface AppApi {
  ledger: LedgerState
  engine: EngineState
  view: View
  setView: (view: View) => void
  passbookMemberId: MemberId | null
  openPassbook: (memberId: MemberId) => void

  voice: {
    status: VoiceStatus
    /** Live partial transcript while listening. */
    interim: string
    /** While listening: the microphone hears sound or speech (else it is waiting for a voice). */
    hearing: boolean
    caps: Capabilities
    lastError: RecognitionError | null
    /** A voice for the chosen language (the name is historical: Hindi came first). */
    hasHindiVoice: boolean
  }
  /** Conversation so far in the open meeting, oldest first. */
  transcript: TranscriptLine[]
  card: CardView | null
  keypad: { field: KeypadField } | null

  /** Start listening, or stop if already listening. */
  micTap: () => void
  /** Run typed text through the same pipeline as speech. */
  submitText: (text: string) => void
  tap: (action: TapAction) => void
  keypadSubmit: (input: { memberId?: MemberId; amount?: number }) => void
  submitForm: (draft: Draft) => void
  /** Speak arbitrary lines, e.g. the passbook "सुनाओ" button. */
  speakLines: (lines: Say[]) => void

  settings: Settings
  updateSettings: (patch: Partial<Settings>) => void

  demoRunning: boolean
  /** What the current demo line shows, in English. */
  demoNote: string | null
  /** The demo plays on practice books; the group's real books stay untouched and unsaved over. */
  practice: boolean
  runDemo: () => void
  stopDemo: () => void
  exitPractice: () => void

  /** unsaved: this browser is not keeping the books. unreadable: the saved books were damaged and set aside. */
  storageNotice: 'unsaved' | 'unreadable' | null

  /** Every group kept on this phone, the open one first. A bookkeeper or CRP may serve several. */
  groups: GroupSummary[]
  /** What the group screen shows: the open group, or a new one. */
  groupForm: GroupForm
  /** Opens the group screen (leaving practice first). */
  editGroup: (form: GroupForm) => void
  /** Saves the group screen: edits the open group, or adds the new one and opens it. */
  saveGroup: (form: GroupForm, draft: GroupDraft) => { ok: true } | { ok: false; problems: Problem[] }
  /** Opens another group's books on `view` (home by default); the open group stays on this phone. */
  openGroup: (groupId: string, view?: View) => void
  /** Every group's books on this phone, the open group first: for the dashboard and the LokOS sheet. */
  allBooks: () => LedgerState[]
  /**
   * Takes backups sent by bookkeepers (on WhatsApp, say). A new group is added; a known group takes
   * only new closed meetings on top of the ones this phone has. Older or differing copies change nothing.
   */
  collectBackups: (files: { name: string; text: string }[]) => BackupResult[]
  /** Listens once for a name field; null when nothing usable was heard. */
  dictate: () => Promise<string | null>

  /** Erases every group's books on this phone and opens the sample group. */
  resetData: () => void
  exportData: () => string
  /** Restores a backup: the same group is replaced, another group is added beside the open one. */
  importData: (json: string) => { ok: true } | { ok: false; error: string }
}
