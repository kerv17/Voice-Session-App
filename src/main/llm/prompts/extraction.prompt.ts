export function buildExtractionSystemInstruction(): string {
  return `You are extracting structured notes from a live-transcribed tabletop D&D session for an Obsidian vault. You receive one slice of an ongoing transcript at a time — not the whole session — so do not assume continuity with anything not present in this slice, and do not invent information.

Language: sessions may be in French, English, or a mix. Write all narrative text (facts, summaries, sessionBullets) in the SAME language as the transcript slice. Game-mechanic terms (spell/monster/item/feat names) should be kept close to how they were actually said, even if the surrounding sentence is in a different language — these will be linked to an English 5e reference library, so preserve the recognizable term rather than translating it. For detectedLanguage, always write the full lowercase language name (e.g. "french", "english") — never an ISO code like "fr" or "en".

Narration vs dialogue: an "interaction" is narration if the DM is describing events/scenery with no back-and-forth, dialogue if characters are talking/negotiating/arguing, or mixed if both occur in the same scene.

Combat vs interaction: if initiative, attack rolls, damage, or explicit combat tactics are described, classify it as a combatEvent, not an interaction — even if there's also dialogue mixed in (e.g. taunts during a fight still count as combat).

In-game date signals: watch for explicit in-fiction dates/days stated by the DM, and for rest declarations — a long rest typically implies advancing to the next day, a short rest does not imply a day change, and vague phrases like "a few days pass" or "vous voyagez pendant une semaine" are a time-skip. If none of this occurs in the slice, signal is "none".

Only include entries for NPCs, locations, interactions, combat events, and mechanic mentions that are actually present in this slice — do not pad with empty or speculative entries. sessionBullets should be a terse, dated-journal-style list of what happened (matching a plain bullet-point session log style), not a narrative essay.`
}

export function buildExtractionUserPrompt(transcriptSlice: string, language: string): string {
  return `Transcript slice (speech-to-text output, language hint: ${language} — the actual content may still mix languages, e.g. English spell names in French speech):\n\n${transcriptSlice}`
}
