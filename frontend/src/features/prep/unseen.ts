/**
 * 새 글, 새 답글(명세 14.1의 7번). 누가 읽었는지는 서버에 없어서, 이 기기에서 마지막으로 본 시각을
 * 여행마다 `localStorage`에 둔다. 시각은 서버가 준 `created_at` 가운데 가장 늦은 것이라 기기 시계와 상관없다.
 */
import { useSyncExternalStore } from 'react'
import { useWhoAmI } from '../../hooks/useWhoAmI'
import type { TripBundle, TripNote } from '../../types/models'

const key = (tripId: number) => `travel:notes-seen:${tripId}`
const listeners = new Set<() => void>()
// 저장소가 막혀 있어도 이번 방문 동안은 기억한다.
const memory = new Map<number, number>()

function seenAt(tripId: number): number {
  const kept = memory.get(tripId)
  if (kept !== undefined) return kept
  let value = 0
  try {
    value = Number(localStorage.getItem(key(tripId))) || 0
  } catch {
    // 처음 보는 것으로 친다.
  }
  memory.set(tripId, value)
  return value
}

export type Fresh = Record<number, '글' | '답글'>

export function freshNotes(notes: TripNote[], me: number | null, since: number): Fresh {
  const isNew = (x: { author_id: number | null; created_at: string }) => x.author_id !== me && Date.parse(x.created_at) > since
  const fresh: Fresh = {}
  for (const note of notes) {
    if (isNew(note)) fresh[note.id] = '글'
    else if (note.replies.some(isNew)) fresh[note.id] = '답글'
  }
  return fresh
}

/** 지금 있는 글과 답글을 모두 본 것으로 한다. */
export function markSeen(tripId: number, notes: TripNote[]): void {
  const latest = Math.max(0, ...notes.flatMap((n) => [n, ...n.replies]).map((x) => Date.parse(x.created_at) || 0))
  if (latest <= seenAt(tripId)) return
  memory.set(tripId, latest)
  try {
    localStorage.setItem(key(tripId), String(latest))
  } catch {
    // 저장 실패는 무시한다.
  }
  listeners.forEach((listener) => listener())
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useSeenAt(tripId: number): number {
  return useSyncExternalStore(subscribe, () => seenAt(tripId))
}

/** 준비 탭과 첫 화면에 붙는 안 본 글 수 */
export function useUnseenCount(bundle: TripBundle): number {
  const me = useWhoAmI(bundle.people).personId
  const since = useSeenAt(bundle.trip.id)
  return Object.keys(freshNotes(bundle.notes, me, since)).length
}
