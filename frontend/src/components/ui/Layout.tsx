import { useViewer } from '../../context/AuthContext'
import type { ReactNode } from 'react'
import type { IconName } from '../../lib/marks'
import { cx } from './cx'
import { Icon } from './Icon'

/** 탭마다 가장 자주 하는 일 하나를 맨 아래에 붙인다. `Pane`의 `dock`에 넣는다. */
export function Dock({ label, onClick, locked, compact, icon = 'plus' }: {
  label: ReactNode
  onClick: () => void
  locked?: boolean
  /** 주변 찾기: 높이 52 */
  compact?: boolean
  icon?: IconName
}) {
  if (useViewer() && locked !== undefined) return null
  return (
    <div className="shrink-0 border-t border-line bg-paper">
      <button
        type="button"
        onClick={onClick}
        aria-disabled={locked || undefined}
        className={cx(
          'grid w-full items-center text-left text-16 font-bold hover:bg-ground focus-visible:-outline-offset-3',
          compact ? 'min-h-13 grid-cols-[56px_1fr]' : 'min-h-15 grid-cols-[68px_1fr]',
          locked && 'text-ink-2',
        )}
      >
        <i className={cx('grid place-items-center justify-self-center rounded-full border-[2.5px] border-dashed border-field', compact ? 'size-7' : 'size-8')}>
          <Icon name={icon} size={18} />
        </i>
        <span>{label}</span>
      </button>
    </div>
  )
}

/** 스크롤되는 본문과 아래에 붙은 한 줄. 높이가 정해진 칸 안에서 쓴다. */
export function Pane({ children, dock, label, className }: { children: ReactNode; dock?: ReactNode; label?: string; className?: string }) {
  return (
    <section aria-label={label} className={cx('flex min-h-0 min-w-0 flex-1 flex-col', className)}>
      <div className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain">{children}</div>
      {dock}
    </section>
  )
}
