# Bolti Bahi — build spec

Source of truth for every module. Types live in `src/contracts.ts`; ledger maths in `src/domain/ledger.ts`; formatting in `src/domain/format.ts`. Do not change those three files: if a contract truly must change, say so in your final report instead.

## 1. Product

A mobile web app where a women's self-help group (SHG) in rural India keeps its weekly meeting accounts by voice, in Hindi. Members speak their own entry; the app reads it back; nothing is saved without a spoken "हाँ". At close the app states the cash that should be in the box and the treasurer counts it aloud.

Users: 10–15 village women, many cannot read, one shared cheap Android phone (Chrome), noisy courtyard, patchy data. Hindi with Bhojpuri, Maithili, Awadhi accents; English words mixed in ("loan", "saving", "hundred"). UI text is Hindi (Devanagari); English captions are optional (judges may not read Hindi).

Hackathon constraints (must hold): runs with `docker compose up` on port 3000; no secret keys, no backend, no login; no network calls except the browser's own speech service; never store audio.

## 2. Code rules

- TypeScript 7, `tsc -b` strict-ish config: `erasableSyntaxOnly` (no `enum`, no `namespace`, no constructor parameter properties), `verbatimModuleSyntax` (use `import type` for types), `noUnusedLocals`, `noUnusedParameters`. Extensionless relative imports (`'../contracts'`).
- Pure functions for domain, NLU and engine: no `Date.now()`, no `Math.random()`, no DOM. Time and ids come in through arguments (`EngineContext`).
- Tests: Vitest 5 (`import { describe, it, expect } from 'vitest'`), files `*.test.ts` next to the code. UI tests that need a DOM start with `// @vitest-environment jsdom`.
- Run only your own tests while other modules are being written: `npx vitest run src/<your-folder>`. Type-check with `npx tsc -b`; errors in files you do not own may be other agents' work in progress — ignore those, fix yours.
- Small, named, well-typed modules. Comments only where intent is not obvious. No dead code.

## 3. Domain

Amounts are whole rupees, never negative, max ₹10,00,000. Cash lives in the group's box: expected cash = opening cash + savings + repayments − loans given. A meeting's closing cash is the counted cash (or expected, if never counted); it becomes the next meeting's opening cash. One entry per member per meeting. All in `ledger.ts` already.

### Loan interest (`src/domain/loans.ts`)

The group sets `loanTerms`: a monthly rate in percent (0–5, at most two decimals; 0 = none), a method, and a term in months (1–60). Each meeting copies the group's terms when it starts, so changing them later applies from the next meeting and never rewrites the past. Per member, meeting by meeting (`loanAccount`):

- Interest accrues for the days since the previous meeting (or the opening date), a month = 30 days, charged in whole rupees at the meeting: `round(basis × rate × days / 3000)`. Basis: **reducing** = principal still owed; **flat** = the amount lent in the current loan (opening loan + loans given since the balance was last zero).
- Principal falls due at `lent ÷ months` a month, accrued the same way (`principalDemand`); unpaid demand carries as `principalDue` (overdue), never above the principal.
- A loan given at the meeting is added before the instalment. `payable` = principal + interest due; an instalment above it is refused. The instalment pays interest due first, then principal. Unpaid interest carries forward without interest on it.
- `memberBalance` = { savings, loan: principal, interestDue }. `groupTotals` adds `interestDue` and `interestEarned` (interest paid since the move to the app). Identity: opening cash + opening loans + savings + interest earned = cash + loans.
- Books saved before loan terms existed read as no interest and weekly meetings.

### Monthly grading (`src/domain/grading.ts`)

The state's "SHG Grading Format: Monthly Grading" (DAY-NRLM, as in the Tripura SRLM guiding note), from closed meetings in a calendar month. Marks = percentage (rounded down, capped at 100) × max ÷ 100, to one decimal.

| # | Indicator | Max | Percentage |
|---|---|---|---|
| 1 | Regularity of meetings | 10 | held ÷ due (`schedule`: weekly 4, fortnightly 2, monthly 1) |
| 2 | Attendance | 10 | present ÷ (members × held) |
| 3 | Savings | 10 | Σ min(savings, usual) ÷ (usual × members × held) |
| 4 | Books updated | 10 | 100 if at least one meeting closed and none left open in the month |
| 5 | Principal repayment by members | 30 | principal paid (capped at what was due, per member) ÷ (overdue at month start + due at the month's meetings); 100 when nothing was due |
| 6 | Interest repayment by members | 30 | the same for interest |

Indicators 7 (repayment to the federation) and 8 (bank loan repayment) are not kept in the app, so they are left out and 5 and 6 carry 30 marks each, the weights the state sheet gives when 7 and 8 do not apply. Grade on the total, rounded down: 90–100 A+ (उत्कृष्ट), 80–89 A (अच्छा), 70–79 B+ (संतोषजनक), 60–69 B (ध्यान देना है), below 60 C (तुरंत ध्यान देना है). The Books tab opens on the newest month with a closed meeting.

### Meeting seals (`src/domain/seal.ts`, `sha256.ts`)

`closeMeeting` stores `meeting.seal` = SHA-256 (pure TypeScript, FIPS 180-4 vectors in tests) of a JSON array, fields listed explicitly: the previous link, id, number, date, opening cash, loan terms, every entry (id, member, present, savings, repayment, loan given, time, source), counted cash, closed time, mismatch accepted. The first link is the genesis: SHA-256 of the group id, opening date, opening cash and the non-zero opening balances (locked at the first meeting; renaming the group or adding a member changes nothing). Each meeting is checked against the seal stored on the meeting before it, so a break names the meeting that changed; re-sealing a changed meeting breaks the next one. `checkSeals` → per-meeting `sealed | broken | unsealed | open`. Storage accepts only 64 lowercase hex digits and no seal on an open meeting; a seal that does not match still loads and is shown as broken. Books from before seals load as unsealed; later meetings seal on. Minutes end with "मुहर: 3F9A-0C21" (first 8 hex digits) or "मुहर 3F9A-0C21 टूटी: बंद होने के बाद यह बैठक बदली गई"; the Books minutes tab opens with a seal summary.

### Backup sync (`src/domain/sync.ts`)

`compareBooks(phone, file)`: `added` (unknown group), `updated` (the phone's closed meetings are an exact prefix of the file's, compared by content; 0 new meetings when only group details changed), `same`, `older`, `conflict` (differs at closed meeting n, or 0 for the opening), `busy` (a meeting is open on the phone). Only `added` and `updated` are taken; an open meeting in the file is left out. `collectBackups(files)` applies this per file, stores the shelf once, and lets the untouched sample make way for the first real group. `backupMessage` is the share text: group, meetings, last date and newest seal code.

### Dashboard (`src/domain/federation.ts`, `sampleGroups.ts`)

Per group for a month: grading, savings, loans out, overdue principal (Σ `principalDue`) and members overdue, interest due, cash, seals. Alerts: seal broken (bad); grade C (bad) or B (warn); overdue instalments (bad when over a quarter of loans out); a meeting open since an earlier day; no meetings yet; no meeting for more than 10 / 18 / 35 days (weekly / fortnightly / monthly); cash short or extra at the last counted close. Sorted by alerts (bad 10, warn 1), then grade total. Month = the newest month with a closed meeting in any group. Practice set (never stored, as of 1 Dec 2026): Lakshmi seed A+ 94.6, Durga C 39 (two meetings, absences, ₹952 overdue, 16 days without a meeting), Parvati A+ with meeting 3 edited after closing, Saraswati A 82.9 (₹200 short at meeting 4), Ganga monthly A+ 100.

### LokOS entry sheet (`src/domain/lokos.ts`)

CSV, UTF-8 with BOM, CRLF: Group, Group (Hindi), Village, Meeting no, Meeting date, Member, Member (Hindi), Attendance (P/A), Compulsory savings (min(savings, usual)), Voluntary savings, Principal repaid, Interest paid, Loan given, Loan outstanding after, Interest due after, Seal. One row per member per closed meeting in the month; members with no entry are A with zeros. Fields with comma, quote or line break are quoted; a leading = + - @ gets an apostrophe. File: `lokos-entry-sheet-2026-11-<group>.csv` or `…-all-groups.csv`.

### Seed data (`src/domain/seed.ts`, exact)

Group `लक्ष्मी स्वयं सहायता समूह` / `Lakshmi Swayam Sahayata Samooh`, village `मधुबनी` / `Madhubani`, usual savings ₹100, id `g-lakshmi`, weekly meetings, loans at 1% a month on the reducing balance over 12 months.

| id | name | nameLatin | aliases |
|---|---|---|---|
| m01 | सविता देवी | Savita Devi | Sabita |
| m02 | सरिता देवी | Sarita Devi | |
| m03 | मीना देवी | Meena Devi | Mina |
| m04 | कमला देवी | Kamla Devi | Kamala |
| m05 | रेखा देवी | Rekha Devi | |
| m06 | गीता देवी | Geeta Devi | Gita |
| m07 | सुनीता देवी | Sunita Devi | |
| m08 | अनीता देवी | Anita Devi | |
| m09 | पुष्पा देवी | Pushpa Devi | |
| m10 | राधा देवी | Radha Devi | |
| m11 | शांति देवी | Shanti Devi | Santi |
| m12 | उषा देवी | Usha Devi | |

Opening (paper books carried over) on `2026-10-25`: cash ₹1,400; every member savings ₹1,600; loans: Meena ₹7,000, Kamla ₹10,800, everyone else ₹0.

Four closed weekly meetings, all 12 present, each member saves ₹100, counted cash = expected cash:

| # | date | other entries | closing cash |
|---|---|---|---|
| 1 | 2026-11-01 | Meena repays 500 | 3,100 |
| 2 | 2026-11-08 | Meena repays 500 | 4,800 |
| 3 | 2026-11-15 | Kamla repays 500 | 6,500 |
| 4 | 2026-11-22 | Kamla repays 500; Savita gets a new loan of 4,000 | 4,200 |

Result today: every member has saved ₹2,000; loans Savita ₹4,000, Meena ₹6,031 (₹28 interest due: she stopped paying after two weeks), Kamla ₹9,899; interest earned ₹130; cash in box ₹4,200. November grades A+ (94.6/100). Seed entries use `source: 'seed'` and deterministic ids/timestamps.

## 4. Language understanding (`src/nlu/`)

`parseUtterance(text, members): ParseResult` and `parseBest(alternatives, members): ParseResult` (highest confidence wins; ties keep the earlier alternative). Must handle Devanagari, romanised Hindi, English and any mix, in any case and with any punctuation (`। , . ? ! ₹ -`).

### Normalisation

1. NFC, lowercase, Devanagari digits `०–९` → `0–9`, strip `₹`, join digit groups (`4,200` → `4200`), punctuation → spaces.
2. `transliterate(devanagari)` → simple Latin (inherent `a`, matras, virama, anusvara/chandrabindu → `n`, nukta forms, final-schwa deletion: `बचत` → `bachat`, `सविता` → `savita`, `किस्त` → `kist`).
3. `phoneticKey(latin)` merges spelling variants so lookups are spelling-proof: `aa→a ee→i ii→i oo→u uu→u`, aspirates drop `h` (`kh gh ch jh th dh ph bh` → `k g c j t d f b`), `sh→s`, `w→v`, `v→b`, `z→j`, `q→k`, collapse doubled letters, drop a final `a` on words longer than 3 letters. Both scripts end up in the same key space: `सविता`, `Savita`, `Sabita`, `सबिता` share a key.

### Numbers (`numbers.ts`)

Recognisers usually output digits (`500`), but words must work too.
- Digits, with or without commas, and Devanagari digits.
- Hindi words 1–99, every one (`एक दो तीन … निन्यानवे`), each in Devanagari and common Latin spellings (`paanch/panch/paach`, `chaar/char`, `bees/bis`, `pachaas/pachas`, `nabbe`, …). Matching goes through `phoneticKey`.
- English words: zero–nineteen, twenty…ninety, hundred, thousand, lakh/lakhs/lac, "and".
- Multipliers: `सौ/sau/hundred` ×100, `हज़ार/hazaar/hajar/thousand` ×1000, `लाख/lakh` ×1,00,000, combined the Indian way: `चार हज़ार दो सौ` = 4200, `एक लाख बीस हज़ार` = 120000, `4 हज़ार` = 4000, bare `सौ` = 100, bare `हज़ार` = 1000.
- Fractions: `डेढ़/dedh` = 1.5, `ढाई/dhai` = 2.5, `साढ़े/saadhe N` = N + 0.5, `सवा/sava N` = N + 0.25, `पौने/paune N` = N − 0.25, applied before the multiplier: `डेढ़ सौ` 150, `ढाई सौ` 250, `साढ़े तीन सौ` 350, `सवा सौ` 125, `पौने दो सौ` 175, `डेढ़ हज़ार` 1500, `साढ़े चार हज़ार` 4500. Results must be whole rupees.
- Segmentation: a new number starts when the next magnitude cannot continue the current one. `सौ पाँच सौ` → [100, 500]; `100 500` → [100, 500]; `एक हज़ार पाँच सौ` → [1500].
- Export `parseNumbers(tokens) → { value, start, end }[]` (token index spans) and `parseAmount(text) → number | null` (exactly one number in the text).

### Keywords (lexicon, matched by phonetic key; tolerate one edit on words ≥ 5 letters)

| meaning | words |
|---|---|
| savings | बचत, जमा, bachat, jama, saving, savings, save, deposit |
| repayment | किस्त, किश्त, वापसी, वापस, चुकाया, kisht, kist, qist, installment, instalment, emi, vaapsi, wapsi, wapas, repay, repayment |
| loan | कर्ज़, कर्ज, कर्जा, लोन, उधार, ऋण, karz, karza, karj, loan, udhaar, udhar |
| start | शुरू, चालू, आरंभ, shuru, chalu, start, begin |
| close | बंद, ख़त्म, खत्म, समाप्त, band, khatam, close, finish, end |
| meeting (optional filler) | बैठक, मीटिंग, baithak, meeting |
| yes | हाँ, हां, हा, जी, सही, ठीक, बिल्कुल, हो, haan, han, ha, ji, sahi, theek, thik, bilkul, yes, ok, okay |
| no | नहीं, नही, ना, न, गलत, ग़लत, मत, nahi, nahin, na, galat, no, mat |
| absent | गैरहाज़िर, गैरहाजिर, अनुपस्थित, absent, gairhaazir; or a name + no-word + `आई/आयी/आए/आया/aayi/aai/aaye/aaya` |
| balance | हिसाब, खाता, बैलेंस, कितना, hisaab, hisab, khata, balance, kitna |
| undo | हटाओ, मिटाओ, hatao, mitao, undo, (often with पिछला/pichhla/last) |
| repeat | दोबारा, फिर से बोलो, dobara, phir se, repeat, again |
| help | मदद, madad, help, क्या बोलूं |
| cancel | रद्द, छोड़ो, रहने दो, रुको, radd, chhodo, rehne do, ruko, cancel, stop |
| replace | बदलो, बदलें, बदल, badlo, badlein, badal, replace, change |
| add | जोड़ो, जोड़ें, जोड़, jodo, jodein, jod, add |
| name (field) | नाम, naam, name |
| filler (ignore) | को, का, की, के, ने, में, है, हैं, और, रुपये, रुपए, रुपया, रु, देवी, जी (inside a longer sentence), पेटी, बॉक्स, कैश, गिना, ko, ka, ki, ke, ne, mein, me, hai, hain, aur, rupaye, rupees, rupee, rs, devi, peti, box, cash, the, of, and |

### Other languages and dialects (`indicWords.ts`, `dialects.ts`)

- Marathi, Tamil, Telugu and Malayalam: concept words and number words per language, registered after Hindi and English (exact spelling always; by phonetic key only when the key has ≥ 4 letters). Any Indian script is mapped to Devanagari before keying (`src/i18n/script.ts`); Indic digits become ASCII. Name case endings (-ला, -வுக்கு, -కు, -യുടെ …) are taken off before matching; Tamil-script names compare voicing-blind.
- Bhojpuri, Awadhi and Maithili: their words for the same concepts (किस्ती, करजा, नाहीं, नै, आइल, एली, कहू, फेर से …), number words (एगो 1, दू/दुइ 2, तीनि 3, चारि 4, छव 6, सइ/सै/सय 100) and fond name forms (-वा → -ा, -िया → -ी: "सवितवा" = सविता).

### Member matching (`names.ts`)

Match tokens that are not keywords/numbers/fillers against each member's first name and aliases (Devanagari and Latin), by phonetic key with a normalised edit-distance score (1 = identical). Matched if score ≥ 0.75. Ambiguous if the best two members are both ≥ 0.75 and within 0.1 of each other (`सविता` alone is never ambiguous: exact key wins). A full name "सविता देवी" is fine (devi is filler).

### Intent rules, in precedence order

1. Empty → `unknown`.
1a. A new-member frame (`addMember.ts`) → `addMember` with the name, `''` when the name is missing: "नया सदस्य कविता देवी", "नई सदस्य कविता देवी जोड़ो", "कविता देवी को सदस्य बनाओ", "कविता देवी को समूह में जोड़िए", "add member Kavita Devi", "add Kavita Devi as a new member", "naya sadasya Kavita". ड़ with or without its dot. Digits or more than four words in the name → not this frame. Ordinary lines never match.
2. start word with no member → `startMeeting` ("बैठक शुरू करो", "meeting start", "शुरू करो").
3. close word with no member → `closeMeeting` ("बैठक बंद करो", "ऐसे ही बंद करो", "close").
4. undo / repeat / help / cancel phrases with no member and no amount → that intent.
4a. No member and no amount, with a question word (कौन/किसका, कितना, पूछिए, सबसे) → `ask` (`src/nlu/parse.ts` `questionOf`): who + absent (or no + came) → `absent`; who/most/total + loan → `loans`; who + left/no → `pending`; box → `cash`; members → `members`; today/meeting → `meeting`; total + savings → `savings`; total → `summary`; पूछिए alone → `how`. Answered in any mode by `src/engine/questions.ts`, read-only; while a question is pending it is asked again after the answer.
5. member + (absent word, or no-word followed by an aaya-word) → `absent`. "गीता नहीं आई" → absent, never `no`.
6. balance word → `balance` (member may be `none`: "मेरा हिसाब बताओ").
7. loan word, no repayment word, no savings word → `loan` with the nearest amount ("रेखा को पाँच हज़ार का कर्ज़", "Rekha ko loan 5000").
8. member and/or savings/repayment words and/or amounts → `entry`. Each amount attaches to the nearest keyword: keyword-then-number ("बचत सौ") first, else number-then-keyword ("सौ रुपये जमा"). A repayment word beats a loan word ("कर्ज़ की किस्त 500" → repayment 500). Unattached amounts go to `loose`; keywords without an amount go to `missing`.
9. replace / add word alone → `replace` / `add`.
10. A field word alone (नाम / बचत / किस्त / कर्ज़, 1–2 tokens) → `field`.
11. Yes / no words alone (≤ 3 tokens, nothing else meaningful) → `yes` / `no`. `ji` inside a longer sentence is filler.
12. A bare amount (number plus fillers like पेटी में, रुपये) → `amount`.
13. A bare member name → `member`.
14. Otherwise `unknown`.

Confidence: entry with matched member and ≥1 attached amount 0.95; addMember with a name 0.9, without 0.6; start/close/undo/repeat/help/cancel/absent/loan with member+amount 0.9; balance with member 0.9; yes/no 0.9; amount 0.8; member 0.7; partial entry/loan 0.6; unknown 0.

### Must-pass examples (members = seed)

| utterance | intent |
|---|---|
| बैठक शुरू करो | startMeeting |
| Baithak shuru karo | startMeeting |
| सविता, बचत सौ, किस्त पाँच सौ | entry m01 savings 100 repayment 500 |
| सविता बचत 100 किस्त 500 | entry m01 100 / 500 |
| Savita saving hundred, installment five hundred | entry m01 100 / 500 |
| सबिता बचत सौ | entry m01 savings 100 |
| Savita ke bachat sau | entry m01 savings 100 |
| सविता के सौ रुपये जमा | entry m01 savings 100 |
| सविता कर्ज़ की किस्त पाँच सौ | entry m01 repayment 500 |
| सविता बचत | entry m01, missing [savings] |
| बचत सौ | entry member none, savings 100 |
| सविता 100 500 | entry m01, loose [100, 500] |
| रेखा को पाँच हज़ार का कर्ज़ | loan m05 5000 |
| Rekha ko loan 5000 | loan m05 5000 |
| गीता नहीं आई | absent m06 |
| Geeta absent | absent m06 |
| सविता का हिसाब बताओ | balance m01 |
| हाँ / हां जी / sahi hai / ok | yes |
| नहीं / galat / na | no |
| पिछला हटाओ | undo |
| फिर से बोलो | repeat |
| बदलो / जोड़ो | replace / add |
| बचत (alone) / नाम | field savings / field name |
| पेटी में तीन हज़ार तीन सौ | amount 3300 |
| चार हज़ार दो सौ | amount 4200 |
| ढाई सौ / साढ़े तीन सौ / पौने दो सौ / सवा सौ / डेढ़ हज़ार | amount 250 / 350 / 175 / 125 / 1500 |
| सविता देवी | member m01 |
| सरिता | member m02 |
| बैठक बंद करो / ऐसे ही बंद करो | closeMeeting |
| रद्द करो | cancel |
| (gibberish) | unknown |

Ambiguity must be testable: with members "सविता" and "सरिता", a heard token whose key is equally close to both (e.g. `सरविता` / `sarvita`) → `ambiguous` [m01, m02].

## 5. Dialogue engine (`src/engine/`)

`initialEngine(ledger): EngineState` — `ready` if a meeting is open, else `idle`.
`step(engine, ledger, input, ctx): EngineOutput` — pure. Parse with `ctx.parse(alternatives, ledger.group.members)`. Ids from `ctx.newId()`, timestamps `ctx.now`, new meeting date `ctx.today`.

Every committed ledger change in an open meeting first pushes `{ memberId, ledger: before }` on `undoStack` (max 30). Starting or closing a meeting clears the stack.

`failures` counts consecutive not-understood answers to the current question (silence counts). After 2 failures while in askAmount / askMember / chooseMember / whichSlot / closing.awaitCash → mode `keypad` for that field (`keypadFallback` line, `keypad` output set). Any understood answer resets `failures` to 0. In `ready`/`idle`, failures only change the line (after 2: `help` hint), never open a keypad.

### Lines (exact Hindi; English caption). `{name}` = Devanagari name, `{nameEn}` = Latin; amounts via `num()` / `rupees()`.

| key | hi | en |
|---|---|---|
| start | बैठक शुरू। पेटी में {cash} रुपये हैं। पहला नाम बोलिए। | Meeting started. The box has {₹cash}. Say the first name. |
| alreadyOpen | बैठक पहले से चल रही है। नाम बोलिए। | A meeting is already open. Say a name. |
| noMeeting | पहले बैठक शुरू कीजिए। बोलिए: बैठक शुरू करो। | Start the meeting first. Say: baithak shuru karo. |
| readback | {name}। बचत {s} रुपये, किस्त {r} रुपये, कर्ज़ बाकी {left}। सही है? (with interest: किस्त {r} रुपये, जिसमें ब्याज {i}) | {nameEn}. Savings {₹s}, instalment {₹r}, loan left {₹left}. Is that right? (instalment {₹r}, of which interest {₹i}) |
| saved | दर्ज हो गया। | Saved. |
| askSavings / askRepayment / askLoan | कितनी बचत? / कितनी किस्त? / कितना कर्ज़? | How much savings? / How much instalment? / How much loan? |
| askMemberFor | {name}। कितनी बचत? | {nameEn}. How much savings? |
| askMember | किसका? नाम बोलिए। | Whose? Say the name. |
| chooseMember | {a} या {b}? | {A} or {B}? |
| unknownMember | यह नाम सूची में नहीं है। फिर से बोलिए। | That name is not on the list. Please say it again. |
| whichSlot | {amount} रुपये — बचत या किस्त? | {₹amount}: savings or instalment? |
| whichField | क्या बदलना है: नाम, बचत या किस्त? | What should change: name, savings or instalment? |
| unusual | {amount} रुपये, पक्का? | {₹amount}, are you sure? |
| overRepay | कर्ज़ बाकी केवल {loan} रुपये है। कितनी किस्त? | Only {₹loan} of loan is left. How much instalment? |
| noLoan | {name} का कोई कर्ज़ बाकी नहीं है। | {nameEn} has no loan left. |
| loanConfirm | {name} को {amount} रुपये का कर्ज़। समूह की मंज़ूरी है? | Loan of {₹amount} to {nameEn}. Does the group approve? |
| lowCash | पेटी में अभी {cash} रुपये हैं। | The box now has {₹cash}. |
| absentConfirm | {name} गैरहाज़िर। सही है? | {nameEn} absent. Is that right? |
| alreadyRecorded | {name} की एंट्री पहले से है। | {nameEn} already has an entry. |
| editOrAdd | {name} की एंट्री पहले से है। बदलें या जोड़ें? | {nameEn} already has an entry. Replace or add? |
| balance | {name}। कुल बचत {s} रुपये। कर्ज़ बाकी {l} रुपये। (interest due: …कर्ज़ बाकी {l} रुपये, ब्याज बाकी {i} रुपये।) | {nameEn}. Total savings {₹s}. Loan left {₹l}. (…, interest due {₹i}.) |
| balanceNoLoan | {name}। कुल बचत {s} रुपये। कोई कर्ज़ बाकी नहीं। | {nameEn}. Total savings {₹s}. No loan left. |
| undoConfirm | {name} की आख़िरी एंट्री हटाएँ? | Remove {nameEn}'s last entry? |
| undone | हटा दिया। | Removed. |
| nothingToUndo | हटाने के लिए कुछ नहीं है। | Nothing to undo. |
| cancelled | ठीक है, रद्द। | Okay, cancelled. |
| silence | आवाज़ नहीं आई, फिर से बोलिए। | I didn't hear anything. Please say it again. |
| notUnderstood | समझ नहीं आया। जैसे बोलिए: सविता, बचत सौ। | I didn't understand. Try: Savita, bachat sau. |
| yesNo | हाँ या नहीं बोलिए। | Please say yes or no. |
| keypadFallback | कीपैड से भर दीजिए। | Please use the keypad. |
| closeMissing | {n} सदस्यों की एंट्री नहीं हुई: {names}। इन्हें गैरहाज़िर मानकर बंद करें? | {n} members have no entry: {names}. Mark them absent and close? |
| closeTotals | बचत {s}। किस्त {r}। नया कर्ज़ {l}। पेटी में {expected} रुपये होने चाहिए। गिनकर बताइए। | Savings {₹s}. Instalments {₹r}. New loans {₹l}. The box should have {₹expected}. Please count and tell me. |
| cashMatch | हिसाब मिल गया। बैठक बंद। | The accounts match. Meeting closed. |
| cashShort / cashExtra | {diff} रुपये कम हैं। / {diff} रुपये ज़्यादा हैं। | {₹diff} short. / {₹diff} extra. |
| replayLine | {name}: बचत {s}, किस्त {r}, कर्ज़ {l}। (omit zero parts; absent → {name}: गैरहाज़िर) | {nameEn}: savings {₹s}, instalment {₹r}, loan {₹l}. |
| mismatchNext | दोबारा गिनकर बताइए, या बोलिए: ऐसे ही बंद करो। | Count again and tell me, or say: close anyway. |
| closedWithDiff | अंतर दर्ज करके बैठक बंद। | Closed with the difference noted. |
| help | बोल सकते हैं: सविता बचत सौ किस्त पाँच सौ। रेखा को पाँच हज़ार का कर्ज़। गीता नहीं आई। सविता का हिसाब बताओ। पिछला हटाओ। बैठक बंद करो। | You can say: Savita bachat sau kisht paanch sau. Rekha ko paanch hazaar ka karz. Geeta nahi aayi. Savita ka hisaab batao. Pichhla hatao. Baithak band karo. |
| nothingToRepeat | अभी कुछ नहीं कहा। | Nothing to repeat yet. |
| micBlocked | माइक की अनुमति नहीं मिली। कीपैड से चलाइए। | Microphone permission was denied. Please use the keypad. |
| speechOffline | इंटरनेट नहीं है, आवाज़ पहचान बंद है। कीपैड से चलाइए। | No internet, so voice recognition is off. Please use the keypad. |
| speechUnsupported | इस ब्राउज़र में आवाज़ पहचान नहीं है। कीपैड या टाइप से चलाइए। | This browser has no voice recognition. Please use the keypad or type. |
| addMemberConfirm | {name} को नया सदस्य जोड़ें? | Add {nameEn} as a new member? |
| memberAdded | {name} समूह में जुड़ गईं। अब {n} सदस्य हैं। | {nameEn} has joined. The group now has {n} members. |
| memberExists | {name} पहले से समूह में हैं। कोई और हों तो नाम के साथ पहचान जोड़िए, जैसे बड़ी या छोटी। | {nameEn} is already in the group. If this is someone else, add something to tell them apart. |
| addMemberHow | नए सदस्य का नाम साथ में बोलिए, जैसे: नया सदस्य कविता देवी। | Say the new member's name too, for example: new member Kavita Devi. |
| groupFull | समूह में {max} से ज़्यादा सदस्य नहीं हो सकते। | A group can have at most {max} members. |

Readback parts: include savings when > 0 or when repayment is 0; include repayment when > 0; include "कर्ज़ बाकी" when the member's loan after this entry > 0 or repayment > 0.

### Transitions (mode → input → result)

- **idle and ready**: addMember with a name → confirm addMember (`addMemberConfirm`); a name already in the group (same name in either script) → `memberExists`; no name → `addMemberHow`; 40 members → `groupFull`. हाँ → the member joins with nothing saved or owed (`memberAdded`, earcon `saved`, undo snapshot pushed); नहीं → `cancelled`. This confirm needs no open meeting and does not switch to the meeting screen.
- **idle**: startMeeting → `startMeeting()` ledger, line `start`, earcon `start`, view `meeting`, mode ready. balance/help/repeat work. Any entry-type intent → `noMeeting`.
- **ready**:
  - entry with matched member and ≥1 amount → validate (below) → confirm entry (`readback`, card pending, expectsReply).
  - entry with member but no amount → askAmount savings with `askMemberFor` (or the specific `missing` slot's ask line).
  - entry with amounts but no member → askMember. Ambiguous member → chooseMember. Unknown name → `unknownMember` (failure).
  - one loose amount, no keyword → whichSlot. Two loose amounts → savings then repayment, then read back.
  - member already has an entry today → editOrAdd (replace → draft replaces; add → amounts added to existing).
  - loan with member + amount → loanConfirm (prefix `lowCash` when amount > cash in box); missing parts asked like entry.
  - absent with member → absentConfirm (member with an existing present entry → `alreadyRecorded`, stay ready).
  - balance → balance line, view `passbook`, passbookMemberId; no member → askMember (draft kind entry is fine; on answer speak balance).
  - undo → undoConfirm for the newest stack item, or `nothingToUndo`.
  - closeMeeting → if unrecorded members: confirm markMissingAbsent with `closeMissing`; else go to closing awaitCash with `closeTotals`.
  - repeat → re-say `lastSay`; help → `help`; startMeeting → `alreadyOpen`; yes/no/amount/field alone → `notUnderstood` (failure).
- **Validation before a confirm**: savings > 10 × usualSavings → first confirm `unusual`, then the normal readback. repayment > what she owes today (principal + interest due, `payable`) → `overRepay` ("कर्ज़ और ब्याज मिलाकर केवल {n} रुपये बाकी हैं। कितनी किस्त?") (or `noLoan` + askAmount repayment when loan is 0), mode askAmount repayment. Loan amount > 10 × usualSavings × members is still allowed (loans are big) but always `loanConfirm`.
- **confirm**: yes / tap yes → commit (push undo), `saved`, earcon `saved`, card saved, mode ready. no / tap no → for entry: whichField; for loan/absent/markMissingAbsent/undo/unusual: `cancelled`, ready. An entry intent with amounts while confirming an entry → treat as correction: merge fields, re-read back. Anything else → `yesNo` (failure).
- **whichField**: field name → askMember (draft without member); field savings/repayment → askAmount that slot; an entry intent with amounts → merge and read back; else failure.
- **askAmount**: amount → set slot → next missing step or readback. An entry intent with that slot's amount also works. Else failure.
- **askMember / chooseMember**: member (matched) → continue; ambiguous → chooseMember; for chooseMember also accept "पहली/पहला/first" → candidate 0, "दूसरी/दूसरा/second" → candidate 1. Else failure.
- **whichSlot**: field savings / repayment (or the keyword in a sentence) → assign the amount, continue.
- **editOrAdd**: replace / add → continue; else failure.
- **closing.awaitCash**: amount → match: `cashMatch`, close the meeting with mismatchAccepted false, earcon `close`, view `books`, mode idle. Differs: `cashShort`/`cashExtra` + one `replayLine` per entry + `mismatchNext`, stage mismatch, earcon `warn`.
- **closing.mismatch**: amount → check again as above. closeMeeting → close with mismatchAccepted true, `closedWithDiff`, view `books`, idle. cancel → ready.
- **keypad**: `keypad` input with memberId/amount → continue as if heard (resume the mode it came from). cancel → ready.
- **Any mode**: cancel (word or tap) → `cancelled`, card null, ready (idle if no meeting). repeat → re-say. help → help line (mode unchanged).
- **silence** input → `silence` line, failure (keypad after 2 when a question is pending).
- **speechError**: not-allowed/service-not-allowed → `micBlocked`; network → `speechOffline`; unsupported/insecure-context/language-not-supported → `speechUnsupported`; no-speech → as silence; aborted → no line. Set keypad for the pending field if any.
- **form** input (keypad entry form): a complete draft → same validation and confirm path as voice.
- **tap**: yes/no/cancel/repeat/help as their intents; start/close/undo as their intents.

`expectsReply` is true whenever the last line asks something (readback, ask*, chooseMember, whichSlot, whichField, editOrAdd, confirms, closeTotals, mismatchNext). `card`: pending on readback/confirm, saved after commit, null on cancel, unchanged otherwise.

## 6. Speech (`src/speech/`)

- `recognizer.ts`: wraps `window.SpeechRecognition || window.webkitSpeechRecognition` through local interfaces (do not declare globals; they may clash with lib.dom). `lang 'hi-IN'`, `interimResults true`, `maxAlternatives 5`, `continuous false`. `listen({ onInterim, timeoutMs = 6000 }) → Promise<ListenOutcome>`: result → all alternatives (trimmed, deduped); nothing within timeout or `no-speech` → silence; errors mapped to `RecognitionError`. Missing API → `unsupported`; `!isSecureContext` → `insecure-context`. `stop()` aborts.
- `synthesizer.ts`: picks a Hindi voice (`lang` starting `hi`; prefer names with Google, Microsoft, Swara, Kalpana, Hemant, Lekha), handles `voiceschanged`, splits text into sentences (`।`, `?`, `.`) as separate utterances (Chrome cuts long ones), `speak(text, rate) → Promise<void>` resolves at the end (or immediately with no voice), `cancel()`. `hasHindiVoice()`.
- `earcons.ts`: Web Audio tones, no files: listen (short high blip), saved (two rising notes), error (low buzz), start, close (three rising notes), warn (two falling notes). Lazy AudioContext created on first user gesture; never throws.
- `capabilities.ts`: `getCapabilities(): Capabilities`, plus an `online`/`offline` subscription helper.
- `voice.ts`: a small half-duplex controller class: never listens while speaking (cancels recognition before speaking), queues lines, exposes status for the UI. `setLanguage(lang)` sets the recogniser's language and speaks each line in its own locale (`hi-IN`, `mr-IN`, `ta-IN`, `te-IN`, `ml-IN`, or `en-IN` for an English fallback). The snapshot's `hearing` is true while sound or speech is heard.
- `level.ts`: live mic level 0–1 (getUserMedia + AnalyserNode, 50 ms frames) for the ring round the mic button; desktop only, since on phones a second microphone reader can break recognition.
- `serverRecognizer.ts`: the optional self-hosted recogniser (`speech-server/`). Records with MediaRecorder, ends after a 0.9 s pause (or a fixed window without Web Audio), posts to `{url}/transcribe?lang=hi-IN`, expects `{ alternatives: string[] }`; empty → silence, failure → `network`. `setSpeechServer(url)` swaps it in; with a server set, recognition counts as available and online.

## 7. UI (`src/ui/`, `src/App.tsx`, `index.html`, `public/`)

Mobile-first, phone width 360–480 px centred on desktop. Light theme only (sunlight). Mukta font (bundled via `@fontsource/mukta`, Devanagari + Latin). Tokens: background `#F8FAFC`, text `#020617`, primary navy `#0F172A`, accent gold `#A16207`, confirm green `#15803D`, reject red `#DC2626`, muted `#64748B`, line `#E2E8F0`. Body 18 px, amounts 40 px bold, touch targets ≥ 56 px with 8 px gaps, mic button 96 px. Lucide icons, no emoji. Every state (listening, thinking, speaking, saved, error) has its own icon + colour + earcon, never colour alone. Visible focus rings; `aria-live="polite"` region mirrors the app's lines.

Languages (`src/i18n/`): a first-launch picker (हिन्दी, मराठी, தமிழ், తెలుగు, മലയാളം, English; `settings.language`, null until chosen). Every `{hi, en}` line is translated through a phrase table keyed by the Hindi text, with `{0}` gaps filled recursively (short Devanagari gaps and comma lists of them are names, written in the target script by `fromDevanagari`, a final long ई shortened). Untranslated lines fall back to Hindi (Marathi) or English (others). Names on screen use `shownName`. Home has a पूछिए card of question chips; Settings has the language and the optional speech server (checked with `GET /health` before it is saved).

Screens (bottom nav: होम, बैठक, बही, सेटिंग):
- **Home**: group name and village; tiles: पेटी (cash), कुल बचत, कर्ज़ बाकी, सदस्य; last meeting summary; big "बैठक शुरू करो" button (or "बैठक जारी रखें" when open); member list with savings and loan (tap → passbook); mic button works here too (start meeting, balance questions).
- **Meeting**: meeting number and date; running totals (बचत, किस्त, कर्ज़, पेटी); 12 member circles (grey not recorded, green recorded, red-outlined absent, gold pulse pending); entry card (name, savings, repayment, loan given, loan left, status); captions (last app line big in Hindi, English below when enabled) and a scrolling transcript; bottom bar: 96 px mic, हाँ / नहीं buttons while confirming, keypad toggle, type box ("लिखकर बोलें") that calls `submitText`. Closing state shows a close panel: savings collected, repayments, loans given, expected cash, counted cash, match or difference.
- **Keypad**: number pad with large keys (1–9, 0, 00, ⌫, OK) and a member picker grid; also a full entry form (member, savings, repayment, loan, absent) used when `forceKeypad` is on or voice is unavailable → `submitForm`.
- **Passbook**: member name, total savings, loan left, last 6 entries (date, savings, instalment, loan); "सुनाओ" button reads a summary aloud via `speakLines`.
- **Books**: tabs कार्यवाही (minutes per meeting, each instalment with its interest), बचत खाता, कर्ज़ खाता (terms, principal repaid, interest paid, left, interest due), रोकड़ बही, बैंक सारांश (with interest earned), ग्रेडिंग (monthly grading sheet with a month picker, grade badge, indicator table and notes); share (Web Share API, fallback copy) and print (print stylesheet).
- Interest on screen: Home tiles add ब्याज की कमाई and ब्याज बाकी when there is any, and each member row shows interest due; the meeting card shows "ब्याज + मूलधन" for an instalment; the passbook shows interest due and the interest in each instalment.
- **Group** (`screens/Group.tsx`): set up a new group or edit the open one. Group name and village (each with a dictation mic), usual savings; meeting and loan rules (how often the group meets: weekly / fortnightly / monthly; interest % a month, Devanagari digits allowed; repaid over N months; reducing or flat, shown when the rate is above 0; a worked example on ₹10,000; for a group with meetings, a note that new rules apply from the next meeting); from the paper books: start date and cash in the box (locked with an explanation after the first meeting); members: name (mic), Latin spelling shown under it, "और जानकारी" for other names and opening savings / loan left; remove only members without records (others show a lock); "सदस्य जोड़ें" and "बोलकर नाम जोड़ें" (several names in one go: "सुनीता, कविता और गीता"). Amounts take Devanagari or Latin digits. On save: problems in both languages in a focused summary at the top, each linked to its field, plus inline under the field; success is spoken.
- **Groups** (`screens/Groups.tsx`, from the group name in the header): every group on this phone with members, last meeting or "meeting in progress"; tap to open; "नया समूह जोड़ें". Each group's books are stored apart (`bolti-bahi.ledger.v1` for the open one, `bolti-bahi.shelf.v1` for the rest); a switch writes both copies before dropping one. The untouched sample makes way for the first real group; a sample that was used stays on the list.
- Home shows a "नमूना समूह" card with "अपना समूह बनाएँ" while the sample group is open.
- **Dashboard** (`screens/Federation.tsx`, view `federation`, from Groups and Settings): practice banner or "नमूना देखें: 5 समूह" while there are fewer than two groups; month picker; totals (groups · members, savings, loans out, overdue) and grade chips; a card per group (grade badge, score, village, members, last meeting, savings / loans out / overdue, alerts with icons; tap opens its Books); "बही जोड़ें" (several JSON files) with a result per file; "LokOS शीट"; "हाल भेजें" shares the summary.
- **Settings**: "CRP को भेजें (WhatsApp)" shares the backup file with `backupMessage` (download where files cannot be shared); group and members (edit, add another group, all groups, all groups at a glance), English captions, hands-free, speech rate, keypad mode, run demo meeting, export / import JSON, reset demo data (confirm), voice command list (Hindi + English), about.
- Banners: offline chip "ऑफ़लाइन — कीपैड मोड"; no-Hindi-voice chip; mic blocked / unsupported / insecure context full explanation with retry and keypad; all derived from `voice.caps` and `voice.lastError`.
- Demo meeting (`src/ui/demoScript.ts`): scripted utterances fed through `submitText`-like path with `source: 'demo'`, speaking the replies, so judges without a microphone can watch a full meeting including a correction.
- PWA: `public/manifest.webmanifest`, `public/sw.js` (network-first for navigation, cache-first for hashed assets, versioned cache), SVG icons; registered only in production builds.

## 8. Done when

On Android Chrome, by voice alone (and on desktop by typing), a user can: start a meeting; record Savita "बचत सौ किस्त पाँच सौ" and hear the instalment split into interest and principal ("…किस्त 500 रुपये, जिसमें ब्याज 9, कर्ज़ बाकी 3,509। सही है?" a week after the seed's last meeting); say "नहीं", fix one amount; give Rekha a ₹5,000 loan with group approval; mark Geeta absent; ask Savita's balance; close the meeting, mark the rest absent, count the cash and see "हिसाब मिल गया"; then read the new minutes, bank summary and the month's grading sheet in Books. `npm run build` and `npx vitest run` pass; `docker compose up` serves the app on port 3000 with no keys.
