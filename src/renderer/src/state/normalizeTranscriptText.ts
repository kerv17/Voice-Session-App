/** Case/diacritic/trailing-punctuation-insensitive key for matching "the same segment text"
 * across cycles — mirrors the normalization PromptVocabulary.isSelectedName uses on the main
 * side, so "Stellarius." and "stellarius" are treated as the same correction target. */
export function normalizeTranscriptText(text: string): string {
  return text
    .replace(/[.!?…]+$/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
}
