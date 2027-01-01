import { apiClient } from './client'
import type { ItineraryItem, ItemSource } from '../types/models'

export async function setLodging(itemId: number, enabled: boolean) {
  await apiClient.post(`/api/items/${itemId}/lodging`, { enabled })
}

export async function archiveStops(dayId: number, ids: number[]) {
  await apiClient.post(`/api/days/${dayId}/archive`, { item_ids: ids })
}

export async function restoreStops(itemId: number, dayId: number) {
  await apiClient.post(`/api/items/${itemId}/unarchive`, { target_day_id: dayId })
}

export interface ItemCreateInput {
  source: ItemSource
  title: string
  category?: string
  place_id?: string
  address?: string
  lat?: number
  lng?: number
  start_time?: string
  end_time?: string
  notes?: string
  cost_amount?: number
  cost_currency?: string
  /** 결제자 **슬롯 키**("participant_1"/"participant_2"). 이름 문자열을 보내면 422(ADR-0007). */
  paid_by?: string
  url?: string
  /** 등록 시점에 구글이 채워주는 값(추가 비용 0). 수동 입력이면 비워둔다(ADR-0011). */
  place_category?: string
  region_name?: string
  /** 생략하면 false(ADR-0015). */
  is_must_visit?: boolean
  /** 넣을 자리(0부터). 없으면 맨 뒤 */
  position?: number
}

export async function listItems(dayId: number): Promise<ItineraryItem[]> {
  const { data } = await apiClient.get<ItineraryItem[]>(`/api/days/${dayId}/items`)
  return data
}

export async function createItem(dayId: number, input: ItemCreateInput): Promise<ItineraryItem> {
  const { data } = await apiClient.post<ItineraryItem>(`/api/days/${dayId}/items`, input)
  return data
}

export async function deleteItem(itemId: number): Promise<void> {
  await apiClient.delete(`/api/items/${itemId}`)
}

export interface ItemUpdateInput {
  title?: string
  /** 명시적 `null`은 "지운다"는 뜻으로 서버가 200 처리한다(nullable 컬럼, ADR-0006). */
  cost_amount?: number | null
  cost_currency?: string | null
  /** 슬롯 키 또는 `null`(미지정으로 되돌리기). 이름 문자열은 422. */
  paid_by?: string | null
  /** `"09:30"` 형태. `null`은 "지운다"(서버는 `"09:30:00"`으로 돌려준다 — 표시 시
   * `slice(0, 5)` 필요, ADR-0011 §5). */
  start_time?: string | null
  /** 명시적 `null`도 빈 문자열도 "지움"으로 서버가 처리한다(ADR-0011). */
  notes?: string | null
  place_category?: string | null
  region_name?: string | null
  address?: string | null
  lat?: number | null
  lng?: number | null
  /** 서버의 `ItineraryItemUpdate`는 아직 이 칸을 받지 않고 버린다. */
  place_id?: string | null
  /** 필수 방문 토글(ADR-0015). `null`은 422(NOT NULL) — 끄려면 `false`를 보낸다. */
  is_must_visit?: boolean
  /** 다녀왔어요 */
  is_visited?: boolean
}

export async function updateItem(itemId: number, input: ItemUpdateInput): Promise<ItineraryItem> {
  const { data } = await apiClient.patch<ItineraryItem>(`/api/items/${itemId}`, input)
  return data
}

export async function reorderItems(dayId: number, orderedItemIds: number[]): Promise<ItineraryItem[]> {
  const { data } = await apiClient.post<ItineraryItem[]>(`/api/days/${dayId}/items/reorder`, {
    ordered_item_ids: orderedItemIds,
  })
  return data
}

/** 일정을 같은 여행의 다른 Day로 옮긴다. 목적지 Day 맨 뒤에 추가되며(ADR-0004),
 * 같은 Day로 "이동"하면 서버가 200으로 현재 상태를 그대로 돌려준다(멱등, no-op). */
export async function moveItem(itemId: number, targetDayId: number): Promise<ItineraryItem> {
  const { data } = await apiClient.post<ItineraryItem>(`/api/items/${itemId}/move`, {
    target_day_id: targetDayId,
  })
  return data
}

export async function restoreItem(itemId: number): Promise<ItineraryItem> {
  const { data } = await apiClient.post<ItineraryItem>(`/api/items/${itemId}/restore`)
  return data
}
