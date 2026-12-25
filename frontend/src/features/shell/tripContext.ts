/**
 * 여행 화면 안에서 쓰는 값. 묶음은 `TripPage`에서 한 번만 부르고 여기서 꺼내 쓴다.
 * 탭, 시트 어디서든 `useTrip()`.
 */
import { createContext, use, useCallback, type Dispatch, type SetStateAction } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useSave } from '../../hooks/useSave'
import { tripBundleKey, type CopyAwareResult } from '../../hooks/useTripBundle'
import type { useWhoAmI } from '../../hooks/useWhoAmI'
import type { TripStatus } from '../../lib/travelCalc'
import type { TripBundle } from '../../types/models'

export type TripTab = 'plan' | 'map' | 'find' | 'prep' | 'spend'

export interface TripValue {
  tripId: number
  bundle: TripBundle
  result: CopyAwareResult<TripBundle>
  /** 날짜순. 며칠째는 이 차례(0부터), 색은 `dayColor(index)` */
  days: TripBundle['days']
  /** 오늘이 몇 번째 날인지. 여행 중이 아니면 -1 */
  todayIndex: number
  status: TripStatus
  /** 고른 날(일정과 지도가 함께 쓴다). -1은 전체 */
  dayIndex: number
  setDayIndex: (index: number) => void
  /** 보이는 탭. PC에서는 `map`이 `plan`이 된다 */
  tab: TripTab
  /** 탭 위에 쌓인 층과 시트를 걷고 바꾼다(`close()`를 먼저 부르지 말 것) */
  setTab: (tab: TripTab) => void
  me: ReturnType<typeof useWhoAmI>
}

export const TripContext = createContext<TripValue | null>(null)

export function useTrip(): TripValue {
  const value = use(TripContext)
  if (!value) throw new Error('useTrip must be inside TripPage')
  return value
}

/** 첫 화면에서도 여는 시트가 쓴다. 여행 화면 밖이면 null */
export function useTripOptional(): TripValue | null {
  return use(TripContext)
}

export interface TripStateStore {
  values: Record<string, unknown>
  setValues: Dispatch<SetStateAction<Record<string, unknown>>>
}

export const TripStateContext = createContext<TripStateStore | null>(null)

/**
 * 탭을 오가고 시트를 닫아도 남는 값(준비 탭 전환, 묶는 기준, 직접 등록에 적던 값, 찾은 결과).
 * 여행 화면을 나가면 사라진다. `initial`은 처음 한 번만 쓴다. `undefined`를 넣으면 지워진다.
 */
export function useTripState<T>(key: string, initial: T): [T, (next: T | ((prev: T) => T) | undefined) => void] {
  const store = use(TripStateContext)
  if (!store) throw new Error('useTripState must be inside TripPage')
  const { values, setValues } = store
  const value = (values[key] === undefined ? initial : values[key]) as T
  const set = useCallback(
    (next: T | ((prev: T) => T) | undefined) => {
      setValues((all) => {
        const prev = (all[key] === undefined ? initial : all[key]) as T
        return { ...all, [key]: typeof next === 'function' ? (next as (p: T) => T)(prev) : next }
      })
    },
    // initial은 첫 값일 뿐이라 바뀌어도 함수를 새로 만들지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, setValues],
  )
  return [value, set]
}

/**
 * 여행 화면의 저장. `save`, `blocked`, `locked`는 `useSave`와 같고,
 * `optimistic`은 화면을 먼저 바꾸고 실패하면 되돌린다(체크, 다녀왔어요, 꼭 갈 곳, 순서).
 */
export function useTripSave() {
  const { tripId, result } = useTrip()
  const queryClient = useQueryClient()
  const base = useSave({ readOnly: result.readOnly })

  const optimistic = async <T,>(apply: (bundle: TripBundle) => TripBundle, work: () => Promise<T>) => {
    if (base.blocked()) return { ok: false as const }
    const key = tripBundleKey(tripId)
    await queryClient.cancelQueries({ queryKey: key })
    const before = queryClient.getQueryData<TripBundle>(key)
    if (before) queryClient.setQueryData(key, apply(before))
    const done = await base.save(work)
    if (!done.ok && before) queryClient.setQueryData(key, before)
    return done
  }

  return { ...base, optimistic }
}
