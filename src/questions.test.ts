/** Phase 4: dialect speech (Bhojpuri, Awadhi, Maithili) and questions about the books (पूछिए). */
import { describe, expect, it } from 'vitest'
import type { Intent } from './contracts'
import { num } from './domain/format'
import { cashInBox, groupTotals, memberBalance } from './domain/ledger'
import { createSeed } from './domain/seed'
import { hi, Session } from './engine/fixture'
import { parseAmount, parseBest, parseUtterance } from './nlu'

const members = createSeed().group.members
const intent = (text: string): Intent => parseUtterance(text, members).intent

function meeting(): Session {
  const session = new Session(createSeed())
  session.ctx.parse = parseBest
  return session
}
const spoken = (session: Session, text: string) => hi(session.say(text)).join(' ')

describe('dialects', () => {
  it.each([
    ['दू सइ', 200], ['पाँच सय', 500], ['दुइ हजार', 2000], ['तीनि सौ', 300], ['चारि सौ', 400], ['छव सौ', 600],
  ])('%s = %i', (text, value) => expect(parseAmount(text)).toBe(value))

  it.each([
    ['Bhojpuri', 'सवितवा के बचत सौ रुपइया जमा कइली', { type: 'entry', savings: 100 }],
    ['Bhojpuri', 'रेखा के किस्ती पाँच सइ', { type: 'entry', repayment: 500 }],
    ['Bhojpuri', 'गीता के करजा दू हजार', { type: 'loan', amount: 2000 }],
    ['Awadhi', 'गीता नाहीं आईं', { type: 'absent' }],
    ['Maithili', 'गीता नै एली', { type: 'absent' }],
    ['Maithili', 'सविता के हिसाब कहू', { type: 'balance' }],
  ])('%s: %s', (_, text, expected) => expect(intent(text)).toMatchObject(expected))

  it('hears a fond name ending as the name: सवितवा is Savita, गीतवा is Geeta', () => {
    expect(intent('सवितवा के बचत सौ')).toMatchObject({ member: { kind: 'matched', memberId: 'm01' } })
    expect(intent('गीतवा नाहीं आइल')).toMatchObject({ type: 'absent', member: { kind: 'matched', memberId: 'm06' } })
  })

  it('takes dialect yes and no', () => {
    expect(intent('हँ')).toEqual({ type: 'yes' })
    expect(intent('नाहीं')).toEqual({ type: 'no' })
    expect(intent('नै')).toEqual({ type: 'no' })
  })
})

describe('questions (पूछिए)', () => {
  it.each([
    ['पेटी में कितने रुपये हैं', 'cash'],
    ['कुल बचत कितनी है', 'savings'],
    ['सबसे ज़्यादा कर्ज़ किसका है', 'loans'],
    ['कुल कर्ज़ कितना है', 'loans'],
    ['कौन नहीं आया', 'absent'],
    ['कौन गैरहाज़िर है', 'absent'],
    ['किसकी एंट्री बाकी है', 'pending'],
    ['आज कितना जमा हुआ', 'meeting'],
    ['कितने सदस्य हैं', 'members'],
    ['समूह का हिसाब बताओ', 'summary'],
    ['पूछिए', 'how'],
    ['पेटिया में केतना बा', 'cash'],
    ['peti mein kitne rupaye hain', 'cash'],
    ['பெட்டியில் எவ்வளவு பணம்', 'cash'],
    ['पेटीत किती पैसे आहेत', 'cash'],
    ['ఎవరు రాలేదు', 'absent'],
  ])('%s → %s', (text, question) => expect(intent(text)).toEqual({ type: 'ask', question }))

  it('leaves member questions and amounts alone', () => {
    expect(intent('सविता का कितना बाकी है')).toMatchObject({ type: 'balance', member: { memberId: 'm01' } })
    expect(intent('पेटी में 3300')).toEqual({ type: 'amount', amount: 3300 })
    expect(intent('बैठक शुरू करो')).toEqual({ type: 'startMeeting' })
  })

  it('answers from the books without changing them', () => {
    const s = meeting()
    const books = s.ledger
    const totals = groupTotals(books)
    expect(spoken(s, 'पेटी में कितने रुपये हैं')).toBe(`पेटी में ${num(cashInBox(books))} रुपये होने चाहिए।`)
    expect(spoken(s, 'कुल बचत कितनी है')).toBe(`समूह की कुल बचत ${num(totals.savings)} रुपये है।`)
    expect(spoken(s, 'सबसे ज़्यादा कर्ज़ किसका है')).toContain(`सबसे ज़्यादा कमला देवी पर: ${num(memberBalance(books, 'm04').loan)} रुपये।`)
    expect(spoken(s, 'कितने सदस्य हैं')).toBe('समूह में 12 सदस्य हैं।')
    expect(spoken(s, 'किसकी एंट्री बाकी है')).toBe('पहले बैठक शुरू कीजिए। बोलिए: बैठक शुरू करो।')
    expect(s.ledger).toBe(books)
  })

  it('answers mid-meeting, then asks the pending question again', () => {
    const s = meeting()
    s.script('बैठक शुरू करो', 'गीता नहीं आई', 'हाँ')
    expect(spoken(s, 'कौन नहीं आया')).toMatch(/की बैठक में गैरहाज़िर: गीता देवी।$/)
    expect(spoken(s, 'किसकी एंट्री बाकी है')).toMatch(/^अभी 11 की एंट्री बाकी है: सविता देवी, /)
    expect(spoken(s, 'सविता बचत सौ')).toContain('सही है?')
    const answer = spoken(s, 'पेटी में कितने रुपये हैं')
    expect(answer).toMatch(/^पेटी में .* रुपये होने चाहिए। सविता देवी।.*सही है\?$/)
    expect(spoken(s, 'हाँ')).toBe('दर्ज हो गया।')
  })
})

describe('the पूछिए buttons', () => {
  it.each([
    ['पेटी में कितने रुपये हैं?', 'cash'], ['किसकी एंट्री बाकी है?', 'pending'], ['सबसे ज़्यादा कर्ज़ किसका है?', 'loans'],
    ['कौन नहीं आया?', 'absent'], ['कुल बचत कितनी है?', 'savings'], ['बैठक का हिसाब बताओ', 'meeting'],
  ])('%s asks %s', (text, question) => expect(intent(text)).toEqual({ type: 'ask', question }))

  it.each([
    ['பெட்டியில் எவ்வளவு பணம்?', 'cash'], ['யாருக்கு அதிகக் கடன்?', 'loans'], ['யார் வரவில்லை?', 'absent'],
    ['పెట్టెలో ఎంత డబ్బు ఉంది?', 'cash'], ['ఎవరికి ఎక్కువ అప్పు ఉంది?', 'loans'], ['ఎవరు రాలేదు?', 'absent'],
    ['പെട്ടിയിൽ എത്ര പണമുണ്ട്?', 'cash'], ['ആർക്കാണ് ഏറ്റവും കൂടുതൽ വായ്പ?', 'loans'], ['ആര് വന്നില്ല?', 'absent'],
    ['पेटीत किती पैसे आहेत?', 'cash'], ['सर्वात जास्त कर्ज कोणाचे आहे?', 'loans'], ['कोण आले नाही?', 'absent'],
  ])('the spoken example %s asks %s', (text, question) => expect(intent(text)).toEqual({ type: 'ask', question }))
})

describe('answers in every language', () => {
  it('translates each answer, names written in the language’s script', async () => {
    const { translate } = await import('./i18n/translate')
    const s = meeting()
    s.script('बैठक शुरू करो', 'गीता नहीं आई', 'हाँ')
    const lines = ['सबसे ज़्यादा कर्ज़ किसका है', 'कौन नहीं आया', 'किसकी एंट्री बाकी है', 'बैठक का हिसाब बताओ', 'पूछिए', 'कितने सदस्य हैं']
      .flatMap((q) => hi(s.say(q)))
    for (const lang of ['mr', 'ta', 'te', 'ml'] as const) {
      const missing = lines.filter((line) => translate(line, lang) === null)
      expect(missing, lang).toEqual([])
    }
    expect(translate(lines[1], 'ta')).toContain('கீதா')
  })
})

describe('a cash mismatch replay', () => {
  it('reads each money entry, then the absent members in one line', () => {
    const s = meeting()
    s.script('बैठक शुरू करो', 'सविता, बचत सौ, किस्त पाँच सौ', 'हाँ', 'गीता नहीं आई', 'हाँ', 'बैठक बंद करो', 'हाँ')
    const replay = hi(s.say('चार हज़ार'))
    expect(replay).toContain('सविता देवी: बचत 100, किस्त 500।')
    expect(replay.filter((l) => l.includes('गैरहाज़िर'))).toEqual([
      'गैरहाज़िर: सरिता देवी, मीना देवी, कमला देवी, रेखा देवी, गीता देवी, सुनीता देवी, अनीता देवी, पुष्पा देवी, राधा देवी, शांति देवी, उषा देवी।',
    ])
  })
})
