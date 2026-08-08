import { describe, expect, it } from 'vitest'
import { PromptVocabulary } from '../../src/main/transcription/PromptVocabulary'

const MODEL_ID = 'onnx-community/whisper-small'

describe('PromptVocabulary — selection state (no tokenizer needed)', () => {
  it('starts with an empty selection', () => {
    const vocab = new PromptVocabulary(MODEL_ID)
    expect(vocab.getSelection()).toEqual({ npcs: [], locations: [], items: [] })
  })

  it('toggles names on and off per category independently', () => {
    const vocab = new PromptVocabulary(MODEL_ID)
    vocab.toggle('npc', 'Brannoc', true)
    vocab.toggle('location', 'Kaldenmoor', true)
    expect(vocab.getSelection()).toEqual({ npcs: ['Brannoc'], locations: ['Kaldenmoor'], items: [] })

    vocab.toggle('npc', 'Brannoc', false)
    expect(vocab.getSelection()).toEqual({ npcs: [], locations: ['Kaldenmoor'], items: [] })
  })

  it('toggling the same name on twice does not duplicate it', () => {
    const vocab = new PromptVocabulary(MODEL_ID)
    vocab.toggle('item', 'Sarcophage', true)
    vocab.toggle('item', 'Sarcophage', true)
    expect(vocab.getSelection().items).toEqual(['Sarcophage'])
  })

  it('setCategorySelection replaces one category wholesale ("select all"/"select none")', () => {
    const vocab = new PromptVocabulary(MODEL_ID)
    vocab.toggle('location', 'Stale Leftover', true)
    vocab.setCategorySelection('location', ['Kaldenmoor', 'Sendai', 'Aomori'])
    expect(vocab.getSelection().locations).toEqual(['Kaldenmoor', 'Sendai', 'Aomori'])

    vocab.setCategorySelection('location', [])
    expect(vocab.getSelection().locations).toEqual([])
  })

  it('setCategorySelection only affects the given category', () => {
    const vocab = new PromptVocabulary(MODEL_ID)
    vocab.toggle('npc', 'Brannoc', true)
    vocab.setCategorySelection('location', ['Kaldenmoor'])
    expect(vocab.getSelection()).toEqual({ npcs: ['Brannoc'], locations: ['Kaldenmoor'], items: [] })
  })

  it('reset clears every category', () => {
    const vocab = new PromptVocabulary(MODEL_ID)
    vocab.toggle('npc', 'Brannoc', true)
    vocab.toggle('location', 'Kaldenmoor', true)
    vocab.toggle('item', 'Sarcophage', true)
    vocab.reset()
    expect(vocab.getSelection()).toEqual({ npcs: [], locations: [], items: [] })
  })
})

describe('PromptVocabulary.isSelectedName — bare-echo hallucination detection', () => {
  it('matches a selected name exactly', () => {
    const vocab = new PromptVocabulary(MODEL_ID)
    vocab.toggle('npc', 'Stellarius', true)
    expect(vocab.isSelectedName('Stellarius')).toBe(true)
  })

  it('is case, diacritic, and trailing-punctuation insensitive', () => {
    const vocab = new PromptVocabulary(MODEL_ID)
    vocab.toggle('npc', 'Antarès', true)
    expect(vocab.isSelectedName('antares.')).toBe(true)
    expect(vocab.isSelectedName('ANTARÈS')).toBe(true)
    expect(vocab.isSelectedName('Antarès!')).toBe(true)
  })

  it('does not match when the name is only part of a longer real sentence', () => {
    const vocab = new PromptVocabulary(MODEL_ID)
    vocab.toggle('npc', 'Antarès', true)
    expect(vocab.isSelectedName('Vous rencontrez Antarès, le roi des Elfes.')).toBe(false)
  })

  it('matches a multi-word selected name exactly, in full', () => {
    const vocab = new PromptVocabulary(MODEL_ID)
    vocab.toggle('npc', 'Old Man Tobias', true)
    expect(vocab.isSelectedName('Old Man Tobias')).toBe(true)
    expect(vocab.isSelectedName('Old Man')).toBe(false)
  })

  it('returns false when nothing is selected', () => {
    const vocab = new PromptVocabulary(MODEL_ID)
    expect(vocab.isSelectedName('Stellarius')).toBe(false)
  })

  it('returns false for empty/whitespace-only text', () => {
    const vocab = new PromptVocabulary(MODEL_ID)
    vocab.toggle('npc', 'Stellarius', true)
    expect(vocab.isSelectedName('')).toBe(false)
    expect(vocab.isSelectedName('   ')).toBe(false)
  })

  it('checks across all categories, not just npcs', () => {
    const vocab = new PromptVocabulary(MODEL_ID)
    vocab.toggle('location', 'Kaldenmoor', true)
    vocab.toggle('item', 'Sarcophage', true)
    expect(vocab.isSelectedName('Kaldenmoor')).toBe(true)
    expect(vocab.isSelectedName('Sarcophage')).toBe(true)
  })
})

// These load the real cached Whisper tokenizer (no network needed — already present from
// running the app) to validate actual token math, not just plumbing.
describe('PromptVocabulary — token budget (real tokenizer)', () => {
  it('reports zero used tokens for an empty selection', async () => {
    const vocab = new PromptVocabulary(MODEL_ID)
    const budget = await vocab.getBudget()
    expect(budget.usedTokens).toBe(0)
    expect(budget.overBudget).toBe(false)
    expect(budget.maxContextTokens).toBe(448)
  })

  it('used tokens grow as more names are selected', async () => {
    const vocab = new PromptVocabulary(MODEL_ID)
    const empty = await vocab.getBudget()
    vocab.toggle('npc', 'Brannoc', true)
    const oneName = await vocab.getBudget()
    vocab.toggle('location', 'Kaldenmoor', true)
    const twoNames = await vocab.getBudget()

    expect(oneName.usedTokens).toBeGreaterThan(empty.usedTokens)
    expect(twoNames.usedTokens).toBeGreaterThan(oneName.usedTokens)
  })

  it('returns matching token ids for the current selection, empty when nothing selected', async () => {
    const vocab = new PromptVocabulary(MODEL_ID)
    expect(await vocab.getPromptTokenIds()).toEqual([])

    vocab.toggle('npc', 'Brannoc', true)
    const ids = await vocab.getPromptTokenIds()
    const budget = await vocab.getBudget()
    expect(ids.length).toBe(budget.usedTokens)
    expect(ids.every((id) => Number.isInteger(id))).toBe(true)
  })

  it('flags overBudget and truncates prompt token ids once selection outgrows the hard ceiling itself', async () => {
    const vocab = new PromptVocabulary(MODEL_ID)
    // Deliberately more names than could ever fit even under the hard architectural ceiling.
    for (let i = 0; i < 400; i++) {
      vocab.toggle('npc', `Character Name Number ${i} With Extra Words To Inflate Token Count`, true)
    }
    const budget = await vocab.getBudget()
    expect(budget.overBudget).toBe(true)
    expect(budget.availableTokens).toBe(budget.hardCeiling)
    expect(budget.usedTokens).toBeGreaterThan(budget.availableTokens)

    const ids = await vocab.getPromptTokenIds()
    expect(ids.length).toBe(budget.availableTokens)
  })

  it('defaults to a deliberately small ceiling, not the hard architectural max, when the selection is small', async () => {
    const vocab = new PromptVocabulary(MODEL_ID)
    const budget = await vocab.getBudget()
    expect(budget.availableTokens).toBeLessThan(budget.hardCeiling)
    expect(budget.hardCeiling).toBe(320) // 448 - 128 reserved
  })

  it('setMaxPromptTokens raises the ceiling when set above the selection cost', async () => {
    const vocab = new PromptVocabulary(MODEL_ID)
    vocab.toggle('npc', 'Brannoc', true)
    vocab.toggle('location', 'Kaldenmoor', true)
    const fullIds = await vocab.getPromptTokenIds()
    const usedTokens = (await vocab.getBudget()).usedTokens

    vocab.setMaxPromptTokens(usedTokens + 50)
    const budget = await vocab.getBudget()
    expect(budget.availableTokens).toBe(usedTokens + 50)
    expect(budget.overBudget).toBe(false)
    expect(await vocab.getPromptTokenIds()).toEqual(fullIds)
  })

  it('setMaxPromptTokens below the selection cost does not truncate — the floor tracks the selection instead', async () => {
    const vocab = new PromptVocabulary(MODEL_ID)
    vocab.toggle('npc', 'Brannoc', true)
    vocab.toggle('location', 'Kaldenmoor', true)
    const fullIds = await vocab.getPromptTokenIds()
    const usedTokens = (await vocab.getBudget()).usedTokens

    vocab.setMaxPromptTokens(1)
    const budget = await vocab.getBudget()
    expect(budget.availableTokens).toBe(usedTokens)
    expect(budget.overBudget).toBe(false)
    expect(await vocab.getPromptTokenIds()).toEqual(fullIds)
  })

  it('setMaxPromptTokens(0) disables the prompt entirely, even with names selected — the one case that does not floor at the selection', async () => {
    const vocab = new PromptVocabulary(MODEL_ID)
    vocab.toggle('npc', 'Brannoc', true)
    vocab.setMaxPromptTokens(0)
    const budget = await vocab.getBudget()
    expect(budget.availableTokens).toBe(0)
    expect(await vocab.getPromptTokenIds()).toEqual([])
  })

  it('a selection that outgrows the hard ceiling itself is still truncated, regardless of slider preference', async () => {
    const vocab = new PromptVocabulary(MODEL_ID)
    for (let i = 0; i < 400; i++) {
      vocab.toggle('npc', `Character Name Number ${i} With Extra Words To Inflate Token Count`, true)
    }
    vocab.setMaxPromptTokens(99999)
    const budget = await vocab.getBudget()
    expect(budget.availableTokens).toBe(budget.hardCeiling)
    expect(budget.overBudget).toBe(true)

    const ids = await vocab.getPromptTokenIds()
    expect(ids.length).toBe(budget.hardCeiling)
  })

  it('setMaxPromptTokens clamps its own preference to [0, hardCeiling], independent of the selection floor', async () => {
    const vocab = new PromptVocabulary(MODEL_ID)
    vocab.setMaxPromptTokens(-50)
    expect((await vocab.getBudget()).availableTokens).toBe(0)

    vocab.setMaxPromptTokens(99999)
    const budget = await vocab.getBudget()
    expect(budget.availableTokens).toBe(budget.hardCeiling)
  })
})
