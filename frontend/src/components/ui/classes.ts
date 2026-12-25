/** 단추 모양. `<a>`를 단추처럼 보이게 할 때도 쓴다. */
import { cx } from './cx'

export type ButtonVariant = 'default' | 'primary' | 'danger'

export interface ButtonLook {
  variant?: ButtonVariant
  /** 너비를 다 쓴다 */
  wide?: boolean
  /** 화면에서 가장 중요한 줄(높이 52) */
  big?: boolean
  /** 지금 고칠 수 없는 모양(명세 9.3). 눌리기는 한다. */
  locked?: boolean
}

export function buttonClass({ variant = 'default', wide, big, locked }: ButtonLook = {}): string {
  return cx(
    'inline-flex items-center justify-center gap-2 rounded-ctl border-[1.5px] px-4 py-2 text-center text-16 leading-tight font-bold no-underline disabled:cursor-default disabled:opacity-60',
    big ? 'min-h-13' : 'min-h-12',
    wide && 'w-full',
    locked
      ? 'border-locked-line bg-locked text-ink-2'
      : variant === 'primary'
        ? 'border-ink bg-ink text-white'
        : variant === 'danger'
          ? 'border-red bg-red text-white'
          : 'border-ink bg-paper text-ink',
  )
}
