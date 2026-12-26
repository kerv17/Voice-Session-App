import 'dotenv/config'
import { cp, mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GeminiProvider } from '../src/main/llm/GeminiProvider'
import { SessionManager } from '../src/main/session/SessionManager'
import { PromptVocabulary } from '../src/main/transcription/PromptVocabulary'
import { DEFAULT_MODEL } from '../src/main/transcription/LocalWhisperProvider'
import type { AppConfig } from '../src/main/config/AppConfig'
import type { ExtractionCycleEvent } from '../src/shared/types'

// End-to-end M4 smoke test: drives SessionManager exactly like the live app's IPC handlers do
// (start -> appendTranscript -> triggerExtractionNow -> list/approve proposals -> stop), against
// a scratch copy of the vault fixture so nothing here ever touches the real vault. Mechanics/CLI
// stays pointed at the real, read-only reference data (per the M3 decision) so mechanic-term
// linking is exercised against realistic data instead of an invented fixture.
//
// Proposals are approved immediately after every cycle (not batched at the end) — that's the
// realistic usage pattern and the one that exercises the "regenerate from an on-disk baseline
// that already reflects an earlier approval" path, which is where cross-cycle dedup bugs live.
const REAL_CLI_ROOT = 'D:\\Documents\\Alchamax\\Mechanics\\CLI'
const SCRATCH_FIXTURE = join(__dirname, '../test/fixtures/vault-scratch')
const TRANSCRIPTS_DIR = join(__dirname, '../test/fixtures/transcripts')

async function readTranscript(file: string): Promise<string> {
  return readFile(join(TRANSCRIPTS_DIR, file), 'utf-8')
}

async function runCycleAndApproveAll(manager: SessionManager, label: string, transcriptFile: string): Promise<void> {
  console.log(`--- ${label} ---`)
  manager.appendTranscript(await readTranscript(transcriptFile), 'french')
  await manager.triggerExtractionNow()
  const pending = manager.listPendingProposals()
  for (const p of pending) {
    console.log(`  [${p.kind}/${p.action}] ${p.displayPath} — ${p.summary}`)
    await manager.approveProposal(p.id)
  }
}

async function main(): Promise<void> {
  const simulatedRealVault = await mkdtemp(join(tmpdir(), 'session-manager-test-vault-'))
  await cp(SCRATCH_FIXTURE, simulatedRealVault, { recursive: true })
  console.log(`Simulated "real" vault (never written to by this test): ${simulatedRealVault}`)

  const appConfig: AppConfig = {
    vaultRootPath: simulatedRealVault,
    writeMode: 'dryrun',
    cliRootPath: REAL_CLI_ROOT
  }
  const manager = new SessionManager(appConfig, new GeminiProvider(), new PromptVocabulary(DEFAULT_MODEL))

  manager.on('proposals', (_e: ExtractionCycleEvent) => {})
  manager.on('error', (msg: string) => console.error('SessionManager error:', msg))
  manager.on('rejected', (id: string) => console.log(`  rejected: ${id}`))

  const campaigns = await manager.listCampaigns()
  console.log(
    'Discovered campaigns:',
    campaigns.map((c) => c.displayName)
  )
  const campaign = campaigns.find((c) => c.recognized && c.displayName === 'Scratch Campaign One')
  if (!campaign) throw new Error('Scratch Campaign One not discovered as expected')

  const info = await manager.start(campaign.id, 36)
  console.log(`\nSession started — dry-run: ${info.isDryRun}, working root: ${info.workingRoot}\n`)

  // Cycle 1: no combat — session journal gets created without a combat backlink yet.
  await runCycleAndApproveAll(manager, 'cycle 1: tavern interaction', 'fr-tavern-interaction.txt')
  // Cycle 2: combat — combat log created, session journal updated to add the backlink.
  await runCycleAndApproveAll(manager, 'cycle 2: mixed combat scene', 'fr-en-mixed-combat.txt')
  // Cycle 3: no combat again — regenerates the session journal from a disk baseline that
  // ALREADY has the backlink. This is exactly the path that had a duplication bug.
  await runCycleAndApproveAll(manager, 'cycle 3: re-process the tavern scene', 'fr-tavern-interaction.txt')

  const stillPending = manager.listPendingProposals()
  if (stillPending.length !== 0) {
    throw new Error(`Expected no pending proposals after approving every cycle, found ${stillPending.length}`)
  }

  const sessionJournalPath = join(
    info.workingRoot,
    'Campaigns',
    'Scratch Campaign One',
    'Journal de la Compagnie',
    'Session 36.md'
  )
  const journalContent = await readFile(sessionJournalPath, 'utf-8')
  const combatBacklinkCount = journalContent.split('Combat : [[Combat Log - Session 36]]').length - 1
  if (combatBacklinkCount !== 1) {
    throw new Error(`Expected exactly 1 combat backlink in the session journal, found ${combatBacklinkCount}`)
  }
  console.log('\nSession journal combat backlink appears exactly once across 3 approved cycles — OK')

  const brannocPath = join(
    info.workingRoot,
    'Campaigns',
    'Scratch Campaign One',
    'World Almanac',
    'World',
    'NPCs',
    'Brannoc.md'
  )
  const brannocContent = await readFile(brannocPath, 'utf-8')
  const delineatedBlockCount = (brannocContent.match(/<!-- dnd-summarizer:/g) ?? []).length
  console.log(`Brannoc.md has ${delineatedBlockCount} delineated append block(s) (create body + 1 update cycle)`)

  await manager.stop()

  console.log(`\n${'='.repeat(70)}\nDone. Inspect the dry-run working root at:\n${info.workingRoot}\n${'='.repeat(70)}`)
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
