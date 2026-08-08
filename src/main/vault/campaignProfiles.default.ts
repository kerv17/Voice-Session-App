export interface CampaignProfile {
  id: string
  displayName: string
  /** Relative to the vault root, e.g. "Campaigns/Scratch Campaign One". */
  rootFolder: string
  /** Relative to rootFolder. */
  npcFolder: string
  locationFolder: string
  /** Relative to rootFolder — campaign-specific unique items (not the generic Mechanics/CLI
   * reference). Best-effort: null if this campaign has no folder matching a known candidate,
   * since not every campaign necessarily tracks unique items as their own notes. */
  itemFolder: string | null
  /** Player-authored PC notes — link-only, this tool never creates/overwrites files here. */
  partyFolder: string
  sessionJournalFolder: string
  /** Relative to sessionJournalFolder. */
  combatLogSubfolder: string
  interactionSubfolder: string
  language: string
}

// Known folder-shape signatures observed across existing campaigns — checked in this order,
// first match wins. New campaigns don't need a code change here as long as they follow one of
// these; only a genuinely novel shape needs the CampaignDiscovery setup-step fallback.
export const NPC_FOLDER_CANDIDATES = ['World Almanac/World/NPCs', 'World Almanac/NPCs']
export const LOCATION_FOLDER_CANDIDATES = ['World Almanac/World/Locations', 'World Almanac/Locations']
export const ITEM_FOLDER_CANDIDATES = ['World Almanac/World/Items', 'World Almanac/Items']
export const SESSION_JOURNAL_FOLDER_CANDIDATES = ['Journal de la Compagnie', 'Session Journals']
export const PARTY_FOLDER_CANDIDATES = ['The Party']

export const DEFAULT_LANGUAGE = 'french'
