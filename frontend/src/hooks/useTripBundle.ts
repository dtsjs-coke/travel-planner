import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toApiError } from '../api/client'
import { getTripBundle, listTrips } from '../api/trips'
import { useAuth } from '../context/AuthContext'
import { offlineStore, type Saved } from '../lib/offlineStore'
import type { TripBundle, TripListItem } from '../types/models'

export const tripListKey = ['trips'] as const
export const tripBundleKey = (tripId: number) => ['trips', tripId, 'bundle'] as const

export interface CopyAwareResult<T> {
  data: T | undefined
  /** 'copy'면 `savedAt`에 본 내용이다 */
  source: 'server' | 'copy' | 'none'
  savedAt: number | null
  /** true면 편집을 막고 이유를 알린다(`useAuth`의 status, online 참고) */
  readOnly: boolean
  /** 보여 줄 것이 아직 없고 기다리는 중 */
  isLoading: boolean
  /** 서버 조회 실패. 사본이 있으면 `data`는 그대로 있다 */
  error: unknown
  refetch: () => void
}

function useCopyAware<T>(
  queryKey: readonly unknown[],
  fetch: () => Promise<T>,
  readCopy: () => Saved<T> | null,
): CopyAwareResult<T> {
  const { status, canEdit } = useAuth()
  const enabled = status === 'authorized'
  const query = useQuery({
    queryKey,
    queryFn: fetch,
    enabled,
    // 4xx는 다시 불러도 같다.
    retry: (count, error) => {
      const { status: code } = toApiError(error)
      return count < 2 && (code === 0 || code >= 500)
    },
  })
  const hasServerData = query.data !== undefined
  const gone = toApiError(query.error).status === 404
  const copy = useMemo(
    () => (hasServerData || status === 'unauthorized' || gone ? null : readCopy()),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- readCopy는 queryKey가 같으면 같은 일을 한다
    [hasServerData, status, gone, ...queryKey],
  )
  const data = gone ? undefined : hasServerData ? query.data : copy?.data
  const source = data === undefined ? 'none' : hasServerData ? 'server' : 'copy'
  return {
    data,
    source,
    savedAt: source === 'server' ? query.dataUpdatedAt : (copy?.savedAt ?? null),
    readOnly: !canEdit || source !== 'server',
    // 로그인된 채로 끊기면 조회가 멈춰(paused) 있다. 기다리는 중으로 치면 화면이 끝나지 않는다.
    isLoading: source === 'none' && !query.isError && query.fetchStatus !== 'paused' && status !== 'unreachable',
    error: query.error,
    refetch: () => void query.refetch(),
  }
}

/** 여행 목록. 가져올 때마다 기기에 저장한다. */
export function useTripList(): CopyAwareResult<TripListItem[]> {
  return useCopyAware(
    tripListKey,
    async () => {
      const trips = await listTrips()
      if (!Array.isArray(trips)) throw new Error('unexpected trip list response')
      offlineStore.saveTripList(trips)
      return trips
    },
    offlineStore.readTripList,
  )
}

/**
 * 여행 화면 하나에 필요한 모든 것. 무엇이든 바꾼 뒤에는
 * `queryClient.invalidateQueries({ queryKey: tripBundleKey(tripId) })`.
 */
export function useTripBundle(tripId: number): CopyAwareResult<TripBundle> {
  return useCopyAware(
    tripBundleKey(tripId),
    async () => {
      try {
        const bundle = await getTripBundle(tripId)
        offlineStore.saveBundle(bundle)
        return bundle
      } catch (err) {
        if (toApiError(err).status === 404) offlineStore.removeBundle(tripId)
        throw err
      }
    },
    () => offlineStore.readBundle(tripId),
  )
}
