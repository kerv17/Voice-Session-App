import 'dotenv/config'
import { app, shell, BrowserWindow, session, desktopCapturer } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { registerIpcHandlers } from './ipc/handlers'
import { LocalWhisperProvider } from './transcription/LocalWhisperProvider'
import { PromptVocabulary } from './transcription/PromptVocabulary'
import { SessionManager } from './session/SessionManager'
import { GeminiProvider } from './llm/GeminiProvider'
import { UnconfiguredLLMProvider } from './llm/UnconfiguredLLMProvider'
import type { LLMProvider } from './llm/LLMProvider'
import { SettingsStore } from './config/SettingsStore'

function createWindow(): BrowserWindow {
  const mainWindow = new BrowserWindow({
    width: 900,
    height: 700,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
    if (is.dev) mainWindow.webContents.openDevTools({ mode: 'detach' })
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return mainWindow
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.voicesessionapp')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // Electron only exposes system-audio loopback capture bundled with a video/screen source
  // (there's no audio-only path) — the renderer requests getDisplayMedia({video:true,audio:true})
  // and immediately discards the video track, keeping just the system-audio track to mix with
  // the mic. Auto-selecting the first screen source here means no OS "share your screen" picker
  // ever appears; the user never sees or interacts with video capture at all.
  session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => {
    desktopCapturer.getSources({ types: ['screen'] }).then((sources) => {
      if (sources.length === 0) {
        console.warn('setDisplayMediaRequestHandler: desktopCapturer returned no screen sources; system audio capture will fail.')
      }
      callback({ video: sources[0], audio: 'loopback' })
    })
  })

  const mainWindow = createWindow()

  const settingsStore = new SettingsStore()

  const { apiKey, modelId: llmModelId } = settingsStore.getLLMConfig()
  let llm: LLMProvider
  try {
    llm = new GeminiProvider(apiKey, llmModelId)
  } catch (err) {
    // Mic capture + transcription (M1) has no dependency on the LLM — a missing API key
    // shouldn't crash the whole app, just disable session/extraction until it's configured
    // (via Settings, without a restart).
    console.warn((err as Error).message)
    llm = new UnconfiguredLLMProvider((err as Error).message)
  }
  const { modelId: whisperModelId, device: whisperDevice } = settingsStore.getWhisperConfig()
  const promptVocabulary = new PromptVocabulary(whisperModelId)
  const sessionManager = new SessionManager(settingsStore.getVaultConfig(), llm, promptVocabulary)
  sessionManager.setCampaignOverrides(settingsStore.getCampaignOverrides())
  const vocab = settingsStore.getVocabularyConfig()
  sessionManager.setMechanicsTerms(settingsStore.getEnabledMechanicsTerms())
  sessionManager.setCleanupEnabled(vocab.transcriptCleanup)
  const transcriptionProvider = new LocalWhisperProvider(whisperModelId, whisperDevice)
  registerIpcHandlers(transcriptionProvider, sessionManager, promptVocabulary, mainWindow.webContents, settingsStore)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
