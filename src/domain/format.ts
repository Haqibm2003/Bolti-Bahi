/** Deterministic Indian formatting (no Intl, so tests and browsers agree). */

/** 4200 → "4,200", 100000 → "1,00,000" (Indian grouping). */
export function num(n: number): string {
  const sign = n < 0 ? '-' : ''
  const digits = String(Math.abs(Math.round(n)))
  if (digits.length <= 3) return sign + digits
  const last3 = digits.slice(-3)
  const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')
  return `${sign}${rest},${last3}`
}

/** 4200 → "₹4,200" */
export function rupees(n: number): string {
  return n < 0 ? `-₹${num(-n)}` : `₹${num(n)}`
}

const MONTHS_HI = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर']
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS_HI = ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार']
const DAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

function parts(isoDate: string): { y: number; m: number; d: number; dow: number } {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number)
  return { y, m, d, dow: new Date(Date.UTC(y, m - 1, d)).getUTCDay() }
}

/** "2026-11-29" → "29 नवंबर 2026" */
export function dateHi(isoDate: string): string {
  const { y, m, d } = parts(isoDate)
  return `${d} ${MONTHS_HI[m - 1]} ${y}`
}

/** "2026-11-29" → "29 Nov 2026" */
export function dateEn(isoDate: string): string {
  const { y, m, d } = parts(isoDate)
  return `${d} ${MONTHS_EN[m - 1]} ${y}`
}

/** "2026-11" → "नवंबर 2026" */
export function monthHi(yearMonth: string): string {
  const [y, m] = yearMonth.split('-').map(Number)
  return `${MONTHS_HI[m - 1]} ${y}`
}

/** "2026-11" → "Nov 2026" */
export function monthEn(yearMonth: string): string {
  const [y, m] = yearMonth.split('-').map(Number)
  return `${MONTHS_EN[m - 1]} ${y}`
}

export function weekdayHi(isoDate: string): string {
  return DAYS_HI[parts(isoDate).dow]
}

export function weekdayEn(isoDate: string): string {
  return DAYS_EN[parts(isoDate).dow]
}

/** Local calendar date as yyyy-mm-dd. */
export function todayISO(now: Date = new Date()): string {
  const pad = (v: number) => String(v).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}
