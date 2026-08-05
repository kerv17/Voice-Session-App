import { z } from 'zod'

export const npcSchema = z.object({
  name: z.string().describe('The name or clearest identifier used for this character in the transcript'),
  aliases: z.array(z.string()).default([]).describe('Nicknames, titles, or alternate names used for them'),
  facts: z.array(z.string()).default([]).describe('New facts learned about this character in this slice, terse')
})

export const locationSchema = z.object({
  name: z.string(),
  facts: z.array(z.string()).default([])
})

export const interactionSchema = z.object({
  title: z.string().describe('Short title for this scene, e.g. "Negotiation with the innkeeper"'),
  participants: z.array(z.string()).default([]),
  location: z.string().nullable().describe('Where this took place, or null if unclear/unstated'),
  kind: z.enum(['narration', 'dialogue', 'mixed']).describe(
    'narration: the DM describing events/scenery with no back-and-forth; dialogue: characters ' +
      'talking/negotiating/arguing; mixed: both in the same scene'
  ),
  summary: z.string().describe('Terse prose summary, in the language of the transcript')
})

export const combatEventSchema = z.object({
  participants: z.array(z.string()).default([]),
  location: z.string().nullable(),
  summary: z.string().describe('Terse summary of what happened in this combat, e.g. key hits, deaths, tactics')
})

export const mechanicMentionSchema = z.object({
  term: z.string().describe('The spell, monster, item, or feat name as spoken (may need normalizing)'),
  category: z.enum(['spell', 'monster', 'item', 'feat', 'other'])
})

export const inGameDateSchema = z.object({
  signal: z
    .enum(['none', 'explicit', 'long-rest', 'short-rest', 'time-skip'])
    .describe(
      'none: no date info; explicit: a specific in-fiction date/day was stated; long-rest/short-rest: ' +
        'a rest was taken (long rest implies the next day); time-skip: an unspecified amount of time passed'
    ),
  detail: z.string().nullable().describe('The stated date, or a short description of the skip, else null')
})

export const extractionResultSchema = z.object({
  detectedLanguage: z
    .string()
    .describe("Predominant language of this transcript slice as a plain word, e.g. 'french' or 'english'"),
  sessionBullets: z
    .array(z.string())
    .default([])
    .describe('Plain, terse dated-journal-style bullet points summarizing what happened in this slice'),
  npcs: z.array(npcSchema).default([]),
  locations: z.array(locationSchema).default([]),
  interactions: z.array(interactionSchema).default([]),
  combatEvents: z.array(combatEventSchema).default([]),
  mechanicMentions: z.array(mechanicMentionSchema).default([]),
  inGameDate: inGameDateSchema
})

export type ExtractionResult = z.infer<typeof extractionResultSchema>
export type ExtractedNpc = z.infer<typeof npcSchema>
export type ExtractedLocation = z.infer<typeof locationSchema>
export type ExtractedInteraction = z.infer<typeof interactionSchema>
export type ExtractedCombatEvent = z.infer<typeof combatEventSchema>
export type MechanicMention = z.infer<typeof mechanicMentionSchema>
export type MechanicCategory = MechanicMention['category']
export type InGameDateInfo = z.infer<typeof inGameDateSchema>
