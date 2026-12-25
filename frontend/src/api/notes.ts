import { apiClient } from './client'
import type { NoteKind, NoteReply, TripNote } from '../types/models'

export interface TripNoteInput {
  kind: NoteKind
  title: string
  body?: string | null
  url?: string | null
  is_pinned?: boolean
  author_id?: number | null
  booking_date?: string | null
  /** "15:00" */
  booking_time?: string | null
  booking_code?: string | null
}

export async function listNotes(tripId: number): Promise<TripNote[]> {
  const { data } = await apiClient.get<TripNote[]>(`/api/trips/${tripId}/notes`)
  return data
}

export async function createNote(tripId: number, input: TripNoteInput): Promise<TripNote> {
  const { data } = await apiClient.post<TripNote>(`/api/trips/${tripId}/notes`, input)
  return data
}

export async function updateNote(noteId: number, patch: Partial<TripNoteInput>): Promise<TripNote> {
  const { data } = await apiClient.patch<TripNote>(`/api/notes/${noteId}`, patch)
  return data
}

export async function deleteNote(noteId: number): Promise<void> {
  await apiClient.delete(`/api/notes/${noteId}`)
}

export async function restoreNote(noteId: number): Promise<TripNote> {
  const { data } = await apiClient.post<TripNote>(`/api/notes/${noteId}/restore`)
  return data
}

export async function createReply(
  noteId: number,
  input: { text: string; author_id?: number | null },
): Promise<NoteReply> {
  const { data } = await apiClient.post<NoteReply>(`/api/notes/${noteId}/replies`, input)
  return data
}

export async function deleteReply(replyId: number): Promise<void> {
  await apiClient.delete(`/api/note-replies/${replyId}`)
}

export async function restoreReply(replyId: number): Promise<NoteReply> {
  const { data } = await apiClient.post<NoteReply>(`/api/note-replies/${replyId}/restore`)
  return data
}
