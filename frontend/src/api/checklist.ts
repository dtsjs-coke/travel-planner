import { apiClient } from './client'
import type { ChecklistItem, ChecklistKind } from '../types/models'

export interface ChecklistItemUpdateInput {
  text?: string
  is_checked?: boolean
  kind?: ChecklistKind
  due_date?: string | null
  assignee_id?: number | null
}

export type ChecklistInput = ChecklistItemUpdateInput & { text: string }

export interface ChecklistBulkResult {
  created: ChecklistItem[]
  /** 같은 글이 이미 있어 건너뜀 */
  skipped: string[]
}

export async function listChecklist(tripId: number): Promise<ChecklistItem[]> {
  const { data } = await apiClient.get<ChecklistItem[]>(`/api/trips/${tripId}/checklist`)
  return data
}

export async function createChecklistItem(
  tripId: number,
  input: string | ChecklistInput,
): Promise<ChecklistItem> {
  const body = typeof input === 'string' ? { text: input } : input
  const { data } = await apiClient.post<ChecklistItem>(`/api/trips/${tripId}/checklist`, body)
  return data
}

export async function updateChecklistItem(
  itemId: number,
  patch: ChecklistItemUpdateInput,
): Promise<ChecklistItem> {
  const { data } = await apiClient.patch<ChecklistItem>(`/api/checklist/${itemId}`, patch)
  return data
}

export async function deleteChecklistItem(itemId: number): Promise<void> {
  await apiClient.delete(`/api/checklist/${itemId}`)
}

/** 기본 준비물 넣기. 한 번에 1~50개. */
export async function createChecklistBulk(
  tripId: number,
  items: ChecklistInput[],
): Promise<ChecklistBulkResult> {
  const { data } = await apiClient.post<ChecklistBulkResult>(`/api/trips/${tripId}/checklist/bulk`, {
    items,
  })
  return data
}

export async function restoreChecklistItem(itemId: number): Promise<ChecklistItem> {
  const { data } = await apiClient.post<ChecklistItem>(`/api/checklist/${itemId}/restore`)
  return data
}
