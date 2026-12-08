import { describe, expect, it } from 'vitest'
import { createSeed } from '../domain/seed'
import { parseUtterance } from '../nlu'
import { fromDevanagari, toDevanagari } from './script'
import { shown, spoken, translate } from './translate'

const members = createSeed().group.members
const intentOf = (text: string) => parseUtterance(text, members).intent

describe('scripts', () => {
  it('reads any Indian script as Devanagari, and writes Hindi names in the southern scripts', () => {
    expect(toDevanagari('రేఖ')).toBe('रेख')
    expect(toDevanagari('ரேகா')).toBe('रेका')
    expect(toDevanagari('സവിത')).toBe('सवित')
    expect(toDevanagari('സുമൻ')).toBe('सुमन्')
    expect(fromDevanagari('सविता देवी', 'ta')).toBe('ஸவிதா தேவி')
    expect(fromDevanagari('सुमन', 'ta')).toBe('ஸுமன்')
    expect(fromDevanagari('रेखा', 'te')).toBe('రేఖా')
    expect(fromDevanagari('सुमन', 'ml')).toBe('സുമൻ')
    expect(fromDevanagari('सविता', 'mr')).toBe('सविता')
  })
})

describe('translation', () => {
  it('translates the read-back, its parts and the name', () => {
    const hi = 'सविता देवी। बचत 100 रुपये, किस्त 500 रुपये, कर्ज़ बाकी 3,500। सही है?'
    expect(translate(hi, 'mr')).toBe('सविता देवी. बचत 100 रुपये, हप्ता 500 रुपये, कर्ज बाकी 3,500. बरोबर आहे का?')
    expect(translate(hi, 'ta')).toBe('ஸவிதா தேவி. சேமிப்பு 100 ரூபாய், தவணை 500 ரூபாய், கடன் பாக்கி 3,500. சரியா?')
    expect(translate(hi, 'te')).toBe('సవితా దేవి. పొదుపు 100 రూపాయలు, వాయిదా 500 రూపాయలు, అప్పు బాకీ 3,500. సరేనా?')
    expect(translate('पिछली बैठक · 5 दिसंबर 2026', 'ml')).toBe('കഴിഞ്ഞ യോഗം · 5 ഡിസംബർ 2026')
  })

  it('falls back to Hindi for Marathi and to English in the south, and keeps the caption', () => {
    const line = { hi: 'यह पंक्ति शब्दकोश में नहीं है', en: 'Not in the dictionary' }
    expect(shown(line, 'mr')).toEqual({ text: line.hi, caption: line.en, lang: 'hi' })
    expect(shown(line, 'ta')).toEqual({ text: line.en, caption: '', lang: 'en' })
    expect(shown({ hi: 'बचत', en: 'Savings' }, 'te')).toEqual({ text: 'పొదుపు', caption: 'Savings', lang: 'te' })
    expect(shown({ hi: 'बचत', en: 'Savings' }, 'en')).toEqual({ text: 'Savings', caption: '', lang: 'en' })
    expect(spoken({ hi: 'दर्ज हो गया।', en: 'Saved.' }, 'ml')).toEqual({ text: 'രേഖപ്പെടുത്തി.', locale: 'ml-IN' })
    expect(spoken(line, 'ta').locale).toBe('en-IN')
  })
})

describe('understanding the new languages', () => {
  it.each([
    ['सविता, बचत शंभर, हप्ता पाचशे', 'm01', 100, 500],
    ['சவிதா, சேமிப்பு நூறு, தவணை ஐநூறு', 'm01', 100, 500],
    ['సవిత, పొదుపు వంద, వాయిదా ఐదు వందలు', 'm01', 100, 500],
    ['സവിത, സമ്പാദ്യം നൂറ്, തവണ അഞ്ഞൂറ്', 'm01', 100, 500],
  ])('%s', (text, memberId, savings, repayment) => {
    expect(intentOf(text)).toMatchObject({ type: 'entry', member: { kind: 'matched', memberId }, savings, repayment })
  })

  it.each([
    ['रेखाला पाच हजार कर्ज', 5000],
    ['ரேகாவுக்கு ஐயாயிரம் கடன்', 5000],
    ['రేఖకు ఐదు వేలు అప్పు', 5000],
    ['രേഖയ്ക്ക് അയ്യായിരം വായ്പ', 5000],
    ['ரேகாவுக்கு ஆயிரத்து ஐநூறு கடன்', 1500],
    ['രേഖയ്ക്ക് ആയിരത്തി അഞ്ഞൂറ്റി അമ്പത് വായ്പ', 1550],
    ['रेखाला दीड हजार कर्ज', 1500],
  ])('loan: %s', (text, amount) => {
    expect(intentOf(text)).toMatchObject({ type: 'loan', member: { kind: 'matched', memberId: 'm05' }, amount })
  })

  it.each([
    ['बैठक सुरू करा', 'startMeeting'],
    ['கூட்டம் தொடங்கு', 'startMeeting'],
    ['సమావేశం ప్రారంభించు', 'startMeeting'],
    ['യോഗം തുടങ്ങുക', 'startMeeting'],
    ['बैठक बंद करा', 'closeMeeting'],
    ['கூட்டம் முடி', 'closeMeeting'],
    ['సమావేశం ముగించు', 'closeMeeting'],
    ['യോഗം അവസാനിപ്പിക്കുക', 'closeMeeting'],
    ['होय', 'yes'],
    ['ஆமாம்', 'yes'],
    ['అవును', 'yes'],
    ['അതെ', 'yes'],
    ['नाही', 'no'],
    ['இல்லை', 'no'],
    ['కాదు', 'no'],
    ['ഇല്ല', 'no'],
    ['मागचे काढा', 'undo'],
    ['கடைசியை நீக்கு', 'undo'],
    ['మళ్ళీ చెప్పు', 'repeat'],
    ['സഹായം', 'help'],
  ])('%s → %s', (text, type) => {
    expect(intentOf(text).type).toBe(type)
  })

  it.each([
    ['गीता आली नाही', 'absent'],
    ['கீதா வரவில்லை', 'absent'],
    ['గీత రాలేదు', 'absent'],
    ['ഗീത വന്നില്ല', 'absent'],
    ['गीताचा हिशोब सांगा', 'balance'],
    ['கீதாவின் கணக்கு சொல்லு', 'balance'],
    ['గీత లెక్క చెప్పు', 'balance'],
    ['ഗീതയുടെ കണക്ക് പറയൂ', 'balance'],
  ])('%s → %s for Geeta', (text, type) => {
    expect(intentOf(text)).toMatchObject({ type, member: { kind: 'matched', memberId: 'm06' } })
  })

  it('reads digits of every script', () => {
    expect(intentOf('சவிதா சேமிப்பு ௧௦௦')).toMatchObject({ type: 'entry', savings: 100 })
    expect(intentOf('തവണ ൫൦൦')).toMatchObject({ type: 'entry', repayment: 500 })
  })
})
