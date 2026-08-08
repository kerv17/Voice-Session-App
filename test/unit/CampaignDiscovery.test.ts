import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { discoverCampaigns } from '../../src/main/vault/CampaignDiscovery'

const SCRATCH_VAULT = join(__dirname, '../fixtures/vault-scratch')

describe('discoverCampaigns', () => {
  it('recognizes a Journal de la Compagnie-style campaign shape', async () => {
    const results = await discoverCampaigns(SCRATCH_VAULT)
    const campaignOne = results.find((r) => r.recognized && r.profile.displayName === 'Scratch Campaign One')
    expect(campaignOne?.recognized).toBe(true)
    if (campaignOne?.recognized) {
      expect(campaignOne.profile.sessionJournalFolder).toBe('Journal de la Compagnie')
      // Folder candidates are stored/returned as the literal strings from
      // campaignProfiles.default.ts (forward slashes) — Node's fs APIs accept either
      // separator on Windows, so these aren't normalized to the OS separator.
      expect(campaignOne.profile.npcFolder).toBe('World Almanac/World/NPCs')
      expect(campaignOne.profile.locationFolder).toBe('World Almanac/World/Locations')
      // The scratch fixture has no Items folder for this campaign — itemFolder is best-effort,
      // unlike npc/location, so this must be null rather than failing discovery outright.
      expect(campaignOne.profile.itemFolder).toBeNull()
    }
  })

  it('recognizes a Session Journals-style campaign shape', async () => {
    const results = await discoverCampaigns(SCRATCH_VAULT)
    const campaignTwo = results.find((r) => r.recognized && r.profile.displayName === 'Scratch Campaign Two')
    expect(campaignTwo?.recognized).toBe(true)
    if (campaignTwo?.recognized) {
      expect(campaignTwo.profile.sessionJournalFolder).toBe('Session Journals')
    }
  })

  it('reports an unrecognized folder shape rather than silently skipping or crashing', async () => {
    const results = await discoverCampaigns(SCRATCH_VAULT)
    const novel = results.find((r) => !r.recognized && r.folderName === 'Novel Shape Campaign')
    expect(novel).toBeDefined()
  })

  it('assigns each recognized campaign a distinct, stable-looking id', async () => {
    const results = await discoverCampaigns(SCRATCH_VAULT)
    const ids = results.filter((r) => r.recognized).map((r) => (r.recognized ? r.profile.id : ''))
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every((id) => /^[a-z0-9-]+$/.test(id))).toBe(true)
  })

  it('returns an empty list for a vault with no Campaigns folder', async () => {
    const results = await discoverCampaigns(join(__dirname, '../fixtures/transcripts'))
    expect(results).toEqual([])
  })
})
