import { describe, expect, it } from 'vitest'
import { TermCorrector } from '../../src/main/transcription/TermCorrector'
import { DEFAULT_MECHANICS_TERMS } from '../../src/shared/commonMechanicsTerms'

const corrector = new TermCorrector(
  ['Crown of Stars', 'Eldritch Blast', 'Fire Bolt', 'Counterspell', 'Antares', 'Royaume des Etoiles'],
  DEFAULT_MECHANICS_TERMS
)

describe('TermCorrector', () => {
  it('fixes the misheard spell from the test sentence', () => {
    const { text, corrections } = corrector.correct('je vais casse crown of stories sur le geublar')
    expect(text).toBe('je vais casse Crown of Stars sur le geublar')
    expect(corrections).toEqual([{ from: 'crown of stories', to: 'Crown of Stars' }])
  })

  it('keeps punctuation around a corrected phrase', () => {
    expect(corrector.correct('Je lance eldrich blast, puis je recule.').text).toBe('Je lance Eldritch Blast, puis je recule.')
  })

  it('fixes multi-word rules terms and single-word spell names', () => {
    expect(corrector.correct('Je fais un saving trow.').text).toBe('Je fais un Saving Throw.')
    expect(corrector.correct('Il prend un short rests').text).toBe('Il prend un Short Rest')
    expect(corrector.correct('Je réagis avec counterspel').text).toBe('Je réagis avec Counterspell')
  })

  it('never fuzzy-corrects single rules words, which are too close to French', () => {
    expect(corrector.correct('Elle est vraiment intelligente, avec une immunité au poison.').corrections).toEqual([])
    expect(corrector.correct('Fais un jet de perseption.').corrections).toEqual([])
  })

  it('leaves exact matches and ordinary French alone', () => {
    const line = 'La perception du groupe est bonne, il prend une action et part vers le royaume.'
    expect(corrector.correct(line)).toEqual({ text: line, corrections: [] })
  })

  it('does not join words across a sentence break', () => {
    expect(corrector.correct('Crown. Of stories.').corrections).toEqual([])
  })
})
