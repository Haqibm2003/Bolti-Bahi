/** The conversation, always within thumb reach: what the app said, quick answers, the mic, and its touch and typing twins. */
import { AudioLines, Ear, Grid3x3, Keyboard, LoaderCircle, Mic, MicOff, SendHorizontal, X } from 'lucide-react'
import { useCallback, useRef, useState, type FormEvent } from 'react'
import type { AppApi, EngineMode, KeypadField } from '../contracts'
import { shown, translate } from '../i18n/translate'
import { EntryForm, Keypad } from './Keypad'
import { voiceBlocked } from './mic'
import { Action, T } from './parts'
import { useApp, useMicLevel } from './store'

type Panel = 'none' | 'keypad' | 'type'

/** The keypad field that answers the current question, if it has one. */
function questionField(mode: EngineMode): KeypadField | null {
  switch (mode.kind) {
    case 'askAmount':
    case 'keypad':
      return mode.field
    case 'askMember':
    case 'chooseMember':
      return 'member'
    case 'closing':
      return 'cash'
    default:
      return null
  }
}

interface Reply {
  hi: string
  en: string
  tone?: 'ok' | 'bad' | 'plain'
  onClick: () => void
}

/** The spoken answers the app is waiting for, as buttons. */
function quickReplies(app: AppApi): Reply[] {
  const { mode } = app.engine
  const word = (hi: string, en: string): Reply => ({ hi, en, onClick: () => app.submitText(hi) })
  switch (mode.kind) {
    case 'confirm':
      return [
        { hi: 'हाँ', en: 'Yes', tone: 'ok', onClick: () => app.tap('yes') },
        { hi: 'नहीं', en: 'No', tone: 'bad', onClick: () => app.tap('no') },
      ]
    case 'chooseMember':
      return mode.candidates.flatMap((id): Reply[] => {
        const m = app.ledger.group.members.find((member) => member.id === id)
        return m ? [{ hi: m.name, en: m.nameLatin, onClick: () => app.keypadSubmit({ memberId: id }) }] : []
      })
    case 'whichField':
      return [word('नाम', 'Name'), word('बचत', 'Savings'), word('किस्त', 'Instalment')]
    case 'whichSlot':
      return [word('बचत', 'Savings'), word('किस्त', 'Instalment')]
    case 'editOrAdd':
      return [word('बदलें', 'Replace'), word('जोड़ें', 'Add')]
    case 'closing':
      return mode.stage === 'mismatch' ? [word('ऐसे ही बंद करो', 'Close anyway')] : []
    default:
      return []
  }
}

/** Listening has two faces: waiting for a voice (a still ring), and hearing one (a live or pulsing ring). */
const STATUS = {
  idle: { icon: Mic, hi: 'दबाकर बोलिए', en: 'Tap and speak', look: 'bg-navy text-white' },
  listening: { icon: Ear, hi: 'बोलिए, सुन रहे हैं…', en: 'Speak now, listening…', look: 'bg-bad text-white ring-4 ring-bad-soft' },
  hearing: { icon: AudioLines, hi: 'आवाज़ आ रही है…', en: 'Hearing you…', look: 'bg-bad text-white animate-pulse ring-8 ring-bad-soft' },
  thinking: { icon: LoaderCircle, hi: 'समझ रहे हैं…', en: 'Thinking…', look: 'bg-gold text-white' },
  speaking: { icon: AudioLines, hi: 'बोल रहे हैं…', en: 'Speaking…', look: 'bg-ok text-white ring-8 ring-ok-soft' },
} as const

function MicButton({ blocked }: { blocked: boolean }) {
  const { voice, micTap, settings } = useApp()
  const state = voice.status === 'listening' && voice.hearing ? 'hearing' : voice.status
  const { icon: Icon, hi, en, look } = STATUS[state]
  const Shown = blocked && voice.status === 'idle' ? MicOff : Icon
  const button = useRef<HTMLButtonElement>(null)
  /** A live level is coming in (desktop): the ring follows it instead of pulsing. */
  const [live, setLive] = useState(false)
  // Drawn straight onto the button 20 times a second, so the app does not re-render for it.
  const onLevel = useCallback((level: number) => {
    if (button.current) button.current.style.boxShadow = level > 0 ? `0 0 0 ${6 + Math.round(level * 26)}px var(--color-bad-soft)` : ''
    setLive(level > 0)
  }, [])
  useMicLevel(onLevel)
  return (
    <div className="text-center">
      <button
        ref={button}
        type="button"
        onClick={micTap}
        aria-label={`${shown({ hi, en }, settings.language ?? 'hi').text} (${en})`}
        className={`mx-auto flex size-24 items-center justify-center rounded-full shadow-lg transition-shadow duration-75 ${
          blocked && voice.status === 'idle' ? 'bg-muted text-white' : live ? look.replace('animate-pulse', '') : look
        }`}
      >
        <Shown aria-hidden className={`size-11 ${voice.status === 'thinking' ? 'animate-spin' : ''}`} />
      </button>
      <p className="mt-1 text-sm leading-tight font-semibold" role="status">
        <T hi={hi} en={en} />
      </p>
    </div>
  )
}

function TypeBox() {
  const { submitText, settings } = useApp()
  const example = translate('सविता, बचत सौ, किस्त पाँच सौ', settings.language ?? 'hi')
  const [text, setText] = useState('')
  function send(event: FormEvent) {
    event.preventDefault()
    submitText(text)
    setText('')
  }
  return (
    <form onSubmit={send} className="flex gap-2">
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label="लिखकर बोलें (type instead of speaking)"
        placeholder={settings.language === 'hi' || settings.language === 'en' || example === null ? 'Savita bachat sau kisht paanch sau' : example}
        className="min-h-14 min-w-0 flex-1 rounded-xl border-2 border-line bg-card px-3"
      />
      <button type="submit" aria-label="भेजें (send)" className="flex size-14 items-center justify-center rounded-xl bg-navy text-white">
        <SendHorizontal aria-hidden className="size-6" />
      </button>
    </form>
  )
}

function SideButton({ panel, open, onToggle }: { panel: 'keypad' | 'type'; open: boolean; onToggle: () => void }) {
  const Icon = open ? X : panel === 'keypad' ? Grid3x3 : Keyboard
  const label = panel === 'keypad' ? { hi: 'कीपैड', en: 'Keypad' } : { hi: 'लिखें', en: 'Type' }
  return (
    <button
      type="button"
      aria-pressed={open}
      onClick={onToggle}
      className="flex min-h-14 min-w-18 flex-col items-center justify-center rounded-2xl border-2 border-line bg-card px-2 py-1 text-sm leading-tight font-semibold"
    >
      <Icon aria-hidden className="size-6" />
      <T {...label} />
    </button>
  )
}

export function VoiceDock() {
  const app = useApp()
  const { voice, transcript, engine, keypad } = app
  const blocked = voiceBlocked(app)
  const [choice, setChoice] = useState<Panel | null>(null)
  const replies = quickReplies(app)
  const field = keypad?.field ?? questionField(engine.mode)
  const canFill = field !== null || engine.mode.kind === 'ready'
  // The keypad opens by itself when the engine asks for it, or when there is no voice to use.
  const panel: Panel = keypad ? 'keypad' : (choice ?? (blocked ? 'keypad' : 'none'))
  const toggle = (next: Panel) => setChoice(panel === next ? 'none' : next)

  const lastMember = transcript.findLastIndex((line) => line.who === 'member')
  const said = transcript.slice(lastMember + 1)

  return (
    <div className="no-print space-y-2 border-t border-line bg-card px-4 pt-2 pb-1 shadow-[0_-4px_16px_rgb(15_23_42/0.08)]">
      <div aria-live="polite" className="max-h-28 overflow-y-auto text-center">
        {voice.status === 'listening' && voice.interim ? (
          <p className="text-xl font-semibold text-gold">{voice.interim}</p>
        ) : (
          said.map((line, i) => (
            <p key={`${line.at}-${i}`} className="text-xl leading-snug font-bold text-navy">
              <T hi={line.hi} en={line.en} />
            </p>
          ))
        )}
      </div>

      {replies.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {replies.map(({ tone = 'plain', ...reply }) => (
            <Action key={reply.hi} {...reply} tone={tone} className="flex-1" />
          ))}
        </div>
      )}

      {panel === 'type' && <TypeBox />}
      {panel === 'keypad' && canFill && replies.length === 0 && (
        <div className="max-h-[46dvh] overflow-y-auto">
          {field ? <Keypad key={`${engine.mode.kind}-${field}-${engine.failures}`} field={field} /> : <EntryForm />}
        </div>
      )}

      <div className="flex items-center justify-between">
        <SideButton panel="keypad" open={panel === 'keypad'} onToggle={() => toggle('keypad')} />
        <MicButton blocked={blocked} />
        <SideButton panel="type" open={panel === 'type'} onToggle={() => toggle('type')} />
      </div>
    </div>
  )
}
