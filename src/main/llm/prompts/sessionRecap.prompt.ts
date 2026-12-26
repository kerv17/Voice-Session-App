export interface SessionRecapContext {
  sessionNumber: number
  /** The whole session transcript, one segment per line, with "[hh:mm:ss] **Speaker :**" labels
   * where the transcription provider could tell who spoke. */
  transcript: string
  language: string
  /** Party roster, e.g. ["Kenji (joué par Aiko)", ...] — helps attribute actions to characters
   * when a line is labelled with a player's name rather than their character's. */
  party: string[]
  /** Journal bullets already extracted live this session, as a cross-check. */
  sessionBullets: string[]
}

export function buildSessionRecapSystemInstruction(): string {
  return `You write the end-of-session recap for a tabletop D&D campaign, for the Dungeon Master's Obsidian vault. You receive the full speech-to-text transcript of one session. Lines may carry a speaker label: the DM is labelled "MJ"; players are labelled with their player and/or character name; "Locuteur N" means an unidentified voice. When the DM speaks in character, attribute those words to the NPC he is voicing, inferred from context.

The transcript is raw speech-to-text: expect mis-heard words, table talk, rules discussion and jokes. Ignore out-of-game chatter unless it changes the game (e.g. a ruling). Keep spell, monster and item names as they were said (often in English) — do not translate them. Never invent events that are not supported by the transcript.

Write in the language of the transcript (usually French). Output Obsidian markdown only, with exactly these sections:

## Résumé
3 to 6 short paragraphs telling what happened this session, in chronological order, past tense, third person, naming characters (not players).

## Qui a fait quoi
One bullet per player character: their notable actions, decisions, discoveries, items gained/lost, and any personal story beats. Use the character's name in bold.

## PNJ et lieux
Bullets for NPCs met and places visited this session, one line each, with what was learned.

## Fils narratifs ouverts
Bullets for unresolved hooks, promises, debts, mysteries and next objectives the party mentioned.

## Moments marquants
2 to 4 bullets of memorable quotes or moments (quote the transcript when it is clear enough).

Use [[wikilinks]] around names of characters, NPCs and places.`
}

export function buildSessionRecapUserPrompt(ctx: SessionRecapContext): string {
  const party = ctx.party.length > 0 ? `Party:\n${ctx.party.map((p) => `- ${p}`).join('\n')}\n\n` : ''
  const bullets =
    ctx.sessionBullets.length > 0
      ? `Journal bullets extracted live during the session (may be incomplete):\n${ctx.sessionBullets.map((b) => `- ${b}`).join('\n')}\n\n`
      : ''
  return `Session ${ctx.sessionNumber}. Language hint: ${ctx.language} (English spell/monster names may appear mid-sentence).\n\n${party}${bullets}Full transcript:\n\n${ctx.transcript}`
}
