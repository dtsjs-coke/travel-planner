/**
 * 주변 찾기의 상태와 일. 찾은 결과는 `useTripState`(메모리)에만 둔다.
 * react-query에 넣지 않고 기기에도 저장하지 않는다(구글 약관). 여행 화면을 나가면 사라진다.
 */
import { useCallback, useMemo } from 'react'
import { toApiError } from '../../api/client'
import { findNearby } from '../../api/places'
import { createSavedPlace, deleteSavedPlace, savedPlaceFromNearby } from '../../api/savedPlaces'
import { useAuth } from '../../context/AuthContext'
import { useBackLayer } from '../../hooks/useBackLayer'
import { useNotify } from '../../hooks/useNotify'
import { messageForError } from '../../lib/errorMessages'
import { cut } from '../../lib/korean'
import type { NearbyKey, NearbyPlace } from '../../types/models'
import { useTrip, useTripSave, useTripState } from '../shell/tripContext'
import { allItems, counted, mergeResults, needSearch, NEARBY_KEYS, otherKind, placeKinds, type Circle, type Item, type Point, type Results } from './model'

export interface FindState {
  center: Point | null
  /** 지역 칸의 글 */
  label: string
  km: number
  /** 지역을 새로 정하거나 다시 찾을 때마다 올려 지도를 다시 맞춘다 */
  fit: number
  results: Results
  /** 마지막으로 모든 종류를 찾은 원 */
  base: Circle | null
  failed: NearbyKey[]
  /** 찾는 중인 요청 번호 */
  running: number | null
  error: 'failed' | 'other' | null
  errorText: string
  /** 하루 상한이 풀리는 때(ms) */
  limitUntil: number
  off: number[]
  savedOnly: boolean
  /** 목록 순서. 기본은 인기순(서버가 준 차례) */
  sort: 'popular' | 'near'
}

const INITIAL: FindState = {
  center: null, label: '', km: 3, fit: 0, results: {}, base: null, failed: [], running: null,
  error: null, errorText: '', limitUntil: 0, off: [], savedOnly: false, sort: 'popular',
}

// 늦게 온 응답을 버리려고 요청마다 번호를 매긴다.
let requests = 0

/** 다음 0시(한국 시간) */
function nextMidnight(): number {
  const day = 86_400_000
  const kst = 9 * 3_600_000
  return Math.floor((Date.now() + kst) / day + 1) * day - kst
}

export function useFind() {
  const { bundle } = useTrip()
  const { canEdit, role } = useAuth()
  const [state, setState] = useTripState<FindState>('find', INITIAL)
  const { center, km, results, base, off } = state
  // 동행에게는 지역 찾기가 없다. 늘 담은 곳만 본다.
  const savedOnly = role === 'view' || state.savedOnly
  const circle = useMemo<Circle | null>(() => (center ? { ...center, km } : null), [center, km])
  const kinds = useMemo(() => placeKinds(bundle.choices), [bundle.choices])
  const items = useMemo(() => allItems(bundle.saved_places, kinds, results, circle, savedOnly), [bundle.saved_places, kinds, results, circle, savedOnly])
  /** 지도에 그리는 곳(켜진 종류) */
  const visible = useMemo(() => items.filter((i) => !off.includes(i.kind.id)), [items, off])
  const searched = base !== null
  const listed = visible.filter((i) => counted(i, circle, searched, savedOnly))

  const patch = useCallback((next: Partial<FindState>) => setState((s) => ({ ...s, ...next })), [setState])

  /** 버튼을 눌렀을 때만 부른다. `at`은 지금 원, `keys`를 주면 그 종류만 */
  const search = useCallback(
    async (at: Circle, keys: NearbyKey[] = NEARBY_KEYS) => {
      const all = keys.length === NEARBY_KEYS.length
      const mine = ++requests
      setState((s) => ({ ...s, running: mine, error: null, errorText: '', savedOnly: false, ...(all && { fit: s.fit + 1 }) }))
      const apply = (next: (s: FindState) => Partial<FindState>) =>
        setState((s) => (s.running === mine ? { ...s, running: null, ...next(s) } : s))
      try {
        const result = await findNearby({ lat: at.lat, lng: at.lng, radius_m: Math.round(at.km * 1000), categories: all ? undefined : keys })
        apply((s) => ({
          // 상태 줄이 빠지면 지도 높이가 달라지므로 다시 맞춘다.
          fit: all ? s.fit + 1 : s.fit,
          results: mergeResults(all ? {} : s.results, keys, at, result),
          base: all ? at : (s.base ?? at),
          failed: [...s.failed.filter((k) => !keys.includes(k)), ...result.failed_categories],
          limitUntil: 0,
        }))
      } catch (err) {
        const info = toApiError(err)
        if (info.code === 'daily_limit_reached') {
          const reset = Date.parse(info.meta.reset_at ?? '')
          const until = reset > Date.now() ? reset : nextMidnight()
          apply(() => ({ limitUntil: until }))
          // 0시가 지나면 다시 찾을 수 있다.
          setTimeout(() => setState((s) => ({ ...s, limitUntil: 0 })), until - Date.now())
        } else {
          apply(() => ({ error: info.code === 'places_failed' ? 'failed' : 'other', errorText: messageForError(info, '명소를 불러오지 못했어요. 다시 해 주세요.') }))
        }
      }
    },
    [setState],
  )

  const limited = state.limitUntil > 0
  /** 지금 새로 찾을 수 있는가(연결돼 있고 오늘 횟수가 남음) */
  const canSearch = role === 'edit' && canEdit && !limited

  /** 지역을 새로 정한다. 정해지면 바로 명소를 찾는다. */
  const setArea = (label: string, point: Point) => {
    setState((s) => ({ ...s, center: point, label, fit: s.fit + 1, savedOnly: false }))
    if (canSearch) void search({ ...point, km })
  }

  return {
    ...state, savedOnly, circle, kinds, items, visible, listed, searched, limited, canSearch, canEdit,
    busy: state.running !== null,
    widened: needSearch(circle, base),
    patch, search, setArea,
  }
}

export type Find = ReturnType<typeof useFind>

/** 고른 곳(층 `find-place`)과 그 일. */
export function useSelected(find: Find) {
  const layer = useBackLayer('find-place')
  const item = layer.isOpen ? find.items.find((i) => i.key === layer.value) : undefined
  return { item, layer }
}

/** 찾은 곳 담기 */
export function useKeep() {
  const { tripId, bundle, me } = useTrip()
  const { save, blocked, locked } = useTripSave()
  const { show, say } = useNotify()

  const keep = async (place: NearbyPlace, kindKey: string | null) => {
    if (blocked()) return
    const kinds = placeKinds(bundle.choices)
    const kind = kinds.find((k) => k.key === kindKey) ?? otherKind(kinds)
    const done = await save(() => createSavedPlace(tripId, { ...savedPlaceFromNearby(place, kind.id), added_by_id: me.personId }))
    if (!done.ok) return
    if (bundle.saved_places.some((p) => p.id === done.value.id)) return say('이미 담아 둔 곳이에요')
    const id = done.value.id
    show({ text: `${cut(place.name)} 담았어요`, undo: async () => (await save(() => deleteSavedPlace(id))).ok })
  }
  return { keep, locked }
}

/** 이 장소가 들어간 첫 날(0부터). 없으면 -1 */
export function useDayOf() {
  const { days } = useTrip()
  return (item: Item) => {
    if (item.saved) {
      const ids = new Set(item.saved.itinerary_items.map((x) => x.day_id))
      return days.findIndex((d) => ids.has(d.id))
    }
    return days.findIndex((d) => d.items.some((x) => x.place_id === item.key))
  }
}
