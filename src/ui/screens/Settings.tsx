import { Download, LayoutDashboard, Layers, PlayCircle, Plus, RotateCcw, Send, Square, Upload, UserPen } from 'lucide-react'
import { useRef, useState } from 'react'
import { todayISO } from '../../domain/format'
import { isSampleGroup } from '../../domain/group'
import { exportFileName, SPEECH_RATE } from '../../domain/storage'
import { backupMessage } from '../../domain/sync'
import { downloadText, shareFile } from '../files'
import { Action, Card, T, Title } from '../parts'
import { useApp } from '../store'

const COMMANDS: { hi: string; en: string }[] = [
  { hi: 'बैठक शुरू करो', en: 'Start the meeting' },
  { hi: 'सविता, बचत सौ, किस्त पाँच सौ', en: 'Savita: savings 100, instalment 500' },
  { hi: 'Savita saving hundred, installment five hundred', en: 'The same entry, in mixed Hindi and English' },
  { hi: 'रेखा को पाँच हज़ार का कर्ज़', en: 'A loan of 5,000 to Rekha' },
  { hi: 'गीता नहीं आई', en: 'Geeta is absent' },
  { hi: 'सविता का हिसाब बताओ', en: "Savita's balance" },
  { hi: 'पिछला हटाओ', en: 'Undo the last entry' },
  { hi: 'नया सदस्य कविता देवी', en: 'Add Kavita Devi as a new member' },
  { hi: 'फिर से बोलो / मदद / रद्द करो', en: 'Repeat / help / cancel' },
  { hi: 'बैठक बंद करो', en: 'Close the meeting' },
]

function Toggle({ hi, en, on, onChange }: { hi: string; en: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="flex min-h-14 w-full items-center justify-between gap-3 border-b border-line py-2 text-left leading-tight font-semibold last:border-0"
    >
      <T hi={hi} en={en} />
      <span aria-hidden className={`flex h-8 w-14 shrink-0 items-center rounded-full p-1 ${on ? 'justify-end bg-ok' : 'bg-muted'}`}>
        <span className="size-6 rounded-full bg-white" />
      </span>
    </button>
  )
}

function GroupCard() {
  const { ledger, groups, editGroup, setView } = useApp()
  const sample = isSampleGroup(ledger)
  return (
    <Card className="space-y-2">
      <Title hi="समूह और सदस्य" en="Group and members" />
      <Action hi="नाम, सदस्य, ब्याज और शुरुआती रकम" en="Edit names, members, interest and opening amounts" icon={UserPen} className="w-full" onClick={() => editGroup('edit')} />
      <Action
        hi={sample ? 'अपना समूह बनाएँ' : 'दूसरा समूह जोड़ें'}
        en={sample ? 'Set up your own group' : 'Add another group'}
        icon={Plus}
        className="w-full"
        onClick={() => editGroup('new')}
      />
      {groups.length > 1 && (
        <Action hi={`सभी समूह (${groups.length})`} en="All groups on this phone" icon={Layers} className="w-full" onClick={() => setView('groups')} />
      )}
      <Action hi="सभी समूहों का हाल (CRP)" en="All groups at a glance (for the CRP)" icon={LayoutDashboard} className="w-full" onClick={() => setView('federation')} />
    </Card>
  )
}

function Backup() {
  const { exportData, importData, resetData, ledger, groups } = useApp()
  const file = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState<{ hi: string; en: string; ok: boolean } | null>(null)
  const [confirming, setConfirming] = useState(false)

  function download() {
    downloadText(exportData(), exportFileName(ledger, todayISO()), 'application/json')
  }

  async function send() {
    const message = backupMessage(ledger)
    const sent = await shareFile(exportData(), exportFileName(ledger, todayISO()), 'application/json', `${message.hi}
${message.en}`)
    if (sent === 'downloaded') {
      setMessage({ hi: 'फ़ाइल सहेजी गई। इसे WhatsApp पर भेजें।', en: 'The file was saved. Send it on WhatsApp.', ok: true })
    }
  }

  async function load(chosen: File | undefined) {
    if (!chosen) return
    const result = importData(await chosen.text())
    setMessage(
      result.ok
        ? { hi: 'बही वापस आ गई।', en: 'The books were restored.', ok: true }
        : { hi: 'यह फ़ाइल ठीक नहीं है। कुछ नहीं बदला।', en: `Nothing was changed: ${result.error}`, ok: false },
    )
    if (file.current) file.current.value = ''
  }

  return (
    <Card className="space-y-2">
      <Title hi="बैकअप" en="Backup" />
      <Action hi="CRP को भेजें (WhatsApp)" en="Send to the CRP (WhatsApp)" icon={Send} tone="navy" className="w-full" onClick={() => void send()} />
      <div className="grid grid-cols-2 gap-2">
        <Action hi="सहेजें" en="Export" icon={Download} onClick={download} />
        <Action hi="वापस लाएँ" en="Import" icon={Upload} onClick={() => file.current?.click()} />
      </div>
      <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => void load(e.target.files?.[0])} />
      {message && (
        <p role="status" className={`leading-snug font-semibold ${message.ok ? 'text-ok' : 'text-bad'}`}>
          <T hi={message.hi} en={message.en} />
        </p>
      )}
      {confirming ? (
        <div className="grid grid-cols-2 gap-2">
          <Action
            hi={groups.length > 1 ? `हाँ, सभी ${groups.length} समूह मिटाओ` : 'हाँ, सब मिटाओ'}
            en={groups.length > 1 ? `Yes, erase all ${groups.length} groups` : 'Yes, erase everything'}
            tone="bad"
            onClick={() => {
              resetData()
              setConfirming(false)
            }}
          />
          <Action hi="रहने दो" en="Keep my books" onClick={() => setConfirming(false)} />
        </div>
      ) : (
        <Action hi="शुरू से करें" en="Reset to sample data" icon={RotateCcw} className="w-full" onClick={() => setConfirming(true)} />
      )}
    </Card>
  )
}

export function Settings() {
  const { settings, updateSettings, demoRunning, runDemo, stopDemo } = useApp()
  return (
    <div className="space-y-4">
      {demoRunning ? (
        <Action hi="डेमो रोकें" en="Stop the demo" tone="bad" icon={Square} className="w-full" onClick={stopDemo} />
      ) : (
        <Action hi="डेमो बैठक देखें" en="Watch a demo meeting" tone="gold" icon={PlayCircle} className="w-full" onClick={runDemo} />
      )}
      <Card>
        <Toggle hi="अंग्रेज़ी में भी दिखाएँ" en="English captions" on={settings.captionsEn} onChange={(captionsEn) => updateSettings({ captionsEn })} />
        <Toggle
          hi="बिना छुए चलाएँ: हर जवाब के बाद खुद सुने"
          en="Hands-free: keep listening after every reply"
          on={settings.handsFree}
          onChange={(handsFree) => updateSettings({ handsFree })}
        />
        <Toggle
          hi="आवाज़ नहीं, कीपैड से चलाएँ"
          en="Keypad mode: no microphone"
          on={settings.forceKeypad}
          onChange={(forceKeypad) => updateSettings({ forceKeypad })}
        />
        <label className="block py-2 leading-tight font-semibold">
          <T hi="बोलने की गति" en={`Speaking speed: ${settings.speechRate.toFixed(1)}×`} />
          <input
            type="range"
            min={SPEECH_RATE.min}
            max={SPEECH_RATE.max}
            step={0.1}
            value={settings.speechRate}
            onChange={(e) => updateSettings({ speechRate: Number(e.target.value) })}
            className="mt-2 h-10 w-full accent-gold"
          />
        </label>
      </Card>
      <GroupCard />
      <Card>
        <Title hi="क्या-क्या बोल सकते हैं" en="What you can say" />
        <ul className="space-y-2">
          {COMMANDS.map((c) => (
            <li key={c.hi} className="border-l-4 border-gold pl-3 leading-snug font-semibold">
              <T {...c} />
            </li>
          ))}
        </ul>
      </Card>
      <Backup />
      <Card>
        <Title hi="बोलती बही के बारे में" en="About Bolti Bahi" />
        <p className="leading-snug">
          <T
            hi="बही इसी फ़ोन में रहती है। ऐप आवाज़ कभी सहेजता नहीं। आवाज़ पहचानने के लिए ब्राउज़र इंटरनेट का इस्तेमाल कर सकता है।"
            en="The books stay on this phone. The app never stores audio. To recognise speech, the browser may send it to its own online service."
          />
        </p>
      </Card>
    </div>
  )
}
