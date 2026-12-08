/** Small shared building blocks. */
import type { LucideIcon } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { LANG } from '../i18n/langs'
import { shown, shownName } from '../i18n/translate'
import { useApp } from './store'

/** A line in the chosen language (Hindi by default) with its English caption underneath when captions are on. */
/** A bilingual line in the chosen language, with the English caption; `name` writes a name in the language's script. */
export function T({ hi, en, className = '', name = false }: { hi: string; en: string; className?: string; name?: boolean }) {
  const { settings } = useApp()
  const line = (name ? shownName : shown)({ hi, en }, settings.language ?? 'hi')
  return (
    <span className={className} lang={LANG[line.lang].locale}>
      {line.text}
      {settings.captionsEn && line.caption && (
        <span lang="en" className="block text-[0.72em] leading-tight font-normal opacity-75">
          {line.caption}
        </span>
      )}
    </span>
  )
}

const TONES = {
  navy: 'bg-navy text-white',
  ok: 'bg-ok text-white',
  bad: 'bg-bad text-white',
  plain: 'border-2 border-line bg-card text-ink',
  gold: 'border-2 border-gold bg-gold-soft text-ink',
} as const

interface ActionProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  hi: string
  en: string
  tone?: keyof typeof TONES
  icon?: LucideIcon
}

export function Action({ hi, en, tone = 'plain', icon: Icon, className = '', ...rest }: ActionProps) {
  return (
    <button
      type="button"
      className={`flex min-h-14 items-center justify-center gap-2 rounded-2xl px-4 py-2 text-lg leading-tight font-bold disabled:opacity-40 ${TONES[tone]} ${className}`}
      {...rest}
    >
      {Icon && <Icon aria-hidden className="size-6 shrink-0" />}
      <T hi={hi} en={en} />
    </button>
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-line bg-card p-4 ${className}`}>{children}</section>
}

export function Title({ hi, en }: { hi: string; en: string }) {
  return (
    <h2 className="mb-2 text-xl leading-tight font-bold text-navy">
      <T hi={hi} en={en} />
    </h2>
  )
}

/** A labelled amount. */
export function Stat({ hi, en, value, big = false }: { hi: string; en: string; value: string; big?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="text-sm leading-tight font-medium text-muted">
        <T hi={hi} en={en} />
      </div>
      <div className={`font-bold text-navy tabular-nums ${big ? 'text-[40px] leading-tight' : 'text-2xl'}`}>{value}</div>
    </div>
  )
}
