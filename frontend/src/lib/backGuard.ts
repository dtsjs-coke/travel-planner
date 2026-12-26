/**
 * 저장하지 않은 것이 있을 때 휴대폰 뒤로 가기를 붙든다. 시트가 방문 기록의 층이라 그냥 두면 묻기 전에 닫힌다.
 * 이미 간 뒤로 가기를 라우터보다 먼저 받아 제자리로 돌려놓고, 대신 `ask`를 부른다.
 */
import type { NavigateFunction } from 'react-router-dom'

interface Guard {
  /** 붙들고 있는 방문 기록의 자리(`history.state.idx`, 라우터가 적는다) */
  at: number
  ask: () => void
}

let guard: Guard | null = null
/** 앱이 스스로 뒤로 가는 중 */
let byApp = false
/** 제자리로 돌아가는 중이면 그 자리 */
let returningTo: number | null = null

const idxOf = (state: unknown) => (state as { idx?: number } | null)?.idx

const RETRY_MS = 200

/** 빠르게 두 번 누르면 돌아가기가 취소될 수 있어, 제자리에 올 때까지 다시 부른다. */
function comeBack(win: Window) {
  const now = idxOf(win.history.state)
  if (returningTo === null || now === undefined || now === returningTo) return
  win.history.go(returningTo - now)
  setTimeout(() => comeBack(win), RETRY_MS)
}

/** 라우터보다 먼저 듣도록 앱을 그리기 전에 한 번 부른다. */
export function installBackGuard(win: Window = window): void {
  win.addEventListener(
    'popstate',
    (e) => {
      const now = idxOf(e.state)
      if (returningTo !== null && now !== undefined) {
        // 갔다가 돌아온 것은 라우터가 모르게 한다.
        e.stopImmediatePropagation()
        if (now === returningTo) returningTo = null
        return
      }
      const own = byApp
      byApp = false
      if (own || !guard || now === undefined || now >= guard.at) return
      e.stopImmediatePropagation()
      returningTo = guard.at
      comeBack(win)
      guard.ask()
    },
    true,
  )
}

/** 지금 자리에서 뒤로 가기를 붙든다. 돌려준 함수를 부르면 놓는다. */
export function guardBack(ask: () => void, win: Window = window): () => void {
  const at = returningTo ?? idxOf(win.history.state)
  if (at === undefined) return () => {}
  const mine = { at, ask }
  guard = mine
  return () => {
    if (guard === mine) guard = null
  }
}

/** 앱이 층을 걷을 때의 뒤로 가기. 시트가 떠 있을 수 있는 곳은 `navigate(-n)` 대신 이것을 쓴다. */
export function goBack(navigate: NavigateFunction, steps: number): void {
  byApp = true
  void navigate(-steps)
}
