/** A whole meeting as spoken lines, so anyone without a microphone can watch the real parser and engine work. */
export interface DemoLine {
  say: string
  /** What this line shows, in English. */
  note: string
}

export const DEMO_START = 'बैठक शुरू करो'

export const DEMO_SCRIPT: readonly DemoLine[] = [
  { say: DEMO_START, note: 'Start the meeting' },
  { say: 'सविता, बचत सौ, किस्त चार सौ', note: 'Savita: savings 100, instalment 400 (a mistake)' },
  { say: 'नहीं', note: 'She hears the mistake and says no' },
  { say: 'किस्त', note: 'Only the instalment is wrong' },
  { say: 'पाँच सौ', note: 'She corrects it to 500' },
  { say: 'हाँ', note: 'Nothing is saved until this yes' },
  { say: 'Meena saving hundred, installment five hundred', note: 'The same kind of entry, in mixed Hindi and English' },
  { say: 'हाँ', note: 'Saved' },
  { say: 'रेखा को पाँच हज़ार का कर्ज़', note: 'A new loan of 5,000 for Rekha' },
  { say: 'हाँ', note: 'The group approves aloud' },
  { say: 'गीता नहीं आई', note: 'Geeta is absent' },
  { say: 'हाँ', note: 'Saved' },
  { say: 'सविता का हिसाब बताओ', note: 'Anyone can ask for her balance' },
  { say: 'बैठक बंद करो', note: 'Close the meeting' },
  { say: 'हाँ', note: 'Members with no entry are marked absent' },
  { say: 'पेटी में दो सौ', note: 'First count: 200 short, so every entry is replayed' },
  { say: 'चार सौ', note: 'Counted again: the cash matches' },
]
