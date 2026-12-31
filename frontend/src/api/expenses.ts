import { apiClient } from './client'
import type { Expense, ExpenseLeg, ExpenseList } from '../types/models'

export interface ExpenseInput {
  title: string
  amount: number
  /** 저장 버튼을 누른 순간 한 번 만들고(`crypto.randomUUID()`) 재시도에도 같은 값 */
  client_id?: string
  currency?: string
  /** 외화 1단위 = 정산 통화 얼마 */
  fx_rate?: number | null
  fx_source?: 'auto' | 'manual'
  /** 실제 청구액을 직접 넣을 때 */
  base_amount?: number | null
  spent_on?: string
  payer_id?: number | null
  share_person_ids?: number[]
  payment_method_id?: number | null
  category_id?: number | null
  memo?: string | null
  itinerary_item_id?: number | null
  leg?: ExpenseLeg
}

export type ExpensePatch = Partial<Omit<ExpenseInput, 'client_id' | 'leg'>>

export interface ExpenseLink {
  target: number | ExpenseLeg | null
  seen: Record<number, string>
  keep: 'incoming' | 'existing' | 'both'
  duplicate_id?: number
}

export async function linkExpense(expenseId: number, input: ExpenseLink): Promise<Expense> {
  const { data } = await apiClient.post<Expense>(`/api/expenses/${expenseId}/link`, input)
  return data
}

/** 합계는 화면에서 다시 계산하지 말고 여기의 `summary`를 쓴다. */
export async function listExpenses(tripId: number): Promise<ExpenseList> {
  const { data } = await apiClient.get<ExpenseList>(`/api/trips/${tripId}/expenses`)
  return data
}

export async function createExpense(tripId: number, input: ExpenseInput): Promise<Expense> {
  const { data } = await apiClient.post<Expense>(`/api/trips/${tripId}/expenses`, input)
  return data
}

export async function updateExpense(expenseId: number, patch: ExpensePatch): Promise<Expense> {
  const { data } = await apiClient.patch<Expense>(`/api/expenses/${expenseId}`, patch)
  return data
}

export async function deleteExpense(expenseId: number): Promise<void> {
  await apiClient.delete(`/api/expenses/${expenseId}`)
}

export async function restoreExpense(expenseId: number): Promise<Expense> {
  const { data } = await apiClient.post<Expense>(`/api/expenses/${expenseId}/restore`)
  return data
}
