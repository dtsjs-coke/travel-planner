/** 지도를 지금 장소로 부드럽게 옮긴다. 가는 중에 목적지가 바뀌어도 끊기지 않고 이어 간다. */
import { straightDistanceM } from '../../lib/travelCalc'
import type { LatLng } from '../shell/mapTypes'
import { project } from './mapMath'

/** 이보다 멀면 가까운 데까지 건너뛴다(바다 위를 길게 지나지 않게) */
const FAR_M = 12_000

export type Camera = ReturnType<typeof createCamera>

export function createCamera(map: google.maps.Map | null) {
  let frame = 0
  let target: LatLng | null = null
  let last = 0
  const stop = () => {
    cancelAnimationFrame(frame)
    frame = 0
    target = null
    last = 0
  }
  const step = (now: number) => {
    frame = 0
    const at = map?.getCenter()
    if (!map || !target || !at) return stop()
    const elapsed = last ? Math.min(40, Math.max(1, now - last)) : 16
    last = now
    let center = { lat: at.lat(), lng: at.lng() }
    const meters = straightDistanceM(center, target) ?? 0
    if (meters > FAR_M) {
      const near = 450 / meters
      center = { lat: target.lat + (center.lat - target.lat) * near, lng: target.lng + (center.lng - target.lng) * near }
    }
    const zoom = map.getZoom() ?? 13
    const from = project(center, zoom)
    const to = project(target, zoom)
    if (Math.hypot(to.x - from.x, to.y - from.y) < 0.65) {
      map.moveCamera({ center: target })
      return stop()
    }
    const part = 1 - Math.exp(-elapsed / 57)
    map.moveCamera({ center: { lat: center.lat + (target.lat - center.lat) * part, lng: center.lng + (target.lng - center.lng) * part } })
    frame = requestAnimationFrame(step)
  }
  return {
    stop,
    /** 위치가 없는 장소면 지도는 그대로 둔다. */
    aim(point: LatLng | null, immediate = false) {
      if (!point) return stop()
      if (immediate || matchMedia('(prefers-reduced-motion: reduce)').matches) {
        stop()
        map?.moveCamera({ center: point })
        return
      }
      target = point
      frame ||= requestAnimationFrame(step)
    },
  }
}
