import type { PromptBudget, PromptEntityKind, PromptSelection } from '@shared/types'
import { normalizeForMatch } from '../vault/matchHeuristics'

// Whisper's real hard ceiling: the decoder's positional embeddings are trained for exactly 448
// positions, identical across every checkpoint size (tiny through large) — not a config value,
// not expandable without a different/fine-tuned model. Everything sent to the decoder (the
// injected prompt AND the transcribed output AND the handful of special tokens) shares this one
// budget. See node_modules/@huggingface/transformers/.cache/.../whisper-small/config.json
// (max_target_positions: 448) — verified against the actual cached model, not assumed.
const MAX_CONTEXT_TOKENS = 448

// Our segments are short (silence-boundary chunked, capped at 25s of audio — see
// useAudioCapture.ts's MAX_SEGMENT_MS), so realistic transcribed output rarely approaches this,
// but it's a genuine reserve, not just headroom: <|startofprev|> + <|startoftranscript|> +
// language + task + <|notimestamps|> is 5 tokens on its own, plus room for the actual words.
const RESERVED_TOKENS = 128

// The absolute most the prompt could ever be allowed to use without risking the hard ceiling
// above — this bounds the user-adjustable ceiling below, it is not itself the default.
const HARD_PROMPT_CEILING = MAX_CONTEXT_TOKENS - RESERVED_TOKENS

// Whisper's prompt conditioning has no adjustable "strength" — injected text is just more
// decoder context, attended to the same as any other token, so there's no scalar to turn down.
// The only real lever for how strongly the model leans on it is how MUCH gets injected: even a
// short prompt (~16 tokens, 4 names) was observed making the model echo the injected names into
// segments with no real speech at all, not just spell them right when they were actually said.
// Defaulting low keeps that effect subtle; the live-adjustable ceiling lets anyone trade more
// coverage for more risk of the model inserting/echoing vocabulary that wasn't actually spoken.
const DEFAULT_MAX_PROMPT_TOKENS = 32

/** Holds which vault entities (NPCs/Locations/Items) the user has opted into Whisper's
 * transcription prompt for the active campaign, and how many tokens that selection costs
 * against the model's real, fixed context budget. Nothing here talks to the ASR pipeline
 * directly — it only prepares token ids that whisperWorker.ts injects at inference time. */
export class PromptVocabulary {
  private tokenizerPromise: Promise<{
    encode: (text: string, options?: { add_special_tokens?: boolean }) => number[]
  }> | null = null

  private selected: Record<PromptEntityKind, Set<string>> = {
    npc: new Set(),
    location: new Set(),
    item: new Set()
  }

  // A user preference, not session state — deliberately NOT cleared by reset(), so it persists
  // across campaigns/sessions the same way the silence-threshold slider does.
  private maxPromptTokens = DEFAULT_MAX_PROMPT_TOKENS

  constructor(private modelId: string) {}

  /** Switches to a different Whisper model's tokenizer — dropping the cached tokenizer so the
   * next call reloads it. Necessary whenever the Whisper model changes: token ids from a
   * mismatched tokenizer would be meaningless (or wrong) to inject, per LocalWhisperProvider's
   * DEFAULT_MODEL comment. */
  setModel(modelId: string): void {
    if (modelId === this.modelId) return
    this.modelId = modelId
    this.tokenizerPromise = null
  }

  private async getTokenizer(): Promise<{
    encode: (text: string, options?: { add_special_tokens?: boolean }) => number[]
  }> {
    if (!this.tokenizerPromise) {
      // Loaded standalone (no model weights) — far lighter than the full ASR pipeline, and safe
      // to keep resident for the whole app lifetime purely for counting/encoding text.
      this.tokenizerPromise = import('@huggingface/transformers').then(({ WhisperTokenizer }) =>
        WhisperTokenizer.from_pretrained(this.modelId)
      )
    }
    return this.tokenizerPromise
  }

  toggle(kind: PromptEntityKind, name: string, isSelected: boolean): void {
    if (isSelected) this.selected[kind].add(name)
    else this.selected[kind].delete(name)
  }

  /** Replaces an entire category's selection at once — e.g. "select all"/"select none" buttons,
   * one state update instead of one toggle() per name. */
  setCategorySelection(kind: PromptEntityKind, names: string[]): void {
    this.selected[kind] = new Set(names)
  }

  /** Clears the selection — called when a new session starts, since a previous campaign's names
   * aren't meaningful vocabulary for a different one. Does not touch maxPromptTokens. */
  reset(): void {
    this.selected = { npc: new Set(), location: new Set(), item: new Set() }
  }

  getSelection(): PromptSelection {
    return {
      npcs: [...this.selected.npc],
      locations: [...this.selected.location],
      items: [...this.selected.item]
    }
  }

  /** True if `text` (the WHOLE transcribed segment, not a substring) is exactly one of the
   * currently-selected context names — case/diacritic/trailing-punctuation-insensitive. Prompt
   * conditioning was verified to make Whisper echo a bare injected name on segments with little
   * or no real speech (see whisperWorker.ts); this catches that pattern specifically, the same
   * way classifyTranscript() already catches known generic hallucinations like "Merci." A real
   * one-word utterance that happens to just be that name gets caught too — same accepted
   * tradeoff as the generic phrase list. */
  isSelectedName(text: string): boolean {
    const bare = normalizeForMatch(text.replace(/[.!?…]+$/, ''))
    if (!bare) return false
    const all = [...this.selected.npc, ...this.selected.location, ...this.selected.item]
    return all.some((name) => normalizeForMatch(name) === bare)
  }

  setMaxPromptTokens(tokens: number): void {
    this.maxPromptTokens = Math.max(0, Math.min(HARD_PROMPT_CEILING, Math.round(tokens)))
  }

  private promptText(): string {
    return [...this.selected.npc, ...this.selected.location, ...this.selected.item].join(', ')
  }

  /** The ceiling actually in effect for a selection costing `usedTokens`: the user's slider
   * preference, but never lower than what the currently-selected terms need — picking a name
   * must never silently drop it from the prompt just because the slider was left at a smaller
   * default. 0 is the one exception: an explicit "off", not a floor to raise. Still capped at
   * the architectural hard ceiling either way. */
  private effectiveCeiling(usedTokens: number): number {
    if (this.maxPromptTokens === 0) return 0
    return Math.min(HARD_PROMPT_CEILING, Math.max(this.maxPromptTokens, usedTokens))
  }

  async getBudget(): Promise<PromptBudget> {
    const text = this.promptText()
    const usedTokens = text.length > 0 ? (await this.getTokenizer()).encode(text, { add_special_tokens: false }).length : 0
    const availableTokens = this.effectiveCeiling(usedTokens)
    return {
      usedTokens,
      maxContextTokens: MAX_CONTEXT_TOKENS,
      reservedTokens: RESERVED_TOKENS,
      availableTokens,
      hardCeiling: HARD_PROMPT_CEILING,
      overBudget: usedTokens > availableTokens
    }
  }

  /** Token ids for the current selection. Truncation only ever kicks in once the selection
   * itself outgrows the architectural hard ceiling — below that, the effective ceiling floors
   * at whatever the selection costs, so provided terms are never silently dropped for sitting
   * under the slider's preferred value. */
  async getPromptTokenIds(): Promise<number[]> {
    const text = this.promptText()
    if (text.length === 0 || this.maxPromptTokens === 0) return []
    const tokenizer = await this.getTokenizer()
    const ids = tokenizer.encode(text, { add_special_tokens: false })
    const ceiling = this.effectiveCeiling(ids.length)
    return ids.length > ceiling ? ids.slice(0, ceiling) : ids
  }
}
