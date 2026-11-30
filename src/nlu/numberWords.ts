/**
 * Every Hindi number word 0–99, indexed by value: common Devanagari spellings, then Latin ones.
 * Number words are matched exactly or by phonetic key, never fuzzily: this is money.
 */
export const HINDI_NUMBERS: readonly string[] = [
  'शून्य ज़ीरो जीरो shunya', 'एक ek', 'दो do', 'तीन teen tin', 'चार chaar char', 'पाँच पांच paanch panch paach',
  'छह छः छे छ chhah chhe che chah chheh', 'सात saat sat', 'आठ aath ath', 'नौ nau', 'दस das dus',
  'ग्यारह gyaarah gyarah gyara', 'बारह baarah barah bara', 'तेरह terah tera', 'चौदह chaudah chauda',
  'पंद्रह पन्द्रह pandrah pandra', 'सोलह solah sola', 'सत्रह satrah satra', 'अठारह अट्ठारह athaarah atharah athara',
  'उन्नीस unnees unnis', 'बीस bees bis', 'इक्कीस ikkees ikkis', 'बाईस बाइस baaees bais', 'तेईस तेइस teis',
  'चौबीस chaubees chaubis', 'पच्चीस pachchees pachees pachis', 'छब्बीस chhabbees chhabbis chabbis',
  'सत्ताईस सत्ताइस sattaees sattais', 'अट्ठाईस अठाईस अट्ठाइस atthaees atthais athais', 'उनतीस उन्तीस untees untis',
  'तीस tees tis', 'इकतीस इकत्तीस iktees ikattis iktis', 'बत्तीस battees battis', 'तैंतीस तेंतीस taintees taintis',
  'चौंतीस चौतीस chauntees chauntis', 'पैंतीस paintees paintis', 'छत्तीस chhattees chhattis chattis',
  'सैंतीस saintees saintis', 'अड़तीस अडतीस adtees adtis', 'उनतालीस उन्तालीस untaalees untalis',
  'चालीस chaalees chalis', 'इकतालीस iktaalees iktalis', 'बयालीस बियालीस bayaalees bayalis',
  'तैंतालीस तेंतालीस taintaalees taintalis', 'चौवालीस चवालीस chauvaalees chavalis', 'पैंतालीस paintaalees paintalis',
  'छियालीस chhiyaalees chhiyalis', 'सैंतालीस saintaalees saintalis', 'अड़तालीस अडतालीस adtaalees adtalis',
  'उनचास unchaas unchas', 'पचास pachaas pachas', 'इक्यावन ikyaavan ikyavan', 'बावन baavan bavan',
  'तिरपन तिरेपन tirpan tirepan', 'चौवन chauvan', 'पचपन pachpan', 'छप्पन chhappan chappan', 'सत्तावन sattaavan sattavan',
  'अट्ठावन अठावन atthaavan atthavan athavan', 'उनसठ unsath', 'साठ saath', 'इकसठ iksath', 'बासठ baasath basath',
  'तिरसठ तिरेसठ tirsath', 'चौंसठ चौसठ chaunsath', 'पैंसठ painsath', 'छियासठ chhiyaasath chhiyasath',
  'सड़सठ सडसठ सरसठ sadsath', 'अड़सठ अडसठ adsath', 'उनहत्तर unhattar', 'सत्तर sattar', 'इकहत्तर ikhattar',
  'बहत्तर bahattar', 'तिहत्तर tihattar', 'चौहत्तर chauhattar', 'पचहत्तर pachhattar pachahattar', 'छिहत्तर chhihattar',
  'सतहत्तर sathattar', 'अठहत्तर athhattar athahattar', 'उनासी उन्यासी unaasi unyaasi unasi', 'अस्सी assi',
  'इक्यासी ikyaasi ikyasi', 'बयासी bayaasi bayasi', 'तिरासी tiraasi tirasi', 'चौरासी chauraasi chaurasi',
  'पचासी pachaasi pachasi', 'छियासी chhiyaasi chhiyasi', 'सत्तासी सतासी sattaasi sattasi',
  'अट्ठासी अठासी atthaasi atthasi athasi', 'नवासी navaasi navasi', 'नब्बे nabbe', 'इक्यानवे इक्यानबे ikyaanve ikyanve',
  'बानवे बानबे baanve banve', 'तिरानवे तिरानबे tiraanve tiranve', 'चौरानवे चौरानबे chauraanve chauranve',
  'पचानवे पंचानवे पचानबे pachaanve pachanve', 'छियानवे छियानबे chhiyaanve chhiyanve',
  'सत्तानवे सत्तानबे sattaanve sattanve', 'अट्ठानवे अठानवे अट्ठानबे atthaanve atthanve', 'निन्यानवे निन्यानबे ninyaanve ninyanve',
]

export const ENGLISH_ONES: readonly string[] = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
]

/** twenty … ninety; these may be followed by one … nine. */
export const ENGLISH_TENS: readonly string[] = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']

export const MULTIPLIERS: Readonly<Record<number, string>> = {
  100: 'सौ sau hundred',
  1000: 'हज़ार हजार hazaar hazar hajaar hajar thousand',
  100000: 'लाख laakh lakh lakhs lac lacs',
}

/** डेढ़ and ढाई stand alone; the others shift the number that follows. */
export const FRACTIONS: readonly { words: string; alone?: number; shift?: number }[] = [
  { words: 'डेढ़ डेढ dedh derh', alone: 1.5 },
  { words: 'ढाई dhai dhaai', alone: 2.5 },
  { words: 'साढ़े साढे saadhe sadhe saarhe', shift: 0.5 },
  { words: 'सवा sava sawa', shift: 0.25 },
  { words: 'पौने paune', shift: -0.25 },
]
