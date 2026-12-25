import { ICONS, type IconName } from '../../lib/marks'
import { cx } from './cx'

interface Props {
  name: IconName
  /** px */
  size?: number
  className?: string
}

/** 꾸밈 그림. 그림만 있는 단추에는 단추에 `aria-label`을 준다(`IconButton`). */
export function Icon({ name, size = 24, className }: Props) {
  return (
    <svg
      className={cx('shrink-0 fill-none stroke-current stroke-2 [stroke-linecap:round] [stroke-linejoin:round]', className)}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: ICONS[name] }}
    />
  )
}

/** 꼭 갈 곳 별. `off`면 속이 빈 별. */
export function Star({ on = true, size = 22, label = '꼭 갈 곳' }: { on?: boolean; size?: number; label?: string | null }) {
  return (
    <svg
      className={cx('shrink-0 stroke-ink stroke-[1.6] [stroke-linejoin:round]', on ? 'fill-star' : 'fill-none')}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role={label ? 'img' : undefined}
      aria-label={label ?? undefined}
      aria-hidden={label ? undefined : true}
    >
      <path d="M12 2.500l2.900 6 6.600.9-4.800 4.600 1.200 6.600L12 17.400l-5.900 3.200 1.200-6.600L2.500 9.400l6.600-.9z" />
    </svg>
  )
}
