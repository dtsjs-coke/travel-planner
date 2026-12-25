import type { AnchorHTMLAttributes, ButtonHTMLAttributes } from 'react'
import type { IconName } from '../../lib/marks'
import { useViewer } from '../../context/AuthContext'
import { buttonClass, type ButtonLook } from './classes'
import { cx } from './cx'
import { Icon } from './Icon'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  ButtonLook & {
    icon?: IconName
    /** 기다리는 중: 도는 동그라미를 보이고 두 번 눌리지 않게 한다. 글자는 "저장하는 중"처럼 바꿔 넘긴다. */
    busy?: boolean
  }

export function Button({ variant, wide, big, locked, icon, busy, className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  // `locked`를 받는 단추는 고치는 단추다. 동행에게는 잠그지 않고 숨긴다(Text, Icon 단추, 줄, 아래 단추도 같다).
  if (useViewer() && locked !== undefined) return null
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || busy}
      aria-disabled={locked || undefined}
      className={cx(buttonClass({ variant, wide, big, locked }), className)}
    >
      {busy ? <Spinner /> : icon && <Icon name={icon} size={20} />}
      {children}
    </button>
  )
}

/** 새 창으로 여는 단추 모양 링크(길찾기, 구글 지도). */
export function LinkButton({ variant, wide, big, icon, className, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & ButtonLook & { icon?: IconName }) {
  return (
    <a target="_blank" rel="noopener noreferrer" {...rest} className={cx(buttonClass({ variant, wide, big }), className)}>
      {icon && <Icon name={icon} size={20} />}
      {children}
    </a>
  )
}

/** 밑줄 글자 단추 */
export function TextButton({ danger, locked, icon, className, children, type = 'button', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { danger?: boolean; locked?: boolean; icon?: IconName }) {
  if (useViewer() && locked !== undefined) return null
  return (
    <button
      {...rest}
      type={type}
      aria-disabled={locked || undefined}
      className={cx(
        'inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-md px-1 text-14 font-bold underline decoration-[1.5px] underline-offset-4',
        locked ? 'text-ink-2' : danger ? 'text-red' : 'text-ink',
        className,
      )}
    >
      {icon && <Icon name={icon} size={18} />}
      {children}
    </button>
  )
}

/** 그림만 있는 44x44 단추. `label`은 화면 낭독기가 읽는 이름이다. */
export function IconButton({ icon, label, locked, className, type = 'button', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconName; label: string; locked?: boolean }) {
  if (useViewer() && locked !== undefined) return null
  return (
    <button
      {...rest}
      type={type}
      aria-label={label}
      aria-disabled={locked || undefined}
      className={cx(
        'grid size-11 shrink-0 place-items-center rounded-ctl hover:bg-ground disabled:cursor-default disabled:text-off disabled:hover:bg-transparent',
        locked && 'text-ink-2',
        className,
      )}
    >
      <Icon name={icon} />
    </button>
  )
}

/** 단추 안에서만 쓰는 도는 동그라미 */
export function Spinner({ className }: { className?: string }) {
  return (
    <span
      className={cx('inline-block size-4.5 shrink-0 animate-spin rounded-full border-[3px] border-field/50 border-t-current', className)}
      aria-hidden="true"
    />
  )
}
