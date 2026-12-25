/**
 * 새 여행을 "주변 명소부터"로 만들고 넘어오면 여행지 이름으로 가운데를 정해 한 번 찾는다.
 * 구글 호출이 늘지 않도록 새로고침, 뒤로 가기에서 다시 부르지 않는다.
 */
import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { toApiError } from '../../api/client'
import { searchPlaces } from '../../api/places'
import { useNotify } from '../../hooks/useNotify'
import { messageForError } from '../../lib/errorMessages'
import type { TripEntryState } from '../shell/openTrip'
import { useTrip, useTripState } from '../shell/tripContext'
import { areaName, REGION_EMPTY, REGION_KEY, type RegionQuery } from './region'
import type { Find } from './useFind'

export function useAutoFind(find: Find) {
  const { tripId } = useTrip()
  const location = useLocation()
  const navigate = useNavigate()
  const { say } = useNotify()
  const [, setRegion] = useTripState<RegionQuery>(REGION_KEY, REGION_EMPTY)
  const name = (location.state as TripEntryState | null)?.autoFind?.trim()
  const { canSearch, setArea } = find

  useEffect(() => {
    // 깨우는 중이면 값을 남겨 두고 연결된 뒤에 부른다.
    if (!name || !canSearch) return
    const { pathname, search, hash, state } = location
    void navigate({ pathname, search, hash }, { replace: true, state: { ...(state as object), autoFind: undefined } })
    // 아래 방문 기록에 남은 값으로 다시 불리지 않게 이 창에서 한 번만. 여행 번호만 적는다.
    const done = `find.auto.${tripId}`
    if (sessionStorage.getItem(done)) return
    sessionStorage.setItem(done, '1')
    setRegion({ text: name, open: false, busy: true, found: null })
    void searchPlaces(name).then(
      (places) => {
        if (places.length === 1) {
          setRegion(REGION_EMPTY)
          setArea(areaName(name, places[0].name), places[0])
        } else setRegion({ text: name, open: true, busy: false, found: { query: name, places } })
      },
      (err) => {
        setRegion({ text: name, open: true, busy: false, found: null })
        say(messageForError(toApiError(err), '지역을 찾지 못했어요. 다시 해 주세요.'))
      },
    )
  }, [name, canSearch, location, navigate, tripId, say, setArea, setRegion])
}
