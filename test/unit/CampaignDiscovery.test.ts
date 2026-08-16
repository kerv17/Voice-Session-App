import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { discoverCampaigns, listVaultSubfolders } from '../../src/main/vault/CampaignDiscovery'
import type { CampaignProfileOverride } from '../../src/shared/types'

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

  it('promotes an unrecognized folder to recognized when a valid Settings override exists', async () => {
    // The fixture's only subfolder is "Notes" — doesn't matter semantically for this test, only
    // that the override's paths actually exist on disk, which is what promotion checks for.
    const override: CampaignProfileOverride = {
      npcFolder: 'Notes',
      locationFolder: 'Notes',
      itemFolder: null,
      partyFolder: 'Notes',
      sessionJournalFolder: 'Notes',
      combatLogSubfolder: 'Combat Logs',
      interactionSubfolder: 'Interactions',
      language: 'english'
    }
    const results = await discoverCampaigns(SCRATCH_VAULT, undefined, { 'Novel Shape Campaign': override })
    const novel = results.find((r) => r.recognized && r.profile.displayName === 'Novel Shape Campaign')
    expect(novel?.recognized).toBe(true)
    if (novel?.recognized) {
      expect(novel.profile.npcFolder).toBe('Notes')
      expect(novel.profile.language).toBe('english')
    }
  })

  it('leaves a folder unrecognized when its override points at paths that do not exist', async () => {
    const override: CampaignProfileOverride = {
      npcFolder: 'Does Not Exist',
      locationFolder: 'Notes',
      itemFolder: null,
      partyFolder: 'Notes',
      sessionJournalFolder: 'Notes',
      combatLogSubfolder: 'Combat Logs',
      interactionSubfolder: 'Interactions',
      language: 'english'
    }
    const results = await discoverCampaigns(SCRATCH_VAULT, undefined, { 'Novel Shape Campaign': override })
    const novel = results.find((r) => r.folderName === 'Novel Shape Campaign' || (r.recognized && r.profile.displayName === 'Novel Shape Campaign'))
    expect(novel?.recognized).toBe(false)
  })
})

describe('listVaultSubfolders', () => {
  it('lists real subfolders under a campaign root', async () => {
    const results = await listVaultSubfolders(join(SCRATCH_VAULT, 'Campaigns', 'Novel Shape Campaign'))
    expect(results).toContain('Notes')
  })

  it('returns an empty list for a path that does not exist', async () => {
    const results = await listVaultSubfolders(join(SCRATCH_VAULT, 'Campaigns', 'Nonexistent'))
    expect(results).toEqual([])
  })
})
