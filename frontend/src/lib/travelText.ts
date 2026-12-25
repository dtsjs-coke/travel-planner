/** 장소 사이 이동 글(명세 13.1). */
import { estimateTravelM, formatDistance, type LatLng } from './travelCalc.ts'

export interface LegInfo {
  walk: boolean
  meters: number
  /** "걸어서 약 9분" 또는 "대중교통 약 3.2km" */
  text: string
  /** 걸을 때의 거리("670m"). 아니면 빈 글 */
  distance: string
}

/** 위치가 하나라도 없으면 null. 이때 이동 줄에는 글을 쓰지 않는다. */
export function legInfo(from: LatLng, to: LatLng): LegInfo | null {
  const meters = estimateTravelM(from, to)
  if (meters === null) return null
  if (meters < 2000) {
    const minutes = Math.max(1, Math.round(meters / 75))
    return { walk: true, meters, text: `걸어서 약 ${minutes}분`, distance: formatDistance(meters) }
  }
  return { walk: false, meters, text: `대중교통 약 ${formatDistance(meters)}`, distance: '' }
}

/** 구글 지도 길찾기 주소 */
export function directionsUrl(place: { title: string; lat: number | null; lng: number | null }): string {
  const to = place.lat === null || place.lng === null ? encodeURIComponent(place.title) : `${place.lat},${place.lng}`
  return `https://www.google.com/maps/dir/?api=1&destination=${to}`
}
