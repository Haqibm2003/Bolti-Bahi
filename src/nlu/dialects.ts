/**
 * Bhojpuri, Awadhi and Maithili: the words that differ from Hindi for the same command. These
 * share Devanagari with Hindi, so Hindi registers first and keeps every spelling and sound they share.
 * Sentences mix freely: "सवितवा के किस्ती पाँच सइ जमा कइली", "गीता नाहीं आईं", "रेखा नै एली".
 */
import type { Concept } from './lexicon'

export const DIALECT_WORDS: Partial<Record<Concept, string>> = {
  savings: 'बचतिया जमवा',
  repayment: 'किस्ती किसत किसतिया लौटवली लौटवलस लौटइली चुकवली चुकवलस चुकइली चुकौलक चुकौलथि घुरौलक घुरौलथि वापिस',
  loan: 'करजा करज करजवा उधारी रिन',
  start: 'सुरू सुरु',
  close: 'खतम ओरा ओराइल',
  meeting: 'बइठक बइठकी बैसक',
  yes: 'हँ हव बेस',
  no: 'नाहीं नाहिं नहि नै नइ नइखे नइखी',
  came: 'आइल आइली अइली अइलीं अइलें आईं आयल एली एलथि एलीह अएली',
  balance: 'हिसबवा केतना कतना कतेक बताईं बतावा बतावऽ बताव बताउ बताऊ कहू',
  undo: 'हटाईं हटावा मेटाव मेटा मेटाईं',
  help: 'मदत',
  who: 'कउन केकर केकरा ककर कोन',
  box: 'पेटिया बकसा',
  cancel: 'छोड़ीं छोड़ू छोड़ि',
  replace: 'बदलीं बदलू',
  add: 'जोड़ीं जोड़ू',
  filler:
    'बा बाटे बाड़े बाड़ी हउए हवे रहल अछि छै छथि छी हय कइनी कइली कइलस कइलें कइले किहिस किहिन केलक केलथि केलनि ' +
    'दिहली दिहलस दिहले दिहिस दिहिन देलक देलथि देलनि देले लेलक हमार हमर हमरा रुपइया रुपैया टका टाका सँ कें केँ प',
}

/** Phrases a dialect says in more than one word. */
export const DIALECT_PHRASES: readonly (readonly [Concept, string])[] = [
  ['repeat', 'फेर से'],
  ['repeat', 'फेनु सँ'],
  ['repeat', 'फेनु से'],
  ['cancel', 'रहे दीं'],
  ['cancel', 'रहे दिअ'],
]

/** Number words that differ from Hindi: दू/दुइ (2), तीनि (3), चारि (4), छव (6), सइ/सय (100). */
export const DIALECT_NUMBERS: readonly { words: string; value: number; multiplier?: boolean }[] = [
  { words: 'एगो', value: 1 },
  { words: 'दू दुइ दुई', value: 2 },
  { words: 'तीनि', value: 3 },
  { words: 'चारि', value: 4 },
  { words: 'छव', value: 6 },
  { words: 'सइ सै सय', value: 100, multiplier: true },
]
