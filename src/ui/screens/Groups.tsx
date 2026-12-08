/** Every group kept on this phone: a bookkeeper or CRP often serves several. Tap one to open its books. */
import { CircleCheck, ChevronRight, LayoutDashboard, Plus } from 'lucide-react'
import type { GroupSummary } from '../../contracts'
import { dateEn, dateHi } from '../../domain/format'
import { Action, T, Title } from '../parts'
import { useApp } from '../store'

function lastMeeting(g: GroupSummary): { hi: string; en: string } {
  if (g.meetingOpen) return { hi: 'बैठक चल रही है', en: 'Meeting in progress' }
  if (!g.lastMeeting) return { hi: 'अभी कोई बैठक नहीं', en: 'No meetings yet' }
  return { hi: `पिछली बैठक ${dateHi(g.lastMeeting)}`, en: `Last meeting ${dateEn(g.lastMeeting)}` }
}

export function Groups() {
  const { groups, openGroup, editGroup, setView } = useApp()
  return (
    <div className="space-y-4">
      <Title hi="इस फ़ोन पर समूह" en="Groups on this phone" />
      <Action
        hi="सभी समूहों का हाल"
        en="All groups at a glance"
        icon={LayoutDashboard}
        tone="gold"
        className="w-full"
        onClick={() => setView('federation')}
      />
      <ul className="space-y-2">
        {groups.map((g, i) => {
          const isOpen = i === 0
          const when = lastMeeting(g)
          return (
            <li key={g.id}>
              <button
                type="button"
                aria-current={isOpen ? 'true' : undefined}
                onClick={() => (isOpen ? setView('home') : openGroup(g.id))}
                className={`flex min-h-16 w-full items-center gap-3 rounded-2xl border-2 bg-card px-3 py-2 text-left ${
                  isOpen ? 'border-gold' : 'border-line'
                }`}
              >
                <span className="min-w-0 flex-1 leading-tight">
                  <T name hi={g.name} en={g.nameLatin} className="block text-lg font-bold" />
                  <span className="mt-1 block text-base text-muted">
                    <T
                      hi={[g.village, `${g.members} सदस्य`, when.hi].filter(Boolean).join(' · ')}
                      en={[g.villageLatin, `${g.members} members`, when.en].filter(Boolean).join(' · ')}
                    />
                  </span>
                </span>
                {isOpen ? (
                  <span className="flex shrink-0 items-center gap-1 text-base font-semibold text-gold">
                    <CircleCheck aria-hidden className="size-5" />
                    <T hi="खुला है" en="Open" />
                  </span>
                ) : (
                  <ChevronRight aria-hidden className="size-6 shrink-0 text-muted" />
                )}
              </button>
            </li>
          )
        })}
      </ul>
      <Action hi="नया समूह जोड़ें" en="Add a group" icon={Plus} tone="navy" className="w-full" onClick={() => editGroup('new')} />
      <p className="leading-snug text-muted">
        <T
          hi="हर समूह की बही अलग रहती है। बैकअप हर समूह का अलग से लीजिए।"
          en="Each group's books are kept apart. Export a backup for each group."
        />
      </p>
    </div>
  )
}
