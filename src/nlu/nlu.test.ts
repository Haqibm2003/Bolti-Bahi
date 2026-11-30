import { describe, expect, it } from 'vitest'
import type { Intent } from '../contracts'
import { createSeed } from '../domain/seed'
import { parseAmount, parseBest, parseNumbers, parseUtterance, phoneticKey } from './index'
import { tokenize } from './normalize'
import { HINDI_NUMBERS } from './numberWords'

const members = createSeed().group.members
const one = (memberId: string) => ({ kind: 'matched', memberId })
const entry = (memberId: string | null, rest: object) => ({
  type: 'entry',
  member: memberId ? one(memberId) : { kind: 'none' },
  loose: [],
  missing: [],
  ...rest,
})

describe('numbers', () => {
  it('knows every spelling of every Hindi number 0–99', () => {
    expect(HINDI_NUMBERS).toHaveLength(100)
    const wrong = HINDI_NUMBERS.flatMap((words, value) =>
      words.split(' ').filter((w) => parseAmount(w) !== value).map((w) => `${w}: ${parseAmount(w)}, not ${value}`),
    )
    expect(wrong).toEqual([])
  })

  it.each([
    ['चार हज़ार दो सौ', 4200], ['चार हजार दो सौ', 4200], ['एक लाख बीस हज़ार', 120000], ['4 हज़ार', 4000], ['सौ', 100],
    ['हज़ार', 1000], ['डेढ़ सौ', 150], ['ढाई सौ', 250], ['साढ़े तीन सौ', 350], ['सवा सौ', 125], ['सवा दो सौ', 225],
    ['पौने दो सौ', 175], ['डेढ़ हज़ार', 1500], ['साढ़े चार हज़ार', 4500], ['₹5,000', 5000], ['५००', 500], ['500रुपये', 500],
    ['five hundred and fifty', 550], ['twenty five', 25], ['two thousand three hundred', 2300], ['1,20,000', 120000],
    ['1.5 लाख', 150000], ['साठ', 60], ['सात', 7], ['saath', 60], ['saat sau', 700],
  ])('%s = %i', (text, value) => expect(parseAmount(text)).toBe(value))

  it('splits consecutive numbers and drops fractions of a rupee', () => {
    const values = (text: string) => parseNumbers(tokenize(text)).map((s) => s.value)
    expect(values('सौ पाँच सौ')).toEqual([100, 500])
    expect(values('100 500')).toEqual([100, 500])
    expect(values('1000 500')).toEqual([1000, 500])
    expect(values('एक हज़ार पाँच सौ')).toEqual([1500])
    expect(values('डेढ़')).toEqual([])
  })
})

describe('intents', () => {
  it.each<[string, object]>([
    ['बैठक शुरू करो', { type: 'startMeeting' }],
    ['Baithak shuru karo', { type: 'startMeeting' }],
    ['सविता, बचत सौ, किस्त पाँच सौ', entry('m01', { savings: 100, repayment: 500 })],
    ['सविता बचत 100 किस्त 500', entry('m01', { savings: 100, repayment: 500 })],
    ['Savita bachat sau kisht paanch sau', entry('m01', { savings: 100, repayment: 500 })],
    ['Savita saving hundred, installment five hundred', entry('m01', { savings: 100, repayment: 500 })],
    ['सविता saving 100 किस्त ₹500', entry('m01', { savings: 100, repayment: 500 })],
    ['सविता सौ जमा पाँच सौ किस्त', entry('m01', { savings: 100, repayment: 500 })],
    ['सविता देवी जी बचत सौ', entry('m01', { savings: 100 })],
    ['सबिता बचत सौ', entry('m01', { savings: 100 })],
    ['Savita ke bachat sau', entry('m01', { savings: 100 })],
    ['सविता के सौ रुपये जमा', entry('m01', { savings: 100 })],
    ['सविता ने किस्त 500 जमा की', entry('m01', { repayment: 500 })],
    ['सविता कर्ज़ की किस्त पाँच सौ', entry('m01', { repayment: 500 })],
    ['सविता बचत', entry('m01', { missing: ['savings'] })],
    ['बचत सौ', entry(null, { savings: 100 })],
    ['नहीं, किस्त चार सौ', entry(null, { repayment: 400 })],
    ['सविता 100 500', entry('m01', { loose: [100, 500] })],
    ['रेखा को पाँच हज़ार का कर्ज़', { type: 'loan', member: one('m05'), amount: 5000 }],
    ['Rekha ko loan 5000', { type: 'loan', member: one('m05'), amount: 5000 }],
    ['राधा को दो हज़ार का लोन', { type: 'loan', member: one('m10'), amount: 2000 }],
    ['गीता नहीं आई', { type: 'absent', member: one('m06') }],
    ['Geeta absent', { type: 'absent', member: one('m06') }],
    ['सविता का हिसाब बताओ', { type: 'balance', member: one('m01') }],
    ['सविता का हिसाब बता दो', { type: 'balance', member: one('m01') }],
    ['मेरा हिसाब बताओ', { type: 'balance', member: { kind: 'none' } }],
    ['हाँ', { type: 'yes' }],
    ['हां जी', { type: 'yes' }],
    ['sahi hai', { type: 'yes' }],
    ['OK', { type: 'yes' }],
    ['नहीं', { type: 'no' }],
    ['galat', { type: 'no' }],
    ['सही नहीं है', { type: 'no' }],
    ['पिछला हटाओ', { type: 'undo' }],
    ['पिछला हटा दो', { type: 'undo' }],
    ['फिर से बोलो', { type: 'repeat' }],
    ['phir se bolo', { type: 'repeat' }],
    ['मदद', { type: 'help' }],
    ['बदलो', { type: 'replace' }],
    ['जोड़ो', { type: 'add' }],
    ['बचत', { type: 'field', field: 'savings' }],
    ['किस्त', { type: 'field', field: 'repayment' }],
    ['नाम', { type: 'field', field: 'name' }],
    ['पेटी में तीन हज़ार तीन सौ', { type: 'amount', amount: 3300 }],
    ['सविता देवी', { type: 'member', member: one('m01') }],
    ['सरिता', { type: 'member', member: one('m02') }],
    ['बैठक बंद करो', { type: 'closeMeeting' }],
    ['बैठक बंद कर दो', { type: 'closeMeeting' }],
    ['ऐसे ही बंद करो', { type: 'closeMeeting' }],
    ['रद्द करो', { type: 'cancel' }],
    ['रहने दो', { type: 'cancel' }],
    ['', { type: 'unknown' }],
    ['🙂 ???', { type: 'unknown' }],
    ['qwxyz plmkt', { type: 'unknown' }],
  ])('%s', (text, expected) => expect(parseUtterance(text, members).intent).toMatchObject(expected))

  it('never mistakes a member name for another member or a command', () => {
    for (const m of members) {
      for (const full of [m.name, m.nameLatin, ...m.aliases]) {
        expect(parseUtterance(full, members).intent, full).toMatchObject({ type: 'member', member: one(m.id) })
      }
    }
  })

  it('asks when two names are equally close', () => {
    for (const heard of ['सरविता', 'sarvita']) {
      const intent = parseUtterance(`${heard} बचत सौ`, members).intent as Extract<Intent, { type: 'entry' }>
      expect(intent.member.kind === 'ambiguous' && [...intent.member.candidates].sort()).toEqual(['m01', 'm02'])
    }
  })

  it('puts both scripts in one key space', () => {
    expect(new Set(['सविता', 'Savita', 'Sabita', 'सबिता'].map(phoneticKey)).size).toBe(1)
  })
})

describe('parseBest', () => {
  it('picks the hearing that makes most sense and keeps order on ties', () => {
    expect(parseBest(['क ख ग', 'सविता बचत 100'], members).text).toBe('सविता बचत 100')
    expect(parseBest(['नहीं', 'हाँ'], members).intent).toEqual({ type: 'no' })
    expect(parseBest([], members).intent).toEqual({ type: 'unknown' })
  })

  it('survives very long input', () => {
    expect(() => parseUtterance('सविता बचत सौ '.repeat(500), members)).not.toThrow()
  })
})
