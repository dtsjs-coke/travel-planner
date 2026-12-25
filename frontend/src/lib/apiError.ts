/** 서버 오류를 한 가지 모양으로 바꾼다(v2 명세 1장). axios에 의존하지 않는 순수 함수다. */

export interface ApiErrorInfo {
  /** HTTP 상태. 응답을 받지 못했으면(연결 실패, 시간 초과) 0. */
  status: number
  /** 새 형식 오류의 `code`. 옛 오류와 입력 형식 오류(422 배열)에는 없다. */
  code: string | null
  /** 영어 원문. 422 배열이면 첫 번째 `msg`. */
  detail: string
  /** 부가 값: field, limit, count, retry_after(초), reset_at. */
  meta: {
    field?: string
    limit?: number
    count?: number
    retry_after?: number
    reset_at?: string
  }
}

export function parseApiError(status: number, data: unknown, retryAfterHeader?: unknown): ApiErrorInfo {
  const body = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>
  const { detail: rawDetail, code, ...meta } = body
  let detail = ''
  if (typeof rawDetail === 'string') detail = rawDetail
  else if (Array.isArray(rawDetail) && typeof rawDetail[0]?.msg === 'string') detail = rawDetail[0].msg
  const info: ApiErrorInfo = {
    status,
    code: typeof code === 'string' ? code : null,
    detail,
    meta: meta as ApiErrorInfo['meta'],
  }
  const header = Number(retryAfterHeader)
  if (info.meta.retry_after === undefined && Number.isFinite(header) && header > 0) {
    info.meta.retry_after = header
  }
  return info
}
