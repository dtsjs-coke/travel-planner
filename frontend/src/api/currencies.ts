import { apiClient } from './client'
import type { Currency, DeleteResult } from '../types/models'

export async function listCurrencies(): Promise<Currency[]> {
  const { data } = await apiClient.get<Currency[]>('/api/currencies')
  return data
}

export async function createCurrency(input: {
  code: string
  name: string
  symbol?: string | null
  decimals?: number
}): Promise<Currency> {
  const { data } = await apiClient.post<Currency>('/api/currencies', input)
  return data
}

export async function updateCurrency(
  code: string,
  patch: { name?: string; symbol?: string | null },
): Promise<Currency> {
  const { data } = await apiClient.patch<Currency>(`/api/currencies/${code}`, patch)
  return data
}

export async function deleteCurrency(code: string): Promise<DeleteResult> {
  const { data } = await apiClient.delete<DeleteResult>(`/api/currencies/${code}`)
  return data
}
