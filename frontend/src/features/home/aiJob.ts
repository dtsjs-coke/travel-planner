/**
 * AI 초안 만들기는 1분쯤 걸리고 같은 조건으로 다시 부르면 여행이 또 생긴다.
 * 그래서 진행 중인지와 적던 값을 화면 밖에 둔다(시트를 닫아도 계속 만든다).
 */
import { useSyncExternalStore } from 'react'
import { suggestTrips, type Pace, type AreaScope, type Theme, type TripSuggestionInput, type TripSuggestionResult } from '../../api/aiSuggestion'

export interface AiDraft {
  dest: string
  country: string
  cities: string
  country2: string
  cities2: string
  more: boolean
  themes: Theme[]
  pace: Pace
  scope: AreaScope
  note: string
  count: number
}

let draft: AiDraft | null = null
export const readDraft = (dest: string) => (draft?.dest === dest ? draft : null)
export const keepDraft = (next: AiDraft) => {
  draft = next
}

let busy = false
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((f) => f())
const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}

export const useAiBusy = () => useSyncExternalStore(subscribe, () => busy)

/** 이미 만들고 있으면 null */
export function startSuggestion(input: TripSuggestionInput): Promise<TripSuggestionResult> | null {
  if (busy) return null
  busy = true
  emit()
  return suggestTrips(input).finally(() => {
    busy = false
    emit()
  })
}
