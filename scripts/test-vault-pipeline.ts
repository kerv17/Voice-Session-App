import 'dotenv/config'
import { cp, mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GeminiProvider } from '../src/main/llm/GeminiProvider'
import { discoverCampaigns } from '../src/main/vault/CampaignDiscovery'
import { VaultReader } from '../src/main/vault/VaultReader'
import { CliReferenceIndex } from '../src/main/vault/CliReferenceIndex'
import { NoteMatcher } from '../src/main/vault/NoteMatcher'
import { readExistingNote, apply } from '../src/main/vault/NoteWriter'
import { proposeNpcNote } from '../src/main/vault/writers/NpcNoteWriter'
import { proposeLocationNote } from '../src/main/vault/writers/LocationNoteWriter'
import { proposeInteractionNote } from '../src/main/vault/writers/InteractionNoteWriter'
import { proposeCombatLogNote } from '../src/main/vault/writers/CombatLogWriter'
import { proposeSessionJournalNote } from '../src/main/vault/writers/SessionJournalWriter'
import { suggestNextDate } from '../src/main/vault/InGameDateTracker'
import type { CampaignProfile } from '../src/main/vault/campaignProfiles.default'

const REAL_CLI_ROOT = 'D:\\Documents\\Alchamax\\Mechanics\\CLI'
const SCRATCH_FIXTURE = join(__dirname, '../test/fixtures/vault-scratch')
const TRANSCRIPTS_DIR = join(__dirname, '../test/fixtures/transcripts')
const WRITE_DATE = new Date().toISOString().slice(0, 10)

interface PipelineContext {
  vaultRoot: string
  profile: CampaignProfile
  campaignRootAbsolute: string
  reader: VaultReader
  matcher: NoteMatcher
  cli: CliReferenceIndex
  extractor: GeminiProvider
}

async function processSlice(
  ctx: PipelineContext,
  transcriptFile: string,
  language: string,
  sessionNumber: number,
  currentDate: string | null
): Promise<string | null> {
  const { profile, campaignRootAbsolute, reader, matcher, cli, extractor } = ctx
  const transcriptSlice = await readFile(join(TRANSCRIPTS_DIR, transcriptFile), 'utf-8')
  const extraction = await extractor.extract({ transcriptSlice, language })

  console.log(`\n${'='.repeat(70)}\nSession ${sessionNumber} — ${transcriptFile}\n${'='.repeat(70)}`)

  for (const npc of extraction.npcs) {
    const entities = await reader.indexNpcs()
    const match = await matcher.resolve(npc.name, npc.facts.join(' '), entities, reader.npcFolderAbsolute())
    const existing = match.action === 'update' ? await readExistingNote(match.targetPath) : null
    const change = proposeNpcNote({
      matchResult: match,
      aliases: npc.aliases,
      facts: npc.facts,
      campaign: profile.displayName,
      sessionNumber,
      date: WRITE_DATE,
      existing
    })
    console.log(`NPC "${npc.name}" -> ${match.action} [${match.confidence}]: ${change.summary}`)
    await apply(change)
    reader.refreshAfterWrite({ name: match.displayName, aliases: npc.aliases, path: match.targetPath }, 'npc')
  }

  for (const loc of extraction.locations) {
    const entities = await reader.indexLocations()
    const match = await matcher.resolve(loc.name, loc.facts.join(' '), entities, reader.locationFolderAbsolute())
    const existing = match.action === 'update' ? await readExistingNote(match.targetPath) : null
    const change = proposeLocationNote({
      matchResult: match,
      aliases: [],
      facts: loc.facts,
      campaign: profile.displayName,
      sessionNumber,
      date: WRITE_DATE,
      existing
    })
    console.log(`Location "${loc.name}" -> ${match.action} [${match.confidence}]: ${change.summary}`)
    await apply(change)
    reader.refreshAfterWrite({ name: match.displayName, aliases: [], path: match.targetPath }, 'location')
  }

  for (const interaction of extraction.interactions) {
    const change = proposeInteractionNote({
      title: interaction.title,
      participants: interaction.participants,
      location: interaction.location,
      kind: interaction.kind,
      summary: interaction.summary,
      campaign: profile.displayName,
      campaignRootAbsolute,
      sessionJournalFolder: profile.sessionJournalFolder,
      interactionSubfolder: profile.interactionSubfolder,
      sessionNumber,
      date: WRITE_DATE
    })
    console.log(`Interaction "${interaction.title}" -> create: ${change.summary}`)
    await apply(change)
  }

  let combatLogCreatedThisSession = false
  if (extraction.combatEvents.length > 0) {
    const combatLogPath = join(
      campaignRootAbsolute,
      profile.sessionJournalFolder,
      profile.combatLogSubfolder,
      `Combat Log - Session ${sessionNumber}.md`
    )
    const existing = await readExistingNote(combatLogPath)
    const change = proposeCombatLogNote({
      campaign: profile.displayName,
      campaignRootAbsolute,
      sessionJournalFolder: profile.sessionJournalFolder,
      combatLogSubfolder: profile.combatLogSubfolder,
      sessionNumber,
      date: WRITE_DATE,
      events: extraction.combatEvents,
      existing
    })
    console.log(`Combat log -> ${change.action}: ${change.summary}`)
    await apply(change)
    combatLogCreatedThisSession = true
  }

  for (const mention of extraction.mechanicMentions) {
    const match = await cli.match(mention.term, mention.category)
    console.log(
      match
        ? `Mechanic "${mention.term}" (${mention.category}) -> [[${match.slug}|${match.displayName}]]`
        : `Mechanic "${mention.term}" (${mention.category}) -> no confident CLI match`
    )
  }

  const dateSuggestion = suggestNextDate(currentDate, extraction.inGameDate)
  console.log(`In-game date suggestion: ${dateSuggestion.suggestedDate ?? '(none)'} — ${dateSuggestion.reason}`)

  const sjPath = join(campaignRootAbsolute, profile.sessionJournalFolder, `Session ${sessionNumber}.md`)
  const sjExisting = await readExistingNote(sjPath)
  const sjChange = proposeSessionJournalNote({
    campaignRootAbsolute,
    sessionJournalFolder: profile.sessionJournalFolder,
    sessionNumber,
    bullets: extraction.sessionBullets,
    fcDate: dateSuggestion.suggestedDate,
    combatLogCreatedThisSession,
    existing: sjExisting
  })
  console.log(`Session journal -> ${sjChange.action}: ${sjChange.summary}`)
  await apply(sjChange)

  return dateSuggestion.suggestedDate ?? currentDate
}

async function main(): Promise<void> {
  const vaultRoot = await mkdtemp(join(tmpdir(), 'vault-pipeline-test-'))
  await cp(SCRATCH_FIXTURE, vaultRoot, { recursive: true })
  console.log(`Scratch vault copied to: ${vaultRoot}`)

  const discovered = await discoverCampaigns(vaultRoot)
  console.log(
    'Discovered campaigns:',
    discovered.map((c) => (c.recognized ? c.profile.displayName : `${c.folderName} (unrecognized)`))
  )
  const campaignOne = discovered.find((c) => c.recognized && c.profile.displayName === 'Scratch Campaign One')
  if (!campaignOne || !campaignOne.recognized) throw new Error('Scratch Campaign One not discovered as expected')
  const profile = campaignOne.profile

  const ctx: PipelineContext = {
    vaultRoot,
    profile,
    campaignRootAbsolute: join(vaultRoot, profile.rootFolder),
    reader: new VaultReader(vaultRoot, profile),
    matcher: new NoteMatcher(new GeminiProvider()),
    cli: new CliReferenceIndex(REAL_CLI_ROOT),
    extractor: new GeminiProvider()
  }

  let currentDate: string | null = '591-04-20' // seeded from the fixture's Session 1.md fc-date

  // Session 36: a brand-new NPC/Location scene (tavern), plus a combat scene with real CLI-
  // matchable mechanic terms — exercises create-path NPC/Location/Interaction/CombatLog writes.
  currentDate = await processSlice(ctx, 'fr-tavern-interaction.txt', 'french', 36, currentDate)
  currentDate = await processSlice(ctx, 'fr-en-mixed-combat.txt', 'french', 36, currentDate)

  // Session 37: re-run the SAME tavern scene — Brannoc/Ossian/Kaldenmoor should now resolve as
  // UPDATES to what session 36 just created, not duplicate creates.
  currentDate = await processSlice(ctx, 'fr-tavern-interaction.txt', 'french', 37, currentDate)

  console.log(`\n${'='.repeat(70)}\nDone. Inspect the output vault at:\n${vaultRoot}\n${'='.repeat(70)}`)
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
