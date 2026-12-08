/** Keyword lexicon (SPEC §4). Exact spelling first, then phonetic key, then one edit on long words. */
import { DIALECT_PHRASES, DIALECT_WORDS } from './dialects'
import { INDIC_WORDS } from './indicWords'
import { editDistance, phoneticKey } from './phonetic'

export type Concept =
  | 'savings' | 'repayment' | 'loan'
  | 'start' | 'close' | 'meeting'
  | 'yes' | 'no' | 'absent' | 'came'
  | 'balance' | 'undo' | 'repeat' | 'help' | 'cancel' | 'replace' | 'add' | 'name' | 'filler'
  /** Question words (पूछिए): who, all of it, the most, the box, members, still left, today, ask. */
  | 'who' | 'total' | 'most' | 'box' | 'people' | 'left' | 'today' | 'ask'

const WORDS: Readonly<Record<Concept, string>> = {
  savings: 'बचत जमा bachat bacat jama saving savings save deposit',
  repayment:
    'किस्त किश्त क़िस्त वापसी वापस चुकाया चुकाई लौटाया लौटाए kisht kist qist installment instalment installments emi vaapsi wapsi wapas vapas chukaya lautaya repay repayment repaid',
  loan: 'कर्ज़ कर्ज कर्जा क़र्ज़ लोन उधार ऋण karz karza karj karja loan udhaar udhar',
  start: 'शुरू शुरु चालू आरंभ shuru chalu start begin',
  close: 'बंद बन्द ख़त्म खत्म समाप्त band khatam khatm close finish end',
  meeting: 'बैठक मीटिंग baithak meeting',
  yes: 'हाँ हां हा जी सही ठीक बिल्कुल बिलकुल हो haan han ha ji sahi theek thik bilkul yes yeah ok okay',
  no: 'नहीं नही ना न गलत ग़लत मत nahi nahin nai na galat no mat',
  absent: 'गैरहाज़िर गैरहाजिर ग़ैरहाज़िर अनुपस्थित absent gairhaazir gairhazir',
  came: 'आई आयी आए आया आयीं aayi aai ayi aaye aaya aya',
  balance: 'हिसाब खाता बैलेंस कितना कितनी कितने बताओ बता बताइए hisaab hisab khata balance kitna kitni batao bata bataiye',
  undo: 'हटाओ हटा मिटाओ मिटा hatao hata mitao undo',
  repeat: 'दोबारा दुबारा dobara dubara repeat again',
  help: 'मदद madad help',
  cancel: 'रद्द छोड़ो छोडो रुको radd rad chhodo chodo ruko cancel stop',
  replace: 'बदलो बदलें बदल बदलना badlo badlein badlen badal replace change',
  add: 'जोड़ो जोड़ें जोड़ जोडो jodo jodein joden jod add',
  name: 'नाम naam nam name',
  who: 'कौन किसका किसकी किसके किसने किसको kaun kiska kiski kiske kisne who whose',
  total: 'कुल सारा सारी पूरा पूरी समूह ग्रुप kul total overall group samooh samuh',
  most: 'सबसे ज़्यादा ज्यादा अधिक सर्वाधिक sabse zyada jyada most highest biggest',
  box: 'पेटी बॉक्स कैश नकद नक़द peti box cash nakad',
  people: 'सदस्य सदस्यों लोग मेंबर sadasya log members people',
  left: 'बाकी बाक़ी बचा बची बचे baaki baki pending left remaining',
  today: 'आज महीने महीना aaj today month',
  ask: 'पूछिए पूछो पूछना पूछें सवाल poochhiye puchhiye puchiye pucho poocho question ask',
  filler:
    'को का की के ने में से पर है हैं और रुपये रुपए रुपया रुपैया रु देवी पैसे पैसा गिना गिने पिछला पिछली आख़िरी एंट्री ऐसे ही भी कर करो करें करना दिया दिए दी दे लिया लो मेरा मेरी बोलो अब ' +
    'ko ka ki ke ne mein me se par hai hain aur rupaye rupay rupees rupee rs devi paise gina the of is for to my please pichhla pichla last entry aise hi bhi kar karo karein diya di de liya lo mera meri bolo ab',
}

/** Phrases whose words mean something else alone ("दो" is 2, "एक" is 1). */
const PHRASES: readonly (readonly [Concept, string])[] = [
  ...DIALECT_PHRASES,
  ['repeat', 'फिर से'],
  ['cancel', 'रहने दो'],
  ['help', 'क्या बोलूँ'],
  ['help', 'kya bolun'],
  ['absent', 'गैर हाज़िर'],
  ['filler', 'एक बार'],
]

/** After these stems "दो" is the verb "do it for me", not the number 2: "बता दो", "बंद कर दो". */
const VERB_STEMS = new Set(['बता', 'कर', 'हटा', 'मिटा', 'लिख', 'जोड़', 'बदल', 'सुना', 'छोड़', 'डाल', 'दे'].map(phoneticKey))

/** "जमा" also just means "paid in" ("किस्त जमा की"), so another keyword can overrule it. */
const WEAK_SAVINGS = new Set(['जमा', 'deposit'].map(phoneticKey))

const BY_SPELLING = new Map<string, Concept>()
const BY_KEY = new Map<string, Concept>()
/** Hindi and English first, so they keep every sound they share with another language's word. */
function register(words: Partial<Record<Concept, string>>, minKey: number): void {
  for (const [concept, list] of Object.entries(words) as [Concept, string][]) {
    for (const word of list.split(' ')) {
      const spelling = word.normalize('NFC')
      if (!BY_SPELLING.has(spelling)) BY_SPELLING.set(spelling, concept)
      const key = phoneticKey(spelling)
      // Short keys of other languages ("am", "ok") would catch Hindi and English words.
      if (key.length >= minKey && !BY_KEY.has(key)) BY_KEY.set(key, concept)
    }
  }
}
register(WORDS, 1)
register(DIALECT_WORDS, 4)
for (const words of INDIC_WORDS) register(words, 4)

const PHRASE_KEYS = PHRASES.map(([concept, phrase]) => ({ concept, keys: phoneticKey(phrase).split(' ') }))
const FUZZY_MIN = 5
const LONG_KEYS = [...BY_KEY].filter(([key]) => key.length >= FUZZY_MIN)

export const conceptBySpelling = (token: string): Concept | undefined => BY_SPELLING.get(token)
export const conceptByKey = (key: string): Concept | undefined => BY_KEY.get(key)
export const isWeakSavings = (key: string): boolean => WEAK_SAVINGS.has(key)
export const isVerbDo = (key: string, previousKey: string | undefined): boolean =>
  key === 'do' && previousKey !== undefined && VERB_STEMS.has(previousKey)

/** One typo is forgiven on words of five letters or more. */
export function conceptByFuzzyKey(key: string): Concept | undefined {
  if (key.length < FUZZY_MIN) return undefined
  return LONG_KEYS.find(([known]) => Math.abs(known.length - key.length) <= 1 && editDistance(known, key) <= 1)?.[1]
}

/** The phrase starting at `index`, if any. */
export function phraseAt(keys: readonly string[], index: number): { concept: Concept; length: number } | undefined {
  const hit = PHRASE_KEYS.find((p) => p.keys.every((key, j) => keys[index + j] === key))
  return hit && { concept: hit.concept, length: hit.keys.length }
}
