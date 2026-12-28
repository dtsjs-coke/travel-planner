/** 하루의 경로: 이동수단과 메모가 놓이는 자리(ADR-0020). 화면을 만지지 않는다. */
import { LEG_MODES, legInfo, type Travel } from '../../lib/travelText.ts'
import type { ItineraryItem, LegMode, RouteMemo } from '../../types/models'
import { byPosition } from './stops.ts'

export interface LegChoice {
  /** null이면 앱이 거리로 정한다 */
  mode: LegMode | null
  memo: string
}

/** 그날의 이동들. 장소가 하나면 비어 있다. */
export function dayLegs(items: ItineraryItem[]) {
  const sorted = byPosition(items)
  return sorted.slice(1).map((to, i) => ({ from: sorted[i], to }))
}

/** 앞 장소에서 이 장소로 오는 길에 고른 것. 순서가 바뀌어 앞 장소가 달라졌으면 고르지 않은 것이다. */
export function legOf(before: ItineraryItem, item: ItineraryItem): LegChoice {
  if (item.leg_from_id !== before.id) return { mode: null, memo: '' }
  const mode = item.leg_mode && item.leg_mode in LEG_MODES ? item.leg_mode : null
  return { mode, memo: item.leg_memo ?? '' }
}

export const routeLeg = (before: ItineraryItem, item: ItineraryItem) => legInfo(before, item, legOf(before, item).mode)

/** 길찾기에 넘길 수단. 직접 고른 길만(지금 있는 곳에서 가는 길이라 앱이 어림한 것은 맞지 않을 수 있다). */
export function chosenTravel(before: ItineraryItem | undefined, item: ItineraryItem): Travel | undefined {
  const mode = before && legOf(before, item).mode
  return mode ? LEG_MODES[mode].travel : undefined
}

/** `slots[0]`은 하루의 맨 앞, `slots[n]`은 n번째 장소 바로 뒤. 같은 자리에서는 시각, 넣은 차례 순 */
export function memoSlots(items: ItineraryItem[], memos: RouteMemo[] = []): RouteMemo[][] {
  const slots: RouteMemo[][] = Array.from({ length: items.length + 1 }, () => [])
  for (const memo of memos) {
    const after = memo.after_item_id === null ? -1 : items.findIndex((i) => i.id === memo.after_item_id)
    slots[after >= 0 ? after + 1 : Math.min(memo.position, items.length)].push(memo)
  }
  for (const slot of slots) slot.sort((a, b) => (a.time ?? '99').localeCompare(b.time ?? '99') || a.id - b.id)
  return slots
}

/** 메모가 지금 어느 장소 뒤에 보이는지. 맨 앞이면 null */
export function memoAfter(items: ItineraryItem[], memo: RouteMemo): number | null {
  const at = memoSlots(items, [memo]).findIndex((slot) => slot.length)
  return items[at - 1]?.id ?? null
}
