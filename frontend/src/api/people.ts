import { apiClient } from './client'
import type { DeleteResult, Person } from '../types/models'

/** 보관된 사람도 들어 있다. */
export async function listPeople(): Promise<Person[]> {
  const { data } = await apiClient.get<Person[]>('/api/people')
  return data
}

/** `trip_id`가 있으면 그 여행의 참여자로도 넣는다. */
export async function createPerson(input: { name: string; trip_id?: number | null }): Promise<Person> {
  const { data } = await apiClient.post<Person>('/api/people', input)
  return data
}

export async function updatePerson(
  personId: number,
  patch: { name?: string; is_archived?: boolean },
): Promise<Person> {
  const { data } = await apiClient.patch<Person>(`/api/people/${personId}`, patch)
  return data
}

/** 쓰인 적이 있으면 지우지 않고 보관한다. */
export async function deletePerson(personId: number): Promise<DeleteResult> {
  const { data } = await apiClient.delete<DeleteResult>(`/api/people/${personId}`)
  return data
}

/** 참여자 전체를 바꾼다(1명 이상). */
export async function setParticipants(tripId: number, personIds: number[]): Promise<Person[]> {
  const { data } = await apiClient.put<Person[]>(`/api/trips/${tripId}/participants`, {
    person_ids: personIds,
  })
  return data
}
