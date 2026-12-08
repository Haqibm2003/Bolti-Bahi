import { BookOpen, ChevronDown, House, MicOff, Settings as Gear, TriangleAlert, Users, VolumeX, WifiOff, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import type { AppApi, View } from './contracts'
import { LANG } from './i18n/langs'
import type { AppStore } from './ui/appStore'
import { ErrorBoundary } from './ui/ErrorBoundary'
import { Action, T } from './ui/parts'
import { Books } from './ui/screens/Books'
import { Federation } from './ui/screens/Federation'
import { GroupScreen } from './ui/screens/Group'
import { Groups } from './ui/screens/Groups'
import { Home } from './ui/screens/Home'
import { LanguagePicker } from './ui/screens/Language'
import { Meeting } from './ui/screens/Meeting'
import { Passbook } from './ui/screens/Passbook'
import { Settings } from './ui/screens/Settings'
import { AppProvider, useApp } from './ui/store'
import { VoiceDock } from './ui/VoiceDock'

const SCREENS: Record<View, () => ReactNode> = {
  home: Home,
  meeting: Meeting,
  books: Books,
  passbook: Passbook,
  settings: Settings,
  group: GroupScreen,
  groups: Groups,
  federation: Federation,
}

/** Screens with their own controls instead of the voice dock. */
const NO_DOCK: ReadonlySet<View> = new Set(['books', 'settings', 'group', 'groups', 'federation'])

/** Sub-screens light up the tab they belong to. */
const TAB_OF: Partial<Record<View, View>> = { passbook: 'home', group: 'home', groups: 'home', federation: 'home' }

const NAV: { view: View; hi: string; en: string; icon: LucideIcon }[] = [
  { view: 'home', hi: 'होम', en: 'Home', icon: House },
  { view: 'meeting', hi: 'बैठक', en: 'Meeting', icon: Users },
  { view: 'books', hi: 'बही', en: 'Books', icon: BookOpen },
  { view: 'settings', hi: 'सेटिंग', en: 'Settings', icon: Gear },
]

interface Notice {
  icon: LucideIcon
  hi: string
  en: string
  retry?: boolean
}

/** The one thing most worth explaining right now, if anything is wrong. */
function voiceNotice({ voice, settings }: AppApi): Notice | null {
  const { caps, lastError, hasHindiVoice } = voice
  if (settings.forceKeypad) return null
  if (!caps.secureContext) {
    return {
      icon: MicOff,
      hi: 'माइक के लिए localhost या https पर खोलिए। अभी कीपैड या लिखकर चलाइए।',
      en: 'Browsers allow the mic only on localhost or https. Use the keypad or type for now.',
    }
  }
  if (!caps.recognition || lastError === 'unsupported') {
    return {
      icon: MicOff,
      hi: 'इस ब्राउज़र में आवाज़ पहचान नहीं है। Chrome में खोलिए, या कीपैड या लिखकर चलाइए।',
      en: 'This browser has no voice recognition. Open it in Chrome, or use the keypad or type.',
    }
  }
  if (!caps.online) {
    return { icon: WifiOff, hi: 'ऑफ़लाइन: कीपैड मोड', en: 'Offline: keypad mode. Your books are safe on this phone.' }
  }
  if (lastError === 'not-allowed' || lastError === 'service-not-allowed') {
    return {
      icon: MicOff,
      hi: 'माइक की अनुमति नहीं है। ब्राउज़र में अनुमति देकर फिर कोशिश कीजिए।',
      en: 'The microphone is blocked. Allow it in the browser, then try again.',
      retry: true,
    }
  }
  if (!hasHindiVoice) {
    const language = LANG[settings.language ?? 'hi'].english
    return { icon: VolumeX, hi: 'हिंदी आवाज़ नहीं मिली: जवाब लिखकर दिखेंगे', en: `No ${language} voice on this device: replies appear as text.` }
  }
  return null
}

function Banners() {
  const app = useApp()
  const notice = voiceNotice(app)
  return (
    <>
      {app.practice && (
        <div className="no-print flex items-center gap-2 bg-gold-soft px-4 py-2 text-base leading-tight font-semibold">
          <span className="flex-1" role="status">
            <T hi="अभ्यास बही: असली बही नहीं बदलेगी" en={app.demoNote ? `Demo: ${app.demoNote}` : 'Practice books: the real books are untouched'} />
          </span>
          <Action
            hi={app.demoRunning ? 'रोकें' : 'बाहर आएँ'}
            en={app.demoRunning ? 'Stop' : 'Exit'}
            onClick={app.demoRunning ? app.stopDemo : app.exitPractice}
          />
        </div>
      )}
      {app.storageNotice && (
        <p role="alert" className="no-print flex items-center gap-2 bg-bad-soft px-4 py-2 text-base leading-tight font-semibold">
          <TriangleAlert aria-hidden className="size-6 shrink-0 text-bad" />
          {app.storageNotice === 'unsaved' ? (
            <T
              hi="यह ब्राउज़र बही सहेज नहीं पा रहा। सेटिंग से बैकअप लीजिए।"
              en="This browser is not saving the books. Export a backup from Settings."
            />
          ) : (
            <T
              hi="सहेजी हुई बही पढ़ी नहीं गई, इसलिए नमूना बही खुली है। सेटिंग से बैकअप वापस लाइए।"
              en="The saved books could not be read, so sample books are open. Restore a backup in Settings."
            />
          )}
        </p>
      )}
      {notice && (
        <div role="status" className="no-print flex items-center gap-2 border-b border-line bg-card px-4 py-2 text-base leading-tight font-semibold">
          <notice.icon aria-hidden className="size-6 shrink-0 text-gold" />
          <span className="flex-1">
            <T hi={notice.hi} en={notice.en} />
          </span>
          {notice.retry && <Action hi="फिर कोशिश" en="Retry" onClick={app.micTap} />}
        </div>
      )}
    </>
  )
}

/** The app, once a language is chosen. */
function Root() {
  const { settings } = useApp()
  return settings.language === null ? <LanguagePicker /> : <Shell />
}

function Shell() {
  const { ledger, view, setView, passbookMemberId, card, engine } = useApp()
  const { group } = ledger
  const Screen = SCREENS[view]
  const main = useRef<HTMLElement>(null)
  useEffect(() => {
    if (main.current) main.current.scrollTop = 0
  }, [view, passbookMemberId, card, engine.mode.kind])

  return (
    <div className="app-shell mx-auto flex h-dvh max-w-[480px] flex-col bg-bg min-[520px]:border-x min-[520px]:border-line">
      <header className="bg-navy px-4 py-2 text-white">
        <h1 className="text-xl leading-tight font-extrabold">
          बोलती बही <span className="text-base font-semibold opacity-80">Bolti Bahi</span>
        </h1>
        <button
          type="button"
          onClick={() => setView('groups')}
          className="-mx-1 flex min-h-11 w-full items-center gap-1 rounded-lg px-1 text-left text-sm leading-tight opacity-90"
        >
          <T
            hi={[group.name, group.village].filter(Boolean).join(', ')}
            en={[group.nameLatin, group.villageLatin].filter(Boolean).join(', ')}
            className="min-w-0"
            name
          />
          <ChevronDown aria-hidden className="size-5 shrink-0" />
          <T hi="समूह बदलें" en="Switch group" className="sr-only" />
        </button>
      </header>
      <Banners />
      <main ref={main} className="min-h-0 flex-1 overflow-y-auto p-4">
        <Screen />
      </main>
      {!NO_DOCK.has(view) && <VoiceDock />}
      <nav aria-label="मुख्य (main)" className="no-print grid grid-cols-4 border-t border-line bg-card">
        {NAV.map(({ view: target, hi, en, icon: Icon }) => {
          const current = target === (TAB_OF[view] ?? view)
          return (
            <button
              key={target}
              type="button"
              aria-current={current ? 'page' : undefined}
              onClick={() => setView(target)}
              className={`flex min-h-14 flex-col items-center justify-center text-sm leading-tight font-semibold ${
                current ? 'border-t-4 border-gold text-navy' : 'border-t-4 border-transparent text-muted'
              }`}
            >
              <Icon aria-hidden className="size-6" />
              <T hi={hi} en={en} className="max-w-full px-0.5 text-center [overflow-wrap:anywhere]" />
            </button>
          )
        })}
      </nav>
    </div>
  )
}

/** Tests pass their own store. */
export default function App({ store }: { store?: AppStore }) {
  return (
    <ErrorBoundary>
      <AppProvider store={store}>
        <Root />
      </AppProvider>
    </ErrorBoundary>
  )
}
