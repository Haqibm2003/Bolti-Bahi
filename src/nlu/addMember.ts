/**
 * "नया सदस्य कविता देवी", "कविता देवी को सदस्य बनाओ", "add member Kavita Devi": the name of a
 * member to add. Only these fixed frames match, so an ordinary line such as "गीता नहीं आई" never does.
 */
import { cleanName, latinOf } from '../domain/group'

const DEVANAGARI = /[ऀ-ॿ]/

// Pieces of the frames, as regex sources. ड़ may come with or without its dot (NFC splits it off).
const NEW = String.raw`(?:नया|नई|नयी|नए|नये|न्यू)`
const MEMBER = String.raw`(?:सदस्य|सदस्या|मेंबर|मेम्बर|मेमबर)`
const POLITE = String.raw`\s+(?:दो|दीजिए|दीजिये|लो|लीजिए|लीजिये)`
const VERB = String.raw`(?:जोड़?(?:ो|िए|िये|ें|ना|${POLITE})|बना(?:ओ|इए|इये|एं|एँ|${POLITE})|(?:शामिल|ऐड|एड)\s+(?:करो|करें|कीजिए|कीजिये|कर${POLITE})|डाल(?:ो|िए|िये|\s+दो))(?:\s+(?:है|हैं))?`
const IS = String.raw`(?:है|हैं)`

/** Openings that name the act: what follows is the name. */
const LEADS = [
  String.raw`(?:(?:ऐड|एड)\s+)?${NEW}\s+${MEMBER}(?:(?:\s+को)?\s+${VERB})?(?:\s+(?:का|की)\s+नाम(?:\s+${IS})?)?`,
  String.raw`(?:ऐड|एड)\s+${MEMBER}`,
  String.raw`${MEMBER}\s+${VERB}`,
  String.raw`(?:add|new)\s+(?:a\s+)?(?:new\s+)?member(?:\s+named)?`,
  String.raw`(?:naya|nayi|nai|naye|nya)\s+(?:sadasya|sadasy|sadsya|member)(?:\s+(?:jodo|jodiye|add\s+karo))?(?:\s+(?:ka|ki)\s+naam)?`,
  String.raw`(?:sadasya|member)\s+(?:jodo|jodiye|add\s+karo)`,
].map((source) => new RegExp(String.raw`^${source}(?:\s+|$)`, 'i'))

/** Endings that name the act on their own: what comes before is the name. */
const TAILS = [
  String.raw`(?:\s+को)?\s+(?:${NEW}\s+)?${MEMBER}\s+${VERB}`,
  String.raw`\s+को\s+(?:समूह|ग्रुप|ग्रूप)\s+में\s+${VERB}`,
  String.raw`\s+${NEW}\s+${MEMBER}(?:\s+${IS})?`,
  String.raw`\s+as\s+(?:a\s+)?(?:new\s+)?member`,
].map((source) => new RegExp(`${source}$`, 'i'))

/** After an opening: "नई सदस्य सुनीता देवी जोड़ो", "नई सदस्य का नाम सुनीता देवी है". */
const CLOSER = new RegExp(String.raw`(?:^|\s+)(?:को\s+)?(?:${VERB}|${IS})$`, 'i')
const ADD_AS = /^add\s+/i
const HONORIFIC = /\s+(?:जी|ji)$/i
const DIGIT = /[0-9०-९]/
const MAX_WORDS = 4

/**
 * The new member's name; '' when the frame is there but the name is not ("नया सदस्य जोड़ो");
 * null when this is not about adding a member.
 */
export function newMemberName(heard: string): string | null {
  const text = cleanName(heard.normalize('NFC'))
  const lead = LEADS.map((re) => re.exec(text)).find(Boolean)
  let rest = lead ? text.slice(lead[0].length) : text
  const tail = TAILS.find((re) => re.test(rest))
  if (!lead && !tail) return null
  if (tail) rest = rest.replace(tail, '')
  // "add Sunita Devi as a member": the opening is a bare "add", allowed only with that ending.
  if (!lead && tail === TAILS[3]) {
    if (!ADD_AS.test(rest)) return null
    rest = rest.replace(ADD_AS, '')
  }
  if (lead) rest = rest.replace(CLOSER, '')
  const name = cleanName(rest.replace(HONORIFIC, ''))
  if (DIGIT.test(name) || name.split(' ').length > MAX_WORDS) return null
  return DEVANAGARI.test(name) || !name ? name : latinOf(name)
}
