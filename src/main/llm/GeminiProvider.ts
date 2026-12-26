import { z } from 'zod'
import { GoogleGenAI, Type } from '@google/genai'
import type {
  LLMProvider,
  ExtractionContext,
  DisambiguationContext,
  DisambiguationResult,
  SessionRecapContext
} from './LLMProvider'
import { buildSessionRecapSystemInstruction, buildSessionRecapUserPrompt } from './prompts/sessionRecap.prompt'
import { extractionResultSchema, type ExtractionResult } from './schema/extractionResult.schema'
import { buildExtractionSystemInstruction, buildExtractionUserPrompt } from './prompts/extraction.prompt'
import {
  buildDisambiguationSystemInstruction,
  buildDisambiguationUserPrompt
} from './prompts/disambiguation.prompt'

const disambiguationResponseSchema = z.object({
  matchIndex: z.number().int(),
  reason: z.string()
})

// A "-latest" alias rather than a pinned version — a hardcoded model id (e.g.
// gemini-2.5-flash-lite) can get gated off for new API keys as Google ships newer generations,
// which is exactly what happened during development of this file.
const DEFAULT_MODEL = 'gemini-flash-lite-latest'

// Gemini's structured-output schema uses its own OpenAPI-subset format (uppercase Type enum,
// no native "nullable" support we've verified) rather than standard JSON Schema, so this is
// hand-written to match extractionResult.schema.ts rather than auto-derived from the zod schema.
// Fields that are `nullable()` in the zod schema are plain STRING here with an empty-string
// sentinel for "unknown", normalized to null in normalizeNulls() before zod validation.
const extractionJsonSchema = {
  type: Type.OBJECT,
  properties: {
    detectedLanguage: { type: Type.STRING },
    sessionBullets: { type: Type.ARRAY, items: { type: Type.STRING } },
    npcs: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          aliases: { type: Type.ARRAY, items: { type: Type.STRING } },
          facts: { type: Type.ARRAY, items: { type: Type.STRING } }
        },
        required: ['name', 'aliases', 'facts']
      }
    },
    locations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          facts: { type: Type.ARRAY, items: { type: Type.STRING } }
        },
        required: ['name', 'facts']
      }
    },
    interactions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          participants: { type: Type.ARRAY, items: { type: Type.STRING } },
          location: { type: Type.STRING, description: 'Empty string if unclear/unstated' },
          kind: { type: Type.STRING, enum: ['narration', 'dialogue', 'mixed'] },
          summary: { type: Type.STRING }
        },
        required: ['title', 'participants', 'location', 'kind', 'summary']
      }
    },
    combatEvents: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          participants: { type: Type.ARRAY, items: { type: Type.STRING } },
          location: { type: Type.STRING, description: 'Empty string if unclear/unstated' },
          summary: { type: Type.STRING }
        },
        required: ['participants', 'location', 'summary']
      }
    },
    mechanicMentions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          term: { type: Type.STRING },
          category: { type: Type.STRING, enum: ['spell', 'monster', 'item', 'feat', 'other'] }
        },
        required: ['term', 'category']
      }
    },
    inGameDate: {
      type: Type.OBJECT,
      properties: {
        signal: { type: Type.STRING, enum: ['none', 'explicit', 'long-rest', 'short-rest', 'time-skip'] },
        detail: { type: Type.STRING, description: 'Empty string if signal is "none"' }
      },
      required: ['signal', 'detail']
    }
  },
  required: [
    'detectedLanguage',
    'sessionBullets',
    'npcs',
    'locations',
    'interactions',
    'combatEvents',
    'mechanicMentions',
    'inGameDate'
  ]
}

const disambiguationJsonSchema = {
  type: Type.OBJECT,
  properties: {
    // -1 sentinel for "new entity", normalized to null before returning — same reasoning as
    // the "" sentinel used for nullable strings above, just for a number instead.
    matchIndex: { type: Type.INTEGER, description: '-1 if this is a new entity not in the shortlist' },
    reason: { type: Type.STRING }
  },
  required: ['matchIndex', 'reason']
}

function parseJsonResponse(text: string | undefined, context: string): unknown {
  if (!text) {
    throw new Error(`GeminiProvider: empty response text (${context})`)
  }
  try {
    return JSON.parse(text)
  } catch (err) {
    throw new Error(`GeminiProvider: response was not valid JSON (${context}): ${(err as Error).message}\n${text}`)
  }
}

/** Recursively replaces "" with null for the specific fields our zod schema declares nullable. */
function normalizeNulls(raw: unknown): unknown {
  if (raw === null || typeof raw !== 'object') return raw
  if (Array.isArray(raw)) return raw.map(normalizeNulls)

  const obj = { ...(raw as Record<string, unknown>) }
  for (const key of ['location', 'detail']) {
    if (obj[key] === '') obj[key] = null
  }
  for (const key of Object.keys(obj)) {
    obj[key] = normalizeNulls(obj[key])
  }
  return obj
}

export class GeminiProvider implements LLMProvider {
  private readonly client: GoogleGenAI

  constructor(
    apiKey: string = process.env.GEMINI_API_KEY ?? '',
    private readonly modelId: string = DEFAULT_MODEL
  ) {
    if (!apiKey) {
      throw new Error('GeminiProvider: no API key provided (set GEMINI_API_KEY in .env)')
    }
    this.client = new GoogleGenAI({ apiKey })
  }

  async extract(context: ExtractionContext): Promise<ExtractionResult> {
    const response = await this.client.models.generateContent({
      model: this.modelId,
      contents: buildExtractionUserPrompt(context.transcriptSlice, context.language, context.knownContext),
      config: {
        systemInstruction: buildExtractionSystemInstruction(),
        responseMimeType: 'application/json',
        responseJsonSchema: extractionJsonSchema
      }
    })

    const parsed = parseJsonResponse(response.text, 'extract')
    return extractionResultSchema.parse(normalizeNulls(parsed))
  }

  async disambiguate(context: DisambiguationContext): Promise<DisambiguationResult> {
    const response = await this.client.models.generateContent({
      model: this.modelId,
      contents: buildDisambiguationUserPrompt(context.candidateName, context.snippet, context.shortlist),
      config: {
        systemInstruction: buildDisambiguationSystemInstruction(),
        responseMimeType: 'application/json',
        responseJsonSchema: disambiguationJsonSchema
      }
    })

    const parsed = disambiguationResponseSchema.parse(parseJsonResponse(response.text, 'disambiguate'))
    return {
      matchIndex: parsed.matchIndex === -1 ? null : parsed.matchIndex,
      reason: parsed.reason
    }
  }

  async summarizeSession(context: SessionRecapContext): Promise<string> {
    const response = await this.client.models.generateContent({
      model: this.modelId,
      contents: buildSessionRecapUserPrompt(context),
      config: { systemInstruction: buildSessionRecapSystemInstruction() }
    })
    const text = response.text?.trim()
    if (!text) throw new Error('GeminiProvider: empty response text (summarizeSession)')
    return text
  }
}
