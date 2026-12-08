const MAX_CHARS = 400

/** NFC, lower case, ASCII digits, no ₹ or thousands commas, punctuation as spaces. */
export function normalize(text: string): string {
  return text
    .slice(0, MAX_CHARS)
    .normalize('NFC')
    .toLowerCase()
    .replace(/[​-‍﻿]/g, '')
    // Digits of every Indian script (०-९, ௦-௯, ౦-౯, ൦-൯ …) sit at 0x66 in their block.
    .replace(/[०-९০-৯੦-੯૦-૯୦-୯௦-௯౦-౯೦-೯൦-൯]/g, (d) =>
      String((d.charCodeAt(0) & 0x7f) - 0x66),
    )
    .replace(/(\d),(?=\d)/g, '$1')
    .replace(/(\d)([^\d\s.])/g, '$1 $2')
    .replace(/([^\d\s.])(\d)/g, '$1 $2')
    .replace(/\.(?!\d)|(?<!\d)\./g, ' ')
    .replace(/[^\p{L}\p{M}\p{N}.\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function tokenize(text: string): string[] {
  const clean = normalize(text)
  return clean ? clean.split(' ') : []
}
