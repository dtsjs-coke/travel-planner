/**
 * 일정과 주변 찾기가 함께 쓰는 지도(8.1). 지도는 `TripMap` 하나뿐이고 각 묶음은 그 안에 그리는 층만 만든다.
 */
import { createContext, use, useEffect, useRef } from 'react'
import type { LatLng } from './mapTypes'

/** 휴대폰 일정의 목록이 지도와 시트에 내주는 손잡이. 목록이 화면에 없으면 `get()`이 null이다. */
export interface PlanLink {
  /** 이 장소를 고르고, 목록과 지도를 함께 옮긴다 */
  pick: (itemId: number) => void
  /** "일정이 다 보이게"를 눌렀다 */
  fitted: () => void
  /** "지금 장소로" */
  recenter: () => void
}

export interface PlanLinkBox {
  get: () => PlanLink | null
  set: (link: PlanLink | null) => void
}

export function createPlanLink(): PlanLinkBox {
  let now: PlanLink | null = null
  return {
    get: () => now,
    set: (link) => {
      now = link
    },
  }
}

export interface MapValue {
  /** 지도를 아직 안 만들었거나 키가 없으면 null */
  map: google.maps.Map | null
  /** "다 보이게" 단추가 할 일. null이면 단추가 없다 */
  setFit: (fit: { run: () => void; label: string } | null) => void
  link: PlanLinkBox
}

export const MapContext = createContext<MapValue | null>(null)

export function useTripMap(): google.maps.Map | null {
  return use(MapContext)?.map ?? null
}

export function usePlanLink(): PlanLinkBox {
  const value = use(MapContext)
  if (!value) throw new Error('usePlanLink must be inside TripPage')
  return value.link
}

/** 오른쪽은 단추 묶음(54px)과 표식, 이름표만큼 넓게 비운다 */
const PADDING: google.maps.Padding = { top: 48, right: 104, bottom: 52, left: 56 }

/** 낮거나 좁은 지도에서는 여백이 지도를 다 먹지 않게 줄인다 */
function fitted(padding: number | google.maps.Padding, width: number, height: number) {
  if (typeof padding === 'number') return padding
  const { top = 0, right = 0, bottom = 0, left = 0 } = padding
  const x = Math.min(1, (width * 0.55) / (left + right || 1))
  const y = Math.min(1, (height * 0.55) / (top + bottom || 1))
  return { top: top * y, right: right * x, bottom: bottom * y, left: left * x }
}

/**
 * `signature`(날, 거르기, 원 크기, 장소 수)가 바뀔 때만 다시 맞춘다. 창을 다시 봐도 지도가 튀지 않는다.
 * "다 보이게" 단추도 이 함수를 부른다. 지도 안의 층(`RouteLayer`, `FindLayer`)에서 쓴다.
 */
export function useFitBounds(points: LatLng[], signature: string, { padding = PADDING, label = '다 보이게', zoom = 15 }: { padding?: number | google.maps.Padding; label?: string; zoom?: number } = {}) {
  const value = use(MapContext)
  if (!value) throw new Error('useFitBounds must be inside TripPage')
  const { map, setFit } = value
  const latest = useRef(points)
  useEffect(() => {
    latest.current = points
  })
  useEffect(() => {
    if (!map) return
    const run = () => {
      const list = latest.current
      if (list.length === 0) return
      if (list.length === 1) {
        map.setCenter(list[0])
        map.setZoom(zoom)
        return
      }
      const bounds = new google.maps.LatLngBounds()
      list.forEach((p) => bounds.extend(p))
      const { clientWidth, clientHeight } = map.getDiv()
      map.fitBounds(bounds, fitted(padding, clientWidth, clientHeight))
    }
    run()
    setFit({ run, label })
    return () => setFit(null)
  }, [map, setFit, signature, padding, label, zoom])
}
