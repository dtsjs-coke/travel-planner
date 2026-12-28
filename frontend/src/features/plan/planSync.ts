/** `listSync`를 휴대폰 일정의 진짜 목록과 지도에 잇는다. 화면이 그려질 때마다 `update`로 지금 값을 받는다. */
import type { ItineraryItem } from '../../types/models'
import type { Camera } from './camera'
import { createListSync, type SyncState } from './listSync'

export interface PlanNow {
  stops: ItineraryItem[]
  mapOn: boolean
  camera: Camera
  /** 하루가 다 보이게 */
  fit: { run: () => void } | null
  changed: (state: SyncState) => void
}

export function createPlanSync() {
  let list: HTMLElement | null = null
  let now: PlanNow | null = null

  const aim = (id: number | null, immediate = false) => {
    const item = now?.stops.find((i) => i.id === id)
    if (now?.mapOn && item) now.camera.aim(item.lat !== null && item.lng !== null ? { lat: item.lat, lng: item.lng } : null, immediate)
  }
  const engine = createListSync({
    readTop: () => list?.scrollTop ?? 0,
    writeTop: (top) => list?.scrollTo({ top, behavior: 'instant' }),
    measure: () => {
      if (!list) return { rows: [], viewport: 0, limit: 0 }
      const from = list.getBoundingClientRect().top + list.clientTop - list.scrollTop
      const rows = [...list.querySelectorAll<HTMLElement>('[data-stop]')].map((el) => {
        const { top, bottom } = el.getBoundingClientRect()
        return { id: Number(el.dataset.stop), top: top - from, bottom: bottom - from }
      })
      return { rows, viewport: list.clientHeight, limit: list.scrollHeight - list.clientHeight }
    },
    changed: (state) => now?.changed(state),
    aim,
    mapOn: () => !!now?.mapOn,
    reducedMotion: () => matchMedia('(prefers-reduced-motion: reduce)').matches,
    hasScrollEnd: 'onscrollend' in window,
  })
  return {
    ...engine,
    attach: (el: HTMLElement | null) => {
      list = el
    },
    update: (next: PlanNow) => {
      now = next
    },
    height: () => list?.clientHeight ?? 0,
    /** 지도의 크기가 바뀌었다. 하루를 다 보던 중이면 다시 맞추고, 아니면 지금 장소로 옮긴다. */
    refit() {
      const { id, overview, following } = engine.state()
      if (overview) now?.fit?.run()
      else if (following) aim(id, true)
    },
    /** 지도를 손으로 움직였다 */
    dragged() {
      now?.camera.stop()
      engine.mapDragged()
    },
    /** "일정이 다 보이게"를 눌렀다 */
    fitted() {
      now?.camera.stop()
      engine.mapFitted()
    },
  }
}
