import type { ReactNode } from 'react'
import { cx } from './cx'
import { Spinner } from './Button'
import { Icon } from './Icon'

/** 화면 머리 아래 한 줄(9.2). 떠 있지 않고 내용과 함께 밀린다. */
export function Banner({ tone = 'quiet', busy, children, action }: {
  /** `strong`은 먹색 바탕(인터넷 끊김) */
  tone?: 'quiet' | 'strong'
  busy?: boolean
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <div
      role="status"
      className={cx(
        'flex shrink-0 items-center gap-2.5 border-b px-5 py-2 text-14 leading-snug',
        tone === 'strong' ? 'border-ink bg-ink text-white' : 'border-line bg-ground',
      )}
    >
      {busy ? <Spinner /> : tone === 'strong' && <Icon name="warn" size={20} />}
      <span className="min-w-0 flex-1">{children}</span>
      {action}
    </div>
  )
}

/** 노선 위를 달리는 열차와 글. 화면 자리를 채운다. */
export function Loading({ text = '여행을 불러오고 있어요' }: { text?: string }) {
  return (
    <div role="status" className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 py-8 text-center">
      <div aria-hidden="true" className="relative mb-3 h-4 w-50 rounded-full bg-ink">
        <i className="absolute top-1/2 -mt-[5px] size-2.5 animate-train rounded-full bg-white motion-reduce:left-1/2" />
      </div>
      <p className="text-ink-2">{text}</p>
    </div>
  )
}

/** 불러오지 못했을 때 등 화면 자리의 알림. */
export function Problem({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div role="alert" className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 py-8 text-center">
      <p className="text-18 font-bold">{title}</p>
      {children && <p className="text-ink-2">{children}</p>}
      {actions && <div className="mt-4 flex w-50 flex-col gap-2">{actions}</div>}
    </div>
  )
}

/** 저절로 저장하는 시트의 제목 아래 글(`useAutoText`, `Sheet`의 `sub`). */
export function SaveState({ status, onRetry }: { status: 'idle' | 'saving' | 'saved' | 'failed'; onRetry?: () => void }) {
  return (
    <span role="status" className="inline-flex min-h-5 items-center gap-1 text-13 text-ink-2">
      {status === 'saved' && <><Icon name="check" size={14} />저장했어요</>}
      {status === 'saving' && '저장하는 중'}
      {status === 'idle' && '저절로 저장돼요'}
      {status === 'failed' && (
        <>
          저장하지 못했어요
          {onRetry && (
            <button type="button" onClick={onRetry} className="min-h-11 px-1 font-bold text-ink underline underline-offset-4">
              다시 저장
            </button>
          )}
        </>
      )}
    </span>
  )
}
