import { create } from 'zustand'
import type { CampaignOption, ProposalView, MechanicLinkView, DateSuggestionView, SpeakerView } from '@shared/types'
import { normalizeTranscriptText } from './normalizeTranscriptText'

interface SessionStoreState {
  campaigns: CampaignOption[]
  selectedCampaignId: string
  sessionNumber: number
  sessionActive: boolean
  isDryRun: boolean | null
  workingRoot: string | null

  proposals: ProposalView[]
  mechanicLinks: MechanicLinkView[]
  dateSuggestion: DateSuggestionView | null
  sessionError: string | null

  /** Diarized voices heard this session and the names given to them (Deepgram mode only). */
  speakers: SpeakerView[]
  /** In-progress Deepgram text, replaced on every interim result. */
  interimText: string

  /** Learned from manual clicks on transcript lines (see App.tsx's toggleHallucination):
   * normalized segment text -> the user's confirmed classification. Applied to future segments
   * with the same text so a correction only has to be made once. Deliberately NOT cleared by
   * sessionStarted/sessionStopped — a correction about how Whisper mis-hears a given string of
   * text isn't campaign-specific, so it stays useful across sessions in the same app run. */
  hallucinationOverrides: Map<string, boolean>

  setCampaigns: (campaigns: CampaignOption[]) => void
  setSelectedCampaignId: (id: string) => void
  setSessionNumber: (n: number) => void
  sessionStarted: (info: { isDryRun: boolean; workingRoot: string }) => void
  sessionStopped: () => void
  upsertProposals: (proposals: ProposalView[]) => void
  removeProposal: (id: string) => void
  setMechanicLinks: (links: MechanicLinkView[]) => void
  setDateSuggestion: (suggestion: DateSuggestionView) => void
  setSessionError: (message: string | null) => void
  setSpeakers: (speakers: SpeakerView[]) => void
  setInterimText: (text: string) => void
  setHallucinationOverride: (text: string, isHallucination: boolean) => void
  getHallucinationOverride: (text: string) => boolean | undefined
}

export const useSessionStore = create<SessionStoreState>((set, get) => ({
  campaigns: [],
  selectedCampaignId: '',
  sessionNumber: 1,
  sessionActive: false,
  isDryRun: null,
  workingRoot: null,

  proposals: [],
  mechanicLinks: [],
  dateSuggestion: null,
  sessionError: null,
  speakers: [],
  interimText: '',
  hallucinationOverrides: new Map(),

  setCampaigns: (campaigns) => set({ campaigns }),
  setSelectedCampaignId: (id) => set({ selectedCampaignId: id }),
  setSessionNumber: (n) => set({ sessionNumber: n }),

  sessionStarted: ({ isDryRun, workingRoot }) =>
    set({ sessionActive: true, isDryRun, workingRoot, proposals: [], sessionError: null, speakers: [], interimText: '' }),
  sessionStopped: () => set({ sessionActive: false, isDryRun: null, workingRoot: null, interimText: '' }),

  upsertProposals: (incoming) =>
    set((state) => {
      const byId = new Map(state.proposals.map((p) => [p.id, p]))
      for (const p of incoming) byId.set(p.id, p)
      return { proposals: Array.from(byId.values()) }
    }),
  removeProposal: (id) => set((state) => ({ proposals: state.proposals.filter((p) => p.id !== id) })),

  setMechanicLinks: (mechanicLinks) => set({ mechanicLinks }),
  setDateSuggestion: (dateSuggestion) => set({ dateSuggestion }),
  setSessionError: (sessionError) => set({ sessionError }),
  setSpeakers: (speakers) => set({ speakers }),
  setInterimText: (interimText) => set({ interimText }),

  setHallucinationOverride: (text, isHallucination) =>
    set((state) => {
      const next = new Map(state.hallucinationOverrides)
      next.set(normalizeTranscriptText(text), isHallucination)
      return { hallucinationOverrides: next }
    }),
  getHallucinationOverride: (text) => get().hallucinationOverrides.get(normalizeTranscriptText(text))
}))
