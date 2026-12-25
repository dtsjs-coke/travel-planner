import { apiClient } from './client'
import type { TripBundle, TripDetail, TripListItem, TripUpdateResult } from '../types/models'

export interface TripCreateInput {
  name: string
  destination?: string
  start_date?: string
  end_date?: string
  currency?: string
  local_currency?: string | null
  /** 생략하면 원래 두 사람 */
  participant_ids?: number[]
}

export interface TripUpdateInput {
  name?: string
  destination?: string | null
  start_date?: string | null
  end_date?: string | null
  currency?: string
  local_currency?: string | null
  /** 팁/추천 메모(ADR-0015). 최대 5000자. `null`이나 빈 문자열(공백만 포함)은 "지움"으로 저장된다.
   * 서버가 양끝 공백을 다듬어 저장하므로 화면은 응답값으로 갱신할 것. */
  travel_tips?: string | null
  /** 날짜를 고칠 때 일정 처리. `keep_order`는 1일차부터 차례로 옮기고, 빠지는 날의 일정은 마지막 날 뒤에 붙인다 */
  day_shift?: 'keep_dates' | 'keep_order'
}

export async function listTrips(): Promise<TripListItem[]> {
  const { data } = await apiClient.get<TripListItem[]>('/api/trips')
  return data
}

export async function getTrip(tripId: number): Promise<TripDetail> {
  const { data } = await apiClient.get<TripDetail>(`/api/trips/${tripId}`)
  return data
}

export async function createTrip(input: TripCreateInput): Promise<TripDetail> {
  const { data } = await apiClient.post<TripDetail>('/api/trips', input)
  return data
}

export async function updateTrip(tripId: number, input: TripUpdateInput): Promise<TripUpdateResult> {
  const { data } = await apiClient.patch<TripUpdateResult>(`/api/trips/${tripId}`, input)
  return data
}

export async function deleteTrip(tripId: number): Promise<void> {
  await apiClient.delete(`/api/trips/${tripId}`)
}

export async function restoreTrip(tripId: number): Promise<TripDetail> {
  const { data } = await apiClient.post<TripDetail>(`/api/trips/${tripId}/restore`)
  return data
}

export interface TripCopyInput {
  name: string
  /** 원래 여행에 기간이 있으면 필수 */
  start_date?: string | null
  /** 생략하면 모두 */
  include?: ('items' | 'checklist' | 'saved_places' | 'notes')[]
}

export async function copyTrip(tripId: number, input: TripCopyInput): Promise<TripDetail> {
  const { data } = await apiClient.post<TripDetail>(`/api/trips/${tripId}/copy`, input)
  return data
}

/** 여행 화면 하나에 필요한 모든 것(명세 12.2). 화면은 `useTripBundle`을 쓴다. */
export async function getTripBundle(tripId: number): Promise<TripBundle> {
  const { data } = await apiClient.get<TripBundle>(`/api/trips/${tripId}/bundle`)
  // 서버가 깨어나는 동안의 안내 페이지(HTML)를 사본으로 저장하지 않는다.
  if (data?.trip?.id !== tripId) throw new Error('unexpected bundle response')
  return data
}
