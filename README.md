# बोलती बही · Bolti Bahi — the ledger that speaks

A voice-first ledger for India's women's self-help groups. One shared phone sits in the middle of the circle; each woman speaks her own entry in Hindi, hears it read back with her new balance, and says "हाँ" to save it. At the close the app states the cash that should be in the box and the treasurer counts it aloud, so a gap is caught the same afternoon. Minutes, ledgers, a bank-ready summary and the state's monthly grading sheet write themselves.

A group sets itself up in a few minutes from its paper books (names, savings and loans carried over, cash in the box), and one phone can keep several groups, because a bookkeeper or community resource person usually serves more than one.

Built for *India Runs on Voice* (Scaler × Wispr Flow), small business track.

## Run it

```bash
docker compose up --build
```

Open <http://localhost:3000>. No keys, no environment variables, no backend: the app is static files served by nginx, and all data stays in the browser.

Without Docker:

```bash
npm ci
npm run dev        # http://localhost:5173
npm test           # unit + end-to-end tests
npm run build      # type-check and production build
```

The microphone needs Chrome or Edge (Android or desktop) on `localhost` or HTTPS. Every flow also works without a microphone:

- **Type instead of speaking**: the "लिखें · Type" button next to the mic runs typed text through the same pipeline as speech. Hindi in Devanagari or Latin letters, English, or a mix all work.
- **Demo meeting**: "डेमो बैठक देखें" on the home screen plays a scripted meeting through the real parser and engine: a correction, a mixed-language entry, a loan approval, an absence, and a short cash count that replays every entry. It runs on practice books, so the group's real books are never touched.
- **Keypad**: the "कीपैड · Keypad" button, or automatically after two failed tries or when there is no microphone, network or speech support.
- **English captions**: on by default, under every Hindi line.

## Set up your own group

The app opens on a sample group so you can try everything at once. For a real group, tap **अपना समूह बनाएँ · Set up your group** on the home screen:

- Type or say the group's name and village, and each member's name. **बोलकर नाम जोड़ें** takes several names in one go: "सुनीता, कविता और गीता".
- Under **और जानकारी · More**, copy each member's savings and loan from the paper books, and the cash in the box. These lock after the first meeting, so the books always add up.
- Under **बैठक और कर्ज़ के नियम · Meeting and loan rules**, set how often the group meets and its loan interest: a rate per month (1% by default), on the reducing balance or flat, and how many months a loan is repaid over. A worked example on ₹10,000 shows what that means. New rules apply from the next meeting; past meetings keep theirs.
- New members can join later by voice ("नया सदस्य कविता देवी") or on the same screen from Settings.
- Tap the group name at the top to switch groups or add another. Each group's books are kept apart on the phone; back each one up from Settings.

## Try these lines

| Say | What happens |
|---|---|
| बैठक शुरू करो | Opens today's meeting and says the cash in the box |
| सविता, बचत सौ, किस्त पाँच सौ | Reads back the instalment split: "…किस्त 500 रुपये, जिसमें ब्याज 9, कर्ज़ बाकी 3,509। सही है?" |
| हाँ / नहीं | Saves with a chime / asks what to change |
| Savita saving hundred, installment five hundred | Same entry, mixed Hindi–English |
| रेखा को पाँच हज़ार का कर्ज़ | Loan, after the group approves aloud |
| गीता नहीं आई | Marks her absent |
| सविता का हिसाब बताओ | Opens her passbook and reads her balance |
| पिछला हटाओ | Undoes the last entry |
| नया सदस्य कविता देवी | "कविता देवी को नया सदस्य जोड़ें?", and हाँ adds her |
| फिर से बोलो / मदद | Repeats the last line / lists what you can say |
| बैठक बंद करो | Totals, expected cash, "गिनकर बताइए" |
| पेटी में चार सौ | Counted cash: "हिसाब मिल गया", or the difference, a replay of every money entry, then who was absent |
| पेटी में कितने रुपये हैं? · कौन नहीं आया? · सबसे ज़्यादा कर्ज़ किसका है? · किसकी एंट्री बाकी है? | पूछिए: the books answer aloud, in any screen and mid-entry (then the pending question is asked again). Never changes the books. Also one tap on the home screen |
| गीता नाहीं आईं · सवितवा के बचत दू सइ · गीता नै एली | Awadhi, Bhojpuri and Maithili: absent, Savita's savings ₹200, absent |

Numbers work as digits or words, including डेढ़, ढाई, साढ़े, सवा and पौने ("ढाई सौ" = 250). Names are matched only against the group's member list and are spelling-proof ("Sabita" = Savita); when two names are equally close the app asks "सविता देवी या सरिता देवी?".

## Languages and dialects

On first launch the app asks for a language: **हिन्दी, मराठी, தமிழ், తెలుగు, മലയാളം or English** (change it later in सेटिंग → भाषा). English captions stay available in all of them.

- **Hindi** is the full version.
- **Marathi, Tamil, Telugu and Malayalam (beta):** every screen and every spoken line is translated (Marathi falls back to Hindi, the others to English, for anything not yet translated), names are written in the language's own script, the recogniser and voice switch to the language, and voice understands the core commands and amounts ("சவிதா சேமிப்பு நூறு", "रेखाला पाच हजार कर्ज", "గీత రాలేదు"). Keypad and typing work everywhere.
- **Bhojpuri, Awadhi and Maithili** are understood inside Hindi: their command words (किस्ती, करजा, नाहीं, नै, आइल, एली, कहू), number words (दू, दुइ, तीनि, चारि, सइ/सय) and fond name forms ("सवितवा" is Savita).

## Own speech server (optional)

`speech-server/` is a small server the group or NGO can run on its own computer: Whisper (faster-whisper) for every app language, or AI4Bharat IndicConformer for Indian speech. No internet needed and audio never leaves. `docker compose --profile speech up`, then सेटिंग → "अपना आवाज़ सर्वर" → its address. See [speech-server/README.md](speech-server/README.md); the model downloads on first start.

## When things go wrong

| Situation | Behaviour |
|---|---|
| Noise, two people talking | Listens only after a tap or a question, never while it speaks |
| Silence for 6 seconds | "आवाज़ नहीं आई, फिर से बोलिए।" |
| Part of a sentence lost | Asks only for that part: "कितनी बचत?" |
| Two failed tries | Opens a large keypad for that field |
| Unusual amount | "5,000 रुपये, पक्का?" before the read-back |
| Repayment larger than the loan | States the loan left and asks again |
| Cash does not match | States the difference and replays every entry |
| No network, microphone or Hindi voice | Explains why and keeps working with keypad or typing |

The app never stores audio. Only confirmed entries are saved, on the device, with validated JSON export and import for backup. While someone speaks, the browser's own recogniser hears her; Chrome uses Google's online service for this. The app itself opens and works offline with the keypad.

## Loans, interest and grading

- **Interest** is charged for the days since the last meeting at the group's monthly rate, on the reducing balance or flat. Each instalment pays the interest due first, then the loan, and the read-back says how much was interest. Unpaid interest is carried forward (never charged interest on), and a balance question says what is due.
- **The loan ledger** shows each loan's principal repaid, interest paid and interest due; the bank summary adds the group's interest earnings; the minutes show the interest in every instalment.
- **The monthly grading sheet** (बही → ग्रेडिंग) follows the state's DAY-NRLM SHG grading format: regular meetings, attendance, savings, books updated, and principal and interest repaid against what fell due, out of 100, graded A+ to C. Bank and federation loans are not kept in the app, so their two indicators are left out and the member-repayment indicators carry 30 marks each, the weights the state sheet gives for that case. Cadres still fill this sheet by hand in many places; here it comes straight from the meetings.

## For the CRP: many groups, sealed books, LokOS

- **Every closed meeting is sealed.** Closing a meeting stores a SHA-256 of everything recorded in it plus the seal of the meeting before, so the books form a chain back to the paper-book opening. Change a closed meeting later and the minutes say which one: "मुहर टूटी: बैठक 3 बंद होने के बाद बदली गई". Each meeting's minutes end with its short seal code ("मुहर: 3F9A-0C21"), so the copy shared on WhatsApp that day is an outside witness. Nothing is blocked; the break is shown.
- **Backups travel on WhatsApp.** सेटिंग → "CRP को भेजें" opens the share sheet with the backup attached and a message naming the group, the meetings and the newest seal. On the CRP's phone, "बही जोड़ें" takes several files at once. A new group is added; a known group takes only new closed meetings on top of the ones the phone has. An older copy, a copy that differs at a closed meeting, or a file arriving while a meeting is open on the phone changes nothing, and the screen says why. No server: closed meetings only ever grow.
- **All groups at a glance** (समूह → "सभी समूहों का हाल", or सेटिंग): each group's grade for the month, savings, loans out, overdue instalments, and alerts (grade C or B, overdue loans, no meeting for longer than the schedule allows, a meeting left open, cash short or extra at the last count, a broken seal), the groups needing a visit first. Share the summary, or open a group's books with a tap. "नमूना देखें" shows five practice groups without touching any books.
- **LokOS entry sheet (CSV):** one row per member per closed meeting in a month, with attendance, compulsory and voluntary savings, principal and interest repaid, loan given, what is left after the meeting, and the seal, for one group (ग्रेडिंग tab) or every group (dashboard). It is a sheet to copy from, not an official LokOS import; UTF-8 with a byte-order mark so Excel shows the Hindi names, and names that look like formulas are made safe.

## How it is built

```
src/
  contracts.ts      shared types: the seam between every module
  nlu/              language understanding: Hindi, English, four Indian languages, three dialects (pure)
  i18n/             languages, phrase table, translation and script conversion
  engine/           dialogue state machine: step(state, ledger, input) → output (pure)
  domain/           ledger maths, seed data, storage, minutes and bank reports
  speech/           Web Speech API adapters, half-duplex voice controller, earcons
  ui/               app store (plain TypeScript) and React screens
docs/SPEC.md        the behaviour spec the code and tests follow
speech-server/      optional self-hosted speech recognition (Python, Docker)
```

- **Language understanding** (`src/nlu`): transliterates Devanagari to Latin and maps both scripts to one phonetic key, so spelling and script don't matter. A number grammar covers every Hindi number word 1–99, सौ/हज़ार/लाख, fractions and English number words. Intents follow a fixed precedence (for example "गीता नहीं आई" is an absence, never a "no"). Marathi, Tamil, Telugu and Malayalam words are read through the same key (any Indian script maps to Devanagari first), with their case endings taken off names; Bhojpuri, Awadhi and Maithili words sit beside the Hindi ones. Questions about the books (पूछिए) are one more intent. It is rule-based on purpose: no model, no key, no cost, the same answer every time.
- **Dialogue engine** (`src/engine`): a pure state machine. Every input (speech, typing, keypad, taps, silence, speech errors) goes through `step()`, which returns the new ledger, the lines to speak in Hindi with English captions, and UI hints. Nothing touches the ledger without a confirmation, and every change is undoable.
- **Speech** (`src/speech`): wraps the browser's speech recognition (Hindi, India, N-best alternatives) and synthesis behind small interfaces, strictly half-duplex, with Web Audio earcons. Swapping in another recognizer means replacing one adapter, and one is included: `serverRecognizer.ts` records an utterance and posts it to the optional speech server. The mic button shows a live level ring (desktop) and the recogniser's own "hearing speech" events (phones).
- **Domain** (`src/domain`): integer-rupee ledger maths, loan interest (`loans.ts`), the monthly grading sheet (`grading.ts`), a seeded demo group with a consistent four-week history, versioned local storage with a validated import, and Hindi/English reports. The bank summary checks the five habits banks look for (Panchasutra).

## What it depends on

| Part | Today | If it gets costly or stops working |
|---|---|---|
| Speech recognition | Browser Web Speech API (the chosen language): free, no key | The included speech server (Whisper or AI4Bharat IndicConformer, self-hosted), or Bhashini; keypad and typing already work without it |
| Hindi voice | The browser's text-to-speech | On-screen captions; the synthesizer is a second adapter |
| Understanding | Own rule-based parser | Runs offline, no external dependency |
| Hosting and data | Static files (nginx in Docker); data on the device | Any static host; optional on-demand GitHub Pages workflow in `.github/workflows/pages.yml` |

## Tests

`npm test` runs 528 tests: every module, whole meetings through the real parser and engine with exact Hindi lines and cash maths, a meeting run by touch alone in a simulated browser, and 6,000 random turns that must never crash, overpay a loan, or leave books that cannot be saved and reloaded. CI (`.github/workflows/ci.yml`) runs lint, tests and the build, then starts the Docker image and checks that port 3000 serves the app.

## License

MIT
