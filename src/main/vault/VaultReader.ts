import { readFile } from 'node:fs/promises'
import { basename, join, relative } from 'node:path'
import { parseNote } from './frontmatter'
import { walkMarkdownFiles } from './walkMarkdownFiles'
import type { CampaignProfile } from './campaignProfiles.default'

export interface VaultEntity {
  name: string
  aliases: string[]
  /** Absolute path to the note file. */
  path: string
}

/**
 * Indexes a campaign's existing NPC/Location notes for matching. Most real notes have no
 * frontmatter at all (per the vault's actual style — terse prose, not the templates), so `name`
 * falls back to the filename stem when there's no `aliases`/`title` field to prefer instead.
 */
export class VaultReader {
  private npcs: VaultEntity[] | null = null
  private locations: VaultEntity[] | null = null

  constructor(
    private readonly vaultRootPath: string,
    private readonly campaign: CampaignProfile
  ) {}

  async indexNpcs(): Promise<VaultEntity[]> {
    if (!this.npcs) {
      this.npcs = await this.indexFolder(join(this.campaign.rootFolder, this.campaign.npcFolder))
    }
    return this.npcs
  }

  async indexLocations(): Promise<VaultEntity[]> {
    if (!this.locations) {
      this.locations = await this.indexFolder(join(this.campaign.rootFolder, this.campaign.locationFolder))
    }
    return this.locations
  }

  /** Patches the in-memory index after a write, so the next match in this session sees it
   * without a full rescan (an approved create in cycle N must look like an existing entity in
   * cycle N+1, not trigger a duplicate create). */
  refreshAfterWrite(entity: VaultEntity, kind: 'npc' | 'location'): void {
    const list = kind === 'npc' ? this.npcs : this.locations
    if (!list) return
    const existingIndex = list.findIndex((e) => e.path === entity.path)
    if (existingIndex >= 0) list[existingIndex] = entity
    else list.push(entity)
  }

  private async indexFolder(relativeFolder: string): Promise<VaultEntity[]> {
    const absoluteFolder = join(this.vaultRootPath, relativeFolder)
    const files = await walkMarkdownFiles(absoluteFolder)
    const entities: VaultEntity[] = []
    for (const file of files) {
      entities.push(await this.readEntity(file))
    }
    return entities
  }

  private async readEntity(path: string): Promise<VaultEntity> {
    const content = await readFile(path, 'utf-8')
    const { data } = parseNote(content)
    const stem = basename(path, '.md')
    const aliasesRaw = data.aliases
    const aliases = Array.isArray(aliasesRaw) ? aliasesRaw.map(String) : []
    return { name: stem, aliases, path }
  }

  /** Vault-relative path (for display/linking), e.g. "World Almanac/World/NPCs/Rholan.md". */
  relativePath(absolutePath: string): string {
    return relative(this.vaultRootPath, absolutePath).split('\\').join('/')
  }

  npcFolderAbsolute(): string {
    return join(this.vaultRootPath, this.campaign.rootFolder, this.campaign.npcFolder)
  }

  locationFolderAbsolute(): string {
    return join(this.vaultRootPath, this.campaign.rootFolder, this.campaign.locationFolder)
  }
}

