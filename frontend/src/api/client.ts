import axios, { type AxiosResponse } from 'axios'
import { parseApiError, type ApiErrorInfo } from '../lib/apiError'
import { isBlocked, resendWhileBlocked } from '../lib/connection'

export type { ApiErrorInfo }

// 운영은 사이트와 같은 주소의 `/api`를 쓴다(v2 명세 2.3). Vercel의 rewrites가 Render로 넘긴다.
export const API_BASE_URL = import.meta.env.DEV
  ? (import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000')
  : ''

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  // 잠든 서버가 깨어나는 60초쯤을 넉넉히 덮는다. 답이 끝내 없으면 "저장됐는지 모름"이 된다.
  timeout: 90_000,
})

// 같은 POST가 답을 기다리는 동안 또 오면 새로 보내지 않고 앞의 답을 함께 기다린다(두 번 저장 막기).
const adapter = axios.getAdapter(axios.defaults.adapter)
const blocked = (err: unknown) => axios.isAxiosError(err) && isBlocked(err.response?.headers)
// 조회는 부른 쪽(React Query, `retryUntil`)이 다시 부른다.
const send: typeof adapter = (config) => (config.method === 'get' ? adapter(config) : resendWhileBlocked(() => adapter(config), blocked))
const inFlight = new Map<string, Promise<AxiosResponse>>()
apiClient.defaults.adapter = (config) => {
  if (config.method !== 'post' || (config.data !== undefined && typeof config.data !== 'string')) return send(config)
  const key = `${config.url}\n${config.data ?? ''}`
  let pending = inFlight.get(key)
  if (!pending) {
    pending = send(config).finally(() => inFlight.delete(key))
    inFlight.set(key, pending)
  }
  return pending
}

/** 서버에 닿았는지, 저장했는지 알 수 없는 실패: 답이 없었거나 중간 관문이 끊었다. */
export function outcomeUnknown(err: unknown): boolean {
  if (!axios.isAxiosError(err)) return false
  if (!err.response) return true
  const { status, data } = err.response
  return (status === 502 || status === 504) && !(data as { code?: string } | null)?.code
}

/** 어떤 오류든 `{status, code, detail, meta}`로 바꾼다. 문구는 `messageForError`. */
export function toApiError(err: unknown): ApiErrorInfo {
  // 앞단이 막은 429를 "시도가 너무 많다"로 읽지 않는다. 서버가 아직 준비되지 않은 것과 같다.
  if (blocked(err)) return parseApiError(503, null)
  if (axios.isAxiosError(err) && err.response) {
    return parseApiError(err.response.status, err.response.data, err.response.headers['retry-after'])
  }
  return parseApiError(0, null)
}

type Listener = () => void
const unauthorizedListeners = new Set<Listener>()

/** 로그인과 첫 확인(`/api/auth/me`, 부른 쪽에서 처리) 외의 요청이 401을 받으면 부른다. 해제 함수를 돌려준다. */
export function onUnauthorized(listener: Listener): () => void {
  unauthorizedListeners.add(listener)
  return () => {
    unauthorizedListeners.delete(listener)
  }
}

apiClient.interceptors.response.use(undefined, (error) => {
  if (
    axios.isAxiosError(error) &&
    error.response?.status === 401 &&
    error.config?.url !== '/api/auth/login' &&
    error.config?.url !== '/api/auth/me'
  ) {
    unauthorizedListeners.forEach((listener) => listener())
  }
  return Promise.reject(error)
})
