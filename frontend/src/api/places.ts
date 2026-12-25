import { apiClient } from './client'
import type { NearbyKey, NearbyResult, ResolvedLink } from '../types/models'

export interface PlaceSearchResult {
  place_id: string
  name: string
  formatted_address: string
  lat: number
  lng: number
  types: string[]
  /** 사람이 읽는 분류 라벨("문화센터"). 검색 마스크에 추가 비용 없이 실려 온다(ADR-0011) —
   * 일정으로 등록할 때 `place_category`로 그대로 저장한다. */
  category: string | null
  /** 지역명("광주광역시 동구"). 등록 시 `region_name`으로 저장한다(ADR-0011). */
  region: string | null
}

export interface PlaceDetails extends Omit<PlaceSearchResult, 'types'> {
  phone: string | null
  website: string | null
}

export async function searchPlaces(query: string): Promise<PlaceSearchResult[]> {
  const { data } = await apiClient.get<PlaceSearchResult[]>('/api/places/search', { params: { query } })
  return data
}

export async function getPlaceDetails(placeId: string): Promise<PlaceDetails> {
  const { data } = await apiClient.get<PlaceDetails>(`/api/places/${placeId}`)
  return data
}

export interface NearbyInput {
  lat: number
  lng: number
  /** 300~50000. 기본 3000 */
  radius_m?: number
  /** 생략하면 6종 모두 */
  categories?: NearbyKey[]
}

/** 버튼을 눌렀을 때만 부른다(하루 상한). 결과는 메모리에만 두고 기기에 저장하지 않는다(구글 약관). */
export async function findNearby(input: NearbyInput): Promise<NearbyResult> {
  const { data } = await apiClient.post<NearbyResult>('/api/places/nearby', input)
  return data
}

/** 구글 지도 링크에서 위치를 얻는다. 다른 링크는 422 `unsupported_link`. */
export async function resolveLink(url: string): Promise<ResolvedLink> {
  const { data } = await apiClient.post<ResolvedLink>('/api/places/resolve-link', { url })
  return data
}
