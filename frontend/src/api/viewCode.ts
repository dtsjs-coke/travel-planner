/** 여행별 보기용 접속코드(두 사람만). 코드는 이 API로만 오고, 기기에 저장하지 않는다. */
import { apiClient } from './client'

export interface ViewCode {
  code: string | null
  created_at: string | null
}

const path = (tripId: number) => `/api/trips/${tripId}/view-code`

export async function getViewCode(tripId: number): Promise<ViewCode> {
  const { data } = await apiClient.get<ViewCode>(path(tripId))
  return data
}

/** 없으면 만들고 있으면 있는 것 */
export async function createViewCode(tripId: number): Promise<ViewCode> {
  const { data } = await apiClient.put<ViewCode>(path(tripId))
  return data
}

export async function rotateViewCode(tripId: number): Promise<ViewCode> {
  const { data } = await apiClient.post<ViewCode>(`${path(tripId)}/rotate`)
  return data
}

export async function deleteViewCode(tripId: number): Promise<void> {
  await apiClient.delete(path(tripId))
}
