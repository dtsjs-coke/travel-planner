import type { ReactNode } from 'react'
import { cx } from './cx'
import { Icon } from './Icon'

/** 28x28 네모. 누르는 곳은 줄 전체이므로 이것은 모양만이다. */
export function CheckBox({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cx('grid size-7 shrink-0 place-items-center rounded-lg border-2', checked ? 'border-ink bg-ink text-white' : 'border-ink-2 bg-paper')}
    >
      {checked && <Icon name="check" size={20} />}
    </span>
  )
}

/** 체크 줄: 왼쪽 네모와 글. 켜지면 취소선. */
export function CheckRow({ checked, onChange, children, locked, className }: {
  checked: boolean
  onChange: (checked: boolean) => void
  children: ReactNode
  locked?: boolean
  className?: string
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-disabled={locked || undefined}
      onClick={() => onChange(!checked)}
      className={cx('flex min-h-14 w-full min-w-0 items-center gap-3 py-2 pr-1 pl-5 text-left focus-visible:-outline-offset-3', className)}
    >
      <CheckBox checked={checked} />
      <span className={cx('min-w-0', checked && 'text-ink-2 line-through')}>{children}</span>
    </button>
  )
}

/** 스위치 줄. 옆에 "켬", "끔"을 함께 보인다. */
export function SwitchRow({ checked, onChange, title, sub, locked }: {
  checked: boolean
  onChange: (checked: boolean) => void
  title: ReactNode
  sub?: ReactNode
  locked?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-disabled={locked || undefined}
      onClick={() => onChange(!checked)}
      className="flex min-h-14 w-full items-center gap-3 px-5 py-2.5 text-left focus-visible:-outline-offset-3"
    >
      <span className="min-w-0 flex-1">
        <b className="block">{title}</b>
        {sub && <small className="block text-13 text-ink-2">{sub}</small>}
      </span>
      <span className="flex shrink-0 items-center gap-2 text-14" aria-hidden="true">
        {checked ? '켬' : '끔'}
        <i className={cx('relative h-7 w-12 rounded-full border-2', checked ? 'border-ink bg-ink' : 'border-ink-2 bg-paper')}>
          <i className={cx('absolute top-[3px] size-4.5 rounded-full', checked ? 'left-[23px] bg-white' : 'left-[3px] bg-ink-2')} />
        </i>
      </span>
    </button>
  )
}
