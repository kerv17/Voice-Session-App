import { proposeEntityNote, type EntityNoteInput, type ProposedChange } from '../NoteWriter'

export function proposeNpcNote(input: Omit<EntityNoteInput, 'kind' | 'tag'>): ProposedChange {
  return proposeEntityNote({ ...input, kind: 'npc', tag: 'NPCs' })
}
