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

export const pinLabel = (item: ItineraryItem) =>
  item.departure_from_id ? '전날 숙소 · 아침 출발 고정' : item.is_lodging ? '오늘 숙소 · 마지막 고정' : ''

export const subText = (item: ItineraryItem) => [pinLabel(item), item.place_category, item.notes].filter(Boolean).join(', ')

export function moveOrder(items: ItineraryItem[], from: number, to: number) {
  if (!items[from] || !items[to] || from === to || pinLabel(items[from]) || pinLabel(items[to])) return null
  const ids = items.map((i) => i.id)
  ids.splice(to, 0, ...ids.splice(from, 1))
  return ids
}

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
  const end = items[items.length - 1]
  const last: Spot = end.is_lodging
    ? { at: items.length - 1, near: null, say: `${end.title} 앞에 넣어요` }
    : { at: items.length, near: null, say: `${end.title} 다음에 넣어요` }
  if (place.lat === null || place.lng === null) return last
  let best: { add: number; at: number; from: ItineraryItem } | null = null
  for (const [i, from] of items.entries()) {
    if (from.is_lodging) continue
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
