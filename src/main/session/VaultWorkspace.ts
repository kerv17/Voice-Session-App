import { existsSync } from 'node:fs'
import { cp, mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig } from '../config/AppConfig'
import type { CampaignProfile } from '../vault/campaignProfiles.default'
import { parseNote } from '../vault/frontmatter'

export interface VaultWorkspace {
  /** Root all vault writes happen against for this session. Reads (VaultReader, CliReferenceIndex)
   * always come from this same root too, so the in-memory index and the files on disk never
   * disagree about what state the campaign is in. */
  workingRoot: string
  isDryRun: boolean
}

/** Dry-run (the default): copies just the selected campaign's folder into a fresh temp
 * directory, so the whole session operates on a throwaway mirror and the real vault is never
 * touched. Live mode (opt-in via VAULT_WRITE_MODE=live) skips the copy and writes straight into
 * the real vault. Only the one campaign folder is copied, not the whole vault — Mechanics/CLI is
 * read-only reference data and is always read from the real path regardless of mode. */
export async function prepareWorkingRoot(appConfig: AppConfig, profile: CampaignProfile): Promise<VaultWorkspace> {
  if (appConfig.writeMode === 'live') {
    return { workingRoot: appConfig.vaultRootPath, isDryRun: false }
  }
  const tempRoot = await mkdtemp(join(tmpdir(), 'dnd-summarizer-session-'))
  const sourceCampaignAbsolute = join(appConfig.vaultRootPath, profile.rootFolder)
  const destCampaignAbsolute = join(tempRoot, profile.rootFolder)
  await cp(sourceCampaignAbsolute, destCampaignAbsolute, { recursive: true })
  return { workingRoot: tempRoot, isDryRun: true }
}

/** Best-effort seed for the running in-game date: the most recent prior session's journal
 * fc-date, if present. Never guesses past the first prior session it finds — no fc-date there
 * means the campaign hasn't started tracking it yet, not that an older session should be tried. */
export async function seedInGameDate(
  workingRoot: string,
  profile: CampaignProfile,
  sessionNumber: number
): Promise<string | null> {
  for (let n = sessionNumber - 1; n >= 1; n--) {
    const path = join(workingRoot, profile.rootFolder, profile.sessionJournalFolder, `Session ${n}.md`)
    if (!existsSync(path)) continue
    const content = await readFile(path, 'utf-8')
    const { data } = parseNote(content)
    const fcDate = data['fc-date']
    return typeof fcDate === 'string' ? fcDate : null
  }
  return null
}
