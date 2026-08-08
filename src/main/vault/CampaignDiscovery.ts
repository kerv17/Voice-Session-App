import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import {
  DEFAULT_LANGUAGE,
  ITEM_FOLDER_CANDIDATES,
  LOCATION_FOLDER_CANDIDATES,
  NPC_FOLDER_CANDIDATES,
  PARTY_FOLDER_CANDIDATES,
  SESSION_JOURNAL_FOLDER_CANDIDATES,
  type CampaignProfile
} from './campaignProfiles.default'

export interface RecognizedCampaign {
  recognized: true
  profile: CampaignProfile
}

export interface UnrecognizedCampaign {
  recognized: false
  folderName: string
  rootFolder: string
}

export type DiscoveredCampaign = RecognizedCampaign | UnrecognizedCampaign

function findFirstExisting(absoluteRoot: string, candidates: string[]): string | null {
  for (const candidate of candidates) {
    if (existsSync(join(absoluteRoot, candidate))) return candidate
  }
  return null
}

function toId(folderName: string): string {
  return folderName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/**
 * Scans `<vaultRootPath>/Campaigns/*` and infers a profile for each subfolder whose structure
 * matches a known shape (NPC + Location folders present, per campaignProfiles.default.ts).
 * A subfolder that doesn't match anything recognized is still reported — as `recognized: false`
 * — so the caller can offer a one-time manual setup step rather than silently ignoring it.
 */
export async function discoverCampaigns(
  vaultRootPath: string,
  language: string = DEFAULT_LANGUAGE
): Promise<DiscoveredCampaign[]> {
  const campaignsRoot = join(vaultRootPath, 'Campaigns')
  let entries
  try {
    entries = await readdir(campaignsRoot, { withFileTypes: true })
  } catch {
    return []
  }

  const results: DiscoveredCampaign[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const folderName = entry.name
    const rootFolder = join('Campaigns', folderName)
    const absoluteRoot = join(vaultRootPath, rootFolder)

    const npcFolder = findFirstExisting(absoluteRoot, NPC_FOLDER_CANDIDATES)
    const locationFolder = findFirstExisting(absoluteRoot, LOCATION_FOLDER_CANDIDATES)

    if (!npcFolder || !locationFolder) {
      results.push({ recognized: false, folderName, rootFolder })
      continue
    }

    const sessionJournalFolder =
      findFirstExisting(absoluteRoot, SESSION_JOURNAL_FOLDER_CANDIDATES) ?? SESSION_JOURNAL_FOLDER_CANDIDATES[0]
    const partyFolder = findFirstExisting(absoluteRoot, PARTY_FOLDER_CANDIDATES) ?? PARTY_FOLDER_CANDIDATES[0]
    // Best-effort, unlike npc/location — a campaign with no unique-items folder is still a
    // perfectly recognized campaign, it just has nothing to offer for that part of the prompt
    // vocabulary picker.
    const itemFolder = findFirstExisting(absoluteRoot, ITEM_FOLDER_CANDIDATES)

    results.push({
      recognized: true,
      profile: {
        id: toId(folderName),
        displayName: folderName,
        rootFolder,
        npcFolder,
        locationFolder,
        itemFolder,
        partyFolder,
        sessionJournalFolder,
        // Relative to sessionJournalFolder (not the campaign root) — the writers join this
        // onto sessionJournalFolder themselves, so it must NOT be pre-joined here too.
        combatLogSubfolder: 'Combat Logs',
        interactionSubfolder: 'Interactions',
        language
      }
    })
  }
  return results
}
