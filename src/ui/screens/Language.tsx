/** The language choice: a full screen on first launch, a row of buttons in Settings. */
import { Check } from 'lucide-react'
import type { Lang } from '../../contracts'
import { LANGS } from '../../i18n/langs'
import { useApp } from '../store'

/** Every language's own word for "choose a language", so each reader finds theirs. */
const CHOOSE = ['भाषा चुनें', 'भाषा निवडा', 'மொழியைத் தேர்ந்தெடுக்கவும்', 'భాషను ఎంచుకోండి', 'ഭാഷ തിരഞ്ഞെടുക്കുക']

export function LanguageChoices({ compact = false }: { compact?: boolean }) {
  const { settings, updateSettings } = useApp()
  const choose = (language: Lang) => updateSettings({ language })
  return (
    <div role="radiogroup" aria-label="भाषा (language)" className={`grid gap-2 ${compact ? 'grid-cols-3' : 'grid-cols-2'}`}>
      {LANGS.map((l) => {
        const on = settings.language === l.code
        return (
          <button
            key={l.code}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => choose(l.code)}
            className={`relative flex flex-col items-start justify-center rounded-2xl border-2 px-3 text-left leading-tight ${
              compact ? 'min-h-16 py-2' : 'min-h-24 py-3'
            } ${on ? 'border-navy bg-navy text-white' : 'border-line bg-card text-ink'}`}
          >
            <span lang={l.locale} className={`font-bold ${compact ? 'text-lg' : 'text-2xl'}`}>
              {l.native}
            </span>
            <span className={`text-sm ${on ? 'opacity-90' : 'text-muted'}`}>
              {l.english}
              {l.beta && (
                <span className={`ml-1.5 rounded-full px-1.5 py-px text-xs font-semibold ${on ? 'bg-white/20' : 'bg-gold-soft text-ink'}`}>
                  beta
                </span>
              )}
            </span>
            {on && <Check aria-hidden className="absolute top-2 right-2 size-5" />}
          </button>
        )
      })}
    </div>
  )
}

/** First launch: nothing else shows until a language is chosen. */
export function LanguagePicker() {
  return (
    <div className="app-shell mx-auto flex h-dvh max-w-[480px] flex-col bg-bg min-[520px]:border-x min-[520px]:border-line">
      <header className="bg-navy px-4 py-3 text-white">
        <h1 className="text-xl leading-tight font-extrabold">
          बोलती बही <span className="text-base font-semibold opacity-80">Bolti Bahi</span>
        </h1>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto p-4">
        <h2 className="text-2xl leading-tight font-bold text-navy">Choose your language</h2>
        <p className="mt-1 mb-4 text-base leading-snug text-muted">
          {CHOOSE.map((text, i) => (
            <span key={text} lang={LANGS[i].locale}>
              {i > 0 && ' · '}
              {text}
            </span>
          ))}
        </p>
        <LanguageChoices />
        <p className="mt-4 text-sm leading-snug text-muted">
          Hindi is the full version. Beta languages cover the meeting, the passbook and the main screens; the rest shows in
          Hindi (Marathi) or English. English captions stay on for everyone. Change it any time in Settings.
        </p>
      </main>
    </div>
  )
}
