/** Small shared building blocks. */
import type { LucideIcon } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { useApp } from './store'

/** Hindi text with its English caption underneath when captions are on. */
export function T({ hi, en, className = '' }: { hi: string; en: string; className?: string }) {
  const { settings } = useApp()
  return (
    <span className={className}>
      {hi}
      {settings.captionsEn && en && (
        <span lang="en" className="block text-[0.72em] leading-tight font-normal opacity-75">
          {en}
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
