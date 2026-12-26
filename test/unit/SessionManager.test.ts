import { cp, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionManager } from '../../src/main/session/SessionManager'
import { PromptVocabulary } from '../../src/main/transcription/PromptVocabulary'
import type { ExtractionResult } from '../../src/main/llm/schema/extractionResult.schema'
import type { ExtractionContext, LLMProvider } from '../../src/main/llm/LLMProvider'

function npcExtraction(name: string): ExtractionResult {
  return {
    detectedLanguage: 'french',
    sessionBullets: [],
    npcs: [{ name, aliases: [], facts: [`${name} parle`] }],
    locations: [],
    interactions: [],
    combatEvents: [],
    mechanicMentions: [],
    inGameDate: { signal: 'none', detail: null }
  }
}

let vaultRoot: string
let workingRoot: string | null
let campaignId: string
let manager: SessionManager
let errors: string[]
let extract: ReturnType<typeof vi.fn<(context: ExtractionContext) => Promise<ExtractionResult>>>

const npcCards = (): string[] =>
  manager
    .listPendingProposals()
    .filter((p) => p.kind === 'npc')
    .map((p) => p.summary)

beforeEach(async () => {
  vaultRoot = await mkdtemp(join(tmpdir(), 'session-manager-unit-'))
  await cp(join(__dirname, '../fixtures/vault-scratch'), vaultRoot, { recursive: true })
  extract = vi.fn()
  const llm: LLMProvider = { extract, disambiguate: vi.fn(async () => ({ matchIndex: null, reason: 'new' })) }
  manager = new SessionManager(
    { vaultRootPath: vaultRoot, writeMode: 'dryrun', cliRootPath: join(vaultRoot, 'no-cli') },
    llm,
    new PromptVocabulary('unused')
  )
  errors = []
  manager.on('error', (m: string) => errors.push(m))
  campaignId = (await manager.listCampaigns()).find((c) => c.displayName === 'Scratch Campaign One')!.id
  workingRoot = (await manager.start(campaignId, 36)).workingRoot
})

afterEach(async () => {
  await rm(vaultRoot, { recursive: true, force: true })
  if (workingRoot) await rm(workingRoot, { recursive: true, force: true })
})

describe('SessionManager.stop', () => {
  it('keeps unapproved cards, which can still be approved afterwards', async () => {
    extract.mockResolvedValueOnce(npcExtraction('Zorvane'))
    manager.appendTranscript('Zorvane entre.', 'french')
    await manager.triggerExtractionNow()
    await manager.stop()

    const card = manager.listPendingProposals().find((p) => p.kind === 'npc')!
    expect(card.summary).toContain('Zorvane')
    await manager.approveProposal(card.id)
    expect(await readFile(join(workingRoot!, card.displayPath), 'utf-8')).toContain('Zorvane parle')
  })

  it('analyses what was said since the last cycle', async () => {
    extract.mockResolvedValueOnce(npcExtraction('Zorvane'))
    manager.appendTranscript('Les derniers mots.', 'french')
    await manager.stop()

    expect(extract).toHaveBeenCalledTimes(1)
    expect(extract.mock.calls[0][0].transcriptSlice).toContain('Les derniers mots.')
    expect(npcCards()).toHaveLength(1)
  })

  it('also analyses words that arrive while an earlier cycle is still running', async () => {
    let answer!: (r: ExtractionResult) => void
    extract.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    extract.mockResolvedValueOnce(npcExtraction('Quillon'))
    manager.appendTranscript('Premier.', 'french')
    const running = manager.triggerExtractionNow()
    await vi.waitFor(() => expect(extract).toHaveBeenCalledTimes(1))
    manager.appendTranscript('Dernier.', 'french')
    const stopped = manager.stop()
    answer(npcExtraction('Zorvane'))
    await Promise.all([running, stopped])

    expect(extract.mock.calls[1][0].transcriptSlice).toBe('Dernier.')
    expect(npcCards()).toHaveLength(2)
  })

  it('keeps the last part for a retry when its analysis fails', async () => {
    extract.mockRejectedValueOnce(new Error('503'))
    extract.mockResolvedValueOnce(npcExtraction('Zorvane'))
    manager.appendTranscript('Les derniers mots.', 'french')
    await manager.stop()
    expect(errors[0]).toMatch(/last part.*503/)
    expect(manager.unreviewedWork().unanalysedTranscript).toBe(true)

    await manager.triggerExtractionNow()
    expect(extract.mock.calls[1][0].transcriptSlice).toContain('Les derniers mots.')
    expect(npcCards()).toHaveLength(1)
    expect(manager.unreviewedWork().unanalysedTranscript).toBe(false)
  })

  it('does not let a new session silently discard unreviewed cards', async () => {
    extract.mockResolvedValueOnce(npcExtraction('Zorvane'))
    manager.appendTranscript('Zorvane entre.', 'french')
    await manager.stop()
    expect(manager.isRecording()).toBe(false)

    await expect(manager.start(campaignId, 37)).rejects.toThrow(/cards to review/)
    expect(npcCards()).toHaveLength(1)

    await rm(workingRoot!, { recursive: true, force: true })
    workingRoot = (await manager.start(campaignId, 37, true)).workingRoot
    expect(manager.isRecording()).toBe(true)
    expect(manager.listPendingProposals()).toHaveLength(0)
  })

  it("ignores a stopped session's late analysis once a new session has replaced it", async () => {
    let answer!: (r: ExtractionResult) => void
    extract.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const onProposals = vi.fn()
    manager.on('proposals', onProposals)
    manager.appendTranscript('Fin.', 'french')
    const stopped = manager.stop()
    await vi.waitFor(() => expect(extract).toHaveBeenCalled())

    await rm(workingRoot!, { recursive: true, force: true })
    workingRoot = (await manager.start(campaignId, 37, true)).workingRoot
    answer(npcExtraction('Zorvane'))
    await stopped
    expect(onProposals).not.toHaveBeenCalled()
    expect(manager.listPendingProposals()).toHaveLength(0)
  })
})
