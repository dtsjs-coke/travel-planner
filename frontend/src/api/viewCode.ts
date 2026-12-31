/** 여행별 공유용 코드(소유자만). 코드는 이 API로만 오고, 기기에 저장하지 않는다. */
import { apiClient } from './client'

export interface ViewCode {
  code: string | null
  created_at: string | null
  /** 동행에게 지출을 보일지. 옛 서버의 답에는 없다(그때는 늘 보인다) */
  show_expenses?: boolean
  allow_edit?: boolean
}

const path = (tripId: number) => `/api/trips/${tripId}/view-code`

export async function getViewCode(tripId: number): Promise<ViewCode> {
  const { data } = await apiClient.get<ViewCode>(path(tripId))
  return data
}

/** 없으면 만들고 있으면 있는 것 */
export async function createViewCode(tripId: number, showExpenses: boolean, allowEdit: boolean): Promise<ViewCode> {
  const { data } = await apiClient.put<ViewCode>(path(tripId), { show_expenses: showExpenses, allow_edit: allowEdit })
  return data
}

/** 보낸 링크는 그대로 두고 보이는 것만 바꾼다 */
export async function updateViewCode(tripId: number, options: Pick<ViewCode, 'show_expenses' | 'allow_edit'>): Promise<ViewCode> {
  const { data } = await apiClient.patch<ViewCode>(path(tripId), options)
  return data
}

export async function rotateViewCode(tripId: number): Promise<ViewCode> {
  const { data } = await apiClient.post<ViewCode>(`${path(tripId)}/rotate`)
  return data
}

export async function deleteViewCode(tripId: number): Promise<void> {
  await apiClient.delete(path(tripId))
}
