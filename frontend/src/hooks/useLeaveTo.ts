import { useLocation, useNavigate } from 'react-router-dom'
import { goBack } from '../lib/backGuard'
import { readLayers } from '../lib/backLayers'

/** 이 화면에 쌓인 층을 모두 걷은 자리를 다른 주소로 바꾼다(명세 13.4). `then`은 바꾼 직후에 부른다. */
export function useLeaveTo() {
  const { state } = useLocation()
  const navigate = useNavigate()
  const steps = readLayers(state).length
  return (to: string, options?: { state?: unknown; then?: () => void }) => {
    const go = () => {
      void navigate(to, { replace: true, state: options?.state })
      options?.then?.()
    }
    if (steps === 0) return go()
    // 뒤로 가기는 비동기라 끝난 뒤에 바꿔야 한다.
    window.addEventListener('popstate', () => setTimeout(go), { once: true })
    goBack(navigate, steps)
  }
}
