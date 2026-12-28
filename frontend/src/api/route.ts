/** 장소 사이의 이동수단과 메모(ADR-0020) */
import type { ItineraryItem, LegMode, RouteMemo } from '../types/models'
import { apiClient } from './client'

export interface LegInput {
  from_item_id: number
  to_item_id: number
  /** null이면 앱이 거리로 정한다. 보내지 않은 칸은 그대로 둔다. */
  mode?: LegMode | null
  memo?: string | null
}

export async function setLegs(dayId: number, legs: LegInput[]): Promise<ItineraryItem[]> {
  const { data } = await apiClient.put<ItineraryItem[]>(`/api/days/${dayId}/legs`, { legs })
  return data
}

export interface RouteMemoInput {
  text: string
  /** "09:05" */
  time?: string | null
  /** 이 장소 바로 뒤. null이면 하루의 맨 앞 */
  after_item_id: number | null
}

export async function createMemo(dayId: number, input: RouteMemoInput): Promise<RouteMemo> {
  const { data } = await apiClient.post<RouteMemo>(`/api/days/${dayId}/memos`, input)
  return data
}

export async function updateMemo(memoId: number, patch: Partial<RouteMemoInput>): Promise<RouteMemo> {
  const { data } = await apiClient.patch<RouteMemo>(`/api/memos/${memoId}`, patch)
  return data
}

export async function deleteMemo(memoId: number): Promise<void> {
  await apiClient.delete(`/api/memos/${memoId}`)
}

export async function restoreMemo(memoId: number): Promise<RouteMemo> {
  const { data } = await apiClient.post<RouteMemo>(`/api/memos/${memoId}/restore`)
  return data
}
