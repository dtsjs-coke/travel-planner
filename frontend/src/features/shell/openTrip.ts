/** 첫 화면과 새 여행에서 여행 화면을 열 때. 탭이나 시트를 함께 열어도 뒤로 가기 차례가 맞는다. */
import type { NavigateFunction } from 'react-router-dom'
import type { Layer } from '../../lib/backLayers'
import { paths } from './paths'
import type { TripTab } from './tripContext'

export interface TripEntryState {
  /** 첫 화면에서 왔다(지운 뒤 돌아갈 때) */
  fromList?: boolean
  /** 처음 고를 날(0부터) */
  day?: number
  /** 새 여행을 "주변 명소부터"로 만들었을 때의 여행지 이름. 찾기 화면이 한 번 쓰고 지운다(1-다) */
  autoFind?: string
  /** 준비 탭에서 먼저 보일 쪽(1-라) */
  prep?: 'info' | 'tasks'
  layers?: Layer[]
}

export interface OpenTripOptions extends Omit<TripEntryState, 'layers' | 'fromList'> {
  tab?: TripTab
  sheet?: { name: string; value?: string }
}

/** 이미 여행 주소에 온 뒤, 탭과 시트 층을 차례로 쌓는다. */
export function pushTripLayers(navigate: NavigateFunction, tripId: number, state: TripEntryState, { tab, sheet }: Pick<OpenTripOptions, 'tab' | 'sheet'>) {
  const layers: Layer[] = []
  for (const layer of [tab && tab !== 'plan' ? { name: 'tab', value: tab } : null, sheet ?? null]) {
    if (!layer) continue
    layers.push(layer)
    void navigate(paths.trip(tripId), { state: { ...state, layers: [...layers] } })
  }
}

export function openTrip(navigate: NavigateFunction, tripId: number, { tab, sheet, ...rest }: OpenTripOptions = {}) {
  const state: TripEntryState = { ...rest, fromList: true }
  void navigate(paths.trip(tripId), { state })
  pushTripLayers(navigate, tripId, state, { tab, sheet })
}
