import { CircleCheck, CircleX, Printer, Share2, Volume2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { LedgerState, Member } from '../../contracts'
import { bankSummary } from '../../domain/bankSummary'
import { num, rupees, todayISO } from '../../domain/format'
import { cashBook, joinLines, linesToSay, loanLedger, minutes, savingsLedger, shareText } from '../../domain/reports'
import type { ReportLines } from '../../domain/reportParts'
import { Action, Card, Stat, T } from '../parts'
import { useApp } from '../store'
import { Table } from '../Table'

interface Report {
  lines: ReportLines
  body: ReactNode
}

const name = (m: Member) => <T hi={m.name} en={m.nameLatin} className="font-semibold" />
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
  const all = [...ledger.meetings].reverse().map((m) => ({ id: m.id, lines: minutes(ledger, m.id) }))
  return {
    lines: joinLines(...all.map((m) => m.lines)),
    body: all.map((m) => (
      <Card key={m.id} className="mb-3">
        <Lines lines={m.lines} />
      </Card>
    )),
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
  return {
    lines,
    body: (
      <Card>
        <Table
          head={[
            { hi: 'सदस्य', en: 'Member' },
            { hi: 'पुराना', en: 'Opening' },
            { hi: 'दिया', en: 'Given' },
            { hi: 'लौटा', en: 'Repaid' },
            { hi: 'बाकी', en: 'Left' },
          ]}
          rows={rows.map((r) => [name(r.member), num(r.opening), num(r.given), num(r.repaid), rupees(r.outstanding)])}
          foot={[TOTAL, num(totals.opening), num(totals.given), num(totals.repaid), rupees(totals.outstanding)]}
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

const TABS = [
  { id: 'minutes', hi: 'कार्यवाही', en: 'Minutes', build: minutesReport },
  { id: 'savings', hi: 'बचत', en: 'Savings', build: savingsReport },
  { id: 'loans', hi: 'कर्ज़', en: 'Loans', build: loanReport },
  { id: 'cash', hi: 'रोकड़', en: 'Cash', build: cashReport },
  { id: 'bank', hi: 'बैंक', en: 'Bank', build: bankReport },
] as const

export function Books() {
  const { ledger, speakLines } = useApp()
  const [tabId, setTabId] = useState<(typeof TABS)[number]['id']>('minutes')
  const [copied, setCopied] = useState(false)
  const tab = TABS.find((t) => t.id === tabId) ?? TABS[0]
  const { lines, body } = tab.build(ledger)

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
      <div role="tablist" aria-label="बही" className="no-print grid grid-cols-5 gap-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={t.id === tabId}
            onClick={() => setTabId(t.id)}
            className={`min-h-14 rounded-xl text-sm leading-tight font-bold ${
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
