/** 직접 등록(`reg`)에 적던 값. 위치를 찍거나 후보 시트가 오가도 남게 `useTripState`에 둔다(메모리에만). */
import { useBackLayer } from '../../hooks/useBackLayer'
import type { SavedPlacePatch } from '../../api/savedPlaces'
import type { NearbyPlace } from '../../types/models'
import { useTripState } from '../shell/tripContext'

export interface RegDraft {
  /** 담은 곳 id, 새로 등록이면 `new` */
  target: string
  name: string
  categoryId: number
  lat: number | null
  lng: number | null
  /** 위치 칸에 보일 말 */
  locSay: string
  placeId: string | null
  address: string | null
  typeLabel: string | null
  region: string | null
  url: string
  memo: string
  /** 이 이름으로는 이미 정했다(찾기 줄을 다시 띄우지 않는다) */
  settled: string
  /** 지도에서 직접 찍었다 */
  picked: boolean
  /** 링크 칸 아래 알림 */
  say: string
  reading: boolean
  /** 고치기를 시작할 때의 값. 바꾼 칸만 보내는 기준 */
  base?: SavedPlacePatch
  /** 일정의 장소 고치기(`stopfix`)를 연 때의 값. 지도를 보고 와도 남는다 */
  opened?: Pick<RegDraft, 'name' | 'typeLabel' | 'lat' | 'lng'>
  /** 고치는 동안 지워졌다 */
  gone?: boolean
  candidates: NearbyPlace[]
}

export const useRegDraft = () => useTripState<RegDraft | null>('find.reg', null)

/** 시트를 새로 열 때는 앞에 적던 것을 버린다. */
export function useOpenReg() {
  const layer = useBackLayer('reg')
  const [, setDraft] = useRegDraft()
  return (savedId?: number) => {
    setDraft(undefined)
    layer.open(savedId === undefined ? undefined : String(savedId))
  }
}
