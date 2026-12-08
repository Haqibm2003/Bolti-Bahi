import { ArrowLeft, Volume2 } from 'lucide-react'
import { dateEn, dateHi, rupees } from '../../domain/format'
import { openMeeting } from '../../domain/ledger'
import { passbook } from '../../domain/passbook'
import { Action, Card, Stat, T, Title } from '../parts'
import { useApp } from '../store'
import { Table } from '../Table'

export function Passbook() {
  const { ledger, passbookMemberId, speakLines, setView } = useApp()
  const book = passbookMemberId ? passbook(ledger, passbookMemberId) : null
  const back = openMeeting(ledger) ? 'meeting' : 'home'
  return (
    <div className="space-y-4">
      <Action hi="वापस" en="Back" icon={ArrowLeft} onClick={() => setView(back)} />
      {book && (
        <>
          <Card>
            <T name hi={book.member.name} en={book.member.nameLatin} className="text-3xl leading-tight font-bold text-navy" />
            <div className="my-3 grid grid-cols-2 gap-3">
              <Stat big hi="कुल बचत" en="Total savings" value={rupees(book.savings)} />
              <Stat big hi="कर्ज़ बाकी" en="Loan left" value={rupees(book.loan)} />
              {book.interestDue > 0 && <Stat hi="ब्याज बाकी" en="Interest due" value={rupees(book.interestDue)} />}
            </div>
            <Action hi="सुनाओ" en="Read it aloud" tone="navy" icon={Volume2} className="w-full" onClick={() => speakLines(book.say)} />
          </Card>
          <Card>
            <Title hi="पिछली एंट्रियाँ" en="Recent entries" />
            <Table
              head={[
                { hi: 'तारीख', en: 'Date' },
                { hi: 'बचत', en: 'Savings' },
                { hi: 'किस्त', en: 'Instal.' },
                { hi: 'नया कर्ज़', en: 'New loan' },
              ]}
              rows={book.entries.map((e) => [
                <T key="date" hi={dateHi(e.meeting.date)} en={e.present ? dateEn(e.meeting.date) : 'Absent'} />,
                e.present ? rupees(e.savings) : 'गैरहाज़िर',
                e.interest > 0 ? (
                  <span key="paid">
                    {rupees(e.repayment)}
                    <span className="block text-sm text-muted">
                      <T hi={`ब्याज ${rupees(e.interest)}`} en={`interest ${rupees(e.interest)}`} />
                    </span>
                  </span>
                ) : (
                  rupees(e.repayment)
                ),
                rupees(e.loanGiven),
              ])}
            />
          </Card>
        </>
      )}
    </div>
  )
}
