import { describe, expect, it, vi } from 'vitest'
import { NoteMatcher } from '../../src/main/vault/NoteMatcher'
import type { LLMProvider } from '../../src/main/llm/LLMProvider'
import type { VaultEntity } from '../../src/main/vault/VaultReader'

function makeLlm(disambiguateImpl?: LLMProvider['disambiguate']): LLMProvider {
  return {
    extract: vi.fn(),
    disambiguate: vi.fn(disambiguateImpl ?? (async () => ({ matchIndex: null, reason: 'unused' })))
  }
}

const entities: VaultEntity[] = [
  { name: 'Rholan', aliases: ['le tenancier'], path: '/vault/NPCs/Rholan.md' },
  { name: 'Old Man Tobias', aliases: [], path: '/vault/NPCs/Old Man Tobias.md' }
]

describe('NoteMatcher.resolve', () => {
  it('resolves an exact name match without calling the LLM', async () => {
    const llm = makeLlm()
    const matcher = new NoteMatcher(llm)
    const result = await matcher.resolve('rholan', 'context', entities, '/vault/NPCs')
    expect(result).toMatchObject({ action: 'update', confidence: 'exact', targetPath: entities[0].path })
    expect(llm.disambiguate).not.toHaveBeenCalled()
  })

  it('resolves an exact alias match without calling the LLM', async () => {
    const llm = makeLlm()
    const matcher = new NoteMatcher(llm)
    const result = await matcher.resolve('Le Tenancier', 'context', entities, '/vault/NPCs')
    expect(result).toMatchObject({ action: 'update', confidence: 'exact', targetPath: entities[0].path })
    expect(llm.disambiguate).not.toHaveBeenCalled()
  })

  it('resolves a strong, unambiguous fuzzy match without calling the LLM', async () => {
    const llm = makeLlm()
    const matcher = new NoteMatcher(llm)
    // one-character typo, clearly closer to Rholan than to the other candidate
    const result = await matcher.resolve('Rholann', 'context', entities, '/vault/NPCs')
    expect(result).toMatchObject({ action: 'update', confidence: 'fuzzy', targetPath: entities[0].path })
    expect(llm.disambiguate).not.toHaveBeenCalled()
  })

  it('falls back to the LLM when heuristics are inconclusive, and uses its answer', async () => {
    const llm = makeLlm(async () => ({ matchIndex: 0, reason: 'Same character, nickname' }))
    const matcher = new NoteMatcher(llm)
    // Vague enough that heuristics alone should not confidently resolve it.
    const result = await matcher.resolve('the old man', 'context', entities, '/vault/NPCs')
    expect(llm.disambiguate).toHaveBeenCalledOnce()
    expect(result.action).toBe('update')
    expect(result.confidence).toBe('llm')
  })

  it('creates a new entity when the LLM says "new"', async () => {
    const llm = makeLlm(async () => ({ matchIndex: null, reason: 'Not the same person' }))
    const matcher = new NoteMatcher(llm)
    const result = await matcher.resolve('the old man', 'context', entities, '/vault/NPCs')
    expect(result.action).toBe('create')
    expect(result.confidence).toBe('new')
  })

  it('creates a new entity without calling the LLM when nothing is remotely close', async () => {
    const llm = makeLlm()
    const matcher = new NoteMatcher(llm)
    const result = await matcher.resolve('Zylquorthax the Undying', 'context', entities, '/vault/NPCs')
    expect(result.action).toBe('create')
    expect(result.confidence).toBe('new')
    expect(llm.disambiguate).not.toHaveBeenCalled()
  })

  it('creates a new entity when there are no existing candidates at all', async () => {
    const llm = makeLlm()
    const matcher = new NoteMatcher(llm)
    const result = await matcher.resolve('Anyone', 'context', [], '/vault/NPCs')
    expect(result.action).toBe('create')
    expect(llm.disambiguate).not.toHaveBeenCalled()
  })
})
