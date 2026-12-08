/** Everything the voice can do, by touch: a member picker, a number pad and a full entry form. */
import { Delete } from 'lucide-react'
import { useState } from 'react'
import type { DraftKind, KeypadField, MemberId } from '../contracts'
import { num } from '../domain/format'
import { MAX_AMOUNT } from '../domain/ledger'
import { Action, T } from './parts'
import { useApp } from './store'

const FIELD_LABEL: Record<KeypadField, { hi: string; en: string }> = {
  member: { hi: 'किसका? नाम चुनिए', en: 'Whose? Choose a name' },
  savings: { hi: 'कितनी बचत?', en: 'How much savings?' },
  repayment: { hi: 'कितनी किस्त?', en: 'How much instalment?' },
  loan: { hi: 'कितना कर्ज़?', en: 'How much loan?' },
  cash: { hi: 'पेटी में कितने रुपये?', en: 'How much cash is in the box?' },
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0'] as const

export function MemberGrid({ selected, onPick }: { selected?: MemberId; onPick: (id: MemberId) => void }) {
  const { ledger } = useApp()
  return (
    <div className="grid grid-cols-3 gap-2">
      {ledger.group.members.map((m) => (
        <button
          key={m.id}
          type="button"
          aria-pressed={selected === m.id}
          onClick={() => onPick(m.id)}
          className={`min-h-14 rounded-xl border-2 px-1 py-1 leading-tight font-semibold ${
            selected === m.id ? 'border-gold bg-gold-soft' : 'border-line bg-card'
          }`}
        >
          <T name hi={m.name.split(' ')[0]} en={m.nameLatin.split(' ')[0]} />
        </button>
      ))}
    </div>
  )
}

/** Answers the engine's current question. */
export function Keypad({ field }: { field: KeypadField }) {
  const { keypadSubmit } = useApp()
  const [digits, setDigits] = useState('')
  const press = (key: string) =>
    setDigits((d) => {
      const next = (d + key).replace(/^0+(?=\d)/, '')
      return Number(next) > MAX_AMOUNT ? d : next
    })

  return (
    <div>
      <p className="mb-2 text-center text-lg leading-tight font-bold">
        <T {...FIELD_LABEL[field]} />
      </p>
      {field === 'member' ? (
        <MemberGrid onPick={(memberId) => keypadSubmit({ memberId })} />
      ) : (
        <>
          <output className="mb-2 block text-center text-[40px] leading-tight font-bold tabular-nums">
            ₹{digits ? num(Number(digits)) : '0'}
          </output>
          <div className="grid grid-cols-3 gap-2">
            {KEYS.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => press(key)}
                className="min-h-14 rounded-xl border-2 border-line bg-card text-2xl font-bold tabular-nums"
              >
                {key}
              </button>
            ))}
            <button
              type="button"
              aria-label="मिटाएँ (delete)"
              onClick={() => setDigits((d) => d.slice(0, -1))}
              className="flex min-h-14 items-center justify-center rounded-xl border-2 border-line bg-card"
            >
              <Delete aria-hidden className="size-7" />
            </button>
          </div>
          <Action
            hi="ठीक है"
            en="OK"
            tone="ok"
            className="mt-2 w-full"
            disabled={digits === ''}
            onClick={() => keypadSubmit({ amount: Number(digits) })}
          />
        </>
      )}
    </div>
  )
}

const KINDS: { kind: DraftKind; hi: string; en: string }[] = [
  { kind: 'entry', hi: 'बचत / किस्त', en: 'Savings / instalment' },
  { kind: 'loan', hi: 'नया कर्ज़', en: 'New loan' },
  { kind: 'absent', hi: 'गैरहाज़िर', en: 'Absent' },
]

function AmountField({ hi, en, value, onChange }: { hi: string; en: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block flex-1 font-semibold">
      <T hi={hi} en={en} />
      <input
        inputMode="numeric"
        value={value}
        placeholder="0"
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 7))}
        className="mt-1 min-h-14 w-full rounded-xl border-2 border-line bg-card px-3 text-2xl font-bold tabular-nums"
      />
    </label>
  )
}

/** A whole entry without speaking. It still goes through the same read-back and हाँ. */
export function EntryForm() {
  const { ledger, submitForm } = useApp()
  const [kind, setKind] = useState<DraftKind>('entry')
  const [memberId, setMemberId] = useState<MemberId>()
  const [savings, setSavings] = useState(String(ledger.group.usualSavings))
  const [repayment, setRepayment] = useState('')
  const [loan, setLoan] = useState('')
  const amount = (text: string) => (text === '' ? undefined : Number(text))
  const complete = memberId && (kind === 'absent' || (kind === 'loan' ? Number(loan) > 0 : savings !== '' || repayment !== ''))

  function submit() {
    if (kind === 'entry') submitForm({ kind, memberId, savings: amount(savings), repayment: amount(repayment) })
    else if (kind === 'loan') submitForm({ kind, memberId, loan: amount(loan) })
    else submitForm({ kind, memberId })
    setMemberId(undefined)
    setRepayment('')
    setLoan('')
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        {KINDS.map((k) => (
          <button
            key={k.kind}
            type="button"
            aria-pressed={kind === k.kind}
            onClick={() => setKind(k.kind)}
            className={`min-h-14 rounded-xl border-2 px-1 text-base leading-tight font-bold ${
              kind === k.kind ? 'border-navy bg-navy text-white' : 'border-line bg-card'
            }`}
          >
            <T hi={k.hi} en={k.en} />
          </button>
        ))}
      </div>
      <MemberGrid selected={memberId} onPick={setMemberId} />
      <div className="flex gap-2">
        {kind === 'entry' && <AmountField hi="बचत" en="Savings" value={savings} onChange={setSavings} />}
        {kind === 'entry' && <AmountField hi="किस्त" en="Instalment" value={repayment} onChange={setRepayment} />}
        {kind === 'loan' && <AmountField hi="कर्ज़" en="Loan" value={loan} onChange={setLoan} />}
      </div>
      <Action hi="आगे बढ़ें" en="Continue" tone="ok" className="w-full" disabled={!complete} onClick={submit} />
    </div>
  )
}
