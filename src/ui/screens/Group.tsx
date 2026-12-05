/**
 * Set up a new group, or change the open one: its details, what the paper books carried over, and
 * the members. Every name can be typed or said; nothing changes until सहेजें.
 */
import { Check, ChevronDown, CircleAlert, Lock, Mic, Plus, Square, Trash2 } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { GroupDraft, MemberDraft, Problem } from '../../contracts'
import { dateEn, dateHi, rupees, todayISO } from '../../domain/format'
import { canRemoveMember, draftOf, emptyDraft, latinOf, MAX_MEMBERS, openingLocked, sameName, splitNames } from '../../domain/group'
import { interestFor, isValidTerms } from '../../domain/loans'
import { Action, Card, T, Title } from '../parts'
import { useApp } from '../store'
import { voiceBlocked } from '../mic'

type Row = MemberDraft & { key: string }

let rowCount = 0
const keyed = (m: MemberDraft): Row => ({ ...m, key: `row-${++rowCount}` })
const blankRow = (): Row => keyed({ name: '', aliases: '', savings: 0, loan: 0 })

const INPUT =
  'min-h-14 w-full min-w-0 rounded-xl border-2 border-line bg-card px-3 text-lg scroll-mb-28 aria-[invalid=true]:border-bad'

/** "१,२००" or "1200" → 1200: Devanagari digits count, anything else is dropped. */
function amountOf(text: string): number {
  const digits = text.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966)).replace(/\D/g, '')
  return digits ? Number(digits) : 0
}

function FieldError({ id, problem }: { id: string; problem?: Problem }) {
  if (!problem) return null
  return (
    <p id={id} className="mt-1 flex items-start gap-1 leading-snug font-semibold text-bad">
      <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
      <T hi={problem.hi} en={problem.en} />
    </p>
  )
}

function Label({ htmlFor, hi, en }: { htmlFor: string; hi: string; en: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1 block leading-tight font-semibold">
      <T hi={hi} en={en} />
    </label>
  )
}

/** A rupee amount: the number keyboard on phones, blank instead of 0 where 0 is the usual answer. */
function AmountInput({ id, value, onChange, problem, blankZero = false }: {
  id: string
  value: number
  onChange: (value: number) => void
  problem?: Problem
  blankZero?: boolean
}) {
  return (
    <input
      id={id}
      inputMode="numeric"
      autoComplete="off"
      maxLength={8}
      placeholder={blankZero ? '0' : undefined}
      value={blankZero && value === 0 ? '' : String(value)}
      onChange={(e) => onChange(amountOf(e.target.value))}
      aria-invalid={problem ? true : undefined}
      aria-describedby={problem ? `${id}-error` : undefined}
      className={`${INPUT} tabular-nums`}
    />
  )
}

/** "१.५" or "1.5" → 1.5; blank → 0. Anything that is not a number is NaN, which the check reports. */
function rateOf(text: string): number {
  const plain = text.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966)).replace(/[%\s]/g, '')
  return plain === '' ? 0 : /^\d*\.?\d*$/.test(plain) ? Number(plain) : NaN
}

/** "₹10,000 के कर्ज़ पर: पहले महीने ब्याज ₹100, हर महीने मूलधन ₹834": the rules made concrete. */
function termsExample(t: GroupDraft['loanTerms']): { hi: string; en: string } {
  if (!isValidTerms(t)) return { hi: '', en: '' }
  const instalment = Math.ceil(10_000 / t.months)
  if (t.monthlyRate === 0) {
    return {
      hi: `कर्ज़ पर ब्याज नहीं। ₹10,000 के कर्ज़ पर हर महीने मूलधन ${rupees(instalment)}।`,
      en: `No interest on loans. On a ₹10,000 loan, ${rupees(instalment)} principal a month.`,
    }
  }
  const interest = interestFor(10_000, t, 30)
  return {
    hi: `₹10,000 के कर्ज़ पर: पहले महीने ब्याज ${rupees(interest)}, हर महीने मूलधन ${rupees(instalment)}। किस्त में पहले ब्याज कटता है, बाकी कर्ज़ में।`,
    en: `On a ₹10,000 loan: ${rupees(interest)} interest the first month, ${rupees(instalment)} principal a month. Each instalment pays interest first, the rest goes to the loan.`,
  }
}

/** Big radio tiles: one choice, all options visible. */
function Choice<V extends string>({ legend, name, value, options, onChange }: {
  legend: { hi: string; en: string }
  name: string
  value: V
  options: readonly { value: V; hi: string; en: string; note?: { hi: string; en: string } }[]
  onChange: (value: V) => void
}) {
  return (
    <fieldset>
      <legend className="mb-1 leading-tight font-semibold">
        <T {...legend} />
      </legend>
      <div className={`grid gap-2 ${options.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
        {options.map((o) => (
          <label
            key={o.value}
            className={`flex min-h-14 cursor-pointer flex-col justify-center rounded-xl border-2 px-2 py-1.5 leading-tight has-focus-visible:ring-2 has-focus-visible:ring-navy ${
              o.value === value ? 'border-navy bg-navy text-white' : 'border-line bg-card'
            }`}
          >
            <input type="radio" name={name} value={o.value} checked={o.value === value} onChange={() => onChange(o.value)} className="sr-only" />
            <T hi={o.hi} en={o.en} className="font-semibold" />
            {o.note && (
              <span className={`mt-0.5 block text-sm ${o.value === value ? 'text-white/80' : 'text-muted'}`}>
                <T {...o.note} />
              </span>
            )}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function Group() {
  const app = useApp()
  const { ledger, groupForm, saveGroup, setView, speakLines, dictate, micTap, voice } = app
  const isNew = groupForm === 'new'
  const locked = !isNew && openingLocked(ledger)
  const uid = useId()
  const [form, setForm] = useState(() => {
    const d: GroupDraft = isNew ? emptyDraft(todayISO()) : draftOf(ledger)
    return { ...d, members: d.members.map(keyed) }
  })
  const [rateText, setRateText] = useState(() => String(form.loanTerms.monthlyRate))
  const [problems, setProblems] = useState<Problem[]>([])
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [hearing, setHearing] = useState<string | null>(null)
  /** The element to focus once the next render is on screen: a new row, a field with a problem, the summary. */
  const focusNext = useRef<string | null>(null)
  const canSpeak = !voiceBlocked(app)

  useLayoutEffect(() => {
    if (!focusNext.current) return
    document.getElementById(focusNext.current)?.focus()
    focusNext.current = null
  })

  const problem = (field: string) => problems.find((p) => p.field === field)
  const fieldId = (field: string) => {
    const row = /^members\[(\d+)\]\.(name|amount)$/.exec(field)
    if (row) return `${uid}-m${row[1]}-${row[2] === 'name' ? 'name' : 'savings'}`
    return `${uid}-${field === 'members' ? 'add' : field}`
  }

  function set(patch: Partial<Omit<GroupDraft, 'members'>>, field: string) {
    setForm((f) => ({ ...f, ...patch }))
    setProblems((ps) => ps.filter((p) => p.field !== field))
  }

  function setRow(i: number, patch: Partial<MemberDraft>) {
    setForm((f) => ({ ...f, members: f.members.map((m, j) => (j === i ? { ...m, ...patch } : m)) }))
    setProblems((ps) => ps.filter((p) => !p.field.startsWith(`members[${i}]`)))
  }

  /** Rows move, so problems tied to a row number no longer fit. */
  function setRows(change: (rows: Row[]) => Row[]) {
    setForm((f) => ({ ...f, members: change(f.members) }))
    setProblems([])
  }

  /** New names fill an empty last row first; names already on the list are skipped. */
  function addNames(names: string[]) {
    setRows((rows) => {
      const fresh = names.filter((n, i) => !rows.some((r) => sameName(r.name, n)) && names.findIndex((o) => sameName(o, n)) === i)
      const kept = rows.at(-1)?.name.trim() === '' && fresh.length > 0 ? rows.slice(0, -1) : rows
      return [...kept, ...fresh.map((name) => keyed({ name, aliases: '', savings: 0, loan: 0 }))].slice(0, MAX_MEMBERS)
    })
  }

  function addRow() {
    setRows((rows) => [...rows, blankRow()])
    focusNext.current = fieldId(`members[${form.members.length}].name`)
  }

  /** Listens once; tapping again while listening stops it. */
  async function listenFor(target: string, apply: (heard: string) => void) {
    if (hearing) {
      micTap()
      return
    }
    setHearing(target)
    const heard = await dictate()
    setHearing(null)
    if (heard) apply(heard)
  }

  function focusProblem(field: string) {
    const row = /^members\[(\d+)\]\.amount$/.exec(field)
    if (!row) return document.getElementById(fieldId(field))?.focus()
    // An amount sits under "और जानकारी": open it, then focus once it is on screen.
    focusNext.current = fieldId(field)
    setExpanded((s) => new Set(s).add(form.members[Number(row[1])].key))
  }

  function save(event: FormEvent) {
    event.preventDefault()
    const draft: GroupDraft = {
      ...form,
      members: form.members.map(({ id, name, aliases, savings, loan }) => ({ id, name, aliases, savings, loan })),
    }
    const result = saveGroup(groupForm, draft)
    if (result.ok) {
      const name = draft.name.trim()
      speakLines([
        isNew
          ? { hi: `${name} तैयार है। बैठक शुरू करने के लिए बोलिए: बैठक शुरू करो।`, en: `${latinOf(name)} is ready. To begin, say: start the meeting.` }
          : { hi: 'बदलाव सहेज लिए।', en: 'Changes saved.' },
      ])
      return
    }
    setProblems(result.problems)
    focusNext.current = `${uid}-summary`
  }

  const mic = (target: string, label: { hi: string; en: string }, apply: (heard: string) => void): ReactNode =>
    canSpeak && (
      <button
        type="button"
        onClick={() => void listenFor(target, apply)}
        aria-label={hearing === target ? 'सुनना रोकें (stop listening)' : `बोलकर लिखें: ${label.hi} (say ${label.en})`}
        disabled={hearing !== null && hearing !== target}
        className={`flex size-14 shrink-0 items-center justify-center rounded-xl disabled:opacity-40 ${
          hearing === target ? 'animate-pulse bg-bad text-white' : 'border-2 border-line bg-card text-navy'
        }`}
      >
        {hearing === target ? <Square aria-hidden className="size-6" /> : <Mic aria-hidden className="size-6" />}
      </button>
    )

  const heardLive = (target: string) =>
    hearing === target && (
      <p role="status" className="mt-1 leading-snug text-muted">
        <T hi={`सुन रहे हैं… ${voice.interim}`} en="Listening…" />
      </p>
    )

  const named = form.members.filter((m) => m.name.trim()).length

  return (
    <form onSubmit={save} noValidate className="space-y-4">
      <Title
        hi={isNew ? 'अपना समूह बनाइए' : 'समूह और सदस्य'}
        en={isNew ? 'Set up your group' : 'Group and members'}
      />
      {isNew && (
        <p className="leading-snug text-muted">
          <T
            hi="कागज़ की बही से नाम और रकम एक बार भर दीजिए। आगे सब बोलकर होगा।"
            en="Copy the names and amounts from the paper books once. Everything after that is by voice."
          />
        </p>
      )}

      {problems.length > 0 && (
        <div id={`${uid}-summary`} tabIndex={-1} role="alert" aria-labelledby={`${uid}-problems`} className="rounded-2xl border-2 border-bad bg-bad-soft p-4">
          <h3 id={`${uid}-problems`} className="flex items-center gap-2 text-lg leading-tight font-bold text-bad">
            <CircleAlert aria-hidden className="size-6 shrink-0" />
            <T hi="सहेजने से पहले ये ठीक कीजिए" en="Fix these before saving" />
          </h3>
          <ul className="mt-2 space-y-1">
            {problems.map((p) => (
              <li key={`${p.field}:${p.en}`}>
                <button type="button" onClick={() => focusProblem(p.field)} className="min-h-11 text-left leading-snug font-semibold underline">
                  <T hi={p.hi} en={p.en} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Card className="space-y-3">
        <fieldset className="space-y-3">
          <legend className="mb-1 text-lg leading-tight font-bold text-navy">
            <T hi="समूह" en="Group" />
          </legend>
          <div>
            <Label htmlFor={fieldId('name')} hi="समूह का नाम" en="Group name" />
            <div className="flex gap-2">
              <input
                id={fieldId('name')}
                value={form.name}
                onChange={(e) => set({ name: e.target.value }, 'name')}
                autoComplete="off"
                placeholder="दुर्गा स्वयं सहायता समूह"
                aria-invalid={problem('name') ? true : undefined}
                aria-describedby={problem('name') ? `${fieldId('name')}-error` : undefined}
                className={INPUT}
              />
              {mic('name', { hi: 'समूह का नाम', en: 'the group name' }, (heard) => set({ name: heard }, 'name'))}
            </div>
            {heardLive('name')}
            <FieldError id={`${fieldId('name')}-error`} problem={problem('name')} />
          </div>
          <div>
            <Label htmlFor={fieldId('village')} hi="गाँव" en="Village" />
            <div className="flex gap-2">
              <input
                id={fieldId('village')}
                value={form.village}
                onChange={(e) => set({ village: e.target.value }, 'village')}
                autoComplete="off"
                className={INPUT}
              />
              {mic('village', { hi: 'गाँव', en: 'the village' }, (heard) => set({ village: heard }, 'village'))}
            </div>
            {heardLive('village')}
          </div>
          <div>
            <Label htmlFor={fieldId('usualSavings')} hi="हर बैठक की बचत (₹)" en="Usual savings per meeting (₹)" />
            <AmountInput
              id={fieldId('usualSavings')}
              value={form.usualSavings}
              onChange={(usualSavings) => set({ usualSavings }, 'usualSavings')}
              problem={problem('usualSavings')}
            />
            <FieldError id={`${fieldId('usualSavings')}-error`} problem={problem('usualSavings')} />
          </div>
        </fieldset>
      </Card>

      <Card className="space-y-4">
        <fieldset className="space-y-4">
          <legend className="mb-1 text-lg leading-tight font-bold text-navy">
            <T hi="बैठक और कर्ज़ के नियम" en="Meeting and loan rules" />
          </legend>
          <Choice
            legend={{ hi: 'बैठक कब होती है', en: 'How often the group meets' }}
            name={`${uid}-schedule`}
            value={form.schedule}
            options={[
              { value: 'weekly', hi: 'हर हफ़्ते', en: 'Weekly' },
              { value: 'fortnightly', hi: 'हर 15 दिन', en: 'Fortnightly' },
              { value: 'monthly', hi: 'हर महीने', en: 'Monthly' },
            ]}
            onChange={(schedule) => set({ schedule }, 'schedule')}
          />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor={fieldId('monthlyRate')} hi="ब्याज (% हर महीने)" en="Interest (% a month)" />
              <input
                id={fieldId('monthlyRate')}
                inputMode="decimal"
                autoComplete="off"
                maxLength={5}
                value={rateText}
                onChange={(e) => {
                  setRateText(e.target.value)
                  set({ loanTerms: { ...form.loanTerms, monthlyRate: rateOf(e.target.value) } }, 'monthlyRate')
                }}
                aria-invalid={problem('monthlyRate') ? true : undefined}
                aria-describedby={problem('monthlyRate') ? `${fieldId('monthlyRate')}-error` : `${fieldId('monthlyRate')}-hint`}
                className={`${INPUT} tabular-nums`}
              />
            </div>
            <div>
              <Label htmlFor={fieldId('loanMonths')} hi="कर्ज़ कितने महीने में" en="Repaid over (months)" />
              <AmountInput
                id={fieldId('loanMonths')}
                value={form.loanTerms.months}
                onChange={(months) => set({ loanTerms: { ...form.loanTerms, months } }, 'loanMonths')}
                problem={problem('loanMonths')}
              />
            </div>
          </div>
          <FieldError id={`${fieldId('monthlyRate')}-error`} problem={problem('monthlyRate')} />
          <FieldError id={`${fieldId('loanMonths')}-error`} problem={problem('loanMonths')} />
          {form.loanTerms.monthlyRate > 0 && (
            <Choice
              legend={{ hi: 'ब्याज किस पर', en: 'Interest is charged on' }}
              name={`${uid}-method`}
              value={form.loanTerms.method}
              options={[
                {
                  value: 'reducing',
                  hi: 'घटते कर्ज़ पर',
                  en: 'Reducing balance',
                  note: { hi: 'जितना बाकी, उतने पर', en: 'only what is still owed' },
                },
                { value: 'flat', hi: 'फ्लैट', en: 'Flat', note: { hi: 'पूरे दिए कर्ज़ पर', en: 'the full amount lent' } },
              ]}
              onChange={(method) => set({ loanTerms: { ...form.loanTerms, method } }, 'method')}
            />
          )}
          <p id={`${fieldId('monthlyRate')}-hint`} className="leading-snug text-muted">
            <T {...termsExample(form.loanTerms)} />
          </p>
          {!isNew && ledger.meetings.length > 0 && (
            <p className="flex items-start gap-2 leading-snug">
              <Lock aria-hidden className="mt-0.5 size-5 shrink-0 text-muted" />
              <T
                hi="नए नियम अगली बैठक से लागू होंगे; पिछली बैठकों का हिसाब नहीं बदलेगा।"
                en="New rules apply from the next meeting; past meetings keep theirs."
              />
            </p>
          )}
        </fieldset>
      </Card>

      <Card className="space-y-3">
        <fieldset className="space-y-3">
          <legend className="mb-1 text-lg leading-tight font-bold text-navy">
            <T hi="कागज़ की बही से" en="From the paper books" />
          </legend>
          {locked ? (
            <div className="flex items-start gap-2 leading-snug">
              <Lock aria-hidden className="mt-0.5 size-5 shrink-0 text-muted" />
              <p>
                <T
                  hi={`${dateHi(form.openingDate)} को पेटी में ${rupees(form.openingCash)}। पहली बैठक हो चुकी है, इसलिए यह रकम अब नहीं बदलती।`}
                  en={`${rupees(form.openingCash)} in the box on ${dateEn(form.openingDate)}. Fixed once the first meeting is held.`}
                />
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor={fieldId('openingDate')} hi="ऐप में किस दिन से" en="Starting date" />
                <input
                  id={fieldId('openingDate')}
                  type="date"
                  value={form.openingDate}
                  max={todayISO()}
                  onChange={(e) => e.target.value && set({ openingDate: e.target.value }, 'openingDate')}
                  className={INPUT}
                />
              </div>
              <div>
                <Label htmlFor={fieldId('openingCash')} hi="उस दिन पेटी में (₹)" en="Cash in the box (₹)" />
                <AmountInput
                  id={fieldId('openingCash')}
                  value={form.openingCash}
                  onChange={(openingCash) => set({ openingCash }, 'openingCash')}
                  problem={problem('openingCash')}
                  blankZero
                />
                <FieldError id={`${fieldId('openingCash')}-error`} problem={problem('openingCash')} />
              </div>
            </div>
          )}
        </fieldset>
      </Card>

      <Card className="space-y-3">
        <fieldset>
          <legend className="mb-1 text-lg leading-tight font-bold text-navy">
            <T hi={`सदस्य (${named})`} en={`Members (${named})`} />
          </legend>
          <FieldError id={`${fieldId('members')}-error`} problem={problem('members')} />
          <ol className="space-y-3">
            {form.members.map((m, i) => {
              const nameId = fieldId(`members[${i}].name`)
              const amountId = fieldId(`members[${i}].amount`)
              const nameProblem = problem(`members[${i}].name`)
              const amountProblem = problem(`members[${i}].amount`)
              const removable = !m.id || isNew || canRemoveMember(ledger, m.id)
              const open = expanded.has(m.key)
              const carried = m.savings > 0 || m.loan > 0
              return (
                <li key={m.key} className="border-t border-line pt-3 first:border-0 first:pt-0">
                  <Label htmlFor={nameId} hi={`सदस्य ${i + 1} का नाम`} en={`Member ${i + 1}: name`} />
                  <div className="flex gap-2">
                    <input
                      id={nameId}
                      value={m.name}
                      onChange={(e) => setRow(i, { name: e.target.value })}
                      autoComplete="off"
                      aria-invalid={nameProblem ? true : undefined}
                      aria-describedby={nameProblem ? `${nameId}-error` : undefined}
                      className={INPUT}
                    />
                    {mic(m.key, { hi: `सदस्य ${i + 1} का नाम`, en: `member ${i + 1}'s name` }, (heard) => setRow(i, { name: heard }))}
                    {removable ? (
                      <button
                        type="button"
                        onClick={() => setRows((rows) => (rows.length > 1 ? rows.filter((r) => r.key !== m.key) : [blankRow()]))}
                        aria-label={`हटाएँ: ${m.name || `सदस्य ${i + 1}`} (remove)`}
                        className="flex size-14 shrink-0 items-center justify-center rounded-xl border-2 border-line bg-card text-bad"
                      >
                        <Trash2 aria-hidden className="size-6" />
                      </button>
                    ) : (
                      <span
                        role="img"
                        aria-label={`${m.name}: हिसाब है, हटा नहीं सकते (has records, cannot be removed)`}
                        className="flex size-14 shrink-0 items-center justify-center text-muted"
                      >
                        <Lock aria-hidden className="size-5" />
                      </span>
                    )}
                  </div>
                  {heardLive(m.key)}
                  <FieldError id={`${nameId}-error`} problem={nameProblem} />
                  <div className="mt-1 flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm text-muted">
                      <span lang="en">{m.name.trim() && latinOf(m.name)}</span>
                      {carried && !open && ` · बचत ${rupees(m.savings)} · कर्ज़ ${rupees(m.loan)}`}
                    </span>
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => setExpanded((s) => (s.has(m.key) ? new Set([...s].filter((k) => k !== m.key)) : new Set(s).add(m.key)))}
                      className="flex min-h-11 items-center gap-1 px-1 text-base font-semibold text-navy"
                    >
                      <T hi="और जानकारी" en="More" />
                      <ChevronDown aria-hidden className={`size-5 transition-transform ${open ? 'rotate-180' : ''}`} />
                    </button>
                  </div>
                  {open && (
                    <div className="mt-2 space-y-3 rounded-xl bg-bg p-3">
                      <div>
                        <Label htmlFor={`${nameId}-aliases`} hi="दूसरे नाम, जिनसे बुलाते हैं" en="Other names she is called (comma between)" />
                        <input
                          id={`${nameId}-aliases`}
                          value={m.aliases}
                          onChange={(e) => setRow(i, { aliases: e.target.value })}
                          autoComplete="off"
                          placeholder="मुन्नी, Sunita"
                          className={INPUT}
                        />
                      </div>
                      {locked && m.id ? (
                        <p className="flex items-start gap-2 leading-snug text-muted">
                          <Lock aria-hidden className="mt-0.5 size-5 shrink-0" />
                          <T
                            hi={`कागज़ से: बचत ${rupees(m.savings)}, कर्ज़ ${rupees(m.loan)}`}
                            en={`From paper: savings ${rupees(m.savings)}, loan ${rupees(m.loan)}`}
                          />
                        </p>
                      ) : locked ? (
                        <p className="leading-snug text-muted">
                          <T hi="नई सदस्य शून्य से शुरू करती हैं।" en="A new member starts at zero." />
                        </p>
                      ) : (
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <Label htmlFor={amountId} hi="बचत अब तक (₹)" en="Savings so far (₹)" />
                            <AmountInput id={amountId} value={m.savings} onChange={(savings) => setRow(i, { savings })} problem={amountProblem} blankZero />
                          </div>
                          <div>
                            <Label htmlFor={`${nameId}-loan`} hi="कर्ज़ बाकी (₹)" en="Loan left (₹)" />
                            <AmountInput id={`${nameId}-loan`} value={m.loan} onChange={(loan) => setRow(i, { loan })} blankZero />
                          </div>
                        </div>
                      )}
                      <FieldError id={`${amountId}-error`} problem={amountProblem} />
                    </div>
                  )}
                </li>
              )
            })}
          </ol>
        </fieldset>
        <div className="grid gap-2">
          <Action
            id={fieldId('members')}
            hi="सदस्य जोड़ें"
            en="Add a member"
            icon={Plus}
            disabled={form.members.length >= MAX_MEMBERS}
            onClick={addRow}
          />
          {canSpeak && (
            <Action
              hi={hearing === 'names' ? 'सुनना रोकें' : 'बोलकर नाम जोड़ें'}
              en={hearing === 'names' ? 'Stop listening' : 'Say names: "Sunita, Kavita and Geeta"'}
              icon={hearing === 'names' ? Square : Mic}
              tone={hearing === 'names' ? 'bad' : 'gold'}
              disabled={hearing !== null && hearing !== 'names'}
              onClick={() => void listenFor('names', (heard) => addNames(splitNames(heard)))}
            />
          )}
          {heardLive('names')}
        </div>
      </Card>

      <div className="sticky bottom-0 -mx-4 -mb-4 grid grid-cols-[1fr_2fr] gap-2 border-t border-line bg-bg px-4 py-3">
        <Action hi="रद्द" en="Cancel" onClick={() => setView('home')} />
        <Action type="submit" tone="navy" hi="सहेजें" en={isNew ? 'Save and open' : 'Save'} icon={Check} />
      </div>
    </form>
  )
}

/** A fresh form whenever the screen switches between a new group and the open one. */
export function GroupScreen() {
  const { groupForm, ledger } = useApp()
  return <Group key={`${groupForm}:${ledger.group.id}`} />
}
