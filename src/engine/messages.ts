/**
 * Every line the app says (SPEC §5) as a { hi, en } pair: Hindi is spoken and shown,
 * English is the optional caption. Hindi reads amounts as digits ("4,200 रुपये"),
 * captions use the rupee sign ("₹4,200"). Names: Devanagari in hi, Latin in en.
 */
import type { Entry, MeetingTotals, Member, MemberBalance, Say, Slot } from '../contracts'
import { dateEn, dateHi, num, rupees } from '../domain/format'

/** The money columns a line can describe. */
type Amounts = Pick<Entry, 'present' | 'savings' | 'repayment' | 'loanGiven'>

const line = (hi: string, en: string): Say => ({ hi, en })

const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

/** ["a", "b", "c"] → "a, b या c" */
function either(items: string[], or: string): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${or} ${items.at(-1)}`
}

/** Joins the parts whose condition holds, in both languages. */
function joinParts(parts: [include: boolean, hi: string, en: string][]): Say {
  const kept = parts.filter(([include]) => include)
  return line(kept.map(([, hi]) => hi).join(', '), kept.map(([, , en]) => en).join(', '))
}

/* ───────────── meeting ───────────── */

export const start = (cash: number): Say =>
  line(`बैठक शुरू। पेटी में ${num(cash)} रुपये हैं। पहला नाम बोलिए।`, `Meeting started. The box has ${rupees(cash)}. Say the first name.`)

export const alreadyOpen = (): Say => line('बैठक पहले से चल रही है। नाम बोलिए।', 'A meeting is already open. Say a name.')

export const noMeeting = (): Say =>
  line('पहले बैठक शुरू कीजिए। बोलिए: बैठक शुरू करो।', 'Start the meeting first. Say: baithak shuru karo.')

/* ───────────── entries ───────────── */

/**
 * "सविता देवी। बचत 100 रुपये, किस्त 500 रुपये, कर्ज़ बाकी 3,500। सही है?"
 * Savings is read when > 0 or when there is no instalment; the loan left when it is > 0
 * or an instalment is being paid.
 */
export function readback(member: Member, savings: number, repayment: number, loanLeft: number, interest = 0): Say {
  const instalment = `किस्त ${num(repayment)} रुपये`
  const instalmentEn = `instalment ${rupees(repayment)}`
  const parts = joinParts([
    [savings > 0 || repayment === 0, `बचत ${num(savings)} रुपये`, `savings ${rupees(savings)}`],
    [repayment > 0 && interest === 0, instalment, instalmentEn],
    [repayment > 0 && interest > 0, `${instalment}, जिसमें ब्याज ${num(interest)}`, `${instalmentEn}, of which interest ${rupees(interest)}`],
    [loanLeft > 0 || repayment > 0, `कर्ज़ बाकी ${num(loanLeft)}`, `loan left ${rupees(loanLeft)}`],
  ])
  return line(`${member.name}। ${parts.hi}। सही है?`, `${member.nameLatin}. ${capitalise(parts.en)}. Is that right?`)
}

export const saved = (): Say => line('दर्ज हो गया।', 'Saved.')

export const askSavings = (): Say => line('कितनी बचत?', 'How much savings?')
export const askRepayment = (): Say => line('कितनी किस्त?', 'How much instalment?')
export const askLoan = (): Say => line('कितना कर्ज़?', 'How much loan?')

const ASK: Record<Slot, () => Say> = { savings: askSavings, repayment: askRepayment, loan: askLoan }

/** askSavings / askRepayment / askLoan for a slot. */
export const askFor = (slot: Slot): Say => ASK[slot]()

export const askMemberFor = (member: Member): Say =>
  line(`${member.name}। कितनी बचत?`, `${member.nameLatin}. How much savings?`)

export const askMember = (): Say => line('किसका? नाम बोलिए।', 'Whose? Say the name.')

/** "सविता देवी या सरिता देवी?" (more than two: "a, b या c?"). */
export const chooseMember = (candidates: Member[]): Say =>
  line(`${either(candidates.map((m) => m.name), 'या')}?`, `${either(candidates.map((m) => m.nameLatin), 'or')}?`)

export const unknownMember = (): Say =>
  line('यह नाम सूची में नहीं है। फिर से बोलिए।', 'That name is not on the list. Please say it again.')

export const whichSlot = (amount: number): Say =>
  line(`${num(amount)} रुपये — बचत या किस्त?`, `${rupees(amount)}: savings or instalment?`)

export const whichField = (): Say =>
  line('क्या बदलना है: नाम, बचत या किस्त?', 'What should change: name, savings or instalment?')

export const unusual = (amount: number): Say => line(`${num(amount)} रुपये, पक्का?`, `${rupees(amount)}, are you sure?`)

export const overRepay = (loan: number): Say =>
  line(
    `कर्ज़ और ब्याज मिलाकर केवल ${num(loan)} रुपये बाकी हैं। कितनी किस्त?`,
    `Only ${rupees(loan)} is owed, loan and interest together. How much instalment?`,
  )

export const noLoan = (member: Member): Say =>
  line(`${member.name} का कोई कर्ज़ बाकी नहीं है।`, `${member.nameLatin} has no loan left.`)

export const loanConfirm = (member: Member, amount: number): Say =>
  line(
    `${member.name} को ${num(amount)} रुपये का कर्ज़। समूह की मंज़ूरी है?`,
    `Loan of ${rupees(amount)} to ${member.nameLatin}. Does the group approve?`,
  )

export const lowCash = (cash: number): Say => line(`पेटी में अभी ${num(cash)} रुपये हैं।`, `The box now has ${rupees(cash)}.`)

export const absentConfirm = (member: Member): Say =>
  line(`${member.name} गैरहाज़िर। सही है?`, `${member.nameLatin} absent. Is that right?`)

export const alreadyRecorded = (member: Member): Say =>
  line(`${member.name} की एंट्री पहले से है।`, `${member.nameLatin} already has an entry.`)

export const editOrAdd = (member: Member): Say =>
  line(`${member.name} की एंट्री पहले से है। बदलें या जोड़ें?`, `${member.nameLatin} already has an entry. Replace or add?`)

/* ───────────── balance ───────────── */

export const balance = (member: Member, savings: number, loan: number): Say =>
  line(
    `${member.name}। कुल बचत ${num(savings)} रुपये। कर्ज़ बाकी ${num(loan)} रुपये।`,
    `${member.nameLatin}. Total savings ${rupees(savings)}. Loan left ${rupees(loan)}.`,
  )

export const balanceNoLoan = (member: Member, savings: number): Say =>
  line(
    `${member.name}। कुल बचत ${num(savings)} रुपये। कोई कर्ज़ बाकी नहीं।`,
    `${member.nameLatin}. Total savings ${rupees(savings)}. No loan left.`,
  )

export const balanceWithInterest = (member: Member, savings: number, loan: number, interest: number): Say =>
  line(
    `${member.name}। कुल बचत ${num(savings)} रुपये। कर्ज़ बाकी ${num(loan)} रुपये, ब्याज बाकी ${num(interest)} रुपये।`,
    `${member.nameLatin}. Total savings ${rupees(savings)}. Loan left ${rupees(loan)}, interest due ${rupees(interest)}.`,
  )

/** The passbook summary: `balance`, with interest due when there is some, or `balanceNoLoan` when nothing is owed. */
export const balanceLine = (member: Member, b: MemberBalance): Say =>
  b.interestDue > 0
    ? balanceWithInterest(member, b.savings, b.loan, b.interestDue)
    : b.loan > 0
      ? balance(member, b.savings, b.loan)
      : balanceNoLoan(member, b.savings)

/* ───────────── undo, cancel, repeat ───────────── */

export const undoConfirm = (member: Member): Say =>
  line(`${member.name} की आख़िरी एंट्री हटाएँ?`, `Remove ${member.nameLatin}'s last entry?`)

/** Not in the SPEC table: undoing a change that covers several members (marking the rest absent). */
export const undoConfirmLast = (): Say => line('पिछला बदलाव हटाएँ?', 'Undo the last change?')

export const undone = (): Say => line('हटा दिया।', 'Removed.')
export const nothingToUndo = (): Say => line('हटाने के लिए कुछ नहीं है।', 'Nothing to undo.')
export const cancelled = (): Say => line('ठीक है, रद्द।', 'Okay, cancelled.')
export const nothingToRepeat = (): Say => line('अभी कुछ नहीं कहा।', 'Nothing to repeat yet.')

/* ───────────── not understood ───────────── */

export const silence = (): Say => line('आवाज़ नहीं आई, फिर से बोलिए।', "I didn't hear anything. Please say it again.")

export const notUnderstood = (): Say =>
  line('समझ नहीं आया। जैसे बोलिए: सविता, बचत सौ।', "I didn't understand. Try: Savita, bachat sau.")

export const yesNo = (): Say => line('हाँ या नहीं बोलिए।', 'Please say yes or no.')
export const keypadFallback = (): Say => line('कीपैड से भर दीजिए।', 'Please use the keypad.')

export const help = (): Say =>
  line(
    'बोल सकते हैं: सविता बचत सौ किस्त पाँच सौ। रेखा को पाँच हज़ार का कर्ज़। गीता नहीं आई। सविता का हिसाब बताओ। पिछला हटाओ। बैठक बंद करो।',
    'You can say: Savita bachat sau kisht paanch sau. Rekha ko paanch hazaar ka karz. Geeta nahi aayi. Savita ka hisaab batao. Pichhla hatao. Baithak band karo.',
  )

export const micBlocked = (): Say =>
  line('माइक की अनुमति नहीं मिली। कीपैड से चलाइए।', 'Microphone permission was denied. Please use the keypad.')

export const speechOffline = (): Say =>
  line('इंटरनेट नहीं है, आवाज़ पहचान बंद है। कीपैड से चलाइए।', 'No internet, so voice recognition is off. Please use the keypad.')

export const speechUnsupported = (): Say =>
  line(
    'इस ब्राउज़र में आवाज़ पहचान नहीं है। कीपैड या टाइप से चलाइए।',
    'This browser has no voice recognition. Please use the keypad or type.',
  )

/* ───────────── questions (पूछिए) ───────────── */

const namesHi = (members: Member[]): string => members.map((m) => m.name).join(', ')
const namesEn = (members: Member[]): string => members.map((m) => m.nameLatin).join(', ')

export const cashAnswer = (cash: number): Say =>
  line(`पेटी में ${num(cash)} रुपये होने चाहिए।`, `The box should hold ${rupees(cash)}.`)

export const savingsAnswer = (savings: number): Say =>
  line(`समूह की कुल बचत ${num(savings)} रुपये है।`, `The group's total savings are ${rupees(savings)}.`)

export const loansAnswer = (total: number, top: Member, topLoan: number): Say =>
  line(
    `सदस्यों पर कुल ${num(total)} रुपये कर्ज़ बाकी है। सबसे ज़्यादा ${top.name} पर: ${num(topLoan)} रुपये।`,
    `Members owe ${rupees(total)} in all. ${top.nameLatin} owes the most: ${rupees(topLoan)}.`,
  )

export const noLoans = (): Say => line('अभी किसी पर कर्ज़ बाकी नहीं है।', 'No loans are outstanding.')

export const absentAnswer = (date: string, absent: Member[]): Say =>
  absent.length === 0
    ? line(`${dateHi(date)} की बैठक में सब आए।`, `Everyone came to the meeting on ${dateEn(date)}.`)
    : line(`${dateHi(date)} की बैठक में गैरहाज़िर: ${namesHi(absent)}।`, `Absent on ${dateEn(date)}: ${namesEn(absent)}.`)

export const pendingAnswer = (pending: Member[]): Say =>
  pending.length === 0
    ? line('सबकी एंट्री हो गई।', 'Everyone is recorded.')
    : line(`अभी ${num(pending.length)} की एंट्री बाकी है: ${namesHi(pending)}।`, `Still to record (${pending.length}): ${namesEn(pending)}.`)

export const meetingAnswer = (date: string, totals: MeetingTotals): Say =>
  line(
    `${dateHi(date)} की बैठक: बचत ${num(totals.savings)}, किस्त ${num(totals.repayment)}, नया कर्ज़ ${num(totals.loanGiven)} रुपये। ${num(totals.present)} सदस्य आए।`,
    `Meeting on ${dateEn(date)}: savings ${rupees(totals.savings)}, instalments ${rupees(totals.repayment)}, new loans ${rupees(totals.loanGiven)}. ${totals.present} members came.`,
  )

export const membersAnswer = (count: number): Say =>
  line(`समूह में ${num(count)} सदस्य हैं।`, `The group has ${count} members.`)

export const noMeetingYet = (): Say => line('अभी तक कोई बैठक नहीं हुई।', 'No meeting has been held yet.')

export const askHow = (): Say =>
  line(
    'पूछिए, जैसे: पेटी में कितने रुपये हैं? सबसे ज़्यादा कर्ज़ किसका है? कौन नहीं आया?',
    'Ask, for example: How much is in the box? Who owes the most? Who was absent?',
  )

/* ───────────── closing ───────────── */

export const closeMissing = (members: Member[]): Say =>
  line(
    `${num(members.length)} सदस्यों की एंट्री नहीं हुई: ${members.map((m) => m.name).join(', ')}। इन्हें गैरहाज़िर मानकर बंद करें?`,
    `${num(members.length)} members have no entry: ${members.map((m) => m.nameLatin).join(', ')}. Mark them absent and close?`,
  )

export const closeTotals = (totals: Pick<MeetingTotals, 'savings' | 'repayment' | 'loanGiven'>, expected: number): Say =>
  line(
    `बचत ${num(totals.savings)}। किस्त ${num(totals.repayment)}। नया कर्ज़ ${num(totals.loanGiven)}। पेटी में ${num(expected)} रुपये होने चाहिए। गिनकर बताइए।`,
    `Savings ${rupees(totals.savings)}. Instalments ${rupees(totals.repayment)}. New loans ${rupees(totals.loanGiven)}. The box should have ${rupees(expected)}. Please count and tell me.`,
  )

export const cashMatch = (): Say => line('हिसाब मिल गया। बैठक बंद।', 'The accounts match. Meeting closed.')
export const cashShort = (diff: number): Say => line(`${num(diff)} रुपये कम हैं।`, `${rupees(diff)} short.`)
export const cashExtra = (diff: number): Say => line(`${num(diff)} रुपये ज़्यादा हैं।`, `${rupees(diff)} extra.`)

/** cashShort or cashExtra, by how far the count is from what the books expect. */
export const cashDifference = (counted: number, expected: number): Say =>
  counted < expected ? cashShort(expected - counted) : cashExtra(counted - expected)

/** "सविता देवी: बचत 100, किस्त 500।" — zero parts left out; absent members say so. */
export function replayLine(member: Member, entry: Amounts): Say {
  if (!entry.present) return line(`${member.name}: गैरहाज़िर।`, `${member.nameLatin}: absent.`)
  const { savings, repayment, loanGiven } = entry
  const parts = joinParts([
    [savings > 0 || repayment + loanGiven === 0, `बचत ${num(savings)}`, `savings ${rupees(savings)}`],
    [repayment > 0, `किस्त ${num(repayment)}`, `instalment ${rupees(repayment)}`],
    [loanGiven > 0, `कर्ज़ ${num(loanGiven)}`, `loan ${rupees(loanGiven)}`],
  ])
  return line(`${member.name}: ${parts.hi}।`, `${member.nameLatin}: ${parts.en}.`)
}

/** The absent members of a replay, in one line: they carry no money to check. */
export const replayAbsent = (members: Member[]): Say => line(`गैरहाज़िर: ${namesHi(members)}।`, `Absent: ${namesEn(members)}.`)

export const mismatchNext = (): Say =>
  line('दोबारा गिनकर बताइए, या बोलिए: ऐसे ही बंद करो।', 'Count again and tell me, or say: close anyway.')

export const closedWithDiff = (): Say => line('अंतर दर्ज करके बैठक बंद।', 'Closed with the difference noted.')

/* ───────────── members ───────────── */

export const addMemberConfirm = (name: string, nameLatin: string): Say =>
  line(`${name} को नया सदस्य जोड़ें?`, `Add ${nameLatin} as a new member?`)

export const memberExists = (name: string, nameLatin: string): Say =>
  line(
    `${name} पहले से समूह में हैं। कोई और हों तो नाम के साथ पहचान जोड़िए, जैसे बड़ी या छोटी।`,
    `${nameLatin} is already in the group. If this is someone else, add something to tell them apart.`,
  )
export const addMemberHow = (): Say =>
  line('नए सदस्य का नाम साथ में बोलिए, जैसे: नया सदस्य कविता देवी।', "Say the new member's name too, for example: new member Kavita Devi.")

export const memberAdded = (name: string, nameLatin: string, count: number): Say =>
  line(`${name} समूह में जुड़ गईं। अब ${count} सदस्य हैं।`, `${nameLatin} has joined. The group now has ${count} members.`)

export const groupFull = (max: number): Say =>
  line(`समूह में ${max} से ज़्यादा सदस्य नहीं हो सकते।`, `A group can have at most ${max} members.`)
