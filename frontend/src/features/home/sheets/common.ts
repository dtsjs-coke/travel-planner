import { useQueryClient } from '@tanstack/react-query'
import { useSave } from '../../../hooks/useSave'
import { useTripBundle, useTripList } from '../../../hooks/useTripBundle'
import { useTripOptional } from '../../shell/tripContext'
import { peopleKey } from '../queries'

/** 시트의 `value`에 넣은 JSON */
export function parseValue<T>(value: string | undefined): T | null {
  try {
    return value ? (JSON.parse(value) as T) : null
  } catch {
    return null
  }
}

/** 첫 화면과 여행 화면 어디서 열어도 그 여행의 묶음을 준다 */
export function useSheetTrip(tripId: number) {
  const inTrip = useTripOptional()
  const own = useTripBundle(tripId)
  return inTrip?.tripId === tripId ? inTrip.result : own
}

/** 여행에 매이지 않은 저장(사람, 설정). 목록이 사본이면 막는다 */
export function useAppSave() {
  const inTrip = useTripOptional()
  const list = useTripList()
  return useSave({ readOnly: (inTrip?.result ?? list).readOnly })
}

/** 사람을 바꾼 뒤 이름 목록도 새로 받는다 */
export function useRefreshPeople() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: peopleKey })
}
