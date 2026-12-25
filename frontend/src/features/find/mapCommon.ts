/** 주변 찾기 지도의 층들이 함께 쓰는 값 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { AdvancedMarkerAnchorPoint, CollisionBehavior } from '@vis.gl/react-google-maps'
import { project } from '../plan/mapMath'
import { useTripMap } from '../shell/mapContext'
import type { Box, View } from './layoutMarkers'

export const COMMON = {
  anchorPoint: AdvancedMarkerAnchorPoint.CENTER,
  collisionBehavior: CollisionBehavior.REQUIRED_AND_HIDES_OPTIONAL,
}

/** 확대가 멈춘 뒤의 값(끌기만 할 때는 배치가 같다) */
export function useZoom() {
  const map = useTripMap()
  const [zoom, setZoom] = useState(() => map?.getZoom() ?? 13)
  useEffect(() => {
    if (!map) return
    const read = () => setZoom(map.getZoom() ?? 13)
    let timer = window.setTimeout(read)
    const listener = map.addListener('zoom_changed', () => {
      clearTimeout(timer)
      timer = window.setTimeout(read, 150)
    })
    return () => {
      clearTimeout(timer)
      listener.remove()
    }
  }, [map])
  return zoom
}

/** 지도 위를 덮은 것의 자리(지도 왼쪽 위 기준 px). 지역 칸과 단추, 공용 확대 단추, 아래 구글 표시 */
function covered(map: google.maps.Map): Box[] {
  const div = map.getDiv() as HTMLElement
  const at = div.getBoundingClientRect()
  let root: HTMLElement | null = div
  while (root && !root.querySelector('[aria-label="크게 보기"]')) root = root.parentElement
  const zoom = root?.querySelector('[aria-label="크게 보기"]')?.parentElement
  const found = [...(root?.querySelectorAll('[data-map-cover]') ?? []), ...(zoom ? [zoom] : [])]
  const boxes: Box[] = found.map((el) => {
    const r = el.getBoundingClientRect()
    return [r.left - at.left - 2, r.top - at.top - 2, r.right - at.left + 2, r.bottom - at.top + 2]
  })
  boxes.push([0, at.height - 24, at.width, at.height])
  return boxes
}

/** 지도가 멈출 때마다의 확대, 가운데, 크기, 덮인 자리 */
export function useView(): (View & { zoom: number }) | null {
  const map = useTripMap()
  const [view, setView] = useState<(View & { zoom: number }) | null>(null)
  useEffect(() => {
    if (!map) return
    const read = () => {
      const center = map.getCenter()
      const { clientWidth: width, clientHeight: height } = map.getDiv()
      if (center) setView({ zoom: map.getZoom() ?? 13, center: { lat: center.lat(), lng: center.lng() }, width, height, covers: covered(map) })
    }
    const listener = map.addListener('idle', read)
    const timer = window.setTimeout(read)
    return () => {
      clearTimeout(timer)
      listener.remove()
    }
  }, [map])
  return view
}

/** 지도 위에서 마지막으로 누른 화면 자리. 한 번 읽으면 비운다(글쇠로 누르면 없다). */
export function usePress() {
  const map = useTripMap()
  const at = useRef<{ x: number; y: number; dragged: boolean } | null>(null)
  useEffect(() => {
    if (!map) return
    const div = map.getDiv()
    const down = (e: PointerEvent) => (at.current = { x: e.clientX, y: e.clientY, dragged: false })
    // 끌고 뗀 뒤에 따라오는 누름은 고르기가 아니다.
    const move = (e: PointerEvent) => {
      const from = at.current
      if (from && e.buttons && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 8) from.dragged = true
    }
    const key = () => (at.current = null)
    div.addEventListener('pointerdown', down, true)
    div.addEventListener('pointermove', move, true)
    div.addEventListener('keydown', key, true)
    return () => {
      div.removeEventListener('pointerdown', down, true)
      div.removeEventListener('pointermove', move, true)
      div.removeEventListener('keydown', key, true)
    }
  }, [map])
  return useCallback(() => {
    const p = at.current
    at.current = null
    return p
  }, [])
}

/** 이름표를 재는 글꼴이 왔는가 */
export function useLabelFont() {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    void document.fonts.load('700 13px Pretendard', '가').finally(() => setReady(true))
  }, [])
  return ready
}

/** 그 점이 지금 보이는 지도 안에 있는가 */
export function onScreen(view: View & { zoom: number }, lat: number, lng: number): boolean {
  const p = project({ lat, lng }, view.zoom)
  const c = project(view.center, view.zoom)
  return Math.abs(p.x - c.x) <= view.width / 2 && Math.abs(p.y - c.y) <= view.height / 2
}
