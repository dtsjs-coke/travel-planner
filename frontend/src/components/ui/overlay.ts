/** 시트와 알림이 함께 쓰는 문맥. 화면 코드는 `useNotify`, `Sheet`만 쓰면 된다. */
import { createContext } from 'react'

export interface SheetStackValue {
  /** 열린 시트의 id. 뒤가 맨 위 */
  stack: readonly string[]
  register: (id: string) => () => void
  /** 로그인 화면이 덮고 있다 */
  covered: boolean
  /** 맨 위 시트 안에 띄울 알림(5.3) */
  note: string | null
}

export const SheetStackContext = createContext<SheetStackValue | null>(null)

/** `SheetHost`가 시트마다 주는 닫기 */
export const SheetCloseContext = createContext<(() => void) | null>(null)
