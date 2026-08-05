export interface DisambiguationCandidate {
  index: number
  name: string
  aliases: string[]
}

export function buildDisambiguationSystemInstruction(): string {
  return `You are resolving a name mentioned in a D&D session transcript against a shortlist of existing characters/locations already recorded in the campaign's notes. Decide whether the mentioned name refers to one of the shortlisted entries (a nickname, partial name, or spelling/transcription variant of someone already known) or is a genuinely new entity not yet in the vault.

Only match to an existing entry if you're reasonably confident they're the same entity — a vague resemblance isn't enough. When genuinely unsure, prefer "new" over a wrong match: a wrong match silently corrupts an existing entity's notes with someone else's facts, while a missed match just creates a duplicate a human can merge later.`
}

export function buildDisambiguationUserPrompt(
  candidateName: string,
  snippet: string,
  shortlist: DisambiguationCandidate[]
): string {
  const shortlistText = shortlist
    .map((s) => `${s.index}: ${s.name}${s.aliases.length > 0 ? ` (aka ${s.aliases.join(', ')})` : ''}`)
    .join('\n')
  return `Name mentioned: "${candidateName}"

Context where it appeared:
${snippet}

Shortlist of existing entries:
${shortlistText}

Which index does "${candidateName}" refer to? Reply with the matching index, or -1 if this is a new entity not in the shortlist.`
}
