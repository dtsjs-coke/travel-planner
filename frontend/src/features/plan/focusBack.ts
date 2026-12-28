import { useEffect } from 'react'

/** 순서 바꾸기에서 나올 때 '순서 바꾸기' 단추로 초점을 돌려주기 위한 표시. */
export const focusBack = { reorder: false }

export function useReorderFocus() {
  useEffect(() => {
    if (!focusBack.reorder) return
    focusBack.reorder = false
    // 다른 곳을 눌러서 나간 것이면 초점을 뺏지 않는다.
    if (document.activeElement === document.body) document.querySelector<HTMLElement>('[data-reorder-open]')?.focus({ preventScroll: true })
  }, [])
}
