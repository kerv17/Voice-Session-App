import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { CampaignProfileOverride } from '@shared/types'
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
 *
 * `overrides` (keyed by folder name) comes from the Settings campaign editor for folders whose
 * shape genuinely doesn't match any known candidate list — a folder with a saved override is
 * promoted to `recognized: true` using the override's paths verbatim, but only once those paths
 * are verified to actually exist (a stale override pointing at a since-renamed/deleted folder
 * should fall back to unrecognized, not silently produce a broken profile).
 */
export async function discoverCampaigns(
  vaultRootPath: string,
  language: string = DEFAULT_LANGUAGE,
  overrides: Record<string, CampaignProfileOverride> = {}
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
      const override = overrides[folderName]
      const overrideValid =
        override &&
        existsSync(join(absoluteRoot, override.npcFolder)) &&
        existsSync(join(absoluteRoot, override.locationFolder))
      if (override && overrideValid) {
        results.push({
          recognized: true,
          profile: {
            id: toId(folderName),
            displayName: folderName,
            rootFolder,
            npcFolder: override.npcFolder,
            locationFolder: override.locationFolder,
            itemFolder:
              override.itemFolder && existsSync(join(absoluteRoot, override.itemFolder))
                ? override.itemFolder
                : null,
            partyFolder: override.partyFolder,
            sessionJournalFolder: override.sessionJournalFolder,
            combatLogSubfolder: override.combatLogSubfolder,
            interactionSubfolder: override.interactionSubfolder,
            language: override.language
          }
        })
        continue
      }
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

/**
 * Recursively lists real subfolders under `absoluteRoot` (relative paths, forward-slash
 * separated) up to `maxDepth` levels — used to populate the Settings campaign editor's dropdowns
 * with paths that actually exist on disk, rather than relying on free-text entry.
 */
export async function listVaultSubfolders(absoluteRoot: string, maxDepth = 3): Promise<string[]> {
  const results: string[] = []

  async function walk(dir: string, relative: string, depth: number): Promise<void> {
    if (depth > maxDepth) return
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const rel = relative ? `${relative}/${entry.name}` : entry.name
      results.push(rel)
      await walk(join(dir, entry.name), rel, depth + 1)
    }
  }

  await walk(absoluteRoot, '', 1)
  return results
}
