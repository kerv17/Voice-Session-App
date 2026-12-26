import Store from 'electron-store'
import type {
  CampaignProfileOverride,
  WhisperDeviceOption,
  SettingsView,
  TranscriptionProviderOption,
  DeepgramLanguageOption
} from '@shared/types'
import { DEFAULT_MECHANICS_GROUPS, enabledGroupTerms, type TermGroup } from '@shared/commonMechanicsTerms'
import type { AppConfig } from './AppConfig'

const DEFAULT_VAULT_ROOT = 'D:\\Documents\\Alchamax'
const DEFAULT_GEMINI_MODEL = 'gemini-flash-lite-latest'
const DEFAULT_WHISPER_MODEL = 'onnx-community/whisper-small'

interface SettingsSchema {
  transcriptionProvider: TranscriptionProviderOption
  deepgramApiKey: string
  deepgramLanguage: DeepgramLanguageOption
  sonioxApiKey: string
  mechanicsGroups: TermGroup[]
  transcriptCleanup: boolean
  llmApiKey: string
  llmModelId: string
  whisperModelId: string
  whisperDevice: WhisperDeviceOption
  vaultRootPath: string
  vaultWriteMode: 'dryrun' | 'live'
  /** '' means "not explicitly set" — derive from vaultRootPath instead, see getVaultConfig(). */
  vaultCliRootPath: string
  campaignOverrides: Record<string, CampaignProfileOverride>
}

/**
 * Persists everything that used to live only in `.env`/hardcoded defaults, so it can be edited
 * from the Settings UI without a code change or restart. Seeded from the existing env vars on
 * first run only — once a value has been saved here, it wins going forward.
 */
export class SettingsStore {
  private readonly store: Store<SettingsSchema>

  constructor() {
    this.store = new Store<SettingsSchema>({
      defaults: {
        // A cloud provider when a key is available (live speaker labels); local Whisper otherwise.
        // Soniox first: it handles French sentences with English spell names in them best.
        transcriptionProvider: process.env.SONIOX_API_KEY ? 'soniox' : process.env.DEEPGRAM_API_KEY ? 'deepgram' : 'local',
        sonioxApiKey: process.env.SONIOX_API_KEY ?? '',
        mechanicsGroups: DEFAULT_MECHANICS_GROUPS,
        transcriptCleanup: true,
        deepgramApiKey: process.env.DEEPGRAM_API_KEY ?? '',
        deepgramLanguage: 'multi',
        llmApiKey: process.env.GEMINI_API_KEY ?? '',
        llmModelId: DEFAULT_GEMINI_MODEL,
        whisperModelId: DEFAULT_WHISPER_MODEL,
        whisperDevice: 'auto',
        vaultRootPath: process.env.VAULT_ROOT_PATH ?? DEFAULT_VAULT_ROOT,
        vaultWriteMode: process.env.VAULT_WRITE_MODE === 'live' ? 'live' : 'dryrun',
        vaultCliRootPath: process.env.VAULT_CLI_ROOT_PATH ?? '',
        campaignOverrides: {}
      }
    })
  }

  getLLMConfig(): { apiKey: string; modelId: string } {
    return { apiKey: this.store.get('llmApiKey'), modelId: this.store.get('llmModelId') }
  }

  setLLMConfig(apiKey: string, modelId: string): void {
    this.store.set({ llmApiKey: apiKey, llmModelId: modelId })
  }

  getTranscriptionConfig(): {
    provider: TranscriptionProviderOption
    deepgramApiKey: string
    deepgramLanguage: DeepgramLanguageOption
    sonioxApiKey: string
  } {
    return {
      provider: this.store.get('transcriptionProvider'),
      deepgramApiKey: this.store.get('deepgramApiKey'),
      deepgramLanguage: this.store.get('deepgramLanguage'),
      sonioxApiKey: this.store.get('sonioxApiKey')
    }
  }

  setTranscriptionConfig(
    config: Partial<{
      provider: TranscriptionProviderOption
      deepgramApiKey: string
      deepgramLanguage: DeepgramLanguageOption
      sonioxApiKey: string
    }>
  ): void {
    const update: Partial<SettingsSchema> = {}
    if (config.provider !== undefined) update.transcriptionProvider = config.provider
    if (config.deepgramApiKey !== undefined) update.deepgramApiKey = config.deepgramApiKey
    if (config.deepgramLanguage !== undefined) update.deepgramLanguage = config.deepgramLanguage
    if (config.sonioxApiKey !== undefined) update.sonioxApiKey = config.sonioxApiKey
    this.store.set(update)
  }

  getVocabularyConfig(): { mechanicsGroups: TermGroup[]; transcriptCleanup: boolean } {
    return { mechanicsGroups: this.store.get('mechanicsGroups'), transcriptCleanup: this.store.get('transcriptCleanup') }
  }

  /** Terms of the enabled groups only — what actually gets used. */
  getEnabledMechanicsTerms(): string[] {
    return enabledGroupTerms(this.store.get('mechanicsGroups'))
  }

  setVocabularyConfig(config: Partial<{ mechanicsGroups: TermGroup[]; transcriptCleanup: boolean }>): void {
    const update: Partial<SettingsSchema> = {}
    if (config.mechanicsGroups !== undefined) update.mechanicsGroups = config.mechanicsGroups
    if (config.transcriptCleanup !== undefined) update.transcriptCleanup = config.transcriptCleanup
    this.store.set(update)
  }

  getWhisperConfig(): { modelId: string; device: WhisperDeviceOption } {
    return { modelId: this.store.get('whisperModelId'), device: this.store.get('whisperDevice') }
  }

  setWhisperConfig(modelId: string, device: WhisperDeviceOption): void {
    this.store.set({ whisperModelId: modelId, whisperDevice: device })
  }

  getVaultConfig(): AppConfig {
    const vaultRootPath = this.store.get('vaultRootPath')
    const explicitCliRoot = this.store.get('vaultCliRootPath')
    return {
      vaultRootPath,
      writeMode: this.store.get('vaultWriteMode'),
      cliRootPath: explicitCliRoot || `${vaultRootPath}\\Mechanics\\CLI`
    }
  }

  setVaultConfig(config: Partial<{ vaultRootPath: string; writeMode: 'dryrun' | 'live'; cliRootPath: string }>): void {
    const update: Partial<SettingsSchema> = {}
    if (config.vaultRootPath !== undefined) update.vaultRootPath = config.vaultRootPath
    if (config.writeMode !== undefined) update.vaultWriteMode = config.writeMode
    if (config.cliRootPath !== undefined) update.vaultCliRootPath = config.cliRootPath
    this.store.set(update)
  }

  getCampaignOverrides(): Record<string, CampaignProfileOverride> {
    return this.store.get('campaignOverrides')
  }

  setCampaignOverride(folderName: string, override: CampaignProfileOverride): void {
    this.store.set('campaignOverrides', { ...this.getCampaignOverrides(), [folderName]: override })
  }

  deleteCampaignOverride(folderName: string): void {
    const overrides = { ...this.getCampaignOverrides() }
    delete overrides[folderName]
    this.store.set('campaignOverrides', overrides)
  }

  toView(): SettingsView {
    const llm = this.getLLMConfig()
    const whisper = this.getWhisperConfig()
    const vault = this.getVaultConfig()
    const transcription = this.getTranscriptionConfig()
    return {
      transcriptionProvider: transcription.provider,
      deepgramApiKey: transcription.deepgramApiKey,
      deepgramLanguage: transcription.deepgramLanguage,
      sonioxApiKey: transcription.sonioxApiKey,
      ...this.getVocabularyConfig(),
      llmApiKey: llm.apiKey,
      llmModelId: llm.modelId,
      whisperModelId: whisper.modelId,
      whisperDevice: whisper.device,
      vaultRootPath: vault.vaultRootPath,
      vaultWriteMode: vault.writeMode,
      vaultCliRootPath: vault.cliRootPath
    }
  }
}
