/**
 * 쓰던 중에 로그인이 풀리면 화면 위에 덮는 접속코드 화면. 아래 화면과 시트는 `inert`로 남아
 * 적던 것이 그대로다. 덮은 동안의 뒤로 가기는 방문 기록을 제자리로 돌려놓는다.
 * 그사이 화면이 바뀌지 않게 `Gate`가 덮기 전의 주소를 붙들고 있다.
 */
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import LoginPage from '../../routes/LoginPage'

export function Relogin() {
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const at = (window.history.state as { idx?: number } | null)?.idx
    const stay = (e: PopStateEvent) => {
      const now = (e.state as { idx?: number } | null)?.idx
      if (at !== undefined && now !== undefined && now !== at) window.history.go(at - now)
    }
    window.addEventListener('popstate', stay)
    box.current?.querySelector('input')?.focus()
    return () => window.removeEventListener('popstate', stay)
  }, [])

  return createPortal(
    <div ref={box} data-relogin role="dialog" aria-modal="true" aria-label="다시 로그인" className="fixed inset-0 z-60 bg-paper">
      <LoginPage expired />
    </div>,
    document.body,
  )
}
