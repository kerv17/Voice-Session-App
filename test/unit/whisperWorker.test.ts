import { describe, expect, it } from 'vitest'
import { classifyTranscript } from '../../src/main/transcription/whisperWorker'

describe('classifyTranscript', () => {
  it('classifies the bare ellipsis hallucination as silence', () => {
    expect(classifyTranscript('...')).toBe('silence')
    expect(classifyTranscript('…')).toBe('silence')
    expect(classifyTranscript('. . .')).toBe('silence')
    expect(classifyTranscript('')).toBe('silence')
  })

  it('classifies real transcribed text as normal', () => {
    expect(classifyTranscript('Bonjour tout le monde.')).toBe('normal')
    expect(classifyTranscript('Hello there')).toBe('normal')
  })

  it('does not classify text that merely ends in an ellipsis as silence', () => {
    expect(classifyTranscript('And then he said...')).toBe('normal')
  })

  it('classifies known Whisper stock hallucinations ("Thank you" / "Merci" and variants)', () => {
    expect(classifyTranscript('Thank you.')).toBe('hallucination')
    expect(classifyTranscript('thank you')).toBe('hallucination')
    expect(classifyTranscript('Thanks for watching!')).toBe('hallucination')
    expect(classifyTranscript('Merci.')).toBe('hallucination')
    expect(classifyTranscript('MERCI')).toBe('hallucination')
    expect(classifyTranscript("Merci d'avoir regardé cette vidéo.")).toBe('hallucination')
    expect(classifyTranscript("Sous-titres réalisés par la communauté d'Amara.org")).toBe('hallucination')
  })

  it('classifies real dialogue that merely contains a hallucination-prone phrase as normal', () => {
    expect(classifyTranscript('Thank you, that means a lot to me.')).toBe('normal')
    expect(classifyTranscript('Merci beaucoup pour votre aide dans cette quête.')).toBe('normal')
  })
})
