import { apiClient } from './client'
import type { Choice, ChoiceDeleteResult, ChoiceKind } from '../types/models'

export interface ChoiceInput {
  kind: ChoiceKind
  name: string
  /** `#rrggbb` */
  color?: string | null
  /** `^[a-z0-9-]{1,30}$` */
  icon?: string | null
}

export async function listChoices(kind?: ChoiceKind): Promise<Choice[]> {
  const { data } = await apiClient.get<Choice[]>('/api/choices', { params: { kind } })
  return data
}

export async function createChoice(input: ChoiceInput): Promise<Choice> {
  const { data } = await apiClient.post<Choice>('/api/choices', input)
  return data
}

export async function updateChoice(
  choiceId: number,
  patch: { name?: string; color?: string | null; icon?: string | null; is_archived?: boolean },
): Promise<Choice> {
  const { data } = await apiClient.patch<Choice>(`/api/choices/${choiceId}`, patch)
  return data
}

/** 장소 종류에 장소가 있으면 409 `category_in_use` -> `moveTo`를 골라 다시 부른다. */
export async function deleteChoice(choiceId: number, moveTo?: number): Promise<ChoiceDeleteResult> {
  const { data } = await apiClient.delete<ChoiceDeleteResult>(`/api/choices/${choiceId}`, {
    params: { move_to: moveTo },
  })
  return data
}
