/** "나는 누구" 기기 설정. 계정이 아니라 이 브라우저에만 저장한다. */

const KEY = 'travel:me'
const listeners = new Set<() => void>()
// 저장소가 막혀 있어도 이번 방문 동안은 기억한다.
let memory: number | null | undefined

export function getMyPersonId(): number | null {
  if (memory === undefined) {
    try {
      const id = Number(localStorage.getItem(KEY))
      memory = Number.isInteger(id) && id > 0 ? id : null
    } catch {
      memory = null
    }
  }
  return memory
}

export function setMyPersonId(id: number | null): void {
  memory = id
  try {
    if (id === null) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, String(id))
  } catch {
    // 저장 실패는 무시한다.
  }
  listeners.forEach((listener) => listener())
}

export function subscribeMyPerson(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
