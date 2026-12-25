import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react'
import { cx } from './cx'

type ChipProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-pressed'> & {
  /**
   * `one` 하나 고르기(고르면 먹색 바탕), `toggle` 켜고 끄기(굵은 테두리, 색이 가려지지 않는다),
   * `filter` 거르기. `pressed`를 안 주면 눌러서 넣는 빠른 칩이다.
   */
  kind?: 'one' | 'toggle' | 'filter'
  pressed?: boolean
}

export function Chip({ kind = 'one', pressed, className, type = 'button', ...rest }: ChipProps) {
  return (
    <button
      {...rest}
      type={type}
      aria-pressed={pressed}
      className={cx(
        'inline-flex min-w-12 items-center justify-center gap-2 rounded-ctl leading-tight aria-disabled:text-ink-2',
        kind === 'filter'
          ? 'min-h-11 border-[1.5px] border-transparent bg-ground px-3 text-14 aria-pressed:border-ink aria-pressed:bg-paper aria-pressed:font-bold'
          : 'min-h-11 border-[1.5px] border-field bg-paper px-3.5 py-1.5 text-15',
        kind === 'one' && 'aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:font-bold aria-pressed:text-white',
        kind === 'toggle' && 'font-bold aria-pressed:border-ink aria-pressed:shadow-[inset_0_0_0_1.5px_var(--color-ink)]',
        className,
      )}
    />
  )
}

/** 칩을 늘어놓는 줄. `scroll`이면 한 줄로 옆으로 민다(좌우 여백 20px 안에서 쓴다). */
export function ChipRow({ scroll, label, children }: { scroll?: boolean; label?: string; children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cx('flex gap-2', scroll ? '-mx-5 overflow-x-auto px-5 py-1 [scrollbar-width:none] *:shrink-0' : 'flex-wrap')}
    >
      {children}
    </div>
  )
}

/** 똑같이 나눈 전환 단추(내 일정 | 주변 찾기). */
export function Segmented<T extends string>({ options, value, onChange, label, className }: {
  options: readonly { value: T; label: ReactNode }[]
  value: T
  onChange: (value: T) => void
  label: string
  className?: string
}) {
  return (
    <div role="group" aria-label={label} className={cx('grid shrink-0 auto-cols-fr grid-flow-col overflow-hidden rounded-ctl border-[1.5px] border-ink', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className="min-h-11 px-1.5 py-1 text-15 leading-tight not-first:border-l-[1.5px] not-first:border-ink focus-visible:-outline-offset-4 focus-visible:outline-current aria-pressed:bg-ink aria-pressed:font-bold aria-pressed:text-white"
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export interface SwatchOption<T extends string> {
  value: T
  name: string
  /** 색 네모 대신 다른 그림(모양 고르기의 `PlaceMark`) */
  art?: ReactNode
  /** 색 고르기면 색 */
  color?: string
}

/** 색 또는 모양 고르기 격자. */
export function Swatches<T extends string>({ options, value, onChange, label }: {
  options: readonly SwatchOption<T>[]
  value: T
  onChange: (value: T) => void
  label: string
}) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-[repeat(auto-fill,minmax(48px,1fr))] gap-1.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className="flex min-h-15 flex-col items-center justify-center gap-1 rounded-ctl border-[1.5px] border-line py-1 text-13 leading-tight aria-pressed:border-ink aria-pressed:font-bold aria-pressed:shadow-[inset_0_0_0_1.5px_var(--color-ink)]"
        >
          {o.art ?? <i className="size-5.5 rounded-md bg-(--c)" style={{ '--c': o.color } as CSSProperties} />}
          {o.name}
        </button>
      ))}
    </div>
  )
}
