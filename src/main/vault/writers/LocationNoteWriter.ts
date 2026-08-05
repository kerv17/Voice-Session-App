import { proposeEntityNote, type EntityNoteInput, type ProposedChange } from '../NoteWriter'

export function proposeLocationNote(input: Omit<EntityNoteInput, 'kind' | 'tag'>): ProposedChange {
  return proposeEntityNote({ ...input, kind: 'location', tag: 'Locations' })
}
