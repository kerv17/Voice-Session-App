import type { FreshContextEntity, StaleContextEntity } from '../../session/SessionState'

export function buildExtractionSystemInstruction(): string {
  return `You are extracting structured notes from a live-transcribed tabletop D&D session for an Obsidian vault. You receive one slice of an ongoing transcript at a time — not the whole session — so do not assume continuity with anything not present in this slice or in an optional KNOWN CONTEXT block, and do not invent information. The KNOWN CONTEXT block, when present, lists NPCs/locations already established earlier this session — use it only to resolve who a pronoun or vague reference ("the innkeeper", "she") refers to, never as a source of facts to report; only report facts actually stated in the transcript slice itself.

Resolving a pronoun to a named entity: if this slice refers to someone/something only by pronoun or vague description ("il", "elle", "le roi", "the innkeeper") and exactly one entity in KNOWN CONTEXT plausibly matches, use that entity's real name in your output (as the npc/participant name, etc.) instead of leaving it vague or omitting the entry. This is expected — it is NOT "inventing information," since the fact itself still comes from this slice, only the name is resolved from context. Example: KNOWN CONTEXT lists "Antares" as the only recently-active NPC; the slice says "Il vous propose un marché" — report this as an npc/interaction entry for "Antares", not as an unnamed or omitted entity. Only leave a reference unresolved if KNOWN CONTEXT genuinely doesn't disambiguate it (e.g. two equally plausible candidates, or no candidate at all).

Language: sessions may be in French, English, or a mix. Write all narrative text (facts, summaries, sessionBullets) in the SAME language as the transcript slice. Game-mechanic terms (spell/monster/item/feat names) should be kept close to how they were actually said, even if the surrounding sentence is in a different language — these will be linked to an English 5e reference library, so preserve the recognizable term rather than translating it. For detectedLanguage, always write the full lowercase language name (e.g. "french", "english") — never an ISO code like "fr" or "en".

Narration vs dialogue: an "interaction" is narration if the DM is describing events/scenery with no back-and-forth, dialogue if characters are talking/negotiating/arguing, or mixed if both occur in the same scene.

Combat vs interaction: if initiative, attack rolls, damage, or explicit combat tactics are described, classify it as a combatEvent, not an interaction — even if there's also dialogue mixed in (e.g. taunts during a fight still count as combat).

In-game date signals: watch for explicit in-fiction dates/days stated by the DM, and for rest declarations — a long rest typically implies advancing to the next day, a short rest does not imply a day change, and vague phrases like "a few days pass" or "vous voyagez pendant une semaine" are a time-skip. If none of this occurs in the slice, signal is "none".

Only include entries for NPCs, locations, interactions, combat events, and mechanic mentions that are actually present in this slice — do not pad with empty or speculative entries. sessionBullets should be a terse, dated-journal-style list of what happened (matching a plain bullet-point session log style), not a narrative essay.`
}

/** Formats the known-context tiers into the block referenced by the system instruction, or null
 * when there's nothing to include yet (e.g. the session's first cycle). */
export function buildKnownContextBlock(fresh: FreshContextEntity[], stale: StaleContextEntity[]): string | null {
  if (fresh.length === 0 && stale.length === 0) return null

  const lines: string[] = [
    'KNOWN CONTEXT — already-established facts for NPCs/locations recently active this session (reference only, see instructions above).'
  ]
  if (fresh.length > 0) {
    lines.push('', 'Recently active:')
    for (const entity of fresh) lines.push(`- ${entity.name}: ${entity.facts.join('; ')}`)
  }
  if (stale.length > 0) {
    lines.push('', 'Mentioned earlier (name only):')
    for (const entity of stale) lines.push(`- ${entity.name}`)
  }
  return lines.join('\n')
}

export function buildExtractionUserPrompt(transcriptSlice: string, language: string, knownContext?: string | null): string {
  const contextSection = knownContext ? `${knownContext}\n\n` : ''
  return `${contextSection}Transcript slice (speech-to-text output, language hint: ${language} — the actual content may still mix languages, e.g. English spell names in French speech):\n\n${transcriptSlice}`
}
