import { apiClient, toApiError } from './client'

// 서버가 깨어나는 동안 200으로 안내 페이지(HTML)가 올 수 있어 본문까지 확인한다(v2 명세 2.2).

export async function pingReady(timeoutMs: number): Promise<boolean> {
  try {
    const { data } = await apiClient.get('/api/health/ready', { timeout: timeoutMs })
    return data?.status === 'ok'
  } catch {
    return false
  }
}

/** `edit`은 두 사람, `view`는 보기용 코드로 들어온 사람 */
export type Role = 'edit' | 'view'
export interface Session {
  role: Role
  /** 동행이 볼 수 있는 여행 */
  tripIds: number[]
}

export async function fetchSession(timeoutMs: number): Promise<Session | 'unauthorized' | 'error'> {
  try {
    const { data } = await apiClient.get('/api/auth/me', { timeout: timeoutMs })
    if (data?.authorized !== true) return 'error'
    return { role: data.role === 'view' ? 'view' : 'edit', tripIds: Array.isArray(data.trip_ids) ? data.trip_ids : [] }
  } catch (err) {
    return toApiError(err).status === 401 ? 'unauthorized' : 'error'
  }
}

/** `tripId`는 보기용 코드의 여행 */
export async function login(passcode: string, timeoutMs = 20_000): Promise<{ role: Role; tripId: number | null }> {
  const { data } = await apiClient.post('/api/auth/login', { passcode }, { timeout: timeoutMs })
  if (data?.ok !== true) throw new Error('server is not ready')
  return { role: data.role === 'view' ? 'view' : 'edit', tripId: typeof data.trip_id === 'number' ? data.trip_id : null }
}

export async function logout(timeoutMs = 20_000): Promise<void> {
  const { data } = await apiClient.post('/api/auth/logout', undefined, { timeout: timeoutMs })
  if (data?.ok !== true) throw new Error('server is not ready')
}
