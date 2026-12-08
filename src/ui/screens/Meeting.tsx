import { Check, CircleCheck, Clock, DoorClosed, TriangleAlert, Undo2, UserX } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { CardView, Member, Meeting as MeetingType } from '../../contracts'
import { dateEn, dateHi, num, rupees } from '../../domain/format'
import { entryFor, expectedCash, meetingTotals, openMeeting } from '../../domain/ledger'
import { shownName } from '../../i18n/translate'
import { Action, Card, Stat, T, Title } from '../parts'
import { useApp } from '../store'
import { StartActions } from './Home'

const CIRCLE = {
  waiting: { look: 'bg-line text-navy', hi: 'बाकी', icon: null },
  pending: { look: 'bg-gold-soft text-ink ring-4 ring-gold animate-pulse', hi: 'पूछ रहे हैं', icon: Clock },
  recorded: { look: 'bg-ok text-white', hi: 'दर्ज', icon: Check },
  absent: { look: 'bg-card text-bad ring-2 ring-bad', hi: 'गैरहाज़िर', icon: UserX },
} as const

function MemberCircle({ member, meeting }: { member: Member; meeting: MeetingType }) {
  const { card, openPassbook, settings } = useApp()
  const shown = shownName({ hi: member.name, en: member.nameLatin }, settings.language ?? 'hi').text
  const entry = entryFor(meeting, member.id)
  const pending = card?.status === 'pending' && card.memberId === member.id
  const { look, hi, icon: Icon } = CIRCLE[pending ? 'pending' : !entry ? 'waiting' : entry.present ? 'recorded' : 'absent']
  return (
    <button
      type="button"
      onClick={() => openPassbook(member.id)}
      aria-label={`${shown}: ${hi}`}
      className="flex min-h-14 flex-col items-center text-xs leading-tight font-semibold"
    >
      <span className={`relative flex size-11 items-center justify-center rounded-full text-lg font-bold ${look}`}>
        {Icon ? <Icon aria-hidden className="size-6" /> : [...new Intl.Segmenter().segment(shown)][0]?.segment}
      </span>
      <span className="mt-0.5">{shown.split(' ')[0]}</span>
    </button>
  )
}

const CARD_STATUS = {
  pending: { look: 'border-gold bg-gold-soft', hi: 'हाँ का इंतज़ार', en: 'Waiting for yes', icon: Clock },
  saved: { look: 'border-ok bg-ok-soft', hi: 'दर्ज हो गया', en: 'Saved', icon: CircleCheck },
  removed: { look: 'border-bad bg-bad-soft', hi: 'हटा दिया', en: 'Removed', icon: Undo2 },
} as const

function EntryCard({ card }: { card: CardView }) {
  const { ledger } = useApp()
  const member = ledger.group.members.find((m) => m.id === card.memberId)
  if (!member) return null
  const { look, hi, en, icon: Icon } = CARD_STATUS[card.status]
  return (
    <section className={`rounded-2xl border-2 p-4 ${look}`}>
      <div className="flex items-start justify-between gap-2">
        <T name hi={member.name} en={member.nameLatin} className="text-2xl leading-tight font-bold" />
        <span className="flex items-center gap-1 text-right text-sm leading-tight font-semibold">
          <T hi={hi} en={en} />
          <Icon aria-hidden className="size-6 shrink-0" />
        </span>
      </div>
      {card.present ? (
        <div className="mt-2 grid grid-cols-2 gap-x-3">
          {(card.savings > 0 || (card.repayment === 0 && card.loanGiven === 0)) && (
            <Stat big hi="बचत" en="Savings" value={rupees(card.savings)} />
          )}
          {card.repayment > 0 && <Stat big hi="किस्त" en="Instalment" value={rupees(card.repayment)} />}
          {card.repayment > 0 && card.interest > 0 && (
            <Stat
              hi="ब्याज + मूलधन"
              en="Interest + principal"
              value={`${rupees(card.interest)} + ${rupees(card.repayment - card.interest)}`}
            />
          )}
          {card.loanGiven > 0 && <Stat big hi="नया कर्ज़" en="New loan" value={rupees(card.loanGiven)} />}
          {card.loanLeft > 0 && <Stat hi="कर्ज़ बाकी" en="Loan left" value={rupees(card.loanLeft)} />}
        </div>
      ) : (
        <p className="mt-2 flex items-center gap-2 text-2xl font-bold text-bad">
          <UserX aria-hidden className="size-7" /> <T hi="गैरहाज़िर" en="Absent" />
        </p>
      )}
    </section>
  )
}

function ClosePanel({ meeting }: { meeting: MeetingType }) {
  const { mode } = useApp().engine
  if (mode.kind !== 'closing') return null
  const totals = meetingTotals(meeting)
  const difference = mode.counted === null ? null : mode.counted - mode.expected
  return (
    <section className="rounded-2xl border-2 border-gold bg-gold-soft p-4">
      <Title hi="बैठक बंद करना" en="Closing the meeting" />
      <div className="grid grid-cols-3 gap-2">
        <Stat hi="बचत" en="Savings" value={rupees(totals.savings)} />
        <Stat hi="किस्त" en="Instalments" value={rupees(totals.repayment)} />
        <Stat hi="नया कर्ज़" en="New loans" value={rupees(totals.loanGiven)} />
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Stat big hi="होने चाहिए" en="Should be in the box" value={rupees(mode.expected)} />
        <Stat big hi="गिने गए" en="Counted" value={mode.counted === null ? '…' : rupees(mode.counted)} />
      </div>
      {difference !== null && difference !== 0 && (
        <p className="mt-1 flex items-center gap-2 text-xl font-bold text-bad">
          <TriangleAlert aria-hidden className="size-6" />
          <T
            hi={`${num(Math.abs(difference))} रुपये ${difference < 0 ? 'कम' : 'ज़्यादा'}`}
            en={`${rupees(Math.abs(difference))} ${difference < 0 ? 'short' : 'extra'}`}
          />
        </p>
      )}
    </section>
  )
}

function Transcript() {
  const { transcript } = useApp()
  const list = useRef<HTMLOListElement>(null)
  useEffect(() => {
    // Scrolls only this list: scrollIntoView would also drag the page away from the entry card.
    if (list.current) list.current.scrollTop = list.current.scrollHeight
  }, [transcript])
  if (transcript.length === 0) return null
  return (
    <ol ref={list} aria-label="बातचीत (conversation)" className="max-h-64 space-y-2 overflow-y-auto rounded-2xl border border-line bg-card p-3 text-base">
      {transcript.map((line, i) => (
        <li
          key={`${line.at}-${i}`}
          className={`w-fit max-w-[85%] rounded-2xl px-3 py-1.5 leading-snug ${
            line.who === 'member' ? 'ml-auto bg-navy text-white' : 'bg-bg text-ink'
          }`}
        >
          <T hi={line.hi} en={line.en} />
        </li>
      ))}
    </ol>
  )
}

export function Meeting() {
  const { ledger, card, engine, tap } = useApp()
  const meeting = openMeeting(ledger)
  if (!meeting) {
    return (
      <div className="space-y-4">
        <Card>
          <Title hi="अभी कोई बैठक नहीं चल रही" en="No meeting is open" />
          <p className="leading-snug">
            <T hi="माइक दबाकर बोलिए: बैठक शुरू करो" en="Tap the mic and say: baithak shuru karo" />
          </p>
        </Card>
        <StartActions />
        <Transcript />
      </div>
    )
  }
  const totals = meetingTotals(meeting)
  const closing = engine.mode.kind === 'closing'
  return (
    <div className="space-y-3">
      {closing ? <ClosePanel meeting={meeting} /> : card && <EntryCard card={card} />}
      <Card className="p-3">
        <Title hi={`बैठक ${meeting.number} · ${dateHi(meeting.date)}`} en={`Meeting ${meeting.number} · ${dateEn(meeting.date)}`} />
        <div className="grid grid-cols-4 gap-1">
          <Stat hi="बचत" en="Savings" value={rupees(totals.savings)} />
          <Stat hi="किस्त" en="Instal." value={rupees(totals.repayment)} />
          <Stat hi="कर्ज़" en="Loans" value={rupees(totals.loanGiven)} />
          <Stat hi="पेटी" en="Box" value={rupees(expectedCash(meeting))} />
        </div>
      </Card>
      <div className="grid grid-cols-6 gap-1">
        {ledger.group.members.map((m) => (
          <MemberCircle key={m.id} member={m} meeting={meeting} />
        ))}
      </div>
      <Transcript />
      {!closing && (
        <div className="grid grid-cols-2 gap-2">
          <Action hi="पिछला हटाओ" en="Undo last" icon={Undo2} onClick={() => tap('undo')} />
          <Action hi="बैठक बंद करो" en="Close meeting" icon={DoorClosed} onClick={() => tap('close')} />
        </div>
      )}
    </div>
  )
}
