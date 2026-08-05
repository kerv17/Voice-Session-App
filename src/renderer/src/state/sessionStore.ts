import { create } from 'zustand'
import type { CampaignOption, ProposalView, MechanicLinkView, DateSuggestionView } from '@shared/types'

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
}

export const useSessionStore = create<SessionStoreState>((set) => ({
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

  setCampaigns: (campaigns) => set({ campaigns }),
  setSelectedCampaignId: (id) => set({ selectedCampaignId: id }),
  setSessionNumber: (n) => set({ sessionNumber: n }),

  sessionStarted: ({ isDryRun, workingRoot }) =>
    set({ sessionActive: true, isDryRun, workingRoot, proposals: [], sessionError: null }),
  sessionStopped: () => set({ sessionActive: false, isDryRun: null, workingRoot: null }),

  upsertProposals: (incoming) =>
    set((state) => {
      const byId = new Map(state.proposals.map((p) => [p.id, p]))
      for (const p of incoming) byId.set(p.id, p)
      return { proposals: Array.from(byId.values()) }
    }),
  removeProposal: (id) => set((state) => ({ proposals: state.proposals.filter((p) => p.id !== id) })),

  setMechanicLinks: (mechanicLinks) => set({ mechanicLinks }),
  setDateSuggestion: (dateSuggestion) => set({ dateSuggestion }),
  setSessionError: (sessionError) => set({ sessionError })
}))
