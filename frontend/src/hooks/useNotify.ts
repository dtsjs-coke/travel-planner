/**
 * 알림과 되돌리기 하나(명세 13.3). `NotifyProvider` 안에서 쓴다.
 */
import { createContext, use } from 'react'
import type { TrashKind } from '../lib/undoStore'

export interface Notice {
  text: string
  /** 있으면 "되돌리기" 단추. 실패하면 false를 돌려주면 알림이 남는다(`useSave`의 `ok`를 그대로) */
  undo?: () => Promise<boolean> | boolean
  /** "일정 보기" 같은 단추 */
  action?: { label: string; onClick: () => void }
}

export interface Notify {
  /** 짧은 알림. 시트가 열려 있으면 시트 안에 보인다. */
  say: (text: string) => void
  /** 끝날 때까지 남는 알림(오래 걸리는 저장). 돌려받은 함수를 부르면 걷힌다. */
  hold: (text: string) => () => void
  /** 되돌리기나 다른 단추가 있는 알림. 시트가 열려 있으면 닫힌 뒤에 보인다. */
  show: (notice: Notice) => void
  /**
   * 지우고 "OO, 지웠어요 [되돌리기]"를 띄운다. 잇달아 지우면 "3개 지웠어요"로 합친다.
   * `note`는 알림 뒤에 덧붙이는 한 문장. 고칠 수 없으면 까닭을 알리고 false.
   */
  remove: (kind: TrashKind, id: number, name: string, note?: string) => Promise<boolean>
  /** 앞의 되돌리기 알림을 거둔다(`useSave`가 저장 전에 부른다). */
  clearUndo: () => void
}

export const NotifyContext = createContext<Notify | null>(null)

export function useNotify(): Notify {
  const value = use(NotifyContext)
  if (!value) throw new Error('useNotify must be inside NotifyProvider')
  return value
}
