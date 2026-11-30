/**
 * "पहली / first" and "दूसरी / second" as answers to "सविता देवी या सरिता देवी?".
 * The parser has no intent for them, so the engine looks at the heard text itself.
 */
const ORDINALS: readonly (readonly string[])[] = [
  ['पहली', 'पहला', 'पहले', 'पहिला', 'पहिली', 'first', 'pehli', 'pahli', 'pehla', 'pahla', 'pehle', 'pahle', '1st'],
  ['दूसरी', 'दूसरा', 'दूसरे', 'दुसरी', 'दुसरा', 'second', 'doosri', 'dusri', 'doosra', 'dusra', 'doosre', 'dusre', '2nd'],
]

/** 0 for "first", 1 for "second", from the first alternative that names one. */
export function ordinalIn(alternatives: string[]): number | undefined {
  for (const text of alternatives) {
    const words = text.normalize('NFC').toLowerCase().split(/[\s\p{P}]+/u)
    const index = ORDINALS.findIndex((forms) => words.some((word) => forms.includes(word)))
    if (index !== -1) return index
  }
  return undefined
}
