import { useQuery } from '@tanstack/react-query'
import { listCurrencies } from '../../api/currencies'
import { listPeople } from '../../api/people'
import { getSettings } from '../../api/settings'
import { useAuth } from '../../context/AuthContext'
import { DEFAULT_NAMES } from '../../lib/names'
import type { Person } from '../../types/models'

export const peopleKey = ['people'] as const
export const settingsKey = ['settings'] as const

export function usePeople() {
  const { status, role } = useAuth()
  // 동행에게는 403이라 부르지 않는다. 쓰는 쪽은 묶음의 값이나 기본값을 쓴다.
  return useQuery({ queryKey: peopleKey, queryFn: listPeople, enabled: status === 'authorized' && role === 'edit' })
}

export function useSettings() {
  const { status, role } = useAuth()
  // 동행에게는 403이라 부르지 않는다. 쓰는 쪽은 묶음의 값이나 기본값을 쓴다.
  return useQuery({ queryKey: settingsKey, queryFn: getSettings, enabled: status === 'authorized' && role === 'edit' })
}

export function useCurrencies() {
  const { status, role } = useAuth()
  // 동행에게는 403이라 부르지 않는다. 쓰는 쪽은 묶음의 값이나 기본값을 쓴다.
  return useQuery({ queryKey: ['currencies'], queryFn: listCurrencies, enabled: status === 'authorized' && role === 'edit' })
}

/** 원래 두 사람의 이름. 아직 못 받았으면 고정 글 */
export function memberNames(people: Person[] | undefined): [string, string] {
  const members = people?.filter((p) => p.is_member) ?? []
  return [members[0]?.name ?? DEFAULT_NAMES[0], members[1]?.name ?? DEFAULT_NAMES[1]]
}
