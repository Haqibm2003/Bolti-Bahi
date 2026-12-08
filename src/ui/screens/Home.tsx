import { ChevronRight, CirclePlay, Landmark, MessageCircleQuestion, PlayCircle, UserPlus } from 'lucide-react'
import { dateEn, dateHi, rupees } from '../../domain/format'
import { isSampleGroup } from '../../domain/group'
import { closedMeetings, expectedCash, groupTotals, meetingTotals, memberBalance, openMeeting } from '../../domain/ledger'
import { Action, Card, Stat, T, Title } from '../parts'
import { useApp } from '../store'

export function StartActions() {
  const { tap, setView, runDemo, ledger, demoRunning } = useApp()
  const open = openMeeting(ledger)
  return (
    <div className="grid gap-2">
      {open ? (
        <Action hi="बैठक जारी रखें" en="Continue the meeting" tone="navy" icon={CirclePlay} onClick={() => setView('meeting')} />
      ) : (
        <Action hi="बैठक शुरू करो" en="Start the meeting" tone="navy" icon={CirclePlay} onClick={() => tap('start')} />
      )}
      <Action hi="डेमो बैठक देखें" en="Watch a demo meeting (no mic needed)" tone="gold" icon={PlayCircle} disabled={demoRunning} onClick={runDemo} />
    </div>
  )
}

function LastMeeting() {
  const { ledger } = useApp()
  const last = closedMeetings(ledger).at(-1)
  if (!last) return null
  const totals = meetingTotals(last)
  const difference = (last.countedCash ?? expectedCash(last)) - expectedCash(last)
  const size = ledger.group.members.length
  const verdict =
    difference === 0
      ? { hi: 'हिसाब मिला', en: 'Cash matched' }
      : { hi: `अंतर ${rupees(difference)}`, en: `Difference ${rupees(difference)}` }
  return (
    <Card>
      <Title hi={`पिछली बैठक · ${dateHi(last.date)}`} en={`Last meeting · ${dateEn(last.date)}`} />
      <div className="grid grid-cols-3 gap-2">
        <Stat hi="हाज़िर" en="Present" value={`${totals.present}/${size}`} />
        <Stat hi="बचत" en="Savings" value={rupees(totals.savings)} />
        <div className={`text-lg leading-tight font-bold ${difference === 0 ? 'text-ok' : 'text-bad'}`}>
          <T {...verdict} />
        </div>
      </div>
    </Card>
  )
}

/** The sample group is for trying the app; the way to a real group is right on top. */
function SampleNotice() {
  const { ledger, practice, editGroup } = useApp()
  if (practice || !isSampleGroup(ledger)) return null
  return (
    <Card className="space-y-2 border-2 border-gold bg-gold-soft">
      <p className="leading-snug font-semibold">
        <T
          hi="यह नमूना समूह है: बेझिझक आज़माइए। अपनी बही के लिए अपना समूह बनाइए।"
          en="This is a sample group to try things on. For your own books, set up your group."
        />
      </p>
      <Action hi="अपना समूह बनाएँ" en="Set up your group" icon={UserPlus} className="w-full" onClick={() => editGroup('new')} />
    </Card>
  )
}

/** Questions the books can answer aloud (पूछिए); a tap asks it in Hindi, as if spoken. */
const QUESTIONS: readonly { hi: string; en: string; open?: boolean }[] = [
  { hi: 'पेटी में कितने रुपये हैं?', en: 'How much is in the box?' },
  { hi: 'किसकी एंट्री बाकी है?', en: 'Who is still to record?', open: true },
  { hi: 'सबसे ज़्यादा कर्ज़ किसका है?', en: 'Who owes the most?' },
  { hi: 'कौन नहीं आया?', en: 'Who was absent?' },
  { hi: 'कुल बचत कितनी है?', en: 'What are our total savings?' },
  { hi: 'बैठक का हिसाब बताओ', en: "This meeting's totals" },
]

function AskBooks() {
  const { submitText, ledger } = useApp()
  const open = openMeeting(ledger) !== undefined
  return (
    <Card>
      <div className="flex items-center gap-2">
        <MessageCircleQuestion aria-hidden className="mb-2 size-6 text-navy" />
        <Title hi="पूछिए" en="Ask the books" />
      </div>
      <p className="mb-3 text-base text-muted">
        <T hi="माइक दबाकर अपना सवाल बोलिए, या नीचे से चुनिए।" en="Tap the mic and ask, or pick one below." />
      </p>
      <div className="flex flex-wrap gap-2">
        {QUESTIONS.filter((q) => open || !q.open).map((q) => (
          <button
            key={q.hi}
            type="button"
            onClick={() => submitText(q.hi)}
            className="min-h-12 rounded-full border-2 border-line bg-bg px-4 py-2 text-left text-base leading-tight font-semibold text-navy active:scale-[0.98]"
          >
            <T hi={q.hi} en={q.en} />
          </button>
        ))}
      </div>
    </Card>
  )
}

export function Home() {
  const { ledger, openPassbook } = useApp()
  const totals = groupTotals(ledger)
  return (
    <div className="space-y-4">
      <SampleNotice />
      <Card className="grid grid-cols-2 gap-x-3 gap-y-2">
        <Stat big hi="पेटी में" en="Cash in the box" value={rupees(totals.cash)} />
        <Stat big hi="कुल बचत" en="Total savings" value={rupees(totals.savings)} />
        <Stat hi="कर्ज़ बाकी" en="Loans outstanding" value={rupees(totals.loans)} />
        <Stat hi="सदस्य" en="Members" value={String(totals.members)} />
        {(totals.interestEarned > 0 || totals.interestDue > 0) && (
          <>
            <Stat hi="ब्याज की कमाई" en="Interest earned" value={rupees(totals.interestEarned)} />
            <Stat hi="ब्याज बाकी" en="Interest due" value={rupees(totals.interestDue)} />
          </>
        )}
      </Card>
      <StartActions />
      <AskBooks />
      <LastMeeting />
      <Card className="p-2">
        <div className="flex items-center gap-2 px-2 pt-2">
          <Landmark aria-hidden className="mb-2 size-6 text-gold" />
          <Title hi="सदस्यों का हिसाब" en="Members' accounts" />
        </div>
        <ul>
          {ledger.group.members.map((m) => {
            const { savings, loan, interestDue } = memberBalance(ledger, m.id)
            return (
              <li key={m.id} className="border-t border-line first:border-0">
                <button
                  type="button"
                  onClick={() => openPassbook(m.id)}
                  className="flex min-h-14 w-full items-center gap-2 px-2 py-2 text-left"
                >
                  <T name hi={m.name} en={m.nameLatin} className="flex-1 leading-tight font-bold" />
                  <span className="text-right text-base leading-tight tabular-nums">
                    <T hi={`बचत ${rupees(savings)}`} en="" />
                    <T hi={`कर्ज़ ${rupees(loan)}`} en="" className={`block ${loan > 0 ? 'text-gold' : 'text-muted'}`} />
                    {interestDue > 0 && <T hi={`ब्याज ${rupees(interestDue)} बाकी`} en="" className="block text-sm text-bad" />}
                  </span>
                  <ChevronRight aria-hidden className="size-5 text-muted" />
                </button>
              </li>
            )
          })}
        </ul>
      </Card>
    </div>
  )
}
