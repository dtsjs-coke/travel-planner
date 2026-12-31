/**
 * 공유용 링크 `/trips/{id}#code=...`. 읽은 즉시 주소에서 지우고 코드는 메모리에만 든다
 * (`localStorage`, 콘솔, 방문 기록에 남기지 않는다).
 */
export interface ViewLink {
  tripId: number
  code: string
}

let pending: ViewLink | null = null

/** 지금 주소에 코드가 있으면 거둔다. 새로 거둔 것이 있으면 true */
export function takeViewLink(): boolean {
  if (typeof window === 'undefined') return false
  const hash = /^#code=([^&]*)/.exec(window.location.hash)
  if (!hash) return false
  const path = /^\/trips\/(\d+)\/?$/.exec(window.location.pathname)
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
  // 코드 글자는 영문과 숫자뿐이라 그대로 쓴다. 긴 것은 접속코드가 아니다.
  if (!path || !hash[1] || hash[1].length > 64) return false
  pending = { tripId: Number(path[1]), code: hash[1] }
  return true
}

export const peekViewLink = () => pending
export function dropViewLink(): void {
  pending = null
}

// 라우터가 주소를 읽기 전에 지운다.
takeViewLink()
