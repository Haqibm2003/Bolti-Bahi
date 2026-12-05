import { describe, expect, it } from 'vitest'
import { newMemberName } from './addMember'
import { parseUtterance } from './index'

describe('adding a member by voice', () => {
  it.each([
    ['नया सदस्य कविता देवी', 'कविता देवी'],
    ['नई सदस्य कविता देवी जोड़ो', 'कविता देवी'],
    ['नया सदस्य जोड़ो कविता देवी', 'कविता देवी'],
    ['नए सदस्य का नाम कविता देवी है', 'कविता देवी'],
    ['कविता देवी को नया सदस्य बनाओ', 'कविता देवी'],
    ['कविता देवी को सदस्य बना दो', 'कविता देवी'],
    ['कविता देवी को समूह में जोड़िए', 'कविता देवी'],
    ['कविता देवी को ग्रुप में शामिल करो', 'कविता देवी'],
    ['कविता देवी नई सदस्य हैं', 'कविता देवी'],
    ['नया मेंबर ऐड करो कविता', 'कविता'],
    ['नया सदस्य कविता देवी जी।', 'कविता देवी'],
    // ड़ precomposed, or heard without its dot
    ['कविता देवी को समूह में जोड़ो', 'कविता देवी'],
    ['कविता देवी को समूह में जोडो', 'कविता देवी'],
    ['add member kavita devi', 'Kavita Devi'],
    ['Add Kavita Devi as a new member', 'Kavita Devi'],
    ['naya sadasya Kavita Devi', 'Kavita Devi'],
  ])('%s → %s', (heard, name) => {
    expect(newMemberName(heard)).toBe(name)
  })

  it('knows the request without a name, so it can ask for one', () => {
    expect(newMemberName('नया सदस्य जोड़ो')).toBe('')
    expect(newMemberName('नया सदस्य')).toBe('')
    expect(parseUtterance('नया सदस्य', []).intent).toEqual({ type: 'addMember', name: '' })
  })

  it.each(['गीता नहीं आई', 'सविता बचत सौ', 'नया कर्ज़ रेखा पाँच हज़ार', 'बैठक शुरू करो', 'जोड़ो', 'सदस्य', 'नया सदस्य सुनीता 100', 'Kavita Devi as a member'])(
    'leaves "%s" to the entry grammar',
    (heard) => {
      expect(newMemberName(heard)).toBeNull()
    },
  )
})
