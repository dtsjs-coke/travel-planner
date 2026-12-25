import { apiClient } from './client'
import type { ItineraryItem, NearbyPlace, SavedPlace, SavedPlaceSource } from '../types/models'

export interface SavedPlaceInput {
  category_id: number
  title: string
  source?: SavedPlaceSource
  place_id?: string | null
  place_category?: string | null
  region_name?: string | null
  address?: string | null
  /** lat과 lng는 함께 보낸다 */
  lat?: number | null
  lng?: number | null
  url?: string | null
  memo?: string | null
  added_by_id?: number | null
}

export type SavedPlacePatch = Partial<
  Pick<SavedPlaceInput, 'category_id' | 'title' | 'address' | 'lat' | 'lng' | 'url' | 'memo'>
>

/** 찾은 명소를 담을 때의 이름 바꾸기. `categoryId`는 `Choice.key === category_key`인 장소 종류. */
export function savedPlaceFromNearby(place: NearbyPlace, categoryId: number): SavedPlaceInput {
  return {
    category_id: categoryId,
    title: place.name,
    source: place.source,
    place_id: place.place_id,
    address: place.address,
    lat: place.lat,
    lng: place.lng,
    place_category: place.type_label,
    region_name: place.region,
  }
}

export async function listSavedPlaces(tripId: number): Promise<SavedPlace[]> {
  const { data } = await apiClient.get<SavedPlace[]>(`/api/trips/${tripId}/saved-places`)
  return data
}

/** 같은 `place_id`가 이미 담겨 있으면 기존 것을 돌려준다. */
export async function createSavedPlace(tripId: number, input: SavedPlaceInput): Promise<SavedPlace> {
  const { data } = await apiClient.post<SavedPlace>(`/api/trips/${tripId}/saved-places`, input)
  return data
}

export async function updateSavedPlace(placeId: number, patch: SavedPlacePatch): Promise<SavedPlace> {
  const { data } = await apiClient.patch<SavedPlace>(`/api/saved-places/${placeId}`, patch)
  return data
}

/** `position`은 넣을 자리(0부터). 없으면 맨 뒤 */
export async function addSavedPlaceToDay(placeId: number, dayId: number, position?: number): Promise<ItineraryItem> {
  const { data } = await apiClient.post<ItineraryItem>(`/api/saved-places/${placeId}/add-to-day`, {
    day_id: dayId,
    position,
  })
  return data
}

export async function deleteSavedPlace(placeId: number): Promise<void> {
  await apiClient.delete(`/api/saved-places/${placeId}`)
}

export async function restoreSavedPlace(placeId: number): Promise<SavedPlace> {
  const { data } = await apiClient.post<SavedPlace>(`/api/saved-places/${placeId}/restore`)
  return data
}
