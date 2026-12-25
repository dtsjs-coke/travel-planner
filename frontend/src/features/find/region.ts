/** 지역 칸의 상태. 지역 칸과 자동 찾기가 함께 쓴다. */
import type { PlaceSearchResult } from '../../api/places'

export interface RegionQuery {
  /** 적는 중인 글. null이면 정한 지역 이름을 보인다 */
  text: string | null
  open: boolean
  busy: boolean
  /** 검색한 글과 그 결과(메모리에만) */
  found: { query: string; places: PlaceSearchResult[] } | null
}

export const REGION_KEY = 'find.region'
const HANGUL = /[가-힣]/
/** 한글로 찾았는데 구글이 영문 이름을 주면 친 글을 이름으로 쓴다. */
export const areaName = (query: string, name: string) => (HANGUL.test(query) && !HANGUL.test(name) ? query : name)

export const REGION_EMPTY: RegionQuery = { text: null, open: false, busy: false, found: null }
