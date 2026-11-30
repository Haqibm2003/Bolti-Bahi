/** The real parser, engine and books together: whole meetings, exactly as they are spoken. */
import { describe, expect, it } from 'vitest'
import type { EngineInput, EngineMode, TapAction } from './contracts'
import { cashInBox, closingCash, memberBalance, openMeeting } from './domain/ledger'
import { createSeed } from './domain/seed'
import { exportLedger, importLedger } from './domain/storage'
import { hi, Session } from './engine/fixture'
import { parseBest } from './nlu'
import { DEMO_SCRIPT } from './ui/demoScript'

function meeting(): Session {
  const session = new Session(createSeed())
  session.ctx.parse = parseBest
  return session
}

const spoken = (session: Session, text: string) => hi(session.say(text)).join(' ')

describe('a meeting by voice', () => {
  it('records, corrects, lends, marks absent, answers and closes', () => {
    const s = meeting()
    expect(spoken(s, 'बैठक शुरू करो')).toBe('बैठक शुरू। पेटी में 4,200 रुपये हैं। पहला नाम बोलिए।')

    const before = s.ledger
    expect(spoken(s, 'सविता, बचत सौ, किस्त चार सौ')).toContain('किस्त 400 रुपये, कर्ज़ बाकी 3,600। सही है?')
    expect(spoken(s, 'नहीं')).toBe('क्या बदलना है: नाम, बचत या किस्त?')
    expect(spoken(s, 'किस्त')).toBe('कितनी किस्त?')
    expect(spoken(s, 'पाँच सौ')).toBe('सविता देवी। बचत 100 रुपये, किस्त 500 रुपये, कर्ज़ बाकी 3,500। सही है?')
    expect(s.ledger).toBe(before)
    expect(spoken(s, 'हाँ')).toBe('दर्ज हो गया।')
    expect(memberBalance(s.ledger, 'm01')).toEqual({ savings: 2100, loan: 3500 })

    s.script('रेखा को पाँच हज़ार का कर्ज़', 'हाँ', 'गीता नहीं आई', 'हाँ')
    const balance = s.say('सविता का हिसाब बताओ')
    expect(hi(balance)).toEqual(['सविता देवी। कुल बचत 2,100 रुपये। कर्ज़ बाकी 3,500 रुपये।'])
    expect(balance.passbookMemberId).toBe('m01')
  })

  it('plays the demo: a short count replays the entries, the right count closes the books', () => {
    const s = meeting()
    const replies = DEMO_SCRIPT.map((line) => spoken(s, line.say))
    expect(replies.at(-3)).toContain('पेटी में 400 रुपये होने चाहिए। गिनकर बताइए।')
    expect(replies.at(-2)).toContain('200 रुपये कम हैं।')
    expect(replies.at(-2)).toContain('रेखा देवी')
    expect(replies.at(-1)).toBe('हिसाब मिल गया। बैठक बंद।')

    const closed = s.ledger.meetings.at(-1)!
    expect(closed).toMatchObject({ status: 'closed', countedCash: 400, mismatchAccepted: false })
    expect(closed.entries).toHaveLength(12)
    expect(closingCash(closed)).toBe(cashInBox(s.ledger))
  })

  it.each([
    ['romanised', ['Baithak shuru karo', 'Savita bachat sau kisht paanch sau', 'haan']],
    ['mixed', ['meeting start', 'Savita saving hundred, installment five hundred', 'yes']],
    ['digits, as recognisers write them', ['बैठक शुरू करो', 'सविता बचत ₹100 किस्त 500', 'हां']],
    ['accented', ['बैठक सुरू करो', 'सबिता के बचत सौ किस्त पांच सौ', 'जी']],
  ])('gives the same books for %s speech', (_, lines) => {
    const s = meeting()
    s.script(...lines)
    expect(memberBalance(s.ledger, 'm01')).toEqual({ savings: 2100, loan: 3500 })
  })

  it('asks which of two similar names was meant', () => {
    const s = meeting()
    s.script('बैठक शुरू करो')
    expect(spoken(s, 'सरविता बचत सौ')).toMatch(/देवी या .*देवी\?/)
    expect(spoken(s, 'सविता')).toBe('सविता देवी। बचत 100 रुपये, कर्ज़ बाकी 4,000। सही है?')
  })

  it('checks unusual amounts and never takes more than the loan', () => {
    const s = meeting()
    s.script('बैठक शुरू करो')
    expect(spoken(s, 'सविता बचत पाँच हज़ार')).toBe('5,000 रुपये, पक्का?')
    s.script('नहीं')
    expect(spoken(s, 'सविता किस्त नौ हज़ार')).toContain('कर्ज़ बाकी केवल 4,000 रुपये है।')
  })

  it('undoes the last saved entry exactly', () => {
    const s = meeting()
    s.script('बैठक शुरू करो')
    const before = s.ledger
    s.script('सविता बचत सौ', 'हाँ', 'पिछला हटाओ', 'हाँ')
    expect(openMeeting(s.ledger)).toEqual(openMeeting(before))
  })

  it('opens the keypad after two failed tries', () => {
    const s = meeting()
    s.script('बैठक शुरू करो', 'सविता बचत')
    s.silence()
    expect(s.silence().keypad).toEqual({ field: 'savings' })
    expect(hi(s.keypad({ amount: 100 })).join(' ')).toContain('बचत 100 रुपये')
  })
})

describe('robustness', () => {
  const LINES = [
    'बैठक शुरू करो', 'सविता बचत सौ किस्त पाँच सौ', 'सविता', 'बचत', 'बचत सौ', 'सरविता बचत सौ', 'सविता 100', 'किस्त', 'नाम', '500', 'हाँ', 'नहीं',
    'रेखा को पाँच हज़ार का कर्ज़', 'गीता नहीं आई', 'मेरा हिसाब बताओ', 'पिछला हटाओ', 'बदलो', 'जोड़ो', 'रद्द करो', 'मदद', 'फिर से बोलो', 'बैठक बंद करो', 'क ख ग', '',
  ]
  const TAPS: TapAction[] = ['yes', 'no', 'cancel', 'repeat', 'help', 'start', 'close', 'undo']

  it('never throws and never loses money over thousands of random turns', () => {
    const inputs: EngineInput[] = [
      ...LINES.flatMap((text): EngineInput[] => [{ kind: 'utterance', alternatives: [text], source: 'voice' }]),
      ...TAPS.map((action): EngineInput => ({ kind: 'tap', action })),
      { kind: 'silence' },
      { kind: 'keypad', memberId: 'm03' },
      { kind: 'keypad', amount: 300 },
      { kind: 'keypad', amount: -5 },
      { kind: 'form', draft: { kind: 'entry', memberId: 'm04', savings: 100, repayment: 200 } },
      { kind: 'form', draft: { kind: 'loan', memberId: 'nobody', loan: 1 } },
      { kind: 'speechError', error: 'network' },
    ]
    const seen = new Set<EngineMode['kind']>()
    let seed = 7
    const s = meeting()
    for (let turn = 0; turn < 6000; turn++) {
      seed = (seed * 48271) % 2147483647
      const before = s.ledger
      s.send(inputs[seed % inputs.length])
      if (s.ledger !== before) expect(importLedger(exportLedger(s.ledger))).toEqual({ ok: true, state: s.ledger })
      seen.add(s.mode.kind)
      const open = s.ledger.meetings.filter((m) => m.status === 'open')
      expect(open.length).toBeLessThanOrEqual(1)
      for (const m of s.ledger.group.members) expect(memberBalance(s.ledger, m.id).loan).toBeGreaterThanOrEqual(0)
    }
    expect(seen.size).toBeGreaterThanOrEqual(9)
  }, 60_000)
})
