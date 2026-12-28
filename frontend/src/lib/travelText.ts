/** 장소 사이 이동 글(명세 13.1, ADR-0020). */
import type { LegMode } from '../types/models'
import type { IconName } from './marks.ts'
import { estimateTravelM, formatDistance, type LatLng } from './travelCalc.ts'

/** 구글 지도 길찾기의 `travelmode` */
export type Travel = 'walking' | 'transit' | 'driving'

/** 걷기는 점선, 비행기와 배는 긴 점선 */
export type LegShape = 'walk' | 'dashed' | 'solid'

interface Mode {
  label: string
  icon: IconName
  shape: LegShape
  /** 없으면 구글 길찾기를 쓰지 않고 표시만 한다 */
  travel?: Travel
}

export const LEG_MODES: Record<LegMode, Mode> = {
  walk: { label: '걷기', icon: 'walk', shape: 'walk', travel: 'walking' },
  rail: { label: '지하철·기차', icon: 'train', shape: 'solid', travel: 'transit' },
  bus: { label: '버스', icon: 'bus', shape: 'solid', travel: 'transit' },
  taxi: { label: '택시', icon: 'taxi', shape: 'solid', travel: 'driving' },
  car: { label: '렌터카', icon: 'car', shape: 'solid', travel: 'driving' },
  flight: { label: '비행기', icon: 'flight', shape: 'dashed' },
  ferry: { label: '배', icon: 'ferry', shape: 'dashed' },
}

export interface LegInfo {
  icon: IconName
  shape: LegShape
  travel?: Travel
  /** "걸어서 약 9분", "대중교통 약 3.2km", "택시 약 1.2km". 위치를 모르면 거리 없이 이름만 */
  text: string
  /** 걸을 때의 거리("670m"). 아니면 빈 글 */
  distance: string
}

function minutesText(meters: number) {
  const minutes = Math.max(1, Math.round(meters / 75))
  if (minutes < 60) return `${minutes}분`
  const rest = minutes % 60
  return `${Math.floor(minutes / 60)}시간${rest ? ` ${rest}분` : ''}`
}

/** `mode`가 null이면 거리로 정한다. 그때 위치가 하나라도 없으면 null(이동 줄에 쓸 말이 없다). */
export function legInfo(from: LatLng, to: LatLng, mode: LegMode | null = null): LegInfo | null {
  const meters = estimateTravelM(from, to)
  if (mode === null && meters === null) return null
  const { label, ...rest } = LEG_MODES[mode ?? (meters! < 2000 ? 'walk' : 'rail')]
  if (rest.shape === 'walk') {
    return { ...rest, text: meters === null ? '걸어서' : `걸어서 약 ${minutesText(meters)}`, distance: meters === null ? '' : formatDistance(meters) }
  }
  const name = mode === null ? '대중교통' : label
  return { ...rest, text: meters === null ? name : `${name} 약 ${formatDistance(meters)}`, distance: '' }
}

export const legText = (leg: LegInfo) => [leg.text, leg.distance].filter(Boolean).join(', ')

type Place = { title: string; lat: number | null; lng: number | null }

const placeQuery = (place: Place) => (place.lat === null || place.lng === null ? encodeURIComponent(place.title) : `${place.lat},${place.lng}`)

/** 구글 지도 길찾기 주소. `from`이 없으면 지금 있는 곳부터, `travel`이 없으면 구글이 수단을 고른다. */
export function directionsUrl(place: Place, { from, travel }: { from?: Place; travel?: Travel } = {}): string {
  return `https://www.google.com/maps/dir/?api=1${from ? `&origin=${placeQuery(from)}` : ''}&destination=${placeQuery(place)}${travel ? `&travelmode=${travel}` : ''}`
}
