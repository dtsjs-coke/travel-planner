import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from 'react'
import { Link, type LinkProps } from 'react-router-dom'
import type { IconName } from '../../lib/marks'
import { useViewer } from '../../context/AuthContext'
import { cx } from './cx'
import { Icon } from './Icon'

interface RowContent {
  icon?: IconName | ReactNode
  title: ReactNode
  sub?: ReactNode
  /** 오른쪽. 안 주면 `>` 그림, `null`이면 없음 */
  end?: ReactNode
}

const ROW = 'flex min-h-14 w-full items-center gap-3 px-5 py-2.5 text-left no-underline hover:bg-ground focus-visible:-outline-offset-3'

function Inside({ icon, title, sub, end }: RowContent) {
  return (
    <>
      {typeof icon === 'string' ? <Icon name={icon as IconName} /> : icon}
      <span className="min-w-0 flex-1">
        <b className="block">{title}</b>
        {sub && <small className="block text-13 text-ink-2">{sub}</small>}
      </span>
      {end === undefined ? <Icon name="right" size={20} className="text-ink-2" /> : end}
    </>
  )
}

/** 누르는 줄. 여러 줄은 `<Rows>`로 감싸면 사이에 선이 생긴다. */
export function Row({ icon, title, sub, end, locked, className, type = 'button', ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title'> & RowContent & { locked?: boolean }) {
  if (useViewer() && locked !== undefined) return null
  return (
    <button {...rest} type={type} aria-disabled={locked || undefined} className={cx(ROW, locked && 'text-ink-2', className)}>
      <Inside icon={icon} title={title} sub={sub} end={end} />
    </button>
  )
}

export function LinkRow({ icon, title, sub, end, className, ...rest }: Omit<LinkProps, 'title'> & RowContent) {
  return (
    <Link {...rest} className={cx(ROW, className)}>
      <Inside icon={icon} title={title} sub={sub} end={end} />
    </Link>
  )
}

/** 바깥 주소(달력 파일, 구글 지도)로 가는 줄 */
export function AnchorRow({ icon, title, sub, end, className, ...rest }: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'title'> & RowContent) {
  return (
    <a {...rest} className={cx(ROW, className)}>
      <Inside icon={icon} title={title} sub={sub} end={end} />
    </a>
  )
}

export function Rows({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('divide-y divide-line', className)}>{children}</div>
}

/** 구역 사이의 8px 띠. 카드로 나누지 않는다. */
export function Gap({ className }: { className?: string }) {
  return <div className={cx('h-2 shrink-0 bg-ground', className)} aria-hidden="true" />
}

/** 비어 있을 때(명세 9.6). `children`은 한 줄 설명, `action`은 할 수 있는 일 하나. */
export function Empty({ title, children, action }: { title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="px-5 py-8 text-center text-ink-2">
      <b className="mb-1 block text-18 text-ink">{title}</b>
      {children}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  )
}
