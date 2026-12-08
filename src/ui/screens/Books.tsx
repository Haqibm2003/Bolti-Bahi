import { CircleCheck, CircleX, FileSpreadsheet, Printer, Share2, ShieldAlert, ShieldCheck, Volume2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { LedgerState, Member } from '../../contracts'
import { bankSummary } from '../../domain/bankSummary'
import { monthEn, monthHi, num, rupees, todayISO } from '../../domain/format'
import { cashBook, joinLines, linesToSay, loanLedger, minutes, savingsLedger, shareText } from '../../domain/reports'
import { grading, gradingMonths, latestGradedMonth } from '../../domain/grading'
import { termsText } from '../../domain/loans'
import { lokosFileName, lokosSheet } from '../../domain/lokos'
import { checkSeals, sealSummary } from '../../domain/seal'
import { say, toLines, type ReportLines } from '../../domain/reportParts'
import { downloadText } from '../files'
import { Action, Card, Stat, T } from '../parts'
import { useApp } from '../store'
import { BAND_TONE } from '../tones'
import { Table } from '../Table'

interface Report {
  lines: ReportLines
  body: ReactNode
}

const name = (m: Member) => <T name hi={m.name} en={m.nameLatin} className="font-semibold" />
const TOTAL = <T key="total" hi="कुल" en="Total" />

function Lines({ lines }: { lines: ReportLines }) {
  return (
    <div className="space-y-1.5">
      {linesToSay(lines).map((line, i) => (
        <p key={i} className={i === 0 ? 'text-lg font-bold text-navy' : 'leading-snug'}>
          <T {...line} />
        </p>
      ))}
    </div>
  )
}

function minutesReport(ledger: LedgerState): Report {
  const seals = checkSeals(ledger)
  const all = [...ledger.meetings].reverse().map((m) => ({ id: m.id, lines: minutes(ledger, m.id, seals) }))
  const Icon = seals.ok ? ShieldCheck : ShieldAlert
  return {
    lines: joinLines(...all.map((m) => m.lines)),
    body: (
      <>
        <p
          role={seals.ok ? undefined : 'alert'}
          className={`mb-3 flex items-start gap-2 rounded-2xl px-3 py-2 leading-snug font-semibold ${seals.ok ? 'bg-ok-soft text-ok' : 'bg-bad-soft text-bad'}`}
        >
          <Icon aria-hidden className="mt-0.5 size-6 shrink-0" />
          <T {...sealSummary(seals)} />
        </p>
        {all.map((m) => (
          <Card key={m.id} className={`mb-3 ${seals.states.get(m.id) === 'broken' ? 'border-2 border-bad' : ''}`}>
            <Lines lines={m.lines} />
          </Card>
        ))}
      </>
    ),
  }
}

function savingsReport(ledger: LedgerState): Report {
  const { rows, totals, lines } = savingsLedger(ledger)
  const saved = (total: number, opening: number) => rupees(total - opening)
  return {
    lines,
    body: (
      <Card>
        <Table
          head={[
            { hi: 'सदस्य', en: 'Member' },
            { hi: 'पुरानी बही', en: 'Opening' },
            { hi: 'बैठकों में', en: 'In meetings' },
            { hi: 'कुल', en: 'Total' },
          ]}
          rows={rows.map((r) => [name(r.member), rupees(r.opening), saved(r.total, r.opening), rupees(r.total)])}
          foot={[TOTAL, rupees(totals.opening), saved(totals.total, totals.opening), rupees(totals.total)]}
        />
      </Card>
    ),
  }
}

function loanReport(ledger: LedgerState): Report {
  const { rows, totals, lines } = loanLedger(ledger)
  const terms = termsText(ledger.group.loanTerms)
  return {
    lines,
    body: (
      <Card>
        <p className="mb-2 leading-snug text-muted">
          <T {...terms} />
        </p>
        <Table
          head={[
            { hi: 'सदस्य', en: 'Member' },
            { hi: 'पुराना', en: 'Opening' },
            { hi: 'दिया', en: 'Given' },
            { hi: 'लौटा', en: 'Repaid' },
            { hi: 'ब्याज', en: 'Interest' },
            { hi: 'बाकी', en: 'Left' },
          ]}
          rows={rows.map((r) => [
            name(r.member),
            num(r.opening),
            num(r.given),
            num(r.repaid - r.interestPaid),
            num(r.interestPaid),
            r.interestDue > 0 ? (
              <span key="left">
                {rupees(r.outstanding)}
                <span className="block text-sm text-bad">
                  <T hi={`+ ब्याज ${rupees(r.interestDue)}`} en={`+ interest ${rupees(r.interestDue)}`} />
                </span>
              </span>
            ) : (
              rupees(r.outstanding)
            ),
          ])}
          foot={[
            TOTAL,
            num(totals.opening),
            num(totals.given),
            num(totals.repaid - totals.interestPaid),
            num(totals.interestPaid),
            rupees(totals.outstanding),
          ]}
        />
      </Card>
    ),
  }
}

function cashReport(ledger: LedgerState): Report {
  const { rows, lines, cashInBox } = cashBook(ledger)
  return {
    lines,
    body: (
      <Card>
        <Table
          head={[
            { hi: 'बैठक', en: 'Meeting' },
            { hi: 'शुरू', en: 'Opening' },
            { hi: 'आया', en: 'In' },
            { hi: 'गया', en: 'Out' },
            { hi: 'गिना', en: 'Counted' },
          ]}
          rows={rows.map((r) => [
            r.meeting.number,
            num(r.opening),
            num(r.cashIn),
            num(r.cashOut),
            r.counted === null ? '…' : `${num(r.counted)}${r.difference ? ` (${num(r.difference)})` : ''}`,
          ])}
        />
        <div className="mt-3">
          <Stat big hi="अभी पेटी में" en="In the box now" value={rupees(cashInBox)} />
        </div>
      </Card>
    ),
  }
}

function bankReport(ledger: LedgerState): Report {
  const summary = bankSummary(ledger, todayISO())
  return {
    lines: summary.lines,
    body: (
      <>
        <Card className="mb-3">
          <p className="mb-2 text-lg leading-tight font-bold text-navy">
            <T
              hi={`पंचसूत्र: ${summary.passed}/${summary.checks.length}`}
              en={`The five habits banks check: ${summary.passed} of ${summary.checks.length}`}
            />
          </p>
          <ul className="space-y-3">
            {summary.checks.map((check) => {
              const Icon = check.ok ? CircleCheck : CircleX
              return (
                <li key={check.id} className="flex gap-2 leading-snug">
                  <Icon aria-label={check.ok ? 'हाँ' : 'नहीं'} className={`size-7 shrink-0 ${check.ok ? 'text-ok' : 'text-bad'}`} />
                  <div>
                    <T {...check.title} className="font-bold" />
                    <p className="text-base text-muted">
                      <T {...check.reason} />
                    </p>
                  </div>
                </li>
              )
            })}
          </ul>
        </Card>
        <Card>
          <Lines lines={summary.lines} />
        </Card>
      </>
    ),
  }
}

interface MonthChoice {
  month: string | null
  setMonth: (month: string) => void
}

/** The state's monthly grading sheet, filled from the books. */
function gradingReport(ledger: LedgerState, { month, setMonth }: MonthChoice): Report {
  const months = gradingMonths(ledger)
  const chosen = month && months.includes(month) ? month : latestGradedMonth(ledger)
  if (!chosen) {
    const none = say('अभी कोई बैठक नहीं हुई। पहली बैठक के बाद ग्रेडिंग बनेगी।', 'No meetings yet. Grading starts after the first meeting.')
    return { lines: toLines([none]), body: <Card><T {...none} /></Card> }
  }
  const sheet = grading(ledger, chosen)
  return {
    lines: sheet.lines,
    body: (
      <>
        <Card className="mb-3">
          <label htmlFor="grading-month" className="mb-1 block font-semibold">
            <T hi="महीना" en="Month" />
          </label>
          <select
            id="grading-month"
            value={chosen}
            onChange={(e) => setMonth(e.target.value)}
            className="no-print mb-3 min-h-12 w-full rounded-xl border-2 border-line bg-card px-3 text-lg"
          >
            {months.map((m) => (
              <option key={m} value={m}>
                {monthHi(m)} · {monthEn(m)}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-4">
            <span
              className={`flex size-20 shrink-0 items-center justify-center rounded-full text-3xl font-bold ${BAND_TONE[sheet.band]}`}
              aria-hidden
            >
              {sheet.band}
            </span>
            <div className="leading-tight">
              <p className="text-2xl font-bold text-navy">
                <T hi={`ग्रेड ${sheet.band}: ${sheet.bandLabel.hi}`} en={`Grade ${sheet.band}: ${sheet.bandLabel.en}`} />
              </p>
              <p className="mt-1 text-lg">
                <T hi={`कुल अंक ${sheet.total}/100`} en={`${sheet.total} of 100 marks`} />
              </p>
            </div>
          </div>
        </Card>
        <Card className="mb-3">
          <Table
            head={[
              { hi: 'सूचक', en: 'Indicator' },
              { hi: 'अंक', en: 'Marks' },
            ]}
            rows={sheet.rows.map((r) => [
              <span key="what" className="block leading-snug">
                <T hi={`${r.no}. ${r.title.hi}`} en={`${r.no}. ${r.title.en}`} className="font-semibold" />
                <span className="block text-sm text-muted">
                  <T {...r.basis} />
                </span>
              </span>,
              `${r.marks}/${r.max}`,
            ])}
            foot={[TOTAL, `${sheet.total}/100`]}
          />
        </Card>
        <div className="space-y-1 text-base leading-snug text-muted">
          <p>
            <T
              hi="राज्य (DAY-NRLM) के मासिक ग्रेडिंग प्रारूप पर, बैठकों में दर्ज हिसाब से अपने आप बनी।"
              en="In the state's (DAY-NRLM) monthly grading format, filled in from the meetings' own records."
            />
          </p>
          {sheet.notes.map((n, i) => (
            <p key={i}>
              <T {...n} />
            </p>
          ))}
        </div>
        <Action
          hi="LokOS के लिए शीट (CSV)"
          en="Entry sheet for LokOS (CSV)"
          icon={FileSpreadsheet}
          className="no-print mt-3 w-full"
          onClick={() => downloadText(lokosSheet([ledger], chosen).csv, lokosFileName(chosen, [ledger]), 'text/csv')}
        />
      </>
    ),
  }
}

const TABS = [
  { id: 'minutes', hi: 'कार्यवाही', en: 'Minutes', build: minutesReport },
  { id: 'savings', hi: 'बचत', en: 'Savings', build: savingsReport },
  { id: 'loans', hi: 'कर्ज़', en: 'Loans', build: loanReport },
  { id: 'cash', hi: 'रोकड़', en: 'Cash', build: cashReport },
  { id: 'bank', hi: 'बैंक', en: 'Bank', build: bankReport },
  { id: 'grading', hi: 'ग्रेडिंग', en: 'Grading', build: gradingReport },
] as const

export function Books() {
  const { ledger, speakLines } = useApp()
  const [tabId, setTabId] = useState<(typeof TABS)[number]['id']>('minutes')
  const [month, setMonth] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const tab = TABS.find((t) => t.id === tabId) ?? TABS[0]
  const { lines, body } = tab.build(ledger, { month, setMonth })

  async function share() {
    const text = shareText(lines)
    try {
      if (navigator.share) {
        await navigator.share({ title: tab.hi, text })
      } else {
        await navigator.clipboard.writeText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 2500)
      }
    } catch {
      // The person closed the share sheet, or the browser refused; the report is still on screen.
    }
  }

  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="बही" className="no-print grid grid-cols-3 gap-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={t.id === tabId}
            onClick={() => setTabId(t.id)}
            className={`min-h-12 rounded-xl text-sm leading-tight font-bold ${
              t.id === tabId ? 'bg-navy text-white' : 'border border-line bg-card'
            }`}
          >
            <T hi={t.hi} en={t.en} />
          </button>
        ))}
      </div>
      <div className="no-print grid grid-cols-3 gap-2">
        <Action hi="सुनाओ" en="Read aloud" icon={Volume2} onClick={() => speakLines(linesToSay(lines))} />
        <Action hi={copied ? 'कॉपी हुआ' : 'भेजें'} en={copied ? 'Copied' : 'Share'} icon={Share2} onClick={() => void share()} />
        <Action hi="छापें" en="Print" icon={Printer} onClick={() => window.print()} />
      </div>
      <div role="tabpanel" aria-label={tab.hi}>
        {body}
      </div>
    </div>
  )
}
