import { useCallback, useEffect, useState } from 'react'
import type { CampaignFolderView, CampaignProfileOverride, SettingsView, WhisperDeviceOption } from '@shared/types'

const WHISPER_MODEL_OPTIONS = [
  { value: 'onnx-community/whisper-tiny', label: 'tiny — fastest, least accurate' },
  { value: 'onnx-community/whisper-base', label: 'base' },
  { value: 'onnx-community/whisper-small', label: 'small — default, best CPU accuracy/speed balance' },
  { value: 'onnx-community/whisper-medium', label: 'medium — GPU recommended' },
  { value: 'onnx-community/whisper-large-v3-turbo', label: 'large-v3-turbo — GPU recommended' }
]

const DEVICE_OPTIONS: { value: WhisperDeviceOption; label: string }[] = [
  { value: 'auto', label: 'auto (currently resolves to cpu)' },
  { value: 'cpu', label: 'cpu' },
  { value: 'dml', label: 'dml (DirectML)' },
  { value: 'cuda', label: 'cuda' }
]

const EMPTY_OVERRIDE: CampaignProfileOverride = {
  npcFolder: '',
  locationFolder: '',
  itemFolder: null,
  partyFolder: '',
  sessionJournalFolder: 'Session Journals',
  combatLogSubfolder: 'Combat Logs',
  interactionSubfolder: 'Interactions',
  language: 'french'
}

const labelStyle: React.CSSProperties = { fontSize: 12, opacity: 0.8 }
const rowStyle: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }
const sectionStyle: React.CSSProperties = {
  border: '1px solid #333',
  borderRadius: 6,
  padding: 10,
  marginBottom: 12
}

function CampaignFolderRow({
  folder,
  onSave
}: {
  folder: CampaignFolderView
  onSave: (folderName: string, override: CampaignProfileOverride) => Promise<void>
}): React.JSX.Element {
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<CampaignProfileOverride>(folder.profile ?? EMPTY_OVERRIDE)
  const [saving, setSaving] = useState(false)
  const options = folder.availableSubfolders

  useEffect(() => {
    if (!editing) setForm(folder.profile ?? EMPTY_OVERRIDE)
  }, [folder.profile, editing])

  const canSave = form.npcFolder && form.locationFolder && form.partyFolder && form.sessionJournalFolder

  const save = useCallback(async () => {
    setSaving(true)
    try {
      await onSave(folder.folderName, form)
      setEditing(false)
    } finally {
      setSaving(false)
    }
  }, [folder.folderName, form, onSave])

  if (!editing) {
    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '4px 0',
          borderBottom: '1px solid #2a2a2a'
        }}
      >
        <span style={{ fontSize: 12 }}>
          {folder.folderName}{' '}
          {folder.recognized ? (
            <span style={{ opacity: 0.5 }}>{folder.autoDetected ? '(auto-detected)' : '(manually mapped)'}</span>
          ) : (
            <span style={{ color: '#ff6b6b' }}>(unrecognized — needs setup)</span>
          )}
        </span>
        <button style={{ fontSize: 11 }} onClick={() => setEditing(true)}>
          {folder.recognized ? 'Edit' : 'Set up'}
        </button>
      </div>
    )
  }

  const selectField = (
    field: 'npcFolder' | 'locationFolder' | 'partyFolder' | 'sessionJournalFolder',
    label: string
  ): React.JSX.Element => (
    <div style={rowStyle}>
      <span style={{ ...labelStyle, minWidth: 140 }}>{label}</span>
      <select
        value={form[field]}
        onChange={(e) => setForm((f) => ({ ...f, [field]: e.target.value }))}
        style={{ flex: 1, fontSize: 12 }}
      >
        <option value="">Select…</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </div>
  )

  return (
    <div style={{ padding: '8px 0', borderBottom: '1px solid #2a2a2a' }}>
      <div style={{ fontSize: 12, marginBottom: 6, fontWeight: 'bold' }}>{folder.folderName}</div>
      {selectField('npcFolder', 'NPC folder')}
      {selectField('locationFolder', 'Location folder')}
      <div style={rowStyle}>
        <span style={{ ...labelStyle, minWidth: 140 }}>Item folder (optional)</span>
        <select
          value={form.itemFolder ?? ''}
          onChange={(e) => setForm((f) => ({ ...f, itemFolder: e.target.value || null }))}
          style={{ flex: 1, fontSize: 12 }}
        >
          <option value="">None</option>
          {options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </div>
      {selectField('partyFolder', 'Party folder')}
      {selectField('sessionJournalFolder', 'Session journal folder')}
      <div style={rowStyle}>
        <span style={{ ...labelStyle, minWidth: 140 }}>Combat log subfolder</span>
        <input
          value={form.combatLogSubfolder}
          onChange={(e) => setForm((f) => ({ ...f, combatLogSubfolder: e.target.value }))}
          style={{ flex: 1, fontSize: 12 }}
        />
      </div>
      <div style={rowStyle}>
        <span style={{ ...labelStyle, minWidth: 140 }}>Interaction subfolder</span>
        <input
          value={form.interactionSubfolder}
          onChange={(e) => setForm((f) => ({ ...f, interactionSubfolder: e.target.value }))}
          style={{ flex: 1, fontSize: 12 }}
        />
      </div>
      <div style={rowStyle}>
        <span style={{ ...labelStyle, minWidth: 140 }}>Language</span>
        <input
          value={form.language}
          onChange={(e) => setForm((f) => ({ ...f, language: e.target.value }))}
          style={{ flex: 1, fontSize: 12 }}
        />
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        <button onClick={save} disabled={!canSave || saving} style={{ fontSize: 12 }}>
          {saving ? 'Saving…' : 'Save mapping'}
        </button>
        <button onClick={() => setEditing(false)} style={{ fontSize: 12 }}>
          Cancel
        </button>
      </div>
    </div>
  )
}

/** Settings panel: LLM provider/API key, local Whisper model+device, vault location/write mode,
 * and the campaign-profile editor for folders CampaignDiscovery couldn't auto-recognize. Every
 * field applies immediately (no restart) except the LLM section, which has its own explicit Save
 * so a half-typed API key never gets persisted mid-edit. */
export default function Settings({ onClose }: { onClose: () => void }): React.JSX.Element | null {
  const [settings, setSettings] = useState<SettingsView | null>(null)
  const [folders, setFolders] = useState<CampaignFolderView[]>([])

  const [llmApiKey, setLlmApiKey] = useState('')
  const [llmModelId, setLlmModelId] = useState('')
  const [llmStatus, setLlmStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [llmError, setLlmError] = useState<string | null>(null)

  const [vaultRootDraft, setVaultRootDraft] = useState('')
  const [cliRootDraft, setCliRootDraft] = useState('')

  const refreshFolders = useCallback(() => {
    void window.api.listCampaignFolders().then(setFolders)
  }, [])

  useEffect(() => {
    void window.api.getSettings().then((s) => {
      setSettings(s)
      setLlmApiKey(s.llmApiKey)
      setLlmModelId(s.llmModelId)
      setVaultRootDraft(s.vaultRootPath)
      setCliRootDraft(s.vaultCliRootPath)
    })
    refreshFolders()
  }, [refreshFolders])

  const saveLLM = useCallback(async () => {
    setLlmStatus('saving')
    try {
      const updated = await window.api.updateSettings({ llmApiKey, llmModelId })
      setSettings(updated)
      setLlmError(null)
      setLlmStatus('saved')
      setTimeout(() => setLlmStatus((s) => (s === 'saved' ? 'idle' : s)), 2000)
    } catch (err) {
      setLlmStatus('error')
      setLlmError((err as Error).message)
    }
  }, [llmApiKey, llmModelId])

  const updateWhisperModel = useCallback(async (whisperModelId: string) => {
    setSettings(await window.api.updateSettings({ whisperModelId }))
  }, [])

  const updateWhisperDevice = useCallback(async (whisperDevice: WhisperDeviceOption) => {
    setSettings(await window.api.updateSettings({ whisperDevice }))
  }, [])

  const commitVaultRoot = useCallback(async () => {
    if (!settings || vaultRootDraft === settings.vaultRootPath) return
    setSettings(await window.api.updateSettings({ vaultRootPath: vaultRootDraft }))
    refreshFolders()
  }, [settings, vaultRootDraft, refreshFolders])

  const commitCliRoot = useCallback(async () => {
    if (!settings || cliRootDraft === settings.vaultCliRootPath) return
    setSettings(await window.api.updateSettings({ vaultCliRootPath: cliRootDraft }))
  }, [settings, cliRootDraft])

  const updateWriteMode = useCallback(async (vaultWriteMode: 'dryrun' | 'live') => {
    setSettings(await window.api.updateSettings({ vaultWriteMode }))
  }, [])

  const saveCampaignOverride = useCallback(
    async (folderName: string, override: CampaignProfileOverride) => {
      setFolders(await window.api.setCampaignOverride({ folderName, override }))
    },
    []
  )

  if (!settings) return null

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        right: 0,
        bottom: 0,
        width: 420,
        overflowY: 'auto',
        background: '#171717',
        borderLeft: '1px solid #333',
        padding: 16,
        zIndex: 100,
        color: '#eee'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <h3 style={{ margin: 0 }}>Settings</h3>
        <button onClick={onClose}>Close</button>
      </div>

      <div style={sectionStyle}>
        <div style={{ fontSize: 13, fontWeight: 'bold', marginBottom: 8 }}>LLM provider</div>
        <div style={rowStyle}>
          <span style={{ ...labelStyle, minWidth: 90 }}>API key</span>
          <input
            type="password"
            value={llmApiKey}
            onChange={(e) => setLlmApiKey(e.target.value)}
            style={{ flex: 1, fontSize: 12 }}
          />
        </div>
        <div style={rowStyle}>
          <span style={{ ...labelStyle, minWidth: 90 }}>Model id</span>
          <input
            value={llmModelId}
            onChange={(e) => setLlmModelId(e.target.value)}
            placeholder="gemini-flash-lite-latest"
            style={{ flex: 1, fontSize: 12 }}
          />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button onClick={saveLLM} disabled={llmStatus === 'saving'}>
            {llmStatus === 'saving' ? 'Saving…' : 'Save'}
          </button>
          {llmStatus === 'saved' && <span style={{ fontSize: 12, color: '#8fbf7f' }}>Saved</span>}
          {llmStatus === 'error' && <span style={{ fontSize: 12, color: '#ff6b6b' }}>{llmError}</span>}
        </div>
      </div>

      <div style={sectionStyle}>
        <div style={{ fontSize: 13, fontWeight: 'bold', marginBottom: 8 }}>Local transcription</div>
        <div style={rowStyle}>
          <span style={{ ...labelStyle, minWidth: 90 }}>Model</span>
          <select
            value={settings.whisperModelId}
            onChange={(e) => void updateWhisperModel(e.target.value)}
            style={{ flex: 1, fontSize: 12 }}
          >
            {WHISPER_MODEL_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div style={rowStyle}>
          <span style={{ ...labelStyle, minWidth: 90 }}>Device</span>
          <select
            value={settings.whisperDevice}
            onChange={(e) => void updateWhisperDevice(e.target.value as WhisperDeviceOption)}
            style={{ flex: 1, fontSize: 12 }}
          >
            {DEVICE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        {(settings.whisperDevice === 'dml' || settings.whisperDevice === 'cuda') && (
          <div style={{ fontSize: 11, color: '#ffb84d' }}>
            GPU device selected — DirectML has verified decode failures on some hardware. If transcription
            breaks or garbles, switch back to cpu.
          </div>
        )}
      </div>

      <div style={sectionStyle}>
        <div style={{ fontSize: 13, fontWeight: 'bold', marginBottom: 8 }}>Vault</div>
        <div style={rowStyle}>
          <span style={{ ...labelStyle, minWidth: 90 }}>Root path</span>
          <input
            value={vaultRootDraft}
            onChange={(e) => setVaultRootDraft(e.target.value)}
            onBlur={commitVaultRoot}
            style={{ flex: 1, fontSize: 12 }}
          />
        </div>
        <div style={rowStyle}>
          <span style={{ ...labelStyle, minWidth: 90 }}>Write mode</span>
          <select
            value={settings.vaultWriteMode}
            onChange={(e) => void updateWriteMode(e.target.value as 'dryrun' | 'live')}
            style={{ flex: 1, fontSize: 12 }}
          >
            <option value="dryrun">Dry run — writes to a throwaway copy</option>
            <option value="live">Live — writes directly to the real vault</option>
          </select>
        </div>
        {settings.vaultWriteMode === 'live' && (
          <div style={{ fontSize: 11, color: '#ff6b6b', marginBottom: 6 }}>
            Live mode writes directly into your real vault — approved proposals are not reversible.
          </div>
        )}
        <div style={rowStyle}>
          <span style={{ ...labelStyle, minWidth: 90 }}>CLI ref. path</span>
          <input
            value={cliRootDraft}
            onChange={(e) => setCliRootDraft(e.target.value)}
            onBlur={commitCliRoot}
            placeholder={`${settings.vaultRootPath}\\Mechanics\\CLI`}
            style={{ flex: 1, fontSize: 12 }}
          />
        </div>
      </div>

      <div style={sectionStyle}>
        <div style={{ fontSize: 13, fontWeight: 'bold', marginBottom: 8 }}>Campaign setup</div>
        {folders.length === 0 ? (
          <div style={{ fontSize: 12, opacity: 0.5 }}>No campaign folders found under the vault root.</div>
        ) : (
          folders.map((f) => <CampaignFolderRow key={f.folderName} folder={f} onSave={saveCampaignOverride} />)
        )}
      </div>
    </div>
  )
}
