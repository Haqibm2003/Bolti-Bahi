/**
 * The CRP's dashboard: every group on this phone for one month, the ones needing a visit first.
 * Bookkeepers send their books on WhatsApp; the CRP adds them here. Practice groups show how it
 * works before any group has sent anything.
 */
import { CircleAlert, ClipboardList, FileSpreadsheet, FolderInput, Share2, ShieldAlert, TriangleAlert, Users } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import type { BackupResult, LedgerState } from '../../contracts'
import { dateEn, dateHi, monthEn, monthHi, rupees, todayISO } from '../../domain/format'
import { federation, federationMonth, type GroupHealth } from '../../domain/federation'
import { gradingMonths } from '../../domain/grading'
import { lokosFileName, lokosSheet } from '../../domain/lokos'
import { shareText as reportText } from '../../domain/reports'
import { SAMPLE_AS_OF, sampleGroups } from '../../domain/sampleGroups'
import { downloadText, readFiles, shareText } from '../files'
import { Action, Card, Stat, T, Title } from '../parts'
import { useApp } from '../store'
import { BAND_TONE } from '../tones'

/** A small labelled amount, three to a row on a phone. */
function Figure({ hi, en, value, bad = false }: { hi: string; en: string; value: number; bad?: boolean }) {
  return (
    <span className="block min-w-0">
      <span className="block text-sm leading-tight font-medium text-muted">
        <T hi={hi} en={en} />
      </span>
      <span className={`block text-lg font-bold tabular-nums ${bad ? 'text-bad' : 'text-navy'}`}>{rupees(value)}</span>
    </span>
  )
}

function GroupCard({ g, onOpen }: { g: GroupHealth; onOpen?: () => void }) {
  const when = g.lastMeeting
    ? { hi: `पिछली बैठक ${dateHi(g.lastMeeting)}`, en: `Last meeting ${dateEn(g.lastMeeting)}` }
    : { hi: 'अभी कोई बैठक नहीं', en: 'No meetings yet' }
  const body = (
    <>
      <span className="flex items-center gap-3">
        <span
          aria-hidden
          className={`flex size-14 shrink-0 items-center justify-center rounded-full text-xl font-bold ${BAND_TONE[g.grading.band]}`}
        >
          {g.grading.band}
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <T name hi={g.name.hi} en={g.name.en} className="block text-lg font-bold text-navy" />
          <span className="mt-0.5 block text-base text-muted">
            <T hi={`${g.village.hi} · ${g.members} सदस्य · ${when.hi}`} en={`${g.village.en} · ${g.members} members · ${when.en}`} />
          </span>
        </span>
        <span className="shrink-0 text-right text-base leading-tight font-bold text-navy tabular-nums">
          {g.grading.total}
          <span className="block text-sm font-medium text-muted">/100</span>
        </span>
      </span>
      <span className="mt-3 grid grid-cols-3 gap-2">
        <Figure hi="बचत" en="Savings" value={g.savings} />
        <Figure hi="कर्ज़ बाहर" en="Loans out" value={g.loans} />
        <Figure hi="बकाया" en="Overdue" value={g.overdue} bad={g.overdue > 0} />
      </span>
      {g.alerts.length > 0 ? (
        <ul className="mt-3 space-y-1">
          {g.alerts.map((a, i) => {
            const Icon = a.level === 'bad' ? (a.text.en.startsWith('Seal') ? ShieldAlert : CircleAlert) : TriangleAlert
            return (
              <li key={i} className={`flex items-start gap-2 leading-snug font-semibold ${a.level === 'bad' ? 'text-bad' : 'text-gold'}`}>
                <Icon aria-hidden className="mt-0.5 size-5 shrink-0" />
                <T {...a.text} />
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="mt-3 font-semibold text-ok">
          <T hi="सब ठीक" en="All in order" />
        </p>
      )}
    </>
  )
  const border = g.alerts.some((a) => a.level === 'bad') ? 'border-2 border-bad' : 'border border-line'
  return onOpen ? (
    <button type="button" onClick={onOpen} className={`block w-full rounded-2xl bg-card p-4 text-left ${border}`}>
      {body}
    </button>
  ) : (
    <section className={`rounded-2xl bg-card p-4 ${border}`}>{body}</section>
  )
}

function Results({ results }: { results: BackupResult[] }) {
  return (
    <ul role="status" className="space-y-2">
      {results.map((r, i) => (
        <li key={i} className={`rounded-xl px-3 py-2 leading-snug ${r.taken ? 'bg-ok-soft' : 'bg-bad-soft'}`}>
          <span className="block font-bold">{r.group ? <T hi={r.group.hi} en={r.group.en} /> : r.file}</span>
          <span className={r.taken ? 'text-ok' : 'text-bad'}>
            <T {...r.message} />
          </span>
        </li>
      ))}
    </ul>
  )
}

export function Federation() {
  const { allBooks, collectBackups, openGroup } = useApp()
  const [practice, setPractice] = useState(false)
  const [month, setMonth] = useState<string | null>(null)
  const [results, setResults] = useState<BackupResult[] | null>(null)
  const [note, setNote] = useState<{ hi: string; en: string } | null>(null)
  const files = useRef<HTMLInputElement>(null)

  const real = allBooks()
  const samples = useMemo(() => sampleGroups(), [])
  const books: LedgerState[] = practice ? samples : real
  const today = practice ? SAMPLE_AS_OF : todayISO()
  const months = [...new Set(books.flatMap(gradingMonths))].sort().reverse()
  const chosen = (month && months.includes(month) ? month : federationMonth(books)) ?? today.slice(0, 7)
  const view = federation(books, chosen, today)
  const { totals, bands } = view

  async function add(list: FileList | null) {
    const chosenFiles = await readFiles(list)
    if (files.current) files.current.value = ''
    if (chosenFiles.length === 0) return
    setPractice(false)
    setResults(collectBackups(chosenFiles))
  }

  async function share() {
    const sent = await shareText(reportText(view.lines), 'समूहों का हाल')
    setNote(sent === 'copied' ? { hi: 'कॉपी हुआ', en: 'Copied' } : null)
  }

  return (
    <div className="space-y-4">
      <Title hi="सभी समूहों का हाल" en="All groups at a glance" />

      {practice ? (
        <div className="rounded-2xl border-2 border-gold bg-gold-soft p-3 leading-snug">
          <p className="font-semibold">
            <T
              hi={`नमूना: ${books.length} अभ्यास समूह, ${dateHi(SAMPLE_AS_OF)} तक। असली बही नहीं बदलती।`}
              en={`Practice: ${books.length} sample groups, as of ${dateEn(SAMPLE_AS_OF)}. Your real books are untouched.`}
            />
          </p>
          <Action hi="अपने समूह देखें" en="Back to my groups" className="mt-2 w-full" onClick={() => setPractice(false)} />
        </div>
      ) : (
        real.length < 2 && (
          <Action
            hi="नमूना देखें: 5 समूह"
            en="Try it with 5 practice groups"
            tone="gold"
            icon={ClipboardList}
            className="w-full"
            onClick={() => setPractice(true)}
          />
        )
      )}

      {months.length > 1 && (
        <label className="block font-semibold">
          <T hi="महीना" en="Month" />
          <select
            value={chosen}
            onChange={(e) => setMonth(e.target.value)}
            className="mt-1 min-h-12 w-full rounded-xl border-2 border-line bg-card px-3 text-lg"
          >
            {months.map((m) => (
              <option key={m} value={m}>
                {monthHi(m)} · {monthEn(m)}
              </option>
            ))}
          </select>
        </label>
      )}

      <Card className="space-y-3">
        <p className="leading-tight font-semibold text-muted">
          <T hi={`${monthHi(chosen)} की ग्रेडिंग`} en={`Grading for ${monthEn(chosen)}`} />
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Stat hi="समूह · सदस्य" en="Groups · members" value={`${totals.groups} · ${totals.members}`} />
          <Stat hi="कुल बचत" en="Total savings" value={rupees(totals.savings)} />
          <Stat hi="कर्ज़ बाहर" en="Loans out" value={rupees(totals.loans)} />
          <Stat hi="बकाया किस्त" en="Overdue instalments" value={rupees(totals.overdue)} />
        </div>
        <ul className="flex flex-wrap gap-2" aria-label="ग्रेड">
          {(Object.keys(bands) as (keyof typeof bands)[])
            .filter((b) => bands[b] > 0)
            .map((b) => (
              <li key={b} className={`rounded-full px-3 py-1 text-base font-bold ${BAND_TONE[b]}`}>
                {b}: {bands[b]}
              </li>
            ))}
        </ul>
      </Card>

      <ul className="space-y-3">
        {view.groups.map((g) => (
          <li key={g.id}>
            <GroupCard g={g} onOpen={practice ? undefined : () => openGroup(g.id, 'books')} />
          </li>
        ))}
      </ul>

      <div className="grid grid-cols-2 gap-2">
        <Action hi="बही जोड़ें" en="Add books" icon={FolderInput} tone="navy" onClick={() => files.current?.click()} />
        <Action
          hi="LokOS शीट"
          en="LokOS sheet"
          icon={FileSpreadsheet}
          onClick={() => downloadText(lokosSheet(books, chosen).csv, lokosFileName(chosen, books), 'text/csv')}
        />
      </div>
      <Action hi={note?.hi ?? 'हाल भेजें'} en={note?.en ?? 'Share this summary'} icon={Share2} className="w-full" onClick={() => void share()} />
      <input
        ref={files}
        type="file"
        multiple
        accept="application/json,.json"
        hidden
        aria-label="बही की फ़ाइलें"
        onChange={(e) => void add(e.target.files)}
      />
      {results && <Results results={results} />}

      <p className="flex gap-2 leading-snug text-muted">
        <Users aria-hidden className="mt-1 size-5 shrink-0" />
        <T
          hi="बुककीपर सेटिंग में 'CRP को भेजें' दबाकर बही WhatsApp पर भेजती हैं। यहाँ जोड़ने पर सिर्फ़ नई बंद बैठकें जुड़ती हैं; पुरानी या अलग कॉपी से कुछ नहीं बदलता।"
          en="Bookkeepers send their books on WhatsApp from Settings → 'Send to CRP'. Adding them here takes only new closed meetings; an older or differing copy changes nothing."
        />
      </p>
    </div>
  )
}
