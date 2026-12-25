/** 일정 탭, 지도, 시트가 함께 쓰는 순수 계산. */
import { estimateTravelM } from '../../lib/travelCalc.ts'
import { legInfo } from '../../lib/travelText.ts'
import type { ItineraryItem, TripBundle } from '../../types/models'

export const byPosition = (items: ItineraryItem[]) => [...items].sort((a, b) => a.position - b.position || a.id - b.id)

/** "14:00" 또는 "14:00~16:00". 없으면 null */
export function timeText(item: ItineraryItem): string | null {
  if (!item.start_time) return null
  const start = item.start_time.slice(0, 5)
  return item.end_time ? `${start}~${item.end_time.slice(0, 5)}` : start
}

export const subText = (item: ItineraryItem) => [item.place_category, item.notes].filter(Boolean).join(', ')

export function patchItem(bundle: TripBundle, itemId: number, patch: Partial<ItineraryItem>): TripBundle {
  return { ...bundle, days: bundle.days.map((d) => ({ ...d, items: d.items.map((i) => (i.id === itemId ? { ...i, ...patch } : i)) })) }
}

/** 장소와 그 날, 몇 번째인지(0부터) */
export function findItem(days: TripBundle['days'], itemId: number) {
  for (const [dayIndex, day] of days.entries()) {
    const items = byPosition(day.items)
    const index = items.findIndex((i) => i.id === itemId)
    if (index >= 0) return { day, dayIndex, items, index, item: items[index] }
  }
  return null
}

export function mapsViewUrl(item: { title: string; place_id: string | null; lat: number | null; lng: number | null }) {
  const at = item.lat !== null && item.lng !== null
  const query = item.place_id || !at ? item.title : `${item.lat},${item.lng}`
  const id = item.place_id ? `&query_place_id=${encodeURIComponent(item.place_id)}` : ''
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}${id}`
}

export interface Spot {
  /** 넣을 자리(0부터) */
  at: number
  /** 앞 장소와의 거리(m). 모르면 null */
  near: number | null
  say: string
}

/** 가장 덜 돌아가는 자리. 하루가 공항으로 끝나면 그 뒤에는 넣지 않는다. */
export function bestSpot(items: ItineraryItem[], place: { lat: number | null; lng: number | null }): Spot {
  if (!items.length) return { at: 0, near: null, say: '첫 장소로 넣어요' }
  const last: Spot = { at: items.length, near: null, say: `${items[items.length - 1].title} 다음에 넣어요` }
  if (place.lat === null || place.lng === null) return last
  let best: { add: number; at: number; from: ItineraryItem } | null = null
  for (const [i, from] of items.entries()) {
    const to = estimateTravelM(from, place)
    if (to === null) continue
    const next = items[i + 1]
    if (!next && items.length > 1 && /공항/.test(`${from.place_category ?? ''} ${from.title}`)) continue
    const on = next ? estimateTravelM(place, next) : null
    const skip = next ? estimateTravelM(from, next) : null
    const add = to + (on !== null && skip !== null ? on - skip : 0)
    if (!best || add < best.add) best = { add, at: i + 1, from }
  }
  if (!best) return last
  const leg = legInfo(best.from, place)
  return { at: best.at, near: estimateTravelM(best.from, place), say: `${best.from.title} 다음${leg ? `, ${leg.text}` : ''}` }
}
